// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * tools/report-append-dispatch.cjs — `report_append_dispatch`: appends one
 * entry to a Task's open `kekrop-task-report/1` report (#254). This is the
 * ONLY place the token-split cross-field invariants
 * (`core/task-close.md`'s own Data Principles) are enforced, because
 * `dispatches[]` is the only place the split lives. Architect-only — see
 * report-open.cjs's header for the permission-matrix reasoning.
 *
 * `started` is STAMPED BY THIS SERVER, from its own clock, at the moment
 * this call is handled — never a caller input (#349; superseded #337's
 * "accept a caller value, cross-check it against the server clock"
 * compromise, which #349 measured as still letting a wrong-but-plausible
 * value through silently and permanently, since `report_patch_dispatch`
 * never touches `started` once appended). See `report-schema.cjs`'s
 * `nowIso()` for the full decision record. `ended` is always persisted
 * `null` (window open) at append time — `report-patch-dispatch.cjs` is the
 * only place that ever closes it, also from the server's own clock, never
 * from a caller-supplied timestamp.
 *
 * `report-patch-dispatch.cjs` — a SEPARATE tool, deliberately not folded
 * into this one — is the only place that closes an already-appended
 * entry's `ended` and/or merges its measured token split; this module only
 * ever CREATES a new entry, never edits one already appended (see
 * report-schema.cjs's own header on the validate/apply split for the
 * reasoning).
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const { findReportNote, validateDispatchEntry, buildDispatchEntry } = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_append_dispatch',
  description:
    'Appends one dispatches[] entry (role, kind, model family+id, token split) to a Task\'s open report. ' +
    'The window\'s "started" is stamped by THIS SERVER, from its own clock, the instant this call is ' +
    'handled — it is never accepted as caller input (#349); the window always starts OPEN ("ended" is ' +
    'always persisted null at append time) and report_patch_dispatch closes it later, also from the ' +
    'server\'s own clock. The token split may be omitted/null at append time — measured after the fact and ' +
    'merged in later via report_patch_dispatch. Refuses an unrecognized model family, a partial token ' +
    'split, a tokens value that does not equal input+output+cache_read+cache_write, a cache_write_1h ' +
    'greater than cache_write, or an entry carrying any key other than role/kind/model plus the six ' +
    'token-split fields — in particular, a "started" or "ended" key on the entry is refused outright as ' +
    'an unrecognized/forbidden key: neither may ever be supplied by a caller, by design.',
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
          // NOTE (#349): "started"/"ended" are deliberately ABSENT from this
          // property list — this server stamps both itself, from its own
          // clock, never from caller input. Listing either here (even as an
          // optional property) would put the ability back within reach; see
          // report-schema.cjs's nowIso() for the full decision record.
        },
        required: ['role', 'kind', 'model'],
        // #304/#349: reconciled with report-schema.cjs's own
        // DISPATCH_ENTRY_INPUT_FIELDS (`role`/`kind`/`model` plus the six
        // token-split fields, exactly the property set above).
        // validateDispatchEntry's own "dispatch-entry-unknown-field" rule
        // stays in place as the second line for a caller invoking it
        // directly (server.cjs's own header) — `server.cjs` never validates
        // a call's own arguments against this inputSchema before invoking
        // the handler, so `additionalProperties: false` here is
        // documentation, not enforcement, on its own.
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

    // #486: the single validate-then-persist chokepoint.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    return okResult({ noteId: found.note.id, report });
  }),
};
