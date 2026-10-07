#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-contract-coverage.cjs — see #329 (a
# new REST-reading tool can land with no scripts/contract-check.cjs entry at
# all, and nothing notices). Same shape and spirit as its sibling
# tests/check-tests-wired.test.sh (#328): deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) —
# scripts/check-contract-coverage.cjs itself is project-specific and never
# vendored either (see its own header for why it lives in scripts/, not
# tooling/), so there is no consumer to keep this oracle separate from in
# the first place; nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow.
#
# Every case drives the REAL script end-to-end via --scan-dir/
# --contract-check-file/--exclusions-file, against synthetic fixtures built
# fresh per case under a scratch WORK_DIR — never this repository's own real
# tooling/mcp-gitlab/ or scripts/contract-check.cjs (the check-contract-
# coverage CI job is the one that runs the real script against the real
# tree; this oracle only proves the tool's own logic).
#
# Usage: sh tests/check-contract-coverage.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   SCR-6 - check-contract-coverage.cjs fails when a REST-reading path has no contract-check entry
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/check-contract-coverage.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: guard script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-contract-coverage-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# run_case <name> <cjs-file-basename> <cjs-file-body> <contract-check-body>
#          <exclusions-json ('' for none)> <expected-exit-code>
#          <expected-output-pattern>
# Builds a fresh CASE_DIR/{scan/<basename>,contract-check.cjs,
# exclusions.json} fixture set, runs the real script against it, checks
# exit code and that stdout+stderr contains the expected pattern (grep -F
# for a plain literal, grep -E when the pattern is prefixed "RE:").
run_case() {
  CASE_NAME="$1"
  CASE_CJS_NAME="$2"
  CASE_CJS_BODY="$3"
  CASE_CONTRACT_CHECK_BODY="$4"
  CASE_EXCLUSIONS_JSON="$5"
  CASE_EXPECT_RC="$6"
  CASE_EXPECT_PATTERN="$7"

  CASE_DIR="$WORK_DIR/$CASE_NAME"
  mkdir -p "$CASE_DIR/scan"
  if [ -n "$CASE_CJS_NAME" ]; then
    printf '%s' "$CASE_CJS_BODY" > "$CASE_DIR/scan/$CASE_CJS_NAME"
  fi
  printf '%s' "$CASE_CONTRACT_CHECK_BODY" > "$CASE_DIR/contract-check.cjs"

  set -- --scan-dir "$CASE_DIR/scan" --contract-check-file "$CASE_DIR/contract-check.cjs"
  if [ -n "$CASE_EXCLUSIONS_JSON" ]; then
    printf '%s' "$CASE_EXCLUSIONS_JSON" > "$CASE_DIR/exclusions.json"
    set -- "$@" --exclusions-file "$CASE_DIR/exclusions.json"
  fi

  CASE_RC=0
  CASE_OUT="$(node "$SCRIPT" "$@" 2>&1)" || CASE_RC=$?

  assert_eq "$CASE_NAME: exit code" "$CASE_EXPECT_RC" "$CASE_RC"

  case "$CASE_EXPECT_PATTERN" in
    RE:*)
      CASE_PAT="${CASE_EXPECT_PATTERN#RE:}"
      if ! printf '%s\n' "$CASE_OUT" | grep -qE "$CASE_PAT"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$CASE_NAME: output pattern]: expected to match [$CASE_PAT], got:
$(printf '%s\n' "$CASE_OUT" | sed 's/^/    | /')"
      fi
      ;;
    *)
      if ! printf '%s\n' "$CASE_OUT" | grep -qF "$CASE_EXPECT_PATTERN"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$CASE_NAME: output pattern]: expected to contain [$CASE_EXPECT_PATTERN], got:
$(printf '%s\n' "$CASE_OUT" | sed 's/^/    | /')"
      fi
      ;;
  esac
}

# =====================================================================
# Case 1 — a literal client.rest({ method: 'GET', ... }) call site, its own
# basename named INSIDE a real violationsFor* assertion function (one of
# the four RIGHT-side zones REWORK #329 R1 restricts matching to — see
# scripts/check-contract-coverage.cjs's own header), passes. Pre-#329-R1
# this case named the file in a bare top-level comment instead — the exact
# "any mention passes" semantics REWORK #329 R1 closed (see the new
# "negative-comment-not-covered" case below for the fixed behaviour).
# =====================================================================
run_case "covered-by-mention-passes" "reader-a.cjs" '
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/projects/1" });
  return res.json;
}
module.exports = { handler };
' '
function violationsForReaderA(obj) {
  // reader-a.cjs stands for this response shape.
  return [];
}
' "" 0 "OK: 1 REST-GET-reading file(s) found"

# =====================================================================
# Case 2 — restPaginated(...) is recognized as an unconditional GET read
# (it hardcodes method: 'GET' internally — gitlab.cjs's own contract),
# even though this call site never spells out "method" at all. Named
# inside a real CONTRACT_POINTS entry's own standsFor text (the second
# RIGHT-side zone).
# =====================================================================
run_case "restPaginated-covered-passes" "reader-b.cjs" '
const { restPaginated } = require("../../gitlab.cjs");
async function handler(client) {
  return restPaginated(client, "/projects/1/pipelines");
}
module.exports = { handler };
' '
function buildContractPoints() {
  return [
    {
      name: "rest-reader-b",
      standsFor: "reader-b.cjs (its own restPaginated call).",
      run: async () => {},
    },
  ];
}
' "" 0 "OK: 1 REST-GET-reading file(s) found"

# =====================================================================
# Case 3 — fetchAllPages(...) (tools/lib/mr-support.cjs's own wrapper over
# restPaginated) is recognized the same way. Named inside a real
# NOT_COVERED entry (the third RIGHT-side zone) — a deliberate, explicit
# exclusion, not a mutation-boundary case here, just exercising that zone.
# =====================================================================
run_case "fetchAllPages-covered-passes" "reader-c.cjs" '
const { fetchAllPages } = require("./lib/mr-support.cjs");
async function handler(client) {
  return fetchAllPages(client, "/merge_requests");
}
module.exports = { handler };
' '
const NOT_COVERED = [
  { file: "reader-c.cjs", endpoints: "fetchAllPages call, deliberately not checked live." },
];
' "" 0 "OK: 1 REST-GET-reading file(s) found"

# =====================================================================
# Case 4 — the #329 defect itself, reproduced: a GET call site whose own
# file is named NOWHERE in contract-check.cjs's text is reported.
# =====================================================================
run_case "uncovered-reported" "pipeline-jobs.cjs" '
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/projects/1/pipelines/1/jobs" });
  return res.json;
}
' '
mentions some other file, never pipeline-jobs anything.
' "" 1 'FOUND: uncovered	scan/pipeline-jobs.cjs'

# =====================================================================
# Case 5 — a file whose only client.rest() call is a mutation (method:
# 'DELETE') makes no GET read call site at all — nothing to account for,
# even though contract-check.cjs's text never names it.
# =====================================================================
run_case "delete-only-not-flagged" "branch-delete.cjs" '
async function handler(client) {
  await client.rest({ method: "DELETE", path: "/repository/branches/x" });
}
' '
this text never mentions branch-delete anywhere.
' "" 0 "OK: 0 REST-GET-reading file(s) found"

# =====================================================================
# Case 6 — a GET call site that exists ONLY inside a `//` comment is never
# a real call site: the comment-stripper must remove it before the
# call-site patterns ever see it. Proves the "quoting a call in prose"
# false-positive this script's own header warns about does not fire.
# =====================================================================
run_case "commented-out-call-not-flagged" "reader-d.cjs" '
// Example only: client.rest({ method: "GET", path: "/x" });
async function handler() { return null; }
' '
never mentions reader-d anywhere.
' "" 0 "OK: 0 REST-GET-reading file(s) found"

# =====================================================================
# Case 7 — a GET call whose own path argument is a string containing "//"
# (a literal URL) is still detected correctly: the comment-stripper must
# not mistake string CONTENT for a line-comment opener, and must not blank
# out the "GET" value itself while stripping comments. Named inside a
# marker-section zone (a numbered "TASK #NNN" heading, the fourth
# structural shape REWORK #329 R1 recognizes alongside a real
# violationsFor* function, a real CONTRACT_POINTS entry, and a real
# NOT_COVERED/NO_GITLAB_FAKE_TO_COMPARE entry — this repository's own
# established place for "which file, which reason" derivation prose that
# does not sit inside any of the other three).
# =====================================================================
run_case "url-in-string-still-detected" "reader-e.cjs" '
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "http://example.test/x" });
  return res.json;
}
' '
TASK #999 — reader-e.cjs stands for this GET call site.
' "" 0 "OK: 1 REST-GET-reading file(s) found"

# =====================================================================
# Case 7b — REWORK #329 R1, Critical finding, pinned directly: a file
# genuinely making a GET call, named ONLY inside a comment that says the
# OPPOSITE of covered, with no structural backing (no violationsFor*
# function, no CONTRACT_POINTS/NOT_COVERED entry, no TASK/REWORK marker) —
# reproduces the Reviewer''s own MR !368 finding byte-for-byte. Red against
# the pre-#329-R1 code (produced OK: 1 ... all accounted for); green here.
# =====================================================================
run_case "negative-comment-not-covered" "foo-bar.cjs" '
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/x" });
  return res.json;
}
' '
// NOTE: foo-bar.cjs is NOT covered yet, TODO add contract point
' "" 1 'FOUND: uncovered	scan/foo-bar.cjs'

# =====================================================================
# Case 7c — REWORK #329 R1, Major finding, pinned directly: a `.rest({...})`
# call whose object argument carries NO `method` key at all is still a GET
# read (gitlab.cjs's own restRequest() defaults an omitted method to GET) —
# reproduces the Reviewer''s own MR !368 finding byte-for-byte. Red against
# the pre-#329-R1 code (produced OK: 0 ... found — the call site was never
# even counted as requiring accounting); green here (now counted, then
# correctly flagged uncovered since nothing names it).
# =====================================================================
run_case "get-call-no-method-key-detected" "reader-h.cjs" '
async function handler(client) {
  const res = await client.rest({ path: "/x" });
  return res.json;
}
' '
never mentions reader-h anywhere.
' "" 1 'FOUND: uncovered	scan/reader-h.cjs'

# =====================================================================
# Case 8 — a file named in the exclusion list, with a non-empty reason,
# passes without being mentioned in contract-check.cjs at all.
# =====================================================================
run_case "excluded-with-reason-passes" "reader-f.cjs" '
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/x" });
  return res.json;
}
' '
never mentions reader-f anywhere.
' '[{"file":"reader-f.cjs","reason":"deliberately fixture-only, never a real read"}]' 0 "RE:^OK: 1 REST-GET-reading file\(s\) found .* \(0 named there, 1 excluded with reason\)"

# =====================================================================
# Case 9 — an exclusion entry with an empty reason is itself reported
# (bad_exclusion), and the file it names is NOT treated as passing merely
# because it is listed — it is also still reported uncovered.
# =====================================================================
run_case "excluded-empty-reason-reported" "reader-g.cjs" '
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/x" });
  return res.json;
}
' '
never mentions reader-g anywhere.
' '[{"file":"reader-g.cjs","reason":""}]' 1 "FOUND: bad_exclusion	reader-g.cjs"
run_case "excluded-empty-reason-still-uncovered" "reader-g.cjs" '
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/x" });
  return res.json;
}
' '
never mentions reader-g anywhere.
' '[{"file":"reader-g.cjs","reason":""}]' 1 'FOUND: uncovered	scan/reader-g.cjs'

# =====================================================================
# Case 10 — TASK #338, this repository's own scope item 1: the summary's
# own BREAKDOWN line must state HOW each covered file is covered, not just
# THAT it is. Four scan files, one per zone (run_case's own single-file
# signature cannot drive this — built by hand instead, same WORK_DIR
# discipline). reader-h10-assert.cjs is named inside a real violationsFor*
# function, reader-h10-cp.cjs inside a real CONTRACT_POINTS entry,
# reader-h10-excl.cjs inside a real NOT_COVERED entry, and
# reader-h10-prose.cjs inside a numbered TASK #-marked derivation section
# only (the fourth zone, REWORK #329 R1) — proving all four categories are
# counted AND labeled independently, and that the prose-backed file is
# additionally named on its own PROSE-BACKED line.
# =====================================================================
CASE10_DIR="$WORK_DIR/breakdown-by-zone"
mkdir -p "$CASE10_DIR/scan"
cat > "$CASE10_DIR/scan/reader-h10-assert.cjs" <<'EOF'
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/a" });
  return res.json;
}
EOF
cat > "$CASE10_DIR/scan/reader-h10-cp.cjs" <<'EOF'
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/b" });
  return res.json;
}
EOF
cat > "$CASE10_DIR/scan/reader-h10-excl.cjs" <<'EOF'
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/c" });
  return res.json;
}
EOF
cat > "$CASE10_DIR/scan/reader-h10-prose.cjs" <<'EOF'
async function handler(client) {
  const res = await client.rest({ method: "GET", path: "/d" });
  return res.json;
}
EOF
cat > "$CASE10_DIR/contract-check.cjs" <<'EOF'
function violationsForReaderH10Assert(obj) {
  // reader-h10-assert.cjs stands for this response shape.
  return [];
}
function buildContractPoints() {
  return [
    {
      name: 'x',
      standsFor: 'reader-h10-cp.cjs own read.',
      run: async () => {},
    },
  ];
}
const NOT_COVERED = [
  { file: 'reader-h10-excl.cjs', endpoints: 'excluded deliberately.' },
];
// TASK #501 — reader-h10-prose.cjs is covered by this paragraph only, no
// real assertion function, no CONTRACT_POINTS entry, no NOT_COVERED entry.
EOF
CASE10_RC=0
CASE10_OUT="$(node "$SCRIPT" --scan-dir "$CASE10_DIR/scan" --contract-check-file "$CASE10_DIR/contract-check.cjs" 2>&1)" || CASE10_RC=$?
assert_eq "breakdown-by-zone: exit code" 0 "$CASE10_RC"
for CASE10_PATTERN in \
  "OK: 4 REST-GET-reading file(s) found" \
  "BREAKDOWN: 1 assertion-backed (a real violationsFor* function), 1 contract-point-backed (a real CONTRACT_POINTS entry), 1 explicitly-excluded (a NOT_COVERED/NO_GITLAB_FAKE_TO_COMPARE entry), 1 prose-backed (a numbered TASK #/REWORK # derivation section only)" \
  "PROSE-BACKED: scan/reader-h10-prose.cjs"
do
  if ! printf '%s\n' "$CASE10_OUT" | grep -qF "$CASE10_PATTERN"; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [breakdown-by-zone: output pattern]: expected to contain [$CASE10_PATTERN], got:
$(printf '%s\n' "$CASE10_OUT" | sed 's/^/    | /')"
  fi
done
# Never a PROSE-BACKED line for the other three, correctly-classified files.
for CASE10_ABSENT in "PROSE-BACKED: scan/reader-h10-assert.cjs" "PROSE-BACKED: scan/reader-h10-cp.cjs" "PROSE-BACKED: scan/reader-h10-excl.cjs"; do
  if printf '%s\n' "$CASE10_OUT" | grep -qF "$CASE10_ABSENT"; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [breakdown-by-zone: unexpected PROSE-BACKED line]: found [$CASE10_ABSENT] in:
$(printf '%s\n' "$CASE10_OUT" | sed 's/^/    | /')"
  fi
done

# =====================================================================
# Summary
# =====================================================================
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all check-contract-coverage.cjs table-driven cases passed (mention-covered + restPaginated + fetchAllPages + uncovered-reported + delete-only-ignored + commented-out-call-ignored + url-in-string-detected + negative-comment-not-covered + get-call-no-method-key-detected + exclusion-with-reason + exclusion-with-empty-reason + breakdown-by-zone)"
  exit 0
fi

echo "FAILED: $FAIL_COUNT case(s):" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
