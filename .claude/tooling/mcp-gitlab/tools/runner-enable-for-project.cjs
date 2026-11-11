// VENDORED from agent-core@v2.25.0 — do not edit here; open a task in agent-core
/*
 * tools/runner-enable-for-project.cjs — `runner_enable_for_project`. Enables an existing runner on a
 * project (`POST /projects/:id/runners`, body `runner_id`). Without `project` the pinned project:
 * Architect and DevOps. With `project` (a full path other than the pinned one) the call is the
 * Architect's, needs groupWrites, and the path must lie inside an ancestor group (lib/group-guard.cjs
 * guardProject, before any request).
 *
 * The Maintainer role on the target project is what GitLab requires; a bare 403 says so.
 */

'use strict';

const ctxLib = require('../context.cjs');
const guard = require('./lib/group-guard.cjs');
const support = require('./lib/runner-support.cjs');

module.exports = {
  name: 'runner_enable_for_project',
  description:
    'Enables an existing runner on a project. Default: the pinned project (Architect and DevOps). "project" = a full path of ' +
    'another project inside an ancestor group: Architect only, needs groupWrites.',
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
    const idRefusal = support.validRunnerId('runner_enable_for_project', a.runnerId);
    if (idRefusal) return idRefusal;
    const target = guard.guardProject(a.project);
    if (target.refusal) return target.refusal;
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const base = target.project === null ? ctxLib.projectPath(projectId, '') : `/projects/${encodeURIComponent(target.project)}`;
        const res = await client.rest({ method: 'POST', path: `${base}/runners`, body: { runner_id: a.runnerId } });
        return ctxLib.textResult({ enabled: a.runnerId, project: target.project === null ? 'pinned' : target.project, runner: support.shapeRunner(res.json || {}) });
      }, support.hintFor('project', false)),
    );
  },
};
