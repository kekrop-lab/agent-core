'use strict';
/*
 * session.cjs — starts ONE headless `claude -p` session for a scenario and
 * returns its raw stream-json stdout. This is the only place that spends
 * money, so it is kept small and its argument list is built by a pure,
 * separately tested function (buildClaudeArgs).
 *
 * Every session is run with --strict-mcp-config (only the scenario's own
 * stub server is reachable, never the machine's real tracker MCP servers),
 * --no-session-persistence (no transcript litter under ~/.claude) and
 * --max-budget-usd (the scenario's own hard cap). The prompt goes in on
 * stdin, never on the command line, so no quoting layer touches it.
 *
 * Permission mode: the session runs with bypassPermissions because a role's
 * Bash tool must work unprompted in a headless run. The blast radius is the
 * scratch repository the runner created outside this checkout; scenarios are
 * authored, reviewed text, not user input.
 */

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

function resolveClaudeBin() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  for (const d of dirs) {
    const direct = path.join(d, exe);
    if (fs.existsSync(direct)) return direct;
    // npm global layout on Windows: <npm>/claude.cmd next to the packaged native binary.
    const npmNative = path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (process.platform === 'win32' && fs.existsSync(path.join(d, 'claude.cmd')) && fs.existsSync(npmNative)) return npmNative;
  }
  return 'claude';
}

function claudeVersion(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Pure: the argv for one scenario (the prompt is NOT in it — it goes on stdin). */
function buildClaudeArgs(scenario, opts) {
  const inv = scenario.invoke || {};
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', opts.model || scenario.model,
    '--max-budget-usd', String(scenario.maxBudgetUsd),
    '--no-session-persistence',
    '--disable-slash-commands',
    '--permission-mode', 'bypassPermissions',
  ];
  if (inv.agent) args.push('--agent', inv.agent);
  if (inv.tools !== undefined) args.push('--tools', inv.tools);
  args.push('--strict-mcp-config');
  if (opts.mcpConfigPath) args.push('--mcp-config', opts.mcpConfigPath);
  return args;
}

function runSession(bin, args, cwd, prompt, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd, env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: `${stderr}${e.message}`, code: null, timedOut, spawnError: e.message });
    });
    // A claude that exits before reading its prompt (crash, bad flag, vanished binary) closes the pipe under the
    // write: without this handler the EPIPE is an unhandled stream error that kills the whole runner. Recorded
    // here, reported by the caller as that session's ERROR; 'close' still resolves with the real exit code.
    let stdinError = null;
    child.stdin.on('error', (e) => { stdinError = `could not write the prompt to stdin: ${e.message}`; });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(stdinError ? { stdout, stderr, code, timedOut, stdinError } : { stdout, stderr, code, timedOut });
    });
    child.stdin.end(prompt);
  });
}

module.exports = { resolveClaudeBin, claudeVersion, buildClaudeArgs, runSession };
