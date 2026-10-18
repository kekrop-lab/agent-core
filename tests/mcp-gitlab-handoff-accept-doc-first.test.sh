#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-STAT-11 — handoff_accept of a change or feature Task with an MR evaluates the doc-first kind, Facts and facts-first legs early and reports violations as warnings
#   MCP-STAT-12 — each warning carries the rule, fact IDs (or commit shas) and fix text the merge refusal would give; a clean Task yields none
#   MCP-STAT-13 — the check never changes the accept and never refuses; an unreadable input yields one "could not run" warning
#   MCP-STAT-14 — a bug or chore Task gets no doc-first evaluation and no warning
#   MCP-STAT-15 — the tool description names the warnings array
# ---------------------------------------------------------------------------
# Oracle for Task #852: tooling/mcp-gitlab/tools/handoff-accept.cjs and
# tools/lib/handoff-doc-first-warnings.cjs. Self-contained: an in-process stub
# GitLab (Node stdlib http, loopback, ephemeral port) answers the work-item
# GraphQL read, the Task/MR/lock/config reads and the coupled label PUT with the
# shapes GitLab returns; no real network call, no real token.
#
# Cases:
#   1. change Task whose head lock adds a fact -> accept succeeds, warnings[]
#      carries doc-first-change-facts naming the added ID, with the Fix text.
#   2. feature Task editing a fact absent from Facts -> warning names that ID.
#   3. feature Task adding no fact -> doc-first-feature-adds-fact warning.
#   4. clean change Task -> warnings is [].
#   5. head lock read fails (500) -> accept succeeds, ONE "could not run" warning.
#   6. bug and chore Tasks -> no doc-first evaluation at all (no MR/lock read).
#   7. change/feature Task with no MR -> no warning, no lock read.
#   8. the tool description names warnings (MCP-STAT-15).
#   9. facts-first leg (#891): a commit touching a fact file and code at once, or code before the
#      first fact commit -> doc-first-facts-first warning naming every offending sha, accept succeeds;
#      a facts-first branch -> no warning.
#
# Usage: sh tests/mcp-gitlab-handoff-accept-doc-first.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -f "$TOOLS_DIR/handoff-accept.cjs" ] || { echo "ERROR: tool not found at $TOOLS_DIR/handoff-accept.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-handoff-doc-first.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const handoffAccept = require(path.join(toolsDir, 'handoff-accept.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-do-not-use-1234567890\n', 'utf8');

const failures = [];
function check(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';
const TASK_IID = 852;
const MR_IID = 891;
const HEAD = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
const BASE = 'b1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
const BRANCH = 'task/852-handoff-accept-docfirst-warnings';

let sc = null;
let log = [];

function lockText(facts) {
  const out = {};
  for (const [id, v] of Object.entries(facts)) out[id] = { fingerprint: v[0], depends: {}, kind: v[1] };
  return JSON.stringify({ version: 1, facts: out, tests: {} }, null, 2) + '\n';
}

function scenario(over) {
  return Object.assign(
    {
      kind: 'kind::change',
      hasMr: true,
      taskFacts: [],
      baseFacts: { 'F-1': ['1'.repeat(16), 'info'] },
      headFacts: { 'F-1': ['2'.repeat(16), 'info'] },
      headLockStatus: 200,
      mrListStatus: 200,
      mrGetStatus: 200,
      commits: [], // oldest first: { id, paths }
    },
    over || {},
  );
}

function changedPaths() {
  return [...new Set(sc.commits.flatMap((c) => c.paths))];
}

function mrObject() {
  return {
    id: MR_IID, iid: MR_IID, title: 'Draft: fixture', state: 'opened', draft: true, source_branch: BRANCH,
    target_branch: 'master', labels: [], sha: HEAD, changes_count: String(changedPaths().length),
    diff_refs: { base_sha: BASE, head_sha: HEAD, start_sha: BASE },
  };
}

function nodeObject() {
  return {
    id: 'gid://gitlab/WorkItem/' + TASK_IID,
    iid: String(TASK_IID),
    title: 'fixture',
    state: 'OPEN',
    workItemType: { name: 'Task' },
    widgets: [
      { description: 'fixture' },
      { labels: { nodes: [sc.kind, 'status::planning', 'handoff::done', 'repo::agent-core'].map((t) => ({ title: t })) } },
      { parent: null, children: { nodes: [] } },
    ],
  };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const p = urlObj.pathname;
    const method = req.method;
    const root = '/api/v4/projects/' + PROJECT_ID;
    log.push(method + ' ' + p);
    function json(status, obj, headers) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
      res.end(JSON.stringify(obj));
    }
    if (p === '/api/graphql' && method === 'POST') {
      return json(200, { data: { project: { workItems: { nodes: [nodeObject()] } } } });
    }
    if (p === root && method === 'GET') return json(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
    if (p === root + '/issues/' + TASK_IID && method === 'PUT') return json(200, { iid: TASK_IID, labels: [] });
    if (p === root + '/issues/' + TASK_IID && method === 'GET') {
      const body = 'fixture task' + (sc.taskFacts.length ? '\n\n```kekrop-facts/1\n' + JSON.stringify(sc.taskFacts) + '\n```' : '');
      return json(200, { iid: TASK_IID, labels: [sc.kind, 'status::planning'], description: body });
    }
    if (p === root + '/issues/' + TASK_IID + '/resource_label_events') return json(200, [], { 'X-Next-Page': '' });
    if (p === root + '/merge_requests' && method === 'GET' && sc.mrListStatus !== 200) return json(sc.mrListStatus, { message: 'stub' });
    if (p === root + '/merge_requests' && method === 'GET') {
      return json(200, sc.hasMr ? [Object.assign({}, mrObject(), { diff_refs: undefined })] : [], { 'X-Next-Page': '' });
    }
    if (p === root + '/merge_requests/' + MR_IID && method === 'GET') {
      return sc.mrGetStatus === 200 ? json(200, mrObject()) : json(sc.mrGetStatus, { message: 'stub' });
    }
    if (p === root + '/merge_requests/' + MR_IID + '/commits') {
      // The API answers newest first.
      return json(200, sc.commits.slice().reverse().map((c) => ({ id: c.id, short_id: c.id.slice(0, 8), title: 't', parent_ids: ['p'], author_email: 'x@x' })), { 'X-Next-Page': '' });
    }
    const cd = p.match(new RegExp('^' + root + '/repository/commits/([0-9a-f]+)/diff$'));
    if (cd) {
      const c = sc.commits.find((x) => x.id === cd[1]);
      return json(200, (c ? c.paths : []).map((x) => ({ new_path: x, old_path: x })), { 'X-Next-Page': '' });
    }
    // The author leg (check 3) resolves the target tip whenever a commit touches a fact file.
    if (p === root + '/repository/branches/master') return json(200, { name: 'master', commit: { id: BASE } });
    if (p === root + '/repository/compare') return json(200, { commits: [], diffs: changedPaths().map((x) => ({ new_path: x, old_path: x })) });
    const f = p.match(new RegExp('^' + root + '/repository/files/(.+)/raw$'));
    if (f) {
      const file = decodeURIComponent(f[1]);
      const ref = urlObj.searchParams.get('ref');
      const raw = (text) => { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
      if (file === '.claude/docs-facts.json') {
        return raw(JSON.stringify({ docsPaths: ['docs'], lockPath: 'docs/facts.lock', translationPath: 'docs-translated', testPaths: ['tests'] }));
      }
      if (file === 'docs/facts.lock') {
        if (ref === HEAD) return sc.headLockStatus === 200 ? raw(lockText(sc.headFacts)) : json(sc.headLockStatus, { message: 'stub' });
        if (ref === BASE) return raw(lockText(sc.baseFacts));
      }
      return json(404, { message: '404 File Not Found' });
    }
    return json(404, { message: 'not found in stub: ' + method + ' ' + p });
  });
});

async function accept(over) {
  sc = scenario(over);
  log = [];
  const res = await handoffAccept.handler({ iid: TASK_IID, to: 'status::ready' });
  const text = res.content[0].text;
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (_e) { parsed = null; }
  return { res, parsed, text, puts: log.filter((l) => l === 'PUT /api/v4/projects/' + PROJECT_ID + '/issues/' + TASK_IID) };
}

const first = (w) => (Array.isArray(w) && w[0]) || {};
const lockReads = () => log.filter((l) => /repository\/files/.test(l)).length;

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  fs.mkdirSync(path.join(workDir, '.claude'), { recursive: true });
  process.chdir(workDir);
  fs.writeFileSync(
    path.join(workDir, '.claude/mcp-gitlab-config.json'),
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: 'master',
      labels: { repo: 'repo::agent-core' },
      roles: { 'tech-writer': { username: 'kekrop-techwriter', patFile: 'x.pat', email: 'kekrop-techwriter@kekrop.local' } },
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = '.claude/mcp-gitlab-config.json';
  ctxLib.loadAndCacheProjectConfig();

  // 1. change adds a fact (and edits a listed one so only the "adds" rule fires).
  let r = await accept({
    kind: 'kind::change',
    taskFacts: ['F-1'],
    headFacts: { 'F-1': ['2'.repeat(16), 'info'], 'F-NEW-1': ['3'.repeat(16), 'info'] },
  });
  check('1-accept-ok', r.res.isError === false && r.parsed && r.parsed.handoffAccepted === true, r.text);
  check('1-one-put', r.puts.length === 1, JSON.stringify(log));
  const w1 = r.parsed && r.parsed.warnings;
  check('1-one-warning', Array.isArray(w1) && w1.length === 1, JSON.stringify(w1));
  check('1-rule', w1 && first(w1).rule === 'doc-first-change-facts', JSON.stringify(w1));
  check('1-names-added-id', w1 && (first(w1).factIds || []).join() === 'F-NEW-1' && /F-NEW-1/.test(first(w1).reason) && /Fix:/.test(first(w1).reason), JSON.stringify(w1));

  // 2. feature edits a fact absent from Facts (it also adds one, so check 12 passes).
  r = await accept({
    kind: 'kind::feature',
    taskFacts: [],
    headFacts: { 'F-1': ['2'.repeat(16), 'info'], 'F-NEW-1': ['3'.repeat(16), 'info'] },
  });
  const w2 = r.parsed && r.parsed.warnings;
  check('2-accept-ok', r.res.isError === false && r.puts.length === 1, r.text);
  check('2-one-warning-names-id', Array.isArray(w2) && w2.length === 1 && first(w2).rule === 'doc-first-change-facts' && (first(w2).factIds || []).join() === 'F-1' && /F-1/.test(first(w2).reason), JSON.stringify(w2));

  // 3. feature adds no fact (edits a listed one).
  r = await accept({ kind: 'kind::feature', taskFacts: ['F-1'] });
  const w3 = r.parsed && r.parsed.warnings;
  check('3-accept-ok', r.res.isError === false && r.puts.length === 1, r.text);
  check('3-check-12-warning', Array.isArray(w3) && w3.length === 1 && first(w3).rule === 'doc-first-feature-adds-fact' && /Fix:/.test(first(w3).reason), JSON.stringify(w3));

  // 4. clean change.
  r = await accept({ kind: 'kind::change', taskFacts: ['F-1'] });
  check('4-clean-no-warnings', r.res.isError === false && r.parsed && Array.isArray(r.parsed.warnings) && r.parsed.warnings.length === 0, r.text);

  // 5. head lock read fails.
  r = await accept({ kind: 'kind::change', taskFacts: ['F-1'], headLockStatus: 500 });
  const w5 = r.parsed && r.parsed.warnings;
  check('5-accept-still-ok', r.res.isError === false && r.parsed && r.parsed.handoffAccepted === true && r.puts.length === 1, r.text);
  check('5-one-could-not-run', Array.isArray(w5) && w5.length === 1 && first(w5).rule === 'doc-first-check-not-run' && /could not run/.test(first(w5).reason), JSON.stringify(w5));

  // 6. bug and chore are not checked at all.
  for (const kind of ['kind::bug', 'kind::chore']) {
    r = await accept({ kind, headFacts: { 'F-1': ['2'.repeat(16), 'info'], 'F-NEW-1': ['3'.repeat(16), 'info'] } });
    check('6-' + kind + '-ok', r.res.isError === false && r.puts.length === 1, r.text);
    check('6-' + kind + '-no-warnings', r.parsed && Array.isArray(r.parsed.warnings) && r.parsed.warnings.length === 0, r.text);
    check('6-' + kind + '-nothing-read', lockReads() === 0 && !log.some((l) => /merge_requests/.test(l)), JSON.stringify(log));
  }

  // 5b. the MR list or the MR read fails: caught by the outer try/catch of docFirstWarnings, not by the legs.
  for (const over of [{ mrListStatus: 500 }, { mrGetStatus: 500 }]) {
    const tag = Object.keys(over)[0];
    r = await accept(Object.assign({ kind: 'kind::feature', taskFacts: ['F-1'] }, over));
    const w5b = r.parsed && r.parsed.warnings;
    check('5b-' + tag + '-accept-ok', r.res.isError === false && r.parsed && r.parsed.handoffAccepted === true && r.puts.length === 1, r.text);
    check('5b-' + tag + '-one-could-not-run', Array.isArray(w5b) && w5b.length === 1 && first(w5b).rule === 'doc-first-check-not-run', JSON.stringify(w5b));
  }

  // 7. no MR yet.
  r = await accept({ kind: 'kind::feature', hasMr: false });
  check('7-no-mr-no-warning', r.res.isError === false && r.parsed.warnings.length === 0 && lockReads() === 0, r.text + JSON.stringify(log));

  // 8. description names warnings.
  check('8-description-names-warnings', /"warnings"/.test(handoffAccept.description) && /never block/.test(handoffAccept.description), handoffAccept.description);

  // 9. facts-first leg (#891, MCP-STAT-11/12). Clean base: the Task lists F-1 and the head lock edits it.
  const SHA1 = 'c1'.repeat(20);
  const SHA2 = 'c2'.repeat(20);
  const SHA3 = 'c3'.repeat(20);
  const base9 = { kind: 'kind::change', taskFacts: ['F-1'] };
  // 9a. one commit touching a fact file and code.
  r = await accept(Object.assign({ commits: [{ id: SHA1, paths: ['docs/a.md', 'src/x.js'] }] }, base9));
  let w9 = r.parsed && r.parsed.warnings;
  check('9a-accept-ok', r.res.isError === false && r.parsed && r.parsed.handoffAccepted === true && r.puts.length === 1, r.text);
  check('9a-one-warning', Array.isArray(w9) && w9.length === 1 && first(w9).rule === 'doc-first-facts-first', JSON.stringify(w9));
  check('9a-names-sha', w9 && (first(w9).commits || []).join() === SHA1 && first(w9).reason.includes(SHA1.slice(0, 8)) && /Fix:/.test(first(w9).reason), JSON.stringify(w9));
  // 9b. code commit before the first fact commit: every offender is listed.
  r = await accept(Object.assign({ commits: [{ id: SHA1, paths: ['src/x.js'] }, { id: SHA2, paths: ['src/y.js'] }, { id: SHA3, paths: ['docs/a.md'] }] }, base9));
  w9 = r.parsed && r.parsed.warnings;
  check('9b-accept-ok', r.res.isError === false && r.puts.length === 1, r.text);
  check('9b-lists-every-offender', Array.isArray(w9) && w9.length === 1 && first(w9).rule === 'doc-first-facts-first' && (first(w9).commits || []).join() === SHA1 + ',' + SHA2, JSON.stringify(w9));
  // 9c. facts first: no warning (a feature Task, with the extra fact the feature kind needs).
  r = await accept({
    kind: 'kind::feature',
    taskFacts: ['F-1'],
    headFacts: { 'F-1': ['2'.repeat(16), 'info'], 'F-NEW-1': ['3'.repeat(16), 'info'] },
    commits: [{ id: SHA1, paths: ['docs/a.md', 'docs/facts.lock'] }, { id: SHA2, paths: ['src/x.js'] }],
  });
  check('9c-accept-ok', r.res.isError === false && r.puts.length === 1, r.text);
  check('9c-no-warning', r.parsed && Array.isArray(r.parsed.warnings) && r.parsed.warnings.length === 0, r.text);
  // 9d. bug Task: the facts-first leg is never evaluated early (MCP-STAT-14).
  r = await accept({ kind: 'kind::bug', commits: [{ id: SHA1, paths: ['docs/a.md', 'src/x.js'] }] });
  check('9d-bug-no-warning', r.parsed && r.parsed.warnings.length === 0 && r.puts.length === 1, r.text);

  server.close();
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('OK: handoff_accept doc-first warnings (cases 1-9)');
}

main().catch((err) => {
  console.error('FATAL: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
