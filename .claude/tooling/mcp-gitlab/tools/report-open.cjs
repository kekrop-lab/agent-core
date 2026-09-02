// VENDORED from agent-core@v2.0.11 — do not edit here; open a task in agent-core
/*
 * tools/report-open.cjs — `report_open`: creates the draft execution-report
 * comment on a Task at its first dispatch (#254, `core/task-close.md`'s
 * "Recorded live" principle). Architect-only per this Task's own reading of
 * `core/task-close.md` (the report's live-recorded fields are "known only to
 * the orchestrating Architect at dispatch time") — see this Task's own
 * dispatch summary for the permission-matrix consequence of that reading.
 */

'use strict';

const { listNotes, createNote } = require('./lib/notes.cjs');
const { REPORT_SCHEMA, findReportNote, renderReportComment } = require('./lib/report-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_open',
  description:
    'Creates the draft kekrop-task-report/1 comment on a Task at its first dispatch. Refuses if a ' +
    'report comment already exists on the Task — call report_append_dispatch or report_finalize instead.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer', description: 'The Task iid the report belongs to.' },
      issue: { type: ['integer', 'null'], description: 'The parent Issue iid, or null if the Task is standalone.' },
      branch: { type: 'string', description: 'The Task branch name, e.g. task/254-mcp-execution-report.' },
    },
    required: ['taskIid', 'issue', 'branch'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, issue, branch } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (issue !== null && !Number.isInteger(issue)) {
      return errorResult('issue is required and must be an integer or null');
    }
    if (typeof branch !== 'string' || branch.trim() === '') {
      return errorResult('branch is required and must be a non-empty string');
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const existing = findReportNote(notes);
    if (existing) {
      return errorResult(
        `report-already-open: Task #${taskIid} already carries a ${REPORT_SCHEMA} comment (note id ${existing.note.id}, ` +
          `draft=${existing.report.draft}) — call report_append_dispatch or report_finalize instead of report_open again`,
      );
    }

    const report = {
      schema: REPORT_SCHEMA,
      task: taskIid,
      issue,
      branch,
      mr: null,
      route: null,
      timing: null,
      dispatches: [],
      review: null,
      qa: null,
      pipelines: null,
      code: null,
      draft: true,
    };
    const body = renderReportComment(report);
    const note = await createNote(client, ctx.projectId, taskIid, body);
    return okResult({ noteId: note.id, report });
  }),
};
