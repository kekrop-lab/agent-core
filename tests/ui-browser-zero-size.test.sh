#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the capture of a root of zero size (agent-core Task #1394; facts UI-WEB-570, UI-WEB-571): stack/ui/tooling/ui-browser.cjs
# with a real Chromium. The cases live in tests/lib/ui-browser-zero-size-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`,
# with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-browser-zero-size.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-browser.cjs" ] || { echo "ERROR: ui-browser.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-browser-zero-size-cases.cjs"
