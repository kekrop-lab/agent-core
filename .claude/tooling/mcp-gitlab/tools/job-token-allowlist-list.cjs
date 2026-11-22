// VENDORED from agent-core@v2.37.0 — do not edit here; open a task in agent-core
/*
 * tools/job-token-allowlist-list.cjs — `job_token_allowlist_list` (#1114).
 * Read-only list of every entry of the pinned project's CI/CD job token
 * INBOUND allowlist, groups and projects both, each as {kind, id, path}. An
 * empty allowlist is an empty list, never an error. Architect-only
 * (policy.cjs `ARCHITECT_ONLY_TOOLS`); no arguments.
 */

'use strict';

const ctxLib = require('../context.cjs');
const allowlist = require('./lib/job-token-allowlist.cjs');

module.exports = {
  name: 'job_token_allowlist_list',
  description:
    'Lists every entry of this project\'s CI/CD job token inbound allowlist, groups and projects both, each as ' +
    '{kind, id, path}; read to the end across pages. An empty allowlist is an empty list. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: false,
  },
  async handler() {
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const entries = await allowlist.readEntries(client, projectId);
      return ctxLib.textResult({ entries });
    });
  },
};
