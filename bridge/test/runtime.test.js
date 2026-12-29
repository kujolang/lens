'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { Timings, BrowserHost } = require('../runtime');
const { capture, captureViewport, parseArgs } = require('../browser-bridge');
const { observeReadiness } = require('../readiness');
const { executeStep, runFlow } = require('../flow-bridge');
const browserTests = { skip: process.env.LENS_SKIP_BROWSER_TESTS === '1' };

test('timings record failures using numeric fields without error content', async () => {
  const t = new Timings();
  await assert.rejects(t.measure('navigation_ms', () => Promise.reject(new Error('token=PRIVATE'))));
  const data = t.finish();
  assert.ok(data.navigation_ms >= 0);
  assert.ok(Object.values(data).every(Number.isFinite));
  assert.ok(!JSON.stringify(data).includes('PRIVATE'));
});

test('context is closed when page creation fails', async () => {
  let closed = 0;
  const context = Object.assign(new EventEmitter(), {  newPage: async () => { throw new Error('page failed'); }, close: async () => { closed++; context.emit('close'); } });
  const browser = { newContext: async () => context };
  await assert.rejects(captureViewport(browser, 'http://localhost', 'desktop', 1000, '', {}));
  assert.equal(closed, 1);
});

test('structured launch failure is authoritative', async () => {
  const result = await capture({ ...parseArgs(), url: 'http://localhost' }, { acquire: async () => { throw new Error('fixture launch'); } });
  assert.equal(result.viewports.length, 0);
  assert.match(result.provider_errors[0], /launch failed/);
});

test('readiness cap and dispose remove event listeners', async () => {
  const page = new EventEmitter();
  page.addInitScript = async () => {};
  page.evaluate = async () => false;
  page.isClosed = () => false;
  const observer = await observeReadiness(page);
  const result = await observer.wait({ timeoutMs: 60 });
  assert.equal(result.reason, 'max-wait-reached');
  observer.dispose();
  assert.equal(page.listenerCount('request'), 0);
  assert.equal(page.listenerCount('requestfinished'), 0);
});

test('failed typing never echoes Playwright call logs', async () => {
  const page = { locator: () => ({ first: () => ({ fill: async () => { throw new Error('fill("PRIVATE")'); } }) }) };
  const result = await executeStep(page, { type: 'type', selector: '#field', value: 'PRIVATE' }, {}, 10);
  assert.equal(result.status, 'fail');
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
});

test('real browser runtime evidence, flows, and isolation', browserTests, async t => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-runtime-test-'));
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    if (req.url === '/pending') return;
    if (req.url === '/xhr') return setTimeout(() => { res.end('ready'); }, 650);
    const scripts = {
      '/late-dom': "setTimeout(()=>document.querySelector('h1').textContent='Late ready',300)",
      '/late-console': "setTimeout(()=>console.error('Late fixture error'),650)",
      '/xhr-page': "fetch('/xhr').then(r=>r.text()).then(()=>document.querySelector('h1').textContent='XHR ready')",
      '/never-idle': "fetch('/pending')",
      '/polling': "setInterval(()=>fetch('/xhr'),100)",
      '/never-settles': "setInterval(()=>document.body.dataset.tick=String(Date.now()),50)",
      '/spa': "setTimeout(()=>document.querySelector('h1').textContent='SPA ready',150)",
    };
    res.setHeader('Content-Type', 'text/html');
    res.end(`<html><head><title>Fixture</title></head><body><main><h1>Ready</h1><button id="go" onclick="this.dataset.count=String(Number(this.dataset.count||0)+1)">Advance</button><a id="next" target="_blank" href="/next">Next</a><input id="secret" type="password"></main><script>${scripts[req.url] || ''}</script></body></html>`);
  });
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const host = new BrowserHost();
  try {
    for (const [route, text, reason] of [
      ['/', 'Ready', 'quiet-window'], ['/late-dom', 'Late ready', 'quiet-window'],
      ['/late-console', 'Ready', 'quiet-window'], ['/xhr-page', 'XHR ready', 'quiet-window'],
      ['/spa', 'SPA ready', 'quiet-window'], ['/never-idle', 'Ready', 'max-wait-reached'],
      ['/polling', 'Ready', 'max-wait-reached'], ['/never-settles', 'Ready', 'max-wait-reached'],
    ]) {
      await t.test(`readiness ${route}`, async () => {
        const result = await capture({ ...parseArgs(), url: url + route, viewports: ['desktop'], timeout: 4 }, host);
        assert.deepEqual(result.provider_errors, [], 'Readiness fixture capture must succeed');
        const vp = result.viewports[0];
        assert.equal(vp.readiness.reason, reason);
        assert.ok(vp.dom_summary.visible_text_sample.includes(text));
        if (route === '/late-console') assert.ok(vp.console_messages.some(x => x.text === 'Late fixture error'));
        assert.ok(vp.readiness.duration_ms < 2700);
        assert.equal(host.browser.contexts().length, 0);
      });
    }
    await t.test('terminal pages retain late errors without link or layout discovery', async () => {
      const vp = await captureViewport(await host.acquire(), url + '/late-console', 'desktop', 4000, '',
        { ...parseArgs(), terminal: true });
      assert.equal(vp.dom_summary.body_text_length, 'Ready\nAdvanceNext'.length);
      assert.equal(vp.dom_summary.overflow_elements, undefined);
      assert.deepEqual(vp.links, []);
      assert.equal(vp.timings.link_capture_ms, undefined);
      assert.ok(vp.console_messages.some(x => x.type === 'error' && !('text' in x)));
    });
    await t.test('count-only projection charges original bytes and reports hidden links', async () => {
      const options = { ...parseArgs(), viewports: ['desktop'], readySelector: 'h1',
        url: 'data:text/html,<h1>Links</h1><a hidden href="/hide">Hidden</a><a href="/show">Visible</a><a href="/show">Again</a>' };
      const full = await capture(options, host);
      const compact = await capture({ ...options, linkCountsOnly: true }, host);
      const hrefs = await capture({ ...options, linkHrefsOnly: true }, host);
      assert.deepEqual(hrefs.viewports[0].links, [{ href: '/show' }]);
      const vp = compact.viewports[0];
      assert.equal(full.viewports[0].links.length, 2);
      assert.deepEqual(vp.links, []);
      assert.equal(vp.evidence_limits.dropped_links, 1);
      assert.deepEqual(vp.evidence_limits, full.viewports[0].evidence_limits);
      const { serializeCapture } = require('../browser-bridge');
      const testResult = { viewports: [vp], padding: '' };
      testResult.padding = 'x'.repeat(16 * 1024 * 1024 - Buffer.byteLength(JSON.stringify(testResult)));
      assert.equal(serializeCapture(testResult, { linkCountsOnly: true }).exceeded, true);
    });
    await t.test('explicit readiness selector', async () => {
      const result = await capture({ ...parseArgs(), url, viewports: ['desktop'], readySelector: 'h1' }, host);
      assert.equal(result.viewports[0].readiness.reason, 'explicit-selector');
    });
    await t.test('isolated context state and ordered viewports', async () => {
      const instance = await host.acquire();
      const context = await instance.newContext();
      await context.addCookies([{ name: 'private', value: 'PRIVATE', url }]);
      await context.close();
      const result = await capture({ ...parseArgs(), url, viewports: ['mobile', 'desktop', '800x600'], maxConcurrency: 2 }, host);
      assert.deepEqual(result.viewports.map(v => v.name), ['mobile', 'desktop', '800x600']);
      const clean = await instance.newContext();
      assert.deepEqual(await clean.cookies(), []);
      await clean.close();
      assert.equal(host.launches, 1);
    });
    await t.test('partial viewport failure preserves successful evidence', async () => {
      const instance = await host.acquire();
      const original = instance.newContext.bind(instance);
      let n = 0;
      instance.newContext = async options => { if (n++ === 0) throw new Error('fixture context failure'); return original(options); };
      try {
        const result = await capture({ ...parseArgs(), url }, host);
        assert.equal(result.viewports.length, 2);
        assert.equal(result.viewports[0].dom_summary, null);
        assert.ok(result.viewports[1].dom_summary);
        assert.equal(instance.contexts().length, 0);
      } finally { instance.newContext = original; }
    });
    await t.test('unrecorded clicks/type/scroll never call recording waits', async () => {
      const context = await (await host.acquire()).newContext();
      const page = await context.newPage();
      await page.goto(url);
      page.waitForTimeout = async () => { throw new Error('unexpected recording delay'); };
      for (const step of [ {type:'click',selector:'#go'}, {type:'type',selector:'#secret',value:'PRIVATE',secret:true}, {type:'scroll',y:50}, {type:'wait_for_selector',selector:'#go'}, {type:'wait_for_text',text:'Advance'}, {type:'screenshot',name:'test'} ]) {
        assert.equal((await executeStep(page, step, { screenshotDir: work }, 1000)).status, 'pass', step.type);
      }
      assert.equal(await page.locator('#go').getAttribute('data-count'), '1');
      assert.equal(await page.locator('#__lens_cursor').count(), 0);
      let wait = 0;
      page.waitForTimeout = async ms => { wait = ms; };
      assert.equal((await executeStep(page, {type:'wait',ms:75}, {},1000)).status,'pass');
      assert.equal(wait,75);
      assert.equal((await executeStep(page,{type:'click',selector:'#missing'},{},50)).status,'fail');
      assert.equal((await executeStep(page,{type:'click',selector:'#next'},{},1000)).status,'pass');
      assert.equal(page.url(),url+'/next');
      assert.equal(context.pages().length,1);
      await context.close();
    });
    await t.test('assertions wait for expected asynchronous click state', async () => {
      const context = await (await host.acquire()).newContext();
      try {
        const page = await context.newPage();
        await page.setContent(`<button id="go" onclick="setTimeout(()=>{document.body.innerHTML='<p id=ready>Saved asynchronously</p>'},150)">Save</button>`);
        assert.equal((await executeStep(page,{type:'click',selector:'#go'},{},1000)).status,'pass');
        assert.equal((await executeStep(page,{type:'assert_text',text:'Saved asynchronously'},{},1000)).status,'pass');
        assert.equal((await executeStep(page,{type:'assert_selector',selector:'#ready'},{},1000)).status,'pass');
        assert.equal((await executeStep(page,{type:'assert_not_selector',selector:'#go'},{},1000)).status,'pass');
      } finally { await context.close(); }
    });
    await t.test('native recording, stable path, typed secrets, step ordering', async () => {
      const result = await runFlow({ url, viewport:'desktop', record:true, timeout:2000, steps:[
        {index:1,type:'visit',url}, {index:2,type:'click',selector:'#go'},
        {index:3,type:'type',selector:'#secret',value:'PRIVATE',secret:true},
        {index:4,type:'screenshot',name:'recorded'},
      ] }, {videoDir:work,screenshotDir:work});
      assert.equal(result.video,'video/walkthrough.webm');
      assert.ok(fs.statSync(path.join(work,'walkthrough.webm')).size>1000);
      assert.ok(result.steps.every(s=>s.status==='pass'));
      assert.ok(!JSON.stringify(result).includes('PRIVATE'));
      assert.ok(result.steps[1].start_offset_ms >= result.steps[0].end_offset_ms);
    });
    await t.test('inspect excludes prefilled form values from text and selectors', async () => {
      const context = await (await host.acquire()).newContext();
      try {
        const page = await context.newPage();
        await page.setContent('<input type="password" value="PRIVATE_PASSWORD"><input value="PRIVATE_TOKEN"><textarea>PRIVATE_TEXT</textarea><input type="submit" value="Continue">');
        const elements = await page.evaluate(require('../inspect-bridge').COLLECT, 250);
        assert.ok(!JSON.stringify(elements).includes('PRIVATE_'));
        assert.ok(elements.some(element => element.text === 'Continue'));
      } finally { await context.close(); }
    });
    await t.test('crashed browser replaced for next job without replay', async () => {
      const previousLaunches = host.launches;
      const cdp = await host.browser.newBrowserCDPSession();
      const disconnected = new Promise(resolve => host.browser.once('disconnected', resolve));
      void cdp.send('Browser.crash').catch(() => {});
      await require('../runtime').withDeadline(() => disconnected, 10000);
      assert.equal(host.browser.isConnected(), false);
      const result = await capture({...parseArgs(),url,viewports:['desktop']},host);
      assert.ok(result.viewports[0].dom_summary);
      assert.equal(host.launches,previousLaunches+1);
    });
  } finally {
    await host.close();
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(work,{recursive:true,force:true});
  }
});

test('typed secret is scrubbed from nested runtime evidence', () => {
  const { redactTypedValues } = require('../flow-bridge');
  const result = redactTypedValues({ console_messages:[{text:'hello PRIVATE'}],final_url:'http://localhost/?x=PRIVATE',timings:{total_bridge_ms:42} }, {steps:[{type:'type',secret:true,value:'PRIVATE'}]});
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  assert.equal(result.timings.total_bridge_ms,42);
});

test('private session IPC, busy rejection, idle shutdown, stale path recovery', browserTests, async () => {
  const { serve } = require('../session');
  const net = require('node:net');
  const dir = fs.mkdtempSync('/tmp/lens-ipc-test-');
  fs.chmodSync(dir,0o700);
  const socketPath = path.join(dir,'runtime.sock');
  const service = await serve(socketPath,{idleMs:80});
  const request = opts => new Promise((resolve,reject) => {
    let data='';
    const socket=net.createConnection(socketPath);
    socket.setEncoding('utf8');
    socket.on('error',reject);
    socket.on('connect',()=>socket.write(JSON.stringify(opts)+'\n'));
    socket.on('data',chunk=>{data+=chunk;});
    socket.on('end',()=>{try{resolve(JSON.parse(data));}catch(err){reject(err);}});
  });
  try {
    assert.equal(fs.statSync(socketPath).mode & 0o777,0o600);
    const opts={...parseArgs(),url:'data:text/html,<h1>Fixture</h1>',viewports:['desktop']};
    const results=await Promise.all([request(opts),request(opts)]);
    assert.equal(results.filter(x=>x.provider_errors.includes('Browser session busy')).length,1);
    const complete=results.find(x=>x.viewports.length);
    assert.equal(complete.metadata.session.browser_launches,1);
    assert.equal(complete.metadata.session.contexts_created,1);
    const deadline=Date.now()+4000;
    while(service.host.browser && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(service.host.browser,null);
    const next=await request(opts);
    assert.equal(next.metadata.session.browser_launches,2);
  } finally {await service.close();}
  assert.equal(fs.existsSync(socketPath),false);
  const nextService=await serve(socketPath);
  await nextService.close();
  fs.rmSync(dir,{recursive:true,force:true});
});

test('readiness deadline survives an unresponsive page evaluation', async () => {
  const page = new EventEmitter();
  page.addInitScript=async()=>{};
  page.evaluate=()=>new Promise(()=>{});
  page.isClosed=()=>false;
  const observer=await observeReadiness(page);
  const start=Date.now();
  assert.equal((await observer.wait({timeoutMs:50})).reason,'max-wait-reached');
  assert.ok(Date.now()-start<1000);
  observer.dispose();
});


test('malformed private flow input never appears in fatal diagnostics', () => {
  const result = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, '../flow-bridge.js'), '--program', '-'], {input:'PRIVATE_MALFORMED_SECRET',encoding:'utf8'});
  assert.equal(result.status, 1);
  assert.ok(!String(result.stdout + result.stderr).includes('PRIVATE_MALFORMED_SECRET'));
  assert.match(result.stderr, /before structured completion/);
});


test('unavailable owned session returns authoritative structured failure', () => {
  const result = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, '../browser-bridge.js'), '--url', 'http://localhost/'], {
    env: {...process.env, LENS_SESSION_SOCKET:'/tmp/lens-nonexistent-test-socket/runtime.sock'}, encoding:'utf8',
  });
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.metadata.failure_kind, 'browser-session');
  assert.deepEqual(parsed.viewports, []);
  assert.deepEqual(parsed.provider_errors, ['Browser session unavailable']);
});


test('disconnected client retires its active browser job', browserTests, async () => {
  const {serve} = require('../session');
  const net = require('node:net');
  const dir=fs.mkdtempSync('/tmp/lens-abandon-test-');
  const service=await serve(path.join(dir,'runtime.sock'));
  const socket=net.createConnection(path.join(dir,'runtime.sock'));
  socket.on('error',()=>{});
  try {
    await new Promise(resolve=>socket.once('connect',resolve));
    socket.write(JSON.stringify({...parseArgs(),url:'data:text/html,<h1>Fixture</h1>',viewports:['desktop']})+'\n');
    const deadline=Date.now()+5000;
    while(!service.host.browser && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,20));
    assert.ok(service.host.browser);
    socket.destroy();
    while(service.host.browser && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(service.host.browser,null);
    await service.host.closing;
  } finally {socket.destroy();await service.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('private session caps idle connections and rejects over-limit requests', { skip: process.platform === 'win32', timeout: 5000 }, async t => {
  const {serve} = require('../session');
  const { once } = require('node:events');
  const net = require('node:net');
  const dir = fs.mkdtempSync('/tmp/lens-ipc-limits-');
  const address = path.join(dir, 'runtime.sock');
  const service = await serve(address);
  t.after(async () => { await service.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const clients = Array.from({ length: 32 }, () => net.createConnection(address));
  t.after(() => clients.forEach(client => client.destroy()));
  await Promise.all(clients.map(client => once(client, 'connect')));
  const excess = net.createConnection(address);
  await once(excess, 'close');
  assert.ok(clients.every(client => !client.destroyed));
  const closed = once(clients[0], 'close');
  clients[0].write(Buffer.alloc(1024 * 1024 + 1, 0x20), () => {});
  clients[0].on('error', () => {});
  await closed.catch(error => { if (error.code !== 'EPIPE' && error.code !== 'ECONNRESET') throw error; });
  assert.equal(service.host.launches, 0);
});


test('closing a host during launch closes the late browser', async () => {
  const {BrowserHost} = require('../runtime');
  const engine=require('playwright-core').chromium;
  const original=engine.launch;
  let begin, finish, closed=false;
  const started=new Promise(resolve=>{begin=resolve;});
  const pending=new Promise(resolve=>{finish=resolve;});
  engine.launch=async()=>{begin();await pending;return {close:async()=>{closed=true;}};};
  const host=new BrowserHost();
  try {
    const launch=host.acquire();
    await started;
    await host.close();
    finish();
    await assert.rejects(launch,/cancelled during launch/);
    assert.equal(closed,true);
    assert.equal(host.browser,null);
  } finally {engine.launch=original;await host.close();}
});


test('context creation and close operations have deadlines', async () => {
  const {closeContext} = require('../runtime');
  assert.equal(await closeContext({close:()=>new Promise(()=>{})},30),false);
  await assert.rejects(captureViewport({newContext:()=>new Promise(()=>{})},'http://localhost/','desktop',30,'',{}),/deadline/);
  const {createContext} = require('../network-policy');
  let resolveContext;
  let closed = false;
  await assert.rejects(createContext({ newContext: () => new Promise(resolve => { resolveContext = resolve; }) }, {}, true, 30), /deadline/);
  resolveContext({ close: async () => { closed = true; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, true);
});

test('flow programs and authentication state require bounded regular files', async t => {
  const {readAuthState, readFlowProgram} = require('../input');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-private-input-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'state.json');
  fs.writeFileSync(input, '{"cookies":[],"origins":[]}');
  assert.deepEqual(readAuthState(input), { cookies: [], origins: [] });
  assert.deepEqual(readFlowProgram(input), readAuthState(input));
  if (process.platform !== 'win32') {
    const linked = path.join(dir, 'alias.json');
    fs.symlinkSync(input, linked);
    assert.throws(() => readAuthState(linked), /regular Playwright storage-state/);
    assert.throws(() => readFlowProgram(linked));
  }
  fs.truncateSync(input, 8 * 1024 * 1024 + 1);
  assert.throws(() => readAuthState(input), /at most 8 MiB/);
  assert.throws(() => readFlowProgram(input), /byte limit/);
});

test('cleanup deadline preserves evidence and retires the browser', browserTests, async () => {
  const host=new BrowserHost();
  try {
    const browser=await host.acquire();
    const original=browser.newContext.bind(browser);
    browser.newContext=async options=>{
      const context=await original(options);
      context.close=()=>new Promise(()=>{});
      return context;
    };
    const result=await capture({...parseArgs(),timeout:1,url:'data:text/html,<h1>Useful evidence</h1>',viewports:['desktop']},host);
    assert.ok(result.viewports[0].dom_summary.body_text_length>0);
    assert.equal(result.metadata.context_cleanup_failed,true);
    assert.equal(host.browser,null);
  } finally {await host.close();}
});

test('recording teardown failure preserves steps and removes incomplete video', async () => {
  const engine = require('playwright-core').chromium;
  const original = engine.launch;
  const work = fs.mkdtempSync('/tmp/lens-recording-failure-');
  const video = path.join(work, 'walkthrough.webm');
  const page = new EventEmitter();
  page.addInitScript = async () => {};
  page.screenshot = async () => {};
  page.evaluate = async () => ({value:{title:'Fixture'},omitted_strings:0,omitted_items:0});
  page.url = () => 'http://localhost/';
  page.waitForTimeout = async () => { throw new Error('page closed PRIVATE'); };
  page.screencast = {
    start: async () => fs.writeFileSync(video, 'incomplete'),
    stop: async () => { throw new Error('recording closed PRIVATE'); },
  };
  let closed = false;
  const context = Object.assign(new EventEmitter(), {  newPage: async () => page, close: async () => { context.emit('close'); } });
  engine.launch = async () => ({
    newContext: async () => context,
    close: async () => {closed = true;},
  });
  try {
    const result = await runFlow({url:'http://localhost/',record:true,steps:[{index:0,type:'screenshot',name:'completed'}]}, {videoDir:work,screenshotDir:work});
    assert.equal(result.steps[0].status,'pass');
    assert.equal(result.video,'');
    assert.equal(fs.existsSync(video),false);
    assert.match(result.artifact_warnings[0],/finalization did not complete/);
    assert.ok(!JSON.stringify(result).includes('PRIVATE'));
    assert.equal(closed,true);
  } finally {engine.launch=original;fs.rmSync(work,{recursive:true,force:true});}
});

test('readiness observes its minimum horizon without premature browser round trips', async () => {
  const page = new EventEmitter();
  let evaluations = 0;
  page.addInitScript = async () => {};
  page.evaluate = async () => { evaluations++; return true; };
  page.isClosed = () => false;
  const observer = await observeReadiness(page);
  try {
    const result = await observer.wait({timeoutMs:1500});
    assert.equal(result.reason,'quiet-window');
    assert.ok(result.duration_ms>=500);
    assert.equal(evaluations,1);
  } finally {observer.dispose();}
});

test('session batches keep sibling order, bound concurrency and retire failed contexts', async t => {
  const bridge = require('../browser-bridge');
  const dir = fs.mkdtempSync('/tmp/lens-batch-test-');
  const socketPath = path.join(dir,'runtime.sock');
  const service = await require('../session').serve(socketPath);
  const request = opts => new Promise((resolve, reject) => {
    const socket = require('node:net').createConnection(socketPath);
    let data = '';
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(JSON.stringify(opts)+'\n'));
    socket.on('error', reject);
    socket.on('data', chunk => { data += chunk; });
    socket.on('end', () => resolve(JSON.parse(data)));
  });
  try {
    let retired = 0;
    const browser = { contexts: () => [], isConnected: () => true };
    t.mock.method(service.host, 'acquire', async () => browser);
    t.mock.method(service.host, 'close', async () => { retired++; });
    const jobs = ['a','b'].map(name => ({url:'http://localhost/'+name,dir}));
    // Exceed the small request allocation to exercise growth without
    // needing a large DOM or oversized artifact.
    const opts = {...parseArgs(),url:jobs[0].url,viewports:['desktop'],crawlJobs:jobs,maxConcurrency:2,padding:'x'.repeat(70000)};
    for (const extra of [{authFile:'private'}, {allowExternal:true}, {maxConcurrency:1},
                         {viewports:['desktop','mobile']}, {crawlJobs:[...jobs,...jobs,...jobs]}]) {
      assert.ok((await request({...opts,...extra})).provider_errors.length);
    }
    assert.equal(service.host.acquire.mock.callCount(),0);
    const order = [];
    t.mock.method(bridge, 'captureViewport', async (b,url,v,timeout,output,options) => {
      options.captureStats.contexts_created++;
      if (url === jobs[0].url) await new Promise(resolve => setImmediate(resolve));
      order.push(url);
      if (url === jobs[1].url) throw Error('failed viewport');
      return {dom_summary:{body_text_length:42},console_messages:[{type:'error',text:'private'}],
        network_events:[{url:'private'}],screenshot:'proof.png'};
    });
    const result = await request(opts);
    assert.deepEqual(order, [jobs[1].url,jobs[0].url]);
    assert.deepEqual(result.jobs[0].viewports[0].console_messages,[{type:'error'}]);
    assert.equal(result.jobs[0].viewports[0].network_events.length,1);
    assert.deepEqual(result.jobs[1].viewports,[]);
    assert.equal(result.metadata.session.contexts_created,2);
    assert.equal(result.metadata.session.pages_captured,1);
    assert.equal(retired,1);
    // Repeated malformed jobs should never acquire a browser or retain
    // accepted clients. The next well-formed job must still be served.
    for (let i = 0; i < 1000; i++) {
      const invalid = await request({url:opts.url,viewports:opts.viewports,crawlJobs:[]});
      assert.equal(invalid.provider_errors.length,1);
    }
    assert.equal(service.host.acquire.mock.callCount(),1);
    order.length = 0;
    const serial = await request({...opts,maxConcurrency:0});
    assert.equal(serial.metadata.session.contexts_created,4);
    assert.deepEqual(order, jobs.map(j => j.url));
    assert.equal(retired,2);
    const {sessionDeadline} = require('../session-client');
    assert.equal(sessionDeadline(opts),180000);
    assert.equal(sessionDeadline({...opts,maxConcurrency:0}),360000);
  } finally {
    await service.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('owned session keeps invalid and oversized requests out of CLI output', () => {
  const child = `
    const prefix = process.env.LENS_SESSION_PIPE;
    console.log('ordinary output');
    console.log(prefix + 'private-marker');
    console.log(prefix + 'private-marker'.repeat(100000));
    let count = 0;
    require('node:readline').createInterface({input: process.stdin}).on('line', line => {
      if (JSON.parse(line).provider_errors.length !== 1) process.exit(1);
      if (++count === 2) process.exit(0);
    });
  `;
  const p = require('node:child_process').spawnSync(process.execPath,
    [require.resolve('../session'), process.execPath, '-e', child], {encoding:'utf8', timeout:10000});
  assert.equal(p.status, 0);
  assert.equal(p.stdout, 'ordinary output\n');
  assert.equal(p.stderr, '');
});

test('terminal event projection retains identical limits with smaller evidence', () => {
  const { pushBounded, collectionStats } = require('../evidence');
  const full = [], compact = [];
  for (let i = 0; i < 1000; i++) {
    const item = { type: i % 2 ? 'error' : 'info', text: 'a'.repeat(i === 0 ? 17000 : 12000) };
    const stored = pushBounded(full, item, 1000);
    assert.equal(pushBounded(compact, item, 1000, ({type}) => ({type})), stored);
  }
  assert.deepEqual(collectionStats(compact), collectionStats(full));
  assert.ok(collectionStats(full).omitted_items > 0);
  assert.equal(collectionStats(full).omitted_strings, 1);
  assert.deepEqual(compact, full.map(({type}) => ({type})));
  assert.ok(JSON.stringify(compact).length * 100 < JSON.stringify(full).length);
});

test('overlapping Chromium startup preserves scripts, WebAssembly, canvas and workers', browserTests, async () => {
  const host = new BrowserHost();
  try {
    const browser = await host.acquire('chromium', { overlapGraphics: true });
    const context = await require('../network-policy').createContext(browser);
    try {
      const page = await context.newPage();
      await require('../runtime').waitForGraphics(browser);
      await page.goto('data:text/html,<canvas></canvas>');
      const result = await require('../runtime').withDeadline(() => page.evaluate(async () => {
        const module = await WebAssembly.compile(new Uint8Array([0,97,115,109,1,0,0,0]));
        const canvas = document.querySelector('canvas').getContext('2d', { willReadFrequently: true });
        canvas.fillStyle = '#123456';
        canvas.fillRect(0, 0, 1, 1);
        const url = URL.createObjectURL(new Blob(['postMessage(6 * 7)'], {type: 'text/javascript'}));
        const worker = new Worker(url);
        try {
          const value = await new Promise((resolve, reject) => {
            worker.onmessage = event => resolve(event.data);
            worker.onerror = reject;
          });
          return [module instanceof WebAssembly.Module, [...canvas.getImageData(0,0,1,1).data], value];
        } finally { worker.terminate(); URL.revokeObjectURL(url); }
      }), 10000);
      assert.deepEqual(result, [true, [18,52,86,255], 42]);
    } finally { await context.close(); }
  } finally { await host.close(); }
});

test('all engines keep their default JS and rendering policies', async t => {
  const { launchBrowser } = require('../runtime');
  const engines = require('playwright-core');
  for (const name of ['chromium','firefox','webkit']) {
    const launch = t.mock.method(engines[name], 'launch', async () => ({}));
    await launchBrowser(name);
    const expected = {headless:true};
    assert.deepEqual(launch.mock.calls[0].arguments[0], expected);
  }
});

test('failed macOS graphics initialization detaches and closes without leaking details',
  { skip: process.platform !== 'darwin' }, async t => {
    let detached = false, closed = false;
    t.mock.method(require('playwright-core').chromium, 'launch', async () => ({
      newBrowserCDPSession: async () => ({
        send: async () => { throw Error('private hardware details'); },
        detach: async () => { detached = true; },
      }),
      close: async () => { closed = true; },
    }));
    await assert.rejects(require('../runtime').launchBrowser(), {message:'Chromium graphics initialization failed'});
    assert.ok(detached && closed);
  });

test('first pages share graphics initialization without racing navigation',
  {skip: process.platform !== 'darwin'}, async t => {
    const { launchBrowser, waitForGraphics } = require('../runtime');
    const events = [];
    let finish;
    const ready = new Promise(resolve => { finish = resolve; });
    t.mock.method(require('playwright-core').chromium, 'launch', async () => ({
      newBrowserCDPSession: async () => ({
        async send() { events.push('start'); await ready; },
        async detach() { events.push('detach'); },
      }),
    }));
    const browser = await launchBrowser('chromium', {overlapGraphics:true});
    const jobs = [1,2].map(async n => {
      events.push('prepare' + n);
      await waitForGraphics(browser);
      events.push('navigate' + n);
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['start','prepare1','prepare2']);
    finish();
    await Promise.all(jobs);
    assert.deepEqual(events, ['start','prepare1','prepare2','detach','navigate1','navigate2']);
  });

test('overlapping graphics failure remains a sanitized launch error',
  { skip: process.platform !== 'darwin' }, async t => {
    const host = new BrowserHost();
    t.mock.method(require('playwright-core').chromium, 'launch', async () => ({
      newBrowserCDPSession: async () => ({
        send: async () => { throw Error('private hardware details'); },
        detach: async () => {},
      }),
      newContext: async () => { throw Error('secondary error'); },
      close: async () => {},
    }));
    const result = await capture({ ...parseArgs(), url: 'http://localhost' }, host);
    assert.equal(result.metadata.failure_kind, 'browser-launch');
    assert.deepEqual(result.provider_errors, ['Browser launch failed: Chromium graphics initialization failed']);
    assert.deepEqual(result.viewports, []);
    assert.equal(host.browser, null);
  });
