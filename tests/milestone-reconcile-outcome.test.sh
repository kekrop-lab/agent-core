#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/milestone-reconcile-outcome.cjs — the
# four-rule "milestoned but not merged" decision the release plan's milestone-reconciled step
# documents and tooling/milestone-reconcile.sh applies (#347): a Task can
# close with a decision instead of a diff (the concrete case that motivated
# this: #339, a disproved hypothesis, code.commits: 0, branch deleted, MR
# never merged), and the reconciliation script must tell that apart from a
# genuine "milestoned but never shipped" mistake — mechanically, from the
# Task's own finalized execution report, never by a human remembering to
# explain it at the moment of the cut.
#
# Same shape and spirit as tests/mine-severity.test.sh: deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*);
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Runs against the WORKING TREE copy of
# tooling/milestone-reconcile-outcome.cjs, not a vendored one.
# Self-contained: no token, no network, no GitLab API call — every fixture
# is a small, hand-built REST-notes-shaped array.
#
# Two layers, both exercised:
#   * classifyItem/extractOutcomeFacts, required directly — the pure-function
#     core, cheapest to assert against and where every rule lives.
#   * the CLI (`node tooling/milestone-reconcile-outcome.cjs` reading a JSON
#     payload on stdin) — proves the stdin/stdout wiring milestone-
#     reconcile.sh actually depends on, not just the functions underneath it.
#
# Cases (per the Task's own four rules, applied only to an item already in
# the "milestoned but not merged" bucket):
#   1. commits > 0                        -> block (rule 1 — stricter than
#      the pre-#347 script, which never checked commits at all here).
#   2. commits === 0, no outcome           -> block (rule 3).
#   3. commits === 0, outcome "no-change"  -> no-diff (rule 2) — the exact
#      shape #339's own amended report carries.
#   4. commits === 0, outcome "absorbed" into an iid that DID merge in range
#      -> no-diff (rule 2, verified).
#   5. commits === 0, outcome "absorbed" into an iid that did NOT merge in
#      range -> block (rule 4 — the one outcome value that makes a claim
#      about another Task's work is checked mechanically, never taken on
#      trust). This is the Task's own explicitly named case: "an absorbed
#      pointing at an iid that never merged".
#   6. commits === null (no finalized report at all, still-draft report, or
#      a finalized report with no code.commits) -> block, fail-safe: never
#      silently read as zero.
#   7. extractOutcomeFacts against realistic REST-notes fixtures: no report
#      note among several unrelated notes; a still-draft report; a finalized
#      report carrying code.commits and outcome; a finalized report with no
#      outcome field at all (a legacy report, predating #347 — reads as
#      outcome: null, never a crash).
#   8. The CLI end-to-end: a no-change payload prints "NO-DIFF: ...", a
#      commits>0 payload prints "BLOCK: ...", malformed stdin prints an
#      ERROR to stderr and exits non-zero rather than crashing uncaught.
#
# Usage: sh tests/milestone-reconcile-outcome.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-PROV-12 (the four rules and the CLI)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/milestone-reconcile-outcome.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: module not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/milestone-reconcile-outcome-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# =====================================================================
# Part 1 — the pure-function core (classifyItem/extractOutcomeFacts),
# required directly and run through a single Node runner so every case's
# assertions share one process and one failure accumulator.
# =====================================================================

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node
# source (the python-c-backtick hint's "a python -c inside double quotes eats
# backtick syntax" trap — sidestepped the same way every other node-runner
# test file in this repository already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const path = require('path');
const modulePath = process.env.OUTCOME_MODULE;
const { extractOutcomeFacts, classifyItem } = require(modulePath);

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

// ---- helper: build a REST-notes-shaped array carrying one
// kekrop-task-report/1 report note, optionally alongside unrelated notes.
function reportNote(id, report) {
  return {
    id,
    body: 'Execution report.\n\n```json\n' + JSON.stringify(report) + '\n```\n',
    author: { username: 'test-architect' },
  };
}
function plainNote(id, text) {
  return { id, body: text, author: { username: 'someone' } };
}

const FINALIZED_NO_CHANGE = {
  schema: 'kekrop-task-report/1',
  task: 339, issue: null, branch: 'task/339-pagination-server-cap', mr: 375,
  route: ['planning', 'impl'], timing: null, dispatches: [], review: null, qa: null, pipelines: null,
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
  draft: false,
  outcome: { value: 'no-change' },
};

const FINALIZED_ABSORBED = {
  schema: 'kekrop-task-report/1',
  task: 500, issue: null, branch: 'task/500-absorbed-elsewhere', mr: 501,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null,
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
  draft: false,
  outcome: { value: 'absorbed', absorbedBy: 600 },
};

const FINALIZED_COMMITS_POSITIVE = {
  schema: 'kekrop-task-report/1',
  task: 501, issue: null, branch: 'task/501-real-diff', mr: 502,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null,
  code: { commits: 3, files_changed: 4, loc_added: 20, loc_removed: 5, modules: [], tests_added: 1 },
  draft: false,
  outcome: null,
};

const FINALIZED_NO_OUTCOME_NO_CODE_KEY = {
  // A legacy report, predating #347: no "outcome" key at all.
  schema: 'kekrop-task-report/1',
  task: 502, issue: null, branch: 'task/502-legacy', mr: 503,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null,
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
  draft: false,
};

const DRAFT_REPORT = {
  schema: 'kekrop-task-report/1',
  task: 503, issue: null, branch: 'task/503-still-open', mr: null,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: true,
};

// ===== extractOutcomeFacts ==============================================

const factsNoReport = extractOutcomeFacts([plainNote(1, 'unrelated comment'), plainNote(2, 'another one')]);
assertEq('extract-no-report-found', factsNoReport.found, false);
assertEq('extract-no-report-commits-null', factsNoReport.commits, null);
assertEq('extract-no-report-outcome-null', factsNoReport.outcome, null);

const factsDraft = extractOutcomeFacts([plainNote(1, 'unrelated'), reportNote(2, DRAFT_REPORT)]);
assertEq('extract-draft-found', factsDraft.found, true);
assertEq('extract-draft-is-draft', factsDraft.draft, true);
assertEq('extract-draft-commits-null', factsDraft.commits, null);

const factsNoChange = extractOutcomeFacts([reportNote(1, FINALIZED_NO_CHANGE)]);
assertEq('extract-no-change-commits', factsNoChange.commits, 0);
assertEq('extract-no-change-outcome-value', factsNoChange.outcome && factsNoChange.outcome.value, 'no-change');

const factsAbsorbed = extractOutcomeFacts([plainNote(1, 'noise'), reportNote(2, FINALIZED_ABSORBED)]);
assertEq('extract-absorbed-commits', factsAbsorbed.commits, 0);
assertEq('extract-absorbed-absorbed-by', factsAbsorbed.outcome && factsAbsorbed.outcome.absorbedBy, 600);

const factsPositiveCommits = extractOutcomeFacts([reportNote(1, FINALIZED_COMMITS_POSITIVE)]);
assertEq('extract-positive-commits', factsPositiveCommits.commits, 3);
assertEq('extract-positive-commits-outcome-null', factsPositiveCommits.outcome, null);

const factsLegacyNoOutcomeKey = extractOutcomeFacts([reportNote(1, FINALIZED_NO_OUTCOME_NO_CODE_KEY)]);
assertEq('extract-legacy-no-outcome-key-commits', factsLegacyNoOutcomeKey.commits, 0);
assertEq('extract-legacy-no-outcome-key-outcome-null', factsLegacyNoOutcomeKey.outcome, null);

// ===== classifyItem — the four rules ====================================

// Rule 1: commits > 0 -> block, regardless of outcome — including the state
// where an outcome IS present (reachable once code.commits is corrected
// upward via report_correct_mined_fields after outcome was already
// recorded, since outcome itself is excluded from MINED_FIELDS and cannot be
// re-validated against a stale outcome at correction time, #347). A fixture
// with `outcome: null` cannot discriminate rule 1 firing from rule 3 firing
// (both reach "block" with a reason containing "commits"), so this fixture
// deliberately gives outcome a value that rule 2 would otherwise classify as
// "no-diff" — a suite where deleting rule 1 entirely still stays green would
// mean this fixture instead started passing through rule 2 as "no-diff",
// caught by the bucket assertion below. Verified by mutation: replacing
// `if (commits > 0)` in tooling/milestone-reconcile-outcome.cjs with
// `if (false && commits > 0)` turns this exact assertion red.
const r1 = classifyItem({ found: true, draft: false, commits: 3, outcome: { value: 'no-change' } }, []);
assertEq('rule1-commits-positive-blocks', r1.bucket, 'block');
assertTrue('rule1-reason-names-no-matching-commit', /no matching landing commit/.test(r1.reason), r1.reason);
assertTrue('rule1-reason-not-rule3-masking-text', !/carries no outcome/.test(r1.reason), r1.reason);

// Rule 3: commits === 0, no outcome -> block.
const r3 = classifyItem({ found: true, draft: false, commits: 0, outcome: null }, []);
assertEq('rule3-no-outcome-blocks', r3.bucket, 'block');
assertTrue('rule3-reason-mentions-outcome', /outcome/.test(r3.reason), r3.reason);

// Rule 2: commits === 0, outcome "no-change" -> no-diff. Fixture matches
// #339's own real shape (#347 scope item 6: verify against #339).
const factsFor339 = extractOutcomeFacts([reportNote(1, FINALIZED_NO_CHANGE)]);
const r339 = classifyItem(factsFor339, []);
assertEq('task-339-no-change-is-no-diff', r339.bucket, 'no-diff');
assertTrue('task-339-reason-says-no-change', /no-change/.test(r339.reason), r339.reason);

// Rule 2 + rule 4 (verified half): outcome "absorbed" into a MERGED iid.
const rAbsorbedMerged = classifyItem({ found: true, draft: false, commits: 0, outcome: { value: 'absorbed', absorbedBy: 600 } }, [600, 601]);
assertEq('absorbed-merged-in-range-is-no-diff', rAbsorbedMerged.bucket, 'no-diff');
assertTrue('absorbed-merged-reason-names-iid', /#600/.test(rAbsorbedMerged.reason), rAbsorbedMerged.reason);

// Rule 4 (block half) — THE TASK'S OWN NAMED CASE: an "absorbed" pointing
// at an iid that never merged in this range must block, never pass through
// silently on the strength of the claim alone.
const rAbsorbedNotMerged = classifyItem({ found: true, draft: false, commits: 0, outcome: { value: 'absorbed', absorbedBy: 999 } }, [600, 601]);
assertEq('absorbed-not-merged-in-range-blocks', rAbsorbedNotMerged.bucket, 'block');
assertTrue('absorbed-not-merged-reason-names-iid', /#999/.test(rAbsorbedNotMerged.reason), rAbsorbedNotMerged.reason);
assertTrue('absorbed-not-merged-reason-says-did-not-merge', /did not merge/.test(rAbsorbedNotMerged.reason), rAbsorbedNotMerged.reason);

// Rule 4, fail-safe half: commits === null (unknown) always blocks, no
// matter what a hypothetical outcome would say — extractOutcomeFacts never
// hands classifyItem a non-null outcome alongside null commits, but
// classifyItem is defensive here regardless (defense in depth, not the
// primary mechanism — extractOutcomeFacts is what actually enforces it).
const rUnknownNoReport = classifyItem(factsNoReport, []);
assertEq('unknown-no-report-blocks', rUnknownNoReport.bucket, 'block');
assertTrue('unknown-no-report-reason', /no execution report found/.test(rUnknownNoReport.reason), rUnknownNoReport.reason);

const rUnknownDraft = classifyItem(factsDraft, []);
assertEq('unknown-draft-blocks', rUnknownDraft.bucket, 'block');
assertTrue('unknown-draft-reason', /draft/.test(rUnknownDraft.reason), rUnknownDraft.reason);

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
  process.exitCode = 1;
} else {
  process.stdout.write('OK: milestone-reconcile-outcome.cjs pure-function cases passed\n');
}
NODE_EOF

OUTCOME_MODULE="$SCRIPT" node "$RUNNER"

# =====================================================================
# Part 2 — the CLI (stdin/stdout) wiring milestone-reconcile.sh actually
# depends on.
# =====================================================================

FAIL_COUNT=0
FAILURES=""

# assert_contains <label> <haystack> <needle>
assert_contains() {
  A_LABEL="$1"
  A_HAYSTACK="$2"
  A_NEEDLE="$3"
  case "$A_HAYSTACK" in
    *"$A_NEEDLE"*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected output to contain [$A_NEEDLE], got [$A_HAYSTACK]"
}

# A no-change payload built the same way milestone-reconcile.sh itself
# builds one: {"notes": <REST notes array>, "mergedIidsInRange": [...]}.
NO_CHANGE_PAYLOAD='{"notes":[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":339,\"issue\":null,\"branch\":\"task/339-x\",\"mr\":375,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":{\"commits\":0,\"files_changed\":0,\"loc_added\":0,\"loc_removed\":0,\"modules\":[],\"tests_added\":0},\"draft\":false,\"outcome\":{\"value\":\"no-change\"}}\n```\n"}],"mergedIidsInRange":[]}'
CLI_NO_CHANGE_OUT="$(printf '%s' "$NO_CHANGE_PAYLOAD" | node "$SCRIPT")"
assert_contains "cli-no-change-prints-no-diff" "$CLI_NO_CHANGE_OUT" "NO-DIFF:"

COMMITS_PAYLOAD='{"notes":[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":501,\"issue\":null,\"branch\":\"task/501-x\",\"mr\":502,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":{\"commits\":3,\"files_changed\":1,\"loc_added\":1,\"loc_removed\":0,\"modules\":[],\"tests_added\":0},\"draft\":false,\"outcome\":null}\n```\n"}],"mergedIidsInRange":[]}'
CLI_COMMITS_OUT="$(printf '%s' "$COMMITS_PAYLOAD" | node "$SCRIPT")"
assert_contains "cli-commits-positive-prints-block" "$CLI_COMMITS_OUT" "BLOCK:"

# Malformed stdin must fail loudly (non-zero exit), never crash with an
# uncaught exception and never print a bare BLOCK/NO-DIFF line as if it had
# parsed something.
if printf 'not json at all' | node "$SCRIPT" >"$WORK_DIR/cli-malformed.out" 2>"$WORK_DIR/cli-malformed.err"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [cli-malformed-stdin-exits-nonzero]: expected a non-zero exit on malformed stdin"
fi
CLI_MALFORMED_ERR="$(cat "$WORK_DIR/cli-malformed.err")"
assert_contains "cli-malformed-stdin-reports-error" "$CLI_MALFORMED_ERR" "ERROR"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT failing CLI case(s)" >&2
  exit 1
fi

echo "OK: milestone-reconcile-outcome.cjs CLI cases passed (no-change -> NO-DIFF, commits>0 -> BLOCK, malformed stdin refused loudly)"
echo "OK: all milestone-reconcile-outcome.test.sh cases passed (rules 1-4 incl. #339's own no-change shape and an absorbed iid that never merged, extractOutcomeFacts against realistic REST-notes fixtures, and the CLI's stdin/stdout wiring)"
