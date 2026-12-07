#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui-web/tooling/ui-web-icons.cjs` (agent-core Task #1059; facts UI-WEB-54..58): `build` writes
# beside every stylesheet of the style layer a copy `<name>.inline.css` whose icon url() (a relative path to a local
# .svg file inside the style directory) is a `data:image/svg+xml,` URL of the file's bytes, every other byte
# unchanged and the output deterministic; `check` names each stale or absent copy (exit 1) and prints an OK line
# otherwise; a missing file, a path escaping the style directory and an icon with a query or a fragment are errors
# naming the stylesheet and the URL, with nothing written; a usage error is exit 2. The cases live in
# tests/lib/ui-web-icons-cases.cjs; the render of a copy from file:// is tests/ui-web-icons-browser.test.sh.
#
# The name of url( written with a CSS escape and the white space of CSS around an icon url() are in tests/lib/ui-web-icons-escape-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-web-icons.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-icons.cjs" ] || { echo "ERROR: ui-web-icons.cjs not found" >&2; exit 1; }

node "$SCRIPT_DIR/lib/ui-web-icons-cases.cjs"
exec node "$SCRIPT_DIR/lib/ui-web-icons-escape-cases.cjs"
