# Chromium latency after memory tuning

This follow-up supersedes the automatic pixel limit and V8 policy in
[round four](active-browser-memory.md). Four contexts can again run together
by default. Use `--max-concurrency 2` to reduce concurrent large surfaces.
The 90% active-memory goal remains open. The desktop budget would be
17.4 MiB and even the newly initialized browser without pages reached
84.1 MiB in this sample.

## Isolating the slowdown

A [cold launch probe](../../benchmarks/performance-memory/round-5/profiles.jsonl)
ran four times per configuration on Intel macOS, Node 26.12.1, Playwright
Core 1.61.1 and Chromium Headless Shell 149.0.7827.55. A loopback page
painted a canvas during parsing. After 500 ms the probe checked the pixel
and captured a screenshot. It then ran the allocation loop from
`scripts/bench-active.py` in the page. Times are independent medians in ms.
Startup through close excludes the allocation loop.

| Profile | Intact canvas | Graphics wait before page / after setup | JS loop | Startup through close |
|---|---:|---:|---:|---:|
| stock | 1/4 | 0 / 0 | 241 | 1,380 |
| size flag alone | 0/4 | 0 / 0 | 560 | 1,360 |
| current (round four) | 4/4 | 274 / 0 | 550 | 1,526 |
| sync without size flag | 4/4 | 270 / 0 | 242 | 1,511 |
| overlap without size flag | 4/4 | 0 / 130 | 242 | 1,387 |

The JavaScript cost came from forcing V8 to optimize for size. Removing
that flag alone left the serial graphics delay. Lens now starts one bounded
graphics check during blank page setup on macOS and waits before navigation
in captures, flows and inspections. The remaining wait counts toward the
overall time and falls outside the browser launch field. No rendering
backend override was adopted.

## CLI wall time

[Three-way trials](../../benchmarks/performance-memory/round-5/paired.jsonl)
rotated checkout order on one loopback origin with Kujo 1.11.0. All 39
runs agreed on screenshot hashes by case and ordered crawl records where
applicable. Times include startup and shutdown. Host load varied markedly,
including trivial checks taking over five seconds. The previous 34%
slowdown did not reproduce at that magnitude. Small differences such as
13 ms on the SPA are inconclusive.

| Quick case | Runs per build | Original 60fdaca | Tuned 1c0a7ba | Fixed 98c88d1 |
|---|---:|---:|---:|---:|
| Trivial | 5 | 2,630 | 2,851 | 2,618 |
| SPA | 5 | 3,034 | 2,792 | 2,779 |
| Five pages | 3 | 6,074 | 6,408 | 6,064 |

## Cost of restoring throughput

[Three matched pairs](../../benchmarks/performance-memory/round-5/active.jsonl)
use an already launched browser and fresh contexts. Chromium RSS includes
descendants and may double count shared pages. Sampling at roughly 35 ms
can miss short peaks. Screenshot and DOM hashes matched. The last two
workloads give back most of the earlier memory savings.

| Case | Tuned → fixed Chromium peak MiB | Tuned → fixed capture ms |
|---|---:|---:|
| Desktop | 174.1 → 174.1 | 1,043 → 1,044 |
| SPA | 179.0 → 178.9 | 850 → 860 |
| Four standard image viewports | 376.3 → 377.5 | 2,014 → 1,727 |
| JS allocation stress | 201.5 → 235.6 | 1,404 → 1,052 |
| Four large image viewports | 310.4 → 447.7 | 3,026 → 1,907 |

A separate [two-pair screen](../../benchmarks/performance-memory/round-5/screenshot-queue.jsonl)
kept four pages active and limited only simultaneous screenshot calls to
two. Wide peaks were 447.2 MiB without the queue and 449.4 MiB with it.
Median time went from 2,079 to 2,261 ms. Other tests ran concurrently.
There was no convincing memory benefit, so the queue was discarded.

## Recheck

Use the same locked dependencies in each checkout. Set BASE to the
1c0a7ba checkout and repeat the crawl comparison with 60fdaca using a
fresh output file. The pairwise command compares two builds per run.

```sh
export KUJO_BIN="$(command -v kujo)"
python3 scripts/bench-active.py "$BASE" . active.jsonl --iterations 3
python3 scripts/bench-crawl.py "$BASE" . paired.jsonl --iterations 5 --cases trivial spa 5
LENS_BENCH_TARGET_ROOT="$BASE" bash scripts/bench.sh 2 before.json
bash scripts/bench.sh 2 after.json
python3 scripts/compare-benchmarks.py before.json after.json --threshold-percent 20 --warn-only
```

The separate two-iteration suite compared [tuned](../../benchmarks/performance-memory/round-5/before.json)
and [fixed](../../benchmarks/performance-memory/round-5/after.json) builds.
Across ten cases median changes ranged from −9.7% to +3.9%. Quick trivial
rose 3.7% here despite falling in the rotated trials. None crossed 20%.
Local validation passed 594 Kujo tests, 74 bridge tests, two visual tests,
four benchmark harness checks and 22 Chromium CLI checks.
