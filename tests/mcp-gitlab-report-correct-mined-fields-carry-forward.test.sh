#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CORR-3 - a partial code object keeps code.tests_added (CARRY_FORWARD_MERGE_KEYS)
# ---------------------------------------------------------------------------
# Oracle for `mergePreservingOmittedKeys`/`appendCorrectionEntry` in
# tooling/mcp-gitlab/tools/lib/report-schema.cjs (agent-core Task #528).
#
# BACKGROUND. Task #525 fixed a defect where re-mining `code` via
# tooling/remine-report-fields.cjs --remine-code silently dropped an
# already-stored `code.tests_added` (a DELIBERATELY AUTHORED fact —
# mineCode never produces it) — but the fix landed only in that script's own
# caller (`preserveTestsAdded`), never in `appendCorrectionEntry`, the ONE
# place every `report_correct_mined_fields` call actually goes through
# (`applyMinedFieldsCorrection` -> `appendCorrectionEntry`). A DIRECT
# `report_correct_mined_fields` MCP call — the ORDINARY way a role corrects
# a mined field, batch script or not — still did a whole-object replace of
# `code` (`out[key] = changes[key]`) and dropped a stored `tests_added` the
# identical way #525's own first pass did across 505 already-finalized
# reports. Task #528 moves the carry-forward into `appendCorrectionEntry`
# itself, generalized by key-diff (not hardcoded to `tests_added` by name),
# so it holds for EVERY caller.
#
# Self-contained, pure logic: NO real network call, NO real GitLab token, NO
# stub HTTP server — both functions under test are synchronous and take
# plain objects, the same "require the real module, feed it fixtures" idiom
# tests/mcp-gitlab-report-note-finder.test.sh already uses for a sibling
# function in the same file. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/tools/lib/report-schema.cjs, never a vendored
# `.claude/` copy. Deliberately at the repository ROOT, outside every
# vendored layer — nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow. Picked up by the shared mcp-gitlab-test CI
# job via its tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of
# its own.
#
# Scenarios:
#   1. mergePreservingOmittedKeys, pure: a key the old object carries and the
#      new one omits is carried forward — including a meaningful `0`, never
#      dropped by a `!= null`-style check; a key BOTH sides carry keeps the
#      NEW value (an explicit correction always wins); an old object lacking
#      the key entirely never invents one; oldValue/newValue null or
#      non-object short-circuits to the new value untouched (an explicit
#      "clear the whole thing" correction is never merged into).
#   2. GENERALIZED, not hardcoded to `tests_added` by name: an arbitrary key
#      neither `tests_added` nor any of today's other `code` sub-fields is
#      carried forward identically — proving a field added to `code` LATER
#      inherits the same protection automatically.
#   3. THE fixture that fails without the #528 fix (the Task's own
#      instruction): `applyMinedFieldsCorrection` against a report whose
#      stored `code.tests_added` the incoming correction's `code` omits —
#      the stored value must survive, in BOTH the corrected top-level
#      `report.code` and the correction entry's own `fields.code.to`.
#   4. THE "honest opposite case" this fix must NOT reach: correcting
#      `outcome` from `{value:"absorbed", absorbedBy:42}` to
#      `{value:"no-change"}` (which legitimately omits `absorbedBy` on
#      purpose, since that schema forbids it when value is "no-change") must
#      NOT carry the old `absorbedBy` forward — proving the merge stays
#      scoped to `code` (`CARRY_FORWARD_MERGE_KEYS`), never generalized to
#      every `changes[]` key.
#   5. A report that never had `code` at all (null) — a fresh correction is
#      stored exactly as given, never inventing a key that was never there.
#
# Usage: sh tests/mcp-gitlab-report-correct-mined-fields-carry-forward.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-12 — report_correct_mined_fields records every change
# ---------------------------------------------------------------------------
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-correct-mined-fields-carry-forward-test.$$)"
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
const { mergePreservingOmittedKeys, appendCorrectionEntry, applyMinedFieldsCorrection } = require(REPORT_SCHEMA_SRC);

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertEq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) fail(label, 'expected ' + e + ', got ' + a);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

// ===========================================================================
// 1. mergePreservingOmittedKeys — pure
// ===========================================================================

assertEq(
  '1a: old carries tests_added:73, new omits it -> carried forward',
  mergePreservingOmittedKeys(
    { commits: 2, files_changed: 3, loc_added: 100, loc_removed: 10, modules: ['tooling'], tests_added: 73 },
    { commits: 2, files_changed: 3, loc_added: 583, loc_removed: 16, modules: ['tooling'], loc_unmeasured_reason: null },
  ),
  { commits: 2, files_changed: 3, loc_added: 583, loc_removed: 16, modules: ['tooling'], loc_unmeasured_reason: null, tests_added: 73 },
);
assertEq(
  '1b: old carries tests_added:0 (a real, meaningful zero) -> preserved as 0, never dropped by a `!= null`-style check',
  mergePreservingOmittedKeys(
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 0 },
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [] },
  ),
  { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 0 },
);
assertEq(
  '1c: BOTH sides carry the key -> the NEW value wins (an explicit correction is never overridden by the old one)',
  mergePreservingOmittedKeys({ commits: 1, tests_added: 73 }, { commits: 2, tests_added: 5 }),
  { commits: 2, tests_added: 5 },
);
assertEq(
  '1d: old never carried the key at all -> the new object is returned untouched, never inventing the key',
  mergePreservingOmittedKeys(
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [] },
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], loc_unmeasured_reason: null },
  ),
  { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], loc_unmeasured_reason: null },
);
assertEq(
  '1e: old value is null (branch-less Task / code never set) -> new value returned untouched',
  mergePreservingOmittedKeys(null, { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [] }),
  { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [] },
);
assertEq(
  '1f: new value is null (an explicit "clear the whole field" correction) -> returned as null, never merged into',
  mergePreservingOmittedKeys({ commits: 1, tests_added: 73 }, null),
  null,
);
assertEq(
  '1g: old value is not an object (e.g. undefined, a report field that predates code entirely) -> new value untouched',
  mergePreservingOmittedKeys(undefined, { commits: 0 }),
  { commits: 0 },
);

// ===========================================================================
// 2. GENERALIZED — not hardcoded to `tests_added` by name (Task #528's own
//    instruction: a field added to `code` LATER must not reopen this gap).
// ===========================================================================

assertEq(
  '2: an arbitrary key neither tests_added nor any of code\'s other current sub-fields is carried forward identically ' +
    '(proves the carry-forward is a generic key-diff, never a hardcoded field name)',
  mergePreservingOmittedKeys({ commits: 1, some_future_field: 'kept' }, { commits: 2 }),
  { commits: 2, some_future_field: 'kept' },
);

// ===========================================================================
// 3. THE fixture that fails WITHOUT the #528 fix — applyMinedFieldsCorrection
//    against a report whose stored code.tests_added the incoming correction
//    omits. Proven at BOTH observable surfaces: the corrected top-level
//    report.code, and the correction entry's own fields.code.to (what a
//    dashboard/audit trail reads as "what was written").
// ===========================================================================

{
  const storedReport = {
    schema: 'kekrop-task-report/1',
    task: 528,
    code: { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 73 },
    draft: false,
  };
  // The incoming correction's own "code" — exactly the shape a freshly
  // mined `code` object has (mineCode never produces tests_added at all,
  // report-mining.cjs's own header) — omits tests_added entirely.
  const incomingCode = { commits: 1, files_changed: 1, loc_added: 47, loc_removed: 3, modules: [] };
  const { report: corrected, entry } = applyMinedFieldsCorrection(
    storedReport,
    { code: incomingCode },
    'test: re-mined code, tests_added must survive',
  );
  assertEq(
    '3a THE TEST THAT FAILS WITHOUT THE FIX: corrected report.code.tests_added survives a code correction that omits it',
    corrected.code.tests_added,
    73,
  );
  assertEq('3b: every other code field genuinely updates', corrected.code.loc_added, 47);
  assertEq(
    '3c: the correction entry\'s own fields.code.to ALSO carries tests_added — what the audit trail records as "written" must match what was actually written',
    entry.fields.code.to.tests_added,
    73,
  );
  assertEq(
    '3d: the correction entry\'s own fields.code.from is the ORIGINAL stored code, superseded value retained in full',
    entry.fields.code.from,
    storedReport.code,
  );
}

// ===========================================================================
// 4. THE HONEST OPPOSITE CASE this fix must NOT reach: outcome.absorbedBy is
//    FORBIDDEN when value is "no-change" — a correction that flips outcome
//    away from "absorbed" legitimately omits absorbedBy on purpose. Proves
//    the merge stays scoped to "code" (CARRY_FORWARD_MERGE_KEYS), never
//    generalized to every changes[] key.
// ===========================================================================

{
  const storedReport = {
    schema: 'kekrop-task-report/1',
    task: 529,
    code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [] },
    outcome: { value: 'absorbed', absorbedBy: 42 },
    draft: false,
  };
  const { report: corrected } = applyMinedFieldsCorrection(storedReport, undefined, 'test: this Task was investigated, not absorbed after all', {
    value: { value: 'no-change' },
  });
  assertEq(
    '4: outcome correction to {value:"no-change"} must NOT carry the superseded absorbedBy forward — that would ' +
      'silently reintroduce a key this schema forbids for "no-change"',
    corrected.outcome,
    { value: 'no-change' },
  );
}

// ===========================================================================
// 5. A report that never had "code" at all (null) — a fresh correction is
//    stored exactly as given, never inventing a key that was never there.
// ===========================================================================

{
  const storedReport = { schema: 'kekrop-task-report/1', task: 530, code: null, draft: false };
  const freshCode = { commits: 1, files_changed: 1, loc_added: 3, loc_removed: 0, modules: [] };
  const { report: corrected } = applyMinedFieldsCorrection(storedReport, { code: freshCode }, 'test: this Task did grow a branch after all');
  assertEq('5: code null -> a fresh correction is stored exactly as given, no invented tests_added key', corrected.code, freshCode);
}

// ===========================================================================
// Also exercised directly via appendCorrectionEntry (the one place the merge
// actually happens), independent of applyMinedFieldsCorrection's own
// "outcome" wiring — a second angle on case 3, at the lower-level function.
// ===========================================================================

{
  const storedReport = { code: { commits: 1, tests_added: 9 }, draft: false };
  const { report: out } = appendCorrectionEntry(storedReport, { code: { commits: 4 } }, 'test: direct appendCorrectionEntry call');
  assertEq('6: appendCorrectionEntry itself preserves an omitted code sub-key', out.code, { commits: 4, tests_added: 9 });
}

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
  process.exit(1);
}
console.log(
  'OK: mergePreservingOmittedKeys/appendCorrectionEntry carry an omitted code sub-key (any key, not just ' +
    'tests_added) forward on a direct mined-fields correction, while leaving outcome (and every other ' +
    'top-level field) on the plain whole-value replace',
);
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

REPORT_SCHEMA_SRC="$REPORT_SCHEMA_SRC" node "$RUNNER"
