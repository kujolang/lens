"""Paired active Chromium RSS by process role. Requires Python 3.10+ and psutil."""
import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import time

import psutil

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('bench', HERE/'bench-runtime.py')
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)


class Handler(bench.Handler):
    def do_GET(self):
        if self.path == '/wide':
            self.path = '/image-heavy'
        if self.path == '/churn':
            script = """<script>
            for (let r=0; r<40; r++) {
              const a=[];
              for (let i=0; i<50000; i++) a.push({id:i,t:'Item '+i,done:false});
              document.querySelector('h1').textContent='done '+a[49999].t;
            }
            </script>"""
            return self.send(200, 'text/html', bench.fixture.html('<h1>JS allocations</h1>', script))
        super().do_GET()


def snapshot(root, roles):
    stat = {}
    for proc in [root, *root.children(recursive=True)]:
        if proc.pid not in roles:
            roles[proc.pid] = next((a[7:] for a in proc.cmdline() if a.startswith('--type=')), 'main')
        role = roles[proc.pid]
        stat[role] = stat.get(role, 0) + proc.memory_info().rss
    stat['chromium'] = sum(stat.values()) - stat['node']
    stat['total'] = stat['chromium'] + stat['node']
    return stat


def measure(root, url):
    with tempfile.TemporaryDirectory() as work, subprocess.Popen(
            ['node', '--max-semi-space-size=4', str(HERE/'bench-active.js'), url, work],
            cwd=root, stdout=subprocess.PIPE, text=True) as child:
        proc = psutil.Process(child.pid)
        roles = {proc.pid: 'node'}
        samples = []
        def sample():
            while child.poll() is None:
                try:
                    samples.append(snapshot(proc, roles))
                except psutil.NoSuchProcess:
                    pass
                time.sleep(.035)
        thread = threading.Thread(target=sample)
        thread.start()
        rows = []
        try:
            for line in child.stdout:
                row = json.loads(line)
                if 'start' in row:
                    samples.clear()
                    continue
                active = [s for s in samples if row['route'] == 'empty' or s.get('renderer')]
                if not active or not all(s.get('main') for s in active):
                    raise RuntimeError('Missing active browser samples')
                rows.append(dict(row, peak=max(active, key=lambda s: s['chromium']),
                                 total_peak=max(s['total'] for s in active), samples=len(active)))
        finally:
            thread.join()
        if child.wait() or len(rows) != 6:
            raise RuntimeError('Incomplete active workload')
        return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--iterations', type=int, default=5)
    args = parser.parse_args()
    if args.iterations < 1:
        parser.error('positive iterations required')
    with bench.fixture.FixtureServer(('127.0.0.1', 0), Handler) as server, args.output.open('x') as out:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}'
        roots = [('before', args.baseline), ('after', args.candidate)]
        evidence = {}
        for i in range(args.iterations):
            for label, root in roots[::(-1 if i%2 else 1)]:
                for row in measure(root.resolve(), url):
                    key = row['route']
                    digest = row.get('digest', row.get('version'))
                    if evidence.setdefault(key, digest) != digest:
                        raise RuntimeError('Browser version, screenshots or DOM changed: '+key)
                    print(json.dumps(dict(row, revision=label, i=i)), file=out, flush=True)
        server.shutdown()


if __name__ == '__main__':
    main()
