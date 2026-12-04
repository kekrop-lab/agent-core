// VENDORED from agent-core@v2.46.0 — do not edit here; open a task in agent-core
/*
 * tools/token-rotate.cjs — `token_rotate`. Rotates one project or group
 * access token through GitLab's rotate endpoint: the old value dies at once,
 * a new one is issued for the same token and overwrites the SINK (the one
 * case a sink may replace an existing target). The value is never returned;
 * the result is the token's metadata with its new expiry and the sink written.
 *
 * `expiresAt` is optional here; when given it is held to the same rule as on
 * create (a real date, not past, within GitLab's longest lifetime), before
 * any request. When omitted GitLab applies its own default.
 *
 * Because the old value is revoked the moment the request succeeds, the sink
 * is checked first; a sink failure after that is the issued-then-lost error.
 *
 * A deploy token has no rotate endpoint; lib/deploy-token.cjs does it as
 * create, store, revoke the old one (and requires `expiresAt`).
 */

'use strict';

const ctxLib = require('../context.cjs');
const support = require('./lib/token-support.cjs');
const deployToken = require('./lib/deploy-token.cjs');

module.exports = {
  name: 'token_rotate',
  description:
    'Rotates an access token (project_access or group_access) by id: the old value is revoked at once and the new one ' +
    'overwrites the required sink; never returned. Optional expiresAt (YYYY-MM-DD). A deploy token (project_deploy, ' +
    'group_deploy) has no rotate endpoint: a new one is created and stored, then the old one revoked; expiresAt required.',
  inputSchema: {
    type: 'object',
    properties: {
      type: support.TYPE_SCHEMA,
      group: support.GROUP_SCHEMA,
      id: { type: 'integer', description: 'Token id, from token_list.' },
      expiresAt: { type: 'string', description: 'Optional new expiry, YYYY-MM-DD. Default: GitLab\'s own.' },
      sink: support.SINK_SCHEMA,
    },
    required: ['type', 'id', 'sink'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const target = support.resolveTokenTarget(a);
    if (target.refusal) return target.refusal;

    const badId = support.validateTokenId(a.id, 'token_rotate');
    if (badId) return ctxLib.refusedResult(badId);
    let expiresAt;
    // A deploy token has no default expiry GitLab could apply, so its rotate requires one.
    if (a.expiresAt !== undefined || target.spec.rotation === 'recreate') {
      const expiry = support.validateExpiry(a.expiresAt);
      if (!expiry.ok) return ctxLib.refusedResult(`token_rotate refused: ${expiry.reason}`);
      expiresAt = expiry.date;
    }

    if (target.spec.rotation === 'recreate') {
      return ctxLib.asToolResult(
        support.withRoleHint(target.spec, () => deployToken.rotateDeployToken({ target, args: a, expiresAt })),
      );
    }

    return ctxLib.asToolResult(
      support.withRoleHint(target.spec, async () => {
        const { client, projectId } = ctxLib.getClient();
        const issued = await support.issueIntoSink({
          sink: a.sink,
          isRotate: true,
          spec: target.spec,
          issue: async () => {
            const res = await client.rest({
              method: 'POST',
              path: support.collectionPath(target, projectId, `/${a.id}/rotate`),
              body: expiresAt === undefined ? undefined : { expires_at: expiresAt },
            });
            return res.json;
          },
        });
        if (issued.result) return issued.result;
        const result = { type: target.type, rotated: support.shapeToken(issued.json, target.spec), sink: issued.sink };
        if (target.group !== undefined) result.group = target.group;
        return ctxLib.textResult(result);
      }),
    );
  },
};
