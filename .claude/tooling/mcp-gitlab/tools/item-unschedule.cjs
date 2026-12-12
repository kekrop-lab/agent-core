// VENDORED from agent-core@v2.55.0 — do not edit here; open a task in agent-core
/*
 * tools/item-unschedule.cjs — `item_unschedule` (agent-core Task #592). The
 * one coupled route out of a milestone: clears an Issue's or a Task's
 * `milestone_id` AND, for an Issue leaving `issue::planned`, de-plans its
 * classifier back to `issue::backlog` — in ONE REST PUT, never two.
 *
 * THE GAP THIS CLOSES (measured 2026-09-10, a consumer project's own
 * `v0.17.0` planning cycle): `work_item_update` accepts `milestoneId` only
 * as an existing, open, positive id — `null`/`0` are refused ("milestone 0
 * does not exist", `wi.resolveOpenMilestone`) — so clearing a milestone was
 * IMPOSSIBLE through any tool. Separately, `status_transition` has no
 * `issue::planned -> issue::backlog` edge in `policy.cjs`'s `ISSUE_GRAPH`
 * (`transitions['issue::planned'] === ['issue::resolved']` only), so
 * de-planning an Issue was equally inexpressible. Both are legitimate
 * planning outcomes (workflow.md §12: mid-cycle milestone assignment is a
 * plan hypothesis, reconciled in both directions) that had no tool at all —
 * the Architect's only recourse was the web UI by hand, which is exactly
 * what `glab`/REST-by-hand is denied for everywhere else in this family.
 *
 * SINGLE-REQUEST COUPLING IS THE WHOLE POINT (same doctrine as
 * status-transition.cjs, handoff-accept.cjs and item-close.cjs — not
 * re-argued here). Clearing the milestone and de-planning the classifier
 * are ONE ACT, not two: available separately, they leave a window in which
 * an Issue carries no milestone yet still reads `issue::planned`, the exact
 * inconsistency this Task exists to remove. `wi.patchIssue` already builds
 * `milestone_id` and `add_labels`/`remove_labels` into a single request
 * body — this handler supplies both in the SAME call, never a milestone-only
 * PUT followed by a separate label PUT.
 *
 * DELIBERATE DIVERGENCE FROM THE ORIGINAL REQUEST, RECORDED (not a gap):
 * `ISSUE_GRAPH` does NOT gain a general `planned -> backlog` edge. With that
 * edge present, `status_transition` could de-plan the classifier on its own
 * — silently reintroducing the exact "milestone cleared, label still
 * planned" window this tool exists to close, this time as a matter of
 * caller convention rather than a structural guarantee. The transition is
 * therefore performed ONLY here, inside this handler's own coupled PUT,
 * never exposed as a standalone graph edge. `status_transition` still
 * refuses `issue::planned -> issue::backlog` — pinned by
 * `tests/mcp-gitlab-item-unschedule.test.sh`'s own negative case, not only
 * asserted by omission.
 *
 * FOUR INPUT ROWS, EACH WITH ITS OWN EFFECT (the Task's own decided
 * design — implemented as written, not re-derived here):
 *   - Issue at `issue::planned`: milestone cleared AND
 *     `issue::planned -> issue::backlog`, in the one coupled PUT.
 *   - Issue at `issue::backlog`: milestone cleared; the classifier is
 *     already correct, so no label change rides the PUT.
 *   - Issue at `issue::resolved`: REFUSED, before any GitLab call — a
 *     terminal state, and no back edge exists or is ever added (see the
 *     divergence note above).
 *   - Task (any status::* label): milestone cleared; `status::*` is left
 *     completely untouched — a Task pulled from a milestone while still at
 *     `status::impl` is still in flight, and the release plan's milestone-reconciled step's own
 *     reconciliation explicitly needs to sweep a milestone off a Task that
 *     did not ship ("removed outright, or moved to the next milestone if
 *     still open") without touching its stage.
 * An Issue whose current classifier is neither `issue::backlog`,
 * `issue::planned` nor `issue::resolved` (a missing/unrecognized label —
 * the identical "recognized state" gap `validateStatusTransition` itself
 * guards against) is refused too, naming what was found, rather than
 * silently falling through to "no label change" the way the legitimate
 * `issue::backlog` row does.
 *
 * WHY THIS TOOL NEVER CALLS `policy.validateStatusTransition` FOR THE
 * PLANNED -> BACKLOG EDGE: that function validates against the GRAPH, and
 * the graph deliberately has no such edge (see the divergence note above) —
 * calling it here would simply refuse the very transition this tool exists
 * to perform. The Issue-arm classifier move is therefore hand-validated
 * against the three known classifier values directly, never routed through
 * `validateStatusTransition`. `issue::resolved`'s refusal is likewise a
 * direct check here, not a graph lookup — there is no "resolved -> backlog"
 * edge to ask the graph about.
 *
 * ARCHITECT-ONLY (workflow.md §3: milestone assignment, and changing a
 * status:: or issue:: label, are both the Architect's exclusive authority —
 * the same authority `work_item_update`/`status_transition` already carry). Routed
 * into `policy.cjs`'s `ARCHITECT_ONLY_TOOLS` in the SAME commit that adds
 * this module; no non-Architect role's `ROLE_TOOL_MATRIX` entry names it,
 * and it is absent from `READ_TOOLS` (it is a write).
 *
 * THE REST MECHANIC — `PUT .../issues/:iid` with `milestone_id: 0` clears
 * an already-assigned milestone (GitLab's own long-documented Issues API
 * "clear" spelling). `wi.patchIssue` already sends this field whenever
 * `typeof milestoneId === 'number'` — true for `0` — so no change to that
 * shared helper was needed; this handler only ever passes the literal `0`,
 * never `null`/`undefined` (which `patchIssue` would leave untouched).
 * SELF-VERIFYING AGAINST THE LIVE RESPONSE, NOT MERELY TRUSTED FROM
 * DOCUMENTATION (per this Task's own instruction — "verify that against the
 * live instance rather than trusting the documentation... a value
 * vocabulary assumed from documentation is exactly how three dead tools
 * once hid behind a green suite", #286): this handler does not stop at
 * sending the PUT and trusting a 2xx. `wi.patchIssue`'s REST PUT response
 * body IS the GitLab-live answer to "did milestone_id: 0 actually clear
 * it" — no second round trip is needed to read it, the write response
 * already carries the post-write `milestone` field. `assertMilestoneCleared`
 * below reads that field and REFUSES the whole call (a
 * `GitlabVerificationError`, the same class `gitlab.cjs`'s own mandatory
 * post-write check throws, caught by `ctxLib.asToolResult` into a normal
 * refused result) if it is not `null` — so a live disagreement with the
 * documented mechanic is caught on the very first real invocation, not
 * silently reported as success. This is deliberately NOT routed through
 * `wi.patchIssue`'s own `verify` parameter: that mechanism's `performVerification`
 * only ever compares a STRING against a re-fetched string (`gitlab.cjs`'s
 * own "verify.expected must be the exact string that was sent" contract) —
 * a wrong shape for a field whose correct post-write value is `null`, not
 * text. Checking the write response's own `milestone` field directly is
 * simpler than forcing a string-shaped tool onto a non-string field, and
 * needs no extra GitLab round trip either.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const gitlab = require('../gitlab.cjs');

const ISSUE_BACKLOG = 'issue::backlog';
const ISSUE_PLANNED = 'issue::planned';
const ISSUE_RESOLVED = 'issue::resolved';

/**
 * Reads `patched.milestone` off `wi.patchIssue`'s own REST PUT response
 * body (already the live re-answer, no second fetch) and throws
 * `GitlabVerificationError` — caught by `ctxLib.asToolResult` into a normal
 * refused tool result — if it is not `null`. See this file's own header,
 * "SELF-VERIFYING AGAINST THE LIVE RESPONSE".
 */
function assertMilestoneCleared(patched, iid) {
  const stillCarried = patched && patched.milestone !== null && patched.milestone !== undefined;
  if (stillCarried) {
    throw new gitlab.GitlabVerificationError(
      `item_unschedule sent milestone_id: 0 for #${iid} but GitLab's own PUT response still carries a milestone ` +
        `(${JSON.stringify(patched.milestone)}) — the documented "0 clears the milestone" mechanic did not hold on ` +
        'this live instance; refusing rather than reporting a false success',
      { expected: null, actual: patched.milestone },
    );
  }
}

module.exports = {
  name: 'item_unschedule',
  description:
    "The one coupled route out of a milestone: clears an Issue's or a Task's milestone AND, for an Issue " +
      'leaving issue::planned, de-plans its classifier back to issue::backlog — in ONE request. ' +
      'work_item_update still refuses a null/zero milestoneId, and status_transition still refuses ' +
      'issue::planned -> issue::backlog (ISSUE_GRAPH deliberately carries no such edge) — this tool is the ONLY ' +
      'way to clear a milestone at all, and the only way to de-plan an Issue. Behaviour by input: an Issue at ' +
      'issue::planned has its milestone cleared AND moves to issue::backlog, together; an Issue at issue::backlog ' +
      'has its milestone cleared only (the classifier is already correct); an Issue at issue::resolved is refused ' +
      '(terminal state, no back edge exists or is ever added); a Task has its milestone cleared and status::* is ' +
      "left completely untouched (the release plan's milestone-reconciled step's own reconciliation sweep). Self-verifies against " +
      "GitLab's own live PUT response (never merely trusts the documented milestone_id: 0 \"clear\" mechanic) and " +
      'refuses with a verification error if the milestone is still present afterward. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to pull out of its milestone.' },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('item_unschedule requires a positive integer "iid"');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task' && typeName !== 'Issue') {
        return ctxLib.refusedResult(`#${a.iid} is a "${typeName}", not a Task or an Issue — item_unschedule does not handle this item type`);
      }

      const { labelTitles, milestone } = wi.parseWidgets(node);
      const currentMilestone = milestone ? { id: wi.idFromGid(milestone.id), title: milestone.title } : null;

      if (typeName === 'Task') {
        // ---- Task arm: milestone cleared, status::* never touched (see
        // file header — the release plan's milestone-reconciled step's own reconciliation sweep).
        const patched = await wi.patchIssue(client, projectId, a.iid, { milestoneId: 0 });
        assertMilestoneCleared(patched, a.iid);

        return ctxLib.textResult({
          iid: a.iid,
          itemType: 'Task',
          milestone: { from: currentMilestone, cleared: true },
        });
      }

      // ---- Issue arm: milestone cleared, classifier de-planned in the SAME
      // coupled PUT when leaving issue::planned — see file header for why
      // this is hand-validated against the three known classifier values
      // rather than routed through policy.validateStatusTransition.
      const currentStatus = labelTitles.find((l) => wi.ISSUE_STATUS_LABEL_RE.test(l)) || null;

      if (currentStatus === ISSUE_RESOLVED) {
        return ctxLib.refusedResult(
          `Issue #${a.iid} is at ${ISSUE_RESOLVED} — terminal state, no back edge exists (and this tool never ` +
            'adds one) — nothing to unschedule',
          { itemType: 'issue', from: currentStatus },
        );
      }
      if (currentStatus !== ISSUE_BACKLOG && currentStatus !== ISSUE_PLANNED) {
        return ctxLib.refusedResult(
          `Issue #${a.iid} carries no recognized issue::* classifier (found: ${currentStatus === null ? 'none' : `"${currentStatus}"`}) ` +
            `— item_unschedule only handles ${ISSUE_BACKLOG} and ${ISSUE_PLANNED}`,
          { itemType: 'issue', from: currentStatus },
        );
      }

      const addLabels = currentStatus === ISSUE_PLANNED ? [ISSUE_BACKLOG] : [];
      const removeLabels = currentStatus === ISSUE_PLANNED ? [ISSUE_PLANNED] : [];

      const patched = await wi.patchIssue(client, projectId, a.iid, {
        milestoneId: 0,
        addLabels,
        removeLabels,
      });
      assertMilestoneCleared(patched, a.iid);

      return ctxLib.textResult({
        iid: a.iid,
        itemType: 'Issue',
        milestone: { from: currentMilestone, cleared: true },
        status: { from: currentStatus, to: currentStatus === ISSUE_PLANNED ? ISSUE_BACKLOG : currentStatus },
      });
    });
  },
};
