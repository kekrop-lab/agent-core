#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the recommended `workflow:rules` block shipped in core/ci-workflow-rules.md (agent-core Task #1080;
# facts CI-WFR-1 .. CI-WFR-5 in docs/ci/workflow-rules.md). The fenced yaml block is extracted from the shipped
# file, parsed with tests/lib/mini-yaml.cjs (Node core only), and each rule is checked by evaluating the block's
# `if:` expressions against synthetic pipeline contexts:
#   CI-WFR-1  the block ships as guidance: it parses, and every rule carries a reason comment;
#   CI-WFR-2  merge_request_event and a vX.Y.Z tag run;
#   CI-WFR-3  a push to a task branch never runs (with and without an open merge request);
#   CI-WFR-4  a push to chore/release-vX.Y.Z runs even with a merge request open, and its rule stands before the
#             open-merge-request rule;
#   CI-WFR-5  any other branch push never runs while a merge request is open, else runs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ci-workflow-rules-block.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../core/ci-workflow-rules.md" ] || { echo "ERROR: core/ci-workflow-rules.md not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ci-workflow-rules-block-cases.cjs"
