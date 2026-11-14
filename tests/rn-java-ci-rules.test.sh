#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the MR fast path of the six heavy per-commit jobs of stack/ui-react-native (ui-react-native-a11y,
# -screenshots, -lint, -tokens) and stack/java (java-verify, java-agent-layers-check) (agent-core Task #1079, Issue
# #1076; facts CI-FP-1..6, UI-RNA-6, UI-RN-25, UI-RN-28, UI-RN-55, VEN-STK-6, VEN-STK-19, VEN-STK-20): which pipelines each job is in.
#
# The method is the one of tests/ui-web-ci-rules.test.sh (#1078): each fragment is parsed (tests/lib/mini-yaml.cjs), the
# job is resolved as GitLab merges it (defaults job, then the consumer's hook), and tests/lib/ci-rules-eval.cjs evaluates
# its `rules:` against a simulated pipeline (source, branch, tag, the files the merge request changes against its
# compare_to ref). The evaluator's semantics for `changes:paths` were MEASURED on this project's own GitLab CE; its header
# lists them. The cases: a merge request that changes only docs/requirements/** is in none of the six; one that changes an
# input or the job's own machinery is in the job; a push to the default branch runs all six with no filter; release
# branch, tag, task branch and schedule pipelines are as before; the consumer override in the hook; the release-only jobs
# and the other unconditional jobs carry no filter. The cases live in tests/lib/rn-java-ci-rules-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/rn-java-ci-rules.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/java/ci/java-verify.yml" ] || { echo "ERROR: java-verify.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/rn-java-ci-rules-cases.cjs"
