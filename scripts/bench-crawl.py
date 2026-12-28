"""Compare matched CLI tasks with identical loopback URLs and output paths."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import resource
import subprocess
import tempfile
import threading
import time

spec = importlib.util.spec_from_file_location('bench', Path(__file__).with_name('bench-runtime.py'))
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)


class Fixtures(bench.Handler):
    def do_GET(self):
        if self.path == '/repeated':
            return self.send(200, 'text/html', bench.fixture.html(
                '<h1>Repeated destinations</h1>' + '<a href="/page/0">Same</a> ' * 3500 +
                '<a href="/page/1">Last</a>'))
        if self.path == '/mixed':
            paths = ['trivial', 'spa', 'image-heavy', 'late-network', 'realistic', 'many-links']
            return self.send(200, 'text/html', bench.fixture.html(''.join(
                f'<a href="/{p}">{p}</a>' for p in paths)))
        if self.path == '/dense':
            return self.send(200, 'text/html', bench.fixture.html(''.join(
                f'<a href="/page/{i}">Link {i}</a>' for i in range(3500))))
        super().do_GET()


def digest(value):
    return hashlib.sha256(value).hexdigest()


def sampled_run(args, root, row):
    import psutil
    spec = importlib.util.spec_from_file_location('tree', Path(__file__).with_name('bench-tree.py'))
    tree = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tree)
    high = {}
    with subprocess.Popen(args, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
        proc = psutil.Process(child.pid)
        deadline = time.monotonic()+600
        while True:
            stats = tree.snapshot(proc)
            for key in ('rss','fds','count','node_rss','browser_rss','kujo_rss'):
                high[key] = max(high.get(key,0),stats[key])
            try:
                stdout, stderr = child.communicate(timeout=.1)
                break
            except subprocess.TimeoutExpired:
                if time.monotonic() > deadline:
                    child.terminate()
                    raise
        if not high['browser_rss'] or not high['kujo_rss']:
            raise RuntimeError('incomplete process tree')
        row['peak'] = high
        return subprocess.CompletedProcess(args, child.returncode, stdout, stderr)


def trial(root, case, base, work, sample_tree):
    count = 7 if case == 'mixed' else int(case) if case.isdigit() else 0
    route = 'mixed' if case == 'mixed' else 'many-links' if count else case
    if case == 'repeated':
        count = 3
    args = [str(root/'lens'), 'check', base+'/'+route, '--out', str(work), '--json']
    if case != 'realistic':
        args.append('--quick')
    if count:
        args.extend(['--crawl', '--max-pages', str(count)])
    cpu = resource.getrusage(resource.RUSAGE_CHILDREN)
    start = time.perf_counter()
    row = {}
    proc = (sampled_run(args, root, row) if sample_tree else
            subprocess.run(args, cwd=root, capture_output=True, timeout=600))
    elapsed = time.perf_counter() - start
    end = resource.getrusage(resource.RUSAGE_CHILDREN)
    if proc.returncode != 0 or json.loads(proc.stdout)['status'] != 'PASS':
        raise RuntimeError(f'{case} exit {proc.returncode} or invalid verdict')
    files = sorted(p for p in work.rglob('*') if p.is_file())
    shots = [p for p in files if p.suffix == '.png']
    if len(shots) != (count or (2 if case == 'realistic' else 1)):
        raise RuntimeError('missing screenshots')
    row.update(case=case, wall_ms=1000*elapsed,
               cpu_ms=1000*(end.ru_utime+end.ru_stime-cpu.ru_utime-cpu.ru_stime),
               stdout_bytes=len(proc.stdout), artifact_bytes=sum(p.stat().st_size for p in files),
               screenshot_digest=digest(b''.join(hashlib.sha256(p.read_bytes()).digest() for p in shots)))
    if count:
        crawl = json.loads((work/'crawl.json').read_text())
        session = crawl['runtime']['session']
        if (session['browser_launches'] != 1 or session['contexts_created'] != count
                or session['pages_captured'] != count or crawl['visited_count'] != count
                or any(p['status'] != 'ok' or p['error'] for p in crawl['pages'])):
            raise RuntimeError('invalid crawl lifecycle')
        row.update(session, mean_capture_ms=crawl['runtime']['average_page_capture_ms'],
                   amortized_ms=elapsed*1000/count, pages_digest=digest(json.dumps(crawl['pages']).encode()))
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('results', type=Path)
    parser.add_argument('--iterations', type=int, default=10)
    parser.add_argument('--cases', nargs='+', default=['trivial','realistic','dense','5','10','mixed'])
    parser.add_argument('--sample-tree', action='store_true', help='Separate resource diagnostic with psutil')
    args = parser.parse_args()
    if args.iterations < 1:
        parser.error('positive iterations required')
    roots = [('before', args.baseline.resolve()), ('after', args.candidate.resolve())]
    with bench.fixture.FixtureServer(('127.0.0.1',0), Fixtures) as server, args.results.open('x') as output:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}'
        for i in range(args.iterations):
            for case in args.cases:
                pair = []
                for label, root in roots[::(-1 if i%2 else 1)]:
                    with tempfile.TemporaryDirectory() as work:
                        row = trial(root, case, url, Path(work), args.sample_tree)
                    pair.append(row)
                    print(json.dumps(dict(row,revision=label,i=i)),file=output,flush=True)
                for field in ['pages_digest', 'screenshot_digest']:
                    if pair[0].get(field) != pair[1].get(field):
                        raise RuntimeError(f'{case} {field} changed')
        server.shutdown()


if __name__ == '__main__':
    main()
