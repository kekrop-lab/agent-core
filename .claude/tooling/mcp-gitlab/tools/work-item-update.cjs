// VENDORED from agent-core@v2.0.1 — do not edit here; open a task in agent-core
/*
 * tools/work-item-update.cjs — `work_item_update` (#252). Same validations
 * as work_item_create for whatever it actually changes; the
 * structurally-owned fields (repo::*, blocked) are not accepted as input at
 * all, and neither is status — that is its own operation, out of this
 * Task's own scope ("Status transitions, blocking, handoff — the next
 * Task"). Every argument beyond "iid" is optional; an absent one is left
 * untouched.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'work_item_update',
  description:
    'Updates a Task or Issue: title, kind::, description (all four description fields together, or none), ' +
    'milestone, parent (Task only — an Issue takes no parent), and extra user labels — every field optional, ' +
    'an absent one left untouched. repo::*, blocked and status are not accepted as input (structurally owned, ' +
    'or their own separate operation). Returns the same parsed structure work_item_get returns.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The work item to update.' },
      title: { type: 'string' },
      kind: { type: 'string', description: 'One of the portable kind:: values (chore/feature/bug).' },
      dependsOn: {
        type: 'array',
        description: 'Required together with summary/summaryLanguage/english when a description update is given. Each entry: {"link": <iid or external ref>, "kind": "task"|"issue"|"external"}.',
        items: {
          type: 'object',
          properties: {
            // Same TYPE-only bound as work-item-create.cjs's own dependsOn
            // items schema — see that file's comment for the reasoning and
            // for the #304 gap this closes.
            link: { type: ['string', 'integer'] },
            kind: { type: 'string' },
          },
          required: ['link', 'kind'],
          additionalProperties: false,
        },
      },
      summary: { type: 'string' },
      summaryLanguage: { type: 'string' },
      english: { type: 'string' },
      parent: { type: ['integer', 'null'], description: 'Optional new parent Issue iid (Task only), or null to clear it.' },
      milestoneId: { type: 'integer', description: 'Optional numeric milestone id (not iid) — must exist and be open.' },
      labels: {
        type: 'array',
        description: 'Optional extra user labels to ADD. Never a repo::/status::/issue::/kind:: name — those are structurally owned.',
        items: { type: 'string' },
      },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('work_item_update requires a positive integer "iid"');
    }

    // Structurally-owned fields (repo::*, blocked) and status are not
    // editable through this tool at all (#252's own Scope line) — refused
    // explicitly here rather than silently ignored, since this schema's own
    // "additionalProperties: false" is descriptive for an MCP client only
    // and is never enforced by this handler itself.
    const disallowed = ['status', 'repo', 'repoLabel', 'blocked'].filter((k) => Object.prototype.hasOwnProperty.call(a, k));
    if (disallowed.length > 0) {
      return ctxLib.refusedResult(
        `work_item_update does not accept ${disallowed.map((k) => `"${k}"`).join(', ')} — structurally owned, ` +
          'or (status) its own separate operation, out of this tool\'s scope',
      );
    }

    const descriptionPartsGiven = [a.summary, a.summaryLanguage, a.english, a.dependsOn].some(
      (v) => v !== undefined,
    );
    let renderCheck = null;
    if (descriptionPartsGiven) {
      if (a.summary === undefined || a.summaryLanguage === undefined || a.english === undefined || a.dependsOn === undefined) {
        return ctxLib.refusedResult(
          'a description update requires ALL of summary, summaryLanguage, english and dependsOn together — never a partial set',
        );
      }
      const dependsOnCheck = policy.validateDependsOnList(a.dependsOn);
      if (!dependsOnCheck.ok) return ctxLib.refusedResult(dependsOnCheck.reason, dependsOnCheck);
      renderCheck = policy.renderDescription({
        summary: a.summary,
        summaryLanguage: a.summaryLanguage,
        english: a.english,
        dependsOn: a.dependsOn,
      });
      if (!renderCheck.ok) return ctxLib.refusedResult(renderCheck.reason, renderCheck);
    }

    let kindCheck = null;
    if (a.kind !== undefined) {
      kindCheck = policy.validateKind(a.kind);
      if (!kindCheck.ok) return ctxLib.refusedResult(kindCheck.reason, kindCheck);
    }

    const extraLabels = Array.isArray(a.labels) ? a.labels : [];
    const repoAttempt = extraLabels.find((l) => wi.REPO_LABEL_RE.test(l));
    if (repoAttempt) {
      return ctxLib.refusedResult(`"${repoAttempt}" is a repo::* label — structurally owned, never an accepted input`);
    }
    const structuralAttempt = extraLabels.find(
      (l) => wi.KIND_LABEL_RE.test(l) || wi.STATUS_LABEL_RE.test(l) || wi.ISSUE_STATUS_LABEL_RE.test(l) || l === policy.BLOCKED_LABEL,
    );
    if (structuralAttempt) {
      return ctxLib.refusedResult(
        `"${structuralAttempt}" belongs to a structural label family — use the dedicated "kind" field instead of "labels"`,
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);

      const existing = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!existing) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);
      const itemType = existing.workItemType && existing.workItemType.name;

      if (itemType === 'Issue' && a.parent !== undefined && a.parent !== null) {
        return ctxLib.refusedResult('an Issue takes no parent');
      }

      let parentGid;
      let parentGidGiven = false;
      if (a.parent === null) {
        parentGid = null;
        parentGidGiven = true;
      } else if (a.parent !== undefined) {
        const parentNode = await wi.fetchWorkItemNodeByIid(client, fullPath, a.parent);
        if (!parentNode) return ctxLib.refusedResult(`parent #${a.parent} does not exist on this project`);
        const parentType = parentNode.workItemType && parentNode.workItemType.name;
        if (parentType !== 'Issue') {
          return ctxLib.refusedResult(`a Task's parent may only be an Issue — #${a.parent} is a "${parentType}"`);
        }
        parentGid = parentNode.id;
        parentGidGiven = true;
      }

      if (a.milestoneId !== undefined) {
        const milestoneCheck = await wi.resolveOpenMilestone(client, projectId, a.milestoneId);
        if (!milestoneCheck.ok) return ctxLib.refusedResult(milestoneCheck.reason, milestoneCheck);
      }

      if (renderCheck && a.dependsOn.length > 0) {
        const unresolved = await wi.findUnresolvedInternalDependsOn(client, projectId, a.dependsOn);
        if (unresolved.length > 0) {
          return ctxLib.refusedResult('one or more internal depends-on entries do not resolve to an existing item', {
            unresolved,
          });
        }
      }

      const addLabels = extraLabels.slice();
      const removeLabels = [];
      if (kindCheck) {
        const { labelTitles } = wi.parseWidgets(existing);
        const oldKind = labelTitles.find((l) => wi.KIND_LABEL_RE.test(l));
        if (oldKind && oldKind !== `kind::${a.kind}`) removeLabels.push(oldKind);
        addLabels.push(`kind::${a.kind}`);
      }

      if (
        a.title !== undefined ||
        renderCheck ||
        addLabels.length > 0 ||
        removeLabels.length > 0 ||
        a.milestoneId !== undefined
      ) {
        await wi.patchIssue(client, projectId, a.iid, {
          title: a.title,
          description: renderCheck ? renderCheck.text : undefined,
          addLabels,
          removeLabels,
          milestoneId: a.milestoneId,
        });
      }

      if (parentGidGiven) {
        const parentResult = await wi.setWorkItemParent(client, { gid: existing.id, parentGid });
        if (!parentResult.ok) return ctxLib.refusedResult(parentResult.reason, parentResult);
      }

      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      return ctxLib.textResult(wi.shapeWorkItem(node));
    });
  },
};
