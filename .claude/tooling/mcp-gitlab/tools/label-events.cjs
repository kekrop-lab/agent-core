// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/label-events.cjs — the `resource_label_events` feed that becomes
 * `stage_seconds` (#257's own Scope line). Out of scope for THIS tool: the
 * mining itself — the close procedure keeps its own scripts; this tool
 * exposes the raw event feed for exactly one Issue or Task (both live on
 * the same "issues" REST surface, field-notes.md §1) or one merge request,
 * never a mined/aggregated shape.
 */

'use strict';

const ctxLib = require('../context.cjs');

const ENDPOINT_BY_ITEM_TYPE = { issue: 'issues', merge_request: 'merge_requests' };

module.exports = {
  name: 'label_events',
  description:
    'Reads the raw resource_label_events feed for one Issue/Task (itemType "issue") or one merge ' +
    'request (itemType "merge_request"), by its iid. Never mines or aggregates the feed.',
  inputSchema: {
    type: 'object',
    properties: {
      itemType: { type: 'string', enum: ['issue', 'merge_request'], description: 'Defaults to "issue".' },
      iid: { type: 'integer', description: 'The item\'s iid (Issue/Task iid, or MR iid).' },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const iid = args && args.iid;
    const itemType = (args && args.itemType) || 'issue';
    if (!Number.isInteger(iid) || iid <= 0) {
      return ctxLib.refusedResult('label_events requires a positive integer "iid"');
    }
    const endpoint = ENDPOINT_BY_ITEM_TYPE[itemType];
    if (!endpoint) {
      return ctxLib.refusedResult(`"${itemType}" is not a recognized itemType`, {
        itemType,
        allowed: Object.keys(ENDPOINT_BY_ITEM_TYPE),
      });
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/${endpoint}/${iid}/resource_label_events`),
      });
      const list = Array.isArray(res.json) ? res.json : [];
      return ctxLib.textResult({
        itemType,
        iid,
        events: list.map((e) => ({
          id: e.id,
          action: e.action,
          label: e.label && e.label.name,
          createdAt: e.created_at,
          userId: e.user && e.user.id,
        })),
      });
    });
  },
};
