#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-MR-56 — the merge tools and pipeline_wait report every leg and their waits
#   MCP-MR-57 — after an abort mr_merge sends no changing request; the aborted calls start no further request
#   MCP-MR-58 — a call older than 900 s changes nothing (rule call-budget)
#   MCP-MR-59 — mr_merge on a merged MR reports it, not an error
#   MCP-MR-60 — one mr_merge per MR at a time (rule already-running), the mark removed in every ending
#   MCP-VAL-10 — progress notifications only with a progress token, strictly increasing, none after the response
#   MCP-VAL-11 — notifications/cancelled and end of input abort; a cancelled request gets no response; the journal says so
# ---------------------------------------------------------------------------
# Oracle for the call lifecycle of server.cjs and tools/mr-merge.cjs (Task #1457): a REAL server.cjs child process over
# stdio against a fake GitLab in this process. Root-level, outside every vendored layer; picked up by the tests-core CI
# glob. A preload in the server process shortens the poll interval and heartbeat and moves its clock (from a file).
# Needs node only; loopback, no real token.
#
# Usage: sh tests/mcp-gitlab-merge-run.test.sh
# Exit: 0 and one OK line on a clean run; every failed case is listed and the exit is non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
export MCP_DIR="$SCRIPT_DIR/../tooling/mcp-gitlab"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-merge-run.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/preload.cjs" <<'NODE_EOF'
'use strict';
const fs = require('fs');
const path = require('path');
const dir = process.env.MCP_DIR;
require(path.join(dir, 'tools', 'lib', 'pipeline-poll.cjs')).MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = Number(process.env.T_POLL_SECONDS || 1);
try {
  require(path.join(dir, 'call-context.cjs')).HEARTBEAT.intervalMs = Number(process.env.T_BEAT_MS || 100);
} catch (_ignored) {
  // no heartbeat to shorten
}
const realNow = Date.now;
Date.now = () => {
  let offset = 0;
  try {
    offset = Number(fs.readFileSync(process.env.T_CLOCK_FILE, 'utf8'));
  } catch (_ignored) {
    offset = 0;
  }
  return realNow() + offset;
};
NODE_EOF

cat > "$WORK_DIR/run.cjs" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const fs = require('fs');
const path = require('path');
const http = require('http');
const cp = require('child_process');

const mcpDir = process.env.MCP_DIR;
const workDir = process.env.WORK_DIR;

let failCount = 0;
const failures = [];
function check(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(label, cond, ms = 8000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting for ' + label);
    await sleep(10);
  }
}

// ---- fake GitLab -----------------------------------------------------------------------------------
const SHA = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
const TIP = '1111111111111111111111111111111111111111';
let mrs;
let requests; // "METHOD path" of every request
let holds; // [{re, waiting: [release]}]
let jobs;
let pipelineStatus;
let brokenMrOnce;
let unplayable;

function reset() {
  mrs = new Map();
  requests = [];
  holds = [];
  jobs = [];
  pipelineStatus = 'success';
  brokenMrOnce = false;
  unplayable = false;
}
function mr(iid, over) {
  const m = Object.assign({
    iid, title: 'Draft: change', description: 'why', state: 'opened', draft: true, source_branch: 'task/1-x', target_branch: 'main',
    labels: ['review::approved'], head_pipeline: { id: 500 + iid, status: 'success', sha: SHA }, sha: SHA,
    diff_refs: { base_sha: 'base-' + iid, head_sha: 'head-' + iid, start_sha: 'start-' + iid },
  }, over);
  mrs.set(iid, m);
  return m;
}
/** Holds every matching request until release(). */
function hold(re) {
  const h = { re, waiting: [], open: false };
  h.release = () => {
    h.open = true;
    h.waiting.splice(0).forEach((f) => f());
  };
  holds.push(h);
  return h;
}
const mutations = () => requests.filter((r) => !r.startsWith('GET '));

function route(method, url, body) {
  const p = url.pathname.replace('/api/v4/projects/1', '');
  let m;
  if ((m = p.match(/^\/merge_requests\/(\d+)$/))) {
    const found = mrs.get(Number(m[1]));
    if (!found) return [404, {}];
    if (method === 'PUT') {
      found.title = body.title;
      found.draft = /^draft:/i.test(body.title);
    } else if (brokenMrOnce) {
      brokenMrOnce = false;
      return [200, null]; // makes the handler throw
    }
    if (pipelineStatus !== 'success') found.head_pipeline.status = pipelineStatus;
    return [200, found];
  }
  if ((m = p.match(/^\/merge_requests\/(\d+)\/merge$/))) {
    const found = mrs.get(Number(m[1]));
    found.state = 'merged';
    found.merge_commit_sha = 'mergesha' + found.iid;
    return [200, found];
  }
  if (p.match(/^\/merge_requests\/\d+\/(discussions|commits|versions)$/)) return [200, []];
  if (p === '/pipelines') return [200, []];
  if (p.match(/^\/pipelines\/\d+$/)) return [200, { id: Number(p.split('/')[2]), status: pipelineStatus }];
  if (p.match(/^\/pipelines\/\d+\/jobs$/)) return [200, jobs];
  if (p.match(/^\/jobs\/\d+\/play$/)) return unplayable ? [400, { message: '400 Bad request - Unplayable Job' }] : [200, {}];
  if (p.match(/^\/jobs\/\d+$/)) return [200, { id: 9, status: 'manual' }];
  if (p === '/repository/branches/main') return [200, { name: 'main', commit: { id: TIP } }];
  if (p === '/repository/compare') return [200, { commits: [], diffs: [] }];
  return [404, { message: 'stub: ' + method + ' ' + p }];
}

const stub = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const line = req.method + ' ' + url.pathname.replace('/api/v4/projects/1', '');
    requests.push(line);
    const h = holds.find((x) => !x.open && x.re.test(line));
    if (h) await new Promise((r) => h.waiting.push(r));
    const text = Buffer.concat(chunks).toString('utf8');
    const [status, obj] = route(req.method, url, text ? JSON.parse(text) : {});
    res.writeHead(status, { 'Content-Type': 'application/json', 'X-Next-Page': '' });
    res.end(JSON.stringify(obj));
  });
});

// ---- the server process ------------------------------------------------------------------------------
let serverCount = 0;
function startServer(options = {}) {
  serverCount += 1;
  const dir = path.join(workDir, 'server' + serverCount);
  fs.mkdirSync(path.join(dir, 'secrets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'secrets', 'architect.pat'), 'stub-token-not-a-secret\n');
  const config = {
    schema: 'kekrop-mcp-gitlab-config/1', host: 'http://example.invalid', projectPath: 'group/project', projectId: 1,
    defaultBranch: 'main', labels: { repo: 'repo::example' }, roles: {}, naming: {},
  };
  if (options.barrier) config.barrier = { jobs: options.barrier };
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
  const clockFile = path.join(dir, 'clock');
  const env = Object.assign({}, process.env, {
    MCP_GITLAB_HOST: 'http://127.0.0.1:' + stub.address().port, MCP_GITLAB_PROJECT_ID: '1', MCP_GITLAB_ROLE: 'architect',
    MCP_GITLAB_SECRETS_DIR: path.join(dir, 'secrets'), MCP_GITLAB_PROJECT_CONFIG: path.join(dir, 'config.json'),
    MCP_GITLAB_LOG_DIR: path.join(dir, 'logs'), T_CLOCK_FILE: clockFile, T_POLL_SECONDS: String(options.pollSeconds || 1),
    T_BEAT_MS: '100',
  });
  const child = cp.spawn(process.execPath, ['--require', path.join(workDir, 'preload.cjs'), path.join(mcpDir, 'server.cjs')], { cwd: dir, env });
  const server = { out: [], raw: '', err: '', exited: false };
  let buffer = '';
  child.stdout.on('data', (d) => {
    server.raw += d;
    buffer += d;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const l of lines) server.out.push(JSON.parse(l));
  });
  child.stderr.on('data', (d) => { server.err += d; });
  child.on('exit', () => { server.exited = true; });
  server.send = (obj) => child.stdin.write(JSON.stringify(Object.assign({ jsonrpc: '2.0' }, obj)) + '\n');
  server.call = (id, name, args, token) => server.send({
    id, method: 'tools/call', params: Object.assign({ name, arguments: args }, token === undefined ? {} : { _meta: { progressToken: token } }),
  });
  server.merge = (id, mrIid, token) => server.call(id, 'mr_merge', { mrIid, requireQaPassed: false }, token);
  server.cancel = (requestId, reason) => server.send({ method: 'notifications/cancelled', params: { requestId, reason } });
  server.response = (id) => server.out.find((f) => f.id === id);
  server.reply = async (id) => {
    await until('response ' + id + ' ' + server.err, () => server.response(id));
    return server.response(id);
  };
  server.text = async (id) => {
    const r = await server.reply(id);
    return r.result ? r.result.content[0].text : JSON.stringify(r.error);
  };
  server.progress = () => server.out.filter((f) => f.method === 'notifications/progress');
  /** A round trip: everything sent before it has been read by the server. */
  server.ping = async () => {
    server.pings = (server.pings || 0) + 1;
    server.send({ id: 'ping' + server.pings, method: 'tools/list' });
    await server.reply('ping' + server.pings);
  };
  server.journal = () => {
    try {
      const logs = path.join(dir, 'logs');
      return fs.readdirSync(logs).filter((f) => f.endsWith('-journal.log'))
        .flatMap((f) => fs.readFileSync(path.join(logs, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
    } catch (_ignored) {
      return [];
    }
  };
  server.setClock = (ms) => fs.writeFileSync(clockFile, String(ms));
  server.end = () => child.stdin.end();
  server.kill = () => child.kill();
  return server;
}

/** Cancels call `id` while the request matching `re` is held, then lets it go; returns what was requested afterwards. */
async function cancelAt(server, re, id, start) {
  const h = hold(re);
  start();
  await until('request ' + re, () => h.waiting.length > 0);
  server.cancel(id, 'gave up');
  await server.ping();
  const seen = requests.length;
  h.release();
  await until('the call to end', () => server.journal().some((l) => l.tool));
  await sleep(150);
  return requests.slice(seen);
}

const cases = [];
const test = (name, fn) => cases.push({ name, fn });

for (const [label, re] of [['mid-reads', /GET .*\/discussions/], ['last-leg', /GET .*\/commits/]]) {
  test('cancel-' + label, async (s) => {
    mr(1);
    const after = await cancelAt(s, re, 1, () => s.merge(1, 1));
    check(label + '-no-request-after', after.length === 0, after.join(', '));
    check(label + '-no-mutation', mutations().length === 0, mutations().join(', '));
    check(label + '-no-response', !s.response(1), JSON.stringify(s.response(1)));
    const line = s.journal().find((l) => l.tool === 'mr_merge');
    check(label + '-journal', line.outcome === 'refusal' && /cancel/i.test(line.reason) && line.reason.includes('gave up'), JSON.stringify(line));
    s.merge(2, 1);
    check(label + '-new-call-runs', (await s.text(2)).startsWith('OK: mr_merge merged !1'), await s.text(2));
  });
}

test('cancel-between-undraft-and-merge', async (s) => {
  mr(1);
  const after = await cancelAt(s, /^PUT \/merge_requests\/1$/, 1, () => s.merge(1, 1));
  check('undraft-then-nothing', after.length === 0 && !requests.some((r) => r.endsWith('/merge')), after.join(', '));
  check('undraft-no-response', !s.response(1), 'answered');
});

test('cancel-after-merge-sent', async (s) => {
  mr(1, { draft: false, title: 'change' });
  await cancelAt(s, /\/merge$/, 1, () => s.merge(1, 1));
  const line = s.journal().find((l) => l.tool === 'mr_merge');
  check('sent-merge-journal-ok', line.outcome === 'ok' && line.reason.includes('gave up'), JSON.stringify(line));
  check('sent-merge-no-response', !s.response(1), 'answered');
  s.merge(2, 1);
  const r = await s.reply(2);
  check('already-merged-is-success', r.result.isError === false && /already merged/.test(r.result.content[0].text) && r.result.content[0].text.includes('mergesha1'), JSON.stringify(r));
  check('already-merged-changes-nothing', mutations().length === 1, mutations().join(', '));
});

test('cancel-before-barrier-play', async (s) => {
  mr(1);
  jobs = [{ id: 9, name: 'barrier', status: 'manual' }];
  await cancelAt(s, /\/jobs$/, 1, () => s.merge(1, 1));
  check('barrier-not-played', mutations().length === 0, mutations().join(', '));
}, );
cases[cases.length - 1].options = { barrier: ['barrier'] };

test('cancel-before-thread-post', async (s) => {
  mr(1);
  jobs = [{ id: 9, name: 'barrier', status: 'failed' }];
  await cancelAt(s, /\/jobs$/, 1, () => s.merge(1, 1));
  check('thread-not-posted', mutations().length === 0, mutations().join(', '));
});
cases[cases.length - 1].options = { barrier: ['barrier'] };

for (const tool of ['mr_merge', 'pipeline_wait']) {
  test('cancel-wakes-the-wait-' + tool, async (s) => {
    mr(1);
    pipelineStatus = 'running';
    mrs.get(1).head_pipeline.status = 'running';
    if (tool === 'mr_merge') s.merge(1, 1, 'tok');
    else s.call(1, 'pipeline_wait', { pipelineId: 501, pollIntervalSeconds: 30, timeoutSeconds: 45 }, 'tok');
    await until('a pipeline poll and a heartbeat', () => s.progress().filter((f) => /waiting/.test(f.params.message)).length >= 3);
    s.cancel(1, 'gave up');
    await until(tool + ' ended at once', () => s.journal().some((l) => l.tool === tool), 5000);
    const seen = requests.length;
    const reported = s.progress().length;
    await sleep(400);
    check(tool + '-no-request-after', requests.length === seen, requests.slice(seen).join(', '));
    check(tool + '-no-progress-after', s.progress().length === reported, 'progress after cancellation');
    check(tool + '-no-response', !s.response(1), 'answered');
    check(tool + '-journal', s.journal().find((l) => l.tool === tool).outcome === 'refusal', JSON.stringify(s.journal()));
  });
  cases[cases.length - 1].options = { pollSeconds: 30 };
}

test('cancel-wakes-the-wait-for-a-pipeline-to-exist', async (s) => {
  mr(1, { head_pipeline: null });
  s.merge(1, 1, 'tok');
  const waits = () => s.progress().filter((f) => f.params.message.startsWith('waiting for a pipeline of ' + SHA));
  await until('repeated waiting reports', () => waits().length >= 3, 5000);
  s.cancel(1, 'gave up');
  await until('the wait ended at once', () => s.journal().some((l) => l.tool === 'mr_merge'), 5000);
  const seen = requests.length;
  await sleep(300);
  check('exist-wait-no-request-after', requests.length === seen && mutations().length === 0, requests.slice(seen).join(', '));
  check('exist-wait-journal', s.journal().find((l) => l.tool === 'mr_merge').outcome === 'refusal', JSON.stringify(s.journal()));
});
cases[cases.length - 1].options = { pollSeconds: 30 };

test('cancel-wakes-job-play-retry', async (s) => {
  unplayable = true;
  s.call(1, 'job_play', { jobId: 9 });
  const plays = () => requests.filter((r) => r === 'POST /jobs/9/play').length;
  await until('third play, a 4 s delay follows', () => plays() === 3);
  await sleep(200);
  s.cancel(1, 'gave up');
  await until('job_play ended at once', () => s.journal().some((l) => l.tool === 'job_play'), 2000);
  const seen = requests.length;
  await sleep(300);
  check('job-play-no-request-after', requests.length === seen && plays() === 3, requests.slice(seen).join(', '));
  check('job-play-no-response', !s.response(1), 'answered');
});

test('already-running-after-cancel', async (s) => {
  mr(1);
  const h = hold(/GET .*\/discussions/);
  s.merge(1, 1);
  await until('first call reading', () => h.waiting.length === 1);
  s.cancel(1, 'gave up');
  s.merge(2, 1);
  const text = await s.text(2);
  check('cancelled-run-is-named', /refused \(already-running\)/.test(text) && /was cancelled/.test(text) && /30 s/.test(text) && /\d{4}-\d\d-\d\dT/.test(text) && /unresolved-threads/.test(text) && !/only after it has returned/.test(text), text);
  h.release();
});

test('cancel-checks-call', async (s) => {
  mr(1);
  const after = await cancelAt(s, /GET .*\/discussions/, 1, () => s.call(1, 'mr_merge_checks', { mrIid: 1, requireQaPassed: false }));
  check('checks-no-request-after', after.length === 0, after.join(', '));
  check('checks-no-response', !s.response(1), 'answered');
});

test('one-run-per-mr', async (s) => {
  mr(1);
  const h = hold(/GET .*\/discussions/);
  s.merge(1, 1);
  await until('first call reading', () => h.waiting.length === 1);
  s.merge(2, 1);
  const second = await s.text(2);
  check('second-refused', /refused \(already-running\)/.test(second) && /\d{4}-\d\d-\d\dT/.test(second) && /unresolved/.test(second), second);
  check('second-did-not-evaluate', requests.filter((r) => r === 'GET /merge_requests/1').length === 1, requests.join(', '));
  s.call(3, 'mr_merge_checks', { mrIid: 1, requireQaPassed: false });
  await until('checks runs beside', () => h.waiting.length === 2);
  h.release();
  check('first-merges', (await s.text(1)).startsWith('OK: mr_merge merged !1'), await s.text(1));
  check('checks-allowed', !/already-running/.test(await s.text(3)), await s.text(3));
  check('one-merge', requests.filter((r) => r.endsWith('/merge')).length === 1, requests.join(', '));
});

test('mark-removed-after-exception', async (s) => {
  mr(1);
  brokenMrOnce = true;
  s.merge(1, 1);
  const r = await s.reply(1);
  check('first-threw', r.error !== undefined, JSON.stringify(r));
  s.merge(2, 1);
  check('after-exception-runs', (await s.text(2)).startsWith('OK: mr_merge merged !1'), await s.text(2));
});

test('finished-unknown-reused-id', async (s) => {
  mr(1);
  mr(2);
  s.cancel(99, 'nothing');
  s.merge(1, 1);
  await s.text(1);
  s.cancel(1, 'late');
  s.cancel('1', 'late');
  await s.ping();
  s.out.length = 0;
  const h = hold(/GET .*\/discussions/);
  s.merge(1, 2);
  await until('reading', () => h.waiting.length === 1);
  s.cancel('1', 'a string is another id');
  await s.ping();
  h.release();
  check('reused-id-answered', (await s.text(1)).startsWith('OK: mr_merge merged !2'), await s.text(1));
});

test('end-of-input', async (s) => {
  mr(1);
  mr(2);
  const h = hold(/GET .*\/discussions/);
  s.merge(1, 1);
  s.merge(2, 2);
  await until('both reading', () => h.waiting.length === 2);
  s.end();
  await until('exit', () => s.exited);
  h.release();
  await sleep(200);
  check('eof-no-mutation', mutations().length === 0, mutations().join(', '));
  const lines = s.journal();
  check('eof-only-disconnect', lines.length === 1 && lines[0].outcome === 'disconnect', JSON.stringify(lines));
});

test('budget', async (s) => {
  mr(1);
  const h = hold(/GET .*\/commits/);
  s.merge(1, 1);
  await until('reading', () => h.waiting.length === 1);
  s.setClock(900000);
  h.release();
  const text = await s.text(1);
  check('budget-refused', /refused \(call-budget\)/.test(text) && /nothing was merged/i.test(text) && /again/.test(text), text);
  check('budget-no-mutation', mutations().length === 0, mutations().join(', '));
  s.merge(2, 1);
  check('budget-next-call-runs', (await s.text(2)).startsWith('OK: mr_merge merged !1'), await s.text(2));
});

test('budget-not-short', async (s) => {
  mr(1);
  const h = hold(/GET .*\/commits/);
  s.merge(1, 1);
  await until('reading', () => h.waiting.length === 1);
  s.setClock(890000);
  h.release();
  check('under-budget-merges', (await s.text(1)).startsWith('OK: mr_merge merged !1'), await s.text(1));
});

test('progress', async (s) => {
  mr(1);
  mr(2);
  s.merge(1, 1, 'tok-1');
  const text = await s.text(1);
  const notes = s.progress();
  const values = notes.map((f) => f.params.progress);
  check('progress-token', notes.length >= 6 && notes.every((f) => f.params.progressToken === 'tok-1' && f.id === undefined), JSON.stringify(notes));
  check('progress-grows', values.every((v, i) => i === 0 || v > values[i - 1]), values.join(','));
  const messages = notes.map((f) => f.params.message).join('|');
  for (const leg of ['pipeline', 'branch-currency', 'barrier', 'approval', 'unresolved-threads', 'closing-keyword', 'merge']) {
    check('progress-leg-' + leg, messages.includes(leg), messages);
  }
  check('progress-before-result', s.out[s.out.length - 1].id === 1, 'a frame after the result');
  const before = s.raw.length;
  s.merge(2, 2);
  await s.text(2);
  const tail = s.raw.slice(before);
  const expected = JSON.stringify({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: s.response(2).result.content[0].text }], isError: false } }) + '\n';
  check('no-token-same-bytes', tail === expected, tail);
  check('no-token-same-text', s.response(2).result.content[0].text.replace(/!2/g, '!1').replace('mergesha2', 'mergesha1') === text, text);
});

test('progress-in-wait', async (s) => {
  mr(1);
  pipelineStatus = 'running';
  mrs.get(1).head_pipeline.status = 'running';
  s.call(1, 'pipeline_wait', { pipelineId: 501, pollIntervalSeconds: 30, timeoutSeconds: 1 }, 7);
  await s.reply(1);
  const notes = s.progress();
  check('wait-heartbeat', notes.length >= 4 && notes.every((f) => f.params.progressToken === 7), JSON.stringify(notes));
  const count = notes.length;
  await sleep(300);
  check('wait-heartbeat-stops', s.progress().length === count, 'progress after the response');
  s.call(2, 'mr_merge_checks', { mrIid: 1, requireQaPassed: false }, 'c');
  await s.reply(2);
  check('checks-reports-legs', s.progress().some((f) => f.params.progressToken === 'c' && f.params.message.includes('closing-keyword')), 'no legs');
});

async function main() {
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  for (const c of cases) {
    reset();
    const server = startServer(c.options);
    try {
      await c.fn(server);
    } catch (err) {
      check(c.name, false, err.message);
    }
    server.kill();
    holds.forEach((h) => h.release());
    await sleep(50);
  }
  stub.closeAllConnections();
  stub.close();
  if (failCount > 0) {
    console.log(failures.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('OK: all mcp-gitlab-merge-run.test.sh cases passed (' + cases.length + ' cases: cancel, end of input, budget, one run per MR, already merged, progress)');
  }
  caseGuard.reached();
}

main();
NODE_EOF

WORK_DIR="$WORK_DIR" node "$WORK_DIR/run.cjs"
