#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the screen walk of `stack/ui/tooling/ui-affected.cjs` (ui-screen-walk.cjs; agent-core Task #1451; facts UI-AFF-38 to UI-AFF-46, UI-WEB-627,
# UI-WEB-628): which screens a changed script selects, when it is a full run and when nothing renders it. The cases live in
# tests/lib/ui-screen-walk-cases.cjs and run the scripts on fixture projects that are real git repositories.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh, node and git on PATH; no network. Git identity is set inline on every commit.
#
# Usage: sh tests/ui-screen-walk.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-screen-walk-cases.cjs"
