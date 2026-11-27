// VENDORED from agent-core@v2.39.3 — do not edit here; open a task in agent-core
/*
 * tools/lib/runner-support.cjs — what the six runner tools (runner_list, runner_create, runner_update,
 * runner_delete, runner_enable_for_project, runner_disable_for_project) share: the scope of a call
 * (the pinned project's runners, or the runners of an ancestor group), the shape of a runner in a
 * result, and the role named by a bare 403. It exposes no tool of its own.
 *
 * SCOPE. `level` is "project" (default: the pinned project) or "group". A group call runs the
 * group-guard first (opt-in flag + ancestor rule, from the config alone, before any request). The role
 * split is policy.cjs's: DevOps gets the project level only, the Architect both.
 *
 * SHAPE. A runner is rebuilt field by field from GitLab's answer, never passed through, so no token
 * can reach a result even when an older GitLab sends one in a runner's details.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const { GitlabRequestError } = require('../../gitlab.cjs');
const guard = require('./group-guard.cjs');

const LEVELS = ['project', 'group'];
const ACCESS_LEVELS = ['not_protected', 'ref_protected'];
const RUNNER_TYPES = ['instance_type', 'group_type', 'project_type'];

// GitLab's bare 403 on a runner call reads like a bad token; the real cause is the role (project runner:
// Maintainer on the project, group runner: Owner on the group).
const PROJECT_ROLE_HINT =
  'GitLab returned a bare 403 naming no reason. For a project runner that is virtually always a missing ' +
  'PROJECT ROLE, not a bad token: the Maintainer role on the project is required. Grant this identity ' +
  'Maintainer on the project, or escalate to whoever can.';
const GROUP_ROLE_HINT =
  'GitLab returned a bare 403 naming no reason. For a group runner that is virtually always a missing ' +
  'GROUP ROLE, not a bad token: the Owner role on the group is required. Grant the Architect identity ' +
  'Owner on the group, or escalate to whoever can.';
// Creating also needs a personal access token carrying the create_runner scope.
const CREATE_SCOPE_NOTE = ' (A runner create additionally needs a token with the create_runner scope.)';

function hintFor(level, creating) {
  return (level === 'group' ? GROUP_ROLE_HINT : PROJECT_ROLE_HINT) + (creating ? CREATE_SCOPE_NOTE : '');
}

/** Validates `level`/`group` and runs the group guard. `{level, group}` or `{refusal}`. */
function resolveScope(toolName, a) {
  const level = a.level === undefined ? 'project' : a.level;
  if (!LEVELS.includes(level)) {
    return { refusal: ctxLib.refusedResult(`${toolName}: "level" must be one of ${JSON.stringify(LEVELS)}, got ${JSON.stringify(a.level)}`) };
  }
  if (level === 'project') {
    if (a.group !== undefined) {
      return { refusal: ctxLib.refusedResult(`${toolName}: "group" applies only with level "group"; omit it for the pinned project's runners`) };
    }
    return { level };
  }
  const target = guard.guardGroup(a.group);
  if (target.refusal) return { refusal: target.refusal };
  return { level, group: target.group };
}

function validRunnerId(toolName, id) {
  if (!Number.isInteger(id) || id <= 0) {
    return ctxLib.refusedResult(`${toolName} requires "runnerId" as a positive integer, got ${JSON.stringify(id)}`);
  }
  return null;
}

/** The numeric id of an ancestor group (GitLab's runner create and the membership check need the id, not the path). */
async function groupIdOf(client, group) {
  const res = await client.rest({ method: 'GET', path: guard.groupApiPath(group, '') });
  const id = res.json && res.json.id;
  if (!Number.isInteger(id)) throw new GitlabRequestError(`GET ${guard.groupApiPath(group, '')} returned no numeric group id`);
  return id;
}

/** One runner as a result carries it: an allowlist, never a pass-through (no token field exists in it). */
function shapeRunner(d) {
  const shaped = {
    id: d.id,
    description: d.description,
    type: d.runner_type,
    tags: Array.isArray(d.tag_list) ? d.tag_list : undefined,
    runUntagged: d.run_untagged,
    accessLevel: d.access_level,
    // `paused` replaced the older `active` flag; read either.
    paused: typeof d.paused === 'boolean' ? d.paused : d.active === false ? true : d.active === true ? false : undefined,
    online: d.online,
    status: d.status,
  };
  if (Array.isArray(d.projects)) shaped.projects = d.projects.map((p) => p.path_with_namespace);
  return shaped;
}

/**
 * Reads runner `runnerId` and checks it belongs to the call's scope: a project runner enabled on the pinned
 * project, or a group runner of exactly the named group. update/delete go through here because
 * PUT/DELETE /runners/:id take only an id, so without it the scope of the call would be decorative: any
 * runner id (another project's, an instance runner) would be reachable. `{runner}` (GitLab's details) or
 * `{refusal}`; a runner that does not exist is reported as such. A project runner enabled on another project
 * too is refused (see the project branch).
 *
 * RESIDUAL, stated plainly: this is a read followed by a write, and GitLab has no conditional update or delete,
 * so a runner enabled on a second project between the two calls is changed there too. The check also trusts
 * `runner.projects` to list every project the runner is enabled on (the runner details carry that list
 * unpaginated); GitLab may show the caller only the projects it can see, in which case a share with a project
 * the caller cannot see is not detected.
 */
async function loadScopedRunner(toolName, client, projectId, scope, runnerId) {
  const detail = await ctxLib.probeStatus(() => client.rest({ method: 'GET', path: `/runners/${runnerId}` }), 404, null);
  if (detail === null || !detail.json) {
    return { refusal: ctxLib.refusedResult(`${toolName}: runner ${runnerId} does not exist (GitLab answered 404)`) };
  }
  const runner = detail.json;
  if (scope.level === 'project') {
    const onPinned = Array.isArray(runner.projects) && runner.projects.some((p) => String(p.id) === String(projectId));
    if (runner.runner_type !== 'project_type' || !onPinned) {
      return { refusal: ctxLib.refusedResult(`${toolName}: runner ${runnerId} is not a project runner of the pinned project (type ${runner.runner_type}); nothing was changed`) };
    }
    // PUT and DELETE act on the runner for EVERY project that uses it, so a runner shared with another
    // project reaches beyond the pinned one: refused for update and delete alike.
    if (runner.projects.length > 1) {
      const others = runner.projects.filter((p) => String(p.id) !== String(projectId)).map((p) => p.path_with_namespace);
      return {
        refusal: ctxLib.refusedResult(
          `${toolName}: runner ${runnerId} is also enabled on ${others.join(', ')}, and this call would act on it for all of them; ` +
            'use runner_disable_for_project to detach it from the pinned project. Nothing was changed.',
        ),
      };
    }
    return { runner };
  }
  const groupId = await groupIdOf(client, scope.group);
  const inGroup = Array.isArray(runner.groups) && runner.groups.some((g) => g.id === groupId);
  if (runner.runner_type !== 'group_type' || !inGroup) {
    return { refusal: ctxLib.refusedResult(`${toolName}: runner ${runnerId} is not a group runner of group ${scope.group} (type ${runner.runner_type}); nothing was changed`) };
  }
  return { runner };
}

module.exports = {
  loadScopedRunner,
  LEVELS,
  ACCESS_LEVELS,
  RUNNER_TYPES,
  hintFor,
  resolveScope,
  validRunnerId,
  groupIdOf,
  shapeRunner,
};
