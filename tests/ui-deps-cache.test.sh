#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the dependency cache of the eight UI jobs of stack/ui-web and stack/ui-react-native (agent-core Task #1117;
# facts UI-WEB-93, UI-WEB-94, UI-WEB-95, UI-WEB-96): the cache holds the package manager's download store inside the
# project directory and never node_modules; the key is derived from the lockfile (cache:key:files, at most two files
# per key, so one entry per lockfile) and names no job, ref or merge request, so it is project-wide; the policy
# resolves `pull-push` exactly on a push to the default branch and `pull` on every other pipeline (branch, merge
# request pipeline where $CI_COMMIT_BRANCH is unset, tag, release job); a literal `policy:` in the job hook replaces it.
# Static: each fragment is parsed (tests/lib/mini-yaml.cjs) and the `rules: variables:` of the job are evaluated with
# tests/lib/ci-rules-eval.cjs against simulated pipelines, the model of tests/java-verify-cache.test.sh. The live proof
# is a probe in the CI of this repository.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/ui-deps-cache.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/ci/ui-web-screenshots.yml" ] || { echo "ERROR: ui-web-screenshots.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-deps-cache-cases.cjs"
