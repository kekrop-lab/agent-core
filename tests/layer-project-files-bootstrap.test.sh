#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Real-install oracle for the `projectFiles` key of a layer manifest (Task #947, Issue #946): REAL
# `bootstrap.sh --tag HEAD --source <repo>` runs against scratch consumer repositories. The fast cases
# (every path shape, the guard against synthetic trees) are in tests/layer-project-files.test.sh.
#
#   A  the Issue's reproduction: a consumer bootstrapped with `core,tooling,stack/ui-web` commits
#      .claude/ui-affected.json, .claude/ui-locale.json and .claude/ui-web.json; the VENDORED drift guard
#      exits 0. A file of the layer that is NOT selected (ui-react-native.json) and an undeclared file are
#      still reported. A re-vendor at the same tag leaves the committed files and the manifest alone.
#   B  every file the UI layers declare, committed beside a `stack/ui`-only consumer: green
#   C  a malformed or colliding declaration stops the run in the preflight and leaves the target untouched,
#      the message naming the layer, the key and the entry
#
# Docs facts this file checks, named by ID:
#   VEN-PFILE-2  bootstrap never writes, rewrites, removes or lists a declared file
#   VEN-PFILE-4  a declared path that is a vendored destination, and a path two layers declare, are refused
#   VEN-PFILE-5  a malformed projectFiles is refused before anything is written
#   VEN-PFILE-6  the guard, as vendored into the consumer, exempts a declared file of a selected layer
#   VEN-PFILE-7  an unselected layer's file and an undeclared file are still reported
#   UI-LAY-6     the UI layers' declared files pass the guard in a consumer that selects them
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job.
# A real bootstrap run is slow, so each is made once and reused. Needs bash, git, node and GNU coreutils on
# PATH; no network.
#
# Usage: bash tests/layer-project-files-bootstrap.test.sh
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
# The drift guard's first check is `sha256sum -c --strict`, which BusyBox lacks.
SHA_VERSION_TEXT="$(sha256sum --version 2>&1 || true)"
case "$SHA_VERSION_TEXT" in *GNU*) true ;; *) false ;; esac \
  || { echo "ERROR: GNU coreutils sha256sum required (the drift guard runs sha256sum -c --strict)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-project-files-bootstrap-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }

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
run_ok() { run "$1" "$2" "$3"; [ "$RC" -eq 0 ] || fail "bootstrap exit ($3)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 15)"; }
commit_all() {
  ( cd "$1" && git add -A >/dev/null 2>&1 \
    && GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
       git commit -q --allow-empty -m "$2" >/dev/null 2>&1 )
}
# The guard as vendored into the consumer: the copy a consumer's CI job runs.
guard() { G_RC=0; G_OUT="$(cd "$1" && sh .claude/tooling/instructions-drift.sh 2>&1)" || G_RC=$?; }

# ---- A: the reproduction of the Issue ------------------------------------------------------------------
new_target web
run_ok "$REPO_ROOT" "$T" "core,tooling,stack/ui-web"
WEB="$T"
assert_eq "A1 selecting stack/ui-web pulls stack/ui in" "yes" "$([ -f "$WEB/.claude/stack/ui/layer.json" ] && echo yes || echo no)"
commit_all "$WEB" "fresh consumer"
guard "$WEB"
assert_eq "A1 a fresh consumer passes the guard" "0" "$G_RC"
printf '{}\n' > "$WEB/.claude/ui-affected.json"
printf '{}\n' > "$WEB/.claude/ui-locale.json"
printf '{}\n' > "$WEB/.claude/ui-web.json"
commit_all "$WEB" "the project's UI configuration"
guard "$WEB"
assert_eq "A2 the committed UI config files pass the vendored guard (VEN-PFILE-6)" "0" "$G_RC"
assert_has "A2 success line" "$G_OUT" "OK: vendored hashes and file list match"
assert_lacks "A2 the first file is not reported" "$G_OUT" ".claude/ui-affected.json"
assert_eq "A3 bootstrap listed none of the declared files (VEN-PFILE-2)" "0" \
  "$(grep -c 'ui-affected.json\|ui-locale.json\|ui-web.json' "$WEB/.claude/instructions.yml" || true)"
# A re-vendor at the same tag neither rewrites nor removes them.
BEFORE="$(cd "$WEB" && sha256sum .claude/ui-affected.json .claude/ui-locale.json .claude/ui-web.json)"
# The explicit selection names the auto-included stack/ui too: dropping it while keeping stack/ui-web is refused.
run_ok "$REPO_ROOT" "$WEB" "core,tooling,stack/ui,stack/ui-web"
assert_eq "A4 a re-vendor leaves the declared files as they were (VEN-PFILE-2)" "$BEFORE" \
  "$(cd "$WEB" && sha256sum .claude/ui-affected.json .claude/ui-locale.json .claude/ui-web.json)"
guard "$WEB"
assert_eq "A4 and the guard is still green" "0" "$G_RC"
# Still reported: a file declared only by a layer this consumer did not select, and an undeclared file.
printf '{}\n' > "$WEB/.claude/ui-react-native.json"
printf '{}\n' > "$WEB/.claude/ui-undeclared.json"
commit_all "$WEB" "a file of an unselected layer and an undeclared file"
guard "$WEB"
assert_eq "A5 the guard fails on them" "1" "$G_RC"
assert_has "A5 the unselected layer's file is reported (VEN-PFILE-7)" "$G_OUT" "+.claude/ui-react-native.json"
assert_has "A5 the undeclared file is reported (VEN-PFILE-7)" "$G_OUT" "+.claude/ui-undeclared.json"
assert_lacks "A5 the declared files are not" "$G_OUT" "+.claude/ui-web.json"

# ---- B: every file the UI layers declare ------------------------------------------------------------------
new_target ui
run_ok "$REPO_ROOT" "$T" "core,tooling,stack/ui"
UI="$T"
for f in ui-linkage ui-affected ui-locale ui-design ui-translator; do printf '{}\n' > "$UI/.claude/$f.json"; done
commit_all "$UI" "all five stack/ui config files"
guard "$UI"
assert_eq "B1 the five stack/ui files pass the vendored guard (UI-LAY-6)" "0" "$G_RC"
printf '{}\n' > "$UI/.claude/ui-web.json"
commit_all "$UI" "the web layer's file without the web layer"
guard "$UI"
assert_eq "B2 a stack/ui-web file in a consumer without that layer fails" "1" "$G_RC"
assert_has "B2 it is named" "$G_OUT" "+.claude/ui-web.json"

# ---- C: a malformed or colliding declaration stops the run before any write -------------------------------
SRC="$WORK_DIR/src"
make_role_source "$SRC"
mk_pf_layer() {
  mkdir -p "$SRC/stack/$1"
  printf '%s\n' "$2" > "$SRC/stack/$1/layer.json"
  printf '# note of %s\n' "$1" > "$SRC/stack/$1/note.md"
}
mk_pf_layer pfabs '{"projectFiles": ["/etc/pf.json"]}'
mk_pf_layer pfvend '{"projectFiles": [".claude/workflow.md"]}'
mk_pf_layer pfdup1 '{"projectFiles": [".claude/pf-shared.json"]}'
mk_pf_layer pfdup2 '{"projectFiles": [".claude/pf-shared.json"]}'
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "project files fixture layers"
untouched() { [ -z "$(cd "$1" && find . -path ./.git -prune -o -type f -print)" ] && echo yes || echo no; }
refused() { # <name> <layers> <fragment>
  new_target "$1"
  run "$SRC" "$T" "$2"
  assert_eq "C $1 exit" "1" "$RC"
  assert_has "C $1 names the layer manifest" "$OUT" "$4/layer.json"
  assert_has "C $1 names the key" "$OUT" "projectFiles"
  assert_has "C $1 names the entry" "$OUT" "$3"
  assert_eq "C $1 leaves the target untouched (VEN-PFILE-5)" "yes" "$(untouched "$T")"
}
refused abs "core,tooling,stack/pfabs" "/etc/pf.json" "stack/pfabs"
refused vend "core,tooling,stack/pfvend" ".claude/workflow.md" "stack/pfvend"
refused dup "core,tooling,stack/pfdup1,stack/pfdup2" ".claude/pf-shared.json" "stack/pfdup2"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all layer-project-files bootstrap cases passed (the Issue's reproduction passes the vendored guard, a re-vendor leaves the declared files alone, an unselected layer's file and an undeclared file are still reported, every UI-declared file passes, and a malformed or colliding declaration stops the run with the target untouched)"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
