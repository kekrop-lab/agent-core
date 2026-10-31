// VENDORED from agent-core@v2.20.2 — do not edit here; open a task in agent-core
/*
 * tools/lib/assignee.cjs — derives and resolves a Task's assignee
 * automatically from the declared dispatch (agent-core Task #566): no tool
 * gains a new argument, since Task #558 already requires a "dispatch"/
 * "notDispatching" declaration whenever a Task enters a dispatchable
 * status:: — see round-boundary.cjs's own header for that declaration's
 * shape and scope. status-transition.cjs and handoff-accept.cjs both call
 * this module, right before the SAME single PUT that already carries
 * add_labels/remove_labels (work-items.cjs's patchIssue) — a second request
 * would reopen exactly the window this whole coupled-request family exists
 * to close (status already moved, assignee not yet set).
 *
 * SEMANTICS — "who holds the ball right now" (Task #566's own table):
 *   event                                    | assignee
 *   -----------------------------------------|-----------------------------
 *   "dispatch" declared                      | that role's configured user
 *   "notDispatching" declared                | the Architect
 *   entering status::awaiting-answer (park)  | the Architect
 *   close                                    | untouched (item-close.cjs's
 *                                            | own operation — never routed
 *                                            | through this module at all)
 *   anything else (a non-dispatchable,       | untouched — Task #566's own
 *   non-park move, e.g. status::backlog ->   | scope names only the four
 *   status::planning, or a park RESUME into  | events above; there is no
 *   a non-dispatchable stage)                | declaration to derive one from
 *
 * ROLE -> NUMERIC USER ID (Task #566's own "Sub-problems"): resolved via
 * `GET /projects/:id/users?search=<username>` — PROJECT-SCOPED, never the
 * instance-wide `/users` listing — and matched EXACTLY against the
 * configured username, never on the endpoint's own fuzzy `search` hit.
 * Cached per process (this project's own user roster does not change under
 * a running server). A username that resolves to no exact match REFUSES THE
 * WHOLE CALL, naming the username and the config's own "roles" key — never
 * a silent skip that would leave the label changed but no assignee set.
 * Thrown as a plain `Error`, the same "genuine deployment misconfiguration,
 * not a business-rule refusal a caller could act on by retrying with
 * different arguments" shape context.cjs's own file header already
 * establishes for a bad/missing env var: this call carries no assignee
 * argument at all to retry with, so a config typo or a non-member username
 * propagates straight through `asToolResult` (which only ever catches
 * GitlabRequestError/GitlabVerificationError) rather than coming back as an
 * ordinary isError:true tool result.
 *
 * ABSENT CONFIG — no longer reachable (agent-core Task #578 made a missing
 * MCP_GITLAB_PROJECT_CONFIG fatal at server startup, reversing Task #566's
 * original "no config means no assignee, the transition still succeeds"
 * decision): by the time this module's `resolveAssigneeIds()` ever runs, a
 * valid config is guaranteed to already be loaded, so `getProjectConfig()`
 * cannot legitimately return `null` any more. The `if (!config) return null`
 * guard below is left in place defensively rather than removed — it costs
 * nothing and there is no reason to trust a future caller to preserve the
 * invariant this comment describes — but it is dead code on the path
 * `server.cjs`'s own startup sequence actually exercises. The NARROWER
 * degrade is still very much alive and untouched by Task #578: a config
 * that IS present but simply has no entry for the derived role in its own
 * "roles" map still leaves the assignee untouched, the transition still
 * succeeds, and no GET /users call is made for that role.
 *
 * CE HAS EXACTLY ONE ASSIGNEE (Task #566's own Sub-problems): every
 * resolved id comes back as a single-element array — never pretended
 * otherwise anywhere in this module.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const policy = require('../../policy.cjs');

// Per-process cache: username -> numeric user id. This server is pinned to
// exactly one GitLab project for its whole lifetime (context.cjs's own file
// header) and the project's own user roster does not change under a running
// process (Task #566's own "Cache per process" instruction) — resolved at
// most once per username per process.
const userIdCache = new Map();

/** Test-only hook: clears the per-process username -> id cache. Never called by a tool handler. */
function resetCacheForTest() {
  userIdCache.clear();
}

/**
 * Resolves `username` to this project's own numeric user id — PROJECT-
 * SCOPED (`GET /projects/:id/users?search=<username>`), matched EXACTLY
 * against `username`, never on the endpoint's own fuzzy `search` hit (a
 * search for "cod" would also match a real "coder2" user, say). Cached per
 * process (see file header). Throws a plain `Error` naming both the
 * username and the config's own `roleKey` when no exact match comes back —
 * a config typo, or a user who is not (or no longer) a project member.
 */
async function resolveUserId(client, projectId, username, roleKey) {
  if (userIdCache.has(username)) return userIdCache.get(username);
  const res = await client.rest({
    method: 'GET',
    path: `/projects/${projectId}/users`,
    query: { search: username },
  });
  const candidates = Array.isArray(res.json) ? res.json : [];
  const exact = candidates.find((u) => u && u.username === username);
  if (!exact) {
    throw new Error(
      `mcp-gitlab: the project config's "roles.${roleKey}.username" ("${username}") does not resolve to any ` +
        `member of project ${projectId} (GET /projects/${projectId}/users?search=${username} returned no exact ` +
        'username match) — fix the config, or add this user as a project member, before retrying',
    );
  }
  userIdCache.set(username, exact.id);
  return exact.id;
}

/**
 * Derives WHICH ROLE should be assigned for this call, per the semantics
 * table in the file header — never a username, never a numeric id, so the
 * caller can look the role up in the project config's own "roles" map (or
 * find it absent and degrade, per the "Absent config" doctrine above).
 * Returns `null` for "leave the assignee untouched" (Task-only; an Issue is
 * never assigned by this mechanism at all).
 *
 *   itemType:  'task' | 'issue' — only 'task' ever derives a role.
 *   to:        the status:: label this call is entering.
 *   declCheck: the round-declaration-gate's own result ({ok:true, dispatch}
 *              / {ok:true, notDispatching}), or `null`/`undefined` when this
 *              call never entered that gate at all (a non-dispatchable
 *              "to") — the caller passes through exactly what it already
 *              computed, never recomputed here.
 */
function deriveAssigneeRole({ itemType, to, declCheck }) {
  if (itemType !== 'task') return null;
  if (to === policy.STATUS_PARK_LABEL) return 'architect';
  if (declCheck && declCheck.ok) {
    if (declCheck.dispatch) return declCheck.dispatch.role;
    if (declCheck.notDispatching !== undefined) return 'architect';
  }
  return null;
}

/**
 * Resolves `role` (as `deriveAssigneeRole` returns it) to the SAME
 * single-element `assignee_ids` array `patchIssue` already expects (CE has
 * exactly one assignee, never pretended otherwise — file header), PLUS an
 * explicit `outcome` distinguishing the three cases agent-core Task #582
 * makes observable through `status_transition`/`handoff_accept`'s own
 * result, rather than collapsing every degrade behind one indistinguishable
 * `null` the way this function used to:
 *   - 'set'                 — a role was derived and its configured username
 *                             resolved to a real project member.
 *                             `assigneeIds` is the single-element array,
 *                             `username` is the configured username.
 *   - 'untouched'           — no role was derived at all (`deriveAssigneeRole`
 *                             returned `null`): the ordinary reason is a
 *                             non-dispatchable, non-park move — see this
 *                             module's own header table. `role`/`username`
 *                             are both `null`.
 *   - 'role-not-configured' — a role WAS derived, but the project config's
 *                             own "roles" map has no entry for it (or the
 *                             entry carries no username) — the still-live
 *                             degrade this module's own header calls out
 *                             ("Absent config"): no `GET /users` call is
 *                             made for that role. `role` names the derived
 *                             role; `username` is `null` (there was none to
 *                             resolve).
 * `assigneeIds` is `null` for both degrade outcomes — `patchIssue` already
 * treats that as "leave the assignee field completely untouched" (its own
 * header), so THIS function's own derivation is UNCHANGED by adding
 * `outcome`: it is observability layered on the existing behaviour, never a
 * new branch in it (agent-core Task #582's own "do not touch #566"
 * boundary). Throws (see `resolveUserId`) only when the config DOES name a
 * username for this role and that username fails to resolve to a real
 * project member — exactly as before.
 */
async function resolveAssigneeIds(client, projectId, role) {
  if (!role) return { assigneeIds: null, outcome: 'untouched', role: null, username: null };
  const config = ctxLib.getProjectConfig();
  if (!config) return { assigneeIds: null, outcome: 'role-not-configured', role, username: null };
  const roleConfig = config.roles && config.roles[role];
  if (!roleConfig || typeof roleConfig.username !== 'string' || roleConfig.username.trim() === '') {
    return { assigneeIds: null, outcome: 'role-not-configured', role, username: null };
  }
  const userId = await resolveUserId(client, projectId, roleConfig.username, role);
  return { assigneeIds: [userId], outcome: 'set', role, username: roleConfig.username };
}

/**
 * Shapes a `resolveAssigneeIds` result into the echo `status_transition`/
 * `handoff_accept` return to the caller (agent-core Task #582) — the SAME
 * shape from both tools, factored here once rather than duplicated at both
 * call sites: `{outcome, role, username, id}`, `id` being the single
 * resolved numeric user id (`assigneeIds[0]`) or `null` for either degrade
 * outcome.
 */
function assigneeEcho(result) {
  const echo = {
    outcome: result.outcome,
    role: result.role,
    username: result.username,
    id: Array.isArray(result.assigneeIds) ? result.assigneeIds[0] : null,
  };
  // The meaning of the one outcome a caller must act on lives here, in the result, not in the tool description:
  // "set" needs no explanation and "untouched" means the move derived no role at all.
  if (result.outcome === 'role-not-configured') {
    echo.note =
      `a role ("${result.role}") was derived for this move but the project config names no username for it, so no ` +
      'assignee was set; the move itself went through';
  }
  return echo;
}

module.exports = { deriveAssigneeRole, resolveAssigneeIds, assigneeEcho, resetCacheForTest };
