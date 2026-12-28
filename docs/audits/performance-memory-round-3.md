# Lens crawl discovery and terminal event memory

Scope covers kujolang/lens on main from `29d5f267f3aabdfaed07532c7452e2828def7d70`
through `5cb2a899a30696b67e55a0d27e92b2d3b7d3dfdd`. This continues the
[second pass](performance-memory-round-2.md) on the same shared Intel Mac,
Kujo 1.11.0, Node 26.12.1, Playwright Core 1.61.1 and Chromium 149.
The active browser memory and sub-100 ms end-to-end targets remain open.

## Findings and changes

| ID | Priority | Area and evidence | Action and status |
|---|---|---|---|
| D1 | P1 | Discovery checked the same raw destination 3,500 times. Queue work alone took a median 11 seconds. | Fixed in 981030f. Send distinct bounded hrefs in first-seen order and skip adjacent repeats in Kujo. Retain full counts and original byte charges. |
| D2 | P1 | The authority fast path compared boolean prefixes with integer 1. Every URL also paid for repeated scheme and path scans. | Fixed in 981030f. Reuse the validated base authority for single-slash paths, preserve other resolution paths and match the existing lowercase literals via native regex. Index checked URLs while keeping duplicate result rows. |
| E1 | P1 | Terminal capture held entire console and failure payloads until the end, then discarded all but types and multiplicity. | Fixed in 5cb2a89. Project after charging each original event and count in place. Full checks keep their evidence. |
| M1 | P1 | The browser still dominates whole-tree RSS. | Existing limitation. No change to context isolation, screenshot resolution, waits or default concurrency. |

## Measured results

[Raw data](../../benchmarks/performance-memory/round-3/) contains all runs.
The queue diagnostic alternated checkout order for five pairs. Each case
starts with 3,500 anchors. Timers exclude setup and browser costs.

| Queue case | Before median | After median | Returned URLs |
|---|---:|---:|---:|
| Distinct, stop at remaining budget | 271 ms | 11 ms | 99 |
| Same destination repeated | 11,054 ms | 47 ms | 1 |
| All excluded by existing path rules | 4,695 ms | 153 ms | 0 |

Real CLI measurements use three alternating pairs with process-tree sampling.
The repeated fixture ends with a different destination to verify traversal
continues after the repeated links. Both revisions visited all three pages.
The five-page fixture has 250 distinct links. All screenshot hashes, ordered
page records, context counts and browser launch counts matched.

| Quick crawl | Median wall time | Median peak RSS | Median CPU time |
|---|---:|---:|---:|
| Repeated | 18.06 → 6.76 s | 368.2 → 362.7 MiB | 14.74 → 5.58 s |
| Five pages | 7.78 → 6.88 s | 319.0 → 316.4 MiB | 6.28 → 5.91 s |

These CLI runs measured the discovery change before event projection.
The small RSS differences are within plausible run-to-run variability.
Load varied during sampling and some tests overlapped. The results show
a large improvement on repeated links, not a general speed guarantee.

The separate event experiment alternated ten pairs in one Node process.
Four synthetic terminal pages each attempted 200 console and 200 network
entries with 12,000-byte strings. Median retained JS heap after forced GC
fell from 8,219,608 to 39,968 bytes (99.5%). Each page retained 85 console
entries including 29 errors and 85 network failures. Item and byte accounting
matched. This isolates the event arrays and excludes browser, IPC and
transient allocations. It cannot establish a 99.5% process memory reduction.

## Verification and reproduction

The baseline passed 558 Kujo tests and its hosted CI. Local checks cover
all scheme and destructive pattern literals, URL parity with the general
collector, hidden and repeated links, event byte and item limits, and late
console errors. The link check still requests a fragment duplicate once and
records both entries. Serial and parallel Chromium captures agreed on error
counts of 0, 0, 2 and 2 across the four-page fixture.

Use a clean baseline at `$BASE` with the same locked bridge dependencies.
Copy the standalone discovery diagnostic to its scripts directory. Run the
diagnostic in each checkout, reversing order on alternate iterations. The
Node experiment exercises both retention strategies with the same limiter.

```sh
kujo run scripts/bench-discovery.kujo
python3 scripts/bench-crawl.py "$BASE" . active.jsonl --iterations 3 --cases repeated 5 --sample-tree
python3 scripts/bench-summary.py active.jsonl
node --expose-gc scripts/bench-terminal-events.js
bash -n lens
kujo run tests/lens_tests.kujo
npm test --prefix bridge
python3 scripts/test-visual-diff.py
python3 scripts/test-benchmark-harness.py
python3 scripts/runtime-e2e.py
git diff --check
```

The existing test and CI entrypoints cover the changed code. No new runtime
dependencies, public flags, schemas, release changes or cross-repository
edits. The review was limited to the crawl paths, event lifecycle, correctness,
output and regression coverage. AI tooling, packaging and unrelated runtime
features were outside this pass.
