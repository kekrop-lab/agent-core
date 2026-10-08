// VENDORED from agent-core@v2.11.3 — do not edit here; open a task in agent-core
/*
 * tools/lib/gitlab-context.cjs — resolves the GitLab connection facts a
 * report/park/comment tool needs (host, numeric project id, the acting
 * role's own PAT, the secrets directory) from environment variables, never
 * from a "tools/call" argument (#254).
 *
 * Lives under tools/lib/, NOT tools/ itself: server.cjs auto-discovers every
 * `*.cjs` file directly inside `tools/` as a standalone tool module (its own
 * header comment) and validates it against the {name, description,
 * inputSchema, handler} shape — a bare helper file dropped there would fail
 * that validation and take the whole server down at startup. A subdirectory
 * is never scanned (`fs.readdirSync` lists `lib` as one entry, which does not
 * end in `.cjs` and is skipped), so this file and its siblings are invisible
 * to auto-discovery by construction, not by a naming convention alone.
 *
 * WHY environment variables, not a call argument or the still-unbuilt
 * `.claude/mcp-gitlab.json` project-values file (`policy.cjs`'s
 * `PROJECT_CONFIG_SCHEMA`/`loadProjectConfig`, deliberately NOT created by
 * #249 and not in THIS Task's own Scope either): #262's own Task text
 * settles "the role comes from the session's declared identity ... never
 * from a call argument", leaving HOW that identity reaches the server as an
 * explicit "Out of scope: the session-wiring Task". This module makes the
 * same choice for the surrounding connection facts (host, project id): an
 * out-of-band, caller-independent channel a future wiring Task can populate
 * however it ends up spawning this process (env vars are the ordinary way a
 * parent process hands a child one), rather than inventing a second,
 * competing config-file convention ahead of that Task's own decision. A tool
 * handler in THIS family therefore only ever asks its OWN argument object
 * for the business data a call is about (e.g. `taskIid`, `role` INSIDE a
 * `dispatches[]` entry) — never for which GitLab instance/project/PAT to
 * use, the same separation `policy.cjs`'s narrowing rules keep between
 * caller-controlled `args` and a trusted, out-of-band `context` (see
 * `narrowResolveOwnThreadOnly`'s own doc-comment there).
 *
 * Required:
 *   MCP_GITLAB_HOST        base URL, no trailing /api (e.g. http://localhost:8929)
 *   MCP_GITLAB_PROJECT_ID  positive integer, this project's numeric id
 *   MCP_GITLAB_ROLE        which role's own PAT file to read — must be one
 *                          of policy.cjs's own ROLES enum, never invented
 * Optional:
 *   MCP_GITLAB_SECRETS_DIR default: unset — left unset here on purpose (#272),
 *                          so `gitlab.cjs`'s own `createClient()` applies ITS
 *                          default AND its main-worktree fallback (a linked
 *                          worktree carries no PAT file of its own — see that
 *                          module's own `readPatFileInternal()` header). This
 *                          module used to hard-default to
 *                          `.claude/secrets/gitlab` itself, which — being a
 *                          non-empty string — made `gitlab.cjs` treat it as
 *                          an EXPLICIT override and skip that fallback
 *                          entirely for every tool in this family
 *                          (report/park/comment), even though the sibling
 *                          resolver (`../context.cjs`, used by the
 *                          branch/tag/pipeline/milestone/work-item/status
 *                          family) never applied a default of its own at all
 *                          and so already got the fallback for free.
 *
 * `resolveContext()` never returns a partial result: it either returns the
 * full `{host, projectId, role, secretsDir}` object or throws
 * `GitlabContextError` naming the exact missing/invalid variable — the same
 * "a refusal is never a bare boolean" discipline every validator in this
 * repository follows, applied to configuration instead of a call argument.
 * `secretsDir` in that result is `undefined` when `MCP_GITLAB_SECRETS_DIR`
 * is not set — a valid, common case, not a missing/invalid one — so
 * `createClient()`/`hasPatFile()` apply their own default and fallback.
 */

'use strict';

const { ROLES } = require('../../policy.cjs');

class GitlabContextError extends Error {}

function resolveContext(env) {
  const e = env || process.env;

  const host = e.MCP_GITLAB_HOST;
  if (!host || typeof host !== 'string' || host.trim() === '') {
    throw new GitlabContextError('ERROR: MCP_GITLAB_HOST is required (base URL, e.g. http://localhost:8929) and was not set');
  }

  const projectIdRaw = e.MCP_GITLAB_PROJECT_ID;
  const projectId = Number(projectIdRaw);
  if (!projectIdRaw || !Number.isInteger(projectId) || projectId <= 0) {
    throw new GitlabContextError(
      `ERROR: MCP_GITLAB_PROJECT_ID must be a positive integer, got ${JSON.stringify(projectIdRaw)}`,
    );
  }

  const role = e.MCP_GITLAB_ROLE;
  if (!role || !ROLES.includes(role)) {
    throw new GitlabContextError(
      `ERROR: MCP_GITLAB_ROLE must be one of ${JSON.stringify(ROLES)}, got ${JSON.stringify(role)}`,
    );
  }

  const secretsDir = e.MCP_GITLAB_SECRETS_DIR || undefined;

  return { host, projectId, role, secretsDir };
}

module.exports = { resolveContext, GitlabContextError };
