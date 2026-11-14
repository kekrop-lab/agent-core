#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the generated-copy ignore of the stylelint config of stack/ui-web (agent-core Task #1085; fact
# UI-WEB-13): a consumer extends the shipped config from its own root config, and the `*.inline.css` copies
# stay unlinted there. The cases live in tests/lib/ui-web-stylelint-extends-cases.cjs: every
# ignoreFiles entry is anchored at the project root (default and non-default style directory, nested copies,
# a root holding glob metacharacters), and the same setup run through the real stylelint.
#
# CI test images have no npm packages, so the anchoring is judged as data by a small glob matcher; when the
# stylelint package is installed on the machine (NODE_PATH or a node_modules above the repository) the real
# stylelint runs the consumer setup too.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-web-stylelint-extends.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/stylelint.config.cjs" ] || { echo "ERROR: stylelint.config.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-stylelint-extends-cases.cjs"
