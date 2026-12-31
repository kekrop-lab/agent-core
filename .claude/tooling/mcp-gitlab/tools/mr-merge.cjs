// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-merge.cjs — the "mr_merge" tool (#256, child of the mcp-gitlab
 * server Issue #248). The merge gate as one refusable call: every applicable
 * leg is checked by the machine at call time — head pipeline green,
 * approval label(s) present, zero unresolved threads (COUNTED, never read
 * off `blocking_discussions_resolved`), no closing
 * keyword in EITHER channel GitLab scans (title/description AND every
 * commit message in the range), and an explicit full 40-character `sha`
 * read from the MR itself. Un-drafting happens INSIDE this call, only after
 * every other leg has already passed — never a separate step a caller could
 * forget (this Task's own "Why": Issue #243's own run, where the
 * closing-keyword leg fired once and was caught only because a separate
 * guard script happened to be run first).
 *
 * ARCHITECT-ONLY (workflow.md §6: "marking an MR ready and merging it is the
 * Architect's own action"). Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in
 * the SAME commit that adds this module — server.cjs's own tool-registry
 * doc comment ("Route the new tool name in the SAME commit that adds its
 * module") — and deliberately absent from every non-Architect role's own
 * ROLE_TOOL_MATRIX entry.
 *
 * THE PIPELINE LEG COVERS THE HEAD PIPELINE AND THE NEWEST BRANCH (`push`)
 * PIPELINE, EACH ONLY WHEN IT IS OF THE MR'S HEAD SHA (#949, child of Issue
 * #946; #980 for the sha rule on the head pipeline): a consumer whose
 * layer job runs only in merge-request pipelines makes a one-job MR pipeline
 * the head pipeline while the rest of CI runs only in the branch pipeline of
 * the same commit, so the head pipeline alone can be green over a red or
 * running branch pipeline. Every covered pipeline must be `success`; the wait,
 * the awaiting-action refusal and the barrier lookup below apply to each. See
 * `tools/lib/merge-gate.cjs`'s `resolveCoveredPipelines` for the exact
 * selection (other shas are never covered; none of the head sha yet -> this
 * call WAITS for one on the call-wide budget below, then refuses retryably with
 * rule `"pipeline-running"` naming the head sha, never calling the merge API).
 *
 * THE PIPELINE WAIT IS MANDATORY, NEVER AN OPT-OUT (agent-core Task #634,
 * child of Issue #632) — BUT ONLY FOR A GENUINELY RUNNING/DELAYED PIPELINE
 * (agent-core Task #638, child of Issue #636, narrows this). Before Task
 * #634, a still-running head pipeline (or a still-running declared barrier
 * job, see below) was refused on sight, leaving whatever called this tool to
 * invent its own wait — which cost a manual wait one milestone and stalled a
 * release checklist step. Now: head pipeline in the `running` or `delayed`
 * group (`created`/`waiting_for_resource`/`preparing`/`pending`/`running`/
 * `scheduled`) -> this call WAITS, polling until terminal, rather than
 * refusing; terminal and genuinely `failed`/`canceled`/`skipped` -> still
 * refuses exactly as before, rule `"pipeline"`, byte-for-byte unchanged
 * message/shape; terminal-for-waiting but `manual`/`blocked` (the
 * `awaiting-action` group, Task #638) -> refuses IMMEDIATELY, never waited
 * on, with its own DISTINCT rule `"pipeline-awaiting-action"` naming the
 * blocking job(s) — a pipeline parked here will never move on its own, so
 * "call again" would be the wrong answer; the call's own ceiling reached
 * while still GENUINELY non-terminal (running/delayed) -> a DISTINCT,
 * machine-readable outcome (rule `"pipeline-running"`) carrying
 * `pipelineId`/`status`/`statusGroup`/`elapsedSeconds`/`pollCount`/`webUrl`
 * and saying "still running, call mr_merge again" — never collapsed into the
 * terminal refusal above ("not finished" and "finished badly" are different
 * facts about the world) and never confused with the awaiting-action refusal
 * (that one is immediate, never reached after a timeout). The declared-
 * barrier-jobs leg's own "still running" bucket waits the SAME way, on the
 * SAME call-wide budget (see `tools/lib/merge-gate.cjs`'s
 * `evaluateBarrierLeg`/`evaluatePipelineStatusLegWait`, and
 * `tools/lib/pipeline-poll.cjs` for the shared clamp-to-deadline loop and
 * the shared five-group status classification both legs are built from —
 * never a second implementation of any part of it). Repeat-calling
 * `mr_merge` is the NORMAL mode this design assumes for a genuinely running/
 * delayed pipeline, not an error path — the same shape the barrier leg's own
 * phase-1/phase-2 split already had. THERE IS NO ARGUMENT ANYWHERE ON THIS
 * TOOL TO SKIP OR SHORTEN THIS WAIT: that omission is deliberate, the entire
 * point of Task #634. `mr_merge_checks` (`tools/mr-merge-checks.cjs`) is a
 * read-only DRY RUN and never waits — it calls the plain, synchronous,
 * non-waiting siblings of both legs and reports the pipeline's/barrier's
 * CURRENT state, returning immediately (it DOES make one extra, non-waiting
 * read to name the blocking job(s) when the pipeline itself is in the
 * `awaiting-action` group — see `evaluatePipelineStatusLeg`'s own doc
 * comment).
 *
 * DECLARED BARRIER JOBS (#624, child of Issue #620) — an OPTIONAL, per-
 * project "barrier": { "jobs": [<job names>] } key in this project's own
 * config (policy.cjs's PROJECT_CONFIG_SCHEMA/validateProjectConfig).
 * Absent, or an empty "jobs" array, means this project declares no barrier
 * and this call behaves byte-for-byte as it always has. When declared, this
 * leg runs a genuine CI check for each named job by reading that job's OWN
 * individual status in the MR's head pipeline — deliberately never the
 * pipeline's own AGGREGATE status for these jobs, and this is the whole
 * reason the leg exists rather than leaning on the ordinary "pipeline
 * green" leg alone: #623's own measurement (recorded on parent Issue #620)
 * found that an unplayed `when: manual`, `allow_failure: false` job reports
 * pipeline status "manual" (GitLab's own merge gate already refuses on
 * this, independently, once only_allow_merge_if_pipeline_succeeds is on —
 * this leg is a second, independent line, not the only one), but ALSO found
 * the one case aggregate status can never catch: a job whose "rules:"
 * stopped matching is simply ABSENT from the pipeline, and the pipeline's
 * own status still reads "success" once nothing else failed either — never
 * treated as a pass here. Because a single call cannot block for the length
 * of a CI run, the check is driven across REPEATED calls and is idempotent
 * by construction — a call whose declared jobs are still sitting unplayed
 * plays them (`POST .../jobs/:id/play`) and refuses without merging
 * ("barrier-started"); a later call against the same MR reads their
 * now-terminal (or still-running) status and either merges, WAITS on the
 * same call-wide budget the ordinary pipeline leg uses before refusing
 * ("barrier-running" — agent-core Task #634: this no longer refuses on
 * sight the instant it is reached, it polls first), or refuses and posts an
 * MR thread naming every failed job with a link ("barrier-failed"); a
 * declared job missing from
 * the pipeline entirely refuses as "barrier-broken" regardless of the
 * others' state. See tools/lib/merge-gate.cjs's own evaluateBarrierLeg() doc
 * comment for the full state machine and precedence across multiple declared
 * jobs (agent-core Task #630 extracted it there, so mr_merge_checks can
 * share the identical decision logic) — INCLUDING
 * rework r1's own guard (#624): this leg never plays an expensive barrier
 * job while some OTHER, undeclared job in the same pipeline has already
 * genuinely failed (refuses on rule "pipeline" instead, naming the real
 * offender) — the whole point of the tier is to pay that cost at most once,
 * never on a branch that was not otherwise ready.
 *
 * WHICH LEGS APPLY COMES FROM THE CALLER, NEVER A HARDCODED LIST (#256's own
 * Scope line): `requireQaPassed` is a REQUIRED boolean argument — this
 * module has no opinion of its own on whether a project's route includes a
 * QA pass, and refuses to guess a default. A project with no QA route calls
 * this with `requireQaPassed:false`; one that does, `true`.
 *
 * EVERY LEG IS CHECKED BEFORE ANY MUTATION. A single failing leg refuses the
 * whole call, naming exactly that leg (`rule`) and the reason — nothing is
 * un-drafted and nothing is merged unless every applicable leg already
 * passed. Legs are evaluated in a fixed order (state, pipeline exists,
 * branch-currency (#693), barrier, pipeline status, approval,
 * not-applicable-diff, unresolved threads, closing keywords, sha) and the
 * first failure refuses immediately; this is "each leg checked in isolation"
 * from this Task's own Oracle line, not "every leg batch-reported at once".
 *
 * REVIEW::NOT-APPLICABLE — CHECKED, NEVER TAKEN ON TRUST (#516). The
 * approval leg accepts EITHER `policy.APPROVAL_LABEL_BY_ROLE.reviewer`
 * (review::approved) OR `policy.REVIEW_NOT_APPLICABLE_LABEL`
 * (review::not-applicable) — the Architect-only carve-out for a
 * measurement-only MR, where the entire value of the diff is a measurement
 * no independent re-run could add anything to
 * (`.claude/workflow_overrides.md` §6/§11). Honouring the second label on
 * trust would make it a self-signed waiver of the merge gate, so whenever it
 * is the label actually satisfying this leg (review::approved absent),
 * mr_merge ADDITIONALLY compares the MR's own changed paths — mined the same
 * way `report-mining.cjs`'s own `code` field is, from `mr.diff_refs.base_sha`/
 * `head_sha` via `GET .../merge_requests/:iid/diffs`, never the branch name (stays
 * correct after the branch is deleted post-merge) — against
 * `tools/lib/merge-gate.cjs`'s `resolveLogicPaths()` list, and refuses, naming
 * the first offending path, the list applied and its source. The list is the
 * project's own `reviewNotApplicable.logicPaths` when its config declares one
 * (Task #864, MCP-CONF-12), else the built-in default: `tooling/`, `core/`,
 * `stack/` and `bootstrap.sh` itself. A measurement MR
 * legitimately carries only records produced by running existing scripts —
 * a baseline file, a measured population under `docs/`, the MR's own text —
 * so this check is what keeps the label from becoming a general escape
 * hatch. The built-in default is THIS repository's own layout (agent-core
 * dogfoods its own tooling, `AGENTS.md` Part 2 §1), hardcoded the identical
 * way `DEFAULT_REVENDOR_BRANCH_PATTERN` above already is.
 *
 * COMPLETE CHANGED-PATH READ (#516 rework r1, reworked by Task #1162). The leg never trusts a capped list:
 * GitLab's `repository/compare` is cut at 1000 entries and reports `changes_count` as "N+" past the instance diff
 * limits, so reading it refused every large MR permanently. The paths now come from the paginated
 * `GET /merge_requests/:iid/diffs` (`mr-support.cjs`'s `readMrChangedDiffs`, shared with the doc-first gate):
 * walked to the end (exhausting the page bound is a refusal naming it), the MR is re-read afterwards and its
 * `diff_refs.head_sha` must still be the head judged, and `changes_count` (live-verified by `contract-check.cjs`'s
 * `rest-merge-request` point) must be a number equal to the list length or an overflow "N+" matched by at least N
 * entries. Anything else — missing count, short read, moved head, unreadable response — refuses the leg.
 *
 * Footnote (Task #524): `diffs[]` entries also carry their own
 * `collapsed`/`too_large` flags (Task #524, `report-mining.cjs`'s
 * `diffBodyOmitted`) — irrelevant to this leg's own file-count check, but
 * the earlier claim above ("no flag of its own") is incomplete without this
 * pointer.
 *
 * SOURCE-BRANCH REMOVAL AND LOCAL GIT CLEANUP ARE REPORTED, NEVER PERFORMED
 * (Out of scope: "Anything git-side": the remote branch
 * may already be gone if the project/MR is configured to remove it on
 * merge, and the LOCAL branch always needs its own cleanup regardless).
 * This tool's success result surfaces whatever GitLab's own merge response
 * reports for source-branch removal and says so in plain words — it never
 * probes whether the branch still exists and never runs `git` itself.
 *
 * THE TARGET BRANCH'S OWN PIPELINE, AFTER THE MERGE, IS OUT OF SCOPE
 * (agent-core Task #634's own dispatch) — this tool never waits on it.
 * Nothing in this project gates on the default branch's own post-merge
 * pipeline, so waiting on it here would burn this call's own wait budget
 * for nothing; a project that ever needs that wait makes its own separate
 * decision, with its own default.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 * This matters MORE here than in any sibling tool: mr_merge is
 * Architect-only, so a caller that could still smuggle in an arbitrary
 * "role" would defeat that narrowing entirely.
 *
 * RE-VENDOR EXEMPTION (#313, following #312's DEFAULT_REVENDOR_BRANCH_PATTERN):
 * the `approval` leg (review::approved, and qa::passed when requireQaPassed
 * is true) is skipped WHEN, AND ONLY WHEN, the MR's own source_branch
 * matches `policy.cjs`'s DEFAULT_REVENDOR_BRANCH_PATTERN — imported here,
 * never re-spelled, so there is exactly one place this project's re-vendor
 * branch shape is written down. WHY the carve-out exists, not just that it
 * does: a re-vendor MR's diff is machine-generated by bootstrap.sh's own
 * apply.sh (a VENDORED-header bump plus the regenerated
 * .claude/instructions.yml manifest) — there is no reviewer to earn the
 * label from, and hand-adding it anyway signs "reviewed" on a diff nobody
 * reviewed, which is worse than not requiring the label at all. Every other
 * leg — MR state, green head pipeline, zero unresolved threads, no closing
 * keyword, explicit full sha — stays exactly as it is for a re-vendor MR
 * too: this exemption narrows WHO must have signed off, never whether the
 * diff itself is sound.
 */

'use strict';

const ctxLib = require('../context.cjs');
const policy = require('../policy.cjs');
const mergeGate = require('./lib/merge-gate.cjs');
const pipelinePoll = require('./lib/pipeline-poll.cjs');
const { createCall, createGate, CallStoppedError } = require('../call-context.cjs');

// The call's total budget for changing anything, from its start (MCP-MR-58): half the 1800 s after which a client was
// seen to abort a silent call, and far above a normal call, its pipeline wait included.
const CALL_BUDGET_MS = 900 * 1000;
// One run per MR in this process (MCP-MR-60): mrIid -> {startedAt, step, signal}.
const runs = new Map();

// Same un-drafting prefix mr-update.cjs/mr-create.cjs already recognise —
// stripped (never merely matched) here, since this tool is the one place
// that actually removes it.
const DRAFT_STRIP_RE = /^(draft:|wip:)\s*/i;
const NUL = String.fromCharCode(0);

// The declared-barrier-jobs leg's own bucketing statuses/precedence, and the
// review::not-applicable diff check's own path rules, now live in the shared
// evaluator (tools/lib/merge-gate.cjs, agent-core Task #630) — this module
// no longer defines a second copy of either. See that file's own header for
// the full design; this module only orchestrates it, in the exact order it
// always evaluated these legs in.

function containsNul(value) {
  return typeof value === 'string' && value.indexOf(NUL) !== -1;
}

/** Converts one merge-gate.cjs leg-result ({ok:false, rule, reason, ...extra}) into this tool's own wire refusal — the SAME shape refusal() has always produced. */
function refusal(rule, reason, extra) {
  const payload = Object.assign({ rule, reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_merge refused (${rule}): ${reason}\n${JSON.stringify(payload)}` }] };
}

/** `legResult` is one of merge-gate.cjs's `{ok:false, rule, reason, ...extra}` objects — never called on an `ok:true` result. */
function refusalFromLeg(legResult) {
  const { ok: legOk, notApplicable, rule, reason, ...extra } = legResult;
  return refusal(rule, reason, extra);
}

module.exports = {
  name: 'mr_merge',
  description:
    'The merge gate as one refusable call (Architect-only). Call with mrIid and requireQaPassed (whether this ' +
    'project\'s route includes a QA pass; required, never assumed). It checks that the head pipeline and the newest push pipeline of the source branch for its sha are green, ' +
    'review::approved or review::not-applicable is on the MR (and qa::passed when requireQaPassed is true), no ' +
    'discussion thread is unresolved, no closing keyword is in the MR ' +
    'title/description or any commit message in the range, the MR\'s own full sha is explicit, and the source ' +
    'branch contains the target branch\'s current tip (when it does not: merge the target into the source branch, ' +
    'wait for the new pipeline, call again). Only when every applicable leg passes does it un-draft the MR (if ' +
    'needed) and merge; otherwise it refuses naming the first failing leg and merges nothing. Source-branch ' +
    'removal and local cleanup are reported, never performed. ' +
    'A running or delayed head pipeline is waited on, never refused on sight (no argument skips the wait): ' +
    'rule "pipeline-running" means it is still going or not created yet, and calling again is normal, but only after ' +
    'a call has returned. A manual/blocked pipeline is refused at once as ' +
    '"pipeline-awaiting-action", naming the jobs to play. ' +
    'review::not-applicable is checked, never taken on trust: it is refused when the MR touches executable ' +
    'logic (the project\'s reviewNotApplicable.logicPaths, else tooling/, core/, stack/, bootstrap.sh; the refusal ' +
    'names the list and its source) or its diff cannot be confirmed complete. A re-vendor MR ' +
    '(source branch chore/agent-core-vX.Y.Z) skips the review and qa legs. ' +
    'When the project declares barrier jobs, each is checked individually in each pipeline: an unplayed one ' +
    'is played and the call refuses ("barrier-started") until you call again after it finishes; a failed one ' +
    'posts an MR thread naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to merge.' },
      requireQaPassed: {
        type: 'boolean',
        description:
          'Whether this project\'s route includes a QA pass (the qa::passed leg applies) — REQUIRED, never assumed: ' +
          'comes from the caller\'s own knowledge of the project\'s route, not a hardcoded default.',
      },
    },
    required: ['mrIid', 'requireQaPassed'],
    additionalProperties: false,
  },
  async handler(args, call = createCall()) {
    const a = args || {};

    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('args', '"mrIid" must be a positive integer.');
    if (typeof a.requireQaPassed !== 'boolean') {
      return refusal('args', '"requireQaPassed" is required and must be a boolean — this project\'s route is never assumed.');
    }

    const other = runs.get(a.mrIid);
    if (other !== undefined) {
      // A cancelled run never gets a response, so "after it has returned" would name something no caller can see.
      const next = other.signal.aborted
        ? 'That call was cancelled and is still finishing a request already sent; it sends no further one. Call ' +
          'again in a few seconds (a request can take up to 30 s).'
        : 'Call again only after it has returned.';
      return refusal(
        'already-running',
        `a mr_merge for MR !${a.mrIid} is already running in this server since ${other.startedAt}, current step: ` +
          `${other.step}. ${next}`,
        { startedAt: other.startedAt, step: other.step },
      );
    }
    const run = { startedAt: new Date(call.startedAt).toISOString(), step: 'mr-state', signal: call.signal };
    runs.set(a.mrIid, run);
    const step = (name) => {
      run.step = name;
      call.progress(`mr_merge !${a.mrIid}: ${name}`);
    };
    // Every request goes through this gate, so no change can follow an abort or the budget (MCP-MR-57, -58).
    const gate = createGate(call, { budgetMs: CALL_BUDGET_MS });

    const merge = () => ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient({ beforeRequest: gate.beforeRequest });
      const basePath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);

      let mr;
      step('mr-state');
      try {
        const res = await client.rest({ method: 'GET', path: basePath });
        mr = res.json;
        // New field read here? scripts/contract-check.cjs's
        // violationsForRest* / violationsForWorkItems* must be re-derived
        // (see that file's own header) — #289 rework r3, line 513.
      } catch (err) {
        return refusal('mr-state', `could not fetch MR !${a.mrIid}: ${err.message}`);
      }

      // Every leg below is evaluated by the SAME functions mr_merge_checks
      // calls (tools/lib/merge-gate.cjs, agent-core Task #630) — this module
      // only orchestrates them, in the exact order and short-circuit-on-
      // first-failure shape it always used, and converts the first failing
      // result into this tool's own wire refusal.

      // A merge sent before an abort cannot be taken back: the next call reports it, not an error (MCP-MR-59).
      if (mr && mr.state === 'merged') {
        return ctxLib.textResult(
          `OK: mr_merge: !${a.mrIid} is already merged (merge_commit_sha: ${mr.merge_commit_sha}). This call changed nothing.`,
        );
      }

      // ---- leg: MR must still be open ---------------------------------
      const stateResult = mergeGate.evaluateMrStateLeg(mr, a.mrIid);
      if (!stateResult.ok) return refusalFromLeg(stateResult);

      // A single, call-wide WAIT BUDGET (agent-core Task #634) — computed
      // ONCE, as an absolute deadline, and shared by every leg below that
      // might need to wait (the wait for a pipeline of the head sha to exist,
      // the declared-barrier-jobs leg, then the ordinary pipeline-status leg):
      // a leg that already spent most of it leaves the next one a genuinely
      // smaller remainder, rather than each independently getting a fresh
      // allowance and the two summing past the harness's own measured
      // per-call ceiling (see tools/lib/pipeline-poll.cjs's own header).
      // `MR_MERGE_WAIT_BUDGET` is NOT reachable from this tool's own
      // inputSchema — there is no caller-facing way to shrink or skip it; see
      // that Task's own §6, "No opt-out".
      const waitDeadlineMs = Date.now() + pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds * 1000;
      const waitPollIntervalSeconds = pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds;

      // ---- covered pipelines (#949, #980): the head pipeline plus the newest
      // push pipeline of the source branch, each only when it is of the MR's
      // head sha. Read-only; an API failure reading the branch pipelines
      // refuses. None yet (GitLab has not created the pipeline of a fresh
      // push): WAIT for one on the call-wide budget, then refuse retryably.
      step('pipeline');
      const coveredResult = await mergeGate.resolveCoveredPipelines({ client, projectId, mr, mrIid: a.mrIid });
      if (!coveredResult.ok) return refusalFromLeg(coveredResult);
      let covered = coveredResult.covered;
      if (covered.length === 0) {
        // A head with no pipeline is waited on only within the bounded grace
        // period after its push (MCP-MR-47); past it nothing will appear on
        // its own, so refuse at once with the next step instead of waiting.
        const pushedAtMs = await mergeGate.readHeadPushedAtMs({ client, mrPath: basePath, headSha: mr.sha });
        const grace = mergeGate.headGraceState(pushedAtMs);
        if (grace.pastGrace) return refusalFromLeg(mergeGate.evaluateNoCoveredPipelineLeg(mr, a.mrIid, grace));
        const appeared = await mergeGate.waitForCoveredPipelines({
          client, projectId, mr, mrIid: a.mrIid, mrPath: basePath,
          deadlineMs: waitDeadlineMs, pollIntervalSeconds: waitPollIntervalSeconds, pushedAtMs, call,
        });
        if (!appeared.ok) return refusalFromLeg(appeared);
        covered = appeared.covered;
      }
      // A skipped covered pipeline can never turn green by waiting: refuse it
      // here, before the currency and barrier legs, with the next step (MCP-MR-47).
      const skippedResult = mergeGate.evaluateSkippedCoveredLeg(covered, a.mrIid, mr.sha);
      if (!skippedResult.ok) return refusalFromLeg(skippedResult);

      // ---- leg: source branch carries the target's current tip (#693) ----
      // Before the barrier leg on purpose: that leg PLAYS an expensive CI
      // job, which must never be paid for on a stale branch that has to be
      // re-merged and re-piped anyway. Read-only; an API failure refuses.
      step('branch-currency');
      const currencyResult = await mergeGate.evaluateBranchCurrencyLeg({ client, projectId, mr, mrIid: a.mrIid });
      if (!currencyResult.ok) return refusalFromLeg(currencyResult);

      // ---- legs: doc-first (stack/docs layer, Task #749) -----------------
      // Read-only; every leg is not-applicable unless .claude/docs-facts.json
      // exists at the MR base or head (MCP-MR-43). Before the barrier leg for the same reason the
      // currency leg is: a doc-first refusal must never cost a barrier run.
      step('doc-first');
      const docFirstConfig = ctxLib.getProjectConfig();
      const docFirstLegs = await mergeGate.evaluateDocFirstLegs({
        client, projectId, mr, mrIid: a.mrIid, naming: docFirstConfig.naming, call,
      });
      for (const docFirstLeg of docFirstLegs) {
        if (!docFirstLeg.result.ok) return refusalFromLeg(docFirstLeg.result);
      }

      // ---- leg: declared barrier jobs (#624, child of Issue #620) --------
      // OPTIONAL: this project's own config may declare "barrier": { "jobs":
      // [...] } — see merge-gate.cjs's own evaluateBarrierLeg() doc comment
      // for why this runs BEFORE the ordinary pipeline-status check below,
      // not instead of it. Absent, or an empty "jobs" array, means this
      // project declares no barrier at all: evaluateBarrierLeg() itself
      // reports "not applicable" and this call behaves byte-for-byte as it
      // always has — this property is asserted by a test. `dryRun: false`:
      // this is the real gate, so a still-playable job is actually played.
      // A declared job still "running" WAITS (agent-core Task #634) rather
      // than refusing on sight — `deadlineMs`/`pollIntervalSeconds` below
      // are what makes that leg wait on the SAME budget as the ordinary
      // pipeline-status leg right after it.
      const barrierConfig = ctxLib.getProjectConfig().barrier;
      const barrierJobNames = barrierConfig && Array.isArray(barrierConfig.jobs) ? barrierConfig.jobs : [];
      step('barrier');
      const barrierResult = await mergeGate.evaluateBarrierLeg({
        client, projectId, pipelines: covered, barrierJobNames, mrIid: a.mrIid, dryRun: false,
        deadlineMs: waitDeadlineMs, pollIntervalSeconds: waitPollIntervalSeconds, call,
      });
      if (!barrierResult.ok) return refusalFromLeg(barrierResult);
      // Every declared job is green (or no barrier is declared) — fall
      // through. The ordinary pipeline-status-success check right below
      // still applies: some OTHER, undeclared job in this same pipeline
      // could still be what keeps it from "success".

      // A non-terminal head pipeline WAITS here too (agent-core Task #634)
      // instead of refusing — `evaluatePipelineStatusLegWait`, never the
      // plain synchronous `evaluatePipelineStatusLeg` mr_merge_checks still
      // uses (that dry run must never block — this Task's own §5).
      step('pipeline status');
      const pipelineStatusResult = await mergeGate.evaluateCoveredPipelinesLegWait({
        client, projectId, covered, mrIid: a.mrIid,
        deadlineMs: waitDeadlineMs, pollIntervalSeconds: waitPollIntervalSeconds, call,
      });
      if (!pipelineStatusResult.ok) return refusalFromLeg(pipelineStatusResult);

      // ---- leg: approval label(s) ----------------------------------------
      // Skipped entirely for a re-vendor MR (source branch matching
      // policy.cjs's DEFAULT_REVENDOR_BRANCH_PATTERN, imported not
      // re-spelled — see this module's own header, #313): a
      // bootstrap.sh/apply.sh vendor diff has no reviewer to earn
      // review::approved from, and the same reasoning covers qa::passed
      // when requireQaPassed is true.
      const isRevendorMr = policy.DEFAULT_REVENDOR_BRANCH_PATTERN.test(String(mr.source_branch || ''));
      // #516: accepts review::approved OR review::not-applicable — see
      // merge-gate.cjs's own header for why the second one is a CHECKED
      // carve-out, never taken on trust.
      step('approval');
      const approvalResult = mergeGate.evaluateApprovalLeg({ mr, requireQaPassed: a.requireQaPassed, isRevendorMr });
      if (!approvalResult.ok) return refusalFromLeg(approvalResult);
      const usedNotApplicable = approvalResult.usedNotApplicable === true;

      // ---- leg: review::not-applicable is CHECKED against the diff, never
      // taken on trust (#516) ----------------------------------------------
      step('not-applicable-diff');
      const notApplicableDiffResult = await mergeGate.evaluateNotApplicableDiffLeg({
        client, projectId, mr, usedNotApplicable, mrIid: a.mrIid,
      });
      if (!notApplicableDiffResult.ok) return refusalFromLeg(notApplicableDiffResult);

      // ---- leg: a baseline change needs the Architect's "look accepted" record (stack/ui only; MCP-LOOK-4) ----
      step('baseline-look-accepted');
      const lookAcceptedResult = await mergeGate.evaluateBaselineLookAcceptedLeg({ client, projectId, mr, mrIid: a.mrIid });
      if (!lookAcceptedResult.ok) return refusalFromLeg(lookAcceptedResult);

      // ---- leg: zero unresolved threads, COUNTED -----
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292.
      step('unresolved-threads');
      const unresolvedResult = await mergeGate.evaluateUnresolvedThreadsLeg({ client, basePath, mrIid: a.mrIid });
      if (!unresolvedResult.ok) return refusalFromLeg(unresolvedResult);

      // ---- leg: no closing keyword in EITHER channel ----------------------
      step('closing-keyword');
      const closingKeywordResult = await mergeGate.evaluateClosingKeywordLeg({ client, basePath, mr, mrIid: a.mrIid });
      if (!closingKeywordResult.ok) return refusalFromLeg(closingKeywordResult);

      // ---- leg: explicit full 40-character sha, read from the MR itself --
      const shaResult = mergeGate.evaluateShaLeg(mr, a.mrIid);
      if (!shaResult.ok) return refusalFromLeg(shaResult);
      const sha = shaResult.sha;

      // =====================================================================
      // Every applicable leg passed. From here on this call mutates GitLab —
      // un-draft first (only if needed), then merge.
      // =====================================================================

      let undrafted = false;
      if (mr.draft === true) {
        const newTitle = String(mr.title || '').trim().replace(DRAFT_STRIP_RE, '');
        if (containsNul(newTitle)) {
          return refusal('undraft', 'the un-drafted title would contain a NUL byte.');
        }
        let undraftRes;
        step('un-draft');
        try {
          undraftRes = await client.rest({
            method: 'PUT',
            path: basePath,
            body: { title: newTitle },
            verify: { expected: newTitle, refetch: { method: 'GET', path: basePath, extract: (json) => json.title } },
          });
        } catch (err) {
          return refusal('undraft', `GitLab rejected un-drafting MR !${a.mrIid}: ${err.message}`);
        }
        if (undraftRes.json.draft !== false) {
          return refusal(
            'undraft',
            `GitLab still reports MR !${a.mrIid} as draft after removing the Draft/WIP prefix — refusing to merge.`,
          );
        }
        undrafted = true;
      }

      let mergeRes;
      step('merge');
      try {
        mergeRes = await client.rest({ method: 'PUT', path: `${basePath}/merge`, body: { sha } });
      } catch (err) {
        return refusal('merge', `GitLab rejected the merge of MR !${a.mrIid}: ${err.message}`);
      }

      const merged = mergeRes.json || {};
      // Reported, never performed (Out of scope: "Anything git-side"): whatever
      // GitLab's own response says about
      // source-branch removal, surfaced as-is — this tool never checks
      // whether the remote branch still exists and never touches the local
      // one.
      const sourceBranchRemovalFlag =
        merged.force_remove_source_branch !== undefined ? merged.force_remove_source_branch : merged.remove_source_branch;

      return {
        isError: false,
        content: [
          {
            type: 'text',
            text:
              `OK: mr_merge merged !${a.mrIid} (state: ${merged.state}, merge_commit_sha: ${merged.merge_commit_sha}, ` +
              `undrafted: ${undrafted}, sourceBranchRemovalFlag: ${sourceBranchRemovalFlag}). Local branch cleanup and ` +
              'confirming the remote branch is actually gone are NOT performed by this tool (git-side, out of scope) — ' +
              'check before assuming either way.',
          },
        ],
      };
    });

    try {
      const result = await merge();
      // The gate's refusal wins over whatever wording the code around the refused request gave it.
      return gate.stopped === null ? result : refusal(gate.stopped.rule, gate.stopped.message);
    } catch (err) {
      if (err instanceof CallStoppedError) return refusal(err.rule, err.message);
      throw err;
    } finally {
      runs.delete(a.mrIid);
    }
  },
};
