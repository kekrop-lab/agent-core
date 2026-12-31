#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the fingerprint of the story-map cache of the board of stack/ui (stack/ui/tooling/ui-board-story-cache.cjs;
# agent-core Task #1492; fact UI-BRD-58 in docs/ui/board-incremental.md): every script the board loads is hashed or listed with the reason
# it is not. The cases live in tests/lib/ui-board-fingerprint-cases.cjs. No browser, no git, no network.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH.
#
# Usage: sh tests/ui-board-fingerprint.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board-story-cache.cjs" ] || { echo "ERROR: ui-board-story-cache.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-fingerprint-cases.cjs"
