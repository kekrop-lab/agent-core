// VENDORED from agent-core@v2.11.4 — do not edit here; open a task in agent-core
/*
 * tools/pipeline-cancel.cjs — `pipeline_cancel` (#361). Cancels one running
 * or stuck pipeline (`POST projects/:id/pipelines/:pipeline_id/cancel`) —
 * the write counterpart `pipeline_retry.cjs`'s own header describes as
 * missing: `pipeline_retry`/`job_retry` only ever act on ALREADY-FINISHED
 * work, so nothing in this family could stop a pipeline that is still
 * running. `field-notes.md` §9 prescribes exactly this act ("cancel any
 * superseded pipelines on older commits that may still be holding slots")
 * while its own header forbids assembling a `glab`/`curl` call by hand — a
 * rule that was unperformable by construction until this Task. Architect-only
 * (`policy.cjs`'s `ARCHITECT_ONLY_TOOLS`), same authority as
 * `pipeline_retry`/`job_retry` right beside it: cancelling is the same power
 * as retrying.
 *
 * NOT A SILENT SUCCESS ON AN ALREADY-TERMINAL PIPELINE — VERIFIED, NOT MERELY
 * DESIGNED AROUND. This module reads the pipeline's CURRENT status first
 * (the same `GET .../pipelines/:id` `pipeline-get.cjs` already uses) and
 * refuses, naming the actual status found, BEFORE ever issuing the cancel
 * POST, when that status is not one of the "active"/cancelable ones. This
 * ordinary, non-raced precheck path IS live-verified: `pipeline_cancel`
 * against a pipeline already in status `success` refuses with `pipeline
 * <id> is already in a terminal state ("success") — cancel does not apply`,
 * never issuing the POST at all. A nonexistent pipeline id is caught by the
 * identical `GET` 404 — `asToolResult` turns that into a refusal exactly
 * like every other tool in this family, no extra code needed here.
 *
 * The "active"/cancelable status vocabulary below (created,
 * waiting_for_resource, preparing, pending, running, scheduled) is this
 * repository's OWN already-live-verified GitLab status list
 * (`scripts/contract-check.cjs`'s `validStatuses` for a pipeline object,
 * covering the same field this module reads) minus the terminal values
 * (success, failed, canceled, skipped, manual) — never invented here.
 * `manual` is treated as non-cancelable/terminal-for-this-purpose: it is a
 * pipeline waiting on a person to trigger it, not "running or stuck", and
 * this module does not assume GitLab's cancel semantics for that state
 * without a live check.
 *
 * NOT ATOMIC — THE RACED FALL-THROUGH PATH IS NOW LIVE-VERIFIED TOO, AND THE
 * VERIFIED RESPONSE WAS A DEFECT THIS MODULE NOW GUARDS AGAINST. The
 * precheck GET and the cancel POST above are two separate HTTP round-trips,
 * not one atomic operation: if the pipeline turns terminal in the gap
 * between them, the precheck's own read is already stale by the time the
 * POST goes out, and the code falls through to issuing it anyway. Driving
 * `POST .../pipelines/:id/cancel` directly (bypassing the precheck) against
 * an already-terminal pipeline established that GitLab answers with plain
 * HTTP 200 and the pipeline object UNCHANGED — `status` still reads
 * `"success"`, not `"canceled"` — i.e. a genuine no-op reported with a
 * success status code and a body indistinguishable in shape from a real
 * cancel's response. Forwarding that verbatim, the way this module used to,
 * would read to a caller as "cancelled" when nothing happened. The fix: a
 * fall-through POST response whose `status` comes back as one of the
 * terminal, non-`canceled` values (`success`, `failed`, `skipped`,
 * `manual` — the live-verified vocabulary above, minus `canceled` itself,
 * which is the legitimate outcome of an actual cancel) is treated as a
 * raced no-op and refused, naming the status GitLab actually returned,
 * exactly like the precheck's own refusal — never forwarded as success.
 */

'use strict';

const ctxLib = require('../context.cjs');

// Mirrors scripts/contract-check.cjs's own live-verified pipeline status
// vocabulary — never re-derived from documentation. See this file's own
// header for which values are cancelable and why "manual" is excluded.
const CANCELABLE_PIPELINE_STATUSES = [
  'created',
  'waiting_for_resource',
  'preparing',
  'pending',
  'running',
  'scheduled',
];

// Terminal, live-verified pipeline statuses MINUS "canceled" itself —
// "canceled" is the legitimate outcome of an actual cancel, so it is never
// treated as a no-op. Any of these four coming back on the fall-through POST
// response means the raced no-op this file's own header documents: the
// pipeline was already terminal by the time the POST landed, and GitLab
// answered 200 with the object unchanged rather than actually cancelling
// anything.
const NO_OP_TERMINAL_PIPELINE_STATUSES = ['success', 'failed', 'skipped', 'manual'];

module.exports = {
  name: 'pipeline_cancel',
  description:
    'Cancels one running/stuck pipeline by id. Refuses, naming the actual status found, if the pipeline is ' +
    'already in a terminal (non-cancelable) state rather than silently succeeding.',
  inputSchema: {
    type: 'object',
    properties: {
      pipelineId: { type: 'integer', description: 'Numeric pipeline id.' },
    },
    required: ['pipelineId'],
    additionalProperties: false,
  },
  async handler(args) {
    const pipelineId = args && args.pipelineId;
    if (!Number.isInteger(pipelineId) || pipelineId <= 0) {
      return ctxLib.refusedResult('pipeline_cancel requires a positive integer "pipelineId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      // Precheck — same GET pipeline-get.cjs already uses. A nonexistent
      // pipelineId 404s here and asToolResult turns that into a refusal,
      // exactly like every other tool in this family.
      const current = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/pipelines/${pipelineId}`),
      });
      const currentStatus = current.json && current.json.status;
      if (!CANCELABLE_PIPELINE_STATUSES.includes(currentStatus)) {
        return ctxLib.refusedResult(
          `pipeline ${pipelineId} is already in a terminal state ("${currentStatus}") — cancel does not apply`,
          { pipelineId, status: currentStatus },
        );
      }

      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/cancel`),
      });
      const p = res.json || {};

      // Raced fall-through: the precheck above read a cancelable status, but
      // the pipeline turned terminal before this POST landed. GitLab answers
      // such a call with plain HTTP 200 and the pipeline object UNCHANGED
      // (live-verified — see this file's own header) rather than an error,
      // so a caller reading only the HTTP status would see success. Refuse
      // instead of forwarding it, naming the status GitLab actually found —
      // "canceled" itself is excluded: that IS the legitimate outcome of a
      // real cancel, never a no-op.
      if (NO_OP_TERMINAL_PIPELINE_STATUSES.includes(p.status)) {
        return ctxLib.refusedResult(
          `pipeline ${pipelineId} turned terminal ("${p.status}") between the precheck and the cancel call — ` +
            'cancel had no effect',
          { pipelineId, status: p.status },
        );
      }

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292.
      return ctxLib.textResult({
        id: p.id,
        status: p.status,
        webUrl: p.web_url,
      });
    });
  },
};
