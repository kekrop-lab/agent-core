#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/check-shared-checkout.sh (#489) — the round loop's
# shared-checkout check, extended to catch a checkout left on a foreign
# branch, not only a dirty one. Every case runs the REAL script, never a
# re-implementation, against throwaway scratch git repositories built fresh
# for this run — no network, no real GitLab.
#
# THE CASE THAT MATTERS MOST HERE (clean-foreign-branch): reproduces the
# exact defect state measured on the 2026-09-04 run of agent-core
# #481/#487/#488 — a shared checkout switched to another branch with a
# perfectly clean working tree. Before #489 the check was `git status
# --porcelain` alone, which reads this state as fine; this case exists to
# fail against the OLD script's own shape (branch-blind) and prove the NEW
# one actually catches it, per the Task's own "measure it, do not just read
# the docs" instruction — never merely asserted to look correct.
#
# Usage: sh tests/check-shared-checkout.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/check-shared-checkout.sh"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-shared-checkout-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# new_repo <name> — a throwaway git repository on branch "main" with one
# commit, so every case starts from an identical, known-clean state.
new_repo() {
  repo="$WORK_DIR/$1"
  mkdir -p "$repo"
  git init -q -b main "$repo"
  git -C "$repo" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
  printf '%s' "$repo"
}

# ---------------------------------------------------------------------------
# Case: usage — missing/too-many arguments refused before touching git.
# ---------------------------------------------------------------------------
if sh "$SCRIPT" >/dev/null 2>/dev/null; then
  fail "usage/no-args: expected non-zero exit"
fi
if sh "$SCRIPT" main extra third >/dev/null 2>/dev/null; then
  fail "usage/too-many-args: expected non-zero exit"
fi
if sh "$SCRIPT" "" >/dev/null 2>/dev/null; then
  fail "usage/empty-default-branch: expected non-zero exit"
fi

# ---------------------------------------------------------------------------
# Case: not a git checkout at all.
# ---------------------------------------------------------------------------
not_a_repo="$WORK_DIR/not-a-repo"
mkdir -p "$not_a_repo"
if out=$(sh "$SCRIPT" main "$not_a_repo" 2>&1); then
  fail "not-a-checkout: expected non-zero exit, got: $out"
fi

# ---------------------------------------------------------------------------
# Case: on the default branch, clean tree — the happy path.
# ---------------------------------------------------------------------------
r1=$(new_repo repo-clean-default)
if ! out=$(sh "$SCRIPT" main "$r1" 2>&1); then
  fail "clean-default-branch: expected success, got failure: $out"
fi
case "$out" in
  OK:*) ;;
  *) fail "clean-default-branch: expected an 'OK:' line, got: $out" ;;
esac

# ---------------------------------------------------------------------------
# Case: THE REGRESSION CASE — foreign branch, tree perfectly clean. This is
# the exact reproduced state the un-extended script (dirt-only) reads as
# fine and must now be caught.
# ---------------------------------------------------------------------------
r2=$(new_repo repo-clean-foreign-branch)
git -C "$r2" checkout -q -b review-481-r3
if out=$(sh "$SCRIPT" main "$r2" 2>&1); then
  fail "clean-foreign-branch: expected non-zero exit (checkout is off the default branch with nothing dirty to flag), got success: $out"
fi
case "$out" in
  *ERROR*review-481-r3*) ;;
  *) fail "clean-foreign-branch: expected the error to name the offending branch, got: $out" ;;
esac

# ---------------------------------------------------------------------------
# Case: on the default branch, but dirty — the pre-existing check must still
# fire (untouched by this Task's own extension).
# ---------------------------------------------------------------------------
r3=$(new_repo repo-dirty-default)
echo "uncommitted" > "$r3/scratch.txt"
if out=$(sh "$SCRIPT" main "$r3" 2>&1); then
  fail "dirty-default-branch: expected non-zero exit, got success: $out"
fi

# ---------------------------------------------------------------------------
# Case: foreign branch AND dirty — branch is reported (checked first, per
# the script's own documented order), not cleanliness.
# ---------------------------------------------------------------------------
r4=$(new_repo repo-dirty-foreign-branch)
git -C "$r4" checkout -q -b some-other-branch
echo "uncommitted" > "$r4/scratch.txt"
if out=$(sh "$SCRIPT" main "$r4" 2>&1); then
  fail "dirty-foreign-branch: expected non-zero exit, got success: $out"
fi
case "$out" in
  *ERROR*some-other-branch*) ;;
  *) fail "dirty-foreign-branch: expected the error to name the branch (checked before cleanliness), got: $out" ;;
esac

# ---------------------------------------------------------------------------
# Case: detached HEAD is refused, not silently compared against the branch
# name (a bare commit sha never equals a branch name, but the message must
# still say what actually happened).
# ---------------------------------------------------------------------------
r5=$(new_repo repo-detached)
detached_sha=$(git -C "$r5" rev-parse HEAD)
git -C "$r5" checkout -q "$detached_sha"
if out=$(sh "$SCRIPT" main "$r5" 2>&1); then
  fail "detached-head: expected non-zero exit, got success: $out"
fi
case "$out" in
  *ERROR*detached*) ;;
  *) fail "detached-head: expected the error to name the detached-HEAD state, got: $out" ;;
esac

# ---------------------------------------------------------------------------
# Case: default-branch argument itself is respected, not hardcoded to
# "main" — a checkout on "master" against a default-branch argument of
# "master" is the happy path too.
# ---------------------------------------------------------------------------
r6="$WORK_DIR/repo-master-default"
mkdir -p "$r6"
git init -q -b master "$r6"
git -C "$r6" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
if ! out=$(sh "$SCRIPT" master "$r6" 2>&1); then
  fail "custom-default-branch/master: expected success, got failure: $out"
fi
if out=$(sh "$SCRIPT" main "$r6" 2>&1); then
  fail "custom-default-branch/main-mismatch: expected non-zero exit for a checkout on 'master' checked against default 'main', got success: $out"
fi

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: all check-shared-checkout.sh cases passed (usage, non-checkout, clean-on-default, clean-on-foreign-branch [the reproduced #489 regression], dirty-on-default, dirty-on-foreign-branch, detached HEAD, custom default-branch argument)"
