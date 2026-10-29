#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the CI job templates of stack/ui-react-native and the Storybook templates (agent-core Task #932; facts
# UI-RN-15, UI-RN-17, UI-RN-22, UI-RN-25..29, UI-RN-33, UI-RN-35): the four fragments are PARSED (a small YAML reader
# in tests/lib/mini-yaml.cjs, no package needed) and checked rule by rule: stage, hooks, image, rules of the
# per-merge-request job, the react-native-web release job and the emulator job (release branch and tag only, never a
# merge request), artifacts, blocking jobs without a rules filter; the exact versions of the README table are held equal
# to every fragment, the job bodies and the install commands. The body of the two screenshot jobs
# (tooling/ui-rn-screenshots-job.sh) is RUN in a fixture git repository with an origin and stand-ins for npm and npx:
# on an empty selection it ends green and installs, builds and renders nothing; on a selected set it installs the
# recorded tools, writes the sample stories, builds Storybook with the variable's command and runs compare (a shallow
# clone is not exercised here: the script is the web layer's, tested in tests/ui-web-ci.test.sh). The Storybook main
# template is evaluated and its two builder hooks alias react-native to react-native-web. The cases live in
# tests/lib/ui-rn-ci-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline on every
# commit (no global config is read or written).
#
# Usage: sh tests/ui-rn-ci.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/ci/ui-rn-screenshots.yml" ] || { echo "ERROR: ui-rn-screenshots.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-ci-cases.cjs"
