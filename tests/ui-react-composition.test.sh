#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the layer `stack/react` and its composition adapter (agent-core Task #1400; facts UI-RCT-2, UI-RCT-3,
# UI-RCT-10 to UI-RCT-16 in docs/ui/react.md and docs/ui/react-composition.md). The cases live in
# tests/lib/ui-react-composition-cases.cjs: scratch React projects judged by a scratch `.claude/stack` of stack/ui,
# stack/ui-web and stack/react. Covered: the manifest and the requirement, the index and the topic file, the containers
# and both fragment spellings, the Outlet slot, the uses, the foreign elements, the files read, the application in
# `appRoot` and the refusal beside stack/ui-react-native.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, git and node on PATH; no network.
#
# Usage: sh tests/ui-react-composition.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/react/tooling/ui-react-composition.cjs" ] || { echo "ERROR: ui-react-composition.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-react-composition-cases.cjs"
