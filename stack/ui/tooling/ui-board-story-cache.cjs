// ui-board-story-cache.cjs — the story-map cache of the web board (shared `stack/ui` layer; facts UI-BRD-51 to UI-BRD-54).
// Not a command: it is required by ui-board.cjs, never run. Node core only; the only program it starts is `git`, through ui-board-delta.cjs.
//
// Owns: the file `--story-cache <file>` names (the entity state each story of a build named, with the commit the build was made at and the
// fingerprint of the tooling that computed them), the decision whether a cached file can be trusted for a build, the list of files changed
// since its commit, and which stories have a changed file in their own import closure (UI-BRD-52, UI-BRD-64). The board uses it to open in
// the browser only the stories that may have changed; the answer is the same as a lookup of every story (UI-BRD-54), only quicker.
//
// Deliberately NOT here: opening a story, or the map of UI-BRD-24 made from the states. That is ui-board.cjs, which owns what a story names.
//
// API
//   headCommit(root)               -> the commit `git rev-parse HEAD` prints (a failure of git is a UsageError)
//   load(file, root, head, storyFiles) -> {states: Map(story id -> entity | null), again(storyFile) -> bool} for a cache that can be trusted, or
//                                     {reason} (one line naming what and which file or story) when the build must look up every story
//                                     (UI-BRD-53); `entity` is [kind, owner, state]
//   fingerprint()                  -> the hash over the tooling that reads a story (UI-BRD-58)
//   FINGERPRINTED, NOT_HASHED      the files that hash covers, and the other scripts the board loads with the reason each is left out
//   save(file, commit, states)     -> writes the cache; `states` is Map(story id -> entity | null) of every story of the build
//   importFile(importPath)         -> the path an `importPath` of the build's index names, as git prints it

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { UsageError, cmp } = require('./ui-entities.cjs');
const delta = require('./ui-board-delta.cjs');
const linkage = require('./ui-linkage.cjs');

// The marker of the format; a file of another marker is not read (UI-BRD-53).
const FORMAT = 'ui-board-story-cache/1';
const COMMIT_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const KINDS = new Set(['element', 'screen']);

// What every story depends on besides its own file: a change to any of these since the cached commit means a full lookup (UI-BRD-53, UI-BRD-67).
// The TypeScript and JavaScript project configuration files of any directory remap imports; a file one of them extends is found in load().
// The templates folder of any vendored layer, where the Storybook preview and main templates lie.
const TEMPLATE_RE = /^\.claude\/stack\/[^/]+\/templates\//;
const SHARED_NAMES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'package.json']);
const PROJECT_CONFIG_RE = /^(?:ts|js)config.*\.json$/;
function dependedOnByEveryStory(file) {
  const parts = file.split('/');
  return parts.slice(0, -1).includes('.storybook') || TEMPLATE_RE.test(file) || SHARED_NAMES.has(parts[parts.length - 1]) || PROJECT_CONFIG_RE.test(parts[parts.length - 1]);
}

// The directories the CI job restores a dependency download store into (UI-WEB-93): untracked files there are no change of the project.
const DEPENDENCY_CACHE_DIR = '.ui-deps-cache/';

// UI-BRD-58: what the fingerprint hashes, named below stack/ (tooling/ lies beside stack/): every file that can change which stories
// are looked up again or what a story names, as laid out next to this file in every project (.claude/stack/ and .claude/tooling/).
const FINGERPRINTED = [
  'ui/tooling/ui-board.cjs',
  'ui/tooling/ui-board-story-cache.cjs',
  'ui/tooling/ui-board-delta.cjs',
  'ui/tooling/ui-linkage.cjs',
  'ui/tooling/ui-entities.cjs',
  'ui/tooling/ui-root.cjs',
  'ui/tooling/ui-browser.cjs',
  'ui/tooling/ui-workers.cjs',
  'ui/tooling/ui-screenshots-core.cjs',
  'ui-web/tooling/ui-web-renderer.cjs',
  'ui-web/templates/storybook-preview.ts',
  'tooling/project-layout.cjs',
];

// UI-BRD-58: the other scripts the board loads, directly or not, each with the reason it can change neither. A test walks every load of
// ui-board.cjs and fails on a script that is in neither list, and on an entry here that is no longer loaded.
const AFTER_LOOKUP = 'loaded through ui-web-combination.cjs, which composes samples after the lookup';
const AFFECTED_ONLY = 'used by ui-affected.cjs alone, whose verdict takes no part in the selection';
const NOT_HASHED = {
  'ui/tooling/ui-composition.cjs': 'the composition lists of the pages; the screenshot engine loads it only for its own run',
  'ui/tooling/ui-files.cjs': 'path refusals and file listing; reads no story',
  'ui/tooling/ui-open.cjs': 'the time limits and second attempt of an opening; the renderer applies them only under openInTime, which the board does not set',
  'ui/tooling/ui-run-record.cjs': 'the record of a scan or a compare that is ended early; the board writes none',
  'ui/tooling/ui-source-maps.cjs': 'the check of the storybookSourceMaps key and the removal of source maps from a build; reads no story',
  'ui/tooling/ui-board-changes.cjs': 'the selection and the text of the changes page; hands nothing to the lookup',
  'ui/tooling/ui-affected.cjs': 'its verdict takes no part in the selection: the cache walks the import graph of ui-linkage.cjs itself',
  'ui/tooling/ui-story-helpers.cjs': AFFECTED_ONLY,
  'ui/tooling/ui-screen-walk.cjs': AFFECTED_ONLY,
  'ui/tooling/ui-story-parameters.cjs': AFFECTED_ONLY,
  'ui/tooling/ui-png.cjs': 'reads and compares images; no parameter of a story passes through it',
  'ui/tooling/ui-screens.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-geometry.cjs': 'measures a settled page for the geometry rules; the lookup of the board asks for no geometry',
  'ui-web/tooling/ui-web-geometry-row-end-slot.cjs': 'a part of ui-web-geometry.cjs, which the lookup of the board does not run',
  'ui-web/tooling/ui-web-combination.cjs': 'composes the sample of a combination after the lookup has named the stories',
  'ui-web/tooling/ui-web-config.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-markup.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-class-ownership.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-embed.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-embed-attrs.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-embed-compose.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-embed-convert.cjs': AFTER_LOOKUP,
  'ui-web/tooling/ui-web-embed-hints.cjs': AFTER_LOOKUP,
  'ui-react-native/tooling/ui-rn-renderer.cjs': 'the lookup of React Native stories; the cache holds web states only',
};

// The hash over the bytes of the files of FINGERPRINTED, so a re-vendor that changes how a story is read never leaves an old state in the
// map. A file that is not there (a layer not vendored) is part of the hash as absent. No host path and no time enters it.
function fingerprint() {
  const stack = path.join(__dirname, '..', '..');
  const h = crypto.createHash('sha256');
  for (const name of FINGERPRINTED) {
    const file = path.join(name.startsWith('tooling/') ? path.dirname(stack) : stack, ...name.split('/'));
    h.update(name);
    h.update('\0');
    h.update(fs.existsSync(file) ? fs.readFileSync(file) : 'absent');
    h.update('\0');
  }
  return h.digest('hex');
}

const importFile = (importPath) => importPath.replace(/^\.\//, '');

const headCommit = (root) => delta.git(root, ['rev-parse', 'HEAD']).trim();

// A cached entity state: null (the story names none) or [kind, owner, state], three strings of which the kind is a known one.
function validEntity(v) {
  return v === null || (Array.isArray(v) && v.length === 3 && KINDS.has(v[0]) && typeof v[1] === 'string' && v[1] !== '' && typeof v[2] === 'string' && v[2] !== '');
}

// The cache as a value, or null for a file that is missing, unreadable, unparsable, of another format or of another shape.
function parse(file) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
  if (doc === null || typeof doc !== 'object' || doc.format !== FORMAT || typeof doc.commit !== 'string' || !COMMIT_RE.test(doc.commit) || typeof doc.fingerprint !== 'string' || !Array.isArray(doc.stories)) return null;
  const states = new Map();
  for (const pair of doc.stories) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || states.has(pair[0]) || !validEntity(pair[1])) return null;
    states.set(pair[0], pair[1]);
  }
  return { commit: doc.commit, fingerprint: doc.fingerprint, states };
}

// The files that differ between the cached commit and the tree the build reads, relative to the root, deleted files included, plus the
// untracked ones that no ignore rule hides, except those of the dependency cache directory (UI-BRD-52, UI-BRD-53). No rename detection: both names of a moved file are changed.
function changedFiles(root, commit) {
  const changed = new Set();
  for (const args of [['diff', '--name-only', '-z', '--no-renames', '--relative', commit, '--'], ['ls-files', '-z', '--others', '--exclude-standard']]) {
    const untracked = args[0] === 'ls-files';
    for (const f of delta.git(root, args).split('\0')) {
      if (f === '' || (untracked && f.startsWith(DEPENDENCY_CACHE_DIR))) continue;
      changed.add(f);
    }
  }
  return changed;
}

function load(file, root, head, storyFiles) {
  const cache = parse(file);
  if (cache === null) return { reason: `the cache file ${file} is missing, unreadable or of another format` };
  if (cache.fingerprint !== fingerprint()) return { reason: 'the cache was written by other board tooling (the fingerprint differs)' };
  // Whether the commit is known and an ancestor is a question git answers with its exit status; any other status is a failure of git,
  // which is exit 2 and never a quiet fall back to the cache (UI-BRD-53, UI-BRD-44).
  const known = delta.run(root, ['rev-parse', '--verify', '--quiet', `${cache.commit}^{commit}`]);
  if (known.status === 1) return { reason: `the cached commit ${cache.commit.slice(0, 12)} is not in the repository` };
  if (known.status !== 0) throw new UsageError(`${known.cmd} failed: ${`${known.stderr || ''}`.trim() || `exit status ${known.status}`}`);
  const ancestor = delta.run(root, ['merge-base', '--is-ancestor', cache.commit, head]);
  if (ancestor.status === 1) return { reason: `the cached commit ${cache.commit.slice(0, 12)} is not an ancestor of the built commit` };
  if (ancestor.status !== 0) throw new UsageError(`${ancestor.cmd} failed: ${`${ancestor.stderr || ''}`.trim() || `exit status ${ancestor.status}`}`);
  const changed = changedFiles(root, cache.commit);
  for (const f of [...changed].sort(cmp)) if (dependedOnByEveryStory(f)) return { reason: `${f} differs from the cached commit and every story depends on it` };
  // The import graph and the project configuration (UI-BRD-64, UI-BRD-67, UI-BRD-68): the board never read them before the cache did, so a
  // failure to load them is no reason to fail the board, only to look up every story. A git failure stays an exit 2, raised above and below.
  let graph;
  try {
    graph = linkage.load(root).graph;
    const family = linkage.tsconfigFamily(root, linkage.scanProject(root).configs);
    for (const f of [...changed].sort(cmp)) if (family.has(f)) return { reason: `${f} differs from the cached commit and every story depends on it (a TypeScript or JavaScript configuration)` };
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    return { reason: `the import graph cannot be built: ${String(e.message).split('\n')[0]}` };
  }
  // A story is judged by its own import closure alone (UI-BRD-52, UI-BRD-64): a file of it that differs from the cached commit or is untracked,
  // its own file included, looks the story up again. The closure is walked on the import graph and the resolver of ui-linkage.cjs, the ones
  // ui-affected.cjs walks with; the verdict of ui-affected.cjs takes no part. A specifier or a module load of any closure that cannot be
  // followed cannot be trusted: a full lookup before any state is reused, never a partly reused map.
  const closures = new Map();
  for (const storyFile of new Set(storyFiles)) {
    const closure = graph.importClosure(storyFile);
    if (closure.unresolved.length > 0) return { reason: `the story file ${storyFile} has an import or module load that cannot be followed (${closure.unresolved[0]})` };
    closures.set(storyFile, closure.files);
  }
  // A change to a file that git ignores (a generated module) is invisible to the comparison above (UI-BRD-69): a story whose closure holds one
  // is looked up again on every build that uses the cache.
  const everything = new Set();
  for (const files of closures.values()) for (const f of files) everything.add(f);
  const ignored = new Set();
  if (everything.size > 0) {
    const r = delta.run(root, ['check-ignore', '-z', '--stdin'], [...everything].sort(cmp).join('\0') + '\0');
    if (r.status === 0) {
      for (const f of r.stdout.split('\0')) if (f !== '') ignored.add(f);
    } else if (r.status !== 1) throw new UsageError(`${r.cmd} failed: ${`${r.stderr || ''}`.trim() || `exit status ${r.status}`}`);
  }
  const again = new Set();
  for (const [storyFile, files] of closures) {
    for (const f of files) if (changed.has(f) || ignored.has(f)) { again.add(storyFile); break; }
  }
  return { states: cache.states, again: (storyFile) => again.has(storyFile) };
}

// The bytes depend on the stories and the commit alone: the ids in byte order, no time, no path of the host (UI-BRD-51).
function save(file, commit, states) {
  const stories = [...states.keys()].sort(cmp).map((id) => [id, states.get(id)]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ format: FORMAT, commit, fingerprint: fingerprint(), stories })}\n`);
}

module.exports = { FORMAT, FINGERPRINTED, NOT_HASHED, headCommit, load, save, importFile, fingerprint };
