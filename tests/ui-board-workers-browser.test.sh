#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the board of stack/ui built with the real story lookup in a real browser (agent-core Task #1212; facts UI-BRD-60, UI-BRD-61,
# UI-BRD-47, UI-LAY-8, UI-LAY-9): the board of the web fixture project, built by tooling/ui-board.cjs with Playwright's real Chromium over a
# synthetic static Storybook whose stories are ready in the opposite order of their ids, is the same tree byte for byte with 1 worker, with 4
# and with the default count, each built twice, and the first story of a state is the first by id. The unit cases with the browser stand-in
# are tests/ui-board.test.sh; the cases live in tests/lib/ui-board-workers-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the
# Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it
# prints one SKIP line and exits 0. It performs no bootstrap install.
#
# Usage: sh tests/ui-board-workers-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-workers.cjs" ] || { echo "ERROR: ui-workers.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-workers-browser-cases.cjs"
