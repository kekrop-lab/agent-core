#!/usr/bin/env node
// measure.cjs - the measurements of the render measurement (Task #1210, parent #1206); run by job.sh inside the CI jobs
// `ui-render-measure*`, and re-runnable by Task #1212 for parallel rendering. A throwaway tool: it is not the product, and the
// parallel loop in it only exists to be measured. Node core only, plus the Playwright of the layer image.
//
// It drives the browser only through the helpers of the layer (stack/ui/tooling/ui-browser.cjs: launch, newContext, settle,
// waitForRoot, shootRoot, serveStatic, STORY_TIMEOUT_MS), read from the SOURCE of this repository (stack/), because the
// subject of the measurement is the code that is not yet vendored into .claude/ (the faster story lookup of Task #1207).
//
// Commands (every result is one JSON object appended to --out as a line and echoed to stdout as `UI_RENDER_MEASURE <json>`):
//   sweep   --storybook <dir> --ns 1,2,4,8 [--modes contexts,pages] [--layer-ref] [--limit <n>] --out <file>
//           render and capture every story with N pages of one browser. `contexts` = one browser context per page (the
//           isolation of the layer's renderer, which owns one context), `pages` = N pages of one context. --layer-ref adds a run
//           through the real renderer (ui-web-renderer.cjs, story()) one after the other: the reference of N = 1.
//   shots   --storybook <dir> --out-dir <dir> [--n <pages>] [--max-mb <MB>] --out <file>
//           every story captured once, the pictures written as <ID>/<state>.png: the proposed baselines of the real screenshot job (#1213).
//   lookup  --storybook <dir> --manifest <entities.json> --changed <entity path>,... [--limit <n>] [--changed-only] --out <file>
//           the story lookup of the board: before Task #1207 (load event + settle), after it (the real storyParams), and the
//           lookup of only the stories of the changed entities (launch included).
//   layer-workers  --storybook <dir> --ns 1,4 [--limit <n>] --out <file>
//           the parallel rendering of Task #1212 through the REAL layer code, not the loop of `sweep`: the web renderer made with N workers
//           (ui-web-renderer.cjs) and the pool of the layer (ui-workers.cjs) over every story, once as the screenshot compare uses them
//           (story(): render, settle, capture) and once as the board lookup does (storyParams()). One line per N and phase with the wall
//           time, the timeouts and a digest of what was captured: the digest must be the same for every N.
//   exec    --label <name> --out <file> -- <command> [args]
//           one command timed with the sampler, its output passed through.
//   contend --storybook <dir> --peers <n> --ns 1,4 --slot-s <seconds> --label <name> --out <file>
//           the sweep of each N in its own time slot of the wall clock, so that peer jobs started at about the same time overlap.
//
// Sampler (every second, whole container): job CPU from the cgroup (cpu.stat usage_usec; cores = CPU seconds per wall second),
// the VM-wide CPU busy share from /proc/stat, resident memory summed over every process of the container (VmRSS; a page shared by
// two processes is counted twice), the cgroup memory.current (includes the page cache), and MemAvailable of the VM.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const STACK = path.resolve(__dirname, '..', '..', 'stack');
const browserLib = require(path.join(STACK, 'ui', 'tooling', 'ui-browser.cjs'));
const { STORY_TIMEOUT_MS } = browserLib;
const VIEWPORT = { width: 1280, height: 800 }; // the default viewport of ui-web-screenshots
const LOOKUP_VIEWPORT = { width: 1280, height: 720 }; // the one of the board lookup (ui-board.cjs)

// ---------------------------------------------------------------------------
// the sampler
// ---------------------------------------------------------------------------
const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return null; } };
const readNum = (f) => { const t = readText(f); return t === null || !/^\d+\s*$/.test(t) ? null : Number(t.trim()); };

function cpuUs() {
  const t = readText('/sys/fs/cgroup/cpu.stat');
  if (t !== null) { const m = /usage_usec (\d+)/.exec(t); if (m) return Number(m[1]); }
  for (const f of ['/sys/fs/cgroup/cpuacct/cpuacct.usage', '/sys/fs/cgroup/cpu,cpuacct/cpuacct.usage']) {
    const n = readNum(f);
    if (n !== null) return n / 1000;
  }
  return null;
}
const cgroupMem = () => {
  const a = readNum('/sys/fs/cgroup/memory.current');
  return a !== null ? a : readNum('/sys/fs/cgroup/memory/memory.usage_in_bytes');
};
function vmCpu() {
  const t = readText('/proc/stat');
  if (t === null) return null;
  const f = t.split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  const idle = f[3] + (f[4] || 0);
  const total = f.reduce((a, b) => a + b, 0);
  return { busy: total - idle, total };
}
function memAvailable() {
  const t = readText('/proc/meminfo');
  const m = t === null ? null : /MemAvailable:\s+(\d+) kB/.exec(t);
  return m ? Number(m[1]) * 1024 : null;
}
function rssAll() {
  let dirs;
  try { dirs = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch (_) { return null; }
  let sum = 0;
  for (const d of dirs) {
    const t = readText(`/proc/${d}/status`);
    const m = t === null ? null : /VmRSS:\s+(\d+) kB/.exec(t);
    if (m) sum += Number(m[1]) * 1024;
  }
  return sum;
}

class Sampler {
  constructor() { this.samples = []; this.timer = null; }
  take() {
    this.samples.push({ t: Date.now(), cpuUs: cpuUs(), vm: vmCpu(), rss: rssAll(), cg: cgroupMem(), avail: memAvailable() });
  }
  start() { this.take(); this.timer = setInterval(() => this.take(), 1000); return this; }
  stop() {
    clearInterval(this.timer);
    this.take();
    const s = this.samples;
    const first = s[0];
    const last = s[s.length - 1];
    const wall = (last.t - first.t) / 1000;
    const out = { samples: s.length, sampledSeconds: round(wall, 1) };
    if (first.cpuUs !== null && last.cpuUs !== null) {
      out.cpuSeconds = round((last.cpuUs - first.cpuUs) / 1e6, 1);
      out.cpuAvgCores = round((last.cpuUs - first.cpuUs) / 1e6 / wall, 2);
      let peak = 0;
      for (let i = 1; i < s.length; i++) peak = Math.max(peak, (s[i].cpuUs - s[i - 1].cpuUs) / 1e6 / ((s[i].t - s[i - 1].t) / 1000));
      out.cpuPeakCores = round(peak, 2);
    }
    if (first.vm !== null && last.vm !== null && last.vm.total > first.vm.total) {
      out.vmBusyAvgPct = round(100 * (last.vm.busy - first.vm.busy) / (last.vm.total - first.vm.total), 1);
      let peak = 0;
      for (let i = 1; i < s.length; i++) if (s[i].vm.total > s[i - 1].vm.total) peak = Math.max(peak, 100 * (s[i].vm.busy - s[i - 1].vm.busy) / (s[i].vm.total - s[i - 1].vm.total));
      out.vmBusyPeakPct = round(peak, 1);
    }
    const mb = (v) => round(v / 1048576, 0);
    const max = (k) => { const v = s.map((x) => x[k]).filter((x) => x !== null); return v.length ? Math.max(...v) : null; };
    const min = (k) => { const v = s.map((x) => x[k]).filter((x) => x !== null); return v.length ? Math.min(...v) : null; };
    if (max('rss') !== null) out.peakRssMB = mb(max('rss'));
    if (max('cg') !== null) out.peakCgroupMB = mb(max('cg'));
    if (min('avail') !== null) out.minMemAvailableMB = mb(min('avail'));
    return out;
  }
}

function round(n, d) { const k = 10 ** d; return Math.round(n * k) / k; }
function percentile(sorted, p) { return sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]; }

let OUT = null;
function emit(obj) {
  const line = JSON.stringify(obj);
  process.stdout.write(`UI_RENDER_MEASURE ${line}\n`);
  if (OUT !== null) fs.appendFileSync(OUT, `${line}\n`);
}

// ---------------------------------------------------------------------------
// the stories of a built Storybook
// ---------------------------------------------------------------------------
function storyIds(dir) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const entries = index.entries || index.stories || {};
  return Object.values(entries).filter((e) => e && e.type === 'story').map((e) => ({ id: e.id, title: e.title })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function dirStats(dir) {
  let files = 0;
  let bytes = 0;
  let jsBytes = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const n = fs.statSync(p).size; files++; bytes += n; if (/\.m?js$/.test(e.name)) jsBytes += n; }
    }
  };
  walk(dir);
  return { files, totalMB: round(bytes / 1048576, 1), jsMB: round(jsBytes / 1048576, 1) };
}

const PARAMS = () => ({
  ds: document.body.getAttribute('data-ui-web-ds'),
  screen: document.body.getAttribute('data-ui-web-screen'),
  state: document.body.getAttribute('data-ui-web-state'),
});

// ---------------------------------------------------------------------------
// one story, rendered and captured as the layer's renderer does it (ui-web-renderer.cjs, story())
// ---------------------------------------------------------------------------
async function renderOne(page, base, id, keep) {
  const t0 = Date.now();
  const done = (outcome, extra) => Object.assign({ id, outcome, ms: Date.now() - t0 }, extra || {});
  try {
    await page.goto(`${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
    await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
    if ((await page.$('body.sb-show-errordisplay')) !== null) return done('error');
    await browserLib.settle(page, { hideToggle: true });
    const params = await page.evaluate(PARAMS);
    if (!params.ds && params.screen && params.state) return done('screen-no-root');
    if (!params.ds || !params.state) return done('no-params');
    if ((await browserLib.waitForRoot(page, params.ds, undefined, { hideToggle: true })) === null) return done('no-root');
    const png = await browserLib.shootRoot(page, params.ds);
    if (keep) keep(params, png);
    return done('captured', { sha: crypto.createHash('sha256').update(png).digest('hex') });
  } catch (e) {
    return done(e && e.name === 'TimeoutError' ? 'timeout' : 'error', { why: String(e && e.message).split('\n')[0] });
  }
}

function summarize(results, wallMs) {
  const count = (o) => results.filter((r) => r.outcome === o).length;
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const sha = results.filter((r) => r.sha).sort((a, b) => (a.id < b.id ? -1 : 1)).map((r) => `${r.id}:${r.sha}`).join('\n');
  return {
    stories: results.length,
    wallSeconds: round(wallMs / 1000, 1),
    storiesPerSecond: round(results.length / (wallMs / 1000), 2),
    captured: count('captured'),
    screenNoRoot: count('screen-no-root'),
    noRoot: count('no-root'),
    timeouts: count('timeout'),
    errors: count('error') + count('no-params'),
    storyMsP50: percentile(ms, 0.5),
    storyMsP95: percentile(ms, 0.95),
    storyMsMax: ms.length ? ms[ms.length - 1] : null,
    pngDigest: crypto.createHash('sha256').update(sha).digest('hex').slice(0, 16),
  };
}

// N pages of one browser take the stories from one shared queue.
async function sweepOnce(dir, ids, n, mode) {
  const browser = await browserLib.launch();
  const server = await browserLib.serveStatic(dir);
  const sampler = new Sampler().start();
  const t0 = Date.now();
  const startEpoch = t0;
  let results = [];
  try {
    const pages = [];
    if (mode === 'pages') {
      const context = await browserLib.newContext(browser, VIEWPORT);
      for (let i = 0; i < n; i++) pages.push(await context.newPage());
    } else {
      for (let i = 0; i < n; i++) pages.push(await (await browserLib.newContext(browser, VIEWPORT)).newPage());
    }
    let next = 0;
    const worker = async (page) => {
      for (;;) {
        const i = next++;
        if (i >= ids.length) return;
        results.push(await renderOne(page, server.url, ids[i].id));
      }
    };
    await Promise.all(pages.map(worker));
  } finally {
    const wall = Date.now() - t0;
    const stats = sampler.stop();
    await server.close();
    await browser.close().catch(() => {});
    results = { list: results, wall, stats };
  }
  return Object.assign({ n, mode, startEpoch, endEpoch: Date.now() }, summarize(results.list, results.wall), { sampler: results.stats });
}

// The artifact of the real screenshot job (Task #1213): every element's picture as `<ID>/<state>.png`, the proposed baselines, which the board
// job of the default branch downloads together with the Storybook build because GitLab cannot take part of a job's artifacts. Written once, in
// the build job, so that the reuse job downloads an archive of the size the real job downloads.
async function keepShots(dir, ids, n, outDir, maxMB) {
  const cap = maxMB ? maxMB * 1048576 : Infinity;
  const browser = await browserLib.launch();
  const server = await browserLib.serveStatic(dir);
  const t0 = Date.now();
  let written = 0;
  let bytes = 0;
  try {
    const context = await browserLib.newContext(browser, VIEWPORT);
    const pages = [];
    for (let i = 0; i < n; i++) pages.push(await context.newPage());
    let next = 0;
    const keep = (params, png) => {
      const file = path.join(outDir, params.ds, `${params.state}.png`);
      if (bytes + png.length > cap) return; // the cap of the archive (Task #1213): a larger one is refused by the instance (413)
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, png);
      written++;
      bytes += png.length;
    };
    await Promise.all(pages.map(async (page) => {
      for (;;) {
        const i = next++;
        if (i >= ids.length || bytes >= cap) return;
        await renderOne(page, server.url, ids[i].id, keep);
      }
    }));
  } finally {
    await server.close();
    await browser.close().catch(() => {});
  }
  return { stories: ids.length, pictures: written, totalMB: round(bytes / 1048576, 1), wallSeconds: round((Date.now() - t0) / 1000, 1) };
}

// The real renderer of the layer, one story after the other: the reference for N = 1.
async function layerReference(dir, ids) {
  const renderer = await require(path.join(STACK, 'ui-web', 'tooling', 'ui-web-renderer.cjs')).create({ viewport: VIEWPORT, storybookDir: dir });
  const sampler = new Sampler().start();
  const t0 = Date.now();
  const results = [];
  let stats = null;
  let wall = 0;
  try {
    for (const { id } of ids) {
      const s0 = Date.now();
      try {
        const r = await renderer.story(id);
        results.push({ id, ms: Date.now() - s0, outcome: r.png ? 'captured' : (r.ds === null && r.screen ? 'screen-no-root' : r.ds ? 'no-root' : 'no-params'), sha: r.png ? crypto.createHash('sha256').update(r.png).digest('hex') : undefined });
      } catch (e) {
        results.push({ id, ms: Date.now() - s0, outcome: e && e.name === 'TimeoutError' ? 'timeout' : 'error' });
      }
    }
  } finally {
    wall = Date.now() - t0;
    stats = sampler.stop();
    await renderer.close().catch(() => {});
  }
  return Object.assign({ n: 1, mode: 'layer-renderer', startEpoch: t0, endEpoch: Date.now() }, summarize(results, wall), { sampler: stats });
}

// The layer's own parallel rendering (Task #1212): the real web renderer made with n workers and the real pool of the layer, over every
// story. A story that fails is recorded, not thrown, so that the run goes on and the timeouts are counted (the pool of the layer
// stops at the first failure, as it should in a real run). phase 'story' = the screenshot compare's call, 'params' = the board's.
async function layerWorkers(dir, ids, n, phase) {
  const { runPool } = require(path.join(STACK, 'ui', 'tooling', 'ui-workers.cjs'));
  const renderer = await require(path.join(STACK, 'ui-web', 'tooling', 'ui-web-renderer.cjs')).create({ viewport: phase === 'params' ? LOOKUP_VIEWPORT : VIEWPORT, storybookDir: dir, workers: n });
  const sampler = new Sampler().start();
  const t0 = Date.now();
  let results = [];
  let stats = null;
  let wall = 0;
  try {
    results = await runPool(ids.length, n, async (i) => {
      const id = ids[i].id;
      const s0 = Date.now();
      try {
        if (phase === 'params') {
          const params = await renderer.storyParams(id);
          return { id, ms: Date.now() - s0, outcome: params && params.state ? 'captured' : 'no-params', sha: crypto.createHash('sha256').update(JSON.stringify(params)).digest('hex') };
        }
        const r = await renderer.story(id);
        return { id, ms: Date.now() - s0, outcome: r.png ? 'captured' : (r.ds === null && r.screen ? 'screen-no-root' : r.ds ? 'no-root' : 'no-params'), sha: r.png ? crypto.createHash('sha256').update(r.png).digest('hex') : undefined };
      } catch (e) {
        return { id, ms: Date.now() - s0, outcome: e && e.name === 'TimeoutError' ? 'timeout' : 'error', why: String(e && e.message).split('\n')[0] };
      }
    });
  } finally {
    wall = Date.now() - t0;
    stats = sampler.stop();
    await renderer.close().catch(() => {});
  }
  return Object.assign({ n, mode: 'layer-code', phase, startEpoch: t0, endEpoch: Date.now() }, summarize(results, wall), { sampler: stats });
}

// ---------------------------------------------------------------------------
// the story lookup of the board
// ---------------------------------------------------------------------------
// As the board looked a story up before Task #1207: the load event is waited for and the page is settled, then the parameters are read.
async function lookupBefore(dir, ids) {
  const browser = await browserLib.launch();
  const server = await browserLib.serveStatic(dir);
  const t0 = Date.now();
  let failed = 0;
  try {
    const page = await (await browserLib.newContext(browser, LOOKUP_VIEWPORT)).newPage();
    for (const { id } of ids) {
      try {
        await page.goto(`${server.url}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
        await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
        await browserLib.settle(page, { hideToggle: true });
        await page.evaluate(PARAMS);
      } catch (_) { failed++; }
    }
  } finally {
    await server.close();
    await browser.close().catch(() => {});
  }
  return { stories: ids.length, failed, wallSeconds: round((Date.now() - t0) / 1000, 1), msPerStory: round((Date.now() - t0) / ids.length, 0) };
}

// As the board looks a story up now: the real storyParams of the layer's renderer (the browser launch is inside the time).
async function lookupAfter(dir, ids) {
  const t0 = Date.now();
  const renderer = await require(path.join(STACK, 'ui-web', 'tooling', 'ui-web-renderer.cjs')).create({ viewport: LOOKUP_VIEWPORT, storybookDir: dir });
  const launched = Date.now() - t0;
  let failed = 0;
  try {
    for (const { id } of ids) {
      try { await renderer.storyParams(id); } catch (_) { failed++; }
    }
  } finally {
    await renderer.close().catch(() => {});
  }
  return { stories: ids.length, failed, wallSeconds: round((Date.now() - t0) / 1000, 1), launchSeconds: round(launched / 1000, 1), msPerStory: round((Date.now() - t0 - launched) / ids.length, 0) };
}

// ---------------------------------------------------------------------------
// the commands
// ---------------------------------------------------------------------------
function args(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--') { a._ = argv.slice(i + 1); break; }
    if (argv[i] === '--layer-ref') a.layerRef = true;
    else if (argv[i] === '--changed-only') a.changedOnly = true;
    else if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[++i];
    else throw new Error(`unexpected argument ${argv[i]}`);
  }
  return a;
}
const need = (a, k) => { if (a[k] === undefined) { process.stderr.write(`measure: --${k} is required\n`); process.exit(2); } return a[k]; };

function environment() {
  return { nproc: require('os').cpus().length, node: process.version, hostname: process.env.HOSTNAME || null, job: process.env.CI_JOB_ID || null, pipeline: process.env.CI_PIPELINE_ID || null };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const a = args(rest);
  OUT = a.out ? path.resolve(a.out) : null;
  if (OUT !== null) fs.mkdirSync(path.dirname(OUT), { recursive: true });
  if (command === 'sweep') {
    const dir = path.resolve(need(a, 'storybook'));
    let ids = storyIds(dir);
    if (a.limit) ids = ids.slice(0, Number(a.limit));
    emit({ kind: 'sweep-start', stories: ids.length, storybook: dirStats(dir), env: environment() });
    if (a.layerRef) emit(Object.assign({ kind: 'sweep' }, await layerReference(dir, ids)));
    for (const mode of (a.modes || 'contexts').split(',')) {
      for (const n of need(a, 'ns').split(',').map(Number)) {
        if (n === 1 && mode !== (a.modes || 'contexts').split(',')[0]) continue; // N = 1 is the same run in both modes
        emit(Object.assign({ kind: 'sweep' }, await sweepOnce(dir, ids, n, mode)));
      }
    }
  } else if (command === 'shots') {
    const dir = path.resolve(need(a, 'storybook'));
    emit(Object.assign({ kind: 'shots' }, await keepShots(dir, storyIds(dir), Number(a.n || 4), path.resolve(need(a, "out-dir")), a["max-mb"] ? Number(a["max-mb"]) : 0)));
  } else if (command === 'layer-workers') {
    const dir = path.resolve(need(a, 'storybook'));
    let ids = storyIds(dir);
    if (a.limit) ids = ids.slice(0, Number(a.limit));
    emit({ kind: 'layer-workers-start', stories: ids.length, env: environment() });
    for (const phase of ['story', 'params']) {
      for (const n of need(a, 'ns').split(',').map(Number)) emit(Object.assign({ kind: 'layer-workers' }, await layerWorkers(dir, ids, n, phase)));
    }
  } else if (command === 'lookup') {
    const dir = path.resolve(need(a, 'storybook'));
    const manifest = JSON.parse(fs.readFileSync(need(a, 'manifest'), 'utf8'));
    const changedPaths = new Set(need(a, 'changed').split(','));
    const titles = new Set(manifest.filter((e) => changedPaths.has(e.path)).map((e) => e.title));
    const all = a.limit ? storyIds(dir).slice(0, Number(a.limit)) : storyIds(dir);
    const changed = all.filter((s) => titles.has(s.title));
    emit({ kind: 'lookup', stories: all.length, changedEntities: changedPaths.size, changedStories: changed.length });
    if (!a.changedOnly) {
      emit(Object.assign({ kind: 'lookup-before', phase: 'all stories, load event + settle' }, await lookupBefore(dir, all)));
      emit(Object.assign({ kind: 'lookup-after', phase: 'all stories, no settle, domcontentloaded' }, await lookupAfter(dir, all)));
    }
    emit(Object.assign({ kind: 'lookup-after-changed', phase: 'stories of the changed entities only' }, await lookupAfter(dir, changed)));
  } else if (command === 'exec') {
    const label = need(a, 'label');
    if (a._.length === 0) { process.stderr.write('measure: exec needs a command after --\n'); process.exit(2); }
    const sampler = new Sampler().start();
    const t0 = Date.now();
    // Asynchronous, so that the sampler's timer ticks while the command runs (a blocking spawn would leave it two samples).
    const status = await new Promise((resolve) => {
      const child = cp.spawn(a._[0], a._.slice(1), { stdio: 'inherit' });
      child.on('error', () => resolve(127));
      child.on('close', (code, signal) => resolve(code === null ? (signal ? 128 : 1) : code));
    });
    const wall = Date.now() - t0;
    emit({ kind: 'exec', label, command: a._.join(' '), exit: status, wallSeconds: round(wall / 1000, 1), sampler: sampler.stop() });
    process.exitCode = status === 0 ? 0 : 1;
  } else if (command === 'contend') {
    const dir = path.resolve(need(a, 'storybook'));
    const slot = Number(need(a, 'slot-s'));
    const label = need(a, 'label');
    const ids = storyIds(dir);
    // T0: the next whole minute of the wall clock at least 25 s ahead (every peer of the VM reads the same clock), then one
    // slot per N, so that peers started within a few seconds of each other measure at the same time.
    let t0 = Math.ceil((Date.now() + 25000) / 60000) * 60000;
    emit({ kind: 'contend-start', label, peers: Number(need(a, 'peers')), t0Epoch: t0, slotSeconds: slot, stories: ids.length, env: environment() });
    for (const n of need(a, 'ns').split(',').map(Number)) {
      const wait = t0 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const late = Math.max(0, Date.now() - t0);
      const r = await sweepOnce(dir, ids, n, 'contexts');
      emit(Object.assign({ kind: 'contend', label, peers: Number(a.peers), slotStartEpoch: t0, startedLateSeconds: round(late / 1000, 1), overranSlot: Date.now() > t0 + slot * 1000 }, r));
      t0 += slot * 1000;
    }
  } else {
    process.stderr.write('usage: measure.cjs sweep|layer-workers|lookup|exec|contend ... (see the header of the file)\n');
    process.exit(2);
  }
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
