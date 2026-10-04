#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CLOSE-2 - a null route/timing/pipelines/code is refused unless assertedFields supplies a reason
# ---------------------------------------------------------------------------
# Oracle for report-schema.cjs's `validateAssertedFields`/`applyAssertedFields`/
# `validateAssertableFieldsPresent` (agent-core Task #486, "Completeness at
# close" pinned decision 5: "when mining genuinely produces nothing for a
# field the finalized profile requires, report_finalize REFUSES, naming the
# field path ... The one way past that refusal is an explicit caller-supplied
# value for exactly that field"). Exercises the three exported PURE
# functions DIRECTLY — no HTTP stub, no GitLab client, no full
# report_finalize dispatch — the same discipline
# tests/mcp-gitlab-report.test.sh's own "ended < started" case already
# documents for a guard unreachable through the live path any more: proving
# the logic itself needs no fake server at all when the function under test
# takes plain data in and returns plain data out.
#
# Deliberately at the repository ROOT, outside every vendored layer — nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Usage: sh tests/mcp-gitlab-report-asserted-fields.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-9 — a null mined field needs an assertedFields entry
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333).
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LIB="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/report-schema.cjs"

[ -f "$LIB" ] || { echo "ERROR: report-schema.cjs not found at $LIB" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-asserted-fields-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const path = require('path');
const libPath = process.env.LIB_PATH;
const {
  validateAssertedFields,
  applyAssertedFields,
  validateAssertableFieldsPresent,
  ASSERTABLE_FIELDS,
} = require(libPath);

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

const VALID_CODE = { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 };
const ALL_NULL_MINED = { route: null, timing: null, review: null, qa: null, pipelines: null, code: null };
const ALL_MEASURED_MINED = { route: ['impl'], timing: {}, review: null, qa: null, pipelines: [], code: VALID_CODE };

// ===== validateAssertedFields =============================================

// 1. Omitted/null -> no-op, always ok.
assertTrue('omitted-is-ok', validateAssertedFields(undefined, ALL_NULL_MINED).ok === true);
assertTrue('null-is-ok', validateAssertedFields(null, ALL_NULL_MINED).ok === true);

// 2. Unknown top-level key (review/qa/mr are NEVER assertable through this
// path — each has its own dedicated null-is-legitimate rule instead).
const unknownKeyResult = validateAssertedFields({ review: { value: null, reason: 'x' } }, ALL_NULL_MINED);
assertTrue('unknown-key-refused', unknownKeyResult.ok === false && unknownKeyResult.rule === 'asserted-fields-unknown-key', JSON.stringify(unknownKeyResult));

// 3. A non-object entry.
const badEntryResult = validateAssertedFields({ code: 'not-an-object' }, ALL_NULL_MINED);
assertTrue('entry-not-object-refused', badEntryResult.ok === false && badEntryResult.rule === 'asserted-fields-entry-type', JSON.stringify(badEntryResult));

// 4. Missing "value".
const missingValueResult = validateAssertedFields({ code: { reason: 'x' } }, ALL_NULL_MINED);
assertTrue('missing-value-refused', missingValueResult.ok === false && missingValueResult.rule === 'asserted-fields-entry-missing-value', JSON.stringify(missingValueResult));

// 5. Missing/blank "reason".
const missingReasonResult = validateAssertedFields({ code: { value: VALID_CODE, reason: '' } }, ALL_NULL_MINED);
assertTrue('missing-reason-refused', missingReasonResult.ok === false, JSON.stringify(missingReasonResult));

// 6. Mining already produced a real value for the field -> refused, never a
// silent override of a measured value.
const notNeededResult = validateAssertedFields({ code: { value: VALID_CODE, reason: 'x' } }, ALL_MEASURED_MINED);
assertTrue('not-needed-refused', notNeededResult.ok === false && notNeededResult.rule === 'asserted-fields-not-needed', JSON.stringify(notNeededResult));

// 7. Wrong-shaped asserted value (schema-derived check — reuses the SAME
// sub-schema mining's own output is checked against, never a second mirror).
const wrongShapeResult = validateAssertedFields({ code: { value: { commits: 'not-a-number' }, reason: 'x' } }, ALL_NULL_MINED);
assertTrue(
  'wrong-shape-refused',
  wrongShapeResult.ok === false && wrongShapeResult.rule === 'asserted-fields-entry-value-type' && /code\.commits/.test(wrongShapeResult.reason),
  JSON.stringify(wrongShapeResult),
);

// 8. A genuinely valid escalation for a field mining left null -> accepted.
const validResult = validateAssertedFields({ code: { value: VALID_CODE, reason: 'no default branch resolvable' } }, ALL_NULL_MINED);
assertTrue('valid-escalation-ok', validResult.ok === true, JSON.stringify(validResult));

// 9. Every ASSERTABLE_FIELDS name accepted when mining left it null, each
// with a genuinely valid replacement value shape.
const VALID_VALUE_BY_FIELD = {
  route: ['backlog'],
  timing: { created: '2026-01-01T00:00:00Z' },
  pipelines: [],
  code: VALID_CODE,
};
assertEq('assertable-fields-list', JSON.stringify(ASSERTABLE_FIELDS.slice().sort()), JSON.stringify(['code', 'pipelines', 'route', 'timing']));
for (const field of ASSERTABLE_FIELDS) {
  const r = validateAssertedFields({ [field]: { value: VALID_VALUE_BY_FIELD[field], reason: 'test reason' } }, ALL_NULL_MINED);
  assertTrue('assertable-field-' + field + '-accepted', r.ok === true, JSON.stringify(r));
}

// ===== applyAssertedFields =================================================

// 10. Omitted/null -> no-op, returns the SAME fieldsToApply object contents
// untouched and a null record.
const noopApply = applyAssertedFields(ALL_NULL_MINED, undefined);
assertEq('apply-noop-fields-unchanged', JSON.stringify(noopApply.fieldsToApply), JSON.stringify(ALL_NULL_MINED));
assertTrue('apply-noop-record-null', noopApply.assertedFieldsRecord === null, JSON.stringify(noopApply));

// 11. A real escalation merges the value in and records ONLY the reason —
// never the value a second time.
const realApply = applyAssertedFields(ALL_NULL_MINED, { code: { value: VALID_CODE, reason: 'no default branch resolvable' } });
assertEq('apply-merges-value', JSON.stringify(realApply.fieldsToApply.code), JSON.stringify(VALID_CODE));
assertEq('apply-record-reason-only', JSON.stringify(realApply.assertedFieldsRecord), JSON.stringify({ code: { reason: 'no default branch resolvable' } }));
// The ORIGINAL object passed in must never be mutated.
assertTrue('apply-never-mutates-input', ALL_NULL_MINED.code === null, JSON.stringify(ALL_NULL_MINED));

// ===== validateAssertableFieldsPresent ====================================
// Covers the FULL ASSERTABLE_FIELDS set (route/timing/pipelines/code) —
// widened from an earlier, narrower "code alone" version by an
// Architect-and-user audit: pinned decision 5's own wording is unconditional
// over every field the finalized profile requires, and "a test fixture would
// need updating" is a cost to pay, never a reason to narrow a product rule.

// 12. ALL FOUR still null -> refused, naming the FIRST one in
// ASSERTABLE_FIELDS's own iteration order ("route").
const stillNullResult = validateAssertableFieldsPresent(ALL_NULL_MINED);
assertTrue(
  'still-null-refused',
  stillNullResult.ok === false && stillNullResult.rule === 'finalized-field-missing' && /"route"/.test(stillNullResult.reason),
  JSON.stringify(stillNullResult),
);

// 13. Fixing only ONE of the four (via applyAssertedFields above, "code")
// is NOT enough — the other three are still null, so the check still
// refuses, still naming "route" (the first one still null).
const afterPartialMergeResult = validateAssertableFieldsPresent(realApply.fieldsToApply);
assertTrue(
  'after-partial-merge-still-refused',
  afterPartialMergeResult.ok === false && /"route"/.test(afterPartialMergeResult.reason),
  JSON.stringify(afterPartialMergeResult),
);

// 14. Once EVERY ASSERTABLE_FIELDS name has a real value (mined or
// escalated), the check passes — no field is exempt.
const { fieldsToApply: fullyMerged } = applyAssertedFields(realApply.fieldsToApply, {
  route: { value: VALID_VALUE_BY_FIELD.route, reason: 'test reason' },
  timing: { value: VALID_VALUE_BY_FIELD.timing, reason: 'test reason' },
  pipelines: { value: VALID_VALUE_BY_FIELD.pipelines, reason: 'test reason' },
});
const afterFullMergeResult = validateAssertableFieldsPresent(fullyMerged);
assertTrue('after-full-merge-ok', afterFullMergeResult.ok === true, JSON.stringify(afterFullMergeResult));

// 15. A report where mining measured EVERY field for real (no escalation
// needed at all) also passes, unconditionally.
const measuredResult = validateAssertableFieldsPresent(ALL_MEASURED_MINED);
assertTrue('measured-mined-ok', measuredResult.ok === true, JSON.stringify(measuredResult));

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
  process.exitCode = 1;
} else {
  process.stdout.write(
    'OK: all mcp-gitlab-report-asserted-fields.test.sh cases passed (validateAssertedFields refuses an ' +
      'unknown key, a non-object entry, a missing value/reason, an escalation for a field mining already ' +
      'measured, and a wrong-shaped asserted value; accepts a genuine escalation for every ASSERTABLE_FIELDS ' +
      'name; applyAssertedFields merges the value in and records only the reason, without mutating its input; ' +
      'and validateAssertableFieldsPresent refuses ANY of route/timing/pipelines/code left null, whether all ' +
      'four are unmeasured or only some are, and passes only once every one carries a real value)\n',
  );
}
NODE_EOF

LIB_PATH="$LIB" node "$RUNNER"
