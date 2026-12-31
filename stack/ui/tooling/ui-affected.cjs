#!/usr/bin/env node
// ui-affected.cjs — which components a merge request must screenshot (the shared `stack/ui` layer).
//
// Owns: listing the merge request's changed paths, classifying each against the linkage map and the
// project config `.claude/ui-affected.json`, and printing one verdict: a component list (with the screens and
// layouts it names, UI-AFF-37), `full run` or `none`. The specification of record is the UI-AFF facts; where this file and
// that contract differ, the contract wins.
//
// Deliberately NOT here: any judgement of the linkage itself (stale declarations are the `check`
// command's business), any reading of style files, any CI wiring. The map comes from ui-linkage.cjs
// (buildMap), never from a second parser. A story helper (UI-AFF-32) is judged by ui-story-helpers.cjs,
// and the screens a changed script reaches (UI-AFF-38) by ui-screen-walk.cjs.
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
const { withoutSwitchChanges } = require('./ui-source-maps.cjs');
const { createHelpers } = require('./ui-story-helpers.cjs');
const { createScreenWalk } = require('./ui-screen-walk.cjs');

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
  // UI-WEB-699: a layer config file whose change is its source-map switch alone is no changed path of any selection.
  if (repoRoot === root) return withoutSwitchChanges(root, target, paths);
  // UI-ROOT-10: the layout file and the two configuration files lie in the repository root, outside the application
  // root that --relative limits the listing to; a change to one of them is a configuration change (a full run),
  // listed relative to the repository root. A path of the application that is spelled like one of them is no such file.
  const outside = [...CONFIG_FILES, ...alsoOutside];
  const extra = git(repoRoot, ['diff', '--name-only', '--no-renames', '-z', `${target}...HEAD`, '--', ...outside]);
  if (extra.status !== 0) {
    throw new FailError(`git diff against ${JSON.stringify(target)} failed: ${extra.stderr.trim()}`);
  }
  return [...paths.filter((p) => !outside.includes(p)), ...withoutSwitchChanges(repoRoot, target, extra.stdout.split('\0').filter((p) => p !== ''))];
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
// it is called only when a path needs it, and the scan happens once. `memo` keeps what one walk over the tree found, for a caller that
// selects many times over the same tree.
function select(paths, map, cfg, lcfg, tsconfig, root, getGraph, entries, memo = {}) {
  const dirs = designDirs(entries);
  const uiRoots = [...new Set([...entries.map((e) => e.path), ...lcfg.components, ...cfg.roots])];
  const seeds = new Set();
  const reasons = new Set();
  // UI-AFF-37: the one place that seeds a screen or a layout; no composition closure applies to it.
  const levels = new Map(entries.map((e) => [e.path, e.level]));
  const screens = new Set();
  const seedScreen = (entity) => screens.add(entity);
  const storyHelpers = () => {
    if (memo.helpers === undefined) memo.helpers = createHelpers({ root, lcfg, tsconfig, map, entries, getGraph, componentsOf: (id) => componentsWithDerived(map, id) });
    return memo.helpers;
  };
  // UI-AFF-38: one walk over one graph for every changed file of the run.
  const screenWalk = () => {
    if (memo.walker === undefined) memo.walker = createScreenWalk({ shared: storyHelpers().shared, map, entries, uiRoots, tsconfig, getGraph, componentsOf: (id) => componentsWithDerived(map, id) });
    return memo.walker;
  };
  const nothing = new Set();

  // UI-AFF-29, UI-AFF-39, UI-AFF-46: what the script `s` seeds and names; `p` is the changed path the reason names (the script itself,
  // or a template it loads), `given` says a seed rule already gave an element.
  const judge = (s, p, hit, given) => {
    const reached = Object.prototype.hasOwnProperty.call(map.components, s) ? [s] : [...getGraph().reachedBy(s)];
    for (const c of reached) seeds.add(c);
    const found = screenWalk().of(s);
    for (const c of [...found.components, ...found.stories]) seeds.add(c);
    for (const x of found.screens) seedScreen(x);
    const above = reached.length > 0 || found.components.size > 0;
    if (found.doubt !== null) {
      // a component reaches the file: every doubt but a Storybook entry names every screen and layout instead
      if (!found.doubt.always && above) for (const x of screenWalk().everyScreen) seedScreen(x);
      else reasons.add(`${p}: ${found.doubt.why}`);
      return;
    }
    if (given || above || found.stories.size > 0 || found.screens.size > 0) return;
    if (found.dead) nothing.add(p);
    else reasons.add(`${p}: no component imports it (${hit})`);
  };
  const exists = (p) => fs.existsSync(path.join(root, ...p.split('/')));
  // UI-AFF-38: the changed scripts the screen walk starts at.
  const walkable = (p) => SCRIPT_EXT_RE.test(p) && !TEST_FILE_RE.test(path.posix.basename(p)) && !STORY_FILE_RE.test(path.posix.basename(p))
    && !dirs.some((d) => p.startsWith(`${d.dir}/`)) && matchEntry(uiRoots, p) !== null && exists(p);

  for (const original of paths) {
    // UI-AFF-23: a generated style copy is judged as its source stylesheet, before every rule below.
    const p = original.endsWith('.inline.css') ? `${original.slice(0, -'.inline.css'.length)}.css` : original;
    // Step 1 (UI-AFF-19, UI-AFF-12, UI-AFF-13): the full-run rules come before everything, so no
    // `ignore` entry can hide a configuration file, the global base or a token.
    if (CONFIG_FILES.includes(p) || tsconfig.files.includes(p)) { reasons.add(`${p}: configuration (${p})`); continue; }
    let hit = matchEntry(cfg.globalBase, p);
    const token = matchEntry(cfg.tokens, p);
    // UI-AFF-12: a test file is judged as if no global base entry matched it, and a story helper selects what the stories that import it
    // stand for; both only when no other rule of this step matches, and no `ignore` entry hides a helper.
    if (hit !== null && !TEST_FILE_RE.test(path.posix.basename(p))) {
      if (token !== null || !storyHelpers().isHelper(p)) { reasons.add(`${p}: global base (${hit})`); continue; }
      const found = storyHelpers().seedsOf(p, hit);
      if (found.reason !== undefined) { reasons.add(`${p}: ${found.reason}`); continue; }
      for (const c of found.components) seeds.add(c);
      for (const s of found.screens) seedScreen(s);
      continue;
    }
    if (token !== null) { reasons.add(`${p}: token (${token})`); continue; }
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
    // seeds no component and is never a full run, because no element can look different (the screenshot selection
    // picks the screen up itself). Reached only after steps 1 and 2, so a `tokens` entry still forces a full run and an `ignore`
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
    if (classified) {
      if (walkable(p)) judge(p, p, matchEntry(uiRoots, p), true);
      continue;
    }

    if (TEST_FILE_RE.test(path.posix.basename(p))) continue;
    hit = matchEntry(uiRoots, p);
    if (hit === null) continue;
    // A deleted path cannot be walked; its importers changed too and are seeded on their own (UI-AFF-30).
    if (exists(p) && SCRIPT_EXT_RE.test(p)) {
      // UI-AFF-28: a stories file seeds what it imports; UI-AFF-29, UI-AFF-39: any other source module seeds every component whose
      // import walk reaches it and names the screens above it.
      if (!STORY_FILE_RE.test(path.posix.basename(p))) { judge(p, p, hit, false); continue; }
      const found = getGraph().reachFrom(p);
      if (found.size > 0) { for (const c of found) seeds.add(c); continue; }
      reasons.add(`${p}: story imports no component (${hit})`);
      continue;
    }
    // UI-AFF-26: a template that scripts name by `templateUrl` is judged as each of them is.
    const users = exists(p) ? screenWalk().templateScripts(p) : [];
    if (users.length > 0) { for (const s of users) judge(s, p, hit, false); continue; }
    reasons.add(`${p}: unclassified under UI root (${hit})`);
  }

  if (reasons.size > 0) return { verdict: 'full', components: [], reasons: [...reasons].sort(cmp), nothing: [...nothing] };
  const components = [...closure(map, seeds)].sort(cmp);
  const result = { verdict: components.length > 0 || screens.size > 0 ? 'components' : 'none', components, reasons: [], nothing: [...nothing] };
  if (screens.size > 0) {
    result.screens = [...screens].sort(cmp);
    result.levels = levels;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Output (UI-AFF-5, UI-AFF-6)
// ---------------------------------------------------------------------------

function render(result, json) {
  const screens = result.screens || [];
  if (json) {
    // UI-AFF-37: a verdict with no screen has no `screens` key, so its bytes do not change.
    const listed = screens.length > 0 ? { screens } : {};
    return JSON.stringify({ version: 1, verdict: result.verdict, components: result.components, ...listed, reasons: result.reasons }, null, 2) + '\n';
  }
  if (result.verdict === 'full') return ['full run', ...result.reasons.map((r) => `reason: ${r}`)].join('\n') + '\n';
  if (result.verdict === 'none') return 'none\n';
  return ['components', ...result.components, ...screens.map((s) => `${result.levels.get(s)} ${s}`)].join('\n') + '\n';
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

// What a selection reads of the tree once; `mapFile` is the `--map` of the command line.
function context(root, mapFile) {
  const o = { root, map: mapFile };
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
  const memo = {};
  return { select: (paths) => select(paths, map, cfg, lcfg, tsconfig, o.root, getGraph, entries, memo) };
}

function run(o) {
  if (o.full) return { verdict: 'full', components: [], reasons: ['--full: requested'] };
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) {
    throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  }
  const ctx = context(o.root, o.map);
  return ctx.select(changedPaths(o.root, o.target));
}

function main() {
  try {
    const o = parseArgs(process.argv.slice(2));
    const result = run(o);
    process.stdout.write(render(result, o.json));
    // UI-AFF-45: on standard error, so standard output keeps its bytes
    for (const p of result.nothing || []) process.stderr.write(`ui-affected: nothing renders ${p}\n`);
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

// UI-WA-110: the selection asked for changes of the caller's choosing, over one reading of the tree.
const createSelector = (root) => context(root, null).select;

module.exports = { changedPaths, loadConfig, matchEntry, createSelector, FailError };
