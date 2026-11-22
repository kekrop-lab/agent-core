// VENDORED from agent-core@v2.37.0 — do not edit here; open a task in agent-core
/*
 * tools/container-registry-get.cjs — `container_registry_get` (#1114). Reads
 * the one field `container_registry_access_level` off `GET /projects/:id`,
 * never the whole project object: a narrow single-purpose read in the same
 * spirit as `project_settings_get.cjs`, not a pass-through for other project
 * fields. Architect-only (policy.cjs `ARCHITECT_ONLY_TOOLS`); no arguments —
 * host and project come from the session's own context.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'container_registry_get',
  description:
    'Reads this project\'s container_registry_access_level (disabled/private/enabled) and nothing else off the ' +
    'project. Host/project come from the session\'s own context, never a call argument. Architect-only.',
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
      const p = res.json || {};
      return ctxLib.textResult({ container_registry_access_level: p.container_registry_access_level });
    });
  },
};
