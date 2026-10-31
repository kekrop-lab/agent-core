// VENDORED from agent-core@v2.20.3 — do not edit here; open a task in agent-core
/*
 * tools/variable-delete.cjs — `variable_delete` (#901). Deletes ONE project
 * CI/CD variable by key and environment scope. Served to the Architect and
 * DevOps (policy.cjs matrix), project variables only. Selection (an
 * ambiguous or missing key is refused) and the read-back that decides
 * success are `lib/variable-delete.cjs`, shared with `group_variable_delete`.
 * The result never holds a variable value: only key and scope are read.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { VARIABLE_KEY_PATTERN, deleteVariable } = require('./lib/variable-delete.cjs');

const PERMISSION_FLOOR_HINT =
  'GitLab returned a bare 403 naming no reason. On this instance that is virtually always a PERMISSION ' +
  'FLOOR, not a bad or missing token: GitLab documents Maintainer as the minimum project role for CI/CD ' +
  'variables (measured here as "above Developer"). An execution role never reaches for another role\'s PAT ' +
  'to work around this — escalate to whoever holds Maintainer+ instead.';

module.exports = {
  name: 'variable_delete',
  description:
    'Deletes one project CI/CD variable by key and optional environmentScope. A key under several scopes without ' +
    'a scope, or a missing key, is refused; success only after a read-back shows it gone. Architect and DevOps.',
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Variable key, e.g. "PROBE_KEY".' },
      environmentScope: {
        type: 'string',
        description: 'Optional if the key exists under exactly one scope; required to pick one of several.',
      },
    },
    required: ['key'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (typeof a.key !== 'string' || !VARIABLE_KEY_PATTERN.test(a.key)) {
      return ctxLib.refusedResult(
        `variable_delete requires a "key" matching ${VARIABLE_KEY_PATTERN} (GitLab's own accepted CI/CD variable key shape), got ${JSON.stringify(a.key)}`,
      );
    }
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        return deleteVariable({
          tool: 'variable_delete',
          client,
          listPath: ctxLib.projectPath(projectId, '/variables'),
          key: a.key,
          environmentScope: a.environmentScope,
        });
      }, PERMISSION_FLOOR_HINT, ctxLib.DEVOPS_PERMISSION_FLOOR_HINT),
    );
  },
};
