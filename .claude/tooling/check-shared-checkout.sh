#!/bin/sh
# VENDORED from agent-core@v2.49.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# check-shared-checkout.sh — Task #489: the round loop's shared-checkout
# check, mechanized. Extended by Task #617 (half 2 of Issue #615): the
# cleanliness leg no longer flags a REGISTERED linked worktree of this same
# repository as dirt.
#
# WHY (#489). core/workflow.md §11's critical section re-checks the shared main
# checkout on every entry so a Task's own resumed round is never mistaken
# for a properly isolated one — the harness's resume call (addressee,
# message, label; nothing else) carries no `isolation` argument at all, so a
# resumed round always runs in whatever checkout the harness leaves it in
# (§11 "Mechanic" point 2). Before this script the check was `git status
# --porcelain` alone — cleanliness only. That check MISSED the very incident
# that named it: a resumed sub-session whose worktree the harness had
# already released fell back silently to the shared checkout, created a
# branch there, and left the tree perfectly clean — `git status --porcelain`
# reports nothing wrong on a checkout that has quietly moved off its default
# branch (measured, 2026-09-04, agent-core #481/#487/#488; see Task #489).
# This script tests BOTH facts that make a shared checkout safe to leave
# unattended between rounds: it is on the repository's own default branch,
# AND its working tree is clean. Either failing is reported, never silently
# tolerated.
#
# WHY (#617) — a registered linked worktree is not dirt. A worktree the
# harness itself created UNDER this checkout (e.g. `.claude/worktrees/`) is
# untracked from this checkout's own point of view, and would otherwise fail
# this check on every ordinary dispatched run, regardless of whether the
# role actually left anything behind. Sibling Task #616 fixes this at the
# source, by seeding `.gitignore`/`.git/info/exclude` so the entry never
# appears at all; THIS script is the belt to that suspenders — it must stay
# correct even when a consumer's `.gitignore` is wrong or a harness never
# seeded the exclude file, which is exactly the case an ignored-vs-unignored
# worktree exercises below.
#
# The binding constraint is HOW that filtering is done: never a blanket
# ignore of a hardcoded path prefix (e.g. `.claude/worktrees/`) — that would
# quietly wave through anything a role left behind under a path that merely
# starts the same way, exactly the case this check exists to catch. Instead,
# resolve `git status --porcelain`'s `??` entries against
# `git worktree list --porcelain`'s own registered paths, live, every run:
#   1. `git worktree list --porcelain` reports each worktree's path already
#      absolute. `git status --porcelain`'s paths are relative to the
#      checkout `-C` was pointed at; resolving `git rev-parse
#      --show-toplevel` for that same checkout once gives the matching
#      absolute base to join them on.
#   2. The cleanliness pass uses `git status --porcelain --untracked-files=all`
#      (`-uall`), NOT the default mode. Plain `git status --porcelain`
#      collapses an ENTIRE untracked directory to one line the moment
#      nothing tracked sits under it anywhere — including a directory that
#      holds a registered worktree ALONGSIDE unrelated untracked dirt
#      (`.claude/worktrees/` containing both a registered worktree and a
#      never-registered sibling would collapse to one `?? .claude/worktrees/`
#      line either way), so matching that entry as an "ancestor" of a
#      worktree would silently swallow the sibling too — reconstructing the
#      exact `.claude/worktrees/` prefix-ignore this Task forbids, through
#      collapsing instead of a hardcoded string (measured empirically, MR
#      !662 review round 1). `-uall` only ever collapses at a genuine nested
#      `.git` boundary — the worktree itself — and expands every other
#      untracked path fully, individually; a registered worktree then always
#      appears as its own exact-match `?? <worktree-path>/` line, and a
#      sibling never does. This makes the match a plain EXACT comparison on
#      the two absolute forms from step 1 — no ancestor/prefix logic at all,
#      and therefore nothing left that could re-open the prefix-ignore hole.
#   3. Every other `??` entry, and every non-`??` line (modified/staged/
#      etc.), is real dirt exactly as before — this filtering only ever
#      narrows the `??` class, nothing else.
#
# Usage: sh tooling/check-shared-checkout.sh <default-branch> [<checkout-path>]
#   <default-branch>  required — the repository's own default branch name
#                      (this project's own project_params.md §1; never
#                      guessed or inferred from a remote HEAD ref, which may
#                      not even be set on every checkout).
#   <checkout-path>    optional — defaults to the current directory. Point
#                      this at the MAIN checkout explicitly when running from
#                      inside a linked worktree (`dirname "$(git rev-parse
#                      --git-common-dir)"` resolves it — core/workflow.md
#                      §11's own "Provisioning a genuine shared resource"
#                      recipe already documents the same resolution for the
#                      identical reason).
#
# Exit 0 and one "OK: ..." line when both checks pass. Exit 1 and one
# "ERROR: ..." line naming the first failing check otherwise — branch is
# checked before cleanliness, since a foreign branch is the harder-to-notice
# failure this script exists to add (cleanliness alone already existed).
# Read-only: never mutates the checkout it inspects.
#
# Classified agent-facing, Task #489/#617 — run by the Architect at the round
# loop's own critical section (core/workflow.md §11), never by CI (no
# consumer's pipeline runs against its own maintainer checkout) and never a
# one-shot human step.
# ---------------------------------------------------------------------------
set -eu

usage() {
  echo "Usage: $0 <default-branch> [<checkout-path>]" >&2
  exit 1
}

[ "$#" -ge 1 ] && [ "$#" -le 2 ] || usage

default_branch=$1
checkout_path=${2:-.}

[ -n "$default_branch" ] || usage

if ! git -C "$checkout_path" rev-parse --git-dir >/dev/null 2>&1; then
  echo "ERROR: check-shared-checkout.sh: '$checkout_path' is not a git checkout" >&2
  exit 1
fi

current_branch=$(git -C "$checkout_path" rev-parse --abbrev-ref HEAD)

if [ "$current_branch" = "HEAD" ]; then
  echo "ERROR: check-shared-checkout.sh: '$checkout_path' is in a detached HEAD state, expected the default branch '$default_branch'" >&2
  exit 1
fi

if [ "$current_branch" != "$default_branch" ]; then
  echo "ERROR: check-shared-checkout.sh: '$checkout_path' is on branch '$current_branch', expected the default branch '$default_branch'" >&2
  exit 1
fi

# Absolute, canonical base for this checkout, from git itself — joins
# git-status's checkout-relative "??" paths and git-worktree-list's already
# absolute paths onto the same footing (see the header comment's step 1).
checkout_abs=$(git -C "$checkout_path" rev-parse --show-toplevel)

# Every OTHER worktree git itself knows about for this repository, one
# absolute path per line, the main checkout's own entry excluded (it is
# never a candidate "??" entry in its own status output).
worktrees=$(
  git -C "$checkout_path" worktree list --porcelain \
    | sed -n 's/^worktree //p' \
    | while IFS= read -r wt || [ -n "$wt" ]; do
        [ "$wt" = "$checkout_abs" ] && continue
        printf '%s\n' "$wt"
      done
)

# is_registered_worktree <absolute-entry-path> — true when that path names a
# registered worktree EXACTLY. No ancestor/prefix logic (see header comment
# step 2 for why that would re-open the very hole this Task forbids) — safe
# to be a plain exact match only because the cleanliness pass below reads
# status with `--untracked-files=all`, which never collapses a "??" entry
# above the worktree's own nested-`.git` boundary.
is_registered_worktree() {
  entry_abs=$1
  printf '%s\n' "$worktrees" | while IFS= read -r wt || [ -n "$wt" ]; do
    [ -n "$wt" ] || continue
    [ "$wt" = "$entry_abs" ] && { echo matched; break; }
  done | grep -q matched
}

dirty=$(
  git -C "$checkout_path" status --porcelain --untracked-files=all | while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] || continue
    status_code=$(printf '%s' "$line" | cut -c1-2)
    if [ "$status_code" = "??" ]; then
      entry_path=$(printf '%s' "$line" | cut -c4-)
      # A worktree's own boundary entry keeps its trailing slash under
      # -uall (e.g. ".claude/worktrees/agent-1/"); strip it before joining,
      # since git-worktree-list's own paths never carry one.
      entry_path=${entry_path%/}
      entry_abs="$checkout_abs/$entry_path"
      if is_registered_worktree "$entry_abs"; then
        continue
      fi
    fi
    printf '%s\n' "$line"
  done
)

if [ -n "$dirty" ]; then
  echo "ERROR: check-shared-checkout.sh: '$checkout_path' has uncommitted changes:" >&2
  echo "$dirty" >&2
  exit 1
fi

echo "OK: '$checkout_path' is on default branch '$default_branch' and clean"
