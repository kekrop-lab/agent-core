#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the restore of the tree offset of the board of stack/ui (agent-core Task #1220; fact UI-BRD-32): when the layout of the page
# comes after its script (a stylesheet that is late), the tree must still stand at the kept offset, not at the 0 the browser clamps to,
# and the kept offset must stay. Real Chromium, no fake of Playwright; the cases live in tests/lib/ui-board-offset-restore-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without
# Playwright and a browser, it prints one SKIP line and exits 0. It performs no bootstrap install.
#
# Usage: sh tests/ui-board-offset-restore.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-offset-restore-cases.cjs"
