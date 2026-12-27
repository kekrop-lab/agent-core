#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the store of the screenshot job (stack/ui-web/tooling/ui-web-shot-store.cjs; agent-core Task #1453; facts UI-WEB-642
# to UI-WEB-651). The cases live in tests/lib/ui-web-shot-store-cases.cjs: the module RUN on archives the cases write and against a
# local server that plays the calls of the GitLab API.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh and node on PATH; no network but the loopback.
#
# Usage: sh tests/ui-web-shot-store.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-shot-store.cjs" ] || { echo "ERROR: ui-web-shot-store.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-shot-store-cases.cjs"
