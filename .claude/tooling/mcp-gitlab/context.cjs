#!/usr/bin/env node
// VENDORED from agent-core@v2.0.17 — do not edit here; open a task in agent-core
/*
 * mcp-gitlab/context.cjs — small shared helper the branches/tags/pipelines/
 * milestones/label-events tool modules (#257, child of the mcp-gitlab
 * server Issue #248) use to obtain a GitLab client and this project's
 * numeric project id, without each of those tool modules duplicating the
 * same env-var plumbing and error shaping.
 *
 * Deliberately NOT itself a tool module — it exports no
 * {name, description, inputSchema, handler} shape — and deliberately NOT
 * placed directly inside tools/: server.cjs auto-discovers every `*.cjs`
 * file directly inside that directory as a tool module and fails startup on
 * the first one that does not match the required shape (server.cjs's own
 * header, "TOOL MODULES ARE AUTO-DISCOVERED"). This file lives here, a
 * sibling of gitlab.cjs/policy.cjs, exactly where a shared, non-tool module
 * belongs.
 *
 * Configuration is read from environment variables — the same
 * per-process-lifetime caching server.cjs's own header sanctions a tool
 * module doing ("scoped to its own process lifetime"; this module does not
 * itself cache the client, but nothing here stops the value from living for
 * the length of one process run): MCP_GITLAB_HOST, MCP_GITLAB_ROLE,
 * MCP_GITLAB_PROJECT_ID, and the optional MCP_GITLAB_SECRETS_DIR (defaults
 * to gitlab.cjs's own default, .claude/secrets/gitlab). None of these is a
 * per-call "tools/call" argument — this project's own machine-readable
 * config file (policy.cjs's PROJECT_CONFIG_SCHEMA / loadProjectConfig) is
 * explicitly out of scope for creation by this Task too (policy.cjs's own
 * file header); wiring THAT file as the source of these values is a later
 * Task's concern, not invented here.
 *
 * The optional MCP_GITLAB_REPO_LABEL env var (#252, the work-item tools)
 * names this project's own "repo::<name>" label — the one label
 * work_item_create sets itself, from the server's own config, never from a
 * caller argument (#252's own Scope: "repo::* is set by the server ... and
 * is not an accepted input"). Left unset, `getClient().repoLabel` is
 * `null`, and any tool that requires it fails its own precondition rather
 * than silently creating an item with no repo:: label at all.
 *
 * A missing/invalid value here is a genuine deployment misconfiguration,
 * not a business-rule refusal an agent can act on by retrying with
 * different call arguments — so `resolveContext()`/`getClient()` THROW a
 * plain Error naming exactly which variable is missing, rather than
 * returning a refusal-shaped tool result. Every tool handler in this family
 * lets that propagate: per server.cjs's own contract, an unexpected
 * exception escaping a handler becomes a JSON-RPC TOOL_HANDLER_ERROR frame,
 * never a normal tool result — exactly right for "the server itself is not
 * configured", as opposed to "the caller's own arguments were rejected" (a
 * GitLab-side outcome such as "this tag already exists" IS the latter, and
 * is shaped as a normal isError:true tool result by `asToolResult` below).
 *
 * EXPECTATION THIS TASK'S OWN SCOPE STATES EXPLICITLY (#257): an operation a
 * role genuinely needs and this tool family does not cover is a finding to
 * raise — a Task/Issue, or a note to the Architect/Reviewer — never a
 * silent fallback to a raw shell/glab call that routes around the fence
 * this whole mcp-gitlab family exists to build (#248's own "Why"). Every
 * tool module in this family carries this same expectation; it is stated
 * once, here, rather than copy-pasted into all fifteen headers.
 */

'use strict';

const gitlab = require('./gitlab.cjs');
const { ROLES } = require('./policy.cjs');

function requireEnv(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`mcp-gitlab misconfiguration: environment variable ${name} is required and not set`);
  }
  return value;
}

/**
 * Reads the four env vars this whole tool family needs, plus the optional
 * fifth (see file header). Throws (see file header) on anything
 * missing/invalid among the required four.
 *
 * MCP_GITLAB_ROLE is validated against policy.cjs's own ROLES enum, not
 * merely checked for non-emptiness (#258, session identity: "no default
 * role, no ambient fallback — an undeclared role is a fail-stop") — parity
 * with tools/lib/gitlab-context.cjs's own resolveContext(), which already
 * enforced this for the report/park/comment tool family (#254). Before this
 * fix an unrecognized role string (a typo, or a role this project never
 * provisioned) surfaced only indirectly, once gitlab.cjs's own createClient()
 * tried and failed to read `<role>.pat` — a real fail-stop, but one that
 * named "no such PAT file" rather than "not a recognized role", and one a
 * caller could not distinguish from an ordinary missing-credential case.
 * Checked HERE, before any PAT file is even looked up, so the two failure
 * modes this Task's own Oracle asks for — "fail-stop on an undeclared role"
 * and "fail-stop on a missing PAT file" — are genuinely distinct outcomes.
 */
function resolveContext() {
  const host = requireEnv('MCP_GITLAB_HOST');
  const role = requireEnv('MCP_GITLAB_ROLE');
  if (!ROLES.includes(role)) {
    throw new Error(`mcp-gitlab misconfiguration: MCP_GITLAB_ROLE must be one of ${JSON.stringify(ROLES)}, got ${JSON.stringify(role)}`);
  }
  const projectIdRaw = requireEnv('MCP_GITLAB_PROJECT_ID');
  const projectId = Number(projectIdRaw);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    throw new Error(
      `mcp-gitlab misconfiguration: MCP_GITLAB_PROJECT_ID must be a positive integer, got "${projectIdRaw}"`,
    );
  }
  const secretsDir = process.env.MCP_GITLAB_SECRETS_DIR || undefined;
  const repoLabel = process.env.MCP_GITLAB_REPO_LABEL || null;
  return { host, role, projectId, secretsDir, repoLabel };
}

/** Builds a fresh GitLab client bound to this role's own PAT file, plus this project's numeric id and its configured repo::* label (or null — see file header). */
function getClient() {
  const ctx = resolveContext();
  const client = gitlab.createClient({ host: ctx.host, role: ctx.role, secretsDir: ctx.secretsDir });
  return { client, projectId: ctx.projectId, repoLabel: ctx.repoLabel };
}

/** Builds "/projects/<id><suffix>" — suffix may be empty/omitted for the project resource itself. */
function projectPath(projectId, suffix) {
  if (!suffix) return `/projects/${projectId}`;
  const normalized = suffix.startsWith('/') ? suffix : `/${suffix}`;
  return `/projects/${projectId}${normalized}`;
}

/**
 * Runs `fn()`; if it throws a `GitlabRequestError` whose statusCode is
 * exactly `notFoundStatus`, returns `fallbackValue` instead of propagating.
 * Any other outcome (a different status, a transport error, a non-GitLab
 * error) still propagates. The one recurring "does X already exist" probe
 * every refuse-on-collision check in this tool family needs (e.g.
 * tag_create's "does this tag already exist" check).
 */
async function probeStatus(fn, notFoundStatus, fallbackValue) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof gitlab.GitlabRequestError && e.statusCode === notFoundStatus) {
      return fallbackValue;
    }
    throw e;
  }
}

/** A successful tool result carrying `value` (stringified if not already a string) as its one text block. */
function textResult(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return { isError: false, content: [{ type: 'text', text }] };
}

/** A refused tool result — never a bare boolean: always a message, plus optional structured `extra`. */
function refusedResult(message, extra) {
  const payload = extra ? Object.assign({ error: message }, extra) : { error: message };
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(payload) }] };
}

/**
 * Wraps a handler body so a `GitlabRequestError`/`GitlabVerificationError` —
 * a real GitLab-side outcome the caller needs to read and react to, a
 * business-level refusal rather than a bug — comes back as a normal
 * isError:true tool result instead of an uncaught exception. Any other
 * error (a `GitlabTokenError` from misconfiguration, or a genuine bug) is
 * left to propagate to server.cjs's own TOOL_HANDLER_ERROR path.
 */
async function asToolResult(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof gitlab.GitlabRequestError || e instanceof gitlab.GitlabVerificationError) {
      return refusedResult(e.message, e.statusCode ? { statusCode: e.statusCode } : undefined);
    }
    throw e;
  }
}

/**
 * Wraps a handler BODY (not the whole `asToolResult` call — see the three
 * `variable-*.cjs` modules for the call shape) so a bare 403 from GitLab is
 * rewritten, in the refusal text itself, with `hint` before it ever reaches
 * `asToolResult`'s own GitlabRequestError catch (#288). Exists because a
 * project-role Developer token gets an IDENTICAL, reason-free 403 from BOTH
 * `GET` and `POST projects/:id/variables` — measured empirically against
 * this instance (docs/gitlab-field-lessons.md) — which reads exactly like a bad or
 * missing PAT unless something says otherwise; GitLab documents Maintainer
 * as the actual minimum (measured here as "above Developer"). Every other
 * status code, and every other tool family, is left completely untouched:
 * this is a narrow, opt-in rewrite for the one call site that asked for it,
 * never a blanket reinterpretation of what 403 means everywhere in this
 * server. See `tests/mcp-gitlab-missing-ops.test.sh` for the case proving a
 * non-403 error passes through with no rewrite at all.
 */
function withPermissionFloorHint(fn, hint) {
  return async () => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof gitlab.GitlabRequestError && e.statusCode === 403) {
        throw new gitlab.GitlabRequestError(`${e.message} — ${hint}`, { statusCode: e.statusCode });
      }
      throw e;
    }
  };
}

module.exports = {
  resolveContext,
  getClient,
  projectPath,
  probeStatus,
  textResult,
  refusedResult,
  asToolResult,
  withPermissionFloorHint,
};
