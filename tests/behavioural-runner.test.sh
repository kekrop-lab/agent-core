#!/bin/sh
# ---------------------------------------------------------------------------
# Offline oracle for the behavioural-scenario runner's own logic
# (scripts/behavioural/, Task #718): transcript parsing, assertion evaluation,
# scenario validation, report rendering, claude argument building, the stub
# MCP server, the scratch-repository fixture, and the --validate /
# --from-transcript CLI paths. The case table itself is
# tests/lib/behavioural-runner-cases.cjs (a node file, since most of the
# subject is .cjs and the cases compare structured values).
#
# Deliberately at the repository ROOT, outside every vendored layer: the
# runner is project-specific (scripts/, never vendored — CI-BEH-5 records
# why), so nothing here joins .claude/instructions.yml.
# No `claude` session is started, no network, no token: the REAL headless
# runs cost money and are a manual pre-release step, not a pipeline job.
# Needs node and git (the fixture builds a small scratch repository).
#
# Usage: sh tests/behavioural-runner.test.sh
# Exit: 0 and one OK line on a clean run; a failing case is listed by label
# and the exit is non-zero.
#
# Docs facts (docs/ci) checked here:
#   CI-LIB-1 - runner lib modules scenario, fixture, session and transcript (cases in tests/lib/behavioural-runner-cases.cjs)
#   CI-LIB-2 - agents-dir and report: agent definition choice and PASS/FAIL/ERROR verdicts
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333) — see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CASES="$SCRIPT_DIR/lib/behavioural-runner-cases.cjs"

[ -f "$CASES" ] || { echo "ERROR: case table not found at $CASES" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

node "$CASES"
