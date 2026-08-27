#!/usr/bin/env node
// VENDORED from agent-core@v2.0.1 — do not edit here; open a task in agent-core
/*
 * mcp-gitlab/server.cjs — the stdio JSON-RPC skeleton for this repository's
 * own GitLab MCP server (#248, this Task: #250). Node, `.cjs`, standard
 * library only — no SDK, no `package.json`, following the precedent of the
 * other four dependency-free scripts already in `tooling/`
 * (`mine-severity.cjs`, `mine-dispatch-tokens.cjs`,
 * `backfill-dispatch-tokens.cjs`, `check-status-transitions.cjs`). No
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
 *   - "initialize": returns this server's protocol/version/capabilities.
 *   - "tools/list": returns every tool currently registered.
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
 * unexpected exception (a bug, not a deliberate refusal).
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
 *     handler(args) { ... }                 // sync or async function
 *   }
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
 * assertion is a safety net, not the primary signal: a tool a Task adds and
 * never routes anywhere is refused by every role at call time regardless
 * (default-deny), which is a correctness bug this comment exists to head
 * off before the pipeline has to say so. Route the new tool name in the
 * SAME commit that adds its module.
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
 * deliberately the ONLY configuration this skeleton itself understands;
 * a GitLab-specific settings file (credentials, project id, label
 * vocabulary) is out of this Task's scope by its own "Out of scope"
 * section and belongs to the tool modules that will need it, not to the
 * transport skeleton.
 *
 * STATELESS BY DESIGN. Nothing is cached between calls in this file —
 * every "tools/call" is handled independently, with no session state
 * carried over from the previous one. Restarting this process is always a
 * valid recovery from any wedged state; a future GitLab-specific tool
 * module MAY cache something scoped to its own process lifetime (e.g. a
 * work-item type id looked up once per run), but that is that module's own
 * decision, never this file's.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { assertSchemaSupported, validateToolArgs } = require('./schema-validate.cjs');

const SERVER_NAME = 'mcp-gitlab';
const SERVER_VERSION = '0.1.0';
// The wire-protocol version this hand-rolled implementation speaks — an
// implementation detail of this server, not a claim of conformance to any
// particular external SDK release.
const PROTOCOL_VERSION = '2024-11-05';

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

/** Builds the "tools/list" result, sorted by name for determinism. */
function toolsListResult(registry) {
  const tools = [...registry.values()]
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

/** Normalizes whatever a tool handler returned into a valid tools/call result. */
function normalizeToolResult(raw) {
  if (raw && typeof raw === 'object' && Array.isArray(raw.content)) {
    return { content: raw.content, isError: raw.isError === true };
  }
  // A handler that returns a bare string is accepted as a convenience —
  // wrapped into the canonical shape rather than rejected as malformed.
  return { content: [{ type: 'text', text: String(raw) }], isError: false };
}

async function handleToolsCall(registry, id, params) {
  if (!params || typeof params !== 'object' || typeof params.name !== 'string') {
    writeFrame(errorFrame(id, RPC_ERROR.INVALID_PARAMS, 'tools/call requires a string "name" param'));
    return;
  }
  const tool = registry.get(params.name);
  if (!tool) {
    writeFrame(errorFrame(id, RPC_ERROR.INVALID_PARAMS, `unknown tool "${params.name}"`));
    return;
  }
  const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};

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
    writeFrame(errorFrame(id, RPC_ERROR.INVALID_PARAMS, validation.message));
    return;
  }

  let raw;
  try {
    raw = await tool.handler(args);
  } catch (err) {
    // An exception escaping a handler is a bug in that handler, not a
    // deliberate refusal — it stays a transport-level JSON-RPC error, never
    // masqueraded as a normal tool result.
    writeFrame(errorFrame(id, RPC_ERROR.TOOL_HANDLER_ERROR, `tool "${params.name}" handler threw: ${err.message}`));
    return;
  }
  writeFrame(resultFrame(id, normalizeToolResult(raw)));
}

function handleInitialize(id) {
  writeFrame(
    resultFrame(id, {
      protocolVersion: PROTOCOL_VERSION,
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      capabilities: { tools: {} },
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
      if (hasId) writeFrame(resultFrame(msg.id, toolsListResult(registry)));
      return;
    case 'tools/call':
      if (hasId) {
        // handleToolsCall is async (a handler MAY be async); errors inside
        // it are already turned into frames, never left to reject here.
        handleToolsCall(registry, msg.id, msg.params);
      }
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

  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => handleLine(registry, line));
  rl.on('close', () => process.exit(0));
}

main();
