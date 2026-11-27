// VENDORED from agent-core@v2.39.2 — do not edit here; open a task in agent-core
/*
 * tools/job-log.cjs — the failing job's log, for the Architect's red-pipeline
 * fix loop (#257's own Scope line: "job_log — the failing job's log").
 * GitLab's trace endpoint returns `text/plain`, not JSON — this tool reads
 * `res.text` (gitlab.cjs's raw decoded body) rather than `res.json`, which
 * stays `undefined` for a non-JSON response, by gitlab.cjs's own design.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'job_log',
  description: 'Reads the raw trace/log text of one CI job by id.',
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
      return ctxLib.refusedResult('job_log requires a positive integer "jobId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/jobs/${jobId}/trace`),
      });
      return ctxLib.textResult(typeof res.text === 'string' ? res.text : '');
    });
  },
};
