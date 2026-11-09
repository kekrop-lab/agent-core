// VENDORED from agent-core@v2.24.1 — do not edit here; open a task in agent-core
/*
 * tools/release-plan.cjs — `release_plan` (agent-core Task #705, child of Issue #701): the release checklist
 * as a tool. Given a version it reports every step of the release with its state — done / pending / manual /
 * not-applicable — the evidence for each, and the next action as ONE instruction. It replaces the checklist
 * that core/workflow.md §12 used to carry as ~15k characters of prose read in advance and followed by memory.
 *
 * STRICTLY READ-ONLY, ARCHITECT-ONLY. Every request is a GET (tools/lib/release-plan-checks.cjs); it mutates
 * nothing, records nothing, and keeps no state between calls — a manual step's completion is the CALLER's word,
 * passed back as `confirmed` on each call, never persisted here (a stateless tool cannot go stale or be
 * half-remembered, and the Architect's run-state file already holds what it has done).
 *
 * WHAT IT CHECKS vs WHAT IT ONLY LISTS: the step list, how each step is checked (or why it is manual), and how
 * a project declares added / removed / reordered steps in its own config ("releasePlan" in
 * mcp-gitlab-config.json) are documented at the top of tools/lib/release-plan-steps.cjs, the single place the
 * steps live. A step the tool cannot verify is `manual`, never guessed `done`; a checkable step the host says
 * is not done is `pending`; a step the project records as inapplicable is `not-applicable` with its reason.
 * Only the first outstanding step carries its full instruction in `next`/`nextAction` (just-in-time: the
 * text of a later step costs nothing until it is the next one); `explain` returns another step's text on request.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { buildPlan } = require('./lib/release-plan-checks.cjs');
const { BUILTIN_STEP_IDS } = require('./lib/release-plan-steps.cjs');

module.exports = {
  name: 'release_plan',
  description:
    'The release checklist as a tool (Architect-only, read-only, stateless): for a version it checks the host and returns every ' +
    'step with state done / pending / manual / not-applicable, the evidence for each, and the next action as one instruction. ' +
    'Drive the whole release with it: call it, do the next action, call it again. Steps the tool cannot verify are "manual": ' +
    'say you did them with "confirmed" (step ids) on the next call. "explain" adds the instruction text of named steps. ' +
    'Built-in steps: ' + BUILTIN_STEP_IDS.join(', ') + '; a project adds, removes or reorders steps in its config "releasePlan".',
  inputSchema: {
    type: 'object',
    properties: {
      version: { type: 'string', description: 'The release version, X.Y.Z or vX.Y.Z.' },
      confirmed: { type: 'array', items: { type: 'string' }, description: 'Step ids of MANUAL steps you have completed; they are then reported done.' },
      explain: { type: 'array', items: { type: 'string' }, description: 'Step ids whose full instruction text to include in the result.' },
    },
    required: ['version'],
    additionalProperties: false,
  },
  async handler(args) {
    const version = args && args.version;
    if (typeof version !== 'string' || version.trim() === '') {
      return ctxLib.refusedResult('release_plan requires a non-empty "version" (X.Y.Z or vX.Y.Z)');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const cfg = ctxLib.getProjectConfig();
      let plan;
      try {
        plan = await buildPlan({
          client,
          projectId,
          version,
          defaultBranch: cfg.defaultBranch,
          releasePlan: cfg.releasePlan,
          confirmed: args.confirmed,
          explain: args.explain,
        });
      } catch (e) {
        // A bad version or an unknown step id is the caller's input, a refusal it can act on; anything else
        // (a GitLab outage is already degraded per step, not thrown) is a genuine bug and propagates.
        if (/^release_plan /.test(e.message)) return ctxLib.refusedResult(e.message);
        throw e;
      }
      return ctxLib.textResult(plan);
    });
  },
};
