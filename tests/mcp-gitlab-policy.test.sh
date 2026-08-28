#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/mcp-gitlab/policy.cjs — see #249 (every
# methodology rule the future MCP-gitlab server refuses on, expressed as
# validated data rather than compiled into a request handler). Same shape
# and spirit as tests/mine-severity.test.sh and
# tests/check-status-transitions.test.sh: deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) — consumers
# vendor the policy module, never this repository's test of it; nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Runs against the WORKING TREE copy of tooling/mcp-gitlab/policy.cjs,
# not a vendored one. Self-contained: no token, no network, no GitLab API
# call — every case below is a literal argument or a small hand-built JSON
# fixture, never a live fetch.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#249's own
# Task text; that wiring is #250's).
#
# Usage: sh tests/mcp-gitlab-policy.test.sh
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
SCRIPT="$REPO_ROOT/tooling/mcp-gitlab/policy.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: policy script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-policy-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_contains <label> <needle> <haystack>
assert_contains() {
  A_LABEL="$1"
  A_NEEDLE="$2"
  A_HAYSTACK="$3"

  if printf '%s\n' "$A_HAYSTACK" | grep -qF "$A_NEEDLE"; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected output to contain [$A_NEEDLE], got:
$(printf '%s\n' "$A_HAYSTACK" | sed 's/^/    | /')"
}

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

# run_cli <args...> -- runs the CLI, captures stdout into CLI_OUT.
run_cli() {
  CLI_OUT="$(node "$SCRIPT" "$@")"
}

# =====================================================================
# work-item type enum — one accepted, one refused
# =====================================================================
run_cli work-item-type Task
assert_contains "work-item-type: accepted Task" '"ok":true' "$CLI_OUT"
run_cli work-item-type Epic
assert_contains "work-item-type: refused Epic" '"ok":false' "$CLI_OUT"
assert_contains "work-item-type: refused Epic names allowed" '"allowed":["Issue","Task"]' "$CLI_OUT"

# =====================================================================
# kind:: enum — one accepted, one refused
# =====================================================================
run_cli kind bug
assert_contains "kind: accepted bug" '"ok":true' "$CLI_OUT"
run_cli kind constraint
assert_contains "kind: refused constraint" '"ok":false' "$CLI_OUT"

# =====================================================================
# model family enum — accepted, refused, and a NEW exact id under a KNOWN
# family (the enum must not need to change for a new model release).
# =====================================================================
run_cli model sonnet sonnet-5-20260101
assert_contains "model: accepted known family+id" '"ok":true' "$CLI_OUT"
run_cli model nova some-id
assert_contains "model: refused unknown family" '"ok":false' "$CLI_OUT"
run_cli model sonnet sonnet-6-hypothetical-future-id
assert_contains "model: new exact id under known family accepted" '"ok":true' "$CLI_OUT"

# =====================================================================
# Task status graph — entry state (accepted + refused) and one illegal
# transition, plus the park/resume special-casing and the removal-based
# close.
# =====================================================================
run_cli status-transition task none status::backlog
assert_contains "task graph: entry state accepted (backlog)" '"ok":true' "$CLI_OUT"
run_cli status-transition task none status::impl
assert_contains "task graph: entry state refused (impl is not an entry state)" '"ok":false' "$CLI_OUT"

run_cli status-transition task status::backlog status::planning
assert_contains "task graph: legal edge backlog->planning" '"ok":true' "$CLI_OUT"
run_cli status-transition task status::backlog status::review
assert_contains "task graph: illegal edge backlog->review refused" '"ok":false' "$CLI_OUT"
assert_contains "task graph: illegal edge names allowed" '"allowed":["status::planning","status::ready"]' "$CLI_OUT"

run_cli status-transition task status::impl status::awaiting-answer
assert_contains "task graph: park from any in-flight stage accepted" '"ok":true' "$CLI_OUT"
run_cli status-transition task status::awaiting-answer status::impl status::impl
assert_contains "task graph: resume to the correct parked-from stage accepted" '"ok":true' "$CLI_OUT"
run_cli status-transition task status::awaiting-answer status::review status::impl
assert_contains "task graph: resume to the WRONG stage refused" '"ok":false' "$CLI_OUT"
run_cli status-transition task status::awaiting-answer status::impl
assert_contains "task graph: resume with no parkedFrom supplied refused" '"ok":false' "$CLI_OUT"

run_cli status-transition task status::review none
assert_contains "task graph: removal-based close accepted from any stage" '"ok":true' "$CLI_OUT"

# A bogus/typo'd `from` must be refused, not silently accepted, EVEN ON the
# Close and Park special-case branches — neither of those branches keys off
# `from` at all, so a naive implementation lets an unrecognized `from` fall
# straight through them as "ok" (mcp-gitlab review, MR !273, Major finding:
# reproduced via bogus `from` on Close and on Park; "check it holds
# everywhere, not just in the sampled paths").
run_cli status-transition task status::bogus-typo none
assert_contains "task graph: bogus from refused on Close (to=null)" '"ok":false' "$CLI_OUT"
assert_contains "task graph: bogus from on Close names the rule" '"rule":"status-transition"' "$CLI_OUT"
run_cli status-transition task status::bogus-typo status::awaiting-answer
assert_contains "task graph: bogus from refused on Park (to=parkLabel)" '"ok":false' "$CLI_OUT"
assert_contains "task graph: bogus from on Park names the rule" '"rule":"status-transition"' "$CLI_OUT"

# =====================================================================
# Issue status graph — entry state (accepted + refused) and one illegal
# transition; no park state, no removal-based close.
# =====================================================================
run_cli status-transition issue none issue::backlog
assert_contains "issue graph: entry state accepted (backlog)" '"ok":true' "$CLI_OUT"
run_cli status-transition issue none issue::planned
assert_contains "issue graph: entry state refused (planned is not an entry state)" '"ok":false' "$CLI_OUT"

run_cli status-transition issue issue::backlog issue::planned
assert_contains "issue graph: legal edge backlog->planned" '"ok":true' "$CLI_OUT"
run_cli status-transition issue issue::planned issue::backlog
assert_contains "issue graph: illegal edge planned->backlog refused" '"ok":false' "$CLI_OUT"

run_cli status-transition issue issue::resolved none
assert_contains "issue graph: removal-based close refused (no such terminal step)" '"ok":false' "$CLI_OUT"

# =====================================================================
# Issue-graph drift check (#267) — core/workflow.md §2's "Issue status
# lifecycle" prose vs. policy.cjs's own ISSUE_GRAPH. This closes the same
# risk labels.cjs's assertVocabularyInSync() closes for the label
# vocabulary (#261): two hand-maintained copies of the same fact, kept in
# sync only by hand discipline, per policy.cjs's own header comment
# ("ISSUE_GRAPH has no analogous checker module to require -- workflow.md
# §2's table is transcribed here by hand").
#
# ANCHORING (never a line number, per #267's own text): the parser locates
# the block by the literal bold lead-in "**Issue status lifecycle.**" and
# closes the window at the next level-2 "## <n>." heading, so reordering
# unrelated sections above it cannot break the anchor. Inside that window
# it looks for three more literal anchors: the sentence "`issue::<label>`
# is the sole entry state", the "**Allowed transitions:**" table, and the
# "**Terminal handling" paragraph (matched loosely enough to survive the
# file's CRLF line wraps, never loosely enough to accept a materially
# different sentence). ANY of the four anchors failing to match -- the
# whole block missing, the entry-state sentence reworded, the table
# absent, or the terminal-handling paragraph reworded away from "reached
# and kept ... never removed" -- is a loud ERROR + non-zero exit, never a
# silent empty match (see the five fail-closed fixtures below). The one
# edit class this check CANNOT see through: a rewording that keeps every
# literal anchor phrase intact but changes the surrounding prose's actual
# meaning -- the anchors are text markers, not a semantic parse of English.
# =====================================================================

cat > "$WORK_DIR/issue-graph-check.cjs" <<'HARNESSEOF'
'use strict';
// Parses core/workflow.md's (or a fixture's) "Issue status lifecycle"
// block and asserts it structurally matches a policy module's own
// ISSUE_GRAPH -- see tests/mcp-gitlab-policy.test.sh's own comment above
// for the anchoring rationale. Usage:
//   node issue-graph-check.cjs <workflow-md-path> <policy-module-path>
// Prints "OK: ..." and exits 0 on a structural match; prints
// "ERROR: ..." to stderr and exits 1 on any parse failure or mismatch --
// never a quiet pass on an unparseable input.
const fs = require('fs');
const path = require('path');

const workflowPath = process.argv[2];
const policyPath = process.argv[3];

function fail(msg) {
  console.error('ERROR: ' + msg);
  process.exit(1);
}

if (!workflowPath || !policyPath) {
  fail('usage: node issue-graph-check.cjs <workflow-md-path> <policy-module-path>');
}

let text;
try {
  text = fs.readFileSync(workflowPath, 'utf8');
} catch (e) {
  fail('could not read ' + workflowPath + ': ' + e.message);
}

// Anchor 1: the block's own bold lead-in. Never a line number.
const startMarker = '**Issue status lifecycle.**';
const startIdx = text.indexOf(startMarker);
if (startIdx === -1) {
  fail(
    'could not locate the "' + startMarker + '" anchor in ' + workflowPath +
      ' -- core/workflow.md section 2 may have been reworded or the block removed',
  );
}
const afterStart = text.slice(startIdx + startMarker.length);

// Anchor 1b: the window closes at the next level-2 heading ("## <n>.") --
// bounds the parse without ever counting lines.
const headingMatch = /\n##\s+\d+\./.exec(afterStart);
if (!headingMatch) {
  fail(
    'could not find the next "## <n>." heading after the Issue status lifecycle anchor in ' +
      workflowPath + ' -- the block window is unbounded',
  );
}
const windowText = afterStart.slice(0, headingMatch.index);

// Anchor 2: the entry-state sentence. `\s+` (not a literal space) because
// the real file word-wraps this sentence across a CRLF line break.
const entryMatch = /`(issue::[\w-]+)`\s+is the sole entry state/.exec(windowText);
if (!entryMatch) {
  fail(
    'could not find the "`<label>` is the sole entry state" sentence inside the Issue status ' +
      'lifecycle block of ' + workflowPath,
  );
}
const entryStates = [entryMatch[1]];

// Anchor 3: the "Allowed transitions" table.
const tableHeaderIdx = windowText.indexOf('**Allowed transitions:**');
if (tableHeaderIdx === -1) {
  fail(
    'could not find the "**Allowed transitions:**" table heading inside the Issue status ' +
      'lifecycle block of ' + workflowPath,
  );
}
const afterTable = windowText.slice(tableHeaderIdx);
const rowRe = /^\|\s*`([^`]+)`\s*\|\s*(.+?)\s*\|\s*$/gm;
const transitions = {};
let rowMatch;
let rowCount = 0;
while ((rowMatch = rowRe.exec(afterTable)) !== null) {
  rowCount += 1;
  const from = rowMatch[1];
  const cell = rowMatch[2];
  const tos = [];
  const tokRe = /`([^`]+)`/g;
  let tokMatch;
  while ((tokMatch = tokRe.exec(cell)) !== null) tos.push(tokMatch[1]);
  if (tos.length === 0) {
    fail('table row for "' + from + '" in ' + workflowPath + ' names no backticked "Legal to" targets');
  }
  transitions[from] = tos;
}
if (rowCount === 0) {
  fail('the "Allowed transitions" table in ' + workflowPath + ' had no parsable data rows');
}

// Anchor 4: the terminal-handling paragraph. Requires BOTH the terminal
// state's own name and the exact "reached and kept ... never removed"
// wording ISSUE_GRAPH.removalTerminal === false encodes -- a paragraph
// that drops either phrase fails closed rather than guessing removalTerminal.
const terminalHeaderIdx = windowText.indexOf('**Terminal handling');
if (terminalHeaderIdx === -1) {
  fail(
    'could not find the "**Terminal handling" paragraph inside the Issue status lifecycle block of ' +
      workflowPath,
  );
}
const terminalWindow = windowText.slice(terminalHeaderIdx, terminalHeaderIdx + 1000);
const terminalStateMatch = /terminal\s+state,\s*`(issue::[\w-]+)`/.exec(terminalWindow);
if (!terminalStateMatch) {
  fail(
    'could not find "...terminal state, `issue::...`" inside the Terminal handling paragraph of ' +
      workflowPath,
  );
}
const terminalState = terminalStateMatch[1];
const reachedAndKept = /reached and kept/.test(terminalWindow) && /never removed/.test(terminalWindow);
if (!reachedAndKept) {
  fail(
    'the Terminal handling paragraph in ' + workflowPath + ' no longer says the terminal state is ' +
      '"reached and kept ... never removed" -- cannot determine removalTerminal',
  );
}
const removalTerminal = false;

const parsed = { entryStates: entryStates, transitions: transitions, removalTerminal: removalTerminal, terminalState: terminalState };

let policyModule;
try {
  policyModule = require(path.resolve(policyPath));
} catch (e) {
  fail('could not require policy module ' + policyPath + ': ' + e.message);
}
const graph = policyModule.ISSUE_GRAPH;
if (!graph || typeof graph !== 'object') {
  fail(policyPath + ' does not export an ISSUE_GRAPH object');
}

function sameArray(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const as = a.slice().sort();
  const bs = b.slice().sort();
  return as.every(function (v, i) { return v === bs[i]; });
}

function sameTransitions(a, b) {
  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  if (!sameArray(ak, bk)) return false;
  return ak.every(function (k) { return sameArray(a[k], b[k]); });
}

const mismatches = [];
if (!sameArray(parsed.entryStates, graph.entryStates)) {
  mismatches.push(
    'entryStates: doc=' + JSON.stringify(parsed.entryStates) + ' vs ISSUE_GRAPH=' + JSON.stringify(graph.entryStates),
  );
}
if (!sameTransitions(parsed.transitions, graph.transitions)) {
  mismatches.push(
    'transitions: doc=' + JSON.stringify(parsed.transitions) + ' vs ISSUE_GRAPH=' + JSON.stringify(graph.transitions),
  );
}
if (parsed.removalTerminal !== graph.removalTerminal) {
  mismatches.push('removalTerminal: doc=' + parsed.removalTerminal + ' vs ISSUE_GRAPH=' + graph.removalTerminal);
}
if (parsed.terminalState !== graph.terminalState) {
  mismatches.push(
    'terminalState: doc=' + JSON.stringify(parsed.terminalState) + ' vs ISSUE_GRAPH=' + JSON.stringify(graph.terminalState),
  );
}

if (mismatches.length > 0) {
  fail('core/workflow.md section 2 Issue status lifecycle and ISSUE_GRAPH disagree:\n' + mismatches.join('\n'));
}

console.log('OK: ' + workflowPath + ' Issue status lifecycle matches ' + policyPath + ' ISSUE_GRAPH');
process.exit(0);
HARNESSEOF

ISSUE_GRAPH_CHECK="$WORK_DIR/issue-graph-check.cjs"

# ---- Case 1: the real check -- core/workflow.md section 2 vs. the real
# ISSUE_GRAPH. This IS the mechanical check #267 asks for: it must stay
# green in CI, and going red here is exactly the drift signal the Task
# exists to add.
set +e
REAL_OUT="$(node "$ISSUE_GRAPH_CHECK" "$REPO_ROOT/core/workflow.md" "$SCRIPT" 2>&1)"
REAL_RC=$?
set -e
assert_eq "issue-graph: real core/workflow.md vs. real ISSUE_GRAPH: exit 0" "0" "$REAL_RC"
assert_contains "issue-graph: real check reports OK" "OK:" "$REAL_OUT"

# ---- Fixtures: a minimal, self-contained "Issue status lifecycle" block
# and a matching fake policy module, used to prove the CHECKER ITSELF
# reacts to each of the two independent copies changing alone, and to the
# unparseable/absent-block path -- without touching the real files (#267's
# own two named mutations, reproduced here as permanent, non-manual
# regression cases rather than a one-off manual edit-and-revert).
GOOD_MD="$WORK_DIR/issue-graph-good.md"
cat > "$GOOD_MD" <<'MDEOF'
**Issue status lifecycle.** An Issue carries exactly one `issue::<...>` label at a time -- never zero,
never two. `issue::backlog` is the sole entry state: an Issue is created carrying it and nothing else.

**Allowed transitions:**

| From | Legal to |
|---|---|
| `issue::backlog` | `issue::planned`, `issue::resolved` |
| `issue::planned` | `issue::resolved` |

**Terminal handling -- deliberately not symmetric with Task's.** An Issue's terminal
state, `issue::resolved`, is the opposite shape: it is **reached and kept**, never removed.

## 3. Next section
MDEOF

GOOD_POLICY="$WORK_DIR/issue-graph-good-policy.cjs"
cat > "$GOOD_POLICY" <<'POLICYEOF'
'use strict';
module.exports = {
  ISSUE_GRAPH: {
    entryStates: ['issue::backlog'],
    transitions: {
      'issue::backlog': ['issue::planned', 'issue::resolved'],
      'issue::planned': ['issue::resolved'],
    },
    removalTerminal: false,
    terminalState: 'issue::resolved',
  },
};
POLICYEOF

set +e
FIXTURE_OK_OUT="$(node "$ISSUE_GRAPH_CHECK" "$GOOD_MD" "$GOOD_POLICY" 2>&1)"
FIXTURE_OK_RC=$?
set -e
assert_eq "issue-graph: matching fixture pair: exit 0" "0" "$FIXTURE_OK_RC"
assert_contains "issue-graph: matching fixture pair reports OK" "OK:" "$FIXTURE_OK_OUT"

# Mutation 1 (named per #267: "edit the section 2 prose alone") -- the
# table alone loses the backlog->resolved edge; the fake policy module is
# untouched.
TABLE_MISMATCH_MD="$WORK_DIR/issue-graph-table-mismatch.md"
sed 's/| `issue::backlog` | `issue::planned`, `issue::resolved` |/| `issue::backlog` | `issue::planned` |/' "$GOOD_MD" > "$TABLE_MISMATCH_MD"

set +e
TABLE_MISMATCH_OUT="$(node "$ISSUE_GRAPH_CHECK" "$TABLE_MISMATCH_MD" "$GOOD_POLICY" 2>&1)"
TABLE_MISMATCH_RC=$?
set -e
assert_eq "issue-graph: prose-only table edit: non-zero exit (red)" "1" "$TABLE_MISMATCH_RC"
assert_contains "issue-graph: prose-only table edit names the mismatch" "transitions:" "$TABLE_MISMATCH_OUT"

# Mutation 2 (named per #267: "edit ISSUE_GRAPH alone") -- the fake policy
# module's terminalState alone changes; the markdown fixture is untouched.
BAD_POLICY="$WORK_DIR/issue-graph-bad-policy.cjs"
sed "s/terminalState: 'issue::resolved',/terminalState: 'issue::planned',/" "$GOOD_POLICY" > "$BAD_POLICY"

set +e
POLICY_MISMATCH_OUT="$(node "$ISSUE_GRAPH_CHECK" "$GOOD_MD" "$BAD_POLICY" 2>&1)"
POLICY_MISMATCH_RC=$?
set -e
assert_eq "issue-graph: ISSUE_GRAPH-only edit: non-zero exit (red)" "1" "$POLICY_MISMATCH_RC"
assert_contains "issue-graph: ISSUE_GRAPH-only edit names the mismatch" "terminalState:" "$POLICY_MISMATCH_OUT"

# Unparseable/absent-block path -- must fail CLOSED (non-zero, loud
# ERROR), never pass quietly as an empty/vacuous match. Four variants, one
# per anchor the parser depends on.
NO_ANCHOR_MD="$WORK_DIR/issue-graph-no-anchor.md"
printf 'Just some prose with no Issue status lifecycle marker at all.\n\n## 3. Something else\n' > "$NO_ANCHOR_MD"
set +e
NO_ANCHOR_OUT="$(node "$ISSUE_GRAPH_CHECK" "$NO_ANCHOR_MD" "$GOOD_POLICY" 2>&1)"
NO_ANCHOR_RC=$?
set -e
assert_eq "issue-graph: absent block: non-zero exit (fails closed)" "1" "$NO_ANCHOR_RC"
assert_contains "issue-graph: absent block names ERROR" "ERROR:" "$NO_ANCHOR_OUT"
assert_contains "issue-graph: absent block names the missing anchor" "Issue status lifecycle" "$NO_ANCHOR_OUT"

NO_HEADING_MD="$WORK_DIR/issue-graph-no-heading.md"
head -n -1 "$GOOD_MD" > "$NO_HEADING_MD"
set +e
NO_HEADING_OUT="$(node "$ISSUE_GRAPH_CHECK" "$NO_HEADING_MD" "$GOOD_POLICY" 2>&1)"
NO_HEADING_RC=$?
set -e
assert_eq "issue-graph: unbounded window (no closing heading): non-zero exit (fails closed)" "1" "$NO_HEADING_RC"
assert_contains "issue-graph: unbounded window names ERROR" "ERROR:" "$NO_HEADING_OUT"

NO_ENTRY_MD="$WORK_DIR/issue-graph-no-entry.md"
sed 's/is the sole entry state/used to be the sole starting point/' "$GOOD_MD" > "$NO_ENTRY_MD"
set +e
NO_ENTRY_OUT="$(node "$ISSUE_GRAPH_CHECK" "$NO_ENTRY_MD" "$GOOD_POLICY" 2>&1)"
NO_ENTRY_RC=$?
set -e
assert_eq "issue-graph: reworded entry-state sentence: non-zero exit (fails closed)" "1" "$NO_ENTRY_RC"
assert_contains "issue-graph: reworded entry-state sentence names ERROR" "ERROR:" "$NO_ENTRY_OUT"

NO_TERMINAL_MD="$WORK_DIR/issue-graph-no-terminal.md"
sed 's/it is \*\*reached and kept\*\*, never removed\./it is removed on close./' "$GOOD_MD" > "$NO_TERMINAL_MD"
set +e
NO_TERMINAL_OUT="$(node "$ISSUE_GRAPH_CHECK" "$NO_TERMINAL_MD" "$GOOD_POLICY" 2>&1)"
NO_TERMINAL_RC=$?
set -e
assert_eq "issue-graph: reworded terminal-handling paragraph: non-zero exit (fails closed)" "1" "$NO_TERMINAL_RC"
assert_contains "issue-graph: reworded terminal-handling paragraph names ERROR" "ERROR:" "$NO_TERMINAL_OUT"

# =====================================================================
# Label rules — exactly one status/repo/kind (accepted + refused)
# =====================================================================
run_cli labels task 'status::impl,repo::agent-core,kind::chore'
assert_contains "labels: accepted well-formed set" '"ok":true' "$CLI_OUT"
run_cli labels task 'status::impl,status::review,repo::agent-core,kind::chore'
assert_contains "labels: refused two status labels at once" '"ok":false' "$CLI_OUT"
assert_contains "labels: refused set names the violated rule" 'exactly-one-status' "$CLI_OUT"

# =====================================================================
# Naming rules — tag, task branch, release branch (accepted + refused)
# =====================================================================
run_cli tag-name v1.2.3
assert_contains "naming: accepted tag" '"ok":true' "$CLI_OUT"
run_cli tag-name 1.2.3
assert_contains "naming: refused tag (missing v prefix)" '"ok":false' "$CLI_OUT"

run_cli task-branch task/249-mcp-policy-module
assert_contains "naming: accepted task branch" '"ok":true' "$CLI_OUT"
run_cli task-branch feature/249-mcp-policy-module
assert_contains "naming: refused task branch (wrong prefix)" '"ok":false' "$CLI_OUT"

run_cli release-branch chore/release-v2.0.0
assert_contains "naming: accepted release branch" '"ok":true' "$CLI_OUT"
run_cli release-branch chore/release-2.0.0
assert_contains "naming: refused release branch (missing v)" '"ok":false' "$CLI_OUT"

run_cli revendor-branch chore/agent-core-v2.0.0
assert_contains "naming: accepted re-vendor branch" '"ok":true' "$CLI_OUT"
run_cli revendor-branch chore/agent-core-2.0.0
assert_contains "naming: refused re-vendor branch (missing v)" '"ok":false' "$CLI_OUT"

# =====================================================================
# validateBranchName (#312) — the ONE shared validator branch_create/
# mr_create both call: task-branch/release-branch behave unchanged with no
# naming declared, the shipped re-vendor default (tooling/apply.sh's own
# branch name) is accepted, a project-declared naming["extra-branches"]
# pattern is accepted, and a genuinely malformed name is still refused with
# every tried pattern enumerated.
# =====================================================================
run_cli branch-name task/312-open-branch-naming
assert_contains "branch-name: task branch accepted, nothing declared" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: task branch matched task-branch" '"matched":"task-branch"' "$CLI_OUT"

run_cli branch-name chore/release-v2.0.0
assert_contains "branch-name: release branch accepted, nothing declared" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: release branch matched release-branch" '"matched":"release-branch"' "$CLI_OUT"

run_cli branch-name chore/agent-core-v2.0.0
assert_contains "branch-name: shipped re-vendor default accepted" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: re-vendor branch matched re-vendor-branch" '"matched":"re-vendor-branch"' "$CLI_OUT"

run_cli branch-name totally-not-a-conventional-branch
assert_contains "branch-name: malformed name refused" '"ok":false' "$CLI_OUT"
assert_contains "branch-name: refusal enumerates task-branch tried" 'task-branch (' "$CLI_OUT"
assert_contains "branch-name: refusal enumerates release-branch tried" 'release-branch (' "$CLI_OUT"
assert_contains "branch-name: refusal enumerates re-vendor-branch tried" 're-vendor-branch (' "$CLI_OUT"

run_cli branch-name feature/custom-thing '{"extra-branches":["^feature\/[a-z-]+$"]}'
assert_contains "branch-name: declared extra pattern accepted" '"ok":true' "$CLI_OUT"
assert_contains "branch-name: declared extra matched extra-branch[0]" '"matched":"extra-branch[0]"' "$CLI_OUT"

run_cli branch-name feature/custom-thing
assert_contains "branch-name: same name refused when nothing declared" '"ok":false' "$CLI_OUT"

# =====================================================================
# depends-on — serializer and parser round-tripping, plus one accepted and
# one refused entry.
# =====================================================================
DEPENDS_ON_FILE="$WORK_DIR/depends-on.json"
printf '%s' '[{"link":248,"kind":"issue"},{"link":"kekrop-lab/kekrop-framework/back/core#282","kind":"external"}]' > "$DEPENDS_ON_FILE"

SERIALIZED="$(node "$SCRIPT" depends-on-serialize "$DEPENDS_ON_FILE")"
assert_contains "depends-on: serialized carries the schema tag" '```kekrop-depends-on/1' "$SERIALIZED"

SERIALIZED_FILE="$WORK_DIR/depends-on-serialized.txt"
printf '%s' "$SERIALIZED" > "$SERIALIZED_FILE"
PARSED="$(node "$SCRIPT" depends-on-parse "$SERIALIZED_FILE")"
assert_contains "depends-on: round trip ok" '"ok":true' "$PARSED"
assert_contains "depends-on: round trip preserves internal entry" '"link":248,"kind":"issue"' "$PARSED"
assert_contains "depends-on: round trip preserves external entry" '"link":"kekrop-lab/kekrop-framework/back/core#282","kind":"external"' "$PARSED"

EMPTY_FILE="$WORK_DIR/depends-on-empty.json"
printf '%s' '[]' > "$EMPTY_FILE"
SERIALIZED_EMPTY="$(node "$SCRIPT" depends-on-serialize "$EMPTY_FILE")"
assert_eq "depends-on: [] serializes explicitly, not omitted" '```kekrop-depends-on/1
[]
```' "$SERIALIZED_EMPTY"

NO_BLOCK_FILE="$WORK_DIR/no-depends-on-block.txt"
printf '%s' 'just some prose, no fenced block at all' > "$NO_BLOCK_FILE"
PARSED_MISSING="$(node "$SCRIPT" depends-on-parse "$NO_BLOCK_FILE")"
assert_contains "depends-on: missing block is refused, never assumed none" '"ok":false' "$PARSED_MISSING"

BAD_ENTRY_FILE="$WORK_DIR/depends-on-bad.json"
printf '%s' '[{"link":-1,"kind":"task"}]' > "$BAD_ENTRY_FILE"
BAD_ENTRY_RESULT="$(node "$SCRIPT" depends-on-serialize "$BAD_ENTRY_FILE")"
assert_contains "depends-on: negative internal link refused" '"ok":false' "$BAD_ENTRY_RESULT"

# =====================================================================
# Description schema — renderer/parser round-tripping, non-ASCII summary
# in a non-English project language, plus the English-mode collapse rule.
# =====================================================================
DESC_INPUT_FILE="$WORK_DIR/description-input.json"
cat > "$DESC_INPUT_FILE" <<'JSON'
{
  "summary": "Фундамент: все правила методологии как данные, а не текст.",
  "summaryLanguage": "ru",
  "english": "Foundation: every methodology rule as data, not prose.",
  "dependsOn": [{"link": 248, "kind": "issue"}]
}
JSON

RENDERED="$(node "$SCRIPT" render-description "$DESC_INPUT_FILE")"
assert_contains "description: rendered carries the RU header" '**RU:** Фундамент' "$RENDERED"
assert_contains "description: rendered carries the separator" $'\n\n---\n\n' "$RENDERED"
assert_contains "description: rendered carries the English body" 'Foundation: every methodology rule as data, not prose.' "$RENDERED"
assert_contains "description: rendered carries the depends-on block" '```kekrop-depends-on/1' "$RENDERED"

RENDERED_FILE="$WORK_DIR/description-rendered.txt"
printf '%s' "$RENDERED" > "$RENDERED_FILE"
PARSED_DESC="$(node "$SCRIPT" parse-description "$RENDERED_FILE")"
assert_contains "description: round trip ok" '"ok":true' "$PARSED_DESC"
assert_contains "description: round trip preserves non-ASCII summary" 'Фундамент: все правила методологии как данные, а не текст.' "$PARSED_DESC"
assert_contains "description: round trip preserves summaryLanguage" '"summaryLanguage":"ru"' "$PARSED_DESC"
assert_contains "description: round trip preserves English body" 'Foundation: every methodology rule as data, not prose.' "$PARSED_DESC"
assert_contains "description: round trip preserves dependsOn" '"dependsOn":[{"link":248,"kind":"issue"}]' "$PARSED_DESC"

# English-mode collapse: summary must equal english, or render refuses.
DESC_EN_OK_FILE="$WORK_DIR/description-en-ok.json"
cat > "$DESC_EN_OK_FILE" <<'JSON'
{"summary": "Same text.", "summaryLanguage": "en", "english": "Same text.", "dependsOn": []}
JSON
RENDERED_EN="$(node "$SCRIPT" render-description "$DESC_EN_OK_FILE")"
assert_eq "description: English mode renders no header block" 'Same text.

```kekrop-depends-on/1
[]
```' "$RENDERED_EN"

DESC_EN_BAD_FILE="$WORK_DIR/description-en-bad.json"
cat > "$DESC_EN_BAD_FILE" <<'JSON'
{"summary": "One text.", "summaryLanguage": "en", "english": "A different text.", "dependsOn": []}
JSON
RENDERED_EN_BAD="$(node "$SCRIPT" render-description "$DESC_EN_BAD_FILE")"
assert_contains "description: English mode with diverging summary/english refused" '"ok":false' "$RENDERED_EN_BAD"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab/policy.cjs table-driven cases passed"
