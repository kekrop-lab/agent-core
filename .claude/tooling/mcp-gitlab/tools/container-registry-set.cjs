// VENDORED from agent-core@v2.41.0 — do not edit here; open a task in agent-core
/*
 * tools/container-registry-set.cjs — `container_registry_set` (#1114). Writes
 * only `container_registry_access_level` through `PUT /projects/:id`. The
 * value is validated against GitLab's vocabulary before any request. The
 * state is read before the write and after it; a value that does not land is
 * refused naming before, requested and after — the contract of
 * `project_settings_set.cjs`, whose header records why `gitlab.cjs`'s
 * string-only `verify` mechanic is not used and the compare is by hand.
 * Architect-only (policy.cjs `ARCHITECT_ONLY_TOOLS`).
 */

'use strict';

const ctxLib = require('../context.cjs');
const gitlab = require('../gitlab.cjs');

const ACCESS_LEVEL_VOCAB = ['disabled', 'private', 'enabled'];

module.exports = {
  name: 'container_registry_set',
  description:
    'Writes this project\'s container_registry_access_level (disabled/private/enabled) and nothing else; the value ' +
    'is validated before any request. Reads the level before and after the write and reports success only from the ' +
    'read-back; a value that fails to land is refused, naming the before/requested/after values. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      container_registry_access_level: {
        type: 'string',
        description: `One of ${ACCESS_LEVEL_VOCAB.join('/')}.`,
      },
    },
    required: ['container_registry_access_level'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const level = a.container_registry_access_level;
    if (typeof level !== 'string' || !ACCESS_LEVEL_VOCAB.includes(level)) {
      return ctxLib.refusedResult(
        `container_registry_set "container_registry_access_level" must be one of ${JSON.stringify(ACCESS_LEVEL_VOCAB)}, ` +
          `got ${JSON.stringify(level)}`,
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const path = ctxLib.projectPath(projectId);

      const beforeRes = await client.rest({ method: 'GET', path });
      const before = (beforeRes.json || {}).container_registry_access_level;

      await client.rest({ method: 'PUT', path, body: { container_registry_access_level: level } });

      const afterRes = await client.rest({ method: 'GET', path });
      const after = (afterRes.json || {}).container_registry_access_level;

      if (after !== level) {
        throw new gitlab.GitlabVerificationError(
          'container_registry_set sent a write but the read-back after the write does not show the requested ' +
            "value — refusing to report success from the write request's own status code alone. " +
            `before=${JSON.stringify(before)}, requested=${JSON.stringify(level)}, after=${JSON.stringify(after)}`,
          { expected: JSON.stringify(level), actual: JSON.stringify(after) },
        );
      }
      return ctxLib.textResult({ before, after });
    });
  },
};
