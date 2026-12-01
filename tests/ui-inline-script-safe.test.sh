#!/bin/sh
# ---------------------------------------------------------------------------
# Guard for fact UI-PSL-1 (agent-core Task #1051): a browser-side script the UI layers ship for
# inclusion into a mockup page must survive being pasted inline into a <script> element. An HTML
# parser ends that element at the first closing-script sequence it meets, even inside a JavaScript
# comment, and a comment-open sequence can switch the parser into its script-data-escaped states, so
# neither may appear in the file, in any letter case.
#
# The set of guarded files is explicit (checked against stack/ui*/tooling/: ui-pseudo-locale.js is the script for a mockup page and ui-board-reporter.js is pasted inline into every web state page of the board;
# ui-determinism.js is imported by a Storybook preview, never pasted inline; every other file is .cjs/.sh). A new
# browser-side script shipped for a mockup page must be added to BROWSER_SCRIPTS below.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and grep only; no network.
#
# Usage: sh tests/ui-inline-script-safe.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise one line per offending file:line, non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

BROWSER_SCRIPTS="stack/ui/tooling/ui-pseudo-locale.js stack/ui/tooling/ui-board-reporter.js"

FAIL=0
for rel in $BROWSER_SCRIPTS; do
  f="$REPO_ROOT/$rel"
  [ -f "$f" ] || { echo "ERROR: guarded script not found: $rel" >&2; exit 1; }
  # grep exits 1 on no match, which is the passing case here.
  hits="$(grep -n -i -e '</script' -e '<!--' "$f" || true)"
  if [ -n "$hits" ]; then
    FAIL=1
    echo "FAIL [UI-PSL-1] $rel contains a closing-script or comment-open sequence (breaks the inline form):" >&2
    printf '%s\n' "$hits" | sed "s|^|  $rel:|" >&2
  fi
done

[ "$FAIL" -eq 0 ] || exit 1
echo "OK: ui-inline-script-safe: no closing-script or comment-open sequence in: $BROWSER_SCRIPTS"
