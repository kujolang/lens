# Security Policy

## Reporting a vulnerability

Please report security issues privately rather than opening a public issue.
Email **me@robertdevore.com** with details and reproduction steps. You'll get an
acknowledgement within a few business days.

## Lens's security model

Lens is built local-first and evidence-based, with a deliberately small attack
surface. Key guarantees:

- **Localhost-only by default.** Only `localhost` / `127.0.0.1` / `::1` are
  allowed; any other host requires the explicit `--allow-external` flag.
- **Observe, don't mutate.** Outside an explicit, opted-in `--execute` flow,
  Lens never clicks, types, submits forms, or logs in. Flow execution is gated
  by a safety model (clicks need `safe: true`, destructive targets need
  explicit opt-in, secret fields need `secret: true`).
- **Centralized secret redaction.** Bearer tokens, JWTs, basic-auth
  credentials, sensitive query parameters, and `key=value` secrets are redacted
  from **every** artifact and report (`src/redact.kujo`), applied at capture, at
  finding construction, and as a final sweep. Nested accessibility scan data,
  including page-derived selector targets and engine errors, is swept too.
  String leaves are redacted before JSON encoding; encoded URL parameter names
  and credential-bearing fragments are covered.
- **Never stored at all:** request/response bodies, cookies, and auth headers.
  The network capture is a strict whitelist.
- **Typed-input safety.** Values typed in a flow (e.g. credentials) are redacted
  to `[REDACTED]` in `flow.json`. The internal program arrives through private,
  unlinked stdin storage. The bridge reads authentication state once from a
  bounded regular file and passes the validated object to Playwright. Lens
  keeps the file contents and parse details out of diagnostics and artifacts.
- **Verbose logs are sanitized.** `--verbose` keeps diagnostic bridge-command
  output useful while redacting secret-bearing URLs and masking `--auth-file`
  paths.
- **CI inputs are data, not shell code.** The composite Action passes inputs via
  environment variables and tokenizes extra arguments without shell evaluation.
- **Installed code resolution.** The launcher isolates Kujo module resolution
  and starts browser and visual helpers from its installation. Relative project
  configuration and output still use the caller's working directory.
- **Write destinations are validated.** Lens refuses root/current-directory
  artifact targets, final-target symlinks, file/directory type mismatches,
  missing parents for direct files, and duplicate Eval/RunLedger/Howl paths.
  Workspace-relative ancestor symlinks are rejected; absolute-path ancestors
  follow normal host filesystem semantics (for example, macOS `/tmp`).
- **Bounded evidence and visuals.** Per viewport, Lens retains at most 1,000
  console messages, 2,000 failed network events, and 5,000 links. Custom
  viewports are capped at 4096×4096; recordings above 100 MiB are removed and
  reported as warnings.
- **Baseline identifiers are redacted.** Secret-bearing URLs and flow names are
  redacted before they become baseline directory names or metadata.

## Browser network policy

Restricted Chromium/Firefox contexts route HTTP(S) and WebSockets through a
per-context loopback proxy. Every redirect hop and connection is admitted at
the proxy, with allowed names pinned to loopback addresses. Service workers are blocked in
restricted contexts. Blocked requests produce a failed capture, never a clean
pass. `--allow-external` (flow JSON: `allow_external: true`) restores ordinary
browser networking, including service workers, for trusted applications.

WebKit refuses restricted captures before opening a page because its native
worker WebSockets can bypass the proxy on macOS. Use Chromium/Firefox for
restricted runs, or explicitly enable external access for trusted WebKit runs.
This is an HTTP(S)/WebSocket policy, **not an OS sandbox**: it does not isolate
hostile browser code, WebRTC/UDP, local processes or browser vulnerabilities.

Evidence strings above 16 KiB are omitted whole. Captured dictionaries and
arrays share a byte budget, and bridge results above 16 MiB fail explicitly.
Omissions set `byte_limit_reached`
and produce a warning (inspect exits 1). These limits bound retained and
projected evidence, not the page's own heap or browser-protocol event buffers.

Output directories and their parents must be controlled by the invoking user.
Final-path checks do not defend against a concurrent local user replacing paths
or symlinks. Use separate output directories for concurrent runs; sharing a
mutable output directory is unsupported.

## Caveats to be aware of

- **Recordings can film on-screen content.** With `--record`, a video may show
  whatever the page renders. Password fields render masked, but review
  recordings before sharing them externally.
- **`--allow-external`, `--auth-file`, and `--allow-authenticated-crawl` are powerful.** Only point Lens at
  hosts and credentials you control.

## Scope

Lens is **not** a security scanner — it does not check CSP, cookie security,
HTTPS configuration, or XSS. Reports of "Lens doesn't detect <web vuln>" are out
of scope; reports of Lens itself leaking secrets, escaping localhost, or
executing unintended actions are in scope and very welcome.

## Browser session lifetime

Unconfigured single checks and explicit long watches without crawl or config
use one-shot browsers. The launcher uses private child pipes for owned sessions.
A random per-launch prefix distinguishes Kujo observation requests from user
output. The host rejects requests over 1 MiB and runs one job at a time.
The standalone Unix socket adapter still limits connections to 32. Kujo
continues to gate URLs and redact evidence. Contexts, cookies and storage are
never reused across captures. Requests and responses are bounded in memory,
not logged or persisted. Browser crashes are not replayed; later jobs may start
a replacement. Idle browsers close after 60 seconds; ordinary command termination
closes the host. No shared profile or cross-command daemon is installed.

Native recording decorations are enabled only for click actions using a fixed
label. Typing/navigation annotations are disabled. Known secret input values are
scrubbed from structured flow results and secret inputs are visually masked.
This does not remove other sensitive account content from rendered pixels.
