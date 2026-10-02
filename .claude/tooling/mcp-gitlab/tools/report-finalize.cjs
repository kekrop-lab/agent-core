// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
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
 * (see the call site below for exactly what "merges" means for the
 * CALLER-AUTHORED sub-fields `tools/lib/report-schema.cjs`'s
 * `AUTHORED_SUBFIELDS` declares — `review.cap`/`qa.cap`, joined by
 * `code.tests_added` under agent-core Issue #606 / Task #607 — the
 * sub-fields mining deliberately never touches).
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
 * `review.cap`/`qa.cap`/`code.tests_added` — `tools/lib/report-schema.cjs`'s
 * `AUTHORED_SUBFIELDS` declaration (agent-core Issue #606 / Task #607) —
 * are the deliberate exceptions: `review.cap`/`qa.cap` cannot be mined at
 * all (see `tools/lib/report-mining.cjs`'s own header — a project's
 * rework-cap policy constant is prose in that project's docs, not a
 * GitLab-side fact this server can read), and `code.tests_added` cannot
 * either (no portable, mechanical "test method" definition exists across
 * every stack this schema serves) — a caller-supplied
 * `fields.review.cap`/`fields.qa.cap`/`fields.code.tests_added` still
 * passes through to the stored report unchanged. `code.tests_added` is
 * additionally now REQUIRED (see the refusal below) — the one authored
 * sub-field with no mined fallback at all, so an absent value can only ever
 * mean the caller forgot.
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
 * entry itself. AGENT-CORE TASK #558, SUPERSEDING #352's OWN ANSWER: the
 * closed value is now `ended = nowIso()` (THIS call's own clock) marked
 * `finalizeUpperBound: true` — an honest UPPER BOUND, never the old
 * `ended = started` zero-length window, which under #558's design (a
 * round's boundary is normally the NEXT round's own opening act —
 * `tools/lib/round-boundary.cjs`/`report_append_dispatch`'s own auto-close,
 * see their headers) is only ever reached here because there was no next
 * round left to bound the window against — see `sweepOpenDispatchWindows`'s
 * own header (`tools/lib/report-schema.cjs`) for the full account,
 * including why the two `autoClosed` shapes are kept tellable apart. The
 * bounded `seq`(s), if any, are still returned in the tool result's
 * `zeroedSeqs` (the field NAME is kept, its meaning is not — see that same
 * header) so the sweep is automatic but never silent. See
 * `core/task-close.md`.
 *
 * RESOLVES THE TOKEN SPLIT ITSELF, NEVER TAKES THE AGENT'S WORD FOR IT
 * (Task #540, superseding #479's own caller-escape design — Issue #537's
 * SETTLED section). #479 refused to finalize a non-empty `dispatches[]`
 * whose every entry carried an all-null token split UNLESS the caller
 * supplied a free-text `tokensUnavailable` reason — a design that stopped
 * being an exception and became the standing escape hatch for every
 * dispatch a caller found inconvenient to measure (four Tasks closed
 * claiming "not measurable" while the complete split sat, still readable,
 * in local transcripts). THAT ARGUMENT IS GONE: `report_finalize` now
 * resolves an unmeasured entry's split ITSELF, in three steps
 * (`tools/lib/token-split-resolve.cjs`'s own `resolveTokenSplit`) — (1) the
 * local dispatch-token-journal a `SubagentStop` hook already wrote at
 * dispatch end (Task #539); (2) no journal line → the local sub-agent
 * transcript directly, attributed the same way `tooling/mine-dispatch-
 * tokens.cjs` already attributes one; (3) neither → this tool writes the
 * reason ITSELF, one of `tools/lib/token-split-reason.cjs`'s own closed set
 * (`TRANSCRIPT_GONE` / `DISPATCH_INTERRUPTED_UNREADABLE`), onto the exact
 * same `tokensUnavailable` field #479 introduced — never a refusal, ever:
 * "closing must not become harder" (Task #540) means a Task whose split is
 * genuinely unrecoverable must still close, the server records why, and
 * finalization proceeds regardless. A CALL STILL PASSING A
 * `tokensUnavailable` ARGUMENT IS REFUSED OUTRIGHT, naming this
 * replacement — the agent supplies nothing to this field, ever, any more;
 * see the refusal itself, below. An EMPTY `dispatches[]` (a pure tracker
 * chore, never dispatched to an execution role) still needs no reason at
 * all, unchanged from #479 — `resolveTokenSplit` never invents one for it.
 *
 * NO LONGER THE ONLY SWEEP — THE LAST ONE (agent-core Task #602). Before
 * this Task, this call was `resolveTokenSplit`'s one and only caller,
 * meaning a `dispatches[]` entry got exactly one chance ever to resolve,
 * at the very end of a Task's life — the worst possible moment, since
 * Claude Code prunes local transcripts on a rolling cycle. `report_
 * append_dispatch`, `report_patch_dispatch`, `status_transition`/`handoff_
 * accept`'s own round-open, and `handoff_signal` now ALL sweep the same
 * report's `dispatches[]` as a side effect of their own ordinary write, so
 * most entries are already measured long before this call ever runs. This
 * call's own behaviour is UNCHANGED by that — it still calls
 * `resolveTokenSplit` unconditionally and still writes whatever reason
 * remains for anything still unmeasured — it simply runs LAST now, on
 * whatever the earlier sweeps could not resolve, rather than being the
 * sole opportunity. `resolveTokenSplit` still runs BEFORE
 * `sweepOpenDispatchWindows` below, unchanged from before this Task — a
 * window `sweepOpenDispatchWindows` is ABOUT to close with a GUESSED upper
 * bound (`finalizeUpperBound: true`) is therefore already excluded from
 * bucketing by `tools/lib/window-usability.cjs`'s own `isUsableWindow`
 * (reused inside `token-split-resolve.cjs`'s Step 0.5/Step 2, MR !645 rework
 * round 1) purely because its `ended` is STILL `null` at that point — the
 * SAME exclusion, reached from the opposite direction, the CLOSE-TIME
 * BACKFILL paragraph below reaches for its own, independent reason. Neither
 * mechanism depends on the other's ordering to be correct; see that
 * paragraph's own "Reviewer-caught, MR !646 round 1" note for why it
 * independently arrived at excluding the identical guessed-bound shape.
 *
 * CLOSE-TIME BACKFILL OF UNTRACKED DISPATCH WINDOWS, UNDER THE ARCHITECT'S
 * OWN IDENTITY (agent-core Task #604, completing #603). Run AFTER the
 * open-window sweep above (ordering only — never as a source of NEW
 * candidates, see below), this call ALSO writes one `add_spent_time`
 * timelog for every genuinely MEASURABLE `dispatches[]` window — any role —
 * still carrying no `timeLogged` marker, via `tools/lib/close-time-
 * backfill.cjs`'s own `backfillUntrackedDispatchWindows`. This is #603's own
 * gap: its `handoff-signal.cjs` backfill only ever runs on a LATER signal
 * from the SAME role, so a window a DIFFERENT role's later round already
 * confirmed closed (a real round-boundary auto-close) is never billed if
 * the original role's own handoff never comes. "Measurable" is
 * `tools/lib/window-usability.cjs`'s own `isUsableWindow`, reused rather
 * than re-derived — the open-window sweep's own `ended` is a GUESSED upper
 * bound (`finalizeUpperBound: true`), never a confirmed handoff, and Task
 * #604's own acceptance point 2 requires a CONFIRMED dead end before
 * writing under the Architect's key: a window the sweep itself just closed
 * is therefore NEVER a candidate here (Reviewer-caught, MR !646 round 1) —
 * its time stays honestly unwritten, recorded rather than papered over
 * (`closeTimeBackfill`'s own `windows[]`, `guessedBound: true`). Because
 * `report_finalize` is Architect-only, THIS PROCESS's own client already IS
 * the Architect's identity — no separate role dispatch, no agent action,
 * nothing for anyone to remember: the write happens as a side effect of the
 * close the Architect already performs. The window's own `role` is never
 * lost (it stays on the entry itself) and is named again, in plain words,
 * in the `add_spent_time` call's own `summary` — so GitLab's own per-person
 * breakdown is wrong for that one entry while the Task's TOTAL becomes
 * correct, and the truth of who really did the work lives in that
 * `summary` and in the report. Reuses #603's own `timeLoggedPending`/
 * `timeLogged` two-phase lock verbatim (no second mechanism): a Task with
 * nothing unmarked-and-measurable makes no call at all, and closing twice
 * can never re-write the same window — the second call refuses at
 * `report-already-finalized` before ever reaching this step. Never refuses
 * over a write it could not make — see this function's own result,
 * `closeTimeBackfill`, below.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateNonEmptyString,
  validateMinedFields,
  validateOutcome,
  sweepOpenDispatchWindows,
  validateAssertedFields,
  applyAssertedFields,
  validateAssertableFieldsPresent,
  validateTestsAddedRequired,
  validateFollowUpsValue,
  applyAuthoredSubfields,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');
const { mineReportFields } = require('./lib/report-mining.cjs');
const { resolveTokenSplit } = require('./lib/token-split-resolve.cjs');
const { backfillUntrackedDispatchWindows } = require('./lib/close-time-backfill.cjs');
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
    'value is written instead — EXCEPT the sub-fields tools/lib/report-schema.cjs\'s AUTHORED_SUBFIELDS ' +
    'declares (agent-core Issue #606 / Task #607): review.cap/qa.cap, which this call cannot mine (a ' +
    'project\'s own rework-cap policy constant lives in that project\'s docs, not in GitLab), and ' +
    'code.tests_added, which this call cannot mine either (no portable, mechanical "test method" ' +
    'definition exists across every stack this schema serves) — all three pass through from the caller ' +
    'unchanged. code.tests_added is additionally REQUIRED whenever this call\'s own code section is ' +
    'non-null: an absent value is refused by name (code-tests-added-required), naming what the caller ' +
    'must do (count the test methods the diff adds, pass 0 when the project has none) — "nobody counted" ' +
    'is no longer a representable state. Refuses if either answer is missing/empty, if fields is omitted entirely, an empty object, ' +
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
    'blocking the call (#352, its own written UPPER BOUND shape superseded by Task #558): its "ended" is set ' +
    'to THIS call\'s own clock (never the old "equal to its own started" zero-length shape) and it is marked ' +
    '"autoClosed": true plus "finalizeUpperBound": true, then finalization proceeds — the bounded seq(s), if ' +
    'any, come back in this call\'s own "zeroedSeqs" result field (name kept, meaning updated) so the sweep ' +
    'is automatic but never silent. Once ' +
    'finalized, a mined field is corrected (never silently overwritten) only via the separate ' +
    'report_correct_mined_fields tool. RESOLVES A NON-EMPTY dispatches[] ENTRY\'S TOKEN SPLIT ITSELF ' +
    '(Task #540, superseding #479): the local dispatch-token-journal first, the local sub-agent transcript ' +
    'directly second, and — only when neither has data — writes the machine-readable reason itself onto ' +
    '"tokensUnavailable" (tools/lib/token-split-reason.cjs\'s own closed set) and finalizes anyway; this ' +
    'never refuses on an unmeasured split any more. The "tokensUnavailable" ARGUMENT ITSELF IS GONE — a ' +
    'call still passing one is REFUSED outright, naming this replacement, so a stale caller fails loudly ' +
    'rather than having its input silently dropped. VALIDATES THE ASSEMBLED REPORT AGAINST THE SHIPPED JSON SCHEMA ' +
    '(#486) before ever persisting it — a non-conforming or incomplete finalized report (a required ' +
    'field genuinely missing, review/qa null while dispatches[] shows the role ran, mr null with no ' +
    'outcome) is refused, naming the field path, rather than written. The one escape when mining itself ' +
    'genuinely produced nothing for route/timing/pipelines/code is the optional "assertedFields" ' +
    'argument: an explicit caller-supplied value plus a reason for exactly that field, refused if mining ' +
    'already produced a real value for it (never a way to override one), persisted alongside an ' +
    'additive record of which fields were asserted and why. Optional "followUps" (Task #575) records the ' +
    'structured sibling of followUpsText: which tails (a follow-up Task, "task", or a new Issue, "issue") ' +
    'this Task itself directly produced, as [{iid, shape}] — omit it to leave the field absent (the same ' +
    'shape a report predating it already has), or pass an explicit [] to record "no tails", distinguishably ' +
    'from never having answered the question at all. An ordinary child Task is deliberately never listed ' +
    'here — it is already discoverable through the hierarchy widget\'s own "parent" field on the child\'s ' +
    'side, and this argument never checks that followUps and followUpsText agree with each other (see ' +
    'tools/lib/report-schema.cjs\'s own decision record on validateFollowUpsValue for the full reasoning). ' +
    'CLOSE-TIME BACKFILL (Task #604, run AFTER the open-window sweep above): also writes one add_spent_time ' +
    'timelog for every genuinely MEASURABLE dispatches[] window (any role) still carrying no "timeLogged" ' +
    'marker — a case Task #603\'s own handoff_signal backfill cannot reach, a window a DIFFERENT role\'s ' +
    'later round already confirmed closed whose own role never signals it. "Measurable" is tools/lib/' +
    'window-usability.cjs\'s own isUsableWindow: a window the open-window sweep just closed with a GUESSED ' +
    'upper bound (finalizeUpperBound) is NEVER a candidate here — only a real round-boundary close counts as ' +
    'a confirmed dead end; a guessed one stays honestly unwritten, named in this call\'s own ' +
    '"closeTimeBackfill.windows[]" (guessedBound: true) rather than silently skipped or billed. Agent-core ' +
    'Task #610: a further candidate is skipped the same "honestly unwritten" way (unconfirmed: true) when ' +
    'this Task\'s own resource_label_events feed shows a handoff::done signal landed inside that window\'s ' +
    'own span — direct, measured evidence its own role already had its one chance to bill it via ' +
    'handoff_signal, even though the Architect never got to place a "timeLogged" marker for it (see ' +
    'tools/lib/close-time-backfill.cjs\'s own header for the full reconciliation design and why the summary ' +
    'text alone could never answer this). Written under THIS PROCESS\'s own identity (the Architect\'s — ' +
    'report_finalize is Architect-only), naming the real executing role in the timelog\'s own "summary" and ' +
    'stating why it is attributed here instead; reuses #603\'s own timeLoggedPending/timeLogged two-phase ' +
    'lock verbatim, so a Task with nothing unmarked-and-measurable makes no call at all and closing twice ' +
    'never re-writes the same window. Reported back, per-window, as this call\'s own "closeTimeBackfill" ' +
    'result field — never a refusal over a write it could not make.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      mr: { type: ['integer', 'null'] },
      adoptionEntryText: { type: 'string', description: 'Required either way — the entry text, or "no adoption entry: <reason>".' },
      followUpsText: { type: 'string', description: 'Required either way — the follow-up list, or "no follow-ups".' },
      followUps: {
        type: 'array',
        description:
          'Optional (Task #575) — the structured sibling of followUpsText: the tails THIS Task itself ' +
          'directly produced, as [{iid, shape}] where shape is "task" (a follow-up Task) or "issue" (a new ' +
          'Issue) — never an ordinary child Task, which is already visible through the hierarchy widget. ' +
          'Omit this argument entirely to leave the field genuinely absent on the persisted report (never ' +
          'coerced to an empty array); pass an explicit [] to record the honest, distinguishable answer ' +
          '"this Task produced no tails". Never checked against followUpsText for agreement — see this ' +
          'field\'s own schema description in schemas/kekrop-task-report-1.schema.json for why.',
      },
      fields: {
        type: 'object',
        description:
          'Required (#344) — the mined-field object (any subset of route/timing/review/qa/pipelines/code). ' +
          'Only the sub-fields tools/lib/report-schema.cjs\'s AUTHORED_SUBFIELDS declares — review.cap/qa.cap/ ' +
          'code.tests_added (agent-core Issue #606 / Task #607) — are actually honoured; every other value is ' +
          'validated then discarded, since this call mines route/timing/review.rounds/qa.rounds/pipelines/code ' +
          'from GitLab itself, unconditionally (Task #477/#478). code.tests_added is additionally REQUIRED ' +
          'whenever the mined code section is non-null: an absent value is refused by name ' +
          '(code-tests-added-required), naming what to do (count the test methods the diff adds, pass 0 when ' +
          'the project has none). Omitting this argument, passing an empty object, or the literal ' +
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
          'REMOVED (Task #540) — #479\'s own caller-supplied escape is gone. report_finalize now resolves an ' +
          'unmeasured dispatches[] entry\'s token split itself (the local dispatch-token-journal, then the local ' +
          'sub-agent transcript directly, then, only if neither has data, a machine-readable reason it writes ' +
          'itself) — the agent supplies nothing here, ever, any more. Declared here ONLY so a call still passing ' +
          'this argument is refused with a specific, informative message rather than a generic schema error; any ' +
          'value supplied — including explicit null — is refused outright.',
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
    const { taskIid, mr, adoptionEntryText, followUpsText, fields, outcome, assertedFields, followUps } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (mr !== null && !Number.isInteger(mr)) {
      return errorResult('mr is required and must be an integer or null');
    }

    // Task #540: the `tokensUnavailable` ARGUMENT is gone outright — checked
    // via hasOwnProperty (not `!== undefined`) so an explicit `null` is
    // refused exactly the same as any other value; a caller has no reason
    // to pass this key at all any more, and a stale caller that still does
    // fails loudly, naming the replacement, rather than having the value
    // silently dropped.
    if (Object.prototype.hasOwnProperty.call(args, 'tokensUnavailable')) {
      return errorResult(
        'token-split-unavailable-argument-removed: the "tokensUnavailable" argument is gone (Task #540) — ' +
          'report_finalize now resolves dispatches[]\'s token split itself, in order: the local dispatch-token-' +
          'journal (Task #539), then the local sub-agent transcript directly, then, only if neither has data, a ' +
          'machine-readable reason it writes itself (tools/lib/token-split-reason.cjs) — the caller supplies ' +
          'nothing here any more; remove this argument from the call',
      );
    }

    const adoptionCheck = validateNonEmptyString('adoption-entry', adoptionEntryText, 'adoptionEntryText');
    if (!adoptionCheck.ok) return errorResult(`${adoptionCheck.rule}: ${adoptionCheck.reason}`);
    const followUpsCheck = validateNonEmptyString('follow-ups', followUpsText, 'followUpsText');
    if (!followUpsCheck.ok) return errorResult(`${followUpsCheck.rule}: ${followUpsCheck.reason}`);

    // Task #575: `followUps` (the structured tail list) is OPTIONAL, unlike
    // its prose sibling above — checked via hasOwnProperty so an explicitly
    // omitted argument stays genuinely absent on the persisted report,
    // never coerced into an empty array or a stray `undefined` key. Only
    // validated when actually supplied.
    const followUpsSupplied = Object.prototype.hasOwnProperty.call(args, 'followUps');
    if (followUpsSupplied) {
      const followUpsValueCheck = validateFollowUpsValue(followUps, 'followUps');
      if (!followUpsValueCheck.ok) return errorResult(`${followUpsValueCheck.rule}: ${followUpsValueCheck.reason}`);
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

    // Task #540: resolve every unmeasured dispatches[] entry's token split
    // ITSELF — journal, then transcript, then (only if neither has data) a
    // machine-readable reason — ahead of the sweep below, which never
    // touches any of the six token fields itself, so running this before or
    // after that sweep is identical either way (the same reasoning
    // #479's own refusal check used to state here). NEVER refuses — see
    // tools/lib/token-split-resolve.cjs's own header.
    const tokenSplitResolution = resolveTokenSplit({ dispatches: found.report.dispatches, taskIid });
    const reportWithResolvedDispatches = Object.assign({}, found.report, { dispatches: tokenSplitResolution.dispatches });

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
        dispatches: reportWithResolvedDispatches.dispatches,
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
    // line) — EXCEPT the sub-fields `AUTHORED_SUBFIELDS` declares
    // (`tools/lib/report-schema.cjs`, agent-core Issue #606 / Task #607):
    // `review.cap`/`qa.cap` (mining never computes a project's own
    // rework-cap policy constant — not a GitLab-side fact) and
    // `code.tests_added` (mining never computes a "test method" count
    // either — no portable, mechanical definition exists — see
    // `report-mining.cjs`'s own header). `applyAuthoredSubfields` merges
    // every one of those onto the freshly-mined section it belongs to;
    // every other caller-supplied sub-key is still discarded exactly as
    // before this Task.
    const fieldsToApply = applyAuthoredSubfields(mined, callerFields);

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

    // agent-core Issue #606 / Task #607: `code.tests_added` is REQUIRED —
    // the one `code` sub-field mining never produces at all, so the caller
    // is its only source. Checked AFTER the presence check just above, which
    // already refuses a still-null `code` outright — through THIS call's own
    // order, `code` is therefore always a real object by this point.
    // validateTestsAddedRequired's own null-skip branch is defensive against
    // being called from a different order or directly, never a path this
    // call itself can reach — see that function's own header.
    const testsAddedCheck = validateTestsAddedRequired(mergedFieldsToApply);
    if (!testsAddedCheck.ok) {
      return errorResult(`${testsAddedCheck.rule}: ${testsAddedCheck.reason}`);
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
    // header (tools/lib/report-schema.cjs, core/task-close.md) for why a
    // sweep, not a refusal, is correct now: closing it here, with a visible
    // `autoClosed: true` + `finalizeUpperBound: true` marker on a real (never
    // zero-length, Task #558) upper-bound `ended`, is strictly better than
    // leaving the Task unclosable over data nobody can ever supply again.
    const { dispatches: sweptDispatches, zeroedSeqs } = sweepOpenDispatchWindows(reportWithResolvedDispatches);

    // Task #604: backfill every genuinely MEASURABLE dispatches[] window
    // (any role) still carrying no "timeLogged" marker, under the
    // ARCHITECT's own identity — this process's own PAT, since
    // report_finalize is Architect-only. Run AFTER the sweep just above for
    // ORDERING consistency only (this call's own "dispatches" input must
    // already reflect the sweep's own writes) — NOT because a window the
    // sweep itself just closed becomes a candidate: its own "ended" is a
    // GUESSED upper bound (Reviewer-caught, MR !646 round 1 — the sweep
    // deliberately tolerates report_finalize being called on a still-open
    // round rather than refusing), never a confirmed handoff, and this
    // backfill's own candidacy check (tools/lib/window-usability.cjs's
    // isUsableWindow, inside close-time-backfill.cjs) excludes it on
    // purpose — see that module's own header for the full design. Reuses
    // #603's own timeLoggedPending/timeLogged two-phase lock verbatim, adds
    // no second mechanism, and never throws (a write it could not make, or
    // a window it correctly declined to guess at, is reported per-window in
    // the result, never turned into a refused finalize call).
    const reportForBackfill = Object.assign({}, reportWithResolvedDispatches, { dispatches: sweptDispatches });
    const backfill = await backfillUntrackedDispatchWindows(client, ctx.projectId, taskIid, reportForBackfill, found.note.id);
    const dispatchesAfterBackfill = backfill.dispatches;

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
      // Task #604: the backfill above may have added timeLoggedPending/
      // timeLogged markers on top of the sweep's own ended/autoClosed/
      // finalizeUpperBound writes — dispatchesAfterBackfill already carries
      // both, never sweptDispatches alone (which the backfill's own persist
      // calls have already superseded on the note itself).
      dispatches: dispatchesAfterBackfill,
      outcome: outcome === undefined ? null : outcome,
      // Task #540: SERVER-COMPUTED only, from tools/lib/token-split-
      // resolve.cjs's own resolveTokenSplit call above — never caller
      // input any more (the argument itself is refused outright, above).
      // `null` when every entry is now measured (or dispatches[] was empty
      // to begin with); otherwise one of tools/lib/token-split-reason.cjs's
      // own closed-set values. Same field, same JSON.stringify/parse
      // round-trip safety #479 already established — still readable back
      // through report_get either way.
      tokensUnavailable: tokenSplitResolution.reason,
      // #486: persisted exactly the same way — additive, absent-as-null
      // unless a field was actually asserted this call.
      assertedFields: assertedFieldsRecord,
      // #350: ordinary fields on the persisted report itself, INSIDE the
      // JSON fence — never a second renderReportComment argument threaded
      // past it into a surrounding prose paragraph that has to be parsed
      // back out later.
      adoptionEntryText,
      followUpsText,
      // Task #575: added ONLY when the caller actually supplied it — an
      // omitted argument must leave "followUps" genuinely absent on the
      // persisted report (predates-the-field shape), never present-as-
      // undefined or coerced to an empty array; an explicit [] is a real,
      // distinguishable answer and IS written.
    }, followUpsSupplied ? { followUps } : {});

    // #486: the single validate-then-persist chokepoint — validates against
    // BOTH the base document schema AND (since draft is now false) the
    // finalized completeness profile before ever writing the note.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    // zeroedSeqs (#352, field name kept, meaning updated by Task #558 — see
    // sweepOpenDispatchWindows's own header): the seq(s) the sweep above
    // bounded, `[]` when none were open — always present so a caller never
    // has to guess whether an empty list means "nothing was open" or "the
    // field was omitted".
    // resolvedSeqs (Task #540): the seq(s) resolveTokenSplit actually filled
    // in from the journal/transcript this call, `[]` when none were
    // unmeasured to begin with — the same "automatic but never silent"
    // transparency zeroedSeqs already gives the open-window sweep.
    // closeTimeBackfill (Task #604): the same "automatic but never silent"
    // transparency for the Architect-attributed backfill above —
    // "backfilledSeqs" is `[]` when every window already carried a
    // "timeLogged" marker (no add_spent_time call was made at all); "windows"
    // carries the full per-window record (including a failed/recovered one)
    // exactly like close-time-backfill.cjs's own result shape.
    return okResult({
      noteId: found.note.id,
      report,
      zeroedSeqs,
      resolvedSeqs: tokenSplitResolution.resolvedSeqs,
      closeTimeBackfill: { attempted: backfill.attempted, windows: backfill.windows, backfilledSeqs: backfill.backfilledSeqs },
    });
  }),
};
