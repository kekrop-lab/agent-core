// VENDORED from agent-core@v2.54.0 — do not edit here; open a task in agent-core
/*
 * tools/runner-create.cjs — `runner_create`. Creates a project runner of the pinned project or a group
 * runner of an ancestor group (`POST /user/runners`, needs a token with the create_runner scope) and
 * hands the runner's authentication token to a FILE sink (lib/secret-sink.cjs) instead of returning it.
 * The token's one consumer is `gitlab-runner register` on the host, which reads a file; a VARIABLE sink
 * is therefore refused, before any request. The result is metadata only.
 *
 * ORDER, because the token is shown once and cannot be fetched again:
 *   1. every argument and the sink are checked first (checkSecretSink), so a refusal issues nothing;
 *   2. POST /user/runners;
 *   3. writeSecretToSink. A failure here means the runner exists and its token is lost: the result says
 *      so (secretIssuedAndLost) and names the way out (runner_delete, then create again).
 * The token is never in a result, an error text or the call journal: the only code that holds it is the
 * three lines between the POST and the sink write.
 *
 * Architect and DevOps (project level only; the group level is the Architect's, under groupWrites).
 *
 * New field read here? scripts/contract-check.cjs's violationsForRest* / violationsForWorkItems* must be
 * re-derived — #292.
 */

'use strict';

const ctxLib = require('../context.cjs');
const sinkLib = require('./lib/secret-sink.cjs');
const support = require('./lib/runner-support.cjs');

function isNonEmptyString(x) {
  return typeof x === 'string' && x.trim() !== '';
}

module.exports = {
  name: 'runner_create',
  description:
    'Creates a project runner (pinned project) or, with level "group", a group runner (Architect only, needs groupWrites). ' +
    '"sink" is required: {"file": "<absolute path>"} inside secretSinkDirs; the authentication token goes ONLY there ' +
    '(a variable sink is refused), read it on the host with --token "$(cat <file>)". Result: metadata only.',
  inputSchema: {
    type: 'object',
    properties: {
      level: { type: 'string', description: '"project" (default) or "group".' },
      group: { type: 'string', description: 'With level "group": full path of an ancestor group. Default: the parent group.' },
      description: { type: 'string', description: 'Runner description.' },
      tagList: { type: 'array', items: { type: 'string' }, description: 'Runner tags.' },
      runUntagged: { type: 'boolean', description: 'Run jobs without tags. GitLab default: true.' },
      accessLevel: { type: 'string', description: '"not_protected" (default) or "ref_protected".' },
      paused: { type: 'boolean', description: 'Create the runner paused.' },
      sink: {
        type: 'object',
        description: 'Required. {"file": "<absolute path>"}: a new file inside a configured secretSinkDirs directory.',
        properties: { file: { type: 'string' } },
      },
    },
    required: ['sink'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const scope = support.resolveScope('runner_create', a);
    if (scope.refusal) return scope.refusal;
    if (a.description !== undefined && typeof a.description !== 'string') {
      return ctxLib.refusedResult('runner_create "description" must be a string');
    }
    if (a.tagList !== undefined && (!Array.isArray(a.tagList) || !a.tagList.every(isNonEmptyString))) {
      return ctxLib.refusedResult('runner_create "tagList" must be an array of non-empty strings');
    }
    if (a.runUntagged !== undefined && typeof a.runUntagged !== 'boolean') {
      return ctxLib.refusedResult('runner_create "runUntagged" must be a boolean');
    }
    if (a.paused !== undefined && typeof a.paused !== 'boolean') {
      return ctxLib.refusedResult('runner_create "paused" must be a boolean');
    }
    if (a.accessLevel !== undefined && !support.ACCESS_LEVELS.includes(a.accessLevel)) {
      return ctxLib.refusedResult(`runner_create "accessLevel" must be one of ${JSON.stringify(support.ACCESS_LEVELS)}, got ${JSON.stringify(a.accessLevel)}`);
    }
    // The variable sink is refused here, before checkSecretSink: that check would otherwise probe the
    // variable (a request) for a sink this tool can never use.
    if (a.sink && typeof a.sink === 'object' && a.sink.variable !== undefined) {
      return ctxLib.refusedResult(
        'runner_create refused: a runner token goes only to a file sink, never a variable sink (its one consumer is ' +
          '`gitlab-runner register` on the host, which reads a file); nothing was created',
      );
    }
    const checked = await sinkLib.checkSecretSink(a.sink, { isRotate: false });
    if (!checked.ok) return ctxLib.refusedResult(`runner_create refused: ${checked.reason}`);

    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const body = scope.level === 'group'
          ? { runner_type: 'group_type', group_id: await support.groupIdOf(client, scope.group) }
          : { runner_type: 'project_type', project_id: Number(projectId) };
        if (a.description !== undefined) body.description = a.description;
        if (a.tagList !== undefined) body.tag_list = a.tagList;
        if (a.runUntagged !== undefined) body.run_untagged = a.runUntagged;
        if (a.accessLevel !== undefined) body.access_level = a.accessLevel;
        if (a.paused !== undefined) body.paused = a.paused;

        const created = await client.rest({ method: 'POST', path: '/user/runners', body });
        const runnerId = created.json && created.json.id;
        const token = created.json && created.json.token;
        const itemLabel = `runner ${runnerId}`;
        let stored;
        try {
          stored = await sinkLib.writeSecretToSink(a.sink, token, { isRotate: false, itemLabel });
        } catch (e) {
          if (!(e instanceof sinkLib.SecretIssuedLostError)) throw e;
          // A runner has no rotate (the sink module's recovery line speaks of one): the way out is to delete it
          // and create it again.
          e.message += ` For a runner, "rotate" means: remove it with runner_delete (runnerId ${runnerId}) and create it again.`;
          return sinkLib.lostToolResult(e);
        }
        // The create answer carries only the id and the token, so GitLab's applied defaults (access level,
        // untagged flag, ...) come from reading the runner back, AFTER the token is safely stored. shapeRunner
        // is an allowlist, so no token field can come along. If the read fails, the asked-for values stand in.
        let runner = {
          id: runnerId,
          description: a.description,
          type: body.runner_type,
          tags: a.tagList || [],
          runUntagged: a.runUntagged,
          accessLevel: a.accessLevel,
          paused: a.paused === true,
        };
        try {
          const detail = await client.rest({ method: 'GET', path: `/runners/${runnerId}` });
          if (detail.json) runner = Object.assign(runner, support.shapeRunner(detail.json), { id: runnerId });
        } catch (ignored) {
          runner.detailsUnavailable = true;
        }
        return ctxLib.textResult({
          runner,
          level: scope.level,
          group: scope.group,
          sink: stored,
        });
      }, support.hintFor(scope.level, true)),
    );
  },
};
