#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for settle() of stack/ui/tooling/ui-browser.cjs (agent-core Task #1058; fact UI-WEB-28): the capture waits for the
# images a stylesheet loads through mask-image, -webkit-mask-image and background-image (pseudo-elements and several url()s
# included), not only for fonts and <img>. A REAL Chromium on pages the test serves itself, the icon file answered after a delay;
# a failed (404) icon never hangs settle() and a data: URL needs no wait. No fake of Playwright. The cases live in
# tests/lib/ui-browser-settle-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1 (the one variable that job sets
# for "a missing browser is a failure"). Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-browser-settle.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-browser.cjs" ] || { echo "ERROR: ui-browser.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-browser-settle-cases.cjs"
