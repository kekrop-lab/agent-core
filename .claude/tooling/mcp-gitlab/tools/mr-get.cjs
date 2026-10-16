// VENDORED from agent-core@v2.15.3 — do not edit here; open a task in agent-core
/*
 * tools/mr-get.cjs — the "mr_get" tool (#255, child of the mcp-gitlab
 * server Issue #248). Reads one merge request's own fields.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity: "the role is fixed at process launch ... never
 * read from a call argument"). This tool's inputSchema therefore has no
 * host/projectId/role/secretsDir property at all: even if a caller's
 * arguments object still carried one (a stale client, a copy-pasted call),
 * it is simply never read.
 *
 * PERMISSION-MATRIX NAMING GAP (flagged, not invented around): no
 * ROLE_TOOL_MATRIX / READ_TOOLS entry names "mr_get" (#262's own
 * READ_TOOLS is currently `['health']` only, an explicit allow-list, never
 * a naming convention). Per this Task's own dispatch instruction, this is
 * named in the implementing Coder's summary for the Architect to route,
 * exactly like #257/#254's own gaps — no entry is invented here.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'mr_get',
  description: 'Reads one merge request\'s own fields (title, description, state, draft, diff_refs, sha, web_url, ...).',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to read.' },
    },
    required: ['mrIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('"mrIid" must be a positive integer.');

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const res = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`) });

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 181.
      return {
        isError: false,
        content: [{ type: 'text', text: JSON.stringify(res.json) }],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_get refused: ${reason}` }] };
}
