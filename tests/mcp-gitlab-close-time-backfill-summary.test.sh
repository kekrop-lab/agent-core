#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TIME-11 - the close-time fallback summary reads <role> <kind> round (dispatches[seq=N]), Task #<iid> (backfilled at close)
# ---------------------------------------------------------------------------
# Oracle for tools/lib/close-time-backfill.cjs's own `buildSummary()` (agent-
# core Task #609): GitLab's REST `add_spent_time` endpoint caps
# `timelogs.summary` at 255 characters, and the ORIGINAL fixed-shape
# sentence this function used to build ran to roughly 330-350 characters —
# it never fit, on any Task, for any window, since the module was first
# written (agent-core Task #604). This oracle exists so a future edit that
# grows the (now deliberately SHORT) summary shape fails HERE, locally,
# instead of at GitLab's own HTTP 400 the next time a Task closes.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/tools/lib/close-time-backfill.cjs, never a vendored
# one. Named tests/mcp-gitlab-*.test.sh so it is picked up automatically by
# the shared mcp-gitlab-test CI job's own glob — this Task adds no CI job
# and edits neither .gitlab-ci.yml nor this repository's own CI parameters.
#
# Exercises ONLY buildSummary(entry, taskIid) — the one pure function this
# module exports with a length contract of its own to prove; the async
# sweep around it (backfillUntrackedDispatchWindows) needs a live report
# fixture and a fake GitLab client to exercise meaningfully and is left
# untested here, per this project's own coder/project_patterns.md "Test
# stack for new code" (the same split tests/mcp-gitlab-detect-timing-
# closed-drop.test.sh already draws for its own module).
#
# The "realistic worst case" is derived from the SAME role list the server
# itself validates dispatches[].role against (tooling/mcp-gitlab/policy.cjs
# ROLES) — never a hand-typed guess that could silently go stale the next
# time a role is added or renamed — combined with the longer of the two
# real "kind" values ("initial"/"rework") and a deliberately generous
# multi-digit seq/Task-iid pair.
#
# Self-contained: no token, no network, no live GitLab call.
#
# Usage: sh tests/mcp-gitlab-close-time-backfill-summary.test.sh
# Exit: 0 and one OK line on a clean run; non-zero with FAIL detail lines
# otherwise.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/close-time-backfill.cjs"
POLICY="$REPO_ROOT/tooling/mcp-gitlab/policy.cjs"

[ -f "$MODULE" ] || { echo "ERROR: close-time-backfill.cjs not found at $MODULE" >&2; exit 1; }
[ -f "$POLICY" ] || { echo "ERROR: policy.cjs not found at $POLICY" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-close-time-backfill-summary-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'RUNEOF'
'use strict';

const modulePath = process.argv[2];
const policyPath = process.argv[3];
const m = require(modulePath);
const policy = require(policyPath);

let FAIL_COUNT = 0;
const FAILURES = [];

function assertEq(label, expected, actual) {
  const e = JSON.stringify(expected);
  const a = JSON.stringify(actual);
  if (e === a) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]:\n  expected ${e}\n  got      ${a}`);
}

function assertTrue(label, condition, detail) {
  if (condition) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]: ${detail}`);
}

// ===== exact shape for a small, realistic entry =====

assertEq(
  'short shape: role, kind, seq, Task iid, backfilled-at-close marker — nothing else',
  'coder initial round (dispatches[seq=1]), Task #607 (backfilled at close)',
  m.buildSummary({ role: 'coder', kind: 'initial', seq: 1 }, 607),
);

assertEq(
  'kind "rework" is carried through unchanged',
  'reviewer rework round (dispatches[seq=4]), Task #607 (backfilled at close)',
  m.buildSummary({ role: 'reviewer', kind: 'rework', seq: 4 }, 607),
);

// The dropped explanation (WHY this is billed under the Architect's own
// identity) must never resurface in the summary itself — Task #609's own
// decision is a SHORT string, not merely a shorter one that still carries
// a fragment of the sentence.
assertTrue(
  'the dropped explanation sentence does not resurface in the summary',
  m.buildSummary({ role: 'coder', kind: 'initial', seq: 1 }, 607).indexOf('Architect') === -1,
  'summary still mentions "Architect" — the WHY explanation belongs only in this module\'s header comment and in the report, never in the timelog itself',
);

// ===== the actual length contract: a realistic worst case, comfortably
// under 255, derived from real inputs rather than typed by hand =====

const longestRole = policy.ROLES.slice().sort((a, b) => b.length - a.length)[0];
const longestKind = ['initial', 'rework'].sort((a, b) => b.length - a.length)[0];
// Deliberately generous multi-digit seq/Task-iid pair — this project's own
// Tasks are in the low thousands today; sized well past that so this test
// keeps proving something even after years of Task numbering growth.
const worstCase = m.buildSummary({ role: longestRole, kind: longestKind, seq: 9999 }, 999999);

assertTrue(
  `worst-case summary ("${worstCase}", role=${longestRole}, kind=${longestKind}) stays within GitLab's 255-character timelogs.summary limit`,
  worstCase.length <= 255,
  `length is ${worstCase.length}, exceeds 255`,
);

// Confirm the ORIGINAL fixed-shape sentence really never fit, for ANY
// input — the "never worked, not a regression" claim Task #609 asks to be
// shown rather than merely asserted. Reconstructed verbatim from the
// pre-#609 source (not re-imported: the whole point of #609 is that this
// shape is gone from the module) with every substitution emptied out —
// even the bare fixed prose, with nothing substituted in, already exceeds
// the limit, so no real input could ever have fit either.
function preFix609Summary(entry, taskIid) {
  return (
    `${entry.role} ${entry.kind} round (dispatches[seq=${entry.seq}]), Task #${taskIid} (backfilled at close) — ` +
    `logged under the Architect's own identity because this window was already confirmed closed but ${entry.role}'s ` +
    "own handoff never signalled it, and the Task is closing with no later chance for it to; the real executing " +
    'role is recorded here and in the report itself.'
  );
}
const preFix609FixedOnly = preFix609Summary({ role: '', kind: '', seq: '' }, '');
assertTrue(
  'confirms the pre-#609 shape never fit: even with every substitution emptied out, its fixed prose alone already exceeds 255 characters',
  preFix609FixedOnly.length > 255,
  `fixed-only length is only ${preFix609FixedOnly.length}, which would have fit — the "never worked" claim would be false`,
);

if (FAIL_COUNT > 0) {
  process.stderr.write(FAILURES.join('\n\n') + '\n');
  process.stderr.write(`\n${FAIL_COUNT} case(s) failed.\n`);
  process.exit(1);
}
process.stdout.write('OK: close-time-backfill.cjs buildSummary() stays short and within the 255-character timelogs.summary limit for a realistic worst case, and the pre-#609 shape is confirmed to have never fit\n');
RUNEOF

node "$WORK_DIR/run.cjs" "$MODULE" "$POLICY"
