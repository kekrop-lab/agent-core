// VENDORED from agent-core@v2.44.0 — do not edit here; open a task in agent-core
/*
 * tools/tag-delete.cjs — `tag_delete` (#288). Deletes a tag by name — the
 * missing counterpart to `tag_create.cjs`, needed live when v2.0.0 was
 * withdrawn and done around the server because nothing covered it then.
 * Architect-only (workflow.md §12: "The Architect owns releases").
 *
 * NO NAMING-RULE CHECK, deliberately, same reasoning `branch-delete.cjs`'s
 * own header already states for branches: deleting an existing tag name
 * that no longer matches this project's own vX.Y.Z convention (or never
 * did — an imported/legacy tag) must still be possible. The naming rule
 * guards what gets CREATED, never what may be deleted.
 *
 * NO EXISTENCE PROBE, deliberately — unlike `tag_create.cjs`'s own
 * refuse-on-collision probe. That probe exists so create can name ITS OWN
 * refusal ("already exists") instead of surfacing a bare GitLab 4xx; a
 * delete has no analogous better answer to give ahead of the call — GitLab's
 * own response (a 404 for a name that never existed, or a 403 naming a
 * protected-tag rule) already IS the most specific answer available, and is
 * reported FAITHFULLY (#288's own Task text): this module never rewrites or
 * summarizes it into something vaguer. `v*` is a protected pattern on this
 * instance (project_params.md), so a `v*` tag delete is expected to come
 * back refused by GitLab itself in the ordinary case — that refusal's exact
 * wording is what this tool passes straight through.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'tag_delete',
  description:
    'Deletes a tag by name. No naming-rule check (mirrors branch_delete) and no existence probe — ' +
    'GitLab\'s own refusal (e.g. a protected-tag rule) is reported verbatim, never translated.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Tag name to delete.' },
    },
    required: ['name'],
    additionalProperties: false,
  },
  async handler(args) {
    const name = args && args.name;
    if (typeof name !== 'string' || name.trim() === '') {
      return ctxLib.refusedResult('tag_delete requires a non-empty "name"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      await client.rest({
        method: 'DELETE',
        path: ctxLib.projectPath(projectId, `/repository/tags/${encodeURIComponent(name)}`),
      });
      return ctxLib.textResult({ deleted: name });
    });
  },
};
