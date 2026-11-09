#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/gitlab.cjs — the GitLab HTTP client and the
# one place a token exists (#251, child of the mcp-gitlab server Issue
# #248). Same shape and spirit as tests/mine-severity.test.sh and
# tests/check-status-transitions.test.sh: deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) — nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Runs against the WORKING TREE copy of tooling/mcp-gitlab/gitlab.cjs,
# not a vendored one.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module, and a
# throwaway PAT file written into a scratch directory. The actual assertions
# live in a small Node runner (JSON round-tripping, an in-process stub HTTP
# server and byte-precise UTF-8 comparisons are the wrong job for POSIX
# `sh`+`curl`, the same reasoning tests/mine-severity.test.sh's own header
# gives for its own script) — this file is a thin `sh` wrapper so it is
# picked up like every other `tests/mcp-gitlab-*.test.sh` file by the shared
# `tests-core` CI job (#250 wires that job).
#
# Eight cases, per #251's own Oracle line plus three rework-round-1 regression
# cases pinning defects the Reviewer found empirically against this same stub
# (MR !274), plus five #272 rework-round-1 cases (9-13) for
# `resolveMainWorktreeRoot()` + the main-worktree PAT fallback
# `readPatFileInternal()` gained in #272 — previously shipped with no
# regression coverage of its own (MR !300 review). Cases 9-13 need a REAL
# scratch git repository with a linked worktree (`git worktree add`), same
# spirit as `tests/hook-tokenizers.test.sh`'s own `TAMPER_REPO` — built by
# this file's own `sh` half below, never this repository's own `.git`. This
# is why `git` moved from "not needed" (the #251 Oracle line above) to a hard
# precondition of this ONE test file; `.gitlab-ci.yml`'s `tests-core` job
# and `.claude/project_params.md` §4's own description of it are updated
# alongside this file (#272):
#   1. UTF-8 round-trip of a body with Russian text and an em-dash, through
#      a real POST + the mandatory post-write verification succeeding.
#   2. The same verification FAILING when the stub deliberately mangles its
#      own echo on re-fetch — asserts GitlabVerificationError, not a silent
#      pass.
#   3. The fail-stop on a missing PAT file — asserts GitlabTokenError naming
#      the exact file path, never a fallback to an ambient credential.
#   4. Scrubbing — the stub returns an HTTP 500 whose body contains the
#      literal token; asserts the value appears nowhere in what the module
#      throws (message, stack, or any property of the error object,
#      scanned recursively).
#   5. CR normalization of the WIRE PAYLOAD itself (not only the verify
#      comparison copy): a body containing raw CRLF is asserted to arrive at
#      the stub already normalized to LF, byte for byte.
#   6. `scrubError` against a standard `new Error(msg, {cause})` chain: the
#      token embedded in `cause.message` must not survive (`cause` is
#      spec-non-enumerable, so a naive `Object.keys()` scrub misses it).
#   7. The mirror defect: a `cause` set by plain assignment (so it IS
#      enumerable) must not have its own message/stack destroyed by
#      `scrubDeep` treating it as a plain object.
#   8. `hasPatFile` is exported and returns `true`/throws without ever
#      handing back the raw token; `readPatFile` (the old name that returned
#      the token) is no longer part of the public module surface.
#   9. Resolution from a REAL linked worktree with no worktree-local PAT:
#      `process.chdir()`s into the linked worktree (no `.claude/secrets/`
#      of its own — `git worktree add` materializes tracked content only,
#      and the main repo's PAT file is deliberately untracked, same as the
#      real thing), then asserts BOTH `hasPatFile('coder')` succeeds AND a
#      real `client.rest()` call through the fallback-resolved token
#      actually authenticates as the MAIN repo's own token value (the stub
#      echoes the received `PRIVATE-TOKEN` header back in the response body)
#      — proving the fallback returns the right BYTES, not merely "a file
#      was found somewhere".
#  10. An explicit `secretsDir` stays fallback-free: from the same linked
#      worktree, an explicit (empty) `secretsDir` with no PAT file must
#      throw `GitlabTokenError` naming THAT directory's own missing file —
#      never silently falling back to the main repo's PAT one directory up,
#      even though it exists and would satisfy the same role name.
#  11. `git rev-parse` failing (cwd outside any git repository) collapses to
#      the same fail-stop `GitlabTokenError` as an ordinary missing PAT —
#      never an unhandled exception or a different error shape.
#  12. The fallback never substitutes a DIFFERENT role's PAT: querying a role
#      with no PAT file anywhere (worktree OR main repo) fails closed even
#      though the main repo's secrets directory has a DIFFERENT role's PAT
#      file sitting right next to where the queried role's own would be —
#      the fallback-branch analogue of case 3's existing "no ambient
#      fallback" proof.
#  13. From the MAIN repo itself (not a linked worktree) with no local PAT,
#      the fallback branch is never even reached in the first place: the
#      `mainDir === cwd-relative default dir` short-circuit in
#      `readPatFileInternal()` means this collapses to the ordinary
#      cwd-relative fail-stop, not a self-referential "fall back to my own
#      missing file" loop — regression lock for that guard specifically.
#  14. (#282) `verify.checks` — the multi-field, one-re-fetch shape: both
#      fields agreeing succeeds; mangling ONLY the title is still caught,
#      naming "(field: title)"; mangling ONLY the description is the mirror
#      case, naming "(field: description)" — neither field can hide behind
#      the other passing; a per-check `transform` overriding the default
#      note-body prediction is honoured (a field whose stored value does
#      NOT get GitLab's trailing-newline-stripping still verifies clean).
#
# Usage: sh tests/mcp-gitlab-client.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-ID-3 — a missing PAT file names the exact path and never falls back
#   MCP-ID-5 — a worktree falls back to the same role's PAT in the main checkout
#   MCP-SAFE-1 — outgoing strings are LF-normalized once
#   MCP-SAFE-2 — a verify block re-fetches and a mismatch is an error
#   MCP-SAFE-6 — the PAT is scrubbed from every result and error
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
CLIENT="$REPO_ROOT/tooling/mcp-gitlab/gitlab.cjs"

[ -f "$CLIENT" ] || { echo "ERROR: client module not found at $CLIENT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH (needed since #272 — the main-worktree-fallback cases below build a scratch git repository with a linked worktree)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-client-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# --- scratch git repo + linked worktree for the #272 main-worktree-fallback
# cases (9-13 below) — same spirit as tests/hook-tokenizers.test.sh's own
# TAMPER_REPO: a throwaway repository, never this repository's own .git.
# The main repo's `.claude/secrets/gitlab/` carries a `coder.pat` (untracked,
# same as the real thing — `git worktree add` only materializes TRACKED
# content into the linked worktree, so the worktree genuinely has none of
# it, reproducing the real worktree-dispatch shape being tested) and
# deliberately NO `devops.pat` anywhere, for the "never substitutes another
# role's file" case.
MAIN_REPO="$WORK_DIR/main-repo"
mkdir -p "$MAIN_REPO"
git init -q "$MAIN_REPO"
git -C "$MAIN_REPO" config user.email "mcp-gitlab-client-test@example.invalid"
git -C "$MAIN_REPO" config user.name "mcp-gitlab-client-test"
git -C "$MAIN_REPO" config core.autocrlf false
echo "scratch repo for mcp-gitlab-client.test.sh" > "$MAIN_REPO/readme.txt"
git -C "$MAIN_REPO" add readme.txt
git -C "$MAIN_REPO" commit -q -m "init"

mkdir -p "$MAIN_REPO/.claude/secrets/gitlab"
printf 'main-worktree-fallback-token\n' > "$MAIN_REPO/.claude/secrets/gitlab/coder.pat"

LINKED_WT="$WORK_DIR/linked-wt"
git -C "$MAIN_REPO" worktree add -q "$LINKED_WT" -b mcp-gitlab-client-test-wt >/dev/null

# A directory that is not inside ANY git repository at all (no `.git`
# anywhere in its ancestry) — the "git rev-parse fails" case. Same
# assumption tests/hook-tokenizers.test.sh's own NO_MCP_DIR already relies
# on: a fresh `mktemp -d` directory sits outside every repository on this
# host.
NON_GIT_DIR="$WORK_DIR/non-git-dir"
mkdir -p "$NON_GIT_DIR"

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below — no `$`/backtick interpretation, no
# quoting trap (the python-c-backtick hint's "a python -c inside double quotes lets
# the shell eat backtick syntax" trap, sidestepped by never letting the
# shell parse this text as anything but literal bytes to write to a file).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const clientPath = process.env.CLIENT_PATH;
const workDir = process.env.WORK_DIR;
const mainRepoDir = process.env.MAIN_REPO;
const linkedWtDir = process.env.LINKED_WT;
const nonGitDir = process.env.NON_GIT_DIR;
const clientModule = require(clientPath);
const { createClient, hasPatFile, GitlabTokenError, GitlabVerificationError, scrubError } = clientModule;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });

const TOKEN = 'test-stub-token-do-not-use-1234567890';
fs.writeFileSync(path.join(secretsDir, 'teststub.pat'), TOKEN + '\n', 'utf8');

// Must match the literal the `sh` half of this file wrote into
// `$MAIN_REPO/.claude/secrets/gitlab/coder.pat` — see the case-9 stub route
// below for why this is compared server-side rather than echoed back.
const MAIN_WORKTREE_TOKEN = 'main-worktree-fallback-token';

let failCount = 0;
const failures = [];

function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}

function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function scanForToken(value, token) {
  if (typeof value === 'string') return value.indexOf(token) !== -1;
  if (Array.isArray(value)) return value.some((v) => scanForToken(v, token));
  if (value && typeof value === 'object') {
    return Object.keys(value).some((k) => scanForToken(value[k], token));
  }
  return false;
}

// ---- stub server state, mutated by the test cases below ----------------
let storedNoteBody = null;
let mangleNextEcho = false;
let scrubCaseActive = false;

// #282: `verify.checks` (multi-field, ONE re-fetch, several comparisons —
// e.g. mr_update's combined title+description) — a resource with two
// independently-mangleable text fields.
let storedMultiTitle = null;
let storedMultiDescription = null;
let mangleMultiTitleOnRefetch = false;
let mangleMultiDescriptionOnRefetch = false;

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = req.url;

    if (scrubCaseActive) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ message: 'internal error, token was ' + TOKEN }));
      return;
    }

    if (req.method === 'POST' && url === '/api/v4/projects/1/notes') {
      let parsed = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch (e) {
        parsed = {};
      }
      storedNoteBody = parsed.body;
      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ id: 1, body: storedNoteBody }));
      return;
    }

    if (req.method === 'GET' && url === '/api/v4/projects/1/notes/1') {
      const returned = mangleNextEcho ? storedNoteBody + ' MANGLED-ON-ECHO' : storedNoteBody;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ id: 1, body: returned }));
      return;
    }

    if (req.method === 'PUT' && url === '/api/v4/projects/1/multi/1') {
      let parsed = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch (e) {
        parsed = {};
      }
      if (typeof parsed.title === 'string') storedMultiTitle = parsed.title;
      if (typeof parsed.description === 'string') storedMultiDescription = parsed.description;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ id: 1, title: storedMultiTitle, description: storedMultiDescription }));
      return;
    }

    if (req.method === 'GET' && url === '/api/v4/projects/1/multi/1') {
      const title = mangleMultiTitleOnRefetch ? storedMultiTitle + ' MANGLED-ON-ECHO' : storedMultiTitle;
      const description = mangleMultiDescriptionOnRefetch ? storedMultiDescription + ' MANGLED-ON-ECHO' : storedMultiDescription;
      mangleMultiTitleOnRefetch = false;
      mangleMultiDescriptionOnRefetch = false;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ id: 1, title, description }));
      return;
    }

    // Compares whatever `PRIVATE-TOKEN` header the request actually carried
    // against the MAIN repo's own known token value, server-side, and
    // returns only a BOOLEAN — used ONLY by the #272 main-worktree-fallback
    // case (9) to prove the fallback resolved the correct BYTES (the main
    // repo's own token), not merely "some file was found". Deliberately
    // never echoes the raw header value back: `client.rest()` itself scrubs
    // any occurrence of `ctx.token` out of every response body it returns
    // (defense in depth, see "Scrubbing" above) — a boolean sidesteps that
    // entirely rather than fighting it. This route exists in a throwaway
    // stub the test itself controls, not a claim that a real GitLab
    // endpoint behaves this way.
    if (req.method === 'GET' && url === '/api/v4/whoami-echo') {
      const received = req.headers['private-token'] || null;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ matchesMainWorktreeToken: received === MAIN_WORKTREE_TOKEN }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ message: 'not found in stub' }));
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();
  const host = 'http://127.0.0.1:' + port;

  const client = createClient({ host: host, role: 'teststub', secretsDir: secretsDir });

  // ---- Token custody: no token-bearing property on the returned client --
  assertTrue('client-has-no-token-property', !('token' in client), 'client keys: ' + Object.keys(client));
  assertTrue(
    'client-only-role-rest-graphql',
    Object.keys(client).slice().sort().join(',') === ['download', 'graphql', 'rest', 'role'].join(','),
    'unexpected client shape: ' + Object.keys(client),
  );
  assertTrue(
    'client-json-stringify-clean',
    JSON.stringify(client).indexOf(TOKEN) === -1,
    'JSON.stringify(client) unexpectedly contains the raw token',
  );

  // ---- Case 1: UTF-8 round-trip with post-write verification passing ---
  const text = 'Привет — тест — em dash — конец.';
  try {
    const writeRes = await client.rest({
      method: 'POST',
      path: '/projects/1/notes',
      body: { body: text },
      verify: {
        expected: text,
        refetch: {
          method: 'GET',
          path: (writeJson) => '/projects/1/notes/' + writeJson.id,
          extract: (json) => json.body,
        },
      },
    });
    assertTrue('utf8-roundtrip-status', writeRes.statusCode === 201, 'statusCode=' + writeRes.statusCode);
    assertTrue(
      'utf8-roundtrip-body',
      writeRes.json.body === text,
      'got body=' + JSON.stringify(writeRes.json && writeRes.json.body),
    );
  } catch (e) {
    fail('utf8-roundtrip', 'unexpected throw: ' + (e && e.message));
  }

  // ---- Case 2: post-write verification failing on a mangled echo -------
  mangleNextEcho = true;
  let threwVerification = false;
  try {
    await client.rest({
      method: 'POST',
      path: '/projects/1/notes',
      body: { body: text },
      verify: {
        expected: text,
        refetch: {
          method: 'GET',
          path: (writeJson) => '/projects/1/notes/' + writeJson.id,
          extract: (json) => json.body,
        },
      },
    });
  } catch (e) {
    threwVerification = e instanceof GitlabVerificationError;
    if (!threwVerification) {
      fail('mangled-echo-wrong-error-type', 'expected GitlabVerificationError, got ' + (e && e.name) + ': ' + (e && e.message));
    }
  }
  assertTrue('mangled-echo-throws', threwVerification, 'expected client.rest() to throw on a mangled echo, it did not throw at all');
  mangleNextEcho = false;

  // ---- Case 3: fail-stop on a missing PAT file --------------------------
  let threwTokenError = false;
  let tokenErrorMessage = '';
  try {
    createClient({ host: host, role: 'no-such-role', secretsDir: secretsDir });
  } catch (e) {
    threwTokenError = e instanceof GitlabTokenError;
    tokenErrorMessage = (e && e.message) || '';
  }
  assertTrue('missing-pat-fail-stop', threwTokenError, 'expected createClient() to throw GitlabTokenError for a role with no PAT file');
  const expectedMissingFile = path.join(secretsDir, 'no-such-role.pat');
  assertTrue(
    'missing-pat-names-file',
    tokenErrorMessage.indexOf(expectedMissingFile) !== -1,
    'error message did not name the missing file (' + expectedMissingFile + '): ' + tokenErrorMessage,
  );

  // ---- Case 4: scrubbing — the token must never leave the module -------
  scrubCaseActive = true;
  let scrubErr = null;
  try {
    await client.rest({ method: 'GET', path: '/projects/1/notes/1' });
  } catch (e) {
    scrubErr = e;
  }
  scrubCaseActive = false;
  assertTrue('scrub-case-threw', scrubErr !== null, 'expected the stub 500 response to make client.rest() throw');
  if (scrubErr) {
    assertTrue(
      'scrub-message-clean',
      scrubErr.message.indexOf(TOKEN) === -1,
      'error message leaked the token: ' + scrubErr.message,
    );
    assertTrue(
      'scrub-stack-clean',
      !(scrubErr.stack && scrubErr.stack.indexOf(TOKEN) !== -1),
      'error stack leaked the token',
    );
    assertTrue(
      'scrub-deep-clean',
      !scanForToken(scrubErr, TOKEN),
      'a deep scan of the thrown error object found the raw token somewhere in it',
    );
  }

  // ---- Case 5: CR normalization applies to the WIRE PAYLOAD itself -----
  // Regression for the Reviewer's rework-round-1 finding on MR !274:
  // `restRequest()` used to normalize CR only into the `verify.expected`
  // comparison copy, never into the JSON actually sent — the mismatch was
  // masked because the comparison itself also strips CR from the re-fetched
  // "actual" value. Assert directly against the bytes the stub received on
  // the wire (`storedNoteBody`, set from the parsed JSON body of the POST),
  // with no `verify` in play, so nothing here can paper over a raw body.
  storedNoteBody = null;
  const crlfText = 'line1\r\nline2\r\n';
  try {
    const crRes = await client.rest({
      method: 'POST',
      path: '/projects/1/notes',
      body: { body: crlfText },
    });
    assertTrue('cr-normalize-status', crRes.statusCode === 201, 'statusCode=' + crRes.statusCode);
    assertTrue(
      'cr-normalize-wire-body-no-cr',
      typeof storedNoteBody === 'string' && storedNoteBody.indexOf('\r') === -1,
      'the JSON payload actually sent still contained a raw CR byte: ' + JSON.stringify(storedNoteBody),
    );
    assertTrue(
      'cr-normalize-wire-body-value',
      storedNoteBody === 'line1\nline2\n',
      'wire payload was not normalized CRLF -> LF: got ' + JSON.stringify(storedNoteBody),
    );
  } catch (e) {
    fail('cr-normalize', 'unexpected throw: ' + (e && e.message));
  }

  // ---- Case 6: scrubError must scrub a standard Error `cause` chain -----
  // `cause` installed via `new Error(msg, { cause })` (ECMAScript 2022, the
  // idiomatic wrap) is spec-non-enumerable, so a naive `Object.keys(err)`
  // scrub never sees it. Calls `scrubError` directly — exported alongside
  // the pre-existing `scrubString`/`scrubDeep` for the same reason: direct
  // testability without needing a live HTTP round-trip to reach it.
  {
    const CAUSE_TOKEN = 'cause-chain-token-should-be-scrubbed';
    const outer = new Error('wrapped', { cause: new Error('transport failed, token=' + CAUSE_TOKEN) });
    scrubError(outer, CAUSE_TOKEN);
    assertTrue(
      'scrub-cause-chain-message',
      !(outer.cause && typeof outer.cause.message === 'string' && outer.cause.message.indexOf(CAUSE_TOKEN) !== -1),
      'token leaked through err.cause.message: ' + (outer.cause && outer.cause.message),
    );
  }

  // ---- Case 7: mirror defect — a plain-assigned (enumerable) `cause` ----
  // must be scrubbed WITHOUT losing its own message/stack. `scrubDeep`
  // reconstructing an Error through the generic `Object.keys()` plain-object
  // branch would silently drop both (non-enumerable on a real Error),
  // turning the nested cause into an empty object instead of a redacted one.
  {
    const PLAIN_TOKEN = 'plain-assigned-cause-token';
    const innerPlain = new Error('inner failure, token=' + PLAIN_TOKEN);
    const outerPlain = new Error('outer wrapper');
    outerPlain.cause = innerPlain; // plain assignment -> enumerable own property
    scrubError(outerPlain, PLAIN_TOKEN);
    assertTrue(
      'scrub-cause-plain-message-preserved',
      typeof outerPlain.cause.message === 'string' && outerPlain.cause.message.indexOf('inner failure') !== -1,
      'scrubDeep destroyed the nested cause error message instead of scrubbing it: ' + JSON.stringify(outerPlain.cause),
    );
    assertTrue(
      'scrub-cause-plain-token-scrubbed',
      typeof outerPlain.cause.message === 'string' && outerPlain.cause.message.indexOf(PLAIN_TOKEN) === -1,
      'token survived in plain-assigned cause message: ' + outerPlain.cause.message,
    );
  }

  // ---- Case 8: readPatFile is gone from the public surface; hasPatFile --
  // ---- takes its place, never returning the raw token -------------------
  assertTrue(
    'readpatfile-not-exported',
    typeof clientModule.readPatFile === 'undefined',
    'readPatFile is still exported — it hands back the raw token, undermining the closure-only custody rule',
  );
  assertTrue('haspatfile-exported', typeof clientModule.hasPatFile === 'function', 'hasPatFile is not exported');
  let hasPatOk;
  try {
    hasPatOk = clientModule.hasPatFile('teststub', secretsDir);
  } catch (e) {
    fail('haspatfile-success-case', 'unexpected throw for an existing PAT file: ' + (e && e.message));
  }
  assertTrue('haspatfile-returns-true', hasPatOk === true, 'hasPatFile did not return true for an existing PAT file');
  assertTrue(
    'haspatfile-returns-no-token',
    hasPatOk !== TOKEN,
    'hasPatFile returned the raw token instead of a boolean',
  );
  let hasPatThrew = false;
  let hasPatMsg = '';
  try {
    clientModule.hasPatFile('no-such-role-2', secretsDir);
  } catch (e) {
    hasPatThrew = e instanceof GitlabTokenError;
    hasPatMsg = (e && e.message) || '';
  }
  assertTrue('haspatfile-fail-stop', hasPatThrew, 'hasPatFile did not throw GitlabTokenError for a missing PAT file');
  const expectedMissingFile2 = path.join(secretsDir, 'no-such-role-2.pat');
  assertTrue(
    'haspatfile-names-file',
    hasPatMsg.indexOf(expectedMissingFile2) !== -1,
    'hasPatFile error message did not name the missing file (' + expectedMissingFile2 + '): ' + hasPatMsg,
  );

  // ---- Case 9 (#272): main-worktree fallback — real linked worktree, no --
  // ---- local PAT, resolves the MAIN repo's own token, not merely "a file
  // ---- exists somewhere" (the stub echoes the received PRIVATE-TOKEN) ----
  {
    const originalCwd = process.cwd();
    try {
      process.chdir(linkedWtDir);
      assertTrue(
        'worktree-fallback-linked-wt-has-no-local-pat',
        !fs.existsSync(path.join(linkedWtDir, '.claude', 'secrets', 'gitlab', 'coder.pat')),
        'test setup bug: the linked worktree unexpectedly has its own coder.pat',
      );

      let hasPatOkWt;
      try {
        hasPatOkWt = hasPatFile('coder');
      } catch (e) {
        fail('worktree-fallback-haspatfile', 'unexpected throw resolving coder.pat from a linked worktree: ' + (e && e.message));
      }
      assertTrue(
        'worktree-fallback-haspatfile-true',
        hasPatOkWt === true,
        "hasPatFile('coder') did not resolve via the main-worktree fallback",
      );

      let wtClient;
      let wtErr = null;
      try {
        wtClient = createClient({ host: host, role: 'coder' });
      } catch (e) {
        wtErr = e;
      }
      assertTrue(
        'worktree-fallback-createclient-ok',
        wtClient !== undefined && wtErr === null,
        'createClient() unexpectedly threw: ' + (wtErr && wtErr.message),
      );
      if (wtClient) {
        try {
          const echoRes = await wtClient.rest({ method: 'GET', path: '/whoami-echo' });
          assertTrue(
            'worktree-fallback-correct-token-bytes',
            echoRes.json && echoRes.json.matchesMainWorktreeToken === true,
            "fallback did not authenticate with the MAIN repo's own token; got " + JSON.stringify(echoRes.json),
          );
        } catch (e) {
          fail('worktree-fallback-echo-call', 'unexpected throw: ' + (e && e.message));
        }
      }
    } finally {
      process.chdir(originalCwd);
    }
  }

  // ---- Case 10 (#272): explicit secretsDir stays fallback-free -----------
  {
    const originalCwd = process.cwd();
    try {
      process.chdir(linkedWtDir);
      const explicitEmptyDir = path.join(linkedWtDir, 'explicit-empty-secrets');
      fs.mkdirSync(explicitEmptyDir, { recursive: true });
      let threw = false;
      let msg = '';
      try {
        createClient({ host: host, role: 'coder', secretsDir: explicitEmptyDir });
      } catch (e) {
        threw = e instanceof GitlabTokenError;
        msg = (e && e.message) || '';
      }
      assertTrue(
        'explicit-secretsdir-fails-closed',
        threw,
        'expected createClient() to throw GitlabTokenError for an explicit secretsDir with no PAT file, even though the main repo has one one directory up',
      );
      const expectedExplicitFile = path.join(explicitEmptyDir, 'coder.pat');
      assertTrue(
        'explicit-secretsdir-names-own-file',
        msg.indexOf(expectedExplicitFile) !== -1,
        "error did not name the explicit directory's own missing file (" + expectedExplicitFile + '): ' + msg,
      );
      assertTrue(
        'explicit-secretsdir-no-fallback-mention',
        msg.indexOf(mainRepoDir) === -1,
        'error unexpectedly mentions the main repo path — an explicit secretsDir must never fall back to it: ' + msg,
      );
    } finally {
      process.chdir(originalCwd);
    }
  }

  // ---- Case 11 (#272): git rev-parse failing (cwd outside any repository)
  // ---- collapses to the ordinary fail-stop, never an unhandled exception -
  {
    const originalCwd = process.cwd();
    try {
      process.chdir(nonGitDir);
      let threw = false;
      let msg = '';
      let unexpectedThrowType = null;
      try {
        createClient({ host: host, role: 'coder' });
      } catch (e) {
        threw = e instanceof GitlabTokenError;
        unexpectedThrowType = e && e.constructor && e.constructor.name;
        msg = (e && e.message) || '';
      }
      assertTrue(
        'non-git-cwd-fails-stop-not-uncaught',
        threw,
        'expected GitlabTokenError from a non-git cwd, got ' + unexpectedThrowType + ': ' + msg,
      );
      // `readPatFileInternal()` builds its default-candidate message from the
      // RELATIVE `DEFAULT_SECRETS_DIR` constant, never resolved against cwd
      // (it is only ever used with `fs.existsSync()`/`path.join()`, both of
      // which resolve relative paths against `process.cwd()` themselves) —
      // so the expected string here is relative too, not `nonGitDir`-prefixed.
      const expectedNonGitFile = path.join('.claude', 'secrets', 'gitlab', 'coder.pat');
      assertTrue(
        'non-git-cwd-names-cwd-relative-file',
        msg.indexOf(expectedNonGitFile) !== -1,
        'error did not name the cwd-relative default file (' + expectedNonGitFile + '): ' + msg,
      );
    } finally {
      process.chdir(originalCwd);
    }
  }

  // ---- Case 12 (#272): fallback never substitutes a DIFFERENT role's PAT -
  // Main repo has a `coder.pat` but no `devops.pat`; querying role "devops"
  // from the linked worktree (no local file for it either) must fail
  // closed, never silently handing back the main repo's `coder.pat`.
  {
    const originalCwd = process.cwd();
    try {
      process.chdir(linkedWtDir);
      let threw = false;
      let msg = '';
      try {
        createClient({ host: host, role: 'devops' });
      } catch (e) {
        threw = e instanceof GitlabTokenError;
        msg = (e && e.message) || '';
      }
      assertTrue(
        'fallback-no-cross-role-substitution',
        threw,
        'expected GitlabTokenError for role "devops" (no devops.pat anywhere) even though the main repo has a coder.pat',
      );
      assertTrue(
        'fallback-error-names-devops-not-coder',
        msg.indexOf('devops.pat') !== -1 && msg.indexOf('coder.pat') === -1,
        'error did not name devops.pat specifically, or wrongly mentioned coder.pat: ' + msg,
      );
    } finally {
      process.chdir(originalCwd);
    }
  }

  // ---- Case 13 (#272): from the MAIN repo itself, a missing local PAT ----
  // still fails closed sanely (no unhandled exception) when `resolveMain-
  // WorktreeRoot()` resolves to the SAME directory the cwd-relative default
  // already checked — a modest regression lock on that self-reference
  // shape, not a claim of distinguishing which internal branch produced the
  // message (from the main repo, both candidates are the same path).
  {
    const originalCwd = process.cwd();
    try {
      process.chdir(mainRepoDir);
      let threw = false;
      let msg = '';
      try {
        createClient({ host: host, role: 'qa' });
      } catch (e) {
        threw = e instanceof GitlabTokenError;
        msg = (e && e.message) || '';
      }
      assertTrue(
        'main-repo-missing-pat-fails-stop',
        threw,
        'expected GitlabTokenError for a missing PAT queried from the MAIN repo itself',
      );
      // Same relative-path reasoning as case 11 above — the cwd-relative
      // default candidate's own path is never resolved to absolute.
      const expectedMainFile = path.join('.claude', 'secrets', 'gitlab', 'qa.pat');
      assertTrue(
        'main-repo-missing-pat-names-file-once',
        msg.indexOf(expectedMainFile) !== -1,
        'error did not name the expected file (' + expectedMainFile + '): ' + msg,
      );
    } finally {
      process.chdir(originalCwd);
    }
  }

  // ---- Case 14 (#282): `verify.checks` — multi-field, ONE re-fetch, -----
  // several comparisons (the shape mr_update's own combined title+
  // description verify now uses instead of checking exactly one field).
  {
    const verifyMulti = {
      refetch: { method: 'GET', path: '/projects/1/multi/1' },
      checks: [
        { field: 'title', expected: 'Multi title', extract: (json) => json.title },
        { field: 'description', expected: 'Multi description — em dash.', extract: (json) => json.description },
      ],
    };

    // 14a: both fields agree — succeeds, no throw.
    try {
      await client.rest({
        method: 'PUT',
        path: '/projects/1/multi/1',
        body: { title: 'Multi title', description: 'Multi description — em dash.' },
        verify: verifyMulti,
      });
    } catch (e) {
      fail('multi-check-both-agree', 'unexpected throw: ' + (e && e.message));
    }

    // 14b: ONLY the title is mangled on re-fetch — must still be caught,
    // and the thrown error must name the OFFENDING field, not a generic
    // "some field mismatched" message a caller could not act on.
    mangleMultiTitleOnRefetch = true;
    let threwTitleMismatch = false;
    let titleMismatchMsg = '';
    try {
      await client.rest({
        method: 'PUT',
        path: '/projects/1/multi/1',
        body: { title: 'Multi title', description: 'Multi description — em dash.' },
        verify: verifyMulti,
      });
    } catch (e) {
      threwTitleMismatch = e instanceof GitlabVerificationError;
      titleMismatchMsg = (e && e.message) || '';
    }
    assertTrue('multi-check-title-mismatch-throws', threwTitleMismatch, 'expected a GitlabVerificationError for a mangled title, none was thrown');
    assertTrue(
      'multi-check-title-mismatch-names-field',
      titleMismatchMsg.indexOf('(field: title)') !== -1,
      'error did not name the offending field: ' + titleMismatchMsg,
    );

    // 14c: ONLY the description is mangled on re-fetch — the mirror case,
    // proving the title passing does not hide a description mismatch.
    mangleMultiDescriptionOnRefetch = true;
    let threwDescMismatch = false;
    let descMismatchMsg = '';
    try {
      await client.rest({
        method: 'PUT',
        path: '/projects/1/multi/1',
        body: { title: 'Multi title', description: 'Multi description — em dash.' },
        verify: verifyMulti,
      });
    } catch (e) {
      threwDescMismatch = e instanceof GitlabVerificationError;
      descMismatchMsg = (e && e.message) || '';
    }
    assertTrue('multi-check-description-mismatch-throws', threwDescMismatch, 'expected a GitlabVerificationError for a mangled description, none was thrown');
    assertTrue(
      'multi-check-description-mismatch-names-field',
      descMismatchMsg.indexOf('(field: description)') !== -1,
      'error did not name the offending field: ' + descMismatchMsg,
    );

    // 14d: a field whose server behaviour does NOT follow the note-body
    // default (established empirically, #282 — a Release description gets
    // NEITHER transformation) passes its own `transform` and is predicted
    // correctly even though the value ends in a trailing newline the
    // DEFAULT prediction would have (wrongly) expected stripped.
    storedMultiTitle = null;
    storedMultiDescription = null;
    const trailingNewlineBody = 'Body that keeps its trailing newline.\n\n\n';
    try {
      await client.rest({
        method: 'PUT',
        path: '/projects/1/multi/1',
        body: { title: 'Multi title', description: trailingNewlineBody },
        verify: {
          refetch: { method: 'GET', path: '/projects/1/multi/1' },
          checks: [
            { field: 'title', expected: 'Multi title', extract: (json) => json.title },
            {
              field: 'description',
              expected: trailingNewlineBody,
              extract: (json) => json.description,
              transform: (sent) => sent, // this field's server does not strip trailing newlines — identity
            },
          ],
        },
      });
    } catch (e) {
      fail('multi-check-custom-transform', 'unexpected throw with a custom (identity) transform: ' + (e && e.message));
    }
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
    'OK: all mcp-gitlab-client.test.sh cases passed (UTF-8 round-trip + verification, mismatch detection, ' +
      'missing-PAT fail-stop, token scrubbing, wire-payload CR normalization, Error cause-chain scrubbing ' +
      '(both directions), hasPatFile custody, main-worktree PAT fallback (#272): real linked worktree, ' +
      'explicit secretsDir stays fallback-free, non-git cwd fail-stop, no cross-role substitution, ' +
      'main-repo self-reference, multi-field verify.checks (#282): both-agree success, per-field mismatch ' +
      'detection in both directions, custom transform override)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

CLIENT_PATH="$CLIENT" WORK_DIR="$WORK_DIR" MAIN_REPO="$MAIN_REPO" LINKED_WT="$LINKED_WT" NON_GIT_DIR="$NON_GIT_DIR" node "$RUNNER"
