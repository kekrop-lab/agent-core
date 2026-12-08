// VENDORED from agent-core@v2.51.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-discussions.cjs — the "mr_discussions" tool (#255, child of the
 * mcp-gitlab server Issue #248). Returns a TRUTHFUL unresolved-thread count
 * for one MR, computed by COUNTING THREADS from the discussions list — NEVER
 * from `blocking_discussions_resolved`, which reads unconditionally `true`
 * unless the project enforces "resolve all discussions before merge".
 * This tool never fetches the MR resource itself and
 * therefore never even sees that field — it cannot be accidentally trusted.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 *
 * PERMISSION-MATRIX NAMING GAP (flagged, not invented around): no
 * ROLE_TOOL_MATRIX / READ_TOOLS entry names "mr_discussions" (#262's own
 * READ_TOOLS is currently `['health']` only). Named in the implementing
 * Coder's summary for the Architect to route, exactly like #257/#254.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { fetchAllPages, countUnresolvedDiscussions } = require('./lib/mr-support.cjs');

module.exports = {
  name: 'mr_discussions',
  description:
    'Returns a truthful unresolved-discussion count for one MR, computed by counting threads from the ' +
    'discussions list — never from blocking_discussions_resolved, which reads unconditionally true unless ' +
    'the project enforces all-discussions-resolved-before-merge.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to inspect.' },
    },
    required: ['mrIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('"mrIid" must be a positive integer.');

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const discussions = await fetchAllPages(client, ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}/discussions`));

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292.
      const report = countUnresolvedDiscussions(discussions);

      return {
        isError: false,
        content: [
          {
            type: 'text',
            text:
              `OK: mr_discussions on !${a.mrIid}: ${report.unresolvedCount} unresolved of ${report.resolvableCount} ` +
              `resolvable (${report.totalDiscussions} discussion(s) total).\n${JSON.stringify(report)}`,
          },
        ],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_discussions refused: ${reason}` }] };
}
