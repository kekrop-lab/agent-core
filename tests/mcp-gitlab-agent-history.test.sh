#!/bin/sh
# Docs facts checked here (docs/report, docs/mcp):
#   REP-TOKEN-21 — the history is the context of the last model request of the entry's own transcript
#   REP-TOKEN-22 — the record's fields, the 300000 threshold and the unmeasured shape
#   MCP-STAT-20 — handoff_accept carries agentHistory for the last entry before the call and never refuses on it
#   MCP-STAT-21 — status_transition, report_append_dispatch and report_patch_dispatch carry closedHistories
#   MCP-STAT-22 — every successful handoff_signal result carries notesRequest
# ---------------------------------------------------------------------------
# Oracle for Task #1485: tooling/mcp-gitlab/tools/lib/agent-history.cjs and the
# five tools that carry its records. Self-contained: a loopback stub GitLab and
# made-up transcripts under a scratch MCP_GITLAB_CLAUDE_PROJECTS_DIR; no real
# network call, no real token. Picked up by the tests/mcp-gitlab-*.test.sh glob.
#
# Usage: sh tests/mcp-gitlab-agent-history.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;
const tool = (name) => require(path.join(toolsDir, name));
const { renderReportComment } = tool('lib/report-schema.cjs');
const history = tool('lib/agent-history.cjs');

const failures = [];
function eq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) failures.push('FAIL [' + label + ']: expected ' + e + ', got ' + a);
}

const projects = path.join(workDir, 'projects');
const subagents = path.join(projects, 'proj', 's1', 'subagents');
fs.mkdirSync(subagents, { recursive: true });

function request(context, extra) {
  return JSON.stringify(Object.assign({
    type: 'assistant',
    message: { id: 'm' + context, usage: { input_tokens: 1, cache_read_input_tokens: context - 3, cache_creation_input_tokens: 2, output_tokens: 7 } },
  }, extra));
}
function transcript(agentId, lines, dir) {
  fs.mkdirSync(dir || subagents, { recursive: true });
  fs.writeFileSync(path.join(dir || subagents, 'agent-' + agentId + '.jsonl'), lines.join('\n'), 'utf8');
}
const zero = JSON.stringify({ type: 'assistant', message: { id: 'z', usage: { input_tokens: 0, output_tokens: 0 } } });
// The LAST request counts, not the largest one and not a sum.
transcript('small', [request(900000), request(300000), '']);
transcript('large', [request(5000), request(300001), '']);
// A harness record with zero usage and a cut-off last line are both passed over.
transcript('cutoff', [request(120000), zero, request(400000).slice(0, 40)]);
// The last request lies more than one read chunk before the end.
transcript('farback', [request(5), request(210000), JSON.stringify({ type: 'user', message: { content: 'x'.repeat(700000) } }), '']);
transcript('empty', [zero, '']);
transcript('twice', [request(10), '']);
transcript('twice', [request(10), ''], path.join(projects, 'other', 's1', 'subagents'));

function entry(seq, agentId, over) {
  return Object.assign({
    seq, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: agentId, session_id: 's1',
    started: '2026-01-01T00:00:00.000Z', ended: null, input: null, output: null, cache_read: null, cache_write: null,
    cache_write_1h: null, tokens: null,
  }, over);
}
const measured = (seq, agentId, tokens, nextRound) =>
  ({ seq, role: 'coder', agentId, historyTokens: tokens, thresholdTokens: 300000, nextRound, unmeasuredReason: null });

// ---- stub GitLab ----------------------------------------------------------
const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';
const items = new Map();
const notes = new Map();
const puts = [];
let notesDown = false;
let noteId = 1;
function seed(iid, labels, dispatches) {
  items.set(iid, { labels: new Set(labels) });
  if (!dispatches) return;
  const report = { schema: 'kekrop-task-report/1', task: iid, issue: null, branch: 'task/' + iid + '-x', mr: null, dispatches, draft: true, adoptionEntryText: null, followUpsText: null };
  notes.set(iid, [{ id: noteId++, body: renderReportComment(report) }]);
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const p = new URL(req.url, 'http://stub.invalid').pathname;
    const send = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'X-Next-Page': '' });
      res.end(JSON.stringify(obj));
    };
    const root = '/api/v4/projects/' + PROJECT_ID;
    if (p === '/api/graphql') {
      const iid = Number(((body.variables || {}).iids || [])[0]);
      const item = items.get(iid);
      const node = item && {
        id: 'gid://gitlab/WorkItem/' + iid, iid: String(iid), title: 't', state: 'OPEN', workItemType: { name: 'Task' },
        widgets: [{ description: 'fixture\n\n```kekrop-depends-on/1\n[]\n```' }, { labels: { nodes: [...item.labels].map((title) => ({ title })) } }],
      };
      return send(200, { data: { project: { workItems: { nodes: node ? [node] : [] } } } });
    }
    if (p === root) return send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
    let m = p.match(/\/issues\/(\d+)$/);
    if (m && req.method === 'PUT') {
      puts.push(Number(m[1]));
      const item = items.get(Number(m[1]));
      for (const l of (body.remove_labels || '').split(',')) item.labels.delete(l);
      for (const l of (body.add_labels || '').split(',')) if (l) item.labels.add(l);
      return send(200, { iid: Number(m[1]), labels: [...item.labels] });
    }
    if (m) return send(200, { iid: Number(m[1]), labels: [...items.get(Number(m[1])).labels], description: '' });
    if (/resource_label_events$/.test(p) || /merge_requests$/.test(p)) return send(200, []);
    m = p.match(/\/issues\/(\d+)\/notes(?:\/(\d+))?$/);
    if (m) {
      if (notesDown) return send(403, { message: 'stub' });
      const list = notes.get(Number(m[1])) || [];
      if (!m[2]) return send(200, list);
      const note = list.find((n) => n.id === Number(m[2]));
      if (req.method === 'PUT') note.body = body.body;
      return send(200, note);
    }
    return send(404, { message: 'stub: ' + req.method + ' ' + p });
  });
});

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const secrets = path.join(workDir, 'secrets');
  fs.mkdirSync(secrets);
  fs.writeFileSync(path.join(secrets, 'architect.pat'), 'test-stub-token-agent-history-1234567890\n');
  const config = path.join(workDir, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ schema: 'kekrop-mcp-gitlab-config/1', host: 'http://example.invalid', projectPath: FULL_PATH, projectId: PROJECT_ID, defaultBranch: 'master', labels: { repo: 'repo::x' }, roles: {}, naming: {} }));
  Object.assign(process.env, {
    MCP_GITLAB_HOST: 'http://127.0.0.1:' + server.address().port, MCP_GITLAB_PROJECT_ID: String(PROJECT_ID),
    MCP_GITLAB_ROLE: 'architect', MCP_GITLAB_SECRETS_DIR: secrets, MCP_GITLAB_PROJECT_CONFIG: config,
    MCP_GITLAB_CLAUDE_PROJECTS_DIR: projects, CLAUDE_CODE_SESSION_ID: 's1',
  });
  tool('../context.cjs').loadAndCacheProjectConfig();
  const call = async (name, args) => {
    const res = await tool(name + '.cjs').handler(args);
    if (res.isError) throw new Error(name + ' refused: ' + res.content[0].text);
    return JSON.parse(res.content[0].text);
  };

  // ---- the record itself (REP-TOKEN-21/22)
  eq('at the threshold', history.historyRecord(entry(1, 'small')), measured(1, 'small', 300000, 'resume'));
  eq('above the threshold', history.historyRecord(entry(2, 'large')), measured(2, 'large', 300001, 'fresh'));
  eq('cut-off last line', history.historyRecord(entry(3, 'cutoff')), measured(3, 'cutoff', 120000, 'resume'));
  eq('beyond one chunk', history.historyRecord(entry(4, 'farback')), measured(4, 'farback', 210000, 'resume'));
  for (const [label, d] of [['no entry', null], ['no agent_id', entry(5, undefined)], ['no transcript', entry(6, 'gone')], ['two transcripts', entry(7, 'twice', { session_id: null })], ['no request', entry(8, 'empty')]]) {
    const r = history.historyRecord(d);
    eq(label, [r.seq, r.historyTokens, r.thresholdTokens, r.nextRound, typeof r.unmeasuredReason], [d ? d.seq : null, null, 300000, 'resume', 'string']);
  }

  // ---- handoff_accept (MCP-STAT-20)
  const done = ['kind::chore', 'status::impl', 'handoff::done'];
  seed(1, done, [entry(1, 'large'), entry(2, 'small')]);
  seed(2, done, [entry(1, 'large')]);
  seed(3, done, [entry(1, 'gone')]);
  seed(4, done);
  const accept = (iid) => call('handoff-accept', { iid, to: 'status::review', notDispatching: 'fixture' });
  eq('accept below: highest seq', (await accept(1)).agentHistory, measured(2, 'small', 300000, 'resume'));
  eq('accept above', (await accept(2)).agentHistory, measured(1, 'large', 300001, 'fresh'));
  const absent = await accept(3);
  eq('accept absent', [absent.handoffAccepted, absent.agentHistory.historyTokens, absent.agentHistory.nextRound], [true, null, 'resume']);
  const park = (iid) => call('handoff-accept', { iid, to: 'status::awaiting-answer' });
  const noReport = await park(4);
  eq('accept without report', [noReport.agentHistory.seq, noReport.agentHistory.agentId, noReport.agentHistory.nextRound], [null, null, 'resume']);
  seed(5, done, [entry(1, 'large')]);
  notesDown = true;
  const unreadable = await park(5);
  notesDown = false;
  eq('accept, report unreadable', [unreadable.handoffAccepted, unreadable.agentHistory.historyTokens], [true, null]);
  eq('every accept wrote its labels', puts, [1, 2, 3, 4, 5]);
  seed(6, done, [entry(1, 'large')]);
  const dispatch = { role: 'coder', kind: 'rework', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'small' };
  const opened = await call('handoff-accept', { iid: 6, to: 'status::review', dispatch, overrideModel: 'fixture' });
  eq('accept opening a round names the accepted one', opened.agentHistory, measured(1, 'large', 300001, 'fresh'));

  // ---- closedHistories (MCP-STAT-21)
  seed(7, ['kind::chore', 'status::ready'], [entry(1, 'small', { ended: '2026-01-01T00:01:00.000Z' }), entry(2, 'large'), entry(3, 'gone')]);
  const moved = await call('status-transition', { iid: 7, to: 'status::impl', notDispatching: 'fixture' });
  eq('status_transition closed entries', moved.closedHistories.map((r) => [r.seq, r.historyTokens, r.nextRound]), [[2, 300001, 'fresh'], [3, null, 'resume']]);
  seed(11, ['kind::chore', 'status::backlog']);
  const back = await call('status-transition', { iid: 11, to: 'status::planning' });
  eq('status_transition closing none', back.closedHistories, []);
  seed(8, ['kind::chore', 'status::impl'], [entry(1, 'large')]);
  const appended = await call('report-append-dispatch', { taskIid: 8, entry: dispatch, overrideModel: 'fixture' });
  eq('report_append_dispatch', appended.closedHistories, [measured(1, 'large', 300001, 'fresh')]);
  const closed = await call('report-patch-dispatch', { taskIid: 8, seq: 2, patch: { close: true } });
  eq('report_patch_dispatch close', closed.closedHistories, [measured(2, 'small', 300000, 'resume')]);
  const split = { input: 1, output: 1, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 2 };
  eq('report_patch_dispatch split only', (await call('report-patch-dispatch', { taskIid: 8, seq: 2, patch: split })).closedHistories, []);

  // ---- notesRequest (MCP-STAT-22)
  for (const [iid, kind] of [[9, 'done'], [10, 'question']]) {
    seed(iid, ['kind::chore', 'status::impl']);
    const first = await call('handoff-signal', { taskIid: iid, kind });
    const again = await call('handoff-signal', { taskIid: iid, kind });
    eq('notes asked, ' + kind, /decided and why.*tried and dropped.*no notes when there is nothing/.test(first.notesRequest), true);
    eq('notes allowed after the status line, ' + kind, /allowed after a status line your contract fixes/.test(first.notesRequest), true);
    eq('notes asked again, ' + kind, [again.alreadySignalled, again.notesRequest], [true, first.notesRequest]);
  }

  server.close();
  if (failures.length) {
    process.stderr.write(failures.join('\n') + '\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write('OK: agent history record, handoff_accept, closedHistories and notesRequest cases passed\n');
}

main().catch((e) => {
  process.stderr.write('ERROR: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
