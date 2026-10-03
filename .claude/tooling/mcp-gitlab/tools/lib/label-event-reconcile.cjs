// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/label-event-reconcile.cjs — the ONE shared reconciliation
 * primitive against a Task's `resource_label_events` feed (agent-core Task
 * #610 rework round 1, extracted out of `close-time-backfill.cjs`'s own
 * original `fetchHandoffDoneAddTimestamps`/`hasHandoffDoneWithin`, its only
 * prior home). Both `close-time-backfill.cjs` (the close-time fallback) and
 * `handoff-signal.cjs` (the role's own end-of-dispatch backfill loop) now
 * call THIS module rather than each carrying its own copy — see the Reviewer
 * finding this extraction closes, below.
 *
 * WHY THIS EXTRACTION HAPPENED (MR !653 round 1, Reviewer-caught, Blocker).
 * Task #610's own first round gave `close-time-backfill.cjs` a reconciliation
 * check — before billing an already-CLOSED, otherwise-usable candidate under
 * the Architect's own identity at Task close, check whether a `handoff::done`
 * add event already landed inside that window's own `[started, ended]` span,
 * and leave it `unconfirmed` rather than re-POST — but left
 * `handoff-signal.cjs`'s OWN backfill loop (the role's still-live path,
 * covering an earlier CLOSED window of its own role a past signal never
 * reached) with no equivalent check at all. That loop's own candidate filter
 * (`role matches && !timeLogged && !timeLogPending`) cannot tell "closed
 * because the role's own EARLIER signal already billed it" apart from
 * "closed because a dead dispatch never got the chance to signal at all" (the
 * legitimate #603 case this filter exists for) — so a role that escalates a
 * question (billing its still-open window), gets parked, and is later
 * resumed (`status_transition`'s own park-resume path auto-closes that same
 * window with a REAL `ended`, via `round-boundary.cjs`'s `openRound` — a
 * normal, `workflow.md`-documented path, not an edge case, and NOT
 * `handoff_accept`, so no `loggedWindows` marker is ever placed on it either)
 * has that now-CLOSED window billed a SECOND time, for a span that fully
 * CONTAINS the first, the instant it next signals `done`. The Architect's own
 * `handoff_accept` marker lands only afterward, from the role's own (already
 * doubled) report, and cannot undo a POST GitLab already accepted.
 * `close-time-backfill.cjs`'s own reconciliation never catches this either:
 * by the time Task close runs, the window already carries `timeLogged` (from
 * that same wrong `handoff_accept` call), so it is filtered out of THAT
 * function's own candidate list entirely — the double POST already happened
 * earlier, inside `handoff-signal.cjs`'s own backfill step.
 *
 * THE SAME FIX, MIRRORED RATHER THAN REINVENTED — the Reviewer's own
 * instruction, and the reason this lives in one shared module now instead of
 * two independent copies that could drift. Both callers ask the identical
 * question — "did a candidate window's own `[started, ended]` span already
 * contain a label-add event that would have triggered a billing attempt for
 * it?" — of the identical feed, and both need the identical fail-safe
 * direction on an unreadable feed (never guess it is safe; leave the window
 * unconfirmed instead). The only axis that differs between the two callers is
 * WHICH label name(s) qualify as "a billing attempt already happened here":
 *   - `close-time-backfill.cjs` bills under the ARCHITECT's own identity, at
 *     Task close, and only ever needs to ask "did this role's own
 *     `handoff_signal(kind:"done")` call already run inside this span?" —
 *     `handoff::question` never reaches close-time-backfill's own candidacy
 *     in the first place (a Task carrying an open question is not yet
 *     closable), so `['handoff::done']` alone is correct there, unchanged
 *     from Task #610's own first round.
 *   - `handoff-signal.cjs` bills under the ROLE's own identity, on ITS OWN
 *     "just added the label" branch, which fires for EITHER `kind` (#568's
 *     own header: "an execution role's SINGLE tracker act per dispatch ...
 *     ADDS exactly one of two labels") — so a role's own billing attempt
 *     inside a given window can be evidenced by EITHER a `handoff::question`
 *     ADD or a `handoff::done` ADD landing inside that window's own span;
 *     checking `handoff::done` alone would miss exactly the question-then-
 *     park-then-done sequence this rework exists to close.
 * `labelNames` is therefore the one parameter this module takes that the
 * un-extracted original never needed — everything else (the feed read, the
 * null-on-unreadable convention, the inclusive-both-ends interval test) is
 * unchanged, byte-for-byte, from the pre-extraction version.
 *
 * OTHER TOOLS THAT CAN CLOSE A DISPATCH WINDOW WITHOUT EVER ROUTING THROUGH
 * `handoff_accept`'s OWN MARKER WRITE — named here because this module's own
 * fix is what actually protects against ALL of them, uniformly, not merely
 * the one the Reviewer traced. The check below is keyed on "was a label-add
 * event already inside this window's own span", never on WHICH tool closed
 * that window — so it closes the gap for every one of these alike:
 *   - `status_transition`'s own park-resume path (`round-boundary.cjs`'s
 *     `openRound`, entering a dispatchable status with a fresh round
 *     declaration) — the traced case above.
 *   - `report_append_dispatch`'s own auto-close, for an additional round of
 *     the SAME stage (`round-boundary.cjs`'s own
 *     `autoCloseOpenWindowsForNewRound`, the one case a status transition
 *     itself cannot cover — see `docs/task-report.md`'s "A round's boundaries
 *     are its status transitions" for why this path exists at all). Reaches
 *     the identical shape: a window closes with a real `ended`, no
 *     `handoff_accept` call anywhere in between.
 *   - `report_finalize`'s own open-window sweep does NOT need this
 *     protection — a window it closes carries `finalizeUpperBound: true`,
 *     which `tools/lib/window-usability.cjs`'s `isUsableWindow` already
 *     excludes from candidacy entirely, in both callers, before this
 *     reconciliation step is ever reached.
 *
 * REWORK ROUND 2 (Reviewer-caught, Blocker) — THE STILL-OPEN CASE, REACHABLE
 * THROUGH ALREADY-DOCUMENTED BEHAVIOUR, NOT ONLY THE CLOSED ONE ABOVE.
 * Round 1's own fix only reconciled an already-CLOSED candidate; it left the
 * STILL-OPEN one un-reconciled on the stated (and, it turned out, wrong)
 * assumption that an open window can never have been billed before, because
 * "nothing has closed it yet, so this is necessarily its first signal". That
 * assumption breaks through a path composed ENTIRELY of already-documented
 * behaviour, no misbehaviour or deviation required: `core/workflow.md` §11
 * lets the Architect dispatch a role onward WITHOUT parking at all when a
 * question does not name a genuine ambiguity — no `status_transition` call
 * happens, so `dispatches[]`'s own entry never closes — and that same
 * document's own round-loop section states plainly that nothing FORCES the
 * second `report_append_dispatch` call that would open a fresh entry for a
 * continuing round of the same stage (an accepted, NAMED cost of that
 * design, not a bug). Compose the two: a role can signal `question` (billing
 * the still-open window from `started` once), keep working the SAME stage
 * under the SAME still-open `dispatches[]` entry, and later signal `done` —
 * which finds that entry still open, still unmarked, and (before this round)
 * bills it AGAIN from `started`, doubling the interval already POSTed.
 *
 * THE FIX CHOSEN — bill the INCREMENT since the prior signal, never mark the
 * window unconfirmed the way the closed case does. Two shapes were weighed,
 * the choice recorded because it deliberately does NOT mirror the closed
 * case's own answer:
 *   (a) *(chosen)* look for the LATEST prior `handoff::question`/
 *       `handoff::done` add by this same role landing at or after `started`
 *       (`latestLabelEventSince`, below); if found, bill from THAT instant
 *       forward instead of from `started` again.
 *   (b) *(rejected)* mark the window `unconfirmed`, the same conservative
 *       answer the closed case already uses.
 * (b) was rejected because it does not merely under-count the SAME way the
 * closed case's under-count does — the closed case's `unconfirmed` window is
 * a candidate close-time-backfill.cjs (or a later signal) can still recover;
 * an `unconfirmed` OPEN window is not: the whole remaining, genuinely worked
 * span of a round already in progress would go permanently unbilled, and
 * close-time-backfill.cjs's own reconciliation would decline it too, for the
 * identical reason (it would see the SAME label-add event and treat the
 * window as already accounted for once it eventually closes). Accurate
 * per-role time is this Task's entire point; (a) achieves it without ever
 * double-billing, because each signal only ever claims the SPAN THAT SIGNAL
 * ITSELF HAS NOT YET CLAIMED.
 *
 * THE ACCEPTED TRADE, STATED PLAINLY, NOT LEFT IMPLICIT: if the EARLIER
 * POST (the one this reconciliation is now trusting as "already billed")
 * itself silently failed — `add_spent_time` throwing, caught and reported
 * as `failed: true` in that earlier call's own result, but with no record of
 * that failure surviving anywhere `latestLabelEventSince` can see, since it
 * reads only the LABEL event, never the POST's own outcome — billing from
 * that prior event forward LOSES the earlier slice permanently: nothing
 * downstream ever re-attempts `[started, thatEvent]` again, because the
 * label-event evidence alone cannot distinguish "billed successfully" from
 * "attempted, and failed". This is the same conservative direction already
 * taken everywhere else in this design: never bill twice, accept possibly
 * billing less. `handoff-signal.cjs`'s own header records the same trade
 * where the fix is actually applied; this file only supplies the primitive.
 *
 * ORDERING REQUIREMENT THIS FIX DEPENDS ON, OWNED BY THE CALLER, NOT THIS
 * MODULE — CURRENT CONTRACT (agent-core Task #610 rework round 4; rounds 2
 * and 3's own successive answers to this same requirement are superseded,
 * not restated, below): `latestLabelEventSince` (and `hasLabelEventWithin`)
 * trust every timestamp they are handed to be genuinely EARLIER than
 * whatever this call is about to do — true only if the caller fetched
 * `timestamps` BEFORE performing the action (typically adding its own
 * current call's own label) that would create a new qualifying event. The
 * caller is responsible for that ordering; this module performs no fetch of
 * its own and accepts no clock value to filter by — it trusts the array it
 * is handed exactly as given. `handoff-signal.cjs`'s own handler fetches the
 * snapshot (via `fetchLabelAddTimestamps`, this module's own sibling
 * function) BEFORE its own `wi.patchIssue` label PUT, and only passes that
 * already-fetched snapshot into `recordSpentTime` — which runs AFTER the
 * label PUT, for billing, but never re-fetches — so this call's own
 * just-added label event is excluded by SNAPSHOT ORDER (it did not exist yet
 * when the feed was read), never by a timestamp comparison of any kind. Get
 * this ordering backwards (fetch after the label already exists, or compare
 * against a clock instead) and every first-ever signal becomes
 * indistinguishable from "a prior signal already billed this window" (rounds
 * 2/3's own history — see `docs/decisions/task-close.md`'s "Task #610"
 * sections), silently corrupting EVERY window, not merely the one each
 * rework round existed to fix.
 *
 * WHY ROUND 3's OWN ANSWER (a TIMESTAMP boundary, comparing the caller's own
 * local clock against GitLab's `created_at`) IS SUPERSEDED, NOT MERELY
 * REPLACED FOR STYLE: it was an unstated, unmeasured cross-process
 * clock-sync assumption — correct only when the caller's own machine clock
 * and GitLab's own server clock are synchronized within the label PUT's own
 * round trip, a condition this module is vendored to consumers who may run
 * `tooling/mcp-gitlab/**` against a REMOTE GitLab, never checked or even
 * named anywhere round 3 shipped it. Round 4 removes the clock comparison
 * outright rather than tuning it (e.g. a safety margin): a pre-mutation
 * snapshot needs no clock at all, of either process, to establish "this
 * event did not exist yet when I looked."
 */

/*
 * AGENT-CORE TASK #674 — A SIGNAL CAN LAND AFTER THE WINDOW IT BILLED HAS
 * ALREADY CLOSED, AND A SIGNAL BELONGS TO ONE ROLE (measured at a consumer,
 * Task #164 there: one window billed three times — by the coder's own
 * `handoff_signal`, again by a later round's `handoff_signal`, and a third
 * time by the Architect's close-time backfill, none of them yet preceded by
 * a `timeLogged` marker). Every check above asked "is there a label-add
 * event INSIDE the window's `[started, ended]` span?" — and a billing
 * signal is not guaranteed to land inside the span of the window it bills:
 * a role's `handoff_signal` bills EVERY unmarked window of its own role that
 * exists at that moment, so a window that closed (a newer round opened, the
 * Architect moved on) BEFORE the role got round to signalling is billed by a
 * signal stamped after its `ended`. The next reader then found no event
 * "within" the span and billed it again.
 *
 * THE EVIDENCE SOURCE CHOSEN, AND WHY: the same `resource_label_events`
 * feed, with the span's upper bound removed and the actor added —
 * `hasSignalByRoleSince`: a window is already billed when a
 * `handoff::question`/`handoff::done` add event BY THE WINDOW'S OWN ROLE
 * exists at or after its `started`. At-or-after-`started` is exactly the set
 * of signals that could have billed it (a window exists in `dispatches[]`
 * from the moment it starts), so no billing signal is missed however late it
 * landed; and it needs no marker, so it covers precisely the gap between a
 * role's billing and the Architect placing `timeLogged` on its next
 * `handoff_accept` (which may never happen at all). The two alternatives
 * were rejected on measurement: GitLab's own spent-time system note carries
 * only the duration ("added 13h 35m of time spent"), never the window's
 * `summary` — verified for Task #610 — and formats it in days of a
 * configurable length, so a window cannot be told from a note by its seconds;
 * and a GraphQL `timelogs` read has no tool-backed channel in this family.
 * The role scoping is what keeps the evidence honest in the other direction:
 * an unscoped "any signal after `started`" would also swallow a role's
 * genuinely dead window whenever ANY later round signalled, ending the
 * close-time backfill's whole purpose (a dead round another role's later
 * round confirmed closed). An event whose actor is unknown (no `user` on the
 * row), or a role with no configured username (an incomplete project
 * config), is counted as evidence for every role — the direction this family
 * always errs in, never bill twice, accept billing less. In SOLO mode (one
 * account for every role) all roles share the one username, so the scoping
 * degrades to "any signal" and a dead window is left `unconfirmed` rather
 * than risk a double bill.
 */

'use strict';

const { restPaginated } = require('../../gitlab.cjs');
const ctxLib = require('../../context.cjs');

/**
 * Reads every "add" event, for any label named in `labelNames`, off this
 * Task's `resource_label_events` feed. Returns `null` on ANY read failure —
 * told apart from "read cleanly, found none" (an empty array) on purpose:
 * a genuine empty result is real, measured evidence that no round on this
 * Task ever signalled; a read failure is no evidence at all, and every
 * caller of this module must treat the two differently (see each caller's
 * own header for its own fail-safe direction).
 */
async function fetchLabelAddTimestamps(client, projectId, taskIid, labelNames) {
  const events = await fetchLabelAddEvents(client, projectId, taskIid, labelNames);
  return events === null ? null : events.map((e) => e.createdAt);
}

/**
 * Same read as `fetchLabelAddTimestamps`, keeping the acting user of every
 * row (`{createdAt, username}`; `username` is `null` when the row carries no
 * `user`) — the input `hasSignalByRoleSince` needs. Same `null`-on-failure
 * contract, same snapshot-ordering requirement on the caller.
 */
async function fetchLabelAddEvents(client, projectId, taskIid, labelNames) {
  const wanted = new Set(labelNames);
  let events;
  try {
    events = await restPaginated(client, `/projects/${projectId}/issues/${taskIid}/resource_label_events`);
  } catch (_ignored) {
    return null;
  }
  return (Array.isArray(events) ? events : [])
    .filter((e) => e && e.label && wanted.has(e.label.name) && e.action === 'add')
    .map((e) => ({
      createdAt: e.created_at,
      username: e.user && typeof e.user.username === 'string' ? e.user.username : null,
    }));
}

/**
 * The username this project's own config binds `role` to, or `null` when it
 * cannot be determined (no config loaded, no entry for the role, a blank
 * username) — every `null` makes `hasSignalByRoleSince` count any actor.
 * Never throws: an unreadable config must never turn a metric into a
 * refusal.
 */
function configuredUsernameForRole(role) {
  try {
    const config = ctxLib.getProjectConfig();
    const entry = config && config.roles && config.roles[role];
    return entry && typeof entry.username === 'string' && entry.username.trim() !== '' ? entry.username : null;
  } catch (_ignored) {
    return null;
  }
}

/**
 * True when an add event by `username` (or by an unknown actor, or any actor
 * when `username` is `null` — see the Task #674 note above) exists at or
 * after `startedMs`, with NO upper bound. `events` is the array
 * `fetchLabelAddEvents` returned (never `null` here — the caller handles an
 * unreadable feed first), fetched before the caller's own label add.
 */
function hasSignalByRoleSince(events, startedMs, username) {
  return events.some((e) => {
    const ms = Date.parse(e.createdAt);
    if (Number.isNaN(ms) || ms < startedMs) return false;
    return username === null || e.username === null || e.username === username;
  });
}

/**
 * True when at least one of `timestamps` falls inside `[startedMs, endedMs]`
 * (inclusive both ends — the common case, a round closed via
 * `handoff-accept.cjs`'s own #569 mechanic, stamps `ended` from this exact
 * same event's own `created_at`, so the two are frequently bit-for-bit
 * equal). `timestamps` is never `null` here — the caller only reaches this
 * once a `null` (unreadable feed) has already been handled separately.
 */
function hasLabelEventWithin(timestamps, startedMs, endedMs) {
  return timestamps.some((t) => {
    const ms = Date.parse(t);
    return !Number.isNaN(ms) && ms >= startedMs && ms <= endedMs;
  });
}

/**
 * Returns the LATEST of `timestamps` at or after `sinceMs`, as milliseconds,
 * or `null` when none qualify (agent-core Task #610 rework round 2 —
 * `handoff-signal.cjs`'s own STILL-OPEN reconciliation, see that file's own
 * header for the full trace this closes). Unlike `hasLabelEventWithin`
 * above, this has no upper bound to check against: a still-open entry has no
 * `ended` yet, and the caller is required to have fetched `timestamps`
 * BEFORE performing whatever action of its own would create a new
 * qualifying event (agent-core Task #610 rework round 4 — see this file's
 * own header, "ORDERING REQUIREMENT... CURRENT CONTRACT", for the full
 * account superseding round 2/3's own successive answers here). Concretely,
 * `handoff-signal.cjs`'s own handler fetches the snapshot BEFORE its own
 * label PUT and passes that snapshot straight through — so every timestamp
 * this function is ever handed already existed strictly before this call's
 * own label was ever added, by SNAPSHOT ORDER, never by a clock comparison —
 * and needs no upper-bound re-check here. `timestamps` is never `null`
 * here — the caller only reaches this once a `null` (unreadable feed) has
 * already been handled separately.
 */
function latestLabelEventSince(timestamps, sinceMs) {
  let best = null;
  for (const t of timestamps) {
    const ms = Date.parse(t);
    if (Number.isNaN(ms) || ms < sinceMs) continue;
    if (best === null || ms > best) best = ms;
  }
  return best;
}

module.exports = {
  fetchLabelAddTimestamps,
  fetchLabelAddEvents,
  configuredUsernameForRole,
  hasSignalByRoleSince,
  hasLabelEventWithin,
  latestLabelEventSince,
};
