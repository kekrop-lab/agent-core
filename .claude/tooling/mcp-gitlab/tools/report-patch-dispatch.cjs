// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/report-patch-dispatch.cjs — `report_patch_dispatch`: the second beat
 * of `core/task-close.md`'s two-beat scheme (#302 gap 1). Patches ONE
 * already-appended `dispatches[]` entry, identified by its own `seq`
 * (assigned by `report-append-dispatch.cjs` when the entry was first
 * created) — never appends a new entry, and never touches
 * `role`/`kind`/`model`/`started`/`seq`, which are `report_append_dispatch`'s
 * own live-recorded facts and stay exactly as first written.
 *
 * WHY A SEPARATE TOOL, NOT `report_finalize` TAKING THE WHOLE LIST (#302's
 * own Architect decision, recorded here rather than left implicit): making
 * the token split (and the window close) land only at finalize time
 * re-creates the exact failure the two-beat scheme exists to prevent — a
 * session that dies between the dispatch returning and the Task's eventual
 * close loses the correction entirely, and the report is stuck with the
 * open/null values `report_append_dispatch` honestly wrote at dispatch time.
 * A dedicated per-entry patch operation lets the correction be applied the
 * moment it is KNOWN (when the dispatch returns, and again whenever the
 * token split is later measured), independent of when the Task itself
 * closes.
 *
 * STAYS THE ORDINARY, PRIMARY CLOSING PATH (agent-core Task #558 — this
 * module is UNCHANGED by that Task, stated here only so a reader does not
 * go looking for one). #558 adds TWO safety nets that auto-close a window
 * this tool never got called on — `tools/lib/report-schema.cjs`'s
 * `autoCloseOpenWindowsForNewRound` (used by `report-append-dispatch.cjs`
 * and `tools/lib/round-boundary.cjs`) when the NEXT round opens, and
 * `sweepOpenDispatchWindows` (`report-finalize.cjs`) when none ever does —
 * but neither replaces calling this tool explicitly the instant a dispatch
 * returns; both exist precisely because that explicit call can be
 * forgotten, not because it stopped being the intended primary path.
 *
 * DELIBERATELY NARROW (#302's own "do not widen the tool family" instruction
 * — a patch operation must not become a general "edit any part of the
 * report" tool, mirroring why `comment_update` refuses to touch the report
 * note at all): the only things a patch may ever carry are `close` (a
 * boolean REQUEST to close the window — see the #349 section below) and the
 * six FLAT token-split fields — see `tools/lib/report-schema.cjs`'s
 * `validateDispatchPatch`/`applyDispatchPatch`, the same validate/apply
 * split `report-append-dispatch.cjs` already uses for its own entry shape.
 * This inputSchema's own `additionalProperties: false` documents that
 * narrowness, and `server.cjs` DOES enforce it — every "tools/call" request's
 * arguments are validated against the target tool's own `inputSchema`,
 * unconditionally, before its handler ever runs (#304 — see server.cjs's own
 * header; MR !331 review round 1 predates that fix, back when this really
 * was documentation only). `validateDispatchPatch` carries the identical
 * forbidden-key check (`role`/`kind`/`model`/`started`/`ended`/`seq`, or any
 * other stray property) as a SECOND line, reached only by a caller that
 * invokes it directly, bypassing this server entirely — the same
 * "reject unknown input keys" discipline `report-finalize.cjs`'s own
 * `fields`/`MINED_FIELDS` check already applies.
 *
 * WHY "started" STAYS PERMANENTLY UNCORRECTABLE, AND WHY "ended" IS NEVER
 * CALLER INPUT AT ALL (#349, superseding #337's decision record — read
 * together with `report-schema.cjs`'s own `nowIso()` header, which records
 * the fuller account): #322 seq 4 showed that "never touches started" plus
 * "started is whatever the caller says it is" together guarantee an error
 * that is both possible and permanent. #337 tried narrowing that by
 * cross-checking a caller-supplied `started`/`ended` against this server's
 * own clock and refusing only what it could prove impossible (in the
 * future) — but #349 measured, on this project's own reports, that a
 * wrong-but-plausible value (4-8 minutes off the tracker's own evidence)
 * still passed silently and permanently, because this tool never touches
 * `started` once appended. The fix #349 lands is narrower still, and
 * total, not a wider bound: `ended` is no longer caller input EITHER. A
 * patch may only ever REQUEST the window be closed (`close: true`); the
 * actual timestamp written is always this server's own `nowIso()`, read at
 * the moment the request is handled — the exact same discipline
 * `report-append-dispatch.cjs` now applies to `started`. `started` itself
 * stays permanently uncorrectable here (unchanged from #337): a live
 * record still should not be rewritten after the fact — once `ended` is
 * set, the pair starts being mined as a genuine duration, and revising
 * either side of it after that point corrupts exactly the measurement this
 * whole report schema exists to keep honest. The residual gap the #337
 * header used to name (a "started" wrong but still plausible slipping
 * through unfixed) is now CLOSED, not merely narrowed: since neither tool
 * ever accepts a caller-supplied "started"/"ended" any more, there is no
 * class of caller error left for this tool's own refusal-only stance to be
 * a partial defense against.
 *
 * WHY "ended", ONCE SET, ALSO STAYS PERMANENTLY UNCORRECTABLE (#337 rework —
 * MR !373 review round 1, thread 3, unchanged in spirit by #349): a SECOND
 * `report_patch_dispatch` call requesting `close: true` on an already-closed
 * `seq` is refused outright, naming the existing value — there is no
 * re-open/re-close path. A patch that touches only the token split (no
 * `close` key at all) is unaffected and still applies normally to an
 * already-closed entry, exactly as before.
 *
 * "closeDelayed" — READABLE AS UNRELIABLE, NEVER EDITABLE (#485, superseding
 * #484's narrower "outageDelayed", the Architect's own decision on that
 * Task, taken before dispatch). A late close inflates the honestly
 * server-stamped `ended` with the delay itself, not real work — an MCP
 * channel outage (measured live at up to ~25 minutes of downtime standing in
 * for ~4 minutes of actual work) is one cause; the orchestrator simply not
 * closing the window promptly because it was busy on a sibling Task is
 * another, with no visible channel problem at all and the identical
 * corruption on the report (measured on #484's OWN report: a 75-minute
 * window against a measured 151814 ms/~2.5-minute sub-session, channel
 * healthy throughout). #349's guarantee is NOT reopened to fix this: `ended`
 * still stays a value only this server's own clock ever writes. Instead, a
 * `close: true` call may ALSO carry `closeDelayed`, an object naming the
 * CAUSE (`cause`, one of `channel-outage`/`orchestrator-delay`/`other`) plus
 * a mandatory non-empty `reason`, persisted onto the entry so a consumer can
 * exclude that window from duration statistics instead of averaging a lie —
 * modeled explicitly on the same TWO existing shapes #484's narrower version
 * already used (`autoClosed`'s additive-and-optional-on-the-entry carrying,
 * a fact about HOW the window closed, never a duration itself; and
 * `tokensUnavailable`'s caller-asserted-reason-string carrying, #479 — never
 * inferred by this server, never silent), plus a third, `validateOutcome`'s
 * own `{value, ...}` shape for the closed-set `cause`. See
 * `tools/lib/report-schema.cjs`'s own `validateDispatchPatch` header for the
 * full decision record, including why it is accepted ONLY alongside
 * `close: true` in the same call, and `docs/decisions/task-close.md` for why
 * #484's narrower spelling did not survive contact.
 *
 * Architect-only — see report-open.cjs's header for the permission-matrix
 * reasoning; this tool sits in the exact same family as report_open/
 * report_append_dispatch/report_finalize.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  validateDispatchPatch,
  validateEndedNotBeforeStarted,
  applyDispatchPatch,
  nowIso,
  CLOSE_DELAYED_CAUSES,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');
// agent-core Task #602: every report-touching call also sweeps dispatches[]'s
// own all-null entries — see tools/lib/token-split-resolve.cjs's own header.
const { resolveTokenSplit } = require('./lib/token-split-resolve.cjs');

module.exports = {
  name: 'report_patch_dispatch',
  description:
    'Patches ONE already-appended dispatches[] entry, identified by its own "seq" — closing its window ' +
    'and/or merging in the measured token split. Never creates a new entry, and never touches ' +
    'role/kind/model/started/seq, which stay exactly as report_append_dispatch first recorded them live. ' +
    'The window is closed by passing "close: true" — this server stamps the actual "ended" timestamp ' +
    'itself, from its own clock, the instant this call is handled; "ended" is never accepted as caller ' +
    'input at all (#349). A "close: true" call may ALSO carry "closeDelayed", an object naming the CAUSE ' +
    `a close was late (${JSON.stringify(CLOSE_DELAYED_CAUSES)}) plus a mandatory non-empty "reason" ` +
    '(#485, superseding the narrower "outageDelayed" string) — never a timestamp, never accepted without ' +
    '"close: true" in the same call, and "started"/"ended" stay exactly as server-stamped either way: this ' +
    'marker makes the resulting window READABLE AS UNRELIABLE, it never makes it editable. Refuses an ' +
    'unknown seq, a patch carrying any key other than "close", "closeDelayed" or the six token-split fields ' +
    '(role/kind/model/started/ended/seq included — "ended" specifically, since it is never caller input any ' +
    'more), a patch that sets neither "close: true" nor a full token split, "closeDelayed" without "close: ' +
    'true" in the same call, a "closeDelayed" with an unrecognized "cause", a missing/blank "reason", or an ' +
    'unknown key inside "closeDelayed" itself, a partial token split, a tokens value that does not equal ' +
    'input+output+cache_read+cache_write, a cache_write_1h greater than cache_write, or "close: true" at ' +
    'all once the entry already carries a non-null "ended" (naming the existing value): a closed window is ' +
    'never reopened or moved by a later patch. "started" itself stays permanently uncorrectable — see this ' +
    'file\'s own header for why that is still coherent now that neither tool ever accepts a caller-supplied ' +
    'timestamp at all. Also SWEEPS every all-null dispatches[] entry on this report that has since become ' +
    'resolvable (agent-core Task #602), most usefully the entry this very call just closed. Resolved entries ' +
    'come back as "tokenSplitResolvedSeqs" ([] when none).',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      seq: { type: 'integer', description: "The dispatches[] entry's own seq, as returned by report_append_dispatch." },
      patch: {
        type: 'object',
        properties: {
          // #349: a REQUEST, never a timestamp — this server stamps "ended"
          // itself, from its own clock, only when this is exactly `true`.
          close: { type: 'boolean' },
          // #485 (superseding #484's plain "outageDelayed" string): a
          // caller-asserted claim about CIRCUMSTANCE (why THIS close is
          // delayed, and of what CAUSE), never a timestamp — accepted only
          // together with "close: true" in the same call. See this file's
          // own header.
          closeDelayed: {
            type: ['object', 'null'],
            properties: {
              cause: { type: 'string', enum: CLOSE_DELAYED_CAUSES },
              reason: { type: 'string' },
            },
            additionalProperties: false,
          },
          // Flat, directly on the patch — never nested under a `tokens`
          // sub-object — matching the persisted entry shape exactly. All six
          // absent/null together is accepted (a patch that only closes the
          // window); ALL six present together is the only other accepted
          // shape — never partial.
          input: { type: ['number', 'null'] },
          output: { type: ['number', 'null'] },
          cache_read: { type: ['number', 'null'] },
          cache_write: { type: ['number', 'null'] },
          cache_write_1h: { type: ['number', 'null'] },
          tokens: { type: ['number', 'null'] },
          // NOTE (#349): "ended" is deliberately ABSENT from this property
          // list — see this file's own header. Pass "close: true" instead.
        },
        additionalProperties: false,
      },
    },
    required: ['taskIid', 'seq', 'patch'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, seq, patch } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    if (!Number.isInteger(seq) || seq <= 0) {
      return errorResult('seq is required and must be a positive integer');
    }

    const validation = validateDispatchPatch(patch);
    if (!validation.ok) {
      return errorResult(`${validation.rule}: ${validation.reason} — ${JSON.stringify(validation)}`);
    }

    const notes = await listNotes(client, ctx.projectId, taskIid);
    const found = findReportNote(notes);
    if (!found) {
      return errorResult(`report-not-open: Task #${taskIid} carries no kekrop-task-report/1 comment yet — call report_open first`);
    }
    if (found.report.draft !== true) {
      return errorResult(
        `report-already-finalized: Task #${taskIid}'s report is already finalized (draft=false) — a finalized report is never patched`,
      );
    }

    const report = found.report;
    const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
    const index = dispatches.findIndex((d) => d.seq === seq);
    if (index === -1) {
      return errorResult(
        `dispatch-not-found: Task #${taskIid}'s report carries no dispatches[] entry with seq ${seq} — known seqs: ` +
          JSON.stringify(dispatches.map((d) => d.seq)),
      );
    }

    // #349: the timestamp this tool ever writes into "ended" — read ONCE,
    // from this server's own clock, only when a close was actually
    // requested. Never a caller-supplied value; see this file's own header.
    let endedToApply = null;
    if (patch.close === true) {
      // #337 rework (MR !373 review round 1, thread 3), unchanged in spirit
      // by #349: refuse a request to close a window that is ALREADY closed
      // — this file's own header states the principle ("once ended is
      // set... revising either side of it... corrupts exactly the
      // measurement"). Naming the existing value so a caller sees exactly
      // what would have been clobbered; there is no re-open/re-close path.
      const existingEnded = dispatches[index].ended;
      if (existingEnded !== null && existingEnded !== undefined) {
        return errorResult(
          `dispatch-window-already-closed: Task #${taskIid}'s dispatches[] entry seq ${seq} already has "ended" ` +
            `set (${JSON.stringify(existingEnded)}) — report_patch_dispatch never reopens or moves an already-` +
            'closed window; a closed "ended" stays exactly as first recorded, the same rule "started" is already held to',
        );
      }

      endedToApply = nowIso();

      // #337, kept as a guard (#349 scope item 2): refuse an "ended" earlier
      // than THIS entry's own "started" — unreachable through the supported
      // path now that both are always server-stamped by a monotonically
      // increasing clock, but kept as defense in depth for a misbehaving
      // host clock. See validateEndedNotBeforeStarted's own header.
      const orderResult = validateEndedNotBeforeStarted(dispatches[index].started, endedToApply);
      if (!orderResult.ok) {
        return errorResult(`${orderResult.rule}: ${orderResult.reason} — ${JSON.stringify(orderResult)}`);
      }
    }

    // Never mutate the existing array/entry in place before the write
    // succeeds — build the patched copy first, exactly like
    // report-append-dispatch.cjs never spreads the raw caller entry over
    // its own persisted shape.
    const patchedDispatches = dispatches.slice();
    patchedDispatches[index] = applyDispatchPatch(patchedDispatches[index], patch, endedToApply);
    report.dispatches = patchedDispatches;

    // agent-core Task #602: sweep every all-null dispatches[] entry that has
    // since become resolvable — most usefully the entry THIS call itself
    // just closed (patch.close: true), whose own window only just became
    // attributable. See tools/lib/token-split-resolve.cjs's own header.
    const tokenSplitSweep = resolveTokenSplit({ dispatches: report.dispatches, taskIid });
    report.dispatches = tokenSplitSweep.dispatches;

    // #486: the single validate-then-persist chokepoint.
    const persisted = await persistReport(client, ctx.projectId, taskIid, found.note.id, report);
    if (!persisted.ok) {
      return errorResult(`${persisted.rule}: ${persisted.reason} — ${JSON.stringify(persisted)}`);
    }
    return okResult({ noteId: found.note.id, report, tokenSplitResolvedSeqs: tokenSplitSweep.resolvedSeqs });
  }),
};
