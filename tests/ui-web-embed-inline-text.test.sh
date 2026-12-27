#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for a listed text that may hold phrasing markup, `data-ds-text-inline` (agent-core Task #1461; facts UI-WEB-656 to UI-WEB-664, UI-DSG-148,
# UI-DSG-149): tooling/ui-web-embed.cjs run in process on a fixture project of neutral elements, with no Storybook, no browser and no framework module.
# The cases live in tests/lib/ui-web-embed-inline-text-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-embed-inline-text.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-embed.cjs" ] || { echo "ERROR: ui-web-embed.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-embed-inline-text-cases.cjs"
