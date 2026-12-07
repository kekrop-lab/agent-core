// VENDORED from agent-core@v2.49.0 — do not edit here; open a task in agent-core
/*
 * tools/ui-screenshots-run.cjs — the `ui_screenshots_run` tool (agent-core Task #1219, child of Issue #1216; facts MCP-PIPE-11..15).
 * The Designer's way to take baselines during a design Task: it starts ONE pipeline on a branch the Designer has already pushed that
 * runs the on-demand screenshot job of stack/ui-web for the named elements only, waits for it like `pipeline_wait`, and returns what
 * the caller needs to fetch the proposed baselines with `job_artifact_get`. Given `pipelineId` alone it starts nothing and waits again.
 *
 * WHO HOLDS IT: the Architect (every tool) and the Designer, through `add` in its layer entry. No core role holds it, so it sits in
 * policy.cjs's LAYER_ADDABLE_TOOLS and in no other list: not READ_TOOLS (a Coder must not start CI) and not ARCHITECT_ONLY_TOOLS (a
 * layer manifest may not `add` such a tool). It is a tool of its own and no mode of `mr_pipeline_create`, which is Architect-only,
 * takes an MR and sets no variable.
 *
 * REFUSES BEFORE ANY POST (MCP-PIPE-12): a ref that is no branch of the project or is the default branch; an empty list or an entry that
 * is no element ID; an ID the palette of the branch head does not hold; a branch head without the on-demand job fragment; a head sha that
 * cannot be had in the local git object store even after a fetch. The palette is read from the local git object store of the caller's
 * clone (the working directory of the server), by the sha of the head, never from the working tree or the index and never through a
 * repository archive (MCP-PIPE-13, lib/palette-head.cjs): a checkout may hold a stale or an unpushed tree, and the pipeline runs the pushed
 * one. Only the palette passports and the config are written into a fresh directory outside any repository, removed when the call ends,
 * whatever its outcome, so the cost follows the number of passports and no refusal rests on the size of the repository. The check itself is
 * the `check-elements` command of the layer's own script, the one the job runs, so the tool and the job cannot disagree on what a palette
 * element is.
 *
 * PORTABLE: it needs the agent's own token and the project's API (branch, pipeline, jobs) and the clone the branch was pushed from - no
 * runner, registry or instance setting, so it works on gitlab.com and on a self-hosted instance, from any host an agent runs on.
 *
 * Connection facts come from the session's own environment via ../context.cjs, never from an argument (#258).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ctxLib = require('../context.cjs');
const palette = require('./lib/palette-head.cjs');
const pipelinePoll = require('./lib/pipeline-poll.cjs');
const { restPaginated } = require('../gitlab.cjs');

const TOOL = 'ui_screenshots_run';
const JOB_NAME = 'ui-web-screenshots-ondemand';
const IMAGE_BUILD_JOB = 'ui-web-image-build';
const FRAGMENT = '.claude/stack/ui-web/ci/ui-web-screenshots-ondemand.yml';
// The git calls of the palette read (the fetch of a missing sha included) share this budget, counted from the start of the call: it stays
// well under the 55 s ceiling of one call, so the creation and a first wait still fit, and a hung fetch is a named refusal, not a silence.
const PALETTE_READ_BUDGET_MS = 30000;
const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
// The vendored script of the layer, next to this server: <root>/tooling/mcp-gitlab/tools -> <root>/stack/ui-web in this repository's
// source tree and .claude/tooling/mcp-gitlab/tools -> .claude/stack/ui-web in a consumer.
const CHECK_SCRIPT = path.resolve(__dirname, '..', '..', '..', 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const WORKFLOW_HINT =
  'GitLab filtered the pipeline out by workflow:rules: put the first rule of the recommended block, ' +
  '`- if: \'$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB\'`, first in the workflow:rules of the project\'s .gitlab-ci.yml ' +
  '(the recommended block is .claude/ci-workflow-rules.md); without it a task branch gets no pipeline.';

function refusal(rule, reason, extra) {
  const payload = Object.assign({ rule, reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: ${TOOL} refused (${rule}): ${reason}\n${JSON.stringify(payload)}` }] };
}

function isPositiveInt(v) {
  return Number.isInteger(v) && v > 0;
}

// The id, status, queue and run time of the on-demand job among the jobs of a pipeline, or null when the pipeline has none.
function onDemandJobOf(jobs) {
  const j = (Array.isArray(jobs) ? jobs : []).find((x) => x && x.name === JOB_NAME);
  if (!j) return null;
  return {
    id: j.id,
    status: j.status,
    queuedSeconds: typeof j.queued_duration === 'number' ? j.queued_duration : null,
    durationSeconds: typeof j.duration === 'number' ? j.duration : null,
  };
}

module.exports = {
  name: TOOL,
  description:
    'Starts one on-demand screenshot pipeline for palette elements on a pushed branch (not the default one); an element the pushed ' +
    'head lacks is refused before any pipeline starts. Waits up to timeoutSeconds (default 45, max 55): "running" with the pipeline ' +
    'id, or "done" with the job id, status, queuedSeconds, durationSeconds; then job_artifact_get that job. With pipelineId alone it ' +
    'starts nothing and waits again.',
  inputSchema: {
    type: 'object',
    properties: {
      ref: { type: 'string', description: 'Pushed branch.' },
      elements: { type: 'array', items: { type: 'string' }, description: 'Element IDs.' },
      pipelineId: { type: 'integer', description: 'Wait again for this pipeline.' },
      timeoutSeconds: { type: 'integer' },
    },
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const hasCreate = a.ref !== undefined || a.elements !== undefined;
    const hasWait = a.pipelineId !== undefined;
    if (hasCreate === hasWait) {
      return refusal('args', 'give either "ref" with "elements" (start a run) or "pipelineId" (wait again), never both and never neither.');
    }
    const timeoutSeconds = a.timeoutSeconds !== undefined ? a.timeoutSeconds : pipelinePoll.DEFAULT_TIMEOUT_SECONDS;
    if (!isPositiveInt(timeoutSeconds)) return refusal('args', '"timeoutSeconds" must be a positive integer.');
    if (timeoutSeconds > pipelinePoll.MAX_TIMEOUT_SECONDS) {
      return refusal('args', `"timeoutSeconds" (${timeoutSeconds}) exceeds the cap of ${pipelinePoll.MAX_TIMEOUT_SECONDS}s: a longer call would be aborted by the client before it could answer.`, { maxTimeoutSeconds: pipelinePoll.MAX_TIMEOUT_SECONDS });
    }
    if (hasWait && !isPositiveInt(a.pipelineId)) return refusal('args', '"pipelineId" must be a positive integer.');
    let ids = null;
    if (hasCreate) {
      if (typeof a.ref !== 'string' || a.ref.trim() === '') return refusal('args', '"ref" must be a non-empty branch name.');
      if (!Array.isArray(a.elements) || a.elements.length === 0) return refusal('elements', '"elements" must be a non-empty array of element IDs.');
      const bad = a.elements.filter((e) => typeof e !== 'string' || !ID_RE.test(e));
      if (bad.length > 0) return refusal('elements', `not an element ID (DS-...): ${bad.map((e) => JSON.stringify(e)).join(', ')}.`, { entries: bad });
      ids = Array.from(new Set(a.elements)).sort();
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const startedAt = Date.now();
      let pipelineId = a.pipelineId;
      let created = null;
      let unexpectedJobs = null;

      if (hasCreate) {
        // 1. The branch, and that it is not the default branch (the full pipelines own that one).
        const branch = await ctxLib.probeStatus(
          async () => (await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/repository/branches/${encodeURIComponent(a.ref)}`) })).json,
          404,
          null,
        );
        if (!branch || !branch.commit || !branch.commit.id) return refusal('ref', `"${a.ref}" is no branch of the project: push the branch first.`);
        const project = (await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId) })).json || {};
        if (project.default_branch && a.ref === project.default_branch) {
          return refusal('ref', `"${a.ref}" is the default branch: an on-demand run belongs on a task branch; the full pipelines own the default branch.`);
        }
        const sha = branch.commit.id;

        // 2. The palette of the pushed head, from the local git object store, never the working tree or the index (MCP-PIPE-13).
        if (!fs.existsSync(CHECK_SCRIPT)) {
          return refusal('layer-missing', `the vendored ${path.relative(path.resolve(__dirname, '..', '..', '..'), CHECK_SCRIPT).split(path.sep).join('/')} is not here: the layer stack/ui-web is not selected for this project, so no palette can be read.`);
        }
        let head;
        try {
          head = await palette.materialize(process.cwd(), sha, a.ref, FRAGMENT, { deadlineMs: startedAt + PALETTE_READ_BUDGET_MS });
        } catch (e) {
          if (e instanceof palette.HeadError) return refusal('local-head', e.message, { sha });
          throw e;
        }
        try {
          if (!head.hasFragment) {
            return refusal('layer-missing', `the head of "${a.ref}" (${sha}) holds no ${FRAGMENT}: the project has not vendored a version of the layer that ships the on-demand job; sync the layer first.`, { sha });
          }
          const listFile = path.join(head.scratch, 'elements.txt');
          fs.writeFileSync(listFile, `${ids.join('\n')}\n`);
          const r = cp.spawnSync(process.execPath, [CHECK_SCRIPT, 'check-elements', '--elements', listFile, '--root', head.tree], { encoding: 'utf8' });
          if (r.status !== 0) {
            const said = (r.stderr || r.stdout || '').trim();
            if (r.status === 2) {
              return refusal('palette', `${said || 'check-elements refused the list'} - the palette read is that of the pushed head of "${a.ref}" (${sha}); an element not yet pushed is unknown here: push first, then run again.`, { sha, elements: ids });
            }
            return refusal('palette', `the palette of the head of "${a.ref}" (${sha}) could not be read: ${said || `check-elements exited ${r.status}`}`, { sha });
          }
        } finally {
          fs.rmSync(head.scratch, { recursive: true, force: true });
        }

        // 3. The one POST: the pipeline on the branch with the two variables of the job (UI-WEB-142).
        let res;
        try {
          res = await client.rest({
            method: 'POST',
            path: ctxLib.projectPath(projectId, '/pipeline'),
            body: {
              ref: a.ref,
              variables: [
                { key: 'ONDEMAND_JOB', variable_type: 'env_var', value: JOB_NAME },
                { key: 'UI_WEB_ONDEMAND_ELEMENTS', variable_type: 'env_var', value: ids.join(',') },
              ],
            },
          });
        } catch (err) {
          const hint = /filtered out by workflow rules/i.test(err.message) ? ` ${WORKFLOW_HINT}` : '';
          return refusal('pipeline-create', `GitLab refused to create the pipeline on "${a.ref}": ${err.message}${hint}`);
        }
        const p = res.json || {};
        if (!p.id) return refusal('pipeline-create', `GitLab answered the pipeline request on "${a.ref}" without a pipeline id - refusing to report success.`);
        pipelineId = p.id;
        created = { ref: a.ref, sha, pipelineSha: typeof p.sha === 'string' ? p.sha : null, elements: ids, webUrl: p.web_url };

        // 4. The jobs of the new pipeline, read once: a job of the project's own that the exclusion rule did not drop is a warning,
        // never a failure (UI-WEB-144). A failed read leaves the list null, which says "not read" as against [] "none".
        try {
          const jobs = await restPaginated(client, ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/jobs`));
          unexpectedJobs = jobs.filter((j) => j && j.name !== IMAGE_BUILD_JOB && j.name !== JOB_NAME).map((j) => j.name).sort();
        } catch (_err) {
          unexpectedJobs = null;
        }
      }

      // The wait runs for `timeoutSeconds` AFTER the creation (MCP-PIPE-14), but never past the ceiling of one call counted from its start: the
      // palette read before it has taken time of that ceiling, and a call the client aborts answers nothing.
      const deadlineMs = Math.min(Date.now() + timeoutSeconds * 1000, startedAt + pipelinePoll.MAX_TIMEOUT_SECONDS * 1000);
      const waited = await pipelinePoll.waitForPipelineTerminal({
        client, projectId, pipelineId, deadlineMs, pollIntervalSeconds: pipelinePoll.DEFAULT_POLL_INTERVAL_SECONDS,
      });
      const result = { pipelineId, webUrl: waited.webUrl, status: waited.status };
      if (created) {
        Object.assign(result, { ref: created.ref, sha: created.sha, pipelineSha: created.pipelineSha, elements: created.elements, unexpectedJobs });
        // The palette was read at the head the branch had a moment ago; the pipeline runs the head it has now. A push in between makes the
        // check stale for the pipeline: say so, never fail.
        if (created.pipelineSha !== null && created.pipelineSha !== created.sha) {
          result.shaWarning = `the pipeline runs ${created.pipelineSha}, but the elements were checked against the palette of ${created.sha}: the branch moved between the check and the creation. An element of the new head may be unknown to the job (it then ends with exit 2 before the install); run the tool again to check the new head.`;
        }
      }
      if (unexpectedJobs && unexpectedJobs.length > 0) {
        result.warning = `the pipeline holds jobs other than ${IMAGE_BUILD_JOB} and ${JOB_NAME}: ${unexpectedJobs.join(', ')}. A job of the project's own without the exclusion rule runs here too; see the README of stack/ui-web.`;
      }
      if (waited.outcome === 'timeout') {
        result.outcome = 'running';
        result.nextStep = `Still ${waited.status}, not a failed wait: call ${TOOL} again with pipelineId ${pipelineId} alone.`;
        return ctxLib.textResult(result);
      }

      // The pipeline has ended (success, failure, or parked for a manual act): the on-demand job, with its queue and run time.
      result.outcome = 'done';
      let job = null;
      try {
        job = onDemandJobOf(await restPaginated(client, ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/jobs`)));
      } catch (_err) {
        job = null;
      }
      if (job) {
        result.job = job;
        result.nextStep = `job_artifact_get with jobId ${job.id}: the files ui-web-screenshots/<ID>/<state>.png are the proposed baselines, and a red job has them as well.`;
      } else {
        result.nextStep = `The pipeline ended with no job named ${JOB_NAME}, so there is no job id to fetch from; read the pipeline at ${waited.webUrl} for why.`;
      }
      return ctxLib.textResult(result);
    });
  },
};
