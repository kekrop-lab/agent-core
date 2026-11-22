#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the Maven repository cache of the two Java CI jobs of stack/java (agent-core Task #1110, Issue #1107;
# facts VEN-STK-21, VEN-STK-22, VEN-STK-23): one cache key per project, independent of the ref; the policy resolves
# `pull-push` exactly on a pipeline of the default branch and `pull` on every other pipeline (task branch, release
# branch, tag, merge request pipeline, where $CI_COMMIT_BRANCH is unset); the consumer hook `.java-verify-project`
# replaces key and policy; `.m2/repository` and MAVEN_OPTS stay. Static: each fragment is parsed (tests/lib/mini-yaml.cjs),
# the cache is resolved as GitLab merges it (defaults job, then the hook), and the `rules:variables` of the job are evaluated with
# tests/lib/ci-rules-eval.cjs against simulated pipelines. The live proof is a probe in the CI of this repository.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/java-verify-cache.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/java/ci/java-verify.yml" ] || { echo "ERROR: java-verify.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/java-verify-cache-cases.cjs"
