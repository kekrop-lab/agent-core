#!/usr/bin/env node
// VENDORED from agent-core@v2.19.1 — do not edit here; open a task in agent-core
/*
 * parked-tasks — a SessionStart hook (Task #694). At the start of an
 * interactive (top-level) session it lists every open Task parked at
 * `status::awaiting-answer`, split into what the Architect must act on first
 * and what is still waiting on the user, so no session has to rediscover
 * that by hand. SessionStart fires only in a top-level session, never in a
 * dispatched sub-session, so the cost lands on the
 * interactive session alone.
 *
 * Output: one JSON object on stdout carrying both delivery channels of a
 * SessionStart hook (the same shape version-check.cjs uses): `systemMessage`
 * (shown to the human) and `hookSpecificOutput.additionalContext` (the
 * agent's own context). NOTHING is printed when no Task is parked.
 *
 * Three buckets, in this order of urgency:
 *   1. answered              — carries `handoff::answered`.
 *   2. answered, LABEL MISSING — no `handoff::answered`, and either
 *        (a) the newest non-system comment is from a non-agent author (the
 *            user answering in the web UI without the quick action), or
 *        (b) the newest non-system comment parses as a `kekrop-task-park/1`
 *            ANSWER (park_answer posted the note but its label call failed,
 *            or the Architect transcribed a chat answer). Recovery is the
 *            tracker's web UI — never a park_answer retry (it would post a
 *            duplicate note).
 *   3. waiting on the user   — everything else.
 * "Agent author" = a username listed under `roles` in the project's own
 * MCP config (`MCP_GITLAB_PROJECT_CONFIG`); the user is the only other
 * identity this tracker sees.
 *
 * CREDENTIAL / CHANNEL DECISION (the reason this file may reach GitLab at
 * all). The hook never reads a PAT and never builds an HTTP request itself:
 * it goes through `tooling/mcp-gitlab/gitlab.cjs`'s `createClient()` with
 * role `architect` — the very client, PAT-custody rules (token only in a
 * closure, scrubbed from every error) and PAT resolution (the Architect's
 * own `architect.pat`, main-worktree fallback) the Architect's MCP server
 * uses, and the interactive session this hook runs in IS the Architect's by
 * default. Host and project id come from the committed `.mcp.json`
 * (`mcp-gitlab-architect` server env), the same declaration that pins the
 * MCP server, read from git HEAD like gitlab-host-discovery.cjs does — so
 * the PAT is only ever sent to the host the project itself declares. Only
 * GET requests. No new credential, no wider scope, no PAT path referenced
 * from a command line, so the gitlab-fence (a PreToolUse guard on the agent's
 * own tool calls) is not involved. This file lives under tooling/hooks/,
 * which this repository's API-reach drift check excludes by construction
 * (it sweeps root-level files only) — hence no row in any script->API
 * declaration; this header is the declaration.
 *
 * FAIL OPEN AND FAST. Any failure — no PAT, unreachable host, auth error, a
 * malformed answer — prints ONE line saying the check did not run and exits
 * 0; the session is never blocked. A hard overall deadline (TOTAL_DEADLINE_MS)
 * bounds the whole run regardless of how many retries the client does
 * internally. A project that does not declare an `mcp-gitlab-architect`
 * server has no tracker channel to ask: that is silence, not a failure.
 *
 * Test-only escape hatch: PARKED_TASKS_TEST_DEADLINE_MS overrides the
 * overall deadline so tests/parked-tasks.test.sh can exercise the timeout
 * path without waiting out the real budget.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const PARKED_LABEL = 'status::awaiting-answer';
const ANSWERED_LABEL = 'handoff::answered';
const PARK_SCHEMA = 'kekrop-task-park/1';
const ARCHITECT_SERVER = 'mcp-gitlab-architect';

// One request's own budget; the client retries a GET up to 3 times, so the
// overall deadline below is what actually bounds the hook.
const REQUEST_TIMEOUT_MS = 2000;
const TOTAL_DEADLINE_MS = Number(process.env.PARKED_TASKS_TEST_DEADLINE_MS) || 8000;
// A parked Task is a handful at most; a bound keeps a pathological tracker
// from turning session start into a long walk.
const MAX_PARKED = 50;
const NOTES_PER_TASK = 20;

// Same single-line, line-anchored shape as park-schema.cjs; the LAST tagged
// fence wins because the user's prose precedes the real block.
// CRLF is accepted (a note edited in the GitLab UI on Windows): `$` under /m
// stops only before "\n", so the closing fence is checked by lookahead.
const JSON_FENCE_RE = /^```json\r?\n([^\r\n]*)\r?\n```(?=\r?$)/gm;

/** Emits the hook's JSON (or nothing) and lets the process end. */
function emit(text, cb) {
  if (!text) {
    if (cb) cb();
    return;
  }
  const out = JSON.stringify({
    systemMessage: text,
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text },
  });
  process.stdout.write(out + '\n', cb);
}

function failureLine(reason) {
  const clean = String(reason).replace(/\s+/g, ' ').slice(0, 200);
  return `Parked-Tasks check did not run: ${clean}`;
}

/** Parses the LAST fenced json block carrying the park schema, or null. */
function extractPark(text) {
  if (typeof text !== 'string') return null;
  JSON_FENCE_RE.lastIndex = 0;
  let m;
  let found = null;
  while ((m = JSON_FENCE_RE.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed && parsed.schema === PARK_SCHEMA) found = parsed;
    } catch (_ignored) {
      // not this fence
    }
  }
  return found;
}

/**
 * Pure classification of one parked Task. `labels` are label names, `notes`
 * the Task's notes newest first, `agents` a Set of agent usernames.
 * Returns {bucket: 'answered'|'label-missing'|'waiting', detail?}.
 */
function classify(labels, notes, agents) {
  if (labels.includes(ANSWERED_LABEL)) return { bucket: 'answered' };
  const newest = (notes || []).find((n) => n && !n.system);
  if (!newest) return { bucket: 'waiting' };
  const author = newest.author && newest.author.username;
  if (author && !agents.has(author)) {
    return { bucket: 'label-missing', detail: `newest comment is from ${author}, not an agent` };
  }
  const park = extractPark(newest.body);
  if (park && park.kind === 'answer') {
    return { bucket: 'label-missing', detail: 'newest comment is a kekrop-task-park/1 answer (park_answer label step failed?)' };
  }
  return { bucket: 'waiting' };
}

function render(rows) {
  const by = { answered: [], 'label-missing': [], waiting: [] };
  for (const r of rows) by[r.bucket].push(r);
  const line = (r) => `  #${r.iid} ${r.title}${r.detail ? ' — ' + r.detail : ''}`;
  const out = ['Parked Tasks (status::awaiting-answer):'];
  if (by.answered.length) {
    out.push('ANSWERED (handoff::answered) — act on these first:');
    by.answered.forEach((r) => out.push(line(r)));
  }
  if (by['label-missing'].length) {
    out.push('ANSWERED, handoff::answered MISSING — treat as answered; set the label in the tracker web UI, never repeat park_answer:');
    by['label-missing'].forEach((r) => out.push(line(r)));
  }
  if (by.waiting.length) {
    out.push('WAITING on the user:');
    by.waiting.forEach((r) => out.push(line(r)));
  }
  return out.join('\n');
}

/** Reads host, project id and the agent username set; throws on a bad setup. */
function readSetup(projectDir) {
  const { readCommittedMcpJson } = require('./gitlab-host-discovery.cjs');
  const mcp = readCommittedMcpJson(projectDir);
  const server = mcp && mcp.mcpServers && mcp.mcpServers[ARCHITECT_SERVER];
  if (!server) return null; // no tracker channel declared: silence
  const env = server.env || {};
  const host = env.MCP_GITLAB_HOST;
  const projectId = env.MCP_GITLAB_PROJECT_ID;
  if (!host || !projectId) throw new Error(`.mcp.json ${ARCHITECT_SERVER} names no MCP_GITLAB_HOST/MCP_GITLAB_PROJECT_ID`);
  const cfgRel = env.MCP_GITLAB_PROJECT_CONFIG;
  if (!cfgRel) throw new Error(`.mcp.json ${ARCHITECT_SERVER} names no MCP_GITLAB_PROJECT_CONFIG (agent identities unknown)`);
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(path.join(projectDir, cfgRel), 'utf8'));
  } catch (e) {
    throw new Error(`cannot read agent identities from ${cfgRel}`);
  }
  const agents = new Set();
  for (const role of Object.keys((cfg && cfg.roles) || {})) {
    const u = cfg.roles[role] && cfg.roles[role].username;
    if (typeof u === 'string' && u) agents.add(u);
  }
  if (agents.size === 0) throw new Error(`${cfgRel} lists no agent usernames`);
  return { host, projectId, agents };
}

async function run(projectDir) {
  const setup = readSetup(projectDir);
  if (!setup) return '';
  const { createClient } = require('../mcp-gitlab/gitlab.cjs');
  // The client resolves the PAT relative to cwd, with a main-worktree fallback.
  try {
    process.chdir(projectDir);
  } catch (_ignored) {
    // keep the current cwd; the fallback still finds the main checkout
  }
  const client = createClient({ host: setup.host, role: 'architect', timeoutMs: REQUEST_TIMEOUT_MS });
  const base = `/projects/${encodeURIComponent(setup.projectId)}`;
  const list = await client.rest({
    method: 'GET',
    path: `${base}/issues`,
    query: { labels: PARKED_LABEL, state: 'opened', per_page: MAX_PARKED },
  });
  const issues = Array.isArray(list.json) ? list.json : [];
  if (issues.length === 0) return '';
  const rows = await Promise.all(
    issues.map(async (issue) => {
      const labels = Array.isArray(issue.labels) ? issue.labels : [];
      let notes = [];
      if (!labels.includes(ANSWERED_LABEL)) {
        const res = await client.rest({
          method: 'GET',
          path: `${base}/issues/${issue.iid}/notes`,
          query: { sort: 'desc', order_by: 'created_at', per_page: NOTES_PER_TASK },
        });
        notes = Array.isArray(res.json) ? res.json : [];
      }
      return Object.assign({ iid: issue.iid, title: issue.title }, classify(labels, notes, setup.agents));
    }),
  );
  rows.sort((a, b) => a.iid - b.iid);
  const text = render(rows);
  return issues.length >= MAX_PARKED ? `${text}\n(only the first ${MAX_PARKED} parked Tasks are listed)` : text;
}

function main() {
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const deadline = setTimeout(() => {
    emit(failureLine(`no answer within ${TOTAL_DEADLINE_MS} ms`), () => process.exit(0));
  }, TOTAL_DEADLINE_MS);
  run(projectDir).then(
    (text) => {
      clearTimeout(deadline);
      emit(text, () => process.exit(0));
    },
    (err) => {
      clearTimeout(deadline);
      emit(failureLine((err && err.message) || err), () => process.exit(0));
    },
  );
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    // Fail open: a synchronous throw must still never block the session.
    emit(failureLine((e && e.message) || e), () => process.exit(0));
  }
}

module.exports = { classify, render, extractPark };
