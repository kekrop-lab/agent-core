// VENDORED from agent-core@v2.43.0 — do not edit here; open a task in agent-core
/*
 * tools/job-token-allowlist-remove.cjs — `job_token_allowlist_remove` (#1114).
 * Removes exactly one group or project from the pinned project's CI/CD job
 * token inbound allowlist per call: exactly one of targetProjectId /
 * targetGroupId (both or neither is refused before any request). Removing an
 * entry that is not listed is refused, never reported as success. The
 * allowlist is read before the write and again after it; success needs the
 * target absent with every other entry unchanged, otherwise the call is
 * refused naming before, requested and after — which also covers a concurrent
 * change between the reads. A target the instance does not know comes back as
 * the instance's own refusal. Architect-only (policy.cjs
 * `ARCHITECT_ONLY_TOOLS`).
 */

'use strict';

const ctxLib = require('../context.cjs');
const allowlist = require('./lib/job-token-allowlist.cjs');

const TOOL = 'job_token_allowlist_remove';

module.exports = {
  name: TOOL,
  description:
    'Removes exactly one group or project from this project\'s CI/CD job token inbound allowlist: exactly one of ' +
    'targetProjectId / targetGroupId (numeric id). An entry not listed is refused. Reads the allowlist ' +
    'before and after the write and reports success only from the read-back; any disagreement is refused, ' +
    'naming the before/requested/after state. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      targetProjectId: { type: 'integer', description: 'Numeric id of the project to remove. Exclusive with targetGroupId.' },
      targetGroupId: { type: 'integer', description: 'Numeric id of the group to remove. Exclusive with targetProjectId.' },
    },
    required: [],
    additionalProperties: false,
  },
  async handler(args) {
    const parsed = allowlist.parseTarget(TOOL, args || {});
    if (parsed.refusal) return parsed.refusal;
    const { target } = parsed;
    const targetKey = allowlist.keyOf(target);

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const before = await allowlist.readEntries(client, projectId);
      if (!before.some((e) => allowlist.keyOf(e) === targetKey)) {
        return ctxLib.refusedResult(`${TOOL}: ${target.kind} ${target.id} is not on the allowlist — nothing changed`);
      }

      await client.rest({ method: 'DELETE', path: `${allowlist.listPath(target.kind, projectId)}/${target.id}` });

      const after = await allowlist.readEntries(client, projectId);
      allowlist.assertExactly(TOOL, before, after, target, before.map(allowlist.keyOf).filter((k) => k !== targetKey));
      return ctxLib.textResult({ before, after, target });
    });
  },
};
