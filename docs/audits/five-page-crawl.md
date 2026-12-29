# Five-page quick crawl

Compared `50bcd0d` and `7d00f62` on Intel macOS using Kujo 1.11.0,
Node 26.12.1, Playwright Core 1.61.1 and Chromium Headless Shell 149.
The fixture has one root with 250 links and four local terminal pages.
The numbers below cover that shape. A chain of links must still run in order.

## Why four siblings waited

Kujo had already validated and grouped the four destinations. The session
then used a worker limit of one for the whole group. Even a static page
needs its own 500 ms observation interval. Running those four intervals
serially cost at least two seconds before page creation, navigation or PNG
capture. A quick crawl now passes the validated group size as its worker
limit when no explicit limit was supplied. At most four terminal siblings
overlap. Authenticated, external-opt-in and multi-viewport visits stay
outside this optimization. Normal crawls keep serial defaults.

Explicit `--quick --crawl` commands also load Playwright while Kujo reads
the configuration and validates the request. Only the validated provider
request launches a browser. This moves module loading outside the first
provider timing. Compare complete CLI time across versions.

## Results

| Median | Before | After |
|---|---:|---:|
| Cold CLI wall time | 5,964 ms | 3,809 ms |
| Cold CLI wall time per page | 1,193 ms | 762 ms |
| Cold CPU time | 4,851 ms | 5,079 ms |
| Sampled process tree peak | 314.6 MiB | 488.2 MiB |
| Sampled browser peak | 182.6 MiB | 347.4 MiB |

[Five alternating cold pairs](../../benchmarks/performance-memory/round-6/paired.jsonl)
show a 36.1% reduction. The cold 50% target would require 2,982 ms.
The browser still needs to start, capture the root, then visit the children.
The [three separate memory pairs](../../benchmarks/performance-memory/round-6/rss.jsonl)
include Kujo, Node and browser descendants. Sampling can miss short peaks
and RSS can count shared memory repeatedly. The extra renderers cost
memory. Use `--max-concurrency 1` for serial visits including when the
application depends on request order. Output order is stable in either mode.

[Watch sample](../../benchmarks/performance-memory/round-6/watch.jsonl)
uses one browser per checkout across six cycles. Exclude the first cycle
and subtract only the configured 1,000 ms sleep between successive CLI
results. The medians fell from 4,081 to 2,026 ms (50.4%). With sleep,
the intervals were 5,081 and 3,026 ms. A [repeat](../../benchmarks/performance-memory/round-6/repeat.jsonl)
measured 4,064 to 2,019 ms after the same subtraction (50.3%).
The two builds ran sequentially on a shared computer. There is no guarantee of a 50% improvement.

## Reproduction

Use the same installed browser, Kujo binary and locked bridge dependencies
in both checkouts. BASE points to 50bcd0d. Choose fresh output paths.

```sh
export KUJO_BIN="$(command -v kujo)"
python3 scripts/bench-crawl.py "$BASE" . paired.jsonl --iterations 5 --cases 5
python3 scripts/bench-crawl.py "$BASE" . rss.jsonl --sample-tree --iterations 3 --cases 5
python3 scripts/bench-crawl-watch.py "$BASE" . watch.jsonl
```

The checks compare ordered crawl records and PNG digests on the same
loopback origin. Every cycle requires five fresh contexts and five captures.
The CLI regression fixture holds all four sibling requests until every
sibling arrives. It also checks the position of an error emitted 400 ms
after a page starts its script.
