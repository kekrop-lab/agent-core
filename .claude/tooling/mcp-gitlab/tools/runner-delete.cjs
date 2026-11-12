// VENDORED from agent-core@v2.28.0 — do not edit here; open a task in agent-core
/*
 * tools/runner-delete.cjs — `runner_delete`. Removes ONE runner by id (`DELETE /runners/:id`), e.g. the
 * duplicate a failed registration leaves behind. Same scope rule as runner_update: the runner is read
 * first and must be a project runner of the pinned project (or a group runner of the named group); a
 * runner that does not exist is reported as such, never as a success.
 *
 * A project runner that is ALSO enabled on another project is refused (lib/runner-support.cjs
 * loadScopedRunner, shared with runner_update): GitLab's DELETE removes the runner for every project, so this
 * call would reach beyond its scope. Use runner_disable_for_project instead.
 * RESIDUAL: the read and the DELETE are two calls and GitLab has no conditional delete, so a runner enabled on
 * another project in between is deleted there too; and the check trusts the runner's `projects` list to name
 * every project (it is not paginated, but GitLab may show only the projects the caller can see).
 * Architect and DevOps (project level only; the group level is the Architect's, under groupWrites).
 *
 * New field read here? scripts/contract-check.cjs's violationsForRest* / violationsForWorkItems* must be
 * re-derived — #292.
 */

'use strict';

const ctxLib = require('../context.cjs');
const support = require('./lib/runner-support.cjs');

module.exports = {
  name: 'runner_delete',
  description:
    'Deletes one runner by id. It must be a project runner of the pinned project (refused if also enabled on another project: ' +
    'disable it there instead) or, with level "group" (Architect only, needs groupWrites), a group runner. A missing runner is reported.',
  inputSchema: {
    type: 'object',
    properties: {
      runnerId: { type: 'integer', description: 'Runner id.' },
      level: { type: 'string', description: '"project" (default) or "group".' },
      group: { type: 'string', description: 'With level "group": full path of an ancestor group. Default: the parent group.' },
    },
    required: ['runnerId'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const idRefusal = support.validRunnerId('runner_delete', a.runnerId);
    if (idRefusal) return idRefusal;
    const scope = support.resolveScope('runner_delete', a);
    if (scope.refusal) return scope.refusal;
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const scoped = await support.loadScopedRunner('runner_delete', client, projectId, scope, a.runnerId);
        if (scoped.refusal) return scoped.refusal;
        await client.rest({ method: 'DELETE', path: `/runners/${a.runnerId}` });
        return ctxLib.textResult({ deleted: a.runnerId, level: scope.level });
      }, support.hintFor(scope.level, false)),
    );
  },
};
