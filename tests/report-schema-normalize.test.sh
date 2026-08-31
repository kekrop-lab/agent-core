#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/report-schema-normalize.cjs — the sweep
# that deletes keys a finalized kekrop-task-report/1 execution-report note
# carries that its own schema level does not define, and its read-only
# `--check` drift detector. Same shape and spirit as
# tests/backfill-dispatch-tokens.test.sh/tests/mine-dispatch-tokens.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — consumers vendor the tool, never this repository's
# test of it; nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/report-schema-normalize.cjs, and the REAL vendored schema at
# tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json (never a
# hand-rolled mini schema for the pruneUnknownKeys() cases — the real schema
# is small enough to exercise directly, and doing so also catches a schema
# change this tool has not kept up with).
#
# The end-to-end cases below use a plain http.createServer() fixture
# standing in for the GitLab REST surface the tool actually calls (the
# Tasks list, a Task's notes list, and a single note GET/PUT) — the same
# idiom tests/mcp-gitlab-*.test.sh and
# tests/backfill-dispatch-windows-transport.test.sh already use for a
# script with no real GitLab to talk to. The fake server and the tool
# under test run in TWO SEPARATE processes (the fixture inside this file's
# own Node runner, the tool spawned as a child) — no
# spawnSync-vs-shared-event-loop deadlock risk the way a single-process
# harness would have, since there is only one event loop per process here.
#
# Self-contained: no token beyond a fake `GITLAB_TOKEN` env var the fake
# server never actually checks, no network beyond 127.0.0.1, no real GitLab
# API call, no `git` dependency (the tool's own `git rev-parse` credential
# fallback is never reached — GITLAB_TOKEN is always set for these cases).
#
# Usage: sh tests/report-schema-normalize.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET="$REPO_ROOT/tooling/report-schema-normalize.cjs"
SCHEMA_FILE="$REPO_ROOT/tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json"

[ -f "$TARGET" ] || { echo "ERROR: target script not found at $TARGET" >&2; exit 1; }
[ -f "$SCHEMA_FILE" ] || { echo "ERROR: report schema not found at $SCHEMA_FILE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/report-schema-normalize-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (field-notes.md §3's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way tests/backfill-dispatch-windows-transport.test.sh's own runner
# is). TARGET_PATH/SCHEMA_PATH are handed in via environment variables
# instead.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const TARGET = process.env.TARGET_PATH;
const SCHEMA_FILE = process.env.SCHEMA_PATH;
const WORK_DIR = process.env.WORK_DIR;

const mod = require(TARGET);
const { pruneUnknownKeys, loadSchema, deepEqual, hostOf, normalizeLF, extractJsonFence, classifyReportNote } = mod;

let failCount = 0;
function fail(label, detail) {
  failCount += 1;
  console.log('FAIL [' + label + ']: ' + detail);
}
function pass(label) {
  console.log('PASS ' + label);
}
function checkEq(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected);
    pass(label);
  } catch (e) {
    fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}
function checkOk(label, cond, detail) {
  if (cond) pass(label);
  else fail(label, detail || 'condition was false');
}

function noteBody(jsonObj, { crlf = false, prose = 'Some human-readable summary.' } = {}) {
  const jsonText = JSON.stringify(jsonObj, null, 2);
  let body = `${prose}\n\n\`\`\`json\n${jsonText}\n\`\`\`\n`;
  if (crlf) body = body.replace(/\n/g, '\r\n');
  return body;
}

// -----------------------------------------------------------------------
// Pure-function cases.
// -----------------------------------------------------------------------

(function pureFunctionCases() {
  const fence = extractJsonFence('prose\n\n```json\n{"a":1}\n```\nmore prose');
  checkOk('extractJsonFence: finds a well-formed fence', Boolean(fence) && fence.jsonText === '{"a":1}');

  checkOk('extractJsonFence: null when there is no fence at all', extractJsonFence('just prose, no fence') === null);

  checkEq('normalizeLF: collapses CRLF and bare CR to LF', normalizeLF('a\r\nb\rc\nd'), 'a\nb\nc\nd');

  checkEq('deepEqual: structural equality regardless of key order', deepEqual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
  checkEq('deepEqual: unequal values differ', deepEqual({ a: 1 }, { a: 2 }), false);

  checkEq(
    'hostOf: normalizes to scheme+host, strips userinfo/path/query',
    hostOf('http://user:pass@gitlab.example.com:8929/some/path?x=1'),
    'http://gitlab.example.com:8929',
  );
  checkEq('hostOf: null for a non-URL string', hostOf('not a url'), null);

  // pruneUnknownKeys against the REAL vendored schema, not a hand-rolled
  // mini schema — a stray top-level object and a stray key nested inside a
  // dispatches[] entry must both be removed, everything else untouched.
  const schema = loadSchema(SCHEMA_FILE);
  const data = {
    schema: 'kekrop-task-report/1',
    draft: false,
    task: 1,
    mr: null,
    gate: { stray: true },
    dispatches: [{ role: 'coder', kind: 'initial', model: { family: 'anthropic', id: 'x' }, note: 'stray prose' }],
  };
  const ctx = { removed: [], anomalies: [] };
  const pruned = pruneUnknownKeys(schema, data, '', ctx);
  checkEq(
    'pruneUnknownKeys (real schema): strips a stray top-level key and a stray nested key',
    { pruned, removedPaths: ctx.removed.map((r) => r.path).sort() },
    {
      pruned: {
        schema: 'kekrop-task-report/1',
        draft: false,
        task: 1,
        mr: null,
        dispatches: [{ role: 'coder', kind: 'initial', model: { family: 'anthropic', id: 'x' } }],
      },
      removedPaths: ['dispatches[0].note', 'gate'],
    },
  );

  // classifyReportNote — evidence-based, never parse-success-based.
  checkEq(
    'classifyReportNote: a well-formed finalized report note matches',
    classifyReportNote({ body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 1 }) }),
    { match: true },
  );
  checkEq(
    'classifyReportNote: no report note at all is an ordinary silent non-match',
    classifyReportNote({ body: 'Just an ordinary chat comment, no fence anywhere.' }),
    { match: false },
  );
  {
    const full = JSON.stringify({ schema: 'kekrop-task-report/1', draft: false, task: 42, dispatches: [] }, null, 2);
    const truncated = full.slice(0, full.indexOf('"dispatches"'));
    const body = `Summary text.\n\n\`\`\`json\n${truncated}\n\`\`\`\n`;
    const result = classifyReportNote({ body });
    checkOk(
      'classifyReportNote: schema marker present but JSON truncated is "unparseable", never a silent non-match',
      result.match === 'unparseable' && typeof result.error === 'string' && result.error.length > 0,
      'got ' + JSON.stringify(result),
    );
  }
})();

// -----------------------------------------------------------------------
// CLI usage/help cases — no network needed.
// -----------------------------------------------------------------------

function runCli(args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TARGET, ...args], {
      env: { ...process.env, GITLAB_TOKEN: 'fake-token-not-checked' },
      ...opts,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

// -----------------------------------------------------------------------
// End-to-end fixture: a plain http.createServer() standing in for the
// GitLab REST surface this tool actually calls.
// -----------------------------------------------------------------------

const PROJECT = 'kekrop-lab/fake-project';

function startFakeGitlab() {
  const state = { tasks: [], notesByTask: new Map(), putCount: 0 }; // iid -> [{id, body}]

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, bodyObj) => {
      const text = JSON.stringify(bodyObj);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
    };

    const encodedProject = encodeURIComponent(PROJECT);
    const issuesListPrefix = `/api/v4/projects/${encodedProject}/issues`;
    const noteRe = new RegExp(`^/api/v4/projects/${encodedProject}/issues/(\\d+)/notes(?:/(\\d+))?$`);

    if (req.method === 'GET' && url.pathname === issuesListPrefix) {
      send(200, state.tasks);
      return;
    }
    const m = noteRe.exec(url.pathname);
    if (m) {
      const iid = Number(m[1]);
      const noteId = m[2] ? Number(m[2]) : null;
      const notes = state.notesByTask.get(iid) || [];
      if (req.method === 'GET' && noteId === null) {
        send(200, notes);
        return;
      }
      if (noteId !== null) {
        const idx = notes.findIndex((n) => n.id === noteId);
        if (req.method === 'GET') {
          if (idx === -1) send(404, { message: 'note not found' });
          else send(200, notes[idx]);
          return;
        }
        if (req.method === 'PUT') {
          state.putCount += 1;
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (idx === -1) {
              send(404, { message: 'note not found' });
              return;
            }
            notes[idx] = { ...notes[idx], body: payload.body };
            send(200, notes[idx]);
          });
          return;
        }
      }
    }
    send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, state, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

async function main() {
  // --help: exit 2, and the usage block carries no incident narrative and
  // no project-specific fact (the exact portability requirement this
  // Task's lift is graded on).
  {
    const result = await runCli(['--help']);
    checkEq('--help: exits 2', result.status, 2);
    const block = result.stderr;
    checkOk('--help: mentions --check', /--check/.test(block));
    checkOk(
      '--help: carries no incident narrative (no Task/report numbers, no "this project")',
      !/#295|report #266|this project/i.test(block),
      block.slice(0, 400),
    );
  }

  // Missing --host/--project: usage error, exit 2.
  {
    const result = await runCli([]);
    checkEq('missing --host/--project: exits 2', result.status, 2);
  }

  // --check combined with --write: refused outright, naming the conflict.
  {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--check', '--write']);
    checkEq('--check + --write: exits 2 (usage error)', result.status, 2);
    checkOk(
      '--check + --write: error names the conflict',
      /mutually exclusive/i.test(result.stderr) && /--check/.test(result.stderr) && /--write/.test(result.stderr),
      result.stderr,
    );
  }

  // --- End-to-end, against the fake GitLab fixture. ---

  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 1 }];
      fake.state.notesByTask.set(1, [{ id: 100, body: 'Just an ordinary discussion comment, no report here.' }]);
      const logFile = path.join(WORK_DIR, 'log-no-report.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--log', logFile]);
      checkEq('e2e: a Task with no report note is a silent skip (exit 0)', result.status, 0);
      checkOk('e2e: reports_seen=0 reported', /reports_seen=0/.test(result.stdout), result.stdout);
      checkEq('e2e: no report note -> zero PUT calls', fake.state.putCount, 0);
    } finally {
      await fake.close();
    }
  }

  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 2 }];
      fake.state.notesByTask.set(2, [
        { id: 200, body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 2 }) },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check']);
      checkEq('e2e --check: a clean report exits 0', result.status, 0);
      checkOk('e2e --check: reports_drifted=0 reported', /reports_drifted=0/.test(result.stdout), result.stdout);
      checkEq('e2e --check: never issues a PUT', fake.state.putCount, 0);
    } finally {
      await fake.close();
    }
  }

  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 3 }];
      fake.state.notesByTask.set(3, [
        {
          id: 300,
          body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 3, gate: { stray: true } }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check']);
      checkEq('e2e --check: a drifted report exits 1', result.status, 1);
      checkOk('e2e --check: names the drifted Task and the stray path', /TASK 3/.test(result.stdout) && /"gate"/.test(result.stdout), result.stdout);
      checkEq('e2e --check: never issues a PUT, even on drift', fake.state.putCount, 0);
      checkOk(
        'e2e --check: stored note body left byte-identical (never written)',
        fake.state.notesByTask.get(3)[0].body === noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 3, gate: { stray: true } }),
      );
    } finally {
      await fake.close();
    }
  }

  {
    const fake = await startFakeGitlab();
    try {
      const original = { schema: 'kekrop-task-report/1', draft: false, task: 4, gate: { stray: true } };
      const body = noteBody(original, { crlf: true, prose: 'Summary.\r\n\r\n| stray | table |\r\n' });
      fake.state.tasks = [{ iid: 4 }];
      fake.state.notesByTask.set(4, [{ id: 400, body }]);
      const logFile = path.join(WORK_DIR, 'log-write.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--write', '--log', logFile]);
      checkEq('e2e --write: exits 0', result.status, 0);
      checkOk('e2e --write: reports the write', /WROTE TASK 4/.test(result.stdout), result.stdout);
      checkEq('e2e --write: exactly one PUT issued', fake.state.putCount, 1);

      const stored = fake.state.notesByTask.get(4)[0].body;
      const fenceBefore = extractJsonFence(body);
      const fenceAfter = extractJsonFence(stored);
      const outsideBefore = body.slice(0, fenceBefore.jsonStart) + body.slice(fenceBefore.jsonEnd);
      const outsideAfter = stored.slice(0, fenceAfter.jsonStart) + stored.slice(fenceAfter.jsonEnd);
      checkOk('e2e --write: bytes outside the fence survive byte-for-byte (CRLF included)', outsideAfter === outsideBefore && /\r\n/.test(outsideAfter));

      const prunedObj = JSON.parse(normalizeLF(fenceAfter.jsonText));
      checkEq('e2e --write: the stray key is gone, everything else survives', prunedObj, { schema: 'kekrop-task-report/1', draft: false, task: 4 });

      const log = JSON.parse(fs.readFileSync(logFile, 'utf8'));
      checkOk('e2e --write: the log records exactly the one removal', log.length === 1 && log[0].task === 4 && log[0].path === 'gate', JSON.stringify(log));
    } finally {
      await fake.close();
    }
  }

  console.log('');
  console.log(`${failCount === 0 ? 'OK' : 'FAIL'}: ${failCount} failing case(s)`);
  process.exit(failCount > 0 ? 1 : 0);
}

main().catch((e) => {
  console.log('FAIL [uncaught]: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

TARGET_PATH="$TARGET" SCHEMA_PATH="$SCHEMA_FILE" WORK_DIR="$WORK_DIR" node "$RUNNER" &&
  echo "OK: report-schema-normalize.cjs: all cases passed"
