// VENDORED from agent-core@v2.0.12 — do not edit here; open a task in agent-core
/*
 * tools/item-block.cjs — `item_block` (#253). One half of "the only way
 * `blocked` moves" (this Task's own Scope line): sets the `blocked` label
 * on a Task or Issue. workflow.md §3 calls `blocked` "a rule, not a
 * description" — the Architect adds it at creation/planning time whenever
 * `depends-on` names at least one still-open bare-iid dependency or at
 * least one opaque reference; this tool is that mechanical act, never a
 * free-form label write (no tool in this whole family accepts a full label
 * set — the clobbering failure mode workflow.md §3 warns against is removed by absence).
 *
 * DELIBERATELY NO PRECONDITION BEYOND "the item exists": unlike
 * item_unblock (which computes readiness from depends-on before ever
 * touching the label), this Task's own Scope names no refusal condition for
 * item_block itself — blocking is always the Architect's own, already-made
 * decision by the time this tool is called, never something this tool
 * second-guesses.
 *
 * ARCHITECT-ONLY (workflow.md §3: `blocked` is derived/hand-maintained by
 * the Architect alone). Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in
 * the SAME commit that adds this module.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const policy = require('../policy.cjs');

module.exports = {
  name: 'item_block',
  description:
    'Adds the "blocked" label to a Task/Issue — the only way this signalling label is ever set ' +
    '(workflow.md §3: "blocked is a rule, not a description"). Idempotent: a call against an item that already ' +
    'carries it succeeds and sends no redundant write.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to block.' },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('item_block requires a positive integer "iid"');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const { labelTitles } = wi.parseWidgets(node);
      if (labelTitles.includes(policy.BLOCKED_LABEL)) {
        return ctxLib.textResult({ iid: a.iid, blocked: true, alreadyBlocked: true });
      }

      await wi.patchIssue(client, projectId, a.iid, { addLabels: [policy.BLOCKED_LABEL] });
      return ctxLib.textResult({ iid: a.iid, blocked: true, alreadyBlocked: false });
    });
  },
};
