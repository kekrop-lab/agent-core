// VENDORED from agent-core@v2.54.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/close-config.cjs — everything the Task-close tools (report_finalize, item_close) take from
 * this project's own machine-readable config file (MCP_GITLAB_PROJECT_CONFIG, `.claude/mcp-gitlab-config.json`)
 * instead of from the caller, plus the three derivations that used to be hand work at close
 * (agent-core Task #702): the merge request of the Task's branch, the rework-cap values, and
 * `code.tests_added`. Never auto-discovered as a tool (a file under tools/lib/ is invisible to
 * server.cjs's scan — see gitlab-context.cjs's header).
 *
 * THE CONFIG KEYS (all OPTIONAL, validated at server startup by policy.cjs's validateCloseConfigBlocks):
 *   "reworkCap":  { "review": <n>, "qa": <n> }
 *                 The project's rework cap — the number of Coder<->Reviewer / Coder<->QA rounds each
 *                 implementer role tolerates in a loop before a park (counted per loop and role). report_finalize writes it onto review.cap / qa.cap.
 *                 Undeclared => the vendored default, 3. THIS KEY IS THE ONE SOURCE OF A PROJECT'S CAP:
 *                 anything else that needs the cap reads it from here, never from a second place — the
 *                 dispatch tools' rework-cap gate (tools/lib/rework-cap.cjs, agent-core Task #703) is the
 *                 second reader.
 *   "testsAdded": { "fixed": <n> }  |  { "pattern": "<regex>", "paths": "<regex>" }
 *                 How code.tests_added is derived. "fixed": always that number (a project with no
 *                 discrete test methods declares 0). "pattern": the number of ADDED lines of the merge
 *                 request's diff (the text after the leading "+") matching the regex, counted only in
 *                 files whose new path matches the optional "paths" regex. Undeclared => report_finalize
 *                 still requires the caller's own number, as before.
 *   "closeSteps": { "afterFinalize": ["<step>", ...], "afterClose": ["<step>", ...] }
 *                 Further close steps this project runs. Each string is named verbatim in the
 *                 "nextSteps" of report_finalize's / item_close's result, after the tool's own next step.
 * Precedence: a declared value here is AUTHORITATIVE; a caller-supplied review.cap/qa.cap/
 * code.tests_added is still accepted (backward compatibility) but only used when the key is undeclared.
 *
 * DELIBERATELY TOLERANT OF "NO CONFIG LOADED": `readCloseConfig()` returns the all-undeclared answer
 * instead of throwing when context.cjs's getProjectConfig() has nothing cached. server.cjs loads the config
 * before answering any call, so in production this branch is unreachable; the tolerance exists only so a
 * test harness that never loads a config (most of this repository's own report oracles) keeps exercising
 * the undeclared path without wiring one — the same stance label-event-reconcile.cjs's
 * configuredUsernameForRole takes.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const { diffBodyOmitted } = require('./report-mining.cjs');
const { isStepNotApplicable } = require('./release-plan-steps.cjs');

/**
 * What report_finalize stores as `adoptionEntryText` when the caller omits it in a project that records
 * `adoption-notes` as not applicable. A fixed non-empty string, so it is distinct from `null` (nobody
 * answered) and from an absent key (predates the field), and it opens with the "no adoption entry" sentinel so
 * the milestone reconcile classifier reads it as a recorded negative, never as a missing answer.
 */
const ADOPTION_NOT_APPLICABLE_MARKER = 'no adoption entry: not applicable (this project records adoption-notes as not applicable)';

/** The vendored rework cap (core/workflow.md §11), used when the project declares none. */
const DEFAULT_REWORK_CAP = 3;

/** Where the cleanup script lands in a consumer that vendors the `tooling` layer (and in this repository). */
const CLEANUP_SCRIPT = '.claude/tooling/task-cleanup.sh';

function readCloseConfig() {
  let config = null;
  try {
    config = ctxLib.getProjectConfig();
  } catch (_notLoaded) {
    config = null;
  }
  const c = config || {};
  const cap = c.reworkCap && typeof c.reworkCap === 'object' ? c.reworkCap : {};
  const steps = c.closeSteps && typeof c.closeSteps === 'object' ? c.closeSteps : {};
  const rule = c.testsAdded && typeof c.testsAdded === 'object' ? c.testsAdded : {};
  let testsAdded = null;
  if (Number.isInteger(rule.fixed)) testsAdded = { fixed: rule.fixed };
  else if (typeof rule.pattern === 'string') testsAdded = { pattern: rule.pattern, paths: typeof rule.paths === 'string' ? rule.paths : null };
  return {
    // The same reader release_plan uses, so "adoption-notes is not applicable" means one thing everywhere.
    adoptionNotesNotApplicable: isStepNotApplicable(c.releasePlan, 'adoption-notes'),
    reworkCap: {
      review: Number.isInteger(cap.review) ? cap.review : null,
      qa: Number.isInteger(cap.qa) ? cap.qa : null,
    },
    testsAdded,
    closeSteps: {
      afterFinalize: Array.isArray(steps.afterFinalize) ? steps.afterFinalize.slice() : [],
      afterClose: Array.isArray(steps.afterClose) ? steps.afterClose.slice() : [],
    },
  };
}

/**
 * Resolves one loop's cap: the config's declared value wins; else a caller-supplied value; else the vendored
 * default. Returns `{value, from}` where `from` names the source, so the result can say where it came from.
 */
function resolveCap(loop, callerValue, cfg) {
  const declared = cfg.reworkCap[loop];
  if (declared !== null) return { value: declared, from: `config reworkCap.${loop}` };
  if (Number.isInteger(callerValue)) return { value: callerValue, from: `caller-supplied ${loop}.cap (no reworkCap.${loop} declared)` };
  return { value: DEFAULT_REWORK_CAP, from: `vendored default (no reworkCap.${loop} declared)` };
}

/**
 * Counts `code.tests_added` for a `pattern` rule over `diffs` (the `diffs[]` objects of GET
 * /merge_requests/:iid/diffs or /repository/compare). Throws a named Error when a diff body GitLab
 * omitted could hide matching lines — a count over a partial diff would be a guess, and the declared rule
 * is authoritative, so it is refused rather than undercounted.
 */
function countTestsAdded(diffs, rule) {
  const re = new RegExp(rule.pattern);
  const pathRe = rule.paths ? new RegExp(rule.paths) : null;
  let count = 0;
  const omitted = [];
  for (const d of Array.isArray(diffs) ? diffs : []) {
    const filePath = (d && (d.new_path || d.old_path)) || '';
    if (pathRe && !pathRe.test(filePath)) continue;
    if (diffBodyOmitted(d)) {
      omitted.push(filePath || '(path unknown)');
      continue;
    }
    // GitLab's diffs[].diff starts at the first "@@" hunk header and carries no "---"/"+++" file header, so
    // every line starting with "+" is an added line, including one whose own content starts with "+"
    // (e.g. "++i;" appears as "+++i;"), so no "+++" exclusion.
    for (const line of String((d && d.diff) || '').split('\n')) {
      if (line.startsWith('+') && re.test(line.slice(1))) count += 1;
    }
  }
  if (omitted.length > 0) {
    throw new Error(
      `tests-added-unmeasurable: GitLab sent no diff body for ${omitted.join(', ')}, so the declared testsAdded ` +
        'pattern cannot be counted over them — refused rather than undercounted; narrow "testsAdded.paths" or ' +
        'declare a "fixed" rule',
    );
  }
  return count;
}

/**
 * Finds the merge request of a Task's branch. `restPaginated` is gitlab.cjs's helper, injected by the caller.
 * One MR => it, but only when merged (report_finalize runs after mr_merge; a lone closed/opened one is refused as
 * mr-not-merged). Several => the one MERGED one when exactly one is merged (a branch reopened after an
 * abandoned MR is closed), otherwise refused naming every candidate. None => refused.
 * Returns `{ok:true, mr, from}` or `{ok:false, reason}`.
 */
async function resolveMrFromBranch(client, restPaginated, projectId, branch) {
  if (typeof branch !== 'string' || branch === '') {
    return {
      ok: false,
      reason:
        'mr-not-resolvable: this Task\'s report records no branch, so there is no merge request to find — pass "mr" ' +
        'explicitly (an integer, or null for a Task that shipped a decision instead of a diff)',
    };
  }
  const found = await restPaginated(client, `/projects/${projectId}/merge_requests`, { source_branch: branch, state: 'all' });
  const mrs = (Array.isArray(found) ? found : []).filter((m) => m && m.source_branch === branch);
  if (mrs.length === 0) {
    return {
      ok: false,
      reason:
        `mr-not-resolvable: no merge request has source branch "${branch}" — pass "mr" explicitly (an integer, or ` +
        'null for a Task that shipped a decision instead of a diff)',
    };
  }
  if (mrs.length === 1) {
    // report_finalize runs AFTER mr_merge, so a lone MR that is not merged is an abandoned or unfinished one:
    // recording it would put a diff nobody shipped into the report. Refused by name; an explicit "mr" overrides.
    if (mrs[0].state !== 'merged') {
      return {
        ok: false,
        reason:
          `mr-not-merged: the only merge request with source branch "${branch}" is !${mrs[0].iid} and it is "${mrs[0].state}", not merged — ` +
          'finalize after the merge, or pass "mr" explicitly (an integer to record it anyway, or null for a Task that shipped a decision instead of a diff)',
      };
    }
    return { ok: true, mr: mrs[0].iid, from: `the only merge request with source branch "${branch}" (merged)` };
  }
  const merged = mrs.filter((m) => m.state === 'merged');
  if (merged.length === 1) {
    return {
      ok: true,
      mr: merged[0].iid,
      from: `the only MERGED one of ${mrs.length} merge requests with source branch "${branch}" (${mrs.map((m) => `!${m.iid} ${m.state}`).join(', ')})`,
    };
  }
  return {
    ok: false,
    reason:
      `mr-ambiguous: ${mrs.length} merge requests have source branch "${branch}" (${mrs.map((m) => `!${m.iid} ${m.state}`).join(', ')}) ` +
      'and not exactly one of them is merged — pass "mr" explicitly',
  };
}

/** The steps report_finalize's result names: its own next step, then the project's declared ones. */
function nextStepsAfterFinalize(taskIid, cfg) {
  return [`Close the Task: item_close {"iid": ${taskIid}}`].concat(cfg.closeSteps.afterFinalize);
}

/**
 * The steps item_close's result names for a closed Task: the cleanup script (with the branch to pass) when the
 * Task had a branch, then the project's declared ones. `branch` is the branch the Task's report records.
 */
function nextStepsAfterClose(branch, cfg, agentIds) {
  const steps = [];
  if (typeof branch === 'string' && branch !== '') {
    // The agent ids of the report's dispatches[]: the script selects the worktree (and the branch checked out in it)
    // of each. Only plain id tokens are passed on, so nothing in the step text can be read as shell syntax.
    const ids = Array.from(new Set((Array.isArray(agentIds) ? agentIds : []).filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id))));
    const agentsArg = ids.length > 0 ? ` --agents ${ids.join(',')}` : '';
    steps.push(
      `Clean up the local branch and worktrees: sh ${CLEANUP_SCRIPT} ${branch} [<worktree-path>]${agentsArg} — run it only when the ` +
        'Task\'s own sub-session is finished (naming the branch asserts that); pass <worktree-path> only when the report or ' +
        'the harness names a placeholder worktree; --agents (every dispatches[] agent_id of the report) also removes the ' +
        'worktree and branch of each recorded dispatch, and skips an id with no worktree; on a stop (exit 2, nothing ' +
        'removed) relay what it printed to the user, never force past it with --force or -D',
    );
  }
  return steps.concat(cfg.closeSteps.afterClose);
}

module.exports = {
  DEFAULT_REWORK_CAP,
  CLEANUP_SCRIPT,
  ADOPTION_NOT_APPLICABLE_MARKER,
  readCloseConfig,
  resolveCap,
  countTestsAdded,
  resolveMrFromBranch,
  nextStepsAfterFinalize,
  nextStepsAfterClose,
};
