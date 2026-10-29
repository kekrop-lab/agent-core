#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the REAL react-native-web renderer of stack/ui-react-native (agent-core Task #932; facts UI-RN-19, UI-RN-47):
# tooling/ui-rn-renderer.cjs, with its real browser (Playwright's Chromium), on a synthetic static page that stands for a
# built Storybook: a sample found by name inside the generated stories file, a state story, a story without parameters,
# a story that failed to render. No fake of Playwright. The Storybook build with the react-native-web alias is NOT built
# here (UI-RN-47). The cases live in tests/lib/ui-rn-renderer-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job
# `tests-playwright` in the Playwright image of the README table of the layer, with UI_RN_RENDERER_REQUIRE_BROWSER=1.
# Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-rn-renderer.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-renderer.cjs" ] || { echo "ERROR: ui-rn-renderer.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-renderer-cases.cjs"
