// VENDORED from agent-core@v2.20.6 — do not edit here; open a task in agent-core
/*
 * tools/runner-list.cjs — `runner_list`. Lists the runners available to the pinned project
 * (`GET /projects/:id/runners`) or, with level "group", to an ancestor group (`GET /groups/:id/runners`),
 * then reads each one's details (`GET /runners/:id`) because the list endpoint carries neither tags,
 * access level nor the projects a runner is enabled on. NEVER a token: a runner is rebuilt from an
 * allowlist of fields (lib/runner-support.cjs). A runner whose details GitLab refuses (403/404) is
 * returned with the list endpoint's fields and `detailsUnavailable: true`, not dropped.
 * Architect and DevOps (project level only; the group level is the Architect's, under groupWrites).
 *
 * New field read here? scripts/contract-check.cjs's violationsForRest* / violationsForWorkItems* must be
 * re-derived — #292.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated, GitlabRequestError } = require('../gitlab.cjs');
const guard = require('./lib/group-guard.cjs');
const support = require('./lib/runner-support.cjs');

module.exports = {
  name: 'runner_list',
  description:
    'Lists CI runners of the pinned project (level "project", default) or of an ancestor group (level "group", ' +
    'Architect only, needs groupWrites): id, description, type, tags, runUntagged, accessLevel, paused, online ' +
    'status, projects it is enabled on. Never a token. Optional type filter.',
  inputSchema: {
    type: 'object',
    properties: {
      level: { type: 'string', description: '"project" (default) or "group".' },
      group: { type: 'string', description: 'With level "group": full path of an ancestor group. Default: the parent group.' },
      type: { type: 'string', description: 'Optional filter: instance_type, group_type or project_type.' },
      maxPages: { type: 'integer', description: 'Safety bound for the pagination walk; raise only if a refusal names it.' },
    },
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const scope = support.resolveScope('runner_list', a);
    if (scope.refusal) return scope.refusal;
    if (a.type !== undefined && !support.RUNNER_TYPES.includes(a.type)) {
      return ctxLib.refusedResult(`runner_list "type" must be one of ${JSON.stringify(support.RUNNER_TYPES)}, got ${JSON.stringify(a.type)}`);
    }
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const base = scope.level === 'group' ? guard.groupApiPath(scope.group, '/runners') : ctxLib.projectPath(projectId, '/runners');
        const opts = {};
        if (Number.isInteger(a.maxPages) && a.maxPages > 0) opts.maxPages = a.maxPages;
        const listed = await restPaginated(client, base, a.type ? { type: a.type } : undefined, opts);
        const runners = [];
        for (const entry of listed) {
          try {
            // Sequential on purpose: a project has a handful of runners, and GitLab rate-limits bursts.
            // eslint-disable-next-line no-await-in-loop
            const detail = await client.rest({ method: 'GET', path: `/runners/${entry.id}` });
            runners.push(support.shapeRunner(detail.json || entry));
          } catch (e) {
            if (!(e instanceof GitlabRequestError) || (e.statusCode !== 403 && e.statusCode !== 404)) throw e;
            runners.push(Object.assign(support.shapeRunner(entry), { detailsUnavailable: true }));
          }
        }
        const result = { level: scope.level, runners };
        if (scope.level === 'group') result.group = scope.group;
        return ctxLib.textResult(result);
      }, support.hintFor(scope.level, false)),
    );
  },
};
