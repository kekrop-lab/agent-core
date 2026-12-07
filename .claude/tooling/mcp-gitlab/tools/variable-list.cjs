// VENDORED from agent-core@v2.48.0 — do not edit here; open a task in agent-core
/*
 * tools/variable-list.cjs — `variable_list` (#288). Lists this project's
 * CI/CD variables. Served to the Architect and DevOps, project variables only (see the file-header rationale this Task's
 * three variable-* modules share, restated once here and cross-referenced by
 * the other two): the release path needs these operations, and a bare 403
 * with no reason named is a documented trap on this instance:
 * a Developer-role token gets the identical refusal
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
 * Deletion is the separate `variable_delete` tool (tools/variable-delete.cjs).
 *
 * PAGINATION (#330): used to be a hardcoded `per_page: 100` with no loop
 * past it — a project with more than 100 CI/CD variables silently lost the
 * rest, with no signal that happened. Paginates to the end via gitlab.cjs's
 * own `restPaginated` (#327's shared helper).
 *
 * `maxPages` (#355's sweep): optional pass-through to `restPaginated`'s own
 * `opts.maxPages` — closes the dead end this tool's own guard-exhaustion
 * refusal used to be (naming "maxPages" while this tool's `inputSchema`
 * exposed no such property). Full pagination stays the default.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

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
    'description. Values are deliberately omitted (project variables only; Architect and DevOps). Architect: variable_get reads one value.',
  inputSchema: {
    type: 'object',
    properties: {
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
    },
    additionalProperties: false,
  },
  async handler(args) {
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client, projectId } = ctxLib.getClient();
        const opts = {};
        if (args && Number.isInteger(args.maxPages) && args.maxPages > 0) opts.maxPages = args.maxPages;
        const list = await restPaginated(client, ctxLib.projectPath(projectId, '/variables'), undefined, opts);
        return ctxLib.textResult({ variables: list.map(shapeVariable) });
      }, PERMISSION_FLOOR_HINT, ctxLib.DEVOPS_PERMISSION_FLOOR_HINT),
    );
  },
};
