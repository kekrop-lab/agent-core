// VENDORED from agent-core@v2.0.11 — do not edit here; open a task in agent-core
/*
 * tools/item-close.cjs — `item_close` (#270). This exists nowhere until
 * now: #253 explicitly deferred close/reopen out of its own scope, #252
 * never picked it up, and status_transition.cjs's own handler refuses a
 * close attempt by design ("Out of scope, DELIBERATELY" — its own header
 * comment). This module is that deferred operation.
 *
 * SINGLE-REQUEST COUPLING IS THE WHOLE POINT (same doctrine as
 * status-transition.cjs and handoff-accept.cjs, not re-argued here):
 * workflow.md §3's terminal step — "at close, the item's current status::*
 * is removed and no new one is added" — is applied TOGETHER with the
 * GitLab state change (state_event: close) in ONE PUT, via
 * work-items.cjs's own `patchIssue` (which already builds add_labels/
 * remove_labels/state_event into a single request body). Two sequential
 * calls reaching the same end state — one PUT removing the label, a second
 * closing the item — would leave a window where the Task carries a stale
 * status label on an already-closed item, or is closed with the label still
 * on; this tool never does that.
 *
 * TASK AND ISSUE, TWO DELIBERATELY DISTINCT ARMS (#270 rework r1, an
 * Architect scope extension — task-close.md's "Parent-Issue Closure
 * Sweep": "the Architect adds issue::resolved ... closes the parent, and
 * names that closure explicitly"). This tool originally refused an Issue
 * outright; the dispatch that added that refusal explicitly said Task's
 * own terminal step (workflow.md §3) has no procedure written down for
 * Issue — that reasoning was sound at the time, and task-close.md's own
 * closure-sweep text is the procedure this rework implements. The two arms
 * are NOT the same operation wearing two names:
 *   - Task: workflow.md §3's terminal step is REMOVAL-based — the current
 *     status::* label is removed, no new one is added (TASK_GRAPH's
 *     `removalTerminal: true`, `to: null`).
 *   - Issue: task-close.md's own text is ADDITION-based — issue::resolved
 *     is added, and (per policy.cjs's ISSUE_GRAPH `removalTerminal: false`)
 *     it is REACHED and KEPT, not the item's terminal-and-then-empty state
 *     Task ends up in. Any prior issue::* classifier label (backlog/
 *     planned) is removed as part of the SAME coupled PUT — this is a
 *     normal in-graph edge (validated via `validateStatusTransition('issue',
 *     {from, to: 'issue::resolved'})`, never the `to: null` branch, which
 *     ISSUE_GRAPH refuses outright), not Task's removal-only terminal step.
 * Collapsing these into one code path that treats "close" as one shape
 * would silently misrepresent one of the two — kept as two branches below,
 * each with its own patchIssue call, on purpose.
 *
 * Reuses policy.cjs's validateStatusTransition('task', {from, to: null})
 * and validateStatusTransition('issue', {from, to: 'issue::resolved'})
 * UNCHANGED — the exact same graph-driven checks status_transition's own
 * handler already validates every OTHER transition against; this tool only
 * supplies the two specific `to` values (`null` for Task, `'issue::resolved'`
 * for Issue) neither of which that handler itself accepts (it refuses a
 * close attempt by design). No policy.cjs edit to either graph was needed
 * for this reuse — only ARCHITECT_ONLY_TOOLS's own comment, updated in the
 * same commit as this rework, to say the extension out loud.
 *
 * ARCHITECT-ONLY (workflow.md §3: "changes any status::*" — closing a Task
 * or an Issue is this same authority, and closing an item at all is not the
 * single `handoff::done` carve-out every execution role otherwise has).
 * Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in the SAME commit that
 * adds this module.
 *
 * HANDOFF::DONE SWEEP, TASK ARM ONLY (#302 gap 2). Before this fix,
 * item_close removed only `status::*` on the Task arm, leaving `handoff::done`
 * stranded on an already-closed Task with no tool able to remove it
 * afterward: `label_remove` refuses the structural family outright, and
 * `handoff_accept` requires a live `status::*` target to advance TO, which a
 * closed item no longer offers — workflow.md §3's own "never left in an
 * inconsistent state" then has no legal way back. The fix is the SAME
 * single-request coupling this module already applies to status::*: if the
 * Task carries `handoff::done` at all, it is added to the SAME `remove_labels`
 * the terminal step already sends, never a second call.
 *   - Task arm: sweeps `handoff::done` — an execution role's ONLY tracker
 *     mutation is adding this exact label to its own Task (workflow.md §3),
 *     so it is the one item type this label can actually be found on.
 *   - Issue arm: NOT swept, deliberately, not by oversight. `handoff::done`
 *     is structurally Task-only — `handoff-signal.cjs`/`handoff-accept.cjs`
 *     both refuse outright the moment their target is not a Task ("an Issue
 *     carries no handoff::done" — handoff-accept.cjs's own header). There is
 *     no code path by which an Issue could ever legitimately carry this
 *     label, so sweeping it here would be dead code masquerading as
 *     defense-in-depth over a state the rest of this tool family already
 *     makes unreachable — exactly the "do not widen the tool family beyond
 *     these two gaps" instruction #302 gives.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

const HANDOFF_LABEL = 'handoff::done';

module.exports = {
  name: 'item_close',
  description:
    "Closes a Task or an Issue, in ONE request — no window in which the item carries a stale status " +
    'label on an already-closed item, or is closed with the label still on. Two deliberately distinct ' +
    "arms: a Task's current status::* label is removed (together with handoff::done, if present) and " +
    "none is added (workflow.md §3's removal-based terminal step); an Issue's current issue::* classifier " +
    'is removed and issue::resolved is added and kept (task-close.md\'s Parent-Issue Closure Sweep — an ' +
    'addition-based terminal step, never removed again; an Issue never carries handoff::done, so this arm ' +
    'has nothing of that kind to sweep). Refuses if the item is not currently open, or if closing is ' +
    'illegal from its current status (e.g. from the park state, or an Issue with no legal edge to ' +
    'issue::resolved).',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to close.' },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('item_close requires a positive integer "iid"');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task' && typeName !== 'Issue') {
        return ctxLib.refusedResult(`#${a.iid} is a "${typeName}", not a Task or an Issue — item_close does not handle this item type`);
      }

      if (node.state !== wi.GRAPHQL_STATE_OPEN) {
        // node.state is GraphQL's own WorkItemState enum ("OPEN"/"CLOSED"),
        // never REST's "opened"/"closed" (#286) — compare against the
        // GraphQL constant, not a REST-shaped literal.
        return ctxLib.refusedResult(`#${a.iid} is already "${node.state}", not opened — nothing to close`);
      }

      const { labelTitles } = wi.parseWidgets(node);

      if (typeName === 'Task') {
        // ---- Task arm: removal-based terminal step (workflow.md §3).
        const currentStatus = labelTitles.find((l) => wi.STATUS_LABEL_RE.test(l)) || null;

        const check = policy.validateStatusTransition('task', { from: currentStatus, to: null });
        if (!check.ok) return ctxLib.refusedResult(check.reason, check);

        // #302 gap 2: sweep handoff::done in the SAME coupled PUT, if the
        // Task still carries it — see this module's own header for why the
        // Issue arm below never does this.
        const removeLabels = [];
        if (currentStatus) removeLabels.push(currentStatus);
        if (labelTitles.includes(HANDOFF_LABEL)) removeLabels.push(HANDOFF_LABEL);

        // ---- the coupled action: ONE PUT, remove the status label (and
        // handoff::done, if present) AND close.
        await wi.patchIssue(client, projectId, a.iid, {
          removeLabels,
          stateEvent: 'close',
        });

        return ctxLib.textResult({ iid: a.iid, itemType: 'Task', from: currentStatus, closed: true });
      }

      // ---- Issue arm: addition-based terminal step (task-close.md's
      // "Parent-Issue Closure Sweep") — issue::resolved is added and kept,
      // never removed, unlike Task's removal-only close above.
      const currentStatus = labelTitles.find((l) => wi.ISSUE_STATUS_LABEL_RE.test(l)) || null;

      const check = policy.validateStatusTransition('issue', { from: currentStatus, to: 'issue::resolved' });
      if (!check.ok) return ctxLib.refusedResult(check.reason, check);

      // ---- the coupled action: ONE PUT, swap the issue::* classifier for
      // issue::resolved AND close. Additive/subtractive only (workflow.md
      // §3) — never a full-set label replacement.
      await wi.patchIssue(client, projectId, a.iid, {
        addLabels: ['issue::resolved'],
        removeLabels: currentStatus && currentStatus !== 'issue::resolved' ? [currentStatus] : [],
        stateEvent: 'close',
      });

      return ctxLib.textResult({ iid: a.iid, itemType: 'Issue', from: currentStatus, to: 'issue::resolved', closed: true });
    });
  },
};
