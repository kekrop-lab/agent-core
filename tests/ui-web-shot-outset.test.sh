#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the manual shot outset of `stack/ui-web` (agent-core Task #1275; facts UI-WEB-296, UI-WEB-298 and the facts they extend: UI-PAL-6,
# UI-WEB-27, UI-WEB-30, UI-WEB-267): a state of the passport may declare `shotOutset`, `{top,right,bottom,left}` in CSS px, which `compare` hands to
# the renderer for the sample and for the story of that state (the per-side maximum for a combination), read from the resolved states (an own state
# replaces an inherited one whole); a value that is not an object, names an unknown side or has a side that is negative or not an integer is exit 2
# naming the element, the state and the key, and no image is compared. `compare` runs with the browser-free renderer of tests/lib/outset-renderer.cjs.
# The cases live in tests/lib/ui-web-shot-outset-cases.cjs. The extent itself (UI-WEB-295) is judged with a real browser, in
# tests/ui-web-renderer-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-shot-outset.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-screenshots.cjs" ] || { echo "ERROR: ui-web-screenshots.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-shot-outset-cases.cjs"
