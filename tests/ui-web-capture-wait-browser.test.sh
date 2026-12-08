#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the capture wait of a story (agent-core Task #1280; facts UI-WEB-302, UI-WEB-303, UI-WEB-304): the real screenshot renderer of
# stack/ui-web with a real Chromium on a synthetic static Storybook. A story drawn on later turns is captured only once still (the same
# image every time); a page that never goes quiet, or whose render phase never completes or ends in an error, is a BrowserError naming the
# story; an element story whose container stays empty is still NO-ROOT. Red on a show() that settles right after sb-show-main. The cases live
# in tests/lib/ui-web-capture-wait-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`,
# with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-capture-wait-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-renderer.cjs" ] || { echo "ERROR: ui-web-renderer.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-capture-wait-browser-cases.cjs"
