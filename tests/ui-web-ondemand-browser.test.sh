#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the end-to-end claim of the on-demand screenshot job (agent-core Task #1219, Issue #1216; facts UI-WEB-26, UI-WEB-137, UI-WEB-140,
# UI-WEB-141, UI-WEB-147): on a fixture palette of two elements, each with a sample and a committed baseline, the mode `ondemand` of
# ui-web-screenshots-job.sh is run with the REAL renderer (Playwright's Chromium, never --renderer) after one sample changed. A full `compare`
# prints STALE-BASELINE for that element; the on-demand run renders that element only and proposes its baseline; copied unchanged into the fixture's
# design/baselines it makes a full `compare` print no STALE-BASELINE and no MISSING-BASELINE and exit 0. The install and the Storybook build of the
# job are fixture commands (UI_WEB_INSTALL, UI_WEB_STORYBOOK_BUILD). The seconds of each step of the run are printed as TIMING lines for the CI log.
# The cases live in tests/lib/ui-web-ondemand-browser-cases.cjs; the browser-free cases of the job are tests/ui-web-ondemand.test.sh.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the Playwright
# image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it prints one SKIP line
# and exits 0. It performs no bootstrap install.
#
# Usage: sh tests/ui-web-ondemand-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-screenshots-job.sh" ] || { echo "ERROR: ui-web-screenshots-job.sh not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-ondemand-browser-cases.cjs"
