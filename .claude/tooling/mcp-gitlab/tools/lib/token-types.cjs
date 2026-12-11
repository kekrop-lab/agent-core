// VENDORED from agent-core@v2.53.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/token-types.cjs — the table of token TYPES the four token tools
 * (`token_list`, `token_create`, `token_rotate`, `token_revoke`) dispatch on.
 * A new kind of token is one more row here (plus whatever its own endpoint
 * needs), never a new boolean in a tool. Pure data and pure functions: no
 * requires, so policy.cjs can read it without a dependency cycle.
 *
 *   level         "project" (the pinned project) or "group" (an ancestor group)
 *   resource      the REST collection under the project or group
 *   label         how an error and an issued-then-lost message names the item
 *   requiredRole  the role GitLab requires, named when GitLab answers 403
 *   family        "access" (carries an access level) or "deploy" (carries a username, no access level)
 *   rotation      "endpoint" (GitLab has a rotate endpoint) or "recreate" (it has none: create the new
 *                 token, store it, revoke the old one)
 */

'use strict';

const TOKEN_TYPES = Object.freeze({
  project_access: Object.freeze({
    level: 'project',
    resource: 'access_tokens',
    label: 'project access token',
    requiredRole: 'project Maintainer',
    family: 'access',
    rotation: 'endpoint',
  }),
  group_access: Object.freeze({
    level: 'group',
    resource: 'access_tokens',
    label: 'group access token',
    requiredRole: 'group Owner',
    family: 'access',
    rotation: 'endpoint',
  }),
  project_deploy: Object.freeze({
    level: 'project',
    resource: 'deploy_tokens',
    label: 'project deploy token',
    requiredRole: 'project Maintainer',
    family: 'deploy',
    rotation: 'recreate',
  }),
  group_deploy: Object.freeze({
    level: 'group',
    resource: 'deploy_tokens',
    label: 'group deploy token',
    requiredRole: 'group Owner',
    family: 'deploy',
    rotation: 'recreate',
  }),
});

const TOKEN_TYPE_NAMES = Object.freeze(Object.keys(TOKEN_TYPES));

/** The spec of a type name, or null when the name is not a known type (own keys only). */
function tokenTypeSpec(type) {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(TOKEN_TYPES, type) ? TOKEN_TYPES[type] : null;
}

/** True only for a known type that acts on the pinned project; an unknown or missing type is false. */
function isProjectLevelTokenType(type) {
  const spec = tokenTypeSpec(type);
  return spec !== null && spec.level === 'project';
}

module.exports = { TOKEN_TYPES, TOKEN_TYPE_NAMES, tokenTypeSpec, isProjectLevelTokenType };
