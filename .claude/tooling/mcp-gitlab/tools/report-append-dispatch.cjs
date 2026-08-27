// VENDORED from agent-core@v2.0.1 — do not edit here; open a task in agent-core
/*
 * tools/report-append-dispatch.cjs — `report_append_dispatch`: appends one
 * entry to a Task's open `kekrop-task-report/1` report (#254). This is the
 * ONLY place the token-split cross-field invariants
 * (`core/task-close.md`'s own Data Principles) are enforced, because
 * `dispatches[]` is the only place the split lives. Architect-only — see
 * report-open.cjs's header for the permission-matrix reasoning.
 *
 * `ended` is OPTIONAL as of #302 (gap 1): a caller MAY append an entry the
 * moment a dispatch actually fires, before it returns and while the window
 * is genuinely still open, rather than being forced to hold the append
 * until the dispatch's own end is already known. `report-patch-dispatch.cjs`
 * — a SEPARATE tool, deliberately not folded into this one — is the only
 * place that closes an already-appended entry's `ended` and/or merges its
 * measured token split; this module only ever CREATES a new entry, never
 * edits one already appended (see report-schema.cjs's own header on the
 * validate/apply split for the reasoning).
 */

'use strict';

const { listNotes, updateNote } = require('./lib/notes.cjs');
const { findReportNote, validateDispatchEntry, buildDispatchEntry, renderReportComment } = require('./lib/report-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_append_dispatch',
  description:
    'Appends one dispatches[] entry (role, kind, model family+id, window, token split) to a Task\'s ' +
    'open report. "ended" and the token split may be omitted/null at append time — a window still open ' +
    '(the dispatch has not returned yet) is recorded honestly rather than forced to wait; ' +
    'report_patch_dispatch closes them into this same entry later. Refuses an unrecognized model family, ' +
    'a partial token split, a tokens value that does not equal input+output+cache_read+cache_write, a ' +
    'cache_write_1h greater than cache_write, or an entry carrying any key other than ' +
    'role/kind/model/started/ended plus the six token-split fields.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      entry: {
        type: 'object',
        properties: {
          role: { type: 'string' },
          kind: { type: 'string', enum: ['initial', 'rework'] },
          model: {
            type: 'object',
            properties: { family: { type: 'string' }, id: { type: 'string' } },
            required: ['family', 'id'],
            // #304: this nested object was the "model" gap the Task's own
            // survey named (policy.cjs's validateModel accepts a stray key
            // silently) — closed here at the schema layer, the same way as
            // the other three, rather than hand-patched in validateModel
            // itself. Every field validateDispatchEntry/buildDispatchEntry
            // actually read is exactly {family, id} — see report-schema.cjs.
            additionalProperties: false,
          },
          started: { type: 'string' },
          // Optional (#302 gap 1): absent/null means the window is still
          // open — the dispatch this entry records has not returned yet.
          // report_patch_dispatch closes it later, into this same entry.
          ended: { type: ['string', 'null'] },
          // Flat, directly on the dispatch entry — never nested under a
          // `tokens` sub-object — matching core/task-close.md's Schema Core
          // and the shipped kekrop-task-report-1.schema.json exactly. All
          // six absent/null together means "not measured yet".
          input: { type: ['number', 'null'] },
          output: { type: ['number', 'null'] },
          cache_read: { type: ['number', 'null'] },
          cache_write: { type: ['number', 'null'] },
          cache_write_1h: { type: ['number', 'null'] },
          tokens: { type: ['number', 'null'] },
        },
        required: ['role', 'kind', 'model', 'started'],
        // #304: reconciled with report-schema.cjs's own DISPATCH_ENTRY_FIELDS
        // (`role`/`kind`/`model`/`started`/`ended` plus the six token-split
        // fields, exactly the property set above) — was previously missing
        // here, unlike report-patch-dispatch.cjs's sibling "patch" schema,
        // which already had it. validateDispatchEntry's own
        // "dispatch-entry-unknown-field" rule stays in place as the second
        // line for a caller invoking it directly (server.cjs's own header).
        additionalProperties: false,
      },
    },
    required: ['taskIid', 'entry'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, entry } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }

    const validation = validateDispatchEntry(entry);
    if (!validation.ok) {
      return errorResult(`${validation.rule}: ${validation.reason} — ${JSON.stringify(validation)}`);
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== true) {
      return errorResult(
        `report-already-finalized: Task #${taskIid}'s report is already finalized (draft=false) — a finalized report is never appended to`,
      );
    }

    const report = found.report;
    const nextSeq = (report.dispatches || []).length + 1;
    // Never Object.assign/spread the raw caller `entry` over the
    // auto-assigned `seq` — a caller-supplied `entry.seq` (or any other
    // stray key) must not be able to override it or otherwise pollute the
    // persisted entry (Task #254 rework, review round 1). buildDispatchEntry
    // copies only the known field set, by name, with `seq` always
    // auto-assigned last-writer-wins in this function's own hands.
    report.dispatches = (report.dispatches || []).concat([buildDispatchEntry(nextSeq, entry)]);

    const body = renderReportComment(report);
    await updateNote(client, ctx.projectId, taskIid, found.note.id, body);
    return okResult({ noteId: found.note.id, report });
  }),
};
