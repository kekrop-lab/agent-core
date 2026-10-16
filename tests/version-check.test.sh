#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/version-check.cjs's cache + background-refresh
# behaviour (Task #637, Issue #635): the hook's own `git ls-remote` is
# normally the session's coldest network call and routinely exceeds its 5s
# budget — exactly when it should warn. This file drives the REAL hook script
# under `node` end to end, never a reimplementation of its logic, against a
# fake `git` on PATH first — no real network call, no real GitLab, no token.
#
# The fake `git` (written once below, to $STUB_BIN_DIR/git) understands only
# `git ls-remote --tags <url>` and is driven entirely by environment
# variables the test sets per case:
#   VERSION_CHECK_TEST_GIT_MODE   "success" | "fail" | "timeout", or
#                                 "<N>:<mode>" — behave as "fail" for the
#                                 first N-1 invocations (tracked in a
#                                 per-case call-count file) and as <mode> from
#                                 the Nth invocation onward. This is what lets
#                                 the background-refresh case (below) make the
#                                 hook's own live call fail while the
#                                 detached background retry succeeds.
#   VERSION_CHECK_TEST_GIT_TAGS   space-separated vX.Y.Z tags to answer with
#                                 on a "success" call.
#   VERSION_CHECK_TEST_GIT_SLEEP  seconds to sleep before exiting 0, for
#                                 "timeout" mode.
#   VERSION_CHECK_TEST_STATE_DIR  a fresh, per-case scratch directory holding
#                                 the shim's own call-count/call-log files —
#                                 never shared across cases, so one case's
#                                 background refresh can never be mistaken for
#                                 another's.
#
# The hook itself is driven with CLAUDE_PROJECT_DIR pointed at a throwaway
# per-case project directory (a fixture .claude/instructions.yml, and
# sometimes a pre-seeded .claude/version-check-cache.json) and, for the
# timeout case only, VERSION_CHECK_TEST_LS_REMOTE_TIMEOUT_MS — the hook's own
# documented test-only override of its live-lookup budget (see that file's
# own header), used here purely to keep the timeout case fast rather than
# waiting out the real 5s default.
#
# Cases (the Task's own "at minimum" list):
#   1. live success, pin behind         -> warns (no cache marker), cache
#      written with source/latest/checkedAt.
#   2. live success, pin current        -> silent, cache still written.
#   3. live failure, behind cache (same source) -> warns, marked cached and
#      dated.
#   4. live timeout, behind cache       -> warns from cache, AND the hook's
#      own wall-clock time stays close to the (overridden) budget, never
#      anywhere near the shim's full sleep duration.
#   5. live failure, no cache / corrupt cache / cache for another source ->
#      silent, exit 0 in every one of the three sub-cases.
#   6. background refresh: live call fails, the detached background retry
#      (the shim's own second invocation) succeeds -> the cache is written
#      with the fresh tag within a bounded poll, proving the refresh actually
#      ran and actually wrote, without the hook itself ever waiting for it.
#   7. (rework round 1) writeCacheAtomic()'s own renameSync() fails (forced by
#      pre-creating the final cache path as a directory) -> the hook still
#      exits 0 and leaves no stray *.tmp file behind.
#
# Usage: sh tests/version-check.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TOOL-HOOKS-20 (warns when behind, caches a successful lookup)
#   TOOL-HOOKS-21 (answers from a same-source cache on failure or timeout)
#   TOOL-HOOKS-22 (background refresh and a failed cache write)

# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET_SCRIPT="$REPO_ROOT/tooling/hooks/version-check.cjs"

[ -f "$TARGET_SCRIPT" ] || { echo "ERROR: target script not found at $TARGET_SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/version-check-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

assert_contains() {
  LABEL="$1"; NEEDLE="$2"; HAYSTACK="$3"
  case "$HAYSTACK" in
    *"$NEEDLE"*) return 0 ;;
  esac
  fail "$LABEL" "expected output to contain \"$NEEDLE\" — got: $HAYSTACK"
}

assert_not_contains() {
  LABEL="$1"; NEEDLE="$2"; HAYSTACK="$3"
  case "$HAYSTACK" in
    *"$NEEDLE"*) fail "$LABEL" "expected output NOT to contain \"$NEEDLE\" — got: $HAYSTACK" ;;
  esac
}

assert_eq() {
  LABEL="$1"; EXPECTED="$2"; GOT="$3"
  [ "$GOT" = "$EXPECTED" ] && return 0
  fail "$LABEL" "expected \"$EXPECTED\", got \"$GOT\""
}

# ===========================================================================
# Fake `git`: the only network-shaped thing this file ever touches. See the
# header above for the env-var contract it reads on every invocation.
# ===========================================================================
STUB_BIN_DIR="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN_DIR"
cat > "$STUB_BIN_DIR/git" <<'STUB'
#!/bin/sh
# Fake git for version-check.test.sh — see that file's own header for the
# env-var contract this reads. Only ever invoked as: git ls-remote --tags <url>
set -eu
if [ "${1:-}" != "ls-remote" ]; then
  echo "fake git: unsupported invocation: $*" >&2
  exit 1
fi
STATE_DIR="${VERSION_CHECK_TEST_STATE_DIR:?VERSION_CHECK_TEST_STATE_DIR not set}"
COUNT_FILE="$STATE_DIR/git-call-count"
N=$(( $(cat "$COUNT_FILE" 2>/dev/null || echo 0) + 1 ))
printf '%s' "$N" > "$COUNT_FILE"

MODE="${VERSION_CHECK_TEST_GIT_MODE:-success}"
case "$MODE" in
  *:*)
    THRESHOLD="${MODE%%:*}"
    REAL_MODE="${MODE#*:}"
    if [ "$N" -ge "$THRESHOLD" ]; then MODE="$REAL_MODE"; else MODE="fail"; fi
    ;;
esac

case "$MODE" in
  fail)
    exit 1
    ;;
  timeout)
    sleep "${VERSION_CHECK_TEST_GIT_SLEEP:-5}"
    exit 0
    ;;
  success)
    for t in ${VERSION_CHECK_TEST_GIT_TAGS:-v1.0.0}; do
      printf 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef\trefs/tags/%s\n' "$t"
    done
    exit 0
    ;;
  *)
    echo "fake git: unknown VERSION_CHECK_TEST_GIT_MODE=$MODE" >&2
    exit 1
    ;;
esac
STUB
chmod +x "$STUB_BIN_DIR/git"

# Windows host (Git Bash): the hook runs `spawnSync('git', ...)` without a
# shell, and node/libuv there only resolves `git` to a real `git.exe`/`git.com`
# on PATH — it never runs an extensionless shell script (nor a `git.cmd`), so
# the real git would run and the fake would never be invoked (Task #877). The
# hook is correct (it must run the real git); only this fixture is non-portable.
# Fix: a copy of node itself named git.exe, whose preload module (below) hands
# the call to the unchanged sh fake. The preload is a no-op unless the running
# binary is named git.exe, so the hook's own `node` (and its background-refresh
# child) is untouched even though NODE_OPTIONS reaches them too.
VC_NODE_OPTIONS="${NODE_OPTIONS:-}"
VC_FAKE_GIT_PATH="$STUB_BIN_DIR/git"
case "$(uname -s 2>/dev/null)" in
  MINGW*|MSYS*|CYGWIN*)
    command -v cygpath >/dev/null 2>&1 || { echo "ERROR: cygpath not found on a Windows host" >&2; exit 1; }
    NODE_EXE="$(node -p 'process.execPath')"
    cp "$NODE_EXE" "$STUB_BIN_DIR/git.exe"
    cat > "$STUB_BIN_DIR/git-shim.cjs" <<'SHIM'
'use strict';
const path = require('path');
if (path.basename(process.execPath).toLowerCase() === 'git.exe') {
  const { spawnSync } = require('child_process');
  // argv[0] is node, argv[1] the bogus "script" (the git subcommand), so the
  // real git arguments start at the subcommand itself.
  const r = spawnSync('sh', [process.env.VERSION_CHECK_TEST_FAKE_GIT, process.argv[1] && path.basename(process.argv[1]), ...process.argv.slice(2)],
    { stdio: 'inherit' });
  process.exit(r.status === null ? 1 : r.status);
}
SHIM
    VC_NODE_OPTIONS="$VC_NODE_OPTIONS --require=$(cygpath -m "$STUB_BIN_DIR/git-shim.cjs")"
    VC_FAKE_GIT_PATH="$(cygpath -m "$STUB_BIN_DIR/git")"
    ;;
esac

# make_project <name> <pinned-tag> <source-url>
# A throwaway project directory carrying just enough of a real consumer's
# .claude/instructions.yml for parseManifest() to find a tag + source — the
# same '#'-comment shape tooling/sync-instructions.sh writes. Echoes the new
# project dir's absolute path.
make_project() {
  P="$WORK_DIR/proj-$1-$(($$ + RANDOM_COUNTER))"
  RANDOM_COUNTER=$((RANDOM_COUNTER + 1))
  mkdir -p "$P/.claude"
  {
    echo "# tag: $2"
    echo "# source: $3"
  } > "$P/.claude/instructions.yml"
  printf '%s' "$P"
}
RANDOM_COUNTER=0

CACHE_REL=".claude/version-check-cache.json"
SOURCE_A="https://example.invalid/agent-core/instructions.git"
SOURCE_B="https://example.invalid/some-other-repo.git"

# seed_cache <project-dir> <source> <latest> <checkedAt>
seed_cache() {
  printf '{"source":"%s","latest":"%s","checkedAt":"%s"}\n' "$2" "$3" "$4" > "$1/$CACHE_REL"
}

# run_hook <project-dir> <git-mode> <git-tags> <state-dir> [<git-sleep>] [<timeout-ms>]
# Runs the REAL hook under `node`, PATH-shadowed by the fake git above. Sets
# HOOK_RC / HOOK_OUTPUT. Never lets a hook failure abort the whole test file
# (set +e/-e bracketing), same discipline every sibling oracle in this
# directory uses.
run_hook() {
  RH_PROJECT="$1"; RH_MODE="$2"; RH_TAGS="$3"; RH_STATE="$4"
  RH_SLEEP="${5:-}"; RH_TIMEOUT="${6:-}"
  mkdir -p "$RH_STATE"
  set +e
  HOOK_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" \
    NODE_OPTIONS="$VC_NODE_OPTIONS" \
    VERSION_CHECK_TEST_FAKE_GIT="$VC_FAKE_GIT_PATH" \
    CLAUDE_PROJECT_DIR="$RH_PROJECT" \
    VERSION_CHECK_TEST_STATE_DIR="$RH_STATE" \
    VERSION_CHECK_TEST_GIT_MODE="$RH_MODE" \
    VERSION_CHECK_TEST_GIT_TAGS="$RH_TAGS" \
    VERSION_CHECK_TEST_GIT_SLEEP="$RH_SLEEP" \
    VERSION_CHECK_TEST_LS_REMOTE_TIMEOUT_MS="$RH_TIMEOUT" \
    node "$TARGET_SCRIPT" 2>&1)"
  HOOK_RC=$?
  set -e
}

# poll_file_contains <file> <needle> <max-seconds>
# Polls once a second, up to <max-seconds>, for <file> to exist AND contain
# <needle>. Returns 0 as soon as it does, 1 once the budget is exhausted —
# the bounded-poll idiom the background-refresh case needs, since the
# detached refresh's own completion time is never synchronous with run_hook
# returning.
poll_file_contains() {
  PF_FILE="$1"; PF_NEEDLE="$2"; PF_MAX="$3"; PF_I=0
  while [ "$PF_I" -lt "$PF_MAX" ]; do
    if [ -f "$PF_FILE" ] && grep -qF "$PF_NEEDLE" "$PF_FILE" 2>/dev/null; then
      return 0
    fi
    PF_I=$((PF_I + 1))
    sleep 1
  done
  [ -f "$PF_FILE" ] && grep -qF "$PF_NEEDLE" "$PF_FILE" 2>/dev/null
}

# === Case 1: live success, pin behind -> warns, cache written ==============
P1="$(make_project c1 v1.0.0 "$SOURCE_A")"
S1="$WORK_DIR/state-c1"
run_hook "$P1" success "v1.0.0 v2.0.0" "$S1"
assert_eq "live success/behind: exits 0" "0" "$HOOK_RC"
assert_contains "live success/behind: warns with pinned+latest" \
  "WARN agent-core: pinned v1.0.0, latest v2.0.0" "$HOOK_OUTPUT"
assert_not_contains "live success/behind: no cache marker on a live answer" \
  "(cached," "$HOOK_OUTPUT"
[ -f "$P1/$CACHE_REL" ] || fail "live success/behind: cache file must exist" "missing $P1/$CACHE_REL"
CACHE1="$(cat "$P1/$CACHE_REL" 2>/dev/null || echo '')"
assert_contains "live success/behind: cache carries the resolved source" "\"source\":\"$SOURCE_A\"" "$CACHE1"
assert_contains "live success/behind: cache carries the resolved latest" "\"latest\":\"v2.0.0\"" "$CACHE1"
assert_contains "live success/behind: cache carries a checkedAt field" "\"checkedAt\":\"" "$CACHE1"

# === Case 2: live success, pin current -> silent, cache still written ======
P2="$(make_project c2 v2.0.0 "$SOURCE_A")"
S2="$WORK_DIR/state-c2"
run_hook "$P2" success "v1.0.0 v2.0.0" "$S2"
assert_eq "live success/current: exits 0" "0" "$HOOK_RC"
assert_not_contains "live success/current: silent" "WARN" "$HOOK_OUTPUT"
[ -f "$P2/$CACHE_REL" ] || fail "live success/current: cache file must exist even when silent" "missing $P2/$CACHE_REL"
assert_contains "live success/current: cache carries the resolved latest" \
  "\"latest\":\"v2.0.0\"" "$(cat "$P2/$CACHE_REL" 2>/dev/null || echo '')"

# === Case 3: live failure, behind cache (same source) -> warns, cached+dated
P3="$(make_project c3 v1.0.0 "$SOURCE_A")"
S3="$WORK_DIR/state-c3"
seed_cache "$P3" "$SOURCE_A" "v3.0.0" "2020-01-02T03:04:05.000Z"
run_hook "$P3" fail "" "$S3"
assert_eq "live failure/cached behind: exits 0" "0" "$HOOK_RC"
assert_contains "live failure/cached behind: warns with pinned+cached latest" \
  "WARN agent-core: pinned v1.0.0, latest v3.0.0" "$HOOK_OUTPUT"
assert_contains "live failure/cached behind: marked as cached with its date" \
  "(cached, checked 2020-01-02)" "$HOOK_OUTPUT"

# === Case 4: live timeout, behind cache -> warns from cache, wall time bound
P4="$(make_project c4 v1.0.0 "$SOURCE_A")"
S4="$WORK_DIR/state-c4"
seed_cache "$P4" "$SOURCE_A" "v3.0.0" "2021-06-07T00:00:00.000Z"
T4_START="$(date +%s)"
run_hook "$P4" timeout "" "$S4" 5 1000
T4_ELAPSED=$(($(date +%s) - T4_START))
assert_eq "live timeout/cached behind: exits 0" "0" "$HOOK_RC"
assert_contains "live timeout/cached behind: warns from cache" \
  "WARN agent-core: pinned v1.0.0, latest v3.0.0 (cached, checked 2021-06-07)" "$HOOK_OUTPUT"
if [ "$T4_ELAPSED" -gt 3 ]; then
  fail "live timeout/cached behind: hook wall time stays near the overridden budget" \
    "expected well under the shim's 5s sleep (budget 1000ms), took ${T4_ELAPSED}s"
fi

# === Case 5: live failure, no usable cache -> silent, exit 0 (3 sub-cases) =
P5A="$(make_project c5a v1.0.0 "$SOURCE_A")"
S5A="$WORK_DIR/state-c5a"
run_hook "$P5A" fail "" "$S5A"
assert_eq "live failure/no cache at all: exits 0" "0" "$HOOK_RC"
assert_not_contains "live failure/no cache at all: silent" "WARN" "$HOOK_OUTPUT"

P5B="$(make_project c5b v1.0.0 "$SOURCE_A")"
S5B="$WORK_DIR/state-c5b"
echo 'not valid json{{{' > "$P5B/$CACHE_REL"
run_hook "$P5B" fail "" "$S5B"
assert_eq "live failure/corrupt cache: exits 0" "0" "$HOOK_RC"
assert_not_contains "live failure/corrupt cache: silent" "WARN" "$HOOK_OUTPUT"

P5C="$(make_project c5c v1.0.0 "$SOURCE_A")"
S5C="$WORK_DIR/state-c5c"
seed_cache "$P5C" "$SOURCE_B" "v9.0.0" "2022-01-01T00:00:00.000Z"
run_hook "$P5C" fail "" "$S5C"
assert_eq "live failure/cache for another source: exits 0" "0" "$HOOK_RC"
assert_not_contains "live failure/cache for another source: silent" "WARN" "$HOOK_OUTPUT"

# === Case 6: background refresh — live fails, background succeeds =========
P6="$(make_project c6 v1.0.0 "$SOURCE_A")"
S6="$WORK_DIR/state-c6"
run_hook "$P6" "2:success" "v4.0.0" "$S6"
assert_eq "background refresh: the hook's own live call still exits 0" "0" "$HOOK_RC"
if ! poll_file_contains "$P6/$CACHE_REL" "\"latest\":\"v4.0.0\"" 10; then
  fail "background refresh: cache must carry the fresh tag from the background retry" \
    "cache at $P6/$CACHE_REL never showed v4.0.0 within the poll budget: $(cat "$P6/$CACHE_REL" 2>/dev/null || echo '<missing>')"
fi
CALLS6="$(cat "$S6/git-call-count" 2>/dev/null || echo 0)"
if [ "$CALLS6" -lt 2 ]; then
  fail "background refresh: fake git must have been invoked at least twice (live + background)" \
    "call count was $CALLS6"
fi

# === Case 7 (rework round 1, the Architect's own blocking finding): a
# writeCacheAtomic() rename failure must never leave a stray *.tmp behind,
# and the hook must still exit 0. Forced portably by pre-creating the FINAL
# cache path as a DIRECTORY: POSIX rename(2) refuses to rename a regular
# file onto an existing directory (EISDIR) — exactly the renameSync() failure
# writeFileSync()'s own success needs to trigger the cleanup path, without
# touching the hook's own code at all. =====================================
P7="$(make_project c7 v1.0.0 "$SOURCE_A")"
S7="$WORK_DIR/state-c7"
mkdir -p "$P7/$CACHE_REL"
run_hook "$P7" success "v1.0.0 v2.0.0" "$S7"
assert_eq "rename failure: hook still exits 0" "0" "$HOOK_RC"
[ -d "$P7/$CACHE_REL" ] || fail "rename failure: the pre-existing directory at the cache path must survive untouched" \
  "$P7/$CACHE_REL is no longer a directory"
TMP_LEFTOVER="$(find "$P7/.claude" -maxdepth 1 -name '.version-check-cache.json.*.tmp' 2>/dev/null || true)"
if [ -n "$TMP_LEFTOVER" ]; then
  fail "rename failure: no leftover .tmp file must remain" "found: $TMP_LEFTOVER"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all version-check.test.sh table-driven cases passed (live success behind/current writes the cache, live failure warns from a same-source cache with its own cached+dated marker, a live timeout stays bounded to its own overridden budget while still warning from cache, no-cache/corrupt-cache/wrong-source-cache all degrade to silence, a failed live lookup's own detached background refresh writes a fresh cache within a bounded poll, and a forced writeCacheAtomic() rename failure still exits 0 and leaves no stray *.tmp file)"
