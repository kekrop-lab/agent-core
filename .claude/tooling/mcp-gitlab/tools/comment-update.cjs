// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/comment-update.cjs — `comment_update`: edits a Task's own free-prose
 * comment in place (#254's own Task text: "free prose, no schema,
 * unvalidated"). Never targets a report/park comment — enforced here, not
 * merely asserted: the target note's OWN content is fetched and checked for
 * either schema tag (`kekrop-task-report/1`, `kekrop-task-park/1`) before
 * the edit is allowed, and the call is refused if either matches (Task #254
 * rework, review round 1 — a bare "the caller already knows what note this
 * is" comment left the actual overwrite unguarded: `report_append_dispatch`/
 * `report_finalize` own the report note, and `park_ask`/`park_answer` own a
 * park note, exclusively — these are the Task's own telemetry and its
 * question/answer trace (`docs/task-report.md`, `workflow.md` §11), not
 * ordinary comments, and free text overwriting either has no recovery path.
 * Architect-only — see report-open.cjs's header for the permission-matrix
 * reasoning this shares with every other tool in this family.
 */

'use strict';

const { listNotes, updateNote } = require('./lib/notes.cjs');
const { extractReport, REPORT_SCHEMA } = require('./lib/report-schema.cjs');
const { extractPark, PARK_SCHEMA } = require('./lib/park-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'comment_update',
  description:
    "Edits a Task's existing free-prose comment in place by noteId. No schema, no validation beyond " +
    'non-empty text. Refuses when noteId names the report or a park question/answer.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      noteId: { type: 'integer' },
      text: { type: 'string' },
    },
    required: ['taskIid', 'noteId', 'text'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, noteId, text } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (!Number.isInteger(noteId) || noteId <= 0) {
      return errorResult('noteId is required and must be a positive integer');
    }
    if (typeof text !== 'string' || text.trim() === '') {
      return errorResult('text is required and must be a non-empty string');
    }

    // Refuse in place on the Task's own structured notes — its telemetry
    // (the report) and its question/answer trace (a park comment) — before
    // ever attempting the edit. A note that has already been deleted or
    // never existed is not this guard's concern: it falls through to
    // updateNote below and surfaces GitLab's own 404 refusal, unchanged.
    const notes = await listNotes(client, ctx.projectId, taskIid);
    const target = notes.find((n) => n.id === noteId);
    if (target) {
      if (extractReport(target.body)) {
        return errorResult(
          `protected-note-report: noteId ${noteId} carries the Task's own ${REPORT_SCHEMA} execution report — ` +
            'comment_update never edits it; use report_append_dispatch/report_finalize instead',
        );
      }
      if (extractPark(target.body)) {
        return errorResult(
          `protected-note-park: noteId ${noteId} carries a ${PARK_SCHEMA} question/answer — ` +
            'comment_update never edits it; use park_ask/park_answer instead',
        );
      }
    }

    const note = await updateNote(client, ctx.projectId, taskIid, noteId, text);
    return okResult({ noteId: note.id });
  }),
};
