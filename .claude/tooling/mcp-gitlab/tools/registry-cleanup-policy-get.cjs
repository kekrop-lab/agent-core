// VENDORED from agent-core@v2.42.0 — do not edit here; open a task in agent-core
/*
 * tools/registry-cleanup-policy-get.cjs — `registry_cleanup_policy_get`
 * (#1114). Reads the `container_expiration_policy` object off
 * `GET /projects/:id` and returns its fields as GitLab names them (enabled,
 * cadence, keep_n, older_than, name_regex, name_regex_keep) — never the rest
 * of the project object. A field GitLab omits stays absent from the result,
 * never invented. Architect-only (policy.cjs `ARCHITECT_ONLY_TOOLS`); no
 * arguments.
 */

'use strict';

const ctxLib = require('../context.cjs');
const policyLib = require('./lib/cleanup-policy.cjs');

module.exports = {
  name: 'registry_cleanup_policy_get',
  description:
    'Reads this project\'s container expiration (registry cleanup) policy fields as GitLab names them: enabled, ' +
    'cadence, keep_n, older_than, name_regex, name_regex_keep. A field GitLab omits is absent from the result. ' +
    'Nothing else off the project is returned. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: false,
  },
  async handler() {
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId) });
      return ctxLib.textResult(policyLib.readPolicy(res.json));
    });
  },
};
