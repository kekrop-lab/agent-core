#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/remine-report-fields.cjs (Task #493 —
# re-mining route/timing/pipelines back into an already-finalized
# kekrop-task-report/1 report from an explicitly named Task iid list, gap
# classes 5/24/25/26 of Task #481's own class table). Deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/mcp-gitlab/
# is vendored but this file lives beside it at tooling/, and tests/ itself
# is never vendored) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Picked up by the shared mcp-gitlab-test
# CI job's own `tests/mcp-gitlab-*.test.sh` glob with no further wiring.
#
# Runs against the WORKING TREE copy of tooling/remine-report-fields.cjs,
# never a vendored one.
#
# Two kinds of case:
#   - PURE: pipelinesNeedsRemining, exercised via `require()` in-process, no
#     network, no subprocess (the module exposes it only when NOT run as the
#     CLI entry point — require.main !== module — mirroring
#     report-schema-normalize.cjs's own established split).
#   - E2E: the CLI itself, spawned as a real subprocess against a plain
#     http.createServer() fixture standing in for the GitLab REST surface
#     this tool actually calls (notes, resource_label_events, the issue
#     resource, pipelines list + per-id detail) — same shape
#     tests/report-schema-normalize.test.sh's own fixture already uses.
#     Credential resolution is exercised for real too, against a SCRATCH
#     secretsDir this file creates and destroys itself (--secrets-dir, the
#     test-only escape hatch this script's own header documents) — never
#     against this checkout's own real .claude/secrets/gitlab.
#
# Covers, explicitly, per Task #493's own rework instruction: (1) the batch
# shape itself — one CLI call over an explicit iid list, dry-run by default;
# (2) credential resolution staying architect.pat/agent.pat-only, NEVER
# widened to try coder.pat even when a coder.pat happens to sit in the same
# secretsDir (Task #491's own reverted defect, regression-proofed here
# rather than left as prose); (3) the two honest-limit cases measured while
# building this script — a pipeline whose own `duration` is not a number
# stays WITHOUT a "seconds" key, never a fabricated 0; a report whose
# "branch" is not a real ref mines an honest EMPTY pipelines list, never a
# guess; (4) --write's hard-stop on the first write-verify failure, never
# silently continuing to a second named Task after one write went wrong.
#
# Self-contained: no real token, no real network beyond 127.0.0.1, no live
# GitLab call.
#
# Usage: sh tests/mcp-gitlab-remine-report-fields.test.sh
# Exit: 0 and one OK line on a clean run; non-zero with FAIL detail lines
# otherwise.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET="$REPO_ROOT/tooling/remine-report-fields.cjs"

[ -f "$TARGET" ] || { echo "ERROR: remine-report-fields.cjs not found at $TARGET" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-remine-report-fields-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'RUNEOF'
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

const TARGET = process.argv[2];
const WORK_DIR = process.argv[3];
// TARGET is "<REPO_ROOT>/tooling/remine-report-fields.cjs" — derive
// REPO_ROOT from it rather than threading a third argv, for the Task #532
// default --out/--log location proof below.
const REPO_ROOT = path.resolve(path.dirname(TARGET), '..');

// True when `child` resolves to a path strictly INSIDE `parent` — used by
// the Task #532 default --out/--log proof below to assert the opposite.
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

let FAIL_COUNT = 0;
const FAILURES = [];

function checkEq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]:\n  expected ${e}\n  got      ${a}`);
}

function checkOk(label, cond, detail) {
  if (cond) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]${detail !== undefined ? ': ' + detail : ''}`);
}

// ===========================================================================
// PURE — pipelinesNeedsRemining, required only when NOT the CLI entry point.
// ===========================================================================

const mod = require(TARGET);

checkEq('pipelinesNeedsRemining: null -> true (class 26)', mod.pipelinesNeedsRemining(null), true);
checkEq('pipelinesNeedsRemining: undefined -> true', mod.pipelinesNeedsRemining(undefined), true);
checkEq(
  'pipelinesNeedsRemining: array with one explicit null seconds -> true (class 5)',
  mod.pipelinesNeedsRemining([{ id: 1, kind: 'mr', status: 'success', seconds: 9 }, { id: 2, kind: 'mr', status: 'failed', seconds: null }]),
  true,
);
checkEq(
  'pipelinesNeedsRemining: array, every entry either carries a real seconds or omits the key -> false',
  mod.pipelinesNeedsRemining([{ id: 1, kind: 'mr', status: 'success', seconds: 9 }, { id: 2, kind: 'branch', status: 'failed' }]),
  false,
);
checkEq('pipelinesNeedsRemining: empty array -> false (nothing to re-mine)', mod.pipelinesNeedsRemining([]), false);

// -- timingNeedsRemining (Task #538: widened from "timing === null" alone) --
checkEq('timingNeedsRemining: null -> true (class 25, the original check)', mod.timingNeedsRemining(null), true);
checkEq('timingNeedsRemining: undefined -> true', mod.timingNeedsRemining(undefined), true);
checkEq(
  'timingNeedsRemining: fully complete object (created/closed/stage_seconds/awaiting_answer all present) -> false',
  mod.timingNeedsRemining({ created: 'x', closed: 'y', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } }),
  false,
);
checkEq(
  'THE WIDENED CLASS: object missing ONLY "closed" (the exact shape of this project\'s own #312/#322/#323/#325/#329/#330) -> true',
  mod.timingNeedsRemining({ created: 'x', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } }),
  true,
);
checkEq(
  'timingNeedsRemining: object missing "stage_seconds" instead -> true (the rule is general, not "closed" alone)',
  mod.timingNeedsRemining({ created: 'x', closed: 'y', awaiting_answer: { parks: 0, seconds: 0 } }),
  true,
);
checkEq(
  'timingNeedsRemining: an array -> false (already schema-invalid in a way this script does not touch, mirrors pipelinesNeedsRemining)',
  mod.timingNeedsRemining([]),
  false,
);

checkEq('codeUnchanged: either side null/undefined -> false (never mistaken for "no change")', mod.codeUnchanged(null, { commits: 0 }), false);
checkEq('codeUnchanged: either side null/undefined -> false (other direction)', mod.codeUnchanged({ commits: 0 }, undefined), false);
checkEq(
  'codeUnchanged: identical objects -> true',
  mod.codeUnchanged(
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: ['tooling'], loc_unmeasured_reason: null },
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: ['tooling'], loc_unmeasured_reason: null },
  ),
  true,
);
checkEq(
  'codeUnchanged: pre-#524 stored code (loc_unmeasured_reason key ABSENT) vs freshly-mined explicit null -> true (absence reads as null)',
  mod.codeUnchanged(
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: ['tooling'] },
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: ['tooling'], loc_unmeasured_reason: null },
  ),
  true,
);
checkEq(
  'codeUnchanged: loc_added differs (the actual #524 under-count case) -> false',
  mod.codeUnchanged(
    { commits: 1, files_changed: 2, loc_added: 5, loc_removed: 0, modules: ['tooling'] },
    { commits: 1, files_changed: 2, loc_added: 47, loc_removed: 3, modules: ['tooling'], loc_unmeasured_reason: "GitLab's own GET /repository/compare marked 1 diff entry collapsed/too_large" },
  ),
  false,
);
checkEq(
  'codeUnchanged: modules array differs only in order -> false (mineCode always sorts, so an order difference is real)',
  mod.codeUnchanged(
    { commits: 1, files_changed: 2, loc_added: 5, loc_removed: 0, modules: ['a', 'b'] },
    { commits: 1, files_changed: 2, loc_added: 5, loc_removed: 0, modules: ['b', 'a'] },
  ),
  false,
);

// -- tests_added coverage (Task #525 rework round 2, reviewer-found Blocker) --
checkEq(
  'codeUnchanged: tests_added differs (73 vs absent) -> false — a tests_added-only mismatch must NOT read as unchanged',
  mod.codeUnchanged(
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 73 },
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [] },
  ),
  false,
);
checkEq(
  'codeUnchanged: tests_added identical (0 on both sides, a real meaningful zero) -> true',
  mod.codeUnchanged(
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 0 },
    { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 0 },
  ),
  true,
);
// `preserveTestsAdded` itself is GONE from this module (#528): the
// carry-forward it used to perform locally now lives at the shared layer,
// `mergePreservingOmittedKeys` in tools/lib/report-schema.cjs, generalized
// to any key `code` carries rather than hardcoded to `tests_added` by name
// — its own pure coverage lives in
// tests/mcp-gitlab-report-correct-mined-fields-carry-forward.test.sh, not
// here. This file keeps only the E2E proof (below) that the carry-forward
// still holds end-to-end through this script's own dry-run/--write paths,
// now that the call site here (`mineCodeFor`'s own caller in `processTask`)
// calls the shared function directly instead of a local copy.

// ===========================================================================
// E2E fixtures
// ===========================================================================

const PROJECT = 'kekrop-lab/fake-project';
const ENCODED_PROJECT = encodeURIComponent(PROJECT);
const ARCHITECT_TOKEN = 'architect-token-value';
const AGENT_TOKEN = 'agent-token-value';
const CODER_TOKEN = 'coder-token-value-must-never-be-sent';

function baseReport(overrides) {
  return Object.assign(
    {
      schema: 'kekrop-task-report/1',
      task: 900,
      issue: null,
      branch: 'task/900-fixture',
      mr: 42,
      route: null,
      timing: null,
      dispatches: [],
      review: null,
      qa: null,
      pipelines: null,
      code: { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 0 },
      draft: false,
    },
    overrides,
  );
}

function noteBody(report) {
  return '```json\n' + JSON.stringify(report, null, 2) + '\n```';
}

function extractReportFromBody(body) {
  const m = /```json\n([\s\S]*?)\n```/.exec(body);
  return m ? JSON.parse(m[1]) : null;
}

// One fake GitLab standing in for every endpoint this tool calls:
//   GET  /projects/:p/issues/:iid/notes
//   GET  /projects/:p/issues/:iid/notes/:noteId
//   PUT  /projects/:p/issues/:iid/notes/:noteId
//   GET  /projects/:p/issues/:iid/resource_label_events
//   GET  /projects/:p/issues/:iid
//   GET  /projects/:p/pipelines?ref=...
//   GET  /projects/:p/pipelines/:id
//   GET  /projects/:p/merge_requests/:iid/diffs     (--remine-code, mr-backed report — the REAL, non-collapsing count)
//   GET  /projects/:p/merge_requests/:iid/commits   (--remine-code, mr-backed report, commit count)
//   GET  /projects/:p/repository/compare?from=..&to=..  (--remine-code, mr-less path only — CAN still collapse)
//   GET  /projects/:p                              (--remine-code, mr-less path only)
//
// `requiredToken`, when given, makes every request whose PRIVATE-TOKEN
// header does not match it fail with 401 — this is what lets the
// credential-fallback cases below PROVE which token was actually sent,
// never merely assume it from a successful run.
function startFakeGitlab({ requiredToken, corruptVerifyOnce } = {}) {
  const state = {
    notesByTask: new Map(), // iid -> [{id, body}]
    labelEventsByTask: new Map(), // iid -> []
    issueByTask: new Map(), // iid -> {state, closed_at}
    pipelinesByRef: new Map(), // ref -> [{id, source, status}]
    pipelineDetailById: new Map(), // id -> {duration, status}
    mrDiffsByIid: new Map(), // iid -> [diffs[] entries] (GET /merge_requests/:iid/diffs — never collapses)
    mrCommitsByIid: new Map(), // iid -> [commit objects] (GET /merge_requests/:iid/commits)
    compareByFromTo: new Map(), // "from|to" -> {commits, diffs} (mr-less fallback only; CAN collapse)
    project: { default_branch: 'master' },
    putCount: 0,
    lastToken: null,
    requestLog: [], // every "METHOD pathname" this fake server ever saw, in order
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    state.requestLog.push(`${req.method} ${url.pathname}`);
    const send = (status, bodyObj, headers) => {
      const text = JSON.stringify(bodyObj);
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
      res.end(text);
    };
    const paginatedSend = (status, arr) => send(status, arr, { 'X-Next-Page': '' });

    const token = req.headers['private-token'];
    state.lastToken = token;
    if (requiredToken && token !== requiredToken) {
      send(401, { message: 'fake 401: unexpected PRIVATE-TOKEN' });
      return;
    }

    const prefix = `/api/v4/projects/${ENCODED_PROJECT}`;
    if (!url.pathname.startsWith(prefix)) {
      send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
      return;
    }
    const rest = url.pathname.slice(prefix.length);

    let m;
    if ((m = /^\/issues\/(\d+)\/notes$/.exec(rest)) && req.method === 'GET') {
      const iid = Number(m[1]);
      paginatedSend(200, state.notesByTask.get(iid) || []);
      return;
    }
    if ((m = /^\/issues\/(\d+)\/notes\/(\d+)$/.exec(rest))) {
      const iid = Number(m[1]);
      const noteId = Number(m[2]);
      const notes = state.notesByTask.get(iid) || [];
      const idx = notes.findIndex((n) => n.id === noteId);
      if (req.method === 'GET') {
        if (idx === -1) {
          send(404, { message: 'note not found' });
        } else if (state.corruptNextGetForNoteId === noteId) {
          // One-shot: the PUT that just "succeeded" actually stored the
          // right body (below), but gitlab.cjs's own post-write verify
          // GET (client.rest's "verify.refetch") is a SEPARATE request —
          // this simulates THAT specific re-fetch seeing something other
          // than what was just sent, exactly the shape byte-safety
          // verification exists to catch. Cleared after firing once so a
          // later, unrelated GET of the same note (there is none in this
          // suite, but the shape matters) is not corrupted forever.
          state.corruptNextGetForNoteId = null;
          send(200, Object.assign({}, notes[idx], { body: corruptVerifyOnce.corruptedBody }));
        } else {
          send(200, notes[idx]);
        }
        return;
      }
      if (req.method === 'PUT') {
        state.putCount += 1;
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (idx === -1) {
            send(404, { message: 'note not found' });
            return;
          }
          // The PUT itself always stores and echoes back the REAL intended
          // body — GitLab's own PUT response genuinely reflects what was
          // written. The mismatch this fixture simulates lives one request
          // later, in the verify GET (above), never in the PUT's own
          // response.
          notes[idx] = Object.assign({}, notes[idx], { body: payload.body });
          if (corruptVerifyOnce && state.putCount === corruptVerifyOnce.onPutNumber) {
            state.corruptNextGetForNoteId = noteId;
          }
          send(200, notes[idx]);
        });
        return;
      }
    }
    if ((m = /^\/issues\/(\d+)\/resource_label_events$/.exec(rest)) && req.method === 'GET') {
      const iid = Number(m[1]);
      paginatedSend(200, state.labelEventsByTask.get(iid) || []);
      return;
    }
    if ((m = /^\/issues\/(\d+)$/.exec(rest)) && req.method === 'GET') {
      const iid = Number(m[1]);
      send(200, state.issueByTask.get(iid) || { state: 'opened' });
      return;
    }
    if (rest === '/pipelines' && req.method === 'GET') {
      const ref = url.searchParams.get('ref');
      paginatedSend(200, state.pipelinesByRef.get(ref) || []);
      return;
    }
    if ((m = /^\/pipelines\/(\d+)$/.exec(rest)) && req.method === 'GET') {
      const id = Number(m[1]);
      send(200, state.pipelineDetailById.get(id) || {});
      return;
    }
    if ((m = /^\/merge_requests\/(\d+)\/diffs$/.exec(rest)) && req.method === 'GET') {
      const iid = Number(m[1]);
      if (!state.mrDiffsByIid.has(iid)) {
        send(404, { message: `no fake diffs for MR !${iid}` });
        return;
      }
      paginatedSend(200, state.mrDiffsByIid.get(iid));
      return;
    }
    if ((m = /^\/merge_requests\/(\d+)\/commits$/.exec(rest)) && req.method === 'GET') {
      const iid = Number(m[1]);
      if (!state.mrCommitsByIid.has(iid)) {
        send(404, { message: `no fake commits for MR !${iid}` });
        return;
      }
      paginatedSend(200, state.mrCommitsByIid.get(iid));
      return;
    }
    if (rest === '/repository/compare' && req.method === 'GET') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const key = `${from}|${to}`;
      if (!state.compareByFromTo.has(key)) {
        send(404, { message: `no fake compare for ${key}` });
        return;
      }
      send(200, state.compareByFromTo.get(key));
      return;
    }
    if (rest === '' && req.method === 'GET') {
      send(200, state.project);
      return;
    }
    send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, state, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

function makeSecretsDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remine-secrets-'));
  for (const [role, token] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, `${role}.pat`), token + '\n', 'utf8');
  }
  return dir;
}

function runCli(args, opts) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TARGET, ...args], opts && opts.cwd ? { cwd: opts.cwd } : {});
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

const LABEL_EVENTS_TWO_STAGES = [
  { action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' },
  { action: 'add', label: { name: 'status::ready' }, created_at: '2026-01-01T00:01:00.000Z' },
  { action: 'remove', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:01:00.000Z' },
  { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:02:00.000Z' },
  { action: 'remove', label: { name: 'status::ready' }, created_at: '2026-01-01T00:02:00.000Z' },
];

async function main() {
  // -----------------------------------------------------------------------
  // CLI usage cases — no network, no credentials touched at all.
  // -----------------------------------------------------------------------
  {
    const r = await runCli(['--help']);
    checkEq('usage: --help exits 2', r.status, 2);
    checkOk('usage: --help prints a Usage: block', /Usage:/.test(r.stderr), r.stderr);
    checkOk('usage: --help documents --secrets-dir as test-only', /secrets-dir/.test(r.stderr), r.stderr);
  }
  {
    const r = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT]);
    checkEq('usage: missing --task exits 2', r.status, 2);
    checkOk('usage: missing --task names the reason', /never sweeps/.test(r.stderr), r.stderr);
  }
  {
    const r = await runCli(['--project', PROJECT, '--task', '1']);
    checkEq('usage: missing --host exits 2', r.status, 2);
  }

  // -----------------------------------------------------------------------
  // Credential resolution — architect.pat/agent.pat ONLY, regression-proofs
  // Task #491's reverted coder.pat widening.
  // -----------------------------------------------------------------------
  {
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    fake.state.notesByTask.set(1, []);
    const secretsDir = makeSecretsDir({ architect: ARCHITECT_TOKEN });
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '1', '--secrets-dir', secretsDir]);
    checkEq('credentials: architect.pat alone -> reaches GitLab (task just has no report)', r.status, 1);
    checkOk('credentials: architect.pat alone -> the fake server actually saw the architect token', fake.state.lastToken === ARCHITECT_TOKEN, fake.state.lastToken);
    fs.rmSync(secretsDir, { recursive: true, force: true });
    await fake.close();
  }
  {
    const fake = await startFakeGitlab({ requiredToken: AGENT_TOKEN });
    fake.state.notesByTask.set(1, []);
    const secretsDir = makeSecretsDir({ agent: AGENT_TOKEN });
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '1', '--secrets-dir', secretsDir]);
    checkEq('credentials: agent.pat alone (architect.pat absent) -> falls back and reaches GitLab', r.status, 1);
    checkOk('credentials: agent.pat fallback -> the fake server actually saw the agent token', fake.state.lastToken === AGENT_TOKEN, fake.state.lastToken);
    fs.rmSync(secretsDir, { recursive: true, force: true });
    await fake.close();
  }
  {
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const secretsDir = makeSecretsDir({ coder: CODER_TOKEN });
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '1', '--secrets-dir', secretsDir]);
    checkEq('credentials: coder.pat ONLY (no architect/agent) -> refuses outright', r.status, 1);
    checkOk('credentials: refusal names both roles it tried', /architect/.test(r.stderr) && /agent/.test(r.stderr), r.stderr);
    checkOk('credentials: refusal cites the reverted-widening reason', /reverted as a defect/.test(r.stderr), r.stderr);
    checkOk('credentials: the fake server was NEVER reached at all (no token seen)', fake.state.lastToken === null, String(fake.state.lastToken));
    fs.rmSync(secretsDir, { recursive: true, force: true });
    await fake.close();
  }
  {
    // The regression case Task #493's rework instruction names explicitly:
    // a coder.pat sitting in the SAME secretsDir as a valid architect.pat
    // must never be the one actually sent — proven, not merely asserted, by
    // requiring the architect token at the fake server and giving the coder
    // token a value that would 401 if it were ever tried.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    fake.state.notesByTask.set(1, []);
    const secretsDir = makeSecretsDir({ coder: CODER_TOKEN, architect: ARCHITECT_TOKEN });
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '1', '--secrets-dir', secretsDir]);
    checkEq('credentials: coder.pat + architect.pat together -> architect.pat wins, run reaches GitLab', r.status, 1);
    checkOk('credentials: coder.pat + architect.pat together -> the fake server saw ONLY the architect token, never coder\'s', fake.state.lastToken === ARCHITECT_TOKEN, fake.state.lastToken);
    fs.rmSync(secretsDir, { recursive: true, force: true });
    await fake.close();
  }

  // -----------------------------------------------------------------------
  // Mining / detection — dry-run, against a real (fake) GitLab surface.
  // -----------------------------------------------------------------------
  const secretsDir = makeSecretsDir({ architect: ARCHITECT_TOKEN });

  {
    // All three candidate fields null; two of the four pipelines have a
    // real duration and two do not (honest-limit case #1: those two stay
    // WITHOUT a "seconds" key, never a fabricated 0/average).
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 10 });
    fake.state.notesByTask.set(10, [{ id: 1, body: noteBody(report) }]);
    fake.state.labelEventsByTask.set(10, LABEL_EVENTS_TWO_STAGES);
    fake.state.issueByTask.set(10, { state: 'closed', closed_at: '2026-01-01T00:05:00.000Z' });
    fake.state.pipelinesByRef.set('task/900-fixture', [
      { id: 101, source: 'merge_request_event' },
      { id: 102, source: 'push' },
    ]);
    fake.state.pipelineDetailById.set(101, { status: 'success', duration: 42 });
    fake.state.pipelineDetailById.set(102, { status: 'failed', duration: null });

    const outFile = path.join(WORK_DIR, 'out-10.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '10', '--secrets-dir', secretsDir, '--out', outFile]);
    checkEq('dry-run: clean run over one fully-null task exits 0', r.status, 0);
    checkEq('dry-run: never PUTs anything (dry-run is the default)', fake.state.putCount, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('dry-run: route mined', results[0].fields.route, ['backlog', 'ready', 'impl']);
    checkEq('dry-run: timing.created mined', results[0].fields.timing.created, '2026-01-01T00:00:00.000Z');
    checkEq('dry-run: pipelines[].seconds present where duration is a number', results[0].fields.pipelines.find((p) => p.id === 101).seconds, 42);
    checkOk(
      'HONEST LIMIT 1: pipelines[].seconds ABSENT (never fabricated) where duration is null',
      !Object.prototype.hasOwnProperty.call(results[0].fields.pipelines.find((p) => p.id === 102), 'seconds'),
      JSON.stringify(results[0].fields.pipelines),
    );
    checkEq('dry-run: candidate merged report validates against the finalized schema', results[0].valid, true);
    checkEq('dry-run: result carries wrote:false', results[0].wrote, false);
    await fake.close();
  }

  {
    // HONEST LIMIT 2: branch is not a real git ref (the #474 shape) ->
    // GET /pipelines?ref=<placeholder> genuinely returns nothing -> an
    // honest EMPTY array, never a guess.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 11, branch: 'none — data repair, no code branch', route: ['backlog'], timing: { created: 'x', closed: 'y', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } } });
    fake.state.notesByTask.set(11, [{ id: 1, body: noteBody(report) }]);
    // No entry in pipelinesByRef for this placeholder ref at all -> the
    // fake server's own default (empty array) is exactly what a real
    // GitLab instance would answer for a ref that does not exist.

    const outFile = path.join(WORK_DIR, 'out-11.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '11', '--secrets-dir', secretsDir, '--out', outFile]);
    checkEq('honest-limit 2: clean run exits 0', r.status, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('HONEST LIMIT 2: pipelines mines to an empty array, not an error, not a guess', results[0].fields.pipelines, []);
    checkEq('honest-limit 2: the empty-pipelines candidate still validates', results[0].valid, true);
    await fake.close();
  }

  {
    // Task #538: the WIDENED timing detect, end to end — the exact shape
    // this project's own #312/#322/#323/#325/#329/#330 carry: `timing` is
    // non-null, `created`/`stage_seconds`/`awaiting_answer` all present,
    // `closed` absent (finalized before Task #478 ever mined it). route
    // and pipelines are already complete on this fixture, so a timing-only
    // result here proves the widened check fires for THIS field alone,
    // never accidentally re-mining a sibling field that was already fine.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({
      task: 16,
      route: ['backlog', 'ready', 'impl'],
      timing: { created: 'x', stage_seconds: { backlog: 1 }, awaiting_answer: { parks: 0, seconds: 0 } },
      pipelines: [{ id: 1, kind: 'mr', status: 'success', seconds: 5 }],
    });
    fake.state.notesByTask.set(16, [{ id: 1, body: noteBody(report) }]);
    fake.state.labelEventsByTask.set(16, LABEL_EVENTS_TWO_STAGES);
    fake.state.issueByTask.set(16, { state: 'closed', closed_at: '2026-01-01T00:05:00.000Z' });

    const outFile = path.join(WORK_DIR, 'out-16.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '16', '--secrets-dir', secretsDir, '--out', outFile]);
    checkEq('widened timing detect: clean run exits 0', r.status, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('widened timing detect: ONLY timing was re-mined — route left untouched', Object.keys(results[0].fields), ['timing']);
    checkEq('widened timing detect: timing.created freshly mined from resource_label_events', results[0].fields.timing.created, '2026-01-01T00:00:00.000Z');
    checkEq('widened timing detect: timing.closed recovered from the item\'s own closed_at (this is the actual repair)', results[0].fields.timing.closed, '2026-01-01T00:05:00.000Z');
    checkEq('widened timing detect: nothing was skipped as unminable', results[0].skipped, []);
    checkEq('widened timing detect: the re-mined candidate still validates against the finalized schema', results[0].valid, true);
    await fake.close();
  }

  // -----------------------------------------------------------------------
  // --remine-code (Task #525) — the #524 loc_added/loc_removed under-count
  // repair. Opt-in only: candidate route/timing/pipelines are already
  // complete on every report below, so ANY mining that happens here is
  // provably the code path, never one of the others riding along.
  // -----------------------------------------------------------------------
  const COMPLETE_ROUTE = ['backlog', 'ready'];
  const COMPLETE_TIMING = { created: 'x', closed: 'y', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } };
  const UNDER_COUNTED_CODE = {
    commits: 1,
    files_changed: 2,
    loc_added: 5,
    loc_removed: 0,
    modules: ['tooling'],
    // A deliberately authored fact (REP-CLOSE-2's assertedFields escape hatch),
    // present on this fixture specifically so every test using
    // UNDER_COUNTED_CODE also proves it survives a --remine-code write —
    // Task #525 rework round 2's reviewer-found Blocker (mineCode itself
    // never produces this key; the whole-object corrections[] replace used
    // to silently drop it).
    tests_added: 73,
    loc_unmeasured_reason:
      "GitLab's own GET /repository/compare marked 1 diff entry collapsed/too_large (empty diff body sent, " +
      'real content omitted server-side — never a genuinely empty change): tooling/x.cjs.',
  };

  {
    // --remine-code ABSENT: even a report carrying a live loc_unmeasured_reason
    // is left completely untouched — code is not even inspected.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 30, route: COMPLETE_ROUTE, timing: COMPLETE_TIMING, pipelines: [], code: UNDER_COUNTED_CODE });
    fake.state.notesByTask.set(30, [{ id: 1, body: noteBody(report) }]);

    const outFile = path.join(WORK_DIR, 'out-30.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '30', '--secrets-dir', secretsDir, '--out', outFile]);
    checkEq('remine-code absent: clean run exits 0', r.status, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('remine-code absent: reported as nothingToDo — code never inspected without the flag', results[0].nothingToDo, true);
    checkEq('remine-code absent: code never even named in skipped', results[0].skipped, []);
    await fake.close();
  }

  {
    // --remine-code given, report carries an mr: mine against the MR's own
    // /diffs+/commits (Task #525 rework — the REAL, non-collapsing count,
    // NEVER /repository/compare for this path any more).
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 31, route: COMPLETE_ROUTE, timing: COMPLETE_TIMING, pipelines: [], code: UNDER_COUNTED_CODE, mr: 42 });
    fake.state.notesByTask.set(31, [{ id: 1, body: noteBody(report) }]);
    fake.state.mrCommitsByIid.set(42, [{ id: 'bbb' }]);
    fake.state.mrDiffsByIid.set(42, [
      { new_path: 'tooling/x.cjs', old_path: 'tooling/x.cjs', diff: '--- a\n+++ b\n+line1\n+line2\n-oldline\n', collapsed: false, too_large: false },
    ]);

    const outFile = path.join(WORK_DIR, 'out-31.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '31', '--secrets-dir', secretsDir, '--remine-code', '--out', outFile]);
    checkEq('remine-code (mr path): clean run exits 0', r.status, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('remine-code (mr path): re-mined code no longer under-counts', results[0].fields.code, {
      commits: 1,
      files_changed: 1,
      loc_added: 2,
      loc_removed: 1,
      modules: ['tooling'],
      loc_unmeasured_reason: null,
      tests_added: 73,
    });
    checkEq(
      'THE TEST THAT FAILS WITHOUT THE FIX: tests_added survives a --remine-code run (mineCode itself never ' +
        'produces this key — mergePreservingOmittedKeys, tools/lib/report-schema.cjs, carries the stored value forward)',
      results[0].fields.code.tests_added,
      73,
    );
    checkEq('remine-code (mr path): candidate still validates', results[0].valid, true);
    checkOk(
      'remine-code (mr path): NEVER calls /repository/compare — only /diffs+/commits (Task #525 rework)',
      !fake.state.requestLog.some((l) => l.includes('/repository/compare')),
      fake.state.requestLog,
    );
    await fake.close();
  }

  {
    // --remine-code given, report carries NO mr: fall back to
    // default_branch-vs-branch, exactly as mineReportFields itself would
    // for an outcome-without-diff-less report.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 32, route: COMPLETE_ROUTE, timing: COMPLETE_TIMING, pipelines: [], code: UNDER_COUNTED_CODE, mr: null });
    fake.state.notesByTask.set(32, [{ id: 1, body: noteBody(report) }]);
    // fake.state.project.default_branch defaults to 'master' already.
    fake.state.compareByFromTo.set('master|task/900-fixture', {
      commits: [{ id: 'ccc' }],
      diffs: [{ new_path: 'core/x.md', old_path: 'core/x.md', diff: '--- a\n+++ b\n+one\n', collapsed: false, too_large: false }],
    });

    const outFile = path.join(WORK_DIR, 'out-32.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '32', '--secrets-dir', secretsDir, '--remine-code', '--out', outFile]);
    checkEq('remine-code (mr-less branch-compare path): clean run exits 0', r.status, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('remine-code (mr-less path): mined against default_branch, not the MR', results[0].fields.code.loc_added, 1);
    checkEq('remine-code (mr-less path): loc_unmeasured_reason cleared', results[0].fields.code.loc_unmeasured_reason, null);
    await fake.close();
  }

  {
    // --remine-code given, the MR's own /diffs+/commits genuinely 404
    // (neither fixture entry set for this iid): refused by name
    // (code-diff-unreadable), never silently recorded as a corrected value.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 33, route: COMPLETE_ROUTE, timing: COMPLETE_TIMING, pipelines: [], code: UNDER_COUNTED_CODE, mr: 43 });
    fake.state.notesByTask.set(33, [{ id: 1, body: noteBody(report) }]);
    // Deliberately no fake.state.mrDiffsByIid/mrCommitsByIid entry for 43.

    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '33', '--secrets-dir', secretsDir, '--remine-code']);
    checkEq('remine-code (unreadable diff): refused (exit 1)', r.status, 1);
    checkOk('remine-code (unreadable diff): reason names code-diff-unreadable', /code-diff-unreadable/.test(r.stderr), r.stderr);
    await fake.close();
  }

  {
    // --remine-code given, but the report was NEVER actually under-counted
    // (a pre-#524 report whose own diffs[] were never collapsed/too_large):
    // still fetched and compared (no pre-check skips the fetch), but the
    // freshly-mined value matches the stored one exactly -> skipped by name,
    // never written as a no-op "correction".
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const alreadyAccurateCode = { commits: 1, files_changed: 1, loc_added: 2, loc_removed: 1, modules: ['tooling'] };
    const report = baseReport({ task: 35, route: COMPLETE_ROUTE, timing: COMPLETE_TIMING, pipelines: [], code: alreadyAccurateCode, mr: 44 });
    fake.state.notesByTask.set(35, [{ id: 1, body: noteBody(report) }]);
    fake.state.mrCommitsByIid.set(44, [{ id: 'ddd' }]);
    fake.state.mrDiffsByIid.set(44, [
      { new_path: 'tooling/x.cjs', old_path: 'tooling/x.cjs', diff: '--- a\n+++ b\n+line1\n+line2\n-oldline\n', collapsed: false, too_large: false },
    ]);

    const outFile = path.join(WORK_DIR, 'out-35.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '35', '--secrets-dir', secretsDir, '--remine-code', '--out', outFile]);
    checkEq('remine-code (already accurate): clean run exits 0', r.status, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('remine-code (already accurate): reported as nothingToDo', results[0].nothingToDo, true);
    checkEq('remine-code (already accurate): code named in skipped, never a written correction', results[0].skipped[0].field, 'code');
    checkOk('remine-code (already accurate): reason names the real cause', /matches the stored value/.test(results[0].skipped[0].reason), results[0].skipped[0].reason);
    await fake.close();
  }

  {
    // --write with --remine-code: the correction is actually persisted, and
    // the log/corrections[] entry cites the code-specific reason (the
    // diffs[]/collapsed-too_large explanation), distinct from the ordinary
    // mined-field reason.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 34, route: COMPLETE_ROUTE, timing: COMPLETE_TIMING, pipelines: [], code: UNDER_COUNTED_CODE, mr: 42 });
    fake.state.notesByTask.set(34, [{ id: 9, body: noteBody(report) }]);
    fake.state.mrCommitsByIid.set(42, [{ id: 'bbb' }]);
    fake.state.mrDiffsByIid.set(42, [
      { new_path: 'tooling/x.cjs', old_path: 'tooling/x.cjs', diff: '--- a\n+++ b\n+line1\n+line2\n-oldline\n', collapsed: false, too_large: false },
    ]);

    const outFile = path.join(WORK_DIR, 'out-write-34.json');
    const logFile = path.join(WORK_DIR, 'log-write-34.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '34', '--secrets-dir', secretsDir, '--remine-code', '--write', '--out', outFile, '--log', logFile]);
    checkEq('remine-code --write: succeeds (exit 0)', r.status, 0);
    checkEq('remine-code --write: exactly one PUT was made', fake.state.putCount, 1);
    const persisted = extractReportFromBody(fake.state.notesByTask.get(34)[0].body);
    checkEq('remine-code --write: the stored report no longer under-counts', persisted.code.loc_added, 2);
    checkEq('remine-code --write: loc_unmeasured_reason cleared on the stored report', persisted.code.loc_unmeasured_reason, null);
    checkEq(
      'remine-code --write: tests_added:73 survives the live persisted document too, not just the in-memory result',
      persisted.code.tests_added,
      73,
    );
    checkOk(
      'remine-code --write: the correction entry cites the code-specific reason',
      /loc_added.*loc_removed.*under-count/.test(persisted.corrections[persisted.corrections.length - 1].reason),
      persisted.corrections,
    );
    checkOk(
      'remine-code --write: the correction entry carries no project-specific iid',
      !/#\d+/.test(persisted.corrections[persisted.corrections.length - 1].reason),
      persisted.corrections,
    );
    const log = JSON.parse(fs.readFileSync(logFile, 'utf8'));
    checkOk(
      'remine-code --write: the durable log also cites the code-specific reason',
      /loc_added.*loc_removed.*under-count/.test(log[log.length - 1].reason),
      log,
    );
    await fake.close();
  }

  {
    // Nothing to re-mine at all — every candidate field is already present
    // and complete.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({
      task: 12,
      route: ['backlog', 'ready'],
      timing: { created: 'x', closed: 'y', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } },
      pipelines: [{ id: 1, kind: 'mr', status: 'success', seconds: 5 }],
    });
    fake.state.notesByTask.set(12, [{ id: 1, body: noteBody(report) }]);

    const outFile = path.join(WORK_DIR, 'out-12.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '12', '--secrets-dir', secretsDir, '--out', outFile]);
    checkEq('nothing-to-do: clean run exits 0', r.status, 0);
    checkEq('nothing-to-do: never PUTs anything', fake.state.putCount, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('nothing-to-do: reported as nothingToDo', results[0].nothingToDo, true);
    await fake.close();
  }

  {
    // route genuinely unminable (no status:: event at all) while pipelines
    // and timing are already complete -> the WHOLE task is nothingToDo,
    // with route named as skipped and WHY, never silently dropped.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({
      task: 13,
      route: null,
      timing: { created: 'x', closed: 'y', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } },
      pipelines: [{ id: 1, kind: 'mr', status: 'success', seconds: 5 }],
    });
    fake.state.notesByTask.set(13, [{ id: 1, body: noteBody(report) }]);
    fake.state.labelEventsByTask.set(13, []); // genuinely empty — nothing to mine route from

    const outFile = path.join(WORK_DIR, 'out-13.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '13', '--secrets-dir', secretsDir, '--out', outFile]);
    checkEq('genuinely-unminable route: clean run exits 0 (never a fatal error)', r.status, 0);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('genuinely-unminable route: reported as nothingToDo (nothing survived)', results[0].nothingToDo, true);
    checkEq('genuinely-unminable route: route named in skipped, with a reason', results[0].skipped[0].field, 'route');
    checkOk('genuinely-unminable route: reason names the real cause', /resource_label_events/.test(results[0].skipped[0].reason), results[0].skipped[0].reason);
    await fake.close();
  }

  {
    // A draft report is refused outright, by name, never silently corrected.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 14, draft: true });
    fake.state.notesByTask.set(14, [{ id: 1, body: noteBody(report) }]);

    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '14', '--secrets-dir', secretsDir]);
    checkEq('draft report: refused (exit 1)', r.status, 1);
    checkOk('draft report: reason names "draft"', /draft/.test(r.stderr), r.stderr);
    await fake.close();
  }

  {
    // No report note at all.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    fake.state.notesByTask.set(15, []);

    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '15', '--secrets-dir', secretsDir]);
    checkEq('no report note: refused (exit 1)', r.status, 1);
    checkOk('no report note: reason names the missing report', /no kekrop-task-report\/1 note/.test(r.stderr), r.stderr);
    await fake.close();
  }

  // -----------------------------------------------------------------------
  // --write: the real persist path (applyMinedFieldsCorrection +
  // persistReport, the SAME functions report_correct_mined_fields.cjs's own
  // handler calls) — success, then a hard stop on a write-verify mismatch.
  // -----------------------------------------------------------------------
  {
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    const report = baseReport({ task: 20 });
    fake.state.notesByTask.set(20, [{ id: 7, body: noteBody(report) }]);
    fake.state.labelEventsByTask.set(20, LABEL_EVENTS_TWO_STAGES);
    fake.state.issueByTask.set(20, { state: 'closed', closed_at: '2026-01-01T00:05:00.000Z' });
    fake.state.pipelinesByRef.set('task/900-fixture', []);

    const outFile = path.join(WORK_DIR, 'out-write-20.json');
    const logFile = path.join(WORK_DIR, 'log-write-20.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '20', '--secrets-dir', secretsDir, '--write', '--out', outFile, '--log', logFile]);
    checkEq('write: succeeds (exit 0)', r.status, 0);
    checkEq('write: exactly one PUT was made', fake.state.putCount, 1);

    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('write: result records wrote:true', results[0].wrote, true);

    const persisted = extractReportFromBody(fake.state.notesByTask.get(20)[0].body);
    checkEq('write: the note actually stored on the fake server now carries the mined route', persisted.route, ['backlog', 'ready', 'impl']);
    checkOk('write: corrections[] was appended', Array.isArray(persisted.corrections) && persisted.corrections.length === 1, JSON.stringify(persisted.corrections));
    checkEq('write: the correction entry records the superseded (null) route', persisted.corrections[0].fields.route.from, null);
    checkEq('write: the correction entry records the new route', persisted.corrections[0].fields.route.to, ['backlog', 'ready', 'impl']);

    const log = JSON.parse(fs.readFileSync(logFile, 'utf8'));
    checkEq('write: the durable log recorded exactly the one write', log.length, 1);
    checkEq('write: the log entry names the right task/note', [log[0].iid, log[0].noteId], [20, 7]);
    await fake.close();
  }

  {
    // Two tasks in one invocation; the FIRST write's verify GET is
    // deliberately corrupted (simulating a mismatch) -> HARD STOP, the
    // second task must never be touched at all.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN, corruptVerifyOnce: { onPutNumber: 1, corruptedBody: 'not the body we sent' } });
    const reportA = baseReport({ task: 21 });
    const reportB = baseReport({ task: 22 });
    fake.state.notesByTask.set(21, [{ id: 1, body: noteBody(reportA) }]);
    fake.state.notesByTask.set(22, [{ id: 2, body: noteBody(reportB) }]);
    for (const iid of [21, 22]) {
      fake.state.labelEventsByTask.set(iid, LABEL_EVENTS_TWO_STAGES);
      fake.state.issueByTask.set(iid, { state: 'closed', closed_at: '2026-01-01T00:05:00.000Z' });
      fake.state.pipelinesByRef.set('task/900-fixture', []);
    }

    const outFile = path.join(WORK_DIR, 'out-hardstop.json');
    const logFile = path.join(WORK_DIR, 'log-hardstop.json');
    const r = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--task', '21', '--task', '22', '--secrets-dir', secretsDir, '--write', '--out', outFile, '--log', logFile]);
    checkEq('write hard-stop: exits non-zero', r.status, 1);
    checkOk('write hard-stop: stderr names a hard stop', /HARD STOP/.test(r.stderr), r.stderr);
    checkEq('write hard-stop: exactly one PUT attempted (task 22 never touched)', fake.state.putCount, 1);
    const results = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    checkEq('write hard-stop: only task 21\'s result is recorded — the loop stopped before task 22', results.length, 1);
    checkEq('write hard-stop: task 21 itself is reported as failed', results[0].ok, false);
    // The log was still flushed BEFORE the mismatched write was even
    // attempted (report-schema-normalize.cjs's own "log is the safety net"
    // discipline) — the planned correction is on disk even though the
    // write itself did not verify clean.
    const log = JSON.parse(fs.readFileSync(logFile, 'utf8'));
    checkEq('write hard-stop: the log still recorded the attempted correction', log.length, 1);
    await fake.close();
  }

  {
    // Default --out/--log location (Task #532): a plain invocation run
    // with the repository ROOT as cwd — the exact shape this script's own
    // Usage block documents (`node tooling/remine-report-fields.cjs ...`)
    // — must NOT write remine-report-fields.out.json/.log.json into the
    // working tree any more; both must land in a fresh directory outside
    // it (core/field-notes.md §13, Task #529). Proven against the REAL CLI
    // entry point spawned as a subprocess (never against the internal
    // default-resolution helper in isolation), on a --write run so BOTH
    // defaults are actually exercised, not merely --out's.
    const fake = await startFakeGitlab({ requiredToken: ARCHITECT_TOKEN });
    // route/timing/pipelines all null on this fixture — the SAME shape
    // task 20's own --write success case above uses — so this run
    // actually performs a write, exercising --log's own default too, not
    // merely --out's (a nothingToDo run never touches --log at all).
    const report = baseReport({ task: 36 });
    fake.state.notesByTask.set(36, [{ id: 7, body: noteBody(report) }]);
    fake.state.labelEventsByTask.set(36, LABEL_EVENTS_TWO_STAGES);
    fake.state.issueByTask.set(36, { state: 'closed', closed_at: '2026-01-01T00:05:00.000Z' });
    fake.state.pipelinesByRef.set('task/900-fixture', []);

    const legacyOut = path.join(REPO_ROOT, 'remine-report-fields.out.json');
    const legacyLog = path.join(REPO_ROOT, 'remine-report-fields.log.json');
    try { fs.unlinkSync(legacyOut); } catch (e) { /* fine — it shouldn't exist */ }
    try { fs.unlinkSync(legacyLog); } catch (e) { /* fine — it shouldn't exist */ }

    const r = await runCli(
      ['--host', fake.baseUrl, '--project', PROJECT, '--task', '36', '--secrets-dir', secretsDir, '--write'],
      { cwd: REPO_ROOT },
    );
    checkEq('default --out/--log: --write run exits 0', r.status, 0);
    checkEq('default --out/--log: exactly one PUT was made', fake.state.putCount, 1);
    checkOk(
      'default --out/--log: does NOT write the old repo-root-relative remine-report-fields.out.json (Task #532)',
      !fs.existsSync(legacyOut),
      legacyOut,
    );
    checkOk(
      'default --out/--log: does NOT write the old repo-root-relative remine-report-fields.log.json (Task #532)',
      !fs.existsSync(legacyLog),
      legacyLog,
    );
    const outMatch = /out=(.+)$/m.exec(r.stdout);
    checkOk('default --out/--log: stdout names the actual --out path used', Boolean(outMatch), r.stdout);
    if (outMatch) {
      const wroteOut = outMatch[1].trim();
      checkOk('default --out/--log: the reported --out path actually exists', fs.existsSync(wroteOut), wroteOut);
      checkOk(
        'default --out/--log: the reported --out path is OUTSIDE the repository working tree',
        !isInside(REPO_ROOT, wroteOut),
        wroteOut,
      );
      // Same scratch directory serves --log too (see scratchDir()'s own
      // header in the target script) — proven directly, not merely assumed.
      const wroteLog = path.join(path.dirname(wroteOut), 'remine-report-fields.log.json');
      checkOk('default --out/--log: the sibling default --log path also exists (shared scratch dir)', fs.existsSync(wroteLog), wroteLog);
      checkOk(
        'default --out/--log: the sibling default --log path is also OUTSIDE the repository working tree',
        !isInside(REPO_ROOT, wroteLog),
        wroteLog,
      );
      try { fs.rmSync(path.dirname(wroteOut), { recursive: true, force: true }); } catch (e) { /* best-effort */ }
    }
    await fake.close();
  }

  fs.rmSync(secretsDir, { recursive: true, force: true });

  if (FAIL_COUNT > 0) {
    console.error(FAILURES.join('\n\n'));
    console.error(`\n${FAIL_COUNT} failure(s).`);
    process.exit(1);
  }
  console.log(
    'OK: all remine-report-fields.cjs table-driven cases passed (pipelinesNeedsRemining/codeUnchanged + CLI usage + ' +
      'architect.pat/agent.pat-only credential resolution incl. the coder.pat-must-never-be-tried regression + ' +
      'dry-run mining incl. both honest-limit cases (unmeasured pipeline duration stays keyless, a ' +
      'not-a-real-ref branch mines an empty pipelines list) + nothing-to-do/genuinely-unminable/draft/missing-report ' +
      'refusals + --write success with corrections[]/log + --write hard-stop on a verify mismatch + ' +
      '--remine-code (Task #525): opt-in-only, always-fetch-and-compare (never a stored-field pre-check), ' +
      "MR /diffs+/commits path (the REAL, non-collapsing count), mr-less branch-compare fallback, " +
      'already-accurate skip, code-diff-unreadable refusal, and --write persisting the #525-cited correction)',
  );
}

main().catch((e) => {
  console.error('FATAL:', e && e.stack ? e.stack : e);
  process.exit(1);
});
RUNEOF

node "$WORK_DIR/run.cjs" "$TARGET" "$WORK_DIR"
