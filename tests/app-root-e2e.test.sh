#!/bin/bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# End to end: one web and Angular consumer, bootstrapped with the REAL bootstrap.sh twice, with its application in the
# repository root and in app/ (`.claude/project-layout.json`) next to a folder that is not part of the application.
#
#   TOOL-ROOT-46  the local checks, run as bootstrap.sh delivers them, print equal lines and exit with equal codes; a planted
#                 violation is reported in both, nothing of the folder beside the application (tests/lib/app-root-e2e.cjs)
#   TOOL-ROOT-47  the drift guard is green right after bootstrap.sh, red once appRoot changes without a sync, and green
#                 again after a sync at the same tag
#   TOOL-ROOT-2   bootstrap.sh and the checks create no layout file in the root layout
#
# The two bootstraps of each step run in parallel. `--tag HEAD` reads the COMMITTED tree. Picked up by
# scripts/ci-test-groups/coreutils.list. Needs bash, git, node and sha256sum on PATH; no network.
#
# Usage: bash tests/app-root-e2e.test.sh
# Exit: 0 and an OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
E2E="$SCRIPT_DIR/lib/app-root-e2e.cjs"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }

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

# The first sync names the layer, and bootstrap.sh adds the ones it requires. A later sync names none, as a consumer does it: the
# set is read from the manifest, and the short list would be refused there as dropping the required layers.
LAYER_ARGS=(--layers "core,tooling,stack/angular")

sync_one() { # <target> <log>
  bash "$BOOTSTRAP_SH" --target "$1" ${LAYER_ARGS[@]+"${LAYER_ARGS[@]}"} --tag HEAD --source "$REPO_ROOT" > "$2" 2>&1
}

sync_both() { # <label>
  local root_pid app_pid root_rc=0 app_rc=0 t
  sync_one "$ROOT_T" "$WORK_DIR/sync-root.log" &
  root_pid=$!
  sync_one "$APP_T" "$WORK_DIR/sync-app.log" &
  app_pid=$!
  wait "$root_pid" || root_rc=$?
  wait "$app_pid" || app_rc=$?
  if [ "$root_rc" -ne 0 ] || [ "$app_rc" -ne 0 ]; then
    echo "ERROR: bootstrap.sh failed ($1): root exit $root_rc, app exit $app_rc" >&2
    tail -n 20 "$WORK_DIR/sync-root.log" "$WORK_DIR/sync-app.log" >&2
    exit 1
  fi
  for t in "$ROOT_T" "$APP_T"; do git -C "$t" add -A >/dev/null 2>&1; done
}

guard() { # <target>: sets RC / OUT
  RC=0
  OUT="$(cd "$1" && sh .claude/tooling/instructions-drift.sh 2>&1)" || RC=$?
}

assert_guard() { # <label> <target> <expected exit>
  guard "$2"
  [ "$RC" = "$3" ] || fail "$1" "expected exit $3, got $RC: $(printf '%s' "$OUT" | tail -n 15)"
}

sync_both "first sync"
assert_guard "TOOL-ROOT-47 the guard is green after bootstrap (repository root)" "$ROOT_T" 0
assert_guard "TOOL-ROOT-47 the guard is green after bootstrap (app/)" "$APP_T" 0

if ! node "$E2E" compare "$ROOT_T" "$APP_T"; then fail "TOOL-ROOT-46 the local checks of both layouts" "see the cases above"; fi
assert_eq "TOOL-ROOT-2 nothing created a layout file in the root layout" "no" "$([ -e "$ROOT_T/.claude/project-layout.json" ] && echo yes || echo no)"

# Each consumer changes the value: the root one names app/, the other one names the repository root.
printf '{ "appRoot": "app" }\n' > "$ROOT_T/.claude/project-layout.json"
printf '{ "appRoot": "." }\n' > "$APP_T/.claude/project-layout.json"
for t in "$ROOT_T" "$APP_T"; do
  assert_guard "TOOL-ROOT-47 a changed appRoot without a sync is red ($t)" "$t" 1
  case "$OUT" in *"# app-root:"*) ;; *) fail "TOOL-ROOT-47 the guard names the app-root line ($t)" "$(printf '%s' "$OUT" | tail -n 8)" ;; esac
done

LAYER_ARGS=()
sync_both "sync after the change"
assert_guard "TOOL-ROOT-47 a sync at the same tag is green again (repository root)" "$ROOT_T" 0
assert_guard "TOOL-ROOT-47 a sync at the same tag is green again (app/)" "$APP_T" 0

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s case(s) failed:%s\n' "$FAIL_COUNT" "$FAILURES" >&2
  exit 1
fi
echo "OK: a web and Angular consumer gives equal findings in the repository root and in app/, and the drift guard follows appRoot (TOOL-ROOT-46, TOOL-ROOT-47)"
