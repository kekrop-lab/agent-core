#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for scripts/check-task-numbers.sh on scanned paths that carry a
# character special to a sed replacement ("&", "#", "\").
#
# Docs fact checked here:
#   PROC-AUTH-2 - a vendored *.md carries no tracker number (docs/process/instruction-authoring.md)
#
# The defect: the guard prefixed each hit with its file path through
# `sed "s#^#$f:#"`. A path containing "#" ended the replacement early and sed
# died ("unknown option to s"); the failure was swallowed, so a tracker number
# in such a file was NOT reported and the guard exited 0. "&" and "\" were
# mangled in the printed path the same way. This test seeds a tracker number in
# a *.md under each such directory name and requires the FOUND line, naming the
# path as it is, and exit 1.
#
# A "\" in a name cannot be created on every file system (on Windows it is a
# path separator): that case runs only where the literal name exists.
#
# Runs the REAL guard through --repo against a scratch tree; CHECK_SCRIPT
# overrides the guard path (used to prove the test red on an old version).
# Usage: sh tests/check-task-numbers-path-chars.test.sh
# Exit: 0 and one OK line on a clean run; FAIL blocks and non-zero otherwise.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
GUARD="${CHECK_SCRIPT:-$SCRIPT_DIR/../scripts/check-task-numbers.sh}"
[ -f "$GUARD" ] || { echo "ERROR: guard script not found at $GUARD" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-task-numbers-path-chars.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
RAN=0
SKIPPED=""

# run_case <label> <directory name under core/>
run_case() {
  C_LABEL="$1"
  C_DIR="$2"
  C_REPO="$WORK_DIR/repo-$C_LABEL"
  mkdir -p "$C_REPO/core"
  mkdir "$C_REPO/core/$C_DIR" 2>/dev/null || { SKIPPED="$SKIPPED $C_LABEL"; return 0; }
  printf 'See Task #254 here.\n' > "$C_REPO/core/$C_DIR/x.md" 2>/dev/null || { SKIPPED="$SKIPPED $C_LABEL"; return 0; }
  # The literal name must exist as ONE directory (not be split into several).
  [ -f "$C_REPO/core/$C_DIR/x.md" ] && [ "$(ls "$C_REPO/core" | wc -l | tr -d ' ')" = 1 ] || { SKIPPED="$SKIPPED $C_LABEL"; return 0; }
  RAN=$((RAN + 1))
  set +e
  C_OUT="$(sh "$GUARD" --repo "$C_REPO" 2>&1)"
  C_RC=$?
  set -e
  if [ "$C_RC" -ne 1 ] || ! printf '%s\n' "$C_OUT" | grep -qF "FOUND: $C_REPO/core/$C_DIR/x.md:1:See Task #254 here."; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$C_LABEL]: expected 'FOUND: <path as is>:1:...' and exit 1; guard exited $C_RC:
$(printf '%s\n' "$C_OUT" | sed 's/^/    /')"
  fi
}

run_case hash-in-path 'a#b'
run_case amp-in-path 'a&b'
run_case amp-hash-in-path 'a&b#c'
run_case backslash-in-path 'a\b'

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo "ERROR: $FAIL_COUNT check-task-numbers-path-chars case(s) failed" >&2
  exit 1
fi
[ "$RAN" -ge 3 ] || { echo "ERROR: only $RAN case(s) could run (skipped:$SKIPPED); '#' and '&' names must be creatable" >&2; exit 1; }
echo "OK: check-task-numbers.sh reports a tracker number under a path with # / & (and \\ where creatable) and exits 1 ($RAN case(s) run, skipped:${SKIPPED:- none})"
