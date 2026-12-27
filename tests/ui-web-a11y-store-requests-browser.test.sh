#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for what stops a result of the web accessibility job from being kept, with a REAL browser (agent-core Task #1454; facts UI-WA-100,
# UI-WA-102): one served page for each near miss, asked of the driver of the gate. The cases live in
# tests/lib/ui-web-a11y-store-requests-browser-cases.cjs; the whole job is tests/ui-web-a11y-store-browser.test.sh, the browser-free cases are
# tests/ui-web-a11y-store.test.sh.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` with
# UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright, a browser and @axe-core/playwright, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-a11y-store-requests-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y-cache.cjs" ] || { echo "ERROR: ui-web-a11y-cache.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-a11y-store-requests-browser-cases.cjs"
