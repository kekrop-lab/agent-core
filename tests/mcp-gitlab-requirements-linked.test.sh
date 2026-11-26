#!/bin/sh
# Docs facts checked here (docs/requirements/analyst.md):
#   REQ-ANL-17 — where requirements.path is absent (an implementing repository with requirements.linked / baseline) both package legs
#                are not-applicable, in mr_merge_checks and in mr_merge alike; a requirements value that is not an object, or a present
#                path that is not a non-empty string, still fails closed as doc-first-inputs
# ---------------------------------------------------------------------------
# Oracle for the requirements merge-gate legs of tooling/mcp-gitlab/tools/lib/doc-first-gate.cjs, evaluated by mr_merge and
# mr_merge_checks. Self-contained: an in-process stub GitLab (Node stdlib http, loopback, ephemeral port) answers every read the
# legs make with the shapes the real API returns (MR, MR commits, per-commit diff, compare, repository tree, raw files at a ref,
# the Task's labels), driven by one scenario object per case. Every refusal assertion is red on code without the leg.
#
# Deliberately at the repository ROOT, outside every vendored layer. Picked up by the tests-core CI job (tests/mcp-gitlab-*.test.sh
# glob). Runs against the WORKING TREE copy of tooling/mcp-gitlab/ and stack/requirements/layer.json.
#
# Usage: sh tests/mcp-gitlab-requirements-linked.test.sh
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
      return json(200, files.map((f) => ({ id: 'x', name: f.split('/').pop(), type: 'blob', path: f, mode: '100644' })), { 'X-Next-Page': '' });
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
      if (file === LOCK) {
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

  {
    let r;
    // Implementing repository: requirements.linked (and baseline) without path means no local package (REQ-ANL-17).
    const linkedRepos = [{ project: 'group/requirements', branch: 'main', copyPath: 'docs/linked/requirements.lock' }];
    const linkedCfg = (req) => DOCS_CFG({ requirements: req, linkedRepositories: linkedRepos });
    for (const [label, req] of [
      ['linked + baseline', { linked: 'group/requirements', baseline: 'docs/linked/baseline.lock' }],
      ['linked only', { linked: 'group/requirements' }],
    ]) {
      r = await legs({ headCfg: linkedCfg(req), tipCfg: linkedCfg(req), commits: [{ sha: 'c1', email: TW, paths: [IMPL_FILE] }] });
      check('REQ-ANL-17 requirements with ' + label + ' and no path: both legs not-applicable, no doc-first-inputs refusal',
        isNA(r.byRule[RULE_AUTHOR]) && isNA(r.byRule[RULE_DRAFT]) && !r.byRule['doc-first-inputs'], JSON.stringify(r.out));
      sc = scenario({ headCfg: linkedCfg(req), tipCfg: linkedCfg(req), commits: [{ sha: 'c1', email: TW, paths: [IMPL_FILE] }] });
      const linkedDry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
      check('REQ-ANL-17 mr_merge_checks with ' + label + ': package legs not-applicable and no doc-first-inputs refusal',
        [RULE_AUTHOR, RULE_DRAFT].every((k) => (linkedDry.legs.find((l) => l.rule === k) || {}).status === 'not-applicable') && !linkedDry.legs.some((l) => l.rule === 'doc-first-inputs'), JSON.stringify(linkedDry.legs));
      mergeCalls = 0;
      const linkedMerge = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
      check('REQ-ANL-17 mr_merge with ' + label + ' is not refused under doc-first-inputs', linkedMerge.isError === false && mergeCalls === 1, JSON.stringify(linkedMerge));
    }
    // Check 3 still runs without a package exclusion: a Coder commit of an implementation fact is refused.
    r = await legs({ headCfg: linkedCfg({ linked: 'group/requirements' }), tipCfg: linkedCfg({ linked: 'group/requirements' }), commits: [{ sha: 'c1', email: CODER, paths: [IMPL_FILE] }] });
    check('REQ-ANL-17 with linked and no path check 3 judges every fact file as usual', isFail(r.byRule['doc-first-author']), JSON.stringify(r.byRule['doc-first-author']));

    // A present but malformed requirements object still fails closed.
    for (const [label, req] of [['an array', []], ['a string', 'x'], ['null', null], ['an empty path', { path: '' }], ['a blank path', { path: '  ' }], ['a numeric path', { path: 5 }], ['a numeric path next to linked', { path: 5, linked: 'group/requirements' }]]) {
      r = await legs({ tipCfg: linkedCfg(req), commits: [analystCommit] });
      check('REQ-ANL-17 requirements as ' + label + ' fails closed as doc-first-inputs', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    }
    // A set path stays in force whatever else the object holds.
    r = await legs({ tipCfg: linkedCfg({ path: PKG, linked: 'group/requirements' }), commits: [{ sha: 'c1', email: TW, paths: [PKG_FILE] }] });
    check('REQ-ANL-17 a set path keeps the legs on', isFail(r.byRule[RULE_AUTHOR]), JSON.stringify(r.byRule[RULE_AUTHOR]));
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
    'OK: all mcp-gitlab-requirements-linked.test.sh cases passed (requirements without a path: package legs not-applicable in both merge tools, check 3 unchanged; ' +
      'a malformed requirements value or path fails closed as doc-first-inputs; a set path keeps the legs on)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" LAYER_JSON="$LAYER_JSON" node "$RUNNER"
