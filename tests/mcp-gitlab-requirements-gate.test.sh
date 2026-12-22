#!/bin/sh
# Docs facts checked here (docs/requirements/analyst.md, docs/mcp/mr.md):
#   REQ-ANL-16 — a commit touching a file of the requirements package by any identity other than the Analyst's is refused under
#                requirements-package-author (the email is roles.analyst.email at the target tip; a commit mixing the package and
#                another fact file is refused); the doc-first author check judges the files outside the package as before
#   REQ-ANL-17 — the package path is read from the config at the target tip (the MR head only when the tip has no docs config); an
#                absent key makes both legs not-applicable, in mr_merge_checks and in mr_merge alike
#   REQ-ANL-18 — an approved requirement whose stamp changed and that is still approved at head is refused under
#                requirements-edit-returns-draft; the status comes from the fact files, never from the lock
#   REQ-ANL-19 — for a kind::requirements Task the chore legs on covered and existing facts leave the facts of the package out
#   MCP-MR-49  — check 4 covers a requirement of the package through a tested fact outside the package that names it in depends
#   MCP-MR-17  — the author check reads the Tech-Writer email at the target tip and leaves a package-only commit to REQ-ANL-16
#   MCP-MR-45  — the package-author leg takes a fact file under EITHER config, and the lock is exempt from the package only under BOTH configs
#   MCP-MR-33  — a chore MR that edits an existing fact is refused, but the package facts of a requirements Task are left out
# ---------------------------------------------------------------------------
# Oracle for the requirements merge-gate legs of tooling/mcp-gitlab/tools/lib/doc-first-gate.cjs, evaluated by mr_merge and
# mr_merge_checks. Self-contained: an in-process stub GitLab (Node stdlib http, loopback, ephemeral port) answers every read the
# legs make with the shapes the real API returns (MR, MR commits, per-commit diff, compare, repository tree, raw files at a ref,
# the Task's labels), driven by one scenario object per case. Every refusal assertion is red on code without the leg.
#
# Deliberately at the repository ROOT, outside every vendored layer. Picked up by the tests-core CI job (tests/mcp-gitlab-*.test.sh
# glob). Runs against the WORKING TREE copy of tooling/mcp-gitlab/ and stack/requirements/layer.json.
#
# Usage: sh tests/mcp-gitlab-requirements-gate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"
LAYER_JSON="$REPO_ROOT/stack/requirements/layer.json"

[ -f "$TOOLS_DIR/lib/doc-first-gate.cjs" ] || { echo "ERROR: module not found at $TOOLS_DIR/lib/doc-first-gate.cjs" >&2; exit 1; }
[ -f "$LAYER_JSON" ] || { echo "ERROR: layer manifest not found at $LAYER_JSON" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-requirements.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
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
const layerJson = process.env.LAYER_JSON;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const mrMergeChecks = require(path.join(toolsDir, 'mr-merge-checks.cjs'));
const mergeGate = require(path.join(toolsDir, 'lib', 'merge-gate.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-do-not-use-1234567890\n', 'utf8');

let failCount = 0;
const failures = [];
function check(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const PROJECT_ID = 1;
const HEAD = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
const BASE = 'b1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
const TIP = '1111111111111111111111111111111111111111';
const TW = 'kekrop-techwriter@kekrop.local';
const ANALYST = 'kekrop-analyst@kekrop.local';
const CODER = 'kekrop-coder@kekrop.local';
const PKG = 'docs/requirements';
const PKG_FILE = PKG + '/shop.md';
const PKG_FILE2 = PKG + '/pay.md';
const IMPL_FILE = 'docs/shop/cart.md';
const LOCK = 'docs/facts.lock';
const PROJECT_CFG_PATH = '.claude/mcp-gitlab-config.json';
const RULE_AUTHOR = 'requirements-package-author';
const RULE_DRAFT = 'requirements-edit-returns-draft';
const FP1 = '1'.repeat(16);
const FP2 = '2'.repeat(16);
const AH1 = 'a'.repeat(16);
const AH2 = 'b'.repeat(16);

const DOCS_CFG = (extra) => JSON.stringify(Object.assign({ docsPaths: ['docs'], lockPath: LOCK, translationPath: 'docs-translated', testPaths: ['tests'], requirements: { path: PKG } }, extra || {}));
const PROJECT_CFG = (roles) => JSON.stringify({ roles });
const ROLES_OK = { 'tech-writer': { username: 'kekrop-techwriter', patFile: 'x.pat', email: TW }, analyst: { username: 'kekrop-analyst', patFile: 'y.pat', email: ANALYST } };

// ---- scenario -----------------------------------------------------------------
let sc = null;
let mergeCalls = 0;

// A fact file of the package: [[id, status]] -> text in the fact format of stack/docs.
function reqFile(list) {
  return list.map(([id, status]) => '### ' + id + ' — A requirement\n- **kind:** req\n- **status:** ' + status + '\n\nThe system does something.\n').join('\n');
}

function lockText(spec) {
  if (spec === null) return null;
  const facts = {};
  for (const [id, v] of Object.entries(spec.facts || {})) {
    facts[id] = { fingerprint: v[0], depends: {}, kind: v[1] };
    if (v[2]) facts[id].assets = v[2];
    for (const dep of v[3] || []) facts[id].depends[dep] = 'a'.repeat(16); // v[3]: the IDs the fact names in depends
  }
  const tests = {};
  for (const [file, ids] of Object.entries(spec.tests || {})) {
    tests[file] = {};
    for (const id of ids) tests[file][id] = 'f'.repeat(16);
  }
  return JSON.stringify({ version: 1, facts, tests }, null, 2) + '\n';
}

function scenario(over) {
  const s = Object.assign(
    {
      branch: 'task/961-requirements',
      taskLabels: ['kind::requirements', 'status::ready'],
      headCfg: DOCS_CFG(), // .claude/docs-facts.json at the MR head
      tipCfg: DOCS_CFG(), // ... at the target tip; null = absent (the MR adopts the docs layer)
      tipRoles: ROLES_OK, // the project config at the target tip
      headRoles: ROLES_OK, // ... at the MR head
      commits: [], // oldest first: {sha, email, paths, merge?}
      headLock: { facts: {}, tests: {} },
      baseLock: { facts: {}, tests: {} },
      pkgHead: {}, // package files at the MR head: { path: text }
      pkgBase: {},
      mrLabels: ['review::approved', 'review::no-behaviour-change'],
      treeStatus: 200,
    },
    over || {},
  );
  const set = new Set();
  for (const c of s.commits) if (!c.merge) for (const p of c.paths) set.add(p);
  s.diffPaths = s.diffPaths || [...set];
  return s;
}

function mrObject(iid) {
  return {
    id: iid,
    iid,
    title: sc.titleSent !== undefined ? sc.titleSent : 'Draft: requirements fixture',
    description: 'fixture',
    state: 'opened',
    draft: sc.titleSent === undefined,
    source_branch: sc.branch,
    target_branch: 'main',
    labels: sc.mrLabels,
    head_pipeline: { id: 900, status: 'success', sha: HEAD },
    sha: HEAD,
    changes_count: String(sc.diffPaths.length),
    diff_refs: { base_sha: BASE, head_sha: HEAD, start_sha: BASE },
  };
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, 'http://127.0.0.1');
  const p = urlObj.pathname;
  const method = req.method;
  const root = '/api/v4/projects/' + PROJECT_ID;
  function json(status, obj, headers) {
    res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
    res.end(JSON.stringify(obj));
  }
  function raw(text) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(text);
  }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (!sc) return json(500, { message: 'no scenario' });
    const refOf = () => urlObj.searchParams.get('ref');
    const pkgAt = (ref) => (ref === HEAD ? sc.pkgHead : ref === BASE ? sc.pkgBase : {});

    if (p === root + '/merge_requests/7' && method === 'GET') return json(200, mrObject(7));
    if (p === root + '/merge_requests/7' && method === 'PUT') {
      let sent = {};
      try { sent = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { sent = {}; }
      sc.titleSent = sent.title;
      return json(200, mrObject(7));
    }
    if (p === root + '/merge_requests/7/merge' && method === 'PUT') {
      mergeCalls += 1;
      return json(200, { state: 'merged', merge_commit_sha: 'm', force_remove_source_branch: true });
    }
    if (p === root + '/pipelines' && method === 'GET') return json(200, [], { 'X-Next-Page': '' });
    if (p === root + '/pipelines/900/jobs') return json(200, [{ id: 1, name: 'e2e', status: 'success' }], { 'X-Next-Page': '' });
    if (p === root + '/merge_requests/7/discussions') return json(200, [], { 'X-Next-Page': '' });
    if (p === root + '/merge_requests/7/commits') {
      const list = sc.commits.slice().reverse().map((c) => ({
        id: c.sha, short_id: c.sha.slice(0, 8), title: 'commit ' + c.sha.slice(0, 8), message: 'commit',
        author_email: c.email, parent_ids: c.merge ? ['p1', 'p2'] : ['p1'],
      }));
      return json(200, list, { 'X-Next-Page': '' });
    }
    const cd = p.match(new RegExp('^' + root + '/repository/commits/([^/]+)/diff$'));
    if (cd) {
      const c = sc.commits.find((x) => x.sha === cd[1]);
      if (!c) return json(500, { message: 'stub: unknown commit ' + cd[1] });
      return json(200, c.paths.map((x) => ({ old_path: x, new_path: x })), { 'X-Next-Page': '' });
    }
    if (p === root + '/repository/branches/main') return json(200, { name: 'main', commit: { id: TIP } });
    if (p === root + '/repository/compare') return json(200, { commits: [], diffs: sc.diffPaths.map((x) => ({ old_path: x, new_path: x })) });
    // Task #1162: the doc-first reader takes the changed paths from the paginated MR diffs.
    if (p === root + '/merge_requests/7/diffs') return json(200, sc.diffPaths.map((x) => ({ old_path: x, new_path: x })), { 'X-Next-Page': '' });
    if (p === root + '/repository/tree') {
      if (sc.treeStatus !== 200) return json(sc.treeStatus, { message: 'stub' });
      const dir = urlObj.searchParams.get('path');
      const files = Object.keys(pkgAt(refOf())).filter((f) => dir === null || f === dir || f.startsWith(dir + '/'));
      // The real tree API answers 404 "Tree Not Found" for a directory absent at the ref.
      if (files.length === 0) return json(404, { message: '404 Tree Not Found' });
      const rows = files.map((f) => ({ id: 'x', name: f.split('/').pop(), type: 'blob', path: f, mode: '100644' }));
      // Both paginations of the real API; a request naming neither gets its whole list on one page.
      const q = Object.fromEntries(urlObj.searchParams);
      const perPage = Math.min(Number(q.per_page) || 20, 100);
      if (q.pagination === 'keyset') {
        const from = q.page_token ? Number(String(q.page_token).slice(2)) : 0;
        const more = from + perPage < rows.length;
        return json(200, rows.slice(from, from + perPage), more ? { Link: '<http://stub.invalid' + p + '?pagination=keyset&page_token=tk' + (from + perPage) + '>; rel="next"' } : {});
      }
      if (q.page !== undefined && rows.length > perPage) {
        const page = Number(q.page);
        return json(200, rows.slice((page - 1) * perPage, page * perPage), { 'X-Next-Page': page * perPage < rows.length ? String(page + 1) : '' });
      }
      return json(200, rows, { 'X-Next-Page': '' });
    }
    const f = p.match(new RegExp('^' + root + '/repository/files/(.+)/raw$'));
    if (f) {
      const file = decodeURIComponent(f[1]);
      const ref = refOf();
      if (file === PROJECT_CFG_PATH) return raw(PROJECT_CFG(ref === HEAD ? sc.headRoles : sc.tipRoles));
      if (file === '.claude/docs-facts.json') {
        if (ref === HEAD) return sc.headCfg === null ? json(404, { message: '404 File Not Found' }) : raw(sc.headCfg);
        return sc.tipCfg === null ? json(404, { message: '404 File Not Found' }) : raw(sc.tipCfg);
      }
      // Task #982: a head config may name another lockPath; the head lock is then served there (sc.headLockPath).
      if (file === (ref === HEAD && sc.headLockPath ? sc.headLockPath : LOCK)) {
        const spec = ref === HEAD ? sc.headLock : ref === BASE ? sc.baseLock : undefined;
        if (spec === undefined || spec === null) return json(404, { message: '404 File Not Found' });
        return raw(lockText(spec));
      }
      const pkg = pkgAt(ref);
      if (Object.prototype.hasOwnProperty.call(pkg, file)) return raw(pkg[file]);
      return json(404, { message: '404 File Not Found' });
    }
    const t = p.match(new RegExp('^' + root + '/issues/(\\d+)$'));
    if (t) return json(200, { iid: Number(t[1]), labels: sc.taskLabels, description: 'fixture task' });
    return json(404, { message: 'not found in stub: ' + method + ' ' + p });
  });
});

const NAMING = { 'extra-branches': ['^hotfix/[a-z0-9-]+$'] };

async function legs(over) {
  sc = scenario(over);
  const { client } = ctxLib.getClient();
  const out = await mergeGate.evaluateDocFirstLegs({ client, projectId: PROJECT_ID, mr: mrObject(7), mrIid: 7, naming: NAMING });
  const byRule = {};
  for (const l of out) byRule[l.leg] = l.result;
  return { out, byRule };
}
const isNA = (r) => r && r.ok === true && r.notApplicable === true;
const isPass = (r) => r && r.ok === true && r.notApplicable !== true;
const isFail = (r) => r && r.ok === false;
function onlyFails(label, byRule, expected) {
  const got = Object.keys(byRule).filter((k) => byRule[k].ok === false).sort().join(',');
  check(label, got === expected.slice().sort().join(','), 'failing legs: [' + got + '] expected [' + expected.join(',') + '] — ' + JSON.stringify(byRule));
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  fs.mkdirSync(path.join(workDir, '.claude', 'stack', 'requirements'), { recursive: true });
  // The consumer selects the layer, so kind::requirements is an accepted kind that follows chore.
  fs.writeFileSync(path.join(workDir, '.claude', 'instructions.yml'), '# layers: core,tooling,stack/docs,stack/requirements\n', 'utf8');
  fs.copyFileSync(layerJson, path.join(workDir, '.claude', 'stack', 'requirements', 'layer.json'));
  process.chdir(workDir);
  fs.writeFileSync(
    path.join(workDir, PROJECT_CFG_PATH),
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1', host: 'http://example.invalid', projectPath: 'group/project', projectId: PROJECT_ID,
      defaultBranch: 'main', labels: { repo: 'repo::example' },
      roles: { 'tech-writer': { username: 'kekrop-techwriter', patFile: 'x.pat', email: TW } },
      naming: NAMING, barrier: { jobs: ['e2e'] },
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = PROJECT_CFG_PATH;
  ctxLib.loadAndCacheProjectConfig();

  const analystCommit = { sha: 'c1', email: ANALYST, paths: [PKG_FILE] };

  // ============ REQ-ANL-16: who may commit a file of the package ====================
  {
    let r = await legs({ commits: [analystCommit] });
    onlyFails('REQ-ANL-16 the Analyst may commit a package file', r.byRule, []);
    check('REQ-ANL-16 the leg ran (a pass, not a skip)', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    check('REQ-ANL-16 the doc-first author check demands no Tech-Writer for a package-only commit (MCP-MR-17)', isPass(r.byRule['doc-first-author']) && r.byRule['doc-first-author'].factFileCommits === 0, JSON.stringify(r.byRule['doc-first-author']));

    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    check('REQ-ANL-16 a package commit by the Tech-Writer identity is refused', isFail(r.byRule[RULE_AUTHOR]) && r.byRule[RULE_AUTHOR].rule === RULE_AUTHOR, JSON.stringify(r.byRule[RULE_AUTHOR]));
    check('REQ-ANL-16 the refusal names the commit and the file', /c1/.test(r.byRule[RULE_AUTHOR].reason) && r.byRule[RULE_AUTHOR].reason.includes(PKG_FILE) && r.byRule[RULE_AUTHOR].reason.includes(TW), r.byRule[RULE_AUTHOR].reason);
    onlyFails('REQ-ANL-16 only the package leg refuses it (check 3 is not asked about package files)', r.byRule, [RULE_AUTHOR]);

    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [PKG_FILE2] }] });
    check('REQ-ANL-16 any other identity is refused too', isFail(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    r = await legs({ commits: [{ sha: 'c1', email: ANALYST, paths: [PKG_FILE] }, { sha: 'c2', email: TW, paths: [PKG_FILE2] }] });
    check('REQ-ANL-16 every package commit is judged, and the refusal names the offending one', isFail(r.byRule[RULE_AUTHOR]) && /c2/.test(r.byRule[RULE_AUTHOR].reason) && !/c1 /.test(r.byRule[RULE_AUTHOR].reason), JSON.stringify(r.byRule[RULE_AUTHOR]));

    r = await legs({ commits: [{ sha: 'c1', email: ANALYST.toUpperCase(), paths: [PKG_FILE] }] });
    check('REQ-ANL-16 the email is compared lower-cased', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // ... on both sides: a mixed-case address in the config matches the lower-case author, and the reverse.
    const mixedRoles = Object.assign({}, ROLES_OK, { analyst: { username: 'kekrop-analyst', patFile: 'y.pat', email: 'KeKrop-Analyst@Kekrop.Local' } });
    r = await legs({ commits: [analystCommit], tipRoles: mixedRoles });
    check('REQ-ANL-16 a mixed-case configured email matches a lower-case author', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    r = await legs({ commits: [{ sha: 'c1', email: 'KeKrop-Analyst@Kekrop.Local', paths: [PKG_FILE] }], tipRoles: mixedRoles });
    check('REQ-ANL-16 and a mixed-case author matches a mixed-case configured email', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // A package path that covers the lock: a lock-only commit is no package commit, whoever authored it.
    r = await legs({ headCfg: DOCS_CFG({ requirements: { path: 'docs' } }), tipCfg: DOCS_CFG({ requirements: { path: 'docs' } }), commits: [{ sha: 'c1', email: TW, paths: [LOCK] }] });
    check('REQ-ANL-16 the lock is not a package file even where the package path covers it', isPass(r.byRule[RULE_AUTHOR]) && r.byRule[RULE_AUTHOR].packageCommits === 0, JSON.stringify(r.byRule[RULE_AUTHOR]));

    // A commit touching both the package and another fact file is refused, whoever authored it.
    r = await legs({ commits: [{ sha: 'c1', email: ANALYST, paths: [PKG_FILE, IMPL_FILE] }] });
    check('REQ-ANL-16 a commit mixing the package and another fact file is refused', isFail(r.byRule[RULE_AUTHOR]) && /both/.test(r.byRule[RULE_AUTHOR].reason) && r.byRule[RULE_AUTHOR].reason.includes(IMPL_FILE), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // The doc-first author check still judges the files outside the package as before.
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [IMPL_FILE] }] });
    onlyFails('REQ-ANL-16 an implementation fact commit by the Tech-Writer passes as before', r.byRule, []);
    check('REQ-ANL-16 and the package leg has nothing to judge', isPass(r.byRule[RULE_AUTHOR]) && r.byRule[RULE_AUTHOR].packageCommits === 0, JSON.stringify(r.byRule[RULE_AUTHOR]));
    r = await legs({ commits: [{ sha: 'c1', email: ANALYST, paths: [IMPL_FILE] }] });
    check('REQ-ANL-16 an implementation fact commit by the Analyst is still refused by check 3', isFail(r.byRule['doc-first-author']), JSON.stringify(r.byRule['doc-first-author']));
    // A lock-only commit and a commit outside the package are no package commits.
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [LOCK, 'src/app.js'] }] });
    check('REQ-ANL-16 the lock and code are not package files', isPass(r.byRule[RULE_AUTHOR]) && r.byRule[RULE_AUTHOR].packageCommits === 0, JSON.stringify(r.byRule[RULE_AUTHOR]));
    // A sibling directory sharing the package name as a prefix is not the package.
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [PKG + '-extra/a.md'] }] });
    check('REQ-ANL-16 a directory sharing only a prefix with the package is not the package', isPass(r.byRule[RULE_AUTHOR]) && r.byRule[RULE_AUTHOR].packageCommits === 0, JSON.stringify(r.byRule[RULE_AUTHOR]));
    // A merge commit is never read.
    r = await legs({ commits: [{ sha: 'c1', email: ANALYST, paths: [PKG_FILE] }, { sha: 'm1', email: TW, paths: [PKG_FILE], merge: true }] });
    check('REQ-ANL-16 merge commits are excluded as everywhere in the doc-first gate', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));

    // The Analyst email is declared: a missing key refuses naming it.
    r = await legs({ commits: [analystCommit], tipRoles: { 'tech-writer': ROLES_OK['tech-writer'] }, headRoles: { 'tech-writer': ROLES_OK['tech-writer'] } });
    check('REQ-ANL-16 a missing roles.analyst.email refuses naming the key', isFail(r.byRule[RULE_AUTHOR]) && /roles\["analyst"\]/.test(r.byRule[RULE_AUTHOR].reason) && /email/.test(r.byRule[RULE_AUTHOR].reason), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // ... and is read at the target tip, never from the MR head (MCP-MR-17 discipline).
    const evil = Object.assign({}, ROLES_OK, { analyst: { username: 'evil', patFile: 'e.pat', email: CODER } });
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [PKG_FILE] }], headRoles: evil });
    check('REQ-ANL-16 the email is read at the target tip, so an MR cannot name its own author as the Analyst', isFail(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    r = await legs({ commits: [analystCommit], headRoles: evil });
    check('REQ-ANL-16 and the head config is not consulted for the true Analyst either', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // Adoption: the target tip has no docs config, so the MR head's config names the Analyst.
    r = await legs({ commits: [analystCommit], tipCfg: null, tipRoles: {}, headRoles: ROLES_OK });
    check('REQ-ANL-16 on adoption of the docs layer the head config is the source', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));

    // Declared non-task branches get the leg too.
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    check('REQ-ANL-16 a declared non-task branch is judged as well', isFail(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
  }

  // ============ REQ-ANL-17: where the package path comes from =====================
  {
    // Not selected: no key at the tip nor at the head.
    const noKey = JSON.stringify({ docsPaths: ['docs'], lockPath: LOCK, translationPath: 'docs-translated', testPaths: ['tests'] });
    let r = await legs({ headCfg: noKey, tipCfg: noKey, commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    check('REQ-ANL-17 without the key both legs are not-applicable', isNA(r.byRule[RULE_AUTHOR]) && isNA(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule));
    onlyFails('REQ-ANL-17 and the Tech-Writer commit passes as without the layer', r.byRule, []);

    // The MR cannot move the package by changing the key: the tip's key counts.
    r = await legs({ headCfg: DOCS_CFG({ requirements: { path: 'docs/elsewhere' } }), commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    check('REQ-ANL-17 a path moved by the MR head does not hide a package commit', isFail(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // An MR that adds the key itself does not switch the legs on: the tip has none.
    r = await legs({ headCfg: DOCS_CFG(), tipCfg: noKey, commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    check('REQ-ANL-17 a key added by the MR is not read while the tip has the docs config', isNA(r.byRule[RULE_AUTHOR]) && isNA(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule));
    // Adoption: the tip has no docs config, so the head's key is read.
    r = await legs({ tipCfg: null, commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    check('REQ-ANL-17 when the tip has no docs config the head key is read', isFail(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // A malformed key at the tip fails closed.
    r = await legs({ tipCfg: DOCS_CFG({ requirements: { path: 7 } }), commits: [analystCommit] });
    check('REQ-ANL-17 a malformed key at the tip fails closed as doc-first-inputs', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    r = await legs({ tipCfg: '{not json', commits: [analystCommit] });
    check('REQ-ANL-17 an unparseable tip config fails closed too', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs', JSON.stringify(r.out));

    // Through both tools.
    sc = scenario({ commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    mergeCalls = 0;
    const merged = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('REQ-ANL-16 mr_merge refuses a package commit by the Tech-Writer naming the rule, and never merges', merged.isError === true && /requirements-package-author/.test(merged.content[0].text) && merged.content[0].text.includes(PKG_FILE) && mergeCalls === 0, JSON.stringify(merged));
    const dry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    const row = dry.legs.find((l) => l.rule === RULE_AUTHOR);
    check('REQ-ANL-16 mr_merge_checks reports the same leg as failed', row && row.status === 'fail' && row.reason.includes(PKG_FILE), JSON.stringify(row));
    sc = scenario({ commits: [analystCommit] });
    mergeCalls = 0;
    const okMerge = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('REQ-ANL-16 mr_merge merges a package commit by the Analyst', okMerge.isError === false && mergeCalls === 1, JSON.stringify(okMerge));
    sc = scenario({ headCfg: noKey, tipCfg: noKey, commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    const naDry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('REQ-ANL-17 mr_merge_checks reports both legs not-applicable without the key', [RULE_AUTHOR, RULE_DRAFT].every((k) => naDry.legs.find((l) => l.rule === k).status === 'not-applicable'), JSON.stringify(naDry.legs));
    mergeCalls = 0;
    const naMerge = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('REQ-ANL-17 mr_merge merges without the key', naMerge.isError === false && mergeCalls === 1, JSON.stringify(naMerge));
  }

  // ============ REQ-ANL-18: an edited approved requirement returns to draft =========
  {
    const baseLock = { facts: { 'R-SHOP-1': [FP1, 'info'], 'R-SHOP-2': [FP1, 'info'] }, tests: {} };
    const editedLock = { facts: { 'R-SHOP-1': [FP2, 'info'], 'R-SHOP-2': [FP1, 'info'] }, tests: {} };
    const approvedBoth = reqFile([['R-SHOP-1', 'approved'], ['R-SHOP-2', 'approved']]);
    const commit = [analystCommit];

    let r = await legs({ commits: commit, baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth } });
    check('REQ-ANL-18 an approved requirement edited and still approved is refused', isFail(r.byRule[RULE_DRAFT]) && r.byRule[RULE_DRAFT].rule === RULE_DRAFT, JSON.stringify(r.byRule[RULE_DRAFT]));
    check('REQ-ANL-18 the refusal names the requirement', /R-SHOP-1/.test(r.byRule[RULE_DRAFT].reason) && !/R-SHOP-2/.test(r.byRule[RULE_DRAFT].reason), r.byRule[RULE_DRAFT].reason);

    r = await legs({ commits: commit, baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: reqFile([['R-SHOP-1', 'draft'], ['R-SHOP-2', 'approved']]) } });
    onlyFails('REQ-ANL-18 the same edit set back to draft is accepted', r.byRule, []);
    check('REQ-ANL-18 and the leg ran', isPass(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule[RULE_DRAFT]));

    // The stamp covers the repo-file assets: an asset-only edit counts.
    const withAsset = (h) => ({ facts: { 'R-SHOP-1': [FP1, 'info', { 'design/a.png': h }] }, tests: {} });
    r = await legs({ commits: commit, baseLock: withAsset(AH1), headLock: withAsset(AH2), pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth } });
    check('REQ-ANL-18 a changed asset hash is an edit', isFail(r.byRule[RULE_DRAFT]) && /R-SHOP-1/.test(r.byRule[RULE_DRAFT].reason), JSON.stringify(r.byRule[RULE_DRAFT]));
    r = await legs({ commits: commit, baseLock: withAsset(AH1), headLock: withAsset(AH1), pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth } });
    check('REQ-ANL-18 an unchanged stamp is no edit', isPass(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule[RULE_DRAFT]));

    // Not refused by this leg: a requirement new at head, one removed at head, one that was draft at base.
    r = await legs({ commits: commit, baseLock: { facts: {}, tests: {} }, headLock: editedLock, pkgBase: {}, pkgHead: { [PKG_FILE]: approvedBoth } });
    check('REQ-ANL-18 a requirement new at head, approved, is not refused by this leg', isPass(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule[RULE_DRAFT]));
    r = await legs({ commits: commit, baseLock, headLock: { facts: { 'R-SHOP-2': [FP1, 'info'] }, tests: {} }, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: reqFile([['R-SHOP-2', 'approved']]) } });
    check('REQ-ANL-18 a requirement removed at head is not refused by this leg', isPass(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule[RULE_DRAFT]));
    r = await legs({ commits: commit, baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: reqFile([['R-SHOP-1', 'draft'], ['R-SHOP-2', 'draft']]) }, pkgHead: { [PKG_FILE]: approvedBoth } });
    check('REQ-ANL-18 the status is read from the fact files at base: a requirement that was draft there may be approved at head', isPass(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule[RULE_DRAFT]));
    // A file the MR did not touch has one status at both refs (read once).
    r = await legs({ commits: [{ sha: 'c1', email: ANALYST, paths: [PKG_FILE2] }], baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth, [PKG_FILE2]: reqFile([['R-PAY-1', 'draft']]) }, pkgHead: { [PKG_FILE]: approvedBoth, [PKG_FILE2]: reqFile([['R-PAY-1', 'draft']]) } });
    check('REQ-ANL-18 an approved requirement edited through an asset-less stamp change in an untouched file is still found', isFail(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule[RULE_DRAFT]));
    // REQ-ANL-17 / REQ-ANL-18: a package of more than 2000 tree rows (the package path may be the whole repository) is
    // listed to its end, so a package file behind the 2000th row still counts (red on the 20-page offset reader).
    const filler = {};
    for (let i = 0; i < 2100; i += 1) filler[PKG + '/assets/a' + String(i).padStart(4, '0') + '.txt'] = 'x';
    r = await legs({ commits: commit, baseLock, headLock: editedLock, pkgBase: Object.assign({}, filler, { [PKG_FILE]: approvedBoth }), pkgHead: Object.assign({}, filler, { [PKG_FILE]: approvedBoth }) });
    check('REQ-ANL-18 a package of over 2000 rows is read to its end', isFail(r.byRule[RULE_DRAFT]) && /R-SHOP-1/.test(r.byRule[RULE_DRAFT].reason), JSON.stringify(r.byRule[RULE_DRAFT]));
    // A requirement that moved between files is followed by ID.
    r = await legs({ commits: commit, baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE2]: approvedBoth, [PKG_FILE]: '' } });
    check('REQ-ANL-18 a requirement moved to another package file is followed by its ID', isFail(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule[RULE_DRAFT]));

    // No stamp change: the package is not even read.
    r = await legs({ taskLabels: ['kind::chore'], commits: commit, baseLock, headLock: baseLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth }, treeStatus: 500 });
    check('REQ-ANL-18 an MR changing no stamp reads no package file', isPass(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule));
    // A stamp that moved in an implementation fact alone (nothing of the package in the diff): no package read either.
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [IMPL_FILE] }], baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth }, treeStatus: 500 });
    check('REQ-ANL-18 an MR editing an implementation fact only does not read the package', isPass(r.byRule[RULE_DRAFT]), JSON.stringify(r.byRule));
    // A moved asset of a requirement is in the diff although no package file is: the package is read and the edit found.
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: ['design/a.png'] }], baseLock: withAsset(AH1), headLock: withAsset(AH2), pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth } });
    check('REQ-ANL-18 an asset-only edit outside the package diff is still found', isFail(r.byRule[RULE_DRAFT]) && /R-SHOP-1/.test(r.byRule[RULE_DRAFT].reason), JSON.stringify(r.byRule[RULE_DRAFT]));
    // ... and when a read is needed and fails, the gate fails closed.
    r = await legs({ commits: commit, baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth }, treeStatus: 500 });
    check('REQ-ANL-18 a failed package read fails closed as doc-first-inputs', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));

    // Through both tools.
    sc = scenario({ commits: commit, baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: approvedBoth } });
    mergeCalls = 0;
    const merged = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('REQ-ANL-18 mr_merge refuses naming the rule and the requirement, and never merges', merged.isError === true && /requirements-edit-returns-draft/.test(merged.content[0].text) && /R-SHOP-1/.test(merged.content[0].text) && mergeCalls === 0, JSON.stringify(merged));
    const dry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    const row = dry.legs.find((l) => l.rule === RULE_DRAFT);
    check('REQ-ANL-18 mr_merge_checks reports the leg as failed', row && row.status === 'fail' && /R-SHOP-1/.test(row.reason), JSON.stringify(row));
    sc = scenario({ commits: commit, baseLock, headLock: editedLock, pkgBase: { [PKG_FILE]: approvedBoth }, pkgHead: { [PKG_FILE]: reqFile([['R-SHOP-1', 'draft'], ['R-SHOP-2', 'approved']]) } });
    mergeCalls = 0;
    const okMerge = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('REQ-ANL-18 mr_merge merges the edit once it is draft', okMerge.isError === false && mergeCalls === 1, JSON.stringify(okMerge));
  }

  // ============ REQ-ANL-19: the chore legs leave the package out for a requirements Task ==
  {
    const reqNew = { facts: { 'R-SHOP-1': [FP1, 'req'] }, tests: {} };
    const draftFile = reqFile([['R-SHOP-1', 'draft']]);
    // check 4: a new `req`-kind requirement without a test reference.
    let r = await legs({ commits: [analystCommit], headLock: reqNew, pkgHead: { [PKG_FILE]: draftFile } });
    onlyFails('REQ-ANL-19 a requirements Task adds a req-kind requirement with no test reference', r.byRule, []);
    check('REQ-ANL-19 the coverage leg ran and counted none', isPass(r.byRule['doc-first-req-coverage']) && r.byRule['doc-first-req-coverage'].changedReqFacts === 0, JSON.stringify(r.byRule['doc-first-req-coverage']));
    r = await legs({ taskLabels: ['kind::chore'], commits: [analystCommit], headLock: reqNew, pkgHead: { [PKG_FILE]: draftFile } });
    check('REQ-ANL-19 under a plain chore the same MR is refused by the coverage leg', isFail(r.byRule['doc-first-req-coverage']) && /R-SHOP-1/.test(r.byRule['doc-first-req-coverage'].reason), JSON.stringify(r.byRule['doc-first-req-coverage']));

    // check 9: an edited and a removed requirement.
    const baseLock = { facts: { 'R-SHOP-1': [FP1, 'req'], 'R-SHOP-2': [FP1, 'info'] }, tests: {} };
    const headLock = { facts: { 'R-SHOP-1': [FP2, 'req'] }, tests: {} };
    const basePkg = reqFile([['R-SHOP-1', 'draft'], ['R-SHOP-2', 'draft']]);
    const headPkg = reqFile([['R-SHOP-1', 'draft']]);
    r = await legs({ commits: [analystCommit], baseLock, headLock, pkgBase: { [PKG_FILE]: basePkg }, pkgHead: { [PKG_FILE]: headPkg } });
    onlyFails('REQ-ANL-19 a requirements Task edits and removes requirements', r.byRule, []);
    check('REQ-ANL-19 the existing-facts leg ran and passed', isPass(r.byRule['doc-first-existing-facts-kept']), JSON.stringify(r.byRule['doc-first-existing-facts-kept']));
    r = await legs({ taskLabels: ['kind::chore'], commits: [analystCommit], baseLock, headLock, pkgBase: { [PKG_FILE]: basePkg }, pkgHead: { [PKG_FILE]: headPkg } });
    check('REQ-ANL-19 under a plain chore both are refused naming the IDs (MCP-MR-33)', isFail(r.byRule['doc-first-existing-facts-kept']) && /R-SHOP-1/.test(r.byRule['doc-first-existing-facts-kept'].reason) && /R-SHOP-2/.test(r.byRule['doc-first-existing-facts-kept'].reason), JSON.stringify(r.byRule['doc-first-existing-facts-kept']));

    // An implementation fact edited in the same MR is still refused, and named.
    const mixedBase = { facts: { 'R-SHOP-1': [FP1, 'req'], 'I-CART-1': [FP1, 'info'] }, tests: {} };
    const mixedHead = { facts: { 'R-SHOP-1': [FP2, 'req'], 'I-CART-1': [FP2, 'info'] }, tests: {} };
    r = await legs({ commits: [analystCommit], baseLock: mixedBase, headLock: mixedHead, pkgBase: { [PKG_FILE]: reqFile([['R-SHOP-1', 'draft']]) }, pkgHead: { [PKG_FILE]: headPkg } });
    check('REQ-ANL-19 an implementation fact edited in a requirements Task is still refused', isFail(r.byRule['doc-first-existing-facts-kept']) && /I-CART-1/.test(r.byRule['doc-first-existing-facts-kept'].reason) && !/R-SHOP-1/.test(r.byRule['doc-first-existing-facts-kept'].reason), JSON.stringify(r.byRule['doc-first-existing-facts-kept']));
    // An implementation req fact without a test reference is still refused too.
    r = await legs({ commits: [analystCommit], baseLock: { facts: {}, tests: {} }, headLock: { facts: { 'I-CART-2': [FP1, 'req'] }, tests: {} }, pkgHead: {} });
    check('REQ-ANL-19 an implementation req fact without a test is still refused by the coverage leg', isFail(r.byRule['doc-first-req-coverage']) && /I-CART-2/.test(r.byRule['doc-first-req-coverage'].reason), JSON.stringify(r.byRule['doc-first-req-coverage']));
    // The chore verdict leg does not apply to a requirements Task (VEN-KIND-4, MCP-MR-23); a plain chore still needs the label.
    r = await legs({ commits: [analystCommit], mrLabels: ['review::approved'] });
    check('REQ-ANL-19 the chore verdict leg is not-applicable to a requirements Task', isNA(r.byRule['chore-no-behaviour-change']), JSON.stringify(r.byRule['chore-no-behaviour-change']));
    onlyFails('REQ-ANL-19 a requirements Task with review::approved alone is green', r.byRule, []);
    r = await legs({ taskLabels: ['kind::chore'], commits: [analystCommit], mrLabels: ['review::approved'] });
    check('MCP-MR-22 a plain chore is still refused without the verdict label', isFail(r.byRule['chore-no-behaviour-change']), JSON.stringify(r.byRule['chore-no-behaviour-change']));
    // Not selected: the exception is gone with the layer.
    const noKey = JSON.stringify({ docsPaths: ['docs'], lockPath: LOCK, translationPath: 'docs-translated', testPaths: ['tests'] });
    r = await legs({ headCfg: noKey, tipCfg: noKey, commits: [analystCommit], baseLock, headLock });
    check('REQ-ANL-19 without requirements.path the facts are judged as for a chore', isFail(r.byRule['doc-first-existing-facts-kept']), JSON.stringify(r.byRule['doc-first-existing-facts-kept']));
    // The kind label is read from the layer: this is the effective kind chore.
    check('REQ-ANL-19 the branch leg reports the requirements Task as a chore', r.byRule['doc-first-branch'].mode === 'chore', JSON.stringify(r.byRule['doc-first-branch']));
  }

  // ============ MCP-MR-49: check 4 covers a package requirement through the implementation facts that name it ==
  {
    const cov = 'doc-first-req-coverage';
    const pkgFiles = { [PKG_FILE]: reqFile([['R-SHOP-1', 'draft']]) };
    const base = { facts: { 'R-SHOP-1': [FP1, 'req'], 'I-CART-1': [FP1, 'info'] }, tests: {} };
    const run = (headFacts, tests, extra) =>
      legs(Object.assign({ taskLabels: ['kind::change'], commits: [analystCommit], baseLock: base, headLock: { facts: headFacts, tests }, pkgBase: pkgFiles, pkgHead: pkgFiles }, extra || {}));
    // A test reference at head for the implementation fact; the test predates the MR (also present in the base lock).
    const tested = { 'tests/cart.test.sh': ['I-CART-1'] };
    let r = await run({ 'R-SHOP-1': [FP2, 'req'], 'I-CART-1': [FP1, 'info', null, ['R-SHOP-1']] }, tested);
    check('MCP-MR-49 a changed package requirement covered through a tested implementation fact passes', isPass(r.byRule[cov]) && r.byRule[cov].changedReqFacts === 1, JSON.stringify(r.byRule[cov]));
    r = await run({ 'R-SHOP-1': [FP2, 'req'], 'I-CART-1': [FP1, 'info', null, ['R-SHOP-1']] }, {});
    check('MCP-MR-49 a package requirement named only by an untested implementation fact is refused, naming it and the cover', isFail(r.byRule[cov]) && /R-SHOP-1/.test(r.byRule[cov].reason) && /depends of an implementation fact/.test(r.byRule[cov].reason), JSON.stringify(r.byRule[cov]));
    r = await run({ 'R-SHOP-1': [FP2, 'req'], 'I-CART-1': [FP1, 'info'] }, tested);
    check('MCP-MR-49 a package requirement named by no implementation fact is refused even though other facts are tested', isFail(r.byRule[cov]) && /R-SHOP-1/.test(r.byRule[cov].reason), JSON.stringify(r.byRule[cov]));
    // A fact of the package never covers another requirement, whatever references it has.
    r = await run({ 'R-SHOP-1': [FP2, 'req'], 'R-SHOP-2': [FP1, 'req', null, ['R-SHOP-1']] }, { 'tests/cart.test.sh': ['R-SHOP-2'] }, { pkgBase: { [PKG_FILE]: reqFile([['R-SHOP-1', 'draft'], ['R-SHOP-2', 'draft']]) }, pkgHead: { [PKG_FILE]: reqFile([['R-SHOP-1', 'draft'], ['R-SHOP-2', 'draft']]) } });
    check('MCP-MR-49 a requirement of the package does not cover another one', isFail(r.byRule[cov]) && /R-SHOP-1/.test(r.byRule[cov].reason), JSON.stringify(r.byRule[cov]));
    // A req fact outside the package keeps the direct rule: covered through a dependent fact is not enough.
    const ibase = { facts: { 'I-CART-2': [FP1, 'req'], 'I-CART-1': [FP1, 'info'] }, tests: {} };
    r = await legs({ taskLabels: ['kind::change'], commits: [analystCommit], baseLock: ibase, headLock: { facts: { 'I-CART-2': [FP2, 'req'], 'I-CART-1': [FP1, 'info', null, ['I-CART-2']] }, tests: tested }, pkgBase: pkgFiles, pkgHead: pkgFiles });
    check('MCP-MR-49 a non-package req fact without a direct test reference is still refused', isFail(r.byRule[cov]) && /I-CART-2/.test(r.byRule[cov].reason) && /names each fact ID/.test(r.byRule[cov].reason), JSON.stringify(r.byRule[cov]));
    r = await legs({ taskLabels: ['kind::change'], commits: [analystCommit], baseLock: ibase, headLock: { facts: { 'I-CART-2': [FP2, 'req'], 'I-CART-1': [FP1, 'info'] }, tests: { 'tests/cart.test.sh': ['I-CART-2'] } }, pkgBase: pkgFiles, pkgHead: pkgFiles });
    check('MCP-MR-49 a non-package req fact with its own test reference passes', isPass(r.byRule[cov]), JSON.stringify(r.byRule[cov]));
  }

  // ============ MCP-MR-17 / MCP-MR-33: the unchanged rules stay =====================
  {
    let r = await legs({ taskLabels: ['kind::feature'], commits: [{ sha: 'c1', email: CODER, paths: [IMPL_FILE] }] });
    check('MCP-MR-17 the Tech-Writer email is still demanded for an implementation fact commit', isFail(r.byRule['doc-first-author']), JSON.stringify(r.byRule['doc-first-author']));
    r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: TW, paths: [IMPL_FILE] }], baseLock: { facts: { 'I-CART-1': [FP1, 'info'] }, tests: {} }, headLock: { facts: { 'I-CART-1': [FP2, 'info'] }, tests: {} } });
    check('MCP-MR-33 a chore MR editing an implementation fact is still refused', isFail(r.byRule['doc-first-existing-facts-kept']) && /I-CART-1/.test(r.byRule['doc-first-existing-facts-kept'].reason), JSON.stringify(r.byRule['doc-first-existing-facts-kept']));
  }

  // ============ MCP-MR-45 (Task #982): the package-author leg reads both configs ====================
  {
    // A mixed commit: the package file plus a file that only the HEAD config calls a fact file. The author reading is EITHER,
    // so the commit is mixed (refused); a per-head-only-intersection reading ("both") would call it a plain package commit.
    let r = await legs({
      headCfg: DOCS_CFG({ docsPaths: ['docs', 'other'] }),
      commits: [{ sha: 'c1', email: ANALYST, paths: [PKG_FILE, 'other/x.md'] }],
    });
    check('MCP-MR-45 a fact file under the head config only makes a package commit mixed', isFail(r.byRule[RULE_AUTHOR]) && /other\/x\.md/.test(r.byRule[RULE_AUTHOR].reason), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // ... and the same for a fact file under the base (tip) config only.
    r = await legs({
      tipCfg: DOCS_CFG({ docsPaths: ['docs', 'other'] }),
      commits: [{ sha: 'c1', email: ANALYST, paths: [PKG_FILE, 'other/x.md'] }],
    });
    check('MCP-MR-45 a fact file under the base config only makes a package commit mixed', isFail(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
    // Control: the same commit with both configs agreeing that other/ is not docs is a plain package commit.
    r = await legs({ commits: [{ sha: 'c1', email: ANALYST, paths: [PKG_FILE, 'other/x.md'] }] });
    check('MCP-MR-45 control: no config calls other/x.md a fact file -> a plain package commit', isPass(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));

    // The lock is exempt from the package only under BOTH configs (MCP-MR-44): the package is the repository root, the head
    // config moves the lock to meta/facts.lock, and the Tech-Writer commits that new path. Under the head config alone it would
    // be "the lock" and no package file; under the base config it is a package file, which only the Analyst may commit.
    const rootPkg = { requirements: { path: '.' } };
    r = await legs({
      tipCfg: DOCS_CFG(rootPkg),
      headCfg: DOCS_CFG(Object.assign({ lockPath: 'meta/facts.lock' }, rootPkg)),
      headLockPath: 'meta/facts.lock',
      commits: [{ sha: 'c1', email: TW, paths: ['meta/facts.lock'] }],
    });
    check('MCP-MR-45 a path the base config does not call the lock is a package file (lock only under both)', isFail(r.byRule[RULE_AUTHOR]) && /meta\/facts\.lock/.test(r.byRule[RULE_AUTHOR].reason), JSON.stringify(r.byRule[RULE_AUTHOR]));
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
    'OK: all mcp-gitlab-requirements-gate.test.sh cases passed (package commit by the Tech-Writer or anyone but the Analyst refused, mixed commit refused, ' +
      'email read at the target tip; package path from the tip, absent key not-applicable; edited approved requirement refused unless draft, status from the ' +
      'fact files; requirements Task leaves the package out of the chore legs; both merge tools agree)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" LAYER_JSON="$LAYER_JSON" node "$RUNNER"
