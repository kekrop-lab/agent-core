#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CORR-8 - report_correct_branch repairs a stored branch on a draft or finalized report and re-mines
#   REP-CORR-1 - the correction keeps the superseded branch in corrections[]
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #517: report_open accepting an explicit
# `branch: null` for a decision-only Task, report_finalize/report-mining.cjs
# treating that as a real, computed zero diff (never an error, never an
# unmeasured gap), and the new report_correct_branch repair path for a
# report whose branch was already stored wrongly (the literal string
# "null"/"none", silently accepted before this Task). Deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*):
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow.
#
# THREE DEFECTS, ONE PATH — each covered end to end below:
#   1. report_open used to accept "branch" only as a non-empty string, so a
#      decision-only Task (never dispatched to an execution role, no branch
#      to diff) could never open a report at all, while item_close's own
#      gate requires every Task to carry a finalized one. Case 1 proves
#      "branch": null now opens cleanly; Case 2 proves report_finalize then
#      mines pipelines/code as a genuine, computed zero (never null, never
#      an error) and finalizes to "outcome": {"value": "no-change"} — the
#      close gate this whole Task exists to unblock.
#   2. The literal string "null" (or "none") used to be accepted SILENTLY as
#      a branch name. Case 3 proves report_open now refuses each bogus shape
#      loudly, by name, before ever reaching the network.
#   3. A report whose branch was already stored wrongly (case: a report
#      injected directly into the stub's own note store, the same technique
#      tests/mcp-gitlab-report.test.sh's own Case 21/22 already use, since
#      the current write path can no longer PRODUCE this shape) used to be
#      permanently wedged — report_finalize refuses with
#      "code-diff-unreadable" mining against a ref that does not exist, and
#      no correction tool reached "branch". Case 4 proves report_correct_branch
#      repairs it (corrections[] gains an {from, to} entry, the superseded
#      value retained) on a report that is STILL A DRAFT (deliberately,
#      unlike report_correct_mined_fields/report_correct_authored_text — see
#      that tool's own header for why), and Case 5 proves the repaired
#      report then finalizes cleanly to the same real zero-diff/no-change
#      shape as Case 2. Case 6 covers report_correct_branch's own refusals
#      (a bogus replacement value, a missing reason, no report at all).
#
# REWORK ROUND 1 (Reviewer-found Critical, verified by execution): correcting
# "branch" alone on an ALREADY-FINALIZED report used to leave "pipelines"/
# "code" standing as a measurement against the OLD branch, producing a
# self-contradictory report nothing else in the system checks for — a null
# branch carrying a real diff, or the reverse. report_correct_branch now
# RE-MINES "pipelines"/"code" against the corrected branch in the SAME
# corrections[] entry whenever the report is already finalized (see
# tools/lib/report-schema.cjs's own applyBranchCorrection header for the
# full decision record on re-mining vs. refusing). Case 7 proves the
# real-branch-with-a-real-diff -> null direction; Case 8 proves the reverse,
# null -> a real branch with a real diff. A hit counter on the stub's own
# pipelines/compare/merge_request/discussions/project endpoints (added for these two
# cases only) proves Cases 1-6 above still never touch the network at all —
# asserted BETWEEN Case 6 and Case 7, before those endpoints are ever
# legitimately exercised.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server (Node's stdlib http, loopback, ephemeral port). Cases 1-6
# exercise only notes/resource_label_events/the bare issue resource — a
# branch-less mine's own code path never asks for anything else, proven by
# the zero-hit-count assertion described above, not merely by the
# endpoints' historical absence. Cases 7-8 (rework r1) additionally need
# pipelines/compare/merge_request/discussions/project endpoints, registered with
# explicit per-case overrides so each produces a genuine, non-zero
# measurement to correct away from or onto.
#
# Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Usage: sh tests/mcp-gitlab-report-branchless.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-1 — a branch is explicit null or a real name
#   MCP-REP-15 — report_correct_branch repairs a stored branch
#   MCPT-33 - report_open takes an explicit null branch and refuses placeholders
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export TREE_LISTING="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/tree-listing.cjs"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-branchless-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling mcp-gitlab-*.test.sh
# runner already is).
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-branchless-1234567890\n', 'utf8');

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
const reportCorrectBranch = loadTool('report-correct-branch.cjs');
const reportGet = loadTool('report-get.cjs');

// ---- stub GitLab server: one project, notes keyed per Task iid, in memory.
// Cases 1-6 need only notes/resource_label_events/the bare issue resource;
// Cases 7-8 (rework r1) additionally need pipelines/compare/merge_request/
// discussions/project, added below with their own override maps, defaulting
// to zero/empty exactly like tests/mcp-gitlab-report.test.sh's own stub. A
// hit counter on those five proves Cases 1-6's branch-less mining never
// touches them at all — this file's own header explains why that assertion,
// not merely the endpoints' historical absence, is now the real proof.
let notesByTask = {};
let nextId = 1;
let networkyEndpointHits = 0;
let pipelinesByBranch = {};
let lastCompareAnswer = null; // Task #1168: the last GET /repository/compare answer, mirrored by the tree stub
let compareOverrideByKey = {}; // `${from}|${to}` -> {commits, diffs} -- mr-less `code` fallback only (Task #526)
let mrResourceByIid = {};
let mrDiffsByMr = {}; // mr iid -> diffs[] entries (Task #526, the MR-backed `code` path's own endpoint)
let mrCommitsByMr = {}; // mr iid -> commit objects (Task #526, ditto)
const DEFAULT_BRANCH = 'master';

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

// A single synthetic status::backlog "add" event for every task, unless a
// case injects its own -- keeps mineRoute/mineTiming non-null (the same
// default tests/mcp-gitlab-report.test.sh's own stub already relies on),
// which report_finalize's own assertablePresenceCheck requires regardless
// of branch.
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];
let labelEventsByTask = {};
let issueStateByTask = {};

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

    const labelEventsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (labelEventsMatch && req.method === 'GET') {
      send(200, labelEventsByTask[labelEventsMatch[1]] || DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)$'));
    if (issueMatch && req.method === 'GET') {
      send(200, issueStateByTask[issueMatch[1]] || { state: 'opened', closed_at: null });
      return;
    }

    // Rework r1 (Cases 7-8 only) -- each hit here is counted; Cases 1-6's
    // own branch-less mining must never reach any of these four.
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/pipelines' && req.method === 'GET') {
      networkyEndpointHits += 1;
      const ref = url.searchParams.get('ref');
      send(200, pipelinesByBranch[ref] || [], { 'X-Next-Page': '' });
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
      send(200, treeListing(rows, url.searchParams.get("path") || "", url.searchParams.get("recursive") === "true"));
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && req.method === 'GET') {
      networkyEndpointHits += 1;
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      lastCompareAnswer = compareOverrideByKey[from + '|' + to] || { commits: [], diffs: [] };
      send(200, lastCompareAnswer);
      return;
    }
    const mrResourceMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)$'));
    if (mrResourceMatch && req.method === 'GET') {
      networkyEndpointHits += 1;
      // Task #1168: mining reads the MR resource again (changes_count decides whether /diffs is complete), so the default
      // carries a sha and a plain changes_count equal to the diffs this stub serves for that MR.
      send(
        200,
        mrResourceByIid[mrResourceMatch[1]] || {
          sha: 'generic-head-sha',
          changes_count: String((mrDiffsByMr[mrResourceMatch[1]] || []).length),
          diff_refs: { base_sha: DEFAULT_BRANCH, head_sha: 'generic-head-sha' },
        },
      );
      return;
    }
    // Task #526: the MR-backed `code` path's own two endpoints, replacing
    // the diff_refs-based `repository/compare` call above for an mr-bearing
    // report that HAS a real branch (Case 7 below, before its own
    // branch-correction step).
    const mrDiffsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/diffs$'));
    if (mrDiffsMatch && req.method === 'GET') {
      networkyEndpointHits += 1;
      send(200, mrDiffsByMr[mrDiffsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrCommitsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/commits$'));
    if (mrCommitsMatch && req.method === 'GET') {
      networkyEndpointHits += 1;
      send(200, mrCommitsByMr[mrCommitsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrDiscussionsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/discussions$'));
    if (mrDiscussionsMatch && req.method === 'GET') {
      networkyEndpointHits += 1;
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID && req.method === 'GET') {
      networkyEndpointHits += 1;
      send(200, { default_branch: DEFAULT_BRANCH });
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

// tests_added: 0 -- agent-core Issue #606 / Task #607: now REQUIRED at
// report_finalize, so every fixture's own "fields" argument below supplies
// it and this expected shape carries it too.
const ZERO_CODE = { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], loc_unmeasured_reason: null, tests_added: 0 };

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

  // ===== Case 1: report_open with branch: null opens cleanly ============
  const TASK1 = 1001;
  const open1 = await reportOpen.handler({ taskIid: TASK1, issue: null, branch: null });
  assertTrue('case1-open-ok', open1.isError === false, JSON.stringify(open1));
  const open1Report = JSON.parse(open1.content[0].text).report;
  assertEq('case1-branch-is-null', open1Report.branch, null);
  assertEq('case1-draft-true', open1Report.draft, true);

  // ===== Case 2: report_finalize on that branch-less report mines a real,
  // computed zero for pipelines/code (never null, never an error) and
  // finalizes with outcome: no-change -- the exact shape item_close's own
  // report-completeness gate requires. The stub registers NO
  // pipelines/compare endpoint at all: a regression that made mining ask
  // the network for either would 404 and fail this case loudly.
  const finalize1 = await reportFinalize.handler({
    taskIid: TASK1,
    mr: null,
    adoptionEntryText: 'no adoption entry: pure tracker decision, no branch was ever created',
    followUpsText: 'no follow-ups',
    fields: { route: ['status::impl'], code: { tests_added: 0 } },
    outcome: { value: 'no-change' },
  });
  assertTrue('case2-finalize-ok', finalize1.isError === false, JSON.stringify(finalize1));
  const finalize1Report = JSON.parse(finalize1.content[0].text).report;
  assertEq('case2-draft-false', finalize1Report.draft, false);
  assertTrue('case2-pipelines-is-empty-array', Array.isArray(finalize1Report.pipelines) && finalize1Report.pipelines.length === 0, JSON.stringify(finalize1Report.pipelines));
  assertTrue('case2-code-is-real-zero', JSON.stringify(finalize1Report.code) === JSON.stringify(ZERO_CODE), JSON.stringify(finalize1Report.code));
  assertTrue('case2-outcome-no-change', finalize1Report.outcome && finalize1Report.outcome.value === 'no-change', JSON.stringify(finalize1Report.outcome));

  // Round-trip via report_get too -- the persisted NOTE, not merely the
  // tool's own return value, carries the same shape.
  const get1 = await reportGet.handler({ taskIid: TASK1 });
  assertTrue('case2-report-get-ok', get1.isError === false, JSON.stringify(get1));
  const get1Body = JSON.parse(get1.content[0].text);
  assertEq('case2-report-get-branch-null', get1Body.report.branch, null);
  assertTrue('case2-report-get-code-real-zero', JSON.stringify(get1Body.report.code) === JSON.stringify(ZERO_CODE), JSON.stringify(get1Body.report.code));

  // ===== Case 3: report_open refuses an obviously bogus branch, loudly,
  // by name, before ever reaching the network (a fresh Task each time, so
  // Case 1's already-open report never interferes).
  const bogusCases = [
    { taskIid: 1002, branch: 'null', label: 'literal-null-string' },
    { taskIid: 1003, branch: 'NoNe', label: 'literal-none-string-case-insensitive' },
    { taskIid: 1004, branch: '   ', label: 'whitespace-only' },
    { taskIid: 1005, branch: '', label: 'empty-string' },
  ];
  for (const c of bogusCases) {
    const res = await reportOpen.handler({ taskIid: c.taskIid, issue: null, branch: c.branch });
    assertTrue('case3-refused-' + c.label, res.isError === true && /branch/i.test(res.content[0].text), JSON.stringify(res));
  }

  // ===== Case 4: report_correct_branch repairs an ALREADY wrongly-stored
  // branch on a STILL-DRAFT report -- the exact shape the current write
  // path can no longer produce (report_open itself now refuses "null" as
  // bogus), injected directly into the stub's own note store, the same
  // technique tests/mcp-gitlab-report.test.sh's own Case 21/22 already use.
  const TASK2 = 2001;
  const wedgedReport = {
    schema: 'kekrop-task-report/1',
    task: TASK2,
    issue: null,
    branch: 'null', // the historical bogus shape (agent-core Tasks #515/#516)
    mr: null,
    route: null,
    timing: null,
    dispatches: [],
    review: null,
    qa: null,
    pipelines: null,
    code: null,
    draft: true,
  };
  const wedgedNote = {
    id: nextId++,
    body: '```json\n' + JSON.stringify(wedgedReport) + '\n```',
    author: { username: 'teststub-architect' },
    created_at: new Date().toISOString(),
  };
  notesFor(TASK2).push(wedgedNote);

  const correct1 = await reportCorrectBranch.handler({ taskIid: TASK2, reason: 'branch was mistakenly stored as the literal string "null" instead of a real null', branch: null });
  assertTrue('case4-correct-branch-ok', correct1.isError === false, JSON.stringify(correct1));
  const correct1Body = JSON.parse(correct1.content[0].text);
  assertEq('case4-report-branch-now-null', correct1Body.report.branch, null);
  assertEq('case4-report-still-draft', correct1Body.report.draft, true);
  assertEq('case4-correction-from', correct1Body.correction.fields.branch.from, 'null');
  assertEq('case4-correction-to', correct1Body.correction.fields.branch.to, null);
  assertTrue('case4-corrections-array-on-report', Array.isArray(correct1Body.report.corrections) && correct1Body.report.corrections.length === 1, JSON.stringify(correct1Body.report.corrections));

  // ===== Case 5: the repaired report NOW finalizes cleanly, same
  // real-zero/no-change shape as Case 2 -- proving the report is genuinely
  // unwedged, not merely relabeled.
  const finalize2 = await reportFinalize.handler({
    taskIid: TASK2,
    mr: null,
    adoptionEntryText: 'no adoption entry: pure tracker decision, no branch was ever created',
    followUpsText: 'no follow-ups',
    fields: { route: ['status::impl'], code: { tests_added: 0 } },
    outcome: { value: 'no-change' },
  });
  assertTrue('case5-finalize-after-repair-ok', finalize2.isError === false, JSON.stringify(finalize2));
  const finalize2Report = JSON.parse(finalize2.content[0].text).report;
  assertEq('case5-draft-false', finalize2Report.draft, false);
  assertTrue('case5-code-real-zero', JSON.stringify(finalize2Report.code) === JSON.stringify(ZERO_CODE), JSON.stringify(finalize2Report.code));
  assertTrue('case5-outcome-no-change', finalize2Report.outcome && finalize2Report.outcome.value === 'no-change', JSON.stringify(finalize2Report.outcome));
  // The pre-repair corrections[] entry survives the finalize untouched.
  assertTrue('case5-corrections-preserved', Array.isArray(finalize2Report.corrections) && finalize2Report.corrections.length === 1, JSON.stringify(finalize2Report.corrections));

  // ===== Case 6: report_correct_branch's own refusals =====
  const TASK3 = 3001;
  const openForCorrectionRefusals = await reportOpen.handler({ taskIid: TASK3, issue: null, branch: 'task/3001-x' });
  assertTrue('case6-setup-open-ok', openForCorrectionRefusals.isError === false, JSON.stringify(openForCorrectionRefusals));

  const bogusReplacement = await reportCorrectBranch.handler({ taskIid: TASK3, reason: 'trying to replace with another bogus value', branch: 'none' });
  assertTrue('case6-bogus-replacement-refused', bogusReplacement.isError === true && /branch/i.test(bogusReplacement.content[0].text), JSON.stringify(bogusReplacement));

  const missingReason = await reportCorrectBranch.handler({ taskIid: TASK3, reason: '', branch: null });
  assertTrue('case6-missing-reason-refused', missingReason.isError === true && /reason/i.test(missingReason.content[0].text), JSON.stringify(missingReason));

  const noReport = await reportCorrectBranch.handler({ taskIid: 999999, reason: 'no report exists for this task', branch: null });
  assertTrue('case6-no-report-refused', noReport.isError === true && /report-not-open/.test(noReport.content[0].text), JSON.stringify(noReport));

  // ===== Zero-network checkpoint: Cases 1-6 above, all branch-less mining,
  // must never have touched pipelines/compare/merge_request/discussions/project.
  assertEq('cases1-6-never-touched-networky-endpoints', networkyEndpointHits, 0);

  // ===== Case 7 (rework r1): a FINALIZED report with a REAL branch and a
  // REAL, non-zero diff, corrected to branch: null -- the invariant this
  // rework closes: "pipelines"/"code" must be RE-MINED to the real zero a
  // null branch produces, never left standing as the old, non-zero
  // measurement next to the new null branch.
  const TASK4 = 4001;
  const TASK4_BRANCH = 'task/4001-real-branch';
  const TASK4_MR = 500;
  // Task #526: mining now reads MR 500's own /diffs+/commits, never
  // `repository/compare` (against diff_refs or otherwise).
  mrCommitsByMr[String(TASK4_MR)] = [{ id: 'task4-commit-1' }];
  mrDiffsByMr[String(TASK4_MR)] = [{ new_path: 'src/task4.txt', old_path: 'src/task4.txt', diff: '+added line\n' }];

  const open4 = await reportOpen.handler({ taskIid: TASK4, issue: null, branch: TASK4_BRANCH });
  assertTrue('case7-setup-open-ok', open4.isError === false, JSON.stringify(open4));
  const finalize4 = await reportFinalize.handler({
    taskIid: TASK4,
    mr: TASK4_MR,
    adoptionEntryText: 'shipped a real change on a real branch',
    followUpsText: 'no follow-ups',
    fields: { route: ['status::impl'], code: { tests_added: 0 } },
  });
  assertTrue('case7-setup-finalize-ok', finalize4.isError === false, JSON.stringify(finalize4));
  const finalize4Report = JSON.parse(finalize4.content[0].text).report;
  assertEq('case7-setup-branch-real', finalize4Report.branch, TASK4_BRANCH);
  assertTrue('case7-setup-code-nonzero', finalize4Report.code.commits === 1 && finalize4Report.code.files_changed === 1, JSON.stringify(finalize4Report.code));

  const correct4 = await reportCorrectBranch.handler({ taskIid: TASK4, reason: 'this Task never actually needed a branch; branch/mr were recorded in error', branch: null });
  assertTrue('case7-correct-branch-ok', correct4.isError === false, JSON.stringify(correct4));
  const correct4Body = JSON.parse(correct4.content[0].text);
  assertEq('case7-branch-now-null', correct4Body.report.branch, null);
  assertTrue('case7-code-remined-to-real-zero', JSON.stringify(correct4Body.report.code) === JSON.stringify(ZERO_CODE), JSON.stringify(correct4Body.report.code));
  assertTrue('case7-pipelines-remined-to-real-empty', Array.isArray(correct4Body.report.pipelines) && correct4Body.report.pipelines.length === 0, JSON.stringify(correct4Body.report.pipelines));
  // The SAME corrections[] entry records what happened to "code" too, not
  // only "branch" -- both the stale (non-zero) "from" and the fresh
  // (zero) "to" are retained.
  const correct4Entry = correct4Body.correction.fields;
  assertEq('case7-correction-branch-from', correct4Entry.branch.from, TASK4_BRANCH);
  assertEq('case7-correction-branch-to', correct4Entry.branch.to, null);
  assertTrue('case7-correction-code-from-nonzero', correct4Entry.code.from.commits === 1, JSON.stringify(correct4Entry.code));
  assertTrue('case7-correction-code-to-real-zero', JSON.stringify(correct4Entry.code.to) === JSON.stringify(ZERO_CODE), JSON.stringify(correct4Entry.code));

  // ===== Case 8 (rework r1): the REVERSE direction -- a FINALIZED report
  // that genuinely had no branch (a real, mined zero, outcome: no-change),
  // corrected to a REAL branch that carries a REAL, non-zero diff.
  // "pipelines"/"code" must be RE-MINED to that real measurement, never
  // left standing as the old zero next to the new, real branch.
  const TASK5 = 5001;
  const TASK5_BRANCH = 'task/5001-real-branch';
  compareOverrideByKey[DEFAULT_BRANCH + '|' + TASK5_BRANCH] = {
    commits: [{ id: 'task5-commit-1' }],
    diffs: [{ new_path: 'src/task5.txt', old_path: 'src/task5.txt', diff: '+one\n+two\n' }],
  };

  const open5 = await reportOpen.handler({ taskIid: TASK5, issue: null, branch: null });
  assertTrue('case8-setup-open-ok', open5.isError === false, JSON.stringify(open5));
  const finalize5 = await reportFinalize.handler({
    taskIid: TASK5,
    mr: null,
    adoptionEntryText: 'no adoption entry: pure tracker decision, no branch was ever created',
    followUpsText: 'no follow-ups',
    fields: { route: ['status::impl'], code: { tests_added: 0 } },
    outcome: { value: 'no-change' },
  });
  assertTrue('case8-setup-finalize-ok', finalize5.isError === false, JSON.stringify(finalize5));
  const finalize5Report = JSON.parse(finalize5.content[0].text).report;
  assertEq('case8-setup-branch-null', finalize5Report.branch, null);
  assertTrue('case8-setup-code-real-zero', JSON.stringify(finalize5Report.code) === JSON.stringify(ZERO_CODE), JSON.stringify(finalize5Report.code));

  const correct5 = await reportCorrectBranch.handler({ taskIid: TASK5, reason: 'a branch was found after all; this Task did ship a real diff', branch: TASK5_BRANCH });
  assertTrue('case8-correct-branch-ok', correct5.isError === false, JSON.stringify(correct5));
  const correct5Body = JSON.parse(correct5.content[0].text);
  assertEq('case8-branch-now-real', correct5Body.report.branch, TASK5_BRANCH);
  assertTrue('case8-code-remined-to-real-nonzero', correct5Body.report.code.commits === 1 && correct5Body.report.code.loc_added === 2, JSON.stringify(correct5Body.report.code));
  const correct5Entry = correct5Body.correction.fields;
  assertEq('case8-correction-branch-from', correct5Entry.branch.from, null);
  assertEq('case8-correction-branch-to', correct5Entry.branch.to, TASK5_BRANCH);
  assertTrue('case8-correction-code-from-real-zero', JSON.stringify(correct5Entry.code.from) === JSON.stringify(ZERO_CODE), JSON.stringify(correct5Entry.code));
  assertTrue('case8-correction-code-to-nonzero', correct5Entry.code.to.commits === 1, JSON.stringify(correct5Entry.code));

  // Sanity: the two rework cases above DID exercise the networky endpoints
  // (otherwise the zero-hit checkpoint above would prove nothing).
  assertTrue('case7-8-did-touch-networky-endpoints', networkyEndpointHits > 0, String(networkyEndpointHits));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log(
    'OK: mcp-gitlab-report-branchless: report_open accepts branch:null and refuses bogus placeholders ' +
      '("null"/"none"/whitespace/empty); report_finalize mines pipelines/code as a real computed zero for a ' +
      'branch-less report and finalizes with outcome:no-change; report_correct_branch repairs an already-wrongly ' +
      'stored branch on a still-draft report (corrections[] entry, superseded value retained, zero network calls), ' +
      'after which the report finalizes cleanly the same way; report_correct_branch\'s own refusals (bogus ' +
      'replacement, missing reason, no report); and (rework r1) report_correct_branch RE-MINES pipelines/code on ' +
      'an already-finalized report both directions -- a real branch with a real diff corrected to null (real zero), ' +
      'and null corrected to a real branch (real non-zero diff) -- with both the stale and fresh mined values ' +
      'recorded in the SAME corrections[] entry as branch itself',
  );
}

main().catch((e) => {
  process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : e) + '\n');
  process.exit(1);
});
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
