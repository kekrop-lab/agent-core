/*
 * Table-driven cases for dispatch-guard.cjs's leg 4 (#695) and its helper
 * tooling/hooks/mcp-server-liveness.cjs, driven by tests/dispatch-guard.test.sh.
 * A .cjs harness rather than shell because a "live" launch needs a pid that
 * is alive for the whole run AND is a real OS pid: under Git Bash `$$` is an
 * MSYS pid Node cannot probe. This process's own `process.pid` is exactly that;
 * a "dead" pid is a child that has already exited (spawnSync waited for it).
 *
 * Usage: node tests/lib/dispatch-guard-liveness-cases.cjs <hook-path> <liveness-module-path>
 * Prints one FAIL line per failed case to stderr; exit 1 if any failed, else 0.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { reached } = require('./case-guard.cjs');

const hook = process.argv[2];
const livenessPath = process.argv[3];
const liveness = require(path.resolve(livenessPath));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-liveness-'));
let failed = 0;
function fail(msg) {
  failed++;
  process.stderr.write('FAIL: ' + msg + '\n');
}

// A pid that provably existed and is gone: spawnSync returns only after exit.
const deadPid = Number(
  spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout,
);
const livePid = process.pid;
if (!deadPid || deadPid === livePid) {
  fail('harness could not obtain a dead pid');
  process.exit(1);
}

function start(ts, sup, child) {
  return ts + ' [supervisor] starting supervisor_pid=' + sup + ' parent_pid=1 child_pid=' + child +
    ' child=C:\\x y\\server.cjs role=coder report_flags=--report-on-fatalerror';
}
function beat(ts, sup, child) {
  return ts + ' [supervisor] heartbeat supervisor_pid=' + sup + ' child_pid=' + child;
}
function exited(ts, sup, child) {
  return ts + ' [supervisor] child exited supervisor_pid=' + sup + ' child_pid=' + child + ' code=0 signal=none';
}

// Writes `files` ({ 'coder-supervisor.log': [lines] }) into a fresh project root; returns its path.
let n = 0;
function project(files) {
  const root = path.join(work, 'p' + n++);
  const dir = path.join(root, '.claude', 'logs', 'mcp-gitlab');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, lines] of Object.entries(files || {})) fs.writeFileSync(path.join(dir, name), lines.join('\n') + '\n');
  return root;
}

const PAYLOAD = JSON.stringify({
  tool_name: 'Agent',
  tool_input: { subagent_type: 'coder', description: 'coder \u00b7 #1 \u00b7 x', isolation: 'worktree' },
});

function runHook(root, extraEnv, payload) {
  const env = Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: root, RULE_HIT_JOURNAL_DIR: path.join(root, 'hits') }, extraEnv || {});
  delete env.MCP_GITLAB_LOG_DIR;
  if (extraEnv && extraEnv.MCP_GITLAB_LOG_DIR) env.MCP_GITLAB_LOG_DIR = extraEnv.MCP_GITLAB_LOG_DIR;
  const r = spawnSync(process.execPath, [hook], { input: payload || PAYLOAD, encoding: 'utf8', env });
  return r.stdout || '';
}

function expectHook(label, root, expected, extraEnv, payload) {
  const out = runHook(root, extraEnv, payload);
  const denied = out.includes('"permissionDecision":"deny"');
  if (expected === 'deny' && !denied) fail(label + ': expected deny, got [' + out + ']');
  if (expected === 'allow' && out !== '') fail(label + ': expected allow (empty), got [' + out + ']');
  return out;
}

const T = '2026-10-01T10:00:00.000Z';
const T2 = '2026-10-01T11:00:00.000Z';

// --- hook level -----------------------------------------------------------
expectHook('no-log-dir/allow', project({}), 'allow');

expectHook('live-launch/allow', project({ 'coder-supervisor.log': [start(T, livePid, livePid)] }), 'allow');

const deadRoot = project({ 'coder-supervisor.log': [start(T, deadPid, deadPid), beat(T2, deadPid, deadPid)] });
const deadOut = expectHook('dead-launch-no-exit-line (abrupt kill)/deny', deadRoot, 'deny');
// The deny must be journalled under its registered rule id (rule-hit registry).
try {
  const hits = fs.readFileSync(path.join(deadRoot, 'hits', 'rule-hits.jsonl'), 'utf8');
  if (!hits.includes('dispatch-guard:mcp-server-down')) fail('rule-hit journal lacks dispatch-guard:mcp-server-down, got [' + hits + ']');
} catch (e) {
  fail('rule-hit journal not readable after the dead-server deny: ' + e.message);
}
if (!deadOut.includes('mcp-gitlab-coder') || !deadOut.includes('killed abruptly')) {
  fail('deny message must name the server and the abrupt-kill reading, got [' + deadOut + ']');
}

const crashOut = expectHook(
  'dead-launch-with-exit-line (crash/disconnect)/deny',
  project({ 'coder-supervisor.log': [start(T, deadPid, deadPid), exited(T2, deadPid, deadPid)] }),
  'deny',
);
if (!crashOut.includes('child exited')) fail('deny message must carry the exit reading, got [' + crashOut + ']');

// The measured shape: a short-lived launch (e.g. a probe) wrote a NEWER dead
// line while the real session's server kept running — any live launch allows.
expectHook(
  'older-live-newer-dead (shared log)/allow',
  project({
    'coder-supervisor.log': [start(T, livePid, livePid), start(T2, deadPid, deadPid), exited(T2, deadPid, deadPid)],
  }),
  'allow',
);

// Same pid evidence but the exit line says it ended: pid reuse must not revive it.
expectHook(
  'exit-line-beats-live-pid/deny',
  project({ 'coder-supervisor.log': [start(T, livePid, livePid), exited(T2, livePid, livePid)] }),
  'deny',
);

// `starting` rotated out, only heartbeats of the live launch remain.
expectHook(
  'heartbeat-only-live (starting line rotated away)/allow',
  project({
    'coder-supervisor.log.1': [start(T, deadPid, deadPid), exited(T, deadPid, deadPid)],
    'coder-supervisor.log': [beat(T2, livePid, livePid)],
  }),
  'allow',
);

expectHook(
  'unrelated-log-lines-only/allow',
  project({ 'coder-supervisor.log': ['garbage', T + ' [supervisor] something else entirely'] }),
  'allow',
);

// Per-role: a dead coder log never blocks a reviewer dispatch.
expectHook(
  'other-roles-log-is-dead/allow',
  project({ 'coder-supervisor.log': [start(T, deadPid, deadPid)] }),
  'allow',
  null,
  JSON.stringify({
    tool_name: 'Agent',
    tool_input: { subagent_type: 'reviewer', description: 'reviewer \u00b7 #1 \u00b7 x', isolation: 'worktree' },
  }),
);

// Out of scope entirely: a non-role subagent is never checked, dead log or not.
expectHook(
  'non-role-subagent-with-dead-log/allow',
  project({ 'coder-supervisor.log': [start(T, deadPid, deadPid)] }),
  'allow',
  null,
  JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'general-purpose', description: 'x' } }),
);

// MCP_GITLAB_LOG_DIR wins over the project-relative default, as in log-paths.cjs.
{
  const deadProject = project({ 'coder-supervisor.log': [start(T, deadPid, deadPid)] });
  const liveDir = path.join(project({ 'coder-supervisor.log': [start(T, livePid, livePid)] }), '.claude', 'logs', 'mcp-gitlab');
  expectHook('log-dir-override-live/allow', deadProject, 'allow', { MCP_GITLAB_LOG_DIR: liveDir });
  const deadDir = path.join(deadProject, '.claude', 'logs', 'mcp-gitlab');
  expectHook('log-dir-override-dead/deny', project({}), 'deny', { MCP_GITLAB_LOG_DIR: deadDir });
}

// A grammar failure and a dead server are both reported, never one hiding the other.
{
  const out = expectHook(
    'both-legs-fail/deny',
    project({ 'coder-supervisor.log': [start(T, deadPid, deadPid)] }),
    'deny',
    null,
    JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'coder', description: 'garbage', isolation: 'worktree' } }),
  );
  if (!out.includes('grammar') || !out.includes('server down')) fail('both failures must be named, got [' + out + ']');
}

// --- module level (injected probes) ---------------------------------------
{
  const dir = path.join(project({ 'coder-supervisor.log': [start(T, 111, 222), start(T2, 333, 444)] }), '.claude', 'logs', 'mcp-gitlab');
  const aliveSet = new Set([222]);
  const r = liveness.assessRole('coder', { logDir: dir, isAlive: (p) => aliveSet.has(p) });
  if (r.verdict !== 'alive' || r.launches !== 2) fail('module: older live launch must make the role alive, got ' + JSON.stringify(r));
  const r2 = liveness.assessRole('coder', { logDir: dir, isAlive: () => false });
  if (r2.verdict !== 'dead' || r2.last.childPid !== 444) fail('module: all-dead must report the newest launch, got ' + JSON.stringify(r2));
  const r3 = liveness.assessRole('reviewer', { logDir: dir, isAlive: () => false });
  if (r3.verdict !== 'unknown') fail('module: role without a log must be unknown, got ' + JSON.stringify(r3));
  const r4 = liveness.assessRole('coder', { logDir: dir, readFile: () => { throw new Error('boom'); } });
  if (r4.verdict !== 'unknown') fail('module: unreadable log must be unknown, got ' + JSON.stringify(r4));
  // Active file unreadable (EBUSY) while backups hold only dead launches: incomplete
  // picture, never a refusal.
  const deadBackup = start(T, 5, 6) + '\n';
  const rd = (activeErr) => (p) => {
    if (p.endsWith('.log.1')) return deadBackup;
    if (p.endsWith('.log')) throw Object.assign(new Error('x'), { code: activeErr });
    throw Object.assign(new Error('x'), { code: 'ENOENT' });
  };
  const rb = liveness.assessRole('coder', { logDir: dir, isAlive: () => false, readFile: rd('EBUSY') });
  if (rb.verdict !== 'unknown') fail('module: EBUSY on the active log must be unknown, got ' + JSON.stringify(rb));
  // Active file ENOENT (rotation in flight) with a readable dead backup: also unknown.
  const rc = liveness.assessRole('coder', { logDir: dir, isAlive: () => false, readFile: rd('ENOENT') });
  if (rc.verdict !== 'unknown') fail('module: missing active log must be unknown, got ' + JSON.stringify(rc));
  // EBUSY on a rotated backup while the active file is readable and dead: still incomplete.
  const rf = liveness.assessRole('coder', {
    logDir: dir,
    isAlive: () => false,
    readFile: (p) => {
      if (p.endsWith('.log.2')) throw Object.assign(new Error('x'), { code: 'EBUSY' });
      if (p.endsWith('.log')) return start(T, 5, 6) + '\n';
      throw Object.assign(new Error('x'), { code: 'ENOENT' });
    },
  });
  if (rf.verdict !== 'unknown') fail('module: EBUSY on a backup must be unknown, got ' + JSON.stringify(rf));
  // Missing backups with a readable dead active file remain a real dead verdict.
  const rg = liveness.assessRole('coder', {
    logDir: dir,
    isAlive: () => false,
    readFile: (p) => {
      if (p.endsWith('.log')) return start(T, 5, 6) + '\n';
      throw Object.assign(new Error('x'), { code: 'ENOENT' });
    },
  });
  if (rg.verdict !== 'dead') fail('module: absent backups must not hide a dead verdict, got ' + JSON.stringify(rg));
  // CRLF line endings (a log touched on Windows) parse the same.
  const r5 = liveness.assessRole('coder', {
    logDir: dir,
    isAlive: (p) => p === 7,
    readFile: () => start(T, 6, 7) + '\r\n',
  });
  if (r5.verdict !== 'alive') fail('module: CRLF line must parse, got ' + JSON.stringify(r5));
}

// The default probe really distinguishes a live pid from a gone one.
if (!liveness.defaultIsAlive(livePid)) fail('defaultIsAlive: own pid must be alive');
if (liveness.defaultIsAlive(deadPid)) fail('defaultIsAlive: an exited child pid must not be alive');

try {
  fs.rmSync(work, { recursive: true, force: true });
} catch {
  // scratch cleanup is best-effort
}
reached();
process.exit(failed ? 1 : 0);
