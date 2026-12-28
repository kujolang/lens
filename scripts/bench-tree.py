"""Sample local fixture process trees. Python 3.10+, psutil. Run in target checkout."""
import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import time

import psutil

spec = importlib.util.spec_from_file_location('bench', Path(__file__).with_name('bench-runtime.py'))
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)


def snapshot(root):
    stats = {'rss': 0, 'uss': 0, 'fds': 0, 'count': 0, 'browser_rss': 0, 'node_rss': 0, 'kujo_rss': 0}
    try:
        tree = [root, *root.children(recursive=True)]
    except psutil.NoSuchProcess:
        return stats
    for p in tree:
        try:
            name = p.name().lower()
            rss = p.memory_info().rss
            stats['rss'] += rss
            stats['count'] += 1
            role = 'kujo' if 'kujo' in name else 'node' if 'node' in name else 'browser'
            stats[role+'_rss'] += rss
            stats['fds'] += p.num_fds()
            stats['uss'] += p.memory_full_info().uss
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            stats['incomplete'] = True
    return stats


def host(base, mode, iterations, work, output, flags, budget):
    cmd = ['node', *flags, str(Path(__file__).with_name('bench-memory.js')), base, mode, iterations, work]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, text=True) as child:
        root = psutil.Process(child.pid)
        samples = []
        peak = 0
        completed = 0
        def collect():
            while child.poll() is None:
                samples.append(snapshot(root))
                time.sleep(.075)
        thread = threading.Thread(target=collect)
        thread.start()
        try:
            for line in child.stdout:
                row = json.loads(line)
                if row['phase'] == 'start':
                    samples.clear()
                elif row['phase'] == 'end':
                    row['peak'] = max(samples, key=lambda s: s['rss'])
                    row['sample_count'] = len(samples)
                    completed += 1
                    peak = max(peak, row['peak']['rss'])
                elif row['phase'] == 'idle':
                    row['retained'] = samples[-1]
                print(json.dumps(row), file=output, flush=True)
        finally:
            thread.join()
        if child.wait() or completed != int(iterations)*(1 if mode=='endurance' else 3):
            raise RuntimeError('host failure')
        if budget and peak > budget * 1024**2:
            raise RuntimeError(f'peak tree RSS {peak} bytes exceeded {budget} MiB')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['lens', 'direct', 'endurance'])
    parser.add_argument('iterations', type=int)
    parser.add_argument('path')
    parser.add_argument('--semi-space', type=int, choices=[1, 2, 4, 8, 16])
    parser.add_argument('--max-rss-mib', type=int, help='Optional local budget for a pinned worker')
    args = parser.parse_args()
    if args.iterations < 1:
        parser.error('positive iterations required')
    flags = [f'--max-semi-space-size={args.semi_space}'] if args.semi_space else []
    with bench.fixture.FixtureServer(('127.0.0.1', 0), bench.Handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory() as work, open(args.path, 'x') as output:
            host(f'http://127.0.0.1:{server.server_port}', args.mode, str(args.iterations), work, output, flags, args.max_rss_mib)
        server.shutdown()
