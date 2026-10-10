#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the fact-content rules of the stack/docs layer (#829): the shipped text states what a
# fact may contain, routes it to the Tech-Writer and the Reviewer, extends the bug rule to a violated
# in-code contract, and carves `docs/` down to facts in the core Tech-Writer and Architect texts.
# Root-level, outside every vendored layer, like its siblings; reads the WORKING TREE sources, not
# the vendored .claude/ copies (those only change at the next deliberate re-vendor).
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-SEAM-17 (the fact-content section exists once and states what a fact holds)
#   VEN-SEAM-18 (the Tech-Writer and Reviewer routing, the honest limit, the facts-only carve-out)
#   PROC-WF-13 (the bug rule: a violated fact or a violated in-code contract serving one)
#   PROC-WF-14 (the bug verdict also checks the named in-code contract)
#   VEN-SEAM-19 (the no-history, no-inventory and interface-boundary rules)
# Usage: sh tests/docs-fact-content.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise every failed case is listed, exit non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
FACTS="$REPO_ROOT/stack/docs/docs-facts.md"
INDEX="$REPO_ROOT/stack/docs/index.md"

[ -f "$FACTS" ] || { echo "ERROR: contract not found at $FACTS" >&2; exit 1; }
[ -f "$INDEX" ] || { echo "ERROR: index not found at $INDEX" >&2; exit 1; }

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
  - $1"
}

# has <label> <file> <fixed text>: the text occurs in the file.
has() {
  grep -qF -- "$3" "$2" || fail "$1: text missing from $2: $3"
}

# SECTION: the fact-content section only (from its anchor to the next anchor), so a phrase that
# happens to occur elsewhere in the file cannot satisfy an assertion about the section.
SECTION="$(awk '/^<!-- id: fact-content -->$/ {on=1; next} on && /^<!-- id: / {exit} on {print}' "$FACTS")"
in_section() {
  printf '%s\n' "$SECTION" | grep -qF -- "$2" || fail "$1: section fact-content lacks: $2"
}

# --- VEN-SEAM-17 ---------------------------------------------------------------------------------
n="$(grep -c '^<!-- id: fact-content -->$' "$FACTS" || true)"
[ "$n" = "1" ] || fail "VEN-SEAM-17: expected exactly one fact-content anchor, found $n"
in_section VEN-SEAM-17 "A functional requirement of the system as it is when the change carrying the fact merges"
in_section VEN-SEAM-17 "It never describes parameters, nullability, return values or exceptions"
in_section VEN-SEAM-17 "never internal classes, private methods, internal file paths or line numbers"
in_section VEN-SEAM-17 "One implementation is one fact, in the area that owns it"
in_section VEN-SEAM-17 "by the same rules as <ID>"

# --- VEN-SEAM-18 ---------------------------------------------------------------------------------
grep -E '^\| tech-writer \|' "$INDEX" | grep -F 'docs-facts.md#fact-content' | grep -qF 'whenever editing a fact file' \
  || fail "VEN-SEAM-18: no tech-writer row of index.md reads fact-content whenever a fact file is edited"
grep -E '^\| reviewer \|' "$INDEX" | grep -F 'docs-facts.md#fact-content' \
  | grep -F 'on every MR whose diff changes a fact file' | grep -qF 'Owner: fact' \
  || fail "VEN-SEAM-18: no reviewer row of index.md checks added or edited facts against fact-content (trigger and Owner: fact)"
# The fact-content rows are on-demand, never `always`.
if grep -F 'docs-facts.md#fact-content' "$INDEX" | grep -qE '\| always'; then
  fail "VEN-SEAM-18: a fact-content row of index.md is not on-demand"
fi
in_section VEN-SEAM-18 "the rest is the Tech-Writer's duty and the Reviewer's judgement"
has VEN-SEAM-18 "$FACTS" "enforced by \`check\` only in their mechanical part"
# Carve-out: every line under core/ that tells a role to record durable decisions, or that a durable
# document states what was verified, carries the anchor; the first kind also says facts only.
HITS="$(grep -rn 'Record durable decisions' "$REPO_ROOT/core" || true)"
[ -n "$HITS" ] || fail "VEN-SEAM-18: no 'Record durable decisions' line found under core/"
BAD="$(printf '%s\n' "$HITS" | grep -vF 'docs-facts.md#fact-content' || true)"
[ -z "$BAD" ] || fail "VEN-SEAM-18: 'Record durable decisions' without the carve-out: $BAD"
BAD="$(printf '%s\n' "$HITS" | grep -vF 'facts only' || true)"
[ -z "$BAD" ] || fail "VEN-SEAM-18: 'Record durable decisions' carve-out lacks 'facts only': $BAD"
BAD="$(printf '%s\n' "$HITS" | grep -vF 'no decision' || true)"
[ -z "$BAD" ] || fail "VEN-SEAM-18: 'Record durable decisions' carve-out lacks 'no decision ...': $BAD"
VHITS="$(grep -rn 'states what was verified' "$REPO_ROOT/core" || true)"
[ -n "$VHITS" ] || fail "VEN-SEAM-18: no 'states what was verified' line found under core/"
BAD="$(printf '%s\n' "$VHITS" | grep -vF 'docs-facts.md#fact-content' || true)"
[ -z "$BAD" ] || fail "VEN-SEAM-18: 'states what was verified' without the carve-out: $BAD"

# --- PROC-WF-13 and PROC-WF-14 (the bug rule as the layer contract and the workflow restate it) ---
has PROC-WF-13 "$FACTS" "or violates an in-code contract that serves an existing fact: \`kind::bug\`"
has PROC-WF-13 "$FACTS" "the facts a violated in-code contract serves"
has PROC-WF-13 "$FACTS" "the Task description also names the violated contract by file and symbol"
has PROC-WF-13 "$FACTS" "If neither an existing fact nor a contract serving one is violated"
has PROC-WF-13 "$FACTS" "A contract that serves no fact is a missing requirement"
has PROC-WF-13 "$REPO_ROOT/core/workflow.md" "(for a violated in-code contract, the fact it serves)"
has PROC-WF-14 "$FACTS" "the same two questions are put against that contract"

# --- VEN-SEAM-19 ---------------------------------------------------------------------------------
in_section VEN-SEAM-19 "a fact references no Task, Issue or merge request and no test"
in_section VEN-SEAM-19 "date, approver, or wording such as"
in_section VEN-SEAM-19 "survives only as a short prohibition"
in_section VEN-SEAM-19 "An accepted limitation is an \`info\` fact, without a date"
in_section VEN-SEAM-19 "no list of classes, packages, files or suppression sites that can be derived from the code"
in_section VEN-SEAM-19 "A closed enumeration that is itself the requirement"
in_section VEN-SEAM-19 "The same statement is never in both places"
in_section VEN-SEAM-19 "if this type were deleted or renamed, would the statement still be true"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAIL: $FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: docs fact-content oracle passed"
