// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/report-correct-mined-fields.cjs — `report_correct_mined_fields`
 * (#344, scope item 2): the ONLY way to change a mined field
 * (route/timing/review/qa/pipelines/code) on a Task's report AFTER it has
 * already been finalized. `report_finalize` refuses a second call outright
 * once `draft` is already `false`, and `report_patch_dispatch` reaches
 * `dispatches[]` only — before this tool, a mined field botched at close
 * time (agent-core Task #333's own close: the whole `fields` argument was
 * dropped by a malformed call) was permanent; the measured values had to be
 * recorded as an ordinary comment next to the report, which no dashboard
 * reads (#333's own "Correction record" comment is the live example).
 *
 * NEVER A SILENT OVERWRITE. Every accepted call appends ONE entry to the
 * report's own `corrections[]` array (additive, optional — absent on a
 * report that predates this Task, no schema version bump) naming `at`
 * (server-stamped, never caller-supplied), the caller's own `reason`, and —
 * for every field this call touched — BOTH the superseded `from` value and
 * the new `to` value. See `tools/lib/report-schema.cjs`'s own decision
 * record on `applyMinedFieldsCorrection` for the full reasoning, including
 * why this is a deliberately DIFFERENT answer from #337's "a dispatch
 * window's `started`/`ended` stay permanently uncorrectable once written" —
 * in short: `started`/`ended` are eyewitness facts about an instant that
 * can never be remeasured once missed, while every mined field is a
 * computation over already-immutable tracker history that can be re-run
 * correctly at any later time, so correcting one is not a second guess
 * about what happened, it is re-applying the same deterministic mining
 * procedure `docs/task-report.md` already documents.
 *
 * ONLY EVER APPLIES TO AN ALREADY-FINALIZED REPORT. A report still in
 * draft has no need for this tool at all — its mined fields are not yet
 * committed to anything, and the ordinary path (another `report_finalize`
 * call, which itself refuses once `draft` is already `false`) does not
 * apply either. Calling this tool against a draft report is refused,
 * naming the report_finalize/report_append_dispatch tools it should use
 * instead.
 *
 * `fields` is validated by `validateMinedFieldsCorrection`
 * (`tools/lib/report-schema.cjs`) — required, must be a non-empty object
 * (never the `"none"` sentinel `report_finalize` accepts: "nothing to
 * mine" is not a meaningful thing to say about a correction, which by
 * definition names something) — every present value checked against the
 * exact same per-field shapes `report_finalize` already enforces, so a
 * prose string or a wrong-shaped nested object is refused here exactly the
 * way it would be at finalize time. `fields` is REQUIRED unless `outcome`
 * (below) is given instead — a call naming neither is refused exactly as
 * before (`mined-fields-required`).
 *
 * `outcome` (#347 rework r1, scope item 2) is a SEPARATE, optional argument
 * — not a member of `fields`, since `outcome` was deliberately excluded
 * from `MINED_FIELDS` (`validateOutcome`'s own header in
 * `tools/lib/report-schema.cjs`) — that lets THIS tool set/correct it on an
 * already-finalized report, the one gap `report_finalize` alone could never
 * close: a report finalized before its `outcome` was known (or with the
 * wrong one) had no way back to a correct value, because `outcome` is not
 * in `MINED_FIELDS` and `report_finalize` itself refuses a second call
 * outright once `draft` is already `false`. Honours the identical guard
 * `report_finalize` applies — accepted only when the code.commits value
 * THIS resulting report will carry (the just-corrected `fields.code` when
 * this same call also corrects it, otherwise the report's own already-
 * persisted `code.commits`) is exactly `0` — via the SAME
 * `validateOutcome` function `report_finalize` uses, so the shape/precondition
 * rules can never drift apart between the two call sites. Recorded into the
 * SAME `corrections[].fields` map as any other corrected key, under the key
 * `"outcome"`, with the identical `{from, to}` / superseded-value-retained
 * discipline.
 *
 * Architect-only — see report-open.cjs's header for the permission-matrix
 * reasoning; this tool sits in the exact same family as report_open/
 * report_append_dispatch/report_patch_dispatch/report_finalize.
 *
 * `adoptionEntryText`/`followUpsText` (#350): a correction never touches
 * either one, and needs no explicit recovery step to preserve them any
 * more — since they now live as ordinary fields on `found.report` itself
 * (inside the JSON fence, not in the surrounding prose), the plain
 * `Object.assign({}, report)` that `applyMinedFieldsCorrection` already
 * performs carries them across untouched, exactly the same way it carries
 * across every other field this call does not name. Before #350 this call
 * had to explicitly re-parse the two prose paragraphs the note already
 * carried (`extractAdoptionAndFollowUps`) and re-thread them back into
 * `renderReportComment`'s own second argument, purely so the write did not
 * silently drop them — a whole recovery step whose only job was working
 * around the fact that the two fields lived outside the object being
 * copied. That step, and the parser it depended on, are both gone now:
 * there is nothing left to recover.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateNonEmptyString,
  validateMinedFieldsCorrection,
  applyMinedFieldsCorrection,
  validateOutcome,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_correct_mined_fields',
  description:
    'Corrects one or more mined fields (route/timing/review/qa/pipelines/code) and/or "outcome" on a ' +
    'Task\'s ALREADY-FINALIZED report — the only tool that may ever change one after report_finalize has ' +
    'run. Never a silent overwrite: every call appends one entry to the report\'s own "corrections" array ' +
    'recording "at" (server-stamped), the caller\'s own "reason", and — for every field touched, "outcome" ' +
    'included — both the superseded "from" value and the new "to" value; the superseded value is ' +
    'retained, never dropped. Refuses if the report is not open, if it is still a draft (use ' +
    'report_finalize or report_append_dispatch instead), if "reason" is missing/empty, if BOTH "fields" ' +
    'and "outcome" are omitted (nothing to correct), if "fields" is present but an empty object or the ' +
    'literal string "none", if fields carries an unrecognized key or a value that does not match its ' +
    'schema shape (an unmeasured mined number must be 0, never null — the identical per-field validation ' +
    'report_finalize already applies), or if "outcome" is malformed or is supplied while the resulting ' +
    'report\'s own code.commits is not exactly 0 (the identical validateOutcome guard report_finalize ' +
    'already applies).',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      reason: {
        type: 'string',
        description: 'Required — why this correction is being made, e.g. what was wrong and how the new value was obtained.',
      },
      fields: {
        type: 'object',
        description:
          'The corrected mined-field value(s) (any subset of route/timing/review/qa/pipelines/code). Never the ' +
          'literal string "none" — that sentinel only means something at report_finalize. Required unless ' +
          '"outcome" is given instead — a call naming neither is refused.',
      },
      outcome: {
        type: ['object', 'null'],
        description:
          'Optional — sets/corrects the report\'s "outcome" ({"value":"no-change"} or ' +
          '{"value":"absorbed","absorbedBy":<iid>}, or null to clear it). Only accepted when the resulting ' +
          'report\'s own code.commits is exactly 0 (the just-corrected fields.code when this same call also ' +
          'corrects it, otherwise the report\'s own already-persisted code.commits) — the same precondition ' +
          'report_finalize applies.',
      },
    },
    required: ['taskIid', 'reason'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, reason, fields } = args;
    const hasOutcome = Object.prototype.hasOwnProperty.call(args, 'outcome');
    const outcome = args.outcome;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }

    const reasonCheck = validateNonEmptyString('correction-reason', reason, 'reason');
    if (!reasonCheck.ok) return errorResult(`${reasonCheck.rule}: ${reasonCheck.reason}`);

    // "fields" stays required exactly as before UNLESS "outcome" is given
    // instead — a call naming neither is refused with the same
    // "mined-fields-required" wording this tool already used before
    // "outcome" existed as a correction target (#347 rework r1, item 2).
    let fieldsCheck = { ok: true };
    if (fields !== undefined || !hasOutcome) {
      fieldsCheck = validateMinedFieldsCorrection(fields);
      if (!fieldsCheck.ok) {
        return errorResult(`${fieldsCheck.rule}: ${fieldsCheck.reason}`);
      }
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== false) {
      return errorResult(
        `report-not-finalized: Task #${taskIid}'s report is still a draft (draft=true) — ` +
          'report_correct_mined_fields only ever corrects an ALREADY-finalized report; call report_finalize ' +
          '(or, while it is still open, report_append_dispatch) instead',
      );
    }

    if (hasOutcome) {
      // The SAME "this call's resulting code.commits" reasoning
      // report-finalize.cjs applies, adapted for a correction: prefer
      // fields.code when THIS SAME call also corrects it (never a value
      // some earlier, unrelated call left behind), otherwise fall back to
      // the report's own already-persisted code.commits.
      const effectiveCode = fields && fields.code !== undefined ? fields.code : found.report.code;
      const effectiveCommits =
        effectiveCode && typeof effectiveCode === 'object' && !Array.isArray(effectiveCode) && typeof effectiveCode.commits === 'number'
          ? effectiveCode.commits
          : null;
      const outcomeCheck = validateOutcome(outcome, effectiveCommits);
      if (!outcomeCheck.ok) {
        return errorResult(`${outcomeCheck.rule}: ${outcomeCheck.reason}`);
      }
    }

    // Never mutate the existing report in place before the write succeeds —
    // applyMinedFieldsCorrection builds the corrected copy (and the
    // correction entry) first, the same "build the copy, then write"
    // discipline report-patch-dispatch.cjs already follows for dispatches[].
    // adoptionEntryText/followUpsText (#350) are carried across untouched by
    // this same Object.assign copy, since they already live as ordinary
    // fields on found.report — no separate recovery step needed.
    const { report, entry } = applyMinedFieldsCorrection(
      found.report,
      fields,
      reason,
      hasOutcome ? { value: outcome === undefined ? null : outcome } : undefined,
    );

    // #486: the single validate-then-persist chokepoint.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    return okResult({ noteId: found.note.id, report, correction: entry });
  }),
};
