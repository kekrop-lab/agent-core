#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the accessibility minimum of the UI layer, stack/ui/accessibility.md (the UI-A11Y facts in docs/ui/accessibility.md):
# the topic file holds the six rule anchors and the scope section, each exactly once
# and no other (UI-A11Y-1); each rule carries its agreed wording (UI-A11Y-2..7); the file names no
# framework, platform API or tool (UI-A11Y-8); stack/ui/index.md routes it to the designer, coder,
# reviewer and qa roles with an on-demand trigger each (UI-A11Y-9); design.md#review-diff names the
# file as the source of the bar.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and awk only; reads the WORKING-TREE files; no network.
#
# Usage: sh tests/ui-accessibility.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
UI="$REPO_ROOT/stack/ui"
A11Y="$UI/accessibility.md"
IDX="$UI/index.md"

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]"
}
assert_has() { # name file fixed-string
  grep -qF -- "$3" "$2" || fail "$1: '$3' not found in $2"
}
assert_lacks_re() { # name file extended-regex
  if grep -qiE -- "$3" "$2"; then fail "$1: pattern '$3' found in $2"; fi
}
# section FILE ANCHOR: the text under one anchor, up to the next anchor
section() {
  awk -v a="<!-- id: $2 -->" '$0==a{on=1;next} /^<!-- id: /{on=0} on' "$1"
}
assert_in_section() { # name anchor fixed-string
  section "$A11Y" "$2" | grep -qF -- "$3" || fail "$1: '$3' not under anchor $2"
}

[ -f "$A11Y" ] || { echo "ERROR: $A11Y not found" >&2; exit 1; }

# UI-A11Y-1: seven anchors (six rules and scope), each exactly once, and no other anchor
for a in wcag-aa keyboard focus-visible reduced-motion colour-not-sole-carrier accessible-names scope; do
  n="$(grep -c -- "^<!-- id: $a -->$" "$A11Y" || true)"
  [ "$n" = "1" ] || fail "UI-A11Y-1 anchor $a appears $n times, expected 1"
done
N_ANCHORS="$(grep -c '^<!-- id: ' "$A11Y" || true)"
[ "$N_ANCHORS" = "7" ] || fail "UI-A11Y-1 expected exactly 7 anchors, found $N_ANCHORS"

# UI-A11Y-2..7: the agreed wording of each rule, under its own anchor
assert_in_section "UI-A11Y-2" wcag-aa "WCAG 2.2 level AA is the bar the product meets."
assert_has "UI-A11Y-2" "$A11Y" "not a matter of taste"
assert_in_section "UI-A11Y-3" keyboard "every action can be reached and performed by keyboard alone"
assert_in_section "UI-A11Y-3" keyboard "The focus order follows the logical order of the screen"
assert_in_section "UI-A11Y-3" keyboard "whatever takes focus can be left by keyboard"
assert_in_section "UI-A11Y-4" focus-visible "visibly marked in every state that can take focus"
assert_in_section "UI-A11Y-5" reduced-motion "reduced-motion setting on, animation is off"
assert_in_section "UI-A11Y-5" reduced-motion "interface.md#a5-smoothness"
assert_in_section "UI-A11Y-6" colour-not-sole-carrier "also conveyed another way, such as text, a shape or an icon"
assert_in_section "UI-A11Y-7" accessible-names "still has a name that assistive technology announces"

# UI-A11Y-8: the scope section leaves mechanics to the platform layers; no framework, API or tool
assert_in_section "UI-A11Y-8" scope "they belong to the platform layers"
assert_lacks_re "UI-A11Y-8 mechanic" "$A11Y" 'angular|react|\.css|\.tsx|aria-|axe|lighthouse|voiceover|talkback|accessibilityLabel'

# UI-A11Y-9: one index row per role, each on-demand with its trigger
row() { # role trigger-regex
  grep -E "^\\| $1 \\| accessibility\\.md \\| on-demand: .*$2" "$IDX" >/dev/null \
    || fail "UI-A11Y-9 no $1 row naming accessibility.md with trigger '$2' in index.md"
}
row designer 'drawing a mockup'
row coder 'implementing or changing a screen or a component'
row reviewer 'diff touches the interface of the product'
row qa 'verifying the behaviour of an interface'
N_ROWS="$(grep -c '^| [a-z-]* | accessibility\.md |' "$IDX" || true)"
[ "$N_ROWS" = "4" ] || fail "UI-A11Y-9 expected 4 accessibility.md rows in index.md, found $N_ROWS"

# UI-DSG-29: the design review names the file as the source of the bar
section_rd="$(awk '/^<!-- id: review-diff -->$/{on=1;next} /^<!-- id: /{on=0} on' "$UI/design.md")"
printf '%s\n' "$section_rd" | grep -F '**Accessibility.**' | grep -qF 'accessibility.md#wcag-aa' \
  || fail "UI-DSG-29 design.md#review-diff accessibility item does not name accessibility.md#wcag-aa"

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT failure(s):$FAILURES" >&2
  exit 1
fi
echo "OK: ui-accessibility - seven anchors with the agreed wording, no stack mechanic, designer, coder, reviewer and qa index rows, and the design review item naming the bar"
