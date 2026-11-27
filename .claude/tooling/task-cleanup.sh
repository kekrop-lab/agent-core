#!/bin/sh
# VENDORED from agent-core@v2.39.3 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# task-cleanup.sh — the local cleanup the Architect runs ONCE, at close, for a
# Task whose branch is already merged and named explicitly:
#
#   sh .claude/tooling/task-cleanup.sh <task-branch> [<worktree-path>] [--agents <id>[,<id>...]]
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
#      The scan alone never selects such a worktree. `--agents` takes the
#      agent_id of every dispatches[] entry of the Task's execution report
#      (the `item_close` next step passes them): the linked worktree the
#      harness made for each (its directory is named `agent-<id>`) is
#      selected the same way, with the branch checked out in it, under the
#      same checks and the same shared-branch stop; an id with no worktree
#      is skipped silently;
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
#      upstream. When the worktree's folder is still on disk after
#      `git worktree remove` (git already forgot it; also when that command
#      exited non-zero after deregistering it), the script deletes the folder
#      itself and says so — only if it resolves inside
#      `<main checkout>/.claude/worktrees/`, and never through a link: each
#      symlink/junction inside is unlinked, its target untouched. A leftover
#      outside that directory, or one that cannot be fully deleted, is
#      reported with its path and exits 2 instead of printing OK.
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
# one, a worktree whose folder holds another registered worktree (removing it
# would delete the inner one's files; --sweep lists it with that reason and
# goes on). Never `branch -D`; `--force` only for the empty-diff case above.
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
# `sh .claude/tooling/task-cleanup.sh --list` (no other argument) is a separate,
# READ-ONLY mode: it lists every linked worktree and every local branch other
# than the default branch with the reason each is still there (unmerged HEAD,
# uncommitted changes, untracked files, lock) and removes nothing.
#
# `sh .claude/tooling/task-cleanup.sh --sweep` (no other argument) is the
# REMOVING mode used by the release plan's last step, local-sweep (fact
# MCP-PLAN-16): after `git fetch --prune` it removes every clean, unlocked
# linked worktree whose HEAD is merged into the default branch, every orphan
# folder under `<main checkout>/.claude/worktrees/` (through `remove_leftover`),
# and every local branch merged into the default branch (`git branch -d`,
# never `-D`; the default branch and a branch checked out in a remaining
# worktree stay). A failing item is listed with its reason and the sweep goes
# on. It prints what was removed, then the `--list` per-item list for what
# is left. Exit: 0 nothing left; 2 finished, at least one item left;
# 1 usage / precondition error (nothing removed).
#
# Exit of the per-Task mode: 0 cleanup done (or nothing to do); 1 usage /
# precondition error; 2 stopped on something unsafe (report on stdout).
#
# Classified agent-facing, Task #690 — run by the Architect once per Task at
# close (the item_close next-step line), never by CI and never
# as a background sweep.
# ---------------------------------------------------------------------------
set -eu

# stop_rule — the closing line of every exit-2 output (TLS-30): printed last,
# right where a role reads it, so the never-force rule needs no copy elsewhere.
stop_rule() {
  echo "STOP rule: nothing listed here was removed; never force past it with --force or -D; never discard a saved patch; ask the owner about each item listed."
}

usage() {
  echo "Usage: $0 <task-branch> [<worktree-path>] [--agents <id>[,<id>...]] | $0 --list | $0 --sweep" >&2
  exit 1
}

# remove_leftover <path> — delete a worktree folder git left on disk. Only a
# folder that resolves INSIDE <main checkout>/.claude/worktrees/ is ever
# deleted, and never through a link: the folder itself must not be a link, and
# every symlink/junction inside it is unlinked first (its target untouched)
# before `rm -rf`, which does not follow links either. pnpm's node_modules is
# full of links into a shared store outside the repository. Returns 1 with
# LEFTOVER_WHY set (path + what remains) when it cannot delete the folder.
# Defined ahead of every mode: the per-Task cleanup and --sweep share it; the
# caller sets $main (the main checkout).
LEFTOVER_WHY=""
remove_leftover() {
  lo_path=$1
  lo_root="$(CDPATH= cd -P -- "$main/.claude/worktrees" 2>/dev/null && pwd -P)" || lo_root=""
  lo_parent="$(CDPATH= cd -P -- "$(dirname -- "$lo_path")" 2>/dev/null && pwd -P)" || lo_parent=""
  lo_real="$lo_parent/$(basename -- "$lo_path")"
  if [ -L "$lo_path" ] || [ -z "$lo_root" ] || [ -z "$lo_parent" ]; then
    LEFTOVER_WHY="  $lo_path is a link or cannot be resolved; not deleting it"
    return 1
  fi
  case "$lo_real" in
    "$lo_root"/?*) ;;
    *)
      LEFTOVER_WHY="  $lo_path is outside $main/.claude/worktrees/; not deleting it (nothing was deleted)"
      return 1
      ;;
  esac
  # Unlink links first; -xdev is deliberately absent: a link is removed, not entered.
  find "$lo_path" -type l -exec rm -f {} + 2>/dev/null || true
  rm -rf "$lo_path" 2>/dev/null || true
  if [ -e "$lo_path" ] || [ -L "$lo_path" ]; then
    lo_left=$(find "$lo_path" 2>/dev/null | head -n 10 | tr '\n' ' ')
    LEFTOVER_WHY="  could not delete $lo_path fully; remains: ${lo_left:-$lo_path (unlistable)}"
    return 1
  fi
  return 0
}

# build_registered <worktrees-file> <out-file> — every registered worktree path
# (first tab field of each line) in BOTH spellings, git's (C:/x) and the shell's
# resolved one (/c/x), one per line: a path is compared against either.
build_registered() {
  : >"$2"
  while IFS="$(printf '\t')" read -r br_p _ _ _; do
    printf '%s\n' "$br_p" >>"$2"
    if br_rp=$(CDPATH= cd -P -- "$br_p" 2>/dev/null && pwd -P); then printf '%s\n' "$br_rp" >>"$2"; fi
  done <"$1"
}

# holds_registered <entry> <registered-file> [strict] — success when a path in
# the file equals or lies inside <entry>, in either spelling and also when the
# entry is a link into a folder holding one. With `strict` the entry's own
# path does not count, only a worktree INSIDE it (a worktree asking whether it
# contains another one). Sets HELD_PATH to the first match.
HELD_PATH=""
holds_registered() {
  hr_e=$1
  hr_er=$(CDPATH= cd -P -- "$hr_e" 2>/dev/null && pwd -P) || hr_er=""
  while IFS= read -r hr_r; do
    if [ "${3:-}" != strict ]; then
      case "$hr_r" in
        "$hr_e") HELD_PATH=$hr_r; return 0 ;;
      esac
    fi
    case "$hr_r" in
      "$hr_e"/*) HELD_PATH=$hr_r; return 0 ;;
    esac
    if [ -n "$hr_er" ]; then
      if [ "${3:-}" != strict ]; then
        case "$hr_r" in
          "$hr_er") HELD_PATH=$hr_r; return 0 ;;
        esac
      fi
      case "$hr_r" in
        "$hr_er"/*) HELD_PATH=$hr_r; return 0 ;;
      esac
    fi
  done <"$2"
  return 1
}

# --- shared by --list (read-only) and --sweep (removing) -------------------
# "Merged" is judged against the local and the remote-tracking default branch
# as they stand now. --list fetches nothing; --sweep fetches with prune first.
LTAB=$(printf '\t')
LTMP=""
lmain=""
ldef=""
lcount=0
bcount=0
lg() { git --no-optional-locks -C "$lmain" "$@"; }
# read_worktrees — registered worktrees as "path<TAB>head<TAB>branch-ref<TAB>locked|-"
# into $LTMP/worktrees, one per line, "-" for "none" so `read` never collapses a field.
# Returns 1 when git cannot list the worktrees (or lists none): a caller never
# works from an empty or stale view, so every read fails closed.
read_worktrees() {
  git --no-optional-locks -C "${lmain:-.}" worktree list --porcelain >"$LTMP/wt.raw" || return 1
  [ -s "$LTMP/wt.raw" ] || return 1
  awk -v RS= -F'\n' '{
    path = ""; head = "-"; br = "-"; lk = "-"
    for (i = 1; i <= NF; i++) {
      if ($i ~ /^worktree /) path = substr($i, 10)
      else if ($i ~ /^HEAD /) head = substr($i, 6)
      else if ($i ~ /^branch /) br = substr($i, 8)
      else if ($i ~ /^locked/) lk = "locked"
    }
    printf "%s\t%s\t%s\t%s\n", path, head, br, lk
  }' "$LTMP/wt.raw" >"$LTMP/worktrees" || return 1
}
list_setup() {
  git rev-parse --git-common-dir >/dev/null 2>&1 || { echo "ERROR: task-cleanup.sh: not inside a git repository" >&2; exit 1; }
  LTMP=$(mktemp -d 2>/dev/null) || { echo "ERROR: task-cleanup.sh: cannot create a scratch directory" >&2; exit 1; }
  trap 'rm -rf "$LTMP"' EXIT
  : >"$LTMP/extra" # "wt:<path>|br:<branch><TAB>reason": a failure --sweep adds to an entry's reasons
  read_worktrees || { echo "ERROR: task-cleanup.sh: cannot read the worktree list; nothing was removed" >&2; exit 1; }
  IFS="$LTAB" read -r lmain _ _ _ <"$LTMP/worktrees" || { echo "ERROR: task-cleanup.sh: no worktree listed" >&2; exit 1; }
  ldef=$(lg symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||') || ldef=""
  if [ -z "$ldef" ]; then
    for c in main master; do
      if lg rev-parse -q --verify "refs/remotes/origin/$c" >/dev/null 2>&1; then ldef=$c; break; fi
    done
  fi
  [ -n "$ldef" ] || { echo "ERROR: task-cleanup.sh: cannot determine the default branch (no origin/HEAD, origin/main or origin/master)" >&2; exit 1; }
}
# merged_into_default <commit> — reachable from the local or the remote-tracking default branch.
merged_into_default() {
  lg merge-base --is-ancestor "$1" "refs/heads/$ldef" 2>/dev/null && return 0
  lg merge-base --is-ancestor "$1" "refs/remotes/origin/$ldef" 2>/dev/null && return 0
  return 1
}
# extra_reason <key> <reason> — note why --sweep left an entry (shown beside its other reasons).
extra_reason() {
  printf '%s\t%s\n' "$1" "$(printf '%s' "$2" | tr '\n' ' ')" >>"$LTMP/extra"
}
# list_report — the per-item list: every linked worktree and every local branch
# other than the default branch, each with the reason it is still there.
list_report() {
  echo "Linked worktrees:"
  lcount=0
  ln=0
  while IFS="$LTAB" read -r p h br lk; do
    ln=$((ln + 1))
    [ "$ln" -gt 1 ] || continue # the main checkout is not a linked worktree
    lcount=$((lcount + 1))
    reasons=""
    [ "$lk" != locked ] || reasons="$reasons; locked"
    if [ "$h" = "-" ] || ! merged_into_default "$h"; then reasons="$reasons; unmerged HEAD (commits not in $ldef)"; fi
    if lst=$(git --no-optional-locks -C "$p" status --porcelain 2>&1); then
      if printf '%s\n' "$lst" | grep -v '^??' | grep -q .; then reasons="$reasons; uncommitted changes"; fi
      if printf '%s\n' "$lst" | grep -q '^??'; then reasons="$reasons; untracked files"; fi
    else
      reasons="$reasons; status unreadable"
    fi
    reasons="$reasons$(awk -F"$LTAB" -v k="wt:$p" '$1 == k { printf "; %s", $2 }' "$LTMP/extra")"
    [ -n "$reasons" ] || reasons="; merged and clean, no blocker (still present)"
    if [ "$br" = "-" ]; then bl=detached; else bl=${br#refs/heads/}; fi
    echo "  $p [$bl]: ${reasons#; }"
  done <"$LTMP/worktrees"
  [ "$lcount" -gt 0 ] || echo "  (none)"
  echo "Local branches other than $ldef:"
  bcount=0
  lg for-each-ref --format='%(refname:short)' refs/heads/ >"$LTMP/branches"
  while IFS= read -r b; do
    [ -n "$b" ] || continue
    [ "$b" != "$ldef" ] || continue
    bcount=$((bcount + 1))
    reasons=""
    if ! merged_into_default "refs/heads/$b"; then reasons="$reasons; unmerged (commits not in $ldef)"; fi
    where=$(awk -F"$LTAB" -v want="refs/heads/$b" 'NR > 1 && $3 == want { printf "%s ", $1 }' "$LTMP/worktrees")
    [ -z "$where" ] || reasons="$reasons; checked out in a worktree: ${where% }"
    reasons="$reasons$(awk -F"$LTAB" -v k="br:$b" '$1 == k { printf "; %s", $2 }' "$LTMP/extra")"
    [ -n "$reasons" ] || reasons="; merged, no worktree (still present)"
    echo "  $b: ${reasons#; }"
  done <"$LTMP/branches"
  [ "$bcount" -gt 0 ] || echo "  (none)"
}

# --list: the read-only sweep listing. It fetches nothing, prunes nothing,
# removes nothing and takes no lock (`--no-optional-locks`), so the repository
# is byte-identical afterwards (run the cleanup first: its fetch brings origin
# up to date).
if [ "${1:-}" = "--list" ]; then
  [ "$#" -eq 1 ] || usage
  list_setup
  # A worktree folder holding another registered worktree is never removed
  # (TLS-25); say so here too, or the list reads "merged and clean, no blocker".
  build_registered "$LTMP/worktrees" "$LTMP/registered"
  ln=0
  while IFS="$LTAB" read -r p _ _ _; do
    ln=$((ln + 1))
    [ "$ln" -gt 1 ] || continue # the main checkout is never listed as linked
    if holds_registered "$p" "$LTMP/registered" strict; then
      extra_reason "wt:$p" "contains the registered worktree $HELD_PATH"
    fi
  done <"$LTMP/worktrees"
  echo "task-cleanup.sh --list: read-only, nothing is removed. Default branch: $ldef"
  list_report
  exit 0
fi

# --sweep: the removing sweep (the release plan's last step, local-sweep).
# Removes what is merged into the default branch, lists everything else with
# its reason, and goes on past a failing item. Exit 0: nothing left; 2: done,
# at least one item left; 1: usage / precondition error (nothing removed).
if [ "${1:-}" = "--sweep" ]; then
  [ "$#" -eq 1 ] || usage
  list_setup
  main=$lmain
  : >"$LTMP/removed"
  : >"$LTMP/folders-left" # "path<TAB>why": a folder the sweep could not delete
  # A re-read of the worktree list that fails mid-sweep stops everything at once
  # (exit 1, nothing more removed) but first prints what was already removed, so
  # the caller sees what is gone.
  sweep_abort() {
    echo "task-cleanup.sh --sweep: stopped, the worktree list cannot be read; nothing more is removed. Removed before stopping:"
    if [ -s "$LTMP/removed" ]; then sed 's/^/  /' "$LTMP/removed"; else echo "  (nothing)"; fi
    echo "ERROR: task-cleanup.sh: cannot read the worktree list; nothing more was removed" >&2
    exit 1
  }
  # Fetch with prune first so "merged" is judged against an up-to-date origin;
  # a failed fetch removes nothing (a stale origin could call unmerged work merged).
  git -C "$lmain" fetch -q --prune origin </dev/null \
    || { echo "ERROR: task-cleanup.sh: git fetch --prune origin failed; cannot verify what is merged; nothing was removed" >&2; exit 1; }
  cwd_top=$(git rev-parse --show-toplevel 2>/dev/null) || cwd_top=""
  # A missing or unresolvable root leaves sw_root empty, which matches no path below.
  sw_root=$(CDPATH= cd -P -- "$lmain/.claude/worktrees" 2>/dev/null && pwd -P) || sw_root="/nonexistent-root"

  # 1. linked worktrees: clean, unlocked, HEAD merged. Plain `git worktree
  # remove` (never --force) so git itself is a second guard.
  build_registered "$LTMP/worktrees" "$LTMP/registered"
  ln=0
  while IFS="$LTAB" read -r p h br lk; do
    ln=$((ln + 1))
    [ "$ln" -gt 1 ] || continue # the main checkout is never touched
    # Only a worktree whose RESOLVED folder is strictly inside the resolved
    # .claude/worktrees/ is swept: a sibling folder, or a path that reaches
    # outside through a link, is the owner's and is only listed.
    pr=$(CDPATH= cd -P -- "$p" 2>/dev/null && pwd -P) || pr=""
    case "$pr" in
      "$sw_root"/?*) ;;
      *)
        extra_reason "wt:$p" "outside .claude/worktrees/ or not resolvable, not touched by the sweep"
        continue
        ;;
    esac
    [ "$lk" != locked ] || continue
    [ "$h" != "-" ] || continue
    merged_into_default "$h" || continue
    if [ -n "$cwd_top" ] && [ "$cwd_top" = "$p" ]; then
      extra_reason "wt:$p" "the sweep is running inside it"
      continue
    fi
    # A worktree folder that holds another registered worktree (created under
    # its own git-ignored .claude/worktrees/) looks clean to `git status`, yet
    # removing it deletes the inner one's files too: it stays, with the reason.
    if holds_registered "$p" "$LTMP/registered" strict; then
      extra_reason "wt:$p" "contains the registered worktree $HELD_PATH; not removed, deal with the inner worktree first"
      continue
    fi
    # An unreadable status is not a clean one: the entry stays and the list says why.
    lst=$(git --no-optional-locks -C "$p" status --porcelain 2>&1 </dev/null) || continue
    [ -z "$lst" ] || continue
    rm_ok=1
    out=$(git -C "$lmain" worktree remove "$p" 2>&1 </dev/null) || rm_ok=0
    # git deregisters a worktree even when deleting its folder fails, so a
    # non-zero exit with the worktree gone is the leftover-folder case below;
    # one still registered is a real refusal.
    if [ "$rm_ok" = 0 ]; then
      # Fail closed: an unreadable list must not read as "deregistered".
      now=$(lg worktree list --porcelain </dev/null) \
        || sweep_abort
      if printf '%s\n' "$now" | grep -Fxq "worktree $p"; then
        extra_reason "wt:$p" "git worktree remove refused: $out"
        continue
      fi
    fi
    if [ -e "$p" ] || [ -L "$p" ]; then
      if ! remove_leftover "$p"; then
        printf '%s\t%s\n' "$p" "$(printf '%s' "$LEFTOVER_WHY" | sed 's/^ *//')" >>"$LTMP/folders-left"
        continue
      fi
    fi
    echo "worktree $p" >>"$LTMP/removed"
  done <"$LTMP/worktrees"

  # 2. orphans: entries directly under .claude/worktrees/ git does not list as
  # a worktree. A link entry is handed to remove_leftover too, which refuses it.
  # A plain file is not a worktree folder and is left alone.
  read_worktrees || sweep_abort
  build_registered "$LTMP/worktrees" "$LTMP/registered"
  wtroot="$lmain/.claude/worktrees"
  if [ -d "$wtroot" ]; then
    for e in "$wtroot"/* "$wtroot"/.[!.]* "$wtroot"/..?*; do
      [ -e "$e" ] || [ -L "$e" ] || continue
      awk -F"$LTAB" -v k="$e" '$1 == k { f = 1 } END { exit !f }' "$LTMP/folders-left" && continue
      # An entry that equals or CONTAINS a registered worktree is never an
      # orphan, in either path spelling (git's C:/x and the shell's /c/x), also
      # when the entry is a link into a folder holding one.
      ! holds_registered "$e" "$LTMP/registered" || continue
      if [ -L "$e" ]; then
        :
      elif [ -d "$e" ]; then
        :
      else
        continue
      fi
      if remove_leftover "$e"; then
        echo "orphan folder $e" >>"$LTMP/removed"
      else
        printf '%s\t%s\n' "$e" "$(printf '%s' "$LEFTOVER_WHY" | sed 's/^ *//')" >>"$LTMP/folders-left"
      fi
    done
  fi

  # 3. local branches merged into the default branch: `-d`, never `-D`; the
  # default branch and a branch checked out in any remaining worktree (the
  # main checkout included) are kept. Re-read the worktrees: step 1 freed some.
  read_worktrees || sweep_abort
  lg for-each-ref --format='%(refname)' refs/heads/ >"$LTMP/branches"
  while IFS= read -r ref; do
    b=${ref#refs/heads/}
    [ -n "$b" ] || continue
    [ "$b" != "$ldef" ] || continue
    merged_into_default "$ref" || continue
    if awk -F"$LTAB" -v want="$ref" '$3 == want { f = 1 } END { exit !f }' "$LTMP/worktrees"; then continue; fi
    if out=$(git -C "$lmain" branch -d "$b" 2>&1 </dev/null); then
      echo "branch $b" >>"$LTMP/removed"
    else
      extra_reason "br:$b" "git branch -d refused: $out"
    fi
  done <"$LTMP/branches"

  echo "task-cleanup.sh --sweep: default branch: $ldef"
  echo "Removed:"
  if [ -s "$LTMP/removed" ]; then sed 's/^/  /' "$LTMP/removed"; else echo "  (nothing)"; fi
  echo "Left (decide each, remove only what is finished or worthless, ask the owner about the rest):"
  list_report
  nfolders=$(wc -l <"$LTMP/folders-left" | tr -d ' ')
  if [ "$nfolders" -gt 0 ]; then
    echo "Folders under .claude/worktrees/ that could not be deleted:"
    while IFS="$LTAB" read -r fp fw; do echo "  $fp: $fw"; done <"$LTMP/folders-left"
  fi
  if [ $((lcount + bcount + nfolders)) -gt 0 ]; then stop_rule; exit 2; fi
  exit 0
fi

# --list and --sweep are modes of their own, valid only as the sole argument
# (handled above): anywhere else they would be taken for a branch or worktree path.
for a in "$@"; do
  case "$a" in --list | --sweep) usage ;; esac
done

# Positional: <task-branch> [<worktree-path>]; the optional `--agents <ids>`
# (comma-separated agent ids) may stand anywhere.
task=""
wt_arg=""
agents=""
npos=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --agents)
      [ "$#" -ge 2 ] || usage
      agents="$agents,$2"
      shift 2
      ;;
    *)
      npos=$((npos + 1))
      case "$npos" in
        1) task=$1 ;;
        2) wt_arg=$1 ;;
        *) usage ;;
      esac
      shift
      ;;
  esac
done
[ "$npos" -ge 1 ] && [ -n "$task" ] || usage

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
build_registered "$TMP/worktrees" "$TMP/registered"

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
  # A recorded dispatch's worktree: the harness names its directory
  # agent-<id>. Matched against the registered path, never built from the id,
  # so an id with no worktree selects nothing.
  if [ -n "$agents" ]; then
    case "${p##*/}" in
      agent-?*)
        aid=${p##*/agent-}
        case ",$agents," in
          *",$aid,"*) pick=1 ;;
        esac
        ;;
    esac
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
  # Another registered worktree inside this folder (e.g. under its git-ignored
  # .claude/worktrees/) is invisible to `git status` of this one, yet
  # `git worktree remove` would delete it with its uncommitted work.
  if holds_registered "$p" "$TMP/registered" strict; then
    stop "worktree $p contains the registered worktree $HELD_PATH; removing it would delete that one too" \
      "git -C $HELD_PATH status   # finish or remove the inner worktree first, then re-run"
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
  stop_rule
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
  rm_failed=0
  if ! out=$(g worktree remove $flag "$p" 2>&1); then
    # git deletes the admin dir even when the work tree deletion fails, so a
    # non-zero exit with the worktree already deregistered is the leftover-folder
    # case below; one still registered is a real refusal.
    if g worktree list --porcelain | grep -Fxq "worktree $p"; then
      echo "task-cleanup.sh: stopped — 'git worktree remove' refused $p (already removed before it:${done_wts:- none}):"
      echo "  $out"
      echo "  human: inspect it with 'git worktree list --porcelain'; a lock is the harness's own, leave it"
      stop_rule
      exit 2
    fi
    rm_failed=1
  fi
  if [ -e "$p" ] || [ -L "$p" ]; then
    # git has forgotten the worktree but its folder is still on disk (a process
    # re-creating files, junctions or paths git could not delete).
    if ! remove_leftover "$p"; then
      echo "task-cleanup.sh: stopped — $p is no longer a registered worktree but its folder is still on disk (already removed before it:${done_wts:- none}):"
      echo "$LEFTOVER_WHY"
      echo "  human: close whatever holds the folder open, delete $p yourself, then re-run"
      stop_rule
      exit 2
    fi
    echo "OK: deleted leftover folder $p (git had already deregistered the worktree${out:+: $out})"
  elif [ "$rm_failed" = 1 ]; then
    echo "NOTE: 'git worktree remove' exited non-zero for $p but the worktree and its folder are gone: $out"
  fi
  echo "OK: removed worktree $p"
  done_wts="$done_wts $p"
  [ "$del" = "-" ] || dels="$dels $del"
done <"$TMP/targets"

if ! out=$(g merge --ff-only "$upstream" 2>&1); then
  echo "task-cleanup.sh: stopped — local '$default' is not a fast-forward of origin/$default:"
  echo "  $out"
  echo "  human: git -C $main status; git -C $main log --oneline origin/$default..$default"
  stop_rule
  exit 2
fi
echo "OK: local '$default' is at origin/$default"

for b in $dels $task; do
  g rev-parse -q --verify "refs/heads/$b" >/dev/null 2>&1 || continue
  if ! out=$(g branch -d "$b" 2>&1); then
    echo "task-cleanup.sh: stopped — 'git branch -d $b' refused:"
    echo "  $out"
    echo "  human: git -C $main log --oneline $default..$b   # unmerged commits? delete with -D only if you mean to lose them"
    stop_rule
    exit 2
  fi
  echo "OK: deleted branch $b"
done
echo "OK: cleanup of '$task' complete"
