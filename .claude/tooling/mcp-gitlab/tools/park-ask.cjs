// VENDORED from agent-core@v2.20.1 — do not edit here; open a task in agent-core
/*
 * tools/park-ask.cjs — `park_ask`: posts the `kekrop-task-park/1` question
 * comment `core/workflow.md`'s "comment channel" section documents (#254).
 * Always the Architect's own act, even when a sub-session escalated — the
 * escalating role itself "mutates nothing on the tracker" (`workflow.md`);
 * see report-open.cjs's header for the permission-matrix reasoning this
 * shares with every other tool in this family.
 */

'use strict';

const { createNote } = require('./lib/notes.cjs');
const { validateAskArgs, renderQuestion } = require('./lib/park-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'park_ask',
  description:
    'Posts the kekrop-task-park/1 question comment on a Task: who asked (role), the exact status::* ' +
    'stage parked from, and the question text. Refuses an unrecognized role, a stage not shaped ' +
    'status::*, or empty text.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      role: { type: 'string' },
      stage: { type: 'string' },
      text: { type: 'string' },
    },
    required: ['taskIid', 'role', 'stage', 'text'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, role, stage, text } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    const validation = validateAskArgs({ role, stage, text });
    if (!validation.ok) return errorResult(`${validation.rule}: ${validation.reason}`);

    const asked = new Date().toISOString();
    const body = renderQuestion({ taskIid, role, stage, text, asked });
    const note = await createNote(client, ctx.projectId, taskIid, body);
    return okResult({ noteId: note.id, asked });
  }),
};
