# Lens performance and memory hardening

## Scope and decision

Lens on main, starting at `c9ba972896c64b01435bf7a35077d010ca738cbd`.
The implementation measured after the scheduling decision is
`40a10e9689e74c95eaaf7d0f420af34a602f7e0f`. The existing untracked
`.build/` directory was left alone. No release or version change.

The measured browser alone exceeds all three absolute memory targets.
Keep full browser evidence, one active URL by default and explicit bounded
concurrency. A 90% total reduction has **not** been achieved. These measurements
do not justify a change of browser engine or a background daemon.

## Environment and method

Intel macOS (Darwin 25.6.0 x86_64, 12 logical CPUs, 16 GiB), Kujo 1.11.0,
Node 26.12.1, playwright-core 1.61.1, Chrome Headless Shell 149.0.7827.55
revision 1228, FFmpeg 1011, axe-core 4.11.4, Python 3.10 and psutil 7.0.0.
Both trees use the locked bridge dependencies and loopback fixtures.
The baseline archive came from the starting commit. The separate tree
measurements used the same host, pages and viewport geometry.

This shared Mac experienced severe contention. The one-minute load average
exceeded 300 during repeated measurements, including overlapping benchmarks.
Browser shutdown alone sometimes took 30 seconds. The latency samples
describe these runs. They cannot establish a portable speedup, a release
budget or a comparison to earlier Ubuntu results. No outliers were removed.
A clean worker is needed for precise attribution. See the
[raw receipt guide](../../benchmarks/performance-memory/README.md) for
commands, units and measurement boundaries.

## Host memory

Median MiB across ten cycles, including Node and all live browser descendants.
The retained row samples the host after the desktop job in each mixed cycle.
The other rows sample peaks over eight image-heavy viewport captures.

| Workload | Direct Playwright | Baseline | 4 MiB semi-space | 2 MiB experiment | Target |
|---|---:|---:|---:|---:|---:|
| Retained | 294.3 | 321.0 | 279.7 | 261.1 | 23 |
| Four active | 551.7 | 589.9 | 540.8 | 529.6 | 55 |
| Eight active | 797.3 | 838.3 | 792.0 | 776.6 | 83 |

The selected setting reduced sampled total RSS by 12.9%, 8.3% and 5.5%
respectively. These are **partial** results. The independent control
measured browser-only medians of 385.6 and 628.3 MiB at the two image
concurrency levels. Even eliminating all Node and Kujo costs would leave
the original rendering workload above budget. RSS may double-count shared
pages. Child USS was unavailable, so these data do not measure private bytes.

Node at the concurrent tree peak fell from 199.0 to 149.5 MiB at four
and from 197.0 to 152.0 MiB at eight. This is combined Node, Playwright
and Lens memory. Subtracting an independently sampled control with different
GC scheduling cannot establish a precise Lens-only allocation saving.
The 2 MiB experiment reduced RSS further, but eight-way median GC time
rose from 16.8 to 118.3 ms and wall time from 3,917 to 4,451 ms.
The 4 MiB setting measured 58.6 ms GC and 3,817 ms wall time. The
four-way timing moved from 4,962 to 5,101 ms. Retain the less aggressive
4 MiB setting on the long-lived session only. Standalone Node invocations
keep their original settings.

In the 100-check endurance run the first, middle and last ten retained
RSS medians were 224.7, 192.4 and 197.8 MiB. The host used one browser,
four retained processes, 82–84 sampled descriptors and zero open contexts
after each capture. This bounds the observation to that workload. It is
not proof of unlimited stability.

## Ranked findings and decisions

| ID | Priority | Evidence and impact | Action and status |
|---|---|---|---|
| M1 | P1 | Direct renderer RSS dominates peak memory. Increasing concurrency raised the eight-viewport control peak by 246 MiB. | Keep isolation, screenshots and security settings. No engine replacement. Absolute target blocked for measured engine. |
| P1 | P1 | The baseline five-click bridge spent median 17,949 ms closing and 3,674 ms loading Playwright on this loaded machine. | Retain bounded close and cleanup. Killing a browser early would compromise recording and profile cleanup. No forced termination optimization. |
| P2 | P1 | A fresh Node client was launched for every crawl page even after discovery stopped. | Kujo validates and groups up to four terminal siblings. One session request per group, with ordered evidence and no batch replay. |
| M2 | P1 | Two concurrent siblings raised sampled five-page CLI RSS from 384.8 to 407.6 MiB and ten-page RSS from 385.9 to 412.3 MiB. | Reject default parallelism. Keep explicit overlap for local, unauthenticated single-viewport pages. |
| M3 | P1 | Long-lived Node RSS increased over image-heavy cycles. | Tune only host young-generation sizing. Keep old-generation and evidence bounds. |
| M4 | P2 | Each of up to 32 private sockets reserved 1 MiB before reading a request. | Start at 4 KiB, grow geometrically to the same 1 MiB limit. Initial reservation falls 99.6%. This is capacity, not measured RSS. |
| P3 | P2 | Ordinary checks copied and tagged every link even when none could be consumed. | Apply the complete 16 MiB provider limit first. Preserve counts and omission diagnostics, omit unused records from private transport. Direct bridge, link checks and crawl discovery retain links. |
| P4 | P2 | Repeated linear queue scans and interpreted character loops. | Membership dictionaries preserve ordered arrays. Native delimiter searches preserve authority and port comparisons. Ten alternating 3,500-link fixtures measured median queue time 1,351.5 to 1,206.5 ms and invocation user CPU 476 to 437 ms. |
| P5 | P2 | Repeated module parsing on cold entry. | A six-pair compile-cache probe increased typical RSS and required persistent state. No persistent cache introduced. |
| P6 | P2 | Direct bridge shell startup, screenshot encoding, DOM projection, accessibility, artifact writes, visual diff and reporting remain separate costs. | Preserve full fidelity and publication order. No evidence for changing codecs, offloading policy, sharing auth state or reducing output detail. |

## Runtime contracts and wait inventory

Kujo retains URL safety checks, BFS discovery and assessment. The supervisor
owns one browser. Every page still gets a fresh context, policy proxy and
screenshot directory. The batch path is only eligible at the depth limit
or once the lifetime page budget is committed. Earlier levels retain their
discovery order. Explicit single concurrency and oversized job lists fall
back to individual requests before navigation. An invalid or lost reply
fails the affected jobs without speculative replay. Context cleanup failures
retire the browser. Serial jobs share one outer interval per page and
parallel jobs share one interval for the group.

- Readiness observes network activity and DOM mutations before navigation.
  The 500 ms evidence horizon and configured settle time (normally 400 ms
  extra in full mode) remain. The 250 ms quiet condition and bounded 50 ms
  polls still cover late requests, hydration and delayed errors. Explicit
  selectors remain opt-in. This rules out default 100–300 ms single-page
  targets even before browser launch.
- Flow waits belong to the authored program. The 300 ms final hold and
  pointer annotations belong to recording. Preserve browser action waits,
  assertion deadlines, capture and finalization deadlines.
- Context cleanup, private socket inactivity, host idle retirement, supervisor
  shutdown and watch interval sleeps are lifecycle controls. Watch checks
  owner liveness during long intervals. No blanket shortening or hidden retry.
- Single-page captures still share viewport work within their existing cap.
  A crawl can overlap terminal siblings only on explicit concurrency. One
  URL at a time has a lower bound of 2.5 and 5 seconds of quick observation
  for five and ten pages. Reducing this by dropping evidence was rejected.

## Hardening coverage

| Skill phases | Coverage |
|---|---|
| 0–1 | Source, launcher, manifests, dependency lock, CI matrices, runtime contracts, prior receipts, baseline tests and direct control. |
| 2–4 | Queue indexing, shallow terminal projection, JS and Kujo transport copies, startup, bounded request allocation, host lifetime, descriptor and heap samples. |
| 5–6, 15 | No model invocation, MCP registry, prompt replay or token billing in this path. Preserve Agent Repair Brief, compact CLI receipts, JSON schemas and evidence artifacts. Measure stdout and disk bytes separately. |
| 7–10 | Failure semantics, batch ordering, input limits, local-only policy, authentication exclusion, private IPC permissions, redaction, cancellation, cleanup and no silent full-result limit bypass. |
| 11 | Existing Playwright and axe dependency pins retained. psutil is a diagnostic-only dependency. No new production dependency. |
| 12–13 | Contract tests, paired output hashes, one-launch checks, bounded payload and context tests, optional pinned-worker RSS gate. No timing assertion on shared CI. |
| 14, 16 | Reference, changelog and measurement instructions updated. Keep historical receipts, compatibility paths and independent tests. |
| 17–18 | Implementation, targeted tests, resource alternatives and verification receipts below. |

No public flags, schemas, exit codes, artifact formats, authentication policy,
capability requirements, version or integrations changed. Explicit concurrency
can affect the order in which terminal GETs reach a development server.
Use one concurrent capture for order-sensitive applications. No changes to
Kujo, Kennel, Howl or RunLedger are required.

## Paired crawl diagnostics

Separate process-tree trials, one matched pair per size, including startup
and teardown. All pairs passed exact ordered summary and PNG checks. The
last two rows use the serial default from the latter part of the scale sweep.
The first four use a dedicated rerun after the scheduling change. The
earlier 1–25 page trials in `scale.jsonl` evaluate the rejected automatic
two-page overlap and must not be combined with these as additional samples.

| Pages | Before peak MiB | After peak MiB | Before ms | After ms |
|---:|---:|---:|---:|---:|
| 1 | 365.6 | 357.4 | 8,510 | 11,360 |
| 5 | 382.3 | 366.2 | 12,751 | 13,580 |
| 10 | 387.8 | 356.8 | 17,322 | 17,505 |
| 25 | 394.9 | 362.7 | 41,940 | 33,180 |
| 50 | 393.8 | 360.7 | 91,315 | 68,050 |
| 100 | 396.8 | 359.0 | 183,338 | 123,796 |

The 100-page trial used a single browser, created 100 contexts and captured
100 pages. The average individual capture was 1,022 ms. Amortized wall
time was 1,238 ms/page. The group size caps launches of the per-page client
on this flat frontier at 26 (one initial request, 24 groups of four and
one group of three). The original implementation needed 100. The control
at one page shows no benefit from grouping. Individual short runs can be
slower. In the three-pair serial prototype, ten-page median peak went from
384.7 to 362.0 MiB and median time from 24,815 to 21,489 ms.

## Evidence timing and output

Ten alternating desktop pairs exercised screenshots, axe, Web Performance
metrics, visual comparison and HTML. All PNG digests matched. The
[evidence samples](../../benchmarks/performance-memory/evidence.jsonl)
report the following median milliseconds. Phases can overlap and medians
do not add up to total wall time.

| Phase | Before | After |
|---|---:|---:|
| Node boot | 112.5 | 122.1 |
| Playwright module load | 2,169.7 | 1,870.0 |
| Launch | 590.0 | 513.2 |
| Context | 28.1 | 25.4 |
| Page | 231.9 | 222.2 |
| Navigation | 286.1 | 209.6 |
| Readiness | 514.4 | 515.8 |
| Screenshot | 99.7 | 103.7 |
| DOM projection | 10.8 | 11.0 |
| Link projection | 6.0 | 6.1 |
| Performance metrics | 7.2 | 10.3 |
| Accessibility | 897.8 | 794.8 |
| Context close | 15.9 | 17.3 |
| Browser close | 862.4 | 699.9 |
| Bridge total | 6,150.5 | 5,491.4 |
| Whole command | 8,864.7 | 8,390.2 |

The shell, Kujo, process handoff, JSON conversion, image comparison, checks
and atomic report writes contribute to whole-command cost. No independent
per-call times are claimed for those components. Browser JS execution
and network activity are included in navigation and readiness. The measured
files are logical output bytes, not physical device writes. The median
CLI receipt was 210 to 209 bytes, JSON report 5,559 to 5,555 bytes and HTML
5,377 bytes in both runs. No change in model context cost is claimed.
For the 3,500-link transport unit fixture the serialized result shrank from
141,379 to 100 bytes with the same counts when no records were requested.
The browser still does the capture and enforces the original full budget.

## Regression investigation

The ten-run runtime harness flagged one-click latency at +174.7%. Median
wall time was 8,190 vs 22,498 ms. In the candidate group, three shutdowns
took at least 30 seconds. The flow bridge, its five local dependencies and
the package lock were byte-identical to the baseline. The direct invocation
does not use the Lens launcher or session host. A second experiment ran
ten alternating pairs on the same loopback fixture with the same two
steps. Both steps passed in every run. Median elapsed time was 3,767.7 vs
3,781.1 ms, including 143.1 vs 166.2 ms for shutdown. The large difference
did not reproduce. The original samples remain in the receipts.
No change to flow behavior or timeout values was justified.

## Verification receipt

The first browser invocation raced the browser download and reported a
missing executable. After installation the baseline passed 551 Kujo tests,
62 bridge tests, 22 CLI scenarios, two visual tests and four benchmark
harness checks. The Kujo queue change passed 558 assertions. The final
bridge suite passed 64 tests, including 1,000 invalid session requests
followed by successful reuse. Final CLI E2E passed 22 scenarios including
serial versus batched screenshot parity, error propagation, auth, external
opt-in, redaction, flow recording, visual baselines, watch and shutdown.
Visual and benchmark harness counts remained two and four.

The standalone Chromium and Firefox policy checks each hit the unchanged
30-second test deadline under load. An initial full-suite repeat also
reported a missing recording in the short recording fixture. All three
passed on unmodified reruns. WebKit policy passed. Each installed engine
passed the explicit opt-in loopback check and returned exit 3 with an empty
browser installation. These are local checks and do not certify the full
Linux/macOS Node compatibility matrix.

Commands from the Lens root, with D a fresh temporary directory, BASE the
baseline archive, and a local fixture server running for engine checks.
The [measurement guide](../../benchmarks/performance-memory/README.md)
covers resource and paired commands. The comparison threshold is advisory.

```sh
export KUJO_BIN="$(command -v kujo)"
npm ci --prefix bridge --no-audit --fetch-retries=1
npm run --prefix bridge install-browser
PLAYWRIGHT_SKIP_BROWSER_GC=1 bridge/node_modules/.bin/playwright-core install firefox webkit
kujo run tests/lens_tests.kujo
python3 scripts/test-visual-diff.py
python3 scripts/test-benchmark-harness.py
npm test --prefix bridge
python3 scripts/runtime-e2e.py
node --test --test-name-pattern='session batches' bridge/test/runtime.test.js
mkdir -p "$D/empty"
for engine in firefox webkit chromium; do
  LENS_POLICY_ENGINES="$engine" node --test bridge/test/network-policy.test.js
  ./lens check http://127.0.0.1:18673/trivial --browser "$engine" --allow-external --out "$D/$engine-run"
  PLAYWRIGHT_BROWSERS_PATH="$D/empty" ./lens check http://127.0.0.1:18673/trivial --browser "$engine" --allow-external --out "$D/$engine-missing" || test "$?" = 3
done
(cd "$BASE" && python3 scripts/bench-runtime.py 10 "$D/base-runtime.json")
python3 scripts/bench-runtime.py 10 "$D/after-runtime.json"
(cd "$BASE" && bash scripts/bench.sh 10 "$D/base-check.json")
LENS_BENCH_PORT=19774 bash scripts/bench.sh 10 "$D/after-check.json"
python3 scripts/compare-benchmarks.py "$D/base-runtime.json" "$D/after-runtime.json" --threshold-percent 20 --warn-only
git diff --exit-code c9ba972 -- bridge/flow-bridge.js bridge/runtime.js bridge/evidence.js bridge/network-policy.js bridge/input.js bridge/readiness.js bridge/package-lock.json
git diff --check
```

## Same-setting browser control

A fresh, separate ten-cycle confirmation gave both the direct browser and
Lens the selected 4 MiB semi-space. The retained medians were 257.5 and
266.2 MiB. At four active viewports the respective peaks were 519.5 and
527.7 MiB, and at eight they were 757.6 and 773.0 MiB. The gaps were
8.7, 8.2 and 15.4 MiB. Relative to the initial baseline gaps of 26.7,
38.2 and 41.0 MiB, these are approximately 67%, 79% and 62% smaller.
The gaps include policy, proxying, browser variation, projection and GC.
They estimate incremental host cost only. Independent peak subtraction
does not isolate Lens allocations and cannot certify 90% less Lens memory.

## Runtime harness results

Ten samples per workload, median wall time in milliseconds. These separate
batches illustrate the effect of system load. For comparative CLI findings
prefer the alternating pairs. The inspect and flow workloads below use the
direct bridge. Their code was unchanged.

| Workload | Before | After |
|---|---:|---:|
| Inspect | 16,563 | 6,840 |
| One click | 8,190 | 22,498 |
| Five clicks | 26,044 | 10,492 |
| Five recorded clicks | 16,478 | 13,046 |
| Navigation | 14,514 | 8,121 |
| Five-page crawl | 16,717 | 12,971 |
| Ten-page crawl | 26,160 | 18,169 |
| Five independent CLI checks | 40,613 | 29,830 |

The standalone check harness passed its advisory comparison. Three slower
medians warranted a separate alternating comparison even though they
were below 20%. The original image-heavy, late-network and many-links
changes were +19.4%, +14.4% and +10.2% respectively.

## Alternating CLI results

Each row represents ten pairs in alternating order on the same synthetic
origin. Every pair matched screenshot hashes and, where applicable, ordered
crawl summaries. Times are medians in milliseconds. CPU includes child
process accounting as available from the operating system.

| Case | Wall before | Wall after | Change | CPU before | CPU after |
|---|---:|---:|---:|---:|---:|
| Quick trivial | 4,071 | 4,410 | +8.3% | 3,244 | 3,286 |
| Full realistic | 4,950 | 4,924 | −0.5% | 4,123 | 4,143 |
| Quick 3,500 links | 6,212 | 4,969 | −20.0% | 4,828 | 4,681 |
| Five pages | 10,000 | 9,028 | −9.7% | 7,236 | 6,606 |
| Ten pages | 17,173 | 13,876 | −19.2% | 11,480 | 9,782 |
| Seven mixed pages | 13,164 | 12,530 | −4.8% | 9,368 | 8,533 |

The mixed crawl includes a static page, SPA, image-heavy page, delayed
network response, server latency and many links. All ten mixed pairs,
nine ten-page pairs and eight five-page pairs were faster. The ten-page
median of mean individual capture times moved from 1,112.5 to 1,104.5 ms
while median amortized wall time per page moved from 1,717.3 to 1,387.6 ms.
The saving is mostly between captures. Quick trivial changed in both
directions across runs, with paired deltas from −5,212 to +2,659 ms.

## Acceptance matrix

Use the alternating comparison for CLI latency and the initial host
experiment for resources. The status applies to the requested threshold,
independent of whether the underlying code changes were successful.

| Objective | Measured result | Status |
|---|---|---|
| Retained ≤23 MiB | 279.7 MiB, direct control 257.5 MiB with matched tuning | BLOCKED BY VERIFIED DEPENDENCY LIMIT |
| Four-way peak ≤55 MiB | 540.8 MiB, browser descendants alone 385.6 MiB in control | BLOCKED BY VERIFIED DEPENDENCY LIMIT |
| Eight-way peak ≤83 MiB | 792.0 MiB, browser descendants alone 628.3 MiB in control | BLOCKED BY VERIFIED DEPENDENCY LIMIT |
| Total memory −90% | 5.5–12.9% reduction in mixed host trials | PARTIALLY ACHIEVED |
| Lens-owned memory −90% | Matched controls suggest smaller incremental cost, private attribution unavailable | UNRESOLVED |
| Avoidable allocations −90% | Initial request capacity −99.6%, unused link transport fixture −99.9%, no application-wide allocation census | PARTIALLY ACHIEVED |
| Inspect ≤100 ms | 6,840 ms, 500 ms observation minimum | UNRESOLVED |
| Quick ≤150 ms | 4,410 ms, 500 ms observation minimum | UNRESOLVED |
| Full ≤300 ms | 4,924 ms, 900 ms default observation minimum | UNRESOLVED |
| Five-page crawl ≤500 ms | 9,028 ms | PARTIALLY ACHIEVED |
| Ten-page crawl ≤1,000 ms | 13,876 ms | PARTIALLY ACHIEVED |
| Simple page <100 ms amortized | 1,238 ms on the 100-page sweep | UNRESOLVED |
| Five-click ≤250 ms | 10,492 ms, unchanged execution path | UNRESOLVED |
| Recorded ≤1,500 ms | 13,046 ms, unchanged recording path | UNRESOLVED |
| No unnecessary launches, leaked contexts or unbounded growth | One launch, zero open contexts and no sustained retained growth across 100 captures | ACHIEVED in tested workload |
| Zero orphaned processes | Shutdown and watch cancellation tested, no universal process-reaping guarantee | PARTIALLY ACHIEVED |
| No unnecessary full-document copies | Unused IPC link arrays removed. Full evidence budget and redaction still require serialization | PARTIALLY ACHIEVED |
| Zero functional regressions | All local contract suites passed including unchanged retries | ACHIEVED in tested scope |

## Follow-up controls and remaining work

See the [distribution table](../../benchmarks/performance-memory/distribution.tsv)
for sample counts, ranges, p90, p95 and standard deviation. These tails are
descriptive. The ten-page candidate median was 13,876 ms with a range of
11,757–22,119 ms and standard deviation 2,897 ms.

Ten additional alternating pairs per quick fixture measured image-heavy
3,596 to 3,296 ms, late-network 4,101 to 4,035 ms, and many-links 3,341
to 3,382 ms. Five of ten many-link pairs were faster. A further twenty
trivial pairs moved the batch median from 3,453 to 3,739 ms (+8.3%).
The median within-pair delta was +7.5 ms, ranging from −819 to +2,015 ms.
These statistics answer different questions. The repeated higher trivial
batch median remains a watch item. A consistent cause has not been isolated.
No general single-page speedup is claimed.

- **P1** Keep the full-fidelity browser budget open. The render-only control
  exceeds the requested memory and readiness limits. Review the engine
  constraint separately before any change to feature or evidence scope.
- **Needs more evidence** Repeat short CLI latency and process-tree PSS
  on a dedicated host, especially quick trivial and closure outliers. The
  current results cannot establish private-memory or whole-program
  allocation savings. No P0 or mandatory cross-repository fix was identified.
- **Not worth changing in this pass** No cross-command daemon, shared auth
  context, persistent compilation cache, replacement renderer or reduced
  screenshot quality. These would introduce new behavior or lack sufficient
  evidence of benefit.

The existing generated reports under `.build/lens/` were preserved and
that directory alone was added to the build-output ignore list.
