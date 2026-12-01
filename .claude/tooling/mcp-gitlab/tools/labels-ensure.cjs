// VENDORED from agent-core@v2.42.0 — do not edit here; open a task in agent-core
/*
 * tools/labels-ensure.cjs — the "labels_ensure" tool (#261). Idempotently
 * creates every label in the mandatory kind::/status::/issue:: + signalling
 * families `tooling/mcp-gitlab/labels.cjs` declares (derived from
 * policy.cjs, colours/descriptions transcribed from
 * `tooling/provision-tracker.sh` — see that module's own header for the
 * full account). An already-present label is left completely untouched;
 * there is no delete or rename here, ever (field-notes.md §1).
 *
 * This file itself carries no label data and no provisioning logic of its
 * own — both live in `../labels.cjs`, shared with `label-create.cjs`, so
 * neither tool module duplicates the other's copy of the vocabulary.
 *
 * Connection facts (host/projectId/role/secretsDir), AND the optional
 * repo::* label, come from the session's own environment, via
 * ../context.cjs (MCP_GITLAB_REPO_LABEL — same source work-item-create.cjs
 * already reads it from, #252) — never a "tools/call" argument (#258,
 * session identity). This tool's inputSchema carries none of those
 * properties; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { ensureLabels } = require('../labels.cjs');

module.exports = {
  name: 'labels_ensure',
  description:
    'Idempotently creates every label in the mandatory kind::/status::/issue:: + signalling families this ' +
    "methodology requires (workflow.md §2), matching the colours/descriptions tooling/provision-tracker.sh " +
    'uses. Already-present labels are left completely untouched — never edited, deleted or renamed ' +
    "(field-notes.md §1: deleting a label anonymizes its history, renaming rewrites it retroactively). " +
    'Also ensures this server\'s own configured repo::* label exists (created if absent; otherwise never ' +
    'touched — it is group-level shared state); a no-op when the server has none configured.',
  inputSchema: {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: false,
  },
  async handler() {
    return ctxLib.asToolResult(async () => {
      const { client, projectId, repoLabel } = ctxLib.getClient();

      const report = await ensureLabels(client, projectId, { repoLabel: repoLabel || undefined });
      const summary =
        report.created.length === 0
          ? `OK: labels_ensure changed nothing — all ${report.total} mandatory label(s) already existed.`
          : `OK: labels_ensure created ${report.created.length} of ${report.total} mandatory label(s): ${report.created.join(', ')}.`;

      return {
        isError: false,
        content: [{ type: 'text', text: `${summary}\n${JSON.stringify(report)}` }],
      };
    });
  },
};
