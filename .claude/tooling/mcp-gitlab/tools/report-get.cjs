// VENDORED from agent-core@v2.0.2 — do not edit here; open a task in agent-core
/*
 * tools/report-get.cjs — `report_get`: returns a Task's parsed
 * kekrop-task-report/1 report object, and NOTHING else — never the
 * surrounding conversation (that is `comments_list`'s job; "reads are
 * separate tools ... neither returns the other's content", #254's own Task
 * text). A read tool, not yet added to `policy.cjs`'s `READ_TOOLS` — see
 * this Task's own dispatch summary for why that entry was left for the
 * Architect to add rather than invented here.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const { findReportNote } = require('./lib/report-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_get',
  description: "Returns a Task's parsed kekrop-task-report/1 report object. Refuses if the Task carries no report comment.",
  inputSchema: {
    type: 'object',
    properties: { taskIid: { type: 'integer' } },
    required: ['taskIid'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-found: Task #${taskIid} carries no kekrop-task-report/1 comment`);
    }
    return okResult({ noteId: found.note.id, report: found.report });
  }),
};
