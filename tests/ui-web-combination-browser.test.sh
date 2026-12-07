#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the page that the screenshot job composes for a combination of states (agent-core Task #1260; facts UI-WEB-267 to UI-WEB-269):
# tooling/ui-web-combination.cjs composes the sample of `secondary` and `pressed` of a fixture element, the page is written to a scratch
# folder and rendered by the REAL renderer of stack/ui-web (tooling/ui-web-renderer.cjs) in Playwright's Chromium. The stylesheet of the sample page
# is found through the `<base>` the composer adds, and the rendering holds the own change of each state. No fake of Playwright. The cases live
# in tests/lib/ui-web-combination-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the
# Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it
# prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-combination-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-combination.cjs" ] || { echo "ERROR: ui-web-combination.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-combination-browser-cases.cjs"
