// VENDORED from agent-core@v2.0.1 — do not edit here; open a task in agent-core
/*
 * tools/park-answer.cjs — `park_answer`: posts the `kekrop-task-park/1`
 * answer comment (#254, `core/workflow.md`'s "comment channel" section).
 * Either the user's own words, or the Architect recording them from chat on
 * the user's behalf with `recordedFromChat: true` — so a reader can always
 * tell the two apart. Architect-only — see report-open.cjs's header for the
 * permission-matrix reasoning this shares with every other tool in this
 * family.
 */

'use strict';

const { createNote } = require('./lib/notes.cjs');
const { validateAnswerArgs, renderAnswer } = require('./lib/park-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'park_answer',
  description:
    'Posts the kekrop-task-park/1 answer comment on a Task. Set recordedFromChat:true only when the ' +
    'Architect is transcribing the user\'s answer from chat, never for the user\'s own written comment. ' +
    'Refuses empty text.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      text: { type: 'string' },
      recordedFromChat: { type: 'boolean' },
    },
    required: ['taskIid', 'text'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, text, recordedFromChat } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    const validation = validateAnswerArgs({ text, recordedFromChat });
    if (!validation.ok) return errorResult(`${validation.rule}: ${validation.reason}`);

    const answered = new Date().toISOString();
    const body = renderAnswer({ taskIid, text, answered, recordedFromChat: validation.recordedFromChat });
    const note = await createNote(client, ctx.projectId, taskIid, body);
    return okResult({ noteId: note.id, answered });
  }),
};
