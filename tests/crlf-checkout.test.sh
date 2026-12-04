#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for a CRLF checkout (agent-core Task #1231; facts UI-WEB-49, UI-RN-52, SCR-3). A Windows autocrlf checkout
# materialises text files with CRLF. tests/lib/crlf-checkout-sim.cjs makes every string read of a repository file come
# back CRLF on any host; under it this test checks, through the shared reader (readText) and pin helper
# (pinsPlaywright) of tests/lib, the three places a CRLF checkout used to break: the Playwright pin of the web job body
# (UI-WEB-49), the same pin of the React Native job body (UI-RN-52) and the seeded part of the AGENTS.md template
# (SCR-3, `layer-roles.cjs seeded-agents-md`). Seconds, not the suites that hold the full checks. The cases live in
# tests/lib/crlf-checkout-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/crlf-checkout.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/crlf-checkout-cases.cjs"
