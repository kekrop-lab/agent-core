#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/instructions-drift.sh — see that script's
# own header for what it enumerates and why. This file proves the two halves
# of the fix that replaced its filesystem walk of .claude/** with a
# git-tracked enumeration (git ls-files):
#   (a) the guard STAYS GREEN when a worktree-shaped directory under
#       .claude/worktrees/ holds a full UNTRACKED copy of tooling/ — the
#       exact shape the Claude Code harness leaves behind for an isolated
#       dispatch, and the shape that used to trip the old filesystem-walking
#       guard (every file such a directory holds looked "vendored" to a
#       walk, absent from the manifest, and failed check 2);
#   (b) the guard still goes RED on a genuine unexpected TRACKED vendored
#       file — proving the new, narrower (tracked-only) criterion did not
#       also swallow the protection check 2 exists for in the first place.
# A third case proves the "no silent fallback" half of the same fix: run
# against a plain directory that is not a git checkout at all, the guard
# must refuse loudly (a named ERROR line, non-zero exit) rather than either
# silently reporting success or quietly falling back to a filesystem walk.
#
# Every case below drives the REAL script end-to-end (`sh
# tooling/instructions-drift.sh`, the SOURCE copy — see that script's own
# header, "Two call sites, one file": this repository's own .claude/tooling/
# copy is the vendored one and only catches up at the next re-vendor) against
# a synthetic, throwaway git repository built fresh per case under a scratch
# WORK_DIR — never this repository's own real .claude/ tree (the
# instructions-drift CI job is the one that runs the real script against the
# real tree).
#
# Needs git (to build each fixture repo the guard's own enumeration depends
# on) and coreutils (sha256sum, the guard's own dependency) on PATH, in
# addition to sh/awk/diff every table-driven oracle in this directory already
# assumes.
#
# Usage: sh tests/instructions-drift.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker: records that this file started running, before
# anything else — see tests/lib/mark-ran.sh for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GUARD="$REPO_ROOT/tooling/instructions-drift.sh"

[ -f "$GUARD" ] || { echo "ERROR: guard script not found at $GUARD" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v sha256sum >/dev/null 2>&1 || { echo "ERROR: sha256sum not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/instructions-drift-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# assert_contains <label> <haystack> <needle>
assert_contains() {
  C_LABEL="$1"
  C_HAYSTACK="$2"
  C_NEEDLE="$3"

  case "$C_HAYSTACK" in
    *"$C_NEEDLE"*) return 0 ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$C_LABEL]: expected output to contain [$C_NEEDLE], got:
$(printf '%s\n' "$C_HAYSTACK" | sed 's/^/    | /')"
}

# git_commit <dir> <message>
# gpgsign disabled per-invocation: this machine's global commit.gpgsign
# would otherwise make every fixture commit below hang on a passphrase
# prompt or fail outright, and a scratch throwaway fixture has no signing
# key to sign with in the first place.
# core.autocrlf=false on every invocation: this fixture's own content is
# compared byte-for-byte against sha256sum'd hashes taken BEFORE git ever
# touches it, so a checkout-time LF->CRLF rewrite here would be a second,
# unrelated source of drift on top of the one this file exists to test —
# and, on a machine with autocrlf enabled globally, a purely cosmetic
# "LF will be replaced by CRLF" warning on every `git add` otherwise.
git_commit() {
  GC_DIR="$1"
  GC_MSG="$2"
  ( cd "$GC_DIR" \
    && git -c core.autocrlf=false -c user.name=instructions-drift-test -c user.email=test@example.invalid add -A \
    && git -c core.autocrlf=false -c user.name=instructions-drift-test -c user.email=test@example.invalid -c commit.gpgsign=false \
         commit -q -m "$GC_MSG" )
}

# build_fixture <dir>
# Builds the smallest throwaway git repository the guard's own two checks
# can run against cleanly: exactly one committed vendored file
# (.claude/vendored-one.md) recorded in a freshly generated
# .claude/instructions.yml manifest, in the same "<sha256>  <path>" shape
# bootstrap.sh writes (see the guard's own header).
build_fixture() {
  BF_DIR="$1"
  mkdir -p "$BF_DIR/.claude"
  printf 'vendored content\n' > "$BF_DIR/.claude/vendored-one.md"
  BF_HASH="$(sha256sum "$BF_DIR/.claude/vendored-one.md" | awk '{print $1}')"
  {
    echo "# instructions-drift.test.sh fixture manifest"
    printf '%s  .claude/vendored-one.md\n' "$BF_HASH"
  } > "$BF_DIR/.claude/instructions.yml"

  ( cd "$BF_DIR" && git -c core.autocrlf=false init -q )
  git_commit "$BF_DIR" "fixture: one vendored file"
}

# run_guard <dir>
# Sets GUARD_RC and GUARD_OUT (module-level, POSIX sh has no locals) from
# running the real guard with <dir> as its cwd, exactly the way both real
# call sites (agent-core's own MR pipeline and a consumer's CI job) invoke
# it: from the repository root.
run_guard() {
  RG_DIR="$1"
  GUARD_RC=0
  GUARD_OUT="$(cd "$RG_DIR" && sh "$GUARD" 2>&1)" || GUARD_RC=$?
}

# =====================================================================
# Case (a): a worktree-shaped directory under .claude/worktrees/, holding
# a full UNTRACKED copy of tooling/ — the real shape recorded by this
# fixture's own origin Task. The guard must stay green: nothing under
# there is tracked, so it is outside the new criterion's concern by
# construction.
# =====================================================================
CASE_A_DIR="$WORK_DIR/case-a-untracked-worktree"
build_fixture "$CASE_A_DIR"
mkdir -p "$CASE_A_DIR/.claude/worktrees/agent-fake-dispatch/tooling"
cp -r "$REPO_ROOT/tooling/." "$CASE_A_DIR/.claude/worktrees/agent-fake-dispatch/tooling/"
# Deliberately left untracked (no git add/commit for this directory) —
# that is the entire point of the case: it must never enter the guard's
# git-tracked enumeration.
run_guard "$CASE_A_DIR"
assert_eq "case-a: exit code (untracked worktree copy present)" "0" "$GUARD_RC"
assert_contains "case-a: success signature" "$GUARD_OUT" "OK: vendored hashes and file list match"

# =====================================================================
# Case (b): a genuine unexpected TRACKED vendored file — added AND
# committed, not merely dropped on disk, so it is unambiguously part of
# the git-tracked set the new enumeration reconciles against the
# manifest. The guard must still go red: this is exactly the defect
# check 2 exists to catch, and the new tracked-only criterion must not
# have swallowed it along with the untracked-worktree false positive.
# =====================================================================
CASE_B_DIR="$WORK_DIR/case-b-tracked-orphan"
build_fixture "$CASE_B_DIR"
printf 'an orphan tracked file the manifest never listed\n' > "$CASE_B_DIR/.claude/orphan.md"
git_commit "$CASE_B_DIR" "add an orphan tracked vendored file"
run_guard "$CASE_B_DIR"
assert_eq "case-b: exit code (genuine tracked orphan vendored file)" "1" "$GUARD_RC"
assert_contains "case-b: file-list drift reported" "$GUARD_OUT" "ERROR: vendored file set on disk does not match"
assert_contains "case-b: orphan path named in the diff" "$GUARD_OUT" ".claude/orphan.md"

# =====================================================================
# Case (c): not a git checkout at all — the "no silent fallback" half.
# Same manifest/vendored-file shape as build_fixture(), but never
# git-init'd. The guard must refuse loudly (a named ERROR line,
# non-zero exit) rather than silently reporting success or quietly
# reverting to a filesystem walk.
# =====================================================================
CASE_C_DIR="$WORK_DIR/case-c-not-a-git-checkout"
mkdir -p "$CASE_C_DIR/.claude"
printf 'vendored content\n' > "$CASE_C_DIR/.claude/vendored-one.md"
CASE_C_HASH="$(sha256sum "$CASE_C_DIR/.claude/vendored-one.md" | awk '{print $1}')"
{
  echo "# instructions-drift.test.sh fixture manifest"
  printf '%s  .claude/vendored-one.md\n' "$CASE_C_HASH"
} > "$CASE_C_DIR/.claude/instructions.yml"
run_guard "$CASE_C_DIR"
assert_eq "case-c: exit code (not a git checkout)" "1" "$GUARD_RC"
assert_contains "case-c: loud named refusal" "$GUARD_OUT" "ERROR:"
assert_contains "case-c: names git as the cause" "$GUARD_OUT" "git"
case "$GUARD_OUT" in
  *"OK: vendored hashes and file list match"*)
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [case-c: must not silently succeed]: guard reported success outside a git checkout"
    ;;
esac

# =====================================================================
# Report
# =====================================================================
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all instructions-drift.sh cases passed (green with an untracked .claude/worktrees/ copy of tooling/, red on a genuine tracked orphan vendored file, loud non-zero refusal instead of a silent filesystem-walk fallback outside a git checkout)"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
