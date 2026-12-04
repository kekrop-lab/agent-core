#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the scale case of `ui-web-embed.cjs convert` on a slow host (agent-core Task #1235; fact UI-WEB-209): the convert scale case
# (tests/lib/ui-web-embed-convert-scale-cases.cjs) is run with every clock of the process 20 times slower (tests/lib/slow-clock.cjs), the
# deterministic stand-in for a loaded CI runner, where one run of the scale case took 5882 ms against a 5000 ms ceiling. The case
# must still pass: the case checks the work done (the cost of 8N copies against N copies), never a wall-clock ceiling tuned to
# one host.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-embed-slow-host.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failing case exits non-zero with its report.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/lib/slow-clock.cjs" ] || { echo "ERROR: tests/lib/slow-clock.cjs not found" >&2; exit 1; }

# The cases print their own OK line; this file adds the slow-host fact to it.
node -r "$SCRIPT_DIR/lib/slow-clock.cjs" "$SCRIPT_DIR/lib/ui-web-embed-convert-scale-cases.cjs" >/dev/null
echo "OK: ui-web-embed convert scale case passes with every clock 20 times slower (UI-WEB-209: no wall-clock ceiling tuned to one host)"
