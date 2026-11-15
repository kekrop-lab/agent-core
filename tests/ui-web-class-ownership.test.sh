#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the class-ownership check of stack/ui-web (agent-core Task #1093; facts UI-WEB-74..82): an element
# stylesheet never targets a class owned by another element's samples. The cases live in
# tests/lib/ui-web-class-ownership-cases.cjs: a clean palette, a cross-element class, a shared state class, a class
# under a nested data-ds root, classes inside :is() / :where() / :not() / :has() and inside at-rules, a global
# stylesheet and a generated copy that are not checked, an unparseable stylesheet and sample, a pointer to a missing
# file, a config error, and the run through ui-web-stylelint.cjs. The parsers are dependency-free, so no npm
# package is needed.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-web-class-ownership.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-class-ownership.cjs" ] || { echo "ERROR: ui-web-class-ownership.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-class-ownership-cases.cjs"
