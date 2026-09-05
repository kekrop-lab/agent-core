#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/fix-pipeline-kind-and-code.cjs's own PURE
# detection functions (agent-core Task #508, Issue #480's residual) — no
# network, no GitLab call, no token. Exercises exactly the two triggers this
# script's CLI auto-detects a report as needing re-mining for:
# pipelinesNeedsRemining (null pipelines, a null seconds on any entry, OR an
# out-of-enum kind on any entry — the widened trigger over
# remine-report-fields.cjs's own narrower "seconds only" one) and
# codeNeedsRemining (null code, or a null code.files_changed).
#
# ALSO (Task #533) a CLI E2E case proving the default --out/--log location:
# a plain invocation (no --out/--log) run with the repository ROOT as cwd
# must NOT write fix-pipeline-kind-and-code.out.json/.log.json into the
# working tree any more — both must land in a fresh directory outside it
# (core/field-notes.md §13, Task #529). Proven against the REAL CLI entry
# point, spawned as a subprocess, on a --write run so BOTH defaults are
# actually exercised — the same idiom tests/mcp-gitlab-apply-token-split-averages.test.sh
# already uses for its own identical --out/--log pair (Task #532).
#
# Same shape and spirit as tests/apply-token-split-averages.test.sh:
# deliberately at the repository ROOT, outside every vendored layer; runs
# against the WORKING TREE copy of the script, never a vendored one.
#
# Usage: sh tests/fix-pipeline-kind-and-code.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/fix-pipeline-kind-and-code.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/fix-pipeline-kind-and-code-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'EOF'
const script = process.argv[2];
const mod = require(script);

let failCount = 0;
const failures = [];

function assertTrue(label, actual) {
  if (actual !== true) {
    failCount++;
    failures.push(`FAIL [${label}]: expected true, got ${JSON.stringify(actual)}`);
  }
}
function assertFalse(label, actual) {
  if (actual !== false) {
    failCount++;
    failures.push(`FAIL [${label}]: expected false, got ${JSON.stringify(actual)}`);
  }
}

// --- pipelinesNeedsRemining ---
assertTrue('pipelines/null', mod.pipelinesNeedsRemining(null));
assertTrue('pipelines/undefined', mod.pipelinesNeedsRemining(undefined));
assertFalse('pipelines/not-an-array', mod.pipelinesNeedsRemining('not-an-array'));
assertFalse('pipelines/empty-array', mod.pipelinesNeedsRemining([]));
assertFalse('pipelines/clean-mr-and-branch', mod.pipelinesNeedsRemining([
  { id: 1, kind: 'mr', status: 'success', seconds: 10 },
  { id: 2, kind: 'branch', status: 'success', seconds: 20 },
]));
assertTrue('pipelines/null-seconds', mod.pipelinesNeedsRemining([
  { id: 1, kind: 'mr', status: 'success', seconds: null },
]));
assertTrue('pipelines/out-of-enum-kind-default-branch', mod.pipelinesNeedsRemining([
  { id: 1, kind: 'default-branch', status: 'success', seconds: 10 },
]));
assertTrue('pipelines/out-of-enum-kind-tag', mod.pipelinesNeedsRemining([
  { id: 1, kind: 'tag', status: 'success', seconds: 10 },
]));
assertTrue('pipelines/out-of-enum-kind-dashboard', mod.pipelinesNeedsRemining([
  { id: 1, kind: 'dashboard', status: 'success', seconds: 10 },
]));
assertTrue('pipelines/out-of-enum-kind-pages-rebuild', mod.pipelinesNeedsRemining([
  { id: 1, kind: 'pages-rebuild', status: 'success', seconds: 10 },
]));
assertTrue('pipelines/mixed-one-bad-one-good', mod.pipelinesNeedsRemining([
  { id: 1, kind: 'mr', status: 'success', seconds: 10 },
  { id: 2, kind: 'tag', status: 'success', seconds: 10 },
]));
assertFalse('pipelines/entry-with-no-kind-key-untouched', mod.pipelinesNeedsRemining([
  { id: 1, status: 'success', seconds: 10 },
]));

// --- codeNeedsRemining ---
assertTrue('code/null', mod.codeNeedsRemining(null));
assertTrue('code/undefined', mod.codeNeedsRemining(undefined));
assertFalse('code/not-an-object', mod.codeNeedsRemining('not-an-object'));
assertFalse('code/clean', mod.codeNeedsRemining({ commits: 4, files_changed: 11, loc_added: 100, loc_removed: 5, modules: ['a'] }));
assertTrue('code/files_changed-null', mod.codeNeedsRemining({ commits: 4, files_changed: null, loc_added: 100, loc_removed: 5, modules: ['a'] }));
assertFalse('code/no-files_changed-key', mod.codeNeedsRemining({ commits: 4 }));
assertFalse('code/zero-files_changed-is-real-data', mod.codeNeedsRemining({ commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [] }));

// ===========================================================================
// CLI E2E — the default --out/--log location (Task #533). A plain
// invocation (no --out/--log) run with the repository ROOT as cwd — the
// exact shape this script's own Usage block documents (`node
// tooling/fix-pipeline-kind-and-code.cjs ...`) — must NOT write
// fix-pipeline-kind-and-code.out.json/.log.json into the working tree any
// more; both must land in a fresh directory outside it
// (core/field-notes.md §13, Task #529). Proven against the REAL CLI entry
// point spawned as a subprocess, on a --write run so BOTH defaults are
// actually exercised.
//
// A minimal local http fixture stands in for the GitLab REST surface this
// run needs. `branch: null, mr: null` (a decision-only Task, #517's own
// shape) is deliberately chosen for the fixture report so
// mineReportFields() never reaches the pipelines-list/diff-compare
// endpoints at all (both take the `branch ? ... : mine*(null-ish)` no-op
// path this file's own report-mining.cjs already documents) — the ONLY
// two endpoints this run actually needs are resource_label_events and the
// issue GET, plus the note list/GET/PUT triplet every write already goes
// through. This keeps the fixture focused on what Task #533 is actually
// proving (the --out/--log default) rather than re-testing report-mining's
// own live-endpoint plumbing a second time.
// ===========================================================================

const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

const REPO_ROOT = path.resolve(path.dirname(script), '..');
const PROJECT = 'kekrop-lab/fake-project';
const ARCHITECT_TOKEN = 'architect-token-value';

function makeSecretsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-pipeline-secrets-'));
  fs.writeFileSync(path.join(dir, 'architect.pat'), ARCHITECT_TOKEN + '\n', 'utf8');
  return dir;
}

function reportBody(report) {
  return '```json\n' + JSON.stringify(report, null, 2) + '\n```';
}

function startFakeGitlab(state) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const send = (status, bodyObj, headers) => {
        const text = JSON.stringify(bodyObj);
        res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
        res.end(text);
      };
      const paginatedSend = (status, arr) => send(status, arr, { 'X-Next-Page': '' });

      if (req.headers['private-token'] !== ARCHITECT_TOKEN) {
        send(401, { message: 'fake 401: unexpected PRIVATE-TOKEN' });
        return;
      }

      const prefix = `/api/v4/projects/${encodeURIComponent(PROJECT)}`;
      if (!url.pathname.startsWith(prefix)) {
        send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
        return;
      }
      const rest = url.pathname.slice(prefix.length);

      let m;
      if (rest === `/issues/${state.iid}/resource_label_events` && req.method === 'GET') {
        paginatedSend(200, []);
        return;
      }
      if (rest === `/issues/${state.iid}` && req.method === 'GET') {
        send(200, { iid: state.iid, state: 'closed', closed_at: '2026-01-02T00:00:00.000Z' });
        return;
      }
      if (rest === `/issues/${state.iid}/notes` && req.method === 'GET') {
        paginatedSend(200, state.notes);
        return;
      }
      if ((m = new RegExp(`^/issues/${state.iid}/notes/(\\d+)$`).exec(rest))) {
        const noteId = Number(m[1]);
        const idx = state.notes.findIndex((n) => n.id === noteId);
        if (req.method === 'GET') {
          if (idx === -1) send(404, { message: 'note not found' });
          else send(200, state.notes[idx]);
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
            state.notes[idx] = Object.assign({}, state.notes[idx], { body: payload.body });
            send(200, state.notes[idx]);
          });
          return;
        }
      }
      send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

function runCli(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

// True when `child` resolves to a path strictly INSIDE `parent`.
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function e2eDefaultOutLog() {
  const TASK_IID = 950;
  // branch: null, mr: null (decision-only Task, #517's own shape) --
  // pipelines/code re-mining never reaches a live pipelines/diff endpoint,
  // see this section's own header above. pipelines: null and
  // code.files_changed: null both trigger re-mining, so the --write pass
  // below genuinely persists a correction (exercising --log, not merely
  // --out).
  const report = {
    schema: 'kekrop-task-report/1',
    task: TASK_IID,
    issue: null,
    branch: null,
    mr: null,
    route: ['status::impl'],
    timing: {
      created: '2026-01-01T00:00:00.000Z',
      closed: '2026-01-02T00:00:00.000Z',
      stage_seconds: { 'status::impl': 3600 },
      awaiting_answer: { parks: 0, seconds: 0 },
    },
    dispatches: [],
    review: null,
    qa: null,
    pipelines: null,
    code: { commits: 0, files_changed: null, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
    draft: false,
    outcome: { value: 'no-change' },
    adoptionEntryText: 'no adoption entry: fixture task for the --out/--log default CLI E2E',
    followUpsText: 'no follow-ups',
  };

  const state = { iid: TASK_IID, notes: [{ id: 500, body: reportBody(report) }], putCount: 0 };
  const fake = await startFakeGitlab(state);
  const secretsDir = makeSecretsDir();

  const legacyOut = path.join(REPO_ROOT, 'fix-pipeline-kind-and-code.out.json');
  const legacyLog = path.join(REPO_ROOT, 'fix-pipeline-kind-and-code.log.json');
  try { fs.unlinkSync(legacyOut); } catch (e) { /* fine — it shouldn't exist */ }
  try { fs.unlinkSync(legacyLog); } catch (e) { /* fine — it shouldn't exist */ }

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', PROJECT, '--task', String(TASK_IID), '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );

  if (r.status !== 0) failures.push(`default --out/--log run details: ${JSON.stringify(r)}`);
  assertTrue('default --out/--log: --write run exits 0', r.status === 0);
  assertTrue('default --out/--log: exactly one PUT was made (the re-mined correction persisted)', state.putCount === 1);
  assertFalse('default --out/--log: does NOT write the old repo-root-relative .out.json (Task #533)', fs.existsSync(legacyOut));
  assertFalse('default --out/--log: does NOT write the old repo-root-relative .log.json (Task #533)', fs.existsSync(legacyLog));

  const outMatch = /out=(.+)$/m.exec(r.stdout);
  assertTrue('default --out/--log: stdout names the actual --out path used', Boolean(outMatch), r.stdout);
  if (outMatch) {
    const wroteOut = outMatch[1].trim();
    assertTrue('default --out/--log: the reported --out path actually exists', fs.existsSync(wroteOut));
    assertTrue('default --out/--log: the reported --out path is OUTSIDE the repository working tree', !isInside(REPO_ROOT, wroteOut));
    const wroteLog = path.join(path.dirname(wroteOut), 'fix-pipeline-kind-and-code.log.json');
    assertTrue('default --out/--log: the sibling default --log path also exists (shared scratch dir)', fs.existsSync(wroteLog));
    assertTrue('default --out/--log: the sibling default --log path is also OUTSIDE the repository working tree', !isInside(REPO_ROOT, wroteLog));
    try { fs.rmSync(path.dirname(wroteOut), { recursive: true, force: true }); } catch (e) { /* best-effort */ }
  }

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
}

e2eDefaultOutLog()
  .then(() => {
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n');
      process.exit(1);
    }
    process.stdout.write('OK: all fix-pipeline-kind-and-code.cjs table-driven cases passed (pure functions + default --out/--log CLI E2E, Task #533)\n');
  })
  .catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
EOF

node "$WORK_DIR/run.cjs" "$SCRIPT"
