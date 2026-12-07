#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the class-ownership check of stack/ui-web (agent-core Task #1093; facts UI-WEB-74..82): an element
# stylesheet never targets a class owned by another element's samples. The cases live in
# tests/lib/ui-web-class-ownership-cases.cjs: a clean palette, a cross-element class, a shared state class, a class
# under a nested data-ds root, classes inside :is() / :where() / :not() / :has() and inside at-rules, a global
# stylesheet and a generated copy that are not checked, an unparseable stylesheet and sample, a pointer to a missing
# file, a config error, and the run through ui-web-stylelint.cjs. The parsers are dependency-free, so no npm
# package is needed. The escapes, the white space of CSS and the guards against a hang are in tests/lib/ui-web-css-escape-ownership-cases.cjs.
# The names of the scope rule written with an escape (the at-keywords, `to`, the attribute name and value of the root and the limit) are in
# tests/lib/ui-web-css-escape-atrule-cases.cjs.
# The white space of HTML in the tag, attribute, end-tag and class scans is in tests/lib/ui-web-html-whitespace-cases.cjs.
# The lines that a finding names for a stylesheet with LF, CRLF, lone CR and FF line ends are in tests/lib/ui-web-lone-cr-lines-cases.cjs.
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

node "$SCRIPT_DIR/lib/ui-web-class-ownership-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-css-escape-ownership-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-css-escape-atrule-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-lone-cr-lines-cases.cjs"
exec node "$SCRIPT_DIR/lib/ui-web-html-whitespace-cases.cjs"
