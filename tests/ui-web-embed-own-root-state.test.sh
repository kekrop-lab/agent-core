#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for reading a sample without a stack overflow (agent-core Task #1466; facts UI-WEB-180, UI-WEB-182): `ui-web-embed.cjs` judges a sample whose own
# root carries a `data-ds-state` with no finding, and reports samples that embed each other through a closed slot as EMBED-CYCLE, on `check`, `refresh` and
# `convert`; a ring with a refused sample gets the same findings whatever the names. The cases live in tests/lib/ui-web-embed-own-root-state-cases.cjs; the rest of the embed oracle is in tests/ui-web-embed.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-embed-own-root-state.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-embed.cjs" ] || { echo "ERROR: ui-web-embed.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-embed-own-root-state-cases.cjs"
