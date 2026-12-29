# Lens resource measurements

The [audit](../../docs/audits/performance-memory-hardening.md) records the
machine, revisions, limitations and interpretation. These are synthetic
loopback trials. No customer URLs, page data or authentication state are stored.

The [crawl scale audit](../../docs/audits/crawl-scale.md) covers the
joint five-page budget, controller experiment and 200-page measurements
in `round-8/`.

## Reading the receipts

- `direct.jsonl` runs Playwright without Lens. It uses the same Chromium,
  page sizes, local content, screenshots and observation delays. It omits
  Lens policy, readiness, checks and reports. It is a control for the cost
  of rendering, not a substitute for production verification.
- `before.jsonl` measures the unmodified Lens capture host. `small.jsonl`
  and `two.jsonl` exercise 4 and 2 MiB V8 semi-spaces. Each process alternates
  one quick desktop page and eight image-heavy viewports at concurrency
  four and eight for ten cycles. These measure host reuse. The first job
  includes cold module work. The launch record separately measures loading
  Playwright and launching Chromium.
- `endurance.jsonl` contains 100 sequential warm-host checks with a 4 MiB
  semi-space. Each starts a fresh context and must capture a screenshot,
  have no provider or network errors, and leave zero contexts.
- `cpu.jsonl` alternates the unmodified and indexed Kujo implementations
  ten times each. CPU is user seconds for the whole invocation, including
  source loading and tagging. Wall times for each phase are milliseconds.
- `compile.jsonl` alternates six Node starts with and without a temporary
  module compile cache. Each requires the locked playwright-core from
  bridge/. CPU counters are microseconds. The first cached run seeds it.
  The experiment did not change the installed runtime.

RSS and heap sizes are bytes. RSS is summed over descendants and can double
count shared pages. Each peak is the maximum sampled simultaneous RSS, with
per-role fields at that instant. Samples start about 75 ms apart plus the
cost of walking the tree. Short spikes can be missed. Retained samples are
taken after context closure, near the end of a 180 ms observation interval.
On this Mac the OS refused private memory accounting on child processes.
Ignore USS when incomplete is set. A zero there is **missing data**.

## Reproduction

Use the same Kujo, Node, Playwright, headless shell and Python for both
checkouts. Install the locked bridge dependencies and browser in each.
Run from the candidate root with BASE pointing to a clean baseline checkout.
The measurement scripts follow the existing Python fixture harness. They
use psutil for process accounting only, outside Lens.

```sh
export KUJO_BIN="$(command -v kujo)"
OUT="$(mktemp -d)"
python3 scripts/bench-tree.py direct 10 "$OUT/direct.jsonl"
python3 scripts/bench-tree.py lens 10 "$OUT/default.jsonl"
python3 scripts/bench-tree.py lens 10 "$OUT/small.jsonl" --semi-space 4
python3 scripts/bench-tree.py lens 10 "$OUT/two.jsonl" --semi-space 2
python3 scripts/bench-tree.py endurance 100 "$OUT/endurance.jsonl" --semi-space 4
python3 scripts/bench-crawl.py "$BASE" . "$OUT/pairs.jsonl" --iterations 10
python3 scripts/bench-crawl.py "$BASE" . "$OUT/scale.jsonl" --sample-tree --iterations 1 --cases 5 10 1 25 50 100
python3 scripts/bench-summary.py "$OUT"/*.jsonl > "$OUT/summary.json"
```

For the baseline host run the candidate's bench-tree.py by absolute path
from the baseline working directory. The host loads the bridge from the
working directory. The standalone host harness needs the explicit
semi-space flag to match the shell launcher.

The paired CLI harness alternates ordering. Each pair uses the same ephemeral
loopback origin and fresh output directories. It checks verdict, page count,
single launch, capture counts, ordered page summaries and screenshot hashes.
The hashes can differ across runs due to the port and rendering environment.
Resource trials include sampling overhead. Per-role maxima in CLI trials
occur independently and must not be summed. CPU times use the operating
system's reaped-child accounting. Report tails as descriptive nearest ranks,
especially for ten samples where p95 equals the maximum.

For a pinned worker, set `--max-rss-mib` on bench-tree.py to an approved
RSS budget based on repeated clean trials. The output survives a budget
failure. Rebaseline only with the previous and candidate receipts, browser
and runtime revisions, equivalence checks, and a reviewed reason for growth.
Keep time thresholds advisory on shared CI. Test lifecycle counts, payload
budgets and output equivalence on every change.

### Additional IPC and crawl experiments

`serial.jsonl` contains three paired resource trials of the serial batch
prototype with four pages per request. It used the 4 MiB host setting.
The final version also retires failed serial contexts before continuing
and accounts for each page in the outer deadline.

To reproduce the queue probe in scratch copies, create the same synthetic
input in each tree and run the following from its root. Do not overwrite
existing project files.

```sh
node -e 'let links=Array.from({length:3500},(_,i)=>({href:"/page/"+i,text:"page",title:"",aria_label:""}));require("fs").writeFileSync("many.json",JSON.stringify({viewports:[{name:"desktop",links}]}))'
cat >profile.kujo <<'KUJO'
from src.provider import extract_all_links
from src.crawl import collect_queue_candidates, enqueue_candidates
let data := parse_json(read_file("many.json"))
let start := current_timestamp()
let links := extract_all_links(data)
let middle := current_timestamp()
let candidates := collect_queue_candidates(data, "http://localhost/", array("http://localhost/"), array(), 100)
let frontier := enqueue_candidates(array(), candidates, 1, array("http://localhost/"), 2, 100)
print(to_json({"links":len(links),"tag_ms":middle-start,"frontier":len(frontier),"queue_ms":current_timestamp()-middle}))
KUJO
kujo run profile.kujo
```

`scale.jsonl` records the exploratory sweep. Cases 5, 10, 1 and 25 used
the automatic two-page overlap experiment. Cases 50 and 100 used the
serial default. `default-scale.jsonl` repeats 1, 5, 10 and 25 on the final
serial implementation. Use these last four pairs for default comparisons.

`pairs.jsonl` is the early two-sibling scheduling experiment on the
indexed and compacted candidate, before host heap tuning and the final
serial scheduling choice. Its latency improvement came with higher peak
RSS in the separate scale diagnostics. Do not treat it as release timing.
`final-pairs.jsonl` is the matched comparison for the shipped defaults in
this change. Both use case order 5, 10, dense, trivial, realistic, mixed.

`base-runtime.json` and `after-runtime.json` come from the existing
`python3 scripts/bench-runtime.py 10 OUTPUT` harness. They include raw
samples and bridge phases. Inspect and flow cases invoke the Node bridge
directly. Crawl and repeated check cases include the shell and Kujo.
`base-check.json` and `after-check.json` are the existing
`bash scripts/bench.sh 10 OUTPUT` median receipts. Only the paired CLI
harness supplies individual trial data for quick and full checks.

`evidence.jsonl` profiles the opt-in accessibility, metrics, HTML and
visual comparison path. Run a fixture server with
`python3 scripts/benchmark-fixture-server.py --port 18674`, then run
`node scripts/bench-evidence.js "$BASE" http://127.0.0.1:18674/trivial "$OUT/evidence.jsonl" 10`.
Each checkout creates an independent baseline before timing. The
script requires a passing verdict, recorded accessibility and metrics
timings, one captured page, no visual difference and identical PNGs.

`flow-control.jsonl` repeats the one-click case of bench-runtime.py in
alternating order using the same Handler, ten pairs, the same visit and
click steps, a 10,000 ms flow timeout, and the direct flow-bridge.js
command in each checkout. Both steps must pass. These are diagnostic
samples of identical production code, useful for assessing host variance.

`direct-small.jsonl` and `host-confirm.jsonl` repeat the direct and Lens
host commands with the same `--semi-space 4` option on **both** runs.
`quick-controls.jsonl` uses bench-crawl.py with
`--cases image-heavy late-network many-links --iterations 10`.

`trivial-confirm.jsonl` adds twenty alternating quick checks with
`--cases trivial --iterations 20`. [Distribution table](distribution.tsv)
includes min, median, p90, p95, max and population standard deviation in the
raw units above, rounded to three decimals. It uses bench-summary.py on
the host, paired CLI and runtime receipts and the same summarizer on
wall times from the evidence and one-click control pairs. Rows with one
observation describe a single diagnostic and cannot estimate variance.
