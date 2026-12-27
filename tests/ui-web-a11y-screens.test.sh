#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the narrowing of the listed screens in the web accessibility jobs (agent-core Task #1452; facts UI-WA-90 to
# UI-WA-94, UI-WA-96): the link of an entry of `screens` to its screen entities through the passport routes or the key
# `entities`, the changed paths the selection does not account for, the layout no screen names, and the job log lines, of
# stack/ui-web/tooling/ui-web-a11y-screens.cjs on fixture repositories. The body of the jobs that runs it is in
# tests/ui-web-a11y.test.sh. The cases live in tests/lib/ui-web-a11y-screens-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network.
#
# Usage: sh tests/ui-web-a11y-screens.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-a11y-screens-cases.cjs"
