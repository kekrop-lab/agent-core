#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for a story whose play function threw (agent-core Task #1376; facts UI-WEB-303, UI-WA-56, UI-RN-75): the real screenshot renderers
# of stack/ui-web and stack/ui-react-native and the real accessibility gate of stack/ui-react-native (whose story scan is the shared core),
# each with a real Chromium on a synthetic static Storybook whose preview reproduces what Storybook 10.6.5 does when `play` throws: the
# render goes on to `finished` with no error display, and the preview channel keeps `playFunctionThrewException` (or
# `unhandledErrorsWhilePlaying`) as its last event of that type. Such a story is a browser error naming the story and the first line of the
# error, never a capture and never a scan; the same story without the throw, a failed report only, and a page with no channel (or one with
# no `last`) are taken as before. A pin ties the sequence to the Storybook version the READMEs name (a permanent run against a real
# Storybook is not possible in the CI image). The cases live in tests/lib/ui-story-play-failure-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`,
# with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright, a browser and @axe-core/playwright, it prints one SKIP line and
# exits 0.
#
# Usage: sh tests/ui-story-play-failure-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-renderer.cjs" ] || { echo "ERROR: ui-web-renderer.cjs not found" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-a11y.cjs" ] || { echo "ERROR: ui-rn-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-story-play-failure-browser-cases.cjs"
