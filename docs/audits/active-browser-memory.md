# Lens active browser memory

## Scope and result

On kujolang/lens main, the baseline is `60fdaca424c7eca97f0ec1ded1aabb3e4dffe8ff`.
The measured implementation ends at `f6d52989d1deb5946e59b5dc8ad5de431c3f4dd3`.
The 90% target remains open. A desktop check would need to fit Chromium in
17.4 MiB to achieve it. Before creating any page, the unmodified browser
already peaked at a median 71.0 MiB. The browser contains a main process,
graphics and utility services in addition to active renderers. This explains
why changing renderer behavior alone cannot reach that budget here.

## Paired measurements

Median peak RSS in MiB over five pairs on an Intel Mac, Node 26.12.1,
Playwright Core 1.61.1, Chromium Headless Shell 149.0.7827.55. The test uses
one fresh browser per revision per iteration, reverses order on alternate
iterations and uses an identical loopback origin. Each row includes all
Chromium descendants. The host column adds Node and uses the simultaneous
tree peak. Kujo and the fixture server are outside this bridge experiment.
Capture times exclude initial launch. [Raw samples](../../benchmarks/performance-memory/round-4/active.jsonl)
include process roles at the Chromium peak, timings and evidence hashes.

| Workload | Chromium before → after | Host including Chromium | Capture ms |
|---|---:|---:|---:|
| No pages, first 300 ms after launch | 71.0 → 84.1 | 182.6 → 197.3 | — |
| Desktop | 174.1 → 171.2 | 289.0 → 286.8 | 1,146 → 1,297 |
| SPA | 177.8 → 179.0 | 294.0 → 295.4 | 865 → 1,022 |
| Four standard image viewports | 380.8 → 381.3 | 503.5 → 504.4 | 2,068 → 2,254 |
| Desktop JS allocation stress | 242.7 → 200.3 | 366.7 → 324.1 | 1,267 → 2,121 |
| Four large image viewports | 451.0 → 306.2 | 577.2 → 431.8 | 2,308 → 3,789 |

Large viewports saved 32.1% of Chromium RSS, with renderer RSS at the
browser peak falling from 239.9 to 121.1 MiB. The synthetic two-million-object
script saved 17.5%, with renderer RSS falling from 106.1 to 65.9 MiB.
The comparable host reductions were 25.2% and 11.6%. Small and ordinary
image workloads showed little difference. A newly launched empty browser
used more memory with the graphics initialization check. Treat the empty
measurement as a startup observation, not steady-state idle memory.

These runs traded latency for lower peaks. Large captures needed more than
one wave and the V8 policy can increase collection work. Timing also reflects
a shared machine under varying load, at times above 80 on the one-minute
load average. Other tests overlapped. Sampling sleeps 35 ms between scans,
so transient peaks may be missed. RSS can include shared pages. No claim
about private bytes, other hardware or a guaranteed speedup follows.

## Findings and decisions

| ID | Priority | Area and evidence | Action and status |
|---|---|---|---|
| A1 | P1 | Automatic concurrency treated large physical surfaces like small ones. | f6d5298 limits automatic Chromium captures to four contexts and 7,372,800 physical pixels in flight. Count device scale on both axes. Oversized singletons run alone. Keep explicit positive concurrency count-only. |
| A2 | P1 | Temporary page objects expanded renderer memory during an allocation burst. | a381b84 uses Chromium V8 optimize-for-size. No hard JS heap limit, resource blocking or page reuse. No change to Firefox or WebKit launch options. |
| A3 | P1 | On this Mac, a first-page canvas could lose its contents after startup in both the original and experimental launches. | a381b84 waits for Chromium graphics information on macOS and discards it. No backend override. Five consecutive cold worker, canvas and WebAssembly checks passed. Initialization failure closes the browser after a bounded attempt and reports a generic launch error. |
| A4 | P1 | The 90% target falls below the measured empty browser. | Remains unresolved. Preserve real rendering, process boundaries, network policy, fresh contexts, observation windows, and screenshots. |

An initial two-pass screen compared default launch, V8 optimize-for-size,
memory saver, a 2 MiB semi-space, one raster thread, and size plus one
raster thread. A smaller semi-space alone failed to reduce the JS peak.
Reducing raster threads showed no consistent advantage. The implementation
keeps the graphics backend selection intact. Hiding the engine in another
process or excluding child memory would change the accounting.

A separate [CLI comparison](../../benchmarks/performance-memory/round-4/engines.jsonl)
ran the original quick check twice per engine on the same trivial loopback
fixture, reversing order. Median browser RSS was 174.0 MiB for Chromium and
727.9 MiB for Firefox. Both passed and their PNG hashes differed. WebKit
cannot provide the existing restricted network contract on this platform.
Switching engines was ruled out for this task.

## Verification and reproduction

Use the same locked bridge dependencies in both checkouts and the installed
Kujo release. Run from the candidate checkout. Each output path must be new.

```sh
export KUJO_BIN="$(command -v kujo)"
python3 scripts/bench-active.py "$BASE" . active.jsonl --iterations 5
LENS_BENCH_TARGET_ROOT="$BASE" bash scripts/bench.sh 2 before.json
bash scripts/bench.sh 2 after.json
node --check bridge/runtime.js
node --check bridge/browser-bridge.js
node --check scripts/bench-active.js
kujo run tests/lens_tests.kujo
npm test --prefix bridge
python3 scripts/test-visual-diff.py
python3 scripts/test-benchmark-harness.py
python3 scripts/runtime-e2e.py
git diff --check
```

The active benchmark rejects changed screenshot and DOM digests, failed
navigation, console or network events, missing viewports, reordered captures,
extra launches and leaked contexts. All 55 viewport captures per revision
matched. Regression tests cover device scale, order, large singletons,
explicit concurrency, Chromium-only launch options and graphics cleanup.
The change affects scheduling and launch behavior only. No CLI flags, report
schemas, dependencies, version changes or cross-repository edits were required.

### Timing follow-up and local checks

The two-iteration [baseline](../../benchmarks/performance-memory/round-4/before.json)
and [candidate](../../benchmarks/performance-memory/round-4/after.json)
runs of `scripts/bench.sh` crossed the 20% warning threshold on six cases.
For a second check, three alternating pairs used the same loopback origin
and paths. All [paired CLI samples](../../benchmarks/performance-memory/round-4/paired.jsonl)
matched screenshot hashes and ordered crawl records.

| Command fixture | Median before | Median after | Change |
|---|---:|---:|---:|
| Quick trivial | 2,881 ms | 3,846 ms | +33.5% |
| Full realistic | 3,633 ms | 3,963 ms | +9.1% |
| Quick images | 3,230 ms | 3,115 ms | −3.6% |
| Quick SPA | 2,719 ms | 3,644 ms | +34.0% |
| Five-page quick crawl | 6,164 ms | 6,861 ms | +11.3% |

The trivial and SPA regressions persisted in this sample. Isolate startup
and V8 costs on a quiet worker before setting new release thresholds.
Preserve the first-page canvas test in any timing follow-up.

```sh
python3 scripts/compare-benchmarks.py before.json after.json --threshold-percent 20 --warn-only
python3 scripts/bench-crawl.py "$BASE" . paired.jsonl --iterations 3 --cases trivial realistic image-heavy spa 5
python3 scripts/bench-summary.py paired.jsonl
```

Local validation passed 594 Kujo tests, 73 bridge tests, 2 visual tests,
4 benchmark harness checks, 22 real Chromium CLI checks, syntax checks
and whitespace validation. Timing warnings remain separate from functional results.
