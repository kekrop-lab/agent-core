#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the temporary-directory allowance of the two write boundaries of stack/ui (agent-core Task #1397; facts
# UI-DSG-132..137, UI-TRN-26, UI-TRN-27): the Designer hook and the Translator guard, run as subprocesses over scratch
# projects. Cases live in tests/lib/ui-scratch-cases.cjs: a scratch file allowed; a checkout or linked worktree inside
# the temporary directory, `..`, links (dangling and looping ones, junctions on Windows), letter case, a short 8.3 name,
# a temporary directory inside the project or set to the home directory or a filesystem root, a broken configuration;
# and the sentences of the role texts and of the web layer's baseline text.
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list. Needs sh and
# node on PATH; no network. The home directory is only named in payloads, never written.
#
# Usage: sh tests/ui-scratch.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-scratch-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

OUT="$(node "$SCRIPT_DIR/lib/ui-scratch-cases.cjs" "$REPO_ROOT" "$WORK_DIR" 2>&1)" && RC=0 || RC=$?
if [ "$RC" -ne 0 ]; then
  echo "$OUT"
  echo "FAIL: ui-scratch.test.sh"
  exit 1
fi
echo "OK: ui-scratch.test.sh -- $OUT (UI-DSG-6, UI-DSG-7, UI-DSG-132, UI-DSG-133, UI-DSG-134, UI-DSG-135, UI-DSG-136, UI-DSG-137, UI-TRN-26, UI-TRN-27)"
