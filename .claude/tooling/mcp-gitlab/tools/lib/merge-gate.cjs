// VENDORED from agent-core@v2.11.3 — do not edit here; open a task in agent-core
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
// leg: head pipeline — TWO checks, both rule "pipeline" (mr-merge.cjs's own
// original shape): does a head pipeline exist at all (must run BEFORE the
// barrier leg, which needs a real pipeline id to list jobs against), and,
// separately, is its aggregate status "success" (must run AFTER the barrier
// leg — see #624's own header comment on why that ordering is required:
// an unplayed manual barrier job holds the aggregate status at "manual").
// ---------------------------------------------------------------------------

function evaluatePipelineExistsLeg(mr, mrIid) {
  const pipeline = mr.head_pipeline;
  if (!pipeline || typeof pipeline !== 'object') {
    return fail('pipeline', `MR !${mrIid} has no head pipeline reported — cannot confirm green.`);
  }
  return ok('pipeline', { pipeline });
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
function awaitingActionFail(mrIid, pipelineId, status, waitingJobs) {
  const jobsText =
    Array.isArray(waitingJobs) && waitingJobs.length > 0
      ? `job(s) ${waitingJobs.map((j) => JSON.stringify(j.name)).join(', ')}`
      : 'one or more jobs (could not be enumerated)';
  return fail(
    'pipeline-awaiting-action',
    `MR !${mrIid}'s head pipeline #${pipelineId} is "${status}" — awaiting a deliberate action, not "still ` +
      `running": play the blocking ${jobsText}, or declare them in this project's own barrier.jobs config, ` +
      'before calling mr_merge again.',
    { pipelineId, status, waitingJobs },
  );
}

/**
 * `mr_merge_checks`'s OWN plain/synchronous sibling of the ordinary pipeline
 * leg — never waits (agent-core Task #634's own §5), but DOES make one
 * extra read (agent-core Task #638) when the pipeline is sitting in the
 * `awaiting-action` group (`manual`/`blocked`): the same job list the
 * waiting variant below fetches, so a dry run reports the SAME blocking
 * job(s) a real `mr_merge` call would refuse on, never merely "manual".
 */
async function evaluatePipelineStatusLeg({ client, projectId, pipeline, mrIid }) {
  const status = pipeline.status;
  const group = pipelinePoll.classifyPipelineStatus(status);
  if (group === 'success') {
    return ok('pipeline', { pipelineId: pipeline.id, status });
  }
  if (group === 'awaiting-action') {
    const waitingJobs = await pipelinePoll.fetchAwaitingActionJobs({ client, projectId, pipelineId: pipeline.id });
    return awaitingActionFail(mrIid, pipeline.id, status, waitingJobs);
  }
  return fail(
    'pipeline',
    `MR !${mrIid}'s head pipeline status is "${status}", not "success".`,
    { pipelineId: pipeline.id, status },
  );
}

/**
 * WAITING variant of the leg above — `mr_merge`'s OWN caller (agent-core
 * Task #634), never `mr_merge_checks`'s (that dry run keeps calling the
 * plain synchronous `evaluatePipelineStatusLeg` above, unchanged, so it
 * never blocks). A head pipeline in a NON-TERMINAL status (`created`,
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
 * message and shape byte-for-byte what `evaluatePipelineStatusLeg` above
 * always produced (a repeat call against a genuinely failed pipeline must
 * refuse exactly as it always has); terminal-for-waiting but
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
    return fail('pipeline', `MR !${mrIid}'s head pipeline status is "${status}", not "success".`, { pipelineId: pipeline.id, status });
  }
  if (group === 'awaiting-action') {
    const waitingJobs = await pipelinePoll.fetchAwaitingActionJobs({ client, projectId, pipelineId: pipeline.id });
    return awaitingActionFail(mrIid, pipeline.id, status, waitingJobs);
  }

  const waited = await pipelinePoll.waitForPipelineTerminal({
    client, projectId, pipelineId: pipeline.id, deadlineMs, pollIntervalSeconds,
  });

  if (waited.outcome === 'success') {
    return ok('pipeline', { pipelineId: waited.pipelineId, status: waited.status });
  }
  if (waited.outcome === 'non-success') {
    return fail(
      'pipeline',
      `MR !${mrIid}'s head pipeline status is "${waited.status}", not "success".`,
      { pipelineId: waited.pipelineId, status: waited.status },
    );
  }
  if (waited.outcome === 'awaiting-action') {
    return awaitingActionFail(mrIid, waited.pipelineId, waited.status, waited.waitingJobs);
  }
  // waited.outcome === 'timeout' — not a failure, not yet a pass.
  return fail(
    'pipeline-running',
    `MR !${mrIid}'s head pipeline #${waited.pipelineId} is still "${waited.status}" after waiting ${waited.elapsedSeconds}s ` +
      `(${waited.pollCount} poll(s)) — not finished yet, not a failure; call mr_merge again.`,
    {
      pipelineId: waited.pipelineId,
      status: waited.status,
      statusGroup: waited.statusGroup,
      elapsedSeconds: waited.elapsedSeconds,
      pollCount: waited.pollCount,
      webUrl: waited.webUrl,
    },
  );
}

// ---------------------------------------------------------------------------
// leg: executed test count (#662, child of Issue #661) — the MR head
// pipeline vs. the target branch's latest SUCCESSFUL pipeline, both read off
// GitLab's own pipeline `test_report_summary` (`total.count`). A green
// pipeline proves the tests that ran passed, never that the tests which
// should have run did run: a changed discovery pattern, a moved directory or
// a skipped module can make tests silently vanish while every role reports
// green.
//
// OUTCOMES, never collapsed:
//   * measured, MR count >= target count             -> pass, both counts stated
//   * measured, MR count <  target count, declared   -> pass, both counts + the declared reason
//   * measured, MR count <  target count, undeclared -> FAIL, rule "test-count"
//   * either side not measurable                     -> "not-applicable" (never
//     a silent pass, never a block), the reason naming exactly which side/why
//
// "Not measurable" is deliberately broad, because this leg must be
// non-breaking by construction for a project that emits no JUnit report at
// all (this repository's own shell tests, a stack/java consumer that has not
// enabled the optional `reports: junit:` hook): head pipeline missing or not
// yet green, the summary request failing (404 / expired report), a summary
// without an integer `total.count`, a count of 0 (GitLab answers 0, never an
// error, when no report was uploaded — "no report" and "zero tests" are
// indistinguishable on this endpoint, so 0 is treated as "no report"), no
// successful pipeline on the target branch yet.
// ---------------------------------------------------------------------------

/**
 * The ONE machine-matchable declaration spelling: a line of the MR
 * description starting with `Tests-removed:` followed by a non-empty reason.
 * Case-insensitive on the key, one line, never inferred from prose.
 */
const TEST_COUNT_DECLARATION_RE = /^[ \t]*Tests-removed:[ \t]*(\S.*?)[ \t]*$/im;

/** Returns the declared reason (trimmed) from an MR description, or null when none is declared. */
function parseTestRemovalDeclaration(description) {
  if (typeof description !== 'string') return null;
  const m = TEST_COUNT_DECLARATION_RE.exec(description.replace(/\r\n/g, '\n'));
  return m ? m[1] : null;
}

function notMeasurable(reason, extra) {
  return notApplicable('test-count', `test count not measurable: ${reason}`, Object.assign({ measurable: false }, extra || {}));
}

/** Reads one pipeline's total executed test count. Resolves `{count}` (a positive integer) or `{reason}` (why it is not measurable) — never throws on an HTTP error. */
async function readTestCount(client, projectId, pipelineId, what) {
  let summary;
  try {
    const res = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/test_report_summary`),
    });
    summary = res.json;
  } catch (err) {
    return { reason: `${what} pipeline #${pipelineId}'s test_report_summary could not be read (${err.message})` };
  }
  const total = summary && typeof summary === 'object' ? summary.total : null;
  const count = total && typeof total === 'object' ? total.count : undefined;
  if (!Number.isInteger(count) || count < 0) {
    return { reason: `${what} pipeline #${pipelineId}'s test_report_summary carries no integer total.count (got ${JSON.stringify(count)})` };
  }
  if (count === 0) {
    return { reason: `${what} pipeline #${pipelineId} reports 0 tests — no JUnit test report was uploaded, or it has expired` };
  }
  return { count };
}

/**
 * `pipeline` is the MR's head pipeline `{id, status}` — `status` must be the
 * CURRENT one (mr_merge passes the status its own wait just observed, never
 * the possibly stale value from the first MR read). A pipeline that is not
 * yet "success" has no final report, so it is "not measurable", never compared.
 */
async function evaluateTestCountLeg({ client, projectId, mr, pipeline, mrIid }) {
  if (!pipeline || typeof pipeline !== 'object' || !pipeline.id) {
    return notMeasurable(`MR !${mrIid} has no head pipeline reported`);
  }
  if (pipeline.status !== 'success') {
    return notMeasurable(
      `MR !${mrIid}'s head pipeline #${pipeline.id} is "${pipeline.status}", not "success" — its test report is not final`,
      { mrPipelineId: pipeline.id },
    );
  }
  const mine = await readTestCount(client, projectId, pipeline.id, 'MR head');
  if (mine.reason) return notMeasurable(mine.reason, { mrPipelineId: pipeline.id });

  const targetBranch = mr && typeof mr.target_branch === 'string' ? mr.target_branch : '';
  if (targetBranch === '') {
    return notMeasurable(`MR !${mrIid} reports no target_branch`, { mrTestCount: mine.count, mrPipelineId: pipeline.id });
  }
  let targetPipelines;
  try {
    const res = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, '/pipelines'),
      query: { ref: targetBranch, status: 'success', per_page: 1 },
    });
    targetPipelines = res.json;
  } catch (err) {
    return notMeasurable(
      `the latest pipeline on target branch "${targetBranch}" could not be listed (${err.message})`,
      { mrTestCount: mine.count, mrPipelineId: pipeline.id },
    );
  }
  if (!Array.isArray(targetPipelines) || targetPipelines.length === 0 || !targetPipelines[0] || !targetPipelines[0].id) {
    return notMeasurable(
      `target branch "${targetBranch}" has no successful pipeline to compare against`,
      { mrTestCount: mine.count, mrPipelineId: pipeline.id },
    );
  }
  const targetPipelineId = targetPipelines[0].id;
  const theirs = await readTestCount(client, projectId, targetPipelineId, `target branch "${targetBranch}"`);
  if (theirs.reason) {
    return notMeasurable(theirs.reason, { mrTestCount: mine.count, mrPipelineId: pipeline.id, targetPipelineId });
  }

  const counts = {
    mrTestCount: mine.count, targetTestCount: theirs.count, mrPipelineId: pipeline.id, targetPipelineId, targetBranch,
  };
  if (mine.count >= theirs.count) return ok('test-count', counts);

  const declaredReason = parseTestRemovalDeclaration(mr && mr.description);
  if (declaredReason !== null) return ok('test-count', Object.assign({ declaredReason }, counts));

  return fail(
    'test-count',
    `MR !${mrIid}'s head pipeline #${pipeline.id} executed ${mine.count} test(s), fewer than the ${theirs.count} the latest ` +
      `successful pipeline #${targetPipelineId} on "${targetBranch}" executed — tests may have silently stopped running. ` +
      'If the removal is deliberate, declare it with one line in the MR description: "Tests-removed: <reason>"; ' +
      'otherwise find out why they vanished.',
    counts,
  );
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
async function evaluateBarrierLeg({ client, projectId, pipeline, barrierJobNames, mrIid, dryRun, deadlineMs, pollIntervalSeconds }) {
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
  if (!pipeline || typeof pipeline !== 'object' || !pipeline.id) {
    return fail('barrier', `cannot evaluate declared barrier job(s) — MR !${mrIid} has no head pipeline reported.`);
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
    let jobs;
    try {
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

    const missing = [];
    const failed = [];
    const playable = [];
    const running = [];
    const unexpected = [];

    for (const name of barrierJobNames) {
      const job = byName.get(name);
      if (!job) {
        missing.push(name);
        continue;
      }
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

    if (missing.length > 0) {
      return fail(
        'barrier-broken',
        `MR !${mrIid}'s pipeline #${pipeline.id} never created declared barrier.jobs entry(ies) ` +
          `${missing.map((n) => JSON.stringify(n)).join(', ')} — never treated as a pass. A barrier job must be ` +
          'UNCONDITIONALLY created; scoping belongs inside the job itself (decide at run time whether there is ' +
          'anything to do, exit green when there is not), never in "rules:"/"changes:", which can remove the job ' +
          'from the pipeline entirely — "never created" and "created, ran, passed" are indistinguishable from ' +
          'outside the job.',
        { pipelineId: pipeline.id, missing },
      );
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
        `MR !${mrIid}'s head pipeline status is "${pipeline.status}", not "success" — refusing before playing any ` +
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

    return ok('barrier'); // every declared job is green — the caller still checks aggregate pipeline status separately.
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

/** True when `p` (a diff's own new_path/old_path) is executable logic review::not-applicable may never skip past. */
function pathTouchesLogic(p) {
  if (typeof p !== 'string' || p === '') return false;
  if (REVIEW_NOT_APPLICABLE_LOGIC_EXACT.includes(p)) return true;
  return REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES.some((prefix) => p.startsWith(prefix));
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

  for (const d of diffs) {
    const candidatePaths = [d && d.new_path, d && d.old_path].filter((p) => typeof p === 'string' && p !== '');
    const offending = candidatePaths.find((p) => pathTouchesLogic(p));
    if (offending) {
      return fail(
        'not-applicable-diff',
        `MR !${mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but its diff touches "${offending}" — ` +
          'executable logic (tooling/, core/, stack/, bootstrap.sh) is never exempt from review; the label is ' +
          'only for a measurement-only diff.',
        { path: offending },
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
  pathTouchesLogic,
  evaluateMrStateLeg,
  evaluatePipelineExistsLeg,
  evaluatePipelineStatusLeg,
  evaluatePipelineStatusLegWait,
  TEST_COUNT_DECLARATION_RE,
  parseTestRemovalDeclaration,
  evaluateTestCountLeg,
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
