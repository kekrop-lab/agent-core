// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
/*
 * tools/handoff-accept.cjs — `handoff_accept` (#253). The Architect's
 * coupled handoff-acceptance act (workflow.md §3): "Acting on a handoff is
 * a single coupled action: verify the work, then remove handoff::done AND
 * advance status::* together — never one without the other, or the Task is
 * left inconsistent." This is that coupling as one refusable call, never
 * two sequential mutations a network blip or an ambiguity could split.
 *
 * SINGLE-REQUEST COUPLING IS THE WHOLE POINT (same doctrine as
 * status-transition.cjs, applied to the two-label case workflow.md §3's own
 * worked example shows: `remove_labels=handoff::done,status::<from>` +
 * `add_labels=status::<to>` in ONE PUT). Everything is validated BEFORE any
 * GitLab call: the Task must actually carry `handoff::done` (nothing to
 * accept otherwise — refusing here leaves the label untouched, never a
 * partial "well I advanced the status anyway"), and the requested status
 * move must be legal from the Task's own current status:: label (the SAME
 * `policy.cjs`'s TASK_GRAPH used everywhere else in this family). Only once
 * BOTH checks pass does this handler issue the one PUT that removes
 * `handoff::done` + the old status:: label and adds the new one, via
 * `work-items.cjs`'s own `patchIssue` (one request body, add_labels and
 * remove_labels together).
 *
 * TASK ONLY — an Issue carries no `handoff::done` (workflow.md §3: the
 * signal is an execution role's Task-only act).
 *
 * ARCHITECT-ONLY (workflow.md §3: "changes any status::*" AND accepting a
 * handoff are both the Architect's exclusive authority). Routed into
 * policy.cjs's ARCHITECT_ONLY_TOOLS in the SAME commit that adds this
 * module.
 *
 * ROUND-DECLARATION GATE INTO A DISPATCHABLE STAGE (agent-core Task #558) —
 * IDENTICAL mechanic to status-transition.cjs's own (see that file's header
 * for the full account, not repeated here): once the two checks above
 * already pass, advancing INTO one of `policy.cjs`'s
 * `DISPATCHABLE_TASK_STATUSES` additionally requires exactly one of
 * "dispatch"/"notDispatching", and requires the Task to already carry an
 * OPEN report — both enforced by the SAME `tools/lib/round-boundary.cjs`
 * this file and status-transition.cjs share, never duplicated. The report
 * write happens BEFORE the coupled label PUT below — round-boundary.cjs's
 * own header states why. This is the common case in practice: accepting a
 * handoff usually advances straight from one dispatchable stage into the
 * next (e.g. status::impl -> status::review).
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const roundBoundary = require('./lib/round-boundary.cjs');

const HANDOFF_LABEL = 'handoff::done';

module.exports = {
  name: 'handoff_accept',
  description:
    "The Architect's coupled handoff-acceptance act (workflow.md §3): removes handoff::done AND advances " +
    'status::* in ONE request — refuses to do either half alone, so no window exists where the Task carries ' +
    'both labels or neither. Refuses when the Task does not carry handoff::done at all (nothing to accept), or ' +
    "when the requested transition is not legal from its current status (policy.cjs's TASK_GRAPH). Task only — " +
    'an Issue carries no handoff::done. Advancing INTO a dispatchable status:: (agent-core Task #558) requires ' +
    'exactly one of "dispatch"/"notDispatching", and requires the Task to already carry an open report ' +
    '(refuses naming report_open otherwise) — see this module\'s own header.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task whose handoff is being accepted.' },
      to: { type: 'string', description: 'The status:: label to advance to. Never empty.' },
      parkedFrom: {
        type: 'string',
        description:
          'Required only when resuming FROM the park state (status::awaiting-answer): the exact status:: label ' +
          'it was parked from.',
      },
      dispatch: roundBoundary.DISPATCH_DECLARATION_SCHEMA,
      notDispatching: roundBoundary.NOT_DISPATCHING_SCHEMA,
    },
    required: ['iid', 'to'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('handoff_accept requires a positive integer "iid"');
    }
    if (typeof a.to !== 'string' || a.to.trim() === '') {
      return ctxLib.refusedResult('handoff_accept requires a non-empty "to" status label');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task') {
        return ctxLib.refusedResult(`#${a.iid} is a "${typeName}", not a Task — handoff::done is a Task-only signal`);
      }

      const { labelTitles } = wi.parseWidgets(node);
      if (!labelTitles.includes(HANDOFF_LABEL)) {
        return ctxLib.refusedResult(
          `Task #${a.iid} does not carry handoff::done — nothing to accept; this coupled action never happens ` +
            'half-way, so status stays untouched too',
        );
      }

      const currentStatus = labelTitles.find((l) => wi.STATUS_LABEL_RE.test(l)) || null;
      const check = policy.validateStatusTransition('task', { from: currentStatus, to: a.to, parkedFrom: a.parkedFrom });
      if (!check.ok) {
        return ctxLib.refusedResult(
          `${check.reason} — refusing the whole coupled action: handoff::done stays untouched too`,
          check,
        );
      }

      // ---- Round-declaration gate into a dispatchable stage (#558 — see
      // file header, and status-transition.cjs's own for the full
      // reasoning). Runs AFTER both checks above already passed, BEFORE
      // the coupled label PUT below.
      if (policy.isDispatchableTaskStatus('task', a.to)) {
        const declCheck = roundBoundary.validateRoundDeclaration({ dispatch: a.dispatch, notDispatching: a.notDispatching });
        if (!declCheck.ok) {
          return ctxLib.refusedResult(
            `${declCheck.reason} — refusing the whole coupled action: handoff::done stays untouched too`,
            declCheck,
          );
        }
        const openResult = await roundBoundary.openRound(client, projectId, a.iid, a.to, declCheck);
        if (!openResult.ok) {
          return ctxLib.refusedResult(
            `${openResult.reason} — refusing the whole coupled action: handoff::done stays untouched too`,
            openResult,
          );
        }
      }

      // ---- the coupled action: ONE PUT, remove handoff::done + old status,
      // add the new one, all together (workflow.md §3's own worked example).
      const removeLabels = currentStatus ? [HANDOFF_LABEL, currentStatus] : [HANDOFF_LABEL];
      await wi.patchIssue(client, projectId, a.iid, {
        addLabels: [a.to],
        removeLabels,
      });

      return ctxLib.textResult({ iid: a.iid, from: currentStatus, to: a.to, handoffAccepted: true });
    });
  },
};
