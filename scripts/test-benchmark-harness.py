#!/usr/bin/env python3
"""Verify a failed core benchmark cannot become a successful median receipt."""
import json
import importlib.util
import os
from pathlib import Path
import socket
import subprocess
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('fixture', ROOT / 'scripts/benchmark-fixture-server.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
with patch('socket.getfqdn', side_effect=AssertionError('Fixture must not perform DNS')):
    server = fixture.FixtureServer(('127.0.0.1', 0), fixture.FixtureHandler)
    assert server.server_name == 'localhost' and server.server_port > 0
    server.server_close()
with tempfile.TemporaryDirectory(prefix='lens-bench-test-') as directory:
    work = Path(directory)
    binaries = work / 'bin'
    binaries.mkdir()
    target = work / 'target'
    target.mkdir()
    fake_node = binaries / 'node'
    fake_node.write_text('#!/bin/sh\nexit 42\n')
    fake_node.chmod(0o755)
    fake_lens = target / 'lens'
    fake_lens.write_text('#!/bin/sh\nexit 0\n')
    fake_lens.chmod(0o755)
    with socket.socket() as reservation:
        reservation.bind(('127.0.0.1', 0))
        port = reservation.getsockname()[1]
    env = {**os.environ, 'PATH': str(binaries) + os.pathsep + os.environ['PATH'],
           'LENS_BENCH_TARGET_ROOT': str(target), 'LENS_BENCH_PORT': str(port),
           'KUJO_BIN': '/unused-by-this-harness-test'}
    # Fixture probes must stay local even on runners with inherited proxies.
    env.update({key: 'http://127.0.0.1:1' for key in ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']})
    env.update({'NO_PROXY': '', 'no_proxy': ''})
    receipt = work / 'receipt.json'
    command = ['bash', str(ROOT / 'scripts/bench.sh'), '1', str(receipt)]
    failed = subprocess.run(command, env=env, capture_output=True, timeout=30)
    assert failed.returncode == 42, (failed.returncode, failed.stderr)
    data = json.loads(receipt.read_text())
    assert data['completed'] is False and not data['medians'], data
    fake_node.write_text('#!/bin/sh\nexit 0\n')
    resumed = subprocess.run([*command, '--resume'], env=env, capture_output=True, timeout=30)
    assert resumed.returncode == 0, resumed.stderr
    data = json.loads(receipt.read_text())
    assert data['completed'] is True and len(data['medians']) == 10, data
    data['excluded_reason'] = 'Deliberately invalid diagnostic fixture'
    receipt.write_text(json.dumps(data))
    spec = importlib.util.spec_from_file_location('compare', ROOT / 'scripts/compare-benchmarks.py')
    compare = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(compare)
    try:
        compare.load_medians(str(receipt))
    except ValueError as error:
        assert 'excluded' in str(error)
    else:
        raise AssertionError('Excluded diagnostic accepted as performance evidence')
print('Benchmark fixture DNS isolation, failure rejection, resume and exclusion: 4 passed, 0 failed')

# Both budgets must hold for the same complete capture on every trial.
spec = importlib.util.spec_from_file_location('budget', ROOT / 'scripts/check-crawl-budget.py')
budget = importlib.util.module_from_spec(spec)
spec.loader.exec_module(budget)
sample = dict(case='5', i=0, revision='before', wall_ms=6000, peak={'rss':300*2**20},
              browser_launches=1, contexts_created=5, pages_captured=5,
              screenshot_digest='png', pages_digest='pages')
candidate = dict(sample, revision='after', wall_ms=2999, peak={'rss':30*2**20})
assert budget.check([sample, candidate], 300)['passed']
assert not budget.check([sample, dict(candidate, wall_ms=3000)], 300)['passed']
assert not budget.check([sample, dict(candidate, peak={'rss':30*2**20+1})], 300)['passed']
for rows in ([sample], [sample, dict(candidate, pages_digest='different')],
             [sample, dict(candidate, pages_captured=4)], [sample, candidate, candidate]):
    try:
        budget.check(rows, 300)
    except ValueError:
        continue
    raise AssertionError('invalid five-page evidence accepted')
print('Joint crawl budget and evidence checks: 7 passed, 0 failed')
