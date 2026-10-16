#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/milestone-reconcile-adoption-outcome.cjs —
# the three-bucket adoption-entry classification (#402,
# tooling/milestone-reconcile-adoption.sh's own per-Task step): a closed
# Task's finalized report either recorded a drafted adoption entry, recorded
# the explicit "no adoption entry" negative answer, or recorded neither —
# and the reconciliation script must tell those three apart mechanically,
# from the report itself, never by a human remembering to check.
#
# Same shape and spirit as tests/milestone-reconcile-outcome.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*); nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/milestone-reconcile-adoption-outcome.cjs, not a vendored one.
# Self-contained: no token, no network, no GitLab API call — every fixture
# is a small, hand-built REST-notes-shaped array.
#
# Two layers, both exercised:
#   * classifyAdoption/extractAdoptionFacts, required directly — the
#     pure-function core, cheapest to assert against and where every rule
#     lives.
#   * the CLI (`node tooling/milestone-reconcile-adoption-outcome.cjs`
#     reading a JSON payload on stdin) — proves the stdin/stdout wiring
#     milestone-reconcile-adoption.sh actually depends on, not just the
#     functions underneath it.
#
# Cases:
#   1. No report note among unrelated notes -> "missing".
#   2. A still-draft report -> "missing" (the answer is not readable yet,
#      never read as "nothing to record").
#   3. A finalized report with adoptionEntryText absent entirely (legacy
#      shape, predates #350) -> "missing".
#   4. A finalized report with an empty-string adoptionEntryText -> "missing"
#      (an empty string is not a recorded "no", it is nothing at all).
#   5. A finalized report recording the negative-answer sentinel, exactly
#      the former close procedure's worked example ("no adoption entry: internal
#      refactor, no consumer-facing knob introduced") -> "no-entry-needed".
#   6. The sentinel match is case-insensitive and prefix-only, never a
#      mid-sentence substring match: "No Adoption Entry: ..." (different
#      case) -> "no-entry-needed"; a genuine drafted entry that happens to
#      MENTION the phrase mid-sentence ("This introduces a knob; no
#      adoption entry was drafted for the OLD knob it replaces, but this
#      NEW one needs one") -> "requires-entry", not misclassified by the
#      substring appearing later in the text.
#   6c. QUALIFIED NEGATIVE (#404 regression, this project's own #392
#       incident): the sentinel immediately followed by "for" scopes the "no"
#       to one named part of the Task rather than the whole of it — "no
#       adoption entry for the hooks-from-source half: ..." goes on to
#       describe consumer-facing content -> "requires-entry", never trusted
#       as a blanket "no" from the prefix alone. Must go RED against the
#       plain-prefix-match version of this classifier (commit 1f8f93e).
#   7. A finalized report recording a genuine drafted entry -> "requires-
#      entry", reason equal to the trimmed text.
#   8. The CLI end-to-end: a requires-entry payload prints
#      "REQUIRES-ENTRY: ...", a no-entry-needed payload prints
#      "NO-ENTRY-NEEDED: ...", a missing-answer payload prints "MISSING:
#      ...", malformed stdin prints an ERROR to stderr and exits non-zero
#      rather than crashing uncaught.
#
# Usage: sh tests/milestone-reconcile-adoption-outcome.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-10 - milestone-reconcile-adoption-outcome.cjs classifies one Task's adoption-entry answer
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/milestone-reconcile-adoption-outcome.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: module not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/milestone-reconcile-adoption-outcome-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# =====================================================================
# Part 1 — the pure-function core (classifyAdoption/extractAdoptionFacts),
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
const modulePath = process.env.ADOPTION_MODULE;
const { extractAdoptionFacts, classifyAdoption } = require(modulePath);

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

const FINALIZED_NO_ENTRY = {
  schema: 'kekrop-task-report/1',
  task: 401, issue: null, branch: 'task/401-internal-refactor', mr: 444,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: false,
  adoptionEntryText: 'no adoption entry: internal refactor, no consumer-facing knob introduced',
  followUpsText: 'no follow-ups',
};

const FINALIZED_NO_ENTRY_DIFFERENT_CASE = {
  schema: 'kekrop-task-report/1',
  task: 402, issue: null, branch: 'task/402-x', mr: 445,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: false,
  adoptionEntryText: 'No Adoption Entry: nothing consumer-facing here',
  followUpsText: 'no follow-ups',
};

const FINALIZED_MENTIONS_SENTINEL_MID_SENTENCE = {
  schema: 'kekrop-task-report/1',
  task: 403, issue: null, branch: 'task/403-x', mr: 446,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: false,
  adoptionEntryText: 'This introduces a knob; no adoption entry was drafted for the OLD knob it replaces, but this NEW one needs one: set FOO_BAR=1.',
  followUpsText: 'no follow-ups',
};

const FINALIZED_REQUIRES_ENTRY = {
  schema: 'kekrop-task-report/1',
  task: 404, issue: null, branch: 'task/404-new-knob', mr: 447,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: false,
  adoptionEntryText: 'A new CI/CD variable FOO_TOKEN is required on projects vendoring this layer.',
  followUpsText: 'no follow-ups',
};

// #404 REGRESSION (6c): a QUALIFIED negative — the sentinel scoped to one
// named part ("for the hooks-from-source half") while the rest of the text
// describes changes that DO reach a consumer. This project's own #392
// recorded exactly this shape. Must classify "requires-entry", never
// "no-entry-needed".
const FINALIZED_QUALIFIED_NEGATIVE = {
  schema: 'kekrop-task-report/1',
  task: 408, issue: null, branch: 'task/408-x', mr: 450,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: false,
  adoptionEntryText: 'no adoption entry for the hooks-from-source half: two things in this MR reach '
    + 'consumers and are the real adoption content. First, a SIGPIPE race in bootstrap.sh. Second, a '
    + 'BusyBox sha256sum dependency.',
  followUpsText: 'no follow-ups',
};

const FINALIZED_LEGACY_NO_FIELD = {
  // Predates #350: adoptionEntryText was never a field at all.
  schema: 'kekrop-task-report/1',
  task: 405, issue: null, branch: 'task/405-legacy', mr: 448,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: false,
};

const FINALIZED_EMPTY_STRING = {
  schema: 'kekrop-task-report/1',
  task: 406, issue: null, branch: 'task/406-x', mr: 449,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: false,
  adoptionEntryText: '   ',
  followUpsText: 'no follow-ups',
};

const DRAFT_REPORT = {
  schema: 'kekrop-task-report/1',
  task: 407, issue: null, branch: 'task/407-still-open', mr: null,
  route: null, timing: null, dispatches: [], review: null, qa: null, pipelines: null, code: null,
  draft: true,
};

// ===== extractAdoptionFacts =============================================

const factsNoReport = extractAdoptionFacts([plainNote(1, 'unrelated comment'), plainNote(2, 'another one')]);
assertEq('extract-no-report-found', factsNoReport.found, false);
assertEq('extract-no-report-text-null', factsNoReport.adoptionEntryText, null);

const factsDraft = extractAdoptionFacts([plainNote(1, 'unrelated'), reportNote(2, DRAFT_REPORT)]);
assertEq('extract-draft-found', factsDraft.found, true);
assertEq('extract-draft-is-draft', factsDraft.draft, true);
assertEq('extract-draft-text-null', factsDraft.adoptionEntryText, null);

const factsLegacy = extractAdoptionFacts([reportNote(1, FINALIZED_LEGACY_NO_FIELD)]);
assertEq('extract-legacy-text-null', factsLegacy.adoptionEntryText, null);

const factsNoEntry = extractAdoptionFacts([reportNote(1, FINALIZED_NO_ENTRY)]);
assertEq('extract-no-entry-text', factsNoEntry.adoptionEntryText, FINALIZED_NO_ENTRY.adoptionEntryText);

const factsRequires = extractAdoptionFacts([plainNote(1, 'noise'), reportNote(2, FINALIZED_REQUIRES_ENTRY)]);
assertEq('extract-requires-text', factsRequires.adoptionEntryText, FINALIZED_REQUIRES_ENTRY.adoptionEntryText);

// ===== classifyAdoption — the three buckets =============================

// 1. No report at all.
const cNoReport = classifyAdoption(factsNoReport);
assertEq('no-report-is-missing', cNoReport.bucket, 'missing');
assertTrue('no-report-reason', /no execution report found/.test(cNoReport.reason), cNoReport.reason);

// 2. Still-draft report.
const cDraft = classifyAdoption(factsDraft);
assertEq('draft-is-missing', cDraft.bucket, 'missing');
assertTrue('draft-reason', /draft/.test(cDraft.reason), cDraft.reason);

// 3. Legacy report, field absent entirely.
const cLegacy = classifyAdoption(factsLegacy);
assertEq('legacy-no-field-is-missing', cLegacy.bucket, 'missing');
assertTrue('legacy-reason', /no adoptionEntryText/.test(cLegacy.reason), cLegacy.reason);

// 4. Empty-string answer.
const factsEmpty = extractAdoptionFacts([reportNote(1, FINALIZED_EMPTY_STRING)]);
const cEmpty = classifyAdoption(factsEmpty);
assertEq('empty-string-is-missing', cEmpty.bucket, 'missing');

// 5. Exact worked-example sentinel.
const cNoEntry = classifyAdoption(factsNoEntry);
assertEq('sentinel-is-no-entry-needed', cNoEntry.bucket, 'no-entry-needed');
assertEq('sentinel-reason-is-trimmed-text', cNoEntry.reason, FINALIZED_NO_ENTRY.adoptionEntryText);

// 6a. Case-insensitive sentinel match.
const factsDifferentCase = extractAdoptionFacts([reportNote(1, FINALIZED_NO_ENTRY_DIFFERENT_CASE)]);
const cDifferentCase = classifyAdoption(factsDifferentCase);
assertEq('sentinel-case-insensitive', cDifferentCase.bucket, 'no-entry-needed');

// 6b. Prefix-only match — a genuine entry that merely MENTIONS the phrase
// mid-sentence must never be misclassified as the negative answer (it does
// not START with the sentinel).
const factsMidSentence = extractAdoptionFacts([reportNote(1, FINALIZED_MENTIONS_SENTINEL_MID_SENTENCE)]);
const cMidSentence = classifyAdoption(factsMidSentence);
assertEq('sentinel-prefix-only-not-substring', cMidSentence.bucket, 'requires-entry');

// 6c. Qualified negative (#404 regression) — see FINALIZED_QUALIFIED_NEGATIVE
// above and this file's own header. Must go RED against the plain-prefix
// classifier (commit 1f8f93e), which would misclassify this as
// "no-entry-needed".
const factsQualifiedNegative = extractAdoptionFacts([reportNote(1, FINALIZED_QUALIFIED_NEGATIVE)]);
const cQualifiedNegative = classifyAdoption(factsQualifiedNegative);
assertEq('qualified-negative-is-requires-entry', cQualifiedNegative.bucket, 'requires-entry');
assertEq('qualified-negative-reason-is-text', cQualifiedNegative.reason, FINALIZED_QUALIFIED_NEGATIVE.adoptionEntryText);

// A flat, UNQUALIFIED negative must still classify no-entry-needed — the
// qualified-negative fix must not overreach and start requiring an entry for
// every sentinel-prefixed answer.
assertEq('unqualified-negative-still-no-entry-needed', cNoEntry.bucket, 'no-entry-needed');

// 7. A genuine drafted entry.
const cRequires = classifyAdoption(factsRequires);
assertEq('drafted-entry-requires-entry', cRequires.bucket, 'requires-entry');
assertEq('drafted-entry-reason-is-text', cRequires.reason, FINALIZED_REQUIRES_ENTRY.adoptionEntryText);

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
  process.exitCode = 1;
} else {
  process.stdout.write('OK: milestone-reconcile-adoption-outcome.cjs pure-function cases passed\n');
}
NODE_EOF

ADOPTION_MODULE="$SCRIPT" node "$RUNNER"

# =====================================================================
# Part 2 — the CLI (stdin/stdout) wiring milestone-reconcile-adoption.sh
# actually depends on.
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

# A requires-entry payload built the same way milestone-reconcile-adoption.sh
# itself builds one: {"notes": <REST notes array>}.
REQUIRES_PAYLOAD='{"notes":[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":404,\"issue\":null,\"branch\":\"task/404-x\",\"mr\":447,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"A new CI/CD variable FOO_TOKEN is required.\",\"followUpsText\":\"no follow-ups\"}\n```\n"}]}'
CLI_REQUIRES_OUT="$(printf '%s' "$REQUIRES_PAYLOAD" | node "$SCRIPT")"
assert_contains "cli-requires-entry-prints-requires-entry" "$CLI_REQUIRES_OUT" "REQUIRES-ENTRY:"

NO_ENTRY_PAYLOAD='{"notes":[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":401,\"issue\":null,\"branch\":\"task/401-x\",\"mr\":444,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"no adoption entry: internal refactor\",\"followUpsText\":\"no follow-ups\"}\n```\n"}]}'
CLI_NO_ENTRY_OUT="$(printf '%s' "$NO_ENTRY_PAYLOAD" | node "$SCRIPT")"
assert_contains "cli-no-entry-needed-prints-no-entry-needed" "$CLI_NO_ENTRY_OUT" "NO-ENTRY-NEEDED:"

# Task #853: the fixed marker report_finalize stores when the project records adoption-notes as not
# applicable must read as a recorded negative, never as a missing answer or a drafted entry. The marker
# is taken from its single definition so a reworded marker cannot drift away from the sentinel.
MARKER_PAYLOAD="$(MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab" node -e '
const { ADOPTION_NOT_APPLICABLE_MARKER } = require(process.env.MCP_DIR + "/tools/lib/close-config.cjs");
const report = { schema: "kekrop-task-report/1", task: 402, issue: null, branch: "task/402-x", mr: 445, route: null, timing: null,
  dispatches: [], review: null, qa: null, pipelines: null, code: null, draft: false,
  adoptionEntryText: ADOPTION_NOT_APPLICABLE_MARKER, followUpsText: "no follow-ups" };
process.stdout.write(JSON.stringify({ notes: [{ id: 1, body: "Execution report.\n\n```json\n" + JSON.stringify(report) + "\n```\n" }] }));
')"
CLI_MARKER_OUT="$(printf '%s' "$MARKER_PAYLOAD" | node "$SCRIPT")"
assert_contains "cli-adoption-not-applicable-marker-is-no-entry-needed" "$CLI_MARKER_OUT" "NO-ENTRY-NEEDED:"

MISSING_PAYLOAD='{"notes":[{"id":1,"body":"unrelated comment"}]}'
CLI_MISSING_OUT="$(printf '%s' "$MISSING_PAYLOAD" | node "$SCRIPT")"
assert_contains "cli-missing-prints-missing" "$CLI_MISSING_OUT" "MISSING:"

# Malformed stdin must fail loudly (non-zero exit), never crash with an
# uncaught exception and never print a bare bucket line as if it had parsed
# something.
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

echo "OK: milestone-reconcile-adoption-outcome.cjs CLI cases passed (requires-entry, no-entry-needed, missing, malformed stdin refused loudly)"
echo "OK: all milestone-reconcile-adoption-outcome.test.sh cases passed (missing/no-entry-needed/requires-entry buckets incl. the case-insensitive, prefix-only sentinel match, extractAdoptionFacts against realistic REST-notes fixtures, and the CLI's stdin/stdout wiring)"
