#!/usr/bin/env node
// VENDORED from agent-core@v2.36.0 — do not edit here; open a task in agent-core
/*
 * gitlab-host-discovery — the SINGLE definition of "does this project have
 * a determinable GitLab host", extracted out of `gitlab-fence.cjs` in #259
 * rework r3 so it can be the literal, shared answer to that question rather
 * than two independently-maintained checks that merely happened to agree.
 *
 * Two callers, at two different times, both need this exact answer:
 *   - `gitlab-fence.cjs` (runtime, every Bash call in a fenced session) —
 *     its own `discoverGitlabHostResult()` used to live here inline; it now
 *     just calls this module's export of the same name.
 *   - `bootstrap.sh`'s `wire_settings_json()` (vendor time, once per
 *     `bootstrap.sh` run) — its `mcpJsonCommitted()` decides whether to arm
 *     the `gitlab-fence.cjs` PreToolUse entry at all (see that function's
 *     own header comment in `bootstrap.sh`). It `require()`s the copy of
 *     THIS file that Step 2 of that same `bootstrap.sh` run already wrote
 *     to the target's `.claude/tooling/hooks/`, moments earlier in the same
 *     process — not a copy fetched separately, not a re-implementation —
 *     and calls the exported `discoverGitlabHostResult()` with the target
 *     directory. Before #259 rework r3, `bootstrap.sh` instead asked a
 *     WEAKER question of its own ("is `.mcp.json`'s `mcpServers` committed
 *     and non-empty") that could return true while THIS module's own
 *     `discoverGitlabHostResult()` still returned `{known: false}` for the
 *     exact same file (no `MCP_GITLAB_HOST` value anywhere, or more than
 *     one distinct host) — arming the fence over a target the hook itself
 *     would then treat as host-indeterminate, denying every `curl`/`wget`
 *     and every `glab` call with no replacement in reach. Requiring this
 *     one file from both call sites makes that divergence structurally
 *     impossible: there is only one function body to read, in EITHER
 *     caller's disassembly of what "committed" means.
 *
 * Deliberately requires only Node builtins (`fs` is not even used directly
 * here — only `child_process`, via the `git show` call) so it carries no
 * dependency of its own into either caller's require graph.
 */

'use strict';

const childProcess = require('child_process');

// #259 rework r2: `readCommittedMcpJson()`'s `git show` is a local,
// no-network read and normally returns in milliseconds, but it was the one
// `execFileSync()` call in this file with no `timeout` at all — a stuck
// git process (e.g. lock contention) would hang the caller indefinitely.
// Same bound and naming idiom as `version-check.cjs`'s own
// `LS_REMOTE_TIMEOUT_MS`.
const GIT_SHOW_TIMEOUT_MS = 5000;

const LOOPBACK_ALIASES = ['localhost', '127.0.0.1', '::1'];

/** Strips a URL scheme (e.g. `http://`) off a MCP_GITLAB_HOST value, and any trailing slash. */
function bareHost(hostUrl) {
  return hostUrl.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '').replace(/\/+$/, '');
}

/**
 * Reads `.mcp.json` from the given project directory's current branch git
 * HEAD (`git show HEAD:.mcp.json`) — deliberately NOT the working-tree
 * copy. See `gitlab-fence.cjs`'s own header comment's "Host discovery,
 * fail-closed" section for why (the fence-disarm-by-uncommitted-edit
 * concern applies equally to `bootstrap.sh`'s arming decision, which is
 * exactly why that caller reads the SAME committed state rather than the
 * target's own working tree). Returns the parsed object, or `null` on ANY
 * failure (not a git repo, no such path at HEAD, malformed JSON, `git`
 * itself not on `PATH`, or the process exceeding `GIT_SHOW_TIMEOUT_MS`) —
 * every failure shape collapses to the same "could not determine" signal
 * on purpose.
 */
function readCommittedMcpJson(projectDir) {
  try {
    const out = childProcess.execFileSync('git', ['show', 'HEAD:.mcp.json'], {
      cwd: projectDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_SHOW_TIMEOUT_MS,
    });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

/**
 * Given the raw pattern set already collected from `.mcp.json`, adds
 * loopback-alias forms for any pattern whose hostname is `localhost`,
 * `127.0.0.1` or `::1` — see `gitlab-fence.cjs`'s own header comment's
 * "Host-alias coverage" section for the exact contract and its documented
 * limits. Returns a NEW Set of alias patterns to union into the caller's
 * own set (does not mutate `patterns`).
 */
function expandLoopbackAliases(patterns) {
  const extra = new Set();
  for (const p of patterns) {
    let host = p;
    let port = '';
    const bracketed = p.match(/^\[([^\]]+)\](?::(\d+))?$/);
    if (bracketed) {
      host = bracketed[1];
      port = bracketed[2] || '';
    } else {
      const m = p.match(/^([^:/]+):(\d+)$/);
      if (m) { host = m[1]; port = m[2]; }
    }
    const hostLower = host.toLowerCase();
    if (!LOOPBACK_ALIASES.includes(hostLower)) continue;
    for (const alias of LOOPBACK_ALIASES) {
      if (alias === hostLower) continue;
      if (alias === '::1') {
        extra.add(port ? `[::1]:${port}` : '[::1]');
        extra.add(port ? `::1:${port}` : '::1');
      } else {
        extra.add(port ? `${alias}:${port}` : alias);
      }
    }
  }
  return extra;
}

/**
 * Determines the GitLab host a project talks to, from ITS OWN committed
 * `.mcp.json` (git HEAD, never the working tree — see above). Returns
 * `{ known: true, patterns: Set }` when exactly one host is configured
 * (loopback aliases already unioned in), or `{ known: false }` on ANY of:
 * missing/unreadable/unparsable `.mcp.json` at HEAD, no `mcpServers`
 * object, no usable `MCP_GITLAB_HOST` value anywhere, or more than one
 * DISTINCT host declared (ambiguous config) — the fail-closed direction
 * `gitlab-fence.cjs`'s own header documents in full.
 *
 * `projectDir` defaults to `CLAUDE_PROJECT_DIR`/`process.cwd()` — the
 * runtime-hook shape `gitlab-fence.cjs` needs — but accepts an explicit
 * directory too, which is exactly what lets `bootstrap.sh` call this with
 * the TARGET repository's own directory at vendor time, before any
 * `CLAUDE_PROJECT_DIR` for that target even exists.
 */
function discoverGitlabHostResult(projectDir) {
  const dir = projectDir || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const data = readCommittedMcpJson(dir);
  const servers = data && data.mcpServers;
  if (!servers || typeof servers !== 'object') return { known: false };

  const rawHosts = new Set();
  const patterns = new Set();
  for (const name of Object.keys(servers)) {
    const entry = servers[name];
    const host = entry && entry.env && entry.env.MCP_GITLAB_HOST;
    if (typeof host !== 'string' || host.trim() === '') continue;
    const trimmed = host.trim().replace(/\/+$/, '');
    const bare = bareHost(trimmed);
    if (bare === '') continue;
    rawHosts.add(bare.toLowerCase());
    patterns.add(trimmed);
    patterns.add(bare);
  }

  if (rawHosts.size !== 1) return { known: false };

  for (const alias of expandLoopbackAliases(patterns)) patterns.add(alias);

  return { known: true, patterns };
}

module.exports = {
  GIT_SHOW_TIMEOUT_MS,
  LOOPBACK_ALIASES,
  bareHost,
  readCommittedMcpJson,
  expandLoopbackAliases,
  discoverGitlabHostResult,
};
