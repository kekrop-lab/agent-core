// VENDORED from agent-core@v2.4.0 — do not edit here; open a task in agent-core
/*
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
 * in plain words, in the `add_spent_time` call's own `summary` — so the
 * Task's TOTAL `timeSpent` becomes correct while GitLab's own per-person
 * breakdown is wrong for this one entry, and the truth of who really did
 * the work lives in that `summary` and in the report, not in GitLab's own
 * attribution. Deliberately NOT reached by spawning that role's own
 * sub-session for a single HTTP call — see this Task's own English body
 * for why that was rejected on cost and on self-reference (such a dispatch
 * is itself a dispatch needing its own timed entry, unboundedly).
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
 */

'use strict';

const {
  isDispatchEntryTimeLogged,
  isDispatchEntryTimeLogPending,
  lockDispatchEntryTimeLogPending,
  clearDispatchEntryTimeLogPending,
  markDispatchEntryTimeLogged,
  isGuessedBoundEntry,
} = require('./report-schema.cjs');
const { isUsableWindow } = require('./window-usability.cjs');
const { persistReport } = require('./report-persist.cjs');

/**
 * The `add_spent_time` summary for a window this module writes — names the
 * REAL executing role and states plainly why the entry is attributed to
 * the Architect instead, so a GitLab reader looking at the timelog itself
 * (not only the report) sees the trade rather than a silently wrong
 * per-person breakdown.
 */
function buildSummary(entry, taskIid) {
  return (
    `${entry.role} ${entry.kind} round (dispatches[seq=${entry.seq}]), Task #${taskIid} (backfilled at close) — ` +
    `logged under the Architect's own identity because this window was already confirmed closed but ${entry.role}'s ` +
    "own handoff never signalled it, and the Task is closing with no later chance for it to; the real executing " +
    'role is recorded here and in the report itself.'
  );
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
    if (isDispatchEntryTimeLogPending(d) || isUsableWindow(d)) {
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
          `this window's own "ended" is a GUESSED upper bound (${d.finalizeUpperBound === true ? 'finalizeUpperBound' : 'legacy zero-length autoClosed'}), ` +
          'never a confirmed handoff — not backfilled under the Architect\'s own identity; its time stays honestly unwritten',
      });
    }
    // A window with no "ended" at all here (still genuinely open) is not
    // this function's concern — report_finalize's own sweep, run before
    // this call, is what closes it; it is simply not present here.
  }
  candidates.sort((a, b) => a.seq - b.seq);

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

module.exports = { backfillUntrackedDispatchWindows };
