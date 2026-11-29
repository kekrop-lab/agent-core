// VENDORED from agent-core@v2.40.0 — do not edit here; open a task in agent-core
/*
 * tools/job-cancel.cjs — `job_cancel`. Cancels one running/stuck job by id
 * (`POST projects/:id/jobs/:job_id/cancel`) — the write counterpart to
 * `job_log`'s own read and `job_retry`'s own already-finished-work-only
 * sibling. See `pipeline-cancel.cjs`'s own header for the full rationale
 * shared by both tools (the `field-notes.md` §9 gap and the Architect-only
 * routing — not repeated in full here).
 *
 * `GET /projects/:id/jobs/:job_id` (a single job's own info, distinct from
 * `job-log.cjs`'s `/jobs/:job_id/trace`) is the precheck read; a nonexistent
 * jobId 404s there and `asToolResult` turns that into a refusal exactly like
 * every other tool in this family. This ordinary, non-raced precheck path IS
 * live-verified: `job_cancel` against a job already in status `success`
 * refuses with `job <id> is already in a terminal state ("success") —
 * cancel does not apply`, never issuing the POST at all. The
 * `CANCELABLE_JOB_STATUSES` vocabulary below is likewise live-verified for
 * THIS endpoint specifically (`GET /jobs/:job_id`), not merely carried over
 * from the pipeline one it happens to match value-for-value.
 *
 * NOT ATOMIC — same shape as `pipeline-cancel.cjs`, and its raced
 * fall-through path is now live-verified too, with the identical defect
 * found and fixed. The precheck GET and the cancel POST are two separate
 * HTTP round-trips: a job that turns terminal in the gap between them falls
 * through to the POST anyway. Driving `POST .../jobs/:job_id/cancel`
 * directly (bypassing the precheck) against an already-terminal job
 * established that GitLab answers with plain HTTP 201 and the job object
 * UNCHANGED — `status` still reads `"success"`, not `"canceled"` — the same
 * shape of no-op-reported-as-success as the pipeline endpoint, differing
 * only in the HTTP status code used (201 here vs. 200 there). This module
 * now refuses such a fall-through response instead of forwarding it, naming
 * the status GitLab actually returned — see the code below.
 */

'use strict';

const ctxLib = require('../context.cjs');

// Mirrors scripts/contract-check.cjs's own live-verified job status
// vocabulary (identical set to the pipeline one — see pipeline-cancel.cjs's
// own header for which values are cancelable and why "manual" is excluded).
const CANCELABLE_JOB_STATUSES = [
  'created',
  'waiting_for_resource',
  'preparing',
  'pending',
  'running',
  'scheduled',
];

// Terminal, live-verified job statuses MINUS "canceled" itself — see
// pipeline-cancel.cjs's own NO_OP_TERMINAL_PIPELINE_STATUSES for the full
// rationale (identical here): any of these four coming back on the
// fall-through POST response means the job was already terminal by the time
// the POST landed, and GitLab answered 201 with the object unchanged rather
// than actually cancelling anything.
const NO_OP_TERMINAL_JOB_STATUSES = ['success', 'failed', 'skipped', 'manual'];

module.exports = {
  name: 'job_cancel',
  description:
    'Cancels one running/stuck job by id. Refuses, naming the actual status found, if the job is already in ' +
    'a terminal (non-cancelable) state rather than silently succeeding.',
  inputSchema: {
    type: 'object',
    properties: {
      jobId: { type: 'integer', description: 'Numeric job id.' },
    },
    required: ['jobId'],
    additionalProperties: false,
  },
  async handler(args) {
    const jobId = args && args.jobId;
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return ctxLib.refusedResult('job_cancel requires a positive integer "jobId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      // Precheck — a single job's own info, never the /trace log endpoint
      // job-log.cjs reads. A nonexistent jobId 404s here and asToolResult
      // turns that into a refusal, exactly like every other tool in this
      // family.
      const current = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/jobs/${jobId}`),
      });
      const currentStatus = current.json && current.json.status;
      if (!CANCELABLE_JOB_STATUSES.includes(currentStatus)) {
        return ctxLib.refusedResult(
          `job ${jobId} is already in a terminal state ("${currentStatus}") — cancel does not apply`,
          { jobId, status: currentStatus },
        );
      }

      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/jobs/${jobId}/cancel`),
      });
      const j = res.json || {};

      // Raced fall-through — same defect and fix as pipeline-cancel.cjs's
      // own NO_OP_TERMINAL_PIPELINE_STATUSES check (live-verified: GitLab
      // answers HTTP 201 with the job object unchanged). "canceled" itself
      // is excluded: that IS the legitimate outcome of a real cancel, never
      // a no-op.
      if (NO_OP_TERMINAL_JOB_STATUSES.includes(j.status)) {
        return ctxLib.refusedResult(
          `job ${jobId} turned terminal ("${j.status}") between the precheck and the cancel call — cancel had no effect`,
          { jobId, status: j.status },
        );
      }

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292.
      return ctxLib.textResult({
        id: j.id,
        name: j.name,
        status: j.status,
        webUrl: j.web_url,
      });
    });
  },
};
