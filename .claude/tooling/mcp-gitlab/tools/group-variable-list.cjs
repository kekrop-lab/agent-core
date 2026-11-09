// VENDORED from agent-core@v2.24.0 — do not edit here; open a task in agent-core
/*
 * tools/group-variable-list.cjs — `group_variable_list`. Lists the CI/CD
 * variables of the pinned project's parent group (or a higher ancestor
 * group named in `group`). ARCHITECT-ONLY by policy.cjs's deny-by-default
 * matrix, and closed unless the project config sets `groupWrites: true` —
 * both the opt-in and the ancestor-only target are decided by
 * `lib/group-guard.cjs` from the config alone, before any request.
 *
 * VALUES ARE NEVER PART OF THE RESULT, hidden or not — the same boundary
 * `variable_list` draws: a list returns every variable, so a value is read
 * only one named key at a time through `group_variable_get`.
 *
 * Paginates to the end through gitlab.cjs's `restPaginated`; `maxPages` is
 * the optional pass-through every list tool offers.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');
const guard = require('./lib/group-guard.cjs');

// New field read here? scripts/contract-check.cjs's violationsForRest* must
// be re-derived (see that file's own header).
function shapeVariable(v) {
  return {
    key: v.key,
    variableType: v.variable_type,
    protected: v.protected,
    masked: v.masked,
    hidden: v.hidden,
    raw: v.raw,
    environmentScope: v.environment_scope,
    description: v.description,
  };
}

module.exports = {
  name: 'group_variable_list',
  description:
    'Lists CI/CD variables of the pinned project\'s parent group (or a named ancestor group): key, type, ' +
    'protected/masked/hidden/raw, scope, description. Never values. Needs groupWrites in the config. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      group: {
        type: 'string',
        description: 'Optional full group path; must be an ancestor of the pinned project. Default: its parent group.',
      },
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
    const a = args || {};
    const target = guard.guardGroup(a.group);
    if (target.refusal) return target.refusal;
    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        const { client } = ctxLib.getClient();
        const opts = {};
        if (Number.isInteger(a.maxPages) && a.maxPages > 0) opts.maxPages = a.maxPages;
        const list = await restPaginated(client, guard.groupApiPath(target.group, '/variables'), undefined, opts);
        return ctxLib.textResult({ group: target.group, variables: list.map(shapeVariable) });
      }, guard.GROUP_ROLE_HINT),
    );
  },
};
