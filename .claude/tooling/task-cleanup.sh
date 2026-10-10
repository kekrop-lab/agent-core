#!/bin/sh
# VENDORED from agent-core@v2.14.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# task-cleanup.sh — the local cleanup the Architect runs ONCE, at close, for a
# Task whose branch is already merged and named explicitly:
#
#   sh .claude/tooling/task-cleanup.sh <task-branch> [<worktree-path>]
#
# It performs the whole sequence or stops without removing anything and says
# exactly what it found plus the command a human would run:
#
#   1. identify the linked worktree(s) to remove: every linked worktree with
#      <task-branch> checked out, every linked worktree on a harness
#      placeholder branch (`worktree-agent-*`) whose HEAD is exactly the Task
#      branch's tip, and the optional <worktree-path> (the one argument that
#      reaches a placeholder worktree whose HEAD is NOT the Task tip — a
#      placeholder at an older commit is some OTHER Task's live worktree and
#      is never touched by guesswork). A worktree named by <worktree-path>
#      may also stand on a role's OWN local branch (`work786`, `t781-r2`, ...,
#      any name outside the namespaces below): it is removed and its branch
#      deleted with `git branch -d` under the same checks as every target —
#      worktree clean, HEAD merged into the default branch, so no commit is
#      lost. If that branch is `task/*`, `release/*`, `chore/*` (the Task
#      branch itself excepted) or the default branch, it is a shared or
#      another Task's branch: STOP, nothing removed, branch never deleted.
#      The scan alone never selects such a worktree;
#   2. `git fetch --prune` (the Task branch's remote-tracking ref is read
#      first, then pruned), so `git branch -d` is not fooled by a stale
#      upstream;
#   3. require every target worktree clean — `git status --porcelain`
#      including untracked files — except the documented empty-diff case
#      (status shows `MM` but `git diff HEAD` is empty: removed with
#      `--force`, nothing to lose), and every HEAD already merged into the
#      default branch;
#   4. `git worktree remove` each, fast-forward the main checkout's local
#      default branch to origin's, then `git branch -d` each placeholder
#      branch and the Task branch. The delete comes after the fast-forward
#      because `-d` compares against the CURRENT branch's tip, not only the
#      upstream.
#
# STOPS (exit 2, nothing removed — every check, the fast-forward's
# preconditions included, runs before the first removal, so a stop is never
# half-done and a re-run is always safe; the one residual case is git itself
# refusing a removal after an earlier target went, reported with what was
# already removed):
# uncommitted or untracked changes (a non-empty tracked diff is saved to a
# patch file OUTSIDE every worktree first), a Task branch not merged into the
# default branch, a worktree HEAD not merged, a `locked` worktree (left for
# the harness to clear — `locked` says nothing about liveness either way), a
# main checkout that is not on the default branch, a fast-forward that is not
# one. Never `branch -D`; `--force` only for the empty-diff case above.
#
# What this script cannot know: whether a worktree's sub-session is FINISHED.
# Naming the branch at close is the Architect's assertion that it is; a
# worktree not tied to the branch (neither on it nor a placeholder at its
# tip) is never selected, so a concurrent Task's worktree survives.
#
# Remote is `origin`; the default branch is read from `origin/HEAD`
# (fallback: `origin/main`, then `origin/master`). Run it from any checkout of
# the repository, a linked worktree included; the main checkout is resolved
# from `git worktree list`.
#
# Exit: 0 cleanup done (or nothing to do); 1 usage / precondition error;
# 2 stopped on something unsafe (report on stdout).
#
# Classified agent-facing, Task #690 — run by the Architect once per Task at
# close (the item_close next-step line), never by CI and never
# as a background sweep.
# ---------------------------------------------------------------------------
set -eu

usage() {
  echo "Usage: $0 <task-branch> [<worktree-path>]" >&2
  exit 1
}

[ "$#" -ge 1 ] && [ "$#" -le 2 ] || usage
task=$1
wt_arg=${2:-}
[ -n "$task" ] || usage

die() {
  echo "ERROR: task-cleanup.sh: $*" >&2
  exit 1
}

case "$task" in
  -*) die "branch name '$task' must not start with '-'" ;;
esac
git check-ref-format --branch "$task" >/dev/null 2>&1 \
  || die "'$task' is not a valid branch name"
git rev-parse --git-common-dir >/dev/null 2>&1 \
  || die "not inside a git repository"

TAB=$(printf '\t')
TMP=$(mktemp -d 2>/dev/null) || die "cannot create a scratch directory"
trap 'rm -rf "$TMP"' EXIT
STOPS="$TMP/stops"
: >"$STOPS"
PATCH_DIR=""

# stop <what> <human command> — queue one stop; nothing is removed until the
# whole preflight has run and found none.
stop() {
  {
    echo "STOP: $1"
    echo "  human: $2"
  } >>"$STOPS"
}

# Registered worktrees as "path<TAB>head<TAB>branch-ref<TAB>locked|-", one per
# line; "-" stands for "none" so `read` never collapses an empty field.
git worktree list --porcelain | awk -v RS= -F'\n' '{
  path = ""; head = "-"; br = "-"; lk = "-"
  for (i = 1; i <= NF; i++) {
    if ($i ~ /^worktree /) path = substr($i, 10)
    else if ($i ~ /^HEAD /) head = substr($i, 6)
    else if ($i ~ /^branch /) br = substr($i, 8)
    else if ($i ~ /^locked/) lk = "locked"
  }
  printf "%s\t%s\t%s\t%s\n", path, head, br, lk
}' >"$TMP/worktrees"

IFS="$TAB" read -r main _ main_br _ <"$TMP/worktrees" || die "no worktree listed"
g() { git -C "$main" "$@"; }

# The default branch, from the remote's own HEAD where it is set.
default=$(g symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||') || default=""
if [ -z "$default" ]; then
  for c in main master; do
    if g rev-parse -q --verify "refs/remotes/origin/$c" >/dev/null 2>&1; then
      default=$c
      break
    fi
  done
fi
[ -n "$default" ] || die "cannot determine the default branch (no origin/HEAD, origin/main or origin/master)"
[ "$task" != "$default" ] || die "'$task' is the default branch; refusing"

# Tips before pruning: the local branch and the remote-tracking ref both.
local_tip=$(g rev-parse -q --verify "refs/heads/$task^{commit}" 2>/dev/null) || local_tip=""
remote_tip=$(g rev-parse -q --verify "refs/remotes/origin/$task^{commit}" 2>/dev/null) || remote_tip=""
tip=${local_tip:-$remote_tip}

g fetch -q --prune origin || die "git fetch --prune origin failed; cannot verify what is merged"
upstream="refs/remotes/origin/$default"
g rev-parse -q --verify "$upstream" >/dev/null 2>&1 || die "origin/$default not found after fetch"

# --- main checkout must be on the default branch --------------------------
if [ "$main_br" != "refs/heads/$default" ]; then
  stop "the main checkout ($main) is on '${main_br#refs/heads/}', not on the default branch '$default'" \
    "git -C $main switch $default   # then re-run"
fi

# --- the fast-forward must be possible, checked NOW rather than after the
# worktrees are gone, so a stop here never leaves the cleanup half done ------
if [ "$main_br" = "refs/heads/$default" ]; then
  if ! g merge-base --is-ancestor "refs/heads/$default" "$upstream"; then
    stop "local '$default' has commits origin/$default lacks, so it cannot fast-forward" \
      "git -C $main log --oneline origin/$default..$default   # decide what to do with them"
  else
    # Paths the incoming range touches vs. paths the main checkout has dirty
    # or untracked: a collision makes `merge --ff-only` refuse.
    g diff --name-only "refs/heads/$default" "$upstream" >"$TMP/incoming" 2>/dev/null \
      || stop "cannot list the incoming changes of origin/$default" "git -C $main diff --name-only $default origin/$default"
    g status --porcelain 2>/dev/null | cut -c4- | sed 's/.* -> //' >"$TMP/main-dirty" || true
    clash=$(awk 'NR == FNR { inc[$0] = 1; next }
      { d = $0; if (d in inc) { print d; next }
        if (d ~ /\/$/) for (f in inc) if (index(f, d) == 1) { print f } }' \
      "$TMP/incoming" "$TMP/main-dirty" | head -n 5 | tr '\n' ' ')
    if [ -n "$clash" ]; then
      stop "the main checkout has local changes to paths the fast-forward of '$default' would touch: $clash" \
        "git -C $main status   # commit, move or discard them yourself, then re-run"
    fi
  fi
fi

# --- the Task branch must be merged ---------------------------------------
for t in "$local_tip" "$remote_tip"; do
  [ -n "$t" ] || continue
  if ! g merge-base --is-ancestor "$t" "$upstream"; then
    stop "branch '$task' (tip $t) is not merged into origin/$default" \
      "git -C $main log --oneline origin/$default..$t   # inspect; merge it, or drop it deliberately yourself"
  fi
done

# --- select the worktrees to remove ---------------------------------------
arg_top=""
if [ -n "$wt_arg" ]; then
  arg_top=$(git -C "$wt_arg" rev-parse --show-toplevel 2>/dev/null) \
    || die "worktree path '$wt_arg' is not a git checkout"
fi
cwd_top=$(git rev-parse --show-toplevel 2>/dev/null) || cwd_top=""

: >"$TMP/targets" # path<TAB>force(0|1)<TAB>branch-to-delete|-
arg_found=0
n=0
while IFS="$TAB" read -r p h br lk; do
  n=$((n + 1))
  [ "$n" -gt 1 ] || continue # the main checkout is never a target
  pick=0
  del="-"
  case "$br" in
    "refs/heads/$task") pick=1 ;;
    refs/heads/worktree-agent-*)
      if [ -n "$tip" ] && [ "$h" = "$tip" ]; then pick=1; fi
      ;;
  esac
  if [ -n "$arg_top" ] && [ "$p" = "$arg_top" ]; then
    pick=1
    arg_found=1
  fi
  [ "$pick" = 1 ] || continue
  case "$br" in
    "refs/heads/$task") ;;
    refs/heads/worktree-agent-*) del=${br#refs/heads/} ;;
    -) ;;
    refs/heads/*)
      # A role's own local branch (work786, t781-r2, ...). Only reachable via
      # the explicit <worktree-path> (the scan never picks it). Shared or
      # other-Task branches are never a role's scratch branch: STOP and never
      # delete them (#791). Anything else is deleted with `-d` below, after
      # the same clean + HEAD-merged checks every target passes.
      b=${br#refs/heads/}
      case "$b" in
        task/* | release/* | chore/* | "$default")
          stop "worktree $p is on '$b', a shared or another Task's branch (task/*, release/*, chore/*, the default branch); not touching its branch" \
            "git worktree remove $p   # and decide about '$b' yourself"
          continue
          ;;
      esac
      del=$b
      ;;
  esac

  if [ -n "$cwd_top" ] && [ "$cwd_top" = "$p" ]; then
    stop "this command is running inside the worktree $p it was asked to remove" \
      "run the script from the main checkout ($main)"
    continue
  fi
  if [ "$lk" = locked ]; then
    stop "worktree $p is locked (harness bookkeeping, not a liveness signal); leaving it, the harness clears its own" \
      "git worktree unlock $p && git worktree remove $p   # only once you are sure it is finished"
    continue
  fi
  if ! g merge-base --is-ancestor "$h" "$upstream"; then
    stop "worktree $p (HEAD $h) holds commits not merged into origin/$default" \
      "git -C $p log --oneline origin/$default..HEAD   # inspect before discarding anything"
    continue
  fi

  force=0
  st=$(git -C "$p" status --porcelain 2>&1) || {
    stop "cannot read the status of worktree $p: $st" "git -C $p status"
    continue
  }
  if [ -n "$st" ]; then
    untracked=$(printf '%s\n' "$st" | grep '^??' || true)
    # Real tracked changes are saved OUTSIDE every worktree before anything
    # else, so the report points at something that survives a removal.
    # A failed diff is NOT an empty diff: it must stop, never reach --force.
    if ! git -C "$p" diff HEAD >"$TMP/diff" 2>"$TMP/diff.err"; then
      stop "cannot read the diff of worktree $p: $(cat "$TMP/diff.err")" "git -C $p diff HEAD"
      continue
    fi
    if [ -s "$TMP/diff" ]; then
      [ -n "$PATCH_DIR" ] || PATCH_DIR=$(mktemp -d "${TMPDIR:-/tmp}/task-cleanup-patches.XXXXXX")
      patch="$PATCH_DIR/$(basename "$p").patch"
      cp "$TMP/diff" "$patch"
      stop "worktree $p has uncommitted tracked changes (saved to $patch)" \
        "git -C $p status; if the work is worthless: git worktree remove --force $p"
    fi
    if [ -n "$untracked" ]; then
      stop "worktree $p has untracked files: $(printf '%s' "$untracked" | head -n 5 | tr '\n' ' ')" \
        "git -C $p status --porcelain; save what matters, then git worktree remove --force $p"
    fi
    if [ ! -s "$TMP/diff" ] && [ -z "$untracked" ]; then
      # `MM` with an empty `git diff HEAD`: no line of real work to lose.
      force=1
    else
      continue
    fi
  fi
  printf '%s\t%s\t%s\n' "$p" "$force" "$del" >>"$TMP/targets"
done <"$TMP/worktrees"

if [ -n "$wt_arg" ] && [ "$arg_found" = 0 ]; then
  die "'$wt_arg' is not a linked worktree of this repository (or is the main checkout)"
fi

if [ -s "$STOPS" ]; then
  echo "task-cleanup.sh: stopped on '$task' — nothing was removed. Found:"
  cat "$STOPS"
  exit 2
fi

# --- perform --------------------------------------------------------------
dels=""
done_wts=""
while IFS="$TAB" read -r p force del; do
  if [ "$force" = 1 ]; then
    flag="--force"
  else
    flag=""
  fi
  if ! out=$(g worktree remove $flag "$p" 2>&1); then
    echo "task-cleanup.sh: stopped — 'git worktree remove' refused $p (already removed before it:${done_wts:- none}):"
    echo "  $out"
    echo "  human: inspect it with 'git worktree list --porcelain'; a lock is the harness's own, leave it"
    exit 2
  fi
  echo "OK: removed worktree $p"
  done_wts="$done_wts $p"
  [ "$del" = "-" ] || dels="$dels $del"
done <"$TMP/targets"

if ! out=$(g merge --ff-only "$upstream" 2>&1); then
  echo "task-cleanup.sh: stopped — local '$default' is not a fast-forward of origin/$default:"
  echo "  $out"
  echo "  human: git -C $main status; git -C $main log --oneline origin/$default..$default"
  exit 2
fi
echo "OK: local '$default' is at origin/$default"

for b in $dels $task; do
  g rev-parse -q --verify "refs/heads/$b" >/dev/null 2>&1 || continue
  if ! out=$(g branch -d "$b" 2>&1); then
    echo "task-cleanup.sh: stopped — 'git branch -d $b' refused:"
    echo "  $out"
    echo "  human: git -C $main log --oneline $default..$b   # unmerged commits? delete with -D only if you mean to lose them"
    exit 2
  fi
  echo "OK: deleted branch $b"
done
echo "OK: cleanup of '$task' complete"
