// VENDORED from agent-core@v2.0.5 — do not edit here; open a task in agent-core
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
 * NOT A SILENT SUCCESS ON AN ALREADY-TERMINAL PIPELINE (#361's own Scope,
 * item 4). This module reads the pipeline's CURRENT status first (the same
 * `GET .../pipelines/:id` `pipeline-get.cjs` already uses) and refuses,
 * naming the actual status found, BEFORE ever issuing the cancel POST, when
 * that status is not one of the "active"/cancelable ones. This precheck-then-
 * act shape is a deliberate design choice, not an oversight: this Task's own
 * dispatch could not empirically verify, from the Coder role, what GitLab's
 * `POST .../cancel` response body itself looks like for an ALREADY-terminal
 * pipeline (no MCP tool existed yet to call it live, and the operation is
 * Architect-only besides — `field-notes.md`'s own header: an operation with
 * no matching tool is an escalation, never grounds to assemble a raw call by
 * hand, even for verification purposes). Reading the CURRENT status via the
 * already-proven `GET` path needs no such assumption at all, and a
 * nonexistent pipeline id is caught by the identical `GET` 404 —
 * `asToolResult` turns that into a refusal exactly like every other tool in
 * this family, no extra code needed here.
 *
 * The "active"/cancelable status vocabulary below (created,
 * waiting_for_resource, preparing, pending, running, scheduled) is this
 * repository's OWN already-live-verified GitLab status list
 * (`scripts/contract-check.cjs`'s `validStatuses` for a pipeline object,
 * covering the same field this module reads) minus the terminal values
 * (success, failed, canceled, skipped, manual) — never invented here.
 * `manual` is treated as non-cancelable/terminal-for-this-purpose: it is a
 * pipeline waiting on a person to trigger it, not "running or stuck" (this
 * Task's own framing of the gap), and this module does not assume GitLab's
 * cancel semantics for that state without a live check it has no channel to
 * perform.
 *
 * NOT ATOMIC — THE RACED PATH IS A NAMED, UNVERIFIED GAP, NOT A HIDDEN ONE.
 * The precheck GET and the cancel POST above are two separate HTTP
 * round-trips, not one atomic operation. If the pipeline turns terminal in
 * the gap between them (a real, if narrow, window), the precheck's own read
 * is already stale by the time the POST goes out, and the code falls
 * through to issuing it anyway. In that raced case this module forwards
 * whatever GitLab's own live cancel response contains, verbatim, rather
 * than re-detecting the now-terminal state locally — and that forwarded
 * response shape is exactly the live `POST .../cancel`-on-an-already-
 * terminal-target behaviour this Task could not verify empirically (see
 * above: no channel existed to provoke it). It remains unverified against a
 * real GitLab instance for this one raced path specifically; the precheck
 * only closes the non-raced majority case, not this one.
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
