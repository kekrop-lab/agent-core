#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for a web accessibility scan whose browser is killed under it, with a REAL browser (agent-core Task #1496; facts UI-WA-116,
# UI-WA-118). The cases live in tests/lib/ui-web-a11y-lost-browser-cases.cjs; the browser-free ones of a run ended by a signal are
# tests/ui-run-ended.test.sh.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` with
# UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright, a browser and @axe-core/playwright, or without /proc, it prints one
# SKIP line and exits 0.
#
# Usage: sh tests/ui-web-a11y-lost-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y.cjs" ] || { echo "ERROR: ui-web-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-a11y-lost-browser-cases.cjs"
