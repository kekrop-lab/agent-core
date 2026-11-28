#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the project config of stack/ui-react-native (agent-core Task #932; facts UI-RN-3, UI-RN-66): the optional file
# `.claude/ui-react-native.json` has six keys (style, tokens, viewport, screens, channelTolerance, pixelTolerance), all defaulted; the keys
# `baselines` and `screenDirs` of the old layout are unknown keys whose message names the migration section; an
# unreadable file, an unknown key or a value of the wrong type or shape is a usage error, exit 2 with one message
# naming the key, in every script that reads it. The cases live in tests/lib/ui-rn-config-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-rn-config.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-config.cjs" ] || { echo "ERROR: ui-rn-config.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-config-cases.cjs"
