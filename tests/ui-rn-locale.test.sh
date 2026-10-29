#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the locale checks of a React Native project (agent-core Task #932; fact UI-RN-40): i18next JSON locales in
# the `namespaced` layout, keys written `t('common:save')`, plural forms `_one` / `_other`, are checked by the
# stack-neutral `stack/ui/tooling/ui-locale.cjs` that the web layer also uses (missing and unused keys, plural groups,
# locale parity and namespace parity), and stack/ui-react-native ships no locale script, format or job of its own. The
# cases live in tests/lib/ui-rn-locale-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-rn-locale.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-locale.cjs" ] || { echo "ERROR: ui-locale.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-locale-cases.cjs"
