#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-MR-50 — commit paths come from local git when it holds the commit and its first parent (merges too), renames as two paths, byte-exact, no user config, no fetch, no write
#   MCP-MR-51 — any doubt (no git, missing commit/parent, non-zero exit, output not whole) reads that one commit from the API
#   MCP-MR-52 — an API commit diff in a not-overflowed MR may hide a path another commit holds; a local read has no such gap
#   MCP-MR-53 — complete lists are kept by project and full sha within a bound; a second call reads no commit again
#   MCP-MR-61 — concurrent readers of one listing or one commit's paths share one read; a failed or aborted one is its caller's own
#   MCP-MR-56 — the per-commit reads report which commit of how many
#   MCP-MR-54 — tree reads through the API are bounded by the changed directories; a fixed number at a time; commit order
# ---------------------------------------------------------------------------
# Oracle for tools/lib/commit-paths.cjs, the commit-path part of tools/lib/doc-first-gate.cjs and the level-by-level tree
# comparison of tools/lib/repo-tree.cjs. Root-level, outside every vendored layer; picked up by the tests-core CI glob.
# Needs node and git (throw-away repositories under a mktemp dir). No network, no token: a fake GitLab client object.
#
# Usage: sh tests/mcp-gitlab-commit-paths.test.sh
# Exit: 0 and one OK line on a clean run; every failed case is listed and the exit is non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
TOOLS_DIR="$SCRIPT_DIR/../tooling/mcp-gitlab/tools"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-commit-paths.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const toolsDir = process.env.TOOLS_DIR;
const workDir = fs.realpathSync(process.env.WORK_DIR);
const gate = require(path.join(toolsDir, 'lib', 'doc-first-gate.cjs'));
const lib = require(path.join(toolsDir, 'lib', 'commit-paths.cjs'));

let failCount = 0;
const failures = [];
function check(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const TW = 'tw@example.invalid';
const CODER = 'coder@example.invalid';
const FACT = 'docs/area/topic.md';

// ---- fake GitLab -------------------------------------------------------------------------------------
// A "snapshot" is {path: blobId}. Trees are listed flat (one directory) or recursively, with keyset pagination;
// a directory's id is a digest of everything below it, as in git.
function indexSnapshot(files) {
  // dir -> Map(name -> row), built once per snapshot
  const dirs = new Map([['', new Map()]]);
  const under = new Map();
  for (const [p, id] of Object.entries(files).sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    const parts = p.split('/');
    let dir = '';
    for (let i = 0; i < parts.length - 1; i += 1) {
      const child = dir === '' ? parts[i] : dir + '/' + parts[i];
      if (!dirs.has(child)) {
        dirs.set(child, new Map());
        dirs.get(dir).set(parts[i], { id: null, name: parts[i], type: 'tree', path: child, mode: '040000' });
      }
      if (!under.has(child)) under.set(child, []);
      under.get(child).push(parts.slice(i + 1).join('/') + ' ' + id);
      dir = child;
    }
    dirs.get(dir).set(parts[parts.length - 1], { id, name: parts[parts.length - 1], type: 'blob', path: p, mode: '100644' });
  }
  for (const rows of dirs.values()) {
    for (const row of rows.values()) if (row.type === 'tree') row.id = sha1(under.get(row.path).join('\n'));
  }
  return dirs;
}

const lockText = JSON.stringify({ version: 1, facts: {}, tests: {} });
const DOCS_CFG = JSON.stringify({ docsPaths: ['docs'], lockPath: 'docs/facts.lock' });

/** w: {mr, commits (oldest first: {sha, parents, email, apiPaths}), snapshots: {sha: files}, mrPaths, changesCount} */
function fakeClient(w) {
  const log = { tree: [], diff: [], inflight: 0, peak: 0 };
  const indexes = new Map();
  const rowsOf = (ref, dir, recursive) => {
    if (!indexes.has(ref)) indexes.set(ref, indexSnapshot(w.snapshots[ref]));
    const dirs = indexes.get(ref);
    const out = [];
    const walk = (d) => {
      for (const row of (dirs.get(d) || new Map()).values()) {
        out.push(row);
        if (recursive && row.type === 'tree') walk(row.path);
      }
    };
    walk(dir);
    return out;
  };
  const page = (list, q) => {
    const per = Number(q.per_page || 100);
    const n = Number(q.page || 1);
    return { json: list.slice((n - 1) * per, n * per), headers: { 'x-next-page': n * per >= list.length ? '' : String(n + 1) } };
  };
  async function answer(req) {
    const q = Object.assign({}, req.query);
    const u = new URL(req.path, 'http://x');
    for (const [k, v] of u.searchParams) q[k] = v;
    const route = u.pathname.replace(/^.*?\/projects\/\d+/, '');
    if (route === '/merge_requests/7') return { json: w.mr };
    if (route === '/merge_requests/7/commits') {
      return page(w.commits.slice().reverse().map((c) => ({ id: c.sha, short_id: c.sha.slice(0, 8), author_email: c.email, parent_ids: c.parents, title: 't' })), q);
    }
    if (route === '/merge_requests/7/diffs') return page(w.mrPaths.map((x) => ({ old_path: x, new_path: x })), q);
    let m = route.match(/^\/repository\/commits\/([^/]+)\/diff$/);
    if (m) {
      log.diff.push(m[1]);
      const c = w.commits.find((x) => x.sha === m[1]);
      return page(c.apiPaths.map((x) => ({ old_path: x, new_path: x })), q);
    }
    if (route === '/repository/tree') {
      log.tree.push({ ref: q.ref, path: q.path || '', recursive: q.recursive === 'true' });
      if (q.pagination !== 'keyset') throw new Error('tree read without keyset pagination');
      if (!w.snapshots[q.ref]) throw Object.assign(new Error('404 Tree Not Found ' + q.ref), { statusCode: 404 });
      const rows = rowsOf(q.ref, q.path || '', q.recursive === 'true');
      const off = Number(q.page_token || 0);
      const per = Number(q.per_page);
      const next = off + per;
      return { json: rows.slice(off, next), headers: next < rows.length ? { link: '<http://s/t?page_token=' + next + '>; rel="next"' } : {} };
    }
    if (route === '/repository/branches/main') return { json: { commit: { id: 'tip' } } };
    if (route === '/issues/5') return { json: { labels: ['kind::chore'], description: '' } };
    m = route.match(/^\/repository\/files\/(.+)\/raw$/);
    if (m) {
      const file = decodeURIComponent(m[1]);
      if (file === '.claude/docs-facts.json') return { text: DOCS_CFG };
      if (file === 'docs/facts.lock') return { text: lockText };
      if (file === '.claude/mcp-gitlab-config.json') return { text: JSON.stringify({ roles: { 'tech-writer': { email: TW } } }) };
    }
    throw Object.assign(new Error('404 ' + req.path), { statusCode: 404 });
  }
  return {
    log,
    async rest(req) {
      log.inflight += 1;
      log.peak = Math.max(log.peak, log.inflight);
      try {
        await new Promise((r) => setImmediate(r));
        return await answer(req);
      } finally {
        log.inflight -= 1;
      }
    },
  };
}

async function run(w) {
  w.mr = {
    sha: w.head, source_branch: 'task/5-x', target_branch: 'main', labels: [],
    changes_count: w.changesCount || String(w.mrPaths.length),
    diff_refs: { base_sha: w.base, head_sha: w.head },
  };
  const client = fakeClient(w);
  const legs = await gate.evaluateDocFirstLegs({ client, projectId: 1, mr: w.mr, mrIid: 7, naming: {} });
  const by = {};
  for (const l of legs) by[l.leg] = l.result;
  return { log: client.log, by, legs, author: by['doc-first-author'] };
}

/** A fabricated (no local object) history of `n` commits over 3600 files in 36 directories; every 10th is a merge. */
function history(seed, n, overflow) {
  const files = {};
  for (let d = 0; d < 36; d += 1) for (let f = 0; f < 100; f += 1) files['src/m' + (d % 6) + '/d' + d + '/f' + f + '.js'] = 'v0';
  const base = sha1(seed + 'base');
  const snapshots = { [base]: files };
  const commits = [];
  let prev = base;
  let cur = files;
  const touched = new Set();
  for (let i = 0; i < n; i += 1) {
    const sha = sha1(seed + i);
    const merge = i % 10 === 9;
    const d = i % 36;
    const file = 'src/m' + (d % 6) + '/d' + d + '/f' + (i % 100) + '.js';
    cur = Object.assign({}, cur, { [file]: 'v' + (i + 1) });
    snapshots[sha] = cur;
    touched.add(file);
    commits.push({ sha, parents: merge ? [prev, sha1('other')] : [prev], email: CODER, apiPaths: [file] });
    prev = sha;
  }
  return { base, head: prev, snapshots, commits, mrPaths: [...touched], changesCount: overflow ? '1+' : undefined };
}

async function main() {
  process.env.MCP_GITLAB_PROJECT_CONFIG = '.claude/mcp-gitlab-config.json';
  const outside = path.join(workDir, 'not-a-repo');
  fs.mkdirSync(outside, { recursive: true });
  process.chdir(outside);

  // 150 commits with merges over several thousand files, overflowed MR, no local objects. Every listing needed:
  // the MR's base/head comparison (root, src, 6 groups, 36 directories, both sides = 88 listings) and, for each
  // non-merge commit, the root, src, one group and one directory of the commit and of its first parent, each once.
  const w = history('a', 150, true);
  const r = await run(w);
  const sides = new Set();
  for (const c of w.commits.filter((x) => x.parents.length === 1)) for (const s of [c.parents[0], c.sha]) sides.add(s);
  sides.delete(w.base);
  sides.delete(w.head);
  const bound = 88 + sides.size * 4;
  check('A-tree-requests-bounded-by-changed-dirs', r.log.tree.length <= bound, r.log.tree.length + ' tree requests, bound ' + bound);
  check('A-no-commit-diff-read', r.log.diff.length === 0, r.log.diff.length + ' commit diff reads');
  check('A-verdict-reads-every-commit', r.by['doc-first-inputs'] === undefined, JSON.stringify(r.legs));
  check('A-fixed-concurrency', r.log.peak > 1 && r.log.peak <= lib.CONCURRENCY, 'peak ' + r.log.peak);
  check('A-flat-listings-only', r.log.tree.every((t) => !t.recursive), 'a recursive walk happened');
  const again = await run(w);
  const inner = again.log.tree.filter((t) => t.ref !== w.base && t.ref !== w.head);
  check('A2-second-call-no-commit-read', inner.length === 0 && again.log.diff.length === 0, JSON.stringify(inner.slice(0, 3)) + again.log.diff.length);
  check('A2-second-call-same-verdict', same(again.legs, r.legs), JSON.stringify(again.legs));

  // results stay in commit order under concurrency: a fact-file series by a non-Tech-Writer.
  {
    const h = history('order', 25, false);
    h.commits.forEach((c) => { c.apiPaths = [FACT, c.apiPaths[0]]; });
    h.mrPaths = [FACT, ...h.commits.filter((c) => c.parents.length === 1).map((c) => c.apiPaths[1])];
    h.mrPaths = [...new Set(h.mrPaths)];
    const o = await run(h);
    const want = h.commits.filter((c) => c.parents.length === 1).map((c) => c.sha);
    check('A3-results-in-commit-order', o.author !== undefined && same(o.author.offendingCommits, want), JSON.stringify(o.legs));
    check('A3-diffs-concurrent-and-bounded', o.log.peak > 1 && o.log.peak <= lib.CONCURRENCY && o.log.diff.length === want.length && o.log.tree.length === 0, o.log.peak + '/' + o.log.diff.length);
  }

  await localCases();
  await cacheCases();
  await treeCases();
  finish();
}

// ---- local repository --------------------------------------------------------------------------------
const GIT_ENV = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
});
function git(repo, args, input) {
  return cp.execFileSync('git', args, { cwd: repo, env: GIT_ENV, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).replace(/\n$/, '');
}
/** Writes a tree of {path: content | {gitlink}} without touching the file system, so any byte can be in a name. */
function writeTree(repo, files) {
  const here = new Map();
  const subs = new Map();
  for (const [p, v] of Object.entries(files)) {
    const i = p.indexOf('/');
    if (i < 0) here.set(p, v);
    else {
      const d = p.slice(0, i);
      if (!subs.has(d)) subs.set(d, {});
      subs.get(d)[p.slice(i + 1)] = v;
    }
  }
  let input = '';
  for (const [name, v] of here) {
    if (typeof v === 'object') input += '160000 commit ' + v.gitlink + '\t' + name + '\0';
    else input += '100644 blob ' + git(repo, ['hash-object', '-w', '--stdin'], v) + '\t' + name + '\0';
  }
  for (const [name, sub] of subs) input += '040000 tree ' + writeTree(repo, sub) + '\t' + name + '\0';
  return git(repo, ['mktree', '-z', '--missing'], input);
}
function commit(repo, files, parents) {
  const args = ['commit-tree', writeTree(repo, files), '-m', 'c'];
  for (const p of parents) args.push('-p', p);
  return git(repo, args);
}
function newRepo(name) {
  const repo = path.join(workDir, name);
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ['init', '-q']);
  git(repo, ['config', 'core.protectNTFS', 'false']);
  return repo;
}
function snapshotDir(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name !== 'config') {
        const s = fs.statSync(p);
        out.push(p + ' ' + s.size + ' ' + s.mtimeMs);
      }
    }
  };
  walk(dir);
  return out.sort();
}
const looseFile = (repo, id) => path.join(repo, '.git', 'objects', id.slice(0, 2), id.slice(2));
function removeObject(repo, id) {
  const file = looseFile(repo, id);
  fs.chmodSync(file, 0o666);
  const bytes = fs.readFileSync(file);
  fs.unlinkSync(file);
  return () => fs.writeFileSync(file, bytes);
}

async function read(parent, sha, cwd) {
  const got = await lib.readLocalCommitPaths(parent, sha, cwd);
  return got === null ? null : got.slice().sort();
}

async function localCases() {
  const repo = newRepo('repo');
  const odd = ['dir with space/a b.js', 'q"uote.js', 'юникод/файл.js', 'new\nline.js', ' lead.js'];
  const f0 = { 'keep.js': 'k', 'old/name.js': 'same content, long enough to be a rename candidate\n', 'sub/x.js': '1', 'gone.js': 'g', mod: { gitlink: '1'.repeat(40) } };
  const c0 = commit(repo, f0, []);
  const f1 = Object.assign({}, f0, { mod: { gitlink: '2'.repeat(40) }, 'sub/x.js': '2' });
  delete f1['gone.js'];
  delete f1['old/name.js'];
  f1['new/name.js'] = f0['old/name.js'];
  for (const p of odd) f1[p] = 'odd';
  const c1 = commit(repo, f1, [c0]);
  const f2 = Object.assign({}, f1, { 'sub/y.js': 'y' });
  const c2 = commit(repo, f2, [c1]);
  const f3 = Object.assign({}, f2, { [FACT]: 'fact' });
  const c3 = commit(repo, f3, [c2]);
  const merge = commit(repo, Object.assign({}, f3, { 'merged.js': 'm' }), [c3, c0]);
  git(repo, ['update-ref', 'refs/heads/main', merge]);

  const want1 = ['gone.js', 'mod', 'new/name.js', 'old/name.js', 'sub/x.js', ...odd].sort();
  check('B-exact-paths-rename-two-odd-names-gitlink', same(await read(c0, c1, repo), want1), JSON.stringify(await read(c0, c1, repo)));
  check('B-merge-against-first-parent', same(await read(c3, merge, repo), ['merged.js']), JSON.stringify(await read(c3, merge, repo)));
  check('B-empty-commit', same(await read(c1, c1, repo), []), 'identical trees');

  // hostile repository, user and system config, and inherited GIT_* variables: the same answer.
  fs.writeFileSync(path.join(repo, '.gitmodules'), '[submodule "mod"]\n\tpath = mod\n\turl = x\n\tignore = all\n');
  const before = snapshotDir(repo);
  const hostileHome = path.join(workDir, 'hostile-home');
  fs.mkdirSync(hostileHome, { recursive: true });
  const hostileCfg = '[diff]\n\trenames = copies\n\texternal = false\n\trelative = true\n\tignoreSubmodules = all\n\torderFile = nowhere\n[core]\n\tquotepath = true\n\tattributesFile = nowhere\n';
  fs.writeFileSync(path.join(hostileHome, '.gitconfig'), hostileCfg);
  const savedCfg = fs.readFileSync(path.join(repo, '.git', 'config'), 'utf8');
  fs.writeFileSync(path.join(repo, '.git', 'config'), savedCfg + '[diff]\n\trenames = copies\n\texternal = false\n\trelative = true\n\tignoreSubmodules = all\n[core]\n\tquotepath = true\n[submodule "mod"]\n\tpath = mod\n\tignore = all\n');
  const inherited = {
    HOME: hostileHome, XDG_CONFIG_HOME: hostileHome, GIT_CONFIG_GLOBAL: path.join(hostileHome, '.gitconfig'), GIT_CONFIG_SYSTEM: path.join(hostileHome, '.gitconfig'),
    GIT_DIR: path.join(workDir, 'nowhere'), GIT_OBJECT_DIRECTORY: path.join(workDir, 'nowhere'), GIT_WORK_TREE: workDir, GIT_EXTERNAL_DIFF: 'false',
    GIT_CONFIG_PARAMETERS: "'diff.ignoreSubmodules=all'", GIT_DIFF_OPTS: '--unified=0', GIT_CONFIG_COUNT: 'broken',
  };
  const saved = {};
  for (const [k, v] of Object.entries(inherited)) { saved[k] = process.env[k]; process.env[k] = v; }
  check('B-hostile-config-and-env', same(await read(c0, c1, repo), want1), JSON.stringify(await read(c0, c1, repo)));
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.writeFileSync(path.join(repo, '.git', 'config'), savedCfg);
  check('B-no-write', same(snapshotDir(repo), before), 'repository files changed');

  // git replace, a graft and a shallow boundary cannot change the answer.
  git(repo, ['replace', c1, c2]);
  check('B-replace-ignored', same(await read(c0, c1, repo), want1), JSON.stringify(await read(c0, c1, repo)));
  git(repo, ['replace', '-d', c1]);
  fs.mkdirSync(path.join(repo, '.git', 'info'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.git', 'info', 'grafts'), c1 + ' ' + c2 + '\n');
  fs.writeFileSync(path.join(repo, '.git', 'shallow'), c1 + '\n');
  check('B-graft-and-shallow-ignored', same(await read(c0, c1, repo), want1), JSON.stringify(await read(c0, c1, repo)));
  fs.unlinkSync(path.join(repo, '.git', 'info', 'grafts'));
  fs.unlinkSync(path.join(repo, '.git', 'shallow'));

  // a linked worktree answers like the main one.
  const wt = path.join(workDir, 'linked');
  git(repo, ['worktree', 'add', '-q', '--no-checkout', '--detach', wt, c0]);
  check('B-linked-worktree', same(await read(c0, c1, wt), want1), 'linked worktree');

  // every doubt is null, never a partial list.
  const nowhere = path.join(workDir, 'not-a-repo');
  check('B-not-a-repository', (await read(c0, c1, nowhere)) === null, 'not a repository');
  check('B-missing-commit', (await read(c0, 'e'.repeat(40), repo)) === null, 'missing commit');
  check('B-missing-parent', (await read('e'.repeat(40), c1, repo)) === null, 'missing parent');
  check('B-short-sha', (await read(c0.slice(0, 8), c1, repo)) === null, 'short sha');
  check('B-no-parent', (await read(null, c1, repo)) === null, 'no parent');
  const pathKeys = Object.keys(process.env).filter((k) => k.toUpperCase() === 'PATH');
  const savedPaths = pathKeys.map((k) => process.env[k]);
  for (const k of pathKeys) process.env[k] = path.join(workDir, 'nowhere');
  check('B-no-git', (await read(c0, c1, repo)) === null, 'no git on PATH');
  pathKeys.forEach((k, i) => { process.env[k] = savedPaths[i]; });
  const rec = ':100644 100644 ' + 'a'.repeat(40) + ' ' + 'b'.repeat(40) + ' M\0';
  check('B-whole-output-accepted', same(lib.parseRawDiff(Buffer.from(rec + 'x.js\0')), ['x.js']), 'one record');
  for (const [label, buf] of [
    ['cut-in-path', Buffer.from(rec + 'x.j')],
    ['cut-in-next-header', Buffer.from(rec + 'x.js\0:10')],
    ['header-without-path', Buffer.from(rec + 'x.js\0' + rec)],
    ['bad-header', Buffer.from('warning: x\0x.js\0')],
    ['empty-path', Buffer.from(rec + '\0')],
    ['not-utf8', Buffer.concat([Buffer.from(rec), Buffer.from([0xff, 0x00])])],
  ]) {
    check('B-output-' + label + '-rejected', lib.parseRawDiff(buf) === null, 'accepted');
  }

  // through the gate: all local -> no per-commit API read at all, merges included; a missing object -> only that commit.
  const list = [
    { sha: c1, parents: [c0], email: CODER, apiPaths: want1 },
    { sha: c2, parents: [c1], email: CODER, apiPaths: ['sub/y.js'] },
    { sha: c3, parents: [c2], email: CODER, apiPaths: ['sub/y.js'] },
    { sha: merge, parents: [c3, c0], email: CODER, apiPaths: [] },
  ];
  const world = (over) => Object.assign({ base: c0, head: merge, commits: list, mrPaths: [...want1, 'sub/y.js', FACT, 'merged.js'], snapshots: {} }, over);
  process.chdir(repo);
  lib.clearCache();
  let g = await run(world());
  check('C-local-no-api-commit-read', g.log.diff.length === 0 && g.log.tree.length === 0, JSON.stringify(g.log));
  // MCP-MR-52: c3's API diff would hide the fact file; the local read cannot.
  check('C-local-read-has-no-truncation-gap', g.author.ok === false && same(g.author.offendingCommits, [c3]), JSON.stringify(g.author));
  lib.clearCache();
  g = await run(world({ changesCount: '1+', snapshots: { [c0]: { a: '1' }, [merge]: Object.fromEntries([...want1, 'sub/y.js', FACT, 'merged.js'].map((p) => [p, '2']).concat([['a', '1']])) } }));
  check('C-overflow-local-no-per-commit-read', g.log.diff.length === 0 && g.log.tree.every((t) => t.ref === c0 || t.ref === merge) && g.by['doc-first-inputs'] === undefined, JSON.stringify(g.by['doc-first-inputs'] || g.log.tree));
  lib.clearCache();
  // c2 adds sub/y.js, c3 keeps that subtree: both need it, c1 does not.
  const restore = removeObject(repo, git(repo, ['rev-parse', c2 + ':sub']));
  g = await run(world({ head: c3, commits: list.slice(0, 3), mrPaths: [...want1, 'sub/y.js', FACT] }));
  check('C-missing-object-only-affected-commit', same(g.log.diff, [c2]) && g.log.tree.length === 0, JSON.stringify(g.log));
  restore();
  const c4 = commit(repo, Object.assign({}, f3, { 'z/only.js': '4' }), [c3]);
  removeObject(repo, git(repo, ['rev-parse', c4 + ':z']));
  lib.clearCache();
  g = await run(world({ head: c4, commits: [...list.slice(0, 3), { sha: c4, parents: [c3], email: CODER, apiPaths: ['z/only.js'] }], mrPaths: [...want1, 'sub/y.js', FACT, 'z/only.js'] }));
  check('C-one-missing-object-one-commit', same(g.log.diff, [c4]) && g.log.tree.length === 0, JSON.stringify(g.log));
  process.chdir(nowhere);

  // a partial clone never fetches.
  const origin = newRepo('origin');
  const o0 = commit(origin, { 'd/a.js': '1' }, []);
  const o1 = commit(origin, { 'd/a.js': '2' }, [o0]);
  git(origin, ['update-ref', 'HEAD', o1]);
  git(origin, ['config', 'uploadpack.allowFilter', 'true']);
  const partial = path.join(workDir, 'partial');
  git(workDir, ['clone', '-q', '--no-checkout', '--filter=tree:0', 'file://' + origin.replace(/\\/g, '/'), partial]);
  const objects = snapshotDir(path.join(partial, '.git', 'objects'));
  check('D-partial-clone-null', (await read(o0, o1, partial)) === null, 'partial clone answered');
  check('D-partial-clone-no-fetch', same(snapshotDir(path.join(partial, '.git', 'objects')), objects), 'objects were fetched');
}

async function cacheCases() {
  // an API commit diff accepted in a not-overflowed MR never stands in once the MR overflowed.
  lib.clearCache();
  const h = history('b', 3, false);
  let r = await run(h);
  check('E-first-call-reads-diffs', r.log.diff.length === 3 && r.log.tree.length === 0, JSON.stringify(r.log));
  r = await run(h);
  check('E-second-call-reads-none', r.log.diff.length === 0 && r.log.tree.length === 0, JSON.stringify(r.log));
  h.changesCount = '1+';
  r = await run(h);
  check('E-kept-diff-not-used-on-overflow', r.log.diff.length === 0 && r.log.tree.some((t) => t.ref === h.commits[1].sha), JSON.stringify(r.log.tree.length));
  // nothing is kept from a call that refused.
  lib.clearCache();
  const bad = history('c', 3, false);
  bad.mrPaths = [...bad.mrPaths, 'ghost.js'];
  r = await run(bad);
  check('E-refused', r.by['doc-first-inputs'] && /ghost\.js/.test(r.by['doc-first-inputs'].reason), JSON.stringify(r.legs));
  check('E-refused-keeps-nothing', lib.cacheGet(1, bad.commits[0].sha) === undefined, 'kept');
  // key: project and full sha; bounded size, oldest out.
  lib.clearCache();
  lib.cachePut(1, 'a'.repeat(40), ['x'], true);
  check('E-key-has-project', lib.cacheGet(2, 'a'.repeat(40)) === undefined && lib.cacheGet(1, 'a'.repeat(40)) !== undefined, 'project key');
  lib.cachePut(1, 'short', ['x'], true);
  check('E-short-sha-not-kept', lib.cacheGet(1, 'short') === undefined, 'kept');
  for (let i = 0; i <= lib.CACHE_MAX_ENTRIES; i += 1) lib.cachePut(1, sha1('n' + i), ['x'], true);
  check('E-entry-bound', lib.cacheGet(1, sha1('n0')) === undefined && lib.cacheGet(1, sha1('n' + lib.CACHE_MAX_ENTRIES)) !== undefined, 'bound');
  lib.clearCache();
  lib.cachePut(1, 'b'.repeat(40), new Array(lib.CACHE_MAX_PATHS + 1).fill('p'), true);
  check('E-path-bound', lib.cacheGet(1, 'b'.repeat(40)) === undefined, 'oversized list kept');
}

async function treeCases() {
  const { diffCommitTrees, diffTreeFiles, walkRecursiveTreeFiles } = require(path.join(toolsDir, 'lib', 'repo-tree.cjs'));
  const a = { 'keep/a': '1', 'keep/b': '1', f: '1', 'd/x/y': '1', 'gone/deep/er': '1', same: '1', 'mix/q': '1' };
  const b = { 'keep/a': '1', 'keep/b': '1', 'f/now/dir': '1', d: '1', 'added/deep/er': '1', 'added/two': '2', same: '1', 'mix/q': '2' };
  const w = { snapshots: { one: a, two: b }, commits: [] };
  const got = await diffCommitTrees(fakeClient(w), 1, 'one', 'two');
  const walker = fakeClient(w);
  const full = diffTreeFiles(await walkRecursiveTreeFiles(walker, 1, 'one'), await walkRecursiveTreeFiles(walker, 1, 'two'));
  check('F-same-set-as-two-full-walks', same(got, full), JSON.stringify(got));
  const c2 = fakeClient(w);
  await diffCommitTrees(c2, 1, 'one', 'two');
  check('F-unchanged-directory-not-listed', !c2.log.tree.some((t) => t.path.startsWith('keep')), JSON.stringify(c2.log.tree));
  const n = c2.log.tree.length;
  await diffCommitTrees(c2, 1, 'one', 'two');
  check('F-listing-kept-for-the-call', c2.log.tree.length === n, c2.log.tree.length + ' vs ' + n);
  let err = null;
  try { await diffCommitTrees(fakeClient(w), 1, 'one', 'absent'); } catch (e) { err = e; }
  check('F-unreadable-tree-names-its-commit', err !== null && err.treeSha === 'absent', String(err && err.message));
  require(path.join(toolsDir, 'lib', 'repo-tree.cjs')).clearListings();
  const empty = fakeClient(w);
  const rest = empty.rest;
  empty.rest = async (req) => (req.query && req.query.path ? { json: [], headers: {} } : rest(req));
  err = null;
  try { await diffCommitTrees(empty, 1, 'one', 'two'); } catch (e) { err = e; }
  check('F-empty-listing-of-a-non-empty-tree-refused', err !== null && /empty/.test(err.message), String(err && err.message));

  // two comparisons share the listings of a directory: a failed read is reported by each under its own commit.
  const files = { p: { 'sub/a': '1' }, c: { 'sub/a': '2' } };
  const pairs = { snapshots: { p1: files.p, c1: files.c, p2: files.p, c2: files.c }, commits: [] };
  const failingFor = (refs) => {
    const client = fakeClient(pairs);
    const inner = client.rest;
    client.rest = async (req) => {
      if (req.query && req.query.path === 'sub' && refs.includes(req.query.ref)) {
        await new Promise((r) => setImmediate(r));
        throw Object.assign(new Error('boom at ' + req.query.ref), { statusCode: 500 });
      }
      return inner(req);
    };
    return client;
  };
  const both = (client) => Promise.allSettled([diffCommitTrees(client, 1, 'p1', 'c1'), diffCommitTrees(client, 1, 'p2', 'c2')]);
  let out = await both(failingFor(['p1', 'p2', 'c1', 'c2']));
  check(
    'F-shared-failure-names-own-commit',
    same(out.map((o) => o.reason && [o.reason.treeSha, o.reason.message, o.reason.statusCode]), [['p1', 'boom at p1', 500], ['p2', 'boom at p2', 500]]),
    JSON.stringify(out.map((o) => o.reason && [o.reason.treeSha, o.reason.message])),
  );
  out = await both(failingFor(['p1']));
  check('F-failure-of-another-caller-not-inherited', out[0].status === 'rejected' && out[1].status === 'fulfilled', JSON.stringify(out.map((o) => o.status)));
  // the same for a flat listing that waits on a recursive one in flight.
  const { listDirectory } = require(path.join(toolsDir, 'lib', 'repo-tree.cjs'));
  const client = failingFor(['p1']);
  out = await Promise.allSettled([listDirectory(client, 1, 'p1', 'sub', 't1', true), listDirectory(client, 1, 'p2', 'sub', 't1', false)]);
  check('F-flat-after-failed-recursive-reads-itself', out[0].status === 'rejected' && out[1].status === 'fulfilled' && out[1].value.has('a'), JSON.stringify(out.map((o) => o.status)));

  await keptAndSharedCases();

  // mapBounded throws the failure of the earliest item, not the first one to happen, and starts nothing after it.
  const started = [];
  err = null;
  try {
    await lib.mapBounded(Array.from({ length: 20 }, (_x, i) => i), async (i) => {
      started.push(i);
      await new Promise((r) => setTimeout(r, i === 0 ? 30 : 1));
      if (i < 2) throw new Error('item ' + i);
    });
  } catch (e) { err = e; }
  check('F-earliest-item-error', err !== null && err.message === 'item 0', String(err && err.message));
  check('F-nothing-started-after-a-failure', started.length === lib.CONCURRENCY, started.length + ' started');
}

/** MCP-MR-53 (listings by tree id for the life of the process), MCP-MR-61 (concurrent readers), MCP-MR-57. */
async function keptAndSharedCases() {
  const { diffCommitTrees, clearListings } = require(path.join(toolsDir, 'lib', 'repo-tree.cjs'));
  const base = sha1('base-commit');
  const head = sha1('head-commit');
  const snapshots = { [base]: { 'a/b/f': '1', 'c/g': '1' }, [head]: { 'a/b/f': '2', 'c/g': '1' } };
  const w = { snapshots, commits: [] };
  const later = () => new Promise((r) => setTimeout(r, 5));
  /** A client whose tree reads take a while; `refuse()` true makes every later read throw, as an aborted call's does. */
  const slow = (refuse = () => false) => {
    const client = fakeClient(w);
    const inner = client.rest;
    client.rest = async (req) => {
      if (refuse()) throw new Error('aborted');
      await later();
      if (refuse()) throw new Error('aborted');
      return inner(req);
    };
    return client;
  };
  const listed = (client) => client.log.tree.map((t) => t.ref + ':' + t.path);

  clearListings();
  const one = slow();
  const two = slow();
  const [x, y] = await Promise.all([diffCommitTrees(one, 1, base, head), diffCommitTrees(two, 1, base, head)]);
  const all = listed(one).concat(listed(two));
  check('G-concurrent-callers-one-read-each', all.length === 6 && new Set(all).size === 6 && same(x, y), JSON.stringify(all));
  const third = slow();
  await diffCommitTrees(third, 1, base, head);
  check('G-later-call-reads-no-kept-listing', third.log.tree.length === 0, JSON.stringify(listed(third)));
  const other = slow();
  await diffCommitTrees(other, 2, base, head);
  check('G-kept-by-project', other.log.tree.length === 6, String(other.log.tree.length));

  clearListings();
  let aborted = false;
  const leaver = slow(() => aborted);
  const stayer = slow();
  const out = Promise.allSettled([diffCommitTrees(leaver, 1, base, head), diffCommitTrees(stayer, 1, base, head)]);
  aborted = true;
  const [gone, stayed] = await out;
  check('G-abort-of-one-caller-does-not-fail-the-other', gone.status === 'rejected' && stayed.status === 'fulfilled' && same(stayed.value, x), JSON.stringify([gone.status, stayed.status]));

  // a failed read is not kept.
  clearListings();
  try { await diffCommitTrees(slow(() => true), 1, base, head); } catch (_e) { /* expected */ }
  const again = slow();
  await diffCommitTrees(again, 1, base, head);
  check('G-failed-read-not-kept', again.log.tree.length === 6, String(again.log.tree.length));

  // one commit's paths: concurrent readers share one read, a failed one is each caller's own.
  let loads = 0;
  const load = async () => { loads += 1; await later(); return ['p']; };
  const both = await Promise.all([lib.shareRead('k', load), lib.shareRead('k', load)]);
  check('G-shared-commit-read', loads === 1 && same(both, [['p'], ['p']]), loads + ' loads');
  await lib.shareRead('k', load);
  check('G-finished-read-is-not-held', loads === 2, loads + ' loads');
  const failing = (who) => async () => { await later(); throw new Error(who); };
  const errs = await Promise.allSettled([lib.shareRead('f', failing('first')), lib.shareRead('f', failing('second'))]);
  check('G-each-caller-words-its-own-failure', errs[0].reason.message === 'first' && errs[1].reason.message === 'second', JSON.stringify(errs.map((e) => e.reason && e.reason.message)));

  // through the gate: progress names which commit of how many (MCP-MR-56), and a second call for the same head reads
  // no directory again.
  lib.clearCache();
  clearListings();
  const commits = [1, 2, 3].map((i) => sha1('commit-' + i));
  const tree = { [base]: { 'src/a.js': '0', 'src/b.js': '0' } };
  commits.forEach((c, i) => { tree[c] = { 'src/a.js': String(i + 1), 'src/b.js': String(i + 1) }; });
  const world = {
    snapshots: tree,
    mr: { iid: 7, sha: commits[2], source_branch: 'task/5-x', target_branch: 'main', labels: [], changes_count: '1+', diff_refs: { base_sha: base, head_sha: commits[2] } },
    mrPaths: ['src/a.js', 'src/b.js'],
    commits: commits.map((c, i) => ({ sha: c, parents: [i === 0 ? base : commits[i - 1]], email: CODER, apiPaths: ['src/a.js', 'src/b.js'] })),
  };
  const messages = [];
  const call = { progress: (m) => messages.push(m) };
  const first = fakeClient(world);
  const legs = await gate.evaluateDocFirstLegs({ client: first, projectId: 1, mr: world.mr, mrIid: 7, naming: {}, call });
  check('G-gate-ran', !legs.some((l) => l.result.rule === 'doc-first-inputs' && l.result.ok === false), JSON.stringify(legs));
  const trees = listed(first);
  check('G-each-listing-read-once-in-a-range', trees.length > 0 && new Set(trees).size === trees.length, JSON.stringify(trees));
  check('G-progress-n-of-m', [1, 2, 3].every((n) => messages.some((m) => m.includes('commit ' + n + ' of 3'))), JSON.stringify(messages));
  const second = fakeClient(world);
  await gate.evaluateDocFirstLegs({ client: second, projectId: 1, mr: world.mr, mrIid: 7, naming: {}, call });
  check('G-second-call-reads-no-directory', second.log.tree.length === 0, JSON.stringify(listed(second)));
}

function finish() {
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-commit-paths.test.sh cases passed (150-commit overflow read by changed directories, fixed concurrency in commit order, ' +
      'second call reads no commit; local git: odd names, rename as two paths, merge, hostile config/env, replace/graft/shallow, linked worktree, ' +
      'every doubt falls back, no write, no partial-clone fetch; cache key/bound/trust; level-by-level tree comparison)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$WORK_DIR/run.cjs"
