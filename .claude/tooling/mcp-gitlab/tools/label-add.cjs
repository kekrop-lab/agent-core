// VENDORED from agent-core@v2.39.1 — do not edit here; open a task in agent-core
/*
 * tools/label-add.cjs — `label_add` (#253). Adds ONE already-existing
 * label to a Task/Issue — a USER label only (e.g. a future `module::*`
 * name), never a structural family: those are refused up front
 * (`tools/lib/user-label-guard.cjs`, shared with `label_remove`) and move
 * only through their own dedicated operation (status_transition,
 * item_block/item_unblock, handoff_signal/handoff_accept, mr_label_verify,
 * or the server's own repo::/kind:: handling in work_item_create/update) —
 * plus `follow-up` (#269), which is refused here too but has no such
 * dedicated tool: it is a PROVENANCE marker, settable only by
 * work_item_create at creation, under its own invariant enforcement there;
 * see `tools/lib/user-label-guard.cjs`'s header for the full reasoning.
 *
 * NEVER A FULL LABEL SET — this tool takes exactly one "label" string, not
 * an array: no tool anywhere in this family accepts a full label set
 * (#253's own Scope line), so the clobbering failure mode workflow.md §3
 * warns against is removed by absence, not by a check. The underlying write is still a
 * single additive REST PUT (`add_labels`), never `labels=`.
 *
 * ARCHITECT-ONLY: workflow.md §3 makes every execution role read-only on
 * the tracker except the single `handoff::done` carve-out on its own
 * Task — adding a user label to an item is not that carve-out, so this
 * tool carries no non-Architect ROLE_TOOL_MATRIX entry either, routed into
 * policy.cjs's ARCHITECT_ONLY_TOOLS in the SAME commit that adds this
 * module.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { structuralFamilyOf } = require('./lib/user-label-guard.cjs');

module.exports = {
  name: 'label_add',
  description:
    'Adds ONE already-existing user label to a Task/Issue — never a structural family (status::, issue::, ' +
    'kind::, repo::, blocked, handoff::, review::, qa::, follow-up), which are refused up front; follow-up is a ' +
    "provenance marker settable only by work_item_create, the rest move through their own dedicated operation. " +
    "Never a full label set — one name per call. Architect-only (workflow.md §3's " +
    'read-only-except-handoff::done rule for every execution role).',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to label.' },
      label: { type: 'string', description: 'The user label to add. Never a structural-family name.' },
    },
    required: ['iid', 'label'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('label_add requires a positive integer "iid"');
    }
    if (typeof a.label !== 'string' || a.label.trim() === '') {
      return ctxLib.refusedResult('label_add requires a non-empty "label"');
    }
    const family = structuralFamilyOf(a.label);
    if (family) {
      return ctxLib.refusedResult(
        `"${a.label}" belongs to the structural "${family}" family — label_add is for user labels only; use ` +
          "that family's own dedicated operation instead",
        { family },
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      await wi.patchIssue(client, projectId, a.iid, { addLabels: [a.label] });
      return ctxLib.textResult({ iid: a.iid, added: a.label });
    });
  },
};
