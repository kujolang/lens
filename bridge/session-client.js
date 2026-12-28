'use strict';
const net = require('node:net');
const { RESULT_BYTES } = require('./evidence');

// Keep the existing outer budget per serial page. Explicitly concurrent
// siblings share one interval. The server independently validates the batch.
function sessionDeadline(opts) {
  const count = Array.isArray(opts.crawlJobs) && !opts.maxConcurrency ? opts.crawlJobs.length : 1;
  return 180000 * Math.max(1, Math.min(4, count));
}

// A private, session-owned Unix socket; no auth state or job bodies on disk.
function captureInSession(opts) {
  const bootMs = process.uptime() * 1000;
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(process.env.LENS_SESSION_SOCKET);
    socket.setEncoding('utf8');
    let data = '', bytes = 0;
    const fail = () => { socket.destroy(); reject(new Error('Browser session unavailable')); };
    socket.setTimeout(sessionDeadline(opts), fail);
    socket.on('error', fail);
    socket.on('close', () => reject(new Error('Browser session unavailable')));
    socket.on('connect', () => socket.write(JSON.stringify(opts) + '\n'));
    socket.on('data', chunk => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > RESULT_BYTES) return fail();
      data += chunk;
    });
    socket.on('end', () => {
      try {
        const result = JSON.parse(data);
        if (result.metadata?.timings) result.metadata.timings.process_boot_ms = Math.round(bootMs * 100) / 100;
        resolve(result);
      }
      catch (_) { fail(); }
    });
  });
}
module.exports = { captureInSession, sessionDeadline };
