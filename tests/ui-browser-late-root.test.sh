#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the image of a root that appears WHILE the first settle runs (agent-core Task #1116; fact UI-WEB-28): the real screenshot
# renderer of stack/ui-web with a real Chromium on a synthetic static Storybook. A page image keeps the first settle busy past the
# appearance of the root, so the root is found at once with its own image still loading; the capture must wait for that image, not be
# blank. Red on a waitForRoot that returns a root found at the first look without settling. The cases live in
# tests/lib/ui-browser-late-root-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`,
# with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-browser-late-root.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-renderer.cjs" ] || { echo "ERROR: ui-web-renderer.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-browser-late-root-cases.cjs"
