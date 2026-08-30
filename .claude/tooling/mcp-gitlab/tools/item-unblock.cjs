// VENDORED from agent-core@v2.0.6 — do not edit here; open a task in agent-core
/*
 * tools/item-unblock.cjs — `item_unblock` (#253). The other half of "the
 * only way `blocked` moves" — and the one this Task's dispatch explicitly
 * grades: THE SERVER MUST NEVER DECLARE ANOTHER REPOSITORY'S WORK DONE.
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
 *   2. Every internal dependency closed, but at least one external/opaque
 *      reference is present -> `blocked` is STILL left untouched. This is
 *      NOT the same refusal as (1): the item is, mechanically, "ready" —
 *      but an opaque reference is NEVER resolved by this server (or by any
 *      mechanical rule at all — workflow.md §3's own words: "the reference
 *      itself is never edited out"). The response says so explicitly
 *      ("ready, needs an explicit call") and performs NOTHING: no tool in
 *      this family clears `blocked` for an opaque half on its own
 *      initiative, ever. workflow.md §3 names the one legitimate path —
 *      "the Architect removes blocked by hand ... recording what resolved
 *      it in a prose line" — as a HUMAN act, deliberately outside this
 *      tool's own reach; there is no `force`/`confirmExternal` argument
 *      here that would let a caller talk this tool into doing it anyway.
 *   3. No open internal dependency and no external reference at all ->
 *      `blocked` is removed via ONE REST PUT (`remove_labels` only).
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
    'Removes the "blocked" label — but ONLY when every INTERNAL depends-on entry is closed AND the item names ' +
    'no external/opaque reference. Refuses while any internal dependency is still open, naming which ones. ' +
    'Where the item names an external reference, this tool NEVER decides on its own behalf, even once every ' +
    'internal dependency has closed: it reports "ready, needs an explicit call" and performs NOTHING — the ' +
    "server must never declare another repository's work done (workflow.md §3's human hand-clear for the " +
    'opaque half; there is no override argument that bypasses this).',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to unblock.' },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('item_unblock requires a positive integer "iid"');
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
      if (derived.openInternal.length > 0) {
        return ctxLib.refusedResult(
          `work item #${a.iid} still has ${derived.openInternal.length} open internal dependency(ies) — ` +
            'refusing to unblock; nothing was mutated',
          { openInternal: derived.openInternal },
        );
      }

      // ---- outcome 2: ready except for an external/opaque reference ------
      if (derived.external.length > 0) {
        return ctxLib.refusedResult(
          `work item #${a.iid} has no open internal dependency left, but names ${derived.external.length} ` +
            'external/opaque reference(s) — ready, needs an explicit call: this server never resolves an ' +
            'external reference on its own behalf (workflow.md §3\'s human hand-clear); nothing was mutated',
          { external: derived.external, ready: true },
        );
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
