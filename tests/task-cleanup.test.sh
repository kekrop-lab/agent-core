#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/task-cleanup.sh (#690) — the once-per-close local
# cleanup (remove worktree(s), fetch --prune, fast-forward the default branch,
# `branch -d` the placeholder and the Task branch) and every case where it
# must STOP instead. Every case runs the REAL script against a throwaway
# scratch repository set (a bare "origin" + a main clone + linked worktrees)
# built under mktemp -d OUTSIDE this repository — never against this
# checkout, no network, no real GitLab.
#
# Lives at the repository root, outside every vendored layer (tests/ is never
# vendored). Picked up by the explicitly named CI job `tests-core`.
# Needs only git + sh.
#
# Usage: sh tests/task-cleanup.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed
# and the exit is non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-16 - task-cleanup.sh removes a merged Task's worktrees and branches once, at close
#   TLS-30 - every exit-2 STOP of task-cleanup.sh ends with one rule line (expect_rc checks it on every exit-2 case)
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/task-cleanup.sh"
[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
TMPDIR="$WORK_DIR/tmp" # patch files the script saves land here, not in /tmp
mkdir -p "$TMPDIR"
export TMPDIR
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() { echo "FAIL: $1" >&2; FAILED=1; }

GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
# Scratch repos must not inherit a machine-wide autocrlf (warning noise, and
# it can fabricate or hide an MM status).
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
export GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0

TASK=task/7-thing

# scenario <name> — builds $S (scenario dir), $MAIN (main clone on master),
# $ORIGIN, and a Task branch that was pushed, MERGED on origin by a merge
# commit made in a second clone (as GitLab does), with the remote branch
# deleted afterwards. $MAIN's local master and its origin/<task> ref are left
# STALE, exactly the state that makes `branch -d` refuse without the script's
# fetch + fast-forward. The local Task branch exists at the Task tip.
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
  TIP=$(git -C "$MAIN" rev-parse "$TASK")
}

# merge_on_origin — what the host does at MR merge: a merge commit on
# origin/master, then the source branch deleted.
merge_on_origin() {
  git clone -q "$ORIGIN" "$S/merger" 2>/dev/null
  git -C "$S/merger" merge -q --no-ff -m "Merge $TASK" "origin/$TASK" >/dev/null
  git -C "$S/merger" push -q origin master
  git -C "$ORIGIN" branch -q -D "$TASK"
}

run() { OUT=$(cd "$MAIN" && sh "$SCRIPT" "$@" 2>&1) && RC=0 || RC=$?; }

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
has_branch() { git -C "$MAIN" rev-parse -q --verify "refs/heads/$1" >/dev/null 2>&1; }
expect_branch() { has_branch "$1" || fail "$2: branch '$1' should exist"; }
expect_no_branch() { ! has_branch "$1" || fail "$2: branch '$1' should be gone"; }
expect_dir() { [ -d "$1" ] || fail "$2: '$1' should still exist"; }
expect_no_dir() { [ ! -d "$1" ] || fail "$2: '$1' should be gone"; }

# add_wt <path> <branch> — linked worktree of $MAIN on an existing branch.
add_wt() { git -C "$MAIN" worktree add -q "$1" "$2" 2>/dev/null; }
# add_placeholder <path> <branch> <commit> — new placeholder branch at a commit.
add_placeholder() { git -C "$MAIN" worktree add -q -b "$2" "$1" "$3" 2>/dev/null; }

# ---------------------------------------------------------------------------
# usage / precondition errors (exit 1, nothing touched)
# ---------------------------------------------------------------------------
scenario usage; merge_on_origin
run; expect_rc 1 "usage/no-args"
run "" ; expect_rc 1 "usage/empty-branch"
run -x ; expect_rc 1 "usage/leading-dash"
run master ; expect_rc 1 "refuse-default-branch"; expect_out "default branch" "refuse-default-branch"
run "$TASK" "$S/not-a-worktree"; expect_rc 1 "arg-not-a-checkout"
run "$TASK" "$MAIN"; expect_rc 1 "arg-is-main-checkout"
expect_branch "$TASK" "precondition errors leave the branch"
if (cd "$S" && sh "$SCRIPT" "$TASK" >/dev/null 2>&1); then fail "outside-a-repo: expected non-zero"; fi

# ---------------------------------------------------------------------------
# happy path: worktree on the Task branch + placeholder at the Task tip
# ---------------------------------------------------------------------------
scenario happy
add_wt "$S/wt-task" "$TASK"
git -C "$MAIN" branch worktree-agent-aaa "$TIP"
git -C "$MAIN" worktree add -q "$S/wt-ph" worktree-agent-aaa 2>/dev/null
merge_on_origin
old_master=$(git -C "$MAIN" rev-parse master)
run "$TASK"
expect_rc 0 "happy"; expect_out "cleanup of '$TASK' complete" "happy"
expect_no_dir "$S/wt-task" "happy"; expect_no_dir "$S/wt-ph" "happy"
expect_no_branch "$TASK" "happy"; expect_no_branch worktree-agent-aaa "happy"
[ "$(git -C "$MAIN" rev-parse master)" = "$(git -C "$MAIN" rev-parse origin/master)" ] \
  || fail "happy: local master was not fast-forwarded to origin/master"
[ "$(git -C "$MAIN" rev-parse master)" != "$old_master" ] || fail "happy: master never moved (scenario bug)"
git -C "$MAIN" rev-parse -q --verify "refs/remotes/origin/$TASK" >/dev/null 2>&1 \
  && fail "happy: stale remote-tracking ref survived fetch --prune"
# idempotent re-run: nothing left, still success
run "$TASK"; expect_rc 0 "rerun-after-done"

# ---------------------------------------------------------------------------
# placeholder only (Task branch not checked out anywhere)
# ---------------------------------------------------------------------------
scenario placeholder-only
add_placeholder "$S/wt-ph" worktree-agent-bbb "$TIP"
merge_on_origin
run "$TASK"
expect_rc 0 "placeholder-only"
expect_no_dir "$S/wt-ph" "placeholder-only"; expect_no_branch worktree-agent-bbb "placeholder-only"
expect_no_branch "$TASK" "placeholder-only"

# ---------------------------------------------------------------------------
# no worktree at all: only the branch is deleted (needs the fetch + ff)
# ---------------------------------------------------------------------------
scenario branch-only; merge_on_origin
run "$TASK"; expect_rc 0 "branch-only"; expect_no_branch "$TASK" "branch-only"

# ---------------------------------------------------------------------------
# a placeholder at an OLDER commit is another Task's live worktree: untouched;
# naming it as the explicit argument selects it
# ---------------------------------------------------------------------------
scenario other-placeholder
base=$(git -C "$MAIN" rev-parse master)
add_placeholder "$S/wt-other" worktree-agent-ccc "$base"
merge_on_origin
run "$TASK"
expect_rc 0 "other-placeholder/default"
expect_dir "$S/wt-other" "other-placeholder/untouched"; expect_branch worktree-agent-ccc "other-placeholder/untouched"
run "$TASK" "$S/wt-other"
expect_rc 0 "other-placeholder/explicit"
expect_no_dir "$S/wt-other" "other-placeholder/explicit"; expect_no_branch worktree-agent-ccc "other-placeholder/explicit"

# ---------------------------------------------------------------------------
# #791: a role's OWN local branch (work786, t781-r2, ...) in the worktree named
# as the explicit argument. Clean + HEAD merged -> removed, branch deleted with
# -d. Uncommitted change / unmerged commit / another task/* branch -> STOP.
# ---------------------------------------------------------------------------
scenario role-branch
git -C "$MAIN" worktree add -q -b work7 "$S/wt-role" "$TIP" 2>/dev/null
merge_on_origin
run "$TASK" "$S/wt-role"
expect_rc 0 "role-branch"; expect_out "cleanup of '$TASK' complete" "role-branch"
expect_no_dir "$S/wt-role" "role-branch"; expect_no_branch work7 "role-branch"
expect_no_branch "$TASK" "role-branch"

scenario role-branch-dirty
git -C "$MAIN" worktree add -q -b work7 "$S/wt-role" "$TIP" 2>/dev/null
echo precious >>"$S/wt-role/f.txt"
merge_on_origin
run "$TASK" "$S/wt-role"
expect_rc 2 "role-branch-dirty"; expect_out "uncommitted tracked changes" "role-branch-dirty"
expect_dir "$S/wt-role" "role-branch-dirty"; expect_branch work7 "role-branch-dirty"
grep -q precious "$S/wt-role/f.txt" || fail "role-branch-dirty: the change was lost"
rm -rf "$TMPDIR"/task-cleanup-patches.*

scenario role-branch-unlanded
git -C "$MAIN" worktree add -q -b work7 "$S/wt-role" "$TIP" 2>/dev/null
echo x >"$S/wt-role/x.txt"
git -C "$S/wt-role" add x.txt
git -C "$S/wt-role" commit -q -m extra
merge_on_origin
run "$TASK" "$S/wt-role"
expect_rc 2 "role-branch-unlanded"; expect_out "not merged into origin/master" "role-branch-unlanded"
expect_dir "$S/wt-role" "role-branch-unlanded"; expect_branch work7 "role-branch-unlanded"
expect_branch "$TASK" "role-branch-unlanded"

# Shared / other-Task namespaces and the default branch are never deleted
# (user decision, #791), even when clean and merged.
for other in task/8-other release/v1.0.0 chore/agent-core-v1.0.0; do
  scenario "role-ns-$(echo "$other" | tr '/.' '--')"
  git -C "$MAIN" branch "$other" "$TIP"
  git -C "$MAIN" worktree add -q "$S/wt-role" "$other" 2>/dev/null
  merge_on_origin
  run "$TASK" "$S/wt-role"
  expect_rc 2 "role-ns/$other"; expect_out "not touching its branch" "role-ns/$other"
  expect_dir "$S/wt-role" "role-ns/$other"; expect_branch "$other" "role-ns/$other"
  expect_branch "$TASK" "role-ns/$other"
done

# The default branch in a second worktree. `worktree add --force` lets it hold
# `master` while the main checkout stays on `master` too, so the default-branch
# guard is the ONLY stop that can fire (never the "main checkout is not on the
# default branch" stop).
scenario role-ns-default
git -C "$MAIN" worktree add -q --force "$S/wt-role" master 2>/dev/null
merge_on_origin
run "$TASK" "$S/wt-role"
expect_rc 2 "role-ns/default"; expect_out "not touching its branch" "role-ns/default"
case "$OUT" in *"not on the default branch"*) fail "role-ns/default: the main-checkout stop fired too: $OUT" ;; esac
expect_branch "$TASK" "role-ns/default"
expect_dir "$S/wt-role" "role-ns/default"; expect_branch master "role-ns/default"

# ---------------------------------------------------------------------------
# documented empty-diff exception: status shows MM, git diff HEAD is empty
# ---------------------------------------------------------------------------
scenario mm-empty
add_wt "$S/wt-task" "$TASK"
echo changed >"$S/wt-task/f.txt"
git -C "$S/wt-task" add f.txt
echo base >"$S/wt-task/f.txt"
[ -n "$(git -C "$S/wt-task" status --porcelain)" ] || fail "mm-empty: scenario did not produce a dirty status"
[ -z "$(git -C "$S/wt-task" diff HEAD)" ] || fail "mm-empty: scenario diff is not empty"
merge_on_origin
run "$TASK"
expect_rc 0 "mm-empty"; expect_no_dir "$S/wt-task" "mm-empty"; expect_no_branch "$TASK" "mm-empty"

# ---------------------------------------------------------------------------
# STOP: real uncommitted tracked change — patch saved outside, nothing removed
# ---------------------------------------------------------------------------
scenario dirty-tracked
add_wt "$S/wt-task" "$TASK"
echo precious >>"$S/wt-task/f.txt"
merge_on_origin
run "$TASK"
expect_rc 2 "dirty-tracked"; expect_out "uncommitted tracked changes" "dirty-tracked"
expect_dir "$S/wt-task" "dirty-tracked"; expect_branch "$TASK" "dirty-tracked"
grep -q precious "$S/wt-task/f.txt" || fail "dirty-tracked: the change was lost"
patch=$(ls "$TMPDIR"/task-cleanup-patches.*/*.patch 2>/dev/null | head -n 1 || true)
if [ -n "$patch" ]; then
  grep -q precious "$patch" || fail "dirty-tracked: saved patch lacks the change"
  case "$patch" in "$S/wt-task"*) fail "dirty-tracked: patch saved inside the worktree" ;; esac
else
  fail "dirty-tracked: no patch file saved outside the worktree"
fi
rm -rf "$TMPDIR"/task-cleanup-patches.*

# ---------------------------------------------------------------------------
# STOP: untracked file only
# ---------------------------------------------------------------------------
scenario untracked
add_wt "$S/wt-task" "$TASK"
echo new >"$S/wt-task/newfile.txt"
merge_on_origin
run "$TASK"
expect_rc 2 "untracked"; expect_out "untracked files" "untracked"; expect_out "newfile.txt" "untracked"
expect_dir "$S/wt-task" "untracked"; expect_branch "$TASK" "untracked"

# ---------------------------------------------------------------------------
# STOP: Task branch not merged — nothing removed even though the worktree is clean
# ---------------------------------------------------------------------------
scenario unmerged
add_wt "$S/wt-task" "$TASK"
echo more >"$S/wt-task/h.txt"
git -C "$S/wt-task" add h.txt
git -C "$S/wt-task" commit -q -m "unmerged work"
# no merge_on_origin: origin/master never gets the branch
run "$TASK"
expect_rc 2 "unmerged"; expect_out "not merged" "unmerged"
expect_dir "$S/wt-task" "unmerged"; expect_branch "$TASK" "unmerged"

# ---------------------------------------------------------------------------
# STOP: unmerged Task branch with NO worktree (the branch check on its own)
# ---------------------------------------------------------------------------
scenario unmerged-branch-only
git -C "$MAIN" switch -q "$TASK"
echo more >"$MAIN/h.txt"
git -C "$MAIN" add h.txt
git -C "$MAIN" commit -q -m "unmerged work"
git -C "$MAIN" switch -q master
run "$TASK"
expect_rc 2 "unmerged-branch-only"; expect_out "branch '$TASK' (tip" "unmerged-branch-only"
expect_branch "$TASK" "unmerged-branch-only"

# ---------------------------------------------------------------------------
# --force discipline, observed on the real git calls through a logging shim:
# a plain clean removal carries no --force, the MM empty-diff removal does
# ---------------------------------------------------------------------------
REAL_GIT=$(command -v git)
SHIM="$WORK_DIR/shim"
mkdir -p "$SHIM"
cat >"$SHIM/git" <<EOF
#!/bin/sh
echo "\$*" >>"$WORK_DIR/git-calls.log"
exec "$REAL_GIT" "\$@"
EOF
chmod +x "$SHIM/git"

scenario force-clean
add_wt "$S/wt-task" "$TASK"
merge_on_origin
: >"$WORK_DIR/git-calls.log"
OUT=$(cd "$MAIN" && PATH="$SHIM:$PATH" sh "$SCRIPT" "$TASK" 2>&1) && RC=0 || RC=$?
expect_rc 0 "force-clean"
grep -q 'worktree remove' "$WORK_DIR/git-calls.log" || fail "force-clean: shim never saw 'worktree remove' (shim not in effect)"
! grep -q -- '--force' "$WORK_DIR/git-calls.log" || fail "force-clean: a clean worktree was removed with --force"

scenario force-mm
add_wt "$S/wt-task" "$TASK"
echo changed >"$S/wt-task/f.txt"
git -C "$S/wt-task" add f.txt
echo base >"$S/wt-task/f.txt"
merge_on_origin
: >"$WORK_DIR/git-calls.log"
OUT=$(cd "$MAIN" && PATH="$SHIM:$PATH" sh "$SCRIPT" "$TASK" 2>&1) && RC=0 || RC=$?
expect_rc 0 "force-mm"
grep -q 'worktree remove --force' "$WORK_DIR/git-calls.log" || fail "force-mm: the empty-diff exception did not use --force"
! grep -qE 'branch +-D' "$WORK_DIR/git-calls.log" || fail "force-mm: a force branch delete was issued"

# ---------------------------------------------------------------------------
# STOP: a worktree HEAD holds commits origin/master lacks (placeholder with
# extra work on top of the tip), Task branch itself merged
# ---------------------------------------------------------------------------
scenario wt-unlanded
add_placeholder "$S/wt-ph" worktree-agent-ddd "$TIP"
echo x >"$S/wt-ph/x.txt"
git -C "$S/wt-ph" add x.txt
git -C "$S/wt-ph" commit -q -m extra
merge_on_origin
run "$TASK" "$S/wt-ph"
expect_rc 2 "wt-unlanded"; expect_out "not merged into origin/master" "wt-unlanded"
expect_dir "$S/wt-ph" "wt-unlanded"; expect_branch worktree-agent-ddd "wt-unlanded"; expect_branch "$TASK" "wt-unlanded"

# ---------------------------------------------------------------------------
# STOP: locked worktree — left in place, branch kept
# ---------------------------------------------------------------------------
scenario locked
# The unlocked placeholder is listed FIRST: a script that only noticed the lock
# when `worktree remove` refused would already have removed it — a stop must
# leave everything in place.
add_placeholder "$S/wt-ph" worktree-agent-eee "$TIP"
add_wt "$S/wt-task" "$TASK"
git -C "$MAIN" worktree lock --reason "claude agent test" "$S/wt-task"
merge_on_origin
run "$TASK"
expect_rc 2 "locked"; expect_out "is locked" "locked"; expect_out "nothing was removed" "locked"
expect_dir "$S/wt-task" "locked"; expect_branch "$TASK" "locked"
expect_dir "$S/wt-ph" "locked/atomic"; expect_branch worktree-agent-eee "locked/atomic"

# ---------------------------------------------------------------------------
# STOP: main checkout not on the default branch
# ---------------------------------------------------------------------------
scenario main-foreign
add_wt "$S/wt-task" "$TASK"
merge_on_origin
git -C "$MAIN" switch -q -c scratch
run "$TASK"
expect_rc 2 "main-foreign"; expect_out "not on the default branch" "main-foreign"
expect_dir "$S/wt-task" "main-foreign"; expect_branch "$TASK" "main-foreign"

# ---------------------------------------------------------------------------
# STOP: local default branch cannot fast-forward (diverged) — with a clean
# worktree present: the stop must come BEFORE any removal, so the worktree
# and every branch survive (a half-done stop was the old failure)
# ---------------------------------------------------------------------------
scenario diverged
add_wt "$S/wt-task" "$TASK"
merge_on_origin
echo local >"$MAIN/local.txt"
git -C "$MAIN" add local.txt
git -C "$MAIN" commit -q -m "local-only commit"
run "$TASK"
expect_rc 2 "diverged"; expect_out "fast-forward" "diverged"; expect_out "nothing was removed" "diverged"
expect_dir "$S/wt-task" "diverged"; expect_branch "$TASK" "diverged"

# ---------------------------------------------------------------------------
# STOP: an untracked file in the main checkout collides with a path the
# fast-forward brings in (the Task's own g.txt) — again with a worktree that
# must survive
# ---------------------------------------------------------------------------
scenario ff-collision
add_wt "$S/wt-task" "$TASK"
merge_on_origin
echo mine >"$MAIN/g.txt"
run "$TASK"
expect_rc 2 "ff-collision"; expect_out "would touch" "ff-collision"; expect_out "nothing was removed" "ff-collision"
expect_dir "$S/wt-task" "ff-collision"; expect_branch "$TASK" "ff-collision"
grep -q mine "$MAIN/g.txt" || fail "ff-collision: the main checkout's local file was lost"

# ---------------------------------------------------------------------------
# STOP: a failing `git diff HEAD` is not an empty diff — it must stop, never
# reach --force (shim makes exactly that call fail)
# ---------------------------------------------------------------------------
FAILSHIM="$WORK_DIR/failshim"
mkdir -p "$FAILSHIM"
cat >"$FAILSHIM/git" <<EOF
#!/bin/sh
case " \$* " in
  *" diff HEAD "*) echo "fatal: simulated diff failure" >&2; exit 1 ;;
esac
exec "$REAL_GIT" "\$@"
EOF
chmod +x "$FAILSHIM/git"
scenario diff-fails
add_wt "$S/wt-task" "$TASK"
echo changed >"$S/wt-task/f.txt"
git -C "$S/wt-task" add f.txt
echo base >"$S/wt-task/f.txt"
merge_on_origin
OUT=$(cd "$MAIN" && PATH="$FAILSHIM:$PATH" sh "$SCRIPT" "$TASK" 2>&1) && RC=0 || RC=$?
expect_rc 2 "diff-fails"; expect_out "cannot read the diff" "diff-fails"
expect_dir "$S/wt-task" "diff-fails"; expect_branch "$TASK" "diff-fails"

# ---------------------------------------------------------------------------
# runs from inside a linked worktree that is NOT a target: fine; from inside a
# target: stop
# ---------------------------------------------------------------------------
scenario from-target
add_wt "$S/wt-task" "$TASK"
merge_on_origin
OUT=$(cd "$S/wt-task" && sh "$SCRIPT" "$TASK" 2>&1) && RC=0 || RC=$?
expect_rc 2 "from-inside-target"; expect_dir "$S/wt-task" "from-inside-target"

# ---------------------------------------------------------------------------
# dispatch worktrees (#848): --agents selects the worktree of each recorded
# agent id (directory agent-<id>) plus the branch checked out in it
# ---------------------------------------------------------------------------
# add_dispatch <id> <branch> — harness-style worktree agent-<id> on its own branch.
add_dispatch() {
  git -C "$MAIN" worktree add -q -b "$2" "$S/agent-$1" master 2>/dev/null
}

# 1. Task-branch worktree + two dispatch worktrees on their own branches
scenario disp-ok
add_wt "$S/wt-task" "$TASK"
add_dispatch rev1 rev613
add_dispatch qa1 qa-604
merge_on_origin
run "$TASK" --agents rev1,qa1
expect_rc 0 "dispatch/ok"; expect_out "cleanup of '$TASK' complete" "dispatch/ok"
expect_no_dir "$S/wt-task" "dispatch/ok"; expect_no_dir "$S/agent-rev1" "dispatch/ok"; expect_no_dir "$S/agent-qa1" "dispatch/ok"
expect_no_branch "$TASK" "dispatch/ok"; expect_no_branch rev613 "dispatch/ok"; expect_no_branch qa-604 "dispatch/ok"
# without --agents the same dispatch worktrees are never selected
scenario disp-noflag
add_dispatch rev1 rev613
merge_on_origin
run "$TASK"
expect_rc 0 "dispatch/no-flag"; expect_dir "$S/agent-rev1" "dispatch/no-flag"; expect_branch rev613 "dispatch/no-flag"

# 2. an untracked file in one dispatch worktree: stop, nothing removed, named
scenario disp-dirty
add_wt "$S/wt-task" "$TASK"
add_dispatch rev1 rev613
add_dispatch qa1 qa-604
echo junk >"$S/agent-qa1/untracked.txt"
merge_on_origin
run "$TASK" --agents rev1,qa1
expect_rc 2 "dispatch/untracked"; expect_out "/agent-qa1" "dispatch/untracked"; expect_out "untracked" "dispatch/untracked"
expect_dir "$S/wt-task" "dispatch/untracked"; expect_dir "$S/agent-rev1" "dispatch/untracked"; expect_dir "$S/agent-qa1" "dispatch/untracked"
expect_branch "$TASK" "dispatch/untracked"; expect_branch rev613 "dispatch/untracked"

# 3. a dispatch worktree whose HEAD is not merged: stop, nothing removed
scenario disp-unmerged
add_wt "$S/wt-task" "$TASK"
add_dispatch rev1 rev613
add_dispatch qa1 qa-604
echo more >"$S/agent-qa1/h.txt"
git -C "$S/agent-qa1" add h.txt
git -C "$S/agent-qa1" commit -q -m unmerged
merge_on_origin
run "$TASK" --agents rev1,qa1
expect_rc 2 "dispatch/unmerged"; expect_out "/agent-qa1" "dispatch/unmerged"
expect_dir "$S/wt-task" "dispatch/unmerged"; expect_dir "$S/agent-rev1" "dispatch/unmerged"; expect_dir "$S/agent-qa1" "dispatch/unmerged"
expect_branch qa-604 "dispatch/unmerged"

# 4. a recorded agent id with no worktree is skipped silently
scenario disp-missing
add_wt "$S/wt-task" "$TASK"
add_dispatch rev1 rev613
merge_on_origin
run "$TASK" --agents gone1,rev1,gone2
expect_rc 0 "dispatch/missing-id"; expect_no_dir "$S/agent-rev1" "dispatch/missing-id"; expect_no_branch rev613 "dispatch/missing-id"
case "$OUT" in *gone1*) fail "dispatch/missing-id: the unknown id was reported: $OUT" ;; esac

# a dispatch worktree on a shared branch (task/*) is never deleted: stop
scenario disp-shared
git -C "$MAIN" branch task/9-other master
add_wt "$S/agent-rev1" task/9-other
merge_on_origin
run "$TASK" --agents rev1
expect_rc 2 "dispatch/shared-branch"; expect_dir "$S/agent-rev1" "dispatch/shared-branch"; expect_branch task/9-other "dispatch/shared-branch"

# usage: --agents needs a value
run "$TASK" --agents; expect_rc 1 "dispatch/agents-without-value"

# ---------------------------------------------------------------------------
# static guard: the script never force-deletes a branch, and --force appears
# only on the guarded empty-diff path
# ---------------------------------------------------------------------------
if grep -nE 'branch +(-D|--delete +--force|-d +-f)|branch +-[a-zA-Z]*D' "$SCRIPT" | grep -v '^[0-9]*:[[:space:]]*#' | grep -v 'human:' | grep -v 'echo' >/dev/null; then
  fail "static: script contains a force branch delete"
fi
# Outside comments, --force may appear exactly four times: the one flag
# assignment, the two human-command hints in stop reports and the TLS-30 STOP
# rule line. A fifth (or a
# second assignment) is a new force path and must be argued for in review.
force_code=$(grep -- '--force' "$SCRIPT" | grep -vc '^[[:space:]]*#' || true)
[ "$force_code" -eq 4 ] || fail "static: expected exactly 4 non-comment --force lines, found $force_code"
force_assign=$(grep -c 'flag="--force"' "$SCRIPT" || true)
[ "$force_assign" -eq 1 ] || fail "static: expected exactly one flag=\"--force\" assignment, found $force_assign"

if [ "$FAILED" -ne 0 ]; then
  echo "task-cleanup.sh: FAILED" >&2
  exit 1
fi
echo "OK: all task-cleanup.sh cases passed (usage errors, happy path with Task-branch worktree + placeholder at tip, re-run, placeholder-only, branch-only, other-Task placeholder untouched + explicit path, MM empty-diff forced removal, STOP on tracked changes with patch saved outside / untracked files / unmerged branch (with and without a worktree) / unlanded worktree HEAD / locked worktree (siblings untouched) / main checkout off default / diverged default branch and fast-forward path collision (both with a worktree that must survive) / failing git diff is not an empty diff / run from inside a target, dispatch worktrees via --agents (removed with their branches; STOP on untracked / unmerged / shared branch; unknown id skipped; no flag selects none), no force branch delete, --force only on the empty-diff path [observed through a git shim])"
