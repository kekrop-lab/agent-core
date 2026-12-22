#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the role routing rows of stack/ui/index.md and stack/ui-web/index.md (facts UI-IFC-10,
# UI-IFC-14, UI-IFC-15, UI-WEB-46, UI-WEB-47, UI-LAY-7): the reviewer and qa rows for interface.md,
# the designer and qa rows for style.md, each on-demand with a non-empty trigger and the anchors it
# names; the coder and reviewer rows for style.md and the accessibility rows stay. The angular rows
# are asserted in tests/ui-angular-layer.test.sh (UI-ANG-4, UI-ANG-31).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and grep only; reads the WORKING-TREE files; no network.
#
# Usage: sh tests/ui-index-routing.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
UI_IDX="$REPO_ROOT/stack/ui/index.md"
REACT_IDX="$REPO_ROOT/stack/react/index.md"
WEB_IDX="$REPO_ROOT/stack/ui-web/index.md"

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]"
}

for f in "$UI_IDX" "$WEB_IDX" "$REACT_IDX"; do
  [ -f "$f" ] || { echo "ERROR: $f not found" >&2; exit 1; }
done

# rows IDX ROLE FILE: the index rows of one role for one file (CR stripped)
rows() { tr -d '\r' < "$1" | grep -F -- "| $2 | $3 |" || true; }

# check_row NAME IDX ROLE FILE WHEN-FRAGMENT ANCHOR...: exactly one row, on-demand with a non-empty
# trigger, containing the when fragment and every named anchor
check_row() {
  name="$1"; idx="$2"; role="$3"; file="$4"; when="$5"; shift 5
  r="$(rows "$idx" "$role" "$file")"
  n="$(printf '%s\n' "$r" | grep -c . || true)"
  [ "$n" = "1" ] || { fail "$name expected 1 $role row for $file, found $n"; return; }
  printf '%s\n' "$r" | grep -q -- "^| $role | $file | on-demand: ." || fail "$name the $role row is not on-demand with a non-empty trigger"
  printf '%s\n' "$r" | grep -qF -- "$when" || fail "$name the $role row lacks the trigger '$when'"
  for a in "$@"; do
    printf '%s\n' "$r" | grep -qF -- "$file#$a" || fail "$name the $role row does not name $file#$a"
  done
}

# UI-IFC-14, UI-IFC-15 (and UI-IFC-10): reviewer and qa read interface.md; A1 binds
check_row "UI-IFC-14" "$UI_IDX" reviewer interface.md "when the diff implements a screen or the interaction behaviour of a component" a1-stability
check_row "UI-IFC-15" "$UI_IDX" qa interface.md "when verifying the behaviour of an interface" a1-stability
check_row "UI-IFC-10" "$UI_IDX" designer interface.md "when drawing a mockup" a1-stability
check_row "UI-IFC-10" "$UI_IDX" coder interface.md "when implementing a screen or the interaction behaviour of a component" a1-stability

# UI-WEB-46, UI-WEB-47: designer and qa read style.md
check_row "UI-WEB-46" "$WEB_IDX" designer style.md "when writing the style layer, the design tokens or a story" ownership rules stories
check_row "UI-WEB-47" "$WEB_IDX" qa style.md "when verifying the states of a component" stories screenshots

# UI-WEB-46: the coder and reviewer rows are unchanged
check_row "UI-WEB-46" "$WEB_IDX" coder style.md "when creating or changing a web component" rules stories screenshots
check_row "UI-WEB-46" "$WEB_IDX" reviewer style.md "when the diff touches a component's markup, classes or a story" ownership

# UI-LAY-7: stack/ui keeps its qa row for accessibility.md besides the interface.md one; stack/ui-web has a qa row for style.md and one for a11y.md (UI-WA-15)
check_row "UI-LAY-7" "$UI_IDX" qa accessibility.md "when verifying the behaviour of an interface" wcag-aa
N_QA_UI="$(tr -d '\r' < "$UI_IDX" | grep -c '^| qa | ' || true)"
[ "$N_QA_UI" = "2" ] || fail "UI-LAY-7 expected 2 qa rows in stack/ui/index.md, found $N_QA_UI"
N_QA_WEB="$(tr -d '\r' < "$WEB_IDX" | grep -c '^| qa | ' || true)"
[ "$N_QA_WEB" = "2" ] || fail "UI-LAY-7 expected 2 qa rows in stack/ui-web/index.md (style.md and, UI-WA-15, a11y.md), found $N_QA_WEB"
# UI-LAY-7, UI-RCT-22: stack/react has one qa row, for invariants.md
check_row "UI-LAY-7" "$REACT_IDX" qa invariants.md "when verifying that the application code keeps its layer boundaries" linter layers
N_QA_REACT="$(tr -d '\r' < "$REACT_IDX" | grep -c '^| qa | ' || true)"
[ "$N_QA_REACT" = "1" ] || fail "UI-LAY-7 expected 1 qa row in stack/react/index.md, found $N_QA_REACT"
check_row "UI-WA-15" "$WEB_IDX" qa a11y.md "when verifying the keyboard behaviour or the accessibility of a web interface" walk self-test
check_row "UI-WA-15" "$WEB_IDX" coder a11y.md "is red, or when a web screen or component is created or changed" findings walk

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT failure(s):$FAILURES" >&2
  exit 1
fi
echo "OK: ui-index-routing - reviewer and qa rows for interface.md, designer and qa rows for style.md, each on-demand with its trigger and anchors, and a qa row in each UI layer index"
