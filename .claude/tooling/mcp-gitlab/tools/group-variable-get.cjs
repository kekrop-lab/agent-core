// VENDORED from agent-core@v2.43.0 — do not edit here; open a task in agent-core
/*
 * tools/group-variable-get.cjs — `group_variable_get`. Reads ONE group
 * CI/CD variable by key and environment scope, INCLUDING its value (the
 * group counterpart of `variable_get`). Opt-in and ancestor-only through
 * `lib/group-guard.cjs`; Architect-only through policy.cjs.
 *
 * A hidden variable's value cannot be read back from GitLab. It is reported
 * as `valueAvailable: false` with no `value` key at all — never as an empty
 * string, which a caller could mistake for a real empty value.
 */

'use strict';

const ctxLib = require('../context.cjs');
const guard = require('./lib/group-guard.cjs');

const VARIABLE_KEY_PATTERN = /^[A-Za-z0-9_]+$/;

module.exports = {
  name: 'group_variable_get',
  description:
    'Reads one group CI/CD variable by key (and optional environment scope), including its value; a hidden ' +
    'variable\'s value is reported unavailable. Needs groupWrites in the config. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Variable key, e.g. "DEPLOY_TOKEN".' },
      environmentScope: {
        type: 'string',
        description: 'Optional — disambiguates a key defined more than once across environment scopes.',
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
        `group_variable_get requires a "key" matching ${VARIABLE_KEY_PATTERN} (GitLab's own accepted CI/CD variable key shape), got ${JSON.stringify(a.key)}`,
      );
    }
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client } = ctxLib.getClient();
        const query = {};
        if (typeof a.environmentScope === 'string' && a.environmentScope.trim() !== '') {
          query['filter[environment_scope]'] = a.environmentScope;
        }
        const res = await client.rest({
          method: 'GET',
          path: guard.groupApiPath(target.group, `/variables/${encodeURIComponent(a.key)}`),
          query,
        });
        const v = res.json || {};
        const out = {
          group: target.group,
          key: v.key,
          variableType: v.variable_type,
          protected: v.protected,
          masked: v.masked,
          hidden: v.hidden,
          raw: v.raw,
          environmentScope: v.environment_scope,
          description: v.description,
        };
        if (v.hidden === true || typeof v.value !== 'string') {
          out.valueAvailable = false;
        } else {
          out.value = v.value;
        }
        return ctxLib.textResult(out);
      }, guard.GROUP_ROLE_HINT),
    );
  },
};
