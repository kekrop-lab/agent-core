#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the pid probe that the accessibility job tests use to prove the started application is stopped (agent-core Task
# #1030; facts UI-WA-18, UI-RNA-16): a live process started by sh reads as alive and, once killed, as gone. Under Git Bash the
# pid sh prints is an MSYS pid, so the probe asks the shell, not Node. The cases live in tests/lib/ui-a11y-pid-probe-cases.cjs.
#
# Lives at the repository ROOT; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs sh and node.
#
# Usage: sh tests/ui-a11y-pid-probe.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-a11y-pid-probe-cases.cjs"
