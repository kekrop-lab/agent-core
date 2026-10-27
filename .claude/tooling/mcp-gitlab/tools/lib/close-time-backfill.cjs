// VENDORED from agent-core@v2.17.0 — do not edit here; open a task in agent-core
/*
 * AGENT-CORE TASK #674 (Issue #671, Ask item 1) — READ THIS BEFORE THE
 * PARAGRAPHS BELOW, WHICH IT NARROWS. Two changes, both measured at a
 * consumer (one window billed three times; another billed 29.6 h of
 * wall-clock for under 30 minutes of work):
 *   1. NO RE-BILLING. A window is "already billed" when it carries a
 *      `timeLogged` marker OR a `handoff::question`/`handoff::done` add by
 *      its own role exists at or after its `started` (no upper bound — the
 *      signal that billed it can land after the window closed). The
 *      evidence source and why it was chosen over the alternatives:
 *      `label-event-reconcile.cjs`'s own header, "AGENT-CORE TASK #674".
 *   2. NO WALL-CLOCK BILLING OF LATE-CLOSED WINDOWS. A window marked
 *      `closeDelayed` (any cause), `autoClosed` or `finalizeUpperBound` is skipped with a recorded
 *      reason (`lateClosed: true` in the returned `windows[]`, via
 *      `window-usability.cjs`'s `lateCloseReason`) — extending the
 *      guessed-bound skip, not a parallel mechanism. No measured
 *      active-duration source exists, so "skip" was chosen over "bill a
 *      shorter span" (decided on the Task). This NARROWS "WHAT ACTUALLY
 *      REMAINS CANDIDATE" below: a round-boundary auto-close (`autoClosed`
 *      without `finalizeUpperBound`) used to be this module's target case and
 *      is now skipped too; what remains is a window closed by an explicit,
 *      undelayed `report_patch_dispatch` close whose role never signalled.
 *
 * tools/lib/close-time-backfill.cjs — `backfillUntrackedDispatchWindows`
 * (agent-core Task #604). Covers the one hole agent-core Task #603's own
 * `handoff-signal.cjs` backfill cannot reach: a role whose LAST dispatch on
 * a Task died and was never re-dispatched. #603's own recovery only ever
 * runs on a LATER signal from the SAME role — when there is no later
 * signal, ever, the window stays untimed forever unless something else
 * writes it.
 *
 * WHO WRITES IT, AND WHY THAT IS CORRECT (the owner's own acceptance
 * clarification, recorded on this Task, restated here because it is the
 * reason this module exists at all): at Task close, `report_finalize`
 * (Architect-only) calls this function itself, as a side effect of the
 * call the Architect already makes to close the Task — never a step an
 * agent or a human has to remember to run separately. GitLab attributes an
 * `add_spent_time` timelog to the AUTHENTICATED CALLER, and this process's
 * own client, at this call site, already IS the Architect's own identity
 * (`report_finalize` is Architect-only — there is no other identity this
 * code could even be running under). The window's OWN `role` — the role
 * that actually did the work — is never lost: it stays exactly where it
 * already lives, on the `dispatches[]` entry itself, and is named again,
 * in plain words, in the `add_spent_time` call's own SHORT `summary`
 * (`buildSummary()` below, Task #609) — so the Task's TOTAL `timeSpent`
 * becomes correct while GitLab's own per-person breakdown is wrong for
 * this one entry. **The explanation of WHY it is wrong — why this window
 * is billed under the Architect's identity rather than the real executing
 * role's — is deliberately NOT in that `summary` (Task #609: GitLab's own
 * 255-character `timelogs.summary` limit cannot hold the paragraph this
 * header just gave, and never could — see `buildSummary()`'s own doc
 * comment). That reasoning lives here, in this header, and in the report
 * itself, which already records the real role per window; a GitLab reader
 * who wants the full account reads one of those two, not the timelog.**
 * Deliberately NOT reached by spawning that role's own sub-session for a
 * single HTTP call — see this Task's own English body for why that was
 * rejected on cost and on self-reference (such a dispatch is itself a
 * dispatch needing its own timed entry, unboundedly).
 *
 * REUSES #603's OWN TWO-PHASE `timeLoggedPending`/`timeLogged` LOCK
 * VERBATIM — `report-schema.cjs`'s `lockDispatchEntryTimeLogPending`/
 * `markDispatchEntryTimeLogged`/`clearDispatchEntryTimeLogPending`/
 * `isDispatchEntryTimeLogPending`/`isDispatchEntryTimeLogged`. This Task
 * adds NO second mechanism: the marker means exactly the same thing
 * whether the window was ever billed by its own role's later signal or by
 * this close-time backfill under the Architect's key — a later reader can
 * never double-bill a window either way, by construction (`report-schema.cjs`'s
 * own header carries the full two-phase design record; not restated here).
 *
 * CANDIDACY, DELIBERATELY WIDER THAN #603's OWN ROLE FILTER, BUT NARROWER
 * THAN "HAS AN ended" (Reviewer-caught, MR !646 round 1 — the actual bug
 * this fixed, not merely a hardening pass). Every `role`, not just one —
 * this runs once, at close, over the WHOLE report, not per signalling role
 * — but a window is a candidate ONLY when `tools/lib/window-usability.cjs`'s
 * `isUsableWindow` says it is genuinely MEASURABLE: both `started`/`ended`
 * present, AND `ended` is not a GUESSED bound (`report-schema.cjs`'s
 * `isGuessedBoundEntry` — `finalizeUpperBound: true`, or the legacy
 * zero-length `autoClosed` shape). "Has an `ended` value" is NOT the same
 * question: `report_finalize` deliberately tolerates a still-open
 * `dispatches[]` window rather than refusing (its own `sweepOpenDispatchWindows`
 * sweep), so it can be called while a round is genuinely still in progress
 * — the swept entry then carries a real `ended` timestamp that is nothing
 * more than "the instant `report_finalize` happened to run", NOT a
 * confirmed handoff. Billing that guess under the Architect's own key would
 * violate this Task's own acceptance point 2 outright: the Architect's key
 * is for a CONFIRMED dead end, and a guessed bound confirms nothing. Such a
 * window is therefore never backfilled — its time stays honestly UNWRITTEN,
 * and that fact is recorded (never silently dropped) in the returned
 * `windows[]` (`guessedBound: true`), the same "under-write with a visible
 * reason, never silently over-write" direction this whole family is
 * required to fail in.
 *
 * WHAT ACTUALLY REMAINS CANDIDATE, THEN: a window a REAL round-boundary
 * auto-close already gave a genuine, confirmed `ended` (`tools/lib/round-
 * boundary.cjs` — the next round genuinely started at that instant, whether
 * or not that next round belongs to the SAME role), whose own role's later
 * `handoff_signal` never arrives — because a DIFFERENT role took over for
 * every remaining round, so #603's own role-scoped filter in
 * `handoff-signal.cjs` never gets a later call from the original role to
 * recover it. That is this module's actual target case, not "the Task's
 * very last dispatch, never followed by anything" — a window with no next
 * round at all has no real measurement to bill under ANY identity, and this
 * module correctly leaves it unwritten rather than guess one.
 *
 * A `timeLoggedPending` lock with no `timeLogged` (a prior close attempt
 * that locked a window, then crashed or was interrupted before promoting
 * it) is ALWAYS a recovery candidate regardless of the usability re-check
 * above — it was already vetted as usable the moment it was first locked
 * (by this same rule, or by `handoff-signal.cjs`'s own #603 path), and its
 * own `add_spent_time` POST may already have landed; recovered the same way
 * #603's own recovery path does — retry ONLY the promotion, using the
 * lock's own already-known `seconds`, never a second `add_spent_time` POST.
 * A Task with nothing unmarked-and-usable makes no call at all.
 *
 * NEVER THROWS. Every failure mode (an unparseable timestamp pair, the
 * GitLab spend write itself failing, the lock/marker persist itself
 * failing) is caught and reported back per-window in the returned
 * `windows[]`, exactly the shape `handoff-signal.cjs`'s own
 * `recordSpentTime` already uses for the same reasons — a metric this call
 * could not measure must never turn an otherwise-successful finalize into
 * a refused one.
 *
 * RECONCILIATION AGAINST GITLAB'S OWN LABEL-EVENT HISTORY, ADDED BY
 * agent-core Task #610, TO CLOSE THAT TASK'S OWN "KNOWN HOLE" (its own
 * acceptance text, decided by the user 2026-09-12). Task #610 makes the
 * ROLE bill its own time directly (`handoff-signal.cjs`'s own
 * `recordSpentTime`) and moves the "already logged" MARKER to a separate
 * write the Architect makes at `handoff_accept` time
 * (`tools/lib/logged-windows.cjs`). That marker-write is NOT guaranteed to
 * ever happen for a given round: the orchestrating session can die before
 * ever calling `handoff_accept`, or the Task's own TERMINAL round is
 * accepted by `item_close` instead (which sweeps `handoff::done` but writes
 * no time-log marker at all — see that tool's own header). Before this
 * Task, an unmarked-but-CLOSED window reaching this function was safely
 * assumed never billed, because the role's own billing attempt always
 * failed (the 403 this whole Task exists to fix) — that assumption no
 * longer holds once the role's own billing genuinely succeeds: an unmarked
 * window here can now mean EITHER "never billed by anyone" (the original
 * #603 target case this function must keep recovering) OR "billed by its
 * own role, marker just never landed" (Task #610's own new hole) — and
 * blindly billing every unmarked window again would double-count the
 * second case.
 *
 * MEASURED, NOT GUESSED (per this Task's own instruction: "decide how to
 * close it by MEASURING what is actually available to you"). This
 * repository's own live measurement (Task #610's own park question/answer
 * on this Task) already established that GitLab's REST Notes surface never
 * exposes a `add_spent_time` call's own `summary` text — the system note
 * it creates reads only "added Xm Ys of time spent at <timestamp>" — so
 * there is no way to ask GitLab directly "was THIS specific window already
 * billed". What GitLab DOES expose, and what this function already has a
 * client for, is the exact same `resource_label_events` feed
 * `handoff-accept.cjs`'s own `fetchHandoffSignalTimestamp` already reads:
 * an immutable record of every `handoff::done` add/remove, with real
 * timestamps. `handoff-signal.cjs`'s own `recordSpentTime` ALWAYS attempts
 * its own billing in the same call that adds `handoff::done` (before this
 * function ever runs, since it runs at Task close) — so a `handoff::done`
 * "add" event landing INSIDE a window's own `[started, ended]` span is
 * strong, directly measured evidence that the window's own role already
 * had its one chance to bill itself. This function therefore checks that
 * feed, ONCE per call (not once per window), before treating a fresh,
 * otherwise-usable candidate as safe to backfill:
 *   - an "add" event found inside `[started, ended]` -> the window is
 *     marked `unconfirmed: true` in the returned `windows[]` and is NEVER
 *     billed here — this is the DECIDED ANSWER to this Task's own "mark
 *     unconfirmed and do not silently add" alternative, chosen over
 *     "reconcile against a computed total" because the latter would still
 *     have to GUESS at a per-window figure GitLab itself never exposes
 *     (the measured finding above) rather than checking a fact GitLab
 *     actually records.
 *   - no matching event, and the feed itself was READABLE -> unchanged,
 *     genuinely safe to backfill (the original #603 case: the round died
 *     before ever adding `handoff::done` at all, so its role never had a
 *     chance to bill itself).
 *   - the feed itself could not be read at all -> every fresh candidate
 *     THIS CALL would otherwise have billed is instead marked
 *     `unconfirmed: true` (feed unreadable, not merely "no match found") —
 *     the identical "never silently over-count" direction this whole
 *     module's own two-phase lock already accepts an under-count to
 *     preserve (see the header above): with no way to confirm safety, the
 *     honest answer is to leave the window unwritten and visible, not to
 *     guess it is safe.
 * This never regresses the ORIGINAL #603 case (a role's dispatch that died
 * before ever signalling at all): such a round never added `handoff::done`
 * inside its own window, so the reconciliation check finds nothing there
 * and this function backfills it exactly as it always did.
 *
 * EXTRACTED INTO `tools/lib/label-event-reconcile.cjs` AT REWORK ROUND 1
 * (Reviewer-caught, Blocker): the feed read and the interval test above are
 * no longer local to this file — `handoff-signal.cjs`'s own backfill loop
 * needed the IDENTICAL check (a different Reviewer-found gap this same round
 * closes), so both callers now share one primitive rather than risking two
 * copies drifting apart. See that shared module's own header for the full
 * account of the gap this closed and why only the label name(s) checked
 * differ between the two callers.
 *
 * REWORK ROUND 3 (Reviewer-caught, Blocker) — A LABEL EVENT ALONE STOPPED
 * BEING PROOF OF A SUCCESSFUL BILL. `handoff-signal.cjs` reverted its own
 * call order back to label-first, POST-second (see that file's own header
 * for the retry-double-bill defect this closes): under that order, a POST
 * that fails still leaves a genuine label-add event behind, inside the very
 * span this function's own `hasLabelEventWithin` check reads as "already
 * billed". Left alone, that would make this function's own conservative
 * `unconfirmed` outcome PERMANENT for a window GitLab was never actually
 * billed for — a real loss, not the accepted, recoverable under-count this
 * design otherwise trades for safety. The fix: `report-schema.cjs`'s new
 * `timeLogAttemptFailed` marker (written only by `handoff_accept`, from the
 * same role-reported result `loggedWindows` already comes from) is direct,
 * measured proof the label event does NOT mean "billed" for that specific
 * entry — see this file's own reconciliation loop below (checked BEFORE the
 * label-event test) and that marker's own header for the full record.
 */

'use strict';

const {
  isDispatchEntryTimeLogged,
  isDispatchEntryTimeLogPending,
  isDispatchEntryTimeLogAttemptFailed,
  lockDispatchEntryTimeLogPending,
  clearDispatchEntryTimeLogPending,
  markDispatchEntryTimeLogged,
  isGuessedBoundEntry,
} = require('./report-schema.cjs');
const { isUsableWindow, lateCloseReason } = require('./window-usability.cjs');
const { persistReport } = require('./report-persist.cjs');
// agent-core Task #610 rework round 1: the label-event reconciliation
// primitive is now SHARED with handoff-signal.cjs's own backfill loop — see
// that module's own header for the Reviewer finding this extraction closes.
// Task #674 widens it from "handoff::done" alone to both signal labels (a
// question signal bills its windows too) and to a role-scoped, upper-
// unbounded check — see that module's own header.
const { fetchLabelAddEvents, hasSignalByRoleSince, configuredUsernameForRole } = require('./label-event-reconcile.cjs');

const HANDOFF_SIGNAL_LABELS = ['handoff::question', 'handoff::done'];

/**
 * The `add_spent_time` summary for a window this module writes — Task #609:
 * SHORT, by decision, not a blind truncation of the original sentence.
 * GitLab's own `timelogs.summary` column caps at 255 characters and the
 * original fixed-shape sentence here ran to roughly 330-350 depending on
 * `entry.role`/`entry.kind`/`entry.seq`/`taskIid` — comfortably over on
 * EVERY call, for every window, since this module was first written
 * (confirmed on Task #609: even with every substitution emptied out, the
 * fixed prose alone already runs to 311 characters, already past the
 * 255-character limit before a single real value is substituted in — no
 * input could ever have fit). This function now writes only what the
 * format wants: the REAL executing role, the
 * dispatch `kind`, the `dispatches[]` `seq`, the Task iid, and a marker
 * that the entry was backfilled at close — never the WHY (why this window
 * is billed under the Architect's own identity instead). That explanation
 * is not merely dropped: it lives in this module's own header comment
 * above, and in the report itself, which already records the real role per
 * window — see the header's own "WHO WRITES IT, AND WHY THAT IS CORRECT"
 * paragraph for the full account. A GitLab reader who wants that account
 * reads one of those two; the timelog is not the place for a paragraph.
 */
function buildSummary(entry, taskIid) {
  return `${entry.role} ${entry.kind} round (dispatches[seq=${entry.seq}]), Task #${taskIid} (backfilled at close)`;
}

/**
 * Walks `report.dispatches`, writes an `add_spent_time` timelog for every
 * genuinely MEASURABLE window still carrying no `timeLogged` marker (any
 * role — see this file's own header for exactly what "measurable" excludes
 * and why), and persists the `timeLoggedPending`/`timeLogged` marker for
 * each one. Returns `{dispatches, attempted, windows, backfilledSeqs}`:
 * `dispatches` is the (possibly updated) array to use going forward — the
 * caller's own in-memory `report.dispatches` is NEVER mutated in place
 * before a write actually lands, same discipline as `report-schema.cjs`'s
 * own `sweepOpenDispatchWindows`. `windows[]` also records a genuinely
 * CLOSED-but-GUESSED-bound window that was deliberately skipped
 * (`guessedBound: true`) — never silently dropped.
 */
// Names WHY a guessed-bound window is skipped; a clock-step-back clamp
// (Task #869) is its own cause, never the legacy autoClosed shape.
function guessedBoundLabel(d) {
  if (d.finalizeUpperBound === true) return 'finalizeUpperBound';
  if (d.clockStepBackMs !== undefined && d.clockStepBackMs !== null) return 'clock-step-back clamp (clockStepBackMs)';
  return 'legacy zero-length autoClosed';
}

async function backfillUntrackedDispatchWindows(client, projectId, taskIid, report, noteId) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  const windows = [];

  // Candidacy — see this file's own header ("CANDIDACY..."). A locked
  // (`timeLoggedPending`) entry is always a candidate regardless (RECOVERY
  // below); a fresh entry needs `isUsableWindow`; anything else that is
  // closed-but-guessed is recorded, never attempted.
  const candidates = [];
  for (const d of dispatches) {
    if (!d || isDispatchEntryTimeLogged(d)) continue;
    if (isDispatchEntryTimeLogPending(d)) {
      candidates.push(d);
      continue;
    }
    if (d.ended !== undefined && d.ended !== null && isGuessedBoundEntry(d)) {
      windows.push({
        seq: d.seq,
        role: d.role,
        attempted: false,
        guessedBound: true,
        reason:
          `this window's own "ended" is a GUESSED upper bound (${guessedBoundLabel(d)}), ` +
          'never a confirmed handoff — not backfilled under the Architect\'s own identity; its time stays honestly unwritten',
      });
      continue;
    }
    // agent-core Task #674: a window closed LATE (closeDelayed, any cause, autoClosed or finalizeUpperBound)
    // is skipped with a recorded reason — extending the
    // guessed-bound skip above rather than building a parallel mechanism.
    // Checked AFTER the pending lock (a locked window was already billed
    // once; recovery only promotes the marker) and after the guessed-bound
    // check (that reason is the more specific one for its own shape).
    const lateReason = lateCloseReason(d);
    if (lateReason !== null) {
      windows.push({
        seq: d.seq,
        role: d.role,
        attempted: false,
        lateClosed: true,
        reason: `${lateReason} — not backfilled at its wall-clock span; its time stays honestly unwritten (no measured active duration exists to bill instead)`,
      });
      continue;
    }
    if (isUsableWindow(d)) candidates.push(d);
    // A window with no "ended" at all here (still genuinely open) is not
    // this function's concern — report_finalize's own sweep, run before
    // this call, is what closes it; it is simply not present here.
  }
  candidates.sort((a, b) => a.seq - b.seq);

  // agent-core Task #610 — RECONCILIATION (this file's own header,
  // "RECONCILIATION AGAINST GITLAB'S OWN LABEL-EVENT HISTORY..."). Only the
  // FRESH candidates need this check — a `timeLoggedPending` entry is the
  // Architect's OWN prior lock, unambiguous, never something a role could
  // have touched, so the RECOVERY path below is completely unaffected.
  const freshCandidates = candidates.filter((d) => !isDispatchEntryTimeLogPending(d));
  if (freshCandidates.length > 0) {
    // Task #674: both signal labels, and the acting user of each row — a
    // role's `handoff::question` bills its windows exactly like a `done`
    // does, and the evidence is scoped to the window's own role (see
    // label-event-reconcile.cjs's own header for why).
    const signalEvents = await fetchLabelAddEvents(client, projectId, taskIid, HANDOFF_SIGNAL_LABELS);
    const reconciled = [];
    for (const d of candidates) {
      if (isDispatchEntryTimeLogPending(d)) {
        reconciled.push(d);
        continue;
      }
      // agent-core Task #610 rework round 3: an entry the Architect already
      // marked "timeLogAttemptFailed" (via handoff_accept's own
      // "failedWindows" argument, itself sourced from the role's own
      // handoff_signal result) is DIRECT, measured proof no bill ever
      // landed for it, even though its own label event genuinely exists —
      // handoff-signal.cjs reverted to adding its label BEFORE attempting
      // to bill, so a failed POST still leaves a real label-add event
      // behind. Without this marker, the check below would read that event
      // as "already billed" and leave the window "unconfirmed" forever —
      // exactly the shortfall this round exists to close. Skip the
      // label-event check entirely for such an entry and let it fall
      // straight through to the ordinary FRESH billing path below.
      if (isDispatchEntryTimeLogAttemptFailed(d)) {
        reconciled.push(d);
        continue;
      }
      const startedMs = Date.parse(d.started);
      const endedMs = Date.parse(d.ended);
      // An unparseable pair is left as a candidate here — the FRESH path's
      // own existing timestamp check below already reports it clearly; this
      // reconciliation step only ever REMOVES a candidate, never invents a
      // new refusal reason for one.
      if (Number.isNaN(startedMs) || Number.isNaN(endedMs)) {
        reconciled.push(d);
        continue;
      }
      if (signalEvents === null) {
        // The feed itself could not be read — no way to confirm safety, so
        // this window is left unwritten and visible rather than guessed
        // safe (this file's own header).
        windows.push({
          seq: d.seq,
          role: d.role,
          attempted: false,
          unconfirmed: true,
          reason:
            'could not read this Task\'s own resource_label_events feed to reconcile against a possible prior ' +
            'role-side add_spent_time call — not backfilled without that confirmation; ' +
            'its time stays honestly unwritten rather than risking a double count',
        });
        continue;
      }
      // Task #674: at-or-after `started`, NO upper bound, scoped to this
      // window's own role — a billing signal can land after the window it
      // billed already closed (the #164 triple bill), and another role's
      // signal never billed this role's window.
      if (hasSignalByRoleSince(signalEvents, startedMs, configuredUsernameForRole(d.role))) {
        windows.push({
          seq: d.seq,
          role: d.role,
          attempted: false,
          unconfirmed: true,
          reason:
            'a handoff::question or handoff::done signal by this window\'s own role landed at or after the ' +
            'window\'s start, with no upper bound on how late it landed — that role\'s ' +
            'handoff_signal call already had its one chance to bill this window itself, however late it landed; ' +
            'not backfilled again to avoid a double count, even though no "timeLogged" marker was ever placed ' +
            'for it (the Architect never got to accept this round\'s handoff before the Task closed)',
        });
        continue;
      }
      reconciled.push(d);
    }
    candidates.length = 0;
    candidates.push(...reconciled);
  }

  if (candidates.length === 0) {
    return { dispatches, attempted: false, windows, backfilledSeqs: [] };
  }

  let current = report;

  // Same "persist THIS one step, keep every earlier step's own already-
  // durable write intact" helper as handoff-signal.cjs's own recordSpentTime
  // — never resend the whole candidate set, only the entry this step
  // touched, layered onto the latest successfully-persisted state.
  async function persistEntry(updatedEntry) {
    const nextDispatches = current.dispatches.map((d) => (d.seq === updatedEntry.seq ? updatedEntry : d));
    const candidateReport = Object.assign({}, current, { dispatches: nextDispatches });
    try {
      const persisted = await persistReport(client, projectId, taskIid, noteId, candidateReport);
      if (persisted.ok) current = candidateReport;
      return persisted;
    } catch (e) {
      return { ok: false, reason: e.message };
    }
  }

  for (const entry of candidates) {
    // RECOVERY PATH: already locked by an earlier, interrupted close
    // attempt — its own add_spent_time POST may already have landed; never
    // re-POST, only retry the promotion, using the lock's own known seconds.
    if (isDispatchEntryTimeLogPending(entry)) {
      const seconds = entry.timeLoggedPending.seconds;
      const promoted = markDispatchEntryTimeLogged(entry, seconds);
      const persisted = await persistEntry(promoted);
      if (!persisted.ok) {
        windows.push({
          seq: entry.seq,
          role: entry.role,
          attempted: true,
          recoveredFromLock: true,
          seconds,
          marked: false,
          markerWriteFailed: true,
          error:
            'this window was already locked (timeLoggedPending) by an earlier close attempt, proving its ' +
            `add_spent_time already landed — retrying ONLY the marker persist (never a new POST): ${persisted.reason || 'unknown error'}. ` +
            'It stays locked for a later close attempt to retry the same way; no further window is attempted this call.',
        });
        break;
      }
      windows.push({ seq: entry.seq, role: entry.role, attempted: true, recoveredFromLock: true, seconds, marked: true });
      continue;
    }

    // FRESH PATH — the window is closed (candidate filter above), so it is
    // measured by its own real started..ended span, never "now": unlike
    // #603's own still-open-window case, there is no "now" left to measure
    // against by the time a Task is being closed.
    const startedMs = Date.parse(entry.started);
    const endedMs = Date.parse(entry.ended);
    if (Number.isNaN(startedMs) || Number.isNaN(endedMs)) {
      windows.push({
        seq: entry.seq,
        role: entry.role,
        attempted: false,
        reason: `"started"/"ended" is not a parseable timestamp pair (started=${JSON.stringify(entry.started)}, ended=${JSON.stringify(entry.ended)})`,
      });
      continue;
    }
    // Whole seconds, floored at 1 — same GitLab duration-parser fact #603's
    // own header records (a bare unitless number parses as HOURS, never
    // seconds): the "s" suffix below is never optional.
    const seconds = Math.max(1, Math.round((endedMs - startedMs) / 1000));
    const summary = buildSummary(entry, taskIid);

    // Step 1: durably write the pre-POST reservation — its own failure is
    // fully safe, nothing external has happened yet.
    const locked = lockDispatchEntryTimeLogPending(entry, seconds);
    const lockPersisted = await persistEntry(locked);
    if (!lockPersisted.ok) {
      windows.push({
        seq: entry.seq,
        role: entry.role,
        attempted: false,
        reason: `could not persist the pre-POST lock: ${lockPersisted.reason || 'unknown error'} — no add_spent_time call was made; safe to retry at the next close attempt`,
      });
      continue;
    }

    let totalTimeSpent;
    try {
      const res = await client.rest({
        method: 'POST',
        path: `/projects/${projectId}/issues/${taskIid}/add_spent_time`,
        body: { duration: `${seconds}s`, summary },
      });
      totalTimeSpent = res.json && res.json.total_time_spent;
    } catch (e) {
      // Nothing landed for THIS window — best-effort revert the lock so it
      // returns to being a clean, safe-to-retry candidate. See
      // report-schema.cjs's own header for the one case (the revert ALSO
      // failing) this cannot resolve.
      const reverted = await persistEntry(clearDispatchEntryTimeLogPending(locked));
      windows.push({
        seq: entry.seq,
        role: entry.role,
        attempted: true,
        seconds,
        failed: true,
        error: e.message,
        lockReverted: reverted.ok === true,
      });
      if (!reverted.ok) break;
      continue;
    }

    // Step 2: the POST landed — promote the lock to the final marker, in a
    // SEPARATE persist call from step 1 above.
    const promoted = markDispatchEntryTimeLogged(locked, seconds);
    const promotePersisted = await persistEntry(promoted);
    if (!promotePersisted.ok) {
      windows.push({
        seq: entry.seq,
        role: entry.role,
        attempted: true,
        seconds,
        totalTimeSpent,
        marked: false,
        markerWriteFailed: true,
        error:
          `add_spent_time landed (totalTimeSpent=${JSON.stringify(totalTimeSpent)}) and the pre-POST lock is durably ` +
          `recorded, but promoting it to the final marker failed: ${promotePersisted.reason || 'unknown error'} — a later ` +
          'close attempt will see this window still locked and retry ONLY the promotion, never a second add_spent_time ' +
          'call; no further window is attempted this call.',
      });
      break;
    }
    windows.push({ seq: entry.seq, role: entry.role, attempted: true, seconds, totalTimeSpent, summary, marked: true });
  }

  const backfilledSeqs = windows.filter((w) => w.marked === true).map((w) => w.seq);
  return {
    dispatches: current.dispatches,
    attempted: windows.some((w) => w.attempted === true),
    windows,
    backfilledSeqs,
  };
}

// buildSummary is exported for its own direct oracle
// (tests/mcp-gitlab-close-time-backfill-summary.test.sh, Task #609) — the
// pure function is the whole surface with logic of its own to prove here,
// the same split tests/mcp-gitlab-report-mining.test.sh's own header draws
// for its module's pure functions vs. the async sweep around them.
module.exports = { backfillUntrackedDispatchWindows, buildSummary };
