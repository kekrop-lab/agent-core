// VENDORED from agent-core@v2.27.0 — do not edit here; open a task in agent-core
/*
 * tools/pipeline-jobs.cjs — lists one pipeline's own jobs (#326: `job_log`
 * and `job_retry` both require a numeric `jobId`, and nothing in this
 * directory could ever produce one — `pipeline_list`/`pipeline_get` return
 * pipeline-level data only). Read-only, same family as pipeline-list.cjs/
 * pipeline-get.cjs; this is the missing enumeration step between "the
 * pipeline is red" and "which job, and its log".
 *
 * Per job: id, name, stage, status, duration (seconds), webUrl — the field
 * set #326's own Task text names, deliberately mirroring job-retry.cjs's own
 * field naming (`id`/`name`/`status`/`webUrl`) so a caller reads the SAME
 * keys whether the job came from this listing or from a retry response.
 *
 * `GET /projects/:id/pipelines/:pipeline_id/jobs` is what GitLab itself
 * calls this endpoint; it 404s for an unknown pipeline id exactly like
 * pipeline-get.cjs's own `/pipelines/:id`, so the same asToolResult() ->
 * refused-tool-result path handles that case with no extra code here.
 *
 * PAGINATION (#330): used to be a single, unpaginated page — a pipeline
 * with more jobs than GitLab's own default 20-row page holds (a large
 * matrix build, or a long retry history) silently lost the rest, with no
 * signal that happened. Paginates to the end via gitlab.cjs's own
 * `restPaginated` (#327's shared helper).
 *
 * `maxPages` (#355's sweep): optional pass-through to `restPaginated`'s own
 * `opts.maxPages` — closes the dead end this tool's own guard-exhaustion
 * refusal used to be (naming "maxPages" while this tool's `inputSchema`
 * exposed no such property). Full pagination stays the default.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header).
function shapeJob(j) {
  return {
    id: j.id,
    name: j.name,
    stage: j.stage,
    status: j.status,
    duration: j.duration,
    webUrl: j.web_url,
  };
}

module.exports = {
  name: 'pipeline_jobs',
  description: 'Lists one pipeline\'s own jobs: id, name, stage, status, duration (seconds), web URL.',
  inputSchema: {
    type: 'object',
    properties: {
      pipelineId: { type: 'integer', description: 'Numeric pipeline id.' },
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
    },
    required: ['pipelineId'],
    additionalProperties: false,
  },
  async handler(args) {
    const pipelineId = args && args.pipelineId;
    if (!Number.isInteger(pipelineId) || pipelineId <= 0) {
      return ctxLib.refusedResult('pipeline_jobs requires a positive integer "pipelineId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const opts = {};
      if (args && Number.isInteger(args.maxPages) && args.maxPages > 0) opts.maxPages = args.maxPages;
      const list = await restPaginated(client, ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/jobs`), undefined, opts);
      return ctxLib.textResult({ jobs: list.map(shapeJob) });
    });
  },
};
