// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/report-correct-dispatch-entry.cjs — `report_correct_dispatch_entry`
 * (agent-core Task #470): the ONLY way to change a `dispatches[]` entry's
 * `role`, `kind` and/or `model` once `report_append_dispatch` has written it.
 * Modeled directly on `report-correct-mined-fields.cjs` — same shape, no new
 * genre: a mandatory non-empty `reason`, and every accepted call appends ONE
 * entry to the report's own EXISTING `corrections[]` array (reused, never a
 * second array), recording `at` (server-stamped, never caller-supplied) and,
 * for every field touched, BOTH the superseded `from` value and the new `to`
 * value — the superseded value is retained, never dropped. See
 * `tools/lib/report-schema.cjs`'s `applyDispatchEntryCorrection` for the
 * exact record shape.
 *
 * WHY THIS TOOL EXISTS AT ALL (Task #470's own origin, Task #470 comment
 * 21338's decision record — read together, this file does not repeat the
 * full reasoning). `role`/`kind`/`model` are the only three fields of a
 * dispatch entry a human types by hand, at every single dispatch — the only
 * ones where a typo is even possible — and, before this Task, they had no
 * correction path at all: `report_patch_dispatch` refuses any key outside
 * `close` and the six token-split fields; `report_correct_mined_fields`
 * reaches only route/timing/review/qa/pipelines/code; there is still no
 * delete-entry operation. The live case: Task #469's `seq1` was appended
 * with `model.family: "opus"` while the dispatch actually ran on sonnet,
 * caught within a minute and permanently unfixable until now.
 *
 * THE ONE DELIBERATE DEVIATION FROM `report_correct_mined_fields` — WORKS ON
 * A DRAFT REPORT TOO, NOT ONLY AN ALREADY-FINALIZED ONE. Decided explicitly
 * in Task #470 comment 21338, not left implicit, and NOT open for
 * re-litigation by a future "harmonize with report_correct_mined_fields"
 * edit: `report_correct_mined_fields` refuses a draft report outright,
 * because its own mined fields are not yet committed to anything while the
 * report is still open — the ordinary path there is simply another
 * `report_finalize` call. That reasoning does not reach a `dispatches[]`
 * entry's `role`/`kind`/`model` at all: those are written live, at append
 * time, long before finalize, and Task #470's own live case was found on a
 * DRAFT report, one minute after the entry was appended — requiring
 * finalization first, before a typo can be fixed, would be the wrong shape.
 * This tool therefore checks NOTHING about `found.report.draft` — it applies
 * to a dispatch entry on a draft report exactly the same way it applies to
 * one on an already-finalized report.
 *
 * WHAT STAYS EXACTLY AS BEFORE, DELIBERATELY NOT RESHAPED BY THIS TOOL:
 *   - `started`/`ended` remain permanently uncorrectable — server-stamped
 *     eyewitness facts about an instant that can never be remeasured (see
 *     `report-patch-dispatch.cjs`'s own header, and `nowIso()`'s in
 *     `report-schema.cjs`). A correction call naming either is refused
 *     outright, the identical "unrecognized/forbidden key" refusal
 *     `validateDispatchEntry`/`validateDispatchPatch` already give any other
 *     stray key.
 *   - `seq` stays immutable, and there is still no delete-entry operation.
 *   - the six token-split fields still move ONLY through
 *     `report_patch_dispatch`, with all of its own cross-field validation
 *     (all-or-null, `tokens === input+output+cache_read+cache_write`,
 *     `cache_write_1h <= cache_write`) — this tool refuses them outright by
 *     name rather than offering a second, weaker path to the same fields.
 *
 * Refuses: an unknown `seq` (no `dispatches[]` entry on this report carries
 * it), a missing/empty `reason`, a missing/empty/unrecognized-key `fields`
 * object, an unrecognized `role`/`kind`/`model` (the EXACT SAME checks
 * `report_append_dispatch` applies — never a looser copy), and a NO-OP call
 * where every supplied value already equals what is stored (a correction
 * that corrects nothing is refused rather than polluting `corrections[]`
 * with an empty-effect entry).
 *
 * Architect-only — see report-open.cjs's header for the permission-matrix
 * reasoning; this tool sits in the exact same family as report_open/
 * report_append_dispatch/report_patch_dispatch/report_correct_mined_fields.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateNonEmptyString,
  validateDispatchEntryCorrectionFields,
  dispatchEntryCorrectionIsNoop,
  applyDispatchEntryCorrection,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_correct_dispatch_entry',
  description:
    'Corrects one or more of "role"/"kind"/"model" on an already-appended dispatches[] entry, identified ' +
    'by its own "seq" — the only fields a human types by hand at every dispatch, and (before this tool) the ' +
    'only ones with no correction path at all. Never a silent overwrite: every call appends one entry to the ' +
    'report\'s own EXISTING "corrections" array (reused, never a second array) recording "at" ' +
    '(server-stamped), the caller\'s own "reason", and — for every field touched — both the superseded ' +
    '"from" value and the new "to" value; the superseded value is retained, never dropped. DELIBERATE ' +
    'DEVIATION from report_correct_mined_fields (Task #470 comment 21338, not open for re-litigation): this ' +
    'tool works on a DRAFT report as well as a finalized one — the live case that motivated it was found on a ' +
    'draft, a minute after the entry was appended, and requiring finalization first would be the wrong shape. ' +
    'Refuses an unknown "seq", a missing/empty "reason", a missing/empty/unrecognized-key "fields" object, an ' +
    'unrecognized "role"/"kind"/"model" (the exact same checks report_append_dispatch applies), a call trying ' +
    'to set "started"/"ended"/"seq" or any of the six token-split fields (those stay exactly as before — ' +
    '"started"/"ended" permanently uncorrectable, "seq" immutable, the token split moves only through ' +
    'report_patch_dispatch), and a no-op call where every supplied value already equals what is stored.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      seq: { type: 'integer', description: "The dispatches[] entry's own seq, as returned by report_append_dispatch. Never changed by this call." },
      reason: {
        type: 'string',
        description: 'Required — why this correction is being made, e.g. what was wrong and how the right value was determined.',
      },
      fields: {
        type: 'object',
        description:
          'The corrected value(s) — an object naming at least one of role/kind/model. Never started/ended/seq or any ' +
          'of the six token-split fields; those are refused outright.',
      },
    },
    required: ['taskIid', 'seq', 'reason', 'fields'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, seq, reason, fields } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (!Number.isInteger(seq) || seq <= 0) {
      return errorResult('seq is required and must be a positive integer');
    }

    const reasonCheck = validateNonEmptyString('correction-reason', reason, 'reason');
    if (!reasonCheck.ok) return errorResult(`${reasonCheck.rule}: ${reasonCheck.reason}`);

    const fieldsCheck = validateDispatchEntryCorrectionFields(fields);
    if (!fieldsCheck.ok) {
      return errorResult(`${fieldsCheck.rule}: ${fieldsCheck.reason}`);
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }

    // Deliberately NO draft check here — see this file's own header, "THE
    // ONE DELIBERATE DEVIATION FROM report_correct_mined_fields": this tool
    // applies identically whether the report is still open or already
    // finalized.
    const report = found.report;
    const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
    const index = dispatches.findIndex((d) => d.seq === seq);
    if (index === -1) {
      return errorResult(
        `dispatch-not-found: Task #${taskIid}'s report carries no dispatches[] entry with seq ${seq} — known seqs: ` +
          JSON.stringify(dispatches.map((d) => d.seq)),
      );
    }

    if (dispatchEntryCorrectionIsNoop(dispatches[index], fields)) {
      return errorResult(
        `dispatch-entry-correction-noop: every value in "fields" already equals what dispatches[] entry seq ${seq} ` +
          `already carries — a correction that corrects nothing is refused rather than added to corrections[]`,
      );
    }

    const { report: correctedReport, entry } = applyDispatchEntryCorrection(report, seq, index, fields, reason);

    // #486: the single validate-then-persist chokepoint.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, correctedReport);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    return okResult({ noteId: found.note.id, report: correctedReport, correction: entry });
  }),
};
