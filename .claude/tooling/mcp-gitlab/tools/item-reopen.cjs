// VENDORED from agent-core@v2.16.1 — do not edit here; open a task in agent-core
/*
 * tools/item-reopen.cjs — `item_reopen` (#270). The reverse of
 * item-close.cjs: reopens a closed item AND re-enters it at a status/issue
 * label, in ONE PUT — same single-request-coupling doctrine (see
 * item-close.cjs's own header for the full rationale, not repeated here).
 *
 * TASK AND ISSUE, TWO DELIBERATELY DISTINCT ARMS — mirroring
 * item-close.cjs's own split (#270 rework r1, the same Architect scope
 * extension), NOT the same operation wearing two names:
 *
 *   - Task: "to" IS VALIDATED AS AN ENTRY STATE via policy.cjs's OWN
 *     validateStatusTransition('task', {from: null, to}), the exact same
 *     check a freshly-created Task's first status label is validated
 *     against (policy.cjs's own file header: "<from> is a status:: or
 *     issue:: label currently on the item, or the literal 'none' for
 *     'freshly created, nothing carried yet'"). Passing `from: null` here
 *     is a LITERAL fit: a Task closed by item_close's own removal-based
 *     terminal step carries NO status:: label at all — genuinely "nothing
 *     carried yet", the same shape of fact a freshly-created Task starts
 *     from. If a status label somehow still lingers on a closed Task (state
 *     changed outside this tool family, e.g. by hand in the GitLab UI), the
 *     general transition-table edge applies instead — the SAME
 *     validateStatusTransition call already handles that case.
 *
 *   - Issue: a closed Issue does NOT carry "nothing yet" — item_close's own
 *     Issue arm ADDS issue::resolved and KEEPS it (ISSUE_GRAPH's
 *     `removalTerminal: false`), so the closed Issue's current label is
 *     still issue::resolved, not absent. Reusing the `from: null` entry
 *     check here would therefore be describing something untrue about the
 *     item's actual state. Instead this arm checks "to" directly against
 *     `policy.ISSUE_GRAPH.entryStates` — the same finite set the entry
 *     check itself consults, just without borrowing its "freshly created"
 *     framing for a state that is not, in fact, freshly created. The
 *     coupled PUT then both re-enters at `to` AND removes the kept
 *     issue::resolved label — the one point in this whole family where an
 *     Issue's issue::* label IS removed, because reopening is exactly the
 *     escape hatch from "reached and kept forever".
 *
 * TASK AND ISSUE BOTH ARCHITECT-ONLY — same reasoning as item-close.cjs.
 * Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in the SAME commit that
 * adds this module.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'item_reopen',
  description:
    'Reopens a closed Task or Issue AND enters it at a status/issue label, in ONE request — the reverse ' +
    "of item_close. Two deliberately distinct arms: a Task's \"to\" is validated as an entry state, the " +
    "same rule a freshly-created Task's first status label is checked against (a closed Task carries no " +
    "status label at all). An Issue's \"to\" is validated the same way against ISSUE_GRAPH's own entry " +
    'states, but the coupled PUT additionally removes the kept issue::resolved label — the one place in ' +
    'this tool family an Issue label is ever removed. Refuses if the item is not currently closed, or if ' +
    'the requested "to" is not a legal re-entry point.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to reopen.' },
      to: { type: 'string', description: 'The status::/issue:: label to enter at — normally one of the item type\'s own entry states.' },
    },
    required: ['iid', 'to'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('item_reopen requires a positive integer "iid"');
    }
    if (typeof a.to !== 'string' || a.to.trim() === '') {
      return ctxLib.refusedResult('item_reopen requires a non-empty "to" status/issue label');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task' && typeName !== 'Issue') {
        return ctxLib.refusedResult(`#${a.iid} is a "${typeName}", not a Task or an Issue — item_reopen does not handle this item type`);
      }

      if (node.state !== wi.GRAPHQL_STATE_CLOSED) {
        // node.state is GraphQL's own WorkItemState enum ("OPEN"/"CLOSED"),
        // never REST's "opened"/"closed" (#286) — compare against the
        // GraphQL constant, not a REST-shaped literal.
        return ctxLib.refusedResult(`#${a.iid} is "${node.state}", not closed — nothing to reopen`);
      }

      const { labelTitles } = wi.parseWidgets(node);

      if (typeName === 'Task') {
        // ---- Task arm: a closed Task carries no status:: label at all —
        // literally "nothing carried yet", so this reuses the graph's own
        // entry check UNCHANGED (see this file's own header).
        const currentStatus = labelTitles.find((l) => wi.STATUS_LABEL_RE.test(l)) || null;

        const check = policy.validateStatusTransition('task', { from: currentStatus, to: a.to });
        if (!check.ok) return ctxLib.refusedResult(check.reason, check);

        // ---- the coupled action: ONE PUT, reopen AND add the entry label
        // (removing any leftover status label too, defensively — a Task
        // closed by item_close's own terminal step carries none).
        await wi.patchIssue(client, projectId, a.iid, {
          addLabels: [a.to],
          removeLabels: currentStatus ? [currentStatus] : [],
          stateEvent: 'reopen',
        });

        return ctxLib.textResult({ iid: a.iid, itemType: 'Task', from: currentStatus, to: a.to, reopened: true });
      }

      // ---- Issue arm: a closed Issue DOES still carry issue::resolved
      // (kept, not removed, by item_close's own Issue arm) — so "to" is
      // checked directly against ISSUE_GRAPH's own entry states, without
      // borrowing the Task arm's "nothing carried yet" framing (see this
      // file's own header for why that framing would misdescribe an
      // Issue's actual closed state).
      const currentStatus = labelTitles.find((l) => wi.ISSUE_STATUS_LABEL_RE.test(l)) || null;

      if (!policy.ISSUE_GRAPH.entryStates.includes(a.to)) {
        return ctxLib.refusedResult(`"${a.to}" is not an entry state for issue`, {
          itemType: 'issue',
          to: a.to,
          allowed: policy.ISSUE_GRAPH.entryStates,
        });
      }

      // ---- the coupled action: ONE PUT, reopen, add the entry label AND
      // remove the kept issue::resolved label — the one place in this tool
      // family an Issue label is ever removed (reopening is the escape
      // hatch from "reached and kept forever").
      await wi.patchIssue(client, projectId, a.iid, {
        addLabels: [a.to],
        removeLabels: currentStatus && currentStatus !== a.to ? [currentStatus] : [],
        stateEvent: 'reopen',
      });

      return ctxLib.textResult({ iid: a.iid, itemType: 'Issue', from: currentStatus, to: a.to, reopened: true });
    });
  },
};
