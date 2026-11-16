// VENDORED from agent-core@v2.34.0 — do not edit here; open a task in agent-core
/*
 * tools/branch-delete.cjs — deletes a branch by name (#257's own Scope
 * line). No naming-rule check here (unlike branch_create): deleting an
 * arbitrary/already-existing branch name that no longer matches this
 * project's own conventions must still be possible (e.g. cleaning up a
 * leftover from before a convention changed) — the naming rule guards what
 * gets CREATED, not what may be deleted.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'branch_delete',
  description: 'Deletes a branch by name.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Branch name to delete.' },
    },
    required: ['name'],
    additionalProperties: false,
  },
  async handler(args) {
    const name = args && args.name;
    if (typeof name !== 'string' || name.trim() === '') {
      return ctxLib.refusedResult('branch_delete requires a non-empty "name"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      await client.rest({
        method: 'DELETE',
        path: ctxLib.projectPath(projectId, `/repository/branches/${encodeURIComponent(name)}`),
      });
      return ctxLib.textResult({ deleted: name });
    });
  },
};
