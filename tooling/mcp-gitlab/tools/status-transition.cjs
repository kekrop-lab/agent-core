/*
 * tools/status-transition.cjs — `status_transition` (#253, one of the
 * "three owned operations" alongside item_block/item_unblock and
 * handoff_accept). Advances a Task's status:: label or an Issue's issue::
 * label along the graph of its OWN type (`policy.cjs`'s TASK_GRAPH /
 * ISSUE_GRAPH — the status tables live there, never redefined here).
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
 * EVERY TASK TRANSITION ALSO CLEARS `handoff::question`, COUPLED (#567,
 * core/workflow.md §3/§11): a sub-session escalating an ambiguity signals it
 * with `handoff_signal({kind: "question"})` on its own Task, without
 * advancing status — the SAME shape `handoff::done` already has before
 * `handoff_accept` clears it. This tool is the coupled-removal half for
 * BOTH of that label's two legitimate next moves — into the park
 * (`to: status::awaiting-answer`, the Architect agreeing the ambiguity is
 * real) or into the next dispatch (any other legal `to`, the Architect
 * deciding it is not one) — so the clear is UNCONDITIONAL on every Task
 * move this handler performs, not conditioned on `to` the way the park-only
 * `handoff::answered` clear above is: `handoff::question` is never tied to
 * one particular "from" or "to" status the way the park label is, so there
 * is no narrower condition to key it on. Same no-op-on-absence discipline as
 * `handoff::answered`: removing a label the Task never carried is silently
 * harmless, never a refusal. `handoff_accept.cjs` carries the identical
 * unconditional clear on its own coupled PUT, for the composed case where a
 * question is still standing when the SAME round later signals
 * `handoff::done` instead (see that file's own header) — this tool and that
 * one are the only two places `handoff::question` is ever removed; there is
 * no dedicated third "accept the question" tool (#567's own decision: reuse
 * this coupling rather than write a second one).
 *
 * ASSIGNEE DERIVED AUTOMATICALLY, ON THE SAME COUPLED PUT (agent-core Task
 * #566): no new argument — `tools/lib/assignee.cjs` derives WHO should be
 * assigned from the round-declaration gate's own result below (or from
 * `to === STATUS_PARK_LABEL` for the park case, which needs no declaration
 * at all) and resolves that role's configured username to a numeric user
 * id, and `assigneeIds` rides the SAME `patchIssue` PUT that already
 * carries `add_labels`/`remove_labels` — never a second request. See that
 * module's own header for the full "who holds the ball" table, the absent-
 * config degrade, and why an unresolvable configured username refuses the
 * whole call instead of silently proceeding with the label change alone.
 * MADE OBSERVABLE (agent-core Task #582): the result this handler returns
 * now names the assignee outcome this same derivation just computed
 * (`assigneeLib.assigneeEcho`) — never a second call, never a changed
 * derivation, purely a read of the `resolveAssigneeIds` result already in
 * hand before the PUT below.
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
 * model/agent_id, `report_append_dispatch`'s own required entry shape —
 * "session_id" is server-derived, agent-core Task #613, never required
 * here) or "notDispatching" (an explicit non-empty reason nobody is) —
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
 * ADMISSIBILITY GATE ON A TASK'S FIRST START (#704): a Task leaving
 * `status::planning`/`status::ready` into a dispatchable stage is refused
 * when it carries `blocked`, has a bare-iid dependency still open, or its
 * depends-on is unreadable/absent — the rule workflow.md §11 used to state
 * as prose. Opaque references are judged by the label alone, no cross-
 * project call. Later stage moves of an already-started Task are not
 * gated. The decision lives in `tools/lib/admissibility.cjs` (its header
 * says why), runs before the round-declaration gate, and is its own step.
 *
 * FACTS-FIELD ADMISSION INTO status::ready (#817): with the docs layer active at the default branch, a kind::bug or
 * kind::change Task is refused its move into `status::ready` while its Facts field is absent, explicitly empty, or
 * names an ID missing from the fact corpus there; the refusal names the rule `facts-field` and which case applies.
 * kind::feature / kind::chore are not required to carry the field, and only this one entry is gated (later edits of
 * the field are validated by work_item_update). The decision and the layer reads live in `tools/lib/facts-layer.cjs`
 * (a read that fails other than with a 404 fails closed); it runs before the round-declaration gate so a refusal
 * writes nothing.
 *
 * REWORK CAP (#703): a declared `dispatch` that is a counted rework round is refused once the loop holds the
 * project's cap of rounds, naming the count, the cap and the park step; `overrideCap` is the explicit, recorded
 * way past it after the user answered. The step lives in `tools/lib/rework-cap.cjs` (its header owns the loop
 * key and the `mergeOnly` flag for pure master-merge rounds) and runs inside `round-boundary.cjs`'s `openRound`,
 * after the open-report check and before any write, so a refused round leaves report and label alone.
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
const assigneeLib = require('./lib/assignee.cjs');
const admissibility = require('./lib/admissibility.cjs');
const reworkCap = require('./lib/rework-cap.cjs');
const modelPin = require('./lib/model-pin.cjs');
const { historiesFor } = require('./lib/agent-history.cjs');
const factsLayer = require('./lib/facts-layer.cjs');
const continuity = require('./lib/work-continuity.cjs');

const HANDOFF_ANSWERED = 'handoff::answered';
const HANDOFF_QUESTION = 'handoff::question';

module.exports = {
  name: 'status_transition',
  description:
    "Advances a Task's status:: or an Issue's issue:: label along that type's graph, validated against the " +
    'item\'s ACTUAL current label (there is no "from" argument), as ONE request that adds the new label and ' +
    'removes the old one. A refusal names the current and requested state and what is reachable. Call with ' +
    'iid and "to"; it never closes an item (closing is item_close). Resuming a Task out of ' +
    'status::awaiting-answer needs "parkedFrom" (the status parked from). Every Task move also removes ' +
    'handoff::question (handoff::answered too when resuming from the park) in the same request. An Issue leaving its entry state is refused while the project communication_language is ' +
    'non-English and its description has no language summary block: add one with work_item_update first. ' +
    'Entering a dispatchable status:: requires exactly one of "dispatch" or "notDispatching" (why nobody is), and the Task must already carry an ' +
    'open report (the refusal names report_open). The assignee is derived from that declaration; there is no assignee argument, and the result names it as ' +
    '{outcome, role, username, id} with outcome "set", "untouched" or "role-not-configured". Opening a round ' +
    'also resolves entries that have since become measurable ("tokenSplitResolvedSeqs"). ' +
    'A Task\'s FIRST start (leaving status::planning or status::ready into a dispatchable status::) is refused ' +
    'while the Task carries "blocked", while a bare-iid dependency in its depends-on is still open, or when ' +
    'its depends-on is unreadable or absent; an opaque reference is judged by the label alone. ' +
    'Into status::ready a kind::bug or kind::change Task needs a valid Facts field where the docs layer is on ' +
    '(rule facts-field). ' +
    'A rework "dispatch" beyond the project\'s rework cap (config key reworkCap, default 3, counted per loop ' +
    'and implementer role) is refused naming loop, role, count, cap and park step; "overrideCap" names the ' +
    'user\'s park answer comment and is the recorded way past it; "dispatch.mergeOnly" marks a round that only ' +
    'merges the default branch and is never counted.',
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
      overrideCap: reworkCap.OVERRIDE_CAP_SCHEMA,
      overrideModel: modelPin.OVERRIDE_MODEL_SCHEMA,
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

      // MCP-STAT-17: issue::resolved on an open Issue is a state only item_close produces (together with
      // the close). The graph keeps the edges into it because item_close validates its own close against
      // them, so the refusal lives here, before any graph check, whatever the current state.
      if (itemType === 'issue' && a.to === 'issue::resolved') {
        return ctxLib.refusedResult(
          'status_transition does not move an Issue to issue::resolved — closing an Issue (which adds ' +
            'issue::resolved) is item_close, a separate operation of the work-item family',
        );
      }

      const { labelTitles, description } = wi.parseWidgets(node);
      const statusRe = itemType === 'task' ? wi.STATUS_LABEL_RE : wi.ISSUE_STATUS_LABEL_RE;
      const currentStatus = labelTitles.find((l) => statusRe.test(l)) || null;

      const check = policy.validateStatusTransition(itemType, { from: currentStatus, to: a.to, parkedFrom: a.parkedFrom });
      if (!check.ok) return ctxLib.refusedResult(check.reason, check);

      // MCP-STAT-19: an Issue planned with no open Task hangs with nothing to work on, so the edge into
      // issue::planned needs an open child Task. Read from the hierarchy widget, refused before any write.
      if (itemType === 'issue' && a.to === 'issue::planned' && continuity.openChildrenOf(node).length === 0) {
        const planRefusal = {
          ok: false,
          rule: 'planned-needs-open-task',
          reason:
            `Issue #${a.iid} cannot move to issue::planned: it has no open child Task — file one first with ` +
            `work_item_create ("type": "Task", "parent": ${a.iid}), then retry`,
          itemType,
          from: currentStatus,
          to: a.to,
        };
        return ctxLib.refusedResult(planRefusal.reason, planRefusal);
      }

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

      // ---- Admissibility gate (#704 — see file header). A separately named
      // step, run BEFORE the round-declaration gate below so a refused start
      // never reaches that gate's report write. A sibling pre-dispatch check
      // composes as another step next to this one.
      if (admissibility.appliesTo({ itemType, from: currentStatus, to: a.to })) {
        const admissible = await admissibility.check(client, projectId, a.iid, node);
        if (!admissible.ok) return ctxLib.refusedResult(admissible.reason, admissible);
      }

      // ---- Facts-field admission into status::ready (#817 — see file header). Before the round gate, like the
      // admissibility step above, so a refused move never reaches a report write.
      if (itemType === 'task' && a.to === 'status::ready') {
        const shaped = wi.shapeWorkItem(node);
        const admission = await factsLayer.checkAdmission(client, projectId, ctxLib.getProjectConfig().defaultBranch, {
          iid: a.iid,
          to: a.to,
          kindLabel: shaped.labels.kind,
          facts: shaped.facts,
          factsError: shaped.factsError,
        });
        if (!admission.ok) return ctxLib.refusedResult(admission.reason, admission);
      }

      // ---- Round-declaration gate into a dispatchable stage (#558 — see
      // file header). Runs AFTER graph legality (and the language gate)
      // have already passed, BEFORE the coupled label PUT below — so a
      // refusal here leaves the label untouched, exactly like every other
      // refusal in this handler. `declCheck` is hoisted (rather than scoped
      // to this `if`) so the assignee derivation below — which needs the
      // SAME declaration, whether it fired or not — never recomputes it.
      let declCheck = null;
      // agent-core Task #602: hoisted alongside declCheck so the final
      // result below can echo back what the round-open's own sweep
      // resolved, whether or not this move actually opened a round.
      let tokenSplitResolvedSeqs = [];
      // agent-core Task #613: null unless this move actually opens a real
      // dispatch AND this server's own CLAUDE_CODE_SESSION_ID was
      // unavailable — echoed back the same "automatic but never silent"
      // way as tokenSplitResolvedSeqs.
      let sessionIdWarning = null;
      let reworkCapEcho = null;
      // MCP-STAT-21: the entries the round open below closed.
      let closed = { dispatches: [], seqs: [] };
      // #811: the declared-model check's verdict and the transcript-model sweep, echoed like the other sweep results.
      let modelEcho = { modelVerification: null, modelCorrectedSeqs: [], modelUnverifiedSeqs: [] };
      if (itemType === 'task' && policy.isDispatchableTaskStatus(itemType, a.to)) {
        declCheck = roundBoundary.validateRoundDeclaration({ dispatch: a.dispatch, notDispatching: a.notDispatching });
        if (!declCheck.ok) return ctxLib.refusedResult(declCheck.reason, declCheck);
        const openResult = await roundBoundary.openRound(client, projectId, a.iid, a.to, declCheck, undefined, {
          overrideCap: a.overrideCap,
          overrideModel: a.overrideModel,
        });
        if (!openResult.ok) return ctxLib.refusedResult(openResult.reason, openResult);
        reworkCapEcho = openResult.reworkCap || null;
        closed = { dispatches: openResult.report.dispatches, seqs: openResult.closedSeqs };
        modelEcho = {
          modelVerification: openResult.modelVerification || null,
          modelCorrectedSeqs: openResult.modelCorrectedSeqs || [],
          modelUnverifiedSeqs: openResult.modelUnverifiedSeqs || [],
        };
        tokenSplitResolvedSeqs = openResult.tokenSplitResolvedSeqs || [];
        sessionIdWarning = openResult.sessionIdWarning || null;
      }

      // ---- Assignee derivation (#566 — see tools/lib/assignee.cjs's own
      // header for the full "who holds the ball" table). An unresolvable
      // configured username THROWS here, before the coupled PUT below, so
      // the whole call refuses rather than leaving the label changed with
      // no assignee set. `assigneeResult` also carries the `outcome` #582
      // echoes back below — a read layered on the same derivation, never a
      // second one.
      const assigneeRole = assigneeLib.deriveAssigneeRole({ itemType, to: a.to, declCheck });
      const assigneeResult = await assigneeLib.resolveAssigneeIds(client, projectId, assigneeRole);

      // ---- the coupled action: ONE PUT, add_labels + remove_labels together
      const removeLabels = currentStatus ? [currentStatus] : [];
      // Resuming out of the park state clears handoff::answered in the SAME
      // request (see file header) — unconditional, since removing a label
      // the Task never carried is a no-op, not a refusal.
      if (itemType === 'task' && currentStatus === policy.STATUS_PARK_LABEL) {
        removeLabels.push(HANDOFF_ANSWERED);
      }
      // Every Task move clears handoff::question in the SAME request (#567,
      // see file header) — unconditional, exactly like handoff::answered
      // above: removing a label the Task never carried is a no-op, not a
      // refusal. Not conditioned on `to`/`currentStatus` the way the park-only
      // clear above is, because handoff::question is not tied to one
      // particular "from" or "to" status — it must be cleared whether this
      // move is into the park or into the next dispatch (both named as
      // legitimate next moves, #567's own scope).
      if (itemType === 'task') {
        removeLabels.push(HANDOFF_QUESTION);
      }
      await wi.patchIssue(client, projectId, a.iid, {
        addLabels: [a.to],
        removeLabels,
        assigneeIds: assigneeResult.assigneeIds,
      });

      return ctxLib.textResult({
        iid: a.iid,
        itemType,
        from: currentStatus,
        to: a.to,
        assignee: assigneeLib.assigneeEcho(assigneeResult),
        tokenSplitResolvedSeqs,
        sessionIdWarning,
        reworkCap: reworkCapEcho,
        modelVerification: modelEcho.modelVerification,
        modelCorrectedSeqs: modelEcho.modelCorrectedSeqs,
        modelUnverifiedSeqs: modelEcho.modelUnverifiedSeqs,
        closedHistories: historiesFor(closed.dispatches, closed.seqs),
      });
    });
  },
};
