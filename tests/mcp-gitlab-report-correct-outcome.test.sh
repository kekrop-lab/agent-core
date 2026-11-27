#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for report_correct_mined_fields (tools/report-correct-mined-fields.cjs)
# gaining an "outcome" correction target, plus a destructive-defect fix on
# the SAME tool, both under #347 rework r1 (items 2 and 3):
#
#   - Item 2: before this change, "outcome" was not in MINED_FIELDS, so
#     report_correct_mined_fields refused it outright as an unrecognized key
#     ("outcome-unknown-key") — no tool could ever set/correct "outcome" on
#     a report that was already finalized without it (the concrete gap:
#     #339's own report). This file proves "outcome" is now reachable as a
#     SEPARATE, optional argument (never folded into "fields", since
#     "outcome" is deliberately excluded from MINED_FIELDS), guarded by the
#     identical "code.commits must be exactly 0" precondition
#     report_finalize already applies.
#   - Item 3: found on #346's review and reproduced directly — this tool
#     used to call renderReportComment(report) with no second argument,
#     silently DROPPING the recorded adoption-entry/follow-ups prose from
#     the note body on every mined-field correction (the report comment is
#     the only record of that prose). This file proves a correction now
#     round-trips both texts intact.
#
# #347 rework r2: the round-1 fix for item 3 above used a LOCAL, unanchored
# regex parser (`recoverAdoptionAndFollowUps`) that reintroduced the exact
# defect #346 (MR !384) had just spent two rework rounds removing from a
# DIFFERENT caller — an embedded "**Follow-ups:**"/"**Adoption entry:**"
# substring inside the OTHER field's own prose silently corrupted the
# recovered text, plus a narrower multi-paragraph truncation variant. That
# round's fix deleted the local parser and called the one shared,
# structure-anchored reader both callers used at the time,
# `report-schema.cjs`'s own `extractAdoptionAndFollowUps` (#346).
#
# agent-core Task #350 (this round): `extractAdoptionAndFollowUps` is now
# GONE — deleted outright, not narrowed further, because one of ITS OWN
# sub-shapes was proven mathematically unclosable (see
# `report-schema.cjs`'s own decision record on `renderReportComment`).
# `adoptionEntryText`/`followUpsText` are ordinary fields on the persisted
# `report` object now, INSIDE the JSON fence — so a correction no longer
# needs any recovery step at all; the plain `Object.assign({}, report)`
# `applyMinedFieldsCorrection` already performs just carries them across.
# Cases 7-8 below are updated for that:
#   7. An adoption-entry answer that embeds the literal "**Follow-ups:**"
#      label text inline, with a real, SEPARATE follow-ups answer also
#      present, survives a correction intact — trivially true now (each
#      field is stored independently inside the JSON fence, nothing is
#      parsed back out of prose), kept here as a regression guard against
#      ever reintroducing a prose-based recovery step.
#   8. A LEGACY report — finalized before #350, so `adoptionEntryText`/
#      `followUpsText` exist only as the OLD prose paragraphs beside the
#      fence, absent from the fence itself — has NOTHING for a correction to
#      carry across: `report_correct_mined_fields` neither throws (the old
#      single-marker legacy shape it used to refuse no longer has a parser
#      that could even notice it) nor recovers the prose; the corrected
#      report's `adoptionEntryText`/`followUpsText` come back honestly
#      absent (`report_get` normalizes to `null`), and the correction's OWN
#      rendered note body carries neither prose paragraph either — the two
#      answers are lost from THIS note revision (GitLab's own note-edit
#      history still holds the pre-correction body, unlike a lost value).
#      This is the concrete reason `scripts/migrate-report-adoption-followups.cjs`
#      exists: a legacy report is migrated once, before any correction is
#      ever run against it, not recovered on the fly by this tool.
#
# Same shape and spirit as tests/mcp-gitlab-report-outcome.test.sh:
# deliberately a separate file rather than an addition to
# tests/mcp-gitlab-report.test.sh (which already covers
# report_correct_mined_fields's pre-existing "fields"-only behaviour, Case
# 17) — a second, narrowly-scoped file here never collides with edits a
# concurrent Task makes to the existing ones. Deliberately at the repository
# ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Picked up
# by the shared tests-core CI job via its tests/mcp-gitlab-*.test.sh
# glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module (the same recipe
# tests/mcp-gitlab-report.test.sh already uses), and a throwaway PAT file
# written into a scratch directory.
#
# Scenarios:
#   1. outcome-only correction (fields omitted) accepted against a report
#      already finalized with code.commits: 0 — round-tripped via
#      report_get, and recorded into corrections[] with an "outcome" key
#      carrying {from, to} (from: null, the value finalize left it as).
#   2. A second outcome correction on the SAME report supersedes the first:
#      corrections.length grows to 2, the newest entry's "from" equals the
#      first correction's "to" (the chain, never collapsed).
#   3. outcome correction refused when the report's own already-persisted
#      code.commits is not 0 ("outcome-requires-zero-commits"), same rule
#      name report_finalize uses.
#   4. outcome correction accepted when THIS SAME call also corrects
#      fields.code down to 0 (the exact case #347's own review comment
#      names: code.commits corrected upward/downward via this same tool,
#      outcome re-validated against the value THIS call is about to
#      persist, never a stale one) — and refused when this same call's
#      fields.code correction is NOT zero.
#   5. Neither "fields" nor "outcome" given at all is refused exactly as
#      before ("mined-fields-required") — the pre-existing contract is
#      unchanged for a caller that never touches "outcome".
#   6. THE DESTRUCTIVE-DEFECT FIX (item 3): a report finalized with a real
#      adoption-entry AND a real follow-ups text, then corrected (a plain
#      "fields"-only correction, and separately an "outcome"-only one),
#      round-trips BOTH texts intact in the note body every time — this
#      case goes RED against the pre-fix renderReportComment(report) call
#      with no second argument.
#
# Usage: sh tests/mcp-gitlab-report-correct-outcome.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   REP-CORR-3 (outcome through a separate optional argument)
#   REP-SCHEMA-15 (outcome only when no commits exist)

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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-correct-outcome-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md 3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way tests/mcp-gitlab-report.test.sh's
# own runner already is).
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-report-correct-outcome-1234567890\n', 'utf8');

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
const reportFinalize = loadTool('report-finalize.cjs');
const reportCorrectMinedFields = loadTool('report-correct-mined-fields.cjs');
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
const FIELDS_COMMITS_POSITIVE = {
  code: { commits: 3, files_changed: 4, loc_added: 20, loc_removed: 5, modules: ['tooling'], tests_added: 1 },
};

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

  let taskIid = 200;
  async function freshFinalizedTask(fields, extra) {
    taskIid += 1;
    const t = taskIid;
    // Task #477: report_finalize now MINES code.commits itself (a real
    // repository/compare, mr:null so it diffs against DEFAULT_BRANCH) —
    // several cases below still depend on the FINALIZED report's own
    // persisted code.commits being genuinely positive (Case 3: an
    // outcome-only correction with no fields.code of its own falls back to
    // the persisted value). The mined count below is a FIXED 7, deliberately
    // DECOUPLED from whatever `fields.code.commits` itself declares (3 in
    // this file's own FIELDS_COMMITS_POSITIVE) — a naive pass-through
    // implementation would persist THAT caller value, never this one, so
    // Case 3's refusal only holds if the tool genuinely mined its own
    // answer and discarded the caller's.
    const MINED_POSITIVE_COMMIT_COUNT = 7;
    if (fields && fields.code && typeof fields.code.commits === 'number' && fields.code.commits > 0) {
      const commits = [];
      for (let i = 0; i < MINED_POSITIVE_COMMIT_COUNT; i += 1) commits.push({ id: 'c' + i });
      compareOverrideByKey[DEFAULT_BRANCH + '|task/' + t + '-x'] = { commits, diffs: [] };
    }
    const open = await reportOpen.handler({ taskIid: t, issue: null, branch: 'task/' + t + '-x' });
    assertTrue('setup-report-open-' + t, open.isError === false, JSON.stringify(open));
    const finalize = await reportFinalize.handler(
      Object.assign(
        {
          taskIid: t,
          mr: null,
          adoptionEntryText: 'no adoption entry: test',
          followUpsText: 'no follow-ups',
          fields,
        },
        extra || {},
      ),
    );
    assertTrue('setup-report-finalize-' + t, finalize.isError === false, JSON.stringify(finalize));
    return t;
  }

  // ===== Case 1: outcome-only correction accepted, code.commits already 0
  const t1 = await freshFinalizedTask(FIELDS_COMMITS_ZERO);
  const correct1 = await reportCorrectMinedFields.handler({
    taskIid: t1,
    reason: 'test: recording a no-change outcome that was missed at close time',
    outcome: { value: 'no-change' },
  });
  assertTrue('outcome-only-correction-ok', correct1.isError === false, JSON.stringify(correct1));
  const report1 = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertEq('outcome-only-correction-round-trip', JSON.stringify(report1.outcome), JSON.stringify({ value: 'no-change' }));
  assertTrue('outcome-only-correction-recorded', Array.isArray(report1.corrections) && report1.corrections.length === 1, JSON.stringify(report1.corrections));
  // Defensive indexing below (never a bare [0]/.fields.outcome chain): a
  // pre-fix run that fails the assertion just above must still finish this
  // file with a clean FAIL report, not an uncaught-exception crash that
  // hides every OTHER case's own result.
  const entry1 = (Array.isArray(report1.corrections) ? report1.corrections[0] : undefined) || {};
  const entry1Fields = entry1.fields || {};
  assertTrue('outcome-only-correction-entry-has-outcome-key', Object.prototype.hasOwnProperty.call(entry1Fields, 'outcome'), JSON.stringify(entry1));
  assertEq('outcome-only-correction-from-null', JSON.stringify((entry1Fields.outcome || {}).from), JSON.stringify(null));
  assertEq('outcome-only-correction-to-no-change', JSON.stringify((entry1Fields.outcome || {}).to), JSON.stringify({ value: 'no-change' }));
  assertTrue('outcome-only-correction-reason-recorded', typeof entry1.reason === 'string' && entry1.reason.length > 0, JSON.stringify(entry1));
  assertTrue('outcome-only-correction-at-stamped', typeof entry1.at === 'string' && entry1.at.length > 0, JSON.stringify(entry1));

  // ===== Case 2: a SECOND outcome correction supersedes the first — the
  // chain grows, it is never collapsed.
  const correct1b = await reportCorrectMinedFields.handler({
    taskIid: t1,
    reason: 'test: actually it was absorbed, not merely no-change',
    outcome: { value: 'absorbed', absorbedBy: 555 },
  });
  assertTrue('outcome-second-correction-ok', correct1b.isError === false, JSON.stringify(correct1b));
  const report1b = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  const corrections1b = Array.isArray(report1b.corrections) ? report1b.corrections : [];
  assertTrue('outcome-second-correction-chain-grows', corrections1b.length === 2, JSON.stringify(report1b.corrections));
  const entry1b = corrections1b[1] || {};
  const entry1bFields = entry1b.fields || {};
  assertEq('outcome-second-correction-from-equals-first-to', JSON.stringify((entry1bFields.outcome || {}).from), JSON.stringify({ value: 'no-change' }));
  assertEq('outcome-second-correction-to-absorbed', JSON.stringify((entry1bFields.outcome || {}).to), JSON.stringify({ value: 'absorbed', absorbedBy: 555 }));
  assertEq('outcome-second-correction-report-value', JSON.stringify(report1b.outcome), JSON.stringify({ value: 'absorbed', absorbedBy: 555 }));

  // ===== Case 3: outcome correction refused when the report's own
  // already-persisted code.commits is not 0. Mutation-proof by construction:
  // this assertion would flip to a pass if the guard were dropped from
  // report-correct-mined-fields.cjs's handler.
  const t3 = await freshFinalizedTask(FIELDS_COMMITS_POSITIVE);
  const correct3 = await reportCorrectMinedFields.handler({
    taskIid: t3,
    reason: 'test: should be refused, code.commits is 3',
    outcome: { value: 'no-change' },
  });
  assertTrue(
    'outcome-correction-refused-when-commits-positive',
    correct3.isError === true && /outcome-requires-zero-commits/.test(correct3.content[0].text),
    JSON.stringify(correct3),
  );
  const report3After = JSON.parse((await reportGet.handler({ taskIid: t3 })).content[0].text).report;
  assertTrue('outcome-correction-refusal-not-mutated', report3After.outcome === null, JSON.stringify(report3After));
  assertTrue('outcome-correction-refusal-no-corrections', report3After.corrections === undefined, JSON.stringify(report3After));

  // ===== Case 4: outcome re-validated against THIS SAME call's fields.code
  // correction, never a stale persisted value.
  const t4 = await freshFinalizedTask(FIELDS_COMMITS_POSITIVE);
  const correct4Accept = await reportCorrectMinedFields.handler({
    taskIid: t4,
    reason: 'test: code.commits was mis-measured, correcting to 0 and recording why',
    fields: FIELDS_COMMITS_ZERO,
    outcome: { value: 'no-change' },
  });
  assertTrue('outcome-with-same-call-code-correction-to-zero-ok', correct4Accept.isError === false, JSON.stringify(correct4Accept));
  const report4 = JSON.parse((await reportGet.handler({ taskIid: t4 })).content[0].text).report;
  assertEq('outcome-with-same-call-code-correction-round-trip', JSON.stringify(report4.outcome), JSON.stringify({ value: 'no-change' }));
  assertEq('outcome-with-same-call-code-correction-commits-round-trip', report4.code.commits, 0);

  const t5 = await freshFinalizedTask(FIELDS_COMMITS_ZERO);
  const correct5Refuse = await reportCorrectMinedFields.handler({
    taskIid: t5,
    reason: 'test: should be refused, this same call corrects code.commits UP to 3',
    fields: FIELDS_COMMITS_POSITIVE,
    outcome: { value: 'no-change' },
  });
  assertTrue(
    'outcome-with-same-call-code-correction-to-positive-refused',
    correct5Refuse.isError === true && /outcome-requires-zero-commits/.test(correct5Refuse.content[0].text),
    JSON.stringify(correct5Refuse),
  );

  // ===== Case 5: neither "fields" nor "outcome" — refused exactly as
  // before this Task ("mined-fields-required"), the pre-existing contract
  // unchanged for a caller that never touches "outcome".
  const t6 = await freshFinalizedTask(FIELDS_COMMITS_ZERO);
  const correctNeither = await reportCorrectMinedFields.handler({
    taskIid: t6,
    reason: 'test: should be refused, neither fields nor outcome given',
  });
  assertTrue(
    'correction-neither-fields-nor-outcome-refused',
    correctNeither.isError === true && /mined-fields-required/.test(correctNeither.content[0].text),
    JSON.stringify(correctNeither),
  );

  // ===== Case 6 (item 3 — THE DESTRUCTIVE DEFECT): a correction must
  // round-trip the adoption-entry/follow-ups prose intact, never drop it.
  const t7 = await freshFinalizedTask(FIELDS_COMMITS_ZERO, {
    adoptionEntryText: 'v9.9.9 gains a totally real feature described here for round-trip purposes.',
    followUpsText: 'Follow-up: a genuinely separate concern noticed in passing, out of scope for this Task.',
  });
  const beforeCorrectionNote = notesFor(String(t7))[0];
  assertTrue('prose-present-before-correction-adoption', /\*\*Adoption entry:\*\* v9\.9\.9 gains a totally real feature/.test(beforeCorrectionNote.body), beforeCorrectionNote.body);
  assertTrue('prose-present-before-correction-followups', /\*\*Follow-ups:\*\* Follow-up: a genuinely separate concern/.test(beforeCorrectionNote.body), beforeCorrectionNote.body);

  // A plain "fields"-only correction.
  const correctFieldsOnly = await reportCorrectMinedFields.handler({
    taskIid: t7,
    reason: 'test: correcting route after the fact',
    fields: { route: ['status::backlog', 'status::in-review'] },
  });
  assertTrue('prose-fields-only-correction-ok', correctFieldsOnly.isError === false, JSON.stringify(correctFieldsOnly));
  const noteAfterFieldsOnly = notesFor(String(t7))[0];
  assertTrue(
    'prose-survives-fields-only-correction-adoption',
    /\*\*Adoption entry:\*\* v9\.9\.9 gains a totally real feature/.test(noteAfterFieldsOnly.body),
    noteAfterFieldsOnly.body,
  );
  assertTrue(
    'prose-survives-fields-only-correction-followups',
    /\*\*Follow-ups:\*\* Follow-up: a genuinely separate concern/.test(noteAfterFieldsOnly.body),
    noteAfterFieldsOnly.body,
  );

  // An "outcome"-only correction on the SAME report — the prose must
  // survive this path too, not merely the "fields" path.
  const correctOutcomeOnly = await reportCorrectMinedFields.handler({
    taskIid: t7,
    reason: 'test: recording outcome after the fact, prose must still survive',
    outcome: { value: 'no-change' },
  });
  assertTrue('prose-outcome-only-correction-ok', correctOutcomeOnly.isError === false, JSON.stringify(correctOutcomeOnly));
  const noteAfterOutcomeOnly = notesFor(String(t7))[0];
  assertTrue(
    'prose-survives-outcome-only-correction-adoption',
    /\*\*Adoption entry:\*\* v9\.9\.9 gains a totally real feature/.test(noteAfterOutcomeOnly.body),
    noteAfterOutcomeOnly.body,
  );
  assertTrue(
    'prose-survives-outcome-only-correction-followups',
    /\*\*Follow-ups:\*\* Follow-up: a genuinely separate concern/.test(noteAfterOutcomeOnly.body),
    noteAfterOutcomeOnly.body,
  );

  // ===== Case 7: an adoption-entry answer that embeds the literal
  // "**Follow-ups:**" label text inline, with a real, SEPARATE follow-ups
  // answer also present. #350: each field is stored independently inside
  // the JSON fence, so a correction cannot corrupt the other field no
  // matter what either one's own prose contains — kept as a regression
  // guard against ever reintroducing a prose-based recovery step (the
  // round-1 local regex parser, and later the shared
  // `extractAdoptionAndFollowUps` it was replaced by, both got exactly this
  // case wrong at least once in this file's own history).
  const EMBEDDED_ADOPTION_TEXT =
    'This entry explains that **Follow-ups:** normally come after, but here they are described inline.';
  const REAL_FOLLOWUPS_TEXT = 'A genuinely separate concern noticed in passing.';
  const t8 = await freshFinalizedTask(FIELDS_COMMITS_ZERO, {
    adoptionEntryText: EMBEDDED_ADOPTION_TEXT,
    followUpsText: REAL_FOLLOWUPS_TEXT,
  });
  const correctEmbedded = await reportCorrectMinedFields.handler({
    taskIid: t8,
    reason: 'test: correction must not corrupt an adoption entry that embeds a Follow-ups-looking substring',
    fields: { route: ['status::backlog', 'status::in-review'] },
  });
  assertTrue('embedded-marker-correction-ok', correctEmbedded.isError === false, JSON.stringify(correctEmbedded));
  const reportAfterEmbedded = JSON.parse((await reportGet.handler({ taskIid: t8 })).content[0].text);
  assertEq('embedded-marker-adoption-text-intact', reportAfterEmbedded.adoptionEntryText, EMBEDDED_ADOPTION_TEXT);
  assertEq('embedded-marker-followups-text-not-corrupted', reportAfterEmbedded.followUpsText, REAL_FOLLOWUPS_TEXT);

  // ===== Case 8 (#350): a LEGACY report — the exact shape report_finalize
  // produced before this Task: both answers rendered as prose paragraphs
  // beside the JSON fence, but ABSENT from the fence itself. Simulated by
  // finalizing normally (which now also writes them into the fence) and
  // then surgically stripping them back OUT of the fence's own JSON, the
  // way a report genuinely finalized before #350 would already look —
  // rather than via the normal report_finalize path, which cannot itself
  // produce this shape any more.
  const LEGACY_ADOPTION_TEXT = 'Adoption text for the legacy-report simulation case.';
  const LEGACY_FOLLOWUPS_TEXT = 'Follow-ups text for the legacy-report simulation case.';
  const t9 = await freshFinalizedTask(FIELDS_COMMITS_ZERO, {
    adoptionEntryText: LEGACY_ADOPTION_TEXT,
    followUpsText: LEGACY_FOLLOWUPS_TEXT,
  });
  const note9 = notesFor(String(t9))[0];
  const fenceMatch9 = /```json\n([\s\S]*?)\n```/.exec(note9.body);
  assertTrue('legacy-setup-fence-found', !!fenceMatch9, note9.body);
  const legacyFenceReport = JSON.parse(fenceMatch9[1]);
  delete legacyFenceReport.adoptionEntryText;
  delete legacyFenceReport.followUpsText;
  note9.body = note9.body.slice(0, fenceMatch9.index) + '```json\n' + JSON.stringify(legacyFenceReport) + '\n```';
  assertTrue(
    'legacy-setup-prose-present-fence-fields-absent',
    note9.body.indexOf('**Adoption entry:** ' + LEGACY_ADOPTION_TEXT) !== -1 &&
      note9.body.indexOf('**Follow-ups:** ' + LEGACY_FOLLOWUPS_TEXT) !== -1 &&
      !Object.prototype.hasOwnProperty.call(JSON.parse(/```json\n([\s\S]*?)\n```/.exec(note9.body)[1]), 'adoptionEntryText'),
    note9.body,
  );

  // A correction against this legacy shape neither throws (there is no
  // parser left that could even notice the prose) nor recovers the prose —
  // it simply has nothing to carry across, the same as any other absent
  // field applyMinedFieldsCorrection's plain Object.assign copies untouched.
  const correctLegacy = await reportCorrectMinedFields.handler({
    taskIid: t9,
    reason: 'test: correcting a legacy (pre-#350) report — nothing left to recover the prose from',
    fields: { route: ['status::backlog', 'status::in-review'] },
  });
  assertTrue('legacy-correction-ok-not-a-refusal', correctLegacy.isError === false, JSON.stringify(correctLegacy));

  const reportAfterLegacyCorrection = JSON.parse((await reportGet.handler({ taskIid: t9 })).content[0].text);
  assertTrue(
    'legacy-correction-adoption-honestly-null',
    reportAfterLegacyCorrection.adoptionEntryText === null,
    JSON.stringify(reportAfterLegacyCorrection),
  );
  assertTrue(
    'legacy-correction-followups-honestly-null',
    reportAfterLegacyCorrection.followUpsText === null,
    JSON.stringify(reportAfterLegacyCorrection),
  );
  // The correction's own rendered note body carries neither prose paragraph
  // either (renderReportComment omits a paragraph whose field is absent) —
  // this note revision genuinely loses the two answers; GitLab's own
  // note-edit history still holds the pre-correction body, the migration
  // script exists precisely so this path is never hit for real.
  const noteAfterLegacyCorrection = notesFor(String(t9))[0];
  assertTrue(
    'legacy-correction-note-carries-no-adoption-paragraph',
    noteAfterLegacyCorrection.body.indexOf('**Adoption entry:**') === -1,
    noteAfterLegacyCorrection.body,
  );
  assertTrue(
    'legacy-correction-note-carries-no-followups-paragraph',
    noteAfterLegacyCorrection.body.indexOf('**Follow-ups:**') === -1,
    noteAfterLegacyCorrection.body,
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report-correct-outcome.test.sh cases passed (report_correct_mined_fields\'s new ' +
      '"outcome" correction target: outcome-only correction accepted/round-tripped/recorded into ' +
      'corrections[] with an {from, to} pair, a second correction supersedes the first without collapsing ' +
      'the chain, refused when the resulting code.commits is not 0 whether that value is already-persisted ' +
      'or corrected in the SAME call, the pre-existing "neither fields nor outcome" refusal is unchanged, ' +
      'and the destructive #346-found defect is fixed: a correction now round-trips the adoption-entry and ' +
      'follow-ups text intact through both the "fields"-only and the "outcome"-only correction path; ' +
      'plus (#350) adoptionEntryText/followUpsText living as ordinary fields inside the JSON fence means a ' +
      'correction carries an embedded "**Follow-ups:**"-looking substring across untouched with no parser ' +
      'left to corrupt it, and a LEGACY (pre-#350) report has nothing for a correction to recover: neither ' +
      'answer is invented, and the corrected note carries neither prose paragraph either)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
