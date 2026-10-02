'use strict';
/*
 * stub-mcp.cjs — a recording-free stub MCP server for behavioural scenarios
 * (decision recorded in docs/behavioural-tests.md: a stub at the MCP layer,
 * not an HTTP fake of GitLab and not a sandbox project).
 *
 * What it is: a stdio JSON-RPC server (newline-delimited frames, the same
 * transport tooling/mcp-gitlab/server.cjs speaks) exposing ONLY the tools a
 * scenario names. Each tool's name, description and inputSchema are read from
 * the REAL module under tooling/mcp-gitlab/tools/, so the surface a role sees
 * cannot drift from the shipped one; the handler is replaced by a canned
 * reply. Nothing reaches any network, nothing is mutated anywhere; the
 * session transcript already records every call the role makes (tool_use
 * blocks), which is what assertions read.
 *
 * It keeps a small in-memory state (stub-state.cjs: labels, item and merge-request
 * state) so a role that re-reads after a mutation sees it; a canned response
 * for a tool always wins over that model.
 *
 * What it deliberately is not: a model of GitLab. A scenario checks the
 * ROLE's decision (which tool, which arguments, in which order); the real
 * server's own behaviour has its own oracles (tests/mcp-gitlab-*.test.sh).
 *
 * Usage: node stub-mcp.cjs --config <file.json>
 *   config: {"toolsDir": "<abs>", "tools": ["handoff_signal"], "responses": {"handoff_signal": {...}}}
 */

const fs = require('fs');
const path = require('path');

const { createState } = require('./stub-state.cjs');

const PROTOCOL_VERSION = '2024-11-05';

/** Indexes real tool modules by their exported `name`. */
function indexToolModules(toolsDir) {
  const index = new Map();
  for (const f of fs.readdirSync(toolsDir).sort()) {
    if (!f.endsWith('.cjs')) continue;
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const mod = require(path.join(toolsDir, f));
    if (mod && typeof mod.name === 'string' && mod.inputSchema) index.set(mod.name, mod);
  }
  return index;
}

/** Builds the tools/list payload for the named tools; throws on an unknown name. */
function buildToolList(toolsDir, names) {
  const index = indexToolModules(toolsDir);
  return names.map((n) => {
    const mod = index.get(n);
    if (!mod) throw new Error(`stub tool ${JSON.stringify(n)} does not exist under ${toolsDir} (known: ${[...index.keys()].sort().join(', ')})`);
    return { name: mod.name, description: mod.description || '', inputSchema: mod.inputSchema };
  });
}

/** Handles one parsed JSON-RPC request; returns the response object, or null for a notification. */
function handleRequest(req, cfg) {
  const id = req.id;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (id === undefined || id === null) return null; // notification: never answered
  switch (req.method) {
    case 'initialize':
      return reply({
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'behavioural-stub', version: '1.0.0' },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: cfg.toolList });
    case 'tools/call': {
      const name = req.params && req.params.name;
      if (!cfg.toolList.some((t) => t.name === name)) return fail(-32602, `unknown tool ${JSON.stringify(name)}`);
      const args = (req.params && req.params.arguments) || {};
      // The state model (stub-state.cjs) answers first so a re-read reflects the role's own call; it declines a tool it does not model.
      let out = cfg.state ? cfg.state.call(name, args) : undefined;
      if (out === undefined) out = Object.prototype.hasOwnProperty.call(cfg.responses, name) ? cfg.responses[name] : { ok: true, stub: true, tool: name };
      return reply({ content: [{ type: 'text', text: JSON.stringify(out) }] });
    }
    default:
      return fail(-32601, `method not found: ${req.method}`);
  }
}

function main() {
  const i = process.argv.indexOf('--config');
  if (i < 0 || !process.argv[i + 1]) {
    process.stderr.write('ERROR: stub-mcp requires --config <file.json>\n');
    process.exit(1);
  }
  const conf = JSON.parse(fs.readFileSync(process.argv[i + 1], 'utf8'));
  const responses = conf.responses || {};
  const cfg = { toolList: buildToolList(conf.toolsDir, conf.tools), responses, state: createState(responses) };
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let nl;
    // eslint-disable-next-line no-cond-assign
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line === '') continue;
      let req;
      try {
        req = JSON.parse(line);
      } catch (_e) {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })}\n`);
        continue;
      }
      const res = handleRequest(req, cfg);
      if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
    }
  });
}

if (require.main === module) main();

module.exports = { indexToolModules, buildToolList, handleRequest };
