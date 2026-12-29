# Changelog

All notable changes to Lens are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

- Reuse the URL index throughout each crawl. Preserve breadth-first
  order and count previously queued pages against the same page budget.

- Keep one URL active by default in quick crawls to limit peak memory.
  Explicit `--max-concurrency 4` retains parallel sibling visits. Load
  Playwright alongside explicit quick crawl validation.

- Restore default Chromium JavaScript execution and four-way viewport
  scheduling. On macOS, initialize graphics alongside blank page setup and
  wait before navigation to protect the first canvas. See the
  [latency measurements](docs/audits/chromium-latency.md).

- Avoid repeated crawl URL checks and skip duplicate hrefs after applying
  the original evidence budgets. Keep duplicate link-check records in order.
- Release unused event text on terminal crawl pages after charging the
  original byte limits. Keep event counts and late errors.

- Remove per-request Node launches from owned sessions. Release the bridge
  between explicit watches of at least 60 seconds without crawl or config.
  These watches use one-shot provider metadata.
- Avoid redundant queue scans and terminal link and layout discovery.
  Send only the link fields Kujo consumes while charging the original bytes
  against evidence budgets.

- Batch up to four eligible terminal crawl pages per session request. Keep
  one active page by default. Explicit concurrency can overlap up to four
  isolated sibling captures. Preserve queue order, depth and page limits.
- Reduce session request allocations and young-generation memory. Check the
  full evidence budget before omitting unused link records from private IPC.
- Add direct Playwright, warm-host, endurance and paired CLI measurements.
  See the [performance and memory audit](docs/audits/performance-memory-hardening.md).

## [1.2.0] - 2026-12-22

- Verify browser workflows and the CLI with Kujo 1.11.0 while retaining the 1.4.0 minimum.
- Assemble report lines in one pass.

- Require Kujo 1.4.0 for isolated imports. Resolve browser and visual helpers
  from the installation while retaining the calling project's paths.
- Bound authentication and flow inputs, nested browser evidence, and private
  browser-session connections. Apply context deadlines to external opt-in runs.
- Preserve bounded browser evidence across the Kujo subprocess boundary and
  report over-limit results without repeating the capture.
- Publish run artifacts atomically and return exit 4 when structured artifacts, baselines,
  or integrations cannot be written. Append RunLedger records without
  rewriting history.
- Keep verbose check diagnostics off JSON stdout and honor watch intervals
  longer than 30 seconds.
- Prevent stale screenshots or diff images from being reported as current
  evidence. Verify the URL of existing visual baselines before reuse.
- Fail explicit flow assertions when dropped evidence prevents verification,
  and close proxy responses promptly when an upstream body is interrupted.

## [1.1.1] - 2026-10-21

- Require patched Node.js versions for browser bridge and release tooling.

- Reject symbolic links anywhere inside reused output and baseline artifact trees,
  including effective default output paths.
- Validate flow viewport tokens at the Kujo and browser boundaries so viewport
  names cannot escape screenshot or baseline directories.
- Make opt-in link checks non-following, DNS-pinned, and bounded by per-request
  and aggregate deadlines; broaden destructive-route filtering.
- Require a CLI-only high-trust opt-in before combining crawl with auth state.
- Bound and regular-file-check config, flow, Spec, auth, and RunLedger inputs
  before whole-file reads.
- Align the project manifest's minimum Kujo runtime with the documented and
  packaged 1.2.3 requirement, add a regression ratchet, and refresh active
  documentation/test-count contracts.
- Fix localhost target admission for userinfo, malformed IPv6 suffixes and ports.
- Redact complete URL userinfo, encoded parameter names, OAuth fragments, nested DOM evidence,
  network status text and accessibility errors before JSON serialization;
  preserve quoted and deeply nested evidence without fail-open fallbacks.
- Keep optional-check report/Eval verdicts and blocked-step walkthrough verdicts
  consistent with exit codes; avoid duplicate Spec findings in Eval output.
- Apply CLI bounds to file configuration and fix explicit fractional visual
  thresholds. Allow opted-in baseline updates to replace their metadata.
- Project accessibility evidence inside the browser and reduce visual-diff
  temporary array memory without changing pixel classification.
- Add browser privacy/verdict regressions and exhaustive byte-channel visual
  comparison tests in CI; pin the composite artifact upload Action.
- Enforce loopback HTTP(S)/WebSocket destinations in Chromium/Firefox, including
  redirects; block service workers in restricted contexts. WebKit now requires
  explicit external-access opt-in because worker sockets bypass its proxy.
- Bound evidence string/collection bytes with observable whole-value omissions;
  reject oversized bridge results and retain actionable warning/exit semantics.
- Pin CI's Kujo runtime and exercise destination policy across all browser engines.
- Correct the audit's recursive-binding claim: explicit `let` locals preserve
  nested keys under documented Kujo assignment semantics.

## [1.1.0] - 2026-09-07

- Keep unconfigured single checks one-shot; activate owned hosts for crawl/watch/configuration-driven checks.
- Flow text/presence/absence assertions wait for the declared state within their step timeout.
- Bound crawl frontier work to the page budget while preserving BFS order.
- Inspect excludes prefilled editable form values from selector/text evidence.

Lens 1.1.0 requires Kujo >=1.2.3 for private flow-program stdin.

### Performance and reliability

- Align release manifests and pin the compatibility fixture Python runtime;
  keep local fixture probes independent of runner proxy settings and accept
  structured browser-launch errors in missing-engine CI checks. Local fixture
  servers skip reverse DNS so macOS resolver stalls cannot block startup.

- Share browser processes across crawl pages and watch iterations with fresh
  contexts; retain Kujo's queue, safety checks, evidence and verdict policies.
- Add numeric phase timings, readiness reasons and browser/context/page counters.
- Replace networkidle with bounded DOM/network quiet observation while preserving
  existing late-evidence horizons; add an optional explicit readiness selector.
- Remove custom cursor interpolation, click ripples and unrecorded action sleeps.
  Native page screencasting writes the known WebM path directly, with click-only
  annotations, retained recording bounds and MP4 handling.
- Pin Playwright Core 1.61.1 and axe-core 4.11.4; install only the default Chromium
  headless shell. Node >=18 and the Node 20 development default remain supported.
- Bound context creation and cleanup, retain successful viewport and flow step
  evidence on teardown failure, capture uncaught page errors, and drain bridge stdout.
- Pass flow programs through private stdin; mask secret inputs and scrub known
  typed secrets from structured evidence and error logs.
- Extend fixture benchmarks and CI coverage for lifecycle, readiness, crawl,
  recording, watch, redaction and repeated development loops. Fix benchmark
  checkout selection to run Kujo from the selected checkout.
- Resolve nested crawl candidates against the page that supplied the links.
- Eight-run Linux medians: five-click flows 89.3% faster, recorded flows 70.6%
  faster, ten-page crawls 46.2% faster. Fresh default browser dependencies use
  63.6% less disk space. Small cold-check overheads and raw receipts are included
  in the [engineering report](docs/browser-runtime-upgrade.md).

## [1.0.1] - 2026-08-30

### Security
- User-selected output, baseline, Eval, RunLedger, and Howl destinations are
  validated before any write. Dangerous root/current-directory targets,
  final-target symlinks, type mismatches, missing file parents, and duplicate
  direct-file destinations now fail as invalid input.
- Visual baseline directory names and metadata now redact secret-bearing URLs
  and flow names, and HTML regression tests cover every user-controlled field.
- Terminal JSON/verbose summaries and flow reports, walkthroughs, validation
  output, Eval records, names, URLs, and artifact paths now pass through the
  final secret-redaction boundary.

### Scalability
- Browser evidence is bounded at 1,000 console messages, 2,000 network events,
  and 5,000 captured links per viewport, with explicit truncation findings.
- Custom viewport dimensions are capped at 4096×4096 and flow recordings at
  100 MiB; oversized recordings are removed with a warning finding.
- Added deterministic trivial, realistic, SPA, image-heavy, late-network, and
  many-link fixtures, machine-readable medians, and a labeled/manual CI
  regression comparison.

### CI
- Added Linux/macOS coverage across Node 18/20/22, installed/missing behavior
  for Chromium, Firefox, and WebKit, and full fixture-backed artifact/redaction
  coverage for checks, crawls, baselines, and recorded walkthroughs.

### Changed
- Version promoted to **1.0.1** across the CLI, manifests, spec, docs, and badge.

### Performance
- Added `--quick`, an opt-in agent repair profile that emits JSON, captures one
  desktop viewport, removes the settle delay, and keeps explicit CLI overrides.
- The launcher now prefers an installed Kujo runtime or sibling release build
  before falling back to the sibling debug build.
- Replaced the full Playwright package with Playwright Core and the optimized
  Chromium headless shell, reducing the bridge install footprint.
- The benchmark harness now prefers release Kujo and reports full and quick
  end-to-end medians.

### Fixed
- Invalid Playwright auth storage-state files now fail with exit 2 before the
  browser launches; errors do not expose file paths, JSON contents, or parser
  details. The same validation protects executed flows.
- Malformed or non-object browser-bridge output now becomes a structured exit-3
  provider failure instead of aborting on an uncaught JSON parse error.
- The reusable GitHub Action no longer interpolates inputs as shell source;
  quoted extra arguments are safely tokenized without command evaluation.
- Accessibility scan URLs, nested engine errors, and selector targets now pass
  through the final redaction sweep before entering reports or artifacts.
- Reusing an explicit `--out` directory now overwrites generated accessibility,
  visual-diff, and flow report artifacts instead of failing on stale files.
- Malformed flow JSON now returns an input error instead of aborting the Kujo VM.
- Malformed Spec JSON now returns an input error instead of aborting the Kujo VM.
- Document-relative and query-relative links now resolve against the current page correctly.
- Protocol-relative external links remain external during link checks and crawls.
- Secret-bearing links are requested with their real URL while artifacts retain only the redacted URL.
- Duplicate destinations captured across viewports no longer consume the link-check limit.
- `lens inspect` now emits valid selectors for `data-test` and `data-cy` elements.
- Hidden anchors are no longer included in captured link evidence.
- Flow screenshot names can no longer escape the run's screenshot directory.
- Executed flow steps now honor the flow's configured timeout.

## [1.0.0] - 2026-08-08

### Added
- Launch-readiness Eval metadata for the Kujo prelaunch review.
- **`lens inspect <url>`**: read-only selector discovery — lists a page's
  interactive elements (buttons, links, inputs, modal triggers) with suggested
  selectors + text, saved to `elements.json`. The key to authoring flows.
- **`lens flow --validate`**: dry-run that checks a flow's structure, required
  fields, and safety gating (per-step ok / INVALID / BLOCKED) without launching
  a browser. Add `--json` for a machine-readable verdict (for autonomous agents).
- **`examples/flow.schema.json`**: a JSON Schema for flow files (editor / lint
  validation). `docs/flow-authoring.md` gains an autonomous-agent loop (exit-code
  branching + failure taxonomy), and security, determinism, extensibility, and
  CI sections.
- **`docs/flow-authoring.md`**: turn a plain-English task into a flow JSON,
  including a copy-paste agent prompt; plus `examples/flows/account-modal.json`
  (open page → modal → toggle → verify next screen).
- **`scroll` flow step**: smooth-scroll to a selector or `y` position during an
  executed flow.
- **Visible cursor in recordings**: with `--record`, the walkthrough video shows
  a cursor that glides to each target and pulses on click (visual aid only;
  typed secrets are never shown).
- `examples/flows/site-journey.json` — an interactive, recorded journey example.
- Front-door `README.md` and a step-by-step `docs/getting-started.md` guide.
- `docs/enhancements.md` — an agent-executable, dependency-ordered backlog.
- `LICENSE` (MIT), this `CHANGELOG.md`, `CONTRIBUTING.md`, and CI.
- `scripts/bench.sh` — median benchmark harness with documented baselines.
- **Project config file** (`.lens.toml`, or `--config <path>`): project-level
  defaults with precedence defaults < file < CLI flags (Phase 1.1).
- **Custom viewports**: `--viewport 1024x768` (and config `viewports`) in
  addition to the `desktop`/`mobile` presets (Phase 1.3).
- **`--max-concurrency <n>`**: cap concurrent viewport captures (Phase 1.3).
- **`--settle-ms <n>`**: configurable post-readiness settle window (Phase 1.2).
- **`--perf`**: opt-in performance metrics (LCP/CLS/TTFB/FCP) written to
  `metrics.json` with a `LENS-PERF` threshold check (Phase 2.1).
- **`--throttle <profile>` / `--device <name>`**: network throttling and device
  emulation (Chromium) (Phase 2.2).
- **`--browser <chromium|firefox|webkit>`**: select the browser engine; absent
  engines degrade honestly with exit 3 (Phase 2.3).
- **`--auth-file <path>`**: opt-in auth storage-state injection. Contents stay
  inside Playwright — never logged, never written to any artifact (Phase 2.4).
- **`--crawl` / `--max-depth` / `--max-pages`**: bounded, same-origin,
  safety-gated crawl writing `crawl.json` with per-page health (Phase 2.5).
- **`--html`**: self-contained `lens-report.html` (escaped, screenshots
  embedded, findings by severity) (Phase 3.1).
- **`--watch` / `--watch-interval`**: re-run on an interval until interrupted
  (Phase 3.2).
- **`--ledger <path>`**: append a RunLedger-compatible JSONL record (Phase 3.3).
- **`--howl <path>`**: write a Howl pass/fail summary (Phase 3.4).
- **`action.yml`**: reusable GitHub composite Action that runs Lens and uploads
  the report as a CI artifact (Phase 3.5).
- **`lens flow --execute`**: real interactive flow execution — click, type,
  wait_for_*, and assert_* steps run in a live browser session with per-step
  results, still gated by the full flow safety model (Phase 4.1).
- **`--record`**: record the flow session to `video/walkthrough.webm` (Phase 4.2).
- **`--walkthrough`**: a shareable `walkthrough.html` — recording + synchronized
  step timeline + verdict + tamper-evident run fingerprint (Phase 4.3).
- **Overflow offending-element detection**: horizontal-overflow findings now
  name the specific oversized element(s) and their width (Phase 4.4).

### Project & robustness
- Version promoted to **1.0.0**, single-sourced via `lens_version()`.
- `examples/` directory (`.lens.toml`, read-only + interactive flows, a spec);
  docs now reference real, runnable example paths.
- CI gained an **end-to-end job** that runs `lens check` + `lens flow --execute`
  against real Chromium and asserts artifacts/exit codes; bridge unit tests
  (`bridge/test/`) and `flow-bridge` syntax check added.
- Community-health files: `SECURITY.md`, `CODE_OF_CONDUCT.md`, issue + PR
  templates, `CODEOWNERS`, `.editorconfig`, `.nvmrc`, and a Node `>=18` engines
  constraint.
- Flow files are capped at 200 steps to bound untrusted input (the Kujo VM can
  abort uncatchably on pathological nesting/size).

### Fixed
- **Verbose-log redaction**: `--verbose` now redacts target URL secrets and
  `--auth-file` paths before printing the browser bridge command.
- **Documentation freshness**: the reference, spec, README, and getting-started
  guide now describe the current 0.9.0 surface instead of older pre-execution
  flow limitations.
- **Heavy-site reliability**: both bridges cap the network-idle wait (~3.5s)
  instead of waiting the full page timeout, fixing `bridge produced no output`
  on public sites whose network never goes idle (analytics, long-polling).
- **UTF-8-safe `html_escape`**: the HTML report no longer crashes
  (`Index out of bounds`) on multi-byte characters — the Kujo VM's `len()` is
  byte length while string indexing is per character.
- **Walkthrough video**: finalize the recording by scanning the video dir after
  context close (handles `target="_blank"` second tabs and the previously racy
  rename), so `walkthrough.html` always points at an existing
  `video/walkthrough.webm`; added an inline download fallback for browsers that
  don't play webm.

### Security
- Verbose bridge command logging now uses the same defense-in-depth posture as
  artifacts: URL secrets are redacted and auth storage-state paths are masked.
- Typed-input values (e.g. credentials in `type` steps) are redacted to
  `[REDACTED]` in `flow.json`, and the internal `flow-program.json` handoff is
  deleted immediately after the bridge consumes it — no secret reaches any
  artifact, walkthrough, or report.

### Changed
- Root project metadata in `kujo.toml` now matches the released `0.9.0`
  package/spec version.
- Browser bridge now captures viewports **concurrently** instead of
  sequentially (~37% faster wall-clock on realistic pages; neutral on trivial
  ones). Output order remains deterministic.
- **Event-driven readiness**: the bridge now waits for `networkidle` (bounded
  by the page timeout) plus a short, configurable settle window, replacing the
  flat 500 ms wait — more accurate on real apps, no flat tax on fast pages
  (Phase 1.2).
- The former `docs/README.md` reference manual moved to `docs/reference.md`.

## [0.6.0] - 2026-05-31

### Added
- `lens check <url>` — browser checks: page load, console errors, network
  failures, blank-page detection, horizontal overflow, screenshots.
- Same-origin, opt-in, shallow link checking (`--check-links`).
- Spec-backed deterministic assertions (`--spec`) and Eval output (`--eval-out`).
- Safe browser flows (`lens flow`) with a strict safety model.
- Visual baselines and pixel diffing (`--baseline` / `--compare-baseline`).
- axe-core automated accessibility scanning (`--accessibility` / `--a11y`).
- Centralized secret redaction across every artifact and report.
- Stable JSON report (`schema_version: 1`), exit codes 0–4, Agent Repair Brief.
