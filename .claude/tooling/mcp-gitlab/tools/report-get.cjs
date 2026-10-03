// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/report-get.cjs — `report_get`: returns a Task's parsed
 * kekrop-task-report/1 report object, including its `adoptionEntryText`/
 * `followUpsText` fields — never the surrounding conversation (that is
 * `comments_list`'s job; "reads are separate tools ... neither returns the
 * other's content", #254's own Task text). A read tool, not yet added to
 * `policy.cjs`'s `READ_TOOLS` — see this Task's own dispatch summary for why
 * that entry was left for the Architect to add rather than invented here.
 *
 * `adoptionEntryText`/`followUpsText` (#346, redone by #350): `report_finalize`
 * REQUIRES both, always — they are written every time a report is closed
 * (`docs/task-report.md`'s Adoption-Entry / Follow-Ups Recording sections).
 * #346 first made them readable back via a position/structure-anchored parse
 * of the surrounding prose paragraphs `renderReportComment` writes OUTSIDE
 * the JSON fence — but that rework's own review thread went on to PROVE one
 * sub-shape of that prose is permanently, mathematically unclosable (see
 * `tools/lib/report-schema.cjs`'s decision record on `renderReportComment`).
 * #350 removes the read side's whole reason to exist instead: both fields
 * now live INSIDE the JSON fence, as ordinary fields on the persisted
 * `report` object, so `extractReport`'s own `JSON.parse` already returns
 * them for free — no second parser, no prose to re-derive anything from.
 * Both fields are returned here UNCONDITIONALLY, no flag ever selects a
 * second shape of this same result (the decision on record on this Task:
 * "the report is a single comment that is read and parsed whole regardless
 * ... a flag would create two shapes of the same object"). Before a report
 * is finalized neither field has ever been written, so both come back
 * `null` — an honest absence, never an omitted key.
 *
 * `legacyAnswersUnrecoverable` (#350 rework r1): a report migrated from the
 * OLD pre-#350 prose format can carry a body with literally only ONE of the
 * two paragraph markers — a shape `report_finalize`'s own required-both
 * write path can never produce, so the one-off migration script (run once,
 * directly against this project's own already-existing reports, never
 * vendored to any consumer, and deleted by #434 once that run was done —
 * `docs/task-report.md`'s own `legacyAnswersUnrecoverable` section) refused
 * to guess which answer, if either, the surviving marker belonged
 * to. Left unmigrated, such a report would read back `adoptionEntryText:
 * null, followUpsText: null` here — silently indistinguishable from a Task
 * that simply never recorded an answer, the exact defect class this Task
 * exists to remove, now reproduced one layer down. The migration script
 * instead wrote both fields `null` PLUS this explicit boolean marker for
 * exactly the notes it could not recover; `report_get` surfaces it here,
 * unconditionally, `false` on every other report (including one that
 * predates report_finalize ever writing these fields at all) so a caller
 * never has to re-derive the distinction from the raw note body.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const { findReportNote } = require('./lib/report-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_get',
  description:
    "Returns a Task's parsed kekrop-task-report/1 report object, ALWAYS together with " +
    "adoptionEntryText and followUpsText (both null before the report is finalized — " +
    'they are ordinary fields inside the JSON fence, populated only at report_finalize ' +
    'time) and legacyAnswersUnrecoverable (true only for a report migrated from the old ' +
    'pre-#350 prose format whose single-marker shape could not be safely recovered — ' +
    'distinguishes "answers unrecoverable, legacy shape" from "no answer recorded" instead ' +
    'of leaving both read back as an indistinguishable null/null; false otherwise). Refuses ' +
    'if the Task carries no report comment.',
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
    // #350: adoptionEntryText/followUpsText already come back through
    // extractReport's own JSON.parse as ordinary report fields — normalized
    // to an explicit `null` (never `undefined`) for a report that predates
    // report_finalize ever writing them, the same "honest absence" shape
    // this tool always returned.
    const adoptionEntryText = found.report.adoptionEntryText === undefined ? null : found.report.adoptionEntryText;
    const followUpsText = found.report.followUpsText === undefined ? null : found.report.followUpsText;
    // #350 rework r1: normalized to an explicit boolean — `true` only when
    // the migration script itself set it (see this file's own header) —
    // never `undefined`, the same "honest, always-present shape" the two
    // answer fields above already get.
    const legacyAnswersUnrecoverable = found.report.legacyAnswersUnrecoverable === true;
    return okResult({ noteId: found.note.id, report: found.report, adoptionEntryText, followUpsText, legacyAnswersUnrecoverable });
  }),
};
