"""Compare five-page watch cycles on a shared loopback origin (POSIX)."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import select
import subprocess
import tempfile
import threading
import time

spec = importlib.util.spec_from_file_location('crawl', Path(__file__).with_name('bench-crawl.py'))
crawl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(crawl)


def measure(root, url, label, output, evidence):
    with tempfile.TemporaryDirectory() as tmp:
        args = [str(root/'lens'), 'check', url, '--crawl', '--quick', '--max-pages', '5',
                '--watch', '--watch-interval', '1', '--out', tmp]
        start = time.monotonic()
        child = subprocess.Popen(args, stdout=subprocess.PIPE, cwd=root, start_new_session=True)
        try:
            for i in range(6):
                if not select.select([child.stdout], [], [], 45)[0]:
                    raise RuntimeError('watch deadline exceeded')
                result = json.loads(child.stdout.readline())
                now = time.monotonic()
                report = json.loads((Path(tmp)/'crawl.json').read_text())
                session = report['runtime']['session']
                shots = sorted(Path(tmp).rglob('*.png'))
                if (result['status'] != 'PASS' or len(shots) != 5 or len(report['pages']) != 5
                        or session['browser_launches'] != 1 or session['contexts_created'] != 5*(i+1)
                        or session['pages_captured'] != 5*(i+1)):
                    raise RuntimeError('invalid watch capture or session lifecycle')
                hashes = [hashlib.sha256(p.read_bytes()).hexdigest() for p in shots]
                hashes.append(crawl.digest(json.dumps(report['pages']).encode()))
                digest = crawl.digest(json.dumps(hashes).encode())
                if evidence.setdefault('digest', digest) != digest:
                    raise RuntimeError('watch screenshots or crawl order changed')
                row = dict(revision=label, i=i, interval_ms=round((now-start)*1000),
                           sleep_ms=1000 if i else 0, digest=digest, **session)
                print(json.dumps(row), file=output, flush=True)
                start = now
        finally:
            child.terminate()
            child.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('results', type=Path)
    args = parser.parse_args()
    with crawl.bench.fixture.FixtureServer(('127.0.0.1', 0), crawl.Fixtures) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            url = f'http://127.0.0.1:{server.server_port}/many-links'
            evidence = {}
            with args.results.open('x') as output:
                measure(args.baseline.resolve(), url, 'before', output, evidence)
                measure(args.candidate.resolve(), url, 'after', output, evidence)
        finally:
            server.shutdown()


if __name__ == '__main__':
    main()
