// VENDORED from agent-core@v2.55.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/report-persist.cjs — `persistReport`, the ONE chokepoint every
 * report write path goes through (agent-core Task #486, pinned decision 2:
 * "One chokepoint, not seven patches"). Before this Task, seven different
 * tools (`report_open`, `report_append_dispatch`, `report_patch_dispatch`,
 * `report_finalize`, `report_correct_mined_fields`,
 * `report_correct_authored_text`, `report_correct_dispatch_entry`) each
 * called `renderReportComment` + `createNote`/`updateNote` on their own —
 * seven places a "someone forgot to validate before writing" defect could
 * hide, and did: the shipped JSON Schema
 * (`schemas/kekrop-task-report-1.schema.json`) was never actually applied
 * at runtime, only hand-mirrored, unevenly, across `report-schema.cjs`.
 *
 * TWO DELIBERATELY DIFFERENT BARS, NEVER CONFLATED — the write-time SHAPE
 * bar every persist goes through, and the close-time COMPLETENESS bar only
 * `item_close` applies:
 *
 *   - `validateReportForPersist` (this file, used by `persistReport` on
 *     EVERY write) checks SHAPE alone: the base document schema always, and
 *     — once `report.draft === false` — the finalized profile's own
 *     `required` list (`kekrop-task-report-1-finalized.schema.json`), which
 *     only proves every field the schema names is PRESENT as a key. It
 *     never applies `report-schema.cjs`'s hand-coded completeness rules
 *     (review/qa-null-only-when-undispatched, mr-null-only-when-outcome-
 *     present, the token-split presence rule) — see why below.
 *   - `report-finalize.cjs`'s own handler separately refuses (before ever
 *     calling `persistReport`) when mining left route/timing/pipelines/code
 *     null with no matching `assertedFields` entry (pinned decision 5:
 *     "report_finalize REFUSES, naming the field path") — a rule scoped to
 *     THAT tool's own mining/escalation flow, not a generic persist-time
 *     check every OTHER report write would also have to satisfy.
 *   - `item-close.cjs`'s own Task-arm gate (pinned decision 7) is the ONE
 *     place `report-schema.cjs`'s `validateFinalizedCompleteness` (review/
 *     qa/mr/token-split) actually runs — reusing `validateReportForPersist`
 *     for the shape half, then adding the completeness half on top.
 *
 * WHY THE HAND-CODED COMPLETENESS RULES ARE A CLOSE-TIME GATE, NOT A
 * WRITE-TIME ONE (the actual reason this split exists, recorded here rather
 * than left to be rediscovered): `report_correct_mined_fields`'s own
 * "outcome" correction target (#347 rework r1) exists PRECISELY so a report
 * finalized without an outcome — the ordinary case when `code.commits` was
 * expected to be nonzero, discovered zero only after mining ran — can be
 * given one AFTER the fact, before the Task is ever closed. If
 * `persistReport` refused every finalize/correction write against the
 * completeness bar, that CORRECTION workflow could never begin: the
 * INITIAL `report_finalize` call that intentionally leaves "mr: null,
 * outcome: absent" as a to-be-corrected interim state would itself be
 * refused, before there is anything left to correct. The pinned decision's
 * own wording for the close-time gate ("Closing a Task refuses when ...
 * that report does not pass the finalized profile") is the one place this
 * methodology actually commits to gating on completeness — `persistReport`
 * commits only to the DOCUMENT always being schema-shaped, which every
 * write, including an intentionally-incomplete interim one, already is.
 *
 * `persistReport` does exactly three things, in order, and refuses (never
 * writes anything) the instant the first fails:
 *   1. validates `report` against `validateReportForPersist` (shape only,
 *      see above);
 *   2. renders the note body (`renderReportComment`);
 *   3. writes it — `createNote` when `noteId` is absent (the `report_open`
 *      case), `updateNote` otherwise.
 *
 * Returns `{ok: true, note}` on success, or the SAME `{ok: false, rule,
 * reason, ...}` refusal shape every other validator in `report-schema.cjs`
 * already returns — a calling tool handler turns that straight into
 * `errorResult`, exactly as it already does for every other validator's
 * refusal; there is nothing tool-shaped about this module's own result, on
 * purpose, so a caller never has to special-case "this refusal came from
 * the persist chokepoint".
 */

'use strict';

const { createNote, updateNote } = require('./notes.cjs');
const { renderReportComment } = require('./report-schema.cjs');
const { validateReportDocument, validateFinalizedReport } = require('./report-schema-store.cjs');

/**
 * Validates `report`'s SHAPE ALONE (no write, no completeness rule) —
 * exposed so a caller that needs to fail BEFORE doing anything else
 * expensive can call it directly, and so `item-close.cjs`'s own gate can
 * run this same shape check as the first half of its own, stricter
 * "close-ready" check. `persistReport` below always runs this first.
 */
function validateReportForPersist(report) {
  const baseCheck = validateReportDocument(report);
  if (!baseCheck.ok) return baseCheck;

  if (report.draft === false) {
    const finalizedCheck = validateFinalizedReport(report);
    if (!finalizedCheck.ok) return finalizedCheck;
  }

  return { ok: true, rule: 'report-persist' };
}

/**
 * Validates, renders and writes `report` — the ONLY place any of the seven
 * report tools ever calls `renderReportComment` + `createNote`/`updateNote`.
 * `noteId` absent (or `null`/`undefined`) means "create" (`report_open`'s own
 * case, the ONE call site never operating on an already-existing note);
 * every other caller passes the report note's own id and this always
 * updates in place.
 */
async function persistReport(client, projectId, taskIid, noteId, report) {
  const check = validateReportForPersist(report);
  if (!check.ok) return check;

  const body = renderReportComment(report);
  const note = noteId
    ? await updateNote(client, projectId, taskIid, noteId, body)
    : await createNote(client, projectId, taskIid, body);

  return { ok: true, rule: 'report-persist', note };
}

module.exports = {
  validateReportForPersist,
  persistReport,
};
