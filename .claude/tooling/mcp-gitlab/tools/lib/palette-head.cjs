// VENDORED from agent-core@v2.66.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/palette-head.cjs — reads the palette of a pushed commit from the LOCAL git object store (MCP-PIPE-13), for the
 * `ui_screenshots_run` tool. No repository archive, no working tree, no index: the commit is named by its sha, so an uncommitted edit or
 * another checked-out branch changes nothing, and the cost follows the number of passports, never the size of the repository.
 *
 * Every git call is an argument array run without a shell, asynchronously (the server is never blocked), in the caller's clone (the
 * process's own working directory), with the repository-redirecting variables of the environment dropped so the clone is the one the
 * directory names and nothing else, and under one time budget for the whole read: a git call that outlives it is stopped and is a named
 * refusal. The sha and the ref are untrusted text: the sha must be hex, the ref must pass `git check-ref-format`, and both only ever
 * reach git as a revision or after a `--`.
 *
 * TRUST BOUNDARY: the content of the commit is untrusted. Every decision about a path is made from the commit's own tree data (`git
 * ls-tree`: path, mode, oid), never from the disk, and the scratch directory only ever receives plain files and plain directories this
 * module creates: it never creates a symlink, so there is nothing on disk to follow out of it. A symlink of the commit (mode 120000) is
 * resolved through the tree, hop by hop, the way the palette reader's own stat/realpath would resolve it in a checkout: a link that ends
 * at a regular file of the commit is a file that exists (it gets a plain placeholder), one that is dangling, loops, or leaves the
 * repository is no file at all here, so the passport that points at it reads as malformed, as it does in a full checkout (the reader's
 * wording there says "leads outside the repository" for the last case; here it says "names no existing file"). Every write is exclusive
 * (`wx`, never through an existing entry) and its directory is checked, by real path, to lie inside the scratch tree.
 *
 * What it materializes into a fresh scratch directory (the caller removes it): the passports by the discovery rule of the palette reader
 * and the linkage config, with their real content; the files the passports point at, as EMPTY files (the reader only asks that a pointer
 * names an existing file inside the tree: a pointer the commit does not resolve gets no placeholder, so such a passport reads as
 * malformed exactly as in a full checkout); one placeholder per old-layout directory, so the reader's refusal of one stays alive.
 *
 * THE APPLICATION ROOT (UI-ROOT-14 to UI-ROOT-16). The project layout file is read from the same commit, once. With an
 * `appRoot` the passports are found below that directory and the scratch tree holds the application root itself (the paths relative to it),
 * with `.claude/ui-linkage.json` beside them, so the palette reader started on the scratch tree meets the project as a repository root
 * would hold it; a file it cannot read, content the shared reader refuses or an `appRoot` the commit has no directory for is a HeadError
 * naming the file, never a fall back to the repository root.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

class HeadError extends Error {}

const DEFAULT_BUDGET_MS = 30000;
const SHA_RE = /^[0-9a-f]{7,64}$/;
const MAX_LINK_HOPS = 40;
// Errors of making a path that the commit's own shape can cause (a file where a directory is needed and the like): that path is skipped.
const SKIPPABLE = new Set(['EEXIST', 'ENOTDIR', 'EISDIR', 'ENOENT', 'ELOOP', 'EINVAL', 'ENAMETOOLONG']);
// The one file the palette reader opens beyond the passports and the files they point at: loadConfig of ui-linkage.cjs.
const CONFIG_FILES = ['.claude/ui-linkage.json'];
// The shared reader of the layout file (tooling/project-layout.cjs) is the one place that names and parses it; it is required where it is used.
const layoutReader = () => require('../../../project-layout.cjs');
// The discovery and old-layout rules are the palette reader's own (stack/ui/tooling/ui-entities.cjs), required from the layer that sits
// next to this server (<root>/stack/ui in this repository's source tree, .claude/stack/ui in a consumer): one source of truth, so what
// is extracted is what the reader looks for. Loaded when first needed; the tool checks the layer is there before it gets here.
const ENTITIES = path.resolve(__dirname, '..', '..', '..', '..', 'stack', 'ui', 'tooling', 'ui-entities.cjs');
const entities = () => require(ENTITIES);

function gitEnv() {
  const env = Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' });
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[k];
  return env;
}

// Runs git, never through a shell, until `deadlineMs`. Resolves {status, stdout, stderr}; rejects with a HeadError naming the call when
// the deadline passes first (the process is killed).
function git(cwd, args, deadlineMs, input) {
  return new Promise((resolve, reject) => {
    const left = deadlineMs - Date.now();
    const verb = args[0];
    const timedOutError = () => new HeadError(`git ${verb} did not finish within the time budget of the palette read and was stopped (a hung network or an unreachable remote?)`);
    if (left <= 0) { reject(timedOutError()); return; }
    const child = cp.spawn('git', ['-C', cwd, '-c', 'core.quotepath=false', ...args], {
      env: gitEnv(), windowsHide: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, left);
    child.stdout.on('data', (c) => out.push(c));
    child.stderr.on('data', (c) => err.push(c));
    child.on('error', (e) => { clearTimeout(timer); resolve({ status: -1, stdout: Buffer.alloc(0), stderr: e.message }); });
    child.on('close', (status) => {
      clearTimeout(timer);
      if (timedOut) reject(timedOutError());
      else resolve({ status, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8').trim() });
    });
    if (input !== undefined) { child.stdin.on('error', () => {}); child.stdin.end(input); }
  });
}

// Makes `sha` present in the clone at `cwd`: fetches the branch from each remote in turn when it is missing. Throws HeadError naming
// the cause when it still is not there.
async function ensureLocalSha(cwd, sha, ref, deadlineMs) {
  if (!SHA_RE.test(sha)) throw new HeadError(`GitLab answered "${sha}" as the head of "${ref}", which is no commit sha`);
  const probe = await git(cwd, ['rev-parse', '--git-dir'], deadlineMs);
  if (probe.status !== 0) throw new HeadError(`${cwd} is no git clone (${probe.stderr || 'git rev-parse failed'}): run the tool from the clone the branch was pushed from`);
  const has = async () => (await git(cwd, ['cat-file', '-e', `${sha}^{commit}`], deadlineMs)).status === 0;
  if (await has()) return;
  if ((await git(cwd, ['check-ref-format', `refs/heads/${ref}`], deadlineMs)).status !== 0) throw new HeadError(`"${ref}" is no valid branch name, so it cannot be fetched`);
  const remotes = (await git(cwd, ['remote'], deadlineMs)).stdout.toString('utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  const causes = [];
  if (remotes.length === 0) causes.push('the clone has no remote to fetch from');
  for (const remote of remotes) {
    const f = await git(cwd, ['fetch', '--no-tags', '--quiet', '--', remote, `refs/heads/${ref}`], deadlineMs);
    if (await has()) return;
    causes.push(`${remote}: ${f.status === 0 ? 'fetched, but the commit is not in it' : (f.stderr || `git fetch exited ${f.status}`)}`);
  }
  throw new HeadError(`the pushed head ${sha} of "${ref}" is not in the local git object store of ${cwd} and could not be fetched (${causes.join('; ')}): push the branch from this clone or fetch it, then run again`);
}

// The tree of `sha`, the whole repository from one process: Map path -> {mode, type, oid}.
async function listTree(cwd, sha, deadlineMs) {
  const r = await git(cwd, ['ls-tree', '-r', '-z', '--full-tree', sha], deadlineMs);
  if (r.status !== 0) throw new HeadError(`git ls-tree of ${sha} failed: ${r.stderr || `exit ${r.status}`}`);
  const tree = new Map();
  for (const rec of r.stdout.toString('utf8').split('\0')) {
    const tab = rec.indexOf('\t');
    if (tab < 0) continue;
    const [mode, type, oid] = rec.slice(0, tab).split(' ');
    tree.set(rec.slice(tab + 1), { mode, type, oid });
  }
  return tree;
}

// A path that may be written below the scratch tree: no empty, dot or dot-dot segment, no .git (or its Windows short name), no backslash,
// colon or NUL (git allows such names on a POSIX host; on any host they would write somewhere the tree does not say).
function isSafeRel(rel) {
  if (typeof rel !== 'string' || rel === '' || rel.startsWith('/') || /[\\:\0]/.test(rel)) return false;
  return rel.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && seg.toLowerCase() !== '.git' && !/^git~\d+$/i.test(seg));
}

// Every string anywhere in a parsed passport: a pointer is such a string, and a pointer under a key this module has never heard of still
// gets its target, so the sparse tree cannot lag behind the passport format.
function stringsOf(value, out) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsOf(v, out);
  else if (value !== null && typeof value === 'object') for (const v of Object.values(value)) stringsOf(v, out);
  return out;
}

// The blobs by oid through one `git cat-file --batch`: Map oid -> Buffer.
async function readBlobs(cwd, oids, deadlineMs) {
  const out = new Map();
  const want = [...new Set(oids)];
  if (want.length === 0) return out;
  const r = await git(cwd, ['cat-file', '--batch'], deadlineMs, `${want.join('\n')}\n`);
  if (r.status !== 0) throw new HeadError(`git cat-file failed: ${r.stderr || `exit ${r.status}`}`);
  const buf = r.stdout;
  let at = 0;
  for (const oid of want) {
    const eol = buf.indexOf(0x0a, at);
    const head = eol < 0 ? [] : buf.toString('utf8', at, eol).split(' ');
    if (head.length !== 3 || head[0] !== oid || head[1] !== 'blob') throw new HeadError(`git cat-file did not return the blob ${oid}`);
    const size = Number(head[2]);
    out.set(oid, buf.subarray(eol + 1, eol + 1 + size));
    at = eol + 1 + size + 1;
  }
  return out;
}

/**
 * Resolves `p` through the tree the way a checkout's stat would, hop by hop over the symlinks of the commit (`links`: path -> target
 * text). Returns {file} (the path of the regular file it ends at), or {none} when it ends at no regular file inside the repository:
 * a directory, nothing, a loop, an absolute or a repository-leaving link.
 */
function resolveInTree(entries, links, p) {
  const pending = p.split('/');
  const done = [];
  let hops = 0;
  while (pending.length > 0) {
    const seg = pending.shift();
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (done.length === 0) return { none: true };
      done.pop();
      continue;
    }
    const here = [...done, seg].join('/');
    if (links.has(here)) {
      if (++hops > MAX_LINK_HOPS) return { none: true };
      const target = links.get(here);
      if (target === '' || /^[\\/]|^[A-Za-z]:/.test(target) || target.includes('\0')) return { none: true };
      pending.unshift(...target.split('/'));
      continue;
    }
    done.push(seg);
  }
  const file = done.join('/');
  const e = entries.get(file);
  return e && e.type === 'blob' && e.mode !== '120000' ? { file } : { none: true };
}

// Writes `data` as the plain file `rel` below `treeDir`, never through an existing entry: the directory is made, its real path must lie
// inside the real scratch tree, and the file is created exclusively (`wx` does not follow a symlink and does not overwrite). Returns
// whether it wrote; a path the shape of the commit makes impossible (a file where a directory is needed) is skipped.
function putFile(treeDir, realTree, rel, data) {
  const file = path.join(treeDir, ...rel.split('/'));
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const real = fs.realpathSync(path.dirname(file));
    if (real !== realTree && !real.startsWith(realTree + path.sep)) throw new HeadError(`${rel} resolves outside the scratch directory`);
    fs.writeFileSync(file, data, { flag: 'wx' });
    return true;
  } catch (e) {
    if (e instanceof HeadError || !SKIPPABLE.has(e.code)) throw e;
    return false;
  }
}

/**
 * Materializes the palette of `sha` (see the header) from the clone at `cwd`. `opts.deadlineMs` bounds the whole read (default: 30 s from
 * now). Returns {scratch, tree, hasFragment, paths}: `tree` is the palette root inside `scratch`, `hasFragment` whether the commit holds
 * `fragment`, `paths` the repository paths written. The caller removes `scratch`; on a refusal it is already removed.
 */
async function materialize(cwd, sha, ref, fragment, opts) {
  const deadlineMs = (opts && opts.deadlineMs) || Date.now() + DEFAULT_BUDGET_MS;
  await ensureLocalSha(cwd, sha, ref, deadlineMs);
  const entries = await listTree(cwd, sha, deadlineMs);
  const linkEntries = [...entries].filter(([, e]) => e.type === 'blob' && e.mode === '120000');
  const linkBlobs = await readBlobs(cwd, linkEntries.map(([, e]) => e.oid), deadlineMs);
  const links = new Map(linkEntries.map(([p, e]) => [p, linkBlobs.get(e.oid).toString('utf8')]));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-screenshots-run-'));
  try {
    const treeDir = path.join(scratch, 'tree');
    fs.mkdirSync(treeDir);
    const realTree = fs.realpathSync(treeDir);
    const written = [];
    const put = (p, data) => { if (putFile(treeDir, realTree, p, data)) written.push(p); };
    // The regular file a listed path stands for in a checkout (itself, or the end of its links), or null.
    const fileOf = (p) => { const r = resolveInTree(entries, links, p); return r.file === undefined ? null : entries.get(r.file); };
    // The application root (UI-ROOT-14): read from this commit, once; a 404 (no such file in the tree) is the repository root.
    let appRoot = '.';
    const LAYOUT_FILE = layoutReader().LAYOUT_FILE;
    const layoutEntry = fileOf(LAYOUT_FILE);
    if (layoutEntry !== null) {
      const text = (await readBlobs(cwd, [layoutEntry.oid], deadlineMs)).get(layoutEntry.oid).toString('utf8');
      const layout = layoutReader();
      try {
        appRoot = layout.parseLayout(text);
      } catch (e) {
        if (e instanceof layout.LayoutError) throw new HeadError(e.message);
        throw e;
      }
      if (appRoot !== '.' && ![...entries.keys()].some((p) => p.startsWith(`${appRoot}/`))) {
        throw new HeadError(`${LAYOUT_FILE}: key "appRoot" names ${JSON.stringify(appRoot)}, but ${sha} has no such directory; create the directory or correct the value of "appRoot"`);
      }
    }
    // The view of the commit the palette reader gets: the application root as the root, plus the configuration files of the repository root.
    const view = appRoot === '.' ? entries : new Map([...entries].filter(([p]) => p.startsWith(`${appRoot}/`)).map(([p, e]) => [p.slice(appRoot.length + 1), e]));
    if (appRoot !== '.') for (const c of CONFIG_FILES) if (entries.has(c)) view.set(c, entries.get(c));
    const viewLinks = appRoot === '.' ? links : new Map([...links].filter(([p]) => p.startsWith(`${appRoot}/`)).map(([p, t]) => [p.slice(appRoot.length + 1), t]));
    const fileOfView = (p) => { const r = resolveInTree(view, viewLinks, p); return r.file === undefined ? null : view.get(r.file); };
    const primary = [...entities().passportPathsOf(view.keys(), (p) => fileOfView(p) !== null), ...CONFIG_FILES].filter((p) => isSafeRel(p) && fileOfView(p) !== null);
    const content = await readBlobs(cwd, primary.map((p) => fileOfView(p).oid), deadlineMs);
    const pointers = new Set();
    for (const p of primary) {
      const data = content.get(fileOfView(p).oid);
      put(p, data);
      if (CONFIG_FILES.includes(p)) continue;
      let spec;
      // A passport that is no JSON is the palette reader's finding to report, not this module's.
      try { spec = JSON.parse(data.toString('utf8').replace(/^﻿/, '')); } catch (_) { continue; }
      for (const str of stringsOf(spec, [])) {
        const n = path.posix.normalize(str);
        if (isSafeRel(n) && fileOfView(n) !== null) pointers.add(n);
      }
    }
    for (const p of pointers) put(p, '');
    const seenDirs = new Set();
    for (const [p, e] of view) {
      if (e.type !== 'blob' || !isSafeRel(p)) continue;
      const dir = entities().oldLayoutDirOfPath(p);
      if (dir !== null && !seenDirs.has(dir)) { seenDirs.add(dir); put(p, ''); }
    }
    return { scratch, tree: treeDir, hasFragment: entries.has(fragment), paths: written };
  } catch (e) {
    fs.rmSync(scratch, { recursive: true, force: true });
    throw e;
  }
}

module.exports = { materialize, HeadError, isSafeRel, resolveInTree };
