// VENDORED from agent-core@v2.27.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/round-boundary.cjs — the shared "opening a round is a status
 * transition" mechanic (agent-core Task #558), wired into `status-
 * transition.cjs` and `handoff-accept.cjs` alike, never duplicated between
 * them. Under this design, a round's boundaries are its status transitions:
 * entering a dispatchable Task status (`policy.cjs`'s
 * `isDispatchableTaskStatus`, the ONE authoritative list — this module never
 * hand-copies it) now REQUIRES the caller to declare, in the SAME call,
 * either who is being dispatched (role/kind/model/agent_id — `session_id`
 * is server-derived, agent-core Task #613, never caller input any more —
 * `report_append_dispatch`'s own required entry shape, reused verbatim via
 * `validateDispatchEntry`) or an explicit non-empty reason nobody is
 * (`notDispatching`). Forgetting becomes impossible rather than merely
 * discouraged, and the legitimate never-dispatched case stops being silence
 * and becomes a declaration — the shape agent-core Task #544 lacked.
 *
 * OWNS: validating that declaration, requiring an already-OPEN report to
 * exist (naming `report_open` as the missing step otherwise — Task #544's
 * exact shape: a dispatchable stage reached with nothing to declare it on),
 * auto-closing any dispatch window still open on the report (the previous
 * round's own boundary, absorbing #555 — see
 * `tools/lib/report-schema.cjs`'s `autoCloseOpenWindowsForNewRound`) before
 * opening the new one, and persisting all of it in one write.
 *
 * DELIBERATELY DOES NOT OWN: which statuses count as dispatchable
 * (`policy.cjs`'s `isDispatchableTaskStatus` is the single source — this
 * module is just a consumer of it) and the item's own `status::` label
 * mutation (the calling tool's own job, performed AFTER this module's own
 * report-side write has already succeeded — see the WRITE ORDER note
 * below).
 *
 * WRITE ORDER, AND WHY (status-transition.cjs/handoff-accept.cjs's own
 * calling convention, stated once here rather than in both): the report
 * write this module performs happens BEFORE the label PUT that actually
 * advances `status::`. If the label PUT then fails, the round is already
 * recorded — an extra, harmlessly-visible entry on a retry, never a
 * dispatch that happened with nothing declared. The reverse order (label
 * first) would risk the exact defect Task #558 exists to make impossible:
 * a Task visibly at a dispatchable stage with no round declared at all, if
 * the report write failed afterward. Between the two failure directions,
 * only one of them reproduces Task #544's own shape — this module's own
 * callers are required to pick the other one.
 *
 * WHAT THIS DELIBERATELY DOES NOT CLOSE (residual gap, stated plainly per
 * Task #558's own "write it down, don't design it away" instruction): an
 * ADDITIONAL round of the SAME stage — a second Coder rework pass, say,
 * with no status change to hang a declaration on — is NOT forced through
 * this module at all. `report_append_dispatch` (called directly, its own
 * tool surface unchanged in shape) is still the only place that records
 * it, and nothing forces that second call to happen; it now auto-closes the
 * previous round's window when it IS called (the SAME
 * `autoCloseOpenWindowsForNewRound` this module uses), but a round that is
 * simply never appended stays invisible, exactly as before. See
 * `core/workflow.md` §11 and this project's own module headers for the
 * identical statement, repeated rather than left implicit in one place
 * only.
 *
 * A SECOND, UNRELATED KNOWN BLIND SPOT, ALSO NOT CLOSED BY THIS MODULE
 * (agent-core Task #558 rework r1): the `started` this call stamps, via
 * `report-schema.cjs`'s `buildDispatchEntry`, is the instant THIS TOOL CALL
 * is handled — the moment the orchestrator chose to declare the round, not
 * a direct observation of when the dispatched sub-session actually began
 * consuming compute. The same holds, generally, for both `started`
 * and `ended`; not repeated in full
 * here. Capturing the harness's own reported duration instead is a
 * DIFFERENT, larger Task, out of this module's own scope.
 *
 * REWORK CAP (agent-core Task #703): a declared `dispatch` that is a counted rework round is checked against
 * the project's cap (`tools/lib/rework-cap.cjs` — its header owns the loop key, the `mergeOnly` flag and the
 * `overrideCap` way past it) BEFORE anything is written, so a refused round leaves report and label alone. Both
 * callers (`status-transition.cjs`, `handoff-accept.cjs`) get it through this one function.
 *
 * `openRound`'s OPTIONAL FIFTH ARGUMENT, `endedOverride` (agent-core Task
 * #569): threaded straight through to `autoCloseOpenWindowsForNewRound`
 * unexamined — this module never reads `resource_label_events` itself and
 * never will; `handoff-accept.cjs` is the ONE caller that ever resolves a
 * real value here, from GitLab's own record of when the `handoff::done`
 * signal actually landed, precisely so the window this call auto-closes
 * carries that instant rather than whatever moment the Architect happened
 * to call this tool. `status-transition.cjs` never supplies one — see
 * `handoff-accept.cjs`'s own header for why the read lives at exactly one
 * call site rather than being re-derived at every caller of this function.
 */

'use strict';

const { listNotes } = require('./notes.cjs');
const {
  findReportNote,
  validateDispatchEntry,
  validateNonEmptyString,
  buildDispatchEntry,
  autoCloseOpenWindowsForNewRound,
  nowIso,
} = require('./report-schema.cjs');
const { persistReport } = require('./report-persist.cjs');
// agent-core Task #602: every report-touching call also sweeps dispatches[]'s
// own all-null entries — see tools/lib/token-split-resolve.cjs's own header.
// Wiring it HERE (shared by status-transition.cjs AND handoff-accept.cjs,
// both of which open a round only through this function) covers "status_
// transition carrying a dispatch declaration" AND handoff_accept's own
// identical round-open, without a second wiring in either caller.
const { resolveTokenSplit, applySweepToReport } = require('./token-split-resolve.cjs');
// agent-core Task #613: session_id is server-derived, never caller input —
// buildDispatchEntry (report-schema.cjs) already ignores declaration.
// session_id when building the persisted entry; this module surfaces the
// SAME derivation's own warning in openRound's own result, the identical
// "echo the warning, never re-decide it" shape report-append-dispatch.cjs
// uses.
const { deriveSessionId } = require('./session-id.cjs');
// agent-core Task #703: the rework-cap step, run right after the open-report check below and before any write.
const reworkCap = require('./rework-cap.cjs');
// agent-core Task #811: the declared model is checked against the role's pinned model (REP-DISP-19/21).
const modelPin = require('./model-pin.cjs');

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

/**
 * The shared `inputSchema` fragments `status-transition.cjs` and
 * `handoff-accept.cjs` both splice into their own "dispatch"/
 * "notDispatching" properties — defined ONCE here so the two tools can
 * never drift apart on the declaration shape. `DISPATCH_DECLARATION_SCHEMA`
 * is reused verbatim from `report-append-dispatch.cjs`'s own "entry" shape
 * (role/kind/model/agent_id/session_id), deliberately WITHOUT the six
 * token-split fields — unknown and unmeasured at round-open time.
 */
const DISPATCH_DECLARATION_SCHEMA = {
  type: 'object',
  description:
    'Declares WHO is being dispatched as this round opens — required, together with ' +
    'entering a dispatchable status::, unless "notDispatching" is given instead. Exactly the shape ' +
    'report_append_dispatch\'s own "entry" requires at append time; never the six token-split fields, which are ' +
    'unmeasured at this point. Mutually exclusive with "notDispatching". "session_id" is ' +
    'no longer required here either — this SERVER derives the persisted value itself, from its own ' +
    '`CLAUDE_CODE_SESSION_ID`, and IGNORES whatever a caller supplies for this key (never refused, kept as an ' +
    'accepted property purely so an old caller is not refused for an unrecognized key).',
  properties: {
    role: { type: 'string' },
    kind: { type: 'string', enum: ['initial', 'rework'] },
    model: {
      type: 'object',
      properties: { family: { type: 'string' }, id: { type: 'string' } },
      required: ['family', 'id'],
      additionalProperties: false,
    },
    agent_id: { type: 'string' },
    session_id: { type: 'string' },
    // #703: a rework round that only merges the default branch into the Task branch — recorded, never counted
    // against the rework cap (rework-cap.cjs's header).
    mergeOnly: { type: 'boolean', description: 'true ONLY for a "rework" round that merely merges the default branch into the Task branch (a resumed session): recorded like any round, never counted against the rework cap. Omit otherwise.' },
  },
  // #613: "session_id" deliberately NOT in this list — see this schema's
  // own description above.
  required: ['role', 'kind', 'model', 'agent_id'],
  additionalProperties: false,
};

const NOT_DISPATCHING_SCHEMA = {
  type: 'string',
  description:
    'Declares that nobody is being dispatched as this round opens, and why — required, ' +
    'together with entering a dispatchable status::, unless "dispatch" is given instead. Mutually exclusive ' +
    'with "dispatch".',
};

/**
 * Validates a caller's round declaration — `status_transition`'s/
 * `handoff_accept`'s own "dispatch" / "notDispatching" arguments — shape
 * only, no GitLab call, no persistence. Exactly one of the two is required;
 * neither, or both, is refused outright. Returns `{ok:true, dispatch}` or
 * `{ok:true, notDispatching}` (never both keys at once) or a refusal in the
 * same `{ok:false, rule, reason, ...}` shape every other validator in this
 * family already returns.
 */
function validateRoundDeclaration({ dispatch, notDispatching } = {}) {
  const hasDispatch = dispatch !== undefined && dispatch !== null;
  const hasReason = notDispatching !== undefined && notDispatching !== null;

  if (hasDispatch && hasReason) {
    return refuse(
      'round-declaration-ambiguous',
      'a round declaration is either "dispatch" (who is being dispatched) or "notDispatching" (why nobody is) ' +
        '— never both in the same call',
      {},
    );
  }
  if (!hasDispatch && !hasReason) {
    return refuse(
      'round-declaration-required',
      'entering a dispatchable stage requires a round declaration: "dispatch" (role/kind/model/agent_id ' +
        '— report_append_dispatch\'s own required entry shape; "session_id" is server-derived, never required ' +
        'here) or "notDispatching" (a non-empty reason nobody is being dispatched this round)',
      {},
    );
  }

  if (hasDispatch) {
    // Reused verbatim from report-append-dispatch.cjs's own entry shape
    // (report-schema.cjs's validateDispatchEntry): role/kind/model/agent_id
    // required, the six token-split fields optional and simply left absent
    // here (unmeasured — the dispatch has not happened yet), any other key
    // refused as unknown. "session_id" (agent-core Task #613) is neither
    // required nor read here — it stays a merely accepted key, ignored
    // later when this same `dispatch` object reaches buildDispatchEntry.
    const check = validateDispatchEntry(dispatch);
    if (!check.ok) return check;
    return { ok: true, rule: 'round-declaration', dispatch };
  }

  const reasonCheck = validateNonEmptyString('round-declaration-not-dispatching-reason', notDispatching, 'notDispatching');
  if (!reasonCheck.ok) return reasonCheck;
  return { ok: true, rule: 'round-declaration', notDispatching };
}

/**
 * Opens a round on the Task's report — the write-side half of Task #558's
 * design. MUST be called (by `status-transition.cjs`/`handoff-accept.cjs`)
 * only AFTER the caller's own status-graph legality check already passed,
 * and only for a `to` that `policy.isDispatchableTaskStatus` names —
 * neither of those is re-checked here, this function trusts its caller for
 * both, exactly like `report-schema.cjs`'s own validators trust an
 * already-validated `declaration`.
 *
 * Refuses (naming `report_open` as the missing step) when the Task carries
 * no OPEN `kekrop-task-report/1` report at all — Task #544's own shape.
 * Auto-closes every dispatch window still open on the report BEFORE
 * opening the new one, unconditionally — a round's boundary closes the
 * previous one regardless of whether the round now opening turns out to be
 * a real dispatch or a "notDispatching" declaration.
 *
 * `endedOverride` (agent-core Task #569, optional) — passed straight
 * through to `report-schema.cjs`'s `autoCloseOpenWindowsForNewRound`,
 * unexamined: this module trusts its own caller (`handoff-accept.cjs`) to
 * have already resolved it from GitLab's own `resource_label_events` feed,
 * never composes or validates the value itself. `status-transition.cjs`
 * never supplies one — see that omission's own rationale in
 * `handoff-accept.cjs`'s header (the read happens at handoff acceptance,
 * not scattered across every caller of this function).
 */
async function openRound(client, projectId, taskIid, to, declaration, endedOverride, options) {
  const notes = await listNotes(client, projectId, taskIid);
  const found = findReportNote(notes);
  if (!found) {
    return refuse(
      'round-open-report-not-open',
      `Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first, before entering ${to}`,
      {},
    );
  }
  if (found.report.draft !== true) {
    return refuse(
      'round-open-report-already-finalized',
      `Task #${taskIid}'s report is already finalized (draft=false) — a finalized report never opens a new round`,
      {},
    );
  }

  const report = found.report;

  // #703: the rework-cap step — a refusal here happens before any write.
  let capResult = null;
  if (declaration.dispatch) {
    capResult = reworkCap.evaluate({
      taskIid,
      dispatches: report.dispatches,
      entry: declaration.dispatch,
      overrideCap: options && options.overrideCap,
      notes,
    });
    if (!capResult.ok) return capResult;
  }

  // #811: the declared model against the role's pinned model — a refusal here happens before any write too.
  let modelCheck = null;
  if (declaration.dispatch) {
    modelCheck = modelPin.evaluate({
      role: declaration.dispatch.role,
      model: declaration.dispatch.model,
      overrideModel: options && options.overrideModel,
    });
    if (!modelCheck.ok) return modelCheck;
  }

  const { dispatches: closedDispatches, closedSeqs } = autoCloseOpenWindowsForNewRound(report.dispatches, endedOverride);

  const updatedReport = Object.assign({}, report, { dispatches: closedDispatches });

  // agent-core Task #613: null unless this call actually opens a dispatch
  // (a "notDispatching" declaration never produces a dispatches[] entry, so
  // there is no session_id to derive or warn about).
  let sessionIdWarning = null;
  if (declaration.dispatch) {
    const nextSeq = (closedDispatches || []).length + 1;
    const built = buildDispatchEntry(nextSeq, declaration.dispatch);
    if (capResult && capResult.capOverride) built.capOverride = capResult.capOverride;
    if (modelCheck && modelCheck.modelOverride) built.modelOverride = modelCheck.modelOverride;
    updatedReport.dispatches = closedDispatches.concat([built]);
    sessionIdWarning = deriveSessionId().warning;
  } else {
    const notDispatchedEntry = { stage: to, reason: declaration.notDispatching, at: nowIso() };
    updatedReport.notDispatched = (Array.isArray(report.notDispatched) ? report.notDispatched : []).concat([notDispatchedEntry]);
  }

  // agent-core Task #602: sweep every all-null dispatches[] entry that has
  // since become resolvable — most usefully the round(s) `autoCloseOpenWindowsForNewRound`
  // just closed above, whose own window only just became attributable. See
  // tools/lib/token-split-resolve.cjs's own header.
  const tokenSplitSweep = resolveTokenSplit({ dispatches: updatedReport.dispatches, taskIid });
  applySweepToReport(updatedReport, tokenSplitSweep);

  const persisted = await persistReport(client, projectId, taskIid, found.note.id, updatedReport);
  if (!persisted.ok) return persisted;

  return {
    ok: true,
    rule: 'round-open',
    report: updatedReport,
    closedSeqs,
    tokenSplitResolvedSeqs: tokenSplitSweep.resolvedSeqs,
    modelVerification: modelCheck ? modelCheck.verification : null,
    modelCorrectedSeqs: tokenSplitSweep.modelCorrectedSeqs,
    modelUnverifiedSeqs: tokenSplitSweep.modelUnverifiedSeqs,
    sessionIdWarning,
    reworkCap: capResult ? summarizeCap(capResult) : null,
  };
}

/** The compact echo of the cap step a caller's result carries: null for a round the cap does not apply to. */
function summarizeCap(r) {
  if (!r.counted) return null;
  return { loop: r.loop, roundsBefore: r.count, cap: r.cap, overridden: Boolean(r.capOverride) };
}

module.exports = { validateRoundDeclaration, openRound, summarizeCap, DISPATCH_DECLARATION_SCHEMA, NOT_DISPATCHING_SCHEMA };
