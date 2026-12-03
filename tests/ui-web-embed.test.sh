#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the refresh of the embedded element copies in the samples of `stack/ui-web` and its Angular cleanup (agent-core Task #1217;
# facts UI-WEB-3, UI-WEB-150 to UI-WEB-160, UI-ANG-77 to UI-ANG-79, UI-DSG-60): tooling/ui-web-embed.cjs run in process against a
# renderer without a browser (tests/lib/embed-fake-renderer.cjs: a story is a JSON file with its parameters and its markup) on a fixture
# project with a page, a button and a screen that has no story of its own (the copy of an element replaced by the markup of that
# element's own story, the own markup unchanged, undeterminable state reported and untouched, a wrong-variant element in the page
# story still a MISMATCH after the refresh, the screen refreshed the same way, extensions, `--only`, `--adopt-state` exact match
# only, idempotence, the exit codes through the real command line, nothing written on exit 2 or a browser failure), the cleanup
# module of stack/angular (tooling/angular-embed-cleanup.cjs), the in-page serialization of form state on a stand-in DOM, the config key
# `embedCleanup`, and the text the Designer and the Angular consumer read. The cases live in tests/lib/ui-web-embed-cases.cjs; the real
# browser serialization is part of tests/ui-web-renderer-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-embed.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-embed.cjs" ] || { echo "ERROR: ui-web-embed.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-embed-cases.cjs"
