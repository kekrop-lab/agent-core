#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/apply-token-split-averages.cjs's own PURE,
# SCRIPT-SPECIFIC functions (agent-core Task #508, Issue #480's residual;
# widened by Task #552, Issue #537's closing pass) — no network, no GitLab
# call, no token. The corpus-building/averaging arithmetic itself (grouping
# by (role, kind), the MIN_SAMPLE_SIZE floor, the two computed-fill markers)
# now lives in tools/lib/token-split-average-corpus.cjs and is covered by
# its OWN dedicated table, tests/mcp-gitlab-token-split-average-corpus.test.sh
# — this file exercises only what stays specific to THIS script:
# isFullyMeasured/isFullyUnmeasured/reportHasAnyUnmeasuredTarget (Task #552
# widened this from "every entry unmeasured" to "at least one entry
# unmeasured" — most of Task #552's own two named populations are MIXED
# reports, not fully-unmeasured ones), buildCorrectedDispatches (the
# per-entry fill + the two distinct skip reasons: no corpus at all vs. a
# too-small one) and applyTokenSplitAverageCorrection (the corrections[]
# shape and the "COMPUTED AVERAGE, NOT A MEASUREMENT" reason text).
#
# Same shape and spirit as tests/mine-severity.test.sh: deliberately at the
# repository ROOT, outside every vendored layer; runs against the WORKING
# TREE copy of the script, never a vendored one.
#
# Usage: sh tests/mcp-gitlab-apply-token-split-averages.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/apply-token-split-averages.cjs"
CORPUS_MODULE="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/token-split-average-corpus.cjs"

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

// --- reportHasAnyUnmeasuredTarget (Task #552 widening: ANY unmeasured
// entry, never "every entry must be unmeasured" -- most of Task #552's own
// populations are MIXED reports) ---
assertTrue(
  'reportHasAnyUnmeasuredTarget/all-null-entries',
  mod.reportHasAnyUnmeasuredTarget({ dispatches: [unmeasured, Object.assign({}, unmeasured, { role: 'coder' })] }),
);
assertTrue(
  'reportHasAnyUnmeasuredTarget/MIXED-report-one-measured-one-not (Task #552 widening)',
  mod.reportHasAnyUnmeasuredTarget({ dispatches: [unmeasured, measured] }),
);
assertFalse('reportHasAnyUnmeasuredTarget/all-measured', mod.reportHasAnyUnmeasuredTarget({ dispatches: [measured, measured] }));
assertFalse('reportHasAnyUnmeasuredTarget/empty-dispatches', mod.reportHasAnyUnmeasuredTarget({ dispatches: [] }));

// --- buildCorrectedDispatches: fills per-entry by (role, kind); distinct
// skip reasons for "no corpus at all" vs "corpus too small" ---
const groupAverages = new Map();
groupAverages.set(corpusMod.groupKey('coder', 'initial'), {
  role: 'coder',
  kind: 'initial',
  n: 5,
  values: { input: 150, output: 300, cache_read: 2000, cache_write: 400, cache_write_1h: 300, tokens: 2850 },
});
const smallSamples = new Map();
smallSamples.set(corpusMod.groupKey('runner', 'rework'), { role: 'runner', kind: 'rework', n: 2 });

const report = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, unmeasured), // has an average -- gets filled
    Object.assign({ seq: 2, role: 'ghost-role', kind: 'initial' }, unmeasured), // no corpus at all for this (role, kind)
    Object.assign({ seq: 3, role: 'coder', kind: 'initial' }, measured), // already measured, must be left untouched
    Object.assign({ seq: 4, role: 'runner', kind: 'rework' }, unmeasured), // corpus exists but is too small -- withheld deliberately
  ],
};
const built = mod.buildCorrectedDispatches(report, groupAverages, '2026-09-07T00:00:00.000Z', smallSamples);
assertEq('buildCorrectedDispatches/filledSeqs', built.filledSeqs, [1]);
assertEq('buildCorrectedDispatches/skipped-count', built.skipped.length, 2);
const skippedBySeq = new Map(built.skipped.map((s) => [s.seq, s]));
assertTrue(
  'buildCorrectedDispatches/skip-reason-no-corpus-names-role-and-kind',
  skippedBySeq.get(2).reason.includes('no measured corpus for role="ghost-role" kind="initial"'),
);
assertTrue(
  'buildCorrectedDispatches/skip-reason-small-sample-DISTINCT-from-no-corpus',
  skippedBySeq.get(4).reason.includes('sample too small'),
);
assertTrue('buildCorrectedDispatches/skip-reason-small-sample-names-actual-n', skippedBySeq.get(4).reason.includes('n=2'));
assertTrue(
  'buildCorrectedDispatches/the-two-skip-reasons-are-never-the-same-text',
  skippedBySeq.get(2).reason !== skippedBySeq.get(4).reason,
);
assertEq('buildCorrectedDispatches/seq1-input-filled', built.dispatches[0].input, 150);
assertEq('buildCorrectedDispatches/seq2-untouched-no-corpus', built.dispatches[1].input, null);
assertEq('buildCorrectedDispatches/seq3-untouched-already-measured', built.dispatches[2].input, measured.input);
assertEq('buildCorrectedDispatches/seq4-untouched-small-sample', built.dispatches[3].input, null);
assertTrue('buildCorrectedDispatches/changedFields-has-seq1-tokens', Object.prototype.hasOwnProperty.call(built.changedFields, 'dispatches[1].tokens'));
assertFalse('buildCorrectedDispatches/changedFields-has-no-seq4', Object.prototype.hasOwnProperty.call(built.changedFields, 'dispatches[4].tokens'));
assertTrue('buildCorrectedDispatches/reasonParts-names-kind', built.reasonParts[0].includes('kind="initial"'));

// --- applyTokenSplitAverageCorrection ---
const applied = mod.applyTokenSplitAverageCorrection(report, built.dispatches, built.changedFields, built.reasonParts);
assertEq('applyTokenSplitAverageCorrection/corrections-length', applied.report.corrections.length, 1);
assertTrue('applyTokenSplitAverageCorrection/reason-names-computed-average', applied.entry.reason.includes('COMPUTED AVERAGE, NOT A MEASUREMENT'));
assertTrue('applyTokenSplitAverageCorrection/reason-names-the-override-not-an-iid', applied.entry.reason.includes('override'));
assertTrue('applyTokenSplitAverageCorrection/reason-carries-no-project-specific-iid', !/#\d+/.test(applied.entry.reason));
assertTrue('applyTokenSplitAverageCorrection/fields-shape', Object.prototype.hasOwnProperty.call(applied.entry.fields['dispatches[1].input'], 'from'));
assertTrue('applyTokenSplitAverageCorrection/fields-shape-to', Object.prototype.hasOwnProperty.call(applied.entry.fields['dispatches[1].input'], 'to'));

// --- re-exported corpus/marker functions stay importable from THIS file
// (back-compat for any existing caller importing them from here) ---
assertTrue('re-export/groupKey-is-a-function', typeof mod.groupKey === 'function');
assertTrue('re-export/syntheticSeqSet-is-a-function', typeof mod.syntheticSeqSet === 'function');
assertTrue('re-export/buildCorpusFromReports-is-a-function', typeof mod.buildCorpusFromReports === 'function');
assertTrue('re-export/computeGroupAverages-is-a-function', typeof mod.computeGroupAverages === 'function');

// ===========================================================================
// CLI E2E — the default --out/--log location (Task #532), AND the
// MIN_SAMPLE_SIZE floor actually gating a live --write run (Task #552). A
// plain invocation (no --out/--log) run with the repository ROOT as cwd —
// the exact shape this script's own Usage block documents (`node
// tooling/apply-token-split-averages.cjs ...`) — must NOT write
// apply-token-split-averages.out.json/.log.json into the working tree any
// more; both must land in a fresh directory outside it
// (core/field-notes.md §13, Task #529). Proven against the REAL CLI entry
// point spawned as a subprocess, on a --write run so BOTH defaults are
// actually exercised. A minimal local http fixture stands in for the
// GitLab REST surface this script's scanProjectForCorpus()/persistReport()
// need: FIVE MEASURED "coder"/"initial" reports (the corpus -- exactly
// MIN_SAMPLE_SIZE, so the average is actually computed) and one MIXED
// "coder"/"initial" target report (some entries measured, one fully
// unmeasured -- Task #552's own widened target shape).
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

async function e2eDefaultOutLogAndMinSampleSize() {
  // Exactly MIN_SAMPLE_SIZE (5) corpus reports -- one below this and the
  // group would be withheld as a "small sample", never averaged.
  const corpusReports = [];
  for (let i = 0; i < 5; i++) {
    corpusReports.push(baseReport({ task: 900 + i, dispatches: [measuredDispatch(1)] }));
  }

  // The target report: Task #552's own widened shape -- MIXED, not
  // fully-unmeasured. One already-measured "reviewer"/"initial" entry
  // (left untouched, no corpus needed for it in this fixture) plus one
  // fully-unmeasured "coder"/"initial" entry (gets the average).
  const targetReport = baseReport({
    task: 950,
    dispatches: [
      Object.assign({}, measuredDispatch(1), { role: 'reviewer', input: 5, output: 5, cache_read: 5, cache_write: 5, cache_write_1h: 0, tokens: 20 }),
      Object.assign({}, measuredDispatch(2), {
        input: null,
        output: null,
        cache_read: null,
        cache_write: null,
        cache_write_1h: null,
        tokens: null,
      }),
    ],
    tokensUnavailable: 'dispatch-interrupted-unreadable', // pre-existing reason, as Task #545/#546's own runs left it
  });

  const state = {
    tasks: corpusReports.map((r) => ({ iid: r.task, state: 'closed' })).concat([{ iid: 950, state: 'closed' }]),
    notesByTask: new Map(
      corpusReports.map((r) => [r.task, [{ id: r.task, body: noteBody(r) }]]).concat([[950, [{ id: 9500, body: noteBody(targetReport) }]]]),
    ),
    putCount: 0,
  };

  const fake = await startFakeGitlab(state);
  const secretsDir = makeSecretsDir();

  const legacyOut = path.join(REPO_ROOT, 'apply-token-split-averages.out.json');
  const legacyLog = path.join(REPO_ROOT, 'apply-token-split-averages.log.json');
  try { fs.unlinkSync(legacyOut); } catch (e) { /* fine — it shouldn't exist */ }
  try { fs.unlinkSync(legacyLog); } catch (e) { /* fine — it shouldn't exist */ }

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '950', '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );

  assertEq('MIN_SAMPLE_SIZE E2E: --write run exits 0', r.status, 0);
  if (r.status !== 0) failures.push(`MIN_SAMPLE_SIZE E2E run details: ${JSON.stringify(r)}`);
  assertEq('MIN_SAMPLE_SIZE E2E: exactly one PUT was made (the MIXED target report)', state.putCount, 1);
  assertTrue('MIN_SAMPLE_SIZE E2E: stdout confirms the write for seq 2', r.stdout.includes('WROTE averages for seq(s) [2]'));

  const writtenNote = state.notesByTask.get(950)[0];
  const m = /```json\n([\s\S]*?)\n```/.exec(writtenNote.body);
  const writtenReport = JSON.parse(m[1]);
  assertEq('MIN_SAMPLE_SIZE E2E: the already-measured reviewer entry is untouched', writtenReport.dispatches[0].input, 5);
  assertEq('MIN_SAMPLE_SIZE E2E: the unmeasured coder entry got the group average', writtenReport.dispatches[1].input, 100);
  assertEq('MIN_SAMPLE_SIZE E2E: the unmeasured coder entry tokens recomputed from the average', writtenReport.dispatches[1].tokens, 100 + 200 + 1000 + 300);
  assertEq(
    'MIN_SAMPLE_SIZE E2E: the pre-existing tokensUnavailable reason is left untouched (historical fact, not cleared)',
    writtenReport.tokensUnavailable,
    'dispatch-interrupted-unreadable',
  );
  assertEq('MIN_SAMPLE_SIZE E2E: exactly one corrections[] entry added', writtenReport.corrections.length, 1);
  assertTrue(
    'MIN_SAMPLE_SIZE E2E: the correction reason names role AND kind',
    writtenReport.corrections[0].reason.includes('role="coder", kind="initial"'),
  );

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

async function e2eBelowMinSampleSizeWritesNothing() {
  // Only FOUR corpus reports this time -- one below MIN_SAMPLE_SIZE (5) --
  // proving the floor actually gates a live --write run, not merely the
  // pure computeGroupAverages() call in isolation.
  const corpusReports = [];
  for (let i = 0; i < 4; i++) {
    corpusReports.push(baseReport({ task: 800 + i, dispatches: [measuredDispatch(1)] }));
  }
  const targetReport = baseReport({
    task: 850,
    dispatches: [
      Object.assign({}, measuredDispatch(1), {
        input: null,
        output: null,
        cache_read: null,
        cache_write: null,
        cache_write_1h: null,
        tokens: null,
      }),
    ],
  });

  const state = {
    tasks: corpusReports.map((r) => ({ iid: r.task, state: 'closed' })).concat([{ iid: 850, state: 'closed' }]),
    notesByTask: new Map(
      corpusReports.map((r) => [r.task, [{ id: r.task, body: noteBody(r) }]]).concat([[850, [{ id: 8500, body: noteBody(targetReport) }]]]),
    ),
    putCount: 0,
  };

  const fake = await startFakeGitlab(state);
  const secretsDir = makeSecretsDir();

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '850', '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );

  assertEq('below-floor E2E: run still exits 0 (a withheld average is not an error)', r.status, 0);
  assertEq('below-floor E2E: ZERO PUTs -- the small sample must not reach the tracker', state.putCount, 0);
  assertTrue('below-floor E2E: stdout names the small sample by its own n', r.stdout.includes('n=4 < MIN_SAMPLE_SIZE'));

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
}

e2eDefaultOutLogAndMinSampleSize()
  .then(() => e2eBelowMinSampleSizeWritesNothing())
  .then(() => {
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n');
      process.exit(1);
    }
    process.stdout.write(
      'OK: all apply-token-split-averages.cjs table-driven cases passed (widened MIXED-report target shape, ' +
        '(role, kind) grouping, MIN_SAMPLE_SIZE floor E2E, default --out/--log CLI E2E)\n',
    );
  })
  .catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
EOF

node "$WORK_DIR/run.cjs" "$SCRIPT" "$CORPUS_MODULE"
