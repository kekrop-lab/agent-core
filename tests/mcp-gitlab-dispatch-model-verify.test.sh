#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-DISP-19 - a declared dispatch model is checked against the role's pinned model alias; a mismatch is refused, an override is recorded
#   REP-DISP-20 - the model a sub-agent transcript records is compared with the stored entry when the window becomes measurable; a difference is corrected on the record
#   REP-DISP-21 - a model that cannot be verified is accepted as declared and the result says so
#   REP-DISP-22 - overrideModel {reason} is the recorded way past a refused model; the entry carries modelOverride
#
# MCP facts checked here (docs/mcp/*.md):
#   MCP-REP-17 - MCP_GITLAB_AGENTS_DIR moves the agent-definition directory the model pin is read from
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #811: the dispatch tools no longer take the declared
# model on trust. Covers:
#   tooling/mcp-gitlab/tools/lib/model-pin.cjs            (pinned-model lookup, the decision, the override)
#   tooling/mcp-gitlab/tools/report-append-dispatch.cjs   (entry.model checked, overrideModel)
#   tooling/mcp-gitlab/tools/status-transition.cjs        (dispatch.model checked, overrideModel)
#   tooling/mcp-gitlab/tools/handoff-accept.cjs           (dispatch.model checked, overrideModel)
#   tooling/mcp-gitlab/tools/lib/token-split-resolve.cjs  (transcript model compared, correction recorded)
#
# Deliberately at the repository ROOT, outside every vendored layer. Picked up
# automatically by the shared tests-core CI job via its tests/mcp-gitlab-*.test.sh
# glob. Self-contained: a stub HTTP server on loopback, no real network, no token; the
# agent definitions and the local Claude projects tree are scratch fixtures
# (MCP_GITLAB_AGENTS_DIR, MCP_GITLAB_CLAUDE_PROJECTS_DIR).
#
# Scenarios:
#   1. report_append_dispatch, coder pinned to sonnet: declared opus is refused naming
#      coder, opus and sonnet, nothing written (the reproduction of the unfixed defect:
#      before the fix this call succeeded and the report stored opus)
#   2. declared sonnet passes, status "verified", no modelOverride on the entry
#   3. declared opus with overrideModel passes, the entry records modelOverride
#      (reason, declared, pinned, at), status "overridden"; an empty reason is refused
#   4. no agent definition, or a "model: inherit" definition: accepted as declared,
#      status "unverified" and the result says the model could not be verified
#   5. status_transition and handoff_accept: the same refusal with no label PUT and no
#      report write (handoff::done kept), a pass on sonnet, a pass with the override
#   6. window becoming measurable: a transcript recording claude-sonnet-5-5 for an entry
#      stored as opus yields exactly one corrections entry (from kept, reason "measured
#      from the sub-agent transcript"); a matching entry yields none; a transcript with
#      no model field leaves the entry untouched and is listed as unverified; an entry
#      resolved without an agent_id (role-keyed) is listed as unverified too
#   7. MCP_GITLAB_AGENTS_DIR moves the pin; a missing directory is unverified (MCP-REP-17)
#
# Usage: sh tests/mcp-gitlab-dispatch-model-verify.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-dispatch-model-verify-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: no shell expansion of the Node source.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-model-verify-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}
function assertEq(label, actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

const statusTransition = require(path.join(toolsDir, 'status-transition.cjs'));
const handoffAccept = require(path.join(toolsDir, 'handoff-accept.cjs'));
const appendDispatch = require(path.join(toolsDir, 'report-append-dispatch.cjs'));
const { renderReportComment, findReportNote } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));

const textOf = (res) => res.content[0].text;
function J(t) {
  try { return JSON.parse(t); } catch (e) { fail('json', t); return {}; }
}

const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
const items = new Map();
const notesByIssue = new Map();
let nextNoteId = 1000;

const SONNET = { family: 'sonnet', id: 'claude-sonnet-5-5' };
const OPUS = { family: 'opus', id: 'claude-opus-5-5' };

function entry(seq, role, model, agentId, sessionId) {
  return {
    seq,
    role,
    kind: 'initial',
    model,
    agent_id: agentId,
    session_id: sessionId,
    started: '2026-10-01T10:00:00.000Z',
    ended: '2026-10-01T10:30:00.000Z',
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  };
}

function seedTask(iid, labels, dispatches) {
  const description = policy.renderDescription({ summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn: [] });
  if (!description.ok) throw new Error('fixture: renderDescription failed');
  items.set(iid, { iid, gid: 'gid://gitlab/WorkItem/' + iid, title: 'task ' + iid, state: 'opened', description: description.text, labels: new Set(labels) });
  const reportNote = {
    id: nextNoteId++,
    body: renderReportComment({
      schema: 'kekrop-task-report/1',
      task: iid,
      issue: null,
      branch: 'task/' + iid + '-fixture',
      mr: null,
      dispatches,
      draft: true,
      adoptionEntryText: null,
      followUpsText: null,
    }),
  };
  notesByIssue.set(iid, [reportNote]);
}

const reportOf = (iid) => findReportNote(notesByIssue.get(iid)).report;

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: item.title,
    state: 'OPEN',
    workItemType: { name: 'Task' },
    widgets: [{ description: item.description }, { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } }],
  };
}

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};
  if (q.indexOf('workItemTypes') !== -1) {
    return { data: { project: { workItemTypes: { nodes: [{ id: TYPE_GIDS.Issue, name: 'Issue' }, { id: TYPE_GIDS.Task, name: 'Task' }] } } } };
  }
  if (q.indexOf('workItems(iids') !== -1) {
    const iids = (variables.iids || []).map(Number);
    return { data: { project: { workItems: { nodes: iids.map((i) => items.get(i)).filter(Boolean).map(shapeNode) } } } };
  }
  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

const requestLog = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const pathname = new URL(req.url, 'http://stub.invalid').pathname;
    let parsedBody = {};
    if (bodyText) {
      try { parsedBody = JSON.parse(bodyText); } catch (e) { parsedBody = {}; }
    }
    requestLog.push({ method: req.method, pathname, body: parsedBody });
    const send = (status, obj, h) => {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, h));
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'POST' && pathname === '/api/graphql') return send(200, handleGraphQL(parsedBody));
    const base = '/api/v4/projects/' + PROJECT_ID;
    if (req.method === 'GET' && pathname === base) return send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
    const issueMatch = pathname.match(new RegExp('^' + base.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const item = items.get(Number(issueMatch[1]));
      if (!item) return send(404, { message: '404 Issue Not Found' });
      if (req.method === 'GET') return send(200, { iid: item.iid, title: item.title, state: item.state });
      if (req.method === 'PUT') {
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') parsedBody.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        return send(200, { iid: item.iid, title: item.title, state: item.state, labels: Array.from(item.labels) });
      }
    }
    const collection = pathname.match(new RegExp('^' + base.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'));
    if (collection && req.method === 'GET') return send(200, notesByIssue.get(Number(collection[1])) || [], { 'X-Next-Page': '' });
    const noteItem = pathname.match(new RegExp('^' + base.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes\\/(\\d+)$'));
    if (noteItem) {
      const note = (notesByIssue.get(Number(noteItem[1])) || []).find((n) => n.id === Number(noteItem[2]));
      if (!note) return send(404, { message: '404 Note Not Found' });
      if (req.method === 'GET') return send(200, note);
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        return send(200, note);
      }
    }
    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

const notePuts = (iid) => requestLog.filter((r) => r.method === 'PUT' && new RegExp('/issues/' + iid + '/notes/').test(r.pathname)).length;
const labelPuts = (iid) => requestLog.filter((r) => r.method === 'PUT' && new RegExp('/issues/' + iid + '$').test(r.pathname)).length;

async function append(iid, role, model, overrideModel) {
  requestLog.length = 0;
  const args = { taskIid: iid, entry: { role, kind: 'initial', model, agent_id: 'agent-new' } };
  if (overrideModel !== undefined) args.overrideModel = overrideModel;
  const res = await appendDispatch.handler(args);
  return { res, text: textOf(res), puts: notePuts(iid) };
}

async function transition(iid, to, role, model, overrideModel) {
  requestLog.length = 0;
  const args = { iid, to, dispatch: { role, kind: 'initial', model, agent_id: 'agent-new' } };
  if (overrideModel !== undefined) args.overrideModel = overrideModel;
  const res = await statusTransition.handler(args);
  return { res, text: textOf(res), notePuts: notePuts(iid), labelPuts: labelPuts(iid) };
}

async function accept(iid, to, role, model, overrideModel) {
  requestLog.length = 0;
  const args = { iid, to, dispatch: { role, kind: 'initial', model, agent_id: 'agent-new' } };
  if (overrideModel !== undefined) args.overrideModel = overrideModel;
  const res = await handoffAccept.handler(args);
  return { res, text: textOf(res), notePuts: notePuts(iid), labelPuts: labelPuts(iid) };
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const configPath = path.join(workDir, 'model-verify-project-config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  // Agent definitions: coder pins sonnet, qa pins "inherit" (no known family), architect has none.
  const agentsDir = path.join(workDir, 'agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  fs.writeFileSync(path.join(agentsDir, 'coder.md'), '---\nname: coder\ndescription: x\nmodel: sonnet\ntools: Read\n---\nbody\n', 'utf8');
  fs.writeFileSync(path.join(agentsDir, 'qa.md'), '---\nname: qa\nmodel: inherit\n---\nbody\n', 'utf8');
  process.env.MCP_GITLAB_AGENTS_DIR = agentsDir;

  // Local Claude projects tree: one project dir, a journal and three sub-agent transcripts.
  const projectsRoot = path.join(workDir, 'projects');
  const projectDir = path.join(projectsRoot, 'proj1');
  const subDir = path.join(projectDir, 'sess-tx', 'subagents');
  fs.mkdirSync(subDir, { recursive: true });
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = projectsRoot;

  const msg = (id, model) =>
    JSON.stringify({
      message: Object.assign({ id, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 } }, model ? { model } : {}),
      timestamp: '2026-10-01T10:10:00.000Z',
    });
  const transcripts = {
    'agent-mis': msg('m1', 'claude-sonnet-5-5') + '\n' + msg('m2', 'claude-sonnet-5-5') + '\n',
    'agent-same': msg('m1', 'claude-sonnet-5-5') + '\n',
    'agent-nomodel': msg('m1', null) + '\n',
  };
  const journalLines = [];
  for (const [agentId, text] of Object.entries(transcripts)) {
    const file = path.join(subDir, 'agent-' + agentId + '.jsonl');
    fs.writeFileSync(file, text, 'utf8');
    journalLines.push(
      JSON.stringify({
        schema: 'dispatch-token-journal/1',
        ts: '2026-10-01T10:30:00.000Z',
        session_id: 'sess-tx',
        agent_id: agentId,
        agent_type: 'coder',
        description: null,
        task: null,
        role: null,
        kind: null,
        started: null,
        ended: null,
        input: 10,
        output: 5,
        cache_read: 100,
        cache_write: 20,
        cache_write_1h: 0,
        agent_transcript_path: file,
      }),
    );
  }
  // A journal line attributed by task+role (no agent_id on the report entry that will match it): Step 1 resolution.
  journalLines.push(
    JSON.stringify({
      schema: 'dispatch-token-journal/1',
      ts: '2026-10-01T10:30:00.000Z',
      session_id: 'sess-tx',
      agent_id: 'agent-noid-journal',
      agent_type: 'coder',
      description: null,
      task: 913,
      role: 'coder',
      kind: 'initial',
      started: null,
      ended: null,
      input: 10,
      output: 5,
      cache_read: 100,
      cache_write: 20,
      cache_write_1h: 0,
      agent_transcript_path: null,
    }),
  );
  fs.writeFileSync(path.join(projectDir, 'dispatch-token-journal.jsonl'), journalLines.join('\n') + '\n', 'utf8');

  // ---- 1. mismatch refused (REP-DISP-19)
  seedTask(900, ['kind::bug', 'status::impl'], []);
  {
    const a = await append(900, 'coder', OPUS);
    assertTrue('mismatch-refused', a.res.isError === true, 'declared opus for a sonnet-pinned coder must be refused: ' + a.text);
    assertTrue('mismatch-rule', /dispatch-model-mismatch/.test(a.text), a.text);
    assertTrue('mismatch-names-role', /role "coder"/.test(a.text), a.text);
    assertTrue('mismatch-names-declared', /opus/.test(a.text) && /claude-opus-5-5/.test(a.text), a.text);
    assertTrue('mismatch-names-pinned', /pins model "sonnet"/.test(a.text), a.text);
    assertTrue('mismatch-names-override', /overrideModel/.test(a.text), a.text);
    assertEq('mismatch-no-write', a.puts, 0);
    assertEq('mismatch-report-unchanged', reportOf(900).dispatches.length, 0);
  }

  // ---- 2. pinned family passes, verified
  {
    const a = await append(900, 'coder', SONNET);
    assertTrue('match-ok', a.res.isError === false, a.text);
    const body = J(a.text);
    assertEq('match-status', body.modelVerification, { status: 'verified', pinned: 'sonnet' });
    const last = reportOf(900).dispatches.slice(-1)[0];
    assertEq('match-model-stored', last.model, SONNET);
    assertTrue('match-no-override-recorded', last.modelOverride === undefined, JSON.stringify(last));
  }

  // ---- 3. explicit override passes and is recorded; empty reason refused
  {
    const a = await append(900, 'coder', OPUS, { reason: 'user named opus for this round (task comment)' });
    assertTrue('override-ok', a.res.isError === false, a.text);
    assertEq('override-status', J(a.text).modelVerification, { status: 'overridden', pinned: 'sonnet' });
    const last = reportOf(900).dispatches.slice(-1)[0];
    assertEq('override-model-stored', last.model, OPUS);
    assertTrue('override-recorded', last.modelOverride && last.modelOverride.reason === 'user named opus for this round (task comment)', JSON.stringify(last));
    assertEq('override-declared', last.modelOverride.declared, OPUS);
    assertEq('override-pinned', last.modelOverride.pinned, 'sonnet');
    assertTrue('override-stamped', typeof last.modelOverride.at === 'string' && last.modelOverride.at !== '', JSON.stringify(last.modelOverride));

    const empty = await append(900, 'coder', OPUS, { reason: '   ' });
    assertTrue('override-empty-refused', empty.res.isError === true && /dispatch-model-override-invalid/.test(empty.text), empty.text);
    assertEq('override-empty-no-write', empty.puts, 0);

    // An override given while the families agree is ignored and records nothing.
    const ignored = await append(900, 'coder', SONNET, { reason: 'not needed' });
    assertTrue('override-ignored-ok', ignored.res.isError === false, ignored.text);
    assertTrue('override-ignored-not-recorded', reportOf(900).dispatches.slice(-1)[0].modelOverride === undefined, '');
  }

  // ---- 4. cannot be verified: accepted, result says so (REP-DISP-21)
  {
    const noDef = await append(900, 'architect', OPUS);
    assertTrue('nodef-ok', noDef.res.isError === false, noDef.text);
    const v = J(noDef.text).modelVerification;
    assertEq('nodef-status', v.status, 'unverified');
    assertTrue('nodef-says-so', /could not be verified/.test(v.reason), JSON.stringify(v));
    assertEq('nodef-stored-as-declared', reportOf(900).dispatches.slice(-1)[0].model, OPUS);

    const inherit = await append(900, 'qa', OPUS);
    assertTrue('inherit-ok', inherit.res.isError === false, inherit.text);
    assertEq('inherit-status', J(inherit.text).modelVerification.status, 'unverified');

    // A role name that is not a plain token is never turned into a path.
    assertEq('traversal-not-resolved', require(path.join(toolsDir, 'lib', 'model-pin.cjs')).pinnedModelFor('../coder').pinned, false);
  }

  // ---- 5. status_transition and handoff_accept
  {
    seedTask(901, ['kind::bug', 'status::review'], []);
    const refused = await transition(901, 'status::impl', 'coder', OPUS);
    assertTrue('st-refused', refused.res.isError === true && /dispatch-model-mismatch/.test(refused.text), refused.text);
    assertTrue('st-names', /coder/.test(refused.text) && /opus/.test(refused.text) && /sonnet/.test(refused.text), refused.text);
    assertEq('st-no-label-put', refused.labelPuts, 0);
    assertEq('st-no-report-write', refused.notePuts, 0);
    assertTrue('st-label-unchanged', items.get(901).labels.has('status::review') && !items.get(901).labels.has('status::impl'), '');

    const ok = await transition(901, 'status::impl', 'coder', SONNET);
    assertTrue('st-sonnet-ok', ok.res.isError === false, ok.text);
    assertEq('st-sonnet-verification', J(ok.text).modelVerification, { status: 'verified', pinned: 'sonnet' });
    assertTrue('st-moved', items.get(901).labels.has('status::impl'), '');

    seedTask(902, ['kind::bug', 'status::review'], []);
    const ov = await transition(902, 'status::impl', 'coder', OPUS, { reason: 'workflow_overrides.md section 5 names opus' });
    assertTrue('st-override-ok', ov.res.isError === false, ov.text);
    assertEq('st-override-recorded', reportOf(902).dispatches[0].modelOverride.pinned, 'sonnet');

    seedTask(903, ['kind::bug', 'status::review', 'handoff::done'], []);
    const haRefused = await accept(903, 'status::impl', 'coder', OPUS);
    assertTrue('ha-refused', haRefused.res.isError === true && /dispatch-model-mismatch/.test(haRefused.text), haRefused.text);
    assertEq('ha-no-label-put', haRefused.labelPuts, 0);
    assertEq('ha-no-report-write', haRefused.notePuts, 0);
    assertTrue('ha-handoff-done-kept', items.get(903).labels.has('handoff::done'), '');
    const haOv = await accept(903, 'status::impl', 'coder', OPUS, { reason: 'user asked for opus' });
    assertTrue('ha-override-ok', haOv.res.isError === false, haOv.text);
    assertEq('ha-override-recorded', reportOf(903).dispatches[0].modelOverride.reason, 'user asked for opus');
    assertEq('ha-override-status', J(haOv.text).modelVerification.status, 'overridden');
  }

  // ---- 6. the transcript's model against the stored entry (REP-DISP-20 / REP-DISP-21)
  async function sweepWith(iid, agentId, storedModel) {
    seedTask(iid, ['kind::bug', 'status::impl'], [entry(1, 'coder', storedModel, agentId, 'sess-tx')]);
    // Any report-touching call sweeps; the appended architect entry is unverifiable and stays unmeasured.
    const a = await append(iid, 'architect', SONNET);
    assertTrue('sweep-call-ok-' + iid, a.res.isError === false, a.text);
    return { body: J(a.text), report: reportOf(iid) };
  }

  {
    const r = await sweepWith(910, 'agent-mis', OPUS);
    assertEq('corr-resolved', r.body.tokenSplitResolvedSeqs, [1]);
    assertEq('corr-model-updated', r.report.dispatches[0].model, SONNET);
    assertEq('corr-one-entry', (r.report.corrections || []).length, 1);
    const c = r.report.corrections[0];
    assertEq('corr-reason', c.reason, 'measured from the sub-agent transcript');
    assertEq('corr-fields', c.fields, { 'dispatches[1].model': { from: OPUS, to: SONNET } });
    assertTrue('corr-stamped', typeof c.at === 'string' && c.at !== '', JSON.stringify(c));
    assertEq('corr-echo', r.body.modelCorrectedSeqs, [1]);
    assertEq('corr-tokens-still-measured', r.report.dispatches[0].tokens, 135);
  }
  {
    const r = await sweepWith(911, 'agent-same', SONNET);
    assertEq('same-resolved', r.body.tokenSplitResolvedSeqs, [1]);
    assertEq('same-no-correction', r.report.corrections === undefined ? 0 : r.report.corrections.length, 0);
    assertEq('same-model-untouched', r.report.dispatches[0].model, SONNET);
    assertEq('same-not-listed', [r.body.modelCorrectedSeqs, r.body.modelUnverifiedSeqs], [[], []]);
  }
  {
    const r = await sweepWith(912, 'agent-nomodel', OPUS);
    assertEq('nomodel-resolved', r.body.tokenSplitResolvedSeqs, [1]);
    assertEq('nomodel-untouched', r.report.dispatches[0].model, OPUS);
    assertEq('nomodel-no-correction', r.report.corrections === undefined ? 0 : r.report.corrections.length, 0);
    assertEq('nomodel-says-unverified', r.body.modelUnverifiedSeqs, [1]);
  }

  {
    // Role-keyed resolution (no agent_id on the entry): resolved from the journal by task+role; the model cannot be
    // compared, which must be visible as "unverified", never silent.
    const noId = entry(1, 'coder', OPUS, 'x', 'sess-tx');
    delete noId.agent_id;
    delete noId.session_id;
    seedTask(913, ['kind::bug', 'status::impl'], [noId]);
    const a = await append(913, 'architect', SONNET);
    assertTrue('noid-call-ok', a.res.isError === false, a.text);
    const body = J(a.text);
    const rep = reportOf(913);
    assertEq('noid-resolved', body.tokenSplitResolvedSeqs, [1]);
    assertEq('noid-listed-unverified', body.modelUnverifiedSeqs, [1]);
    assertEq('noid-untouched', rep.dispatches[0].model, OPUS);
    assertEq('noid-no-correction', rep.corrections === undefined ? 0 : rep.corrections.length, 0);
  }

  // ---- 7. MCP_GITLAB_AGENTS_DIR moves the pin (MCP-REP-17)
  {
    const altDir = path.join(workDir, 'agents-alt');
    fs.mkdirSync(altDir, { recursive: true });
    fs.writeFileSync(path.join(altDir, 'coder.md'), '---\nname: coder\nmodel: opus\n---\n', 'utf8');
    process.env.MCP_GITLAB_AGENTS_DIR = altDir;
    seedTask(914, ['kind::bug', 'status::impl'], []);
    const ok = await append(914, 'coder', OPUS);
    assertTrue('agentsdir-moved-pin-ok', ok.res.isError === false && J(ok.text).modelVerification.status === 'verified', ok.text);
    const refused = await append(914, 'coder', SONNET);
    assertTrue('agentsdir-moved-pin-refuses', refused.res.isError === true && /pins model "opus"/.test(refused.text), refused.text);
    process.env.MCP_GITLAB_AGENTS_DIR = path.join(workDir, 'no-such-agents');
    const gone = await append(914, 'coder', SONNET);
    assertEq('agentsdir-missing-unverified', J(gone.text).modelVerification.status, 'unverified');
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-dispatch-model-verify.test.sh cases passed (a declared model whose family differs from the ' +
      'role\'s pinned alias is refused naming role, declared and pinned model with nothing written; the pinned family ' +
      'passes as verified; overrideModel passes and is recorded on the entry, an empty reason is refused; a role with ' +
      'no agent definition or an unrecognized alias is accepted and reported as not verifiable; status_transition and ' +
      'handoff_accept refuse with label and report untouched and pass with the override; a transcript recording another ' +
      'model yields exactly one correction keeping the superseded value, a matching one none, a transcript without a ' +
      'model field leaves the entry untouched and reported unverified)\n',
  );
}

main().catch((e) => {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
