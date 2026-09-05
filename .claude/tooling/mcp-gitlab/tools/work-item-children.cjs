// VENDORED from agent-core@v2.0.14 — do not edit here; open a task in agent-core
/*
 * tools/work-item-children.cjs — `work_item_children` (#252). Children come
 * from the hierarchy widget, NEVER REST links (docs/gitlab-field-lessons.md: "REST
 * issues/<iid>/links returns only RELATED links, never hierarchy
 * children"). Read-only — routed via policy.cjs's READ_TOOLS, reachable by
 * every role.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'work_item_children',
  description:
    'Lists the child work items of one Task/Issue, read from the hierarchy widget (never REST links). ' +
    'Each child: {iid, title, state, type}.',
  inputSchema: {
    type: 'object',
    properties: { iid: { type: 'integer' } },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const iid = args && args.iid;
    if (!Number.isInteger(iid) || iid <= 0) {
      return ctxLib.refusedResult('work_item_children requires a positive integer "iid"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, iid);
      if (!node) return ctxLib.refusedResult(`work item #${iid} does not exist on this project`);
      const shaped = wi.shapeWorkItem(node);
      return ctxLib.textResult({ children: shaped.children });
    });
  },
};
