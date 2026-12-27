#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-CLOSE-1 — reworkCap is written onto the report caps
#   MCP-CLOSE-3 — code.tests_added derived from testsAdded
#   MCP-CLOSE-4 — a pattern count over a diff with no body is refused
#   MCP-CLOSE-6 — the merge request is derived, or an ambiguous/unresolvable one refused
#   MCP-CLOSE-7 — the derived array lists every value not taken from the caller
#   MCP-CLOSE-8 — report_finalize nextSteps names item_close
#   MCP-REP-8 — MCP_GITLAB_CLAUDE_PROJECTS_DIR moves the transcript root through the environment
#
# Report facts checked here (docs/report/*.md):
#   REP-MINE-3 - a "none" mined-fields answer is refused
#   REP-MINE-9 - code.tests_added is derived from the declared testsAdded rule and overrides the caller
#   REP-SCHEMA-10 - both close-time answers are required and a missing one is refused saying what to write
#
# Tool facts checked here (docs/mcp/tool-reference.md):
#   MCPT-34 - report_finalize refuses a missing required answer
#   MCPT-35 - adoptionEntryText is optional when the project records adoption-notes as not applicable
# ---------------------------------------------------------------------------
# Oracle for what report_finalize DERIVES instead of asking the caller for
# (agent-core Task #702), and for the next step its result names:
#
#   1. mr — resolved from the branch the report records when omitted: one MR
#      => it; several with exactly one merged => the merged one; several
#      otherwise => refused naming every candidate; none => refused; no branch
#      recorded => refused; an explicit mr (integer) always wins and is not
#      listed as derived.
#   2. review.cap / qa.cap — from the config key "reworkCap"; a declared value
#      is AUTHORITATIVE over a caller-supplied fields.review.cap; undeclared,
#      the caller's value is used, else the vendored 3; a role never
#      dispatched keeps a null section (no cap invented).
#   3. code.tests_added — from the config key "testsAdded": {"fixed": n}, or
#      {"pattern", "paths"} counted over the ADDED lines of the MR diff (file
#      headers, removed lines, context lines and non-matching paths never
#      count; a diff GitLab sent no body for is refused, never undercounted);
#      authoritative over a caller's value; undeclared, the caller's number
#      (or the named refusal) as before.
#   4. "derived" names each derived value and where it came from; "nextSteps"
#      names item_close and then the project's closeSteps.afterFinalize.
#   5. The two judgment answers' rules live in the parameter descriptions, and
#      a missing answer's refusal says what to write.
#   6. `fields` and `mr` are no longer required by the input schema.
#
# The stub answers in the REAL GitLab CE shape: the MR list carries iid /
# state ("opened"/"closed"/"merged") / source_branch and honours the
# source_branch filter the way GitLab does; MR diffs are the diffs[] shape of
# GET /merge_requests/:iid/diffs. The project config is injected by replacing
# context.cjs's getProjectConfig (the object every tool reads it through).
# Deliberately at the repository ROOT, outside every vendored layer; picked up
# by the shared tests-core CI job's tests/mcp-gitlab-*.test.sh glob.
#
# Usage: sh tests/mcp-gitlab-report-finalize-derive.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export TREE_LISTING="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/tree-listing.cjs"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-finalize-derive-test.$$)"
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

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-finalize-derive-1234567890\n', 'utf8');

const PROJECT_ID = 1;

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
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) fail(label, 'expected ' + e + ', got ' + a);
}

const reportOpen = require(path.join(toolsDir, 'report-open.cjs'));
const reportFinalize = require(path.join(toolsDir, 'report-finalize.cjs'));
const reportGet = require(path.join(toolsDir, 'report-get.cjs'));
const reportAppendDispatch = require(path.join(toolsDir, 'report-append-dispatch.cjs'));
const reportPatchDispatch = require(path.join(toolsDir, 'report-patch-dispatch.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  // okResult/errorResult text: a JSON document on success, "ERROR: ..." on refusal.
  return JSON.parse(textOf(res));
}

// ---- the project config, swapped per case through the one accessor every tool reads
let currentConfig = null;
ctxLib.getProjectConfig = () => currentConfig;
function configWith(extra) {
  return Object.assign({ schema: 'kekrop-mcp-gitlab-config/1', host: 'http://x', projectPath: 'g/p', projectId: 1, defaultBranch: 'master', labels: {}, roles: {} }, extra);
}

// ---- stub GitLab: notes per Task, MR list/diffs/commits, mining defaults empty
const notesByTask = {};
let nextId = 1;
function notesFor(iid) {
  if (!notesByTask[iid]) notesByTask[iid] = [];
  return notesByTask[iid];
}
function findNote(id) {
  for (const k of Object.keys(notesByTask)) {
    const n = notesByTask[k].find((x) => x.id === id);
    if (n) return n;
  }
  return undefined;
}
let mergeRequests = []; // [{iid, state, source_branch}]
let mrDiffsByMr = {};
let mrCommitsByMr = {};
let lastCompareAnswer = null; // Task #1168: the last GET /repository/compare answer, mirrored by the tree stub
let compareDiffs = [];
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];
const mrListQueries = [];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const base = '/api/v4/projects/' + PROJECT_ID;
    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }
    function send(status, obj, extra) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extra));
      res.end(JSON.stringify(obj));
    }

    if (pathname === base + '/merge_requests' && req.method === 'GET') {
      mrListQueries.push(url.search);
      const wantBranch = url.searchParams.get('source_branch');
      const wantState = url.searchParams.get('state');
      let rows = mergeRequests;
      if (wantBranch) rows = rows.filter((m) => m.source_branch === wantBranch);
      // GitLab: state=all (or absent) returns every state; otherwise filters.
      if (wantState && wantState !== 'all') rows = rows.filter((m) => m.state === wantState);
      send(200, rows.map((m) => Object.assign({ title: 'MR ' + m.iid, target_branch: 'master' }, m)), { 'X-Next-Page': '' });
      return;
    }
    const issueEvents = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/resource_label_events$'));
    if (issueEvents && req.method === 'GET') {
      send(200, DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    if (pathname === base + '/pipelines' && req.method === 'GET') {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    const discussions = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)/discussions$'));
    if (discussions && req.method === 'GET') {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    // Task #1168: mining reads the MR resource; changes_count must equal the diffs served for that MR.
    const mrResource = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)$'));
    if (mrResource && req.method === 'GET') {
      send(200, { sha: 'head', changes_count: String((mrDiffsByMr[mrResource[1]] || []).length), diff_refs: { base_sha: 'base', head_sha: 'head' } });
      return;
    }
    const diffs = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)/diffs$'));
    if (diffs && req.method === 'GET') {
      send(200, mrDiffsByMr[diffs[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const commits = pathname.match(new RegExp('^' + base + '/merge_requests/(\\d+)/commits$'));
    if (commits && req.method === 'GET') {
      send(200, mrCommitsByMr[commits[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    if (pathname === base && req.method === 'GET') {
      send(200, { default_branch: 'master' });
      return;
    }
    // Task #1168: the mr-less path reads the changed paths from the trees of the merge base and the branch head. The base
    // is empty and the head holds exactly the paths of the last compare answer, so every changed path was served.
    if (pathname === base + '/repository/merge_base' && req.method === 'GET') {
      send(200, { id: 'stub-base-sha' });
      return;
    }
    if (pathname.startsWith(base + '/repository/commits/') && req.method === 'GET') {
      send(200, { id: 'stub-head-sha' });
      return;
    }
    if (pathname === base + '/repository/tree' && req.method === 'GET') {
      const rows = url.searchParams.get('ref') === 'stub-head-sha'
        ? ((lastCompareAnswer && lastCompareAnswer.diffs) || []).map((d) => ({ id: 'h-' + d.new_path, name: d.new_path, type: 'blob', path: d.new_path, mode: '100644' }))
        : [];
      send(200, treeListing(rows, url.searchParams.get("path") || "", url.searchParams.get("recursive") === "true"));
      return;
    }
    if (pathname === base + '/repository/compare' && req.method === 'GET') {
      lastCompareAnswer = { commits: [], diffs: compareDiffs };
      send(200, lastCompareAnswer);
      return;
    }
    const issue = pathname.match(new RegExp('^' + base + '/issues/(\\d+)$'));
    if (issue && req.method === 'GET') {
      send(200, { state: 'opened', closed_at: null });
      return;
    }
    const notesMatch = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/notes(?:/(\\d+))?$'));
    if (!notesMatch) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const notes = notesFor(notesMatch[1]);
    if (!notesMatch[2]) {
      if (req.method === 'GET') {
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      if (req.method === 'POST') {
        const note = { id: nextId++, body: parsedBody.body, author: { username: 'teststub-architect' }, created_at: new Date().toISOString() };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const note = findNote(Number(notesMatch[2]));
      if (!note) {
        send(404, { message: 'note not found in stub' });
        return;
      }
      if (req.method === 'GET') {
        send(200, note);
        return;
      }
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        send(200, note);
        return;
      }
    }
    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

const ANSWERS = { adoptionEntryText: 'no adoption entry: test', followUpsText: 'no follow-ups' };

let taskIid = 200;
async function freshTask(branch) {
  taskIid += 1;
  const b = branch === undefined ? 'task/' + taskIid + '-x' : branch;
  const open = await reportOpen.handler({ taskIid, issue: null, branch: b });
  assertTrue('setup-open-' + taskIid, open.isError === false, textOf(open));
  return { iid: taskIid, branch: b };
}
async function addClosedWindow(iid, role) {
  const a = await reportAppendDispatch.handler({
    taskIid: iid,
    entry: { role, kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-' + role + '-' + iid },
  });
  assertTrue('setup-append-' + role + iid, a.isError === false, textOf(a));
  const dispatches = jsonOf(a).report.dispatches;
  const seq = dispatches[dispatches.length - 1].seq;
  const p = await reportPatchDispatch.handler({ taskIid: iid, seq, patch: { close: true } });
  assertTrue('setup-close-' + role + iid, p.isError === false, textOf(p));
}
async function reportOf(iid) {
  return jsonOf(await reportGet.handler({ taskIid: iid })).report;
}

const ADDED_TEST_DIFF =
  '@@ -1,3 +1,6 @@\n context line it(\'ctx\')\n' +
  "+it('first new test', () => {})\n+  const helper = 1;\n+it('second new test', () => {})\n" +
  "-it('removed test', () => {})\n";

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  // ===== 6. input schema: mr and fields no longer required ===================
  const req = reportFinalize.inputSchema.required.slice().sort();
  // adoptionEntryText is conditionally required (MCPT-35), so only the handler can say when
  assertEq('schema-required-is-taskIid-and-followUpsText', req, ['followUpsText', 'taskIid']);

  // ===== 5. the judgment rules live in the parameter descriptions ============
  const props = reportFinalize.inputSchema.properties;
  const adoptionDesc = props.adoptionEntryText.description;
  assertTrue('adoption-desc-knob-question', /consumer-facing knob/.test(adoptionDesc), adoptionDesc);
  assertTrue('adoption-desc-negative-form', /no adoption entry: <reason>/.test(adoptionDesc), adoptionDesc);
  assertTrue('adoption-desc-verbatim-command', /command verbatim and ready to run/.test(adoptionDesc), adoptionDesc);
  assertTrue('adoption-desc-no-merged-mr', /no merged MR/.test(adoptionDesc), adoptionDesc);
  const followDesc = props.followUpsText.description;
  assertTrue('followups-desc-three-shapes', /child Task/.test(followDesc) && /follow-up" Task/.test(followDesc) && /new\s+Issue/.test(followDesc), followDesc);
  assertTrue('followups-desc-explicit-none', /"no follow-ups" — an explicit "none" IS the answer/.test(followDesc), followDesc);

  // ... and a missing answer's refusal says what to write
  currentConfig = null;
  const tA = await freshTask();
  const missingAdoption = await reportFinalize.handler({ taskIid: tA.iid, mr: 5, adoptionEntryText: '', followUpsText: 'no follow-ups' });
  assertTrue(
    'missing-adoption-refusal-says-what-to-write',
    missingAdoption.isError === true && /adoption-entry/.test(textOf(missingAdoption)) && /no adoption entry: <reason>/.test(textOf(missingAdoption)),
    textOf(missingAdoption),
  );
  const missingFollow = await reportFinalize.handler({ taskIid: tA.iid, mr: 5, adoptionEntryText: 'x', followUpsText: '  ' });
  assertTrue(
    'missing-followups-refusal-says-what-to-write',
    missingFollow.isError === true && /follow-ups/.test(textOf(missingFollow)) && /no follow-ups/.test(textOf(missingFollow)),
    textOf(missingFollow),
  );

  // ===== 1. mr derivation ====================================================
  const tests0 = { fixed: 0 };
  currentConfig = configWith({ testsAdded: tests0 }); // keeps tests_added out of these cases' way

  // 1a. exactly one MR (merged) for the branch
  const t1 = await freshTask();
  mergeRequests = [{ iid: 41, state: 'merged', source_branch: t1.branch }, { iid: 99, state: 'opened', source_branch: 'task/other-branch' }];
  mrCommitsByMr[41] = [{ id: 'c1' }];
  mrDiffsByMr[41] = [{ old_path: 'a', new_path: 'a', diff: '@@ -1 +1 @@\n-x\n+y\n' }];
  const r1 = await reportFinalize.handler(Object.assign({ taskIid: t1.iid }, ANSWERS));
  assertTrue('mr-one-candidate-finalizes', r1.isError === false, textOf(r1));
  if (r1.isError === false) {
    const out = jsonOf(r1);
    assertEq('mr-one-candidate-report-mr', out.report.mr, 41);
    const d = out.derived.find((x) => x.field === 'mr');
    assertTrue('mr-one-candidate-derived-named', d && d.value === 41 && /only merge request/.test(d.from) && d.from.includes(t1.branch), JSON.stringify(out.derived));
  }
  assertTrue(
    'mr-lookup-asks-for-this-branch-and-all-states',
    mrListQueries.some((q) => q.includes('source_branch=' + encodeURIComponent(t1.branch)) && q.includes('state=all')),
    JSON.stringify(mrListQueries),
  );

  // 1b. several, exactly one merged
  const t2 = await freshTask();
  mergeRequests = [{ iid: 51, state: 'closed', source_branch: t2.branch }, { iid: 52, state: 'merged', source_branch: t2.branch }];
  mrDiffsByMr[52] = [];
  const r2 = await reportFinalize.handler(Object.assign({ taskIid: t2.iid }, ANSWERS));
  assertTrue('mr-closed-plus-merged-picks-merged', r2.isError === false && jsonOf(r2).report.mr === 52, textOf(r2));
  if (r2.isError === false) {
    const d = jsonOf(r2).derived.find((x) => x.field === 'mr');
    assertTrue('mr-closed-plus-merged-says-why', d && /only MERGED one of 2/.test(d.from) && /!51 closed/.test(d.from) && /!52 merged/.test(d.from), JSON.stringify(d));
  }

  // 1b2. a lone MR that is not merged is refused by name (finalize runs after the merge); explicit mr overrides
  for (const state of ['closed', 'opened']) {
    const tl = await freshTask();
    mergeRequests = [{ iid: 90, state, source_branch: tl.branch }];
    mrDiffsByMr[90] = [];
    const rl = await reportFinalize.handler(Object.assign({ taskIid: tl.iid }, ANSWERS));
    assertTrue(
      'mr-lone-' + state + '-refused',
      rl.isError === true && /mr-not-merged/.test(textOf(rl)) && textOf(rl).includes('!90') && textOf(rl).includes('"' + state + '"'),
      textOf(rl),
    );
    assertTrue('mr-lone-' + state + '-report-still-draft', (await reportOf(tl.iid)).draft === true, 'draft flipped');
    const rx = await reportFinalize.handler(Object.assign({ taskIid: tl.iid, mr: 90 }, ANSWERS));
    assertTrue('mr-lone-' + state + '-explicit-mr-overrides', rx.isError === false && jsonOf(rx).report.mr === 90, textOf(rx));
  }

  // 1c. several, none or several merged => refused, every candidate named, report untouched
  const t3 = await freshTask();
  mergeRequests = [{ iid: 61, state: 'opened', source_branch: t3.branch }, { iid: 62, state: 'closed', source_branch: t3.branch }];
  const r3 = await reportFinalize.handler(Object.assign({ taskIid: t3.iid }, ANSWERS));
  assertTrue(
    'mr-ambiguous-refused-naming-candidates',
    r3.isError === true && /mr-ambiguous/.test(textOf(r3)) && /!61 opened/.test(textOf(r3)) && /!62 closed/.test(textOf(r3)) && /pass "mr" explicitly/.test(textOf(r3)),
    textOf(r3),
  );
  assertTrue('mr-ambiguous-report-still-draft', (await reportOf(t3.iid)).draft === true, 'draft flipped');
  const t3b = await freshTask();
  mergeRequests = [{ iid: 63, state: 'merged', source_branch: t3b.branch }, { iid: 64, state: 'merged', source_branch: t3b.branch }];
  const r3b = await reportFinalize.handler(Object.assign({ taskIid: t3b.iid }, ANSWERS));
  assertTrue('mr-two-merged-refused', r3b.isError === true && /mr-ambiguous/.test(textOf(r3b)), textOf(r3b));

  // 1d. none => refused (an MR of ANOTHER branch is not a match)
  const t4 = await freshTask();
  mergeRequests = [{ iid: 71, state: 'merged', source_branch: 'task/someone-else' }];
  const r4 = await reportFinalize.handler(Object.assign({ taskIid: t4.iid }, ANSWERS));
  assertTrue(
    'mr-none-refused',
    r4.isError === true && /mr-not-resolvable/.test(textOf(r4)) && textOf(r4).includes(t4.branch) && /null for a Task that shipped a decision/.test(textOf(r4)),
    textOf(r4),
  );
  assertTrue('mr-none-report-still-draft', (await reportOf(t4.iid)).draft === true, 'draft flipped');

  // 1e. no branch recorded => refused, naming why
  const t5 = await freshTask(null);
  mergeRequests = [];
  const r5 = await reportFinalize.handler(Object.assign({ taskIid: t5.iid }, ANSWERS));
  assertTrue('mr-no-branch-refused', r5.isError === true && /mr-not-resolvable/.test(textOf(r5)) && /records no branch/.test(textOf(r5)), textOf(r5));

  // 1f. an explicit mr wins over the derivation and is not listed as derived
  const t6 = await freshTask();
  mergeRequests = [{ iid: 81, state: 'merged', source_branch: t6.branch }];
  mrDiffsByMr[7] = [];
  const r6 = await reportFinalize.handler(Object.assign({ taskIid: t6.iid, mr: 7 }, ANSWERS));
  assertTrue('mr-explicit-wins', r6.isError === false && jsonOf(r6).report.mr === 7, textOf(r6));
  if (r6.isError === false) {
    assertTrue('mr-explicit-not-listed-as-derived', !jsonOf(r6).derived.some((x) => x.field === 'mr'), JSON.stringify(jsonOf(r6).derived));
  }

  // 1g. an explicit mr must still be an integer or null
  const t6b = await freshTask();
  const r6b = await reportFinalize.handler(Object.assign({ taskIid: t6b.iid, mr: 'seven' }, ANSWERS));
  assertTrue('mr-wrong-type-refused', r6b.isError === true && /mr, when given/.test(textOf(r6b)), textOf(r6b));

  // ===== 2. cap derivation ===================================================
  async function capsCase(label, config, callerFields) {
    currentConfig = config;
    const t = await freshTask();
    await addClosedWindow(t.iid, 'reviewer');
    await addClosedWindow(t.iid, 'qa');
    mergeRequests = [{ iid: 300 + t.iid, state: 'merged', source_branch: t.branch }];
    mrDiffsByMr[300 + t.iid] = [];
    const args = Object.assign({ taskIid: t.iid }, ANSWERS);
    if (callerFields) args.fields = callerFields;
    const res = await reportFinalize.handler(args);
    assertTrue(label + '-finalizes', res.isError === false, textOf(res));
    return res.isError === false ? jsonOf(res) : null;
  }

  const declared = await capsCase('caps-declared', configWith({ testsAdded: tests0, reworkCap: { review: 5, qa: 2 } }), { review: { cap: 9 }, qa: { cap: 9 }, code: { tests_added: 0 } });
  if (declared) {
    assertEq('caps-declared-review', declared.report.review.cap, 5);
    assertEq('caps-declared-qa', declared.report.qa.cap, 2);
    const dr = declared.derived.find((x) => x.field === 'review.cap');
    assertTrue('caps-declared-derived-names-config', dr && dr.value === 5 && /config reworkCap\.review/.test(dr.from), JSON.stringify(declared.derived));
  }
  const callerOnly = await capsCase('caps-caller', configWith({ testsAdded: tests0 }), { review: { cap: 4 }, qa: { cap: 6 } });
  if (callerOnly) {
    assertEq('caps-caller-review', callerOnly.report.review.cap, 4);
    assertEq('caps-caller-qa', callerOnly.report.qa.cap, 6);
    const dr = callerOnly.derived.find((x) => x.field === 'review.cap');
    assertTrue('caps-caller-derived-names-source', dr && /caller-supplied/.test(dr.from), JSON.stringify(callerOnly.derived));
  }
  const defaulted = await capsCase('caps-default', configWith({ testsAdded: tests0 }), null);
  if (defaulted) {
    assertEq('caps-default-review', defaulted.report.review.cap, 3);
    assertEq('caps-default-qa', defaulted.report.qa.cap, 3);
    const dr = defaulted.derived.find((x) => x.field === 'qa.cap');
    assertTrue('caps-default-derived-names-default', dr && /vendored default/.test(dr.from), JSON.stringify(defaulted.derived));
  }
  const partial = await capsCase('caps-partial', configWith({ testsAdded: tests0, reworkCap: { review: 7 } }), { qa: { cap: 8 } });
  if (partial) {
    assertEq('caps-partial-review-from-config', partial.report.review.cap, 7);
    assertEq('caps-partial-qa-from-caller', partial.report.qa.cap, 8);
  }
  // a role never dispatched keeps a null section and invents no cap
  currentConfig = configWith({ testsAdded: tests0, reworkCap: { review: 5, qa: 2 } });
  const tNone = await freshTask();
  mergeRequests = [{ iid: 390, state: 'merged', source_branch: tNone.branch }];
  const rNone = await reportFinalize.handler(Object.assign({ taskIid: tNone.iid }, ANSWERS));
  assertTrue('caps-never-dispatched-finalizes', rNone.isError === false, textOf(rNone));
  if (rNone.isError === false) {
    const out = jsonOf(rNone);
    assertTrue('caps-never-dispatched-sections-null', out.report.review === null && out.report.qa === null, JSON.stringify(out.report));
    assertTrue('caps-never-dispatched-no-cap-derived', !out.derived.some((x) => /\.cap$/.test(x.field)), JSON.stringify(out.derived));
  }

  // ===== 7. adoptionEntryText optional where adoption-notes is not applicable (MCPT-35, MCPT-34) =====
  // The release-plan config block is the signal release_plan reads; a stub config carrying it is enough.
  const closeConfigLib = require(path.join(toolsDir, 'lib', 'close-config.cjs'));
  const naPlan = { notApplicable: { 'adoption-notes': 'this project keeps no adoption-notes channel' } };
  const answersNoAdoption = { followUpsText: 'no follow-ups' };
  async function adoptionCase(config, args) {
    currentConfig = config;
    const t = await freshTask();
    mergeRequests = [{ iid: 700 + t.iid, state: 'merged', source_branch: t.branch }];
    mrDiffsByMr[700 + t.iid] = [];
    return reportFinalize.handler(Object.assign({ taskIid: t.iid }, args));
  }
  // 7a. config records the step, argument omitted -> finalizes and the report holds the fixed marker
  const na1 = await adoptionCase(configWith({ testsAdded: tests0, releasePlan: naPlan }), answersNoAdoption);
  assertTrue('adoption-na-omitted-finalizes', na1.isError === false, textOf(na1));
  if (na1.isError === false) {
    const stored = jsonOf(na1).report.adoptionEntryText;
    assertEq('adoption-na-omitted-stores-marker', stored, closeConfigLib.ADOPTION_NOT_APPLICABLE_MARKER);
    assertTrue('adoption-na-marker-is-a-nonempty-string', typeof stored === 'string' && stored.trim() !== '', String(stored));
  }
  // 7b. same config, argument given -> stored as given
  const na2 = await adoptionCase(configWith({ testsAdded: tests0, releasePlan: naPlan }), Object.assign({ adoptionEntryText: 'Consumers must set X.' }, answersNoAdoption));
  assertTrue('adoption-na-given-finalizes', na2.isError === false, textOf(na2));
  if (na2.isError === false) assertEq('adoption-na-given-stored-as-given', jsonOf(na2).report.adoptionEntryText, 'Consumers must set X.');
  // 7b2. only an ABSENT argument gets the marker: a supplied empty, whitespace or null value is still refused
  // (MCPT-35, MCPT-34), so the omitted-vs-empty boundary cannot silently widen.
  for (const [label, value] of [['empty-string', ''], ['whitespace', '   '], ['null', null]]) {
    const refusedSupplied = await adoptionCase(configWith({ testsAdded: tests0, releasePlan: naPlan }), Object.assign({ adoptionEntryText: value }, answersNoAdoption));
    assertTrue(
      'adoption-na-supplied-' + label + '-refused',
      refusedSupplied.isError === true && /adoption-entry/.test(textOf(refusedSupplied)),
      textOf(refusedSupplied),
    );
  }
  // 7c. config without the entry, argument omitted -> refused as before (MCPT-34)
  const withoutEntry = [
    ['no-release-plan', configWith({ testsAdded: tests0 })],
    ['other-step-only', configWith({ testsAdded: tests0, releasePlan: { notApplicable: { 'build-and-test': 'x' } } })],
  ];
  for (const [label, cfgx] of withoutEntry) {
    const refused = await adoptionCase(cfgx, answersNoAdoption);
    assertTrue(
      'adoption-omitted-without-config-entry-refused-' + label,
      refused.isError === true && /adoption-entry/.test(textOf(refused)) && /no adoption entry: <reason>/.test(textOf(refused)),
      textOf(refused),
    );
  }

  // ===== 3. tests_added derivation ===========================================
  async function testsCase(label, config, opts) {
    currentConfig = config;
    const t = await freshTask(opts && opts.noBranch ? null : undefined);
    const mrIid = 500 + t.iid;
    mergeRequests = [{ iid: mrIid, state: 'merged', source_branch: t.branch }];
    mrDiffsByMr[mrIid] = (opts && opts.diffs) || [];
    mrCommitsByMr[mrIid] = [{ id: 'c' }];
    const args = Object.assign({ taskIid: t.iid, mr: mrIid }, ANSWERS);
    if (opts && opts.fields) args.fields = opts.fields;
    const res = await reportFinalize.handler(args);
    return { res, t };
  }

  // fixed rule is authoritative over a caller's number
  const fx = await testsCase('tests-fixed', configWith({ testsAdded: { fixed: 0 } }), { fields: { code: { tests_added: 7 } } });
  assertTrue('tests-fixed-finalizes', fx.res.isError === false, textOf(fx.res));
  if (fx.res.isError === false) {
    const out = jsonOf(fx.res);
    assertEq('tests-fixed-value-is-config-not-caller', out.report.code.tests_added, 0);
    const d = out.derived.find((x) => x.field === 'code.tests_added');
    assertTrue('tests-fixed-derived-names-config', d && d.value === 0 && /config testsAdded\.fixed/.test(d.from), JSON.stringify(out.derived));
  }
  // a non-zero fixed value is written as given
  const fx5 = await testsCase('tests-fixed-5', configWith({ testsAdded: { fixed: 5 } }), {});
  assertTrue('tests-fixed-5', fx5.res.isError === false && jsonOf(fx5.res).report.code.tests_added === 5, textOf(fx5.res));

  // pattern rule counts only ADDED lines matching, in matching paths
  const rule = { pattern: '^\\s*it\\(', paths: '^tests/' };
  const diffs = [
    { old_path: 'tests/a.test.sh', new_path: 'tests/a.test.sh', diff: ADDED_TEST_DIFF },
    // same added lines in a path outside "paths" => not counted
    { old_path: 'src/b.js', new_path: 'src/b.js', diff: "@@ -0,0 +1 @@\n+it('not in tests dir', () => {})\n" },
    // a file header line that happens to match is never an added line
    { old_path: 'tests/c.test.sh', new_path: 'tests/c.test.sh', diff: "@@ -0,0 +1 @@\n+it('third', () => {})\n" },
  ];
  const pt = await testsCase('tests-pattern', configWith({ testsAdded: rule }), { diffs, fields: { code: { tests_added: 99 } } });
  assertTrue('tests-pattern-finalizes', pt.res.isError === false, textOf(pt.res));
  if (pt.res.isError === false) {
    const out = jsonOf(pt.res);
    assertEq('tests-pattern-counts-added-matching-lines-in-matching-paths', out.report.code.tests_added, 3);
    const d = out.derived.find((x) => x.field === 'code.tests_added');
    assertTrue('tests-pattern-derived-names-pattern', d && /config testsAdded\.pattern/.test(d.from) && d.from.includes('^\\\\s*it\\\\('), JSON.stringify(d));
  }
  // no "paths" => every file counts
  const pa = await testsCase('tests-pattern-all-paths', configWith({ testsAdded: { pattern: '^\\s*it\\(' } }), { diffs });
  assertTrue('tests-pattern-all-paths', pa.res.isError === false && jsonOf(pa.res).report.code.tests_added === 4, textOf(pa.res));
  // GitLab's diffs[].diff starts at the first hunk header and has no file header: an added line whose own text
  // starts with "++" (the diff line "+++i;") IS an added line; context and removed lines never count.
  const incrementDiff = [
    {
      old_path: 'src/loop.c',
      new_path: 'src/loop.c',
      diff: '@@ -1,3 +1,4 @@\n tests/context line\n-tests/removed line\n+++i; tests/inc\n+tests/added line\n+other added line\n',
    },
  ];
  const ph = await testsCase('tests-pattern-increment', configWith({ testsAdded: { pattern: 'tests/' } }), { diffs: incrementDiff });
  assertTrue('tests-pattern-plusplus-line-counted-removed-context-not', ph.res.isError === false && jsonOf(ph.res).report.code.tests_added === 2, textOf(ph.res));
  // zero matches is a real 0
  const pz = await testsCase('tests-pattern-zero', configWith({ testsAdded: rule }), { diffs: [{ old_path: 'tests/z.sh', new_path: 'tests/z.sh', diff: '@@ -1 +1 @@\n-it(\'gone\')\n+echo hi\n' }] });
  assertTrue('tests-pattern-zero', pz.res.isError === false && jsonOf(pz.res).report.code.tests_added === 0, textOf(pz.res));
  // a diff GitLab sent no body for cannot be counted => refused, never undercounted
  const po = await testsCase('tests-pattern-omitted', configWith({ testsAdded: rule }), { diffs: [{ old_path: 'tests/big.sh', new_path: 'tests/big.sh', diff: '', collapsed: true, too_large: false }] });
  assertTrue('tests-pattern-omitted-diff-refused', po.res.isError === true && /tests-added-unmeasurable/.test(textOf(po.res)) && /tests\/big\.sh/.test(textOf(po.res)), textOf(po.res));
  assertTrue('tests-pattern-omitted-report-still-draft', (await reportOf(po.t.iid)).draft === true, 'draft flipped');
  // an omitted body OUTSIDE the counted paths is irrelevant
  const pi = await testsCase('tests-pattern-omitted-elsewhere', configWith({ testsAdded: rule }), { diffs: [{ old_path: 'docs/big.md', new_path: 'docs/big.md', diff: '', collapsed: true }] });
  assertTrue('tests-pattern-omitted-outside-paths-ok', pi.res.isError === false && jsonOf(pi.res).report.code.tests_added === 0, textOf(pi.res));

  // undeclared: the caller's number is used, and nothing is listed as derived for it
  const caller = await testsCase('tests-undeclared-caller', configWith({}), { fields: { code: { tests_added: 3 } } });
  assertTrue('tests-undeclared-caller-value-used', caller.res.isError === false && jsonOf(caller.res).report.code.tests_added === 3, textOf(caller.res));
  if (caller.res.isError === false) {
    assertTrue('tests-undeclared-not-listed-as-derived', !jsonOf(caller.res).derived.some((x) => x.field === 'code.tests_added'), JSON.stringify(jsonOf(caller.res).derived));
  }
  // undeclared and no caller number: still the named refusal
  const missing = await testsCase('tests-undeclared-missing', configWith({}), {});
  assertTrue('tests-undeclared-missing-refused', missing.res.isError === true && /code-tests-added-required/.test(textOf(missing.res)), textOf(missing.res));
  assertTrue('tests-undeclared-missing-report-still-draft', (await reportOf(missing.t.iid)).draft === true, 'draft flipped');

  // a decision-only Task (mr: null, branch recorded) under a fixed rule: derived over the compare path
  currentConfig = configWith({ testsAdded: { fixed: 0 } });
  const tDec = await freshTask();
  compareDiffs = [];
  const rDec = await reportFinalize.handler(Object.assign({ taskIid: tDec.iid, mr: null, outcome: { value: 'no-change' } }, ANSWERS));
  assertTrue('tests-fixed-on-mr-less-path', rDec.isError === false && jsonOf(rDec).report.code.tests_added === 0, textOf(rDec));
  // ... and a pattern rule over the compare diffs of the mr-less path
  currentConfig = configWith({ testsAdded: { pattern: '^\\s*it\\(' } });
  const tDec2 = await freshTask();
  compareDiffs = [{ old_path: 'tests/a.test.sh', new_path: 'tests/a.test.sh', diff: ADDED_TEST_DIFF }];
  const rDec2 = await reportFinalize.handler(Object.assign({ taskIid: tDec2.iid, mr: null }, ANSWERS));
  // the mr-less path reads /repository/compare; its diffs[] are counted by the same rule
  assertTrue('tests-pattern-on-mr-less-path', rDec2.isError === false && jsonOf(rDec2).report.code.tests_added === 2, textOf(rDec2));
  compareDiffs = [];

  // ===== 4. nextSteps ========================================================
  currentConfig = configWith({ testsAdded: tests0 });
  const tN = await freshTask();
  mergeRequests = [{ iid: 610, state: 'merged', source_branch: tN.branch }];
  const rN = await reportFinalize.handler(Object.assign({ taskIid: tN.iid }, ANSWERS));
  assertTrue('next-finalizes', rN.isError === false, textOf(rN));
  if (rN.isError === false) {
    assertEq('next-steps-no-config', jsonOf(rN).nextSteps, ['Close the Task: item_close {"iid": ' + tN.iid + '}']);
  }
  currentConfig = configWith({ testsAdded: tests0, closeSteps: { afterFinalize: ['Rebuild the dashboard: sh scripts/rebuild.sh'], afterClose: ['unused here'] } });
  const tN2 = await freshTask();
  mergeRequests = [{ iid: 611, state: 'merged', source_branch: tN2.branch }];
  const rN2 = await reportFinalize.handler(Object.assign({ taskIid: tN2.iid }, ANSWERS));
  if (rN2.isError === false) {
    assertEq('next-steps-with-declared-step', jsonOf(rN2).nextSteps, ['Close the Task: item_close {"iid": ' + tN2.iid + '}', 'Rebuild the dashboard: sh scripts/rebuild.sh']);
  } else {
    fail('next-steps-with-declared-step', textOf(rN2));
  }

  // the "fields" argument itself stays accepted (backward compatibility) and an empty one is still refused
  currentConfig = configWith({ testsAdded: tests0 });
  const tF = await freshTask();
  mergeRequests = [{ iid: 620, state: 'merged', source_branch: tF.branch }];
  const rF = await reportFinalize.handler(Object.assign({ taskIid: tF.iid, fields: {} }, ANSWERS));
  assertTrue('supplied-empty-fields-still-refused', rF.isError === true && /mined-fields-empty/.test(textOf(rF)), textOf(rF));
  const rF2 = await reportFinalize.handler(Object.assign({ taskIid: tF.iid, fields: 'none' }, ANSWERS));
  assertTrue('supplied-none-fields-still-refused', rF2.isError === true && /mined-fields-none-removed/.test(textOf(rF2)), textOf(rF2));

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: report_finalize derivations (agent-core Task #702) -- mr from the recorded branch (one / merged-among-several / ' +
      'ambiguous / none / no branch refused, explicit wins), review.cap/qa.cap from reworkCap (config authoritative, caller, vendored ' +
      '3, never-dispatched stays null), code.tests_added from testsAdded (fixed / pattern over added lines + paths / omitted diff ' +
      'refused / undeclared falls back to the caller and the named refusal), derived + nextSteps in the result, the two judgment ' +
      'rules pinned in the parameter descriptions, refusals saying what to write\n',
  );
}

main().catch((e) => {
  server.close();
  if (failures.length) process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
