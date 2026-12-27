#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the kept results of the web accessibility job with a REAL browser (agent-core Task #1454; facts UI-WA-97 to UI-WA-106), one part
# of two (the requests of a screen are tests/ui-web-a11y-store-requests-browser.test.sh): the job
# script, `scan` and `self-test` run on a project whose application a small server serves, against a local stand-in for the GitLab API.
# The cases live in tests/lib/ui-web-a11y-store-browser-cases.cjs; the browser-free ones are tests/ui-web-a11y-store.test.sh.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` with
# UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright, a browser and @axe-core/playwright, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-a11y-store-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y-cache.cjs" ] || { echo "ERROR: ui-web-a11y-cache.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-a11y-store-browser-cases.cjs"
