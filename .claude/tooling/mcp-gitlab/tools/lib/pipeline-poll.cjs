// VENDORED from agent-core@v2.6.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/pipeline-poll.cjs — the ONE pipeline-polling primitive this
 * server is built from (agent-core Task #634, child of Issue #632).
 * Extracted from `tools/pipeline-wait.cjs` (Task #633), which measured the
 * harness's own hard per-"tools/call" wall-clock ceiling (~60s, no
 * `.mcp.json`/`MCP_TOOL_TIMEOUT` override on this project) and built the
 * clamp-to-deadline discipline this file now carries as the single source —
 * see `tools/pipeline-wait.cjs`'s own header for the full measurement and
 * the deadline-clamp rework (r2) that closed a real hole (a large
 * `pollIntervalSeconds` letting one sleep overshoot the deadline by nearly
 * its own length). THREE CALLERS NOW SHARE THIS FILE, NEVER A SECOND
 * IMPLEMENTATION OF ANY PART OF IT:
 *   - `tools/pipeline-wait.cjs` (the `pipeline_wait` tool) — a caller-facing
 *     wait where the wait IS the point, `timeoutSeconds`/`pollIntervalSeconds`
 *     both caller-settable, capped at MAX_TIMEOUT_SECONDS.
 *   - `tools/lib/merge-gate.cjs`'s `evaluatePipelineStatusLegWait` — the
 *     ordinary pipeline-status leg `mr_merge` (never `mr_merge_checks`) now
 *     waits on when the head pipeline is non-terminal, instead of refusing.
 *   - `tools/lib/merge-gate.cjs`'s `evaluateBarrierLeg`, when its own
 *     declared-barrier-job(s) are the ONLY thing still "running" — same
 *     ceiling, same clamp, so the two legs never disagree about what
 *     "still running" means (agent-core Task #634's own dispatch).
 *
 * THE DEADLINE IS ALWAYS AN ABSOLUTE TIMESTAMP (`deadlineMs`), NEVER A
 * DURATION RE-DERIVED PER CALLER. `pollWithDeadline()` takes `deadlineMs`
 * exactly as computed by its caller, once, and never recomputes it — this
 * is what lets `mr_merge` share ONE budget across two legs that might BOTH
 * need to wait in the same call (barrier, then the ordinary pipeline
 * status): each leg is handed the SAME `deadlineMs`, so a leg that already
 * spent most of the call's own wait budget leaves the next one a
 * genuinely smaller remainder, rather than each independently getting a
 * fresh allowance and the two summing past the harness's own ceiling —
 * exactly the "a wait that disagrees with the other wait is worse than
 * either" failure this Task's own dispatch named by name.
 */

'use strict';

const ctxLib = require('../../context.cjs');

// Measured harness ceiling (see this file's own header / tools/pipeline-wait.cjs
// for the measurement) — the single source every caller in this server reads
// rather than re-deriving.
const MAX_TIMEOUT_SECONDS = 55;
const DEFAULT_TIMEOUT_SECONDS = 45;
const DEFAULT_POLL_INTERVAL_SECONDS = 5;
const MIN_POLL_INTERVAL_SECONDS = 1;

const TERMINAL_SUCCESS = 'success';
const TERMINAL_NON_SUCCESS = new Set(['failed', 'canceled', 'skipped']);

/**
 * `mr_merge`'s own wait budget — deliberately NOT reachable from this
 * tool's wire `inputSchema` (there is no caller-facing argument anywhere
 * that can change it; `mr_merge` never gained a "skip the wait" argument,
 * on purpose — that argument is exactly the defect agent-core Task #634
 * exists to remove). Mutable ONLY so `tests/mcp-gitlab-merge.test.sh` can
 * shrink it before a case that deliberately drives a wait to its own
 * ceiling — a real GitLab instance never can, and no code path in this
 * server ever writes to it. `timeoutSeconds` sits comfortably under
 * MAX_TIMEOUT_SECONDS to leave headroom for `mr_merge`'s OTHER legs (the MR
 * fetch, the barrier job list, approval, the not-applicable-diff compare,
 * unresolved threads, closing keywords, the merge PUT itself) inside the
 * SAME "tools/call" — those are ordinary single-request GETs/PUTs against
 * this instance, sub-second each, but the margin is deliberate rather than
 * assumed.
 */
const MR_MERGE_WAIT_BUDGET = {
  timeoutSeconds: 40,
  pollIntervalSeconds: DEFAULT_POLL_INTERVAL_SECONDS,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The ONE poll loop. Calls `poll()` at least once; `poll()` resolves to
 * `{terminal, ...fields}` — whatever else it returns is threaded straight
 * back as `snapshot`, unread by this function. Returns once `poll()`
 * reports `terminal: true`, or once `deadlineMs` (an ABSOLUTE timestamp,
 * see this file's own header) is reached — in the timeout case, at or
 * after the deadline, never before: the loop always takes one more poll at
 * the deadline itself rather than skipping straight to a timeout with a
 * stale snapshot. Each sleep between polls is clamped to whatever time is
 * ACTUALLY left before `deadlineMs`
 * (`Math.min(pollIntervalSeconds * 1000, remainingMs)`) — never a fixed
 * `pollIntervalSeconds`-long sleep regardless of how close the deadline
 * already is (the rework r2 fix on #633, carried over unchanged): a caller
 * passing a `pollIntervalSeconds` far larger than the remaining budget can
 * never push this loop past its own deadline by more than one poll's own
 * round trip.
 */
async function pollWithDeadline({ deadlineMs, pollIntervalSeconds, poll }) {
  const startedAtMs = Date.now();
  let pollCount = 0;
  for (;;) {
    pollCount += 1;
    // eslint-disable-next-line no-await-in-loop -- polling is inherently sequential
    const snapshot = await poll();
    const nowMs = Date.now();
    const elapsedSeconds = Math.floor((nowMs - startedAtMs) / 1000);
    if (snapshot.terminal) {
      return { pollCount, elapsedSeconds, timedOut: false, snapshot };
    }
    const remainingMs = deadlineMs - nowMs;
    if (remainingMs <= 0) {
      return { pollCount, elapsedSeconds, timedOut: true, snapshot };
    }
    // eslint-disable-next-line no-await-in-loop -- the clamped, awaited delay this whole module exists to get right
    await sleep(Math.min(pollIntervalSeconds * 1000, remainingMs));
  }
}

/**
 * Resolves the head pipeline id off a GET merge_requests/:iid response body
 * — the SAME shape (and the SAME "null means no pipeline at all" reading of
 * GitLab's own "head_pipeline" field) tooling/pipeline-wait.sh's own
 * `resolve_head_pipeline_id` already applies; never re-derived independently.
 */
function resolveHeadPipelineId(mr) {
  if (!mr || mr.head_pipeline === null || mr.head_pipeline === undefined) return null;
  const id = mr.head_pipeline.id;
  return Number.isInteger(id) ? id : null;
}

/**
 * Waits for ONE pipeline to reach a terminal status, or until `deadlineMs`
 * (an ABSOLUTE timestamp — see this file's own header). Mirrors
 * `tooling/pipeline-wait.sh`'s own tested semantics: terminal statuses
 * `success`/`failed`/`canceled`/`skipped`; a `"timeout"` outcome is its own
 * distinct fact, never folded into `"non-success"` — "still not known" and
 * "known and bad" are different answers about the world.
 */
async function waitForPipelineTerminal({ client, projectId, pipelineId, deadlineMs, pollIntervalSeconds }) {
  const { pollCount, elapsedSeconds, timedOut, snapshot } = await pollWithDeadline({
    deadlineMs,
    pollIntervalSeconds,
    poll: async () => {
      const res = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/pipelines/${pipelineId}`) });
      const p = res.json || {};
      const status = p.status;
      const terminal = status === TERMINAL_SUCCESS || TERMINAL_NON_SUCCESS.has(status);
      return { terminal, status, webUrl: p.web_url };
    },
  });
  return {
    pipelineId,
    status: snapshot.status,
    outcome: timedOut ? 'timeout' : (snapshot.status === TERMINAL_SUCCESS ? 'success' : 'non-success'),
    elapsedSeconds,
    pollCount,
    webUrl: snapshot.webUrl,
  };
}

module.exports = {
  MAX_TIMEOUT_SECONDS,
  DEFAULT_TIMEOUT_SECONDS,
  DEFAULT_POLL_INTERVAL_SECONDS,
  MIN_POLL_INTERVAL_SECONDS,
  TERMINAL_SUCCESS,
  TERMINAL_NON_SUCCESS,
  MR_MERGE_WAIT_BUDGET,
  sleep,
  pollWithDeadline,
  resolveHeadPipelineId,
  waitForPipelineTerminal,
};
