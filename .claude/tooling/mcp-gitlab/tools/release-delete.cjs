// VENDORED from agent-core@v2.20.5 — do not edit here; open a task in agent-core
/*
 * tools/release-delete.cjs — `release_delete` (#288). Deletes a project
 * Release object by its tag name — the missing counterpart to
 * `release-create.cjs`, needed live when v2.0.0 was withdrawn and done
 * around the server because nothing covered it then. Architect-only
 * (workflow.md §12: "The Architect owns releases").
 *
 * DELETING A RELEASE DOES NOT DELETE ITS UNDERLYING TAG — this is GitLab's
 * own API contract (`DELETE projects/:id/releases/:tag_name` removes only
 * the Release object; the annotated tag `release_create.cjs` created
 * alongside it survives). This asymmetric pairing mirrors `release_create`'s
 * own atomic CREATE (one call makes both); the DELETE side is deliberately
 * NOT symmetric — a caller that needs the tag gone too calls `tag_delete`
 * separately, in a second, explicit step, rather than this tool silently
 * cascading a decision as consequential as removing a tag along with its
 * Release. This is stated here, in the module's own comment, exactly
 * because the withdrawal this Task's own Task text cites needed both, done
 * by hand, with nothing warning that the two are independent operations.
 *
 * NO EXISTENCE PROBE, NO NAMING-RULE CHECK — same reasoning as
 * `tag-delete.cjs`'s own header: GitLab's own refusal for a tag name with no
 * Release attached is already the most specific answer available, reported
 * FAITHFULLY rather than translated into something vaguer (#288's own Task
 * text).
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'release_delete',
  description:
    'Deletes a project Release object by its tag name. Does NOT delete the underlying tag (GitLab\'s own ' +
    'contract) — call tag_delete separately for that. GitLab\'s own refusal is reported verbatim.',
  inputSchema: {
    type: 'object',
    properties: {
      tagName: { type: 'string', description: 'Tag name the Release is attached to.' },
    },
    required: ['tagName'],
    additionalProperties: false,
  },
  async handler(args) {
    const tagName = args && args.tagName;
    if (typeof tagName !== 'string' || tagName.trim() === '') {
      return ctxLib.refusedResult('release_delete requires a non-empty "tagName"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      await client.rest({
        method: 'DELETE',
        path: ctxLib.projectPath(projectId, `/releases/${encodeURIComponent(tagName)}`),
      });
      return ctxLib.textResult({ deleted: tagName, note: 'the underlying tag, if any, was NOT deleted — call tag_delete separately' });
    });
  },
};
