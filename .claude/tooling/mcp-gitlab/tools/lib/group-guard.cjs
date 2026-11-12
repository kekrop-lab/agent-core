// VENDORED from agent-core@v2.26.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/group-guard.cjs — the ONE shared guard every group-level tool
 * (`group_variable_*` and any later group tool) runs first. It owns two
 * decisions and makes both from the project config alone, before any
 * network call:
 *   1. the opt-in: the config key `groupWrites` must be exactly `true`
 *      (absent or false = the server stays closed to its group);
 *   2. the target group: the parent group of the configured `projectPath`
 *      by default, or an explicit full-path `group` that is an ANCESTOR of
 *      `projectPath` (parent or any group above it) and nothing else.
 * The runner tools add a third decision of the same kind: which project (the pinned one, or another
 * inside an ancestor group) a runner is enabled on.
 * It deliberately does not call GitLab, does not know any role (the
 * Architect-only rule is policy.cjs's deny-by-default matrix) and does not
 * shape a tool result beyond the refusal.
 */

'use strict';

const ctxLib = require('../../context.cjs');

const CONFIG_KEY = 'groupWrites';

// The default config path bootstrap.sh wires; named in the refusal so the
// caller knows which file to edit.
const CONFIG_FILE = '.claude/mcp-gitlab-config.json';

/** The parent group of a project path, or null when the project has none (top-level / user namespace). */
function parentGroupOf(projectPath) {
  const idx = projectPath.lastIndexOf('/');
  return idx > 0 ? projectPath.slice(0, idx) : null;
}

/**
 * Pure decision: `{ok:true, group}` or `{ok:false, reason}`.
 * `config` is the validated project config; `explicitGroup` the caller's
 * optional `group` argument.
 */
function resolveTargetGroup(config, explicitGroup) {
  if (!config || config[CONFIG_KEY] !== true) {
    return {
      ok: false,
      reason:
        `group-level tools are disabled: set "${CONFIG_KEY}": true in the project config (${CONFIG_FILE}, ` +
        'the file MCP_GITLAB_PROJECT_CONFIG names) to enable them; refused before any network call',
    };
  }
  const projectPath = config.projectPath;
  if (explicitGroup === undefined || explicitGroup === null) {
    const parent = parentGroupOf(projectPath);
    if (parent === null) {
      return {
        ok: false,
        reason:
          `the configured projectPath "${projectPath}" has no parent group, so there is no default group; ` +
          'a group-level tool cannot be called without a group for this project',
      };
    }
    return { ok: true, group: parent };
  }
  if (typeof explicitGroup !== 'string' || explicitGroup.trim() === '') {
    return { ok: false, reason: '"group" must be a non-empty full group path when given' };
  }
  // Ancestor rule: projectPath must start with the group path plus "/", so a
  // sibling, a descendant, the project itself and a mere name-prefix
  // ("team" vs "team-two/x") are all refused.
  if (!projectPath.startsWith(`${explicitGroup}/`)) {
    return {
      ok: false,
      reason:
        `group ${JSON.stringify(explicitGroup)} is not an ancestor group of the configured project ` +
        `"${projectPath}"; group-level tools act only on the project's parent group or a group above it`,
    };
  }
  return { ok: true, group: explicitGroup };
}

/**
 * Handler entry point: returns `{group}` on success or `{refusal}` (a ready
 * refused tool result) otherwise.
 */
function guardGroup(explicitGroup) {
  const decision = resolveTargetGroup(ctxLib.getProjectConfig(), explicitGroup);
  if (!decision.ok) return { refusal: ctxLib.refusedResult(decision.reason) };
  return { group: decision.group };
}

/**
 * Pure decision for a tool that may act on a project OTHER than the pinned one (runner enable/disable):
 * `{ok:true, project:null}` for the pinned project (its own project, so no flag is needed), `{ok:true,
 * project:<path>}` for another project inside an ancestor group, else `{ok:false, reason}`. Any other
 * project needs the same opt-in flag as the group tools, and its path must lie inside an ancestor group
 * of the pinned project. Decided from the config alone, before any request.
 */
function resolveTargetProject(config, explicitProject) {
  if (explicitProject === undefined || explicitProject === null) return { ok: true, project: null };
  if (typeof explicitProject !== 'string' || explicitProject.trim() === '') {
    return { ok: false, reason: '"project" must be a non-empty full project path when given' };
  }
  if (config && explicitProject === config.projectPath) return { ok: true, project: null };
  if (!config || config[CONFIG_KEY] !== true) {
    return {
      ok: false,
      reason:
        `acting on another project is disabled: set "${CONFIG_KEY}": true in the project config (${CONFIG_FILE}, ` +
        'the file MCP_GITLAB_PROJECT_CONFIG names) to enable it; refused before any network call',
    };
  }
  // Every segment must be a real name: "a//b", "a/./b" and "a/../b" would otherwise pass the prefix test below.
  const segments = explicitProject.split('/');
  if (segments.length < 2 || segments.some((s) => s === '' || s === '.' || s === '..' || s.trim() !== s)) {
    return { ok: false, reason: `project ${JSON.stringify(explicitProject)} is not a well-formed full project path (group/.../project)` };
  }
  // Inside an ancestor group = the path starts with some group above the pinned project, plus "/".
  const pinned = config.projectPath.split('/');
  const inside = pinned.slice(0, -1).some((_, i) => explicitProject.startsWith(`${pinned.slice(0, i + 1).join('/')}/`));
  if (!inside) {
    return {
      ok: false,
      reason:
        `project ${JSON.stringify(explicitProject)} does not lie inside an ancestor group of the configured project ` +
        `"${config.projectPath}"; only the pinned project and projects inside its ancestor groups can be named`,
    };
  }
  return { ok: true, project: explicitProject };
}

/** Handler entry point for resolveTargetProject: `{project}` (null = the pinned project) or `{refusal}`. */
function guardProject(explicitProject) {
  const decision = resolveTargetProject(ctxLib.getProjectConfig(), explicitProject);
  if (!decision.ok) return { refusal: ctxLib.refusedResult(decision.reason) };
  return { project: decision.project };
}

/** "/groups/<url-encoded full path><suffix>" — GitLab accepts the encoded path in place of the id. */
function groupApiPath(group, suffix) {
  return `/groups/${encodeURIComponent(group)}${suffix || ''}`;
}

// A group's CI/CD variables need the Owner role on the group, reading
// included; GitLab's bare 403 reads like a bad token otherwise.
const GROUP_ROLE_HINT =
  'GitLab returned a bare 403 naming no reason. For group CI/CD variables that is virtually always a missing ' +
  'GROUP ROLE, not a bad token: the Owner role on the group is required, for reading as well as writing. ' +
  'Grant the Architect identity Owner on the group, or escalate to whoever can.';

module.exports = {
  GROUP_ROLE_HINT,
  CONFIG_KEY,
  CONFIG_FILE,
  parentGroupOf,
  resolveTargetGroup,
  guardGroup,
  resolveTargetProject,
  guardProject,
  groupApiPath,
};
