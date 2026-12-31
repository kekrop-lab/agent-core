#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the key of a render of the screenshot job (stack/ui-web/tooling/ui-web-shot-key.cjs; agent-core Task #1453; facts UI-WEB-631
# to UI-WEB-640, UI-WEB-653). The cases live in tests/lib/ui-web-shot-key-cases.cjs: the module RUN on projects in scratch git
# repositories, one change at a time, and on random projects whose references the generator writes down itself. The import-only files of
# Sass are in tests/lib/ui-web-shot-key-import-only-cases.cjs, the map targets that name a package in
# tests/lib/ui-web-shot-key-map-package-cases.cjs, the scripts of a sample page (agent-core Task #1494; facts UI-WEB-693 to
# UI-WEB-696) in tests/lib/ui-web-shot-sample-script-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh, node and git on PATH; no network.
#
# Usage: sh tests/ui-web-shot-key.test.sh   (bash works too)
# Exit: 0 and one OK line per case file on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-shot-key.cjs" ] || { echo "ERROR: ui-web-shot-key.cjs not found" >&2; exit 1; }

node "$SCRIPT_DIR/lib/ui-web-shot-key-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-shot-sample-script-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-shot-key-import-only-cases.cjs"
exec node "$SCRIPT_DIR/lib/ui-web-shot-key-map-package-cases.cjs"
