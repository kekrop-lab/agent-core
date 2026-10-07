#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/closing-keyword-guard.sh — see #199 (the
# defect analysis, the measured GitLab-vs-guard mismatch and the two case
# lists this file encodes) and #200 (the fix this file is the proof of work
# for). Extended by #230: a coordinates-less invocation must never end in an
# unqualified success, and the deliberate --commit-channel-only opt-out must
# still work and name itself in the output (the "Default posture" cases
# below).
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — the same way scripts/ and adoption/ are. Consumers
# vendor the guard, never this repository's test of it: nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
#
# Every case below exercises the REAL script (tooling/closing-keyword-guard.sh,
# the source copy — never a re-implementation of its regex) against a
# throwaway scratch git repository built fresh for this run, so nothing here
# touches this repository's own history or working tree.
#
# The MR title/description channel (--host/--project/--mr-iid) is exercised
# too, without making a real network call: a stub `curl` is placed ahead of
# the real one on PATH for just those cases, intercepting only the guard's
# outbound HTTP call and returning a canned MR body from a local file. Every
# other line the guard executes for that channel — the JSON extraction, the
# printf '%b' escape decoding, the HIT_RE match itself — runs unchanged, so
# this still exercises the real script's logic, not a mock of it.
#
# Usage: sh tests/closing-keyword-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expectation, and the guard's actual output) and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TLS-17 (what the guard flags and what it admits, both channels)
#   TLS-18 (both channels by default, no unqualified success for half a scan)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GUARD="$REPO_ROOT/tooling/closing-keyword-guard.sh"

[ -f "$GUARD" ] || { echo "ERROR: guard script not found at $GUARD" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/closing-keyword-guard-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# --- scratch git repo for the commit-message channel -----------------------
# A throwaway repository, isolated in $WORK_DIR: setting user.email/user.name
# here is local to THIS scratch .git, never the repository this test file
# itself lives in, so it carries none of the shared-checkout identity traps
# a real git repo mutation would.
SCRATCH_REPO="$WORK_DIR/scratch-repo"
mkdir -p "$SCRATCH_REPO"
git init -q -b base "$SCRATCH_REPO"
git -C "$SCRATCH_REPO" config user.email "closing-keyword-guard-test@example.invalid"
git -C "$SCRATCH_REPO" config user.name "closing-keyword-guard-test"
# Disable line-ending conversion in this scratch repo only: on a Windows
# checkout with core.autocrlf=true (a per-machine, not per-repo, default) git
# prints a "LF will be replaced by CRLF" warning on every add/commit below —
# harmless, but noise this test's own output does not need.
git -C "$SCRATCH_REPO" config core.autocrlf false
echo "seed" > "$SCRATCH_REPO/seed.txt"
git -C "$SCRATCH_REPO" add seed.txt
git -C "$SCRATCH_REPO" commit -q -m "seed commit"

FAIL_COUNT=0
FAILURES=""

# run_commit_case <name> <commit-message> <caught|not-caught>
# Commits <commit-message> on a fresh branch cut from "base", runs the real
# guard over that one-commit range, and asserts it reports (or does not
# report) a hit as expected.
run_commit_case() {
  CASE_NAME="$1"
  CASE_MSG="$2"
  CASE_EXPECT="$3"

  git -C "$SCRATCH_REPO" checkout -q base
  git -C "$SCRATCH_REPO" branch -q -D case >/dev/null 2>&1 || true
  git -C "$SCRATCH_REPO" checkout -q -b case
  echo "$CASE_NAME" >> "$SCRATCH_REPO/seed.txt"
  git -C "$SCRATCH_REPO" add seed.txt
  git -C "$SCRATCH_REPO" commit -q -m "$CASE_MSG"

  set +e
  CASE_OUTPUT="$(sh "$GUARD" --repo "$SCRATCH_REPO" --default-branch base --ref case --commit-channel-only 2>&1)"
  CASE_RC=$?
  set -e

  assert_case "commit: $CASE_NAME" "$CASE_MSG" "$CASE_EXPECT" "$CASE_RC" "$CASE_OUTPUT"
}

# run_mr_case <name> <title> <description> <caught|not-caught>
# Stubs `curl` ahead of the real one on PATH for the duration of one guard
# invocation, so the guard's --host/--project/--mr-iid path fetches a canned
# MR body instead of calling a real GitLab instance. The commit range itself
# is empty (--default-branch/--ref both "base"), isolating the result to the
# MR title/description channel alone.
STUB_BIN_DIR="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN_DIR"
cat > "$STUB_BIN_DIR/curl" <<'STUB'
#!/bin/sh
# Fake curl for closing-keyword-guard.test.sh: intercepts the guard's one
# MR-fetch call (`curl -K - -sS -o <file> -w '%{http_code}' <url>`) and
# returns the canned body named by FAKE_CURL_BODY_FILE, instead of making a
# real network call. Every other line the guard runs on the response stays
# real and unmodified.
set -eu
OUT_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT_FILE="$2"; shift 2 ;;
    -w) shift 2 ;;
    -K) shift 2 ;;
    -sS) shift ;;
    *) shift ;;
  esac
done
# Drain the "-K -" config the real call pipes on stdin — the fake header
# line is not consulted, since there is no real server to authenticate to.
cat >/dev/null
[ -n "$OUT_FILE" ] || { echo "stub curl: no -o target given" >&2; exit 1; }
cp "$FAKE_CURL_BODY_FILE" "$OUT_FILE"
printf '200'
STUB
chmod +x "$STUB_BIN_DIR/curl"

json_escape() {
  # Minimal JSON string escaping (backslash, double-quote) — sufficient for
  # this file's plain-ASCII case strings; not a general-purpose encoder.
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

run_mr_case() {
  CASE_NAME="$1"
  CASE_TITLE="$2"
  CASE_DESC="$3"
  CASE_EXPECT="$4"

  BODY_FILE="$WORK_DIR/mr-body-$$.json"
  printf '{"title":"%s","description":"%s"}\n' \
    "$(json_escape "$CASE_TITLE")" "$(json_escape "$CASE_DESC")" > "$BODY_FILE"

  set +e
  CASE_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" FAKE_CURL_BODY_FILE="$BODY_FILE" GITLAB_TOKEN="dummy-token" \
    sh "$GUARD" --repo "$SCRATCH_REPO" --default-branch base --ref base \
      --host "http://fake-gitlab.invalid" --project "grp/proj" --mr-iid "1" 2>&1)"
  CASE_RC=$?
  set -e

  rm -f "$BODY_FILE"
  assert_case "MR: $CASE_NAME" "title=[$CASE_TITLE] description=[$CASE_DESC]" "$CASE_EXPECT" "$CASE_RC" "$CASE_OUTPUT"
}

# assert_case <label> <what-was-fed> <caught|not-caught> <rc> <output>
assert_case() {
  A_LABEL="$1"
  A_INPUT="$2"
  A_EXPECT="$3"
  A_RC="$4"
  A_OUTPUT="$5"

  A_SAW_FOUND=0
  printf '%s\n' "$A_OUTPUT" | grep -q '^FOUND:' && A_SAW_FOUND=1

  case "$A_EXPECT" in
    caught)
      if [ "$A_RC" -ne 0 ] && [ "$A_SAW_FOUND" -eq 1 ]; then
        return 0
      fi
      ;;
    not-caught)
      if [ "$A_RC" -eq 0 ] && [ "$A_SAW_FOUND" -eq 0 ]; then
        return 0
      fi
      ;;
    *)
      echo "ERROR: bad expectation '$A_EXPECT' in test table" >&2
      exit 2
      ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected $A_EXPECT, fed [$A_INPUT], guard exited $A_RC:
$(printf '%s\n' "$A_OUTPUT" | sed 's/^/    /')"
}

# --- MUST be caught (commit-message channel) — #199/#200's first list ------
run_commit_case "fixes-bare"        "Fixes #270"           caught
run_commit_case "fixes-colon"       "fixes: #270"           caught
run_commit_case "closes-bare"       "Closes #270"           caught
run_commit_case "closed-bare"       "closed #270"           caught
run_commit_case "resolves-issue"    "Resolves issue #270"   caught
run_commit_case "implements-bare"   "Implements #270"       caught

# --- MUST NOT be caught (commit-message channel) — #199/#200's second list -
run_commit_case "conv-fix"          "fix(#270): subject"       not-caught
run_commit_case "conv-feat"         "feat(#270): subject"      not-caught
run_commit_case "conv-test"         "test(#270): subject"      not-caught
run_commit_case "conv-refactor"     "refactor(#270): subject"  not-caught
run_commit_case "conv-chore"        "chore(#270): subject"     not-caught
run_commit_case "part-of"           "Part of #270"             not-caught

# --- Connective window (commit-message channel) — pinning the "Window
# width" decision recorded in tooling/closing-keyword-guard.sh's own header,
# narrowed at #357 to GitLab's own actual "issue"/"issues" connective
# instead of an arbitrary-width filler (evidence: gitlab-org/gitlab's
# config/gitlab.yml.example default `issue_closing_pattern`, cited in full
# in that script's own header).

# GitLab's own default pattern allows an "issue "/"issues " connective
# between keyword and reference, so this IS a genuine GitLab closing
# reference — narrowing the window to require an adjacent reference would
# miss it. Must stay caught.
run_commit_case "fixes-issue-connective" "Fixes issue #288"       caught

# GitLab's own default pattern allows a comma/"and" list of references after
# the keyword — genuinely worth pinning as a hit, but NOT for the same
# reason as the case above: this line does not depend on the window at
# all. Its FIRST reference sits immediately after the keyword through a
# single space, so even a strictly-adjacent predicate (no window) still
# catches the line on that one reference — the guard flags a line, not
# every reference on it. See "Window width" in
# tooling/closing-keyword-guard.sh's own header for the measurement this
# rests on.
run_commit_case "closes-list"            "Closes #1, #2 and #3"   caught

# Former accepted false positive, now genuinely NOT caught (#357): before
# the window was narrowed to GitLab's own actual connective, "fix to #288"
# fell inside the old arbitrary 20-character filler and was flagged even
# though GitLab itself would close nothing from this text — "to " is not
# GitLab's own "issue"/"issues" connective. The narrower window no longer
# admits it; this is a strict improvement, not a new trade-off.
run_commit_case "fix-to-no-longer-false-positive" "fix to #288"   not-caught

# The concrete #356 incident this Task (#357) exists to fix: "closed by
# #272" held a branch red under the old wide window even though GitLab's
# own closing pattern would have closed nothing (`by ` is not its
# "issue"/"issues" connective). Must now be not-caught.
run_commit_case "closed-by-not-a-gitlab-connective" "closed by #272" not-caught

# --- MR title/description channel — at least one caught, one not-caught ---
run_mr_case "title-caught"      "Fixes #270"             "an ordinary description"   caught
run_mr_case "desc-caught"       "an ordinary title"       "Closes #270"               caught
run_mr_case "title-not-caught"  "fix(#270): subject"      "an ordinary description"   not-caught
run_mr_case "desc-not-caught"   "an ordinary title"       "Part of #270"              not-caught

# --- Default posture (#230): a coordinates-less invocation can never end in
# an unqualified success. The commit range is clean (base..base, zero
# commits) in every case below, so any "OK" that slips through here would be
# the exact bare-success regression #230 exists to close.

# posture_run <name> <extra-args...>
# Runs the real guard over a clean, zero-commit range (base..base) with the
# given extra flags and stashes rc/output in POSTURE_RC / POSTURE_OUTPUT for
# the caller to assert against — the three cases below need different
# assertions (hard-error vs. explicit-opt-out success), so this stays a thin
# runner rather than folding into assert_case's caught/not-caught vocabulary.
posture_run() {
  POSTURE_NAME="$1"
  shift
  set +e
  POSTURE_OUTPUT="$(sh "$GUARD" --repo "$SCRATCH_REPO" --default-branch base --ref base "$@" 2>&1)"
  POSTURE_RC=$?
  set -e
}

# Neither MR coordinates nor --commit-channel-only given: must be a hard,
# non-silent error — no "OK:" line, non-zero exit, and the message must
# actually name the missing opt-out so the caller knows what to pass.
posture_run "no-coordinates-no-optout"
POSTURE_SAW_OK=0
printf '%s\n' "$POSTURE_OUTPUT" | grep -q '^OK:' && POSTURE_SAW_OK=1
if [ "$POSTURE_RC" -eq 0 ] || [ "$POSTURE_SAW_OK" -eq 1 ] \
   || ! printf '%s\n' "$POSTURE_OUTPUT" | grep -q -- '--commit-channel-only'; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [posture: no-coordinates-no-optout]: expected a non-zero, non-OK, --commit-channel-only-naming error; guard exited $POSTURE_RC:
$(printf '%s\n' "$POSTURE_OUTPUT" | sed 's/^/    /')"
fi

# --commit-channel-only alone: the deliberate opt-out must still work, exit
# 0, and its OK line must name the opt-out explicitly (never an unqualified
# "OK").
posture_run "commit-channel-only-explicit" --commit-channel-only
POSTURE_SAW_OK=0
printf '%s\n' "$POSTURE_OUTPUT" | grep -q '^OK:' && POSTURE_SAW_OK=1
if [ "$POSTURE_RC" -ne 0 ] || [ "$POSTURE_SAW_OK" -ne 1 ] \
   || ! printf '%s\n' "$POSTURE_OUTPUT" | grep -q -- '--commit-channel-only'; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [posture: commit-channel-only-explicit]: expected a clean, --commit-channel-only-naming OK; guard exited $POSTURE_RC:
$(printf '%s\n' "$POSTURE_OUTPUT" | sed 's/^/    /')"
fi

# --commit-channel-only combined with full MR coordinates: mutually
# exclusive postures, must be a hard usage error (no live curl call needed —
# the guard must reject this before ever reaching the network).
posture_run "commit-channel-only-conflicts-with-mr-coords" \
  --commit-channel-only --host "http://fake-gitlab.invalid" --project "grp/proj" --mr-iid "1"
POSTURE_SAW_OK=0
printf '%s\n' "$POSTURE_OUTPUT" | grep -q '^OK:' && POSTURE_SAW_OK=1
if [ "$POSTURE_RC" -eq 0 ] || [ "$POSTURE_SAW_OK" -eq 1 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [posture: commit-channel-only-conflicts-with-mr-coords]: expected a non-zero, non-OK conflict error; guard exited $POSTURE_RC:
$(printf '%s\n' "$POSTURE_OUTPUT" | sed 's/^/    /')"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all closing-keyword-guard.sh table-driven cases passed (commit-message channel + MR title/description channel + default-posture / --commit-channel-only)"
