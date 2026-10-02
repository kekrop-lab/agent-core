#!/bin/sh
# ---------------------------------------------------------------------------
# Offline oracle for scripts/measure-start-context.cjs (Task #722): the
# start-context measurement of the instruction review. A small hand-built
# transcript with known token numbers is measured and compared to values worked
# out by hand; the baseline walk, the before/after table join, the scratch
# trees, the claude argument shape and the CLI refusals are covered too. The
# case table itself is tests/lib/measure-start-context-cases.cjs (a node file,
# since the subject is .cjs and the cases compare structured values).
#
# Deliberately at the repository ROOT, outside every vendored layer: the
# measurement script is project-specific (scripts/, never vendored), so nothing
# here joins .claude/instructions.yml. No `claude` session is started, no
# network, no token, and the real ~/.claude transcripts are never read: the
# paid headless runs and the baseline walk are a manual pre-release step.
# Needs node only.
#
# Usage: sh tests/measure-start-context.test.sh
# Exit: 0 and one OK line on a clean run; a failing case is listed by label
# and the exit is non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333) — see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CASES="$SCRIPT_DIR/lib/measure-start-context-cases.cjs"

[ -f "$CASES" ] || { echo "ERROR: case table not found at $CASES" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

node "$CASES"
