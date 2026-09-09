// VENDORED from agent-core@v2.0.17 — do not edit here; open a task in agent-core
/*
 * tools/status-transition.cjs — `status_transition` (#253, one of the
 * "three owned operations" alongside item_block/item_unblock and
 * handoff_accept). Advances a Task's status:: label or an Issue's issue::
 * label along the graph of its OWN type (`policy.cjs`'s TASK_GRAPH /
 * ISSUE_GRAPH — workflow.md §3's "Allowed transitions" and §2's "Issue
 * status lifecycle", never redefined here).
 *
 * SINGLE-REQUEST COUPLING IS THE WHOLE POINT (workflow.md §3: "these are
 * applied as one request ... so no window exists in which the item carries
 * two statuses or none"). This handler reads the item's CURRENT status
 * label itself (never trusts a caller-supplied "from" — the same
 * "verified state, not a caller claim" doctrine `narrowResolveOwnThreadOnly`
 * already established for `threadAuthorRole` in policy.cjs), validates the
 * proposed move, and — only once validated — issues exactly ONE REST PUT
 * carrying `add_labels` (the new label) and `remove_labels` (the old one)
 * together, via `work-items.cjs`'s own `patchIssue`, which already builds
 * both fields into a single request body (workflow.md §3: additive-only,
 * always, never a full-set `labels=` replacement).
 *
 * ARCHITECT-ONLY (workflow.md §3: "the Architect is the ONLY role that ...
 * changes any status::*"). Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in
 * the SAME commit that adds this module, per server.cjs's own tool-registry
 * doc comment.
 *
 * OUT OF SCOPE, DELIBERATELY: closing an item (removing its status label
 * with none added — TASK_GRAPH's own removal-based terminal step) is
 * explicitly this Task's own "Out of scope" line ("Closing an item and its
 * consequences — the close/reopen Task's own operations live with work
 * items"). This tool therefore REQUIRES a non-empty "to" — a close attempt
 * is refused here, before any GitLab call, naming that boundary rather than
 * silently accepting `to: null` and reaching into TASK_GRAPH.removalTerminal
 * itself.
 *
 * RESUME OUT OF THE PARK STATE ALSO CLEARS `handoff::answered`, COUPLED
 * (#341, core/workflow.md §11's scope item 3): the SAME single-request
 * discipline this file's header already states for `to`/the old `status::`
 * label extends to the "answered" signal `park_answer.cjs` sets — a Task
 * leaving `status::awaiting-answer` never keeps it, whether or not it was
 * actually present (the "still waiting on the user" case removes a label
 * that was never there, a harmless no-op on GitLab's own `remove_labels`
 * field, never a refusal). Task-only, mirroring `handoff::answered` itself —
 * an Issue never carries the park label, so `itemType === 'task'` is
 * checked before this ever applies.
 *
 * ISSUE-INTAKE LANGUAGE-BLOCK GATE (#323, workflow.md §2's exception /
 * §7's intake obligation): once the graph check above already allows the
 * move, an ADDITIONAL check applies ONLY to an Issue leaving one of
 * ISSUE_GRAPH's own entry states (today just `issue::backlog`, read from
 * the graph itself rather than hardcoded, so a future entry-state change
 * needs no edit here) — the receiving project's Architect must have added
 * the description's language summary block at intake (§7) before the Issue
 * is allowed to move on, whenever this project's own `communication_language`
 * (tools/lib/language-config.cjs) resolves to something other than English.
 * Checked on the description AS IT STANDS, via `policy.parseDescriptionLegacyTolerant`'s
 * own `noLanguageBlock` — never on the item's provenance: a legacy-format
 * Issue and one freshly filed through `sibling_issue_create` hit the
 * identical refusal, because the tracker carries no "was this filed from
 * outside?" fact for this check to key on, and inventing one would only
 * hand every other path a way around the gate (workflow.md §2's own
 * language). Task's `status::*` is never gated by this — TASK_GRAPH has no
 * counterpart check, and `itemType === 'issue'` is checked explicitly
 * before this block ever runs. A project whose `communication_language`
 * resolves to English never pays for this at all: `isEnglish` short-circuits
 * before the description is even inspected for a block.
 *
 * ROUND-DECLARATION GATE INTO A DISPATCHABLE STAGE (agent-core Task #558):
 * once the graph check above already allows the move, a Task entering one
 * of `policy.cjs`'s `DISPATCHABLE_TASK_STATUSES` (the ONE authoritative
 * list, via `isDispatchableTaskStatus`) additionally REQUIRES exactly one
 * of two new arguments — "dispatch" (who is being dispatched: role/kind/
 * model/agent_id/session_id, `report_append_dispatch`'s own required entry
 * shape) or "notDispatching" (an explicit non-empty reason nobody is) —
 * and requires the Task to already carry an OPEN `kekrop-task-report/1`
 * report (naming `report_open` as the missing step otherwise: Task #544's
 * own shape, 27 Tasks with real commits and an empty `dispatches[]`). The
 * shared mechanic (declaration validation, auto-closing any dispatch window
 * still open, persisting the round) lives in `tools/lib/round-boundary.cjs`
 * — this file and `handoff-accept.cjs` both call it rather than
 * duplicating it. The report write happens BEFORE the label PUT below
 * (round-boundary.cjs's own header states why, once, for both callers) — a
 * failure there refuses the WHOLE call, and the label is never touched.
 * Never gates an Issue (ISSUE_GRAPH has no dispatchable-status counterpart)
 * and never gates a Task move that is not entering a dispatchable stage
 * (e.g. `status::backlog` -> `status::planning`, or any close/park move).
 *
 * THE RESIDUAL GAP THIS GATE DOES NOT CLOSE, STATED PLAINLY: an ADDITIONAL
 * round of the SAME stage (a second Coder rework pass, with no status
 * change to hang a declaration on) is not forced through this gate at all
 * — `report_append_dispatch`, called directly, is still the only place
 * that records it, and nothing forces that second call to happen. See
 * `core/workflow.md` §11 and `tools/lib/round-boundary.cjs`'s own header
 * for the identical statement.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const languageConfig = require('./lib/language-config.cjs');
const roundBoundary = require('./lib/round-boundary.cjs');

const HANDOFF_ANSWERED = 'handoff::answered';

module.exports = {
  name: 'status_transition',
  description:
    "Advances a Task's status:: or an Issue's issue:: label along its own type's graph (policy.cjs's " +
    'TASK_GRAPH/ISSUE_GRAPH), validated against the item\'s ACTUAL current label (never a caller-supplied ' +
    '"from"). Applied as ONE request — add the new label and remove the old one together — so no window exists ' +
    'in which the item carries two statuses or none. A refusal names the current state, the requested one, and ' +
    'what is reachable from here. Never closes an item — "to" is required and non-empty; closing and its ' +
    "consequences are the work-item family's own, separate operation. An Issue leaving its entry state is " +
    "additionally refused when this project's communication_language resolves to non-English and its " +
    'description still carries no language summary block — add one via work_item_update first. Resuming a Task ' +
    'out of status::awaiting-answer also removes handoff::answered in that SAME request, whether or not it was ' +
    'actually present. Entering a dispatchable status:: (agent-core Task #558) requires exactly one of ' +
    '"dispatch"/"notDispatching", and requires the Task to already carry an open report (refuses naming ' +
    'report_open otherwise) — see this module\'s own header.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to transition.' },
      to: { type: 'string', description: 'The status:: or issue:: label to move to. Never empty — closing is out of scope here.' },
      parkedFrom: {
        type: 'string',
        description:
          'Required only when resuming FROM the Task park state (status::awaiting-answer): the exact status:: ' +
          'label it was parked from. Ignored for every other transition, and for Issue (which has no park state).',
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
      return ctxLib.refusedResult('status_transition requires a positive integer "iid"');
    }
    if (typeof a.to !== 'string' || a.to.trim() === '') {
      return ctxLib.refusedResult(
        'status_transition requires a non-empty "to" label — closing an item (removing its status label with ' +
          "none added) is out of this tool's scope, the work-item family's own separate operation",
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      const itemType = typeName === 'Task' ? 'task' : typeName === 'Issue' ? 'issue' : null;
      if (!itemType) {
        return ctxLib.refusedResult(`work item #${a.iid} has an unrecognized type "${typeName}" — expected Task or Issue`);
      }

      const { labelTitles, description } = wi.parseWidgets(node);
      const statusRe = itemType === 'task' ? wi.STATUS_LABEL_RE : wi.ISSUE_STATUS_LABEL_RE;
      const currentStatus = labelTitles.find((l) => statusRe.test(l)) || null;

      const check = policy.validateStatusTransition(itemType, { from: currentStatus, to: a.to, parkedFrom: a.parkedFrom });
      if (!check.ok) return ctxLib.refusedResult(check.reason, check);

      // ---- Issue-intake language-block gate (#323 — see file header) ----
      if (itemType === 'issue' && policy.ISSUE_GRAPH.entryStates.includes(currentStatus)) {
        const noLanguageBlock =
          typeof description === 'string' ? policy.parseDescriptionLegacyTolerant(description).noLanguageBlock : true;
        if (noLanguageBlock) {
          const lang = languageConfig.resolveCommunicationLanguage();
          if (!lang.isEnglish) {
            const langCheck = {
              ok: false,
              rule: 'issue-intake-language-block',
              reason:
                `Issue #${a.iid} cannot leave ${currentStatus}: this project's communication_language resolves to ` +
                `"${lang.normalized}" (not English) and the description carries no language summary block ` +
                '(workflow.md §2/§7) — add one via work_item_update (summary, summaryLanguage, english and ' +
                'dependsOn given together) before advancing status.',
              itemType,
              from: currentStatus,
              to: a.to,
            };
            return ctxLib.refusedResult(langCheck.reason, langCheck);
          }
        }
      }

      // ---- Round-declaration gate into a dispatchable stage (#558 — see
      // file header). Runs AFTER graph legality (and the language gate)
      // have already passed, BEFORE the coupled label PUT below — so a
      // refusal here leaves the label untouched, exactly like every other
      // refusal in this handler.
      if (itemType === 'task' && policy.isDispatchableTaskStatus(itemType, a.to)) {
        const declCheck = roundBoundary.validateRoundDeclaration({ dispatch: a.dispatch, notDispatching: a.notDispatching });
        if (!declCheck.ok) return ctxLib.refusedResult(declCheck.reason, declCheck);
        const openResult = await roundBoundary.openRound(client, projectId, a.iid, a.to, declCheck);
        if (!openResult.ok) return ctxLib.refusedResult(openResult.reason, openResult);
      }

      // ---- the coupled action: ONE PUT, add_labels + remove_labels together
      const removeLabels = currentStatus ? [currentStatus] : [];
      // Resuming out of the park state clears handoff::answered in the SAME
      // request (see file header) — unconditional, since removing a label
      // the Task never carried is a no-op, not a refusal.
      if (itemType === 'task' && currentStatus === policy.STATUS_PARK_LABEL) {
        removeLabels.push(HANDOFF_ANSWERED);
      }
      await wi.patchIssue(client, projectId, a.iid, {
        addLabels: [a.to],
        removeLabels,
      });

      return ctxLib.textResult({ iid: a.iid, itemType, from: currentStatus, to: a.to });
    });
  },
};
