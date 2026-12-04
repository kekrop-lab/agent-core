// VENDORED from agent-core@v2.46.0 — do not edit here; open a task in agent-core
/*
 * tools/runner-update.cjs — `runner_update`. Changes tags, paused state, access level and/or description
 * of ONE runner by id (`PUT /runners/:id`); only the fields named are sent. The runner must belong to
 * the call's scope (a project runner enabled on the pinned project, or a group runner of the named
 * group), checked by reading it first (lib/runner-support.cjs loadScopedRunner): PUT takes only an id,
 * so without that read the scope of the call would be decorative. A project runner also enabled on another
 * project is refused, as in runner_delete, because PUT changes it for every project. RESIDUAL: read-then-write
 * is not atomic (a runner enabled elsewhere in between is changed there too) and the check trusts the runner's
 * `projects` list to be complete; see loadScopedRunner. The result is the runner's metadata,
 * rebuilt from an allowlist: never a token.
 * Architect and DevOps (project level only; the group level is the Architect's, under groupWrites).
 *
 * New field read here? scripts/contract-check.cjs's violationsForRest* / violationsForWorkItems* must be
 * re-derived — #292.
 */

'use strict';

const ctxLib = require('../context.cjs');
const support = require('./lib/runner-support.cjs');

module.exports = {
  name: 'runner_update',
  description:
    'Updates one runner by id: tags (tagList), paused, accessLevel, description; only named fields change. The runner must be ' +
    'a project runner of the pinned project or, with level "group" (Architect only, needs groupWrites), a group runner. Never a token.',
  inputSchema: {
    type: 'object',
    properties: {
      runnerId: { type: 'integer', description: 'Runner id.' },
      level: { type: 'string', description: '"project" (default) or "group".' },
      group: { type: 'string', description: 'With level "group": full path of an ancestor group. Default: the parent group.' },
      description: { type: 'string', description: 'New description.' },
      tagList: { type: 'array', items: { type: 'string' }, description: 'New tags (replaces the list).' },
      paused: { type: 'boolean', description: 'Pause or resume the runner.' },
      accessLevel: { type: 'string', description: '"not_protected" or "ref_protected".' },
    },
    required: ['runnerId'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const idRefusal = support.validRunnerId('runner_update', a.runnerId);
    if (idRefusal) return idRefusal;
    const scope = support.resolveScope('runner_update', a);
    if (scope.refusal) return scope.refusal;
    const body = {};
    if (a.description !== undefined) {
      if (typeof a.description !== 'string') return ctxLib.refusedResult('runner_update "description" must be a string');
      body.description = a.description;
    }
    if (a.tagList !== undefined) {
      if (!Array.isArray(a.tagList) || !a.tagList.every((t) => typeof t === 'string' && t.trim() !== '')) {
        return ctxLib.refusedResult('runner_update "tagList" must be an array of non-empty strings');
      }
      body.tag_list = a.tagList;
    }
    if (a.paused !== undefined) {
      if (typeof a.paused !== 'boolean') return ctxLib.refusedResult('runner_update "paused" must be a boolean');
      body.paused = a.paused;
    }
    if (a.accessLevel !== undefined) {
      if (!support.ACCESS_LEVELS.includes(a.accessLevel)) {
        return ctxLib.refusedResult(`runner_update "accessLevel" must be one of ${JSON.stringify(support.ACCESS_LEVELS)}, got ${JSON.stringify(a.accessLevel)}`);
      }
      body.access_level = a.accessLevel;
    }
    if (Object.keys(body).length === 0) {
      return ctxLib.refusedResult('runner_update names nothing to change: give at least one of description, tagList, paused, accessLevel');
    }
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const scoped = await support.loadScopedRunner('runner_update', client, projectId, scope, a.runnerId);
        if (scoped.refusal) return scoped.refusal;
        const res = await client.rest({ method: 'PUT', path: `/runners/${a.runnerId}`, body });
        return ctxLib.textResult({ runner: support.shapeRunner(res.json || {}) });
      }, support.hintFor(scope.level, false)),
    );
  },
};
