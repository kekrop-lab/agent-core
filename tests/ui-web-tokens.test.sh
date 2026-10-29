#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui-web/tooling/ui-web-tokens.cjs` and the web config (agent-core Task #931; facts
# UI-WEB-3, UI-WEB-5, UI-WEB-6, UI-WEB-7): the design tokens are W3C-format JSON sources, the build writes
# one sorted `:root` rule of custom properties into the committed tokens.css (references kept as var()),
# and `check` fails with one line when the committed file is absent or differs from a fresh build. The cases
# live in tests/lib/ui-web-tokens-cases.cjs; the Style Dictionary package is replaced by the stand-in of
# tests/lib/fake-style-dictionary.mjs inside consumer-shaped fixture trees (CI test images have no npm
# packages; the real package was run against the script by hand).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-web-tokens.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-tokens.cjs" ] || { echo "ERROR: ui-web-tokens.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-tokens-cases.cjs"
