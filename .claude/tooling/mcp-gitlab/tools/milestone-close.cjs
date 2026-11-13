// VENDORED from agent-core@v2.31.1 — do not edit here; open a task in agent-core
/*
 * tools/milestone-close.cjs — closes a milestone, refusing while any item
 * assigned to it is still open (#257's own Scope line: "milestone_close —
 * the last refusing while any item in it is still open"). The open-item
 * check runs BEFORE the close call — a refusal here makes no mutating
 * request at all, and never closes-then-reports-a-problem.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'milestone_close',
  description: 'Closes a milestone. Refuses (no mutation made) while any item assigned to it is still open.',
  inputSchema: {
    type: 'object',
    properties: {
      milestoneId: { type: 'integer', description: 'Numeric milestone id.' },
    },
    required: ['milestoneId'],
    additionalProperties: false,
  },
  async handler(args) {
    const milestoneId = args && args.milestoneId;
    if (!Number.isInteger(milestoneId) || milestoneId <= 0) {
      return ctxLib.refusedResult('milestone_close requires a positive integer "milestoneId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const itemsRes = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/milestones/${milestoneId}/issues`),
      });
      const list = Array.isArray(itemsRes.json) ? itemsRes.json : [];
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294 (this read is a subset of rest-issue's own checked
      // fields: it.state/it.iid/it.title).
      const openItems = list.filter((it) => it.state === 'opened').map((it) => ({ iid: it.iid, title: it.title }));
      if (openItems.length > 0) {
        return ctxLib.refusedResult(
          `milestone ${milestoneId} still has ${openItems.length} open item(s) — refusing to close`,
          { openItems },
        );
      }

      const res = await client.rest({
        method: 'PUT',
        path: ctxLib.projectPath(projectId, `/milestones/${milestoneId}`),
        body: { state_event: 'close' },
      });
      const m = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294.
      return ctxLib.textResult({ id: m.id, iid: m.iid, title: m.title, state: m.state });
    });
  },
};
