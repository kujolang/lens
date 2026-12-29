"""Check the five-page quick crawl targets on paired bench-crawl.py receipts."""
import argparse
import json
import math
from pathlib import Path


def check(rows, baseline_mib):
    if not math.isfinite(baseline_mib) or baseline_mib <= 0:
        raise ValueError('expected a positive measured baseline in MiB')
    pairs = {}
    for row in rows:
        if row['case'] != '5':
            continue
        pair = pairs.setdefault(row['i'], {})
        revision = row['revision']
        if revision not in ('before', 'after') or revision in pair:
            raise ValueError('unexpected or duplicate five-page sample')
        if (row['browser_launches'], row['contexts_created'], row['pages_captured']) != (1, 5, 5):
            raise ValueError('incomplete browser lifecycle')
        if not (0 < row['wall_ms'] < math.inf and 0 < row['peak']['rss'] < math.inf):
            raise ValueError('missing wall time or sampled RSS')
        pair[revision] = row
    if not pairs:
        raise ValueError('no five-page pairs')
    failures = []
    for i, pair in sorted(pairs.items()):
        if set(pair) != {'before', 'after'}:
            raise ValueError('incomplete five-page pair')
        candidate = pair['after']
        for key in ('screenshot_digest', 'pages_digest'):
            if not candidate[key] or candidate[key] != pair['before'][key]:
                raise ValueError('different five-page evidence')
        ms = candidate['wall_ms']
        mib = candidate['peak']['rss'] / 2**20
        if ms >= 3000 or mib > baseline_mib / 10:
            failures.append(dict(i=i, wall_ms=ms, peak_mib=mib))
    return dict(passed=not failures, trials=len(pairs), wall_ms_exclusive=3000,
                peak_mib_inclusive=baseline_mib / 10, misses=failures)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('receipt', type=Path)
    parser.add_argument('--baseline-mib', required=True, type=float)
    args = parser.parse_args()
    try:
        with args.receipt.open() as source:
            result = check(map(json.loads, source), args.baseline_mib)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(f'invalid paired receipt or budget: {error}')
    print(json.dumps(result, sort_keys=True))
    raise SystemExit(0 if result['passed'] else 1)
