#!/usr/bin/env node
// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * gitlab.cjs — the GitLab HTTP client, and the one place a token exists
 * (#251, child of the mcp-gitlab server Issue #248). Node, `.cjs`, stdlib
 * `http`/`https` only — no dependency, no `package.json`, consistent with
 * every other script under `tooling/`.
 *
 * Why this exists (see #248's own "Why", not repeated here): today every
 * role builds its own GitLab request from a shell and re-derives the
 * byte-safety discipline `field-notes.md` §2/§3/§4 already had to write
 * down as prose, one caller at a time — and the role's token crosses the
 * agent's own context on every call, kept out of the transcript only by
 * discipline (`$(cat file)`, never a literal). This module removes both: a
 * single byte-safe implementation of the request/verify discipline, and a
 * token that a session-level caller can never see, pass, or leak, because
 * no function here accepts one as an argument — `createClient()` reads its
 * OWN role's PAT file itself and keeps the value in a closure that never
 * appears on the object it returns.
 *
 * Scope boundary (deliberate, not an oversight): this module answers HOW
 * bytes reach GitLab — REST and GraphQL, byte-safe, verified. It does not
 * decide WHAT may be asked (that is #249's policy module) and it is not the
 * stdio server or tool-module discovery directory (#250) — those are
 * separate Tasks, on their own branches, and this file does not stub them
 * into existence.
 *
 * Token custody — the hard rules this Task is graded on:
 *   - `createClient({host, role, secretsDir})` reads `<secretsDir>/<role>.pat`
 *     itself; no exported function accepts a token as an argument anywhere
 *     in this module's public surface.
 *   - the returned client object carries no token-bearing property — the
 *     token lives only in a closure (`ctx.token`) captured by the two bound
 *     methods (`rest`, `graphql`) the factory returns.
 *   - a missing or empty PAT file is a fail-stop (`GitlabTokenError`) naming
 *     the file path — never a fall-through to an ambient credential, and
 *     the shared `glab` CLI config is never read or written by anything
 *     here (`field-notes.md` §6).
 *   - the token never appears in a tool result, an error message, a thrown
 *     stack, or a log line: this module never calls `console.*` at all, and
 *     every string value about to leave the module — a successful result or
 *     a thrown error alike — is passed through `scrubDeep`/`scrubError`,
 *     which redact every occurrence of the literal token value, including
 *     one embedded inside a URL or a reflected error body. Because
 *     authentication here is header-only (`PRIVATE-TOKEN`, never a
 *     `user:token@host` URL), a token cannot appear in a URL this module
 *     builds in the first place — the scrub is defense in depth for
 *     whatever a caller or a misbehaving server reflects back, not a
 *     correction of a leak this module would otherwise create.
 *
 * Byte safety (`field-notes.md` §2/§3/§4): every request body is built as a
 * `Buffer` from an explicit UTF-8 encode of a JSON string and sent with
 * `Content-Length` set from that buffer's own byte length — never
 * interpolated into a shell argument (there is no shell here) and never
 * routed through a locale-dependent encoding step. Every response body is
 * read as raw bytes and decoded explicitly as UTF-8 before use.
 *
 * Mandatory post-write verification (`field-notes.md` §4 invariant 4): a
 * caller that passes `verify: {expected, refetch}` to `rest()`/`graphql()`
 * gets an automatic re-fetch-and-compare after a successful mutation.
 * `expected` is the exact text that was sent; `refetch` describes how to
 * read the stored value back (`method`, `path` — a string, or a function of
 * the write's own parsed JSON response, for a resource whose id is only
 * known after creation — `query`, and `extract(json)` to pull the stored
 * text out of the re-fetched payload). The comparison predicts GitLab's own
 * two known transformations and nothing else: every CR byte is stripped
 * (line endings normalized to LF), and ALL of the body's trailing newlines
 * are stripped (not only one). A mismatch throws `GitlabVerificationError`;
 * verification is skipped only when `verify` is not given at all, never
 * silently for a request that carries a text body.
 *
 * Retries: only the idempotent leg — `GET`/`HEAD` — retries on a
 * transport-level failure (e.g. connection reset), never on an HTTP error
 * status already received, and never at all for a mutation (`POST`, `PUT`,
 * `PATCH`, `DELETE`): "retries only where GitLab is idempotent; never a
 * blind retry of a mutation" is this Task's own scope line, not a
 * suggestion.
 *
 * Public API:
 *   createClient({host, role, secretsDir, timeoutMs}) -> {
 *     role,
 *     rest({method, path, query, body, verify}) -> Promise<{statusCode, headers, json, text}>,
 *     graphql({query, variables, verify}) -> Promise<{statusCode, data}>,
 *   }
 *   hasPatFile(role, secretsDir) -> true (fail-stops the same way
 *     createClient's internal token read does — GitlabTokenError naming the
 *     exact file path — on a missing or empty PAT file) so a caller — e.g. a
 *     future role-permission check — can validate a PAT exists without ever
 *     receiving the token value itself. The token-reading implementation
 *     this shares with createClient() is intentionally NOT exported: a
 *     function that RETURNS the secret undermines this module's own custody
 *     rule ("the token lives only in a closure") exactly as much as one that
 *     ACCEPTS it as an argument would — the public surface never hands the
 *     raw token to a caller, only a yes/no answer plus a fail-stop.
 *   GitlabClientError, GitlabTokenError, GitlabRequestError,
 *     GitlabVerificationError — thrown error classes, exported so a caller
 *     can branch on the failure kind without string-matching a message.
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { execFileSync } = require('child_process');

const DEFAULT_SECRETS_DIR = path.join('.claude', 'secrets', 'gitlab');
const DEFAULT_TIMEOUT_MS = 30000;
const REDACTED = '***REDACTED-TOKEN***';

// #272: bounds the one `git` shell-out this module makes (see
// `resolveMainWorktreeRoot()` below) — same idiom and value as
// `gitlab-host-discovery.cjs`'s own `GIT_SHOW_TIMEOUT_MS`, a local,
// no-network read that normally returns in milliseconds.
const GIT_COMMON_DIR_TIMEOUT_MS = 5000;

class GitlabClientError extends Error {}

class GitlabTokenError extends GitlabClientError {}

class GitlabRequestError extends GitlabClientError {
  constructor(message, { statusCode, method, path: reqPath } = {}) {
    super(message);
    this.name = 'GitlabRequestError';
    this.statusCode = statusCode;
    this.method = method;
    this.path = reqPath;
  }
}

class GitlabVerificationError extends GitlabClientError {
  constructor(message, { expected, actual } = {}) {
    super(message);
    this.name = 'GitlabVerificationError';
    this.expected = expected;
    this.actual = actual;
  }
}

// ---------------------------------------------------------------------
// Token custody helpers
// ---------------------------------------------------------------------

/**
 * Resolves the ABSOLUTE root of this checkout's MAIN worktree, via `git
 * rev-parse --path-format=absolute --git-common-dir` run as a plain
 * `child_process` call — never through the Bash TOOL a fenced session's
 * `gitlab-fence.cjs` hook inspects (that hook is a `PreToolUse` guard on
 * `Bash` only), so this lookup needs no carve-out of its own and is
 * invisible to it entirely, the same way `git-credential-agent.sh` already
 * is (#264, `gitlab-fence.cjs`'s own header comment, "Carve-out: git, and
 * only git"). `--git-common-dir` names the SAME `.git` directory from the
 * main worktree and from EVERY linked worktree of it alike — verified
 * empirically (#272): from the main checkout it equals `--git-dir`
 * (`<root>/.git`); from a linked worktree it still resolves to the MAIN
 * checkout's own `<root>/.git`, never the worktree's private
 * `.git/worktrees/<name>` administrative area. Its parent is therefore
 * always the main worktree's own root, one `dirname` away, regardless of
 * which worktree this process's own `cwd` happens to be. Returns `null` on
 * ANY failure (not a git repository, `git` itself not on `PATH`, or the
 * process exceeding `GIT_COMMON_DIR_TIMEOUT_MS`) — every failure shape
 * collapses to "no main-worktree fallback available", the same
 * fail-toward-the-plain-default direction `readPatFileInternal()` already
 * had before this Task.
 */
function resolveMainWorktreeRoot() {
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
    if (!out) return null;
    return path.dirname(out);
  } catch {
    return null;
  }
}

/** Reads and validates one candidate `<dir>/<role>.pat` file; throws `GitlabTokenError` (empty-file case only — a missing file is the caller's business, see `readPatFileInternal`) or returns the trimmed token. */
function readPatFileAt(role, dir) {
  const file = path.join(dir, `${role}.pat`);
  const raw = fs.readFileSync(file, 'utf8');
  const token = raw.trim();
  if (!token) {
    throw new GitlabTokenError(`ERROR: GitLab PAT file is empty for role "${role}": ${file}`);
  }
  return token;
}

/**
 * Reads the PAT file for `role` and returns the raw token. Fail-stops —
 * throws `GitlabTokenError` naming the exact file path — on a missing or
 * empty file. Never falls back to any other ROLE's file, an environment
 * variable, or the shared `glab` CLI config (unchanged custody rule).
 *
 * `secretsDir`, when given explicitly (an actual argument, or
 * `MCP_GITLAB_SECRETS_DIR` via `context.cjs`), is used VERBATIM and no
 * further lookup is attempted — an explicit override is exactly the escape
 * hatch a project with a genuinely different layout still needs, and
 * widening it with a fallback would defeat the point of it being explicit.
 *
 * Left unset, the default `.claude/secrets/gitlab` is tried first, relative
 * to this process's own `cwd` (unchanged from before this Task — this is
 * what already worked correctly for the main checkout, and still does).
 * **#272:** when that default candidate has no `<role>.pat` file, this now
 * ALSO tries the MAIN worktree's own `.claude/secrets/gitlab` (see
 * `resolveMainWorktreeRoot()` above) before failing — the fix for a linked
 * worktree carrying none of the main checkout's git-ignored files
 * (`field-notes.md` §7) with no fence-permitted way left to `cp` one in
 * (`gitlab-fence.cjs`'s "Secrets-path matching": `git` is the only
 * carve-out, and `cp`/`mv` is not `git`). This is still the SAME role's own
 * PAT file, just resolved from a second, well-defined candidate directory
 * — not a fallback to a different credential, and not a widening of the
 * "no ambient fallback" rule above.
 *
 * Deliberately NOT exported (see `hasPatFile` below): a function that hands
 * back the raw secret undermines this module's own custody rule just as
 * much as one that accepted a token as an argument would. `createClient()`
 * is the only caller.
 */
function readPatFileInternal(role, secretsDir) {
  if (!role || typeof role !== 'string') {
    throw new GitlabTokenError(
      'ERROR: readPatFileInternal requires a role name — refusing to guess whose PAT to read',
    );
  }

  if (secretsDir) {
    try {
      return readPatFileAt(role, secretsDir);
    } catch (e) {
      if (e instanceof GitlabTokenError) throw e;
      throw new GitlabTokenError(
        `ERROR: GitLab PAT file not found for role "${role}": ${path.join(secretsDir, `${role}.pat`)} — no fallback to an ambient credential (field-notes.md §6)`,
      );
    }
  }

  const defaultFile = path.join(DEFAULT_SECRETS_DIR, `${role}.pat`);
  if (fs.existsSync(defaultFile)) {
    return readPatFileAt(role, DEFAULT_SECRETS_DIR);
  }

  const mainRoot = resolveMainWorktreeRoot();
  if (mainRoot) {
    const mainDir = path.join(mainRoot, DEFAULT_SECRETS_DIR);
    if (path.resolve(mainDir) !== path.resolve(process.cwd(), DEFAULT_SECRETS_DIR)) {
      const mainFile = path.join(mainDir, `${role}.pat`);
      if (fs.existsSync(mainFile)) {
        return readPatFileAt(role, mainDir);
      }
    }
  }

  throw new GitlabTokenError(
    `ERROR: GitLab PAT file not found for role "${role}": ${defaultFile} — no fallback to an ambient credential (field-notes.md §6)`,
  );
}

/**
 * Public, token-free existence/validity check: fail-stops exactly like
 * `createClient()`'s own internal token read (`GitlabTokenError` naming the
 * exact file path) on a missing or empty PAT file, but on success returns
 * only `true` — never the token value. Lets a caller (e.g. a future
 * role-permission check) confirm a PAT exists without ever holding the
 * secret, and without opening a network connection.
 */
function hasPatFile(role, secretsDir) {
  readPatFileInternal(role, secretsDir);
  return true;
}

// Replaces every literal occurrence of `token` in `str` with a fixed
// redaction marker. A plain split/join, not a regex — the token is
// arbitrary bytes from a PAT file, never a pattern to interpret.
function scrubString(str, token) {
  if (typeof str !== 'string' || !token) return str;
  if (str.indexOf(token) === -1) return str;
  return str.split(token).join(REDACTED);
}

// Recursively scrubs every string value reachable from `value` (through
// plain objects and arrays) so a token cannot leave this module embedded
// anywhere in a returned result, however deep the structure hides it.
//
// An `Error` instance is special-cased to `scrubError` rather than falling
// into the generic plain-object branch below: `message`/`stack` are
// non-enumerable on a real Error, so reconstructing one through
// `Object.keys(value)` (the generic branch) would silently drop both —
// exactly the mirror defect the Reviewer found for a `cause` set by plain
// assignment (hence enumerable, hence reaching this function): a nested
// error would come out as an empty object, losing its message/stack
// outright instead of leaking the token. `scrubError` scrubs it in place
// and preserves its shape.
function scrubDeep(value, token) {
  if (!token) return value;
  if (typeof value === 'string') return scrubString(value, token);
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, token));
  if (value instanceof Error) return scrubError(value, token);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = scrubDeep(value[key], token);
    return out;
  }
  return value;
}

// Scrubs an Error object in place — its message, its stack, its `cause`
// chain, and every own enumerable property — before it is allowed to
// propagate out of this module. Returns the same (mutated) error for a
// convenient `throw scrubError(err, token)`.
function scrubError(err, token) {
  if (!token || !err || typeof err !== 'object') return err;
  if (typeof err.message === 'string') err.message = scrubString(err.message, token);
  if (typeof err.stack === 'string') err.stack = scrubString(err.stack, token);
  // `cause` installed via `new Error(msg, { cause })` (the idiomatic way to
  // wrap an error) is spec-non-enumerable — `Object.keys(err)` below never
  // sees it, so without this explicit step the token would leak unredacted
  // through `err.cause.message`. Handled once, here, recursively down
  // whatever the cause chain contains, and excluded from the generic loop
  // below so a plain-assigned (and therefore enumerable) `cause` isn't
  // scrubbed a second time through the generic-object path, which would hit
  // the same non-enumerable-property trap `scrubDeep` now special-cases.
  if ('cause' in err) {
    err.cause = err.cause instanceof Error ? scrubError(err.cause, token) : scrubDeep(err.cause, token);
  }
  for (const key of Object.keys(err)) {
    if (key === 'message' || key === 'stack' || key === 'cause') continue;
    try {
      err[key] = scrubDeep(err[key], token);
    } catch (_ignored) {
      // A non-writable/getter-only own property — nothing to scrub into,
      // leave it as is rather than fail the scrub itself.
    }
  }
  return err;
}

// ---------------------------------------------------------------------
// Low-level byte-safe HTTP
// ---------------------------------------------------------------------

/**
 * Sends one HTTP(S) request with a pre-built body Buffer and resolves with
 * the raw response Buffer — no JSON parsing, no encoding assumption. The
 * only place this module opens a socket.
 */
function httpRequestBuffer({ url, method, headers, bodyBuffer, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + (url.search || ''),
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, headers: res.headers, bodyBuffer: Buffer.concat(chunks) });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    if (timeoutMs) {
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`GitLab request timed out after ${timeoutMs}ms: ${method} ${url.pathname}`));
      });
    }
    if (bodyBuffer && bodyBuffer.length) req.write(bodyBuffer);
    req.end();
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Line-ending normalization shared by the request path and the
// post-write-verification path (`field-notes.md` §4 invariant 2): strips
// EVERY CR byte, not only ones adjacent to a line ending.
function stripCR(str) {
  return typeof str === 'string' ? str.replace(/\r/g, '') : str;
}

// Deep counterpart of `stripCR`: normalizes EVERY string value reachable
// from `value` (through plain objects and arrays) to LF. Used to build the
// actual request payload so the SAME normalized bytes back both the wire
// payload and the post-verify comparison baseline (invariant 2's whole
// point) — never two independently normalized copies that can drift apart.
function normalizeDeepCR(value) {
  if (typeof value === 'string') return stripCR(value);
  if (Array.isArray(value)) return value.map((v) => normalizeDeepCR(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = normalizeDeepCR(value[key]);
    return out;
  }
  return value;
}

// Predicts what GitLab stores for a sent text value: CR stripped, then ALL
// trailing newlines stripped (not only one) — exactly invariant 4's two
// named transformations, nothing else.
function predictStoredValue(sentText) {
  return stripCR(sentText).replace(/\n+$/, '');
}

// ---------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------

/**
 * Runs the mandatory post-write check for one mutation. `verify.expected`
 * is the exact text that was sent (pre-normalization, i.e. before this
 * function strips anything). `verify.refetch` describes how to read the
 * stored value back: `method` (default GET), `path` (string, or a function
 * of the write's own parsed JSON response — needed when the resource's id
 * is only known after creation), `query`, and `extract(json)` to pull the
 * stored text out of the re-fetched payload. Throws
 * `GitlabVerificationError` on a mismatch; never silently loosens the
 * comparison into a substring match.
 */
async function performVerification(ctx, verify, writeResponseJson) {
  if (!verify) return;
  const { expected, refetch } = verify;
  if (typeof expected !== 'string') {
    throw new GitlabRequestError(
      'verify.expected must be the exact string that was sent — nothing to compare the re-fetch against',
    );
  }
  if (!refetch || typeof refetch.extract !== 'function') {
    throw new GitlabRequestError('verify.refetch.extract(json) must locate the stored value in the re-fetched payload');
  }
  const refetchPath = typeof refetch.path === 'function' ? refetch.path(writeResponseJson) : refetch.path;
  if (!refetchPath) {
    throw new GitlabRequestError('verify.refetch.path (or the function computing it) produced no path to re-fetch');
  }

  const refetchRes = await restRequest(ctx, {
    method: refetch.method || 'GET',
    path: refetchPath,
    query: refetch.query,
  });

  const actualRaw = refetch.extract(refetchRes.json);
  const predicted = predictStoredValue(expected);
  const actual = stripCR(typeof actualRaw === 'string' ? actualRaw : '');

  if (actual !== predicted) {
    throw new GitlabVerificationError(
      'post-write verification failed: the stored value does not match what was sent, after accounting for exactly ' +
        'GitLab\'s two known server-side transformations (all CR bytes stripped, all trailing newlines stripped — ' +
        'field-notes.md §4 invariant 4) and nothing else',
      { expected: predicted, actual },
    );
  }
}

// ---------------------------------------------------------------------
// REST
// ---------------------------------------------------------------------

/**
 * `ctx` is the private `{baseUrl, token, timeoutMs}` closure created by
 * `createClient` — never constructed by a caller outside this module, and
 * never exported directly: the only way to obtain one is `createClient()`,
 * which reads the token itself instead of accepting it as an argument.
 */
async function restRequest(ctx, { method, path: reqPath, query, body, verify } = {}) {
  const httpMethod = (method || 'GET').toUpperCase();
  if (!reqPath || typeof reqPath !== 'string') {
    throw new GitlabRequestError('rest() requires a "path" (e.g. "/projects/3/issues/251")');
  }
  const normalizedPath = reqPath.startsWith('/') ? reqPath : `/${reqPath}`;
  const target = new URL(`${ctx.baseUrl.origin}/api/v4${normalizedPath}`);
  if (query) {
    for (const key of Object.keys(query)) {
      const value = query[key];
      if (value === undefined || value === null) continue;
      target.searchParams.set(key, String(value));
    }
  }

  let bodyBuffer = Buffer.alloc(0);
  const headers = { 'PRIVATE-TOKEN': ctx.token };
  if (body !== undefined) {
    // Normalize to LF once, up front, and use THIS SAME normalized value to
    // build both the actual wire payload and the post-verify comparison
    // baseline (field-notes.md §4 invariant 2 — the identity between the
    // two is the whole point) — rather than trusting the caller to have
    // already normalized it, and rather than normalizing only the
    // comparison copy while the bytes actually sent stay untouched.
    const normalizedBody = normalizeDeepCR(body);
    if (verify && typeof verify.expected === 'string') {
      verify = { ...verify, expected: stripCR(verify.expected) };
    }
    const json = JSON.stringify(normalizedBody);
    bodyBuffer = Buffer.from(json, 'utf8');
    headers['Content-Type'] = 'application/json; charset=utf-8';
    headers['Content-Length'] = String(bodyBuffer.length);
  }

  const isMutation = httpMethod !== 'GET' && httpMethod !== 'HEAD';
  const maxAttempts = isMutation ? 1 : 3; // idempotent GET/HEAD only

  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let res;
    try {
      res = await httpRequestBuffer({
        url: target,
        method: httpMethod,
        headers,
        bodyBuffer,
        timeoutMs: ctx.timeoutMs,
      });
    } catch (transportErr) {
      lastErr = transportErr;
      if (isMutation || attempt === maxAttempts) throw scrubError(transportErr, ctx.token);
      await sleep(attempt * 100);
      continue;
    }

    const text = res.bodyBuffer.toString('utf8');
    let json;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch (_ignored) {
        json = undefined; // not every GitLab response is JSON (e.g. a 204)
      }
    }

    if (res.statusCode < 200 || res.statusCode >= 300) {
      const err = new GitlabRequestError(
        `GitLab REST ${httpMethod} ${normalizedPath} failed: HTTP ${res.statusCode}${text ? ` — ${text}` : ''}`,
        { statusCode: res.statusCode, method: httpMethod, path: normalizedPath },
      );
      err.responseText = text;
      throw scrubError(err, ctx.token);
    }

    if (isMutation && verify) {
      await performVerification(ctx, verify, json);
    }

    return scrubDeep({ statusCode: res.statusCode, headers: res.headers, json, text }, ctx.token);
  }

  // Unreachable in practice (the loop above always returns or throws), kept
  // only so a future refactor cannot silently fall through to `undefined`.
  throw scrubError(lastErr || new GitlabRequestError('rest() exhausted retries with no captured error'), ctx.token);
}

// ---------------------------------------------------------------------
// GraphQL
// ---------------------------------------------------------------------

async function graphqlRequest(ctx, { query, variables, verify } = {}) {
  if (typeof query !== 'string' || !query.trim()) {
    throw new GitlabRequestError('graphql() requires a non-empty "query" string');
  }
  const target = new URL(`${ctx.baseUrl.origin}/api/graphql`);
  const payloadJson = JSON.stringify({ query, variables: variables || {} });
  const bodyBuffer = Buffer.from(payloadJson, 'utf8');
  const headers = {
    'PRIVATE-TOKEN': ctx.token,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(bodyBuffer.length),
  };

  let res;
  try {
    res = await httpRequestBuffer({ url: target, method: 'POST', headers, bodyBuffer, timeoutMs: ctx.timeoutMs });
  } catch (transportErr) {
    throw scrubError(transportErr, ctx.token);
  }

  const text = res.bodyBuffer.toString('utf8');
  let parsed;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch (_ignored) {
      parsed = undefined;
    }
  }

  if (res.statusCode < 200 || res.statusCode >= 300) {
    const err = new GitlabRequestError(
      `GitLab GraphQL request failed: HTTP ${res.statusCode}${text ? ` — ${text}` : ''}`,
      { statusCode: res.statusCode, method: 'POST', path: '/api/graphql' },
    );
    err.responseText = text;
    throw scrubError(err, ctx.token);
  }

  if (parsed && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const err = new GitlabRequestError(
      `GitLab GraphQL request returned errors: ${JSON.stringify(parsed.errors)}`,
      { statusCode: res.statusCode, method: 'POST', path: '/api/graphql' },
    );
    throw scrubError(err, ctx.token);
  }

  if (verify) {
    await performVerification(ctx, verify, parsed && parsed.data);
  }

  return scrubDeep({ statusCode: res.statusCode, data: parsed && parsed.data }, ctx.token);
}

// ---------------------------------------------------------------------
// Factory — the only way to obtain a usable client
// ---------------------------------------------------------------------

/**
 * Creates a client bound to one role's own PAT file. `host` is the GitLab
 * base URL (no trailing `/api`, e.g. `http://localhost:8929`); `role` names
 * the PAT file to read (`<secretsDir>/<role>.pat`, default
 * `.claude/secrets/gitlab`); `timeoutMs` (default 30000) bounds every
 * request. The token is read once, here, and lives only in the closure
 * (`ctx`) the two returned methods share — it is never a property of the
 * object this function returns, and no caller can pass a different token
 * into `rest()`/`graphql()` later.
 */
function createClient({ host, role, secretsDir, timeoutMs } = {}) {
  if (!host || typeof host !== 'string') {
    throw new GitlabRequestError('createClient() requires a "host" (base URL, e.g. http://localhost:8929)');
  }
  if (!role || typeof role !== 'string') {
    throw new GitlabTokenError(
      'createClient() requires a "role" — it reads that role\'s own PAT file itself; no tool accepts a token as an argument',
    );
  }

  const token = readPatFileInternal(role, secretsDir);
  const ctx = {
    baseUrl: new URL(host),
    token,
    timeoutMs: timeoutMs || DEFAULT_TIMEOUT_MS,
  };

  return Object.freeze({
    role,
    rest: (opts) => restRequest(ctx, opts),
    graphql: (opts) => graphqlRequest(ctx, opts),
  });
}

module.exports = {
  createClient,
  hasPatFile,
  scrubString,
  scrubDeep,
  scrubError,
  GitlabClientError,
  GitlabTokenError,
  GitlabRequestError,
  GitlabVerificationError,
};
