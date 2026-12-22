#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the failed dependency install of the on-demand screenshot job of stack/ui-web (agent-core Task #1385; fact UI-WEB-140): the body
# of the job (tooling/ui-web-screenshots-job.sh, mode `ondemand`) is RUN in a fixture project with stand-ins for the package managers that
# leave node_modules/storybook on disk and exit non-zero, and with a UI_WEB_INSTALL command that does the same. The job must end with
# that status after the timing line of the install step and start no build, because the timing lines change no exit code. The cases live
# in tests/lib/ui-web-ondemand-install-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-ondemand-install.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: UI-WEB-140
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-screenshots-job.sh" ] || { echo "ERROR: ui-web-screenshots-job.sh not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-ondemand-install-cases.cjs"
