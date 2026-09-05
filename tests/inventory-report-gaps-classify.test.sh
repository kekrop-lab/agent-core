#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/inventory-report-gaps.cjs's own pure,
# network-free classification helpers (#481). Same shape and spirit as
# tests/check-status-transitions.test.sh: deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) — consumers
# vendor the tool, never this repository's test of it; nothing here is added
# to .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/inventory-report-gaps.cjs, not a
# vendored one. Self-contained: no token, no network, no GitLab API call.
#
# ROUND 2 REWRITE (Task #481, the user's own decision, 2026-09-04): the
# tool's own private notion of "a complete report" (isCompleteSplit,
# no-timing/timing-no-closed, a report-schema-normalize.cjs --check
# subprocess for "schema-drift") is GONE — replaced by direct calls into
# the SAME loader+validator pair (tooling/mcp-gitlab/tools/lib/
# report-schema-store.cjs + tooling/mcp-gitlab/schema-validate.cjs) the MCP
# server's own write path now consults (agent-core Task #486). This file's
# own coverage moved with it: classifyReportAgainstSchema()/
# normalizeSchemaPath()/ruleSummary()/schemaGapClassKey() exercise that new
# path directly, against the REAL shipped schema files (still no network —
# schema-validate.cjs resolves nothing over HTTP, it is a local JSON-Schema-
# dialect engine reading two files already checked into this repository).
# detectImplausibility() covers the one measured schema-valid-but-implausible
# pattern (Task #487's own post-merge branch-deletion 404 shape).
# classifyTaskNotes() coverage (report DISCOVERY, never a completeness
# judgment) is unchanged from round 1.
#
# ROUND 3 (MR !526, two live-data-reproduced Reviewer Blockers):
# detectImplausibility() gained a required `outcome == null` condition — an
# `mr` present + `code.commits === 0` report carrying an `outcome` is a
# legitimate decision-without-diff Task (#339/#391/#432 were 3/3 false
# positives without this), covered below by a dedicated case.
# classifyAgainstCloseGate()/closeGateClassKey()/closeGatePathForRule() cover
# the SECOND, close-time completeness bar (item-close.cjs's own gate,
# tools/lib/report-schema.cjs's validateFinalizedCompleteness, imported and
# called unchanged — never re-implemented) against REAL Task shapes
# reproduced live on this project (agent-core Tasks #4/#7/#17: schema-valid,
# all-null token split, no tokensUnavailable).
#
# Usage: sh tests/inventory-report-gaps-classify.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/inventory-report-gaps.cjs"

[ -f "$MODULE" ] || { echo "ERROR: module not found at $MODULE" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/inventory-report-gaps-classify-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# node_call <js-expression-file-basename-in-$WORK_DIR>
# The caller has already written a small .cjs snippet to $WORK_DIR/<name>.cjs
# that requires $MODULE (via process.env.MODULE) and prints exactly one
# JSON-encoded result line to stdout.
node_call() {
  MODULE="$MODULE" node "$WORK_DIR/$1.cjs"
}

# =====================================================================
# classifyTaskNotes() — report DISCOVERY, unchanged from round 1.
# =====================================================================

cat > "$WORK_DIR/classify-found.cjs" <<'EOF'
const m = require(process.env.MODULE);
const body = '```json\n{"schema":"kekrop-task-report/1","draft":false,"task":1,"timing":null,"dispatches":[]}\n```';
const r = m.classifyTaskNotes([{ id: 1, body }]);
console.log(JSON.stringify({ status: r.status, task: r.obj ? r.obj.task : null }));
EOF
RESULT="$(node_call classify-found)"
assert_eq "classifyTaskNotes: single finalized report -> found" '{"status":"found","task":1}' "$RESULT"

cat > "$WORK_DIR/classify-none.cjs" <<'EOF'
const m = require(process.env.MODULE);
const r = m.classifyTaskNotes([{ id: 1, body: 'just an ordinary comment, no report markers at all' }]);
console.log(JSON.stringify({ status: r.status }));
EOF
RESULT="$(node_call classify-none)"
assert_eq "classifyTaskNotes: no candidate note -> none" '{"status":"none"}' "$RESULT"

cat > "$WORK_DIR/classify-legacy.cjs" <<'EOF'
const m = require(process.env.MODULE);
const body = 'This note claims "schema": "kekrop-task-report/1" and "draft": false in prose, with no fenced block anywhere in it at all.';
const r = m.classifyTaskNotes([{ id: 1, body }]);
console.log(JSON.stringify({ status: r.status }));
EOF
RESULT="$(node_call classify-legacy)"
assert_eq "classifyTaskNotes: markers present, no fence at all -> legacy" '{"status":"legacy"}' "$RESULT"

cat > "$WORK_DIR/classify-ambiguous.cjs" <<'EOF'
const m = require(process.env.MODULE);
const body = '```json\n{"schema":"kekrop-task-report/1","draft":false,"task":1}\n```';
const r = m.classifyTaskNotes([
  { id: 1, body },
  { id: 2, body },
]);
console.log(JSON.stringify({ status: r.status }));
EOF
RESULT="$(node_call classify-ambiguous)"
assert_eq "classifyTaskNotes: two parseable candidates -> error (ambiguous)" '{"status":"error"}' "$RESULT"

cat > "$WORK_DIR/classify-unparseable.cjs" <<'EOF'
const m = require(process.env.MODULE);
const body = '```json\n{"schema":"kekrop-task-report/1","draft":false, this is not valid json\n```';
const r = m.classifyTaskNotes([{ id: 1, body }]);
console.log(JSON.stringify({ status: r.status }));
EOF
RESULT="$(node_call classify-unparseable)"
assert_eq "classifyTaskNotes: fenced-but-unparseable, schema marker present -> error, never none" '{"status":"error"}' "$RESULT"

# =====================================================================
# normalizeSchemaPath() / ruleSummary() / schemaGapClassKey()
# =====================================================================

cat > "$WORK_DIR/normalize-path-index.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.normalizeSchemaPath('dispatches[3].role'));
EOF
RESULT="$(node_call normalize-path-index)"
assert_eq "normalizeSchemaPath: an array index collapses to []" 'dispatches[].role' "$RESULT"

cat > "$WORK_DIR/normalize-path-plain.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.normalizeSchemaPath('timing'));
EOF
RESULT="$(node_call normalize-path-plain)"
assert_eq "normalizeSchemaPath: a plain field path is unchanged" 'timing' "$RESULT"

cat > "$WORK_DIR/rule-summary-strip.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.ruleSummary('must be of type integer — got string "5"'));
EOF
RESULT="$(node_call rule-summary-strip)"
assert_eq 'ruleSummary: strips the dynamic "— got <value>" tail' 'must be of type integer' "$RESULT"

cat > "$WORK_DIR/rule-summary-no-tail.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.ruleSummary('is required but missing'));
EOF
RESULT="$(node_call rule-summary-no-tail)"
assert_eq 'ruleSummary: a message with no "— got" tail is unchanged' 'is required but missing' "$RESULT"

cat > "$WORK_DIR/class-key-root.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.schemaGapClassKey('', 'must be of type object — got string "x"'));
EOF
RESULT="$(node_call class-key-root)"
assert_eq "schemaGapClassKey: empty path renders as (root)" '(root): must be of type object' "$RESULT"

cat > "$WORK_DIR/class-key-indexed.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.schemaGapClassKey('dispatches[0].role', 'is required but missing'));
EOF
RESULT="$(node_call class-key-indexed)"
assert_eq "schemaGapClassKey: normalizes the index and keeps the static rule" 'dispatches[].role: is required but missing' "$RESULT"

# =====================================================================
# classifyReportAgainstSchema() — against the REAL shipped schema files
# (still no network: schema-validate.cjs is a local dialect engine over two
# JSON files already in this checkout).
# =====================================================================

cat > "$WORK_DIR/schema-valid.cjs" <<'EOF'
const m = require(process.env.MODULE);
const report = {
  schema: 'kekrop-task-report/1',
  task: 481,
  issue: 480,
  branch: 'task/481-report-gap-inventory',
  mr: 526,
  route: ['status::impl'],
  timing: null,
  dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'claude-sonnet-5' }, started: '2026-09-03T00:00:00Z' }],
  review: null,
  qa: null,
  pipelines: null,
  code: { commits: 1, files_changed: 1, loc_added: 10, loc_removed: 2, tests_added: 0 },
  draft: false,
};
console.log(JSON.stringify(m.classifyReportAgainstSchema(report)));
EOF
RESULT="$(node_call schema-valid)"
assert_eq "classifyReportAgainstSchema: a fully-shaped finalized report -> ok" '{"ok":true}' "$RESULT"

cat > "$WORK_DIR/schema-missing-required.cjs" <<'EOF'
const m = require(process.env.MODULE);
const report = {
  schema: 'kekrop-task-report/1',
  task: 481,
  issue: 480,
  branch: 'task/481-report-gap-inventory',
  mr: 526,
  route: ['status::impl'],
  // "timing" deliberately absent entirely — the finalized profile's own
  // "required" list names it, even though the base schema allows null.
  dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'claude-sonnet-5' }, started: '2026-09-03T00:00:00Z' }],
  review: null,
  qa: null,
  pipelines: null,
  code: { commits: 1, files_changed: 1, loc_added: 10, loc_removed: 2, tests_added: 0 },
  draft: false,
};
const r = m.classifyReportAgainstSchema(report);
console.log(JSON.stringify({ ok: r.ok, classKey: r.classKey, path: r.path }));
EOF
RESULT="$(node_call schema-missing-required)"
assert_eq 'classifyReportAgainstSchema: "timing" key absent -> a real schema refusal, never silently valid' '{"ok":false,"classKey":"timing: is required but missing","path":"timing"}' "$RESULT"

cat > "$WORK_DIR/schema-nullable-not-a-gap.cjs" <<'EOF'
const m = require(process.env.MODULE);
// "timing": null (key present, value null) is EXPLICITLY schema-valid — the
// base schema's own "timing" type is ["object","null"]. Round 1's own
// no-timing class used to flag this; round 2 must not.
const report = {
  schema: 'kekrop-task-report/1',
  task: 481,
  issue: 480,
  branch: 'task/481-report-gap-inventory',
  mr: null,
  route: null,
  timing: null,
  dispatches: [],
  review: null,
  qa: null,
  pipelines: null,
  code: null,
  draft: false,
};
console.log(JSON.stringify(m.classifyReportAgainstSchema(report)));
EOF
RESULT="$(node_call schema-nullable-not-a-gap)"
assert_eq "classifyReportAgainstSchema: an explicit null on a nullable field is schema-valid, never a gap" '{"ok":true}' "$RESULT"

# =====================================================================
# detectImplausibility() — the one measured schema-valid-but-implausible
# pattern (Task #487: mr present, code.commits reads 0).
# =====================================================================

cat > "$WORK_DIR/implausible-hit.cjs" <<'EOF'
const m = require(process.env.MODULE);
const r = m.detectImplausibility({ mr: 526, code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, tests_added: 0 } });
console.log(JSON.stringify({ flagged: r !== null, classKey: r ? r.classKey : null }));
EOF
RESULT="$(node_call implausible-hit)"
assert_eq "detectImplausibility: mr present + code.commits=0 + no outcome -> flagged" '{"flagged":true,"classKey":"code.commits: 0 while mr is present and outcome is absent (post-merge branch-deletion 404 pattern, #487)"}' "$RESULT"

cat > "$WORK_DIR/implausible-no-mr.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(JSON.stringify(m.detectImplausibility({ mr: null, code: { commits: 0 } })));
EOF
RESULT="$(node_call implausible-no-mr)"
assert_eq "detectImplausibility: no mr at all -> never flagged" 'null' "$RESULT"

cat > "$WORK_DIR/implausible-real-commits.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(JSON.stringify(m.detectImplausibility({ mr: 526, code: { commits: 3 } })));
EOF
RESULT="$(node_call implausible-real-commits)"
assert_eq "detectImplausibility: mr present but commits > 0 -> never flagged" 'null' "$RESULT"

cat > "$WORK_DIR/implausible-outcome-present.cjs" <<'EOF'
const m = require(process.env.MODULE);
// The round-3 fix: mr present + code.commits=0 + outcome present is a
// LEGITIMATE decision-without-diff Task (report_finalize only ever writes
// outcome when code.commits === 0) -- reproduced live as Tasks #339/#391/#432,
// 3/3 false positives before this exclusion existed.
const r1 = m.detectImplausibility({ mr: 375, outcome: { value: 'no-change' }, code: { commits: 0 } });
const r2 = m.detectImplausibility({ mr: 431, outcome: { value: 'absorbed', absorbedBy: 392 }, code: { commits: 0 } });
console.log(JSON.stringify({ noChange: r1, absorbed: r2 }));
EOF
RESULT="$(node_call implausible-outcome-present)"
assert_eq "detectImplausibility: mr present + commits=0 + outcome present -> never flagged (round 3)" '{"noChange":null,"absorbed":null}' "$RESULT"

# =====================================================================
# closeGatePathForRule() / closeGateClassKey() / classifyAgainstCloseGate() —
# the SECOND, close-time completeness bar (round 3). Runs the REAL
# validateFinalizedCompleteness (tools/lib/report-schema.cjs, the exact
# function item-close.cjs's own Task-close arm calls), never a
# re-implementation -- still no network, it is a pure cross-field check.
# =====================================================================

cat > "$WORK_DIR/close-gate-path-lookup.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(JSON.stringify({
  mr: m.closeGatePathForRule('finalized-mr-null', {}),
  review: m.closeGatePathForRule('finalized-review-null', {}),
  qa: m.closeGatePathForRule('finalized-qa-null', {}),
  fieldMissing: m.closeGatePathForRule('finalized-field-missing', { key: 'route' }),
  tokens: m.closeGatePathForRule('token-split-unmeasured', {}),
  unknown: m.closeGatePathForRule('some-future-rule', {}),
}));
EOF
RESULT="$(node_call close-gate-path-lookup)"
assert_eq "closeGatePathForRule: maps each known rule to its own path surrogate" '{"mr":"mr","review":"review","qa":"qa","fieldMissing":"route","tokens":"dispatches[].tokens","unknown":"(root)"}' "$RESULT"

cat > "$WORK_DIR/close-gate-clean.cjs" <<'EOF'
const m = require(process.env.MODULE);
const report = {
  schema: 'kekrop-task-report/1',
  task: 481,
  issue: 480,
  branch: 'task/481-report-gap-inventory',
  mr: 526,
  route: ['status::impl'],
  timing: { created: '2026-09-03T00:00:00Z' },
  dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'claude-sonnet-5' }, started: '2026-09-03T00:00:00Z', input: 100, output: 50, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 150 }],
  review: null,
  qa: null,
  pipelines: [],
  code: { commits: 1, files_changed: 1, loc_added: 10, loc_removed: 2, tests_added: 0 },
  draft: false,
};
console.log(JSON.stringify(m.classifyAgainstCloseGate(report)));
EOF
RESULT="$(node_call close-gate-clean)"
assert_eq "classifyAgainstCloseGate: a genuinely complete report -> ok, passes both bars" '{"ok":true}' "$RESULT"

cat > "$WORK_DIR/close-gate-token-split.cjs" <<'EOF'
const m = require(process.env.MODULE);
// Reproduces the LIVE shape of agent-core Tasks #4/#7/#17: schema-valid
// (every dispatches[] token field is null, which the SHAPE bar explicitly
// allows) yet every entry's split is all-null and no tokensUnavailable is
// recorded -- the exact case item-close.cjs's own gate refuses today.
const report = {
  schema: 'kekrop-task-report/1',
  task: 4,
  issue: null,
  branch: 'task/4-example',
  mr: 9,
  route: ['status::impl'],
  timing: { created: '2026-08-01T00:00:00Z' },
  dispatches: [
    { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'x' }, started: '2026-08-01T00:00:00Z' },
    { seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'x' }, started: '2026-08-01T01:00:00Z' },
  ],
  review: { cap: 3, rounds: [] },
  qa: null,
  pipelines: [],
  code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, tests_added: 0 },
  draft: false,
};
const r = m.classifyAgainstCloseGate(report);
console.log(JSON.stringify({ ok: r.ok, classKey: r.classKey, rule: r.rule }));
EOF
RESULT="$(node_call close-gate-token-split)"
assert_eq 'classifyAgainstCloseGate: all-null token split, no tokensUnavailable -> refused (reproduces #4/#7/#17)' '{"ok":false,"classKey":"dispatches[].tokens: token-split-unmeasured","rule":"token-split-unmeasured"}' "$RESULT"

cat > "$WORK_DIR/close-gate-mr-null-no-outcome.cjs" <<'EOF'
const m = require(process.env.MODULE);
const report = {
  schema: 'kekrop-task-report/1', task: 1, issue: null, branch: 'task/1-x', mr: null,
  route: ['status::impl'], timing: { created: '2026-08-01T00:00:00Z' }, dispatches: [],
  review: null, qa: null, pipelines: [], code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, tests_added: 0 },
  draft: false,
};
const r = m.classifyAgainstCloseGate(report);
console.log(JSON.stringify({ ok: r.ok, classKey: r.classKey }));
EOF
RESULT="$(node_call close-gate-mr-null-no-outcome)"
assert_eq 'classifyAgainstCloseGate: mr null with no outcome -> refused, path "mr"' '{"ok":false,"classKey":"mr: finalized-mr-null"}' "$RESULT"

# =====================================================================
# describeCloseGateRepairCost() — keyed by the exact rule name, never the
# dynamic classKey string.
# =====================================================================

cat > "$WORK_DIR/close-gate-repair-cost-tokens.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(JSON.stringify(m.describeCloseGateRepairCost('token-split-unmeasured').indexOf('mine-dispatch-tokens.cjs') !== -1));
EOF
RESULT="$(node_call close-gate-repair-cost-tokens)"
assert_eq 'describeCloseGateRepairCost: token-split-unmeasured names mine-dispatch-tokens.cjs' 'true' "$RESULT"

# =====================================================================
# describeSchemaGapRepairCost() — derived from the STATIC rule text, never a
# fixed per-class-name lookup.
# =====================================================================

cat > "$WORK_DIR/repair-cost-required.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(JSON.stringify(m.describeSchemaGapRepairCost('is required but missing').indexOf('report_finalize already mines') !== -1));
EOF
RESULT="$(node_call repair-cost-required)"
assert_eq 'describeSchemaGapRepairCost: "is required but missing" names report_finalize\x27s own mining' 'true' "$RESULT"

cat > "$WORK_DIR/repair-cost-unknown-key.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(JSON.stringify(m.describeSchemaGapRepairCost('is not a recognized argument — remove it').indexOf('report-schema-normalize.cjs --write') !== -1));
EOF
RESULT="$(node_call repair-cost-unknown-key)"
assert_eq 'describeSchemaGapRepairCost: an unrecognized key names the PRUNE sweep' 'true' "$RESULT"

# =====================================================================
# unionOfClasses() / buildClassSample() — combined discovery + schema-gap
# classes only, never schemaValid/implausible.
# =====================================================================

cat > "$WORK_DIR/union-of-classes.cjs" <<'EOF'
const m = require(process.env.MODULE);
const discovery = { 'closed-task-no-report': [10, 11], 'legacy-no-fence': [], 'discovery-error': [] };
const schemaGap = { 'timing: is required but missing': [11, 12] };
console.log([...m.unionOfClasses(discovery, schemaGap)].sort((a, b) => a - b).join(','));
EOF
RESULT="$(node_call union-of-classes)"
assert_eq "unionOfClasses: dedupes an iid shared by two classes" '10,11,12' "$RESULT"

cat > "$WORK_DIR/union-of-class-map.cjs" <<'EOF'
const m = require(process.env.MODULE);
const closeGate = { 'dispatches[].tokens: token-split-unmeasured': [4, 7], 'mr: finalized-mr-null': [7, 17] };
console.log([...m.unionOfClassMap(closeGate)].sort((a, b) => a - b).join(','));
EOF
RESULT="$(node_call union-of-class-map)"
assert_eq "unionOfClassMap: dedupes an iid shared by two close-gate classes" '4,7,17' "$RESULT"

cat > "$WORK_DIR/sample-schema-gap.cjs" <<'EOF'
const m = require(process.env.MODULE);
const ctx = { foundReportsByIid: new Map([[42, { schema: 'kekrop-task-report/1', task: 42 }]]) };
const s = m.buildClassSample('schema-gap', [42], ctx);
console.log(JSON.stringify({ iid: s.iid, hasExcerpt: s.excerpt.indexOf('"task":42') !== -1 }));
EOF
RESULT="$(node_call sample-schema-gap)"
assert_eq "buildClassSample: schema-gap kind reads the found report object" '{"iid":42,"hasExcerpt":true}' "$RESULT"

cat > "$WORK_DIR/sample-empty.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(JSON.stringify(m.buildClassSample('schema-gap', [], {})));
EOF
RESULT="$(node_call sample-empty)"
assert_eq "buildClassSample: an empty iid list -> null, nothing to sample" 'null' "$RESULT"

# =====================================================================
# Report
# =====================================================================

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo "FAILED: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all inventory-report-gaps.cjs classifier table-driven cases passed (classifyTaskNotes found/none/legacy/ambiguous-error/unparseable-error + normalizeSchemaPath/ruleSummary/schemaGapClassKey + classifyReportAgainstSchema valid/missing-required/nullable-not-a-gap against the real shipped schema files + detectImplausibility hit/no-mr/real-commits/outcome-present-not-flagged + closeGatePathForRule/classifyAgainstCloseGate clean/token-split-unmeasured/mr-null-no-outcome against the real validateFinalizedCompleteness + describeSchemaGapRepairCost/describeCloseGateRepairCost + unionOfClasses/unionOfClassMap/buildClassSample)"
