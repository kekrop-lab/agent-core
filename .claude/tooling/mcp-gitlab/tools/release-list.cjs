// VENDORED from agent-core@v2.31.1 — do not edit here; open a task in agent-core
/*
 * tools/release-list.cjs — `release_list` (#429, child of the #426 audit),
 * the list-shaped sibling of `release_get`: lists every Release this project
 * holds (`GET projects/:id/releases`) rather than one by tag name.
 *
 * READ, NOT ARCHITECT-ONLY — same reasoning as `release-get.cjs`'s own
 * header: routed into policy.cjs's READ_TOOLS, not ARCHITECT_ONLY_TOOLS,
 * deliberately diverging from release_create/release_update/release_delete
 * right beside it.
 *
 * PAGINATION: paginates to the complete set by default, via gitlab.cjs's own
 * `restPaginated` (#327's shared helper) — the same convention every other
 * list-shaped reader in this server already uses (milestone_list,
 * milestone_items, pipeline_jobs, ...), never a single unpaginated page that
 * silently drops a project with more Releases than GitLab's own default
 * 20-row page holds. `maxPages` is the same explicit, bound-checked escape
 * those siblings expose — full pagination stays the default.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #289 rework r3, line 181.
function shapeRelease(r) {
  return {
    tagName: r.tag_name,
    name: r.name,
    description: r.description,
    releasedAt: r.released_at,
    createdAt: r.created_at,
  };
}

module.exports = {
  name: 'release_list',
  description:
    'Lists every Release this project holds (GET projects/:id/releases), paginating to the complete set by ' +
    'default — an explicit, bound-checked "maxPages" is the only escape, never a silent partial list shaped ' +
    'like a complete one.',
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
      const list = await restPaginated(client, ctxLib.projectPath(projectId, '/releases'), undefined, opts);
      return ctxLib.textResult({ releases: list.map(shapeRelease) });
    });
  },
};
