// VENDORED from agent-core@v2.0.3 — do not edit here; open a task in agent-core
/*
 * tools/pipeline-list.cjs — lists pipelines (#257's own Scope line:
 * "pipeline_list, pipeline_get (id, kind, status, duration in the shape the
 * report records)"). Optional filters pass through to GitLab's own query
 * parameters; each entry is reshaped to the same field names pipeline_get
 * returns for one pipeline, so a caller can use either tool's output
 * interchangeably.
 */

'use strict';

const ctxLib = require('../context.cjs');

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #289 rework r3, line 513.
function shapePipeline(p) {
  return {
    id: p.id,
    kind: p.source,
    status: p.status,
    ref: p.ref,
    sha: p.sha,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    webUrl: p.web_url,
  };
}

module.exports = {
  name: 'pipeline_list',
  description: 'Lists pipelines, optionally filtered by ref/status.',
  inputSchema: {
    type: 'object',
    properties: {
      ref: { type: 'string', description: 'Filter by branch/tag ref.' },
      status: { type: 'string', description: 'Filter by pipeline status (e.g. "failed", "success").' },
      perPage: { type: 'integer', description: 'Page size (GitLab default/cap apply).' },
    },
    additionalProperties: false,
  },
  async handler(args) {
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const query = {};
      if (args && typeof args.ref === 'string' && args.ref.trim() !== '') query.ref = args.ref;
      if (args && typeof args.status === 'string' && args.status.trim() !== '') query.status = args.status;
      if (args && Number.isInteger(args.perPage) && args.perPage > 0) query.per_page = args.perPage;

      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, '/pipelines'),
        query,
      });
      const list = Array.isArray(res.json) ? res.json : [];
      return ctxLib.textResult({ pipelines: list.map(shapePipeline) });
    });
  },
};
