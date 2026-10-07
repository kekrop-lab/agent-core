#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/lib/report-schema.cjs's own
# `findReportNote` — the two behavioural changes agent-core Task #514 makes
# to it, both decided by the user on 2026-09-05:
#
#   1. DUPLICATE REFUSAL. More than one `kekrop-task-report/1`-shaped note on
#      the same Task is now an ERROR, thrown outright and naming every
#      matching note id — never a silent "most recent wins" pick (the
#      function's own former behaviour). Safe to land now specifically
#      because agent-core #512 (merged) already removed every existing
#      duplicate group-wide — nothing is currently in that state.
#   2. MISSING-`draft`-KEY NORMALIZATION. A report fence carrying no
#      `"draft"` key at all is normalized to `draft: false` (FINALIZED),
#      never left as `undefined` — `report_open` has always written this key
#      at creation, so its absence can only mean a note written before the
#      field existed, never an in-progress draft.
#
# Self-contained, pure logic: NO real network call, NO real GitLab token, NO
# stub HTTP server — `findReportNote` takes a plain array of
# `{id, body}`-shaped notes (exactly `tools/lib/notes.cjs`'s own `listNotes`
# return shape) and returns/throws synchronously, so this oracle drives it
# directly (the "require the real module, feed it fixtures" idiom). Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/tools/lib/report-schema.cjs, never a vendored
# `.claude/` copy. Deliberately at the repository ROOT, outside every
# vendored layer — nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow. Picked up by the shared mcp-gitlab-test CI
# job via its tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of
# its own.
#
# Scenarios — the four shapes the finder now distinguishes:
#   1. draft: true  — returned unchanged, report.draft stays true.
#   2. draft: false — returned unchanged, report.draft stays false.
#   3. no "draft" key at all — normalized to draft: false (never left
#      undefined), the note itself otherwise byte-for-byte unchanged.
#   4. two report-shaped notes on the same Task (mixed draft states, so the
#      refusal is proven independent of which one carries which value) —
#      findReportNote THROWS an Error naming BOTH note ids, never silently
#      picking one (mutation-proof: this goes red — silently returns one of
#      the two notes instead of throwing — if the duplicate check were
#      deleted).
#   5. (regression) zero report-shaped notes on the Task — still returns
#      `null`, exactly as before this Task's change.
#
# Usage: sh tests/mcp-gitlab-report-note-finder.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-REP-16 (findReportNote: one note, missing draft key, duplicate refusal)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
REPORT_SCHEMA_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/report-schema.cjs"

[ -f "$REPORT_SCHEMA_SRC" ] || { echo "ERROR: report-schema.cjs not found at $REPORT_SCHEMA_SRC" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-note-finder-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const REPORT_SCHEMA_SRC = process.env.REPORT_SCHEMA_SRC;
const { findReportNote } = require(REPORT_SCHEMA_SRC);

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertEq(label, actual, expected) {
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function reportBody(fields) {
  const obj = Object.assign(
    {
      schema: 'kekrop-task-report/1',
      task: 1,
      issue: null,
      branch: 'task/1-x',
      mr: null,
      dispatches: [],
    },
    fields,
  );
  return '**Execution report**\n\n```json\n' + JSON.stringify(obj, null, 2) + '\n```\n';
}

// ---------------------------------------------------------------------
// Case 1: draft: true — returned unchanged.
// ---------------------------------------------------------------------
{
  const notes = [{ id: 100, body: reportBody({ draft: true }) }];
  const found = findReportNote(notes);
  assertTrue('case1: found', found !== null);
  if (found) {
    assertEq('case1: noteId', found.note.id, 100);
    assertEq('case1: draft stays true', found.report.draft, true);
  }
}

// ---------------------------------------------------------------------
// Case 2: draft: false — returned unchanged.
// ---------------------------------------------------------------------
{
  const notes = [{ id: 200, body: reportBody({ draft: false }) }];
  const found = findReportNote(notes);
  assertTrue('case2: found', found !== null);
  if (found) {
    assertEq('case2: noteId', found.note.id, 200);
    assertEq('case2: draft stays false', found.report.draft, false);
  }
}

// ---------------------------------------------------------------------
// Case 3: no "draft" key at all — normalized to draft: false, everything
// else byte-for-byte unchanged (proven by re-serializing every OTHER key).
// ---------------------------------------------------------------------
{
  const legacyFields = { task: 76, issue: 70, branch: null, mr: null, route: ['impl'], code: null };
  const notes = [{ id: 300, body: reportBody(legacyFields) }];
  const found = findReportNote(notes);
  assertTrue('case3: found', found !== null);
  if (found) {
    assertEq('case3: noteId', found.note.id, 300);
    assertTrue(
      'case3: draft key was absent before parsing (sanity on the fixture itself)',
      !Object.prototype.hasOwnProperty.call(JSON.parse(notes[0].body.match(/```json\n([\s\S]*?)\n```/)[1]), 'draft'),
    );
    assertEq('case3: missing draft key normalized to false (FINALIZED)', found.report.draft, false);
    for (const key of Object.keys(legacyFields)) {
      assertEq('case3: key "' + key + '" unchanged', JSON.stringify(found.report[key]), JSON.stringify(legacyFields[key]));
    }
  }
}

// ---------------------------------------------------------------------
// Case 4: two report-shaped notes on the same Task — THROWS, naming both
// note ids, never silently picking one. Mixed draft states (one true, one
// missing) so the refusal is proven independent of which value either
// carries.
// ---------------------------------------------------------------------
{
  const notes = [
    { id: 400, body: reportBody({ draft: true }) },
    { id: 401, body: reportBody({ task: 76, code: null }) }, // missing draft key
  ];
  let threw = null;
  try {
    findReportNote(notes);
  } catch (e) {
    threw = e;
  }
  assertTrue('case4: findReportNote throws on a duplicate', threw instanceof Error, 'no error thrown');
  if (threw) {
    assertTrue('case4: error message names note id 400', threw.message.indexOf('400') !== -1, threw.message);
    assertTrue('case4: error message names note id 401', threw.message.indexOf('401') !== -1, threw.message);
    assertTrue(
      'case4: error message is the report-note-duplicate rule',
      threw.message.indexOf('report-note-duplicate') !== -1,
      threw.message,
    );
  }
}

// Mutation-proof companion to case 4: a single-note Task with the SAME
// shapes present individually must still succeed (proves the refusal fires
// on COUNT, never on either draft shape by itself).
{
  const notesA = [{ id: 400, body: reportBody({ draft: true }) }];
  const notesB = [{ id: 401, body: reportBody({ task: 76, code: null }) }];
  assertTrue('case4b: lone draft:true note does not throw', findReportNote(notesA) !== null);
  assertTrue('case4b: lone missing-draft-key note does not throw', findReportNote(notesB) !== null);
}

// ---------------------------------------------------------------------
// Case 5 (regression): zero report-shaped notes on the Task — still
// returns null.
// ---------------------------------------------------------------------
{
  const notes = [{ id: 500, body: 'just an ordinary comment, no report fence at all' }];
  assertEq('case5: no report-shaped note returns null', findReportNote(notes), null);
  assertEq('case5b: empty notes array returns null', findReportNote([]), null);
}

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
  process.exit(1);
}
console.log(
  'OK: findReportNote distinguishes draft:true, draft:false, a missing draft key (normalized to FINALIZED) and ' +
    'refuses (throws, naming both note ids) a Task carrying more than one report-shaped note',
);
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

REPORT_SCHEMA_SRC="$REPORT_SCHEMA_SRC" node "$RUNNER"
