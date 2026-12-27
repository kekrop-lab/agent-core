// ui-board-changes.cjs — the selection of the changes page of the board (the UI-BRD-90 to UI-BRD-98 facts), a helper of ui-board.cjs.
//
// Owns: which entities the changes page lists for a target ref (the entities the merge request changes and every screen and layout that
// uses one of them, transitively), the cause line that names why, and the reading of the "before" Storybook the page compares with.
//
// Deliberately NOT here: any page markup or script (ui-board.cjs draws every page), the search for the default branch's Storybook (that is the
// CI job's, ui-web-board-before.cjs of the web layer), and any verdict of its own: the selection is the verdict of ui-affected.cjs, which the
// screenshot job reads as well, so the board and the screenshot comparison name the same components.
//
// Node core only; git is run only through ui-affected.cjs.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const entities = require('./ui-entities.cjs');
const affected = require('./ui-affected.cjs');
const linkage = require('./ui-linkage.cjs');
const { isInside } = require('./ui-files.cjs');
const uiRoot = require('./ui-root.cjs');

const { UsageError, cmp } = entities;

// UI-BRD-97: the reason of a build with `--changes` that was given no before option.
const DEFAULT_REASON = 'no default-branch Storybook was given';
// UI-BRD-93: the reason of a state whose story id is not in the before build.
const NOT_IN_BEFORE = 'not in the default-branch Storybook';
const SHORT_SHA = 8;

const isScreenOrLayout = (e) => e.level === 'screen' || e.level === 'layout';

// The verdict of `ui-affected.cjs --json --target <ref>` (UI-BRD-91). It runs as the script it is, so the board never forks a second reading
// of the verdict; a failure of it (UI-AFF-7: exit 1 or 2) is a usage error of the build with its message, never an empty page.
function verdictOf(root, ref) {
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'ui-affected.cjs'), '--json', '--target', ref, '--root', root], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new UsageError(`--changes ${JSON.stringify(ref)}: ui-affected.cjs could not run: ${r.error.message}`);
  if (r.status !== 0) {
    const why = String(r.stderr).trim().split('\n').map((l) => l.trim()).filter((l) => l !== '').join(' ');
    throw new UsageError(`--changes ${JSON.stringify(ref)}: ${why === '' ? `ui-affected.cjs exited ${r.status}` : why}`);
  }
  return JSON.parse(r.stdout);
}

// The changed entities of a verdict with components: the base elements and blocks one of whose components is among the verdict's components
// (a composer is in the list already, UI-AFF-11), the screens and layouts with a changed path in their own entity folder and those the
// verdict names (UI-AFF-37).
function changedEntities(root, ref, model, verdict) {
  const seeds = new Set(verdict.screens || []);
  if (verdict.components.length > 0) {
    const built = linkage.buildMap(root);
    if (built.malformed) throw new UsageError(`--changes ${JSON.stringify(ref)}: the linkage map is malformed: ${built.malformed.join(' ')}`);
    const components = new Set(verdict.components);
    for (const e of model.entries) {
      if ((e.level !== 'base' && e.level !== 'block') || typeof e.id !== 'string') continue;
      const el = Object.prototype.hasOwnProperty.call(built.map.elements, e.id) ? built.map.elements[e.id] : null;
      if (el !== null && el.components.some((c) => components.has(c))) seeds.add(e.path);
    }
  }
  let paths;
  try { paths = affected.changedPaths(root, ref); } catch (e) {
    if (e instanceof affected.FailError) throw new UsageError(`--changes ${JSON.stringify(ref)}: ${e.message}`);
    throw e;
  }
  for (const e of model.entries) {
    if (isScreenOrLayout(e) && paths.some((p) => p === e.path || p.startsWith(`${e.path}/`))) seeds.add(e.path);
  }
  return seeds;
}

// {verdict, reasons, listed}: `listed` is the entities of the page in byte order of their path (UI-BRD-91), each once.
function select(root, ref, model) {
  const verdict = verdictOf(root, ref);
  if (verdict.verdict === 'full') {
    return { verdict: 'full', reasons: verdict.reasons, listed: model.entries.filter(isScreenOrLayout).sort((a, b) => cmp(a.path, b.path)) };
  }
  const listed = changedEntities(root, ref, model, verdict);
  // Any chain of "used in" (UI-BRD-8), through blocks and bases too; only a screen or a layout that is reached is added, and what is not
  // itself changed and is neither stays unlisted.
  const seen = new Set(listed);
  const queue = [...listed];
  while (queue.length > 0) {
    const p = queue.shift();
    for (const u of model.usedIn.get(p) || []) {
      if (seen.has(u.path)) continue;
      seen.add(u.path);
      queue.push(u.path);
      if (u.level === 'screen' || u.level === 'layout') listed.add(u.path);
    }
  }
  return {
    verdict: verdict.verdict,
    reasons: [],
    listed: [...listed].filter((p) => model.byPath.has(p)).sort(cmp).map((p) => model.byPath.get(p)),
  };
}

// UI-BRD-94: the cause line, then one line per reason of a full run.
function causeLines(sel) {
  if (sel.verdict === 'full') return ['Full run: every screen and layout is listed.', ...sel.reasons];
  if (sel.verdict === 'none' && sel.listed.length === 0) return ['Nothing visible changed.'];
  return [`Changed by this merge request: ${sel.listed.length} entities.`];
}

// UI-BRD-97: the before side of the build, read before anything is written. `{mode: 'missing', reason}` or
// `{mode: 'storybook', dir, ids, commit}`; a directory that is none or holds no readable index.json is a usage error as UI-BRD-27 says.
function readBefore(root, options, outAbs, storybookAbs) {
  if (options.beforeStorybook === null) {
    const reason = options.beforeMissing === null ? DEFAULT_REASON : options.beforeMissing;
    return { mode: 'missing', reason };
  }
  const dir = uiRoot.dirPath(root, options.beforeStorybook, root);
  if (!entities.isDirectory(dir)) throw new UsageError(`--before-storybook ${dir} is not a directory`);
  if (isInside(dir, outAbs) || isInside(outAbs, dir)) throw new UsageError(`--before-storybook ${dir} and --out ${outAbs} lie one inside the other`);
  if (storybookAbs !== null && (isInside(dir, storybookAbs) || isInside(storybookAbs, dir))) throw new UsageError(`--before-storybook ${dir} and --storybook ${storybookAbs} lie one inside the other`);
  let index;
  try { index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')); } catch (e) {
    throw new UsageError(`--before-storybook ${dir} has no readable index.json: ${e.message}`);
  }
  const list = index && typeof index.entries === 'object' && index.entries !== null ? Object.values(index.entries) : [];
  const ids = new Set(list.filter((e) => e && e.type === 'story' && typeof e.id === 'string').map((e) => e.id));
  const commit = options.beforeCommit === null ? null : options.beforeCommit.slice(0, SHORT_SHA);
  return { mode: 'storybook', dir, ids, commit };
}

// The one line that names the commit of the before build, once at the top of the entity list (UI-BRD-97).
const commitLine = (before) => (before.commit === null ? 'Before: default branch (commit not given)' : `Before: default branch at ${before.commit}`);

module.exports = { select, causeLines, readBefore, commitLine, DEFAULT_REASON, NOT_IN_BEFORE };
