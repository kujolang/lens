'use strict';
// Run from the selected checkout. Exercise its production host, launch
// options, network policy, readiness, and capture scheduling unmodified.
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const load = createRequire(path.resolve('bridge/browser-bridge.js'));
const { BrowserHost } = load('./runtime');
const { capture, parseArgs } = load('./browser-bridge');
const [url, dir] = process.argv.slice(2);
const desktop = ['desktop'];
const cases = [
  ['trivial', desktop, 'Ready'],
  ['spa', desktop, 'Ready'],
  ['image-heavy', ['desktop', 'mobile', '1024x768', '800x600'], 'Images'],
  ['churn', desktop, 'done Item 49999'],
  ['wide', ['2560x1440', '2400x1350', '2304x1296', '2240x1260'], 'Images'],
];
const emit = record => console.log(JSON.stringify(record));

async function run() {
  const host = new BrowserHost();
  try {
    const browser = await host.acquire();
    emit({start: 'empty'});
    await new Promise(resolve => setTimeout(resolve, 300));
    emit({route: 'empty', version: browser.version()});
    for (const [route, viewports, expected] of cases) {
      emit({start: route});
      const result = await capture({...parseArgs([]), url: url + '/' + route,
        viewports, settleMs: 0, screenshotDir: dir}, host);
      if (result.provider_errors.length || result.viewports.length !== viewports.length ||
          result.metadata.contexts_created !== viewports.length || host.launches !== 1 ||
          browser.contexts().length) throw Error('Invalid lifecycle: ' + route);
      const hash = createHash('sha256');
      for (const [i,v] of result.viewports.entries()) {
        if (v.name !== viewports[i] || !v.screenshot || v.navigation_error || v.network_events.length ||
            v.console_messages.length || !v.dom_summary.visible_text_sample.includes(expected))
          throw Error('Invalid capture: ' + route);
        hash.update(fs.readFileSync(v.screenshot));
        hash.update(JSON.stringify(v.dom_summary));
      }
      emit({route, ms:result.duration_ms, digest:hash.digest('hex')});
    }
  } finally { await host.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
