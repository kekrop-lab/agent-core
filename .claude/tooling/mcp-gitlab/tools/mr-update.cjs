// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * tools/mr-update.cjs — the "mr_update" tool (#255, child of the mcp-gitlab
 * server Issue #248). Updates an existing merge request's CONTENT only.
 *
 * THE METHODOLOGY-OWNED FLAGS ARE SERVER-OWNED (#255's own Scope line: "the
 * methodology-owned flags (draft state, delete-source-branch) are
 * server-owned; the caller changes content, not policy"). This tool's own
 * input schema does not even expose a way to un-draft the MR or to disable
 * removing the source branch on merge: every PUT this tool ever sends
 * carries `remove_source_branch: true` unconditionally, and if a `title` is
 * being changed it is re-run through the same Draft-prefixing mr_create
 * uses, so an update can never turn a draft into a ready MR. `draft` is
 * accepted purely for forward compatibility with the (separately-owned)
 * mr_create/mr_update permission-narrowing rule in policy.cjs (#262) that
 * expects callers to assert `draft:true`; this tool's own behaviour never
 * reads its value.
 *
 * CLOSING-KEYWORD REFUSAL is checked against the MR's FINAL combined
 * title+description — the current MR is fetched first and whichever field
 * this call is NOT changing is carried over unchanged, so a caller cannot
 * dodge the check by only ever touching the field the keyword isn't in.
 * Reuses tooling/closing-keyword-guard.sh's own keyword rule
 * (tools/lib/closing-keywords.cjs), never a second copy.
 *
 * At least one of `title`/`description` is required — an update touching
 * neither is a no-op this tool refuses rather than silently sending an
 * empty PUT.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { composeMrDescription } = require('./lib/mr-support.cjs');
const { checkClosingKeywords } = require('./lib/closing-keywords.cjs');

const DRAFT_PREFIX_RE = /^(draft:|wip:)/i;
const NUL = String.fromCharCode(0);

function ensureDraftTitle(title) {
  return DRAFT_PREFIX_RE.test(title.trim()) ? title : `Draft: ${title}`;
}

function containsNul(value) {
  return typeof value === 'string' && value.indexOf(NUL) !== -1;
}

module.exports = {
  name: 'mr_update',
  description:
    'Updates an existing merge request\'s title and/or description CONTENT only — draft state and ' +
    'delete-source-branch are methodology-owned and server-forced on every call, never caller-settable ' +
    'here. Checks the closing-keyword rule against the FINAL combined title+description (current MR ' +
    'content merged with whichever field this call changes), reusing closing-keyword-guard.sh\'s own rule.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to update.' },
      title: { type: 'string', description: 'New MR title, English only. Optional — omit to leave unchanged.' },
      description: {
        type: 'object',
        description: 'New description assembled from parts. Optional — omit to leave unchanged.',
        properties: {
          why: { type: 'string' },
          refs: { type: 'array', items: { type: 'integer' } },
        },
        required: ['why'],
        additionalProperties: false,
      },
      draft: {
        type: 'boolean',
        description: 'Advisory only — its value is IGNORED. Draft state is server-owned and never changed by this tool.',
      },
    },
    required: ['mrIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('"mrIid" must be a positive integer.');

    const wantsTitle = typeof a.title === 'string' && a.title.trim() !== '';
    const wantsDescription = a.description !== undefined && a.description !== null;
    if (!wantsTitle && !wantsDescription) {
      return refusal('nothing to update — provide "title" and/or "description".');
    }

    let newDescriptionText;
    if (wantsDescription) {
      const descResult = composeMrDescription(a.description || {});
      if (!descResult.ok) return refusal(`(${descResult.rule}) ${descResult.reason}`);
      newDescriptionText = descResult.text;
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const mrPath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);

      let current;
      try {
        current = await client.rest({ method: 'GET', path: mrPath });
      } catch (err) {
        return refusal(`could not fetch the current MR: ${err.message}`);
      }
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 181.

      const finalTitle = wantsTitle ? ensureDraftTitle(a.title) : current.json.title;
      const finalDescription = wantsDescription ? newDescriptionText : current.json.description;

      if (containsNul(finalTitle) || containsNul(finalDescription)) {
        return refusal('title/description must not contain a NUL byte.');
      }

      const closingResult = checkClosingKeywords({ title: finalTitle, description: finalDescription });
      if (!closingResult.ok) return refusal(`(${closingResult.rule}) ${closingResult.reason}`);

      const body = { remove_source_branch: true };
      if (wantsTitle) body.title = finalTitle;
      if (wantsDescription) body.description = newDescriptionText;

      // gitlab.cjs's `verify` now checks EVERY field this call actually
      // changes (#282) — a combined title+description update used to
      // compare only the description (mr-update.cjs's own former
      // one-field-per-call narrowing), leaving the title unverified. The
      // multi-check shape costs no extra round trip: the re-fetch already
      // returns the whole MR object, so one fetch backs both comparisons.
      const checks = [];
      if (wantsTitle) {
        checks.push({ field: 'title', expected: finalTitle, extract: (json) => json.title });
      }
      if (wantsDescription) {
        checks.push({ field: 'description', expected: newDescriptionText, extract: (json) => json.description });
      }
      const verify = { refetch: { method: 'GET', path: mrPath }, checks };

      const res = await client.rest({
        method: 'PUT',
        path: mrPath,
        body,
        verify,
      });

      if (res.json.draft !== true) {
        return refusal(
          `GitLab reports MR !${a.mrIid} as no longer a draft after this update — refusing to report success ` +
            '(workflow.md §6: draft/delete-source-branch state is server-owned, never changed by this tool).',
        );
      }

      return {
        isError: false,
        content: [{ type: 'text', text: `OK: mr_update updated !${a.mrIid} (still draft: ${res.json.draft}).` }],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_update refused: ${reason}` }] };
}
