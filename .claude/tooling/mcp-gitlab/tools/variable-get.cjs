// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * tools/variable-get.cjs — `variable_get` (#288). Reads ONE CI/CD variable
 * by key, INCLUDING its value — the one-name-at-a-time counterpart to
 * `variable_list`'s own deliberate value omission (see that module's header
 * for why: naming exactly one key is the boundary that makes returning its
 * secret value a reasoned choice rather than a blanket dump). Architect-only,
 * same rationale as the whole variable-* family: the bare
 * 403 trap docs/gitlab-field-lessons.md records, rewritten by `withPermissionFloorHint` to name the real cause
 * (a role floor, not a bad token) — see `variable-list.cjs`'s own header for
 * the shared reasoning, not repeated in full here.
 *
 * `key` is checked against GitLab's own accepted key shape
 * (`/^[A-Za-z0-9_]+$/`) before any network call — the same
 * refuse-before-network-call shape `tag_create`'s own name check uses, never
 * a silent pass-through of a value GitLab would reject anyway with a less
 * specific message.
 *
 * `environmentScope` is optional and maps to GitLab's own
 * `filter[environment_scope]` query parameter — needed only when the same
 * key is defined more than once, scoped to different environments; omitted,
 * GitLab's own default (the `*` / all-environments entry, or the sole
 * definition when there is only one) applies.
 */

'use strict';

const ctxLib = require('../context.cjs');

const VARIABLE_KEY_PATTERN = /^[A-Za-z0-9_]+$/;

const PERMISSION_FLOOR_HINT =
  'GitLab returned a bare 403 naming no reason. On this instance that is virtually always a PERMISSION ' +
  'FLOOR, not a bad or missing token: GitLab documents Maintainer as the minimum project role for CI/CD ' +
  'variables (measured here as "above Developer" — Developer gets this same bare 403 on both read and ' +
  'write). An execution role never reaches for another role\'s PAT to work around this ' +
  '— escalate to whoever holds Maintainer+ instead (workflow.md §11).';

module.exports = {
  name: 'variable_get',
  description:
    'Reads one CI/CD variable by key, including its value. "key" must match GitLab\'s own accepted key ' +
    'shape (refused otherwise, no network call). Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Variable key, e.g. "CONTRACT_CHECK_TOKEN".' },
      environmentScope: {
        type: 'string',
        description: 'Optional — disambiguates a key defined more than once across environment scopes.',
      },
    },
    required: ['key'],
    additionalProperties: false,
  },
  async handler(args) {
    const key = args && args.key;
    if (typeof key !== 'string' || !VARIABLE_KEY_PATTERN.test(key)) {
      return ctxLib.refusedResult(
        `variable_get requires a "key" matching ${VARIABLE_KEY_PATTERN} (GitLab's own accepted CI/CD variable key shape), got ${JSON.stringify(key)}`,
      );
    }
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const query = {};
        if (typeof args.environmentScope === 'string' && args.environmentScope.trim() !== '') {
          query['filter[environment_scope]'] = args.environmentScope;
        }
        const res = await client.rest({
          method: 'GET',
          path: ctxLib.projectPath(projectId, `/variables/${encodeURIComponent(key)}`),
          query,
        });
        const v = res.json || {};
        // New field read here? scripts/contract-check.cjs's violationsForRest* /
        // violationsForWorkItems* must be re-derived (see that file's own
        // header) — #292.
        return ctxLib.textResult({
          key: v.key,
          value: v.value,
          variableType: v.variable_type,
          protected: v.protected,
          masked: v.masked,
          raw: v.raw,
          environmentScope: v.environment_scope,
          description: v.description,
        });
      }, PERMISSION_FLOOR_HINT),
    );
  },
};
