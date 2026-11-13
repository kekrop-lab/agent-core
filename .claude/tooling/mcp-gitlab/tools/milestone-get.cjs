// VENDORED from agent-core@v2.31.0 — do not edit here; open a task in agent-core
/*
 * tools/milestone-get.cjs — reads one milestone by its numeric project-level
 * id (the "id" field a list/create response carries — NOT the "iid" shown
 * in the UI/URL; #257's own Scope line).
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'milestone_get',
  description: 'Reads one milestone by its numeric "id" (not the display "iid").',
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
      return ctxLib.refusedResult('milestone_get requires a positive integer "milestoneId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/milestones/${milestoneId}`),
      });
      const m = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 181.
      return ctxLib.textResult({
        id: m.id,
        iid: m.iid,
        title: m.title,
        description: m.description,
        state: m.state,
        dueDate: m.due_date,
        startDate: m.start_date,
        webUrl: m.web_url,
      });
    });
  },
};
