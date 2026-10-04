// VENDORED from agent-core@v2.11.1 — do not edit here; open a task in agent-core
/*
 * tools/release-create.cjs — `release_create` (#270). `tag_create.cjs`
 * exists; the Release object it seeds does not, and this repository's own
 * `workflow_overrides.md` §12 is explicit about why the two must be created
 * TOGETHER: since #81, `scripts/publish-release.sh` fires on the tag
 * pipeline itself and reads THIS project's own Release object for that tag
 * SYNCHRONOUSLY, to seed the public mirror's Release description — a
 * Release created after the tag is too late, the pipeline has already run
 * with nothing to read. the release plan therefore puts release-notes
 * before tag-and-release: notes are assembled and reviewed first, then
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
 * #561: `POST projects/:id/releases` mints a LIGHTWEIGHT tag unless the
 * request body also carries `tag_message` — measured empirically against a
 * live instance (parent Issue #560). `tagMessage` is therefore an optional
 * input here, defaulting to the effective release title (`name` when
 * non-empty, else `tagName`) so every successful call always sends a
 * non-empty `tag_message` and always mints an annotated tag; an explicitly
 * passed empty/whitespace-only `tagMessage` is refused up front (a caller
 * error, never a silent fall-back to the default). After the write, a
 * SEPARATE explicit `GET .../repository/tags/<tag>` (never a field on
 * gitlab.cjs's own `verify` mechanic, which is already spoken for here —
 * it re-fetches `/releases/:tag` to verify the Release `description`)
 * confirms the tag object itself actually carries a non-empty `message`;
 * a lightweight tag at this point is refused, naming that the tag exists
 * lightweight while the Release object was created.
 *
 * #562 (second half of parent Issue #560): `attachToExistingTag` — a
 * separately-named REPAIR mode, never a relaxation of the refuse-on-existing-
 * tag rule above. That rule stays exactly as it was for every ordinary call
 * (flag absent/false): a caller who mistypes a tag name still gets refused,
 * never a silent attach. With `attachToExistingTag: true` the meaning
 * inverts on purpose — the tag is now REQUIRED to already exist (this is a
 * repair path, never an alternative create path: a typo'd tag name must
 * never mint a brand-new Release for it), and `ref`/`tagMessage` are refused
 * if given at all, since neither can apply to a tag whose creation has
 * already happened out of band — expressed as an explicit handler-level
 * refusal (see below), not a
 * JSON-schema `required` change, because "required" here depends on this
 * OTHER field's value, something JSON Schema's flat `required` array cannot
 * express without misdescribing one of the two modes. #561's own tag-object
 * verify (above) REFUSES a lightweight tag in ordinary create mode; in
 * attach mode it must REPORT instead — a pre-existing lightweight tag is
 * precisely the state being repaired, not a fresh defect this call caused.
 * Either way the success result for this mode carries an explicit warning:
 * the tag already existed, so ITS OWN tag pipeline already ran with no
 * Release object to read, so this project's own `scripts/publish-release.sh`
 * (or anything else that reads the Release synchronously on that pipeline)
 * got nothing for this tag — the publish target must be checked by hand.
 * This is deliberate: a caller must never be able to read an attach-mode
 * result as "everything is fine now" when the one thing this whole module
 * exists to guarantee (the tag pipeline and the Release existing together)
 * has already, unavoidably, NOT happened for this specific tag.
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
    'Creates a GENUINELY ANNOTATED tag and its Release object TOGETHER, in one POST projects/:id/releases ' +
    "call (workflow_overrides.md §12: scripts/publish-release.sh reads this project's own Release " +
    'synchronously on the tag pipeline, so a Release created afterward is too late). The request always ' +
    'carries a non-empty "tag_message" — GitLab mints a lightweight tag otherwise — defaulting to the ' +
    'effective release title ("name" when non-empty, else "tagName") when "tagMessage" is omitted; an ' +
    'explicitly-passed empty/whitespace-only "tagMessage" is refused up front, no network call. "tagName" ' +
    'must match the vX.Y.Z pattern (refused otherwise, no network call). Refuses if the tag already exists ' +
    "— this tool never attaches a Release to a pre-existing tag, mirroring tag_create's own " +
    'refuse-on-collision rule. After the write, a separate GET .../repository/tags/<tag> confirms the tag ' +
    'object itself is genuinely annotated (non-empty "message"); a lightweight tag at this point is a ' +
    'refused result naming that the tag exists lightweight while the Release object was created. ' +
    '"attachToExistingTag" (#562) is a SEPARATE REPAIR MODE, default false/absent (ordinary behaviour above ' +
    'is unchanged): set true only to attach a Release to a tag an out-of-band tag_create already minted. In ' +
    'this mode the tag is REQUIRED to already exist (refused if not — never an alternative create path), ' +
    '"ref"/"tagMessage" are refused if given at all (neither can apply to a pre-existing tag), a pre-existing ' +
    'LIGHTWEIGHT tag is reported rather than refused, and the success result always carries an explicit ' +
    'warning that this tag\'s own tag pipeline already ran with no Release object to read and the publish ' +
    'target must be checked by hand — never a plain, unqualified success.',
  inputSchema: {
    type: 'object',
    properties: {
      tagName: { type: 'string', description: 'Tag name, e.g. "v1.2.3".' },
      ref: {
        type: 'string',
        description:
          'Commit/branch to cut the tag from — required unless "attachToExistingTag" is true, in which case ' +
          'it is refused if given at all (the tag already exists, so there is nothing left to cut it from).',
      },
      description: {
        type: 'string',
        description: 'Release notes body — the reviewed text (release_plan step release-notes). Required, non-empty.',
      },
      name: { type: 'string', description: 'Optional release title; defaults to the tag name.' },
      tagMessage: {
        type: 'string',
        description:
          'Optional annotated-tag message ("tag_message" on the wire). Defaults to the effective release ' +
          'title ("name" when non-empty, else "tagName") when omitted — the call always mints an annotated ' +
          'tag. An explicitly-passed empty/whitespace-only value is refused, never silently replaced by the ' +
          'default. Refused if given at all together with "attachToExistingTag: true".',
      },
      attachToExistingTag: {
        type: 'boolean',
        description:
          '#562 repair mode, default false. true: attach a Release to a tag that already exists (refused if ' +
          'it does not) — "ref"/"tagMessage" become invalid inputs in this mode and are refused if given; a ' +
          'pre-existing lightweight tag is reported, not refused; the success result carries an explicit ' +
          'warning that the tag pipeline already ran without a Release to read.',
      },
    },
    required: ['tagName', 'description'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (a.attachToExistingTag !== undefined && typeof a.attachToExistingTag !== 'boolean') {
      return ctxLib.refusedResult('release_create requires "attachToExistingTag" to be a boolean when given');
    }
    const attach = a.attachToExistingTag === true;
    if (attach) {
      // #562: in repair mode neither input can apply to a tag that already
      // exists — refused up front, before the tag-name check even, so a
      // caller sees the mode-incompatibility reason rather than an
      // unrelated one.
      if (a.ref !== undefined) {
        return ctxLib.refusedResult(
          'release_create refuses "ref" together with "attachToExistingTag: true" — the tag already exists, ' +
            'there is nothing left to cut it from; omit "ref" entirely in this repair mode',
        );
      }
      if (a.tagMessage !== undefined) {
        return ctxLib.refusedResult(
          'release_create refuses "tagMessage" together with "attachToExistingTag: true" — the tag already ' +
            'exists, its own tag message (if any) cannot be changed by this call; omit "tagMessage" entirely ' +
            'in this repair mode',
        );
      }
    } else if (typeof a.ref !== 'string' || a.ref.trim() === '') {
      return ctxLib.refusedResult('release_create requires a non-empty "ref"');
    }
    if (typeof a.description !== 'string' || a.description.trim() === '') {
      return ctxLib.refusedResult(
        'release_create requires a non-empty "description" (the reviewed release notes — release_plan step release-notes)',
      );
    }
    if (!attach && typeof a.tagMessage === 'string' && a.tagMessage.trim() === '') {
      return ctxLib.refusedResult(
        'release_create requires a non-empty "tagMessage" when it is passed explicitly — omit it entirely to ' +
          'use the default (the effective release title) rather than sending an empty tag message',
      );
    }
    const nameCheck = policy.validateTagName(a.tagName);
    if (!nameCheck.ok) {
      // #721: a release candidate is a legitimate tag name, just not a
      // release — point the caller at the tool that does cut one.
      const naming = ctxLib.getProjectConfig().naming;
      if (policy.validateTagKind(a.tagName, naming).ok) {
        return ctxLib.refusedResult(
          `release_create takes a final vX.Y.Z tag only; "${a.tagName}" is a release-candidate name — use tag_create for a release candidate`,
          nameCheck,
        );
      }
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
      if (!attach && existingTag !== null) {
        return ctxLib.refusedResult(
          `tag "${a.tagName}" already exists — release_create refuses to attach a Release to a pre-existing ` +
            'tag; this project creates the tag and the Release together (workflow_overrides.md §12)',
          { existingCommit: existingTag.json && existingTag.json.commit && existingTag.json.commit.id },
        );
      }
      if (attach && existingTag === null) {
        // #562: this is a REPAIR path, never an alternative create path —
        // a typo'd tag name must never silently mint a brand-new Release,
        // so the mode's own precondition (the tag already exists) is
        // enforced exactly as strictly as the ordinary mode's opposite one.
        return ctxLib.refusedResult(
          `"attachToExistingTag: true" requires tag "${a.tagName}" to already exist, but it does not — this ` +
            'is a repair mode for an out-of-band tag, never an alternative way to create one',
        );
      }

      const effectiveName = typeof a.name === 'string' && a.name.trim() !== '' ? a.name : a.tagName;
      // #561: default the tag message to the effective release title when
      // the caller omits it — every successful call must send a non-empty
      // `tag_message`, or GitLab mints a lightweight tag instead of an
      // annotated one. An explicit `tagMessage` reaches the wire verbatim
      // (only its own trim() is checked, above, to reject an empty/
      // whitespace-only value up front). Neither applies in attach mode
      // (#562) — the tag already exists, so `ref`/`tag_message` are simply
      // never part of the wire body for that mode.
      const body = attach
        ? { tag_name: a.tagName, description: a.description, name: effectiveName }
        : {
            tag_name: a.tagName,
            ref: a.ref,
            description: a.description,
            name: effectiveName,
            tag_message: typeof a.tagMessage === 'string' ? a.tagMessage : effectiveName,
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

      // #561: a SEPARATE explicit tag-object verify, never a field on the
      // `verify` block above — that block is already spoken for re-fetching
      // `/releases/:tag` to verify the Release `description`, and a single
      // `verify.checks` entry cannot re-fetch a DIFFERENT path
      // (`/repository/tags/<tag>`) in the same round trip. GitLab silently
      // mints a lightweight tag when `tag_message` is missing/ignored; this
      // GET is the only way to actually confirm the tag object itself came
      // out annotated rather than trust the POST body echoed back.
      const tagRes = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/repository/tags/${encodeURIComponent(a.tagName)}`),
      });
      const tagMessageStored = tagRes.json && tagRes.json.message;
      const lightweight = typeof tagMessageStored !== 'string' || tagMessageStored.trim() === '';
      if (!attach && lightweight) {
        return ctxLib.refusedResult(
          `release_create wrote the Release object for "${a.tagName}" but the tag it created is LIGHTWEIGHT ` +
            '(no message on the tag object) — the Release exists, the tag does not carry the annotated ' +
            'message it was supposed to; this is never a silent success and never a claim that nothing was written',
          { tagName: a.tagName, releaseCreated: true, tagAnnotated: false },
        );
      }

      if (attach) {
        // #562: this is a REPAIR mode, never an unqualified success — the
        // tag existed BEFORE this call, so its own tag pipeline already ran
        // with no Release object for it to read. Reported here, never
        // refused (unlike the ordinary-mode lightweight case above): a
        // pre-existing lightweight tag is exactly the state being repaired,
        // not a fresh defect this call itself caused.
        return ctxLib.textResult({
          tagName: res.json && res.json.tag_name,
          name: res.json && res.json.name,
          attachedToExistingTag: true,
          tagObjectType: lightweight ? 'lightweight' : 'annotated',
          warning:
            `ATTACH-MODE REPAIR, NOT AN UNQUALIFIED SUCCESS: tag "${a.tagName}" already existed before this ` +
            `call (tag object is ${lightweight ? 'LIGHTWEIGHT' : 'annotated'}) — its own tag pipeline has ` +
            'already run with no Release object to read, so anything downstream that reads the Release ' +
            "synchronously on that pipeline (this project's own scripts/publish-release.sh included) got " +
            'nothing for this tag. The Release object now exists, but the publish target for this tag must ' +
            'still be checked BY HAND.',
        });
      }

      return ctxLib.textResult({
        tagName: res.json && res.json.tag_name,
        name: res.json && res.json.name,
      });
    });
  },
};
