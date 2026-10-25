// VENDORED from agent-core@v2.16.2 — do not edit here; open a task in agent-core
/*
 * tools/pipeline-retry.cjs — `pipeline_retry` (#288). Retries every failed
 * job in one pipeline (`POST projects/:id/pipelines/:pipeline_id/retry`).
 * `pipeline_get`/`job_log` already read; nothing retried until this Task.
 * Architect-only (workflow.md §3, §12) — an execution role that hits an
 * infrastructure flake escalates rather than retrying on its own authority;
 * this Task's own dispatch names the live case: three jobs failed on an
 * identical `apk add` I/O flake in one review round and had to be retried
 * from the shell to get a truthful green.
 *
 * GitLab retries the SAME pipeline (its numeric id does not change) —
 * unlike `job_retry`, which creates a genuinely new job. The response shape
 * mirrors `pipeline_get`'s own field names so a caller can treat either
 * tool's output the same way.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'pipeline_retry',
  description: 'Retries every failed job in one pipeline by id. The pipeline id is unchanged; job statuses reset to pending/running.',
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
      return ctxLib.refusedResult('pipeline_retry requires a positive integer "pipelineId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/retry`),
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
