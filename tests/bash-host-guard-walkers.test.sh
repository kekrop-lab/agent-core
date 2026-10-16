#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/bash-host-guard.cjs on the recursive walkers
# other than find (Task #856): grep -r/-R/--recursive, rg, du, ls -R, tree
# get the same MSYS-root target test find already had. The platform is
# FORCED to win32 inside the child node process (the hook is win32-only and
# exits before reading stdin elsewhere), so every case is exercised on any
# host, not only on Windows.
#
# Usage: sh tests/bash-host-guard-walkers.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TOOL-HOOKS-1 (bash-host-guard: recursive walkers aimed at the MSYS root)

# Execution-evidence marker (Task #333): see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/bash-host-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook script not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

FAIL_COUNT=0
FAILURES=""

# run_case <name> <command-text> <allow|deny>
run_case() {
  C_NAME="$1"
  C_CMD="$2"
  C_EXPECT="$3"

  set +e
  C_OUT="$(node -e 'process.stdout.on("error", () => {}); process.stdout.write(JSON.stringify({tool_name:"Bash",tool_input:{command:process.argv[1]}}))' "$C_CMD" |
    node -e 'Object.defineProperty(process, "platform", { value: "win32" }); require(process.argv[1]);' "$HOOK" 2>&1)"
  set -e

  case "$C_OUT" in
    *'"permissionDecision":"deny"'*) C_ACTUAL=deny ;;
    '') C_ACTUAL=allow ;;
    *) C_ACTUAL="unexpected:$C_OUT" ;;
  esac

  if [ "$C_ACTUAL" != "$C_EXPECT" ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$C_NAME]: command <$C_CMD> expected $C_EXPECT, got $C_ACTUAL"
  fi
}

# --- 1. denied: a recursive walker aimed at the MSYS root ---
run_case "grep-r-root" 'grep -r foo /' deny
run_case "grep-R-proc" 'grep -R foo /proc' deny
run_case "grep-recursive-long-registry" 'grep --recursive foo /proc/registry64' deny
run_case "grep-cluster-rn-root" 'grep -rn foo /' deny
run_case "grep-r-e-pattern-root" 'grep -r -e foo /' deny
run_case "rg-root" 'rg foo /' deny
run_case "rg-files-root" 'rg --files /' deny
run_case "du-root" 'du -sh /' deny
run_case "ls-R-root" 'ls -R /' deny
run_case "ls-lR-proc" 'ls -lR /proc' deny
run_case "tree-root" 'tree /' deny
run_case "cd-root-rg-dot" 'cd / && rg foo .' deny
run_case "cd-root-grep-r-dot" 'cd / && grep -r foo .' deny
run_case "cd-root-ls-R" 'cd / && ls -R' deny
run_case "substitution-grep-r-root" 'X="$(grep -r foo /)"' deny

# --- 2. allowed: non-recursive forms and scoped walks ---
run_case "ls-root-plain" 'ls /' allow
run_case "grep-single-file" 'grep foo /etc/hosts' allow
run_case "grep-no-r-root" 'grep foo /' allow
run_case "rg-src" 'rg foo src/' allow
run_case "du-dot" 'du -sh .' allow
run_case "grep-r-scoped" 'grep -r foo /c/dev/agent-core' allow
run_case "grep-r-slash-is-pattern" 'grep -r / src' allow
run_case "ls-R-scoped" 'ls -R /c/dev/agent-core' allow
run_case "tree-scoped" 'tree /c/dev/agent-core' allow
run_case "cd-root-then-cd-away-rg" 'cd / && cd /c/dev && rg foo .' allow
run_case "cd-root-ls-plain" 'cd / && ls' allow

# value-taking options before a `/` PATTERN (review thread, rework round 1)
run_case "grep-r-A-value-slash-pattern" 'grep -r -A 3 / src' allow
run_case "grep-r-m-value-slash-pattern" 'grep -r -m 1 / src' allow
run_case "grep-rn-include-value-slash-pattern" 'grep -rn --include "*.md" / src' allow
run_case "rg-g-value-slash-pattern" 'rg -g "*.md" / src' allow
run_case "rg-t-value-slash-pattern" 'rg -t md / src' allow
run_case "rg-A-glued-slash-pattern" 'rg -A2 / src' allow
run_case "grep-r-eq-form-slash-pattern" 'grep -r --include=*.md / src' allow

# --- recursion spelled as a directories action (review thread) ---
run_case "grep-d-recurse-root" 'grep -d recurse foo /' deny
run_case "grep-directories-eq-recurse-root" 'grep --directories=recurse foo /' deny
run_case "grep-directories-sep-recurse-root" 'grep --directories recurse foo /' deny
run_case "grep-glued-drecurse-root" 'grep -drecurse foo /' deny
run_case "grep-d-skip-root-allowed" 'grep -d skip foo /' allow
run_case "rg-A-value-then-root-denied" 'rg -A 3 foo /' deny
run_case "grep-r-A-value-then-root-denied" 'grep -r -A 3 foo /' deny

# --- 3. find cases unchanged ---
run_case "find-root" 'find /' deny
run_case "find-proc" 'find /proc' deny
run_case "find-cd-root-dot" 'cd / && find .' deny
run_case "find-scoped" 'find /c/dev/agent-core -name "*.md"' allow

# --- off-Windows exit and fail-open stay (not forced here) ---
if [ "$(node -e 'process.stdout.write(process.platform)')" != "win32" ]; then
  C_OUT="$(node -e 'process.stdout.write(JSON.stringify({tool_name:"Bash",tool_input:{command:"grep -r foo /"}}))' | node "$HOOK" 2>&1)"
  [ -z "$C_OUT" ] || { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [off-windows-exit]: expected no output off win32, got <$C_OUT>"; }
fi
C_OUT="$(printf 'not json' | node -e 'Object.defineProperty(process, "platform", { value: "win32" }); require(process.argv[1]);' "$HOOK" 2>&1)"
[ -z "$C_OUT" ] || { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [fail-open-malformed-stdin]: expected allow, got <$C_OUT>"; }

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILED: $FAIL_COUNT case(s) in bash-host-guard-walkers.test.sh:$FAILURES" >&2
  exit 1
fi

echo "OK: all bash-host-guard-walkers.test.sh cases passed (recursive walkers denied at the MSYS root, non-recursive and scoped forms allowed, find unchanged; platform forced to win32)"
