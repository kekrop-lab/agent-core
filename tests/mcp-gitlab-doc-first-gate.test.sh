#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-MR-15 — the doc-first legs are not-applicable without the config at the MR head
#   MCP-MR-16 — the Task kind comes from the source branch's Task
#   MCP-MR-17 — the author check reads the Tech-Writer email from the project config
#   MCP-MR-22 — a chore Task's task branch is refused without the review::no-behaviour-change label
#   MCP-MR-23 — the chore verdict leg is not-applicable outside a chore task branch in a docs-layer project
#   MCP-MR-24 — the label lives on the MR, independent of review::approved
# ---------------------------------------------------------------------------
# Oracle for the doc-first merge-gate legs (Task #749, child of Issue #746):
# tooling/mcp-gitlab/tools/lib/doc-first-gate.cjs, wired into mr_merge and
# mr_merge_checks through tools/lib/merge-gate.cjs's evaluateDocFirstLegs, and
# policy.cjs's optional roles.<role>.email key. The contract is
# stack/docs/docs-facts.md section 15.5 (checks 1-6) and 15.6.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*): nothing here is added to .claude/instructions.yml. Runs
# against the WORKING TREE copy of tooling/mcp-gitlab/. Picked up by the shared
# mcp-gitlab-test CI job (tests/mcp-gitlab-*.test.sh glob) with no further wiring.
#
# Self-contained: no real network call and no real token — an in-process stub
# GitLab (Node stdlib http, loopback, ephemeral port) answers every read the
# legs make (MR, MR commits, per-commit diff, compare, raw files at a ref, the
# Task's labels), driven by one scenario object per case.
#
# Cases (each one is red if the matching rule is removed or weakened):
#   A. layer not selected (no .claude/docs-facts.json at head): all six legs
#      not-applicable — also through mr_merge_checks (this repository's own
#      shape: the layer is not selected here); a config read failing with 500
#      fails closed ("doc-first-inputs"), a malformed config too.
#   B. feature: check 1 (code without docs), 2 (facts first; a single commit
#      touching both is not enough; lock-only / translation-only commits are
#      ignored), 3 (non-Tech-Writer fact commit; email compared lower-cased;
#      name ignored), 4 (new / changed / kind-changed req fact without a test
#      reference; unchanged req and info facts need none).
#   C. merge commits are excluded: a merge commit's diff is never read.
#   D. bug: check 5 (new pair naming an existing fact; a pair already in the
#      base, or naming no fact, does not count), 3 and 4 apply, 1 does not.
#   E. chore: 3 and 4 only.
#   F. declared non-task branches (release, re-vendor, an extra-branches
#      pattern): check 3 only.
#   G. branch rule: undeclared branch refused naming the patterns; Task kind
#      unresolvable (no kind:: label, two labels, Task unreadable) refused.
#   H. tech-writer email not declared while a fact commit exists: refused
#      naming the config key; policy accepts/refuses roles.<r>.email.
#   I. truncated MR file list (changes_count disagrees) fails closed.
#   K. rework: case-insensitive .md; docsPaths ["."]; a config that differs from
#      every default (paths read from the config, never defaults); translationPath
#      inside docsPaths; rename/delete via old_path; a malformed head lock
#      (version, fact without kind) fails closed.
#   L. assets (Task #750): a path in either lock's facts.<ID>.assets is a fact file for
#      checks 1-3 (author, facts first, code needs docs) and never a code change; a req
#      fact whose assets changed (hash, added, removed) counts as changed for check 4;
#      a malformed assets value in the lock fails closed; the lock is read in every
#      mode (a declared branch with no head lock still passes).
#   M. chore verdict leg (Task #801; MCP-MR-22/23/24): a chore task branch without
#      review::no-behaviour-change is refused naming chore-no-behaviour-change through
#      mr_merge and reported failed by mr_merge_checks; with it merges; feature, bug,
#      declared non-task branches and a project without the layer are not-applicable.
#   J. through the tools: mr_merge refuses on the first failing doc-first leg
#      naming its rule and never merges; a compliant fixture merges once.
#
# Usage: sh tests/mcp-gitlab-doc-first-gate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

[ -f "$TOOLS_DIR/lib/doc-first-gate.cjs" ] || { echo "ERROR: module not found at $TOOLS_DIR/lib/doc-first-gate.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/mr-merge.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-doc-first.$$)"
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

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const mrMergeChecks = require(path.join(toolsDir, 'mr-merge-checks.cjs'));
const mergeGate = require(path.join(toolsDir, 'lib', 'merge-gate.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));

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
const CODER = 'kekrop-coder@kekrop.local';

// ---- scenario -----------------------------------------------------------------
let sc = null;
let mergeCalls = 0;
let playCalls = 0;

function lockText(spec) {
  if (spec === null) return null;
  const facts = {};
  for (const [id, v] of Object.entries(spec.facts || {})) {
    facts[id] = { fingerprint: v[0], depends: {}, kind: v[1] };
    if (v[2]) facts[id].assets = v[2]; // optional repo-file asset hashes (Task #750)
  }
  const tests = {};
  for (const [file, ids] of Object.entries(spec.tests || {})) {
    tests[file] = {};
    for (const id of ids) tests[file][id] = 'f'.repeat(16);
  }
  return JSON.stringify({ version: 1, facts, tests }, null, 2) + '\n';
}

// commits: oldest first, {sha, email, paths, merge?}
function scenario(over) {
  const s = Object.assign(
    {
      branch: 'task/749-doc-first',
      taskLabels: ['kind::feature', 'status::ready'],
      taskStatus: 200,
      config: JSON.stringify({ docsPaths: ['docs'], lockPath: 'docs/facts.lock', translationPath: 'docs-translated', testPaths: ['tests'] }),
      configStatus: 200,
      commits: [],
      diffPaths: null, // derived from commits unless given
      changesCount: null, // derived unless given
      headLock: { facts: {}, tests: {} },
      baseLock: { facts: {}, tests: {} },
      lockPath: 'docs/facts.lock', // where the stub serves the lock (must equal config.lockPath)
      headLockRaw: null, // verbatim lock text, overriding headLock
      jobs: [{ id: 1, name: 'e2e', status: 'success' }],
      mrLabels: ['review::approved', 'review::no-behaviour-change'],
    },
    over || {},
  );
  if (s.diffPaths === null) {
    const set = new Set();
    for (const c of s.commits) if (!c.merge) for (const p of c.paths) set.add(typeof p === 'string' ? p : p.new);
    s.diffPaths = [...set];
  }
  return s;
}

function mrObject(iid) {
  return {
    id: iid,
    iid,
    title: sc.titleSent !== undefined ? sc.titleSent : 'Draft: doc-first fixture',
    description: 'fixture',
    state: 'opened',
    draft: sc.titleSent === undefined,
    source_branch: sc.branch,
    target_branch: 'main',
    labels: sc.mrLabels,
    head_pipeline: { id: 900, status: 'success' },
    sha: HEAD,
    changes_count: sc.changesCount !== null ? sc.changesCount : String(sc.diffPaths.length),
    diff_refs: { base_sha: BASE, head_sha: HEAD, start_sha: BASE },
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
    function json(status, obj, headers) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
      res.end(JSON.stringify(obj));
    }
    function raw(text) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(text);
    }
    if (!sc) return json(500, { message: 'no scenario' });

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
    if (p === root + '/pipelines/900/jobs') return json(200, sc.jobs, { 'X-Next-Page': '' });
    const play = p.match(new RegExp('^' + root + '/jobs/(\\d+)/play$'));
    if (play && method === 'POST') {
      playCalls += 1;
      return json(200, { id: Number(play[1]), status: 'pending' });
    }
    if (p === root + '/merge_requests/7/discussions') return json(200, [], { 'X-Next-Page': '' });
    if (p === root + '/merge_requests/7/commits') {
      const list = sc.commits
        .slice()
        .reverse()
        .map((c) => ({
          id: c.sha,
          short_id: c.sha.slice(0, 8),
          title: 'commit ' + c.sha.slice(0, 8),
          message: 'commit ' + c.sha.slice(0, 8),
          author_email: c.email || CODER,
          parent_ids: c.merge ? ['p1', 'p2'] : ['p1'],
        }));
      return json(200, list, { 'X-Next-Page': '' });
    }
    const cd = p.match(new RegExp('^' + root + '/repository/commits/([^/]+)/diff$'));
    if (cd) {
      const c = sc.commits.find((x) => x.sha === cd[1]);
      if (!c || c.merge) return json(500, { message: 'stub: this commit diff must never be read: ' + cd[1] });
      // A path is a string (touched in place) or {old, new} (a rename: the diff carries both paths).
      return json(200, c.paths.map((x) => (typeof x === 'string' ? { old_path: x, new_path: x } : { old_path: x.old, new_path: x.new })), { 'X-Next-Page': '' });
    }
    if (p === root + '/repository/branches/main') return json(200, { name: 'main', commit: { id: TIP } });
    if (p === root + '/repository/compare') {
      if (urlObj.searchParams.get('to') === TIP) return json(200, { commits: [], diffs: [] });
      return json(200, { commits: [], diffs: sc.diffPaths.map((x) => ({ old_path: x, new_path: x })) });
    }
    const f = p.match(new RegExp('^' + root + '/repository/files/(.+)/raw$'));
    if (f) {
      const file = decodeURIComponent(f[1]);
      const ref = urlObj.searchParams.get('ref');
      if (file === '.claude/docs-facts.json') {
        if (sc.configStatus !== 200) return json(sc.configStatus, { message: 'stub' });
        if (sc.config === null) return json(404, { message: '404 File Not Found' });
        return raw(sc.config);
      }
      if (file === sc.lockPath) {
        if (ref === HEAD && sc.headLockRaw !== null) return raw(sc.headLockRaw);
        const spec = ref === HEAD ? sc.headLock : ref === BASE ? sc.baseLock : undefined;
        if (spec === undefined || spec === null) return json(404, { message: '404 File Not Found' });
        return raw(lockText(spec));
      }
      return json(404, { message: '404 File Not Found' });
    }
    const t = p.match(new RegExp('^' + root + '/issues/(\\d+)$'));
    if (t) {
      if (sc.taskStatus !== 200) return json(sc.taskStatus, { message: 'stub' });
      return json(200, { iid: Number(t[1]), labels: sc.taskLabels });
    }
    return json(404, { message: 'not found in stub: ' + method + ' ' + p });
  });
});

const NAMING = { 'extra-branches': ['^hotfix/[a-z0-9-]+$'] };

async function legs(over, extra) {
  sc = scenario(over);
  const { client } = ctxLib.getClient();
  const opts = Object.assign({ techWriterEmail: 'KeKrop-TechWriter@Kekrop.Local' }, extra || {});
  const out = await mergeGate.evaluateDocFirstLegs({
    client,
    projectId: PROJECT_ID,
    mr: mrObject(7),
    mrIid: 7,
    naming: NAMING,
    techWriterEmail: opts.techWriterEmail,
  });
  const byRule = {};
  for (const l of out) byRule[l.leg] = l.result;
  return { out, byRule };
}

function failing(byRule) {
  return Object.keys(byRule).filter((k) => byRule[k].ok === false);
}
function isNA(r) {
  return r && r.ok === true && r.notApplicable === true;
}
function isPass(r) {
  return r && r.ok === true && r.notApplicable !== true;
}
function onlyFails(label, byRule, expected) {
  const got = failing(byRule).sort().join(',');
  check(label, got === expected.slice().sort().join(','), 'failing legs: [' + got + '] expected [' + expected.join(',') + '] — ' + JSON.stringify(byRule));
}

const FACT = 'docs/area/topic.md';
const LOCK = 'docs/facts.lock';
const CODE = 'src/app.js';
const TEST = 'tests/app.test.js';

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  const cfgPath = path.join(workDir, 'project-config.json');
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'group/project',
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: { 'tech-writer': { username: 'kekrop-techwriter', patFile: 'x.pat', email: 'KeKrop-TechWriter@Kekrop.Local' } },
      naming: NAMING,
      // Declared so a test can prove a doc-first refusal never plays a barrier job (section J).
      barrier: { jobs: ['e2e'] },
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = cfgPath;
  ctxLib.loadAndCacheProjectConfig();

  // ============================ A. layer not selected ==========================
  {
    const r = await legs({ config: null, commits: [{ sha: 'c1', email: CODER, paths: [CODE, FACT] }] });
    check('A-six-legs', r.out.length === 7, JSON.stringify(r.out.map((l) => l.leg)));
    check('A-all-not-applicable', r.out.every((l) => isNA(l.result)), JSON.stringify(r.out));
    check('A-no-failure-even-with-bad-commit', failing(r.byRule).length === 0, JSON.stringify(r.byRule));

    const r500 = await legs({ configStatus: 500 });
    check('A-config-500-fails-closed', r500.out.length === 1 && r500.out[0].result.ok === false && r500.out[0].result.rule === 'doc-first-inputs', JSON.stringify(r500.out));
    const rBad = await legs({ config: '{not json' });
    check('A-config-malformed-fails-closed', rBad.out.length === 1 && rBad.out[0].result.rule === 'doc-first-inputs' && rBad.out[0].result.ok === false, JSON.stringify(rBad.out));
    const rBad2 = await legs({ config: JSON.stringify({ docsPaths: [] }) });
    check('A-config-empty-docsPaths-fails-closed', rBad2.out[0].result.rule === 'doc-first-inputs' && rBad2.out[0].result.ok === false, JSON.stringify(rBad2.out));

    // This repository's own shape through the dry-run tool: layer not selected -> the new legs are not-applicable.
    sc = scenario({ config: null, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    const res = await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false });
    check('A-tool-ok', res.isError === false, JSON.stringify(res));
    const report = JSON.parse(res.content[0].text);
    const rows = report.legs.filter((l) => l.rule.indexOf('doc-first-') === 0);
    check('A-tool-six-rows', rows.length === 6, JSON.stringify(report.legs.map((l) => l.leg)));
    check('A-tool-rows-not-applicable', rows.every((l) => l.status === 'not-applicable'), JSON.stringify(rows));
  }

  // ============================ B. feature ======================================
  {
    // check 1
    let r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('B1-code-without-docs', r.byRule, ['doc-first-code-needs-docs']);
    check('B1-reason-names-rule-and-fix', /code changed without docs/.test(r.byRule['doc-first-code-needs-docs'].reason) && /Fix:/.test(r.byRule['doc-first-code-needs-docs'].reason) && /src\/app\.js/.test(r.byRule['doc-first-code-needs-docs'].reason), r.byRule['doc-first-code-needs-docs'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('B1-code-with-docs-green', r.byRule, []);
    check('B1-branch-leg-reports-mode', r.byRule['doc-first-branch'].mode === 'feature', JSON.stringify(r.byRule['doc-first-branch']));
    check('B1-bug-evidence-not-applicable-for-feature', isNA(r.byRule['doc-first-bug-evidence']), JSON.stringify(r.byRule['doc-first-bug-evidence']));
    // a feature with only docs changed (no code) is fine
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('B1-docs-only-green', r.byRule, []);
    // code under docs/ that is not .md is code; the lock and the translation tree are not
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [LOCK, 'docs-translated/ru/area/topic.md', 'docs/area/img.png'] }] });
    onlyFails('B1-asset-under-docs-is-code', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [LOCK, 'docs-translated/ru/area/topic.md'] }] });
    onlyFails('B1-lock-and-translation-are-not-code', r.byRule, []);

    // check 2
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [CODE] }, { sha: 'c2', email: TW, paths: [FACT] }] });
    onlyFails('B2-code-before-facts', r.byRule, ['doc-first-facts-first']);
    check('B2-names-offending-commit', /c1/.test(r.byRule['doc-first-facts-first'].reason), r.byRule['doc-first-facts-first'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT, CODE] }] });
    onlyFails('B2-single-commit-touching-both', r.byRule, ['doc-first-facts-first']);
    r = await legs({ commits: [{ sha: 'c0', email: CODER, paths: [LOCK] }, { sha: 'c1', email: 'x@y', paths: ['docs-translated/ru/a.md'] }, { sha: 'c2', email: TW, paths: [FACT] }, { sha: 'c3', email: CODER, paths: [CODE] }] });
    onlyFails('B2-lock-and-translation-commits-ignored', r.byRule, []);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE] }, { sha: 'c3', email: TW, paths: [FACT] }] });
    onlyFails('B2-later-fact-commit-allowed', r.byRule, []);

    // check 3
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('B3-non-tech-writer-fact-commit', r.byRule, ['doc-first-author']);
    check('B3-names-commit-and-email', /c1/.test(r.byRule['doc-first-author'].reason) && /kekrop-coder@kekrop\.local/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: TW.toUpperCase(), paths: [FACT] }] });
    onlyFails('B3-email-compared-lowercased', r.byRule, []);
    r = await legs({ commits: [{ sha: 'c1', email: 'kekrop-techwriter@kekrop.local.evil', paths: [FACT] }] });
    onlyFails('B3-exact-match-not-prefix', r.byRule, ['doc-first-author']);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [FACT] }] });
    onlyFails('B3-every-fact-commit-checked', r.byRule, ['doc-first-author']);

    // check 4
    const reqNew = { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} };
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }], headLock: reqNew, baseLock: { facts: {}, tests: {} } });
    onlyFails('B4-new-req-without-test', r.byRule, ['doc-first-req-coverage']);
    check('B4-names-fact-id', /R-A-1/.test(r.byRule['doc-first-req-coverage'].reason), r.byRule['doc-first-req-coverage'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [TEST] }], headLock: { facts: reqNew.facts, tests: { [TEST]: ['R-A-1'] } }, baseLock: null });
    onlyFails('B4-new-req-with-test-green-and-absent-base-lock-is-empty', r.byRule, []);
    r = await legs({
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }],
      headLock: { facts: { 'R-A-1': ['2'.repeat(16), 'req'] }, tests: {} },
      baseLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} },
    });
    onlyFails('B4-changed-fingerprint-req-without-test', r.byRule, ['doc-first-req-coverage']);
    r = await legs({
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }],
      headLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} },
      baseLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} },
    });
    onlyFails('B4-unchanged-req-needs-nothing', r.byRule, []);
    r = await legs({
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }],
      headLock: { facts: { 'I-A-1': ['2'.repeat(16), 'info'] }, tests: {} },
      baseLock: { facts: {}, tests: {} },
    });
    onlyFails('B4-info-fact-needs-nothing', r.byRule, []);
    r = await legs({
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }],
      headLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} },
      baseLock: { facts: { 'R-A-1': ['1'.repeat(16), 'info'] }, tests: {} },
    });
    onlyFails('B4-kind-change-to-req-needs-test', r.byRule, ['doc-first-req-coverage']);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }], headLock: null });
    check('B4-missing-head-lock-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
  }

  // ============================ C. merge commits ================================
  {
    // The merge commit's own diff endpoint answers 500: reading it would surface as doc-first-inputs.
    const r = await legs({
      commits: [
        { sha: 'c1', email: TW, paths: [FACT] },
        { sha: 'm1', email: CODER, paths: [FACT, CODE], merge: true },
        { sha: 'c2', email: CODER, paths: [CODE] },
      ],
    });
    onlyFails('C-merge-commit-ignored-for-2-and-3', r.byRule, []);
    check('C-no-inputs-failure', r.out.length === 7, JSON.stringify(r.out));
    // and a merge commit sitting BEFORE the first fact commit does not satisfy or break ordering
    const r2 = await legs({
      commits: [
        { sha: 'm1', email: CODER, paths: [CODE], merge: true },
        { sha: 'c1', email: TW, paths: [FACT] },
        { sha: 'c2', email: CODER, paths: [CODE] },
      ],
    });
    onlyFails('C-merge-commit-before-facts-not-counted', r2.byRule, []);
  }

  // ============================ D. bug ==========================================
  {
    const lockWithFact = { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} };
    let r = await legs({ taskLabels: ['kind::bug'], commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }], headLock: lockWithFact, baseLock: lockWithFact });
    onlyFails('D5-no-new-test-reference', r.byRule, ['doc-first-bug-evidence']);
    check('D1-code-without-docs-not-required-for-bug', isNA(r.byRule['doc-first-code-needs-docs']), JSON.stringify(r.byRule['doc-first-code-needs-docs']));
    r = await legs({
      taskLabels: ['kind::bug'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D5-new-reference-to-existing-fact-green', r.byRule, []);
    r = await legs({
      taskLabels: ['kind::bug'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
    });
    onlyFails('D5-reference-already-in-base-does-not-count', r.byRule, ['doc-first-bug-evidence']);
    r = await legs({
      taskLabels: ['kind::bug'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-GHOST-9'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D5-reference-naming-no-fact-does-not-count', r.byRule, ['doc-first-bug-evidence']);
    // a fact added by this very MR counts as existing
    r = await legs({
      taskLabels: ['kind::bug'],
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: { facts: {}, tests: {} },
    });
    onlyFails('D5-fact-added-by-this-mr-counts', r.byRule, []);
    // rule 3(c) applies to a bug too
    r = await legs({
      taskLabels: ['kind::bug'],
      commits: [{ sha: 'c1', email: CODER, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D3-bug-non-tech-writer-fact-commit', r.byRule, ['doc-first-author']);
    // check 2 applies to a bug that touches both
    r = await legs({
      taskLabels: ['kind::bug'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }, { sha: 'c2', email: TW, paths: [FACT] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D2-bug-code-before-facts', r.byRule, ['doc-first-facts-first']);
    // check 4 applies to a bug (a new req fact without a test)
    r = await legs({
      taskLabels: ['kind::bug'],
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'], 'R-A-2': ['3'.repeat(16), 'req'] }, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D4-bug-uncovered-new-req', r.byRule, ['doc-first-req-coverage']);
  }

  // ============================ E. chore ========================================
  {
    let r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('E-chore-code-without-docs-green', r.byRule, []);
    check('E-chore-1-2-5-not-applicable', isNA(r.byRule['doc-first-code-needs-docs']) && isNA(r.byRule['doc-first-facts-first']) && isNA(r.byRule['doc-first-bug-evidence']), JSON.stringify(r.byRule));
    r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [FACT] }] });
    onlyFails('E3-chore-non-tech-writer-fact-commit', r.byRule, ['doc-first-author']);
    r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('E3-chore-tech-writer-fact-commit-green', r.byRule, []);
    r = await legs({
      taskLabels: ['kind::chore'],
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }],
      headLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} },
    });
    onlyFails('E4-chore-uncovered-req', r.byRule, ['doc-first-req-coverage']);
    r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }, { sha: 'c2', email: TW, paths: [FACT] }] });
    onlyFails('E2-chore-order-not-checked', r.byRule, []);
  }

  // ============================ F. declared non-task branches ===================
  {
    const uncoveredReq = { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} };
    for (const branch of ['chore/release-v1.2.3', 'chore/agent-core-v1.2.3', 'hotfix/urgent-thing']) {
      let r = await legs({ branch, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }], headLock: uncoveredReq });
      onlyFails('F-' + branch + '-code-without-docs-green', r.byRule, []);
      check('F-' + branch + '-mode', r.byRule['doc-first-branch'].mode === 'declared', JSON.stringify(r.byRule['doc-first-branch']));
      check('F-' + branch + '-others-not-applicable', ['doc-first-code-needs-docs', 'doc-first-facts-first', 'doc-first-req-coverage', 'doc-first-bug-evidence'].every((k) => isNA(r.byRule[k])), JSON.stringify(r.byRule));
      r = await legs({ branch, commits: [{ sha: 'c1', email: CODER, paths: [FACT] }] });
      onlyFails('F-' + branch + '-non-tech-writer-fact-commit-red', r.byRule, ['doc-first-author']);
      r = await legs({ branch, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
      onlyFails('F-' + branch + '-tech-writer-fact-commit-green', r.byRule, []);
    }
  }

  // ============================ G. branch rule ==================================
  {
    let r = await legs({ branch: 'feature/not-declared', commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('G-undeclared-branch-refused', r.byRule, ['doc-first-branch']);
    const reason = r.byRule['doc-first-branch'].reason;
    check('G-names-declared-patterns', /task-branch/.test(reason) && /release-branch/.test(reason) && /extra-branch\[0\]/.test(reason) && /hotfix/.test(reason), reason);
    r = await legs({ taskLabels: ['status::ready'] });
    onlyFails('G-task-without-kind-refused', r.byRule, ['doc-first-branch']);
    check('G-no-kind-reason', /kind::/.test(r.byRule['doc-first-branch'].reason), r.byRule['doc-first-branch'].reason);
    r = await legs({ taskLabels: ['kind::feature', 'kind::bug'] });
    onlyFails('G-task-with-two-kinds-refused', r.byRule, ['doc-first-branch']);
    r = await legs({ taskLabels: ['kind::epic'] });
    onlyFails('G-task-with-unknown-kind-refused', r.byRule, ['doc-first-branch']);
    r = await legs({ taskStatus: 404 });
    onlyFails('G-task-unreadable-refused', r.byRule, ['doc-first-branch']);
    check('G-rest-not-evaluated-after-refusal', r.out.length === 7 && r.out.slice(1).every((l) => isNA(l.result)), JSON.stringify(r.out));
  }

  // ============================ H. Tech-Writer identity =========================
  {
    let r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }] }, { techWriterEmail: undefined });
    onlyFails('H-email-not-declared-refused', r.byRule, ['doc-first-author']);
    check('H-names-config-key', /roles\["tech-writer"\]/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }, { techWriterEmail: undefined });
    check('H-email-not-needed-without-fact-commit', isPass(r.byRule['doc-first-author']) || failing(r.byRule).indexOf('doc-first-author') < 0, JSON.stringify(r.byRule['doc-first-author']));

    const base = {
      schema: 'kekrop-mcp-gitlab-config/1', host: 'h', projectPath: 'g/p', projectId: 1, defaultBranch: 'main', labels: { repo: 'repo::x' },
    };
    const okCfg = policy.validateProjectConfig(Object.assign({}, base, { roles: { 'tech-writer': { username: 'u', patFile: 'p', email: 'a@b.c' } } }));
    check('H-policy-accepts-email', okCfg.ok === true, JSON.stringify(okCfg));
    const noEmail = policy.validateProjectConfig(Object.assign({}, base, { roles: { 'tech-writer': { username: 'u', patFile: 'p' } } }));
    check('H-policy-email-optional', noEmail.ok === true, JSON.stringify(noEmail));
    const badEmail = policy.validateProjectConfig(Object.assign({}, base, { roles: { 'tech-writer': { username: 'u', patFile: 'p', email: 'not-an-email' } } }));
    check('H-policy-refuses-malformed-email', badEmail.ok === false && /roles\.tech-writer\.email/.test(badEmail.reason), JSON.stringify(badEmail));
    const numEmail = policy.validateProjectConfig(Object.assign({}, base, { roles: { 'tech-writer': { username: 'u', patFile: 'p', email: 5 } } }));
    check('H-policy-refuses-non-string-email', numEmail.ok === false, JSON.stringify(numEmail));
  }

  // ============================ I. truncated file list ==========================
  {
    let r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }], changesCount: '5' });
    check('I-count-mismatch-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }], changesCount: '1000+' });
    check('I-count-overflow-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs', JSON.stringify(r.out));
    // a declared non-task branch never reads the MR diff, so a bad count cannot block it
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: TW, paths: [FACT] }], changesCount: '5' });
    onlyFails('I-declared-branch-needs-no-diff', r.byRule, []);
  }

  // ============================ K. rework round 1 ===============================
  {
    const cfg = (o) => JSON.stringify(Object.assign({ docsPaths: ['docs'], lockPath: 'docs/facts.lock', translationPath: 'docs-translated' }, o));

    // K1: the extension is matched case-insensitively, exactly as the layer script governs files.
    let r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: ['docs/area/Topic.MD'] }] });
    onlyFails('K1-upper-case-extension-is-a-fact-file', r.byRule, ['doc-first-author']);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: ['docs/area/Topic.MD'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K1-upper-case-extension-tech-writer-green-and-counts-as-docs', r.byRule, []);

    // K2: docsPaths ["."] makes the repository root a docs root.
    const rootCfg = cfg({ docsPaths: ['.'], lockPath: 'facts.lock' });
    r = await legs({ config: rootCfg, lockPath: 'facts.lock', commits: [{ sha: 'c1', email: CODER, paths: ['README.md'] }] });
    onlyFails('K2-root-docs-path-non-tech-writer-readme', r.byRule, ['doc-first-author']);
    r = await legs({ config: rootCfg, lockPath: 'facts.lock', commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('K2-root-docs-path-code-stays-code', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ config: rootCfg, lockPath: 'facts.lock', commits: [{ sha: 'c1', email: TW, paths: ['README.md'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K2-root-docs-path-green', r.byRule, []);
    // "./docs/" style entries normalize like the script's normalizeRelPath.
    r = await legs({ config: cfg({ docsPaths: ['./docs/'] }), commits: [{ sha: 'c1', email: CODER, paths: [FACT] }] });
    onlyFails('K2-dot-slash-path-normalized', r.byRule, ['doc-first-author']);

    // K3: a config that differs from every default — the paths come from the config, never from defaults.
    const custom = cfg({ docsPaths: ['specs'], lockPath: 'specs/lock.json', translationPath: 'specs-ru' });
    r = await legs({ config: custom, lockPath: 'specs/lock.json', commits: [{ sha: 'c1', email: CODER, paths: ['specs/a.md'] }] });
    onlyFails('K3-custom-docs-path-fact-file', r.byRule, ['doc-first-author']);
    r = await legs({ config: custom, lockPath: 'specs/lock.json', commits: [{ sha: 'c1', email: CODER, paths: ['docs/a.md'] }] });
    onlyFails('K3-default-docs-path-is-code-under-custom-config', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ config: custom, lockPath: 'specs/lock.json', commits: [{ sha: 'c1', email: CODER, paths: ['specs-ru/a.md', 'specs/lock.json'] }] });
    onlyFails('K3-custom-translation-and-lock-are-not-code', r.byRule, []);
    const uncovered = { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} };
    r = await legs({ config: custom, lockPath: 'specs/lock.json', commits: [{ sha: 'c1', email: TW, paths: ['specs/a.md'] }], headLock: uncovered });
    onlyFails('K3-lock-read-at-custom-path', r.byRule, ['doc-first-req-coverage']);
    r = await legs({ config: custom, lockPath: 'specs/lock.json', commits: [{ sha: 'c1', email: TW, paths: ['specs/a.md'] }, { sha: 'c2', email: CODER, paths: [TEST] }], headLock: { facts: uncovered.facts, tests: { [TEST]: ['R-A-1'] } } });
    onlyFails('K3-custom-config-green', r.byRule, []);

    // K4: translationPath lying inside docsPaths — the translation is not a fact file.
    const nested = cfg({ translationPath: 'docs/ru' });
    r = await legs({ config: nested, commits: [{ sha: 'c1', email: CODER, paths: ['docs/ru/area/topic.md'] }] });
    onlyFails('K4-nested-translation-not-a-fact-file', r.byRule, []);
    r = await legs({ config: nested, commits: [{ sha: 'c1', email: CODER, paths: ['docs/ru/area/topic.md', CODE] }] });
    onlyFails('K4-nested-translation-plus-code-is-code-without-docs', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ config: nested, commits: [{ sha: 'c1', email: CODER, paths: [FACT] }] });
    onlyFails('K4-sibling-fact-file-still-governed', r.byRule, ['doc-first-author']);

    // K5: a rename/delete touches the OLD path too (the diff carries old_path).
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [{ old: FACT, new: 'src/topic.md' }] }] });
    onlyFails('K5-rename-out-of-docs-non-tech-writer', r.byRule, ['doc-first-author', 'doc-first-code-needs-docs']);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [{ old: FACT, new: 'src/topic.md' }] }] });
    check('K5-rename-out-of-docs-tech-writer-author-green', isPass(r.byRule['doc-first-author']), JSON.stringify(r.byRule['doc-first-author']));

    // K6: a malformed head lock fails closed instead of silently skipping check 4.
    const goodFact = { fingerprint: '1'.repeat(16), depends: {}, kind: 'req' };
    const lockRaw = (o) => JSON.stringify(Object.assign({ version: 1, facts: { 'R-A-1': goodFact }, tests: {} }, o));
    const inputsOnly = (label, res) => check(label, res.out.length === 1 && res.out[0].result.rule === 'doc-first-inputs' && res.out[0].result.ok === false, JSON.stringify(res.out));
    const c1 = [{ sha: 'c1', email: TW, paths: [FACT] }];
    inputsOnly('K6-fact-without-kind', await legs({ commits: c1, headLockRaw: lockRaw({ facts: { 'R-A-1': { fingerprint: '1'.repeat(16), depends: {} } } }) }));
    inputsOnly('K6-fact-with-unknown-kind', await legs({ commits: c1, headLockRaw: lockRaw({ facts: { 'R-A-1': Object.assign({}, goodFact, { kind: 'misc' }) } }) }));
    inputsOnly('K6-fact-with-bad-fingerprint', await legs({ commits: c1, headLockRaw: lockRaw({ facts: { 'R-A-1': Object.assign({}, goodFact, { fingerprint: 'xyz' }) } }) }));
    inputsOnly('K6-wrong-version', await legs({ commits: c1, headLockRaw: lockRaw({ version: 2 }) }));
    inputsOnly('K6-malformed-tests-entry', await legs({ commits: c1, headLockRaw: lockRaw({ tests: { [TEST]: 'R-A-1' } }) }));
    r = await legs({ commits: c1, headLockRaw: lockRaw({ tests: { [TEST]: { 'R-A-1': '2'.repeat(16) } } }) });
    check('K6-well-formed-lock-passes-validation', r.out.length === 7, JSON.stringify(r.out));
  }

  // ============================ L. assets (Task #750) ===========================
  {
    const ASSET = 'docs/assets/mock.png';
    const SRC_ASSET = 'src/mock.svg';
    const H1 = 'a'.repeat(16);
    const H2 = 'b'.repeat(16);
    const FP = '1'.repeat(16);
    const withAsset = { facts: { 'I-A-1': [FP, 'info', { [ASSET]: H1 }] }, tests: {} };
    const noAsset = { facts: { 'I-A-1': [FP, 'info'] }, tests: {} };

    // check 3: an asset commit must be the Tech-Writer's; a file the lock does not list is plain code.
    let r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: withAsset, baseLock: withAsset });
    onlyFails('L3-asset-commit-by-non-tech-writer', r.byRule, ['doc-first-author']);
    check('L3-names-the-commit', /c1/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [ASSET] }], headLock: withAsset, baseLock: withAsset });
    onlyFails('L3-asset-commit-by-tech-writer-green', r.byRule, []);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: noAsset, baseLock: noAsset });
    onlyFails('L3-unlisted-file-is-code-not-a-fact-file', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [SRC_ASSET] }], headLock: { facts: { 'I-A-1': [FP, 'info', { [SRC_ASSET]: H1 }] }, tests: {} }, baseLock: noAsset });
    onlyFails('L3-asset-outside-docs-still-a-fact-file', r.byRule, ['doc-first-author']);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: noAsset, baseLock: withAsset });
    onlyFails('L3-asset-listed-only-in-base-lock-counts', r.byRule, ['doc-first-author']);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: withAsset, baseLock: noAsset });
    onlyFails('L3-asset-listed-only-in-head-lock-counts', r.byRule, ['doc-first-author']);

    // check 1: an asset change is the docs change a feature's code needs.
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [ASSET] }, { sha: 'c2', email: CODER, paths: [CODE] }], headLock: withAsset, baseLock: noAsset });
    onlyFails('L1-asset-change-satisfies-code-needs-docs', r.byRule, []);
    check('L1-counts-one-fact-file-change', r.byRule['doc-first-code-needs-docs'].factFileChanges === 1 && r.byRule['doc-first-code-needs-docs'].codeChanges === 1, JSON.stringify(r.byRule['doc-first-code-needs-docs']));
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [ASSET] }, { sha: 'c2', email: CODER, paths: [CODE] }], headLock: noAsset, baseLock: noAsset });
    onlyFails('L1-same-commits-with-an-unlisted-file-red', r.byRule, ['doc-first-code-needs-docs']);

    // check 2: the asset commit precedes every code commit; one commit touching both does not count.
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [CODE] }, { sha: 'c2', email: TW, paths: [ASSET] }], headLock: withAsset, baseLock: noAsset });
    onlyFails('L2-code-before-asset', r.byRule, ['doc-first-facts-first']);
    check('L2-names-offending-commit', /c1/.test(r.byRule['doc-first-facts-first'].reason), r.byRule['doc-first-facts-first'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [ASSET, CODE] }], headLock: withAsset, baseLock: noAsset });
    onlyFails('L2-single-commit-with-asset-and-code', r.byRule, ['doc-first-facts-first']);

    // check 4: a req fact whose assets changed is a changed fact; external links are not in the lock.
    const req = (assets) => ({ facts: { 'R-A-1': [FP, 'req', assets] }, tests: {} });
    const c1 = [{ sha: 'c1', email: TW, paths: [ASSET] }];
    r = await legs({ commits: c1, headLock: req({ [ASSET]: H2 }), baseLock: req({ [ASSET]: H1 }) });
    onlyFails('L4-changed-asset-hash-needs-a-test', r.byRule, ['doc-first-req-coverage']);
    check('L4-names-fact-id', /R-A-1/.test(r.byRule['doc-first-req-coverage'].reason), r.byRule['doc-first-req-coverage'].reason);
    r = await legs({ commits: c1, headLock: req({ [ASSET]: H1 }), baseLock: req({ [ASSET]: H1 }) });
    onlyFails('L4-unchanged-asset-needs-nothing', r.byRule, []);
    r = await legs({ commits: c1, headLock: req({ [ASSET]: H1 }), baseLock: req(undefined) });
    onlyFails('L4-added-asset-needs-a-test', r.byRule, ['doc-first-req-coverage']);
    r = await legs({ commits: c1, headLock: req(undefined), baseLock: req({ [ASSET]: H1 }) });
    onlyFails('L4-removed-asset-needs-a-test', r.byRule, ['doc-first-req-coverage']);
    r = await legs({ commits: c1, headLock: req({ [ASSET]: H1, 'docs/assets/two.png': H2 }), baseLock: req({ [ASSET]: H1 }) });
    onlyFails('L4-second-asset-added-needs-a-test', r.byRule, ['doc-first-req-coverage']);
    r = await legs({
      commits: [{ sha: 'c1', email: TW, paths: [ASSET] }, { sha: 'c2', email: CODER, paths: [TEST] }],
      headLock: { facts: { 'R-A-1': [FP, 'req', { [ASSET]: H2 }] }, tests: { [TEST]: ['R-A-1'] } },
      baseLock: req({ [ASSET]: H1 }),
    });
    onlyFails('L4-changed-asset-with-test-green', r.byRule, []);
    r = await legs({ commits: c1, headLock: { facts: { 'I-A-1': [FP, 'info', { [ASSET]: H2 }] }, tests: {} }, baseLock: { facts: { 'I-A-1': [FP, 'info', { [ASSET]: H1 }] }, tests: {} } });
    onlyFails('L4-info-fact-asset-change-needs-nothing', r.byRule, []);

    // lock validation: a malformed assets value fails closed.
    const goodFact = { fingerprint: FP, depends: {}, kind: 'req' };
    const lockRaw = (assets) => JSON.stringify({ version: 1, facts: { 'R-A-1': Object.assign({}, goodFact, { assets }) }, tests: {} });
    const inputsOnly = (label, res) => check(label, res.out.length === 1 && res.out[0].result.rule === 'doc-first-inputs' && res.out[0].result.ok === false && /assets/.test(res.out[0].result.reason), JSON.stringify(res.out));
    inputsOnly('L5-assets-not-an-object', await legs({ commits: c1, headLockRaw: lockRaw('x') }));
    inputsOnly('L5-assets-an-array', await legs({ commits: c1, headLockRaw: lockRaw([ASSET]) }));
    inputsOnly('L5-assets-null', await legs({ commits: c1, headLockRaw: lockRaw(null) }));
    inputsOnly('L5-assets-bad-hash', await legs({ commits: c1, headLockRaw: lockRaw({ [ASSET]: 'zz' }) }));
    inputsOnly('L5-assets-non-string-hash', await legs({ commits: c1, headLockRaw: lockRaw({ [ASSET]: 5 }) }));
    inputsOnly('L5-assets-empty-path', await legs({ commits: c1, headLockRaw: lockRaw({ '': H1 }) }));
    r = await legs({ commits: c1, headLockRaw: lockRaw({ [ASSET]: H1 }) });
    check('L5-well-formed-assets-pass-validation', r.out.length === 7 && r.byRule['doc-first-inputs'] === undefined, JSON.stringify(r.out));

    // the lock is read in every mode: a declared branch sees assets too, and tolerates an absent head lock.
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: withAsset, baseLock: withAsset });
    onlyFails('L6-declared-branch-asset-commit-by-non-tech-writer', r.byRule, ['doc-first-author']);
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: noAsset, baseLock: noAsset });
    onlyFails('L6-declared-branch-unlisted-file-is-code-green', r.byRule, []);
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: TW, paths: [FACT] }], headLock: null, baseLock: null });
    onlyFails('L6-declared-branch-without-a-head-lock-green', r.byRule, []);
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: TW, paths: [FACT] }], headLockRaw: lockRaw('x') });
    check('L6-declared-branch-malformed-lock-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs', JSON.stringify(r.out));
    // a chore applies check 3 and 4 only; an asset commit is covered by 3 there as well.
    r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: withAsset, baseLock: withAsset });
    onlyFails('L7-chore-asset-commit-by-non-tech-writer', r.byRule, ['doc-first-author']);
    // a bug: an asset commit after code fails facts first like a fact-file commit.
    r = await legs({ taskLabels: ['kind::bug'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }, { sha: 'c2', email: TW, paths: [ASSET] }], headLock: { facts: { 'I-A-1': [FP, 'info', { [ASSET]: H1 }] }, tests: { [TEST]: ['I-A-1'] } }, baseLock: noAsset });
    onlyFails('L7-bug-code-before-asset', r.byRule, ['doc-first-facts-first']);
  }

  // ============================ J. through the tools ============================
  {
    sc = scenario({ commits: [{ sha: 'c1', email: CODER, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    mergeCalls = 0;
    const refused = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('J-merge-refuses', refused.isError === true && /\(doc-first-author\)/.test(refused.content[0].text), JSON.stringify(refused));
    check('J-merge-never-merged', mergeCalls === 0, 'merge calls: ' + mergeCalls);

    sc = scenario({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    const checks = await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false });
    const report = JSON.parse(checks.content[0].text);
    const docRows = report.legs.filter((l) => l.rule.indexOf('doc-first-') === 0);
    check('J-checks-six-rows', docRows.length === 6, JSON.stringify(docRows));
    check('J-checks-feature-rows', docRows.filter((l) => l.status === 'pass').length === 5 && docRows.filter((l) => l.status === 'not-applicable').length === 1, JSON.stringify(docRows));
    const merged = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('J-compliant-merges', merged.isError === false && mergeCalls === 1, JSON.stringify(merged) + ' calls=' + mergeCalls);

    sc = scenario({ branch: 'feature/not-declared', commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    mergeCalls = 0;
    const undeclared = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('J-undeclared-branch-refused-by-tool', undeclared.isError === true && /\(doc-first-branch\)/.test(undeclared.content[0].text) && mergeCalls === 0, JSON.stringify(undeclared));

    // The doc-first legs run BEFORE the declared barrier leg: a doc-first refusal must never cost a
    // barrier run (the playable job below is only played once every doc-first leg is green).
    const playable = [{ id: 5, name: 'e2e', status: 'manual' }];
    sc = scenario({ jobs: playable, commits: [{ sha: 'c1', email: CODER, paths: [FACT] }] });
    mergeCalls = 0;
    playCalls = 0;
    const noBarrierRun = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('J-barrier-doc-first-refusal-first', noBarrierRun.isError === true && /\(doc-first-author\)/.test(noBarrierRun.content[0].text), JSON.stringify(noBarrierRun));
    check('J-barrier-never-played-on-doc-first-refusal', playCalls === 0 && mergeCalls === 0, 'plays=' + playCalls + ' merges=' + mergeCalls);
    sc = scenario({ jobs: playable, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    const barrierRuns = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('J-barrier-played-once-when-doc-first-green', barrierRuns.isError === true && /\(barrier-started\)/.test(barrierRuns.content[0].text) && playCalls === 1 && mergeCalls === 0, JSON.stringify(barrierRuns) + ' plays=' + playCalls);
  }

  // ============================ M. chore verdict leg (Task #801) =================
  // MCP-MR-22: a chore task branch is refused without review::no-behaviour-change, through both tools.
  // MCP-MR-23: not-applicable for feature, bug, declared non-task branches and a project without the layer.
  // MCP-MR-24: the label is the MR's, independent of review::approved (neither satisfies the other).
  {
    const VERDICT = 'chore-no-behaviour-change';
    const chore = { taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] };
    let r = await legs(Object.assign({}, chore, { mrLabels: ['review::approved', 'review::no-behaviour-change'] }));
    check('M22-chore-with-label-passes', isPass(r.byRule[VERDICT]), JSON.stringify(r.byRule[VERDICT]));
    onlyFails('M22-chore-with-label-green', r.byRule, []);
    r = await legs(Object.assign({}, chore, { mrLabels: ['review::approved'] }));
    check('M22-chore-without-label-fails-naming-leg', r.byRule[VERDICT] && r.byRule[VERDICT].ok === false && r.byRule[VERDICT].rule === VERDICT && /review::no-behaviour-change/.test(r.byRule[VERDICT].reason), JSON.stringify(r.byRule[VERDICT]));
    onlyFails('M22-chore-without-label-only-this-leg-fails', r.byRule, [VERDICT]);
    r = await legs(Object.assign({}, chore, { mrLabels: ['review::no-behaviour-change'] }));
    check('M24-label-does-not-replace-approval-here-and-is-enough-for-leg', isPass(r.byRule[VERDICT]), JSON.stringify(r.byRule[VERDICT]));
    r = await legs(Object.assign({}, chore, { mrLabels: ['qa::passed'] }));
    check('M22-other-sign-offs-do-not-satisfy', r.byRule[VERDICT] && r.byRule[VERDICT].ok === false, JSON.stringify(r.byRule[VERDICT]));
    // MCP-MR-23: review waived by review::not-applicable (and no review::approved) -> not-applicable, never a refusal.
    r = await legs(Object.assign({}, chore, { mrLabels: ['review::not-applicable'] }));
    check('M23-review-waived-not-applicable', isNA(r.byRule[VERDICT]), JSON.stringify(r.byRule[VERDICT]));
    // With review::approved beside it the waiver is not what satisfies approval: the verdict is required again.
    r = await legs(Object.assign({}, chore, { mrLabels: ['review::approved', 'review::not-applicable'] }));
    check('M23-approved-beside-waiver-still-required', r.byRule[VERDICT] && r.byRule[VERDICT].ok === false, JSON.stringify(r.byRule[VERDICT]));

    for (const [name, over] of [
      ['feature', { taskLabels: ['kind::feature'], commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE] }] }],
      ['bug', { taskLabels: ['kind::bug'], commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }], headLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: { [TEST]: ['R-A-1'] } }, baseLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'] }, tests: {} } }],
      ['release-branch', { branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }],
      ['revendor-branch', { branch: 'chore/agent-core-v1.2.3', commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }],
      ['extra-branch', { branch: 'hotfix/urgent-thing', commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }],
    ]) {
      r = await legs(Object.assign({}, over, { mrLabels: ['review::approved'] }));
      check('M23-' + name + '-not-applicable', isNA(r.byRule[VERDICT]), JSON.stringify(r.byRule[VERDICT]));
    }
    r = await legs({ config: null, taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }], mrLabels: ['review::approved'] });
    check('M23-no-layer-not-applicable', isNA(r.byRule[VERDICT]), JSON.stringify(r.byRule[VERDICT]));
    // An unresolvable kind is refused by the doc-first branch leg alone: no second refusal from this leg.
    r = await legs({ taskLabels: [], mrLabels: ['review::approved'] });
    onlyFails('M23-unresolvable-kind-single-refusal', r.byRule, ['doc-first-branch']);

    // Through the tools.
    sc = scenario(Object.assign({}, chore, { mrLabels: ['review::approved'] }));
    mergeCalls = 0;
    const refused = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('M22-mr-merge-refuses-naming-leg', refused.isError === true && /\(chore-no-behaviour-change\)/.test(refused.content[0].text) && mergeCalls === 0, JSON.stringify(refused) + ' merges=' + mergeCalls);
    const dry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    const row = dry.legs.find((l) => l.rule === VERDICT);
    check('M22-checks-reports-fail', row && row.status === 'fail', JSON.stringify(row));
    sc = scenario(Object.assign({}, chore, { mrLabels: ['review::approved', 'review::no-behaviour-change'] }));
    mergeCalls = 0;
    const merged = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('M22-mr-merge-merges-with-label', merged.isError === false && mergeCalls === 1, JSON.stringify(merged) + ' merges=' + mergeCalls);
    const dry2 = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('M22-checks-reports-pass', dry2.legs.find((l) => l.rule === VERDICT).status === 'pass', JSON.stringify(dry2.legs));
    // MCP-MR-24: the label alone never replaces review::approved.
    sc = scenario(Object.assign({}, chore, { mrLabels: ['review::no-behaviour-change'] }));
    mergeCalls = 0;
    const noApproval = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('M24-label-never-replaces-approval', noApproval.isError === true && /\(approval\)/.test(noApproval.content[0].text) && mergeCalls === 0, JSON.stringify(noApproval));
    // Feature MR through mr_merge_checks: the leg is reported not-applicable.
    sc = scenario({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE] }], mrLabels: ['review::approved'] });
    const dry3 = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('M23-checks-reports-not-applicable', dry3.legs.find((l) => l.rule === VERDICT).status === 'not-applicable', JSON.stringify(dry3.legs));
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-doc-first-gate.test.sh cases passed (layer absent -> six not-applicable legs, also through mr_merge_checks, ' +
      'a failing/malformed config read fails closed; feature checks 1-4 each red then green; merge commits never read; bug check 5 ' +
      'plus 2/3/4; chore 3/4 and the verdict leg; declared non-task branches (release, re-vendor, extra-branches) check 3 only; undeclared branch and ' +
      'unresolvable Task kind refused; missing Tech-Writer email refused naming the config key; truncated MR file list fails closed; ' +
      'mr_merge refuses on the first doc-first leg without merging and a compliant fixture merges once; ' +
      'assets: an asset path in either lock is a fact file for checks 1-3 and never code, a changed/added/removed asset hash ' +
      'makes a req fact changed for check 4, malformed lock assets fail closed)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  // The stub server would otherwise keep the process alive forever after a throw.
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
