// VENDORED from agent-core@v2.39.2 — do not edit here; open a task in agent-core
/*
 * tools/lib/token-split-reason.cjs — the ONE closed set of machine-readable
 * values `report_finalize` may ever write to a report's own `tokensUnavailable`
 * field once it cannot resolve a dispatches[] entry's token split itself
 * (Task #540, the consuming half of Issue #537's SETTLED design).
 *
 * WHY A SEPARATE FILE, NOT INLINED IN `token-split-resolve.cjs` OR
 * `report-schema.cjs`. Sibling Tasks under the same Issue need this exact
 * vocabulary WITHOUT needing the resolution machinery that produces it:
 * #541 (narrowing `validateTokenSplitPresence` from per-report to
 * per-entry) cites this module's own values in its refusal/acceptance
 * comments as the shape a repaired report is expected to carry, though its
 * own accept/refuse decision deliberately stays "is `tokensUnavailable` a
 * non-empty string" — the identical, simpler bar
 * `tooling/report-completeness-oracle.cjs`'s own `entry-unmeasured-with-
 * reason` classification already uses — rather than requiring closed-set
 * membership there too, so an older #479-era free-text reason on a report
 * predating Task #540 is not newly refused by a check that never used to
 * look at it that closely. #544 (the 27 Tasks that shipped commits but
 * recorded zero `dispatches[]` entries at all) needs `NO_DISPATCHES`
 * specifically to repair already-closed reports retroactively — it, like
 * `token-split-resolve.cjs`, does not need to pull in the other's own
 * machinery. A one-line constants module is the smallest thing every
 * consumer can `require()` without dragging in code it does not use.
 *
 * THE FOUR VALUES (Issue #537's own "distinguishing at minimum" list, plus
 * the fourth Task #544 itself added once the live repair pass exposed a
 * fourth, genuinely distinct condition none of the original three could
 * honestly describe):
 *   - `TRANSCRIPT_GONE` — a dispatch WAS attributed (a journal line or a
 *     parent-session notification names it), but the transcript file the
 *     journal/notification points at no longer exists on disk (Claude
 *     Code's own ~30-day transcript cleanup, or a manual rotation). A
 *     legitimate, PERMANENT end state — the data once existed and is now
 *     gone; no later retry of the same resolution path will ever recover
 *     it.
 *   - `DISPATCH_INTERRUPTED_UNREADABLE` — NEITHER the journal NOR any local
 *     parent-session transcript attributes anything to this dispatch at
 *     all. This is the shape Issue #537 measured directly for an
 *     interrupted dispatch (`TaskStop`-killed: `SubagentStop` never fires,
 *     so no journal line is ever written) — but it is also the honest
 *     description of "nothing was ever found here", whatever the actual
 *     cause turns out to be; this module does not claim to distinguish
 *     "was interrupted" from "was journaled/transcribed somewhere this
 *     tool cannot see" beyond what it can actually observe.
 *   - `ATTRIBUTION_UNRESOLVABLE` — the OPPOSITE evidentiary shape from
 *     `TRANSCRIPT_GONE`, never to be confused with it: the parent-session
 *     transcript itself is present and readable, and its sibling
 *     `subagents/` directory holds real sub-agent transcript files — the
 *     data has plainly not gone anywhere — but the `<task-notification>`
 *     join this module's own resolution walks (parent session ->
 *     notification naming a Task iid -> sub-agent transcript) resolves to
 *     ZERO entries attributed to this Task, so no specific entry can be
 *     tied to it without guessing. Measured directly for Task #544's own
 *     9-Task remainder (Issue #537 item 4): a 36-sub-agent-transcript
 *     parent session on disk, in full, that this repository's own
 *     `<task-notification>` join simply never named those 9 Tasks in.
 *     `TRANSCRIPT_GONE` means the join succeeded and the file it points at
 *     is missing; `ATTRIBUTION_UNRESOLVABLE` means every file the join
 *     could have pointed at is still right there and the join itself came
 *     up empty — writing `TRANSCRIPT_GONE` for this condition would be a
 *     false claim about data that demonstrably still exists on disk, the
 *     exact defect class this whole vocabulary exists to eliminate.
 *     Deliberately NEVER chosen by `report_finalize`'s own automatic
 *     three-step resolution (`tools/lib/token-split-resolve.cjs`) — see
 *     that module's own header for why the live join cannot mechanically
 *     tell this condition apart from `DISPATCH_INTERRUPTED_UNREADABLE`
 *     without the kind of secondary, out-of-band correlation (e.g.
 *     grepping every local sub-agent transcript for the Task's own branch
 *     name) that a human investigator performs but the live resolver
 *     deliberately does not attempt. This value is written only by a
 *     human-directed retroactive repair that has already done that
 *     correlation work (`tooling/restore-missing-dispatches.cjs`'s own
 *     `--mark-unavailable` mode today), never by a live `report_finalize`
 *     call.
 *   - `NO_DISPATCHES` — NOT a resolution outcome at all (a Task with zero
 *     `dispatches[]` entries has nothing to resolve, and `report_finalize`
 *     never demands a token-split reason for one — `validateTokenSplitPresence`
 *     already exempts an empty `dispatches[]` outright, and Task #540 keeps
 *     that exemption unchanged: "already not refused today, and MUST stay
 *     not-refused"). Exported here anyway because #544's own retroactive
 *     repair of the 27 zero-dispatch Tasks needs to write a DISTINCT,
 *     equally machine-readable marker for that population — a report
 *     carrying `NO_DISPATCHES` reads as "this Task genuinely never
 *     dispatched anything", never confusable with a Task that dispatched
 *     work and simply could not have its split measured.
 *
 * Every value is a short, stable, kebab-case string — never a number, never
 * free text — so a consumer (the dashboard's own miner, `report-
 * completeness-oracle.cjs`, a future per-entry gate) can branch on it by
 * exact string match, the same closed-enum discipline `validateOutcome`'s
 * own `{value: "no-change"|"absorbed"}` shape already established for a
 * different report field.
 */

'use strict';

const TOKEN_SPLIT_UNMEASURABLE_REASON = Object.freeze({
  TRANSCRIPT_GONE: 'transcript-gone',
  DISPATCH_INTERRUPTED_UNREADABLE: 'dispatch-interrupted-unreadable',
  ATTRIBUTION_UNRESOLVABLE: 'attribution-unresolvable',
  NO_DISPATCHES: 'no-dispatches',
});

const KNOWN_TOKEN_SPLIT_UNMEASURABLE_REASONS = Object.freeze(Object.values(TOKEN_SPLIT_UNMEASURABLE_REASON));

/** True only for one of the closed-set values above — never a truthy-string check. */
function isKnownTokenSplitUnmeasurableReason(value) {
  return KNOWN_TOKEN_SPLIT_UNMEASURABLE_REASONS.includes(value);
}

module.exports = {
  TOKEN_SPLIT_UNMEASURABLE_REASON,
  KNOWN_TOKEN_SPLIT_UNMEASURABLE_REASONS,
  isKnownTokenSplitUnmeasurableReason,
};
