#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the screenshot job with its store (stack/ui-web/tooling/ui-web-shot-cache.cjs and ui-web-screenshots-job.sh; agent-core
# Task #1453; facts UI-WEB-642 to UI-WEB-655). The cases live in tests/lib/ui-web-shot-job-cases.cjs: the job script RUN with the real
# engine and wrapper, a browser-free renderer and a local server that plays the calls of the GitLab API.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh, node and git on PATH; no network but the loopback.
#
# Usage: sh tests/ui-web-shot-job.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-shot-cache.cjs" ] || { echo "ERROR: ui-web-shot-cache.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-shot-job-cases.cjs"
