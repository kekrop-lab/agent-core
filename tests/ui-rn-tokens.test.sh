#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui-react-native/tooling/ui-rn-tokens.cjs` (agent-core Task #932; facts UI-RN-6..9): the design
# token sources are read as one set, `build` writes `<style>/tokens.ts` (one `export const` per token in token-name
# order, camel-case identifiers, references resolved, the same bytes every time), each token type is mapped to a
# React Native value or fails the build naming the token, and `check` passes on a fresh file and fails with one line
# when the file is absent or differs. The build needs no package, so the cases run the real script. The cases live in
# tests/lib/ui-rn-tokens-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-rn-tokens.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-tokens.cjs" ] || { echo "ERROR: ui-rn-tokens.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-tokens-cases.cjs"
