// VENDORED from agent-core@v2.24.0 — do not edit here; open a task in agent-core
/*
 * tools/token-create.cjs — `token_create`. Creates a project or group access
 * or deploy token (a deploy token: name, scopes, optional username, no access
 * level; same expiry and sink rules) and stores its value in a SINK (lib/secret-sink.cjs); the value is
 * never returned, so the result is metadata only: id, name, scopes, access
 * level, expiry, and the sink written.
 *
 * REFUSED BEFORE ANY REQUEST THAT ISSUES ANYTHING: an unknown type, a group
 * call the group guard refuses, a missing name / scopes / access level, an
 * expiry that is absent, malformed, past or beyond GitLab's longest lifetime
 * (no default expiry, no non-expiring token), and a missing or unusable sink.
 *
 * Once GitLab has issued the token, a sink failure is the issued-then-lost
 * error (the value exists nowhere; rotate the token again).
 */

'use strict';

const ctxLib = require('../context.cjs');
const support = require('./lib/token-support.cjs');

// GitLab's member roles a token may carry: Guest, Reporter, Developer, Maintainer, Owner.
const ACCESS_LEVELS = [10, 20, 30, 40, 50];

module.exports = {
  name: 'token_create',
  description:
    'Creates an access token (project_access or group_access) and writes its value to a required sink; the value is ' +
    'never returned. Name, scopes, accessLevel and expiresAt (YYYY-MM-DD, not past, within GitLab\'s limit) are required. ' +
    'A deploy token (project_deploy, group_deploy) takes no accessLevel, an optional username.',
  inputSchema: {
    type: 'object',
    properties: {
      type: support.TYPE_SCHEMA,
      group: support.GROUP_SCHEMA,
      name: { type: 'string', description: 'Token name.' },
      scopes: { type: 'array', items: { type: 'string' }, description: 'Scopes, e.g. ["read_api"].' },
      accessLevel: { type: 'integer', enum: ACCESS_LEVELS, description: 'Access types: 10 Guest, 20 Reporter, 30 Developer, 40 Maintainer, 50 Owner.' },
      username: { type: 'string', description: 'Deploy types: optional token username.' },
      expiresAt: { type: 'string', description: 'Expiry date, YYYY-MM-DD. Required.' },
      sink: support.SINK_SCHEMA,
    },
    required: ['type', 'name', 'scopes', 'expiresAt', 'sink'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const target = support.resolveTokenTarget(a);
    if (target.refusal) return target.refusal;

    if (typeof a.name !== 'string' || a.name.trim() === '') {
      return ctxLib.refusedResult('token_create requires a non-empty "name"');
    }
    if (!Array.isArray(a.scopes) || a.scopes.length === 0 || a.scopes.some((s) => typeof s !== 'string' || !/^[a-z_]+$/.test(s))) {
      return ctxLib.refusedResult('token_create requires "scopes": a non-empty array of GitLab scope names such as "read_api"');
    }
    const isDeploy = target.spec.family === 'deploy';
    if (isDeploy) {
      // A deploy token has no access level: accepting one would silently drop it.
      if (a.accessLevel !== undefined) return ctxLib.refusedResult(`token_create: a deploy token has no access level, so "accessLevel" is not accepted for "${a.type}"`);
      if (a.username !== undefined && (typeof a.username !== 'string' || a.username.trim() === '')) {
        return ctxLib.refusedResult('token_create: "username" must be a non-empty string when given');
      }
    } else {
      if (a.username !== undefined) return ctxLib.refusedResult(`token_create: "username" applies to deploy tokens only, not "${a.type}"`);
      if (!ACCESS_LEVELS.includes(a.accessLevel)) {
        return ctxLib.refusedResult(`token_create requires "accessLevel" to be one of ${JSON.stringify(ACCESS_LEVELS)}, got ${JSON.stringify(a.accessLevel)}`);
      }
    }
    const expiry = support.validateExpiry(a.expiresAt);
    if (!expiry.ok) return ctxLib.refusedResult(`token_create refused: ${expiry.reason}`);

    return ctxLib.asToolResult(
      support.withRoleHint(target.spec, async () => {
        const { client, projectId } = ctxLib.getClient();
        const issued = await support.issueIntoSink({
          sink: a.sink,
          isRotate: false,
          spec: target.spec,
          issue: async () => {
            const res = await client.rest({
              method: 'POST',
              path: support.collectionPath(target, projectId),
              body: isDeploy
                ? Object.assign({ name: a.name, scopes: a.scopes, expires_at: expiry.date }, a.username === undefined ? {} : { username: a.username })
                : { name: a.name, scopes: a.scopes, access_level: a.accessLevel, expires_at: expiry.date },
            });
            return res.json;
          },
        });
        if (issued.result) return issued.result;
        const result = { type: target.type, created: support.shapeToken(issued.json, target.spec), sink: issued.sink };
        if (target.group !== undefined) result.group = target.group;
        return ctxLib.textResult(result);
      }),
    );
  },
};
