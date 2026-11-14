#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the CI job templates of stack/ui-web and the Storybook preview template (agent-core Task #931;
# facts UI-WEB-16..19, UI-WEB-22, UI-WEB-23, UI-WEB-32..35, UI-WEB-67, UI-WEB-68): the fragments are PARSED (a
# small YAML reader in tests/lib/mini-yaml.cjs, no package needed) and checked rule by rule: stage, hooks, image,
# rules of the per-merge-request and the release screenshot job, artifact, blocking jobs (the shape of the
# merge-request input filter; which pipelines each job is in is tests/ui-web-ci-rules.test.sh); the exact
# versions of the README table are held equal to every fragment, the job body and the
# install commands. The body of the two screenshot jobs (tooling/ui-web-screenshots-job.sh) is RUN in a
# fixture git repository with an origin and stand-ins for npm and npx: on an empty selection it ends green
# and installs, builds and renders nothing; on a selected set it installs the recorded tools, builds
# Storybook with the variable's command and runs compare (a shallow clone is completed first). The cases
# live in tests/lib/ui-web-ci-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline
# on every commit (no global config is read or written).
#
# Usage: sh tests/ui-web-ci.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/ci/ui-web-screenshots.yml" ] || { echo "ERROR: ui-web-screenshots.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-ci-cases.cjs"
