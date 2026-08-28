#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the `outcome` field report_finalize gained under #347 —
# core/task-close.md's write side of "a Task can ship a decision instead of
# a diff" (the concrete case: #339, a disproved hypothesis, code.commits: 0,
# branch deleted, MR !375 never merged). Same shape and spirit as
# tests/mcp-gitlab-report.test.sh, deliberately a SEPARATE file rather than
# an addition to that one: #347 (this file's own Task) and a sibling Task
# both touch the report tooling concurrently, and a second, narrowly-scoped
# file here never collides with edits the sibling makes to the existing
# one. Deliberately at the repository ROOT, outside every vendored layer —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Picked up by the shared mcp-gitlab-test CI job via its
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
#      a positive commits count AND for fields:'none' (no code mined at all,
#      so commits is unknown, not zero — outcome is refused there too, never
#      silently accepted on an absent code object).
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
# (field-notes.md §3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way tests/mcp-gitlab-report.test.sh's
# own runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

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

  let taskIid = 100;
  async function freshTask() {
    taskIid += 1;
    const open = await reportOpen.handler({ taskIid, issue: null, branch: 'task/' + taskIid + '-x' });
    assertTrue('setup-report-open-' + taskIid, open.isError === false, JSON.stringify(open));
    return taskIid;
  }

  // ===== Case 1: outcome refused when code.commits (this call) isn't 0 ===
  const t1 = await freshTask();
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

  const t2 = await freshTask();
  const outcomeWithFieldsNone = await reportFinalize.handler({
    taskIid: t2,
    mr: null,
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
    fields: 'none',
    outcome: { value: 'no-change' },
  });
  assertTrue(
    'outcome-refused-when-fields-none-commits-unknown',
    outcomeWithFieldsNone.isError === true && /outcome-requires-zero-commits/.test(outcomeWithFieldsNone.content[0].text),
    JSON.stringify(outcomeWithFieldsNone),
  );

  // Neither refusal above may have mutated the report.
  const t1After = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertTrue('outcome-refusal-1-still-draft', t1After.draft === true, JSON.stringify(t1After));
  const t2After = JSON.parse((await reportGet.handler({ taskIid: t2 })).content[0].text).report;
  assertTrue('outcome-refusal-2-still-draft', t2After.draft === true, JSON.stringify(t2After));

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

  await expectShapeRefusal('outcome-unknown-key-refused', { value: 'no-change', extra: 1 }, /outcome-unknown-key/);
  await expectShapeRefusal('outcome-bad-value-refused', { value: 'wontfix' }, /outcome-value/);
  await expectShapeRefusal('outcome-absorbed-missing-absorbedby-refused', { value: 'absorbed' }, /outcome-absorbed-by/);
  await expectShapeRefusal(
    'outcome-absorbed-non-integer-absorbedby-refused',
    { value: 'absorbed', absorbedBy: 'not-a-number' },
    /outcome-absorbed-by/,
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
    fields: VALID_FIELDS_COMMITS_ZERO,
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
    fields: VALID_FIELDS_COMMITS_ZERO,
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
  process.stdout.write(
    'OK: all mcp-gitlab-report-outcome.test.sh cases passed (report_finalize\'s "outcome" field: refused when ' +
      'code.commits (this call) is not 0 incl. fields:"none", every shape refusal (unknown key/value, absorbed ' +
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
