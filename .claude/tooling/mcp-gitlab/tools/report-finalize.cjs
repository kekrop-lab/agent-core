// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * tools/report-finalize.cjs — `report_finalize`: fills a Task's open report
 * with the mined fields, records the adoption-entry and follow-ups answers,
 * and flips `draft` to `false` (#254). Architect-only — see report-open.cjs's
 * header for the permission-matrix reasoning.
 *
 * MINES route/timing/review/qa/pipelines/code ITSELF, FROM GITLAB, Task #477
 * — withdrawing the earlier "this module never computes them itself, per
 * core/task-close.md's Data Principles" stance this header used to state.
 * `core/task-close.md` documented that principle while the mining lived
 * OUTSIDE this tool (the Architect's own tracker reads, computed by hand);
 * "outside" turning out to mean the agent's own memory — not a script, not a
 * verifiable computation — was what made that principle the CAUSE of the
 * defect it was meant to prevent, not a safeguard against one. See
 * `docs/decisions/task-close.md` for the full decision record. The actual
 * mining lives in `tools/lib/report-mining.cjs` (`mineReportFields` and its
 * pure per-field helpers) — this file only calls it and merges the result in
 * (see the call site below for exactly what "merges" means for
 * `review.cap`/`qa.cap`, the two sub-fields mining deliberately never
 * touches).
 *
 * `fields` STAYS ACCEPTED (still required — an omitted or empty argument is
 * still refused), but the `"none"` SENTINEL IS GONE — Task #478, the Task
 * #477's own Scope line deferred. Mining now runs UNCONDITIONALLY, on every
 * call: "this Task has nothing to mine" stopped being a claim a caller could
 * honestly make the moment #477 landed (`timing` in particular is minable
 * from `resource_label_events`, which exist for every Task, including a
 * pure tracker chore with no branch/MR/dispatch ever created), so `fields:
 * "none"` is now refused outright, naming this Task
 * (`tools/lib/report-schema.cjs`'s `validateMinedFields` carries the
 * message and the full decision record). What changes for every OTHER
 * caller-supplied value is unchanged from #477: for the five fields this
 * file mines (`route`/`timing`/`pipelines`/`code`, and `review.rounds`/
 * `qa.rounds` specifically within the other two), a caller-supplied value is
 * validated exactly as before — `fieldsCheck` below is unchanged — but then
 * DISCARDED, never written; the freshly-mined value is written instead.
 * `review.cap`/`qa.cap` are the one deliberate exception — see
 * `tools/lib/report-mining.cjs`'s own header for why they cannot be mined at
 * all (a project's own rework-cap policy constant is prose in that
 * project's docs, not a GitLab-side fact this server can read) — a
 * caller-supplied `fields.review.cap`/`fields.qa.cap` still passes through
 * to the stored report unchanged.
 *
 * Both the adoption-entry answer and the follow-ups answer are REQUIRED,
 * either way (a "no adoption entry: ..." / "no follow-ups" line is a valid,
 * required answer, not an omission) — `core/task-close.md`'s own "an omitted
 * answer reads as 'not checked', not as 'none'".
 *
 * #350: both answers are written as ORDINARY FIELDS on the persisted
 * `report` object itself — `report.adoptionEntryText`/`report.followUpsText`,
 * inside the `JSON.stringify`d fence `renderReportComment` writes — never as
 * a second argument threaded past it into a surrounding prose paragraph that
 * has to be parsed back out later. See `tools/lib/report-schema.cjs`'s own
 * decision record on `renderReportComment` for why the old prose-parsing
 * read side (`extractAdoptionAndFollowUps`) is gone outright, not narrowed
 * further: one of its sub-shapes was proven, not merely suspected,
 * byte-identical to a genuinely different report.
 *
 * `fields` IS ALSO REQUIRED (#344 — agent-core Task #333's own close: a
 * malformed call that dropped `fields` entirely used to be accepted
 * silently, flipping `draft: false` with every mined field left `null`, a
 * record indistinguishable from a Task that genuinely had nothing to mine).
 * An omitted argument or an empty object are both refused — and, since
 * Task #478, so is the literal string `"none"` that #344 used to accept as
 * the one honest way to say "nothing to mine": that claim stopped being one
 * a caller could honestly make the moment #477 made mining unconditional.
 * See `validateMinedFields`/`validateMinedFieldsShape`
 * (`tools/lib/report-schema.cjs`, which also carries the full decision
 * record for both changes). Fixing an already-finalized report's mined
 * fields after the fact is a SEPARATE operation, `report_correct_mined_fields`
 * (`tools/report-correct-mined-fields.cjs`) — this tool still refuses a
 * second call outright once `draft` is already `false`, unchanged.
 *
 * SWEEPS EVERY `dispatches[]` ENTRY STILL OPEN AT FINALIZE TIME, RATHER THAN
 * REFUSING (#352, superseding #302's MR !331 review round 1 answer). Once
 * this call flips `draft` to `false`, `report_patch_dispatch` refuses
 * forever (`report-already-finalized`) — no tool is left that could ever
 * close a window still carrying `ended: null` past this point; that reason
 * for acting HERE, before the flip, is unchanged from #302. What changed is
 * WHAT this call does about it: rather than refuse and hand the problem back
 * to an operator who may have nothing left to act on (a crashed session
 * leaves nothing to re-dispatch and re-close), this call closes every such
 * entry itself — `ended = started` (an honest zero-length window, never a
 * guessed positive duration) and `autoClosed: true` — and proceeds with
 * finalization. The zeroed `seq`(s), if any, are returned in the tool result
 * so the sweep is automatic but never silent. See `sweepOpenDispatchWindows`
 * (`tools/lib/report-schema.cjs`) and `core/task-close.md`.
 *
 * REFUSES AN ALL-NULL TOKEN SPLIT ON A NON-EMPTY `dispatches[]` (#479, the
 * third and last Task under #476 — the one case this whole tool family
 * cannot mine the data for itself: the split lives in a LOCAL Claude Code
 * session transcript, and this MCP server has no session awareness at all,
 * see `tooling/mine-dispatch-tokens.cjs`'s own header). The remaining half
 * of "the tool doesn't let it close without the data": it cannot fetch the
 * measurement, so it refuses to let the Task close as though nothing were
 * missing. Modeled on the exact same "automatic, but never silent" shape as
 * the open-window sweep just above — refusing is the "automatic" half; the
 * one escape, a caller-supplied non-empty `tokensUnavailable` reason string,
 * is the "never silent" half — it is persisted on the report itself (readable
 * back through `report_get`), never merely accepted and discarded, so a
 * caller can still close over a genuinely unmeasurable split, but never
 * silently. See `validateTokenSplitPresence` (`tools/lib/report-schema.cjs`)
 * and `core/task-close.md`.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateNonEmptyString,
  validateMinedFields,
  validateOutcome,
  sweepOpenDispatchWindows,
  validateTokenSplitPresence,
  validateAssertedFields,
  applyAssertedFields,
  validateAssertableFieldsPresent,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');
const { mineReportFields } = require('./lib/report-mining.cjs');
const { restPaginated } = require('../gitlab.cjs');

module.exports = {
  name: 'report_finalize',
  description:
    'Mines route/timing/review/qa/pipelines/code from GitLab itself (Task #477), UNCONDITIONALLY on every ' +
    'call — including timing.closed and the Task\'s own currently-active status segment (Task #478: the ' +
    'item\'s own closed_at when already closed, otherwise this call\'s own clock) — and fills them into a ' +
    'Task\'s open report, records the (required) adoption-entry and follow-ups answers, sets mr, and ' +
    'flips draft to false. `fields` is still accepted and still validated exactly as before, but a ' +
    'caller-supplied value for a field this call mines is discarded, never written — the freshly-mined ' +
    'value is written instead — EXCEPT review.cap/qa.cap, which this call cannot mine (a project\'s own ' +
    'rework-cap policy constant lives in that project\'s docs, not in GitLab) and which pass through ' +
    'unchanged. Refuses if either answer is missing/empty, if fields is omitted entirely, an empty object, ' +
    'or the literal string "none" (#344 — fields is REQUIRED: pass the mined-field object; "none" was ' +
    'withdrawn by Task #478 once mining became unconditional — "this Task has nothing to mine" is no ' +
    'longer a claim a caller is in a position to make, timing in particular is minable from ' +
    'resource_label_events, which exist for every Task), if fields carries an unrecognized key or a value ' +
    'that does not match its schema shape (an unmeasured mined number must be 0, never null), if outcome ' +
    'is malformed (an unrecognized key/value, "absorbed" ' +
    'with no positive-integer absorbedBy, "no-change" carrying a stray absorbedBy, or any outcome at all ' +
    'when this call\'s (mined) code.commits is not exactly 0 — #347: outcome is a justification for the ' +
    'ABSENCE of a diff, never recorded alongside one), if the report is not open, or if it is already ' +
    'finalized. Any dispatches[] entry still open (ended absent/null) at this point is SWEPT rather than ' +
    'blocking the call (#352): its "ended" is set equal to its own "started" (an honest zero-length ' +
    'window) and it is marked "autoClosed": true, then finalization proceeds — the zeroed seq(s), if ' +
    'any, come back in this call\'s own result so the sweep is automatic but never silent. Once ' +
    'finalized, a mined field is corrected (never silently overwritten) only via the separate ' +
    'report_correct_mined_fields tool. REFUSES a non-empty dispatches[] whose every entry ' +
    'carries an all-null token split (#479) — this server has no session awareness and cannot mine the ' +
    'split itself, so it refuses to let the Task close as though nothing were missing; the refusal names ' +
    'tooling/mine-dispatch-tokens.cjs and report_patch_dispatch as the fix. The one escape is a non-empty ' +
    '"tokensUnavailable" reason string, which is persisted on the report itself (readable back through ' +
    'report_get) rather than merely accepted and discarded — a genuinely unmeasurable split can still ' +
    'close the Task, but never silently. VALIDATES THE ASSEMBLED REPORT AGAINST THE SHIPPED JSON SCHEMA ' +
    '(#486) before ever persisting it — a non-conforming or incomplete finalized report (a required ' +
    'field genuinely missing, review/qa null while dispatches[] shows the role ran, mr null with no ' +
    'outcome) is refused, naming the field path, rather than written. The one escape when mining itself ' +
    'genuinely produced nothing for route/timing/pipelines/code is the optional "assertedFields" ' +
    'argument: an explicit caller-supplied value plus a reason for exactly that field, refused if mining ' +
    'already produced a real value for it (never a way to override one), persisted alongside an ' +
    'additive record of which fields were asserted and why.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      mr: { type: ['integer', 'null'] },
      adoptionEntryText: { type: 'string', description: 'Required either way — the entry text, or "no adoption entry: <reason>".' },
      followUpsText: { type: 'string', description: 'Required either way — the follow-up list, or "no follow-ups".' },
      fields: {
        type: 'object',
        description:
          'Required (#344) — the mined-field object (any subset of route/timing/review/qa/pipelines/code). ' +
          'Only review.cap/qa.cap are actually honoured — every other value is validated then discarded, since ' +
          'this call mines route/timing/review.rounds/qa.rounds/pipelines/code from GitLab itself, ' +
          'unconditionally (Task #477/#478). Omitting this argument, passing an empty object, or the literal ' +
          'string "none" (withdrawn by Task #478 — mining no longer has an "off" switch, so there is no Task ' +
          'this argument can honestly declare has nothing to mine) is refused: a record produced without an ' +
          'explicit choice here is indistinguishable from one where the mined values were silently lost.',
      },
      outcome: {
        type: ['object', 'null'],
        description:
          'Optional (#347) — the decision-without-diff outcome: {"value":"no-change"} or ' +
          '{"value":"absorbed","absorbedBy":<iid>}. Only accepted when THIS call\'s code.commits is exactly 0; ' +
          'refused otherwise. Omitted or null — the ordinary case, code.commits above 0 — means no outcome to ' +
          'record, and persists as null for backward compatibility with every report finalized before this ' +
          'field existed. Whether a named absorbedBy iid actually merged anywhere is verified later, at ' +
          'release-reconciliation time (tooling/milestone-reconcile-outcome.cjs), never by this tool.',
      },
      tokensUnavailable: {
        type: ['string', 'null'],
        description:
          'Optional (#479) — the ONE escape from the all-null-token-split refusal: a non-empty reason string ' +
          '(e.g. "transcript rotated away", "session crashed before any usage was recorded") explaining why ' +
          'dispatches[]\'s token split is genuinely unmeasurable right now. Required (non-empty) only when it is ' +
          'actually needed to avoid the refusal; irrelevant and simply persisted as given otherwise. Persisted on ' +
          'the report itself and readable back through report_get — never merely accepted and discarded — so a ' +
          'caller can still close over a genuinely unmeasured split, but never silently. Omitted or null persists ' +
          'as null, same as every other optional report field.',
      },
      assertedFields: {
        type: ['object', 'null'],
        description:
          'Optional (#486) — the ONE escape when mining itself genuinely produced null for route/timing/' +
          'pipelines/code (never review/qa/mr, each of which already has its own null-is-legitimate rule). ' +
          'Maps a field name to {value, reason}: "value" the caller-asserted replacement (validated against the ' +
          'identical shape mining\'s own output is checked against), "reason" a required non-empty explanation. ' +
          'Refused outright for any field mining already produced a real value for — this is an escape for ' +
          'missing data, never a way to override a measured one. Persisted as an additive ' +
          '"assertedFields": {field: {reason}} record on the report itself (never the value a second time, which ' +
          'already lives in that field\'s own top-level slot) — omitted or null when no field was ever asserted.',
      },
    },
    required: ['taskIid', 'mr', 'adoptionEntryText', 'followUpsText', 'fields'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, mr, adoptionEntryText, followUpsText, fields, outcome, tokensUnavailable, assertedFields } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (mr !== null && !Number.isInteger(mr)) {
      return errorResult('mr is required and must be an integer or null');
    }

    const adoptionCheck = validateNonEmptyString('adoption-entry', adoptionEntryText, 'adoptionEntryText');
    if (!adoptionCheck.ok) return errorResult(`${adoptionCheck.rule}: ${adoptionCheck.reason}`);
    const followUpsCheck = validateNonEmptyString('follow-ups', followUpsText, 'followUpsText');
    if (!followUpsCheck.ok) return errorResult(`${followUpsCheck.rule}: ${followUpsCheck.reason}`);

    // #479's escape argument, WHEN SUPPLIED, must itself be a genuine reason
    // (a non-empty string) — validated here, up front, the same discipline
    // as the two required answers just above, regardless of whether the
    // all-null-token-split refusal below actually ends up needing it (the
    // report persists whatever was supplied either way, see the
    // Object.assign further down).
    if (tokensUnavailable !== undefined && tokensUnavailable !== null) {
      const tokensUnavailableCheck = validateNonEmptyString('token-split-unavailable-reason', tokensUnavailable, 'tokensUnavailable');
      if (!tokensUnavailableCheck.ok) return errorResult(`${tokensUnavailableCheck.rule}: ${tokensUnavailableCheck.reason}`);
    }

    // Validates the WHOLE `fields` argument — its own shape, every key
    // against MINED_FIELDS, and every present value against the schema
    // shape `report-schema.cjs`'s validateMinedFields owns — refusing
    // rather than repairing (Task #321): a prose string standing in for a
    // structured mined field (the failure mode that motivated this) is
    // refused HERE, before it ever reaches the persisted report. UNCHANGED
    // by Task #477 for a real object: a caller-supplied value for a field
    // this tool mines is validated exactly as before, then discarded below
    // — see this file's own header. Task #478: `fields: "none"` is now ONE
    // MORE shape this same check refuses, alongside omitted/empty — see
    // `validateMinedFields`'s own decision record.
    const fieldsCheck = validateMinedFields(fields);
    if (!fieldsCheck.ok) {
      return errorResult(`${fieldsCheck.rule}: ${fieldsCheck.reason}`);
    }
    const callerFields = fields;

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== true) {
      return errorResult(`report-already-finalized: Task #${taskIid}'s report is already finalized (draft=false)`);
    }

    // Refuses a non-empty dispatches[] whose every entry carries an all-null
    // token split, UNLESS tokensUnavailable (validated above) supplies the
    // one escape (#479) — reads found.report.dispatches directly, ahead of
    // the sweep below, which never touches any of the six token fields
    // itself (see validateTokenSplitPresence's own header for why reading
    // it before or after that sweep is identical either way).
    const tokenSplitCheck = validateTokenSplitPresence(found.report.dispatches, tokensUnavailable);
    if (!tokenSplitCheck.ok) {
      return errorResult(`${tokenSplitCheck.rule}: ${tokenSplitCheck.reason}`);
    }

    // Task #477/#478: mine route/timing/review/qa/pipelines/code from
    // GitLab itself — UNCONDITIONALLY, on every call, now that `fields:
    // "none"` no longer exists as a way to skip it (see this file's own
    // header). `mineReportFields` reads this report's OWN already-recorded
    // `branch`/`dispatches` (never a second caller argument) and this call's
    // own `mr`.
    //
    // Task #487 rework r1: an unreadable diff (a 404, or an MR with no
    // diff_refs) is a NAMED, EXPECTED business-condition refusal from
    // `mineReportFields` (`code-diff-unreadable: ...`, thrown as a plain
    // `Error`) — never the "genuine server misconfiguration" class the
    // outer `withClient` wrapper's own generic catch (`tools/lib/
    // handler-utils.cjs`) exists for. This file's own idiom, used by every
    // other refusal here (`fieldsCheck`, `tokenSplitCheck`, `outcomeCheck`,
    // ...), is an explicit check-then-`errorResult(...)` at the call site —
    // caught here, by name, rather than left to fall through to that
    // generic wrapper, which is reserved for a precondition the agent fixes
    // by correcting its OWN environment (a missing PAT, a bad host), not a
    // GitLab-side fact about the Task being finalized. Any OTHER error
    // (a `GitlabContextError`, a transport failure) still propagates
    // unchanged to that outer wrapper, exactly as before.
    let mined;
    try {
      mined = await mineReportFields(client, restPaginated, ctx.projectId, {
        taskIid,
        branch: found.report.branch,
        mr,
        dispatches: found.report.dispatches,
      });
    } catch (e) {
      if (e && typeof e.message === 'string' && e.message.startsWith('code-diff-unreadable:')) {
        return errorResult(e.message);
      }
      throw e;
    }

    // Merge: a mined field WHOLESALE REPLACES whatever the caller supplied
    // for the same key — a caller-supplied value for a field this tool now
    // mines must never reach the stored report (Task #477's own Scope
    // line) — except `review.cap`/`qa.cap`, which mining never computes
    // (`tools/lib/report-mining.cjs`'s own header: a project's rework-cap
    // policy constant is not a GitLab-side fact) and which therefore pass
    // through from the caller's own `fields.review.cap`/`fields.qa.cap`
    // unchanged, merged onto the freshly-mined `rounds`.
    function withCap(minedSection, callerSection) {
      if (!minedSection) return minedSection; // role never dispatched — null stays null
      const cap = callerSection && typeof callerSection === 'object' ? callerSection.cap : undefined;
      return cap === undefined ? minedSection : Object.assign({ cap }, minedSection);
    }

    const fieldsToApply = {
      route: mined.route,
      timing: mined.timing,
      review: withCap(mined.review, callerFields.review),
      qa: withCap(mined.qa, callerFields.qa),
      pipelines: mined.pipelines,
      code: mined.code,
    };

    // Safety net: THIS TOOL'S OWN mined output goes through the identical
    // schema check a caller-supplied `fields` argument already passed
    // through `fieldsCheck` above — never assumed correct just because it
    // came from `report-mining.cjs` rather than a caller. A mining bug that
    // produced a shape the schema itself rejects (e.g. an unrecognized key)
    // is refused HERE, before it ever reaches the persisted report, exactly
    // the same "refuse, never repair or coerce" discipline this file's own
    // header describes for a caller-supplied value.
    const minedShapeCheck = validateMinedFields(fieldsToApply);
    if (!minedShapeCheck.ok) {
      return errorResult(`mined-output-invalid: ${minedShapeCheck.reason}`);
    }

    // #486, pinned decision 5: the ONE escape when mining itself genuinely
    // produced null for route/timing/pipelines/code — validated against
    // THIS call's own already-mined fieldsToApply (so an assertion is
    // refused outright when mining already supplied a real value), then
    // merged in, replacing the null and recording WHY on the persisted
    // report (never the value a second time). A no-op (returns
    // fieldsToApply/null untouched) when assertedFields is omitted, the
    // ordinary case.
    const assertedFieldsCheck = validateAssertedFields(assertedFields, fieldsToApply);
    if (!assertedFieldsCheck.ok) {
      return errorResult(`${assertedFieldsCheck.rule}: ${assertedFieldsCheck.reason}`);
    }
    const { fieldsToApply: mergedFieldsToApply, assertedFieldsRecord } = applyAssertedFields(fieldsToApply, assertedFields);

    // #486, pinned decision 5's own words: "report_finalize REFUSES, naming
    // the field path" when mining (and the assertedFields escalation just
    // above) still leave route/timing/pipelines/code null — every one of
    // these four is unconditionally minable from data every Task genuinely
    // has, so a silent null here would never be honest. Checked AFTER the
    // escalation above has already had its chance to fill a genuine gap.
    const assertablePresenceCheck = validateAssertableFieldsPresent(mergedFieldsToApply);
    if (!assertablePresenceCheck.ok) {
      return errorResult(`${assertablePresenceCheck.rule}: ${assertablePresenceCheck.reason}`);
    }

    const codeCommitsThisCall =
      mergedFieldsToApply.code && typeof mergedFieldsToApply.code === 'object' && typeof mergedFieldsToApply.code.commits === 'number'
        ? mergedFieldsToApply.code.commits
        : null;

    // Validates the WHOLE `outcome` argument (#347) — shape, then the
    // code.commits precondition — refusing rather than repairing, same
    // discipline as the `fields` check above, and for the same reason: a
    // malformed or premature outcome is rejected HERE, before it ever
    // reaches the persisted report.
    const outcomeCheck = validateOutcome(outcome, codeCommitsThisCall);
    if (!outcomeCheck.ok) {
      return errorResult(`${outcomeCheck.rule}: ${outcomeCheck.reason}`);
    }

    // Sweep, never refuse, any dispatches[] entry whose window is still open
    // (#352, superseding #302's MR !331 review round 1 refusal): once draft
    // flips to false, report_patch_dispatch refuses forever
    // (report-already-finalized above) — there is no tool left that could
    // ever close such an entry past this point, the same reason #302 acted
    // HERE. What changed is the response — see sweepOpenDispatchWindows's own
    // header (core/task-close.md) for why a sweep, not a refusal, is correct
    // now: closing it here, with an honest zero-length window and a visible
    // `autoClosed: true` marker, is strictly better than leaving the Task
    // unclosable over data nobody can ever supply again.
    const { dispatches: sweptDispatches, zeroedSeqs } = sweepOpenDispatchWindows(found.report);

    // outcome persists exactly as validated above — undefined normalized to
    // an explicit `null` (never left `undefined`), the same round-trip
    // safety `buildDispatchEntry`'s own "ended" comment states for the same
    // reason: JSON.stringify/parse would otherwise turn an `undefined` key
    // into one silently missing from the persisted body, on a report that
    // predates this field the same as one that simply has nothing to
    // record.
    const report = Object.assign({}, found.report, mergedFieldsToApply, {
      mr,
      draft: false,
      dispatches: sweptDispatches,
      outcome: outcome === undefined ? null : outcome,
      // #479: persisted exactly as `outcome` just above — undefined
      // normalized to an explicit `null` (never left `undefined`, for the
      // identical JSON.stringify/parse round-trip reason) — readable back
      // through report_get regardless of whether the refusal above actually
      // needed it to pass.
      tokensUnavailable: tokensUnavailable === undefined ? null : tokensUnavailable,
      // #486: persisted exactly the same way — additive, absent-as-null
      // unless a field was actually asserted this call.
      assertedFields: assertedFieldsRecord,
      // #350: ordinary fields on the persisted report itself, INSIDE the
      // JSON fence — never a second renderReportComment argument threaded
      // past it into a surrounding prose paragraph that has to be parsed
      // back out later.
      adoptionEntryText,
      followUpsText,
    });

    // #486: the single validate-then-persist chokepoint — validates against
    // BOTH the base document schema AND (since draft is now false) the
    // finalized completeness profile before ever writing the note.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    // zeroedSeqs (#352): the seq(s) the sweep above closed, `[]` when none
    // were open — always present so a caller never has to guess whether an
    // empty list means "nothing was open" or "the field was omitted".
    return okResult({ noteId: found.note.id, report, zeroedSeqs });
  }),
};
