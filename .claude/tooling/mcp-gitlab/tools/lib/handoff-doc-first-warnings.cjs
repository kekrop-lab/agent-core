// VENDORED from agent-core@v2.20.7 — do not edit here; open a task in agent-core
/*
 * tools/lib/handoff-doc-first-warnings.cjs — the early, NON-BLOCKING doc-first
 * check `handoff_accept` runs (agent-core Task #852; MCP-STAT-11..14).
 *
 * WHY: `mr_merge` refuses a kind::change / kind::feature MR whose lock changes
 * contradict the Task's kind or Facts field only at merge time, which can be
 * hours after the Tech-Writer's commit. This evaluates the SAME legs
 * (`evaluateDocFirstLegs`, the reader `mr_merge_checks` uses) when the handoff
 * is accepted and reports each violation as a warning with the merge refusal's
 * own rule name, fact IDs and fix text.
 *
 * NEVER BLOCKS (MCP-STAT-13): this function never throws and never refuses.
 * An input it cannot read yields ONE "could not run" warning, because a check
 * that silently reports nothing would read as "clean".
 *
 * ONLY the two kind/Facts legs and the facts-first leg (check 2, #891) are
 * reported: the other doc-first legs (code-needs-docs, author, coverage, ...)
 * stay at the merge gate.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const policy = require('../../policy.cjs');
const mergeGate = require('./merge-gate.cjs');
const docFirst = require('./doc-first-gate.cjs');
const { fetchAllPages } = require('./mr-support.cjs');

// Core kinds checked early; a layer kind is judged by the core kind it follows (VEN-KIND-4).
const CHECKED_KINDS = ['change', 'feature'];
const REPORTED_RULES = [docFirst.RULE.changeFacts, docFirst.RULE.featureAddsFact, docFirst.RULE.factsFirst];
const COULD_NOT_RUN_RULE = 'doc-first-check-not-run';
const UNDECLARED_KIND_RULE = 'kind-declared';

function couldNotRun(reason) {
  return [{ rule: COULD_NOT_RUN_RULE, reason: `the early doc-first check could not run: ${reason}` }];
}

/** Fact IDs a failing leg's extras name, in a stable order. */
function factIdsOf(result) {
  const ids = new Set();
  for (const key of ['addedFacts', 'unlistedFacts', 'editedFacts', 'removedFacts']) {
    if (Array.isArray(result[key])) for (const id of result[key]) ids.add(id);
  }
  return [...ids].sort();
}

/**
 * Returns the warnings[] array for one Task: `[]` for a Task that is not
 * checked or is clean, otherwise the violations or the single "could not run"
 * entry. `labelTitles` are the Task's labels as the caller already read them.
 */
async function docFirstWarnings({ client, projectId, iid, labelTitles }) {
  // A kind outside the accepted set cannot be judged; fail closed rather than read it as "not checked" (VEN-KIND-9).
  const undeclared = labelTitles.find((l) => typeof l === 'string' && l.startsWith('kind::') && policy.effectiveKindOfLabel(l) === null);
  if (undeclared) {
    return [{
      rule: UNDECLARED_KIND_RULE,
      reason: `the early doc-first check could not run: ${policy.kindRefusalText(undeclared.slice('kind::'.length), policy.acceptedKinds())}`,
    }];
  }
  if (!labelTitles.some((l) => CHECKED_KINDS.includes(policy.effectiveKindOfLabel(l)))) return [];
  try {
    const mrs = await fetchAllPages(client, ctxLib.projectPath(projectId, '/merge_requests'), { state: 'opened' });
    const prefix = `task/${iid}-`;
    const mine = (Array.isArray(mrs) ? mrs : [])
      .filter((m) => m && typeof m.source_branch === 'string' && m.source_branch.startsWith(prefix))
      .sort((a, b) => b.iid - a.iid);
    // No MR yet: nothing to evaluate (MCP-STAT-11), not an input failure.
    if (mine.length === 0) return [];
    // The list response carries no diff_refs, which the lock readers need.
    const res = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/merge_requests/${mine[0].iid}`) });
    const legs = await mergeGate.evaluateDocFirstLegs({
      client, projectId, mr: res.json, mrIid: mine[0].iid, naming: ctxLib.getProjectConfig().naming,
    });
    // An unreadable input or an unresolvable branch/kind means the legs were not evaluated.
    const broken = legs.find(
      (l) => l.result.ok === false && (l.result.rule === docFirst.RULE.inputs || l.result.rule === docFirst.RULE.branch),
    );
    if (broken) return couldNotRun(broken.result.reason);
    return legs
      .filter((l) => l.result.ok === false && REPORTED_RULES.includes(l.result.rule))
      .map((l) => {
        const w = { rule: l.result.rule, factIds: factIdsOf(l.result), reason: l.result.reason };
        // The facts-first leg names commits, not facts (MCP-STAT-12): full shas, as the merge refusal's extras carry them.
        if (l.result.rule === docFirst.RULE.factsFirst) w.commits = l.result.offendingCommits || [];
        return w;
      });
  } catch (err) {
    return couldNotRun(err.message);
  }
}

module.exports = { docFirstWarnings, COULD_NOT_RUN_RULE };
