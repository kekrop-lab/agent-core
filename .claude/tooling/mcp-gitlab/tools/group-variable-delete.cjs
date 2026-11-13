// VENDORED from agent-core@v2.31.0 — do not edit here; open a task in agent-core
/*
 * tools/group-variable-delete.cjs — `group_variable_delete` (#901). Deletes
 * ONE CI/CD variable of the pinned project's parent group (or a named
 * ancestor group) by key and environment scope. ARCHITECT-ONLY by
 * policy.cjs's deny-by-default matrix; closed unless the project config sets
 * `groupWrites: true`, and ancestor-only — both decided by
 * `lib/group-guard.cjs` from the config alone, before any request.
 * Selection and the read-back are `lib/variable-delete.cjs`, shared with
 * `variable_delete`. The result never holds a variable value.
 */

'use strict';

const ctxLib = require('../context.cjs');
const guard = require('./lib/group-guard.cjs');
const { VARIABLE_KEY_PATTERN, deleteVariable } = require('./lib/variable-delete.cjs');

module.exports = {
  name: 'group_variable_delete',
  description:
    'Deletes one group CI/CD variable by key and optional environmentScope (default group: the pinned project\'s ' +
    'parent). Ambiguous or missing key refused; success only after a read-back. Needs groupWrites. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Variable key, e.g. "DEPLOY_TOKEN".' },
      environmentScope: {
        type: 'string',
        description: 'Optional if the key exists under exactly one scope; required to pick one of several.',
      },
      group: {
        type: 'string',
        description: 'Optional full group path; must be an ancestor of the pinned project. Default: its parent group.',
      },
    },
    required: ['key'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const target = guard.guardGroup(a.group);
    if (target.refusal) return target.refusal;
    if (typeof a.key !== 'string' || !VARIABLE_KEY_PATTERN.test(a.key)) {
      return ctxLib.refusedResult(
        `group_variable_delete requires a "key" matching ${VARIABLE_KEY_PATTERN} (GitLab's own accepted CI/CD variable key shape), got ${JSON.stringify(a.key)}`,
      );
    }
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client } = ctxLib.getClient();
        return deleteVariable({
          tool: 'group_variable_delete',
          client,
          listPath: guard.groupApiPath(target.group, '/variables'),
          key: a.key,
          environmentScope: a.environmentScope,
          extraResult: { group: target.group },
        });
      }, guard.GROUP_ROLE_HINT),
    );
  },
};
