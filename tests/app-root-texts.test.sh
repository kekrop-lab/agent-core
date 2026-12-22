#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the prose about the application root (facts TOOL-ROOT-40..45): every file of a UI layer that a role loads and
# that holds src/ or design/ paths says once that they are read from the application root (the files are found by the rule
# of TOOL-ROOT-40, not listed), /onboard describes the candidate search and the question, README.md has the one section
# and the layer READMEs link to it. Role-loaded texts name the paths of the
# layer configs and of the screen setup script by the application root (UI-ROOT-3, UI-WA-29, UI-RNA-34). The cases live in tests/lib/app-root-texts-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by scripts/ci-test-groups/core.list.
# Needs sh and node; no network.
#
# Usage: sh tests/app-root-texts.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/app-root-texts-cases.cjs"
