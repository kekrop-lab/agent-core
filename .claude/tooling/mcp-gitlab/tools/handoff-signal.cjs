// VENDORED from agent-core@v2.0.10 — do not edit here; open a task in agent-core
/*
 * tools/handoff-signal.cjs — `handoff_signal` (#253). An execution role's
 * SINGLE tracker act (workflow.md §3): ADDS `handoff::done` to its own
 * Task — never removes it, never touches any other label. This is the tool
 * `policy.cjs`'s `ROLE_TOOL_MATRIX` already names, on every execution/
 * review/QA role's own entry — this module implements exactly that tool and
 * touches no routing: the name below ("handoff_signal") matches what those
 * entries already point at verbatim, and NOTHING is added to
 * ARCHITECT_ONLY_TOOLS for it (every execution role already reaches it
 * through its own matrix entry; the Architect reaches it too, through
 * FULL_ACCESS_ROLES' blanket access, same as every other tool).
 *
 * FINAL STATE, #335 (this paragraph used to claim, then correct itself
 * twice — first at #334 rework r1, now here — a claim about
 * `narrowHandoffOwnTaskOnly`; that function no longer exists at all, deleted
 * outright by #335 rather than left defined-but-unwired): "own Task only"
 * has no live GitLab-side fact this server could ever verify a call
 * against — unlike `mr_thread_resolve`'s own-thread-only rule (#335 wired
 * THAT one in for real, see `policy.cjs`'s comment where
 * `narrowHandoffOwnTaskOnly` used to live for the full reasoning) — so this
 * permission layer enforces only that the CALLING ROLE may invoke
 * `handoff_signal` at all, never that the named `taskIid` is the caller's
 * own — this handler is called with WHATEVER `taskIid` the caller supplies,
 * targeting ANY Task. "Own Task only" is enforced solely by the acting
 * role's own discipline (SKILL.md §7: "add ... to your OWN Task"), backed by
 * the Architect's own `handoff_accept` review before ever advancing status —
 * not by this tool or the layer in front of it, and not because nobody
 * built that yet: there is nothing here for the server to check the claim
 * against. This handler still adds exactly one business check no permission
 * layer (present or future) makes for it: the named iid must actually BE a
 * Task (an Issue carries no `handoff::done` — the label is a Task-only
 * signal, workflow.md §3).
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
    'succeeds and sends no redundant write. (The "own Task only" rule is NOT enforced by this server — neither ' +
    'this handler nor the permission layer in front of it — because the required session-Task-identity fact ' +
    "cannot be supplied in a single shared MCP process; it is the caller's own discipline to target only its " +
    'own Task.)',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: {
        type: 'integer',
        description:
          "The session's own Task — the only legal target, but NOT enforced by this server: target any " +
          'other Task and the call still succeeds. Never call this with any taskIid other than your own.',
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
