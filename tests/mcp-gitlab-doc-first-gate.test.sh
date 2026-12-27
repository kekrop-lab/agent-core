#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-MR-46 — the merge gate and the handoff_accept warning classify identically, each item judged under the base and the head config (block O)
#   MCP-MR-41 — which paths count as code for the doc-first legs (linked lock copy and non-Markdown file under a docs path are not code)
#   MCP-MR-15 — the doc-first legs are not-applicable unless the config exists at the MR base or the MR head
#   MCP-MR-43 — the legs read the config at the MR base and the MR head; a path is not code unless neither says so; one side absent -> the other's; unreadable -> doc-first-inputs
#   MCP-MR-44 — every other classification keeps a check applying: exempt only under both configs, the lock only under both, a fact file for check 1 only under both, check 2 evaluated per config
#   MCP-MR-45 — the author check takes a fact file under either config; each side's lock is read at its own lockPath
#   MCP-MR-16 — the Task kind comes from the source branch's Task
#   MCP-MR-17 — the author check reads the Tech-Writer email from the project config at the target branch tip (the MR head only on docs-layer adoption)
#   MCP-MR-22 — a kind::chore Task's task branch is refused without the review::no-behaviour-change label
#   MCP-MR-23 — the chore verdict leg is not-applicable outside a kind::chore task branch in a docs-layer project,
#              layer kinds that follow chore included (VEN-KIND-4, UI-DSG-11, UI-TRN-13)
#   MCP-MR-24 — the label lives on the MR, independent of review::approved
#   MCP-MR-12 — the dry run reports the new legs (bug verdict, kind legs) like the real gate
#   MCP-MR-27 — a bug MR that adds, removes, edits or demotes a fact is refused under doc-first-bug-facts-kept (measured over the locks)
#   MCP-MR-28 — every new test reference of a bug MR must name a fact listed in the Task's Facts field
#   MCP-MR-29 — a bug Task's task branch is refused without review::bug-confirmed (rule bug-confirmed)
#   MCP-MR-30 — the bug verdict leg is not-applicable outside a bug task branch in a docs-layer project
#   MCP-MR-31 — the label lives on the MR with the lifetime of review::approved (who may add it: permissions test)
#   MCP-MR-32 — a fact is edited on a changed body or a req -> info demotion, removed when absent from the head lock; info -> req, depends, assets are metadata
#   MCP-MR-33 — a chore MR that edits or removes an existing fact is refused under doc-first-existing-facts-kept
#   MCP-MR-34 — a change or feature MR lists every edited or removed fact in the Facts field (doc-first-change-facts); a change adds no fact; a feature adds one (doc-first-feature-adds-fact)
#   MCP-MR-35 — the Facts field is read at merge time; a malformed one fails closed as doc-first-inputs, a failed Task read refuses under doc-first-branch
#   MCP-MR-36 — a refusal names its rule and every offending file, fact ID or label, identically in both tools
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
# tests-core CI job (tests/mcp-gitlab-*.test.sh glob) with no further wiring.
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
#   N. kind legs (Task #818, #827): bug (no fact added, removed, edited or demoted over the locks; metadata passes, new test references listed in the Task's Facts
#      field, review::bug-confirmed), chore (no existing fact edited or removed, either
#      fact kind), change (edits listed, none added), feature (adds a fact, edits listed), a malformed Facts field
#      failing closed, the not-applicable cases, and both merge tools reporting the same refusals.
#   O. two configs (Task #982; MCP-MR-43/44/46): an MR that edits the docs-facts config in its own diff cannot reclassify its paths --
#      (a) head adds `src` to docsPaths: its code is still code (code-needs-docs, facts-first), also through mr_merge / mr_merge_checks;
#      (b) head removes a docs path: a commit under it still needs the Tech-Writer (author) and is code; (c) head adds a
#      linkedRepositories copyPath: that file is code; (d) config absent at base: the head config applies; (e) config absent at
#      head: the legs still run by the base config; absent at both: not-applicable; an unreadable base config fails closed.
#   J. through the tools: mr_merge refuses on the first failing doc-first leg
#      naming its rule and never merges; a compliant fixture merges once.
#
# Usage: sh tests/mcp-gitlab-doc-first-gate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export TREE_LISTING="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/tree-listing.cjs"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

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
const caseGuard = require(process.env.CASE_GUARD);
const { treeListing } = require(process.env.TREE_LISTING);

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
    // depends is { dependencyID: that dependency's fingerprint } exactly as docs-facts.cjs writes it (v[3], optional)
    facts[id] = { fingerprint: v[0], depends: v[3] || {}, kind: v[1] };
    if (v[2]) facts[id].assets = v[2]; // optional repo-file asset hashes (Task #750)
  }
  const tests = {};
  for (const [file, ids] of Object.entries(spec.tests || {})) {
    tests[file] = {};
    for (const id of ids) tests[file][id] = 'f'.repeat(16);
  }
  return JSON.stringify({ version: 1, facts, tests }, null, 2) + '\n';
}

const PROJECT_CFG_PATH = '.claude/mcp-gitlab-config.json';
function projectCfgText(email) {
  const role = { username: 'kekrop-techwriter', patFile: 'x.pat' };
  if (email !== null) role.email = email;
  return JSON.stringify({ roles: { 'tech-writer': role } });
}

// commits: oldest first, {sha, email, paths, merge?}
function scenario(over) {
  // Each scenario is another repository under the same shas, so nothing the server keeps by sha may cross into it.
  require(path.join(toolsDir, 'lib', 'commit-paths.cjs')).clearCache();
  require(path.join(toolsDir, 'lib', 'repo-tree.cjs')).clearListings();
  const s = Object.assign(
    {
      branch: 'task/749-doc-first',
      taskLabels: ['kind::feature', 'status::ready'],
      taskStatus: 200,
      taskFacts: null, // the Task's Facts field as a list of IDs; null = no block at all (absent)
      taskDescriptionRaw: null, // verbatim Task description, overriding taskFacts
      config: JSON.stringify({ docsPaths: ['docs'], lockPath: 'docs/facts.lock', translationPath: 'docs-translated', testPaths: ['tests'] }),
      configStatus: 200,
      // MCP-MR-17: where the Tech-Writer email comes from. The target branch ('main') tip and the MR head each
      // serve the project config file; an email of null means the config declares none.
      targetDocsLayer: true, // .claude/docs-facts.json exists at the target tip (false = the MR adopts the layer)
      targetEmail: 'KeKrop-TechWriter@Kekrop.Local',
      headEmail: 'KeKrop-TechWriter@Kekrop.Local',
      cfgRepoPath: PROJECT_CFG_PATH, // where the stub serves the project config (must equal the server's repository path)
      targetCfgStatus: 200, // 404 = absent, any other non-200 = the read of the project config at the target tip fails
      targetCfgRaw: null, // verbatim project config text at the target tip, overriding targetEmail
      commits: [],
      diffPaths: null, // derived from commits unless given
      changesCount: null, // derived unless given
      diffsShortBy: 0, // Task #1162: the paginated MR diffs omit this many trailing entries
      rereadHead: null, // Task #1162: the head sha a later GET of the MR reports (a push during the read)
      headLock: { facts: {}, tests: {} },
      baseLock: { facts: {}, tests: {} },
      lockPath: 'docs/facts.lock', // where the stub serves the lock (must equal config.lockPath)
      headLockRaw: null, // verbatim lock text, overriding headLock
      jobs: [{ id: 1, name: 'e2e', status: 'success' }],
      mrLabels: ['review::approved', 'review::no-behaviour-change', 'review::bug-confirmed'],
    },
    over || {},
  );
  // A feature adds at least one fact (doc-first-feature-adds-fact, Task #827): unless a case sets its own head lock,
  // give a feature's head lock one fact the base lock lacks, so the legs under test are not masked by that rule.
  // A case that tests the rule itself (or a feature adding nothing) passes noNewFact.
  if (!s.noNewFact && s.headLock && s.headLockRaw === null && s.taskLabels.filter((l) => l === 'kind::feature').length === 1) {
    s.headLock = { facts: Object.assign({ 'F-NEW-1': ['9'.repeat(16), 'info'] }, s.headLock.facts), tests: s.headLock.tests };
  }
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
    head_pipeline: { id: 900, status: 'success', sha: HEAD },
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

    if (p === root + '/merge_requests/7' && method === 'GET') {
      const o = mrObject(7);
      if (sc.rereadHead) o.diff_refs = Object.assign({}, o.diff_refs, { head_sha: sc.rereadHead });
      return json(200, o);
    }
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
    if (p === root + '/pipelines' && method === 'GET') return json(200, [], { 'X-Next-Page': '' }); // #949: no push pipeline in this fixture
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
          // Task #1167: a chain, so the first parent of a commit is the previous commit (the first one's is the base).
          parent_ids: (() => { const prev = sc.commits.indexOf(c) > 0 ? sc.commits[sc.commits.indexOf(c) - 1].sha : BASE; return c.merge ? [prev, 'p2'] : [prev]; })(),
        }));
      return json(200, list, { 'X-Next-Page': '' });
    }
    const cd = p.match(new RegExp('^' + root + '/repository/commits/([^/]+)/diff$'));
    if (cd) {
      const c = sc.commits.find((x) => x.sha === cd[1]);
      if (!c || c.merge) return json(500, { message: 'stub: this commit diff must never be read: ' + cd[1] });
      // A path is a string (touched in place) or {old, new} (a rename: the diff carries both paths).
      // c.served (Task #1167): what the instance serves for a commit over the diff limits, a truncated list.
      return json(200, (c.served || c.paths).map((x) => (typeof x === 'string' ? { old_path: x, new_path: x } : { old_path: x.old, new_path: x.new })), { 'X-Next-Page': '' });
    }
    if (p === root + '/repository/branches/main') return json(200, { name: 'main', commit: { id: TIP } });
    if (p === root + '/repository/compare') {
      if (urlObj.searchParams.get('to') === TIP) return json(200, { commits: [], diffs: [] });
      // Task #1162: like GitLab, compare is capped at 1000 entries (changes_count then reads "N+").
      return json(200, { commits: [], diffs: sc.diffPaths.slice(0, 1000).map((x) => ({ old_path: x, new_path: x })) });
    }
    // Task #1162: the paginated MR diffs, uncapped; sc.diffsShortBy drops that many trailing entries (a short read).
    if (p === root + '/merge_requests/7/diffs' && method === 'GET') {
      const all = sc.diffPaths.slice(0, sc.diffPaths.length - sc.diffsShortBy).map((x) => ({ old_path: x, new_path: x }));
      const perPage = Number(urlObj.searchParams.get('per_page') || 20);
      const page = Number(urlObj.searchParams.get('page') || 1);
      const last = page * perPage >= all.length;
      return json(200, all.slice((page - 1) * perPage, page * perPage), { 'X-Next-Page': last ? '' : String(page + 1) });
    }
    // Task #1167: the recursive trees an over-the-limit MR is read from (keyset pagination, Link rel="next"). The base
    // tree is empty and the head tree holds every path of the scenario, so the tree comparison yields sc.diffPaths.
    if (p === root + '/repository/tree' && method === 'GET') {
      if (urlObj.searchParams.get('pagination') !== 'keyset') {
        return json(500, { message: 'stub: the tree must be read with keyset pagination' });
      }
      const ref = urlObj.searchParams.get('ref');
      const dir = urlObj.searchParams.get('path') || '';
      // treeRefs: the commits whose root was listed; treeListings: every listing, by commit and directory.
      if (dir === '') (sc.treeRefs = sc.treeRefs || []).push(ref);
      (sc.treeListings = sc.treeListings || []).push(ref + ':' + dir);
      let files = [];
      if (ref === HEAD) {
        files = sc.diffPaths.map((x, i) => [x, 'blob' + i]);
      } else if (ref === 'unreadable-tree-ref' || (sc.badTreeRef && ref === sc.badTreeRef)) {
        return json(404, { message: '404 Tree Not Found' });
      } else if (sc.commits.some((c) => c.sha === ref)) {
        // The cumulative tree at a commit: every path touched up to it, its id the last commit touching it (a rename
        // deletes the old path and adds the new one).
        const tree = new Map();
        for (let i = 0; i <= sc.commits.findIndex((c) => c.sha === ref); i += 1) {
          if (sc.commits[i].merge) { for (const x of sc.commits[i].mergeAdds || []) tree.set(x, 'm' + i); continue; } // a merge's own tree additions (rename on the default branch, conflict resolution)
          for (const x of sc.commits[i].paths) {
            if (typeof x === 'string') tree.set(x, 'c' + i);
            else { tree.delete(x.old); tree.set(x.new, 'c' + i); }
          }
        }
        files = [...tree.entries()];
      }
      const rows = treeListing(files.map(([x, id]) => ({ id, name: x.split('/').pop(), type: 'blob', path: x, mode: '100644' })), dir, urlObj.searchParams.get('recursive') === 'true');
      const perPage = Number(urlObj.searchParams.get('per_page') || 20);
      const offset = Number(urlObj.searchParams.get('page_token') || 0);
      const next = offset + perPage;
      return json(200, rows.slice(offset, next), next < rows.length ? { Link: '<http://stub/tree?page_token=' + next + '&pagination=keyset>; rel="next"' } : {});
    }
    const f = p.match(new RegExp('^' + root + '/repository/files/(.+)/raw$'));
    if (f) {
      const file = decodeURIComponent(f[1]);
      const ref = urlObj.searchParams.get('ref');
      if (file === sc.cfgRepoPath) {
        if (ref === HEAD) return raw(projectCfgText(sc.headEmail));
        if (sc.targetCfgStatus === 404) return json(404, { message: '404 File Not Found' });
        if (sc.targetCfgStatus !== 200) return json(sc.targetCfgStatus, { message: 'stub' });
        return raw(sc.targetCfgRaw !== null ? sc.targetCfgRaw : projectCfgText(sc.targetEmail));
      }
      if (file === '.claude/docs-facts.json') {
        // Task #982: headConfig / baseConfig serve a different config per side (null = absent); undefined = the one shared config below.
        const side = ref === HEAD ? sc.headConfig : ref === BASE ? sc.baseConfig : undefined;
        if (ref === BASE && sc.baseConfigStatus) return json(sc.baseConfigStatus, { message: 'stub' });
        if (side !== undefined) return side === null ? json(404, { message: '404 File Not Found' }) : raw(side);
        if (ref !== HEAD && !sc.targetDocsLayer) return json(404, { message: '404 File Not Found' });
        if (sc.configStatus !== 200) return json(sc.configStatus, { message: 'stub' });
        if (sc.config === null) return json(404, { message: '404 File Not Found' });
        return raw(sc.config);
      }
      // Task #982: headLockPath / baseLockPath serve the lock at the path a side's own config names.
      const lockFile = ref === HEAD && sc.headLockPath ? sc.headLockPath : ref === BASE && sc.baseLockPath ? sc.baseLockPath : sc.lockPath;
      if (file === lockFile) {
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
      const body = sc.taskDescriptionRaw !== null ? sc.taskDescriptionRaw : 'fixture task' + (sc.taskFacts ? '\n\n```kekrop-facts/1\n' + JSON.stringify(sc.taskFacts) + '\n```' : '');
      return json(200, { iid: Number(t[1]), labels: sc.taskLabels, description: body });
    }
    return json(404, { message: 'not found in stub: ' + method + ' ' + p });
  });
});

const NAMING = { 'extra-branches': ['^hotfix/[a-z0-9-]+$'] };

async function legs(over) {
  sc = scenario(over);
  const { client } = ctxLib.getClient();
  const out = await mergeGate.evaluateDocFirstLegs({
    client,
    projectId: PROJECT_ID,
    mr: mrObject(7),
    mrIid: 7,
    naming: NAMING,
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
  // The server loads its config by a path relative to its working directory (the repository root in a real
  // wiring); the check reads the same repository path at the target branch. Mirror that: chdir into the work dir.
  fs.mkdirSync(path.join(workDir, '.claude'), { recursive: true });
  process.chdir(workDir);
  const cfgPath = path.join(workDir, PROJECT_CFG_PATH);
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
  process.env.MCP_GITLAB_PROJECT_CONFIG = PROJECT_CFG_PATH;
  ctxLib.loadAndCacheProjectConfig();

  // ============================ A. layer not selected ==========================
  {
    const r = await legs({ config: null, commits: [{ sha: 'c1', email: CODER, paths: [CODE, FACT] }] });
    check('A-all-legs-listed', r.out.length === 14, JSON.stringify(r.out.map((l) => l.leg)));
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
    check('A-tool-ten-rows', rows.length === 10, JSON.stringify(report.legs.map((l) => l.leg)));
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
    // MCP-MR-41: a non-Markdown file under a docs path is not code (it used to be, #978); outside every docs path it is
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [LOCK, 'docs-translated/ru/area/topic.md', 'docs/area/img.png'] }] });
    onlyFails('B1-non-md-under-docs-is-not-code', r.byRule, []);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [LOCK, 'src/area/img.png'] }] });
    onlyFails('B1-non-md-outside-docs-is-code', r.byRule, ['doc-first-code-needs-docs']);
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
      taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [{ sha: 'c1', email: TW, paths: [FACT] }],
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
      // info -> req alone is metadata (not an edit), yet the req fact still needs a test under check 4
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
    check('C-no-inputs-failure', r.out.length === 14, JSON.stringify(r.out));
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
    let r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }], headLock: lockWithFact, baseLock: lockWithFact });
    onlyFails('D5-no-new-test-reference', r.byRule, ['doc-first-bug-evidence']);
    check('D1-code-without-docs-not-required-for-bug', isNA(r.byRule['doc-first-code-needs-docs']), JSON.stringify(r.byRule['doc-first-code-needs-docs']));
    r = await legs({
      taskLabels: ['kind::bug'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D5-new-reference-to-existing-fact-green', r.byRule, []);
    r = await legs({
      taskLabels: ['kind::bug'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
    });
    onlyFails('D5-reference-already-in-base-does-not-count', r.byRule, ['doc-first-bug-evidence']);
    r = await legs({
      taskLabels: ['kind::bug'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-GHOST-9'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D5-reference-naming-no-fact-does-not-count', r.byRule, ['doc-first-bug-evidence']);
    // a bug adds no fact (MCP-MR-27): a fact added by this very MR is refused by the no-fact-file leg, not by the evidence leg
    r = await legs({
      taskLabels: ['kind::bug'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: { facts: {}, tests: {} },
    });
    onlyFails('D5-fact-added-by-this-mr-refused-by-no-fact-file', r.byRule, ['doc-first-bug-facts-kept']);
    // rule 3(c) applies to a bug too
    r = await legs({
      taskLabels: ['kind::bug'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: CODER, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D3-bug-non-tech-writer-fact-commit', r.byRule, ['doc-first-author']);
    // check 2 applies to a bug that touches both
    r = await legs({
      taskLabels: ['kind::bug'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST] }, { sha: 'c2', email: TW, paths: [FACT] }],
      headLock: { facts: lockWithFact.facts, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D2-bug-code-before-facts', r.byRule, ['doc-first-facts-first']);
    // check 4 applies to a bug (a new req fact without a test)
    r = await legs({
      taskLabels: ['kind::bug'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: TW, paths: [FACT] }, { sha: 'c2', email: CODER, paths: [CODE, TEST] }],
      headLock: { facts: { 'R-A-1': ['1'.repeat(16), 'req'], 'R-A-2': ['3'.repeat(16), 'req'] }, tests: { [TEST]: ['R-A-1'] } },
      baseLock: lockWithFact,
    });
    onlyFails('D4-bug-uncovered-new-req', r.byRule, ['doc-first-req-coverage', 'doc-first-bug-facts-kept']);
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
    check('G-rest-not-evaluated-after-refusal', r.out.length === 14 && r.out.slice(1).every((l) => isNA(l.result)), JSON.stringify(r.out));
  }

  // ============================ H. Tech-Writer identity =========================
  {
    let r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }], targetEmail: null });
    onlyFails('H-email-not-declared-refused', r.byRule, ['doc-first-author']);
    check('H-names-config-key', /roles\["tech-writer"\]/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [CODE] }], targetEmail: null });
    check('H-email-not-needed-without-fact-commit', isPass(r.byRule['doc-first-author']) || failing(r.byRule).indexOf('doc-first-author') < 0, JSON.stringify(r.byRule['doc-first-author']));

    // MCP-MR-17 source rule. Case 1 (the original failure): the target has no docs layer and no email, the MR
    // introduces both and a fact-file commit authored by that email -> adoption reads the MR head -> passes.
    const OTHER = 'someone-else@kekrop.local';
    r = await legs({ targetDocsLayer: false, targetEmail: null, headEmail: TW, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('H17-1-adoption-reads-mr-head', r.byRule, []);
    check('H17-1-author-passes', isPass(r.byRule['doc-first-author']), JSON.stringify(r.byRule['doc-first-author']));
    // Adoption with the email still missing at the head keeps the "declares no" refusal.
    r = await legs({ targetDocsLayer: false, targetEmail: null, headEmail: null, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('H17-1b-adoption-no-email-refused', r.byRule, ['doc-first-author']);
    check('H17-1b-declares-no-email', /declares no Tech-Writer commit email \(check 3\)/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    // Case 2: the target has the layer and email A; the MR changes it to B and authors the fact commit as B -> refused.
    r = await legs({ targetEmail: TW, headEmail: OTHER, commits: [{ sha: 'c1', email: OTHER, paths: [FACT] }] });
    onlyFails('H17-2-mr-head-email-ignored', r.byRule, ['doc-first-author']);
    check('H17-2-not-authored-by-tech-writer', /not authored by the Tech-Writer/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    // Case 3: the target has the layer but no email; the MR adds one -> refused with the "declares no" reason.
    r = await legs({ targetEmail: null, headEmail: TW, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('H17-3-mr-added-email-ignored', r.byRule, ['doc-first-author']);
    check('H17-3-declares-no-email', /declares no Tech-Writer commit email \(check 3\)/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    // Case 4: the target's email differs from the server's loaded config (TW) -> the target's value decides.
    r = await legs({ targetEmail: OTHER, headEmail: OTHER, commits: [{ sha: 'c1', email: OTHER, paths: [FACT] }] });
    onlyFails('H17-4-target-email-used', r.byRule, []);
    r = await legs({ targetEmail: OTHER, headEmail: OTHER, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('H17-4-loaded-config-email-not-used', r.byRule, ['doc-first-author']);
    // Case 5: a non-404 read failure of the target config, or an unparseable one, fails closed.
    r = await legs({ targetCfgStatus: 500, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('H17-5-read-error-fails-closed', r.byRule, ['doc-first-inputs']);
    r = await legs({ targetCfgRaw: '{ not json', commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('H17-5-unparseable-fails-closed', r.byRule, ['doc-first-inputs']);
    // A 404 on the target config is "no email", not an input failure.
    r = await legs({ targetCfgStatus: 404, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('H17-5-404-is-no-email', r.byRule, ['doc-first-author']);
    // No fact-file commit: the email is never read, so a broken target config does not matter.
    r = await legs({ targetCfgStatus: 500, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    check('H17-no-fact-commit-no-read', failing(r.byRule).indexOf('doc-first-inputs') < 0, JSON.stringify(r.byRule));

    // The repository path of the server's config (MCP-MR-17): relative default maps to itself, a nested relative
    // path to posix form, a path outside the working directory throws (no silent fallback).
    check('H17-path-default-maps-to-itself', ctxLib.getProjectConfigRepoPath() === PROJECT_CFG_PATH, ctxLib.getProjectConfigRepoPath());
    const savedCfgEnv = process.env.MCP_GITLAB_PROJECT_CONFIG;
    try {
      process.env.MCP_GITLAB_PROJECT_CONFIG = './conf/nested/../cfg.json';
      check('H17-path-nested-relative-posix', ctxLib.getProjectConfigRepoPath() === 'conf/cfg.json', ctxLib.getProjectConfigRepoPath());
      // Gate level: the stub serves the config at a non-default path and the check reads exactly that path.
      process.env.MCP_GITLAB_PROJECT_CONFIG = 'conf/cfg.json';
      r = await legs({ cfgRepoPath: 'conf/cfg.json', targetEmail: OTHER, commits: [{ sha: 'c1', email: OTHER, paths: [FACT] }] });
      onlyFails('H17-path-non-default-read', r.byRule, []);
      r = await legs({ cfgRepoPath: PROJECT_CFG_PATH, commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
      onlyFails('H17-path-default-not-read-when-config-elsewhere', r.byRule, ['doc-first-author']);
      // Outside the working directory: fail closed as doc-first-inputs, naming the env var.
      process.env.MCP_GITLAB_PROJECT_CONFIG = path.resolve(workDir, '..', 'elsewhere', 'cfg.json');
      let threw = null;
      try { ctxLib.getProjectConfigRepoPath(); } catch (e) { threw = e; }
      check('H17-path-outside-cwd-throws', threw && /MCP_GITLAB_PROJECT_CONFIG/.test(threw.message), String(threw));
      r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
      onlyFails('H17-path-outside-cwd-fails-closed', r.byRule, ['doc-first-inputs']);
      check('H17-path-outside-cwd-names-env', /MCP_GITLAB_PROJECT_CONFIG/.test(r.byRule['doc-first-inputs'].reason), r.byRule['doc-first-inputs'].reason);
    } finally {
      process.env.MCP_GITLAB_PROJECT_CONFIG = savedCfgEnv;
    }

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
    // Task #1162 (MCP-MR-41): a 1200-file MR whose changes_count is "1000+" and whose compare is capped at 1000 is read
    // completely through the paginated MR diffs.
    const bigPaths = [];
    for (let i = 0; i < 1200; i += 1) bigPaths.push('docs/area/big-' + i + '.md');
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT].concat(bigPaths.slice(1)) }], diffPaths: [FACT].concat(bigPaths.slice(1)), changesCount: '1000+' });
    check('I-over-cap-inputs-pass', r.byRule['doc-first-inputs'] === undefined && r.out.length === 14, JSON.stringify(r.out));
    onlyFails('I-over-cap-valid-shape-green', r.byRule, []);
    // a code file beyond entry 1000 (and beyond compare's cap) is still caught by check 2: the checks ran over the full list
    r = await legs({
      commits: [{ sha: 'c1', email: CODER, paths: bigPaths.concat([CODE, FACT]) }],
      diffPaths: bigPaths.concat([CODE]),
      changesCount: '1000+',
    });
    check('I-over-cap-code-beyond-1000-refused-by-facts-first', r.byRule['doc-first-inputs'] === undefined && r.byRule['doc-first-facts-first'] && r.byRule['doc-first-facts-first'].ok === false, JSON.stringify(r.out));
    // "N+" means more than N: exactly N entries is the shape of a read cut at the limit (refused), N+1 is accepted
    const exactly1000 = [FACT].concat(bigPaths.slice(1, 1000));
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }], diffPaths: exactly1000, changesCount: '1000+' });
    check('I-over-cap-exactly-N-entries-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT].concat(bigPaths.slice(1, 1001)) }], diffPaths: [FACT].concat(bigPaths.slice(1, 1001)), changesCount: '1000+' });
    check('I-over-cap-N-plus-1-entries-accepted', r.byRule['doc-first-inputs'] === undefined && r.out.length === 14, JSON.stringify(r.out));
    // Task #1167: a /diffs read cut short (the instance serves a truncated diff for an over-the-limit MR) no longer
    // refuses: the complete list comes from the trees, so the gate still classifies all 1200 paths.
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: bigPaths }], diffPaths: bigPaths, changesCount: '1000+', diffsShortBy: 300 });
    check('I-over-cap-short-read-served-by-trees', r.byRule['doc-first-inputs'] === undefined && r.out.length === 14, JSON.stringify(r.out));
    // a head that moved during the read is refused
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: bigPaths }], diffPaths: bigPaths, changesCount: '1000+', rereadHead: 'f'.repeat(40) });
    check('I-head-moved-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    // Task #1167: check 3 applies to a declared non-task branch too, and its commit paths are confirmed against the MR's
    // complete path set, so the MR diff is read there as well: a consistent one passes, a count nothing can confirm refuses.
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    onlyFails('I-declared-branch-consistent-diff-passes', r.byRule, []);
    r = await legs({ branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: TW, paths: [FACT] }], changesCount: '5' });
    check('I-declared-branch-unconfirmable-count-refused', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs', JSON.stringify(r.out));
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

    // K6 (MCP-MR-41, #977/#978): a linked lock copy and a non-Markdown file under a docs path are never code.
    const linkedCfg = cfg({ linkedRepositories: [{ project: 'g/other', branch: 'main', copyPath: 'docs/linked/other.lock' }, { project: 'g/two', branch: 'main', copyPath: './vendor/two.lock' }] });
    // (a) fact file + lock + linked lock copy, then code
    r = await legs({ config: linkedCfg, commits: [{ sha: 'c1', email: TW, paths: [FACT, LOCK, 'docs/linked/other.lock'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K6a-linked-copy-then-code-green', r.byRule, []);
    // a copyPath outside every docs path is covered too, and a copy alone is not a code change
    r = await legs({ config: linkedCfg, commits: [{ sha: 'c1', email: TW, paths: [FACT, 'vendor/two.lock'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K6a-copy-outside-docs-then-code-green', r.byRule, []);
    r = await legs({ config: linkedCfg, commits: [{ sha: 'c1', email: CODER, paths: ['docs/linked/other.lock', 'vendor/two.lock'] }] });
    onlyFails('K6a-copy-alone-is-not-code', r.byRule, []);
    // a path next to a copy is still code; without the entry the copy is code
    r = await legs({ config: linkedCfg, commits: [{ sha: 'c1', email: TW, paths: [FACT, 'vendor/other.lock'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K6a-sibling-of-copy-is-code', r.byRule, ['doc-first-facts-first']);
    // (b) git mv of a docs folder holding .gitkeep plus fact edits, then code
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT, { old: 'docs/old/.gitkeep', new: 'docs/new/.gitkeep' }] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K6b-moved-gitkeep-then-code-green', r.byRule, []);
    // guards: docsPaths ["."] keeps a non-Markdown file as code; a non-Markdown file outside the docs paths is code
    r = await legs({ config: rootCfg, lockPath: 'facts.lock', commits: [{ sha: 'c1', email: TW, paths: ['README.md', '.gitkeep'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K6c-root-docs-non-md-is-code', r.byRule, ['doc-first-facts-first']);
    r = await legs({ config: rootCfg, lockPath: 'facts.lock', commits: [{ sha: 'c1', email: CODER, paths: ['img/logo.png'] }] });
    onlyFails('K6c-root-docs-non-md-alone-is-code', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT, 'src/.gitkeep'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K6c-non-md-outside-docs-is-code', r.byRule, ['doc-first-facts-first']);
    // a docs path "." beside a real docs directory: the non-Markdown rule applies to the directory only
    r = await legs({ config: cfg({ docsPaths: ['.', 'docs'] }), commits: [{ sha: 'c1', email: TW, paths: [FACT, 'docs/old/.gitkeep'] }, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('K6c-dot-plus-docs-dir-non-md-in-dir-not-code', r.byRule, []);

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
    check('K6-well-formed-lock-passes-validation', r.out.length === 14, JSON.stringify(r.out));
  }

  // ============================ O. two configs (Task #982) ===========================
  {
    const cfgOf = (o) => JSON.stringify(Object.assign({ docsPaths: ['docs'], lockPath: 'docs/facts.lock', translationPath: 'docs-translated' }, o));
    const baseCfg = cfgOf({});
    const twoDocs = cfgOf({ docsPaths: ['docs', 'extra'] });
    const NOTE = 'extra/note.md';
    const twFactCommit = { sha: 'c1', email: TW, paths: [FACT] };
    let r;

    // (a) the head config adds `src` to docsPaths: code under src stays code (base does not know it).
    const srcDocs = cfgOf({ docsPaths: ['docs', 'src'] });
    r = await legs({ baseConfig: baseCfg, headConfig: srcDocs, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('O-a-head-adds-src-docs-path-code-needs-docs', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ baseConfig: baseCfg, headConfig: srcDocs, commits: [{ sha: 'c1', email: TW, paths: [FACT, CODE] }] });
    onlyFails('O-a-head-adds-src-docs-path-facts-first', r.byRule, ['doc-first-facts-first']);
    // a Markdown file under the added path is not a fact file either (base says code): no author check for it, but code
    r = await legs({ baseConfig: baseCfg, headConfig: srcDocs, commits: [{ sha: 'c1', email: CODER, paths: ['src/readme.md'] }] });
    onlyFails('O-a-head-docs-path-markdown-is-code', r.byRule, ['doc-first-author', 'doc-first-code-needs-docs']);
    // both tools: mr_merge refuses naming the rule and never merges; mr_merge_checks reports it failed
    sc = scenario({ baseConfig: baseCfg, headConfig: srcDocs, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    mergeCalls = 0;
    const aMerge = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('O-a-mr-merge-refuses-reclassified-code', aMerge.isError === true && /doc-first-code-needs-docs/.test(aMerge.content[0].text) && mergeCalls === 0, JSON.stringify(aMerge));
    const aDry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('O-a-checks-reports-code-needs-docs-failed', aDry.legs.find((l) => l.rule === 'doc-first-code-needs-docs').status === 'fail', JSON.stringify(aDry.legs));

    // check 2 is not monotone in the fact-file set (MCP-MR-44): the head drops `docs`, so under it docs/x.md is no fact file and a
    // reading by "fact file only under both" would make the leg not apply and pass. Evaluated per config, the base reading fails it.
    const dropDocs = cfgOf({ docsPaths: ['docs3'] });
    const codeFirst = [{ sha: 'c1', email: CODER, paths: [CODE] }, { sha: 'c2', email: TW, paths: ['docs/x.md'] }];
    r = await legs({ taskLabels: ['kind::bug'], baseConfig: baseCfg, headConfig: dropDocs, commits: codeFirst });
    check('O-2-bug-head-drops-docs-facts-first-still-fails', r.byRule['doc-first-facts-first'].ok === false && /c1/.test(r.byRule['doc-first-facts-first'].reason), JSON.stringify(r.byRule['doc-first-facts-first']));
    sc = scenario({ taskLabels: ['kind::bug'], baseConfig: baseCfg, headConfig: dropDocs, commits: codeFirst });
    mergeCalls = 0;
    const o2Merge = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('O-2-mr-merge-refuses-naming-facts-first', o2Merge.isError === true && /doc-first-facts-first/.test(o2Merge.content[0].text) && mergeCalls === 0, JSON.stringify(o2Merge));
    // control: both configs agree on docs -> the same commits fail identically; docs-first order passes under both configs
    r = await legs({ taskLabels: ['kind::bug'], baseConfig: baseCfg, headConfig: baseCfg, commits: codeFirst });
    check('O-2-control-same-config-fails', r.byRule['doc-first-facts-first'].ok === false, JSON.stringify(r.byRule['doc-first-facts-first']));
    r = await legs({ taskLabels: ['kind::bug'], baseConfig: baseCfg, headConfig: dropDocs, commits: [codeFirst[1], codeFirst[0]] });
    check('O-2-facts-first-order-passes-under-both-configs', r.byRule['doc-first-facts-first'].ok === true, JSON.stringify(r.byRule['doc-first-facts-first']));

    // translationPath: the head repoints it at `src`, so under the head config src/app.js is "translation"; the base still says code.
    r = await legs({ baseConfig: baseCfg, headConfig: cfgOf({ translationPath: 'src' }), commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('O-translation-path-head-edit-does-not-hide-code', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ baseConfig: cfgOf({ translationPath: 'src' }), headConfig: baseCfg, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('O-translation-path-base-edit-does-not-hide-code', r.byRule, ['doc-first-code-needs-docs']);

    // lockPath: the head repoints it at a code file; that file is the lock only under the head config, so it stays code. The head
    // lock is read at the head lockPath (MCP-MR-45), served there by the stub.
    r = await legs({ baseConfig: baseCfg, headConfig: cfgOf({ lockPath: CODE }), headLockPath: CODE, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('O-lock-path-head-edit-does-not-hide-code', r.byRule, ['doc-first-code-needs-docs']);
    // the lock is exempt only under both: the moved lock path is code under the base config
    r = await legs({ baseConfig: baseCfg, headConfig: cfgOf({ lockPath: 'meta/facts.lock' }), headLockPath: 'meta/facts.lock', commits: [{ sha: 'c1', email: CODER, paths: ['meta/facts.lock'] }] });
    onlyFails('O-lock-moved-new-path-is-code-under-base', r.byRule, ['doc-first-code-needs-docs']);
    // each side's lock at its own lockPath: head lock new fact is seen (a feature adding a fact passes feature-adds-fact), compliant MR passes
    r = await legs({ baseConfig: baseCfg, headConfig: cfgOf({ lockPath: 'meta/facts.lock' }), headLockPath: 'meta/facts.lock', commits: [twFactCommit, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('O-lock-moved-compliant-mr-passes', r.byRule, []);

    // MCP-MR-45: the author check takes a fact file under EITHER config: a head-only docs path still needs the Tech-Writer.
    r = await legs({ baseConfig: baseCfg, headConfig: twoDocs, commits: [{ sha: 'c1', email: CODER, paths: [NOTE] }] });
    check('MCP-MR-45-author-fact-file-under-head-only', r.byRule['doc-first-author'].ok === false, JSON.stringify(r.byRule['doc-first-author']));
    r = await legs({ baseConfig: twoDocs, headConfig: baseCfg, commits: [{ sha: 'c1', email: CODER, paths: [NOTE] }] });
    check('MCP-MR-45-author-fact-file-under-base-only', r.byRule['doc-first-author'].ok === false, JSON.stringify(r.byRule['doc-first-author']));

    // (b) the head config drops a docs path the base has: a commit under it is a fact file by the base (author check) and code by the head.
    r = await legs({ baseConfig: twoDocs, headConfig: baseCfg, commits: [{ sha: 'c1', email: CODER, paths: [NOTE] }] });
    onlyFails('O-b-head-drops-docs-path-author-and-code', r.byRule, ['doc-first-author', 'doc-first-code-needs-docs']);
    // mirror: the head adds a docs path (cannot make the commit a fact file for check 1)
    r = await legs({ baseConfig: baseCfg, headConfig: twoDocs, commits: [{ sha: 'c1', email: TW, paths: [NOTE] }] });
    onlyFails('O-b-head-adds-docs-path-still-code', r.byRule, ['doc-first-code-needs-docs']);

    // (c) the head config adds a linked lock copy: the base does not know it, so a change to it is code.
    const linked = cfgOf({ linkedRepositories: [{ project: 'g/other', branch: 'main', copyPath: 'vendor/two.lock' }] });
    r = await legs({ baseConfig: baseCfg, headConfig: linked, commits: [{ sha: 'c1', email: CODER, paths: ['vendor/two.lock'] }] });
    onlyFails('O-c-head-adds-linked-copy-is-code', r.byRule, ['doc-first-code-needs-docs']);
    // a copy both configs know stays exempt
    r = await legs({ baseConfig: linked, headConfig: linked, commits: [{ sha: 'c1', email: CODER, paths: ['vendor/two.lock'] }] });
    onlyFails('O-c-copy-in-both-configs-exempt', r.byRule, []);

    // (d) config absent at the base (the MR adopts the layer): the head config applies, copies and all.
    r = await legs({ baseConfig: null, headConfig: linked, commits: [twFactCommit, { sha: 'c2', email: CODER, paths: [CODE, 'vendor/two.lock'] }] });
    onlyFails('O-d-adoption-head-config-applies', r.byRule, []);
    r = await legs({ baseConfig: null, headConfig: linked, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('O-d-adoption-head-config-still-judges-code', r.byRule, ['doc-first-code-needs-docs']);

    // (e) config absent at the head (the MR removes it): the legs still run by the base config; absent at both: not-applicable.
    r = await legs({ baseConfig: baseCfg, headConfig: null, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    onlyFails('O-e-config-removed-legs-still-evaluated', r.byRule, ['doc-first-code-needs-docs']);
    r = await legs({ baseConfig: baseCfg, headConfig: null, commits: [twFactCommit, { sha: 'c2', email: CODER, paths: [CODE] }] });
    onlyFails('O-e-config-removed-compliant-mr-passes', r.byRule, []);
    r = await legs({ baseConfig: null, headConfig: null, commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] });
    check('O-e-absent-at-both-not-applicable', r.out.length === 14 && r.out.every((l) => isNA(l.result)), JSON.stringify(r.out));

    // a base config read failing other than with a 404 fails closed (MCP-MR-43), like a head one
    r = await legs({ baseConfig: baseCfg, baseConfigStatus: 500, headConfig: baseCfg, commits: [twFactCommit] });
    check('O-base-config-read-failure-fails-closed', r.out.length === 1 && r.out[0].leg === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    r = await legs({ baseConfig: '{ not json', headConfig: baseCfg, commits: [twFactCommit] });
    check('O-base-config-malformed-fails-closed', r.out.length === 1 && r.out[0].leg === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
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
    // A kind::change needs a real edit (a changed body); an asset change alone is metadata (MCP-MR-32).
    const FP2 = '2'.repeat(16);
    const editedWithAsset = { facts: { 'I-A-1': [FP2, 'info', { [ASSET]: H1 }] }, tests: {} };

    // check 3: an asset commit must be the Tech-Writer's; a file the lock does not list is plain code.
    let r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: withAsset, baseLock: withAsset });
    onlyFails('L3-asset-commit-by-non-tech-writer', r.byRule, ['doc-first-author']);
    check('L3-names-the-commit', /c1/.test(r.byRule['doc-first-author'].reason), r.byRule['doc-first-author'].reason);
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [ASSET] }], headLock: withAsset, baseLock: withAsset });
    onlyFails('L3-asset-commit-by-tech-writer-green', r.byRule, []);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: noAsset, baseLock: noAsset });
    // MCP-MR-41: an unlisted non-Markdown file under docs is neither a fact file (no author check) nor code (no docs check).
    onlyFails('L3-unlisted-file-is-neither-fact-file-nor-code', r.byRule, []);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [SRC_ASSET] }], headLock: { facts: { 'I-A-1': [FP, 'info', { [SRC_ASSET]: H1 }] }, tests: {} }, baseLock: noAsset });
    onlyFails('L3-asset-outside-docs-still-a-fact-file', r.byRule, ['doc-first-author']);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: noAsset, baseLock: withAsset });
    onlyFails('L3-asset-listed-only-in-base-lock-counts', r.byRule, ['doc-first-author']);
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [ASSET] }], headLock: withAsset, baseLock: noAsset });
    onlyFails('L3-asset-listed-only-in-head-lock-counts', r.byRule, ['doc-first-author']);

    // check 1: an asset change is the docs change a feature's code needs.
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['I-A-1'], commits: [{ sha: 'c1', email: TW, paths: [ASSET] }, { sha: 'c2', email: CODER, paths: [CODE] }], headLock: editedWithAsset, baseLock: noAsset });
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
      taskLabels: ['kind::change'], taskFacts: ['R-A-1'],
      commits: [{ sha: 'c1', email: TW, paths: [ASSET] }, { sha: 'c2', email: CODER, paths: [TEST] }],
      headLock: { facts: { 'R-A-1': [FP2, 'req', { [ASSET]: H2 }] }, tests: { [TEST]: ['R-A-1'] } },
      baseLock: req({ [ASSET]: H1 }),
    });
    onlyFails('L4-changed-asset-with-test-green', r.byRule, []);
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['I-A-1'], commits: c1, headLock: { facts: { 'I-A-1': [FP2, 'info', { [ASSET]: H2 }] }, tests: {} }, baseLock: { facts: { 'I-A-1': [FP, 'info', { [ASSET]: H1 }] }, tests: {} } });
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
    check('L5-well-formed-assets-pass-validation', r.out.length === 14 && r.byRule['doc-first-inputs'] === undefined, JSON.stringify(r.out));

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
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['I-A-1'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }, { sha: 'c2', email: TW, paths: [ASSET] }], headLock: { facts: { 'I-A-1': [FP, 'info', { [ASSET]: H1 }] }, tests: { [TEST]: ['I-A-1'] } }, baseLock: noAsset });
    onlyFails('L7-bug-code-before-asset', r.byRule, ['doc-first-facts-first']);

    // A design Task's mockup (a chore here: the design kind belongs to a layer this fixture does not select) lists no fact as an asset (docs-facts check refuses such an asset with stack/ui,
    // UI-DSG-36, the screen stylesheet directory included), so the Designer's own commit to it is no fact-file commit and the author check passes.
    const MOCKUP = 'design/mockup.png';
    const DESIGNER = 'kekrop-designer@kekrop.local';
    r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: DESIGNER, paths: [MOCKUP] }], headLock: noAsset, baseLock: noAsset });
    check('L8-designer-mockup-commit-passes-author-check', isPass(r.byRule['doc-first-author']), JSON.stringify(r.byRule['doc-first-author']));
    // The same file listed as an asset would be a fact file and the Designer's commit would be refused: the case the check keeps out.
    r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: DESIGNER, paths: [MOCKUP] }], headLock: { facts: { 'I-A-1': [FP, 'info', { [MOCKUP]: H1 }] }, tests: {} }, baseLock: noAsset });
    onlyFails('L8-mockup-listed-as-an-asset-is-refused', r.byRule, ['doc-first-author']);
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
    check('J-checks-ten-rows', docRows.length === 10, JSON.stringify(docRows));
    check('J-checks-feature-rows', docRows.filter((l) => l.status === 'pass').length === 7 && docRows.filter((l) => l.status === 'not-applicable').length === 3, JSON.stringify(docRows));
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

  // ============================ M2. layer kinds that follow chore ================
  // VEN-KIND-4 / MCP-MR-23: the real stack/ui manifest declares design and translation; neither is asked for the
  // verdict label, every other chore leg stays. The selection is written into this fixture's cwd and removed after.
  {
    const VERDICT = 'chore-no-behaviour-change';
    const claude = path.join(process.cwd(), '.claude');
    const uiDir = path.join(claude, 'stack', 'ui');
    const selection = path.join(claude, 'instructions.yml');
    check('M2-fixture-selects-no-layer-of-its-own', !fs.existsSync(selection) && !fs.existsSync(uiDir), claude);
    fs.mkdirSync(uiDir, { recursive: true });
    fs.writeFileSync(selection, '# layers: core,tooling,stack/docs,stack/ui\n', 'utf8');
    fs.copyFileSync(process.env.UI_LAYER_JSON, path.join(uiDir, 'layer.json'));
    for (const kind of ['design', 'translation']) {
      const base = { taskLabels: ['kind::' + kind], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }], mrLabels: ['review::approved'] };
      let r = await legs(base);
      check('M2-' + kind + '-verdict-not-applicable', isNA(r.byRule[VERDICT]) && r.byRule['doc-first-branch'].mode === 'chore', JSON.stringify(r.byRule));
      onlyFails('M2-' + kind + '-green-without-verdict-label', r.byRule, []);

      sc = scenario(base);
      mergeCalls = 0;
      const dry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
      const row = dry.legs.find((l) => l.rule === VERDICT);
      check('M2-' + kind + '-checks-reports-not-applicable', row && row.status === 'not-applicable', JSON.stringify(row));
      const merged = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
      check('M2-' + kind + '-mr-merge-merges', merged.isError === false && mergeCalls === 1, JSON.stringify(merged) + ' merges=' + mergeCalls);

      // Another chore leg still applies: an edited existing fact is refused.
      r = await legs(Object.assign({}, base, {
        commits: [{ sha: 'c1', email: TW, paths: [FACT] }],
        baseLock: { facts: { 'I-A-1': ['1'.repeat(16), 'info'] }, tests: {} },
        headLock: { facts: { 'I-A-1': ['2'.repeat(16), 'info'] }, tests: {} },
      }));
      onlyFails('M2-' + kind + '-existing-fact-edit-refused', r.byRule, ['doc-first-existing-facts-kept']);
    }
    const r = await legs({ taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }], mrLabels: ['review::approved'] });
    onlyFails('M2-plain-chore-still-needs-label-with-ui-layer', r.byRule, [VERDICT]);
    fs.rmSync(selection);
    fs.rmSync(uiDir, { recursive: true });
  }

  // ============================ N. kind legs (Task #818) =========================
  // MCP-MR-27..37: bug / feature / chore / change against the fact files, the locks and the Task's Facts field.
  {
    const FPa = '1'.repeat(16);
    const FPb = '2'.repeat(16);
    const base = { facts: { 'R-A-1': [FPa, 'req'], 'I-A-1': [FPa, 'info'], 'R-A-2': [FPa, 'req'] }, tests: {} };
    const editReq = { facts: { 'R-A-1': [FPb, 'req'], 'I-A-1': [FPa, 'info'], 'R-A-2': [FPa, 'req'] }, tests: { [TEST]: ['R-A-1'] } };
    const editInfo = { facts: { 'R-A-1': [FPa, 'req'], 'I-A-1': [FPb, 'info'], 'R-A-2': [FPa, 'req'] }, tests: {} };
    const removed = { facts: { 'R-A-1': [FPa, 'req'], 'R-A-2': [FPa, 'req'] }, tests: {} };
    const added = { facts: Object.assign({}, base.facts, { 'I-A-9': [FPa, 'info'] }), tests: {} };
    const twFact = { sha: 'c1', email: TW, paths: [FACT] };
    const coderCode = { sha: 'c2', email: CODER, paths: [CODE, TEST] };
    const rule27 = 'doc-first-bug-facts-kept';
    const rule28 = 'doc-first-bug-evidence';
    const rule29 = 'bug-confirmed';
    const rule33 = 'doc-first-existing-facts-kept';
    const rule34 = 'doc-first-change-facts';
    const ruleAdds = 'doc-first-feature-adds-fact';

    // ---- MCP-MR-27 / 32: a bug MR adds, removes, edits or demotes no fact; measured over the locks, never the diff.
    // A fact file in the diff is no longer a refusal by itself: only a lock difference of the kinds MCP-MR-32 names is.
    let r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [twFact, coderCode], headLock: { facts: base.facts, tests: { [TEST]: ['R-A-1'] } }, baseLock: base });
    onlyFails('N27-fact-file-in-diff-with-unchanged-locks-is-not-refused', r.byRule, []);
    // metadata on existing facts passes: info -> req, a depends entry added, one removed, an asset changed
    const FPd = '4'.repeat(16);
    const ASSET = 'docs/assets/mock.png';
    const metaBase = {
      facts: {
        'I-M-1': [FPa, 'info'],
        'R-M-2': [FPa, 'req', null, {}],
        'R-M-3': [FPa, 'req', null, { 'R-M-2': FPa }],
        'I-M-4': [FPa, 'info', { [ASSET]: 'a'.repeat(16) }],
        'R-A-1': [FPa, 'req'],
      },
      tests: {},
    };
    const metaHead = {
      facts: {
        'I-M-1': [FPa, 'req'],
        'R-M-2': [FPa, 'req', null, { 'R-A-1': FPa }],
        'R-M-3': [FPa, 'req', null, {}],
        'I-M-4': [FPa, 'info', { [ASSET]: 'b'.repeat(16) }],
        'R-A-1': [FPa, 'req'],
      },
      tests: { [TEST]: ['R-A-1', 'I-M-1', 'R-M-2', 'R-M-3'] },
    };
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1', 'I-M-1', 'R-M-2', 'R-M-3'], commits: [twFact, coderCode], headLock: metaHead, baseLock: metaBase });
    onlyFails('N27-bug-metadata-changes-not-refused', r.byRule, []);
    check('N27-metadata-leg-passes', isPass(r.byRule[rule27]), JSON.stringify(r.byRule[rule27]));
    // The route for a bug that flips a fact's kind (Task #827): the Tech-Writer's fact-file commit comes first, the
    // code commit after it; checks 2, 3 and 11 all pass. The same flip authored by the Coder is refused by check 3 only.
    const flipBase = { facts: { 'I-A-1': [FPa, 'info'] }, tests: {} };
    const flipHead = { facts: { 'I-A-1': [FPa, 'req'] }, tests: { [TEST]: ['I-A-1'] } };
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['I-A-1'], commits: [twFact, coderCode], headLock: flipHead, baseLock: flipBase });
    onlyFails('N27-bug-tech-writer-kind-flip-first-passes', r.byRule, []);
    check('N27-flip-checks-2-3-11-pass', isPass(r.byRule['doc-first-facts-first']) && isPass(r.byRule['doc-first-author']) && isPass(r.byRule[rule27]), JSON.stringify(r.byRule));
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['I-A-1'], commits: [{ sha: 'c1', email: CODER, paths: [FACT] }, coderCode], headLock: flipHead, baseLock: flipBase });
    onlyFails('N27-bug-coder-authored-kind-flip-refused-by-check-3', r.byRule, ['doc-first-author']);
    check('N27-flip-names-the-commit', /c1/.test(r.byRule['doc-first-author'].reason), JSON.stringify(r.byRule['doc-first-author']));
    // a req -> info demotion is an edit: refused, naming the fact
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [coderCode], headLock: { facts: { 'R-A-1': [FPa, 'info'], 'I-A-1': base.facts['I-A-1'], 'R-A-2': base.facts['R-A-2'] }, tests: { [TEST]: ['R-A-1'] } }, baseLock: base });
    onlyFails('N27-bug-demoting-a-req-refused', r.byRule, [rule27]);
    check('N27-names-rule-and-demoted-fact', r.byRule[rule27].rule === rule27 && /R-A-1 \(edited\)/.test(r.byRule[rule27].reason), JSON.stringify(r.byRule[rule27]));
    // a changed body is refused, naming the fact
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [twFact, coderCode], headLock: editReq, baseLock: base });
    onlyFails('N27-bug-changing-a-body-refused', r.byRule, [rule27]);
    check('N27-names-rule-and-edited-fact', /R-A-1 \(edited\)/.test(r.byRule[rule27].reason) && r.byRule[rule27].editedFacts.join() === 'R-A-1', JSON.stringify(r.byRule[rule27]));
    check('N27-author-check-passes-yet-leg-refuses', isPass(r.byRule['doc-first-author']), JSON.stringify(r.byRule['doc-first-author']));
    // a fact added, and a fact removed, are refused; every offender is listed
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [twFact, coderCode], headLock: { facts: Object.assign({}, added.facts), tests: { [TEST]: ['R-A-1'] } }, baseLock: base });
    onlyFails('N27-bug-adding-a-fact-refused', r.byRule, [rule27]);
    check('N27-names-added-fact', /I-A-9 \(added\)/.test(r.byRule[rule27].reason), JSON.stringify(r.byRule[rule27]));
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [twFact, coderCode], headLock: { facts: removed.facts, tests: { [TEST]: ['R-A-1'] } }, baseLock: base });
    onlyFails('N27-bug-removing-a-fact-refused', r.byRule, [rule27]);
    check('N27-names-removed-fact', /I-A-1 \(removed\)/.test(r.byRule[rule27].reason), JSON.stringify(r.byRule[rule27]));
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [twFact, coderCode], headLock: { facts: { 'R-A-1': [FPb, 'req'], 'I-A-9': [FPa, 'info'], 'R-A-2': [FPa, 'req'] }, tests: { [TEST]: ['R-A-1'] } }, baseLock: base });
    check('N27-lists-every-offender', r.byRule[rule27].ok === false && /R-A-1 \(edited\)/.test(r.byRule[rule27].reason) && /I-A-9 \(added\)/.test(r.byRule[rule27].reason) && /I-A-1 \(removed\)/.test(r.byRule[rule27].reason), JSON.stringify(r.byRule[rule27]));
    // a bug whose diff holds only code and the lock is clean
    r = await legs({ taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [{ sha: 'c1', email: CODER, paths: [CODE, TEST, LOCK, 'docs-translated/ru/area/topic.md'] }], headLock: { facts: base.facts, tests: { [TEST]: ['R-A-1'] } }, baseLock: base });
    onlyFails('N27-lock-and-translation-are-not-fact-files', r.byRule, []);
    check('N27-leg-not-applicable-outside-bug', isNA((await legs({ taskLabels: ['kind::feature'], commits: [twFact] })).byRule[rule27]), 'feature must skip the bug leg');

    // ---- MCP-MR-29: a bug MR needs review::bug-confirmed (and no other label satisfies it).
    const goodBug = { taskLabels: ['kind::bug'], taskFacts: ['R-A-1'], commits: [coderCode], headLock: { facts: base.facts, tests: { [TEST]: ['R-A-1'] } }, baseLock: base };
    r = await legs(Object.assign({}, goodBug, { mrLabels: ['review::approved', 'review::no-behaviour-change'] }));
    onlyFails('N29-bug-without-bug-confirmed-refused', r.byRule, [rule29]);
    check('N29-names-rule-and-label', r.byRule[rule29].rule === rule29 && /review::bug-confirmed/.test(r.byRule[rule29].reason), JSON.stringify(r.byRule[rule29]));
    r = await legs(Object.assign({}, goodBug, { mrLabels: ['review::approved'] }));
    onlyFails('N29-approved-alone-does-not-satisfy', r.byRule, [rule29]);

    // ---- all three satisfied -> passes (also through the tools)
    r = await legs(Object.assign({}, goodBug, { mrLabels: ['review::approved', 'review::bug-confirmed'] }));
    onlyFails('N-bug-satisfying-all-three-passes', r.byRule, []);
    check('N29-verdict-leg-passes-with-label', isPass(r.byRule[rule29]) && r.byRule[rule29].label === 'review::bug-confirmed', JSON.stringify(r.byRule[rule29]));
    sc = scenario(Object.assign({}, goodBug, { mrLabels: ['review::approved'] }));
    mergeCalls = 0;
    const bugRefused = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('N36-mr-merge-refuses-naming-rule-and-label', bugRefused.isError === true && /\(bug-confirmed\)/.test(bugRefused.content[0].text) && /review::bug-confirmed/.test(bugRefused.content[0].text) && mergeCalls === 0, JSON.stringify(bugRefused));
    const bugDry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('N36-checks-reports-fail-naming-label', bugDry.legs.find((l) => l.rule === rule29).status === 'fail' && /review::bug-confirmed/.test(JSON.stringify(bugDry.legs.find((l) => l.rule === rule29))), JSON.stringify(bugDry.legs));
    sc = scenario(Object.assign({}, goodBug, { mrLabels: ['review::approved', 'review::bug-confirmed'] }));
    mergeCalls = 0;
    const bugMerged = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('N-bug-merges-through-the-tool-with-all-three', bugMerged.isError === false && mergeCalls === 1, JSON.stringify(bugMerged));
    const bugDry2 = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('N-bug-checks-all-doc-first-rows-pass', bugDry2.legs.filter((l) => l.rule.indexOf('doc-first-') === 0 && l.status === 'fail').length === 0 && bugDry2.legs.find((l) => l.rule === rule29).status === 'pass', JSON.stringify(bugDry2.legs));

    // ---- MCP-MR-30: the verdict leg is not-applicable outside a bug task branch in a docs-layer project.
    for (const [name, over] of [
      ['feature', { taskLabels: ['kind::feature'], commits: [twFact] }],
      ['chore', { taskLabels: ['kind::chore'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }],
      ['change', { taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact], headLock: editReq, baseLock: base }],
      ['release-branch', { branch: 'chore/release-v1.2.3', commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }],
      ['revendor-branch', { branch: 'chore/agent-core-v1.2.3', commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }],
      ['extra-branch', { branch: 'hotfix/urgent-thing', commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }],
      ['no-layer', Object.assign({}, goodBug, { config: null })],
    ]) {
      r = await legs(Object.assign({ mrLabels: ['review::approved'] }, over));
      check('N30-' + name + '-not-applicable', isNA(r.byRule[rule29]), JSON.stringify(r.byRule[rule29]));
    }
    r = await legs(Object.assign({}, goodBug, { mrLabels: ['review::not-applicable'] }));
    check('N30-review-waived-not-applicable', isNA(r.byRule[rule29]), JSON.stringify(r.byRule[rule29]));
    r = await legs(Object.assign({}, goodBug, { mrLabels: ['review::approved', 'review::not-applicable'] }));
    check('N30-approved-beside-waiver-still-required', r.byRule[rule29].ok === false && r.byRule[rule29].notApplicable !== true, JSON.stringify(r.byRule[rule29]));
    r = await legs({ taskLabels: [], mrLabels: ['review::approved'] });
    onlyFails('N30-unresolvable-kind-single-refusal', r.byRule, ['doc-first-branch']);

    // ---- MCP-MR-28 / 35: every new test reference of a bug MR names a fact the Facts field lists.
    const twoRefs = { facts: base.facts, tests: { [TEST]: ['R-A-1', 'R-A-2'] } };
    r = await legs(Object.assign({}, goodBug, { taskFacts: ['R-A-2'], headLock: { facts: base.facts, tests: { [TEST]: ['R-A-1'] } } }));
    onlyFails('N28-reference-names-unlisted-fact-refused', r.byRule, [rule28]);
    check('N28-names-test-file-and-fact-id', r.byRule[rule28].rule === rule28 && /tests\/app\.test\.js/.test(r.byRule[rule28].reason) && /R-A-1/.test(r.byRule[rule28].reason), JSON.stringify(r.byRule[rule28]));
    r = await legs(Object.assign({}, goodBug, { taskFacts: ['R-A-1'], headLock: twoRefs }));
    onlyFails('N28-one-of-two-references-unlisted-refused', r.byRule, [rule28]);
    check('N28-names-only-the-unlisted-id', /R-A-2/.test(r.byRule[rule28].reason) && !/tests\/app\.test\.js names R-A-1/.test(r.byRule[rule28].reason), r.byRule[rule28].reason);
    r = await legs(Object.assign({}, goodBug, { taskFacts: ['R-A-1', 'R-A-2'], headLock: twoRefs }));
    onlyFails('N28-all-references-listed-green', r.byRule, []);
    r = await legs(Object.assign({}, goodBug, { taskFacts: ['R-A-1', 'R-A-2'] }));
    onlyFails('N28-listed-fact-not-referenced-is-not-a-refusal', r.byRule, []);
    // MCP-MR-35: an absent field and an empty one both list nothing.
    r = await legs(Object.assign({}, goodBug, { taskFacts: null }));
    onlyFails('N35-absent-field-is-empty-list', r.byRule, [rule28]);
    r = await legs(Object.assign({}, goodBug, { taskFacts: [] }));
    onlyFails('N35-explicitly-empty-field-lists-nothing', r.byRule, [rule28]);
    // The field is read as it is when the gate runs: the same fixture passes once the field lists the fact.
    r = await legs(Object.assign({}, goodBug, { taskFacts: ['R-A-1'] }));
    onlyFails('N35-field-edited-after-admission-counts', r.byRule, []);
    // A malformed field fails closed under doc-first-inputs, for a bug and for a change.
    const malformed = 'task body\n\n```kekrop-facts/1\n{not json\n```';
    r = await legs(Object.assign({}, goodBug, { taskDescriptionRaw: malformed }));
    check('N35-malformed-field-bug-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false && /Facts field/.test(r.out[0].result.reason), JSON.stringify(r.out));
    r = await legs({ taskLabels: ['kind::change'], taskDescriptionRaw: malformed, commits: [twFact, { sha: 'c2', email: CODER, paths: [TEST] }], headLock: editReq, baseLock: base });
    check('N35-malformed-field-change-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    // A feature lists its edited facts in the field too (MCP-MR-34), so a malformed field fails it closed.
    r = await legs({ taskLabels: ['kind::feature'], taskDescriptionRaw: malformed, commits: [twFact] });
    check('N35-malformed-field-feature-fails-closed', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && r.out[0].result.ok === false, JSON.stringify(r.out));
    // A Task read that fails is refused (the kind and the field come from the same read), never passed.
    r = await legs(Object.assign({}, goodBug, { taskStatus: 500 }));
    check('N35-failed-task-read-refuses', failing(r.byRule).length > 0 && r.byRule['doc-first-branch'].ok === false, JSON.stringify(r.byRule));
    // Through the tool: mr_merge refuses an unlisted reference naming rule, file and ID.
    sc = scenario(Object.assign({}, goodBug, { taskFacts: ['R-A-2'], mrLabels: ['review::approved', 'review::bug-confirmed'] }));
    mergeCalls = 0;
    const evid = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('N36-mr-merge-refuses-bug-evidence', evid.isError === true && /\(doc-first-bug-evidence\)/.test(evid.content[0].text) && /R-A-1/.test(evid.content[0].text) && mergeCalls === 0, JSON.stringify(evid));

    // ---- MCP-MR-32 / 33: a chore edits or removes no existing fact, of either kind.
    const own = { taskLabels: ['kind::chore'], commits: [twFact] };
    r = await legs(Object.assign({}, own, { headLock: editReq, baseLock: base }));
    check('N33-chore-edited-req-fact-refused', r.byRule[rule33].ok === false && r.byRule[rule33].rule === rule33 && /R-A-1/.test(r.byRule[rule33].reason), JSON.stringify(r.byRule[rule33]));
    r = await legs(Object.assign({}, own, { headLock: editInfo, baseLock: base }));
    check('N33-chore-edited-info-fact-refused', r.byRule[rule33].ok === false && /I-A-1/.test(r.byRule[rule33].reason), JSON.stringify(r.byRule[rule33]));
    r = await legs(Object.assign({}, own, { headLock: removed, baseLock: base }));
    check('N33-chore-removed-fact-refused', r.byRule[rule33].ok === false && /I-A-1/.test(r.byRule[rule33].reason) && /removed/.test(r.byRule[rule33].reason), JSON.stringify(r.byRule[rule33]));
    // a demotion (req -> info) is an edit, even with an identical fingerprint
    r = await legs(Object.assign({}, own, { headLock: { facts: { 'R-A-1': [FPa, 'info'] }, tests: {} }, baseLock: { facts: { 'R-A-1': [FPa, 'req'] }, tests: {} } }));
    check('N32-chore-demotion-is-an-edit', r.byRule[rule33].ok === false && /R-A-1/.test(r.byRule[rule33].reason), JSON.stringify(r.byRule[rule33]));
    // metadata is no edit: info -> req alone (the req fact is covered), a depends entry, an asset change
    r = await legs(Object.assign({}, own, { headLock: { facts: { 'R-A-1': [FPa, 'req'] }, tests: { [TEST]: ['R-A-1'] } }, baseLock: { facts: { 'R-A-1': [FPa, 'info'] }, tests: {} } }));
    check('N32-chore-info-to-req-alone-is-not-an-edit', isPass(r.byRule[rule33]) && isPass(r.byRule['doc-first-req-coverage']), JSON.stringify(r.byRule));
    r = await legs(Object.assign({}, own, { headLock: { facts: { 'I-A-1': [FPa, 'info', null, { 'R-A-1': FPa }] }, tests: {} }, baseLock: { facts: { 'I-A-1': [FPa, 'info'] }, tests: {} } }));
    check('N32-chore-depends-change-is-not-an-edit', isPass(r.byRule[rule33]), JSON.stringify(r.byRule[rule33]));
    r = await legs(Object.assign({}, own, { headLock: { facts: { 'R-A-1': [FPa, 'info', { 'docs/a.png': 'a'.repeat(16) }] }, tests: {} }, baseLock: { facts: { 'R-A-1': [FPa, 'info'] }, tests: {} } }));
    check('N32-chore-assets-change-is-not-an-edit', isPass(r.byRule[rule33]), JSON.stringify(r.byRule[rule33]));
    // every offender is listed, not only the first
    r = await legs(Object.assign({}, own, { headLock: { facts: { 'R-A-1': [FPb, 'req'], 'I-A-1': [FPb, 'info'] }, tests: { [TEST]: ['R-A-1'] } }, baseLock: base }));
    check('N36-chore-lists-every-offender', /R-A-1/.test(r.byRule[rule33].reason) && /I-A-1/.test(r.byRule[rule33].reason) && /R-A-2/.test(r.byRule[rule33].reason), r.byRule[rule33].reason);
    // adding a fact and leaving the rest alone is not refused; an absent base lock is an empty lock
    r = await legs(Object.assign({}, own, { headLock: added, baseLock: base }));
    check('N33-chore-adding-a-fact-passes', isPass(r.byRule[rule33]), JSON.stringify(r.byRule[rule33]));
    r = await legs(Object.assign({}, own, { headLock: base, baseLock: null }));
    check('N32-chore-absent-base-lock-edits-nothing', isPass(r.byRule[rule33]), JSON.stringify(r.byRule[rule33]));
    r = await legs({ taskLabels: ['kind::chore'], commits: [twFact], headLock: added, baseLock: base });
    onlyFails('N33-chore-adding-a-fact-in-tech-writer-commit-passes', r.byRule, []);
    // the chore leg does not apply to a feature or a change (they list their edits instead, MCP-MR-34)
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: ['R-A-1'], commits: [twFact, coderCode], headLock: Object.assign({}, editReq, { facts: Object.assign({ 'I-A-9': [FPa, 'info'] }, editReq.facts) }), baseLock: base });
    check('N33-leg-not-applicable-to-feature', isNA(r.byRule[rule33]), JSON.stringify(r.byRule[rule33]));
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact, coderCode], headLock: editReq, baseLock: base });
    onlyFails('N34-same-edit-on-change-task-listing-it-passes', r.byRule, []);
    check('N34-existing-kept-leg-not-applicable-to-change', isNA(r.byRule[rule33]), JSON.stringify(r.byRule[rule33]));

    // ---- MCP-MR-34 / 32: a feature adds at least one fact, may edit existing ones, and lists every edit.
    const five = { facts: { 'I-F-1': [FPa, 'info'], 'I-F-2': [FPa, 'info'], 'I-F-3': [FPa, 'info'], 'I-F-4': [FPa, 'info'], 'I-F-5': [FPa, 'info'] }, tests: {} };
    const fiveEdited = { facts: { 'I-F-1': [FPb, 'info'], 'I-F-2': [FPb, 'info'], 'I-F-3': [FPb, 'info'], 'I-F-4': [FPb, 'info'], 'I-F-5': [FPb, 'info'], 'I-F-9': [FPa, 'info'] }, tests: {} };
    const allFive = ['I-F-1', 'I-F-2', 'I-F-3', 'I-F-4', 'I-F-5'];
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: allFive, noNewFact: true, commits: [twFact, coderCode], headLock: fiveEdited, baseLock: five });
    onlyFails('N34-feature-one-added-five-edited-all-listed-passes', r.byRule, []);
    check('N34-feature-legs-pass', isPass(r.byRule[rule34]) && isPass(r.byRule[ruleAdds]) && isNA(r.byRule[rule33]), JSON.stringify(r.byRule));
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: allFive.slice(0, 4), noNewFact: true, commits: [twFact, coderCode], headLock: fiveEdited, baseLock: five });
    onlyFails('N34-feature-edited-fact-missing-from-field-refused', r.byRule, [rule34]);
    check('N34-feature-names-rule-and-id', r.byRule[rule34].rule === rule34 && /\(check 10\): I-F-5\./.test(r.byRule[rule34].reason), JSON.stringify(r.byRule[rule34]));
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: null, noNewFact: true, commits: [twFact, coderCode], headLock: fiveEdited, baseLock: five });
    onlyFails('N34-feature-absent-field-lists-nothing', r.byRule, [rule34]);
    // a feature that only adds facts needs no listing
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: null, noNewFact: true, commits: [twFact, coderCode], headLock: added, baseLock: base });
    onlyFails('N34-feature-only-adding-needs-no-listing', r.byRule, []);
    // a feature removing a fact lists it too
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: ['I-A-1'], noNewFact: true, commits: [twFact, coderCode], headLock: { facts: Object.assign({ 'I-A-9': [FPa, 'info'] }, removed.facts), tests: {} }, baseLock: base });
    onlyFails('N34-feature-removal-listed-passes', r.byRule, []);
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: [], noNewFact: true, commits: [twFact, coderCode], headLock: { facts: Object.assign({ 'I-A-9': [FPa, 'info'] }, removed.facts), tests: {} }, baseLock: base });
    onlyFails('N34-feature-removal-unlisted-refused', r.byRule, [rule34]);
    check('N34-feature-removal-names-id', /I-A-1/.test(r.byRule[rule34].reason), JSON.stringify(r.byRule[rule34]));
    // a feature adding no fact is refused under doc-first-feature-adds-fact, edits or none
    r = await legs({ taskLabels: ['kind::feature'], taskFacts: ['R-A-1'], noNewFact: true, commits: [twFact, coderCode], headLock: editReq, baseLock: base });
    onlyFails('N34-feature-adding-no-fact-refused', r.byRule, [ruleAdds]);
    check('N34-feature-names-the-new-rule', r.byRule[ruleAdds].rule === ruleAdds && /adds no fact/.test(r.byRule[ruleAdds].reason), JSON.stringify(r.byRule[ruleAdds]));
    r = await legs({ taskLabels: ['kind::feature'], noNewFact: true, commits: [twFact], headLock: base, baseLock: base });
    onlyFails('N34-feature-touching-no-lock-entry-refused', r.byRule, [ruleAdds]);
    // the new rule applies to a feature only
    for (const kind of ['bug', 'chore', 'change']) {
      r = await legs({ taskLabels: ['kind::' + kind], taskFacts: ['R-A-1'], commits: [twFact], headLock: editReq, baseLock: base });
      check('N34-' + kind + '-feature-rule-not-applicable', isNA(r.byRule[ruleAdds]), JSON.stringify(r.byRule[ruleAdds]));
    }

    // ---- MCP-MR-34: a change MR edits or removes at least one fact, adds none, and lists every one.
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact], headLock: { facts: { 'R-A-1': [FPb, 'req'], 'I-A-1': [FPb, 'info'], 'R-A-2': [FPa, 'req'] }, tests: { [TEST]: ['R-A-1'] } }, baseLock: base });
    onlyFails('N34-edited-fact-missing-from-field-refused', r.byRule, [rule34]);
    check('N34-names-rule-and-id', r.byRule[rule34].rule === rule34 && /\(check 10\): I-A-1\./.test(r.byRule[rule34].reason), JSON.stringify(r.byRule[rule34]));
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact], headLock: removed, baseLock: base });
    check('N34-removed-fact-missing-from-field-refused', r.byRule[rule34].ok === false && /I-A-1/.test(r.byRule[rule34].reason), JSON.stringify(r.byRule[rule34]));
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['I-A-1'], commits: [twFact], headLock: removed, baseLock: base });
    onlyFails('N34-removed-fact-listed-passes', r.byRule, []);
    r = await legs({ taskLabels: ['kind::change'], taskFacts: null, commits: [twFact], headLock: editReq, baseLock: base });
    onlyFails('N34-absent-field-lists-nothing', r.byRule, [rule34]);
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact], headLock: base, baseLock: base });
    onlyFails('N34-change-editing-no-existing-fact-refused', r.byRule, [rule34]);
    check('N34-says-none-was-found', /no existing fact/.test(r.byRule[rule34].reason) && r.byRule[rule34].rule === rule34, JSON.stringify(r.byRule[rule34]));
    // a change that only adds a fact, or that edits listed facts and also adds one, is a feature: refused naming the added fact
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact], headLock: added, baseLock: base });
    onlyFails('N34-change-only-adding-a-fact-refused', r.byRule, [rule34]);
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact], headLock: { facts: Object.assign({ 'I-A-9': [FPa, 'info'] }, editReq.facts), tests: editReq.tests }, baseLock: base });
    onlyFails('N34-change-editing-and-adding-a-fact-refused', r.byRule, [rule34]);
    check('N34-change-adding-names-rule-and-fact', r.byRule[rule34].rule === rule34 && /adds fact\(s\) \(check 10\): I-A-9/.test(r.byRule[rule34].reason) && /feature/.test(r.byRule[rule34].reason), JSON.stringify(r.byRule[rule34]));
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1', 'R-A-2', 'I-A-1'], commits: [twFact], headLock: editReq, baseLock: base });
    onlyFails('N34-listed-but-unedited-facts-are-not-a-refusal', r.byRule, []);
    // checks 1-4 apply as for a feature
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }], headLock: editReq, baseLock: base });
    check('N34-change-code-without-docs-refused', r.byRule['doc-first-code-needs-docs'].ok === false, JSON.stringify(r.byRule['doc-first-code-needs-docs']));
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [{ sha: 'c1', email: CODER, paths: [FACT] }], headLock: editReq, baseLock: base });
    check('N34-change-non-tech-writer-fact-commit-refused', r.byRule['doc-first-author'].ok === false, JSON.stringify(r.byRule['doc-first-author']));
    r = await legs({ taskLabels: ['kind::change'], taskFacts: ['R-A-1'], commits: [twFact], headLock: { facts: editReq.facts, tests: {} }, baseLock: base });
    check('N34-change-uncovered-req-refused', r.byRule['doc-first-req-coverage'].ok === false, JSON.stringify(r.byRule['doc-first-req-coverage']));
    check('N34-change-bug-legs-not-applicable', isNA(r.byRule[rule28]) && isNA(r.byRule[rule27]), JSON.stringify(r.byRule));
    // Through the tools: refusal names rule and fact ID, identically reported by the dry run.
    sc = scenario({ taskLabels: ['kind::change'], taskFacts: ['I-A-1'], commits: [twFact], headLock: editReq, baseLock: base });
    mergeCalls = 0;
    const chg = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('N36-mr-merge-refuses-change-facts', chg.isError === true && /\(doc-first-change-facts\)/.test(chg.content[0].text) && /R-A-1/.test(chg.content[0].text) && mergeCalls === 0, JSON.stringify(chg));
    const chgDry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    const chgRow = chgDry.legs.find((l) => l.rule === rule34);
    check('N36-checks-reports-the-same-refusal', chgRow && chgRow.status === 'fail' && /R-A-1/.test(JSON.stringify(chgRow)), JSON.stringify(chgRow));
    sc = scenario({ taskLabels: ['kind::feature'], commits: [twFact], headLock: removed, baseLock: base });
    mergeCalls = 0;
    const feat = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('N36-mr-merge-refuses-feature-unlisted-removal', feat.isError === true && /\(doc-first-change-facts\)/.test(feat.content[0].text) && /I-A-1/.test(feat.content[0].text) && mergeCalls === 0, JSON.stringify(feat));
    const featDry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('N36-checks-reports-the-feature-refusal', featDry.legs.find((l) => l.rule === rule34).status === 'fail' && /I-A-1/.test(JSON.stringify(featDry.legs.find((l) => l.rule === rule34))), JSON.stringify(featDry.legs));
    sc = scenario({ taskLabels: ['kind::feature'], taskFacts: ['I-A-1'], noNewFact: true, commits: [twFact], headLock: removed, baseLock: base });
    mergeCalls = 0;
    const feat2 = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('N36-mr-merge-refuses-feature-adding-no-fact', feat2.isError === true && /\(doc-first-feature-adds-fact\)/.test(feat2.content[0].text) && mergeCalls === 0, JSON.stringify(feat2));
    const feat2Dry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('N36-checks-reports-the-feature-adds-fact-refusal', feat2Dry.legs.find((l) => l.rule === ruleAdds).status === 'fail', JSON.stringify(feat2Dry.legs));

    // ---- MCP-MR-15: a project without .claude/docs-facts.json: none of the new legs applies, through both tools.
    r = await legs({ config: null, taskLabels: ['kind::bug'], commits: [twFact, coderCode], headLock: editReq, baseLock: base, mrLabels: ['review::approved'] });
    check('N15-no-layer-all-new-legs-not-applicable', [rule27, rule28, rule29, rule33, rule34, ruleAdds].every((k) => isNA(r.byRule[k])), JSON.stringify(r.byRule));
    sc = scenario({ config: null, taskLabels: ['kind::bug'], commits: [twFact, coderCode], headLock: editReq, baseLock: base, mrLabels: ['review::approved'] });
    mergeCalls = 0;
    const noLayer = await mrMerge.handler({ mrIid: 7, requireQaPassed: false });
    check('N15-no-layer-mr-merge-merges', noLayer.isError === false && mergeCalls === 1, JSON.stringify(noLayer));
    const noLayerDry = JSON.parse((await mrMergeChecks.handler({ mrIid: 7, requireQaPassed: false })).content[0].text);
    check('N12-checks-reports-every-new-leg-not-applicable', [rule27, rule28, rule29, rule33, rule34, ruleAdds].every((k) => noLayerDry.legs.find((l) => l.rule === k).status === 'not-applicable'), JSON.stringify(noLayerDry.legs));

    // ---- MCP-MR-16: each kind runs its own legs.
    const applicable = (kind, extra) => legs(Object.assign({ taskLabels: ['kind::' + kind], commits: [{ sha: 'c1', email: CODER, paths: [CODE] }] }, extra || {}));
    r = await applicable('feature', { commits: [twFact] });
    check('N16-feature-runs-change-facts-and-adds-fact', isPass(r.byRule[rule34]) && isPass(r.byRule[ruleAdds]) && isNA(r.byRule[rule33]) && isNA(r.byRule[rule27]) && isNA(r.byRule[rule28]), JSON.stringify(r.byRule));
    r = await applicable('chore');
    check('N16-chore-runs-existing-kept-only', isPass(r.byRule[rule33]) && isNA(r.byRule[rule34]) && isNA(r.byRule[rule27]) && isNA(r.byRule[ruleAdds]), JSON.stringify(r.byRule));
    r = await applicable('chore', { branch: 'chore/release-v1.2.3', taskLabels: [] });
    check('N16-declared-branch-runs-none-of-them', [rule27, rule33, rule34, ruleAdds].every((k) => isNA(r.byRule[k])), JSON.stringify(r.byRule));
  }

  // ============================ M. per-commit paths (Task #1167, item 8) =========
  // GET /repository/commits/:sha/diff is truncated for a commit over the diff limits with no completeness signal, so
  // checks 2 and 3 must not trust a commit's paths blindly: the union of the commits' paths has to cover the MR's
  // complete changed-path set, else (or when the MR itself overflowed) every commit's paths come from its tree against
  // its first parent's tree. c.served is what the stub serves for a commit; c.paths is what it really changed.
  {
    const authorOf = (r) => r.byRule['doc-first-author'];
    // M1: one giant commit by a non-Tech-Writer whose truncated diff hides the fact file; check 3 must still see it.
    let r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [FACT, CODE], served: [CODE] }] });
    check('M1-hidden-fact-file-seen-by-check-3', authorOf(r).ok === false && /c1/.test(authorOf(r).reason) && /kekrop-coder@kekrop\.local/.test(authorOf(r).reason), JSON.stringify(authorOf(r)));
    check('M1-detected-through-the-trees', (sc.treeRefs || []).includes('c1') && (sc.treeRefs || []).includes(BASE), JSON.stringify(sc.treeRefs));

    // M2: an overflowed MR does not trust any commit diff, even when the union happens to cover every MR path.
    const overflowCommits = () => [
      { sha: 'c1', email: TW, paths: [FACT], served: [FACT] },
      { sha: 'c2', email: CODER, paths: [FACT, CODE], served: [CODE] },
    ];
    r = await legs({ commits: overflowCommits(), changesCount: '1+' });
    check('M2-overflowed-mr-distrusts-commit-diffs', authorOf(r).ok === false && /c2/.test(authorOf(r).reason), JSON.stringify(authorOf(r)));
    // M2b (the named residual, documented in the code): the same commits in an MR that did NOT overflow, whose union
    // covers every MR path, are not detected.
    r = await legs({ commits: overflowCommits() });
    check('M2b-residual-union-complete-not-detected', authorOf(r).ok === true && (sc.treeRefs || []).length === 0, JSON.stringify(authorOf(r)) + JSON.stringify(sc.treeRefs));

    // M3: adjacent commits share a tree: each tree is walked once (base, c1, c2, c3 = four walks of one page each).
    r = await legs({
      commits: [
        { sha: 'c1', email: CODER, paths: [CODE], served: [CODE] },
        { sha: 'c2', email: CODER, paths: ['src/b.js'], served: ['src/b.js'] },
        { sha: 'c3', email: CODER, paths: ['src/c.js', FACT], served: ['src/c.js'] },
      ],
    });
    const refs = (sc.treeRefs || []).slice().sort();
    check('M3-each-tree-walked-once', JSON.stringify(refs) === JSON.stringify([BASE, 'c1', 'c2', 'c3'].sort()) && sc.treeListings.length === new Set(sc.treeListings).size, JSON.stringify(sc.treeListings));
    check('M3-fallback-paths-reach-check-3', authorOf(r).ok === false && /c3/.test(authorOf(r).reason), JSON.stringify(authorOf(r)));

    // M4: still inconsistent after the fallback (an MR path no commit touches) is refused under doc-first-inputs naming it.
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT], served: [FACT] }], diffPaths: [FACT, 'ghost/never-touched.md'], changesCount: '2' });
    check('M4-still-inconsistent-refused', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && /ghost\/never-touched\.md/.test(r.out[0].result.reason), JSON.stringify(r.out));
    // M4b: an unreadable commit tree is refused under doc-first-inputs naming the commit.
    r = await legs({ commits: [{ sha: 'c1', email: CODER, paths: [FACT, CODE], served: [CODE] }], badTreeRef: 'c1' });
    check('M4b-unreadable-tree-refused', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && /c1/.test(r.out[0].result.reason), JSON.stringify(r.out));

    // M6: a merge commit can carry a path no non-merge commit touches (master renamed R to R2 while the branch edited R:
    // the merge result holds R2, the branch commit names only R). The merge's tree against its first parent accounts for
    // it, so the gate passes; the merge's paths are never attributed to an author (check 3 stays on non-merge commits).
    const mergedRename = () => [
      { sha: 'c1', email: TW, paths: [FACT, CODE], served: [FACT, CODE] },
      { sha: 'm1', email: CODER, merge: true, mergeAdds: ['src/renamed.js'] },
    ];
    r = await legs({ commits: mergedRename(), diffPaths: [FACT, CODE, 'src/renamed.js'], changesCount: '3' });
    check('M6-merge-commit-path-accounted-for', r.byRule['doc-first-inputs'] === undefined, JSON.stringify(r.out.filter((l) => l.leg === 'doc-first-inputs')));
    check('M6-merge-paths-not-attributed-to-an-author', r.byRule['doc-first-author'] && r.byRule['doc-first-author'].ok === true, JSON.stringify(r.byRule['doc-first-author']));
    // M6b: a fact file that exists only through a merge commit is still not blamed on the merge's author (checks 2/3 keep
    // excluding merge commits), and a path in neither a commit nor a merge still refuses.
    r = await legs({ commits: mergedRename(), diffPaths: [FACT, CODE, 'src/renamed.js', 'ghost/none.md'], changesCount: '4' });
    check('M6b-path-in-no-commit-and-no-merge-refused', r.out.length === 1 && r.out[0].result.rule === 'doc-first-inputs' && /ghost\/none\.md/.test(r.out[0].result.reason), JSON.stringify(r.out));
    // M6d: a fact file that exists only through a merge commit (authored by a non-Tech-Writer) is never attributed to the
    // merge: it only accounts for the MR path, so check 3 still excludes merge commits.
    r = await legs({
      commits: [{ sha: 'c1', email: TW, paths: [FACT, CODE], served: [FACT, CODE] }, { sha: 'm1', email: CODER, merge: true, mergeAdds: ['docs/area/from-master.md'] }],
      diffPaths: [FACT, CODE, 'docs/area/from-master.md'],
      changesCount: '3',
    });
    check('M6d-merge-fact-file-not-attributed-to-merge-author', r.byRule['doc-first-inputs'] === undefined && r.byRule['doc-first-author'] && r.byRule['doc-first-author'].ok === true, JSON.stringify(r.byRule['doc-first-author']));
    // M6c: a merge's first-parent tree is read (the merge sha and its parent), and the base/head trees the MR read
    // already walked are reused inside the same call: each ref is requested once.
    r = await legs({ commits: mergedRename(), diffPaths: [FACT, CODE, 'src/renamed.js'], changesCount: '3' });
    const refs6 = (sc.treeRefs || []).slice().sort();
    check('M6c-each-tree-once', JSON.stringify(refs6) === JSON.stringify([...new Set(refs6)]) && refs6.includes('m1') && refs6.includes('c1'), JSON.stringify(sc.treeRefs));

    // M7: an overflowed MR (its list came from the base/head trees): the commit fallback reuses those two walks.
    r = await legs({
      commits: [{ sha: HEAD, email: TW, paths: [FACT], served: [FACT] }],
      diffPaths: [FACT],
      changesCount: '0+',
    });
    const headWalks = (sc.treeRefs || []).filter((x) => x === HEAD).length;
    const baseWalks = (sc.treeRefs || []).filter((x) => x === BASE).length;
    check('M7-base-and-head-walked-once-per-call', headWalks === 1 && baseWalks === 1, JSON.stringify(sc.treeRefs));

    // M5: consistent commit diffs cost no tree read at all.
    r = await legs({ commits: [{ sha: 'c1', email: TW, paths: [FACT] }] });
    check('M5-consistent-commits-read-no-tree', (sc.treeRefs || []).length === 0, JSON.stringify(sc.treeRefs));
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
    'OK: all mcp-gitlab-doc-first-gate.test.sh cases passed (layer absent -> six not-applicable legs, also through mr_merge_checks, ' +
      'a failing/malformed config read fails closed; feature checks 1-4 each red then green; merge commits never read; bug check 5 ' +
      'plus 2/3/4; chore 3/4 and the verdict leg, kind::chore only (design and translation are not asked for it); declared non-task branches (release, re-vendor, extra-branches) check 3 only; undeclared branch and ' +
      'unresolvable Task kind refused; missing Tech-Writer email refused naming the config key; truncated MR file list fails closed; ' +
      'mr_merge refuses on the first doc-first leg without merging and a compliant fixture merges once; ' +
      'kind legs: bug facts-kept / evidence listed in the Facts field / bug-confirmed, chore existing-facts-kept, change and feature change-facts, feature-adds-fact; ' +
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

UI_LAYER_JSON="$REPO_ROOT/stack/ui/layer.json" TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
