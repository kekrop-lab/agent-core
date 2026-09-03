#!/usr/bin/env node
// VENDORED from agent-core@v2.0.12 — do not edit here; open a task in agent-core
// report-schema-normalize.cjs — detects, reports, and (on request) removes
// keys a finalized kekrop-task-report/1 execution-report note carries that
// its own schema level does not define.
//
// PROBLEM. A kekrop-task-report/1 report comment is a Markdown note whose
// fenced ```json block carries the report GitLab tracker mining consumes.
// core/task-close.md is explicit that this block holds MACHINE DATA
// ONLY — nothing else belongs inside the fence. In practice, an
// already-finalized report can carry content the schema
// (`.claude/tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`)
// does not define at all: a stray prose key tacked onto a nested entry
// (e.g. a `dispatches[]`/`review.rounds[]`/`qa.rounds[]` element) or onto
// the report's own top level, a key sitting at a level the schema never
// puts it at, or a whole non-schema object parked somewhere in the tree.
// None of this is reachable through the ordinary report-mutation MCP
// tools: `report_correct_mined_fields` round-trips unknown keys verbatim,
// `report_patch_dispatch` refuses outright on an already-finalized report,
// and `comment_update` refuses a report note outright (it is not a
// free-prose comment). This script exists because no existing tool can
// reach the defect at all — it is not a substitute for any of them, and
// nothing else in this stack validates an ALREADY-STORED report against
// the schema (`schema-validate.cjs` validates tool arguments only, before
// a handler runs; `tools/lib/report-schema.cjs` hand-mirrors the schema and
// enforces it on write) — a report that drifted after being written is
// otherwise undetectable.
//
// WHAT IT DOES, and does not do. It walks the schema's own `properties` /
// `items` tree (never a hand-rolled key list, and never a JSON-Schema
// validation engine — a plain recursive walk over `properties`/`items` is
// the entire mechanism) to derive, at every nesting level, the exact set of
// keys that level is allowed to carry. Any key NOT in that set is deleted.
// Nothing else is ever touched: no key is added, no value changed, no type
// coerced, no out-of-enum value repaired, nothing reordered. A `kind` of
// `"resume"`/`"verify"`/`"recheck"` on a dispatch entry, a report missing
// its required `draft` field, a schema-typed-non-nullable field holding
// `null`, a date-only timestamp where the schema expects a full ISO
// instant — every one of these is REPORTED as an anomaly and left exactly
// as found. Fixing any of them would mean guessing what the original author
// meant, and this script never guesses (`manifesto.md` §3).
//
// It is NOT wired into any role's routine duties, any slash command, or
// any release checklist step — the same "human-invoked, occasional,
// decision-gated" posture `backfill-dispatch-tokens.cjs` records for
// itself. A project maintainer runs it by hand, occasionally, never as
// part of an ordinary Task's own close. `--check` being cheap is not an
// argument for making it a gate either — that would be a separate,
// deliberate decision this script does not make on its own.
//
// Usage:
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       [--task <iid> ...] [--write] [--log <path>]
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --check [--task <iid> ...]
//   node report-schema-normalize.cjs --host <base-url> --project <path-or-id> \
//       --audit-crlf [--task <iid> ...]
//
//   --host <base-url>   REQUIRED. GitLab base URL, e.g. http://localhost:8929
//                        (no trailing /api).
//   --project <p>       REQUIRED. The project's full path (e.g.
//                        group/subgroup/project) or its numeric id.
//   --task <iid>        Repeatable. Restrict the sweep to these Task iids.
//                        Default: every Task the project lists.
//   --write              Explicit write-pass flag. Absent (the default):
//                        DRY RUN — nothing is ever sent to GitLab, and the
//                        run says so plainly in its summary line.
//   --log <path>         Where the removal log is written (JSON array — see
//                        "The log is the safety net" below). Default:
//                        report-schema-normalize.log.json (repo root,
//                        relative to the current working directory). Written
//                        in BOTH dry-run and write mode, so a dry run alone
//                        already produces the full audit trail.
//   --check              READ-ONLY schema-drift detector. Fetches every
//                        finalized kekrop-task-report/1 report note (same
//                        discovery as the ordinary sweep) and walks each one
//                        against the schema exactly as the ordinary sweep
//                        does, but performs NO write of any kind — not a
//                        PUT, not even a `--log` file. Exits non-zero if any
//                        report carries at least one key its own schema
//                        level does not define (or a discovery error
//                        occurred); exits 0 on a clean sweep. Mutually
//                        exclusive with the ordinary sweep/prune pass
//                        (`--write`) in the same invocation, the same way
//                        `--audit-crlf` is: giving both `--check` and
//                        `--write` together is a usage error, refused
//                        outright, naming the conflict.
//   --audit-crlf         READ-ONLY diagnostic mode. Fetches every finalized
//                        kekrop-task-report/1 report note (same discovery as
//                        the ordinary sweep) and reports how many of them
//                        currently carry a `\r` byte anywhere in the note
//                        body, listing the Task iids that do. Makes NO write
//                        of any kind — not a PUT, not even a `--log` file —
//                        and ignores `--write`/`--log` entirely when given.
//                        Mutually exclusive with the ordinary sweep in the
//                        same invocation: when `--audit-crlf` is present the
//                        script runs ONLY the audit and exits, never the
//                        prune/write pass below.
//   -h, --help           Print this usage block and exit 2.
//
// DISCOVERING THE REPORTS. Every project Task is listed over REST
// (`issue_type=task&state=all`); for each, every note is fetched and the
// ONE note whose body's own ```json fence actually PARSES to an object with
// `.schema === "kekrop-task-report/1"` AND `.draft === false` (a FINALIZED
// report -- an in-progress draft report is not this script's concern) is
// treated as that Task's report -- the fence is extracted and JSON.parse'd,
// the same way `report_get` establishes a report note, never a pair of
// independent regex substring tests against the raw Markdown body (that
// would misidentify a note that merely QUOTES both literal substrings in
// prose as the report itself). A Task with no such note is skipped
// silently: that is the ordinary case for the great majority of Tasks,
// never an error. A Task with more than one matching note is ambiguous and
// is reported as an error, contributing to a non-zero exit code, but does
// not stop the rest of the sweep.
//
// A malformed-but-real report is never confused with "no report at all". A
// note whose fence does NOT parse is only ever silently treated as a
// non-match when the fence's raw text carries NO textual evidence of being
// a kekrop-task-report/1 report (no `"schema": "kekrop-task-report/1"`
// marker in the fence's own raw text -- checked before parsing, and only
// against the isolated fence text, never the surrounding Markdown prose).
// When that marker IS present but the JSON still fails to parse, the note
// is treated as a discovery FAILURE for that Task -- reported as an error
// and contributing to a non-zero exit code, exactly like the 2+-match
// ambiguous case -- never as a silent skip. A tool whose entire purpose is
// sweeping every finalized report must never shrink its own candidate set
// on a parse failure: a corrupt report is exactly the case someone runs
// this to find.
//
// THE LOG IS THE SAFETY NET. Every key this script actually removes is
// recorded — in BOTH dry-run and write mode — to the `--log` file as a
// flat JSON array of `{task, noteId, path, value}` objects: the Task's own
// iid, the note's id, the removed key's dotted path (e.g.
// `dispatches[2].note`, `review.rounds[0].note`, the bare `gate` for a
// top-level key), and the removed value VERBATIM, unmodified. Nothing is
// ever removed from a live report that is not also in this log — and that
// guarantee holds even if the process dies partway through: the log file is
// flushed to disk (`fs.writeFileSync`) immediately after a report's own
// removals are computed, BEFORE that report's live write (if any) is even
// attempted, not only at the end of the whole sweep or on an explicit
// verify-mismatch hard stop. A live write itself is also wrapped so that an
// exception on the PUT or the follow-up verification GET (a network blip is
// the obvious case) is caught, reported as a hard stop, and never allowed to
// propagate past the point where this report's log entries are already
// durable — a mutated note with no log record of it is exactly the state
// this section rules out. `--check` never reaches any of this: it makes no
// write of any kind, so there is nothing for a log to protect against.
//
// WRITING BACK. A change is spliced into the note body by locating the
// ```json fence via the same regex/slice idiom `backfill-dispatch-tokens.cjs`
// already uses, replacing ONLY the fence's own JSON text (re-serialized via
// `JSON.stringify(prunedObject, null, 2)`) and leaving every byte outside
// the fence — the human-readable summary table and prose paragraph
// `report_finalize` renders alongside it — untouched. The fence's own
// position is located in, and the splice is built from, the note's
// ORIGINAL, un-normalized body: normalization (CRLF -> LF) is applied ONLY
// to the extracted fence text, and only to help `JSON.parse` — never to the
// body bytes actually sent back. This is deliberate: normalizing the whole
// body before slicing would silently rewrite every `\r\n` outside the fence
// too (the human-readable table and prose) on every write. After every
// write, the note is re-fetched and two things are checked, not one: its
// fence re-parses to an object DEEPLY EQUAL (key order is irrelevant --
// this compares parsed structures, not raw bytes) to the object this run
// intended to write, AND every byte outside the re-fetched fence is
// byte-IDENTICAL to the corresponding bytes in the body this run sent. A
// 200 response alone is never treated as evidence. Any mismatch in either
// check is a HARD STOP: the run reports the offending Task's iid and exits
// non-zero immediately, without touching any further Task.
//
// CREDENTIALS. Exactly the pattern `tooling/milestone-reconcile.sh`
// documents in its own header, ported to Node: `GITLAB_TOKEN` from the
// environment wins outright when set. When it is unset, this script
// resolves `<main-worktree-root>/.claude/secrets/gitlab/architect.pat`,
// falling back to `agent.pat` — the main-worktree root found via `git
// rev-parse --path-format=absolute --git-common-dir`, so a role dispatched
// into a linked worktree needs no PAT file copied into it
// (`field-notes.md` §7) — and ONLY when `--host` names the exact same
// GitLab instance as this checkout's own `origin` remote (scheme +
// host[:port], userinfo stripped — the identical `host_of()` identity rule
// `milestone-reconcile.sh`/`sync-instructions.sh` both use): a PAT belongs
// to exactly one instance, and reading one off disk to send at an arbitrary
// `--host` argument would leak a this-instance-only credential to a host it
// was never scoped for. The token is sent ONLY as a `PRIVATE-TOKEN` request
// header, built inside this Node process — it is never accepted as a CLI
// argument, never placed on any command line, and never printed, logged,
// or written to the `--log` file.
//
// Node built-ins only (`node:http`/`node:https`, `node:fs`, `node:path`,
// `node:child_process` for the one local, no-network `git rev-parse` call).
// No npm dependency, no `package.json` change. Runs on Windows.
//
// Exit codes: 0 clean (including a clean dry run, a clean --check, or a
// clean --audit-crlf); 1 a per-Task processing error occurred
// (ambiguous/unparseable report, a write-verify mismatch, or -- for
// --check -- at least one report carrying a key its own schema level does
// not define) -- except a write-verify mismatch is itself a hard stop, see
// above; 2 usage error (bad/missing flags, --check combined with --write,
// --help).
//
// Classified agent-facing, Task #445 -- the Architect's own report-
// maintenance tool (task-close.md); carries the same architect.pat/
// agent.pat resolution as the release-checklist scripts; not wired into
// any CI job. See docs/decisions/tooling-execution-contexts.md.

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');

const REPORT_SCHEMA = 'kekrop-task-report/1';
// This script ships as a sibling of mcp-gitlab/ both in this repository's
// own tooling/ and in a consumer's vendored .claude/tooling/ -- the same
// relative layout either way, so the schema is found the same way in both.
const SCHEMA_FILE = path.join(__dirname, 'mcp-gitlab', 'schemas', 'kekrop-task-report-1.schema.json');
const FENCE_RE = /```json\r?\n([\s\S]*?)\r?\n```/;
const GIT_COMMON_DIR_TIMEOUT_MS = 5000;
const TIMESTAMP_KEYS = new Set(['started', 'ended', 'created', 'closed']);

// ---------------------------------------------------------------------
// usage
// ---------------------------------------------------------------------

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf('// Usage:');
  const end = src.indexOf('\n\'use strict\';');
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^\/\/ ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

// ---------------------------------------------------------------------
// Schema loading — the schema is the authority, never a hardcoded key list.
// ---------------------------------------------------------------------

/**
 * Loads and parses the vendored report schema. Strips the leading vendored
 * `<!-- ... -->` HTML comment line the file begins with (it is otherwise
 * not parseable JSON) before handing it to JSON.parse.
 */
function loadSchema(schemaPath) {
  const raw = fs.readFileSync(schemaPath, 'utf8');
  const stripped = raw.replace(/^\s*<!--.*-->\s*\r?\n?/, '');
  return JSON.parse(stripped);
}

// ---------------------------------------------------------------------
// The pure key-stripping walk — reachable without any network call for
// testing (see the bottom of this file, `require.main !== module`).
// ---------------------------------------------------------------------

/**
 * Recursively walks `data` against `schema` (a JSON-Schema-shaped plain
 * object, as loaded by loadSchema — walked structurally, never through a
 * real JSON-Schema engine), deleting every object key that level's own
 * `additionalProperties: false` does not admit, and leaving every other
 * value untouched — no addition, no coercion, no reordering beyond a key's
 * own removal. `ctx.removed` collects `{path, value}` for every key
 * actually deleted (or, for `--check`, every key that WOULD be deleted --
 * the same computation, never written); `ctx.anomalies` collects
 * `{kind, path, value}` for a schema-shape mismatch that is reported but
 * never touched (an out-of-enum value, a missing required key, a
 * non-nullable field holding `null`, a date-only string where a full
 * timestamp is expected).
 *
 * `additionalProperties` semantics honoured here, precisely:
 *   - `false`   — any key not in `properties` is unknown: removed.
 *   - a schema  — any key not in `properties` is legal (an arbitrary map
 *                 key, e.g. `timing.stage_seconds`'s stage names, or
 *                 `corrections[].fields`'s mined-field names): kept, and
 *                 recursed into using that schema.
 *   - absent    — no constraint recorded at this level: every key is kept
 *                 untouched, with no further recursion (this shape never
 *                 actually occurs in the report schema's own object nodes,
 *                 but is handled the conservative way — leave alone —
 *                 rather than guessed at).
 *
 * `schema` may be `undefined`/`null` (no schema knowledge at all for this
 * position, e.g. a `corrections[].fields.<name>.from`/`.to` value, which is
 * deliberately schema-less/opaque) — `data` is then returned completely
 * unmodified, with no recursion and no anomaly check.
 */
function pruneUnknownKeys(schema, data, pathStr, ctx) {
  if (schema === undefined || schema === null) return data;

  if (Object.prototype.hasOwnProperty.call(schema, 'enum') && data !== undefined && !schema.enum.includes(data)) {
    ctx.anomalies.push({ kind: 'enum-violation', path: pathStr, value: data });
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (data === null && !types.includes('null')) {
      ctx.anomalies.push({ kind: 'unexpected-null', path: pathStr, value: data });
    }
  }

  if (typeof data === 'string') {
    const lastSeg = pathStr.replace(/\[\d+\]$/, '').split('.').pop();
    if (TIMESTAMP_KEYS.has(lastSeg) && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(data)) {
      ctx.anomalies.push({ kind: 'date-only-timestamp', path: pathStr, value: data });
    }
  }

  if (Array.isArray(data)) {
    const itemSchema = schema.items;
    return data.map((el, i) => pruneUnknownKeys(itemSchema, el, `${pathStr}[${i}]`, ctx));
  }

  if (data !== null && typeof data === 'object') {
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(data, req)) {
          ctx.anomalies.push({ kind: 'missing-required', path: pathStr ? `${pathStr}.${req}` : req, value: undefined });
        }
      }
    }
    const props = schema.properties || null;
    const hasAddl = Object.prototype.hasOwnProperty.call(schema, 'additionalProperties');
    const addl = hasAddl ? schema.additionalProperties : undefined;
    const result = {};
    for (const key of Object.keys(data)) {
      const childPath = pathStr ? `${pathStr}.${key}` : key;
      if (props && Object.prototype.hasOwnProperty.call(props, key)) {
        result[key] = pruneUnknownKeys(props[key], data[key], childPath, ctx);
      } else if (addl === false) {
        ctx.removed.push({ path: childPath, value: data[key] });
        // deliberately not copied into result — this is the removal.
      } else if (addl && typeof addl === 'object') {
        result[key] = pruneUnknownKeys(addl, data[key], childPath, ctx);
      } else {
        // no additionalProperties constraint recorded at this level: leave
        // this key completely untouched, including any further nesting.
        result[key] = data[key];
      }
    }
    return result;
  }

  return data;
}

// ---------------------------------------------------------------------
// Deep-equality for the post-write verification (structural, not byte).
// ---------------------------------------------------------------------

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return false;
    return ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

// ---------------------------------------------------------------------
// Fence extraction/splice — same idiom backfill-dispatch-tokens.cjs uses.
// ---------------------------------------------------------------------

function normalizeLF(s) {
  return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function extractJsonFence(body) {
  const m = FENCE_RE.exec(body);
  if (!m) return null;
  const jsonText = m[1];
  const jsonStart = m.index + m[0].indexOf(jsonText);
  const jsonEnd = jsonStart + jsonText.length;
  return { jsonText, jsonStart, jsonEnd };
}

/** Textual evidence that an extracted fence's own raw JSON text is a
 * kekrop-task-report/1 report -- checked BEFORE parsing, and only ever
 * against the fence's own isolated text, never the raw Markdown body (that
 * would misidentify a note that merely quotes the substring in prose; see
 * this file's own "DISCOVERING THE REPORTS" header section). This is
 * evidence used to decide loud-failure-vs-silent-skip when the fence does
 * NOT parse (see `classifyReportNote` below) -- it is never used, on its
 * own, to accept a note as an actual match; that still requires a
 * successful parse plus the real `.schema`/`.draft` field check. */
const REPORT_SCHEMA_MARKER_RE = /"schema"\s*:\s*"kekrop-task-report\/1"/;

/**
 * Classifies `note.body`'s own ```json fence against the finalized
 * kekrop-task-report/1 shape. Returns one of three outcomes, distinguished
 * on EVIDENCE (whether the fence's raw text carries the schema marker),
 * never on whether `JSON.parse` happens to succeed -- the two are not the
 * same question, and conflating them silently shrinks the candidate set on
 * a corrupt report, exactly the case this script exists to surface:
 *
 *   - `{ match: true }`         the fence PARSES to an object identifying
 *                                itself as a finalized report -- the same
 *                                thing `report_get` checks: `.schema ===
 *                                "kekrop-task-report/1"` AND `.draft ===
 *                                false`.
 *   - `{ match: false }`        no fence at all, OR a fence that parses
 *                                fine but is not a finalized report (wrong
 *                                schema, or a still-open draft -- not this
 *                                script's concern). The ordinary, silent
 *                                case: a Task with no report note looks
 *                                exactly like this.
 *   - `{ match: 'unparseable', error }`  the fence IS present and its raw
 *                                text already carries the schema marker --
 *                                textual proof this note IS a report --
 *                                but `JSON.parse` fails on it (corrupt or
 *                                truncated JSON). This note must never be
 *                                treated as "no report": the caller is
 *                                responsible for surfacing it loudly and
 *                                failing the run, never silently skipping
 *                                it alongside the ordinary no-report case
 *                                above.
 */
function classifyReportNote(note) {
  if (!note || typeof note.body !== 'string') return { match: false };
  const fence = extractJsonFence(note.body);
  if (!fence) return { match: false };
  const looksLikeReport = REPORT_SCHEMA_MARKER_RE.test(fence.jsonText);
  let obj;
  try {
    obj = JSON.parse(normalizeLF(fence.jsonText));
  } catch (e) {
    return looksLikeReport ? { match: 'unparseable', error: e.message } : { match: false };
  }
  const isMatch = Boolean(obj) && typeof obj === 'object' && obj.schema === REPORT_SCHEMA && obj.draft === false;
  return { match: isMatch };
}

// ---------------------------------------------------------------------
// Credentials — env wins; else a same-host PAT-file fallback (architect.pat,
// falling back to agent.pat), resolved from the MAIN worktree root.
// ---------------------------------------------------------------------

/** Same identity rule as milestone-reconcile.sh's / sync-instructions.sh's own host_of(): scheme + host[:port], userinfo stripped, path/query dropped. Returns null for a non-http(s) or unparseable URL. */
function hostOf(urlStr) {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

function resolveMainWorktreeRoot() {
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
    if (!out) return null;
    return path.dirname(out);
  } catch {
    return null;
  }
}

function resolveOriginUrl() {
  try {
    return execFileSync('git', ['remote', 'get-url', 'origin'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Resolves the GitLab token to use. Never accepts one as a CLI argument,
 * never prints one. See this file's own header, "CREDENTIALS".
 */
function resolveToken(host) {
  const envToken = process.env.GITLAB_TOKEN;
  if (envToken) return envToken;

  const mainRoot = resolveMainWorktreeRoot();
  if (!mainRoot) return null;

  const targetHostId = hostOf(host);
  const originHostId = hostOf(resolveOriginUrl());
  if (!targetHostId || !originHostId || targetHostId !== originHostId) return null;

  const secretsDir = path.join(mainRoot, '.claude', 'secrets', 'gitlab');
  for (const role of ['architect', 'agent']) {
    const file = path.join(secretsDir, `${role}.pat`);
    if (fs.existsSync(file)) {
      const token = fs.readFileSync(file, 'utf8').trim();
      if (token) return token;
    }
  }
  return null;
}

// ---------------------------------------------------------------------
// GitLab REST — plain http(s), no shell, token sent only as a header.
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
        } catch {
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
 * Lists every Task-type work item (or just --task's subset) and, for each,
 * finds its ONE finalized kekrop-task-report/1 note. A Task with no such
 * note is silently skipped (the ordinary case). More than one match is
 * reported as an error and skipped -- and a single note that carries the
 * report schema marker but does not parse counts as a match here too: it
 * is a report this run cannot read, never indistinguishable from a Task
 * that genuinely carries no report at all. Both the 2+-match case and the
 * one-unparseable-match case are reported as an error, contributing to a
 * non-zero exit code, but never stop the rest of the sweep.
 */
async function discoverReports(baseUrl, projectPath, token, onlyTasks) {
  const encodedProject = encodeURIComponent(projectPath);
  const tasks = await paginate(baseUrl, `/projects/${encodedProject}/issues?issue_type=task&state=all`, token);
  const filtered = onlyTasks && onlyTasks.length ? tasks.filter((t) => onlyTasks.includes(t.iid)) : tasks;

  const reports = [];
  const errors = [];
  for (const t of filtered) {
    const notes = await paginate(baseUrl, `/projects/${encodedProject}/issues/${t.iid}/notes`, token);
    const matched = [];
    const unparseable = [];
    for (const n of notes) {
      const result = classifyReportNote(n);
      if (result.match === true) matched.push(n);
      else if (result.match === 'unparseable') unparseable.push({ note: n, error: result.error });
    }
    const totalHits = matched.length + unparseable.length;
    if (totalHits === 0) continue;
    if (totalHits > 1) {
      const parts = [];
      if (matched.length > 0) parts.push(`${matched.length} parseable`);
      if (unparseable.length > 0) parts.push(`${unparseable.length} unparseable-but-report-shaped`);
      errors.push(
        `task #${t.iid}: ${parts.join(' + ')} notes matched a finalized kekrop-task-report/1 body -- ambiguous, skipped`,
      );
      continue;
    }
    if (unparseable.length === 1) {
      // Loud, not a silent skip: this note's fence already carries the
      // schema marker -- textual proof it IS a report -- so a parse
      // failure here must never look identical to "this Task has no
      // report at all".
      errors.push(
        `task #${t.iid}: note ${unparseable[0].note.id} carries the kekrop-task-report/1 schema marker but its ` +
          '```json fence does not parse (' + unparseable[0].error + ') -- treated as a discovery failure, never as "no report"',
      );
      continue;
    }
    reports.push({ task: t.iid, noteId: matched[0].id, body: matched[0].body });
  }
  return { reports, errors };
}

/**
 * Writes `newBody` live and verifies the result two ways, not one: the
 * re-fetched fence must parse to an object DEEPLY EQUAL to `intendedObj`,
 * AND every byte outside the re-fetched fence must be byte-IDENTICAL to
 * `outsideFenceExpected` -- the outside-fence bytes this run actually
 * intended to leave in place, computed by the caller from the note's
 * ORIGINAL, un-normalized body, never from a normalized copy. The PUT and
 * the verification GET are the caller's own responsibility to guard against
 * an exception leaving no log record (see "THE LOG IS THE SAFETY NET"
 * above); this function itself never touches the log.
 */
async function writeLive(baseUrl, projectPath, token, taskIid, noteId, newBody, intendedObj, outsideFenceExpected) {
  if (newBody.includes('\u0000')) {
    return { ok: false, reason: 'refusing to send a body containing a NUL byte' };
  }
  const encodedProject = encodeURIComponent(projectPath);
  const urlPath = `/projects/${encodedProject}/issues/${taskIid}/notes/${noteId}`;
  await apiCall('PUT', baseUrl, urlPath, token, { body: newBody });
  const verify = await apiCall('GET', baseUrl, urlPath, token);
  const fetchedBody = verify.json && typeof verify.json.body === 'string' ? verify.json.body : '';
  const fence = extractJsonFence(fetchedBody);
  if (!fence) return { ok: false, reason: 're-fetched note carries no ```json fence at all' };
  let fetchedObj;
  try {
    fetchedObj = JSON.parse(normalizeLF(fence.jsonText));
  } catch (e) {
    return { ok: false, reason: `re-fetched fence does not parse: ${e.message}` };
  }
  if (!deepEqual(fetchedObj, intendedObj)) {
    return { ok: false, reason: 're-fetched fence does not deep-equal the intended object' };
  }
  const fetchedOutside = fetchedBody.slice(0, fence.jsonStart) + fetchedBody.slice(fence.jsonEnd);
  if (fetchedOutside !== outsideFenceExpected) {
    return {
      ok: false,
      reason: 're-fetched note body outside the ```json fence is not byte-identical to what this run intended to leave in place',
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------

function parseArgs(argv) {
  const args = { tasks: [], log: 'report-schema-normalize.log.json' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        usage();
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--project':
        args.project = argv[++i];
        break;
      case '--task':
        args.tasks.push(Number(argv[++i]));
        break;
      case '--write':
        args.write = true;
        break;
      case '--log':
        args.log = argv[++i];
        break;
      case '--check':
        args.check = true;
        break;
      case '--audit-crlf':
        args.auditCrlf = true;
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

  if (!args.host || !args.project) {
    process.stderr.write('ERROR: --host and --project are both required\n');
    usage();
  }

  if (args.check && args.write) {
    process.stderr.write(
      'ERROR: --check and --write are mutually exclusive: --check is a read-only detector, --write performs ' +
        'the prune pass. Drop one of them.\n',
    );
    process.exit(2);
  }

  const token = resolveToken(args.host);
  if (!token) {
    process.stderr.write('ERROR: GITLAB_TOKEN is not set, and no same-host PAT file was found.\n');
    process.stderr.write('       Export GITLAB_TOKEN yourself, or place a PAT at\n');
    process.stderr.write('       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat),\n');
    process.stderr.write('       scoped to the SAME GitLab instance named by --host.\n');
    process.exit(1);
  }

  if (args.auditCrlf) {
    // READ-ONLY diagnostic mode: fetches every finalized report note (same
    // discovery as the ordinary sweep) and reports how many currently carry
    // a `\r` byte anywhere in the RAW note body, listing the Task iids that
    // do. No PUT is ever issued here, and `--log`/`--write` are ignored.
    const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    const withCr = reports.filter((r) => r.body.includes('\r'));
    process.stdout.write(
      `AUDIT --audit-crlf: reports_seen=${reports.length} with_cr_byte=${withCr.length}\n`,
    );
    if (withCr.length > 0) {
      process.stdout.write('Task iids whose report note body currently contains a \\r byte:\n');
      for (const r of withCr) process.stdout.write(`  #${r.task}\n`);
    }
    process.stdout.write('AUDIT MODE: read-only — no note was written, nothing was logged to disk.\n');
    if (errors.length > 0) process.exit(1);
    return;
  }

  const schema = loadSchema(SCHEMA_FILE);

  if (args.check) {
    // READ-ONLY schema-drift detector: same discovery and the same
    // pruneUnknownKeys walk the ordinary sweep uses, but NEVER writes
    // anything -- not a PUT, not even a --log file. See this file's own
    // header, "--check", for the exit-code contract.
    const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
    let hadCheckError = errors.length > 0;
    for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

    let reportsDrifted = 0;
    let keysFound = 0;
    for (const report of reports) {
      const fence = extractJsonFence(report.body);
      if (!fence) {
        process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
        hadCheckError = true;
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(normalizeLF(fence.jsonText));
      } catch (e) {
        process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
        hadCheckError = true;
        continue;
      }
      const ctx = { removed: [], anomalies: [] };
      pruneUnknownKeys(schema, obj, '', ctx);
      if (ctx.removed.length > 0) {
        reportsDrifted++;
        keysFound += ctx.removed.length;
        process.stdout.write(
          `TASK ${report.task}: drifted=${ctx.removed.length} paths=${JSON.stringify(ctx.removed.map((r) => r.path))}\n`,
        );
      }
    }
    process.stdout.write(
      `CHECK: reports_seen=${reports.length} reports_drifted=${reportsDrifted} keys_found=${keysFound}\n`,
    );
    process.stdout.write('CHECK MODE: read-only — no note was written, nothing was logged to disk.\n');
    if (reportsDrifted > 0 || hadCheckError) process.exit(1);
    return;
  }

  const { reports, errors } = await discoverReports(args.host, args.project, token, args.tasks);
  for (const e of errors) process.stderr.write(`ERROR: ${e}\n`);

  const allRemovals = []; // {task, noteId, path, value}
  const anomaliesByKind = new Map();
  let reportsWithRemovals = 0;
  let totalKeysRemoved = 0;
  let notesWritten = 0;
  let hadError = errors.length > 0;

  for (const report of reports) {
    // The ORIGINAL, un-normalized body is the splice base throughout — see
    // "WRITING BACK" above. Normalization is applied ONLY to the extracted
    // fence text, only to help JSON.parse, never to the bytes that get sent
    // back or used to locate the fence's own position.
    const rawBody = report.body;
    const fence = extractJsonFence(rawBody);
    if (!fence) {
      process.stderr.write(`ERROR: task #${report.task}: no \`\`\`json fence found in matched note\n`);
      hadError = true;
      continue;
    }
    let obj;
    try {
      obj = JSON.parse(normalizeLF(fence.jsonText));
    } catch (e) {
      process.stderr.write(`ERROR: task #${report.task}: fenced JSON does not parse: ${e.message}\n`);
      hadError = true;
      continue;
    }

    const ctx = { removed: [], anomalies: [] };
    const pruned = pruneUnknownKeys(schema, obj, '', ctx);

    for (const r of ctx.removed) {
      allRemovals.push({ task: report.task, noteId: report.noteId, path: r.path, value: r.value });
    }
    for (const a of ctx.anomalies) {
      const list = anomaliesByKind.get(a.kind) || [];
      list.push({ task: report.task, path: a.path });
      anomaliesByKind.set(a.kind, list);
    }

    // Durable BEFORE any live write is even attempted (see "THE LOG IS THE
    // SAFETY NET" above): a removal recorded here can never end up live
    // with no trace of it on disk, whatever happens next in this iteration.
    if (ctx.removed.length > 0) {
      fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');
    }

    const verb = args.write ? 'removed' : 'would remove';
    process.stdout.write(
      `TASK ${report.task}: ${verb}=${ctx.removed.length} paths=${JSON.stringify(ctx.removed.map((r) => r.path))} ` +
        `anomalies=${ctx.anomalies.length}\n`,
    );

    if (ctx.removed.length === 0) continue;
    reportsWithRemovals++;
    totalKeysRemoved += ctx.removed.length;

    if (!args.write) continue;

    const newJsonText = JSON.stringify(pruned, null, 2);
    const newBody = rawBody.slice(0, fence.jsonStart) + newJsonText + rawBody.slice(fence.jsonEnd);
    const outsideFenceExpected = rawBody.slice(0, fence.jsonStart) + rawBody.slice(fence.jsonEnd);

    let outcome;
    try {
      outcome = await writeLive(
        args.host,
        args.project,
        token,
        report.task,
        report.noteId,
        newBody,
        pruned,
        outsideFenceExpected,
      );
    } catch (e) {
      // An exception here (e.g. a network blip on the verification GET
      // after a successful PUT) must never propagate past this point with
      // the log for this Task's removals unflushed — it already was,
      // above, before this call was even made. Re-flush regardless (a
      // no-op if the array has not grown) and hard-stop rather than let the
      // uncaught rejection at the bottom of this file swallow the state.
      process.stderr.write(`ERROR: task #${report.task}: write attempt raised: ${e && e.stack ? e.stack : e}\n`);
      process.stderr.write('HARD STOP: refusing to touch any further Task after an unexpected error during a live write.\n');
      fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');
      process.exit(1);
    }
    if (!outcome.ok) {
      // Hard stop — report and exit non-zero, nothing further attempted.
      process.stderr.write(`ERROR: task #${report.task}: write-verify failed: ${outcome.reason}\n`);
      process.stderr.write('HARD STOP: refusing to touch any further Task after a write-verify mismatch.\n');
      fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');
      process.exit(1);
    }
    notesWritten++;
    process.stdout.write(`WROTE TASK ${report.task}: note ${report.noteId} updated, fence re-parsed and verified\n`);
  }

  fs.writeFileSync(args.log, JSON.stringify(allRemovals, null, 2), 'utf8');

  process.stdout.write(
    `SUMMARY: reports_seen=${reports.length} reports_with_removals=${reportsWithRemovals} ` +
      `keys_removed=${totalKeysRemoved} notes_written=${notesWritten} write=${Boolean(args.write)} ` +
      `log=${args.log}\n`,
  );
  if (!args.write) {
    process.stdout.write('DRY RUN: nothing was written to GitLab. Re-run with --write to apply.\n');
  }

  if (anomaliesByKind.size > 0) {
    process.stdout.write('ANOMALIES (reported, left untouched — never guessed at):\n');
    for (const [kind, list] of anomaliesByKind) {
      process.stdout.write(`  ${kind}: ${list.length}\n`);
      for (const item of list) process.stdout.write(`    task #${item.task}: ${item.path}\n`);
    }
  }

  if (hadError) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  });
} else {
  // Reachable for testing without any network call.
  module.exports = {
    pruneUnknownKeys,
    loadSchema,
    deepEqual,
    hostOf,
    normalizeLF,
    extractJsonFence,
    classifyReportNote,
  };
}
