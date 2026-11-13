// VENDORED from agent-core@v2.31.0 — do not edit here; open a task in agent-core
/*
 * tools/report-correct-branch.cjs — `report_correct_branch` (agent-core Task
 * #517): the ONLY way to repair an already-stored `branch` value on a
 * Task's report. Unlike its `report_correct_mined_fields`/
 * `report_correct_authored_text` siblings, this tool is deliberately NOT
 * restricted to an already-finalized report — see this file's own "why no
 * draft gate" note below for the concrete case that makes that restriction
 * wrong here.
 *
 * THE DEFECT THIS CLOSES. `report_open` used to accept `branch` only as a
 * non-empty string with no validation against an obviously bogus value —
 * the literal string `"null"` (or `"none"`) was silently stored as if it
 * were a real branch name. `report_finalize` then mines against that bogus
 * ref and refuses with `code-diff-unreadable` (`tools/lib/
 * report-mining.cjs`) — correctly, since it will not record a false zero
 * diff — but nothing could ever repair the wrong value already sitting on
 * the report: `report_correct_mined_fields` reaches only route/timing/
 * review/qa/pipelines/code, `report_correct_authored_text` only
 * adoptionEntryText/followUpsText, and `report_open` itself either refuses
 * outright (a genuinely finalized report) or — since #513 — REUSES an
 * already-open draft, refreshing `branch` to whatever the CALLER passes;
 * a caller that does not yet know the stored value is wrong has nothing to
 * pass that fixes it. See `tools/lib/report-schema.cjs`'s own
 * `validateBranchArgument` header for the full three-defect account this
 * Task closes together (agent-core Tasks #515/#516 are the two concrete
 * reports this tool exists to unwedge).
 *
 * WHY NO DRAFT GATE (a deliberate divergence from report_correct_mined_
 * fields/report_correct_authored_text, both of which refuse a draft
 * report outright). The concrete case that motivated this tool is a report
 * that NEVER SUCCESSFULLY FINALIZED in the first place: `report_finalize`
 * mines BEFORE it ever calls `persistReport` (see that file's own call
 * site), so a `code-diff-unreadable` refusal leaves the report exactly as
 * `report_open` left it — still `draft: true` — with no later chance to
 * reach a "finalized" gate at all. Restricting this repair to an
 * already-finalized report would make it useless for the exact reports it
 * was built to unwedge. A correction is equally meaningful either way: a
 * wrong `branch` on a still-open draft is corrected the same way a wrong
 * one on a finalized report would be, through the same append-only
 * `corrections[]` mechanism every other correction tool in this family
 * already uses — never a silent overwrite.
 *
 * `branch` is validated by the SAME `validateBranchArgument` `report_open`
 * itself uses — a "corrected" value can never itself land back in one of
 * the same bogus shapes (empty/whitespace, or a case/whitespace-insensitive
 * `"null"`/`"none"`). `null` is an explicit, legitimate correction target
 * (the ordinary #515/#516 case: replacing the bogus string `"null"` with a
 * real `null`, recording "this Task never had a branch").
 *
 * RE-MINES `code`/`pipelines` ON A FINALIZED REPORT — Task #517 rework r1,
 * a Reviewer-found Critical, verified by execution: correcting `branch`
 * alone on an already-finalized report left `code`/`pipelines` standing as
 * a measurement against the OLD branch value, producing a self-
 * contradictory report (a null branch carrying a real diff, or the
 * reverse) that nothing else in this codebase checks for — `persistReport`
 * validates document SHAPE only, and `validateFinalizedCompleteness` (the
 * one cross-field check that exists, and it runs only inside `item_close`)
 * has no rule tying `branch` to `code`/`pipelines`. See
 * `tools/lib/report-schema.cjs`'s own `applyBranchCorrection` header for
 * the full decision record on why RE-MINING was chosen over refusing
 * outright (refusing would recreate the exact wedge this Task exists to
 * remove) and why a DRAFT report needs none of this (no measurement exists
 * yet to contradict). The re-mine reuses `mineReportFields` — the SAME
 * orchestrator `report_finalize` itself calls, never a second mining
 * implementation — against the CORRECTED branch (and this report's own
 * already-stored `mr`/`dispatches`, unaffected by this correction). A real
 * but unresolvable corrected branch (a 404 comparing against it) refuses
 * the WHOLE correction the identical way `report_finalize` itself refuses
 * an unreadable diff (`code-diff-unreadable`) — never a half-applied
 * correction that fixes `branch` while leaving `code`/`pipelines` stale.
 *
 * Architect-only — same family, same reasoning, as
 * report_open/report_append_dispatch/report_patch_dispatch/report_finalize/
 * report_correct_mined_fields/report_correct_authored_text/
 * report_correct_dispatch_entry.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateNonEmptyString,
  validateBranchArgument,
  validateMinedFieldsCorrection,
  applyBranchCorrection,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');
const { mineReportFields } = require('./lib/report-mining.cjs');
const { restPaginated } = require('../gitlab.cjs');

module.exports = {
  name: 'report_correct_branch',
  description:
    'Repairs an already-stored "branch" value on a Task\'s report — the only tool that ever changes it after ' +
    'report_open first wrote it. Applies to a report in ANY state, draft or finalized (deliberately unlike its ' +
    'report_correct_mined_fields/report_correct_authored_text siblings): the concrete case this closes is a ' +
    'report that never successfully finalized at all, because report_finalize mines the diff BEFORE it ever ' +
    'persists, so a "code-diff-unreadable" refusal (a bogus branch, e.g. the literal string "null") leaves the ' +
    'report stuck exactly as report_open left it. Never a silent overwrite: every call appends one entry to the ' +
    'SAME "corrections" array report_correct_mined_fields/report_correct_authored_text already write to, ' +
    'recording "at" (server-stamped), the caller\'s own "reason", and both the superseded "from" value and the ' +
    'new "to" value. "branch" accepts explicit null (this Task never had one) or a real non-empty branch name — ' +
    'refuses an empty/whitespace string and an obviously bogus placeholder ("null"/"none", ' +
    'case/whitespace-insensitive), the identical validation report_open itself applies, so a correction can ' +
    'never land back in one of the same bogus shapes. On an ALREADY-FINALIZED report this also RE-MINES ' +
    '"pipelines"/"code" against the corrected branch, in the SAME corrections[] entry — never leaves them ' +
    'standing as a stale measurement against the superseded branch, which would otherwise let a finalized ' +
    'report describe a branch and a diff that disagree with each other. A draft report skips this (no ' +
    'measurement exists yet to contradict). Refuses the whole correction, unchanged, if the corrected branch ' +
    'is real but unresolvable (the identical "code-diff-unreadable" refusal report_finalize itself applies).',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      reason: {
        type: 'string',
        description: 'Required — why this correction is being made, e.g. what was wrong and how the real value was determined.',
      },
      branch: {
        type: ['string', 'null'],
        description:
          'The corrected branch value — a real non-empty branch name, or explicit null when this Task never had ' +
          'one. Never an empty/whitespace string, and never the literal string "null"/"none" ' +
          '(case/whitespace-insensitive) — both refused outright.',
      },
    },
    required: ['taskIid', 'reason', 'branch'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, reason, branch } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }

    const reasonCheck = validateNonEmptyString('correction-reason', reason, 'reason');
    if (!reasonCheck.ok) return errorResult(`${reasonCheck.rule}: ${reasonCheck.reason}`);

    const branchCheck = validateBranchArgument(branch);
    if (!branchCheck.ok) {
      return errorResult(`${branchCheck.rule}: ${branchCheck.reason}`);
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }

    // Task #517 rework r1 — the invariant this whole block exists to
    // enforce: a report's "branch" and its mined "pipelines"/"code" must
    // always describe the SAME thing. A DRAFT report has never been mined
    // (report_open's own initial shape: both still null) — there is no
    // contradiction a branch correction could ever create, so no re-mine
    // is attempted here, exactly the same "no contradiction possible"
    // reasoning that already lets this tool touch a draft at all (see this
    // file's own header). An ALREADY-FINALIZED report's "pipelines"/"code"
    // already hold a real measurement against the OLD branch — correcting
    // "branch" alone would leave that stale measurement standing next to
    // the new value, so it is re-mined here, against the CORRECTED branch,
    // via the SAME mineReportFields orchestrator report_finalize itself
    // calls (never a second mining implementation) — using this report's
    // own already-stored "mr"/"dispatches", neither of which this
    // correction touches.
    let remined;
    if (found.report.draft === false) {
      let mined;
      try {
        mined = await mineReportFields(client, restPaginated, ctx.projectId, {
          taskIid,
          branch,
          mr: found.report.mr,
          dispatches: found.report.dispatches,
        });
      } catch (e) {
        // Same named, expected business-condition refusal report_finalize
        // itself applies for an unresolvable ref — never a half-applied
        // correction that fixes "branch" while leaving "pipelines"/"code"
        // stale against it.
        if (e && typeof e.message === 'string' && e.message.startsWith('code-diff-unreadable:')) {
          return errorResult(e.message);
        }
        throw e;
      }
      remined = { pipelines: mined.pipelines, code: mined.code };
      // Safety net, the same discipline report_finalize's own handler
      // applies to ITS mined output: never assumed correct just because it
      // came from report-mining.cjs rather than a caller.
      const reminedShapeCheck = validateMinedFieldsCorrection(remined);
      if (!reminedShapeCheck.ok) {
        return errorResult(`mined-output-invalid: ${reminedShapeCheck.reason}`);
      }
    }

    // Never mutate the existing report in place before the write succeeds —
    // applyBranchCorrection builds the corrected copy (and the correction
    // entry, "pipelines"/"code" included when re-mined above) first, the
    // same "build the copy, then write" discipline every other correction
    // tool in this family already follows.
    const { report, entry } = applyBranchCorrection(found.report, branch, reason, remined);

    // #486: the single validate-then-persist chokepoint — validates against
    // the base document schema (and, when this report is already
    // finalized, the finalized completeness profile too) before ever
    // writing the note.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    return okResult({ noteId: found.note.id, report, correction: entry });
  }),
};
