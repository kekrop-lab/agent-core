// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/logged-windows.cjs — `markLoggedWindowsAndPersist` (agent-core
 * Task #610). The Architect-side half of "the role writes its own time, the
 * Architect places the marker": `handoff-accept.cjs`'s own coupled
 * acceptance act calls this with the exact `{seq, seconds}` pairs the
 * signalling role reported logging in ITS OWN `handoff_signal` result — the
 * orchestrating session's own direct observation, never re-derived or
 * guessed here.
 *
 * WHY THE ROLE NO LONGER WRITES THIS ITSELF (superseding agent-core Task
 * #603's own design, the whole reason this Task exists): the report note is
 * always created by the Architect-only `report_open` — GitLab's Notes API
 * permits only a note's own author to edit it, so any execution role's own
 * attempt to persist a `timeLoggedPending`/`timeLogged` marker onto that
 * note is an unconditional `HTTP 403`. Measured live, twice, on this
 * project's own tracker before this Task — see this project's own
 * docs/decisions/task-close.md for the evidence. The FIX is not a smarter
 * lock: it is to stop trying to write to a note the calling identity does
 * not own. `handoff-signal.cjs`'s own `recordSpentTime` now ONLY calls
 * `add_spent_time` under the role's own PAT and reports which window(s) it
 * billed in its own tool result — it touches this report note not at all.
 * The Architect, who DOES own the note, applies the resulting marker here,
 * once, at the moment it accepts that same handoff.
 *
 * NO TWO-PHASE LOCK HERE, DELIBERATELY (unlike `close-time-backfill.cjs`'s
 * own `add_spent_time` POST, which is itself the irreversible side effect
 * needing that lock's crash protection): this function makes NO
 * `add_spent_time` call at all — GitLab was already billed by the role's own
 * `handoff_signal` call, before the Architect ever sees the result to pass
 * here. This is a pure report-bookkeeping write recording a fact that
 * already happened; if THIS write itself fails, nothing external is at risk
 * — the report simply stays unmarked for this window a little longer, and a
 * later accept (or, failing that, `close-time-backfill.cjs`'s own
 * reconciliation — see that module's own header) is what actually protects
 * GitLab's own ledger from a double bill, not this marker's own presence.
 *
 * NEVER BLOCKS THE COUPLED HANDOFF-ACCEPTANCE ACT (same doctrine as
 * `recordSpentTime`/`backfillUntrackedDispatchWindows`/`sweepAndPersistTokenSplit`
 * elsewhere in this family): every failure mode — no report, a report read
 * failure, a persist failure, a named `seq` that does not exist on this
 * report — is caught and reported back in this function's own return
 * value, never thrown, so a marker this call could not place never turns an
 * otherwise-successful `handoff_accept` into a refused one.
 *
 * A SEQ ALREADY CARRYING A MARKER, OR NAMING NO EXISTING `dispatches[]`
 * ENTRY, IS SKIPPED — never overwritten, never refused. The caller (the
 * orchestrating Architect session) is trusted to pass only what the role's
 * own result actually reported, but this function re-validates against the
 * report's own live `dispatches[]` anyway rather than taking the argument on
 * faith — the same "read the target itself" discipline this whole Task
 * exists to apply in place of the retired lock-by-note-edit design.
 *
 * `failedWindows` (agent-core Task #610 rework round 3): the SAME idea,
 * for the opposite outcome — `{seq, reason}` pairs the role's own
 * `handoff_signal` result named as ATTEMPTED but FAILED (its label landed,
 * its own `add_spent_time` POST did not). Writes `timeLogAttemptFailed`
 * (`report-schema.cjs`'s own marker, see that module's own header for the
 * full design record) in the SAME persist call as `loggedWindows` above —
 * one write, never two — so `close-time-backfill.cjs`'s own
 * `resource_label_events` reconciliation can tell "billed" apart from
 * "attempted and failed" for a window whose label event alone cannot say
 * which. Skipped, never overwritten, the identical way `loggedWindows`
 * already is: a seq already carrying ANY time-log marker of its own
 * (`timeLogged`, `timeLoggedPending`, or this same `timeLogAttemptFailed`),
 * or naming no existing `dispatches[]` entry.
 */

'use strict';

const { listNotes } = require('./notes.cjs');
const {
  findReportNote,
  isDispatchEntryTimeLogged,
  isDispatchEntryTimeLogPending,
  isDispatchEntryTimeLogAttemptFailed,
  markDispatchEntryTimeLogged,
  markDispatchEntryTimeLogAttemptFailed,
} = require('./report-schema.cjs');
const { persistReport } = require('./report-persist.cjs');

function carriesAnyTimeLogMarker(d) {
  return isDispatchEntryTimeLogged(d) || isDispatchEntryTimeLogPending(d) || isDispatchEntryTimeLogAttemptFailed(d);
}

/**
 * `loggedWindows`: an array of `{seq, seconds}` — exactly the shape the
 * signalling role's own `handoff_signal` result names for a window it
 * successfully billed. `failedWindows` (agent-core Task #610 rework round
 * 3, optional): an array of `{seq, reason}` — the same result's own
 * "attempted but the POST failed" windows; see this file's own header.
 * Returns `{attempted, marked, skipped, markedFailed, skippedFailed,
 * reason?, persistFailed?}` — NEVER throws.
 */
async function markLoggedWindowsAndPersist(client, projectId, taskIid, loggedWindows, failedWindows) {
  const requested = Array.isArray(loggedWindows) ? loggedWindows : [];
  const requestedFailed = Array.isArray(failedWindows) ? failedWindows : [];
  if (requested.length === 0 && requestedFailed.length === 0) {
    return { attempted: false, marked: [], skipped: [], markedFailed: [], skippedFailed: [] };
  }

  let notes;
  try {
    notes = await listNotes(client, projectId, taskIid);
  } catch (e) {
    return {
      attempted: false,
      marked: [],
      skipped: [],
      markedFailed: [],
      skippedFailed: [],
      reason: `could not read Task #${taskIid}'s own notes: ${e.message}`,
    };
  }

  let found;
  try {
    found = findReportNote(notes);
  } catch (e) {
    return {
      attempted: false,
      marked: [],
      skipped: [],
      markedFailed: [],
      skippedFailed: [],
      reason: `could not locate a report on Task #${taskIid}: ${e.message}`,
    };
  }
  if (!found) {
    return {
      attempted: false,
      marked: [],
      skipped: [],
      markedFailed: [],
      skippedFailed: [],
      reason: `Task #${taskIid} carries no kekrop-task-report/1 report — nothing to mark`,
    };
  }

  const dispatches = Array.isArray(found.report.dispatches) ? found.report.dispatches : [];
  const bySeq = new Map(dispatches.filter(Boolean).map((d) => [d.seq, d]));

  const marked = [];
  const skipped = [];
  const markedFailed = [];
  const skippedFailed = [];
  const nextDispatches = dispatches.map((d) => {
    if (!d) return d;
    const req = requested.find((w) => w && w.seq === d.seq);
    if (req) {
      if (carriesAnyTimeLogMarker(d)) {
        skipped.push({ seq: d.seq, reason: 'this window already carries a time-log marker — never overwritten' });
        return d;
      }
      marked.push({ seq: d.seq, seconds: req.seconds });
      return markDispatchEntryTimeLogged(d, req.seconds);
    }
    const reqFailed = requestedFailed.find((w) => w && w.seq === d.seq);
    if (reqFailed) {
      if (carriesAnyTimeLogMarker(d)) {
        skippedFailed.push({ seq: d.seq, reason: 'this window already carries a time-log marker — never overwritten' });
        return d;
      }
      markedFailed.push({ seq: d.seq, reason: reqFailed.reason || 'add_spent_time POST failed' });
      return markDispatchEntryTimeLogAttemptFailed(d, reqFailed.reason);
    }
    return d;
  });

  for (const req of requested) {
    if (req && !bySeq.has(req.seq)) {
      skipped.push({ seq: req.seq, reason: `no dispatches[] entry with seq=${req.seq} on this report` });
    }
  }
  for (const reqFailed of requestedFailed) {
    if (reqFailed && !bySeq.has(reqFailed.seq)) {
      skippedFailed.push({ seq: reqFailed.seq, reason: `no dispatches[] entry with seq=${reqFailed.seq} on this report` });
    }
  }

  if (marked.length === 0 && markedFailed.length === 0) {
    return { attempted: false, marked, skipped, markedFailed, skippedFailed };
  }

  const candidateReport = Object.assign({}, found.report, { dispatches: nextDispatches });
  try {
    const persisted = await persistReport(client, projectId, taskIid, found.note.id, candidateReport);
    if (!persisted.ok) {
      return {
        attempted: true,
        marked: [],
        skipped,
        markedFailed: [],
        skippedFailed,
        persistFailed: true,
        reason: `${persisted.rule}: ${persisted.reason}`,
      };
    }
  } catch (e) {
    return { attempted: true, marked: [], skipped, markedFailed: [], skippedFailed, persistFailed: true, reason: e.message };
  }
  return { attempted: true, marked, skipped, markedFailed, skippedFailed };
}

module.exports = { markLoggedWindowsAndPersist };
