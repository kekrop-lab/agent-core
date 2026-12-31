#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the tree offset of the board of stack/ui (agent-core Task #1489; fact UI-BRD-32) on a page whose sessionStorage is stale, as
# a real Chromium on a loaded machine answered now and then: the newer of the two copies (storage, name of the tab) must win. Real
# Chromium, no fake of Playwright; the cases live in tests/lib/ui-board-offset-stale-storage-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without
# Playwright and a browser, it prints one SKIP line and exits 0. It performs no bootstrap install.
#
# Usage: sh tests/ui-board-offset-stale-storage.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-offset-stale-storage-cases.cjs"
