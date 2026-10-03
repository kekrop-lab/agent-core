// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/user-label-guard.cjs — the SINGLE canonical source of
 * structural-family membership for the whole label-mutating/creating tool
 * surface: `label_add`, `label_remove` (#253, its original callers) and, as
 * of #345, `work_item_update` and `work_item_create` too. Every one of the
 * four tools that ever accepts a caller-supplied label name refuses a
 * structural family through THIS function and no other — see the #345
 * comment further down for why that used to be false and what broke because
 * of it.
 *
 * Neither label_add nor label_remove creates or destroys a GitLab label
 * object; both only add/remove an already-existing one on one item.
 * work_item_create/work_item_update accept a caller's "labels" array
 * alongside their own dedicated fields (kind/status/parent/...). All four
 * must refuse every structural family this repository's tool suite already
 * owns through a DEDICATED operation instead:
 *
 *   status:: / issue::   -> status_transition (or work_item_create's own
 *                            "status" field, at creation time)
 *   kind::               -> work_item_create/work_item_update's own "kind"
 *                            field
 *   repo::                -> set by the server itself at work_item_create,
 *                            never an accepted input anywhere (context.cjs)
 *   blocked               -> item_block / item_unblock (work_item_create
 *                            derives it itself, from dependsOn — never a
 *                            caller-supplied label)
 *   handoff::              -> handoff_signal / handoff_accept
 *   review:: / qa::        -> mr_label_verify
 *   follow-up              -> work_item_create's own invariant enforcement
 *                            (see below) — the ONE place this label may be
 *                            requested at all; work_item_update refuses it
 *                            unconditionally, exactly like label_add/
 *                            label_remove, since there is no legitimate path
 *                            to attach it to an item after creation
 *
 * WHY THIS FILE, AND NOT TWO (#345): `work_item_update` and
 * `work_item_create` used to carry their OWN, hand-typed "structuralAttempt"
 * check — a second list that covered only kind::/status::/issue::/repo::/
 * blocked and simply never named handoff::/review::/qa:: at all, because
 * nobody had to keep it in sync with this file's own, already-complete list.
 * `work_item_update({iid, labels: ['handoff::done']})` (and review::approved,
 * qa::passed) went straight through as an ordinary user label. Found by the
 * Reviewer of MR !376 (#341) while checking an unrelated claim, not by
 * looking for it. Fixing only the three missing names would have left the
 * mechanism that produced the gap fully intact — a rename or a new
 * structural family added here tomorrow would silently reopen the same hole
 * in those two tools all over again. Both tools now import and call
 * `structuralFamilyOf` from THIS module instead of maintaining their own
 * list — there is exactly one place in this codebase that decides "is this
 * label name structural", and it is this function.
 *
 * LATENT, NOT LIVE, at the time this was found: `work_item_create` and
 * `work_item_update` are both listed in policy.cjs's `ARCHITECT_ONLY_TOOLS`
 * and neither name appears in READ_TOOLS or in any non-Architect role's own
 * `ROLE_TOOL_MATRIX` entry (`coder`/`devops`/`tech-writer`/`reviewer`/`qa`/
 * `runner` — policy.cjs, search `ROLE_TOOL_MATRIX`) — `checkToolPermission`'s
 * default-deny posture already refuses either tool for every execution
 * role, and `checkArchitectOnlyToolsConsistency` (tested against the
 * module's own REAL, unmodified data by
 * tests/mcp-gitlab-permissions.test.sh's scenario 8) already proves that
 * inventory self-consistent. So no execution role could reach this gap
 * through the MCP server as shipped: only the Architect identity could ever
 * have called `work_item_update`/`work_item_create` with a `labels`
 * argument, and the Architect is trusted with the tracker anyway. The fix
 * still belongs here, at this layer, regardless of who could reach it today
 * — leaning on the role matrix as the ONLY thing enforcing a rule this
 * guard exists to enforce directly is the exact "a rule exists, nothing
 * checks it" shape #345's own milestone spent its length removing; a future
 * role addition or matrix edit must not silently reopen a hole this
 * function already closes unconditionally.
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
 *   - §7's own four constraints (marker label, no milestone, status::backlog,
 *     no invented label — and a depends-on that records only a KNOWN
 *     dependency, never an inferred one, #332) exist, in their own words, so
 *     a follow-up is not "noise indistinguishable from agreed-and-planned
 *     work" — i.e. so that FINDING the label lets a reader trust those facts
 *     about the item without re-checking them. A label attachable after the
 *     fact, to an item already carrying a milestone, would make that trust
 *     false on arrival: the marker would read "created directly, mid-run,
 *     as a loose end: no milestone, status::backlog, depends-on records
 *     only a known dependency" (this project's own LABEL_METADATA['follow-up']
 *     text, labels.cjs) about an item for which none of that was true.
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
 * enforces the mechanically-checkable half of §7's invariants (no
 * milestone; a depends-on entry is validated exactly like on any other
 * item — never refused outright — since #332, because "known, not
 * inferred" is the creator's own judgment call, unenforceable from this
 * call's arguments alone) whenever a caller includes "follow-up" in its
 * own "labels" input; see tools/work-item-create.cjs. status::backlog is already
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

// `blocked` is DERIVED from policy.cjs's own `BLOCKED_LABEL` (#345), the
// same precedent labels.cjs's own mandatory-family name sets already follow
// for kind::/status::/issue:: — never a second, hand-typed 'blocked' string
// that could drift from policy.cjs's own value. The prefix families below
// (status::, issue::, kind::, repo::, handoff::, review::, qa::) and the
// exact-match `follow-up` have no policy.cjs counterpart to derive from —
// same as labels.cjs's own SIGNALLING_LABEL_NAMES comment: nothing in
// policy.cjs governs what a HANDOFF or a VERIFY label is named, so this
// stays the one legitimate hand-typed set for those seven names.
const policy = require('../../policy.cjs');

const STRUCTURAL_FAMILY_RES = [
  { re: /^status::/, family: 'status::' },
  { re: /^issue::/, family: 'issue::' },
  { re: /^kind::/, family: 'kind::' },
  { re: /^repo::/, family: 'repo::' },
  { re: /^handoff::/, family: 'handoff::' },
  { re: /^review::/, family: 'review::' },
  { re: /^qa::/, family: 'qa::' },
];
const BLOCKED_LABEL_EXACT = policy.BLOCKED_LABEL;
const FOLLOW_UP_LABEL_EXACT = 'follow-up';

/**
 * Returns the matched family name (e.g. "status::", or the label itself for
 * the two exact-match cases, "blocked" and "follow-up") when `label` belongs
 * to a structural family this tool suite already owns a dedicated operation
 * or invariant enforcement for, or `null` when it is a genuine user label
 * every caller of this function (label_add, label_remove, work_item_create,
 * work_item_update — #345) may freely touch.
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
