#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui/tooling/ui-locale.cjs` and its CI fragment (agent-core Task #931; facts UI-LOC-1..17):
# the locale check of the shared stack/ui layer. The cases live in tests/lib/ui-locale-cases.cjs (fixture
# trees in a scratch directory, the script run as a child process): config keys and their errors, the file
# and namespaced layouts, the default usage patterns and what they do not see, the scan rules, plural
# folding, MISSING / UNUSED / PARITY-* / MALFORMED findings, their byte order and exit codes, the OK line,
# and the blocking job fragment (parsed, not grepped).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no third-party package.
#
# Usage: sh tests/ui-locale.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-locale.cjs" ] || { echo "ERROR: ui-locale.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-locale-cases.cjs"
