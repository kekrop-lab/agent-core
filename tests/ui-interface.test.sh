#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the interface principles of the UI layer, stack/ui/interface.md (the UI-IFC facts in docs/ui/interface.md):
# the topic file holds the eight principles under their stable anchors and names no framework, number
# or narrow example (UI-IFC-1, UI-IFC-13); each principle carries its agreed wording (UI-IFC-2..9);
# stack/ui/index.md has a designer row and a coder row naming it and the designer SKILL.md carries
# no pointer to it (UI-IFC-10); design.md#review-diff has the one A1 item across the state matrix
# (UI-IFC-11); the file says A2 to A8 are orientation and raise no finding (UI-IFC-12).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and awk only; reads the WORKING-TREE files; no network.
#
# Usage: sh tests/ui-interface.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
UI="$REPO_ROOT/stack/ui"
IFC="$UI/interface.md"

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

[ -f "$IFC" ] || { echo "ERROR: $IFC not found" >&2; exit 1; }

# UI-IFC-1: eight anchors, each exactly once, and no other anchor
for a in a1-stability a2-waiting a3-feedback a4-no-platform-artefacts a5-smoothness \
         a6-current-solutions a7-beautiful-and-current a8-one-character; do
  n="$(grep -c -- "^<!-- id: $a -->$" "$IFC" || true)"
  [ "$n" = "1" ] || fail "UI-IFC-1 anchor $a appears $n times, expected 1"
done
N_ANCHORS="$(grep -c '^<!-- id: ' "$IFC" || true)"
[ "$N_ANCHORS" = "8" ] || fail "UI-IFC-1 expected exactly 8 anchors, found $N_ANCHORS"

# UI-IFC-2..9: the agreed wording of each principle
assert_has "UI-IFC-2" "$IFC" "changes no element's width and moves no container"
assert_has "UI-IFC-2" "$IFC" "Space for what can appear is reserved in advance."
assert_has "UI-IFC-2" "$IFC" "takes the place of the text already shown for that element and adds no space beside or below it."
assert_has "UI-IFC-2" "$IFC" "Each element has one reserved slot, sized for the longest single thing it can show, never for the sum of the things it can show;"
assert_has "UI-IFC-2" "$IFC" "messages are written to fit the slot, and the slot does not grow to fit them."
assert_has "UI-IFC-2" "$IFC" "the same width and the same anchor on the page, in every locale"
assert_has "UI-IFC-3" "$IFC" "A fast action completes with no intermediate indicator."
assert_has "UI-IFC-3" "$IFC" "so it never flickers"
assert_has "UI-IFC-4" "$IFC" "hover, press, focus, disabled"
assert_has "UI-IFC-4" "$IFC" "disappears as soon as its cause is removed"
assert_has "UI-IFC-5" "$IFC" "no default browser margins, no empty strips, no system control styles, no bare elements"
assert_has "UI-IFC-6" "$IFC" "it does not decorate"
assert_has "UI-IFC-6" "$IFC" "reduce-motion setting on, animation is off"
assert_has "UI-IFC-7" "$IFC" "commonly accepted current solution"
assert_has "UI-IFC-8" "$IFC" "Room: one spacing scale, neither crowded nor sparse; the density is the project's choice, recorded in the Designer's project patterns and in the project's spacing tokens."
assert_lacks_re "UI-IFC-8 generous" "$IFC" 'generous'
assert_has "UI-IFC-8" "$IFC" "one or two typefaces"
assert_has "UI-IFC-8" "$IFC" "the accent for the primary action"
assert_has "UI-IFC-8" "$IFC" "An empty state tells the user what to do."
assert_has "UI-IFC-8" "$IFC" "looks finished, not recoloured"
assert_has "UI-IFC-9" "$IFC" "not a neutral template"
assert_has "UI-IFC-9" "$IFC" "two or three options go to the user"

# UI-IFC-10: index rows, and no pointer in the Designer skill (its core size budget has no room)
IDX="$UI/index.md"
grep -E '^\| designer \| interface\.md \|.*drawing a mockup' "$IDX" >/dev/null \
  || fail "UI-IFC-10 no designer row naming interface.md for drawing a mockup in index.md"
grep -E '^\| coder \| interface\.md \|.*(screen|interaction behaviour)' "$IDX" >/dev/null \
  || fail "UI-IFC-10 no coder row naming interface.md for screens and interaction behaviour in index.md"
if grep -q "interface.md" "$UI/roles/designer/SKILL.md"; then
  fail "UI-IFC-10 designer SKILL.md must not point to interface.md"
fi

# UI-IFC-11: exactly one A1 item in the review checklist, over the whole state matrix
REVIEW="$(awk '/^<!-- id: review-diff -->$/{on=1;next} /^<!-- id: /{on=0} on' "$UI/design.md")"
N_A1="$(printf '%s\n' "$REVIEW" | grep -c 'interface\.md#a1-stability' || true)"
[ "$N_A1" = "1" ] || fail "UI-IFC-11 expected one A1 item in review-diff, found $N_A1"
printf '%s\n' "$REVIEW" | grep -E 'interface\.md#a1-stability' | grep -q 'every state, every locale and every breakpoint' \
  || fail "UI-IFC-11 the A1 item does not span every state, locale and breakpoint"
printf '%s\n' "$REVIEW" | grep -E 'interface\.md#a1-stability' | grep -qF 'takes the place of the text already shown for that element' \
  || fail "UI-IFC-2 the A1 review item does not carry the take-the-place clause"
printf '%s\n' "$REVIEW" | grep -E 'interface\.md#a1-stability' | grep -qF 'each element has one reserved slot, sized for the longest single thing it can show, never for the sum of the things it can show' \
  || fail "UI-IFC-2 the A1 review item does not carry the one-slot-per-element clause"
printf '%s\n' "$REVIEW" | grep -E 'interface\.md#a1-stability' | grep -qF 'messages are written to fit the slot, and the slot does not grow to fit them' \
  || fail "UI-IFC-2 the A1 review item does not carry the messages-fit-the-slot clause"

# UI-IFC-12: A2..A8 are orientation, no finding
assert_has "UI-IFC-12" "$IFC" "A2 to A8 are orientation for the Designer"
assert_has "UI-IFC-12" "$IFC" "a Reviewer raises no finding against them"

# UI-IFC-13: no number, no narrow example, no framework
# The only digits allowed are the principle labels A1..A8 and the anchors a1-..a8-.
if sed -e 's/[Aa][1-8]//g' "$IFC" | grep -q '[0-9]'; then fail "UI-IFC-13 a digit besides the A1..A8 labels in $IFC"; fi
assert_lacks_re "UI-IFC-13 example" "$IFC" 'password|eye|build version|angular|react|\.css|\.tsx'

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT failure(s):$FAILURES" >&2
  exit 1
fi
echo "OK: ui-interface - eight principle anchors with the agreed wording, designer and coder index rows, no designer skill pointer, the single A1 review item over the state matrix, A2 to A8 as orientation, and no number or narrow example"
