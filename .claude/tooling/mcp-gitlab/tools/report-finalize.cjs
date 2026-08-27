// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/report-finalize.cjs — `report_finalize`: fills a Task's open report
 * with the mined fields (route/timing/review/qa/pipelines/code — computed
 * elsewhere, e.g. by `tooling/mine-dispatch-tokens.cjs` and the Architect's
 * own tracker reads; this module never computes them itself, per
 * `core/task-close.md`'s Data Principles), records the adoption-entry and
 * follow-ups answers, and flips `draft` to `false` (#254). Architect-only —
 * see report-open.cjs's header for the permission-matrix reasoning.
 *
 * Both the adoption-entry answer and the follow-ups answer are REQUIRED,
 * either way (a "no adoption entry: ..." / "no follow-ups" line is a valid,
 * required answer, not an omission) — `core/task-close.md`'s own "an omitted
 * answer reads as 'not checked', not as 'none'".
 *
 * REFUSES WHILE ANY `dispatches[]` ENTRY IS STILL OPEN (MR !331 review round
 * 1, #302). Once this call flips `draft` to `false`, `report_patch_dispatch`
 * refuses forever (`report-already-finalized`) — no tool is left that could
 * ever close a window still carrying `ended: null`. Checking for it HERE,
 * before that flip, is the only point an operator can still act; letting it
 * through would leave the report permanently stuck with unclosed data, the
 * exact class of problem #302 exists to close, moved one step along rather
 * than fixed. See `findOpenDispatchSeqs` (`tools/lib/report-schema.cjs`) and
 * `core/task-close.md`.
 */

'use strict';

const { listNotes, updateNote } = require('./lib/notes.cjs');
const { findReportNote, validateNonEmptyString, renderReportComment, findOpenDispatchSeqs } = require('./lib/report-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

const MINED_FIELDS = ['route', 'timing', 'review', 'qa', 'pipelines', 'code'];

module.exports = {
  name: 'report_finalize',
  description:
    'Fills the mined fields into a Task\'s open report, records the (required) adoption-entry and ' +
    'follow-ups answers, sets mr, and flips draft to false. Refuses if either answer is missing/empty, ' +
    'if the report is not open, if it is already finalized, or if any dispatches[] entry is still open ' +
    '(ended absent/null) — close it with report_patch_dispatch first.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      mr: { type: ['integer', 'null'] },
      adoptionEntryText: { type: 'string', description: 'Required either way — the entry text, or "no adoption entry: <reason>".' },
      followUpsText: { type: 'string', description: 'Required either way — the follow-up list, or "no follow-ups".' },
      fields: {
        type: 'object',
        description: 'Optional mined-field values, computed elsewhere: route, timing, review, qa, pipelines, code.',
      },
    },
    required: ['taskIid', 'mr', 'adoptionEntryText', 'followUpsText'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, mr, adoptionEntryText, followUpsText, fields } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (mr !== null && !Number.isInteger(mr)) {
      return errorResult('mr is required and must be an integer or null');
    }

    const adoptionCheck = validateNonEmptyString('adoption-entry', adoptionEntryText, 'adoptionEntryText');
    if (!adoptionCheck.ok) return errorResult(`${adoptionCheck.rule}: ${adoptionCheck.reason}`);
    const followUpsCheck = validateNonEmptyString('follow-ups', followUpsText, 'followUpsText');
    if (!followUpsCheck.ok) return errorResult(`${followUpsCheck.rule}: ${followUpsCheck.reason}`);

    if (fields !== undefined) {
      if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
        return errorResult('fields must be an object when given');
      }
      const unknown = Object.keys(fields).filter((k) => !MINED_FIELDS.includes(k));
      if (unknown.length > 0) {
        return errorResult(`fields carries unrecognized key(s) ${JSON.stringify(unknown)} — allowed: ${JSON.stringify(MINED_FIELDS)}`);
      }
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== true) {
      return errorResult(`report-already-finalized: Task #${taskIid}'s report is already finalized (draft=false)`);
    }

    // Refuse while any dispatches[] entry's window is still open (MR !331
    // review round 1, #302): once draft flips to false, report_patch_dispatch
    // refuses forever (report-already-finalized above) — there is no tool
    // left that could ever close it. Catching this HERE, before that flip,
    // is the only point an operator can still act; letting it through would
    // leave the entry permanently stuck with `ended: null`, the exact class
    // of "known but nowhere to go" data #302 exists to close, moved one step
    // along rather than fixed (core/task-close.md).
    const openSeqs = findOpenDispatchSeqs(found.report);
    if (openSeqs.length > 0) {
      return errorResult(
        `dispatch-window-open: Task #${taskIid}'s report carries dispatches[] entry(ies) with an open window ` +
          `(ended absent/null) — seq(s) ${JSON.stringify(openSeqs)}. Close them with report_patch_dispatch before finalizing.`,
      );
    }

    const report = Object.assign({}, found.report, fields || {}, { mr, draft: false });

    const body = renderReportComment(report, { adoptionEntryText, followUpsText });
    await updateNote(client, ctx.projectId, taskIid, found.note.id, body);
    return okResult({ noteId: found.note.id, report });
  }),
};
