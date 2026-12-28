"""Compare real idle RSS between two successful long-interval watch captures."""
import importlib.util
import json
from pathlib import Path
import select
import subprocess
import sys
import tempfile
import threading
import time

import psutil

spec = importlib.util.spec_from_file_location('tree', Path(__file__).with_name('bench-tree.py'))
tree = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tree)


def watch(root, base, work):
    args = [str(root/'lens'), 'check', base+'/trivial', '--watch', '--watch-interval', '60',
            '--quick', '--json', '--out', str(work)]
    return subprocess.Popen(args, cwd=root, stdout=subprocess.PIPE, text=True, start_new_session=True)


def passed(child):
    if not select.select([child.stdout], [], [], 85)[0] or json.loads(child.stdout.readline())['status'] != 'PASS':
        raise RuntimeError('watch failed')


def main(roots):
    with tree.bench.fixture.FixtureServer(('127.0.0.1', 0), tree.bench.Handler) as server, tempfile.TemporaryDirectory() as tmp:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}'
        children = {}
        try:
            for label, root in zip(('before', 'after'), roots, strict=True):
                children[label] = watch(Path(root).resolve(), url, Path(tmp)/label)
            for child in children.values():
                passed(child)
            start = time.monotonic()
            for second in [2, 15, 30, 45, 55]:
                time.sleep(max(0, second - (time.monotonic()-start)))
                for label, child in children.items():
                    # Only RSS is needed. USS requires elevated access on macOS.
                    root = psutil.Process(child.pid)
                    processes = [root, *root.children(recursive=True)]
                    stats = dict(rss=0, count=len(processes), kujo_rss=0, node_rss=0, browser_rss=0, sleep_rss=0)
                    for process in processes:
                        name = process.name().lower()
                        role = next((r for r in ('kujo', 'node', 'sleep') if r in name), 'browser')
                        rss = process.memory_info().rss
                        stats[role+'_rss'] += rss
                        stats['rss'] += rss
                    if not stats['kujo_rss']:
                        raise RuntimeError('incomplete watch tree')
                    print(json.dumps(dict(stats, revision=label, idle_seconds=second)), flush=True)
            for child in children.values():
                passed(child)
        finally:
            for child in children.values():
                child.terminate()
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
                    raise
            server.shutdown()


if __name__ == '__main__':
    main(sys.argv[1:])
