// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/report-patch-dispatch.cjs — `report_patch_dispatch`: the second beat
 * of `core/task-close.md`'s two-beat scheme (#302 gap 1). Patches ONE
 * already-appended `dispatches[]` entry, identified by its own `seq`
 * (assigned by `report-append-dispatch.cjs` when the entry was first
 * created) — never appends a new entry, and never touches
 * `role`/`kind`/`model`/`started`/`seq`, which are `report_append_dispatch`'s
 * own live-recorded facts and stay exactly as first written.
 *
 * WHY A SEPARATE TOOL, NOT `report_finalize` TAKING THE WHOLE LIST (#302's
 * own Architect decision, recorded here rather than left implicit): making
 * the token split (and the window close) land only at finalize time
 * re-creates the exact failure the two-beat scheme exists to prevent — a
 * session that dies between the dispatch returning and the Task's eventual
 * close loses the correction entirely, and the report is stuck with the
 * open/null values `report_append_dispatch` honestly wrote at dispatch time.
 * A dedicated per-entry patch operation lets the correction be applied the
 * moment it is KNOWN (when the dispatch returns, and again whenever the
 * token split is later measured), independent of when the Task itself
 * closes.
 *
 * DELIBERATELY NARROW (#302's own "do not widen the tool family" instruction
 * — a patch operation must not become a general "edit any part of the
 * report" tool, mirroring why `comment_update` refuses to touch the report
 * note at all): the only fields a patch may ever carry are `ended` and the
 * six FLAT token-split fields — see `tools/lib/report-schema.cjs`'s
 * `validateDispatchPatch`/`applyDispatchPatch`, the same validate/apply
 * split `report-append-dispatch.cjs` already uses for its own entry shape.
 * This inputSchema's own `additionalProperties: false` documents that
 * narrowness but does not ENFORCE it — `server.cjs` never validates a call's
 * arguments against a tool's `inputSchema` before invoking its handler (MR
 * !331 review round 1). `validateDispatchPatch` therefore refuses a
 * forbidden key (`role`/`kind`/`model`/`started`/`seq`, or any other stray
 * property) itself, at the point that actually runs, naming the offending
 * key(s) — the same "reject unknown input keys" discipline
 * `report-finalize.cjs`'s own `fields`/`MINED_FIELDS` check already applies.
 *

 * Architect-only — see report-open.cjs's header for the permission-matrix
 * reasoning; this tool sits in the exact same family as report_open/
 * report_append_dispatch/report_finalize.
 */

'use strict';

const { listNotes, updateNote } = require('./lib/notes.cjs');
const { findReportNote, validateDispatchPatch, applyDispatchPatch, renderReportComment } = require('./lib/report-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'report_patch_dispatch',
  description:
    'Patches ONE already-appended dispatches[] entry, identified by its own "seq" — merging in the ' +
    'window close ("ended") and/or the measured token split. Never creates a new entry, and never touches ' +
    'role/kind/model/started/seq, which stay exactly as report_append_dispatch first recorded them live. ' +
    'Refuses an unknown seq, a patch carrying any key other than "ended" or the six token-split fields ' +
    '(role/kind/model/started/seq included), a patch that sets neither "ended" nor a full token split, a ' +
    'partial token split, a tokens value that does not equal input+output+cache_read+cache_write, or a ' +
    'cache_write_1h greater than cache_write.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      seq: { type: 'integer', description: "The dispatches[] entry's own seq, as returned by report_append_dispatch." },
      patch: {
        type: 'object',
        properties: {
          ended: { type: ['string', 'null'] },
          // Flat, directly on the patch — never nested under a `tokens`
          // sub-object — matching the persisted entry shape exactly. All six
          // absent/null together is accepted (a patch that only closes
          // "ended"); ALL six present together is the only other accepted
          // shape — never partial.
          input: { type: ['number', 'null'] },
          output: { type: ['number', 'null'] },
          cache_read: { type: ['number', 'null'] },
          cache_write: { type: ['number', 'null'] },
          cache_write_1h: { type: ['number', 'null'] },
          tokens: { type: ['number', 'null'] },
        },
        additionalProperties: false,
      },
    },
    required: ['taskIid', 'seq', 'patch'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, seq, patch } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (!Number.isInteger(seq) || seq <= 0) {
      return errorResult('seq is required and must be a positive integer');
    }

    const validation = validateDispatchPatch(patch);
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
        `report-already-finalized: Task #${taskIid}'s report is already finalized (draft=false) — a finalized report is never patched`,
      );
    }

    const report = found.report;
    const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
    const index = dispatches.findIndex((d) => d.seq === seq);
    if (index === -1) {
      return errorResult(
        `dispatch-not-found: Task #${taskIid}'s report carries no dispatches[] entry with seq ${seq} — known seqs: ` +
          JSON.stringify(dispatches.map((d) => d.seq)),
      );
    }

    // Never mutate the existing array/entry in place before the write
    // succeeds — build the patched copy first, exactly like
    // report-append-dispatch.cjs never spreads the raw caller entry over
    // its own persisted shape.
    const patchedDispatches = dispatches.slice();
    patchedDispatches[index] = applyDispatchPatch(patchedDispatches[index], patch);
    report.dispatches = patchedDispatches;

    const body = renderReportComment(report);
    await updateNote(client, ctx.projectId, taskIid, found.note.id, body);
    return okResult({ noteId: found.note.id, report });
  }),
};
