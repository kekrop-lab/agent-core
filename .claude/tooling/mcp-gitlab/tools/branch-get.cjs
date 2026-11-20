// VENDORED from agent-core@v2.35.1 — do not edit here; open a task in agent-core
/*
 * tools/branch-get.cjs — reads one branch by name (#257's own Scope line).
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'branch_get',
  description: 'Reads one branch by name: its head commit and protection state.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Branch name to read.' },
    },
    required: ['name'],
    additionalProperties: false,
  },
  async handler(args) {
    const name = args && args.name;
    if (typeof name !== 'string' || name.trim() === '') {
      return ctxLib.refusedResult('branch_get requires a non-empty "name"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/repository/branches/${encodeURIComponent(name)}`),
      });
      const json = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 181.
      return ctxLib.textResult({
        name: json.name,
        commit: json.commit && json.commit.id,
        protected: json.protected,
        default: json.default,
        merged: json.merged,
      });
    });
  },
};
