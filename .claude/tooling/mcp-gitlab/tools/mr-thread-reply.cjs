// VENDORED from agent-core@v2.16.1 — do not edit here; open a task in agent-core
/*
 * tools/mr-thread-reply.cjs — the "mr_thread_reply" tool (#255, child of the
 * mcp-gitlab server Issue #248). Replies into an EXISTING discussion,
 * reusing mr-thread-create.cjs's own byte-safe recipe unchanged
 * (body-from-caller, byte-safe transport via gitlab.cjs, mandatory
 * post-verify) — but invariant 5's
 * `DiffNote` assertion "does not apply to a reply and must not fire for it —
 * a reply is never anchored on its own, only the discussion it replies into
 * can be." This tool therefore NEVER inspects the created note's `type`.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');

const NUL = String.fromCharCode(0);

module.exports = {
  name: 'mr_thread_reply',
  description:
    'Replies into an existing MR discussion thread. Never asserts DiffNote — a reply is never anchored on ' +
    'its own, only the discussion it replies into can be.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid the discussion belongs to.' },
      discussionId: { type: 'string', description: 'The discussion id to reply into.' },
      body: { type: 'string', description: 'The reply text.' },
    },
    required: ['mrIid', 'discussionId', 'body'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('"mrIid" must be a positive integer.');
    if (typeof a.discussionId !== 'string' || a.discussionId.trim() === '') return refusal('"discussionId" is required.');
    if (typeof a.body !== 'string' || a.body.trim() === '') return refusal('"body" is required.');
    if (a.body.indexOf(NUL) !== -1) {
      return refusal('body must not contain a NUL byte.');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}/discussions/${a.discussionId}/notes`),
        body: { body: a.body },
        verify: {
          expected: a.body,
          refetch: {
            method: 'GET',
            path: ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}/discussions/${a.discussionId}`),
            // The reply is appended at the end of the discussion's own notes
            // array — never matched by id (a reply tool never needs to know
            // its own id ahead of time; this stays correct whether or not
            // the write response itself echoes it back).
            // New field read here? scripts/contract-check.cjs's violationsForRest* /
            // violationsForWorkItems* must be re-derived (see that file's own
            // header) — #294 (this read is a subset of rest-mr-discussions's
            // own checked fields; note.id read below is a DIFFERENT,
            // uncovered field — see #294's header note).
            extract: (json) => {
              const notes = Array.isArray(json.notes) ? json.notes : [];
              return notes.length > 0 ? notes[notes.length - 1].body : undefined;
            },
          },
        },
      });

      return {
        isError: false,
        content: [{ type: 'text', text: `OK: mr_thread_reply added note ${res.json.id} to discussion ${a.discussionId} on !${a.mrIid}.` }],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_thread_reply refused: ${reason}` }] };
}
