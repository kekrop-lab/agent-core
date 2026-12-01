// VENDORED from agent-core@v2.42.1 — do not edit here; open a task in agent-core
/*
 * tools/job-retry.cjs — `job_retry` (#288). Retries one job by id
 * (`POST projects/:id/jobs/:job_id/retry`) — the write counterpart to
 * `job_log`'s own read. Architect-only, same rationale as `pipeline-retry.cjs`'s
 * own header (not repeated in full here): low frequency by design (the
 * red-pipeline fix loop pushes a commit rather than retrying), but this very
 * Task's own dispatch names a live case — three jobs failed on an identical
 * infrastructure flake in one review round.
 *
 * UNLIKE `pipeline_retry`, GITLAB CREATES A NEW JOB — the response's own
 * `id` is a DIFFERENT number from the `jobId` this call was given (the old
 * job stays exactly as it finished; the retry is a fresh job instance).
 * Returned as `id` here regardless, matching `job_log`'s own field naming so
 * a caller reads the SAME key for "which job to read the log of next" either
 * way — a caller that assumes the id is unchanged (the `pipeline_retry`
 * shape) and re-polls the OLD id will keep reading the original failure's
 * stale log forever; this is exactly the kind of mistake this comment exists
 * to head off.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'job_retry',
  description:
    'Retries one job by id. GitLab creates a NEW job — the returned "id" differs from the input "jobId"; ' +
    're-read the log at the NEW id, not the old one.',
  inputSchema: {
    type: 'object',
    properties: {
      jobId: { type: 'integer', description: 'Numeric job id to retry.' },
    },
    required: ['jobId'],
    additionalProperties: false,
  },
  async handler(args) {
    const jobId = args && args.jobId;
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return ctxLib.refusedResult('job_retry requires a positive integer "jobId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/jobs/${jobId}/retry`),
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
