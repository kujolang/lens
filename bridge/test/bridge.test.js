'use strict';
// Unit tests for the pure (non-browser) logic in the Lens bridges.
// Run with: node --test   (from the bridge/ directory)

const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { chromium } = require('playwright-core');

const browser = require('../browser-bridge.js');
const flow = require('../flow-bridge.js');
const inspect = require('../inspect-bridge.js');

test('axe projection preserves counts and targets without transporting node HTML', async () => {
  const nodes = Array.from({ length: 500 }, (_, i) => ({
    html: '<input value="PRIVATE_HTML">'.repeat(100), target: [`#input-${i}`],
  }));
  const raw = { violations: [{id:'label', nodes}], passes: [{nodes}], incomplete: [], inapplicable: [{}] };
  let transported;
  const page = { evaluate: async (fn, cfg) => {
    if (typeof fn === 'string') return; // source injection
    const previousAxe = global.axe, previousDocument = global.document;
    global.document = {};
    global.axe = { run: async () => raw };
    try { transported = await fn(cfg); return transported; }
    finally { global.axe = previousAxe; global.document = previousDocument; }
  }};
  const result = await browser.runAxeScan(page, {});
  assert.equal(result.engine_available, true);
  assert.equal(result.violations[0].node_count, 500);
  assert.deepEqual(result.violations[0].targets, ['#input-0','#input-1','#input-2','#input-3','#input-4']);
  assert.equal(result.passes_count, 1);
  assert.equal(result.incomplete_count, 0);
  assert.equal(result.inapplicable_count, 1);
  assert.ok(!JSON.stringify(transported).includes('PRIVATE_HTML'));
  assert.ok(Buffer.byteLength(JSON.stringify(transported)) < 1000);
});

function withArgv(args, fn) {
  const saved = process.argv;
  process.argv = ['node', 'bridge.js', ...args];
  try { return fn(); } finally { process.argv = saved; }
}

test('browser-bridge resolveViewport: presets', () => {
  assert.deepStrictEqual(browser.resolveViewport('desktop'), { name: 'desktop', width: 1440, height: 900 });
  assert.deepStrictEqual(browser.resolveViewport('mobile'), { name: 'mobile', width: 390, height: 844 });
});

test('browser-bridge resolveViewport: custom WxH', () => {
  assert.deepStrictEqual(browser.resolveViewport('1024x768'), { name: '1024x768', width: 1024, height: 768 });
  assert.throws(() => browser.resolveViewport('99999x99999'), /Invalid viewport token/);
});

test('browser-bridge resolveViewport: unknown token is rejected', () => {
  assert.throws(() => browser.resolveViewport('../../outside'), /Invalid viewport token/);
  assert.throws(() => browser.resolveViewport('garbage'), /Invalid viewport token/);
});

test('browser-bridge parseArgs: defaults and flags', () => {
  const opts = withArgv(['--url', 'http://x', '--perf', '--browser', 'firefox', '--settle-ms', '150'], browser.parseArgs);
  assert.strictEqual(opts.url, 'http://x');
  assert.strictEqual(opts.perf, true);
  assert.strictEqual(opts.browser, 'firefox');
  assert.strictEqual(opts.settleMs, 150);
});

test('browser-bridge parseArgs: invalid browser falls back to chromium', () => {
  const opts = withArgv(['--url', 'http://x', '--browser', 'ie6'], browser.parseArgs);
  assert.strictEqual(opts.browser, 'chromium');
});

test('browser-bridge THROTTLE_PROFILES are well formed', () => {
  for (const name of ['slow-3g', '3g', '4g']) {
    const p = browser.THROTTLE_PROFILES[name];
    assert.ok(p && p.downloadThroughput > 0 && p.latency >= 0, `${name} profile`);
  }
});

test('browser-bridge mapWithConcurrency preserves input order', async () => {
  const items = [1, 2, 3, 4, 5];
  // Resolve out of order on purpose; results must still be in input order.
  const out = await browser.mapWithConcurrency(items, 2, async (n) => {
    await new Promise((r) => setTimeout(r, (6 - n) * 5));
    return n * 10;
  });
  assert.deepStrictEqual(out, [10, 20, 30, 40, 50]);
});

test('browser bridges bound evidence arrays without silent growth', () => {
  const browserItems = [];
  assert.strictEqual(browser.pushBounded(browserItems, 1, 2), true);
  assert.strictEqual(browser.pushBounded(browserItems, 2, 2), true);
  assert.strictEqual(browser.pushBounded(browserItems, 3, 2), false);
  assert.deepStrictEqual(browserItems, [1, 2]);

  const flowItems = [];
  assert.strictEqual(flow.pushBounded(flowItems, 'a', 1), true);
  assert.strictEqual(flow.pushBounded(flowItems, 'b', 1), false);
  assert.deepStrictEqual(flowItems, ['a']);
});

test('flow-bridge resolveViewport: preset + custom', () => {
  assert.deepStrictEqual(flow.resolveViewport('desktop'), { width: 1440, height: 900 });
  assert.deepStrictEqual(flow.resolveViewport('800x600'), { width: 800, height: 600 });
  assert.deepStrictEqual(flow.resolveViewport('5000x5000'), { width: 1440, height: 900 });
});

test('flow-bridge parseArgs reads program/screenshot/video dirs', () => {
  const opts = withArgv(['--program', '/p.json', '--screenshot-dir', '/s', '--video-dir', '/v'], flow.parseArgs);
  assert.strictEqual(opts.program, '/p.json');
  assert.strictEqual(opts.screenshotDir, '/s');
  assert.strictEqual(opts.videoDir, '/v');
});

test('flow-bridge screenshot names cannot escape the screenshot directory', () => {
  const name = flow.sanitizeScreenshotName('../../outside\\nested');
  const root = path.resolve('/tmp/lens-screenshots');
  const target = path.resolve(root, name + '.png');
  assert.ok(target.startsWith(root + path.sep));
  assert.ok(!name.includes('/') && !name.includes('\\'));
});

test('flow-bridge applies the flow timeout to steps without overrides', () => {
  assert.strictEqual(flow.resolveStepTimeout({}, 42000), 42000);
  assert.strictEqual(flow.resolveStepTimeout({ timeout_ms: 1500 }, 42000), 1500);
});

test('flow-bridge detects oversized recordings before artifact publication', () => {
  assert.strictEqual(flow.recordingExceedsLimit(__filename, 1), true);
  assert.strictEqual(flow.recordingExceedsLimit(__filename, Number.MAX_SAFE_INTEGER), false);
});

test('inspect-bridge parseArgs: url/timeout/max-elements', () => {
  const opts = withArgv(['--url', 'http://x', '--timeout', '15', '--max-elements', '50'], inspect.parseArgs);
  assert.strictEqual(opts.url, 'http://x');
  assert.strictEqual(opts.timeout, 15);
  assert.strictEqual(opts.maxElements, 50);
});

test('inspect-bridge parseArgs: defaults', () => {
  const opts = withArgv(['--url', 'http://x'], inspect.parseArgs);
  assert.strictEqual(opts.timeout, 30);
  assert.strictEqual(opts.maxElements, 250);
});

test('inspect-bridge suggests the test attribute that actually exists', { skip: process.env.LENS_SKIP_BROWSER_TESTS === '1' }, async () => {
  const instance = await chromium.launch({ headless: true });
  try {
    const page = await instance.newPage();
    await page.setContent('<button data-test="save">Save</button><button data-cy="cancel">Cancel</button>');
    const elements = await page.evaluate(inspect.COLLECT, 20);
    assert.deepStrictEqual(elements.map((entry) => entry.selector), [
      '[data-test="save"]',
      '[data-cy="cancel"]',
    ]);
  } finally {
    await instance.close();
  }
});

test('browser-bridge excludes display-none links from captured link evidence', { skip: process.env.LENS_SKIP_BROWSER_TESTS === '1' }, async () => {
  const instance = await chromium.launch({ headless: true });
  try {
    const page = await instance.newPage();
    await page.setContent('<a href="/visible">Visible</a><a href="/hidden" style="display:none">Hidden</a>');
    const links = await page.evaluate(browser.COLLECT_LINKS);
    assert.deepStrictEqual(links.map((entry) => entry.href), ['/visible']);
  } finally {
    await instance.close();
  }
});

test('browser-bridge caps captured links while preserving DOM order', { skip: process.env.LENS_SKIP_BROWSER_TESTS === '1' }, async () => {
  const instance = await chromium.launch({ headless: true });
  try {
    const page = await instance.newPage();
    await page.setContent('<a href="/one">One</a><a href="/two">Two</a><a href="/three">Three</a>');
    const links = await page.evaluate(browser.COLLECT_LINKS, 2);
    assert.deepStrictEqual(links.map((entry) => entry.href), ['/one', '/two']);
  } finally {
    await instance.close();
  }
});

test('ordinary checks omit link records only after enforcing the full evidence budget', () => {
  const links = Array.from({length:3500}, (_,i) => ({href:'/page/'+i,text:'Page '+i}));
  const result = {viewports:[{links,dom_summary:{link_count:3500},evidence_limits:{dropped_links:0}}]};
  const full = browser.serializeCapture(result, {});
  const compact = browser.serializeCapture(result, {linkCountsOnly:true});
  assert.deepStrictEqual(JSON.parse(full.json), result);
  assert.deepStrictEqual(JSON.parse(compact.json).viewports[0], {...result.viewports[0],links:[]});
  assert.ok(compact.json.length < full.json.length / 100);
  const large = {viewports:[{links:[{text:'x'.repeat(16*1024*1024)}]}]};
  assert.equal(browser.serializeCapture(large, {linkCountsOnly:true}).exceeded,true);
});

test('automatic pixel limit keeps full resolution and admits work in order', async () => {
  const wide = '2560x1440';
  const huge = '4096x4096';
  const items = [wide, wide, huge, 'desktop', 'mobile', wide];
  const starts = [], active = new Set();
  const result = await browser.mapWithConcurrency(items, 4, async (name, i) => {
    active.add(i);
    starts.push(i);
    const pixels = [...active].reduce((sum, j) => sum + browser.viewportPixels(items[j]), 0);
    assert.ok(active.size === 1 || pixels <= 2 * 2560 * 1440);
    if (i === 1) assert.equal(active.size, 2);
    if (name === huge) assert.equal(pixels, 4096 * 4096);
    await new Promise(resolve => setImmediate(resolve));
    active.delete(i);
    return name;
  }, name => browser.viewportPixels(name));
  assert.deepEqual(starts, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(result, items);
});

test('device scale is included and count-only scheduling remains available', async () => {
  const device = require('playwright-core').devices['iPhone 13'];
  assert.equal(browser.viewportPixels('desktop', 'iPhone 13'),
    device.viewport.width * device.viewport.height * device.deviceScaleFactor ** 2);
  let active = 0, peak = 0;
  await browser.mapWithConcurrency(Array(5).fill('4096x4096'), 3, async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
  });
  assert.equal(peak, 3);
});
