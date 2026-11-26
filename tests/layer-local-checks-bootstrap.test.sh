#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Real-install oracle for the `localChecks` key of a layer manifest (Task #1135, Issue #1130 item 3): REAL
# `bootstrap.sh --tag HEAD --source <repo>` runs against scratch consumer repositories. The fast cases (the runner,
# every entry shape, the preflight) are in tests/layer-checks.test.sh.
#
#   A  an invalid `localChecks` entry stops the run in the preflight and leaves the target untouched, the message
#      naming the layer and the entry; two layers declaring one check name are refused the same way
#   B  a valid declaration is installed: the manifest reaches the consumer unchanged, the script lands at
#      .claude/tooling/layer-checks.sh, and run there it executes the declared check (the real layers' own
#      declarations are exercised on the consumer's tree, not here)
#
# Docs facts this file checks, named by ID:
#   VEN-LCHK-2  an entry that is not an object with string `name` and `command` is refused by bootstrap before
#               anything is written, the message naming the layer and the entry
#   VEN-LCHK-1  the key is read, never rewritten: it reaches the consumer unchanged
#   TLS-27      the script is vendored with the core tooling and runs the declared checks of the selected layers
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job.
# A real bootstrap run is slow, so each is made once and reused. Needs bash, git, node and GNU coreutils on
# PATH; no network.
#
# Usage: bash tests/layer-local-checks-bootstrap.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-local-checks-bootstrap-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }

new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
# run <source> <target> <layers>: sets OUT and RC.
run() {
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$2" --layers "$3" --tag HEAD --source "$1" 2>&1)" || RC=$?
}

SRC="$WORK_DIR/src"
make_role_source "$SRC"
mk_lc_layer() {
  mkdir -p "$SRC/stack/$1"
  printf '%s\n' "$2" > "$SRC/stack/$1/layer.json"
  printf '# note of %s\n' "$1" > "$SRC/stack/$1/note.md"
}
mk_lc_layer lcok '{"localChecks": [{"name": "lc-ok-check", "command": "echo lc-ok-ran > lc-ok.marker", "future": 1}]}'
mk_lc_layer lcstr '{"localChecks": "true"}'
mk_lc_layer lcnocmd '{"localChecks": [{"name": "lc-nocmd"}]}'
mk_lc_layer lcbadname '{"localChecks": [{"name": "Lc Bad", "command": "true"}]}'
mk_lc_layer lcdup '{"localChecks": [{"name": "lc-dup", "command": "true"}, {"name": "lc-dup", "command": "true"}]}'
mk_lc_layer lcclash1 '{"localChecks": [{"name": "lc-shared", "command": "true"}]}'
mk_lc_layer lcclash2 '{"localChecks": [{"name": "lc-shared", "command": "true"}]}'
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "local checks fixture layers"

# ---- A: a refusal before any write ------------------------------------------------------------------------------
untouched() { [ -z "$(cd "$1" && find . -path ./.git -prune -o -type f -print)" ] && echo yes || echo no; }
refused() { # <name> <layers> <layer named in the message> <fragment>
  new_target "$1"
  run "$SRC" "$T" "$2"
  assert_eq "A $1 exit" "1" "$RC"
  assert_has "A $1 names the layer manifest" "$OUT" "$3/layer.json"
  assert_has "A $1 names the cause" "$OUT" "$4"
  assert_eq "A $1 leaves the target untouched (VEN-LCHK-2)" "yes" "$(untouched "$T")"
}
refused str "core,tooling,stack/lcstr" "stack/lcstr" '"localChecks" must be an array'
refused nocmd "core,tooling,stack/lcnocmd" "stack/lcnocmd" 'lacks the required field "command"'
refused badname "core,tooling,stack/lcbadname" "stack/lcbadname" 'field "name"'
refused dup "core,tooling,stack/lcdup" "stack/lcdup" 'check entry "lc-dup" is declared twice'
refused clash "core,tooling,stack/lcclash1,stack/lcclash2" "stack/lcclash2" 'check name "lc-shared"'

# ---- B: a valid declaration is installed and run ----------------------------------------------------------------
new_target ok
run "$SRC" "$T" "core,tooling,stack/lcok"
assert_eq "B1 bootstrap exit" "0" "$RC"
assert_eq "B1 the manifest reaches the consumer unchanged (VEN-LCHK-1)" \
  "$(git -C "$SRC" show HEAD:stack/lcok/layer.json)" \
  "$(tr -d '\r' < "$T/.claude/stack/lcok/layer.json")"
assert_eq "B2 the script is vendored with the core tooling (TLS-27)" "yes" "$([ -f "$T/.claude/tooling/layer-checks.sh" ] && echo yes || echo no)"
RC=0
OUT="$(cd "$T" && sh .claude/tooling/layer-checks.sh 2>&1)" || RC=$?
assert_eq "B3 the vendored script runs the declared check: exit" "0" "$RC"
assert_eq "B3 the vendored script runs the declared check: output" "ok   lc-ok-check
layer-checks: OK (1/1 checks passed)" "$OUT"
assert_eq "B3 the check ran from the repository root" "lc-ok-ran" "$(cat "$T/lc-ok.marker")"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all layer-local-checks bootstrap cases passed (an invalid or colliding localChecks stops the run with the target untouched, a valid one is installed unchanged and the vendored script runs it)"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
