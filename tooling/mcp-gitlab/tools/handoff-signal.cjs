/*
 * AGENT-CORE TASK #674 (Issue #671, Ask item 1) — TWO CHANGES TO THE
 * BILLING BELOW, WHICH THE ROUND-BY-ROUND ACCOUNT FURTHER DOWN DOES NOT YET
 * REFLECT. (1) A CLOSED candidate is "already billed" when a
 * `handoff::question`/`handoff::done` add BY THIS ROLE exists at or after the
 * window's `started` — no longer only inside its `[started, ended]` span: a
 * signal bills every unmarked window of its role that exists when it lands,
 * so it can land after the window it billed has closed, and the old
 * span-bounded test then billed that window a second time (measured: one
 * window, three bills). Why this evidence source, and why it is scoped to
 * the role: `tools/lib/label-event-reconcile.cjs`'s own header. The
 * still-open incremental path is unchanged. (2) A CLOSED candidate marked
 * `closeDelayed` (any cause), `autoClosed` or `finalizeUpperBound` is skipped with a recorded
 * reason (`lateClosed: true` on its `spentTime.windows[]` entry), never
 * billed at its wall-clock span — no measured active duration exists to bill
 * instead. The never-throws doctrine is untouched: both are reported in the
 * result, never thrown into the coupled handoff act.
 *
 * tools/handoff-signal.cjs — `handoff_signal` (#253, widened by #567, and
 * by agent-core Task #568). An execution role's SINGLE tracker act per
 * dispatch (workflow.md §3): ADDS exactly one of two labels to its own
 * Task, chosen by the "kind" argument — `handoff::done` ("kind": "done",
 * the default, unchanged from before #567) when the step finished, or
 * `handoff::question` ("kind": "question", #567) when the sub-session is
 * escalating an ambiguity per workflow.md §11 — never both in one call,
 * never any other label, and never a removal: this handler only ever calls
 * `patchIssue` with `addLabels`, exactly as it did before #567. This is the
 * tool `policy.cjs`'s `ROLE_TOOL_MATRIX` already names, on every execution/
 * review/QA role's own entry — this module implements exactly that tool and
 * touches no routing: the name below ("handoff_signal") matches what those
 * entries already point at verbatim, and NOTHING is added to
 * ARCHITECT_ONLY_TOOLS for it (every execution role already reaches it
 * through its own matrix entry; the Architect reaches it too, through
 * FULL_ACCESS_ROLES' blanket access, same as every other tool).
 *
 * WHY A "kind" ARGUMENT AND NOT A SECOND TOOL (#567, decided on the Task,
 * not re-litigated here): the coupled removal on the Architect's side
 * (`status_transition`/`handoff_accept`, #567) and the timelog write below
 * (#568) both hang off this same call path — a second tool would duplicate
 * both. Keeping one tool also keeps the two endings visibly one mechanism,
 * the point workflow.md §11's own text makes. Defaulting "kind" to "done"
 * keeps every call site written before #567 working unchanged — this is
 * the widened tool, not a new one.
 *
 * AGENT-ATTRIBUTED TIMELOG (#568, widened by agent-core Task #603,
 * REDESIGNED by agent-core Task #610 — read this version, not the two
 * superseded ones below the line that used to describe a role-side lock).
 * The ONLY branch this ever writes a timelog on is "just added the label"
 * (`alreadySignalled: false` below) — a repeated signal against a Task that
 * already carries the requested label sends neither the label PUT nor any
 * spend POST, so a re-run of this call (a retried dispatch, an idempotent
 * double-call) can never double-count; THIS existing check is the whole of
 * this tool's own repeat-call protection (Task #610 decision point 5 — no
 * second mechanism added beside it). The write runs under THIS PROCESS's
 * own PAT (`ctxLib.getClient()`, resolved from `MCP_GITLAB_ROLE`) — GitLab
 * attributes a timelog to the authenticated caller, so this is what makes
 * the per-person breakdown real, without an admin token or `sudo`. Gating
 * facts measured live against this GitLab CE instance under the Coder
 * role's own Developer(30) PAT (#568's own original measurement, still
 * true, re-confirmed live during Task #610): (1) a Developer(30) token CAN
 * call `add_spent_time` — no permission wall; (2) `duration` parses a bare
 * unitless number as HOURS, not seconds — an explicit trailing "s" (e.g.
 * "90s") is REQUIRED and parses as seconds; (3) the resulting system note's
 * own `author` is the calling role, never the project owner.
 *
 * agent-core Task #610 REMOVES THE REPORT-NOTE LOCK ENTIRELY — THIS IS THE
 * FIX, NOT A REFINEMENT OF THE OLD ONE. Between #603 and this Task, this
 * function durably wrote a `timeLoggedPending`/`timeLogged` marker onto the
 * Task's own report note BEFORE/AFTER every `add_spent_time` POST, via
 * `persistReport` -> `updateNote`. That note is always created by the
 * Architect-only `report_open` — GitLab's Notes API permits only a note's
 * own AUTHOR to edit it, so under any execution role's own identity that
 * `updateNote` call was an UNCONDITIONAL `HTTP 403`, measured live, twice,
 * on this project's own tracker (two alternatives were
 * considered and rejected). Because that lock write happened BEFORE the
 * `add_spent_time` POST, the 403 blocked the POST from EVER being reached —
 * no role's own time was ever actually billed under its own identity,
 * despite this file's own header, until this Task, claiming otherwise. The
 * fix withdraws the report-note write outright: this function now ONLY
 * calls `add_spent_time`, under the role's own PAT, for every `dispatches[]`
 * window belonging to THIS ROLE that does not yet carry a `timeLogged` OR
 * `timeLoggedPending` marker (a marker only the ARCHITECT can now write —
 * see `tools/lib/logged-windows.cjs` — so a marked entry here means an
 * EARLIER round of this same role was already confirmed logged at a PRIOR
 * accept) — covering both the current still-open window (`ended`
 * absent/null) and every earlier CLOSED window of this role a past signal
 * never reached, oldest-`seq`-first, exactly as #603 originally intended.
 * No lock, no pending state, no report write of any kind: this function's
 * OWN result is the only record of what it billed — see point 2 below.
 *
 * THE ARCHITECT PLACES THE MARKER, NOT THIS TOOL (Task #610 decision
 * points 2-3). This function's own result names, per window,
 * `{seq, seconds}` for everything it successfully billed — the orchestrating
 * Architect session reads that result directly (it is the one that made
 * this very tool call) and passes those same pairs to `handoff_accept`'s own
 * `loggedWindows` argument when it next accepts this Task's handoff; that
 * tool (`tools/lib/logged-windows.cjs`) writes the `timeLogged` marker onto
 * the report note it already owns.
 *
 * A MARKER WRITE IS NOT THE ONLY THING STANDING BETWEEN A CLOSED WINDOW AND
 * A DOUBLE BILL (Task #610 rework round 1, Reviewer-caught, Blocker — read
 * this paragraph before assuming the marker alone is enough). A window this
 * role already billed while OPEN (on either a "question" or a "done" signal
 * — both reach this same "just added the label" branch) can be closed
 * LATER, with a real `ended`, by a tool other than `handoff_accept` —
 * `status_transition`'s own park-resume path is the documented case
 * (`workflow.md` §11's escalation flow), and `report_append_dispatch`'s own
 * same-stage auto-close is another — with no `loggedWindows` marker ever
 * placed on it, since neither of those tools carries that argument. Without
 * a further check, THIS function's own candidate filter above (role
 * matches, no marker) cannot tell that CLOSED-but-already-billed shape apart
 * from the legitimate #603 shape (a dead dispatch that never signalled at
 * all) — and would re-bill it for a span that fully CONTAINS the one
 * already POSTed. The fix, inside the per-entry loop below: before billing
 * an already-CLOSED candidate, reconcile it against this Task's own
 * `resource_label_events` feed for a `handoff::question` OR `handoff::done`
 * add event already landing inside that window's own `[started, ended]`
 * span — the identical check, and the identical fail-safe direction on an
 * unreadable feed, `close-time-backfill.cjs` already applies at Task close
 * (shared via `tools/lib/label-event-reconcile.cjs`, not reinvented here);
 * see that module's own header for the full account, including why this
 * ALSO protects every other window a non-`handoff_accept` tool can close,
 * not only the one path that was traced. `close-time-backfill.cjs`'s own
 * reconciliation still covers the remaining residual case this one cannot
 * reach — a marker that never lands because `handoff_accept` itself is
 * never called at all before Task close (a dead orchestrating session, or a
 * terminal round `item_close` accepts instead).
 *
 * ROUND 2 THEN INTRODUCED A DIFFERENT DOUBLE-BILL, WHICH ROUND 3 CLOSES BY
 * REVERTING THE ORDERING (Reviewer-caught, Blocker). Round 2 made this
 * function's own feed read run BEFORE the handler's label PUT, so its own
 * reconciliation could never see this same call's just-added event — but
 * left that label PUT itself unwrapped: if it failed AFTER a successful
 * bill here, the whole call threw, the caller never learned billing had
 * happened, the label never landed, and the only sane response — retry —
 * found no label event to reconcile against and billed the SAME window a
 * second time. Round 3 reverts to the ORIGINAL order (label PUT first, this
 * function second, in the handler below) — a double bill on retry cannot
 * happen by construction any more, because a retry sees the label already
 * present (`alreadySignalled`, in the handler) and never reaches this
 * function again for that same call at all. That reintroduces round 2's own
 * original problem (this function's own read would otherwise see its own
 * just-added label event) — round 3's own fix for THAT part, described next,
 * is SUPERSEDED by round 4 below; read it for history only.
 *
 * ROUND 3's OWN FIX (SUPERSEDED BY ROUND 4 — kept for history, not deleted): solved the "read now sees its own
 * just-added event" problem with a TIMESTAMP boundary, `entryMs` — the
 * handler's own local `Date.now()`, read before the label PUT — filtering
 * every fetched label-event timestamp to `< entryMs` before ever reconciling
 * against it. This was an UNSTATED, UNMEASURED cross-process clock-sync
 * assumption: `entryMs` is this MCP server's own process clock, compared
 * directly against `created_at` on GitLab's OWN `resource_label_events` feed
 * — a DIFFERENT process, and for `tooling/mcp-gitlab/**`'s own consumers
 * (this module is vendored, not local to this one project), very possibly a
 * different machine too. On THIS instance GitLab runs on localhost, so the
 * two clocks are trivially identical and the bug never manifested — but
 * nothing in the code or the (round 3) documentation ever named or checked
 * that condition. If the calling host's local clock ran even slightly AHEAD
 * of GitLab's own (more than the label PUT's own round trip — tens of
 * milliseconds is enough), this call's OWN just-created label event could
 * read as `created_at < entryMs` — i.e. as an EARLIER signal — corrupting
 * exactly the still-open path's `latestLabelEventSince` lookup and silently
 * billing near-zero for that window. Caught at review, escalated, and
 * replaced by round 4 (below) rather than tuned with a safety margin: a
 * margin only widens the window in which a first-ever signal's own event
 * ties with the boundary and reads as "unconfirmed", trading one silent
 * failure mode for another rather than removing the clock dependency.
 *
 * ROUND 4 REMOVES THE CLOCK COMPARISON ENTIRELY, RATHER THAN TUNING IT
 * (agent-core Task #610, user-approved rework round 4, second round granted
 * beyond the cap). No two clocks are ever compared any more: the handler now
 * fetches this Task's own `resource_label_events` feed via
 * `fetchLabelAddTimestamps` ONCE, BEFORE its own label PUT — see the
 * handler's own comment at that call site — and passes the resulting
 * snapshot straight into this function as `reconcileTimestamps`, a plain
 * value, no longer fetched by this function itself. Because the snapshot is
 * taken before this call has made ANY GitLab mutation, "an earlier signal"
 * now means "present in a set read before this call changed anything" — a
 * set-membership fact, decided entirely by which events GitLab's own feed
 * already contained at read time, with no timestamp arithmetic and no
 * assumption that any two clocks agree. This call's own soon-to-be-added
 * label event cannot possibly appear in a snapshot taken before it exists,
 * so it is excluded by construction, not by a boundary that could tie or be
 * crossed the wrong way. Billing still happens strictly AFTER the label PUT
 * lands (round 3's own guarantee, unchanged verbatim — see the handler's own
 * comment at its `wi.patchIssue` call site): a label PUT failure still means
 * nothing was billed, and a retry still finds `alreadySignalled` and never
 * reaches this function again for that same call.
 *
 * THE SHORTFALL THIS REORDERING ACCEPTS, AND HOW IT IS RECOVERED (Task
 * #610's own decision point 3, closed by this SAME round): with the label
 * now landing before the bill is even attempted, a bill that fails leaves a
 * window with a genuine label-add event but NO successful POST behind it —
 * exactly the shape `close-time-backfill.cjs`'s own reconciliation (and
 * this function's OWN closed-candidate reconciliation, above) would
 * otherwise read as "already billed" and leave `unconfirmed` forever, a
 * real loss rather than the accepted, recoverable under-count this design
 * trades for safety elsewhere. This function names such a window in its own
 * result as `failedWindows` (`{seq, reason}`, mirroring `loggedWindows`
 * exactly) — the orchestrating Architect session passes that straight
 * through to `handoff_accept`'s OWN new `failedWindows` argument, which
 * writes `report-schema.cjs`'s new `timeLogAttemptFailed` marker (never
 * `timeLogged` — nothing was actually billed) for it. That marker is what
 * lets both reconciliation call sites tell "this label event proves a bill
 * landed" apart from "this label event landed, but its own bill attempt
 * failed", and bill the latter as the Architect's own marked fallback
 * instead of leaving it lost. See `report-schema.cjs`'s own header for the
 * marker's full design record.
 *
 * THE STILL-OPEN CASE FACES THE IDENTICAL HAZARD, REACHABLE THROUGH
 * ALREADY-DOCUMENTED BEHAVIOUR (Task #610 rework round 2, Reviewer-caught,
 * Blocker). Round 1's own comment on this file asserted "the still-open
 * window can never have been billed before ... this is necessarily its
 * first signal" — that assumption is precisely what this path breaks, and
 * the fix corrects the ASSUMPTION, not merely the comment that stated it.
 * `workflow.md` §11 lets the Architect dispatch a role onward WITHOUT
 * parking at all when a question turns out not to name a genuine ambiguity
 * — no `status_transition` call happens, so the entry never closes — and
 * that same document's own round-loop section states plainly that nothing
 * FORCES the second `report_append_dispatch` call that would open a fresh
 * entry for a continuing round of the SAME stage (an accepted, NAMED cost
 * of that design, not a bug). Composed: a role can signal `"question"`
 * (billing the still-open entry once, from `started`), keep working the
 * identical stage under the identical still-open entry, and later signal
 * `"done"` — which finds that SAME entry still open, still unmarked, and
 * would otherwise re-bill the WHOLE span from `started` again, doubling the
 * interval already POSTed. No misbehaviour, no undocumented deviation —
 * two already-documented behaviours composing. The fix, inside the
 * per-entry loop below: before billing a still-OPEN candidate, look for the
 * LATEST prior `handoff::question`/`handoff::done` add by this same role at
 * or after `started` (`tools/lib/label-event-reconcile.cjs`'s own
 * `latestLabelEventSince`) and, if one exists, bill ONLY the INCREMENT since
 * that instant — never the whole span from `started` again, and never
 * marked `unconfirmed` the way the closed case is: see that shared module's
 * own header for why the two cases deliberately take different answers, and
 * for the accepted trade this incremental choice takes on (an earlier POST
 * that itself silently failed loses its own slice permanently, rather than
 * ever risking a double bill — the same conservative direction this whole
 * design already takes everywhere else). ROUND 4 (superseding round 3's own
 * `entryMs` clock boundary — see "ROUND 3's OWN FIX (SUPERSEDED..." above):
 * this reconciliation's own read now runs BEFORE this call's own label is
 * added — the handler fetches the snapshot first, then adds the label, then
 * calls this function with that already-fetched snapshot — so this call's
 * own event categorically cannot appear in it; no timestamp boundary of any
 * kind is needed to exclude it.
 *
 * NO CRASH-WINDOW ANALYSIS NEEDED HERE ANY MORE (superseding #603 rework
 * r2's own two-phase-lock design, which existed ONLY to protect the
 * report-note write this Task removes): a POST that itself fails is caught
 * and reported per-window (`failed: true`, see below) — there is no lock to
 * corrupt or leave half-promoted, because there is no lock.
 *
 * ADDITIVITY IS CORRECT AND UNTOUCHED (#603, restating #568's own stance):
 * `add_spent_time` summing across calls is exactly what lets several rounds
 * of one role accumulate honestly — this tool never works around it. What
 * a `timeLogged` marker (now Architect-written) forbids is calling it TWICE
 * for the SAME window, never calling it once per DISTINCT window.
 *
 * SUB-PROBLEMS, decided on the Task and not re-litigated here: (a) no
 * report at all, or no unmarked window for this role — the handoff still
 * succeeds, `spentTime.attempted` comes back `false` naming why, and NO
 * spend call is ever made; (b) an `add_spent_time` call that itself fails —
 * caught HERE, never allowed to propagate through `asToolResult`'s own
 * GitlabRequestError handling, which would turn the WHOLE call (label
 * already added) into a refused result — the label stays, the loss is
 * named in that window's own `spentTime.windows[].error` instead of
 * silently dropped, nothing is retried or rolled back, and processing
 * continues to the NEXT candidate window.
 *
 * FINAL STATE, #335 (this paragraph used to claim, then correct itself
 * twice — first at #334 rework r1, now here — a claim about
 * `narrowHandoffOwnTaskOnly`; that function no longer exists at all, deleted
 * outright by #335 rather than left defined-but-unwired): "own Task only"
 * has no live GitLab-side fact this server could ever verify a call
 * against — unlike `mr_thread_resolve`'s own-thread-only rule (#335 wired
 * THAT one in for real, see `policy.cjs`'s comment where
 * `narrowHandoffOwnTaskOnly` used to live for the full reasoning) — so this
 * permission layer enforces only that the CALLING ROLE may invoke
 * `handoff_signal` at all, never that the named `taskIid` is the caller's
 * own — this handler is called with WHATEVER `taskIid` the caller supplies,
 * targeting ANY Task. "Own Task only" is enforced solely by the acting
 * role's own discipline (its contract's "add handoff::done to your own Task"), backed by
 * the Architect's own `handoff_accept` review before ever advancing status —
 * not by this tool or the layer in front of it, and not because nobody
 * built that yet: there is nothing here for the server to check the claim
 * against.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  isDispatchEntryTimeLogged,
  isDispatchEntryTimeLogPending,
  isDispatchEntryTimeLogAttemptFailed,
} = require('./lib/report-schema.cjs');
// agent-core Task #610 rework round 1 (Reviewer-caught, Blocker): the SAME
// resource_label_events reconciliation close-time-backfill.cjs already
// performs, shared via tools/lib/label-event-reconcile.cjs rather than a
// second scheme — see recordSpentTime()'s own doc comment below.
const {
  fetchLabelAddEvents,
  hasSignalByRoleSince,
  configuredUsernameForRole,
  latestLabelEventSince,
} = require('./lib/label-event-reconcile.cjs');
// agent-core Task #674: a window closed late is skipped, never billed at its
// wall-clock span — the same predicate close-time-backfill.cjs uses.
const { lateCloseReason } = require('./lib/window-usability.cjs');
// agent-core Task #602: every report-touching call also sweeps dispatches[]'s
// own all-null entries — see tools/lib/token-split-resolve.cjs's own header
// for the full design record, and `sweepAndPersistTokenSplit()`'s own doc
// comment for why THIS tool (unlike the other four sweep call sites) needs
// the read-then-persist wrapper rather than calling `resolveTokenSplit`
// directly: it has no report object in hand for any other reason. Runs
// AFTER recordSpentTime() below (this file's own handler) — the two are
// independent concerns (timelog markers vs. token-split fields) that never
// touch the same report field, sequenced rather than interleaved, each
// doing its own fresh read so neither ever operates on stale data.
const { sweepAndPersistTokenSplit } = require('./lib/token-split-resolve.cjs');

// The two signals this tool can add, keyed by "kind" (#567). No entry here
// is ever a target of `removeLabels` anywhere in this file — see header.
const HANDOFF_LABEL_BY_KIND = {
  done: 'handoff::done',
  question: 'handoff::question',
};
// Named to avoid the "DEFAULT_*"-prefixed naming convention
// scripts/check-default-output-paths.cjs treats as significant — this is a
// plain fallback VALUE for the "kind" argument, never a file/output path,
// and its own quoted RHS was a false positive there (rework round 1, #567).
const FALLBACK_KIND = 'done';
// MCP-STAT-22: asked in the result, not in a role text — the notes are written while the history is still cached.
const NOTES_REQUEST =
  'End your final message with your notes of this round: what you decided and why, and what you tried and dropped, ' +
  'in a few lines. Write no notes when there is nothing. They are allowed after a status line your contract fixes.';

/**
 * #568, widened by agent-core Task #603, redesigned by agent-core Task #610
 * (rework rounds 1 & 2 add the reconciliation described below): attempts to
 * write one `add_spent_time` timelog PER UNMARKED `dispatches[]` window
 * belonging to `role` (this process's own PAT) on Task `taskIid` — the
 * still-open window plus every earlier CLOSED window this role's own past
 * signal never reached — see this file's own header for the full design
 * record (no report-note write of any kind, the Architect places the
 * marker separately, additivity). EVERY candidate, open or closed, is first
 * reconciled against `resource_label_events` (`tools/lib/label-event-
 * reconcile.cjs`, shared with `close-time-backfill.cjs`) for a prior
 * `handoff::question`/`handoff::done` signal of this same role: an
 * already-CLOSED candidate is left unconfirmed (never re-billed) when one is
 * found inside its own `[started, ended]` span, or when the feed cannot be
 * read (round 1 — see this file's own header, "A MARKER WRITE IS NOT THE
 * ONLY THING..."); a still-OPEN candidate is billed only from the LATEST
 * such prior signal forward, never re-billing the whole span from `started`
 * again, or left unconfirmed when the feed cannot be read (round 2 — see
 * this file's own header, "THE STILL-OPEN CASE FACES..."). `reconcileTimestamps`
 * (agent-core Task #610 rework round 4 — superseding an earlier `entryMs`
 * parameter, see this file's own header, "ROUND 4 REMOVES THE CLOCK
 * COMPARISON...") is that reconciliation data, ALREADY FETCHED by the caller
 * — `null` when the feed could not be read, else the array of ISO
 * timestamp strings `fetchLabelAddTimestamps` returned. CALLER CONTRACT:
 * this value MUST have been fetched before the caller's own current label
 * was added — see the handler's own call site comment — so that this call's
 * own soon-to-be-added label event cannot possibly be among them; this
 * function no longer performs that fetch itself, nor does it accept or
 * derive any clock value to filter timestamps by. NEVER THROWS: every
 * failure mode (no report, no unmarked window, an unparseable timestamp, or
 * the GitLab spend write itself failing) is caught and reported back as a
 * plain object, so a metric this role could not measure never turns an
 * otherwise-successful handoff signal into a refused call.
 */
async function recordSpentTime(client, projectId, taskIid, role, reconcileEvents) {
  // Task #674: the snapshot now carries each row's acting user
  // (`fetchLabelAddEvents`); the still-open path below only ever needs the
  // timestamps, the closed path needs the whole role-scoped event.
  const reconcileTimestamps = reconcileEvents === null ? null : reconcileEvents.map((e) => e.createdAt);
  let notes;
  try {
    notes = await listNotes(client, projectId, taskIid);
  } catch (e) {
    return { attempted: false, reason: `could not read Task #${taskIid}'s own notes: ${e.message}` };
  }

  let found;
  try {
    found = findReportNote(notes);
  } catch (e) {
    return { attempted: false, reason: `could not locate a report on Task #${taskIid}: ${e.message}` };
  }
  if (!found) {
    return { attempted: false, reason: `Task #${taskIid} carries no kekrop-task-report/1 report — nothing to time` };
  }

  // A window already marked (`timeLogged`) or in-flight (`timeLoggedPending`
  // — an ARCHITECT-only state now, see `tools/lib/logged-windows.cjs`; never
  // written by this file any more) is never a candidate: an earlier round of
  // THIS SAME role was already confirmed logged at a prior `handoff_accept`.
  // Only THIS role's own entries: another role's window is never a
  // candidate here, GitLab would attribute the timelog to the wrong
  // identity (this file's own header).
  const dispatches = Array.isArray(found.report.dispatches) ? found.report.dispatches : [];
  const candidates = dispatches
    .filter((d) => d && d.role === role && !isDispatchEntryTimeLogged(d) && !isDispatchEntryTimeLogPending(d))
    .slice()
    .sort((a, b) => a.seq - b.seq);
  if (candidates.length === 0) {
    return {
      attempted: false,
      reason: `no unmarked dispatches[] window for role "${role}" on Task #${taskIid} — every window is either already time-logged or belongs to another role`,
    };
  }

  const windows = [];

  // agent-core Task #610 rework rounds 1, 2, 3 & 4 — RECONCILIATION against
  // this Task's own resource_label_events feed, for EVERY candidate, open
  // or closed alike (round 1 covered only the closed case; round 2 closes
  // the still-open one too — see this file's own header, "A MARKER
  // WRITE...", for the closed case's own trace, and "THE STILL-OPEN
  // CASE..." below for why the open one needed the identical treatment).
  //
  // ROUND 4 (superseding round 3's own `entryMs` clock boundary — see this
  // file's own header, "ROUND 4 REMOVES THE CLOCK COMPARISON..."):
  // `reconcileTimestamps` is no longer fetched here at all — it arrives as
  // this function's own `reconcileTimestamps` PARAMETER, already fetched by
  // the handler BEFORE this call's own label was ever added (see the
  // handler's own comment at its `fetchLabelAddTimestamps` call site). Its
  // own just-added event therefore cannot possibly be among these
  // timestamps, by construction — no timestamp filtering of any kind is
  // needed or performed here any more.
  for (const entry of candidates) {
    const isOpen = entry.ended === null || entry.ended === undefined;
    const startedMs = Date.parse(entry.started);
    if (Number.isNaN(startedMs)) {
      windows.push({
        seq: entry.seq,
        backfilled: !isOpen,
        attempted: false,
        reason: `"started" (${JSON.stringify(entry.started)}) is not a parseable timestamp`,
      });
      continue;
    }

    let endMs = Date.now();
    // `billFromMs` is what actually gets POSTed as the span's own start —
    // ordinarily `startedMs`, UNLESS the still-open reconciliation below
    // finds this same role already billed part of this window once before.
    let billFromMs = startedMs;
    let incremental = false;

    if (!isOpen) {
      endMs = Date.parse(entry.ended);
      if (Number.isNaN(endMs)) {
        windows.push({
          seq: entry.seq,
          backfilled: true,
          attempted: false,
          reason: `"ended" (${JSON.stringify(entry.ended)}) is not a parseable timestamp`,
        });
        continue;
      }
      // agent-core Task #674: a window closed LATE (closeDelayed, any cause, autoClosed or finalizeUpperBound, REP-TIME-13)
      // is never billed at its wall-clock span — skipped
      // with a recorded reason, the same mechanism close-time-backfill.cjs
      // uses (`lateCloseReason`, window-usability.cjs). Checked before the
      // reconciliation below: whether or not it was ever billed, this role's
      // own signal must not bill that span.
      const lateReason = lateCloseReason(entry);
      if (lateReason !== null) {
        windows.push({
          seq: entry.seq,
          backfilled: true,
          attempted: false,
          lateClosed: true,
          reason: `${lateReason} — not billed at its wall-clock span (no measured active duration exists to bill instead)`,
        });
        continue;
      }
      // ROUND 3: an entry the Architect already marked
      // "timeLogAttemptFailed" (report-schema.cjs — via handoff_accept's
      // own "failedWindows" argument, sourced from a PAST signal's own
      // handoff_signal result) is direct, measured proof no bill ever
      // landed for it, even though its own label event genuinely exists —
      // the label now goes first, so a failed POST still leaves a real
      // label-add event behind. Skip the label-event check below entirely
      // for such an entry: it is billed exactly like any other fresh
      // closed candidate, never left "unconfirmed" a second time over.
      if (!isDispatchEntryTimeLogAttemptFailed(entry)) {
        // CLOSED reconciliation (rework round 1): a "question" or "done"
        // add by this same role already landing inside [started, ended] is
        // direct evidence this window already had its one chance to bill
        // itself before it closed — e.g. via `status_transition`'s own
        // park-resume, or `report_append_dispatch`'s own same-stage
        // auto-close, neither of which places a "timeLogged" marker. Never
        // re-billed, whether a match is found or the feed itself cannot be
        // read (this file's own header, "A MARKER WRITE...").
        if (reconcileTimestamps === null) {
          windows.push({
            seq: entry.seq,
            backfilled: true,
            attempted: false,
            unconfirmed: true,
            reason:
              'could not read this Task\'s own resource_label_events feed to reconcile against a possible ' +
              'earlier signal of this same role already having billed this window ' +
              '(first reconcile pass) — not re-billed without that confirmation; its time stays exactly as already recorded ' +
              'rather than risking a double count',
          });
          continue;
        }
        // Task #674: at-or-after `started`, NO upper bound, scoped to this
        // role — a signal that billed this window can have landed after it
        // closed (the #164 triple bill), and `endMs` is therefore no longer
        // part of the test. See label-event-reconcile.cjs's own header.
        if (hasSignalByRoleSince(reconcileEvents, startedMs, configuredUsernameForRole(role))) {
          windows.push({
            seq: entry.seq,
            backfilled: true,
            attempted: false,
            unconfirmed: true,
            reason:
              'a handoff::question or handoff::done signal from this same role already landed at or after this ' +
              'window\'s start, with no upper bound on how late it landed — an ' +
              'earlier signal already had its one chance to bill this window itself, however late it landed; ' +
              'not billed again to avoid a double count, even though no "timeLogged" marker was ever placed for ' +
              'it (the round that closed this window was not accepted via handoff_accept)',
          });
          continue;
        }
      }
    } else {
      // STILL-OPEN reconciliation (rework round 2, Reviewer-caught, Blocker
      // — see this file's own header for the full trace this closes):
      // `core/workflow.md` §11 lets the Architect dispatch a role onward
      // WITHOUT parking when a question turns out not to be a genuine
      // ambiguity, and that same document's own round-loop section admits
      // nothing forces the second `report_append_dispatch` call that would
      // open a fresh entry for a continuing round of the same stage —
      // composed, a role can signal "question" (billing this SAME entry
      // once already, from `started`), keep working the identical stage
      // under the identical still-open entry, and later signal "done",
      // which would otherwise re-bill the WHOLE span from `started` again.
      // The fix bills only the INCREMENT since the LATEST such prior
      // signal, never marks the window unconfirmed the way the closed case
      // does — see `tools/lib/label-event-reconcile.cjs`'s own header for
      // why the two cases deliberately do NOT share the same answer, and
      // the accepted trade this incremental choice takes on. On an
      // unreadable feed, this window is left unconfirmed rather than
      // guessed safe — the conservative direction this whole mechanism
      // already takes elsewhere: never bill twice, accept possibly billing
      // less.
      if (reconcileTimestamps === null) {
        windows.push({
          seq: entry.seq,
          backfilled: false,
          attempted: false,
          unconfirmed: true,
          reason:
            'could not read this Task\'s own resource_label_events feed to reconcile against a possible ' +
            'earlier signal of this same role already having billed part of this still-open window ' +
            '(still-open window pass) — not billed without that confirmation; its time stays ' +
            'exactly as already recorded rather than risking a double count',
        });
        continue;
      }
      const lastSignalMs = latestLabelEventSince(reconcileTimestamps, startedMs);
      if (lastSignalMs !== null) {
        billFromMs = lastSignalMs;
        incremental = true;
      }
    }

    // Whole seconds, floored at 1 — GitLab's own duration parser reads a
    // bare unitless number as HOURS, never seconds, so the "s" suffix below
    // is never optional (this file's own header).
    const seconds = Math.max(1, Math.round((endMs - billFromMs) / 1000));
    const summary =
      `${role} ${entry.kind} round (dispatches[seq=${entry.seq}]), Task #${taskIid}` +
      (isOpen ? (incremental ? ' (incremental)' : '') : ' (backfilled)');

    // The ONLY write this function makes any more (agent-core Task #610):
    // no report-note lock before it, no marker after it — the report note
    // belongs to the Architect, not to this role, and is never touched here.
    try {
      const res = await client.rest({
        method: 'POST',
        path: `/projects/${projectId}/issues/${taskIid}/add_spent_time`,
        body: { duration: `${seconds}s`, summary },
      });
      const totalTimeSpent = res.json && res.json.total_time_spent;
      windows.push(
        Object.assign(
          { seq: entry.seq, backfilled: !isOpen, attempted: true, seconds, totalTimeSpent, logged: true },
          incremental ? { incremental: true } : {},
        ),
      );
    } catch (e) {
      // Sub-problem (b): nothing landed for THIS window — nothing to revert
      // either, since nothing was ever written before this POST. Reported
      // here, never retried automatically; a later signal (a redispatch of
      // this same role) will see this window still unmarked and try again.
      windows.push(
        Object.assign(
          { seq: entry.seq, backfilled: !isOpen, attempted: true, seconds, failed: true, error: e.message },
          incremental ? { incremental: true } : {},
        ),
      );
    }
  }

  // "attempted" reflects whether a spend POST was genuinely TRIED for at
  // least one window — a candidate skipped for an unparseable timestamp
  // never reaches the POST, so a call whose only candidate(s) are all
  // unparseable must not read as "a spend call was made" (mirrors #568's
  // own single-window "attempted:false, reason: ..." shape for that case).
  const anyAttempted = windows.some((w) => w.attempted === true);
  if (!anyAttempted) {
    return {
      attempted: false,
      windows,
      reason: windows.map((w) => `seq=${w.seq}: ${w.reason}`).join('; '),
    };
  }
  const anyFailed = windows.some((w) => w.failed);
  const errors = windows.map((w) => w.error).filter(Boolean);
  // `loggedWindows`: exactly the `{seq, seconds}` shape `handoff_accept`'s
  // own `loggedWindows` argument expects — the orchestrating Architect
  // session reads this straight off this call's own result and passes it
  // through unchanged at the next accept (agent-core Task #610, decision
  // points 2-3). Only genuinely successful windows are named here — a
  // `failed` one logged nothing and must never be marked as if it had.
  const loggedWindowsForAccept = windows.filter((w) => w.logged === true).map((w) => ({ seq: w.seq, seconds: w.seconds }));
  // `failedWindows` (agent-core Task #610 rework round 3): exactly the
  // `{seq, reason}` shape `handoff_accept`'s own new `failedWindows`
  // argument expects — a window whose label already landed (this call
  // added it before ever attempting to bill) but whose own `add_spent_time`
  // POST failed. Passed straight through the same way `loggedWindows` is,
  // so the Architect can mark `timeLogAttemptFailed` for it — see
  // `report-schema.cjs`'s own header for why that marker exists at all.
  const failedWindowsForAccept = windows
    .filter((w) => w.failed === true)
    .map((w) => ({ seq: w.seq, reason: w.error || 'add_spent_time POST failed' }));
  return Object.assign(
    {
      attempted: true,
      windows,
      failed: anyFailed,
      loggedWindows: loggedWindowsForAccept,
      failedWindows: failedWindowsForAccept,
    },
    errors.length > 0 ? { error: errors.join('; ') } : {},
  );
}

module.exports = {
  name: 'handoff_signal',
  description:
    'Before signalling "done", report proof of work in your final message: the gate command\'s result line, ' +
    'the MR iid, the pipeline id and status, plus anything the project demands — never just "it works"; ' +
    'with no standing gate, run the oracle the Task names, or state that none exists. Never end your turn ' +
    'with a background process you started still running. On ambiguity signal "question", mutate nothing ' +
    'else, and return the question in your final message. ' +
    "An execution role's single tracker act per dispatch: ADDS handoff::done (\"kind\": \"done\", the default) " +
    'or handoff::question ("kind": "question", escalating an ambiguity) to your own Task — never removes a ' +
    'label, never touches any other label, never both in one call. Target only your own Task: the server does ' +
    'not enforce that, so the discipline is yours. Idempotent: a Task that already carries the requested label ' +
    'succeeds with no further write. ' +
    "When the label is newly added the call also bills this role's own not-yet-billed dispatch windows as " +
    'spent time (never another role\'s) and resolves token splits that have become measurable. Neither can ' +
    'refuse or undo the signal: the result reports each window under "spentTime.windows[]" (logged, failed, ' +
    'unconfirmed or skipped, with the reason) and the token-split resolution under "tokenSplitSweep", and ' +
    '"nextSteps" says what to hand to the Architect\'s handoff_accept.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: {
        type: 'integer',
        description:
          "The session's own Task — the only legal target, but NOT enforced by this server: target any " +
          'other Task and the call still succeeds. Never call this with any taskIid other than your own.',
      },
      kind: {
        type: 'string',
        enum: ['done', 'question'],
        description:
          'Which end-of-dispatch signal to add: "done" (the default — the role finished its step) or ' +
          '"question" (the role is escalating an ambiguity per workflow.md §11 — its ONE tracker act for an ' +
          'escalation, mirroring "done" for a finished step). Never call this twice for the same round with two ' +
          'different kinds.',
      },
    },
    required: ['taskIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.taskIid) || a.taskIid <= 0) {
      return ctxLib.refusedResult('handoff_signal requires a positive integer "taskIid"');
    }

    let kind = FALLBACK_KIND;
    if (a.kind !== undefined) {
      if (typeof a.kind !== 'string' || !Object.prototype.hasOwnProperty.call(HANDOFF_LABEL_BY_KIND, a.kind)) {
        return ctxLib.refusedResult(
          `handoff_signal "kind" must be one of ${JSON.stringify(Object.keys(HANDOFF_LABEL_BY_KIND))}, got: ` +
            JSON.stringify(a.kind),
        );
      }
      kind = a.kind;
    }
    const label = HANDOFF_LABEL_BY_KIND[kind];

    return ctxLib.asToolResult(async () => {
      const { role } = ctxLib.resolveContext();
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.taskIid);
      if (!node) return ctxLib.refusedResult(`work item #${a.taskIid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task') {
        return ctxLib.refusedResult(`#${a.taskIid} is a "${typeName}", not a Task — ${label} is a Task-only signal`);
      }

      const { labelTitles } = wi.parseWidgets(node);
      if (labelTitles.includes(label)) {
        return ctxLib.textResult({ iid: a.taskIid, kind, label, alreadySignalled: true, notesRequest: NOTES_REQUEST });
      }

      // agent-core Task #610 rework round 4 (superseding round 3's own
      // `entryMs` clock-comparison boundary — see this file's own header,
      // "ROUND 4 REMOVES THE CLOCK COMPARISON..."): snapshot this Task's own
      // resource_label_events feed BEFORE this call's own label is ever
      // added. "An earlier signal" then means "present in a set read before
      // this call changed anything" — a plain set-membership fact, with no
      // clock of any kind, local or GitLab's own, ever compared. This call's
      // own about-to-be-added label event cannot possibly be in a snapshot
      // taken before it exists, so it is excluded by construction, not by a
      // timestamp boundary that two unsynchronized clocks could straddle
      // the wrong way (the defect this round fixes — see the header for the
      // full account). `fetchLabelAddTimestamps` never throws — an
      // unreadable feed returns `null` here, exactly as before, and
      // `recordSpentTime` already treats `null` conservatively (leaves the
      // affected window(s) `unconfirmed`, never assumes it is safe to bill)
      // — so this read can never block, or cause a refusal of, the label
      // add that follows it.
      const reconcileEvents = await fetchLabelAddEvents(client, projectId, a.taskIid, [
        'handoff::question',
        'handoff::done',
      ]);
      // Round 3's own guarantee, UNCHANGED verbatim by this round: the label
      // PUT still runs first, billing still runs second. A label-PUT
      // failure still means nothing was billed (`recordSpentTime` below is
      // never reached), and the natural retry still finds `alreadySignalled`
      // above and never reaches `recordSpentTime` again for that same call
      // — a double bill on retry still cannot happen by construction. See
      // this file's own header for the full account of why this ordering
      // itself is untouched by this round.
      await wi.patchIssue(client, projectId, a.taskIid, { addLabels: [label] });
      // #568: only on THIS branch — see this file's own header for why a
      // repeated signal (the branch above) can never double-count. Wrapped
      // in its own try/catch as a defensive measure so a metric write can
      // never turn an otherwise-successful signal into a refused call, even
      // though `recordSpentTime` already promises never to throw on its
      // own.
      let spentTime;
      try {
        spentTime = await recordSpentTime(client, projectId, a.taskIid, role, reconcileEvents);
      } catch (e) {
        spentTime = { attempted: false, reason: `recordSpentTime crashed unexpectedly: ${e.message}` };
      }
      // agent-core Task #602: same "just added the label" branch only — a
      // repeated/idempotent signal makes no extra report read/write either,
      // mirroring #568's own doctrine immediately above. Never blocks or
      // fails this call — see sweepAndPersistTokenSplit()'s own doc comment.
      const tokenSplitSweep = await sweepAndPersistTokenSplit(client, projectId, a.taskIid);
      // Outcome-bound guidance lives here, in the result, rather than in the tool description: the report note is
      // Architect-owned, so only the Architect's handoff_accept can mark the windows this call billed (or failed
      // to bill), and it needs exactly these two lists, unmodified.
      const nextSteps = [];
      const logged = spentTime && Array.isArray(spentTime.loggedWindows) ? spentTime.loggedWindows : [];
      const failedWins = spentTime && Array.isArray(spentTime.failedWindows) ? spentTime.failedWindows : [];
      if (logged.length > 0 || failedWins.length > 0) {
        nextSteps.push(
          'Tell the orchestrating Architect session to pass spentTime.loggedWindows as "loggedWindows" and ' +
            'spentTime.failedWindows as "failedWindows", unmodified, to handoff_accept: this role cannot write the ' +
            'report note, so only that call can mark these windows as billed (or as a failed bill attempt, which ' +
            'close-time billing then retries).',
        );
      }
      return ctxLib.textResult({
        iid: a.taskIid,
        kind,
        label,
        alreadySignalled: false,
        spentTime,
        tokenSplitSweep,
        nextSteps,
        notesRequest: NOTES_REQUEST,
      });
    });
  },
};
