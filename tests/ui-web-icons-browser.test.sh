#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the REAL render of a generated style copy (agent-core Task #1059; facts UI-WEB-54, UI-WEB-56, UI-MCK-8): a sample
# page that links `<name>.inline.css`, built by tooling/ui-web-icons.cjs, rendered from file:// by tooling/ui-web-shot.cjs with
# Playwright's Chromium, shows the pixels of the icon (a CSS mask), which a mask image kept as a file would not from there. No
# fake of Playwright. The browser-free cases are tests/ui-web-icons.test.sh. The cases live in
# tests/lib/ui-web-icons-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without
# Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-icons-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-icons.cjs" ] || { echo "ERROR: ui-web-icons.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-icons-browser-cases.cjs"
