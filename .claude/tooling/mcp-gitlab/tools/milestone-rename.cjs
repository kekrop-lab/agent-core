// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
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
      const milestonePath = ctxLib.projectPath(projectId, `/milestones/${milestoneId}`);
      // Post-write verify (#282, gitlab.cjs's own verify mechanic) — same
      // empirically-confirmed default as milestone_create's own verify (see
      // that tool's comment): a Milestone title strips only trailing
      // newlines, which is exactly what the default note-body prediction
      // already accounts for.
      const res = await client.rest({
        method: 'PUT',
        path: milestonePath,
        body: { title: newTitle },
        verify: {
          field: 'title',
          expected: newTitle,
          refetch: { method: 'GET', path: milestonePath, extract: (json) => json.title },
        },
      });
      const m = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294.
      return ctxLib.textResult({ id: m.id, iid: m.iid, title: m.title, state: m.state });
    });
  },
};
