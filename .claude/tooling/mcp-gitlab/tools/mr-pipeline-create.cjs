// VENDORED from agent-core@v2.45.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-pipeline-create.cjs — the `mr_pipeline_create` tool (#1081, child of
 * Issue #1077). Starts a merge-request pipeline for one open MR
 * (`POST projects/:id/merge_requests/:iid/pipelines`). It is the next step the
 * merge gate names (`pipeline-not-run`, MCP-MR-48) for a head sha whose
 * pipeline is `skipped` or was never created: before this tool the Architect
 * had no way to give such a head a pipeline without a new commit.
 *
 * READ FIRST, THEN ONE POST: the MR is read before anything is created and a
 * merged or closed MR is refused naming its state, so no pipeline is ever
 * started against a ref nobody will merge. One MR per call, no cascade.
 *
 * ARCHITECT-ONLY: starting CI is the same authority as `pipeline_retry` /
 * `job_play`; routed into policy.cjs's ARCHITECT_ONLY_TOOLS in the same
 * commit that adds this module.
 *
 * Connection facts come from the session's own environment via ../context.cjs,
 * never from an argument (#258).
 */

'use strict';

const ctxLib = require('../context.cjs');

function refusal(rule, reason, extra) {
  const payload = Object.assign({ rule, reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_pipeline_create refused (${rule}): ${reason}\n${JSON.stringify(payload)}` }] };
}

module.exports = {
  name: 'mr_pipeline_create',
  description:
    'Starts a merge-request pipeline for an open MR (refuses a merged or closed one) and returns its id and URL. ' +
    'Architect-only; the next step after the merge gate refuses "pipeline-not-run".',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid.' },
    },
    required: ['mrIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) {
      return refusal('args', '"mrIid" must be a positive integer.');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const mrPath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);

      let mr;
      try {
        mr = (await client.rest({ method: 'GET', path: mrPath })).json;
      } catch (err) {
        return refusal('mr-state', `could not fetch MR !${a.mrIid}: ${err.message}`);
      }
      // Same GET .../merge_requests/:iid endpoint and `state` field the live
      // rest-merge-request CONTRACT_POINTS entry already checks.
      if (!mr || mr.state !== 'opened') {
        return refusal('mr-state', `MR !${a.mrIid} is not open (state: "${mr && mr.state}") — no pipeline is started for it.`, { state: mr && mr.state });
      }

      let res;
      try {
        res = await client.rest({ method: 'POST', path: `${mrPath}/pipelines` });
      } catch (err) {
        return refusal('pipeline-create', `GitLab rejected starting a pipeline for MR !${a.mrIid}: ${err.message}`);
      }
      const p = res.json || {};
      if (!p.id) {
        return refusal('pipeline-create', `GitLab answered the pipeline request for MR !${a.mrIid} without a pipeline id — refusing to report success.`);
      }
      return ctxLib.textResult({ mrIid: a.mrIid, pipelineId: p.id, status: p.status, webUrl: p.web_url });
    });
  },
};
