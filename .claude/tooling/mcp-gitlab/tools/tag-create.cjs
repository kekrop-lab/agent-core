// VENDORED from agent-core@v2.13.0 — do not edit here; open a task in agent-core
/*
 * tools/tag-create.cjs — creates a release tag (#257's own Scope line:
 * "tag_create — name validated against the vX.Y.Z rule; refuses an existing
 * tag rather than moving it"). Two refusals, in order, before any mutating
 * call is made:
 *   1. the name is checked by policy.cjs's validateTagKind (#721): a final
 *      vX.Y.Z, or a release candidate vX.Y.Z-rc.N (default pattern, or this
 *      project's own naming["pre-release-tag"]); the result names the kind.
 *      No network call needed to fail this one. release_create stays
 *      final-only on purpose: an rc tag starts the project's tag pipeline
 *      (e.g. a test-stand deploy) but is not a release cut. tag_delete has
 *      no naming rule at all, so it already deletes a mistaken rc tag —
 *      decision: left unchanged;
 *   2. a live GET probes whether the tag already exists; if it does, this
 *      tool refuses outright rather than moving it — GitLab's own tag API
 *      has no "move" semantics either (creating over an existing name is
 *      itself rejected server-side), but the probe means the refusal names
 *      the exact rule ("already exists") instead of surfacing a bare GitLab
 *      4xx from the create call.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');

module.exports = {
  name: 'tag_create',
  description:
    'Creates a tag. "name" must be a final vX.Y.Z or a release-candidate vX.Y.Z-rc.N (N an integer from 1; ' +
    'a project may override the rc pattern via naming["pre-release-tag"]) — refused otherwise, no network call; ' +
    'the result names the tag kind ("release" or "pre-release"). A pre-release tag starts the project\'s tag ' +
    'pipeline (e.g. a test-stand deploy) and is not a release cut: the final vX.Y.Z tag and its Release ' +
    '(release_create, final-only) are created only on the user\'s release decision. ' +
    'Refuses if the tag already exists — never moves an existing tag.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Tag name, e.g. "v1.2.3" or "v1.2.3-rc.1".' },
      ref: { type: 'string', description: 'Commit/branch to tag.' },
      message: { type: 'string', description: 'Optional annotated-tag message.' },
    },
    required: ['name', 'ref'],
    additionalProperties: false,
  },
  async handler(args) {
    const name = args && args.name;
    const ref = args && args.ref;
    if (typeof ref !== 'string' || ref.trim() === '') {
      return ctxLib.refusedResult('tag_create requires a non-empty "ref"');
    }
    const nameCheck = policy.validateTagKind(name, ctxLib.getProjectConfig().naming);
    if (!nameCheck.ok) {
      return ctxLib.refusedResult(nameCheck.reason, nameCheck);
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const existing = await ctxLib.probeStatus(
        () =>
          client.rest({
            method: 'GET',
            path: ctxLib.projectPath(projectId, `/repository/tags/${encodeURIComponent(name)}`),
          }),
        404,
        null,
      );
      if (existing !== null) {
        return ctxLib.refusedResult(`tag "${name}" already exists — refusing to move it`, {
          existingCommit: existing.json && existing.json.commit && existing.json.commit.id,
        });
      }

      const query = { tag_name: name, ref };
      if (typeof args.message === 'string' && args.message.trim() !== '') {
        query.message = args.message;
      }
      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, '/repository/tags'),
        query,
      });
      return ctxLib.textResult({
        name: res.json && res.json.name,
        commit: res.json && res.json.commit && res.json.commit.id,
        kind: nameCheck.kind,
      });
    });
  },
};
