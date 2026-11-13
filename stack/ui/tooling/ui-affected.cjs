#!/usr/bin/env node
// ui-affected.cjs — which components a merge request must screenshot (the shared `stack/ui` layer).
//
// Owns: listing the merge request's changed paths, classifying each against the linkage map and the
// project config `.claude/ui-affected.json`, and printing one verdict: a component list, `full run`
// or `none`. The specification of record is the fact set UI-AFF-1..18; where this file and
// that contract differ, the contract wins.
//
// Deliberately NOT here: any judgement of the linkage itself (stale declarations are the `check`
// command's business), any reading of style files, any CI wiring. The map comes from ui-linkage.cjs
// (buildMap), never from a second parser.
//
// Node core only; git is run only to list the changed paths. Run from the project root:
//   node ui-affected.cjs --target <ref> [--root <dir>] [--map <file>] [--json]
//   node ui-affected.cjs --full [--json]
// Exit: 0 a verdict was printed (also `none` and `full run`); 1 no verdict could be reached;
// 2 usage error. Under-selection is the one failure that must never happen, so every doubt resolves
// to a wider selection.
//
// Project config (all keys optional arrays of repo-root-relative paths), `.claude/ui-affected.json`:
//   globalBase  a change forces a full run      tokens  a change forces a full run
//   roots       extra directories that count as UI roots        ignore  declared not UI-relevant

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const linkage = require('./ui-linkage.cjs');

const { UsageError, cmp, normalizeRel } = linkage;
const CONFIG_REL = '.claude/ui-affected.json';
const CONFIG_KEYS = ['globalBase', 'tokens', 'roots', 'ignore'];
const TEST_FILE_RE = /\.(?:spec|test)\./;
// UI-AFF-19: a change to either file moves the UI roots, the palette or the global base.
const CONFIG_FILES = ['.claude/ui-linkage.json', CONFIG_REL];

class FailError extends Error {}

// ---------------------------------------------------------------------------
// Config (UI-AFF-8, UI-AFF-9)
// ---------------------------------------------------------------------------

function loadConfig(root) {
  const cfg = { globalBase: [], tokens: [], roots: [], ignore: [] };
  const file = path.join(root, CONFIG_REL);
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

function changedPaths(root, target) {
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
  return diff.stdout.split('\0').filter((p) => p !== '');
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

function select(paths, map, cfg, lcfg, tsconfigFiles) {
  const palette = lcfg.palette;
  const uiRoots = [...new Set([palette, ...lcfg.components, ...cfg.roots])];
  const seeds = new Set();
  const reasons = new Set();
  const specToId = new Map();
  for (const id of Object.keys(map.elements)) specToId.set(`${palette}/${id}.json`, id);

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
    for (const el of Object.values(map.elements)) {
      if (el.styles.includes(p)) {
        classified = true;
        for (const c of el.components) seeds.add(c);
      }
    }
    if (specToId.has(p)) {
      classified = true;
      for (const c of map.elements[specToId.get(p)].components) seeds.add(c);
    }
    if (classified) continue;

    if (TEST_FILE_RE.test(path.posix.basename(p))) continue;
    hit = matchEntry(uiRoots, p);
    if (hit !== null) { reasons.add(`${p}: unclassified under UI root (${hit})`); continue; }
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
    else if (a === '--map') o.map = path.resolve(value(i++, a));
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
  if (o.map !== null) {
    map = loadMapFile(o.map);
    lcfg = linkage.loadConfig(o.root);
    tsconfig = linkage.loadTsconfig(o.root, lcfg);
  } else {
    const built = linkage.buildMap(o.root);
    if (built.malformed) throw new FailError(built.malformed.join('\n'));
    map = built.map;
    lcfg = built.cfg;
    tsconfig = built.tsconfig;
  }
  return select(changedPaths(o.root, o.target), map, cfg, lcfg, tsconfig.files);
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
