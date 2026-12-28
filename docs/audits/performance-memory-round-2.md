# Lens performance hardening, second pass

Compared main at `3aafb70` with `7532fee` on the same Intel Mac and locked
dependencies as the [first pass](performance-memory-hardening.md). No release
or version change. The objective remains open for active crawls.

## Results

Measured whole-tree RSS in MiB. The active samples include the Kujo process,
the Node bridge and Chromium descendants. Peak is the highest simultaneous
sample, not the sum of individual process peaks. Both commands ran locally
against identical loopback URLs. Wall times include startup and reports.

| Workload | RSS before | RSS after | Reduction | Wall time before → after |
|---|---:|---:|---:|---:|
| 60 s standalone watch, median while idle | 238.1 | 18.3 | 92.3% | Two successful checks per version |
| 3,500-link quick check, peak | 421.8 | 357.8 | 15.2% | 8.21 → 6.35 s |
| 5-page quick crawl, peak | 358.9 | 319.2 | 11.0% | 13.30 → 8.71 s |
| 10-page quick crawl, peak | 363.6 | 320.2 | 11.9% | 18.85 → 15.02 s |

One matched pair per active case under severe CPU and memory contention,
including concurrent tests and a one-minute load above 100. These timings
cannot establish a stable speedup. Mean browser capture for ten pages
actually increased from 1,276 to 1,361 ms even though the command finished
sooner. An earlier diagnostic before link projection and the watch change
measured 25 pages at 22.30 → 21.16 s and 372.8 → 332.4 MiB. All paired
screenshots and ordered page records matched. Each crawl launched one
browser with one fresh context per page.

The watch median uses five samples at 2, 15, 30, 45 and 55 seconds in **one**
interval. Both processes completed a second check and terminated within
the shutdown deadline. The idle result does not describe active or short
interval watches. For the final ten-page run, the browser subtree alone
peaked at 183.6 MiB against a whole-tree 90% target of 36.4 MiB. The quick
observation minimum remains 500 ms plus any configured settle time. Default
serial captures cannot reach 100 ms per page with that contract.

## Changes and verification

- The owned supervisor accepts framed Kujo requests over child pipes. The
  ten-page CLI test counts one Node invocation, including preflight. Direct
  bridge and standalone socket clients remain supported.
- Only consumed anchor fields leave the renderer. Count and href projections
  follow the full collection budget and reserve omitted bytes against the
  16 MiB result limit. Terminal pages skip unconsumed layout and link scans.
  The ordered frontier already rejects duplicates at enqueue time.
- Long standalone watches release the bridge and use an interruptible wait.
  Explicit crawl, configuration files and short watches keep session behavior.
  The first native-sleep prototype missed SIGTERM during the wait and was
  replaced before committing.
- Validation covers invalid and oversized frames, visible and hidden anchors,
  original byte budgets, late errors, isolated contexts, screenshots, queue
  order and cancellation. An initial native recording test timed out under
  contention. The complete bridge rerun passed without changing its timeout.

## Reproduction

[Raw diagnostics](../../benchmarks/performance-memory/round-2/) use the
existing fixture harness. From Lens with a clean baseline checkout at
`$BASE` and matching installed dependencies, run the commands below with
fresh output paths. The watch command requires Python 3.10+ and psutil.

```sh
python3 scripts/bench-watch.py "$BASE" . > watch.jsonl
python3 scripts/bench-crawl.py "$BASE" . active.jsonl --iterations 1 --cases dense 5 10 --sample-tree
python3 scripts/bench-summary.py active.jsonl
```
