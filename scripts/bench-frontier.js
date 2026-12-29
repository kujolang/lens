'use strict';
// Measure Kujo scheduling and private IPC independently of browser rendering.
// Each branch links back to an existing entry and adds one new leaf. The
// 200-page limit must exclude the final leaf and keep the exact BFS order.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');

async function measure(root) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-frontier-'));
  const prefix = 'fixture:';
  let child;
  try {
    fs.cpSync(path.resolve(root, 'src'), path.join(work, 'src'), {recursive:true});
    fs.copyFileSync(path.join(__dirname, 'bench-frontier.kujo'), path.join(work, 'bench.kujo'));
    child = spawn(process.env.KUJO_BIN || 'kujo', ['run','bench.kujo','--isolated-imports'], {
      cwd:work, timeout:60000, stdio:['pipe','pipe','inherit'],
      env:{...process.env, LENS_SESSION_PIPE:prefix, BENCH_OUT:work},
    });
    const done = once(child, 'close');
    let requests = 0, result;
    for await (const line of createInterface({input:child.stdout})) {
      if (!line.startsWith(prefix)) {
        result = JSON.parse(line);
        continue;
      }
      const argv = JSON.parse(line.slice(prefix.length));
      const index = argv.indexOf('--crawl-jobs');
      const url = new URL(argv[argv.indexOf('--url') + 1]);
      const suffix = url.pathname.split('/').pop();
      const page = {viewports:[{console_messages:[], network_events:[], dom_summary:{body_text_length:60},
        links:[{href:'/branch/0'}, {href:'/leaf/' + suffix}]}]};
      const response = index < 0 ? page : {jobs:JSON.parse(argv[index+1]).map(() => page)};
      child.stdin.write(JSON.stringify(response) + '\n');
      requests++;
    }
    assert.equal((await done)[0], 0);
    assert.equal(requests, 125);
    assert.equal(result.visited_count, 200);
    assert.equal(result.pages.length, 200);
    result.pages.forEach((page, i) => {
      const expected = i === 0 ? '/' : i <= 100 ? '/branch/' + (i-1) : '/leaf/' + (i-101);
      assert.equal(page.url, 'http://127.0.0.1:1234' + expected);
      assert.equal(page.depth, i === 0 ? 0 : i <= 100 ? 1 : 2);
      assert.equal(page.status, 'ok');
    });
    const digest = createHash('sha256').update(JSON.stringify(result.pages)).digest('hex');
    return {ms:result.runtime.crawl_total_ms, requests, digest};
  } finally {
    if (child && child.exitCode === null) child.kill();
    fs.rmSync(work, {recursive:true, force:true});
  }
}

async function main() {
  const roots = process.argv.slice(2);
  assert.equal(roots.length, 2, 'usage: node scripts/bench-frontier.js BASE CANDIDATE');
  let expected;
  for (const index of [1,0,0,1,1,0]) {
    const row = await measure(roots[index]);
    expected ??= row.digest;
    assert.equal(row.digest, expected);
    console.log(JSON.stringify({revision:index ? 'after' : 'base', ...row}));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
