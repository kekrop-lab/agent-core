// VENDORED from agent-core@v2.0.10 — do not edit here; open a task in agent-core
/*
 * tools/comment-post.cjs — `comment_post`: a free-prose comment on a Task —
 * no schema, unvalidated beyond "non-empty" (#254's own Task text: "free
 * prose, no schema, unvalidated"). Distinct from a report or park comment,
 * and out of scope for merge-request discussion threads (the MR Task).
 * Architect-only — see report-open.cjs's header for the permission-matrix
 * reasoning this shares with every other tool in this family.
 */

'use strict';

const { createNote } = require('./lib/notes.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'comment_post',
  description: 'Posts a free-prose comment on a Task (not an MR thread). No schema, no validation beyond non-empty text.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      text: { type: 'string' },
    },
    required: ['taskIid', 'text'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, text } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (typeof text !== 'string' || text.trim() === '') {
      return errorResult('text is required and must be a non-empty string');
    }
    const note = await createNote(client, ctx.projectId, taskIid, text);
    return okResult({ noteId: note.id });
  }),
};
