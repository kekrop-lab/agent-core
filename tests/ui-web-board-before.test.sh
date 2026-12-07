#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the search of the before Storybook of the changes page (stack/ui-web/tooling/ui-web-board-before.cjs and the mode `board-changes` of
# stack/ui-web/tooling/ui-web-screenshots-job.sh; agent-core Task #1267; facts UI-BRD-93, UI-BRD-95, UI-BRD-98). The cases live in
# tests/lib/ui-web-board-before-cases.cjs: the finder RUN against a local http server that plays the GitLab API (the newest default-branch pipeline that holds
# a Storybook build, pipelines skipped for the marker, an expired artifact or no archive, the bound of 20, a refused read, a failed or damaged download, an
# archive entry that leaves the directory, a redirect, no token), and the mode of the job script RUN in a shallow clone of a local repository with stand-ins
# for the finder and for the board.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs sh, node and git
# on PATH; no network but the loopback.
#
# Usage: sh tests/ui-web-board-before.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-board-before.cjs" ] || { echo "ERROR: ui-web-board-before.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-board-before-cases.cjs"
