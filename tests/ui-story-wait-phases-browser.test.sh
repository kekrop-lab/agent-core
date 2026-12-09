#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the render phases the story wait accepts (agent-core Task #1284; facts UI-WEB-302, UI-WEB-303, UI-WA-55, UI-WA-56): the real
# screenshot renderer of stack/ui-web and the real accessibility gate of stack/ui-react-native (whose story scan is the shared core), each
# with a real Chromium on a synthetic static Storybook whose preview reports the render phases of Storybook 10. `completed` is transient
# there (the phase goes on to `afterEach` and `finished` within a few ms), so a story that is over by the first poll must be captured and
# scanned, not time out. A story stuck at an unknown phase is still the timeout browser error naming the story; `errored` still fails.
# Red on a wait that accepts `completed` only. The cases live in tests/lib/ui-story-wait-phases-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`,
# with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright, a browser and @axe-core/playwright, it prints one SKIP line and
# exits 0.
#
# Usage: sh tests/ui-story-wait-phases-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-renderer.cjs" ] || { echo "ERROR: ui-web-renderer.cjs not found" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-a11y.cjs" ] || { echo "ERROR: ui-rn-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-story-wait-phases-browser-cases.cjs"
