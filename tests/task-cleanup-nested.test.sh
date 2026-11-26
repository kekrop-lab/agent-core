#!/bin/sh
# Docs facts checked here (docs/tooling):
#   TLS-16 — task-cleanup.sh removes a merged Task's worktrees and branches once, at close, and stops with exit 2 and nothing removed on anything unsafe
#   TLS-23 — task-cleanup.sh --sweep removes what is merged, lists the rest with the reason, goes on past a failing item
#   TLS-24 — task-cleanup.sh --sweep treats a registered worktree as protected
#   TLS-30 — every exit-2 STOP of task-cleanup.sh ends with one rule line
#   TLS-25 — task-cleanup.sh never removes a linked worktree whose folder holds another registered worktree, and the per-Task mode stops naming both paths
#   TLS-26 — task-cleanup.sh --sweep and --list name the nested-worktree reason for an outer worktree that holds another registered worktree
# ---------------------------------------------------------------------------
# Oracle for the nested-worktree guard of tooling/task-cleanup.sh (Task #1127,
# found in #1126): a linked worktree whose folder contains ANOTHER registered
# worktree (created under its own git-ignored .claude/worktrees/) looks clean
# to `git status`, so `git worktree remove` of the outer one would delete the
# inner one's uncommitted work. Cases, each against the REAL script in a
# throwaway repository set (bare origin + main clone) under mktemp -d outside
# this repository; no network, no real GitLab. Needs git + sh.
#   1. --sweep: a clean merged outer worktree holding a dirty inner one. Both
#      worktrees and the inner untracked file stay, the outer one is listed
#      with the reason, exit 2.
#   2. per-Task mode on the outer worktree's branch: stop with exit 2 naming
#      both paths, nothing removed, the inner file stays.
#   3. --list (TLS-26): the outer worktree is shown with the same reason, not
#      as "no blocker"; read-only, the inner file stays.
# Failure signature on the unfixed script: the inner worktree's untracked file
# is gone after the run.
#
# Lives at the repository root, outside every vendored layer.
#
# Usage: sh tests/task-cleanup-nested.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
SCRIPT="$SCRIPT_DIR/../tooling/task-cleanup.sh"
[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'chmod -R u+w "$WORK_DIR" 2>/dev/null || true; rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() { echo "FAIL: $1" >&2; FAILED=1; }

GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
export GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0

# scenario <name> — $S, $MAIN (on master) and $WTR (.claude/worktrees/). The
# folder is git-ignored through info/exclude, as in a real checkout, so an
# inner worktree under an outer one does not show up in the outer's status.
scenario() {
  S="$WORK_DIR/$1"
  ORIGIN="$S/origin.git"
  MAIN="$S/main"
  mkdir -p "$S"
  git init -q --bare -b master "$ORIGIN"
  git clone -q "$ORIGIN" "$MAIN" 2>/dev/null
  git -C "$MAIN" checkout -q -b master 2>/dev/null || true
  echo base >"$MAIN/f.txt"
  git -C "$MAIN" add f.txt
  git -C "$MAIN" commit -q -m base
  git -C "$MAIN" push -q origin master
  git -C "$ORIGIN" symbolic-ref HEAD refs/heads/master
  git -C "$MAIN" remote set-head origin master >/dev/null 2>&1 || true
  mkdir -p "$MAIN/.claude/worktrees"
  printf '.claude/worktrees/\n' >>"$MAIN/.git/info/exclude"
  WTR="$MAIN/.claude/worktrees"
}

# nested_fixture — outer worktree on branch task/outer and a dirty inner one
# created inside it, both merged into master.
nested_fixture() {
  git -C "$MAIN" branch task/outer
  git -C "$MAIN" branch inner-br
  git -C "$MAIN" worktree add -q "$WTR/outer" task/outer 2>/dev/null
  mkdir -p "$WTR/outer/.claude/worktrees"
  git -C "$WTR/outer" worktree add -q "$WTR/outer/.claude/worktrees/inner" inner-br 2>/dev/null
  INNER="$WTR/outer/.claude/worktrees/inner"
  echo precious >"$INNER/work.txt"
  # The outer one must look clean, or the case proves nothing.
  [ -z "$(git -C "$WTR/outer" status --porcelain)" ] || fail "fixture: the outer worktree is not clean"
}

exists() { [ -e "$1" ] || fail "$2: '$1' should still exist"; }

# ===== 1. --sweep ============================================================
scenario sweep
nested_fixture
OUT=$(cd "$MAIN" && sh "$SCRIPT" --sweep 2>&1) && RC=0 || RC=$?
[ "$RC" = 2 ] || fail "sweep: expected exit 2, got $RC: $OUT"
case "$(printf '%s
' "$OUT" | tail -n 1)" in "STOP rule: nothing listed here was removed; never force past it with --force or -D; never discard a saved patch; ask the owner about each item listed.") ;; *) fail "sweep: exit-2 output does not end with the STOP rule line (TLS-30)" ;; esac
exists "$INNER/work.txt" "sweep"
exists "$WTR/outer" "sweep"
git -C "$MAIN" rev-parse -q --verify refs/heads/task/outer >/dev/null || fail "sweep: the outer branch was deleted"
line=$(printf '%s\n' "$OUT" | sed -n '/^Left (/,$p' | grep -F -- "/outer [" | head -n 1) || line=""
case "$line" in
  *"contains the registered worktree"*"inner"*) ;;
  *) fail "sweep: the outer worktree is not listed with the nested-worktree reason: $OUT" ;;
esac

# ===== 2. per-Task mode ======================================================
scenario pertask
nested_fixture
OUT=$(cd "$MAIN" && sh "$SCRIPT" task/outer 2>&1) && RC=0 || RC=$?
[ "$RC" = 2 ] || fail "pertask: expected exit 2, got $RC: $OUT"
case "$(printf '%s
' "$OUT" | tail -n 1)" in "STOP rule: nothing listed here was removed; never force past it with --force or -D; never discard a saved patch; ask the owner about each item listed.") ;; *) fail "pertask: exit-2 output does not end with the STOP rule line (TLS-30)" ;; esac
exists "$INNER/work.txt" "pertask"
exists "$WTR/outer" "pertask"
git -C "$MAIN" rev-parse -q --verify refs/heads/task/outer >/dev/null || fail "pertask: the Task branch was deleted"
case "$OUT" in *"nothing was removed"*) ;; *) fail "pertask: no 'nothing was removed' stop: $OUT" ;; esac
case "$OUT" in *"worktrees/outer contains the registered worktree"*"outer/.claude/worktrees/inner"*) ;; *) fail "pertask: the stop does not name both paths: $OUT" ;; esac



# ===== 3. --list =============================================================
scenario list
nested_fixture
OUT=$(cd "$MAIN" && sh "$SCRIPT" --list 2>&1) && RC=0 || RC=$?
[ "$RC" = 0 ] || fail "list: expected exit 0, got $RC: $OUT"
exists "$INNER/work.txt" "list"
line=$(printf '%s\n' "$OUT" | grep -F -- "/outer [" | head -n 1) || line=""
case "$line" in
  *"contains the registered worktree"*"outer/.claude/worktrees/inner"*) ;;
  *) fail "list: the outer worktree is not shown with the nested-worktree reason: $OUT" ;;
esac
case "$line" in *"no blocker"*) fail "list: the outer worktree is still shown as no blocker: $OUT" ;; esac
[ "$FAILED" = 0 ] || exit 1
echo "OK: task-cleanup.sh keeps a worktree that contains another registered worktree: --sweep and --list show the reason, the per-Task mode stops with exit 2, the inner worktree's files survive"
