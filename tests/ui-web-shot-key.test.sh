#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the key of a render of the screenshot job (stack/ui-web/tooling/ui-web-shot-key.cjs; agent-core Task #1453; facts UI-WEB-631
# to UI-WEB-640, UI-WEB-653). The cases live in tests/lib/ui-web-shot-key-cases.cjs: the module RUN on projects in scratch git
# repositories, one change at a time, and on random projects whose references the generator writes down itself.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh, node and git on PATH; no network.
#
# Usage: sh tests/ui-web-shot-key.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-shot-key.cjs" ] || { echo "ERROR: ui-web-shot-key.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-shot-key-cases.cjs"
