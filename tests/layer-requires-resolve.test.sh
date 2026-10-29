#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for the layer-requirement resolution (the `requires` key of stack/<name>/layer.json),
# run through `node tooling/layer-roles.cjs resolve` against small synthetic source repositories. No
# bootstrap run, so it is fast; the end-to-end behaviour (the printed line, the manifest, a re-run, the
# target left untouched) is tests/layer-requires-bootstrap.test.sh.
#
# Facts covered:
#   VEN-LREQ-1   `requires` is an array in the same manifest as `roles`; absent or empty requires nothing;
#                a manifest with requires and no roles is valid; the role reader keeps the key
#   VEN-LREQ-2   a required layer is named stack/<name>; core and tooling are unknown; a repeat counts once
#   VEN-LREQ-3   a selection pulls in its requirements transitively; a layer without a manifest requires
#                nothing; a layer reached twice is selected once
#   VEN-LREQ-4   one auto line per auto-included layer, naming the first requirer; nothing for a layer
#                that was requested or is already in the set read from the manifest
#   VEN-LREQ-5   the effective set is deterministic: requested layers in order, then discovery order
#   VEN-LREQ-6   dropping a vendored required layer while a dependent stays is refused, naming both
#   VEN-LREQ-7   an unknown or malformed required layer is refused, naming the declaring layer
#   VEN-LREQ-8   a cycle, a self-requirement included, is refused, naming the layers in order
#   VEN-LREQ-9   an invalid manifest of a layer being resolved is refused in the same pass
#   VEN-LREQ-11  layers declaring no requirement (the real docs, java, modules included) resolve to the
#                set as given, with no auto line
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job
# (POSIX tools only). Needs bash, git, node on PATH; no network.
#
# Usage: bash tests/layer-requires-resolve.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
READER="$REPO_ROOT/tooling/layer-roles.cjs"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-requires-resolve-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }

# ---- the synthetic source: layers are directories under stack/, each with a note and a manifest ------
SRC="$WORK_DIR/src"
mkdir -p "$SRC"
# mk_layer <name> [manifest-json]: stack/<name> with one file; the manifest only when given.
mk_layer() {
  mkdir -p "$SRC/stack/$1"
  printf '# %s\n' "$1" > "$SRC/stack/$1/note.md"
  if [ $# -ge 2 ]; then printf '%s\n' "$2" > "$SRC/stack/$1/layer.json"; fi
}
mk_layer base                                   # no manifest at all
mk_layer base2 '{"roles": []}'                   # a manifest without requires
mk_layer web '{"requires": ["stack/base"]}'      # requires and no roles
mk_layer mobile '{"requires": ["stack/base", "stack/base"], "futureKey": 1}'   # a repeat counts once
mk_layer both '{"requires": ["stack/web", "stack/mobile"]}'
mk_layer chain3 '{"requires": ["stack/chain2"]}'
mk_layer chain2 '{"requires": ["stack/web"]}'
mk_layer withroles '{"requires": ["stack/base"], "roles": []}'
mk_layer empty_req '{"requires": []}'
mk_layer unk '{"requires": ["stack/nope"]}'
mk_layer unkcore '{"requires": ["core"]}'
mk_layer unkform '{"requires": ["ui"]}'
mk_layer unkdeep '{"requires": ["stack/a/b"]}'
mk_layer notarray '{"requires": "stack/base"}'
mk_layer notstring '{"requires": ["stack/base", 3]}'
mk_layer badjson '{ "requires": [ '
mk_layer notobj '[1]'
mk_layer selfreq '{"requires": ["stack/selfreq"]}'
mk_layer cyca '{"requires": ["stack/cycb"]}'
mk_layer cycb '{"requires": ["stack/cycc"]}'
mk_layer cycc '{"requires": ["stack/cyca"]}'
mk_layer entry '{"requires": ["stack/cyca"]}'
mkdir -p "$SRC/stack/emptydir"                   # a directory with no tracked file: does not exist at the tag
mk_layer toempty '{"requires": ["stack/emptydir"]}'
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "fixture source"

# resolve <layers> [current]: sets OUT (stdout+stderr) and RC. The implicit core,tooling is part of <layers>
# exactly as bootstrap.sh passes it.
resolve() {
  RC=0
  if [ $# -ge 2 ]; then
    OUT="$(node "$READER" resolve --source "$SRC" --tag HEAD --layers "core,tooling${1:+,$1}" --current "$2" 2>&1)" || RC=$?
  else
    OUT="$(node "$READER" resolve --source "$SRC" --tag HEAD --layers "core,tooling${1:+,$1}" 2>&1)" || RC=$?
  fi
}
TAB="$(printf '\t')"
first_line() { printf '%s\n' "$1" | sed -n 1p; }
auto_lines() { printf '%s\n' "$1" | sed -n '2,$p'; }

# ---- A: auto-include, one level and transitive (VEN-LREQ-3, 4) -------------------------------------
resolve "stack/web"
assert_eq "A1 exit" "0" "$RC"
assert_eq "A1 the required layer joins the set after the requested one" "core,tooling,stack/web,stack/base" "$(first_line "$OUT")"
assert_eq "A1 one line naming the layer and who required it" "auto${TAB}stack/base${TAB}stack/web" "$(auto_lines "$OUT")"

resolve "stack/chain3"
assert_eq "A2 transitive: discovery order" "core,tooling,stack/chain3,stack/chain2,stack/web,stack/base" "$(first_line "$OUT")"
assert_eq "A2 transitive: each line names its direct requirer" \
  "auto${TAB}stack/chain2${TAB}stack/chain3
auto${TAB}stack/web${TAB}stack/chain2
auto${TAB}stack/base${TAB}stack/web" "$(auto_lines "$OUT")"

resolve "stack/both"
assert_eq "A3 a layer reached by several paths is selected once" "core,tooling,stack/both,stack/web,stack/mobile,stack/base" "$(first_line "$OUT")"
assert_eq "A3 and announced once, with the first requirer" \
  "auto${TAB}stack/web${TAB}stack/both
auto${TAB}stack/mobile${TAB}stack/both
auto${TAB}stack/base${TAB}stack/web" "$(auto_lines "$OUT")"

resolve "stack/mobile"
assert_eq "A4 a name repeated in one array counts once" "core,tooling,stack/mobile,stack/base" "$(first_line "$OUT")"
resolve "stack/withroles"
assert_eq "A4 a manifest with requires and an empty roles array requires too" "core,tooling,stack/withroles,stack/base" "$(first_line "$OUT")"

# ---- B: deterministic order, nothing announced for a layer already in the set (VEN-LREQ-4, 5, 3) ----
resolve "stack/web,stack/base"
S1="$(first_line "$OUT")"
assert_eq "B1 a requirement listed after its dependent is requested, not announced" "" "$(auto_lines "$OUT")"
resolve "stack/base,stack/web"
assert_eq "B1 a requirement listed before its dependent is requested, not announced" "" "$(auto_lines "$OUT")"
assert_eq "B2 the requested order is kept (web, base)" "core,tooling,stack/web,stack/base" "$S1"
assert_eq "B2 the requested order is kept (base, web)" "core,tooling,stack/base,stack/web" "$(first_line "$OUT")"
resolve "stack/web"
A="$(first_line "$OUT")"
resolve "stack/web"
assert_eq "B3 the same request yields the same line" "$A" "$(first_line "$OUT")"
resolve "stack/web,stack/base"
assert_eq "B4 a set read back from a manifest (the effective set) announces nothing" "" "$(auto_lines "$OUT")"

# ---- C: orphaning (VEN-LREQ-6) ------------------------------------------------------------------
# The second argument is the target's recorded set; the first is the full wanted set of an explicit --layers.
resolve "stack/web" "core,tooling,stack/web,stack/base"
assert_eq "C1 a dependent kept with its vendored requirement dropped is refused" "1" "$RC"
assert_has "C1 the message names the dependent" "$OUT" "keeps stack/web"
assert_has "C1 the message names the required layer" "$OUT" "drops stack/base"
assert_has "C1 and states both must stay or both must go" "$OUT" "both must stay or both must go"
resolve "stack/chain3" "core,tooling,stack/chain3,stack/chain2,stack/web,stack/base"
assert_eq "C2 dropping requirements of a kept layer, transitive ones included, is refused" "1" "$RC"
assert_has "C2 the message names the kept layer" "$OUT" "keeps stack/chain3"
resolve "stack/web,stack/base" "core,tooling,stack/web,stack/base"
assert_eq "C3 keeping both is fine" "0" "$RC"
resolve "" "core,tooling,stack/web,stack/base"
assert_eq "C4 dropping both is fine" "0" "$RC"
assert_eq "C4 and yields the bare pair" "core,tooling" "$(first_line "$OUT")"
resolve "stack/web" "core,tooling"
assert_eq "C5 a requirement that is not vendored is auto-included instead" "0" "$RC"
assert_eq "C5 and announced" "auto${TAB}stack/base${TAB}stack/web" "$(auto_lines "$OUT")"
resolve "stack/web" "core,tooling,stack/web"
assert_eq "C6 a requirement a newer tag added to a vendored dependent is auto-included" "0" "$RC"
assert_eq "C6 and announced" "auto${TAB}stack/base${TAB}stack/web" "$(auto_lines "$OUT")"
resolve "stack/web"
assert_eq "C7 without --current (a set read back from the manifest) nothing is refused" "0" "$RC"
resolve "stack/base2" "core,tooling,stack/base2,stack/base"
assert_eq "C8 dropping a vendored layer nobody requires is not an orphaning" "0" "$RC"

CR="$(printf '\r')"
resolve "stack/web" "core,tooling,stack/web,stack/base${CR}"
assert_eq "C9 a recorded layer carrying a trailing CR (CRLF manifest) still counts as vendored" "1" "$RC"
assert_has "C9 and the orphaning refusal names it" "$OUT" "drops stack/base"

# ---- D: unknown and malformed requirements (VEN-LREQ-7, 2, 9) --------------------------------------
resolve "stack/unk"
assert_eq "D1 a required layer absent at the tag is refused" "1" "$RC"
assert_has "D1 the message names the declaring layer and the unknown name" "$OUT" 'stack/unk/layer.json requires "stack/nope"'
resolve "stack/toempty"
assert_eq "D2 a required layer that is empty at the tag is refused" "1" "$RC"
assert_has "D2 the message names the declaring layer and the name" "$OUT" 'stack/toempty/layer.json requires "stack/emptydir"'
resolve "stack/unkcore"
assert_eq "D3 core is never a required layer" "1" "$RC"
assert_has "D3 the message names core" "$OUT" 'stack/unkcore/layer.json requires "core"'
resolve "stack/unkform"
assert_eq "D4 a name not of the stack/<name> form is refused" "1" "$RC"
assert_has "D4 the message names the name" "$OUT" 'stack/unkform/layer.json requires "ui"'
resolve "stack/unkdeep"
assert_eq "D5 a nested path is not a layer name" "1" "$RC"
resolve "stack/notarray"
assert_eq "D6 requires that is not an array is refused" "1" "$RC"
assert_has "D6 the message names the layer and the key" "$OUT" 'stack/notarray/layer.json: "requires" must be an array of layer names'
resolve "stack/notstring"
assert_eq "D7 an element that is not a string is refused" "1" "$RC"
assert_has "D7 the message names the layer and the key" "$OUT" 'stack/notstring/layer.json: "requires" must be an array of layer names'
resolve "stack/badjson"
assert_eq "D8 a manifest that is not valid JSON is refused in the resolution pass" "1" "$RC"
assert_has "D8 the message names the manifest" "$OUT" "stack/badjson/layer.json: not valid JSON"
resolve "stack/notobj"
assert_eq "D9 a manifest that is not an object is refused" "1" "$RC"
resolve "stack/web,stack/unk"
assert_eq "D10 an unknown requirement of one layer refuses the whole selection" "1" "$RC"
assert_eq "D10 and no result line is printed" "no" "$(case "$OUT" in core,*) echo yes ;; *) echo no ;; esac)"

# ---- E: cycles (VEN-LREQ-8) -----------------------------------------------------------------------
resolve "stack/selfreq"
assert_eq "E1 a layer that requires itself is refused" "1" "$RC"
assert_has "E1 the message names it" "$OUT" "stack/selfreq -> stack/selfreq"
resolve "stack/cyca"
assert_eq "E2 a chain returning to a layer on it is refused" "1" "$RC"
assert_has "E2 the message names the layers in order" "$OUT" "stack/cyca -> stack/cycb -> stack/cycc -> stack/cyca"
resolve "stack/entry"
assert_eq "E3 a cycle reached through an entry layer is refused" "1" "$RC"
assert_has "E3 the message names only the cycle" "$OUT" "stack/cyca -> stack/cycb -> stack/cycc -> stack/cyca"
assert_lacks "E3 not the entry layer" "$OUT" "stack/entry ->"

# ---- F: layers that require nothing resolve to the set as given (VEN-LREQ-1, 11, 3, 5) ---------------
resolve "stack/base"
assert_eq "F1 a layer without a manifest: the set as given" "core,tooling,stack/base" "$(first_line "$OUT")"
assert_eq "F1 no auto line" "" "$(auto_lines "$OUT")"
resolve "stack/base2,stack/empty_req"
assert_eq "F2 no requires and an empty requires: the set as given" "core,tooling,stack/base2,stack/empty_req" "$(first_line "$OUT")"
assert_eq "F2 no auto line" "" "$(auto_lines "$OUT")"
resolve ""
assert_eq "F3 no stack layer: the implicit pair alone" "core,tooling" "$(first_line "$OUT")"
resolve "stack/nonexistent"
assert_eq "F4 a requested layer that does not exist is left to the existence check, not refused here" "0" "$RC"
assert_eq "F4 and stays in the set" "core,tooling,stack/nonexistent" "$(first_line "$OUT")"

# The layers this repository ships declare nothing (VEN-LREQ-11): resolved against its own committed tree.
RC=0
REAL="$(node "$READER" resolve --source "$REPO_ROOT" --tag HEAD --layers "core,tooling,stack/docs,stack/java,stack/modules" 2>&1)" || RC=$?
assert_eq "F5 docs, java and modules resolve" "0" "$RC"
assert_eq "F5 to the set as given, announcing nothing" "core,tooling,stack/docs,stack/java,stack/modules" "$REAL"

# ---- G: the key is read by the same module as roles and the roles reader ignores it (VEN-LREQ-1) -------
G="$(node -e '
  const m = require(process.argv[1]);
  const text = JSON.stringify({ requires: ["stack/base"], roles: [] });
  process.stdout.write(JSON.stringify([m.validateManifest("stack/x", text, null), m.parseRequires("stack/x", text), m.parseRequires("stack/x", "{}")]));
' "$READER")"
assert_eq "G1 the role reader ignores requires; the requirement reader reads it; absent is empty" '[[],["stack/base"],[]]' "$G"
G2="$(node -e '
  const m = require(process.argv[1]);
  const text = JSON.stringify({ requires: 5, roles: [] });
  process.stdout.write(JSON.stringify(m.validateManifest("stack/x", text, null)));
' "$READER")"
assert_eq "G2 a malformed requires does not disturb the role reader (the resolver refuses it, D6)" "[]" "$G2"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: layer requirements resolve transitively in a deterministic order, announce each auto-included layer, and refuse orphaning, unknown, malformed and cyclic requirements (cases A-G)"
