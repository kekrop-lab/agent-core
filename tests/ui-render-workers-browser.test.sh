#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the pages of one browser used at once (agent-core Task #1212; facts UI-LAY-8, UI-LAY-9, UI-LAY-10, UI-WEB-132, UI-RN-72, UI-WA-53,
# UI-WA-27): the real web renderer, the real React Native renderer and the real driver of the accessibility gate, each made with 4 workers
# and given 12 concurrent stories in Playwright's real Chromium, must give what 1 worker gives, call by call, with as many browser contexts as
# workers (counted), one static server, and a screen state that never raises the pages alive above the workers. No fake of Playwright. The
# unit cases with fakes are tests/ui-render-workers.test.sh; the cases live in tests/lib/ui-render-workers-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the
# Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it
# prints one SKIP line and exits 0. It performs no bootstrap install.
#
# Usage: sh tests/ui-render-workers-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-workers.cjs" ] || { echo "ERROR: ui-workers.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-render-workers-browser-cases.cjs"
