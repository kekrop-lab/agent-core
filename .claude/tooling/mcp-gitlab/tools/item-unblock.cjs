// VENDORED from agent-core@v2.39.0 — do not edit here; open a task in agent-core
/*
 * tools/item-unblock.cjs — `item_unblock` (#253, explicit-intent path added
 * by #423 closing the dead end measured in #422). The other half of "the
 * only way `blocked` moves" — and the one this Task's dispatch explicitly
 * grades: THE SERVER MUST NEVER DECLARE ANOTHER REPOSITORY'S WORK DONE ON
 * ITS OWN INFERENCE — an explicit caller assertion is not this server
 * deciding; it is the record of a human's decision, made elsewhere.
 *
 * Reads the item's OWN depends-on list (parsed off its description, the
 * authoritative source for the bare-iid half — workflow.md §3), checks
 * every INTERNAL (task/issue) entry's real GitLab state, and hands the
 * result to `policy.cjs`'s `deriveBlocked` — the SAME pure function
 * `work_item_create` and (since #369) `work_item_update` also call, never a
 * second, hand-rolled copy of "what counts as open".
 *
 * THREE OUTCOMES, exactly the ones workflow.md §3/§11 name:
 *   1. At least one internal dependency still open -> REFUSED, naming which
 *      ones. `blocked` is left untouched — no request is sent to change it.
 *      This check runs FIRST and is NEVER bypassed by `externalResolved`:
 *      the flag speaks for the opaque half only, and an open internal
 *      dependency refuses regardless of what the caller asserts about the
 *      opaque half.
 *   2. Every internal dependency closed, but at least one external/opaque
 *      reference is present, AND the caller has not supplied BOTH
 *      `externalResolved: true` and a non-empty `resolvedBy` -> `blocked` is
 *      STILL left untouched. This is NOT the same refusal as (1): the item
 *      is, mechanically, "ready" — but an opaque reference is never resolved
 *      by this server on its own initiative. The response says so
 *      explicitly ("ready, needs an explicit call") and performs NOTHING.
 *      Passing `externalResolved`/`resolvedBy` moves the same situation into
 *      outcome 2b below instead of this one; neither argument alone changes
 *      this outcome at all (see the input-schema validation below).
 *   2b. Every internal dependency closed, at least one external/opaque
 *       reference is present, and the caller HAS supplied both
 *       `externalResolved: true` and a non-empty `resolvedBy` -> this is the
 *       explicit-intent path (#423, reading A of #422): the tool records
 *       `resolvedBy` on the item as a durable note (a GitLab comment — the
 *       item's `depends-on` field itself is NEVER edited, so the opaque
 *       reference stays permanently recorded per workflow.md §3/§7), then
 *       removes `blocked`. The server still never decides FOR the caller —
 *       `externalResolved` is not inferred from anything the server can see
 *       (it cannot read the referenced item at all, being pinned to one
 *       project); it is the caller's own explicit assertion, taken at face
 *       value and recorded verbatim.
 *   3. No open internal dependency and no external reference at all ->
 *      `blocked` is removed via ONE REST PUT (`remove_labels` only) — exactly
 *      as before, `externalResolved`/`resolvedBy` are irrelevant here (there
 *      is no opaque half to speak for).
 *
 * `externalResolved`/`resolvedBy` are REQUIRED TOGETHER, never independently
 * meaningful: neither one alone changes outcome 2's behaviour at all, which
 * keeps today's callers (that pass neither) byte-for-byte unaffected.
 *
 * FAILURE WINDOW in outcome 2b (#423 rework r1) — the SAME non-atomic shape
 * `park-answer.cjs`'s own header already documents under its "FAILURE
 * WINDOW" heading, followed here rather than reinvented: `createNote`
 * (POST, above) and the following `wi.patchIssue` (PUT, removing `blocked`)
 * are TWO SEPARATE, SEQUENTIAL HTTP calls with no rollback between them —
 * GitLab's REST API has no endpoint that posts a note and patches labels in
 * one request, so a genuinely atomic version of outcome 2b does not exist
 * to write, exactly as `park-answer.cjs` explains for its own note-then-PUT
 * pair. If the note POST succeeds and the following PUT then fails
 * (network blip, transient 5xx, a bad label name), this item is left
 * ARGUABLY WORSE OFF than `park_answer`'s own documented case: a durable
 * note is now on record asserting "opaque-half dependency(ies) explicitly
 * resolved — <resolvedBy>" while `blocked` is STILL PRESENT — a misleading
 * trace for any future reader who trusts the note over the label state.
 * The `catch` around the PUT below turns this into an honestly-worded
 * refusal that NAMES the note already posted and states plainly that
 * `blocked` is still set, rather than letting a bare GitLab error (e.g. a
 * transient 5xx body) obscure what actually happened.
 *   RECOVERY: NEVER retry `item_unblock` to "fix" this — `createNote`
 *   already succeeded and is not idempotent, so a retry would post a
 *   SECOND, duplicate note (the identical non-retryability `park-answer.cjs`
 *   documents for its own case). The only real recovery is a human/
 *   Architect clearing `blocked` directly in the tracker's own web UI, or
 *   an escape-hatch API call — there is no in-family tool that removes
 *   `blocked` other than this one.
 *
 * Who may set `externalResolved`, and on what basis, is a WORKFLOW rule
 * (workflow.md §3), not something this module enforces — it cannot: it has
 * no way to distinguish an Architect's own inference from an explicit user
 * statement, since both arrive as the identical boolean. This module trusts
 * the caller's assertion and records it plainly.
 *
 * ARCHITECT-ONLY (workflow.md §3, same reasoning as item_block). Routed
 * into policy.cjs's ARCHITECT_ONLY_TOOLS in the SAME commit that adds this
 * module.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const policy = require('../policy.cjs');
const { GitlabRequestError } = require('../gitlab.cjs');
const { createNote } = require('./lib/notes.cjs');

/**
 * Fetches the real GitLab `state` ("opened"/"closed") for one internal
 * (task/issue) depends-on link. A 404 (the referenced item no longer
 * exists, or never did) counts as still OPEN — never silently treated as
 * closed, which would be exactly the "declare it done without checking"
 * failure mode this whole tool exists to avoid, just moved from the
 * external half to a broken internal link instead.
 */
async function fetchIssueState(client, projectId, iid) {
  try {
    // New field read here? scripts/contract-check.cjs's violationsForRest* /
    // violationsForWorkItems* must be re-derived (see that file's own
    // header) — #289 rework r3, line 181.
    const res = await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${iid}` });
    return res.json && res.json.state;
  } catch (e) {
    if (e instanceof GitlabRequestError && e.statusCode === 404) return null;
    throw e;
  }
}

module.exports = {
  name: 'item_unblock',
  description:
    'Removes the "blocked" label — but ONLY when every INTERNAL depends-on entry is closed. Refuses while any ' +
    'internal dependency is still open, naming which ones — that check runs FIRST and is NEVER bypassed by the ' +
    'opaque-half arguments below. Where the item ALSO names an external/opaque reference: passing neither ' +
    '"externalResolved" nor "resolvedBy" reports "ready, needs an explicit call" and performs NOTHING, exactly ' +
    'as before this tool ever accepted them. Passing BOTH "externalResolved: true" and a non-empty "resolvedBy" ' +
    'is the caller\'s own explicit assertion that every opaque reference has shipped — never this server\'s own ' +
    'inference, since it is pinned to one project and cannot read the referenced item — and the tool then ' +
    'records "resolvedBy" on the item as a durable note and clears "blocked"; "depends-on" itself is never ' +
    'edited. Either argument alone (never both) is refused outright.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to unblock.' },
      externalResolved: {
        type: 'boolean',
        description:
          'Explicit assertion that every opaque/external depends-on reference on this item has already shipped. ' +
          'Required TOGETHER with "resolvedBy" — supplying only this one does nothing but refuse. Must be exactly ' +
          'true when supplied. Never set on this role\'s own inference — only on an explicit user statement, ' +
          'quoted verbatim in "resolvedBy".',
      },
      resolvedBy: {
        type: 'string',
        description:
          'Non-empty prose naming what resolved the opaque reference(s) (e.g. "dashboard!12 merged, v0.4.0 ' +
          'tagged"). Required TOGETHER with "externalResolved" — supplying only this one does nothing but refuse. ' +
          'Recorded verbatim as a durable note on the item; the depends-on field itself is never edited.',
      },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('item_unblock requires a positive integer "iid"');
    }

    // ---- opaque-half explicit-intent arguments: required TOGETHER, never
    // independently meaningful (#423). Validated up front, before any
    // network call, exactly like the iid check above — a caller supplying
    // only one of the pair gets a clean refusal naming the pairing rule,
    // never a silent no-op.
    const externalResolvedProvided = Object.prototype.hasOwnProperty.call(a, 'externalResolved');
    const resolvedByProvided = Object.prototype.hasOwnProperty.call(a, 'resolvedBy');
    if (externalResolvedProvided !== resolvedByProvided) {
      return ctxLib.refusedResult(
        'item_unblock: "externalResolved" and "resolvedBy" are required TOGETHER for the opaque-half ' +
          'explicit-intent path — neither one alone does anything; omit both for the ordinary refusal.',
      );
    }
    let explicitIntent = false;
    if (externalResolvedProvided && resolvedByProvided) {
      if (a.externalResolved !== true) {
        return ctxLib.refusedResult('item_unblock: "externalResolved" must be exactly true when supplied');
      }
      if (typeof a.resolvedBy !== 'string' || a.resolvedBy.trim() === '') {
        return ctxLib.refusedResult('item_unblock: "resolvedBy" must be a non-empty string when supplied');
      }
      explicitIntent = true;
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const { description, labelTitles } = wi.parseWidgets(node);
      const descParts = typeof description === 'string' ? policy.parseDescription(description) : null;
      const dependsOnList = descParts && descParts.ok ? descParts.dependsOn : [];

      const closedInternalIids = [];
      for (const entry of dependsOnList) {
        if (!entry || entry.kind === 'external') continue;
        // eslint-disable-next-line no-await-in-loop -- a small list per call, deliberately serial
        const state = await fetchIssueState(client, projectId, entry.link);
        if (state === 'closed') closedInternalIids.push(entry.link);
      }

      const derived = policy.deriveBlocked(dependsOnList, closedInternalIids);

      // ---- outcome 1: at least one internal dependency still open --------
      // Never bypassed by explicitIntent — the flag speaks for the opaque
      // half only, and this branch is checked before either outcome below
      // ever looks at `derived.external` or `explicitIntent` at all.
      if (derived.openInternal.length > 0) {
        return ctxLib.refusedResult(
          `work item #${a.iid} still has ${derived.openInternal.length} open internal dependency(ies) — ` +
            'refusing to unblock; nothing was mutated',
          { openInternal: derived.openInternal },
        );
      }

      // ---- outcome 2 / 2b: an external/opaque reference is present -------
      if (derived.external.length > 0) {
        if (!explicitIntent) {
          // outcome 2: no explicit-intent arguments supplied — unchanged.
          return ctxLib.refusedResult(
            `work item #${a.iid} has no open internal dependency left, but names ${derived.external.length} ` +
              'external/opaque reference(s) — ready, needs an explicit call: this server never resolves an ' +
              'external reference on its own behalf (workflow.md §3\'s human hand-clear); nothing was mutated',
            { external: derived.external, ready: true },
          );
        }

        // outcome 2b: explicit-intent path (#423) — the caller has asserted
        // (never this server inferring it) that every opaque reference has
        // shipped. Record the assertion as a durable note FIRST, then clear
        // `blocked` — `depends-on` itself is never touched.
        if (!labelTitles.includes(policy.BLOCKED_LABEL)) {
          return ctxLib.textResult({
            iid: a.iid,
            blocked: false,
            alreadyUnblocked: true,
            external: derived.external,
          });
        }
        const note = await createNote(
          client,
          projectId,
          a.iid,
          `item_unblock: opaque-half dependency(ies) explicitly resolved — ${a.resolvedBy}`,
        );
        try {
          await wi.patchIssue(client, projectId, a.iid, { removeLabels: [policy.BLOCKED_LABEL] });
        } catch (e) {
          // FAILURE WINDOW (#423 rework r1) — see this file's own header.
          // The note above already landed; wrap the PUT's failure so the
          // refusal names it explicitly rather than surfacing a bare
          // GitLab error that leaves the half-applied state implicit.
          throw new GitlabRequestError(
            `item_unblock: note #${note.id} recording "resolvedBy" was already posted, but the following ` +
              `"blocked" removal then failed (${e.message}) — "blocked" is STILL PRESENT on #${a.iid} even ` +
              'though the note now asserts the opaque half was resolved; do NOT retry item_unblock (createNote ' +
              'is not idempotent and would post a duplicate note) — clear "blocked" manually instead',
            { statusCode: e.statusCode },
          );
        }
        return ctxLib.textResult({
          iid: a.iid,
          blocked: false,
          alreadyUnblocked: false,
          external: derived.external,
          resolvedBy: a.resolvedBy,
        });
      }

      // ---- outcome 3: genuinely clear — one REST PUT, remove_labels only -
      if (!labelTitles.includes(policy.BLOCKED_LABEL)) {
        return ctxLib.textResult({ iid: a.iid, blocked: false, alreadyUnblocked: true });
      }
      await wi.patchIssue(client, projectId, a.iid, { removeLabels: [policy.BLOCKED_LABEL] });
      return ctxLib.textResult({ iid: a.iid, blocked: false, alreadyUnblocked: false });
    });
  },
};
