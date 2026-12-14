#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the slot of a nested instance that the sample of an element opens to its instances, `data-ds-open-slot` (agent-core Task #1367; facts
# UI-WEB-537 to UI-WEB-548, UI-DSG-128 to UI-DSG-131, and the facts they edit: UI-WEB-193, UI-WEB-419, UI-WEB-433, UI-WEB-435, UI-WEB-437, UI-DSG-93):
# tooling/ui-web-embed.cjs run in process on a fixture project of neutral elements (a panel that closes the slot of the box it embeds and writes a pips
# element with an opened slot inside that fill, a box, a pips, a tip, a page), a screen and a layout, with no Storybook, no browser and no framework module
# in it at all. It covers an instance that fills the opened slot with any number of child elements (`refresh` keeps them, a second run changes nothing,
# `check` is clean), a copy with any number of child elements that `convert` matches and whose content the written instance carries, two states that differ
# only inside the opened slot (`EMBED-STATE-INDISTINCT`), where the attribute is valid, every refusal (`EMBED-OPEN-SLOT`, the sample that is no source, the
# unmatched copy), the combinations of states, the behaviour without the attribute and the text the Designer reads. The cases live in
# tests/lib/ui-web-embed-open-slot-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-embed-open-slot.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-embed.cjs" ] || { echo "ERROR: ui-web-embed.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-embed-open-slot-cases.cjs"
