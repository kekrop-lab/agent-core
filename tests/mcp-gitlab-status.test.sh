#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the three-owned-operations tool family added under
# tooling/mcp-gitlab/tools/ by #253 (parent #248, deps #249/#250/#251/#252/
# #257/#261/#262): status_transition, item_block, item_unblock,
# handoff_signal, handoff_accept, label_add, label_remove. Same shape and
# spirit as tests/mcp-gitlab-work-items.test.sh: deliberately at the
# repository ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), speaking BOTH the GraphQL surface
# (workItemTypes, workItems(iids:...)) and the REST surface (project,
# issues GET/PUT) these tool handlers actually call, and a throwaway PAT
# file written into a scratch directory. Connection facts (host/projectId/
# role/secretsDir) are supplied the way context.cjs documents: environment
# variables, never a call argument.
#
# EVERY REQUEST THE STUB RECEIVES IS LOGGED (method, pathname, parsed body)
# — this is the load-bearing difference from a plain end-state assertion
# (#253's own dispatch instruction): the single-request-coupling scenarios
# below assert on the LOG itself (exactly one PUT, carrying add_labels AND
# remove_labels together in the SAME request body) rather than merely on
# the item's state afterwards, which two sequential PUTs would also reach.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#253's own
# "Oracle" text).
#
# Scenarios (per #253's own Oracle section):
#   1. status_transition: a legal and an illegal transition, per item type
#      (Task status::* and Issue issue::*).
#   2. status_transition: single-request coupling — exactly ONE PUT, add
#      and remove together — for a legal transition. 2a (#341): resuming a
#      Task out of status::awaiting-answer additionally clears
#      handoff::answered in that SAME PUT, whether or not the Task actually
#      carried it (the quick-action-forgotten case still resumes cleanly,
#      never refused).
#   3. handoff_accept: single-request coupling — exactly ONE PUT, removing
#      handoff::done AND the old status:: label while adding the new one,
#      all in the SAME request.
#  3a. agent-core Task #567: handoff_signal's widened "kind" argument —
#      "question" adds handoff::question (one PUT, add_labels only,
#      idempotent); an unrecognized kind is refused, no GitLab call made.
# 3a2. agent-core Task #568: handoff_signal ALSO writes one add_spent_time
#      timelog, attributed to the calling role, but ONLY on the "just added
#      the label" branch (idempotent re-signal sends neither PUT nor POST).
#      Three shapes: an open dispatches[] window for this role (one POST,
#      duration carries an explicit "s" suffix); no open window for this
#      role (spentTime.attempted:false, no POST, handoff still succeeds);
#      the POST itself fails (spentTime.failed:true, label still lands).
# 3a3. agent-core Task #603: the per-entry "timeLogged" marker — the
#      idempotency lock checked BEFORE every spend call, never after. A
#      signal backfills every unmarked CLOSED window of its own role
#      alongside its current open one (real started..ended duration, oldest
#      seq first); a Task whose windows are all marked makes no spend call
#      at all; a closed unmarked window of a DIFFERENT role is never a
#      candidate. Rework r2: the lock is TWO-PHASE — a "timeLoggedPending"
#      reservation persisted BEFORE the add_spent_time POST, promoted to the
#      final "timeLogged" marker in a SEPARATE persist call afterward — so a
#      window whose promotion fails after a real POST is NEVER re-POSTed by
#      a later signal (only the promotion is retried, using the lock's own
#      already-known duration); pinned on a two-window fixture proving the
#      locked window's own total POST count across both signals stays at
#      exactly one, never two, while an untouched sibling window still gets
#      recovered with its own first and only POST.
#  3b. #567: status_transition's coupled removal of handoff::question,
#      UNCONDITIONAL on every Task move — proven on both of that label's
#      legitimate next moves: into the park (status::awaiting-answer), and
#      into the next dispatch (a legal rework edge).
#  3c. #567: handoff_accept ALSO clears handoff::question, unconditionally,
#      on its own coupled PUT — the composed case where a question was
#      never cleared by an intervening status_transition call and the SAME
#      round later signals handoff::done instead.
#  3d. #567: a bare label_remove of handoff::question is still refused —
#      both the structural-family guard (any caller) and the
#      ARCHITECT_ONLY_TOOLS permission layer (a non-Architect role).
#   4. item_unblock refused with an open internal dependency — nothing
#      mutated (no PUT sent at all).
#  4a. #423: the same open-internal refusal is NEVER bypassed by the
#      opaque-half explicit-intent arguments — `externalResolved: true` +
#      `resolvedBy` supplied alongside an open internal dependency still
#      refuses on the internal check, ignoring the flag entirely (no PUT, no
#      note POST sent).
#   5. item_unblock deferred (not performed) with an external reference,
#      even once every internal dependency has closed — nothing mutated,
#      neither explicit-intent argument supplied.
#  5a. #423: `externalResolved` without `resolvedBy` (and vice versa) is
#      rejected outright — neither argument alone does anything.
#  5b. #423: the opaque-half explicit-intent path itself — both
#      `externalResolved: true` and a non-empty `resolvedBy` supplied, every
#      internal dependency already closed: `blocked` is removed AND a
#      durable note carrying `resolvedBy` is posted to the item, `depends-on`
#      itself never touched.
#  5c. #423 rework r1: the explicit-intent path's own documented FAILURE
#      WINDOW (item-unblock.cjs's own header) — the resolvedBy note posts,
#      the following blocked-label PUT is then forced to fail: the note
#      still lands, `blocked` stays present, and the call surfaces
#      isError:true naming the note that already posted (mirrors
#      tests/mcp-gitlab-report.test.sh's own Case 18 for park_answer).
#   6. FINAL, #335 (see policy.cjs's own comment where narrowHandoffOwnTaskOnly
#      used to live): handoff_signal on someone else's Task is ALLOWED by the
#      PERMISSION layer, not refused — that narrowing function is deleted
#      outright, permanently, not merely unwired (there is no live GitLab-side
#      fact this server could ever check "the session's own Task" against).
#      Asserted here too, alongside the own-Task case, because #253's own
#      Oracle named this rule directly and this file must not silently drift
#      from what tests/mcp-gitlab-permissions.test.sh already pins.
#   7. A structural label refused through label_add — and (#269) "follow-up"
#      refused through BOTH label_add and label_remove, since it is a
#      provenance marker rather than a structural family with its own
#      dedicated operation (tools/lib/user-label-guard.cjs's own reasoning).
#  7a. #345: EVERY structural family (kind::/status::/issue::/repo::/
#      blocked/handoff::/review::/qa::) refused through BOTH label_add and
#      label_remove — closing the coverage gap on the families this file
#      never had a case for at all (kind::/issue::/review::/qa::).
#   8. item_close (#270, extended to Issue at rework r1): single-request
#      coupling — exactly ONE PUT. Task arm: removing the status:: label AND
#      closing (state_event: close) together, adding none. Issue arm: adding
#      issue::resolved AND removing the prior issue::* classifier AND
#      closing, together — a genuinely different, addition-based terminal
#      step (task-close.md's Parent-Issue Closure Sweep), not the same
#      operation as the Task arm. Also: refused on an already-closed Task
#      and on an Issue already carrying issue::resolved (nothing mutated
#      either way).
#  8a. item_close (#468): the Parent-Issue Closure Sweep's own DETECTION
#      half, moved from Architect memory into the tool itself — closing a
#      Task now reads its parent's remaining children off the hierarchy
#      widget and acts on three outcomes: no parent (fixture #60 above,
#      result carries no "parent" key at all — no noise on the ordinary
#      case); the parent still has another open child (left untouched,
#      reported explicitly, naming the still-open sibling); the Task was
#      the last open child (the parent is closed through the SAME coupled
#      transition the Issue arm above performs, reused rather than
#      reimplemented). Every outcome once a parent exists is reported
#      explicitly in the result — the decision this Task named as its own
#      to make, taken on the argument that closing an Issue is an event,
#      never a silent side effect of closing one of its Tasks.
#  8b. item_close (#468 rework r1, Reviewer-caught regression): a genuine
#      GitLab-side failure on EITHER half of the parent sweep — the
#      GraphQL read or the close PUT — must never propagate into
#      isError:true for the whole call, since the Task's own close has
#      already succeeded by the time either can fail. Pinned distinctly:
#      the parent's own GraphQL read failing (reason worded "could not be
#      read: ..."), and the parent's own close PUT failing AFTER the
#      child's own close PUT already succeeded (reason worded "close
#      failed: ...") — both leave the Task's own result reporting
#      itemType/closed:true untouched, with the parent outcome reported
#      honestly as attempted-and-failed rather than folded into a blanket
#      refusal.
#   9. item_reopen (#270, extended to Issue at rework r1): single-request
#      coupling — exactly ONE PUT. Task arm: reopening (state_event: reopen)
#      AND adding the entry-state status:: label together. Issue arm: the
#      same reopen+add-entry-label coupling, PLUS removing the kept
#      issue::resolved label in the same PUT — the one place an Issue label
#      is ever removed in this tool family. Also: refused on a still-open
#      Task and a still-open Issue (nothing to reopen either way).
#  10. mr_label_verify (#270): happy path — one PUT against the merge
#      request, add_labels only.
#  11. status_transition's Issue-intake language-block gate (#323):
#      non-English project + no block refused on BOTH legal edges out of
#      issue::backlog, with the refusal naming its own rule and
#      work_item_update; non-English project + block present allowed;
#      English project allowed with no block, through all three fallback
#      paths (no agent_config.md, empty key, unrecognized value); the gate
#      is scoped to leaving issue::backlog only (ungated once past it); a
#      Task's own status::* is never gated by this at all. Rework r1: an
#      en-US regional English subtag is allowed, and a plausible-but-fake
#      language token (zz) is refused (a documented, deliberate departure
#      from manifesto.md §0). Rework r2: two real locale shapes the r1
#      regex still missed and silently let through the fallback instead
#      of arming the gate — ru_RU (POSIX underscore notation) and
#      zh-Hans-CN (three-part BCP-47 language+script+region) are both now
#      recognized non-English and refused.
#
# Plus the surrounding happy paths and "nothing to do" refusals every case
# above needs a working comparison against (item_block, handoff_signal,
# handoff_accept "nothing to accept", label_add/label_remove happy paths).
#
# Usage: sh tests/mcp-gitlab-status.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-status-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md §3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-status-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';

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

const statusTransition = loadTool('status-transition.cjs');
const itemBlock = loadTool('item-block.cjs');
const itemUnblock = loadTool('item-unblock.cjs');
const handoffSignal = loadTool('handoff-signal.cjs');
const handoffAccept = loadTool('handoff-accept.cjs');
const labelAdd = loadTool('label-add.cjs');
const labelRemove = loadTool('label-remove.cjs');
const itemClose = loadTool('item-close.cjs');
const itemReopen = loadTool('item-reopen.cjs');
const mrLabelVerify = loadTool('mr-label-verify.cjs');

const policy = require(path.join(toolsDir, '..', 'policy.cjs'));
// #486: item-close.cjs's own Task-arm report gate now calls listNotes/
// findReportNote before closing a Task — every Task fixture in this file
// therefore needs a report note the gate accepts, or every item_close
// Task-arm case in this file (its actual subject: status-transition,
// handoff::done sweep, Parent-Issue Closure Sweep — none of it about
// reports) would break on an unrelated "no report" refusal. See
// autoCompleteReportNoteFor's own header below.
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };

function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

const items = new Map();

// item_close parent-sweep failure fixtures (#468 rework r1): a set of
// parent iids whose OWN workItems(iids:...) GraphQL read is poisoned to
// come back as a GraphQL-level error (real GitLab shape: HTTP 200 body
// carrying a non-empty top-level "errors" array, per gitlab.cjs's own
// graphqlRequest — NOT an HTTP-level failure), so `closeParentIfLastOpenChild`'s
// own read-side try/catch has a real GitlabRequestError to catch rather
// than a fixture that could never actually happen against a live GitLab.
// Declared here (ahead of the fixtures below that populate it) rather than
// beside handleGraphQL() further down, since fixture seeding runs at
// module-load time, top to bottom.
const POISON_GRAPHQL_READ_IIDS = new Set();

function seed(iid, type, title, labels, description) {
  items.set(iid, {
    iid,
    gid: gidWI(iid),
    type,
    title,
    state: 'opened',
    description: description || '',
    labels: new Set(labels),
    // Hierarchy widget fixture (#468's own item_close Parent-Issue Closure
    // Sweep detection): null unless a case below sets it explicitly via
    // `items.get(<child>).parentIid = <parent>`, mirroring how every other
    // per-item override in this file (e.g. `.state = 'closed'`) is applied
    // after `seed()` rather than threaded through its own parameter list.
    parentIid: null,
  });
}

function dependsOnDescription(dependsOn) {
  const r = policy.renderDescription({ summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}

// Same shape, but with a REAL non-English language summary block (#323's
// own gate needs a fixture that is not "plain English, no block").
function dependsOnDescriptionWithRuBlock(dependsOn) {
  const r = policy.renderDescription({
    summary: 'Тело на русском',
    summaryLanguage: 'ru',
    english: 'English body',
    dependsOn,
  });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}

// ---- Task fixtures ---------------------------------------------------
seed(30, 'Task', 'Legal/illegal transition subject', ['kind::chore', 'status::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(31, 'Task', 'handoff_signal happy path', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(32, 'Task', 'handoff_accept happy path', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done'], dependsOnDescription([]));
seed(33, 'Task', 'handoff_accept illegal transition', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done'], dependsOnDescription([]));
seed(34, 'Task', 'handoff_accept nothing to accept', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(36, 'Task', 'Open internal dependency', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(39, 'Task', 'Closed internal dependency', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(39).state = 'closed';
seed(
  35,
  'Task',
  'item_unblock: open internal dependency',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([{ link: 36, kind: 'task' }]),
);
seed(
  37,
  'Task',
  'item_unblock: external reference deferred',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([{ link: 'https://example.com/upstream', kind: 'external' }]),
);
seed(
  38,
  'Task',
  'item_unblock: happy path',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([{ link: 39, kind: 'task' }]),
);
seed(40, 'Task', 'item_block happy path', ['kind::chore', 'status::backlog', 'repo::agent-core'], dependsOnDescription([]));
// #423: opaque-half explicit-intent path — every internal dependency
// (#39) already closed, one external/opaque reference present, and the
// caller supplies BOTH externalResolved:true and a non-empty resolvedBy.
seed(
  42,
  'Task',
  'item_unblock: explicit-intent path (#423)',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([
    { link: 39, kind: 'task' },
    { link: 'https://example.com/upstream', kind: 'external' },
  ]),
);
// #423 rework r1: same shape as #42, dedicated to the explicit-intent
// path's own FAILURE WINDOW — the resolvedBy note lands, the following
// blocked-label PUT is then forced to fail (failNextIssuePatch above).
seed(
  43,
  'Task',
  'item_unblock: opaque-half explicit-intent failure window (#423 rework r1)',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([
    { link: 39, kind: 'task' },
    { link: 'https://example.com/upstream', kind: 'external' },
  ]),
);
// status_transition resume-from-park coupling fixtures (#341, workflow.md
// §11's scope item 3): resuming out of status::awaiting-answer must clear
// handoff::answered in the SAME PUT, whether or not the Task actually
// carries it (the quick-action-forgotten case still resumes cleanly).
seed(105, 'Task', 'status_transition: resume from park removes handoff::answered, coupled', ['kind::chore', 'status::awaiting-answer', 'repo::agent-core', 'handoff::answered'], dependsOnDescription([]));
seed(106, 'Task', 'status_transition: resume from park with handoff::answered absent — no-op removal, not a refusal', ['kind::chore', 'status::awaiting-answer', 'repo::agent-core'], dependsOnDescription([]));

// handoff_signal "kind" fixtures (#567): the widened tool defaults to
// "done" (fixture #31 above already proves that path unaffected) and now
// also accepts "question" — the sub-session's escalation signal.
seed(120, 'Task', 'handoff_signal kind:"question" happy path (#567)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));

// status_transition/handoff_accept coupled-removal-of-handoff::question
// fixtures (#567, core/workflow.md §3/§11's scope item 3): BOTH of that
// label's legitimate next moves — into the park, and into the next
// dispatch — must clear it in the SAME PUT as whichever move actually
// happens, plus the composed case where handoff_accept is the one that
// eventually clears it instead (see status-transition.cjs/handoff-accept.cjs
// headers).
seed(121, 'Task', 'status_transition: park clears handoff::question, coupled (#567)', ['kind::chore', 'status::review', 'repo::agent-core', 'handoff::question'], dependsOnDescription([]));
seed(122, 'Task', 'status_transition: dispatch-onward clears handoff::question, coupled (#567)', ['kind::chore', 'status::review', 'repo::agent-core', 'handoff::question'], dependsOnDescription([]));
seed(123, 'Task', 'handoff_accept: composed case clears handoff::done AND handoff::question together (#567)', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done', 'handoff::question'], dependsOnDescription([]));

// handoff_signal agent-attributed timelog fixtures (agent-core Task #568):
// the signal itself already has coverage above (fixtures #31/#120) — these
// three add the SEPARATE "did it also write a timelog" axis, on top of that
// same "just added the label" path.
//   #130: a report carrying an open dispatches[] window for THIS role (the
//         stub's own ROLE, 'architect') — the ordinary case, one
//         add_spent_time POST, duration carries an explicit "s" suffix.
//   #131: a report whose only dispatches[] entry is for a DIFFERENT role —
//         no open window for 'architect' at all — the handoff itself still
//         succeeds, spentTime.attempted comes back false, no POST is sent.
//   #132: same open window as #130, but the stub's own add_spent_time route
//         is made to fail for this one iid — the label still lands,
//         spentTime.failed comes back true, nothing is retried or rolled
//         back (see handoff-signal.cjs's own header, sub-problem (b)).
seed(130, 'Task', 'handoff_signal: writes a timelog for the open dispatches[] window (#568)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(131, 'Task', 'handoff_signal: no open window for this role — spentTime.attempted false, handoff still succeeds (#568)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(132, 'Task', 'handoff_signal: add_spent_time write itself fails — label lands, spentTime.failed true (#568)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));

// handoff_signal per-entry timeLogged marker fixtures (agent-core Task
// #603): the widened "backfill every unmarked window of THIS role" axis.
//   #133: an earlier CLOSED, unmarked window of THIS role PLUS the current
//         open window — both are candidates; two add_spent_time POSTs, both
//         windows come back marked, the closed one flagged "backfilled".
//   #134: every dispatches[] window of THIS role already carries a
//         "timeLogged" marker — spentTime.attempted false, NO POST at all.
//   #135: the only dispatches[] entry is a CLOSED, unmarked window of a
//         DIFFERENT role — never a candidate for this role; no POST.
//   #136: the crash window — add_spent_time succeeds but the report note's
//         own PUT (the marker persist) is made to fail once; the label
//         still lands, the window stays unmarked, and the NEXT round's own
//         signal (fixture set up further below, once #136's window is
//         closed) backfills it — pinning the stated crash resolution.
//   #137: rework r1 (review of #603's own MR !642) — the SAME crash window,
//         but with a SECOND unmarked candidate present (two CLOSED windows,
//         seq 1 and seq 2), pinning the "blast radius bounded to exactly
//         one window" claim directly: seq 1's marker persist fails, seq 2
//         gets NO POST at all in that same signal (not zero windows
//         attempted overall, but zero POSTs tagged seq=2 specifically), and
//         the next round's own signal recovers seq 2 with EXACTLY one POST
//         tagged seq=2 — never zero (forgotten), never two (double-billed).
seed(133, 'Task', 'handoff_signal: backfills an earlier closed unmarked window plus the current open one (#603)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(134, 'Task', 'handoff_signal: every window already time-logged — no spend call at all (#603)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(135, 'Task', 'handoff_signal: closed unmarked window belongs to a different role — never a candidate (#603)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(136, 'Task', 'handoff_signal: marker persist fails after a successful POST — stated crash resolution (#603)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(137, 'Task', 'handoff_signal: crash with a SECOND unmarked candidate present — blast radius bounded to exactly one window (#603 rework r1)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));

seed(
  41,
  'Task',
  'label_add/label_remove subject',
  ['kind::chore', 'status::backlog', 'repo::agent-core', 'module::already-there'],
  dependsOnDescription([]),
);

// ---- Issue fixtures ----------------------------------------------------
seed(50, 'Issue', 'Legal issue transition', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(51, 'Issue', 'Illegal issue transition (terminal)', ['kind::chore', 'issue::resolved', 'repo::agent-core']);

// ---- Issue-intake language-block gate fixtures (#323) ------------------
// A refused call never mutates the item (asserted below), so the SAME
// no-block/backlog fixture (90) is reused for both edges leaving
// issue::backlog (-> issue::planned AND -> issue::resolved).
seed(90, 'Issue', 'language gate: no block, non-English project, refused', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(91, 'Issue', 'language gate: has ru block, non-English project, allowed', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescriptionWithRuBlock([]));
seed(96, 'Issue', 'language gate: no block, English project (no agent_config.md), allowed', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(97, 'Issue', 'language gate: no block, English project (empty key), allowed', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(98, 'Issue', 'language gate: no block, English project (unrecognized value), allowed', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(99, 'Issue', 'language gate: no block, non-English project, past entry state (issue::planned) — ungated', ['kind::chore', 'issue::planned', 'repo::agent-core'], dependsOnDescription([]));
seed(100, 'Task', 'language gate: Task status::* is never gated', ['kind::chore', 'status::backlog', 'repo::agent-core'], dependsOnDescription([]));
// rework r1 (#323): the two shapes the original test set missed.
seed(101, 'Issue', 'language gate: no block, project language en-US (regional English subtag), allowed', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(102, 'Issue', 'language gate: no block, project language "zz" (plausible but non-existent), refused — pinned known departure from §0', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));
// rework r2 (#323): two real locale shapes the r1 regex still missed and
// silently let through the older unrecognized->English fallback instead of
// arming the gate — pinned now that LANGUAGE_TOKEN_RE is widened to cover them.
seed(103, 'Issue', 'language gate: no block, project language "ru_RU" (POSIX underscore locale notation), refused', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(104, 'Issue', 'language gate: no block, project language "zh-Hans-CN" (three-part BCP-47 language+script+region), refused', ['kind::chore', 'issue::backlog', 'repo::agent-core'], dependsOnDescription([]));

// ---- item_close/item_reopen fixtures (#270) ----------------------------
seed(60, 'Task', 'item_close happy path', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(61, 'Task', 'item_close: already closed', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(61).state = 'closed';
seed(62, 'Issue', 'item_close: Issue happy path (#270 rework r1)', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(63, 'Task', 'item_reopen happy path', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(63).state = 'closed';
items.get(63).labels = new Set(['kind::chore', 'repo::agent-core']); // item_close's own terminal step leaves no status:: label
seed(64, 'Task', 'item_reopen: still open', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));

// item_close/item_reopen Issue arm fixtures (#270 rework r1, Architect scope
// extension — task-close.md's "Parent-Issue Closure Sweep"): an Issue's own
// terminal label, issue::resolved, is REACHED and KEPT (never removed) at
// close, unlike a Task's removal-only terminal step — these fixtures prove
// that distinct shape end-to-end, not merely that policy.cjs's graph agrees
// with itself offline.
seed(65, 'Issue', 'item_close: Issue already resolved (terminal, no legal edge)', ['kind::chore', 'issue::resolved', 'repo::agent-core']);

// item_close handoff::done sweep fixture (#302 gap 2): a Task closed while
// still carrying handoff::done (the state #300 actually hit) must have it
// swept in the SAME coupled PUT — the terminal step has no other legal way
// to remove it afterward (label_remove refuses the structural family;
// handoff_accept needs a live status::* target to advance TO, which a
// closed item no longer offers).
seed(68, 'Task', 'item_close: handoff::done sweep (#302 gap 2)', ['kind::chore', 'status::review', 'repo::agent-core', 'handoff::done'], dependsOnDescription([]));

// item_close Parent-Issue Closure Sweep fixtures (#468): the DETECTION half
// task-close.md's own procedure used to leave to the Architect's memory,
// now performed by item_close itself when the closed item is a Task. Three
// cases, matching task-close.md's own three outcomes exactly:
//   - no parent — covered by reusing fixture #60 above (its own assertion
//     below checks the result carries no "parent" key at all).
//   - parent still has another open child — fixtures 110-112.
//   - the Task was the parent's last open child — fixtures 113-114.
seed(110, 'Issue', 'item_close parent-sweep: parent, still has an open child (#468)', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(111, 'Task', 'item_close parent-sweep: subject, closed, sibling stays open (#468)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(111).parentIid = 110;
seed(112, 'Task', 'item_close parent-sweep: sibling, stays open (#468)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(112).parentIid = 110;

seed(113, 'Issue', 'item_close parent-sweep: parent, closed as the last open child closes (#468)', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(114, 'Task', 'item_close parent-sweep: subject, sole open child (#468)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(114).parentIid = 113;

// item_close parent-sweep FAILURE fixtures (#468 rework r1): a genuine
// GitLab-side failure reading or closing the parent must never propagate
// into isError:true for the whole call — the Task's own close has already
// succeeded by the time either failure can occur. Two distinct failure
// points, matching the two try/catch blocks `closeParentIfLastOpenChild`
// now has: the parent's own GraphQL read, and the parent's own close PUT.
seed(115, 'Issue', 'item_close parent-sweep: parent, GraphQL read fails (#468 rework r1)', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(116, 'Task', 'item_close parent-sweep: subject, sole open child, parent read fails (#468 rework r1)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(116).parentIid = 115;
POISON_GRAPHQL_READ_IIDS.add(115);

seed(117, 'Issue', 'item_close parent-sweep: parent, close PUT fails after child close already succeeded (#468 rework r1)', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(118, 'Task', 'item_close parent-sweep: subject, sole open child, parent PUT fails (#468 rework r1)', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(118).parentIid = 117;

seed(66, 'Issue', 'item_reopen: Issue happy path', ['kind::chore', 'issue::resolved', 'repo::agent-core']);
items.get(66).state = 'closed';
seed(67, 'Issue', 'item_reopen: Issue still open', ['kind::chore', 'issue::backlog', 'repo::agent-core']);

// ---- merge_requests fixture (mr_label_verify, #270) ---------------------
const mergeRequests = new Map();
mergeRequests.set(70, { iid: 70, labels: ['kind::chore'] });

// Real GitLab's GraphQL WorkItemState enum is "OPEN"/"CLOSED" — a different
// vocabulary from this fixture's own internal `item.state` ("opened"/
// "closed", the REST vocabulary its REST handlers below respond with
// verbatim). A GraphQL response fixture that echoed `item.state` unchanged
// would itself agree with the very item-close.cjs/item-reopen.cjs bug this
// file exists to catch (#286) — translate explicitly so the stub is honest
// about what a GraphQL `workItems(iids:...)` query actually returns.
function graphqlStateOf(item) {
  return item.state === 'closed' ? 'CLOSED' : 'OPEN';
}

// Real GitLab's hierarchy widget: `parent` is the item's own parent node (or
// null), `children.nodes` are every item CURRENTLY naming this one as its
// own `parentIid` — computed fresh per call rather than kept as a separate
// index, since the fixture set is small and this stub's whole point is to
// mirror what a live workItems(iids:...) query returns, not to optimize a
// lookup no real code path here is performance-sensitive about.
function childrenOf(iid) {
  const kids = [];
  for (const it of items.values()) {
    if (it.parentIid === iid) kids.push(it);
  }
  return kids;
}

function shapeNode(item) {
  const parentItem = item.parentIid ? items.get(item.parentIid) : null;
  const kids = childrenOf(item.iid);
  return {
    id: item.gid,
    iid: String(item.iid),
    title: item.title,
    state: graphqlStateOf(item),
    workItemType: { name: item.type },
    widgets: [
      { description: item.description },
      { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
      {
        // parent/children keys are ALWAYS both present (even when null/[])
        // so work-items.cjs's own `parseWidgets` — which detects this
        // widget by `hasOwnProperty('parent') || hasOwnProperty('children')`
        // — finds it on every node, exactly like a real hierarchy widget
        // does whether or not the item actually has a parent or children.
        parent: parentItem
          ? { id: parentItem.gid, iid: String(parentItem.iid), title: parentItem.title, workItemType: { name: parentItem.type } }
          : null,
        children: {
          nodes: kids.map((k) => ({
            id: k.gid,
            iid: String(k.iid),
            title: k.title,
            state: graphqlStateOf(k),
            workItemType: { name: k.type },
          })),
        },
      },
    ],
  };
}

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};

  if (q.indexOf('workItemTypes') !== -1) {
    return {
      data: { project: { workItemTypes: { nodes: [{ id: TYPE_GIDS.Issue, name: 'Issue' }, { id: TYPE_GIDS.Task, name: 'Task' }] } } },
    };
  }

  if (q.indexOf('workItems(iids') !== -1) {
    const iids = (variables.iids || []).map(Number);
    if (iids.some((iid) => POISON_GRAPHQL_READ_IIDS.has(iid))) {
      return { errors: [{ message: 'stub-simulated GraphQL failure (#468 rework r1, item_close parent-sweep read failure)' }] };
    }
    const nodes = iids.map((iid) => items.get(iid)).filter(Boolean).map(shapeNode);
    return { data: { project: { workItems: { nodes } } } };
  }

  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

// ---- Notes store (#423): item_unblock's opaque-half explicit-intent path
// records `resolvedBy` as a durable note via tools/lib/notes.cjs's
// createNote, which POSTs then re-fetches (GET) to verify byte-safety
// (gitlab.cjs's own performVerification) — both endpoints are stubbed here,
// keyed by issue iid, same shape as tests/mcp-gitlab-client.test.sh's own
// notes stub.
const notesByIssue = new Map();
let nextNoteId = 1;

/**
 * #486: a SCHEMA-VALID, COMPLETE, already-finalized report, synthesized on
 * demand for ANY Task iid this file's own item_close cases close — this
 * file's own subject is status-transition/handoff::done-sweep/Parent-Issue
 * Closure Sweep mechanics, never report content, so every fixture gets an
 * identical, generic, gate-passing report rather than requiring each of the
 * (many) existing `seed()` call sites to be individually re-authored with
 * one of its own. `tests/mcp-gitlab-item-close-report-gate.test.sh` is the
 * dedicated oracle for the report gate ITSELF (refused/incomplete/invalid
 * cases); this helper exists only so THAT gate never fires here at all.
 */
function autoCompleteReportNoteFor(iid) {
  return {
    id: 900000 + iid,
    body: renderReportComment({
      schema: 'kekrop-task-report/1',
      task: iid,
      issue: null,
      branch: 'task/' + iid + '-fixture',
      mr: 900000 + iid,
      route: ['impl'],
      timing: { created: '2026-01-01T00:00:00.000Z' },
      dispatches: [],
      review: null,
      qa: null,
      pipelines: [],
      code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
      draft: false,
      adoptionEntryText: 'no adoption entry: fixture',
      followUpsText: 'no follow-ups',
    }),
  };
}

// #568: a set of iids whose own POST add_spent_time is made to fail —
// fixture #132's own "the write itself fails" case, mirroring
// poisonNextPutForIid's shape but scoped to a different endpoint/method
// (never one-shot: the fixture makes exactly one add_spent_time call, so
// there is no second call to leak into).
const failAddSpentTimeForIid = new Set();

// #423 rework r1: a one-shot switch letting the item_unblock FAILURE WINDOW
// case (below) force the blocked-label PUT to fail AFTER the resolvedBy
// note has already posted — the identical pattern
// tests/mcp-gitlab-report.test.sh's own `failNextLabelPatch` uses for
// park_answer's Case 18. Reset to false the moment it fires, so it never
// leaks into a later case.
let failNextIssuePatch = false;

// #468 rework r1: a one-shot switch, scoped to ONE specific iid (unlike
// failNextIssuePatch above, which fails whichever PUT happens to come
// next regardless of target) — item_close's own Parent-Issue Closure
// Sweep sends TWO sequential PUTs on one call (the child Task's own close,
// then the parent Issue's), and the regression this pins needs the CHILD's
// PUT to succeed while only the PARENT's own close PUT fails, to prove the
// Task's own successful close is still reported once the parent-side write
// fails afterward. Reset to null the moment it fires.
let poisonNextPutForIid = null;

// agent-core Task #603 (rework r2): forces the REPORT NOTE's own PUT (the
// updateNote call persistReport makes) to fail for exactly the Nth PUT seen
// for one iid — COUNT-based, not "the very next one", because
// handoff-signal.cjs's own two-phase lock now makes up to TWO separate note
// PUTs per fresh window (the pre-POST "timeLoggedPending" lock, PUT #1; the
// post-POST promotion to the final "timeLogged" marker, PUT #2) — the
// crash-window fixtures need PUT #1 (the lock) to succeed and ONLY PUT #2
// (the promotion) to fail, to actually exercise "add_spent_time landed, the
// marker write did not" rather than "nothing was ever attempted". Consumed
// (deleted) the instant it fires, so it never leaks into a later PUT for the
// same iid.
const poisonNotePutAtCountForIid = new Map();
const notePutCountForIid = new Map();

// ---- Request log: every request the stub receives, in order ------------
const requestLog = [];
function requestsMatching(method, pathnameSuffixRe) {
  return requestLog.filter((r) => r.method === method && pathnameSuffixRe.test(r.pathname));
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    requestLog.push({ method: req.method, pathname, body: parsedBody });

    function send(status, obj, extraHeaders) {
      // #486: extraHeaders added so the new notes-collection GET handler can
      // supply the "X-Next-Page" header gitlab.cjs's restPaginated requires
      // on every page (its own loud "no usable X-Next-Page" refusal
      // otherwise fires) — every EXISTING call site here still passes only
      // (status, obj), so this stays a strict, backward-compatible addition.
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    if (req.method === 'POST' && pathname === '/api/graphql') {
      send(200, handleGraphQL(parsedBody));
      return;
    }

    const projectBase = '/api/v4/projects/' + PROJECT_ID;

    if (req.method === 'GET' && pathname === projectBase) {
      send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const iid = Number(issueMatch[1]);
      const item = items.get(iid);
      if (req.method === 'GET') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
        } else {
          send(200, { iid: item.iid, title: item.title, state: item.state });
        }
        return;
      }
      if (req.method === 'PUT') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
          return;
        }
        if (failNextIssuePatch) {
          failNextIssuePatch = false;
          send(500, { message: 'stub-simulated transient failure (#423 rework r1, item_unblock failure window)' });
          return;
        }
        if (poisonNextPutForIid !== null && iid === poisonNextPutForIid) {
          poisonNextPutForIid = null;
          send(500, { message: 'stub-simulated transient failure (#468 rework r1, item_close parent-sweep PUT failure after child close succeeded)' });
          return;
        }
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        }
        if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') {
          parsedBody.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        }
        if (parsedBody.state_event === 'close') item.state = 'closed';
        if (parsedBody.state_event === 'reopen') item.state = 'opened';
        send(200, { iid: item.iid, title: item.title, state: item.state, labels: Array.from(item.labels) });
        return;
      }
    }

    const notesCollectionMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'),
    );
    if (notesCollectionMatch && req.method === 'GET') {
      // #486: item-close.cjs's own report gate (listNotes/findReportNote) —
      // see autoCompleteReportNoteFor's own header just above for why every
      // Task iid gets a synthetic, gate-passing report by default here.
      const iid = Number(notesCollectionMatch[1]);
      const notes = notesByIssue.get(iid) || [autoCompleteReportNoteFor(iid)];
      send(200, notes, { 'X-Next-Page': '' });
      return;
    }
    if (notesCollectionMatch && req.method === 'POST') {
      const iid = Number(notesCollectionMatch[1]);
      const note = { id: nextNoteId, body: parsedBody.body };
      nextNoteId += 1;
      if (!notesByIssue.has(iid)) notesByIssue.set(iid, []);
      notesByIssue.get(iid).push(note);
      send(201, note);
      return;
    }

    const noteItemMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes\\/(\\d+)$'),
    );
    if (noteItemMatch && req.method === 'GET') {
      const iid = Number(noteItemMatch[1]);
      const noteId = Number(noteItemMatch[2]);
      const note = (notesByIssue.get(iid) || []).find((n) => n.id === noteId);
      if (!note) {
        send(404, { message: '404 Note Not Found' });
        return;
      }
      send(200, note);
      return;
    }
    if (noteItemMatch && req.method === 'PUT') {
      // #558: tools/lib/round-boundary.cjs's openRound persists the report
      // it opens via notes.cjs's updateNote (PUT + byte-verify GET refetch)
      // — same shape tests/mcp-gitlab-report.test.sh's own stub already
      // handles for report_patch_dispatch/report_finalize.
      const iid = Number(noteItemMatch[1]);
      const noteId = Number(noteItemMatch[2]);
      const note = (notesByIssue.get(iid) || []).find((n) => n.id === noteId);
      if (!note) {
        send(404, { message: '404 Note Not Found' });
        return;
      }
      const seenCount = (notePutCountForIid.get(iid) || 0) + 1;
      notePutCountForIid.set(iid, seenCount);
      const poisonAtCount = poisonNotePutAtCountForIid.get(iid);
      if (poisonAtCount !== undefined && seenCount === poisonAtCount) {
        poisonNotePutAtCountForIid.delete(iid);
        send(500, { message: 'stub-simulated transient failure (agent-core Task #603, timeLogged marker persist crash window)' });
        return;
      }
      note.body = parsedBody.body;
      send(200, note);
      return;
    }

    // #568: handoff-signal.cjs's own recordSpentTime() POST.
    const spentTimeMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/add_spent_time$'),
    );
    if (spentTimeMatch && req.method === 'POST') {
      const iid = Number(spentTimeMatch[1]);
      if (failAddSpentTimeForIid.has(iid)) {
        send(500, { message: 'stub-simulated transient failure (#568, add_spent_time)' });
        return;
      }
      send(201, { time_estimate: 0, total_time_spent: 99999, human_time_estimate: null, human_total_time_spent: '~' });
      return;
    }

    const mrMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/merge_requests\\/(\\d+)$'));
    if (mrMatch) {
      const mrIid = Number(mrMatch[1]);
      const mr = mergeRequests.get(mrIid);
      if (req.method === 'PUT') {
        if (!mr) {
          send(404, { message: '404 Merge Request Not Found' });
          return;
        }
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          const toAdd = parsedBody.add_labels.split(',');
          toAdd.forEach((l) => {
            if (mr.labels.indexOf(l) === -1) mr.labels.push(l);
          });
        }
        send(200, { iid: mr.iid, labels: mr.labels });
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

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // agent-core Task #602: status_transition's own round-open AND
  // handoff_signal now ALSO sweep dispatches[]'s all-null entries via
  // tools/lib/token-split-resolve.cjs — see tests/mcp-gitlab-report.test.sh's
  // own identical override for why this must never scan this machine's real
  // "~/.claude/projects" history.
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');
  // Points at a scratch file that never exists: every scenario below except
  // section 11 (the language-block gate itself, #323) must resolve
  // communication_language to English regardless of what THIS MACHINE's own
  // real .claude/agent_config.md happens to say (field-notes.md's own
  // "self-contained, no dependency on the machine's real file" bar) —
  // tools/lib/language-config.cjs reads this env var VERBATIM, never
  // falling back to a real cwd-relative file once it is set.
  const NO_AGENT_CONFIG = path.join(workDir, 'agent-config-absent.md');
  process.env.MCP_GITLAB_AGENT_CONFIG = NO_AGENT_CONFIG;

  // #566: status_transition/handoff_accept now derive the assignee via
  // tools/lib/assignee.cjs, which reads context.cjs's own cached project
  // config — a real server.cjs loads it exactly once at startup (main()),
  // before answering any "tools/call"; this test mirrors that ONE priming
  // call. Since agent-core Task #578, an absent MCP_GITLAB_PROJECT_CONFIG is
  // FATAL at that priming call, so this file — every scenario in which is
  // about the status/handoff graph and its label coupling, not about
  // assignee derivation (that has its own dedicated oracle,
  // tests/mcp-gitlab-assignee.test.sh) — now points it at a minimal config
  // with an EMPTY "roles" map: this still exercises the narrower,
  // still-untouched "role missing from roles" degrade (no assignee is ever
  // set, and no scenario below asserts on "assignee_ids" at all), while
  // letting the mandatory-config load itself succeed.
  const statusConfigPath = path.join(workDir, 'status-project-config.json');
  fs.writeFileSync(
    statusConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = statusConfigPath;
  const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
  ctxLib.loadAndCacheProjectConfig();

  // #558: seeds an OPEN (draft:true) kekrop-task-report/1 note on `iid`,
  // via the SAME notesByIssue store `autoCompleteReportNoteFor` falls back
  // to when nothing was explicitly seeded — every scenario below that
  // enters a dispatchable status:: (policy.cjs's DISPATCHABLE_TASK_STATUSES)
  // now requires the Task to already carry one (tools/lib/round-boundary.cjs's
  // openRound), so a fixture reaching that gate needs its own OPEN report,
  // never the module-level autoComplete fallback (which is FINALIZED,
  // draft:false, and would itself refuse "report-open-report-already-finalized").
  // `dispatches` defaults to [] (every pre-#568 call site) — #568's own
  // handoff_signal-writes-a-timelog fixtures pass a populated array instead,
  // so this one helper covers both shapes rather than growing a sibling.
  function seedOpenReport(iid, dispatches) {
    const note = {
      id: nextNoteId,
      body: renderReportComment({
        schema: 'kekrop-task-report/1',
        task: iid,
        issue: null,
        branch: 'task/' + iid + '-fixture',
        mr: null,
        dispatches: dispatches || [],
        draft: true,
        adoptionEntryText: null,
        followUpsText: null,
      }),
    };
    nextNoteId += 1;
    notesByIssue.set(iid, [note]);
  }
  seedOpenReport(105);
  seedOpenReport(106);
  seedOpenReport(32);
  // #567: both fixtures below enter a dispatchable status:: through the
  // move being tested, so they need their own OPEN report too.
  seedOpenReport(122);
  seedOpenReport(123);

  // #568: handoff_signal's own agent-attributed-timelog fixtures — see the
  // seed(130/131/132, ...) comment block above for what each one proves.
  const recentStarted = new Date(Date.now() - 5000).toISOString();
  seedOpenReport(130, [
    { seq: 1, role: ROLE, kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, started: recentStarted, ended: null },
  ]);
  seedOpenReport(131, [
    // Open, but for a DIFFERENT role than the stub's own ROLE — no window
    // for 'architect' to find.
    { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, started: recentStarted, ended: null },
  ]);
  seedOpenReport(132, [
    { seq: 1, role: ROLE, kind: 'rework', model: { family: 'sonnet', id: 'sonnet-5' }, started: recentStarted, ended: null },
  ]);
  failAddSpentTimeForIid.add(132);

  // agent-core Task #603: the per-entry "timeLogged" marker fixtures — see
  // the seed(133/134/135/136, ...) comment block above for what each one
  // proves. An older closed window (started 20s ago, ended 15s ago — a real
  // 5-second measured span, never "now minus started") stands in for a
  // round a past signal never reached.
  const olderStarted = new Date(Date.now() - 20000).toISOString();
  const olderEnded = new Date(Date.now() - 15000).toISOString();
  seedOpenReport(133, [
    // Closed, unmarked — this role's own earlier round nobody ever timed.
    { seq: 1, role: ROLE, kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, started: olderStarted, ended: olderEnded },
    // The current, still-open round.
    { seq: 2, role: ROLE, kind: 'rework', model: { family: 'sonnet', id: 'sonnet-5' }, started: recentStarted, ended: null },
  ]);
  seedOpenReport(134, [
    // Closed AND already carries a timeLogged marker — never a candidate.
    {
      seq: 1,
      role: ROLE,
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: olderStarted,
      ended: olderEnded,
      timeLogged: { seconds: 5, at: olderEnded },
    },
  ]);
  seedOpenReport(135, [
    // Closed, unmarked, but a DIFFERENT role — never a candidate for ROLE.
    { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, started: olderStarted, ended: olderEnded },
  ]);
  seedOpenReport(136, [
    { seq: 1, role: ROLE, kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, started: recentStarted, ended: null },
  ]);
  // #137 (rework r1): TWO closed, unmarked candidates for the same role —
  // seq 1's own marker persist is forced to fail; seq 2 (a genuinely
  // DIFFERENT, more recent window, its own real 4-second span) must never
  // be posted in that same signal.
  const secondOlderStarted = new Date(Date.now() - 10000).toISOString();
  const secondOlderEnded = new Date(Date.now() - 6000).toISOString();
  seedOpenReport(137, [
    { seq: 1, role: ROLE, kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, started: olderStarted, ended: olderEnded },
    { seq: 2, role: ROLE, kind: 'rework', model: { family: 'sonnet', id: 'sonnet-5' }, started: secondOlderStarted, ended: secondOlderEnded },
  ]);

  // =====================================================================
  // 1. status_transition: legal + illegal, per item type.
  // =====================================================================
  const taskLegal = await statusTransition.handler({ iid: 30, to: 'status::planning' });
  assertTrue('task-legal-transition-ok', taskLegal.isError === false, JSON.stringify(taskLegal));
  assertTrue('task-now-carries-planning', items.get(30).labels.has('status::planning'), Array.from(items.get(30).labels).join(','));
  assertTrue('task-no-longer-carries-backlog', !items.get(30).labels.has('status::backlog'), Array.from(items.get(30).labels).join(','));

  const taskIllegal = await statusTransition.handler({ iid: 30, to: 'status::verify' });
  assertTrue('task-illegal-transition-refused', taskIllegal.isError === true, JSON.stringify(taskIllegal));
  assertTrue('task-illegal-transition-nothing-changed', items.get(30).labels.has('status::planning'), 'status must be untouched by the refused call');

  const issueLegal = await statusTransition.handler({ iid: 50, to: 'issue::planned' });
  assertTrue('issue-legal-transition-ok', issueLegal.isError === false, JSON.stringify(issueLegal));
  assertTrue('issue-now-carries-planned', items.get(50).labels.has('issue::planned'), Array.from(items.get(50).labels).join(','));

  const issueIllegal = await statusTransition.handler({ iid: 51, to: 'issue::planned' });
  assertTrue('issue-illegal-transition-refused-terminal', issueIllegal.isError === true, JSON.stringify(issueIllegal));
  assertTrue(
    'issue-illegal-transition-nothing-changed',
    items.get(51).labels.has('issue::resolved'),
    'terminal issue::resolved must be untouched by the refused call',
  );

  // =====================================================================
  // 2. status_transition: single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const couplingRes = await statusTransition.handler({ iid: 50, to: 'issue::resolved' });
  assertTrue('coupling-status-transition-ok', couplingRes.isError === false, JSON.stringify(couplingRes));
  const couplingPuts = requestsMatching('PUT', /\/issues\/50$/);
  assertEq('coupling-status-transition-exactly-one-put', couplingPuts.length, 1);
  if (couplingPuts.length === 1) {
    const b = couplingPuts[0].body;
    assertEq('coupling-status-transition-add-labels', b.add_labels, 'issue::resolved');
    assertEq('coupling-status-transition-remove-labels', b.remove_labels, 'issue::planned');
  }

  // =====================================================================
  // 2a. status_transition: resuming out of status::awaiting-answer removes
  // handoff::answered in the SAME PUT, coupled (#341) — mirrors
  // handoff_accept's own handoff::done coupling below, for the opposite
  // direction of the park mechanic.
  // =====================================================================
  requestLog.length = 0;
  const resumeWithAnswered = await statusTransition.handler({
    iid: 105,
    to: 'status::impl',
    parkedFrom: 'status::impl',
    // #558: status::impl is dispatchable — a round declaration is now
    // required; this scenario is about the park/handoff::answered coupling,
    // not round-boundary itself, so "notDispatching" keeps it focused.
    notDispatching: 'resumed manually, fixture only',
  });
  assertTrue('resume-with-answered-ok', resumeWithAnswered.isError === false, JSON.stringify(resumeWithAnswered));
  const resumeWithAnsweredPuts = requestsMatching('PUT', /\/issues\/105$/);
  assertEq('resume-with-answered-exactly-one-put', resumeWithAnsweredPuts.length, 1);
  if (resumeWithAnsweredPuts.length === 1) {
    const b = resumeWithAnsweredPuts[0].body;
    assertEq('resume-with-answered-add-labels', b.add_labels, 'status::impl');
    const removed = String(b.remove_labels || '').split(',').sort();
    // #567: every Task move through status_transition also clears
    // handoff::question, unconditionally — this fixture never carried it, so
    // its presence in remove_labels here is the no-op-on-absence case.
    assertEq(
      'resume-with-answered-remove-labels',
      removed.join(','),
      ['handoff::answered', 'handoff::question', 'status::awaiting-answer'].sort().join(','),
    );
  }
  assertTrue('resume-with-answered-handoff-gone', !items.get(105).labels.has('handoff::answered'), Array.from(items.get(105).labels).join(','));
  assertTrue('resume-with-answered-park-gone', !items.get(105).labels.has('status::awaiting-answer'), Array.from(items.get(105).labels).join(','));
  assertTrue('resume-with-answered-now-impl', items.get(105).labels.has('status::impl'), Array.from(items.get(105).labels).join(','));

  // Same resume, but handoff::answered was never set (the quick-action-
  // forgotten case, or the Architect resuming a still-waiting Task by hand):
  // still exactly one PUT, still names handoff::answered in remove_labels
  // (a harmless no-op — GitLab ignores removing an absent label), never a
  // refusal.
  requestLog.length = 0;
  const resumeWithoutAnswered = await statusTransition.handler({
    iid: 106,
    to: 'status::impl',
    parkedFrom: 'status::impl',
    notDispatching: 'resumed manually, fixture only',
  });
  assertTrue('resume-without-answered-ok', resumeWithoutAnswered.isError === false, JSON.stringify(resumeWithoutAnswered));
  const resumeWithoutAnsweredPuts = requestsMatching('PUT', /\/issues\/106$/);
  assertEq('resume-without-answered-exactly-one-put', resumeWithoutAnsweredPuts.length, 1);
  if (resumeWithoutAnsweredPuts.length === 1) {
    const removed = String(resumeWithoutAnsweredPuts[0].body.remove_labels || '').split(',').sort();
    assertEq(
      'resume-without-answered-remove-labels',
      removed.join(','),
      ['handoff::answered', 'handoff::question', 'status::awaiting-answer'].sort().join(','),
    );
  }
  assertTrue('resume-without-answered-now-impl', items.get(106).labels.has('status::impl'), Array.from(items.get(106).labels).join(','));

  // =====================================================================
  // 3. handoff_accept: single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const acceptRes = await handoffAccept.handler({
    iid: 32,
    to: 'status::review',
    // #558: status::review is dispatchable — a round declaration is now
    // required; this scenario is about the handoff::done coupling, not
    // round-boundary itself, so "notDispatching" keeps it focused.
    notDispatching: 'reviewed manually, fixture only',
  });
  assertTrue('handoff-accept-happy-ok', acceptRes.isError === false, JSON.stringify(acceptRes));
  const acceptPuts = requestsMatching('PUT', /\/issues\/32$/);
  assertEq('handoff-accept-exactly-one-put', acceptPuts.length, 1);
  if (acceptPuts.length === 1) {
    const b = acceptPuts[0].body;
    assertEq('handoff-accept-add-labels', b.add_labels, 'status::review');
    const removed = String(b.remove_labels || '').split(',').sort();
    // #567: handoff_accept also clears handoff::question, unconditionally —
    // this fixture never carried it, the no-op-on-absence case.
    assertEq(
      'handoff-accept-remove-labels',
      removed.join(','),
      ['handoff::done', 'handoff::question', 'status::impl'].sort().join(','),
    );
  }
  assertTrue('handoff-accept-task-now-review', items.get(32).labels.has('status::review'), Array.from(items.get(32).labels).join(','));
  assertTrue('handoff-accept-task-handoff-gone', !items.get(32).labels.has('handoff::done'), Array.from(items.get(32).labels).join(','));

  // handoff_accept: illegal transition — refuses, nothing mutated (neither label touched).
  requestLog.length = 0;
  const acceptIllegal = await handoffAccept.handler({ iid: 33, to: 'status::planning' });
  assertTrue('handoff-accept-illegal-refused', acceptIllegal.isError === true, JSON.stringify(acceptIllegal));
  assertEq('handoff-accept-illegal-no-put-sent', requestsMatching('PUT', /\/issues\/33$/).length, 0);
  assertTrue('handoff-accept-illegal-handoff-still-there', items.get(33).labels.has('handoff::done'), 'handoff::done must stay untouched on refusal');
  assertTrue('handoff-accept-illegal-status-still-impl', items.get(33).labels.has('status::impl'), 'status must stay untouched on refusal');

  // handoff_accept: nothing to accept (no handoff::done at all) — refuses, nothing mutated.
  requestLog.length = 0;
  const acceptNothing = await handoffAccept.handler({ iid: 34, to: 'status::review' });
  assertTrue('handoff-accept-nothing-to-accept-refused', acceptNothing.isError === true, JSON.stringify(acceptNothing));
  assertEq('handoff-accept-nothing-to-accept-no-put-sent', requestsMatching('PUT', /\/issues\/34$/).length, 0);

  // =====================================================================
  // 3a. #567: handoff_signal's widened "kind" argument — "question" adds
  // handoff::question, one PUT, add_labels only; an unrecognized "kind" is
  // refused before any GitLab call.
  // =====================================================================
  requestLog.length = 0;
  const signalQuestion = await handoffSignal.handler({ taskIid: 120, kind: 'question' });
  assertTrue('handoff-signal-question-ok', signalQuestion.isError === false, JSON.stringify(signalQuestion));
  const signalQuestionPuts = requestsMatching('PUT', /\/issues\/120$/);
  assertEq('handoff-signal-question-exactly-one-put', signalQuestionPuts.length, 1);
  if (signalQuestionPuts.length === 1) {
    assertEq('handoff-signal-question-add-labels-only', signalQuestionPuts[0].body.add_labels, 'handoff::question');
    assertTrue('handoff-signal-question-no-remove', signalQuestionPuts[0].body.remove_labels === undefined, JSON.stringify(signalQuestionPuts[0].body));
  }
  assertTrue('handoff-signal-question-now-signalled', items.get(120).labels.has('handoff::question'), Array.from(items.get(120).labels).join(','));
  assertTrue('handoff-signal-question-done-absent', !items.get(120).labels.has('handoff::done'), Array.from(items.get(120).labels).join(','));

  // Re-signalling the SAME kind is idempotent — no redundant PUT.
  requestLog.length = 0;
  const signalQuestionAgain = await handoffSignal.handler({ taskIid: 120, kind: 'question' });
  assertTrue('handoff-signal-question-idempotent-ok', signalQuestionAgain.isError === false, JSON.stringify(signalQuestionAgain));
  assertEq('handoff-signal-question-idempotent-no-put', requestsMatching('PUT', /\/issues\/120$/).length, 0);

  requestLog.length = 0;
  const signalBadKind = await handoffSignal.handler({ taskIid: 120, kind: 'bogus' });
  assertTrue('handoff-signal-bad-kind-refused', signalBadKind.isError === true, JSON.stringify(signalBadKind));
  assertEq('handoff-signal-bad-kind-no-put-sent', requestsMatching('PUT', /\/issues\/120$/).length, 0);

  // =====================================================================
  // 3a2. agent-core Task #568: handoff_signal ALSO writes an
  // agent-attributed timelog, on the "just added the label" branch only —
  // numbered as a direct sibling of 3a (same tool, same call path), placed
  // here rather than after 3d so it stays next to 3a's own fixtures/asserts
  // instead of interleaving with the unrelated 3b/3c/3d status_transition/
  // handoff_accept/label_remove scenarios that follow.
  // =====================================================================

  // #130: open dispatches[] window for this role — exactly one
  // add_spent_time POST, duration carries an explicit "s" suffix, and the
  // handoff itself still reports success even though it now did more work.
  requestLog.length = 0;
  const signalWritesTimelog = await handoffSignal.handler({ taskIid: 130 });
  assertTrue('handoff-signal-timelog-ok', signalWritesTimelog.isError === false, JSON.stringify(signalWritesTimelog));
  const timelogResult = jsonOf(signalWritesTimelog);
  assertTrue('handoff-signal-timelog-attempted', timelogResult.spentTime && timelogResult.spentTime.attempted === true, JSON.stringify(timelogResult));
  assertTrue('handoff-signal-timelog-not-failed', timelogResult.spentTime && timelogResult.spentTime.failed !== true, JSON.stringify(timelogResult));
  const spentTimePosts130 = requestsMatching('POST', /\/issues\/130\/add_spent_time$/);
  assertEq('handoff-signal-timelog-exactly-one-post', spentTimePosts130.length, 1);
  if (spentTimePosts130.length === 1) {
    assertTrue(
      'handoff-signal-timelog-duration-has-s-suffix',
      /^\d+s$/.test(String(spentTimePosts130[0].body.duration)),
      JSON.stringify(spentTimePosts130[0].body),
    );
    assertTrue('handoff-signal-timelog-summary-names-role', String(spentTimePosts130[0].body.summary).indexOf(ROLE) !== -1, spentTimePosts130[0].body.summary);
  }
  assertTrue('handoff-signal-timelog-now-signalled', items.get(130).labels.has('handoff::done'), Array.from(items.get(130).labels).join(','));

  // Re-signalling is idempotent — no second label PUT, and (per this file's
  // own header/handoff-signal.cjs's own header) no second timelog POST
  // either: the write hangs strictly off the "just added" branch.
  requestLog.length = 0;
  const signalWritesTimelogAgain = await handoffSignal.handler({ taskIid: 130 });
  assertTrue('handoff-signal-timelog-idempotent-ok', signalWritesTimelogAgain.isError === false, JSON.stringify(signalWritesTimelogAgain));
  assertEq('handoff-signal-timelog-idempotent-no-put', requestsMatching('PUT', /\/issues\/130$/).length, 0);
  assertEq('handoff-signal-timelog-idempotent-no-post', requestsMatching('POST', /\/issues\/130\/add_spent_time$/).length, 0);

  // #131: no open window for THIS role (the report's only entry is for
  // 'coder') — the handoff itself still succeeds, no POST is ever sent.
  requestLog.length = 0;
  const signalNoWindow = await handoffSignal.handler({ taskIid: 131 });
  assertTrue('handoff-signal-no-window-ok', signalNoWindow.isError === false, JSON.stringify(signalNoWindow));
  const noWindowResult = jsonOf(signalNoWindow);
  assertTrue('handoff-signal-no-window-not-attempted', noWindowResult.spentTime && noWindowResult.spentTime.attempted === false, JSON.stringify(noWindowResult));
  assertTrue('handoff-signal-no-window-reason-names-role', String(noWindowResult.spentTime.reason).indexOf(ROLE) !== -1, noWindowResult.spentTime.reason);
  assertEq('handoff-signal-no-window-no-post', requestsMatching('POST', /\/issues\/131\/add_spent_time$/).length, 0);
  assertTrue('handoff-signal-no-window-still-signalled', items.get(131).labels.has('handoff::done'), Array.from(items.get(131).labels).join(','));

  // #132: the add_spent_time write itself fails (stub-forced) — the label
  // still landed, the failure is visible in spentTime, nothing rolled back.
  requestLog.length = 0;
  const signalSpendFails = await handoffSignal.handler({ taskIid: 132 });
  assertTrue('handoff-signal-spend-fails-still-ok', signalSpendFails.isError === false, JSON.stringify(signalSpendFails));
  const spendFailsResult = jsonOf(signalSpendFails);
  assertTrue('handoff-signal-spend-fails-attempted', spendFailsResult.spentTime && spendFailsResult.spentTime.attempted === true, JSON.stringify(spendFailsResult));
  assertTrue('handoff-signal-spend-fails-failed-true', spendFailsResult.spentTime && spendFailsResult.spentTime.failed === true, JSON.stringify(spendFailsResult));
  assertTrue('handoff-signal-spend-fails-error-present', typeof spendFailsResult.spentTime.error === 'string' && spendFailsResult.spentTime.error.length > 0, JSON.stringify(spendFailsResult));
  assertTrue('handoff-signal-spend-fails-label-still-landed', items.get(132).labels.has('handoff::done'), Array.from(items.get(132).labels).join(','));

  // =====================================================================
  // 3a3. agent-core Task #603: the per-entry "timeLogged" marker — a signal
  // backfills every unmarked window of its OWN role (not only the current
  // open one), a fully-marked Task makes no spend call at all, a closed
  // unmarked window of a DIFFERENT role is never a candidate, and the
  // marker-persist crash window has a stated, tested resolution.
  // =====================================================================

  // #133: an earlier CLOSED, unmarked window of THIS role PLUS the current
  // open window — both are candidates, oldest first; two add_spent_time
  // POSTs, both windows come back marked, the closed one flagged backfilled
  // with its own REAL started..ended span (5s), never "now minus started".
  requestLog.length = 0;
  const signalBackfills = await handoffSignal.handler({ taskIid: 133 });
  assertTrue('handoff-signal-backfill-ok', signalBackfills.isError === false, JSON.stringify(signalBackfills));
  const backfillResult = jsonOf(signalBackfills);
  assertTrue('handoff-signal-backfill-attempted', backfillResult.spentTime && backfillResult.spentTime.attempted === true, JSON.stringify(backfillResult));
  assertTrue('handoff-signal-backfill-not-failed', backfillResult.spentTime && backfillResult.spentTime.failed !== true, JSON.stringify(backfillResult));
  assertEq('handoff-signal-backfill-two-windows', (backfillResult.spentTime.windows || []).length, 2);
  const spentTimePosts133 = requestsMatching('POST', /\/issues\/133\/add_spent_time$/);
  assertEq('handoff-signal-backfill-two-posts', spentTimePosts133.length, 2);
  if (backfillResult.spentTime.windows && backfillResult.spentTime.windows.length === 2) {
    const [w1, w2] = backfillResult.spentTime.windows;
    assertEq('handoff-signal-backfill-seq-order', w1.seq, 1);
    assertEq('handoff-signal-backfill-seq-order-2', w2.seq, 2);
    assertTrue('handoff-signal-backfill-seq1-flagged', w1.backfilled === true, JSON.stringify(w1));
    assertTrue('handoff-signal-backfill-seq2-not-flagged', w2.backfilled !== true, JSON.stringify(w2));
    assertTrue('handoff-signal-backfill-seq1-marked', w1.marked === true, JSON.stringify(w1));
    assertTrue('handoff-signal-backfill-seq2-marked', w2.marked === true, JSON.stringify(w2));
    assertEq('handoff-signal-backfill-seq1-real-duration', w1.seconds, 5);
  }
  assertTrue('handoff-signal-backfill-signalled', items.get(133).labels.has('handoff::done'), Array.from(items.get(133).labels).join(','));

  // #134: every dispatches[] window of THIS role already carries a
  // "timeLogged" marker (and there is no open one at all) — the handoff
  // still succeeds, but makes NO spend call whatsoever.
  requestLog.length = 0;
  const signalAllMarked = await handoffSignal.handler({ taskIid: 134 });
  assertTrue('handoff-signal-all-marked-ok', signalAllMarked.isError === false, JSON.stringify(signalAllMarked));
  const allMarkedResult = jsonOf(signalAllMarked);
  assertTrue('handoff-signal-all-marked-not-attempted', allMarkedResult.spentTime && allMarkedResult.spentTime.attempted === false, JSON.stringify(allMarkedResult));
  assertEq('handoff-signal-all-marked-no-post', requestsMatching('POST', /\/issues\/134\/add_spent_time$/).length, 0);
  assertTrue('handoff-signal-all-marked-signalled', items.get(134).labels.has('handoff::done'), Array.from(items.get(134).labels).join(','));

  // #135: the only dispatches[] entry is a CLOSED, unmarked window of a
  // DIFFERENT role — never a candidate for THIS role either; no POST is
  // ever sent (mirrors #131's own open-window case, for the closed/backfill
  // path specifically — "a role never writes another role's window").
  requestLog.length = 0;
  const signalOtherRoleClosed = await handoffSignal.handler({ taskIid: 135 });
  assertTrue('handoff-signal-other-role-closed-ok', signalOtherRoleClosed.isError === false, JSON.stringify(signalOtherRoleClosed));
  const otherRoleClosedResult = jsonOf(signalOtherRoleClosed);
  assertTrue('handoff-signal-other-role-closed-not-attempted', otherRoleClosedResult.spentTime && otherRoleClosedResult.spentTime.attempted === false, JSON.stringify(otherRoleClosedResult));
  assertEq('handoff-signal-other-role-closed-no-post', requestsMatching('POST', /\/issues\/135\/add_spent_time$/).length, 0);
  assertTrue('handoff-signal-other-role-closed-signalled', items.get(135).labels.has('handoff::done'), Array.from(items.get(135).labels).join(','));

  // #136: the crash window — add_spent_time succeeds (the pre-POST lock,
  // PUT #1, is unpoisoned and lands), but the note's SECOND PUT (promoting
  // that lock to the final "timeLogged" marker) is forced to fail exactly
  // once. The label still lands, the window's own evidence (totalTimeSpent)
  // is visible, and processing stops (there is only the one window here).
  requestLog.length = 0;
  poisonNotePutAtCountForIid.set(136, 2);
  const signalCrash = await handoffSignal.handler({ taskIid: 136 });
  assertTrue('handoff-signal-crash-ok', signalCrash.isError === false, JSON.stringify(signalCrash));
  const crashResult = jsonOf(signalCrash);
  assertTrue('handoff-signal-crash-attempted', crashResult.spentTime && crashResult.spentTime.attempted === true, JSON.stringify(crashResult));
  assertTrue('handoff-signal-crash-failed', crashResult.spentTime && crashResult.spentTime.failed === true, JSON.stringify(crashResult));
  assertEq('handoff-signal-crash-one-window', (crashResult.spentTime.windows || []).length, 1);
  if (crashResult.spentTime.windows && crashResult.spentTime.windows.length === 1) {
    const w = crashResult.spentTime.windows[0];
    assertTrue('handoff-signal-crash-marker-write-failed', w.markerWriteFailed === true, JSON.stringify(w));
    assertTrue('handoff-signal-crash-not-marked', w.marked !== true, JSON.stringify(w));
    assertTrue('handoff-signal-crash-total-time-spent-visible', w.totalTimeSpent !== undefined, JSON.stringify(w));
  }
  assertEq('handoff-signal-crash-exactly-one-post', requestsMatching('POST', /\/issues\/136\/add_spent_time$/).length, 1);
  assertTrue('handoff-signal-crash-label-still-landed', items.get(136).labels.has('handoff::done'), Array.from(items.get(136).labels).join(','));
  assertTrue('handoff-signal-crash-poison-consumed', !poisonNotePutAtCountForIid.has(136), 'poison must be consumed even on failure');

  // The NEXT round recovers the window the crash left LOCKED-but-not-marked
  // — the corrected resolution (agent-core Task #603 rework r2): the note
  // itself already durably carries the "timeLoggedPending" lock from the
  // crash round's own successful PUT #1 (nothing rebuilt/simulated here —
  // that lock is real, persisted state), so this signal must recognize it
  // and retry ONLY the marker promotion, making NO new add_spent_time call
  // at all. Simulate the Architect resetting the label for a new round.
  items.get(136).labels.delete('handoff::done');
  // Deliberately NOT clearing requestLog here — the assertion below needs
  // to see BOTH signals' own add_spent_time calls at once, to prove the
  // cumulative count across the crash + recovery pair never exceeds one.
  const signalCrashRecovered = await handoffSignal.handler({ taskIid: 136 });
  assertTrue('handoff-signal-crash-recovered-ok', signalCrashRecovered.isError === false, JSON.stringify(signalCrashRecovered));
  const crashRecoveredResult = jsonOf(signalCrashRecovered);
  assertTrue('handoff-signal-crash-recovered-attempted', crashRecoveredResult.spentTime && crashRecoveredResult.spentTime.attempted === true, JSON.stringify(crashRecoveredResult));
  assertTrue('handoff-signal-crash-recovered-not-failed', crashRecoveredResult.spentTime && crashRecoveredResult.spentTime.failed !== true, JSON.stringify(crashRecoveredResult));
  // THE CORRECTED CLAIM: no second POST for the already-landed window — the
  // Task's own GitLab total across BOTH the crash and recovery signals
  // combined carries exactly ONE add_spent_time POST for this window,
  // never two (the recovery signal itself added zero new ones).
  assertEq('handoff-signal-crash-total-posts-across-both-signals-stays-one', requestsMatching('POST', /\/issues\/136\/add_spent_time$/).length, 1);
  if (crashRecoveredResult.spentTime.windows && crashRecoveredResult.spentTime.windows.length === 1) {
    assertTrue('handoff-signal-crash-recovered-marked', crashRecoveredResult.spentTime.windows[0].marked === true, JSON.stringify(crashRecoveredResult.spentTime.windows[0]));
    assertTrue('handoff-signal-crash-recovered-from-lock', crashRecoveredResult.spentTime.windows[0].recoveredFromLock === true, JSON.stringify(crashRecoveredResult.spentTime.windows[0]));
  }

  // #137 (rework r2, review of MR !642): the SAME crash shape as #136, but
  // with a SECOND unmarked candidate (seq 2) present alongside the one
  // whose marker-PROMOTION persist fails (seq 1, PUT #2 for this iid —
  // PUT #1, the pre-POST lock, is unpoisoned and lands) — directly pinning
  // BOTH the "blast radius bounded to exactly one window" claim AND the
  // corrected "never a second real POST for the same window" claim, which
  // #136 alone (a single-candidate fixture) could never fully exercise.
  requestLog.length = 0;
  poisonNotePutAtCountForIid.set(137, 2);
  const signalCrashTwoWindows = await handoffSignal.handler({ taskIid: 137 });
  assertTrue('handoff-signal-crash2-ok', signalCrashTwoWindows.isError === false, JSON.stringify(signalCrashTwoWindows));
  const crashTwoWindowsResult = jsonOf(signalCrashTwoWindows);
  assertTrue('handoff-signal-crash2-attempted', crashTwoWindowsResult.spentTime && crashTwoWindowsResult.spentTime.attempted === true, JSON.stringify(crashTwoWindowsResult));
  assertTrue('handoff-signal-crash2-failed', crashTwoWindowsResult.spentTime && crashTwoWindowsResult.spentTime.failed === true, JSON.stringify(crashTwoWindowsResult));
  // ONLY seq 1 was ever attempted this call — seq 2 never even appears in
  // "windows": the loop stopped before reaching it.
  assertEq('handoff-signal-crash2-only-seq1-attempted', (crashTwoWindowsResult.spentTime.windows || []).length, 1);
  if (crashTwoWindowsResult.spentTime.windows && crashTwoWindowsResult.spentTime.windows.length === 1) {
    const w1 = crashTwoWindowsResult.spentTime.windows[0];
    assertEq('handoff-signal-crash2-seq1-is-the-one-attempted', w1.seq, 1);
    assertTrue('handoff-signal-crash2-seq1-marker-write-failed', w1.markerWriteFailed === true, JSON.stringify(w1));
    assertTrue('handoff-signal-crash2-seq1-not-yet-marked', w1.marked !== true, JSON.stringify(w1));
  }
  const crash2Posts = requestsMatching('POST', /\/issues\/137\/add_spent_time$/);
  assertEq('handoff-signal-crash2-exactly-one-post-total', crash2Posts.length, 1);
  const crash2PostsSeq2 = crash2Posts.filter((r) => String(r.body.summary || '').indexOf('seq=2]') !== -1);
  assertEq('handoff-signal-crash2-seq2-not-posted-this-call', crash2PostsSeq2.length, 0);
  assertTrue('handoff-signal-crash2-label-still-landed', items.get(137).labels.has('handoff::done'), Array.from(items.get(137).labels).join(','));

  // The next round recovers BOTH windows correctly: seq 1 is durably LOCKED
  // (its own PUT #1 succeeded last round, only the promotion failed) — this
  // signal must retry ONLY that promotion, making NO new POST for seq 1 at
  // all. seq 2 was never touched last round — a genuinely fresh candidate —
  // and gets exactly one real POST, its first and only one. Simulate the
  // Architect resetting the label for a new round; the note itself is
  // exactly as the crash round left it (seq 1's lock is real, persisted
  // state — nothing rebuilt or simulated here).
  items.get(137).labels.delete('handoff::done');
  // Deliberately NOT clearing requestLog — the assertions below need to see
  // seq 1's total POST count across BOTH signals combined (must stay at 1).
  const signalCrash2Recovered = await handoffSignal.handler({ taskIid: 137 });
  assertTrue('handoff-signal-crash2-recovered-ok', signalCrash2Recovered.isError === false, JSON.stringify(signalCrash2Recovered));
  const crash2RecoveredResult = jsonOf(signalCrash2Recovered);
  assertTrue('handoff-signal-crash2-recovered-attempted', crash2RecoveredResult.spentTime && crash2RecoveredResult.spentTime.attempted === true, JSON.stringify(crash2RecoveredResult));
  assertTrue('handoff-signal-crash2-recovered-not-failed', crash2RecoveredResult.spentTime && crash2RecoveredResult.spentTime.failed !== true, JSON.stringify(crash2RecoveredResult));
  const crash2RecoveredPosts = requestsMatching('POST', /\/issues\/137\/add_spent_time$/);
  const crash2RecoveredPostsSeq2 = crash2RecoveredPosts.filter((r) => String(r.body.summary || '').indexOf('seq=2]') !== -1);
  // THE CORRECTED CLAIM under test: seq 2 is recovered with EXACTLY one real
  // POST across the whole scenario — never zero (forgotten forever) and
  // never two (double-billed).
  assertEq('handoff-signal-crash2-seq2-recovered-exactly-one-post', crash2RecoveredPostsSeq2.length, 1);
  // THE FIX itself: seq 1's own TOTAL post count, across BOTH the crash and
  // recovery signals combined, stays at exactly ONE — the recovery signal
  // adds ZERO new posts for seq 1, because it recognizes the durable lock
  // and only retries the marker promotion. Before rework r2 this assertion
  // would have read 2 (a real double-count) instead.
  const crash2AllPostsSeq1 = crash2RecoveredPosts.filter((r) => String(r.body.summary || '').indexOf('seq=1]') !== -1);
  assertEq('handoff-signal-crash2-seq1-total-posts-across-both-signals-stays-one', crash2AllPostsSeq1.length, 1);
  assertEq('handoff-signal-crash2-recovered-two-windows-total', (crash2RecoveredResult.spentTime.windows || []).length, 2);
  if (crash2RecoveredResult.spentTime.windows && crash2RecoveredResult.spentTime.windows.length === 2) {
    const [r1, r2] = crash2RecoveredResult.spentTime.windows;
    assertEq('handoff-signal-crash2-recovered-seq1-first', r1.seq, 1);
    assertTrue('handoff-signal-crash2-recovered-seq1-marked', r1.marked === true, JSON.stringify(r1));
    assertTrue('handoff-signal-crash2-recovered-seq1-via-lock-recovery', r1.recoveredFromLock === true, JSON.stringify(r1));
    assertEq('handoff-signal-crash2-recovered-seq2-second', r2.seq, 2);
    assertTrue('handoff-signal-crash2-recovered-seq2-marked', r2.marked === true, JSON.stringify(r2));
    assertTrue('handoff-signal-crash2-recovered-seq2-not-via-lock-recovery', r2.recoveredFromLock !== true, JSON.stringify(r2));
  }

  // =====================================================================
  // 3b. #567: status_transition's coupled removal of handoff::question, on
  // BOTH of its legitimate next moves.
  // =====================================================================

  // Into the park (status::awaiting-answer) — not a dispatchable status, so
  // no round-declaration argument is needed.
  requestLog.length = 0;
  const parkClearsQuestion = await statusTransition.handler({ iid: 121, to: 'status::awaiting-answer' });
  assertTrue('park-clears-question-ok', parkClearsQuestion.isError === false, JSON.stringify(parkClearsQuestion));
  const parkClearsQuestionPuts = requestsMatching('PUT', /\/issues\/121$/);
  assertEq('park-clears-question-exactly-one-put', parkClearsQuestionPuts.length, 1);
  if (parkClearsQuestionPuts.length === 1) {
    const b = parkClearsQuestionPuts[0].body;
    assertEq('park-clears-question-add-labels', b.add_labels, 'status::awaiting-answer');
    const removed = String(b.remove_labels || '').split(',').sort();
    assertEq('park-clears-question-remove-labels', removed.join(','), ['handoff::question', 'status::review'].sort().join(','));
  }
  assertTrue('park-clears-question-gone', !items.get(121).labels.has('handoff::question'), Array.from(items.get(121).labels).join(','));
  assertTrue('park-clears-question-now-parked', items.get(121).labels.has('status::awaiting-answer'), Array.from(items.get(121).labels).join(','));

  // Into the next dispatch (a legal rework edge, status::review ->
  // status::impl — dispatchable, so a round declaration is required; this
  // scenario is about the handoff::question coupling, not round-boundary
  // itself, so "notDispatching" keeps it focused).
  requestLog.length = 0;
  const dispatchOnwardClearsQuestion = await statusTransition.handler({
    iid: 122,
    to: 'status::impl',
    notDispatching: 'not a real ambiguity, dispatching onward, fixture only (#567)',
  });
  assertTrue('dispatch-onward-clears-question-ok', dispatchOnwardClearsQuestion.isError === false, JSON.stringify(dispatchOnwardClearsQuestion));
  const dispatchOnwardClearsQuestionPuts = requestsMatching('PUT', /\/issues\/122$/);
  assertEq('dispatch-onward-clears-question-exactly-one-put', dispatchOnwardClearsQuestionPuts.length, 1);
  if (dispatchOnwardClearsQuestionPuts.length === 1) {
    const b = dispatchOnwardClearsQuestionPuts[0].body;
    assertEq('dispatch-onward-clears-question-add-labels', b.add_labels, 'status::impl');
    const removed = String(b.remove_labels || '').split(',').sort();
    assertEq('dispatch-onward-clears-question-remove-labels', removed.join(','), ['handoff::question', 'status::review'].sort().join(','));
  }
  assertTrue('dispatch-onward-clears-question-gone', !items.get(122).labels.has('handoff::question'), Array.from(items.get(122).labels).join(','));
  assertTrue('dispatch-onward-clears-question-now-impl', items.get(122).labels.has('status::impl'), Array.from(items.get(122).labels).join(','));

  // =====================================================================
  // 3c. #567: handoff_accept's own unconditional clear of handoff::question,
  // the composed case (a question never cleared by an intervening
  // status_transition call, then the SAME round finishes and signals
  // handoff::done instead) — the ONE place left to close it.
  // =====================================================================
  requestLog.length = 0;
  const acceptClearsQuestionToo = await handoffAccept.handler({
    iid: 123,
    to: 'status::review',
    notDispatching: 'reviewed manually, fixture only (#567)',
  });
  assertTrue('accept-clears-question-too-ok', acceptClearsQuestionToo.isError === false, JSON.stringify(acceptClearsQuestionToo));
  const acceptClearsQuestionTooPuts = requestsMatching('PUT', /\/issues\/123$/);
  assertEq('accept-clears-question-too-exactly-one-put', acceptClearsQuestionTooPuts.length, 1);
  if (acceptClearsQuestionTooPuts.length === 1) {
    const b = acceptClearsQuestionTooPuts[0].body;
    assertEq('accept-clears-question-too-add-labels', b.add_labels, 'status::review');
    const removed = String(b.remove_labels || '').split(',').sort();
    assertEq(
      'accept-clears-question-too-remove-labels',
      removed.join(','),
      ['handoff::done', 'handoff::question', 'status::impl'].sort().join(','),
    );
  }
  assertTrue('accept-clears-question-too-done-gone', !items.get(123).labels.has('handoff::done'), Array.from(items.get(123).labels).join(','));
  assertTrue('accept-clears-question-too-question-gone', !items.get(123).labels.has('handoff::question'), Array.from(items.get(123).labels).join(','));
  assertTrue('accept-clears-question-too-now-review', items.get(123).labels.has('status::review'), Array.from(items.get(123).labels).join(','));

  // =====================================================================
  // 3d. #567: a bare label_remove of handoff::question is still refused for
  // a non-Architect role — both legs: the structural-family guard (any
  // caller) and the ARCHITECT_ONLY_TOOLS permission layer (a non-Architect
  // role specifically), so there is no path around the coupled removal
  // above.
  // =====================================================================
  const questionRemoveDeniedForCoder = policy.checkToolPermission('coder', 'label_remove', { iid: 41, label: 'handoff::question' });
  assertTrue(
    'label-remove-handoff-question-denied-non-architect',
    questionRemoveDeniedForCoder.ok === false,
    JSON.stringify(questionRemoveDeniedForCoder),
  );
  requestLog.length = 0;
  const questionRemoveViaTool = await labelRemove.handler({ iid: 41, label: 'handoff::question' });
  assertTrue('label-remove-handoff-question-structural-refused', questionRemoveViaTool.isError === true, JSON.stringify(questionRemoveViaTool));
  assertEq('label-remove-handoff-question-no-put-sent', requestsMatching('PUT', /\/issues\/41$/).length, 0);

  // =====================================================================
  // 4. item_unblock refused with an open internal dependency.
  // =====================================================================
  requestLog.length = 0;
  const unblockOpenInternal = await itemUnblock.handler({ iid: 35 });
  assertTrue('unblock-open-internal-refused', unblockOpenInternal.isError === true, JSON.stringify(unblockOpenInternal));
  assertEq('unblock-open-internal-no-put-sent', requestsMatching('PUT', /\/issues\/35$/).length, 0);
  assertTrue('unblock-open-internal-still-blocked', items.get(35).labels.has('blocked'), 'blocked must stay untouched on refusal');

  // =====================================================================
  // 4a. #423: the open-internal refusal is NEVER bypassed by the
  //     opaque-half explicit-intent arguments.
  // =====================================================================
  requestLog.length = 0;
  const unblockOpenInternalFlagged = await itemUnblock.handler({
    iid: 35,
    externalResolved: true,
    resolvedBy: 'should not matter — internal dependency still open',
  });
  assertTrue('unblock-open-internal-flagged-refused', unblockOpenInternalFlagged.isError === true, JSON.stringify(unblockOpenInternalFlagged));
  assertEq('unblock-open-internal-flagged-no-put-sent', requestsMatching('PUT', /\/issues\/35$/).length, 0);
  assertEq('unblock-open-internal-flagged-no-note-sent', requestsMatching('POST', /\/issues\/35\/notes$/).length, 0);
  assertTrue('unblock-open-internal-flagged-still-blocked', items.get(35).labels.has('blocked'), 'blocked must stay untouched on refusal');

  // =====================================================================
  // 5. item_unblock deferred (not performed) with an external reference,
  //    neither explicit-intent argument supplied.
  // =====================================================================
  requestLog.length = 0;
  const unblockExternal = await itemUnblock.handler({ iid: 37 });
  assertTrue('unblock-external-deferred', unblockExternal.isError === true, JSON.stringify(unblockExternal));
  assertTrue('unblock-external-mentions-ready', /ready/i.test(textOf(unblockExternal)), textOf(unblockExternal));
  assertTrue('unblock-external-mentions-explicit-call', /explicit call/i.test(textOf(unblockExternal)), textOf(unblockExternal));
  assertEq('unblock-external-no-put-sent', requestsMatching('PUT', /\/issues\/37$/).length, 0);
  assertEq('unblock-external-no-note-sent', requestsMatching('POST', /\/issues\/37\/notes$/).length, 0);
  assertTrue('unblock-external-still-blocked', items.get(37).labels.has('blocked'), 'blocked must stay untouched — never resolved on the server\'s own behalf');

  // =====================================================================
  // 5a. #423: externalResolved without resolvedBy (and vice versa) is
  //     rejected outright — neither one alone does anything.
  // =====================================================================
  requestLog.length = 0;
  const unblockOnlyFlag = await itemUnblock.handler({ iid: 37, externalResolved: true });
  assertTrue('unblock-only-flag-rejected', unblockOnlyFlag.isError === true, JSON.stringify(unblockOnlyFlag));
  assertTrue('unblock-only-flag-mentions-together', /together/i.test(textOf(unblockOnlyFlag)), textOf(unblockOnlyFlag));
  assertEq('unblock-only-flag-no-put-sent', requestsMatching('PUT', /\/issues\/37$/).length, 0);

  requestLog.length = 0;
  const unblockOnlyResolvedBy = await itemUnblock.handler({ iid: 37, resolvedBy: 'dashboard!12 merged' });
  assertTrue('unblock-only-resolvedby-rejected', unblockOnlyResolvedBy.isError === true, JSON.stringify(unblockOnlyResolvedBy));
  assertTrue('unblock-only-resolvedby-mentions-together', /together/i.test(textOf(unblockOnlyResolvedBy)), textOf(unblockOnlyResolvedBy));
  assertEq('unblock-only-resolvedby-no-put-sent', requestsMatching('PUT', /\/issues\/37$/).length, 0);

  // =====================================================================
  // 5b. #423: the opaque-half explicit-intent path itself — both arguments
  //     present, every internal dependency already closed: blocked removed
  //     AND a durable note carrying resolvedBy posted, depends-on untouched.
  // =====================================================================
  requestLog.length = 0;
  const RESOLVED_BY_TEXT = 'dashboard!12 merged, v0.4.0 tagged';
  const unblockExplicitIntent = await itemUnblock.handler({
    iid: 42,
    externalResolved: true,
    resolvedBy: RESOLVED_BY_TEXT,
  });
  assertTrue('unblock-explicit-intent-ok', unblockExplicitIntent.isError === false, JSON.stringify(unblockExplicitIntent));
  const explicitIntentNotePosts = requestsMatching('POST', /\/issues\/42\/notes$/);
  assertEq('unblock-explicit-intent-exactly-one-note', explicitIntentNotePosts.length, 1);
  if (explicitIntentNotePosts.length === 1) {
    assertTrue(
      'unblock-explicit-intent-note-carries-resolvedby',
      typeof explicitIntentNotePosts[0].body.body === 'string' && explicitIntentNotePosts[0].body.body.includes(RESOLVED_BY_TEXT),
      JSON.stringify(explicitIntentNotePosts[0].body),
    );
  }
  const explicitIntentPuts = requestsMatching('PUT', /\/issues\/42$/);
  assertEq('unblock-explicit-intent-exactly-one-put', explicitIntentPuts.length, 1);
  if (explicitIntentPuts.length === 1) {
    assertEq('unblock-explicit-intent-remove-labels-only', explicitIntentPuts[0].body.remove_labels, 'blocked');
    assertTrue('unblock-explicit-intent-no-description-touched', explicitIntentPuts[0].body.description === undefined, JSON.stringify(explicitIntentPuts[0].body));
  }
  assertTrue('unblock-explicit-intent-no-longer-blocked', !items.get(42).labels.has('blocked'), Array.from(items.get(42).labels).join(','));
  assertTrue(
    'unblock-explicit-intent-depends-on-untouched',
    items.get(42).description.includes('https://example.com/upstream'),
    items.get(42).description,
  );

  // =====================================================================
  // 5c. #423 rework r1: the opaque-half explicit-intent path's own FAILURE
  //     WINDOW — createNote succeeds, the following blocked-label PUT then
  //     fails. Mirrors tests/mcp-gitlab-report.test.sh's own Case 18 for
  //     park_answer's identical shape: proves against real handler
  //     behavior (not just the header comment's own prose) that (a) the
  //     resolvedBy note still lands, (b) `blocked` is NOT removed, (c) the
  //     call surfaces isError:true naming the note that already posted.
  // =====================================================================
  requestLog.length = 0;
  failNextIssuePatch = true;
  const unblockFailureWindow = await itemUnblock.handler({
    iid: 43,
    externalResolved: true,
    resolvedBy: 'dashboard!13 merged (forced-failure fixture)',
  });
  assertTrue(
    'unblock-failure-window-surfaces-put-failure',
    unblockFailureWindow.isError === true,
    'expected item_unblock to refuse once the blocked-label PUT fails, got: ' + JSON.stringify(unblockFailureWindow),
  );
  const failureWindowNotePosts = requestsMatching('POST', /\/issues\/43\/notes$/);
  assertEq('unblock-failure-window-note-still-posted', failureWindowNotePosts.length, 1);
  assertTrue(
    'unblock-failure-window-still-blocked',
    items.get(43).labels.has('blocked'),
    'expected "blocked" to remain present after the simulated PUT failure, got: ' + Array.from(items.get(43).labels).join(','),
  );
  assertTrue('unblock-failure-window-flag-consumed', failNextIssuePatch === false, 'the one-shot failure switch should self-reset');
  assertTrue(
    'unblock-failure-window-message-names-note',
    /note #\d+/.test(textOf(unblockFailureWindow)) && /STILL PRESENT/.test(textOf(unblockFailureWindow)),
    textOf(unblockFailureWindow),
  );

  // item_unblock happy path: no open internal, no external -> removes blocked, one PUT.
  requestLog.length = 0;
  const unblockHappy = await itemUnblock.handler({ iid: 38 });
  assertTrue('unblock-happy-ok', unblockHappy.isError === false, JSON.stringify(unblockHappy));
  const unblockPuts = requestsMatching('PUT', /\/issues\/38$/);
  assertEq('unblock-happy-exactly-one-put', unblockPuts.length, 1);
  if (unblockPuts.length === 1) {
    assertEq('unblock-happy-remove-labels-only', unblockPuts[0].body.remove_labels, 'blocked');
    assertTrue('unblock-happy-no-add-labels', unblockPuts[0].body.add_labels === undefined, JSON.stringify(unblockPuts[0].body));
  }
  assertTrue('unblock-happy-no-longer-blocked', !items.get(38).labels.has('blocked'), Array.from(items.get(38).labels).join(','));

  // item_block happy path: adds blocked, one PUT.
  requestLog.length = 0;
  const blockHappy = await itemBlock.handler({ iid: 40 });
  assertTrue('block-happy-ok', blockHappy.isError === false, JSON.stringify(blockHappy));
  const blockPuts = requestsMatching('PUT', /\/issues\/40$/);
  assertEq('block-happy-exactly-one-put', blockPuts.length, 1);
  if (blockPuts.length === 1) {
    assertEq('block-happy-add-labels-only', blockPuts[0].body.add_labels, 'blocked');
  }
  assertTrue('block-happy-now-blocked', items.get(40).labels.has('blocked'), Array.from(items.get(40).labels).join(','));

  // =====================================================================
  // 6. FINAL, #335: handoff_signal on someone else's Task is ALLOWED, not
  //    refused — narrowHandoffOwnTaskOnly no longer exists at all (deleted,
  //    not merely unwired — policy.cjs's own comment where it used to live).
  // =====================================================================
  const misdirectedHandoff = policy.checkToolPermission('coder', 'handoff_signal', { taskIid: 999 }, { ownTaskIid: 31 });
  assertTrue('handoff-signal-wrong-task-allowed-narrowing-not-enforced', misdirectedHandoff.ok === true, JSON.stringify(misdirectedHandoff));
  const ownHandoffPermission = policy.checkToolPermission('coder', 'handoff_signal', { taskIid: 31 }, { ownTaskIid: 31 });
  assertTrue('handoff-signal-own-task-allowed', ownHandoffPermission.ok === true, JSON.stringify(ownHandoffPermission));

  // handoff_signal happy path itself (the handler's own business rule, not the
  // permission layer): adds handoff::done, one PUT.
  requestLog.length = 0;
  const signalHappy = await handoffSignal.handler({ taskIid: 31 });
  assertTrue('handoff-signal-happy-ok', signalHappy.isError === false, JSON.stringify(signalHappy));
  const signalPuts = requestsMatching('PUT', /\/issues\/31$/);
  assertEq('handoff-signal-happy-exactly-one-put', signalPuts.length, 1);
  if (signalPuts.length === 1) {
    assertEq('handoff-signal-happy-add-labels-only', signalPuts[0].body.add_labels, 'handoff::done');
  }
  assertTrue('handoff-signal-happy-now-signalled', items.get(31).labels.has('handoff::done'), Array.from(items.get(31).labels).join(','));

  // =====================================================================
  // 7. A structural label refused through label_add.
  // =====================================================================
  requestLog.length = 0;
  const structuralViaAdd = await labelAdd.handler({ iid: 41, label: 'status::impl' });
  assertTrue('label-add-structural-refused', structuralViaAdd.isError === true, JSON.stringify(structuralViaAdd));
  assertEq('label-add-structural-no-put-sent', requestsMatching('PUT', /\/issues\/41$/).length, 0);

  const blockedViaAdd = await labelAdd.handler({ iid: 41, label: 'blocked' });
  assertTrue('label-add-blocked-refused', blockedViaAdd.isError === true, JSON.stringify(blockedViaAdd));

  const handoffViaAdd = await labelAdd.handler({ iid: 41, label: 'handoff::done' });
  assertTrue('label-add-handoff-refused', handoffViaAdd.isError === true, JSON.stringify(handoffViaAdd));

  // =====================================================================
  // 7a. #345 — EVERY structural family refused through BOTH label_add and
  // label_remove, via the ONE canonical source (structuralFamilyOf,
  // tools/lib/user-label-guard.cjs) work_item_create/work_item_update now
  // consult too. label_add/label_remove already refused all of these
  // correctly before #345 (this file's own case 7 above already proved
  // status::/blocked/handoff:: through label_add, and repo:: through
  // label_remove below) — this loop closes the coverage gap on the
  // REMAINING families (kind::/issue::/review::/qa::) neither tool had an
  // assertion for anywhere in this repository before now, and pins the
  // full set through both tools in one place.
  // =====================================================================
  const structuralFamilyLabels = [
    'kind::chore',
    'status::impl',
    'issue::planned',
    'repo::agent-core',
    'blocked',
    'handoff::done',
    'handoff::question', // #567
    'review::approved',
    'qa::passed',
  ];
  for (const structuralLabel of structuralFamilyLabels) {
    requestLog.length = 0;
    const addRes = await labelAdd.handler({ iid: 41, label: structuralLabel });
    assertTrue(
      'label-add-structural-family-refused-' + structuralLabel,
      addRes.isError === true,
      'expected label_add to refuse "' + structuralLabel + '" — got: ' + JSON.stringify(addRes),
    );
    assertEq(
      'label-add-structural-family-no-put-' + structuralLabel,
      requestsMatching('PUT', /\/issues\/41$/).length,
      0,
    );

    requestLog.length = 0;
    const removeRes = await labelRemove.handler({ iid: 41, label: structuralLabel });
    assertTrue(
      'label-remove-structural-family-refused-' + structuralLabel,
      removeRes.isError === true,
      'expected label_remove to refuse "' + structuralLabel + '" — got: ' + JSON.stringify(removeRes),
    );
    assertEq(
      'label-remove-structural-family-no-put-' + structuralLabel,
      requestsMatching('PUT', /\/issues\/41$/).length,
      0,
    );
  }

  // follow-up (#269): a PROVENANCE marker, not a user label — label_add must
  // refuse it exactly like the structural families above, since attaching it
  // to an already-existing item (iid 41, no relation to how/when it was
  // created) would assert a false creation-time claim. This is the oracle
  // case that fails if #269's enforcement is ever removed.
  requestLog.length = 0;
  const followUpViaAdd = await labelAdd.handler({ iid: 41, label: 'follow-up' });
  assertTrue('label-add-follow-up-refused', followUpViaAdd.isError === true, JSON.stringify(followUpViaAdd));
  assertEq('label-add-follow-up-no-put-sent', requestsMatching('PUT', /\/issues\/41$/).length, 0);

  // label_add happy path: a genuine user label, one PUT (add_labels only).
  requestLog.length = 0;
  const addUserLabel = await labelAdd.handler({ iid: 41, label: 'triage::needs-look' });
  assertTrue('label-add-user-label-ok', addUserLabel.isError === false, JSON.stringify(addUserLabel));
  const addUserPuts = requestsMatching('PUT', /\/issues\/41$/);
  assertEq('label-add-user-label-exactly-one-put', addUserPuts.length, 1);
  if (addUserPuts.length === 1) {
    assertEq('label-add-user-label-add-only', addUserPuts[0].body.add_labels, 'triage::needs-look');
    assertTrue('label-add-user-label-no-remove', addUserPuts[0].body.remove_labels === undefined, JSON.stringify(addUserPuts[0].body));
  }
  assertTrue('label-add-user-label-present', items.get(41).labels.has('triage::needs-look'), Array.from(items.get(41).labels).join(','));

  // label_remove: a structural label refused too.
  const structuralViaRemove = await labelRemove.handler({ iid: 41, label: 'repo::agent-core' });
  assertTrue('label-remove-structural-refused', structuralViaRemove.isError === true, JSON.stringify(structuralViaRemove));

  // follow-up (#269): label_remove refuses it too — a provenance marker has
  // no legitimate removal path (unlike blocked's item_unblock).
  const followUpViaRemove = await labelRemove.handler({ iid: 41, label: 'follow-up' });
  assertTrue('label-remove-follow-up-refused', followUpViaRemove.isError === true, JSON.stringify(followUpViaRemove));

  // label_remove happy path: a genuine user label, one PUT (remove_labels only).
  requestLog.length = 0;
  const removeUserLabel = await labelRemove.handler({ iid: 41, label: 'module::already-there' });
  assertTrue('label-remove-user-label-ok', removeUserLabel.isError === false, JSON.stringify(removeUserLabel));
  const removeUserPuts = requestsMatching('PUT', /\/issues\/41$/);
  assertEq('label-remove-user-label-exactly-one-put', removeUserPuts.length, 1);
  if (removeUserPuts.length === 1) {
    assertEq('label-remove-user-label-remove-only', removeUserPuts[0].body.remove_labels, 'module::already-there');
    assertTrue('label-remove-user-label-no-add', removeUserPuts[0].body.add_labels === undefined, JSON.stringify(removeUserPuts[0].body));
  }
  assertTrue('label-remove-user-label-gone', !items.get(41).labels.has('module::already-there'), Array.from(items.get(41).labels).join(','));

  // =====================================================================
  // 8. item_close (#270): single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const closeHappy = await itemClose.handler({ iid: 60 });
  assertTrue('item-close-happy-ok', closeHappy.isError === false, JSON.stringify(closeHappy));
  const closePuts = requestsMatching('PUT', /\/issues\/60$/);
  assertEq('item-close-exactly-one-put', closePuts.length, 1);
  if (closePuts.length === 1) {
    assertEq('item-close-remove-labels', closePuts[0].body.remove_labels, 'status::impl');
    assertEq('item-close-state-event', closePuts[0].body.state_event, 'close');
    assertTrue('item-close-no-add-labels', closePuts[0].body.add_labels === undefined, JSON.stringify(closePuts[0].body));
  }
  assertTrue('item-close-now-closed', items.get(60).state === 'closed', items.get(60).state);
  assertTrue('item-close-status-label-gone', !items.get(60).labels.has('status::impl'), Array.from(items.get(60).labels).join(','));
  // Parent-Issue Closure Sweep, no-parent case (#468): fixture #60 has no
  // parent at all — the result must carry NO "parent" key, not a "parent:
  // null" that a caller would have to learn to ignore (task-close.md's own
  // words: "means this step does nothing — silently").
  assertTrue(
    'item-close-no-parent-no-noise',
    !Object.prototype.hasOwnProperty.call(jsonOf(closeHappy), 'parent'),
    JSON.stringify(jsonOf(closeHappy)),
  );

  // item_close: refused on an already-closed Task — nothing mutated.
  requestLog.length = 0;
  const closeAlready = await itemClose.handler({ iid: 61 });
  assertTrue('item-close-already-closed-refused', closeAlready.isError === true, JSON.stringify(closeAlready));
  assertEq('item-close-already-closed-no-put-sent', requestsMatching('PUT', /\/issues\/61$/).length, 0);

  // item_close: Task arm sweeps handoff::done in the SAME coupled PUT, when
  // present (#302 gap 2 — the exact state #300 hit: a Task closed while
  // still carrying handoff::done, with no tool afterward able to remove it).
  requestLog.length = 0;
  const closeHandoffSweep = await itemClose.handler({ iid: 68 });
  assertTrue('item-close-handoff-sweep-ok', closeHandoffSweep.isError === false, JSON.stringify(closeHandoffSweep));
  const closeHandoffSweepPuts = requestsMatching('PUT', /\/issues\/68$/);
  assertEq('item-close-handoff-sweep-exactly-one-put', closeHandoffSweepPuts.length, 1);
  if (closeHandoffSweepPuts.length === 1) {
    const removed = String(closeHandoffSweepPuts[0].body.remove_labels || '').split(',').sort();
    assertEq('item-close-handoff-sweep-remove-labels', removed.join(','), ['handoff::done', 'status::review'].sort().join(','));
    assertEq('item-close-handoff-sweep-state-event', closeHandoffSweepPuts[0].body.state_event, 'close');
    assertTrue('item-close-handoff-sweep-no-add-labels', closeHandoffSweepPuts[0].body.add_labels === undefined, JSON.stringify(closeHandoffSweepPuts[0].body));
  }
  assertTrue('item-close-handoff-sweep-now-closed', items.get(68).state === 'closed', items.get(68).state);
  // Mutation-proof: this assertion goes RED if the fix left handoff::done
  // standing (the exact defect #302 gap 2 reports) — deleting the sweep
  // would flip this from a fail back to a pass, proving it is a real check.
  assertTrue('item-close-handoff-sweep-label-gone', !items.get(68).labels.has('handoff::done'), Array.from(items.get(68).labels).join(','));
  assertTrue('item-close-handoff-sweep-status-gone', !items.get(68).labels.has('status::review'), Array.from(items.get(68).labels).join(','));

  // item_close: Issue arm happy path (#270 rework r1) — issue::resolved is
  // ADDED (and the prior issue::backlog classifier removed) in the SAME
  // coupled PUT that closes the item; a genuinely different shape from the
  // Task arm's removal-only close above, asserted on the request log the
  // same way.
  requestLog.length = 0;
  const closeIssueHappy = await itemClose.handler({ iid: 62 });
  assertTrue('item-close-issue-happy-ok', closeIssueHappy.isError === false, JSON.stringify(closeIssueHappy));
  const closeIssuePuts = requestsMatching('PUT', /\/issues\/62$/);
  assertEq('item-close-issue-exactly-one-put', closeIssuePuts.length, 1);
  if (closeIssuePuts.length === 1) {
    assertEq('item-close-issue-add-labels', closeIssuePuts[0].body.add_labels, 'issue::resolved');
    assertEq('item-close-issue-remove-labels', closeIssuePuts[0].body.remove_labels, 'issue::backlog');
    assertEq('item-close-issue-state-event', closeIssuePuts[0].body.state_event, 'close');
  }
  assertTrue('item-close-issue-now-closed', items.get(62).state === 'closed', items.get(62).state);
  assertTrue('item-close-issue-resolved-added', items.get(62).labels.has('issue::resolved'), Array.from(items.get(62).labels).join(','));
  assertTrue('item-close-issue-backlog-gone', !items.get(62).labels.has('issue::backlog'), Array.from(items.get(62).labels).join(','));

  // item_close: refused on an Issue already carrying issue::resolved —
  // ISSUE_GRAPH has no legal edge FROM its own terminal state, so this
  // refuses exactly like an illegal Task transition would, nothing mutated.
  requestLog.length = 0;
  const closeIssueTerminal = await itemClose.handler({ iid: 65 });
  assertTrue('item-close-issue-terminal-refused', closeIssueTerminal.isError === true, JSON.stringify(closeIssueTerminal));
  assertEq('item-close-issue-terminal-no-put-sent', requestsMatching('PUT', /\/issues\/65$/).length, 0);

  // =====================================================================
  // 8a. item_close (#468): Parent-Issue Closure Sweep — the DETECTION half
  // (was it the parent's last open child?), now performed by the tool
  // itself instead of the Architect's own memory. The no-parent case is
  // pinned above, alongside fixture #60's own happy-path assertions.
  // =====================================================================

  // Parent still has another open child (#111/#112 both parented to #110):
  // closing #111 must NOT touch the parent — left open, and the result
  // names what is still open (#112) rather than reporting nothing at all.
  requestLog.length = 0;
  const closeParentStillOpen = await itemClose.handler({ iid: 111 });
  assertTrue('item-close-parent-sweep-open-child-ok', closeParentStillOpen.isError === false, JSON.stringify(closeParentStillOpen));
  assertEq('item-close-parent-sweep-open-child-no-parent-put', requestsMatching('PUT', /\/issues\/110$/).length, 0);
  const closeParentStillOpenJson = jsonOf(closeParentStillOpen);
  assertTrue(
    'item-close-parent-sweep-open-child-reported',
    !!closeParentStillOpenJson.parent && closeParentStillOpenJson.parent.closed === false,
    JSON.stringify(closeParentStillOpenJson),
  );
  if (closeParentStillOpenJson.parent) {
    assertEq('item-close-parent-sweep-open-child-parent-iid', closeParentStillOpenJson.parent.iid, 110);
    const stillOpenIids = (closeParentStillOpenJson.parent.openChildren || []).map((c) => c.iid);
    assertEq('item-close-parent-sweep-open-child-names-112', stillOpenIids.join(','), '112');
  }
  assertTrue('item-close-parent-sweep-open-child-parent-untouched', items.get(110).state === 'opened', items.get(110).state);

  // The Task closed above was the parent's LAST open child (#114, sole
  // child of #113): closing it must close the parent too, through the
  // EXACT SAME coupled add-issue::resolved/remove-prior-classifier/close
  // PUT the direct Issue arm above already performs — asserted the same
  // way (one PUT, all three fields together).
  requestLog.length = 0;
  const closeParentLastChild = await itemClose.handler({ iid: 114 });
  assertTrue('item-close-parent-sweep-last-child-ok', closeParentLastChild.isError === false, JSON.stringify(closeParentLastChild));
  const parentClosePuts = requestsMatching('PUT', /\/issues\/113$/);
  assertEq('item-close-parent-sweep-last-child-exactly-one-parent-put', parentClosePuts.length, 1);
  if (parentClosePuts.length === 1) {
    assertEq('item-close-parent-sweep-last-child-parent-add-labels', parentClosePuts[0].body.add_labels, 'issue::resolved');
    assertEq('item-close-parent-sweep-last-child-parent-remove-labels', parentClosePuts[0].body.remove_labels, 'issue::backlog');
    assertEq('item-close-parent-sweep-last-child-parent-state-event', parentClosePuts[0].body.state_event, 'close');
  }
  assertTrue('item-close-parent-sweep-last-child-parent-now-closed', items.get(113).state === 'closed', items.get(113).state);
  assertTrue(
    'item-close-parent-sweep-last-child-parent-resolved-added',
    items.get(113).labels.has('issue::resolved'),
    Array.from(items.get(113).labels).join(','),
  );
  const closeParentLastChildJson = jsonOf(closeParentLastChild);
  assertTrue(
    'item-close-parent-sweep-last-child-reported-explicitly',
    !!closeParentLastChildJson.parent
      && closeParentLastChildJson.parent.closed === true
      && closeParentLastChildJson.parent.iid === 113
      && closeParentLastChildJson.parent.to === 'issue::resolved',
    JSON.stringify(closeParentLastChildJson),
  );

  // =====================================================================
  // 8b. item_close (#468 rework r1): a genuine GitLab-side failure on
  // EITHER half of the parent sweep — the read or the write — must never
  // propagate into isError:true for the whole call, since the Task's own
  // close has already succeeded by the time either can fail. Reviewer-
  // caught regression: before this fix, both cases below turned the ENTIRE
  // result into isError:true with no trace that the Task itself had
  // actually closed.
  // =====================================================================

  // Parent's own GraphQL read fails (#115/#116): the Task (#116) still
  // closes and is reported as closed; the parent outcome is reported as a
  // read failure, distinctly worded from the write-failure case below.
  requestLog.length = 0;
  const closeParentReadFails = await itemClose.handler({ iid: 116 });
  assertTrue('item-close-parent-sweep-read-fails-overall-ok', closeParentReadFails.isError === false, JSON.stringify(closeParentReadFails));
  assertTrue('item-close-parent-sweep-read-fails-child-closed-state', items.get(116).state === 'closed', items.get(116).state);
  const closeParentReadFailsJson = jsonOf(closeParentReadFails);
  assertTrue(
    'item-close-parent-sweep-read-fails-task-itself-reported-closed',
    closeParentReadFailsJson.itemType === 'Task' && closeParentReadFailsJson.closed === true,
    JSON.stringify(closeParentReadFailsJson),
  );
  assertTrue(
    'item-close-parent-sweep-read-fails-parent-reported-not-closed',
    !!closeParentReadFailsJson.parent && closeParentReadFailsJson.parent.closed === false && closeParentReadFailsJson.parent.iid === 115,
    JSON.stringify(closeParentReadFailsJson),
  );
  assertTrue(
    'item-close-parent-sweep-read-fails-reason-names-read',
    typeof closeParentReadFailsJson.parent.reason === 'string' && closeParentReadFailsJson.parent.reason.indexOf('could not be read:') !== -1,
    JSON.stringify(closeParentReadFailsJson.parent),
  );
  assertTrue('item-close-parent-sweep-read-fails-parent-untouched', items.get(115).state === 'opened', items.get(115).state);

  // Parent's own close PUT fails AFTER the child's close PUT already
  // succeeded (#117/#118, poisonNextPutForIid targets #117 specifically so
  // the child's own PUT to #118 is unaffected): the Task still closes and
  // is reported as closed; the parent outcome is reported as a close
  // (write) failure, distinctly worded from the read-failure case above.
  requestLog.length = 0;
  poisonNextPutForIid = 117;
  const closeParentWriteFails = await itemClose.handler({ iid: 118 });
  assertTrue('item-close-parent-sweep-write-fails-overall-ok', closeParentWriteFails.isError === false, JSON.stringify(closeParentWriteFails));
  assertTrue('item-close-parent-sweep-write-fails-poison-consumed', poisonNextPutForIid === null, 'the one-shot poison switch should self-reset');
  const childClosePuts = requestsMatching('PUT', /\/issues\/118$/);
  assertEq('item-close-parent-sweep-write-fails-child-put-still-sent', childClosePuts.length, 1);
  assertTrue('item-close-parent-sweep-write-fails-child-closed-state', items.get(118).state === 'closed', items.get(118).state);
  const closeParentWriteFailsJson = jsonOf(closeParentWriteFails);
  assertTrue(
    'item-close-parent-sweep-write-fails-task-itself-reported-closed',
    closeParentWriteFailsJson.itemType === 'Task' && closeParentWriteFailsJson.closed === true,
    JSON.stringify(closeParentWriteFailsJson),
  );
  assertTrue(
    'item-close-parent-sweep-write-fails-parent-reported-not-closed',
    !!closeParentWriteFailsJson.parent && closeParentWriteFailsJson.parent.closed === false && closeParentWriteFailsJson.parent.iid === 117,
    JSON.stringify(closeParentWriteFailsJson),
  );
  assertTrue(
    'item-close-parent-sweep-write-fails-reason-names-close-failed',
    typeof closeParentWriteFailsJson.parent.reason === 'string' && closeParentWriteFailsJson.parent.reason.indexOf('close failed:') !== -1,
    JSON.stringify(closeParentWriteFailsJson.parent),
  );
  // Mutation-proof: the parent must remain UNCLOSED and UNRELABELED since
  // its own PUT never actually succeeded — this assertion goes RED if the
  // fix silently reported success despite the failed write.
  assertTrue('item-close-parent-sweep-write-fails-parent-untouched-state', items.get(117).state === 'opened', items.get(117).state);
  assertTrue(
    'item-close-parent-sweep-write-fails-parent-untouched-labels',
    !items.get(117).labels.has('issue::resolved'),
    Array.from(items.get(117).labels).join(','),
  );

  // =====================================================================
  // 9. item_reopen (#270): single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const reopenHappy = await itemReopen.handler({ iid: 63, to: 'status::backlog' });
  assertTrue('item-reopen-happy-ok', reopenHappy.isError === false, JSON.stringify(reopenHappy));
  const reopenPuts = requestsMatching('PUT', /\/issues\/63$/);
  assertEq('item-reopen-exactly-one-put', reopenPuts.length, 1);
  if (reopenPuts.length === 1) {
    assertEq('item-reopen-add-labels', reopenPuts[0].body.add_labels, 'status::backlog');
    assertEq('item-reopen-state-event', reopenPuts[0].body.state_event, 'reopen');
    assertTrue('item-reopen-no-remove-labels', reopenPuts[0].body.remove_labels === undefined, JSON.stringify(reopenPuts[0].body));
  }
  assertTrue('item-reopen-now-opened', items.get(63).state === 'opened', items.get(63).state);
  assertTrue('item-reopen-status-label-present', items.get(63).labels.has('status::backlog'), Array.from(items.get(63).labels).join(','));

  // item_reopen: refused on a still-open Task — nothing to reopen.
  requestLog.length = 0;
  const reopenStillOpen = await itemReopen.handler({ iid: 64, to: 'status::backlog' });
  assertTrue('item-reopen-still-open-refused', reopenStillOpen.isError === true, JSON.stringify(reopenStillOpen));
  assertEq('item-reopen-still-open-no-put-sent', requestsMatching('PUT', /\/issues\/64$/).length, 0);

  // item_reopen: Issue arm happy path (#270 rework r1) — the reverse of the
  // Issue close arm above: reopen AND enter at an entry-state issue:: label
  // in the SAME PUT, which ALSO removes the kept issue::resolved label —
  // the one place in this tool family an Issue label is ever removed.
  requestLog.length = 0;
  const reopenIssueHappy = await itemReopen.handler({ iid: 66, to: 'issue::backlog' });
  assertTrue('item-reopen-issue-happy-ok', reopenIssueHappy.isError === false, JSON.stringify(reopenIssueHappy));
  const reopenIssuePuts = requestsMatching('PUT', /\/issues\/66$/);
  assertEq('item-reopen-issue-exactly-one-put', reopenIssuePuts.length, 1);
  if (reopenIssuePuts.length === 1) {
    assertEq('item-reopen-issue-add-labels', reopenIssuePuts[0].body.add_labels, 'issue::backlog');
    assertEq('item-reopen-issue-remove-labels', reopenIssuePuts[0].body.remove_labels, 'issue::resolved');
    assertEq('item-reopen-issue-state-event', reopenIssuePuts[0].body.state_event, 'reopen');
  }
  assertTrue('item-reopen-issue-now-opened', items.get(66).state === 'opened', items.get(66).state);
  assertTrue('item-reopen-issue-backlog-present', items.get(66).labels.has('issue::backlog'), Array.from(items.get(66).labels).join(','));
  assertTrue('item-reopen-issue-resolved-gone', !items.get(66).labels.has('issue::resolved'), Array.from(items.get(66).labels).join(','));

  // item_reopen: refused on a still-open Issue — nothing to reopen.
  requestLog.length = 0;
  const reopenIssueStillOpen = await itemReopen.handler({ iid: 67, to: 'issue::backlog' });
  assertTrue('item-reopen-issue-still-open-refused', reopenIssueStillOpen.isError === true, JSON.stringify(reopenIssueStillOpen));
  assertEq('item-reopen-issue-still-open-no-put-sent', requestsMatching('PUT', /\/issues\/67$/).length, 0);

  // =====================================================================
  // 10. mr_label_verify (#270): happy path — one PUT, add_labels only.
  // =====================================================================
  requestLog.length = 0;
  const mrLabelHappy = await mrLabelVerify.handler({ mrIid: 70, action: 'add', label: 'review::approved' });
  assertTrue('mr-label-verify-happy-ok', mrLabelHappy.isError === false, JSON.stringify(mrLabelHappy));
  const mrLabelPuts = requestsMatching('PUT', /\/merge_requests\/70$/);
  assertEq('mr-label-verify-exactly-one-put', mrLabelPuts.length, 1);
  if (mrLabelPuts.length === 1) {
    assertEq('mr-label-verify-add-labels', mrLabelPuts[0].body.add_labels, 'review::approved');
  }
  assertTrue(
    'mr-label-verify-label-present',
    mergeRequests.get(70).labels.indexOf('review::approved') !== -1,
    mergeRequests.get(70).labels.join(','),
  );

  // mr_label_verify: structurally refused on action !== "add", no network call.
  requestLog.length = 0;
  const mrLabelRemoveRefused = await mrLabelVerify.handler({ mrIid: 70, action: 'remove', label: 'review::approved' });
  assertTrue('mr-label-verify-remove-refused', mrLabelRemoveRefused.isError === true, JSON.stringify(mrLabelRemoveRefused));
  assertEq('mr-label-verify-remove-no-put-sent', requestsMatching('PUT', /\/merge_requests\/70$/).length, 0);

  // =====================================================================
  // 11. Issue-intake language-block gate (#323) — tools/lib/language-config.cjs
  //     plus status-transition.cjs's own ADDITIONAL check. Offline scratch
  //     agent_config.md files, never this machine's real one (the env-var
  //     override set at the top of main() is swapped per case below and
  //     restored to NO_AGENT_CONFIG afterward, so every other scenario in
  //     this file stays unaffected by whichever value this block leaves
  //     behind).
  // =====================================================================
  const RU_AGENT_CONFIG = path.join(workDir, 'agent-config-ru.md');
  fs.writeFileSync(RU_AGENT_CONFIG, '    communication_language: ru\n', 'utf8');
  const EMPTY_KEY_AGENT_CONFIG = path.join(workDir, 'agent-config-empty-key.md');
  fs.writeFileSync(EMPTY_KEY_AGENT_CONFIG, '    communication_language:\n', 'utf8');
  const UNRECOGNIZED_AGENT_CONFIG = path.join(workDir, 'agent-config-unrecognized.md');
  fs.writeFileSync(UNRECOGNIZED_AGENT_CONFIG, '    communication_language: bananas123\n', 'utf8');

  // 11a. Non-English project, no block: refused on BOTH legal edges out of
  // issue::backlog — and the refusal names its own rule. A refused call
  // never mutates the item, so the same fixture is reused for both edges.
  process.env.MCP_GITLAB_AGENT_CONFIG = RU_AGENT_CONFIG;
  requestLog.length = 0;
  const gateNoBlockToPlanned = await statusTransition.handler({ iid: 90, to: 'issue::planned' });
  assertTrue('language-gate-no-block-to-planned-refused', gateNoBlockToPlanned.isError === true, JSON.stringify(gateNoBlockToPlanned));
  assertTrue(
    'language-gate-no-block-to-planned-names-rule',
    /issue-intake-language-block/.test(textOf(gateNoBlockToPlanned)),
    textOf(gateNoBlockToPlanned),
  );
  assertTrue(
    'language-gate-no-block-to-planned-mentions-work-item-update',
    /work_item_update/.test(textOf(gateNoBlockToPlanned)),
    textOf(gateNoBlockToPlanned),
  );
  assertEq('language-gate-no-block-to-planned-no-put-sent', requestsMatching('PUT', /\/issues\/90$/).length, 0);
  assertTrue('language-gate-no-block-still-backlog', items.get(90).labels.has('issue::backlog'), Array.from(items.get(90).labels).join(','));

  requestLog.length = 0;
  const gateNoBlockToResolved = await statusTransition.handler({ iid: 90, to: 'issue::resolved' });
  assertTrue('language-gate-no-block-to-resolved-refused', gateNoBlockToResolved.isError === true, JSON.stringify(gateNoBlockToResolved));
  assertEq('language-gate-no-block-to-resolved-no-put-sent', requestsMatching('PUT', /\/issues\/90$/).length, 0);

  // 11b. Non-English project, block already present: allowed, one PUT.
  requestLog.length = 0;
  const gateHasBlock = await statusTransition.handler({ iid: 91, to: 'issue::planned' });
  assertTrue('language-gate-has-block-ok', gateHasBlock.isError === false, JSON.stringify(gateHasBlock));
  assertEq('language-gate-has-block-exactly-one-put', requestsMatching('PUT', /\/issues\/91$/).length, 1);
  assertTrue('language-gate-has-block-now-planned', items.get(91).labels.has('issue::planned'), Array.from(items.get(91).labels).join(','));

  // 11c. English project, no block, three fallback paths: all allowed.
  process.env.MCP_GITLAB_AGENT_CONFIG = NO_AGENT_CONFIG; // absent file
  requestLog.length = 0;
  const gateEnglishNoFile = await statusTransition.handler({ iid: 96, to: 'issue::planned' });
  assertTrue('language-gate-english-no-file-ok', gateEnglishNoFile.isError === false, JSON.stringify(gateEnglishNoFile));
  assertEq('language-gate-english-no-file-exactly-one-put', requestsMatching('PUT', /\/issues\/96$/).length, 1);

  process.env.MCP_GITLAB_AGENT_CONFIG = EMPTY_KEY_AGENT_CONFIG;
  requestLog.length = 0;
  const gateEnglishEmptyKey = await statusTransition.handler({ iid: 97, to: 'issue::planned' });
  assertTrue('language-gate-english-empty-key-ok', gateEnglishEmptyKey.isError === false, JSON.stringify(gateEnglishEmptyKey));
  assertEq('language-gate-english-empty-key-exactly-one-put', requestsMatching('PUT', /\/issues\/97$/).length, 1);

  process.env.MCP_GITLAB_AGENT_CONFIG = UNRECOGNIZED_AGENT_CONFIG;
  requestLog.length = 0;
  const gateEnglishUnrecognized = await statusTransition.handler({ iid: 98, to: 'issue::planned' });
  assertTrue('language-gate-english-unrecognized-ok', gateEnglishUnrecognized.isError === false, JSON.stringify(gateEnglishUnrecognized));
  assertEq('language-gate-english-unrecognized-exactly-one-put', requestsMatching('PUT', /\/issues\/98$/).length, 1);

  // 11d. Non-English project, no block, but already PAST the entry state
  // (issue::planned) — the gate is scoped to leaving issue::backlog only;
  // it must not fire here.
  process.env.MCP_GITLAB_AGENT_CONFIG = RU_AGENT_CONFIG;
  requestLog.length = 0;
  const gatePastEntryState = await statusTransition.handler({ iid: 99, to: 'issue::resolved' });
  assertTrue('language-gate-past-entry-state-ok', gatePastEntryState.isError === false, JSON.stringify(gatePastEntryState));
  assertEq('language-gate-past-entry-state-exactly-one-put', requestsMatching('PUT', /\/issues\/99$/).length, 1);

  // 11e. Non-English project, Task's own status::* is never gated.
  requestLog.length = 0;
  const gateTaskUngated = await statusTransition.handler({ iid: 100, to: 'status::planning' });
  assertTrue('language-gate-task-ungated-ok', gateTaskUngated.isError === false, JSON.stringify(gateTaskUngated));
  assertEq('language-gate-task-ungated-exactly-one-put', requestsMatching('PUT', /\/issues\/100$/).length, 1);

  // 11f. rework r1 (#323): the two shapes the original test set missed —
  // both pin/prove tools/lib/language-config.cjs's own resolution directly
  // through the gate that consumes it.

  // Minor (self-resolved by the Reviewer): a regional English subtag
  // ("en-US") is valid token SHAPE by this file's own documented rule
  // (see its header — "pt-BR"/"zh-Hans" are cited as valid subtag
  // examples) and is unambiguously English. Before the fix this fell
  // through ENGLISH_TOKENS's exact match, resolved isEnglish:false, and
  // wrongly armed the gate on an English project; the fix compares on the
  // base subtag instead. Allowed, one PUT — same shape as 11c above.
  const EN_US_AGENT_CONFIG = path.join(workDir, 'agent-config-en-us.md');
  fs.writeFileSync(EN_US_AGENT_CONFIG, '    communication_language: en-US\n', 'utf8');
  process.env.MCP_GITLAB_AGENT_CONFIG = EN_US_AGENT_CONFIG;
  requestLog.length = 0;
  const gateEnglishRegionalSubtag = await statusTransition.handler({ iid: 101, to: 'issue::planned' });
  assertTrue(
    'language-gate-en-us-subtag-ok',
    gateEnglishRegionalSubtag.isError === false,
    JSON.stringify(gateEnglishRegionalSubtag),
  );
  assertEq('language-gate-en-us-subtag-exactly-one-put', requestsMatching('PUT', /\/issues\/101$/).length, 1);

  // Major: a plausible-looking but non-existent language token ("zz") is
  // shape-valid (LANGUAGE_TOKEN_RE accepts any 2+-letter run) and is NOT
  // English, so it is treated as "recognized non-English" and arms the
  // gate for a language that does not exist — a deliberate, documented
  // departure from manifesto.md §0's strict fallback (see
  // language-config.cjs's own header, "KNOWN, DELIBERATE DEPARTURE FROM
  // §0"), never a silent one. This pins that accepted trade-off: the call
  // is refused exactly like a real non-English project with no block
  // (11a above), not silently allowed the way §0's letter alone would
  // require. Distinguishing a real-but-unlisted language from a
  // plausible fake one needs a closed ISO-639 table this module was
  // written to avoid owning (see the same header comment) — narrowing to
  // this repository's own en/ru vocabulary was rejected instead, since
  // this file ships to every consumer via core/ and a consumer's own
  // language is legitimately anything real.
  const ZZ_AGENT_CONFIG = path.join(workDir, 'agent-config-zz.md');
  fs.writeFileSync(ZZ_AGENT_CONFIG, '    communication_language: zz\n', 'utf8');
  process.env.MCP_GITLAB_AGENT_CONFIG = ZZ_AGENT_CONFIG;
  requestLog.length = 0;
  const gatePlausibleFakeLanguage = await statusTransition.handler({ iid: 102, to: 'issue::planned' });
  assertTrue(
    'language-gate-plausible-fake-language-refused',
    gatePlausibleFakeLanguage.isError === true,
    JSON.stringify(gatePlausibleFakeLanguage),
  );
  assertTrue(
    'language-gate-plausible-fake-language-names-rule',
    /issue-intake-language-block/.test(textOf(gatePlausibleFakeLanguage)),
    textOf(gatePlausibleFakeLanguage),
  );
  assertEq('language-gate-plausible-fake-language-no-put-sent', requestsMatching('PUT', /\/issues\/102$/).length, 0);
  assertTrue(
    'language-gate-plausible-fake-language-still-backlog',
    items.get(102).labels.has('issue::backlog'),
    Array.from(items.get(102).labels).join(','),
  );

  // 11g. rework r2 (#323): the reviewer proved, with `node` against the
  // actual regex, that rework r1's own safety claim ("always a spurious
  // refusal, never a silently-skipped required block") was false for a
  // value that fails LANGUAGE_TOKEN_RE outright — it falls into the OLDER
  // "unrecognized -> English" fallback instead, and the gate never fires
  // for a genuinely non-English project. `ru_RU` (POSIX underscore locale
  // notation) is exactly that case: before this rework the regex accepted
  // only a single hyphenated subtag, so `ru_RU` failed the shape test,
  // resolved isEnglish:true, and the gate wrongly allowed the call through
  // with no block. LANGUAGE_TOKEN_RE now accepts `_` as an alternate
  // separator, so this is recognized non-English and refused exactly like
  // the plain `ru` case (11a above).
  const RU_UNDERSCORE_AGENT_CONFIG = path.join(workDir, 'agent-config-ru-underscore.md');
  fs.writeFileSync(RU_UNDERSCORE_AGENT_CONFIG, '    communication_language: ru_RU\n', 'utf8');
  process.env.MCP_GITLAB_AGENT_CONFIG = RU_UNDERSCORE_AGENT_CONFIG;
  requestLog.length = 0;
  const gateRuUnderscore = await statusTransition.handler({ iid: 103, to: 'issue::planned' });
  assertTrue(
    'language-gate-ru-underscore-refused',
    gateRuUnderscore.isError === true,
    JSON.stringify(gateRuUnderscore),
  );
  assertTrue(
    'language-gate-ru-underscore-names-rule',
    /issue-intake-language-block/.test(textOf(gateRuUnderscore)),
    textOf(gateRuUnderscore),
  );
  assertEq('language-gate-ru-underscore-no-put-sent', requestsMatching('PUT', /\/issues\/103$/).length, 0);
  assertTrue(
    'language-gate-ru-underscore-still-backlog',
    items.get(103).labels.has('issue::backlog'),
    Array.from(items.get(103).labels).join(','),
  );

  // Same defect, second real shape: `zh-Hans-CN`, a full three-part BCP-47
  // language+script+region tag. This file's own header already cited
  // `zh-Hans` (two parts) as valid shape — the region-qualified three-part
  // form is the expected next step for the same real language, not an edge
  // case. Before this rework the regex allowed at most ONE subtag group, so
  // the three-part form failed the shape test and silently fell through to
  // English, exactly the same silent-skip bug as the underscore case above.
  const ZH_HANS_CN_AGENT_CONFIG = path.join(workDir, 'agent-config-zh-hans-cn.md');
  fs.writeFileSync(ZH_HANS_CN_AGENT_CONFIG, '    communication_language: zh-Hans-CN\n', 'utf8');
  process.env.MCP_GITLAB_AGENT_CONFIG = ZH_HANS_CN_AGENT_CONFIG;
  requestLog.length = 0;
  const gateZhHansCn = await statusTransition.handler({ iid: 104, to: 'issue::planned' });
  assertTrue(
    'language-gate-zh-hans-cn-refused',
    gateZhHansCn.isError === true,
    JSON.stringify(gateZhHansCn),
  );
  assertTrue(
    'language-gate-zh-hans-cn-names-rule',
    /issue-intake-language-block/.test(textOf(gateZhHansCn)),
    textOf(gateZhHansCn),
  );
  assertEq('language-gate-zh-hans-cn-no-put-sent', requestsMatching('PUT', /\/issues\/104$/).length, 0);
  assertTrue(
    'language-gate-zh-hans-cn-still-backlog',
    items.get(104).labels.has('issue::backlog'),
    Array.from(items.get(104).labels).join(','),
  );

  // Restore the "absent" default so nothing below (there is nothing below
  // today, but a future addition should not have to remember this) is
  // affected by whichever config this section left active.
  process.env.MCP_GITLAB_AGENT_CONFIG = NO_AGENT_CONFIG;

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-status.test.sh cases passed (status_transition legal/illegal per type, single-request ' +
      'coupling for status_transition and handoff_accept, item_unblock refused on open internal dependency and ' +
      'deferred (not performed) on an external reference, item_block/item_unblock/handoff_signal happy paths, ' +
      'handoff_signal on someone else\'s Task ALLOWED by the permission layer (own-Task narrowing permanently not ' +
      'enforced, #335), structural labels refused through ' +
      'label_add/label_remove, EVERY structural family (kind::/status::/issue::/repo::/blocked/handoff::/' +
      'review::/qa::) refused through both label_add and label_remove via the one canonical source (#345), ' +
      'follow-up refused through label_add/label_remove as a provenance marker (#269), ' +
      'label_add/label_remove user-label happy paths, item_close/item_reopen single-request coupling and their ' +
      'own refusals, item_close\'s Parent-Issue Closure Sweep detection (#468): no parent produces no noise, ' +
      'a parent with another open child is left untouched and reported by name, and the last open child ' +
      'closes the parent through the same coupled transition, reused rather than reimplemented; rework r1 ' +
      '(#468): a genuine GitLab-side failure reading or closing the parent never turns the whole call into ' +
      'isError:true once the Task itself has already closed — the read failure and the close-PUT failure ' +
      '(the latter forced AFTER the child\'s own close PUT already succeeded) are reported distinctly, ' +
      'each leaving the Task\'s own closed:true intact, ' +
      'mr_label_verify happy path and add-only refusal, status_transition\'s Issue-intake ' +
      'language-block gate (#323) on both edges out of issue::backlog, allowed with a block or in an English ' +
      'project (all three fallback paths), scoped to the entry state only, and never gating a Task; rework r1 ' +
      '(#323): an en-US regional English subtag is allowed and a plausible-but-non-existent language token ' +
      '(zz) is refused, pinning language-config.cjs\'s documented departure from manifesto.md §0; rework r2 ' +
      '(#323): ru_RU (POSIX underscore locale notation) and zh-Hans-CN (three-part BCP-47 language+script+' +
      'region) are both recognized non-English and refused, pinning the widened LANGUAGE_TOKEN_RE against the ' +
      'silent-skip gap the reviewer proved against the pre-widening regex); item_unblock\'s opaque-half ' +
      'explicit-intent path (#423): the open-internal refusal is never bypassed by externalResolved/resolvedBy, ' +
      'neither argument alone does anything (rejected outright), and both together on an item with every ' +
      'internal dependency closed removes blocked AND posts a durable resolvedBy note, depends-on left untouched; ' +
      'rework r1 (#423): the explicit-intent path\'s own documented FAILURE WINDOW — the resolvedBy note posts, ' +
      'the following blocked-label PUT is then forced to fail, and the refusal names the note that already ' +
      'landed while blocked stays present; agent-core Task #567: handoff_signal\'s widened "kind" argument ' +
      '("question" adds handoff::question, one PUT, idempotent, an unrecognized kind refused before any GitLab ' +
      'call), status_transition\'s unconditional coupled removal of handoff::question on BOTH of its legitimate ' +
      'next moves (into the park, into the next dispatch), handoff_accept\'s own unconditional clear of the same ' +
      'label closing the composed case status_transition cannot reach on its own, and a bare label_remove of ' +
      'handoff::question still refused both structurally and for a non-Architect role via the permission layer; ' +
      'agent-core Task #568: handoff_signal ALSO writes one add_spent_time timelog, attributed to the calling ' +
      'role, on the "just added the label" branch only (idempotent re-signal sends neither PUT nor POST) — an ' +
      'open dispatches[] window for this role (one POST, duration carries an explicit "s" suffix), no open ' +
      'window for this role (spentTime.attempted:false, no POST, handoff still succeeds), and the POST itself ' +
      'failing (spentTime.failed:true, label still lands, nothing retried or rolled back); agent-core Task #603: ' +
      'the per-entry "timeLogged" marker — a signal backfills an earlier CLOSED unmarked window of its own role ' +
      'alongside its current open one (real started..ended duration, oldest seq first, both marked), a Task ' +
      'whose windows are all already marked makes no spend call at all, and a closed unmarked window of a ' +
      'DIFFERENT role is never a candidate; rework r2 (#603): the idempotency lock is TWO-PHASE — a ' +
      '"timeLoggedPending" reservation persisted BEFORE the add_spent_time POST, promoted to the final ' +
      '"timeLogged" marker in a SEPARATE persist call after it — so a later signal that finds a window already ' +
      'locked never re-POSTs it, it only retries the marker promotion using the lock\'s own already-known ' +
      'duration; pinned end to end on a two-window fixture where the first window\'s promotion fails (one real ' +
      'POST, processing stops before the second window), and the next signal recovers correctly: the locked ' +
      'window\'s own total POST count across BOTH signals stays at exactly one (never two — the defect a ' +
      'single-phase marker could not prevent), while the untouched second window gets its own first and only ' +
      'POST)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
