// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-label-verify.cjs — `mr_label_verify` (#270). The verify/approval
 * sign-off tool: adds the Reviewer's or QA's own label to a merge request —
 * `review::approved` / `qa::passed` are the two labels this project
 * provisions for exactly this purpose (workflow.md §2, "signalling
 * labels"), and workflow.md §6 is explicit they live ON THE MR, never the
 * Task ("Sign-off labels (on the MR, not the Task)").
 *
 * ALREADY ROUTED, MODULE WAS MISSING (#270's own dispatch text): policy.cjs
 * has named this exact tool string in the `reviewer`/`qa` ROLE_TOOL_MATRIX
 * entries (`mr_label_verify: narrowApprovalLabelOnly`) since #262 — nothing
 * in policy.cjs changes for this Task. `narrowApprovalLabelOnly` enforces
 * WHO may add WHICH label and refuses any `action` other than `"add"`
 * (add-only, field-notes.md §1); this module supplies the actual GitLab
 * write that narrowing rule gates, never re-implementing or loosening it.
 *
 * ADD-ONLY IN THIS MODULE TOO, STRUCTURALLY — not merely left to the
 * permission layer. Every sibling tool in this family that touches a label
 * (label_add/label_remove, item_block/item_unblock) enforces its own shape
 * as a business rule independent of who is calling; this one does the same:
 * `action` must be the literal `"add"`, checked here before any network
 * call, exactly the same "defense in depth, not a duplicate of the
 * permission check" precedent narrowMrDraftOnly's own callers already rely
 * on for `mr_create`/`mr_update`.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity).
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'mr_label_verify',
  description:
    'Adds ONE verify/approval label (e.g. "review::approved", "qa::passed") to a merge request — the ' +
    'sign-off labels live ON THE MR, never the Task (workflow.md §6). "action" must be the literal "add"; ' +
    'this whole toolchain is additive-only for labels (field-notes.md §1) and this tool never removes one. ' +
    "WHO may add WHICH label is narrowed by policy.cjs's own narrowApprovalLabelOnly, not by this module.",
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request to label.' },
      action: { type: 'string', description: 'Must be the literal "add" — no removal is ever supported here.' },
      label: { type: 'string', description: 'The verify/approval label to add, e.g. "review::approved" or "qa::passed".' },
    },
    required: ['mrIid', 'action', 'label'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) {
      return ctxLib.refusedResult('mr_label_verify requires a positive integer "mrIid"');
    }
    if (a.action !== 'add') {
      return ctxLib.refusedResult('mr_label_verify may only ADD a label, never remove one', { action: a.action });
    }
    if (typeof a.label !== 'string' || a.label.trim() === '') {
      return ctxLib.refusedResult('mr_label_verify requires a non-empty "label"');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const mrPath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);
      await client.rest({ method: 'PUT', path: mrPath, body: { add_labels: a.label } });
      return ctxLib.textResult({ mrIid: a.mrIid, added: a.label });
    });
  },
};
