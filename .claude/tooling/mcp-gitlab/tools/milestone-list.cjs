// VENDORED from agent-core@v2.49.0 — do not edit here; open a task in agent-core
/*
 * tools/milestone-list.cjs — lists project milestones (#257's own Scope
 * line), optionally filtered by state.
 *
 * PAGINATION (#330): used to be a single, unpaginated page — a project with
 * more milestones than GitLab's own default 20-row page holds silently lost
 * the rest, with no signal that happened. Paginates to the end via
 * gitlab.cjs's own `restPaginated` (#327's shared helper).
 *
 * `maxPages` (#355's sweep of the tools #330/#343 touched): optional
 * pass-through to `restPaginated`'s own `opts.maxPages`. Before this, an
 * exhausted page-guard here threw a refusal telling the caller to "raise
 * maxPages explicitly" with no such parameter reachable through this tool's
 * own `inputSchema` at all — the identical dead end `pipeline_list` had
 * before its own #355 fix. Full pagination stays the default, unchanged.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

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
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
    },
    additionalProperties: false,
  },
  async handler(args) {
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const query = {};
      if (args && typeof args.state === 'string' && args.state.trim() !== '') query.state = args.state;
      const opts = {};
      if (args && Number.isInteger(args.maxPages) && args.maxPages > 0) opts.maxPages = args.maxPages;
      const list = await restPaginated(client, ctxLib.projectPath(projectId, '/milestones'), query, opts);
      return ctxLib.textResult({ milestones: list.map(shapeMilestone) });
    });
  },
};
