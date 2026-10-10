// VENDORED from agent-core@v2.14.0 — do not edit here; open a task in agent-core
/*
 * tools/project-settings-get.cjs — `project_settings_get` (#353). Closes the
 * gap the release plan's merge-gate-settings step hit: that release-checklist step re-reads
 * the LIVE values of the platform-enforced merge-gate legs and compares them
 * against what `project_params.md` §5 records — and nothing in the
 * `mcp__mcp-gitlab-*` family returned a project's own settings at all,
 * `glab` is blocked by the fence (#248/#259), and `scripts/contract-check.cjs`
 * validates the SHAPE of the `restProject` response, never the VALUES of
 * these particular fields. See this Task's own description for the full
 * derivation (origin: #352, the v2.0.4 cut).
 *
 * NARROW BY DESIGN — never a generic "GET any project field" pass-through.
 * A tool that hands back the whole project object is the exact raw API
 * surface the fence exists to close, under a different name, and there is
 * nothing in `policy.cjs`'s per-role matrix to narrow it by. This tool
 * returns EXACTLY the six fields step 2 prescribes comparing — nothing else
 * off the `GET /projects/:id` response leaks through.
 *
 * Architect-only (#353's own Task text) — no entry in ANY non-Architect
 * role's own `ROLE_TOOL_MATRIX` entry, and absent from `READ_TOOLS`; see
 * `policy.cjs`'s `ARCHITECT_ONLY_TOOLS` for the documented, intentional
 * inventory entry. The step this tool serves (the release plan's merge-gate-settings step)
 * is the Architect's own release-checklist step.
 *
 * Host/project come from the session's own context (`../context.cjs`),
 * never from a call argument (#258) — this tool's `inputSchema` therefore
 * takes NO properties at all, and refuses any argument at all
 * (`additionalProperties: false`, enforced centrally by
 * `schema-validate.cjs` before this handler ever runs, #304).
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'project_settings_get',
  description:
    'Reads this project\'s own live merge-gate/branch settings: merge_method, squash_option, ' +
    'remove_source_branch_after_merge, only_allow_merge_if_pipeline_succeeds, ' +
    'only_allow_merge_if_all_discussions_are_resolved, plus default_branch — the exact fields ' +
    'the release_plan merge-gate-settings step re-checks against project_params.md at every release cut. Host/project ' +
    'come from the session\'s own context, never a call argument. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: false,
  },
  async handler() {
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId) });
      const p = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 181.
      return ctxLib.textResult({
        mergeMethod: p.merge_method,
        squashOption: p.squash_option,
        removeSourceBranchAfterMerge: p.remove_source_branch_after_merge,
        onlyAllowMergeIfPipelineSucceeds: p.only_allow_merge_if_pipeline_succeeds,
        onlyAllowMergeIfAllDiscussionsAreResolved: p.only_allow_merge_if_all_discussions_are_resolved,
        defaultBranch: p.default_branch,
      });
    });
  },
};
