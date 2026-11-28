#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for palette inheritance, `extends` (agent-core Task #1137; facts UI-PAL-4, UI-PAL-10..12,
# UI-LNK-9, UI-LNK-10, UI-LNK-11, UI-LNK-30..32, UI-AFF-14, UI-EST-2): the resolved contract printed by
# `ui-linkage.cjs map`, the findings of `check` (unknown or malformed base, cycle, a base pinned older or newer,
# a malformed spelling), the selection of `ui-affected.cjs` through the extensions of a changed element, and
# the estimate reading the resolved palette. The fixture palette is DS-INPUT, DS-FIELD-TEXT extends DS-INPUT@1 and
# DS-FIELD-NUMBER extends DS-FIELD-TEXT@1 (overriding the payload of the event `change`).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline.
#
# Usage: sh tests/ui-palette-extends.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LNK="$REPO_ROOT/stack/ui/tooling/ui-linkage.cjs"
AFF="$REPO_ROOT/stack/ui/tooling/ui-affected.cjs"
EST="$REPO_ROOT/stack/ui/tooling/ui-estimate.cjs"

for f in "$LNK" "$AFF" "$EST"; do
  [ -f "$f" ] || { echo "ERROR: $f not found" >&2; exit 1; }
done
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-palette-extends-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

. "$SCRIPT_DIR/lib/ui-fixture.sh"

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_contains() { case "$3" in *"$2"*) ;; *) fail "$1" "expected [$2] in [$3]" ;; esac; }
assert_lacks() { case "$3" in *"$2"*) fail "$1" "did not expect [$2] in [$3]" ;; *) ;; esac; }

# lnk <root> <command>: stdout and stderr into OUT, exit code into RC
lnk() { RC=0; OUT="$(node "$LNK" --root "$1" "$2" 2>&1)" || RC=$?; }

# derived <root> <ID> <version> <extends> <states-json> <extra-styles-json>: writes a derived spec with its own files
derived() {
  _l="$(printf '%s' "$2" | tr 'A-Z' 'a-z')"
  put "$1" "src/ui/base/controls/$_l/design/$_l.css" "/* styles */"
  put "$1" "src/ui/base/controls/$_l/design/samples/default.html" "<!-- sample -->"
  put "$1" "src/ui/base/controls/$_l/design/$_l.json" "{
  \"level\": \"base\", \"id\": \"$2\", \"version\": $3, \"extends\": \"$4\",
  \"sizes\": [\"large\"], \"variants\": [],
  \"states\": $5,
  \"events\": $6,
  \"textSlots\": [],
  \"styles\": [\"src/ui/base/controls/$_l/design/$_l.css\"]
}"
}

# the fixture: DS-INPUT <- DS-FIELD-TEXT <- DS-FIELD-NUMBER
new_tree() {
  R="$(new_root "$1")"
  put "$R" src/ui/base/controls/ds-input/design/ds-input.css "/* base */"
  put "$R" src/ui/base/controls/ds-input/design/samples/default.html "<!-- s -->"
  put "$R" src/ui/base/controls/ds-input/design/samples/error.html "<!-- s -->"
  put "$R" src/ui/base/controls/ds-input/design/ds-input.json '{
  "level": "base", "id": "DS-INPUT", "version": 1, "sizes": ["compact", "regular"], "variants": ["outlined"],
  "states": [
    { "name": "default", "sample": "src/ui/base/controls/ds-input/design/samples/default.html" },
    { "name": "error", "sample": "src/ui/base/controls/ds-input/design/samples/error.html" }
  ],
  "events": [{ "name": "change", "meaning": "the user changed the text", "payload": "value" }],
  "textSlots": [{ "name": "label", "purpose": "the caption" }],
  "styles": ["src/ui/base/controls/ds-input/design/ds-input.css"]
}'
  derived "$R" DS-FIELD-TEXT 1 "DS-INPUT@1" '[]' '[{ "name": "blur", "meaning": "the field lost focus" }]'
  derived "$R" DS-FIELD-NUMBER 1 "DS-FIELD-TEXT@1" '[{ "name": "default", "sample": "src/ui/base/controls/ds-field-number/design/samples/default.html" }]' '[{ "name": "change", "meaning": "the user changed the number", "payload": "number" }]'
  put "$R" src/input/input.tsx "// implements DS-INPUT@1
export const I = 1;"
  put "$R" src/text/text.tsx "// implements DS-FIELD-TEXT@1
export const T = 1;"
  put "$R" src/number/number.tsx "// implements DS-FIELD-NUMBER@1
export const N = 1;"
}

node_get() { node -e 'const m=JSON.parse(require("fs").readFileSync(0,"utf8"));process.stdout.write(JSON.stringify(eval(process.argv[1])))' "$1"; }

# ---- A: the map prints the resolved contract (UI-PAL-11, UI-LNK-10, UI-LNK-11, UI-LNK-32) ------------------
new_tree a-map
lnk "$R" map
assert_eq "UI-LNK-10 map exit for a palette with extends" "0" "$RC"
M="$OUT"
n() { printf '%s' "$M" | node_get "$1"; }
assert_eq "UI-LNK-32 the base entry has extends null and its direct extension" '[null,["DS-FIELD-TEXT"]]' "$(n 'm.elements["DS-INPUT"]' | node_get '[m.extends,m.derived]')"
assert_eq "UI-LNK-32 the middle entry names its base and its extension" '["DS-INPUT",["DS-FIELD-NUMBER"]]' "$(n 'm.elements["DS-FIELD-TEXT"]' | node_get '[m.extends,m.derived]')"
assert_eq "UI-LNK-32 the leaf entry has no extension" '["DS-FIELD-TEXT",[]]' "$(n 'm.elements["DS-FIELD-NUMBER"]' | node_get '[m.extends,m.derived]')"
assert_eq "UI-PAL-11 states of a derived element with no own state are the inherited ones, base order" '["default","error"]' "$(n 'm.elements["DS-FIELD-TEXT"].states.map(s=>s.name)' )"
assert_eq "UI-PAL-11 an own state replaces the inherited one of that name in place" '["default","error"]' "$(n 'm.elements["DS-FIELD-NUMBER"].states.map(s=>s.name)')"
assert_eq "UI-PAL-11 the replacing state carries the own sample" 'src/ui/base/controls/ds-field-number/design/samples/default.html' "$(n 'm.elements["DS-FIELD-NUMBER"].states[0].sample' | tr -d '"')"
assert_eq "UI-PAL-11 events: inherited change replaced in place (payload number), own blur appended" '[["change","number"],["blur",null]]' "$(n 'm.elements["DS-FIELD-NUMBER"].events.map(e=>[e.name,e.payload===undefined?null:e.payload])')"
assert_eq "UI-PAL-11 textSlots are inherited by name" '["label"]' "$(n 'm.elements["DS-FIELD-NUMBER"].textSlots.map(t=>t.name)')"
assert_eq "UI-PAL-11 styles: the base first, then the own, in cascade order" '["src/ui/base/controls/ds-input/design/ds-input.css","src/ui/base/controls/ds-field-text/design/ds-field-text.css","src/ui/base/controls/ds-field-number/design/ds-field-number.css"]' "$(n 'm.elements["DS-FIELD-NUMBER"].styles')"
assert_eq "UI-LNK-11 the entry of a derived element lists its own components only" '["src/number/number.tsx"]' "$(n 'm.elements["DS-FIELD-NUMBER"].components')"
R2="$(new_root a-plain)"
spec "$R2" DS-OTHER 1
PLAIN="$(node "$LNK" --root "$R2" map | node_get '[m.elements["DS-OTHER"].extends,m.elements["DS-OTHER"].derived,m.elements["DS-OTHER"].styles]')"
assert_eq "UI-LNK-32 an element that extends nothing and is extended by nothing" '[null,[],["src/ui/base/controls/ds-other/design/ds-other.css"]]' "$PLAIN"
lnk "$R" map
assert_eq "UI-LNK-10 equal trees give identical bytes with extends" "$M" "$OUT"

# ---- B: the findings of check -------------------------------------------------------------------
new_tree b-ok
lnk "$R" check
assert_eq "UI-LNK-31 pins equal to the base versions print nothing, exit" "0" "$RC"
assert_eq "UI-LNK-31 clean palette with extends" "ui-linkage: OK (3 elements, 3 components)" "$OUT"

new_tree b-nope
derived "$R" DS-FIELD-TEXT 1 "DS-NOPE@1" '[]' '[]'
lnk "$R" check
assert_eq "UI-LNK-30 an unknown base fails the check" "1" "$RC"
assert_contains "UI-LNK-30 the finding names both IDs" "UNKNOWN-BASE src/ui/base/controls/ds-field-text/design/ds-field-text.json: DS-FIELD-TEXT extends DS-NOPE@1" "$OUT"
lnk "$R" map
assert_eq "UI-LNK-10 map does not judge an unknown base: exit" "0" "$RC"

new_tree b-cycle
derived "$R" DS-INPUT 1 "DS-FIELD-NUMBER@1" '[{ "name": "default", "sample": "src/ui/base/controls/ds-input/design/samples/default.html" }]' '[]'
lnk "$R" check
assert_eq "UI-LNK-30 a cycle fails the check" "1" "$RC"
assert_contains "UI-LNK-30 the finding names the chain, from its smallest ID, once" "CYCLE DS-FIELD-NUMBER -> DS-FIELD-TEXT -> DS-INPUT -> DS-FIELD-NUMBER" "$OUT"
assert_eq "UI-LNK-30 one cycle is one line" "1" "$(printf '%s\n' "$OUT" | grep -c '^CYCLE')"

new_tree b-self
derived "$R" DS-FIELD-TEXT 1 "DS-FIELD-TEXT@1" '[]' '[]'
lnk "$R" check
assert_contains "UI-LNK-30 an element extending itself is a cycle" "CYCLE DS-FIELD-TEXT -> DS-FIELD-TEXT" "$OUT"

# the two-element cycle of the Oracle, alone and with a third element extending into it: one line either way
new_tree b-cycle2
derived "$R" DS-INPUT 1 "DS-FIELD-TEXT@1" '[{ "name": "default", "sample": "src/ui/base/controls/ds-input/design/samples/default.html" }]' '[]'
rm "$R/src/ui/base/controls/ds-field-number/design/ds-field-number.json" "$R/src/number/number.tsx"
lnk "$R" check
assert_eq "UI-LNK-30 a two-element cycle fails the check" "1" "$RC"
assert_eq "UI-LNK-30 the chain is named from its smallest ID, in one line" "CYCLE DS-FIELD-TEXT -> DS-INPUT -> DS-FIELD-TEXT: extends forms a cycle" "$(printf '%s
' "$OUT" | grep '^CYCLE')"
new_tree b-cycle2-tail
derived "$R" DS-INPUT 1 "DS-FIELD-TEXT@1" '[{ "name": "default", "sample": "src/ui/base/controls/ds-input/design/samples/default.html" }]' '[]'
lnk "$R" check
assert_eq "UI-LNK-30 an element extending into the two-element cycle adds no second CYCLE line" "CYCLE DS-FIELD-TEXT -> DS-INPUT -> DS-FIELD-TEXT: extends forms a cycle" "$(printf '%s
' "$OUT" | grep '^CYCLE')"

new_tree b-badbase
put "$R" src/ui/base/controls/ds-input/design/ds-input.json '{ "level": "base", "id": "DS-INPUT" }'
lnk "$R" check
assert_eq "UI-LNK-30 a malformed base fails the check" "1" "$RC"
assert_contains "UI-LNK-9 the malformed base reports its own line" "MALFORMED src/ui/base/controls/ds-input/design/ds-input.json:" "$OUT"
assert_contains "UI-LNK-30 the extending element gets the unknown-base finding naming both IDs" "UNKNOWN-BASE src/ui/base/controls/ds-field-text/design/ds-field-text.json: DS-FIELD-TEXT extends DS-INPUT@1" "$OUT"

new_tree b-debt
put "$R" src/ui/base/controls/ds-input/design/ds-input.json "$(sed 's/"version": 1/"version": 2/' "$R/src/ui/base/controls/ds-input/design/ds-input.json")"
put "$R" src/input/input.tsx "// implements DS-INPUT@2
export const I = 1;"
lnk "$R" check
assert_eq "UI-LNK-31 a base bump is a debt, not a failure: exit" "0" "$RC"
assert_contains "UI-LNK-31 the DEBT line names the derived element" "DEBT src/ui/base/controls/ds-field-text/design/ds-field-text.json: DS-FIELD-TEXT extends DS-INPUT@1, current version is 2" "$OUT"
assert_lacks "UI-LNK-31 only the direct extension is a debt" "DS-FIELD-NUMBER extends" "$OUT"
assert_contains "UI-LNK-8 the debt comes with the OK line" "ui-linkage: OK (3 elements, 3 components)" "$OUT"

new_tree b-newer
derived "$R" DS-FIELD-TEXT 1 "DS-INPUT@3" '[]' '[]'
lnk "$R" check
assert_eq "UI-LNK-31 a pin newer than the base fails: exit" "1" "$RC"
assert_contains "UI-LNK-31 the NEWER line" "NEWER src/ui/base/controls/ds-field-text/design/ds-field-text.json: DS-FIELD-TEXT extends DS-INPUT@3, current version is 1" "$OUT"

# malformed spellings of the pin and of the key
for bad in 'DS-INPUT@1.0' 'DS-INPUT@01' 'DS-INPUT@' 'DS-INPUT' 'ds-input@1' 'DS-INPUT@1 '; do
  new_tree "b-bad-$$"
  derived "$R" DS-FIELD-TEXT 1 "$bad" '[]' '[]'
  lnk "$R" check
  assert_eq "UI-LNK-31 extends [$bad] is malformed: exit" "1" "$RC"
  assert_contains "UI-LNK-31 extends [$bad] prints MALFORMED" "MALFORMED src/ui/base/controls/ds-field-text/design/ds-field-text.json: \"extends\"" "$OUT"
done
new_tree b-nonstring
put "$R" src/ui/base/controls/ds-field-text/design/ds-field-text.json "$(sed 's/"extends": "DS-INPUT@1"/"extends": 1/' "$R/src/ui/base/controls/ds-field-text/design/ds-field-text.json")"
lnk "$R" check
assert_contains "UI-PAL-10 a non-string extends is malformed" "MALFORMED src/ui/base/controls/ds-field-text/design/ds-field-text.json: \"extends\" must be a string" "$OUT"

# without extends the own states stay required; with it they may be empty (UI-PAL-4)
new_tree b-states
put "$R" src/ui/base/controls/ds-input/design/ds-input.json "$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));j.states=[];console.log(JSON.stringify(j))' "$R/src/ui/base/controls/ds-input/design/ds-input.json")"
lnk "$R" check
assert_contains "UI-PAL-4 empty own states without extends are malformed" 'MALFORMED src/ui/base/controls/ds-input/design/ds-input.json: "states" must not be empty' "$OUT"
new_tree b-other-key
put "$R" src/ui/base/controls/ds-input/design/ds-input.json "$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));j.note="x";console.log(JSON.stringify(j))' "$R/src/ui/base/controls/ds-input/design/ds-input.json")"
lnk "$R" check
assert_eq "UI-PAL-4 a key outside the nine is ignored" "ui-linkage: OK (3 elements, 3 components)" "$OUT"

# ---- C: state enumeration reads the own samples (UI-PAL-12) --------------------------------------
new_tree c-own
OWN="$(node -e '
const l = require(process.argv[1]);
const p = l.readPalette(process.argv[2]);
const out = {};
for (const [id, el] of p.elements) out[id] = { states: el.states.map((s) => s.name), own: el.ownStates.map((s) => s.name) };
process.stdout.write(JSON.stringify(out));
' "$LNK" "$R")"
assert_eq "UI-PAL-12 a derived element with no own state is enumerated through no base sample" '{"states":["default","error"],"own":[]}' "$(printf '%s' "$OWN" | node_get 'm["DS-FIELD-TEXT"]')"
assert_eq "UI-PAL-12 an own state is enumerated, an inherited one is not" '{"states":["default","error"],"own":["default"]}' "$(printf '%s' "$OWN" | node_get 'm["DS-FIELD-NUMBER"]')"
assert_eq "UI-PAL-12 an element with no base is enumerated as before" '{"states":["default","error"],"own":["default","error"]}' "$(printf '%s' "$OWN" | node_get 'm["DS-INPUT"]')"

# ---- D: ui-affected (UI-AFF-14) ---------------------------------------------------------------------
G() {
  _gr="$1"; shift
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    git -C "$_gr" -c core.autocrlf=false "$@"
}
aff_after() { # <file to change>: lists the components selected after changing it
  new_tree "d-$$"
  G "$R" init -q
  G "$R" add -A
  G "$R" commit -q -m base
  G "$R" tag base
  # a trailing newline changes the file and keeps a JSON spec valid
  printf '\n' >> "$R/$1"
  G "$R" add -A
  G "$R" commit -q -m change
  RC=0
  OUT="$(node "$AFF" --root "$R" --target base 2>&1)" || RC=$?
}
aff_after src/ui/base/controls/ds-input/design/ds-input.css
assert_eq "UI-AFF-14 a changed base stylesheet selects the components of the base and of every extension, transitively" "components
src/input/input.tsx
src/number/number.tsx
src/text/text.tsx" "$OUT"
aff_after src/ui/base/controls/ds-field-text/design/ds-field-text.json
assert_eq "UI-AFF-14 a changed middle spec selects itself and its extensions, not its base" "components
src/number/number.tsx
src/text/text.tsx" "$OUT"
aff_after src/ui/base/controls/ds-field-number/design/ds-field-number.css
assert_eq "UI-AFF-14 a changed leaf stylesheet selects the leaf only" "components
src/number/number.tsx" "$OUT"
aff_after src/ui/base/controls/ds-input/design/ds-input.json
assert_eq "UI-AFF-14 a changed base spec selects the extensions too" "components
src/input/input.tsx
src/number/number.tsx
src/text/text.tsx" "$OUT"

# an older map without `derived` is read as having no extension
node "$LNK" --root "$R" map | node -e 'const m=JSON.parse(require("fs").readFileSync(0,"utf8"));for(const e of Object.values(m.elements))delete e.derived;process.stdout.write(JSON.stringify(m))' > "$WORK_DIR/old-map.json"
RC=0
OUT="$(node "$AFF" --root "$R" --target base --map "$WORK_DIR/old-map.json" 2>&1)" || RC=$?
assert_eq "UI-AFF-24 a map file with no derived key is accepted" "0" "$RC"
assert_eq "UI-AFF-24 an element without derived has no extension: only its own components are seeded" "components
src/input/input.tsx" "$OUT"
node "$LNK" --root "$R" map | node -e 'const m=JSON.parse(require("fs").readFileSync(0,"utf8"));m.elements["DS-INPUT"].derived="DS-FIELD-TEXT";process.stdout.write(JSON.stringify(m))' > "$WORK_DIR/bad-map.json"
RC=0
OUT="$(node "$AFF" --root "$R" --target base --map "$WORK_DIR/bad-map.json" 2>&1)" || RC=$?
assert_eq "UI-AFF-24 a derived that is not an array is an invalid map file: usage error, exit" "2" "$RC"
assert_contains "UI-AFF-24 the refusal names the element" 'element "DS-INPUT": "derived" must be an array of element IDs' "$OUT"

# ---- E: ui-estimate (UI-EST-2) --------------------------------------------------------------------------
new_tree e-est
put "$R" mock/index.html '<input data-ds="DS-FIELD-NUMBER@1"><input data-ds="DS-FIELD-TEXT@1" data-ds-change="adds size xl">'
RC=0
OUT="$(node "$EST" --root "$R" mock 2>&1)" || RC=$?
assert_eq "UI-EST-2 a tagged instance of a derived element is judged against the palette: exit" "0" "$RC"
assert_contains "UI-EST-2 the derived element is reused at its own version" "REUSED base DS-FIELD-NUMBER@1 x1" "$OUT"
assert_contains "UI-EST-2 a change on the derived element is an extension of it" "EXTENDED base DS-FIELD-TEXT@1 x1: adds size xl" "$OUT"
put "$R" mock/index.html '<input data-ds="DS-FIELD-NUMBER@2">'
RC=0
OUT="$(node "$EST" --root "$R" mock 2>&1)" || RC=$?
assert_contains "UI-EST-2 a tag at another version of a derived element is STALE" "STALE mock/index.html:1: DS-FIELD-NUMBER@2 tagged, current version is 1" "$OUT"

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT failure(s):$FAILURES" >&2
  exit 1
fi
echo "OK: ui-palette-extends - the resolved contract in the map (inherited, overridden and appended entries, cascade-ordered styles, extends/derived keys), the findings of check (unknown or malformed base, cycle, DEBT/NEWER pin, malformed spelling, optional own states), the own-sample state enumeration, the selection through extensions in ui-affected, and the estimate on a derived element"
