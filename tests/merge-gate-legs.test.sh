#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for the PURE classification logic of
# tooling/merge-gate-legs.sh — see #244 (Review of #235 / MR !268, the
# Reviewer's closing recommendation: the classification logic added there —
# access_level 0 = "No one", the user/group-scoped-entry exclusion, and
# --accept-discipline parsing — is exactly the kind of thing already covered
# table-driven for the neighboring scripts in this directory, and had no
# oracle of its own).
#
# Two techniques, each borrowed from a sibling already in this directory
# rather than invented fresh:
#   1. role_scoped_access_levels() is extracted out of the REAL script by
#      text range (the sync-instructions-layers.test.sh technique) and
#      sourced directly, so these cases run against the actual function
#      body — a change to its exclusion rule is picked up here automatically
#      on the next run, never against a hand-copied re-implementation that
#      could silently drift out of sync with it.
#   2. The access_level:0 sentinel vs. an ordinary low role level, the
#      --accept-discipline validation, and the exit-code contract are all
#      exercised by running the REAL script end-to-end (the
#      closing-keyword-guard.test.sh technique) with a stub `curl` placed
#      ahead of the real one on PATH, returning canned project/protected-branch
#      JSON bodies instead of making a real network call.
#      merge-gate-legs.sh is read-only (GET requests only), so intercepting
#      its two GET calls this way never risks a write against a real GitLab
#      instance even by accident. The --accept-discipline validation cases
#      need neither the stub nor a token at all: that validation runs before
#      the script's own GITLAB_TOKEN check, so an invalid value is rejected
#      (or a valid one accepted) before any network call would even be
#      attempted.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — the same way every sibling oracle in this directory
# is. Consumers vendor merge-gate-legs.sh itself, never this repository's
# test of it: nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow.
#
# Usage: sh tests/merge-gate-legs.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, what was fed, and what the function/script actually did) and
# exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-8 - merge-gate-legs.sh reports which merge-gate legs the host enforces
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

# A validation-only case (Part 3 below) must see a clean baseline regardless
# of whatever the ambient environment happens to export — never inherit a
# real token here by accident.
unset GITLAB_TOKEN 2>/dev/null || true

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GATE_SCRIPT="$REPO_ROOT/tooling/merge-gate-legs.sh"

[ -f "$GATE_SCRIPT" ] || { echo "ERROR: merge-gate-legs.sh not found at $GATE_SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/merge-gate-legs-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# ===========================================================================
# Part 1: role_scoped_access_levels(), extracted from the real script
# ===========================================================================

FUNC_SRC="$(sed -n '/^role_scoped_access_levels() {$/,/^}$/p' "$GATE_SCRIPT")"
[ -n "$FUNC_SRC" ] || {
  echo "ERROR: could not extract role_scoped_access_levels() from $GATE_SCRIPT — has it" >&2
  echo "       been renamed or reshaped in a way this extraction no longer matches?" >&2
  exit 1
}
FUNC_FILE="$WORK_DIR/role_scoped_access_levels.extracted.sh"
printf '%s\n' "$FUNC_SRC" > "$FUNC_FILE"
# shellcheck disable=SC1090
. "$FUNC_FILE"
command -v role_scoped_access_levels >/dev/null 2>&1 || {
  echo "ERROR: sourcing the extracted role_scoped_access_levels() did not define it" >&2
  exit 1
}

# assert_levels <label> <access-level-array-block> <expected levels, space separated, "" for none>
assert_levels() {
  RSA_LABEL="$1"
  RSA_BLOCK="$2"
  RSA_EXPECT="$(printf '%s' "$3" | tr '\n' ' ' | sed 's/ *$//')"
  RSA_ACTUAL="$(role_scoped_access_levels "$RSA_BLOCK" | tr '\n' ' ' | sed 's/ *$//')"
  if [ "$RSA_ACTUAL" = "$RSA_EXPECT" ]; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$RSA_LABEL]: expected levels [$RSA_EXPECT], got [$RSA_ACTUAL] for input: $RSA_BLOCK"
}

assert_levels "role-only entries" \
  '[{"access_level":30,"access_level_description":"Developers + Maintainers"},{"access_level":40,"access_level_description":"Maintainers"}]' \
  "30 40"

assert_levels "user-scoped entry excluded" \
  '[{"access_level":40,"user_id":7,"access_level_description":"a specific user"}]' \
  ""

assert_levels "group-scoped entry excluded" \
  '[{"access_level":40,"group_id":9,"access_level_description":"a specific group"}]' \
  ""

assert_levels "mixed: role-scoped kept, user-scoped excluded" \
  '[{"access_level":40,"access_level_description":"Maintainers"},{"access_level":40,"user_id":7,"access_level_description":"a specific user"}]' \
  "40"

assert_levels "empty list" "[]" ""

assert_levels "missing field entirely (empty block)" "" ""

# ===========================================================================
# Part 2: the real script end-to-end, GET calls intercepted by a stub curl
# ===========================================================================

STUB_BIN_DIR="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN_DIR"
cat > "$STUB_BIN_DIR/curl" <<'STUB'
#!/bin/sh
# Fake curl for merge-gate-legs.test.sh: intercepts the script's two GET
# calls (curl_auth: "curl -K - -sS -o <file> -w '%{http_code}' <url>") and
# returns the canned body named by FAKE_PROJECT_BODY_FILE or
# FAKE_BRANCH_BODY_FILE, keyed on whether the URL names
# protected_branches — never a real network call.
set -eu
OUT_FILE=""
URL=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT_FILE="$2"; shift 2 ;;
    -w) shift 2 ;;
    -K) shift 2 ;;
    -sS) shift ;;
    *) URL="$1"; shift ;;
  esac
done
# Drain the "-K -" config the real call pipes on stdin — the fake header
# line is not consulted, since there is no real server to authenticate to.
cat >/dev/null
[ -n "$OUT_FILE" ] || { echo "stub curl: no -o target given" >&2; exit 1; }
case "$URL" in
  *protected_branches*) cp "$FAKE_BRANCH_BODY_FILE" "$OUT_FILE" ;;
  *) cp "$FAKE_PROJECT_BODY_FILE" "$OUT_FILE" ;;
esac
printf '%s' "${FAKE_HTTP_CODE:-200}"
STUB
chmod +x "$STUB_BIN_DIR/curl"

# run_gate <project-json> <branch-json> <extra gate args...>
# Runs the REAL merge-gate-legs.sh (--host/--project are dummy values, never
# reaching a real host thanks to the stub curl above; --branch main is
# always passed explicitly so neither body needs its own default_branch
# field) and stashes rc/output in GATE_RC / GATE_OUTPUT.
run_gate() {
  GATE_PROJ_JSON="$1"
  GATE_BRANCH_JSON="$2"
  shift 2
  GATE_PROJ_FILE="$WORK_DIR/project.json"
  GATE_BRANCH_FILE="$WORK_DIR/branch.json"
  printf '%s' "$GATE_PROJ_JSON" > "$GATE_PROJ_FILE"
  printf '%s' "$GATE_BRANCH_JSON" > "$GATE_BRANCH_FILE"
  set +e
  GATE_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" \
    FAKE_PROJECT_BODY_FILE="$GATE_PROJ_FILE" FAKE_BRANCH_BODY_FILE="$GATE_BRANCH_FILE" \
    GITLAB_TOKEN="dummy-token" \
    sh "$GATE_SCRIPT" --host "http://fake-gitlab.invalid" --project "grp/proj" --branch main "$@" 2>&1)"
  GATE_RC=$?
  set -e
}

# assert_gate <label> <expected-rc> <substring that must appear>
assert_gate() {
  AG_LABEL="$1"
  AG_EXPECT_RC="$2"
  AG_SUBSTR="$3"
  if [ "$GATE_RC" -eq "$AG_EXPECT_RC" ] && printf '%s' "$GATE_OUTPUT" | grep -qF "$AG_SUBSTR"; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AG_LABEL]: expected rc=$AG_EXPECT_RC and output containing [$AG_SUBSTR], got rc=$GATE_RC:
$(printf '%s\n' "$GATE_OUTPUT" | sed 's/^/    /')"
}

PROJECT_ALL_ON='{"only_allow_merge_if_pipeline_succeeds":true,"only_allow_merge_if_all_discussions_are_resolved":true,"remove_source_branch_after_merge":true}'
PROJECT_ALL_OFF='{"only_allow_merge_if_pipeline_succeeds":false,"only_allow_merge_if_all_discussions_are_resolved":false,"remove_source_branch_after_merge":false}'
PROJECT_LEG1_OFF_ONLY='{"only_allow_merge_if_pipeline_succeeds":false,"only_allow_merge_if_all_discussions_are_resolved":true,"remove_source_branch_after_merge":true}'
PROJECT_LEG1_AND_LEG4_OFF='{"only_allow_merge_if_pipeline_succeeds":false,"only_allow_merge_if_all_discussions_are_resolved":true,"remove_source_branch_after_merge":false}'

BRANCH_ENFORCED='{"push_access_levels":[{"access_level":40,"access_level_description":"Maintainers"}],"merge_access_levels":[{"access_level":40,"access_level_description":"Maintainers"}]}'
BRANCH_ZERO_SENTINEL='{"push_access_levels":[{"access_level":0,"access_level_description":"No one"}],"merge_access_levels":[{"access_level":0,"access_level_description":"No one"}]}'
BRANCH_LOW_ROLE='{"push_access_levels":[{"access_level":10,"access_level_description":"Reporters"}],"merge_access_levels":[{"access_level":10,"access_level_description":"Reporters"}]}'

# --- access_level:0 ("No one") sentinel vs. an ordinary low role level -----
# Default --role-level is 30; neither case below overrides it.

run_gate "$PROJECT_ALL_ON" "$BRANCH_ZERO_SENTINEL"
assert_gate "access_level 0 is the No-one sentinel, not a hole" 0 \
  "ENFORCED - every numeric push/merge access level sits above --role-level"

run_gate "$PROJECT_ALL_ON" "$BRANCH_LOW_ROLE"
assert_gate "an ordinary low role level (10) is a hole" 1 \
  "DISCIPLINE-ONLY - at least one push or merge access level sits at or below"

# --- exit-code contract -----------------------------------------------------

run_gate "$PROJECT_ALL_ON" "$BRANCH_ENFORCED"
assert_gate "every leg enforced" 0 "SUMMARY: every leg is platform-enforced."

run_gate "$PROJECT_ALL_OFF" "$BRANCH_LOW_ROLE"
assert_gate "every leg off, none accepted - stays red" 1 \
  "SUMMARY: some legs are discipline-only - see the compensating steps above."

run_gate "$PROJECT_ALL_OFF" "$BRANCH_LOW_ROLE" --accept-discipline "1,2,3,4"
assert_gate "every leg off, all four accepted - goes green" 0 \
  "SUMMARY: some legs are discipline-only, but every one is accepted"

run_gate "$PROJECT_LEG1_OFF_ONLY" "$BRANCH_ENFORCED" --accept-discipline 1
assert_gate "a lone named discipline-only leg does not fail the exit code" 0 \
  "SUMMARY: some legs are discipline-only, but every one is accepted"

run_gate "$PROJECT_LEG1_AND_LEG4_OFF" "$BRANCH_ENFORCED" --accept-discipline 1
assert_gate "one named + one UNNAMED discipline-only leg still keeps the exit red" 1 \
  "SUMMARY: some legs are discipline-only - see the compensating steps above."

# --- the per-leg report and the transport-error exit (TLS-8) -----------------

run_gate "$PROJECT_ALL_ON" "$BRANCH_ENFORCED"
for LEG_TEXT in "pipeline" "discussion" "remove" "ENFORCED"; do
  printf '%s' "$GATE_OUTPUT" | grep -qi "$LEG_TEXT" || {
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [leg report names $LEG_TEXT]: $GATE_OUTPUT"
  }
done

# A non-200 answer is a transport error: exit 1, an ERROR line on stderr, and no leg report at all.
set +e
GATE_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" FAKE_HTTP_CODE=500 \
  FAKE_PROJECT_BODY_FILE="$GATE_PROJ_FILE" FAKE_BRANCH_BODY_FILE="$GATE_BRANCH_FILE" \
  GITLAB_TOKEN="dummy-token" \
  sh "$GATE_SCRIPT" --host "http://fake-gitlab.invalid" --project "grp/proj" --branch main 2>&1)"
GATE_RC=$?
set -e
assert_gate "a transport error exits 1 with an ERROR line" 1 "ERROR: GET projects/grp/proj failed with HTTP 500"
if printf '%s' "$GATE_OUTPUT" | grep -q "ENFORCED\|SUMMARY"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [transport error prints no leg report]: $GATE_OUTPUT"
fi

# ===========================================================================
# Part 3: --accept-discipline validation (no stub curl or token needed - this
# validation runs before the script's own GITLAB_TOKEN check)
# ===========================================================================

# run_validation_case <label> <valid|invalid-usage> <extra gate args...>
run_validation_case() {
  VAL_LABEL="$1"
  VAL_EXPECT="$2"
  shift 2
  set +e
  VAL_OUTPUT="$(sh "$GATE_SCRIPT" --host "http://fake-gitlab.invalid" --project "grp/proj" "$@" 2>&1)"
  VAL_RC=$?
  set -e

  VAL_OK=0
  case "$VAL_EXPECT" in
    valid)
      # A valid --accept-discipline value must run PAST the validation loop
      # and reach the next real gate: the script's own GITLAB_TOKEN check.
      # Neither invalid-usage message may appear.
      if [ "$VAL_RC" -eq 1 ] \
         && printf '%s' "$VAL_OUTPUT" | grep -qF "GITLAB_TOKEN is not set" \
         && ! printf '%s' "$VAL_OUTPUT" | grep -qF "is not a known leg number" \
         && ! printf '%s' "$VAL_OUTPUT" | grep -qF "given more than once"; then
        VAL_OK=1
      fi
      ;;
    unknown-value)
      if [ "$VAL_RC" -eq 2 ] && printf '%s' "$VAL_OUTPUT" | grep -qF "is not a known leg number"; then
        VAL_OK=1
      fi
      ;;
    repeated-flag)
      if [ "$VAL_RC" -eq 2 ] && printf '%s' "$VAL_OUTPUT" | grep -qF "given more than once"; then
        VAL_OK=1
      fi
      ;;
    *)
      echo "ERROR: bad expectation '$VAL_EXPECT' in test table" >&2
      exit 2
      ;;
  esac

  [ "$VAL_OK" -eq 1 ] && return 0
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$VAL_LABEL]: expected $VAL_EXPECT, got rc=$VAL_RC:
$(printf '%s\n' "$VAL_OUTPUT" | sed 's/^/    /')"
}

run_validation_case "valid list"                 valid          --accept-discipline "1,2"
run_validation_case "empty value (flag given, no legs named)" valid --accept-discipline ""
run_validation_case "unknown leg number (5)"      unknown-value  --accept-discipline "5"
run_validation_case "malformed - zero-padded (01)" unknown-value --accept-discipline "01"
run_validation_case "malformed - non-numeric (abc)" unknown-value --accept-discipline "abc"
run_validation_case "repeated flag"               repeated-flag  --accept-discipline "1" --accept-discipline "2"

# ===========================================================================

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all merge-gate-legs.sh table-driven cases passed (role_scoped_access_levels() + access_level:0 sentinel + --accept-discipline validation + exit-code contract)"
