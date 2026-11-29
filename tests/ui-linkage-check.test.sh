#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for `stack/ui/tooling/ui-linkage.cjs check` and the palette element format it
# enforces (agent-core Task #923; facts UI-LNK-1..9, UI-LNK-27, UI-LNK-28 and UI-PAL-1..9). Fixture projects are built in a
# scratch directory (tests/lib/ui-fixture.sh); the script runs against its WORKING-TREE copy.
#
#   A — in step: a clean tree prints the OK line (TS/Angular and React Native declaration styles).
#   B — DEBT (older), NEWER, UNKNOWN, UNIMPLEMENTED (only on request), all reported, sorted.
#   C — what is scanned: skipped directories and file kinds, comment-only declarations, several
#       declarations per file, an absent palette or components directory.
#   D — MALFORMED specs, one table row per broken rule, and no second verdict for their elements.
#   F — near-miss declarations: NEAR-MISS verdict, exit 1, never a component, map unaffected.
#   G — DEBT (older, exit 0), NEWER (exit 1), STALE for a non-canonical token, mixed sort order.
#   E — config keys and usage errors (exit 2).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-linkage-check.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
UI="$REPO_ROOT/stack/ui/tooling/ui-linkage.cjs"

[ -f "$UI" ] || { echo "ERROR: ui-linkage.cjs not found at $UI" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-linkage-check-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

. "$SCRIPT_DIR/lib/ui-fixture.sh"

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $2" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output unexpectedly has [$3]: $2" ;; *) ;; esac; }

# run <root> <args...>: sets OUT (stdout+stderr) and RC
run() {
  _root="$1"; shift
  RC=0
  OUT="$(node "$UI" --root "$_root" "$@" 2>&1)" || RC=$?
}

NL='
'

# ---- A: in step -------------------------------------------------------------------
R="$(new_root a-ok)"
spec "$R" DS-FIELD-TEXT 3
spec "$R" DS-BUTTON 1
put "$R" src/field/field-text.component.ts "import { Component } from '@angular/core';
// implements DS-FIELD-TEXT@3
export class FieldTextComponent implements OnInit {}"
put "$R" src/button/Button.tsx "/* implements DS-BUTTON@1 */
export const Button = () => null;"
put "$R" src/button/Button2.tsx "/**
 * implements DS-BUTTON@1
 */
export const Button2 = () => null;"
run "$R" check
assert_eq "UI-LNK-8 in-step exit" "0" "$RC"
assert_eq "UI-LNK-8 in-step prints exactly one OK line" "ui-linkage: OK (2 elements, 3 components)" "$OUT"
assert_eq "UI-LNK-3 the same syntax declares in Angular and React Native sources" "0" "$RC"

# ---- B: STALE / UNKNOWN / UNIMPLEMENTED ----------------------------------------------
R="$(new_root b-findings)"
spec "$R" DS-FIELD-TEXT 3
spec "$R" DS-BUTTON 2
spec "$R" DS-CHIP 1
put "$R" src/old.ts "// implements DS-FIELD-TEXT@2"
put "$R" src/newer.ts "// implements DS-BUTTON@5"
put "$R" src/ok.ts "// implements DS-BUTTON@2"
put "$R" src/ghost.ts "// implements DS-GHOST@1"
run "$R" check
assert_eq "UI-LNK-28 a newer declaration fails the check" "1" "$RC"
EXPECT="DEBT src/old.ts: DS-FIELD-TEXT@2 declared, current version is 3${NL}NEWER src/newer.ts: DS-BUTTON@5 declared, current version is 2${NL}UNKNOWN src/ghost.ts: DS-GHOST@1 names no palette element"
assert_eq "UI-LNK-27 UI-LNK-28 UI-LNK-6 UI-LNK-8 every finding and debt line printed, none skipped, sorted in byte order, unimplemented silent by default" "$EXPECT" "$OUT"

put "$R" .claude/ui-linkage.json '{ "requireAllImplemented": true }'
run "$R" check
assert_has "UI-LNK-7 UI-LNK-1 requireAllImplemented reports an element nobody declares" "$OUT" "UNIMPLEMENTED DS-CHIP: no component declares it"
assert_lacks "UI-LNK-7 an element declared at a stale version counts as implemented" "$OUT" "UNIMPLEMENTED DS-FIELD-TEXT"
assert_eq "UI-LNK-7 UNIMPLEMENTED fails the check" "1" "$RC"

R="$(new_root b-unimpl-only)"
spec "$R" DS-CHIP 1
run "$R" check
assert_eq "UI-LNK-7 default: an unimplemented element is not reported" "ui-linkage: OK (1 elements, 0 components)" "$OUT"
put "$R" .claude/ui-linkage.json '{ "requireAllImplemented": false }'
run "$R" check
assert_eq "UI-LNK-7 explicit false: still silent" "0" "$RC"

# ---- C: what is scanned --------------------------------------------------------------
R="$(new_root c-scan)"
spec "$R" DS-A 1
put "$R" src/node_modules/lib/x.ts "// implements DS-GHOST@1"
put "$R" src/x.spec.ts "// implements DS-GHOST@1"
put "$R" src/x.test.tsx "// implements DS-GHOST@1"
put "$R" src/x.stories.tsx "// implements DS-GHOST@1"
put "$R" src/readme.md "// implements DS-GHOST@1"
put "$R" src/style.css "// implements DS-GHOST@1"
put "$R" src/code.ts "const s = 'implements DS-GHOST@1';
export class K implements DS-GHOST@1 {}"
put "$R" src/multi.js "// implements DS-A@1
// implements DS-A@1
/* implements DS-GHOST@4 */"
put "$R" other/deep/c.jsx "// implements DS-A@1"
run "$R" check
assert_eq "UI-LNK-4 UI-LNK-3 only comment declarations in scanned files count; the default scan root is src" "UNKNOWN src/multi.js: DS-GHOST@4 names no palette element" "$OUT"
put "$R" .claude/ui-linkage.json '{ "components": ["other", "src/missing"] }'
run "$R" check
assert_eq "UI-LNK-1 UI-LNK-4 components directories are configurable; an absent one is an empty scan" "ui-linkage: OK (1 elements, 1 components)" "$OUT"

R="$(new_root c-empty)"
run "$R" check
assert_eq "UI-LNK-8 absent palette and no declarations" "ui-linkage: OK (0 elements, 0 components)" "$OUT"
put "$R" src/a.ts "// implements DS-A@1"
run "$R" check
assert_eq "UI-LNK-6 absent palette is empty: a declaration is UNKNOWN" "UNKNOWN src/a.ts: DS-A@1 names no palette element" "$OUT"

R="$(new_root c-multi)"
spec "$R" DS-A 2
put "$R" src/m.ts "// implements DS-A@1
// implements DS-A@2
// implements DS-B@1"
run "$R" check
EXPECT="DEBT src/m.ts: DS-A@1 declared, current version is 2${NL}UNKNOWN src/m.ts: DS-B@1 names no palette element"
assert_eq "UI-LNK-3 several declarations in one file, each judged on its own" "$EXPECT" "$OUT"

R="$(new_root c-spelling)"
spec "$R" DS-A 3
put "$R" src/frac.ts "// implements DS-A@3.1"
put "$R" src/zero.ts "// implements DS-A@03"
put "$R" src/ghost.ts "// implements DS-G@3.1"
put "$R" src/sentence.ts "// done: implements DS-A@3."
run "$R" check
EXPECT="STALE src/frac.ts: DS-A@3.1 declared, current version is 3${NL}STALE src/zero.ts: DS-A@03 declared, current version is 3${NL}UNKNOWN src/ghost.ts: DS-G@3.1 names no palette element"
assert_eq "UI-LNK-3 UI-LNK-5 a version spelled @3.1 or @03 is never read as @3: it is reported, not green; a sentence-ending period is no fraction" "$EXPECT" "$OUT"

# Version spellings, table-driven: the token ends only at whitespace, minus trailing sentence or
# comment punctuation; anything else stays part of the token and can only go red, never be truncated
# to its integer prefix. Rows: <text after "@"> | <token the finding must show>
R="$(new_root c-suffix)"
spec "$R" DS-A 3
n=0
EXPECT=""
while IFS='|' read -r raw tok; do
  n=$((n + 1)); f="$(printf 'b%02d' "$n")"
  put "$R" "src/$f.ts" "// implements DS-A@$raw"
  line="STALE src/$f.ts: DS-A@$tok declared, current version is 3"
  EXPECT="${EXPECT:+$EXPECT$NL}$line"
done <<'EOF'
3.1|3.1
3.1x|3.1x
3.x|3.x
3.1_|3.1_
3x|3x
3_|3_
3-1|3-1
3+1|3+1
3/x|3/x
3.1.2|3.1.2
3.1.|3.1
03|03
x|x
EOF
for ok in '3' '3.' '3,' '3;' '3:' '3)' "3'" '3.)' '3.,'; do
  put "$R" "src/ok-$(printf '%s' "$ok" | tr -c 'A-Za-z0-9' 'x').ts" "// implements DS-A@$ok"
done
put "$R" src/ok-block.ts "/* implements DS-A@3*/"
put "$R" src/ok-block2.ts "/* implements DS-A@3 */"
put "$R" src/ok-tail.ts "// implements DS-A@3 and more words 3.1x"
run "$R" check
assert_eq "UI-LNK-16 UI-LNK-3 UI-LNK-5 no suffix shape of a version is truncated to its integer prefix (@3.1x @3.x @3.1_ @3x @3_ @3-1 @3+1 @3/x @3.1.2 @3.1. @03 @x all fail with the token as written); sentence and block-comment endings (@3. @3, @3; @3: @3) @3*/) stay green" "$EXPECT" "$OUT"

# ---- D: MALFORMED --------------------------------------------------------------------
# The passport of DS-A lies in the entity folder src/ui/base/controls/ds-a (UI-STP-1, UI-STR-16); the file is
# named after the folder, and `id` is a key inside it (UI-PAL-1).
PA="src/ui/base/controls/ds-a"
PP="$PA/design/ds-a.json"
# body: a complete valid passport of DS-A with any key replaced (V_<key>=<raw json>) or omitted (V_<key>=__omit__)
body() {
  _out=""
  _add() {
    eval "_val=\${V_$1-\$2}"
    [ "$_val" = "__omit__" ] && return 0
    _out="${_out:+$_out,}\"$1\":$_val"
  }
  _add level '"base"'
  _add id '"DS-A"'
  _add version 3
  _add sizes '["compact","regular"]'
  _add variants '[]'
  _add states "[{\"name\":\"default\",\"sample\":\"$PA/design/samples/default.html\"}]"
  _add events '[{"name":"change","meaning":"the user changed the text","payload":"value"}]'
  _add textSlots '[{"name":"label","purpose":"the caption"}]'
  _add styles "[\"$PA/design/ds-a.css\"]"
  printf '{%s}' "$_out"
}
# mal <label> <json text> <fact IDs> [named]: the passport must come back as MALFORMED and fail the check; with
# `named` its `id` is still readable, so the declaration naming it gets no second verdict. Without it the ID of the
# element is not readable from the passport (not JSON, no `id`, a bad `id`), so the passport cannot stand for one.
mal() {
  R="$(new_root "d-$1")"
  put "$R" "$PA/design/ds-a.css" "x"
  put "$R" "$PA/design/samples/default.html" "x"
  put "$R" "$PP" "$2"
  put "$R" src/c.ts "// implements DS-A@3"
  run "$R" check
  assert_eq "$3 [$1] exit" "1" "$RC"
  assert_has "$3 [$1] reported as MALFORMED" "$OUT" "MALFORMED $PP: "
  if [ "${4:-}" = "named" ]; then
    assert_lacks "$3 [$1] the element gets no second verdict" "$OUT" "STALE"
    assert_lacks "$3 [$1] the element gets no second verdict (unknown)" "$OUT" "UNKNOWN"
  else
    # UI-LNK-9: a passport whose ID is not readable names no element, so its declaration is also UNKNOWN
    assert_has "$3 [$1] a declaration of the unreadable ID is also UNKNOWN" "$OUT" "UNKNOWN src/c.ts: DS-A@3 names no palette element"
  fi
}

R="$(new_root d-valid)"
put "$R" "$PA/design/ds-a.css" "x"
put "$R" "$PA/design/samples/default.html" "x"
put "$R" "$PP" "$(body)"
put "$R" src/c.ts "// implements DS-A@3"
run "$R" check
assert_eq "UI-PAL-1 UI-PAL-4 UI-STP-4 the baseline passport of this table is valid" "ui-linkage: OK (1 elements, 1 components)" "$OUT"

R="$(new_root d-extra)"
put "$R" "$PA/design/ds-a.css" "x"
put "$R" "$PA/design/samples/default.html" "x"
put "$R" "$PP" "$(body | sed 's/}$/,"notes":{"owner":"design"}}/')"
put "$R" "$PA/design/README.txt" "not a passport"
put "$R" "$PA/design/other.json" "{ not read"
put "$R" design/ds-b.json "{ not read: the design folder of the root is no entity"
put "$R" src/ui/base/controls/loose/design/other.json "{ not read: no passport of the folder name"
run "$R" check
assert_eq "UI-PAL-4 a key outside the nine is ignored; UI-ENT-1 only design/<folder name>.json of an entity folder is a passport" "ui-linkage: OK (1 elements, 0 components)" "$OUT"

mal not-json '{ "id": ' "UI-LNK-9"
mal not-object '[]' "UI-LNK-9"
for k in level id version sizes variants states events textSlots styles; do
  case "$k" in id) named="" ;; *) named="named" ;; esac
  mal "missing-$k" "$(eval "V_$k=__omit__; body")" "UI-PAL-4 UI-STP-2" "$named"
done
mal level-other-than-path "$(V_level='"block"' body)" "UI-LNK-9 UI-ENT-5 UI-STR-16" named
mal level-screen-on-base-path "$(V_level='"screen"' body)" "UI-LNK-9 UI-ENT-5 UI-STR-16" named
mal level-layout-on-base-path "$(V_level='"layout"' body)" "UI-LNK-9 UI-ENT-5 UI-STR-16" named
mal level-unknown "$(V_level='"widget"' body)" "UI-LNK-9 UI-ENT-5 UI-STP-2" named
mal level-not-string "$(V_level='1' body)" "UI-LNK-9 UI-ENT-5 UI-STP-2" named
mal id-lowercase "$(V_id='"ds-a"' body)" "UI-PAL-2"
mal id-bad-segment "$(V_id='"DS--A"' body)" "UI-PAL-2"
mal id-not-string "$(V_id='7' body)" "UI-PAL-2"
mal version-zero "$(V_version=0 body)" "UI-PAL-3" named
mal version-negative "$(V_version=-1 body)" "UI-PAL-3" named
mal version-fraction "$(V_version=3.0 body)" "UI-PAL-3" named
mal version-exponent "$(V_version=3e0 body)" "UI-PAL-3" named
mal version-string "$(V_version='"3"' body)" "UI-PAL-3" named
mal sizes-uppercase "$(V_sizes='["Big"]' body)" "UI-PAL-5" named
mal sizes-duplicate "$(V_sizes='["big","big"]' body)" "UI-PAL-5" named
mal sizes-not-array "$(V_sizes='"big"' body)" "UI-PAL-5" named
mal variants-not-string "$(V_variants='[1]' body)" "UI-PAL-5" named
mal states-empty "$(V_states='[]' body)" "UI-PAL-6" named
mal states-no-sample "$(V_states='[{"name":"default"}]' body)" "UI-PAL-6" named
mal states-duplicate "$(V_states="[{\"name\":\"default\",\"sample\":\"$PA/design/samples/default.html\"},{\"name\":\"default\",\"sample\":\"$PA/design/samples/default.html\"}]" body)" "UI-PAL-6" named
mal states-bad-name "$(V_states="[{\"name\":\"Hover\",\"sample\":\"$PA/design/samples/default.html\"}]" body)" "UI-PAL-6" named
mal events-no-meaning "$(V_events='[{"name":"change"}]' body)" "UI-PAL-7" named
mal events-empty-meaning "$(V_events='[{"name":"change","meaning":"  "}]' body)" "UI-PAL-7" named
mal events-duplicate "$(V_events='[{"name":"c","meaning":"m"},{"name":"c","meaning":"m"}]' body)" "UI-PAL-7" named
mal events-payload-type "$(V_events='[{"name":"c","meaning":"m","payload":3}]' body)" "UI-PAL-7" named
mal slots-no-purpose "$(V_textSlots='[{"name":"label"}]' body)" "UI-PAL-8" named
mal slots-duplicate "$(V_textSlots='[{"name":"l","purpose":"p"},{"name":"l","purpose":"p"}]' body)" "UI-PAL-8" named
mal styles-empty "$(V_styles='[]' body)" "UI-PAL-9" named
mal styles-missing-file "$(V_styles="[\"$PA/design/none.css\"]" body)" "UI-PAL-9" named
mal styles-directory "$(V_styles="[\"$PA/design\"]" body)" "UI-PAL-9" named
mal styles-escape "$(V_styles='["../outside.css"]' body)" "UI-PAL-9" named
mal styles-absolute "$(V_styles='["/etc/hostname"]' body)" "UI-PAL-9" named
mal styles-backslash "$(V_styles='["src\\ui\\base\\controls\\ds-a\\design\\ds-a.css"]' body)" "UI-PAL-9" named
mal sample-missing-file "$(V_states="[{\"name\":\"default\",\"sample\":\"$PA/design/samples/none.html\"}]" body)" "UI-PAL-9" named

# a block passport needs `builtFrom`, which may be empty (UI-STP-5, UI-STR-18); a base passport has none to need (UI-STP-8: an unlisted key is ignored)
R="$(new_root d-block)"
block_spec "$R" DS-FORM 1 '["DS-A"]'
spec "$R" DS-A 1
run "$R" check
assert_eq "UI-STP-5 a valid block passport is an element" "ui-linkage: OK (2 elements, 0 components)" "$OUT"
put "$R" "$(bpass DS-FORM)" "$(sed 's/"builtFrom": \["DS-A"\],//' "$R/$(bpass DS-FORM)")"
run "$R" check
assert_eq "UI-STP-5 a block passport without builtFrom is malformed: exit" "1" "$RC"
assert_has "UI-STP-5 the MALFORMED line names the block passport and the key" "$OUT" "MALFORMED $(bpass DS-FORM): missing required key \"builtFrom\""
put "$R" "$(bpass DS-FORM)" "$(sed 's/"level": "block"/"level": "block", "builtFrom": []/' "$R/$(bpass DS-FORM)")"
run "$R" check
assert_eq "UI-STP-5 UI-STR-18 an empty builtFrom is a valid layout block: exit" "0" "$RC"
assert_eq "UI-STP-5 UI-STR-18 an empty builtFrom is no finding" "ui-linkage: OK (2 elements, 0 components)" "$OUT"
# the list stays a list of unique IDs of other entities (UI-STP-5)
put "$R" "$(bpass DS-FORM)" "$(sed 's/"builtFrom": \[\]/"builtFrom": ["DS-FORM"]/' "$R/$(bpass DS-FORM)")"
run "$R" check
assert_has "UI-STP-5 a builtFrom naming the block's own ID is still malformed" "$OUT" "MALFORMED $(bpass DS-FORM): \"builtFrom\" entry \"DS-FORM\" is the passport's own ID"

# two passports with one ID are both malformed (UI-PAL-1)
R="$(new_root d-dup)"
spec "$R" DS-A 1
put "$R" src/ui/base/controls/copy/design/copy.css "x"
put "$R" src/ui/base/controls/copy/design/samples/default.html "x"
put "$R" src/ui/base/controls/copy/design/copy.json "$(sed -e 's#controls/ds-a/design/ds-a.css#controls/copy/design/copy.css#' -e 's#controls/ds-a/design/samples#controls/copy/design/samples#' "$R/$(epass DS-A)")"
put "$R" src/a.ts "// implements DS-A@1"
run "$R" check
assert_eq "UI-PAL-1 two passports carrying one ID fail the check" "1" "$RC"
assert_has "UI-PAL-1 the first passport is MALFORMED" "$OUT" "MALFORMED src/ui/base/controls/copy/design/copy.json: \"id\" DS-A is also the ID of $(epass DS-A)"
assert_has "UI-PAL-1 the second passport is MALFORMED" "$OUT" "MALFORMED $(epass DS-A): \"id\" DS-A is also the ID of src/ui/base/controls/copy/design/copy.json"
assert_lacks "UI-LNK-9 a declaration naming the duplicated ID gets no second verdict" "$OUT" "UNKNOWN"

# A malformed spec fails the check even with nothing declared, and does not hide the other findings.
R="$(new_root d-mixed)"
spec "$R" DS-OK 1
put "$R" "$(edir DS-BAD)/design/ds-bad.json" '{ "level": "base", "id": "DS-BAD" }'
put "$R" src/s.ts "// implements DS-OK@9
// implements DS-BAD@1"
run "$R" check
EXPECT="MALFORMED $(epass DS-BAD): missing required key \"version\"${NL}NEWER src/s.ts: DS-OK@9 declared, current version is 1"
assert_eq "UI-LNK-9 UI-LNK-8 MALFORMED sorts among the other findings; DS-BAD gets no UNKNOWN" "$EXPECT" "$OUT"

# ---- F: near-miss declarations (UI-LNK-23, UI-LNK-24) ---------------------------------------
# Each row is a near-miss: NEAR-MISS <path>:<line>: <text as written, trimmed>.
R="$(new_root f-near)"
spec "$R" DS-A 3
n=0
EXPECT=""
while IFS= read -r txt; do
  n=$((n + 1)); f="$(printf 'n%02d' "$n")"
  put "$R" "src/$f.ts" "const x = 1;
   $txt   "
  EXPECT="${EXPECT:+$EXPECT$NL}NEAR-MISS src/$f.ts:2: $txt"
done <<'EOF2'
// implements DS-A @3
// implements ds-a@3
// implements DS-a@3
// implements DS-A
// implements DS-A@
/* implements DS-A@ */
/* implements DS-A@*/
// implements DS-A@.
// implements DS-A@,
// implements DS-A@;
// implements DS-A@)
// implements DS-A@:
// implements DS-A-@3
// Implements DS-A@3
// IMPLEMENTS ds-a@3
/* implements DS-A @3 */
* implements ds-a@3
EOF2
run "$R" check
assert_eq "UI-LNK-16 UI-LNK-23 UI-LNK-24 UI-LNK-25 every near-miss shape (space before @, lowercase ID, mixed-case ID, no version, bare @ also before a comment closer or punctuation, trailing hyphen, keyword not lowercase) prints NEAR-MISS <path>:<line>: <text> and fails the check, none skipped, sorted" "$EXPECT" "$OUT"
assert_eq "UI-LNK-24 a near-miss fails the check (exit 1)" "1" "$RC"
RC=0; OUT="$(node "$UI" --root "$R" map 2>&1)" || RC=$?
assert_eq "UI-LNK-24 map ignores a near-miss: exit 0" "0" "$RC"
assert_lacks "UI-LNK-24 map prints no NEAR-MISS line" "$OUT" "NEAR-MISS"
assert_has "UI-LNK-24 a file whose only declaration-like text is a near-miss is no component" "$OUT" '"components": {}'

# never a near-miss
R="$(new_root f-fine)"
spec "$R" DS-A 3
put "$R" src/ok1.ts "// implements DS-A@3"
put "$R" src/ok2.ts "// implements DS-A@3x
// this implements the design
// implements the DS-A contract
// implements DS
// uses DS-A@3
// see ds-a
// reimplements ds-a@3
// implements"
put "$R" src/ok3.ts "export class Foo implements ds-a {}
class Bar implements DS-A @3 {}"
run "$R" check
assert_eq "UI-LNK-23 UI-LNK-26 a valid declaration (also with a bad version), an ordinary comment, a non-DS operand, no keyword, a longer word and the class keyword in code are no near-miss (only the STALE of @3x remains)" "STALE src/ok2.ts: DS-A@3x declared, current version is 3" "$OUT"

# a line with a valid declaration yields none; a good declaration elsewhere keeps the file a component
R="$(new_root f-mixed)"
spec "$R" DS-A 3
put "$R" src/m.ts "// implements DS-A@3
// implements ds-a@3
// implements DS-A@3 and implements ds-a@3"
run "$R" check
assert_eq "UI-LNK-23 UI-LNK-24 UI-LNK-26 a line with a valid declaration is never a near-miss; a near-miss in a component is reported once" "NEAR-MISS src/m.ts:2: // implements ds-a@3" "$OUT"
RC=0; OUT="$(node "$UI" --root "$R" map 2>&1)" || RC=$?
assert_has "UI-LNK-24 a file with a valid declaration stays a component" "$OUT" '"src/m.ts"'
assert_has "UI-LNK-24 and its implements is unchanged" "$OUT" '"DS-A": 3'

# ordered with the other findings by byte order; CRLF files report the same line numbers
R="$(new_root f-order)"
spec "$R" DS-A 3
put "$R" src/a.ts "// implements DS-A@2"
put "$R" src/b.ts "// implements DS-B@1"
printf '// c\r\n// implements ds-a@3\r\n' > "$R/src/c.ts"
run "$R" check
assert_eq "UI-LNK-24 near-misses are ordered with DEBT and UNKNOWN by UI-LNK-8 (CRLF line numbers count)" "DEBT src/a.ts: DS-A@2 declared, current version is 3${NL}NEAR-MISS src/c.ts:2: // implements ds-a@3${NL}UNKNOWN src/b.ts: DS-B@1 names no palette element" "$OUT"

# ---- G: older declared version is a debt line, newer one a failure (UI-LNK-27, UI-LNK-28) ---
# An older canonical integer is DEBT and never changes the exit status; a newer one is NEWER and fails;
# a token that cannot be ordered stays STALE and fails.
R="$(new_root g-debt)"
spec "$R" DS-A 3
put "$R" src/old.ts "// implements DS-A@2"
run "$R" check
assert_eq "UI-LNK-27 an older declared version leaves the exit status at 0" "0" "$RC"
EXPECT="DEBT src/old.ts: DS-A@2 declared, current version is 3${NL}ui-linkage: OK (1 elements, 1 components)"
assert_eq "UI-LNK-27 UI-LNK-8 only debt lines: the DEBT line, then the usual OK line as the last line" "$EXPECT" "$OUT"

# every debt is reported, sorted; versions are ordered as numbers, not as text (9 < 10)
R="$(new_root g-debt-many)"
spec "$R" DS-A 10
spec "$R" DS-B 2
put "$R" src/m.ts "// implements DS-A@9
// implements DS-B@1
// implements DS-A@0"
put "$R" src/a.ts "// implements DS-A@2"
put "$R" src/ok.ts "// implements DS-A@10"
run "$R" check
EXPECT="DEBT src/a.ts: DS-A@2 declared, current version is 10${NL}DEBT src/m.ts: DS-A@0 declared, current version is 10${NL}DEBT src/m.ts: DS-A@9 declared, current version is 10${NL}DEBT src/m.ts: DS-B@1 declared, current version is 2${NL}ui-linkage: OK (2 elements, 3 components)"
assert_eq "UI-LNK-27 UI-LNK-8 every debt line is printed, none skipped, sorted in byte order, the OK line last; 9 is older than 10" "$EXPECT" "$OUT"
assert_eq "UI-LNK-27 several debt lines still exit 0" "0" "$RC"
RC=0; OUT="$(node "$UI" --root "$R" map 2>&1)" || RC=$?
assert_eq "UI-LNK-10 map is unaffected by debt lines: exit 0" "0" "$RC"

R="$(new_root g-newer)"
spec "$R" DS-A 3
put "$R" src/new.ts "// implements DS-A@5"
put "$R" src/big.ts "// implements DS-A@99999999999999999999"
run "$R" check
assert_eq "UI-LNK-28 a newer declared version fails the check" "1" "$RC"
EXPECT="NEWER src/big.ts: DS-A@99999999999999999999 declared, current version is 3${NL}NEWER src/new.ts: DS-A@5 declared, current version is 3"
assert_eq "UI-LNK-28 UI-LNK-8 a NEWER line per declaration, no OK line, no STALE" "$EXPECT" "$OUT"

# a token that cannot be ordered stays STALE and fails, next to a debt line
R="$(new_root g-noncanon)"
spec "$R" DS-A 3
put "$R" src/frac.ts "// implements DS-A@3.1"
put "$R" src/zero.ts "// implements DS-A@03"
put "$R" src/old.ts "// implements DS-A@1"
put "$R" src/sentence.ts "// done: implements DS-A@2."
run "$R" check
assert_eq "UI-LNK-5 UI-LNK-16 a non-canonical token fails the check even when other lines are debt" "1" "$RC"
EXPECT="DEBT src/old.ts: DS-A@1 declared, current version is 3${NL}DEBT src/sentence.ts: DS-A@2 declared, current version is 3${NL}STALE src/frac.ts: DS-A@3.1 declared, current version is 3${NL}STALE src/zero.ts: DS-A@03 declared, current version is 3"
assert_eq "UI-LNK-5 UI-LNK-16 UI-LNK-27 UI-LNK-29 @3.1 and @03 stay STALE (never DEBT or NEWER); a sentence period is not part of the token (@2. is the debt 2); no OK line with a failure" "$EXPECT" "$OUT"

# mixed: every kind sorted together in byte order, a failure means no OK line
R="$(new_root g-mixed)"
spec "$R" DS-A 3
put "$R" "$(edir DS-BAD)/design/ds-bad.json" '{ "level": "base", "id": "DS-BAD" }'
put "$R" src/d.ts "// implements DS-A@1"
put "$R" src/n.ts "// implements DS-A@4"
put "$R" src/s.ts "// implements DS-A@3x"
put "$R" src/u.ts "// implements DS-U@1"
put "$R" src/m.ts "// implements ds-a@3"
run "$R" check
assert_eq "UI-LNK-8 UI-LNK-27 UI-LNK-28 a failure alongside a debt line exits 1" "1" "$RC"
EXPECT="DEBT src/d.ts: DS-A@1 declared, current version is 3${NL}MALFORMED $(epass DS-BAD): missing required key \"version\"${NL}NEAR-MISS src/m.ts:1: // implements ds-a@3${NL}NEWER src/n.ts: DS-A@4 declared, current version is 3${NL}STALE src/s.ts: DS-A@3x declared, current version is 3${NL}UNKNOWN src/u.ts: DS-U@1 names no palette element"
assert_eq "UI-LNK-8 DEBT, MALFORMED, NEAR-MISS, NEWER, STALE and UNKNOWN lines share one byte-order sort, with no OK line" "$EXPECT" "$OUT"

# ---- E: config and usage ----------------------------------------------------------------
R="$(new_root e-cfg)"
spec "$R" DS-A 1
put "$R" .claude/ui-linkage.json '{ "components": ["lib"] }'
put "$R" lib/a.ts "// implements DS-A@1"
put "$R" src/b.ts "// implements DS-A@1"
run "$R" check
assert_eq "UI-LNK-1 the components directories are configurable; the palette is found wherever the entity folders lie, outside them too" "ui-linkage: OK (1 elements, 1 components)" "$OUT"
# the keys of the old layout name no directory any more and are refused, valid value or not
for key in palette screenStyles; do
  put "$R" .claude/ui-linkage.json "{ \"$key\": \"ds/x\" }"
  run "$R" check
  assert_eq "UI-LNK-1 UI-STR-17 the old key $key is refused: exit" "2" "$RC"
  assert_has "UI-LNK-1 UI-STR-17 the old key $key is named" "$OUT" "key \"$key\""
  assert_has "UI-LNK-1 UI-STR-17 the old key $key message names the migration section" "$OUT" 'Migrating from the old layout'
done

cfg_case() { # label json key-expected
  R="$(new_root "e-$1")"
  put "$R" .claude/ui-linkage.json "$2"
  run "$R" check
  assert_eq "UI-LNK-1 UI-LNK-2 [$1] bad config exit" "2" "$RC"
  assert_has "UI-LNK-1 [$1] message names the key" "$OUT" "$3"
}
cfg_case unknown-key '{ "pallete": "x" }' 'pallete'
cfg_case palette-type '{ "palette": 3 }' 'palette'
cfg_case palette-escape '{ "palette": "../x" }' 'palette'
cfg_case components-type '{ "components": "src" }' 'components'
cfg_case components-entry '{ "components": ["src", 4] }' 'components'
cfg_case require-type '{ "requireAllImplemented": "yes" }' 'requireAllImplemented'
cfg_case UI-DSG-40-screenstyles-type '{ "screenStyles": 3 }' 'screenStyles'
cfg_case UI-DSG-40-screenstyles-empty '{ "screenStyles": "" }' 'screenStyles'
cfg_case UI-DSG-40-screenstyles-backslash '{ "screenStyles": "a\\b" }' 'screenStyles'
cfg_case UI-DSG-40-screenstyles-absolute '{ "screenStyles": "/abs" }' 'screenStyles'
cfg_case UI-DSG-40-screenstyles-escape '{ "screenStyles": "../x" }' 'screenStyles'
cfg_case UI-DSG-40-screenstyles-root '{ "screenStyles": "." }' 'screenStyles'
cfg_case not-json '{ nope' 'ui-linkage.json'
cfg_case not-object '[]' 'ui-linkage.json'

R="$(new_root e-usage)"
run "$R"
assert_eq "UI-LNK-2 no command is a usage error" "2" "$RC"
run "$R" frobnicate
assert_eq "UI-LNK-2 unknown command exit" "2" "$RC"
run "$R" check --bogus
assert_eq "UI-LNK-2 unknown option exit" "2" "$RC"
run "$R" check extra
assert_eq "UI-LNK-2 extra argument exit" "2" "$RC"
RC=0; OUT="$(node "$UI" --root "$R/none" check 2>&1)" || RC=$?
assert_eq "UI-LNK-2 --root naming no directory exit" "2" "$RC"
RC=0; OUT="$(cd "$R" && node "$UI" check 2>&1)" || RC=$?
assert_eq "UI-LNK-2 --root defaults to the current directory" "ui-linkage: OK (0 elements, 0 components)" "$OUT"
RC=0; OUT="$(node "$UI" check --root "$R" 2>&1)" || RC=$?
assert_eq "UI-LNK-2 the option may follow the command" "0" "$RC"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: ui-linkage check - near-miss declarations fail the check and leave map alone, in-step tree prints the OK line (TS/Angular and React Native comment styles), older-version declarations as debt lines that keep exit 0 and the OK line, newer and non-integer (stale), unknown and on-request unimplemented declarations as failures, all reported sorted, scan rules (skips, comment-only, several per file, absent directories), every broken palette-format rule is a MALFORMED line with no second verdict, config keys and usage errors exit 2"
