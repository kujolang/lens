# Crawl scale and the five-page budget

## Decision

Keep one active URL, full browser captures and the existing 500 ms quick
observation window. Do not count a cheaper HTML scan as a browser capture.
The reference is the [316.3 MiB serial process tree](five-page-crawl.md).
The requested 90% reduction leaves 31.63 MiB for all processes combined.
Five serial observation windows alone take at least 2.5 seconds. A cold
three-second run would have less than 500 ms left for startup, navigation,
rendering, PNG capture, teardown and reporting combined.

| Finding | Evidence | Action |
|---|---|---|
| P1. Browser memory alone exceeds the target | Measured 182.9 MiB on the five-page candidate | Open. Removing the controller cannot close the gap. |
| P1. Keeping the observation window limits throughput | A no-wait direct capture failed to produce a screenshot. The CLI test covers a 400 ms console error. | Keep late evidence and test both targets on the same trial. |
| P2. Repeated URL indexing during discovery | The crawl reconstructed the index from visited and queued entries in selection and again during enqueue. | Fixed in `aeac6f1`. Carry membership forward and use completed pages for the visit count. |

## Measurements

Intel macOS, Node 26.12.1, Kujo 1.11.0, Chromium Headless Shell
149.0.7827.55. The shared host frequently exceeded 100 on the one-minute
load average. Treat wall times as diagnostics. Sampled RSS includes shared
pages and can miss short peaks. Peaks by process need not coincide.

[Paired CLI results](../../benchmarks/performance-memory/round-8/paired.jsonl)
against `5f7265d`, two alternating pairs per size. Both builds used one
browser, fresh contexts and matching ordered page and screenshot digests.

| Pages | Before → after median time | Before → after peak tree RSS |
|---|---:|---:|
| 5 | 10.19 → 9.65 s | 317.0 → 316.6 MiB |
| 10 | 14.62 → 14.02 s | 320.1 → 317.8 MiB |

The five-page candidate used median sampled peaks of 17.8 MiB for Kujo,
120.3 MiB for Node and 182.9 MiB for Chromium. Neither trial passed.
The shallow fixtures fill their queues from the first page. They give
little information about repeated discovery costs.

A [direct Chromium experiment](../../benchmarks/performance-memory/round-8/matched.jsonl)
removed Kujo and Playwright from a local test. A Node script controlled
Headless Shell over its debugging pipe. It used five fresh contexts,
known loopback fixture pages, 1440×900 captures and a 500 ms post-load
wait. Setting the macOS standard and serif fonts to Times reproduced the
ordered PNG digest. One measured run took 6.76 s, with a 227.3 MiB total
peak including the fixture host and 182.6 MiB for Chromium. The browser
main process alone peaked at 58.5 MiB. This probe omitted discovery,
checks, full readiness tracking and reporting. Matching fixture pixels
does not establish functional parity. No alternate driver shipped.

The [scheduler benchmark](../../benchmarks/performance-memory/round-8/frontier.jsonl)
feeds the actual Kujo crawl loop deterministic provider replies. One root
discovers 100 branches, each pointing to a known branch and one new leaf.
The page cap admits 99 leaves. All six runs made 125 requests and produced
the same ordered 200-page digest. Median time inside the crawl loop fell
from 1,873 to 1,571 ms over three pairs. This includes IPC and directory
creation and excludes all browser work.

## Full 200-page check

A [real maximum-size crawl](../../benchmarks/performance-memory/round-8/scale.json)
used the local many-links fixture and 199 linked pages. One Chromium launch
created 200 fresh contexts. All pages passed and the request sequence and
report matched the expected URLs. All 200 screenshots were present. The
run took 189.45 seconds, or 947 ms per page including startup and shutdown.
The 500 ms observation windows account for at least 100 seconds of that.
This is a single run on simple local HTML, with other tests running.
Timing depends on the page and machine.

| Request range | Peak sampled process tree RSS (MiB) |
|---|---:|
| Startup through 5 | 316.8 |
| 6–25 | 318.9 |
| 26–50 | 322.3 |
| 51–100 | 321.5 |
| 101–150 | 282.9 |
| 151–200 and shutdown | 280.6 |

The run used the CLI benchmark with a fixture request counter and 936
process tree samples grouped by latest requested page. Request timestamps
are measured at the server, before the corresponding capture completes.
The sampler recorded RSS for all three process roles. The incomplete
flag reflects unavailable process details such as USS. Zero USS is not a
measurement. The sampled peak remained close to the first five pages.
This does not guarantee constant space for arbitrary sites. The frontier
and report retain entries up to the configured page limit.

## Reproduce the scheduler and CLI checks

Use the candidate scripts and a BASE checkout at `5f7265d` with the
same locked bridge dependencies. Choose new receipt paths. The budget
check exits 1 for a miss and 2 for invalid inputs. It requires paired
captures, matching evidence, and a sampled tree for each five-page run.

```sh
export KUJO_BIN="$(command -v kujo)"
node scripts/bench-frontier.js "$BASE" . > frontier.jsonl
python3 scripts/bench-crawl.py "$BASE" . paired.jsonl --iterations 2 --sample-tree --cases 5 10
# A paired full-size check records one overall peak per build.
python3 scripts/bench-crawl.py "$BASE" . scale.jsonl --iterations 1 --sample-tree --cases 200
python3 scripts/check-crawl-budget.py paired.jsonl --baseline-mib 316.3
```
