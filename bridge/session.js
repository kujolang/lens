#!/usr/bin/env node
'use strict';
// Session supervisor: Kujo retains the queue, policy and reporting. This host
// accepts only observation jobs and owns at most one browser process. No daemon
// discovery, persistent auth files, shared profiles, TCP listener or flow replay.
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { BrowserHost } = require('./runtime');
const { serializeResult } = require('./evidence');
const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_CLIENTS = 32;

// One private request owns the browser through the whole batch. Only Kujo
// chooses URLs, depth and output paths. These terminal pages have no further
// discovery work. Each page gets the ordinary isolated viewport capture.
async function captureLeaves(opts, host, socket) {
  const { captureViewport, mapWithConcurrency } = require('./browser-bridge');
  const jobs = opts.crawlJobs;
  if (!Array.isArray(jobs) || !jobs.length || jobs.length > Math.min(opts.maxConcurrency || 4, 4)
      || opts.viewports.length !== 1 || opts.authFile || opts.allowExternal
      || jobs.some(job => !job || typeof job.url !== 'string' || typeof job.dir !== 'string'))
    throw Error('Invalid crawl batch');
  socket.setTimeout(require('./session-client').sessionDeadline(opts));
  const parallel = opts.maxConcurrency > 1;
  // A parallel group holds one lease. The default serial path can retire
  // and replace a failed browser before the next page, without replay.
  const shared = parallel ? await host.acquire(opts.browser) : null;
  const stats = { contexts_created: 0, pages_created: 0 };
  let retire = false;
  const results = await mapWithConcurrency(jobs, opts.maxConcurrency || 1, async job => {
    if (socket.destroyed) return { duration_ms: 0, viewports: [] };
    const started = Date.now();
    try {
      const browser = shared || await host.acquire(opts.browser);
      const vp = await captureViewport(browser, job.url, opts.viewports[0], opts.timeout * 1000,
        job.dir, { ...opts, captureStats: stats });
      if (vp.context_cleanup_failed || (!parallel && browser.contexts().length)) {
        if (parallel) retire = true;
        else await host.close();
      }
      // Only fields used by provider_failed and assess_page cross the socket.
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

async function serve(socketPath, { idleMs = 60000 } = {}) {
  const host = new BrowserHost();
  const sockets = new Set();
  let busy = false, stopped = false, timer, contexts = 0, pages = 0;
  function idle() {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => host.close(), idleMs);
    timer.unref();
  }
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
      if (busy) return socket.end(JSON.stringify({ viewports: [], provider_errors: ['Browser session busy'] }));
      busy = true;
      ownsJob = true;
      clearTimeout(timer);
      try {
        const opts = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input.subarray(0, bytes)));
        input = null;
        if (!opts || typeof opts.url !== 'string' || !Array.isArray(opts.viewports)) throw new Error('Invalid job');
        const bridge = require('./browser-bridge');
        const result = opts.crawlJobs ? await captureLeaves(opts, host, socket) : await bridge.capture(opts, host);
        contexts += result.metadata.contexts_created || 0;
        pages += result.metadata.pages_captured || 0;
        result.metadata.session = { browser_launches: host.launches, contexts_created: contexts, pages_captured: pages };
        socket.end(opts.crawlJobs ? serializeResult(result).json : bridge.serializeCapture(result, opts).json);
      } catch (_) {
        socket.end(JSON.stringify({ viewports: [], provider_errors: ['Browser session capture failed'] }));
      } finally { ownsJob = false; busy = false; idle(); }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, resolve); });
  fs.chmodSync(socketPath, 0o600);
  return {
    host,
    async close() {
      stopped = true;
      clearTimeout(timer);
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => server.close(resolve));
      await host.close();
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args[0]) throw new Error('Session child is required');
  // /tmp keeps Unix socket paths below macOS's short path limit. mkdtemp uses
  // an unpredictable name and the directory is accessible only to this user.
  const directory = fs.mkdtempSync('/tmp/lens-session-');
  fs.chmodSync(directory, 0o700);
  const socketPath = path.join(directory, 'runtime.sock');
  let service;
  try { service = await serve(socketPath); }
  catch (error) { fs.rmSync(directory, { recursive: true, force: true }); throw error; }
  const child = spawn(args[0], args.slice(1), {
    stdio: 'inherit', detached: true,
    env: { ...process.env, LENS_SESSION_SOCKET: socketPath, LENS_SESSION_OWNER: String(process.pid) },
  });
  let stopping = false;
  async function stop(code, signal) {
    if (stopping) return;
    stopping = true;
    const force = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch (_) {}
      fs.rmSync(directory, { recursive: true, force: true });
      process.exit(code);
    }, 3000);
    if (signal) { try { process.kill(-child.pid, signal); } catch (_) {} }
    await service.close();
    if (signal && child.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => child.once('exit', resolve));
    }
    fs.rmSync(directory, { recursive: true, force: true });
    clearTimeout(force);
    process.exitCode = code;
  }
  child.once('error', () => stop(3));
  child.once('exit', (code, signal) => stop(code ?? (signal === 'SIGINT' ? 130 : 143)));
  process.once('SIGINT', () => stop(130, 'SIGINT'));
  process.once('SIGTERM', () => stop(143, 'SIGTERM'));
}
if (require.main === module) main().catch(() => { console.error('Browser session failed'); process.exitCode = 3; });
module.exports = { serve };
