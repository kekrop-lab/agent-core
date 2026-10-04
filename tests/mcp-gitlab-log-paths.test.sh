#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for where the MCP server family writes its diagnostic logs
# (tooling/mcp-gitlab/log-paths.cjs) and for the git-ignore entry that keeps
# those logs out of every commit.
#
# Facts checked here (docs/mcp/diagnostics.md):
#   MCP-DIAG-9  — the log directory defaults to .claude/logs/mcp-gitlab/ under
#                 the process cwd; MCP_GITLAB_LOG_DIR overrides it and is used
#                 verbatim (a blank value is no override); the repository's
#                 own .gitignore carries the /.claude/logs/ entry.
#
# Pure local check: no network, no token, no scratch git repository. The
# resolver is driven as a real subprocess with a controlled cwd and
# environment, never required into this shell's own process.
#
# Usage: sh tests/mcp-gitlab-log-paths.test.sh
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
LOG_PATHS="$REPO_ROOT/tooling/mcp-gitlab/log-paths.cjs"

[ -f "$LOG_PATHS" ] || { echo "ERROR: module not found at $LOG_PATHS" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-log-paths-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  if [ "$3" = "$2" ]; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
  - $1: expected [$2], got [$3]"
}

# resolve_in <cwd> [VAR=value ...] — prints resolveLogDir() as seen by a
# fresh process started in <cwd> with exactly the given extra environment.
resolve_in() {
  RI_CWD="$1"
  shift
  (
    cd "$RI_CWD"
    # MCP_GITLAB_LOG_DIR is cleared first so an operator's own environment
    # can never leak into a case that expects the default.
    env -u MCP_GITLAB_LOG_DIR "$@" node -e 'process.stdout.write(require(process.argv[1]).resolveLogDir())' "$LOG_PATHS"
  )
}

# Normalizes a path the way node prints it on this platform, so the
# comparison below holds on Windows (drive letters, backslashes) as well.
norm() {
  node -e 'process.stdout.write(require("path").resolve(process.argv[1]))' "$1"
}

PROJECT_DIR="$WORK_DIR/project"
mkdir -p "$PROJECT_DIR"

# MCP-DIAG-9: default is relative to the process cwd.
GOT="$(resolve_in "$PROJECT_DIR")"
WANT="$(norm "$PROJECT_DIR/.claude/logs/mcp-gitlab")"
assert_eq "MCP-DIAG-9 default dir under cwd" "$WANT" "$GOT"

# MCP-DIAG-9: the same default follows a different cwd (a dispatched worktree).
OTHER_DIR="$WORK_DIR/other-worktree"
mkdir -p "$OTHER_DIR"
GOT="$(resolve_in "$OTHER_DIR")"
WANT="$(norm "$OTHER_DIR/.claude/logs/mcp-gitlab")"
assert_eq "MCP-DIAG-9 default dir follows the cwd" "$WANT" "$GOT"

# MCP-DIAG-9: the override is used verbatim, with no .claude/logs suffix and
# no further lookup.
OVERRIDE_DIR="$WORK_DIR/elsewhere/logs-here"
GOT="$(resolve_in "$PROJECT_DIR" "MCP_GITLAB_LOG_DIR=$OVERRIDE_DIR")"
WANT="$(norm "$OVERRIDE_DIR")"
assert_eq "MCP-DIAG-9 override used verbatim" "$WANT" "$GOT"

# MCP-DIAG-9: a blank override is not an override.
GOT="$(resolve_in "$PROJECT_DIR" "MCP_GITLAB_LOG_DIR=   ")"
WANT="$(norm "$PROJECT_DIR/.claude/logs/mcp-gitlab")"
assert_eq "MCP-DIAG-9 blank override ignored" "$WANT" "$GOT"

# MCP-DIAG-9: the repository's own .gitignore keeps the directory out of git.
if grep -q -x -F '/.claude/logs/' "$REPO_ROOT/.gitignore"; then
  :
else
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
  - MCP-DIAG-9 .gitignore: no exact '/.claude/logs/' line in $REPO_ROOT/.gitignore"
fi

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILURES:$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: log-paths.cjs default under cwd + follows cwd + MCP_GITLAB_LOG_DIR verbatim + blank override ignored + /.claude/logs/ git-ignored all passed"
