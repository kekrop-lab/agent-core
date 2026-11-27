#!/bin/sh
# VENDORED from agent-core@v2.39.1 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# layer-checks.sh — runs the cheap local checks that the stack layers selected
# by a consumer declare in the `localChecks` key of their manifest
# (`.claude/stack/<layer>/layer.json`, the VEN-LCHK facts), so a check that CI runs
# on every pipeline can be run before a handoff instead of after it (Task #1135).
#
# Usage: sh .claude/tooling/layer-checks.sh      (from the repository root)
#
# The selected layers are those of the `# layers:` line of
# `.claude/instructions.yml`; the manifest of a layer that is not on it is never
# read. Checks run in layer order, then declaration order, and every one runs:
# a failure never stops the loop. The reading and validation of the manifests is
# tooling/layer-roles.cjs's (`local-checks`), the one parser of the manifest;
# this script only runs what it prints.
#
# Output: one line per check, `ok   <name>` or `FAIL <name> (exit <n>)`; a
# failing check's own output is shown before its line, a passing check's is
# not. Last line `layer-checks: OK (<passed>/<total> checks passed)` or
# `layer-checks: FAILED (<failed> of <total>: <names>)`.
# Exit: 0 all checks passed (also when none is declared), 1 a check failed,
# 2 `.claude/instructions.yml` or a selected manifest is unreadable or invalid
# (the message names the file).
#
# Needs only sh and node, the same as the checks it runs. POSIX sh: runs under
# Git Bash on Windows and in the CI images.
#
# Classified agent-facing, Task #1135 — run by a role before its handoff; CI
# runs each check as its own job and never this script.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LAYER_ROLES="$SCRIPT_DIR/layer-roles.cjs"
if [ ! -f "$LAYER_ROLES" ]; then
  echo "ERROR: $LAYER_ROLES is missing; the manifests cannot be read" >&2
  exit 2
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
LIST="$WORK/checks.tsv"

# Captured to a file first: the exit status of the reader must reach the `if`,
# which a pipeline into the loop below would hide.
if ! node "$LAYER_ROLES" local-checks --project . > "$LIST" 2> "$WORK/err.txt"; then
  # layer-roles prefixes its own `ERROR: `; the message names the file.
  cat "$WORK/err.txt" >&2
  exit 2
fi

TAB="$(printf '\t')"
total=0
passed=0
failed=0
failed_names=""
# Read from the file, not a pipe, so the counters survive the loop; each
# command gets /dev/null as stdin so it cannot swallow the rest of the list.
while IFS= read -r line; do
  name="${line%%"$TAB"*}"
  command="${line#*"$TAB"}"
  total=$((total + 1))
  # `if` keeps `set -e` from ending the run at the first failing check.
  if sh -c "$command" < /dev/null > "$WORK/out.txt" 2>&1; then
    status=0
  else
    status=$?
  fi
  if [ "$status" -eq 0 ]; then
    passed=$((passed + 1))
    printf 'ok   %s\n' "$name"
  else
    failed=$((failed + 1))
    failed_names="${failed_names:+$failed_names, }$name"
    cat "$WORK/out.txt"
    printf 'FAIL %s (exit %s)\n' "$name" "$status"
  fi
done < "$LIST"

if [ "$failed" -eq 0 ]; then
  printf 'layer-checks: OK (%s/%s checks passed)\n' "$passed" "$total"
  exit 0
fi
printf 'layer-checks: FAILED (%s of %s: %s)\n' "$failed" "$total" "$failed_names"
exit 1
