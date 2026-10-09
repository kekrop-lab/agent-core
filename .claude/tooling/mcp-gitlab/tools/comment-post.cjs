// VENDORED from agent-core@v2.13.0 — do not edit here; open a task in agent-core
/*
 * tools/comment-post.cjs — `comment_post`: a free-prose comment on a Task —
 * no schema, unvalidated beyond "non-empty" (#254's own Task text: "free
 * prose, no schema, unvalidated"). Distinct from a report or park comment,
 * and out of scope for merge-request discussion threads (the MR Task).
 * Architect-only — see report-open.cjs's header for the permission-matrix
 * reasoning this shares with every other tool in this family.
 *
 * A create response with no note id (#676, measured at #678). A body of
 * quick actions and nothing else creates no note. MEASURED, 2026-10-01, from
 * the Architect identity against the live GitLab CE instance (server run from
 * source; source of record: Task #678's own comments 44019 and 44021): the
 * create-note POST answers HTTP 202 Accepted with a JSON body
 * `{"commands_changes": {...}, "summary": ["..."]}` — `commands_changes` an
 * object (empty when the command could not apply, e.g. `/subscribe` while
 * already subscribed: `{}` + "Could not apply subscribe command."; applied:
 * `{"subscription_event":"subscribe"}` + "Subscribed to notifications."),
 * `summary` an array of strings — and NO `id`, `body` or `note` key. (The
 * earlier read-back failure `GET .../notes/undefined ... "note_id is invalid"`
 * was this same response lacking an `id`.) Whether a body mixing text and a
 * command also yields a note is still assumed from the existing behaviour and
 * unchanged here.
 *
 * Behaviour: a create response with no integer `id` is returned as
 * `{noteCreated: false, statusCode, responseBody}` — the status and the raw
 * response text verbatim, with no read-back request. A response that names a
 * note is verified and returned as `{noteId}`, exactly as before. No
 * quick-action parsing happens here: "no note" is detected from the response,
 * never from the body text. The measured shape is locked by
 * scripts/contract-check.cjs's violationsForCommentPostCommandOnly —
 * self-test-only, since reproducing it live needs a POST and that script
 * never mutates the real tracker.
 */

'use strict';

const { postNote } = require('./lib/notes.cjs');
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
    const out = await postNote(client, ctx.projectId, taskIid, text);
    if (!out.noteCreated) {
      return okResult({ noteCreated: false, statusCode: out.statusCode, responseBody: out.responseBody });
    }
    return okResult({ noteId: out.note.id });
  }),
};
