#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-PLAN-16 — the local-sweep listing names every remaining worktree and local branch with its reason and removes nothing
# ---------------------------------------------------------------------------
# Oracle for the read-only `--list` mode of tooling/task-cleanup.sh (Task
# #850): a scratch repository (bare origin + main clone + linked worktrees)
# under mktemp -d with one clean merged worktree, one worktree with an
# untracked file, one worktree with a tracked change, one locked worktree, an
# unmerged branch and a merged branch without a worktree. The listing must
# name each with its reason, and the whole scratch tree (.git included), the
# branch list and the worktree list must be byte-identical before and after.
#
# Lives at the repository root, outside every vendored layer. Needs only git + sh.
#
# Usage: sh tests/task-cleanup-list.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
SCRIPT="$SCRIPT_DIR/../tooling/task-cleanup.sh"
[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() { echo "FAIL: $1" >&2; FAILED=1; }

GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
export GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0

S="$WORK_DIR/s"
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

# Branches merged into master (at the base commit) with worktrees: clean, untracked, dirty, locked.
git -C "$MAIN" branch merged-clean
git -C "$MAIN" branch merged-untracked
git -C "$MAIN" branch merged-dirty
git -C "$MAIN" branch merged-locked
git -C "$MAIN" branch merged-noworktree
git -C "$MAIN" worktree add -q "$S/wt-clean" merged-clean 2>/dev/null
git -C "$MAIN" worktree add -q "$S/wt-untracked" merged-untracked 2>/dev/null
git -C "$MAIN" worktree add -q "$S/wt-dirty" merged-dirty 2>/dev/null
git -C "$MAIN" worktree add -q "$S/wt-locked" merged-locked 2>/dev/null
git -C "$MAIN" worktree lock "$S/wt-locked"
echo junk >"$S/wt-untracked/scratch.txt"
echo changed >"$S/wt-dirty/f.txt"
# An unmerged branch with its own worktree, and one without.
git -C "$MAIN" worktree add -q -b unmerged-wt "$S/wt-unmerged" 2>/dev/null
echo more >"$S/wt-unmerged/u.txt"
git -C "$S/wt-unmerged" add u.txt
git -C "$S/wt-unmerged" commit -q -m unmerged
git -C "$MAIN" branch unmerged-bare unmerged-wt
# A worktree whose path contains a space (with an untracked file) and a detached-HEAD worktree (with a change).
git -C "$MAIN" worktree add -q "$S/wt with space" -b merged-space 2>/dev/null
echo junk >"$S/wt with space/scratch.txt"
git -C "$MAIN" worktree add -q --detach "$S/wt-detached" master 2>/dev/null
echo changed >"$S/wt-detached/f.txt"

# snapshot — every file under the scratch tree (.git included) by checksum, plus refs and worktrees.
snapshot() {
  (cd "$S" && find . -type f | LC_ALL=C sort | while read -r f; do cksum "$f"; done)
  git -C "$MAIN" for-each-ref
  git -C "$MAIN" worktree list --porcelain
}
snapshot >"$WORK_DIR/before"

OUT=$(cd "$MAIN" && sh "$SCRIPT" --list 2>&1) && RC=0 || RC=$?
[ "$RC" = 0 ] || fail "list: expected exit 0, got $RC: $OUT"
snapshot >"$WORK_DIR/after"
cmp -s "$WORK_DIR/before" "$WORK_DIR/after" || fail "list changed the repository: $(diff "$WORK_DIR/before" "$WORK_DIR/after" | head -n 10)"

# Assertions look at the REASON field only (the text after "]: " of a worktree line, after the first ": "
# of a branch line), never at the entry's name: a branch called "merged-locked" must not satisfy "locked".
# A reason is one `;`-separated item, matched whole at its start.
reasons_of() { # <kind: wt|br> <needle> — prints the reason field of the one line naming the entry
  if [ "$1" = wt ]; then
    printf '%s\n' "$OUT" | grep -F -- "$2" | head -n 1 | sed 's/^.*\]: //'
  else
    printf '%s\n' "$OUT" | grep -F -- "$2" | head -n 1 | sed 's/^  [^:]*: //'
  fi
}
has_reason() { # <kind> <needle> <reason>
  printf '%s\n' "$OUT" | grep -F -q -- "$2" || { fail "list: no line names $2: $OUT"; return; }
  r=$(reasons_of "$1" "$2")
  case "$r" in "$3"*|*"; $3"*) ;; *) fail "list: reasons for $2 lack '$3': $r" ;; esac
}
no_reason() { # <kind> <needle> <reason>
  r=$(reasons_of "$1" "$2")
  case "$r" in "$3"*|*"; $3"*) fail "list: reasons for $2 wrongly carry '$3': $r" ;; esac
}

has_reason wt "/wt-untracked [merged-untracked]:" "untracked files"
has_reason wt "/wt-dirty [merged-dirty]:" "uncommitted changes"
has_reason wt "/wt-locked [merged-locked]:" "locked"
has_reason wt "/wt-unmerged [unmerged-wt]:" "unmerged HEAD (commits not in master)"
has_reason wt "/wt-clean [merged-clean]:" "merged and clean"
has_reason wt "/wt with space [merged-space]:" "untracked files"
has_reason wt "/wt-detached [detached]:" "uncommitted changes"
has_reason br "  unmerged-bare:" "unmerged (commits not in master)"
has_reason br "  unmerged-wt:" "unmerged (commits not in master)"
has_reason br "  merged-noworktree:" "merged, no worktree"
has_reason br "  merged-untracked:" "checked out in a worktree"
# Negative checks: a merged, clean entry carries none of the blocking reasons.
for rs in "untracked files" "uncommitted changes" "locked" "unmerged HEAD"; do
  no_reason wt "/wt-clean [merged-clean]:" "$rs"
done
no_reason wt "/wt-locked [merged-locked]:" "unmerged HEAD"
no_reason br "  merged-noworktree:" "unmerged"
# A detached HEAD is printed readably, never as "[-]".
printf '%s\n' "$OUT" | grep -F -q '[-]' && fail "list: a detached worktree printed as [-]: $OUT"
# The default branch is not listed as a leftover branch.
printf '%s\n' "$OUT" | grep -q '^  master:' && fail "list: the default branch was listed: $OUT"

# --list is valid only as the sole argument: any other position is a usage error.
if (cd "$MAIN" && sh "$SCRIPT" --list extra >/dev/null 2>&1); then fail "list-extra-arg: expected non-zero"; fi
if (cd "$MAIN" && sh "$SCRIPT" some-branch --list >/dev/null 2>&1); then fail "list-second-position: expected non-zero"; fi
if (cd "$MAIN" && sh "$SCRIPT" some-branch "$S/wt-clean" --list >/dev/null 2>&1); then fail "list-third-position: expected non-zero"; fi
USAGE=$(cd "$MAIN" && sh "$SCRIPT" 2>&1) || true
case "$USAGE" in *"--list"*"<task-branch>"*|*"<task-branch>"*"--list"*) ;; *) fail "usage does not name both modes: $USAGE" ;; esac

[ "$FAILED" = 0 ] || exit 1
echo "OK: task-cleanup.sh --list names every leftover worktree and branch with its reason and removes nothing"
