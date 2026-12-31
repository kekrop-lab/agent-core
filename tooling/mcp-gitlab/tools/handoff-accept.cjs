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
 *
 * ALSO CLEARS `handoff::question`, UNCONDITIONALLY, ON THE SAME COUPLED PUT
 * (#567): the ordinary path for that label's own coupled removal is
 * `status_transition` (see that file's header) — but a round that escalated
 * a question, was resumed without an intervening status move (the
 * documented residual gap both files' headers name), and then finished
 * normally leaves the Task carrying BOTH `handoff::question` (never cleared,
 * no status_transition call happened in between) and a freshly-added
 * `handoff::done` — this tool is the ONLY coupled action that ever fires
 * for that Task next, so it is the one place left to close that composed
 * case; a bare `label_remove` can never reach `handoff::question` at all
 * (it refuses the whole `handoff::` family, tools/lib/user-label-guard.cjs).
 * Same no-op-on-absence discipline as `handoff::done` itself: removing a
 * label the Task never carried is silently harmless, never a refusal.
 *
 * STAMPS A CLOSED DISPATCH WINDOW'S `ended` FROM THE `handoff::done` LABEL
 * EVENT'S OWN `created_at`, NOT THIS SERVER'S CLOCK (agent-core Task #569).
 * Before Task #569, a window round-boundary auto-closed on round-open was
 * stamped `nowIso()` — the instant the ARCHITECT got around to calling this
 * tool, which can trail the actual signal by however long the Task sat in
 * the Architect's inbox. `resource_label_events` already carries the exact
 * instant `handoff_signal` added the label — GitLab's OWN immutable record
 * of that event, read here (never composed, never caller input) and handed
 * to `roundBoundary.openRound` as an `endedOverride` it trusts without
 * re-validating (`round-boundary.cjs`'s own header). **This does NOT reopen
 * Task #349's guarantee** ("`ended` is never caller input"): #349 was about
 * a VALUE A CALLER TYPES IN, and nothing here accepts one — `fetchHandoff
 * SignalTimestamp` below reads a fact GitLab already recorded on its own,
 * the identical distinction `report-schema.cjs`'s own `autoCloseOpenWindows
 * ForNewRound` header now states explicitly so a later reader does not
 * mistake this for a #349 rollback.
 *
 * WHY THE READ HAPPENS HERE, AND ONLY HERE (Task #569's own "Ordering"
 * constraint: decide once, don't scatter it across call sites). This
 * handler already fetches the Task itself (`fetchWorkItemNodeByIid` above)
 * and already knows the label event can only exist AFTER the role actually
 * called `handoff_signal` — it is the Architect's structurally-guaranteed
 * FIRST act on a Task carrying `handoff::done` (workflow.md §3: "the set of
 * Tasks carrying either label is the Architect's inbox"). Reading the same
 * feed a second time from `report_patch_dispatch.cjs` (a tool that never
 * fetches the Task itself, and whose own `close: true` request carries no
 * `taskIid`-shaped read of `resource_label_events` today) or from `round-
 * boundary.cjs` generically (which also serves `status-transition.cjs`,
 * whose own callers never accept `handoff::done` at all — see that file's
 * own header) would duplicate this same lookup at more than one place for
 * no added accuracy. `handoff::question` is deliberately NOT read the same
 * way here: escalating a question does not end a dispatch window (the round
 * is paused for an answer, not finished — `status_transition`'s own header),
 * so there is nothing for this tool to stamp from it.
 *
 * GRACEFUL ON A MISSING OR UNREADABLE EVENT (the genuinely-missing-signal
 * case, Task #569's own "Done when" bullet): `fetchHandoffSignalTimestamp`
 * below never throws and never blocks the coupled acceptance action — a
 * feed read failure, or a Task whose `handoff::done` was added by some path
 * other than `handoff_signal` (so no matching event exists), falls back to
 * `report-schema.cjs`'s own `nowIso()` inside `autoCloseOpenWindowsForNewRound`,
 * exactly the pre-#569 behaviour. Going forward this makes `autoClosed`
 * (without `finalizeUpperBound`) and `finalizeUpperBound` themselves rare
 * and diagnostic rather than routine, since the ordinary path through this
 * tool now closes with the real signal instant — see
 * `tools/lib/window-usability.cjs`'s own header for the re-derived account
 * of what a mining consumer must still treat as unusable, and why.
 *
 * ASSIGNEE DERIVED AUTOMATICALLY, ON THE SAME COUPLED PUT (agent-core Task
 * #566): IDENTICAL mechanic to status-transition.cjs's own — see
 * tools/lib/assignee.cjs's own header for the full "who holds the ball"
 * table and the absent-config degrade. `validateStatusTransition`'s own
 * park branch is not restricted per-tool, so a "to" naming the park label
 * is handled here too, the same as in status-transition.cjs, even though
 * parking is ordinarily reached the other way. ORDERING WITH #569's OWN
 * `fetchHandoffSignalTimestamp` READ ABOVE: the two are independent and
 * neither may swallow the other. #566's `resolveAssigneeIds` call THROWS,
 * before the coupled PUT, on an unresolvable configured username — that
 * throw is untouched by this merge and still propagates straight through
 * `asToolResult` exactly as #566 wrote it. #569's own read never throws (see
 * its own paragraph above) and so can never be the thing swallowing that
 * throw, or being swallowed by it; the two calls do not share a try/catch
 * and do not depend on each other's success. `fetchHandoffSignalTimestamp`
 * happens strictly BEFORE assignee derivation only because it lives inside
 * the round-declaration gate's own `if` block (entering a dispatchable
 * stage), while assignee derivation runs unconditionally afterward for
 * every `to` — not because either one gates the other.
 *
 * MADE OBSERVABLE (agent-core Task #582): the result this handler returns
 * now names the assignee outcome this same derivation just computed
 * (`assigneeLib.assigneeEcho`), the IDENTICAL shape status-transition.cjs's
 * own result carries — never a second call, never a changed derivation,
 * purely a read of the `resolveAssigneeIds` result already in hand before
 * the coupled PUT below.
 *
 * PLACES THE "ALREADY LOGGED" TIME MARKER (agent-core Task #610). The role
 * being accepted here no longer writes anything to the report note itself
 * (`handoff-signal.cjs`'s own `recordSpentTime` only calls `add_spent_time`
 * now — see that file's own header for why the old lock-by-note-edit design
 * was an unconditional 403 under any execution role's identity) — it
 * reports which `dispatches[]` window(s) it billed, as `{seq, seconds}`
 * pairs, in its OWN tool result. The orchestrating Architect session reads
 * that result directly (it made the call) and passes the SAME pairs here,
 * as the optional `loggedWindows` argument, when it next accepts this
 * Task's handoff — this handler (which DOES own the report note, being
 * Architect-only) writes the `timeLogged` marker for each one via
 * `tools/lib/logged-windows.cjs`'s `markLoggedWindowsAndPersist`, AFTER the
 * coupled label PUT below. Never blocks or rolls back the coupled
 * acceptance itself on a marker-write failure — see that module's own
 * header for the full "never blocks" doctrine already established for
 * every other side-effecting sweep in this tool family. Omit entirely (or
 * pass `[]`) when the role's own result reported logging nothing this
 * round (`spentTime.attempted: false`).
 *
 * THE RESIDUAL GAP THIS DOES NOT CLOSE, ON ITS OWN, IS CLOSED IN
 * `close-time-backfill.cjs` INSTEAD (agent-core Task #610's own "known
 * hole"): if THIS call never happens for a given round at all (the
 * orchestrating session died before ever accepting it, or the Task's own
 * terminal round is accepted by `item_close` rather than this tool — see
 * that tool's own header), the window stays unmarked despite the role
 * having genuinely billed it already. `close-time-backfill.cjs` reconciles
 * against GitLab's own `resource_label_events` feed for exactly this case
 * before ever re-billing an unmarked window — see that module's own header
 * for the measured reasoning.
 *
 * ALSO PLACES THE "ATTEMPT FAILED" MARKER (agent-core Task #610 rework
 * round 3). `handoff-signal.cjs` reverted to adding its label BEFORE
 * attempting to bill (see that file's own header for why) — so a window
 * whose own `add_spent_time` POST fails still carries a genuine label-add
 * event by the time this call runs. Passed the SAME way as `loggedWindows`
 * above, straight off the role's own result ("spentTime.failedWindows"),
 * the optional `failedWindows` argument writes `timeLogAttemptFailed`
 * (`report-schema.cjs`) for each one, in the SAME persist call as
 * `loggedWindows` — so `close-time-backfill.cjs`'s own reconciliation can
 * tell "this label event proves a bill landed" apart from "this label
 * event landed, but its own bill attempt failed", and bills the latter
 * anyway rather than leaving it "unconfirmed" forever. See that marker's
 * own header (`report-schema.cjs`) for the full account of the ambiguity
 * this closes.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const gitlab = require('../gitlab.cjs');
const roundBoundary = require('./lib/round-boundary.cjs');
const reworkCap = require('./lib/rework-cap.cjs');
const modelPin = require('./lib/model-pin.cjs');
const assigneeLib = require('./lib/assignee.cjs');
const { markLoggedWindowsAndPersist } = require('./lib/logged-windows.cjs');
const { lastEntryHistory } = require('./lib/agent-history.cjs');
const { docFirstWarnings } = require('./lib/handoff-doc-first-warnings.cjs');

// agent-core Task #610: the shape `handoff-signal.cjs`'s own result already
// carries as "spentTime.loggedWindows" — reused verbatim as this tool's own
// "loggedWindows" argument shape rather than re-declared, so the two stay
// impossible to drift apart on what a "window" object even means.
const LOGGED_WINDOWS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      seq: { type: 'integer' },
      seconds: { type: 'integer' },
    },
    required: ['seq', 'seconds'],
    additionalProperties: false,
  },
  description:
    'Optional — the dispatches[] seq(s), with the exact seconds billed, that the ' +
    'just-signalling role reported logging ITSELF, in its own handoff_signal result ("spentTime.loggedWindows"). ' +
    'Pass that array straight through, unmodified — never re-derived, never guessed. Marks each named seq\'s ' +
    '"timeLogged" on the report note, which only the Architect can write (it owns that note, unlike the role ' +
    'being accepted); a seq already carrying a marker, or naming no existing dispatches[] entry, is skipped, ' +
    'never overwritten or refused. Omit entirely (or pass []) when the role\'s own result reported logging ' +
    'nothing this round.',
};

// agent-core Task #610 rework round 3: the shape `handoff-signal.cjs`'s own
// result carries as "spentTime.failedWindows" — a window whose label landed
// but whose own add_spent_time POST failed. See report-schema.cjs's own
// "timeLogAttemptFailed" header for the full design record this closes.
const FAILED_WINDOWS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      seq: { type: 'integer' },
      reason: { type: 'string' },
    },
    required: ['seq'],
    additionalProperties: false,
  },
  description:
    'Optional — the dispatches[] seq(s) the just-signalling role reported ' +
    'ATTEMPTING to bill but failing, in its own handoff_signal result ("spentTime.failedWindows"). Pass that ' +
    'array straight through, unmodified. Marks each named seq\'s "timeLogAttemptFailed" on the report note — ' +
    'never "timeLogged", since nothing was actually billed — so close-time-backfill.cjs\'s own ' +
    'resource_label_events reconciliation knows this window\'s own label-add event does NOT prove a bill landed, ' +
    'and bills it as its own marked fallback rather than leaving it unconfirmed forever. A seq already carrying ' +
    'a marker, or naming no existing dispatches[] entry, is skipped, never overwritten or refused. Omit entirely ' +
    '(or pass []) when the role\'s own result reported no failed attempt this round.',
};

const HANDOFF_LABEL = 'handoff::done';
const HANDOFF_QUESTION = 'handoff::question';

/**
 * Reads the Task's `resource_label_events` feed (the identical endpoint
 * `tools/label-events.cjs` exposes and `tools/lib/report-mining.cjs` already
 * mines — #569's own Scope line: "no new endpoint, no new client") and
 * returns the `created_at` of the event that most recently ADDED `labelName`
 * and is still in effect (no LATER `remove` of that same name) — the exact
 * instant the signal actually landed, GitLab's own record, never a value
 * this function computes. Returns `null` on ANY failure to determine one:
 * the feed read itself throwing (network, permission, an environment with no
 * such endpoint), or no matching `add` event found at all — the caller
 * (`autoCloseOpenWindowsForNewRound`, via `roundBoundary.openRound`) falls
 * back to its own clock in either case, exactly as it did before Task #569.
 * This function never throws — a failure to read history that MIGHT exist
 * is never grounds to refuse the coupled handoff-acceptance action itself.
 */
async function fetchHandoffSignalTimestamp(client, projectId, iid, labelName) {
  let events;
  try {
    events = await gitlab.restPaginated(client, ctxLib.projectPath(projectId, `/issues/${iid}/resource_label_events`));
  } catch (_ignored) {
    return null;
  }
  const matches = (Array.isArray(events) ? events : [])
    .filter((e) => e && e.label && e.label.name === labelName)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  if (matches.length === 0) return null;
  // The label is currently present on the Task (checked by this file's own
  // caller before this function ever runs), so the LAST such event,
  // chronologically, can only be an "add" — a "remove" as the last event
  // would mean the label is NOT currently present, contradicting that
  // precondition. Guarded anyway rather than assumed.
  const last = matches[matches.length - 1];
  return last.action === 'add' ? last.created_at : null;
}

module.exports = {
  name: 'handoff_accept',
  description:
    "The Architect's coupled handoff-acceptance act: removes handoff::done AND advances status::* in ONE " +
    'request, so the Task never carries both labels or neither. Call with iid and "to" (the status:: label to ' +
    'advance to; "parkedFrom" too when resuming from status::awaiting-answer). Task only. Refused when the ' +
    'Task does not carry handoff::done (nothing to accept) or the requested transition is not legal from its ' +
    'current status. handoff::question is cleared in the same request, whether or not it was present. ' +
    'Advancing INTO a dispatchable status:: requires exactly one of "dispatch" (who is being dispatched) or ' +
    '"notDispatching" (why nobody is), and the Task must already carry an open report (the refusal names ' +
    'report_open). The assignee is derived from that declaration; there is no assignee argument, and the result ' +
    'names it as {outcome, role, username, id} (outcome "set", "untouched" or "role-not-configured"). ' +
    'A "dispatch.model" family differing from the role\'s pinned "model:" is refused ("overrideModel" is the recorded way past). ' +
    'A declared rework "dispatch" beyond the rework cap (counted per loop and implementer role) is refused as in ' +
    'status_transition, and handoff::done stays untouched; "overrideCap" is the recorded way past it, and ' +
    '"dispatch.mergeOnly" marks a round that only merges the default branch and is never counted. ' +
    'Pass "loggedWindows" and "failedWindows" straight from the signalling role\'s handoff_signal result ' +
    '(spentTime.loggedWindows / spentTime.failedWindows), unmodified, so the billing markers are placed on the ' +
    'report note; the outcome is reported as "timeLogMarking" and a marker failure never blocks or rolls back ' +
    'the acceptance. Opening a round also resolves entries that have since become measurable ' +
    '("tokenSplitResolvedSeqs"). The result may carry "warnings" from a doc-first check; they never block.',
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
      overrideCap: reworkCap.OVERRIDE_CAP_SCHEMA,
      overrideModel: modelPin.OVERRIDE_MODEL_SCHEMA,
      loggedWindows: LOGGED_WINDOWS_SCHEMA,
      failedWindows: FAILED_WINDOWS_SCHEMA,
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

      // MCP-STAT-20: the round being accepted is the report's last entry BEFORE a round is opened below.
      const agentHistory = await lastEntryHistory(client, projectId, a.iid);

      // ---- Round-declaration gate into a dispatchable stage (#558 — see
      // file header, and status-transition.cjs's own for the full
      // reasoning). Runs AFTER both checks above already passed, BEFORE
      // the coupled label PUT below. `declCheck` is hoisted (rather than
      // scoped to this `if`) so the assignee derivation below can reuse it.
      let declCheck = null;
      // agent-core Task #602: hoisted alongside declCheck so the final
      // result below can echo back what the round-open's own sweep
      // resolved, whether or not this acceptance actually opened a round.
      let tokenSplitResolvedSeqs = [];
      let reworkCapEcho = null;
      // #811: the declared-model check's verdict and the transcript-model sweep, echoed like the other sweep results.
      let modelEcho = { modelVerification: null, modelCorrectedSeqs: [], modelUnverifiedSeqs: [] };
      // agent-core Task #613: null unless this acceptance actually opens a
      // real dispatch AND this server's own CLAUDE_CODE_SESSION_ID was
      // unavailable — echoed back the same "automatic but never silent" way.
      let sessionIdWarning = null;
      if (policy.isDispatchableTaskStatus('task', a.to)) {
        declCheck = roundBoundary.validateRoundDeclaration({ dispatch: a.dispatch, notDispatching: a.notDispatching });
        if (!declCheck.ok) {
          return ctxLib.refusedResult(
            `${declCheck.reason} — refusing the whole coupled action: handoff::done stays untouched too`,
            declCheck,
          );
        }
        // #569: the exact instant the handoff::done signal itself landed —
        // GitLab's own resource_label_events record, read once, here, and
        // handed to openRound as an ended-override for whatever window it
        // auto-closes. Never blocks this call on a read failure — see this
        // file's own header and fetchHandoffSignalTimestamp's own comment.
        const endedFromSignal = await fetchHandoffSignalTimestamp(client, projectId, a.iid, HANDOFF_LABEL);
        const openResult = await roundBoundary.openRound(client, projectId, a.iid, a.to, declCheck, endedFromSignal, {
          overrideCap: a.overrideCap,
          overrideModel: a.overrideModel,
        });
        if (!openResult.ok) {
          return ctxLib.refusedResult(
            `${openResult.reason} — refusing the whole coupled action: handoff::done stays untouched too`,
            openResult,
          );
        }
        // agent-core Task #602: round-boundary.cjs's own openRound sweeps
        // dispatches[]'s all-null entries as part of this SAME persist —
        // see tools/lib/token-split-resolve.cjs's own header.
        tokenSplitResolvedSeqs = openResult.tokenSplitResolvedSeqs || [];
        reworkCapEcho = openResult.reworkCap || null;
        modelEcho = {
          modelVerification: openResult.modelVerification || null,
          modelCorrectedSeqs: openResult.modelCorrectedSeqs || [],
          modelUnverifiedSeqs: openResult.modelUnverifiedSeqs || [],
        };
        sessionIdWarning = openResult.sessionIdWarning || null;
      }

      // ---- Assignee derivation (#566 — see tools/lib/assignee.cjs's own
      // header for the full "who holds the ball" table). An unresolvable
      // configured username THROWS here, before the coupled PUT below, so
      // the whole call refuses rather than leaving handoff::done cleared
      // with no assignee set. `assigneeResult` also carries the `outcome`
      // #582 echoes back below — a read layered on the same derivation,
      // never a second one.
      const assigneeRole = assigneeLib.deriveAssigneeRole({ itemType: 'task', to: a.to, declCheck });
      const assigneeResult = await assigneeLib.resolveAssigneeIds(client, projectId, assigneeRole);

      // ---- the coupled action: ONE PUT, remove handoff::done + old status,
      // add the new one, all together (workflow.md §3's own worked example).
      // handoff::question is cleared here too, unconditionally (#567, see
      // file header) — the composed-round case status_transition's own
      // unconditional clear cannot reach on its own.
      const removeLabels = currentStatus ? [HANDOFF_LABEL, currentStatus, HANDOFF_QUESTION] : [HANDOFF_LABEL, HANDOFF_QUESTION];
      await wi.patchIssue(client, projectId, a.iid, {
        addLabels: [a.to],
        removeLabels,
        assigneeIds: assigneeResult.assigneeIds,
      });

      // agent-core Task #610: places the "already logged" marker for every
      // window the role's own handoff_signal result reported billing — see
      // this file's own header. Runs AFTER the coupled PUT above (the
      // acceptance itself never depends on this succeeding) and NEVER
      // blocks or fails this call — logged-windows.cjs's own header states
      // the full "never blocks" doctrine.
      const timeLogMarking = await markLoggedWindowsAndPersist(
        client,
        projectId,
        a.iid,
        a.loggedWindows || [],
        a.failedWindows || [],
      );

      // #852: the early doc-first kind/Facts check, run AFTER the coupled PUT so it cannot refuse or alter the
      // acceptance; it never throws (see handoff-doc-first-warnings.cjs).
      const warnings = await docFirstWarnings({ client, projectId, iid: a.iid, labelTitles });

      return ctxLib.textResult({
        iid: a.iid,
        from: currentStatus,
        to: a.to,
        handoffAccepted: true,
        assignee: assigneeLib.assigneeEcho(assigneeResult),
        tokenSplitResolvedSeqs,
        reworkCap: reworkCapEcho,
        modelVerification: modelEcho.modelVerification,
        modelCorrectedSeqs: modelEcho.modelCorrectedSeqs,
        modelUnverifiedSeqs: modelEcho.modelUnverifiedSeqs,
        sessionIdWarning,
        timeLogMarking,
        warnings,
        agentHistory,
      });
    });
  },
};
