#!/bin/sh
# ---------------------------------------------------------------------------
# Test cases written with type arguments, read by tooling/weakened-tests-read.cjs (agent-core Task #1497, fact
# TOOL-TEST-2): the tagged table `test.each<T>`...``, the forms with parentheses, what the check reports for them, what
# stays a comparison, and that the reading stays linear. The cases are in tests/lib/weakened-tests-type-args-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer. Picked up by scripts/ci-test-groups/core.list. Needs node.
#
# Usage: sh tests/weakened-tests-type-args.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: TOOL-TEST-2
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/weakened-tests-type-args-cases.cjs"
