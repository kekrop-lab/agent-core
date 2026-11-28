#!/usr/bin/env node
// ui-board.cjs — the board generator of the shared `stack/ui` layer (the UI-BRD facts).
//
// Owns: one static board of the UI entities, built from the entity folders and their passports: `index.html`, one page
// per entity with the tree on its left and the entity in all its states on its right, the copied design files the
// samples read, and the composed pages that put a screen into its layout. Also the command `stories`, which writes the
// Storybook story file that renders a React Native screen inside its layout.
//
// Deliberately NOT here: a renderer. A web state is a frame onto the copied HTML sample, a React Native state is a frame
// onto its story in the Storybook the consumer built (the lookup of ui-rn-renderer.cjs); nothing is drawn into an image
// and no sample is rewritten, except that the composed page of a web screen replaces the content of the slot element of
// its layout sample by a frame. Also not here: any verdict. A broken entity gets a page that names the problem and the
// build still exits 0; whether it fails a pipeline is the structure check's (ui-structure.cjs).
//
// Node core only; no network, no browser, no script in a page. Run from the project root:
//   node ui-board.cjs build   [--root <dir>] [--out <dir>] [--storybook <dir>]
//   node ui-board.cjs stories [--root <dir>]
// build output: the problem lines `ui-board: <passport path>: [<code>] <reason>` (UI-ENT-4 order), the lines
// `ui-board: <layout path>: [slot-marker] ...`, then the last line `ui-board: wrote <n> entities`.
// stories output: `ui-board: wrote <n> stories`.
// Exit: 0 written; 2 usage error (an unknown command or option, a --root that is not a directory, an --out the build
// refuses, a React Native state with no story in --storybook, a directory of the old layout): one message on stderr,
// nothing written. There is no exit 1.

'use strict';

const fs = require('fs');
const path = require('path');
const entities = require('./ui-entities.cjs');
const composition = require('./ui-composition.cjs');
const { isInside } = require('./ui-files.cjs');

const { UsageError, cmp } = entities;

const MARKER = '.ui-board';
const MARKER_TEXT = 'ui-board: written by ui-board.cjs; the next build empties this directory\n';
const DEFAULT_OUT = 'ui-board';
const SAMPLES_DIR = '.ui-board-samples';
const SAMPLES_FILE = 'composed.stories.tsx';
// The plain stories of the samples of screens and layouts, which the samples of the screenshot jobs do not hold.
const PLAIN_FILE = 'samples.stories.tsx';
const FRAME_HEIGHT = 360;

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const encSeg = (p) => p.split('/').map(encodeURIComponent).join('/');
// A link from one file of the board to another; both are paths below the output directory.
const relUrl = (fromFile, toFile) => encSeg(path.posix.relative(path.posix.dirname(fromFile), toFile));
const byName = (a, b) => cmp(a.name, b.name) || cmp(a.path, b.path);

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

// True when the root-relative path lies below a directory that holds the marker of an earlier board. The discovery walks
// the whole tree, so a board written inside the root (the default `ui-board/`) shows the passports it copied as entities
// with no shape; they are the board's own output, never part of the project.
function belowBoard(root, rel, memo) {
  const segs = rel.split('/');
  for (let i = 1; i < segs.length; i++) {
    const dir = segs.slice(0, i).join('/');
    if (!memo.has(dir)) memo.set(dir, entities.isFile(path.join(root, ...segs.slice(0, i), MARKER)));
    if (memo.get(dir)) return true;
  }
  return false;
}

function buildModel(root) {
  const composed = composition.compose(root);
  const memo = new Map();
  const list = composed.entities.filter((x) => !belowBoard(root, x.entity.path, memo));
  const problems = composed.problems.filter((p) => !belowBoard(root, p.path, memo));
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

// The story id of the story named `name` in the generated file `file` of .ui-board-samples, or null.
function boardStoryId(entriesOfIndex, name, file) {
  const hit = entriesOfIndex.find((e) => e && e.type === 'story' && e.name === name && typeof e.importPath === 'string'
    && e.importPath.replace(/^\.\//, '') === `${SAMPLES_DIR}/${file}`);
  return hit ? hit.id : null;
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

const CSS = [
  'body{margin:0;display:flex;font-family:sans-serif;font-size:14px}',
  'nav{flex:0 0 18em;padding:1em;border-right:1px solid #ccc;overflow:auto;height:100vh;box-sizing:border-box;position:sticky;top:0}',
  'nav ul{list-style:none;margin:0;padding-left:1em}',
  'nav>ul{padding-left:0}',
  'nav .group{font-weight:bold}',
  'nav .mark{color:#a00;font-size:90%}',
  'nav [aria-current]{background:#eef}',
  'main{flex:1;padding:1em;min-width:0}',
  'dl{display:grid;grid-template-columns:max-content 1fr;gap:.25em 1em}',
  'dd{margin:0}',
  `iframe{width:100%;height:${FRAME_HEIGHT}px;border:1px solid #ccc}`,
  '.pair{display:flex;gap:1em}',
  '.pair>div{flex:1;min-width:0}',
  '.note{color:#a00}',
].join('\n');

function renderTree(nodes, fromFile, currentPath) {
  const items = nodes.map((n) => {
    if (n.entity !== undefined) {
      const current = n.entity.path === currentPath ? ' aria-current="page"' : '';
      const mark = n.codes.length > 0 ? ` <span class="mark">[${esc(n.codes.join(', '))}]</span>` : '';
      return `<li><a href="${esc(relUrl(fromFile, `entities/${n.entity.path}.html`))}"${current}>${esc(n.label)}</a>${mark}</li>`;
    }
    const mark = n.mark ? ` <span class="mark">${esc(n.mark)}</span>` : '';
    return `<li><span class="group">${esc(n.label)}</span>${mark}${renderTree(n.children, fromFile, currentPath)}</li>`;
  });
  return items.length === 0 ? '<ul></ul>' : `<ul>\n${items.join('\n')}\n</ul>`;
}

function page(file, title, tree, currentPath, mainHtml) {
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
    renderTree(tree, file, currentPath),
    '</nav>',
    '<main>',
    mainHtml,
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

// `style` is for a frame inside a composed page, which carries none of the board's own stylesheet.
const frame = (src, title, style) => `<iframe src="${esc(src)}" title="${esc(title)}"${style ? ` style="${style}"` : ''}></iframe>`;

// ---------------------------------------------------------------------------
// build
// ---------------------------------------------------------------------------

function build(root, outArg, storybookArg) {
  const outAbs = path.resolve(root, outArg === null ? DEFAULT_OUT : outArg);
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
    storybookAbs = path.resolve(root, storybookArg);
    if (!entities.isDirectory(storybookAbs)) throw new UsageError(`--storybook ${storybookAbs} is not a directory`);
    if (isInside(storybookAbs, outAbs) || isInside(outAbs, storybookAbs)) throw new UsageError(`--storybook ${storybookAbs} and --out ${outAbs} lie one inside the other`);
  }

  const files = listDesignFiles(root, entries, outAbs);
  const copied = (sample) => files.has(sample);

  // ---- which wrapper each state gets, and the story ids the React Native states need
  const stateKind = (s) => (copied(s.sample) ? kindOf(s.sample) : 'missing');
  let rn = null;
  let indexEntries = null;
  // The story of a sample: a screen or a layout has a plain story of .ui-board-samples, a base element or a block the story of
  // .ui-rn-samples, which the lookup of the screenshot renderer finds.
  const rnStory = (e, rel) => {
    if (indexEntries === null) indexEntries = storybookIndex(storybookAbs);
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
        const id = boardStoryId(indexEntries === null ? (indexEntries = storybookIndex(storybookAbs)) : indexEntries, name, SAMPLES_FILE);
        if (id === null) throw new UsageError(`the Storybook ${storybookAbs} has no composed story ${name}; run ui-board.cjs stories and list ${SAMPLES_DIR} in its stories`);
        perState.set(s.name, { mode: 'composed-rn', layout, id });
      }
    }
  }

  // ---- the pages
  const tree = buildTree(model);
  const pages = new Map();
  const link = (from, e) => `<a href="${esc(relUrl(from, `entities/${e.path}.html`))}">${esc(e.path)}</a>`;
  const fileLink = (from, rel) => `<a href="${esc(relUrl(from, `files/${rel}`))}">${esc(rel)}</a>`;
  const webFrame = (from, sample, title) => frame(relUrl(from, `files/${sample}`), title);
  const rnFrame = (from, id, title) => frame(`${relUrl(from, 'storybook/iframe.html')}?id=${encodeURIComponent(id)}&viewMode=story`, title);

  const preview = (e, s, from) => {
    const kind = stateKind(s);
    if (kind === 'missing') return `<p class="note">sample missing</p>\n<p>${esc(s.sample)}</p>`;
    if (kind === 'other') return `<p>no preview for this file kind</p>\n<p>${fileLink(from, s.sample)}</p>`;
    const title = `${e.path} ${s.name}`;
    const own = kind === 'web' ? webFrame(from, s.sample, title) : rnFrame(from, rnStory(e, s.sample), title);
    if (e.level !== 'screen') return own;
    const p = plan.get(e.path).get(s.name);
    if (p.mode === 'no-layout') return `${own}\n<p class="note">no layout</p>`;
    if (p.mode === 'composed-rn') return rnFrame(from, p.id, `${title} in ${p.layout.path}`);
    const composedFile = `composed/${e.path}/${s.name}.html`;
    if (p.mode === 'composed') return frame(relUrl(from, composedFile), `${title} in ${p.layout.path}`);
    const lframe = webFrame(from, p.lstate.sample, `${p.layout.path} ${p.lstate.name}`);
    return `<div class="pair"><div><p>${esc(p.layout.path)} (${esc(p.lstate.name)})</p>${lframe}</div><div><p>${esc(e.path)} (${esc(s.name)})</p>${own}</div></div>\n<p class="note">no slot marker</p>`;
  };

  const section = (title, items) => `<section>\n<h2>${esc(title)}</h2>\n${items.length === 0 ? '<p>none</p>' : `<ul>\n${items.join('\n')}\n</ul>`}\n</section>`;

  for (const e of entries) {
    const file = `entities/${e.path}.html`;
    const own = codesOf(model, e);
    const facts = [['level', e.level === null || e.level === undefined ? 'none' : e.level], ['path', e.path]];
    if (e.group !== null && e.group !== undefined) facts.push(['group', e.group]);
    if (e.level === 'screen' && typeof e.route === 'string') facts.push(['route', e.route]);
    if (typeof e.id === 'string') facts.push(['id', e.id]);
    const dl = `<dl>\n${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('\n')}\n<dt>passport</dt><dd>${copied(e.passport) ? fileLink(file, e.passport) : esc(e.passport)}</dd>\n</dl>`;
    let body;
    if (own.length > 0) {
      const items = model.problems.filter((p) => p.path === e.passport).map((p) => `<li>[${esc(p.code)}] ${esc(p.reason)}</li>`);
      body = `<section>\n<h2>Problems</h2>\n<ul>\n${items.join('\n')}\n</ul>\n</section>`;
    } else {
      body = `<section>\n<h2>States</h2>\n${e.states.map((s) => `<section>\n<h3>${esc(s.name)}</h3>\n${preview(e, s, file)}\n</section>`).join('\n')}\n</section>`;
    }
    const comp = model.compositionOf.get(e.path);
    const lines = (list, from) => list.map((u) => `<li>${link(from, model.byPath.get(u.path))} (${esc(u.level)})${u.note ? ` - ${esc(u.note)}` : ''}</li>`);
    const main = `<h1>${esc(e.name)}</h1>\n${dl}\n${body}\n${section('Built from', lines(comp.uses, file))}\n${section('Used in', lines(model.usedIn.get(e.path), file))}`;
    pages.set(file, page(file, `${e.path} - UI board`, tree, e.path, main));

    // the composed pages of a web screen in its layout (UI-BRD-14)
    if (e.level === 'screen' && plan.has(e.path)) {
      for (const s of e.states || []) {
        const p = plan.get(e.path).get(s.name);
        if (p.mode !== 'composed') continue;
        const composedFile = `composed/${e.path}/${s.name}.html`;
        const info = slotOf(p.layout);
        const sampleDir = path.posix.dirname(info.sample);
        const base = `${encSeg(path.posix.relative(path.posix.dirname(composedFile), `files/${sampleDir}`))}/`;
        const inner = frame(encSeg(path.posix.relative(sampleDir, s.sample)), `${e.path} ${s.name}`, `width:100%;height:${FRAME_HEIGHT}px;border:0`);
        const baseTag = `<base href="${esc(base)}">`;
        const edits = [
          { pos: info.content.start, del: info.content.end - info.content.start, ins: inner },
          { pos: info.head.pos, del: 0, ins: info.head.wrap ? `<head>${baseTag}</head>` : baseTag },
        ].sort((a, b) => b.pos - a.pos);
        let text = info.text;
        for (const ed of edits) text = text.slice(0, ed.pos) + ed.ins + text.slice(ed.pos + ed.del);
        pages.set(composedFile, text);
      }
    }
  }

  const counts = ['base', 'block', 'screen', 'layout'].map((l) => `<li>${l}: ${entries.filter((e) => e.level === l).length}</li>`);
  pages.set('index.html', page('index.html', 'UI board', tree, null, `<h1>UI board</h1>\n<p>${entries.length} entities</p>\n<ul>\n${counts.join('\n')}\n</ul>`));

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
    fs.writeFileSync(dest, fs.readFileSync(abs));
  }
  if (storybookAbs !== null) copyTree(storybookAbs, path.join(outAbs, 'storybook'));

  const out = model.problems.map((p) => `ui-board: ${p.path}: [${p.code}] ${p.reason}`);
  out.push(...[...slotLines].sort((a, b) => cmp(a[0], b[0])).map((x) => x[1]));
  out.push(`ui-board: wrote ${entries.length} entities`);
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

function main() {
  try {
    let root = process.cwd();
    let out = null;
    let storybook = null;
    let command = null;
    const argv = process.argv.slice(2);
    const value = (i, flag) => {
      if (i + 1 >= argv.length) throw new UsageError(`option ${flag} needs a directory`);
      return argv[i + 1];
    };
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--root') { root = path.resolve(value(i, a)); i++; }
      else if (a === '--out') { out = value(i, a); i++; }
      else if (a === '--storybook') { storybook = value(i, a); i++; }
      else if (a.startsWith('-')) throw new UsageError(`unknown option ${a} (known: --root <dir>, --out <dir>, --storybook <dir>)`);
      else if (command === null) command = a;
      else throw new UsageError(`unexpected argument ${a}`);
    }
    if (command !== 'build' && command !== 'stories') throw new UsageError(command === null ? 'missing command (known: build, stories)' : `unknown command ${command} (known: build, stories)`);
    if (command === 'stories' && (out !== null || storybook !== null)) throw new UsageError('the command stories takes only --root');
    if (!entities.isDirectory(root)) throw new UsageError(`--root ${root} is not a directory`);
    if (command === 'build') build(root, out, storybook);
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

if (require.main === module) main();

module.exports = { findSlot, kindOf };
