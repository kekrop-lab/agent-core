// VENDORED from agent-core@v2.35.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/window-usability.cjs — the ONE shared definition of whether a
 * `dispatches[]` entry's own `started`/`ended` window is a legitimate
 * token-mining target under mine-dispatch-tokens.cjs's half-open
 * `[started_N, started_{N+1})` partition rule (agent-core Task #545 rework
 * round 1, extracted out of `tooling/backfill-dispatch-tokens.cjs`, its
 * original and only prior home, Task #469 round 3's own "Usable window").
 *
 * WHY THIS EXTRACTION HAPPENED. Before this Task, `backfill-dispatch-
 * tokens.cjs` was the only caller of this predicate, and its own zero-length
 * `autoClosed`-window exclusion was the reason `tooling/apply-measured-
 * token-splits.cjs` (Task #542, written months later) never re-derived it —
 * that script had no notion of an unusable window AT ALL, so it sent every
 * `dispatches[]` entry into the windows-file as an ordinary, unmarked
 * (implicitly `excluded: false`) bucketing target. Under the half-open
 * BOUNDARY RULE (`ended` is never the upper cut — a window owns every
 * message from its own `started` onward until the NEXT window's `started`),
 * a zero-length window sent this way still absorbs every trailing message
 * of its own (role, kind) partition, and the LAST such window in a report
 * absorbs everything to the end of the transcript. Measured directly against
 * this project's own 15-mixed-report population (Issue #537's residual):
 * seven zero-length `autoClosed` entries — #450 seq6, #451 seq5, #454 seq8,
 * #456 seq4, #457 seq6, #458 seq4, #463 seq2, every one of them a
 * `report_finalize`-time sweep of a dispatch round left open, an HONEST
 * zero-length window that never ran a sub-agent process at all — each came
 * back from a dry run with a real, non-zero, entirely PLAUSIBLE-LOOKING
 * token count once `apply-measured-token-splits.cjs` was pointed at the
 * SAME local transcripts. That is exactly the "plausible-but-wrong-number"
 * defect class `backfill-dispatch-tokens.cjs`'s own header already
 * documents fixing once, for itself, in round 3 of Task #469 — reproduced
 * here in a SECOND caller for the identical reason: nobody had a single
 * place to ask "is this window even real" before writing to it.
 *
 * THE RULE ITSELF (unchanged from `backfill-dispatch-tokens.cjs`'s own
 * pre-extraction `isUsableWindow`, byte-for-byte): a window is usable when
 * BOTH `started` and `ended` are present, AND it is not a zero-length
 * `autoClosed` window (`ended === started` together with `autoClosed ===
 * true`). The `autoClosed === true` guard is deliberate, not an oversight —
 * see the header note below on why a coincidental zero-length window
 * WITHOUT that marker is not treated the same way.
 *
 * WHY THE `autoClosed === true` GUARD, RATHER THAN "ANY zero-length
 * window": `sweepOpenDispatchWindows` (`tools/lib/report-schema.cjs`) is
 * the ONE code path that can ever produce `ended === started` on a report
 * this repository writes today — it sets `ended` equal to the already-
 * recorded `started` and marks the entry `autoClosed: true` in the SAME
 * write, by construction. A window with neither marker present is outside
 * that one known-honest path entirely, and this predicate does not
 * generalize beyond what it can actually verify — see `report-schema.cjs`'s
 * own `sweepOpenDispatchWindows` for the write side of this same fact.
 *
 * REUSE OVER RE-DERIVATION. Every caller of this predicate MUST call this
 * function rather than re-deriving the check inline — that duplication is
 * the exact defect this file exists to close. The two batch scripts that
 * once shared it (removed by Task #799) both required this
 * module rather than defining their own copy, so a future change to the
 * rule (or a future third caller) has exactly one place to look, and the
 * two existing callers can never silently drift apart on this question
 * again the way they already once did.
 *
 * EXTENDED (agent-core Task #558): `sweepOpenDispatchWindows`
 * (`tools/lib/report-schema.cjs`) no longer writes a zero-length window at
 * finalize time — it writes a real, non-zero `ended` (this server's own
 * clock at finalize time) marked `finalizeUpperBound: true`, precisely
 * because that value is a GUESSED UPPER BOUND, not a measured end, and is
 * therefore exactly as unsafe a token-mining boundary as the old
 * zero-length shape was (worse, even: under the half-open partition rule
 * this file's own header describes, a guessed-too-late bound absorbs every
 * message up to that guess, not merely zero of them). A window
 * `autoCloseOpenWindowsForNewRound` closes (also `autoClosed: true`, but
 * NEVER `finalizeUpperBound`) is a REAL measurement — the next round
 * genuinely started at that instant — and stays usable here, unchanged.
 *
 * SHARED PREDICATE (agent-core Task #558 rework r1, Reviewer-caught): the
 * "is this a guessed bound" test itself — BOTH the current
 * `finalizeUpperBound: true` shape and the legacy `autoClosed: true` +
 * `ended === started` shape — now lives ONCE, in `tools/lib/report-schema.cjs`'s
 * `isGuessedBoundEntry`, reused here rather than re-derived inline. Two
 * OTHER readers of this same fact (`report-schema.cjs`'s own
 * `validateFinalizedCompleteness`, `report-mining.cjs`'s
 * `mineReviewQaRounds`) each carried their own independent copy of this
 * check and drifted from THIS module — the one that had it right — in the
 * very commit that introduced `finalizeUpperBound`: both moved to
 * `finalizeUpperBound !== true` alone and silently stopped excluding the
 * legacy shape, reinterpreting an already-finalized report's stored
 * history. This module's own copy is retired in favour of the shared one
 * for the identical reason `isUsableWindow` already gives `backfill-
 * dispatch-tokens.cjs`/`apply-measured-token-splits.cjs`: one place to
 * look, so the three readers can never drift apart on this question again.
 *
 * RE-DERIVED FOR agent-core Task #569 — WHAT STILL MUST BE EXCLUDED, AND
 * WHY THE POPULATION SHRINKS RATHER THAN THE RULE. `handoff-accept.cjs` now
 * reads the exact instant a Task's `handoff::done` signal landed (GitLab's
 * own `resource_label_events` record) and hands it to
 * `autoCloseOpenWindowsForNewRound` as the `ended` it stamps, in place of
 * this server's own clock at whatever moment the Architect got around to
 * calling this tool. This does NOT change what `isGuessedBoundEntry` must
 * exclude — an `autoClosed: true` window WITHOUT `finalizeUpperBound` was
 * already treated as usable here (the paragraph above, unchanged since
 * Task #558: "the next round genuinely started at that instant"), and
 * still is; Task #569 only makes that window's own `ended` MORE accurate
 * than before, not differently shaped. Exactly two shapes remain excluded,
 * and neither one shrinks in DEFINITION, only in how often either should
 * now be FOUND on a report finalized after this Task:
 *   - `finalizeUpperBound: true` — genuinely no accurate close was ever
 *     available: no next round opened to auto-close the window, AND (going
 *     forward) `handoff-accept.cjs`'s own read either found no matching
 *     `handoff::done` event or could not reach the feed at all. Before
 *     Task #569 this shape could also result from an ordinary, undelayed
 *     Task simply never getting a next round; after it, seeing this shape
 *     on a NEW report is closer to a genuine signal-loss finding than
 *     routine housekeeping — see `report-schema.cjs`'s own
 *     `sweepOpenDispatchWindows` header for the unchanged mechanics.
 *   - The LEGACY `autoClosed: true` + `ended === started` shape — frozen
 *     historical data from before `finalizeUpperBound` existed at all
 *     (this file's own header, "THIS ARM CAN NEVER BE DROPPED"). Task #569
 *     writes no new entry in this shape (`sweepOpenDispatchWindows` has not
 *     produced it since Task #558) — its own population is fixed, not
 *     growing, and this predicate keeps excluding it for exactly the
 *     already-stated reason: an already-finalized report's stored history
 *     is never reinterpreted.
 * The exclusion RULE therefore stays exactly `isGuessedBoundEntry` as
 * already written; what Task #569 narrows is the real-world POPULATION
 * this predicate is expected to exclude going forward — a `finalizeUpperBound`
 * (or, on a NEW report, the round-boundary auto-close ever falling back to
 * this server's own clock at all) becomes rare and diagnostic rather than
 * the routine outcome of an Architect who simply had not gotten to the Task
 * yet.
 */

'use strict';

const { isGuessedBoundEntry } = require('./report-schema.cjs');

/**
 * Task #869 (REP-DISP-24, REP-TOKEN-16): an entry carrying `clockStepBackMs`
 * (a window clamped to `ended === started` after a backward server-clock
 * step) is excluded here too, through `isGuessedBoundEntry`.
 *
 * True when `d` (a `dispatches[]` entry — or any object carrying the same
 * `started`/`ended`/`autoClosed`/`finalizeUpperBound` shape) has a usable
 * window: both timestamps present, and not a GUESSED bound
 * (`isGuessedBoundEntry`, `tools/lib/report-schema.cjs` — covers both the
 * current `finalizeUpperBound: true` shape and the legacy `autoClosed: true`
 * + `ended === started` shape predating it).
 */
function isUsableWindow(d) {
  if (d.started == null || d.ended == null) return false;
  return !isGuessedBoundEntry(d);
}

/**
 * Why a CLOSED window must not be billed at its wall-clock span, or `null`
 * when it may be (agent-core Task #674). A window closed LATE is closed at
 * the instant something finally noticed, not when the work stopped — billing
 * `ended - started` for it books the delay as work (measured at a consumer:
 * 106553 s billed for under 30 minutes of work). Four markers say "this close
 * was late or not a measurement": `closeDelayed` (the close was patched in
 * late, any cause — a channel outage, an orchestrator delay, other),
 * `autoClosed` (a round-boundary or finalize-time close stamped by the
 * server, not by the role finishing), `clockStepBackMs` (a window clamped
 * after a backward server-clock step) and `finalizeUpperBound` (an end
 * guessed as an upper bound at finalize). `finalizeUpperBound` is checked on
 * its own, not through `autoClosed`: the finalize sweep writes both, but the
 * rule (REP-TIME-13) must hold for the marker alone, so no billing reader can
 * disagree with the guessed-bound measuring readers. No measured
 * active-duration source exists to bill instead (decided on the Task: skip,
 * never guess one), so all are skipped, with this reason recorded. Deliberately a SEPARATE predicate from
 * `isUsableWindow`: that one answers "is the span measurable at all" for
 * token-split bucketing and mining, where a late-closed window is still
 * perfectly usable — only the BILLING readers ask this question.
 */
function lateCloseReason(d) {
  if (d.ended == null) return null;
  // Task #869 (REP-DISP-24): a clamped window's zero length is not a
  // measurement; billing it would book a fake minimum second. Checked first,
  // since an explicit close under a step back carries neither other marker.
  if (d.clockStepBackMs !== undefined && d.clockStepBackMs !== null) {
    return 'this window was clamped after a backward server-clock step (clockStepBackMs) — its zero length is not a measurement';
  }
  // A finalize-time upper bound is a guess, never a measured end, so it is never billed whether or not
  // `autoClosed` accompanies it (the finalize sweep writes both, but the billing rule keys off this marker).
  if (d.finalizeUpperBound === true) {
    return 'this window\'s "ended" is a guessed upper bound written at finalize (finalizeUpperBound), not a measured end';
  }
  if (d.closeDelayed !== undefined && d.closeDelayed !== null) {
    const cause = d.closeDelayed && typeof d.closeDelayed === 'object' ? d.closeDelayed.cause : undefined;
    return `this window was marked closeDelayed${cause ? ` (cause: ${cause})` : ''} — its "ended" is when the close was finally recorded, not when the work stopped`;
  }
  if (d.autoClosed === true) {
    return 'this window is autoClosed — its "ended" was stamped by the server at a round boundary or at finalize, not by the work stopping';
  }
  return null;
}

module.exports = { isUsableWindow, lateCloseReason };
