#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/report-guard.cjs (Task #527 — "the supervisor
# log cannot explain a crash it recorded"). Same shape and spirit as
# tests/mcp-gitlab-bounded-log.test.sh: at the repository ROOT, outside every
# vendored layer, running against the WORKING TREE copy of the module — a
# fresh `node harness.cjs` invocation, no subprocess of the real supervisor
# needed for these checks (the subprocess-level proof that the CLI flags this
# module computes actually reach a real child, and that a real crash leaves a
# redacted report on disk, is tests/mcp-gitlab-supervisor.test.sh's own new
# scenario — this file covers the module's pure logic only).
#
# Scenarios:
#   1. computeReportExecArgv() always returns --report-on-fatalerror and
#      --report-directory=<dir>, and includes --report-exclude-env /
#      --report-exclude-network IF AND ONLY IF this process's own Node
#      recognizes them (process.allowedNodeEnvironmentFlags) — checked
#      against that same detection directly in the harness, never hardcoded
#      true/false, so this stays valid whichever Node runs it.
#   2. redactReportFile() rewrites a report file's content, replacing every
#      secret-shaped env value with the redaction marker, using an INJECTED
#      env (never mutating the real process.env) — the same
#      redactSecrets(text, env) shape log-redact.cjs itself exposes. A file
#      carrying no secret is left byte-for-byte unchanged (no needless
#      rewrite).
#   3. sweepReportDir() RETENTION, PROVEN BY WRITING PAST IT: more report
#      files than maxFiles allows are created (with distinct mtimes), the
#      sweep is run, and the test asserts only the newest maxFiles survive
#      AND that survivors are the ones with the newest mtimes specifically
#      (not merely a random subset the right size).
#   4. sweepReportDir() total-byte cap: files individually under maxFiles
#      but collectively over maxTotalBytes are pruned down to the byte
#      budget, oldest first.
#   5. NEVER THROWS: an impossible report directory (a path component that
#      is itself a plain file) makes every function here a silent no-op,
#      never an uncaught exception — this Task's shared "a diagnostics
#      failure must never take the server down" requirement.
#   6. listReportFiles() ignores non-report files sitting in the same
#      directory (this project's own *-supervisor.log / *-journal.log live
#      right next to a report, per project_params.md §10 — a sweep must
#      never touch either).
#
# Usage: sh tests/mcp-gitlab-report-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-DIAG-15 — computeReportExecArgv
#   MCP-DIAG-17 — sweepReportDir redacts every report
#   MCP-DIAG-18 — sweepReportDir retention caps
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
REPORT_GUARD="$REPO_ROOT/tooling/mcp-gitlab/report-guard.cjs"

[ -f "$REPORT_GUARD" ] || { echo "ERROR: report-guard.cjs not found at $REPORT_GUARD" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-guard-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/harness.cjs" <<'HARNESSEOF'
'use strict';
const fs = require('fs');
const path = require('path');

const reportGuardPath = process.argv[2];
const workDir = process.argv[3];

const reportGuard = require(reportGuardPath);

let failCount = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failCount++;
}

function writeReportFile(dir, name, content, mtimeMs) {
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name);
  fs.writeFileSync(p, content);
  if (typeof mtimeMs === 'number') {
    const t = new Date(mtimeMs);
    fs.utimesSync(p, t, t);
  }
  return p;
}

// ---------------------------------------------------------------------
// 1. computeReportExecArgv() — always the two mandatory flags, plus the
//    exclude flags IFF this process's own Node recognizes them.
// ---------------------------------------------------------------------
const argvDir = path.join(workDir, 'argv-dir');
const argv = reportGuard.computeReportExecArgv(argvDir);
check('argv-includes-report-on-fatalerror', argv.includes('--report-on-fatalerror'));
check('argv-includes-report-directory', argv.includes(`--report-directory=${argvDir}`));
const nodeHasExcludeEnv = Boolean(process.allowedNodeEnvironmentFlags && process.allowedNodeEnvironmentFlags.has('--report-exclude-env'));
const nodeHasExcludeNetwork = Boolean(process.allowedNodeEnvironmentFlags && process.allowedNodeEnvironmentFlags.has('--report-exclude-network'));
check(
  `argv-exclude-env-matches-node-support (supported=${nodeHasExcludeEnv})`,
  argv.includes('--report-exclude-env') === nodeHasExcludeEnv,
);
check(
  `argv-exclude-network-matches-node-support (supported=${nodeHasExcludeNetwork})`,
  argv.includes('--report-exclude-network') === nodeHasExcludeNetwork,
);

// ---------------------------------------------------------------------
// 2. redactReportFile() — injected env, never process.env.
// ---------------------------------------------------------------------
const redactDir = path.join(workDir, 'redact-dir');
const fakeEnv = { MCP_GITLAB_TEST_TOKEN: 'sekrit-report-value-0000000000' };
const secretReport = writeReportFile(
  redactDir,
  'report.20260905.999999.1.0.001.json',
  JSON.stringify({ environmentVariables: { MCP_GITLAB_TEST_TOKEN: 'sekrit-report-value-0000000000' } }),
);
const rRedact = reportGuard.redactReportFile(secretReport, fakeEnv);
check('redact-report-file-ok', rRedact.ok === true);
const redactedContent = fs.readFileSync(secretReport, 'utf8');
check('redact-report-file-removes-secret', !redactedContent.includes('sekrit-report-value-0000000000'));
check('redact-report-file-inserts-marker', redactedContent.includes('[REDACTED]'));

const harmlessReport = writeReportFile(redactDir, 'report.20260905.999999.2.0.001.json', JSON.stringify({ ok: true }));
const beforeHarmless = fs.readFileSync(harmlessReport, 'utf8');
reportGuard.redactReportFile(harmlessReport, fakeEnv);
const afterHarmless = fs.readFileSync(harmlessReport, 'utf8');
check('redact-report-file-leaves-harmless-content-unchanged', beforeHarmless === afterHarmless);

// process.env is never mutated by this call.
check('redact-report-file-never-touches-real-process-env', process.env.MCP_GITLAB_TEST_TOKEN === undefined);

// ---------------------------------------------------------------------
// 3. sweepReportDir() retention — more files than maxFiles, prove only the
//    newest survive.
// ---------------------------------------------------------------------
const retentionDir = path.join(workDir, 'retention-dir');
const now = Date.now();
const names = [];
for (let i = 0; i < 8; i++) {
  const name = `report.20260905.${String(100000 + i)}.${1000 + i}.0.001.json`;
  names.push(name);
  // Oldest first (i=0 is oldest, i=7 is newest) — one second apart so mtime
  // ordering is unambiguous regardless of filesystem timestamp resolution.
  writeReportFile(retentionDir, name, JSON.stringify({ i }), now - (7 - i) * 1000);
}
const rSweep = reportGuard.sweepReportDir(retentionDir, { maxFiles: 3, maxTotalBytes: 1024 * 1024 });
check('sweep-retention-ok', rSweep.ok === true);
const survivorsAfterCountCap = fs.readdirSync(retentionDir).filter((n) => n.startsWith('report.'));
check(`sweep-retention-keeps-exactly-maxFiles (count=${survivorsAfterCountCap.length})`, survivorsAfterCountCap.length === 3);
const newestThree = names.slice(-3);
const keepsNewest = newestThree.every((n) => survivorsAfterCountCap.includes(n));
check('sweep-retention-keeps-the-newest-ones-specifically', keepsNewest);
const oldestFive = names.slice(0, 5);
const deletesOldest = oldestFive.every((n) => !survivorsAfterCountCap.includes(n));
check('sweep-retention-deletes-the-oldest-ones-specifically', deletesOldest);

// ---------------------------------------------------------------------
// 4. sweepReportDir() total-byte cap — individually under maxFiles but
//    collectively over maxTotalBytes.
// ---------------------------------------------------------------------
const byteCapDir = path.join(workDir, 'byte-cap-dir');
const bigContent = 'x'.repeat(500); // ~500 bytes per file
const byteCapNames = [];
for (let i = 0; i < 5; i++) {
  const name = `report.20260905.${String(200000 + i)}.${2000 + i}.0.001.json`;
  byteCapNames.push(name);
  writeReportFile(byteCapDir, name, bigContent, now - (4 - i) * 1000);
}
// 5 files * ~500 bytes each ~= 2500 bytes; cap the budget at ~1200 bytes so
// only the newest ~2 files fit, well under maxFiles=20 (the module default).
const rByteCap = reportGuard.sweepReportDir(byteCapDir, { maxFiles: 20, maxTotalBytes: 1200 });
check('sweep-byte-cap-ok', rByteCap.ok === true);
let survivorBytes = 0;
const survivorsAfterByteCap = fs.readdirSync(byteCapDir).filter((n) => n.startsWith('report.'));
for (const n of survivorsAfterByteCap) {
  survivorBytes += fs.statSync(path.join(byteCapDir, n)).size;
}
check(`sweep-byte-cap-total-within-budget (total=${survivorBytes}, budget=1200)`, survivorBytes <= 1200);
check('sweep-byte-cap-keeps-the-newest-file', survivorsAfterByteCap.includes(byteCapNames[byteCapNames.length - 1]));
check('sweep-byte-cap-drops-the-oldest-file', !survivorsAfterByteCap.includes(byteCapNames[0]));

// ---------------------------------------------------------------------
// 5. NEVER THROWS — an impossible directory.
// ---------------------------------------------------------------------
const blockerFile = path.join(workDir, 'blocker-is-a-file');
fs.writeFileSync(blockerFile, 'not a directory');
const impossibleDir = path.join(blockerFile, 'nested', 'reports');
let threwSweep = false;
let rImpossible;
try {
  rImpossible = reportGuard.sweepReportDir(impossibleDir);
} catch {
  threwSweep = true;
}
check('sweep-never-throws-on-impossible-directory', threwSweep === false);
check('sweep-impossible-directory-still-reports-ok-true (nothing to sweep is not a failure)', Boolean(rImpossible) && rImpossible.ok === true);

let threwRedact = false;
try {
  reportGuard.redactReportFile(path.join(impossibleDir, 'report.x.json'), fakeEnv);
} catch {
  threwRedact = true;
}
check('redact-report-file-never-throws-on-impossible-path', threwRedact === false);

// ---------------------------------------------------------------------
// 6. listReportFiles() ignores sibling non-report files.
// ---------------------------------------------------------------------
const siblingDir = path.join(workDir, 'sibling-dir');
fs.mkdirSync(siblingDir, { recursive: true });
fs.writeFileSync(path.join(siblingDir, 'coder-supervisor.log'), 'not a report');
fs.writeFileSync(path.join(siblingDir, 'coder-journal.log'), 'not a report either');
writeReportFile(siblingDir, 'report.20260905.300000.9999.0.001.json', JSON.stringify({ ok: true }));
const listed = reportGuard.listReportFiles(siblingDir);
check('list-report-files-count-is-exactly-one', listed.length === 1);
check('list-report-files-ignores-supervisor-log', !listed.some((f) => f.endsWith('coder-supervisor.log')));
check('list-report-files-ignores-journal-log', !listed.some((f) => f.endsWith('coder-journal.log')));

if (failCount > 0) {
  process.exit(1);
}
console.log('HARNESS-ALL-PASS');
HARNESSEOF

set +e
HARNESS_OUTPUT="$(node "$WORK_DIR/harness.cjs" "$REPORT_GUARD" "$WORK_DIR" 2>&1)"
HARNESS_EXIT=$?
set -e

printf '%s\n' "$HARNESS_OUTPUT"

if [ "$HARNESS_EXIT" -ne 0 ]; then
  echo "FAIL: report-guard.cjs harness reported failures (see PASS/FAIL lines above)" >&2
  exit 1
fi

case "$HARNESS_OUTPUT" in
  *HARNESS-ALL-PASS*) : ;;
  *) echo "FAIL: harness did not print HARNESS-ALL-PASS" >&2; exit 1 ;;
esac

echo "OK: report-guard.cjs exec-argv detection + redaction + retention (count and byte cap) + never-throws all passed"
