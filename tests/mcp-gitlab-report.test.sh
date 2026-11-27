#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-1 - a partial-null token split is refused (case 4)
#   REP-DISP-2 - append leaves the window open, patch closes the same entry in place (cases 10, 11, 5)
#   REP-DISP-3 - started and ended are tool-stamped and caller values are refused (cases 10, 11, 15)
#   REP-DISP-5 - agent_id is required at append time (the Task #551 case)
#   REP-DISP-12 - autoClosed with finalizeUpperBound marks the finalize sweep (case 22)
#   REP-DISP-13 - report_finalize closes every open window with an upper bound and returns zeroedSeqs (case 22)
#   REP-MINE-3 - a missing, empty or "none" mined-fields answer is refused (case 16)
#   REP-MINE-4 - a prose value where the schema declares a structure is refused naming the path (case 14)
#   REP-MINE-13 - null where a mined number must be 0 is refused (case 14)
#   REP-SCHEMA-10 - both close-time answers are required and round-trip through the JSON fence (cases 6, 19, 20)
#   REP-CORR-1 - corrections is append-only and keeps the superseded value (case 17)
#   REP-CORR-3 - report_correct_mined_fields refuses a draft, validates per field, appends one entry (case 17)
#   REP-TIME-12 - the fallback write is two-phase locked, a marked Task makes no spend call (case 23)
# ---------------------------------------------------------------------------
# Oracle for the execution-report / park / comment tool family added under
# tooling/mcp-gitlab/tools/ by #254 (parent #248, deps #249/#250/#251/#262):
# report_open, report_append_dispatch, report_finalize, report_get, park_ask,
# park_answer, comment_post, comment_update, comments_list. Same shape and
# spirit as tests/mcp-gitlab-client.test.sh: deliberately at the repository
# ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module (the same
# recipe tests/mcp-gitlab-client.test.sh already uses for gitlab.cjs, one
# layer up: this file drives the TOOL HANDLERS, which build their own client
# via tools/lib/gitlab-context.cjs + gitlab.cjs, against that same stub), and
# a throwaway PAT file written into a scratch directory. Connection facts
# (host/projectId/role/secretsDir) are supplied the way
# tools/lib/gitlab-context.cjs documents: environment variables, never a call
# argument.
#
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#254's own
# "Oracle" text).
#
# Scenarios (per #254's own Oracle section):
#   1. report_open -> report_append_dispatch -> report_finalize in sequence
#      produce a valid document, read back whole by report_get.
#   2. report_open on a still-OPEN draft REUSES it (#513 rework — same note
#      id, "reused": true) rather than refusing; report_open still refuses
#      outright once that same report is genuinely FINALIZED.
#   3. report_append_dispatch: an unknown model family is refused; an unknown
#      *exact version* under a KNOWN family passes (the enum protects the
#      family only, never the free-string id).
#   4. report_append_dispatch: a partial-null token split is refused; a
#      tokens value not equal to the measured sum is refused.
#   5. report_append_dispatch refuses once the report is already finalized
#      (proves the check by construction: this case would flip to a pass if
#      the guard were deleted from report-append-dispatch.cjs).
#   6. report_finalize refuses when either the adoption-entry answer or the
#      follow-ups answer is missing/empty.
#   7. A park comment (park_ask, then park_answer) round-trips non-ASCII
#      (Russian, em-dash) text byte-for-byte through comments_list, which
#      also excludes the report's own comment from that list. (#341)
#      park_answer also adds handoff::answered on the SAME Task, right after
#      posting the note as a second, sequential call (not one atomic
#      request — see case 16) — asserted against the stub's own label
#      state, not merely the tool's own report of success.
#   8. park_ask refuses an unrecognized role and a stage not shaped
#      status::* — each proven a real fence by the same "delete the rule,
#      watch it flip to a pass" reasoning as case 5.
#   9. comment_post / comment_update happy path, round-tripped via
#      comments_list.
#  10. (#302 gap 1, #349) report_append_dispatch always leaves a fresh entry's
#      window open ("ended" is always persisted null at append time — never a
#      caller choice since #349); report_patch_dispatch then closes that SAME
#      entry in place via "close: true" — proven by seq/dispatches-length
#      identity, never a duplicate — and separately merges a measured token
#      split into it. "started"/"ended" are asserted to be server-stamped
#      (a parseable UTC ISO8601 instant between a "before"/"after" bracket
#      read around the call) rather than merely non-empty. Mutation-proof
#      pair: a case that would go red if the fix appended a new entry
#      instead of patching (dispatches.length would grow), and a case that
#      would go red if a patched field were lost (role/kind/model/started
#      must survive a patch untouched).
#  11. (#302 gap 1, #349) report_patch_dispatch refusals: an unknown seq, a
#      patch that sets neither "close: true" nor a token split (nothing to
#      apply), a partial token split, a patch carrying a forbidden key
#      (role/kind/model/started/seq — MR !331 review round 1, thread 1:
#      proves validateDispatchPatch refuses rather than silently drops it —
#      and "ended" itself, since #349: the only way to close a window is
#      the boolean "close" request, a caller-supplied timestamp is refused
#      the same way any other stray key is), and — once finalized — the
#      same already-finalized refusal report_append_dispatch already proves.
#  12. (#352, superseding the former MR !331 review round 1 thread 2 case)
#      report_patch_dispatch still refuses a caller-supplied "autoClosed" key
#      on a patch, exactly like any other forbidden key — that field is
#      settable ONLY by report_finalize's own sweep (Case 22), never by a
#      caller — and mutates nothing on that refusal. report_finalize itself
#      no longer refuses on an open dispatches[] window at all; see Case 22.
#  13. (#302 fold-in, MR !331 round 2) report_append_dispatch refuses an
#      entry carrying a forbidden/stray key (e.g. "seq") the same way
#      report_patch_dispatch's sibling check already refuses one on a patch
#      — mirroring case 11's own "forbidden key" test rather than a second
#      style, and proven mutation-tested by removing the check and watching
#      this case flip to a false pass.
#  14. (#321) report_finalize validates its own `fields` argument (the six
#      mined fields: route/timing/review/qa/pipelines/code) against
#      schemas/kekrop-task-report-1.schema.json field by field, and refuses
#      naming the offending path when a value does not match — a prose
#      string standing in for the declared object/array shape, an
#      unrecognized nested key, or `null` where an unmeasured mined number
#      must be `0`. Since report-finalize.cjs validates `fields` BEFORE ever
#      looking up the report note, every refusal case below runs against a
#      Task with no open report at all — the refusal proves the schema gate
#      fired, not merely that "no report" fired first. Coverage, read off
#      the schema file itself rather than restated by hand where the schema
#      exposes an enumerable shape (the mined-field name list is
#      cross-checked against report-schema.cjs's own MINED_FIELDS export):
#      one wrong-type, one unknown-key and one null-forbidden case per mined
#      field at minimum, plus the exact `fields` payload of each of the six
#      real Tasks (#312/#313/#314/#315/#317/#320) whose reports this Task
#      exists to un-break, run as regressions, plus one end-to-end accepted
#      case with all six fields in their correct, fully-populated shape
#      (including explicit `0`s, never `null`) verified round-tripped
#      byte-for-byte via report_get.
#  15. (#349, superseding the #337/#337-rework TZ-ambiguity and future-value
#      coverage this case used to describe — both are moot once neither tool
#      accepts a caller-supplied "started"/"ended" at all, since every
#      timestamp this server ever writes is its own toISOString() output,
#      always "Z"-suffixed, never naive): a caller supplying "started" on an
#      append, or "ended" on either an append or a patch, is refused outright
#      as an unrecognized/forbidden key; the "ended < started" order guard
#      that used to be proven end-to-end through the tools is now exercised
#      as a direct unit test of the exported validateEndedNotBeforeStarted
#      function, since no supported call path can reach it any more (item 2
#      of #349's own scope: kept as a guard for a misbehaving host clock, not
#      as a reachable refusal); a SECOND report_patch_dispatch call
#      requesting "close: true" on an already-closed seq is refused outright,
#      naming the existing value, while a token-only patch against the same
#      already-closed entry still succeeds (#337 rework, unchanged in
#      spirit).
#  16. (#344) report_finalize's "fields" argument is now REQUIRED, never
#      silently omittable: a call carrying no "fields" key at all is
#      refused ("mined-fields-required"), reproducing agent-core Task
#      #333's own close defect (a malformed call dropped this argument and
#      the tool accepted it anyway, flipping draft:false with every mined
#      field left null) and proving it is now closed; an empty object
#      "{}" is refused the same way ("mined-fields-empty") since it is
#      exactly as silent as an omission. (#478) The literal string "none"
#      — #344's own escape for "nothing to mine" — is now refused too
#      ("mined-fields-none-removed"), naming its own withdrawal: mining
#      runs unconditionally now (#477), so there is no longer a Task this
#      argument can honestly declare has nothing to mine.
#  17. (#344) report_correct_mined_fields: refuses against a report that is
#      still a draft ("report-not-finalized"), against one with no report
#      at all ("report-not-open"), when "reason" is missing/empty, and when
#      "fields" is omitted, an empty object, or the literal string "none"
#      (meaningless for a correction, unlike at finalize) — reusing the
#      exact per-field shape validation report_finalize already applies
#      (proven by one wrong-type case). On a real, already-finalized
#      report: a single-field correction updates the report's own
#      top-level value AND appends one entry to "corrections" carrying a
#      parseable "at", the given "reason", and the exact {from, to} pair
#      (mutation-proof: this goes red if the superseded value is not
#      retained, or if `to` does not match); a SECOND correction on a
#      different field appends a SECOND entry rather than replacing the
#      first (mutation-proof: `corrections.length` must reach 2, and the
#      first entry's own fields must survive byte-for-byte).
#  18. (#341 rework r1) park_answer's own documented failure window: the
#      note POST succeeds and the following handoff::answered label PATCH
#      is made to fail (a stubbed transient 5xx) — proves, against real
#      handler behavior rather than a header comment's own prose, that (a)
#      the answer note still lands, (b) handoff::answered stays unset, and
#      (c) park_answer surfaces the failure as isError:true rather than
#      swallowing it, matching the recovery guidance the rework adds to
#      this file's own header, core/workflow.md §11 and MCP-REP-* (docs/mcp/reports.md).
#  19. (#346, redone by #350) report_get returns "adoptionEntryText" and
#      "followUpsText" alongside the mined "report" object, unconditionally
#      (no flag ever selects a second shape) — the defect this Task closes:
#      those two answers are written by report_finalize but nothing could
#      read them back (comments_list excludes the report comment by design).
#      Before any finalize, both come back `null` (the open-report case,
#      case 1 above). After a real finalize (case 1's own finalize call,
#      adoption text "no adoption entry: internal refactor, no
#      consumer-facing knob introduced" / follow-ups text "no follow-ups"),
#      report_get returns both byte-for-byte — as ordinary fields on the
#      report object itself, inside the JSON fence (#350), never a value
#      re-derived from surrounding prose. A dedicated third Task then
#      round-trips REALISTIC multi-paragraph markdown prose (embedded blank
#      lines, a "**bold**" span, a literal colon) through both fields,
#      proving the round trip is not merely a single-line match.
#  20. (#350) adoptionEntryText/followUpsText round-trip byte-for-byte
#      through the JSON fence for every adversarial shape that used to
#      defeat #346's own prose-paragraph reader — driven through the real
#      report_finalize -> report_get path (there is no longer a separate
#      read-side parser to drive directly; JSON.parse is the whole read side
#      now): an adoption-entry answer that itself contains the literal
#      substring "**Follow-ups:**" (#346's own original reported defect);
#      the harder adversarial form of the same shape, where the embedded
#      text is a genuine-looking "\n\n**Follow-ups:**" paragraph break
#      rather than a same-line substring; the mirrored "unexpected order"
#      case, a follow-ups answer containing an embedded
#      "**Adoption entry:**"-looking paragraph; the symmetric case #346's
#      own review thread named explicitly, a follow-ups answer containing an
#      embedded fenced-code-like "```json" sequence; a multi-line answer on
#      both sides; and a regression case (case20f) that is careful not to
#      overclaim what it demonstrates (a Reviewer finding on this Task's own
#      review, MR !387) — both fields genuinely written, with the adoption
#      answer embedding a full "\n\n**Follow-ups:**"-looking paragraph break
#      for the follow-ups answer. This exact TEXT round-trip already passed
#      under #346's own structure-anchored reader (both fields genuinely
#      present resolves the real boundary correctly there too — the shape
#      #346's rework proved unclosable needs only ONE field genuinely
#      written, which report_finalize's own required-both validation makes
#      unreachable through this real write path at all, so it cannot be
#      exercised here). What case20f actually adds, and what goes red
#      without the #350 fix, are the NEW nested "report.adoptionEntryText"/
#      "report.followUpsText" field assertions — the JSON-fence storage
#      shape itself, which did not exist before this Task.
#  21. (#350 rework r1) report_get returns "legacyAnswersUnrecoverable" —
#      normalized to an explicit boolean, `true` on a report that carries
#      the marker (injected directly into the stub's own note store, the
#      same shape scripts/migrate-report-adoption-followups.cjs writes,
#      since no MCP tool argument ever sets this field itself), `false` on
#      an ordinary finalized report that never carries it, never
#      `undefined` either way.
#  22. (#352) report_finalize sweeps every dispatches[] entry whose window is
#      still open at finalize time instead of refusing: "ended" is set equal
#      to that entry's own "started" (never a guessed positive duration) and
#      the entry is marked "autoClosed": true, then finalization proceeds
#      (draft really does flip to false). Covered, each against a dedicated
#      synthetic report injected directly into the stub (the same technique
#      Case 21 already uses, since report_append_dispatch's own validation
#      cannot produce these shapes): exactly one open window (zeroed, marked,
#      and reported in the tool's own "zeroedSeqs" result); several open
#      windows in the same report, one of which is already closed and must
#      come out completely untouched (no "autoClosed", "ended" unchanged);
#      a report with none open at all (Case 1's own real finalize, reused —
#      "zeroedSeqs" is `[]` and no entry gains "autoClosed"); and a
#      genuinely LEGACY-shaped entry ("model" a bare string rather than
#      {family,id}, no token-split keys present at all, "tokens": null — the
#      real shape of agent-core Task #75's own standing draft, seq 8) swept
#      without choking on it and without "upgrading" any field other than
#      "ended"/"autoClosed", round-tripped via report_get to prove the
#      persisted note (not merely the tool's own return value) carries the
#      swept shape.
#  23. (#513) The exact orphan-creating sequence agent-core Task #510 measured
#      24 real instances of group-wide, reproduced end-to-end and proven
#      closed: report_open opens a draft; a dispatch entry is appended and
#      left open (the owning session "dies" before ever closing or
#      finalizing it); report_open is called AGAIN for the same Task, on a
#      fresh branch (the work "redone") — this REUSES the existing draft
#      (same note id, "reused": true, branch/issue refreshed, the pre-crash
#      dispatch entry preserved byte-for-byte) rather than minting a second
#      note, checked against the stub's own note store directly. The redo
#      then finishes ordinarily (close the pre-crash window, append and close
#      a second entry, finalize) — the finalized report carries BOTH dispatch
#      entries — and a THIRD report_open call, now against a genuinely
#      finalized report, still refuses exactly as before.
#
# Usage: sh tests/mcp-gitlab-report.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-2 — report_append_dispatch stamps started from the server clock
#   MCP-REP-5 — report_finalize mines the fields on every call
#   MCP-REP-6 — report_finalize sweeps an open dispatch window
#   MCP-REP-10 — every report write is schema-validated before it is persisted
#   MCP-REP-12 — report_correct_mined_fields records every change
#   MCP-STAT-6 — park_answer adds handoff::answered as a second call; a failure between is refused
#   MCPT-33 - report_open creates the draft report or reuses the open draft
#   MCPT-34 - report_finalize closes an open report from two caller answers and what it derives
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
SCHEMA_PATH="$REPO_ROOT/tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -f "$SCHEMA_PATH" ] || { echo "ERROR: schema file not found at $SCHEMA_PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way tests/mcp-gitlab-client.test.sh's
# own runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-report-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const TASK_IID = 42;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}
function assertEq(label, actual, expected) {
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const reportOpen = loadTool('report-open.cjs');
const reportAppendDispatch = loadTool('report-append-dispatch.cjs');
const reportPatchDispatch = loadTool('report-patch-dispatch.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
const reportCorrectMinedFields = loadTool('report-correct-mined-fields.cjs');
const reportGet = loadTool('report-get.cjs');
const parkAsk = loadTool('park-ask.cjs');
const parkAnswer = loadTool('park-answer.cjs');
const commentPost = loadTool('comment-post.cjs');
const commentUpdate = loadTool('comment-update.cjs');
const commentsList = loadTool('comments-list.cjs');

const { renderQuestion, renderAnswer } = require(path.join(toolsDir, 'lib', 'park-schema.cjs'));
const {
  MINED_FIELDS,
  renderReportComment,
  validateEndedNotBeforeStarted,
  sweepOpenDispatchWindows,
  isGuessedBoundEntry,
  validateFinalizedCompleteness,
} = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

// Read the ACTUAL schema file (#321) rather than restating its shape by
// hand — a schema/validator drift then shows up as a failing assertion
// here, not as a silent gap between two hand-maintained lists.
const schemaPath = process.env.SCHEMA_PATH;
const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
// "corrections" (#344) is a structural, non-mined field like "dispatches"/
// "draft" — the report_correct_mined_fields audit trail, never a value
// report_finalize's own "fields" argument can carry — so it belongs in this
// exclusion list, not in the mined-field name cross-check below. "outcome"
// (#347) is the same shape of exception for the same reason: it is a
// separate, optional report_finalize argument in its own right (validated
// by validateOutcome, never MINED_FIELDS/validateMinedFields), never a key
// the "fields" argument itself may carry.
// "adoptionEntryText"/"followUpsText" (#350) are the same shape of
// exception as "corrections"/"outcome" below: ordinary, non-mined report
// fields report_finalize sets directly as its own named arguments, never
// values the "fields" argument itself may carry. "legacyAnswersUnrecoverable"
// (#350 rework r1) is the same shape again: it is never set by
// report_finalize/report_correct_mined_fields at all — only
// scripts/migrate-report-adoption-followups.cjs ever writes it, for exactly
// the legacy notes it cannot recover — so it can never be a "fields"-argument
// key either. "tokensUnavailable" (#479, write path replaced by Task #540)
// is the same shape once more: it is an ordinary, non-mined report field
// report_finalize sets directly (SERVER-COMPUTED only, as of Task #540 —
// no caller argument of this name exists at all any more), never a value
// the "fields" argument itself may carry.
// "assertedFields" (#486) is the same shape yet again: report_finalize's own
// named escalation-record argument (mapping a field name to {reason} —
// never the value itself, which lives in that field's own top-level slot),
// never a key the "fields" argument itself may carry.
// "notDispatched" (agent-core Task #558) is the same shape once more: it is
// never written by report_finalize/report_correct_mined_fields at all —
// only tools/lib/round-boundary.cjs's openRound ever appends to it, at
// round-open time — so it can never be a "fields"-argument key either.
// "followUps" (agent-core Task #575) is the same shape yet again: it is
// authored, not mined (report_finalize's own OPTIONAL, separately-named
// "followUps" argument, validated by validateFollowUpsValue, never
// MINED_FIELDS/validateMinedFields), so it can never be a "fields"-argument
// key either — followUpsText's structured sibling, not one more mined field.
const CORE_REPORT_KEYS = [
  'schema',
  'task',
  'issue',
  'branch',
  'mr',
  'dispatches',
  'draft',
  'corrections',
  'outcome',
  'adoptionEntryText',
  'followUpsText',
  'followUps',
  'legacyAnswersUnrecoverable',
  'tokensUnavailable',
  'assertedFields',
  'dispatchesUnavailable',
  'notDispatched',
];
const schemaMinedFieldNames = Object.keys(schema.properties).filter((k) => !CORE_REPORT_KEYS.includes(k));

// Mirrors gitlab.cjs's own predictStoredValue: CR stripped, then ALL
// trailing newlines stripped — GitLab's two documented storage
// transformations, and nothing else. Used below to build the exact expected
// byte-for-byte body rather than settling for a substring containment check
// (a substring match is exactly the anti-pattern this test avoids).
function predictStoredBody(sentText) {
  return sentText.replace(/\r/g, '').replace(/\n+$/, '');
}

// ---- stub GitLab server: one project, notes keyed per Task iid, in memory
// Two Tasks are exercised in this file (TASK_IID for the main flow,
// FIELDS_TASK_IID for the mined-field end-to-end success case below) — note
// ids stay globally unique across both so `findNote` needs no task key.
let notesByTask = {};
let nextId = 1;

function notesFor(taskIid) {
  if (!notesByTask[taskIid]) notesByTask[taskIid] = [];
  return notesByTask[taskIid];
}

function findNote(id) {
  for (const taskIid of Object.keys(notesByTask)) {
    const found = notesByTask[taskIid].find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}

// Labels per Task iid, in memory — added for #341: park_answer.cjs now
// PATCHes the bare issue endpoint (add_labels: handoff::answered) as a
// second, sequential call after posting the answer note, so this stub must
// answer that request too, not just /notes.
let labelsByTask = {};
function labelsFor(taskIid) {
  if (!labelsByTask[taskIid]) labelsByTask[taskIid] = new Set();
  return labelsByTask[taskIid];
}

// #341 rework r1: a one-shot switch letting Case 18 simulate the exact
// failure window the rework documents — createNote succeeds, the following
// label PATCH then fails (a transient 5xx here stands in for a network
// blip) — WITHOUT ever touching park_answer.cjs's own request path. Reset
// to false the moment it fires, so it never leaks into a later case.
let failNextLabelPatch = false;

// Task #676: a one-shot switch letting Case 9b simulate a create response
// that carries NO note id (what a command-only body is suspected to produce:
// GitLab applies the quick action and creates no note). When set to a string,
// the next POST to a Task's notes endpoint answers 201 with exactly that raw
// text (never re-serialized, so verbatim-ness is observable) and stores no
// note. notesRequestLog records every request this stub saw on a notes
// endpoint, so the case can assert that no read-back GET followed.
let rawNextNotePost = null;
const notesRequestLog = [];

// Task #604: report_finalize's own close-time backfill now issues
// add_spent_time POSTs too (tools/lib/close-time-backfill.cjs) — this stub
// must answer that endpoint the same way tests/mcp-gitlab-status.test.sh's
// own stub already does for handoff_signal's #568 write. spentTimeCalls
// logs every POST this stub actually received ({iid, duration, summary}),
// so a case can assert on the summary text (agent-core Task #609: SHORT —
// role/kind/seq/Task-iid/backfilled marker, never the Architect-attribution
// wording, which lives only in the module's own header comment and in the
// report itself), never only on the resulting dispatches[] shape. failAddSpentTimeForIid
// lets one case force the POST itself to fail, to exercise the "failed,
// label/finalize unaffected" path without a real network blip.
const spentTimeCalls = [];
const failAddSpentTimeForIid = new Set();

// Task #477: report_finalize now mines route/timing/review/qa/pipelines/code
// itself, directly from GitLab -- this stub must therefore also answer
// resource_label_events, MR discussions, the pipelines list + per-id
// detail, the MR/project resource (target_branch/default_branch), and
// repository/compare. Every default below is EMPTY/ZERO -- the mechanically
// correct mined answer for a synthetic fixture task this stub genuinely
// never gave any label/discussion/pipeline/commit history, never a
// silently wrong non-zero guess. A case that needs a real mined value
// registers an override in one of these maps -- keyed by task iid / mr iid
// / branch (or a "from|to" compare pair) -- before calling
// reportFinalize.handler. Task #478 adds one more: issueStateByTask, the
// item's own {state, closed_at} -- defaults to open/unclosed, so
// timing.closed mines as this call's own clock unless a case overrides it.
// Task #526 adds two more: mrDiffsByMr/mrCommitsByMr, the MR-backed `code`
// path's OWN endpoints (GET .../merge_requests/:iid/diffs and .../commits)
// -- code mining no longer reads `repository/compare` (nor this stub's own
// `mrResourceByIid`/its `diff_refs`) when an MR exists; `repository/compare`
// (and `compareOverrideByKey` below) is now reached ONLY by the mr-less
// fallback path, exactly as `mrResourceByIid`'s own `diff_refs` default
// stays registered below purely for a case that exercises some OTHER tool
// reading the plain MR resource, never for code mining any more.
let labelEventsByTask = {};
let discussionsByMr = {};
let pipelinesByBranch = {};
let pipelineDetailById = {};
let mrResourceByIid = {};
let compareOverrideByKey = {}; // `${from}|${to}` -> {commits, diffs} -- mr-less `code` fallback only (Task #526)
let mrDiffsByMr = {}; // mr iid -> diffs[] entries (GET merge_requests/:iid/diffs -- Task #526)
let mrCommitsByMr = {}; // mr iid -> commit objects (GET merge_requests/:iid/commits -- Task #526)
let issueStateByTask = {}; // Task #478 -- {state, closed_at} override per task iid
const DEFAULT_BRANCH = 'master';
// #486 rework r1: route/timing must never mine null on a finalized report
// any more (widened from an earlier "code alone" narrowing an
// Architect-and-user audit overturned) -- mineRoute/mineTiming return null
// whenever resource_label_events comes back EMPTY, which every task fixture
// in this file hit by construction before this default existed. A single
// synthetic status::backlog "add" event, present for every task iid unless
// a case registers its own override, keeps every ordinary finalize call in
// this file passing the new close-time/finalize-time completeness check
// without changing what any of those cases actually set out to test.
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];

// agent-core Task #610: close-time-backfill.cjs's own reconciliation reads
// this SAME resource_label_events feed a SECOND time per finalize call (the
// first read is mineReportFields's own route/timing mining, which must
// succeed for finalize to proceed at all) — this lets one case force ONLY
// that second, later read to fail, exercising the "feed unreadable ->
// unconfirmed" branch without breaking mining itself. Count-based, per iid,
// consumed (deleted) the instant it fires.
const labelEventsCallCountForIid = new Map();
const failLabelEventsAtCountForIid = new Map();

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const notesBaseMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/notes(?:/(\\d+))?$'));

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    // Task #477 mining endpoints (see STATE_BLOCK comment above for the
    // empty/zero-default rationale).
    const labelEventsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (labelEventsMatch && req.method === 'GET') {
      const leIid = labelEventsMatch[1];
      const seenCount = (labelEventsCallCountForIid.get(leIid) || 0) + 1;
      labelEventsCallCountForIid.set(leIid, seenCount);
      const failAtCount = failLabelEventsAtCountForIid.get(leIid);
      if (failAtCount !== undefined && seenCount === failAtCount) {
        failLabelEventsAtCountForIid.delete(leIid);
        send(500, { message: 'stub-simulated transient failure (agent-core Task #610, resource_label_events reconciliation read)' });
        return;
      }
      send(200, labelEventsByTask[leIid] || DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/pipelines' && req.method === 'GET') {
      const ref = url.searchParams.get('ref');
      send(200, pipelinesByBranch[ref] || [], { 'X-Next-Page': '' });
      return;
    }
    const pipelineDetailMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/pipelines/(\\d+)$'));
    if (pipelineDetailMatch && req.method === 'GET') {
      const detail = pipelineDetailById[pipelineDetailMatch[1]] || { status: 'success', duration: 0 };
      send(200, Object.assign({ id: Number(pipelineDetailMatch[1]) }, detail));
      return;
    }
    const mrDiscussionsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/discussions$'));
    if (mrDiscussionsMatch && req.method === 'GET') {
      send(200, discussionsByMr[mrDiscussionsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    // Task #526: the MR-backed `code` path's own two endpoints -- replaces
    // the diff_refs-based `repository/compare` call #487 introduced.
    // Default EMPTY (never a silently wrong non-zero guess), same
    // discipline as every other mining endpoint's own default above.
    const mrDiffsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/diffs$'));
    if (mrDiffsMatch && req.method === 'GET') {
      send(200, mrDiffsByMr[mrDiffsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrCommitsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/commits$'));
    if (mrCommitsMatch && req.method === 'GET') {
      send(200, mrCommitsByMr[mrCommitsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrResourceMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)$'));
    if (mrResourceMatch && req.method === 'GET') {
      // Task #487 introduced this route for code mining's own `diff_refs`
      // read; Task #526 moved the MR-backed `code` path onto
      // `mrDiffsMatch`/`mrCommitsMatch` above instead, so this resource is
      // no longer read by mining at all. Left wired (harmless, generic
      // default below) in case some OTHER tool exercised in this same file
      // reads the plain MR resource.
      send(
        200,
        mrResourceByIid[mrResourceMatch[1]] || {
          // Task #1168: mining reads this resource again; changes_count must equal the diffs the stub serves.
          sha: 'generic-head-sha',
          changes_count: String((mrDiffsByMr[mrResourceMatch[1]] || []).length),
          target_branch: DEFAULT_BRANCH,
          diff_refs: { base_sha: DEFAULT_BRANCH, head_sha: 'generic-head-sha' },
        },
      );
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID && req.method === 'GET') {
      send(200, { default_branch: DEFAULT_BRANCH });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && req.method === 'GET') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const cmp = compareOverrideByKey[from + '|' + to] || { commits: [], diffs: [] };
      send(200, cmp);
      return;
    }

    // Task #604: close-time backfill's own add_spent_time POST — matched
    // BEFORE issueMatch below so its own end-anchored `$` regex never
    // swallows this longer path.
    const spentTimeMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/add_spent_time$'));
    if (spentTimeMatch && req.method === 'POST') {
      const iid = Number(spentTimeMatch[1]);
      spentTimeCalls.push({ iid, duration: parsedBody.duration, summary: parsedBody.summary });
      if (failAddSpentTimeForIid.has(iid)) {
        send(500, { message: 'stub-simulated transient failure (Task #604, add_spent_time)' });
        return;
      }
      send(201, { time_estimate: 0, total_time_spent: 99999, human_time_estimate: null, human_total_time_spent: '~' });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)$'));
    // Task #478 mining endpoint: report_finalize now reads the item's own
    // state/closed_at unconditionally, to resolve timing.closed. Default
    // open/unclosed -- the mechanically correct answer for a synthetic
    // fixture task this stub genuinely never closed. A case that needs the
    // "already closed" branch registers an override in issueStateByTask
    // before calling reportFinalize.handler.
    if (issueMatch && req.method === 'GET') {
      send(200, issueStateByTask[issueMatch[1]] || { state: 'opened', closed_at: null });
      return;
    }
    if (issueMatch && req.method === 'PUT') {
      if (failNextLabelPatch) {
        failNextLabelPatch = false;
        send(500, { message: 'stub-simulated transient failure (#341 rework r1, Case 18)' });
        return;
      }
      const labels = labelsFor(issueMatch[1]);
      if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
        parsedBody.add_labels.split(',').forEach((l) => labels.add(l));
      }
      if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') {
        parsedBody.remove_labels.split(',').forEach((l) => labels.delete(l));
      }
      send(200, { iid: Number(issueMatch[1]), labels: Array.from(labels) });
      return;
    }

    if (!notesBaseMatch) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const taskIid = notesBaseMatch[1];
    const notes = notesFor(taskIid);

    notesRequestLog.push(req.method + ' ' + pathname);
    if (!notesBaseMatch[2]) {
      if (req.method === 'GET') {
        // TASK #343: every report/park tool's own note-lookup goes through
        // listNotes (comments-list.cjs), which delegates onto
        // fetchAllPages/restPaginated — now reading X-Next-Page rather than
        // the response's own length to decide "last page".
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      if (req.method === 'POST' && rawNextNotePost !== null) {
        const raw = rawNextNotePost;
        rawNextNotePost = null;
        res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(raw);
        return;
      }
      if (req.method === 'POST') {
        const note = {
          id: nextId++,
          body: parsedBody.body,
          author: { username: 'teststub-architect' },
          created_at: new Date().toISOString(),
        };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const noteId = Number(notesBaseMatch[2]);
      const note = findNote(noteId);
      if (!note) {
        send(404, { message: 'note not found in stub' });
        return;
      }
      if (req.method === 'GET') {
        send(200, note);
        return;
      }
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        send(200, note);
        return;
      }
    }

    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

// ---- old-contract compat seed (MR !386 review thread 3) -------------------
// A pre-#349 run reaches this file's own #349-contract assertions (Case 10
// below and onward) only if the entries several of THEM depend on for a
// later `seq` (e.g. `openSeq`) genuinely exist in dispatches[] — otherwise
// every downstream `dispatches[dispatches.length - 1].seq`/`.find(...)`
// read crashes the whole script with an uncaught TypeError long before the
// assertions the review cited (append-dispatch-started-forbidden,
// append-dispatch-ended-forbidden, both *-server-stamped-now checks,
// patch-dispatch-ended-forbidden, guard-ended-not-before-started-*) ever
// run — reproduced live against the pre-#349 tree (Reviewer's own finding).
// `appendDispatchCompat` makes the PRIMARY call using the NEW (#349)
// contract shape (no "started") first, asserting it under `primaryLabel`
// exactly as before; only if that call itself is refused (the exact,
// expected shape of a run against OLD code, already recorded as a genuine
// FAIL by that same assertion) does it retry with "started" added — the
// shape OLD code required and NEW code refuses as an unknown field, proven
// as its own separate case elsewhere in this file — purely so a REAL entry
// exists for this block's own remaining assertions to keep exercising,
// under either code version, without an undefined-property crash.
async function appendDispatchCompat(entryBase, primaryLabel) {
  const primary = await reportAppendDispatch.handler({ taskIid: TASK_IID, entry: entryBase });
  assertTrue(primaryLabel, primary.isError === false, JSON.stringify(primary));
  if (primary.isError !== false) {
    const compat = await reportAppendDispatch.handler({
      taskIid: TASK_IID,
      entry: Object.assign({}, entryBase, { started: '2026-01-01T00:00:00Z' }),
    });
    assertTrue(
      primaryLabel + '-old-contract-compat-seed-ok',
      compat.isError === false,
      'neither the NEW-contract call above (already recorded by ' + primaryLabel + ') nor this OLD-contract ' +
        'compat retry (adding "started") produced a dispatches[] entry -- refusing to continue this block\'s ' +
        'own downstream assertions without a real seq to exercise: ' + JSON.stringify(compat),
    );
  }
  const report = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  const entry = report.dispatches[report.dispatches.length - 1] || null;
  return { report, entry };
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // Task #540: report_finalize now resolves an unmeasured dispatches[]
  // entry's token split itself, via tools/lib/token-split-resolve.cjs,
  // which by default scans this MACHINE's own real "~/.claude/projects"
  // history. This file's own fixtures never intend to exercise that real
  // filesystem at all — point the override at a directory that never
  // exists, so resolution always and immediately falls through to its own
  // "neither" outcome rather than scanning real, possibly large, local
  // transcript history on whatever machine happens to run this test.
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  // ===== Case 1+2 (#513 rework): report_open, then a second report_open on
  // the SAME still-open draft REUSES it rather than refusing — the
  // redo-after-a-crashed-dispatch case #510 measured 24 times group-wide.
  // Both calls must resolve to the identical note id; only "reused"
  // distinguishes the second call from the first.
  const openRes1 = await reportOpen.handler({ taskIid: TASK_IID, issue: 41, branch: 'task/42-slug' });
  assertTrue('report-open-ok', openRes1.isError === false, 'report_open failed: ' + JSON.stringify(openRes1));
  const openRes1Parsed = JSON.parse(openRes1.content[0].text);
  assertTrue('report-open-first-call-reused-false', openRes1Parsed.reused === false, JSON.stringify(openRes1Parsed));

  const openRes2 = await reportOpen.handler({ taskIid: TASK_IID, issue: 41, branch: 'task/42-slug' });
  assertTrue(
    'report-open-twice-reuses-not-refused',
    openRes2.isError === false,
    'expected the second report_open to REUSE the still-open draft rather than refuse, got: ' + JSON.stringify(openRes2),
  );
  const openRes2Parsed = JSON.parse(openRes2.content[0].text);
  assertTrue('report-open-twice-reused-true', openRes2Parsed.reused === true, JSON.stringify(openRes2Parsed));
  assertEq('report-open-twice-same-note-id', openRes2Parsed.noteId, openRes1Parsed.noteId);
  assertTrue(
    'report-open-twice-no-branch-issue-change-when-identical',
    openRes2Parsed.branchChanged === false && openRes2Parsed.issueChanged === false,
    JSON.stringify(openRes2Parsed),
  );
  // The invariant itself, checked against the stub's own note store directly
  // — never merely against the tool's own claim: exactly one
  // kekrop-task-report/1-shaped note may exist on TASK_IID after the "redo"
  // call.
  const reportShapedNotesAfterReuse = notesFor(TASK_IID).filter((n) => /"schema":\s*"kekrop-task-report\/1"/.test(n.body));
  assertEq('report-open-twice-exactly-one-note-in-store', reportShapedNotesAfterReuse.length, 1);

  const getAfterOpen = await reportGet.handler({ taskIid: TASK_IID });
  assertTrue('report-get-after-open-ok', getAfterOpen.isError === false, JSON.stringify(getAfterOpen));
  const parsedAfterOpen = JSON.parse(getAfterOpen.content[0].text);
  assertTrue('report-get-after-open-draft-true', parsedAfterOpen.report.draft === true, JSON.stringify(parsedAfterOpen));
  assertTrue('report-get-after-open-empty-dispatches', Array.isArray(parsedAfterOpen.report.dispatches) && parsedAfterOpen.report.dispatches.length === 0, JSON.stringify(parsedAfterOpen));
  // Case 19 (#346): before any finalize, neither answer has ever been
  // written — report_get must say so honestly (null), never omit the key.
  assertTrue('report-get-after-open-adoption-null', parsedAfterOpen.adoptionEntryText === null, JSON.stringify(parsedAfterOpen));
  assertTrue('report-get-after-open-followups-null', parsedAfterOpen.followUpsText === null, JSON.stringify(parsedAfterOpen));

  // ===== Case 3: unknown model family refused; unknown version passes =====
  const badFamily = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: { role: 'coder', kind: 'initial', model: { family: 'gpt-nonexistent', id: 'x' } },
  });
  assertTrue(
    'append-dispatch-unknown-family-refused',
    badFamily.isError === true && /model-family/.test(badFamily.content[0].text),
    JSON.stringify(badFamily),
  );

  const newVersion = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-9999-never-seen-before' },
      agent_id: 'agent-new-version',
      session_id: 'session-new-version',
    },
  });
  assertTrue(
    'append-dispatch-unknown-exact-version-passes',
    newVersion.isError === false,
    'a brand-new exact model id under a KNOWN family must be accepted: ' + JSON.stringify(newVersion),
  );
  // Close this entry immediately (#349: every append now leaves the window
  // open — there is no more "manual/backfilled entry, already closed" input
  // shape) so it does not block the finalize flow later in this file.
  //
  // Guarded (MR !386 review thread 3): the append above omits "started",
  // which OLD code required — under OLD code it is refused (already
  // recorded as a clean FAIL by append-dispatch-unknown-exact-version-passes
  // above), leaving no entry to close here. Gated on `newVersion.isError`
  // itself, never inferred from "does dispatches[] happen to be non-empty"
  // — an earlier, unrelated call could leave a stray entry behind, and
  // indexing into it would silently attribute this test's own pass/fail to
  // the WRONG call. This entry is never referenced again once closed, so a
  // clean skip (rather than a compat-seeded retry) is enough to avoid the
  // uncaught-TypeError crash an unguarded read here used to produce
  // (Reviewer's own reproduction against the pre-#349 tree).
  if (newVersion.isError === false) {
    const newVersionReport = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
    const newVersionEntry = newVersionReport.dispatches[newVersionReport.dispatches.length - 1];
    const closeNewVersion = await reportPatchDispatch.handler({ taskIid: TASK_IID, seq: newVersionEntry.seq, patch: { close: true } });
    assertTrue('close-new-version-ok', closeNewVersion.isError === false, JSON.stringify(closeNewVersion));
  } else {
    fail('close-new-version-ok', 'the append above produced no dispatches[] entry to close (see append-dispatch-unknown-exact-version-passes above)');
  }

  // ===== Case 4: partial-null split refused; tokens != sum refused =======
  const partialSplit = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      input: 10, output: 20, cache_read: null, cache_write: 30, cache_write_1h: 0, tokens: 60,
    },
  });
  assertTrue(
    'append-dispatch-partial-split-refused',
    partialSplit.isError === true && /token-split-partial/.test(partialSplit.content[0].text),
    JSON.stringify(partialSplit),
  );

  const sumMismatch = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      input: 10, output: 20, cache_read: 5, cache_write: 30, cache_write_1h: 0, tokens: 999,
    },
  });
  assertTrue(
    'append-dispatch-sum-mismatch-refused',
    sumMismatch.isError === true && /token-sum-mismatch/.test(sumMismatch.content[0].text),
    JSON.stringify(sumMismatch),
  );

  const cacheWriteExceeds = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      input: 10, output: 20, cache_read: 5, cache_write: 30, cache_write_1h: 31, tokens: 65,
    },
  });
  assertTrue(
    'append-dispatch-cache-write-1h-exceeds-refused',
    cacheWriteExceeds.isError === true && /cache-write-1h-exceeds-cache-write/.test(cacheWriteExceeds.content[0].text),
    JSON.stringify(cacheWriteExceeds),
  );

  // ===== Case 13 (#302 fold-in): a forbidden/stray key on entry is refused
  const appendForbiddenKey = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      seq: 999,
    },
  });
  assertTrue(
    'append-dispatch-forbidden-key-refused',
    appendForbiddenKey.isError === true && /dispatch-entry-unknown-field/.test(appendForbiddenKey.content[0].text),
    JSON.stringify(appendForbiddenKey),
  );

  // ===== New (#349 item 1): "started" is no longer caller input at all —
  // an entry carrying it is refused the same way any other stray key is.
  // Mutation-proof: this case would flip from red (under the OLD schema,
  // where "started" was REQUIRED input) to a false pass if the schema
  // regressed to accepting it again.
  const appendStartedForbidden = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T00:00:00Z',
    },
  });
  assertTrue(
    'append-dispatch-started-forbidden',
    appendStartedForbidden.isError === true &&
      /dispatch-entry-unknown-field/.test(appendStartedForbidden.content[0].text) &&
      /started/.test(appendStartedForbidden.content[0].text),
    JSON.stringify(appendStartedForbidden),
  );

  // ===== New (#349 item 1): "ended" is likewise never caller input at
  // append time any more — the #337 "manual/backfilled entry" case (both
  // supplied together) is retired outright, not merely narrowed.
  //
  // "started" is included here too (MR !386 review thread 3), deliberately
  // — not because this case is testing "started", but so that under OLD
  // code (which required "started" and would otherwise refuse this whole
  // call for THAT unrelated reason, never actually reaching a verdict on
  // "ended" itself) the refusal this case checks for is isolated to "ended"
  // specifically. Under NEW code both keys are equally forbidden, so the
  // refusal message still names "ended" regardless — this addition changes
  // nothing about what NEW code is asserted to do.
  const appendEndedForbidden = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T00:00:00Z',
      ended: '2026-01-01T00:00:00Z',
    },
  });
  assertTrue(
    'append-dispatch-ended-forbidden',
    appendEndedForbidden.isError === true &&
      /dispatch-entry-unknown-field/.test(appendEndedForbidden.content[0].text) &&
      /ended/.test(appendEndedForbidden.content[0].text),
    JSON.stringify(appendEndedForbidden),
  );

  // ===== New (agent-core Task #551): "agent_id" is REQUIRED at append time
  // — an otherwise fully valid entry omitting it, or supplying an empty
  // string for it, is refused outright. Checked LAST in validateDispatchEntry
  // (report-schema.cjs), so an entry that is ALSO wrong some other way is
  // refused for that more specific reason first — the two cases below are
  // each valid in every other respect, isolating this one check.
  const appendMissingAgentId = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' } },
  });
  assertTrue(
    'append-dispatch-missing-agent-id-refused',
    appendMissingAgentId.isError === true && /dispatch-entry-agent-id/.test(appendMissingAgentId.content[0].text),
    JSON.stringify(appendMissingAgentId),
  );

  const appendEmptyAgentId = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: '' },
  });
  assertTrue(
    'append-dispatch-empty-agent-id-refused',
    appendEmptyAgentId.isError === true && /dispatch-entry-agent-id/.test(appendEmptyAgentId.content[0].text),
    JSON.stringify(appendEmptyAgentId),
  );

  // ===== New (agent-core Task #613): "session_id" is NO LONGER caller
  // input at all — omitting it never refuses the append (superseding #551's
  // "both required" design; the dedicated environment-controlled coverage
  // for what the server actually PERSISTS in "session_id" lives in
  // tests/mcp-gitlab-dispatch-session-id.test.sh, which controls
  // CLAUDE_CODE_SESSION_ID directly — this in-process run inherits whatever
  // this test process's own environment happens to carry, which is not a
  // fact this file controls or asserts on). A harness-shaped literal is
  // accepted too, never refused, for the identical reason.
  // Both appends below are closed explicitly (report_patch_dispatch,
  // close: true) right after, the same discipline the "validDispatch" case
  // below already follows — never left open, so neither trips the LATER
  // "none open, nothing auto-closed" assertion (Case 22) by picking up an
  // "autoClosed": true marker from a subsequent append's own auto-close
  // sweep instead.
  const appendNoSessionId = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-no-session-id' },
  });
  assertTrue(
    'append-dispatch-missing-session-id-no-longer-refused',
    appendNoSessionId.isError === false,
    JSON.stringify(appendNoSessionId),
  );
  if (appendNoSessionId.isError === false) {
    const noSessionReport = JSON.parse(appendNoSessionId.content[0].text).report;
    const noSessionEntry = noSessionReport.dispatches[noSessionReport.dispatches.length - 1];
    // The persisted value is whatever THIS test process's own environment
    // happens to carry for CLAUDE_CODE_SESSION_ID (a string) or null when it
    // carries none — either is honest; what this call never does any more is
    // REFUSE for the field's absence. The environment-controlled proof of
    // exactly which value gets derived lives in
    // tests/mcp-gitlab-dispatch-session-id.test.sh, not here.
    assertTrue(
      'append-dispatch-no-session-id-persisted-string-or-null',
      noSessionEntry.session_id === null || typeof noSessionEntry.session_id === 'string',
      JSON.stringify(noSessionEntry),
    );
    const closeNoSession = await reportPatchDispatch.handler({ taskIid: TASK_IID, seq: noSessionEntry.seq, patch: { close: true } });
    assertTrue('close-no-session-id-dispatch-ok', closeNoSession.isError === false, JSON.stringify(closeNoSession));
  }

  const appendHarnessSessionId = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      agent_id: 'agent-harness-session-id',
      session_id: 'session_01TWXnE6dPxp94PNcyh4Pegt',
    },
  });
  assertTrue(
    'append-dispatch-harness-shaped-session-id-accepted-not-refused',
    appendHarnessSessionId.isError === false,
    JSON.stringify(appendHarnessSessionId),
  );
  if (appendHarnessSessionId.isError === false) {
    const harnessReport = JSON.parse(appendHarnessSessionId.content[0].text).report;
    const harnessPersistedEntry = harnessReport.dispatches[harnessReport.dispatches.length - 1];
    // The caller's own harness-shaped literal must NEVER survive into the
    // persisted entry — this is the whole point of #612/#613: it is IGNORED,
    // not merely accepted.
    assertTrue(
      'append-dispatch-harness-shaped-session-id-not-persisted-verbatim',
      harnessPersistedEntry.session_id !== 'session_01TWXnE6dPxp94PNcyh4Pegt',
      JSON.stringify(harnessPersistedEntry),
    );
    const closeHarnessSession = await reportPatchDispatch.handler({
      taskIid: TASK_IID,
      seq: harnessPersistedEntry.seq,
      patch: { close: true },
    });
    assertTrue('close-harness-session-id-dispatch-ok', closeHarnessSession.isError === false, JSON.stringify(closeHarnessSession));
  }

  // ===== Case 1 (cont'd): a fully valid dispatch entry is accepted, and
  // "started" is stamped by THIS SERVER's own clock (#349) — never the
  // caller's — a parseable UTC ISO8601 instant close to "now" at call time.
  const beforeValidDispatch = Date.now();
  const validDispatch = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      agent_id: 'agent-valid-dispatch',
      session_id: 'session-valid-dispatch',
      input: 62, output: 2794, cache_read: 1944877, cache_write: 76625, cache_write_1h: 0, tokens: 2024358,
    },
  });
  const afterValidDispatch = Date.now();
  assertTrue('append-dispatch-valid-ok', validDispatch.isError === false, JSON.stringify(validDispatch));
  // Guarded (MR !386 review thread 3): the append above also omits
  // "started" (the exact new-contract shape), so it is refused the same way
  // under OLD code — this is the block the Reviewer's reproduction actually
  // crashed inside of. Gated on `validDispatch.isError` itself, never on
  // "does dispatches[] happen to be non-empty": an earlier, unrelated call
  // in this same file (append-dispatch-started-forbidden, two cases above)
  // legitimately SUCCEEDS under OLD code and leaves its own stray entry
  // behind, so an existence check alone would silently grab THAT entry
  // instead of this append's own (non-existent) result and misattribute
  // the read that follows. Each of the two cited "started-server-stamped"
  // assertions, plus the ended-null/close checks, still get an explicit
  // FAIL recorded below rather than being silently skipped, so a red run
  // against OLD code still shows exactly why each one failed.
  if (validDispatch.isError === false) {
    const reportAfterValidDispatch = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
    const validDispatchEntry = reportAfterValidDispatch.dispatches[reportAfterValidDispatch.dispatches.length - 1];
    assertTrue(
      'append-dispatch-started-server-stamped-utc',
      typeof validDispatchEntry.started === 'string' && /Z$/.test(validDispatchEntry.started),
      JSON.stringify(validDispatchEntry),
    );
    const validDispatchStartedMs = Date.parse(validDispatchEntry.started);
    assertTrue(
      'append-dispatch-started-server-stamped-now',
      validDispatchStartedMs >= beforeValidDispatch && validDispatchStartedMs <= afterValidDispatch,
      'expected "started" between ' + beforeValidDispatch + ' and ' + afterValidDispatch + ', got ' + validDispatchStartedMs,
    );
    assertTrue('append-dispatch-valid-ended-null', validDispatchEntry.ended === null, JSON.stringify(validDispatchEntry));
    // agent-core Task #551: the persisted entry carries the caller's own
    // agent_id back, verbatim — a round-trip proof, not merely that the
    // append call itself did not refuse.
    assertEq('append-dispatch-valid-agent-id-persisted', validDispatchEntry.agent_id, 'agent-valid-dispatch');
    // agent-core Task #613: "session_id" is NEVER the caller's own literal
    // any more — this entry's own append call above supplied
    // "session-valid-dispatch" and it must NOT survive into the persisted
    // entry (superseding the #551 round-trip assertion this replaces).
    assertTrue(
      'append-dispatch-valid-session-id-not-callers-literal',
      validDispatchEntry.session_id !== 'session-valid-dispatch',
      JSON.stringify(validDispatchEntry),
    );
    // Close this entry too (#349: same reasoning as newVersionEntry above)
    // so it does not block the finalize flow later in this file.
    const closeValidDispatch = await reportPatchDispatch.handler({ taskIid: TASK_IID, seq: validDispatchEntry.seq, patch: { close: true } });
    assertTrue('close-valid-dispatch-ok', closeValidDispatch.isError === false, JSON.stringify(closeValidDispatch));
  } else {
    const reason = 'the append above produced no dispatches[] entry (see append-dispatch-valid-ok above)';
    fail('append-dispatch-started-server-stamped-utc', reason);
    fail('append-dispatch-started-server-stamped-now', reason);
    fail('append-dispatch-valid-ended-null', reason);
    fail('close-valid-dispatch-ok', reason);
  }

  // ===== Case 10 (#302 gap 1): append with the token split omitted (open
  // window) — "ended" is ALWAYS null at append time now (#349), never a
  // caller choice.
  // Guarded via appendDispatchCompat (MR !386 review thread 3): `openSeq`
  // below feeds essentially every remaining assertion through the end of
  // this block (report_patch_dispatch refusals, the close/token-merge
  // path, report_finalize's open-window refusal) — an unguarded read here
  // is exactly where the Reviewer's own reproduction against the pre-#349
  // tree crashed with an uncaught TypeError, before any of those
  // downstream assertions (including the four the review cited by name)
  // ever ran. See appendDispatchCompat's own header for the compat-retry
  // shape and why it does not itself weaken the "append-dispatch-open-
  // ended-ok" assertion it still records first.
  const { report: reportAfterOpenAppend, entry: openEntry } = await appendDispatchCompat(
    {
      role: 'reviewer',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      agent_id: 'agent-open-ended',
      session_id: 'session-open-ended',
    },
    'append-dispatch-open-ended-ok',
  );
  const openSeq = openEntry ? openEntry.seq : -1;
  const dispatchCountAfterOpenAppend = reportAfterOpenAppend.dispatches.length;
  const openEntryStarted = openEntry ? openEntry.started : undefined;
  assertTrue(
    'append-dispatch-open-ended-is-null',
    !!openEntry && openEntry.ended === null,
    JSON.stringify(reportAfterOpenAppend),
  );

  // ===== Case 11 (#302 gap 1): report_patch_dispatch refusals ============
  const patchUnknownSeq = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: 999,
    patch: { close: true },
  });
  assertTrue(
    'patch-dispatch-unknown-seq-refused',
    patchUnknownSeq.isError === true && /dispatch-not-found/.test(patchUnknownSeq.content[0].text),
    JSON.stringify(patchUnknownSeq),
  );

  const patchEmpty = await reportPatchDispatch.handler({ taskIid: TASK_IID, seq: openSeq, patch: {} });
  assertTrue(
    'patch-dispatch-empty-refused',
    patchEmpty.isError === true && /dispatch-patch-empty/.test(patchEmpty.content[0].text),
    JSON.stringify(patchEmpty),
  );

  const patchPartialTokens = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: openSeq,
    patch: { input: 10, output: 20, cache_read: null, cache_write: 30, cache_write_1h: 0, tokens: 60 },
  });
  assertTrue(
    'patch-dispatch-partial-tokens-refused',
    patchPartialTokens.isError === true && /token-split-partial/.test(patchPartialTokens.content[0].text),
    JSON.stringify(patchPartialTokens),
  );

  // (MR !331 review round 1, thread 1): a patch carrying a forbidden key
  // (role/kind/model/started/seq — the caller's own live-recorded facts,
  // which this tool must never touch) is refused, naming the offending
  // key(s) — never silently accepted with the extra data quietly dropped,
  // which would read as success to the caller. Mutation-proof: this
  // assertion goes RED if validateDispatchPatch's unknown-key check is
  // removed (the call would then flip to isError:false and silently drop
  // "role").
  const patchForbiddenKey = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: openSeq,
    patch: { close: true, role: 'coder' },
  });
  assertTrue(
    'patch-dispatch-forbidden-key-refused',
    patchForbiddenKey.isError === true &&
      /dispatch-patch-unknown-field/.test(patchForbiddenKey.content[0].text) &&
      /role/.test(patchForbiddenKey.content[0].text),
    JSON.stringify(patchForbiddenKey),
  );

  // ===== New (#349 item 1): "ended" is likewise refused as a forbidden key
  // on a patch — the ONLY way to close a window is now "close: true"; the
  // server, never the caller, stamps the actual timestamp. Mutation-proof:
  // this case would flip from red (under the OLD schema, which accepted
  // "ended" as a real patch field) to a false pass if that acceptance
  // regressed.
  const patchEndedForbidden = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: openSeq,
    patch: { ended: '2026-01-01T00:00:00Z' },
  });
  assertTrue(
    'patch-dispatch-ended-forbidden',
    patchEndedForbidden.isError === true &&
      /dispatch-patch-unknown-field/.test(patchEndedForbidden.content[0].text) &&
      /ended/.test(patchEndedForbidden.content[0].text),
    JSON.stringify(patchEndedForbidden),
  );

  // None of the five refusals above may have mutated the report at all —
  // same "nothing mutated on refusal" discipline every other oracle in this
  // family already proves. In particular, the forbidden-key patches above
  // must not have silently applied their (otherwise-valid) "close: true" —
  // a refused patch applies NOTHING, not "the parts that were OK".
  const reportAfterPatchRefusals = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  assertEq('patch-dispatch-refusals-no-mutation-count', reportAfterPatchRefusals.dispatches.length, dispatchCountAfterOpenAppend);
  assertTrue(
    'patch-dispatch-refusals-still-open',
    reportAfterPatchRefusals.dispatches.find((d) => d.seq === openSeq).ended === null,
    JSON.stringify(reportAfterPatchRefusals),
  );
  assertEq(
    'patch-dispatch-refusals-role-untouched',
    reportAfterPatchRefusals.dispatches.find((d) => d.seq === openSeq).role,
    'reviewer',
  );
  assertEq(
    'patch-dispatch-refusals-started-untouched',
    reportAfterPatchRefusals.dispatches.find((d) => d.seq === openSeq).started,
    openEntryStarted,
  );

  // (#352, superseding the former MR !331 review round 1 thread 2 case):
  // report_finalize no longer refuses while dispatches[] entry `openSeq`
  // still has an open window — it SWEEPS it closed instead. That new
  // behavior is exercised end-to-end on dedicated synthetic reports below
  // (Case 22), not here, because sweeping `openSeq` right now would flip
  // `draft` to `false` on TASK_IID's own report and break every downstream
  // assertion in this file that still expects it open/patchable.
  //
  // What stays provable HERE, on a genuinely open entry, is the OTHER half
  // of #352: `report_patch_dispatch` must still refuse a caller-supplied
  // "autoClosed" key exactly like any other forbidden key — that field is
  // settable ONLY by report_finalize's own sweep, never by a caller.
  // Mutation-proof: this assertion goes RED if validateDispatchPatch's
  // unknown-key check ever grows an exception for "autoClosed".
  const patchAutoClosedForbidden = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: openSeq,
    patch: { close: true, autoClosed: true },
  });
  assertTrue(
    'patch-dispatch-autoclosed-forbidden',
    patchAutoClosedForbidden.isError === true &&
      /dispatch-patch-unknown-field/.test(patchAutoClosedForbidden.content[0].text) &&
      /autoClosed/.test(patchAutoClosedForbidden.content[0].text),
    JSON.stringify(patchAutoClosedForbidden),
  );
  // The refusal must not have mutated the entry at all — still open.
  const reportAfterAutoClosedRefusal = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  assertTrue(
    'patch-dispatch-autoclosed-refusal-still-open',
    reportAfterAutoClosedRefusal.dispatches.find((d) => d.seq === openSeq).ended === null,
    JSON.stringify(reportAfterAutoClosedRefusal),
  );

  // ===== Case 10 (#302 gap 1): "close: true" closes the window IN PLACE, no
  // new entry — "ended" is stamped by THIS SERVER's own clock (#349), never
  // a caller-supplied value (there is no such input any more).
  const beforePatchEnded = Date.now();
  const patchEnded = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: openSeq,
    patch: { close: true },
  });
  const afterPatchEnded = Date.now();
  assertTrue('patch-dispatch-ended-ok', patchEnded.isError === false, JSON.stringify(patchEnded));
  const reportAfterEndedPatch = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  // Mutation-proof: this assertion goes RED if the fix appended a new entry
  // instead of patching the existing one in place.
  assertEq('patch-dispatch-ended-no-new-entry', reportAfterEndedPatch.dispatches.length, dispatchCountAfterOpenAppend);
  const patchedEntryAfterEnded = reportAfterEndedPatch.dispatches.find((d) => d.seq === openSeq);
  assertTrue(
    'patch-dispatch-ended-server-stamped-utc',
    typeof patchedEntryAfterEnded.ended === 'string' && /Z$/.test(patchedEntryAfterEnded.ended),
    JSON.stringify(patchedEntryAfterEnded),
  );
  const patchedEndedMs = Date.parse(patchedEntryAfterEnded.ended);
  assertTrue(
    'patch-dispatch-ended-server-stamped-now',
    patchedEndedMs >= beforePatchEnded && patchedEndedMs <= afterPatchEnded,
    'expected "ended" between ' + beforePatchEnded + ' and ' + afterPatchEnded + ', got ' + patchedEndedMs,
  );
  // Mutation-proof: these three assertions go RED if the patch clobbered the
  // live-recorded facts instead of leaving them untouched (a lost field).
  assertEq('patch-dispatch-ended-role-preserved', patchedEntryAfterEnded.role, 'reviewer');
  assertEq('patch-dispatch-ended-kind-preserved', patchedEntryAfterEnded.kind, 'initial');
  assertEq('patch-dispatch-ended-started-preserved', patchedEntryAfterEnded.started, openEntryStarted);
  assertTrue('patch-dispatch-ended-tokens-still-null', patchedEntryAfterEnded.tokens === null, JSON.stringify(patchedEntryAfterEnded));
  const closedEndedValue = patchedEntryAfterEnded.ended;

  // ===== Case 10 (#302 gap 1): a later patch merges the measured token
  // split into the SAME entry — the two-beat scheme's second correction,
  // applied independently of the "ended" correction above.
  const patchTokens = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: openSeq,
    patch: { input: 100, output: 200, cache_read: 50, cache_write: 25, cache_write_1h: 5, tokens: 375 },
  });
  assertTrue('patch-dispatch-tokens-ok', patchTokens.isError === false, JSON.stringify(patchTokens));
  const reportAfterTokenPatch = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  assertEq('patch-dispatch-tokens-no-new-entry', reportAfterTokenPatch.dispatches.length, dispatchCountAfterOpenAppend);
  const patchedEntryAfterTokens = reportAfterTokenPatch.dispatches.find((d) => d.seq === openSeq);
  assertEq('patch-dispatch-tokens-value-set', patchedEntryAfterTokens.tokens, 375);
  assertEq('patch-dispatch-tokens-input-set', patchedEntryAfterTokens.input, 100);
  // The "ended" correction from the earlier patch must have survived this
  // SECOND, independent patch untouched.
  assertEq('patch-dispatch-tokens-ended-still-set', patchedEntryAfterTokens.ended, closedEndedValue);
  assertEq('patch-dispatch-tokens-role-preserved', patchedEntryAfterTokens.role, 'reviewer');

  // ===== New (#349 item 2): the "ended < started" guard stays in
  // report-schema.cjs as a defense-in-depth check for a misbehaving clock,
  // even though nothing in the supported tool path can reach it any more
  // (both timestamps are now server-stamped by a monotonically increasing
  // clock — see report-patch-dispatch.cjs's own header). Exercised here as
  // a DIRECT unit test of the exported pure function, the only way left to
  // exercise it at all: a genuinely misbehaving clock (the host's system
  // clock stepped backward between the two calls) cannot be reproduced by
  // driving the tool end-to-end.
  const guardOrderOk = validateEndedNotBeforeStarted('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:01.000Z');
  assertTrue('guard-ended-not-before-started-ok', guardOrderOk.ok === true, JSON.stringify(guardOrderOk));
  const guardOrderRefused = validateEndedNotBeforeStarted('2026-01-01T00:00:01.000Z', '2026-01-01T00:00:00.000Z');
  assertTrue(
    'guard-ended-not-before-started-refused',
    guardOrderRefused.ok === false && guardOrderRefused.rule === 'dispatch-window-order',
    JSON.stringify(guardOrderRefused),
  );

  // ===== New (#337 rework, MR !373 review round 1, thread 3; unchanged in
  // spirit by #349): a SECOND report_patch_dispatch call requesting
  // "close: true" once the entry already carries a non-null "ended" is
  // refused, naming the existing value — there is no re-open/re-close path.
  // Proven on a DEDICATED entry.
  // Guarded via appendDispatchCompat (MR !386 review thread 3) — same
  // reasoning as openSeq above: `alreadyClosedSeq` feeds every remaining
  // assertion in this sub-case.
  const { report: reportBeforeAlreadyClosed, entry: alreadyClosedEntry } = await appendDispatchCompat(
    {
      role: 'devops',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      agent_id: 'agent-already-closed',
      session_id: 'session-already-closed',
    },
    'append-for-already-closed-ok',
  );
  const alreadyClosedSeq = alreadyClosedEntry ? alreadyClosedEntry.seq : -1;

  const firstCloseOk = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: alreadyClosedSeq,
    patch: { close: true },
  });
  assertTrue('already-closed-first-close-ok', firstCloseOk.isError === false, JSON.stringify(firstCloseOk));
  const reportAfterFirstClose = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  const firstClosedEnded = reportAfterFirstClose.dispatches.find((d) => d.seq === alreadyClosedSeq).ended;

  // A second "close: true" attempting to re-close it must be refused,
  // naming the existing "ended".
  const secondCloseAttempt = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: alreadyClosedSeq,
    patch: { close: true },
  });
  // Guarded (MR !386 review thread 3): under OLD code the first "close:
  // true" patch above is itself refused ("close" was never a recognized
  // patch field pre-#349, only "ended" was), so `firstClosedEnded` reads
  // `null` here rather than a real timestamp — `String(...)` coerces that
  // to the literal text "null" instead of crashing `.replace()` on it, and
  // the regex then simply fails to match (a genuine, correctly-red result
  // for this assertion, not a crash).
  assertTrue(
    'already-closed-second-close-refused',
    secondCloseAttempt.isError === true &&
      /dispatch-window-already-closed/.test(secondCloseAttempt.content[0].text) &&
      new RegExp(String(firstClosedEnded).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(secondCloseAttempt.content[0].text),
    JSON.stringify(secondCloseAttempt),
  );
  // The refusal must not have mutated the entry — "ended" must still be the
  // FIRST close's value, not a second, later one, and dispatches[] must not
  // grow.
  const reportAfterSecondCloseRefusal = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  assertEq(
    'already-closed-second-close-refusal-ended-unchanged',
    reportAfterSecondCloseRefusal.dispatches.find((d) => d.seq === alreadyClosedSeq).ended,
    firstClosedEnded,
  );
  assertEq(
    'already-closed-second-close-refusal-no-new-entry',
    reportAfterSecondCloseRefusal.dispatches.length,
    reportBeforeAlreadyClosed.dispatches.length,
  );

  // A patch touching ONLY the token split (no "close" key at all) must
  // still succeed against this already-closed entry — the refusal above is
  // specific to re-requesting a close, never a blanket "no more patches on
  // this seq".
  const tokenOnlyPatchAfterClose = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: alreadyClosedSeq,
    patch: { input: 5, output: 5, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 10 },
  });
  assertTrue('already-closed-token-only-patch-still-ok', tokenOnlyPatchAfterClose.isError === false, JSON.stringify(tokenOnlyPatchAfterClose));

  const reportBeforeFinalize = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  const dispatchCountBeforeFinalize = reportBeforeFinalize.dispatches.length;

  // ===== Case 16 (#344, reshaped by #702): finalize with "fields" omitted entirely
  // and NO testsAdded rule declared (agent-core Task #333's own close: a
  // malformed call dropped this argument and report_finalize accepted it
  // anyway, flipping draft:false with every mined field left null). Since
  // #702 omitting "fields" is legitimate — everything it carried is derived
  // from the project config — but the one value with no derivation here,
  // code.tests_added, is still REQUIRED by name, so the #333 defect stays
  // unrepresentable: a call that told the tool nothing about tests still
  // refuses. Mutation-proof: goes RED if validateTestsAddedRequired stops
  // refusing an absent value.
  const finalizeFieldsOmitted = await reportFinalize.handler({
    taskIid: TASK_IID,
    mr: 7,
    adoptionEntryText: 'no adoption entry: internal refactor, no consumer-facing knob introduced',
    followUpsText: 'no follow-ups',
    // "fields" deliberately omitted — the exact shape of the #333 defect.
  });
  assertTrue(
    'finalize-fields-omitted-refused',
    finalizeFieldsOmitted.isError === true && /code-tests-added-required/.test(finalizeFieldsOmitted.content[0].text),
    JSON.stringify(finalizeFieldsOmitted),
  );
  // The refused call must not have mutated draft/mr at all.
  const reportAfterFieldsOmittedRefusal = JSON.parse((await reportGet.handler({ taskIid: TASK_IID })).content[0].text).report;
  assertTrue(
    'finalize-fields-omitted-refusal-still-draft',
    reportAfterFieldsOmittedRefusal.draft === true,
    JSON.stringify(reportAfterFieldsOmittedRefusal),
  );
  assertTrue(
    'finalize-fields-omitted-refusal-mr-unset',
    reportAfterFieldsOmittedRefusal.mr == null,
    JSON.stringify(reportAfterFieldsOmittedRefusal),
  );

  // ===== Case 6: finalize refuses a missing adoption/follow-ups answer ===
  const finalizeNoAdoption = await reportFinalize.handler({
    taskIid: TASK_IID,
    mr: 7,
    adoptionEntryText: '',
    followUpsText: 'no follow-ups',
  });
  assertTrue(
    'finalize-missing-adoption-refused',
    finalizeNoAdoption.isError === true && /adoption-entry/.test(finalizeNoAdoption.content[0].text),
    JSON.stringify(finalizeNoAdoption),
  );

  const finalizeNoFollowUps = await reportFinalize.handler({
    taskIid: TASK_IID,
    mr: 7,
    adoptionEntryText: 'no adoption entry: internal refactor',
    followUpsText: '',
  });
  assertTrue(
    'finalize-missing-followups-refused',
    finalizeNoFollowUps.isError === true && /follow-ups/.test(finalizeNoFollowUps.content[0].text),
    JSON.stringify(finalizeNoFollowUps),
  );

  // ===== Case 1 (cont'd): a valid finalize closes the report =============
  // fields (#477/#478): report_finalize mines route/timing/review/qa/
  // pipelines/code itself now, unconditionally — the value passed here is
  // validated then discarded regardless of its content (only review.cap/
  // qa.cap would ever be honoured), so a trivially valid, meaningless
  // object is enough; "none" no longer exists as an alternative.
  const finalizeOk = await reportFinalize.handler({
    taskIid: TASK_IID,
    mr: 7,
    adoptionEntryText: 'no adoption entry: internal refactor, no consumer-facing knob introduced',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('finalize-ok', finalizeOk.isError === false, JSON.stringify(finalizeOk));

  // ===== Case 2 (#513 rework, cont'd): once the report is genuinely
  // FINALIZED, report_open must still refuse outright — the reuse path
  // above applies only to a still-OPEN draft; calling report_open again
  // after a real close is a caller mistake, not a resumed dispatch.
  const openAfterFinalize = await reportOpen.handler({ taskIid: TASK_IID, issue: 41, branch: 'task/42-slug' });
  assertTrue(
    'report-open-after-finalize-still-refused',
    openAfterFinalize.isError === true && /report-already-open/.test(openAfterFinalize.content[0].text),
    'expected a report-already-open refusal against a FINALIZED report, got: ' + JSON.stringify(openAfterFinalize),
  );

  // ===== Case 22 (#352): "none open" leaves the sweep's own behavior
  // unchanged — every dispatches[] entry on TASK_IID's report was already
  // closed (via report_patch_dispatch, above) before this finalize ran, so
  // the sweep must report zero zeroed seqs and add "autoClosed" to nothing.
  const finalizeOkParsed = JSON.parse(finalizeOk.content[0].text);
  assertTrue(
    'finalize-none-open-zeroed-seqs-empty',
    Array.isArray(finalizeOkParsed.zeroedSeqs) && finalizeOkParsed.zeroedSeqs.length === 0,
    JSON.stringify(finalizeOkParsed),
  );
  assertTrue(
    'finalize-none-open-notes-empty',
    Array.isArray(finalizeOkParsed.notes) && finalizeOkParsed.notes.length === 0,
    JSON.stringify(finalizeOkParsed.notes),
  );
  assertTrue(
    'finalize-none-open-no-autoclosed-entries',
    finalizeOkParsed.report.dispatches.every((d) => d.autoClosed === undefined),
    JSON.stringify(finalizeOkParsed.report.dispatches),
  );

  const getAfterFinalize = await reportGet.handler({ taskIid: TASK_IID });
  const parsedAfterFinalize = JSON.parse(getAfterFinalize.content[0].text);
  assertTrue('report-get-after-finalize-draft-false', parsedAfterFinalize.report.draft === false, JSON.stringify(parsedAfterFinalize));
  assertTrue('report-get-after-finalize-mr-set', parsedAfterFinalize.report.mr === 7, JSON.stringify(parsedAfterFinalize));
  // Case 19 (#346): the exact adoption-entry/follow-ups text just passed to
  // report_finalize above must now be readable back through report_get —
  // the whole defect this Task closes, proven on the real finalize call
  // already exercised by case 1 rather than a synthetic one.
  assertEq(
    'report-get-after-finalize-adoption-text',
    parsedAfterFinalize.adoptionEntryText,
    'no adoption entry: internal refactor, no consumer-facing knob introduced',
  );
  assertEq('report-get-after-finalize-followups-text', parsedAfterFinalize.followUpsText, 'no follow-ups');
  assertEq('report-get-after-finalize-dispatch-count', parsedAfterFinalize.report.dispatches.length, dispatchCountBeforeFinalize);
  // Task #477/#478: report_finalize mines every field unconditionally now —
  // qa mines null (no "qa" role ever dispatched on this Task, review/qa's
  // own null-is-legitimate rule), but route/timing/review/pipelines/code all
  // mine the stub's own real (non-empty/zero) shapes rather than staying
  // null, because TASK_IID DOES carry an mr, a branch, AND (#486 rework r1)
  // a default resource_label_events fixture: never confused with "nothing
  // to mine" any more, the whole premise the withdrawn fields: "none"
  // sentinel used to rest on, and never a silent null the finalized
  // completeness gate would otherwise refuse.
  assertTrue('report-get-after-finalize-qa-null', parsedAfterFinalize.report.qa === null, JSON.stringify(parsedAfterFinalize));
  assertEq('report-get-after-finalize-route-mined', JSON.stringify(parsedAfterFinalize.report.route), JSON.stringify(['backlog']));
  assertTrue(
    'report-get-after-finalize-timing-mined',
    parsedAfterFinalize.report.timing !== null && typeof parsedAfterFinalize.report.timing === 'object',
    JSON.stringify(parsedAfterFinalize.report.timing),
  );
  assertEq(
    'report-get-after-finalize-timing-created',
    parsedAfterFinalize.report.timing.created,
    '2026-01-01T00:00:00.000Z',
  );
  assertEq(
    'report-get-after-finalize-review-mined',
    JSON.stringify(parsedAfterFinalize.report.review),
    // cap: 3 -- the vendored default (#702: no reworkCap declared, no caller value)
    JSON.stringify({ rounds: [{ round: 1, threads: 0, by_severity: { blocker: 0, critical: 0, major: 0, minor: 0 } }], cap: 3 }),
  );
  assertEq('report-get-after-finalize-pipelines-mined', JSON.stringify(parsedAfterFinalize.report.pipelines), JSON.stringify([]));
  assertEq(
    'report-get-after-finalize-code-mined',
    JSON.stringify(parsedAfterFinalize.report.code),
    // tests_added: 0 -- the AUTHORED value this call's own "fields.code"
    // supplied (agent-core Issue #606 / Task #607), merged onto the
    // freshly-mined all-zero object rather than discarded with the rest.
    JSON.stringify({ commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], loc_unmeasured_reason: null, tests_added: 0 }),
  );

  // ===== Case 5: append_dispatch refuses once already finalized ==========
  // (an otherwise-valid entry — #551's own agent_id/session_id requirement
  // must not mask this refusal behind a different one).
  const appendAfterFinalize = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      agent_id: 'agent-after-finalize',
      session_id: 'session-after-finalize',
    },
  });
  assertTrue(
    'append-dispatch-after-finalize-refused',
    appendAfterFinalize.isError === true && /report-already-finalized/.test(appendAfterFinalize.content[0].text),
    JSON.stringify(appendAfterFinalize),
  );

  // ===== Case 11 (#302 gap 1): patch_dispatch refuses once already
  // finalized — the same "a finalized report is never touched" invariant
  // report_append_dispatch already proves above.
  const patchAfterFinalize = await reportPatchDispatch.handler({
    taskIid: TASK_IID,
    seq: openSeq,
    patch: { close: true },
  });
  assertTrue(
    'patch-dispatch-after-finalize-refused',
    patchAfterFinalize.isError === true && /report-already-finalized/.test(patchAfterFinalize.content[0].text),
    JSON.stringify(patchAfterFinalize),
  );

  // ===== Case 8: park_ask refuses an unrecognized role / a bad stage =====
  const badRole = await parkAsk.handler({ taskIid: TASK_IID, role: 'no-such-role', stage: 'status::impl', text: 'q?' });
  assertTrue(
    'park-ask-bad-role-refused',
    badRole.isError === true && /park-ask-role/.test(badRole.content[0].text),
    JSON.stringify(badRole),
  );

  const badStage = await parkAsk.handler({ taskIid: TASK_IID, role: 'coder', stage: 'impl', text: 'q?' });
  assertTrue(
    'park-ask-bad-stage-refused',
    badStage.isError === true && /park-ask-stage/.test(badStage.content[0].text),
    JSON.stringify(badStage),
  );

  // ===== Case 7: a park comment round-trips non-ASCII text ===============
  const russianQuestion = 'Продолжать без покрытия тестами — да или нет? Решение важное — не гадаю.';
  const askRes = await parkAsk.handler({ taskIid: TASK_IID, role: 'coder', stage: 'status::impl', text: russianQuestion });
  assertTrue('park-ask-ok', askRes.isError === false, JSON.stringify(askRes));
  const askedAt = JSON.parse(askRes.content[0].text).asked;
  const expectedQuestionBody = predictStoredBody(
    renderQuestion({ taskIid: TASK_IID, role: 'coder', stage: 'status::impl', text: russianQuestion, asked: askedAt }),
  );

  const russianAnswer = 'Да, продолжай — приемлемо в этом случае.';
  const answerRes = await parkAnswer.handler({ taskIid: TASK_IID, text: russianAnswer, recordedFromChat: true });
  assertTrue('park-answer-ok', answerRes.isError === false, JSON.stringify(answerRes));
  // #341: park_answer adds handoff::answered right after the note, as a
  // second sequential call (not one atomic request — see Case 18 below for
  // the failure window between the two).
  assertTrue('park-answer-reports-handoff-answered', JSON.parse(answerRes.content[0].text).handoffAnswered === true, JSON.stringify(answerRes));
  assertTrue(
    'park-answer-sets-handoff-answered-label',
    labelsFor(String(TASK_IID)).has('handoff::answered'),
    'expected handoff::answered on the stub after park_answer, got: ' + JSON.stringify(Array.from(labelsFor(String(TASK_IID)))),
  );
  const answeredAt = JSON.parse(answerRes.content[0].text).answered;
  const expectedAnswerBody = predictStoredBody(
    renderAnswer({ taskIid: TASK_IID, text: russianAnswer, answered: answeredAt, recordedFromChat: true }),
  );

  const listAfterPark = await commentsList.handler({ taskIid: TASK_IID });
  assertTrue('comments-list-after-park-ok', listAfterPark.isError === false, JSON.stringify(listAfterPark));
  const conversation = JSON.parse(listAfterPark.content[0].text).comments;
  assertTrue(
    'comments-list-excludes-report',
    conversation.every((c) => !/kekrop-task-report\/1/.test(c.body)),
    'the report comment leaked into comments_list: ' + JSON.stringify(conversation),
  );
  assertTrue(
    'park-question-roundtrips-byte-exact',
    conversation.some((c) => c.body === expectedQuestionBody),
    'the Russian question text did not round-trip byte-exact: ' + JSON.stringify(conversation),
  );
  assertTrue(
    'park-answer-roundtrips-byte-exact',
    conversation.some((c) => c.body === expectedAnswerBody),
    'the Russian answer text (with recorded_from_chat:true) did not round-trip byte-exact: ' + JSON.stringify(conversation),
  );

  // ===== Case 18: park_answer's own documented failure window (#341 rework
  // r1) — createNote succeeds, the following label PATCH fails. Proves,
  // against real handler behavior rather than the header comment's own
  // prose: (a) the answer note still lands even though the overall call is
  // refused, (b) handoff::answered is NOT set, (c) the tool surfaces the
  // failure as isError:true rather than swallowing it. =====================
  const FAILURE_TASK_IID = 4341;
  failNextLabelPatch = true;
  const failedAnswerRes = await parkAnswer.handler({ taskIid: FAILURE_TASK_IID, text: 'answer text', recordedFromChat: true });
  assertTrue(
    'park-answer-surfaces-label-patch-failure',
    failedAnswerRes.isError === true,
    'expected park_answer to refuse once the label PATCH fails, got: ' + JSON.stringify(failedAnswerRes),
  );
  assertTrue(
    'park-answer-failure-note-still-posted',
    notesFor(String(FAILURE_TASK_IID)).length === 1,
    'expected the answer note to have posted despite the later label-patch failure, got: ' +
      JSON.stringify(notesFor(String(FAILURE_TASK_IID))),
  );
  assertTrue(
    'park-answer-failure-label-not-set',
    !labelsFor(String(FAILURE_TASK_IID)).has('handoff::answered'),
    'expected handoff::answered to be ABSENT after the simulated label-patch failure, got: ' +
      JSON.stringify(Array.from(labelsFor(String(FAILURE_TASK_IID)))),
  );
  assertTrue('park-answer-failure-flag-consumed', failNextLabelPatch === false, 'the one-shot failure switch should self-reset');

  // ===== Case 9: comment_post / comment_update happy path =================
  const postRes = await commentPost.handler({ taskIid: TASK_IID, text: 'a plain, unvalidated comment' });
  assertTrue('comment-post-ok', postRes.isError === false, JSON.stringify(postRes));
  const postedNoteId = JSON.parse(postRes.content[0].text).noteId;

  const updateRes = await commentUpdate.handler({ taskIid: TASK_IID, noteId: postedNoteId, text: 'edited in place' });
  assertTrue('comment-update-ok', updateRes.isError === false, JSON.stringify(updateRes));

  const listAfterComment = await commentsList.handler({ taskIid: TASK_IID });
  const conversation2 = JSON.parse(listAfterComment.content[0].text).comments;
  assertTrue(
    'comment-update-visible-in-list',
    conversation2.some((c) => c.id === postedNoteId && c.body === 'edited in place'),
    JSON.stringify(conversation2),
  );

  // ===== Case 9b (#676): a successful create response with no note id =====
  // Raw text deliberately carries spacing JSON.stringify would not produce,
  // so only a verbatim pass-through can satisfy the equality below.
  const NO_ID_RAW = '{"commands_changes":{"subscription_event":"subscribe"},"summary":["Subscribed to notifications."]}';
  rawNextNotePost = NO_ID_RAW;
  const notesRequestsBefore = notesRequestLog.length;
  const noIdRes = await commentPost.handler({ taskIid: TASK_IID, text: '/subscribe' });
  assertTrue('comment-post-no-id-not-an-error', noIdRes.isError === false, JSON.stringify(noIdRes));
  const noIdOut = noIdRes.isError === false ? JSON.parse(noIdRes.content[0].text) : {};
  assertEq('comment-post-no-id-note-created-false', noIdOut.noteCreated, false);
  assertEq('comment-post-no-id-http-status', noIdOut.statusCode, 202);
  assertEq('comment-post-no-id-raw-body-verbatim', noIdOut.responseBody, NO_ID_RAW);
  assertTrue('comment-post-no-id-no-note-id-key', !('noteId' in noIdOut), JSON.stringify(noIdOut));
  assertEq(
    'comment-post-no-id-exactly-one-request-no-readback',
    JSON.stringify(notesRequestLog.slice(notesRequestsBefore)),
    JSON.stringify(['POST /api/v4/projects/' + PROJECT_ID + '/issues/' + TASK_IID + '/notes']),
  );
  assertEq('comment-post-no-id-stored-nothing', rawNextNotePost, null);

  // ===== Case 14 (#321): report_finalize validates `fields` mined shapes ==
  // Cross-check against the schema FILE itself, not a restated hand list:
  // report-schema.cjs's own MINED_FIELDS export must name exactly the
  // schema's own top-level properties, minus the seven core report fields.
  assertEq(
    'mined-fields-name-list-matches-schema',
    JSON.stringify(MINED_FIELDS.slice().sort()),
    JSON.stringify(schemaMinedFieldNames.slice().sort()),
  );

  // report-finalize.cjs validates `fields` BEFORE ever looking up the
  // report note (read the source: the fields check runs ahead of
  // findReportNote), so every refusal case below is safe to run against a
  // taskIid that carries no report at all — a refusal here proves the
  // schema gate itself fired, not merely that "no report" fired first.
  const DUMMY_TASK_IID = 9999;
  function finalizeWithFields(fields) {
    return reportFinalize.handler({
      taskIid: DUMMY_TASK_IID,
      mr: null,
      adoptionEntryText: 'no adoption entry: test payload',
      followUpsText: 'no follow-ups',
      fields,
    });
  }
  async function assertFieldsRefused(label, fields, rulePattern) {
    const res = await finalizeWithFields(fields);
    assertTrue(
      label,
      res.isError === true && rulePattern.test(res.content[0].text),
      'expected refusal matching ' + rulePattern + ', got: ' + JSON.stringify(res),
    );
  }

  // ---- fields itself: wrong type / unknown top-level key -----------------
  await assertFieldsRefused('fields-not-object-refused', 'a plain string', /mined-fields\b/);
  await assertFieldsRefused('fields-unknown-top-key-refused', { bogusTopLevelKey: 1 }, /mined-fields-unknown-key/);

  // (#344) fields={} is now refused outright, naming "mined-fields-empty" —
  // an empty object is exactly as silent as an omitted argument, the same
  // defect this Task closes, so it is refused the same way rather than
  // treated as a no-op that reaches the "no report" refusal next. Mutation-
  // proof: this assertion goes RED (falling through to report-not-open
  // instead) if the empty-object check is removed from
  // validateMinedFieldsShape.
  const emptyFieldsRes = await finalizeWithFields({});
  assertTrue(
    'fields-empty-object-refused',
    emptyFieldsRes.isError === true && /mined-fields-empty/.test(emptyFieldsRes.content[0].text),
    JSON.stringify(emptyFieldsRes),
  );

  // (#344, reshaped by #702) fields omitted entirely is no longer refused for
  // being omitted: it now reaches the report lookup, and refuses there for
  // DUMMY_TASK_IID having no report.
  const omittedFieldsRes = await reportFinalize.handler({
    taskIid: DUMMY_TASK_IID,
    mr: null,
    adoptionEntryText: 'no adoption entry: test payload',
    followUpsText: 'no follow-ups',
  });
  assertTrue(
    'fields-omitted-reaches-report-lookup',
    omittedFieldsRes.isError === true && /report-not-open/.test(omittedFieldsRes.content[0].text),
    JSON.stringify(omittedFieldsRes),
  );

  // (#478) fields: 'none' — #344's own sentinel, withdrawn once mining
  // became unconditional (#477) — is now refused OUTRIGHT, naming what
  // replaced it, and BEFORE ever reaching DUMMY_TASK_IID's "no report"
  // refusal (proving the check fires on its own, never merely because no
  // report happens to exist for this task). Mutation-proof: this assertion
  // goes RED (falling through to report-not-open instead) if the "none"
  // check is removed from validateMinedFields.
  const noneFieldsRes = await finalizeWithFields('none');
  assertTrue(
    'fields-none-sentinel-now-refused',
    noneFieldsRes.isError === true && /mined-fields-none-removed/.test(noneFieldsRes.content[0].text),
    JSON.stringify(noneFieldsRes),
  );

  // ---- route: array of stage strings, or null -----------------------------
  await assertFieldsRefused(
    'route-wrong-type-refused',
    { route: 'coder -> reviewer -> rework(coder) -> reviewer -> merge; no QA (role not dispatched in this repository, workflow_overrides.md 11)' },
    /mined-field-type/,
  );
  await assertFieldsRefused('route-item-wrong-type-refused', { route: ['backlog', 1] }, /mined-field-type/);
  await assertFieldsRefused('route-item-null-refused', { route: ['backlog', null] }, /mined-field-type/);

  // ---- timing: object|null with created/closed/stage_seconds/awaiting_answer
  await assertFieldsRefused(
    'timing-wrong-type-refused',
    { timing: 'dispatched and closed 2026-08-27, same session' },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'timing-unknown-key-refused',
    { timing: { created: 'x', bogus_extra_field: 'y' } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'timing-stage-seconds-wrong-type-refused',
    { timing: { stage_seconds: { impl: 'a lot' } } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'timing-stage-seconds-null-refused',
    { timing: { stage_seconds: { impl: null } } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'timing-awaiting-answer-unknown-key-refused',
    { timing: { awaiting_answer: { parks: 0, bogus: 1 } } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'timing-awaiting-answer-parks-null-refused',
    { timing: { awaiting_answer: { parks: null } } },
    /mined-field-type/,
  );

  // ---- review: object|null with cap/rounds[].{round,threads,rejected,by_severity}
  await assertFieldsRefused(
    'review-wrong-type-refused',
    {
      review:
        "1 rework round, 1 blocking thread (Minor, AGENTS.md Part 1 \u00a72 orthodoxy \u2014 validateRevendorBranch exported but never invoked); " +
        "resolved by wiring it into main()'s CLI dispatch with a matching test pair; review::approved on !343",
    },
    /mined-field-type/,
  );
  await assertFieldsRefused('review-unknown-top-key-refused', { review: { cap: 3, bogus: 1 } }, /mined-field-type/);
  await assertFieldsRefused('review-rounds-wrong-type-refused', { review: { rounds: 'one round, no findings' } }, /mined-field-type/);
  await assertFieldsRefused(
    'review-round-unknown-key-refused',
    { review: { rounds: [{ round: 1, bogus: 1 }] } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'review-round-threads-null-refused',
    { review: { rounds: [{ round: 1, threads: null }] } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'review-round-by-severity-unknown-key-refused',
    { review: { rounds: [{ round: 1, by_severity: { blocker: 0, bogus: 1 } }] } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'review-round-by-severity-blocker-null-refused',
    { review: { rounds: [{ round: 1, by_severity: { blocker: null } }] } },
    /mined-field-type/,
  );

  // ---- qa: same shape as review but bugs/red_tests instead of threads ----
  await assertFieldsRefused('qa-wrong-type-refused', { qa: 'not applicable \u2014 QA is not dispatched in this repository' }, /mined-field-type/);
  await assertFieldsRefused('qa-unknown-top-key-refused', { qa: { cap: 3, bogus: 1 } }, /mined-field-type/);
  await assertFieldsRefused('qa-round-unknown-key-refused', { qa: { rounds: [{ round: 1, bogus: 1 }] } }, /mined-field-type/);
  await assertFieldsRefused('qa-round-bugs-null-refused', { qa: { rounds: [{ round: 1, bugs: null }] } }, /mined-field-type/);
  await assertFieldsRefused(
    'qa-round-by-severity-unknown-key-refused',
    { qa: { rounds: [{ round: 1, by_severity: { major: 0, bogus: 1 } }] } },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'qa-round-by-severity-major-null-refused',
    { qa: { rounds: [{ round: 1, by_severity: { major: null } }] } },
    /mined-field-type/,
  );

  // ---- pipelines: array|null of {id,kind,status,seconds} ------------------
  await assertFieldsRefused(
    'pipelines-wrong-type-refused',
    { pipelines: '2988 success (62cce5d), 2989 success (026e168); merged at 1508aa0d' },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'pipelines-item-unknown-key-refused',
    { pipelines: [{ id: 1, kind: 'branch', status: 'success', seconds: 5, bogus: 1 }] },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'pipelines-item-seconds-null-refused',
    { pipelines: [{ id: 1, kind: 'branch', status: 'success', seconds: null }] },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'pipelines-item-kind-invalid-refused',
    { pipelines: [{ id: 1, kind: 'nightly', status: 'success', seconds: 5 }] },
    /mined-field-type/,
  );
  await assertFieldsRefused(
    'pipelines-item-id-wrong-type-refused',
    { pipelines: [{ id: '1', kind: 'branch', status: 'success', seconds: 5 }] },
    /mined-field-type/,
  );

  // ---- code: object|null with commits/files_changed/loc_added/loc_removed/modules/tests_added
  await assertFieldsRefused(
    'code-wrong-type-refused',
    {
      code:
        'tooling/mcp-gitlab/policy.cjs (DEFAULT_REVENDOR_BRANCH_PATTERN as a third shipped default, optional naming.extra-branches ' +
        'in the project-config schema, shared validateBranchName enumerating every pattern tried, revendor-branch CLI case)',
    },
    /mined-field-type/,
  );
  await assertFieldsRefused('code-unknown-key-refused', { code: { commits: 1, bogus: 1 } }, /mined-field-type/);
  await assertFieldsRefused('code-commits-null-refused', { code: { commits: null } }, /mined-field-type/);
  await assertFieldsRefused('code-modules-wrong-type-refused', { code: { modules: 'core, tooling' } }, /mined-field-type/);
  await assertFieldsRefused('code-modules-item-wrong-type-refused', { code: { modules: [1] } }, /mined-field-type/);

  // ---- Regressions: the exact `fields` payload of the six real, broken
  // reports (#312/#313/#314/#315/#317/#320) this Task exists to un-break —
  // every one of the six mined fields on each Task was written as prose,
  // never a structured value; report_finalize must refuse every one. Since
  // `route` is validated first (MINED_FIELDS order) and is prose on all
  // six, every case below refuses on "mined-field-type" naming "route".
  const brokenFields312 = {
    route: `backlog -> ready -> impl -> review -> (rework r1) impl -> review -> close; QA not dispatched (workflow_overrides.md \u00a711)`,
    timing: `2026-08-27, single session; 5 dispatches, ~26 min wall clock from first dispatch to merge`,
    review: `1 rework round, 1 blocking thread (Minor, AGENTS.md Part 1 \u00a72 orthodoxy \u2014 validateRevendorBranch exported but never invoked); resolved by wiring it into main()'s CLI dispatch with a matching test pair; review::approved on !343`,
    qa: `not applicable \u2014 QA is not dispatched in this repository`,
    pipelines: `2988 success (62cce5d), 2989 success (026e168); merged at 1508aa0d`,
    code: `tooling/mcp-gitlab/policy.cjs (DEFAULT_REVENDOR_BRANCH_PATTERN as a third shipped default, optional naming.extra-branches in the project-config schema, shared validateBranchName enumerating every pattern tried, revendor-branch CLI case), tools/branch-create.cjs and tools/lib/mr-support.cjs now call the shared validator, tests/mcp-gitlab-policy.test.sh, .claude/project_params.md \u00a73 reconciled`,
  };
  const brokenFields313 = {
    route: `coder -> reviewer -> rework(coder) -> reviewer -> merge; no QA (role not dispatched in this repository, workflow_overrides.md 11)`,
    timing: `dispatched and closed 2026-08-27, same session`,
    review: `1 blocking finding (Major), round 1, found by mutation rather than by reading: the Reviewer replaced the anchored pattern in mr-merge.cjs with an unanchored copy and observed all 20 original cases still pass \u2014 the table could not distinguish an anchored match from a substring one, because no case used a branch name embedding the pattern. The exemption itself was already correctly narrow (verified against task/1-chore/agent-core-v1.0.0, chore/agent-core-v1.0.0-evil, xchore/agent-core-v1.0.0, and an embedded newline); what was missing was anything holding it narrow. Fixed by cases 21-23; the Reviewer reproduced the mutation check on the fix (12 failing assertions, all confined to 21-23) before approving. CORRECTION recorded here rather than dropped: a premise the Architect stated in the rework dispatch was wrong \u2014 a $-anchored JS regex without the m flag does NOT match before a trailing newline (that is Perl behaviour). The Coder caught it and the Reviewer re-verified it independently in node. Case 23 remains a valid anchoring discriminator, but for the opposite reason to the one given: the anchored pattern refuses it outright, while an unanchored substring search would find the pattern inside and wrongly exempt it. The case's own comment states the corrected reason.`,
    qa: `not applicable \u2014 QA is not dispatched in this repository`,
    pipelines: `3002 success (28s) on bd30f27; 3003 success (24s) on da1fcc1.`,
    code: `tooling/mcp-gitlab/tools/mr-merge.cjs (approval + qa legs exempted for the re-vendor branch pattern, imported from policy.cjs rather than re-spelled, per the #249 bind-by-require precedent) + tests/mcp-gitlab-merge.test.sh (source_branch added to baseMr; cases 15-23). policy.cjs unmodified; nothing under .claude/, tooling/hooks/, tooling/commands/, core/commands/.`,
  };
  const brokenFields314 = {
    route: `coder -> reviewer -> merge, no rework round; no QA (role not dispatched in this repository, workflow_overrides.md 11). Ran in the main checkout in parallel with #317 in a linked worktree.`,
    timing: `dispatched and closed 2026-08-27, same session`,
    review: `Approved with no findings, on an independently re-derived basis rather than a read-through: the Reviewer re-parsed this repository's real origin by hand and reproduced CI_PROJECT_ID=kekrop-lab%2Fagent-core%2Finstructions, traced the ssh:// and git@ branches, confirmed CI_PROJECT_ID is interpolated raw into the script's REST URLs so the single-encode is correct, confirmed the CI path is untouched (env var checked first, PAT branch only on unset, loud failure when neither exists), read the merged mr-merge.cjs on master to confirm the re-vendor exemption skips the WHOLE approval leg so the hardcoded requireQaPassed:false is genuinely inert, counted the fences on both files by hand to confirm the 3->2 bash-block drop is Step C becoming prose rather than a block escaping extraction, and traced every error path to confirm no path prints the token.`,
    qa: `not applicable \u2014 QA is not dispatched in this repository`,
    pipelines: `3006 success (24s) on ec9fab3.`,
    code: `tooling/sync-instructions.sh (self-resolved token, env var keeps priority) + tooling/commands/sync-instructions.md (git-derived coordinates, URL-encoded project path, no glab) + tooling/commands/sync-instructions-turnkey.md (Step C merges via mr_merge, Step D git-derived, Preconditions rewritten). No glab remains in either command file in any form, wrapped or not \u2014 which matters because #316 will make the fence see inside $(...) substitutions. Nothing under .claude/, tooling/hooks/, tooling/mcp-gitlab/, core/commands/, or tests/shipped-commands-vs-hooks.test.sh.`,
  };
  const brokenFields315 = {
    route: `coder -> reviewer -> rework(coder) -> reviewer -> merge; no QA (role not dispatched in this repository, workflow_overrides.md 11)`,
    timing: `dispatched and closed 2026-08-27, same session`,
    review: `1 blocking finding (Major) in round 1: the new CI job's leading comment still described the KNOWN-RED allowlist that had been deleted from the test file. Fixed comment-only in 13a3e25; thread resolved by the Reviewer, review::approved added. The Reviewer verified the oracle can actually fail rather than only reading it: it copied the test and hooks into a scratch directory, injected a bare \`glab api projects/3\` block into a copy of close.md, and confirmed a red run.`,
    qa: `not applicable \u2014 QA is not dispatched in this repository`,
    pipelines: `2999 success (26s) on 55a7694; 3000 success (263s) on 13a3e25. 3000 was slow, not stalled: its status and updatedAt read frozen for several minutes across repeated polls, which was read as a possible infra stall at the time; it then completed green on its own. Recorded because the wrong reading was acted on (the Reviewer was released from the pipeline leg on that basis), not because it changed the outcome.`,
    code: `tests/shipped-commands-vs-hooks.test.sh (new) + .gitlab-ci.yml (new shipped-commands-vs-hooks-test job, outside the bootstrap-managed block). Nothing under .claude/, tooling/commands/, core/commands/, tooling/hooks/ or tooling/mcp-gitlab/ touched \u2014 boundary confirmed by the Reviewer against the diff.`,
  };
  const brokenFields317 = {
    route: `devops -> reviewer -> merge, no rework round; no QA (role not dispatched in this repository, workflow_overrides.md 11). Routed to DevOps rather than Coder deliberately and on the record: scripts/ lies outside the Coder's editable roots per .claude/skills/coder/project_patterns.md, and this is a CI-run script. Executed in a linked git worktree (C:/dev/agent-core-wt-317) in parallel with #314 in the main checkout \u2014 the first parallel dispatch of this run, prompted by the user asking why the work was being serialised at all.`,
    timing: `raised, dispatched and closed 2026-08-27, same session as the #313 run that surfaced it`,
    review: `Approved with no findings. The Reviewer was asked to hold the same bar as the two Tasks before it: prove the new self-test case would FAIL with the new check removed rather than trusting the "58 cases passed" line, confirm isNonEmptyString really is the sibling function's idiom for the same field, confirm the two -good fixtures gaining a field masked nothing, confirm the no-mutation and exit-code contract is untouched, and independently verify the DevOps claim that the MR fakes in tests/mcp-gitlab-mr.test.sh and tests/mcp-gitlab-merge.test.sh already carried source_branch. All held.`,
    qa: `not applicable \u2014 QA is not dispatched in this repository`,
    pipelines: `3005 success (27s) on daac409.`,
    code: `scripts/contract-check.cjs only, 51 insertions / 0 deletions: source_branch added to violationsForRestMergeRequest's checked shape via the same isNonEmptyString predicate violationsForRestMergeRequestListEntry already uses for the LIST shape; SELF_TEST_CASES gained source_branch on both restMergeRequest-good fixtures plus a new restMergeRequest-bad-317-source-branch-missing case asserting the check fires. Header and doc-comment notes follow the file's per-task rework convention.`,
  };
  const brokenFields320 = {
    route: `coder -> rework(coder, Architect-initiated scope widening, not a review finding) -> reviewer -> merge; no QA (role not dispatched in this repository, workflow_overrides.md 11).`,
    timing: `raised and closed 2026-08-27, inside the v2.0.3 release run it interrupted`,
    review: `Approved with no findings. The Reviewer was asked to check five things specifically, all of which held: that project_params.md 9 carries the CORRECTED reasoning and does not reproduce the Architect's own false first-draft claim (that loosening push access would expose protected CI/CD variables \u2014 it would not, since exposure follows from the ref being protected, not from who may push); that the core/workflow.md wording is a conditional rather than an assertion of this project's access numbers, so it stays correct for a consumer with no such protection; that the credential-borrowing prohibitions in both agent-defs are byte-identical to master, since softening them while documenting the wall would have been the worst possible outcome of this Task; that the two appended agent-def sentences are the same rule rather than two drifting statements (verified byte-identical); and that the role boundary is real \u2014 checked against 12 directly, steps 3-4 are DevOps and step 9 Tech-Writer, step 5's fix work lands on an unprotected task branch merged back by the Architect, and Reviewer/QA/Runner never push there.`,
    qa: `not applicable \u2014 QA is not dispatched in this repository`,
    pipelines: `3039 success on aaeaec6; 3040 success on 48a5db3.`,
    code: `core/workflow.md 12 (portable rule), .claude/project_params.md 9 (project-owned, not drift-guarded \u2014 the decision and its corrected reasoning), core/agents/tech-writer.md and core/agents/devops.md (one identical sentence each, appended to the existing push-credential bullet). The DevOps half was NOT in the original scope: the Coder found the symmetry, recorded it as a follow-up rather than widening on its own, and the Architect overrode that deliberately \u2014 core/agents/devops.md is vendored and reaches consumers where 12's steps 3 and 4 are live, so deferring would have shipped a documented wall for one role and the identical undocumented wall for another in the same release. Nothing else under .claude/, and nothing under tooling/, scripts/, tests/, adoption/ or RELEASE_NOTES_*.`,
  };

  await assertFieldsRefused('regression-312-refused', brokenFields312, /mined-field-type/);
  await assertFieldsRefused('regression-313-refused', brokenFields313, /mined-field-type/);
  await assertFieldsRefused('regression-314-refused', brokenFields314, /mined-field-type/);
  await assertFieldsRefused('regression-315-refused', brokenFields315, /mined-field-type/);
  await assertFieldsRefused('regression-317-refused', brokenFields317, /mined-field-type/);
  await assertFieldsRefused('regression-320-refused', brokenFields320, /mined-field-type/);

  // ---- Accepted end-to-end: all six fields MINED from GitLab itself
  // (Task #477 — this used to be a caller-pass-through roundtrip; every
  // fixture below is registered on the stub server BEFORE calling
  // report_finalize, and `validFields` states the MINED result THAT
  // fixture data produces, never a value asserted by pass-through alone).
  // `rejected`/`bugs`/`red_tests`/`tests_added` are absent throughout — none
  // of them is mined (see tools/lib/report-mining.cjs's own header for
  // why), so they are never asserted here either. `timing.closed` IS mined
  // (Task #478) — this fixture registers an issueStateByTask override below
  // so its own value is deterministic rather than "whenever this test
  // happens to run".
  const FIELDS_TASK_IID = 43;
  const FIELDS_TASK_BRANCH = 'task/43-fields-test';
  const openFieldsTask = await reportOpen.handler({ taskIid: FIELDS_TASK_IID, issue: null, branch: FIELDS_TASK_BRANCH });
  assertTrue('fields-task-open-ok', openFieldsTask.isError === false, JSON.stringify(openFieldsTask));

  // route/timing fixture: a realistic status history. The last (review)
  // segment is left OPEN in the raw feed itself — the currently-active
  // status at finalize time, exactly like a real Task — so it always
  // contributes to route; since Task #478 it also contributes to
  // stage_seconds, closed at this fixture's own deterministic
  // issueStateByTask override below (never "now", which would make this
  // fixture's own expected value depend on when the test happens to run).
  labelEventsByTask[String(FIELDS_TASK_IID)] = [
    { action: 'add', label: { name: 'status::backlog' }, created_at: '2026-08-27T05:00:00.000Z' },
    { action: 'add', label: { name: 'status::ready' }, created_at: '2026-08-27T05:05:00.000Z' },
    { action: 'remove', label: { name: 'status::backlog' }, created_at: '2026-08-27T05:05:00.000Z' },
    { action: 'add', label: { name: 'status::impl' }, created_at: '2026-08-27T05:10:00.000Z' },
    { action: 'remove', label: { name: 'status::ready' }, created_at: '2026-08-27T05:10:00.000Z' },
    { action: 'add', label: { name: 'status::review' }, created_at: '2026-08-27T05:30:00.000Z' },
    { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-08-27T05:30:00.000Z' },
  ];
  // Task #478: a fixed, already-closed item state -- timing.closed and the
  // still-open review segment both resolve against this SAME instant.
  issueStateByTask[String(FIELDS_TASK_IID)] = { state: 'closed', closed_at: '2026-08-27T05:40:00.000Z' };

  // review fixture: one closed reviewer dispatch window, real server-stamped
  // started/ended (never a literal), read back so the discussion fixture
  // below is derived from the SAME data the tool itself will read — one
  // thread strictly BEFORE the window (must not be counted), two threads
  // inside it (Major + Minor).
  const reviewAppend = await reportAppendDispatch.handler({
    taskIid: FIELDS_TASK_IID,
    entry: { role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-fixture-review', session_id: 'session-fixture-review' },
  });
  assertTrue('fixture-review-append-ok', reviewAppend.isError === false, JSON.stringify(reviewAppend));
  const reviewSeq = JSON.parse(reviewAppend.content[0].text).report.dispatches.slice(-1)[0].seq;
  const reviewClose = await reportPatchDispatch.handler({ taskIid: FIELDS_TASK_IID, seq: reviewSeq, patch: { close: true } });
  assertTrue('fixture-review-close-ok', reviewClose.isError === false, JSON.stringify(reviewClose));
  const reviewClosedEntry = JSON.parse(reviewClose.content[0].text).report.dispatches.find((d) => d.seq === reviewSeq);
  const reviewStartMs = new Date(reviewClosedEntry.started).getTime();
  const reviewEndMs = new Date(reviewClosedEntry.ended).getTime();

  // qa fixture: one closed qa dispatch window, chronologically AFTER the
  // review window closes — no thread's timestamp falls inside it, so its
  // by_severity mines as all zero without needing a dedicated fixture note.
  const qaAppend = await reportAppendDispatch.handler({
    taskIid: FIELDS_TASK_IID,
    entry: { role: 'qa', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-fixture-qa', session_id: 'session-fixture-qa' },
  });
  assertTrue('fixture-qa-append-ok', qaAppend.isError === false, JSON.stringify(qaAppend));
  const qaSeq = JSON.parse(qaAppend.content[0].text).report.dispatches.slice(-1)[0].seq;
  const qaClose = await reportPatchDispatch.handler({ taskIid: FIELDS_TASK_IID, seq: qaSeq, patch: { close: true } });
  assertTrue('fixture-qa-close-ok', qaClose.isError === false, JSON.stringify(qaClose));

  discussionsByMr[99] = [
    { id: 'before-window', notes: [{ created_at: new Date(reviewStartMs - 5000).toISOString(), body: '**[Critical]** created before the review window, must not be counted' }] },
    { id: 'd1', notes: [{ created_at: new Date(reviewStartMs).toISOString(), body: '**[Severity: Major]** needs a fix' }] },
    { id: 'd2', notes: [{ created_at: new Date(reviewEndMs).toISOString(), body: '**[Minor]** nit' }] },
  ];

  // pipelines fixture: one branch pipeline (GitLab source "push", never
  // "merge_request_event" -> mines as kind "branch"), duration read from
  // the per-id detail endpoint (the list endpoint carries no duration).
  pipelinesByBranch[FIELDS_TASK_BRANCH] = [{ id: 501, source: 'push' }];
  pipelineDetailById['501'] = { status: 'success', duration: 45 };

  // code fixture (Task #526, superseding #487): MR 99's own /diffs+/commits
  // is what mining now reads, never `repository/compare` (against
  // diff_refs or otherwise) -- register it explicitly here. 3 commits, 2
  // changed files: +2/-1 lines in one, +1/-1 in the other (loc_added: 3,
  // loc_removed: 2); "tooling/mcp-gitlab/report-mining.cjs" contributes the
  // top-level module "tooling", "README.md" (no "/") contributes none.
  mrCommitsByMr[99] = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }];
  mrDiffsByMr[99] = [
    {
      old_path: 'tooling/mcp-gitlab/report-mining.cjs',
      new_path: 'tooling/mcp-gitlab/report-mining.cjs',
      diff: '--- a/tooling/mcp-gitlab/report-mining.cjs\n+++ b/tooling/mcp-gitlab/report-mining.cjs\n@@ -1,1 +1,2 @@\n-old\n+new one\n+new two\n',
    },
    {
      old_path: 'README.md',
      new_path: 'README.md',
      diff: '--- a/README.md\n+++ b/README.md\n@@ -1,1 +1,1 @@\n-old readme\n+new readme\n',
    },
  ];

  // `validFields` states the MINED result the fixture data above produces.
  // `review.cap`/`qa.cap`/`code.tests_added` are the AUTHORED_SUBFIELDS
  // exception (agent-core Issue #606 / Task #607) -- never mined (see
  // tools/lib/report-mining.cjs's own header) -- passed through from the
  // caller's own `fields.review.cap`/`fields.qa.cap`/`fields.code.tests_added`
  // here, exactly as a real caller still supplies the project's own
  // rework-cap constant and its own counted test-method total.
  // "validFields" states the MINED result the fixture data above produces
  // -- the truth this Task's own case must assert against.
  const validFields = {
    route: ['backlog', 'ready', 'impl', 'review'],
    timing: {
      created: '2026-08-27T05:00:00.000Z',
      closed: '2026-08-27T05:40:00.000Z',
      stage_seconds: { backlog: 300, ready: 300, impl: 1200, review: 600 },
      awaiting_answer: { parks: 0, seconds: 0 },
    },
    // key order: "rounds" before "cap" -- applyAuthoredSubfields (agent-core
    // Issue #606 / Task #607) merges the authored "cap" ONTO the freshly-
    // mined section (Object.assign({}, minedSection) first, then overwrite),
    // so "cap" lands AFTER mined's own keys, unlike the withdrawn withCap()
    // helper's "Object.assign({cap}, minedSection)" which put it first.
    review: {
      rounds: [{ round: 1, threads: 2, by_severity: { blocker: 0, critical: 0, major: 1, minor: 1 } }],
      cap: 3,
    },
    qa: {
      rounds: [{ round: 1, by_severity: { blocker: 0, critical: 0, major: 0, minor: 0 } }],
      cap: 3,
    },
    pipelines: [{ id: 501, kind: 'branch', status: 'success', seconds: 45 }],
    // tests_added: 999 -- the AUTHORED value wrongCallerFields.code.tests_added
    // below supplies -- must survive exactly like review.cap/qa.cap, proving
    // applyAuthoredSubfields merges it onto the freshly-mined code object
    // rather than discarding it with every other (wrong, on purpose) code
    // sub-key wrongCallerFields carries.
    code: { commits: 3, files_changed: 2, loc_added: 3, loc_removed: 2, modules: ['tooling'], loc_unmeasured_reason: null, tests_added: 999 },
  };

  // WRONG on purpose, in every mined slot (route/timing/review.rounds/
  // qa.rounds/pipelines/code) -- a caller supplying THIS instead of the
  // mined truth must never see it reach the stored report. Only
  // review.cap/qa.cap/code.tests_added match "validFields" above, since
  // those three ARE genuinely caller-supplied (AUTHORED_SUBFIELDS,
  // agent-core Issue #606 / Task #607 -- never mined, see
  // tools/lib/report-mining.cjs's own header) -- matching them here proves
  // the ONLY fields this tool still honours from the caller still
  // round-trip, while every other assertion below only PASSES if the tool
  // discarded this object entirely and mined its own answer instead. Before
  // this fixture existed, every case in this section passed a "fields" value
  // that already equalled the fixture's own mined result, so a naive
  // pass-through implementation would have passed every one of them too --
  // this object is what makes that impossible.
  const wrongCallerFields = {
    route: ['totally', 'different', 'route', 'the-tool-must-never-store'],
    timing: {
      created: '1999-01-01T00:00:00.000Z',
      stage_seconds: { bogus: 999999 },
      awaiting_answer: { parks: 999, seconds: 999999 },
    },
    review: {
      cap: 3,
      rounds: [{ round: 99, threads: 999, by_severity: { blocker: 9, critical: 9, major: 9, minor: 9 } }],
    },
    qa: {
      cap: 3,
      rounds: [{ round: 99, by_severity: { blocker: 9, critical: 9, major: 9, minor: 9 } }],
    },
    pipelines: [{ id: 999999, kind: 'mr', status: 'failed', seconds: 999999 }],
    code: { commits: 999, files_changed: 999, loc_added: 999, loc_removed: 999, modules: ['bogus-module'], tests_added: 999 },
  };

  const finalizeFieldsOk = await reportFinalize.handler({
    taskIid: FIELDS_TASK_IID,
    mr: 99,
    adoptionEntryText: 'no adoption entry: test payload',
    followUpsText: 'no follow-ups',
    // Deliberately WRONG in every mined slot (see wrongCallerFields's own
    // comment) -- still a well-shaped object, so this call still exercises
    // fieldsCheck's own validation exactly as before, but every assertion
    // below now genuinely distinguishes "the tool mined this" from "the
    // caller's value passed through untouched": if report_finalize ever
    // regressed to storing this object verbatim, every "*-roundtrip"
    // assertion below would fail against validFields instead of silently
    // agreeing with it.
    fields: wrongCallerFields,
    // This fixture's own reviewer/qa dispatch entries (appended above, to
    // build the review/qa mining fixture) never carry a real measured token
    // split -- they exist only to give mineReviewQaRounds a real window to
    // bucket threads into, never a real Claude Code session. Task #540: the
    // "tokensUnavailable" ARGUMENT is gone -- report_finalize now resolves
    // (or, finding nothing, explains) the split itself; this call passes
    // nothing here and still finalizes, with "tokensUnavailable" written by
    // the server itself (this test's own MCP_GITLAB_CLAUDE_PROJECTS_DIR
    // override, set above, guarantees no real local transcript ever
    // matches, so resolution always falls through to its own reason).
  });
  assertTrue('fields-valid-finalize-ok', finalizeFieldsOk.isError === false, JSON.stringify(finalizeFieldsOk));

  const getFieldsTask = await reportGet.handler({ taskIid: FIELDS_TASK_IID });
  const parsedFieldsTask = JSON.parse(getFieldsTask.content[0].text).report;
  assertEq('fields-route-roundtrip', JSON.stringify(parsedFieldsTask.route), JSON.stringify(validFields.route));
  assertEq('fields-timing-roundtrip', JSON.stringify(parsedFieldsTask.timing), JSON.stringify(validFields.timing));
  assertEq('fields-review-roundtrip', JSON.stringify(parsedFieldsTask.review), JSON.stringify(validFields.review));
  assertEq('fields-qa-roundtrip', JSON.stringify(parsedFieldsTask.qa), JSON.stringify(validFields.qa));
  assertEq('fields-pipelines-roundtrip', JSON.stringify(parsedFieldsTask.pipelines), JSON.stringify(validFields.pipelines));
  assertEq('fields-code-roundtrip', JSON.stringify(parsedFieldsTask.code), JSON.stringify(validFields.code));
  assertTrue('fields-draft-false-after-finalize', parsedFieldsTask.draft === false, JSON.stringify(parsedFieldsTask));

  // ===== Case 17 (#344): report_correct_mined_fields ======================

  // A correction attempted against a report still in draft (TASK_IID was
  // finalized earlier in this file — use a FRESH, still-open report
  // instead) is refused, naming the tools this Task should use instead.
  // Mutation-proof: this assertion goes RED if report-correct-mined-
  // fields.cjs's own draft check is removed — the call would then flip to
  // isError:false against a report that was never finalized in the first
  // place.
  const DRAFT_TASK_IID = 44;
  await reportOpen.handler({ taskIid: DRAFT_TASK_IID, issue: null, branch: 'task/44-correction-draft-test' });
  const correctOnDraft = await reportCorrectMinedFields.handler({
    taskIid: DRAFT_TASK_IID,
    reason: 'test: should be refused, report is still a draft',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue(
    'correct-mined-fields-draft-refused',
    correctOnDraft.isError === true && /report-not-finalized/.test(correctOnDraft.content[0].text),
    JSON.stringify(correctOnDraft),
  );

  // No report at all.
  const correctNoReport = await reportCorrectMinedFields.handler({
    taskIid: DUMMY_TASK_IID,
    reason: 'test: should be refused, no report at all',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue(
    'correct-mined-fields-no-report-refused',
    correctNoReport.isError === true && /report-not-open/.test(correctNoReport.content[0].text),
    JSON.stringify(correctNoReport),
  );

  // Missing/empty "reason".
  const correctNoReason = await reportCorrectMinedFields.handler({
    taskIid: FIELDS_TASK_IID,
    reason: '',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue(
    'correct-mined-fields-empty-reason-refused',
    correctNoReason.isError === true && /correction-reason/.test(correctNoReason.content[0].text),
    JSON.stringify(correctNoReason),
  );

  // "fields" omitted, empty, or the "none" sentinel (meaningless here even
  // before #478 withdrew it from report_finalize too — a correction must
  // name something).
  const correctFieldsOmitted = await reportCorrectMinedFields.handler({
    taskIid: FIELDS_TASK_IID,
    reason: 'test: should be refused, fields omitted',
  });
  assertTrue(
    'correct-mined-fields-omitted-refused',
    correctFieldsOmitted.isError === true && /mined-fields-required/.test(correctFieldsOmitted.content[0].text),
    JSON.stringify(correctFieldsOmitted),
  );
  const correctFieldsEmpty = await reportCorrectMinedFields.handler({
    taskIid: FIELDS_TASK_IID,
    reason: 'test: should be refused, fields empty',
    fields: {},
  });
  assertTrue(
    'correct-mined-fields-empty-object-refused',
    correctFieldsEmpty.isError === true && /mined-fields-empty/.test(correctFieldsEmpty.content[0].text),
    JSON.stringify(correctFieldsEmpty),
  );
  const correctFieldsNone = await reportCorrectMinedFields.handler({
    taskIid: FIELDS_TASK_IID,
    reason: 'test: should be refused, "none" is not meaningful for a correction',
    fields: 'none',
  });
  assertTrue(
    'correct-mined-fields-none-sentinel-refused',
    correctFieldsNone.isError === true && /mined-fields-invalid/.test(correctFieldsNone.content[0].text),
    JSON.stringify(correctFieldsNone),
  );

  // A wrong-shaped value is refused by the SAME per-field validation
  // report_finalize already applies (one representative case; the full
  // per-field coverage already lives in Case 14 above).
  const correctFieldsWrongType = await reportCorrectMinedFields.handler({
    taskIid: FIELDS_TASK_IID,
    reason: 'test: should be refused, route is not an array',
    fields: { route: 'coder -> reviewer -> merge' },
  });
  assertTrue(
    'correct-mined-fields-wrong-type-refused',
    correctFieldsWrongType.isError === true && /mined-field-type/.test(correctFieldsWrongType.content[0].text),
    JSON.stringify(correctFieldsWrongType),
  );

  // None of the refusals above may have mutated FIELDS_TASK_IID's report at
  // all — still exactly the fields finalizeFieldsOk wrote, and no
  // "corrections" array yet.
  const reportBeforeRealCorrection = JSON.parse((await reportGet.handler({ taskIid: FIELDS_TASK_IID })).content[0].text).report;
  assertEq('correct-mined-fields-refusals-route-untouched', JSON.stringify(reportBeforeRealCorrection.route), JSON.stringify(validFields.route));
  assertTrue(
    'correct-mined-fields-refusals-no-corrections-yet',
    reportBeforeRealCorrection.corrections === undefined,
    JSON.stringify(reportBeforeRealCorrection),
  );

  // ---- happy path: a real, single-field correction ------------------------
  const staleReview = validFields.review;
  const correctedReview = {
    cap: 3,
    rounds: [{ round: 1, threads: 3, rejected: 1, by_severity: { blocker: 0, critical: 1, major: 1, minor: 1 } }],
  };
  const beforeCorrection = new Date();
  const correctReviewRes = await reportCorrectMinedFields.handler({
    taskIid: FIELDS_TASK_IID,
    reason: 'test: the original review count missed a rejected thread found on re-mining',
    fields: { review: correctedReview },
  });
  assertTrue('correct-mined-fields-review-ok', correctReviewRes.isError === false, JSON.stringify(correctReviewRes));

  const reportAfterFirstCorrection = JSON.parse((await reportGet.handler({ taskIid: FIELDS_TASK_IID })).content[0].text).report;
  // The top-level "review" field itself must now read the CORRECTED value —
  // this is what a dashboard mines, never the corrections[] audit trail.
  assertEq(
    'correct-mined-fields-review-top-level-updated',
    JSON.stringify(reportAfterFirstCorrection.review),
    JSON.stringify(correctedReview),
  );
  // Every OTHER mined field must be untouched.
  assertEq('correct-mined-fields-route-untouched', JSON.stringify(reportAfterFirstCorrection.route), JSON.stringify(validFields.route));
  assertEq('correct-mined-fields-code-untouched', JSON.stringify(reportAfterFirstCorrection.code), JSON.stringify(validFields.code));
  // corrections[] carries exactly one entry, with a parseable "at" recorded
  // around "now" (server-stamped, never caller-supplied — this tool takes
  // no "at" argument at all), the given "reason", and the EXACT {from, to}
  // pair — mutation-proof: this goes red if the superseded value ("from")
  // is not retained, or if "to" is not the corrected value.
  assertEq('correct-mined-fields-corrections-length-1', reportAfterFirstCorrection.corrections.length, 1);
  const firstCorrectionEntry = reportAfterFirstCorrection.corrections[0];
  const firstCorrectionAtMs = Date.parse(firstCorrectionEntry.at);
  assertTrue(
    'correct-mined-fields-at-is-parseable-and-recent',
    !Number.isNaN(firstCorrectionAtMs) && firstCorrectionAtMs >= beforeCorrection.getTime() - 1000,
    JSON.stringify(firstCorrectionEntry),
  );
  assertEq('correct-mined-fields-reason-recorded', firstCorrectionEntry.reason, 'test: the original review count missed a rejected thread found on re-mining');
  assertEq(
    'correct-mined-fields-from-retained',
    JSON.stringify(firstCorrectionEntry.fields.review.from),
    JSON.stringify(staleReview),
  );
  assertEq(
    'correct-mined-fields-to-matches-correction',
    JSON.stringify(firstCorrectionEntry.fields.review.to),
    JSON.stringify(correctedReview),
  );

  // ---- a SECOND correction appends, never replaces -------------------------
  const correctedCode = Object.assign({}, validFields.code, { tests_added: 5 });
  const correctCodeRes = await reportCorrectMinedFields.handler({
    taskIid: FIELDS_TASK_IID,
    reason: 'test: tests_added undercounted a table-driven test file',
    fields: { code: correctedCode },
  });
  assertTrue('correct-mined-fields-code-ok', correctCodeRes.isError === false, JSON.stringify(correctCodeRes));

  const reportAfterSecondCorrection = JSON.parse((await reportGet.handler({ taskIid: FIELDS_TASK_IID })).content[0].text).report;
  assertEq('correct-mined-fields-code-top-level-updated', JSON.stringify(reportAfterSecondCorrection.code), JSON.stringify(correctedCode));
  // Mutation-proof: this goes red (length staying 1, or the first entry
  // changing) if applyMinedFieldsCorrection ever overwrote corrections[]
  // instead of appending to it.
  assertEq('correct-mined-fields-corrections-length-2', reportAfterSecondCorrection.corrections.length, 2);
  assertEq(
    'correct-mined-fields-first-entry-survives-untouched',
    JSON.stringify(reportAfterSecondCorrection.corrections[0]),
    JSON.stringify(firstCorrectionEntry),
  );
  assertEq(
    'correct-mined-fields-second-entry-from-matches-first-to',
    JSON.stringify(reportAfterSecondCorrection.corrections[1].fields.code.from),
    JSON.stringify(validFields.code),
  );
  // The review value the first correction wrote must still stand — a second
  // correction touching only "code" must not disturb it.
  assertEq(
    'correct-mined-fields-review-survives-second-correction',
    JSON.stringify(reportAfterSecondCorrection.review),
    JSON.stringify(correctedReview),
  );

  // ---- Case 19 (#346), continued: realistic multi-paragraph markdown
  // prose (embedded blank lines, a bold span, a literal colon) round-tripped
  // byte-for-byte through report_get's adoptionEntryText/followUpsText — a
  // single-line fixture (as used above) cannot tell a robust extraction
  // from one that merely matches to the next newline.
  const PROSE_TASK_IID = 45;
  const openProseTask = await reportOpen.handler({ taskIid: PROSE_TASK_IID, issue: null, branch: 'task/45-prose-test' });
  assertTrue('prose-task-open-ok', openProseTask.isError === false, JSON.stringify(openProseTask));

  const proseAdoptionText =
    'Documents the new `report_get` fields in adoption/v2.0.4.md.\n\n' +
    'Second paragraph: **bold** text and a colon: like this.';
  const proseFollowUpsText =
    'Follow-up: reconcile docs/foo.md wording (tracked separately).\n\n' + 'Second line here too.';

  const finalizeProseTask = await reportFinalize.handler({
    taskIid: PROSE_TASK_IID,
    mr: 101,
    adoptionEntryText: proseAdoptionText,
    followUpsText: proseFollowUpsText,
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('prose-task-finalize-ok', finalizeProseTask.isError === false, JSON.stringify(finalizeProseTask));

  const getProseTask = await reportGet.handler({ taskIid: PROSE_TASK_IID });
  assertTrue('prose-task-get-ok', getProseTask.isError === false, JSON.stringify(getProseTask));
  const parsedProseTask = JSON.parse(getProseTask.content[0].text);
  assertEq('prose-task-adoption-roundtrip', parsedProseTask.adoptionEntryText, proseAdoptionText);
  assertEq('prose-task-followups-roundtrip', parsedProseTask.followUpsText, proseFollowUpsText);

  // ===== Case 20 (#350): adoptionEntryText/followUpsText round-trip
  // byte-for-byte through the JSON fence — driven through the real
  // report_finalize -> report_get path, one fresh Task per sub-case. There
  // is no longer a separate read-side parser to drive directly
  // (extractAdoptionAndFollowUps is deleted outright): JSON.parse, inside
  // extractReport, is the whole read side now, so exercising it means
  // exercising the real write/read path end to end, exactly the way a real
  // caller would.
  let jsonFenceCaseNextTaskIid = 50;
  async function assertJsonFenceRoundTrip(label, adoptionEntryText, followUpsText) {
    const taskIid = jsonFenceCaseNextTaskIid++;
    const openRes = await reportOpen.handler({ taskIid, issue: null, branch: 'task/' + taskIid + '-json-fence-test' });
    assertTrue(label + '-open-ok', openRes.isError === false, JSON.stringify(openRes));
    const finalizeRes = await reportFinalize.handler({
      taskIid,
      // #486: a finalized report's own completeness profile refuses "mr:
      // null" without an "outcome" (a decision recorded with no shipped
      // diff) — this helper exercises adoptionEntryText/followUpsText
      // round-tripping, not that rule, so it supplies a real (if synthetic)
      // mr id rather than null.
      mr: taskIid + 100000,
      adoptionEntryText,
      followUpsText,
      fields: { route: ['backlog'], code: { tests_added: 0 } },
    });
    assertTrue(label + '-finalize-ok', finalizeRes.isError === false, JSON.stringify(finalizeRes));
    const getRes = await reportGet.handler({ taskIid });
    assertTrue(label + '-get-ok', getRes.isError === false, JSON.stringify(getRes));
    const parsed = JSON.parse(getRes.content[0].text);
    assertEq(label + '-adoption-roundtrip', parsed.adoptionEntryText, adoptionEntryText);
    assertEq(label + '-followups-roundtrip', parsed.followUpsText, followUpsText);
    // The two answers also live INSIDE report.adoptionEntryText/
    // report.followUpsText (#350) — ordinary fields on the persisted
    // object itself, not a value report_get derives separately from it.
    assertEq(label + '-report-adoption-field', parsed.report.adoptionEntryText, adoptionEntryText);
    assertEq(label + '-report-followups-field', parsed.report.followUpsText, followUpsText);
  }

  // 20a. #346's own original reported defect: adoption text carries the
  // literal "**Follow-ups:**" substring MID-SENTENCE (no paragraph break
  // before it) — used to corrupt followUpsText under the old unanchored
  // `.match()` implementation; under the JSON fence this is just a string
  // containing those characters.
  await assertJsonFenceRoundTrip(
    'case20a-marker-inline-in-adoption-text',
    'Widens report_get.\n\nSee also how it reads it back: **Follow-ups:** is handled the same way.',
    'no follow-ups',
  );

  // 20b. The harder adversarial form: the embedded text is a
  // genuine-looking "\n\n**Follow-ups:**" PARAGRAPH BREAK, indistinguishable
  // from a real section header by literal marker text alone under the old
  // prose format.
  await assertJsonFenceRoundTrip(
    'case20b-marker-as-fake-paragraph-in-adoption-text',
    'Para one.\n\n**Follow-ups:** this looks like a real section but is not.',
    'the real follow-ups answer',
  );

  // 20c. The mirror: the follow-ups answer itself embeds an
  // "**Adoption entry:**"-looking paragraph.
  await assertJsonFenceRoundTrip(
    'case20c-adoption-marker-embedded-in-followups-text',
    'the real adoption answer',
    'Para one.\n\n**Adoption entry:** this looks like a real section but is not.',
  );

  // 20d. #346's own review thread's named symmetric case: a follow-ups
  // answer embedding a fenced-code-like "```json" sequence.
  await assertJsonFenceRoundTrip(
    'case20d-json-fence-like-sequence-embedded-in-followups-text',
    'the real adoption answer',
    'Some prose.\n\n```json\n{"not":"the real fence"}\n```\n\nmore prose after it.',
  );

  // 20e. A multi-line (multi-paragraph) answer on both sides at once.
  await assertJsonFenceRoundTrip(
    'case20e-multiline-both',
    'adoption line one.\n\nadoption line two.\n\nadoption line three.',
    'follow-up line one.\n\nfollow-up line two.',
  );

  // 20f — a regression case, stated precisely about what it actually proves
  // (Reviewer finding on this Task's own review, MR !387: the original
  // comment here overstated this). BOTH fields are genuinely written: an
  // adoptionEntryText whose own prose embeds a full
  // "\n\n**Follow-ups:**"-looking paragraph break, paired with a SEPARATE,
  // genuinely different followUpsText. This exact TEXT input already
  // round-tripped correctly under #346's own structure-anchored reader —
  // both fields genuinely present resolves the real boundary correctly
  // there too, the same shape as case20b, not the genuinely unclosable one.
  // (The truly unclosable shape needs only ONE field genuinely written,
  // with the other's marker embedded inside it — report_finalize's own
  // "both required together" validation makes that shape unreachable
  // through this real write path, so it cannot be exercised through
  // assertJsonFenceRoundTrip/report_finalize/report_get at all; see
  // report-schema.cjs's own decision record on renderReportComment for the
  // proof.) What THIS case actually guards, and what goes red without the
  // #350 fix: the JSON-fence storage itself cannot corrupt either field no
  // matter what either one's own text contains, proven here via the NEW
  // nested "report.adoptionEntryText"/"report.followUpsText" assertions —
  // a shape that simply did not exist before this Task.
  await assertJsonFenceRoundTrip(
    'case20f-json-fence-storage-survives-embedded-marker-both-real',
    'Para one.\n\n**Follow-ups:** this looks real but is not the genuine follow-ups paragraph.',
    'the genuine, separate follow-ups answer',
  );

  // ===== Case 21 (#350 rework r1): report_get surfaces
  // "legacyAnswersUnrecoverable" explicitly — the Reviewer's/Architect's
  // finding that a report the migration script cannot recover must never
  // read back as a silent null/null, indistinguishable from "no answer was
  // ever recorded". report_finalize never sets this field itself (only
  // scripts/migrate-report-adoption-followups.cjs does, for exactly the
  // legacy notes it refuses to convert) — a note carrying it is injected
  // directly into this stub's own note store, the same shape the migration
  // script writes via renderReportComment, rather than driven through a
  // tool argument that does not exist.
  const LEGACY_MARKER_TASK_IID = 61;
  const legacyMarkedReport = {
    schema: 'kekrop-task-report/1',
    task: LEGACY_MARKER_TASK_IID,
    issue: null,
    branch: 'task/61-legacy-marker-test',
    mr: null,
    dispatches: [],
    draft: false,
    adoptionEntryText: null,
    followUpsText: null,
    legacyAnswersUnrecoverable: true,
  };
  notesFor(String(LEGACY_MARKER_TASK_IID)).push({
    id: nextId++,
    body: renderReportComment(legacyMarkedReport),
    author: { username: 'teststub-architect' },
    created_at: new Date().toISOString(),
  });
  const legacyMarkerGetRes = await reportGet.handler({ taskIid: LEGACY_MARKER_TASK_IID });
  assertTrue('legacy-marker-get-ok', legacyMarkerGetRes.isError === false, JSON.stringify(legacyMarkerGetRes));
  const legacyMarkerParsed = JSON.parse(legacyMarkerGetRes.content[0].text);
  assertTrue(
    'legacy-marker-flag-true',
    legacyMarkerParsed.legacyAnswersUnrecoverable === true,
    JSON.stringify(legacyMarkerParsed),
  );
  assertTrue('legacy-marker-adoption-null', legacyMarkerParsed.adoptionEntryText === null, JSON.stringify(legacyMarkerParsed));
  assertTrue('legacy-marker-followups-null', legacyMarkerParsed.followUpsText === null, JSON.stringify(legacyMarkerParsed));

  // The flag is `false`, never `undefined`, on an ORDINARY report that
  // never carried the marker — case 1's own finalized report (TASK_IID),
  // already fetched earlier in this file, re-fetched here for this one
  // assertion so this case does not depend on an outer-scope variable
  // surviving that far.
  const ordinaryGetRes = await reportGet.handler({ taskIid: TASK_IID });
  assertTrue('legacy-marker-ordinary-report-ok', ordinaryGetRes.isError === false, JSON.stringify(ordinaryGetRes));
  const ordinaryParsed = JSON.parse(ordinaryGetRes.content[0].text);
  assertTrue(
    'legacy-marker-ordinary-report-flag-false',
    ordinaryParsed.legacyAnswersUnrecoverable === false,
    JSON.stringify(ordinaryParsed),
  );

  // ===== Case 22 (#352): report_finalize sweeps dispatches[] entries whose
  // window is still open at finalize time, instead of refusing — driven
  // against dedicated synthetic reports injected directly into the stub's
  // own note store (the same technique Case 21's legacy-marker report
  // above already uses), since constructing a report with more than one
  // open window, or a genuinely legacy-shaped entry, cannot be driven
  // through report_append_dispatch's own validation at all (it refuses
  // exactly the shapes these sub-cases need to inject).
  function injectDraftReport(taskIid, dispatches) {
    const report = {
      schema: 'kekrop-task-report/1',
      task: taskIid,
      issue: null,
      branch: 'task/' + taskIid + '-sweep-test',
      mr: null,
      dispatches,
      draft: true,
      adoptionEntryText: null,
      followUpsText: null,
    };
    notesFor(String(taskIid)).push({
      id: nextId++,
      body: renderReportComment(report),
      author: { username: 'teststub-architect' },
      created_at: new Date().toISOString(),
    });
  }

  // ---- Case 22a: exactly one open window -> bounded, marked, reported
  // (agent-core Task #558: an UPPER BOUND at report_finalize's own clock,
  // never the pre-#558 zero-length "ended = started" shape).
  const SWEEP_ONE_TASK_IID = 70;
  injectDraftReport(SWEEP_ONE_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T00:00:00.000Z', ended: null,
      input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
    },
  ]);
  const beforeSweepOne = Date.now();
  const sweepOneRes = await reportFinalize.handler({
    taskIid: SWEEP_ONE_TASK_IID,
    // #486: "mr: null" without an "outcome" now refuses at the finalized
    // completeness gate — a real synthetic mr id keeps this case focused on
    // the sweep behavior it actually targets.
    mr: 900070,
    adoptionEntryText: 'no adoption entry: synthetic sweep test',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
    // This synthetic single-entry report is injected with an all-null token
    // split on purpose (it targets the ended/autoClosed sweep, token-split
    // resolution is out of scope for this case) — Task #540: no argument to
    // pass any more; report_finalize resolves (here, this test's own
    // MCP_GITLAB_CLAUDE_PROJECTS_DIR isolation guarantees "explains") the
    // split itself and finalizes regardless.
  });
  const afterSweepOne = Date.now();
  assertTrue('sweep-one-finalize-ok', sweepOneRes.isError === false, JSON.stringify(sweepOneRes));
  const sweepOneParsed = JSON.parse(sweepOneRes.content[0].text);
  assertEq('sweep-one-zeroed-seqs', JSON.stringify(sweepOneParsed.zeroedSeqs), JSON.stringify([1]));
  // #753: the explanation of the sweep left the (length-capped) tool description and lives in the result's "notes".
  assertTrue(
    'sweep-one-notes-explain-the-sweep',
    Array.isArray(sweepOneParsed.notes) && sweepOneParsed.notes.length === 1 &&
      sweepOneParsed.notes[0].includes('seq(s) 1') && sweepOneParsed.notes[0].includes('upper bound') &&
      sweepOneParsed.notes[0].includes('finalizeUpperBound') && sweepOneParsed.notes[0].includes('never billed'),
    JSON.stringify(sweepOneParsed.notes),
  );
  const sweepOneEntry = sweepOneParsed.report.dispatches.find((d) => d.seq === 1);
  // #558: "ended" is now THIS call's own clock (an upper bound), never
  // equal to "started" — checked as a real, recent timestamp instead.
  const sweepOneEndedMs = Date.parse(sweepOneEntry.ended);
  assertTrue(
    'sweep-one-ended-is-finalize-clock-not-started',
    sweepOneEntry.ended !== sweepOneEntry.started && sweepOneEndedMs >= beforeSweepOne && sweepOneEndedMs <= afterSweepOne,
    JSON.stringify(sweepOneEntry),
  );
  assertTrue('sweep-one-autoclosed-true', sweepOneEntry.autoClosed === true, JSON.stringify(sweepOneEntry));
  assertTrue('sweep-one-finalize-upper-bound-true', sweepOneEntry.finalizeUpperBound === true, JSON.stringify(sweepOneEntry));
  // draft must actually have flipped — the sweep proceeds TO finalization,
  // it does not merely close the window and stop.
  assertTrue('sweep-one-draft-false', sweepOneParsed.report.draft === false, JSON.stringify(sweepOneParsed.report));
  // Reviewer-caught (MR !646 round 1): a window the sweep ITSELF just closed
  // carries a GUESSED upper bound (finalizeUpperBound: true), never a
  // confirmed handoff — close-time backfill (Task #604) must NEVER treat it
  // as a candidate, no matter that it now carries a real "ended" value.
  assertTrue('sweep-one-not-time-logged', sweepOneEntry.timeLogged === undefined, JSON.stringify(sweepOneEntry));
  assertTrue(
    'sweep-one-close-time-backfill-not-attempted',
    sweepOneParsed.closeTimeBackfill.attempted === false && sweepOneParsed.closeTimeBackfill.backfilledSeqs.length === 0,
    JSON.stringify(sweepOneParsed.closeTimeBackfill),
  );
  assertTrue(
    'sweep-one-close-time-backfill-names-guessed-bound',
    sweepOneParsed.closeTimeBackfill.windows.some((w) => w.seq === 1 && w.guessedBound === true && w.attempted === false),
    JSON.stringify(sweepOneParsed.closeTimeBackfill),
  );
  assertEq('sweep-one-no-add-spent-time-post', spentTimeCalls.filter((c) => c.iid === SWEEP_ONE_TASK_IID).length, 0);

  // ---- Case 22b: several open windows -> all bounded; an ALREADY-closed
  // entry in the SAME report is left completely untouched (no autoClosed,
  // "ended" unchanged) — the sweep only ever touches a genuinely open entry.
  const SWEEP_MANY_TASK_IID = 71;
  injectDraftReport(SWEEP_MANY_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T00:00:00.000Z', ended: null,
      input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
    },
    {
      seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T01:00:00.000Z', ended: '2026-01-01T01:05:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
    {
      seq: 3, role: 'qa', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T02:00:00.000Z', ended: null,
      input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
    },
  ]);
  const beforeSweepMany = Date.now();
  const sweepManyRes = await reportFinalize.handler({
    taskIid: SWEEP_MANY_TASK_IID,
    // #486: same reason as SWEEP_ONE_TASK_IID above — this report also
    // carries a live "reviewer" dispatch entry, so a real mr additionally
    // keeps review mineable (an empty, non-null {rounds: []}) rather than
    // tripping the separate review-null completeness rule.
    mr: 900071,
    adoptionEntryText: 'no adoption entry: synthetic sweep test',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  const afterSweepMany = Date.now();
  assertTrue('sweep-many-finalize-ok', sweepManyRes.isError === false, JSON.stringify(sweepManyRes));
  const sweepManyParsed = JSON.parse(sweepManyRes.content[0].text);
  assertEq('sweep-many-zeroed-seqs', JSON.stringify(sweepManyParsed.zeroedSeqs.slice().sort()), JSON.stringify([1, 3]));
  const sweepManySeq1 = sweepManyParsed.report.dispatches.find((d) => d.seq === 1);
  const sweepManySeq2 = sweepManyParsed.report.dispatches.find((d) => d.seq === 2);
  const sweepManySeq3 = sweepManyParsed.report.dispatches.find((d) => d.seq === 3);
  const sweepManySeq1EndedMs = Date.parse(sweepManySeq1.ended);
  assertTrue(
    'sweep-many-seq1-bounded',
    sweepManySeq1.ended !== sweepManySeq1.started &&
      sweepManySeq1EndedMs >= beforeSweepMany &&
      sweepManySeq1EndedMs <= afterSweepMany &&
      sweepManySeq1.autoClosed === true &&
      sweepManySeq1.finalizeUpperBound === true,
    JSON.stringify(sweepManySeq1),
  );
  const sweepManySeq3EndedMs = Date.parse(sweepManySeq3.ended);
  assertTrue(
    'sweep-many-seq3-bounded',
    sweepManySeq3.ended !== sweepManySeq3.started &&
      sweepManySeq3EndedMs >= beforeSweepMany &&
      sweepManySeq3EndedMs <= afterSweepMany &&
      sweepManySeq3.autoClosed === true &&
      sweepManySeq3.finalizeUpperBound === true,
    JSON.stringify(sweepManySeq3),
  );
  assertEq('sweep-many-seq2-ended-untouched', sweepManySeq2.ended, '2026-01-01T01:05:00.000Z');
  assertTrue('sweep-many-seq2-no-autoclosed', sweepManySeq2.autoClosed === undefined, JSON.stringify(sweepManySeq2));
  assertTrue(
    'sweep-many-seq2-no-finalize-upper-bound',
    sweepManySeq2.finalizeUpperBound === undefined,
    JSON.stringify(sweepManySeq2),
  );
  // Reviewer-caught (MR !646 round 1), same shape as Case 22a above but
  // mixed with a GENUINELY measurable window in the SAME report: seq1/seq3
  // are both GUESSED bounds from the sweep — never close-time-backfill
  // candidates — while seq2 was already a REAL, non-guessed close (no
  // autoClosed/finalizeUpperBound at all) and IS a genuine candidate.
  assertTrue('sweep-many-seq1-not-time-logged', sweepManySeq1.timeLogged === undefined, JSON.stringify(sweepManySeq1));
  assertTrue('sweep-many-seq3-not-time-logged', sweepManySeq3.timeLogged === undefined, JSON.stringify(sweepManySeq3));
  assertEq('sweep-many-seq2-time-logged-seconds', sweepManySeq2.timeLogged && sweepManySeq2.timeLogged.seconds, 300);
  assertEq(
    'sweep-many-close-time-backfill-only-seq2',
    JSON.stringify(sweepManyParsed.closeTimeBackfill.backfilledSeqs),
    JSON.stringify([2]),
  );
  assertTrue(
    'sweep-many-close-time-backfill-names-both-guessed-bounds',
    sweepManyParsed.closeTimeBackfill.windows.some((w) => w.seq === 1 && w.guessedBound === true) &&
      sweepManyParsed.closeTimeBackfill.windows.some((w) => w.seq === 3 && w.guessedBound === true),
    JSON.stringify(sweepManyParsed.closeTimeBackfill),
  );
  assertEq('sweep-many-exactly-one-add-spent-time-post', spentTimeCalls.filter((c) => c.iid === SWEEP_MANY_TASK_IID).length, 1);

  // ---- Case 22c (addendum, agent-core Task #75's own draft report shape):
  // a genuinely LEGACY-shaped entry — "model" a bare string rather than
  // {family,id}, "tokens" flat and null, none of the six token-split keys
  // present at all — the shape that predates the dispatches[] token fields
  // (see report-schema.cjs's own decision record). The sweep must close it
  // without choking on the legacy shape and without "upgrading" any field
  // other than ended/autoClosed.
  // #486: a genuinely legacy-shaped entry (`model` a bare string) is now a
  // real SCHEMA violation — `report_finalize` (via `report-persist.cjs`'s
  // chokepoint) correctly REFUSES to persist a document carrying one, since
  // this Task's whole point is that the shipped schema is the runtime
  // authority for report shape. That forecloses the ORIGINAL shape of this
  // case (drive a legacy entry through the real `report_finalize`/sweep
  // path end to end) — there is no longer a supported path that reaches it,
  // the identical situation `validateEndedNotBeforeStarted`'s own "exercised
  // directly as a unit test... since no supported path can reach it any
  // more" comment already documents for a DIFFERENT #349 guard. The sweep
  // function's OWN behavior (never touching any field but ended/autoClosed,
  // even on a shape it does not recognize) is still real, still worth
  // proving, and is proven directly below, against the exported pure
  // function — exactly like that guard's own precedent.
  const legacySweepInput = {
    dispatches: [
      { seq: 8, role: 'reviewer', kind: 'rework', model: 'opus', started: '2026-08-07T11:58:00.000Z', ended: null, tokens: null },
    ],
  };
  const beforeLegacySweep = Date.now();
  const legacySweepResult = sweepOpenDispatchWindows(legacySweepInput);
  const afterLegacySweep = Date.now();
  assertEq('sweep-legacy-zeroed-seqs', JSON.stringify(legacySweepResult.zeroedSeqs), JSON.stringify([8]));
  const sweepLegacyEntry = legacySweepResult.dispatches.find((d) => d.seq === 8);
  // #558: "ended" is now this call's own clock (an upper bound), never the
  // pre-#558 "equal to started" zero-length shape.
  const sweepLegacyEndedMs = Date.parse(sweepLegacyEntry.ended);
  assertTrue(
    'sweep-legacy-ended-is-sweep-clock-not-started',
    sweepLegacyEntry.ended !== sweepLegacyEntry.started &&
      sweepLegacyEndedMs >= beforeLegacySweep &&
      sweepLegacyEndedMs <= afterLegacySweep,
    JSON.stringify(sweepLegacyEntry),
  );
  assertTrue('sweep-legacy-autoclosed-true', sweepLegacyEntry.autoClosed === true, JSON.stringify(sweepLegacyEntry));
  assertTrue(
    'sweep-legacy-finalize-upper-bound-true',
    sweepLegacyEntry.finalizeUpperBound === true,
    JSON.stringify(sweepLegacyEntry),
  );
  // Every other field on the legacy entry must survive completely
  // untouched — mutation-proof: these go RED if the sweep ever started
  // "upgrading" a legacy entry's shape as a side effect of closing it.
  assertEq('sweep-legacy-model-untouched', sweepLegacyEntry.model, 'opus');
  assertEq('sweep-legacy-role-untouched', sweepLegacyEntry.role, 'reviewer');
  assertEq('sweep-legacy-kind-untouched', sweepLegacyEntry.kind, 'rework');
  assertTrue('sweep-legacy-tokens-still-null', sweepLegacyEntry.tokens === null, JSON.stringify(sweepLegacyEntry));
  assertTrue(
    'sweep-legacy-no-token-split-keys-added',
    sweepLegacyEntry.input === undefined &&
      sweepLegacyEntry.output === undefined &&
      sweepLegacyEntry.cache_read === undefined &&
      sweepLegacyEntry.cache_write === undefined &&
      sweepLegacyEntry.cache_write_1h === undefined,
    JSON.stringify(sweepLegacyEntry),
  );

  // ---- Case 22d (Task #558 rework r1, Reviewer-caught Blockers 1 & 2):
  // isGuessedBoundEntry — the ONE shared predicate window-usability.cjs,
  // validateFinalizedCompleteness and report-mining.cjs's mineReviewQaRounds
  // must all agree on — recognizes BOTH guessed-bound shapes and neither
  // measured one. Proven directly, as a pure function, the same way
  // validateEndedNotBeforeStarted above is.
  const legacyZeroLength = { role: 'reviewer', started: 'T', ended: 'T', autoClosed: true };
  const currentUpperBound = { role: 'reviewer', started: 'T', ended: 'T2', autoClosed: true, finalizeUpperBound: true };
  const realAutoClosedNextRound = { role: 'reviewer', started: 'T', ended: 'T2', autoClosed: true };
  const explicitlyClosed = { role: 'reviewer', started: 'T', ended: 'T2' };
  assertTrue(
    'is-guessed-bound-legacy-zero-length-true',
    isGuessedBoundEntry(legacyZeroLength) === true,
    JSON.stringify(legacyZeroLength),
  );
  assertTrue(
    'is-guessed-bound-current-finalize-upper-bound-true',
    isGuessedBoundEntry(currentUpperBound) === true,
    JSON.stringify(currentUpperBound),
  );
  assertTrue(
    'is-guessed-bound-real-autoclosed-next-round-false',
    isGuessedBoundEntry(realAutoClosedNextRound) === false,
    JSON.stringify(realAutoClosedNextRound),
  );
  assertTrue(
    'is-guessed-bound-explicitly-closed-false',
    isGuessedBoundEntry(explicitlyClosed) === false,
    JSON.stringify(explicitlyClosed),
  );

  // ---- Case 22e (Task #558 rework r1, Reviewer-caught Blocker 2): the
  // SAME legacy shape proven against validateFinalizedCompleteness's own
  // "review may be null only when dispatches[] carries no live entry for
  // that role" rule — this is the exact function the Reviewer's second
  // Blocker thread named (hasLiveDispatchFor, report-schema.cjs:2162). An
  // already-finalized report carrying ONLY a legacy zero-length "reviewer"
  // entry and review:null must still pass — unmodified historical data
  // must never start refusing to close over a schema change.
  const legacyReportReviewNull = {
    task: 1,
    issue: null,
    branch: 'task/1-legacy',
    mr: 900001,
    route: ['impl'],
    timing: { created: '2026-01-01T00:00:00.000Z' },
    dispatches: [
      {
        seq: 1, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
        started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:00:00.000Z', autoClosed: true,
        input: 1, output: 1, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 2,
      },
    ],
    review: null,
    qa: null,
    pipelines: [],
    code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
  };
  const legacyCompleteness = validateFinalizedCompleteness(legacyReportReviewNull);
  assertTrue(
    'legacy-report-review-null-still-passes-completeness',
    legacyCompleteness.ok === true,
    JSON.stringify(legacyCompleteness),
  );
  // Contrast: the SAME shape, but the "reviewer" entry is a REAL
  // autoClosed-next-round window (not a guess) — review:null must now
  // refuse, exactly as it always did for a genuinely live dispatch.
  const liveReportReviewNull = Object.assign({}, legacyReportReviewNull, {
    dispatches: [
      {
        seq: 1, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
        started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:05:00.000Z', autoClosed: true,
        input: 1, output: 1, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 2,
      },
    ],
  });
  const liveCompleteness = validateFinalizedCompleteness(liveReportReviewNull);
  assertTrue(
    'live-report-review-null-still-refused',
    liveCompleteness.ok === false && liveCompleteness.rule === 'finalized-review-null',
    JSON.stringify(liveCompleteness),
  );

  // #486's own positive proof, using this exact legacy shape: a document
  // carrying it is refused by the real, live `report_finalize` write path
  // (not merely by the pure `sweepOpenDispatchWindows` function tested
  // above) — the concrete "would have passed under the old hand-written
  // mirrors, fails under the schema" case the Task's own Done-when list
  // names (the OLD `report-schema.cjs` had no whole-document shape check at
  // all; `validateDispatchEntry` only ever validated a CALLER's live
  // append-time input, never an already-injected legacy note).
  const SWEEP_LEGACY_TASK_IID = 72;
  injectDraftReport(SWEEP_LEGACY_TASK_IID, [
    {
      seq: 8, role: 'reviewer', kind: 'rework', model: 'opus',
      started: '2026-08-07T11:58:00.000Z', ended: null, tokens: null,
    },
  ]);
  const sweepLegacyRefusedRes = await reportFinalize.handler({
    taskIid: SWEEP_LEGACY_TASK_IID,
    mr: 900072,
    adoptionEntryText: 'no adoption entry: synthetic sweep test',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue(
    'sweep-legacy-finalize-now-refused-by-schema',
    sweepLegacyRefusedRes.isError === true && /dispatches\[0\]\.model/.test(sweepLegacyRefusedRes.content[0].text),
    JSON.stringify(sweepLegacyRefusedRes),
  );
  // The refused call must not have mutated the injected report at all.
  const sweepLegacyGetRes = await reportGet.handler({ taskIid: SWEEP_LEGACY_TASK_IID });
  assertTrue('sweep-legacy-get-ok', sweepLegacyGetRes.isError === false, JSON.stringify(sweepLegacyGetRes));
  const sweepLegacyGetParsed = JSON.parse(sweepLegacyGetRes.content[0].text);
  assertTrue('sweep-legacy-refusal-still-draft', sweepLegacyGetParsed.report.draft === true, JSON.stringify(sweepLegacyGetParsed.report));
  assertEq('sweep-legacy-refusal-model-untouched', sweepLegacyGetParsed.report.dispatches[0].model, 'opus');

  // ===== Case 23 (#513): the exact orphan-creating sequence #510 measured,
  // reproduced end-to-end, proving it can no longer leave two notes behind.
  // Shape (per #510's own group-wide measurement, docs/group-shadowed-
  // report-notes-run.md §2): report_open opens a draft; a dispatch entry is
  // appended (a real session ran against it) and left OPEN — the owning
  // session then "dies" (nothing ever closes that window or finalizes); the
  // work is "redone" on a fresh branch, which re-issues report_open for the
  // SAME Task. Under the old code this second call refused outright, so an
  // operator recovering from exactly this situation had no in-tool way to
  // continue except deleting the draft by hand or minting a genuinely
  // second note some other way — this reproduces the ambiguity #510 found
  // 24 real instances of and proves the fix: exactly one note, the
  // pre-crash dispatch entry preserved, never silently dropped.
  const ORPHAN_TASK_IID = 513;
  const orphanOpen1 = await reportOpen.handler({ taskIid: ORPHAN_TASK_IID, issue: null, branch: 'task/513-first-attempt' });
  assertTrue('orphan-open-1-ok', orphanOpen1.isError === false, JSON.stringify(orphanOpen1));
  const orphanOpen1Parsed = orphanOpen1.isError === false ? JSON.parse(orphanOpen1.content[0].text) : null;

  // The (about to be abandoned) session records its own dispatch entry, per
  // core/workflow.md §11's "append the Task's report entry immediately
  // before the sub-session spawns" — then "dies": nothing ever patches this
  // entry's window closed.
  const orphanAppend = await reportAppendDispatch.handler({
    taskIid: ORPHAN_TASK_IID,
    entry: { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-orphan-1', session_id: 'session-orphan-1' },
  });
  assertTrue('orphan-append-before-crash-ok', orphanAppend.isError === false, JSON.stringify(orphanAppend));
  const orphanAfterAppend = JSON.parse((await reportGet.handler({ taskIid: ORPHAN_TASK_IID })).content[0].text).report;
  assertEq('orphan-after-append-dispatch-count', orphanAfterAppend.dispatches.length, 1);
  assertTrue('orphan-after-append-window-still-open', orphanAfterAppend.dispatches[0].ended === null, JSON.stringify(orphanAfterAppend));

  // The work is redone, on a fresh branch — the "later, genuinely finalized
  // report" half of #510's own shape. This is the call that used to refuse
  // with "report-already-open" and, per this Task's own investigation, is
  // the only call that could ever have produced the SECOND, genuine note
  // #510 found (report_finalize itself can never create a note — see
  // report-open.cjs's own header).
  const orphanOpen2 = await reportOpen.handler({ taskIid: ORPHAN_TASK_IID, issue: null, branch: 'task/513-redo' });
  assertTrue('orphan-open-2-reused-not-refused', orphanOpen2.isError === false, JSON.stringify(orphanOpen2));
  const orphanOpen2Parsed = orphanOpen2.isError === false ? JSON.parse(orphanOpen2.content[0].text) : null;
  if (orphanOpen2Parsed) {
    assertTrue('orphan-open-2-reused-true', orphanOpen2Parsed.reused === true, JSON.stringify(orphanOpen2Parsed));
    assertTrue(
      'orphan-open-2-same-note-id',
      !!orphanOpen1Parsed && orphanOpen2Parsed.noteId === orphanOpen1Parsed.noteId,
      JSON.stringify({ orphanOpen1Parsed, orphanOpen2Parsed }),
    );
    // branch/issue were refreshed to the redo's own values — observable,
    // per this Task's own "must be observable" requirement — never
    // silently kept stale.
    assertTrue('orphan-open-2-branch-changed-flag', orphanOpen2Parsed.branchChanged === true, JSON.stringify(orphanOpen2Parsed));
    assertEq('orphan-open-2-branch-refreshed', orphanOpen2Parsed.report.branch, 'task/513-redo');
    // The hard constraint: the pre-crash dispatch entry must survive,
    // untouched, never silently dropped.
    assertEq('orphan-open-2-dispatch-count-preserved', orphanOpen2Parsed.report.dispatches.length, 1);
    assertTrue(
      'orphan-open-2-dispatch-entry-preserved',
      orphanOpen2Parsed.report.dispatches[0].role === 'coder' && orphanOpen2Parsed.report.dispatches[0].ended === null,
      JSON.stringify(orphanOpen2Parsed.report.dispatches),
    );
  } else {
    const reason = 'orphan-open-2-reused-not-refused already failed above: ' + JSON.stringify(orphanOpen2);
    fail('orphan-open-2-reused-true', reason);
    fail('orphan-open-2-same-note-id', reason);
    fail('orphan-open-2-branch-changed-flag', reason);
    fail('orphan-open-2-branch-refreshed', reason);
    fail('orphan-open-2-dispatch-count-preserved', reason);
    fail('orphan-open-2-dispatch-entry-preserved', reason);
  }

  // Exactly one kekrop-task-report/1-shaped note exists for this Task —
  // the invariant itself, checked against the stub's own note store.
  const orphanNotesAfterRedo = notesFor(ORPHAN_TASK_IID).filter((n) => /"schema":\s*"kekrop-task-report\/1"/.test(n.body));
  assertEq('orphan-exactly-one-note-after-redo', orphanNotesAfterRedo.length, 1);

  // The redo actually finishes the work this time: close the pre-crash
  // window, append and close a second entry, then finalize — proving the
  // reused draft is a fully ordinary report from here on, carrying BOTH
  // dispatch entries (pre- and post-crash) into the finalized document.
  // Guarded (same reasoning as elsewhere in this file): if the reuse call
  // above already failed, there is no real seq here to close — skip rather
  // than crash the whole runner on an undefined-property read.
  if (orphanOpen2Parsed) {
    const orphanCloseFirst = await reportPatchDispatch.handler({
      taskIid: ORPHAN_TASK_IID,
      seq: orphanOpen2Parsed.report.dispatches[0].seq,
      patch: { close: true },
    });
    assertTrue('orphan-close-first-dispatch-ok', orphanCloseFirst.isError === false, JSON.stringify(orphanCloseFirst));
  } else {
    fail('orphan-close-first-dispatch-ok', 'no dispatches[0] to close — see orphan-open-2-reused-not-refused above');
  }
  const orphanAppend2 = await reportAppendDispatch.handler({
    taskIid: ORPHAN_TASK_IID,
    entry: { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-orphan-2', session_id: 'session-orphan-2' },
  });
  assertTrue('orphan-append-2-ok', orphanAppend2.isError === false, JSON.stringify(orphanAppend2));
  const orphanAfterAppend2 = JSON.parse((await reportGet.handler({ taskIid: ORPHAN_TASK_IID })).content[0].text).report;
  const orphanSecondEntry = orphanAfterAppend2.dispatches[orphanAfterAppend2.dispatches.length - 1];
  const orphanCloseSecond = await reportPatchDispatch.handler({
    taskIid: ORPHAN_TASK_IID,
    seq: orphanSecondEntry.seq,
    patch: { close: true },
  });
  assertTrue('orphan-close-second-dispatch-ok', orphanCloseSecond.isError === false, JSON.stringify(orphanCloseSecond));

  const orphanFinalize = await reportFinalize.handler({
    taskIid: ORPHAN_TASK_IID,
    mr: 5130,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
    // Neither dispatch entry above carries a token split — Task #540: no
    // argument to pass any more; report_finalize resolves (here, isolated
    // by this test's own MCP_GITLAB_CLAUDE_PROJECTS_DIR, "explains") the
    // split itself and finalizes regardless.
  });
  assertTrue('orphan-finalize-ok', orphanFinalize.isError === false, JSON.stringify(orphanFinalize));
  if (orphanFinalize.isError === false) {
    const orphanFinalizeParsed = JSON.parse(orphanFinalize.content[0].text);
    assertEq('orphan-finalize-dispatch-count', orphanFinalizeParsed.report.dispatches.length, 2);
  } else {
    fail('orphan-finalize-dispatch-count', 'orphan-finalize-ok already failed above: ' + JSON.stringify(orphanFinalize));
  }

  // A third report_open call, now against a genuinely FINALIZED report,
  // still refuses — the reuse path never applies past a real close.
  const orphanOpen3 = await reportOpen.handler({ taskIid: ORPHAN_TASK_IID, issue: null, branch: 'task/513-yet-another-redo' });
  assertTrue(
    'orphan-open-3-after-finalize-refused',
    orphanOpen3.isError === true && /report-already-open/.test(orphanOpen3.content[0].text),
    JSON.stringify(orphanOpen3),
  );
  // The invariant holds at the very end too: still exactly one note.
  const orphanNotesAtEnd = notesFor(ORPHAN_TASK_IID).filter((n) => /"schema":\s*"kekrop-task-report\/1"/.test(n.body));
  assertEq('orphan-exactly-one-note-at-end', orphanNotesAtEnd.length, 1);

  // ===== Case 23 (agent-core Task #604): report_finalize's own close-time
  // backfill of every CLOSED dispatches[] window (any role) still carrying
  // no "timeLogged" marker, written under the calling identity (this test's
  // own stub-architect PAT) — the case #603's own handoff_signal backfill
  // can never reach (a role's LAST dispatch, with no later signal ever
  // coming). Driven against synthetic injected reports, same technique as
  // Case 22/22c above, since a pre-marked or pre-locked entry cannot be
  // produced through report_append_dispatch's own validation.

  // ---- 23a: two fresh, unmarked, CLOSED windows (different roles) -> both
  // backfilled, each its own add_spent_time POST, each marked.
  const BACKFILL_FRESH_TASK_IID = 80;
  injectDraftReport(BACKFILL_FRESH_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T01:00:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
    {
      seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T02:00:00.000Z', ended: '2026-02-01T02:00:10.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
  ]);
  const backfillFreshRes = await reportFinalize.handler({
    taskIid: BACKFILL_FRESH_TASK_IID,
    mr: 90080,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-fresh-finalize-ok', backfillFreshRes.isError === false, JSON.stringify(backfillFreshRes));
  const backfillFreshParsed = JSON.parse(backfillFreshRes.content[0].text);
  assertEq(
    'backfill-fresh-backfilled-seqs',
    JSON.stringify(backfillFreshParsed.closeTimeBackfill.backfilledSeqs.slice().sort()),
    JSON.stringify([1, 2]),
  );
  const backfillFreshSeq1 = backfillFreshParsed.report.dispatches.find((d) => d.seq === 1);
  const backfillFreshSeq2 = backfillFreshParsed.report.dispatches.find((d) => d.seq === 2);
  assertEq('backfill-fresh-seq1-seconds', backfillFreshSeq1.timeLogged && backfillFreshSeq1.timeLogged.seconds, 3600);
  assertEq('backfill-fresh-seq2-seconds', backfillFreshSeq2.timeLogged && backfillFreshSeq2.timeLogged.seconds, 10);
  assertTrue('backfill-fresh-seq1-no-pending', backfillFreshSeq1.timeLoggedPending === undefined, JSON.stringify(backfillFreshSeq1));
  const backfillFreshPosts = spentTimeCalls.filter((c) => c.iid === BACKFILL_FRESH_TASK_IID);
  assertEq('backfill-fresh-post-count', backfillFreshPosts.length, 2);
  const backfillFreshCoderPost = backfillFreshPosts.find((c) => c.duration === '3600s');
  // Task #609: the summary is SHORT by decision — names the real role, kind,
  // seq and Task iid, and a backfilled-at-close marker, but never explains
  // WHY it is billed under the Architect's own identity (that reasoning
  // lives only in close-time-backfill.cjs's own header comment and in the
  // report itself; GitLab's own 255-character timelogs.summary limit could
  // never hold the paragraph the original shape tried to fit).
  // REP-TIME-11: the close-time fallback bills under the closing identity with the short marked summary.
  assertTrue(
    'backfill-fresh-summary-names-real-role-kind-seq-task-never-architect',
    Boolean(backfillFreshCoderPost) &&
      backfillFreshCoderPost.summary === 'coder initial round (dispatches[seq=1]), Task #80 (backfilled at close)' &&
      !/Architect/.test(backfillFreshCoderPost.summary),
    JSON.stringify(backfillFreshPosts),
  );
  // The closing report itself restates what the figure means (Task #604's
  // own "restated in the closing report" requirement) — a fixed, automatic
  // paragraph, never something the caller had to ask for.
  const backfillFreshNote = notesFor(String(BACKFILL_FRESH_TASK_IID)).find((n) => /"schema":\s*"kekrop-task-report\/1"/.test(n.body));
  assertTrue(
    'backfill-fresh-note-restates-time-spent-meaning',
    Boolean(backfillFreshNote) && /Time spent:/.test(backfillFreshNote.body) && /wall clock/i.test(backfillFreshNote.body),
    JSON.stringify(backfillFreshNote),
  );

  // ---- 23b: every window already carries "timeLogged" -> no candidate, no
  // add_spent_time call at all.
  const BACKFILL_ALL_MARKED_TASK_IID = 81;
  injectDraftReport(BACKFILL_ALL_MARKED_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:05:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
      timeLogged: { seconds: 300, at: '2026-02-01T00:05:01.000Z' },
    },
  ]);
  const backfillAllMarkedRes = await reportFinalize.handler({
    taskIid: BACKFILL_ALL_MARKED_TASK_IID,
    mr: 90081,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-all-marked-finalize-ok', backfillAllMarkedRes.isError === false, JSON.stringify(backfillAllMarkedRes));
  const backfillAllMarkedParsed = JSON.parse(backfillAllMarkedRes.content[0].text);
  assertTrue(
    'backfill-all-marked-not-attempted',
    backfillAllMarkedParsed.closeTimeBackfill.attempted === false &&
      backfillAllMarkedParsed.closeTimeBackfill.backfilledSeqs.length === 0,
    JSON.stringify(backfillAllMarkedParsed.closeTimeBackfill),
  );
  assertEq(
    'backfill-all-marked-no-post',
    spentTimeCalls.filter((c) => c.iid === BACKFILL_ALL_MARKED_TASK_IID).length,
    0,
  );
  const backfillAllMarkedSeq1 = backfillAllMarkedParsed.report.dispatches.find((d) => d.seq === 1);
  assertEq('backfill-all-marked-untouched-at', backfillAllMarkedSeq1.timeLogged.at, '2026-02-01T00:05:01.000Z');

  // ---- 23c: a window already LOCKED (timeLoggedPending, no timeLogged) —
  // the exact state an earlier, INTERRUPTED close attempt leaves behind
  // (this Task's own crash-recovery requirement). Recovered by promoting
  // the existing lock's own already-known "seconds", never by a new POST.
  const BACKFILL_PENDING_TASK_IID = 82;
  injectDraftReport(BACKFILL_PENDING_TASK_IID, [
    {
      seq: 1, role: 'qa', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:00:42.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
      timeLoggedPending: { seconds: 42, at: '2026-02-01T00:00:43.000Z' },
    },
  ]);
  const backfillPendingRes = await reportFinalize.handler({
    taskIid: BACKFILL_PENDING_TASK_IID,
    mr: 90082,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-pending-finalize-ok', backfillPendingRes.isError === false, JSON.stringify(backfillPendingRes));
  const backfillPendingParsed = JSON.parse(backfillPendingRes.content[0].text);
  assertEq(
    'backfill-pending-recovered-no-new-post',
    spentTimeCalls.filter((c) => c.iid === BACKFILL_PENDING_TASK_IID).length,
    0,
  );
  const backfillPendingSeq1 = backfillPendingParsed.report.dispatches.find((d) => d.seq === 1);
  assertTrue(
    'backfill-pending-promoted-using-locked-seconds',
    backfillPendingSeq1.timeLogged && backfillPendingSeq1.timeLogged.seconds === 42 && backfillPendingSeq1.timeLoggedPending === undefined,
    JSON.stringify(backfillPendingSeq1),
  );
  assertEq('backfill-pending-backfilled-seqs', JSON.stringify(backfillPendingParsed.closeTimeBackfill.backfilledSeqs), JSON.stringify([1]));

  // ---- 23d: a mix — one already-marked, one fresh unmarked — only the
  // fresh one is a candidate; the marked one is left completely untouched.
  const BACKFILL_MIXED_TASK_IID = 83;
  injectDraftReport(BACKFILL_MIXED_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:05:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
      timeLogged: { seconds: 300, at: '2026-02-01T00:05:01.000Z' },
    },
    {
      seq: 2, role: 'coder', kind: 'rework', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T01:00:00.000Z', ended: '2026-02-01T01:00:20.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
  ]);
  const backfillMixedRes = await reportFinalize.handler({
    taskIid: BACKFILL_MIXED_TASK_IID,
    mr: 90083,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-mixed-finalize-ok', backfillMixedRes.isError === false, JSON.stringify(backfillMixedRes));
  const backfillMixedParsed = JSON.parse(backfillMixedRes.content[0].text);
  assertEq('backfill-mixed-backfilled-seqs', JSON.stringify(backfillMixedParsed.closeTimeBackfill.backfilledSeqs), JSON.stringify([2]));
  assertEq('backfill-mixed-post-count', spentTimeCalls.filter((c) => c.iid === BACKFILL_MIXED_TASK_IID).length, 1);
  const backfillMixedSeq1 = backfillMixedParsed.report.dispatches.find((d) => d.seq === 1);
  assertEq('backfill-mixed-seq1-untouched-at', backfillMixedSeq1.timeLogged.at, '2026-02-01T00:05:01.000Z');

  // ---- 23e: the add_spent_time POST itself fails — finalize still
  // succeeds (never turned into a refused call over a metric it could not
  // write), the window stays unmarked (safe to retry at a later close
  // attempt), and the failure is named in closeTimeBackfill's own "windows".
  const BACKFILL_FAILED_POST_TASK_IID = 84;
  failAddSpentTimeForIid.add(BACKFILL_FAILED_POST_TASK_IID);
  injectDraftReport(BACKFILL_FAILED_POST_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:10:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
  ]);
  const backfillFailedRes = await reportFinalize.handler({
    taskIid: BACKFILL_FAILED_POST_TASK_IID,
    mr: 90084,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-failed-post-finalize-still-ok', backfillFailedRes.isError === false, JSON.stringify(backfillFailedRes));
  const backfillFailedParsed = JSON.parse(backfillFailedRes.content[0].text);
  assertTrue(
    'backfill-failed-post-draft-false',
    backfillFailedParsed.report.draft === false,
    JSON.stringify(backfillFailedParsed.report),
  );
  const backfillFailedSeq1 = backfillFailedParsed.report.dispatches.find((d) => d.seq === 1);
  assertTrue(
    'backfill-failed-post-entry-left-unmarked',
    backfillFailedSeq1.timeLogged === undefined && backfillFailedSeq1.timeLoggedPending === undefined,
    JSON.stringify(backfillFailedSeq1),
  );
  assertTrue(
    'backfill-failed-post-window-reports-failure',
    backfillFailedParsed.closeTimeBackfill.windows.some((w) => w.seq === 1 && w.failed === true),
    JSON.stringify(backfillFailedParsed.closeTimeBackfill),
  );
  failAddSpentTimeForIid.delete(BACKFILL_FAILED_POST_TASK_IID);

  // ===== Case 23f (agent-core Task #610): RECONCILIATION against
  // resource_label_events — a fresh, otherwise-usable CLOSED window whose
  // own [started, ended] span contains a "handoff::done" add event is
  // "unconfirmed", NEVER billed here — direct, measured evidence its own
  // role already had its one chance to bill itself via handoff_signal, even
  // though no "timeLogged" marker was ever placed (the Architect never got
  // to accept that round's handoff before the Task closed). See
  // close-time-backfill.cjs's own header for the full design record this
  // pins.
  const BACKFILL_UNCONFIRMED_TASK_IID = 85;
  // Keeps DEFAULT_LABEL_EVENTS' own "status::backlog" add event too — route/
  // timing mining still needs at least one status:: event to mine a non-null
  // answer (every other fixture in this file relies on that same default);
  // this override only ADDS the handoff::done event the reconciliation check
  // itself needs, never replaces the array outright.
  labelEventsByTask[String(BACKFILL_UNCONFIRMED_TASK_IID)] = DEFAULT_LABEL_EVENTS.concat([
    { action: 'add', label: { name: 'handoff::done' }, created_at: '2026-02-01T00:04:30.000Z' },
  ]);
  injectDraftReport(BACKFILL_UNCONFIRMED_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:05:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
  ]);
  const backfillUnconfirmedRes = await reportFinalize.handler({
    taskIid: BACKFILL_UNCONFIRMED_TASK_IID,
    mr: 90085,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-unconfirmed-finalize-still-ok', backfillUnconfirmedRes.isError === false, JSON.stringify(backfillUnconfirmedRes));
  const backfillUnconfirmedParsed = JSON.parse(backfillUnconfirmedRes.content[0].text);
  assertEq(
    'backfill-unconfirmed-not-backfilled',
    backfillUnconfirmedParsed.closeTimeBackfill.backfilledSeqs.length,
    0,
  );
  assertTrue(
    'backfill-unconfirmed-window-flagged',
    backfillUnconfirmedParsed.closeTimeBackfill.windows.some((w) => w.seq === 1 && w.unconfirmed === true && w.attempted === false),
    JSON.stringify(backfillUnconfirmedParsed.closeTimeBackfill),
  );
  assertEq(
    'backfill-unconfirmed-no-post',
    spentTimeCalls.filter((c) => c.iid === BACKFILL_UNCONFIRMED_TASK_IID).length,
    0,
  );
  const backfillUnconfirmedSeq1 = backfillUnconfirmedParsed.report.dispatches.find((d) => d.seq === 1);
  assertTrue(
    'backfill-unconfirmed-entry-left-unmarked',
    backfillUnconfirmedSeq1.timeLogged === undefined && backfillUnconfirmedSeq1.timeLoggedPending === undefined,
    JSON.stringify(backfillUnconfirmedSeq1),
  );

  // ===== Case 23g (agent-core Task #610): the resource_label_events feed
  // itself is unreadable at RECONCILIATION time (mining's own EARLIER read
  // of the identical endpoint, for route/timing, still succeeds — only the
  // SECOND, later read this Task adds is made to fail) — every fresh
  // candidate this call would otherwise have billed is left "unconfirmed"
  // rather than guessed safe, the same "never silently over-count" direction
  // this whole module already accepts an under-count to preserve.
  const BACKFILL_FEED_UNREADABLE_TASK_IID = 86;
  failLabelEventsAtCountForIid.set(String(BACKFILL_FEED_UNREADABLE_TASK_IID), 2);
  injectDraftReport(BACKFILL_FEED_UNREADABLE_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:05:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
  ]);
  const backfillFeedUnreadableRes = await reportFinalize.handler({
    taskIid: BACKFILL_FEED_UNREADABLE_TASK_IID,
    mr: 90086,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-feed-unreadable-finalize-still-ok', backfillFeedUnreadableRes.isError === false, JSON.stringify(backfillFeedUnreadableRes));
  const backfillFeedUnreadableParsed = JSON.parse(backfillFeedUnreadableRes.content[0].text);
  assertEq(
    'backfill-feed-unreadable-not-backfilled',
    backfillFeedUnreadableParsed.closeTimeBackfill.backfilledSeqs.length,
    0,
  );
  assertTrue(
    'backfill-feed-unreadable-window-flagged',
    backfillFeedUnreadableParsed.closeTimeBackfill.windows.some((w) => w.seq === 1 && w.unconfirmed === true && w.attempted === false),
    JSON.stringify(backfillFeedUnreadableParsed.closeTimeBackfill),
  );
  assertEq(
    'backfill-feed-unreadable-no-post',
    spentTimeCalls.filter((c) => c.iid === BACKFILL_FEED_UNREADABLE_TASK_IID).length,
    0,
  );
  assertTrue('backfill-feed-unreadable-poison-consumed', !failLabelEventsAtCountForIid.has(String(BACKFILL_FEED_UNREADABLE_TASK_IID)), 'poison must be consumed');

  // ===== Case 23h (agent-core Task #610 rework round 3, the "shortfall"
  // half): a CLOSED window carrying "timeLogAttemptFailed" (handoff_accept's
  // own new marker — see report-schema.cjs's own header) whose own
  // [started, ended] span ALSO contains a genuine "handoff::done" label
  // event, exactly the shape a role's label-first-then-billing-failed
  // signal leaves behind. Without the marker, Case 23f's own check above
  // would read that event as proof of a successful bill and leave this
  // window "unconfirmed" forever — a real, permanent loss, not the accepted
  // under-count this design otherwise trades for safety. WITH the marker,
  // close-time-backfill.cjs bills it exactly once, as its own marked
  // fallback (the real executing role named in the timelog's own summary,
  // per buildSummary — GitLab's per-person breakdown is wrong for this one
  // entry, by design, exactly as it already is for the ordinary #603/#604
  // backfill case).
  const BACKFILL_ATTEMPT_FAILED_TASK_IID = 87;
  labelEventsByTask[String(BACKFILL_ATTEMPT_FAILED_TASK_IID)] = DEFAULT_LABEL_EVENTS.concat([
    { action: 'add', label: { name: 'handoff::done' }, created_at: '2026-02-01T00:04:30.000Z' },
  ]);
  injectDraftReport(BACKFILL_ATTEMPT_FAILED_TASK_IID, [
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:05:00.000Z',
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
      timeLogAttemptFailed: { at: '2026-02-01T00:04:31.000Z', reason: 'add_spent_time POST failed (fixture)' },
    },
  ]);
  const backfillAttemptFailedRes = await reportFinalize.handler({
    taskIid: BACKFILL_ATTEMPT_FAILED_TASK_IID,
    mr: 90087,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['backlog'], code: { tests_added: 0 } },
  });
  assertTrue('backfill-attempt-failed-finalize-ok', backfillAttemptFailedRes.isError === false, JSON.stringify(backfillAttemptFailedRes));
  const backfillAttemptFailedParsed = JSON.parse(backfillAttemptFailedRes.content[0].text);
  assertEq(
    'backfill-attempt-failed-backfilled-seq',
    JSON.stringify(backfillAttemptFailedParsed.closeTimeBackfill.backfilledSeqs),
    JSON.stringify([1]),
  );
  assertEq(
    'backfill-attempt-failed-exactly-one-post',
    spentTimeCalls.filter((c) => c.iid === BACKFILL_ATTEMPT_FAILED_TASK_IID).length,
    1,
  );
  const backfillAttemptFailedPost = spentTimeCalls.find((c) => c.iid === BACKFILL_ATTEMPT_FAILED_TASK_IID);
  assertTrue(
    'backfill-attempt-failed-summary-names-real-role',
    Boolean(backfillAttemptFailedPost) && String(backfillAttemptFailedPost.summary).indexOf('coder') !== -1,
    JSON.stringify(backfillAttemptFailedPost),
  );
  const backfillAttemptFailedSeq1 = backfillAttemptFailedParsed.report.dispatches.find((d) => d.seq === 1);
  assertTrue(
    'backfill-attempt-failed-now-timeLogged',
    backfillAttemptFailedSeq1.timeLogged && backfillAttemptFailedSeq1.timeLogged.seconds === 300,
    JSON.stringify(backfillAttemptFailedSeq1),
  );
  // The stale marker is never cleared by this write — harmless, since the
  // candidate filter at the very top of the sweep already excludes any
  // entry carrying "timeLogged", regardless of what else it also carries.
  assertTrue(
    'backfill-attempt-failed-old-marker-still-present',
    Boolean(backfillAttemptFailedSeq1.timeLogAttemptFailed),
    JSON.stringify(backfillAttemptFailedSeq1),
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report.test.sh cases passed (report_open/append_dispatch/patch_dispatch/finalize/get, ' +
      'model-family and token-split refusals, open-ended append + in-place patch (#302 gap 1), ' +
      'already-finalized refusal, park_ask/park_answer non-ASCII round-trip, comment_post/update/list, ' +
      'report_finalize mined-field schema validation incl. the six real broken-report regressions (#321), ' +
      '"started"/"ended" server-stamped from this server\'s own clock, never caller input, at both ' +
      'append and patch time (#349) — a caller-supplied "started" or "ended" refused outright as a ' +
      'forbidden key at each call site, the "ended < started" guard exercised directly as a unit test ' +
      'of the exported pure function since no supported path can reach it any more, a second patch ' +
      'refusing to reopen/move an already-closed window (#337 rework, unchanged in spirit), report_finalize ' +
      'requiring "fields" (an omitted or empty argument refused, reproducing and closing agent-core Task ' +
      '#333\'s own close defect, and the former literal "none" sentinel refused too since #478, once ' +
      'mining became unconditional), report_correct_mined_fields ' +
      'appending (never overwriting) an audit-trailed correction to an already-finalized report (#344), and ' +
      'adoptionEntryText/followUpsText round-tripping byte-for-byte through the JSON fence for every ' +
      'adversarial embedded-marker shape that used to defeat #346\'s own prose-paragraph reader, plus the ' +
      'new nested report.adoptionEntryText/report.followUpsText JSON-fence storage shape itself (#350), and ' +
      'report_finalize sweeping (never refusing) a still-open dispatches[] window at finalize time — one ' +
      'open window, several in one report (with an already-closed sibling left untouched), none open at ' +
      'all, and a genuinely legacy-shaped entry (agent-core Task #75\'s own draft shape) — each marked ' +
      '"autoClosed": true + "finalizeUpperBound": true (agent-core Task #558: a real upper bound at this ' +
      'call\'s own clock, never the pre-#558 zero-length "ended = started" shape) and reported via the ' +
      'tool\'s own "zeroedSeqs", with report_patch_dispatch still ' +
      'refusing a caller-supplied "autoClosed" key (#352), and report_open (#513) REUSING an existing OPEN ' +
      'draft rather than refusing — same note id, dispatches[] preserved, branch/issue refreshed to the ' +
      'redo\'s own values, observably marked "reused": true — while still refusing outright once a report is ' +
      'genuinely FINALIZED, proven end-to-end against the exact orphan-creating sequence #510 measured 24 ' +
      'times group-wide (open, dispatch, "crash", redo, finish, finalize — exactly one note throughout), and ' +
      'report_finalize\'s own close-time backfill (agent-core Task #604) of every genuinely MEASURABLE ' +
      'dispatches[] window (any role) still carrying no "timeLogged" marker — a fresh window POSTed and marked with the real role ' +
      'named in its own SHORT add_spent_time summary (never the Architect-attribution reason, dropped from the ' +
      'timelog itself by agent-core Task #609 since it never fit GitLab\'s 255-character limit), a Task with every window ' +
      'already marked making no call at all, a timeLoggedPending lock from an interrupted earlier close ' +
      'attempt recovered by promotion alone (never a new POST), a marked/unmarked mix leaving the marked ' +
      'entry untouched, a failed POST leaving finalize itself unaffected and the window safely unmarked, and ' +
      'the closing report itself automatically restating what the time figure means; plus (MR !646 round 1, ' +
      'Reviewer-caught) close-time backfill NEVER treats a window the open-window sweep itself just closed as ' +
      'a candidate, whether it is the sole window on the report or sits alongside a genuinely closed sibling in ' +
      'the same one — a GUESSED upper bound (finalizeUpperBound) is never a confirmed handoff, and is named, ' +
      'never silently dropped, in closeTimeBackfill\'s own "windows" as "guessedBound": true; plus (agent-core ' +
      'Task #610) close-time backfill RECONCILES against this Task\'s own resource_label_events feed before ' +
      'ever billing a fresh candidate — a window whose own [started, ended] span contains a handoff::done add ' +
      'event is left "unconfirmed" (its own role already had its one chance to bill it via handoff_signal, ' +
      'even with no "timeLogged" marker ever placed), and the identical "unconfirmed" outcome applies when ' +
      'the feed itself cannot be read at reconciliation time (mining\'s own EARLIER read of the same endpoint ' +
      'still succeeds) — neither case is ever guessed safe and billed anyway; plus (agent-core Task #610 ' +
      'rework round 3) a CLOSED window carrying handoff_accept\'s own new "timeLogAttemptFailed" marker is ' +
      'billed exactly once despite its own [started, ended] span containing a genuine handoff::done label ' +
      'event — the marker is direct proof that event does NOT mean "already billed", closing the shortfall ' +
      'left by reverting handoff-signal.cjs\'s own call order back to label-first\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" SCHEMA_PATH="$SCHEMA_PATH" node "$RUNNER"
