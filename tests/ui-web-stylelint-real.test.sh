#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the REAL stylelint over the shipped config of stack/ui-web (agent-core Task #1250).
#
# tests/ui-web-stylelint.test.sh and tests/ui-web-stylelint-extends.test.sh judge the shipped
# stack/ui-web/tooling/stylelint.config.cjs with a copy of stylelint's matching, and run the same corpus through the
# real package only when it is installed. The CI images of the grouped test jobs have no npm packages, so the real
# half never ran there. This test closes that: it runs in the group tests-playwright, on the layer image
# agent-core-ui-web, which carries the stylelint version of the table in stack/ui-web/README.md (installed when the
# image is built, never by the job), and it FAILS, never skips, when
#   1. the stylelint package cannot be loaded (a missing install turns green into red instead of a SKIP line),
#   2. the version it loads is not the one the README table pins for consumers, or
#   3. one of the case files (the main one, the extends one, the spacing-token one) fails or does not report that it ran through the real stylelint.
# The case files hold the plain and escaped fixtures of the layer: whatever a Task adds to them is judged by the real
# package from then on, with no change here.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the group tests-playwright
# (scripts/ci-test-groups/playwright.list), NOT by tests-core (no stylelint there). Needs sh and node on PATH
# and stylelint resolvable through NODE_PATH or a node_modules above the repository; no network.
#
# Usage: sh tests/ui-web-stylelint-real.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure names the reason, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
README="$SCRIPT_DIR/../stack/ui-web/README.md"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/stylelint.config.cjs" ] || { echo "ERROR: stylelint.config.cjs not found" >&2; exit 1; }
[ -f "$README" ] || { echo "ERROR: stack/ui-web/README.md not found" >&2; exit 1; }

PINNED="$(sed -n 's/^| stylelint | \([0-9][0-9.]*\) |.*$/\1/p' "$README")"
case "$PINNED" in
  '') echo "ERROR: the README table of stack/ui-web has no stylelint row" >&2; exit 1 ;;
  *[!0-9.]*) echo "ERROR: the README table of stack/ui-web has more than one stylelint row" >&2; exit 1 ;;
esac

LOADED="$(node -e "process.stdout.write(require('stylelint/package.json').version)" 2>/dev/null)" || {
  echo "FAIL: the stylelint package cannot be loaded (NODE_PATH=${NODE_PATH:-unset}); this test runs on the image that carries it and never skips" >&2
  exit 1
}
if [ "$LOADED" != "$PINNED" ]; then
  echo "FAIL: the loaded stylelint is $LOADED, the README table of stack/ui-web pins $PINNED" >&2
  exit 1
fi

for cases in ui-web-stylelint-cases.cjs ui-web-stylelint-extends-cases.cjs ui-web-stylelint-spacing-cases.cjs; do
  if ! OUT="$(node "$SCRIPT_DIR/lib/$cases" 2>&1)"; then
    echo "FAIL: $cases failed under the real stylelint $LOADED:" >&2
    echo "$OUT" >&2
    exit 1
  fi
  case "$OUT" in
    *'(also run through the real stylelint)'*) ;;
    *) echo "FAIL: $cases did not run its real-stylelint half: $OUT" >&2; exit 1 ;;
  esac
done

echo "OK: the shipped stylelint config of stack/ui-web passes the plain and escaped fixtures of the case files under the real stylelint $LOADED (the version the layer pins)"
