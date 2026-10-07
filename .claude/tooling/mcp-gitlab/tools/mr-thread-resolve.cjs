// VENDORED from agent-core@v2.11.2 — do not edit here; open a task in agent-core
/*
 * tools/mr-thread-resolve.cjs — the "mr_thread_resolve" tool (#255, child of
 * the mcp-gitlab server Issue #248). Marks one discussion RESOLVED — never
 * unresolved (this whole family is additive/forward-only, matching the
 * "only the thread's author resolves it" resolution-authority rule,
 * workflow.md §6).
 *
 * PERMISSION-MATRIX NAMING GAP — HISTORICAL, RESOLVED (#335). The paragraph
 * that used to stand here described a real, historical mismatch: an early
 * `ROLE_TOOL_MATRIX` entry keyed on "thread_resolve" while this tool is
 * actually named "mr_thread_resolve", so the entry never matched. That gap
 * is long closed — `ROLE_TOOL_MATRIX` keys on this tool's real name — and
 * #335 went further: `mr_thread_resolve` now ACTUALLY ENFORCES own-thread
 * authorship, via `narrowResolveOwnThreadOnly` (policy.cjs) fed a live
 * `context.threadAuthorRole` that `server.cjs`'s own
 * `resolveThreadAuthorRoleContext` resolves BEFORE this handler ever runs —
 * two live, read-only GitLab reads (who authored the thread, who is
 * actually calling), compared directly, no project-specific config, no
 * per-call session-identity channel needed (see that function's own header
 * for the full mechanism). This tool ITSELF still makes no authorship check
 * of its own — that enforcement point is, and stays, the permission GATE in
 * front of it, not this handler's own body, exactly like
 * tools/labels-ensure.cjs and tools/label-create.cjs never call
 * checkToolPermission themselves either — but "not enforced by ANYONE",
 * true when this paragraph was first written, is no longer true today.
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
    'it, and only after verifying the fix (workflow.md §6). Own-thread authorship IS enforced (#335) — the ' +
    'permission gate in front of this handler compares who actually authored the thread against who is ' +
    'actually calling, both read live from GitLab — but this handler itself performs no such check.',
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
