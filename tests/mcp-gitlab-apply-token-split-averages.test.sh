#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/apply-token-split-averages.cjs's own PURE
# functions (agent-core Task #508, Issue #480's residual) — no network, no
# GitLab call, no token. Exercises the arithmetic/detection logic this
# script's CLI wraps: isFullyMeasured/isFullyUnmeasured/
# reportIsAllUnmeasuredTarget, computeRoleAverages (the rounded-mean +
# recomputed-tokens + clamped-cache_write_1h method Task #508's own report
# describes), buildCorrectedDispatches (per-entry fill + skip-when-no-corpus)
# and applyTokenSplitAverageCorrection (the corrections[] shape and the
# "COMPUTED AVERAGE, NOT A MEASUREMENT" reason text).
#
# Same shape and spirit as tests/mine-severity.test.sh: deliberately at the
# repository ROOT, outside every vendored layer; runs against the WORKING
# TREE copy of the script, never a vendored one.
#
# Usage: sh tests/apply-token-split-averages.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/apply-token-split-averages.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/apply-token-split-averages-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'EOF'
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');
const script = process.argv[2];
const REPO_ROOT = path.resolve(path.dirname(script), '..');
const mod = require(script);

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

// --- isFullyMeasured / isFullyUnmeasured ---
const measured = { input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 0, tokens: 10 };
const unmeasured = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null };
const partial = { input: 1, output: null, cache_read: 3, cache_write: 4, cache_write_1h: 0, tokens: null };

assertTrue('isFullyMeasured/complete', mod.isFullyMeasured(measured));
assertFalse('isFullyMeasured/all-null', mod.isFullyMeasured(unmeasured));
assertFalse('isFullyMeasured/partial', mod.isFullyMeasured(partial));

assertTrue('isFullyUnmeasured/all-null', mod.isFullyUnmeasured(unmeasured));
assertFalse('isFullyUnmeasured/complete', mod.isFullyUnmeasured(measured));
assertFalse('isFullyUnmeasured/partial', mod.isFullyUnmeasured(partial));

// --- reportIsAllUnmeasuredTarget ---
assertTrue('reportIsAllUnmeasuredTarget/all-null-entries', mod.reportIsAllUnmeasuredTarget({ dispatches: [unmeasured, Object.assign({}, unmeasured, { role: 'coder' })] }));
assertFalse('reportIsAllUnmeasuredTarget/one-measured', mod.reportIsAllUnmeasuredTarget({ dispatches: [unmeasured, measured] }));
assertFalse('reportIsAllUnmeasuredTarget/empty-dispatches', mod.reportIsAllUnmeasuredTarget({ dispatches: [] }));

// --- computeRoleAverages ---
const corpus = new Map();
corpus.set('coder', [
  { input: 100, output: 200, cache_read: 1000, cache_write: 300, cache_write_1h: 100 },
  { input: 200, output: 400, cache_read: 3000, cache_write: 500, cache_write_1h: 500 },
]);
corpus.set('reviewer', []);
const averages = mod.computeRoleAverages(corpus);
assertTrue('computeRoleAverages/has-coder', averages.has('coder'));
assertFalse('computeRoleAverages/empty-corpus-excluded', averages.has('reviewer'));
const coderAvg = averages.get('coder');
assertEq('computeRoleAverages/n', coderAvg.n, 2);
assertEq('computeRoleAverages/input-mean', coderAvg.values.input, 150);
assertEq('computeRoleAverages/output-mean', coderAvg.values.output, 300);
assertEq('computeRoleAverages/cache_read-mean', coderAvg.values.cache_read, 2000);
assertEq('computeRoleAverages/cache_write-mean', coderAvg.values.cache_write, 400);
// mean(100,500) = 300, clamp to cache_write mean (400) -> stays 300 (no clamp needed here)
assertEq('computeRoleAverages/cache_write_1h-mean', coderAvg.values.cache_write_1h, 300);
// tokens recomputed as sum of the four components, never averaged directly
assertEq('computeRoleAverages/tokens-recomputed', coderAvg.values.tokens, 150 + 300 + 2000 + 400);

// clamp case: cache_write_1h mean would exceed cache_write mean
const clampCorpus = new Map();
clampCorpus.set('qa', [
  { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
  { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
]);
const clampAvg = mod.computeRoleAverages(clampCorpus).get('qa');
assertEq('computeRoleAverages/clamp-cache_write_1h', clampAvg.values.cache_write_1h, clampAvg.values.cache_write);

// --- buildCorrectedDispatches ---
const roleAverages = mod.computeRoleAverages(corpus);
const report = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder' }, unmeasured),
    Object.assign({ seq: 2, role: 'ghost-role' }, unmeasured), // no corpus for this role
    Object.assign({ seq: 3, role: 'coder' }, measured), // already measured, must be left untouched
  ],
};
const built = mod.buildCorrectedDispatches(report, roleAverages, '2026-09-04T00:00:00.000Z');
assertEq('buildCorrectedDispatches/filledSeqs', built.filledSeqs, [1]);
assertEq('buildCorrectedDispatches/skipped-role', built.skipped.length, 1);
assertEq('buildCorrectedDispatches/skipped-role-name', built.skipped[0].role, 'ghost-role');
assertEq('buildCorrectedDispatches/seq1-input-filled', built.dispatches[0].input, coderAvg.values.input);
assertEq('buildCorrectedDispatches/seq2-untouched', built.dispatches[1].input, null);
assertEq('buildCorrectedDispatches/seq3-untouched-already-measured', built.dispatches[2].input, measured.input);
assertTrue('buildCorrectedDispatches/changedFields-has-seq1-tokens', Object.prototype.hasOwnProperty.call(built.changedFields, 'dispatches[1].tokens'));
assertFalse('buildCorrectedDispatches/changedFields-has-no-seq3', Object.prototype.hasOwnProperty.call(built.changedFields, 'dispatches[3].tokens'));

// --- applyTokenSplitAverageCorrection ---
const applied = mod.applyTokenSplitAverageCorrection(report, built.dispatches, built.changedFields, built.reasonParts);
assertEq('applyTokenSplitAverageCorrection/corrections-length', applied.report.corrections.length, 1);
assertTrue('applyTokenSplitAverageCorrection/reason-names-computed-average', applied.entry.reason.includes('COMPUTED AVERAGE, NOT A MEASUREMENT'));
assertTrue('applyTokenSplitAverageCorrection/reason-names-task-508', applied.entry.reason.includes('#508'));
assertTrue('applyTokenSplitAverageCorrection/fields-shape', Object.prototype.hasOwnProperty.call(applied.entry.fields['dispatches[1].input'], 'from'));
assertTrue('applyTokenSplitAverageCorrection/fields-shape-to', Object.prototype.hasOwnProperty.call(applied.entry.fields['dispatches[1].input'], 'to'));

// --- syntheticSeqSet (contamination guard, Task #508 empirical fix) ---
const reportWithSynthetic = {
  corrections: [
    { at: '2026-09-04T00:00:00.000Z', reason: 'unrelated mined-field correction', fields: { route: { from: null, to: 'x' } } },
    {
      at: '2026-09-04T01:00:00.000Z',
      reason: 'Task #508 ...: seq 3 (role="coder"): COMPUTED AVERAGE, NOT A MEASUREMENT -- mean of 5 measured entries...',
      fields: {
        'dispatches[3].input': { from: null, to: 100 },
        'dispatches[3].tokens': { from: null, to: 500 },
      },
    },
  ],
};
const synthSet = mod.syntheticSeqSet(reportWithSynthetic);
assertTrue('syntheticSeqSet/has-seq-3', synthSet.has(3));
assertEq('syntheticSeqSet/size', synthSet.size, 1);
assertEq('syntheticSeqSet/no-corrections', mod.syntheticSeqSet({}).size, 0);
assertEq('syntheticSeqSet/unrelated-reason-ignored', mod.syntheticSeqSet({ corrections: [{ reason: 'ordinary mined correction', fields: { 'dispatches[9].input': { from: 1, to: 2 } } }] }).size, 0);

// --- buildCorpusFromReports: the corpus-contamination regression (Task
// #508 rework r1). Proves the EXCLUSION actually happens where the corpus
// is BUILT, not merely that syntheticSeqSet() computes the right set in
// isolation (a unit test of syntheticSeqSet alone would pass even if
// scanProject/buildCorpusFromReports never called it at all -- exactly the
// gap that let the first, undone version of this fix ship silently). A
// fixture project carries two genuinely-measured "coder" reports plus a
// THIRD report whose own corrections[] marks its one dispatch entry as a
// COMPUTED AVERAGE -- with a value that is NOT the clean corpus's own mean
// (9999 vs a clean mean in the low hundreds/thousands), so an unfiltered
// scan is guaranteed to produce a visibly different result, never
// coincidentally correct the way this Task's own live run's mean-of-mean
// invariance made the FIRST contamination episode look harmless.
assertTrue('buildCorpusFromReports/is-exported', typeof mod.buildCorpusFromReports === 'function');

const cleanReportA = {
  draft: false,
  dispatches: [Object.assign({ seq: 1, role: 'coder' }, { input: 100, output: 200, cache_read: 1000, cache_write: 300, cache_write_1h: 100, tokens: 1600 })],
};
const cleanReportB = {
  draft: false,
  dispatches: [Object.assign({ seq: 1, role: 'coder' }, { input: 200, output: 400, cache_read: 3000, cache_write: 500, cache_write_1h: 500, tokens: 4100 })],
};
const syntheticValue = { input: 9999, output: 9999, cache_read: 9999, cache_write: 9999, cache_write_1h: 9999, tokens: 39996 };
const corpusReportWithSynthetic = {
  draft: false,
  dispatches: [Object.assign({ seq: 7, role: 'coder' }, syntheticValue)],
  corrections: [
    {
      at: '2026-09-04T00:00:00.000Z',
      reason: 'Task #508 ...: seq 7 (role="coder"): COMPUTED AVERAGE, NOT A MEASUREMENT -- mean of 2 measured entries...',
      fields: Object.keys(syntheticValue).reduce((acc, f) => {
        acc[`dispatches[7].${f}`] = { from: null, to: syntheticValue[f] };
        return acc;
      }, {}),
    },
  ],
};

const corpusClean = mod.buildCorpusFromReports([cleanReportA, cleanReportB]);
const corpusWithSynthetic = mod.buildCorpusFromReports([cleanReportA, cleanReportB, corpusReportWithSynthetic]);
const avgClean = mod.computeRoleAverages(corpusClean).get('coder');
const avgWithSynthetic = mod.computeRoleAverages(corpusWithSynthetic).get('coder');

assertEq('buildCorpusFromReports/contamination-guard-n', avgWithSynthetic.n, avgClean.n);
assertEq('buildCorpusFromReports/contamination-guard-values', avgWithSynthetic.values, avgClean.values);
// A same-shaped fixture with NO synthetic entry at all (a plain third
// MEASURED coder report) must still be admitted normally -- the guard
// excludes only what a report's own corrections[] actually marks, never
// every third report on principle.
const genuineThird = {
  draft: false,
  dispatches: [Object.assign({ seq: 1, role: 'coder' }, { input: 300, output: 600, cache_read: 5000, cache_write: 700, cache_write_1h: 700, tokens: 6600 })],
};
const corpusWithGenuineThird = mod.buildCorpusFromReports([cleanReportA, cleanReportB, genuineThird]);
assertEq('buildCorpusFromReports/genuine-third-admitted', mod.computeRoleAverages(corpusWithGenuineThird).get('coder').n, 3);

// ===========================================================================
// CLI E2E — the default --out/--log location (Task #532). A plain
// invocation (no --out/--log) run with the repository ROOT as cwd — the
// exact shape this script's own Usage block documents (`node
// tooling/apply-token-split-averages.cjs ...`) — must NOT write
// apply-token-split-averages.out.json/.log.json into the working tree any
// more; both must land in a fresh directory outside it
// (core/field-notes.md §13, Task #529). Proven against the REAL CLI entry
// point spawned as a subprocess, on a --write run so BOTH defaults are
// actually exercised. A minimal local http fixture stands in for the
// GitLab REST surface this script's scanProject()/persistReport() need:
// one MEASURED "coder" report (the corpus) and one fully-UNMEASURED
// "coder" report (the --target this run fills an average into).
// ===========================================================================

const PROJECT = 'kekrop-lab%2Ffake-project'; // pre-encoded — the script itself encodeURIComponent()s its own --project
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

function extractReportFromBody(body) {
  const m = /```json\n([\s\S]*?)\n```/.exec(body);
  return m ? JSON.parse(m[1]) : null;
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-token-split-secrets-'));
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

// True when `child` resolves to a path strictly INSIDE `parent`.
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function e2eDefaultOutLog() {
  const measuredDispatch = {
    seq: 1,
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
  };
  const unmeasuredDispatch = {
    seq: 1,
    role: 'coder',
    kind: 'initial',
    model: { family: 'sonnet', id: 'fixture-model' },
    started: '2026-09-04T00:00:00.000Z',
    ended: '2026-09-04T00:10:00.000Z',
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  };
  const corpusReport = baseReport({ task: 900, dispatches: [measuredDispatch] });
  const targetReport = baseReport({ task: 901, dispatches: [unmeasuredDispatch] });

  const state = {
    tasks: [
      { iid: 900, state: 'closed' },
      { iid: 901, state: 'closed' },
    ],
    notesByTask: new Map([
      [900, [{ id: 1, body: noteBody(corpusReport) }]],
      [901, [{ id: 2, body: noteBody(targetReport) }]],
    ]),
    putCount: 0,
  };

  const fake = await startFakeGitlab(state);
  const secretsDir = makeSecretsDir();

  const legacyOut = path.join(REPO_ROOT, 'apply-token-split-averages.out.json');
  const legacyLog = path.join(REPO_ROOT, 'apply-token-split-averages.log.json');
  try { fs.unlinkSync(legacyOut); } catch (e) { /* fine — it shouldn't exist */ }
  try { fs.unlinkSync(legacyLog); } catch (e) { /* fine — it shouldn't exist */ }

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '901', '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );

  assertEq('default --out/--log: --write run exits 0', r.status, 0);
  assertEq('default --out/--log: exactly one PUT was made', state.putCount, 1);
  if (r.status !== 0) failures.push(`default --out/--log run details: ${JSON.stringify(r)}`);
  assertFalse('default --out/--log: does NOT write the old repo-root-relative .out.json (Task #532)', fs.existsSync(legacyOut));
  assertFalse('default --out/--log: does NOT write the old repo-root-relative .log.json (Task #532)', fs.existsSync(legacyLog));

  const outMatch = /out=(.+)$/m.exec(r.stdout);
  assertTrue('default --out/--log: stdout names the actual --out path used', Boolean(outMatch));
  if (outMatch) {
    const wroteOut = outMatch[1].trim();
    assertTrue('default --out/--log: the reported --out path actually exists', fs.existsSync(wroteOut));
    assertTrue('default --out/--log: the reported --out path is OUTSIDE the repository working tree', !isInside(REPO_ROOT, wroteOut));
    const wroteLog = path.join(path.dirname(wroteOut), 'apply-token-split-averages.log.json');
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
    process.stdout.write('OK: all apply-token-split-averages.cjs table-driven cases passed (pure functions + default --out/--log CLI E2E, Task #532)\n');
  })
  .catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
EOF

node "$WORK_DIR/run.cjs" "$SCRIPT"
