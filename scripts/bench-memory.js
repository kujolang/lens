'use strict';
// Run from target root. Direct control uses the same engine, viewport, image
// resources, screenshot and observation time, without the Lens policy or checks.
const {createRequire} = require('node:module');
const load = createRequire(process.cwd() + '/bridge/browser-bridge.js');
const fs = require('node:fs');
const {performance, PerformanceObserver} = require('node:perf_hooks');
const [url, mode, iterations, dir] = process.argv.slice(2);
const viewports = ['desktop','mobile','1024x768','800x600','1280x720','768x1024','600x800','1920x1080'];
const sizes = [[1440,900],[390,844],[1024,768],[800,600],[1280,720],[768,1024],[600,800],[1920,1080]];
let gc = 0;
new PerformanceObserver(list => { for (const entry of list.getEntries()) gc += entry.duration; }).observe({entryTypes:['gc']});
const emit = data => console.log(JSON.stringify(data));
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function main() {
  const direct = mode === 'direct';
  const started = performance.now();
  const engine = load('playwright-core').chromium;
  const runtime = performance.now();
  const host = direct ? null : new (load('./runtime').BrowserHost)();
  const browser = direct ? await engine.launch() : await host.acquire();
  emit({phase:'launch',load_ms:runtime-started,launch_ms:performance.now()-runtime,version:browser.version()});
  try {
    for (let i=0;i<Number(iterations);i++) {
      for (const limit of (mode==='endurance' ? [1] : [1,4,8])) {
        const count = limit===1 ? 1 : 8;
        const target = url + (count===1 ? '/trivial' : '/image-heavy');
        emit({phase:'start',i,limit});
        const t = performance.now();
        const before = gc;
        let phases;
        if (direct) {
          for(let first=0;first<count;first+=limit) {
            await Promise.all(sizes.slice(first,first+limit).map(async ([width,height],offset)=>{
              const context = await browser.newContext({viewport:{width,height}});
              try {
                const page = await context.newPage();
                const response = await page.goto(target);
                if (!response.ok()) throw Error('control navigation');
                await delay(count===1 ? 500 : 900);
                await page.screenshot({path:dir+'/'+viewports[first+offset]+'.png'});
              } finally { await context.close(); }
            }));
          }
        } else {
          const {capture,parseArgs} = load('./browser-bridge');
          const result = await capture({...parseArgs(),url:target,viewports:viewports.slice(0,count),
            maxConcurrency:limit,settleMs:count===1?0:400,screenshotDir:dir},host);
          if (result.provider_errors.length || result.metadata.pages_captured!==count ||
              result.viewports.some(v=>!v.screenshot || v.network_events.length) || host.launches!==1)
            throw Error('capture evidence or lifecycle mismatch');
          phases = result.metadata.viewport_timings[0].timings;
        }
        if(browser.contexts().length) throw Error('leaked context');
        emit({phase:'end',i,limit,ms:performance.now()-t,gc_ms:gc-before,...process.memoryUsage(),phases});
        await delay(180);
        emit({phase:'idle',i,limit});
      }
    }
  } finally {
    const t = performance.now();
    await browser.close();
    emit({phase:'closed',ms:performance.now()-t});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
