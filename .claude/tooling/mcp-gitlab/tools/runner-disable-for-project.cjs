// VENDORED from agent-core@v2.17.0 — do not edit here; open a task in agent-core
/*
 * tools/runner-disable-for-project.cjs — `runner_disable_for_project`. Detaches a runner from a project
 * (`DELETE /projects/:id/runners/:runner_id`); the runner itself stays. Same project rule as
 * runner_enable_for_project: the pinned project for the Architect and DevOps; any other project inside an
 * ancestor group only for the Architect, under groupWrites (lib/group-guard.cjs guardProject).
 * GitLab refuses to detach a runner from the project that owns it; that refusal is reported as is.
 */

'use strict';

const ctxLib = require('../context.cjs');
const guard = require('./lib/group-guard.cjs');
const support = require('./lib/runner-support.cjs');

module.exports = {
  name: 'runner_disable_for_project',
  description:
    'Disables a runner on a project (the runner is kept). Default: the pinned project (Architect and DevOps). "project" = a full ' +
    'path of another project inside an ancestor group: Architect only, needs groupWrites.',
  inputSchema: {
    type: 'object',
    properties: {
      runnerId: { type: 'integer', description: 'Runner id.' },
      project: { type: 'string', description: 'Full project path. Default: the pinned project.' },
    },
    required: ['runnerId'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const idRefusal = support.validRunnerId('runner_disable_for_project', a.runnerId);
    if (idRefusal) return idRefusal;
    const target = guard.guardProject(a.project);
    if (target.refusal) return target.refusal;
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const base = target.project === null ? ctxLib.projectPath(projectId, '') : `/projects/${encodeURIComponent(target.project)}`;
        await client.rest({ method: 'DELETE', path: `${base}/runners/${a.runnerId}` });
        return ctxLib.textResult({ disabled: a.runnerId, project: target.project === null ? 'pinned' : target.project });
      }, support.hintFor('project', false)),
    );
  },
};
