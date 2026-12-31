#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for a scan or a compare that is ended from outside (stack/ui/tooling/ui-run-record.cjs and ui-run-ended.sh, the job scripts of
# stack/ui-web and stack/ui-react-native that source it, the rebuild of the stores; agent-core Task #1496; facts UI-WA-116, UI-WA-117,
# UI-WEB-700, UI-WEB-701, UI-RNA-61, UI-RN-80). The cases live in tests/lib/ui-run-ended-cases.cjs: the real accessibility job script, scan
# engine, keeper and compare engine against stubs that end their process, under sh, dash and bash. The signal cases need a POSIX system.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh, node and git on PATH; no network, no browser.
#
# Usage: sh tests/ui-run-ended.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-run-record.cjs" ] || { echo "ERROR: ui-run-record.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-run-ended-cases.cjs"
