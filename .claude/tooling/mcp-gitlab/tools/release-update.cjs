// VENDORED from agent-core@v2.20.3 — do not edit here; open a task in agent-core
/*
 * tools/release-update.cjs — `release_update` (#428, child of the #426
 * audit). Edits an EXISTING Release's `description`/`name` — the missing
 * repair path found live when the v2.0.11 release notes shipped carrying
 * `#424`/`#425`, violating `adoption/README.md`'s absolute "No tracker
 * references" rule with no way to fix the text afterward.
 * `release_create.cjs` deliberately refuses when the tag already exists (it
 * only ever creates a tag and its Release TOGETHER — `workflow_overrides.md`
 * §12), and `release_delete` + re-create is not an acceptable substitute:
 * deleting a Release on a published tag destroys the artifact the public
 * mirror was seeded from and rewrites release history to fix a typo. This
 * module is the missing third case — edit the text of an already-published
 * Release, in place, leaving both the tag and the Release's own existence
 * untouched.
 *
 * SCOPE IS DELIBERATELY NARROW — `description`/`name` ONLY, never
 * `released_at`/`milestones`/asset links (#428's own Scope line). GitLab's
 * `PUT projects/:id/releases/:tag_name` endpoint accepts all of those, but
 * retro-dating a release or silently re-pointing its milestones is a
 * different act with different consequences than fixing a typo in the
 * notes, and neither has a caller in this repository today; this module's
 * own inputSchema simply does not expose them (`additionalProperties:
 * false` refuses a stray one outright, the same shape `release_create`'s
 * own inputSchema already uses).
 *
 * PRECHECK-THEN-ACT, REFUSAL NAMING THE ACTUAL STATE — the shape
 * `job-play.cjs` (#427) established for its own sibling in the #426 audit:
 * GET the Release for `tagName` first; a 404 there means no Release exists
 * for that tag, and this module refuses NAMING THE TAG rather than ever
 * creating one as a side effect — that is `release_create`'s own job, and
 * its refuse-on-EXISTING-tag rule (`release-create.cjs`'s own header) is
 * the deliberate mirror of this refuse-on-MISSING-Release rule: the two
 * tools' precondition checks are exact opposites of each other, by design,
 * so a caller can never reach either module's write path by guessing.
 *
 * AT LEAST ONE OF `description`/`name` IS REQUIRED — the same "nothing to
 * update" refusal `mr_update.cjs` already uses for its own optional-field
 * pair, rather than silently sending an empty PUT.
 *
 * ARCHITECT-ONLY (`workflow.md` §12: "The Architect owns releases"), same
 * class as `release_create`/`release_delete`/`tag_create` — routed into
 * `policy.cjs`'s `ARCHITECT_ONLY_TOOLS` in the SAME commit that adds this
 * module.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { stripCR } = require('../gitlab.cjs');

module.exports = {
  name: 'release_update',
  description:
    'Edits an EXISTING Release\'s "description" and/or "name" only (PUT projects/:id/releases/:tag_name) — ' +
    'never "released_at"/"milestones"/asset links, and never the underlying tag. Refuses, naming the tag, ' +
    'if no Release exists for it — this tool never creates one as a side effect (that is release_create\'s ' +
    'own job, and its refuse-on-existing-tag rule is the deliberate mirror of this one).',
  inputSchema: {
    type: 'object',
    properties: {
      tagName: { type: 'string', description: 'Tag name the Release is attached to. Required.' },
      description: {
        type: 'string',
        description: 'New release notes body. Optional — omit to leave unchanged. At least one of "description"/"name" is required.',
      },
      name: {
        type: 'string',
        description: 'New release title. Optional — omit to leave unchanged. At least one of "description"/"name" is required.',
      },
    },
    required: ['tagName'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (typeof a.tagName !== 'string' || a.tagName.trim() === '') {
      return ctxLib.refusedResult('release_update requires a non-empty "tagName"');
    }
    const wantsDescription = typeof a.description === 'string' && a.description.trim() !== '';
    const wantsName = typeof a.name === 'string' && a.name.trim() !== '';
    if (!wantsDescription && !wantsName) {
      return ctxLib.refusedResult('release_update requires at least one of "description"/"name" — nothing to update');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const releasePath = ctxLib.projectPath(projectId, `/releases/${encodeURIComponent(a.tagName)}`);

      // Precheck — mirrors release-create.cjs's own existing-tag probe, but
      // for the opposite condition: does a Release for this tag ALREADY
      // exist. A 404 here means there is nothing to edit, and this module
      // must never create one as a side effect (release_create's own job).
      const existing = await ctxLib.probeStatus(
        () => client.rest({ method: 'GET', path: releasePath }),
        404,
        null,
      );
      if (existing === null) {
        return ctxLib.refusedResult(
          `no Release exists for tag "${a.tagName}" — release_update never creates one as a side effect; ` +
            'use release_create to cut a new tag and its Release together',
          { tagName: a.tagName },
        );
      }

      const body = {};
      if (wantsDescription) body.description = a.description;
      if (wantsName) body.name = a.name;

      // Post-write verify (#282, gitlab.cjs's own verify mechanic) —
      // multi-field shape (mr-update.cjs's own precedent) so a combined
      // description+name update verifies both fields off the ONE re-fetch.
      // "description" reuses release-create.cjs's own empirically-confirmed
      // transform (CR stripped, trailing newlines kept byte-for-byte — a
      // Release description does NOT follow the note-body rule); "name" has
      // no such live evidence of its own, so its check carries no explicit
      // "transform" at all and falls back to gitlab.cjs's own internal
      // default note-body prediction (predictStoredValue, applied
      // automatically by performVerification when a check omits its own
      // transform) — the same default milestone_update's own title check
      // already relies on for a comparably short title-shaped field.
      const checks = [];
      if (wantsDescription) {
        checks.push({ field: 'description', expected: a.description, extract: (json) => json.description, transform: stripCR });
      }
      if (wantsName) {
        checks.push({ field: 'name', expected: a.name, extract: (json) => json.name });
      }

      const res = await client.rest({
        method: 'PUT',
        path: releasePath,
        body,
        verify: { refetch: { method: 'GET', path: releasePath }, checks },
      });
      const j = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292.
      return ctxLib.textResult({ tagName: j.tag_name, name: j.name });
    });
  },
};
