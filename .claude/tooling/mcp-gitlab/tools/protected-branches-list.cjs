// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
/*
 * tools/protected-branches-list.cjs — `protected_branches_list` (#430, child
 * of the #426 audit). Lists this project's protected-branch rules
 * (`GET projects/:id/protected_branches`) — the missing read behind
 * `project_params.md` §9's own `chore/release-v*` protected-branch fact
 * (`push_access_levels`/`merge_access_levels` both 40, `allow_force_push:
 * false`), which is currently carried forward from cut to cut by
 * recollection because no tool could re-read it since the `glab` channel
 * closed. `project_settings_get` (#353) deliberately does not cover this —
 * it reads only the merge-gate/branch settings §12 step 2 names
 * (`merge_method`, the `only_allow_merge_if_*` flags, `default_branch`), not
 * protected-ref rules, a separate GitLab surface entirely.
 *
 * READ permission, not Architect-only (Task #430's own Scope line): both
 * this tool and its `protected_tags_list` sibling go into `policy.cjs`'s
 * `READ_TOOLS`, in the same commit — these rules are project configuration
 * every role is already governed by (which branch it may push to), and
 * reading them exposes no credential, unlike the CI/CD-variable reads that
 * genuinely are Architect-only (`variable_list`/`variable_get` in
 * `ARCHITECT_ONLY_TOOLS`).
 *
 * STRICTLY READ-ONLY (Task #430's own Scope line): no create/update/delete
 * for protected refs here. Changing who may push to a protected branch is a
 * security-boundary act; if it is ever wanted, it is its own Task with its
 * own argument.
 *
 * PAGINATION: this endpoint can return more rows than one default page
 * (#330's own reasoning, applied here identically to `milestone_list`) —
 * paginates to the end via `gitlab.cjs`'s own `restPaginated`, with the same
 * `maxPages` escape hatch (#355's sweep) rather than a hard, invisible cap.
 * A project with NO protected branches at all must come back as an empty
 * list, never an error — `restPaginated` already returns `[]` for a
 * genuinely empty first page (its own `isLastPage` check fires immediately),
 * so no special-casing is needed here for that shape.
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

function shapeProtectedBranch(b) {
  return {
    id: b.id,
    name: b.name,
    pushAccessLevels: Array.isArray(b.push_access_levels) ? b.push_access_levels.map(shapeAccessLevel) : [],
    mergeAccessLevels: Array.isArray(b.merge_access_levels) ? b.merge_access_levels.map(shapeAccessLevel) : [],
    allowForcePush: b.allow_force_push,
  };
}

module.exports = {
  name: 'protected_branches_list',
  description:
    'Lists this project\'s protected-branch rules (GET projects/:id/protected_branches): pattern/name, ' +
    'push/merge access levels, allow_force_push. A project with none configured returns an empty list, never ' +
    'an error. Read-only — no create/update/delete for protected refs exists in this tool family.',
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
      const list = await restPaginated(client, ctxLib.projectPath(projectId, '/protected_branches'), {}, opts);
      return ctxLib.textResult({ protectedBranches: list.map(shapeProtectedBranch) });
    });
  },
};
