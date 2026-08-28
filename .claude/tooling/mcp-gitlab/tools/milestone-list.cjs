// VENDORED from agent-core@v2.0.3 — do not edit here; open a task in agent-core
/*
 * tools/milestone-list.cjs — lists project milestones (#257's own Scope
 * line), optionally filtered by state.
 */

'use strict';

const ctxLib = require('../context.cjs');

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #289 rework r3, line 181.
function shapeMilestone(m) {
  return {
    id: m.id,
    iid: m.iid,
    title: m.title,
    description: m.description,
    state: m.state,
    dueDate: m.due_date,
    startDate: m.start_date,
    webUrl: m.web_url,
  };
}

module.exports = {
  name: 'milestone_list',
  description: 'Lists this project\'s milestones, optionally filtered by state ("active"/"closed").',
  inputSchema: {
    type: 'object',
    properties: {
      state: { type: 'string', description: 'Optional GitLab milestone state filter.' },
    },
    additionalProperties: false,
  },
  async handler(args) {
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const query = {};
      if (args && typeof args.state === 'string' && args.state.trim() !== '') query.state = args.state;
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, '/milestones'),
        query,
      });
      const list = Array.isArray(res.json) ? res.json : [];
      return ctxLib.textResult({ milestones: list.map(shapeMilestone) });
    });
  },
};
