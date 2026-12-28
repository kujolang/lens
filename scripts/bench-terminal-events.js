'use strict';
// Isolate retained JS heap for four terminal pages. No browser, transport,
// fixture text or screenshot data is included in this measurement.
const { pushBounded, collectionStats } = require('../bridge/evidence');
const assert = require('node:assert/strict');
if (!global.gc) throw Error('Run with node --expose-gc');

function collect(compact) {
  const messages = [], failures = [];
  for (let i = 0; i < 200; i++) {
    // Fresh flat strings approximate separate messages arriving over IPC.
    const type = i % 3 ? 'log' : 'error';
    pushBounded(messages, {type, text: Buffer.alloc(12000, 32 + i % 90).toString()}, 1000,
      compact ? ({type}) => ({type}) : null);
    pushBounded(failures, {status: 500, url: Buffer.alloc(12000, 32 + i % 90).toString()}, 2000,
      compact ? () => ({}) : null);
  }
  return {messages, failures};
}

function measure(compact) {
  global.gc();
  const start = process.memoryUsage().heapUsed;
  const pages = Array.from({length: 4}, () => collect(compact));
  global.gc();
  const retained = process.memoryUsage().heapUsed - start;
  const counts = pages.map(({messages, failures}) => [
    messages.length, messages.filter(m => m.type === 'error').length, failures.length,
    collectionStats(messages), collectionStats(failures),
  ]);
  return {retained, counts};
}

collect(false);
collect(true);
for (let i = 0; i < 10; i++) {
  const pair = {};
  for (const key of (i % 2 ? ['after', 'before'] : ['before', 'after'])) {
    pair[key] = measure(key === 'after');
  }
  assert.deepEqual(pair.before.counts, pair.after.counts);
  assert.ok(pair.before.counts.every(([n,e,f]) => n && e && f));
  console.log(JSON.stringify({i, before_bytes:pair.before.retained, after_bytes:pair.after.retained,
    counts_per_page:pair.before.counts[0].slice(0,3)}));
}
