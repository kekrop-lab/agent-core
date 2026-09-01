#!/usr/bin/env node
// VENDORED from agent-core@v2.0.10 — do not edit here; open a task in agent-core
/*
 * backfill-dispatch-tokens — the batch counterpart of mine-dispatch-tokens.cjs
 * (#246): walks EVERY session transcript in a Claude Code project transcript
 * directory (~100 sessions on this repository's own machine at the time of
 * writing, #247), builds the agentId -> (role, task, kind) attribution map
 * across ALL of them, and for every Task carrying a FINALIZED
 * `kekrop-task-report/1` comment (schema present, `"draft": false`) maps the
 * mined dispatches onto that report's own existing `dispatches[]` entries by
 * the **(role, kind, order)** rule `core/task-close.md`'s "Ordering onto an
 * existing report's dispatches[]" bullet states — the SAME rule
 * mine-dispatch-tokens.cjs's own `--task/--seq` mode already implements for
 * ONE session; this tool applies it across the WHOLE transcript set at once,
 * since a Task's dispatches can legitimately span more than one orchestrating
 * session (e.g. a run resumed after compaction).
 *
 * Reuse, not reimplementation. Mining a single session's transcripts is NOT
 * re-implemented here: this tool shells out to mine-dispatch-tokens.cjs
 * itself (`node <sibling path> --session <path> --all`, no shell involved —
 * spawnSync with an argv array) and consumes its JSON stdout. This also
 * means the two tools share bug-for-bug mining behaviour (dedup by
 * message.id, skip-never-spread on an unattributable agent) by construction
 * rather than by two copies staying in sync by hand.
 *
 * (role, kind, order) mapping rule. For a given Task, its report's own
 * `dispatches[]` array is grouped by the pair (role, kind); each entry's
 * position WITHIN that group (1st, 2nd, ...) is its "order" — the same
 * disambiguator core/task-close.md names for the case where the same
 * role+kind pair legitimately repeats (e.g. two rework rounds by the same
 * role). The mined dispatches attributed to that Task are grouped the same
 * way and sorted by each dispatch's own `started` timestamp — GLOBALLY
 * across every session scanned, never per-session — so the Nth report entry
 * of a (role, kind) pair is paired with the Nth mined dispatch of that same
 * pair in true chronological order, however many sessions it took to
 * produce them. A report position with no corresponding mined dispatch (the
 * group ran out, or nothing was ever attributed) is left NULL — never
 * guessed, never filled from a neighbouring position.
 *
 * Null-on-unattributed, always — never the old `tokens` value carried
 * forward. Where a report position has no mined match, ALL SIX fields
 * (`input`, `output`, `cache_read`, `cache_write`, `cache_write_1h`,
 * `tokens`) are set to `null` on that entry, REGARDLESS of what was there
 * before — including a legacy blended `tokens` estimate that predates
 * core/task-close.md's redefinition (#245): a field that silently carries
 * two incommensurable meanings across entries is worse than an honest gap
 * (AGENTS.md Part 1 §3, zero hallucination; see core/task-close.md's own
 * "dispatches[] token fields" section for the 23x/42x gap that redefinition
 * measured).
 *
 * Byte-for-byte preservation. A Task's report note body is never rebuilt
 * from scratch: the fenced ```json block is located by regex, its content
 * is JSON.parse()'d, ONLY the six token fields of each `dispatches[]` entry
 * are ever assigned, and the mutated object is re-serialized with
 * JSON.stringify() using the SAME indent width the original fence already
 * used (auto-detected from its own first indented line — this project's
 * real reports use a single-space indent, not the two-space default). Every
 * byte of the note OUTSIDE the fence (the prose above it, and anything
 * after the closing fence) is never touched: the new body is built by
 * slicing the original body around the fence boundaries and splicing in
 * only the new JSON text, never by re-emitting the prose through any
 * transform.
 *
 * Two source/sink modes, chosen by which flags are given — never both:
 *
 *   LIVE mode (--host + --project): reads Task-type work items and their
 *   notes straight from a real GitLab project over the REST API
 *   (GITLAB_TOKEN required, read from the environment only — never a CLI
 *   argument), finds each Task's finalized kekrop-task-report/1 note, and
 *   (with --write) PUTs the recomputed body back to that SAME note via
 *   `PUT .../issues/:issue_iid/notes/:note_id`, then immediately re-fetches
 *   it and asserts the round-trip byte-for-byte (LF-normalized, trailing
 *   newlines stripped per GitLab's own storage behaviour —
 *   docs/gitlab-field-lessons.md's byte-safe-write invariants 2 and 4) before moving to the
 *   next Task. A mismatch is reported and makes the whole run exit non-zero
 *   — it is never treated as a soft warning.
 *
 *   OFFLINE mode (--reports-file <path>): reads a local, self-contained
 *   JSON file — an array of `{"task": <iid>, "noteId": <any>, "body":
 *   "<raw note body text>"}` objects — instead of any network call. This is
 *   the mode the table-driven oracle (tests/backfill-dispatch-tokens.test.sh)
 *   uses: no token, no network, no GitLab API call, ever. With --write, the
 *   recomputed body for each CHANGED Task is written to
 *   `--write-out <dir>/task-<iid>.md` (UTF-8, explicit encode) instead of
 *   PUT — the exact same compute path as LIVE mode, only the sink differs —
 *   and immediately read back and compared byte-for-byte as the same
 *   discipline the live PUT verify applies.
 *
 * Either mode: a Task whose recomputed body is IDENTICAL to what was
 * already stored (every mined value already matches, or the report carries
 * no dispatches at all) is left un-written even when --write is given — no
 * needless note-edit-history churn for a Task that needed no backfill.
 *
 * DRY-RUN IS THE DEFAULT. Neither mode ever writes anything — to GitLab or
 * to disk — unless --write is given explicitly. Every run, dry or not,
 * prints one `TASK <iid>: <json>` line per Task processed (its per-entry
 * seq/role/kind/matched/tokens) and a final `SUMMARY: ...` line carrying the
 * three headline counts this tool exists to report: Tasks covered, dispatch
 * entries measured, and entries left null.
 *
 * Usage:
 *   node tooling/backfill-dispatch-tokens.cjs --transcripts-dir <dir> \
 *     (--host <base-url> --project <full-path-or-id> | --reports-file <path>) \
 *     [--task <iid> ...] [--write] [--write-out <dir>]
 *
 *   --transcripts-dir <dir>   REQUIRED. The Claude Code project transcript
 *                             directory to walk — every top-level
 *                             `<session-id>.jsonl` file in it is mined via
 *                             `mine-dispatch-tokens.cjs --session ... --all`
 *                             (a session with no sibling `<session-id>/
 *                             subagents/` directory at all contributes zero
 *                             dispatches and is not an error — it dispatched
 *                             no sub-agent).
 *   --host <base-url>        LIVE mode: GitLab base URL, e.g.
 *                             http://localhost:8929 (no trailing /api).
 *   --project <path-or-id>   LIVE mode: the project's full path (e.g.
 *                             kekrop-lab/agent-core/instructions) or its
 *                             numeric id.
 *   --reports-file <path>    OFFLINE mode: a local JSON file, see above.
 *   --task <iid>              Repeatable. Scope the run to these Task iids
 *                             only (LIVE mode: skips the notes fetch for
 *                             every other Task; OFFLINE mode: filters the
 *                             --reports-file array). Default: every eligible
 *                             Task found.
 *   --write                   Explicit write-pass flag. Absent: dry-run,
 *                             nothing is ever written, in either mode.
 *   --write-out <dir>         OFFLINE mode only, required together with
 *                             --write in that mode: the directory recomputed
 *                             bodies are written into.
 *
 * GITLAB_TOKEN — required in LIVE mode, read from the environment only (the
 * same inline-per-invocation discipline as every other tool in this
 * repository).
 *
 * Classified human-only, Task #318 — no self-resolving PAT-file fallback
 * here on purpose. Unlike tooling/mine-dispatch-tokens.cjs (the per-Task,
 * per-session measuring procedure core/task-close.md names as the routine
 * step an Architect runs at every close, entirely local, no GitLab call and
 * no token at all), this is the BATCH counterpart: it walks the ENTIRE
 * local Claude Code project transcript directory (every session, not just
 * the current one) and, in LIVE mode, writes PUTs straight to GitLab note
 * bodies over REST, bypassing the report_patch_dispatch/report_finalize MCP
 * tools that mediate every other report mutation. No role's SKILL.md or
 * agent-def, no slash command, and no routine workflow/release checklist
 * step names this script — it surfaces only in adoption/v2.0.0.md as an
 * optional, decision-gated backfill pass ("What to decide... ready to run")
 * a project's maintainer performs by hand, occasionally, the same
 * occasional/one-shot character as tooling/provision-tracker.sh. If a
 * future change wires this into a role's routine duties, give it the same
 * PAT-file fallback then — not preemptively, on a script no agent runs
 * today.
 *
 * Exit codes: 0 clean; 1 a per-Task processing error occurred (bad fence,
 * wrong/missing schema, an un-verified write) — the run still processes
 * every OTHER Task and reports them, this is not a fail-fast abort; 2 usage
 * error (bad/missing flags, --help).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const http = require('http');
const https = require('https');

const MINE_SCRIPT = path.join(__dirname, 'mine-dispatch-tokens.cjs');
const REPORT_SCHEMA = 'kekrop-task-report/1';
const FENCE_RE = /```json\r?\n([\s\S]*?)\r?\n```/;
const SCHEMA_RE = /"schema"\s*:\s*"kekrop-task-report\/1"/;
const DRAFT_FALSE_RE = /"draft"\s*:\s*false/;
const TOKEN_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'];

/**
 * Prints this file's own header "Usage:"..."Exit codes" block to stderr,
 * stripping the leading " * " comment prefix off each line — same
 * extraction idiom as tooling/mine-dispatch-tokens.cjs's own usage().
 */
function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf('\n */', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function normalizeLF(s) {
  return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function stripTrailingNewlines(s) {
  return s.replace(/\n+$/, '');
}

// ---------------------------------------------------------------------
// Mining phase — reuses mine-dispatch-tokens.cjs, never re-implements it.
// ---------------------------------------------------------------------

/**
 * Runs `node mine-dispatch-tokens.cjs --session <sessionPath> --all` via
 * spawnSync (argv array, no shell — immune to the quoting traps
 * field-notes.md §3 documents for a shell-mediated invocation) and returns
 * its parsed `{dispatches, unattributed, unattributed_agent_ids}`. A
 * session with no sibling subagents/ directory never even shells out — it
 * dispatched no sub-agent, which is a normal, silent zero, not an error.
 */
function mineSession(sessionPath) {
  const sessionId = path.basename(sessionPath, '.jsonl');
  const subagentsDir = path.join(path.dirname(sessionPath), sessionId, 'subagents');
  if (!fs.existsSync(subagentsDir)) {
    return { dispatches: [], unattributed: 0, unattributed_agent_ids: [] };
  }
  const result = spawnSync(process.execPath, [MINE_SCRIPT, '--session', sessionPath, '--all'], {
    encoding: 'utf8',
  });
  if (result.error) {
    process.stderr.write(`ERROR: failed to run mine-dispatch-tokens.cjs on ${sessionPath}: ${result.error.message}\n`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.stderr.write(`ERROR: mine-dispatch-tokens.cjs exited ${result.status} on ${sessionPath}:\n${result.stderr}\n`);
    process.exit(1);
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (e) {
    process.stderr.write(`ERROR: mine-dispatch-tokens.cjs printed non-JSON stdout for ${sessionPath}: ${e.message}\n`);
    process.exit(1);
  }
  return parsed;
}

/**
 * Walks every top-level `*.jsonl` file directly under transcriptsDir (never
 * descending into a session's own subagents/ directory — that is
 * mineSession's job per session) and returns the concatenated list of
 * ATTRIBUTED dispatches across all of them, each tagged with its own
 * session id for diagnostics, plus the total unattributed-agent count.
 */
function mineAllSessions(transcriptsDir) {
  const files = fs
    .readdirSync(transcriptsDir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => path.join(transcriptsDir, f));

  const allDispatches = [];
  let unattributedTotal = 0;

  for (const sessionPath of files) {
    const sessionId = path.basename(sessionPath, '.jsonl');
    const mined = mineSession(sessionPath);
    for (const d of mined.dispatches) {
      allDispatches.push({ ...d, _session: sessionId });
    }
    unattributedTotal += mined.unattributed || 0;
  }

  return { allDispatches, unattributedTotal, sessionCount: files.length };
}

/**
 * Groups every attributed dispatch by Task iid, then within each Task by
 * the (role, kind) pair, sorted by each dispatch's own `started` timestamp
 * — GLOBALLY across every session, never restarted per session. This is
 * the "order" half of the (role, kind, order) mapping rule.
 */
function buildTaskGroups(allDispatches) {
  const byTask = new Map();
  for (const d of allDispatches) {
    if (d.task == null || d.role == null || d.kind == null) continue; // unattributed, not this map's concern
    if (!byTask.has(d.task)) byTask.set(d.task, new Map());
    const groups = byTask.get(d.task);
    const key = `${d.role}|${d.kind}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  for (const groups of byTask.values()) {
    for (const arr of groups.values()) {
      arr.sort((a, b) => (a.started < b.started ? -1 : a.started > b.started ? 1 : 0));
    }
  }
  return byTask;
}

// ---------------------------------------------------------------------
// Report body handling — fence extraction, mutation, re-splice.
// ---------------------------------------------------------------------

/**
 * Locates the ```json fence in a (already LF-normalized) note body.
 * Returns {jsonText, jsonStart, jsonEnd, indent} or null if no fence is
 * present at all.
 */
function extractJsonFence(body) {
  const m = FENCE_RE.exec(body);
  if (!m) return null;
  const jsonText = m[1];
  const jsonStart = m.index + m[0].indexOf(jsonText);
  const jsonEnd = jsonStart + jsonText.length;
  return { jsonText, jsonStart, jsonEnd, indent: detectIndent(jsonText) };
}

/**
 * Detects the indent width a fenced JSON block already uses, from its own
 * first indented line — this project's real reports use a single-space
 * indent (JSON.stringify(obj, null, 1)), not the common two-space default.
 * Falls back to 2 when no indented line is found at all (e.g. `{}`).
 */
function detectIndent(jsonText) {
  for (const line of jsonText.split('\n').slice(1)) {
    const m = /^( +)\S/.exec(line);
    if (m) return m[1].length;
  }
  return 2;
}

/**
 * Computes one Task's backfill result against its (already-built)
 * per-(role,kind) mined groups. Mutates a PARSED COPY of the report's own
 * JSON — every field the report already carried, other than the six token
 * fields on each dispatches[] entry, is left byte-identical by construction
 * (JSON.parse + selective assignment + JSON.stringify, never a rebuild).
 * Returns null (and appends to `errors`) when the body carries no fence, an
 * unparseable fence, or the fence's own schema/draft do not match what a
 * "finalized kekrop-task-report/1 comment" requires — the caller's own
 * eligibility filter should already have excluded a draft note, but this
 * is re-checked here too, defensively, for OFFLINE mode's own fixtures.
 */
function computeForReport(report, taskGroups, errors) {
  const body = normalizeLF(report.body);
  if (body.includes('\u0000')) {
    errors.push(`task #${report.task}: note body contains a NUL byte, refusing to process`);
    return null;
  }
  const fence = extractJsonFence(body);
  if (!fence) {
    errors.push(`task #${report.task}: no \`\`\`json fence found in note body`);
    return null;
  }
  let obj;
  try {
    obj = JSON.parse(fence.jsonText);
  } catch (e) {
    errors.push(`task #${report.task}: fenced JSON does not parse: ${e.message}`);
    return null;
  }
  if (obj.schema !== REPORT_SCHEMA) {
    errors.push(`task #${report.task}: fenced JSON schema is "${obj.schema}", expected "${REPORT_SCHEMA}"`);
    return null;
  }
  if (obj.draft !== false) {
    errors.push(`task #${report.task}: report is not finalized ("draft" is not false) — not eligible for backfill`);
    return null;
  }

  const dispatches = Array.isArray(obj.dispatches) ? obj.dispatches : [];
  const groupsForTask = taskGroups.get(report.task) || new Map();
  const groupCursor = new Map(); // "role|kind" -> next index to consume
  const entries = [];
  let leftoverGroups = null;

  for (const d of dispatches) {
    const key = `${d.role}|${d.kind}`;
    const idx = groupCursor.get(key) || 0;
    groupCursor.set(key, idx + 1);
    const minedGroup = groupsForTask.get(key) || [];
    const mined = minedGroup[idx];
    if (mined) {
      d.input = mined.input;
      d.output = mined.output;
      d.cache_read = mined.cache_read;
      d.cache_write = mined.cache_write;
      d.cache_write_1h = mined.cache_write_1h;
      d.tokens = mined.tokens;
      entries.push({ seq: d.seq, role: d.role, kind: d.kind, matched: true, tokens: d.tokens });
    } else {
      for (const f of TOKEN_FIELDS) d[f] = null;
      d.tokens = null;
      entries.push({ seq: d.seq, role: d.role, kind: d.kind, matched: false, tokens: null });
    }
  }

  // FYI-only: mined dispatches that exist for this Task but exceed what the
  // report's own dispatches[] array has room for (a dispatch that happened
  // AFTER the report was finalized). Never used to fill anything, never
  // fatal — just surfaced so a human can see it, per this file's own
  // "skip, never spread" inheritance from mine-dispatch-tokens.cjs.
  for (const [key, arr] of groupsForTask.entries()) {
    const consumed = groupCursor.get(key) || 0;
    if (arr.length > consumed) {
      leftoverGroups = leftoverGroups || [];
      leftoverGroups.push(`${key}: ${arr.length - consumed} unmatched mined dispatch(es) beyond report length`);
    }
  }

  const newJsonText = JSON.stringify(obj, null, fence.indent);
  const newBody = body.slice(0, fence.jsonStart) + newJsonText + body.slice(fence.jsonEnd);

  return {
    task: report.task,
    noteId: report.noteId,
    entries,
    newBody,
    changed: stripTrailingNewlines(newBody) !== stripTrailingNewlines(body),
    leftoverGroups,
  };
}

// ---------------------------------------------------------------------
// LIVE mode — GitLab REST over http(s), no shell, no glab/curl involved.
// ---------------------------------------------------------------------

function apiCall(method, baseUrl, urlPath, token, bodyObj) {
  return new Promise((resolve, reject) => {
    let full;
    try {
      full = new URL(baseUrl.replace(/\/+$/, '') + '/api/v4' + urlPath);
    } catch (e) {
      reject(new Error(`invalid --host/URL: ${e.message}`));
      return;
    }
    const lib = full.protocol === 'https:' ? https : http;
    const payload = bodyObj !== undefined ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
    const headers = { 'PRIVATE-TOKEN': token };
    if (payload) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = String(payload.length);
    }
    const req = lib.request(full, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP ${res.statusCode} on ${method} ${urlPath}: ${text.slice(0, 500)}`));
          return;
        }
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch (e) {
          // leave json null; caller decides whether that is fatal
        }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function paginate(baseUrl, urlPath, token) {
  let page = 1;
  const all = [];
  for (;;) {
    const sep = urlPath.includes('?') ? '&' : '?';
    const res = await apiCall('GET', baseUrl, `${urlPath}${sep}per_page=100&page=${page}`, token);
    if (!Array.isArray(res.json)) {
      throw new Error(`expected a JSON array from ${urlPath}, got: ${res.text.slice(0, 200)}`);
    }
    all.push(...res.json);
    const next = res.headers['x-next-page'];
    if (!next) break;
    page = Number(next);
    if (!Number.isInteger(page) || page < 1) break;
  }
  return all;
}

/**
 * LIVE mode source: lists every Task-type work item (or just --task's
 * subset, if given, to skip the notes fetch for everything else), finds
 * each one's finalized kekrop-task-report/1 note (schema present AND
 * "draft": false — a Task with no such note, or only a draft one, is
 * simply not eligible and is silently skipped, not an error), and returns
 * `{reports, errors}` in the same shape computeForReport() expects.
 */
async function loadReportsLive(baseUrl, projectPath, token, onlyTasks) {
  const encodedProject = encodeURIComponent(projectPath);
  const tasks = await paginate(baseUrl, `/projects/${encodedProject}/issues?issue_type=task&state=all`, token);
  const filtered = onlyTasks && onlyTasks.length ? tasks.filter((t) => onlyTasks.includes(t.iid)) : tasks;

  const reports = [];
  const errors = [];
  for (const t of filtered) {
    const notes = await paginate(baseUrl, `/projects/${encodedProject}/issues/${t.iid}/notes`, token);
    const candidates = notes.filter(
      (n) => typeof n.body === 'string' && SCHEMA_RE.test(n.body) && DRAFT_FALSE_RE.test(n.body),
    );
    if (candidates.length === 0) continue; // not eligible — no finalized report
    if (candidates.length > 1) {
      errors.push(`task #${t.iid}: ${candidates.length} notes matched a finalized kekrop-task-report/1 body — ambiguous, skipped`);
      continue;
    }
    reports.push({ task: t.iid, noteId: candidates[0].id, body: candidates[0].body });
  }
  return { reports, errors };
}

/**
 * LIVE write: PUTs the recomputed body to the SAME note it came from, then
 * immediately GETs it back and asserts the round-trip — LF-normalized,
 * trailing newlines stripped (GitLab's own storage transform, see
 * docs/gitlab-field-lessons.md) — before returning. Never treats a 2xx
 * response alone as proof of anything.
 */
async function writeLive(baseUrl, projectPath, token, result) {
  if (result.newBody.includes('\u0000')) {
    return { ok: false, reason: 'refusing to send a body containing a NUL byte' };
  }
  const encodedProject = encodeURIComponent(projectPath);
  const urlPath = `/projects/${encodedProject}/issues/${result.task}/notes/${result.noteId}`;
  await apiCall('PUT', baseUrl, urlPath, token, { body: result.newBody });
  const verify = await apiCall('GET', baseUrl, urlPath, token);
  const fetchedBody = verify.json && typeof verify.json.body === 'string' ? verify.json.body : '';
  const sentNorm = stripTrailingNewlines(normalizeLF(result.newBody));
  const fetchedNorm = stripTrailingNewlines(normalizeLF(fetchedBody));
  if (sentNorm !== fetchedNorm) {
    return { ok: false, reason: 'round-trip mismatch', sentNorm, fetchedNorm };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------
// OFFLINE mode — no network, ever. This is what the table-driven oracle
// (tests/backfill-dispatch-tokens.test.sh) uses.
// ---------------------------------------------------------------------

function loadReportsOffline(reportsFilePath, onlyTasks) {
  const raw = fs.readFileSync(reportsFilePath, 'utf8');
  let arr;
  try {
    arr = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`ERROR: --reports-file is not valid JSON: ${e.message}\n`);
    process.exit(1);
  }
  if (!Array.isArray(arr)) {
    process.stderr.write('ERROR: --reports-file must be a JSON array of {task, noteId, body} objects\n');
    process.exit(1);
  }
  const filtered = onlyTasks && onlyTasks.length ? arr.filter((r) => onlyTasks.includes(r.task)) : arr;
  return filtered.map((r) => ({ task: r.task, noteId: r.noteId != null ? r.noteId : null, body: r.body }));
}

/**
 * OFFLINE write: writes the recomputed body to `<writeOutDir>/task-<iid>.md`
 * (UTF-8, explicit encode), then immediately reads it back (UTF-8, explicit
 * decode) and asserts byte equality — the same discipline writeLive()
 * applies to its own network round-trip, mirrored on the filesystem sink so
 * the two code paths stay symmetric.
 */
function writeOffline(writeOutDir, result) {
  if (result.newBody.includes('\u0000')) {
    return { ok: false, reason: 'refusing to write a body containing a NUL byte' };
  }
  const filePath = path.join(writeOutDir, `task-${result.task}.md`);
  fs.writeFileSync(filePath, result.newBody, 'utf8');
  const readBack = fs.readFileSync(filePath, 'utf8');
  if (readBack !== result.newBody) {
    return { ok: false, reason: 'read-back mismatch', filePath };
  }
  return { ok: true, filePath };
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------

function parseArgs(argv) {
  const args = { tasks: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        usage();
        break;
      case '--transcripts-dir':
        args.transcriptsDir = argv[++i];
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--project':
        args.project = argv[++i];
        break;
      case '--reports-file':
        args.reportsFile = argv[++i];
        break;
      case '--task':
        args.tasks.push(Number(argv[++i]));
        break;
      case '--write':
        args.write = true;
        break;
      case '--write-out':
        args.writeOut = argv[++i];
        break;
      default:
        process.stderr.write(`ERROR: unrecognized argument: ${a}\n`);
        usage();
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.transcriptsDir) {
    process.stderr.write('ERROR: --transcripts-dir is required\n');
    usage();
  }
  if (!fs.existsSync(args.transcriptsDir) || !fs.statSync(args.transcriptsDir).isDirectory()) {
    process.stderr.write(`ERROR: --transcripts-dir not found or not a directory: ${args.transcriptsDir}\n`);
    process.exit(1);
  }

  const liveMode = Boolean(args.host || args.project);
  const offlineMode = Boolean(args.reportsFile);
  if (liveMode === offlineMode) {
    process.stderr.write('ERROR: pass exactly one of (--host and --project) or --reports-file\n');
    usage();
  }
  if (liveMode && (!args.host || !args.project)) {
    process.stderr.write('ERROR: LIVE mode needs BOTH --host and --project\n');
    usage();
  }
  if (offlineMode && args.write && !args.writeOut) {
    process.stderr.write('ERROR: OFFLINE mode with --write also needs --write-out <dir>\n');
    usage();
  }
  if (liveMode && args.writeOut) {
    process.stderr.write('ERROR: --write-out only applies to OFFLINE mode (--reports-file)\n');
    usage();
  }

  let token = null;
  if (liveMode) {
    token = process.env.GITLAB_TOKEN || '';
    if (!token) {
      process.stderr.write('ERROR: GITLAB_TOKEN is required (and not set) for LIVE mode\n');
      process.exit(1);
    }
  }

  // --- mining phase (both modes) ---
  const { allDispatches, unattributedTotal, sessionCount } = mineAllSessions(args.transcriptsDir);
  const taskGroups = buildTaskGroups(allDispatches);

  // --- source phase ---
  let reports;
  let sourceErrors = [];
  if (liveMode) {
    const loaded = await loadReportsLive(args.host, args.project, token, args.tasks);
    reports = loaded.reports;
    sourceErrors = loaded.errors;
  } else {
    reports = loadReportsOffline(args.reportsFile, args.tasks);
  }

  // --- compute phase ---
  const errors = [...sourceErrors];
  const results = [];
  for (const report of reports) {
    const result = computeForReport(report, taskGroups, errors);
    if (result) results.push(result);
  }

  for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

  let entriesMeasured = 0;
  let entriesNull = 0;
  for (const r of results) {
    entriesMeasured += r.entries.length;
    entriesNull += r.entries.filter((e) => !e.matched).length;
    process.stdout.write(`TASK ${r.task}: ${JSON.stringify({ entries: r.entries, changed: r.changed })}\n`);
    if (r.leftoverGroups) {
      for (const l of r.leftoverGroups) process.stderr.write(`NOTE: task #${r.task}: ${l}\n`);
    }
  }

  // --- write phase (opt-in only) ---
  let notesUpdated = 0;
  let writeFailed = false;
  if (args.write) {
    for (const r of results) {
      if (!r.changed) {
        process.stdout.write(`SKIP TASK ${r.task}: no change (mined values already match the stored report)\n`);
        continue;
      }
      const outcome = liveMode
        ? await writeLive(args.host, args.project, token, r)
        : writeOffline(args.writeOut, r);
      if (outcome.ok) {
        notesUpdated++;
        process.stdout.write(
          liveMode
            ? `WROTE TASK ${r.task}: note ${r.noteId} updated, round-trip verified\n`
            : `WROTE TASK ${r.task}: ${outcome.filePath}\n`,
        );
      } else {
        writeFailed = true;
        process.stderr.write(`ERROR: task #${r.task}: write failed: ${outcome.reason}\n`);
      }
    }
  }

  process.stdout.write(
    `SUMMARY: tasks_covered=${results.length} dispatch_entries_measured=${entriesMeasured} ` +
      `entries_left_null=${entriesNull} write=${Boolean(args.write)} notes_updated=${notesUpdated} ` +
      `sessions_scanned=${sessionCount} unattributed_agents=${unattributedTotal}\n`,
  );

  if (errors.length > 0 || writeFailed) process.exit(1);
}

main().catch((e) => {
  process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});
