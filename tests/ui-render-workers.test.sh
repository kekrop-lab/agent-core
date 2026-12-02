#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the worker count of the browser work of stack/ui, stack/ui-web and stack/ui-react-native (agent-core Task #1212; facts UI-LAY-8
# to UI-LAY-11, UI-WEB-132, UI-WEB-133, UI-RN-72, UI-WA-53, UI-WA-54, UI-RNA-55; the board's UI-BRD-60 to UI-BRD-62 are cases of
# tests/ui-board.test.sh): the variable UI_RENDER_WORKERS (default 4, 1 to 8, anything else exit 2 naming it before a browser), the pool
# of ui-workers.cjs (at most N items in flight, one per worker, results by index, the first failure of the serial order), the screenshot
# compare of both layers run through the real command against a renderer that answers out of order and reports its calls in flight, and
# the accessibility scan of both layers run against a driver that does the same. No browser: the real pages are the job tests-playwright.
# The cases live in tests/lib/ui-render-workers-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/ui-render-workers.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-workers.cjs" ] || { echo "ERROR: ui-workers.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-render-workers-cases.cjs"
