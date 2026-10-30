#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the shipped shape of the `stack/requirements` layer (facts REQ-LAY-3, REQ-LAY-4, REQ-LAY-8,
# REQ-LAY-9; MAP-STK-7 for the layer set):
#
#   A — REQ-LAY-3: the manifest `stack/requirements/layer.json` has the key requires with the single entry
#       stack/docs.
#   B — REQ-LAY-3, REQ-LAY-4: layer resolution (tooling/layer-roles.cjs resolve) for `core,tooling,
#       stack/requirements` yields an effective set that includes stack/docs and announces it on one line;
#       a selection that keeps stack/requirements and drops the vendored stack/docs is refused.
#   C — REQ-LAY-8: the layer document has one headed section for writing requirements and one for using them,
#       each with a statement of what it covers.
#   D — REQ-LAY-9 / MAP-STK-7: README.md names stack/requirements as an opt-in layer that requires stack/docs;
#       the layer ships index.md and README.md like every stack layer.
#
# Resolution runs against a scratch git repository holding a copy of the WORKING TREE layers (the resolver reads
# a committed tag), so an uncommitted edit is seen and no real bootstrap install is performed. Lives at the
# repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/).
# Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/requirements-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
READER="$REPO_ROOT/tooling/layer-roles.cjs"
LAYER="$REPO_ROOT/stack/requirements"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -d "$LAYER" ] || { echo "ERROR: stack/requirements not found at $LAYER" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/requirements-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }

# ---- A: the manifest (REQ-LAY-3) ---------------------------------------------------------
MANIFEST="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(("requires" in m ? "requires" : "no-requires")+"|"+JSON.stringify(m.requires))' "$LAYER/layer.json" 2>&1 || true)"
assert_eq "REQ-LAY-3 the manifest has the key requires with the single entry stack/docs" 'requires|["stack/docs"]' "$MANIFEST"

# ---- B: resolution (REQ-LAY-3, REQ-LAY-4) ------------------------------------------------
SRC="$WORK_DIR/src"
mkdir -p "$SRC/stack"
cp -R "$REPO_ROOT/stack/requirements" "$SRC/stack/requirements"
cp -R "$REPO_ROOT/stack/docs" "$SRC/stack/docs"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "fixture source"

RC=0
OUT="$(node "$READER" resolve --source "$SRC" --tag HEAD --layers "core,tooling,stack/requirements" 2>&1)" || RC=$?
assert_eq "REQ-LAY-4 resolution of core,tooling,stack/requirements succeeds" "0" "$RC"
assert_eq "REQ-LAY-4 the effective set includes stack/docs after the requested layer" "core,tooling,stack/requirements,stack/docs" "$(printf '%s\n' "$OUT" | sed -n 1p)"
TAB="$(printf '\t')"
assert_eq "REQ-LAY-3 one line names stack/docs and the layer that required it" "auto${TAB}stack/docs${TAB}stack/requirements" "$(printf '%s\n' "$OUT" | sed -n '2,$p')"

RC=0
OUT="$(node "$READER" resolve --source "$SRC" --tag HEAD --layers "core,tooling,stack/requirements" --current "core,tooling,stack/docs,stack/requirements" 2>&1)" || RC=$?
assert_eq "REQ-LAY-3 a selection that keeps stack/requirements and drops the vendored stack/docs is refused" "refused" "$([ "$RC" -ne 0 ] && echo refused || echo "accepted")"
assert_has "REQ-LAY-3 the refusal names the required layer" "$OUT" "stack/docs"
assert_has "REQ-LAY-3 the refusal names the dependent layer" "$OUT" "stack/requirements"

# ---- C: the layer document (REQ-LAY-8) ----------------------------------------------------
DOC="$LAYER/requirements.md"
assert_eq "REQ-LAY-8 the layer document exists" "yes" "$([ -f "$DOC" ] && echo yes || echo no)"
# A headed section is a heading line; its body is the non-empty text up to the next heading.
section_body() { # <heading-regex>
  awk -v re="$1" '$0 ~ "^#+ " && $0 ~ re { on = 1; next } /^#+ / { on = 0 } on && NF && $0 !~ /^<!--/ { print }' "$DOC"
}
for s in "[Ww]riting requirements" "[Uu]sing requirements"; do
  assert_eq "REQ-LAY-8 exactly one heading for [$s]" "1" "$(grep -cE "^#+ .*$s" "$DOC" || true)"
  body="$(section_body "$s")"
  [ -n "$body" ] || fail "REQ-LAY-8 the section [$s] has a statement of what it covers" "empty"
  case "$body" in *TBD*|*TODO*|*placeholder*) fail "REQ-LAY-8 the section [$s] carries no placeholder text" "$body" ;; *) ;; esac
done
assert_has "REQ-LAY-8 the document says one repository can be both" "$(cat "$DOC")" "One repository can be both"

# ---- D: the layer is listed (REQ-LAY-9, MAP-STK-7) ---------------------------------------
for f in index.md README.md; do
  assert_eq "MAP-STK-7 the layer ships $f" "yes" "$([ -f "$LAYER/$f" ] && echo yes || echo no)"
done
README="$(cat "$REPO_ROOT/README.md")"
assert_has "REQ-LAY-9 README.md names stack/requirements" "$README" '`stack/requirements`'
# The sentence that names the layer also says it is opt-in and requires stack/docs.
SENT="$(printf '%s' "$README" | tr '\n' ' ' | grep -o 'opt-in requirements layer[^.]*\.[^.]*' || true)"
assert_has "REQ-LAY-9 README.md describes it as opt-in" "$SENT" "opt-in requirements layer"
assert_has "REQ-LAY-9 README.md says it requires stack/docs" "$SENT" '`stack/docs`'

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: stack/requirements requires stack/docs, resolves with it in the effective set, refuses dropping it, has its writing and using sections, and is listed in README.md (cases A-D)"
