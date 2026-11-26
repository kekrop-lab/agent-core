#!/bin/sh
# Docs facts checked here (docs/mcp, docs/tooling):
#   MCP-PLAN-16 — local-sweep removes what is merged into the default branch and lists the rest with the reason
#   TLS-21 — a worktree folder git left on disk is deleted only inside .claude/worktrees/ and never through a link
#   TLS-23 — task-cleanup.sh --sweep removes what is merged, lists the rest with the reason, goes on past a failing item
#   TLS-24 — task-cleanup.sh --sweep fails closed on a failed fetch or an unreadable worktree list, and treats a registered worktree, a link and a plain file as protected
#   TLS-31 — task-cleanup.sh --sweep lists a failing item and goes on, prints removed and left, exits 2 with the STOP rule line when anything is left (full fixture, failing-item case)
#   TLS-30 — every exit-2 STOP of task-cleanup.sh ends with one rule line (expect_rc checks it on every exit-2 case)
# ---------------------------------------------------------------------------
# Oracle for the removing `--sweep` mode of tooling/task-cleanup.sh (Task
# #1126, Issue #1124). Every case runs the REAL script against a throwaway
# repository set (bare origin + main clone) under mktemp -d OUTSIDE this
# repository; no network, no real GitLab. Needs git + sh.
#
# Main fixture: under <main>/.claude/worktrees/ a clean merged worktree, a
# clean worktree with an unmerged commit, a dirty merged worktree, a locked
# merged worktree, an orphan folder holding node_modules with a link to a
# directory outside the repository, and an entry that is itself a link to a
# directory outside the repository; plus a merged and an unmerged local
# branch. Expected: the clean merged worktree, the orphan folder and the merged
# branch are gone; everything else stays and is listed with its reason; both
# link targets and their files survive; the main checkout's HEAD and status do
# not change; exit 2. Further cases: exit 0 when nothing is left, exit 1 and
# nothing removed when the fetch fails, usage errors, a leftover folder git
# kept on disk (git shim), and a failing item that does not stop the sweep.
#
# Links are real links: `ln -s` on Linux; where Git Bash's `ln -s` copies
# instead of linking, an NTFS junction (`mklink /J`). A case whose link cannot
# be made says so with a NOTE and is skipped, never faked.
#
# Lives at the repository root, outside every vendored layer.
#
# Usage: sh tests/task-cleanup-sweep.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
SCRIPT="$SCRIPT_DIR/../tooling/task-cleanup.sh"
[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
# A read-only fixture directory blocks rm -rf of the work dir itself.
trap 'chmod -R u+w "$WORK_DIR" 2>/dev/null || true; rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() { echo "FAIL: $1" >&2; FAILED=1; }

GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
export GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0

# mklink <target-dir> <link-path> — a real link, or return 1. `ln -s` where it
# links; where Git Bash's `ln -s` copies instead, an NTFS junction.
mklink() {
  ln -s "$1" "$2" 2>/dev/null || true
  if [ -L "$2" ]; then return 0; fi
  rm -rf "$2"
  if command -v cygpath >/dev/null 2>&1 && command -v cmd >/dev/null 2>&1; then
    MSYS_NO_PATHCONV=1 cmd /c mklink /J "$(cygpath -w "$2")" "$(cygpath -w "$1")" >/dev/null 2>&1 || true
  fi
  [ -L "$2" ]
}

# The shim: real git first, then (SHIM_MODE) simulate what a process still
# running in the folder does after `git worktree remove` — re-create
# <worktree>/node_modules/... — only for a worktree whose path contains
# $SHIM_ONLY (default: all). Modes: recreate | readonly (also leaves a
# read-only subdirectory holding a file, which cannot be deleted).
REAL_GIT=$(command -v git)
SHIM="$WORK_DIR/shim"
mkdir -p "$SHIM"
cat >"$SHIM/git" <<EOS
#!/bin/sh
case " \$* " in
  *" worktree list "*)
    # SHIM_LIST_FAIL_FROM=N: the Nth and every later \`worktree list\` fails, as a transient lock would.
    if [ -n "\${SHIM_LIST_FAIL_FROM:-}" ]; then
      n=\$(cat "\$SHIM_COUNT" 2>/dev/null || echo 0)
      n=\$((n + 1))
      echo "\$n" >"\$SHIM_COUNT"
      if [ "\$n" -ge "\$SHIM_LIST_FAIL_FROM" ]; then echo "fatal: simulated worktree list failure" >&2; exit 128; fi
    fi
    ;;
esac
"$REAL_GIT" "\$@"
rc=\$?
case " \$* " in
  *" worktree remove "*)
    for last in "\$@"; do :; done
    case "\$last" in
      *"\${SHIM_ONLY:-/}"*)
        mkdir -p "\$last/node_modules"
        echo x >"\$last/node_modules/x"
        case "\${SHIM_MODE:-recreate}" in
          readonly) mkdir -p "\$last/node_modules/ro" && echo y >"\$last/node_modules/ro/y" && chmod a-w "\$last/node_modules/ro" ;;
        esac
        ;;
    esac
    ;;
esac
exit \$rc
EOS
chmod +x "$SHIM/git"

# scenario <name> — $S, $MAIN (on master, with .claude/worktrees/) and $ORIGIN.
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
  WTR="$MAIN/.claude/worktrees"
}

# run [shim-mode] <args...> — the real script; with a mode the git shim is in front.
run() {
  if [ "$1" = shim ]; then
    shift
    OUT=$(cd "$MAIN" && PATH="$SHIM:$PATH" sh "$SCRIPT" "$@" 2>&1) && RC=0 || RC=$?
  else
    OUT=$(cd "$MAIN" && sh "$SCRIPT" "$@" 2>&1) && RC=0 || RC=$?
  fi
  REMOVED=$(printf '%s\n' "$OUT" | sed -n '/^Removed:/,/^Left (/p')
  LEFT=$(printf '%s\n' "$OUT" | sed -n '/^Left (/,$p')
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
removed_has() { case "$REMOVED" in *"$1"*) ;; *) fail "$2: the removed list lacks '$1': $OUT" ;; esac; }
removed_lacks() { case "$REMOVED" in *"$1"*) fail "$2: the removed list wrongly has '$1': $OUT" ;; esac; }
# left_reason <entry-needle> <reason> <case> — the line naming the entry carries the reason.
left_reason() {
  line=$(printf '%s\n' "$LEFT" | grep -F -- "$1" | head -n 1) || line=""
  [ -n "$line" ] || { fail "$3: the left list has no line naming '$1': $OUT"; return; }
  case "$line" in *"$2"*) ;; *) fail "$3: the line for '$1' lacks the reason '$2': $line" ;; esac
}
exists() { [ -e "$1" ] || [ -L "$1" ] || fail "$2: '$1' should still exist"; }
gone() { { [ ! -e "$1" ] && [ ! -L "$1" ]; } || fail "$2: '$1' should be gone"; }
has_branch() { git -C "$MAIN" rev-parse -q --verify "refs/heads/$1" >/dev/null 2>&1; }
main_state() { { git -C "$MAIN" rev-parse HEAD; git -C "$MAIN" status --porcelain; git -C "$MAIN" symbolic-ref HEAD; }; }

# ===== 1. the full fixture ===================================================
scenario full
OUTSIDE1="$S/outside-store1"
OUTSIDE2="$S/outside-store2"
mkdir -p "$OUTSIDE1" "$OUTSIDE2"
echo precious1 >"$OUTSIDE1/data.txt"
echo precious2 >"$OUTSIDE2/data.txt"
git -C "$MAIN" branch merged-clean
git -C "$MAIN" branch merged-dirty
git -C "$MAIN" branch merged-locked
git -C "$MAIN" branch merged-bare
git -C "$MAIN" worktree add -q "$WTR/w-merged" merged-clean 2>/dev/null
git -C "$MAIN" worktree add -q "$WTR/w-dirty" merged-dirty 2>/dev/null
git -C "$MAIN" worktree add -q "$WTR/w-locked" merged-locked 2>/dev/null
git -C "$MAIN" worktree lock "$WTR/w-locked"
echo changed >"$WTR/w-dirty/f.txt"
git -C "$MAIN" worktree add -q -b unmerged-wt "$WTR/w-unmerged" 2>/dev/null
echo more >"$WTR/w-unmerged/u.txt"
git -C "$WTR/w-unmerged" add u.txt
git -C "$WTR/w-unmerged" commit -q -m unmerged
git -C "$MAIN" branch unmerged-bare unmerged-wt
# An orphan folder (git does not list it) holding node_modules with a link out of the repository.
mkdir -p "$WTR/orph/node_modules/pkg"
echo x >"$WTR/orph/node_modules/pkg/index.js"
LINKS=1
mklink "$OUTSIDE1" "$WTR/orph/node_modules/lnk" || LINKS=0
# An entry directly under .claude/worktrees/ that is itself a link out of the repository.
mklink "$OUTSIDE2" "$WTR/linkentry" || LINKS=0
[ "$LINKS" = 1 ] || echo "NOTE: link cases skipped (this environment can create neither a symlink nor a junction)"
[ "$LINKS" = 1 ] || { rm -rf "$WTR/orph/node_modules/lnk" "$WTR/linkentry"; }

main_state >"$WORK_DIR/main-before"
run --sweep
expect_rc 2 "full"
removed_has "/main/.claude/worktrees/w-merged" "full"
removed_has "/w-merged" "full"
removed_has "/orph" "full"
removed_has "branch merged-clean" "full"
removed_has "branch merged-bare" "full"
removed_lacks "w-dirty" "full"
removed_lacks "w-locked" "full"
removed_lacks "w-unmerged" "full"
removed_lacks "unmerged-bare" "full"
gone "$WTR/w-merged" "full"
gone "$WTR/orph" "full"
! has_branch merged-clean || fail "full: merged-clean should be deleted"
! has_branch merged-bare || fail "full: merged-bare should be deleted"
exists "$WTR/w-unmerged" "full"
exists "$WTR/w-dirty" "full"
exists "$WTR/w-locked" "full"
has_branch unmerged-bare || fail "full: the unmerged branch must stay"
has_branch unmerged-wt || fail "full: the unmerged worktree branch must stay"
has_branch merged-dirty || fail "full: a merged branch checked out in a remaining worktree must stay"
has_branch merged-locked || fail "full: a merged branch checked out in a remaining worktree must stay"
has_branch master || fail "full: the default branch must stay"
[ "$(cat "$WTR/w-dirty/f.txt")" = changed ] || fail "full: the dirty worktree's change was lost"
left_reason "/w-unmerged [unmerged-wt]:" "unmerged HEAD (commits not in master)" "full"
left_reason "/w-dirty [merged-dirty]:" "uncommitted changes" "full"
left_reason "/w-locked [merged-locked]:" "locked" "full"
left_reason "  unmerged-bare:" "unmerged (commits not in master)" "full"
left_reason "  merged-dirty:" "checked out in a worktree" "full"
if [ "$LINKS" = 1 ]; then
  exists "$WTR/linkentry" "full link entry"
  left_reason "linkentry" "link" "full link entry"
  [ -f "$OUTSIDE1/data.txt" ] || fail "full: the orphan's node_modules link target lost its file"
  [ -f "$OUTSIDE2/data.txt" ] || fail "full: the link entry's target lost its file"
  [ "$(cat "$OUTSIDE2/data.txt")" = precious2 ] || fail "full: the link entry's target file changed"
fi
main_state >"$WORK_DIR/main-after"
cmp -s "$WORK_DIR/main-before" "$WORK_DIR/main-after" || fail "full: the main checkout's HEAD or status changed: $(diff "$WORK_DIR/main-before" "$WORK_DIR/main-after" | head -n 5)"
case "$OUT" in *"git branch -D"*) fail "full: -D must never be used: $OUT" ;; esac

# A second sweep over what is left removes nothing more and still exits 2.
run --sweep
expect_rc 2 "full-rerun"
case "$REMOVED" in *"(nothing)"*) ;; *) fail "full-rerun: the second sweep removed something: $OUT" ;; esac
exists "$WTR/w-unmerged" "full-rerun"

# ===== 2. nothing left: exit 0 ===============================================
scenario clean
git -C "$MAIN" branch merged-only
git -C "$MAIN" branch merged-wt
git -C "$MAIN" worktree add -q "$WTR/w-1" merged-wt 2>/dev/null
mkdir -p "$WTR/orph2/deep"
run --sweep
expect_rc 0 "clean"
removed_has "/main/.claude/worktrees/w-1" "clean"
removed_has "/main/.claude/worktrees/orph2" "clean"
removed_has "branch merged-only" "clean"
removed_has "branch merged-wt" "clean"
gone "$WTR/w-1" "clean"
gone "$WTR/orph2" "clean"
! has_branch merged-only || fail "clean: merged-only should be deleted"
! has_branch merged-wt || fail "clean: merged-wt should be deleted (its worktree is gone)"
case "$LEFT" in *"(none)"*"(none)"*) ;; *) fail "clean: nothing should be listed as left: $OUT" ;; esac

# ===== 3. a failed fetch removes nothing: exit 1 =============================
scenario nofetch
git -C "$MAIN" branch merged-wt
git -C "$MAIN" worktree add -q "$WTR/w-1" merged-wt 2>/dev/null
mv "$ORIGIN" "$S/origin-gone.git"
run --sweep
expect_rc 1 "nofetch"
case "$OUT" in *"nothing was removed"*) ;; *) fail "nofetch: no precondition message: $OUT" ;; esac
exists "$WTR/w-1" "nofetch"
has_branch merged-wt || fail "nofetch: the branch was deleted although the fetch failed"

# ===== 4. usage: --sweep is valid only as the sole argument ==================
scenario usage
if (cd "$MAIN" && sh "$SCRIPT" --sweep extra >/dev/null 2>&1); then fail "usage: --sweep extra should fail"; fi
if (cd "$MAIN" && sh "$SCRIPT" some-branch --sweep >/dev/null 2>&1); then fail "usage: <branch> --sweep should fail"; fi
if (cd "$MAIN" && sh "$SCRIPT" --sweep --list >/dev/null 2>&1); then fail "usage: --sweep --list should fail"; fi
USAGE=$(cd "$MAIN" && sh "$SCRIPT" 2>&1) || true
case "$USAGE" in *"--sweep"*) ;; *) fail "usage text does not name --sweep: $USAGE" ;; esac

# ===== 5. a folder git kept on disk after the removal (TLS-21 through the sweep)
scenario leftover
git -C "$MAIN" branch merged-wt
git -C "$MAIN" worktree add -q "$WTR/w-1" merged-wt 2>/dev/null
OUTSIDE3="$S/outside-store3"
mkdir -p "$OUTSIDE3"
echo precious3 >"$OUTSIDE3/data.txt"
export SHIM_MODE=recreate
run shim --sweep
expect_rc 0 "leftover"
removed_has "/main/.claude/worktrees/w-1" "leftover"
gone "$WTR/w-1" "leftover"
unset SHIM_MODE
[ -f "$OUTSIDE3/data.txt" ] || fail "leftover: an outside directory lost its file"

# ===== 6. a failing item does not stop the sweep =============================
# Needs a directory that cannot be deleted: probed first, never assumed.
probe="$WORK_DIR/probe"
mkdir -p "$probe/d/ro"
echo y >"$probe/d/ro/y"
chmod a-w "$probe/d/ro"
rm -rf "$probe/d" 2>/dev/null || true
if [ -e "$probe/d" ]; then
  chmod -R u+w "$probe" 2>/dev/null || true
  scenario failing
  git -C "$MAIN" branch merged-a
  git -C "$MAIN" branch merged-b
  git -C "$MAIN" branch merged-c
  git -C "$MAIN" worktree add -q "$WTR/w-a" merged-a 2>/dev/null
  git -C "$MAIN" worktree add -q "$WTR/w-b" merged-b 2>/dev/null
  export SHIM_MODE=readonly SHIM_ONLY=/w-a
  run shim --sweep
  unset SHIM_MODE SHIM_ONLY
  expect_rc 2 "failing"
  removed_has "/main/.claude/worktrees/w-b" "failing"
  removed_has "branch merged-c" "failing"
  removed_has "branch merged-b" "failing"
  removed_lacks "w-a" "failing"
  gone "$WTR/w-b" "failing"
  case "$OUT" in *"could not be deleted"*"/w-a"*) ;; *) fail "failing: the undeletable folder is not listed with its reason: $OUT" ;; esac
  case "$OUT" in *"remains"*) ;; *) fail "failing: no reason for the undeletable folder: $OUT" ;; esac
  chmod -R u+w "$WTR/w-a" 2>/dev/null || true
else
  echo "NOTE: failing-item case skipped (this environment can delete a read-only directory)"
fi

# ===== 7. an entry holding a registered worktree is never an orphan (TLS-24) ==
scenario nested
git -C "$MAIN" branch merged-nest
git -C "$MAIN" worktree add -q "$WTR/grp/nest" merged-nest 2>/dev/null
echo precious >"$WTR/grp/nest/new.txt"
run --sweep
expect_rc 2 "nested"
removed_lacks "/grp" "nested"
exists "$WTR/grp/nest/new.txt" "nested"
[ "$(cat "$WTR/grp/nest/new.txt")" = precious ] || fail "nested: the untracked file changed"
has_branch merged-nest || fail "nested: the branch of a remaining worktree was deleted"
left_reason "/grp/nest [merged-nest]:" "untracked files" "nested"

# ===== 8. a worktree outside .claude/worktrees/ is never removed (TLS-24) =====
scenario outside
git -C "$MAIN" branch merged-out
git -C "$MAIN" worktree add -q "$S/outwt" merged-out 2>/dev/null
HOLDER="$S/holder"
mkdir -p "$HOLDER"
git -C "$MAIN" branch merged-via
git -C "$MAIN" worktree add -q "$HOLDER/viawt" merged-via 2>/dev/null
LINKS=1
mklink "$HOLDER" "$WTR/holderlink" || LINKS=0
run --sweep
expect_rc 2 "outside"
removed_lacks "outwt" "outside"
exists "$S/outwt" "outside"
has_branch merged-out || fail "outside: the branch checked out in an outside worktree was deleted"
left_reason "/outwt [merged-out]:" "outside .claude/worktrees/" "outside"
if [ "$LINKS" = 1 ]; then
  # The same worktree reached through a link entry under .claude/worktrees/.
  exists "$HOLDER/viawt" "outside via link"
  exists "$WTR/holderlink" "outside via link"
  has_branch merged-via || fail "outside via link: the branch was deleted"
  removed_lacks "viawt" "outside via link"
  removed_lacks "holderlink" "outside via link"
else
  echo "NOTE: link-through case skipped (no link could be created)"
fi

# ===== 9. an unreadable worktree list removes nothing more: exit 1 (TLS-24) ===
scenario listfail
git -C "$MAIN" branch merged-wt
git -C "$MAIN" worktree add -q "$WTR/w-1" merged-wt 2>/dev/null
mkdir -p "$WTR/orph/deep"
echo x >"$WTR/orph/deep/f"
# The 1st read (setup) works, every later one fails: the orphan scan must not run on an empty view.
export SHIM_LIST_FAIL_FROM=2 SHIM_COUNT="$WORK_DIR/list-count"
rm -f "$SHIM_COUNT"
run shim --sweep
unset SHIM_LIST_FAIL_FROM SHIM_COUNT
expect_rc 1 "listfail"
exists "$WTR/orph/deep/f" "listfail"
# The worktree step already removed w-1 before the re-read failed: it is printed, not lost.
gone "$WTR/w-1" "listfail"
case "$OUT" in *"Removed before stopping"*"/main/.claude/worktrees/w-1"*) ;; *) fail "listfail: the already removed worktree is not printed: $OUT" ;; esac
has_branch merged-wt || fail "listfail: a branch was deleted on an unreadable worktree list"

[ "$FAILED" = 0 ] || exit 1
echo "OK: task-cleanup.sh --sweep removes the merged worktrees, orphan folders and branches, keeps and lists the rest with reasons, never follows a link, and goes on past a failing item"
