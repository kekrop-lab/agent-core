#!/usr/bin/env node
// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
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
 * per-call "tools/call" argument.
 *
 * THIS PROJECT'S OWN MACHINE-READABLE CONFIG FILE (policy.cjs's
 * PROJECT_CONFIG_SCHEMA/validateProjectConfig/loadProjectConfig) IS WIRED
 * HERE (agent-core Task #565), one process-lifetime load-and-cache pair:
 * `loadAndCacheProjectConfig()`/`getProjectConfig()` below. The file's own
 * path arrives via the MCP_GITLAB_PROJECT_CONFIG env var, the same
 * `.mcp.json`-carried convention MCP_GITLAB_PROJECT_ID/MCP_GITLAB_REPO_LABEL
 * already use (`bootstrap.sh`'s own step 6). Two decisions, recorded here
 * rather than only in the originating Task text:
 *   1. Absent is FATAL, exactly like invalid (agent-core Task #578,
 *      reversing Task #565's original "absent is tolerated" doctrine —
 *      that decision was right when it was made, and stopped being right
 *      the moment v2.1.0 gave this config its first real consumers, #566's
 *      assignee derivation and #577's naming["extra-branches"]: a feature
 *      that silently degrades to "does nothing" because nobody noticed the
 *      config was never wired is worse than a server that refuses to start
 *      until it is). MCP_GITLAB_PROJECT_CONFIG unset (or blank), or naming
 *      a file that is not there, and `loadAndCacheProjectConfig()` throws,
 *      naming the env var and (when it was never set at all) the default
 *      path a project's own `bootstrap.sh` wiring uses. No opt-out, no
 *      grace period — see this Task's own "Decided by the Architect" list
 *      for why that is deliberate, not an oversight.
 *   2. Present-but-invalid is fatal — a config file that fails
 *      `loadProjectConfig`'s own `validateProjectConfig` (unreadable,
 *      unparsable, or schema-invalid) means someone wrote one and got it
 *      wrong: `loadAndCacheProjectConfig()` throws, and `server.cjs`'s own
 *      `main()` turns that into the identical one-stderr-line-then-exit-1
 *      startup failure `loadTools()`'s own `failStartup` already uses for
 *      every other bootstrap precondition — never a silent partial start.
 *      A freshly-seeded, still-blank template (every value in `<...>`
 *      placeholder form) is exactly this case, not the absent one above —
 *      it fails here the moment `bootstrap.sh` wires the env var onto it by
 *      default, with the precise field-level reason, rather than staying
 *      silently unwired the way it used to.
 * `server.cjs`'s `main()` calls `loadAndCacheProjectConfig()` exactly ONCE,
 * before the server ever answers a "tools/call" — never per call, and never
 * lazily on first use, so a bad (or absent) config fails the process before
 * a single request could see a half-configured server. Every tool handler
 * that later needs a value reads it back through `getProjectConfig()`,
 * which returns the SAME cached, validated config object every time this
 * module never re-reads the file mid-process, and — now that absent is
 * fatal too — never has to return `null` for "none configured" either: by
 * the time any tool handler runs, a valid config is guaranteed to exist.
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

const path = require('path');
const gitlab = require('./gitlab.cjs');
const { ROLES, loadProjectConfig } = require('./policy.cjs');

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
function getClient({ beforeRequest } = {}) {
  const ctx = resolveContext();
  const client = gitlab.createClient({ host: ctx.host, role: ctx.role, secretsDir: ctx.secretsDir, beforeRequest });
  return { client, projectId: ctx.projectId, repoLabel: ctx.repoLabel };
}

// The path a project's own bootstrap.sh wiring defaults MCP_GITLAB_PROJECT_CONFIG
// to on every generated .mcp.json entry (agent-core Task #578, decision 2) —
// named here purely so the "unset entirely" error message below can point at
// it; this module never reads that path itself when the env var is unset,
// it only reports it as the expected convention.
const DEFAULT_PROJECT_CONFIG_PATH = '.claude/mcp-gitlab-config.json';

// Process-lifetime cache for this project's own machine-readable config
// file — see the file header for the two decisions (absent fatal, invalid
// fatal) this pair implements. `projectConfigLoaded` is set true only on a
// SUCCESSFUL load — a throw (absent or invalid) leaves it false, so a
// caller that somehow survives the throw (this module's own test harness,
// never `server.cjs`'s own `main()`, which exits the process on it) sees a
// consistent "never loaded" state rather than a half-cached one.
let projectConfigLoaded = false;
let cachedProjectConfig = null;

/**
 * Loads and validates MCP_GITLAB_PROJECT_CONFIG exactly ONCE per process —
 * a second call just returns the already-cached result without touching the
 * filesystem again. Called from `server.cjs`'s own `main()`, before the
 * server starts answering "tools/call" requests. Returns the validated
 * config object. THROWS — never returns a refusal shape, never returns
 * `null` — when the env var is unset/blank, or when it names a file that
 * fails to load/validate (agent-core Task #578: absent is fatal, exactly
 * like invalid): a deployment misconfiguration this server cannot proceed
 * past, the same shape every other required-env-var check in this file
 * already uses, so `server.cjs`'s caller can `failStartup` on it exactly
 * like `loadTools()`'s own precondition failures.
 */
function loadAndCacheProjectConfig() {
  if (projectConfigLoaded) return cachedProjectConfig;
  const filePath = process.env.MCP_GITLAB_PROJECT_CONFIG;
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    throw new Error(
      'mcp-gitlab misconfiguration: environment variable MCP_GITLAB_PROJECT_CONFIG is required and not set ' +
        `(expected a path such as "${DEFAULT_PROJECT_CONFIG_PATH}") — this project's own machine-readable ` +
        'config file is mandatory; fill it in, then wire the env var (bootstrap.sh sets ' +
        'it on every server entry unconditionally, defaulting to that same path, unless --mcp-project-config ' +
        'names a different one)',
    );
  }
  const result = loadProjectConfig(filePath);
  if (!result.ok) {
    throw new Error(
      `mcp-gitlab misconfiguration: MCP_GITLAB_PROJECT_CONFIG=${JSON.stringify(filePath)} failed to load: ${result.reason}`,
    );
  }
  projectConfigLoaded = true;
  cachedProjectConfig = result.config;
  return cachedProjectConfig;
}

/**
 * Returns the cached project config — the SAME object
 * `loadAndCacheProjectConfig()` already validated and cached, never a fresh
 * re-read. Since absent is now fatal too (agent-core Task #578), this never
 * legitimately returns `null` for "none configured" the way it once did —
 * by the time any tool handler runs, `server.cjs`'s own `main()` has always
 * already loaded a genuinely valid config, or the process never started at
 * all. Throws if called before `main()` ever ran `loadAndCacheProjectConfig()`
 * at startup (a bug in this server, not a deployment fact) — never silently
 * answers with a stale or empty value for a load nobody actually attempted.
 */
function getProjectConfig() {
  if (!projectConfigLoaded) {
    throw new Error('mcp-gitlab internal error: getProjectConfig() called before loadAndCacheProjectConfig() ran at startup');
  }
  return cachedProjectConfig;
}

/**
 * The repository-relative (posix) path of the project config file this server
 * loaded: MCP_GITLAB_PROJECT_CONFIG made relative to the working directory
 * (the repository root; bootstrap.sh wires a relative path). The doc-first
 * author check (MCP-MR-17) reads the SAME file from the MR's target branch
 * through the API, so it needs the in-repository path, not the filesystem one.
 * A config outside the working directory has no repository path at all: that
 * THROWS (the doc-first gate turns it into a fail-closed "doc-first-inputs"),
 * never silently reading some other file. The path is taken from the server's
 * working directory, which is the repository root for a bootstrap.sh wiring.
 */
function getProjectConfigRepoPath() {
  const configured = process.env.MCP_GITLAB_PROJECT_CONFIG;
  const rel = path.relative(process.cwd(), path.resolve(String(configured))).split(path.sep).join('/');
  if (rel === '' || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) {
    throw new Error(
      `MCP_GITLAB_PROJECT_CONFIG=${JSON.stringify(configured)} is not inside the server's working directory ` +
        `${JSON.stringify(process.cwd())}, so it has no repository path to read at the MR's target branch`,
    );
  }
  return rel;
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

// Shared by the DevOps-reachable variable tools (variable_list, variable_set).
const DEVOPS_PERMISSION_FLOOR_HINT =
  'GitLab returned a bare 403 naming no reason. On the DevOps server that means the DevOps identity is not a ' +
  'project Maintainer: CI/CD variables need a project role above Developer, and the DevOps identity must be ' +
  'a project Maintainer. Ask the Architect to have its project member role raised; never use another ' +
  'role\'s PAT to work around this.';

/**
 * Wraps a handler BODY (not the whole `asToolResult` call — see the three
 * `variable-*.cjs` modules for the call shape) so a bare 403 from GitLab is
 * rewritten, in the refusal text itself, with `hint` before it ever reaches
 * `asToolResult`'s own GitlabRequestError catch (#288). Exists because a
 * project-role Developer token gets an IDENTICAL, reason-free 403 from BOTH
 * `GET` and `POST projects/:id/variables` — measured empirically against
 * this instance — which reads exactly like a bad or
 * missing PAT unless something says otherwise; GitLab documents Maintainer
 * as the actual minimum (measured here as "above Developer"). Every other
 * status code, and every other tool family, is left completely untouched:
 * this is a narrow, opt-in rewrite for the one call site that asked for it,
 * never a blanket reinterpretation of what 403 means everywhere in this
 * server. See `tests/mcp-gitlab-missing-ops.test.sh` for the case proving a
 * non-403 error passes through with no rewrite at all.
 *
 * @param {Function} fn the handler body.
 * @param {string} hint appended to a bare 403 on every role's server.
 * @param {string} [devopsHint] replaces `hint` only when MCP_GITLAB_ROLE is
 *   `devops` (#899): that identity is a project Maintainer, so a 403 there
 *   means its member role was never raised. Non-403 errors are untouched.
 */
function withPermissionFloorHint(fn, hint, devopsHint) {
  return async () => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof gitlab.GitlabRequestError && e.statusCode === 403) {
        // On the DevOps server (#899) the identity is provisioned as a
        // project Maintainer, so a bare 403 there means its member role was
        // never raised; "escalate to whoever holds Maintainer+" would send
        // the reader in a circle, hence the role-specific text.
        const chosen = devopsHint && process.env.MCP_GITLAB_ROLE === 'devops' ? devopsHint : hint;
        throw new gitlab.GitlabRequestError(`${e.message} — ${chosen}`, { statusCode: e.statusCode });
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
  DEVOPS_PERMISSION_FLOOR_HINT,
  loadAndCacheProjectConfig,
  getProjectConfig,
  getProjectConfigRepoPath,
};
