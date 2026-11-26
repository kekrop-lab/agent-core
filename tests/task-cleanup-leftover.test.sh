#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the leftover-folder handling of tooling/task-cleanup.sh: after
# `git worktree remove` the worktree's folder can still be on disk (on Windows
# a process re-creating node_modules content, junctions or paths git could not
# delete). The script must delete such a folder itself, only inside
# <main checkout>/.claude/worktrees/, never through a symlink/junction, report
# it, and exit 2 naming the path when it cannot delete it fully.
#
# Linux plain `git worktree remove` deletes ignored files, so the Windows
# post-state is reproduced with a `git` shim on PATH: it runs the real git and
# then re-creates <worktree>/node_modules/... (and, per mode, exits non-zero).
# Every case runs the REAL script against a throwaway repository set under
# mktemp -d OUTSIDE this repository; no network, no real GitLab. Needs git + sh.
#
# Usage: sh tests/task-cleanup-leftover.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed.
#
# Docs facts (docs/tooling) checked here:
#   TLS-16 - task-cleanup.sh removes a merged Task's worktrees and branches once, at close
#   TLS-21 - task-cleanup.sh deletes a worktree folder that git left on disk, only inside .claude/worktrees/ and never through a link
#   TLS-30 - every exit-2 STOP of task-cleanup.sh ends with one rule line
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
SCRIPT="$SCRIPT_DIR/../tooling/task-cleanup.sh"
[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
TMPDIR="$WORK_DIR/tmp"
mkdir -p "$TMPDIR"
export TMPDIR
# A read-only fixture directory blocks rm -rf of the work dir itself.
trap 'chmod -R u+w "$WORK_DIR" 2>/dev/null || true; rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() { echo "FAIL: $1" >&2; FAILED=1; }

GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
export GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0

TASK=task/7-thing

# The shim: real git first, then (SHIM_MODE) simulate what a process still
# running in the folder does. Modes: recreate | recreate-fail (also exits 1,
# git's behaviour when the work tree deletion fails) | readonly (leaves a
# read-only subdirectory holding a file) | link (recreate + a symlink to
# $SHIM_LINK_TARGET inside node_modules).
REAL_GIT=$(command -v git)
SHIM="$WORK_DIR/shim"
mkdir -p "$SHIM"
cat >"$SHIM/git" <<EOS
#!/bin/sh
"$REAL_GIT" "\$@"
rc=\$?
case " \$* " in
  *" worktree remove "*)
    for last in "\$@"; do :; done
    mkdir -p "\$last/node_modules"
    echo x >"\$last/node_modules/x"
    case "\${SHIM_MODE:-recreate}" in
      recreate-fail) exit 1 ;;
      readonly) mkdir -p "\$last/node_modules/ro" && echo y >"\$last/node_modules/ro/y" && chmod a-w "\$last/node_modules/ro" ;;
      link) ln -s "\$SHIM_LINK_TARGET" "\$last/node_modules/lnk" ;;
    esac
    ;;
esac
exit \$rc
EOS
chmod +x "$SHIM/git"

# scenario <name> — $S, $MAIN (on master), $ORIGIN; the Task branch is merged
# on origin and its remote branch deleted, as GitLab leaves it.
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
  git -C "$MAIN" branch "$TASK"
  git -C "$MAIN" switch -q "$TASK"
  echo work >"$MAIN/g.txt"
  git -C "$MAIN" add g.txt
  git -C "$MAIN" commit -q -m work
  git -C "$MAIN" push -q -u origin "$TASK"
  git -C "$MAIN" switch -q master
  git clone -q "$ORIGIN" "$S/merger" 2>/dev/null
  git -C "$S/merger" merge -q --no-ff -m "Merge $TASK" "origin/$TASK" >/dev/null
  git -C "$S/merger" push -q origin master
  git -C "$ORIGIN" branch -q -D "$TASK"
  mkdir -p "$MAIN/.claude/worktrees"
}

# run <mode> [args...] — the real script with the shim in front of git.
run() {
  mode=$1; shift
  OUT=$(cd "$MAIN" && SHIM_MODE=$mode PATH="$SHIM:$PATH" sh "$SCRIPT" "$@" 2>&1) && RC=0 || RC=$?
}
# TLS-30: every exit-2 STOP ends with the one rule line.
expect_stop_tail() {
  last=$(printf '%s
' "$OUT" | tail -n 1)
  case "$last" in
    "STOP rule: nothing listed here was removed; never force past it with --force or -D; never discard a saved patch; ask the owner about each item listed.") ;;
    *) fail "$1: exit-2 output does not end with the STOP rule line (TLS-30); last line: $last" ;;
  esac
}
expect_rc() {
  [ "$RC" = "$1" ] || fail "$2: expected exit $1, got $RC: $OUT"
  if [ "$RC" = 2 ]; then expect_stop_tail "$2"; fi
}
expect_out() { case "$OUT" in *"$1"*) ;; *) fail "$2: output lacks '$1': $OUT" ;; esac; }
expect_dir() { [ -d "$1" ] || fail "$2: '$1' should still exist"; }
expect_no_dir() { [ ! -e "$1" ] || fail "$2: '$1' should be gone"; }
registered() { git -C "$MAIN" worktree list --porcelain | grep -Fq "worktree $1"; }

# 1. leftover inside .claude/worktrees: deleted, reported, exit 0
scenario leftover
WT="$MAIN/.claude/worktrees/wt1"
git -C "$MAIN" worktree add -q "$WT" "$TASK" 2>/dev/null
run recreate "$TASK"
expect_rc 0 "leftover"; expect_out "deleted leftover folder" "leftover"; expect_out "/main/.claude/worktrees/wt1" "leftover"
expect_no_dir "$WT" "leftover"
expect_out "cleanup of '$TASK' complete" "leftover"

# 2. git worktree remove exits non-zero after deregistering: same handling
scenario leftover-fail
WT="$MAIN/.claude/worktrees/wt1"
git -C "$MAIN" worktree add -q "$WT" "$TASK" 2>/dev/null
run recreate-fail "$TASK"
expect_rc 0 "leftover-fail"; expect_out "deleted leftover folder" "leftover-fail"
expect_no_dir "$WT" "leftover-fail"
! registered "$WT" || fail "leftover-fail: worktree still registered"

# 3. link safety: a symlink in node_modules to a directory outside the repo
scenario link
WT="$MAIN/.claude/worktrees/wt1"
OUTSIDE="$S/outside-store"
mkdir -p "$OUTSIDE"
echo precious >"$OUTSIDE/data.txt"
git -C "$MAIN" worktree add -q "$WT" "$TASK" 2>/dev/null
SHIM_LINK_TARGET="$OUTSIDE"
export SHIM_LINK_TARGET
run link "$TASK"
expect_rc 0 "link"; expect_no_dir "$WT" "link"
expect_dir "$OUTSIDE" "link target"
[ -f "$OUTSIDE/data.txt" ] || fail "link: the link target's file was deleted"
unset SHIM_LINK_TARGET

# 4. containment: a leftover outside .claude/worktrees is reported, not deleted
scenario outside
WT="$S/wt-elsewhere"
git -C "$MAIN" worktree add -q "$WT" "$TASK" 2>/dev/null
run recreate "$TASK" "$WT"
expect_rc 2 "outside"; expect_out "/outside/wt-elsewhere" "outside"; expect_out "is outside" "outside"
expect_dir "$WT/node_modules" "outside"
case "$OUT" in *"OK: removed worktree"*) fail "outside: printed OK for a leftover it did not delete: $OUT" ;; esac

# 5. undeletable leftover (read-only subdirectory): exit 2 naming the path.
# Skipped where the platform cannot make a directory undeletable (root, or a
# filesystem ignoring modes): probed first, never assumed.
probe="$WORK_DIR/probe"
mkdir -p "$probe/d/ro"
echo y >"$probe/d/ro/y"
chmod a-w "$probe/d/ro"
rm -rf "$probe/d" 2>/dev/null || true
if [ -e "$probe/d" ]; then
  chmod -R u+w "$probe" 2>/dev/null || true
  scenario readonly
  WT="$MAIN/.claude/worktrees/wt1"
  git -C "$MAIN" worktree add -q "$WT" "$TASK" 2>/dev/null
  run readonly "$TASK"
  expect_rc 2 "readonly"; expect_out "/main/.claude/worktrees/wt1" "readonly"; expect_out "remains" "readonly"
  case "$OUT" in *"OK: removed worktree"*) fail "readonly: printed OK with the folder still there: $OUT" ;; esac
  chmod -R u+w "$WT" 2>/dev/null || true
else
  echo "NOTE: read-only case skipped (this environment can delete a read-only directory)"
fi

if [ "$FAILED" -ne 0 ]; then
  echo "task-cleanup-leftover.sh: FAILED" >&2
  exit 1
fi
echo "OK: all task-cleanup.sh leftover-folder cases passed (deleted inside .claude/worktrees and reported, also after a non-zero git worktree remove, link target survives, outside leftover reported not deleted, undeletable leftover exits 2)"
