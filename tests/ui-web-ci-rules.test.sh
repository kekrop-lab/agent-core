#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the MR fast path of the five heavy stack/ui-web jobs (agent-core Task #1078, Issue #1076; facts
# CI-FP-1..5, UI-WEB-67, UI-WEB-23, UI-WEB-33, UI-WEB-59, UI-WA-3): which pipelines each job is in.
#
# The method is documented because no GitLab is available to a test: each fragment is parsed (tests/lib/mini-yaml.cjs),
# the job is resolved as GitLab merges it (defaults job, then the consumer's hook), and tests/lib/ci-rules-eval.cjs
# evaluates its `rules:` against a simulated pipeline (source, branch, tag, the files the merge request changes
# against its compare_to ref). The evaluator's semantics for `changes:paths` (variable expansion, the glob) were
# MEASURED on this project's own GitLab CE with a throwaway probe pipeline; its header lists them. The cases:
# a merge request that changes only docs/requirements/** is in none of the five; one that changes an input or the
# job's own machinery is in the job; a push to the default branch runs all five with no filter; release branch, tag,
# task branch and schedule pipelines are as before; the consumer override in the hook; the light guards carry no
# filter. The cases live in tests/lib/ui-web-ci-rules-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/ui-web-ci-rules.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/ci/ui-web-tokens.yml" ] || { echo "ERROR: ui-web-tokens.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-ci-rules-cases.cjs"
