// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/pipeline-wait.cjs — the "pipeline_wait" tool (agent-core Task #633,
 * child of Issue #632). A read-only, BLOCKING call that returns once one
 * pipeline reaches a terminal status, or once its own timeout elapses —
 * the MCP-tool sibling of the already-shipped, already-tested
 * `tooling/pipeline-wait.sh`. That script is NOT deleted, and NOT
 * refactored to share code with this module (its own `sh`/`curl` idiom has
 * nothing this `.cjs` tool can call into, and the two are read the same way
 * a Java implementation and its documentation are: independent artifacts
 * that must agree on behaviour, never on source) — see this Task's own
 * "Contract" section below for exactly which choices are mirrored, and
 * `docs/decisions/tooling-execution-contexts.md` /
 * `tooling/pipeline-wait.sh`'s own header for why the background-script
 * form still has a job this tool cannot do: a background process lets the
 * calling agent keep working while it waits (dispatching, filing, reading);
 * a tool call freezes the caller's whole turn until it returns. Where that
 * boundary falls — when an agent should reach for the script instead of
 * this tool — is Task #632's own decision, deliberately not pre-empted
 * here (this Task's own dispatch instruction: "do not write instruction
 * text about it" anywhere in `core/`).
 *
 * SCOPE — NOT THE `mr_merge` LOOP (settled after this tool's first review
 * round, rework r1; DONE, agent-core Task #634). `mr_merge` now waits on its
 * own pipeline-status leg AND its own declared-barrier-job leg internally
 * (never through this tool — see `tools/lib/merge-gate.cjs`'s
 * `evaluatePipelineStatusLegWait`/`evaluateBarrierLeg`), sharing this exact
 * module's `tools/lib/pipeline-poll.cjs` extraction rather than a second
 * implementation; a caller merging repeat-calls `mr_merge` between
 * attempts, never this tool — inserting `pipeline_wait` between two
 * `mr_merge` calls would be an extra tool per cycle for nothing. This tool
 * is for waiting on a pipeline when the wait is the point, not a step
 * toward a merge: a release branch's pipeline watched for findings, a tag
 * pipeline, someone else's pipeline, or any other pipeline nobody is about
 * to merge on the strength of. A reader deciding which tool to reach for in
 * a merge loop should reach for `mr_merge`/`mr_merge_checks`, not this one.
 *
 * WHY A CONSERVATIVE DEFAULT TIMEOUT, FAR BELOW THE SCRIPT'S OWN 900s.
 * This Task's own dispatch instruction asked for the harness's actual
 * maximum duration for one "tools/call" to be MEASURED, not assumed either
 * way, and for the tool's own default to follow from that measurement
 * rather than from a number that merely happened to work once. It was
 * measured as follows, from inside this dispatched sub-session (a
 * genuinely-restarted top-level session, which could exercise this tool
 * live through the approved MCP channel, was not available to this Coder —
 * `field-notes.md` §12's own restart trap: a tool this Task itself just
 * added is invisible to the ALREADY-RUNNING server process backing this
 * session, so this tool could not be invoked through that channel to
 * observe the harness's own client-side behaviour end to end):
 *
 *   Read directly off the installed `claude-code` CLI's own bundled source
 *   (`grep -a` against the installed `claude.exe`/`cli.js`, not a single
 *   observed call): the harness defines a per-"tools/call" hard wall-clock
 *   timeout, configurable two ways — the `MCP_TOOL_TIMEOUT` environment
 *   variable (process-wide), or a per-server `"timeout"` key inside
 *   `.mcp.json` itself (values below 1000ms ignored, falling through to
 *   `MCP_TOOL_TIMEOUT` or the built-in default) — and its own shipped
 *   description reads, verbatim: "Hard wall-clock limit per call; progress
 *   notifications do not extend it." The built-in default, when NEITHER
 *   override applies, is **60000ms (60 seconds)** — read directly off the
 *   fallback constant the timeout-resolving function returns when both the
 *   per-call/per-server value and `MCP_TOOL_TIMEOUT` are absent. This
 *   project's own committed `.mcp.json` sets no per-server `"timeout"` for
 *   any `mcp-gitlab-<role>` entry, so — absent an `MCP_TOOL_TIMEOUT`
 *   exported in whatever shell launched the session, a fact this dispatched
 *   sub-session cannot observe about its own top-level launch's
 *   environment — the operative ceiling for THIS project's registered
 *   servers, today, is that 60-second default.
 *
 *   This is a real, load-bearing, and hard ceiling, not a soft one a
 *   caller can quietly exceed: since progress notifications never extend
 *   it, a caller-supplied `timeoutSeconds` above the harness's own ceiling
 *   would not come back as this tool's own graceful `"timeout"` outcome —
 *   the client would abort the call first, before this tool's own response
 *   was ever read, handing the caller a bare transport failure instead of
 *   an answer it can act on. Rather than let a caller reach for a value
 *   that can never actually come back, this tool REFUSES any
 *   `timeoutSeconds` above `MAX_TIMEOUT_SECONDS` (55s — a 5-second margin
 *   below the measured 60s default, left for this call's own connection,
 *   JSON-RPC framing and GC overhead, never assumed to be exact), naming
 *   the measured ceiling and pointing at `tooling/pipeline-wait.sh` for any
 *   wait that genuinely needs longer.
 *
 *   `DEFAULT_TIMEOUT_SECONDS` (45s) sits a further 10s below that 55s cap —
 *   comfortable headroom for several genuine polls before this tool hands
 *   control back for a repeat call, but no longer load-bearing for
 *   correctness the way the 55s cap's own 5s margin is: see "THE DEADLINE
 *   IS CLAMPED, NEVER A FIXED SLEEP" immediately below for why a caller's
 *   own `pollIntervalSeconds` choice can no longer push a real call past
 *   its own requested `timeoutSeconds` by more than one status read,
 *   whatever that interval is. Raising the script's own 900s/20s defaults
 *   here would need a per-server `.mcp.json` "timeout" override (or an
 *   exported `MCP_TOOL_TIMEOUT`) this Task deliberately does not add —
 *   raising the harness's own ceiling for every blocking call on this
 *   project, not only this one, is an operational decision with a wider
 *   blast radius than this Task's own scope, and is named as a finding for
 *   the Architect rather than made silently here.
 *
 * THE DEADLINE IS CLAMPED, NEVER A FIXED SLEEP (Critical, rework r2 —
 * corrects a hole rework r1's own 45s-under-55s reasoning left open).
 * REWORK R1's OWN MISTAKE: it justified the 45s default purely in terms of
 * ITS OWN default `pollIntervalSeconds` (5s) — "up to ~50s worst case" —
 * but nothing in the code actually TIED the two arguments together.
 * `pollIntervalSeconds` had no upper bound of its own, and the poll loop
 * unconditionally slept the FULL requested interval before ever checking
 * the deadline again. A caller passing, say, `timeoutSeconds: 1,
 * pollIntervalSeconds: 60` — a legal combination under the schema as it
 * stood — would have the loop take its first (and only) poll, find the
 * pipeline non-terminal, and commit to a full 60-second sleep before ever
 * checking that its own 1-second deadline had long since passed: a real
 * call blocking roughly 60s, past the harness's own measured ~60s ceiling,
 * hard-aborted by the CLIENT with no graceful outcome at all — exactly the
 * failure mode this whole tool exists to make impossible (see "REPEAT-
 * CALLING IS THE NORMAL MODE" below).
 *
 * FIXED STRUCTURALLY, NOT WITH A SECOND VALIDATION RULE: the loop computes
 * a fixed `deadlineMs` once, before its first poll, and every sleep is
 * `Math.min(pollIntervalSeconds * 1000, remainingMs)` — clamped to
 * whatever time is ACTUALLY LEFT before that deadline, never a fixed
 * `pollIntervalSeconds * 1000` regardless of how close the deadline
 * already is. The loop therefore always takes one more poll (a genuine
 * status read, never skipped) at or after the deadline and returns the
 * graceful `"timeout"` outcome there, whatever `pollIntervalSeconds` was
 * requested — a real call can now exceed its own `timeoutSeconds` by at
 * most one status-read round trip (typically sub-second against this
 * instance), regardless of the interval. This is why `pollIntervalSeconds`
 * itself needs NO upper bound of its own (an alternative considered and
 * rejected: refusing any `timeoutSeconds + pollIntervalSeconds` combination
 * that could exceed the cap — a second validation rule, and a second thing
 * for a caller to get wrong, for a hole the clamp above closes structurally
 * instead) — the existing `MAX_TIMEOUT_SECONDS` cap on `timeoutSeconds`
 * alone is now sufficient: it already bounds the ONE remaining source of
 * overshoot (the final status read's own round trip), the same reasoning
 * its own 5s margin already carried before this rework, unchanged.
 * `tests/mcp-gitlab-misc.test.sh`'s own `pipeline_wait-large-poll-interval`
 * case pins exactly the Reviewer's own reproduced combination
 * (`timeoutSeconds: 1, pollIntervalSeconds: 60` against a pipeline that
 * never leaves "running"): a graceful `"timeout"` outcome at ~1s, never a
 * ~60s block — a fix with no case pinning this shape is one regression
 * away from returning.
 *
 * THE CONCURRENCY QUESTION — CONFIRMED BY AN ACTUAL OVERLAPPING CALL, NOT
 * BY RE-READING `server.cjs`. `server.cjs` dispatches every "tools/call"
 * from `rl.on('line', (line) => handleLine(registry, line))` — a
 * fire-and-forget call into an `async` function, never `await`ed at the
 * call site (`server.cjs`'s own header, "handleToolsCall is async ... ;
 * errors inside it are already turned into frames, never left to reject
 * here"). That is necessary but not sufficient for "a slow call does not
 * starve a fast sibling": Node's own event loop only yields back to
 * `readline`'s next `'line'` event at an actual `await` point inside the
 * slow handler — a handler that blocked SYNCHRONOUSLY (a tight loop, a
 * synchronous sleep) would still starve every other request despite never
 * being `await`ed at its own call site. This module's own poll loop
 * therefore `await`s a real `setTimeout`-backed delay between polls (never
 * a synchronous spin), and that property was confirmed empirically, not
 * merely designed for: this exact module (post-implementation) was
 * `require()`d directly by a hand-rolled JSON-RPC driver spawning a REAL
 * `tooling/mcp-gitlab/server.cjs` child process (bypassing Claude Code's
 * own MCP client entirely — the harness-side ceiling above is a separate,
 * already-settled question this reproduction does not need to touch), and
 * a `pipeline_wait` call left genuinely mid-poll (multiple seconds still to
 * go) overlapped with a concurrent `health` call on the SAME server
 * process; the `health` response returned before `pipeline_wait`'s own
 * final response did, proving the slow call's own `await`ed poll delays do
 * not block a concurrent sibling request on this server. See this Task's
 * own handoff for the exact reproduction and its output.
 *
 * REPEAT-CALLING IS THE NORMAL MODE, NOT AN ERROR PATH (settled after this
 * tool's first review round, rework r1 — read this before treating a
 * `"timeout"` outcome as a failure to escalate). The 60s harness ceiling
 * measured above is a VIRTUE here, not a limitation to work around: every
 * outcome this tool can produce — a terminal status returned early, a
 * graceful `"timeout"` at the tool's own default, or (only above
 * `MAX_TIMEOUT_SECONDS`) a harness-side abort this tool refuses to let a
 * caller reach at all — leaves the calling agent AWAKE and MID-TURN. There
 * is no outcome in which the session goes silent with nothing scheduled to
 * wake it, which is the exact incident (`tooling/pipeline-wait.sh`'s own
 * header, "the Architect reached a CI wait with nothing to wake it, and
 * stalled the run") this whole Task traces back to. Repeat-calling is
 * therefore the ordinary, expected way this tool is used for any pipeline
 * that outlives one call's own budget — the same two-phase shape
 * `mr_merge`'s own barrier-job leg already ships in this milestone (poll,
 * report where things stand, let the caller decide whether to call again),
 * not a fallback for when the "real" wait fails. Concretely: `outcome:
 * "timeout"` means "the pipeline is still running, here is its current
 * state, call again" — never "the wait failed". The timeout payload already
 * carries `pipelineId`, `status`, `elapsedSeconds`, `pollCount` and
 * `webUrl`, so a repeat call needs no separate `pipeline_get` in between —
 * pass the SAME `pipelineId` straight back in. `elapsedSeconds` across
 * repeat calls is also the caller's own cross-check for a pipeline that is
 * genuinely STUCK rather than merely slow (`field-notes.md` §9's own
 * "compare before calling it infrastructure" discipline, one level up): a
 * `pollCount`/`status` that never changes call after call, while
 * `elapsedSeconds` keeps climbing across calls, is a reason to look at the
 * pipeline directly or escalate — not a reason to keep calling forever with
 * no cross-check at all.
 *
 * CONTRACT — MIRRORS `tooling/pipeline-wait.sh`, NEVER A SECOND DIALECT
 * (read that script's own header before touching this file):
 *   - resolve the pipeline either by its numeric id (`pipelineId`) or as an
 *     MR's own head pipeline (`mrIid`, `GET .../merge_requests/:iid`, its
 *     "head_pipeline" field) — read ONCE, before the poll loop starts,
 *     never re-resolved mid-wait even if the MR's own head pipeline later
 *     changes underneath it. Refuses an MR carrying no head pipeline at
 *     all (`"head_pipeline": null`, GitLab's own explicit shape for that
 *     state, never an absent key).
 *   - exactly one of `pipelineId`/`mrIid` is required — refused up front,
 *     no network call at all, when neither or both are given.
 *   - returns on any of THREE terminal-for-waiting groups (agent-core Task
 *     #638, child of Issue #636, replaces the old two-group "success/
 *     failed" description — `tools/lib/pipeline-poll.cjs`'s own
 *     `classifyPipelineStatus()` is the single source): `success`;
 *     `failed`/`canceled`/`skipped` (outcome `"non-success"`); and
 *     `manual`/`blocked` (outcome `"awaiting-action"`, carrying the
 *     blocking job(s) in `waitingJobs` — a pipeline parked here has
 *     finished everything it will ever do on its own, so it is never
 *     waited on further, the same way a genuine success/failure is not).
 *     `scheduled`/`waiting_for_resource` are NOT terminal — waited on
 *     exactly like `running` for now, but visible via `statusGroup` on
 *     every outcome including `"timeout"`. TIMEOUT is its own distinct
 *     outcome, never collapsed into "failed" or "awaiting-action" — a
 *     different fact about the world ("still not known" vs. "known and
 *     bad" vs. "known and needs a deliberate act").
 *   - poll interval and total timeout are both caller-settable, with the
 *     tool's own defaults set from the harness-ceiling measurement above,
 *     never the script's own 900s/20s.
 *   - READ-ONLY, ABSOLUTELY: at most three GET requests per poll cycle (one
 *     optional MR resolve, one pipeline GET per poll, and one extra jobs
 *     GET only on the awaiting-action outcome, to name the blocking
 *     job(s)) — never a merge, a retry, a cancel, or any tracker mutation.
 *     Those stay their own tools with their own gates (`mr_merge`,
 *     `pipeline_retry`, ...).
 *
 * IMPLEMENTATION (agent-core Task #634): the poll loop itself — the
 * clamp-to-deadline discipline, the terminal-status set, the ceiling
 * constants, the timeout payload shape — now lives in
 * `tools/lib/pipeline-poll.cjs`, extracted from this file so `mr_merge`'s
 * own waiting legs can reuse it rather than write a second copy. This
 * module stays the thin, caller-facing wrapper: argument validation, MR
 * resolution, and handing the shared loop an already-computed absolute
 * deadline.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the
 * session's own environment, via ../context.cjs — never a "tools/call"
 * argument (#258, session identity, the same discipline every sibling tool
 * in this family already follows).
 */

'use strict';

const ctxLib = require('../context.cjs');
const pipelinePoll = require('./lib/pipeline-poll.cjs');

// See this file's own header, "WHY A CONSERVATIVE DEFAULT TIMEOUT", for the
// measurement these constants are derived from. Single source, agent-core
// Task #634: tools/lib/pipeline-poll.cjs — mr_merge's own pipeline-status
// and declared-barrier-job legs now read the SAME constants and the SAME
// clamp-to-deadline loop rather than a second implementation.
const MAX_TIMEOUT_SECONDS = pipelinePoll.MAX_TIMEOUT_SECONDS;
const DEFAULT_TIMEOUT_SECONDS = pipelinePoll.DEFAULT_TIMEOUT_SECONDS;
const DEFAULT_POLL_INTERVAL_SECONDS = pipelinePoll.DEFAULT_POLL_INTERVAL_SECONDS;
const MIN_POLL_INTERVAL_SECONDS = pipelinePoll.MIN_POLL_INTERVAL_SECONDS;

function refusal(reason, extra) {
  const payload = Object.assign({ error: reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: pipeline_wait refused: ${reason}\n${JSON.stringify(payload)}` }] };
}

function isPositiveInt(v) {
  return Number.isInteger(v) && v > 0;
}

module.exports = {
  name: 'pipeline_wait',
  description:
    'Waits for one pipeline to reach a terminal status — for a pipeline where the wait IS the point, not a ' +
    'step toward a merge (a release/tag pipeline, someone else\'s pipeline, CI findings on a branch you are ' +
    'not merging). NOT for the mr_merge loop: mr_merge itself waits on its own pipeline-status and declared-' +
    'barrier-jobs legs, so a caller merging repeat-calls mr_merge between attempts, never this tool — if you ' +
    'are about to merge, use mr_merge, not this wait. Resolves the pipeline ' +
    'either by numeric "pipelineId" or as one MR\'s own head pipeline ("mrIid" — read ONCE at the start, never ' +
    're-resolved mid-wait; refuses an MR carrying no head pipeline at all) — exactly one of the two is ' +
    'required. REPEAT-CALLING IS THE NORMAL MODE, not a fallback: every outcome — a terminal status, a ' +
    'graceful "timeout", or (only above this tool\'s own cap) a harness-side abort this tool refuses to let ' +
    'you reach — leaves you awake and mid-turn, never silently stalled. "outcome": "timeout" means the ' +
    'pipeline is genuinely still running (or "delayed" — see "statusGroup"), here is its current state, call ' +
    'again with the SAME pipelineId — never "the wait failed". A pipeline resting in GitLab\'s "manual" or ' +
    '"blocked" status (agent-core Task #638) is a DISTINCT, IMMEDIATE outcome, "awaiting-action" — never ' +
    'folded into "timeout": that pipeline has finished everything it will ever do on its own and needs a ' +
    'deliberate act, not more waiting; the result names the blocking job(s) in "waitingJobs" (null when that ' +
    'extra read failed). The returned pipelineId/status/statusGroup/elapsedSeconds/pollCount/webUrl are enough to decide ' +
    'whether to call again or escalate (a pollCount/status that never changes while elapsedSeconds keeps ' +
    'climbing across repeat calls is a pipeline that looks stuck, not merely slow) — no separate pipeline_get ' +
    'is needed between calls. Mirrors tooling/pipeline-wait.sh\'s own tested semantics — the SAME five-group ' +
    'classification (success; failed/canceled/skipped; awaiting-action: manual/blocked, terminal; delayed: ' +
    'scheduled/waiting_for_resource, still waited on; running: everything else) — rather ' +
    'than inventing a second dialect; that script still exists for a wait longer than this tool\'s own ' +
    'timeout ceiling can reach, or for an agent that wants to keep working while it waits. ' +
    `"timeoutSeconds" defaults to ${DEFAULT_TIMEOUT_SECONDS} and is refused above ${MAX_TIMEOUT_SECONDS} — a ` +
    'measured harness ceiling (a hard, non-extendable ~60-second default per-"tools/call" timeout this ' +
    'project\'s own .mcp.json does not override), documented in full in this module\'s own header; a longer ' +
    'wait needs tooling/pipeline-wait.sh instead. Each poll sleep is clamped to whatever time is actually left ' +
    'before the deadline, so a call can never outlive its own "timeoutSeconds" by more than one status read, ' +
    'whatever "pollIntervalSeconds" (default ' +
    `${DEFAULT_POLL_INTERVAL_SECONDS}) is requested — no upper bound of its own is needed. Never merges, ` +
    'retries, cancels, or mutates the tracker in any way.',
  inputSchema: {
    type: 'object',
    properties: {
      pipelineId: { type: 'integer', description: 'The pipeline to wait on, by numeric id. Mutually exclusive with "mrIid".' },
      mrIid: {
        type: 'integer',
        description:
          'Resolve the pipeline to wait on as that MR\'s OWN head pipeline (read ONCE, at the start, never ' +
          're-resolved mid-wait even if the MR\'s head pipeline later changes underneath it). Refuses if the MR ' +
          'carries no head pipeline at all. Mutually exclusive with "pipelineId".',
      },
      timeoutSeconds: {
        type: 'integer',
        description:
          `Total seconds this call may block before giving up. Defaults to ${DEFAULT_TIMEOUT_SECONDS}; refused ` +
          `above ${MAX_TIMEOUT_SECONDS} (this module's own header explains why: a value above the harness's own ` +
          'measured per-call ceiling would never come back as this tool\'s own graceful "timeout" outcome at all ' +
          '— the client aborts the call first). Use tooling/pipeline-wait.sh for a wait that genuinely needs longer.',
      },
      pollIntervalSeconds: {
        type: 'integer',
        description:
          `How often the pipeline is re-read while non-terminal. Defaults to ${DEFAULT_POLL_INTERVAL_SECONDS}. ` +
          'No upper bound of its own: each sleep is clamped to whatever time is actually left before ' +
          '"timeoutSeconds" own deadline, so a large value here can never push a call past its own requested ' +
          'timeout by more than one status read.',
      },
    },
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    const hasPipelineId = a.pipelineId !== undefined;
    const hasMrIid = a.mrIid !== undefined;
    if (hasPipelineId === hasMrIid) {
      return refusal('exactly one of "pipelineId" or "mrIid" is required.');
    }
    if (hasPipelineId && !isPositiveInt(a.pipelineId)) {
      return refusal('"pipelineId" must be a positive integer.');
    }
    if (hasMrIid && !isPositiveInt(a.mrIid)) {
      return refusal('"mrIid" must be a positive integer.');
    }

    const timeoutSeconds = a.timeoutSeconds !== undefined ? a.timeoutSeconds : DEFAULT_TIMEOUT_SECONDS;
    if (!isPositiveInt(timeoutSeconds)) {
      return refusal('"timeoutSeconds" must be a positive integer.');
    }
    if (timeoutSeconds > MAX_TIMEOUT_SECONDS) {
      return refusal(
        `"timeoutSeconds" (${timeoutSeconds}) exceeds this tool's own cap of ${MAX_TIMEOUT_SECONDS}s, set from the ` +
          'measured harness ceiling (this module\'s own header, "WHY A CONSERVATIVE DEFAULT TIMEOUT") — a value ' +
          'above that cap would never come back as a graceful "timeout" outcome; the client would abort the call ' +
          'first. Use tooling/pipeline-wait.sh for a wait that genuinely needs longer.',
        { maxTimeoutSeconds: MAX_TIMEOUT_SECONDS },
      );
    }

    const pollIntervalSeconds = a.pollIntervalSeconds !== undefined ? a.pollIntervalSeconds : DEFAULT_POLL_INTERVAL_SECONDS;
    if (!isPositiveInt(pollIntervalSeconds) || pollIntervalSeconds < MIN_POLL_INTERVAL_SECONDS) {
      return refusal(`"pollIntervalSeconds" must be a positive integer, at least ${MIN_POLL_INTERVAL_SECONDS}.`);
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      let pipelineId = a.pipelineId;
      if (hasMrIid) {
        const mrRes = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`) });
        const resolved = pipelinePoll.resolveHeadPipelineId(mrRes.json);
        if (resolved === null) {
          return ctxLib.refusedResult(`MR !${a.mrIid} has no head pipeline reported - nothing to wait on.`);
        }
        pipelineId = resolved;
      }

      // The deadline is computed HERE, once, from this call's own
      // caller-supplied timeoutSeconds — see tools/lib/pipeline-poll.cjs's
      // own header for why every caller of its poll loop always hands it an
      // already-computed absolute deadlineMs rather than a duration.
      const deadlineMs = Date.now() + timeoutSeconds * 1000;
      const waited = await pipelinePoll.waitForPipelineTerminal({ client, projectId, pipelineId, deadlineMs, pollIntervalSeconds });

      return ctxLib.textResult(Object.assign({}, waited, { timeoutSeconds, pollIntervalSeconds }));
    });
  },
};
