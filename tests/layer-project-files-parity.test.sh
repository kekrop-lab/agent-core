#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Parity oracle (Task #947): the VEN-PFILE-3 path rule exists twice -- validateProjectFiles() in
# tooling/layer-roles.cjs (node, runs in the bootstrap preflight) and the awk reader inside
# tooling/instructions-drift.sh (plain sh + awk, no node, runs in every consumer's CI). The same table of
# `projectFiles` entries goes through both and the verdicts must be identical: an entry the preflight
# accepts must be exempted by the guard, an entry it refuses must exempt nothing.
#
# The awk program is EXTRACTED from the guard's own text (the lines between `  awk '` and `  ' "$sel_manifest"`)
# and run on a one-entry manifest, so the real code is what is compared, not a copy.
#
# Docs facts this file checks, named by ID:
#   VEN-PFILE-3  the path shape (both readers)
#   VEN-PFILE-6  the guard keeps no rule of its own that differs: an entry that breaks VEN-PFILE-3 exempts nothing
#
# Lives at the repository ROOT, outside every vendored layer; tests-core-coreutils CI job. Needs bash, node, awk.
# Usage: bash tests/layer-project-files-parity.test.sh
#        PARITY_AWK_SED=<sed expr applied to the extracted program> (mutation proofs only)
# Exit: 0 and a single OK line on a clean run; a failure lists every mismatching entry, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LAYER_ROLES="$REPO_ROOT/tooling/layer-roles.cjs"
GUARD="${DRIFT_SH:-$REPO_ROOT/tooling/instructions-drift.sh}"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-project-files-parity.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

PROG="$WORK_DIR/reader.awk"
sed -n "/^  awk '\$/,/^  ' \"\\\$sel_manifest\"/p" "$GUARD" | sed '1d;$d' > "$PROG"
[ -s "$PROG" ] || { echo "ERROR: could not extract the projectFiles awk reader from $GUARD" >&2; exit 1; }
if [ -n "${PARITY_AWK_SED:-}" ]; then sed -i "$PARITY_AWK_SED" "$PROG"; fi

FAIL_COUNT=0
FAILURES=""
N=0
# check <json value of one entry>: both readers get {"projectFiles": [<value>]}.
check() {
  local value="$1" manifest="$WORK_DIR/layer.json" awk_verdict node_verdict emitted
  N=$((N + 1))
  printf '{"projectFiles": [%s]}\n' "$value" > "$manifest"
  emitted="$(awk -f "$PROG" "$manifest")"
  if [ -n "$emitted" ]; then awk_verdict=accept; else awk_verdict=refuse; fi
  node_verdict="$(node -e '
    const { validateProjectFiles } = require(process.argv[1]);
    try { validateProjectFiles("stack/x", require("fs").readFileSync(process.argv[2], "utf8")); process.stdout.write("accept"); }
    catch (e) { process.stdout.write("refuse"); }
  ' "$LAYER_ROLES" "$manifest")"
  if [ "$awk_verdict" != "$node_verdict" ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$value]: validateProjectFiles says $node_verdict, the guard's reader says $awk_verdict"
  fi
}

# Valid.
check '".claude/a.json"'
check '".claude/sub/dir/b.json"'
check '".claude/.hidden"'
check '".claude/a b.json"'
check '".claude/a..b"'
check '".claude/stack/x/local.json"'
# Malformed: every VEN-PFILE-3 shape.
check '"/etc/passwd"'
check '"/.claude/a.json"'
check '"C:/x/.claude/a.json"'
check '".claude/../a.json"'
check '".claude/x/../../a.json"'
check '".claude/.."'
check '".claude/./a.json"'
check '".claude/."'
check '".claude//a.json"'
check '".claude/sub/"'
check '".claude/"'
check '".claude"'
check '"./.claude/a.json"'
check '"docs/a.json"'
check '"claude/a.json"'
check '".claudex/a.json"'
check '".CLAUDE/a.json"'
check '".claude\\a.json"'
check '".claude/sub\\a.json"'
check '""'
check '" "'
check '".claude/a\nb.json"'
check '".claude/a\tb.json"'
# Not a string.
check '1'
check 'null'
check 'true'
check '{}'
check '[]'
check '[".claude/a.json"]'
check '{"x": ".claude/a.json"}'

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: validateProjectFiles() and the drift guard's awk reader give the same verdict on all $N projectFiles entries (valid paths, every VEN-PFILE-3 malformed shape, non-strings)"
  exit 0
fi
printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT of $N entries differ" >&2
exit 1
