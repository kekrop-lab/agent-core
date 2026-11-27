#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the `outcome` field report_finalize gained under #347 —
# REP-SCHEMA-15 and REP-SCHEMA-16's write side of "a Task can ship a decision instead of
# a diff" (the concrete case: #339, a disproved hypothesis, code.commits: 0,
# branch deleted, MR !375 never merged). Same shape and spirit as
# tests/mcp-gitlab-report.test.sh, deliberately a SEPARATE file rather than
# an addition to that one: #347 (this file's own Task) and a sibling Task
# both touch the report tooling concurrently, and a second, narrowly-scoped
# file here never collides with edits the sibling makes to the existing
# one. Deliberately at the repository ROOT, outside every vendored layer —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module (the same recipe
# tests/mcp-gitlab-report.test.sh already uses), and a throwaway PAT file
# written into a scratch directory.
#
# Scenarios:
#   1. report_finalize refuses "outcome" when this same call's code.commits
#      is not 0 (rule: "populated only when code.commits == 0") — proven for
#      a positive MINED commits count (Task #477: code.commits is always
#      mined now, never taken from the caller's own "fields", and never
#      "unknown" any more either — a branch always exists per report_open's
#      own required argument, so mining always produces a real integer;
#      fields:"none" used to be this case's OTHER proof, of an "unknown,
#      not zero" commits count, and no longer exists at all since Task #478).
#   2. report_finalize refuses outcome carrying an unrecognized key, an
#      unrecognized "value", "absorbed" with no (or a non-integer)
#      absorbedBy, and "no-change" carrying a stray absorbedBy.
#   3. Every refusal above leaves the report untouched (still draft, mr
#      unset) — the same "nothing mutated on refusal" discipline every
#      other oracle in this family already proves.
#   4. report_finalize ACCEPTS outcome: {value:"no-change"} when this call's
#      code.commits is 0 (#339's own real shape), round-tripped byte-for-
#      byte via report_get.
#   5. report_finalize ACCEPTS outcome: {value:"absorbed", absorbedBy:<iid>}
#      when code.commits is 0, round-tripped via report_get. (Whether the
#      named iid actually merged in some release range is NOT this tool's
#      job — that is tooling/milestone-reconcile-outcome.cjs's own rule 4,
#      covered by tests/milestone-reconcile-outcome.test.sh instead.)
#   6. outcome omitted entirely (the ordinary case, commits > 0) persists as
#      outcome: null — backward-compatible with every report finalized
#      before this field existed.
#
# Usage: sh tests/mcp-gitlab-report-outcome.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-outcome-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way tests/mcp-gitlab-report.test.sh's
# own runner already is).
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-report-outcome-1234567890\n', 'utf8');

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
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const reportOpen = loadTool('report-open.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
const reportGet = loadTool('report-get.cjs');

// ---- stub GitLab server: one project, notes keyed per Task iid, in memory
let notesByTask = {};
let nextId = 1;

function notesFor(taskIid) {
  if (!notesByTask[taskIid]) notesByTask[taskIid] = [];
  return notesByTask[taskIid];
}
function findNote(id) {
  for (const taskIid of Object.keys(notesByTask)) {
    const found = notesByTask[taskIid].find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}

// Task #477: report_finalize now mines route/timing/review/qa/pipelines/code
// itself, directly from GitLab -- this stub must therefore also answer
// resource_label_events, MR discussions, the pipelines list + per-id
// detail, the MR/project resource (target_branch/default_branch), and
// repository/compare. Every default below is EMPTY/ZERO -- the mechanically
// correct mined answer for a synthetic fixture task this stub genuinely
// never gave any label/discussion/pipeline/commit history, never a
// silently wrong non-zero guess. A case that needs a real mined value
// registers an override in one of these maps -- keyed by task iid / mr iid
// / branch (or a "from|to" compare pair) -- before calling
// reportFinalize.handler.
let labelEventsByTask = {};
let discussionsByMr = {};
let pipelinesByBranch = {};
let pipelineDetailById = {};
let mrResourceByIid = {};
let compareOverrideByKey = {}; // `${from}|${to}` -> {commits, diffs} -- mr-less `code` fallback only (Task #526)
// Task #487 rework r1: `${from}|${to}` -> true means "the stub answers this
// exact compare pair with a 404" -- simulates the deleted/nonexistent ref
// that produced this Task, so a case can prove report_finalize's real
// end-to-end response to an unreadable diff, not only mineReportFields's own
// thrown Error caught directly in a test's try/catch. Only reachable via the
// mr-less fallback path since Task #526 (see mr404Diffs below for the
// MR-backed equivalent).
let lastCompareAnswer = null; // Task #1168: the last GET /repository/compare answer, mirrored by the tree stub
let compare404Keys = {};
// Task #526: the MR-backed `code` path's own two endpoints, replacing the
// diff_refs-based `repository/compare` call #487 introduced -- mr iid ->
// diffs[]/commit objects. mr404Diffs (mr iid -> true) is compare404Keys's
// own MR-backed equivalent: simulates a 404 from GET .../diffs itself.
let mrDiffsByMr = {};
let mrCommitsByMr = {};
let mr404Diffs = {};
let issueStateByTask = {}; // Task #478 -- {state, closed_at} override per task iid
const DEFAULT_BRANCH = 'master';
// #486 rework r1: route/timing must never mine null on a finalized report
// any more -- see tests/mcp-gitlab-report.test.sh's identical constant for
// the full reasoning.
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const notesBaseMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/notes(?:/(\\d+))?$'));

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    // Task #477 mining endpoints (see STATE_BLOCK comment above for the
    // empty/zero-default rationale).
    const labelEventsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (labelEventsMatch && req.method === 'GET') {
      send(200, labelEventsByTask[labelEventsMatch[1]] || DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/pipelines' && req.method === 'GET') {
      const ref = url.searchParams.get('ref');
      send(200, pipelinesByBranch[ref] || [], { 'X-Next-Page': '' });
      return;
    }
    const pipelineDetailMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/pipelines/(\\d+)$'));
    if (pipelineDetailMatch && req.method === 'GET') {
      const detail = pipelineDetailById[pipelineDetailMatch[1]] || { status: 'success', duration: 0 };
      send(200, Object.assign({ id: Number(pipelineDetailMatch[1]) }, detail));
      return;
    }
    const mrDiscussionsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/discussions$'));
    if (mrDiscussionsMatch && req.method === 'GET') {
      send(200, discussionsByMr[mrDiscussionsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    // Task #526: the MR-backed `code` path's own two endpoints.
    const mrDiffsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/diffs$'));
    if (mrDiffsMatch && req.method === 'GET') {
      if (mr404Diffs[mrDiffsMatch[1]]) {
        send(404, { message: 'not found in stub (simulated deleted/nonexistent MR diff)' });
        return;
      }
      send(200, mrDiffsByMr[mrDiffsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrCommitsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/commits$'));
    if (mrCommitsMatch && req.method === 'GET') {
      send(200, mrCommitsByMr[mrCommitsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrResourceMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)$'));
    if (mrResourceMatch && req.method === 'GET') {
      // Task #487 introduced this route for code mining's own `diff_refs`
      // read; Task #526 moved the MR-backed `code` path onto
      // `mrDiffsMatch`/`mrCommitsMatch` above instead, so this resource is
      // no longer read by mining at all. Left wired (harmless, generic
      // default below) in case some OTHER tool exercised in this same file
      // reads the plain MR resource.
      send(
        200,
        mrResourceByIid[mrResourceMatch[1]] || {
          // Task #1168: mining reads this resource again; changes_count must equal the diffs the stub serves.
          sha: 'generic-head-sha',
          changes_count: String((mrDiffsByMr[mrResourceMatch[1]] || []).length),
          target_branch: DEFAULT_BRANCH,
          diff_refs: { base_sha: DEFAULT_BRANCH, head_sha: 'generic-head-sha' },
        },
      );
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID && req.method === 'GET') {
      send(200, { default_branch: DEFAULT_BRANCH });
      return;
    }
    // Task #1168: the mr-less path reads the changed paths from the trees of the merge base and the branch head. The base
    // is empty and the head holds exactly the paths of the last compare answer, so every changed path was served.
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/merge_base' && req.method === 'GET') {
      send(200, { id: 'stub-base-sha' });
      return;
    }
    if (pathname.startsWith('/api/v4/projects/' + PROJECT_ID + '/repository/commits/') && req.method === 'GET') {
      send(200, { id: 'stub-head-sha' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/tree' && req.method === 'GET') {
      const rows = url.searchParams.get('ref') === 'stub-head-sha'
        ? ((lastCompareAnswer && lastCompareAnswer.diffs) || []).map((d) => ({ id: 'h-' + d.new_path, name: d.new_path, type: 'blob', path: d.new_path, mode: '100644' }))
        : [];
      send(200, rows);
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && req.method === 'GET') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      if (compare404Keys[from + '|' + to]) {
        send(404, { message: 'not found in stub (simulated deleted/nonexistent ref)' });
        return;
      }
      const cmp = compareOverrideByKey[from + '|' + to] || { commits: [], diffs: [] };
      lastCompareAnswer = cmp;
      send(200, cmp);
      return;
    }
    // Task #478 mining endpoint: report_finalize now reads the item's own
    // state/closed_at unconditionally, to resolve timing.closed. Default
    // open/unclosed -- the mechanically correct answer for a synthetic
    // fixture task this stub genuinely never closed.
    const issueStateMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)$'));
    if (issueStateMatch && req.method === 'GET') {
      send(200, issueStateByTask[issueStateMatch[1]] || { state: 'opened', closed_at: null });
      return;
    }

    if (!notesBaseMatch) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const taskIid = notesBaseMatch[1];
    const notes = notesFor(taskIid);

    if (!notesBaseMatch[2]) {
      if (req.method === 'GET') {
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      if (req.method === 'POST') {
        const note = {
          id: nextId++,
          body: parsedBody.body,
          author: { username: 'teststub-architect' },
          created_at: new Date().toISOString(),
        };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const noteId = Number(notesBaseMatch[2]);
      const note = findNote(noteId);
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

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

// Task #477: report_finalize now MINES code.commits itself (a real
// repository/compare) rather than trusting these values — passed below only
// to keep exercising fieldsCheck's own well-shaped-object validation; a
// case that actually needs a positive mined commit count registers a
// compareOverrideByKey entry instead (see Case 1 below).
const VALID_FIELDS_COMMITS_ZERO = {
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
};
const VALID_FIELDS_COMMITS_POSITIVE = {
  code: { commits: 2, files_changed: 3, loc_added: 10, loc_removed: 1, modules: ['tooling'], tests_added: 1 },
};

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // Task #540: point report_finalize's own token-split resolution at a
  // directory that never exists, so it never scans this machine's real
  // "~/.claude/projects" transcript history — this file's own fixtures
  // never intend to exercise that (tools/lib/token-split-resolve.cjs's own
  // MCP_GITLAB_CLAUDE_PROJECTS_DIR override).
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  let taskIid = 100;
  async function freshTask() {
    taskIid += 1;
    const open = await reportOpen.handler({ taskIid, issue: null, branch: 'task/' + taskIid + '-x' });
    assertTrue('setup-report-open-' + taskIid, open.isError === false, JSON.stringify(open));
    return taskIid;
  }

  // ===== Case 1: outcome refused when code.commits (this call) isn't 0 ===
  // Task #477: code.commits is now MINED (a real repository/compare), never
  // taken from the caller's own "fields" argument — this override makes the
  // mined result genuinely positive, the same fact VALID_FIELDS_COMMITS_POSITIVE
  // used to assert by pass-through alone.
  const t1 = await freshTask();
  // Task #526 (superseding #487): mining now reads MR 7's OWN
  // /diffs+/commits, never `repository/compare` at all.
  // 5 commits mined -- deliberately NOT the 2 VALID_FIELDS_COMMITS_POSITIVE
  // itself declares below, so the refusal this proves is driven by the
  // MINED count, never a value merely copied through from the caller.
  mrCommitsByMr[7] = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }, { id: 'c5' }];
  mrDiffsByMr[7] = [{ old_path: 'a.txt', new_path: 'a.txt', diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n' }];
  const outcomeWithPositiveCommits = await reportFinalize.handler({
    taskIid: t1,
    mr: 7,
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
    fields: VALID_FIELDS_COMMITS_POSITIVE,
    outcome: { value: 'no-change' },
  });
  assertTrue(
    'outcome-refused-when-commits-positive',
    outcomeWithPositiveCommits.isError === true && /outcome-requires-zero-commits/.test(outcomeWithPositiveCommits.content[0].text),
    JSON.stringify(outcomeWithPositiveCommits),
  );

  // (#478) There is no longer a "fields: 'none' -> commits unknown, not
  // zero" second proof of the SAME refusal: code.commits is now mined
  // unconditionally and never comes back null for a real report (a branch
  // always exists, per report_open's own required argument). Task #487
  // withdraws what used to stand here about a deleted/nonexistent branch's
  // compare mining as an honest zero — that WAS the defect (a 404 could not
  // be told apart from a genuinely empty diff); the deleted-branch case now
  // mines the real diff off the MR's own /diffs+/commits instead (Task
  // #526), or refuses and names the failure when it genuinely cannot be
  // read — see
  // tests/mcp-gitlab-report-mining.test.sh's own orchestrator cases for all
  // three outcomes. `fields: "none"` itself is refused outright now
  // (tests/mcp-gitlab-report.test.sh's own "fields-none-sentinel-now-refused"
  // case) — a different rule than this file's own "outcome-requires-zero-
  // commits", never overlapping with it.

  // The refusal above may not have mutated the report.
  const t1After = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertTrue('outcome-refusal-1-still-draft', t1After.draft === true, JSON.stringify(t1After));

  // ===== Case 1b (Task #487 rework r1, updated by #526): an unreadable
  // diff -- a 404 from the MR's own /diffs endpoint, the exact
  // deleted/nonexistent-ref scenario that produced Task #487 -- reaches the
  // CALLER of the real report_finalize tool as a normal {isError:true} tool
  // result, never as an escaped exception/transport error. tests/mcp-gitlab-
  // report-mining.test.sh's own orchestrator cases prove mineReportFields
  // itself throws a named Error; this case proves what report_finalize.handler
  // (the actual tool the Architect calls) hands back for the same condition,
  // which that other file's own fake-client cases, catching the raw throw
  // directly in the test's try/catch, never routed through at all.
  const tUnreadable = await freshTask();
  mr404Diffs[8] = true;
  const finalizeUnreadable = await reportFinalize.handler({
    taskIid: tUnreadable,
    mr: 8,
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
    fields: VALID_FIELDS_COMMITS_ZERO,
  });
  assertTrue(
    'finalize-unreadable-diff-refused-as-ordinary-tool-result',
    finalizeUnreadable.isError === true && /code-diff-unreadable/.test(finalizeUnreadable.content[0].text),
    JSON.stringify(finalizeUnreadable),
  );
  // The refusal must not have mutated the report either -- same discipline
  // as every other refusal in this file.
  const tUnreadableAfter = JSON.parse((await reportGet.handler({ taskIid: tUnreadable })).content[0].text).report;
  assertTrue('finalize-unreadable-diff-still-draft', tUnreadableAfter.draft === true, JSON.stringify(tUnreadableAfter));
  assertTrue('finalize-unreadable-diff-mr-unset', tUnreadableAfter.mr == null, JSON.stringify(tUnreadableAfter));

  // ===== Case 2: outcome shape refusals (commits IS 0 for every one of
  // these, so only the shape itself is under test) ========================
  async function expectShapeRefusal(label, outcome, pattern) {
    const t = await freshTask();
    const res = await reportFinalize.handler({
      taskIid: t,
      mr: null,
      adoptionEntryText: 'no adoption entry: test',
      followUpsText: 'no follow-ups',
      fields: VALID_FIELDS_COMMITS_ZERO,
      outcome,
    });
    assertTrue(label, res.isError === true && pattern.test(res.content[0].text), JSON.stringify(res));
  }

  // #486: the shape half (unknown key / bad enum value / wrong absorbedBy
  // type) is now validated GENERICALLY against the shipped schema's own
  // "outcome" property (report-schema.cjs's OUTCOME_SCHEMA) rather than a
  // hand-written mirror, so these three now refuse under the single generic
  // "outcome-type" rule name — the field path and message still name exactly
  // what was wrong. Only the two business rules the schema dialect cannot
  // express (absorbedBy required/forbidden depending on "value") keep their
  // own dedicated rule names, unchanged below.
  await expectShapeRefusal('outcome-unknown-key-refused', { value: 'no-change', extra: 1 }, /outcome-type/);
  await expectShapeRefusal('outcome-bad-value-refused', { value: 'wontfix' }, /outcome-type/);
  await expectShapeRefusal('outcome-absorbed-missing-absorbedby-refused', { value: 'absorbed' }, /outcome-absorbed-by/);
  await expectShapeRefusal(
    'outcome-absorbed-non-integer-absorbedby-refused',
    { value: 'absorbed', absorbedBy: 'not-a-number' },
    /outcome-type/,
  );
  await expectShapeRefusal(
    'outcome-no-change-stray-absorbedby-refused',
    { value: 'no-change', absorbedBy: 42 },
    /outcome-absorbed-by-stray/,
  );

  // ===== Case 4: no-change accepted when commits is 0, round-tripped =====
  const t339 = await freshTask();
  const finalize339 = await reportFinalize.handler({
    taskIid: t339,
    mr: 375,
    adoptionEntryText: 'no adoption entry: hypothesis disproved, no code needed',
    followUpsText: 'no follow-ups',
    // Deliberately NONZERO -- see the comment above this Case 4/5 pair for
    // why: outcome's own acceptance here must come from the MINED 0, never
    // from this caller-declared value.
    fields: VALID_FIELDS_COMMITS_POSITIVE,
    outcome: { value: 'no-change' },
  });
  assertTrue('finalize-no-change-ok', finalize339.isError === false, JSON.stringify(finalize339));
  const report339 = JSON.parse((await reportGet.handler({ taskIid: t339 })).content[0].text).report;
  assertTrue('report-339-draft-false', report339.draft === false, JSON.stringify(report339));
  assertEq('report-339-outcome-round-trip', JSON.stringify(report339.outcome), JSON.stringify({ value: 'no-change' }));

  // ===== Case 5: absorbed accepted when commits is 0, round-tripped ======
  const tAbsorbed = await freshTask();
  const finalizeAbsorbed = await reportFinalize.handler({
    taskIid: tAbsorbed,
    mr: null,
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
    // Deliberately NONZERO -- same reasoning as Case 4 just above.
    fields: VALID_FIELDS_COMMITS_POSITIVE,
    outcome: { value: 'absorbed', absorbedBy: 12345 },
  });
  assertTrue('finalize-absorbed-ok', finalizeAbsorbed.isError === false, JSON.stringify(finalizeAbsorbed));
  const reportAbsorbed = JSON.parse((await reportGet.handler({ taskIid: tAbsorbed })).content[0].text).report;
  assertEq(
    'report-absorbed-round-trip',
    JSON.stringify(reportAbsorbed.outcome),
    JSON.stringify({ value: 'absorbed', absorbedBy: 12345 }),
  );

  // ===== Case 6: outcome omitted entirely -> persists as null ============
  const tOmitted = await freshTask();
  const finalizeOmitted = await reportFinalize.handler({
    taskIid: tOmitted,
    mr: 9,
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
    fields: VALID_FIELDS_COMMITS_POSITIVE,
    // "outcome" deliberately omitted — the ordinary case, every report
    // finalized before this field existed did exactly this.
  });
  assertTrue('finalize-outcome-omitted-ok', finalizeOmitted.isError === false, JSON.stringify(finalizeOmitted));
  const reportOmitted = JSON.parse((await reportGet.handler({ taskIid: tOmitted })).content[0].text).report;
  assertTrue('report-outcome-omitted-is-null', reportOmitted.outcome === null, JSON.stringify(reportOmitted));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report-outcome.test.sh cases passed (report_finalize\'s "outcome" field: refused when ' +
      '(mined) code.commits (this call) is not 0, every shape refusal (unknown key/value, absorbed ' +
      'missing/non-integer absorbedBy, no-change carrying a stray absorbedBy), no mutation on any refusal, ' +
      '"no-change" and "absorbed" both accepted and round-tripped when commits is 0 (incl. #339\'s own real ' +
      'shape), and an omitted outcome persisting as null for backward compatibility)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
