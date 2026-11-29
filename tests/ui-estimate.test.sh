#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for `stack/ui/tooling/ui-estimate.cjs` (agent-core Task #924; facts UI-MCK-5,
# UI-MCK-6 and UI-EST-1..12 and UI-EST-32..37): the four report groups (reused / extended / new / untagged), the exact
# text and JSON bytes, the STALE / BADTAG / EMPTY / MALFORMED findings and their exit codes, the usage
# errors, and an adversarial table for the HTML reader (markup that must be hidden - comments, script,
# style, template, raw-text elements, attribute values, CDATA - and markup the browser does see).
# Fixture projects come from tests/lib/ui-fixture.sh; the script runs against its WORKING-TREE copy.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and cmp on PATH (BusyBox-safe: no GNU-only flags);
# no network.
#
# Usage: sh tests/ui-estimate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
EST="$REPO_ROOT/stack/ui/tooling/ui-estimate.cjs"

[ -f "$EST" ] || { echo "ERROR: ui-estimate.cjs not found at $EST" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v cmp >/dev/null 2>&1 || { echo "ERROR: cmp not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-estimate-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

. "$SCRIPT_DIR/lib/ui-fixture.sh"

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }

# est <root> <args...>: runs the script with --root <root> and --allow-untagged (the report-only mode the
# older cases were written for; the default strict mode is covered by est_strict); sets OUT (stdout) and RC
est() {
  _root="$1"; shift
  RC=0
  OUT="$(node "$EST" --root "$_root" --allow-untagged "$@" 2>"$WORK_DIR/stderr")" || RC=$?
}

# ---- A: the four groups in text form, one mockup ------------------------------------------
R="$(new_root a-groups)"
spec "$R" DS-FIELD-TEXT 3
spec "$R" DS-BUTTON 1
spec "$R" DS-CARD 2
spec "$R" DS-TAB 5
put "$R" mock/index.html '<!doctype html>
<html><body>
<nav data-ds="DS-NAV">menu</nav>
<button data-ds="DS-BUTTON@1">Save</button>
<button data-ds=DS-BUTTON>Cancel</button>
<input data-ds='"'"'DS-FIELD-TEXT@3'"'"' data-ds-change="adds size xl | adds event blur">
<input data-ds="DS-FIELD-TEXT" data-ds-change=" | ">
<DIV DATA-DS="DS-CARD" DATA-DS-CHANGE="new variant | adds size xl | new variant">
  <a href="#in-card">inside a tagged element</a>
</DIV>
<a href="#bare">bare link</a>
<input type="Hidden" name="h">
<input type="text">
<div data-ds-change="no data-ds, ignored">layout</div>
<div data-ds="DS-GHOST" data-ds-change="ignored on an unknown ID">a</div>
<div data-ds="DS-GHOST">b</div>
<ul><li>x</li></ul>
<span data-ds="DS-TAB@5" data-ds-change="  ">t</span>
</body></html>'
put "$R" mock/notes.txt '<a href="#">not read: not an html file</a>'
put "$R" mock/page.htm '<a href="#">not read: .htm is not .html</a>'
put "$R" mock/sub/Second.HTML '<button>second</button>'
est "$R" mock
assert_eq "UI-EST-1 groups: exit" "0" "$RC"
# DS-TAB: a blank data-ds-change is no change (UI-MCK-6) so it stays reused (UI-EST-6); the empty change
# of the second DS-FIELD-TEXT counts only as an occurrence (UI-EST-7)
EXPECTED_A='ui-estimate: 2 reused, 2 extended, 2 new, 4 untagged, 2 screens
REUSED base DS-BUTTON@1 x2
REUSED base DS-TAB@5 x1
EXTENDED base DS-CARD@2 x1: adds size xl | new variant
EXTENDED base DS-FIELD-TEXT@3 x2: adds event blur | adds size xl
NEW unknown DS-GHOST x2
NEW unknown DS-NAV x1
UNTAGGED mock/index.html:11 a
UNTAGGED mock/index.html:13 input
UNTAGGED mock/index.html:17 ul
UNTAGGED mock/sub/Second.HTML:1 button
SIMILAR DS-GHOST no data: no draft spec mock/DS-GHOST.json
SIMILAR DS-NAV no data: no draft spec mock/DS-NAV.json
SCREEN index.html: none
SCREEN sub/Second.HTML: none'
assert_eq "UI-EST-6 UI-EST-7 UI-EST-8 UI-EST-9 UI-EST-10 UI-MCK-5 UI-MCK-6 the text form, group order, sorting and counts" "$EXPECTED_A" "$OUT"

# ---- B: the JSON form of the same mockup, byte for byte ------------------------------------
est "$R" mock --json
assert_eq "UI-EST-11 json: exit" "0" "$RC"
cat > "$WORK_DIR/expected-b.json" <<'EOF'
{
  "extended": [
    {
      "changes": [
        "adds size xl",
        "new variant"
      ],
      "count": 1,
      "id": "DS-CARD",
      "level": "base",
      "version": 2
    },
    {
      "changes": [
        "adds event blur",
        "adds size xl"
      ],
      "count": 2,
      "id": "DS-FIELD-TEXT",
      "level": "base",
      "version": 3
    }
  ],
  "mockup": "mock",
  "new": [
    {
      "count": 2,
      "id": "DS-GHOST",
      "level": null,
      "similar": null,
      "similarReason": "no draft spec mock/DS-GHOST.json"
    },
    {
      "count": 1,
      "id": "DS-NAV",
      "level": null,
      "similar": null,
      "similarReason": "no draft spec mock/DS-NAV.json"
    }
  ],
  "reused": [
    {
      "count": 2,
      "id": "DS-BUTTON",
      "level": "base",
      "version": 1
    },
    {
      "count": 1,
      "id": "DS-TAB",
      "level": "base",
      "version": 5
    }
  ],
  "screens": [
    {
      "blocks": [],
      "file": "index.html"
    },
    {
      "blocks": [],
      "file": "sub/Second.HTML"
    }
  ],
  "untagged": [
    {
      "element": "a",
      "file": "mock/index.html",
      "line": 11
    },
    {
      "element": "input",
      "file": "mock/index.html",
      "line": 13
    },
    {
      "element": "ul",
      "file": "mock/index.html",
      "line": 17
    },
    {
      "element": "button",
      "file": "mock/sub/Second.HTML",
      "line": 1
    }
  ],
  "version": 1
}
EOF
printf '%s\n' "$OUT" > "$WORK_DIR/out-b.json"
cmp -s "$WORK_DIR/expected-b.json" "$WORK_DIR/out-b.json" || fail "UI-EST-11 UI-EST-12 the exact JSON bytes (seven keys in byte order, 2-space indent, one trailing newline, fixed entry shapes)" "$(diff "$WORK_DIR/expected-b.json" "$WORK_DIR/out-b.json" 2>&1 | head -20)"
est "$R" mock --json
printf '%s\n' "$OUT" > "$WORK_DIR/out-b2.json"
cmp -s "$WORK_DIR/out-b.json" "$WORK_DIR/out-b2.json" || fail "UI-EST-11 equal inputs give identical bytes" "second run differs"
# the document is pure JSON and the keys are the fixed six
assert_eq "UI-EST-11 exactly the seven top-level keys" "extended,mockup,new,reused,screens,untagged,version" "$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(Object.keys(JSON.parse(s)).join(",")))')"

# ---- C: empty groups are empty arrays; a run from the root as the working directory -------------
R="$(new_root c-empty)"
spec "$R" DS-BUTTON 1
put "$R" m/index.html '<p>plain text, nothing interactive</p>'
est "$R" m --json
assert_eq "UI-EST-11 empty groups are empty arrays, never absent" '{
  "extended": [],
  "mockup": "m",
  "new": [],
  "reused": [],
  "screens": [
    {
      "blocks": [],
      "file": "index.html"
    }
  ],
  "untagged": [],
  "version": 1
}' "$OUT"
est "$R" m
assert_eq "UI-EST-10 an empty report is the summary line only" "ui-estimate: 0 reused, 0 extended, 0 new, 0 untagged, 1 screens
SCREEN index.html: none" "$OUT"
RC=0
OUT="$(cd "$R" && node "$EST" m 2>&1)" || RC=$?
assert_eq "UI-EST-1 the default root is the current directory: exit" "0" "$RC"
assert_eq "UI-EST-1 the default root is the current directory: output" "ui-estimate: 0 reused, 0 extended, 0 new, 0 untagged, 1 screens
SCREEN index.html: none" "$OUT"
# a tree with no entity is an empty palette: every tagged ID is new (UI-EST-2)
R="$(new_root c-nopalette)"
put "$R" m/index.html '<b data-ds="DS-ANY@7">x</b>'
est "$R" m
assert_eq "UI-EST-2 no entity: every ID is new, the version is ignored" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW unknown DS-ANY x1
SIMILAR DS-ANY no data: no draft spec m/DS-ANY.json
SCREEN index.html: none" "$OUT"
# the palette is found wherever the entity folders lie, never from a config key (UI-EST-2, UI-ENT-1)
R="$(new_root c-config)"
put "$R" src/features/orders/blocks/order-row/design/order-row.json '{
  "level": "block", "id": "DS-ROW", "version": 4, "builtFrom": ["DS-BUTTON"], "sizes": [], "variants": [],
  "states": [{ "name": "default", "sample": "src/features/orders/blocks/order-row/design/samples/default.html" }], "events": [], "textSlots": [],
  "styles": ["src/features/orders/blocks/order-row/design/order-row.css"]
}'
put "$R" src/features/orders/blocks/order-row/design/samples/default.html "<!-- s -->"
put "$R" src/features/orders/blocks/order-row/design/order-row.css "/* s */"
put "$R" m/index.html '<button data-ds="DS-ROW@4">x</button>'
est "$R" m
assert_eq "UI-EST-2 UI-ENT-1 the palette is the entities the discovery finds, here a block of a feature" "ui-estimate: 1 reused, 0 extended, 0 new, 0 untagged, 1 screens
REUSED block DS-ROW@4 x1
SCREEN index.html: DS-ROW" "$OUT"
put "$R" .claude/ui-linkage.json '{ "palette": "ds/elements" }'
est "$R" m
assert_eq "UI-EST-2 UI-LNK-1 a palette key of the old layout is a bad linkage config: exit 2" "2" "$RC"

# ---- D: findings: BADTAG, STALE, EMPTY, MALFORMED ----------------------------------------------
R="$(new_root d-findings)"
spec "$R" DS-FIELD-TEXT 3
spec "$R" DS-BUTTON 1
put "$R" m/b.html '<p data-ds="DS-BUTTON@1">ok</p>
<p data-ds="DS-FIELD-TEXT@2">older</p>
<p data-ds="DS-BUTTON@01">padded</p>
<p data-ds="DS-BUTTON@1.0">fraction</p>
<p data-ds="DS-FIELD-TEXT@3.">a trailing period belongs to the version</p>
<p data-ds="DS-GHOST@9">version on an unknown ID is ignored</p>
<p data-ds="  DS-BUTTON@1  ">whitespace around the value is ignored</p>'
put "$R" m/a.html '<p data-ds="">empty</p>
<p data-ds>no value</p>
<p data-ds="button">lowercase</p>
<p data-ds="DS-BUTTON@">no token</p>
<p data-ds="DS-BUTTON @1">space before @</p>
<p data-ds="DS-BUTTON@1 2">space in token</p>'
est "$R" m
assert_eq "UI-EST-5 UI-EST-2 findings: exit" "1" "$RC"
assert_eq "UI-EST-5 every BADTAG and STALE line, sorted in byte order, and no report" 'BADTAG m/a.html:1: empty data-ds value
BADTAG m/a.html:2: empty data-ds value
BADTAG m/a.html:3: "button" is not an element ID of the form DS-<NAME>
BADTAG m/a.html:4: "" is not a version token
BADTAG m/a.html:5: "DS-BUTTON " is not an element ID of the form DS-<NAME>
BADTAG m/a.html:6: "1 2" is not a version token
STALE m/b.html:2: DS-FIELD-TEXT@2 tagged, current version is 3
STALE m/b.html:3: DS-BUTTON@01 tagged, current version is 1
STALE m/b.html:4: DS-BUTTON@1.0 tagged, current version is 1
STALE m/b.html:5: DS-FIELD-TEXT@3. tagged, current version is 3' "$OUT"
est "$R" m --json
assert_eq "UI-EST-5 --json prints no document on findings" "1" "$RC"
case "$OUT" in '{'*) fail "UI-EST-5 no JSON document on findings" "$OUT" ;; esac

R="$(new_root d-empty)"
put "$R" m/readme.txt "nothing"
put "$R" m/node_modules/lib/x.html '<b data-ds="DS-X">skipped</b>'
est "$R" m
assert_eq "UI-EST-3 EMPTY: exit" "1" "$RC"
assert_eq "UI-EST-3 a folder with no html file (node_modules skipped) is EMPTY, not an estimate of nothing" "EMPTY m: no HTML file" "$OUT"

R="$(new_root d-malformed)"
spec "$R" DS-OK 1
put "$R" src/ui/base/controls/ds-bad/design/ds-bad.json '{ "level": "base" }'
put "$R" m/index.html '<b data-ds="DS-OK@5">x</b>'
est "$R" m
assert_eq "UI-EST-2 a malformed spec: exit" "1" "$RC"
assert_eq "UI-EST-2 a malformed spec prints its MALFORMED line, with the other findings sorted among them, and no report" 'MALFORMED src/ui/base/controls/ds-bad/design/ds-bad.json: missing required key "id"
STALE m/index.html:1: DS-OK@5 tagged, current version is 1' "$OUT"

# ---- E: usage errors (exit 2, nothing on stdout) -----------------------------------------------
R="$(new_root e-usage)"
put "$R" m/index.html '<p>x</p>'
usage() { # usage <label> <args...>
  _l="$1"; shift
  est "$R" "$@"
  assert_eq "UI-EST-1 usage error [$_l]: exit" "2" "$RC"
  assert_eq "UI-EST-1 usage error [$_l]: stdout empty" "" "$OUT"
}
usage "no mockup"
usage "two mockups" m m
usage "unknown option" m --nope
usage "mockup is not a directory" nothing-here
usage "mockup is a file" m/index.html
RC=0
node "$EST" m --root >/dev/null 2>&1 || RC=$?
assert_eq "UI-EST-1 usage error [--root without a value]: exit" "2" "$RC"
put "$R" .claude/ui-linkage.json '{ "bogus": 1 }'
usage "bad linkage config" m

# ---- F: the HTML reader, an adversarial table ------------------------------------------------------
# newids <label> <expected NEW IDs, space separated> <html>: the NEW lines of the report of a one-file mockup
R="$(new_root f-html)"
newids() {
  rm -rf "$R/m"
  printf '%s' "$3" > "$WORK_DIR/case.html"
  mkdir -p "$R/m"
  cp "$WORK_DIR/case.html" "$R/m/index.html"
  est "$R" m
  _got="$(printf '%s\n' "$OUT" | sed -n 's/^NEW [^ ]* \([^ ]*\) x[0-9]*$/\1/p' | tr '\n' ' ' | sed 's/ $//')"
  assert_eq "UI-EST-4 UI-EST-14 reader [$1]" "$2" "$_got"
}
newids "a comment hides a tag" "DS-SEEN" '<!-- <p data-ds="DS-HIDDEN"> --><p data-ds="DS-SEEN">'
newids "empty and bang-closed comments end at once" "DS-A DS-B DS-C" '<!--><p data-ds="DS-A"><!---><p data-ds="DS-B"><!-- x --!><p data-ds="DS-C">'
newids "an unterminated comment hides the rest" "DS-BEFORE" '<p data-ds="DS-BEFORE"><!-- <p data-ds="DS-AFTER">'
newids "a script body is not markup" "DS-OUT" '<script>var s = "<p data-ds=\"DS-IN\">";</script><p data-ds="DS-OUT">'
newids "an escaped inner script end does not end the script" "DS-REAL" '<script><!--<script></script><p data-ds="DS-FAKE">--></script><p data-ds="DS-REAL">'
newids "a script end tag in capitals ends the script" "DS-OUT" '<SCRIPT><p data-ds="DS-IN"></SCRIPT ><p data-ds="DS-OUT">'
newids "a style body is not markup" "DS-OUT" '<style>/* <p data-ds="DS-CSS"> */</style><p data-ds="DS-OUT">'
newids "a template body is not markup, nested ones included" "DS-OUT" '<template><p data-ds="DS-T1"><template><p data-ds="DS-T2"></template><p data-ds="DS-T3"></template><p data-ds="DS-OUT">'
newids "a tag inside an attribute value is not a tag" "DS-GT DS-OUT" '<a title="<p data-ds='"'"'DS-TITLE'"'"'>" data-ds="DS-OUT">x</a><p title=">" data-ds="DS-GT">'
newids "only the exact attribute name counts" "DS-OUT" '<p data-ds-x="DS-N1" xdata-ds="DS-N2" data-dsx="DS-N3" data-ds-change="c"></p><p DATA-Ds="DS-OUT">'
newids "the first of a repeated attribute wins" "DS-FIRST" '<p data-ds="DS-FIRST" data-ds="DS-SECOND">'
newids "character references in the value are decoded" "DS-GHOST" '<p data-ds="DS-&#71;&#x48;OST">'
newids "textarea and title bodies are text" "DS-OUT" '<textarea><p data-ds="DS-TA"></textarea><title><p data-ds="DS-TI"></title><p data-ds="DS-OUT">'
newids "plaintext swallows the rest" "DS-BEFORE" '<p data-ds="DS-BEFORE"><plaintext><p data-ds="DS-AFTER">'
newids "a slash can separate the attributes" "DS-SL" '<p/data-ds="DS-SL">'
newids "a tag the file ends inside is dropped" "DS-A" '<p data-ds="DS-A"><p data-ds="DS-B'
newids "a CDATA section in svg is text" "DS-OUT" '<svg><![CDATA[ <g data-ds="DS-CD"> ]]></svg><p data-ds="DS-OUT">'
newids "a script in svg is not raw text" "DS-SVG" '<svg><script><g data-ds="DS-SVG"></g></script></svg>'
newids "a doctype and a processing instruction are not tags" "DS-OUT" '<!DOCTYPE html data-ds="DS-D"><?x data-ds="DS-P"><p data-ds="DS-OUT">'
newids "a stray less-than is text" "DS-OUT" 'a < b <3 <p data-ds="DS-OUT">'

# foreign content and integration points (UI-EST-15, UI-EST-16, UI-EST-17, UI-EST-18, UI-EST-21); each
# expectation is what a browser makes of the markup
newids "an svg in a template leaves the rest of the file read as HTML" "" '<template><svg></svg></template>
<button>x</button><textarea><b data-ds="DS-FAKE"></textarea>'
newids "foreignObject holds HTML: a textarea there is text" "" '<svg><foreignObject><textarea><div data-ds="DS-FAKE"></div></textarea></foreignObject></svg>'
newids "foreignObject holds HTML: a script there is text" "" '<svg><foreignObject><script>var a="<div data-ds=DS-FAKE>";</script></foreignObject></svg>'
newids "a tag inside foreignObject is read as HTML, and so is the rest of the page" "DS-IN DS-OUT" '<svg><foreignObject><div data-ds="DS-IN"></div></foreignObject></svg><p data-ds="DS-OUT">'
newids "foreign content resumes after the end of foreignObject" "DS-SVG" '<svg><foreignObject></foreignObject><textarea><g data-ds="DS-SVG"></g></textarea></svg>'
newids "desc and title of an svg are integration points" "" '<svg><desc><textarea><b data-ds="DS-X"></textarea></desc><title><script>"<i data-ds=DS-Y>"</script></title></svg>'
newids "a MathML text element is an integration point" "" '<math><mi><textarea><b data-ds="DS-M"></textarea></mi></math>'
newids "mglyph in an integration point is a foreign element" "DS-MG" '<math><mi><mglyph><textarea><b data-ds="DS-MG"></b></textarea></mglyph></mi></math>'
newids "malignmark in an integration point is a foreign element" "DS-MA" '<math><mtext><malignmark><textarea><b data-ds="DS-MA"></b></textarea></malignmark></mtext></math>'
newids "mglyph in a foreignObject is HTML: a textarea inside it is text" "" '<svg><foreignObject><mglyph><textarea><b data-ds="DS-X1"></b></textarea></mglyph></foreignObject></svg>'
newids "malignmark in an svg desc is HTML: a textarea inside it is text" "" '<svg><desc><malignmark><textarea><b data-ds="DS-X2"></b></textarea></malignmark></desc></svg>'
newids "mglyph in an annotation-xml integration point is HTML" "" '<math><annotation-xml encoding="application/xhtml+xml"><mglyph><textarea><b data-ds="DS-X3"></b></textarea></mglyph></annotation-xml></math>'
newids "mglyph in an mo text integration point stays foreign" "DS-X4" '<math><mo><mglyph><textarea><b data-ds="DS-X4"></b></textarea></mglyph></mo></math>'
newids "an mi inside svg is no integration point" "DS-X5" '<svg><mi><textarea><b data-ds="DS-X5"></b></textarea></mi></svg>'
newids "annotation-xml with an HTML encoding is an integration point, any case" "" '<math><annotation-xml encoding="TEXT/HTML"><textarea><b data-ds="DS-A"></textarea></annotation-xml></math>'
newids "annotation-xml without an HTML encoding is not" "DS-B" '<math><annotation-xml><textarea><b data-ds="DS-B"></b></textarea></annotation-xml></math>'
newids "a break-out tag inside nested svg returns to the integration point, not past it" "" '<svg><foreignObject><svg><div><textarea><b data-ds="DS-N"></textarea></div></svg></foreignObject></svg>'
newids "a break-out tag ends svg content" "" '<svg><g><p><textarea><b data-ds="DS-P"></textarea>'
newids "template inside svg is an ordinary foreign element" "DS-T" '<svg><template><g data-ds="DS-T"></g></template></svg>'
newids "an end tag of the svg inside an integration point closes nothing" "DS-OUT" '<svg><foreignObject></svg><textarea><b data-ds="DS-IN"></textarea></foreignObject></svg><p data-ds="DS-OUT">'
# accepted limit (UI-EST-16, UI-EST-21): a browser ends svg content at a font tag with color, face or
# size, so there the textarea is text and the tag below is hidden; the reader keeps it foreign and sees it
newids "font with attributes inside svg is not modelled" "DS-F" '<svg><font size="3"><textarea><g data-ds="DS-F"></g></textarea></font></svg>'

# line numbers: the line of the start tag, with CRLF, lone CR and a multi-line comment before it
R="$(new_root f-lines)"
mkdir -p "$R/m"
printf '<p>one</p>\r\n<!-- a\r\ncomment -->\r\n<p\r\n  data-ds="">bad</p>\r<p data-ds="">bad</p>\n' > "$R/m/index.html"
est "$R" m
assert_eq "UI-EST-4 a tag is located by the line of its start tag (CRLF, lone CR)" 'BADTAG m/index.html:4: empty data-ds value
BADTAG m/index.html:6: empty data-ds value' "$OUT"

# untagged: nesting. An implied end tag closes an element the markup never closes.
R="$(new_root f-untagged)"
mkdir -p "$R/m"
untagged() { # untagged <label> <expected UNTAGGED lines joined by ;> <html>
  printf '%s' "$3" > "$R/m/index.html"
  est "$R" m
  _got="$(printf '%s\n' "$OUT" | sed -n 's/^UNTAGGED m\/index.html:\(.*\)$/\1/p' | tr '\n' ';' | sed 's/;$//')"
  assert_eq "UI-EST-9 UI-EST-19 UI-EST-20 untagged [$1]" "$2" "$_got"
}
untagged "a candidate inside a tagged element is covered" "" '<form data-ds="DS-F"><a href="#">x</a><ul><li><button>b</button></li></ul></form>'
untagged "a candidate after the tagged element is not" "1 a" '<div data-ds="DS-D"></div><a href="#">x</a>'
untagged "layout containers are never candidates" "" '<div><section><span>x</span></section></div>'
untagged "every candidate element, input hidden excepted" "1 a;1 button;1 dialog;1 form;1 img;1 input;1 nav;1 ol;1 select;1 table;1 textarea;1 ul" '<a></a><button></button><input><input type=hidden><select></select><textarea></textarea><img><table></table><dialog></dialog><nav></nav><form></form><ul></ul><ol></ol>'
untagged "a tagged list item without an end tag does not cover its sibling" "1 a" '<ul data-ds="DS-L"><li data-ds="DS-I">x<li>y</ul><a href="#">z</a>'
untagged "a tagged paragraph is closed by a list start" "1 ul" '<p data-ds="DS-P">para<ul data-ds-note><li>z</ul>'
untagged "a self-closing slash does not close an html element" "" '<div data-ds="DS-D" /><a href="#">x</a>'
untagged "an end tag cannot reach out of a table cell" "" '<div data-ds="DS-D"><table><tr><td></div><a href="#">x</a>'
untagged "a template body is not read for candidates" "" '<template><a href="#">x</a></template>'
untagged "UI-EST-29 the end of a tagged table closes its cells" "1 a" '<table data-ds="DS-T"><tr><td>x</table><a href="#">z</a>'
untagged "input type hidden in capitals is not untagged" "" '<input TYPE=" HIDDEN ">'
untagged "a self-closing tagged svg covers nothing after it" "2 button" '<svg data-ds="DS-ICON" />
<button>x</button>'
untagged "a self-closing tagged math covers nothing after it" "2 button" '<math data-ds="DS-ICON"/>
<button>x</button>'
untagged "an svg in a template does not hide later candidates" "2 button;2 textarea" '<template><svg></svg></template>
<button>x</button><textarea></textarea>'
untagged "an html element stays open past a self-closing slash, a foreign one does not" "" '<div data-ds="DS-D" />
<svg><g data-ds="DS-G"/></svg><a href="#">x</a>'
untagged "an element of svg content is never a candidate, an a included" "" '<svg><a href="#"><image/></a><button></button></svg>'
untagged "html inside foreignObject is a candidate" "1 a" '<svg><foreignObject><a href="#">x</a></foreignObject></svg>'
untagged "a tagged svg covers the html of its foreignObject" "1 a" '<svg data-ds="DS-I"><foreignObject><a href="#">x</a></foreignObject></svg><a href="#">y</a>'
untagged "an element a script would create is not seen" "" '<script>document.body.innerHTML = "<a href=1>x</a>";</script>'

# a break-out from svg / math closes the foreign elements in the nesting too (UI-EST-16, UI-EST-22);
# each expectation is what a browser makes of the markup
untagged "UI-EST-16 a break-out start tag ends a tagged svg, so a later candidate is untagged" "1 button" '<svg data-ds="DS-ICON"><div></div><button>z</button>'
untagged "UI-EST-22 a stray </p> ends a tagged svg" "1 button" '<svg data-ds="DS-ICON"></p><button>z</button>'
untagged "UI-EST-22 a stray </br> ends a tagged svg" "1 button" '<svg data-ds="DS-ICON"></br><button>z</button>'
untagged "UI-EST-16 a break-out start tag ends a tagged math" "1 button" '<math data-ds="DS-M"><span></span><button>z</button>'
untagged "UI-EST-22 a stray </p> ends a tagged math" "1 button" '<math data-ds="DS-M"></p><button>z</button>'
untagged "UI-EST-15 UI-EST-16 a foreign element is void by its slash alone: a break-out ends a void-named one too" "1 button" '<svg data-ds="DS-ICON"><link><g><div></div><button>z</button>'
untagged "UI-EST-16 a break-out inside an integration point ends only the inner svg" "1 button" '<svg><foreignObject><svg data-ds="DS-IN"><p></p><button>z</button></foreignObject></svg>'
untagged "UI-EST-16 a break-out inside an integration point keeps the outer tagged svg" "" '<svg data-ds="DS-OUT"><foreignObject><svg data-ds="DS-IN"><p></p><button>z</button></foreignObject></svg>'
untagged "UI-EST-16 HTML in an integration point is no break-out: the tagged svg keeps covering" "" '<svg data-ds="DS-OUT"><foreignObject><div></div><button>z</button></foreignObject></svg>'
untagged "UI-EST-22 a stray </p> and </br> at an integration point end nothing foreign" "" '<svg><foreignObject data-ds="DS-F"></p></br><button>z</button></foreignObject></svg>'
untagged "UI-EST-22 a stray </p> in svg closes the tagged p that holds the svg" "1 button" '<p data-ds="DS-P"><svg></p><button>z</button>'
untagged "UI-EST-22 a stray </br> in svg leaves the tagged p that holds the svg open" "" '<p data-ds="DS-P"><svg></br><button>z</button>'

# the foreign nesting is one stack with the HTML one (UI-EST-15, UI-EST-20, UI-EST-22, UI-EST-23); the
# first four are inputs on which an earlier version threw or closed an unrelated ancestor
untagged "UI-EST-20 an end tag inside an integration point leaves the outer div open" "" '<div data-ds="DS-D"><svg><foreignObject></div></foreignObject></svg><button>z</button>'
untagged "UI-EST-20 an implied li inside a desc closes nothing outside it" "" '<li data-ds="DS-L"><svg><desc><li></li></desc><div></div><button>z</button>'
untagged "UI-EST-22 a </p> inside a desc leaves the outer p open until the div after the svg closes it" "1 button" '<p data-ds="DS-P"><svg><desc></p></desc><div></div><button>z</button>'
untagged "UI-EST-20 an implied li inside a foreignObject does not close the outer li" "" '<ul data-ds="DS-U"><li><svg><foreignObject><li></li></foreignObject><b></b><button>z</button></ul>'
untagged "UI-EST-22 a </p> after a break-out inside an integration point leaves the outer p open" "" '<p data-ds="DS-P"><svg><foreignObject><svg></p><button>z</button>'
untagged "UI-EST-22 a </p> inside an integration point leaves the outer p open" "" '<p data-ds="DS-P"><svg><foreignObject></p><button>z</button>'
untagged "UI-EST-20 an end tag inside an integration point never closes an outer element, a div included" "" '<div data-ds="DS-D"><svg><foreignObject></div><button>z</button>'
untagged "UI-EST-23 the end tag of svg closes past a foreign object element" "1 a" '<svg data-ds="DS-S"><object></svg><a href="#">y</a>'
untagged "UI-EST-23 the end tag of svg closes past a foreign caption and td" "1 a" '<svg data-ds="DS-S"><g><caption><td></svg><a href="#">y</a>'
untagged "UI-EST-23 the end tag of math closes past a foreign object element" "1 a" '<math data-ds="DS-M"><object></math><a href="#">y</a>'
untagged "UI-EST-23 the end tag of svg closes past a foreign template and html" "1 a" '<svg data-ds="DS-S"><template><html></svg><a href="#">y</a>'
untagged "UI-EST-15 a foreign link without a slash stays open and covers what follows it" "" '<svg><link data-ds="DS-L"><foreignObject><a href="#">x</a></foreignObject></svg>'
untagged "UI-EST-15 a foreign link with a slash is closed at once" "1 a" '<svg><link data-ds="DS-L"/><foreignObject><a href="#">x</a></foreignObject></svg>'
untagged "UI-EST-20 a foreign table-named element is no barrier for an HTML end tag outside it" "1 a" '<div data-ds="DS-D"><svg><foreignObject><div><svg><td></svg></div></foreignObject></svg></div><a href="#">y</a>'

# an HTML end tag inside svg / math content closes up to the matching open HTML element (UI-EST-24);
# without a match, or when an integration point or a barrier is met first, it is ignored (UI-EST-25)
untagged "UI-EST-24 an end tag of the div that holds an svg closes the svg and the div" "1 button" '<div data-ds="DS-D"><svg></div><button>z</button>'
untagged "UI-EST-22 a stray </p> in svg ends the svg and closes the p that holds it (a regression guard: it passes before UI-EST-24 too)" "1 button" '<p data-ds="DS-D"><svg></p><button>z</button>'
untagged "UI-EST-24 an end tag of the span that holds an svg closes the svg and the span" "1 button" '<span data-ds="DS-D"><svg></span><button>z</button>'
untagged "UI-EST-24 an end tag of the div that holds a math closes the math and the div" "1 button" '<div data-ds="DS-D"><math></div><button>z</button>'
untagged "UI-EST-24 an end tag closes several nested foreign elements and the div" "1 button" '<div data-ds="DS-D"><svg><g><math><mrow></div><button>z</button>'
untagged "UI-EST-24 an end tag closes the html elements between the foreign one and its match" "1 button" '<div data-ds="DS-D"><label><svg></div><button>z</button>'
untagged "UI-EST-24 the end tag of an inner untagged element leaves the tagged outer one open" "" '<div data-ds="DS-D"><label><svg></label><button>z</button>'
untagged "UI-EST-24 the end tag of a tagged html element holding an svg closes it, inside an untagged div" "1 button" '<div><span data-ds="DS-D"><svg></span></div><button>z</button>'
untagged "UI-EST-24 the end tag of a tagged html element holding a foreign one inside a foreignObject" "" '<div data-ds="DS-D"><svg><foreignObject><label><svg></label><button>z</button>'
untagged "UI-EST-25 an end tag with no open element of its name is ignored" "" '<div data-ds="DS-D"><svg></span></svg><button>z</button>'
untagged "UI-EST-25 an ignored end tag leaves the foreign content open" "" '<svg data-ds="DS-D"></span><foreignObject><button>z</button></foreignObject>'
untagged "UI-EST-25 an integration point blocks the search" "" '<div data-ds="DS-D"><svg><foreignObject><svg></div><button>z</button>'
untagged "UI-EST-25 a barrier blocks the search" "" '<div data-ds="DS-D"><table><tr><td><svg></div><button>z</button>'
untagged "UI-EST-25 an end tag of html and body closes nothing in foreign content" "" '<html><body><div data-ds="DS-D"><svg></body></html><button>z</button>'

# the end tag of an integration point closes it only when no HTML element is open inside it (UI-EST-17);
# the search for the element an end tag closes stops at a special element (UI-EST-26, UI-EST-27) except for
# the names of UI-EST-28. The expectations are what a browser makes of the markup.
untagged "UI-EST-17 the end tag of a foreignObject is ignored while an html element is open inside it" "" '<svg data-ds="DS-S"><foreignObject><div data-ds="DS-D"></foreignObject><img src="a.png">'
untagged "UI-EST-17 the end tag of a desc is ignored while an html element is open inside it" "" '<svg data-ds="DS-S"><desc><div data-ds="DS-D"></desc><img src="a.png">'
untagged "UI-EST-17 the end tag of a title is ignored while an html element is open inside it" "" '<svg data-ds="DS-S"><title><div data-ds="DS-D"></title><img src="a.png">'
untagged "UI-EST-17 the end tag of a mi is ignored while an html element is open inside it" "" '<math data-ds="DS-M"><mi><div data-ds="DS-D"></mi><img src="a.png">'
untagged "UI-EST-17 a foreignObject end tag closes it when only foreign elements are open inside" "1 button" '<svg><foreignObject data-ds="DS-F"><svg><g></foreignObject></svg><button>z</button>'
untagged "UI-EST-17 a foreignObject end tag closes it when no element is open inside" "1 button" '<svg><foreignObject data-ds="DS-F"></foreignObject></svg><button>z</button>'
untagged "UI-EST-17 a foreignObject end tag read in foreign content inside it is ignored while an html element is open" "" '<svg data-ds="DS-S"><foreignObject><div data-ds="DS-D"><svg></foreignObject><img src="a.png">'
untagged "UI-EST-17 a foreignObject end tag read in foreign content closes it with no html element open" "1 button" '<svg><foreignObject data-ds="DS-F"><svg><g></foreignObject></svg><button>z</button>'
untagged "UI-EST-26 the search for a span stops at a div in plain html" "" '<span data-ds="DS-D"><div></span><button>z</button>'
untagged "UI-EST-26 the search stops at the div that holds an svg" "" '<span><div data-ds="DS-D"><svg></span><button>z</button>'
untagged "UI-EST-26 the search for a label stops at a p" "" '<label data-ds="DS-D"><p></label><button>z</button>'
untagged "UI-EST-26 UI-EST-27 the ignored end tag leaves the span open, so a later end tag of the div still works" "1 button" '<span data-ds="DS-D"><div></span></div></span><button>z</button>'
untagged "UI-EST-26 a non-special element between does not stop the search" "1 button" '<span data-ds="DS-D"><label><abbr></span><button>z</button>'
untagged "UI-EST-26 a non-special element between does not stop the search inside foreign content" "1 button" '<span data-ds="DS-D"><label><svg></span><button>z</button>'
untagged "UI-EST-28 the end tag of a div closes through a p" "1 button" '<div data-ds="DS-D"><p></div><button>z</button>'
untagged "UI-EST-28 the end tag of a ul closes through an li" "1 button" '<ul data-ds="DS-U"><li><div></ul><button>z</button>'
untagged "UI-EST-28 UI-EST-29 the end tag of a table closes through a row, a cell and a div" "1 button" '<table data-ds="DS-T"><tr><td><div></table><button>z</button>'
untagged "UI-EST-29 the end tag of a tr closes through a cell and a div" "1 button;1 table" '<table><tr data-ds="DS-R"><td><div></tr><button>z</button>'
untagged "UI-EST-29 the end tag of a td closes through a div" "1 button;1 table" '<table><tr><td data-ds="DS-C"><div></td><button>z</button>'
untagged "UI-EST-29 the end tag of a th closes through a div" "1 button;1 table" '<table><tr><th data-ds="DS-C"><div></th><button>z</button>'
untagged "UI-EST-29 the end tag of a tbody closes through a row and a div" "1 button;1 table" '<table><tbody data-ds="DS-B"><tr><td><div></tbody><button>z</button>'
untagged "UI-EST-29 the end tag of a caption closes through a div" "1 button;1 table" '<table><caption data-ds="DS-C"><div></caption><button>z</button>'
untagged "UI-EST-31 an annotation-xml without an HTML encoding stops the search for a div" "" '<div data-ds="DS-D"><math><annotation-xml></div><img src="a.png">'
untagged "UI-EST-31 an annotation-xml without an HTML encoding stops the search for a span" "" '<span data-ds="DS-D"><math><annotation-xml></span><img src="a.png">'
untagged "UI-EST-31 an annotation-xml with an HTML encoding is an integration point and also keeps the div open" "" '<div data-ds="DS-D"><math><annotation-xml encoding="text/html"></div><img src="a.png">'
untagged "UI-EST-31 an annotation-xml leaves the p open at a stray </p> (a regression guard: it passes before UI-EST-31 too)" "" '<div data-ds="DS-D"><math><annotation-xml></p><img src="a.png">'
untagged "UI-EST-29 UI-EST-31 an annotation-xml does not stop the end tag of a table" "1 button" '<table data-ds="DS-T"><tr><td><math><annotation-xml></table><button>z</button>'
untagged "UI-EST-30 the lookup of a foreign end tag stops at an html element" "" '<svg><g><foreignObject><span data-ds="DS-D"><svg></g><img src="a.png">'
untagged "UI-EST-30 a foreign element inside the html element is still found" "1 img" '<svg><foreignObject><span data-ds="DS-D"><svg><g></g></svg></span><img src="a.png">'
untagged "UI-EST-28 the end tag of a button closes through a div" "1 a" '<button data-ds="DS-B"><div></button><a href="#">x</a>'

# fuzz (UI-EST-20, UI-EST-22, UI-EST-23): seeded random nestings of html / svg / math / integration
# points / template / table parts with stray end tags. Every input sits in a tagged `section` that no
# generated tag can close, so (1) the reader never throws and (2) it never pops an element it did not
# open: no candidate may be reported untagged.
FUZZ_JS="$WORK_DIR/fuzz.cjs"
cat > "$FUZZ_JS" <<'FUZZ_EOF'
'use strict';
const { readFileTags } = require(process.argv[2]);
let seed = 20261029;
const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
// svg twice: foreign content is the point; the pool mixes integration points, barriers and implied-end names
const names = ['div', 'p', 'li', 'ul', 'svg', 'svg', 'foreignObject', 'desc', 'table', 'td', 'math', 'mi',
  'template', 'b', 'g', 'link', 'object', 'a', 'title', 'annotation-xml', 'caption', 'dd'];
const open = (nm) => `<${nm}${nm === 'annotation-xml' ? ' encoding="text/html"' : ''}${rnd(9) === 0 ? ' data-ds="DS-X"' : ''}${rnd(15) === 0 ? '/' : ''}>`;
const cases = 2000;
let tags = 0;
for (let c = 0; c < cases; c++) {
  let html = '<section data-ds="DS-ROOT">';
  const len = 4 + rnd(40);
  for (let i = 0; i < len; i++) {
    const r = rnd(10);
    const nm = names[rnd(names.length)];
    if (r < 5) html += open(nm);
    else if (r < 8) html += `</${nm}>`;
    else if (r === 8) html += rnd(2) === 0 ? '</p>' : '</br>';
    else html += '<button>z</button>';
  }
  let res;
  try { res = readFileTags(html); } catch (e) { console.log(`THROW case ${c}: ${e.message} on ${html}`); process.exit(1); }
  if (res.untagged.length > 0) { console.log(`POPPED case ${c}: ${JSON.stringify(res.untagged)} on ${html}`); process.exit(1); }
  tags += res.tags.length;
}
console.log(`ok ${cases} ${tags}`);
FUZZ_EOF
FUZZ_RC=0
FUZZ_OUT="$(node "$FUZZ_JS" "$EST" 2>&1)" || FUZZ_RC=$?
case "$FUZZ_OUT" in
  "ok 2000 "*) ;;
  *) fail "UI-EST-20 UI-EST-22 UI-EST-23 fuzz: the reader never throws and never pops an element it did not open" "$FUZZ_OUT" ;;
esac
assert_eq "UI-EST-20 UI-EST-22 UI-EST-23 fuzz exit code" "0" "$FUZZ_RC"

# reference fuzz (UI-EST-15, UI-EST-17, UI-EST-20, UI-EST-23, UI-EST-24, UI-EST-25, UI-EST-26, UI-EST-27, UI-EST-28, UI-EST-29, UI-EST-30, UI-EST-31): the same kind of seeded
# markup without any covering root, each tag on its own line. A short reference model written apart from
# the reader (one stack of {name, ns, ip, tagged}, the rules of the facts only) computes which `button`
# start tags have no tagged element open; the reader must report exactly those, so an element popped too
# early (a tagged inner ancestor left uncovered) or too late is seen. The pool keeps to names without
# implied end tags or formatting rules; `button` is the one special element in it (UI-EST-26).
REF_JS="$WORK_DIR/reffuzz.cjs"
cat > "$REF_JS" <<'REF_EOF'
'use strict';
const { readFileTags } = require(process.argv[2]);
const cases = Number(process.argv[3]);
let seed = 20261030;
const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 8) % n; };
// end tags only: names no start tag of this pool opens, so they are compared as stray end tags (UI-EST-20, UI-EST-22)
const strayEnds = ['cite', 'div', 'p', 'br', 'table', 'td', 'th', 'caption', 'html', 'body', 'object', 'applet', 'marquee', 'template'];
const names = ['span', 'abbr', 'label', 'button', 'button', 'svg', 'svg', 'math', 'g', 'foreignObject', 'desc', 'mi', 'annotation-xml'];
const lower = (s) => s.toLowerCase();
// UI-EST-27 and UI-EST-28 as written in the facts, kept apart from the reader's tables
const SPECIAL = new Set(('address applet area article aside base basefont bgsound blockquote body br button caption center col colgroup dd details dir div dl dt embed '
  + 'fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html iframe img input keygen li link listing main marquee menu meta '
  + 'nav noembed noframes noscript object ol p param plaintext pre script search section select source style summary table tbody td template textarea tfoot th thead '
  + 'title tr track ul wbr xmp').split(' '));
const TABLE_ENDS = new Set(['table', 'tr', 'td', 'th', 'tbody', 'thead', 'tfoot', 'caption']);
const OWN_STEPS = new Set(('a b big code em font i nobr s small strike strong tt u body html form p br li dd dt h1 h2 h3 h4 h5 h6 applet marquee object template '
  + 'address article aside blockquote button center details dialog dir div dl fieldset figcaption figure footer header hgroup listing main menu nav ol pre search section '
  + 'summary ul '
  + 'table tr td th tbody thead tfoot caption').split(' '));
const isIp = (nm, ns) => (ns === 'svg' && (nm === 'foreignobject' || nm === 'desc')) || (ns === 'math' && nm === 'mi');

// the reference model; returns the 1-based lines of the untagged buttons
function reference(toks) {
  const st = [];
  const out = [];
  const foreignMode = () => st.length > 0 && st[st.length - 1].ns !== null && !st[st.length - 1].ip;
  toks.forEach((t, idx) => {
    const line = idx + 1;
    const nm = lower(t.name);
    if (t.open) {
      if (foreignMode() && nm === 'span') while (foreignMode()) st.pop();
      let el;
      if (foreignMode()) el = { name: nm, ns: st[st.length - 1].ns, ip: false, tagged: t.tagged };
      else if (nm === 'svg' || nm === 'math') el = { name: nm, ns: nm, ip: false, tagged: t.tagged };
      else el = { name: nm, ns: null, ip: false, tagged: t.tagged };
      el.ip = el.ns !== null && isIp(nm, el.ns);
      if (el.ns === null && nm === 'button' && !t.tagged && !st.some((e) => e.tagged)) out.push(line);
      if (!(el.ns !== null && t.slash)) st.push(el);
      return;
    }
    const htmlSearch = () => {
      for (let k = st.length - 1; k >= 0; k--) {
        if (st[k].ns !== null) {
          if (st[k].ip) return;
          // a MathML annotation-xml without an HTML encoding is special and a scope marker (UI-EST-31); the
          // table parts have no such marker in their scope (UI-EST-29)
          if (st[k].name === 'annotation-xml' && st[k].ns === 'math' && !TABLE_ENDS.has(nm)) return;
          continue;
        }
        if (st[k].name === nm) { st.length = k; return; }
        // "any other end tag" stops at a special element and ignores the tag (UI-EST-26), but for the names
        // with steps of their own (UI-EST-28)
        if (SPECIAL.has(st[k].name) && !OWN_STEPS.has(nm)) return;
      }
    };
    // an integration point closes only while no HTML element is open inside it (UI-EST-17)
    const htmlInside = (k) => st.slice(k + 1).some((e) => e.ns === null);
    // a stray </p> or </br> ends the foreign content first (UI-EST-22); no p is ever open in this pool, so the
    // HTML reading that follows changes nothing
    if ((nm === 'p' || nm === 'br') && foreignMode()) while (foreignMode()) st.pop();
    let lastForeign = -1;
    for (let k = st.length - 1; k >= 0 && lastForeign < 0; k--) if (st[k].ns !== null) lastForeign = k;
    if (foreignMode()) {
      // the lookup among the open foreign elements stops at the nearest open HTML element (UI-EST-30); the
      // search then goes on among the HTML elements, and an integration point ends it
      for (let k = st.length - 1; k >= 0 && st[k].ns !== null; k--) {
        if (st[k].name === nm) { st.length = k; return; }
      }
      htmlSearch();
    } else if (lastForeign >= 0 && st[lastForeign].ip && st[lastForeign].name === nm) {
      // the end tag of the innermost integration point closes it only when no HTML element is open inside it
      if (!htmlInside(lastForeign)) st.length = lastForeign;
    } else if (!st.some((e) => e.ns !== null && e.name === nm)) {
      htmlSearch();
    }
  });
  return out;
}

let closes = 0;
let reached = 0;
let withMatch = 0;
for (let c = 0; c < cases; c++) {
  const toks = [];
  const len = 3 + rnd(30);
  for (let i = 0; i < len; i++) {
    const r = rnd(10);
    const name = r < 6 || rnd(3) !== 0 ? names[rnd(names.length)] : strayEnds[rnd(strayEnds.length)];
    toks.push(r < 6 ? { open: true, name, tagged: rnd(5) === 0, slash: rnd(12) === 0 } : { open: false, name });
  }
  const html = toks.map((t) => (t.open ? `<${t.name}${t.tagged ? ' data-ds="DS-X"' : ''}${t.slash ? '/' : ''}>` : `</${t.name}>`)).join('\n');
  const want = reference(toks);
  let got;
  try { got = readFileTags(html).untagged.map((u) => u.line); } catch (e) { console.log(`THROW case ${c}: ${e.message}`); process.exit(1); }
  if (got.join(',') !== want.join(',')) { console.log(`MISMATCH case ${c}: reader [${got}] reference [${want}] on ${JSON.stringify(html)}`); process.exit(1); }
  closes += toks.filter((t) => !t.open).length;
  reached += want.length;
  if (want.length > 0 && html.includes('<svg')) withMatch++;
}
console.log(`ok ${cases} ${closes} ${reached} ${withMatch}`);
REF_EOF
REF_RC=0
REF_OUT="$(node "$REF_JS" "$EST" 3000 2>&1)" || REF_RC=$?
case "$REF_OUT" in
  "ok 3000 "*) ;;
  *) fail "UI-EST-24 UI-EST-25 reference fuzz: the reader pops exactly the elements the reference model pops" "$REF_OUT" ;;
esac
assert_eq "UI-EST-24 UI-EST-25 reference fuzz exit code" "0" "$REF_RC"
# the reference fuzz must be able to fail: a reader whose foreign-content search ignores integration points
# (a copy in the work dir, next to its sibling module) has to be caught
cp "$REPO_ROOT/stack/ui/tooling/ui-linkage.cjs" "$WORK_DIR/ui-linkage.cjs"
cp "$REPO_ROOT/stack/ui/tooling/ui-entities.cjs" "$WORK_DIR/ui-entities.cjs"
sed 's/if (inForeign \&\& !el.ip) {/if (inForeign) {/' "$EST" > "$WORK_DIR/ui-estimate-broken.cjs"
if cmp -s "$EST" "$WORK_DIR/ui-estimate-broken.cjs"; then
  fail "UI-EST-25 reference fuzz mutant" "the mutation did not apply"
else
  MUT_RC=0
  node "$REF_JS" "$WORK_DIR/ui-estimate-broken.cjs" 3000 >/dev/null 2>&1 || MUT_RC=$?
  [ "$MUT_RC" -ne 0 ] || fail "UI-EST-25 reference fuzz mutant" "a reader that searches past an integration point passed the reference fuzz"
fi
sed 's/if (el.name === name) {/if (el.name === name \&\& !el.tagged) {/' "$EST" > "$WORK_DIR/ui-estimate-broken2.cjs"
if cmp -s "$EST" "$WORK_DIR/ui-estimate-broken2.cjs"; then
  fail "UI-EST-24 reference fuzz mutant" "the mutation did not apply"
else
  MUT_RC=0
  node "$REF_JS" "$WORK_DIR/ui-estimate-broken2.cjs" 3000 >/dev/null 2>&1 || MUT_RC=$?
  [ "$MUT_RC" -ne 0 ] || fail "UI-EST-24 reference fuzz mutant" "a reader that never closes a tagged match passed the reference fuzz"
fi
# one mutant per new rule: the fuzz must catch a reader without the stop at a special element (UI-EST-26), without
# the refusal to close an element that holds an HTML element (UI-EST-17), without the stop at a foreign
# annotation-xml (UI-EST-31) and without the stop of the foreign lookup at an HTML element (UI-EST-30)
mutant() { # <id> <sed script> <what the mutant lacks>
  sed "$2" "$EST" > "$WORK_DIR/ui-estimate-mutant-$1.cjs"
  if cmp -s "$EST" "$WORK_DIR/ui-estimate-mutant-$1.cjs"; then
    fail "$1 reference fuzz mutant" "the mutation did not apply"
  else
    MUT_RC=0
    node "$REF_JS" "$WORK_DIR/ui-estimate-mutant-$1.cjs" 3000 >/dev/null 2>&1 || MUT_RC=$?
    [ "$MUT_RC" -ne 0 ] || fail "$1 reference fuzz mutant" "a reader $3 passed the reference fuzz"
  fi
}
mutant UI-EST-26 's/ \&\& SPECIAL.has(el.name)) return \[\];/ \&\& false) return [];/' "without the stop at a special element"
mutant UI-EST-17 's/if (t.guard \&\& nest.htmlOpenInside(t.node)) return false;//' "that closes an element holding an HTML element"
mutant UI-EST-31 "s/el.name === 'annotation-xml' \&\& el.ns === 'math'/false/" "that crosses an annotation-xml"
mutant UI-EST-30 's/^          break;$/          ctx.length = k; return;/' "whose foreign lookup passes an HTML element"

# ---- G: reading is order-independent of the file system and does not write --------------------------
R="$(new_root g-order)"
put "$R" m/z.html '<a href="#">z</a>'
put "$R" m/B/y.html '<a href="#">y</a>'
put "$R" m/a.html '<a href="#">a</a>'
est "$R" m
assert_eq "UI-EST-3 UI-EST-10 files are read and untagged entries sorted in byte order of the path" "ui-estimate: 0 reused, 0 extended, 0 new, 3 untagged, 3 screens
UNTAGGED m/B/y.html:1 a
UNTAGGED m/a.html:1 a
UNTAGGED m/z.html:1 a
SCREEN B/y.html: none
SCREEN a.html: none
SCREEN z.html: none" "$OUT"
assert_eq "UI-EST-13 the estimate writes nothing into the mockup" "a.html B/y.html z.html" "$(cd "$R/m" && find . -type f | sed 's|^\./||' | sort -f | tr '\n' ' ' | sed 's/ $//')"

# ---- H: an untagged element is a finding by default, --allow-untagged keeps the report (UI-EST-9) ------
# est_strict runs without --allow-untagged, i.e. the default mode
est_strict() {
  _root="$1"; shift
  RC=0
  OUT="$(node "$EST" --root "$_root" "$@" 2>"$WORK_DIR/stderr")" || RC=$?
}
json_untagged() { printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s).untagged)))'; }
R="$(new_root h-strict)"
spec "$R" DS-BUTTON 1
put "$R" bad/index.html '<button data-ds="DS-BUTTON@1">ok</button>
<button>bare</button>'
put "$R" good/index.html '<button data-ds="DS-BUTTON@1">ok</button>'

est_strict "$R" bad
assert_eq "UI-EST-1 UI-EST-9 default: an untagged button is a finding, exit 1" "1" "$RC"
assert_eq "UI-EST-9 default: only the UNTAGGED line, no report" "UNTAGGED bad/index.html:2 button" "$OUT"
est "$R" bad
assert_eq "UI-EST-9 --allow-untagged: exit 0" "0" "$RC"
assert_eq "UI-EST-9 UI-EST-10 --allow-untagged: the report carries the UNTAGGED entry" "ui-estimate: 1 reused, 0 extended, 0 new, 1 untagged, 1 screens
REUSED base DS-BUTTON@1 x1
UNTAGGED bad/index.html:2 button
SCREEN index.html: none" "$OUT"
est_strict "$R" good
assert_eq "UI-EST-9 default: a fully tagged mockup exits 0" "0" "$RC"
assert_eq "UI-EST-10 default: a fully tagged mockup prints the report" "ui-estimate: 1 reused, 0 extended, 0 new, 0 untagged, 1 screens
REUSED base DS-BUTTON@1 x1
SCREEN index.html: none" "$OUT"
est "$R" good
assert_eq "UI-EST-9 --allow-untagged: a fully tagged mockup exits 0" "0" "$RC"
assert_eq "UI-EST-9 --allow-untagged: a fully tagged mockup prints the same report" "ui-estimate: 1 reused, 0 extended, 0 new, 0 untagged, 1 screens
REUSED base DS-BUTTON@1 x1
SCREEN index.html: none" "$OUT"

est_strict "$R" bad --json
assert_eq "UI-EST-1 UI-EST-9 UI-EST-11 default --json: an untagged button is a finding, exit 1" "1" "$RC"
assert_eq "UI-EST-9 UI-EST-11 default --json: findings are text lines, no JSON report" "UNTAGGED bad/index.html:2 button" "$OUT"
est "$R" bad --json
assert_eq "UI-EST-9 UI-EST-11 --allow-untagged --json: exit 0" "0" "$RC"
assert_eq "UI-EST-9 UI-EST-11 --allow-untagged --json: the untagged array has the entry" '[{"element":"button","file":"bad/index.html","line":2}]' "$(json_untagged)"
est_strict "$R" good --json
assert_eq "UI-EST-9 UI-EST-11 default --json: a fully tagged mockup exits 0" "0" "$RC"
assert_eq "UI-EST-11 default --json: a fully tagged mockup has an empty untagged array" '[]' "$(json_untagged)"
est "$R" good --json
assert_eq "UI-EST-9 UI-EST-11 --allow-untagged --json: a fully tagged mockup exits 0" "0" "$RC"
est_strict "$R" bad --nope --allow-untagged
assert_eq "UI-EST-1 an unknown option still exits 2 next to --allow-untagged" "2" "$RC"

# ---- G: similar existing elements next to each new one (UI-EST-32..37) -------------------------
# el <root> <where> <ID> <states> <events> <slots> <sample text> [<extends>]: writes a base element when <where> is
# $PAL (the passport design/<lower>.json of its entity folder), or the draft spec <where>/<ID>.json when <where>
# is a mockup folder (its files in design/draft/, outside every entity and outside the mockup, which is read as
# HTML), with one sample per state, all holding the text
el() {
  _lower="$(printf '%s' "$3" | tr 'A-Z' 'a-z')"
  if [ "$2" = "$PAL" ]; then
    _dir="src/ui/base/controls/$_lower/design"; _css="$_dir/$_lower.css"; _smp="$_dir/samples"; _json="$_dir/$_lower.json"; _pre=""
  else
    _dir="design/draft"; _css="$_dir/$_lower.css"; _smp="$_dir"; _json="$2/$3.json"; _pre="$_lower-"
  fi
  put "$1" "$_css" "/* styles */"
  _st=""; _ev=""; _sl=""; _sep=""
  for _s in $4; do
    put "$1" "$_smp/$_pre$_s.html" "$7"
    _st="$_st$_sep{ \"name\": \"$_s\", \"sample\": \"$_smp/$_pre$_s.html\" }"; _sep=", "
  done
  _sep=""
  for _e in $5; do _ev="$_ev$_sep{ \"name\": \"$_e\", \"meaning\": \"m\" }"; _sep=", "; done
  _sep=""
  for _t in $6; do _sl="$_sl$_sep{ \"name\": \"$_t\", \"purpose\": \"p\" }"; _sep=", "; done
  _ext=""
  [ -z "${8:-}" ] || _ext="\"extends\": \"$8\","
  put "$1" "$_json" "{ \"level\": \"base\", \"id\": \"$3\", \"version\": 1, $_ext \"sizes\": [], \"variants\": [], \"states\": [$_st], \"events\": [$_ev], \"textSlots\": [$_sl], \"styles\": [\"$_css\"] }"
}
PAL=@palette
R="$(new_root g-similar)"
el "$R" $PAL DS-COMBOBOX "default open" "select input" "" '<div role="combobox"></div>'
el "$R" $PAL DS-PANEL "static" "" "" '<section>no role</section>'
put "$R" m/index.html '<div data-ds="DS-LOOKUP">x</div><button data-ds="DS-PANEL">y</button>'
el "$R" m DS-LOOKUP "default open" "select" "" '<div role="combobox"></div>'
est "$R" m
# features: LOOKUP {state:default, state:open, event:select, role:combobox}, COMBOBOX the same plus event:input,
# so the intersection is 4 and the union 5; PANEL {state:static} shares nothing
assert_eq "UI-EST-32 UI-EST-33 the score is intersection over union, two decimals, and a score of 0 is not listed" "ui-estimate: 1 reused, 0 extended, 1 new, 0 untagged, 1 screens
REUSED base DS-PANEL@1 x1
NEW base DS-LOOKUP x1
SIMILAR DS-LOOKUP DS-COMBOBOX 0.80
SCREEN index.html: none" "$OUT"
assert_eq "UI-EST-34 exit code with a usable draft" "0" "$RC"
est "$R" m --json
assert_eq "UI-EST-38 UI-EST-12 UI-EST-33 JSON: the new entry lists the similar element with its score" '[{"count":1,"id":"DS-LOOKUP","level":"base","similar":[{"id":"DS-COMBOBOX","score":"0.80"}],"similarReason":null}]' "$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s).new)))')"
# the exit code and the other lines are those of the same mockup without the draft (UI-EST-34, UI-EST-37)
est_strict "$R" m
# the level of a new entry is the level of its usable draft (UI-EST-39), so that one word of the NEW line is masked
_with_rc="$RC"; _with_out="$(printf '%s\n' "$OUT" | grep -v '^SIMILAR ' | sed 's/^NEW [a-z]* /NEW <level> /')"
rm "$R/m/DS-LOOKUP.json"
est_strict "$R" m
assert_eq "UI-EST-34 the exit code is the one without the draft" "$RC" "$_with_rc"
assert_eq "UI-EST-34 UI-EST-37 every line but the SIMILAR ones, and the level word of a NEW line, is the output without the draft" "$(printf '%s\n' "$OUT" | grep -v '^SIMILAR ' | sed 's/^NEW [a-z]* /NEW <level> /')" "$_with_out"
assert_eq "UI-EST-37 a missing draft spec is a no-data line, not a finding" "ui-estimate: 1 reused, 0 extended, 1 new, 0 untagged, 1 screens
REUSED base DS-PANEL@1 x1
NEW unknown DS-LOOKUP x1
SIMILAR DS-LOOKUP no data: no draft spec m/DS-LOOKUP.json
SCREEN index.html: none" "$OUT"
assert_eq "UI-EST-37 a missing draft: exit 0" "0" "$RC"
est "$R" m --json
assert_eq "UI-EST-38 UI-EST-12 UI-EST-37 JSON: no data is similar null with the reason" '[{"count":1,"id":"DS-LOOKUP","level":null,"similar":null,"similarReason":"no draft spec m/DS-LOOKUP.json"}]' "$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s).new)))')"
# an invalid draft: not JSON, a missing key, an extends of no palette element
put "$R" m/DS-LOOKUP.json '{ not json'
est "$R" m
assert_eq "UI-EST-37 an invalid draft (not JSON): exit 0" "0" "$RC"
case "$OUT" in *"SIMILAR DS-LOOKUP no data: draft spec m/DS-LOOKUP.json is invalid: not valid JSON"*) ;; *) fail "UI-EST-37 an invalid draft (not JSON) is a no-data line" "$OUT" ;; esac
put "$R" m/DS-LOOKUP.json '{ "level": "base", "id": "DS-LOOKUP" }'
est "$R" m
case "$OUT" in *'SIMILAR DS-LOOKUP no data: draft spec m/DS-LOOKUP.json is invalid: missing required key "version"'*) ;; *) fail "UI-EST-37 an invalid draft (missing key) is a no-data line" "$OUT" ;; esac
el "$R" m DS-LOOKUP "default" "" "" '<div role="combobox"></div>' "DS-GHOST@1"
est "$R" m
case "$OUT" in *"SIMILAR DS-LOOKUP no data: draft spec m/DS-LOOKUP.json is invalid:"*"DS-GHOST"*) ;; *) fail "UI-EST-35 UI-EST-37 a draft extending no palette element is a no-data line" "$OUT" ;; esac
assert_eq "UI-EST-37 an invalid draft is no finding: exit 0" "0" "$RC"
# a draft with extends is resolved against the palette (UI-EST-35): it inherits the base entries, so its own
# empty lists score as the base itself
el "$R" m DS-LOOKUP "" "" "" '<p></p>' "DS-COMBOBOX@1"
est "$R" m
assert_eq "UI-EST-35 UI-EST-32 a draft that extends scores through the resolved contract" "ui-estimate: 1 reused, 0 extended, 1 new, 0 untagged, 1 screens
REUSED base DS-PANEL@1 x1
NEW base DS-LOOKUP x1
SIMILAR DS-LOOKUP DS-COMBOBOX 0.80
SCREEN index.html: none" "$OUT"
# the palette element is read through its resolved contract too: a derived element inherits states and events
el "$R" $PAL DS-DERIVED "" "" "" '<p></p>' "DS-COMBOBOX@1"
est "$R" m
assert_eq "UI-EST-32 a derived palette element is scored through its resolved contract (its roles from its own samples only, never the base's)" "ui-estimate: 1 reused, 0 extended, 1 new, 0 untagged, 1 screens
REUSED base DS-PANEL@1 x1
NEW base DS-LOOKUP x1
SIMILAR DS-LOOKUP DS-DERIVED 1.00
SIMILAR DS-LOOKUP DS-COMBOBOX 0.80
SCREEN index.html: none" "$OUT"
# draft files are not html and the palette is never written (UI-EST-35, UI-EST-13)
assert_eq "UI-EST-35 the draft file is no palette entry" "no" "$([ -e "$R/src/ui/base/controls/ds-lookup/design/ds-lookup.json" ] && echo yes || echo no)"

# none listed: nothing in common, the line says so (UI-EST-33)
R="$(new_root g-none)"
el "$R" $PAL DS-PANEL "static" "" "" '<section></section>'
put "$R" m/index.html '<div data-ds="DS-ODD">x</div>'
el "$R" m DS-ODD "odd" "" "" '<i></i>'
est "$R" m
assert_eq "UI-EST-33 no element with a score above 0: the output says none" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-ODD x1
SIMILAR DS-ODD none
SCREEN index.html: none" "$OUT"
est "$R" m --json
assert_eq "UI-EST-38 UI-EST-12 UI-EST-33 JSON: none listed is an empty array" '[{"count":1,"id":"DS-ODD","level":"base","similar":[],"similarReason":null}]' "$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s).new)))')"

# at most three, by score descending, equal scores in byte order of the ID (UI-EST-33)
R="$(new_root g-top3)"
el "$R" $PAL DS-E "default" "a" "" '<i></i>'
el "$R" $PAL DS-D "default" "a" "" '<i></i>'
el "$R" $PAL DS-C "default" "a b" "" '<i></i>'
el "$R" $PAL DS-B "default" "a" "" '<i></i>'
el "$R" $PAL DS-A "default" "a b c" "" '<i></i>'
put "$R" m/index.html '<div data-ds="DS-NEW">x</div>'
el "$R" m DS-NEW "default" "a" "" '<i></i>'
est "$R" m
assert_eq "UI-EST-33 three at most, by score descending, ties in byte order of the ID" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-B 1.00
SIMILAR DS-NEW DS-D 1.00
SIMILAR DS-NEW DS-E 1.00
SCREEN index.html: none" "$OUT"

# roles: explicit values only, web and React Native props; an implicit role of a native tag is not counted (UI-EST-36)
R="$(new_root g-roles)"
el "$R" $PAL DS-WEB "default" "" "" '<div role="tablist"></div><span aria-role="x" data-role="y"></span>'
el "$R" $PAL DS-RN "default" "" "" "<View accessibilityRole=\"tab\" role={'listbox'} />"
el "$R" $PAL DS-NATIVE "default" "" "" '<button></button><select></select>'
put "$R" m/index.html '<div data-ds="DS-NEW">x</div>'
el "$R" m DS-NEW "default" "" "" '<div role="tablist"></div>'
est "$R" m
assert_eq "UI-EST-36 an explicit web role counts, aria-role and data-role do not, an implicit native role is not counted" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-WEB 1.00
SIMILAR DS-NEW DS-NATIVE 0.50
SIMILAR DS-NEW DS-RN 0.25
SCREEN index.html: none" "$OUT"
el "$R" m DS-NEW "default" "" "" '<View accessibilityRole="tab" role="listbox" />'
est "$R" m
assert_eq "UI-EST-36 the React Native role and accessibilityRole props count" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-RN 1.00
SIMILAR DS-NEW DS-NATIVE 0.33
SIMILAR DS-NEW DS-WEB 0.25
SCREEN index.html: none" "$OUT"

# role attribute names are case-insensitive, a value is trimmed and an empty one adds nothing (UI-EST-36)
R="$(new_root g-rolecase)"
el "$R" $PAL DS-PAL "default" "" "" '<div ROLE="tablist"></div><View accessibilityrole="tab" />'
put "$R" m/index.html '<div data-ds="DS-NEW">x</div>'
el "$R" m DS-NEW "default" "" "" '<div role="tablist"></div><View accessibilityRole="tab" />'
est "$R" m
assert_eq "UI-EST-36 ROLE= and accessibilityrole= count: the roles of both samples are equal" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-PAL 1.00
SCREEN index.html: none" "$OUT"
R="$(new_root g-rolepad)"
el "$R" $PAL DS-PAL "default" "" "" '<div role="  tablist  "></div><div role=""></div><div role="   "></div>'
put "$R" m/index.html '<div data-ds="DS-NEW">x</div>'
el "$R" m DS-NEW "default" "" "" '<div role="tablist"></div>'
est "$R" m
assert_eq "UI-EST-36 a padded role value is trimmed and an empty or blank one adds no feature" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-PAL 1.00
SCREEN index.html: none" "$OUT"

# a draft with a leading byte order mark is read, not invalid (UI-EST-37)
{ printf '\357\273\277'; cat "$R/m/DS-NEW.json"; } > "$WORK_DIR/bom-draft.json"
cp "$WORK_DIR/bom-draft.json" "$R/m/DS-NEW.json"
est "$R" m
assert_eq "UI-EST-37 a BOM-prefixed draft spec is validated without the mark" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-PAL 1.00
SCREEN index.html: none" "$OUT"

# Read failures that cannot be made portably with file modes are injected: a preload patches fs for the one
# path named by an environment variable, and the real CLI runs, so the exit code is the real one
cat > "$WORK_DIR/fs-fail.cjs" <<'EOF'
const fs = require('fs');
const readFileSync = fs.readFileSync;
const realpathSync = fs.realpathSync;
const failRead = process.env.EST_FAIL_READ;
const failReal = process.env.EST_FAIL_REALPATH;
fs.readFileSync = function (p, ...rest) {
  if (failRead && typeof p === 'string' && p.replace(/\\/g, '/').endsWith(failRead)) throw new Error('injected read failure');
  return readFileSync.call(this, p, ...rest);
};
fs.realpathSync = Object.assign(function (p, ...rest) {
  if (failReal && typeof p === 'string' && p.replace(/\\/g, '/').endsWith(failReal)) throw new Error('injected resolve failure');
  return realpathSync.call(this, p, ...rest);
}, realpathSync);
EOF
est_fail() {
  _root="$1"; shift
  RC=0
  OUT="$(node -r "$WORK_DIR/fs-fail.cjs" "$EST" --root "$_root" --allow-untagged "$@" 2>"$WORK_DIR/stderr")" || RC=$?
}
R="$(new_root g-unreadable)"
el "$R" $PAL DS-PAL "default" "" "" '<div role="tablist"></div>'
put "$R" m/index.html '<div data-ds="DS-NEW">x</div>'
el "$R" m DS-NEW "default" "" "" '<div role="tablist"></div>'
est "$R" m
_base_rc="$RC"
assert_eq "UI-EST-34 baseline: both samples readable, the roles match" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-PAL 1.00
SCREEN index.html: none" "$OUT"
EST_FAIL_READ="ds-pal/design/samples/default.html" est_fail "$R" m
assert_eq "UI-EST-34 an unreadable sample is skipped for the roles only: the element is still scored by its states" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW base DS-NEW x1
SIMILAR DS-NEW DS-PAL 0.50
SCREEN index.html: none" "$OUT"
assert_eq "UI-EST-34 an unreadable sample leaves the exit code as it was" "$_base_rc" "$RC"
EST_FAIL_REALPATH="ds-new-default.html" est_fail "$R" m
assert_eq "UI-EST-37 a validation that throws is the unreadable reason, in the text form" "ui-estimate: 0 reused, 0 extended, 1 new, 0 untagged, 1 screens
NEW unknown DS-NEW x1
SIMILAR DS-NEW no data: draft spec m/DS-NEW.json is unreadable: injected resolve failure
SCREEN index.html: none" "$OUT"
assert_eq "UI-EST-37 an unreadable draft is no finding: the exit code is as it was" "$_base_rc" "$RC"

# ---- M: the level of each entry, its sort, and the screens array (UI-EST-39, UI-EST-40) -----------------------
R="$(new_root m-levels)"
spec "$R" DS-ZED 1
block_spec "$R" DS-ALPHA 1 '["DS-ZED"]'
spec "$R" DS-MID 2
put "$R" m/index.html '<div data-ds="DS-ALPHA@1"></div>
<div data-ds="DS-ZED@1"></div>
<div data-ds="DS-MID@2" data-ds-change="adds size xl"></div>
<div data-ds="DS-NEWB"></div>
<div data-ds="DS-NEWK"></div>
<div data-ds="DS-NODRAFT"></div>
<div data-ds="DS-NOLEVEL"></div>
<div data-ds="DS-SCREEN"></div>'
put "$R" m/sub/other.html '<div data-ds="DS-ZED"></div><div data-ds="DS-ALPHA"></div><div data-ds="DS-NEWK"></div>'
put "$R" m/empty.html '<p>no tagged element</p>'
el "$R" m DS-NEWB "default" "" "" '<i></i>'
put "$R" design/draft/ds-newk.css "/* s */"
put "$R" design/draft/ds-newk-default.html "<i></i>"
put "$R" m/DS-NEWK.json '{ "level": "block", "id": "DS-NEWK", "version": 1, "builtFrom": ["DS-ZED"], "sizes": [], "variants": [],
  "states": [{ "name": "default", "sample": "design/draft/ds-newk-default.html" }], "events": [], "textSlots": [], "styles": ["design/draft/ds-newk.css"] }'
put "$R" m/DS-NOLEVEL.json '{ "id": "DS-NOLEVEL", "version": 1 }'
put "$R" m/DS-SCREEN.json '{ "level": "screen", "id": "DS-SCREEN" }'
est "$R" m
assert_eq "UI-EST-40 the report is no finding: exit 0" "0" "$RC"
assert_eq "UI-EST-10 UI-EST-39 the summary line counts the screens" "ui-estimate: 2 reused, 1 extended, 5 new, 0 untagged, 3 screens" "$(printf '%s\n' "$OUT" | sed -n 1p)"
assert_eq "UI-EST-39 a reused entry carries its level and sorts by level before ID: the base DS-ZED before the block DS-ALPHA" "REUSED base DS-ZED@1 x2
REUSED block DS-ALPHA@1 x2" "$(printf '%s\n' "$OUT" | grep '^REUSED ')"
assert_eq "UI-EST-39 an extended entry carries the level of its palette element" "EXTENDED base DS-MID@2 x1: adds size xl" "$(printf '%s\n' "$OUT" | grep '^EXTENDED ')"
assert_eq "UI-EST-39 a new entry carries the level of its draft spec (base, block), unknown for a missing, a level-less and a screen-level draft, sorted base, block, unknown then ID" "NEW base DS-NEWB x1
NEW block DS-NEWK x2
NEW unknown DS-NODRAFT x1
NEW unknown DS-NOLEVEL x1
NEW unknown DS-SCREEN x1" "$(printf '%s\n' "$OUT" | grep '^NEW ')"
assert_eq "UI-EST-40 UI-EST-10 one SCREEN line per HTML file, sorted by file, each with the sorted block IDs it tags (a base element, an unknown level and a level-less draft never listed), none for an empty list; the lines come last" "SCREEN empty.html: none
SCREEN index.html: DS-ALPHA DS-NEWK
SCREEN sub/other.html: DS-ALPHA DS-NEWK" "$(printf '%s\n' "$OUT" | tail -n 3)"
est "$R" m --json
J="$OUT"
jq_() { printf '%s' "$J" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s);console.log(JSON.stringify(eval(process.argv[1])))})' "$1"; }
assert_eq "UI-EST-39 UI-EST-12 JSON: reused and extended entries have a level key" '[["DS-ZED","base"],["DS-ALPHA","block"]]' "$(jq_ 'm.reused.map((e)=>[e.id,e.level])')"
assert_eq "UI-EST-39 UI-EST-12 JSON: extended entry level" '[["DS-MID","base"]]' "$(jq_ 'm.extended.map((e)=>[e.id,e.level])')"
assert_eq "UI-EST-39 UI-EST-12 JSON: new entries have the level of the draft or null, in the order base, block, null" '[["DS-NEWB","base"],["DS-NEWK","block"],["DS-NODRAFT",null],["DS-NOLEVEL",null],["DS-SCREEN",null]]' "$(jq_ 'm.new.map((e)=>[e.id,e.level])')"
assert_eq "UI-EST-40 UI-EST-11 JSON: the screens array, one {blocks, file} per HTML file sorted by file" '[{"blocks":[],"file":"empty.html"},{"blocks":["DS-ALPHA","DS-NEWK"],"file":"index.html"},{"blocks":["DS-ALPHA","DS-NEWK"],"file":"sub/other.html"}]' "$(jq_ 'm.screens')"
assert_eq "UI-EST-11 UI-EST-40 the top-level keys with the screens array, in byte order" "extended,mockup,new,reused,screens,untagged,version" "$(jq_ 'Object.keys(m).join(",")' | tr -d '"')"
est_strict "$R" m
assert_eq "UI-EST-40 the screens add no finding and change no exit code: the default mode exits 0 as well" "0" "$RC"

# a mockup with no tagged block still has one empty screens entry per file; an untagged element stays a finding by default (UI-EST-9)
R="$(new_root m-screens-flat)"
spec "$R" DS-BUTTON 1
put "$R" m/index.html '<button data-ds="DS-BUTTON@1">x</button>'
est "$R" m --json
J="$OUT"
assert_eq "UI-EST-40 a file that tags only a base element has an empty blocks array" '[{"blocks":[],"file":"index.html"}]' "$(jq_ 'm.screens')"

# ---- N: a directory of the old layout is never an empty palette (UI-EST-2, UI-EST-1, UI-ENT-6) ---------------
R="$(new_root n-old-layout)"
spec "$R" DS-BUTTON 1
put "$R" design/palette/DS-OLD.json "{}"
put "$R" m/index.html '<button data-ds="DS-BUTTON@1">x</button>'
est "$R" m
assert_eq "UI-EST-2 UI-ENT-6 a directory of the old layout under --root: usage error, exit 2" "2" "$RC"
assert_eq "UI-EST-2 UI-ENT-6 and no report on stdout" "" "$OUT"
case "$(cat "$WORK_DIR/stderr")" in *"design/palette"*"Migrating from the old layout"*"stack/ui/README.md"*) ;; *) fail "UI-ENT-6 the message names the directory and the migration section" "$(cat "$WORK_DIR/stderr")" ;; esac
est "$R" m --json
assert_eq "UI-EST-2 the same with --json: exit 2" "2" "$RC"

# a layout block with an empty builtFrom is a palette entity like any other (UI-STP-5, UI-STR-18)
R="$(new_root f-layout-block)"
block_spec "$R" DS-STACK 2 "[]"
put "$R" m/index.html '<div data-ds="DS-STACK@2">x</div>'
est "$R" m
assert_eq "UI-STP-5 UI-STR-18 a block with an empty builtFrom is reused, no crash and no finding" "ui-estimate: 1 reused, 0 extended, 0 new, 0 untagged, 1 screens
REUSED block DS-STACK@2 x1
SCREEN index.html: DS-STACK" "$OUT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: ui-estimate - the four groups (reused, extended, new, untagged) in exact text and JSON bytes, the empty-group and absent-palette shapes, BADTAG / STALE / EMPTY / MALFORMED findings with exit 1 and no report, the usage errors with exit 2, and an adversarial HTML reader table (comments, script and its escaped pairs, style, template, raw-text elements, attribute values, entities, CDATA, truncated tags, line numbers, implied end tags)"
