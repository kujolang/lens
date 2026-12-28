'use strict';
// Paired CLI evidence diagnostics. Use a single fixed origin, isolated
// baselines and the same scenario in both checkouts. Keep no page content.
const fs = require('node:fs');
const path = require('node:path');
const {performance} = require('node:perf_hooks');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');

function check(root, url, dir, update) {
  const run = path.join(dir,'run');
  const args = ['check',url,'--quick','--accessibility','--html','--perf',
    '--out',run,'--baseline-dir',path.join(dir,'baselines')];
  if (update) args.push('--baseline','--update-baseline');
  else args.push('--compare-baseline');
  const start = performance.now();
  const stdout = execFileSync(path.resolve(root,'lens'),args,{cwd:root,timeout:180000});
  const ms = performance.now()-start;
  const read = file => JSON.parse(fs.readFileSync(path.join(run,file)));
  const meta = read('metadata.json');
  const provider = meta.provider;
  const viewport = provider.viewport_timings[0].timings;
  if (JSON.parse(stdout).status !== 'PASS' || !viewport.accessibility_ms ||
      !viewport.perf_capture_ms || provider.pages_captured !== 1)
    throw Error('missing verification evidence');
  if (!update && read('visual-diffs.json').some(v => v.diff_path)) throw Error('visual mismatch');
  const digest = createHash('sha256').update(fs.readFileSync(path.join(run,'screenshots/desktop.png'))).digest('hex');
  const bytes = Object.fromEntries(['console.json','network.json','dom-summary.json','accessibility.json',
    'lens-report.md','lens-report.json','lens-report.html','metrics.json'].map(file =>
    [file,fs.statSync(path.join(run,file)).size]));
  return {ms,viewport,bridge:provider.timings,stdout_bytes:stdout.length,bytes,digest};
}

const [baseline,url,output,n='10'] = process.argv.slice(2);
if (!Number.isSafeInteger(Number(n)) || Number(n) < 1 || new URL(url).hostname !== '127.0.0.1')
  throw Error('expected a positive count and a loopback fixture');
const work = fs.mkdtempSync('/tmp/lens-evidence-');
const roots = {before:baseline,after:process.cwd()};
try {
  fs.writeFileSync(output,'',{flag:'wx'});
  for (const key of Object.keys(roots)) {
    const dir = path.join(work,key);
    fs.mkdirSync(dir);
    check(roots[key],url,dir,true);
  }
  for(let i=0;i<Number(n);i++) {
    const pair = {i};
    for(const key of (i%2 ? ['after','before'] : ['before','after'])) {
      pair[key] = check(roots[key],url,path.join(work,key),false);
    }
    if (pair.before.digest !== pair.after.digest) throw Error('paired screenshot changed');
    fs.appendFileSync(output, JSON.stringify(pair)+'\n');
  }
} finally { fs.rmSync(work,{recursive:true,force:true}); }
