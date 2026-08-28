// VENDORED from agent-core@v2.0.3 — do not edit here; open a task in agent-core
/*
 * tools/handoff-signal.cjs — `handoff_signal` (#253). An execution role's
 * SINGLE tracker act (workflow.md §3): ADDS `handoff::done` to its own
 * Task — never removes it, never touches any other label. This is the tool
 * `policy.cjs`'s `ROLE_TOOL_MATRIX` already names, on every execution/
 * review/QA role's own entry, gated by `narrowHandoffOwnTaskOnly` (added
 * ahead of this Task, as `handoff_accept`'s sibling narrowing rule) — this
 * module implements exactly that tool and touches no routing: the name
 * below ("handoff_signal") matches what those entries already point at
 * verbatim, and NOTHING is added to ARCHITECT_ONLY_TOOLS for it (every
 * execution role already reaches it through its own matrix entry; the
 * Architect reaches it too, through FULL_ACCESS_ROLES' blanket access,
 * same as every other tool).
 *
 * `narrowHandoffOwnTaskOnly` already refuses a call naming any Task other
 * than the session's own (`context.ownTaskIid`) BEFORE this handler ever
 * runs — that check lives entirely in the permission layer, out of this
 * file's own reach or concern. This handler adds exactly one further
 * business check the permission layer cannot make: the named iid must
 * actually BE a Task (an Issue carries no `handoff::done` — the label is a
 * Task-only signal, workflow.md §3).
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

const HANDOFF_LABEL = 'handoff::done';

module.exports = {
  name: 'handoff_signal',
  description:
    "An execution role's single tracker act (workflow.md §3): ADDS handoff::done to its own Task — never " +
    'removes it, never touches any other label. Idempotent: a call against a Task that already carries it ' +
    'succeeds and sends no redundant write. (The "own Task only" narrowing is enforced by the permission layer, ' +
    'not by this handler.)',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: {
        type: 'integer',
        description: "The session's own Task — the only legal target (enforced by the permission layer).",
      },
    },
    required: ['taskIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.taskIid) || a.taskIid <= 0) {
      return ctxLib.refusedResult('handoff_signal requires a positive integer "taskIid"');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.taskIid);
      if (!node) return ctxLib.refusedResult(`work item #${a.taskIid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task') {
        return ctxLib.refusedResult(`#${a.taskIid} is a "${typeName}", not a Task — handoff::done is a Task-only signal`);
      }

      const { labelTitles } = wi.parseWidgets(node);
      if (labelTitles.includes(HANDOFF_LABEL)) {
        return ctxLib.textResult({ iid: a.taskIid, handoffDone: true, alreadySignalled: true });
      }

      await wi.patchIssue(client, projectId, a.taskIid, { addLabels: [HANDOFF_LABEL] });
      return ctxLib.textResult({ iid: a.taskIid, handoffDone: true, alreadySignalled: false });
    });
  },
};
