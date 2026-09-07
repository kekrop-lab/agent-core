#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/apply-legacy-scalar-token-split.cjs's own
# PURE functions (agent-core Task #552, Issue #537's closing pass) — no
# network, no GitLab call, no token. This is the "strictly better,
# separate branch" Task #552's own brief demands for the 37 legacy
# scalar-only entries (Task #550's own `isLegacyScalarOnly` shape): a real,
# already-measured `tokens` grand total is preserved EXACTLY, and only its
# five-way breakdown is estimated, from the SAME (role, kind) average
# ratios tests/mcp-gitlab-token-split-average-corpus.test.sh already covers
# — never conflated with tooling/apply-token-split-averages.cjs's own
# wholesale-average fill for a genuinely all-null entry.
#
# Exercises: reportHasLegacyScalarTarget; buildLegacyScalarSplit (the
# per-entry split, the DISTINCT LEGACY-SCALAR-RATIO-SPLIT marker, the
# "tokens itself is never touched" invariant, and the same two skip
# reasons — no corpus vs. too-small a corpus — apply-token-split-
# averages.cjs's own table already covers for the plain-average case);
# applyLegacyScalarSplitCorrection (the corrections[] shape); and a live
# CLI --write E2E proving the known total survives exactly while the
# breakdown gets the estimated shape.
#
# Same shape and spirit as tests/mcp-gitlab-apply-token-split-averages.test.sh:
# deliberately at the repository ROOT, outside every vendored layer; runs
# against the WORKING TREE copy of the script, never a vendored one.
#
# Usage: sh tests/mcp-gitlab-apply-legacy-scalar-token-split.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/apply-legacy-scalar-token-split.cjs"
CORPUS_MODULE="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/token-split-average-corpus.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/apply-legacy-scalar-token-split-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'EOF'
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');
const script = process.argv[2];
const corpusModulePath = process.argv[3];
const REPO_ROOT = path.resolve(path.dirname(script), '..');
const mod = require(script);
const corpusMod = require(corpusModulePath);

let failCount = 0;
const failures = [];

function assertEq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failCount++;
    failures.push(`FAIL [${label}]: expected ${e}, got ${a}`);
  }
}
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

const legacyScalarEntry = { seq: 1, role: 'coder', kind: 'initial', input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: 1000 };
const measuredEntry = { seq: 2, role: 'coder', kind: 'initial', input: 5, output: 5, cache_read: 5, cache_write: 5, cache_write_1h: 0, tokens: 20 };
const allNullEntry = { seq: 3, role: 'coder', kind: 'initial', input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null };

// --- reportHasLegacyScalarTarget ---
assertTrue('reportHasLegacyScalarTarget/has-one', mod.reportHasLegacyScalarTarget({ dispatches: [legacyScalarEntry, measuredEntry] }));
assertFalse('reportHasLegacyScalarTarget/none-plain-unmeasured-is-NOT-legacy-scalar', mod.reportHasLegacyScalarTarget({ dispatches: [allNullEntry, measuredEntry] }));
assertFalse('reportHasLegacyScalarTarget/empty', mod.reportHasLegacyScalarTarget({ dispatches: [] }));

// --- buildLegacyScalarSplit ---
const groupAverages = new Map();
groupAverages.set(corpusMod.groupKey('coder', 'initial'), {
  role: 'coder',
  kind: 'initial',
  n: 5,
  values: { input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 100 },
});
const smallSamples = new Map();
smallSamples.set(corpusMod.groupKey('runner', 'rework'), { role: 'runner', kind: 'rework', n: 2 });

const report = {
  dispatches: [
    legacyScalarEntry, // seq 1, coder/initial -- has an average -> split
    measuredEntry, // seq 2 -- already measured, untouched (not legacy-scalar at all)
    Object.assign({}, legacyScalarEntry, { seq: 4, role: 'ghost-role', tokens: 500 }), // no corpus at all
    Object.assign({}, legacyScalarEntry, { seq: 5, role: 'runner', kind: 'rework', tokens: 600 }), // corpus too small
  ],
};

const built = mod.buildLegacyScalarSplit(report, groupAverages, '2026-09-07T00:00:00.000Z', smallSamples);
assertEq('buildLegacyScalarSplit/filledSeqs', built.filledSeqs, [1]);
assertEq('buildLegacyScalarSplit/skipped-count', built.skipped.length, 2);
const skippedBySeq = new Map(built.skipped.map((s) => [s.seq, s]));
assertTrue('buildLegacyScalarSplit/skip-no-corpus-names-role', skippedBySeq.get(4).reason.includes('no measured corpus for role="ghost-role"'));
assertTrue('buildLegacyScalarSplit/skip-small-sample-DISTINCT-text', skippedBySeq.get(5).reason.includes('sample too small'));
assertTrue('buildLegacyScalarSplit/skip-small-sample-names-n', skippedBySeq.get(5).reason.includes('n=2'));

// seq1: tokens itself must be UNTOUCHED -- the whole point of this script
const seq1 = built.dispatches.find((d) => d.seq === 1);
assertEq('buildLegacyScalarSplit/seq1-tokens-UNCHANGED (the known total is never overwritten)', seq1.tokens, 1000);
assertEq(
  'buildLegacyScalarSplit/seq1-breakdown-reconstructs-the-known-total-exactly',
  seq1.input + seq1.output + seq1.cache_read + seq1.cache_write,
  1000,
);
assertTrue('buildLegacyScalarSplit/seq1-cache_write_1h-never-exceeds-cache_write', seq1.cache_write_1h <= seq1.cache_write);
assertTrue('buildLegacyScalarSplit/seq1-input-is-non-null-now', seq1.input !== null);

// seq2 (already measured, never legacy-scalar at all) is completely untouched
const seq2 = built.dispatches.find((d) => d.seq === 2);
assertEq('buildLegacyScalarSplit/seq2-untouched', seq2, measuredEntry);

// seq4/seq5 (skipped) keep their own known tokens total but no breakdown was invented
const seq4 = built.dispatches.find((d) => d.seq === 4);
assertEq('buildLegacyScalarSplit/seq4-skipped-tokens-unchanged', seq4.tokens, 500);
assertEq('buildLegacyScalarSplit/seq4-skipped-input-still-null', seq4.input, null);

assertTrue(
  'buildLegacyScalarSplit/changedFields-never-touches-tokens',
  !Object.prototype.hasOwnProperty.call(built.changedFields, 'dispatches[1].tokens'),
);
assertTrue('buildLegacyScalarSplit/changedFields-has-seq1-input', Object.prototype.hasOwnProperty.call(built.changedFields, 'dispatches[1].input'));
assertTrue('buildLegacyScalarSplit/reasonParts-names-known-total', built.reasonParts[0].includes('known total 1000 preserved exactly'));
assertTrue('buildLegacyScalarSplit/reasonParts-names-distinct-marker', built.reasonParts[0].includes(corpusMod.LEGACY_SCALAR_RATIO_MARKER));
assertFalse(
  'buildLegacyScalarSplit/reasonParts-marker-is-DIFFERENT-TEXT-from-plain-average-marker',
  built.reasonParts[0].includes(corpusMod.AVERAGE_MARKER),
);

// --- applyLegacyScalarSplitCorrection ---
const applied = mod.applyLegacyScalarSplitCorrection(report, built.dispatches, built.changedFields, built.reasonParts);
assertEq('applyLegacyScalarSplitCorrection/corrections-length', applied.report.corrections.length, 1);
assertTrue('applyLegacyScalarSplitCorrection/reason-names-the-distinct-marker', applied.entry.reason.includes(corpusMod.LEGACY_SCALAR_RATIO_MARKER));
assertTrue('applyLegacyScalarSplitCorrection/reason-names-the-override', applied.entry.reason.includes('override'));

// --- splitKnownTotalByRatios degenerate case surfaces as its own distinct skip reason ---
const zeroSumAverages = new Map();
zeroSumAverages.set(corpusMod.groupKey('coder', 'initial'), {
  role: 'coder',
  kind: 'initial',
  n: 5,
  values: { input: 0, output: 0, cache_read: 0, cache_write: 0, cache_write_1h: 0 },
});
const degenerateReport = { dispatches: [legacyScalarEntry] };
const degenerateBuilt = mod.buildLegacyScalarSplit(degenerateReport, zeroSumAverages, '2026-09-07T00:00:00.000Z', new Map());
assertEq('buildLegacyScalarSplit/degenerate-zero-sum-average-fills-nothing', degenerateBuilt.filledSeqs.length, 0);
assertEq('buildLegacyScalarSplit/degenerate-zero-sum-average-is-skipped', degenerateBuilt.skipped.length, 1);
assertTrue('buildLegacyScalarSplit/degenerate-skip-reason-names-zero-sum', degenerateBuilt.skipped[0].reason.includes('zero-sum ratio base'));

// ===========================================================================
// CLI E2E — a live --write run against a fake GitLab, proving the known
// total survives EXACTLY on the wire while the breakdown gets the
// estimated shape, and that the report's own pre-existing corrections[]
// history (if any) is preserved rather than replaced.
// ===========================================================================

const PROJECT = 'kekrop-lab%2Ffake-project';
const ARCHITECT_TOKEN = 'architect-token-value';

function baseReport(overrides) {
  return Object.assign(
    {
      schema: 'kekrop-task-report/1',
      task: 0,
      issue: null,
      branch: 'task/0-fixture',
      mr: null,
      route: ['backlog', 'ready'],
      timing: { created: 'x', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } },
      dispatches: [],
      review: null,
      qa: null,
      pipelines: [],
      code: { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 0 },
      draft: false,
    },
    overrides,
  );
}

function noteBody(report) {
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
      const prefix = `/api/v4/projects/${PROJECT}`;
      if (!url.pathname.startsWith(prefix)) {
        send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
        return;
      }
      const rest = url.pathname.slice(prefix.length);
      let m;
      if (rest === '/issues' && req.method === 'GET') {
        paginatedSend(200, state.tasks);
        return;
      }
      if ((m = /^\/issues\/(\d+)\/notes$/.exec(rest)) && req.method === 'GET') {
        paginatedSend(200, state.notesByTask.get(Number(m[1])) || []);
        return;
      }
      if ((m = /^\/issues\/(\d+)\/notes\/(\d+)$/.exec(rest))) {
        const iid = Number(m[1]);
        const noteId = Number(m[2]);
        const notes = state.notesByTask.get(iid) || [];
        const idx = notes.findIndex((n) => n.id === noteId);
        if (req.method === 'GET') {
          if (idx === -1) send(404, { message: 'note not found' });
          else send(200, notes[idx]);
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
            notes[idx] = Object.assign({}, notes[idx], { body: payload.body });
            send(200, notes[idx]);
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

function makeSecretsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-legacy-scalar-secrets-'));
  fs.writeFileSync(path.join(dir, 'architect.pat'), ARCHITECT_TOKEN + '\n', 'utf8');
  return dir;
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

function measuredDispatch(seq, overrides) {
  return Object.assign(
    {
      seq,
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'fixture-model' },
      started: '2026-09-04T00:00:00.000Z',
      ended: '2026-09-04T00:10:00.000Z',
      input: 100,
      output: 200,
      cache_read: 1000,
      cache_write: 300,
      cache_write_1h: 100,
      tokens: 1600,
    },
    overrides,
  );
}

async function e2eLegacyScalarSplitWrite() {
  const corpusReports = [];
  for (let i = 0; i < 5; i++) {
    corpusReports.push(baseReport({ task: 700 + i, dispatches: [measuredDispatch(1)] }));
  }
  const targetReport = baseReport({
    task: 750,
    dispatches: [
      {
        seq: 1,
        role: 'coder',
        kind: 'initial',
        model: { family: 'sonnet', id: 'fixture-model' },
        started: '2026-07-01T00:00:00.000Z',
        ended: '2026-07-01T00:10:00.000Z',
        input: null,
        output: null,
        cache_read: null,
        cache_write: null,
        cache_write_1h: null,
        tokens: 12345, // a real, already-measured legacy scalar total
      },
    ],
  });

  const state = {
    tasks: corpusReports.map((r) => ({ iid: r.task, state: 'closed' })).concat([{ iid: 750, state: 'closed' }]),
    notesByTask: new Map(
      corpusReports.map((r) => [r.task, [{ id: r.task, body: noteBody(r) }]]).concat([[750, [{ id: 7500, body: noteBody(targetReport) }]]]),
    ),
    putCount: 0,
  };

  const fake = await startFakeGitlab(state);
  const secretsDir = makeSecretsDir();

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '750', '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );

  assertEq('legacy-scalar E2E: run exits 0', r.status, 0);
  if (r.status !== 0) failures.push(`legacy-scalar E2E run details: ${JSON.stringify(r)}`);
  assertEq('legacy-scalar E2E: exactly one PUT was made', state.putCount, 1);
  assertTrue('legacy-scalar E2E: stdout confirms the split for seq 1', r.stdout.includes('WROTE ratio splits for seq(s) [1]'));

  const writtenNote = state.notesByTask.get(750)[0];
  const m = /```json\n([\s\S]*?)\n```/.exec(writtenNote.body);
  const writtenReport = JSON.parse(m[1]);
  const writtenEntry = writtenReport.dispatches[0];
  assertEq('legacy-scalar E2E: known total 12345 preserved EXACTLY on the wire', writtenEntry.tokens, 12345);
  assertEq(
    'legacy-scalar E2E: the four additive fields reconstruct the known total exactly',
    writtenEntry.input + writtenEntry.output + writtenEntry.cache_read + writtenEntry.cache_write,
    12345,
  );
  assertTrue('legacy-scalar E2E: cache_write_1h never exceeds cache_write', writtenEntry.cache_write_1h <= writtenEntry.cache_write);
  assertEq('legacy-scalar E2E: exactly one corrections[] entry', writtenReport.corrections.length, 1);
  assertTrue(
    'legacy-scalar E2E: the correction reason carries the DISTINCT legacy-scalar marker',
    writtenReport.corrections[0].reason.includes('LEGACY-SCALAR RATIO SPLIT, NOT A MEASUREMENT'),
  );

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
}

e2eLegacyScalarSplitWrite()
  .then(() => {
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n');
      process.exit(1);
    }
    process.stdout.write(
      'OK: all apply-legacy-scalar-token-split.cjs table-driven cases passed (known-total preservation, distinct ' +
        'marker, exact-reconstruction ratio split, CLI E2E)\n',
    );
  })
  .catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
EOF

node "$WORK_DIR/run.cjs" "$SCRIPT" "$CORPUS_MODULE"
