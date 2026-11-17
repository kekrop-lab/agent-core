// VENDORED from agent-core@v2.35.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/merge-gate.cjs — the ONE evaluator behind both mr_merge and
 * mr_merge_checks (agent-core Task #630, child of Issue #628). Every leg
 * `mr_merge` refuses on lives here, as a small pure/async DECISION function
 * that takes already-resolved inputs and returns a plain
 * `{ok, rule, reason, extra...}` object — never a wire-shaped MCP tool
 * result, and never a second, independently-written copy of the same check.
 *
 * TWO CALLERS, NOT TWO IMPLEMENTATIONS. `tools/mr-merge.cjs` orchestrates
 * these functions in the SAME order and with the SAME short-circuit-on-
 * first-failure control flow it always had (state, pipeline-exists, barrier,
 * pipeline-status, approval, not-applicable-diff, unresolved-threads,
 * closing-keyword, sha) and converts the first failing result into its own
 * wire refusal — byte for byte unchanged from before this extraction, and
 * asserted by tests/mcp-gitlab-merge.test.sh, which this Task's own Done-when
 * requires to keep passing UNTOUCHED. `tools/mr-merge-checks.cjs` calls the
 * identical functions but evaluates every leg regardless of an earlier
 * failure (never mutating anything — see the barrier leg's own `dryRun`
 * below) and renders the full list. Neither caller re-derives what makes a
 * leg pass or fail; both read that off this file alone.
 *
 * WHY NOT ONE SINGLE "evaluate everything" FUNCTION. An earlier draft of this
 * module tried to fold the two callers' orchestration into one shared
 * control-flow function too, keyed on a "gate vs. dry-run" mode flag. It was
 * abandoned: mr_merge's own control flow is genuinely different from
 * mr_merge_checks's (stop at the first failure vs. evaluate everything;
 * fetch only what is needed to reach that first failure vs. fetch everything
 * needed for a full report) and forcing both through one function replaced a
 * simple, auditable "same functions, different callers" seam with a harder-
 * to-read branch-on-mode function whose two paths would have been just as
 * easy to let silently diverge as two separate files would. The invariant
 * this Task actually needs — "a leg that fails in the evaluator must fail
 * identically through both callers" — is enforced by BOTH callers reading
 * the SAME decision functions below, not by forcing them through the same
 * call graph.
 *
 * MUTATION SCOPE. Every function here is read-only EXCEPT `evaluateBarrierLeg`
 * when called with `dryRun: false` (mr_merge's own gate path) — it plays a
 * still-unplayed declared barrier job and posts an MR thread naming a failed
 * one, exactly as `tools/mr-merge.cjs` always did before this extraction (see
 * its own header for the full barrier design). Called with `dryRun: true`
 * (mr_merge_checks's own path), it does neither: it reports the SAME bucketed
 * state a real call would reach, without ever calling `POST .../jobs/:id/play`
 * or `POST .../discussions`. This is the one place read-only-ness is not
 * automatic from the function shape alone — read this file's own barrier
 * section before changing it. Task #630 rework round 1: `evaluateBarrierLeg`
 * asserts `dryRun` is an explicit boolean and THROWS otherwise, rather than
 * defaulting a missing/malformed value toward either branch — see that
 * function's own doc comment for why a boundary gating a mutation must fail
 * CLOSED and say so, never silently.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const { restPaginated } = require('../../gitlab.cjs');
const { fetchAllPages, countUnresolvedDiscussions, checkClosingKeywordsInCommits } = require('./mr-support.cjs');
const { checkClosingKeywords } = require('./closing-keywords.cjs');
const policy = require('../../policy.cjs');
const pipelinePoll = require('./pipeline-poll.cjs');
const docFirst = require('./doc-first-gate.cjs');

const SHA_RE = /^[0-9a-f]{40}$/i;

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function fail(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

/** Same shape as fail(), but `ok:true` — the leg genuinely does not apply to this MR/project (never collapsed into "pass" or "fail"; see mr-merge-checks.cjs's own three-state rendering). */
function notApplicable(rule, reason, extra) {
  return Object.assign({ ok: true, rule, notApplicable: true, reason }, extra || {});
}

// ---------------------------------------------------------------------------
// leg: MR must still be open
// ---------------------------------------------------------------------------

function evaluateMrStateLeg(mr, mrIid) {
  if (mr.state !== 'opened') {
    return fail('mr-state', `MR !${mrIid} is not open (state: "${mr.state}") — nothing to merge.`);
  }
  return ok('mr-state');
}

// ---------------------------------------------------------------------------
// leg: covered pipelines — TWO checks, both rule "pipeline" (mr-merge.cjs's own
// original shape): does a pipeline of the MR head sha exist at all
// (resolveCoveredPipelines below; must run BEFORE the barrier leg, which needs
// a real pipeline id to list jobs against), and, separately, is each of them
// "success" (must run AFTER the barrier leg — see #624's own header comment on
// why that ordering is required: an unplayed manual barrier job holds the
// aggregate status at "manual").
// ---------------------------------------------------------------------------

/*
 * COVERED PIPELINES (#949, child of Issue #946). The pipeline leg does not
 * read the MR head pipeline alone: a consumer whose layer job carries
 * `rules: if $CI_PIPELINE_SOURCE == "merge_request_event"` gets a one-job MR
 * pipeline as head pipeline while every job without `rules:` runs only in the
 * branch (`push`) pipeline of the same commit, so a green head pipeline can
 * hide a running or red branch pipeline. The covered set is the head pipeline
 * plus the NEWEST `push` pipeline on the source branch whose sha equals the
 * MR's head sha (counted once when the head pipeline is itself that
 * pipeline). A pipeline of any other sha is never covered, the MR head
 * pipeline included (#980, child of Issue #976): right after a push GitLab has
 * not yet created the pipeline of the new head sha, and the head pipeline then
 * still belongs to the previous commit - passing the leg on it would green-light
 * a commit no pipeline has judged. No push pipeline for the sha -> the covered
 * set is the head pipeline alone (when it is of that sha); neither -> the set is
 * EMPTY, which is not a pass: mr_merge waits for one to appear
 * (`waitForCoveredPipelines`), mr_merge_checks reports the leg failed. A covered
 * entry is the normalized `{ id, status, kind: 'head'|'branch', webUrl }`.
 */

// Every covered pipeline is of the MR head sha by construction, so `sha` is carried
// on it: a refusal names the head sha without every caller threading it through.
function normalizePipeline(raw, kind, sha) {
  return { id: raw.id, status: raw.status, kind, sha: sha || raw.sha || null, webUrl: raw.web_url || raw.webUrl || null };
}

/**
 * A `skipped` pipeline of the head sha means "not run" only while NO non-skipped
 * pipeline of that sha exists (MCP-MR-47). Once one does (e.g. the MR pipeline
 * started by mr_pipeline_create after a ci.skip push), every skipped one — push
 * or merge-request source, which can never change — judges nothing and is
 * dropped from the covered set; the normal rules then apply to the rest.
 * All skipped (or empty): the set is returned unchanged.
 */
function dropSkippedWhenRun(covered) {
  return covered.some((p) => p.status !== 'skipped') ? covered.filter((p) => p.status !== 'skipped') : covered;
}

function pipelineLabel(pipeline) {
  return pipeline && pipeline.kind === 'branch' ? 'branch pipeline' : 'head pipeline';
}

function urlSuffix(pipeline) {
  return pipeline && pipeline.webUrl ? ` (${pipeline.webUrl})` : '';
}

/** The fields every refusal on a covered pipeline carries, so the caller can name id, URL and which pipeline it is. */
function pipelineExtra(pipeline, status) {
  return { pipelineId: pipeline.id, status, pipelineKind: pipeline.kind || 'head', webUrl: pipeline.webUrl || null };
}

/** The reason shared by the dry run and the post-wait refusal: names the head sha that has no pipeline. */
function noCoveredPipelineReason(mrIid, headSha) {
  return `MR !${mrIid} has no pipeline for its head sha ${headSha} yet (its head pipeline, if any, belongs to another commit) — ` +
    'GitLab has not created it, so there is nothing to confirm green';
}

/**
 * Resolves the covered pipelines of one MR. Read-only. `ok:true` with an EMPTY
 * `covered` means no pipeline of the head sha exists yet (callers decide: wait
 * or report). An API failure reading the branch pipelines REFUSES (rule
 * `"pipeline"`) rather than passing: an unreadable branch pipeline is not a
 * green one. `mr` is the MR resource; its `head_pipeline` may be null.
 */
async function resolveCoveredPipelines({ client, projectId, mr, mrIid }) {
  const headPipeline = mr.head_pipeline && typeof mr.head_pipeline === 'object' ? mr.head_pipeline : null;
  const headSha = typeof mr.sha === 'string' && mr.sha !== '' ? mr.sha : null;
  const branch = typeof mr.source_branch === 'string' && mr.source_branch !== '' ? mr.source_branch : null;
  // Without a head sha nothing can be matched to it; the sha leg refuses such
  // an MR on its own, but the pipeline leg must not pass on it meanwhile.
  if (!headSha) {
    return fail('pipeline', `MR !${mrIid} reports no head sha — cannot tell which pipelines cover it.`);
  }
  // A head pipeline of another sha is not covered: it can neither pass nor block.
  const head = headPipeline && headPipeline.sha === headSha ? normalizePipeline(headPipeline, 'head', headSha) : null;
  if (!branch) return ok('pipeline', { covered: head ? [head] : [] });

  let listed;
  try {
    const res = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, '/pipelines'),
      query: { ref: branch, sha: headSha, source: 'push', order_by: 'id', sort: 'desc', per_page: 100 },
    });
    listed = res.json;
  } catch (err) {
    return fail(
      'pipeline',
      `could not read the branch pipelines of MR !${mrIid}'s source branch "${branch}" at ${headSha}: ${err.message} — ` +
        'refusing rather than treating an unreadable branch pipeline as green.',
      { headSha, pipelineKind: 'branch' },
    );
  }
  if (!Array.isArray(listed)) {
    return fail(
      'pipeline',
      `the branch pipelines of MR !${mrIid}'s source branch "${branch}" came back in an unexpected shape (not a list) — ` +
        'refusing rather than treating them as green.',
      { headSha, pipelineKind: 'branch' },
    );
  }
  // Filtered again here whatever the query asked for: the leg's correctness
  // must not rest on the server honouring every filter.
  let newest = null;
  for (const p of listed) {
    if (!p || typeof p !== 'object' || !Number.isInteger(p.id)) continue;
    if (p.sha !== headSha || p.source !== 'push') continue;
    if (!newest || p.id > newest.id) newest = p;
  }
  if (!newest) return ok('pipeline', { covered: head ? [head] : [] });
  if (head && newest.id === head.id) return ok('pipeline', { covered: [head] });
  const branchPipeline = normalizePipeline(newest, 'branch', headSha);
  return ok('pipeline', { covered: dropSkippedWhenRun(head ? [head, branchPipeline] : [branchPipeline]) });
}

/**
 * Grace period (#1081, MCP-MR-47) for a just-pushed head that has no pipeline
 * yet. Measured on this GitLab CE (a `git push -o ci.skip` and a normal push
 * alike): the push pipeline row exists within ~0 s of the push and the
 * merge-request pipeline row within ~4 s. 120 s is about thirty times that:
 * generous for a loaded host, short enough that a head which will never get a
 * pipeline is refused with a next step within three repeat calls of mr_merge
 * (one call waits MR_MERGE_WAIT_BUDGET, 40 s).
 */
const NO_PIPELINE_GRACE_SECONDS = 120;

/**
 * When the MR's current head sha was pushed, from the MR's own version list
 * (`GET .../merge_requests/:iid/versions`: one entry per push, newest first,
 * `head_commit_sha` + `created_at`): the PUSH time, not the commit's author
 * date, which can be hours older than the push of a rebased or amended head.
 * Returns epoch ms, or `null` when it cannot be established (the read failed,
 * no version carries the sha, the date is unparsable). `null` is read as
 * "still within the grace period": the gate then keeps waiting exactly as it
 * did before this rule (never refusing early on a guess); the wait stays
 * bounded by the call's own budget.
 */
async function readHeadPushedAtMs({ client, mrPath, headSha }) {
  let versions;
  try {
    versions = (await client.rest({ method: 'GET', path: `${mrPath}/versions` })).json;
  } catch (err) {
    return null;
  }
  if (!Array.isArray(versions)) return null;
  const entry = versions.find((v) => v && v.head_commit_sha === headSha);
  const ms = entry && typeof entry.created_at === 'string' ? Date.parse(entry.created_at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/** Where a head with no pipeline stands against the grace period; `pastGrace` only when the push time is known. */
function headGraceState(pushedAtMs, nowMs) {
  if (pushedAtMs === null || pushedAtMs === undefined) return { pastGrace: false, ageSeconds: null };
  const ageSeconds = Math.max(0, Math.round(((nowMs === undefined ? Date.now() : nowMs) - pushedAtMs) / 1000));
  return { pastGrace: ageSeconds > NO_PIPELINE_GRACE_SECONDS, ageSeconds };
}

/** The next step every pipeline-not-run refusal names (MCP-MR-48). */
function startPipelineNextStep(mrIid) {
  return 'Waiting cannot fix this. Next step: the Architect starts a merge-request pipeline with mr_pipeline_create ' +
    `{"mrIid": ${mrIid}}, waits for it, then repeats mr_merge.`;
}

/** Rule "pipeline-not-run": the head sha has a `skipped` pipeline (e.g. a `ci.skip` push). */
function skippedFail(mrIid, pipeline, headSha) {
  const sha = headSha || pipeline.sha || null;
  return fail(
    'pipeline-not-run',
    `MR !${mrIid}'s ${pipelineLabel(pipeline)} #${pipeline.id} for head sha ${sha} is "skipped"${urlSuffix(pipeline)}: ` +
      `no job ever ran for this head. ${startPipelineNextStep(mrIid)}`,
    Object.assign(pipelineExtra(pipeline, 'skipped'), { headSha: sha }),
  );
}

/** Rule "pipeline-not-run": no pipeline for the head sha although the grace period has passed. */
function noPipelinePastGraceFail(mrIid, headSha, grace) {
  return fail(
    'pipeline-not-run',
    `MR !${mrIid} has no pipeline for its head sha ${headSha}, ${grace.ageSeconds}s after the push (grace period ` +
      `${NO_PIPELINE_GRACE_SECONDS}s): GitLab created none. ${startPipelineNextStep(mrIid)}`,
    { headSha, ageSeconds: grace.ageSeconds, graceSeconds: NO_PIPELINE_GRACE_SECONDS },
  );
}

/**
 * A `skipped` covered pipeline refuses as "pipeline-not-run" (the first one,
 * head pipeline first); `ok` otherwise. Pure and read-free, so mr_merge can run
 * it before the barrier leg, which would otherwise misread a skipped pipeline
 * as one whose declared jobs were never created.
 */
function evaluateSkippedCoveredLeg(covered, mrIid, headSha) {
  const skipped = covered.find((p) => p && p.status === 'skipped');
  return skipped ? skippedFail(mrIid, skipped, headSha) : ok('pipeline');
}

/**
 * The dry run's reading of an empty covered set (mr_merge_checks never waits):
 * the leg does not pass, and the reason names the head sha without a pipeline.
 * A `grace` (from headGraceState) past the grace period turns it into the
 * dedicated "pipeline-not-run" refusal with its next step (MCP-MR-47).
 */
function evaluateNoCoveredPipelineLeg(mr, mrIid, grace) {
  if (grace && grace.pastGrace) return noPipelinePastGraceFail(mrIid, mr.sha, grace);
  return fail('pipeline', `${noCoveredPipelineReason(mrIid, mr.sha)}.`, { headSha: mr.sha });
}

/**
 * mr_merge's wait for the first covered pipeline to appear (#980): re-reads the
 * MR and re-resolves the covered set on the SAME poll loop and the ONE
 * call-wide `deadlineMs` the running-pipeline wait uses. The sha stays the one
 * `mr_merge` started with (only `head_pipeline` is refreshed): the merge PUT
 * carries that sha, so a push during the wait cannot slip an unjudged commit in.
 * Ends `ok` with `covered`, a `fail` of the resolution itself, or — the budget
 * spent with nothing created — `fail` rule `"pipeline-running"` (retryable,
 * "call mr_merge again"), naming the head sha.
 */
async function waitForCoveredPipelines({ client, projectId, mr, mrIid, mrPath, deadlineMs, pollIntervalSeconds, pushedAtMs }) {
  const polled = await pipelinePoll.pollWithDeadline({
    deadlineMs,
    pollIntervalSeconds,
    async poll() {
      let fresh;
      try {
        fresh = (await client.rest({ method: 'GET', path: mrPath })).json;
      } catch (err) {
        return { terminal: true, result: fail('pipeline', `could not re-read MR !${mrIid} while waiting for the pipeline of ${mr.sha}: ${err.message}`) };
      }
      const result = await resolveCoveredPipelines({
        client, projectId, mr: Object.assign({}, mr, { head_pipeline: fresh && fresh.head_pipeline }), mrIid,
      });
      return { terminal: !result.ok || result.covered.length > 0, result };
    },
  });
  if (polled.snapshot.result.ok && polled.snapshot.result.covered.length === 0) {
    // The wait itself may have carried the head past the grace period.
    const grace = headGraceState(pushedAtMs);
    if (grace.pastGrace) return noPipelinePastGraceFail(mrIid, mr.sha, grace);
    return fail(
      'pipeline-running',
      `${noCoveredPipelineReason(mrIid, mr.sha)} after waiting ${polled.elapsedSeconds}s (${polled.pollCount} poll(s)) — ` +
        'not a failure; call mr_merge again. If this repeats across calls, check that CI creates a pipeline for ' +
        'this sha (the MR\'s head pipeline must carry its sha, and the project\'s CI rules may never create one).',
      { headSha: mr.sha, elapsedSeconds: polled.elapsedSeconds, pollCount: polled.pollCount },
    );
  }
  return polled.snapshot.result;
}

/**
 * ONE shared refusal shape for the `awaiting-action` group (`manual`/
 * `blocked`, agent-core Task #638, child of Issue #636) — built by BOTH the
 * plain and the waiting pipeline-status legs below, never a second,
 * independently-worded copy. Rule `"pipeline-awaiting-action"` — deliberately
 * DISTINCT from both `"pipeline"` (terminal failure) and `"pipeline-running"`
 * (still genuinely running/delayed, "call again"): a pipeline parked here has
 * finished everything it will ever do on its own, so "call again" is the
 * wrong answer, and it is not a failure either. `waitingJobs` is `null` when
 * the extra jobs read failed or could not be attempted — the reason text
 * degrades gracefully rather than claiming a job list it does not have.
 */
function awaitingActionFail(mrIid, pipeline, status, waitingJobs) {
  const jobsText =
    Array.isArray(waitingJobs) && waitingJobs.length > 0
      ? `job(s) ${waitingJobs.map((j) => JSON.stringify(j.name)).join(', ')}`
      : 'one or more jobs (could not be enumerated)';
  return fail(
    'pipeline-awaiting-action',
    `MR !${mrIid}'s ${pipelineLabel(pipeline)} #${pipeline.id} is "${status}"${urlSuffix(pipeline)} — awaiting a deliberate ` +
      `action, not "still running": play the blocking ${jobsText}, or declare them in this project's own barrier.jobs ` +
      'config, before calling mr_merge again.',
    Object.assign(pipelineExtra(pipeline, status), { waitingJobs }),
  );
}

function notSuccessFail(mrIid, pipeline, status) {
  if (status === 'skipped') return skippedFail(mrIid, pipeline);
  return fail(
    'pipeline',
    `MR !${mrIid}'s ${pipelineLabel(pipeline)} #${pipeline.id} status is "${status}", not "success"${urlSuffix(pipeline)}.`,
    pipelineExtra(pipeline, status),
  );
}

/**
 * `mr_merge_checks`'s OWN plain/synchronous sibling of the ordinary pipeline
 * leg — never waits (agent-core Task #634's own §5), but DOES make one
 * extra read (agent-core Task #638) when the pipeline is sitting in the
 * `awaiting-action` group (`manual`/`blocked`): the same job list the
 * waiting variant below fetches, so a dry run reports the SAME blocking
 * job(s) a real `mr_merge` call would refuse on, never merely "manual".
 * Judges ONE pipeline; `evaluateCoveredPipelinesLeg` applies it to each.
 */
async function evaluatePipelineStatusLeg({ client, projectId, pipeline, mrIid }) {
  const status = pipeline.status;
  const group = pipelinePoll.classifyPipelineStatus(status);
  if (group === 'success') {
    return ok('pipeline', { pipelineId: pipeline.id, status });
  }
  if (group === 'awaiting-action') {
    const waitingJobs = await pipelinePoll.fetchAwaitingActionJobs({ client, projectId, pipelineId: pipeline.id });
    return awaitingActionFail(mrIid, pipeline, status, waitingJobs);
  }
  return notSuccessFail(mrIid, pipeline, status);
}

/**
 * The pipeline leg over every covered pipeline, head first: the leg passes
 * only when each is `success`, and the first one that is not decides the
 * refusal. Never waits (the dry run's path).
 */
async function evaluateCoveredPipelinesLeg({ client, projectId, covered, mrIid }) {
  for (const pipeline of covered) {
    // eslint-disable-next-line no-await-in-loop -- at most two pipelines, judged in order.
    const result = await evaluatePipelineStatusLeg({ client, projectId, pipeline, mrIid });
    if (!result.ok) return result;
  }
  return ok('pipeline', {
    pipelineId: covered[0].id,
    status: covered[0].status,
    coveredPipelines: covered.map((p) => ({ id: p.id, status: p.status, kind: p.kind, webUrl: p.webUrl })),
  });
}

/**
 * WAITING variant of the leg above — `mr_merge`'s OWN caller (agent-core
 * Task #634), never `mr_merge_checks`'s (that dry run keeps calling the
 * plain synchronous `evaluatePipelineStatusLeg` above, unchanged, so it
 * never blocks). A pipeline in a NON-TERMINAL status (`created`,
 * `waiting_for_resource`, `preparing`, `pending`, `running`, `scheduled` —
 * i.e. anything that is neither `success` nor one of
 * `pipelinePoll.TERMINAL_NON_SUCCESS`) is no longer refused on sight: this
 * function WAITS, via the SAME shared poll loop `pipeline_wait`'s own tool
 * uses (`tools/lib/pipeline-poll.cjs` — never a second implementation),
 * until the pipeline reaches a terminal status or `deadlineMs` (an
 * ABSOLUTE timestamp, computed ONCE by `mr-merge.cjs` and shared with the
 * declared-barrier-jobs leg below, so the two legs draw on one call-wide
 * budget rather than each getting a fresh allowance).
 *
 * FOUR OUTCOMES now (agent-core Task #638 adds the third, never collapsed
 * into the second or the fourth): terminal `success` -> `ok`; terminal,
 * genuinely `failed`/`canceled`/`skipped` -> `fail` with rule `"pipeline"`,
 * the same shape `evaluatePipelineStatusLeg` above produces (a repeat call
 * against a genuinely failed pipeline must refuse exactly as it always
 * has); terminal-for-waiting but
 * `manual`/`blocked` (the `awaiting-action` group) -> `fail` with the SAME
 * DISTINCT rule `"pipeline-awaiting-action"` `evaluatePipelineStatusLeg`
 * produces, via the shared `awaitingActionFail()` above — never
 * `"pipeline-running"`, since a pipeline parked here will never move on its
 * own; the call's own ceiling reached while still genuinely non-terminal
 * (`running`/`delayed`) -> `fail` with rule `"pipeline-running"`, carrying
 * `elapsedSeconds`/`pollCount`/`webUrl`/`statusGroup` alongside
 * `pipelineId`/`status` — "still running, here is the state, call
 * `mr_merge` again", never "the wait failed" and never confused with the
 * `awaiting-action` refusal above (that one is immediate, never a timeout).
 */
async function evaluatePipelineStatusLegWait({ client, projectId, pipeline, mrIid, deadlineMs, pollIntervalSeconds }) {
  const status = pipeline.status;
  const group = pipelinePoll.classifyPipelineStatus(status);
  if (group === 'success') {
    return ok('pipeline', { pipelineId: pipeline.id, status });
  }
  if (group === 'failed') {
    return notSuccessFail(mrIid, pipeline, status);
  }
  if (group === 'awaiting-action') {
    const waitingJobs = await pipelinePoll.fetchAwaitingActionJobs({ client, projectId, pipelineId: pipeline.id });
    return awaitingActionFail(mrIid, pipeline, status, waitingJobs);
  }

  const waited = await pipelinePoll.waitForPipelineTerminal({
    client, projectId, pipelineId: pipeline.id, deadlineMs, pollIntervalSeconds,
  });
  // The polled resource names its own URL; keep the listed one when it omits it.
  const polled = Object.assign({}, pipeline, { id: waited.pipelineId, webUrl: waited.webUrl || pipeline.webUrl || null });

  if (waited.outcome === 'success') {
    return ok('pipeline', { pipelineId: waited.pipelineId, status: waited.status });
  }
  if (waited.outcome === 'non-success') {
    return notSuccessFail(mrIid, polled, waited.status);
  }
  if (waited.outcome === 'awaiting-action') {
    return awaitingActionFail(mrIid, polled, waited.status, waited.waitingJobs);
  }
  // waited.outcome === 'timeout' — not a failure, not yet a pass.
  return fail(
    'pipeline-running',
    `MR !${mrIid}'s ${pipelineLabel(pipeline)} #${waited.pipelineId} is still "${waited.status}" after waiting ` +
      `${waited.elapsedSeconds}s (${waited.pollCount} poll(s)) — not finished yet, not a failure; call mr_merge again.`,
    {
      pipelineId: waited.pipelineId,
      status: waited.status,
      pipelineKind: pipeline.kind || 'head',
      statusGroup: waited.statusGroup,
      elapsedSeconds: waited.elapsedSeconds,
      pollCount: waited.pollCount,
      webUrl: waited.webUrl,
    },
  );
}

/**
 * The waiting pipeline leg over every covered pipeline, head first, on the
 * ONE call-wide `deadlineMs` (a wait on the head pipeline leaves the branch
 * pipeline only the remainder). The first covered pipeline that does not end
 * `success` decides the refusal.
 */
async function evaluateCoveredPipelinesLegWait({ client, projectId, covered, mrIid, deadlineMs, pollIntervalSeconds }) {
  for (const pipeline of covered) {
    // eslint-disable-next-line no-await-in-loop -- sequential on purpose: one shared wait budget.
    const result = await evaluatePipelineStatusLegWait({ client, projectId, pipeline, mrIid, deadlineMs, pollIntervalSeconds });
    if (!result.ok) return result;
  }
  return ok('pipeline', {
    pipelineId: covered[0].id,
    status: 'success',
    coveredPipelines: covered.map((p) => ({ id: p.id, kind: p.kind, webUrl: p.webUrl })),
  });
}

// ---------------------------------------------------------------------------
// leg: declared barrier jobs (#624, child of Issue #620) — see this file's
// own header, "MUTATION SCOPE", for the dryRun contract. Bucketing/
// precedence logic is UNCHANGED from #624's own original evaluateBarrier():
// missing > failed > playable-blocked-by-other-failure > playable > running
// > unexpected > success (falls through to the ordinary pipeline-status
// leg — some OTHER, undeclared job could still be what keeps the pipeline
// from "success").
// ---------------------------------------------------------------------------

const BARRIER_PLAYABLE_STATUSES = ['manual', 'scheduled'];
const BARRIER_RUNNING_STATUSES = ['created', 'pending', 'running', 'waiting_for_resource', 'preparing'];
const BARRIER_FAILED_STATUSES = ['failed', 'canceled', 'skipped'];

/**
 * `dryRun: false` (mr_merge's own gate path) plays a still-playable declared
 * job and posts the failure thread, exactly as before this extraction.
 * `dryRun: true` (mr_merge_checks's own path) never calls `POST
 * .../jobs/:id/play` or `POST .../discussions` — a still-playable job is
 * reported with its own rule ("barrier-not-started", new — mr_merge itself
 * never produces this rule, since in gate mode a playable job is always
 * played, never merely reported) instead of being played, and a failed job
 * is reported without a posted thread (the reason text says so explicitly,
 * rather than falsely claiming one was posted).
 *
 * `dryRun` MUST be an explicit boolean — REQUIRED, never defaulted, never
 * merely truthy-checked (Task #630 rework round 1, Reviewer Blocker finding
 * on !675). Before this assertion, both mutating branches below (`failed`
 * and `playable`) branched on plain truthiness, so a THIRD caller — or a
 * refactor of either existing one — that simply omitted this argument would
 * silently fall through `undefined` (falsy) into the MUTATING path: it would
 * play a CI job and/or post an MR thread, the exact "read-only fails open"
 * risk this Task was dispatched with an explicit warning about (its own §4:
 * "a dry run that starts a browser suite is not a dry run"). The two
 * existing callers (mr-merge.cjs: `dryRun: false`; mr-merge-checks.cjs:
 * `dryRun: true`) both already pass it explicitly, so asserting it here
 * changes nothing for either. A DELIBERATE CHOICE, not the only one
 * available: the alternative — defaulting a missing value to the read-only
 * branch (`dryRun !== false`, treating "not explicitly false" as "assume
 * safe") — was considered and rejected. It makes a forgotten flag silently
 * safe, but it also makes a caller that MEANT to play a job and forgot the
 * flag silently do NOTHING instead — a mutation-side silent failure that is
 * strictly harder to diagnose than a thrown error (a merge that quietly
 * never plays its own barrier job looks identical to a slow CI system,
 * until someone reads the code). A boundary that gates a mutation should
 * fail CLOSED and SAY SO, not fail silently toward whichever side happens
 * to be safer for the omission that triggered it.
 */
async function evaluateBarrierLeg({ client, projectId, pipelines, barrierJobNames, mrIid, dryRun, deadlineMs, pollIntervalSeconds }) {
  if (typeof dryRun !== 'boolean') {
    throw new Error(
      `evaluateBarrierLeg(): "dryRun" is required and must be an explicit boolean (got ${JSON.stringify(dryRun)}) — ` +
        'this leg is the one place read-only-ness is not automatic from the function shape alone (see this ' +
        'module\'s own header, "MUTATION SCOPE"), so an omitted or non-boolean value is refused rather than ' +
        'silently defaulted toward either the mutating or the read-only branch.',
    );
  }
  if (!Array.isArray(barrierJobNames) || barrierJobNames.length === 0) {
    return notApplicable('barrier', 'no barrier.jobs declared for this project (project config carries no "barrier" key, or an empty "jobs" list)');
  }
  const covered = Array.isArray(pipelines) ? pipelines.filter((p) => p && typeof p === 'object' && p.id) : [];
  if (covered.length === 0) {
    return fail('barrier', `cannot evaluate declared barrier job(s) — MR !${mrIid} has no pipeline for its head sha.`);
  }

  /**
   * ONE fetch-jobs-then-decide cycle — the ENTIRE precedence chain this leg
   * has always applied (missing > failed > playable-blocked-by-other-failure
   * > playable > running > unexpected > success), byte-for-byte the same
   * decision logic as before this Task, just wrapped so it can be RE-RUN
   * against a fresh job list while waiting (see below). Mutating actions
   * (posting the failed-jobs thread, playing a still-playable job) still
   * happen here, exactly as before, gated on `dryRun` exactly as before.
   */
  async function attempt() {
    // Read every covered pipeline's jobs BEFORE deciding or mutating anything:
    // a declared job is "missing" only when NO covered pipeline holds it, and
    // that verdict (which precedes every other) needs all the lists.
    const listings = [];
    for (const pipeline of covered) {
      let jobs;
      try {
        // eslint-disable-next-line no-await-in-loop -- at most two pipelines, read in order.
        jobs = await restPaginated(client, ctxLib.projectPath(projectId, `/pipelines/${pipeline.id}/jobs`));
      } catch (err) {
        return fail(
          'barrier-broken',
          `could not list MR !${mrIid}'s own pipeline #${pipeline.id} jobs to check the declared barrier: ${err.message}`,
          { pipelineId: pipeline.id },
        );
      }

      // Multiple job entries can share a name (a retried job) — the one with
      // the HIGHEST id is the one actually representing this pipeline run
      // right now.
      const byName = new Map();
      for (const j of jobs) {
        if (!j || typeof j.name !== 'string') continue;
        const prev = byName.get(j.name);
        if (!prev || (typeof j.id === 'number' && typeof prev.id === 'number' && j.id > prev.id)) byName.set(j.name, j);
      }
      listings.push({ pipeline, byName });
    }

    const missingEverywhere = barrierJobNames.filter((name) => !listings.some((l) => l.byName.has(name)));
    if (missingEverywhere.length > 0) {
      const ids = covered.map((p) => `#${p.id}`).join(', ');
      return fail(
        'barrier-broken',
        `MR !${mrIid}'s ${covered.length === 1 ? 'pipeline' : 'covered pipelines'} ${ids} never created declared barrier.jobs entry(ies) ` +
          `${missingEverywhere.map((n) => JSON.stringify(n)).join(', ')} — never treated as a pass. A barrier job must be ` +
          'UNCONDITIONALLY created; scoping belongs inside the job itself (decide at run time whether there is ' +
          'anything to do, exit green when there is not), never in "rules:"/"changes:", which can remove the job ' +
          'from the pipeline entirely — "never created" and "created, ran, passed" are indistinguishable from ' +
          'outside the job.',
        { pipelineId: covered[0].id, pipelineIds: covered.map((p) => p.id), missing: missingEverywhere },
      );
    }

    // A pipeline holding none of the declared names is skipped (the job lives
    // in another covered pipeline); every occurrence found must pass, the
    // first non-pass in head-then-branch order decides.
    // Never spend a barrier run on an MR that is already known red: when any
    // declared job is still unplayed in one covered pipeline, a failure ANYWHERE
    // in the covered set (a failed declared job, or a covered pipeline that
    // ended failed/canceled/skipped) is settled first, before the in-order loop
    // below could reach the unplayed job and play it. Listing order alone would
    // play the head pipeline's job while a red branch pipeline sits behind it.
    const occurrences = [];
    for (const { pipeline, byName } of listings) {
      for (const name of barrierJobNames) {
        if (byName.has(name)) occurrences.push({ pipeline, job: byName.get(name) });
      }
    }
    const hasUnplayed = occurrences.some((o) => BARRIER_PLAYABLE_STATUSES.includes(o.job.status));
    if (hasUnplayed) {
      const failedOccurrence = occurrences.find((o) => BARRIER_FAILED_STATUSES.includes(o.job.status));
      if (failedOccurrence) {
        const failedListing = listings.find((l) => l.pipeline === failedOccurrence.pipeline);
        const verdict = await decideOnePipeline(
          failedListing.pipeline, failedListing.byName, barrierJobNames.filter((name) => failedListing.byName.has(name)),
        );
        if (verdict) return verdict;
      }
      const redPipeline = covered.find((p) => pipelinePoll.classifyPipelineStatus(p.status) === 'failed');
      if (redPipeline) {
        // Name the failed ordinary job(s) when the listing shows them, so the refusal points at the real offender.
        const redListing = listings.find((l) => l.pipeline === redPipeline);
        const offenders = [...redListing.byName.values()]
          .filter((j) => j && !barrierJobNames.includes(j.name) && j.status === 'failed' && j.allow_failure !== true)
          .map((j) => JSON.stringify(j.name));
        return fail(
          'pipeline',
          `MR !${mrIid}'s ${pipelineLabel(redPipeline)} #${redPipeline.id} status is "${redPipeline.status}", not "success"` +
            `${urlSuffix(redPipeline)} — refusing before playing any declared barrier job` +
            `${offenders.length > 0 ? `, since ${offenders.join(', ')} in that pipeline already failed` : ', since a covered pipeline has already failed'}` +
            ' — a branch that is not otherwise ready earns no expensive barrier run.',
          pipelineExtra(redPipeline, redPipeline.status),
        );
      }
    }

    for (const { pipeline, byName } of listings) {
      const names = barrierJobNames.filter((name) => byName.has(name));
      if (names.length === 0) continue;
      // eslint-disable-next-line no-await-in-loop -- sequential: a decision may play a job or post a thread.
      const verdict = await decideOnePipeline(pipeline, byName, names);
      if (verdict) return verdict;
    }
    return ok('barrier'); // every declared job is green — the caller still checks aggregate pipeline status separately.
  }

  /** The precedence chain for ONE covered pipeline over the declared jobs it holds; undefined when all of them are green. */
  async function decideOnePipeline(pipeline, byName, names) {
    // (the body below is the precedence chain this leg has always applied)
    // Every OTHER (non-declared) job that is genuinely, terminally failed —
    // `allow_failure: true` excluded. Consulted ONLY at the one point this
    // leg is about to spend anything (the `playable` branch below, gate
    // mode only) — see #624 rework r1's own reasoning, carried over
    // unchanged.
    const barrierNameSet = new Set(barrierJobNames);
    const otherFailedJobs = [];
    for (const j of byName.values()) {
      if (!j || barrierNameSet.has(j.name)) continue;
      if (j.status === 'failed' && j.allow_failure !== true) {
        otherFailedJobs.push({ name: j.name, id: j.id, webUrl: j.web_url });
      }
    }

    const failed = [];
    const playable = [];
    const running = [];
    const unexpected = [];

    for (const name of names) {
      const job = byName.get(name);
      const status = job.status;
      if (BARRIER_FAILED_STATUSES.includes(status)) {
        failed.push({ name, status, id: job.id, webUrl: job.web_url });
      } else if (BARRIER_PLAYABLE_STATUSES.includes(status)) {
        playable.push({ name, status, id: job.id });
      } else if (BARRIER_RUNNING_STATUSES.includes(status)) {
        running.push({ name, status, id: job.id });
      } else if (status !== 'success') {
        unexpected.push({ name, status, id: job.id });
      }
      // status === 'success': no bucket, no action — this declared job passes.
    }

    if (failed.length > 0) {
      if (dryRun) {
        return fail(
          'barrier-failed',
          `MR !${mrIid}'s declared barrier job(s) ${failed.map((f) => JSON.stringify(f.name)).join(', ')} failed on ` +
            `pipeline #${pipeline.id} — no thread posted (dry run).`,
          { pipelineId: pipeline.id, failed },
        );
      }
      // Post the rework list for the next Coder dispatch — a plain,
      // unpositioned MR thread naming every failed declared job with a link.
      const body =
        `Barrier check failed on pipeline #${pipeline.id}: ` +
        failed.map((f) => `"${f.name}" (${f.status}) — ${f.webUrl}`).join('; ');
      try {
        await client.rest({
          method: 'POST',
          path: ctxLib.projectPath(projectId, `/merge_requests/${mrIid}/discussions`),
          body: { body },
        });
      } catch (err) {
        return fail(
          'barrier-failed',
          `MR !${mrIid}'s declared barrier job(s) ${failed.map((f) => JSON.stringify(f.name)).join(', ')} failed on ` +
            `pipeline #${pipeline.id}, and posting the rework thread naming them also failed: ${err.message}`,
          { pipelineId: pipeline.id, failed },
        );
      }
      return fail(
        'barrier-failed',
        `MR !${mrIid}'s declared barrier job(s) ${failed.map((f) => JSON.stringify(f.name)).join(', ')} failed on ` +
          `pipeline #${pipeline.id} — see the posted MR thread for links.`,
        { pipelineId: pipeline.id, failed },
      );
    }

    if (playable.length > 0 && otherFailedJobs.length > 0) {
      // rework r1 (#624): refuse on the ordinary pipeline leg's own terms —
      // the branch is not ready, and nothing declared jobs could say yet is
      // worth the expensive run. Never plays, dry run or not.
      return fail(
        'pipeline',
        `MR !${mrIid}'s ${pipelineLabel(pipeline)} status is "${pipeline.status}", not "success" — refusing before playing any ` +
          `declared barrier job(s) (${playable.map((p) => JSON.stringify(p.name)).join(', ')}), since ` +
          `${otherFailedJobs.map((j) => JSON.stringify(j.name)).join(', ')} in this same pipeline already failed ` +
          '(and is not allow_failure:true) — a branch that is not otherwise ready earns no expensive barrier run.',
        { pipelineId: pipeline.id, status: pipeline.status, otherFailedJobs },
      );
    }

    if (playable.length > 0) {
      if (dryRun) {
        return fail(
          'barrier-not-started',
          `MR !${mrIid}'s declared barrier job(s) ${playable.map((p) => JSON.stringify(p.name)).join(', ')} on ` +
            `pipeline #${pipeline.id} are not yet started — a real merge attempt would play them now; this dry run ` +
            'never does.',
          { pipelineId: pipeline.id, playable },
        );
      }
      const played = [];
      for (const p of playable) {
        try {
          // eslint-disable-next-line no-await-in-loop -- playing one job at a
          // time is inherently sequential, and a declared barrier list is
          // always short.
          await client.rest({ method: 'POST', path: ctxLib.projectPath(projectId, `/jobs/${p.id}/play`) });
          played.push(p.name);
        } catch (err) {
          return fail(
            'barrier-started',
            `MR !${mrIid}'s declared barrier job "${p.name}" (id ${p.id}) could not be played: ${err.message}`,
            { pipelineId: pipeline.id, jobId: p.id, jobName: p.name },
          );
        }
      }
      return fail(
        'barrier-started',
        `MR !${mrIid}'s barrier check started on pipeline #${pipeline.id}: played job(s) ` +
          `${played.map((n) => JSON.stringify(n)).join(', ')} — call mr_merge again once they finish; nothing was ` +
          'merged in this call. A repeat call while these jobs are already running never re-plays them (they are no ' +
          'longer in a playable status).',
        { pipelineId: pipeline.id, played },
      );
    }

    if (running.length > 0) {
      return fail(
        'barrier-running',
        `MR !${mrIid}'s declared barrier job(s) ${running.map((r) => JSON.stringify(r.name)).join(', ')} are still ` +
          `running on pipeline #${pipeline.id} — not a failure, just not finished yet; call mr_merge again once they finish.`,
        { pipelineId: pipeline.id, running },
      );
    }

    if (unexpected.length > 0) {
      return fail(
        'barrier-unexpected',
        `MR !${mrIid}'s declared barrier job(s) ` +
          `${unexpected.map((u) => JSON.stringify(`${u.name}:${u.status}`)).join(', ')} on pipeline #${pipeline.id} ` +
          'report a status this barrier check does not recognize as playable, running, failed or success — refusing ' +
          'rather than guessing.',
        { pipelineId: pipeline.id, unexpected },
      );
    }

    return undefined;
  }

  let result = await attempt();

  // WAIT, rather than refuse instantly, when "barrier-running" is the ONLY
  // thing this leg found (agent-core Task #634) — but ONLY on mr_merge's
  // own real gate path (`dryRun: false`) AND only when its caller actually
  // shared a `deadlineMs` (mr_merge_checks's dry run passes neither, so it
  // NEVER waits — the property this Task's own §5 requires and asserts).
  // The SAME shared poll loop the ordinary pipeline-status leg uses
  // (`tools/lib/pipeline-poll.cjs`) — never a second implementation — and
  // the SAME `deadlineMs`, so the two legs agree on what "still running"
  // means and never independently overrun the call's own budget.
  if (!dryRun && deadlineMs !== undefined && result.rule === 'barrier-running') {
    const waited = await pipelinePoll.pollWithDeadline({
      deadlineMs,
      pollIntervalSeconds: pollIntervalSeconds || pipelinePoll.DEFAULT_POLL_INTERVAL_SECONDS,
      poll: async () => {
        const r = await attempt();
        return { terminal: r.rule !== 'barrier-running', result: r };
      },
    });
    if (waited.timedOut) {
      const { rule, reason, ...extra } = waited.snapshot.result;
      result = fail(
        rule,
        `${reason} Waited ${waited.elapsedSeconds}s (${waited.pollCount} poll(s)) — still not a failure; call mr_merge again.`,
        Object.assign({}, extra, { elapsedSeconds: waited.elapsedSeconds, pollCount: waited.pollCount }),
      );
    } else {
      result = waited.snapshot.result;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// leg: approval label(s) — review::approved/review::not-applicable, plus
// qa::passed when requireQaPassed — both stay under rule "approval",
// UNCHANGED from mr-merge.cjs's own original combined check (mr_merge's own
// existing tests assert this exact rule name and these exact messages for
// BOTH the missing-review and the missing-qa case).
// ---------------------------------------------------------------------------

function evaluateApprovalLeg({ mr, requireQaPassed, isRevendorMr }) {
  if (isRevendorMr) {
    return notApplicable(
      'approval',
      're-vendor MR (source branch matches policy.cjs\'s DEFAULT_REVENDOR_BRANCH_PATTERN) — approval/qa legs skipped',
    );
  }
  const labels = Array.isArray(mr.labels) ? mr.labels : [];
  const reviewerLabel = policy.APPROVAL_LABEL_BY_ROLE.reviewer;
  const notApplicableLabel = policy.REVIEW_NOT_APPLICABLE_LABEL;
  const hasApproved = labels.includes(reviewerLabel);
  const hasNotApplicable = labels.includes(notApplicableLabel);
  if (!hasApproved && !hasNotApplicable) {
    return fail('approval', `MR !${mr.iid} carries neither "${reviewerLabel}" nor "${notApplicableLabel}".`, { labels });
  }
  const usedNotApplicable = !hasApproved && hasNotApplicable;
  if (requireQaPassed) {
    const qaLabel = policy.APPROVAL_LABEL_BY_ROLE.qa;
    if (!labels.includes(qaLabel)) {
      return fail(
        'approval',
        `MR !${mr.iid} is missing the "${qaLabel}" label — this project's route requires a QA pass.`,
        { labels },
      );
    }
  }
  return ok('approval', { labels, usedNotApplicable });
}

// ---------------------------------------------------------------------------
// leg: review::not-applicable is CHECKED against the diff, never taken on
// trust (#516) — only reached when the approval leg above actually used the
// not-applicable label (never for a re-vendor MR, never when review::approved
// was present).
// ---------------------------------------------------------------------------

const REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES = ['tooling/', 'core/', 'stack/'];
const REVIEW_NOT_APPLICABLE_LOGIC_EXACT = ['bootstrap.sh'];

/**
 * The path list the diff leg applies and where it came from (MCP-CONF-12): the project's own
 * `reviewNotApplicable.logicPaths` when configured (already validated at config load), else the built-in
 * list. `entries` mixes directory prefixes (ending in "/") and exact file paths, as configured.
 */
function resolveLogicPaths() {
  const block = ctxLib.getProjectConfig().reviewNotApplicable;
  const configured = block && Array.isArray(block.logicPaths) ? block.logicPaths : null;
  if (configured) return { entries: configured, source: 'config' };
  return {
    entries: [...REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES, ...REVIEW_NOT_APPLICABLE_LOGIC_EXACT],
    source: 'built-in default',
  };
}

/** True when `p` (a diff's own new_path/old_path) matches an entry: a "/"-ending prefix, or an exact path. */
function pathTouchesLogic(p, entries) {
  if (typeof p !== 'string' || p === '') return false;
  const list = entries || resolveLogicPaths().entries;
  return list.some((entry) => (entry.endsWith('/') ? p.startsWith(entry) : p === entry));
}

async function evaluateNotApplicableDiffLeg({ client, projectId, mr, usedNotApplicable, mrIid }) {
  if (!usedNotApplicable) {
    return notApplicable('not-applicable-diff', 'review::not-applicable is not the label satisfying the approval leg for this MR');
  }
  const diffRefs = mr.diff_refs || {};
  const baseSha = diffRefs.base_sha;
  const headSha = diffRefs.head_sha;
  if (!baseSha || !headSha) {
    return fail(
      'not-applicable-diff',
      `MR !${mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but has no diff_refs.base_sha/head_sha to ` +
        'check its changed paths against.',
    );
  }
  let cmp;
  try {
    const cmpRes = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, '/repository/compare'),
      query: { from: baseSha, to: headSha },
    });
    cmp = cmpRes.json || {};
  } catch (err) {
    return fail(
      'not-applicable-diff',
      `could not compare MR !${mrIid}'s own base/head shas to check its changed paths: ${err.message}`,
    );
  }
  const diffs = Array.isArray(cmp.diffs) ? cmp.diffs : [];

  // #516 rework r1: `cmp.diffs` is never trusted as exhaustive on its own —
  // cross-check it against the MR's own changes_count first.
  const changesCountRaw = mr.changes_count;
  if (typeof changesCountRaw !== 'string' || changesCountRaw === '') {
    return fail(
      'not-applicable-diff',
      `MR !${mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but its own "changes_count" is missing or not ` +
        "a string — cannot confirm repository/compare's diffs array is not silently truncated.",
      { changesCount: changesCountRaw },
    );
  }
  if (/\+\s*$/.test(changesCountRaw.trim())) {
    return fail(
      'not-applicable-diff',
      `MR !${mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but its own changes_count reports ` +
        `"${changesCountRaw}" — GitLab itself is reporting an overflow this large, so repository/compare's diffs ` +
        'array cannot be trusted as exhaustive.',
      { changesCount: changesCountRaw },
    );
  }
  const changesCountNum = Number(changesCountRaw);
  if (!Number.isFinite(changesCountNum) || changesCountNum !== diffs.length) {
    return fail(
      'not-applicable-diff',
      `MR !${mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but repository/compare returned ` +
        `${diffs.length} changed file(s) while the MR's own changes_count reports "${changesCountRaw}" — refusing ` +
        'rather than trusting a possibly truncated file list.',
      { diffsLength: diffs.length, changesCount: changesCountRaw },
    );
  }

  const applied = resolveLogicPaths();
  for (const d of diffs) {
    const candidatePaths = [d && d.new_path, d && d.old_path].filter((p) => typeof p === 'string' && p !== '');
    const offending = candidatePaths.find((p) => pathTouchesLogic(p, applied.entries));
    if (offending) {
      return fail(
        'not-applicable-diff',
        `MR !${mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but its diff touches "${offending}" — ` +
          `executable logic (${applied.entries.join(', ')}; list source: ${applied.source}) is never exempt from ` +
          'review; the label is only for a measurement-only diff.',
        { path: offending, logicPaths: applied.entries, logicPathsSource: applied.source },
      );
    }
  }
  return ok('not-applicable-diff');
}

// ---------------------------------------------------------------------------
// leg: zero unresolved threads, COUNTED (never blocking_discussions_resolved)
// ---------------------------------------------------------------------------

async function evaluateUnresolvedThreadsLeg({ client, basePath, mrIid }) {
  let discussions;
  try {
    discussions = await fetchAllPages(client, `${basePath}/discussions`);
  } catch (err) {
    return fail('unresolved-threads', `could not fetch MR !${mrIid}'s discussions: ${err.message}`);
  }
  const discussionReport = countUnresolvedDiscussions(discussions);
  if (discussionReport.unresolvedCount > 0) {
    return fail(
      'unresolved-threads',
      `MR !${mrIid} has ${discussionReport.unresolvedCount} unresolved discussion thread(s) — counted from the ` +
        'discussions list, never read off blocking_discussions_resolved.',
      { discussionReport },
    );
  }
  return ok('unresolved-threads', { discussionReport });
}

// ---------------------------------------------------------------------------
// leg: no closing keyword in EITHER channel (title/description, then every
// commit message in the range) — both stay under rule "closing-keyword",
// UNCHANGED from mr-merge.cjs's own original two-step check.
// ---------------------------------------------------------------------------

async function evaluateClosingKeywordLeg({ client, basePath, mr, mrIid }) {
  const titleDescResult = checkClosingKeywords({ title: mr.title, description: mr.description });
  if (!titleDescResult.ok) {
    return fail('closing-keyword', `MR !${mrIid}: ${titleDescResult.reason}`, { field: titleDescResult.field });
  }
  let commits;
  try {
    commits = await fetchAllPages(client, `${basePath}/commits`);
  } catch (err) {
    return fail('closing-keyword', `could not fetch MR !${mrIid}'s commits: ${err.message}`);
  }
  const commitsResult = checkClosingKeywordsInCommits(commits);
  if (!commitsResult.ok) {
    return fail('closing-keyword', `MR !${mrIid}: ${commitsResult.reason}`, { commit: commitsResult.commit });
  }
  return ok('closing-keyword');
}

// ---------------------------------------------------------------------------
// leg: the source branch must still carry the target branch's CURRENT tip
// (agent-core Task #693, child of Issue #687). A green pipeline attests to
// the tree it ran on, not to the tree that results once the target has moved
// past it — two branches can each be green and merge cleanly while the
// COMBINATION never built. On GitLab CE (no merged-results pipelines / merge
// trains) nothing else enforces this, and it cannot be a CI job (a job
// attests when it ran and is stale the instant a later merge lands), so it
// is checked here, at merge time, by the merging role. A consumer on a host
// that DOES offer merged-results pipelines has no config switch to skip this
// leg today (the project-config shape carries no such key; none is invented
// here) — the leg stays correct there too, since a branch that already
// carries the tip simply passes.
//
// Mechanics (shapes measured live, never guessed): GET
// .../repository/branches/<target> -> `commit.id` is the target's current
// tip; GET .../repository/compare?from=<source head>&to=<tip> -> `commits` is
// what the tip has that the source head lacks (oldest-first; EMPTY means the
// tip is an ancestor of the source head). Only emptiness is read, so a
// truncated list cannot flip the verdict. Any API failure or unexpected
// shape REFUSES — never a silent pass: an unverifiable currency claim is
// exactly the hole this leg exists to close. Read-only, so it is safe in
// mr_merge_checks's dry run; mr_merge runs it BEFORE the barrier leg (which
// plays an expensive CI job) and long before un-drafting/merging.
// ---------------------------------------------------------------------------

async function evaluateBranchCurrencyLeg({ client, projectId, mr, mrIid }) {
  const target = mr.target_branch;
  const headSha = mr.sha;
  if (typeof target !== 'string' || target === '') {
    return fail('branch-currency', `MR !${mrIid} reports no "target_branch" — cannot check the source branch carries its tip.`);
  }
  if (typeof headSha !== 'string' || !SHA_RE.test(headSha)) {
    // Not a silent pass: the separate `sha` leg refuses this very MR on the
    // same defect in BOTH callers, so nothing can merge; reported
    // not-applicable here only so that leg keeps its own rule name.
    return notApplicable(
      'branch-currency',
      `MR !${mrIid}'s own "sha" is missing or not a full 40-character sha (${JSON.stringify(headSha)}) — the "sha" leg ` +
        'refuses this MR on its own; currency cannot be checked without it.',
    );
  }
  let tipSha;
  try {
    const res = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, `/repository/branches/${encodeURIComponent(target)}`),
    });
    tipSha = res.json && res.json.commit && res.json.commit.id;
  } catch (err) {
    return fail('branch-currency', `could not read the current tip of target branch "${target}" for MR !${mrIid}: ${err.message}`);
  }
  if (typeof tipSha !== 'string' || !SHA_RE.test(tipSha)) {
    return fail(
      'branch-currency',
      `target branch "${target}" reported no usable tip commit id (${JSON.stringify(tipSha)}) — refusing rather than assuming the branch is current.`,
    );
  }
  let commits;
  try {
    const res = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, '/repository/compare'),
      query: { from: headSha, to: tipSha },
    });
    commits = res.json && res.json.commits;
  } catch (err) {
    return fail(
      'branch-currency',
      `could not compare MR !${mrIid}'s head ${headSha} against the tip ${tipSha} of "${target}": ${err.message}`,
    );
  }
  if (!Array.isArray(commits)) {
    return fail(
      'branch-currency',
      `repository/compare returned no "commits" array for ${headSha}..${tipSha} — refusing rather than assuming the branch is current.`,
    );
  }
  if (commits.length > 0) {
    return fail(
      'branch-currency',
      `MR !${mrIid}'s source head ${headSha} does not contain the current tip ${tipSha} of "${target}" ` +
        '(the target has commits the branch lacks) — a green pipeline on this branch does not attest to the tree that would result. ' +
        `Merge "${target}" into the source branch, wait for the new pipeline, then call mr_merge again.`,
      { sourceHeadSha: headSha, targetTipSha: tipSha, targetBranch: target },
    );
  }
  return ok('branch-currency', { sourceHeadSha: headSha, targetTipSha: tipSha });
}

// ---------------------------------------------------------------------------
// leg: explicit full 40-character sha, read from the MR itself
// ---------------------------------------------------------------------------

function evaluateShaLeg(mr, mrIid) {
  const sha = mr.sha;
  if (typeof sha !== 'string' || !SHA_RE.test(sha)) {
    return fail('sha', `MR !${mrIid}'s own "sha" field is missing or not a full 40-character sha: ${JSON.stringify(sha)}.`);
  }
  return ok('sha', { sha });
}

module.exports = {
  SHA_RE,
  BARRIER_PLAYABLE_STATUSES,
  BARRIER_RUNNING_STATUSES,
  BARRIER_FAILED_STATUSES,
  REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES,
  REVIEW_NOT_APPLICABLE_LOGIC_EXACT,
  resolveLogicPaths,
  pathTouchesLogic,
  evaluateMrStateLeg,
  NO_PIPELINE_GRACE_SECONDS,
  readHeadPushedAtMs,
  headGraceState,
  evaluateSkippedCoveredLeg,
  evaluateNoCoveredPipelineLeg,
  waitForCoveredPipelines,
  evaluatePipelineStatusLeg,
  evaluatePipelineStatusLegWait,
  resolveCoveredPipelines,
  evaluateCoveredPipelinesLeg,
  evaluateCoveredPipelinesLegWait,
  evaluateBarrierLeg,
  evaluateApprovalLeg,
  evaluateNotApplicableDiffLeg,
  evaluateUnresolvedThreadsLeg,
  evaluateClosingKeywordLeg,
  evaluateShaLeg,
  evaluateBranchCurrencyLeg,
  // Doc-first legs (Task #749): all six legs in one call, see doc-first-gate.cjs's own header.
  evaluateDocFirstLegs: docFirst.evaluateDocFirstLegs,
};
