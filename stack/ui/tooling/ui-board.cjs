#!/usr/bin/env node
// ui-board.cjs — the board generator of the shared `stack/ui` layer (the UI-BRD facts).
//
// Owns: one static board of the UI entities, built from the entity folders and their passports: `index.html`, one page
// per entity with the tree on its left (sticky, keeps its scroll offset) and on its right the entity with a switcher of its
// states and, for a screen or a layout, a width switch (UI-BRD-7, UI-BRD-32, UI-BRD-33), the copied design files the
// samples read, and the composed pages that put a screen into its layout. Also the command `stories`, which writes the
// Storybook story file that renders a React Native screen inside its layout.
//
// Deliberately NOT here: a renderer. A web state is a frame onto its story in the Storybook the consumer built, found by
// one call to the Storybook preview in the headless browser of the web layer (ui-web-renderer.cjs, UI-BRD-24), and, with no story, a frame
// onto the copied HTML sample under the line "mockup, no component yet"; the sample stays a second view of a state with a
// story. A React Native state is a frame onto its story (the lookup of ui-rn-renderer.cjs). Nothing is drawn into an image
// and no sample is rewritten, except that the composed page of a web screen replaces the content of the slot element of
// its layout sample by a frame. Also not here: any verdict. A broken entity gets a page that names the problem and the
// build still exits 0; whether it fails a pipeline is the structure check's (ui-structure.cjs).
//
// Also here: the marks `new` / `changed` and the page `delta.html` (UI-BRD-38 to UI-BRD-43), computed from git by
// ui-board-delta.cjs, and the build time every page shows (UI-BRD-45). With --changes the page `changes.html`, which is also the `index.html`
// (UI-BRD-90 to UI-BRD-98): the selection is ui-board-changes.cjs's, the page is drawn here, and its "before" frames are frames onto the
// Storybook of --before-storybook, copied below `storybook-before/`, which the board only frames and never opens.
//
// Node core only; no network but the one fetch of a shallow clone (UI-BRD-44), and a browser only to find the stories of web states: it
// starts when --storybook is given and the root has a web state (UI-BRD-34) and reads the stories with that one call, or, where it is
// unavailable or fails, opens them with up to UI_RENDER_WORKERS pages (default 4, 1 = serial; UI-BRD-60, UI-LAY-8); the board is the same for every count (UI-BRD-61). Every page carries the one page script of the board
// (PAGE_SCRIPT), the same text on every page: the scroll offset of the tree, the selected state and the selected width live there and
// never in the HTML. A page of a platform with the key boardWidths (UI-BRD-77) carries a second, small script for its width switch (WIDTH_SCRIPT).
// Run from the repository root or the application root:
//   node ui-board.cjs build   [--root <dir>] [--out <dir>] [--storybook <dir>] [--build-time YYYY-MM-DDTHH:MM:SSZ] [--story-cache <file>]
//                             [--changes <ref> [--before-storybook <dir> [--before-commit <sha>] | --before-missing <reason>]]
//   node ui-board.cjs stories [--root <dir>]
// --story-cache (UI-BRD-51 to UI-BRD-54): the file that keeps the entity state of every story with the commit it was looked up at. A build
// that finds it usable starts no browser when no story needs a lookup (UI-BRD-52); otherwise the one call reads every story, and only if it fails does it open just the stories whose story file changed since that commit (and the new ones); it writes the
// same output as a build that opens them all; any doubt about the file or about what every story depends on is a full lookup.
// build output: the problem lines `ui-board: <passport path>: [<code>] <reason>` (UI-ENT-4 order), the lines
// `ui-board: <layout path>: [slot-marker] ...`, then the last line `ui-board: wrote <n> entities`; with no composition adapter one
// line on stderr says the composition lists are empty (UI-SCK-42).
// stories output: `ui-board: wrote <n> stories`.
// Exit: 0 written; 2 usage error (an unknown command or option, a --root that is not a directory, an --out the build
// refuses, a React Native state with no story in --storybook, a UI_RENDER_WORKERS that is no whole number from 1 to 8 (UI-LAY-11), a browser that cannot start, a story that does not render, a
// directory of the old layout, a broken or doubled composition adapter (UI-SCK-37, UI-SCK-38), a failure of git in a git work tree or while the story-map cache is read, a --build-time of another form,
// a --story-cache inside --out or --storybook, a --changes ref that ui-affected.cjs cannot read, a --before-storybook that is no directory or
// holds no readable index.json, --before-storybook with --before-missing, --before-commit with --before-missing): one message on stderr,
// nothing written. There is no exit 1.

'use strict';

const fs = require('fs');
const path = require('path');
const entities = require('./ui-entities.cjs');
const composition = require('./ui-composition.cjs');
const { isInside } = require('./ui-files.cjs');
const uiRoot = require('./ui-root.cjs');
const { SWITCH_KEY, switchError } = require('./ui-source-maps.cjs');
// Loads no Playwright by itself: the browser starts only in launch(), which the board reaches through the web renderer.
const { BrowserError } = require('./ui-browser.cjs');
const { readWorkerCount, runPool } = require('./ui-workers.cjs');
const deltaMod = require('./ui-board-delta.cjs');
const storyCache = require('./ui-board-story-cache.cjs');
const changesMod = require('./ui-board-changes.cjs');

const { UsageError, cmp } = entities;

const MARKER = '.ui-board';
const MARKER_TEXT = 'ui-board: written by ui-board.cjs; the next build empties this directory\n';
const DEFAULT_OUT = 'ui-board';
const SAMPLES_DIR = '.ui-board-samples';
const SAMPLES_FILE = 'composed.stories.tsx';
// The plain stories of the samples of screens and layouts, which the samples of the screenshot jobs do not hold.
const PLAIN_FILE = 'samples.stories.tsx';
// The height a frame has until its page reports its content height (UI-BRD-35).
const FRAME_HEIGHT = 360;
// The browser window the stories are opened in to read their parameters. The board reads nothing else from the page, never a size.
const LOOKUP_VIEWPORT = { width: 1280, height: 720 };
// The reporter (UI-BRD-35): the one script that a web state page, a composed page and the Storybook preview templates share. Read as text
// from the file the templates import, so there is a single source; added as one script element at the end of a page.
const REPORTER_FILE = 'ui-board-reporter.js';
function reporterElement() {
  const text = fs.readFileSync(path.join(__dirname, REPORTER_FILE), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  return `<script data-ui-board-reporter>\n${text}\n</script>\n`;
}
// UI-BRD-41 and UI-BRD-43: the two lines that stand where the tag, or the marks, would be named.
const NO_TAG_LINE = 'No previous release tag was found: every entity is new.';
// The text of the link to the delta page when there is no tag: a text of its own, never the line put into the place of a tag name.
const NO_TAG_LINK = 'Changes (no previous release tag: every entity is new)';
const NO_MARKS_LINE = 'No change marks: --root is not in a git work tree.';
// UI-BRD-45: UTC, whole seconds. A value that has the form but is no real instant (month 13, second 61) is refused as well.
const BUILD_TIME_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/;
function parseBuildTime(value) {
  const ok = BUILD_TIME_RE.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === `${value.slice(0, -1)}.000Z`;
  if (!ok) throw new UsageError(`--build-time ${JSON.stringify(value)} is not a UTC time of the form YYYY-MM-DDTHH:MM:SSZ`);
  return value;
}
// The clock is read once per build, so that all pages of a build show one time.
const clockTime = () => new Date().toISOString().replace(/\.[0-9]{3}Z$/, 'Z');
// The viewport width of each platform when its layer config has none (UI-BRD-33): the defaults of the layers' own readers.
const VIEWPORTS = [
  { platform: 'web', label: 'web', file: '.claude/ui-web.json', width: 1280 },
  { platform: 'rn', label: 'react-native', file: '.claude/ui-react-native.json', width: 390 },
];

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const encSeg = (p) => p.split('/').map(encodeURIComponent).join('/');
// A link from one file of the board to another; both are paths below the output directory.
const relUrl = (fromFile, toFile) => encSeg(path.posix.relative(path.posix.dirname(fromFile), toFile));
const byName = (a, b) => cmp(a.name, b.name) || cmp(a.path, b.path);

// UI-PAL-38: what the place of a state with no visual shows.
const NO_VISUAL = '<p class="note">no visual</p>';

// The platform of a state follows from its sample file alone (UI-BRD-9).
function kindOf(sample) {
  if (sample.endsWith('.html')) return 'web';
  if (sample.endsWith('.sample.tsx')) return 'rn';
  return 'other';
}

// ---------------------------------------------------------------------------
// Web slot marker (UI-BRD-14): a tiny tag scanner, enough to find the start and the end tag of one element
// ---------------------------------------------------------------------------

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// The content of these is text, so a tag-like string inside is no tag.
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const OPEN_RE = /<([A-Za-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/y;
const CLOSE_RE = /<\/([A-Za-z][^\s/>]*)[^>]*>/y;
const SLOT_ATTR_RE = /(?:^|\s)data-ui-slot\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

function scanTags(html) {
  const tokens = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    OPEN_RE.lastIndex = lt;
    let m = OPEN_RE.exec(html);
    if (m !== null) {
      const name = m[1].toLowerCase();
      const tok = { type: 'open', name, start: lt, end: lt + m[0].length, attrs: m[2], selfClosing: m[2].endsWith('/') };
      tokens.push(tok);
      i = tok.end;
      if (RAW_TEXT.has(name) && !tok.selfClosing) {
        const re = new RegExp(`</${name}\\b`, 'ig');
        re.lastIndex = i;
        const close = re.exec(html);
        i = close === null ? html.length : close.index;
      }
      continue;
    }
    CLOSE_RE.lastIndex = lt;
    m = CLOSE_RE.exec(html);
    if (m !== null) {
      tokens.push({ type: 'close', name: m[1].toLowerCase(), start: lt, end: lt + m[0].length });
      i = lt + m[0].length;
      continue;
    }
    i = lt + 1;
  }
  return tokens;
}

// The elements of the sample that carry data-ui-slot="<one of names>" and have a start and an end tag.
// Returns {count, content: {start, end} | null, head: position after the <head> start tag | null}.
function findSlot(html, names) {
  const tokens = scanTags(html);
  const found = [];
  tokens.forEach((tok, idx) => {
    if (tok.type !== 'open' || tok.selfClosing || VOID.has(tok.name)) return;
    const m = SLOT_ATTR_RE.exec(tok.attrs);
    if (m === null) return;
    const value = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
    if (!names.includes(value)) return;
    let depth = 1;
    for (let j = idx + 1; j < tokens.length; j++) {
      const t = tokens[j];
      if (t.name !== tok.name) continue;
      if (t.type === 'open') {
        if (!t.selfClosing && !VOID.has(t.name)) depth++;
      } else if (--depth === 0) {
        found.push({ start: tok.end, end: t.start });
        return;
      }
    }
  });
  const head = tokens.find((t) => t.type === 'open' && t.name === 'head');
  const htmlTag = tokens.find((t) => t.type === 'open' && t.name === 'html');
  return {
    count: found.length,
    content: found.length === 1 ? found[0] : null,
    head: head ? { pos: head.end, wrap: false } : htmlTag ? { pos: htmlTag.end, wrap: true } : { pos: 0, wrap: true },
  };
}

// ---------------------------------------------------------------------------
// The model: entities, the tree, what is built from what
// ---------------------------------------------------------------------------

function layoutNameOf(e) {
  if (typeof e.layout === 'string') return e.layout;
  if (e.data !== null && typeof e.data === 'object' && typeof e.data.layout === 'string') return e.data.layout;
  return null;
}

function codesOf(model, e) {
  return [...new Set(model.problems.filter((p) => p.path === e.passport).map((p) => p.code))].sort(cmp);
}

function buildModel(root) {
  // The discovery skips a board written inside the root (UI-ENT-7), so nothing is filtered here.
  const { entities: list, problems } = composition.compose(root);
  const entries = list.map((x) => x.entity);
  const compositionOf = new Map(list.map((x) => [x.entity.path, x.composition]));
  const layouts = new Map();
  for (const e of entries) if (e.level === 'layout') layouts.set(e.name, e);

  // "Used in": the inverse of the uses of every template, and the screens of a layout (UI-BRD-8).
  const usedIn = new Map(entries.map((e) => [e.path, []]));
  for (const e of entries) {
    for (const u of compositionOf.get(e.path).uses) {
      if (usedIn.has(u.path)) usedIn.get(u.path).push({ path: e.path, level: e.level, note: null });
    }
    if (e.level === 'screen') {
      const layout = layouts.get(layoutNameOf(e));
      if (layout !== undefined) {
        usedIn.get(layout.path).push({ path: e.path, level: 'screen', note: 'screen of the layout' });
        usedIn.get(e.path).push({ path: layout.path, level: 'layout', note: 'layout of the screen' });
      }
    }
  }
  for (const v of usedIn.values()) v.sort((a, b) => cmp(a.path, b.path) || cmp(a.note || '', b.note || ''));

  return { entries, problems, compositionOf, layouts, usedIn, byPath: new Map(entries.map((e) => [e.path, e])) };
}

// The three branches of the tree (UI-BRD-6) as nested {label, mark, entity?, children?} nodes.
function buildTree(model) {
  const nodes = (m) => [...m.entries()].sort((a, b) => cmp(a[0], b[0])).map(([label, v]) => v(label));
  const leaf = (e) => ({ label: e.name, entity: e, codes: codesOf(model, e) });
  const groups = (level, groupOf) => {
    const m = new Map();
    for (const e of model.entries.filter((x) => x.level === level)) {
      const g = groupOf(e);
      if (!m.has(g)) m.set(g, []);
      m.get(g).push(e);
    }
    return nodes(new Map([...m].map(([g, es]) => [g, (label) => ({ label, children: es.sort(byName).map(leaf) })])));
  };
  const featureOf = (e) => {
    if (e.group !== null && e.group !== undefined) return e.group;
    const s = e.path.split('/');
    return s[0] === 'src' && s[1] === 'features' && s.length > 2 ? s[2] : '(no group)';
  };
  const screens = new Map();
  const ensure = (name) => {
    if (!screens.has(name)) screens.set(name, { layout: null, screens: [] });
    return screens.get(name);
  };
  for (const e of model.entries) {
    if (e.level === 'layout') ensure(e.name).layout = e;
    else if (e.level === 'screen') ensure(layoutNameOf(e) === null ? '(unknown layout)' : layoutNameOf(e)).screens.push(e);
  }
  const layoutNodes = nodes(new Map([...screens].map(([name, v]) => [name, (label) => ({
    label,
    mark: v.layout === null ? 'missing layout' : null,
    children: [...(v.layout === null ? [] : [leaf(v.layout)]), ...v.screens.sort(byName).map(leaf)],
  })])));
  const tree = [
    { label: 'base', children: groups('base', (e) => (e.group === null || e.group === undefined ? '(no group)' : e.group)) },
    { label: 'blocks', children: groups('block', featureOf) },
    { label: 'screens', children: layoutNodes },
  ];
  // An entry whose passport gives no level at all has no branch of the three; it stays reachable.
  const unplaced = model.entries.filter((e) => !['base', 'block', 'screen', 'layout'].includes(e.level)).sort(byName);
  if (unplaced.length > 0) tree.push({ label: 'unplaced', children: unplaced.map(leaf) });
  return tree;
}

// ---------------------------------------------------------------------------
// The design files the samples read (UI-BRD-5)
// ---------------------------------------------------------------------------

function listDesignFiles(root, entries, outAbs) {
  const files = new Map();
  const visit = (rel) => {
    const abs = path.join(root, ...rel.split('/'));
    if (abs === outAbs) return;
    let list;
    try { list = fs.readdirSync(abs, { withFileTypes: true }); } catch (_) { return; }
    for (const d of list.sort((a, b) => cmp(a.name, b.name))) {
      const child = `${rel}/${d.name}`;
      if (d.isDirectory()) {
        if (d.name !== 'baselines') visit(child);
      } else if (d.isFile()) {
        files.set(child, path.join(abs, d.name));
      }
    }
  };
  for (const e of entries) visit(`${e.path}/design`);
  visit('design');
  return files;
}

function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const d of fs.readdirSync(src, { withFileTypes: true }).sort((a, b) => cmp(a.name, b.name))) {
    if (d.isDirectory()) copyTree(path.join(src, d.name), path.join(dest, d.name));
    else if (d.isFile()) fs.writeFileSync(path.join(dest, d.name), fs.readFileSync(path.join(src, d.name)));
  }
}

// ---------------------------------------------------------------------------
// React Native: the story of a sample in the consumer's Storybook (UI-BRD-12)
// ---------------------------------------------------------------------------

function rnRenderer() {
  const file = path.join(__dirname, '..', '..', 'ui-react-native', 'tooling', 'ui-rn-renderer.cjs');
  if (!fs.existsSync(file)) throw new UsageError('a React Native sample needs the layer stack/ui-react-native, which is not vendored next to stack/ui');
  return require(file);
}

function storybookIndex(storybookDir) {
  let index;
  try { index = JSON.parse(fs.readFileSync(path.join(storybookDir, 'index.json'), 'utf8')); } catch (e) {
    throw new UsageError(`--storybook ${storybookDir} has no readable index.json: ${e.message}`);
  }
  return index && typeof index.entries === 'object' && index.entries !== null ? Object.values(index.entries) : [];
}

// The ids of the story entries of the build, in byte order (the first story wins, UI-BRD-24).
function storyIds(entriesOfIndex) {
  return entriesOfIndex.filter((e) => e && e.type === 'story' && typeof e.id === 'string').map((e) => e.id).sort(cmp);
}

// ---------------------------------------------------------------------------
// Web: the story of a state, found by the one preview call, else by opening the stories in the headless browser (UI-BRD-24, UI-BRD-34)
// ---------------------------------------------------------------------------

function webRenderer() {
  const file = path.join(__dirname, '..', '..', 'ui-web', 'tooling', 'ui-web-renderer.cjs');
  if (!fs.existsSync(file)) throw new UsageError('a web state with --storybook needs the layer stack/ui-web, which is not vendored next to stack/ui');
  return require(file);
}

// The two readers of a combination (UI-BRD-86): the set that the `state` of a story holds and its canonical token, both of the engine of
// the screenshot job (UI-WEB-267, UI-WEB-268, UI-WEB-272), and the composer of its sample (UI-BRD-88, UI-WEB-274). Both are loaded at the
// first combination story only, so a build with none reads neither.
const combinationReaders = () => require('./ui-screenshots-core.cjs');
function combinationComposer() {
  const file = path.join(__dirname, '..', '..', 'ui-web', 'tooling', 'ui-web-combination.cjs');
  if (!fs.existsSync(file)) throw new UsageError('a combination story needs the layer stack/ui-web, which is not vendored next to stack/ui');
  return require(file);
}

// The key of a state story: an element story (`ds`) is told from a screen or layout story (`screen`) by its kind. A story with
// both is an element story, as the screenshot job reads it; its `screen` is ignored.
const storyKey = (kind, owner, state) => JSON.stringify([kind, owner, state]);

// The entity state a story names, from its three parameters (UI-BRD-24): [kind, owner, state], or null for a story that names none.
function entityOfParams(p) {
  if (!p || typeof p.state !== 'string' || p.state === '') return null;
  if (typeof p.ds === 'string' && p.ds !== '') return ['element', p.ds, p.state];
  if (typeof p.screen === 'string' && p.screen !== '') return ['screen', p.screen, p.state];
  return null;
}

// The map key -> id of the first story of each key, from the entity state of every story: the ids in byte order, the first one wins
// (UI-BRD-24). The same states give the same map whether each was looked up now or kept in the cache (UI-BRD-52), and whatever order the
// pages of the pool finished in (UI-BRD-61).
function mapOfStates(states) {
  const found = new Map();
  for (const id of [...states.keys()].sort(cmp)) {
    const e = states.get(id);
    if (e === null) continue;
    // An element story whose `state` is a set of one distinct name (`pressed,pressed`) is the story of that state, as the screenshot job reads
    // it (UI-WEB-267, UI-BRD-24); the set reading is the engine's, loaded only when a `state` holds a comma. A screen story reads one name.
    let state = e[2];
    if (e[0] === 'element' && state.includes(',')) {
      const names = combinationReaders().stateNames(state);
      if (names !== null && names.length === 1) state = names[0];
    }
    const key = storyKey(e[0], e[1], state);
    if (!found.has(key)) found.set(key, id);
  }
  return found;
}

// The entity state of every story of the build that the renderer's one call gives (UI-WEB-292), or the reason the call cannot be used
// (UI-WEB-293): the renderer has no such call, the call fails, or it gives nothing usable for a story, which is a story it would miss. The
// call is the renderer's own `allStoryParams`, the one the screenshot jobs make; the check of what it gave is theirs too.
async function oneCallStates(renderer, ids) {
  if (typeof renderer.allStoryParams !== 'function') return { reason: 'the renderer has no one-call read of the story parameters' };
  let all;
  try {
    all = await renderer.allStoryParams(ids);
  } catch (e) {
    return { reason: String(e && e.message !== undefined ? e.message : e).split('\n')[0] };
  }
  const hole = ids.find((id) => !combinationReaders().validParams(all && all[id]));
  if (hole !== undefined) return { reason: `the call gave no usable parameters for the story ${hole}` };
  return { states: new Map(ids.map((id) => [id, entityOfParams(all[id])])) };
}

// The entity states of the stories of the build the board has to look up (UI-BRD-24). With `all` (every story id of the build) the one call
// of UI-WEB-292 reads every story and opens none, and the result holds every story of `all`, whatever `ids` is. Where the call is unavailable
// or fails, one line on standard error says why, and the stories `ids` are opened with up to `workers` pages of one browser (UI-BRD-60,
// UI-LAY-8): a story is placed by its position in `ids`, so the result does not depend on the order the pages finished in (UI-BRD-61). A
// browser that cannot start and a story that does not render are UsageErrors naming the story (exit 2), the first in the order of `ids`
// when several fail (UI-BRD-62, UI-LAY-10). Nothing is read from the page but the three parameters, so the same build gives the same states.
async function lookupWebStories(storybookAbs, ids, workers, all) {
  let renderer;
  try {
    renderer = await webRenderer().create({ viewport: LOOKUP_VIEWPORT, storybookDir: storybookAbs, workers });
  } catch (e) {
    if (e instanceof BrowserError) throw new UsageError(e.message);
    throw e;
  }
  try {
    const one = await oneCallStates(renderer, all);
    if (one.states !== undefined) return one.states;
    process.stderr.write(`ui-board: slow story lookup, every story is opened: ${one.reason}\n`);
    const found = new Map();
    const params = await runPool(ids.length, workers, async (i) => {
      try {
        return await renderer.storyParams(ids[i]);
      } catch (e) {
        if (e instanceof BrowserError) throw new UsageError(e.message);
        throw new UsageError(`the story ${ids[i]} cannot be read: ${String(e && e.message).split('\n')[0]}`);
      }
    });
    ids.forEach((id, i) => found.set(id, entityOfParams(params[i])));
    return found;
  } finally {
    // A failed close must not hide the error that ended the lookup.
    await renderer.close().catch(() => {});
  }
}

// The map of the stories of the web states (UI-BRD-24). Without a cache every story is opened. With one (UI-BRD-51..53) that can be
// trusted only the stories with a changed file in their own import closure (UI-BRD-52, UI-BRD-64), and those the cache does not hold, are opened; the rest
// keep their cached state, and a cached story the build no longer has is dropped. The cache is written afterwards with the states of
// every story, so a build that fell back to a full lookup renews it whole. The map is the same either way (UI-BRD-54).
async function findWebStories(root, storybookAbs, indexEntries, cacheFile, workers) {
  const stories = indexEntries.filter((e) => e && e.type === 'story' && typeof e.id === 'string');
  const ids = storyIds(indexEntries);
  if (cacheFile === null) return mapOfStates(await lookupWebStories(storybookAbs, ids, workers, ids));
  const head = storyCache.headCommit(root);
  const fileOf = new Map(stories.map((e) => [e.id, typeof e.importPath === 'string' ? storyCache.importFile(e.importPath) : null]));
  const prior = storyCache.load(cacheFile, root, head, [...fileOf.values()].filter((p) => p !== null));
  let states;
  if (prior.reason !== undefined) {
    // One line, on stderr (stdout ends with the line of UI-BRD-3): an operator reads why a build that was meant to be quick looked up every story.
    process.stderr.write(`ui-board: story cache not used, every story is looked up: ${prior.reason}\n`);
    states = await lookupWebStories(storybookAbs, ids, workers, ids);
  } else {
    // The file of a story is where the build's own index puts it; an entry with no importPath cannot be told unchanged, so it is opened.
    const again = ids.filter((id) => !prior.states.has(id) || fileOf.get(id) === null || prior.again(fileOf.get(id)));
    const looked = again.length === 0 ? new Map() : await lookupWebStories(storybookAbs, again, workers, ids);
    states = new Map(ids.map((id) => [id, looked.has(id) ? looked.get(id) : prior.states.get(id)]));
  }
  storyCache.save(cacheFile, head, states);
  return mapOfStates(states);
}

// The story id of the story named `name` in the generated file `file` of .ui-board-samples, or null.
function boardStoryId(entriesOfIndex, name, file) {
  const hit = entriesOfIndex.find((e) => e && e.type === 'story' && e.name === name && typeof e.importPath === 'string'
    && e.importPath.replace(/^\.\//, '') === `${SAMPLES_DIR}/${file}`);
  return hit ? hit.id : null;
}

// ---------------------------------------------------------------------------
// The widths of the width switch (UI-BRD-33): the `viewport` key of each layer's config, the layer's default when absent
// ---------------------------------------------------------------------------

// Only the width of the key is used. An unreadable file or a key of the wrong shape is a usage error, as in the layers' own
// readers: a board drawn at a width nobody configured would be a silent wrong answer.
function readWidths(root) {
  const widths = {};
  for (const v of VIEWPORTS) {
    widths[v.platform] = v.width;
    const file = uiRoot.configFile(root, v.file);
    if (!fs.existsSync(file)) continue;
    let raw;
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new UsageError(`${v.file} is unreadable: ${e.message}`); }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new UsageError(`${v.file} must be a JSON object`);
    const switchComplaint = raw[SWITCH_KEY] === undefined ? null : switchError(v.file, raw[SWITCH_KEY]);
    if (switchComplaint !== null) throw new UsageError(switchComplaint);
    if (raw.viewport === undefined) continue;
    const m = typeof raw.viewport === 'string' ? /^([1-9][0-9]*)x([1-9][0-9]*)$/.exec(raw.viewport) : null;
    if (m === null) throw new UsageError(`${v.file}: key "viewport" must be "<width>x<height>" in whole pixels, got ${JSON.stringify(raw.viewport)}`);
    widths[v.platform] = Number(m[1]);
  }
  return widths;
}

// The optional `boardWidths` key of each layer's config (UI-BRD-77): the widths of the width switch of that platform, in the order
// of the list, or null when the key is absent. A list of another shape is a usage error naming the file and the key, as `viewport` is.
// The file itself was already read by readWidths, so only the key is checked here.
function readBoardWidths(root) {
  const lists = {};
  for (const v of VIEWPORTS) {
    lists[v.platform] = null;
    const file = uiRoot.configFile(root, v.file);
    if (!fs.existsSync(file)) continue;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw.boardWidths === undefined) continue;
    const list = raw.boardWidths;
    const ok = Array.isArray(list) && list.length > 0 && list.every((w) => Number.isInteger(w) && w > 0) && new Set(list).size === list.length;
    if (!ok) throw new UsageError(`${v.file}: key "boardWidths" must be a non-empty list of distinct positive integers, got ${JSON.stringify(list)}`);
    lists[v.platform] = list;
  }
  return lists;
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

const CSS = [
  'body{margin:0;display:flex;font-family:sans-serif;font-size:14px}',
  '[hidden]{display:none!important}',
  // The tree is a column of its own that stays in view while the entity scrolls and scrolls by itself (UI-BRD-6).
  'nav{flex:0 0 18em;padding:1em;border-right:1px solid #ccc;overflow:auto;height:100vh;box-sizing:border-box;position:sticky;top:0;align-self:flex-start}',
  'nav ul{list-style:none;margin:0;padding-left:1em}',
  'nav>ul{padding-left:0}',
  'nav .group{font-weight:bold}',
  'nav .mark{color:#a00;font-size:90%}',
  'nav [aria-current]{background:#eef}',
  'main{flex:1;padding:1em;min-width:0}',
  'dl{display:grid;grid-template-columns:max-content 1fr;gap:.25em 1em}',
  'dd{margin:0}',
  // No border: the frame has exactly the width the switch chose (UI-BRD-33), so its outline is a shadow.
  `iframe{display:block;width:100%;height:${FRAME_HEIGHT}px;border:0;box-shadow:0 0 0 1px #ccc}`,
  '.switcher{display:flex;flex-wrap:wrap;gap:.5em;margin:0 0 .75em}',
  '.switcher button{font:inherit;padding:.25em .75em;border:1px solid #888;background:#fff;cursor:pointer}',
  '.switcher button[aria-pressed="true"]{background:#223;color:#fff}',
  '.switcher .label{align-self:center;font-weight:bold}',
  '[data-state-panel]{overflow-x:auto}',
  '.pair{display:flex;gap:1em}',
  '.pair>div{flex:0 0 auto}',
  '.note{color:#a00}',
  '.delta{color:#060;font-weight:bold}',
  'nav .delta{font-size:90%}',
  '.built{color:#666;font-size:90%}',
].join('\n');

// `marks` maps an entity path to `new` or `changed` (UI-BRD-42); the mark text follows the problem codes of the line.
function renderTree(nodes, fromFile, currentPath, marks) {
  const items = nodes.map((n) => {
    if (n.entity !== undefined) {
      const current = n.entity.path === currentPath ? ' aria-current="page"' : '';
      const mark = n.codes.length > 0 ? ` <span class="mark">[${esc(n.codes.join(', '))}]</span>` : '';
      const change = marks.has(n.entity.path) ? ` <span class="delta">${esc(marks.get(n.entity.path))}</span>` : '';
      return `<li><a href="${esc(relUrl(fromFile, `entities/${n.entity.path}.html`))}"${current}>${esc(n.label)}</a>${mark}${change}</li>`;
    }
    const mark = n.mark ? ` <span class="mark">${esc(n.mark)}</span>` : '';
    return `<li><span class="group">${esc(n.label)}</span>${mark}${renderTree(n.children, fromFile, currentPath, marks)}</li>`;
  });
  return items.length === 0 ? '<ul></ul>' : `<ul>\n${items.join('\n')}\n</ul>`;
}

// The one page script of the board (UI-BRD-32, UI-BRD-33, UI-BRD-7): the same text on every page, which is why the page holds
// no client-side state. Plain ES5 with no dependency, so it runs from file://.
//  - the tree: its scroll offset is kept in sessionStorage, with a copy in the name of the tab, and the newer of the two is put back
//    when the next page opens; no kept offset leaves the top.
//  - the state switcher: shows the panel of the pressed state and hides the others; a button never navigates, so the page does
//    not scroll (the scroll position is put back anyway, since a hidden tall panel can move it).
//  - the width switch: sets the width of the frames of the shown panel; until a width is chosen the panel's own platform counts.
//  - the frames: a frame holds its address as data and is loaded when the panel of its state is first shown, never again (UI-BRD-99, UI-BRD-100).
//  - the frames: sized to the height their page reports (ui-board-reporter.js), so that none has a scrollbar of its own. A message
//    is the one channel that crosses the opaque origin of a frame opened from file://; until the first report a frame has FRAME_HEIGHT.
const PAGE_SCRIPT = `(function () {
  var KEY = 'ui-board-tree-scroll';
  function all(root, selector) { return Array.prototype.slice.call(root.querySelectorAll(selector)); }
  var nav = document.querySelector('nav');
  if (nav) {
    // The restore runs again on load: at the end of the body the layout may not be final (a late stylesheet), the tree cannot scroll
    // that far yet and the browser clamps the offset. A scroll caused by the restore itself is never stored (the clamped value
    // would replace the kept one), and the second restore is skipped once the user has scrolled the tree on this page.
    var restoring = false;
    var touched = false;
    // The offset the page itself accounts for: what it restored or last stored. The scroll event comes at the next frame, so a page
    // left in the frame of the scroll (a loaded runner, a click straight after a scroll) never gets it; leaving the page stores the
    // offset the tree stands at when it differs from this one. A page left with its tree where the page put it writes nothing, so
    // a clamped restore never replaces the kept offset.
    var known = nav.scrollTop;
    // The offset is written to sessionStorage and into the name of the tab. A Chromium on a loaded machine now and then gives a new
    // page an empty sessionStorage, or one without the last write, for as long as that page lives (a reload sees it), so waiting or
    // reading twice does not help; the name stays with the tab from page to page. Each write therefore carries an order number, one
    // above the highest of both copies, read again before the write (a page back from the back/forward cache does not run this
    // script again, and later pages have written since), and of what the page has seen. Both copies are "order:offset" and the
    // page takes the higher one. On a tie the name wins: two writes get one number only when the second page did not see the first
    // in storage. A copy of any other form, or with more digits than a number holds exactly, is ignored, and the count starts
    // again after the highest one read. A name somebody else gave the tab is left alone.
    var NAME = KEY + '=';
    var latest = 0;
    var HIGHEST = 999999999999999;
    function ownName() { return String(window.name || '').indexOf(NAME) === 0; }
    function parse(text) {
      var found = /^([0-9]{1,15}):(-?[0-9]+(?:[.][0-9]+)?)$/.exec(text || '');
      return found ? { order: Number(found[1]), offset: found[2] } : null;
    }
    function carry(copy) {
      if (!window.name || ownName()) window.name = NAME + copy;
    }
    function keep(offset) {
      read();
      latest = latest < HIGHEST ? latest + 1 : 1;
      var copy = latest + ':' + offset;
      try { window.sessionStorage.setItem(KEY, copy); } catch (e) { /* no storage: the name of the tab has it */ }
      carry(copy);
    }
    function read() {
      var stored = null;
      try { stored = parse(window.sessionStorage.getItem(KEY)); } catch (e) { /* no storage */ }
      var named = ownName() ? parse(window.name.slice(NAME.length)) : null;
      var newer = stored !== null && (named === null || stored.order > named.order) ? stored : named;
      if (newer !== null) latest = Math.max(latest, newer.order);
      return newer;
    }
    function restore() {
      var copy = read();
      if (copy === null) return;
      var kept = copy.offset;
      // the value read, not where the tree ends up: the browser may clamp that
      carry(copy.order + ':' + kept);
      restoring = true;
      nav.scrollTop = Number(kept);
      known = nav.scrollTop;
      window.requestAnimationFrame(function () { restoring = false; });
    }
    restore();
    window.addEventListener('load', function () { if (!touched) restore(); });
    nav.addEventListener('scroll', function () {
      if (restoring) return;
      touched = true;
      known = nav.scrollTop;
      keep(String(nav.scrollTop));
    });
    // A click on an entry comes before the page is left: the name of the tab has to be written here, since a name written in
    // pagehide does not reach the next page. pagehide covers the ways of leaving that have no click through sessionStorage only:
    // if the next page finds it empty, that page gets the offset the name already had.
    function leave() {
      if (nav.scrollTop === known) return;
      keep(String(nav.scrollTop));
    }
    nav.addEventListener('click', leave);
    window.addEventListener('pagehide', leave);
  }
  var buttons = all(document, '[data-state-button]');
  var panels = all(document, '[data-state-panel]');
  var widthButtons = all(document, '[data-width-button]');
  var current = 0;
  var chosen = null;
  function frames(panel) { return all(panel, 'iframe'); }
  // A frame gets its src when its panel is first shown and keeps it for good (UI-BRD-99, UI-BRD-100): hiding a panel hides the element only.
  function load(frame) {
    if (!frame.hasAttribute('src') && frame.hasAttribute('data-src')) frame.setAttribute('src', frame.getAttribute('data-src'));
  }
  function apply() {
    var panel = panels[current];
    if (!panel) return;
    var platform = chosen !== null ? chosen : panel.getAttribute('data-platform');
    var width = null;
    widthButtons.forEach(function (b) {
      var on = b.getAttribute('data-platform') === platform;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) width = b.getAttribute('data-width');
    });
    frames(panel).forEach(function (frame) {
      if (width !== null) frame.style.width = width + 'px';
      load(frame);
    });
  }
  function show(index) {
    var x = window.pageXOffset;
    var y = window.pageYOffset;
    current = index;
    buttons.forEach(function (b, i) { b.setAttribute('aria-pressed', i === index ? 'true' : 'false'); });
    panels.forEach(function (p, i) { p.hidden = i !== index; });
    apply();
    window.scrollTo(x, y);
  }
  buttons.forEach(function (b, i) { b.addEventListener('click', function () { show(i); }); });
  widthButtons.forEach(function (b) {
    b.addEventListener('click', function () { chosen = b.getAttribute('data-platform'); apply(); });
  });
  // A state frame is sized from the report of the window inside it (UI-BRD-35); a message from any other window is ignored.
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.type !== 'ui-board-height' || typeof data.height !== 'number' || !(data.height > 0) || data.height > 100000) return;
    all(document, 'main iframe').forEach(function (frame) {
      if (frame.contentWindow !== event.source) return;
      frame.style.height = Math.ceil(data.height) + 'px';
      frame.setAttribute('scrolling', 'no');
    });
  });
  apply();
})();`;

// The script of the width switch of UI-BRD-78 (the pages of a platform with `boardWidths`), added after PAGE_SCRIPT on those pages only,
// so that a page of a platform without the key stays byte for byte what it was. A choice sets the width of every frame of the state
// panels, the hidden ones too, so a state selected later has it; "page width" (an empty data value) gives each frame back the width it
// had when the page opened. The chosen width is a variable of this script and is written nowhere (UI-BRD-81).
const WIDTH_SCRIPT = `(function () {
  var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-board-width]'));
  var frames = Array.prototype.slice.call(document.querySelectorAll('[data-state-panel] iframe'));
  var opening = frames.map(function (f) { return f.style.width; });
  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      var width = b.getAttribute('data-board-width');
      buttons.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      frames.forEach(function (f, i) { f.style.width = width === '' ? opening[i] : width + 'px'; });
    });
  });
})();`;

// The script of the width switch of the changes page (UI-BRD-96), added after PAGE_SCRIPT on that page only. The page shows every state of
// every entity, so each entity has its own switch and the choice of one sets the width of every frame of that entity, the before and the
// after frame of each state together; "page width" (an empty data value) gives each frame back the width it had when the page opened.
const CHANGES_SCRIPT = `(function () {
  // A frame is loaded when its entity section first scrolls into view (UI-BRD-99): every frame of the section, so that the before and the after
  // frame of one state start together (UI-BRD-101). A loaded frame keeps its src (UI-BRD-100); a browser with no IntersectionObserver loads all.
  function loadSection(section) {
    Array.prototype.slice.call(section.querySelectorAll('iframe[data-src]')).forEach(function (f) {
      if (!f.hasAttribute('src')) f.setAttribute('src', f.getAttribute('data-src'));
    });
  }
  var sections = Array.prototype.slice.call(document.querySelectorAll('[data-changes-entity]'));
  if (typeof IntersectionObserver === 'undefined') {
    sections.forEach(loadSection);
  } else {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        loadSection(entry.target);
      });
    });
    sections.forEach(function (s) { observer.observe(s); });
  }
  Array.prototype.slice.call(document.querySelectorAll('[data-changes-entity]')).forEach(function (section) {
    var buttons = Array.prototype.slice.call(section.querySelectorAll('[data-board-width]'));
    var frames = Array.prototype.slice.call(section.querySelectorAll('iframe'));
    var opening = frames.map(function (f) { return f.style.width; });
    buttons.forEach(function (b) {
      b.addEventListener('click', function () {
        var width = b.getAttribute('data-board-width');
        buttons.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        frames.forEach(function (f, i) { f.style.width = width === '' ? opening[i] : width + 'px'; });
      });
    });
  });
})();`;

// `ctx` is {marks, buildTime}: the page shell of every page (UI-BRD-5) shows the build time (UI-BRD-45) and the marks in the tree.
// `withWidthScript` is true for the page of an entity whose platform has `boardWidths` (UI-BRD-81): decided from the key, never from the text.
// `extraScripts` are further scripts of a page, after the ones above (the changes page, UI-BRD-96).
function page(file, title, tree, currentPath, mainHtml, ctx, withWidthScript, extraScripts) {
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${esc(title)}</title>`,
    `<style>\n${CSS}\n</style>`,
    '</head>',
    '<body>',
    '<nav>',
    `<p><a href="${esc(relUrl(file, 'index.html'))}">Board</a></p>`,
    renderTree(tree, file, currentPath, ctx.marks),
    '</nav>',
    '<main>',
    mainHtml,
    `<p class="built">Built ${esc(ctx.buildTime)}</p>`,
    '</main>',
    `<script>\n${PAGE_SCRIPT}\n</script>`,
    ...(withWidthScript ? [`<script>\n${WIDTH_SCRIPT}\n</script>`] : []),
    ...(extraScripts || []).map((text) => `<script>\n${text}\n</script>`),
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

// `style` is for a frame inside a composed page, which carries none of the board's own stylesheet.
// A frame of a board page carries its address as `data-src` and gets `src` from the page script when first shown (UI-BRD-99, UI-BRD-102); `eager`
// is for the inner frame of a composed page, which has no board script and is itself loaded only inside a frame that was shown.
const frame = (src, title, style, eager) => `<iframe ${eager ? 'src' : 'data-src'}="${esc(src)}" title="${esc(title)}"${style ? ` style="${style}"` : ''}></iframe>`;

// ---------------------------------------------------------------------------
// build
// ---------------------------------------------------------------------------

// `changes` is null, or {ref, beforeStorybook, beforeMissing, beforeCommit} of a build with --changes (UI-BRD-90, UI-BRD-97).
async function build(root, outArg, storybookArg, buildTime, cacheArg, changes) {
  // UI-ROOT-5: a path argument that exists from the working directory is taken as written, else it is below the
  // application root; without a layout file every one is resolved from the root, as it always was.
  const outAbs = uiRoot.dirPath(root, outArg === null ? DEFAULT_OUT : outArg, root);
  const model = buildModel(root);
  const { entries } = model;

  // ---- UI-BRD-2: refusals before anything is written
  for (const e of entries) {
    if (isInside(path.join(root, ...e.path.split('/')), outAbs)) {
      throw new UsageError(`--out ${outAbs} lies inside the entity folder ${e.path}; the board is never written into the sources`);
    }
  }
  if (isInside(outAbs, root)) throw new UsageError(`--out ${outAbs} is the root or a parent of it`);
  if (fs.existsSync(outAbs)) {
    if (!fs.statSync(outAbs).isDirectory()) throw new UsageError(`--out ${outAbs} exists and is not a directory`);
    if (fs.readdirSync(outAbs).length > 0 && !fs.existsSync(path.join(outAbs, MARKER))) {
      throw new UsageError(`--out ${outAbs} is not empty and holds no ${MARKER} marker, so no earlier board made it; give an empty or new directory`);
    }
  }
  let storybookAbs = null;
  if (storybookArg !== null) {
    storybookAbs = uiRoot.dirPath(root, storybookArg, root);
    if (!entities.isDirectory(storybookAbs)) throw new UsageError(`--storybook ${storybookAbs} is not a directory`);
    if (isInside(storybookAbs, outAbs) || isInside(outAbs, storybookAbs)) throw new UsageError(`--storybook ${storybookAbs} and --out ${outAbs} lie one inside the other`);
  }
  // The story-map cache (UI-BRD-51): a file of its own, never inside the directory the build empties or the one it copies into the board.
  const cacheAbs = cacheArg === null ? null : uiRoot.dirPath(root, cacheArg, root);
  if (cacheAbs !== null) {
    if (fs.existsSync(cacheAbs) && fs.statSync(cacheAbs).isDirectory()) throw new UsageError(`--story-cache ${cacheAbs} is a directory, not a file`);
    if (isInside(outAbs, cacheAbs) || (storybookAbs !== null && isInside(storybookAbs, cacheAbs))) throw new UsageError(`--story-cache ${cacheAbs} lies inside --out or --storybook, which the build empties or copies`);
  }

  // ---- UI-LAY-11: the worker count of the story lookup, read before any other work that could fail later and before a browser starts. Only a
  // build that opens stories reads it: a React Native root and a build with no --storybook never open a browser (UI-BRD-62).
  const hasWebState = entries.some((e) => e.states !== null && e.states.some((s) => !s.noVisual && kindOf(s.sample) === 'web'));
  const workers = storybookAbs !== null && hasWebState ? readWorkerCount(process.env, UsageError) : null;

  // ---- UI-BRD-38 to UI-BRD-44: the marks come from git before anything is written or any browser starts. `null` is a build with no
  // marks, which is a root outside a git work tree and nothing else; a failure of git is a UsageError out of compute().
  const change = deltaMod.inGitWorkTree(root) ? deltaMod.compute(root, entries.map((e) => e.path)) : null;
  const ctx = { marks: change === null ? new Map() : change.marks, buildTime };
  // ---- UI-BRD-90, UI-BRD-97: the selection of the changes page and the before side, read before anything is written or any browser starts,
  // so a ref that cannot be read and a bad before directory are exit 2 with nothing written.
  const before = changes === null ? null : changesMod.readBefore(root, changes, outAbs, storybookAbs);
  const selection = changes === null ? null : changesMod.select(root, changes.ref, model);

  const files = listDesignFiles(root, entries, outAbs);
  const reporter = reporterElement();
  const copied = (sample) => files.has(sample);

  // ---- which wrapper each state gets, and the story ids the React Native states need
  // UI-PAL-38: a state with no visual has no sample and no kind of preview.
  const stateKind = (s) => (s.noVisual ? 'none' : copied(s.sample) ? kindOf(s.sample) : 'missing');
  let rn = null;
  // The index of the build is read whenever --storybook is given, so an unreadable one is exit 2 for either platform (UI-BRD-27).
  const indexEntries = storybookAbs === null ? null : storybookIndex(storybookAbs);
  // The story of a sample: a screen or a layout has a plain story of .ui-board-samples, a base element or a block the story of
  // .ui-rn-samples, which the lookup of the screenshot renderer finds.
  const rnStory = (e, rel) => {
    let id;
    if (e.level === 'screen' || e.level === 'layout') {
      id = boardStoryId(indexEntries, rel, PLAIN_FILE);
      if (id === null) throw new UsageError(`the Storybook ${storybookAbs} has no story for the sample ${rel}; run ui-board.cjs stories before the Storybook build and list ${SAMPLES_DIR} in its stories`);
    } else {
      if (rn === null) rn = rnRenderer();
      id = rn.sampleStoryId(storybookAbs, rel);
      if (id === null) throw new UsageError(`the Storybook ${storybookAbs} has no story for the sample ${rel}; run ui-rn-samples.cjs before the Storybook build`);
    }
    return id;
  };
  const needStorybook = (what) => {
    if (storybookAbs === null) throw new UsageError(`the React Native sample ${what} needs --storybook <dir>, the built Storybook`);
  };
  const slotInfo = new Map(); // layout path -> {count, content, head, text, sample, names}
  const slotOf = (layout) => {
    if (!slotInfo.has(layout.path)) {
      const sample = layout.states[0].sample;
      const text = fs.readFileSync(files.get(sample), 'utf8').replace(/\r\n/g, '\n');
      const names = (layout.slots || []).filter((s) => s.blocks.length === 0).map((s) => s.name);
      slotInfo.set(layout.path, Object.assign(findSlot(text, names), { text, sample }));
    }
    return slotInfo.get(layout.path);
  };

  // plan[screen path][state name] = {mode, ...}
  const plan = new Map();
  const slotLines = new Map();
  for (const e of entries) {
    if (e.states === null) continue;
    for (const s of e.states) {
      const kind = stateKind(s);
      if (kind === 'rn') {
        needStorybook(s.sample);
        rnStory(e, s.sample);
      }
    }
    if (e.level !== 'screen') continue;
    const layout = model.layouts.get(layoutNameOf(e));
    const perState = new Map();
    plan.set(e.path, perState);
    for (const s of e.states) {
      const kind = stateKind(s);
      const lstate = layout !== undefined && layout.states !== null && layout.states.length > 0 ? layout.states[0] : null;
      const lkind = lstate === null ? null : stateKind(lstate);
      if (lstate === null || lkind !== kind || (kind !== 'web' && kind !== 'rn')) {
        perState.set(s.name, { mode: 'no-layout' });
      } else if (kind === 'web') {
        const info = slotOf(layout);
        if (info.count === 1) {
          perState.set(s.name, { mode: 'composed', layout, lstate });
        } else {
          perState.set(s.name, { mode: 'side-by-side', layout, lstate });
          slotLines.set(layout.path, `ui-board: ${layout.path}: [slot-marker] ${info.count} data-ui-slot markers in ${info.sample}, expected one`);
        }
      } else {
        const name = `${e.path}#${s.name}`;
        const id = boardStoryId(indexEntries, name, SAMPLES_FILE);
        if (id === null) throw new UsageError(`the Storybook ${storybookAbs} has no composed story ${name}; run ui-board.cjs stories and list ${SAMPLES_DIR} in its stories`);
        perState.set(s.name, { mode: 'composed-rn', layout, id });
      }
    }
  }

  // ---- the stories of the web states (UI-BRD-24): the browser starts only for --storybook and a root with a web state (UI-BRD-34)
  const webStories = workers !== null ? await findWebStories(root, storybookAbs, indexEntries, cacheAbs, workers) : null;
  // The entity a resolved state comes from: a state inherited through `extends` keeps the sample, and so the story, of the
  // entity that declares it (UI-BRD-7), unless the entity declares a state of that name itself.
  const ownerOf = (e, name) => {
    let cur = e;
    while (cur.extends !== null && model.byPath.has(cur.extends) && !cur.ownStates.some((o) => o.name === name)) cur = model.byPath.get(cur.extends);
    return cur;
  };
  const webStoryOf = (e, s) => {
    if (s.noVisual || webStories === null || kindOf(s.sample) !== 'web') return null;
    const owner = ownerOf(e, s.name);
    const hit = e.level === 'screen' || e.level === 'layout' ? webStories.get(storyKey('screen', owner.path, s.name)) : webStories.get(storyKey('element', owner.id, s.name));
    return hit === undefined ? null : hit;
  };

  // The combinations that the stories name (UI-BRD-86): element id -> token -> {token, names, story}, the story being the first by story id
  // in byte order of those naming the combination (UI-BRD-87). The map of UI-BRD-24 holds a `state` as written, so two writings of one
  // set meet here by their token. A set of one distinct name, a set with an empty name and one naming an undeclared state add nothing.
  const elementsById = new Map();
  for (const e of entries) if ((e.level === 'base' || e.level === 'block') && typeof e.id === 'string' && e.states !== null && !elementsById.has(e.id)) elementsById.set(e.id, e);
  const combinationIndex = new Map();
  if (webStories !== null) {
    for (const [key, storyId] of webStories) {
      const [kind, owner, state] = JSON.parse(key);
      if (kind !== 'element' || !state.includes(',') || !elementsById.has(owner)) continue;
      const readers = combinationReaders();
      const names = readers.stateNames(state);
      if (names === null || names.length < 2) continue;
      const c = readers.combinationOf(elementsById.get(owner), names);
      if (c === null || elementsById.get(owner).states.some((s) => s.noVisual && c.names.includes(s.name))) continue;
      if (!combinationIndex.has(owner)) combinationIndex.set(owner, new Map());
      const byToken = combinationIndex.get(owner);
      if (!byToken.has(c.token) || cmp(storyId, byToken.get(c.token).story) < 0) byToken.set(c.token, { token: c.token, names: c.names, story: storyId });
    }
  }
  const combinationsOf = (e) => (typeof e.id === 'string' && elementsById.get(e.id) === e && combinationIndex.has(e.id)
    ? [...combinationIndex.get(e.id).values()].sort((a, b) => cmp(a.token, b.token)) : []);
  let composer = null;

  // The web samples that a state names and that are copied: they get the reporter (UI-BRD-35).
  const reported = new Set(entries.flatMap((e) => e.states || []).filter((s) => stateKind(s) === 'web').map((s) => s.sample));

  // ---- the pages
  const tree = buildTree(model);
  const widths = readWidths(root);
  const boardWidths = readBoardWidths(root);
  const pages = new Map();
  const link = (from, e) => `<a href="${esc(relUrl(from, `entities/${e.path}.html`))}">${esc(e.path)}</a>`;
  const fileLink = (from, rel) => `<a href="${esc(relUrl(from, `files/${rel}`))}">${esc(rel)}</a>`;
  const webFrame = (from, sample, title, style) => frame(relUrl(from, `files/${sample}`), title, style);
  const storyFrame = (from, id, title, style) => frame(`${relUrl(from, 'storybook/iframe.html')}?id=${encodeURIComponent(id)}&viewMode=story`, title, style);
  // The frames of a screen or a layout open at the width of their own platform (UI-BRD-33); the others take the width of the page.
  const sizedKind = (e, kind) => (e.level === 'screen' || e.level === 'layout') && (kind === 'web' || kind === 'rn');
  // `open` is the platform whose `viewport` width every frame of the page opens at, or null for the platform of the frame itself: with
  // `boardWidths` a page has one opening width, that of the platform of its first state (UI-BRD-79), also for a state of the other platform.
  const widthStyle = (e, kind, open) => (sizedKind(e, kind) ? `width:${widths[open === null ? kind : open]}px` : undefined);

  // The sample of a state, and for a web screen the sample composed in its layout (UI-BRD-14). `label` ends the titles of the
  // frames, so that the sample view of a state with a story is told from its story.
  const sampleView = (e, s, from, label, open) => {
    const kind = stateKind(s);
    if (kind === 'missing') return `<p class="note">sample missing</p>\n<p>${esc(s.sample)}</p>`;
    if (kind === 'other') return `<p>no preview for this file kind</p>\n<p>${fileLink(from, s.sample)}</p>`;
    const title = `${e.path} ${s.name}${label}`;
    const style = widthStyle(e, kind, open);
    const own = kind === 'web' ? webFrame(from, s.sample, title, style) : storyFrame(from, rnStory(e, s.sample), title, style);
    if (e.level !== 'screen') return own;
    const p = plan.get(e.path).get(s.name);
    if (p.mode === 'no-layout') return `${own}\n<p class="note">no layout</p>`;
    if (p.mode === 'composed-rn') return storyFrame(from, p.id, `${title} in ${p.layout.path}`, style);
    const composedFile = `composed/${e.path}/${s.name}.html`;
    if (p.mode === 'composed') return frame(relUrl(from, composedFile), `${title} in ${p.layout.path}`, style);
    const lframe = webFrame(from, p.lstate.sample, `${p.layout.path} ${p.lstate.name}`, style);
    return `<div class="pair"><div><p>${esc(p.layout.path)} (${esc(p.lstate.name)})</p>${lframe}</div><div><p>${esc(e.path)} (${esc(s.name)})</p>${own}</div></div>\n<p class="note">no slot marker</p>`;
  };

  // A web state with a story is the story, as the application mounts it (a screen inside its layout, UI-BRD-28), and its sample
  // view comes second (UI-BRD-26). One with no story is its sample under the line of UI-BRD-25, unless the sample is missing too.
  const preview = (e, s, from, open) => {
    if (s.noVisual) return NO_VISUAL;
    const storyId = webStoryOf(e, s);
    if (storyId !== null) return `${storyFrame(from, storyId, `${e.path} ${s.name}`, widthStyle(e, 'web', open))}\n<h4>sample</h4>\n${sampleView(e, s, from, ' sample', open)}`;
    const view = sampleView(e, s, from, '', open);
    return kindOf(s.sample) === 'web' && stateKind(s) === 'web' ? `<p class="note">mockup, no component yet</p>\n${view}` : view;
  };

  // A combination (UI-BRD-87, UI-BRD-88): the first story naming it, and its sample composed as the screenshot job composes it, written as
  // a page of the board with the reporter of UI-BRD-35. A composition that is refused is one visible line with its reason and no frame.
  const combinationPreview = (e, c, from, open) => {
    if (composer === null) composer = combinationComposer().createComposer(root, elementsById);
    const style = widthStyle(e, 'web', open);
    const own = storyFrame(from, c.story, `${e.path} ${c.token}`, style);
    const composedFile = `composed/${e.path}/${c.token}.html`;
    // The page's own stylesheets are found from the copied folder of its base sample, as for a copied sample.
    const r = composer(e.id, c.names, (sample) => `${encSeg(path.posix.relative(path.posix.dirname(composedFile), `files/${path.posix.dirname(sample)}`))}/`);
    if (r.refused !== undefined) return `${own}\n<p class="note">${esc(r.refused)}</p>`;
    pages.set(composedFile, r.html + reporter);
    return `${own}\n<h4>sample</h4>\n${frame(relUrl(from, composedFile), `${e.path} ${c.token} sample`, style)}`;
  };

  const section = (title, items) => `<section>\n<h2>${esc(title)}</h2>\n${items.length === 0 ? '<p>none</p>' : `<ul>\n${items.join('\n')}\n</ul>`}\n</section>`;

  // The width switch of UI-BRD-78 for the platform `pagePlatform` of an entity with the listed widths `list` (UI-BRD-79): a screen or a layout opens at
  // its `viewport` width, offered first when it is not listed; a base element or a block opens at "page width".
  const boardSwitch = (e, pagePlatform, list) => {
    const open = widths[pagePlatform];
    const choices = e.level === 'screen' || e.level === 'layout'
      ? (list.includes(open) ? list : [open, ...list]).map((w) => ({ width: String(w), label: String(w), on: w === open }))
      : [{ width: '', label: 'page width', on: true }, ...list.map((w) => ({ width: String(w), label: String(w), on: false }))];
    return `\n<div class="switcher" role="group" aria-label="Width">\n<span class="label">Width</span>\n${choices.map((c) => `<button type="button" data-board-width="${c.width}" aria-pressed="${c.on}">${esc(c.label)}</button>`).join('\n')}\n</div>`;
  };

  // The changes page (UI-BRD-90 to UI-BRD-96): the cause line, the link to the delta page, the line of the before commit, and one panel per listed
  // entity with every state as a before frame and an after frame side by side. The after frame is what the entity page previews for the state, a
  // screen inside its layout and never cropped (UI-BRD-10, UI-BRD-13); the before frame is a frame onto the story of the same id in the
  // copied before Storybook, or the one line of UI-BRD-93 where there is none. Both are live pages, and the board draws nothing into either.
  const beforeNote = (reason) => `<p class="note">Before: not available (${esc(reason)})</p>`;
  const changesEntity = (e, from) => {
    const head = `<h2>${link(from, e)} (${esc(e.level)})</h2>`;
    if (codesOf(model, e).length > 0 || e.states === null) return `<section data-changes-entity style="overflow-x:auto">\n${head}\n<p class="note">no states to show: see the entity page</p>\n</section>`;
    const kinds = e.states.map((s) => (webStoryOf(e, s) !== null ? 'web' : stateKind(s)));
    const pagePlatform = kinds.find((k) => k === 'web' || k === 'rn');
    const listed = pagePlatform === undefined ? null : boardWidths[pagePlatform];
    const open = listed === null ? null : pagePlatform;
    const states = e.states.map((s, i) => {
      // UI-PAL-38: one line in place of the two frames.
      if (s.noVisual) return `<div data-changes-state>\n<h3>${esc(s.name)}</h3>\n${NO_VISUAL}\n</div>`;
      // The story the after frame shows, which the before frame looks for by its id; a state with no story has none.
      const storyId = webStoryOf(e, s);
      let id = storyId;
      let after;
      if (storyId !== null) {
        after = storyFrame(from, storyId, `${e.path} ${s.name} (after)`, widthStyle(e, 'web', open));
      } else if (stateKind(s) === 'rn') {
        const p = e.level === 'screen' ? plan.get(e.path).get(s.name) : null;
        id = p !== null && p.mode === 'composed-rn' ? p.id : rnStory(e, s.sample);
        after = sampleView(e, s, from, '', open);
      } else {
        after = preview(e, s, from, open);
      }
      let beforeCell;
      if (before.mode === 'missing') beforeCell = beforeNote(before.reason);
      else if (id === null || !before.ids.has(id)) beforeCell = beforeNote(changesMod.NOT_IN_BEFORE);
      else beforeCell = `<p>Before</p>\n${frame(`${relUrl(from, 'storybook-before/iframe.html')}?id=${encodeURIComponent(id)}&viewMode=story`, `${e.path} ${s.name} (before)`, widthStyle(e, kinds[i], open))}`;
      return `<div data-changes-state>\n<h3>${esc(s.name)}</h3>\n<div class="pair"><div>${beforeCell}</div><div><p>After</p>\n${after}</div></div>\n</div>`;
    });
    return `<section data-changes-entity style="overflow-x:auto">\n${head}${listed === null ? '' : boardSwitch(e, pagePlatform, listed)}\n${states.join('\n')}\n</section>`;
  };

  for (const e of entries) {
    const file = `entities/${e.path}.html`;
    const own = codesOf(model, e);
    const facts = [['level', e.level === null || e.level === undefined ? 'none' : e.level], ['path', e.path]];
    if (e.group !== null && e.group !== undefined) facts.push(['group', e.group]);
    if (e.level === 'screen' && typeof e.route === 'string') facts.push(['route', e.route]);
    if (typeof e.id === 'string') facts.push(['id', e.id]);
    const dl = `<dl>\n${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('\n')}\n<dt>passport</dt><dd>${copied(e.passport) ? fileLink(file, e.passport) : esc(e.passport)}</dd>\n</dl>`;
    let body;
    let withWidthScript = false;
    if (own.length > 0) {
      const items = model.problems.filter((p) => p.path === e.passport).map((p) => `<li>[${esc(p.code)}] ${esc(p.reason)}</li>`);
      body = `<section>\n<h2>Problems</h2>\n<ul>\n${items.join('\n')}\n</ul>\n</section>`;
    } else {
      // The switcher, the width switch and one panel per state (UI-BRD-7, UI-BRD-33). The HTML holds only the initial selection:
      // the first state is pressed and shown, and the width switch presses the platform of the first state; the page script owns the rest.
      // A state shown from a web story is a web state for the width switch, whether or not its sample is copied.
      const combos = combinationsOf(e);
      const kinds = e.states.map((s) => (webStoryOf(e, s) !== null ? 'web' : stateKind(s))).concat(combos.map(() => 'web'));
      // The combinations come after the states (UI-BRD-86); the first button is the first state, or the first combination of an element with no state.
      const buttons = e.states.map((s) => s.name).concat(combos.map((c) => c.token));
      const switcher = `<div class="switcher" role="group" aria-label="State">\n${buttons.map((name, i) => `<button type="button" data-state-button aria-pressed="${i === 0}">${esc(name)}</button>`).join('\n')}\n</div>`;
      // The platform of the page is that of its first state with one (UI-BRD-9). With `boardWidths` for it, the listed widths replace the
      // two-platform switch (UI-BRD-78): a screen or a layout opens at its `viewport` width, offered first when it is not listed, a base
      // element or a block opens at "page width" (UI-BRD-79). A page of a platform without the key is built as before (UI-BRD-82).
      const pagePlatform = kinds.find((k) => k === 'web' || k === 'rn');
      const listed = pagePlatform === undefined ? null : boardWidths[pagePlatform];
      withWidthScript = listed !== null;
      const sized = e.level === 'screen' || e.level === 'layout';
      const widthSwitch = listed !== null
        ? boardSwitch(e, pagePlatform, listed)
        : sized
        ? `\n<div class="switcher" role="group" aria-label="Width">\n<span class="label">Width</span>\n${VIEWPORTS.map((v) => `<button type="button" data-width-button data-platform="${v.platform}" data-width="${widths[v.platform]}" aria-pressed="${kinds[0] === v.platform}">${esc(v.label)} ${widths[v.platform]}</button>`).join('\n')}\n</div>`
        : '';
      const open = listed === null ? null : pagePlatform;
      const panels = e.states.map((s, i) => `<div data-state-panel${sizedKind(e, kinds[i]) && listed === null ? ` data-platform="${kinds[i]}"` : ''}${i === 0 ? '' : ' hidden'}>\n${preview(e, s, file, open)}\n</div>`)
        .concat(combos.map((c, j) => `<div data-state-panel${e.states.length + j === 0 ? '' : ' hidden'}>\n${combinationPreview(e, c, file, open)}\n</div>`));
      body = `<section>\n<h2>States</h2>\n${switcher}${widthSwitch}\n${panels.join('\n')}\n</section>`;
    }
    const comp = model.compositionOf.get(e.path);
    const lines = (list, from) => list.map((u) => `<li>${link(from, model.byPath.get(u.path))} (${esc(u.level)})${u.note ? ` - ${esc(u.note)}` : ''}</li>`);
    const markLine = ctx.marks.has(e.path) ? `<p class="delta">${esc(ctx.marks.get(e.path))}</p>\n` : '';
    const main = `<h1>${esc(e.name)}</h1>\n${markLine}${dl}\n${body}\n${section('Built from', lines(comp.uses, file))}\n${section('Used in', lines(model.usedIn.get(e.path), file))}`;
    pages.set(file, page(file, `${e.path} - UI board`, tree, e.path, main, ctx, withWidthScript));

    // the composed pages of a web screen in its layout (UI-BRD-14)
    if (e.level === 'screen' && plan.has(e.path)) {
      for (const s of e.states || []) {
        const p = plan.get(e.path).get(s.name);
        if (p.mode !== 'composed') continue;
        const composedFile = `composed/${e.path}/${s.name}.html`;
        const info = slotOf(p.layout);
        const sampleDir = path.posix.dirname(info.sample);
        const base = `${encSeg(path.posix.relative(path.posix.dirname(composedFile), `files/${sampleDir}`))}/`;
        const inner = frame(encSeg(path.posix.relative(sampleDir, s.sample)), `${e.path} ${s.name}`, `width:100%;height:${FRAME_HEIGHT}px;border:0`, true);
        const baseTag = `<base href="${esc(base)}">`;
        const edits = [
          { pos: info.content.start, del: info.content.end - info.content.start, ins: inner },
          { pos: info.head.pos, del: 0, ins: info.head.wrap ? `<head>${baseTag}</head>` : baseTag },
        ].sort((a, b) => b.pos - a.pos);
        let text = info.text;
        for (const ed of edits) text = text.slice(0, ed.pos) + ed.ins + text.slice(ed.pos + ed.del);
        pages.set(composedFile, text + reporter);
      }
    }
  }

  const counts = ['base', 'block', 'screen', 'layout'].map((l) => `<li>${l}: ${entries.filter((e) => e.level === l).length}</li>`);
  // The first link of the content of the index is the link to the delta page (UI-BRD-42); with no marks the line of UI-BRD-43 stands there.
  const deltaLine = change === null ? `<p>${esc(NO_MARKS_LINE)}</p>\n`
    : `<p><a href="${esc(relUrl('index.html', 'delta.html'))}">${esc(change.tag === null ? NO_TAG_LINK : `Changes since ${change.tag}`)}</a></p>\n`;
  if (changes === null) {
    pages.set('index.html', page('index.html', 'UI board', tree, null, `<h1>UI board</h1>\n${deltaLine}<p>${entries.length} entities</p>\n<ul>\n${counts.join('\n')}\n</ul>`, ctx));
  } else {
    // UI-BRD-90: `changes.html` and `index.html` are one page, so the link of the merge request opens on it. Both lie in the output root, so the
    // links of the page are the same from either name. The link to the delta page follows the cause line (UI-BRD-42) and exists with the delta page only.
    const cause = changesMod.causeLines(selection).map((l) => `<p>${esc(l)}</p>`);
    const deltaLink = change === null ? [] : [deltaLine.trimEnd()];
    const commit = before.mode === 'storybook' && selection.listed.length > 0 ? [`<p>${esc(changesMod.commitLine(before))}</p>`] : [];
    const main = ['<h1>Changes in this merge request</h1>', ...cause, ...deltaLink, ...commit, ...selection.listed.map((e) => changesEntity(e, 'changes.html'))].join('\n');
    const html = page('changes.html', 'Changes in this merge request - UI board', tree, null, main, ctx, false, [CHANGES_SCRIPT]);
    pages.set('changes.html', html);
    pages.set('index.html', html);
  }
  if (change !== null) {
    const compared = change.tag === null ? NO_TAG_LINE : `Compared with ${change.tag}`;
    const kinds = ['new', 'changed'].map((kind) => ({ kind, paths: entries.filter((e) => ctx.marks.get(e.path) === kind).map((e) => e.path).sort(cmp) }));
    kinds.push({ kind: 'removed', paths: [...change.removed].sort(cmp) });
    const lists = kinds.filter((k) => k.paths.length > 0).map((k) => {
      const items = k.paths.map((p) => `<li>${k.kind === 'removed' ? esc(p) : link('delta.html', model.byPath.get(p))}</li>`);
      return `<section>\n<h2>${k.kind} (${k.paths.length})</h2>\n<ul>\n${items.join('\n')}\n</ul>\n</section>`;
    });
    // With no tag every entity is new, so no list can only mean a root with no entity at all.
    const none = lists.length === 0 ? [change.tag === null ? '<p>No entities.</p>' : `<p>No changes since ${esc(change.tag)}</p>`] : [];
    pages.set('delta.html', page('delta.html', 'Changes - UI board', tree, null, [`<p>${esc(compared)}</p>`, ...lists, ...none].join('\n'), ctx));
  }

  // ---- write
  if (fs.existsSync(outAbs)) {
    for (const name of fs.readdirSync(outAbs)) fs.rmSync(path.join(outAbs, name), { recursive: true, force: true });
  } else {
    fs.mkdirSync(outAbs, { recursive: true });
  }
  fs.writeFileSync(path.join(outAbs, MARKER), MARKER_TEXT);
  for (const [rel, text] of [...pages].sort((a, b) => cmp(a[0], b[0]))) {
    const abs = path.join(outAbs, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  for (const [rel, abs] of [...files].sort((a, b) => cmp(a[0], b[0]))) {
    const dest = path.join(outAbs, 'files', ...rel.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const bytes = fs.readFileSync(abs);
    // The reporter goes at the end of a web sample a state names and changes no other byte; every other file is a byte copy.
    fs.writeFileSync(dest, reported.has(rel) ? Buffer.concat([bytes, Buffer.from(reporter)]) : bytes);
  }
  if (storybookAbs !== null) copyTree(storybookAbs, path.join(outAbs, 'storybook'));
  // UI-BRD-92: the before build is copied as the board's own Storybook is, below its own name.
  if (before !== null && before.mode === 'storybook') copyTree(before.dir, path.join(outAbs, 'storybook-before'));

  const out = model.problems.map((p) => `ui-board: ${p.path}: [${p.code}] ${p.reason}`);
  out.push(...[...slotLines].sort((a, b) => cmp(a[0], b[0])).map((x) => x[1]));
  out.push(`ui-board: wrote ${entries.length} entities`);
  // UI-SCK-42: no adapter is no refusal here (ui-structure.cjs check is what blocks); the operator is told why the lists are empty.
  if (!composition.hasAdapter()) process.stderr.write('ui-board: no composition adapter is selected, so the composition lists are empty\n');
  process.stdout.write(`${out.join('\n')}\n`);
}

// ---------------------------------------------------------------------------
// stories
// ---------------------------------------------------------------------------

function stories(root) {
  const model = buildModel(root);
  const picked = [];
  for (const e of model.entries) {
    if (e.level !== 'screen' || e.states === null) continue;
    const layout = model.layouts.get(layoutNameOf(e));
    if (layout === undefined || layout.states === null || layout.states.length === 0) continue;
    const lstate = layout.states[0];
    if (kindOf(lstate.sample) !== 'rn' || !entities.isFile(path.join(root, ...lstate.sample.split('/')))) continue;
    for (const s of e.states) {
      if (kindOf(s.sample) !== 'rn' || !entities.isFile(path.join(root, ...s.sample.split('/')))) continue;
      picked.push({ name: `${e.path}#${s.name}`, layout: lstate.sample, screen: s.sample });
    }
  }
  // the plain story of every React Native sample of a screen and of a layout, by repository path
  const plain = new Set();
  for (const e of model.entries) {
    if ((e.level !== 'screen' && e.level !== 'layout') || e.states === null) continue;
    for (const s of e.states) if (kindOf(s.sample) === 'rn' && entities.isFile(path.join(root, ...s.sample.split('/')))) plain.add(s.sample);
  }
  const plainList = [...plain].sort(cmp);
  const header = '// Generated by ui-board.cjs stories from the passports. Do not edit or commit: the board job writes it before the Storybook build.';
  const plainLines = [header, "import React from 'react';"];
  plainList.forEach((rel, i) => plainLines.push(`import Sample${i} from ${JSON.stringify(`../${rel.replace(/\.tsx$/, '')}`)};`));
  plainLines.push('', "export default { title: 'ui-board-plain-samples' };", '');
  plainList.forEach((rel, i) => plainLines.push(`export const plain${i} = { name: ${JSON.stringify(rel)}, render: () => <Sample${i} /> };`));
  const samples = [...new Set(picked.flatMap((p) => [p.layout, p.screen]))].sort(cmp);
  const lines = [
    header,
    "import React from 'react';",
  ];
  samples.forEach((rel, i) => lines.push(`import Sample${i} from ${JSON.stringify(`../${rel.replace(/\.tsx$/, '')}`)};`));
  lines.push('', "export default { title: 'ui-board-samples' };", '');
  picked.forEach((p, i) => {
    const l = samples.indexOf(p.layout);
    const s = samples.indexOf(p.screen);
    lines.push(`export const story${i} = { name: ${JSON.stringify(p.name)}, render: () => <Sample${l}><Sample${s} /></Sample${l}> };`);
  });
  fs.mkdirSync(path.join(root, SAMPLES_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, SAMPLES_DIR, SAMPLES_FILE), `${lines.join('\n')}\n`);
  fs.writeFileSync(path.join(root, SAMPLES_DIR, PLAIN_FILE), `${plainLines.join('\n')}\n`);
  process.stdout.write(`ui-board: wrote ${picked.length + plainList.length} stories\n`);
}

// ---------------------------------------------------------------------------
// command line
// ---------------------------------------------------------------------------

async function main() {
  try {
    let root = process.cwd();
    let out = null;
    let storybook = null;
    let command = null;
    let buildTime = null;
    let storyCache = null;
    let changesRef = null;
    let beforeStorybook = null;
    let beforeMissing = null;
    let beforeCommit = null;
    const argv = process.argv.slice(2);
    const needs = { '--build-time': 'a time', '--story-cache': 'a file', '--changes': 'a ref', '--before-missing': 'a reason', '--before-commit': 'a commit sha' };
    const value = (i, flag) => {
      if (i + 1 >= argv.length) throw new UsageError(`option ${flag} needs ${needs[flag] || 'a directory'}`);
      return argv[i + 1];
    };
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--root') { root = path.resolve(value(i, a)); i++; }
      else if (a === '--out') { out = value(i, a); i++; }
      else if (a === '--storybook') { storybook = value(i, a); i++; }
      else if (a === '--build-time') { buildTime = value(i, a); i++; }
      else if (a === '--story-cache') { storyCache = value(i, a); i++; }
      else if (a === '--changes') { changesRef = value(i, a); i++; }
      else if (a === '--before-storybook') { beforeStorybook = value(i, a); i++; }
      else if (a === '--before-missing') { beforeMissing = value(i, a); i++; }
      else if (a === '--before-commit') { beforeCommit = value(i, a); i++; }
      else if (a.startsWith('-')) throw new UsageError(`unknown option ${a} (known: --root <dir>, --out <dir>, --storybook <dir>, --build-time <time>, --story-cache <file>, --changes <ref>, --before-storybook <dir>, --before-missing <reason>, --before-commit <sha>)`);
      else if (command === null) command = a;
      else throw new UsageError(`unexpected argument ${a}`);
    }
    if (command !== 'build' && command !== 'stories') throw new UsageError(command === null ? 'missing command (known: build, stories)' : `unknown command ${command} (known: build, stories)`);
    if (command === 'stories' && [out, storybook, buildTime, storyCache, changesRef, beforeStorybook, beforeMissing, beforeCommit].some((v) => v !== null)) throw new UsageError('the command stories takes only --root');
    if (!entities.isDirectory(root)) throw new UsageError(`--root ${root} is not a directory`);
    // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
    root = uiRoot.appRootOf(root);
    if (command === 'build') {
      // UI-BRD-97: the commit of a before build that is missing names nothing, so it is refused with or without --changes; the other before
      // rules apply to a build with --changes, and without it none of the before options has an effect.
      if (beforeCommit !== null && beforeMissing !== null) throw new UsageError('--before-commit names the commit of a --before-storybook build and cannot be given with --before-missing');
      let changes = null;
      if (changesRef !== null) {
        if (changesRef === '' || changesRef.startsWith('-')) throw new UsageError(`invalid --changes ${JSON.stringify(changesRef)}`);
        if (beforeStorybook !== null && beforeMissing !== null) throw new UsageError('--before-storybook and --before-missing cannot be given together');
        // The reason is one line: the first line of a marker file that may carry more.
        const reason = beforeMissing === null ? null : beforeMissing.split(/\r?\n/)[0].trim();
        if (reason === '') throw new UsageError('--before-missing needs a reason, not an empty one');
        changes = { ref: changesRef, beforeStorybook, beforeMissing: reason, beforeCommit };
      }
      // The clock is read once, here, and only when no time was given (UI-BRD-45).
      await build(root, out, storybook, buildTime === null ? clockTime() : parseBuildTime(buildTime), storyCache, changes);
    }
    else stories(root);
    process.exitCode = 0;
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`ui-board: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`${e && e.stack ? e.stack : e}\n`);
    process.exitCode = 1;
  });
}

module.exports = { findSlot, kindOf };
