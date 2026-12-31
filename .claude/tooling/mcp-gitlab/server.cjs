#!/usr/bin/env node
// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * mcp-gitlab/server.cjs — the stdio JSON-RPC skeleton for this repository's
 * own GitLab MCP server (#248, this Task: #250). Node, `.cjs`, standard
 * library only — no SDK, no `package.json`, following the precedent of the
 * other four dependency-free scripts already in `tooling/`
 * (`mine-severity.cjs`, `mine-dispatch-tokens.cjs`,
 * `check-status-transitions.cjs`). No
 * container, no port: Claude Code itself spawns this process, over stdio,
 * for the lifetime of one session.
 *
 * INVARIANT — stdout carries protocol frames only, nothing else, ever.
 * Every diagnostic (startup errors, anything a human or a log needs) goes
 * to stderr. One stray byte on stdout — a stray console.log, a warning
 * printed by a required module, a half-written line — corrupts the
 * line-delimited JSON-RPC stream and breaks the whole session, not just the
 * call in flight. `tests/mcp-gitlab-server.test.sh` pins this by asserting
 * every line this process ever writes to stdout, for its entire run,
 * parses as JSON.
 *
 * Wire protocol: line-delimited JSON-RPC 2.0 over stdio (one JSON object
 * per line, request in on stdin, response out on stdout) — the shape a
 * real MCP client speaks, hand-rolled here rather than pulled in from an
 * SDK dependency. Three methods, per this Task's own Scope (anything
 * GitLab-specific is a later Task's tool module, not this file's concern):
 *
 *   - "initialize": returns this server's protocol/version/capabilities,
 *     plus the standard "instructions" slot (#414).
 *   - "tools/list": returns the registered tools this process's own role may call (every one, for the
 *     full-access Architect).
 *   - "tools/call": invokes one registered tool by name with its arguments.
 *
 * A JSON-RPC message with no "id" is a NOTIFICATION (e.g. the
 * "notifications/initialized" a real MCP client sends right after
 * "initialize"): per JSON-RPC 2.0, a notification never gets a response —
 * not even for an unknown method — because silence is itself correct
 * protocol behaviour there, not a missing frame.
 *
 * A REFUSED PRECONDITION IS A TOOL RESULT, NEVER A TRANSPORT ERROR. When a
 * registered tool's own handler decides its call cannot proceed (a bad
 * argument, a business rule it enforces), it returns a normal
 * "tools/call" result shaped `{content, isError: true}` — a JSON-RPC
 * SUCCESS frame the agent can read and act on. A JSON-RPC *error* object
 * is reserved for a transport/protocol-level problem this server itself
 * detects: malformed JSON, an unknown method, an unknown tool name, a
 * "tools/call" whose "arguments" do not conform to the target tool's own
 * `inputSchema` (see the next paragraph), or a tool handler that threw an
 * unexpected exception (a bug, not a deliberate refusal). A ROLE-PERMISSION
 * REFUSAL (see "THE PER-ROLE PERMISSION GATE" below, #334) is the SAME
 * "tool result" bucket as a handler's own business refusal, never a
 * transport error: the tool NAME is real and well-known, only THIS caller's
 * role may not invoke it — exactly the shape `policy.cjs`'s own
 * `checkToolPermission` already returns (`{ok:false, reason, ...}`, never a
 * bare boolean), read and acted on by the caller the same way every other
 * refusal in this family is.
 *
 * THE PER-ROLE PERMISSION GATE (#334) — `handleToolsCall` below resolves the
 * caller's own role from `MCP_GITLAB_ROLE` and calls `policy.cjs`'s
 * `checkToolPermission(role, tool.name, args, context)` BEFORE the target
 * tool's `inputSchema` is even checked, let alone its handler run. `context`
 * is `{}` for every tool except `mr_thread_resolve`, for which it is
 * resolved live by `resolveThreadAuthorRoleContext` (#335 — see that
 * function's own header, and the comment at this gate's own call site,
 * below, for the full record). Before #334 this
 * file never `require()`d `policy.cjs` at all: `checkToolPermission`,
 * `ARCHITECT_ONLY_TOOLS` and `ROLE_TOOL_MATRIX` were data with no consumer on
 * the live call path, so every `mcp-gitlab-<role>` process — all of them
 * registering the identical, unfiltered tool registry — let any role invoke
 * any tool its own GitLab project permissions happened not to block, an
 * Architect-only tool (`mr_merge`, `status_transition`, `release_delete`,
 * `pipeline_retry`, `job_retry`, `sibling_issue_create`, ...) included. An
 * unset or unrecognized `MCP_GITLAB_ROLE` is refused here too — the SAME
 * fail-stop shape `context.cjs`'s own `resolveContext()` already applies for
 * every GitLab-touching tool (never a default/ambient role) — but resolved
 * INDEPENDENTLY of `MCP_GITLAB_HOST`/`MCP_GITLAB_PROJECT_ID`: this gate must
 * run for every "tools/call", including one whose own tool (e.g. "health")
 * needs no GitLab connection at all, and gating it on unrelated connectivity
 * configuration would refuse a harmless call for the wrong reason. See
 * `resolveCallerRole()`'s own comment below for why this is a deliberate,
 * narrower re-implementation rather than a call to either existing
 * `resolveContext()` (this file's sibling `context.cjs`, or
 * `tools/lib/gitlab-context.cjs`).
 *
 * EVERY "tools/call" IS VALIDATED AGAINST THE TARGET TOOL'S OWN
 * `inputSchema` BEFORE THE HANDLER EVER RUNS (#304) — `schema-validate.cjs`,
 * required at the top of this file, is that check. Before #304 a tool's
 * `additionalProperties: false` was documentation, never enforcement: any
 * handler that read its object argument field-by-field silently discarded
 * whatever else arrived, and the caller read that as success (one such
 * gap wrote the stray key straight into the tracker — `policy.cjs`'s
 * `validateDependsOnEntry`/`serializeDependsOn`). A schema violation is
 * refused with an INVALID_PARAMS JSON-RPC error, the same bucket "unknown
 * tool name" already uses just below — never forwarded to the handler. A
 * tool's own domain-level refusal for the SAME fact (e.g.
 * `report-schema.cjs`'s `validateDispatchEntry` unknown-key rule) stays in
 * place as a second line, reachable only by a caller that invokes that
 * validator directly, bypassing this server entirely.
 *
 * TOOL MODULES ARE AUTO-DISCOVERED, NEVER REGISTERED BY EDITING THIS FILE.
 * Every `*.cjs` file directly inside `tools/` (overridable for testing via
 * the MCP_GITLAB_TOOLS_DIR env var — never used in production, where the
 * bundled `tools/` next to this file is always the directory) must
 * `module.exports` an object shaped:
 *
 *   {
 *     name: "<unique-tool-name>",           // non-empty string
 *     description: "<what an agent reads>", // non-empty string
 *     inputSchema: { ... },                 // a plain object (JSON Schema)
 *     handler(args, call) { ... }           // sync or async function
 *   }
 *
 * `call` (call-context.cjs) carries the abort signal of this one call, its
 * start time and `progress(message)`; a tool that neither waits nor needs to
 * stop ignores it.
 *
 * `handler` receives the "arguments" object from the "tools/call" request
 * (defaulted to {} when omitted) and returns (or resolves to) a
 * `{content, isError}` tools/call result — see `tools/health.cjs` for the
 * trivial worked example this Task ships for its own oracle. A later Task
 * drops its own file into `tools/` and touches nothing in this file at
 * all — that is the whole point of auto-discovery: eleven later Tasks
 * would otherwise all edit one registry and collide by construction.
 *
 * REGISTRATION HERE IS NOT THE WHOLE JOB — A NEW TOOL STILL NEEDS ROUTING
 * IN `policy.cjs` (#268; discovered the hard way twice — #261, then #254 —
 * each as a routing-only follow-up commit after a later pipeline caught
 * the omission). Dropping a `*.cjs` file into `tools/` makes the server
 * expose the tool over "tools/list"/"tools/call"; it says nothing about
 * WHO may call it. That is decided separately, in
 * `tooling/mcp-gitlab/policy.cjs`, by adding the new tool's name to
 * exactly one of:
 *
 *   - `READ_TOOLS` — a read-only operation, reachable by every role
 *     `checkToolPermission` grants read access to;
 *   - `ARCHITECT_ONLY_TOOLS` PLUS the appropriate `ROLE_TOOL_MATRIX` entry
 *     — an Architect-only write, per `policy.cjs`'s own comments on each
 *     list for what "Architect-only" means here;
 *   - or a specific role's own `ROLE_TOOL_MATRIX` entry, for a write
 *     reachable by that role and no other.
 *
 * `policy.cjs`'s `architect-only-tools-consistency` check (its own CLI
 * subcommand `architect-only-consistency`, #257) asserts `ARCHITECT_ONLY_TOOLS`
 * agrees with the actual enforcement data (`READ_TOOLS` + `ROLE_TOOL_MATRIX`)
 * in both directions and fails the pipeline when a new tool's name is
 * reachable by nobody-in-particular or is inconsistently listed — but that
 * assertion is a safety net, not the primary signal. `checkToolPermission`
 * ITSELF is what actually enforces the matrix at call time: `handleToolsCall`
 * below calls it, keyed on `MCP_GITLAB_ROLE`, for every "tools/call", before
 * the target tool's own handler ever runs (#334 — see "THE PER-ROLE
 * PERMISSION GATE" above). CORRECTED, #334: this paragraph used to claim a
 * tool a Task adds and never routes anywhere "is refused by every role at
 * call time regardless (default-deny)" — that was false until #334 landed;
 * before it, this file never `require()`d `policy.cjs` at all, so nothing on
 * the call path consulted `ARCHITECT_ONLY_TOOLS`/`ROLE_TOOL_MATRIX` for ANY
 * tool, routed or not. The claim is true now, as a consequence of the gate
 * above — but the un-routed case is still worth naming: an un-routed tool is
 * refused for every non-Architect role by the default-deny posture (correct,
 * but unhelpful — it behaves exactly like a deliberately Architect-only tool,
 * silently, until `architect-only-consistency` or `tool-modules-consistency`
 * catches the omission). Route the new tool name in the SAME commit that
 * adds its module.
 *
 * MISSING OR INVALID CONFIGURATION — this file's own bootstrap
 * precondition is the tools directory itself: it must exist, and every
 * `*.cjs` file directly inside it must load without throwing, match the
 * shape above, declare no two files under the same tool name, AND declare
 * an `inputSchema` `schema-validate.cjs`'s `assertSchemaSupported` can fully
 * enforce (#304) — a schema using a construct outside that module's own
 * documented dialect (its header names the exact keyword/type vocabulary)
 * fails startup the same way a malformed module does, rather than loading
 * with a check that would silently pass at call time. Any violation exits
 * non-zero with exactly one stderr line naming the offending path (the
 * directory itself, the one bad module file, or — for a schema failure —
 * the module file plus the tool name and the exact unsupported construct) —
 * never a stack trace, never a silent partial registry. This is
 * deliberately the ONLY configuration this skeleton itself understands FOR
 * TOOL DISCOVERY; a GitLab-specific settings file (credentials, project id,
 * label vocabulary) belongs to the tool modules that need it, not to the
 * transport skeleton — narrowed by TWO exceptions, both immediately below:
 * this file DOES build one real GitLab client of its own, via `context.cjs`,
 * but only for `mr_thread_resolve`'s own-thread-authorship check
 * (`resolveThreadAuthorRoleContext`), never for tool discovery or startup
 * itself — that is a permission-gate concern (like `policy.cjs`, required
 * here since #334), not a second competing tool-connectivity convention. AND
 * (Task #565, made mandatory by Task #578) `main()` below ALSO calls
 * `context.cjs`'s own `loadAndCacheProjectConfig()` once, at startup, so a
 * missing OR present-but-invalid project config file fails the process the
 * same way a bad tools directory does — see that function's own header for
 * the two decisions it implements (absent fatal, invalid fatal) and
 * MCP_GITLAB_PROJECT_CONFIG's own meaning.
 *
 * STATELESS BY DESIGN, WITH ONE PROCESS-LIFETIME EXCEPTION (#565). Nothing
 * is cached between "tools/call" REQUESTS in this file — every call is
 * handled independently, with no per-call session state carried over from
 * the previous one. Restarting this process is always a valid recovery from
 * any wedged state. The one deliberate exception is the STARTUP-TIME project
 * config load above: `context.cjs` caches it for this process's whole
 * lifetime (never re-read mid-run), by design — it is bootstrap
 * configuration, not call state, exactly like the tool registry `loadTools()`
 * builds once in this same function and never rebuilds. A future
 * GitLab-specific tool module MAY cache something scoped to its own process
 * lifetime (e.g. a
 * work-item type id looked up once per run), but that is that module's own
 * decision, never this file's.
 *
 * THE CALL JOURNAL (#498). `handleToolsCall` below records one line per
 * "tools/call" through `call-journal.cjs` — which tool, which role-scoped
 * server, the outcome (ok/refusal/error), a redacted reason where there is
 * one, and the duration — at every one of its own exit points. This file
 * is launched, as of #498, through `supervisor.cjs` rather than directly:
 * that wrapper captures this process's stderr and exit code/signal to a
 * second, separate log, so a crash and an in-band refusal both leave
 * evidence. See `bounded-log.cjs` and `log-paths.cjs` for the log
 * locations and the rotation cap; neither log can ever carry a secret.
 *
 * THE STDIN "close" EVENT IS JOURNALED TOO (Task #553). The 2026-09-06
 * outage this Task's own origin Task records left an ordinary client
 * disconnect and a hard process kill indistinguishable in the logs — both
 * are silence, because before this Task `main()`'s `rl.on('close', ...)`
 * did nothing but exit. That event is worth capturing precisely BECAUSE it
 * is the one client-side signal that reaches this process's own JS at all:
 * readline's `close` fires the moment stdin's pipe is closed at the OS
 * level, on every platform this project runs on, Windows included — unlike
 * a POSIX signal, there is no `TerminateProcess`-shaped bypass for it,
 * because it is not a signal handler in the first place, it is this
 * process reading EOF off its own stdin. See the `rl.on('close', ...)`
 * handler in `main()` below for what gets written and why a "disconnect"
 * journal outcome is a deliberate, new addition to `call-journal.cjs`'s own
 * outcome vocabulary rather than an overload of "ok"/"refusal"/"error".
 */

'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { assertSchemaSupported, validateToolArgs } = require('./schema-validate.cjs');
const policy = require('./policy.cjs');
const ctxLib = require('./context.cjs');
const { createCall, CallStoppedError } = require('./call-context.cjs');
const callJournal = require('./call-journal.cjs');
const { ruleFromReason } = require('./refusal-rule.cjs');

// Rule-hit journal (Task #719): one line per refused call, under a stable
// rule id `<tool>:<rule>`. Loaded defensively — a missing module (a partial
// vendoring) must never take the server down, exactly like the call journal.
let ruleHitJournal = null;
try {
  ruleHitJournal = require('../rule-hit-journal.cjs');
} catch {
  ruleHitJournal = null;
}

// Task #553 — this process's own start time, so the stdin-close journal
// entry (main()'s rl.on('close', ...) below) can report how long this
// server actually ran before the client disconnected, without needing a
// second timestamp source.
const SERVER_STARTED_AT = Date.now();

const SERVER_NAME = 'mcp-gitlab';
const SERVER_VERSION = '0.1.0';
// The wire-protocol version this hand-rolled implementation speaks — an
// implementation detail of this server, not a claim of conformance to any
// particular external SDK release.
const PROTOCOL_VERSION = '2024-11-05';

// The MCP protocol's own standard "instructions" slot (#414, the code half
// of #407): a real client loads this into the session automatically, so it
// is the load-bearing place to say what this server is and when to use it
// — never a second copy of the methodology (that would recreate #407's own
// two-sources-of-truth defect), just a pointer to the tools' own
// descriptions. Vendored identically into every consumer's own project —
// see coder/project_patterns.md's portability rule — so this string names
// no host, no numeric project id, no project/repo name and no tracker URL.
const SERVER_INSTRUCTIONS =
  'This server is pinned to exactly one GitLab project for its whole lifetime ' +
  '(MCP_GITLAB_PROJECT_ID): every tool acts on that project and no other. The ' +
  'one exception is sibling_issue_create, the sole cross-project write — it ' +
  "files a new Issue into a DIFFERENT project's tracker, named explicitly by " +
  'the caller. The second exception is the Architect-only group_variable_* ' +
  "tools, which act on the pinned project's ancestor groups only and only " +
  'where the config sets groupWrites. Perform every tracker and merge-request mutation through these ' +
  'tools, never through a hand-assembled glab/curl/GraphQL call.';

/**
 * Writes one JSON-RPC frame to stdout, newline-terminated, and nothing
 * else — the single choke point every response goes through, so the
 * "stdout carries protocol frames only" invariant has exactly one place to
 * hold.
 */
function writeFrame(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

/** Writes one diagnostic line to stderr — never stdout. */
function logError(message) {
  process.stderr.write(`ERROR: ${message}\n`);
}

/** Prints one stderr line naming the offending path and exits non-zero. */
function failStartup(message) {
  logError(message);
  process.exit(1);
}

/**
 * Validates one required tool-module export shape. Returns null when the
 * shape is valid, or a human-readable reason string naming exactly what is
 * missing/wrong otherwise.
 */
function validateToolShape(mod) {
  if (mod === null || typeof mod !== 'object') {
    return 'module.exports is not an object';
  }
  if (typeof mod.name !== 'string' || mod.name.length === 0) {
    return 'missing required non-empty string export "name"';
  }
  if (typeof mod.description !== 'string' || mod.description.length === 0) {
    return 'missing required non-empty string export "description"';
  }
  if (typeof mod.inputSchema !== 'object' || mod.inputSchema === null) {
    return 'missing required object export "inputSchema"';
  }
  if (typeof mod.handler !== 'function') {
    return 'missing required function export "handler"';
  }
  return null;
}

/**
 * Auto-discovers every tool module directly inside `toolsDir` (no
 * recursion into subdirectories — a tool module is exactly one file), in
 * sorted file-name order for deterministic `tools/list` output. Any
 * problem — the directory itself missing, a file that throws on require(),
 * a file with the wrong export shape, or two files claiming the same tool
 * name — is this file's own "missing or invalid configuration" case: one
 * stderr line naming the offending path, then a non-zero exit. Never
 * a partially populated registry.
 */
function loadTools(toolsDir) {
  let stat;
  try {
    stat = fs.statSync(toolsDir);
  } catch {
    failStartup(`tools directory not found: ${toolsDir}`);
  }
  if (!stat.isDirectory()) {
    failStartup(`tools path is not a directory: ${toolsDir}`);
  }

  const files = fs
    .readdirSync(toolsDir)
    .filter((f) => f.endsWith('.cjs'))
    .sort();

  const registry = new Map();
  for (const file of files) {
    const fullPath = path.join(toolsDir, file);
    let mod;
    try {
      // eslint-disable-next-line global-require -- dynamic auto-discovery is the point
      mod = require(fullPath);
    } catch (err) {
      failStartup(`invalid tool module ${fullPath}: failed to load: ${err.message}`);
    }
    const problem = validateToolShape(mod);
    if (problem) {
      failStartup(`invalid tool module ${fullPath}: ${problem}`);
    }
    if (registry.has(mod.name)) {
      failStartup(`invalid tool module ${fullPath}: duplicate tool name "${mod.name}" already registered by another module`);
    }
    // Fail LOUD at load time when this tool's own inputSchema uses a
    // construct schema-validate.cjs cannot enforce, rather than silently
    // registering a tool whose "additionalProperties: false" (or any other
    // declared constraint) would never actually be checked at call time —
    // see schema-validate.cjs's own header for why a silent pass here would
    // reproduce the exact defect this central check exists to close (#304).
    try {
      assertSchemaSupported(mod.inputSchema, mod.name);
    } catch (err) {
      failStartup(`invalid tool module ${fullPath}: ${err.message}`);
    }
    registry.set(mod.name, mod);
  }
  return registry;
}

/**
 * Builds the "tools/list" result, sorted by name for determinism, restricted to the tools `role` may call
 * (`policy.permittedToolsFor`; `['*']` — the Architect — keeps the whole registry). Why filter at all: a
 * Claude Code agent whose `tools:` names this server but not ToolSearch loads the FULL description and
 * schema of every tool the server lists into context on every model call, so listing tools a role can only
 * ever be refused costs it tokens for nothing (#731). "tools/call" is unchanged: the registry stays whole
 * there, so a non-permitted-but-real tool is still a permission refusal, never "unknown tool".
 */
function toolsListResult(registry, role) {
  const permitted = policy.permittedToolsFor(role);
  const visible = permitted.includes('*') ? [...registry.values()] : [...registry.values()].filter((t) => permitted.includes(t.name));
  const tools = visible
    .map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { tools };
}

/** JSON-RPC 2.0 standard error codes this server actually uses. */
const RPC_ERROR = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  TOOL_HANDLER_ERROR: -32000,
};

function errorFrame(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

function resultFrame(id, result) {
  return { jsonrpc: '2.0', id, result };
}

/**
 * Resolves and validates the caller's own role from `MCP_GITLAB_ROLE` — the
 * SAME env var `context.cjs`'s `resolveContext()` and
 * `tools/lib/gitlab-context.cjs`'s own `resolveContext()` already validate
 * against `policy.ROLES` for every GitLab-touching tool. This is a
 * DELIBERATE, narrower re-implementation, not a call to either of those:
 * both of them also require `MCP_GITLAB_HOST`/`MCP_GITLAB_PROJECT_ID` to be
 * set, because every tool THEY resolve context for actually talks to
 * GitLab. The permission gate below has to run for EVERY "tools/call",
 * including one whose own tool needs no GitLab connection at all (`health`
 * is the standing example) — coupling role resolution to unrelated
 * connectivity configuration would refuse a harmless call for the wrong
 * reason, and would make the transport skeleton itself depend on
 * GitLab-specific configuration it otherwise knows nothing about (this
 * file's own "MISSING OR INVALID CONFIGURATION" section above is explicit
 * that GitLab settings are out of THIS file's scope). Same fail-stop shape
 * either way: missing or unrecognized is a deployment misconfiguration this
 * server cannot proceed past, thrown rather than returned — never a
 * default/ambient role.
 */
function resolveCallerRole() {
  const role = process.env.MCP_GITLAB_ROLE;
  if (typeof role !== 'string' || role.trim() === '') {
    throw new Error('mcp-gitlab misconfiguration: MCP_GITLAB_ROLE is required and not set');
  }
  if (!policy.ROLES.includes(role)) {
    throw new Error(
      `mcp-gitlab misconfiguration: MCP_GITLAB_ROLE must be one of ${JSON.stringify(policy.ROLES)}, got ${JSON.stringify(role)}`,
    );
  }
  return role;
}

/**
 * Builds the "tools/call" result for a `policy.checkToolPermission` refusal
 * — a REFUSED PRECONDITION (see this file's own header), never a transport
 * error: the tool name is real, only this role may not call it. Mirrors the
 * shape every other refusal in this tool family already uses
 * (`ctxLib.refusedResult` in `context.cjs`): a JSON text blob carrying
 * `error` plus whatever extra fields the refusal itself supplied.
 */
function permissionRefusedToolResult(permission) {
  const payload = { error: permission.reason, role: permission.role, tool: permission.tool };
  if (permission.allowed) payload.allowed = permission.allowed;
  if (permission.suggestion) payload.suggestion = permission.suggestion;
  return { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: true };
}

/**
 * Resolves the ONE per-call fact `narrowResolveOwnThreadOnly` (policy.cjs)
 * needs — `context.threadAuthorRole` — for the `mr_thread_resolve` tool
 * ONLY (#335, replacing #334 rework r1's "no channel exists" holding
 * position for this rule specifically — `handoff_signal`'s own-Task-only
 * rule stays genuinely unfixable, see policy.cjs's own comment where
 * `narrowHandoffOwnTaskOnly` used to live).
 *
 * TWO LIVE, READ-ONLY GITLAB CALLS, NO CALLER-SUPPLIED CLAIM TRUSTED
 * ANYWHERE:
 *   1. `GET /user` — "who does GitLab say I am", using WHATEVER PAT this
 *      role's own process is holding (`ctxLib.getClient()` reads it exactly
 *      the way every other tool in this family does; this function invents
 *      no new credential path).
 *   2. `GET .../discussions/<id>` — the target thread's own first note,
 *      whose `author.username` is GitLab's own record of who actually
 *      created it — not anything the calling agent's own "arguments" object
 *      could assert its way around (policy.cjs's own header on this rule:
 *      `args` is caller-controlled, `context` is not).
 *
 * NO PROJECT-SPECIFIC "ROLE -> USERNAME" TABLE IS NEEDED, unlike what this
 * rule's own doc-comment assumed before #335: comparing two live GitLab
 * identities directly — "is the thread's real author the same identity as
 * the one calling right now" — answers the actual question without ever
 * mapping a username to a role name. That keeps this file exactly as
 * portable as the rest of this vendored server (no project fact hardcoded
 * here — `project_patterns.md`'s "Portability is the correctness
 * criterion"). When the two usernames match, `threadAuthorRole` is set to
 * the CALLING role itself (trivially true — this identity created this
 * thread, so it equals `role` in `narrowResolveOwnThreadOnly`'s own
 * comparison by construction); when they differ, it is set to the actual
 * author's GitLab USERNAME rather than a guessed role name — the refusal
 * message ends up naming a real, checkable identity instead of an inferred
 * one, and the inequality check works identically either way since a role
 * name and a GitLab username are never spelled the same.
 *
 * FAILS CLOSED, NEVER OPEN. A syntactically malformed `args` (missing or
 * non-integer `mrIid`, missing or blank `discussionId`) returns `{}`
 * immediately, with no lookup attempted at all — schema validation, which
 * runs immediately after this gate, rejects that shape properly, and `{}`
 * alone already drives `narrowResolveOwnThreadOnly`'s own "requires session
 * context" refusal, an accurate-enough outcome for a malformed call. Any
 * OTHER failure (GitLab unreachable, the discussion genuinely absent, an
 * unexpected response shape) is caught here and ALSO turned into `{}` —
 * "cannot verify this claim" refuses the call exactly like "verified: not
 * yours" would, never silently falls through to "assume it's fine". The
 * actual error is logged to stderr (never stdout — this file's own
 * "stdout carries protocol frames only" invariant) so a human can see WHY a
 * call was refused, rather than the failure being swallowed without a
 * trace.
 */
async function resolveThreadAuthorRoleContext(role, args) {
  const mrIid = args && args.mrIid;
  const discussionId = args && args.discussionId;
  if (!Number.isInteger(mrIid) || mrIid <= 0 || typeof discussionId !== 'string' || discussionId.trim() === '') {
    return {};
  }
  try {
    const { client, projectId } = ctxLib.getClient();
    const [whoami, discussion] = await Promise.all([
      client.rest({ method: 'GET', path: '/user' }),
      client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/merge_requests/${mrIid}/discussions/${discussionId}`),
      }),
    ]);
    const myUsername = whoami.json && whoami.json.username;
    const notes = Array.isArray(discussion.json && discussion.json.notes) ? discussion.json.notes : [];
    const firstNote = notes[0];
    const authorUsername = firstNote && firstNote.author && firstNote.author.username;
    if (typeof myUsername !== 'string' || typeof authorUsername !== 'string') {
      return {};
    }
    return { threadAuthorRole: authorUsername === myUsername ? role : authorUsername };
  } catch (err) {
    logError(`could not resolve mr_thread_resolve thread authorship (refusing closed): ${err.message}`);
    return {};
  }
}

/** Normalizes whatever a tool handler returned into a valid tools/call result. */
function normalizeToolResult(raw) {
  if (raw && typeof raw === 'object' && Array.isArray(raw.content)) {
    return { content: raw.content, isError: raw.isError === true };
  }
  // A handler that returns a bare string is accepted as a convenience —
  // wrapped into the canonical shape rather than rejected as malformed.
  return { content: [{ type: 'text', text: String(raw) }], isError: false };
}

/**
 * Pulls a short, human-readable reason out of a normalized tools/call
 * result's own `content` — used only for the call journal's `reason` field
 * on a "refusal" outcome (#498). Most refusal shapes in this family are a
 * single `{type:'text', text: JSON.stringify({error, ...})}` entry
 * (`permissionRefusedToolResult` above, and most tool handlers' own
 * refusals) — when the text parses as JSON carrying a string `error`, that
 * string alone is the reason; otherwise the raw joined text is used as-is.
 * Never throws: any failure here just means a `null` reason, never a
 * broken journal entry.
 */
function extractReasonText(normalizedResult) {
  try {
    if (!normalizedResult || !Array.isArray(normalizedResult.content)) return null;
    const text = normalizedResult.content
      .map((c) => (c && typeof c.text === 'string' ? c.text : ''))
      .join(' ')
      .trim();
    if (!text) return null;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed.error === 'string') return parsed.error;
    } catch {
      // not JSON — fall through to the raw text below
    }
    return text;
  } catch {
    return null;
  }
}

// The calls now running, for notifications/cancelled and the end of input (MCP-VAL-11).
const runningCalls = new Set();

/** An id that is finished, unknown or of another type matches no running call and is ignored. */
function cancelCalls(params) {
  if (!params || typeof params !== 'object') return;
  for (const entry of runningCalls) {
    if (entry.id === params.requestId) entry.call.abort(typeof params.reason === 'string' ? params.reason : undefined);
  }
}

async function handleToolsCall(registry, id, params) {
  const meta = params && params._meta;
  const token = meta && meta.progressToken;
  const call = createCall({
    progressToken: typeof token === 'string' || typeof token === 'number' ? token : undefined,
    send: writeFrame,
  });
  const entry = { id, call };
  runningCalls.add(entry);
  try {
    await runToolsCall(registry, id, params, call);
  } finally {
    call.finish();
    runningCalls.delete(entry);
  }
}

async function runToolsCall(registry, id, params, call) {
  // A cancelled request gets no response, as MCP says (MCP-VAL-11).
  const respond = (frame) => {
    if (!call.signal.aborted) writeFrame(frame);
  };
  // THE CALL JOURNAL (#498) — one record per "tools/call", written through
  // `call-journal.cjs` at every exit point below, timed from here so the
  // duration covers the permission gate, schema validation and the
  // handler itself. `journalRole` is read directly from the env var rather
  // than the (possibly still-unresolved) `role` local below, so a call
  // that never even gets past role resolution is still journaled with
  // whatever role name was actually configured (or none). Never throws —
  // `call-journal.cjs`'s own `record()` swallows every failure internally
  // (this Task's "a logging failure must never take the server down").
  const journalStartedAt = Date.now();
  const journalRole = typeof process.env.MCP_GITLAB_ROLE === 'string' ? process.env.MCP_GITLAB_ROLE : null;
  function journal(toolName, outcome, reason, ruleLeg) {
    const cancelled = call.signal.aborted;
    if (cancelled) {
      const why = call.cancelReason ? ` (reason: ${call.cancelReason})` : '';
      reason = `cancelled by the client${why}${reason ? `: ${reason}` : ''}`;
    }
    callJournal.record({
      tool: toolName || null,
      role: journalRole,
      outcome,
      reason: reason || null,
      durationMs: Date.now() - journalStartedAt,
    });
    // A refusal the caller ran into is a rule hit. `ruleLeg` names the
    // server-side gate that refused (permission, schema); a handler's own
    // refusal is read back out of its text. Only the rule NAME is journaled.
    // Never throws, never changes the response.
    try {
      if (ruleHitJournal && toolName && !cancelled && (ruleLeg || outcome === 'refusal')) {
        ruleHitJournal.record({
          source: toolName,
          rule: `${toolName}:${ruleLeg || ruleFromReason(reason, toolName)}`,
          kind: 'refusal',
          role: journalRole ? journalRole.toLowerCase() : null,
          sessionId: process.env.CLAUDE_CODE_SESSION_ID,
        });
      }
    } catch {
      // by contract: journaling never affects a verdict
    }
  }

  if (!params || typeof params !== 'object' || typeof params.name !== 'string') {
    journal(null, 'error', 'tools/call requires a string "name" param');
    respond(errorFrame(id, RPC_ERROR.INVALID_PARAMS, 'tools/call requires a string "name" param'));
    return;
  }
  const tool = registry.get(params.name);
  if (!tool) {
    journal(params.name, 'error', `unknown tool "${params.name}"`);
    respond(errorFrame(id, RPC_ERROR.INVALID_PARAMS, `unknown tool "${params.name}"`));
    return;
  }

  // THE PER-ROLE PERMISSION GATE (#334, this file's own header). Resolved
  // and checked BEFORE schema validation, let alone the handler: a role that
  // may not call this tool at all should never learn anything about its
  // argument shape either. A misconfigured/unrecognized MCP_GITLAB_ROLE is a
  // deployment problem this server cannot proceed past — refused the same
  // way any other server-side precondition failure is, as a transport-level
  // error naming exactly what is wrong, never silently treated as an
  // implicit "allow".
  let role;
  try {
    role = resolveCallerRole();
  } catch (err) {
    journal(tool.name, 'error', err.message);
    respond(errorFrame(id, RPC_ERROR.INTERNAL_ERROR, err.message));
    return;
  }

  const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};

  // #335, FINAL STATE (replacing #334 rework r1's "context is always {}"
  // holding position for BOTH context-reading narrowing rules — one of the
  // two turned out to have a real per-call fact behind it after all).
  // `context` is `{}` for every tool except `mr_thread_resolve`, resolved
  // live for that one tool by `resolveThreadAuthorRoleContext` below — see
  // its own header for the full mechanism (two live, read-only GitLab
  // calls: "who does GitLab say authored this thread" vs. "who does GitLab
  // say I am", no project-specific config, no per-dispatch identity channel
  // needed). `handoff_signal`'s own-Task-only rule has no such counterpart —
  // deleted outright, not merely left unwired (see the comment where
  // `narrowHandoffOwnTaskOnly` used to live in policy.cjs) — so `context`
  // stays `{}` for it permanently, by recorded decision, not because this
  // call site could not be bothered to supply more. THIS GATE ENFORCES BOTH
  // the TOOL-LEVEL permission decision ("may this role call this tool at
  // all") AND, for `mr_thread_resolve` specifically, the ARGUMENT-level
  // own-thread narrowing — `handoff_signal` still gets tool-level
  // enforcement only, exactly as before. If a FUTURE narrowing rule is added
  // that genuinely reads `context` for some OTHER tool, it needs its own
  // resolution step here the same way `mr_thread_resolve` now has one; `{}`
  // is not a blanket promise that every other tool's context is safe to
  // omit forever, only that none currently needs anything more.
  const context = tool.name === 'mr_thread_resolve' ? await resolveThreadAuthorRoleContext(role, args) : {};
  const permission = policy.checkToolPermission(role, tool.name, args, context);
  if (!permission.ok) {
    journal(tool.name, 'refusal', permission.reason, 'permission-denied');
    respond(resultFrame(id, permissionRefusedToolResult(permission)));
    return;
  }

  // THE CENTRAL CHECK (#304): validate `args` against this tool's own
  // `inputSchema` BEFORE the handler ever sees them — closing the class of
  // gap where a schema's own "additionalProperties: false" was
  // documentation only, never enforcement. Runs first, always: a caller's
  // malformed request against the tool's own declared contract is refused
  // here exactly like an unknown tool name is refused above (same
  // INVALID_PARAMS bucket, same "never reaches a handler" shape) — never
  // silently forwarded to a handler that would have to re-derive this same
  // shape check on its own. A tool's own domain-level refusal for the SAME
  // fact (e.g. `validateDispatchEntry`'s "unrecognized key" rule) stays in
  // place as a second line reachable only by a caller that invokes that
  // validator directly, bypassing this server entirely — see
  // tools/lib/report-schema.cjs's own header.
  const validation = validateToolArgs(tool, args);
  if (!validation.ok) {
    journal(tool.name, 'error', validation.message, 'schema-invalid');
    respond(errorFrame(id, RPC_ERROR.INVALID_PARAMS, validation.message));
    return;
  }

  let raw;
  try {
    raw = await tool.handler(args, call);
  } catch (err) {
    if (err instanceof CallStoppedError) {
      journal(tool.name, 'refusal', err.message);
      return;
    }
    // An exception escaping a handler is a bug in that handler, not a
    // deliberate refusal — it stays a transport-level JSON-RPC error, never
    // masqueraded as a normal tool result.
    journal(tool.name, 'error', `tool "${params.name}" handler threw: ${err.message}`);
    respond(errorFrame(id, RPC_ERROR.TOOL_HANDLER_ERROR, `tool "${params.name}" handler threw: ${err.message}`));
    return;
  }
  const normalized = normalizeToolResult(raw);
  journal(tool.name, normalized.isError ? 'refusal' : 'ok', normalized.isError ? extractReasonText(normalized) : null);
  respond(resultFrame(id, normalized));
}

function handleInitialize(id) {
  writeFrame(
    resultFrame(id, {
      protocolVersion: PROTOCOL_VERSION,
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      capabilities: { tools: {} },
      instructions: SERVER_INSTRUCTIONS,
    }),
  );
}

function handleMessage(registry, msg) {
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id');
  const { method } = msg;

  if (typeof method !== 'string' || method.length === 0) {
    if (hasId) writeFrame(errorFrame(msg.id, RPC_ERROR.INVALID_REQUEST, 'request is missing a string "method"'));
    return; // a malformed notification is silently dropped, per JSON-RPC 2.0
  }

  switch (method) {
    case 'initialize':
      if (hasId) handleInitialize(msg.id);
      return;
    case 'tools/list':
      if (hasId) {
        // Same fail-stop as the "tools/call" gate: an unset/unrecognized role is a deployment problem, never
        // an implicit "list everything".
        let listRole;
        try {
          listRole = resolveCallerRole();
        } catch (err) {
          writeFrame(errorFrame(msg.id, RPC_ERROR.INTERNAL_ERROR, err.message));
          return;
        }
        writeFrame(resultFrame(msg.id, toolsListResult(registry, listRole)));
      }
      return;
    case 'tools/call':
      if (hasId) {
        // handleToolsCall is async (a handler MAY be async); errors inside
        // it are already turned into frames, never left to reject here.
        handleToolsCall(registry, msg.id, msg.params);
      }
      return;
    case 'notifications/cancelled':
      if (hasId) writeFrame(errorFrame(msg.id, RPC_ERROR.METHOD_NOT_FOUND, `unknown method "${method}"`));
      else cancelCalls(msg.params);
      return;
    default:
      // Any other notification (e.g. "notifications/initialized") is
      // valid protocol and deliberately answered with silence, never an
      // error frame — only a message carrying an "id" gets one.
      if (hasId) writeFrame(errorFrame(msg.id, RPC_ERROR.METHOD_NOT_FOUND, `unknown method "${method}"`));
      return;
  }
}

function handleLine(registry, line) {
  const trimmed = line.trim();
  if (trimmed.length === 0) return; // blank lines are not protocol frames, ignored

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch (err) {
    // No id can be recovered from unparsable text — id: null, per JSON-RPC 2.0.
    writeFrame(errorFrame(null, RPC_ERROR.PARSE_ERROR, `Parse error: ${err.message}`));
    return;
  }

  if (msg === null || typeof msg !== 'object' || Array.isArray(msg)) {
    writeFrame(errorFrame(null, RPC_ERROR.INVALID_REQUEST, 'request must be a JSON object'));
    return;
  }

  handleMessage(registry, msg);
}

function main() {
  const toolsDir = process.env.MCP_GITLAB_TOOLS_DIR
    ? path.resolve(process.env.MCP_GITLAB_TOOLS_DIR)
    : path.join(__dirname, 'tools');

  const registry = loadTools(toolsDir);

  // Task #565, made mandatory by Task #578 — this project's own
  // machine-readable config file (MCP_GITLAB_PROJECT_CONFIG) is loaded and
  // validated exactly ONCE here, before the server ever answers a
  // "tools/call" — never per-call, and never lazily on a tool's own first
  // use. Absent is now FATAL, exactly like present-but-invalid: both are the
  // SAME "missing or invalid configuration" fail-stop `loadTools()` above
  // already applies — one stderr line naming exactly what is wrong, non-zero
  // exit, never a partially-configured server left running. See
  // context.cjs's own file header for the two decisions this call
  // implements.
  try {
    ctxLib.loadAndCacheProjectConfig();
  } catch (err) {
    failStartup(err.message);
  }

  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => handleLine(registry, line));
  // Task #553 — the one client-side teardown event this process can
  // actually observe, on every platform: readline's own 'close' fires the
  // moment stdin's pipe is closed (an orderly client disconnect, or the
  // supervisor closing it on shutdown), never on a hard kill of this
  // process itself (there is no JS left running to fire an event once the
  // process is gone). A journal line here therefore means, unambiguously,
  // "the client hung up" — and its ABSENCE at the moment of an outage means
  // the opposite: this process never got the chance to run any JS at all.
  // Journaled through the SAME per-role call-journal.cjs file/JSON shape
  // every "tools/call" outcome already uses (ts/server/role/tool/outcome/
  // reason/durationMs) — `outcome: 'disconnect'` is a new, distinct,
  // greppable value in that vocabulary (see call-journal.cjs's own header),
  // `tool: null` always, since this is not a tool call. Read the role
  // straight from the env var, the same pattern handleToolsCall's own
  // `journalRole` uses, rather than any per-call state (there is none left
  // by the time stdin closes).
  rl.on('close', () => {
    // The end of input aborts every running call (MCP-VAL-11). The exit below leaves them no journal line.
    for (const entry of runningCalls) entry.call.abort('the client closed its input');
    const role = typeof process.env.MCP_GITLAB_ROLE === 'string' ? process.env.MCP_GITLAB_ROLE : null;
    callJournal.record({
      tool: null,
      role,
      outcome: 'disconnect',
      reason: `stdin closed by client after ${Date.now() - SERVER_STARTED_AT}ms uptime`,
      durationMs: null,
    });
    process.exit(0);
  });
}

main();
