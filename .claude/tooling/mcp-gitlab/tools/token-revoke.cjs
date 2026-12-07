// VENDORED from agent-core@v2.48.0 — do not edit here; open a task in agent-core
/*
 * tools/token-revoke.cjs — `token_revoke`. Revokes exactly one project or
 * group access token by id. No sink (nothing is issued). The token is read
 * first so the result can name it and an unknown id is a clear 404 before
 * anything is deleted; it stays visible to `token_list` as revoked.
 */

'use strict';

const ctxLib = require('../context.cjs');
const support = require('./lib/token-support.cjs');
const deployToken = require('./lib/deploy-token.cjs');

module.exports = {
  name: 'token_revoke',
  description:
    'Revokes one access or deploy token (project_access, group_access, project_deploy, group_deploy) by id; it stays in token_list as revoked. ' +
    'Returns its id and name.',
  inputSchema: {
    type: 'object',
    properties: {
      type: support.TYPE_SCHEMA,
      group: support.GROUP_SCHEMA,
      id: { type: 'integer', description: 'Token id, from token_list.' },
    },
    required: ['type', 'id'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const target = support.resolveTokenTarget(a);
    if (target.refusal) return target.refusal;
    const badId = support.validateTokenId(a.id, 'token_revoke');
    if (badId) return ctxLib.refusedResult(badId);

    return ctxLib.asToolResult(
      support.withRoleHint(target.spec, async () => {
        const { client, projectId } = ctxLib.getClient();
        const itemPath = support.collectionPath(target, projectId, `/${a.id}`);
        let found;
        if (target.spec.family === 'deploy') {
          // Found in the collection listing (see lib/deploy-token.cjs); an unknown id deletes nothing.
          const token = await deployToken.findDeployToken(client, target, projectId, a.id);
          if (token === null) return ctxLib.refusedResult(`token_revoke: no ${target.spec.label} with id ${a.id}; nothing was revoked`);
          found = token;
        } else {
          found = (await client.rest({ method: 'GET', path: itemPath })).json;
        }
        await client.rest({ method: 'DELETE', path: itemPath });
        const result = { type: target.type, revoked: { id: a.id, name: found && found.name } };
        if (target.group !== undefined) result.group = target.group;
        return ctxLib.textResult(result);
      }),
    );
  },
};
