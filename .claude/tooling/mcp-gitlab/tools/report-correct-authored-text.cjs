// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
/*
 * tools/report-correct-authored-text.cjs — `report_correct_authored_text`
 * (agent-core Task #447): the ONLY way to change `adoptionEntryText` or
 * `followUpsText` on a Task's report AFTER it has already been finalized.
 * Before this tool, a single bad `report_finalize` call made an authored
 * answer permanently wrong in the one place the release checklist actually
 * reads it from — a second `report_finalize` call is refused outright once
 * `draft` is already `false`, `report_correct_mined_fields` deliberately
 * never touches either field (its own header states so explicitly), and
 * `comment_update` refuses when the `noteId` names the report comment. The
 * concrete gap: this project's own Task #427 close, where the real
 * follow-ups text failed with `HTTP 400` (a raw NUL byte in the body) and a
 * placeholder retry finalized carrying `"test"` in both fields, with no way
 * back until this tool existed.
 *
 * A DISTINCT tool from `report_correct_mined_fields`, deliberately, not an
 * extension of it — see `tools/lib/report-schema.cjs`'s own decision
 * record on `applyAuthoredTextCorrection` for the full reasoning. In short:
 * `core/task-close.md`'s Data Principles justify a MINED field's
 * correction path on the ground that it is a computation over already-
 * immutable tracker history, re-runnable to the same answer at any later
 * time. `adoptionEntryText`/`followUpsText` are not that — they are
 * AUTHORED PROSE, written by the Architect at close time from knowledge
 * that still exists afterwards (the Coder's summary, the MR description,
 * the Reviewer's threads). Correcting one is rewriting a sentence, not
 * re-running a computation — a different act, needing its own tool so a
 * tool named after "mined fields" never also silently accepts prose and
 * quietly stops meaning what its name says.
 *
 * NEVER A SILENT OVERWRITE, exactly like its sibling. Every accepted call
 * appends ONE entry to the SAME `corrections[]` array `report_correct_mined_fields`
 * already writes to (shared mechanism, `appendCorrectionEntry` in
 * `tools/lib/report-schema.cjs`), naming `at` (server-stamped, never
 * caller-supplied), the caller's own `reason`, and — for every field this
 * call touched — BOTH the superseded `from` value and the new `to` value.
 *
 * ONLY EVER APPLIES TO AN ALREADY-FINALIZED REPORT. A report still in
 * draft has no need for this tool — `report_finalize` itself takes both
 * answers, required, non-empty, every time.
 *
 * `fields` is validated by `validateAuthoredTextCorrection`
 * (`tools/lib/report-schema.cjs`) — required, an object naming at least one
 * of `adoptionEntryText`/`followUpsText`, each present value a non-empty
 * string (the identical shape `report_finalize` already requires of both).
 * No `"none"` sentinel here — unlike `report_finalize`'s `fields`, there is
 * no "genuinely nothing to correct" case to name: a caller with nothing to
 * correct simply does not call this tool.
 *
 * Architect-only — same family, same reasoning, as
 * report_open/report_append_dispatch/report_patch_dispatch/report_finalize/
 * report_correct_mined_fields.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateNonEmptyString,
  validateAuthoredTextCorrection,
  applyAuthoredTextCorrection,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_correct_authored_text',
  description:
    'Corrects "adoptionEntryText" and/or "followUpsText" on a Task\'s ALREADY-FINALIZED report — the ' +
    'only tool that may ever change either one after report_finalize has run. A DISTINCT tool from ' +
    'report_correct_mined_fields, deliberately: those are mined COMPUTATIONS over immutable tracker ' +
    'history, these two are AUTHORED PROSE the Architect writes at close time, a different kind of fact ' +
    'correctable for a different reason (a sentence can be rewritten, not "recomputed"). Never a silent ' +
    'overwrite: every call appends one entry to the SAME "corrections" array report_correct_mined_fields ' +
    'writes to, recording "at" (server-stamped), the caller\'s own "reason", and — for every field ' +
    'touched — both the superseded "from" value and the new "to" value; the superseded value is retained, ' +
    'never dropped. Refuses if the report is not open, if it is still a draft (use report_finalize ' +
    'instead), if "reason" is missing/empty, if "fields" is missing/empty or carries an unrecognized key, ' +
    'or if a present field value is not a non-empty string.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      reason: {
        type: 'string',
        description: 'Required — why this correction is being made, e.g. what was wrong and how the new text was recovered.',
      },
      fields: {
        type: 'object',
        description:
          'Required — an object naming at least one of adoptionEntryText/followUpsText, the corrected text. ' +
          'Never an empty object, never a key other than those two.',
      },
    },
    required: ['taskIid', 'reason', 'fields'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, reason, fields } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }

    const reasonCheck = validateNonEmptyString('correction-reason', reason, 'reason');
    if (!reasonCheck.ok) return errorResult(`${reasonCheck.rule}: ${reasonCheck.reason}`);

    const fieldsCheck = validateAuthoredTextCorrection(fields);
    if (!fieldsCheck.ok) {
      return errorResult(`${fieldsCheck.rule}: ${fieldsCheck.reason}`);
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== false) {
      return errorResult(
        `report-not-finalized: Task #${taskIid}'s report is still a draft (draft=true) — ` +
          'report_correct_authored_text only ever corrects an ALREADY-finalized report; call ' +
          'report_finalize instead',
      );
    }

    // Never mutate the existing report in place before the write succeeds —
    // applyAuthoredTextCorrection builds the corrected copy (and the
    // correction entry) first, the same "build the copy, then write"
    // discipline report-correct-mined-fields.cjs already follows.
    const { report, entry } = applyAuthoredTextCorrection(found.report, fields, reason);

    // #486: the single validate-then-persist chokepoint.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    return okResult({ noteId: found.note.id, report, correction: entry });
  }),
};
