// VENDORED from agent-core@v2.0.12 — do not edit here; open a task in agent-core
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
 * #350: both answers are written as ORDINARY FIELDS on the persisted
 * `report` object itself — `report.adoptionEntryText`/`report.followUpsText`,
 * inside the `JSON.stringify`d fence `renderReportComment` writes — never as
 * a second argument threaded past it into a surrounding prose paragraph that
 * has to be parsed back out later. See `tools/lib/report-schema.cjs`'s own
 * decision record on `renderReportComment` for why the old prose-parsing
 * read side (`extractAdoptionAndFollowUps`) is gone outright, not narrowed
 * further: one of its sub-shapes was proven, not merely suspected,
 * byte-identical to a genuinely different report.
 *
 * `fields` IS ALSO REQUIRED (#344 — agent-core Task #333's own close: a
 * malformed call that dropped `fields` entirely used to be accepted
 * silently, flipping `draft: false` with every mined field left `null`, a
 * record indistinguishable from a Task that genuinely had nothing to mine).
 * The one honest way to say "nothing to mine" is now the literal string
 * `"none"` — an omitted argument or an empty object are both refused, by
 * `validateMinedFields`/`validateMinedFieldsShape` (`tools/lib/report-schema.cjs`,
 * which also carries the full decision record for this change). Fixing an
 * already-finalized report's mined fields after the fact is a SEPARATE
 * operation, `report_correct_mined_fields` (`tools/report-correct-mined-fields.cjs`)
 * — this tool still refuses a second call outright once `draft` is already
 * `false`, unchanged.
 *
 * SWEEPS EVERY `dispatches[]` ENTRY STILL OPEN AT FINALIZE TIME, RATHER THAN
 * REFUSING (#352, superseding #302's MR !331 review round 1 answer). Once
 * this call flips `draft` to `false`, `report_patch_dispatch` refuses
 * forever (`report-already-finalized`) — no tool is left that could ever
 * close a window still carrying `ended: null` past this point; that reason
 * for acting HERE, before the flip, is unchanged from #302. What changed is
 * WHAT this call does about it: rather than refuse and hand the problem back
 * to an operator who may have nothing left to act on (a crashed session
 * leaves nothing to re-dispatch and re-close), this call closes every such
 * entry itself — `ended = started` (an honest zero-length window, never a
 * guessed positive duration) and `autoClosed: true` — and proceeds with
 * finalization. The zeroed `seq`(s), if any, are returned in the tool result
 * so the sweep is automatic but never silent. See `sweepOpenDispatchWindows`
 * (`tools/lib/report-schema.cjs`) and `core/task-close.md`.
 */

'use strict';

const { listNotes, updateNote } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateNonEmptyString,
  validateMinedFields,
  validateOutcome,
  renderReportComment,
  sweepOpenDispatchWindows,
} = require('./lib/report-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_finalize',
  description:
    'Fills the mined fields into a Task\'s open report, records the (required) adoption-entry and ' +
    'follow-ups answers, sets mr, and flips draft to false. Refuses if either answer is missing/empty, ' +
    'if fields is omitted entirely or an empty object (#344 — fields is REQUIRED: pass the mined-field ' +
    'object, or the literal string "none" when this Task genuinely has nothing to mine; a report ' +
    'finalized with no fields at all used to be indistinguishable from one deliberately declaring ' +
    'nothing to mine), if fields carries an unrecognized key or a value that does not match its schema ' +
    'shape (an unmeasured mined number must be 0, never null), if outcome is malformed (an unrecognized ' +
    'key/value, "absorbed" with no positive-integer absorbedBy, "no-change" carrying a stray absorbedBy, ' +
    'or any outcome at all when this call\'s code.commits is not exactly 0 — #347: outcome is a ' +
    'justification for the ABSENCE of a diff, never recorded alongside one), if the report is not open, ' +
    'or if it is already finalized. Any dispatches[] entry still open (ended absent/null) at this point ' +
    'is SWEPT rather than blocking the call (#352): its "ended" is set equal to its own "started" (an ' +
    'honest zero-length window) and it is marked "autoClosed": true, then finalization proceeds — the ' +
    'zeroed seq(s), if any, come back in this call\'s own result so the sweep is automatic but never ' +
    'silent. Once finalized, a mined field is corrected (never silently overwritten) only via the ' +
    'separate report_correct_mined_fields tool.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      mr: { type: ['integer', 'null'] },
      adoptionEntryText: { type: 'string', description: 'Required either way — the entry text, or "no adoption entry: <reason>".' },
      followUpsText: { type: 'string', description: 'Required either way — the follow-up list, or "no follow-ups".' },
      fields: {
        type: ['object', 'string'],
        description:
          'Required (#344) — either the mined-field object (any subset of route/timing/review/qa/pipelines/code, ' +
          'computed elsewhere) or the literal string "none" when this Task genuinely has nothing to mine. ' +
          'Omitting this argument, or passing an empty object, is refused: a record produced without an ' +
          'explicit choice here is indistinguishable from one where the mined values were silently lost.',
      },
      outcome: {
        type: ['object', 'null'],
        description:
          'Optional (#347) — the decision-without-diff outcome: {"value":"no-change"} or ' +
          '{"value":"absorbed","absorbedBy":<iid>}. Only accepted when THIS call\'s code.commits is exactly 0; ' +
          'refused otherwise. Omitted or null — the ordinary case, code.commits above 0 — means no outcome to ' +
          'record, and persists as null for backward compatibility with every report finalized before this ' +
          'field existed. Whether a named absorbedBy iid actually merged anywhere is verified later, at ' +
          'release-reconciliation time (tooling/milestone-reconcile-outcome.cjs), never by this tool.',
      },
    },
    required: ['taskIid', 'mr', 'adoptionEntryText', 'followUpsText', 'fields'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, mr, adoptionEntryText, followUpsText, fields, outcome } = args;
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

    // Validates the WHOLE `fields` argument — its own shape, every key
    // against MINED_FIELDS, and every present value against the schema
    // shape `report-schema.cjs`'s validateMinedFields owns — refusing
    // rather than repairing (Task #321): a prose string standing in for a
    // structured mined field (the failure mode that motivated this) is
    // refused HERE, before it ever reaches the persisted report.
    const fieldsCheck = validateMinedFields(fields);
    if (!fieldsCheck.ok) {
      return errorResult(`${fieldsCheck.rule}: ${fieldsCheck.reason}`);
    }

    // fields === 'none' (the #344 sentinel for "genuinely nothing to mine")
    // spreads NOTHING onto the report — never Object.assign a raw string,
    // which would iterate its character indices as if they were keys.
    // Computed here, ahead of the report-note lookup below, purely from
    // `fields` — outcome's own "populated only when code.commits == 0" rule
    // (#347) reads THIS SAME call's code.commits, never a stale figure from
    // an earlier one (a report is only ever finalized once).
    const fieldsToApply = fields === 'none' ? {} : fields;
    const codeCommitsThisCall =
      fieldsToApply.code && typeof fieldsToApply.code === 'object' && typeof fieldsToApply.code.commits === 'number'
        ? fieldsToApply.code.commits
        : null;

    // Validates the WHOLE `outcome` argument (#347) — shape, then the
    // code.commits precondition — refusing rather than repairing, same
    // discipline as the `fields` check just above, and for the same reason:
    // a malformed or premature outcome is rejected HERE, before it ever
    // reaches the persisted report.
    const outcomeCheck = validateOutcome(outcome, codeCommitsThisCall);
    if (!outcomeCheck.ok) {
      return errorResult(`${outcomeCheck.rule}: ${outcomeCheck.reason}`);
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== true) {
      return errorResult(`report-already-finalized: Task #${taskIid}'s report is already finalized (draft=false)`);
    }

    // Sweep, never refuse, any dispatches[] entry whose window is still open
    // (#352, superseding #302's MR !331 review round 1 refusal): once draft
    // flips to false, report_patch_dispatch refuses forever
    // (report-already-finalized above) — there is no tool left that could
    // ever close such an entry past this point, the same reason #302 acted
    // HERE. What changed is the response — see sweepOpenDispatchWindows's own
    // header (core/task-close.md) for why a sweep, not a refusal, is correct
    // now: closing it here, with an honest zero-length window and a visible
    // `autoClosed: true` marker, is strictly better than leaving the Task
    // unclosable over data nobody can ever supply again.
    const { dispatches: sweptDispatches, zeroedSeqs } = sweepOpenDispatchWindows(found.report);

    // outcome persists exactly as validated above — undefined normalized to
    // an explicit `null` (never left `undefined`), the same round-trip
    // safety `buildDispatchEntry`'s own "ended" comment states for the same
    // reason: JSON.stringify/parse would otherwise turn an `undefined` key
    // into one silently missing from the persisted body, on a report that
    // predates this field the same as one that simply has nothing to
    // record.
    const report = Object.assign({}, found.report, fieldsToApply, {
      mr,
      draft: false,
      dispatches: sweptDispatches,
      outcome: outcome === undefined ? null : outcome,
      // #350: ordinary fields on the persisted report itself, INSIDE the
      // JSON fence — never a second renderReportComment argument threaded
      // past it into a surrounding prose paragraph that has to be parsed
      // back out later.
      adoptionEntryText,
      followUpsText,
    });

    const body = renderReportComment(report);
    await updateNote(client, ctx.projectId, taskIid, found.note.id, body);
    // zeroedSeqs (#352): the seq(s) the sweep above closed, `[]` when none
    // were open — always present so a caller never has to guess whether an
    // empty list means "nothing was open" or "the field was omitted".
    return okResult({ noteId: found.note.id, report, zeroedSeqs });
  }),
};
