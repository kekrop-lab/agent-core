#!/usr/bin/env node
// ui-affected.cjs — which components a merge request must screenshot (the shared `stack/ui` layer).
//
// Owns: listing the merge request's changed paths, classifying each against the linkage map and the
// project config `.claude/ui-affected.json`, and printing one verdict: a component list, `full run`
// or `none`. The specification of record is the UI-AFF facts; where this file and
// that contract differ, the contract wins.
//
// Deliberately NOT here: any judgement of the linkage itself (stale declarations are the `check`
// command's business), any reading of style files, any CI wiring. The map comes from ui-linkage.cjs
// (buildMap), never from a second parser.
//
// Node core only; git is run only to list the changed paths. Run from the repository root or the application root:
//   node ui-affected.cjs --target <ref> [--root <dir>] [--map <file>] [--json]
//   node ui-affected.cjs --full [--json]
// Exit: 0 a verdict was printed (also `none` and `full run`); 1 no verdict could be reached;
// 2 usage error. Under-selection is the one failure that must never happen, so every doubt resolves
// to a wider selection.
//
// A changed path inside the `design/` subfolder of an entity (found by ui-entities.cjs, UI-ENT-1) is seeded by
// its level: a base element or a block seeds the components declaring it, a screen or a layout seeds none
// (UI-AFF-14, UI-AFF-27). Every run but --full reads the entities, so a directory of the old layout is a usage
// error (UI-ENT-6, UI-AFF-7).
//
// Project config (all keys optional arrays of paths relative to the application root), `.claude/ui-affected.json`:
//   globalBase  a change forces a full run      tokens  a change forces a full run
//   roots       extra directories that count as UI roots        ignore  declared not UI-relevant

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const linkage = require('./ui-linkage.cjs');
const entities = require('./ui-entities.cjs');
const uiRoot = require('./ui-root.cjs');

const { UsageError, cmp, normalizeRel } = linkage;
const CONFIG_REL = '.claude/ui-affected.json';
const CONFIG_KEYS = ['globalBase', 'tokens', 'roots', 'ignore'];
const TEST_FILE_RE = /\.(?:spec|test)\./;
const STORY_FILE_RE = /\.stories\./;
const SCRIPT_EXT_RE = /\.(?:ts|tsx|js|jsx)$/;
// UI-AFF-19: a change to either file moves the UI roots, the palette or the global base.
// UI-ROOT-10: the layout file counts too, as it moves every path below the application root.
const CONFIG_FILES = ['.claude/ui-linkage.json', CONFIG_REL, uiRoot.LAYOUT_FILE];

class FailError extends Error {}

// ---------------------------------------------------------------------------
// Config (UI-AFF-8, UI-AFF-9)
// ---------------------------------------------------------------------------

function loadConfig(root) {
  const cfg = { globalBase: [], tokens: [], roots: [], ignore: [] };
  const file = uiRoot.configFile(root, CONFIG_REL);
  if (!fs.existsSync(file)) return cfg;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`config: ${CONFIG_REL} is unreadable: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new UsageError(`config: ${CONFIG_REL} must be a JSON object`);
  }
  for (const key of Object.keys(raw)) {
    if (!CONFIG_KEYS.includes(key)) {
      throw new UsageError(`config: unknown key "${key}" in ${CONFIG_REL} (known: ${CONFIG_KEYS.join(', ')})`);
    }
    if (!Array.isArray(raw[key])) throw new UsageError(`config: key "${key}" must be an array of paths`);
    cfg[key] = raw[key].map((e) => {
      const r = normalizeRel(e);
      if (r.error) throw new UsageError(`config: key "${key}" entry ${JSON.stringify(e)} ${r.error}`);
      uiRoot.checkConfiguredPath(root, CONFIG_REL, key, r.path);
      return r.path;
    });
  }
  return cfg;
}

// UI-AFF-9: equal, or a directory prefix (one trailing "/" already stripped by normalizeRel). "." is
// the repository itself and matches everything. The first match in byte order, so the reason does not
// depend on the order of the config.
function matchEntry(entries, p) {
  const hits = entries.filter((e) => e === '.' || p === e || p.startsWith(e + '/')).sort(cmp);
  return hits.length > 0 ? hits[0] : null;
}

// ---------------------------------------------------------------------------
// Changed paths (UI-AFF-2)
// ---------------------------------------------------------------------------

function git(root, args) {
  const r = cp.spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new FailError(`git could not run: ${r.error.message}`);
  return r;
}

// `alsoOutside` lists more files of the repository root (a screenshot layer passes its own configuration file) that count
// as changed paths when the application lies in a subfolder (UI-ROOT-10).
function changedPaths(root, target, alsoOutside = []) {
  const inside = git(root, ['rev-parse', '--is-inside-work-tree']);
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') {
    throw new FailError(`--root ${JSON.stringify(root)} is not a git work tree`);
  }
  // --no-renames lists both sides of a rename; -z keeps spaces and non-ASCII bytes unquoted;
  // --relative makes the paths relative to --root when the root is a subdirectory of the work tree.
  const verify = git(root, ['rev-parse', '--verify', '--quiet', `${target}^{commit}`]);
  if (verify.status !== 0) throw new FailError(`target ref ${JSON.stringify(target)} cannot be resolved`);
  const diff = git(root, ['diff', '--name-only', '--no-renames', '--relative', '-z', `${target}...HEAD`]);
  if (diff.status !== 0) {
    throw new FailError(`git diff against ${JSON.stringify(target)} failed: ${diff.stderr.trim()}`);
  }
  const paths = diff.stdout.split('\0').filter((p) => p !== '');
  const repoRoot = uiRoot.repoRootOf(root);
  if (repoRoot === root) return paths;
  // UI-ROOT-10: the layout file and the two configuration files lie in the repository root, outside the application
  // root that --relative limits the listing to; a change to one of them is a configuration change (a full run),
  // listed relative to the repository root. A path of the application that is spelled like one of them is no such file.
  const outside = [...CONFIG_FILES, ...alsoOutside];
  const extra = git(repoRoot, ['diff', '--name-only', '--no-renames', '-z', `${target}...HEAD`, '--', ...outside]);
  if (extra.status !== 0) {
    throw new FailError(`git diff against ${JSON.stringify(target)} failed: ${extra.stderr.trim()}`);
  }
  return [...paths.filter((p) => !outside.includes(p)), ...extra.stdout.split('\0').filter((p) => p !== '')];
}

// ---------------------------------------------------------------------------
// Map (UI-AFF-3)
// ---------------------------------------------------------------------------

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function stringArray(v) {
  return Array.isArray(v) && v.every((s) => typeof s === 'string');
}

function loadMapFile(file) {
  let map;
  try {
    map = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`--map ${JSON.stringify(file)} is unreadable: ${e.message}`);
  }
  const bad = (why) => new UsageError(`--map ${JSON.stringify(file)} is not a linkage map: ${why}`);
  if (!isObject(map) || map.version !== 1) throw bad('expected an object with "version": 1');
  if (!isObject(map.components) || !isObject(map.elements)) throw bad('"components" and "elements" must be objects');
  for (const [p, c] of Object.entries(map.components)) {
    if (!isObject(c) || !stringArray(c.composes)) throw bad(`component ${JSON.stringify(p)} needs a "composes" array of paths`);
  }
  for (const [id, e] of Object.entries(map.elements)) {
    if (!isObject(e) || !stringArray(e.components) || !stringArray(e.styles)) {
      throw bad(`element ${JSON.stringify(id)} needs "components" and "styles" arrays of paths`);
    }
    if (e.derived !== undefined && !stringArray(e.derived)) throw bad(`element ${JSON.stringify(id)}: "derived" must be an array of element IDs`);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Classification (UI-AFF-10..17)
// ---------------------------------------------------------------------------

// Every component that composes a seed, by any chain of `composes` edges (UI-AFF-11). A visited set
// ends a cycle and lists a component once.
function closure(map, seeds) {
  const composers = new Map();
  for (const [p, c] of Object.entries(map.components)) {
    for (const child of c.composes) {
      if (!composers.has(child)) composers.set(child, []);
      composers.get(child).push(p);
    }
  }
  const seen = new Set(seeds);
  const queue = [...seeds];
  while (queue.length > 0) {
    for (const parent of composers.get(queue.shift()) || []) {
      if (!seen.has(parent)) {
        seen.add(parent);
        queue.push(parent);
      }
    }
  }
  return seen;
}

// The components of element `id` and of every element extending it, directly or through a chain
// (UI-AFF-14). A map from an older version of the linkage tool has no `derived`: that is no extension.
function componentsWithDerived(map, id) {
  const out = new Set();
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length > 0) {
    const cur = queue.shift();
    const el = map.elements[cur];
    if (!el) continue;
    for (const c of el.components) out.add(c);
    for (const d of Array.isArray(el.derived) ? el.derived : []) {
      if (!seen.has(d)) { seen.add(d); queue.push(d); }
    }
  }
  return out;
}

// The `design/` subfolder of every entity that has one: {dir, level, id}. A screen or a layout is found by its
// passport too, so a problem of another entity never hides it (UI-ENT-3).
function designDirs(entries) {
  return entries.map((e) => ({ dir: `${e.path}/design`, level: e.level, id: e.id }));
}

// UI-AFF-27: the `design/` subfolder of a screen or a layout under (or equal to) a global base entry would
// read the design files of that screen as global base, so the pair is a config error naming both.
function checkScreenDesign(cfg, dirs) {
  for (const d of dirs) {
    if (d.level !== 'screen' && d.level !== 'layout') continue;
    const hit = matchEntry(cfg.globalBase, d.dir);
    if (hit !== null) {
      throw new UsageError(`config: the design subfolder ${JSON.stringify(d.dir)} of a ${d.level} lies under the "globalBase" entry ${JSON.stringify(hit)} of ${CONFIG_REL}; the design files of a screen or a layout must never be read as global base`);
    }
  }
}

// `getGraph()` returns the import-graph queries of the one scan of this run (UI-AFF-28, UI-AFF-29);
// it is called only when a path needs it, and the scan happens once.
function select(paths, map, cfg, lcfg, tsconfigFiles, root, getGraph, entries) {
  const dirs = designDirs(entries);
  const uiRoots = [...new Set([...entries.map((e) => e.path), ...lcfg.components, ...cfg.roots])];
  const seeds = new Set();
  const reasons = new Set();

  for (const original of paths) {
    // UI-AFF-23: a generated style copy is judged as its source stylesheet, before every rule below.
    const p = original.endsWith('.inline.css') ? `${original.slice(0, -'.inline.css'.length)}.css` : original;
    // Step 1 (UI-AFF-19, UI-AFF-12, UI-AFF-13): the full-run rules come before everything, so no
    // `ignore` entry can hide a configuration file, the global base or a token.
    if (CONFIG_FILES.includes(p) || tsconfigFiles.includes(p)) { reasons.add(`${p}: configuration (${p})`); continue; }
    let hit = matchEntry(cfg.globalBase, p);
    if (hit !== null) { reasons.add(`${p}: global base (${hit})`); continue; }
    hit = matchEntry(cfg.tokens, p);
    if (hit !== null) { reasons.add(`${p}: token (${hit})`); continue; }
    // Step 2
    if (matchEntry(cfg.ignore, p) !== null) continue;

    // Step 3 (UI-AFF-10): every seed rule that matches applies and the seeds are united; a path can be
    // a component and an element's style pointer or spec file at once.
    let classified = false;
    if (Object.prototype.hasOwnProperty.call(map.components, p)) { classified = true; seeds.add(p); }
    for (const [id, el] of Object.entries(map.elements)) {
      if (el.styles.includes(p)) {
        classified = true;
        for (const c of componentsWithDerived(map, id)) seeds.add(c);
      }
    }
    // UI-AFF-14, UI-AFF-27: a path inside the `design/` subfolder of an entity. A base element or a block seeds
    // the components of that element (its passport, samples and baselines included); a screen or a layout
    // seeds no component and is never a full run, because the accessibility jobs already check every listed
    // screen. Reached only after steps 1 and 2, so a `tokens` entry still forces a full run and an `ignore`
    // entry still hides the path.
    for (const d of dirs) {
      if (p !== d.dir && !p.startsWith(`${d.dir}/`)) continue;
      if (d.level === 'screen' || d.level === 'layout') {
        classified = true;
      } else if (d.id !== null && Object.prototype.hasOwnProperty.call(map.elements, d.id)) {
        classified = true;
        for (const c of componentsWithDerived(map, d.id)) seeds.add(c);
      }
      // An element the map does not know (a map file older than the tree) is no seed and no classification, so
      // the path falls through to the UI-root rules and widens to a full run: the map cannot say what to select.
    }
    if (classified) continue;

    if (TEST_FILE_RE.test(path.posix.basename(p))) continue;
    hit = matchEntry(uiRoots, p);
    if (hit === null) continue;
    // A deleted path cannot be walked; its importers changed too and are seeded on their own (UI-AFF-30).
    const deleted = !fs.existsSync(path.join(root, ...p.split('/')));
    if (!deleted && SCRIPT_EXT_RE.test(p)) {
      // UI-AFF-28: a stories file seeds what it imports; UI-AFF-29: any other source module seeds every
      // component whose import walk reaches it. No component found is a full run: an unresolvable import
      // may hide an importer, so a walk that finds nothing proves nothing.
      const isStory = STORY_FILE_RE.test(path.posix.basename(p));
      const found = isStory ? getGraph().reachFrom(p) : getGraph().reachedBy(p);
      if (found.size > 0) { for (const c of found) seeds.add(c); continue; }
      reasons.add(isStory ? `${p}: story imports no component (${hit})` : `${p}: no component imports it (${hit})`);
      continue;
    }
    reasons.add(`${p}: unclassified under UI root (${hit})`);
  }

  if (reasons.size > 0) return { verdict: 'full', components: [], reasons: [...reasons].sort(cmp) };
  const components = [...closure(map, seeds)].sort(cmp);
  return { verdict: components.length > 0 ? 'components' : 'none', components, reasons: [] };
}

// ---------------------------------------------------------------------------
// Output (UI-AFF-5, UI-AFF-6)
// ---------------------------------------------------------------------------

function render(result, json) {
  if (json) {
    return JSON.stringify({ version: 1, verdict: result.verdict, components: result.components, reasons: result.reasons }, null, 2) + '\n';
  }
  if (result.verdict === 'full') return ['full run', ...result.reasons.map((r) => `reason: ${r}`)].join('\n') + '\n';
  if (result.verdict === 'none') return 'none\n';
  return ['components', ...result.components].join('\n') + '\n';
}

function parseArgs(argv) {
  const o = { root: process.cwd(), target: null, map: null, json: false, full: false };
  const value = (i, name) => {
    if (i + 1 >= argv.length) throw new UsageError(`option ${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') o.root = path.resolve(value(i++, a));
    else if (a === '--target') o.target = value(i++, a);
    else if (a === '--map') o.map = value(i++, a);
    else if (a === '--json') o.json = true;
    else if (a === '--full') o.full = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (!o.full) {
    if (o.target === null) throw new UsageError('option --target <ref> is required unless --full is given');
    // A ref starting with "-" would be read by git as an option.
    if (o.target === '' || o.target.startsWith('-')) throw new UsageError(`invalid --target ${JSON.stringify(o.target)}`);
  }
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in; a --map that
  // exists from the working directory is taken as written, one that does not is looked for below the application root.
  o.root = uiRoot.appRootOf(o.root);
  if (o.map !== null) o.map = uiRoot.argPath(o.root, o.map);
  return o;
}

function run(o) {
  if (o.full) return { verdict: 'full', components: [], reasons: ['--full: requested'] };
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) {
    throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  }
  const cfg = loadConfig(o.root);
  let map = null;
  let lcfg;
  let tsconfig;
  let graph = null;
  let entries;
  if (o.map !== null) {
    map = loadMapFile(o.map);
    lcfg = linkage.loadConfig(o.root);
    tsconfig = linkage.loadTsconfig(o.root, lcfg);
    // The map comes from the file, the entities from the tree: the design subfolders classify the paths.
    entries = entities.discover(o.root).entries;
  } else {
    const built = linkage.buildMap(o.root);
    if (built.malformed) throw new FailError(built.malformed.join('\n'));
    map = built.map;
    lcfg = built.cfg;
    tsconfig = built.tsconfig;
    graph = built.graph;
    entries = built.entries;
  }
  checkScreenDesign(cfg, designDirs(entries));
  // With --map the map file is not a scan of the tree, so the import graph is scanned from the working
  // tree on first need; with the built map it is the same scan the map came from.
  const getGraph = () => {
    if (graph === null) {
      graph = {};
      linkage.loadComponents(o.root, lcfg, linkage.makeResolver(o.root, tsconfig), [], graph);
    }
    return graph;
  };
  return select(changedPaths(o.root, o.target), map, cfg, lcfg, tsconfig.files, o.root, getGraph, entries);
}

function main() {
  try {
    const o = parseArgs(process.argv.slice(2));
    process.stdout.write(render(run(o), o.json));
    process.exitCode = 0;
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`ui-affected: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof FailError) {
      process.stderr.write(`ui-affected: ${e.message}\n`);
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

// Run as a script; required by the platform layers' screenshot selection, which reuses the changed-path
// listing, the config reader and the entry matcher instead of a second copy of them.
if (require.main === module) main();

module.exports = { changedPaths, loadConfig, matchEntry, FailError };
