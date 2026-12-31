// ui-web-shot-cache.cjs — the renderer of the screenshot job that answers from the store of an earlier run (facts UI-WEB-642 to
// UI-WEB-655): it wraps the real renderer, has the same calls, and starts the real one, hence the browser, only when a picture has to be
// rendered. The engine that judges (ui-screenshots-core.cjs) does not know about it. Node core only.
//
// Owns: which call is answered from the store and which is rendered, what a render may be kept after (UI-WEB-644), the store the run
// publishes, the log lines, the list of stories of a run that builds nothing, and the two commands the job script runs for them.
//
// Deliberately NOT here: the keys (ui-web-shot-key.cjs), the store and its search (ui-web-shot-store.cjs), any finding.
//
//   node ui-web-shot-cache.cjs fetch --mode mr|push|full --dir <dir>   looks for the store of this run and leaves it, or why there is none,
//                                                                      in <dir>; exit 2 for a bad UI_WEB_SCREENSHOTS_STORE or
//                                                                      UI_WEB_ARTIFACT_LIMIT_MB
//   node ui-web-shot-cache.cjs index --dir <dir> --out <dir> [--root <dir>]
//                                      writes <out>/index.json from the kept story list when that list is certainly the one of the
//                                      checkout (UI-WEB-653); exit 75 and one line when it is not
//
// API
//   wrap(real, {out, store: 'read' | 'write', storeDir, trial}) -> {create(options)}, a renderer module in the shape of
//   ui-web-renderer.cjs. A call adds the names of the entries it keeps to `ids`, an array in its options, and `forget(ids)` takes
//   those entries and the list of stories out of the store the run publishes: the engine's renders after the stop of UI-LAY-17. `out` is the directory `compare` writes to. With `trial` nothing may be rendered: the first call that would
//   render ends the process with exit 75, and a run that got to its end leaves <storeDir>/trial-done.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { createKeyer } = require('./ui-web-shot-key.cjs');
const store = require('./ui-web-shot-store.cjs');
const records = require('../../ui/tooling/ui-run-record.cjs');
const { browserLost } = require('../../ui/tooling/ui-browser.cjs');

const LABEL = 'ui-web-screenshots';
const NEEDS_BUILD = 75;
const FOUND = 'from.json';

const posix = (p) => p.split(path.sep).join('/');
const log = (line) => process.stderr.write(`${LABEL}: store: ${line}\n`);
const firstLine = (e) => String((e && e.message) || e).split('\n')[0];

// The paths of the checkout: the roots as the keyer sees them.
function checkout(root) {
  const appRoot = fs.realpathSync(root);
  const repo = fs.realpathSync(uiRoot.repoRootOf(root));
  const app = posix(path.relative(repo, appRoot));
  const real = (file) => {
    try { return fs.realpathSync(file); } catch (_) { return path.resolve(file); }
  };
  return {
    // The repo-relative path of a file, or null for one outside the repository.
    rel(file) {
      const rel = posix(path.relative(repo, real(file)));
      return rel === '' || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
    },
    // An `importPath` of the index of a Storybook, which is relative to the application root.
    story: (importPath) => path.posix.normalize(app === '' ? importPath : `${app}/${importPath}`),
  };
}

function readIndex(storybookDir) {
  const index = JSON.parse(fs.readFileSync(path.join(storybookDir, 'index.json'), 'utf8'));
  return Object.values(index.entries || {}).filter((e) => e && e.type === 'story' && typeof e.id === 'string' && typeof e.importPath === 'string')
    .map((e) => ({ id: e.id, importPath: e.importPath.replace(/^\.\//, '') }));
}

// UI-WEB-653: whether the kept story list is that of the checkout; else why not.
function listDoubt(kept, keyer) {
  if (kept === null) return 'the store keeps no list of the stories';
  const { files, closed } = keyer.stories();
  if (!closed) return 'the Storybook configuration can take other files as stories';
  const held = new Map(kept.files);
  if (held.size !== files.length || files.some((f) => !held.has(f))) return 'the set of stories files changed';
  const changed = files.find((f) => keyer.story(f, { storyId: f }).key !== held.get(f));
  return changed === undefined ? null : `${changed} or something every story depends on changed`;
}

// The store a `fetch` left in the directory: {open, from} or {reason}.
function fetched(dir) {
  let found;
  try { found = JSON.parse(fs.readFileSync(path.join(dir, FOUND), 'utf8')); } catch (e) { return { reason: `the search left no answer (${firstLine(e)})` }; }
  if (!found.archive) return { reason: String(found.reason) };
  const open = store.openStore(found.archive);
  return open.reason ? { reason: open.reason } : { open, from: found.from };
}

// ---------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------

function wrap(real, context) {
  return { create: (options) => create(real, context, options) };
}

async function create(real, context, options) {
  const outset = options.shotOutsetOf || (() => null);
  let keyer = null;
  let kept = null;
  let reason = null;
  let paths = null;
  try {
    paths = checkout(options.root);
    keyer = createKeyer({ root: options.root, env: process.env });
    if (keyer.unusable !== null) { reason = keyer.unusable; keyer = null; }
  } catch (e) {
    // A store is never a reason to fail the job (UI-WEB-649): with no key every picture is rendered.
    reason = `the keys cannot be computed (${firstLine(e)})`;
    keyer = null;
  }
  if (keyer !== null) {
    const found = fetched(context.storeDir);
    if (context.store === 'read' && found.open) kept = found;
    else reason = found.reason || 'the store is not read';
  }
  let writer = null;
  if (keyer !== null) {
    // UI-WEB-681: the artifact holds the output directory, of a try the one above it, and on a push to the default branch (which alone
    // writes without reading) the Storybook build.
    try {
      writer = store.createWriter(context.out, {
        limit: store.limitOf(process.env),
        within: context.trial ? path.dirname(context.out) : context.out,
        also: context.store === 'write' ? [options.storybookDir] : [],
      });
    } catch (e) { log(`no store is published: ${firstLine(e)}`); }
  }
  // UI-WEB-701: what the job script needs to publish the store of a run that was ended.
  if (writer !== null && options.run) options.run.store({ key: store.FORMAT, publish: true, source: context.out, push: context.store === 'write', storybook: options.storybookDir });

  let renderer = null;
  const start = () => {
    if (context.trial) process.exit(NEEDS_BUILD);
    if (renderer === null) renderer = Promise.resolve(real.create(options));
    return renderer;
  };
  // A run with nothing to take starts the renderer here, so a browser that cannot start ends it as it always did; one that reads starts it
  // at the first picture it lacks, and a failure there is the same failure of the run, not one of a story.
  if (kept === null && !context.trial) await start();
  const rendererNow = () => start().catch((e) => {
    process.stderr.write(`${LABEL}: ${firstLine(e)}\n`);
    process.exit(1);
  });

  let index = null;
  const fileOfStory = (storyId) => {
    if (index === null) {
      try { index = new Map(readIndex(options.storybookDir).map((s) => [s.id, s.importPath])); } catch (_) { index = new Map(); }
    }
    return index.has(storyId) ? paths.story(index.get(storyId)) : null;
  };

  const counts = { rendered: 0, taken: 0 };
  const params = new Map();
  const seen = (storyId, info) => {
    if (info) params.set(storyId, { ds: info.ds || null, screen: info.screen || null, state: info.state || null });
  };
  const keep = (entry) => {
    // UI-WEB-700: nothing of a render that was open when the browser was lost.
    if (writer === null || browserLost()) return;
    try { if (writer.add(entry)) records.keep(writer.stage(entry)); } catch (e) { log(`a picture is not kept: ${firstLine(e)}`); }
  };
  // UI-WEB-644: what the page did decides whether its render may be kept.
  const clean = (report, keyed, page) => !report.unsettled && (report.outside || []).length === 0 && (report.files || []).every((file) => {
    if (page !== null && path.resolve(file) === path.resolve(page)) return true;
    const rel = paths.rel(file);
    return rel !== null && (rel.split('/').includes('node_modules') || keyed.holds(rel));
  });

  // Two calls in flight for the same render share one answer. Nothing of it is held once it is given (UI-WEB-673): a later call for it
  // reads what the run wrote into its own store.
  const running = new Map();
  const once = (id, make) => {
    let answer = running.get(id);
    if (answer === undefined) {
      answer = make();
      running.set(id, answer);
      const done = () => running.delete(id);
      answer.then(done, done);
    }
    return answer;
  };
  const written = (id) => {
    if (writer === null) return null;
    try { return writer.read(id); } catch (_) { return null; }
  };
  // The kept entry of a render, whose key may depend on what the entry says; null when there is none that checks.
  const take = (id, keyOf) => {
    if (kept === null) return null;
    const data = kept.open.data(id);
    if (data === undefined) return null;
    try {
      const keyed = keyOf(data);
      return keyed === null ? null : kept.open.get(id, keyed.key);
    } catch (_) {
      return null;
    }
  };
  // A key that cannot be computed renders.
  const keyed = (make) => {
    if (keyer === null) return null;
    try { return make(); } catch (e) { log(`a render has no key: ${firstLine(e)}`); return null; }
  };

  // One call of a story: `kind` the kind of its entry, `width` of a screen, `call` the render.
  const storyCall = (kind, id, storyId, width, call) => once(id, async () => {
    const again = written(id);
    if (again !== null) return kind === 'params' ? again.data : { ...again.data, png: again.png };
    const file = keyer === null ? null : fileOfStory(storyId);
    const keyOf = (data) => (file === null ? null : keyed(() => keyer.story(file, { storyId, width, outset: kind === 'story' && data && data.ds ? outset(data.ds, data.state) : null })));
    const held = take(id, keyOf);
    if (held !== null) {
      if (held.png !== null) counts.taken++;
      keep({ id, key: keyOf(held.data).key, kind, data: held.data, png: held.png });
      seen(storyId, held.data);
      return kind === 'params' ? held.data : { ...held.data, png: held.png };
    }
    const report = {};
    const result = await call(await rendererNow(), report);
    const picture = result && result.png !== undefined ? result.png : null;
    if (Buffer.isBuffer(picture)) counts.rendered++;
    seen(storyId, result);
    const data = result && { ds: result.ds || null, screen: result.screen || null, state: result.state || null, geometry: result.geometry || null };
    // A story of a state whose root was not found, or has no size, is not kept.
    const complete = result && (picture === null ? !(kind === 'story' && data.ds && data.state) : Buffer.isBuffer(picture));
    const key = complete ? keyOf(data) : null;
    // The picture of a story that stands for no state is compared with nothing, so none is kept.
    if (key !== null && clean(report, key, null)) keep({ id, key: key.key, kind, data, png: kind === 'story' && !(data.ds && data.state) ? null : picture });
    return result;
  });

  // One call that reads a file of the checkout or the composed page of a combination.
  const pageCall = (file, make) => {
    const rel = paths === null ? null : paths.rel(file);
    if (rel !== null) return make(rel, null, rel);
    let html;
    try { html = fs.readFileSync(file, 'utf8'); } catch (_) { return make(null, null, path.basename(file)); }
    // The composed page lies outside the repository; its <base> names the folder of the sample it was composed into.
    const base = /<base href="(file:[^"]*)">/.exec(html);
    let folder = null;
    try { folder = base === null ? null : paths.rel(require('url').fileURLToPath(base[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'))); } catch (_) { folder = null; }
    const digest = crypto.createHash('sha256').update(html.replace(/<base href="[^"]*">/, '')).digest('hex');
    return make(folder === null ? null : `${folder}/composed.html`, html, `composed ${digest}`);
  };

  let stopped = false;
  let published = false;
  // The store and the lines of the log, once: at the end of the run, or ahead of a close that never comes.
  const publish = () => {
    if (published) return;
    published = true;
    if (writer !== null) {
      try {
        let stories = null;
        if (!stopped && fileOfStory('') === null && index.size > 0) {
          stories = {
            files: keyer.stories().files.map((f) => [f, keyer.story(f, { storyId: f }).key]),
            list: [...index].map(([id, importPath]) => ({ id, importPath, params: params.get(id) || null })),
          };
        }
        writer.setStories(stories);
        const done = writer.finish();
        const limited = store.limitLine(done);
        if (limited !== null) log(limited);
        log(`published ${done.entries} entries, ${done.bytes} bytes`);
      } catch (e) {
        log(`no store is published: ${firstLine(e)}`);
      }
    }
    const source = kept === null ? `; no store was used: ${reason}` : ` taken from pipeline ${kept.from.pipeline} of ${kept.from.where}`;
    log(`${counts.rendered} pictures rendered, ${counts.taken}${kept === null ? ' taken' : ''}${source}`);
    const whole = keyer === null ? null : keyer.firstWhole();
    if (whole !== null) log(`the whole source tree is in keys: ${whole}`);
  };
  const named = (more, id) => {
    if (more && more.ids) more.ids.push(id);
    return id;
  };
  return {
    publish,
    forget(ids) {
      stopped = true;
      if (writer !== null) for (const id of ids) writer.remove(id);
    },
    sample: (file, elementId, more = {}) => pageCall(file, (rel, html, name) => {
      const id = named(more, `sample:${name}:${elementId}:${JSON.stringify(more.shotOutset || null)}`);
      return once(id, async () => {
        const again = written(id);
        if (again !== null) return again.png;
        const key = rel === null ? null : keyed(() => (html === null ? keyer.sample(rel, { id: elementId, outset: more.shotOutset }) : keyer.page(html, rel, { id: elementId, outset: more.shotOutset })));
        const held = key === null ? null : take(id, () => key);
        if (held !== null) {
          counts.taken++;
          keep({ id, key: key.key, kind: 'sample', png: held.png });
          return held.png;
        }
        const report = {};
        const picture = await (await rendererNow()).sample(file, elementId, { shotOutset: more.shotOutset, report });
        if (Buffer.isBuffer(picture)) {
          counts.rendered++;
          if (key !== null && clean(report, key, file)) keep({ id, key: key.key, kind: 'sample', png: picture });
        }
        return picture;
      });
    }),
    story: (storyId, more) => storyCall('story', named(more, `story:${storyId}`), storyId, null, (r, report) => r.story(storyId, { report })),
    screenStory: (storyId, width, more) => storyCall('screen', named(more, `screen:${storyId}@${width}`), storyId, width, async (r, report) => {
      const result = await r.screenStory(storyId, width, { report });
      // A side of a drift pair that could not be read is not kept (UI-WEB-316, UI-WEB-644).
      if (result && result.png && !(result.geometry && result.geometry.drift)) report.unsettled = true;
      return result;
    }),
    storyParams: (storyId, more) => {
      const geometry = Boolean(more && more.geometry);
      return storyCall('params', named(more, `params:${storyId}:${geometry}`), storyId, null, (r, report) => r.storyParams(storyId, { geometry, report }));
    },
    async allStoryParams(storyIds) {
      if (kept !== null && keyer !== null) {
        const list = kept.open.stories;
        const known = new Map((list ? list.list : []).map((s) => [s.id, s.params]));
        if (storyIds.every((id) => known.get(id)) && listDoubt(list, keyer) === null) {
          for (const id of storyIds) seen(id, known.get(id));
          return Object.fromEntries(storyIds.map((id) => [id, { ...known.get(id) }]));
        }
      }
      const r = await rendererNow();
      if (typeof r.allStoryParams !== 'function') throw new Error('the renderer has no one-call read of the story parameters');
      const all = await r.allStoryParams(storyIds);
      for (const id of storyIds) seen(id, all && all[id]);
      return all;
    },
    sampleSnapshot: (file, width, more) => pageCall(file, (rel, html, name) => {
      const id = named(more, `snapshot:${name}@${width}`);
      return once(id, async () => {
        const again = written(id);
        if (again !== null) return again.data;
        const key = rel === null || html !== null ? null : keyed(() => keyer.snapshot(rel, { width }));
        const held = key === null ? null : take(id, () => key);
        if (held !== null) {
          keep({ id, key: key.key, kind: 'snapshot', data: held.data });
          return held.data;
        }
        const r = await rendererNow();
        // No message: the engine words this as it does for a renderer without the call.
        if (typeof r.sampleSnapshot !== 'function') throw new Error('');
        const report = {};
        const snapshot = await r.sampleSnapshot(file, width, { report });
        if (key !== null && snapshot && snapshot.drift && clean(report, key, file)) keep({ id, key: key.key, kind: 'snapshot', data: snapshot });
        return snapshot;
      });
    }),
    async close() {
      if (renderer !== null) await (await renderer).close();
      publish();
      if (context.trial) fs.writeFileSync(path.join(context.storeDir, 'trial-done'), '');
    },
  };
}

// ---------------------------------------------------------------------------
// The store of a run that was ended (UI-WEB-701)
// ---------------------------------------------------------------------------

// `id` tells this run's record from another; `out` is the output directory of the job.
function rebuild({ record, id, out }) {
  const read = records.read(record, id, LABEL);
  const head = read === null ? undefined : read.lines.find((l) => l.store);
  if (head === undefined || head.store.key !== store.FORMAT || head.store.publish !== true) return;
  // UI-LAY-17: what follows the stop, as the last end of a render after it says.
  const last = read.lines.filter((l) => Array.isArray(l.forget)).pop();
  const forgotten = new Set(last === undefined ? [] : last.forget);
  const entries = read.lines.flatMap((l) => (Array.isArray(l.kept) ? l.kept : [])).filter((e) => e && !forgotten.has(e.id));
  const published = store.rebuild(out, entries, { source: head.store.source, limit: store.limitOf(process.env), also: head.store.push ? [head.store.storybook] : [] });
  if (published === null) return;
  const limited = store.limitLine(published);
  if (limited !== null) log(limited);
  log(`published ${published.entries} entries, ${published.bytes} bytes`);
}

// ---------------------------------------------------------------------------
// The commands of the job script
// ---------------------------------------------------------------------------

async function fetchCommand(o) {
  const mode = store.modeOf(process.env);
  // UI-WEB-682: a bad limit is refused here, before the install, though the store is written later.
  store.limitOf(process.env);
  let found;
  // The release run takes nothing and publishes nothing; the job script says so where it renders.
  if (o.mode === 'full') return;
  if (o.mode === 'push') found = { reason: 'a push to the default branch renders everything' };
  else if (mode === 'off') found = { reason: 'UI_WEB_SCREENSHOTS_STORE is off' };
  else found = await store.findStore({ env: process.env, scratch: o.dir });
  fs.writeFileSync(path.join(o.dir, FOUND), JSON.stringify(found));
}

// Returns why the run has to build, or null when the list was written.
function indexCommand(o) {
  const found = fetched(o.dir);
  if (!found.open) return found.reason;
  const root = uiRoot.appRootOf(o.root);
  const keyer = createKeyer({ root, env: process.env });
  if (keyer.unusable !== null) return keyer.unusable;
  const doubt = listDoubt(found.open.stories, keyer);
  if (doubt !== null) return doubt;
  const entries = Object.fromEntries(found.open.stories.list.map((s) => [s.id, { type: 'story', id: s.id, importPath: `./${s.importPath}` }]));
  fs.mkdirSync(o.out, { recursive: true });
  fs.writeFileSync(path.join(o.out, 'index.json'), JSON.stringify({ v: 5, entries }));
  return null;
}

async function main(argv) {
  const command = argv[0];
  const o = { mode: null, dir: null, out: null, root: process.cwd(), record: null, id: null };
  for (let i = 1; i + 1 < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '');
    if (!(name in o)) break;
    o[name] = argv[i + 1];
  }
  if (command === 'fetch' && o.dir !== null && ['mr', 'push', 'full'].includes(o.mode)) {
    await fetchCommand(o);
    return 0;
  }
  if (command === 'rebuild' && o.record !== null && o.id !== null && o.out !== null) {
    rebuild(o);
    return 0;
  }
  if (command === 'index' && o.dir !== null && o.out !== null) {
    let why;
    try { why = indexCommand(o); } catch (e) { why = `the list cannot be checked (${firstLine(e)})`; }
    if (why === null) return 0;
    process.stderr.write(`${LABEL}: the run installs and builds: ${why}\n`);
    return NEEDS_BUILD;
  }
  process.stderr.write('usage: ui-web-shot-cache.cjs fetch --mode mr|push|full --dir <dir> | index --dir <dir> --out <dir> [--root <dir>] | rebuild --record <file> --id <id> --out <dir>\n');
  return 2;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    process.stderr.write(`${LABEL}: ${firstLine(e)}\n`);
    process.exitCode = e instanceof store.StoreUsageError ? 2 : 1;
  });
}

// The accessibility job checks its kept story list by the same rules (ui-web-a11y-cache.cjs).
module.exports = { wrap, NEEDS_BUILD, checkout, listDoubt, readIndex };
