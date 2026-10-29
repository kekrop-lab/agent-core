#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the drop-in pseudo-locale toggle `stack/ui/tooling/ui-pseudo-locale.js` (agent-core Task
# #924; facts UI-PSL-1..8): the string transformation (accented same-case letters, 140 percent of the
# code points rounded up, whitespace and non-ASCII kept), what the toggle transforms and skips, that
# disable() restores every original exactly over any number of rounds, that text changed by the
# mockup's own script while enabled is transformed and restored as the new original, and the button.
# The cases run in tests/lib/ui-pseudo-locale-cases.cjs against a minimal fake DOM (no browser, no
# third-party DOM); the script runs from its WORKING-TREE copy.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-pseudo-locale.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOGGLE="$REPO_ROOT/stack/ui/tooling/ui-pseudo-locale.js"
CASES="$SCRIPT_DIR/lib/ui-pseudo-locale-cases.cjs"

[ -f "$TOGGLE" ] || { echo "ERROR: ui-pseudo-locale.js not found at $TOGGLE" >&2; exit 1; }
[ -f "$CASES" ] || { echo "ERROR: case file not found at $CASES" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

RC=0
OUT="$(node "$CASES" "$TOGGLE" 2>&1)" || RC=$?
if [ "$RC" -ne 0 ] || [ -n "$OUT" ]; then
  echo "pseudo-locale cases failed (exit $RC):" >&2
  echo "$OUT" >&2
  exit 1
fi
echo "OK: ui-pseudo-locale - the global object and module export, the off state after load, the accented same-case letters and the 140 percent rounded-up growth (with whitespace, digits and non-ASCII kept), the skipped subtrees and untouched field values and page title, no double lengthening, text changed while enabled transformed and restored as the new original, exact restoration over repeated rounds, and the button"
