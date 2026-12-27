// ui-story-helpers.cjs — the story helpers of ui-affected.cjs (UI-AFF-32 to UI-AFF-36, UI-AFF-47 to UI-AFF-49).
//
// Owns: which script modules of a `.storybook` directory Storybook does not load for every story, which stories import such a helper, the
// doubts about that, and what those stories stand for: components and the screens and layouts they name.
//
// Deliberately NOT here: the verdict and its output (ui-affected.cjs), a second scan of imports (the specifiers, the resolver and the
// module loads no walk can follow are those of ui-linkage.cjs) and the reading of story parameters (ui-story-parameters.cjs).
// Node core only; git is run only to list the tracked files. Under-selection is the failure that must never happen.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { builtinModules } = require('module');
const linkage = require('./ui-linkage.cjs');
const uiRoot = require('./ui-root.cjs');
const parameters = require('./ui-story-parameters.cjs');

const { cmp } = linkage;
const STORYBOOK = '.storybook';
const HELPER_EXT_RE = /\.(?:ts|tsx|js|jsx)$/;
// UI-AFF-32: the files Storybook and its test tools load by name.
const ENTRY_EXTS = ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'mtsx', 'cts', 'ctsx'];
const ENTRY_NAMES = ['main', 'preview', 'manager', 'middleware', 'config', 'addons', 'vitest.setup', 'test-runner'];
const HTML_ENTRIES = ['preview-head.html', 'preview-body.html', 'manager-head.html'];
// The files whose text can import: the scripts and the component formats that hold scripts.
const SCANNED_RE = /\.(?:[cm]?[jt]sx?|mtsx|ctsx|vue|svelte|astro|mdx)$/;
// UI-AFF-48: a stories file is `*.stories.*` with an extension Storybook can load as a story.
const STORY_RE = /\.stories\.(?:[^/]*\.)?(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|mdx|vue|svelte|astro)$/;
const TEST_RE = /\.(?:spec|test)\./;

const inStorybook = (rel) => rel.split('/').slice(0, -1).includes(STORYBOOK);
const base = (rel) => path.posix.basename(rel);

// The text without the comments that start a line: an unresolved specifier found only in one of them is none (UI-AFF-36). A comment behind
// code is not told apart, so it widens.
function withoutLineComments(text) {
  const out = [];
  let inBlock = false;
  for (let line of text.split('\n')) {
    if (inBlock) {
      const end = line.indexOf('*/');
      if (end === -1) continue;
      line = line.slice(end + 2);
      inBlock = false;
    }
    const t = line.trim();
    if (t.startsWith('//')) continue;
    if (t.startsWith('/*')) {
      const end = t.indexOf('*/', 2);
      if (end === -1) { inBlock = true; continue; }
      line = t.slice(end + 2);
    }
    out.push(line);
  }
  return out.join('\n');
}

// Every [quote, text] between two equal quotes of a line: a superset of the string literals, so an apostrophe in a comment hides none.
function quotedTexts(text) {
  const out = new Map();
  for (const line of text.split('\n')) {
    for (const q of ['\'', '"', '`']) {
      for (let i = line.indexOf(q); i !== -1; ) {
        const j = line.indexOf(q, i + 1);
        if (j === -1) break;
        if (j - i > 1 && j - i < 300) out.set(`${q}${line.slice(i + 1, j)}`, [q, line.slice(i + 1, j)]);
        i = j;
      }
    }
  }
  return out.values();
}

// The text behind a leading template substitution, braces counted; the text itself when it does not start with one.
function behindSubstitution(s) {
  if (!s.startsWith('${')) return s;
  let depth = 0;
  for (let i = 1; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return s[i + 1] === '/' ? s.slice(i + 1) : s;
  }
  return s;
}

// The tracked files of the repository and its symbolic links.
function lsFiles(dir) {
  const r = cp.spawnSync('git', ['-C', dir, 'ls-files', '-s', '-z'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`git ls-files failed in ${dir}: ${r.error ? r.error.message : r.stderr.trim()}`);
  const files = [];
  const links = [];
  for (const entry of r.stdout.split('\0')) {
    if (entry === '') continue;
    const tab = entry.indexOf('\t');
    const name = entry.slice(tab + 1);
    if (entry.startsWith('120000 ')) links.push(name);
    else files.push(name);
  }
  return { files: [...new Set(files)], links };
}

// The analysis of the helpers of one run. `ctx`: {root (the application root), lcfg, tsconfig, map, entries, getGraph, componentsOf(id)}.
// Every path inside is relative to the repository root, as an entry file of the application may import from outside the application root.
function createHelpers(ctx) {
  const repo = uiRoot.repoRootOf(ctx.root);
  const prefix = repo === ctx.root ? '' : `${path.relative(repo, ctx.root).split(path.sep).join('/')}/`;
  const abs = (rel) => path.join(repo, ...rel.split('/'));
  const appRel = (rel) => (prefix === '' ? rel : path.posix.relative(prefix, rel));
  const shifted = (p) => (p === null ? null : path.posix.normalize(`${prefix}${p}`));
  const resolve = linkage.makeResolver(repo, {
    baseUrl: shifted(ctx.tsconfig.baseUrl),
    patterns: ctx.tsconfig.patterns.map((p) => Object.assign({}, p, { targets: p.targets.map(shifted) })),
  });
  const isFile = (rel) => resolve.isFile(rel);
  // Each text is read once per run: the walks, the string literals and the parameters look at the same files.
  const texts = new Map();
  const read = (rel) => {
    let text = texts.get(rel);
    if (text === undefined) {
      try { text = fs.readFileSync(abs(rel), 'utf8'); } catch (_) { text = ''; }
      texts.set(rel, text);
    }
    return text;
  };

  let declared = null;
  const isDeclared = (spec) => {
    if (spec.startsWith('node:')) return true;
    const parts = spec.split('/');
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    if (builtinModules.includes(name)) return true;
    if (declared === null) {
      declared = new Set();
      for (const json of resolve.manifests()) {
        for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
          for (const dep of Object.keys(json[key] || {})) declared.add(dep);
        }
      }
    }
    return declared.has(name);
  };

  // {targets, unresolved} of one file, once per run.
  const cache = new Map();
  const info = (file) => {
    let r = cache.get(file);
    if (r !== undefined) return r;
    r = { targets: [], unresolved: [] };
    cache.set(file, r);
    if (!SCANNED_RE.test(file)) return r;
    const text = read(file);
    const targets = new Set();
    for (const load of linkage.nonLiteralLoads(text)) r.unresolved.push(load);
    let live = null;
    for (const spec of linkage.specifiersOf(text)) {
      let target = resolve(file, spec === '.' || spec === '..' ? `${spec}/index` : spec);
      let lost = false;
      if (target === null) {
        if (resolve.unresolvable(file, spec)) lost = true;
        else {
          const w = resolve.workspace(spec);
          if (w.kind === 'file') target = w.file;
          else lost = w.kind === 'unresolvable' || !isDeclared(spec);
        }
      }
      if (lost) {
        if (live === null) live = new Set(linkage.specifiersOf(withoutLineComments(text)));
        if (live.has(spec)) r.unresolved.push(spec);
      }
      if (target !== null) targets.add(target);
    }
    r.targets = [...targets];
    return r;
  };

  const walk = (starts, more) => {
    const seen = new Set(starts);
    const queue = [...starts];
    while (queue.length > 0) {
      const from = queue.shift();
      for (const t of more === undefined ? info(from).targets : [...info(from).targets, ...more(from)]) {
        if (!seen.has(t)) { seen.add(t); queue.push(t); }
      }
    }
    return seen;
  };

  const folderFiles = (rel, out) => {
    for (const e of fs.readdirSync(abs(rel), { withFileTypes: true })) {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== 'node_modules') folderFiles(child, out); } else out.push(child);
    }
  };
  // What a path, taken from the folder of a script, names: its file, else the files of the `.storybook` folder, else nothing.
  const named = (from, literal) => {
    const p = path.posix.normalize(path.posix.join(from, literal)).replace(/\/+$/, '');
    if (p === '.' || p === '..' || p.startsWith('../')) return [];
    const stem = /\.(?:js|jsx|mjs|cjs)$/.test(p) ? p.replace(/\.[^.]+$/, '') : null;
    const hit = [p, ...(stem === null ? [] : [`${stem}.ts`, `${stem}.tsx`]), ...['ts', 'tsx', 'js', 'jsx'].map((x) => `${p}.${x}`)].find(isFile);
    if (hit !== undefined) return [hit];
    const out = [];
    if (!inStorybook(p)) return out;
    try { folderFiles(p, out); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR' && e.code !== 'ENAMETOOLONG' && e.code !== 'EINVAL') throw e; }
    return out;
  };
  // UI-AFF-33, UI-AFF-49: the files that the strings of a script name; a template that cannot be told is kept in `lostTemplates`.
  const lostTemplates = new Map();
  // `text` is what is searched for strings, the whole file when a caller does not leave parts of it out
  const namedByStrings = (file, text) => {
    if (!SCANNED_RE.test(file)) return [];
    const out = [];
    const from = path.posix.dirname(file);
    for (const [quote, raw] of quotedTexts(text === undefined ? read(file) : text)) {
      // a leading slash, alone or behind a substitution, is read from the folder of the script (joining does that; a slash alone names nothing)
      const literal = behindSubstitution(raw);
      if (literal === '' || literal === '/' || literal === '.' || literal === './' || literal.includes('\0')) continue;
      const at = literal.indexOf('${');
      if (at === -1) { out.push(...named(from, literal)); continue; }
      const fixed = literal.slice(0, at);
      let hit = fixed === '' || fixed === '.' || fixed === './' ? [] : named(from, fixed);
      const folder = fixed.slice(0, fixed.lastIndexOf('/') + 1);
      if (hit.length === 0 && folder !== '' && folder !== './') hit = named(from, folder);
      out.push(...hit);
      // the text starts a path (`./`, `../`, `/`), points into a `.storybook` directory and names nothing there
      if (hit.length === 0 && quote === '`' && /^\.{0,2}\//.test(literal) && inStorybook(`${path.posix.normalize(path.posix.join(from, folder))}/x`)) {
        if (!lostTemplates.has(file)) lostTemplates.set(file, new Set());
        lostTemplates.get(file).add(`\`${raw}\``);
      }
    }
    return out;
  };

  const storybookDirOf = (rel) => {
    const parts = rel.split('/');
    const at = parts.lastIndexOf(STORYBOOK);
    return at === -1 || at === parts.length - 1 ? null : parts.slice(0, at + 1).join('/');
  };
  const hasMain = (dir) => ENTRY_EXTS.some((x) => isFile(`${dir}/main.${x}`));

  let listed = null;
  const listing = () => (listed === null ? (listed = lsFiles(repo)) : listed);
  const trackedFiles = () => listing().files;

  // What the entry files of every `.storybook` directory reach, and the directories whose HTML entry may load any module.
  let entry = null;
  const entryReach = (dir) => {
    if (entry === null) {
      const dirs = new Set([dir]);
      for (const f of trackedFiles()) {
        const d = storybookDirOf(f);
        if (d !== null) dirs.add(d);
      }
      const starts = [];
      const open = new Set();
      for (const d of dirs) {
        if (!hasMain(d)) continue;
        for (const name of ENTRY_NAMES) for (const x of ENTRY_EXTS) if (isFile(`${d}/${name}.${x}`)) starts.push(`${d}/${name}.${x}`);
        if (HTML_ENTRIES.some((h) => /<script\b/i.test(read(`${d}/${h}`)))) open.add(d);
      }
      entry = { files: walk(starts, namedByStrings), open };
    }
    return entry;
  };

  // Every tracked stories file of the repository, with the files of its walk.
  let stories = null;
  const storyWalks = () => {
    if (stories === null) {
      stories = trackedFiles().filter((f) => STORY_RE.test(base(f)) && isFile(f)).sort(cmp)
        .map((file) => ({ file, walk: HELPER_EXT_RE.test(file) ? walk([file]) : new Set([file]) }));
    }
    return stories;
  };

  // UI-AFF-36: the first load of the walks of the entry files and of every stories file that cannot be followed.
  let lostLoad;
  const unfollowed = (dir) => {
    if (lostLoad === undefined) {
      const files = new Set(entryReach(dir).files);
      for (const s of storyWalks()) for (const f of s.walk) files.add(f);
      const all = [];
      for (const f of files) for (const load of [...info(f).unresolved, ...(lostTemplates.get(f) || [])]) all.push(`${appRel(f)}: ${load}`);
      lostLoad = all.sort(cmp)[0] || null;
    }
    return lostLoad;
  };

  let importers = null;
  const importersOf = (file) => {
    if (importers === null) {
      importers = new Map();
      for (const from of trackedFiles()) {
        if (!SCANNED_RE.test(from)) continue;
        for (const t of info(from).targets) {
          if (!importers.has(t)) importers.set(t, []);
          importers.get(t).push(from);
        }
      }
    }
    return importers.get(file) || [];
  };
  const orphanAbove = (helper) => {
    const orphans = [];
    const seen = new Set([helper]);
    const queue = [helper];
    while (queue.length > 0) {
      for (const from of importersOf(queue.shift())) {
        if (seen.has(from) || STORY_RE.test(base(from)) || TEST_RE.test(base(from))) continue;
        seen.add(from);
        if (importersOf(from).length === 0) orphans.push(from);
        else queue.push(from);
      }
    }
    return orphans.sort(cmp)[0] || null;
  };

  // UI-AFF-48: a tracked symbolic link in a `.storybook` directory or pointing into one; an import through it is not followed.
  const linkedIn = (link) => {
    if (inStorybook(link)) return true;
    // without symbolic link support git writes the target as the text of a file
    let target;
    try { target = fs.readlinkSync(abs(link)); } catch (_) { target = read(link); }
    const to = path.isAbsolute(target) ? path.relative(repo, target) : path.posix.join(path.posix.dirname(link), target);
    return `${path.posix.normalize(to.split(path.sep).join('/'))}/`.split('/').includes(STORYBOOK);
  };

  const analyses = new Map();
  const analysisOf = (file) => {
    if (!analyses.has(file)) analyses.set(file, parameters.analyze(read(file)));
    return analyses.get(file);
  };
  const mentions = new Map();
  const writesStoryParameters = (file) => {
    if (!mentions.has(file)) {
      let r = false;
      if (SCANNED_RE.test(file) && /\bparameters\b/.test(read(file))) {
        const a = analysisOf(file);
        if (a === null) r = true;
        else r = STORY_RE.test(base(file)) || inStorybook(file) ? a.writes.length + a.assigns.length + a.escapes > 0 : parameters.namesStoryKeys(a);
      }
      mentions.set(file, r);
    }
    return mentions.get(file);
  };
  const screenPaths = new Set(ctx.entries.filter((e) => e.level === 'screen' || e.level === 'layout').map((e) => e.path));

  // UI-AFF-35: {ds, screen} of a readable stories file, else null.
  const seedsMemo = new Map();
  const readable = (story) => {
    if (seedsMemo.has(story.file)) return seedsMemo.get(story.file);
    let r = read(story.file).includes('parameters') ? parameters.ownParameters(analysisOf(story.file)) : null;
    if (r !== null && (!r.ds.every((id) => Object.prototype.hasOwnProperty.call(ctx.map.elements, id)) || !r.screen.every((p) => screenPaths.has(p)))) r = null;
    if (r !== null && [...story.walk].some((f) => f !== story.file && writesStoryParameters(f))) r = null;
    seedsMemo.set(story.file, r);
    return r;
  };

  // UI-AFF-32: whether the changed script `p` (relative to the application root, existing, under a global base entry) is a story helper.
  const isHelper = (p) => {
    const file = `${prefix}${p}`;
    if (!HELPER_EXT_RE.test(p) || !isFile(file)) return false;
    const dir = storybookDirOf(file);
    if (dir === null || !hasMain(dir)) return false;
    const reach = entryReach(dir);
    return !reach.open.has(dir) && !reach.files.has(file);
  };

  // UI-AFF-34, UI-AFF-36: {reason: <why>} or {components: [paths], screens: [entity paths]} of a story helper; `entryName` is the matching
  // `globalBase` entry.
  const seedsOf = (p, entryName) => {
    const file = `${prefix}${p}`;
    const lost = unfollowed(storybookDirOf(file));
    if (lost !== null) return { reason: `unfollowed load (${lost})` };
    const all = storyWalks();
    const unwalked = all.find((s) => !HELPER_EXT_RE.test(s.file));
    if (unwalked !== undefined) return { reason: `unreadable stories file (${appRel(unwalked.file)})` };
    const link = listing().links.filter(linkedIn).sort(cmp)[0];
    if (link !== undefined) return { reason: `symbolic link (${appRel(link)})` };
    const mine = all.filter((s) => s.walk.has(file));
    const outside = mine.find((s) => !s.file.startsWith(prefix));
    if (outside !== undefined) return { reason: `story outside the application root (${outside.file})` };
    const orphan = orphanAbove(file);
    if (orphan !== null) return { reason: `imported outside the stories (${appRel(orphan)})` };
    const components = new Set();
    const screens = new Set();
    let bare = null;
    let empty = null;
    for (const story of mine) {
      const seeds = readable(story);
      if (seeds !== null) {
        for (const id of [...seeds.ds].sort(cmp)) {
          const found = ctx.componentsOf(id);
          // the doubt is about the element's own components, whatever those extending it have (UI-AFF-35)
          if (ctx.map.elements[id].components.length === 0 && bare === null) bare = `${appRel(story.file)}: ${id}`;
          for (const c of found) components.add(c);
        }
        for (const s of seeds.screen) screens.add(s);
        continue;
      }
      const reached = ctx.getGraph().reachFrom(appRel(story.file));
      if (reached.size === 0 && empty === null) empty = appRel(story.file);
      for (const c of reached) components.add(c);
      for (const f of story.walk) {
        const rel = appRel(f);
        for (const s of screenPaths) if (rel.startsWith(`${s}/`)) screens.add(s);
      }
    }
    if (bare !== null) return { reason: `element with no component (${bare})` };
    if (empty !== null) return { reason: `story gives no component (${empty})` };
    if (mine.length === 0) return { reason: `no story imports it (${entryName})` };
    return { components: [...components], screens: [...screens] };
  };

  // The one scan of the repository that the screen walk (ui-screen-walk.cjs) reads too: the same resolver, loads, links and story readers.
  const shared = { repo, prefix, read, isFile, appRel, resolve, info, walk, namedByStrings, lostTemplates, listing, readable };

  return { isHelper, seedsOf, shared };
}

module.exports = { createHelpers, quotedTexts };
