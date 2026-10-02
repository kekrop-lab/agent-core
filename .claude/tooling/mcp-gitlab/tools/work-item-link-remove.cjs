// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/work-item-link-remove.cjs — `work_item_link_remove` (#645, child of
 * Issue #643). ARCHITECT-ONLY (policy.cjs's ARCHITECT_ONLY_TOOLS, like the
 * other structural link/hierarchy mutations, e.g. `setWorkItemParent`'s own
 * caller) — removes ONE `relates_to` link via REST
 * `DELETE .../issues/:iid/links/:issue_link_id` (`work-items.cjs`'s own
 * `deleteIssueLink`).
 *
 * INPUT SHAPE DECISION (#645's own Scope line 2: "decide whether to also
 * accept issueLinkId, pick the least ambiguous shape and document it"):
 * `iid` + `targetIid` (the ordinary case — a caller already knows the two
 * work items by iid, the same vocabulary `depends-on`/`work_item_links`
 * already use) plus an OPTIONAL `targetProjectId` disambiguator, never a
 * REQUIRED `issueLinkId`. GitLab's own `issue_link_id` is an opaque id a
 * caller can only ever learn from a prior `work_item_links` read, which
 * would make the ordinary path two round trips for no real safety gain: the
 * one genuine ambiguity `targetIid` alone can hit — the SAME iid existing as
 * a link target in more than one project — already has a natural
 * disambiguator in `targetProjectId` (exactly the field `work_item_links`
 * itself reports for each link), so `issueLinkId` is never accepted as
 * input at all; a genuinely ambiguous call is refused, naming every
 * candidate, rather than silently picking one.
 *
 * DEPENDS-ON GUARD, BOTH DIRECTIONS (#645's own Scope line 2, "Check the
 * reverse direction too"): refuses when EITHER end still names the other in
 * its own `dependsOn` — this item's own (`iid`'s), read the SAME way
 * `work_item_links` reads it (`work-items.cjs`'s own `internalDependsOnIids`),
 * and — for a SAME-PROJECT link only, since a cross-project item's own
 * description is outside this server's own reach (it is pinned to one
 * project for its whole lifetime, `docs/mcp-gitlab.md`'s own "Role
 * resolution" section) — the TARGET's own. Refusing on either end is the
 * safer reading (#645's own Scope line: "pick it unless you find a concrete
 * reason against it and say why") — deleting the link would leave whichever
 * end still names the dependency with a `depends-on` entry and no visible
 * mirror any more, exactly the silent divergence Issue #643 was filed over
 * in the first place; no concrete reason was found to prefer the narrower,
 * one-end-only reading. A depends-on text this server cannot mechanically
 * parse (`format:'legacy-prose'`) is treated the SAME conservative way: this
 * tool REFUSES rather than silently deleting a link it cannot actually prove
 * is safe to remove (`AGENTS.md`'s own default engineering bar — validation
 * at a trust boundary ahead of a destructive write is not this role's own
 * call to relax).
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'work_item_link_remove',
  description:
    'Removes ONE RELATED (relates_to) link from a Task/Issue, via REST DELETE .../issues/:iid/links/:issue_link_id. ' +
    'Refuses a link whose own link_type is not relates_to (never a hierarchy edge or any other link type); refuses ' +
    'when no link to "targetIid" exists (naming the item\'s current links), or when more than one does (naming ' +
    'every candidate, and asking for "targetProjectId" to disambiguate); refuses when the target is still named in ' +
    'EITHER end\'s own "dependsOn" (this item\'s, or — for a same-project link — the target\'s own) with a ' +
    'message naming work_item_update\'s "dependsOn" as the way to drop the dependency first; refuses outright, ' +
    'rather than guess, when either end\'s own depends-on text exists but cannot be mechanically parsed.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task/Issue the link is removed FROM.' },
      targetIid: { type: 'integer', description: 'The OTHER end of the link — the same "targetIid" work_item_links reports.' },
      targetProjectId: {
        type: 'integer',
        description:
          'Optional disambiguator, only needed when "targetIid" alone matches more than one of this item\'s own ' +
          'links (the SAME iid existing as a link target in more than one project) — the same "targetProjectId" ' +
          'work_item_links reports for each link.',
      },
    },
    required: ['iid', 'targetIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const iid = args && args.iid;
    const targetIid = args && args.targetIid;
    const targetProjectId = args && args.targetProjectId;
    if (!Number.isInteger(iid) || iid <= 0) {
      return ctxLib.refusedResult('work_item_link_remove requires a positive integer "iid"');
    }
    if (!Number.isInteger(targetIid) || targetIid <= 0) {
      return ctxLib.refusedResult('work_item_link_remove requires a positive integer "targetIid"');
    }
    if (targetProjectId !== undefined && (!Number.isInteger(targetProjectId) || targetProjectId <= 0)) {
      return ctxLib.refusedResult('"targetProjectId", when given, must be a positive integer');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const links = await ctxLib.probeStatus(() => wi.fetchIssueLinks(client, projectId, iid), 404, null);
      if (links === null) return ctxLib.refusedResult(`work item #${iid} does not exist on this project`);

      const candidates = links.filter(
        (l) => l.targetIid === targetIid && (targetProjectId === undefined || l.targetProjectId === targetProjectId),
      );
      if (candidates.length === 0) {
        return ctxLib.refusedResult(
          `no link to #${targetIid}${targetProjectId !== undefined ? ` in project ${targetProjectId}` : ''} found ` +
            `among #${iid}'s own links`,
          { links },
        );
      }
      if (candidates.length > 1) {
        return ctxLib.refusedResult(
          `link to #${targetIid} is ambiguous among #${iid}'s own links — it exists in more than one target ` +
            'project; retry with "targetProjectId" naming one of the candidates',
          { candidates },
        );
      }
      const link = candidates[0];
      if (link.linkType !== wi.RELATES_TO_LINK_TYPE) {
        return ctxLib.refusedResult(
          `link #${link.issueLinkId} to #${targetIid} is a "${link.linkType}" link, not "relates_to" — this tool ` +
            'never removes a hierarchy edge or any other link type',
          { link },
        );
      }

      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const sourceNode = await wi.fetchWorkItemNodeByIid(client, fullPath, iid);
      const sourceDependsOn = sourceNode ? wi.shapeWorkItem(sourceNode).dependsOn : null;
      const sourceInternal = wi.internalDependsOnIids(sourceDependsOn);
      if (!sourceInternal.computable) {
        return ctxLib.refusedResult(
          `#${iid}'s own depends-on text exists but cannot be mechanically parsed — refusing rather than guessing ` +
            `whether it still names #${targetIid}`,
        );
      }
      if (sourceInternal.iids.includes(targetIid)) {
        return ctxLib.refusedResult(
          'this link is also a depends-on entry; to remove it, drop the dependency via work_item_update (dependsOn)',
        );
      }

      if (link.sameProject) {
        const targetNode = await wi.fetchWorkItemNodeByIid(client, fullPath, targetIid);
        if (targetNode) {
          const targetDependsOn = wi.shapeWorkItem(targetNode).dependsOn;
          const targetInternal = wi.internalDependsOnIids(targetDependsOn);
          if (!targetInternal.computable) {
            return ctxLib.refusedResult(
              `#${targetIid}'s own depends-on text exists but cannot be mechanically parsed — refusing rather ` +
                `than guessing whether it still names #${iid}`,
            );
          }
          if (targetInternal.iids.includes(iid)) {
            return ctxLib.refusedResult(
              `this link is also a depends-on entry on the other end (#${targetIid} depends on #${iid}); to ` +
                `remove it, drop the dependency via work_item_update (dependsOn) on #${targetIid}`,
            );
          }
        }
      }

      await wi.deleteIssueLink(client, projectId, iid, link.issueLinkId);
      return ctxLib.textResult({
        removed: { targetIid, targetProjectId: link.targetProjectId, issueLinkId: link.issueLinkId, linkType: link.linkType },
      });
    });
  },
};
