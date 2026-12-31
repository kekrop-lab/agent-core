// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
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
const { heartbeat, sleep } = require('../../call-context.cjs');
const { restPaginated } = require('../../gitlab.cjs');

// Measured harness ceiling (see this file's own header / tools/pipeline-wait.cjs
// for the measurement) — the single source every caller in this server reads
// rather than re-deriving.
const MAX_TIMEOUT_SECONDS = 55;
const DEFAULT_TIMEOUT_SECONDS = 45;
const DEFAULT_POLL_INTERVAL_SECONDS = 5;
const MIN_POLL_INTERVAL_SECONDS = 1;

/*
 * The ONE status classification (agent-core Task #638, child of Issue #636)
 * — replaces the old TERMINAL_SUCCESS/TERMINAL_NON_SUCCESS pair as the only
 * source of truth for "what does a GitLab pipeline status mean for a
 * caller deciding whether to keep waiting". Five groups, every GitLab
 * pipeline status (present or future/unknown) lands in exactly one:
 *   - "success"        — success.
 *   - "failed"         — failed, canceled, skipped.
 *   - "awaiting-action" — manual, blocked: TERMINAL for waiting purposes —
 *     the pipeline has finished everything it will ever do on its own and
 *     is parked awaiting a deliberate human act (playing a manual job,
 *     unblocking it). Waiting further on it is never correct — the poll
 *     loop below stops immediately, exactly like a genuine success/failure.
 *   - "delayed"        — scheduled, waiting_for_resource: NOT terminal — a
 *     caller still waits on these exactly like "running" for now, but the
 *     group is reported on every outcome so different handling can be
 *     added later in this one place, without touching every caller.
 *   - "running"        — every other status, INCLUDING an unrecognized
 *     future one — an unknown status must never be classified as terminal.
 *
 * Kept byte-for-byte in sync with `tooling/pipeline-wait.sh`'s own marker
 * line below (the bash script cannot `require()` this file, so it keeps its
 * own copy of the same lists) — mechanically cross-checked by
 * `tests/pipeline-wait.test.sh`, never merely asserted to match by comment
 * alone:
 * STATUS-GROUPS: success=success failed=failed,canceled,skipped awaiting-action=manual,blocked delayed=scheduled,waiting_for_resource
 */
const STATUS_GROUPS = {
  success: ['success'],
  failed: ['failed', 'canceled', 'skipped'],
  'awaiting-action': ['manual', 'blocked'],
  delayed: ['scheduled', 'waiting_for_resource'],
};

/** Classifies one GitLab pipeline status string into one of the five groups above. An unrecognized status is always "running" — never treated as terminal. */
function classifyPipelineStatus(status) {
  for (const group of Object.keys(STATUS_GROUPS)) {
    if (STATUS_GROUPS[group].indexOf(status) !== -1) return group;
  }
  return 'running';
}

// Kept for any caller still importing the old names directly — both are
// derived from the single classification above, never a second, drifting
// copy of the same two lists.
const TERMINAL_SUCCESS = 'success';
const TERMINAL_NON_SUCCESS = new Set(STATUS_GROUPS.failed);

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
async function pollWithDeadline({ deadlineMs, pollIntervalSeconds, poll, call, waitingFor }) {
  const startedAtMs = Date.now();
  let pollCount = 0;
  const waiting = () => `waiting for ${waitingFor} (${Math.floor((Date.now() - startedAtMs) / 1000)} s)`;
  // The heartbeat covers a slow read too, not only the delay between two reads (MCP-MR-56).
  const stopHeartbeat = call ? heartbeat(call, waiting) : () => {};
  try {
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
      if (call) call.progress(waiting());
      // eslint-disable-next-line no-await-in-loop -- the clamped, awaited delay this whole module exists to get right
      await sleep(Math.min(pollIntervalSeconds * 1000, remainingMs), call && call.signal);
    }
  } finally {
    stopHeartbeat();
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
 * Best-effort: lists a pipeline's own jobs and names the ones sitting in an
 * "awaiting-action" status (`manual`/`blocked`) — what a caller actually
 * needs to know to act ("play job X"), never merely "something is manual".
 * A read failure (network, permissions, an unparseable body) NEVER turns the
 * caller's own "awaiting-action" outcome into an error — it returns `null`
 * (distinct from `[]`, which means "read succeeded, nothing is actually
 * manual/blocked right now" — e.g. a race where the job was just played)
 * and the caller reports the outcome without a job list rather than
 * refusing outright (agent-core Task #638's own §2).
 */
async function fetchAwaitingActionJobs({ client, projectId, pipelineId }) {
  try {
    const jobs = await restPaginated(client, ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/jobs`));
    return (Array.isArray(jobs) ? jobs : [])
      .filter((j) => j && (j.status === 'manual' || j.status === 'blocked'))
      .map((j) => ({ name: j.name, id: j.id, status: j.status, webUrl: j.web_url }));
  } catch (err) {
    return null;
  }
}

/**
 * Waits for ONE pipeline to reach a terminal status, or until `deadlineMs`
 * (an ABSOLUTE timestamp — see this file's own header). Mirrors
 * `tooling/pipeline-wait.sh`'s own tested semantics via the SAME five-group
 * classification above: `success` -> outcome `"success"`; the `failed`
 * group -> outcome `"non-success"`; the `awaiting-action` group (`manual`/
 * `blocked`) -> outcome `"awaiting-action"`, TERMINAL for waiting purposes
 * (the loop stops immediately, never treated as "still running") and
 * carrying `waitingJobs` (see `fetchAwaitingActionJobs` above — `null` when
 * that extra read failed, an array otherwise); the `delayed` group
 * (`scheduled`/`waiting_for_resource`) is NOT terminal — waited on exactly
 * like `running` for now, but visible via `statusGroup`. A `"timeout"`
 * outcome is its own distinct fact, never folded into `"non-success"` —
 * "still not known" and "known and bad" are different answers about the
 * world — and, agent-core Task #638, ALSO carries `statusGroup` (so a
 * caller can see "timed out while delayed" vs. "timed out while running").
 */
async function waitForPipelineTerminal({ client, projectId, pipelineId, deadlineMs, pollIntervalSeconds, call }) {
  const { pollCount, elapsedSeconds, timedOut, snapshot } = await pollWithDeadline({
    deadlineMs,
    pollIntervalSeconds,
    call,
    waitingFor: `pipeline #${pipelineId}`,
    poll: async () => {
      const res = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/pipelines/${pipelineId}`) });
      const p = res.json || {};
      const status = p.status;
      const group = classifyPipelineStatus(status);
      const terminal = group === 'success' || group === 'failed' || group === 'awaiting-action';
      return { terminal, status, group, webUrl: p.web_url };
    },
  });

  let outcome;
  if (timedOut) {
    outcome = 'timeout';
  } else if (snapshot.group === 'success') {
    outcome = 'success';
  } else if (snapshot.group === 'failed') {
    outcome = 'non-success';
  } else {
    // snapshot.group === 'awaiting-action' — the only remaining terminal
    // group; 'delayed'/'running' never reach here with terminal:true.
    outcome = 'awaiting-action';
  }

  let waitingJobs = null;
  if (outcome === 'awaiting-action') {
    waitingJobs = await fetchAwaitingActionJobs({ client, projectId, pipelineId });
  }

  return {
    pipelineId,
    status: snapshot.status,
    statusGroup: snapshot.group,
    outcome,
    waitingJobs,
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
  STATUS_GROUPS,
  classifyPipelineStatus,
  MR_MERGE_WAIT_BUDGET,
  pollWithDeadline,
  resolveHeadPipelineId,
  fetchAwaitingActionJobs,
  waitForPipelineTerminal,
};
