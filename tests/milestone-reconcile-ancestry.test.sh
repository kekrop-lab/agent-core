#!/bin/sh
# ---------------------------------------------------------------------------
# Regression oracle for #598 (fix proposed in #594): tooling/milestone-
# reconcile.sh's own local ancestry preflight — --previous-tag must resolve
# to an ancestor of --release-ref, checked with `git merge-base
# --is-ancestor` BEFORE the first network call, so a stale local tag can
# never silently widen the whole reconciliation range the way it did on the
# live v2.3.0 step-8 run (a stale local v2.2.1 turned a 23-commit range into
# 1973 commits and produced ~470 false "merged but unmilestoned" entries —
# see #594).
#
# There was no oracle for this shell script at all before this file
# (tests/milestone-reconcile-outcome.test.sh drives the .cjs classifier
# directly and never touches the script itself). Same technique
# tests/milestone-reconcile-adoption-state.test.sh already uses ("Part 2" of
# tests/merge-gate-legs.test.sh's own pattern): runs the REAL
# tooling/milestone-reconcile.sh (`sh`, a real subprocess, never sourced or
# re-implemented) with a fake `curl` placed first on PATH that logs every
# invocation it sees — never a real network call, never a real GitLab.
# UNLIKE that sibling test, this one also needs a REAL scratch git
# repository, since the assertion under test IS commit ancestry: built with
# `git init` under `mktemp -d`, deliberately OUTSIDE this repository's own
# working tree, never a fixture checked into version control.
#
# Cases:
#   1. NON-ANCESTOR (the defect itself): --previous-tag names a tag on an
#      orphan commit (`git checkout --orphan`) — unreachable from
#      --release-ref by construction, the measured #594 shape ("create a
#      commit off the release line, tag it, leave it unreachable from the
#      release ref"). Asserts: exit non-zero, the refusal text names both
#      resolved SHAs, names the remedy verbatim (`git fetch --tags --force`)
#      with the one-clause reason (`git fetch --prune` alone never updates an
#      already-existing local tag) — AND the fake-curl log is EMPTY. This
#      last assertion is the load-bearing one: "before the first network
#      call" is half of what the fix claims, and an oracle that only checked
#      the refusal TEXT could pass even if the check ran after
#      `mktemp -d`/`curl_auth()` were already wired up.
#   2. ANCESTOR (ordinary case — the check must not over-refuse): an ordinary
#      tag on the release line. Asserts: execution reaches the first curl
#      call — the fake-curl log is non-empty. This case exists so case 1
#      cannot pass by refusing everything; the script's own further
#      behaviour past this preflight (GraphQL/REST responses the stub does
#      not fully emulate) is deliberately out of scope for this file.
#
# Picked up by NO shared CI glob (this is not a tests/mcp-gitlab-*.test.sh
# file) — wired as its own named job in .gitlab-ci.yml, in the same commit,
# per coder/project_patterns.md's own "wire the job yourself" rule.
#
# Usage: sh tests/milestone-reconcile-ancestry.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero. Needs git (the scratch fixture repo) — already
# present on agent-core-ci:1 (Dockerfile.ci); no curl needed (it is stubbed),
# no node needed (neither case here reaches milestone-reconcile-outcome.cjs).
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-PROV-11 (the local ancestry preflight before any network call)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET="$REPO_ROOT/tooling/milestone-reconcile.sh"

[ -f "$TARGET" ] || { echo "ERROR: target script not found at $TARGET" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required (the fixture is a real scratch git repository)" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

assert_contains() {
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  fail "$1" "expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    /')"
}

# --- Fixture: a scratch git repository, OUTSIDE the working tree -----------
# mktemp -d already resolves outside this repository's own working tree (a
# system temp directory), so no further isolation step is needed — the same
# discipline field-notes.md §13 prescribes for an ad-hoc manual run, applied
# here to a committed test's own fixture.
REPO_DIR="$WORK_DIR/scratch-repo"
mkdir -p "$REPO_DIR"
git -C "$REPO_DIR" init -q
git -C "$REPO_DIR" config user.email "test@example.invalid"
git -C "$REPO_DIR" config user.name "Test Fixture"
git -C "$REPO_DIR" checkout -q -b main
git -C "$REPO_DIR" commit -q --allow-empty -m "commit A (ancestor of the release ref)"
git -C "$REPO_DIR" tag v1.0.0
git -C "$REPO_DIR" commit -q --allow-empty -m "commit B (the release ref)"
# The orphan tag: a commit sharing NO history with 'main' at all — the
# measured #594 shape ("create a commit off the release line, tag it, leave
# it unreachable from the release ref").
git -C "$REPO_DIR" checkout -q --orphan orphan-line
git -C "$REPO_DIR" commit -q --allow-empty -m "orphan commit (unreachable from main)"
git -C "$REPO_DIR" tag stale-tag
git -C "$REPO_DIR" checkout -q main

RELEASE_REF_SHA="$(git -C "$REPO_DIR" rev-parse main)"
STALE_TAG_SHA="$(git -C "$REPO_DIR" rev-parse stale-tag)"

# --- Fake curl: never a real network call -----------------------------------
# Logs every URL it is called with to $FAKE_LOG_FILE before doing anything
# else — the load-bearing property case 1 checks (an empty log proves ZERO
# calls were made, not merely that none succeeded). Responses are otherwise
# minimal/generic: neither case in this file depends on the target script's
# own behaviour past the ancestry preflight succeeding end to end.
STUB_BIN_DIR="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN_DIR"
cat > "$STUB_BIN_DIR/curl" <<'STUB'
#!/bin/sh
set -eu
OUT_FILE=""
URL=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT_FILE="$2"; shift 2 ;;
    -D) shift 2 ;;
    -w) shift 2 ;;
    -K) shift 2 ;;
    -sS) shift ;;
    -G) shift ;;
    --data-binary) shift 2 ;;
    --data-urlencode) shift 2 ;;
    *) URL="$1"; shift ;;
  esac
done
# Drain the "-K -" config piped on stdin (the real call's header lines) —
# not consulted, there is no real server to authenticate to.
cat >/dev/null
[ -z "${FAKE_LOG_FILE:-}" ] || echo "$URL" >> "$FAKE_LOG_FILE"
[ -z "$OUT_FILE" ] || printf '{}' > "$OUT_FILE"
printf '200'
STUB
chmod +x "$STUB_BIN_DIR/curl"

# run_target <previous-tag>
# Runs the REAL milestone-reconcile.sh (--host is a dummy value, never
# reaching a real host thanks to the stub curl above) against the scratch
# repo above, with --release-ref pinned to 'main'. Stashes rc/output/
# request-log in TARGET_RC / TARGET_OUTPUT / TARGET_LOG.
run_target() {
  RT_PREV_TAG="$1"
  RT_LOG_FILE="$WORK_DIR/log-$RANDOM_COUNTER.txt"
  RANDOM_COUNTER=$((RANDOM_COUNTER + 1))
  : > "$RT_LOG_FILE"
  set +e
  TARGET_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" \
    FAKE_LOG_FILE="$RT_LOG_FILE" \
    GITLAB_TOKEN="test-stub-token" \
    sh "$TARGET" --host "http://fake-gitlab.invalid" --project "faketest" \
      --milestone "v9.9.9" --previous-tag "$RT_PREV_TAG" --release-ref "main" \
      --repo "$REPO_DIR" 2>&1)"
  TARGET_RC=$?
  set -e
  TARGET_LOG="$(cat "$RT_LOG_FILE")"
}
RANDOM_COUNTER=0

# ===== Case 1: non-ancestor (the #594 defect itself) ========================
run_target "stale-tag"
if [ "$TARGET_RC" -eq 0 ]; then
  fail "case1-exit-nonzero" "expected a non-zero exit for a non-ancestor --previous-tag, got 0:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case1-names-not-an-ancestor" "$TARGET_OUTPUT" "is not an ancestor of"
assert_contains "case1-names-previous-tag-sha" "$TARGET_OUTPUT" "$STALE_TAG_SHA"
assert_contains "case1-names-release-ref-sha" "$TARGET_OUTPUT" "$RELEASE_REF_SHA"
assert_contains "case1-names-remedy" "$TARGET_OUTPUT" "git fetch --tags --force"
assert_contains "case1-names-remedy-reason" "$TARGET_OUTPUT" "git fetch --prune"
if [ -n "$TARGET_LOG" ]; then
  fail "case1-zero-network-calls" "expected the fake-curl log to be EMPTY (zero network calls before the refusal), got:
$(printf '%s\n' "$TARGET_LOG" | sed 's/^/    /')"
fi

# ===== Case 2: ancestor (ordinary case — must not over-refuse) ==============
run_target "v1.0.0"
if [ -z "$TARGET_LOG" ]; then
  fail "case2-reaches-first-curl-call" "expected the fake-curl log to be NON-empty (execution reached the first network call), got empty. Script output:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT failing case(s)" >&2
  exit 1
fi

echo "OK: milestone-reconcile.sh's local ancestry preflight refuses a non-ancestor --previous-tag before any network call, naming both resolved SHAs and the 'git fetch --tags --force' remedy [#594], and an ordinary ancestor tag still reaches the first network call [#598]"
