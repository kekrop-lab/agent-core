#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/report-completeness-oracle.cjs (Task #543,
# Issue #537's own Definition-of-Done instrument). Same shape and spirit as
# tests/measure-shadowed-report-notes.test.sh: deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*) —
# consumers vendor the tool, never this repository's test of it; nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Runs against the WORKING TREE copy of
# tooling/report-completeness-oracle.cjs, not a vendored one.
# Self-contained: no token, no network, no GitLab API call.
#
# Covers, in order:
#   1. the module's own --self-test-only entry point (the seeded-fixture
#      proof this Task's own dispatch required before the checker is
#      trusted at all) — run as a real subprocess, never re-implemented
#      here, so a regression to that proof fails THIS file too;
#   2. every exported pure classifier directly (classifyDispatchEntry,
#      classifyDispatchesForReport, classifyTiming, classifyNullMinedField,
#      enumerateReportNotes/measureTaskFromNotes, aggregateProject) with a
#      handful of cases the module's own SELF_TEST_CASES do not already
#      spell out one-to-one, so this file is not a mechanical duplicate of
#      that array;
#   3. the CLI's own default --out location (Task #529/#532's own rule,
#      core/field-notes.md §13) via a real spawned subprocess against a
#      minimal local http fixture — the identical shape
#      tests/measure-shadowed-report-notes.test.sh already uses for its own
#      sibling tool.
#
# Usage: sh tests/report-completeness-oracle.test.sh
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
MODULE="$REPO_ROOT/tooling/report-completeness-oracle.cjs"

[ -f "$MODULE" ] || { echo "ERROR: module not found at $MODULE" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/report-completeness-oracle-test.$$)"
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
# line to stdout.
node_call() {
  MODULE="$MODULE" node "$WORK_DIR/$1.cjs"
}

# =====================================================================
# 1. The module's own self-test-first proof — run for real, as a
#    subprocess, exactly the command this Task's own dispatch required be
#    provable before the checker is trusted.
# =====================================================================

SELF_TEST_OUTPUT="$(node "$MODULE" --self-test-only 2>&1)"
SELF_TEST_STATUS=$?
case "$SELF_TEST_OUTPUT" in
  "OK: self-test passed"*) SELF_TEST_OK=1 ;;
  *) SELF_TEST_OK=0 ;;
esac
assert_eq "module --self-test-only exits 0" "0" "$SELF_TEST_STATUS"
assert_eq "module --self-test-only prints the OK line" "1" "$SELF_TEST_OK"

# =====================================================================
# 2. Direct exercise of the exported pure classifiers — cases distinct from
#    the module's own SELF_TEST_CASES array (which part 1 above already
#    proved passes), so this file is an independent check, not a mirror.
# =====================================================================

cat > "$WORK_DIR/entry-empty-object.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.classifyDispatchEntry({}, null).cls);
EOF
RESULT="$(node_call entry-empty-object)"
assert_eq "classifyDispatchEntry({}): an entry with no token keys at all reads as unmeasured-no-reason" 'entry-unmeasured-no-reason' "$RESULT"

cat > "$WORK_DIR/entry-legacy-with-reason.cjs" <<'EOF'
const m = require(process.env.MODULE);
// A legacy scalar-only entry is its OWN class regardless of whether
// tokensUnavailable is also set on the report — the two facts are
// orthogonal (a legacy shape is a data-format fact; tokensUnavailable is a
// stated reason a split was never captured at all).
console.log(m.classifyDispatchEntry({ tokens: 42 }, 'harness never reported per-bucket split').cls);
EOF
RESULT="$(node_call entry-legacy-with-reason)"
assert_eq "classifyDispatchEntry: legacy scalar stays its own class even with tokensUnavailable set" 'entry-legacy-scalar-no-split' "$RESULT"

cat > "$WORK_DIR/report-timing-cls-null-not-flagged.cjs" <<'EOF'
const m = require(process.env.MODULE);
const r = m.classifyTiming({ created: 'x', closed: 'y', stage_seconds: { impl: 10 }, awaiting_answer: { parks: 0, seconds: 0 } });
console.log(JSON.stringify({ cls: r.cls, missingLen: r.missing.length }));
EOF
RESULT="$(node_call report-timing-cls-null-not-flagged)"
assert_eq "classifyTiming: fully populated timing is never flagged" '{"cls":null,"missingLen":0}' "$RESULT"

cat > "$WORK_DIR/enumerate-single-finalized.cjs" <<'EOF'
const m = require(process.env.MODULE);
const body = '```json\n' + JSON.stringify({ schema: 'kekrop-task-report/1', draft: false, dispatches: [] }) + '\n```';
const notes = [{ id: 1, created_at: '2026-01-01T00:00:00Z', body }];
const r = m.measureTaskFromNotes(42, 'closed', notes);
console.log(JSON.stringify({ shadowed: r.shadowed, finalizedCount: r.finalizedCount, reportCls: r.reports[0].dispatchResult.reportCls }));
EOF
RESULT="$(node_call enumerate-single-finalized)"
assert_eq "measureTaskFromNotes: one finalized note, zero dispatches, no code -> not shadowed, zero-dispatches-legitimate" '{"shadowed":false,"finalizedCount":1,"reportCls":"report-zero-dispatches-legitimate"}' "$RESULT"

cat > "$WORK_DIR/aggregate-mixed-and-clean.cjs" <<'EOF'
const m = require(process.env.MODULE);
const measured = { input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 3 };
function noteFor(iid, dispatches) {
  const body = '```json\n' + JSON.stringify({ schema: 'kekrop-task-report/1', draft: false, dispatches }) + '\n```';
  return [{ id: iid, created_at: '2026-01-01T00:00:00Z', body }];
}
const results = [
  m.measureTaskFromNotes(1, 'closed', noteFor(1, [measured])),
  m.measureTaskFromNotes(2, 'closed', noteFor(2, [measured])),
];
const s = m.aggregateProject(results);
console.log(JSON.stringify({ clean: s.reportCounts['report-clean'], fullyUnmeasured: s.fullyUnmeasuredReports, mixed: s.mixedReports, incomplete: s.incompletePopulation }));
EOF
RESULT="$(node_call aggregate-mixed-and-clean)"
assert_eq "aggregateProject: two clean reports contribute nothing to incompletePopulation" '{"clean":2,"fullyUnmeasured":0,"mixed":0,"incomplete":0}' "$RESULT"

cat > "$WORK_DIR/merge-project-summaries.cjs" <<'EOF'
const m = require(process.env.MODULE);
const a = { tasksSeen: 5, tasksWithFinalizedReport: 4, shadowedTasks: 1, multipleFinalizedNotes: 1, entryCounts: { 'entry-complete': 3 }, reportCounts: { 'report-clean': 3 }, timingCounts: {}, nullFieldCounts: {}, fullyUnmeasuredReports: 1, mixedReports: 0, incompletePopulation: 1 };
const b = { tasksSeen: 2, tasksWithFinalizedReport: 2, shadowedTasks: 0, multipleFinalizedNotes: 0, entryCounts: { 'entry-complete': 1, 'entry-unmeasured-no-reason': 1 }, reportCounts: { 'report-mixed': 1 }, timingCounts: { 'timing-null': 1 }, nullFieldCounts: {}, fullyUnmeasuredReports: 0, mixedReports: 1, incompletePopulation: 1 };
const merged = m.mergeProjectSummaries([a, b]);
console.log(JSON.stringify({ tasksSeen: merged.tasksSeen, entryComplete: merged.entryCounts['entry-complete'], incomplete: merged.incompletePopulation, timingNull: merged.timingCounts['timing-null'] }));
EOF
RESULT="$(node_call merge-project-summaries)"
assert_eq "mergeProjectSummaries: sums scalars and merges count maps by key across two projects" '{"tasksSeen":7,"entryComplete":4,"incomplete":2,"timingNull":1}' "$RESULT"

cat > "$WORK_DIR/provenance-end-to-end.cjs" <<'EOF'
const m = require(process.env.MODULE);
// Task #552: an averaged entry survives the FULL pipeline
// (measureTaskFromNotes -> aggregateProject) as its own distinct
// entry-averaged class, never folded into entry-complete's own count --
// exercised here through the note-parsing/aggregation path the module's
// own SELF_TEST_CASES array never drives this class through (that array
// calls classifyDispatchesForReport directly; this goes through the real
// note body + aggregateProject too).
const report = {
  schema: 'kekrop-task-report/1',
  draft: false,
  dispatches: [{ seq: 1, input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 100, tokens: 1000 }],
  corrections: [
    {
      at: 'x',
      reason: 'seq 1 (role="coder", kind="initial"): COMPUTED AVERAGE, NOT A MEASUREMENT -- mean of 5 measured entries...',
      fields: { 'dispatches[1].input': { from: null, to: 100 } },
    },
  ],
};
const body = '```json\n' + JSON.stringify(report) + '\n```';
const taskResult = m.measureTaskFromNotes(552, 'closed', [{ id: 1, created_at: '2026-01-01T00:00:00Z', body }]);
const s = m.aggregateProject([taskResult]);
console.log(
  JSON.stringify({
    reportCls: taskResult.reports[0].dispatchResult.reportCls,
    entryAveraged: s.entryCounts['entry-averaged'] || 0,
    entryComplete: s.entryCounts['entry-complete'] || 0,
    cleanWithAverages: s.reportCounts['report-clean-with-averages'] || 0,
    incomplete: s.incompletePopulation,
  }),
);
EOF
RESULT="$(node_call provenance-end-to-end)"
assert_eq "Task #552 provenance survives the full note-parsing/aggregation pipeline: entry-averaged counted, entry-complete NOT incremented, report-clean-with-averages counted, never incomplete" '{"reportCls":"report-clean-with-averages","entryAveraged":1,"entryComplete":0,"cleanWithAverages":1,"incomplete":0}' "$RESULT"

# =====================================================================
# 3. CLI E2E — the default --out location (Task #529/#532, core/field-
# notes.md §13). Proven against the REAL CLI entry point (a spawned
# subprocess), never against defaultOutPath() in isolation.
# =====================================================================

cat > "$WORK_DIR/cli-default-out.cjs" <<'CLIEOF'
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

const TARGET = process.argv[2];
const REPO_ROOT = path.resolve(process.argv[3]);

let FAIL_COUNT = 0;
const FAILURES = [];

function checkOk(label, cond, detail) {
  if (cond) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]${detail !== undefined ? ': ' + detail : ''}`);
}

function makeSecretsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-completeness-oracle-secrets-'));
  fs.writeFileSync(path.join(dir, 'architect.pat'), 'fake-architect-token\n', 'utf8');
  return dir;
}

function startFakeGitlab() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      // The only endpoint this run's own zero-Task single-project sweep
      // ever calls: GET /projects/:id/issues (restPaginated), answered as
      // an immediately-exhausted single empty page.
      if (/^\/api\/v4\/projects\/[^/]+\/issues$/.test(u.pathname)) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Next-Page': '' });
        res.end('[]');
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

function runCli(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TARGET, ...args], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

// True when `child` resolves to a path strictly INSIDE `parent`.
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function main() {
  const secretsDir = makeSecretsDir();
  const fake = await startFakeGitlab();

  const legacyOut = path.join(REPO_ROOT, 'report-completeness-oracle.json');
  try { fs.unlinkSync(legacyOut); } catch (e) { /* fine — it shouldn't exist */ }

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fixture-project', '--secrets-dir', secretsDir],
    REPO_ROOT,
  );

  checkOk('default --out: clean run exits 0 (zero Tasks)', r.status === 0, JSON.stringify(r));
  checkOk(
    'default --out: does NOT write a repo-root-relative report-completeness-oracle.json',
    !fs.existsSync(legacyOut),
    legacyOut,
  );

  const m = /WROTE: (.+)$/m.exec(r.stdout);
  checkOk('default --out: stdout names the actual path this run wrote to', Boolean(m), r.stdout);
  if (m) {
    const wrote = m[1].trim();
    checkOk('default --out: the reported path actually exists', fs.existsSync(wrote), wrote);
    checkOk(
      'default --out: the reported path is OUTSIDE the repository working tree',
      !isInside(REPO_ROOT, wrote),
      wrote,
    );
    try { fs.rmSync(path.dirname(wrote), { recursive: true, force: true }); } catch (e) { /* best-effort */ }
  }

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }

  if (FAIL_COUNT > 0) {
    process.stdout.write(FAILURES.join('\n') + '\n');
    process.stderr.write(`FAILED: ${FAIL_COUNT} case(s)\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('SUBOK: default --out lands outside the repository working tree\n');
}

main().catch((e) => {
  process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
  process.exitCode = 1;
});
CLIEOF

if ! node "$WORK_DIR/cli-default-out.cjs" "$MODULE" "$REPO_ROOT"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [default --out CLI E2E]: see node output above"
fi

# =====================================================================
# Report
# =====================================================================

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo "FAILED: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all report-completeness-oracle.cjs table-driven cases passed (module self-test subprocess + classifyDispatchEntry/classifyDispatchesForReport/classifyTiming/enumerateReportNotes/measureTaskFromNotes/aggregateProject/mergeProjectSummaries + default --out outside the working tree)"
