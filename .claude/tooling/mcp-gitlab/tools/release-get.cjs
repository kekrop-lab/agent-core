// VENDORED from agent-core@v2.20.0 — do not edit here; open a task in agent-core
/*
 * tools/release-get.cjs — `release_get` (#429, child of the #426 audit).
 * Reads ONE Release object (`GET projects/:id/releases/:tag_name`) — the
 * missing read half of a write-only surface: `release_create`/
 * `release_update`/`release_delete` all exist, and nothing could look at a
 * Release at all before this. `workflow_overrides.md` §12 states that its
 * steps 7 and 9 run in the opposite order from the vendored checklist
 * PRECISELY because `scripts/publish-release.sh` fires on the tag pipeline
 * and reads THIS project's own Release for that tag SYNCHRONOUSLY, to seed
 * the public mirror's Release description, falling back to the terse
 * annotated-tag message when none exists — so "does the Release actually
 * exist, and does it say what we think it says" is a real precondition of
 * the release procedure, and there was no sanctioned way to check it (that
 * script reads the endpoint directly, evidence the operation is needed, not
 * a reason to leave it there).
 *
 * READ, NOT ARCHITECT-ONLY (#429's own Task text, deliberately diverging
 * from release_create/release_update/release_delete's own ARCHITECT_ONLY_TOOLS
 * routing right beside them in policy.cjs): reading a published Release
 * exposes nothing an execution role could not already read from the
 * Releases page. Routed into policy.cjs's READ_TOOLS in the SAME commit
 * that adds this module.
 *
 * REFUSES NAMING THE TAG WHEN NO RELEASE EXISTS FOR IT, THE SAME PRECHECK
 * SHAPE `release-update.cjs`'s (#428) own existence-precheck GET already
 * uses against this identical endpoint — the deliberate distinction this
 * Task's own scope calls out: an ABSENT Release and a Release whose
 * "description" happens to be an EMPTY STRING are two different facts and
 * must not collapse into one answer. A 404 here refuses, naming the tag,
 * before ever returning a payload; a 200 with `description: ""` returns
 * normally, `description` included verbatim (even when empty) — never
 * dropped or replaced with a placeholder that would make the two cases look
 * the same to a caller.
 */

'use strict';

const ctxLib = require('../context.cjs');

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
  name: 'release_get',
  description:
    'Reads ONE Release object by tag name (GET projects/:id/releases/:tag_name). Refuses, naming the tag, ' +
    'if no Release exists for it — an ABSENT Release and a Release with an empty "description" are distinct ' +
    'facts and are never collapsed into one answer.',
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
      return ctxLib.refusedResult('release_get requires a non-empty "tagName"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const releasePath = ctxLib.projectPath(projectId, `/releases/${encodeURIComponent(tagName)}`);

      // Precheck — the identical existence probe release-update.cjs's own
      // header describes, against the SAME endpoint this handler goes on to
      // actually read (never a second, separate request): a 404 means no
      // Release exists for this tag at all, and that fact must be surfaced
      // as a refusal naming the tag, never silently returned as some
      // placeholder shape that could be mistaken for a Release with empty
      // fields.
      const existing = await ctxLib.probeStatus(
        () => client.rest({ method: 'GET', path: releasePath }),
        404,
        null,
      );
      if (existing === null) {
        return ctxLib.refusedResult(`no Release exists for tag "${tagName}"`, { tagName });
      }

      return ctxLib.textResult(shapeRelease(existing.json || {}));
    });
  },
};
