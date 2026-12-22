#!/bin/bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# End to end: one small React consumer, bootstrapped with the REAL bootstrap.sh and `--layers core,tooling,stack/react`
# twice, with its application in the repository root and in app/ (`.claude/project-layout.json`).
#
#   UI-RCT-69  bootstrap adds stack/ui-web and stack/ui by itself; the local checks, run as bootstrap.sh delivers them, pass
#              with equal lines; a violation planted at the same place is reported in both (tests/lib/react-e2e.cjs)
#   UI-RCT-70  the drift guard is green right after bootstrap.sh in both layouts
#
# Only the first sync names `--layers`: a later sync with the short list would be refused, since the manifest then holds the
# required layers. The two bootstraps run in parallel. `--tag HEAD` reads the COMMITTED tree. Picked up by
# scripts/ci-test-groups/coreutils.list. Needs bash, git, node and sha256sum on PATH; no network.
#
# Usage: bash tests/react-e2e.test.sh
# Exit: 0 and an OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
E2E="$SCRIPT_DIR/lib/react-e2e.cjs"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }

# The same directory name in both layouts: the seeded CLAUDE.md names the target directory.
ROOT_T="$WORK_DIR/r/consumer"
APP_T="$WORK_DIR/a/consumer"
for t in "$ROOT_T" "$APP_T"; do
  mkdir -p "$t"
  git -C "$t" -c init.defaultBranch=main init -q
  git -C "$t" config core.autocrlf false
done
node "$E2E" write "$ROOT_T" root
node "$E2E" write "$APP_T" app

sync_one() { # <target> <log>
  bash "$BOOTSTRAP_SH" --target "$1" --layers "core,tooling,stack/react" --tag HEAD --source "$REPO_ROOT" > "$2" 2>&1
}

sync_one "$ROOT_T" "$WORK_DIR/sync-root.log" &
root_pid=$!
sync_one "$APP_T" "$WORK_DIR/sync-app.log" &
app_pid=$!
root_rc=0
app_rc=0
wait "$root_pid" || root_rc=$?
wait "$app_pid" || app_rc=$?
if [ "$root_rc" -ne 0 ] || [ "$app_rc" -ne 0 ]; then
  echo "ERROR: bootstrap.sh failed: root exit $root_rc, app exit $app_rc" >&2
  tail -n 20 "$WORK_DIR/sync-root.log" "$WORK_DIR/sync-app.log" >&2
  exit 1
fi

for t in "$ROOT_T" "$APP_T"; do
  git -C "$t" add -A >/dev/null 2>&1
  for layer in ui ui-web react; do
    [ -f "$t/.claude/stack/$layer/index.md" ] || fail "UI-RCT-69 stack/$layer is vendored by the bootstrap ($t)" "no .claude/stack/$layer/index.md"
  done
  rc=0
  out="$(cd "$t" && sh .claude/tooling/instructions-drift.sh 2>&1)" || rc=$?
  [ "$rc" = 0 ] || fail "UI-RCT-70 the drift guard is green after bootstrap ($t)" "exit $rc: $(printf '%s' "$out" | tail -n 15)"
done

if ! node "$E2E" compare "$ROOT_T" "$APP_T"; then fail "UI-RCT-69 the local checks of both layouts" "see the cases above"; fi

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s case(s) failed:%s\n' "$FAIL_COUNT" "$FAILURES" >&2
  exit 1
fi
echo "OK: a React consumer bootstrapped with core,tooling,stack/react passes its local checks in the repository root and in app/, reports the planted violations in both and has a green drift guard (UI-RCT-69, UI-RCT-70)"
