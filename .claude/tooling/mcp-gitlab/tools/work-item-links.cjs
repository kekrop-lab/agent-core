// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/work-item-links.cjs — `work_item_links` (#645, child of Issue #643).
 * READ tool (policy.cjs's READ_TOOLS, like work_item_children) — lists one
 * item's own RELATED links (REST `GET .../issues/:iid/links` — never
 * hierarchy children, docs/gitlab-field-lessons.md's own "REST issues/<iid>/
 * links returns only RELATED links", already quoted by work-item-children.cjs's
 * own header) and reports how they diverge from the item's own `depends-on`
 * field, in both directions, restricted to same-project `relates_to` links
 * vs internal (bare-iid) depends-on entries (`work-items.cjs`'s own
 * `computeLinkDependsOnDivergence`, shared with `work_item_link_remove`'s
 * own depends-on guard).
 *
 * `dependsOn` on the result is the SAME `{format, entries, raw}` shape
 * `work_item_get` already returns (`shapeWorkItem`'s own field) — a legacy
 * item whose depends-on text cannot be parsed reports
 * `divergence.computable:false` with a `reason`, never a fabricated empty
 * divergence list (`work-items.cjs`'s own header for the full contract).
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'work_item_links',
  description:
    'Lists every RELATED link on one Task/Issue (REST GET .../issues/:iid/links — never hierarchy children) — ' +
    'target iid, target project (a cross-project link is visible as such), target title/state, link_type, ' +
    'issue_link_id — alongside the item\'s own parsed "dependsOn" and a divergence report restricted to ' +
    'same-project relates_to links vs internal (bare-iid) depends-on entries: "linkedNotInDependsOn" (a link ' +
    'with no matching depends-on entry) and "dependsOnNotLinked" (a depends-on entry with no matching link). A ' +
    'legacy item whose depends-on cannot be parsed reports "divergence.computable":false with a reason, never an ' +
    'empty list.',
  inputSchema: {
    type: 'object',
    properties: { iid: { type: 'integer' } },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const iid = args && args.iid;
    if (!Number.isInteger(iid) || iid <= 0) {
      return ctxLib.refusedResult('work_item_links requires a positive integer "iid"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, iid);
      if (!node) return ctxLib.refusedResult(`work item #${iid} does not exist on this project`);
      const dependsOn = wi.shapeWorkItem(node).dependsOn;
      // GraphQL already proved the item exists above; a 404 from the REST
      // links read at this point would be an inconsistency between the two
      // APIs, not the ordinary "does not exist" case — fall back to an empty
      // list rather than a confusing second refusal for the same iid.
      const links = await ctxLib.probeStatus(() => wi.fetchIssueLinks(client, projectId, iid), 404, []);
      const divergence = wi.computeLinkDependsOnDivergence(dependsOn, links);
      return ctxLib.textResult({ links, dependsOn, divergence });
    });
  },
};
