"""Summarize raw samples without discarding outliers. Nearest-rank tails."""
import argparse
import collections
import json
import math
from pathlib import Path
import statistics


def summarize(values):
    ordered = sorted(values)
    return {'n':len(values), 'min':ordered[0], 'median':statistics.median(ordered),
            'p90':ordered[math.ceil(.90*len(values))-1],
            'p95':ordered[math.ceil(.95*len(values))-1],
            'max':ordered[-1], 'sd':statistics.pstdev(ordered)}


def series(path):
    result = collections.defaultdict(list)
    if path.suffix == '.json':
        raw = json.loads(path.read_text())
        if not raw['completed']:
            raise ValueError(f'incomplete benchmark {path}')
        for key, values in raw['samples'].items():
            if len(values) != raw['iterations']:
                raise ValueError(f'incomplete case {key}')
            result[key+'.ms'] = [v*1000 for v in values]
    else:
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        if not rows:
            raise ValueError(f'empty benchmark {path}')
        if 'phase' in rows[0]:
            if rows[-1]['phase'] != 'closed':
                raise ValueError(f'missing shutdown {path}')
            for row in rows:
                if row['phase'] not in ('end','idle'):
                    continue
                key = str(row['limit'])+'.'
                field = 'peak' if row['phase']=='end' else 'retained'
                for metric in ('rss', 'node_rss', 'browser_rss', 'fds', 'count'):
                    result[key+field+'.'+metric].append(row[field][metric])
                if field=='peak':
                    for metric in ('ms','gc_ms','heapUsed','external'):
                        result[key+metric].append(row[metric])
        else:
            pairs = collections.defaultdict(dict)
            for row in rows:
                pair = pairs[row['case'],row['i']]
                if row['revision'] in pair:
                    raise ValueError('duplicate sample')
                pair[row['revision']] = row
                for metric,value in row.get('peak',{}).items():
                    result[row['case']+'.'+row['revision']+'.peak.'+metric].append(value)
                for metric in ('wall_ms','cpu_ms','amortized_ms','mean_capture_ms','artifact_bytes','stdout_bytes'):
                    if metric in row:
                        result[row['case']+'.'+row['revision']+'.'+metric].append(row[metric])
            for pair in pairs.values():
                for field in ('screenshot_digest','pages_digest'):
                    if pair['before'].get(field) != pair['after'].get(field):
                        raise ValueError('paired evidence changed')
    return {key:summarize(values) for key,values in result.items()}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('receipts', nargs='+', type=Path)
    args = parser.parse_args()
    print(json.dumps({p.name:series(p) for p in args.receipts},indent=2,sort_keys=True))
