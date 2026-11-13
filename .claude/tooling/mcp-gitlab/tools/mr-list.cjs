// VENDORED from agent-core@v2.30.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-list.cjs — the "mr_list" tool (#255, child of the mcp-gitlab
 * server Issue #248). Lists merge requests on a project, optionally
 * filtered by source/target branch and state, paginated.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 *
 * PERMISSION-MATRIX NAMING GAP (flagged, not invented around): no
 * ROLE_TOOL_MATRIX / READ_TOOLS entry names "mr_list" (#262's own
 * READ_TOOLS is currently `['health']` only). Named in the implementing
 * Coder's summary for the Architect to route, exactly like #257/#254.
 *
 * `maxPages` (#355's sweep): optional pass-through to `fetchAllPages`'s own
 * `opts` (a thin delegate onto `restPaginated`) — closes the dead end this
 * tool's own guard-exhaustion refusal used to be (naming "maxPages" while
 * this tool's `inputSchema` exposed no such property). Full pagination
 * stays the default.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { fetchAllPages } = require('./lib/mr-support.cjs');

const VALID_STATES = ['opened', 'closed', 'merged', 'all'];

module.exports = {
  name: 'mr_list',
  description: 'Lists merge requests on a project, optionally filtered by sourceBranch/targetBranch/state, paginated.',
  inputSchema: {
    type: 'object',
    properties: {
      sourceBranch: { type: 'string', description: 'Optional filter.' },
      targetBranch: { type: 'string', description: 'Optional filter.' },
      state: { type: 'string', enum: VALID_STATES, description: 'Optional filter, default "opened".' },
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
    },
    required: [],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (a.state !== undefined && !VALID_STATES.includes(a.state)) {
      return refusal(`"state" must be one of ${JSON.stringify(VALID_STATES)}, got: ${JSON.stringify(a.state)}`);
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const opts = {};
      if (Number.isInteger(a.maxPages) && a.maxPages > 0) opts.maxPages = a.maxPages;

      const items = await fetchAllPages(
        client,
        ctxLib.projectPath(projectId, '/merge_requests'),
        {
          source_branch: a.sourceBranch,
          target_branch: a.targetBranch,
          state: a.state || 'opened',
        },
        opts,
      );

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 520.
      const summary = items.map((mr) => ({
        iid: mr.iid,
        title: mr.title,
        state: mr.state,
        draft: mr.draft,
        source_branch: mr.source_branch,
        target_branch: mr.target_branch,
        web_url: mr.web_url,
      }));

      return {
        isError: false,
        content: [{ type: 'text', text: `OK: mr_list found ${summary.length} merge request(s).\n${JSON.stringify(summary)}` }],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_list refused: ${reason}` }] };
}
