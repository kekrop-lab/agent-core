#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui/tooling/ui-source-maps.cjs` (agent-core Task #1495): the key `storybookSourceMaps` of the two layer config files —
# the readers, the strip of a finished Storybook build and the selection, which does not see a change of the key alone. The cases live in
# tests/lib/ui-source-maps-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh, node and git on PATH; no network. Git identity is set inline on every commit.
#
# Usage: sh tests/ui-source-maps.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-source-maps-cases.cjs"
