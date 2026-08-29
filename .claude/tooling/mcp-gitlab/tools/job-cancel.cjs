// VENDORED from agent-core@v2.0.5 — do not edit here; open a task in agent-core
/*
 * tools/job-cancel.cjs — `job_cancel` (#361). Cancels one running/stuck job
 * by id (`POST projects/:id/jobs/:job_id/cancel`) — the write counterpart to
 * `job_log`'s own read and `job_retry`'s own already-finished-work-only
 * sibling. See `pipeline-cancel.cjs`'s own header for the full rationale
 * shared by both tools this Task adds (the `field-notes.md` §9 gap, the
 * Architect-only routing, and why this module reads the CURRENT status
 * first rather than assuming GitLab's `POST .../cancel` response shape for
 * an already-terminal job — not repeated in full here).
 *
 * `GET /projects/:id/jobs/:job_id` (a single job's own info, distinct from
 * `job-log.cjs`'s `/jobs/:job_id/trace`) is the precheck read; a nonexistent
 * jobId 404s there and `asToolResult` turns that into a refusal exactly like
 * every other tool in this family.
 *
 * NOT ATOMIC — same named, unverified gap as `pipeline-cancel.cjs` (see its
 * own header for the full account). The precheck GET and the cancel POST
 * are two separate HTTP round-trips: a job that turns terminal in the gap
 * between them falls through to the POST anyway, and this module forwards
 * GitLab's own live response verbatim rather than re-detecting the
 * now-terminal state locally. That forwarded response shape stays
 * unverified against a real GitLab instance for this one raced path.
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
