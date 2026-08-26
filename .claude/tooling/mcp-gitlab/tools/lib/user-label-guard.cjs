// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/user-label-guard.cjs — the structural-family refusal shared by
 * `label_add` and `label_remove` (#253). Neither tool creates or destroys a
 * GitLab label object; both only add/remove an already-existing one on one
 * item. Both must still refuse every structural family this repository's
 * tool suite already owns through a DEDICATED operation instead:
 *
 *   status:: / issue::   -> status_transition
 *   kind::               -> work_item_update's own "kind" field
 *   repo::                -> set by the server itself at work_item_create,
 *                            never an accepted input anywhere (context.cjs)
 *   blocked               -> item_block / item_unblock
 *   handoff::              -> handoff_signal / handoff_accept
 *   review:: / qa::        -> mr_label_verify
 *   follow-up              -> work_item_create's own invariant enforcement
 *                            (see below)
 *
 * ANSWERED (#269): "follow-up" IS a provenance marker, not an ordinary user
 * label — refused here exactly like the seven families above, reversing the
 * "deliberately not refused" stance this file carried until #269. The
 * question was left open by #253's own dispatch text (which enumerated the
 * eight ARE-refused families and simply didn't name follow-up either way);
 * it does not settle itself, so it is settled here, against workflow.md §7's
 * own text rather than against what #253 happened to enumerate:
 *
 *   - §7 states outright that follow-up "marks *how* an item was created (an
 *     unplanned, mid-run addition, §7)" — a fact about the creation event,
 *     grammatically and substantively parallel to kind::'s "marks *what* it
 *     is". A *how-it-was-made* label is provenance by definition: it is true
 *     or false about a moment that has already passed, not a property that
 *     can still be toggled about the item's current state the way a `module::*`
 *     user label can.
 *   - §7's own four constraints (marker label, no milestone, status::backlog
 *     + depends-on: none, no invented label) exist, in its own words, so a
 *     follow-up is not "noise indistinguishable from agreed-and-planned
 *     work" — i.e. so that FINDING the label lets a reader trust those facts
 *     about the item without re-checking them. A label attachable after the
 *     fact, to an item already carrying a milestone or a non-empty
 *     depends-on, would make that trust false on arrival: the marker would
 *     read "created directly, mid-run, as a loose end: no milestone,
 *     status::backlog, depends-on: none" (this project's own
 *     LABEL_METADATA['follow-up'] text, labels.cjs) about an item for which
 *     none of that was true.
 *   - The gap named in #269 (label_add refusing every structural family but
 *     this one) exists ONLY because this file was written narrower than
 *     `labels.cjs`'s own `isStructuralLabelName` on the day #253 shipped —
 *     not because the two questions ("can this name be CREATED as a fresh
 *     label" vs. "can this name be added/removed on an item through the
 *     generic user-label path") have different right answers for follow-up
 *     specifically. They don't: `isStructuralLabelName` already refused it.
 *
 * Consequence: follow-up has no dedicated add/remove OPERATION the way
 * status::/blocked/handoff:: do (there is no "mark this follow-up" tool) —
 * its one legitimate path is work_item_create itself, at creation, which
 * enforces the mechanically-checkable half of §7's invariants (no milestone,
 * depends-on: none) whenever a caller includes "follow-up" in its own
 * "labels" input; see tools/work-item-create.cjs. status::backlog is already
 * guaranteed there by construction (Task/Issue's own entry-state check,
 * policy.cjs's TASK_GRAPH/ISSUE_GRAPH), so it needs no separate check.
 * label_remove refuses it too, for the same reason `blocked` is never a free
 * label to remove either: a provenance fact about how an item was born is
 * not something any operation "un-marks" later — there is no legitimate
 * removal path to carve out, unlike blocked's item_unblock.
 *
 * Lives under tools/lib/, NOT tools/ itself — invisible to server.cjs's
 * auto-discovery, exactly like every other shared helper in this
 * subdirectory (see tools/lib/gitlab-context.cjs's own header for the full
 * mechanical reasoning, not repeated here).
 */

'use strict';

const STRUCTURAL_FAMILY_RES = [
  { re: /^status::/, family: 'status::' },
  { re: /^issue::/, family: 'issue::' },
  { re: /^kind::/, family: 'kind::' },
  { re: /^repo::/, family: 'repo::' },
  { re: /^handoff::/, family: 'handoff::' },
  { re: /^review::/, family: 'review::' },
  { re: /^qa::/, family: 'qa::' },
];
const BLOCKED_LABEL_EXACT = 'blocked';
const FOLLOW_UP_LABEL_EXACT = 'follow-up';

/**
 * Returns the matched family name (e.g. "status::", or the label itself for
 * the two exact-match cases, "blocked" and "follow-up") when `label` belongs
 * to a structural family this tool suite already owns a dedicated operation
 * or invariant enforcement for, or `null` when it is a genuine user label
 * label_add/label_remove may freely touch.
 */
function structuralFamilyOf(label) {
  if (typeof label !== 'string') return null;
  const trimmed = label.trim();
  if (trimmed === BLOCKED_LABEL_EXACT) return BLOCKED_LABEL_EXACT;
  if (trimmed === FOLLOW_UP_LABEL_EXACT) return FOLLOW_UP_LABEL_EXACT;
  const hit = STRUCTURAL_FAMILY_RES.find((entry) => entry.re.test(trimmed));
  return hit ? hit.family : null;
}

module.exports = { structuralFamilyOf, FOLLOW_UP_LABEL: FOLLOW_UP_LABEL_EXACT };
