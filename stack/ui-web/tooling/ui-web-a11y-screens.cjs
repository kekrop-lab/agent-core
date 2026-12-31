#!/usr/bin/env node
// ui-web-a11y-screens.cjs — which listed application screens a run of the web accessibility jobs selects (UI-WA-90 to
// UI-WA-96), the job log lines that say so, and the files that reach a linked entry, for the key of its kept result (UI-WA-110).
//
// Owns: the link of an entry of `screens` to its screen entities (the passport routes, or the key `entities`) and the
// doubts that make a merge request select every screen. Deliberately NOT here: the selection itself. What the change
// reaches is the `screen` and `layout` lines of the run's `select`; the source tree is not judged a second time.
// Leaving a screen out that the change reaches is the one failure that must never happen, so every doubt selects.
//
//   node ui-web-a11y-screens.cjs --select <file> --out <file> [--target <ref>] [--root <dir>]
//
// <file> of --select is the output of `select`; --out receives the ids of the selected screens, one per line. Without
// --target (a push to the default branch, the release run) every listed screen is selected.
// Exit: 0 the list was written; 1 git gave no changed paths; 2 usage error or bad config. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const affected = require('../../ui/tooling/ui-affected.cjs');
const entities = require('../../ui/tooling/ui-entities.cjs');
const linkage = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { statesOf } = require('../../ui/tooling/ui-screens.cjs');
const { createFileSelection } = require('../../ui/tooling/ui-screenshots-core.cjs');
const { CONFIG_REL, ConfigError, loadConfig } = require('./ui-web-config.cjs');
const sourceMaps = require('../../ui/tooling/ui-source-maps.cjs');

const { cmp } = linkage;
const TEST_FILE_RE = /\.(?:spec|test)\./;
const STORYBOOK_DIRS = ['.storybook', '.rnstorybook'];
const DOCS_CONFIG = '.claude/docs-facts.json';
const DESIGN_CONFIG = '.claude/ui-design.json';

// ---------------------------------------------------------------------------
// The link of an entry (UI-WA-90 to UI-WA-92)
// ---------------------------------------------------------------------------

// A route as segments. `exact` is false when a segment has a construct that is not read; `head` then holds the
// segments before the first one. The fallback route `*` or `**` is null: it shows what no other route takes.
function readRoute(route) {
  let text = route.startsWith('/') ? route.slice(1) : route;
  if (text === '*' || text === '**') return null;
  // A "?" is a query only when plain text follows it; else it marks an optional segment.
  const q = /\?[^/()[\]{}*]+$/.exec(text);
  if (q !== null) text = text.slice(0, q.index);
  if (text.endsWith('/')) text = text.slice(0, -1);
  const all = text === '' ? [] : text.split('/');
  const at = all.findIndex((s) => !/^:\w+$/.test(s) && /[:*?()[\]{}<>|$+^\\#]/.test(s));
  return { head: at < 0 ? all : all.slice(0, at), exact: at < 0 };
}

// The segments of an entry path, or null when its fragment routes it (`#/…`, `#!…`).
function pathSegments(value) {
  const hash = value.indexOf('#');
  if (hash >= 0 && /^[/!]/.test(value.slice(hash + 1))) return null;
  let p = hash < 0 ? value : value.slice(0, hash);
  const q = p.indexOf('?');
  if (q >= 0) p = p.slice(0, q);
  if (p.endsWith('/')) p = p.slice(0, -1);
  p = p.slice(1);
  return p === '' ? [] : p.split('/');
}

const fits = (head, segments) => head.every((s, i) => (s.startsWith(':') ? segments[i] !== '' && segments[i] !== undefined : segments[i] === s));

// The one screen entity whose route matches the path, or {count: 'no'|'more than one'}.
function screenOfPath(value, screens) {
  const segments = pathSegments(value);
  if (segments === null) return { count: 'no' };
  const found = [];
  for (const screen of screens) {
    if (screen.route === undefined) return { count: 'more than one' };
    const route = readRoute(screen.route);
    if (route === null || !fits(route.head, segments)) continue;
    // what may show it through a construct that is not read
    if (!route.exact) return { count: 'more than one' };
    if (route.head.length === segments.length) found.push(screen.path);
  }
  if (found.length === 1) return { entity: found[0] };
  return { count: found.length === 0 ? 'no' : 'more than one' };
}

// {entities: [paths]} of a linked entry, else {reason}. `screens` are the screen entities of the project.
function linkOf(entry, screens) {
  if (entry.entities !== undefined) {
    const unknown = entry.entities.find((e) => !screens.some((s) => s.path === e));
    return unknown === undefined ? { entities: entry.entities } : { reason: `the value of "entities" ${JSON.stringify(unknown)} is no screen` };
  }
  const states = statesOf(entry);
  if (entry.setup !== undefined || states.some((s) => s.steps.length > 0)) return { reason: 'it has steps or setup' };
  const out = [];
  for (const state of states) {
    const hit = screenOfPath(state.path, screens);
    if (hit.entity === undefined) return { reason: `the path ${state.path} matches ${hit.count} screen` };
    out.push(hit.entity);
  }
  return { entities: out };
}

// ---------------------------------------------------------------------------
// What the selection does not account for (UI-WA-94)
// ---------------------------------------------------------------------------

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return e.code === 'ENOENT' ? {} : null; }
}

// The relative path a key of a project config names, `fallback` without the key, null when the file cannot say.
function configured(root, rel, key, fallback) {
  const json = readJson(uiRoot.configFile(root, rel));
  if (json === null) return null;
  const r = linkage.normalizeRel(json[key] === undefined ? fallback : json[key]);
  return r.error || r.path === '.' ? null : r.path;
}

// The paths of the merge request, relative to the repository root: those outside the application root too, which the
// listing of the selection leaves out (UI-AFF-2).
function changedPaths(repoRoot, target) {
  const r = cp.spawnSync('git', ['-C', repoRoot, 'diff', '--name-only', '--no-renames', '--relative', '--ignore-submodules=none', '-z', `${target}...HEAD`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new affected.FailError(`git diff against ${JSON.stringify(target)} failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  // UI-WEB-699, UI-WA-94: a layer config file whose change is its source-map switch alone is no changed path.
  return sourceMaps.withoutSwitchChanges(repoRoot, target, r.stdout.split('\0').filter((p) => p !== ''));
}

// What a changed path is to the selection: (path relative to the repository root) -> null when the selection accounts for it, else the
// path as written in messages: it may change the application without the selection saying so.
function accounting(root, entries) {
  const repoRoot = uiRoot.repoRootOf(root);
  const below = repoRoot === root ? '' : `${path.relative(repoRoot, root).split(path.sep).join('/')}/`;
  const cfg = affected.loadConfig(root);
  const uiRoots = [...entries.map((e) => e.path), ...linkage.loadConfig(root).components, ...cfg.roots];
  const lock = configured(root, DOCS_CONFIG, 'lockPath', 'docs/facts.lock');
  const design = configured(root, DESIGN_CONFIG, 'designDir', 'design');
  const unaccounted = (p) => {
    const parts = p.split('/');
    const name = parts[parts.length - 1];
    if (name.endsWith('.md') || TEST_FILE_RE.test(name) || p === lock || parts.slice(0, -1).some((s) => STORYBOOK_DIRS.includes(s))) return null;
    if (!p.startsWith(below)) return p;
    const rel = p.slice(below.length);
    if (affected.matchEntry(uiRoots, rel) !== null || affected.matchEntry(cfg.ignore, rel) !== null) return null;
    if (design !== null && rel.startsWith(`${design}/`)) return null;
    return rel;
  };
  return { unaccounted, below };
}

// Whether a layout of the selection is one that no screen passport names, so the screens it shows are not known.
const unnamedLayout = (layout, screenEntities) => !screenEntities.some((s) => s.layout === path.posix.basename(layout));

// ---------------------------------------------------------------------------
// The run (UI-WA-93, UI-WA-96)
// ---------------------------------------------------------------------------

// {ids: the screens to scan, lines: the job log lines}. `select` is the text of the run's `select`; `target` is null
// outside a merge request run.
function choose(root, { screens, select, target }) {
  const lines = [];
  let scanned = screens;
  if (target !== null) {
    const entries = entities.discover(root).entries;
    const screenEntities = entries.filter((e) => e.level === 'screen');
    const selected = new Set();
    const layouts = [];
    for (const line of select.split(/\r?\n/)) {
      const m = /^(screen|layout) (.+)$/.exec(line);
      if (m === null) continue;
      if (m[1] === 'screen') selected.add(m[2]);
      else layouts.push(m[2]);
    }
    const links = screens.map((s) => ({ screen: s, link: linkOf(s, screenEntities) }));
    for (const { screen, link } of links) if (link.reason !== undefined) lines.push(`ui-web-a11y: screen ${screen.id} always selected: ${link.reason}`);
    const { unaccounted } = accounting(root, entries);
    const doubts = changedPaths(uiRoot.repoRootOf(root), target).map(unaccounted).filter((p) => p !== null).map((p) => [p, `${p} is not accounted for by the selection`]);
    for (const p of layouts) if (unnamedLayout(p, screenEntities)) doubts.push([p, `layout ${p} is named by no screen passport`]);
    if (doubts.length > 0) lines.push(`ui-web-a11y: every listed screen selected: ${doubts.sort((a, b) => cmp(a[0], b[0]))[0][1]}`);
    else scanned = links.filter(({ link }) => link.reason !== undefined || link.entities.some((e) => selected.has(e))).map(({ screen }) => screen);
  }
  const ids = scanned.map((s) => s.id);
  const left = screens.filter((s) => !scanned.includes(s));
  lines.push(`ui-web-a11y: screens: ${ids.length} of ${screens.length} selected, ${left.length} left out`);
  for (const s of left) lines.push(`ui-web-a11y: screen ${s.id} left out`);
  return { ids, lines };
}

// ---------------------------------------------------------------------------
// The files that reach an entry (UI-WA-110)
// ---------------------------------------------------------------------------

// `files` is the source tree, repository-relative. Returns one {screen, entities, files, reason} per entry of `screens`: a linked entry
// has the files whose change of content selects it, and every file the selection does not account for; `files` is null, with the reason,
// for an entry that holds the whole tree. The answer is that of the selection for each file alone, with no second closure.
function reach(root, { screens, files }) {
  const entries = entities.discover(root).entries;
  const screenEntities = entries.filter((e) => e.level === 'screen');
  const links = screens.map((screen) => ({ screen, ...linkOf(screen, screenEntities) }));
  const whole = (reason) => links.map((l) => ({ screen: l.screen, entities: l.entities || null, files: null, reason: l.reason === undefined ? reason : l.reason }));
  if (links.every((l) => l.reason !== undefined)) return whole(null);
  try {
    const { unaccounted, below } = accounting(root, entries);
    const select = createFileSelection({ configRel: CONFIG_REL }, root);
    const layoutPaths = new Set(entries.filter((e) => e.level === 'layout').map((e) => e.path));
    const everyEntry = [];
    const byEntity = new Map();
    for (const file of files) {
      if (unaccounted(file) !== null) { everyEntry.push(file); continue; }
      const selected = select(file.slice(below.length));
      if (selected.all || [...selected.screens].some((p) => layoutPaths.has(p) && unnamedLayout(p, screenEntities))) {
        everyEntry.push(file);
        continue;
      }
      for (const entity of selected.screens) {
        if (!byEntity.has(entity)) byEntity.set(entity, []);
        byEntity.get(entity).push(file);
      }
    }
    return links.map((l) => (l.reason !== undefined ? { screen: l.screen, entities: null, files: null, reason: l.reason }
      : { screen: l.screen, entities: l.entities, files: [...new Set([...everyEntry, ...l.entities.flatMap((e) => byEntity.get(e) || [])])], reason: null }));
  } catch (e) {
    return whole(`the selection cannot tell what reaches it: ${String(e.message).split('\n')[0]}`);
  }
}

function parseArgs(argv) {
  const o = { root: process.cwd(), select: null, out: null, target: null };
  for (let i = 0; i < argv.length; i += 2) {
    const key = ['--root', '--select', '--out', '--target'].includes(argv[i]) ? argv[i].slice(2) : null;
    if (key === null) throw new linkage.UsageError(`unknown argument ${JSON.stringify(argv[i])}`);
    if (i + 1 >= argv.length) throw new linkage.UsageError(`option ${argv[i]} needs a value`);
    o[key] = argv[i + 1];
  }
  if (o.select === null || o.out === null) throw new linkage.UsageError('--select <file> and --out <file> are required');
  // A ref starting with "-" would be read by git as an option.
  if (o.target !== null && (o.target === '' || o.target.startsWith('-'))) throw new linkage.UsageError(`invalid --target ${JSON.stringify(o.target)}`);
  o.root = uiRoot.appRootOf(path.resolve(o.root));
  return o;
}

function main() {
  try {
    const o = parseArgs(process.argv.slice(2));
    const result = choose(o.root, { screens: loadConfig(o.root).screens, select: fs.readFileSync(uiRoot.argPath(o.root, o.select), 'utf8'), target: o.target });
    fs.writeFileSync(uiRoot.argPath(o.root, o.out), result.ids.map((id) => `${id}\n`).join(''));
    process.stdout.write(result.lines.map((l) => `${l}\n`).join(''));
  } catch (e) {
    if (e instanceof ConfigError || e instanceof linkage.UsageError) process.exitCode = 2;
    else if (e instanceof affected.FailError) process.exitCode = 1;
    else throw e;
    process.stderr.write(`ui-web-a11y: ${e.message}\n`);
  }
}

if (require.main === module) main();

module.exports = { choose, linkOf, reach };
