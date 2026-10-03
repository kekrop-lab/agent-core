// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/report-open.cjs — `report_open`: creates the draft execution-report
 * comment on a Task at its first dispatch (#254, `docs/task-report.md`'s
 * "Recorded live" principle). Architect-only per this Task's own reading of
 * `docs/task-report.md` (the report's live-recorded fields are "known only to
 * the orchestrating Architect at dispatch time") — see this Task's own
 * dispatch summary for the permission-matrix consequence of that reading.
 *
 * REUSES AN EXISTING OPEN DRAFT INSTEAD OF REFUSING (#513) — the invariant
 * this Task exists to enforce is "one Task, one kekrop-task-report/1 note",
 * at write time, never by a later sweep. #510's own measurement found 24
 * Tasks group-wide carrying exactly this shape: one orphaned DRAFT (left by
 * a `report_open` whose owning session died before ever calling
 * `report_finalize`) plus one later, genuinely finalized report — meaning a
 * SECOND `report_open` call for the same Task, issued once the work was
 * redone, had to have succeeded despite the draft already sitting there.
 * `report_finalize` (see its own header) can NEVER create a note — it
 * refuses outright when `findReportNote` comes back empty and always writes
 * back to the SAME note id it found — so the only tool that can ever CREATE
 * a `kekrop-task-report/1` note is this one. The old code refused
 * unconditionally on any existing match, so the only way a second, distinct
 * note could ever have been minted was this call's own duplicate check being
 * satisfied one call late — the redo's `report_open` call landing at a
 * moment nothing on the CALLER's side still remembered the earlier, crashed
 * dispatch. Rather than keep hunting the exact historical trigger (a
 * project-side dispatch mistake re-treating a stuck `status::impl` Task as
 * "newly entering the frontier", a GitLab-side read lag, or any other
 * one-off), this Task closes the whole CLASS at the one place capable of
 * enforcing the invariant unconditionally, regardless of what the caller
 * believes: this tool itself now treats "an OPEN draft already exists" as
 * the ordinary "the work is being resumed" case, not a conflict — it reuses
 * that draft (refreshing `branch`/`issue` to this call's own values, since a
 * genuine redo may have cut a fresh branch) and returns it, `reused: true`,
 * rather than ever minting a second note. Nothing is ever deleted by this
 * path, so the hard constraint this Task inherits from #510/
 * `docs/task-report.md`'s Data Principles — a draft's own live-recorded
 * `dispatches[]` windows (`started`/`ended` are eyewitness facts, never
 * recomputable) must never be silently dropped — holds by construction: the
 * SAME note, dispatches and all, is simply handed back, never replaced.
 * A genuinely FINALIZED report (`draft: false`) is a different case
 * entirely — calling `report_open` again once a Task's report is already
 * closed out is a real caller mistake, not a resumed dispatch, and still
 * refuses exactly as before ("report-already-open").
 *
 * A tighter race — two `report_open` calls for the SAME Task whose own
 * `listNotes` reads both land before either write does — is not the
 * mechanism #510 measured (every one of its 24 pairs shows the orphaned
 * draft chronologically well before the eventual finalized report, never
 * two notes born together) and is not closed here: this project's own
 * dispatch model (`core/workflow.md` §11, "the round loop") calls
 * `report_open` at most once per Task per round, and its concurrency is
 * always ACROSS distinct Tasks, never two overlapping dispatches of the
 * SAME one. Left named, not silently assumed away, rather than solved for a
 * scenario this Task's own measurement gives no evidence of.
 *
 * `branch` NOW ACCEPTS EXPLICIT `null` (agent-core Task #517), reversing the
 * write-side refusal Task #490 deliberately left in place when it widened
 * the STORED document schema to admit `branch: null` (that Task's own words:
 * "this widened type only lets the document schema describe an already-
 * existing historical fact honestly; it grants no new write path"). #490's
 * own 6 measured cases were all HISTORICAL — reports finalized before this
 * field's write-time enforcement existed — with no live Task ever needing to
 * OPEN one that way. #517 closes that gap: a decision-only Task, never
 * dispatched to an execution role, genuinely has no branch to diff, yet
 * `item_close`'s own gate still requires every Task to carry a FINALIZED
 * report — the write path this file refused was the only thing standing
 * between such a Task and ever closing at all. `null` is validated (never
 * merely tolerated) by `validateBranchArgument`, shared with the new
 * `report_correct_branch` repair tool — see that function's own header in
 * `tools/lib/report-schema.cjs` for the full three-defect account, including
 * why an obviously bogus string (`"null"`/`"none"`) is refused rather than
 * silently stored.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const { REPORT_SCHEMA, findReportNote, validateBranchArgument } = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_open',
  description:
    'Creates the draft kekrop-task-report/1 comment on a Task at its first dispatch. If the Task ' +
    'already carries an OPEN (draft) report note — the redo of a dispatch whose earlier session died ' +
    'before ever finalizing — this REUSES that same note (refreshing branch/issue to this call\'s own ' +
    'values) and returns it with "reused": true, rather than minting a second one (#513: the ' +
    'one-Task-one-report invariant is enforced here, at write time, never by deleting anything — the ' +
    'existing draft\'s own dispatches[] always survive untouched). Still refuses outright if the Task\'s ' +
    'report is already FINALIZED (draft:false) — call report_append_dispatch or report_finalize for an ' +
    'in-progress one instead. "branch" accepts explicit null (#517) for a decision-only Task that never ' +
    'grew one — never an empty/whitespace string, and never an obviously bogus placeholder ("null"/"none", ' +
    'case/whitespace-insensitive), both refused loudly rather than stored as if they were a real branch name.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer', description: 'The Task iid the report belongs to.' },
      issue: { type: ['integer', 'null'], description: 'The parent Issue iid, or null if the Task is standalone.' },
      branch: {
        type: ['string', 'null'],
        description:
          'The Task branch name, e.g. task/254-mcp-execution-report, or explicit null when this Task never had ' +
          'one (a decision-only Task, never dispatched to an execution role). Never an empty/whitespace string, ' +
          'and never the literal string "null"/"none" (case/whitespace-insensitive) — both refused outright; pass ' +
          'null itself instead of a string spelling of "no branch".',
      },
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
    const branchCheck = validateBranchArgument(branch);
    if (!branchCheck.ok) {
      return errorResult(`${branchCheck.rule}: ${branchCheck.reason}`);
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const existing = findReportNote(notes);
    if (existing) {
      if (existing.report.draft !== true) {
        return errorResult(
          `report-already-open: Task #${taskIid} already carries a ${REPORT_SCHEMA} comment (note id ${existing.note.id}, ` +
            `draft=${existing.report.draft}) — call report_append_dispatch or report_finalize instead of report_open again`,
        );
      }

      // #513: an OPEN draft already exists — treat this as a resumed
      // dispatch (the earlier session that opened it died before ever
      // finalizing) and reuse it, never mint a second note. `dispatches[]`
      // and every other already-recorded field pass through untouched;
      // only `branch`/`issue` are refreshed to this call's own values, on
      // the chance a genuine redo cut a fresh branch.
      const branchChanged = existing.report.branch !== branch;
      const issueChanged = existing.report.issue !== issue;
      let reused = existing.report;
      if (branchChanged || issueChanged) {
        const refreshed = Object.assign({}, existing.report, { branch, issue });
        const persisted = await persistReport(client, ctx.projectId, taskIid, existing.note.id, refreshed);
        if (!persisted.ok) {
          return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
        }
        reused = refreshed;
      }
      return okResult({
        noteId: existing.note.id,
        report: reused,
        reused: true,
        branchChanged,
        issueChanged,
        reason:
          `Task #${taskIid} already carried an OPEN ${REPORT_SCHEMA} draft (note id ${existing.note.id}) — ` +
          'reused it instead of creating a second report note' +
          (branchChanged || issueChanged ? "; branch/issue refreshed to this call's own values" : ''),
      });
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
    // #486: the single validate-then-persist chokepoint — never
    // renderReportComment + createNote called directly here any more.
    const persisted = await persistReport(client, ctx.projectId, taskIid, null, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    return okResult({ noteId: persisted.note.id, report, reused: false });
  }),
};
