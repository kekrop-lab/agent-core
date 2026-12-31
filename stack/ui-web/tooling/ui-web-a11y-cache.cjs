// ui-web-a11y-cache.cjs — the kept results of the web accessibility job (facts UI-WA-97 to UI-WA-110): which states and screens a run takes
// from the store of an earlier one, what may be kept of a scan, the store the run publishes and its log lines, and the two commands the job
// script runs before the install and before the self-test. Node core only.
//
// Owns: the variable UI_WEB_A11Y_STORE, the key of a story state (UI-WA-98) and of a listed screen state (UI-WA-99), the shape of a kept
// result, and what the browser of a scan is watched for (UI-WA-100, UI-WA-102).
//
// Deliberately NOT here: the walk over the source tree and the environment of a render (ui-web-shot-key.cjs), the search for a store and
// its format (ui-web-shot-store.cjs), the check of a kept story list (ui-web-shot-cache.cjs), which files reach a screen
// (ui-web-a11y-screens.cjs), the bounded waits of the scan and every finding (stack/ui ui-a11y-core.cjs). No failure here fails the job
// but a bad value of the variable: what cannot be told is scanned.
//
//   node ui-web-a11y-cache.cjs fetch --mode mr|push|full --dir <dir>
//       looks for the store of this run and leaves it, or why there is none, in <dir>; exit 2 for a bad UI_WEB_A11Y_STORE or UI_WEB_ARTIFACT_LIMIT_MB
//   node ui-web-a11y-cache.cjs plan --dir <dir> --elements <file> [--screen-ids <file>] [--storybook <dir>] [--built] [--root <dir>]
//       prints `build=yes|no`, `app=yes|no`, `scan=yes|no`: what this run still has to do. Without --built it is asked before the install and
//       leaves in <dir> what the run decides by (UI-WA-99, UI-WEB-631): every key, the project as the findings are judged by it and, when
//       no build is needed, the kept story list. `scan` reads that and computes no key, so what the install, the build or the start of the
//       application writes changes no key and no decision. With --built it reads the index of the build and computes nothing.
//   node ui-web-a11y-cache.cjs rebuild --record <file> --id <id> --out <dir>
//       after a `scan` that a signal ended: publishes in <dir> the store of what the run record says was done and kept (UI-WA-117)

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const screensCore = require('../../ui/tooling/ui-screenshots-core.cjs');
const a11y = require('../../ui/tooling/ui-a11y-core.cjs');
const { raceDeadline, EXPIRED } = require('../../ui/tooling/ui-browser.cjs');
const { statesOf } = require('../../ui/tooling/ui-screens.cjs');
const { createStop } = require('../../ui/tooling/ui-open.cjs');
const { createKeyer, NOT_IN_KEY, canonical, versionsOfTheJob } = require('./ui-web-shot-key.cjs');
const shotStore = require('./ui-web-shot-store.cjs');
const records = require('../../ui/tooling/ui-run-record.cjs');
const { checkout, listDoubt, readIndex } = require('./ui-web-shot-cache.cjs');
const { reach } = require('./ui-web-a11y-screens.cjs');
const { loadConfig } = require('./ui-web-config.cjs');

const LABEL = 'ui-web-a11y';
const FOUND = 'from.json';
const PLAN = 'plan.json';
// What a web story and the judgement of its states are, of the profile of the gate.
const PROFILE = { combinations: true };
// The longest the requests of a screen still open at its end, or the body of an answer, are waited for.
const ANSWER_MS = 5000;
// The longest the judgement of all the requests of one screen takes. An answer of the driver can never come: that of the script a service
// worker loads is one.
const JUDGE_MS = 15000;
// UI-WA-100: the kinds of request that load a part of the page: what the browser renders or runs. Every other kind is data, one this list
// does not know included: a preload of `fetch` is `other`, and the `fetch` it serves makes no request of its own.
const PAGE_TYPES = new Set(['document', 'stylesheet', 'script', 'image', 'font', 'media']);

const posix = (p) => p.split(path.sep).join('/');
const log = (line) => process.stderr.write(`${LABEL}: store: ${line}\n`);
const firstLine = (e) => String((e && e.message) || e).split('\n')[0];
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const { isObject, textOrNull } = shotStore;

// ---------------------------------------------------------------------------
// The store (UI-WA-103, UI-WA-104)
// ---------------------------------------------------------------------------

// No line break: a text of a store goes into a finding line.
const line = (v) => typeof v === 'string' && !/[\r\n]/.test(v);
const lines = (v) => Array.isArray(v) && v.every(line);
const lineOrNull = (v) => v === null || v === undefined || line(v);
const validKeyboard = (k) => isObject(k) && lines(k.unreachable) && lines(k.notVisible) && lineOrNull(k.trap) && lineOrNull(k.focusEscaped)
  && lineOrNull(k.leak) && lineOrNull(k.escapeNotClosed) && typeof (k.empty || false) === 'boolean' && !k.dialogMissing && (k.cutOff === null || k.cutOff === undefined);

// A kept result is its raw file, the walk and, for a story, its `ds` and `state`; `params` is a story that stands for no state of its run.
function validEntry(e) {
  const d = e.data;
  if (!isObject(d)) return false;
  const story = textOrNull(d.ds) && textOrNull(d.state) && d.screen === null;
  if (e.kind === 'params') return e.picture === null && story;
  return e.picture !== null && validKeyboard(d.keyboard) && (e.kind === 'screen' || story);
}

const validRaw = (raw) => isObject(raw) && Array.isArray(raw.violations) && raw.violations.every((v) => isObject(v) && line(v.id)
  && Array.isArray(v.nodes) && v.nodes.every((n) => isObject(n) && Array.isArray(n.target) && n.target.flat().every(line)));

function parseRaw(bytes) {
  try { const raw = JSON.parse(bytes.toString('utf8')); return validRaw(raw) ? raw : null; } catch (_) { return null; }
}

const store = shotStore.bind({
  format: 'ui-web-a11y-store/1',
  variable: 'UI_WEB_A11Y_STORE',
  job: 'ui-web-a11y',
  extension: '.json',
  kinds: new Set(['story', 'screen', 'params']),
  validEntry,
  readable: (bytes) => parseRaw(bytes) !== null,
});

// The store a `fetch` left in the directory: {open, from} or {reason}.
function fetched(dir) {
  let found;
  try { found = JSON.parse(fs.readFileSync(path.join(dir, FOUND), 'utf8')); } catch (e) { return { reason: `the search left no answer (${firstLine(e)})` }; }
  if (!found.archive) return { reason: String(found.reason) };
  const open = store.openStore(found.archive);
  return open.reason ? { reason: open.reason } : { open, from: found.from };
}

// The result of a kept entry, as the scan gave it; null when there is none that checks.
function resultOf(held) {
  if (held === null || held.png === null) return null;
  const raw = parseRaw(held.png);
  if (raw === null) return null;
  return { raw, rawText: held.png.toString('utf8'), violations: a11y.violationsOf(raw), framesNotScanned: [], keyboard: { ...held.data.keyboard, cutOff: null } };
}

// ---------------------------------------------------------------------------
// The keys (UI-WA-98, UI-WA-99)
// ---------------------------------------------------------------------------

// UI-WA-38, UI-WA-98: the settings by their values, without what only judges.
function settingsOf(text) {
  try {
    const all = JSON.parse(text.replace(/^\uFEFF/, ''));
    const out = Object.fromEntries(Object.entries(all).filter(([k]) => !NOT_IN_KEY.has(k)));
    const drop = (entry) => (isObject(entry) ? Object.fromEntries(Object.entries(entry).filter(([k]) => k !== 'allowEmpty')
      .map(([k, v]) => [k, k === 'states' && Array.isArray(v) ? v.map(drop) : v])) : entry);
    if (Array.isArray(out.screens)) out.screens = out.screens.map(drop);
    return canonical(out);
  } catch (_) {
    return text;
  }
}

// UI-WA-14, UI-WA-98: the versions of the scan libraries the job loads. The ones of the image come first, as for Playwright: they are there
// before and after the install, and a copy of the project's own is in the key through the lockfile.
function scanVersions(env) {
  const version = (name) => {
    const image = (env.NODE_PATH || '').split(path.delimiter).filter(Boolean).map((d) => () => path.join(d, name, 'package.json'));
    for (const lookup of [...image, () => require.resolve(`${name}/package.json`), () => require.resolve(`${name}/package.json`, { paths: [uiRoot.packageLookupDir()] })]) {
      try { return JSON.parse(fs.readFileSync(lookup(), 'utf8')).version; } catch (_) { /* the next place */ }
    }
    return 'absent';
  };
  return { axe: version('axe-core'), axePlaywright: version('@axe-core/playwright') };
}

const KEY_PROFILE = { format: 'ui-web-a11y-key/1', outDirs: ['.ui-deps-cache/', 'ui-web-a11y/', 'ui-web-screenshots/', 'storybook-static/'], settings: settingsOf, moreVersions: scanVersions };

const keyerOf = (root, env) => createKeyer({ root, env, profile: KEY_PROFILE });

// A story key in two steps: the part that reads the tree is computed before the install for each stories file, and what the story is called
// and whether it emulates focus is added when its id is known, which may be only after the build.
const fileKey = (keyer, file) => keyer.story(file, { storyId: file }).key;
const derivedKey = (base, storyId, emulatesFocus) => sha(canonical([base, storyId, emulatesFocus]));
const storyKey = (keyer, file, storyId, emulatesFocus) => derivedKey(fileKey(keyer, file), storyId, emulatesFocus);

const idOfState = (screen, state) => (state.name === null ? screen.id : `${screen.id}/${state.name}`);

// The names of the variables the start of the application can read: those of the command and of the package scripts it may call (UI-WA-99).
function startVariables(root, command) {
  const texts = [command];
  for (const dir of new Set([root, uiRoot.repoRootOf(root)])) {
    try { texts.push(...Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts || {}).map(String)); } catch (_) { /* no scripts */ }
  }
  return [...new Set(texts.flatMap((t) => [...t.matchAll(/\$\{?([A-Za-z_]\w*)/g)].map((m) => m[1])))].sort();
}

// The keys of the states of the screens of a run: {screens: {id: {key, hashes, whole}}} or {screens: {}, reason}.
function screenKeys(root, keyer, chosen, env) {
  const doubt = keyer.unusable !== null ? keyer.unusable : keyer.screenDoubt();
  if (doubt !== null) return { screens: {}, reason: doubt };
  const out = {};
  const named = startVariables(root, env.UI_WEB_APP_START || '');
  for (const { screen, entities, files, reason } of reach(root, { screens: chosen, files: keyer.files })) {
    const setup = screen.setup === undefined ? null : posix(path.relative(uiRoot.repoRootOf(root), path.join(root, ...screen.setup.split('/'))));
    const held = files === null ? null : [...files, ...(setup === null ? [] : [setup])];
    for (const state of statesOf(screen)) {
      const id = idOfState(screen, state);
      const what = {
        kind: 'screen', id, screen: screen.id, state: state.name, path: state.path, steps: state.steps, setup: screen.setup || null, dialog: state.dialog || null,
        entities, start: env.UI_WEB_APP_START || null, url: env.UI_WEB_APP_URL || null,
      };
      const keyed = keyer.screen({ files: held, what, variables: named });
      // The hashes are those of the tree the key was computed on: what the application serves is compared with them (UI-WA-100).
      out[id] = { key: keyed.key, hashes: keyed.files.map((f) => keyer.contentOf(f)).filter((h) => h !== null), whole: keyed.whole === null ? null : reason || keyed.whole };
    }
  }
  return { screens: out };
}

// ---------------------------------------------------------------------------
// The browser of a scan (UI-WA-100, UI-WA-102)
// ---------------------------------------------------------------------------

const brief = (url) => String(url).replace(/\s+/g, '').slice(0, 200);
const local = (url) => /^(?:data|blob|about):/.test(url);

// What the driver does not see the requests of: told by the page itself.
async function watchBlind(context, seen) {
  await context.exposeBinding('__uiA11yUnseen', (_, name) => seen(`it started a ${name}, whose requests are not seen`));
  await context.addInitScript(() => {
    for (const name of ['SharedWorker', 'WebTransport', 'RTCPeerConnection']) {
      const Real = window[name];
      if (typeof Real !== 'function') continue;
      window[name] = new Proxy(Real, {
        construct(target, args, newTarget) {
          try { window.__uiA11yUnseen(name); } catch (_) { /* the binding is gone with the page */ }
          return Reflect.construct(target, args, newTarget);
        },
      });
    }
  });
}

const watchSockets = (context, onSocket) => context.on('page', (page) => page.on('websocket', (socket) => onSocket(socket.url())));

// A story may ask its own Storybook server alone (UI-WEB-644, UI-WA-102).
async function watchStory(context, originOf) {
  let asked = [];
  let blind = null;
  context.on('request', (request) => asked.push(request.url()));
  watchSockets(context, (url) => asked.push(url));
  await watchBlind(context, (why) => { blind = why; });
  return {
    reset() { asked = []; blind = null; },
    async verdict() {
      const own = await originOf();
      const outside = asked.find((url) => !local(url) && !url.startsWith(`${own}/`));
      return blind !== null ? blind : outside === undefined ? null : `it asked for ${brief(outside)}`;
    },
  };
}

// UI-WA-100: whether an answer of a data request is a file of the tree that the key of the entry holds: then it is no outside data. An event
// stream is never one: it has no end to compare.
async function ownFile(request, response, { hashes }) {
  if (request.method() !== 'GET' || request.resourceType() === 'eventsource') return false;
  if (response.status() !== 200 || response.fromServiceWorker() || request.redirectedFrom() !== null) return false;
  const body = await raceDeadline(response.body(), Date.now() + ANSWER_MS);
  return body !== EXPIRED && hashes.has(sha(body));
}

// The requests of the context of one screen state, from its first load to its close; `finish` names the first one that stops the keeping.
async function watchScreen(context, { origin, hashes }) {
  const seen = [];
  const byRequest = new Map();
  context.on('request', (request) => {
    const entry = { request, state: 'open' };
    byRequest.set(request, entry);
    seen.push(entry);
  });
  const end = (state) => (request) => { const entry = byRequest.get(request); if (entry !== undefined) entry.state = state; };
  context.on('requestfinished', end('finished'));
  context.on('requestfailed', end('failed'));
  watchSockets(context, (url) => seen.push({ socket: url }));
  await watchBlind(context, (why) => seen.push({ why }));
  const judge = async (entry) => {
    if (entry.why !== undefined) return entry.why;
    if (entry.socket !== undefined) return local(entry.socket) ? null : `it opened a WebSocket to ${brief(entry.socket)}`;
    const { request } = entry;
    const what = `${request.method()} ${brief(request.url())}`;
    if (entry.state !== 'finished') return `the request ${what} ${entry.state === 'failed' ? 'was aborted or failed' : 'was not answered'}`;
    const response = await request.response();
    if (response === null) return `the request ${what} had no answer`;
    if (response.status() >= 400) return `the request ${what} was answered with status ${response.status()}`;
    if (local(request.url())) return null;
    // Of another origin even a script or a style can hold data: a JSONP answer, a configuration a backend writes.
    if (new URL(request.url()).origin !== origin) return `it asked another origin: ${what}`;
    if (PAGE_TYPES.has(request.resourceType())) return null;
    return (await ownFile(request, response, { hashes })) ? null : `it asked for data: ${what}`;
  };
  return {
    async finish() {
      // A service worker may answer, and ask, past what is seen here. Asked first: the answers to its own requests may never come.
      if (context.serviceWorkers().length > 0) return 'it has a service worker';
      const deadline = Date.now() + ANSWER_MS;
      while (seen.some((e) => e.state === 'open') && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
      const judged = Date.now() + JUDGE_MS;
      try {
        for (const entry of seen) {
          const why = await raceDeadline(judge(entry), judged);
          if (why === EXPIRED) return a11y.UNJUDGED;
          if (why !== null) return why;
        }
      } catch (e) {
        return `a request cannot be judged (${firstLine(e)})`;
      }
      return null;
    },
  };
}

// ---------------------------------------------------------------------------
// The kept results of a scan
// ---------------------------------------------------------------------------

// mode 'read' | 'write' | 'count' (the release run: counts and says why, reads and publishes nothing). `root` is the application root and
// `out` the output directory of the job. Never throws: what cannot be told is scanned.
function createKeeper({ root, out, storeDir, mode, env = process.env }) {
  const counts = { scanned: 0, taken: 0 };
  const seenParams = new Map();
  const unkeptScreens = new Map();
  // UI-WA-102: the states of stories that ran into a time limit of the watch, each once.
  const limitedStories = new Map();
  let kept = null;
  let reason = 'a release run reads none';
  let plan = null;
  let project = null;
  let writer = null;
  let paths = null;
  if (mode !== 'count') {
    try {
      plan = JSON.parse(fs.readFileSync(path.join(storeDir, PLAN), 'utf8'));
      if (plan.reason !== null) { reason = plan.reason; plan = null; }
    } catch (e) {
      reason = `the keys of this run were not computed (${firstLine(e)})`;
      plan = null;
    }
    if (plan !== null) {
      paths = checkout(root);
      if (plan.project !== null) project = { map: plan.project.map, palette: new Map(plan.project.palette) };
      const found = fetched(storeDir);
      if (mode === 'read' && found.open) kept = found;
      else reason = found.reason || 'the store is not read';
      // UI-WEB-681: the artifact of this job is its output directory alone.
      try { writer = store.createWriter(out, { limit: shotStore.limitOf(env) }); } catch (e) { log(`no store is published: ${firstLine(e)}`); }
    }
  }
  const screens = plan === null ? {} : plan.screens;
  let origin = null;
  try { origin = new URL(env.UI_WEB_APP_URL).origin; } catch (_) { /* no screens, or the scan refuses the value */ }

  const entryId = { story: (storyId) => `story:${storyId}`, screen: (id) => `screen:${id}` };
  const add = (entry) => {
    if (writer === null) return;
    try { writer.add(entry); } catch (e) { log(`a result is not kept: ${firstLine(e)}`); }
  };
  // null for a stories file the plan gave no key: its story is scanned and not kept.
  const keyFor = (story, emulatesFocus) => {
    const file = paths.story(story.importPath);
    return plan !== null && Object.prototype.hasOwnProperty.call(plan.stories, file) ? derivedKey(plan.stories[file], story.id, emulatesFocus) : null;
  };
  const screenKey = (id) => (Object.prototype.hasOwnProperty.call(screens, id) ? screens[id] : null);

  // What the store keeps of a story, or null.
  const storyEntry = (story, { params, result, state, taken, unkept, emulatesFocus }) => {
    if (plan === null || unkept !== null) return null;
    // A state with no root, a frame left out or a walk cut off is never kept (UI-WA-102).
    if (state !== null && (result === null || (result.framesNotScanned || []).length > 0 || (result.keyboard.cutOff !== null && result.keyboard.cutOff !== undefined))) return null;
    try {
      const data = { ds: params.ds || null, screen: null, state: params.state || null };
      const key = keyFor(story, emulatesFocus);
      if (key === null) return null;
      // A taken story that this run does not check keeps the result the store holds for it.
      const held = result !== null ? result : taken && kept !== null ? resultOf(kept.open.get(entryId.story(story.id), key)) : null;
      return held === null ? { id: entryId.story(story.id), key, kind: 'params', data } : {
        id: entryId.story(story.id), key, kind: 'story', data: { ...data, keyboard: held.keyboard },
        png: Buffer.from(held.rawText !== undefined ? held.rawText : JSON.stringify(held.raw, null, 2)),
      };
    } catch (e) {
      log(`a result is not kept: ${firstLine(e)}`);
      return null;
    }
  };
  // The same of a screen state.
  const screenEntry = (id, result) => {
    const keyed = screenKey(id);
    if (keyed === null || result.failed !== undefined || result.unkept) return null;
    // UI-WA-102: a dialog that was not found, a walk cut off and a frame left out are never kept.
    const k = result.keyboard;
    if (k.dialogMissing || (result.framesNotScanned || []).length > 0 || (k.cutOff !== null && k.cutOff !== undefined)) return null;
    return { id: entryId.screen(id), key: keyed.key, kind: 'screen', data: { keyboard: k }, png: Buffer.from(result.rawText !== undefined ? result.rawText : JSON.stringify(result.raw, null, 2)) };
  };
  // UI-WA-117: writes the result file of an entry and gives what the run record holds of it.
  const stage = (entry) => {
    if (writer === null || entry === null) return null;
    try { return writer.stage(entry); } catch (e) { log(`a result is not kept: ${firstLine(e)}`); return null; }
  };

  return {
    counts,
    // What the engine judges by and lists the stories from, as the plan read them; null where it reads them itself.
    project,
    index: plan === null ? null : plan.index,
    // {params, result}: what a kept story was, and its result when it has one; null when it has to be opened. `focusOf(params)` is what
    // the passports say of the focus of that story.
    story(story, focusOf) {
      if (kept === null) return null;
      try {
        const id = entryId.story(story.id);
        const data = kept.open.data(id);
        if (data === undefined) return null;
        const key = keyFor(story, focusOf(data));
        const held = key === null ? null : kept.open.get(id, key);
        return held === null ? null : { params: { ds: held.data.ds, state: held.data.state }, result: resultOf(held) };
      } catch (_) {
        return null;
      }
    },
    screen(id) {
      const keyed = screenKey(id);
      if (kept === null || keyed === null) return null;
      return resultOf(kept.open.get(entryId.screen(id), keyed.key));
    },
    // `unchecked` is a story that stands for no state of the run: its `ds` and `state` alone are kept.
    storyDone(story, facts) {
      const { params, state, taken, unkept } = facts;
      seenParams.set(story.id, { ds: params.ds || null, screen: null, state: params.state || null });
      if (state !== null) counts[taken ? 'taken' : 'scanned'] += 1;
      if (plan !== null && state !== null && (unkept === a11y.UNWATCHED || unkept === a11y.UNJUDGED)) limitedStories.set(state, unkept);
      const entry = storyEntry(story, facts);
      if (entry !== null) add(entry);
    },
    screenDone(id, { result, taken }) {
      counts[taken ? 'taken' : 'scanned'] += 1;
      if (screenKey(id) !== null && result.failed === undefined && result.unkept) unkeptScreens.set(id, result.unkept);
      const entry = screenEntry(id, result);
      if (entry !== null) add(entry);
    },
    stageStory: (story, facts) => stage(storyEntry(story, facts)),
    stageScreen: (id, { result }) => stage(screenEntry(id, result)),
    // UI-WA-117: what the job script needs to publish the store of a run that was ended.
    head: () => ({ key: KEY_PROFILE.format, publish: writer !== null }),
    // What the driver watches the browser with, when a store is published.
    get keeping() {
      if (writer === null) return null;
      return {
        story: watchStory,
        // `id` is the state as a finding writes it, `<screen>` or `<screen>/<state>`.
        screen: (context, id) => watchScreen(context, { origin, hashes: new Set((screenKey(id) || { hashes: [] }).hashes) }),
      };
    },
    finish(storybookDir) {
      let published = null;
      if (writer !== null) {
        try {
          let stories = null;
          let index = plan.index;
          if (index === null) {
            try { index = readIndex(storybookDir); } catch (_) { index = []; }
          }
          if (index.length > 0 && plan.storyFiles.length > 0) {
            stories = {
              files: plan.storyFiles.map((f) => [f, plan.stories[f]]),
              list: index.map((s) => ({ id: s.id, importPath: s.importPath, params: seenParams.get(s.id) || null })),
            };
          }
          writer.setStories(stories);
          published = writer.finish();
        } catch (e) {
          log(`no store is published: ${firstLine(e)}`);
        }
      }
      const source = kept === null ? `; no store was used: ${reason}` : ` from pipeline ${kept.from.pipeline} of ${kept.from.where}`;
      log(`${counts.scanned} states scanned, ${counts.taken} taken${source}`);
      if (plan !== null && plan.whole !== null) log(`the whole source tree is in story keys: ${plan.whole}`);
      if (plan !== null && plan.screenReason !== null) log(`no screen result is kept: ${plan.screenReason}`);
      const wholeScreens = new Map(Object.entries(screens).filter(([, v]) => v.whole !== null).map(([id, v]) => [id.split('/')[0], v.whole]));
      for (const [id, why] of wholeScreens) log(`screen ${id} has the whole source tree in its key: ${why}`);
      for (const [id, why] of [...unkeptScreens].sort((a, b) => (a[0] < b[0] ? -1 : 1))) log(`screen ${id} is not kept: ${why}`);
      for (const [state, why] of [...limitedStories].sort((a, b) => (a[0] < b[0] ? -1 : 1))) log(`story ${state} is not kept: ${why}`);
      const limited = published === null ? null : shotStore.limitLine(published);
      if (limited !== null) log(limited);
      if (published !== null) log(`published ${published.entries} entries, ${published.bytes} bytes`);
    },
  };
}

// ---------------------------------------------------------------------------
// The store of a run that was ended (UI-WA-117)
// ---------------------------------------------------------------------------

// `id` tells this run's record from another; `out` is the output directory of the job.
function rebuild({ record, id, out }) {
  const read = records.read(record, id, LABEL);
  const head = read === null ? undefined : read.lines.find((l) => l.store);
  if (head === undefined || head.store.key !== KEY_PROFILE.format || head.store.publish !== true) return;
  // UI-LAY-17: nothing of a state after the fifth one of the serial order that did not open.
  const stop = createStop();
  for (const l of read.lines) if (l.failed === true) stop.add(l.d);
  const entries = read.lines.filter((l) => Array.isArray(l.kept) && l.d <= stop.last()).flatMap((l) => l.kept);
  const published = store.rebuild(out, entries, { limit: shotStore.limitOf(process.env) });
  if (published === null) return;
  const limited = shotStore.limitLine(published);
  if (limited !== null) log(limited);
  log(`published ${published.entries} entries, ${published.bytes} bytes`);
}

// ---------------------------------------------------------------------------
// The commands of the job script
// ---------------------------------------------------------------------------

async function fetchCommand(o) {
  const mode = store.modeOf(process.env);
  // UI-WEB-682: refused before the install, though the store is written after the scan.
  shotStore.limitOf(process.env);
  let found;
  if (o.mode === 'full') found = { reason: 'a release run reads none' };
  else if (o.mode === 'push') found = { reason: 'a push to the default branch scans everything' };
  else if (mode === 'off') found = { reason: 'UI_WEB_A11Y_STORE is off' };
  else found = await store.findStore({ env: process.env, scratch: o.dir });
  fs.writeFileSync(path.join(o.dir, FOUND), JSON.stringify(found));
}

const idLines = (file) => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l !== '');

// Whether a state of the screen has no usable result under the keys of this run.
const missesScreen = (found, computed, screen) => statesOf(screen).some((state) => {
  const id = idOfState(screen, state);
  return !Object.prototype.hasOwnProperty.call(computed.screens, id) || resultOf(found.open.get(`screen:${id}`, computed.screens[id].key)) === null;
});

// Whether a story of the run has to be opened: one with no usable entry, or with none that holds the result this run needs.
function storiesMiss(found, computed, root, ids, index) {
  const project = { map: computed.project.map, palette: new Map(computed.project.palette) };
  const paths = checkout(root);
  const run = { map: project.map, palette: project.palette, wanted: new Set(ids) };
  return a11y.storiesOf(ids, project.map, () => index).some(({ story, component }) => {
    const id = `story:${story.id}`;
    const data = found.open.data(id);
    const file = paths.story(story.importPath);
    if (data === undefined || !Object.prototype.hasOwnProperty.call(computed.stories, file)) return true;
    const held = found.open.get(id, derivedKey(computed.stories[file], story.id, a11y.emulatesFocusOf(PROFILE, project.palette, data)));
    if (held === null) return true;
    const judged = a11y.judgeStory(PROFILE, run, story, component, held.data);
    return judged !== null && judged.lines === undefined && resultOf(held) === null;
  });
}

// What a run decides by, read from the checkout before anything of the run writes into it.
function compute(root, found, ids, chosen) {
  const computed = { closed: false, reason: null, whole: null, screens: {}, screenReason: null, stories: {}, storyFiles: [], project: null, index: null };
  const keyer = keyerOf(root, process.env);
  if (keyer.unusable !== null) return { ...computed, reason: keyer.unusable };
  if (chosen.length > 0) {
    const keys = screenKeys(root, keyer, chosen, process.env);
    computed.screens = keys.screens;
    computed.screenReason = keys.reason === undefined ? null : keys.reason;
  }
  if (ids.length > 0) {
    const { map, palette } = screensCore.loadProject(root);
    computed.project = { map, palette: [...palette] };
    const own = keyer.stories();
    computed.storyFiles = own.files;
    computed.closed = own.closed;
    // The files of the kept list too: a Storybook may take a story from a file whose name does not say so.
    const paths = checkout(root);
    const listed = found.open && found.open.stories ? found.open.stories.list.map((s) => paths.story(s.importPath)) : [];
    for (const file of new Set([...computed.storyFiles, ...listed.filter((f) => keyer.files.includes(f))])) computed.stories[file] = fileKey(keyer, file);
    computed.whole = keyer.firstWhole();
  }
  return computed;
}

// What the run still has to do: {build, app, scan}. Any doubt is a yes.
function plan(o) {
  const root = uiRoot.appRootOf(o.root);
  const ids = idLines(uiRoot.argPath(root, o.elements)).filter((l) => !l.startsWith('ui-web-screenshots: skipped'));
  const listed = loadConfig(root).screens;
  const wanted = o['screen-ids'] === null ? null : new Set(idLines(uiRoot.argPath(root, o['screen-ids'])));
  const chosen = wanted === null ? listed : listed.filter((s) => wanted.has(s.id));
  const unknown = { build: !o.built && ids.length > 0, app: chosen.length > 0, scan: ids.length > 0 || chosen.length > 0 };
  const file = path.join(o.dir, PLAN);
  try {
    const found = fetched(o.dir);
    if (o.built) {
      // Nothing is computed anew: the build has written by now.
      const computed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!found.open || computed.reason !== null) return unknown;
      const stories = ids.length > 0 && storiesMiss(found, computed, root, ids, screensCore.readStoryIndex(uiRoot.dirPath(root, o.storybook, root)));
      const app = chosen.some((screen) => missesScreen(found, computed, screen));
      return { build: false, app, scan: app || stories };
    }
    const computed = compute(root, found, ids, chosen);
    let todo = unknown;
    if (found.open && computed.reason === null) {
      const app = chosen.some((screen) => missesScreen(found, computed, screen));
      let stories = false;
      let build = false;
      if (ids.length > 0) {
        const list = found.open.stories;
        const keys = { stories: () => ({ files: computed.storyFiles, closed: computed.closed }), story: (f) => ({ key: computed.stories[f] }) };
        build = listDoubt(list, keys) !== null;
        if (!build) {
          const index = list.list.map((s) => ({ id: s.id, importPath: s.importPath })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
          build = storiesMiss(found, computed, root, ids, index);
          if (!build) computed.index = index;
        }
        stories = build;
      }
      todo = { build, app, scan: app || stories };
    }
    fs.writeFileSync(file, JSON.stringify(computed));
    return todo;
  } catch (e) {
    log(`what is kept cannot be told: ${firstLine(e)}`);
    return unknown;
  }
}

async function main(argv) {
  const command = argv[0];
  const o = { mode: null, dir: null, elements: null, 'screen-ids': null, storybook: 'storybook-static', root: process.cwd(), built: false, record: null, id: null, out: null };
  for (let i = 1; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '');
    if (name === 'built') o.built = true;
    else if (name in o && i + 1 < argv.length) o[name] = argv[++i];
    else { o.dir = null; o.record = null; break; }
  }
  if (command === 'rebuild' && o.record !== null && o.id !== null && o.out !== null) {
    rebuild(o);
    return 0;
  }
  if (command === 'fetch' && o.dir !== null && ['mr', 'push', 'full'].includes(o.mode)) {
    await fetchCommand(o);
    return 0;
  }
  if (command === 'plan' && o.dir !== null && o.elements !== null) {
    const todo = plan(o);
    process.stdout.write(['build', 'app', 'scan'].map((k) => `${k}=${todo[k] ? 'yes' : 'no'}\n`).join(''));
    return 0;
  }
  process.stderr.write('usage: ui-web-a11y-cache.cjs fetch --mode mr|push|full --dir <dir> | plan --dir <dir> --elements <file> [--screen-ids <file>] [--storybook <dir>] [--built] [--root <dir>] | rebuild --record <file> --id <id> --out <dir>\n');
  return 2;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    process.stderr.write(`${LABEL}: ${firstLine(e)}\n`);
    process.exitCode = e instanceof shotStore.StoreUsageError ? 2 : 1;
  });
}

module.exports = { createKeeper, plan, store, keyerOf, storyKey, screenKeys, watchScreen, watchStory, validEntry };
