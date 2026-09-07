// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * tools/release-create.cjs — `release_create` (#270). `tag_create.cjs`
 * exists; the Release object it seeds does not, and this repository's own
 * `workflow_overrides.md` §12 is explicit about why the two must be created
 * TOGETHER: since #81, `scripts/publish-release.sh` fires on the tag
 * pipeline itself and reads THIS project's own Release object for that tag
 * SYNCHRONOUSLY, to seed the public mirror's Release description — a
 * Release created after the tag is too late, the pipeline has already run
 * with nothing to read. §12's own checklist therefore reorders its steps 7
 * (tag) and 9 (release notes): notes are assembled and reviewed first, then
 * "create the tag and this project's own Release TOGETHER, in one call to
 * the Releases API (POST projects/:id/releases, which creates the annotated
 * tag object and the Release atomically) rather than a separate git tag -a
 * followed by a later Release creation." This module IS that one call.
 *
 * REFUSES AN EXISTING TAG RATHER THAN ATTACHING TO IT — same refuse-on-
 * collision precedent as tag_create.cjs's own header: a Release object can
 * only be created together with a NEW tag for this tool's own purpose (the
 * atomicity §12 needs), so a tag that already exists means either this
 * release was already cut or the tag was created out-of-band (e.g. by
 * tag_create) — either way, silently attaching a Release to it would hide
 * that fact rather than surface it. `ref` is REQUIRED for the same reason
 * tag_create's own is: the tag does not exist yet, so GitLab needs to know
 * what commit to cut it from.
 *
 * ARCHITECT-ONLY (workflow.md §12: "The Architect owns releases"). Routed
 * into policy.cjs's ARCHITECT_ONLY_TOOLS in the SAME commit that adds this
 * module.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const { stripCR } = require('../gitlab.cjs');

module.exports = {
  name: 'release_create',
  description:
    'Creates an annotated tag and its Release object TOGETHER, in one POST projects/:id/releases call ' +
    "(workflow_overrides.md §12: scripts/publish-release.sh reads this project's own Release synchronously " +
    'on the tag pipeline, so a Release created afterward is too late). "tagName" must match the vX.Y.Z ' +
    'pattern (refused otherwise, no network call). Refuses if the tag already exists — this tool never ' +
    'attaches a Release to a pre-existing tag, mirroring tag_create\'s own refuse-on-collision rule.',
  inputSchema: {
    type: 'object',
    properties: {
      tagName: { type: 'string', description: 'Tag name, e.g. "v1.2.3".' },
      ref: { type: 'string', description: 'Commit/branch to cut the tag from — required, since the tag must not already exist.' },
      description: {
        type: 'string',
        description: 'Release notes body — the reviewed text, workflow.md §12 step 9. Required, non-empty.',
      },
      name: { type: 'string', description: 'Optional release title; defaults to the tag name.' },
    },
    required: ['tagName', 'ref', 'description'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (typeof a.ref !== 'string' || a.ref.trim() === '') {
      return ctxLib.refusedResult('release_create requires a non-empty "ref"');
    }
    if (typeof a.description !== 'string' || a.description.trim() === '') {
      return ctxLib.refusedResult(
        'release_create requires a non-empty "description" (the reviewed release notes — workflow.md §12 step 9)',
      );
    }
    const nameCheck = policy.validateTagName(a.tagName);
    if (!nameCheck.ok) {
      return ctxLib.refusedResult(nameCheck.reason, nameCheck);
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const existingTag = await ctxLib.probeStatus(
        () =>
          client.rest({
            method: 'GET',
            path: ctxLib.projectPath(projectId, `/repository/tags/${encodeURIComponent(a.tagName)}`),
          }),
        404,
        null,
      );
      if (existingTag !== null) {
        return ctxLib.refusedResult(
          `tag "${a.tagName}" already exists — release_create refuses to attach a Release to a pre-existing ` +
            'tag; this project creates the tag and the Release together (workflow_overrides.md §12)',
          { existingCommit: existingTag.json && existingTag.json.commit && existingTag.json.commit.id },
        );
      }

      const body = {
        tag_name: a.tagName,
        ref: a.ref,
        description: a.description,
        name: typeof a.name === 'string' && a.name.trim() !== '' ? a.name : a.tagName,
      };
      // Post-write verify (#282, gitlab.cjs's own verify mechanic). Release
      // notes ran to 5 345 bytes at v2.0.0 with no post-write check at all
      // before this. A Release description was established empirically
      // (against a live instance) to receive NEITHER of the two
      // note-body transformations — GitLab stores it byte-for-byte,
      // trailing newlines included — unlike an Issue/Task description or a
      // Milestone title. Passing an explicit `transform` that only strips
      // CR (never trailing newlines) reflects that; the default
      // note-body prediction would wrongly expect trailing newlines gone
      // and turn every release-notes body that happens to end in one into
      // a false-alarm verification failure.
      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, '/releases'),
        body,
        verify: {
          field: 'description',
          expected: a.description,
          transform: stripCR,
          refetch: {
            method: 'GET',
            path: ctxLib.projectPath(projectId, `/releases/${encodeURIComponent(a.tagName)}`),
            extract: (json) => json.description,
          },
        },
      });
      return ctxLib.textResult({
        tagName: res.json && res.json.tag_name,
        name: res.json && res.json.name,
      });
    });
  },
};
