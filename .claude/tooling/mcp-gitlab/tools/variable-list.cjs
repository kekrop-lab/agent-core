// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/variable-list.cjs — `variable_list` (#288). Lists this project's
 * CI/CD variables. ARCHITECT-ONLY (see the file-header rationale this Task's
 * three variable-* modules share, restated once here and cross-referenced by
 * the other two): the release path needs these operations, and a bare 403
 * with no reason named is a documented trap on this instance
 * (docs/gitlab-field-lessons.md) — a Developer-role token gets the identical refusal
 * on read AND write, which reads like a bad token unless the message says
 * otherwise. `withPermissionFloorHint` (context.cjs) is what makes that
 * refusal name the real cause: a role floor (GitLab documents Maintainer as
 * the minimum; measured here as "above Developer"), not a credential
 * problem — so nobody burns time re-checking a perfectly good PAT.
 *
 * VALUES ARE DELIBERATELY OMITTED FROM THIS TOOL'S OWN OUTPUT. A list call
 * has no single named target — it returns every variable this project
 * carries in one shot, including ones the caller was not asking about. To
 * read one variable's actual value, `variable_get` names it explicitly; that
 * one-name-at-a-time shape is the deliberate boundary between "confirm which
 * keys/scopes/flags exist" (this tool) and "read a specific secret" (that
 * one) — printing every value here would put every secret this project owns
 * into one tool result and this session's own transcript, for a caller that
 * may only have wanted to confirm a key's existence or its `protected`/
 * `masked` flags.
 *
 * DELETION IS OUT OF SCOPE FOR THIS WHOLE FAMILY (#288's own Task text: "Scope:
 * list, get, and set"). No `variable_delete` tool exists, and none is
 * planned by this Task — recorded here, in the module's own comment, rather
 * than left as a silent absence (the exact failure mode #288 exists to end).
 * A future Task that genuinely needs it is a fresh, deliberate decision, not
 * an oversight this comment failed to flag.
 */

'use strict';

const ctxLib = require('../context.cjs');

const PERMISSION_FLOOR_HINT =
  'GitLab returned a bare 403 naming no reason. On this instance that is virtually always a PERMISSION ' +
  'FLOOR, not a bad or missing token: GitLab documents Maintainer as the minimum project role for CI/CD ' +
  'variables (measured here as "above Developer" — Developer gets this same bare 403 on both read and ' +
  'write). An execution role never reaches for another role\'s PAT to work around this ' +
  '— escalate to whoever holds Maintainer+ instead (workflow.md §11).';

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own
// header) — #292.
function shapeVariable(v) {
  return {
    key: v.key,
    variableType: v.variable_type,
    protected: v.protected,
    masked: v.masked,
    raw: v.raw,
    environmentScope: v.environment_scope,
    description: v.description,
  };
}

module.exports = {
  name: 'variable_list',
  description:
    'Lists this project\'s CI/CD variables — key, type, protected/masked/raw flags, environment scope, ' +
    'description. Values are deliberately omitted (use variable_get for one named key). Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {},
    additionalProperties: false,
  },
  async handler() {
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const res = await client.rest({
          method: 'GET',
          path: ctxLib.projectPath(projectId, '/variables'),
          query: { per_page: 100 },
        });
        const list = Array.isArray(res.json) ? res.json : [];
        return ctxLib.textResult({ variables: list.map(shapeVariable) });
      }, PERMISSION_FLOOR_HINT),
    );
  },
};
