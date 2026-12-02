// ui-board-delta.cjs — what changed since the previous release tag, for the board (shared `stack/ui` layer; facts UI-BRD-38 to UI-BRD-44).
// Not a command: it is required by ui-board.cjs, never run. Node core only; the only program it starts is `git`.
//
// Owns: finding out whether --root lies in a git work tree (by a `.git` entry, without running git), the one fetch of a shallow clone,
// the choice of the previous release tag, and the comparison of the tree of that tag with the tree of the built commit (HEAD) per
// entity: new, changed, or removed. Everything is read from git trees (`git ls-tree`), never from the working tree, so an uncommitted
// edit is no change and the result is a function of the git history alone (UI-BRD-47).
//
// Deliberately NOT here: the pages that show the marks, and the discovery of the entities of the build (ui-entities.cjs). Only the
// path rule of UI-ENT-1 is applied again here, to the file list of the tag's tree, because the tag's tree is not a directory.
//
// API
//   inGitWorkTree(root)          -> true when --root or one of its parents holds a `.git` entry (file or folder)
//   compute(root, entryPaths)    -> {tag, marks: Map(entity path -> 'new' | 'changed'), removed: [entity path]}; `tag` is null when no
//                                   previous release tag exists. Throws a UsageError for every failure of git (UI-BRD-44).
//   entityFoldersOf(paths)       -> the entity folders (UI-ENT-1) among the file paths of a tree, sorted in byte order
//   ownerOf(folders, file)       -> the entity folder of a file, the nearest one that holds it, or null
//   git(root, args)              -> the standard output of git; any failure is a UsageError (UI-BRD-44)
//   run(root, args)              -> {status, stdout, stderr, cmd} of git; only a git that cannot run is a UsageError (the story-map cache asks
//                                   questions whose "no" is an exit status)

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { UsageError, cmp } = require('./ui-entities.cjs');

const RELEASE_TAG_RE = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

// UI-BRD-43: the work tree is told by the `.git` entry alone, so that a source tree unpacked from an archive builds with no marks
// and no `git` is needed for it. Whether git then works is UI-BRD-44's.
function inGitWorkTree(root) {
  let dir = path.resolve(root);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

// Runs git in the root and returns {status, stdout, stderr, cmd}; only a git that cannot run at all is a UsageError (UI-BRD-44). A non-zero
// status is the caller's to read: the story-map cache (UI-BRD-53) asks git questions whose answer "no" is an exit status, not a failure.
function run(root, args, input) {
  const r = cp.spawnSync('git', args, {
    cwd: root,
    input,
    encoding: 'utf8',
    // The whole tree of a large repository is one answer.
    maxBuffer: 1024 * 1024 * 1024,
    // A fetch that wants a password must fail, never wait for one on a terminal nobody watches.
    env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }),
  });
  const cmd = `git ${args.join(' ')}`;
  if (r.error) throw new UsageError(`${cmd} cannot run: ${r.error.message}`);
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, cmd };
}

// Runs git in the root and returns its standard output. Any failure is one UsageError that names the command and git's own text.
function git(root, args) {
  const r = run(root, args);
  if (r.status !== 0) {
    const text = `${r.stderr || ''}`.trim() || `${r.stdout || ''}`.trim() || `exit status ${r.status}`;
    throw new UsageError(`${r.cmd} failed: ${text}`);
  }
  return r.stdout;
}

// The files of a tree, relative to the root (git prints paths relative to its working directory), as path -> "<mode> <object id>".
// A tag whose tree has nothing at the root lists nothing, which is no error.
function filesOf(root, rev) {
  const files = new Map();
  for (const rec of git(root, ['ls-tree', '-r', '-z', rev, '--', '.']).split('\0')) {
    if (rec === '') continue;
    const tab = rec.indexOf('\t');
    const [mode, , oid] = rec.slice(0, tab).split(' ');
    files.set(rec.slice(tab + 1), `${mode} ${oid}`);
  }
  return files;
}

// UI-ENT-1 on a list of file paths: a folder, never the root, never below node_modules, that holds `design/<its own name>.json`; the
// `design/` subfolder of an entity is not entered, so a passport inside it is no entity of its own.
function entityFoldersOf(paths) {
  const folders = [];
  for (const p of paths) {
    const m = /^(.+)\/design\/([^/]+)\.json$/.exec(p);
    if (m === null || path.posix.basename(m[1]) !== m[2]) continue;
    if (m[1].split('/').some((s) => s === 'node_modules' || s === '.git')) continue;
    folders.push(m[1]);
  }
  const set = new Set(folders);
  const insideDesignOfAnother = (f) => {
    for (let at = f.lastIndexOf('/'); at > 0; at = f.lastIndexOf('/', at - 1)) {
      const up = f.slice(0, at);
      if (up.endsWith('/design') && set.has(up.slice(0, -'/design'.length))) return true;
    }
    return false;
  };
  return [...set].filter((f) => !insideDesignOfAnother(f)).sort(cmp);
}

// The nearest entity folder that holds the file, or null.
function ownerOf(folders, file) {
  for (let at = file.lastIndexOf('/'); at > 0; at = file.lastIndexOf('/', at - 1)) {
    const up = file.slice(0, at);
    if (folders.has(up)) return up;
  }
  return null;
}

// UI-BRD-39: a file counts for its entity when it lies in the entity's `design/` subfolder, or is a `*.stories.*` file elsewhere in the folder.
function countsFor(folder, file) {
  const rest = file.slice(folder.length + 1);
  if (rest.startsWith('design/')) return true;
  return path.posix.basename(rest).includes('.stories.');
}

function highest(tags) {
  let best = null;
  for (const t of tags) {
    const n = RELEASE_TAG_RE.exec(t).slice(1).map(BigInt);
    if (best === null || n[0] > best.n[0] || (n[0] === best.n[0] && (n[1] > best.n[1] || (n[1] === best.n[1] && n[2] > best.n[2])))) best = { t, n };
  }
  return best === null ? null : best.t;
}

// UI-BRD-38 and UI-BRD-44: the previous release tag, after a shallow clone has been deepened.
function previousTag(root) {
  git(root, ['rev-parse', '--verify', 'HEAD^{commit}']);
  if (git(root, ['rev-parse', '--is-shallow-repository']).trim() === 'true') git(root, ['fetch', '--tags', '--unshallow', 'origin']);
  const lines = (text) => text.split('\n').filter((l) => l !== '');
  const onBuilt = new Set(lines(git(root, ['tag', '--list', '--points-at', 'HEAD'])));
  const before = lines(git(root, ['tag', '--list', '--merged', 'HEAD'])).filter((t) => RELEASE_TAG_RE.test(t) && !onBuilt.has(t));
  return highest(before);
}

function compute(root, entryPaths) {
  const tag = previousTag(root);
  if (tag === null) return { tag: null, marks: new Map(entryPaths.map((p) => [p, 'new'])), removed: [] };
  // `refs/tags/` so that a branch of the same name is never read instead.
  const then = filesOf(root, `refs/tags/${tag}`);
  const now = filesOf(root, 'HEAD');
  const folders = new Set(entryPaths);
  const hadPassport = (p) => then.has(`${p}/design/${path.posix.basename(p)}.json`);

  const changed = new Set();
  for (const file of new Set([...then.keys(), ...now.keys()])) {
    const owner = ownerOf(folders, file);
    if (owner === null || changed.has(owner) || !countsFor(owner, file)) continue;
    if (then.get(file) !== now.get(file)) changed.add(owner);
  }
  const marks = new Map();
  for (const p of entryPaths) {
    if (!hadPassport(p)) marks.set(p, 'new');
    else if (changed.has(p)) marks.set(p, 'changed');
  }
  const removed = entityFoldersOf([...then.keys()]).filter((p) => !folders.has(p));
  return { tag, marks, removed };
}

module.exports = { inGitWorkTree, compute, entityFoldersOf, ownerOf, countsFor, git, run };
