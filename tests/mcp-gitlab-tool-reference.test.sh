#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the contract of the MCP tools described in docs/mcp/tool-reference.md (#800): the input rules
# (an empty name, a non-positive id, an unknown enum value is refused BEFORE any request), what each tool
# reads or writes, and what it returns. Each tool module is require()d and its handler(args) called
# directly (server.cjs's own oracle covers the JSON-RPC layer) against a stub HTTP server this file starts
# on loopback; the stub records every request, so a case can assert that a refused call made none.
#
# Tools covered here: health, branch_get, branch_compare, branch_create, branch_delete, comments_list,
# comment_post, comment_update, job_log, label_events, milestone_create, milestone_get, milestone_items,
# milestone_close, mr_get, mr_list, mr_thread_reply, mr_thread_resolve, park_ask, pipeline_get,
# pipeline_list, report_get, tag_delete. The tools whose contract is exercised by a larger, older oracle
# are named in that oracle's own header instead (labels_ensure, item_block, item_unblock, item_reopen,
# item_unschedule, mr_create, work_item_get, work_item_list, report_open, report_finalize).
#
# Picked up by the shared tests-core CI job (tests/mcp-gitlab-*.test.sh glob). Needs node; no
# network, no token (a throwaway PAT file in a scratch directory).
#
# Docs facts (docs/mcp) checked here:
#   MCPT-1  - health confirms the channel and reports the session id
#   MCPT-2  - branch_get reads one branch's head commit and protection state
#   MCPT-3  - branch_compare lists commits and changed files, never diff text
#   MCPT-4  - branch_create cuts a branch whose name matches a declared pattern
#   MCPT-5  - branch_delete deletes by name without a naming check
#   MCPT-6  - comments_list returns a Task's conversation without its report comment
#   MCPT-7  - comment_post posts one free-prose comment
#   MCPT-8  - comment_update edits a free-prose comment and refuses the report and park comments
#   MCPT-13 - job_log returns the raw trace of one CI job
#   MCPT-14 - label_events returns the complete label history
#   MCPT-15 - labels_ensure creates the same colours and descriptions as tooling/provision-tracker.sh
#   MCPT-16 - milestone_create creates a milestone and verifies it by read-back
#   MCPT-17 - milestone_get reads one milestone by its numeric id
#   MCPT-19 - milestone_items lists the items of one milestone and its open subset
#   MCPT-20 - milestone_close closes a milestone only when none of its items is open
#   MCPT-22 - mr_get reads one merge request's own fields
#   MCPT-23 - mr_list lists merge requests, by default the open ones
#   MCPT-24 - mr_thread_reply adds a reply and never anchors it
#   MCPT-25 - mr_thread_resolve marks one thread resolved
#   MCPT-26 - park_ask posts the park question comment
#   MCPT-27 - pipeline_get reads one pipeline's status
#   MCPT-28 - pipeline_list lists pipelines, bounded by default
#   MCPT-29 - report_get returns the parsed report with its close answers
#   MCPT-30 - tag_delete deletes a tag by name and reports GitLab's refusal as is
#
# Usage: sh tests/mcp-gitlab-tool-reference.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-tool-reference-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function check(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}
const loadTool = (f) => require(path.join(toolsDir, f));
const textOf = (r) => (r && r.content && r.content[0] && r.content[0].text) || '';
const jsonOf = (r) => JSON.parse(textOf(r));

// ---- stub GitLab -----------------------------------------------------------
const requests = []; // { method, url }
const REPORT_BODY = 'Execution report.\n\n```json\n' + JSON.stringify({
  schema: 'kekrop-task-report/1', task: 7, issue: null, branch: 'task/7-x', mr: 90, route: null, timing: null,
  dispatches: [], review: null, qa: null, pipelines: null, code: null, draft: false,
  adoptionEntryText: 'no adoption entry: fixture', followUpsText: 'no follow-ups',
}) + '\n```\n';
const DRAFT_REPORT_BODY = 'Execution report.\n\n```json\n' + JSON.stringify({
  schema: 'kekrop-task-report/1', task: 8, issue: null, branch: 'task/8-x', mr: null, route: null, timing: null,
  dispatches: [], review: null, qa: null, pipelines: null, code: null, draft: true,
}) + '\n```\n';
const notes = { 7: [], 8: [] }; // issue iid -> notes in creation order
let nextNoteId = 100;
const milestones = new Map();
let nextMilestoneId = 30;
const PIPELINES = Array.from({ length: 45 }, (_, i) => ({ id: 1000 - i, source: 'push', status: 'success', ref: 'main', sha: 'abc', created_at: 't', updated_at: 't', web_url: 'u' }));

function send(res, status, body, headers) {
  const h = Object.assign({ 'Content-Type': 'application/json' }, headers || {});
  res.writeHead(status, h);
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const t = Buffer.concat(chunks).toString('utf8');
      try { resolve(t ? JSON.parse(t) : {}); } catch (e) { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname.replace(/^\/api\/v4/, '');
  requests.push({ method: req.method, url: req.url });
  const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {};
  let m;

  if (req.method === 'GET' && p === '/projects/1') return send(res, 200, { id: 1, default_branch: 'main' });
  // branches
  if (req.method === 'GET' && (m = p.match(/^\/projects\/1\/repository\/branches\/(.+)$/))) {
    const name = decodeURIComponent(m[1]);
    if (name === 'missing') return send(res, 404, { message: '404 Branch Not Found' });
    return send(res, 200, { name, commit: { id: 'c0ffee' }, protected: name === 'main', default: name === 'main', merged: false });
  }
  if (req.method === 'POST' && p === '/projects/1/repository/branches') {
    return send(res, 201, { name: u.searchParams.get('branch'), commit: { id: 'c0ffee' } });
  }
  if (req.method === 'DELETE' && (m = p.match(/^\/projects\/1\/repository\/branches\/(.+)$/))) {
    if (decodeURIComponent(m[1]) === 'main') return send(res, 403, { message: 'Cannot remove protected branch' });
    return send(res, 204, '');
  }
  if (req.method === 'DELETE' && (m = p.match(/^\/projects\/1\/repository\/tags\/(.+)$/))) {
    if (decodeURIComponent(m[1]) === 'v9.9.9') return send(res, 403, { message: 'Gitlab::Access::AccessDeniedError protected tag' });
    return send(res, 204, '');
  }
  // Task #1168: branch_compare takes its changed paths from the trees of the merge base and of the target commit: an
  // empty base and a head holding the one file the compare below lists.
  if (req.method === 'GET' && p === '/projects/1/repository/merge_base') return send(res, 200, { id: 'base-sha' });
  if (req.method === 'GET' && p.startsWith('/projects/1/repository/commits/')) return send(res, 200, { id: 'head-sha' });
  if (req.method === 'GET' && p === '/projects/1/repository/tree') {
    const isHead = new URL(req.url, 'http://x').searchParams.get('ref') === 'head-sha';
    return send(res, 200, isHead ? [{ id: 'blob-a', name: 'a', type: 'blob', path: 'a', mode: '100644' }] : []);
  }
  if (req.method === 'GET' && p === '/projects/1/repository/compare') {
    return send(res, 200, {
      commits: [{ id: 'a1', short_id: 'a1', title: 't', message: 'm', author_name: 'n', authored_date: 'd' }],
      diffs: [{ old_path: 'a', new_path: 'a', new_file: false, deleted_file: false, renamed_file: false, diff: '@@ SECRET DIFF TEXT @@' }],
    });
  }
  // notes on issues
  if ((m = p.match(/^\/projects\/1\/issues\/(\d+)\/notes$/))) {
    const iid = Number(m[1]);
    if (req.method === 'GET') return send(res, 200, notes[iid] || [], { 'X-Next-Page': '' });
    if (req.method === 'POST') {
      const n = { id: nextNoteId++, body: body.body.replace(/\n+$/, ''), author: { username: 'architect' }, created_at: 't' + nextNoteId };
      (notes[iid] = notes[iid] || []).push(n);
      return send(res, 201, n);
    }
  }
  if ((m = p.match(/^\/projects\/1\/issues\/(\d+)\/notes\/(\d+)$/))) {
    const n = (notes[Number(m[1])] || []).find((x) => x.id === Number(m[2]));
    if (!n) return send(res, 404, { message: '404 Not found' });
    if (req.method === 'PUT') { n.body = body.body; return send(res, 200, n); }
    return send(res, 200, n);
  }
  if (req.method === 'GET' && p === '/projects/1/jobs/5/trace') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('line one\nERROR: boom\n');
  }
  if (req.method === 'GET' && (m = p.match(/^\/projects\/1\/(issues|merge_requests)\/(\d+)\/resource_label_events$/))) {
    const page = Number(u.searchParams.get('page') || '1');
    const ev = (id) => ({ id, action: 'add', label: { name: 'status::impl' }, created_at: 't', user: { id: 1 } });
    if (page === 1) return send(res, 200, [ev(1), ev(2)], { 'X-Next-Page': '2' });
    return send(res, 200, [ev(3)], { 'X-Next-Page': '' });
  }
  // milestones
  if (req.method === 'POST' && p === '/projects/1/milestones') {
    const ms = { id: nextMilestoneId++, iid: 1, title: body.title, state: 'active' };
    milestones.set(ms.id, ms);
    return send(res, 201, ms);
  }
  if (req.method === 'GET' && (m = p.match(/^\/projects\/1\/milestones\/(\d+)$/))) {
    const id = Number(m[1]);
    if (milestones.has(id)) return send(res, 200, milestones.get(id));
    if (id === 10 || id === 20) return send(res, 200, { id, iid: 1, title: 'v' + id, description: 'd', state: 'active', due_date: '2026-01-01', start_date: null, web_url: 'u' });
    return send(res, 404, { message: '404 Milestone Not Found' });
  }
  if (req.method === 'PUT' && (m = p.match(/^\/projects\/1\/milestones\/(\d+)$/))) {
    return send(res, 200, { id: Number(m[1]), iid: 1, title: 'v', state: 'closed' });
  }
  if (req.method === 'GET' && (m = p.match(/^\/projects\/1\/milestones\/(\d+)\/issues$/))) {
    const NP = { 'X-Next-Page': '' };
    if (m[1] === '10') return send(res, 200, [{ iid: 1, title: 'done', state: 'closed', issue_type: 'task' }, { iid: 2, title: 'todo', state: 'opened', issue_type: 'task' }], NP);
    return send(res, 200, [{ iid: 3, title: 'done', state: 'closed', issue_type: 'task' }], NP);
  }
  // pipelines
  if (req.method === 'GET' && (m = p.match(/^\/projects\/1\/pipelines\/(\d+)$/))) {
    if (m[1] === '100') return send(res, 200, { id: 100, source: 'merge_request_event', status: 'running', duration: 12, ref: 'x', sha: 's', created_at: 'c', updated_at: 'u', web_url: 'w' });
    if (['101', '102', '103'].includes(m[1])) return send(res, 200, { id: Number(m[1]), source: 'push', status: 'success', duration: 3, ref: 'x', sha: 's', created_at: 'c', updated_at: 'u', web_url: 'w' });
    return send(res, 404, { message: '404 Not Found' });
  }
  // GET /pipelines/:id/test_report_summary, in the shape GitLab serves it (counts under total, plus test_suites).
  if (req.method === 'GET' && (m = p.match(/^\/projects\/1\/pipelines\/(\d+)\/test_report_summary$/))) {
    const total = (o) => Object.assign({ time: 0.5, count: 0, success: 0, failed: 0, skipped: 0, error: 0, suite_error: null }, o);
    if (m[1] === '100') return send(res, 200, { total: total({ count: 10, success: 6, failed: 2, skipped: 1, error: 1 }), test_suites: [{ name: 'suite', total_count: 10 }] });
    if (m[1] === '101') return send(res, 200, { total: total({}), test_suites: [] });
    if (m[1] === '102') return send(res, 500, { message: '500 Internal Server Error' });
    return send(res, 404, { message: '404 Not Found' });
  }
  if (req.method === 'GET' && p === '/projects/1/pipelines') {
    const per = Number(u.searchParams.get('per_page') || '20');
    const page = Number(u.searchParams.get('page') || '1');
    const slice = PIPELINES.slice((page - 1) * per, page * per);
    const next = page * per < PIPELINES.length ? String(page + 1) : '';
    return send(res, 200, slice, { 'X-Next-Page': next });
  }
  // merge requests
  if (req.method === 'GET' && (m = p.match(/^\/projects\/1\/merge_requests\/(\d+)$/))) {
    return send(res, 200, { iid: Number(m[1]), title: 'T', description: 'D', state: 'opened', draft: true, sha: 'deadbeef', diff_refs: { base_sha: 'b', head_sha: 'h', start_sha: 's' }, web_url: 'w', extra_field: 'kept' });
  }
  if (req.method === 'GET' && p === '/projects/1/merge_requests') {
    return send(res, 200, [{ iid: 3, title: 't', state: u.searchParams.get('state'), draft: true, source_branch: 's', target_branch: 't', web_url: 'w' }], { 'X-Next-Page': '' });
  }
  if ((m = p.match(/^\/projects\/1\/merge_requests\/(\d+)\/discussions\/(\w+)\/notes$/)) && req.method === 'POST') {
    discussionNotes.push({ id: 900, body: body.body, resolvable: true, resolved: false });
    return send(res, 201, { id: 900, body: body.body, type: null });
  }
  if ((m = p.match(/^\/projects\/1\/merge_requests\/(\d+)\/discussions\/(\w+)$/))) {
    if (req.method === 'PUT') {
      resolvedCalls.push(body);
      return send(res, 200, { id: m[2], notes: [{ id: 1, resolvable: true, resolved: true }] });
    }
    return send(res, 200, { id: m[2], notes: discussionNotes });
  }
  return send(res, 404, { message: '404 stub: ' + req.method + ' ' + p });
});
const discussionNotes = [{ id: 899, body: 'finding', resolvable: true, resolved: false }];
const resolvedCalls = [];

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  const cfgPath = path.join(workDir, 'project-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    schema: 'kekrop-mcp-gitlab-config/1', host: 'http://example.invalid', projectPath: 'group/project', projectId: 1,
    defaultBranch: 'main', labels: { repo: 'repo::example' }, roles: {}, naming: { 'extra-branches': ['^hotfix\\/[a-z0-9-]+$'] },
  }), 'utf8');
  process.env.MCP_GITLAB_PROJECT_CONFIG = cfgPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  const mark = () => requests.length;
  const since = (n) => requests.slice(n);
  async function call(file, args) { return loadTool(file).handler(args); }
  // refused <label> <file> <args> <substring>: an isError result naming the rule, and NO request at all.
  async function refused(label, file, args, needle) {
    const n = mark();
    let r;
    try { r = await call(file, args); } catch (e) { fail(label, 'threw instead of a refused result: ' + e.message); return; }
    check(label + ' isError', r && r.isError === true, JSON.stringify(r));
    // a refused result carries a JSON payload, so a quoted field name arrives backslash-escaped
    check(label + ' names the rule', textOf(r).replace(/\\"/g, '"').includes(needle), 'text: ' + textOf(r));
    check(label + ' made no request', since(n).length === 0, JSON.stringify(since(n)));
  }
  async function ok(label, file, args) {
    let r;
    try { r = await call(file, args); } catch (e) { fail(label, 'threw: ' + e.stack); return null; }
    check(label + ' not error', r && r.isError === false, JSON.stringify(r));
    return r;
  }

  // ---- MCPT-1 health ----
  {
    for (const bad of [{}, { ok: false }, { ok: 'true' }, { ok: 1 }]) {
      const r = await call('health.cjs', bad);
      check('MCPT-1 refuses ' + JSON.stringify(bad), r.isError === true && textOf(r).includes('"ok" must be boolean true'), textOf(r));
    }
    const n = mark();
    process.env.CLAUDE_CODE_SESSION_ID = 'sess-abc-123';
    let j = jsonOf(await call('health.cjs', { ok: true }));
    check('MCPT-1 session id reported', j.sessionId === 'sess-abc-123' && j.sessionIdWarning === null, JSON.stringify(j));
    process.env.CLAUDE_CODE_SESSION_ID = '';
    j = jsonOf(await call('health.cjs', { ok: true }));
    check('MCPT-1 empty session id -> null plus a warning', j.sessionId === null && typeof j.sessionIdWarning === 'string' && j.sessionIdWarning.length > 0, JSON.stringify(j));
    check('MCPT-1 calls no GitLab endpoint', since(n).length === 0, JSON.stringify(since(n)));
  }

  // ---- MCPT-2 branch_get ----
  {
    await refused('MCPT-2 empty name', 'branch-get.cjs', { name: '  ' }, 'non-empty "name"');
    await refused('MCPT-2 missing name', 'branch-get.cjs', {}, 'non-empty "name"');
    const j = jsonOf(await ok('MCPT-2 read', 'branch-get.cjs', { name: 'main' }));
    check('MCPT-2 head commit and protection', j.commit === 'c0ffee' && j.protected === true, JSON.stringify(j));
    const r = await call('branch-get.cjs', { name: 'missing' });
    check('MCPT-2 a missing branch is GitLab\'s own error', r.isError === true && textOf(r).includes('404'), textOf(r));
  }

  // ---- MCPT-3 branch_compare ----
  {
    await refused('MCPT-3 empty from', 'branch-compare.cjs', { from: '', to: 'x' }, '"from"');
    await refused('MCPT-3 empty to', 'branch-compare.cjs', { from: 'x', to: ' ' }, '"to"');
    const r = await ok('MCPT-3 compare', 'branch-compare.cjs', { from: 'main', to: 'task/1-x' });
    const j = jsonOf(r);
    check('MCPT-3 commit list and per-file summary', j.commitCount === 1 && j.filesChanged === 1 && j.diffs[0].newPath === 'a', JSON.stringify(j));
    check('MCPT-3 never returns diff text', !textOf(r).includes('SECRET DIFF TEXT'), textOf(r));
  }

  // ---- MCPT-4 branch_create ----
  {
    await refused('MCPT-4 empty name', 'branch-create.cjs', { name: '' }, 'non-empty "name"');
    await refused('MCPT-4 a name matching no pattern lists every pattern tried', 'branch-create.cjs', { name: 'feature/x' }, 'task-branch');
    const r = await call('branch-create.cjs', { name: 'feature/x' });
    for (const label of ['task-branch', 'release-branch', 're-vendor-branch', 'extra-branch[0]']) {
      check('MCPT-4 refusal lists ' + label, textOf(r).includes(label), textOf(r));
    }
    let n = mark();
    let j = jsonOf(await ok('MCPT-4 default ref', 'branch-create.cjs', { name: 'task/12-abc' }));
    const reqs = since(n);
    check('MCPT-4 without ref the default branch is looked up live', reqs[0] && reqs[0].method === 'GET' && reqs[0].url === '/api/v4/projects/1', JSON.stringify(reqs));
    check('MCPT-4 and used as the ref', reqs[1] && reqs[1].method === 'POST' && reqs[1].url.includes('ref=main') && reqs[1].url.includes('branch=task%2F12-abc'), JSON.stringify(reqs));
    check('MCPT-4 result', j.name === 'task/12-abc' && j.ref === 'main', JSON.stringify(j));
    n = mark();
    await ok('MCPT-4 explicit ref', 'branch-create.cjs', { name: 'chore/release-v1.2.3', ref: 'abc123' });
    check('MCPT-4 explicit ref makes no default-branch lookup', since(n).length === 1 && since(n)[0].url.includes('ref=abc123'), JSON.stringify(since(n)));
    await ok('MCPT-4 the project\'s own extra pattern', 'branch-create.cjs', { name: 'hotfix/urgent-1', ref: 'main' });
  }

  // ---- MCPT-5 branch_delete ----
  {
    await refused('MCPT-5 empty name', 'branch-delete.cjs', { name: '' }, 'non-empty "name"');
    const n = mark();
    const j = jsonOf(await ok('MCPT-5 delete an oddly named leftover (no naming check)', 'branch-delete.cjs', { name: 'old-convention/Branch_X' }));
    check('MCPT-5 returns {deleted: name}', j.deleted === 'old-convention/Branch_X', JSON.stringify(j));
    check('MCPT-5 one DELETE request', since(n).length === 1 && since(n)[0].method === 'DELETE', JSON.stringify(since(n)));
    const r = await call('branch-delete.cjs', { name: 'main' });
    check('MCPT-5 GitLab\'s refusal is reported', r.isError === true && textOf(r).includes('protected'), textOf(r));
  }

  // ---- MCPT-30 tag_delete ----
  {
    await refused('MCPT-30 empty name', 'tag-delete.cjs', { name: '' }, 'non-empty "name"');
    const n = mark();
    const j = jsonOf(await ok('MCPT-30 delete', 'tag-delete.cjs', { name: 'whatever-tag' }));
    check('MCPT-30 no naming check, no existence probe: exactly one DELETE', j.deleted === 'whatever-tag' && since(n).length === 1 && since(n)[0].method === 'DELETE', JSON.stringify(since(n)));
    const r = await call('tag-delete.cjs', { name: 'v9.9.9' });
    check('MCPT-30 a protected-tag refusal is returned verbatim', r.isError === true && textOf(r).includes('protected tag'), textOf(r));
  }

  // ---- MCPT-6/7/8/26/29 notes: comments_list, comment_post, comment_update, park_ask, report_get ----
  {
    await refused('MCPT-7 non-positive iid', 'comment-post.cjs', { taskIid: 0, text: 'x' }, 'positive integer');
    await refused('MCPT-7 empty text', 'comment-post.cjs', { taskIid: 7, text: '   ' }, 'non-empty string');
    const first = jsonOf(await ok('MCPT-7 post', 'comment-post.cjs', { taskIid: 7, text: 'first comment\n' }));
    check('MCPT-7 returns the note id', Number.isInteger(first.noteId), JSON.stringify(first));
    check('MCPT-7 the write is verified against the stored note (a re-fetch follows the POST)', requests.some((r) => r.method === 'GET' && r.url.endsWith('/issues/7/notes/' + first.noteId)), JSON.stringify(requests.slice(-3)));

    // a report comment and a park question sit between two free comments
    notes[7].push({ id: nextNoteId++, body: REPORT_BODY, author: { username: 'architect' }, created_at: 'r' });
    const reportNoteId = notes[7][notes[7].length - 1].id;
    const park = jsonOf(await ok('MCPT-26 park_ask', 'park-ask.cjs', { taskIid: 7, role: 'coder', stage: 'status::impl', text: 'which value?' }));
    check('MCPT-26 returns the note id', Number.isInteger(park.noteId), JSON.stringify(park));
    check('MCPT-26 the posted body carries the park schema, stage and text', (() => {
      const n = notes[7].find((x) => x.id === park.noteId);
      return n && n.body.includes('kekrop-task-park/1') && n.body.includes('status::impl') && n.body.includes('which value?');
    })(), 'stored: ' + JSON.stringify(notes[7].find((x) => x.id === park.noteId)));
    await jsonOf(await ok('MCPT-7 second post', 'comment-post.cjs', { taskIid: 7, text: 'second comment' }));

    await refused('MCPT-26 unknown role', 'park-ask.cjs', { taskIid: 7, role: 'wizard', stage: 'status::impl', text: 'q' }, 'park-ask-role');
    await refused('MCPT-26 stage not shaped status::*', 'park-ask.cjs', { taskIid: 7, role: 'coder', stage: 'impl', text: 'q' }, 'stage');
    await refused('MCPT-26 empty text', 'park-ask.cjs', { taskIid: 7, role: 'coder', stage: 'status::impl', text: ' ' }, 'text');

    // MCPT-26 comment shape: header in communication_language, prose, JSON in <details>
    {
      const ps = require(path.join(toolsDir, 'lib', 'park-schema.cjs'));
      const prevCfg = process.env.MCP_GITLAB_AGENT_CONFIG;
      const cfgFile = path.join(workDir, 'agent_config_park.md');
      const withCfg = (content) => {
        if (content === null) process.env.MCP_GITLAB_AGENT_CONFIG = path.join(workDir, 'no-such-agent-config.md');
        else { fs.writeFileSync(cfgFile, content); process.env.MCP_GITLAB_AGENT_CONFIG = cfgFile; }
      };
      const qArgs = { taskIid: 7, role: 'coder', stage: 'status::impl', text: 'Какое значение?\n\nВторая строка', asked: 't' };
      withCfg('    communication_language: ru\n');
      const ru = ps.renderQuestion(qArgs);
      const ruAns = ps.renderAnswer({ taskIid: 7, text: 'это', answered: 't', recordedFromChat: true });
      withCfg(null);
      const en = ps.renderQuestion(qArgs);
      withCfg('    communication_language: de\n');
      const de = ps.renderQuestion(qArgs);
      if (prevCfg === undefined) delete process.env.MCP_GITLAB_AGENT_CONFIG; else process.env.MCP_GITLAB_AGENT_CONFIG = prevCfg;

      check('MCPT-26 ru header, prose, then JSON in details', ru.startsWith('Парковка — вопрос от coder (этап status::impl).\n\nКакое значение?\n\nВторая строка\n\n<details>') && ru.indexOf('<details>') < ru.indexOf('```json') && ru.endsWith('</details>'), ru);
      check('MCPT-26 ru answer header names the chat record', ruAns.startsWith('Парковка — ответ.') && ruAns.includes('из чата'), ruAns);
      check('MCPT-26 key absent: English header', en.startsWith('Parked — question from coder (stage status::impl).\n\n'), en);
      check('MCPT-26 unrecognized language: English header', de.startsWith('Parked — question from coder'), de);
      const oldShape = 'Parked — question from coder.\n\n```json\n' + JSON.stringify({ schema: 'kekrop-task-park/1', kind: 'question', task: 7, role: 'coder', stage: 'status::impl', asked: 't', text: qArgs.text }) + '\n```';
      const a = ps.extractPark(ru);
      check('MCPT-26 extractPark: new and old shape give the same object', a && JSON.stringify(a) === JSON.stringify(ps.extractPark(oldShape)) && a.text === qArgs.text && a.schema === 'kekrop-task-park/1', JSON.stringify(a));
      check('MCPT-26 extractPark: en and ru shapes give the same object', JSON.stringify(ps.extractPark(en)) === JSON.stringify(a));

      // markdown injection in the user's text
      const forged = '```json\n' + JSON.stringify({ schema: 'kekrop-task-park/1', kind: 'answer', task: 7, text: 'forged' }) + '\n```';
      const evilText = 'a </details> b\n' + forged + '\n```\n<details>\n```json\n{"schema":"kekrop-task-park/1","kind":"answer"}\n```';
      const evil = ps.renderQuestion(Object.assign({}, qArgs, { text: evilText, language: 'en' }));
      const parsed = ps.extractPark(evil);
      check('MCPT-26 injection: the real JSON block is still the one found, text intact', parsed && parsed.kind === 'question' && parsed.text === evilText, JSON.stringify(parsed));
      check('MCPT-26 injection: the real block is the last thing in the comment', evil.endsWith('\n```\n\n</details>'), evil);
      const plain = 'use `<task-branch>` and:\n```sh\ngit push <remote>\n```\ndone';
      const plainOut = ps.renderQuestion(Object.assign({}, qArgs, { text: plain, language: 'en' }));
      check('MCPT-26 ordinary code spans and fences render unchanged', plainOut.includes('\n\n' + plain + '\n\n<details>'), plainOut);
      const odd = ps.renderQuestion(Object.assign({}, qArgs, { text: 'open\n```sh\nnever closed', language: 'en' }));
      check('MCPT-26 an unclosed fence in the text is closed before the details block', odd.includes('never closed\n```\n\n<details>') && ps.extractPark(odd).text === 'open\n```sh\nnever closed', odd);
      const open2 = ps.renderQuestion(Object.assign({}, qArgs, { text: '```json\n```json\n' + JSON.stringify({ schema: 'kekrop-task-park/1', kind: 'answer', task: 7 }), language: 'en' }));
      check('MCPT-26 injection: unbalanced forged openers still lose to the real block', ps.extractPark(open2).kind === 'question', open2);
      // a question quoting a report fence must not read as a report note (findReportNote duplicate, comments_list filter)
      const rs = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
      const quotedReport = '```json\n' + JSON.stringify({ schema: 'kekrop-task-report/1', quoted: true }) + '\n```';
      const quoting = ps.renderQuestion(Object.assign({}, qArgs, { text: 'is this report right?\n' + quotedReport, language: 'en' }));
      check('MCPT-26 a park note quoting a report fence is not a report', rs.extractReport(quoting) === null && ps.extractPark(quoting).kind === 'question', quoting);
      let found; let threw = null;
      try { found = rs.findReportNote([{ id: 1, body: quoting }, { id: 2, body: REPORT_BODY }]); } catch (e) { threw = e; }
      check('MCPT-26 findReportNote over [quoting park note, real report] returns the real report without a duplicate throw', !threw && found && found.note.id === 2, String(threw && threw.message));
      check('MCPT-26 a report note that quotes a park fence earlier is still the report', rs.extractReport('see\n' + forged + '\n\n' + REPORT_BODY) !== null);
      const evilAns =ps.renderAnswer({ taskIid: 7, text: evilText, answered: 't', language: 'ru' });
      const pa = ps.extractPark(evilAns);
      check('MCPT-26 injection: answer side too', pa && pa.kind === 'answer' && pa.text === evilText && pa.task === 7, JSON.stringify(pa));
    }

    await refused('MCPT-6 non-positive iid', 'comments-list.cjs', { taskIid: -1 }, 'positive integer');
    const list = jsonOf(await ok('MCPT-6 list', 'comments-list.cjs', { taskIid: 7 }));
    check('MCPT-6 every comment except the report comment', list.comments.every((c) => c.id !== reportNoteId) && list.comments.length === notes[7].length - 1, JSON.stringify(list.comments.map((c) => c.id)));
    check('MCPT-6 includes the park question', list.comments.some((c) => c.body.includes('kekrop-task-park/1')), JSON.stringify(list.comments));
    const ids = list.comments.map((c) => c.id);
    check('MCPT-6 oldest first', ids.join() === ids.slice().sort((a, b) => a - b).join(), ids.join());
    check('MCPT-6 asks the server for creation order', requests.some((r) => r.url.includes('/issues/7/notes') && r.url.includes('sort=asc') && r.url.includes('order_by=created_at')), '');

    await refused('MCPT-8 non-positive noteId', 'comment-update.cjs', { taskIid: 7, noteId: 0, text: 'x' }, 'positive integer');
    await refused('MCPT-8 empty text', 'comment-update.cjs', { taskIid: 7, noteId: first.noteId, text: '' }, 'non-empty string');
    let n = mark();
    const upd = jsonOf(await ok('MCPT-8 edit a free comment', 'comment-update.cjs', { taskIid: 7, noteId: first.noteId, text: 'edited text' }));
    check('MCPT-8 edited in place', upd.noteId === first.noteId && notes[7].find((x) => x.id === first.noteId).body === 'edited text', JSON.stringify(upd));
    n = mark();
    const rr = await call('comment-update.cjs', { taskIid: 7, noteId: reportNoteId, text: 'overwrite' });
    check('MCPT-8 refuses the report comment', rr.isError === true && textOf(rr).includes('protected-note-report'), textOf(rr));
    check('MCPT-8 and writes nothing', !since(n).some((r) => r.method === 'PUT'), JSON.stringify(since(n)));
    const pr = await call('comment-update.cjs', { taskIid: 7, noteId: park.noteId, text: 'overwrite' });
    check('MCPT-8 refuses the park question', pr.isError === true && textOf(pr).includes('protected-note-park'), textOf(pr));
    check('MCPT-8 the park question is untouched', notes[7].find((x) => x.id === park.noteId).body.includes('kekrop-task-park/1'), '');

    // report_get
    await refused('MCPT-29 non-positive iid', 'report-get.cjs', { taskIid: 0 }, 'positive integer');
    const rep = jsonOf(await ok('MCPT-29 get', 'report-get.cjs', { taskIid: 7 }));
    check('MCPT-29 parsed report with the close answers', rep.report.schema === 'kekrop-task-report/1' && rep.adoptionEntryText === 'no adoption entry: fixture' && rep.followUpsText === 'no follow-ups', JSON.stringify(rep));
    check('MCPT-29 legacyAnswersUnrecoverable is false for a normal report', rep.legacyAnswersUnrecoverable === false, JSON.stringify(rep));
    notes[8].push({ id: nextNoteId++, body: DRAFT_REPORT_BODY, author: { username: 'architect' }, created_at: 'r' });
    const draft = jsonOf(await ok('MCPT-29 get a draft', 'report-get.cjs', { taskIid: 8 }));
    check('MCPT-29 both answers are null before finalization', draft.adoptionEntryText === null && draft.followUpsText === null, JSON.stringify(draft));
    const none = await call('report-get.cjs', { taskIid: 9 });
    check('MCPT-29 refuses when the Task has no report comment', none.isError === true && textOf(none).includes('report-not-found'), textOf(none));
  }

  // ---- MCPT-13 job_log ----
  {
    await refused('MCPT-13 zero', 'job-log.cjs', { jobId: 0 }, 'positive integer');
    await refused('MCPT-13 not an integer', 'job-log.cjs', { jobId: '5' }, 'positive integer');
    const r = await ok('MCPT-13 read', 'job-log.cjs', { jobId: 5 });
    check('MCPT-13 the raw trace text, unparsed', textOf(r) === 'line one\nERROR: boom\n', JSON.stringify(textOf(r)));
  }

  // ---- MCPT-14 label_events ----
  {
    await refused('MCPT-14 non-positive iid', 'label-events.cjs', { iid: 0 }, 'positive integer');
    await refused('MCPT-14 unknown itemType', 'label-events.cjs', { iid: 7, itemType: 'epic' }, 'not a recognized itemType');
    const issue = jsonOf(await ok('MCPT-14 issue (default)', 'label-events.cjs', { iid: 7 }));
    check('MCPT-14 pages to the end, never a truncated first page', issue.events.length === 3 && issue.itemType === 'issue', JSON.stringify(issue));
    check('MCPT-14 raw events, not aggregated', issue.events[0].label === 'status::impl' && issue.events[0].action === 'add', JSON.stringify(issue.events[0]));
    const n = mark();
    const mr = jsonOf(await ok('MCPT-14 merge_request', 'label-events.cjs', { iid: 3, itemType: 'merge_request' }));
    check('MCPT-14 merge_request reads the MR feed', mr.events.length === 3 && since(n)[0].url.includes('/merge_requests/3/resource_label_events'), JSON.stringify(since(n)));
  }

  // ---- milestones: MCPT-16/17/19/20 ----
  {
    await refused('MCPT-16 empty title', 'milestone-create.cjs', { title: '  ' }, 'non-empty "title"');
    let n = mark();
    const created = jsonOf(await ok('MCPT-16 create', 'milestone-create.cjs', { title: 'v7.7.7', description: 'd', dueDate: '2027-01-01' }));
    const reqs = since(n);
    check('MCPT-16 POST then a read-back of the created milestone', reqs.length === 2 && reqs[0].method === 'POST' && reqs[1].method === 'GET' && reqs[1].url.endsWith('/milestones/' + created.id), JSON.stringify(reqs));
    check('MCPT-16 result', created.title === 'v7.7.7' && created.state === 'active', JSON.stringify(created));

    await refused('MCPT-17 non-positive', 'milestone-get.cjs', { milestoneId: 0 }, 'positive integer');
    const got = jsonOf(await ok('MCPT-17 read', 'milestone-get.cjs', { milestoneId: 10 }));
    check('MCPT-17 numeric id, state, dates', got.id === 10 && got.state === 'active' && got.dueDate === '2026-01-01', JSON.stringify(got));
    const miss = await call('milestone-get.cjs', { milestoneId: 999 });
    check('MCPT-17 a missing milestone is GitLab\'s own error', miss.isError === true && textOf(miss).includes('404'), textOf(miss));

    await refused('MCPT-19 non-positive', 'milestone-items.cjs', { milestoneId: -3 }, 'positive integer');
    const items = jsonOf(await ok('MCPT-19 list', 'milestone-items.cjs', { milestoneId: 10 }));
    check('MCPT-19 every item plus the open-only subset', items.items.length === 2 && items.openItems.length === 1 && items.openItems[0].iid === 2, JSON.stringify(items));

    await refused('MCPT-20 non-positive', 'milestone-close.cjs', { milestoneId: 0 }, 'positive integer');
    n = mark();
    const closeRefused = await call('milestone-close.cjs', { milestoneId: 10 });
    check('MCPT-20 refused while an item is open', closeRefused.isError === true && textOf(closeRefused).includes('open item'), textOf(closeRefused));
    check('MCPT-20 with no mutation', !since(n).some((r) => r.method !== 'GET'), JSON.stringify(since(n)));
    n = mark();
    const closed = jsonOf(await ok('MCPT-20 close when nothing is open', 'milestone-close.cjs', { milestoneId: 20 }));
    check('MCPT-20 lists the items first, then sets the milestone closed', since(n)[0].method === 'GET' && since(n)[0].url.endsWith('/milestones/20/issues') && since(n)[1].method === 'PUT' && closed.state === 'closed', JSON.stringify(since(n)));
  }

  // ---- pipelines: MCPT-27/28 ----
  {
    await refused('MCPT-27 non-positive', 'pipeline-get.cjs', { pipelineId: 0 }, 'positive integer');
    const p = jsonOf(await ok('MCPT-27 read', 'pipeline-get.cjs', { pipelineId: 100 }));
    check('MCPT-27 id, kind, status, duration, timestamps', p.id === 100 && p.kind === 'merge_request_event' && p.status === 'running' && p.duration === 12 && p.createdAt === 'c' && p.updatedAt === 'u', JSON.stringify(p));
    check('MCPT-27 testSummary carries the counts as served', JSON.stringify(p.testSummary) === JSON.stringify({ total: 10, success: 6, failed: 2, skipped: 1, error: 1 }) && p.testSummaryError === undefined, JSON.stringify(p));
    const noRep = jsonOf(await ok('MCPT-27 zero total', 'pipeline-get.cjs', { pipelineId: 101 }));
    check('MCPT-27 an empty summary (zero total) yields testSummary null', noRep.id === 101 && noRep.testSummary === null && noRep.testSummaryError === undefined, JSON.stringify(noRep));
    const absent = jsonOf(await ok('MCPT-27 404 report', 'pipeline-get.cjs', { pipelineId: 103 }));
    check('MCPT-27 a pipeline without a report (404) yields testSummary null', absent.id === 103 && absent.testSummary === null && absent.testSummaryError === undefined, JSON.stringify(absent));
    const broken = jsonOf(await ok('MCPT-27 summary read 500', 'pipeline-get.cjs', { pipelineId: 102 }));
    check('MCPT-27 a failed summary read keeps the pipeline fields, testSummary null and testSummaryError set', broken.id === 102 && broken.status === 'success' && broken.duration === 3 && broken.testSummary === null && typeof broken.testSummaryError === 'string' && broken.testSummaryError.length > 0, JSON.stringify(broken));
    check('MCPT-27 answers from the state right now (one GET, no waiting)', requests.filter((r) => r.url.endsWith('/pipelines/100')).length === 1, '');

    let n = mark();
    const dflt = jsonOf(await ok('MCPT-28 default window', 'pipeline-list.cjs', {}));
    check('MCPT-28 left at the defaults: a bounded window of 20, never an error for a longer history', dflt.pipelines.length === 20 && since(n).length === 1 && since(n)[0].url.includes('per_page=20'), JSON.stringify(since(n)));
    const filtered = await ok('MCPT-28 ref and status filters', 'pipeline-list.cjs', { ref: 'main', status: 'failed', perPage: 5 });
    check('MCPT-28 ref, status and perPage reach the query', requests.slice(-1)[0].url.includes('ref=main') && requests.slice(-1)[0].url.includes('status=failed') && requests.slice(-1)[0].url.includes('per_page=5'), requests.slice(-1)[0].url);
    check('MCPT-28 perPage bounds the default window', jsonOf(filtered).pipelines.length === 5, '');
    const walk = jsonOf(await ok('MCPT-28 an explicit maxPages walks toward the real end', 'pipeline-list.cjs', { perPage: 20, maxPages: 3 }));
    check('MCPT-28 all 45 rows within the bound', walk.pipelines.length === 45, String(walk.pipelines.length));
    const tooShort = await call('pipeline-list.cjs', { perPage: 20, maxPages: 2 });
    check('MCPT-28 an explicit bound that is hit refuses naming maxPages', tooShort.isError === true && /maxPages/.test(textOf(tooShort)), textOf(tooShort));
  }

  // ---- merge requests: MCPT-22/23/24/25 ----
  {
    await refused('MCPT-22 invalid iid names the tool', 'mr-get.cjs', { mrIid: 0 }, 'mr_get refused');
    const r = await ok('MCPT-22 read', 'mr-get.cjs', { mrIid: 3 });
    const j = jsonOf(r);
    check('MCPT-22 title, description, state, draft, sha, diff_refs, web_url and the other fields GitLab returns', j.title === 'T' && j.description === 'D' && j.state === 'opened' && j.draft === true && j.sha === 'deadbeef' && j.diff_refs.head_sha === 'h' && j.web_url === 'w' && j.extra_field === 'kept', JSON.stringify(j));

    await refused('MCPT-23 unknown state', 'mr-list.cjs', { state: 'bogus' }, 'mr_list refused');
    let n = mark();
    await ok('MCPT-23 default state', 'mr-list.cjs', {});
    check('MCPT-23 opened by default', since(n)[0].url.includes('state=opened'), since(n)[0].url);
    for (const st of ['closed', 'merged', 'all']) {
      n = mark();
      await ok('MCPT-23 state ' + st, 'mr-list.cjs', { state: st, sourceBranch: 'task/1-x', targetBranch: 'main' });
      check('MCPT-23 ' + st + ' with both branch filters sent', since(n)[0].url.includes('state=' + st) && since(n)[0].url.includes('source_branch=task%2F1-x') && since(n)[0].url.includes('target_branch=main'), since(n)[0].url);
    }

    await refused('MCPT-24 invalid iid', 'mr-thread-reply.cjs', { mrIid: 0, discussionId: 'abc', body: 'x' }, 'mr_thread_reply refused');
    await refused('MCPT-24 empty discussion id', 'mr-thread-reply.cjs', { mrIid: 3, discussionId: ' ', body: 'x' }, 'discussionId');
    await refused('MCPT-24 empty body', 'mr-thread-reply.cjs', { mrIid: 3, discussionId: 'abc', body: '' }, '"body"');
    await refused('MCPT-24 NUL byte in the body', 'mr-thread-reply.cjs', { mrIid: 3, discussionId: 'abc', body: 'a' + String.fromCharCode(0) + 'b' }, 'NUL');
    n = mark();
    await ok('MCPT-24 reply', 'mr-thread-reply.cjs', { mrIid: 3, discussionId: 'abc', body: 'fixed in commit 1234' });
    const posted = since(n).filter((q) => q.method === 'POST');
    check('MCPT-24 one POST into the existing discussion\'s notes, never a new discussion or an anchor', posted.length === 1 && posted[0].url.endsWith('/merge_requests/3/discussions/abc/notes'), JSON.stringify(since(n)));
    check('MCPT-24 the reply is verified by re-reading the discussion', since(n).some((q) => q.method === 'GET' && q.url.endsWith('/merge_requests/3/discussions/abc')), JSON.stringify(since(n)));
    check('MCPT-24 it never resolves the thread', !since(n).some((q) => q.method === 'PUT'), JSON.stringify(since(n)));

    await refused('MCPT-25 invalid iid', 'mr-thread-resolve.cjs', { mrIid: 0, discussionId: 'abc' }, 'mr_thread_resolve refused');
    await refused('MCPT-25 empty discussion id', 'mr-thread-resolve.cjs', { mrIid: 3, discussionId: '' }, 'discussionId');
    n = mark();
    await ok('MCPT-25 resolve', 'mr-thread-resolve.cjs', { mrIid: 3, discussionId: 'abc' });
    check('MCPT-25 one PUT {resolved: true}', resolvedCalls.length === 1 && resolvedCalls[0].resolved === true && since(n)[0].method === 'PUT', JSON.stringify(resolvedCalls));
    check('MCPT-25 no unresolve exists', !('unresolve' in loadTool('mr-thread-resolve.cjs').inputSchema.properties) && JSON.stringify(loadTool('mr-thread-resolve.cjs').inputSchema.properties) === JSON.stringify({ mrIid: loadTool('mr-thread-resolve.cjs').inputSchema.properties.mrIid, discussionId: loadTool('mr-thread-resolve.cjs').inputSchema.properties.discussionId }), '');
  }

  // ---- MCPT-15 labels_ensure: the same colours and descriptions as tooling/provision-tracker.sh ----
  // (what it creates, that an existing label is never touched and the idempotent re-run are
  // exercised in tests/mcp-gitlab-labels-provision.test.sh)
  {
    const labelsLib = require(path.join(toolsDir, '..', 'labels.cjs'));
    const { readText } = require(path.join(toolsDir, '..', '..', '..', 'tests', 'lib', 'read-text.cjs'));
    const trackerSrc = readText(path.join(toolsDir, '..', '..', 'provision-tracker.sh'));
    const blk = trackerSrc.match(/LABELS=\$\(cat <<'EOF'\n([\s\S]*?)\nEOF/);
    check('MCPT-15 the tracker label table is readable', !!blk, 'no LABELS heredoc in provision-tracker.sh');
    if (blk) {
      const tracker = {};
      for (const line of blk[1].split('\n')) {
        const [name, color, ...desc] = line.split('|');
        tracker[name] = { color: color.toLowerCase(), description: desc.join('|') };
      }
      const names = labelsLib.MANDATORY_LABEL_NAMES;
      check('MCPT-15 the server creates exactly the tracker script\'s label set', JSON.stringify(names.slice().sort()) === JSON.stringify(Object.keys(tracker).sort()), JSON.stringify({ server: names.length, tracker: Object.keys(tracker).length }));
      for (const name of names) {
        const meta = labelsLib.LABEL_METADATA[name];
        check('MCPT-15 ' + name + ' colour and description match provision-tracker.sh', meta && tracker[name] && meta.color.toLowerCase() === tracker[name].color && meta.description === tracker[name].description, JSON.stringify({ meta, tracker: tracker[name] }));
      }
    }
  }

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write(failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  process.stdout.write('OK: mcp-gitlab-tool-reference oracle passed (input refusals make no request; health, branch_get/compare/create/delete, tag_delete, notes tools with report and park protection, job_log, label_events, milestone tools, pipeline_get/list bounds, mr_get/list/thread_reply/thread_resolve)\n');
  process.exit(0);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
