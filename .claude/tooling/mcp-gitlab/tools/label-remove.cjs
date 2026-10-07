// VENDORED from agent-core@v2.11.2 — do not edit here; open a task in agent-core
/*
 * tools/label-remove.cjs — `label_remove` (#253). Removes ONE user label
 * from a Task/Issue — the removal-side twin of `label_add`, sharing the
 * same structural-family refusal (`tools/lib/user-label-guard.cjs`) and the
 * same "never a full label set, never structural" doctrine documented on
 * that sibling module's own header (not repeated here).
 *
 * `follow-up` (#269) is refused here too, for a DIFFERENT reason than the
 * other structural families: those have their own dedicated removal
 * operation (item_unblock, handoff_accept, ...) this tool must stay out of
 * the way of; follow-up has none, because a provenance fact about how an
 * item was created is not something any operation "un-marks" later — see
 * `tools/lib/user-label-guard.cjs`'s header for the full reasoning.
 *
 * ARCHITECT-ONLY, same reasoning as `label_add`. Routed into policy.cjs's
 * ARCHITECT_ONLY_TOOLS in the SAME commit that adds this module.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { structuralFamilyOf } = require('./lib/user-label-guard.cjs');

module.exports = {
  name: 'label_remove',
  description:
    'Removes ONE user label from a Task/Issue — never a structural family (status::, issue::, kind::, repo::, ' +
    'blocked, handoff::, review::, qa::, follow-up), which are refused up front: follow-up is a provenance ' +
    "marker with no removal path at all, the rest move through their own dedicated operation. " +
    "Never a full label set — one name per call. Architect-only (workflow.md §3's " +
    'read-only-except-handoff::done rule for every execution role).',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to unlabel.' },
      label: { type: 'string', description: 'The user label to remove. Never a structural-family name.' },
    },
    required: ['iid', 'label'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('label_remove requires a positive integer "iid"');
    }
    if (typeof a.label !== 'string' || a.label.trim() === '') {
      return ctxLib.refusedResult('label_remove requires a non-empty "label"');
    }
    const family = structuralFamilyOf(a.label);
    if (family) {
      return ctxLib.refusedResult(
        `"${a.label}" belongs to the structural "${family}" family — label_remove is for user labels only; use ` +
          "that family's own dedicated operation instead",
        { family },
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      await wi.patchIssue(client, projectId, a.iid, { removeLabels: [a.label] });
      return ctxLib.textResult({ iid: a.iid, removed: a.label });
    });
  },
};
