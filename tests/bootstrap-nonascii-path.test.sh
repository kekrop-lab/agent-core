#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for Task #983: the batched vendoring loop of bootstrap.sh reads the
# tag's tree with `git ls-tree -z`, so a layer file whose NAME holds a non-ASCII
# byte (git would print it C-quoted, "core/caf\303\251.md", without -z) lands at
# its real destination and in the manifest under its real name, never under the
# quoted text.
#
# Drives the REAL bootstrap.sh against a scratch consumer and a scratch clone of
# this repository (same technique as tests/vendoring-bootstrap.test.sh), after
# committing two extra core files (non-ASCII name, name with a space) to the
# clone. Lives at the repo root, outside every vendored layer. CI job: the
# tests-core-coreutils CI job. Needs bash, git, node.
#
# Docs facts checked here (docs/vendoring):
#   VEN-BOOT-15 — layer files are read from the tag's git objects and copied to .claude/ with the core/ prefix stripped
#   VEN-BOOT-19 — a layer file whose path holds a backslash or a control character is refused in the preflight
#
# Usage: bash tests/bootstrap-nonascii-path.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise every failed case
# is listed and the exit is non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-nonascii-path-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }

SRC="$WORK_DIR/src"
git clone -q --no-hardlinks "$REPO_ROOT" "$SRC" 2>/dev/null
# 'caf' + e-acute as raw UTF-8 bytes, written with printf so the test file itself stays ASCII.
NONASCII_NAME="$(printf 'caf\303\251.md')"
printf 'nonascii-body\n' > "$SRC/core/$NONASCII_NAME"
printf 'space-body\n' > "$SRC/core/with space.md"
git -C "$SRC" add -A
git -C "$SRC" -c user.name=oracle -c user.email=oracle@example.invalid -c commit.gpgsign=false -c core.autocrlf=false commit -q -m "non-ascii fixture"

TARGET="$WORK_DIR/consumer"
mkdir -p "$TARGET"
git -C "$TARGET" init -q
RC=0
OUT="$(bash "$BOOTSTRAP_SH" --target "$TARGET" --source "$SRC" --tag HEAD 2>&1)" || RC=$?
assert_eq "VEN-BOOT-15 run exits 0" "0" "$RC"
[ "$RC" = 0 ] || assert_has "VEN-BOOT-15 run output" "$OUT" "Vendored layers"

assert_eq "VEN-BOOT-15 non-ascii name: file at its real destination" "yes" \
  "$([ -f "$TARGET/.claude/$NONASCII_NAME" ] && echo yes || echo no)"
assert_eq "VEN-BOOT-15 non-ascii name: content (header stamped, body intact)" "nonascii-body" \
  "$(grep -v 'VENDORED from agent-core' "$TARGET/.claude/$NONASCII_NAME" 2>/dev/null || true)"
assert_eq "VEN-BOOT-15 name with a space: file at its real destination" "yes" \
  "$([ -f "$TARGET/.claude/with space.md" ] && echo yes || echo no)"
assert_eq "VEN-BOOT-15 no file named by git's quoted text" "0" \
  "$(find "$TARGET/.claude" -name '*\\303*' -o -name '"*' | wc -l | tr -d ' ')"
MANIFEST="$(cat "$TARGET/.claude/instructions.yml")"
assert_has "VEN-BOOT-15 manifest lists the real non-ascii path" "$MANIFEST" "  .claude/$NONASCII_NAME"
assert_eq "VEN-BOOT-15 manifest never lists a quoted path" "0" "$(printf '%s\n' "$MANIFEST" | grep -c '\\303' || true)"
CHECK_RC=0
CHECK_OUT="$(cd "$TARGET" && sha256sum -c --strict .claude/instructions.yml 2>&1)" || CHECK_RC=$?
# busybox sha256sum has no --strict: fall back to a plain -c there (it still rejects a bad digest line).
case "$CHECK_OUT" in
  *"unrecognized option"*)
    CHECK_RC=0
    # busybox also does not skip the manifest's '#' comment lines.
    (cd "$TARGET" && grep -v '^#' .claude/instructions.yml | sha256sum -c >/dev/null 2>&1) || CHECK_RC=$?
    ;;
esac
assert_eq "VEN-BOOT-15 manifest verifies with sha256sum -c --strict" "0" "$CHECK_RC"

# --- A name the sha256sum manifest cannot carry (a backslash or a control character) is refused before any write, the same
# way on every coreutils (GNU escapes such a name with a leading backslash, busybox does not). The commits are
# built with git plumbing, so no such file is ever created on disk (impossible on Windows).
# commit_with_name <label> <path> -> sha of a commit on top of HEAD that adds a file with that path
commit_with_name() {
  local blob tree
  blob="$(printf 'x\n' | git -C "$SRC" hash-object -w --stdin)"
  GIT_INDEX_FILE="$WORK_DIR/idx-$1" git -C "$SRC" read-tree HEAD
  GIT_INDEX_FILE="$WORK_DIR/idx-$1" git -C "$SRC" update-index --add --cacheinfo "100644,$blob,$2"
  tree="$(GIT_INDEX_FILE="$WORK_DIR/idx-$1" git -C "$SRC" write-tree)"
  git -C "$SRC" -c user.name=oracle -c user.email=oracle@example.invalid commit-tree "$tree" -p HEAD -m "$1"
}
# refuse_case <label> <path> <stem shown in the message> -> the run is refused before any write
refuse_case() {
  local label="$1" path="$2" stem="$3" rev BT RC OUT
  rev="$(commit_with_name "$label" "$path")"
  BT="$WORK_DIR/refused-$label"
  mkdir -p "$BT"
  git -C "$BT" init -q
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$BT" --source "$SRC" --tag "$rev" 2>&1)" || RC=$?
  assert_eq "VEN-BOOT-19 $label name: refused with exit 1" "1" "$RC"
  assert_has "VEN-BOOT-19 $label name: ERROR names the manifest limit" "$OUT" "ERROR: layer file name not representable in the sha256sum manifest"
  assert_has "VEN-BOOT-19 $label name: ERROR names the path" "$OUT" "$stem"
  assert_has "VEN-BOOT-19 $label name: nothing has been written" "$OUT" "nothing has been written"
  assert_eq "VEN-BOOT-19 $label name: target left empty" "" "$(ls -A "$BT" | grep -v '^\.git$' || true)"
}
refuse_case backslash 'core/back\slash.md' 'slash.md'
refuse_case newline "$(printf 'core/new\nline.md')" 'line.md'
refuse_case carriage-return "$(printf 'core/car\rret.md')" 'ret.md'
refuse_case tab "$(printf 'core/ta\tb.md')" 'b.md'
refuse_case delete "$(printf 'core/de\177l.md')" 'l.md'
refuse_case escape "$(printf 'core/es\033c.md')" 'c.md'
refuse_case control-in-1st-0x01 "$(printf 'core/low\001x.md')" 'x.md'
# A bad name in a LATER layer (tooling is vendored after core) still stops the run before core is written.
refuse_case later-layer-cr "$(printf 'tooling/late\rcr.md')" 'cr.md'

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAILED: $FAIL_COUNT case(s)$FAILURES" >&2
  exit 1
fi
echo "OK: bootstrap.sh vendors a layer file with a non-ASCII name (and one with a space) to its real destination and records it under its real name in a manifest that sha256sum -c --strict accepts, never under git's C-quoted text, and refuses a name with a backslash or a control character before writing anything"
