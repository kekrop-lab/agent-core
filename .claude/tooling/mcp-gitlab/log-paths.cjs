// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * log-paths.cjs — the one place `supervisor.cjs` and `call-journal.cjs`
 * both resolve WHERE their own log files live, so the directory is a
 * single source rather than two independently-hardcoded copies (Task
 * #498). "Where the files live" is a project coordinate
 * (`project_params.md`), not this module's own decision to make silently —
 * this file only supplies the DEFAULT and the override mechanism a project
 * can point elsewhere with.
 *
 * Default: `.claude/logs/mcp-gitlab/`, relative to this process's own
 * `cwd()` — the SAME resolution base `gitlab.cjs`'s `DEFAULT_SECRETS_DIR`
 * already uses for `.claude/secrets/gitlab` (that module's own header:
 * "relative to this process's own cwd — this is what already worked
 * correctly for the main checkout"). Claude Code spawns this server family
 * with `cwd` set to the project root that `.mcp.json` lives in, whether
 * that root is the main checkout or a session's own dispatched worktree —
 * the same launch mechanics `docs/mcp-gitlab.md` already documents for the
 * server itself, unchanged by this Task.
 *
 * `MCP_GITLAB_LOG_DIR`, when set, is used VERBATIM (resolved to an
 * absolute path) and no further lookup is attempted — the identical
 * "explicit override wins outright, no fallback layered under it" contract
 * `MCP_GITLAB_SECRETS_DIR` already has in `context.cjs`/`gitlab.cjs`.
 */

'use strict';

const path = require('path');

const DEFAULT_LOG_DIR = path.join('.claude', 'logs', 'mcp-gitlab');

/** Resolves the absolute log directory for this process, per this module's own header. */
function resolveLogDir() {
  const override = process.env.MCP_GITLAB_LOG_DIR;
  if (typeof override === 'string' && override.trim() !== '') {
    return path.resolve(override);
  }
  return path.resolve(process.cwd(), DEFAULT_LOG_DIR);
}

module.exports = { resolveLogDir, DEFAULT_LOG_DIR };
