#!/bin/sh
# Report facts checked here (docs/report/mining.md):
#   REP-MINE-8 - an unreadable or incomplete diff is never recorded as a false number
#
# Tool facts checked here (docs/mcp/tool-reference.md):
#   MCPT-3 - branch_compare lists every changed file between two refs
# ---------------------------------------------------------------------------
# Oracle for Task #1168 (child of #1165): report mining and branch_compare for an MR / compare range over GitLab's diff
# limits. Measured on back/core!900: 1702 changed paths, changes_count "239+", 232 entries served by GET
# /merge_requests/:iid/diffs; GET /repository/compare is capped at 1000 entries with no truncation flag. The code of
# tooling/mcp-gitlab/tools/lib/report-mining.cjs, tools/branch-compare.cjs and tools/report-finalize.cjs is driven
# against one HTTP stub of the real GitLab shapes (the tree endpoint honours keyset pagination only).
#
# Cases:
#   1. mineReportFields on the overflowed MR: files_changed 1702 and modules from the complete path set; loc counts only
#      the 232 served entries; loc_unmeasured_reason names the overflow and the 1470 paths with no diff served.
#   2. mineReportFields on the mr-less compare path: the changed paths always come from the tree diff. A compare capped at
#      1000 of 1702, and one truncated to 600 with no marker, both give files_changed 1702, loc over the served entries and
#      a reason naming the unserved count (702 / 1102); a genuine 1000-entry range is not flagged; a small complete one is
#      unchanged. 2b: a token error propagates unchanged; a reader refusal stays code-diff-unreadable.
#   3. a complete MR (plain changes_count equal to the entries) keeps the old shape: reason null, nothing from the trees.
#   4. branch_compare: filesChanged from the tree diff with filesSource "tree-diff" for a capped, a short and a genuine
#      1000-entry compare (1702 / 1702 / 1000), commits from compare.
#   5. report_finalize on the overflowed MR: a pattern testsAdded rule is not derived and its refusal names the
#      overflow; the caller's number is then accepted; a fixed rule is unaffected; the report carries 1702 files.
#   6. report_finalize on a complete MR still derives the pattern count.
# Self-contained (local http stub, no token, no network). Picked up by the tests-core CI job's tests/mcp-gitlab-*.test.sh
# glob. Usage: sh tests/mcp-gitlab-report-mining-overflow.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export TREE_LISTING="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/tree-listing.cjs"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
TOOLS_DIR="$SCRIPT_DIR/../tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-mining-overflow-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const { treeListing } = require(process.env.TREE_LISTING);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-mining-overflow-1234567890\n', 'utf8');

const PROJECT_ID = 1;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}
function assertEq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) fail(label, 'expected ' + e + ', got ' + a);
}

const reportOpen = require(path.join(toolsDir, 'report-open.cjs'));
const reportFinalize = require(path.join(toolsDir, 'report-finalize.cjs'));
const reportGet = require(path.join(toolsDir, 'report-get.cjs'));
const branchCompare = require(path.join(toolsDir, 'branch-compare.cjs'));
const { mineReportFields } = require(path.join(toolsDir, 'lib', 'report-mining.cjs'));
const { restPaginated, GitlabTokenError } = require(path.join(toolsDir, '..', 'gitlab.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

let currentConfig = null;
ctxLib.getProjectConfig = () => currentConfig;
function configWith(extra) {
  return Object.assign({ schema: 'kekrop-mcp-gitlab-config/1', host: 'http://x', projectPath: 'g/p', projectId: 1, defaultBranch: 'master', labels: {}, roles: {} }, extra);
}

// ---- the measured range: 3000-file base tree, 1000 files modified, 702 added => 1702 changed paths
const BASE = 'b'.repeat(40);
const HEAD = 'a'.repeat(40);
const blob = (id) => ({ id, mode: '100644' });
const baseFiles = {};
for (let i = 0; i < 3000; i += 1) baseFiles['src/f' + i + '.md'] = blob('b' + i);
const headFiles = Object.assign({}, baseFiles);
for (let i = 0; i < 1000; i += 1) headFiles['src/f' + i + '.md'] = blob('h' + i);
for (let i = 0; i < 702; i += 1) headFiles['new/n' + i + '.md'] = blob('n' + i);
function treeRows(files) {
  const rows = [];
  const dirs = new Set();
  for (const [p, f] of Object.entries(files)) {
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
    rows.push({ id: f.id, name: parts[parts.length - 1], type: 'blob', path: p, mode: f.mode });
  }
  for (const d of dirs) rows.push({ id: 'tree-' + d, name: d.split('/').pop(), type: 'tree', path: d, mode: '040000' });
  return rows.sort((a, b) => (a.path < b.path ? -1 : 1));
}
const treesFull = treeRows(headFiles);
const head1000 = Object.assign({}, baseFiles);
for (let i = 0; i < 1000; i += 1) head1000['src/f' + i + '.md'] = blob('h' + i);
const trees1000 = treeRows(head1000);
const headSmall = Object.assign({}, baseFiles);
for (let i = 0; i < 3; i += 1) headSmall['src/f' + i + '.md'] = blob('h' + i);
const treesSmall = treeRows(headSmall);
// The server keeps a listing by sha or tree id for its whole life; a sha that now names another tree drops them.
const { clearListings } = require(path.join(toolsDir, 'lib', 'repo-tree.cjs'));
const trees = new Proxy({ [BASE]: treeRows(baseFiles), [HEAD]: treesFull }, {
  set(target, sha, rows) {
    clearListings();
    target[sha] = rows;
    return true;
  },
});
const BODY = '@@ -1 +1 @@\n-old\n+new\n';
const served = (n) => Array.from({ length: n }, (_, i) => ({ old_path: 'src/f' + i + '.md', new_path: 'src/f' + i + '.md', diff: BODY, collapsed: false, too_large: false }));

// ---- stub state
const mrs = {}; // iid -> {changes_count, diffs}
let compareDiffs = [];
let compareCommits = [{ id: 'c1', short_id: 'c1', title: 't', message: 'm', author_name: 'a', authored_date: '2026-01-01T00:00:00Z' }];
let treeRequests = 0;
const notesByTask = {};
let nextId = 1;
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const base = '/api/v4/projects/' + PROJECT_ID;
    let parsedBody = {};
    if (bodyText) {
      try { parsedBody = JSON.parse(bodyText); } catch (e) { parsedBody = {}; }
    }
    function send(status, obj, extra) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extra));
      res.end(JSON.stringify(obj));
    }
    let m;
    if (pathname === base + '/repository/tree') {
      treeRequests += 1;
      const ref = url.searchParams.get('ref');
      const all = trees[ref];
      if (!all) { send(404, { message: 'no tree ' + ref }); return; }
      const rowsAt = treeListing(all, url.searchParams.get("path") || "", url.searchParams.get("recursive") === "true");
      const perPage = Number(url.searchParams.get('per_page'));
      // anything but keyset pagination gets the truncated first page the real endpoint would give
      if (url.searchParams.get('pagination') !== 'keyset') { send(200, rowsAt.slice(0, 20)); return; }
      const offset = url.searchParams.get('page_token') ? Number(url.searchParams.get('page_token')) : 0;
      const rows = rowsAt.slice(offset, offset + perPage);
      const hasNext = offset + perPage < rowsAt.length;
      send(200, rows, hasNext ? { Link: '<http://stub/x?page_token=' + (offset + perPage) + '&pagination=keyset>; rel="next"' } : {});
      return;
    }
    if (pathname === base + '/repository/merge_base') {
      send(200, { id: BASE });
      return;
    }
    if ((m = pathname.match(new RegExp('^' + base + '/repository/commits/([^/]+)$')))) {
      send(200, { id: HEAD, short_id: HEAD.slice(0, 8) });
      return;
    }
    if (pathname === base + '/repository/compare') {
      send(200, { commits: compareCommits, diffs: compareDiffs, compare_timeout: false, compare_same_ref: false });
      return;
    }
    if ((m = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)/diffs$')))) {
      const mr = mrs[m[1]];
      const page = Number(url.searchParams.get('page') || 1);
      const perPage = Number(url.searchParams.get('per_page') || 20);
      const list = mr ? mr.diffs : [];
      send(200, list.slice((page - 1) * perPage, page * perPage), { 'X-Next-Page': page * perPage >= list.length ? '' : String(page + 1) });
      return;
    }
    if ((m = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)/commits$')))) {
      send(200, [{ id: 'c1' }, { id: 'c2' }], { 'X-Next-Page': '' });
      return;
    }
    if ((m = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)/discussions$')))) {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    if ((m = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)$')))) {
      const mr = mrs[m[1]];
      if (!mr) { send(404, { message: 'no mr' }); return; }
      send(200, { iid: Number(m[1]), state: 'merged', sha: HEAD, changes_count: mr.changes_count, diff_refs: { base_sha: BASE, head_sha: HEAD, start_sha: BASE } });
      return;
    }
    if (pathname === base + '/pipelines' && req.method === 'GET') {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    if (pathname === base && req.method === 'GET') {
      send(200, { default_branch: 'master' });
      return;
    }
    if ((m = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/resource_label_events$')))) {
      send(200, DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    if ((m = pathname.match(new RegExp('^' + base + '/issues/(\\d+)$'))) && req.method === 'GET') {
      send(200, { state: 'opened', closed_at: null });
      return;
    }
    const notesMatch = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/notes(?:/(\\d+))?$'));
    if (notesMatch) {
      const notes = notesByTask[notesMatch[1]] || (notesByTask[notesMatch[1]] = []);
      if (!notesMatch[2]) {
        if (req.method === 'GET') { send(200, notes, { 'X-Next-Page': '' }); return; }
        if (req.method === 'POST') {
          const note = { id: nextId++, body: parsedBody.body, author: { username: 'teststub-architect' }, created_at: new Date().toISOString() };
          notes.push(note);
          send(201, note);
          return;
        }
      } else {
        const note = notes.find((x) => x.id === Number(notesMatch[2]));
        if (!note) { send(404, { message: 'note not found' }); return; }
        if (req.method === 'GET') { send(200, note); return; }
        if (req.method === 'PUT') { note.body = parsedBody.body; send(200, note); return; }
      }
    }
    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

const ANSWERS = { adoptionEntryText: 'no adoption entry: test', followUpsText: 'no follow-ups' };
let taskIid = 300;
async function freshTask() {
  taskIid += 1;
  const branch = 'task/' + taskIid + '-x';
  const open = await reportOpen.handler({ taskIid, issue: null, branch });
  assertTrue('setup-open-' + taskIid, open.isError === false, textOf(open));
  return { iid: taskIid, branch };
}
async function reportOf(iid) {
  return jsonOf(await reportGet.handler({ taskIid: iid })).report;
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');
  currentConfig = configWith({});
  const { client } = ctxLib.getClient();

  mrs['7'] = { changes_count: '239+', diffs: served(232) }; // the measured overflow
  mrs['8'] = { changes_count: '2', diffs: [
    { old_path: 'tests/a.test.sh', new_path: 'tests/a.test.sh', diff: "@@ -0,0 +1,2 @@\n+it('one', () => {})\n+it('two', () => {})\n" },
    { old_path: 'docs/b.md', new_path: 'docs/b.md', diff: '@@ -1 +1 @@\n-x\n+y\n' },
  ] };

  // ===== 1. overflowed MR: complete paths, partial loc with a named reason
  {
    const before = treeRequests;
    const mined = await mineReportFields(client, restPaginated, PROJECT_ID, { taskIid: 1, branch: 'task/1-x', mr: 7, dispatches: [] });
    const code = mined.code;
    assertEq('1-files-changed-is-the-complete-1702', code.files_changed, 1702);
    assertEq('1-modules-from-complete-set', code.modules, ['new', 'src']);
    assertEq('1-loc-added-over-served-entries-only', code.loc_added, 232);
    assertEq('1-loc-removed-over-served-entries-only', code.loc_removed, 232);
    assertEq('1-commits-still-from-mr-commits', code.commits, 2);
    assertTrue('1-reason-non-null-never-silent', typeof code.loc_unmeasured_reason === 'string' && code.loc_unmeasured_reason !== '', JSON.stringify(code.loc_unmeasured_reason));
    assertTrue('1-reason-names-the-overflow', /overflow/i.test(String(code.loc_unmeasured_reason)), String(code.loc_unmeasured_reason));
    assertTrue('1-reason-counts-unserved-paths', /1470/.test(String(code.loc_unmeasured_reason)), String(code.loc_unmeasured_reason));
    assertTrue('1-trees-were-read', treeRequests > before, 'no tree request');
  }

  // ===== 2. mr-less compare: the changed paths ALWAYS come from the tree diff (no truncation heuristic on compare)
  // A new client per call, as per tool call: the stub serves different trees under one sha, which real shas never do.
  const freshClient = () => Object.assign({}, client);
  const mineNoMr = () => mineReportFields(freshClient(), restPaginated, PROJECT_ID, { taskIid: 1, branch: 'task/1-x', mr: null, dispatches: [] });
  {
    compareDiffs = served(1000);
    const code = (await mineNoMr()).code;
    assertEq('2-capped-files-changed-is-the-complete-1702', code.files_changed, 1702);
    assertEq('2-capped-loc-added-over-served-1000', code.loc_added, 1000);
    assertTrue('2-capped-reason-names-overflow-and-702', /overflow/i.test(String(code.loc_unmeasured_reason)) && /702/.test(String(code.loc_unmeasured_reason)), String(code.loc_unmeasured_reason));
    // a compare truncated BELOW 1000 entries with no marker (a lines/bytes limit) is flagged just the same
    compareDiffs = served(600);
    const short = (await mineNoMr()).code;
    assertEq('2-short-files-changed-is-the-complete-1702', short.files_changed, 1702);
    assertEq('2-short-loc-added-over-served-600', short.loc_added, 600);
    assertTrue('2-short-reason-counts-1102', /1102/.test(String(short.loc_unmeasured_reason)), String(short.loc_unmeasured_reason));
    // a genuine 1000-entry range (tree diff = the 1000 served paths) is neither flagged nor changed
    trees[HEAD] = trees1000;
    compareDiffs = served(1000);
    const exact = (await mineNoMr()).code;
    assertEq('2-genuine-1000-files-changed', exact.files_changed, 1000);
    assertEq('2-genuine-1000-reason-null', exact.loc_unmeasured_reason, null);
    assertEq('2-genuine-1000-loc-added', exact.loc_added, 1000);
    // a rename: the tree diff lists a deleted old path plus an added new path, the compare serves ONE entry carrying both
    // paths. Either path covers a tree entry, so nothing is flagged and the served list stays the source (2 files).
    const headRename = Object.assign({}, baseFiles);
    delete headRename['src/f0.md'];
    headRename['moved/f0.md'] = baseFiles['src/f0.md']; // same blob id: a pure rename
    headRename['src/f1.md'] = blob('h1');
    trees[HEAD] = treeRows(headRename);
    compareDiffs = [
      { old_path: 'src/f0.md', new_path: 'moved/f0.md', renamed_file: true, diff: '', collapsed: false, too_large: false },
      { old_path: 'src/f1.md', new_path: 'src/f1.md', diff: BODY, collapsed: false, too_large: false },
    ];
    const renamed = await mineReportFields(freshClient(), restPaginated, PROJECT_ID, {
      taskIid: 1,
      branch: 'task/1-x',
      mr: null,
      dispatches: [],
      deriveTestsAdded: (diffs, meta) => (meta && meta.incomplete ? undefined : 7),
    });
    assertEq('2-rename-files-changed-is-the-served-2', renamed.code.files_changed, 2);
    assertEq('2-rename-reason-null', renamed.code.loc_unmeasured_reason, null);
    assertEq('2-rename-tests-added-derived-not-refused', renamed.code.tests_added, 7);
    // a small complete compare reads the trees too and stays as before
    compareDiffs = served(3);
    const before = treeRequests;
    trees[HEAD] = treesSmall;
    const small = (await mineNoMr()).code;
    assertEq('2-small-files-changed', small.files_changed, 3);
    assertEq('2-small-reason-null', small.loc_unmeasured_reason, null);
    assertTrue('2-small-reads-the-trees', treeRequests > before, 'no tree request');
    trees[HEAD] = treesFull;
  }

  // ===== 2b. error propagation: a token error is never reported as an unreadable diff
  {
    compareDiffs = served(3);
    const failing = (needle, err) => ({
      rest: async (req) => {
        if (req.path.indexOf(needle) !== -1) throw err;
        return client.rest(req);
      },
    });
    const tokenErr = new GitlabTokenError('token rejected');
    let caught = null;
    try {
      await mineReportFields(failing('/repository/merge_base', tokenErr), restPaginated, PROJECT_ID, { taskIid: 1, branch: 'task/1-x', mr: null, dispatches: [] });
    } catch (e) { caught = e; }
    assertTrue('2b-token-error-propagates-unchanged-on-compare', caught === tokenErr, String(caught && caught.message));
    caught = null;
    try {
      await mineReportFields(failing('/repository/tree', tokenErr), restPaginated, PROJECT_ID, { taskIid: 1, branch: 'task/1-x', mr: 7, dispatches: [] });
    } catch (e) { caught = e; }
    assertTrue('2b-token-error-propagates-unchanged-on-mr-tree', caught === tokenErr, String(caught && caught.message));
    // a reader refusal (changes_count that cannot be confirmed) is still the named refusal
    mrs['9'] = { changes_count: 'lots', diffs: [] };
    caught = null;
    try {
      await mineReportFields(client, restPaginated, PROJECT_ID, { taskIid: 1, branch: 'task/1-x', mr: 9, dispatches: [] });
    } catch (e) { caught = e; }
    assertTrue('2b-reader-refusal-named', caught && /^code-diff-unreadable:/.test(caught.message), String(caught && caught.message));
  }

  // ===== 3. complete MR: old shape, nothing read from the trees
  {
    const before = treeRequests;
    const mined = await mineReportFields(client, restPaginated, PROJECT_ID, { taskIid: 1, branch: 'task/1-x', mr: 8, dispatches: [] });
    assertEq('3-files-changed', mined.code.files_changed, 2);
    assertEq('3-reason-null', mined.code.loc_unmeasured_reason, null);
    assertEq('3-loc-added', mined.code.loc_added, 3);
    assertEq('3-no-tree-read', treeRequests, before);
  }

  // ===== 4. branch_compare: the path list always comes from the tree diff
  {
    compareDiffs = served(1000);
    const r = await branchCompare.handler({ from: 'master', to: 'task/1-x' });
    assertTrue('4-capped-compare-not-an-error', r.isError === false, textOf(r));
    const out = jsonOf(r);
    assertEq('4-files-changed-complete', out.filesChanged, 1702);
    assertEq('4-diffs-list-complete', out.diffs.length, 1702);
    assertEq('4-source-is-tree-diff', out.filesSource, 'tree-diff');
    assertEq('4-commits-stay-from-compare', out.commitCount, 1);
    // truncated below 1000 with no marker: still the complete list
    compareDiffs = served(3);
    const s = jsonOf(await branchCompare.handler({ from: 'master', to: 'task/1-x' }));
    assertEq('4-short-compare-files-changed', s.filesChanged, 1702);
    // a genuine 1000-entry range is exactly 1000
    trees[HEAD] = trees1000;
    compareDiffs = served(1000);
    const g = jsonOf(await branchCompare.handler({ from: 'master', to: 'task/1-x' }));
    assertEq('4-genuine-1000-files-changed', g.filesChanged, 1000);
    trees[HEAD] = treesFull;
  }

  // ===== 4b. the compare reader reads only the directories that differ: same shape, same refusals
  {
    const { readCompareChangedPaths, ChangedPathsError } = require(path.join(toolsDir, 'lib', 'repo-tree.cjs'));
    const keep = { 'keep/same.md': blob('k'), 'src/a.md': blob('1'), 'src/gone.md': blob('2') };
    trees[BASE] = treeRows(keep);
    trees[HEAD] = treeRows({ 'keep/same.md': blob('k'), 'src/a.md': blob('9'), 'added/n.md': blob('3') });
    const queries = [];
    const recording = () => ({ rest: (req) => { if (/repository\/tree$/.test(req.path)) queries.push(req.query); return client.rest(req); } });
    const got = await readCompareChangedPaths(recording(), PROJECT_ID, 'master', 'task/1-x');
    const entry = (p, newFile, deletedFile) => ({ old_path: p, new_path: p, new_file: newFile, deleted_file: deletedFile, renamed_file: false });
    assertEq('4b-result-shape', got, { diffs: [entry('added/n.md', true, false), entry('src/a.md', false, false), entry('src/gone.md', false, true)], baseSha: BASE, headSha: HEAD });
    assertTrue('4b-unchanged-directory-not-listed', !queries.some((q) => q.path === 'keep'), JSON.stringify(queries));
    assertTrue('4b-no-whole-tree-walk', queries.every((q) => q.path !== undefined || q.recursive === undefined), JSON.stringify(queries));
    clearListings();
    const unreadable = { rest: async (req) => { if (req.query && req.query.path === 'src') throw new Error('boom'); return client.rest(req); } };
    let caught = null;
    try { await readCompareChangedPaths(unreadable, PROJECT_ID, 'master', 'task/1-x'); } catch (e) { caught = e; }
    assertTrue('4b-unreadable-directory-refused', caught instanceof ChangedPathsError && /between "master" and "task\/1-x" cannot be read completely: boom/.test(caught.message), String(caught && caught.message));
    const tokenErr = new GitlabTokenError('token rejected');
    clearListings();
    const rejected = { rest: async (req) => { if (/repository\/tree$/.test(req.path)) throw tokenErr; return client.rest(req); } };
    caught = null;
    try { await readCompareChangedPaths(rejected, PROJECT_ID, 'master', 'task/1-x'); } catch (e) { caught = e; }
    assertTrue('4b-token-error-unchanged', caught === tokenErr, String(caught && caught.message));
    trees[BASE] = treeRows(baseFiles);
    trees[HEAD] = treesFull;
  }

  // ===== 5. report_finalize on the overflowed MR
  {
    currentConfig = configWith({ testsAdded: { pattern: '^\\s*it\\(', paths: '^tests/' } });
    const t = await freshTask();
    const refused = await reportFinalize.handler(Object.assign({ taskIid: t.iid, mr: 7 }, ANSWERS));
    assertTrue('5-pattern-rule-not-derived-refused', refused.isError === true && /code-tests-added-required/.test(textOf(refused)), textOf(refused));
    assertTrue('5-refusal-says-the-diff-overflowed', /overflow/i.test(textOf(refused)), textOf(refused));
    assertTrue('5-report-still-draft', (await reportOf(t.iid)).draft === true, 'draft flipped');
    const given = await reportFinalize.handler(Object.assign({ taskIid: t.iid, mr: 7, fields: { code: { tests_added: 5 } } }, ANSWERS));
    assertTrue('5-caller-number-accepted', given.isError === false, textOf(given));
    if (given.isError === false) {
      const code = jsonOf(given).report.code;
      assertEq('5-caller-tests-added-kept', code.tests_added, 5);
      assertEq('5-report-files-changed', code.files_changed, 1702);
      assertTrue('5-report-reason-non-null', typeof code.loc_unmeasured_reason === 'string' && /overflow/i.test(code.loc_unmeasured_reason), JSON.stringify(code.loc_unmeasured_reason));
      assertTrue('5-tests-added-not-listed-as-derived', !jsonOf(given).derived.some((x) => x.field === 'code.tests_added'), JSON.stringify(jsonOf(given).derived));
    }
    currentConfig = configWith({ testsAdded: { fixed: 2 } });
    const t2 = await freshTask();
    const fixed = await reportFinalize.handler(Object.assign({ taskIid: t2.iid, mr: 7 }, ANSWERS));
    assertTrue('5-fixed-rule-unaffected', fixed.isError === false && jsonOf(fixed).report.code.tests_added === 2 && jsonOf(fixed).report.code.files_changed === 1702, textOf(fixed));
  }

  // ===== 6. complete MR still derives the pattern count
  {
    currentConfig = configWith({ testsAdded: { pattern: '^\\s*it\\(', paths: '^tests/' } });
    const t = await freshTask();
    const r = await reportFinalize.handler(Object.assign({ taskIid: t.iid, mr: 8 }, ANSWERS));
    assertTrue('6-complete-mr-derives-count', r.isError === false && jsonOf(r).report.code.tests_added === 2, textOf(r));
    if (r.isError === false) assertEq('6-complete-mr-reason-null', jsonOf(r).report.code.loc_unmeasured_reason, null);
  }

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report-mining-overflow.test.sh cases passed (overflowed MR 239+/232/1702 and compare capped at 1000 of 1702 mined ' +
      'with complete files_changed/modules, partial loc with a named reason, pattern tests_added refused naming the overflow, fixed rule ' +
      'unaffected, branch_compare path list from the tree diff with its source, complete MR and under-cap compare unchanged)\n',
  );
}

main().catch((e) => {
  server.close();
  if (failures.length) process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
