// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-merge-checks.cjs — the "mr_merge_checks" tool (agent-core Task
 * #630, child of Issue #628). A READ-ONLY DRY RUN of the merge gate
 * `mr_merge` (tools/mr-merge.cjs) enforces: every leg `mr_merge` evaluates
 * is evaluated HERE TOO, but instead of refusing on the first failure and
 * merging on an all-clear, this tool NEVER MUTATES ANYTHING and reports the
 * complete verdict — every leg that passes, every leg that fails, and every
 * leg that does not apply to this MR/project, plus GitLab's OWN mergeability
 * check list as a separate, clearly-labelled section.
 *
 * ONE EVALUATOR, TWO CALLERS — THE LOAD-BEARING PROPERTY. Every leg's own
 * decision logic (what makes it pass, fail, or not apply, and the exact
 * message/extra fields) lives in `tools/lib/merge-gate.cjs`, the SAME module
 * `tools/mr-merge.cjs` calls. This file never re-derives what a leg means —
 * it only orchestrates the SAME functions differently (evaluate every leg,
 * never stop at the first failure) and renders the result. See
 * merge-gate.cjs's own header for the full design and why this and mr_merge
 * are two ORCHESTRATIONS of one evaluator, not two implementations.
 *
 * THE PIPELINE ROW COVERS THE HEAD PIPELINE AND THE NEWEST BRANCH (`push`)
 * PIPELINE FOR THE MR'S HEAD SHA (#949), exactly as mr_merge does (one
 * evaluator, `tools/lib/merge-gate.cjs`): still ONE row, rule "pipeline"; the
 * first covered pipeline that is not `success` decides it, naming that
 * pipeline's id, URL and whether it is the head or the branch pipeline. It
 * never waits for a running one.
 *
 * READ-ONLY MEANS READ-ONLY (workflow_overrides.md §6's own doctrine for a
 * measurement-only diagnostic, restated here for a measurement-only READ):
 * no merge, no un-draft, no label, no `job_play`, no note. The one leg that
 * could otherwise mutate — the declared-barrier-jobs leg — is called with
 * `dryRun: true`: a still-playable declared job is reported as such, never
 * played, and a failed declared job's rework thread is never posted. See
 * merge-gate.cjs's own `evaluateBarrierLeg()` for the exact contract.
 *
 * THREE STATES PER LEG, NEVER TWO (this Task's own §2). Every leg entry in
 * the output carries a `status` of exactly one of `"pass"`, `"fail"`, or
 * `"not-applicable"` — a leg that does not apply to this MR/project (no
 * barrier declared, a re-vendor MR's approval leg, review::not-applicable
 * not the label satisfying approval) is NEVER reported as "passing": that
 * would read as a green light for a check this project's own route never
 * even ran.
 *
 * TWO DISTINCT AUTHORITIES, TWO SECTIONS. `legs` is this project's OWN
 * methodology legs (the ones `mr_merge` itself enforces). `host` is GitLab's
 * OWN mergeability-check list (`tools/lib/mergeability-checks.cjs`, the
 * shape agent-core Task #629 measured live against this instance) — folded
 * in as its own top-level key, never merged indistinguishably into `legs`:
 * a reader needs to know which authority is refusing. Every host-side entry
 * is rendered VERBATIM (`identifier`/`status` exactly as GitLab returned
 * them) — `INACTIVE` (the host's own not-applicable representation) and
 * `CHECKING` (mid-decision) are each their own state, never collapsed into
 * this tool's own pass/fail/not-applicable vocabulary.
 *
 * PERMISSIONS — WIDER THAN mr_merge, BY DESIGN (this Task's own §5).
 * `mr_merge` is Architect-only because merging is the Architect's own act
 * (workflow.md §6). This tool merges nothing — it is a read-only diagnostic,
 * the same class of operation READ_TOOLS already grants to every dispatched
 * role. Routed into `policy.cjs`'s `READ_TOOLS` in the SAME commit that adds
 * this module, per server.cjs's own tool-registry doc comment. See
 * `policy.cjs`'s own comment at that entry for the two concrete cases this
 * milestone's own run found (a Coder unable to see why its own MR would not
 * merge; a Coder unable to post its own measurement because comment_post is
 * Architect-only) that argue for this — this is a DECISION recorded there
 * and in this Task's own handoff for the Architect to confirm, not a
 * silent choice.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument (#258,
 * session identity, the same discipline every sibling tool in this family
 * already follows).
 */

'use strict';

const ctxLib = require('../context.cjs');
const policy = require('../policy.cjs');
const mergeGate = require('./lib/merge-gate.cjs');
const { createCall, createGate } = require('../call-context.cjs');
const { fetchMergeabilityChecks } = require('./lib/mergeability-checks.cjs');

function refusal(rule, reason, extra) {
  const payload = Object.assign({ rule, reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_merge_checks refused (${rule}): ${reason}\n${JSON.stringify(payload)}` }] };
}

/** Converts one merge-gate.cjs leg-result ({ok, rule, reason?, notApplicable?, ...extra}) into this tool's own `{leg, rule, status, reason?, extra?}` report row. Three states, never two — see this module's own header. */
function toLegEntry(leg, result) {
  const { ok: resultOk, notApplicable, rule, reason, ...extra } = result;
  const status = notApplicable ? 'not-applicable' : resultOk ? 'pass' : 'fail';
  const entry = { leg, rule, status };
  if (reason !== undefined) entry.reason = reason;
  if (Object.keys(extra).length > 0) entry.extra = extra;
  return entry;
}

module.exports = {
  name: 'mr_merge_checks',
  description:
    'A read-only dry run of the mr_merge gate. Call with mrIid and requireQaPassed (whether the project\'s ' +
    'route includes a QA pass; required, never assumed, exactly as for mr_merge). It evaluates every leg ' +
    'mr_merge evaluates and reports pass / fail / not-applicable for EACH, instead of refusing on the first ' +
    'failure. It merges nothing, un-drafts nothing, adds no label, plays no CI job, posts no MR thread, and ' +
    'never waits on a running pipeline. ' +
    'Legs: MR state/draft; head pipeline and newest push pipeline (same sha) status (a manual/blocked pipeline is a fail with rule ' +
    '"pipeline-awaiting-action" naming the blocking jobs); branch currency; declared barrier jobs (reported, ' +
    'never played); approval (review::approved / review::not-applicable, and qa::passed when requireQaPassed), ' +
    'both under rule "approval"; the review::not-applicable diff check (the project\'s reviewNotApplicable.logicPaths, else the built-in list; a refusal names the list and its source); unresolved-thread count; closing ' +
    'keywords in the MR title/description and every commit in the range. ' +
    'A leg that does not apply (no barrier declared, a re-vendor MR\'s approval leg, requireQaPassed false) is "not-applicable", never "pass", and never blocks. GitLab\'s own ' +
    'mergeability checks come back verbatim in a separate "host" section, independent of "legs".',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to check.' },
      requireQaPassed: {
        type: 'boolean',
        description:
          'Whether this project\'s route includes a QA pass (the qa::passed half of the approval leg applies) — ' +
          'REQUIRED, never assumed, matching mr_merge\'s own argument exactly.',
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

    // An aborted call starts no further request (MCP-MR-57).
    const gate = createGate(call);
    const step = (name) => call.progress(`mr_merge_checks !${a.mrIid}: ${name}`);

    const result = await ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient({ beforeRequest: gate.beforeRequest });
      const basePath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);

      let mr;
      step('mr-state');
      try {
        const res = await client.rest({ method: 'GET', path: basePath });
        mr = res.json;
      } catch (err) {
        return refusal('mr-state', `could not fetch MR !${a.mrIid}: ${err.message}`);
      }

      const legs = [];

      // ---- leg: MR must still be open ---------------------------------
      legs.push(toLegEntry('mr-state', mergeGate.evaluateMrStateLeg(mr, a.mrIid)));

      // ---- leg: head pipeline (exists + status, ONE row — mr_merge's own
      // "pipeline" rule covers both original checks) ----------------------
      // Covered pipelines (#949): the head pipeline plus the newest push
      // pipeline of the source branch for the MR's head sha. When the branch
      // pipelines cannot be read the leg fails (as in mr_merge) and the barrier
      // leg below still looks at the head pipeline alone.
      // Only pipelines of the MR head sha count (#980): with none yet the leg
      // fails naming the head sha (this dry run never waits for one).
      let covered = [];
      step('pipeline');
      const coveredResult = await mergeGate.resolveCoveredPipelines({ client, projectId, mr, mrIid: a.mrIid });
      let pipelineLegResult = coveredResult;
      if (coveredResult.ok) {
        covered = coveredResult.covered;
        pipelineLegResult = covered.length === 0
          ? mergeGate.evaluateNoCoveredPipelineLeg(mr, a.mrIid, mergeGate.headGraceState(
            await mergeGate.readHeadPushedAtMs({ client, mrPath: basePath, headSha: mr.sha }),
          ))
          : await mergeGate.evaluateCoveredPipelinesLeg({ client, projectId, covered, mrIid: a.mrIid });
      }
      legs.push(toLegEntry('pipeline', pipelineLegResult));

      // ---- leg: source branch carries the target's current tip (#693) —
      // read-only (two GETs) ------------------------------------------------
      step('branch-currency');
      legs.push(toLegEntry('branch-currency', await mergeGate.evaluateBranchCurrencyLeg({
        client, projectId, mr, mrIid: a.mrIid,
      })));

      // ---- legs: doc-first (stack/docs layer, Task #749) — read-only, all
      // not-applicable unless .claude/docs-facts.json exists at the MR base or head (MCP-MR-43) ----
      step('doc-first');
      const docFirstConfig = ctxLib.getProjectConfig();
      const docFirstLegs = await mergeGate.evaluateDocFirstLegs({
        client, projectId, mr, mrIid: a.mrIid, naming: docFirstConfig.naming, call,
      });
      for (const docFirstLeg of docFirstLegs) legs.push(toLegEntry(docFirstLeg.leg, docFirstLeg.result));

      // ---- leg: declared barrier jobs (#624) — dryRun:true, see this
      // module's own header ------------------------------------------------
      const barrierConfig = ctxLib.getProjectConfig().barrier;
      const barrierJobNames = barrierConfig && Array.isArray(barrierConfig.jobs) ? barrierConfig.jobs : [];
      step('barrier');
      const barrierResult = await mergeGate.evaluateBarrierLeg({
        client, projectId, pipelines: covered, barrierJobNames, mrIid: a.mrIid, dryRun: true,
      });
      legs.push(toLegEntry('barrier', barrierResult));

      // ---- leg: approval label(s) — review::approved/review::not-applicable
      // plus qa::passed when requireQaPassed, both under rule "approval",
      // matching mr_merge's own combined check exactly ----------------------
      const isRevendorMr = policy.DEFAULT_REVENDOR_BRANCH_PATTERN.test(String(mr.source_branch || ''));
      step('approval');
      const approvalResult = mergeGate.evaluateApprovalLeg({ mr, requireQaPassed: a.requireQaPassed, isRevendorMr });
      legs.push(toLegEntry('approval', approvalResult));
      const usedNotApplicable = approvalResult.ok === true && approvalResult.usedNotApplicable === true;

      // ---- leg: review::not-applicable is CHECKED against the diff --------
      step('not-applicable-diff');
      const notApplicableDiffResult = await mergeGate.evaluateNotApplicableDiffLeg({
        client, projectId, mr, usedNotApplicable, mrIid: a.mrIid,
      });
      legs.push(toLegEntry('not-applicable-diff', notApplicableDiffResult));

      // ---- leg: a baseline change needs the Architect's "look accepted" record (stack/ui only; MCP-LOOK-4) ----
      step('baseline-look-accepted');
      legs.push(toLegEntry('baseline-look-accepted', await mergeGate.evaluateBaselineLookAcceptedLeg({
        client, projectId, mr, mrIid: a.mrIid,
      })));

      // ---- leg: zero unresolved threads, COUNTED ---------------------------
      step('unresolved-threads');
      const unresolvedResult = await mergeGate.evaluateUnresolvedThreadsLeg({ client, basePath, mrIid: a.mrIid });
      legs.push(toLegEntry('unresolved-threads', unresolvedResult));

      // ---- leg: no closing keyword in EITHER channel -----------------------
      step('closing-keyword');
      const closingKeywordResult = await mergeGate.evaluateClosingKeywordLeg({ client, basePath, mr, mrIid: a.mrIid });
      legs.push(toLegEntry('closing-keyword', closingKeywordResult));

      // ---- leg: explicit full 40-character sha -------------------------
      legs.push(toLegEntry('sha', mergeGate.evaluateShaLeg(mr, a.mrIid)));

      // =====================================================================
      // Host's own mergeability-check list (agent-core Task #629's measured
      // shape) — its own separate, clearly-labelled section, never folded
      // into `legs` above. A failure to read it is reported IN this section,
      // never as a failure of the whole dry run.
      // =====================================================================
      step('host checks');
      const projectConfig = ctxLib.getProjectConfig();
      let host;
      try {
        const checks = await fetchMergeabilityChecks({ client, projectFullPath: projectConfig.projectPath, mrIid: a.mrIid });
        host = checks === null
          ? { available: false, checks: null, error: `GraphQL could not resolve MR !${a.mrIid} on project "${projectConfig.projectPath}".` }
          : { available: true, checks };
      } catch (err) {
        host = { available: false, checks: null, error: err.message };
      }

      const summary = legs.reduce(
        (acc, leg) => {
          acc[leg.status === 'not-applicable' ? 'notApplicable' : leg.status] += 1;
          return acc;
        },
        { pass: 0, fail: 0, notApplicable: 0 },
      );

      return ctxLib.textResult({ mrIid: a.mrIid, requireQaPassed: a.requireQaPassed, legs, host, summary });
    });
    return gate.stopped === null ? result : refusal(gate.stopped.rule, gate.stopped.message);
  },
};
