// VENDORED from agent-core@v2.53.0 — do not edit here; open a task in agent-core
/*
 * tools/token-list.cjs — `token_list`. Lists the access tokens of the pinned
 * project (`project_access`) or of an ancestor group (`group_access`): id,
 * name, scopes, access level, expiry, active / revoked, last used. NEVER a
 * value: GitLab sends one only in the response that issues or rotates a token.
 *
 * The type dispatch, the group guard (flag + ancestor check, before any
 * request) and the 403 role text live in lib/token-support.cjs. Revoked
 * tokens stay in the list, which is how a revoke is seen to have worked.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');
const support = require('./lib/token-support.cjs');

module.exports = {
  name: 'token_list',
  description:
    'Lists access tokens of the pinned project (project_access) or an ancestor group (group_access, Architect only, ' +
    'needs groupWrites): id, name, scopes, access level, expiry, active/revoked, last used. Never a value. ' +
    'Deploy tokens: project_deploy, group_deploy (username instead of access level).',
  inputSchema: {
    type: 'object',
    properties: {
      type: support.TYPE_SCHEMA,
      group: support.GROUP_SCHEMA,
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
    },
    required: ['type'],
    additionalProperties: false,
  },
  async handler(args) {
    const target = support.resolveTokenTarget(args);
    if (target.refusal) return target.refusal;
    const a = args || {};
    return ctxLib.asToolResult(
      support.withRoleHint(target.spec, async () => {
        const { client, projectId } = ctxLib.getClient();
        const opts = {};
        if (Number.isInteger(a.maxPages) && a.maxPages > 0) opts.maxPages = a.maxPages;
        const list = await restPaginated(client, support.collectionPath(target, projectId), undefined, opts);
        const result = { type: target.type, tokens: list.map((t) => support.shapeToken(t, target.spec)) };
        if (target.group !== undefined) result.group = target.group;
        return ctxLib.textResult(result);
      }),
    );
  },
};
