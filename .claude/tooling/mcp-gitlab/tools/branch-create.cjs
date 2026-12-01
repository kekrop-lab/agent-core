// VENDORED from agent-core@v2.42.1 — do not edit here; open a task in agent-core
/*
 * tools/branch-create.cjs — creates a branch (#257, "branch_create (from the
 * default branch, or a named ref for workflow.md §4's release-branch
 * case)"). Refuses up front, with no network call at all, when the
 * requested name matches none of the branch patterns this project accepts —
 * workflow.md §4's naming rule, checked via policy.cjs's single shared
 * validator (validateBranchName, #312), never re-encoded here. That
 * validator tries, in order, the task-branch pattern (task/<iid>-<slug>),
 * the release-branch pattern (chore/release-vX.Y.Z), the shipped re-vendor
 * default every consumer's own `tooling/apply.sh` re-vendor creates
 * (chore/agent-core-vX.Y.Z), and any pattern this project has declared
 * under its own config's `naming["extra-branches"]`.
 *
 * "ref" is the commit/branch/tag to cut from. When omitted, the branch is
 * cut from this project's CURRENT default branch, looked up live via
 * GET /projects/:id (never assumed/hardcoded) — the ordinary task-branch
 * case. An explicit "ref" is how the release-branch case (and any other
 * deliberate non-default cut point) is expressed.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');

module.exports = {
  name: 'branch_create',
  description:
    'Creates a branch. "name" must match this project\'s task-branch pattern ' +
    '(task/<iid>-<slug>), its release-branch pattern (chore/release-vX.Y.Z), the ' +
    'shipped re-vendor default (chore/agent-core-vX.Y.Z, tooling/apply.sh\'s own ' +
    'branch name) or a pattern this project has declared under its own ' +
    'naming["extra-branches"] — refused otherwise, with no network call. "ref" is ' +
    'the commit/branch/tag to branch from; when omitted, the branch is cut from ' +
    'the project\'s current default branch (looked up live).',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'New branch name.' },
      ref: { type: 'string', description: 'Ref to branch from (default: the project\'s current default branch).' },
    },
    required: ['name'],
    additionalProperties: false,
  },
  async handler(args) {
    const name = args && args.name;
    if (typeof name !== 'string' || name.trim() === '') {
      return ctxLib.refusedResult('branch_create requires a non-empty "name"');
    }
    // #577: naming["extra-branches"] (this project's own config,
    // context.cjs's getProjectConfig()) is passed through here so a
    // project-declared extra pattern is actually reachable — the
    // description above has promised this since #312's own validator
    // already accepted a "naming" argument, but nothing supplied it until
    // now. #578 made an absent/invalid project config fatal at server
    // startup, so getProjectConfig() always returns a valid config object
    // by the time this handler runs; when that config declares no "naming"
    // block at all, validateBranchName tolerates the missing/null/empty
    // value and falls back to its own "nothing extra" default,
    // byte-identical to before this Task.
    const projectConfig = ctxLib.getProjectConfig();
    const naming = projectConfig.naming;
    const branchCheck = policy.validateBranchName(name, naming);
    if (!branchCheck.ok) {
      return ctxLib.refusedResult(branchCheck.reason, { branchCheck });
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      let ref = args.ref;
      if (typeof ref !== 'string' || ref.trim() === '') {
        const project = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId) });
        // New field read here? scripts/contract-check.cjs's violationsForRest* /
        // violationsForWorkItems* must be re-derived (see that file's own
        // header) — #294 (this read is a subset of rest-project's own
        // checked fields).
        ref = project.json && project.json.default_branch;
        if (!ref) {
          return ctxLib.refusedResult('could not resolve the project\'s current default branch to branch from');
        }
      }

      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, '/repository/branches'),
        query: { branch: name, ref },
      });

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294 (this read is a subset of rest-branch's own checked
      // fields).
      return ctxLib.textResult({
        name: res.json && res.json.name,
        commit: res.json && res.json.commit && res.json.commit.id,
        ref,
      });
    });
  },
};
