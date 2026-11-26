// VENDORED from agent-core@v2.38.0 — do not edit here; open a task in agent-core
/*
 * tools/registry-cleanup-policy-set.cjs — `registry_cleanup_policy_set`
 * (#1114). Writes only the named container expiration policy fields through
 * `PUT /projects/:id` (`container_expiration_policy_attributes`). Every
 * field optional, at least one required; only what is named is sent; an
 * unrecognized key is refused by the schema layer; vocabulary and types are
 * validated before any request, with no network call on a violation. The
 * policy is read before and after the write and success is reported only from
 * the read-back; a field that fails to land is refused naming before,
 * requested and after (the by-hand compare `project_settings_set.cjs`
 * documents). Architect-only (policy.cjs `ARCHITECT_ONLY_TOOLS`).
 */

'use strict';

const ctxLib = require('../context.cjs');
const gitlab = require('../gitlab.cjs');
const policyLib = require('./lib/cleanup-policy.cjs');

module.exports = {
  name: 'registry_cleanup_policy_set',
  description:
    'Writes this project\'s container expiration (registry cleanup) policy fields: enabled, cadence, keep_n, ' +
    'older_than, name_regex, name_regex_keep. Every field optional, at least one required; only what is named is ' +
    'sent and an unrecognized key is refused. Values are validated against GitLab\'s vocabulary before any ' +
    'request. Reads the policy before and after the write and reports success only from the read-back; a field ' +
    'that fails to land is refused, naming the before/requested/after values. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      enabled: { type: 'boolean', description: 'Optional — omit to leave unchanged.' },
      cadence: { type: 'string', description: `One of ${policyLib.FIELDS[1].vocab.join('/')}. Optional.` },
      keep_n: { type: 'integer', description: `One of ${policyLib.FIELDS[2].vocab.join('/')}. Optional.` },
      older_than: { type: 'string', description: `One of ${policyLib.FIELDS[3].vocab.join('/')}. Optional.` },
      name_regex: { type: 'string', description: 'Non-empty regex of tags to remove. Optional.' },
      name_regex_keep: { type: 'string', description: 'Non-empty regex of tags to keep. Optional.' },
    },
    required: [],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const requested = policyLib.FIELDS.filter((f) => Object.prototype.hasOwnProperty.call(a, f.key));
    if (requested.length === 0) {
      return ctxLib.refusedResult(
        `registry_cleanup_policy_set requires at least one of ${policyLib.FIELDS.map((f) => f.key).join('/')} — nothing named to change`,
      );
    }
    for (const f of requested) {
      const problem = policyLib.validateValue(f, a[f.key]);
      if (problem) return ctxLib.refusedResult(`registry_cleanup_policy_set "${f.key}" ${problem}`);
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const path = ctxLib.projectPath(projectId);

      const before = policyLib.readPolicy((await client.rest({ method: 'GET', path })).json);

      const wanted = {};
      for (const f of requested) wanted[f.key] = a[f.key];
      await client.rest({ method: 'PUT', path, body: { container_expiration_policy_attributes: wanted } });

      const after = policyLib.readPolicy((await client.rest({ method: 'GET', path })).json);

      const mismatches = requested
        .filter((f) => after[f.key] !== a[f.key])
        .map((f) => ({ field: f.key, requested: a[f.key], observed: after[f.key] }));
      if (mismatches.length > 0) {
        throw new gitlab.GitlabVerificationError(
          'registry_cleanup_policy_set sent a write but the read-back after the write does not show the requested ' +
            `value for ${mismatches.map((m) => m.field).join(', ')} — refusing to report success from the write ` +
            `request's own status code alone. before=${JSON.stringify(before)}, requested=${JSON.stringify(wanted)}, ` +
            `after=${JSON.stringify(after)}, mismatches=${JSON.stringify(mismatches)}`,
          { expected: JSON.stringify(mismatches.map((m) => m.requested)), actual: JSON.stringify(mismatches.map((m) => m.observed)) },
        );
      }
      return ctxLib.textResult({ before, after, changed: requested.map((f) => f.key) });
    });
  },
};
