#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-MINE-3 - only the declared authored sub-fields are taken from the caller (case 2)
#   REP-MINE-9 - code.tests_added is required at finalize and survives as the authored sub-field
# ---------------------------------------------------------------------------
# Oracle for agent-core Issue #606 / Task #607: report-schema.cjs's declared
# `AUTHORED_SUBFIELDS` list (the caller-authored sub-fields report_finalize
# merges onto a freshly-mined section — review.cap/qa.cap, joined by
# code.tests_added) plus report_finalize's own new REQUIRED check on
# code.tests_added, replacing the withdrawn bespoke `withCap()` helper.
#
# BACKGROUND. `code.tests_added` was designed as a caller-authored fact (no
# portable, mechanical "test method" definition exists across every stack
# this schema serves — report-mining.cjs's own header), but report_finalize
# used to rebuild the whole `code` object from mining and discard whatever
# the caller supplied for it, tests_added included — the one field the
# caller was meant to author was the one field the caller could not write.
# Task #607 replaces the ad hoc `review.cap`/`qa.cap` special case with one
# declared, exported list (`AUTHORED_SUBFIELDS`) `code.tests_added` joins,
# and makes `code.tests_added` REQUIRED at `report_finalize` whenever its own
# `code` section is non-null — "nobody counted" is no longer a representable
# state.
#
# Two halves, deliberately kept apart:
#   PART A (pure logic, no server) — `mergeAuthoredSubfields`/
#   `applyAuthoredSubfields`/`validateTestsAddedRequired`, called directly
#   with plain fixtures, the same "require the real module, feed it
#   fixtures" idiom tests/mcp-gitlab-report-correct-mined-fields-carry-
#   forward.test.sh already uses for a sibling function in the same file.
#   PART B (end to end, one stub HTTP server, branch:null tasks so mining
#   never needs more than resource_label_events + the bare issue resource —
#   the same minimal branch-less stub tests/mcp-gitlab-report-branchless.
#   test.sh already established) — proves the wiring inside
#   report-finalize.cjs itself, not merely the schema-level helper.
#
# Cases (the four this Task's own scope names):
#   1. (Part B) an authored `fields.code.tests_added` SURVIVES report_finalize
#      and lands on the persisted, gettable report.
#   2. (Part A) every OTHER caller-supplied `code` sub-key is still discarded
#      in the same call — mining's own value wins for everything except the
#      one declared sub-field.
#   3. (Part B) an ABSENT `code.tests_added` is refused BY NAME
#      (code-tests-added-required), and the refused call mutates nothing —
#      the report stays exactly as it was (still draft:true).
#   4. (Part A) `review.cap`/`qa.cap` still merge exactly as before (the
#      regression leg for this refactor), and a `null` mined section (a role
#      never dispatched) stays `null` even when the caller still supplies a
#      sub-field for it.
#
# Self-contained: NO real network call and NO real GitLab token for Part B —
# a stub HTTP server (Node's stdlib http, loopback, ephemeral port). Part A
# needs no server at all. Deliberately at the repository ROOT, outside every
# vendored layer (core/, tooling/, stack/*): nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Picked up
# by the shared tests-core CI job via its tests/mcp-gitlab-*.test.sh
# glob — this file adds no CI job of its own and edits neither
# .gitlab-ci.yml nor .claude/project_params.md.
#
# Usage: sh tests/mcp-gitlab-report-authored-fields.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
REPORT_SCHEMA_SRC="$TOOLS_DIR/lib/report-schema.cjs"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -f "$REPORT_SCHEMA_SRC" ] || { echo "ERROR: report-schema.cjs not found at $REPORT_SCHEMA_SRC" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-authored-fields-test.$$)"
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

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;
const reportSchemaSrc = process.env.REPORT_SCHEMA_SRC;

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

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

// ===========================================================================
// PART A — pure logic, no server: AUTHORED_SUBFIELDS / mergeAuthoredSubfields
// / applyAuthoredSubfields / validateTestsAddedRequired, called directly.
// ===========================================================================

const {
  AUTHORED_SUBFIELDS,
  mergeAuthoredSubfields,
  applyAuthoredSubfields,
  validateTestsAddedRequired,
} = require(reportSchemaSrc);

// Sanity: the declaration itself names exactly the three sub-fields this
// Task's own scope lists — a fourth field added later is a line here, never
// a new branch in handler code (this assertion is the one that would catch
// an accidental narrowing back to the old two-field special case).
assertEq('A0-authored-subfields-declaration', AUTHORED_SUBFIELDS, { review: ['cap'], qa: ['cap'], code: ['tests_added'] });

// ---- Case 2: every OTHER caller-supplied code sub-key is still discarded,
// only tests_added survives -- via applyAuthoredSubfields, the whole-
// fieldsToApply replacement for report-finalize.cjs's old per-field
// withCap() calls.
{
  const mined = {
    route: ['backlog'],
    timing: { created: '2026-01-01T00:00:00.000Z' },
    review: null,
    qa: null,
    pipelines: [],
    code: { commits: 4, files_changed: 2, loc_added: 40, loc_removed: 3, modules: ['tooling'], loc_unmeasured_reason: null },
  };
  // WRONG on purpose, in every code sub-key except tests_added -- proves a
  // naive pass-through would fail every assertion below.
  const callerFields = {
    code: {
      commits: 999999,
      files_changed: 999999,
      loc_added: 999999,
      loc_removed: 999999,
      modules: ['bogus-module'],
      loc_unmeasured_reason: 'bogus, must never survive',
      tests_added: 12,
    },
  };
  const applied = applyAuthoredSubfields(mined, callerFields);
  assertEq(
    '2a-code-tests-added-survives-caller-value',
    applied.code.tests_added,
    12,
  );
  assertEq(
    '2b-every-other-code-subkey-is-the-mined-value-not-the-callers',
    { commits: applied.code.commits, files_changed: applied.code.files_changed, loc_added: applied.code.loc_added, loc_removed: applied.code.loc_removed, modules: applied.code.modules, loc_unmeasured_reason: applied.code.loc_unmeasured_reason },
    { commits: 4, files_changed: 2, loc_added: 40, loc_removed: 3, modules: ['tooling'], loc_unmeasured_reason: null },
  );
  // route/timing/pipelines -- no entry in AUTHORED_SUBFIELDS -- pass through
  // the mined value completely unchanged, exactly as before this Task.
  assertEq('2c-route-untouched', applied.route, mined.route);
  assertEq('2d-timing-untouched', applied.timing, mined.timing);
  assertEq('2e-pipelines-untouched', applied.pipelines, mined.pipelines);
}

// ---- Case 4: review.cap/qa.cap still merge exactly as before (the
// regression leg for this refactor), and a null mined section stays null
// even when the caller still supplies a sub-field for it.
{
  const minedReview = { rounds: [{ round: 1, threads: 2, by_severity: { blocker: 0, critical: 0, major: 1, minor: 1 } }] };
  const merged = mergeAuthoredSubfields('review', minedReview, { cap: 3 });
  assertEq('4a-review-cap-merges-onto-mined-rounds', merged, { rounds: minedReview.rounds, cap: 3 });

  const minedQa = { rounds: [{ round: 1, by_severity: { blocker: 0, critical: 0, major: 0, minor: 0 } }] };
  const mergedQa = mergeAuthoredSubfields('qa', minedQa, { cap: 5 });
  assertEq('4b-qa-cap-merges-onto-mined-rounds', mergedQa, { rounds: minedQa.rounds, cap: 5 });

  // A role never dispatched -- mined section is null -- stays null no
  // matter what the caller supplies for it (the same "null stays null" rule
  // the old withCap() enforced).
  const mergedNull = mergeAuthoredSubfields('review', null, { cap: 3 });
  assertEq('4c-null-mined-section-stays-null-even-with-a-caller-cap', mergedNull, null);
  const mergedNullQa = mergeAuthoredSubfields('qa', undefined, { cap: 3 });
  assertEq('4d-undefined-mined-section-stays-undefined-even-with-a-caller-cap', mergedNullQa, undefined);

  // A field with no AUTHORED_SUBFIELDS entry at all (route) is a no-op --
  // the mined value passes through even if a caller-shaped object is given.
  const mergedRoute = mergeAuthoredSubfields('route', ['backlog', 'impl'], { cap: 3 });
  assertEq('4e-route-has-no-authored-subfield-so-caller-value-never-applies', mergedRoute, ['backlog', 'impl']);
}

// ---- validateTestsAddedRequired: the report_finalize-side refusal, tested
// directly as a pure function (Part B below proves it end to end through
// the real tool). A1 exercises the function's own DEFENSIVE null-code skip
// branch directly -- not a path report_finalize's own call order can reach
// (validateAssertableFieldsPresent already refuses a still-null code before
// this function ever runs there), kept correct for a caller invoking this
// function from a different order, or directly, the way this test does.
{
  const okNullCode = validateTestsAddedRequired({ code: null });
  assertTrue('A1-null-code-skips-the-check', okNullCode.ok === true, JSON.stringify(okNullCode));

  const okRealNumber = validateTestsAddedRequired({ code: { commits: 0, tests_added: 0 } });
  assertTrue('A2-tests-added-zero-is-a-real-number-and-passes', okRealNumber.ok === true, JSON.stringify(okRealNumber));

  const refused = validateTestsAddedRequired({ code: { commits: 0 } });
  assertTrue(
    'A3-missing-tests-added-refused-by-name',
    refused.ok === false && refused.rule === 'code-tests-added-required',
    JSON.stringify(refused),
  );
  assertTrue(
    'A4-refusal-names-what-to-do',
    /count the test methods/.test(refused.reason) && /pass 0/.test(refused.reason),
    JSON.stringify(refused),
  );
}

// ===========================================================================
// PART B — end to end, one stub HTTP server, branch:null tasks (mining never
// needs more than resource_label_events + the bare issue resource — the
// same minimal branch-less stub tests/mcp-gitlab-report-branchless.test.sh
// already established).
// ===========================================================================

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-authored-fields-1234567890\n', 'utf8');

const PROJECT_ID = 1;

const reportOpen = loadTool('report-open.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
const reportGet = loadTool('report-get.cjs');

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

    const labelEventsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (labelEventsMatch && req.method === 'GET') {
      send(200, DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    const issueMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)$'));
    if (issueMatch && req.method === 'GET') {
      send(200, { state: 'opened', closed_at: null });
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
        const note = { id: nextId++, body: parsedBody.body, author: { username: 'teststub-architect' }, created_at: new Date().toISOString() };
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

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // Task #540: point report_finalize's own token-split resolution at a
  // directory that never exists, so it never scans this machine's real
  // "~/.claude/projects" transcript history (dispatches[] is empty here
  // regardless, but every sibling fixture in this file family sets this).
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  // ===== Case 1: an authored fields.code.tests_added SURVIVES finalize ====
  const TASK1 = 9001;
  const open1 = await reportOpen.handler({ taskIid: TASK1, issue: null, branch: null });
  assertTrue('case1-open-ok', open1.isError === false, JSON.stringify(open1));

  const finalize1 = await reportFinalize.handler({
    taskIid: TASK1,
    mr: null,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['status::impl'], code: { tests_added: 7 } },
  });
  assertTrue('case1-finalize-ok', finalize1.isError === false, JSON.stringify(finalize1));
  const finalize1Report = JSON.parse(finalize1.content[0].text).report;
  assertEq('case1-tests-added-survives-on-the-tool-result', finalize1Report.code.tests_added, 7);
  // Every OTHER code sub-key is the real, computed (branch-less) zero --
  // never invented, never left over from the caller's own object shape.
  assertEq(
    'case1-every-other-code-subkey-is-a-real-mined-zero',
    { commits: finalize1Report.code.commits, files_changed: finalize1Report.code.files_changed, loc_added: finalize1Report.code.loc_added, loc_removed: finalize1Report.code.loc_removed, modules: finalize1Report.code.modules },
    { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [] },
  );

  // Round-trip through report_get too -- the persisted NOTE, not merely the
  // tool's own in-memory result.
  const get1 = await reportGet.handler({ taskIid: TASK1 });
  assertTrue('case1-get-ok', get1.isError === false, JSON.stringify(get1));
  const get1Report = JSON.parse(get1.content[0].text).report;
  assertEq('case1-tests-added-round-trips-through-report-get', get1Report.code.tests_added, 7);

  // ===== Case 3: an ABSENT code.tests_added is refused BY NAME, and the
  // refused call mutates nothing (the report stays exactly as it was --
  // still draft:true).
  const TASK2 = 9002;
  const open2 = await reportOpen.handler({ taskIid: TASK2, issue: null, branch: null });
  assertTrue('case3-open-ok', open2.isError === false, JSON.stringify(open2));

  const finalize2 = await reportFinalize.handler({
    taskIid: TASK2,
    mr: null,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    // "code" entirely omitted from fields -- the ordinary way a stale
    // caller (one that has not yet adopted this Task's own requirement)
    // would still call this tool.
    fields: { route: ['status::impl'] },
  });
  assertTrue(
    'case3-finalize-refused-by-name',
    finalize2.isError === true && /code-tests-added-required/.test(finalize2.content[0].text),
    JSON.stringify(finalize2),
  );
  assertTrue(
    'case3-refusal-names-what-to-do',
    /count the test methods/.test(finalize2.content[0].text) && /pass 0/.test(finalize2.content[0].text),
    JSON.stringify(finalize2),
  );
  const get2 = await reportGet.handler({ taskIid: TASK2 });
  const get2Report = JSON.parse(get2.content[0].text).report;
  assertTrue('case3-refused-call-left-report-still-draft', get2Report.draft === true, JSON.stringify(get2Report));

  // The identical refusal fires when "code" is present but "tests_added"
  // specifically is the one sub-key missing from it -- proving the check is
  // scoped to the sub-field, not merely "is code present at all".
  const TASK3 = 9003;
  await reportOpen.handler({ taskIid: TASK3, issue: null, branch: null });
  const finalize3 = await reportFinalize.handler({
    taskIid: TASK3,
    mr: null,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['status::impl'], code: { loc_unmeasured_reason: null } },
  });
  assertTrue(
    'case3b-code-present-but-tests-added-missing-still-refused',
    finalize3.isError === true && /code-tests-added-required/.test(finalize3.content[0].text),
    JSON.stringify(finalize3),
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log(
    'OK: report-schema.cjs\'s AUTHORED_SUBFIELDS declaration (review.cap/qa.cap/code.tests_added) and its ' +
      'generic mergeAuthoredSubfields/applyAuthoredSubfields replace the withdrawn per-field withCap() special ' +
      'case -- an authored code.tests_added survives report_finalize end to end and round-trips through ' +
      'report_get, every OTHER caller-supplied code sub-key is still discarded, review.cap/qa.cap merge exactly ' +
      'as before (with a null mined section staying null regardless of a caller-supplied sub-field), and an ' +
      'absent code.tests_added is refused by name (code-tests-added-required) with no mutation to the report',
  );
}

main().catch((e) => {
  process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
  process.exit(1);
});
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" REPORT_SCHEMA_SRC="$REPORT_SCHEMA_SRC" node "$RUNNER"
