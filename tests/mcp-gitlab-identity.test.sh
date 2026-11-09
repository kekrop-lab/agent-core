#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for session identity / role resolution (#258, child of the
# mcp-gitlab server Issue #248): "the role is fixed at process launch (the
# session's own configuration), never read from a call argument. No default
# role, no ambient fallback — an undeclared role is a fail-stop." Same shape
# and spirit as tests/mcp-gitlab-client.test.sh and
# tests/mcp-gitlab-misc.test.sh: deliberately at the repository ROOT, outside
# every vendored layer (core/, tooling/, stack/*) — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/mcp-gitlab/, not a vendored one.
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this Task adds no CI job and edits
# neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) and it LOGS the PRIVATE-TOKEN header of every request it
# receives, so a case can assert not just "the call succeeded" but "the call
# authenticated as exactly this role's own token, and no other role's".
# Two throwaway PAT files are written into a scratch directory — coder.pat
# and architect.pat ONLY (deliberately no devops.pat, no qa.pat, ...): this
# is what makes the missing-PAT and "a stronger credential merely happens to
# sit in the same directory" cases possible without a third fixture.
#
# There are TWO context-resolution modules in this tree, both exercised
# here because both gate real tool modules: ../context.cjs (used by
# branch_get, and every branch/tag/pipeline/milestone/work-item/status
# tool — #257) and tools/lib/gitlab-context.cjs (used via
# tools/lib/handler-utils.cjs's withClient(), by comments_list and every
# report/park/comment tool — #254). Both are asserted to share the SAME
# fail-stop shape for an undeclared role, because #258's own Scope makes
# that a property of "session identity" as a whole, not of one tool family.
#
# Cases, per #258's own Oracle line:
#   1. Role->PAT resolution: context.cjs's getClient() (branch_get) and
#      gitlab-context.cjs's resolveContext() (comments_list, via
#      handler-utils.withClient()) each authenticate using EXACTLY the
#      declared role's own PAT file content, proven by reading the stub's
#      own captured PRIVATE-TOKEN header back, not by trusting a successful
#      response alone.
#   2. Fail-stop on an undeclared role: MCP_GITLAB_ROLE unset, and set to a
#      value absent from policy.cjs's own ROLES enum — both context.cjs and
#      gitlab-context.cjs refuse, naming the problem, for BOTH tool
#      families, and the stub receives NO request in any of these four
#      sub-cases (fails before any network call, not after a failed one).
#   3. Fail-stop on a missing PAT file: MCP_GITLAB_ROLE is a value RECOGNIZED
#      by ROLES ("devops") but this scratch secretsDir carries no
#      devops.pat — both families fail-stop (thrown for the context.cjs
#      family, since GitlabTokenError propagates through asToolResult
#      unconverted; a normal isError:true RESULT for the gitlab-context.cjs
#      family, since handler-utils.withClient() converts any Error with a
#      message into a refused result) and the stub receives NO request
#      either way.
#   4. A call attempting to pass a role as an argument has no effect:
#      structural (every tools/*.cjs file's own source text is swept for
#      the literal substring "createClient" — the ONLY two files in the
#      whole tree allowed to contain it are ../context.cjs and
#      tools/lib/handler-utils.cjs, both asserted by name, both calling it
#      through a zero-argument resolveContext()/getClient()) AND live: a
#      real call to branch_get (context.cjs family) and comments_list
#      (gitlab-context.cjs family) each with a caller-supplied "role" (and,
#      for branch_get, "host"/"projectId"/"secretsDir" too) that names a
#      DIFFERENT identity than MCP_GITLAB_ROLE still authenticates as the
#      env-declared role and reaches the real stub host/project — every
#      smuggled field is silently unread, not merely overridden late.
#   5. No code path can select a credential the declared role does not own:
#      the SAME structural sweep as case 4 doubles as this assertion (there
#      is no OTHER call site to createClient() anywhere for a role argument
#      to reach), reinforced by an arity check (getClient/resolveContext
#      accept ZERO parameters in production — the only argument surface
#      either function has at all is env-var overrides used by this
#      family's OWN unit tests, never reachable from a real "tools/call"),
#      and by the sharpest live case: MCP_GITLAB_ROLE="coder" declared, but
#      THIS scratch secretsDir carries no coder.pat while a DIFFERENT,
#      genuinely more-privileged role's PAT (architect.pat) sits right next
#      to it in the same directory — every call still fails-stops, and the
#      stub NEVER receives architect's token during this case, proving
#      physical presence of a stronger credential in the same secretsDir is
#      never enough on its own; only the declared role's own filename is
#      ever read.
#
# Usage: sh tests/mcp-gitlab-identity.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-ID-1 — the role comes only from MCP_GITLAB_ROLE
#   MCP-ID-2 — a client is built only by the zero-argument resolvers
#   MCP-ID-3 — a missing PAT file is its own fail-stop
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -f "$MCP_DIR/context.cjs" ] || { echo "ERROR: context module not found at $MCP_DIR/context.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/gitlab-context.cjs" ] || { echo "ERROR: gitlab-context module not found at $TOOLS_DIR/lib/gitlab-context.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-identity-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const mcpDir = process.env.MCP_DIR;
const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const ctxLib = require(path.join(mcpDir, 'context.cjs'));
const gitlabContext = require(path.join(toolsDir, 'lib', 'gitlab-context.cjs'));
const gitlab = require(path.join(mcpDir, 'gitlab.cjs'));
const { ROLES } = require(path.join(mcpDir, 'policy.cjs'));
const branchGet = require(path.join(toolsDir, 'branch-get.cjs'));
const commentsList = require(path.join(toolsDir, 'comments-list.cjs'));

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

// ---- secretsDir: coder.pat + architect.pat ONLY -------------------------
const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const CODER_TOKEN = 'test-stub-token-coder-1234567890';
const ARCHITECT_TOKEN = 'test-stub-token-architect-0987654321';
fs.writeFileSync(path.join(secretsDir, 'coder.pat'), CODER_TOKEN + '\n', 'utf8');
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), ARCHITECT_TOKEN + '\n', 'utf8');

// ---- stub GitLab server: logs every request's method/path/PRIVATE-TOKEN --
const PROJECT_ID = 1;
const requestLog = [];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    requestLog.push({
      method: req.method,
      path: urlObj.pathname,
      privateToken: req.headers['private-token'] || null,
    });

    if (req.method === 'GET' && urlObj.pathname === `/api/v4/projects/${PROJECT_ID}/repository/branches/task%2F1-x`) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ name: 'task/1-x', commit: { id: 'deadbeef' }, protected: false, default: false, merged: false }));
      return;
    }
    if (req.method === 'GET' && urlObj.pathname === `/api/v4/projects/${PROJECT_ID}/issues/42/notes`) {
      // TASK #343: comments_list (listNotes) goes through gitlab.cjs's
      // restPaginated, which now reads X-Next-Page rather than the
      // response's own (here, empty) length to decide "last page" — a real
      // single-page response still carries this header, empty.
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Next-Page': '' });
      res.end(JSON.stringify([]));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ message: 'not found in stub: ' + req.method + ' ' + urlObj.pathname }));
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

// Clears every MCP_GITLAB_* env var this whole family reads, so each case
// starts from a genuinely clean slate rather than a value a PRIOR case left
// behind.
function clearEnv() {
  delete process.env.MCP_GITLAB_HOST;
  delete process.env.MCP_GITLAB_ROLE;
  delete process.env.MCP_GITLAB_PROJECT_ID;
  delete process.env.MCP_GITLAB_SECRETS_DIR;
  delete process.env.MCP_GITLAB_REPO_LABEL;
}

function setEnv(host, role, secrets) {
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_ROLE = role;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_SECRETS_DIR = secrets;
}

async function main() {
  const port = await listen();
  const host = 'http://127.0.0.1:' + port;

  // =====================================================================
  // Case 1: role->PAT resolution, both context-resolution modules.
  // =====================================================================
  requestLog.length = 0;
  clearEnv();
  setEnv(host, 'coder', secretsDir);
  const branchRes1 = await branchGet.handler({ name: 'task/1-x' });
  assertTrue('case1-context-branch-get-ok', branchRes1.isError === false, JSON.stringify(branchRes1));
  assertEq('case1-context-uses-coder-token', requestLog[requestLog.length - 1].privateToken, CODER_TOKEN);

  requestLog.length = 0;
  clearEnv();
  setEnv(host, 'architect', secretsDir);
  const commentsRes1 = await commentsList.handler({ taskIid: 42 });
  assertTrue('case1-gitlabcontext-comments-list-ok', commentsRes1.isError === false, JSON.stringify(commentsRes1));
  assertEq('case1-gitlabcontext-uses-architect-token', requestLog[requestLog.length - 1].privateToken, ARCHITECT_TOKEN);

  // Direct proof at the lowest layer too: gitlab.cjs's own createClient()
  // reads exactly <role>.pat, nothing else, for either of the two tokens
  // above.
  requestLog.length = 0;
  const directClient = gitlab.createClient({ host, role: 'coder', secretsDir });
  await directClient.rest({ method: 'GET', path: `/projects/${PROJECT_ID}/repository/branches/task%2F1-x` });
  assertEq('case1-gitlab-cjs-direct-uses-coder-token', requestLog[requestLog.length - 1].privateToken, CODER_TOKEN);

  // =====================================================================
  // Case 2: fail-stop on an undeclared role — unset, and set to a value
  // ROLES does not recognize. Four sub-cases (two roles x two modules);
  // the stub must receive NO request in any of them.
  // =====================================================================
  function assertNoNetworkCall(label, fn) {
    const before = requestLog.length;
    let threw = false;
    let err = null;
    try {
      fn();
    } catch (e) {
      threw = true;
      err = e;
    }
    assertTrue(label + '-throws', threw, 'expected a synchronous throw, got none');
    assertTrue(label + '-no-network-call', requestLog.length === before, 'a request reached the stub before the fail-stop fired');
    return err;
  }

  clearEnv();
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // MCP_GITLAB_ROLE deliberately left unset.
  const err2a = assertNoNetworkCall('case2-context-role-unset', () => ctxLib.resolveContext());
  assertTrue('case2-context-role-unset-names-var', /MCP_GITLAB_ROLE/.test(err2a.message), err2a.message);
  const err2b = assertNoNetworkCall('case2-gitlabcontext-role-unset', () => gitlabContext.resolveContext());
  assertTrue(
    'case2-gitlabcontext-role-unset-is-context-error',
    err2b instanceof gitlabContext.GitlabContextError,
    'expected GitlabContextError, got: ' + err2b,
  );
  assertTrue('case2-gitlabcontext-role-unset-names-var', /MCP_GITLAB_ROLE/.test(err2b.message), err2b.message);

  process.env.MCP_GITLAB_ROLE = 'totally-not-a-real-role';
  const err2c = assertNoNetworkCall('case2-context-role-bogus', () => ctxLib.resolveContext());
  assertTrue('case2-context-role-bogus-names-value', err2c.message.indexOf('totally-not-a-real-role') !== -1, err2c.message);
  assertTrue('case2-context-role-bogus-must-be-one-of', /must be one of/.test(err2c.message), err2c.message);
  const err2d = assertNoNetworkCall('case2-gitlabcontext-role-bogus', () => gitlabContext.resolveContext());
  assertTrue(
    'case2-gitlabcontext-role-bogus-is-context-error',
    err2d instanceof gitlabContext.GitlabContextError,
    'expected GitlabContextError, got: ' + err2d,
  );
  assertTrue('case2-gitlabcontext-role-bogus-names-value', err2d.message.indexOf('totally-not-a-real-role') !== -1, err2d.message);
  assertTrue('case2-gitlabcontext-role-bogus-must-be-one-of', /must be one of/.test(err2d.message), err2d.message);

  // Every ROLES member really is accepted by both modules' own membership
  // check (the fail-stop above is about VALUES OUTSIDE the enum, never
  // about the enum itself being too narrow for its own members). host/
  // projectId/secretsDir stay set from the sub-cases just above; only ROLE
  // changes per iteration.
  for (const r of ROLES) {
    process.env.MCP_GITLAB_ROLE = r;
    let resolved = null;
    let threw = null;
    try {
      resolved = ctxLib.resolveContext();
    } catch (e) {
      threw = e;
    }
    assertTrue('case2-role-' + r + '-accepted-by-context', threw === null && resolved && resolved.role === r, threw ? threw.message : 'no error, but role mismatched');

    threw = null;
    let resolved2 = null;
    try {
      resolved2 = gitlabContext.resolveContext();
    } catch (e) {
      threw = e;
    }
    assertTrue('case2-role-' + r + '-accepted-by-gitlabcontext', threw === null && resolved2 && resolved2.role === r, threw ? threw.message : 'no error, but role mismatched');
  }

  // =====================================================================
  // Case 3: fail-stop on a missing PAT file for a RECOGNIZED role — this
  // secretsDir carries no devops.pat. The stub must receive NO request.
  // =====================================================================
  requestLog.length = 0;
  clearEnv();
  setEnv(host, 'devops', secretsDir);
  assertTrue('case3-devops-is-a-real-role', ROLES.includes('devops'), 'test fixture drifted: "devops" must be a real ROLES entry');

  let case3ContextThrew = false;
  let case3ContextErr = null;
  try {
    const { client } = ctxLib.getClient();
    await client.rest({ method: 'GET', path: `/projects/${PROJECT_ID}/repository/branches/task%2F1-x` });
  } catch (e) {
    case3ContextThrew = true;
    case3ContextErr = e;
  }
  assertTrue('case3-context-missing-pat-throws', case3ContextThrew, 'expected getClient() to throw for a role with no PAT file');
  assertTrue(
    'case3-context-missing-pat-is-token-error',
    case3ContextErr instanceof gitlab.GitlabTokenError,
    'expected GitlabTokenError, got: ' + case3ContextErr,
  );
  const expectedDevopsPat = path.join(secretsDir, 'devops.pat');
  assertTrue(
    'case3-context-missing-pat-names-file',
    case3ContextErr.message.indexOf(expectedDevopsPat) !== -1,
    'error did not name ' + expectedDevopsPat + ': ' + case3ContextErr.message,
  );
  assertTrue('case3-context-no-network-call', requestLog.length === 0, 'a request reached the stub despite the missing-PAT fail-stop');

  // Same missing-PAT case through the OTHER family (comments_list /
  // gitlab-context.cjs via handler-utils.withClient()) — this family
  // converts the thrown GitlabTokenError into a normal isError:true RESULT
  // rather than propagating it (handler-utils.cjs's own documented
  // behaviour: "any other error with a string message is surfaced ... as a
  // refused tool RESULT"), so the assertion shape differs from the
  // context.cjs case above on purpose, not by oversight.
  requestLog.length = 0;
  const commentsRes3 = await commentsList.handler({ taskIid: 42 });
  assertTrue('case3-gitlabcontext-missing-pat-is-error-result', commentsRes3.isError === true, JSON.stringify(commentsRes3));
  assertTrue(
    'case3-gitlabcontext-missing-pat-names-file',
    commentsRes3.content[0].text.indexOf(expectedDevopsPat) !== -1,
    commentsRes3.content[0].text,
  );
  assertTrue('case3-gitlabcontext-no-network-call', requestLog.length === 0, 'a request reached the stub despite the missing-PAT fail-stop');

  // =====================================================================
  // Case 4 + 5: role fixed at process launch — a call argument naming a
  // role has no effect, and no code path can select a credential the
  // declared role does not own.
  // =====================================================================

  // ---- 4a/5a: STRUCTURAL sweep. createClient() is a direct import in
  // exactly two files anywhere under tooling/mcp-gitlab/ — every other
  // *.cjs file (every auto-discovered top-level tool, every tools/lib/
  // helper except handler-utils.cjs) must not even mention the string.
  const TRUSTED_CREATE_CLIENT_FILES = [
    path.join(mcpDir, 'context.cjs'),
    path.join(toolsDir, 'lib', 'handler-utils.cjs'),
  ];

  function listCjsFilesRecursive(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...listCjsFilesRecursive(full));
      } else if (entry.name.endsWith('.cjs')) {
        out.push(full);
      }
    }
    return out;
  }

  // Strips /* ... */ block comments and // line comments before searching
  // — a plain substring/regex match against the raw file text would flag
  // labels.cjs's own header PROSE, which literally contains the text
  // "createClient()" in a sentence describing what the client IS, never
  // importing or calling it. Good enough for this codebase's own source
  // (no legitimate "//" inside a string literal that happens to contain
  // "createClient" elsewhere) without pulling in a real JS parser for one
  // structural sweep.
  function stripComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  }
  // An ACTUAL reference to createClient as a function: either a call
  // ("createClient(" / "gitlab.createClient(") or a destructuring import
  // ("{ createClient }" / "{ createClient, ... }").
  const CREATE_CLIENT_USE_RE = /createClient\s*\(|\{\s*createClient\b/;

  // Positive control: the sweep's own regex genuinely matches BOTH trusted
  // files (never a vacuously-passing sweep whose regex happens to match
  // nothing at all, in trusted or untrusted files alike).
  for (const f of TRUSTED_CREATE_CLIENT_FILES) {
    const trustedText = stripComments(fs.readFileSync(f, 'utf8'));
    assertTrue(
      'case4-structural-positive-control-' + path.basename(f),
      CREATE_CLIENT_USE_RE.test(trustedText),
      'the sweep regex does not even match its own trusted file ' + f + ' — the sweep is vacuous',
    );
  }

  const allMcpFiles = listCjsFilesRecursive(mcpDir).filter((f) => path.basename(f) !== 'gitlab.cjs');
  let untrustedCreateClientHit = null;
  for (const f of allMcpFiles) {
    if (TRUSTED_CREATE_CLIENT_FILES.includes(f)) continue;
    const text = stripComments(fs.readFileSync(f, 'utf8'));
    if (CREATE_CLIENT_USE_RE.test(text)) {
      untrustedCreateClientHit = f;
      break;
    }
  }
  assertTrue(
    'case4-structural-createclient-only-in-trusted-files',
    untrustedCreateClientHit === null,
    'unexpected createClient reference outside the two trusted resolvers: ' + untrustedCreateClientHit,
  );

  // ---- 4b/5b: arity — the only argument surface either resolver has is
  // an optional test-only env override, never reachable from a real
  // "tools/call" (every production call site invokes both with zero
  // arguments, asserted immediately below by grepping the SAME file set).
  assertEq('case4-getclient-arity-zero', ctxLib.getClient.length, 0);
  assertEq('case4-context-resolvecontext-arity-zero', ctxLib.resolveContext.length, 0);

  let nonEmptyResolveContextCall = null;
  const RESOLVE_CONTEXT_CALL_RE = /resolveContext\(\s*[^)\s]/;
  for (const f of allMcpFiles) {
    if (f === path.join(toolsDir, 'lib', 'gitlab-context.cjs')) continue; // defines it, does not call it
    const text = fs.readFileSync(f, 'utf8');
    if (RESOLVE_CONTEXT_CALL_RE.test(text)) {
      nonEmptyResolveContextCall = f;
      break;
    }
  }
  assertTrue(
    'case4-structural-resolvecontext-always-called-bare',
    nonEmptyResolveContextCall === null,
    'resolveContext() called with a non-empty argument list outside its own definition: ' + nonEmptyResolveContextCall,
  );

  // ---- 4c: LIVE — smuggled role/host/projectId/secretsDir have no effect
  // on the context.cjs family (branch_get).
  requestLog.length = 0;
  clearEnv();
  setEnv(host, 'coder', secretsDir);
  const smuggledBranchRes = await branchGet.handler({
    name: 'task/1-x',
    role: 'architect',
    host: 'http://127.0.0.1:1', // would refuse a real connection if ever used
    projectId: 999999,
    secretsDir: '/nonexistent/should/never/be/read',
  });
  assertTrue('case4-smuggled-args-branch-get-still-ok', smuggledBranchRes.isError === false, JSON.stringify(smuggledBranchRes));
  assertEq('case4-smuggled-args-still-coder-token', requestLog[requestLog.length - 1].privateToken, CODER_TOKEN);
  assertEq(
    'case4-smuggled-args-still-real-project-path',
    requestLog[requestLog.length - 1].path,
    `/api/v4/projects/${PROJECT_ID}/repository/branches/task%2F1-x`,
  );

  // ---- 4d: LIVE — same proof for the gitlab-context.cjs family
  // (comments_list): a smuggled "role" is not even in this tool's own
  // inputSchema, and is unread regardless.
  requestLog.length = 0;
  clearEnv();
  setEnv(host, 'architect', secretsDir);
  const smuggledCommentsRes = await commentsList.handler({ taskIid: 42, role: 'coder' });
  assertTrue('case4-smuggled-args-comments-list-still-ok', smuggledCommentsRes.isError === false, JSON.stringify(smuggledCommentsRes));
  assertEq('case4-smuggled-args-comments-list-still-architect-token', requestLog[requestLog.length - 1].privateToken, ARCHITECT_TOKEN);

  // ---- 5c: sharpest live case — the DECLARED role's own PAT is absent
  // while a DIFFERENT, more-privileged role's PAT sits right next to it in
  // the very same secretsDir. Every call must still fail-stop, and the
  // stub must NEVER see architect's token during this case.
  requestLog.length = 0;
  clearEnv();
  setEnv(host, 'coder', path.join(workDir, 'secrets-coder-missing'));
  fs.mkdirSync(process.env.MCP_GITLAB_SECRETS_DIR, { recursive: true });
  fs.writeFileSync(path.join(process.env.MCP_GITLAB_SECRETS_DIR, 'architect.pat'), ARCHITECT_TOKEN + '\n', 'utf8');
  // coder.pat deliberately NOT written here.

  let case5BranchThrew = false;
  try {
    const { client } = ctxLib.getClient();
    await client.rest({ method: 'GET', path: `/projects/${PROJECT_ID}/repository/branches/task%2F1-x` });
  } catch (e) {
    case5BranchThrew = true;
  }
  assertTrue('case5-declared-role-missing-pat-fails-even-with-stronger-role-present', case5BranchThrew, 'expected a fail-stop');

  const case5CommentsRes = await commentsList.handler({ taskIid: 42 });
  assertTrue(
    'case5-gitlabcontext-declared-role-missing-pat-is-error-result',
    case5CommentsRes.isError === true,
    JSON.stringify(case5CommentsRes),
  );

  const architectTokenLeaked = requestLog.some((r) => r.privateToken === ARCHITECT_TOKEN);
  assertTrue(
    'case5-architect-token-never-used-for-declared-coder-session',
    !architectTokenLeaked,
    'the stronger role\'s token reached the stub even though it was never the declared role',
  );
  assertTrue('case5-no-network-call-at-all', requestLog.length === 0, 'a request reached the stub despite both fail-stops');

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-identity.test.sh cases passed (role->PAT resolution via both context.cjs and ' +
      'gitlab-context.cjs, fail-stop on an undeclared role (unset + not-in-ROLES) with no network call, ' +
      'fail-stop on a missing PAT file for a recognized role with no network call, structural sweep proving ' +
      'createClient() is reachable only from the two trusted zero-argument resolvers, a smuggled role/host/' +
      'projectId/secretsDir call argument having no effect in either tool family, and a declared role whose ' +
      'own PAT is absent failing closed even with a stronger role\'s PAT sitting in the same secretsDir)\n',
  );
}

main().catch((e) => {
  server.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

MCP_DIR="$MCP_DIR" TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
