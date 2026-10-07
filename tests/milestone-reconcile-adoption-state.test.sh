#!/bin/sh
# ---------------------------------------------------------------------------
# Regression oracle for #403: tooling/milestone-reconcile-adoption.sh's own
# GraphQL `issues(milestoneTitle: ..., types: [TASK]) { nodes { iid state } }`
# state-parsing/classification path — the ONE code path
# tests/milestone-reconcile-adoption-outcome.test.sh never exercises (that
# file drives tooling/milestone-reconcile-adoption-outcome.cjs directly with
# hand-built REST-notes fixtures; it never touches this script's own curl/
# grep GraphQL fetch at all). #403's own incident lived entirely in THAT gap:
# a hand-written uppercase-only regex (`grep -oE '"state":"(OPEN|CLOSED)"'`)
# against a live instance that actually answers lowercase (`"state":"closed"`
# — GraphQL's `IssueState` enum, REST's own vocabulary, NOT the UNRELATED
# uppercase `WorkItemState` enum `workItems(iids:...)` uses), which matched
# zero rows and printed `OK` having classified no Task at all. The #286
# class ("a fake seeded with a value vocabulary the live instance does not
# use, holding a dead script behind a green test") reproduced here without
# any fake being wrong — this script's own code was hardcoded to the wrong
# vocabulary and NOTHING drove it against a live-shaped response before
# this file.
#
# HOW. Same technique as tests/merge-gate-legs.test.sh ("Part 2: the real
# script end-to-end, GET calls intercepted by a stub curl"): runs the REAL
# tooling/milestone-reconcile-adoption.sh (`sh`, a real subprocess, never
# sourced or re-implemented) with a fake `curl` executable placed first on
# PATH — never a real network call, never a real GitLab, and (deliberately,
# matching this repository's own Dockerfile.ci accepted-costs note) no
# dependency on `curl` actually being installed in the CI image running this
# test. The fake inspects each call's own GraphQL payload / REST URL to
# decide which canned response to answer with, and logs every URL it saw so
# a case can assert on WHICH endpoints were (or were not) called, not merely
# on the script's own exit code/text.
#
# Cases:
#   1. LIVE VOCABULARY (the #403 regression itself): the Task-list response
#      answers with lowercase `"state":"closed"`/`"opened"` — exactly what
#      the live instance sends and the ORIGINAL, broken regex never matched.
#      Asserts: exit 0, the closed Task (#501, a recorded "no adoption
#      entry" answer) is actually classified and reaches the REST notes
#      fetch — proving the fix reads Tasks at all, never merely that it
#      fails to error — and the open Task (#502) is correctly excluded (no
#      notes call made for it).
#   2. PARITY MISMATCH (item 3's own general invariant, independent of case
#      1's specific casing fix): a Task-list page carrying one node with a
#      `state` field and one node without any `state` field at all — the
#      iid/state extraction desyncs (2 iids, 1 state). Asserts: exit 1, an
#      explicit "must pair 1:1" refusal naming the mismatched counts, never
#      a silent partial pairing.
#   3. GENUINELY EMPTY MILESTONE: a Task-list page carrying zero nodes.
#      Asserts: exit 0, an explicit "no Task-type items at all" message —
#      distinguishing this from case 2's own refusal and from #403's own
#      silent-zero incident, exactly item 3's own text ("distinguish it
#      honestly from a milestone that genuinely has no closed Tasks yet").
#   4. MULTI-PARAGRAPH adoptionEntryText (#403 REWORK R1 regression): a
#      requires-entry Task whose recorded adoptionEntryText itself spans
#      several paragraphs (this project's own #392/#393/#398 shape at
#      v2.0.7), alongside a single-paragraph requires-entry Task and a
#      no-entry-needed Task. The ORIGINAL rework-round-1 script counted
#      `wc -l` over $REQUIRES_ENTRY_FILE — a file that gets MORE THAN ONE
#      physical line per multi-paragraph Task — and reported a count higher
#      than the number of Tasks actually enumerated (the live incident this
#      case reproduces at small scale: 18 Tasks reported as 34). Asserts:
#      exit 0, the printed count is exactly 2 (never a higher, line-counted
#      number), and both requires-entry Tasks are actually listed.
#   5. EMBEDDED '#NNN: ' CROSS-REFERENCE (#403 REWORK R2 regression,
#      kekrop-reviewer MR !445): a single requires-entry Task whose own
#      recorded adoptionEntryText carries an embedded paragraph that itself
#      begins with an ordinary cross-reference (`#822: ...`) — legitimate
#      Task-authored text this project's own writing style produces
#      routinely, never a second classified Task. The rework-round-1
#      internal consistency assert re-derived its count by pattern-matching
#      `^#[0-9]+: ` over $REQUIRES_ENTRY_FILE's own prose, which matched
#      this embedded paragraph too and refused with "internal consistency
#      check failed" on a perfectly legitimate run. Verified RED against the
#      rework-r1 commit (9aba1fe) before the r2 fix (a separate,
#      payload-free control file) landed. Asserts: exit 0, no false
#      "internal consistency check failed" refusal, the printed count stays
#      1 (never inflated to 2), and #810 is still listed.
#   6. EQUAL COUNTS OVER UNEQUAL SETS (#404 regression — the v2.0.7 incident
#      itself, reproduced at small scale): one requires-entry Task (#901) and
#      one no-entry-needed Task (#902), against an adoption file carrying
#      exactly one section — the same COUNT as the one required Task — but
#      that section's own heading anchors a DIFFERENT iid (#903) that was
#      never even fetched. Equal counts (1 vs. 1), unequal sets. Must go RED
#      against the count-only version of this script (commit 1f8f93e), which
#      prints "matches." and exits 0 here. Asserts: exit non-zero, #901
#      reported MISSING (BLOCKING), #903 reported EXTRA (informational), and
#      the final ERROR line naming the milestone as unreconciled.
#
# Picked up by NO shared CI glob (this is not a tests/mcp-gitlab-*.test.sh
# file) — wired as its own named job in .gitlab-ci.yml, in the same commit,
# per coder/project_patterns.md's own "wire the job yourself" rule.
#
# Usage: sh tests/milestone-reconcile-adoption-state.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-9 - milestone-reconcile-adoption.sh compares the adoption-notes file with the closed Tasks' answers
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET="$REPO_ROOT/tooling/milestone-reconcile-adoption.sh"

[ -f "$TARGET" ] || { echo "ERROR: target script not found at $TARGET" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH (the target script needs it to classify each closed Task)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/milestone-reconcile-adoption-state-test.$$)"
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
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  fail "$1" "expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    /')"
}

assert_not_contains() {
  case "$2" in
    *"$3"*)
      fail "$1" "expected output NOT to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    /')"
      ;;
  esac
}

# --- Fake curl: never a real network call ----------------------------------
# Intercepts every call the real script makes (curl_auth: "curl -K - -sS -o
# <file> [-D <file>] -w '%{http_code}' [-G --data-urlencode ...|--data-binary
# @<file>] <url>"). Every URL seen is appended to $FAKE_LOG_FILE. Routing:
#   * a GraphQL POST (--data-binary @<payload>) is classified by a literal
#     substring match on the payload's own query text ("milestones(title"
#     vs. "issues(milestoneTitle") — the escaping graphql_post() applies
#     (backslash/double-quote only) never touches parens or colons, so the
#     substring survives intact.
#   * a REST GET (-D <headers file> present) is the per-Task notes fetch;
#     the Task iid is read out of the URL itself and answered from
#     $FAKE_NOTES_DIR/<iid>.json, or an empty array if no such fixture
#     exists for that iid (a case that must never actually happen — the
#     script only ever fetches notes for a Task it already decided is
#     CLOSED).
STUB_BIN_DIR="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN_DIR"
cat > "$STUB_BIN_DIR/curl" <<'STUB'
#!/bin/sh
set -eu
OUT_FILE=""
HDR_FILE=""
DATA_FILE=""
URL=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT_FILE="$2"; shift 2 ;;
    -D) HDR_FILE="$2"; shift 2 ;;
    -w) shift 2 ;;
    -K) shift 2 ;;
    -sS) shift ;;
    -G) shift ;;
    --data-binary) DATA_FILE="${2#@}"; shift 2 ;;
    --data-urlencode) shift 2 ;;
    *) URL="$1"; shift ;;
  esac
done
# Drain the "-K -" config piped on stdin (the real call's header lines) —
# not consulted, there is no real server to authenticate to.
cat >/dev/null
[ -n "$OUT_FILE" ] || { echo "stub curl: no -o target given" >&2; exit 1; }
[ -z "${FAKE_LOG_FILE:-}" ] || echo "$URL" >> "$FAKE_LOG_FILE"

if [ -n "$DATA_FILE" ]; then
  # GraphQL POST.
  if grep -qF 'milestones(title' "$DATA_FILE"; then
    cp "$FAKE_MILESTONE_BODY_FILE" "$OUT_FILE"
  elif grep -qF 'issues(milestoneTitle' "$DATA_FILE"; then
    cp "$FAKE_TASKLIST_BODY_FILE" "$OUT_FILE"
  else
    printf '{"errors":[{"message":"stub curl: unrecognized GraphQL query"}]}' > "$OUT_FILE"
  fi
else
  # REST GET — the per-Task notes fetch.
  [ -z "$HDR_FILE" ] || : > "$HDR_FILE"
  NOTES_IID="$(printf '%s' "$URL" | sed -n 's#.*/issues/\([0-9][0-9]*\)/notes.*#\1#p')"
  if [ -n "$NOTES_IID" ] && [ -f "$FAKE_NOTES_DIR/$NOTES_IID.json" ]; then
    cp "$FAKE_NOTES_DIR/$NOTES_IID.json" "$OUT_FILE"
  else
    printf '[]' > "$OUT_FILE"
  fi
fi
printf '200'
STUB
chmod +x "$STUB_BIN_DIR/curl"

FAKE_NOTES_DIR="$WORK_DIR/notes"
mkdir -p "$FAKE_NOTES_DIR"

# A finalized kekrop-task-report/1 report note recording the negative "no
# adoption entry" answer — the exact shape
# tests/milestone-reconcile-adoption-outcome.test.sh's own FINALIZED_NO_ENTRY
# fixture uses, task iid changed to match this file's own scenario.
cat > "$FAKE_NOTES_DIR/501.json" <<'JSON'
[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":501,\"issue\":null,\"branch\":\"task/501-x\",\"mr\":900,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"no adoption entry: test fixture, nothing consumer-facing\",\"followUpsText\":\"no follow-ups\"}\n```\n","author":{"username":"test-architect"}}]
JSON

MILESTONE_EXISTS_BODY_FILE="$WORK_DIR/milestone-exists.json"
printf '{"data":{"project":{"milestones":{"nodes":[{"id":"gid://gitlab/Milestone/999"}]}}}}' > "$MILESTONE_EXISTS_BODY_FILE"

# run_target <task-list-body-file>
# Runs the REAL milestone-reconcile-adoption.sh (--host is a dummy value,
# never reaching a real host thanks to the stub curl above) and stashes
# rc/output/request-log in TARGET_RC / TARGET_OUTPUT / TARGET_LOG.
run_target() {
  RT_TASKLIST_BODY_FILE="$1"
  RT_LOG_FILE="$WORK_DIR/log-$$-$RANDOM_COUNTER.txt"
  RANDOM_COUNTER=$((RANDOM_COUNTER + 1))
  : > "$RT_LOG_FILE"
  set +e
  TARGET_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" \
    FAKE_MILESTONE_BODY_FILE="$MILESTONE_EXISTS_BODY_FILE" \
    FAKE_TASKLIST_BODY_FILE="$RT_TASKLIST_BODY_FILE" \
    FAKE_NOTES_DIR="$FAKE_NOTES_DIR" \
    FAKE_LOG_FILE="$RT_LOG_FILE" \
    GITLAB_TOKEN="test-stub-token" \
    sh "$TARGET" --host "http://fake-gitlab.invalid" --project "faketest" --milestone "v9.9.9" --repo "$WORK_DIR" 2>&1)"
  TARGET_RC=$?
  set -e
  TARGET_LOG="$(cat "$RT_LOG_FILE")"
}
RANDOM_COUNTER=0

# ===== Case 1: live vocabulary (the #403 regression) ========================
TASKLIST_LIVE_VOCAB_FILE="$WORK_DIR/tasklist-live-vocab.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"iid":"501","state":"closed"},{"iid":"502","state":"opened"}]}}}}' > "$TASKLIST_LIVE_VOCAB_FILE"

run_target "$TASKLIST_LIVE_VOCAB_FILE"
if [ "$TARGET_RC" -ne 0 ]; then
  fail "case1-exit-zero" "expected exit 0, got $TARGET_RC:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case1-classifies-501-no-entry-needed" "$TARGET_OUTPUT" "#501:"
assert_contains "case1-fetched-notes-for-closed-task-501" "$TARGET_LOG" "/issues/501/notes"
assert_not_contains "case1-open-task-502-excluded" "$TARGET_LOG" "/issues/502/notes"
assert_contains "case1-final-ok-line" "$TARGET_OUTPUT" "SET comparison by iid"

# ===== Case 2: parity mismatch (item 3's own general invariant) =============
# Node #602 carries an `iid` but no `state` key at all — 2 iids, 1 state.
TASKLIST_MISMATCH_FILE="$WORK_DIR/tasklist-mismatch.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"iid":"601","state":"closed"},{"iid":"602"}]}}}}' > "$TASKLIST_MISMATCH_FILE"

run_target "$TASKLIST_MISMATCH_FILE"
if [ "$TARGET_RC" -eq 0 ]; then
  fail "case2-exit-nonzero" "expected a non-zero exit on a parity mismatch, got 0:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case2-refuses-with-pairing-message" "$TARGET_OUTPUT" "must pair 1:1"
assert_contains "case2-names-the-actual-counts" "$TARGET_OUTPUT" "parsed 2 iid value(s) but 1 state value(s)"

# ===== Case 3: genuinely empty milestone (honest OK, not #403's silence) ====
TASKLIST_EMPTY_FILE="$WORK_DIR/tasklist-empty.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[]}}}}' > "$TASKLIST_EMPTY_FILE"

run_target "$TASKLIST_EMPTY_FILE"
if [ "$TARGET_RC" -ne 0 ]; then
  fail "case3-exit-zero" "expected exit 0 on a genuinely empty milestone, got $TARGET_RC:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case3-honest-empty-message" "$TARGET_OUTPUT" "no Task-type items at all"
assert_contains "case3-final-ok-line" "$TARGET_OUTPUT" "SET comparison by iid"

# ===== Case 4: multi-paragraph adoptionEntryText (#403 rework regression) ===
# #701: single-paragraph requires-entry. #702: MULTI-PARAGRAPH requires-entry
# — its own adoptionEntryText carries embedded blank-line paragraph breaks,
# which the ORIGINAL rework-round-1 `wc -l`-over-the-file count miscounted as
# several entries instead of one. #703: no-entry-needed (never counted).
cat > "$FAKE_NOTES_DIR/701.json" <<'JSON'
[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":701,\"issue\":null,\"branch\":\"task/701-x\",\"mr\":910,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"Single-paragraph entry for Task 701.\",\"followUpsText\":\"no follow-ups\"}\n```\n","author":{"username":"test-architect"}}]
JSON
cat > "$FAKE_NOTES_DIR/702.json" <<'JSON'
[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":702,\"issue\":null,\"branch\":\"task/702-x\",\"mr\":911,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"Paragraph one of the entry.\\n\\nParagraph two of the entry.\\n\\nParagraph three of the entry.\",\"followUpsText\":\"no follow-ups\"}\n```\n","author":{"username":"test-architect"}}]
JSON
cat > "$FAKE_NOTES_DIR/703.json" <<'JSON'
[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":703,\"issue\":null,\"branch\":\"task/703-x\",\"mr\":912,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"no adoption entry: nothing consumer-facing here.\",\"followUpsText\":\"no follow-ups\"}\n```\n","author":{"username":"test-architect"}}]
JSON

TASKLIST_MULTI_PARA_FILE="$WORK_DIR/tasklist-multi-para.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"iid":"701","state":"closed"},{"iid":"702","state":"closed"},{"iid":"703","state":"closed"}]}}}}' > "$TASKLIST_MULTI_PARA_FILE"

# A matching adoption file (2 sections, one per requires-entry Task, each
# heading carrying its own iid anchor per adoption/README.md's #404 shape)
# so this case's own run exits 0 on the reconciliation leg too — the point
# under test is the printed COUNT, not the block/no-block outcome.
mkdir -p "$WORK_DIR/adoption"
cat > "$WORK_DIR/adoption/v9.9.9.md" <<'MD'
# v9.9.9

## #701 — Entry one

Covers the first Task.

## #702 — Entry two

Covers the second Task.
MD

run_target "$TASKLIST_MULTI_PARA_FILE"
if [ "$TARGET_RC" -ne 0 ]; then
  fail "case4-exit-zero" "expected exit 0, got $TARGET_RC:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case4-count-is-two-not-line-counted" "$TARGET_OUTPUT" "recorded requires-entry Task(s)) =="
assert_contains "case4-count-value-two" "$TARGET_OUTPUT" "(vs. 2 recorded requires-entry Task(s))"
assert_not_contains "case4-count-not-six" "$TARGET_OUTPUT" "(vs. 6 recorded requires-entry Task(s))"
assert_contains "case4-lists-701" "$TARGET_OUTPUT" "#701:"
assert_contains "case4-lists-702" "$TARGET_OUTPUT" "#702:"
assert_contains "case4-sections-match" "$TARGET_OUTPUT" "MISSING: none"
assert_contains "case4-no-extra" "$TARGET_OUTPUT" "EXTRA: none"

# Clean up the adoption fixture directory so it does not leak into a later
# case's own $WORK_DIR-relative --repo read.
rm -rf "$WORK_DIR/adoption"

# ===== Case 5: embedded '#NNN: ' cross-reference inside adoptionEntryText ===
# (#403 rework r2 regression, kekrop-reviewer MR !445 Major finding.) #810 is
# the ONLY closed Task, classified requires-entry; its own recorded
# adoptionEntryText body carries a SECOND paragraph that itself begins with
# an ordinary cross-reference `#822: ...` — this project's own writing style
# does this routinely (e.g. "Origin: #402, #286, #280"). The r1 consistency
# assert re-derived its count with `grep -cE '^#[0-9]+: ' "$REQUIRES_ENTRY_FILE"`,
# which matches BOTH the `#810: ...` line the loop wrote AND the embedded
# `#822: ...` paragraph inside that same Task's own text — 2 matches for 1
# classified Task — and refused with "internal consistency check failed" on
# this perfectly legitimate run. This case must go RED against the rework r1
# commit (9aba1fe) and GREEN after the r2 fix (a separate control file the
# payload cannot reach). Asserts: exit 0, no false "internal consistency
# check failed" refusal, the count stays 1 (never inflated to 2), and #810
# is still listed.
cat > "$FAKE_NOTES_DIR/810.json" <<'JSON'
[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":810,\"issue\":null,\"branch\":\"task/810-x\",\"mr\":920,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"Paragraph one describing the change.\\n\\n#822: embedded cross-reference to another Task, not a second classified entry.\",\"followUpsText\":\"no follow-ups\"}\n```\n","author":{"username":"test-architect"}}]
JSON

TASKLIST_EMBEDDED_REF_FILE="$WORK_DIR/tasklist-embedded-ref.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"iid":"810","state":"closed"}]}}}}' > "$TASKLIST_EMBEDDED_REF_FILE"

# A matching adoption file (1 section for the 1 requires-entry Task,
# heading carrying its own iid anchor per adoption/README.md's #404 shape)
# so this case's own run exits 0 on the reconciliation leg too — the point
# under test is the internal consistency assert, not the block/no-block
# outcome.
mkdir -p "$WORK_DIR/adoption"
cat > "$WORK_DIR/adoption/v9.9.9.md" <<'MD'
# v9.9.9

## #810 — Entry one

Covers the Task.
MD

run_target "$TASKLIST_EMBEDDED_REF_FILE"
if [ "$TARGET_RC" -ne 0 ]; then
  fail "case5-exit-zero" "expected exit 0, got $TARGET_RC:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_not_contains "case5-no-false-consistency-failure" "$TARGET_OUTPUT" "internal consistency check failed"
assert_contains "case5-count-value-one" "$TARGET_OUTPUT" "(vs. 1 recorded requires-entry Task(s))"
assert_not_contains "case5-count-not-two" "$TARGET_OUTPUT" "(vs. 2 recorded requires-entry Task(s))"
assert_contains "case5-lists-810" "$TARGET_OUTPUT" "#810:"
assert_contains "case5-set-matches" "$TARGET_OUTPUT" "MISSING: none"

rm -rf "$WORK_DIR/adoption"

# ===== Case 6: EQUAL COUNTS OVER UNEQUAL SETS (#404 regression — the v2.0.7
# incident itself, reproduced at small scale) =============================
# Two closed Tasks: #901 (requires-entry, a genuine drafted answer) and #902
# (no-entry-needed, the negative sentinel — never required). The adoption
# file carries exactly ONE section — the same count as the ONE required
# Task (#901) — but its heading anchors a DIFFERENT iid, #903, that was
# never even fetched. The ORIGINAL count-only script printed "matches." and
# exited 0 here: 1 section, 1 recorded entry, equal counts, wrong sets. The
# fix must report #901 MISSING (blocking) and #903 EXTRA (informational),
# and exit non-zero. Must go RED against commit 1f8f93e.
cat > "$FAKE_NOTES_DIR/901.json" <<'JSON'
[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":901,\"issue\":null,\"branch\":\"task/901-x\",\"mr\":930,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"A new hook is available; set FOO=1 to opt in.\",\"followUpsText\":\"no follow-ups\"}\n```\n","author":{"username":"test-architect"}}]
JSON
cat > "$FAKE_NOTES_DIR/902.json" <<'JSON'
[{"id":1,"body":"Execution report.\n\n```json\n{\"schema\":\"kekrop-task-report/1\",\"task\":902,\"issue\":null,\"branch\":\"task/902-x\",\"mr\":931,\"route\":null,\"timing\":null,\"dispatches\":[],\"review\":null,\"qa\":null,\"pipelines\":null,\"code\":null,\"draft\":false,\"adoptionEntryText\":\"no adoption entry: internal refactor\",\"followUpsText\":\"no follow-ups\"}\n```\n","author":{"username":"test-architect"}}]
JSON

TASKLIST_EQUAL_COUNT_UNEQUAL_SET_FILE="$WORK_DIR/tasklist-equal-count-unequal-set.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"iid":"901","state":"closed"},{"iid":"902","state":"closed"}]}}}}' > "$TASKLIST_EQUAL_COUNT_UNEQUAL_SET_FILE"

mkdir -p "$WORK_DIR/adoption"
cat > "$WORK_DIR/adoption/v9.9.9.md" <<'MD'
# v9.9.9

## #903 — A section for the wrong Task entirely

This section's own heading anchors #903, which recorded nothing at all.
MD

run_target "$TASKLIST_EQUAL_COUNT_UNEQUAL_SET_FILE"
if [ "$TARGET_RC" -eq 0 ]; then
  fail "case6-exit-nonzero" "expected a non-zero exit on equal counts over unequal sets, got 0:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case6-equal-counts" "$TARGET_OUTPUT" "1 '## ' section(s)"
assert_contains "case6-equal-counts-vs" "$TARGET_OUTPUT" "(vs. 1 recorded requires-entry Task(s))"
assert_contains "case6-missing-901" "$TARGET_OUTPUT" "MISSING (BLOCKING)"
assert_contains "case6-missing-names-901" "$TARGET_OUTPUT" "#901"
assert_contains "case6-extra-903" "$TARGET_OUTPUT" "EXTRA (informational, never blocks)"
assert_contains "case6-extra-names-903" "$TARGET_OUTPUT" "#903"
assert_contains "case6-final-error" "$TARGET_OUTPUT" "ERROR: adoption notes for 'v9.9.9' are not reconciled"

rm -rf "$WORK_DIR/adoption"

# ===== Case 7: a stale EXTRA heading is reported but never fails (TLS-9) ======
# #901 requires an entry and its heading is present; #903 has a heading but no required Task. Exit 0,
# the extra heading named as informational.
TASKLIST_ONE_REQUIRED_FILE="$WORK_DIR/tasklist-one-required.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"iid":"901","state":"closed"}]}}}}' > "$TASKLIST_ONE_REQUIRED_FILE"
mkdir -p "$WORK_DIR/adoption"
cat > "$WORK_DIR/adoption/v9.9.9.md" <<'MD'
# v9.9.9

## #901 — The required entry

Text.

## #903 — A stale section for a Task that needs none

Text.
MD
run_target "$TASKLIST_ONE_REQUIRED_FILE"
if [ "$TARGET_RC" -ne 0 ]; then
  fail "case7-extra-heading-exit-zero" "a stale extra heading must not fail the run, got exit $TARGET_RC:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case7-extra-reported" "$TARGET_OUTPUT" "EXTRA (informational, never blocks)"
assert_contains "case7-extra-names-903" "$TARGET_OUTPUT" "#903"
assert_contains "case7-missing-none" "$TARGET_OUTPUT" "MISSING: none"
rm -rf "$WORK_DIR/adoption"

# ===== Case 8: a closed Task with no finalized report is `missing` and fails (TLS-9) =====
TASKLIST_NO_REPORT_FILE="$WORK_DIR/tasklist-no-report.json"
printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[{"iid":"950","state":"closed"}]}}}}' > "$TASKLIST_NO_REPORT_FILE"
mkdir -p "$WORK_DIR/adoption"
printf '# v9.9.9\n' > "$WORK_DIR/adoption/v9.9.9.md"
run_target "$TASKLIST_NO_REPORT_FILE"
if [ "$TARGET_RC" -eq 0 ]; then
  fail "case8-missing-task-exit-nonzero" "a closed Task without a finalized report must fail the run, got exit 0:
$(printf '%s\n' "$TARGET_OUTPUT" | sed 's/^/    /')"
fi
assert_contains "case8-names-950" "$TARGET_OUTPUT" "#950"
rm -rf "$WORK_DIR/adoption"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT failing case(s)" >&2
  exit 1
fi

echo "OK: milestone-reconcile-adoption.sh state-parsing cases passed (live lowercase vocabulary classifies correctly [#403 regression], iid/state parity mismatch refuses loudly, a genuinely empty milestone reports OK honestly, a multi-paragraph adoptionEntryText counts as one entry not several [#403 rework r1 regression], an embedded '#NNN: ' cross-reference inside adoptionEntryText never falsely trips the internal consistency assert [#403 rework r2 regression], equal counts over unequal heading-anchor sets is caught and blocks [#404 regression])"
