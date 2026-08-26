// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/status-transition.cjs — `status_transition` (#253, one of the
 * "three owned operations" alongside item_block/item_unblock and
 * handoff_accept). Advances a Task's status:: label or an Issue's issue::
 * label along the graph of its OWN type (`policy.cjs`'s TASK_GRAPH /
 * ISSUE_GRAPH — workflow.md §3's "Allowed transitions" and §2's "Issue
 * status lifecycle", never redefined here).
 *
 * SINGLE-REQUEST COUPLING IS THE WHOLE POINT (workflow.md §3: "these are
 * applied as one request ... so no window exists in which the item carries
 * two statuses or none"). This handler reads the item's CURRENT status
 * label itself (never trusts a caller-supplied "from" — the same
 * "verified state, not a caller claim" doctrine `narrowResolveOwnThreadOnly`
 * already established for `threadAuthorRole` in policy.cjs), validates the
 * proposed move, and — only once validated — issues exactly ONE REST PUT
 * carrying `add_labels` (the new label) and `remove_labels` (the old one)
 * together, via `work-items.cjs`'s own `patchIssue`, which already builds
 * both fields into a single request body (field-notes.md §1: "additive-
 * only, always ... in a single call", never a full-set `labels=`
 * replacement).
 *
 * ARCHITECT-ONLY (workflow.md §3: "the Architect is the ONLY role that ...
 * changes any status::*"). Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in
 * the SAME commit that adds this module, per server.cjs's own tool-registry
 * doc comment.
 *
 * OUT OF SCOPE, DELIBERATELY: closing an item (removing its status label
 * with none added — TASK_GRAPH's own removal-based terminal step) is
 * explicitly this Task's own "Out of scope" line ("Closing an item and its
 * consequences — the close/reopen Task's own operations live with work
 * items"). This tool therefore REQUIRES a non-empty "to" — a close attempt
 * is refused here, before any GitLab call, naming that boundary rather than
 * silently accepting `to: null` and reaching into TASK_GRAPH.removalTerminal
 * itself.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'status_transition',
  description:
    "Advances a Task's status:: or an Issue's issue:: label along its own type's graph (policy.cjs's " +
    'TASK_GRAPH/ISSUE_GRAPH), validated against the item\'s ACTUAL current label (never a caller-supplied ' +
    '"from"). Applied as ONE request — add the new label and remove the old one together — so no window exists ' +
    'in which the item carries two statuses or none. A refusal names the current state, the requested one, and ' +
    'what is reachable from here. Never closes an item — "to" is required and non-empty; closing and its ' +
    "consequences are the work-item family's own, separate operation.",
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to transition.' },
      to: { type: 'string', description: 'The status:: or issue:: label to move to. Never empty — closing is out of scope here.' },
      parkedFrom: {
        type: 'string',
        description:
          'Required only when resuming FROM the Task park state (status::awaiting-answer): the exact status:: ' +
          'label it was parked from. Ignored for every other transition, and for Issue (which has no park state).',
      },
    },
    required: ['iid', 'to'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('status_transition requires a positive integer "iid"');
    }
    if (typeof a.to !== 'string' || a.to.trim() === '') {
      return ctxLib.refusedResult(
        'status_transition requires a non-empty "to" label — closing an item (removing its status label with ' +
          "none added) is out of this tool's scope, the work-item family's own separate operation",
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      const itemType = typeName === 'Task' ? 'task' : typeName === 'Issue' ? 'issue' : null;
      if (!itemType) {
        return ctxLib.refusedResult(`work item #${a.iid} has an unrecognized type "${typeName}" — expected Task or Issue`);
      }

      const { labelTitles } = wi.parseWidgets(node);
      const statusRe = itemType === 'task' ? wi.STATUS_LABEL_RE : wi.ISSUE_STATUS_LABEL_RE;
      const currentStatus = labelTitles.find((l) => statusRe.test(l)) || null;

      const check = policy.validateStatusTransition(itemType, { from: currentStatus, to: a.to, parkedFrom: a.parkedFrom });
      if (!check.ok) return ctxLib.refusedResult(check.reason, check);

      // ---- the coupled action: ONE PUT, add_labels + remove_labels together
      await wi.patchIssue(client, projectId, a.iid, {
        addLabels: [a.to],
        removeLabels: currentStatus ? [currentStatus] : [],
      });

      return ctxLib.textResult({ iid: a.iid, itemType, from: currentStatus, to: a.to });
    });
  },
};
