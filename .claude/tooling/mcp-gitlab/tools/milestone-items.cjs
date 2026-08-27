// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/milestone-items.cjs — the items assigned to one milestone, Issues
 * and Tasks alike (#257's own Scope line: "milestone_items (open items,
 * Issues and Tasks alike)"). GitLab's own
 * `/projects/:id/milestones/:milestone_id/issues` endpoint already returns
 * both work-item types — a Task is addressable through the issues REST
 * surface — so no separate Task-specific call is
 * needed. Returns the full item list AND the open-only subset, since the
 * release checklist wants "any item still open" while other callers may
 * want the complete membership.
 */

'use strict';

const ctxLib = require('../context.cjs');

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #289 rework r3, line 181.
function shapeItem(it) {
  return {
    iid: it.iid,
    title: it.title,
    state: it.state,
    type: it.issue_type || it.type,
    webUrl: it.web_url,
  };
}

module.exports = {
  name: 'milestone_items',
  description: 'Lists the Issues/Tasks assigned to one milestone (by numeric "id"), plus the open-only subset.',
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
      return ctxLib.refusedResult('milestone_items requires a positive integer "milestoneId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/milestones/${milestoneId}/issues`),
      });
      const list = Array.isArray(res.json) ? res.json : [];
      const items = list.map(shapeItem);
      const openItems = items.filter((it) => it.state === 'opened');
      return ctxLib.textResult({ items, openItems });
    });
  },
};
