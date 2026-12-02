// VENDORED from agent-core@v2.43.0 — do not edit here; open a task in agent-core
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
 *
 * PAGINATION (#330): this endpoint used to be read as a single, unpaginated
 * page — a milestone with more than GitLab's own default 20-row page holds
 * silently lost the rest, with no signal that happened. Paginates to the
 * end via gitlab.cjs's own `restPaginated` (#327's shared helper).
 *
 * `maxPages` (#355's sweep): optional pass-through to `restPaginated`'s own
 * `opts.maxPages`, closing the same dead-end refusal `pipeline_list` had —
 * a guard-exhaustion message naming a parameter this tool's own
 * `inputSchema` did not expose. Full pagination stays the default.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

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
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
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
      const opts = {};
      if (args && Number.isInteger(args.maxPages) && args.maxPages > 0) opts.maxPages = args.maxPages;
      const list = await restPaginated(client, ctxLib.projectPath(projectId, `/milestones/${milestoneId}/issues`), undefined, opts);
      const items = list.map(shapeItem);
      const openItems = items.filter((it) => it.state === 'opened');
      return ctxLib.textResult({ items, openItems });
    });
  },
};
