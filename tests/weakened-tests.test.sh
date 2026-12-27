#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/weakened-tests.cjs and its CI job (facts TOOL-TEST-1 to TOOL-TEST-15, docs/tooling/weakened-tests.md):
# which cases it reads from a test file of either form, which differences between two commits are findings and which are
# not (a move, a rename, a reformat), how one line of the merge request description settles one finding, and what the job
# fragment says. The cases are in tests/lib/weakened-tests-cases.cjs; its last part builds random test files, applies
# random edits whose meaning is known and expects exactly the findings of those edits.
#
# Lives at the repository ROOT, outside every vendored layer. Picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs node and git; no network, no token.
#
# Usage: sh tests/weakened-tests.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: TOOL-TEST-1, TOOL-TEST-2, TOOL-TEST-3, TOOL-TEST-4, TOOL-TEST-5, TOOL-TEST-6, TOOL-TEST-7, TOOL-TEST-8, TOOL-TEST-9, TOOL-TEST-10, TOOL-TEST-11, TOOL-TEST-12, TOOL-TEST-13, TOOL-TEST-14, TOOL-TEST-15
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/weakened-tests-cases.cjs"
