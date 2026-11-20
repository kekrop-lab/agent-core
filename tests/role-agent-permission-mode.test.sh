#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for Task #1104: every role agent definition this repository ships declares
# `permissionMode: bypassPermissions` in its YAML frontmatter, so a dispatched role sub-agent does not
# stop on a permission prompt in an unattended run. The definitions are the generated core/agents/<role>.md
# and the agent file of every layer role (stack/<layer>/roles/<role>/agent.md).
#
# Runs the check over the real tree, then over a scratch copy with one definition mutated (the line
# dropped, a different mode, the line moved out of the frontmatter): each must fail.
#
# Lives at the repo root, outside every vendored layer; picked up by the tests-core CI job.
# Needs: sh. No node, no network, no token.
#
# Usage: sh tests/role-agent-permission-mode.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise every failed case is listed, exit non-zero.
#
# Docs facts (docs/vendoring/) checked here:
#   VEN-CORE-10 - every role agent definition declares permissionMode: bypassPermissions in its frontmatter
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/role-agent-permission-mode-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
  - $1"; }

# defs <root> - every role agent definition under <root>, one path per line.
defs() {
  for f in "$1"/core/agents/*.md "$1"/stack/*/roles/*/agent.md; do
    if [ -f "$f" ]; then printf '%s\n' "$f"; fi
  done
}

# frontmatter <file> - the lines between the first two `---` fences, CR stripped.
frontmatter() {
  tr -d '\r' < "$1" | awk 'NR == 1 { if ($0 != "---") exit; next } /^---$/ { exit } { print }'
}

# check <root> - prints one line per definition lacking the key; succeeds when none lacks it and at least one exists.
check() {
  n=0
  bad=0
  for f in $(defs "$1"); do
    n=$((n + 1))
    if ! frontmatter "$f" | grep -qx 'permissionMode: bypassPermissions'; then
      printf 'missing in the frontmatter: %s\n' "${f#"$1"/}"
      bad=$((bad + 1))
    fi
  done
  if [ "$n" -eq 0 ]; then echo "no role agent definition found under $1"; return 1; fi
  [ "$bad" -eq 0 ]
}

# Real tree: the six core roles plus every layer role are covered and all carry the line.
OUT="$(check "$REPO_ROOT" 2>&1)" || fail "real tree: $OUT"
COUNT="$(defs "$REPO_ROOT" | wc -l | tr -d ' ')"
[ "$COUNT" -ge 9 ] || fail "real tree: expected at least 9 role agent definitions (6 core + layer roles), found $COUNT"

# mutate_case <label> <relative path> <sed script> - a scratch copy with one definition mutated must be reported.
mutate_case() {
  rm -rf "$WORK_DIR/copy"
  mkdir -p "$WORK_DIR/copy/core" "$WORK_DIR/copy/stack"
  cp -R "$REPO_ROOT/core/agents" "$WORK_DIR/copy/core/agents"
  for d in "$REPO_ROOT"/stack/*/roles; do
    if [ -d "$d" ]; then
      layer="${d%/roles}"
      mkdir -p "$WORK_DIR/copy/stack/${layer##*/}"
      cp -R "$d" "$WORK_DIR/copy/stack/${layer##*/}/roles"
    fi
  done
  sed -i "$3" "$WORK_DIR/copy/$2"
  if check "$WORK_DIR/copy" >/dev/null 2>&1; then
    fail "mutation not detected: $1"
  fi
}
mutate_case "core agent without the line" core/agents/coder.md '/^permissionMode:/d'
mutate_case "layer agent without the line" stack/ui/roles/designer/agent.md '/^permissionMode:/d'
mutate_case "a different mode" core/agents/qa.md 's/^permissionMode: .*/permissionMode: default/'
# The line only counts inside the frontmatter: one in the body must not satisfy the check.
mutate_case "the line moved into the body" core/agents/runner.md '/^permissionMode:/d;$a\
permissionMode: bypassPermissions'

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAIL: role-agent-permission-mode oracle:$FAILURES" >&2
  exit 1
fi
echo "OK: role-agent-permission-mode oracle passed"
