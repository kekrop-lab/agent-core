// VENDORED from agent-core@v2.39.0 — do not edit here; open a task in agent-core
/*
 * tools/protected-tags-list.cjs — `protected_tags_list` (#430, child of the
 * #426 audit). Lists this project's protected-tag rules
 * (`GET projects/:id/protected_tags`) — the missing read behind
 * `project_params.md` §9's own "protected tags: pattern v*,
 * create_access_levels 30" fact, carried forward from cut to cut on
 * recollection since the `glab` channel closed (`protected_branches_list`,
 * this module's sibling in the same commit, is the identical gap for the
 * branch side of the same endpoint family — see its own header for the full
 * "why one Task for both" reasoning; not repeated here).
 *
 * READ permission, not Architect-only — same routing decision and same
 * reasoning as `protected_branches_list`: both names go into `policy.cjs`'s
 * `READ_TOOLS` in the same commit, never `ARCHITECT_ONLY_TOOLS`.
 *
 * STRICTLY READ-ONLY — no create/update/delete for protected refs here,
 * identical scope line to `protected_branches_list`.
 *
 * PAGINATION: paginates to the end via `gitlab.cjs`'s own `restPaginated`,
 * same `maxPages` escape hatch as every other list tool in this family. A
 * project with NO protected tags at all must come back as an empty list,
 * never an error — `restPaginated` already returns `[]` for a genuinely
 * empty first page, so no special-casing is needed here for that shape.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #292.
function shapeAccessLevel(a) {
  return {
    accessLevel: a.access_level,
    accessLevelDescription: a.access_level_description,
    userId: a.user_id,
    groupId: a.group_id,
  };
}

function shapeProtectedTag(t) {
  return {
    name: t.name,
    createAccessLevels: Array.isArray(t.create_access_levels) ? t.create_access_levels.map(shapeAccessLevel) : [],
  };
}

module.exports = {
  name: 'protected_tags_list',
  description:
    'Lists this project\'s protected-tag rules (GET projects/:id/protected_tags): pattern/name and ' +
    'create_access_levels. A project with none configured returns an empty list, never an error. Read-only — ' +
    'no create/update/delete for protected refs exists in this tool family.',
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
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const opts = {};
      if (args && Number.isInteger(args.maxPages) && args.maxPages > 0) opts.maxPages = args.maxPages;
      const list = await restPaginated(client, ctxLib.projectPath(projectId, '/protected_tags'), {}, opts);
      return ctxLib.textResult({ protectedTags: list.map(shapeProtectedTag) });
    });
  },
};
