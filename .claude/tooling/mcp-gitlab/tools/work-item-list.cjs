// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/work-item-list.cjs — `work_item_list` (#252). Filtered reads
 * (state, labels, milestone, parent) for the sweeps the Architect runs.
 * "parent" is answered from the hierarchy widget (work-items.cjs's own
 * fetchWorkItemNodeByIid, the same primitive work_item_children uses),
 * never a REST-side filter GitLab's issues-list endpoint does not offer;
 * every other filter maps onto that endpoint's own REST query params.
 * Read-only — routed via policy.cjs's READ_TOOLS, reachable by every role.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'work_item_list',
  description:
    'Lists Tasks/Issues filtered by state ("opened"/"closed"), labels (array, ANDed), milestoneTitle, and/or ' +
    'parent (iid — children of one parent, read from the hierarchy widget). Each result: {iid, title, state, ' +
    'type, labels, milestone}.',
  inputSchema: {
    type: 'object',
    properties: {
      state: { type: 'string', description: 'Optional GitLab state filter ("opened"/"closed").' },
      labels: { type: 'array', items: { type: 'string' }, description: 'Optional label names, ANDed.' },
      milestoneTitle: { type: 'string', description: 'Optional milestone TITLE (GitLab\'s own issues-list filter is title-based, not id-based).' },
      parent: { type: 'integer', description: 'Optional parent iid — restricts results to that parent\'s children.' },
    },
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (a.labels !== undefined && !Array.isArray(a.labels)) {
      return ctxLib.refusedResult('"labels" must be an array of label names when given');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      if (a.parent !== undefined && a.parent !== null) {
        const fullPath = await wi.fetchProjectFullPath(client, projectId);
        const parentNode = await wi.fetchWorkItemNodeByIid(client, fullPath, a.parent);
        if (!parentNode) return ctxLib.refusedResult(`parent #${a.parent} does not exist on this project`);
        const shapedParent = wi.shapeWorkItem(parentNode);
        let children = shapedParent.children;
        if (typeof a.state === 'string' && a.state.trim() !== '') {
          // Children come from the hierarchy widget (GraphQL), so each
          // child's own `state` carries GraphQL's WorkItemState enum
          // ("OPEN"/"CLOSED") — never `a.state`'s REST vocabulary
          // ("opened"/"closed", this tool's own documented input shape).
          // Comparing them directly always disagreed and returned an empty
          // list with no refusal (#286) — translate the filter value first.
          const wantedState = wi.graphqlStateFromRestFilter(a.state);
          if (!wantedState) {
            return ctxLib.refusedResult(`"state" must be "opened" or "closed" when given, got ${JSON.stringify(a.state)}`);
          }
          children = children.filter((c) => c.state === wantedState);
        }
        if (Array.isArray(a.labels) && a.labels.length > 0) {
          // The hierarchy widget's own children payload carries no label list
          // (children come from the hierarchy widget, which this project's
          // queries deliberately keep minimal) —
          // a label-filtered parent-scoped read fetches each child's own
          // parsed labels via work_item_get's own primitive rather than
          // widening the shared hierarchy query for every other caller.
          const filtered = [];
          for (const c of children) {
            // eslint-disable-next-line no-await-in-loop -- one small child list per call, deliberately serial
            const childNode = await wi.fetchWorkItemNodeByIid(client, fullPath, c.iid);
            const childShaped = childNode ? wi.shapeWorkItem(childNode) : null;
            const childLabels = childShaped
              ? [childShaped.labels.kind, childShaped.labels.status, childShaped.labels.repo].concat(childShaped.labels.others)
              : [];
            if (a.labels.every((l) => childLabels.includes(l))) filtered.push(c);
          }
          children = filtered;
        }
        return ctxLib.textResult({ items: children });
      }

      const issues = await wi.listIssues(client, projectId, {
        state: a.state,
        labels: a.labels,
        milestoneTitle: a.milestoneTitle,
      });
      return ctxLib.textResult({ items: issues.map(wi.shapeListEntry) });
    });
  },
};
