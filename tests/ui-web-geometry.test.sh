#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the geometry rules of `stack/ui-web/tooling/ui-web-screenshots.cjs` (agent-core Task #1264; facts UI-WEB-275..280): the rule
# `row-end-slot` (the end slots of sibling instances of one palette element stand in one column) run on page snapshots, and `compare` run
# end to end, in a merge request run and in a release run, on element, combination, screen and layout stories with the browser-free renderer
# of tests/lib/fake-renderer.cjs, whose story files carry the snapshot of the page. The cases live in tests/lib/ui-web-geometry-cases.cjs.
# The reading of a real page by a real Chromium is tests/ui-web-geometry-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-geometry.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-geometry.cjs" ] || { echo "ERROR: ui-web-geometry.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-geometry-cases.cjs"
