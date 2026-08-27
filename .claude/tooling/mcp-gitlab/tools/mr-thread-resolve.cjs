// VENDORED from agent-core@v2.0.1 — do not edit here; open a task in agent-core
/*
 * tools/mr-thread-resolve.cjs — the "mr_thread_resolve" tool (#255, child of
 * the mcp-gitlab server Issue #248). Marks one discussion RESOLVED — never
 * unresolved (this whole family is additive/forward-only, matching the
 * "only the thread's author resolves it" resolution-authority rule,
 * workflow.md §6).
 *
 * PERMISSION-MATRIX NAMING GAP (flagged, not silently routed around): #262's
 * ROLE_TOOL_MATRIX narrows a tool literally named "thread_resolve" to "own
 * threads only" via narrowResolveOwnThreadOnly (policy.cjs). This Task's own
 * Scope text names the tool "mr_thread_resolve" — a different string — so
 * that narrowing rule's entry does not key onto this tool's actual name.
 * Per this Task's own dispatch instruction, no new permission-matrix entry
 * is invented here to paper over the mismatch; it is named in the
 * implementing Coder's summary for the Architect to route (the same
 * resolution #257/#254 already got). This tool therefore does not itself
 * check thread authorship — that enforcement point is out of THIS module's
 * scope regardless (policy.cjs's own header: the trusted caller resolves
 * `threadAuthorRole` from the real GitLab thread BEFORE invoking the
 * permission check, which is server-wiring this Task does not add), exactly
 * like tools/labels-ensure.cjs and tools/label-create.cjs never call
 * checkToolPermission themselves either.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'mr_thread_resolve',
  description:
    'Marks one MR discussion thread RESOLVED. There is no "unresolve" — only the thread\'s author resolves ' +
    'it, and only after verifying the fix (workflow.md §6); this tool does not itself check authorship (see ' +
    'header comment on the permission-matrix naming gap) — that is the caller\'s/session-wiring\'s duty.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid the discussion belongs to.' },
      discussionId: { type: 'string', description: 'The discussion id to resolve.' },
    },
    required: ['mrIid', 'discussionId'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('"mrIid" must be a positive integer.');
    if (typeof a.discussionId !== 'string' || a.discussionId.trim() === '') return refusal('"discussionId" is required.');

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const res = await client.rest({
        method: 'PUT',
        path: ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}/discussions/${a.discussionId}`),
        body: { resolved: true },
      });

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294 (this read is a subset of rest-mr-discussions's own
      // checked fields).
      const stillOpen = Array.isArray(res.json.notes) && res.json.notes.some((n) => n && n.resolvable === true && n.resolved !== true);
      if (stillOpen) {
        return refusal(`GitLab reports discussion ${a.discussionId} still has an unresolved note after this call.`);
      }

      return {
        isError: false,
        content: [{ type: 'text', text: `OK: mr_thread_resolve resolved discussion ${a.discussionId} on !${a.mrIid}.` }],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_thread_resolve refused: ${reason}` }] };
}
