// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/milestone-rename.cjs — renames a milestone (#257's own Scope line).
 * A rename is a `PUT .../milestones/:id` with a new `title` — GitLab has no
 * separate "rename" endpoint.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'milestone_rename',
  description: 'Renames a milestone (by numeric "id") to a new title.',
  inputSchema: {
    type: 'object',
    properties: {
      milestoneId: { type: 'integer', description: 'Numeric milestone id.' },
      newTitle: { type: 'string', description: 'New title.' },
    },
    required: ['milestoneId', 'newTitle'],
    additionalProperties: false,
  },
  async handler(args) {
    const milestoneId = args && args.milestoneId;
    const newTitle = args && args.newTitle;
    if (!Number.isInteger(milestoneId) || milestoneId <= 0) {
      return ctxLib.refusedResult('milestone_rename requires a positive integer "milestoneId"');
    }
    if (typeof newTitle !== 'string' || newTitle.trim() === '') {
      return ctxLib.refusedResult('milestone_rename requires a non-empty "newTitle"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'PUT',
        path: ctxLib.projectPath(projectId, `/milestones/${milestoneId}`),
        body: { title: newTitle },
      });
      const m = res.json || {};
      return ctxLib.textResult({ id: m.id, iid: m.iid, title: m.title, state: m.state });
    });
  },
};
