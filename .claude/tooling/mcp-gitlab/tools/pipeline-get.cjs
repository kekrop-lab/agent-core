// VENDORED from agent-core@v2.15.1 — do not edit here; open a task in agent-core
/*
 * tools/pipeline-get.cjs — reads one pipeline by id: id, kind (GitLab's
 * "source" field — push/merge_request_event/schedule/...), status and
 * duration, in the shape the close report records (#257's own Scope line).
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'pipeline_get',
  description: 'Reads one pipeline by id: id, kind, status, duration (seconds), timestamps.',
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
      return ctxLib.refusedResult('pipeline_get requires a positive integer "pipelineId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/pipelines/${pipelineId}`),
      });
      const p = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 513.
      return ctxLib.textResult({
        id: p.id,
        kind: p.source,
        status: p.status,
        duration: p.duration,
        ref: p.ref,
        sha: p.sha,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
        webUrl: p.web_url,
      });
    });
  },
};
