/*
 * tools/report-append-dispatch.cjs — `report_append_dispatch`: appends one
 * entry to a Task's open `kekrop-task-report/1` report (#254). This is the
 * ONLY place the token-split cross-field invariants
 * are enforced, because
 * `dispatches[]` is the only place the split lives. Architect-only — see
 * report-open.cjs's header for the permission-matrix reasoning.
 *
 * `started` is STAMPED BY THIS SERVER, from its own clock, at the moment
 * this call is handled — never a caller input (#349; superseded #337's
 * "accept a caller value, cross-check it against the server clock"
 * compromise, which #349 measured as still letting a wrong-but-plausible
 * value through silently and permanently, since `report_patch_dispatch`
 * never touches `started` once appended). See `report-schema.cjs`'s
 * `nowIso()` for the full decision record. `ended` is always persisted
 * `null` (window open) at append time — `report-patch-dispatch.cjs` is the
 * only place that ever closes it, also from the server's own clock, never
 * from a caller-supplied timestamp. **"At the moment this call is handled"
 * is a CALL-TIME stamp, not a direct observation of the sub-session's own
 * actual start** (agent-core Task #558 rework r1); the same holds
 * generally, not repeated in full
 * here.
 *
 * `report-patch-dispatch.cjs` — a SEPARATE tool, deliberately not folded
 * into this one — is the only place that closes an already-appended
 * entry's `ended` and/or merges its measured token split; this module only
 * ever CREATES a new entry, never edits one already appended (see
 * report-schema.cjs's own header on the validate/apply split for the
 * reasoning) — EXCEPT for the auto-close described next, which edits
 * OTHER, already-open entries, never the one this call is about to create.
 *
 * AUTO-CLOSES ANY DISPATCH WINDOW STILL OPEN, BEFORE APPENDING THE NEW ONE
 * (agent-core Task #558, absorbing #555). Under #558's design, a round's
 * boundary is either a status transition (`tools/lib/round-boundary.cjs`,
 * which performs the identical auto-close for the FIRST round of a new
 * stage) or another `report_append_dispatch` call for the SAME stage —
 * exactly this call, for an ADDITIONAL round nothing else triggers. Before
 * appending the new entry, every OTHER entry whose window is still open is
 * closed automatically, from THIS SERVER's own clock
 * (`tools/lib/report-schema.cjs`'s `autoCloseOpenWindowsForNewRound` —
 * `nowIso()`, never a caller-supplied timestamp, #349's doctrine
 * unchanged). In the ordinary, disciplined case this is a no-op: the
 * PREVIOUS round was already closed by an explicit `report_patch_dispatch
 * close:true` call before this one is appended, so nothing is open to
 * close — this is a safety net for the forgotten-close case #555 named,
 * not a replacement for that explicit close. The closed seq(s), if any,
 * come back in this call's own result (`closedSeqs`) so the auto-close is
 * automatic but never silent, the same "automatic but never silent"
 * transparency `report_finalize`'s own sweep already gives.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateDispatchEntry,
  buildDispatchEntry,
  autoCloseOpenWindowsForNewRound,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');
// agent-core Task #602: every report-touching call also sweeps dispatches[]'s
// own all-null entries — see tools/lib/token-split-resolve.cjs's own header
// for the full design record. NEVER a new dispatches[] entry, never a second
// report comment — resolveTokenSplit only ever fills an already-null entry's
// token fields in place.
const { resolveTokenSplit, applySweepToReport } = require('./lib/token-split-resolve.cjs');
// agent-core Task #613: session_id is server-derived, never caller input —
// see session-id.cjs's own header. The handler still surfaces the derived
// value's own warning (an unavailable CLAUDE_CODE_SESSION_ID) in the result,
// so the gap is visible immediately rather than discovered later while
// debugging why the close-time token-split resolver fell through.
const { deriveSessionId } = require('./lib/session-id.cjs');
// agent-core Task #703: a counted rework round beyond the project's cap is refused here too — the same pure
// step round-boundary.cjs runs (tools/lib/rework-cap.cjs owns the loop key, mergeOnly and overrideCap).
const reworkCap = require('./lib/rework-cap.cjs');
const { summarizeCap } = require('./lib/round-boundary.cjs');
// agent-core Task #811: the declared model is checked against the role's pinned model (REP-DISP-19/21).
const { historiesFor } = require('./lib/agent-history.cjs');
const modelPin = require('./lib/model-pin.cjs');

module.exports = {
  name: 'report_append_dispatch',
  description:
    'Appends one dispatches[] entry (role, kind, model family+id, agent_id, token split) to a Task\'s open ' +
    'report. "agent_id" is REQUIRED: the dispatch\'s own agent id, exactly as the spawn/resume call returned ' +
    'it, so the token split can later be joined to its transcript. "session_id" is derived by this server from ' +
    'its own environment; a caller-supplied one is ignored, and when the server has none the persisted ' +
    'entry carries null and the result names a "sessionIdWarning". The window\'s "started" is stamped by this ' +
    'server at the moment of the call and the window starts open ("started"/"ended" are never accepted from ' +
    'a caller); report_patch_dispatch closes it later. The token split may be omitted and merged in later with ' +
    'report_patch_dispatch. ' +
    'Refused: an unrecognized model family, a partial token split, a tokens value that is not input+output+' +
    'cache_read+cache_write, a cache_write_1h greater than cache_write, a missing agent_id, or any entry key ' +
    'other than role/kind/model/agent_id/session_id and the six token-split fields. ' +
    'Before appending, any OTHER entry whose window is still open is auto-closed from this server\'s clock ' +
    '(marked autoClosed; its seqs come back as "closedSeqs") — a safety net for a forgotten close, not the ' +
    'ordinary path, which is an explicit report_patch_dispatch close:true. Entries that have since become ' +
    'measurable are resolved too ("tokenSplitResolvedSeqs"). ' +
    'A rework entry beyond the project\'s rework cap (config key reworkCap, default 3, counted per loop and ' +
    'implementer role) is refused naming the loop, role, count, cap and park step; "overrideCap" names the ' +
    'user\'s park answer comment and is the explicit, recorded way past it; entry.mergeOnly:true marks a ' +
    'rework round that only merges the default branch and is never counted. ' +
    'A model family differing from the role\'s pinned agent-definition "model:" is refused (override: ' +
    '"overrideModel"); a transcript recording another model id later yields a "corrections" entry.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      entry: {
        type: 'object',
        properties: {
          role: { type: 'string' },
          kind: { type: 'string', enum: ['initial', 'rework'] },
          model: {
            type: 'object',
            properties: { family: { type: 'string' }, id: { type: 'string' } },
            required: ['family', 'id'],
            // #304: this nested object was the "model" gap the Task's own
            // survey named (policy.cjs's validateModel accepts a stray key
            // silently) — closed here at the schema layer, the same way as
            // the other three, rather than hand-patched in validateModel
            // itself. Every field validateDispatchEntry/buildDispatchEntry
            // actually read is exactly {family, id} — see report-schema.cjs.
            additionalProperties: false,
          },
          // #551: the dispatch's own agent id — REQUIRED (see this tool's
          // own description above for why), never merely accepted.
          // Additive/optional on the persisted DOCUMENT (a pre-#551 report
          // carries none), but this call itself refuses an omitted or empty
          // value.
          agent_id: { type: 'string' },
          // #613: NO LONGER in `required` below — this server derives the
          // persisted value itself (session-id.cjs) and IGNORES whatever a
          // caller supplies here. Kept as an accepted property (never
          // removed outright) purely so a caller that still passes one is
          // never refused for an unrecognized key — see this tool's own
          // description above for the full decision record.
          session_id: { type: 'string' },
          // #703: a rework round that only merges the default branch into the Task branch — never counted
          // against the rework cap. Only legal with kind "rework" (validateDispatchEntry).
          mergeOnly: { type: 'boolean', description: 'true ONLY for a "rework" round that merely merges the default branch into the Task branch: recorded like any round, never counted against the rework cap. Omit otherwise.' },
          // Flat, directly on the dispatch entry — never nested under a
          // `tokens` sub-object — matching the report schema core
          // and the shipped kekrop-task-report-1.schema.json exactly. All
          // six absent/null together means "not measured yet".
          input: { type: ['number', 'null'] },
          output: { type: ['number', 'null'] },
          cache_read: { type: ['number', 'null'] },
          cache_write: { type: ['number', 'null'] },
          cache_write_1h: { type: ['number', 'null'] },
          tokens: { type: ['number', 'null'] },
          // NOTE (#349): "started"/"ended" are deliberately ABSENT from this
          // property list — this server stamps both itself, from its own
          // clock, never from caller input. Listing either here (even as an
          // optional property) would put the ability back within reach; see
          // report-schema.cjs's nowIso() for the full decision record.
        },
        // #613: "session_id" deliberately NOT in this list any more — see
        // its own property comment above and this tool's own description.
        required: ['role', 'kind', 'model', 'agent_id'],
        // #304/#349/#551/#613: reconciled with report-schema.cjs's own
        // DISPATCH_ENTRY_INPUT_FIELDS (`role`/`kind`/`model`/`agent_id`/
        // `session_id` plus the six token-split fields, exactly the property
        // set above) — `session_id` stays a recognized PROPERTY there too,
        // just never required or read for its own value.
        // `server.cjs` DOES validate every "tools/call" request's arguments
        // against this inputSchema, unconditionally, before the handler ever
        // runs (#304 — see server.cjs's own header) — this
        // `additionalProperties: false` is therefore enforced at that
        // transport layer, not merely documentation. `validateDispatchEntry`'s
        // own "dispatch-entry-unknown-field" rule stays in place as a SECOND
        // line, reached only by a caller that invokes it directly, bypassing
        // this server entirely (this project's own tests do exactly that).
        additionalProperties: false,
      },
      overrideCap: reworkCap.OVERRIDE_CAP_SCHEMA,
      overrideModel: modelPin.OVERRIDE_MODEL_SCHEMA,
    },
    required: ['taskIid', 'entry'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, entry } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }

    const validation = validateDispatchEntry(entry);
    if (!validation.ok) {
      return errorResult(`${validation.rule}: ${validation.reason} — ${JSON.stringify(validation)}`);
    }

    // #811: the declared model against the role's pinned model, before anything is read or written.
    const modelCheck = modelPin.evaluate({ role: entry.role, model: entry.model, overrideModel: args.overrideModel });
    if (!modelCheck.ok) return errorResult(`${modelCheck.rule}: ${modelCheck.reason} — ${JSON.stringify(modelCheck)}`);

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== true) {
      return errorResult(
        `report-already-finalized: Task #${taskIid}'s report is already finalized (draft=false) — a finalized report is never appended to`,
      );
    }

    const report = found.report;
    // #703: the rework-cap step, before anything is closed or written.
    const capResult = reworkCap.evaluate({
      taskIid,
      dispatches: report.dispatches,
      entry,
      overrideCap: args.overrideCap,
      notes,
    });
    if (!capResult.ok) return errorResult(`${capResult.rule}: ${capResult.reason} — ${JSON.stringify(capResult)}`);

    // #558: auto-close any OTHER entry still open, from this server's own
    // clock, BEFORE appending the new one — see this file's own header
    // ("AUTO-CLOSES ANY DISPATCH WINDOW..."). A no-op (closedSeqs: [])
    // whenever the previous round was already closed explicitly.
    const { dispatches: closedDispatches, closedSeqs } = autoCloseOpenWindowsForNewRound(report.dispatches);
    const nextSeq = (closedDispatches || []).length + 1;
    // Never Object.assign/spread the raw caller `entry` over the
    // auto-assigned `seq` — a caller-supplied `entry.seq` (or any other
    // stray key) must not be able to override it or otherwise pollute the
    // persisted entry (Task #254 rework, review round 1). buildDispatchEntry
    // copies only the known field set, by name, with `seq` always
    // auto-assigned last-writer-wins in this function's own hands.
    const built = buildDispatchEntry(nextSeq, entry);
    if (capResult.capOverride) built.capOverride = capResult.capOverride;
    if (modelCheck.modelOverride) built.modelOverride = modelCheck.modelOverride;
    report.dispatches = closedDispatches.concat([built]);

    // agent-core Task #613: surfaced ONCE more, here, purely for the
    // caller-visible warning — buildDispatchEntry above already derived and
    // persisted the same value; deriveSessionId() is a cheap process.env
    // read, never a second source of truth to reconcile against.
    const sessionIdWarning = deriveSessionId().warning;

    // agent-core Task #602: sweep every all-null dispatches[] entry that
    // has since become resolvable (a new local journal line or transcript
    // this call's own dispatch declaration did not itself produce) — see
    // tools/lib/token-split-resolve.cjs's own header. The entry this call
    // just appended above is unmeasured too, by construction, with its own
    // "ended" still null — resolveTokenSplit is handed the WHOLE dispatches[]
    // array, this brand-new open entry included, on the same call that
    // opened it. It is never guessed at from here: `tools/lib/window-
    // usability.cjs`'s own `isUsableWindow` (rework round 1, Reviewer-caught
    // — see token-split-resolve.cjs's own Step 0.5/Step 2 comments) marks
    // any window whose "ended" is still null as `excluded` from bucketing
    // BEFORE it is ever handed to the per-message partition walk, so a
    // still-open window can never become a bucketing target no matter how
    // much real usage its own transcript already carries — it can still act
    // as a partition BOUNDARY (so a running round's own messages never bleed
    // backward into an earlier, already-closed one either), but its own
    // entry is guaranteed to stay unmeasured until a LATER sweep call sees
    // it with a real "ended".
    const tokenSplitSweep = resolveTokenSplit({ dispatches: report.dispatches, taskIid });
    applySweepToReport(report, tokenSplitSweep);

    // #486: the single validate-then-persist chokepoint.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    // closedSeqs (#558): the seq(s) auto-closed by THIS append, before the
    // new entry was created — [] in the ordinary case (see this file's own
    // header), always present so a caller never has to guess whether an
    // empty list means "nothing was open" or "the field was omitted", the
    // same transparency report_finalize's own "zeroedSeqs" already gives.
    // tokenSplitResolvedSeqs (agent-core Task #602): the seq(s) the sweep
    // above just filled in, [] when none — the same "automatic but never
    // silent" transparency. sessionIdWarning (agent-core Task #613): null
    // when this server derived a real value, otherwise the named reason
    // session_id persisted as null on the entry this call just appended.
    return okResult({
      noteId: found.note.id,
      report,
      closedSeqs,
      closedHistories: historiesFor(report.dispatches, closedSeqs),
      tokenSplitResolvedSeqs: tokenSplitSweep.resolvedSeqs,
      modelVerification: modelCheck.verification,
      modelCorrectedSeqs: tokenSplitSweep.modelCorrectedSeqs,
      modelUnverifiedSeqs: tokenSplitSweep.modelUnverifiedSeqs,
      sessionIdWarning,
      reworkCap: summarizeCap(capResult),
    });
  }),
};
