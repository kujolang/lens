#!/usr/bin/env node
'use strict';
// Session supervisor: Kujo retains the queue, policy and reporting. This host
// accepts only observation jobs and owns at most one browser process. No daemon
// discovery, persistent auth files, shared profiles, TCP listener or flow replay.
const fs = require('node:fs');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline');
const { spawn } = require('node:child_process');
const { BrowserHost } = require('./runtime');
const { serializeResult } = require('./evidence');
const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_CLIENTS = 32;

// One private request owns the browser through the whole batch. Only Kujo
// chooses URLs, depth and output paths. These terminal pages have no further
// discovery work. Each page gets the ordinary isolated viewport capture.
async function captureLeaves(opts, host, cancelled) {
  const { captureViewport, mapWithConcurrency } = require('./browser-bridge');
  const jobs = opts.crawlJobs;
  if (!Array.isArray(jobs) || !jobs.length || jobs.length > Math.min(opts.maxConcurrency || 4, 4)
      || opts.viewports.length !== 1 || opts.authFile || opts.allowExternal
      || jobs.some(job => !job || typeof job.url !== 'string' || typeof job.dir !== 'string'))
    throw Error('Invalid crawl batch');
  const parallel = opts.maxConcurrency > 1;
  // A parallel group holds one lease. The default serial path can retire
  // and replace a failed browser before the next page, without replay.
  const shared = parallel ? await host.acquire(opts.browser) : null;
  const stats = { contexts_created: 0, pages_created: 0 };
  let retire = false;
  const results = await mapWithConcurrency(jobs, opts.maxConcurrency || 1, async job => {
    if (cancelled()) return { duration_ms: 0, viewports: [] };
    const started = Date.now();
    try {
      const browser = shared || await host.acquire(opts.browser);
      const vp = await captureViewport(browser, job.url, opts.viewports[0], opts.timeout * 1000,
        job.dir, { ...opts, terminal: true, captureStats: stats });
      if (vp.context_cleanup_failed || (!parallel && browser.contexts().length)) {
        if (parallel) retire = true;
        else await host.close();
      }
      // Only fields used by provider_failed and assess_page cross the transport.
      // Preserve event multiplicity and console types, including late errors.
      return { duration_ms: Date.now() - started, viewports: [{
        navigation_error: vp.navigation_error, screenshot: vp.screenshot,
        console_messages: vp.console_messages.map(({type}) => ({type})),
        network_events: vp.network_events.map(() => ({})),
        dom_summary: vp.dom_summary && { body_text_length: vp.dom_summary.body_text_length,
          error: vp.dom_summary.error },
      }] };
    } catch {
      if (parallel) retire = true;
      else await host.close();
      return { duration_ms: Date.now() - started, viewports: [] };
    }
  });
  if (shared && (retire || !shared.isConnected() || shared.contexts().length)) await host.close();
  return { jobs: results, metadata: { contexts_created: stats.contexts_created,
    pages_captured: results.filter(r => r.viewports[0]?.dom_summary && !r.viewports[0].dom_summary.error).length } };
}

function session(idleMs = 60000) {
  const host = new BrowserHost();
  let busy = false, stopped = false, timer, contexts = 0, pages = 0;
  function idle() {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => host.close(), idleMs);
    timer.unref();
  }
  return {
    host,
    async execute(opts, cancelled) {
      if (busy || stopped) return JSON.stringify({ viewports: [], provider_errors: ['Browser session busy'] });
      busy = true;
      clearTimeout(timer);
      try {
        const bridge = require('./browser-bridge');
        const result = opts.crawlJobs ? await captureLeaves(opts, host, cancelled) : await bridge.capture(opts, host);
        contexts += result.metadata.contexts_created || 0;
        pages += result.metadata.pages_captured || 0;
        result.metadata.session = { browser_launches: host.launches, contexts_created: contexts, pages_captured: pages };
        return opts.crawlJobs ? serializeResult(result).json : bridge.serializeCapture(result, opts).json;
      } finally { busy = false; idle(); }
    },
    get busy() { return busy; },
    async close() {
      stopped = true;
      clearTimeout(timer);
      await host.close();
    },
  };
}

// Keep the standalone socket API for existing bridge clients.
async function serve(socketPath, { idleMs = 60000 } = {}) {
  const service = session(idleMs);
  const { host } = service;
  const sockets = new Set();
  const server = net.createServer(socket => {
    if (sockets.size >= MAX_CLIENTS) return socket.destroy();
    let ownsJob = false;
    sockets.add(socket);
    socket.on('close', () => {
      sockets.delete(socket);
      // An abandoned request must not retain a busy browser/auth context.
      if (ownsJob) void host.close();
    });
    socket.on('error', () => {});
    socket.setTimeout(180000, () => socket.destroy());
    let input = Buffer.allocUnsafe(4096), bytes = 0, accepted = false;
    socket.on('data', async chunk => {
      if (accepted) return socket.destroy();
      if (bytes + chunk.length > MAX_REQUEST_BYTES) return socket.destroy();
      if (bytes + chunk.length > input.length) {
        const larger = Buffer.allocUnsafe(Math.min(MAX_REQUEST_BYTES, Math.max(input.length * 2, bytes + chunk.length)));
        input.copy(larger, 0, 0, bytes);
        input = larger;
      }
      chunk.copy(input, bytes);
      bytes += chunk.length;
      if (!chunk.includes(10)) return;
      accepted = true;
      if (service.busy) return socket.end(JSON.stringify({ viewports: [], provider_errors: ['Browser session busy'] }));
      ownsJob = true;
      try {
        const opts = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input.subarray(0, bytes)));
        input = null;
        if (!opts || typeof opts.url !== 'string' || !Array.isArray(opts.viewports)) throw new Error('Invalid job');
        socket.setTimeout(require('./session-client').sessionDeadline(opts));
        socket.end(await service.execute(opts, () => socket.destroyed));
      } catch (_) {
        socket.end(JSON.stringify({ viewports: [], provider_errors: ['Browser session capture failed'] }));
      } finally { ownsJob = false; }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, resolve); });
  fs.chmodSync(socketPath, 0o600);
  return {
    host,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => server.close(resolve));
      await service.close();
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args[0]) throw new Error('Session child is required');
  // A nonce distinguishes control frames from ordinary CLI output. Only
  // the Kujo child receives it. Do not pass it to Playwright or the browser.
  const prefix = 'LENS_' + randomBytes(24).toString('hex') + ':';
  const service = session();
  const child = spawn(args[0], args.slice(1), {
    stdio: ['pipe', 'pipe', 'inherit'], detached: true,
    env: { ...process.env, LENS_SESSION_PIPE: prefix, LENS_SESSION_OWNER: String(process.pid) },
  });
  let stopping = false;
  async function stop(code, signal) {
    if (stopping) return;
    stopping = true;
    const force = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch (_) {}
      process.exit(code);
    }, 3000);
    if (signal) { try { process.kill(-child.pid, signal); } catch (_) {} }
    await service.close();
    if (signal && child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => child.once('exit', resolve));
    }
    clearTimeout(force);
    process.exitCode = code;
  }
  child.once('error', () => stop(3));
  child.once('close', (code, signal) => stop(code ?? (signal === 'SIGINT' ? 130 : 143)));
  process.once('SIGINT', () => stop(130, 'SIGINT'));
  process.once('SIGTERM', () => stop(143, 'SIGTERM'));
  child.stdin.on('error', () => { if (!stopping) void stop(3, 'SIGTERM'); });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  // Load the module while Kujo parses the CLI and validates crawl policy.
  // Only a validated request can launch a browser. Let the normal request
  // path report dependency failures, including when validation exits early.
  if (args.includes('--quick') && args.includes('--crawl')) {
    try { require('playwright-core'); } catch { /* handled by execute */ }
  }
  for await (const line of lines) {
    if (!line.startsWith(prefix)) {
      if (!process.stdout.write(line + '\n')) await require('node:events').once(process.stdout, 'drain');
      continue;
    }
    let reply;
    try {
      if (Buffer.byteLength(line) > MAX_REQUEST_BYTES) throw Error('oversized job');
      const argv = JSON.parse(line.slice(prefix.length));
      if (!Array.isArray(argv) || argv[0] !== 'node') throw Error('invalid job');
      const opts = require('./browser-bridge').parseArgs(argv.slice(2));
      const deadline = require('./session-client').sessionDeadline(opts);
      const timer = setTimeout(() => { void stop(3, 'SIGTERM'); }, deadline);
      try { reply = await service.execute(opts, () => stopping || child.stdin.destroyed); }
      finally { clearTimeout(timer); }
    } catch {
      reply = JSON.stringify({ viewports: [], provider_errors: ['Browser session capture failed'] });
    }
    if (!stopping && !child.stdin.destroyed) child.stdin.write(reply + '\n');
  }
}
if (require.main === module) main().catch(() => { console.error('Browser session failed'); process.exitCode = 3; });
module.exports = { serve };
