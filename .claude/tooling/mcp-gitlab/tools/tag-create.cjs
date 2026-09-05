// VENDORED from agent-core@v2.0.14 — do not edit here; open a task in agent-core
/*
 * tools/tag-create.cjs — creates a release tag (#257's own Scope line:
 * "tag_create — name validated against the vX.Y.Z rule; refuses an existing
 * tag rather than moving it"). Two refusals, in order, before any mutating
 * call is made:
 *   1. the name is checked against policy.cjs's DEFAULT_TAG_PATTERN
 *      (validateTagName) — no network call needed to fail this one;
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
    'Creates a tag. "name" must match the vX.Y.Z pattern (refused otherwise, no network call). ' +
    'Refuses if the tag already exists — never moves an existing tag.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Tag name, e.g. "v1.2.3".' },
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
    const nameCheck = policy.validateTagName(name);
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
      });
    });
  },
};
