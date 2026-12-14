#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `data-ds-closed-slot` that the expansion of a nested instance writes from its own sample while that instance stands inside an instance
# filling a node slot (`data-ds-fill`, the legacy `data-ds-slot`) or a template slot of another instance (agent-core Task #1368; fact UI-WEB-427, with
# UI-WEB-155, UI-WEB-161, UI-WEB-401): `check` accepts what `refresh` wrote and a second `refresh` changes nothing. The cases live in
# tests/lib/ui-web-embed-closed-slot-node-fill-cases.cjs; the rest of the embed oracle is in tests/ui-web-embed.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-embed-closed-slot-node-fill.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-embed.cjs" ] || { echo "ERROR: ui-web-embed.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-embed-closed-slot-node-fill-cases.cjs"
