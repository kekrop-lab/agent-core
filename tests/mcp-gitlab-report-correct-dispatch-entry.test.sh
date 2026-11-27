#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CORR-6 - report_correct_dispatch_entry fixes role, kind and model, refuses windows and token fields
#   REP-CORR-1 - each correction appends a {at, reason, from, to} entry
# ---------------------------------------------------------------------------
# Oracle for report_correct_dispatch_entry (tools/report-correct-dispatch-entry.cjs),
# agent-core Task #470: the new tool that corrects a dispatches[] entry's
# role/kind/model, identified by its own seq — the only fields a human types
# by hand at every dispatch, and (before this Task) the only ones with no
# correction path at all.
#
# Same shape and spirit as tests/mcp-gitlab-report-correct-authored-text.test.sh:
# deliberately a separate file, at the repository ROOT, outside every vendored
# layer — nothing here is added to .claude/instructions.yml and the drift
# manifest does not grow. Picked up by the shared tests-core CI job via
# its tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module, and a throwaway PAT file written
# into a scratch directory.
#
# Scenarios:
#   1. A single-field (role) correction accepted against an ALREADY-
#      FINALIZED report — round-tripped via report_get, recorded into
#      corrections[] with a "dispatches[<seq>].role" key carrying {from, to}.
#   2. A multi-field (role + kind + model) correction in ONE call — all
#      three {from, to} pairs recorded in the SAME corrections[] entry.
#   3. THE DELIBERATE DEVIATION (Task #470 comment 21338): a correction
#      accepted against a report STILL IN DRAFT — the live case that
#      motivated this Task. Must pass, unlike report_correct_mined_fields.
#   4. Refused on an unknown seq ("dispatch-not-found"), never mutating.
#   5. Refused when "reason" is missing/empty ("correction-reason").
#   6. Refused on a no-op call — every supplied value already equals what
#      is stored ("dispatch-entry-correction-noop"), never appended.
#   7. Refused on an attempt to set "started"/"ended"/"seq" or any of the
#      six token-split fields ("dispatch-entry-correction-fields-unknown-key")
#      — and each refusal case is checked to ACTUALLY be enforced by the
#      guard (not merely "would have passed anyway"), documented inline.
#   8. Refused on an invalid model family, an invalid kind, and an invalid
#      role.
#   9. Refused when "fields" is missing or an empty object.
#  10. A SECOND correction on the SAME seq supersedes the first — the chain
#      grows, it is never collapsed; "from" of the second equals "to" of
#      the first.
#
# Usage: sh tests/mcp-gitlab-report-correct-dispatch-entry.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-14 — report_correct_dispatch_entry
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-correct-dispatch-entry-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md 3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way the sibling report tests already are).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-report-correct-dispatch-entry-1234567890\n', 'utf8');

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
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const reportOpen = loadTool('report-open.cjs');
const reportAppendDispatch = loadTool('report-append-dispatch.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
const reportCorrectDispatchEntry = loadTool('report-correct-dispatch-entry.cjs');
const reportGet = loadTool('report-get.cjs');

// ---- stub GitLab server: one project, notes keyed per Task iid, in memory
let notesByTask = {};
let nextId = 1;

function notesFor(taskIid) {
  if (!notesByTask[taskIid]) notesByTask[taskIid] = [];
  return notesByTask[taskIid];
}
function findNote(id) {
  for (const taskIid of Object.keys(notesByTask)) {
    const found = notesByTask[taskIid].find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}

// Task #477: report_finalize now mines route/timing/review/qa/pipelines/code
// itself, directly from GitLab -- this stub must therefore also answer
// resource_label_events, MR discussions, the pipelines list + per-id
// detail, the MR/project resource (target_branch/default_branch), and
// repository/compare. Every default below is EMPTY/ZERO -- the mechanically
// correct mined answer for a synthetic fixture task this stub genuinely
// never gave any label/discussion/pipeline/commit history, never a
// silently wrong non-zero guess. A case that needs a real mined value
// registers an override in one of these maps -- keyed by task iid / mr iid
// / branch (or a "from|to" compare pair) -- before calling
// reportFinalize.handler.
let labelEventsByTask = {};
let discussionsByMr = {};
let pipelinesByBranch = {};
let pipelineDetailById = {};
let mrResourceByIid = {};
let lastCompareAnswer = null; // Task #1168: the last GET /repository/compare answer, mirrored by the tree stub
let compareOverrideByKey = {}; // `${from}|${to}` -> {commits, diffs}
let issueStateByTask = {}; // Task #478 -- {state, closed_at} override per task iid
const DEFAULT_BRANCH = 'master';
// #486 rework r1: route/timing must never mine null on a finalized report
// any more -- see tests/mcp-gitlab-report.test.sh's identical constant for
// the full reasoning.
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const notesBaseMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/notes(?:/(\\d+))?$'));

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    // Task #477 mining endpoints (see STATE_BLOCK comment above for the
    // empty/zero-default rationale).
    const labelEventsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (labelEventsMatch && req.method === 'GET') {
      send(200, labelEventsByTask[labelEventsMatch[1]] || DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/pipelines' && req.method === 'GET') {
      const ref = url.searchParams.get('ref');
      send(200, pipelinesByBranch[ref] || [], { 'X-Next-Page': '' });
      return;
    }
    const pipelineDetailMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/pipelines/(\\d+)$'));
    if (pipelineDetailMatch && req.method === 'GET') {
      const detail = pipelineDetailById[pipelineDetailMatch[1]] || { status: 'success', duration: 0 };
      send(200, Object.assign({ id: Number(pipelineDetailMatch[1]) }, detail));
      return;
    }
    const mrDiscussionsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/discussions$'));
    if (mrDiscussionsMatch && req.method === 'GET') {
      send(200, discussionsByMr[mrDiscussionsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrResourceMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)$'));
    if (mrResourceMatch && req.method === 'GET') {
      send(200, mrResourceByIid[mrResourceMatch[1]] || { target_branch: DEFAULT_BRANCH });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID && req.method === 'GET') {
      send(200, { default_branch: DEFAULT_BRANCH });
      return;
    }
    // Task #1168: the mr-less path reads the changed paths from the trees of the merge base and the branch head. The base
    // is empty and the head holds exactly the paths of the last compare answer, so every changed path was served.
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/merge_base' && req.method === 'GET') {
      send(200, { id: 'stub-base-sha' });
      return;
    }
    if (pathname.startsWith('/api/v4/projects/' + PROJECT_ID + '/repository/commits/') && req.method === 'GET') {
      send(200, { id: 'stub-head-sha' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/tree' && req.method === 'GET') {
      const rows = url.searchParams.get('ref') === 'stub-head-sha'
        ? ((lastCompareAnswer && lastCompareAnswer.diffs) || []).map((d) => ({ id: 'h-' + d.new_path, name: d.new_path, type: 'blob', path: d.new_path, mode: '100644' }))
        : [];
      send(200, rows);
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && req.method === 'GET') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const cmp = compareOverrideByKey[from + '|' + to] || { commits: [], diffs: [] };
      lastCompareAnswer = cmp;
      send(200, cmp);
      return;
    }
    // Task #478 mining endpoint: report_finalize now reads the item's own
    // state/closed_at unconditionally, to resolve timing.closed. Default
    // open/unclosed -- the mechanically correct answer for a synthetic
    // fixture task this stub genuinely never closed.
    const issueStateMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)$'));
    if (issueStateMatch && req.method === 'GET') {
      send(200, issueStateByTask[issueStateMatch[1]] || { state: 'opened', closed_at: null });
      return;
    }

    if (!notesBaseMatch) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const taskIid = notesBaseMatch[1];
    const notes = notesFor(taskIid);

    if (!notesBaseMatch[2]) {
      if (req.method === 'GET') {
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      if (req.method === 'POST') {
        const note = {
          id: nextId++,
          body: parsedBody.body,
          author: { username: 'teststub-architect' },
          created_at: new Date().toISOString(),
        };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const noteId = Number(notesBaseMatch[2]);
      const note = findNote(noteId);
      if (!note) {
        send(404, { message: 'note not found in stub' });
        return;
      }
      if (req.method === 'GET') {
        send(200, note);
        return;
      }
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        send(200, note);
        return;
      }
    }

    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

const FIELDS_COMMITS_ZERO = {
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
};

const SONNET = { family: 'sonnet', id: 'claude-sonnet-5' };
const OPUS = { family: 'opus', id: 'claude-opus-5' };

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // Task #540: point report_finalize's own token-split resolution at a
  // directory that never exists, so it never scans this machine's real
  // "~/.claude/projects" transcript history — this file's own fixtures
  // never intend to exercise that (tools/lib/token-split-resolve.cjs's own
  // MCP_GITLAB_CLAUDE_PROJECTS_DIR override).
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');
  // Task #811: this file declares a deliberately "typo'd" model on purpose; point the declaration-time model check
  // at a directory with no agent definitions so it stays unverifiable here (tools/lib/model-pin.cjs).
  process.env.MCP_GITLAB_AGENTS_DIR = path.join(workDir, 'no-such-agents');

  let taskIid = 400;
  async function freshOpenTask() {
    taskIid += 1;
    const t = taskIid;
    const open = await reportOpen.handler({ taskIid: t, issue: null, branch: 'task/' + t + '-x' });
    assertTrue('setup-report-open-' + t, open.isError === false, JSON.stringify(open));
    return t;
  }
  async function appendDispatch(t, entry) {
    // #551: agent_id/session_id are now REQUIRED at append time — this
    // file's own scope is role/kind/model corrections, so a fixed,
    // per-Task dummy pair (never asserted on) is merged in here, once, so
    // every call site above stays unchanged.
    const fullEntry = Object.assign({ agent_id: 'agent-' + t, session_id: 'session-' + t }, entry);
    const appended = await reportAppendDispatch.handler({ taskIid: t, entry: fullEntry });
    assertTrue('setup-append-dispatch-' + t, appended.isError === false, JSON.stringify(appended));
    const report = JSON.parse((await reportGet.handler({ taskIid: t })).content[0].text).report;
    return report.dispatches[report.dispatches.length - 1].seq;
  }
  async function finalize(t) {
    const finalizeResult = await reportFinalize.handler({
      taskIid: t,
      mr: null,
      adoptionEntryText: 'no adoption entry: test',
      followUpsText: 'no follow-ups',
      fields: FIELDS_COMMITS_ZERO,
      // Every dispatches[] entry this file's own appendDispatch() builds
      // carries no token split at all (out of scope for this file — it
      // targets role/kind/model corrections only) — Task #540: no argument
      // to pass any more; report_finalize resolves (here, isolated by this
      // file's own MCP_GITLAB_CLAUDE_PROJECTS_DIR override, "explains") the
      // split itself and finalizes regardless.
    });
    assertTrue('setup-report-finalize-' + t, finalizeResult.isError === false, JSON.stringify(finalizeResult));
  }

  // ===== Case 1: single-field (role) correction against an
  // ALREADY-FINALIZED report.
  const t1 = await freshOpenTask();
  const seq1 = await appendDispatch(t1, { role: 'coder', kind: 'initial', model: SONNET });
  await finalize(t1);
  const correct1 = await reportCorrectDispatchEntry.handler({
    taskIid: t1,
    seq: seq1,
    reason: 'test: dispatch was actually run by reviewer, not coder',
    fields: { role: 'reviewer' },
  });
  assertTrue('single-field-correction-ok', correct1.isError === false, JSON.stringify(correct1));
  const report1 = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertEq('single-field-correction-round-trip', report1.dispatches[0].role, 'reviewer');
  assertTrue('single-field-correction-recorded', Array.isArray(report1.corrections) && report1.corrections.length === 1, JSON.stringify(report1.corrections));
  const entry1Fields = (report1.corrections[0] || {}).fields || {};
  const key1 = 'dispatches[' + seq1 + '].role';
  assertTrue('single-field-correction-entry-has-key', Object.prototype.hasOwnProperty.call(entry1Fields, key1), JSON.stringify(entry1Fields));
  assertEq('single-field-correction-from', (entry1Fields[key1] || {}).from, 'coder');
  assertEq('single-field-correction-to', (entry1Fields[key1] || {}).to, 'reviewer');
  assertTrue('single-field-correction-reason-recorded', typeof report1.corrections[0].reason === 'string' && report1.corrections[0].reason.length > 0, JSON.stringify(report1.corrections[0]));
  assertTrue('single-field-correction-at-stamped', typeof report1.corrections[0].at === 'string' && report1.corrections[0].at.length > 0, JSON.stringify(report1.corrections[0]));
  assertEq('single-field-correction-kind-untouched', report1.dispatches[0].kind, 'initial');
  assertEq('single-field-correction-model-untouched', report1.dispatches[0].model.family, 'sonnet');

  // ===== Case 2: multi-field correction (role + kind + model) in ONE call.
  const t2 = await freshOpenTask();
  const seq2 = await appendDispatch(t2, { role: 'coder', kind: 'initial', model: OPUS });
  await finalize(t2);
  const correct2 = await reportCorrectDispatchEntry.handler({
    taskIid: t2,
    seq: seq2,
    reason: 'test: everything about this entry was wrong',
    fields: { role: 'qa', kind: 'rework', model: SONNET },
  });
  assertTrue('multi-field-correction-ok', correct2.isError === false, JSON.stringify(correct2));
  const report2 = JSON.parse((await reportGet.handler({ taskIid: t2 })).content[0].text).report;
  assertEq('multi-field-correction-role', report2.dispatches[0].role, 'qa');
  assertEq('multi-field-correction-kind', report2.dispatches[0].kind, 'rework');
  assertEq('multi-field-correction-model-family', report2.dispatches[0].model.family, 'sonnet');
  assertEq('multi-field-correction-model-id', report2.dispatches[0].model.id, 'claude-sonnet-5');
  const entry2Fields = (report2.corrections[0] || {}).fields || {};
  assertTrue(
    'multi-field-correction-all-three-keys',
    Object.prototype.hasOwnProperty.call(entry2Fields, 'dispatches[' + seq2 + '].role') &&
      Object.prototype.hasOwnProperty.call(entry2Fields, 'dispatches[' + seq2 + '].kind') &&
      Object.prototype.hasOwnProperty.call(entry2Fields, 'dispatches[' + seq2 + '].model'),
    JSON.stringify(entry2Fields),
  );
  const modelChange2 = entry2Fields['dispatches[' + seq2 + '].model'] || {};
  assertEq('multi-field-correction-model-from-family', (modelChange2.from || {}).family, 'opus');
  assertEq('multi-field-correction-model-to-family', (modelChange2.to || {}).family, 'sonnet');
  assertTrue('multi-field-correction-single-entry', report2.corrections.length === 1, JSON.stringify(report2.corrections));

  // ===== Case 3: THE DELIBERATE DEVIATION — correction accepted against a
  // report STILL IN DRAFT (Task #470 comment 21338's own live case shape).
  const t3 = await freshOpenTask();
  const seq3 = await appendDispatch(t3, { role: 'coder', kind: 'initial', model: OPUS });
  const draftBefore = JSON.parse((await reportGet.handler({ taskIid: t3 })).content[0].text).report;
  assertEq('draft-correction-precondition-is-draft', draftBefore.draft, true);
  const correct3 = await reportCorrectDispatchEntry.handler({
    taskIid: t3,
    seq: seq3,
    reason: 'test: model.family typo caught a minute after append, report still a draft',
    fields: { model: SONNET },
  });
  assertTrue('draft-correction-accepted', correct3.isError === false, JSON.stringify(correct3));
  const report3 = JSON.parse((await reportGet.handler({ taskIid: t3 })).content[0].text).report;
  assertEq('draft-correction-still-draft-after', report3.draft, true);
  assertEq('draft-correction-round-trip', report3.dispatches[0].model.family, 'sonnet');
  assertTrue('draft-correction-recorded', Array.isArray(report3.corrections) && report3.corrections.length === 1, JSON.stringify(report3.corrections));

  // ===== Case 4: refused on an unknown seq, never mutating.
  const t4 = await freshOpenTask();
  const seq4 = await appendDispatch(t4, { role: 'coder', kind: 'initial', model: SONNET });
  await finalize(t4);
  const correctBadSeq = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4 + 999,
    reason: 'test: should be refused, unknown seq',
    fields: { role: 'reviewer' },
  });
  assertTrue(
    'unknown-seq-refused',
    correctBadSeq.isError === true && /dispatch-not-found/.test(correctBadSeq.content[0].text),
    JSON.stringify(correctBadSeq),
  );
  const report4After = JSON.parse((await reportGet.handler({ taskIid: t4 })).content[0].text).report;
  assertTrue('unknown-seq-not-mutated', report4After.corrections === undefined, JSON.stringify(report4After));

  // ===== Case 5: refused when "reason" is missing/empty.
  const correctNoReason = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: '   ',
    fields: { role: 'reviewer' },
  });
  assertTrue(
    'empty-reason-refused',
    correctNoReason.isError === true && /correction-reason/.test(correctNoReason.content[0].text),
    JSON.stringify(correctNoReason),
  );

  // ===== Case 6: refused on a no-op call — every supplied value already
  // equals what is stored.
  const correctNoop = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: 'test: should be refused, role already coder',
    fields: { role: 'coder' },
  });
  assertTrue(
    'noop-refused',
    correctNoop.isError === true && /dispatch-entry-correction-noop/.test(correctNoop.content[0].text),
    JSON.stringify(correctNoop),
  );
  const report4AfterNoop = JSON.parse((await reportGet.handler({ taskIid: t4 })).content[0].text).report;
  assertTrue('noop-not-appended', report4AfterNoop.corrections === undefined, JSON.stringify(report4AfterNoop));
  // Noop with a model dict that is field-equal but a DIFFERENT object
  // reference must also be refused — comparison is by value, not identity.
  const correctNoopModel = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: 'test: should be refused, model already sonnet/claude-sonnet-5',
    fields: { model: { family: 'sonnet', id: 'claude-sonnet-5' } },
  });
  assertTrue(
    'noop-model-refused',
    correctNoopModel.isError === true && /dispatch-entry-correction-noop/.test(correctNoopModel.content[0].text),
    JSON.stringify(correctNoopModel),
  );

  // ===== Case 7: refused on an attempt to set started/ended/seq or any
  // token-split field — each one checked to be a REAL refusal (the guard
  // exists), not merely "would have passed anyway" (Task #470's own
  // instruction to verify against a build with the guard removed — see this
  // Task's own final summary for how that was actually done).
  const forbiddenKeyCases = [
    ['started', '2020-01-01T00:00:00.000Z'],
    ['ended', '2020-01-01T00:00:00.000Z'],
    ['seq', 999],
    ['input', 10],
    ['output', 5],
    ['cache_read', 0],
    ['cache_write', 0],
    ['cache_write_1h', 0],
    ['tokens', 15],
  ];
  for (const [key, value] of forbiddenKeyCases) {
    const fieldsArg = { role: 'reviewer' };
    fieldsArg[key] = value;
    const result = await reportCorrectDispatchEntry.handler({
      taskIid: t4,
      seq: seq4,
      reason: 'test: should be refused, forbidden key ' + key,
      fields: fieldsArg,
    });
    assertTrue(
      'forbidden-key-' + key + '-refused',
      result.isError === true && /dispatch-entry-correction-fields-unknown-key/.test(result.content[0].text) && result.content[0].text.indexOf(key) !== -1,
      JSON.stringify(result),
    );
  }
  const report4AfterForbidden = JSON.parse((await reportGet.handler({ taskIid: t4 })).content[0].text).report;
  assertTrue('forbidden-keys-never-mutated', report4AfterForbidden.corrections === undefined, JSON.stringify(report4AfterForbidden));

  // ===== Case 8: refused on an invalid model family, an invalid kind, and
  // an invalid role.
  const correctBadModel = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: 'test: should be refused, unrecognized model family',
    fields: { model: { family: 'gpt-nonexistent', id: 'x' } },
  });
  assertTrue('bad-model-refused', correctBadModel.isError === true, JSON.stringify(correctBadModel));
  const correctBadKind = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: 'test: should be refused, unrecognized kind',
    fields: { kind: 'resume' },
  });
  assertTrue(
    'bad-kind-refused',
    correctBadKind.isError === true && /dispatch-entry-correction-kind/.test(correctBadKind.content[0].text),
    JSON.stringify(correctBadKind),
  );
  const correctBadRole = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: 'test: should be refused, unrecognized role',
    fields: { role: 'not-a-real-role' },
  });
  assertTrue(
    'bad-role-refused',
    correctBadRole.isError === true && /dispatch-entry-correction-role/.test(correctBadRole.content[0].text),
    JSON.stringify(correctBadRole),
  );

  // ===== Case 9: refused when "fields" is missing or an empty object.
  const correctNoFields = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: 'test: should be refused, fields omitted',
  });
  assertTrue(
    'missing-fields-refused',
    correctNoFields.isError === true && /dispatch-entry-correction-fields/.test(correctNoFields.content[0].text),
    JSON.stringify(correctNoFields),
  );
  const correctEmptyFields = await reportCorrectDispatchEntry.handler({
    taskIid: t4,
    seq: seq4,
    reason: 'test: should be refused, fields is empty',
    fields: {},
  });
  assertTrue(
    'empty-fields-refused',
    correctEmptyFields.isError === true && /dispatch-entry-correction-fields-empty/.test(correctEmptyFields.content[0].text),
    JSON.stringify(correctEmptyFields),
  );

  // ===== Case 10: a SECOND correction on the SAME seq supersedes the
  // first — the chain grows, never collapsed.
  const t10 = await freshOpenTask();
  const seq10 = await appendDispatch(t10, { role: 'coder', kind: 'initial', model: SONNET });
  await finalize(t10);
  const correct10a = await reportCorrectDispatchEntry.handler({
    taskIid: t10,
    seq: seq10,
    reason: 'test: first correction',
    fields: { role: 'reviewer' },
  });
  assertTrue('second-correction-setup-ok', correct10a.isError === false, JSON.stringify(correct10a));
  const correct10b = await reportCorrectDispatchEntry.handler({
    taskIid: t10,
    seq: seq10,
    reason: 'test: second correction, first one was also wrong',
    fields: { role: 'qa' },
  });
  assertTrue('second-correction-ok', correct10b.isError === false, JSON.stringify(correct10b));
  const report10 = JSON.parse((await reportGet.handler({ taskIid: t10 })).content[0].text).report;
  assertTrue('second-correction-chain-grows', report10.corrections.length === 2, JSON.stringify(report10.corrections));
  const key10 = 'dispatches[' + seq10 + '].role';
  assertEq('second-correction-from-equals-first-to', (report10.corrections[1].fields[key10] || {}).from, 'reviewer');
  assertEq('second-correction-to', (report10.corrections[1].fields[key10] || {}).to, 'qa');
  assertEq('second-correction-report-value', report10.dispatches[0].role, 'qa');

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report-correct-dispatch-entry.test.sh cases passed (report_correct_dispatch_entry ' +
      'corrects role/kind/model on a dispatches[] entry, singly or together, round-tripped through report_get ' +
      'and recorded into the SHARED corrections[] array with scoped "dispatches[<seq>].<field>" keys carrying ' +
      '{from, to}; works on a DRAFT report as well as an already-finalized one (Task #470 comment 21338\'s own ' +
      'deliberate deviation from report_correct_mined_fields); refused on an unknown seq, a missing/blank ' +
      'reason, a no-op call (including a model correction equal by value but not by object identity), an ' +
      'attempt to set started/ended/seq or any of the six token-split fields, an unrecognized model/kind/role, ' +
      'and a missing/empty fields object; and a second correction on the same seq supersedes the first without ' +
      'collapsing the chain)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
