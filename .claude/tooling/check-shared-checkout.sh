#!/bin/sh
# VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# check-shared-checkout.sh — Task #489: the round loop's shared-checkout
# check, mechanized.
#
# WHY. core/workflow.md §11's critical section re-checks the shared main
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
# Classified agent-facing, Task #489 — run by the Architect at the round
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

dirty=$(git -C "$checkout_path" status --porcelain)
if [ -n "$dirty" ]; then
  echo "ERROR: check-shared-checkout.sh: '$checkout_path' has uncommitted changes:" >&2
  echo "$dirty" >&2
  exit 1
fi

echo "OK: '$checkout_path' is on default branch '$default_branch' and clean"
