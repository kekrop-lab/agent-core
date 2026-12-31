#!/usr/bin/env node
// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * gitlab.cjs — the GitLab HTTP client, and the one place a token exists
 * (#251, child of the mcp-gitlab server Issue #248). Node, `.cjs`, stdlib
 * `http`/`https` only — no dependency, no `package.json`, consistent with
 * every other script under `tooling/`.
 *
 * Why this exists (see #248's own "Why", not repeated here): today every
 * role builds its own GitLab request from a shell and re-derives the
 * byte-safety discipline (the shell-era version of what this
 * module does), one caller at a time — and the role's token crosses the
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
 * Byte safety: every request body is built as a
 * `Buffer` from an explicit UTF-8 encode of a JSON string and sent with
 * `Content-Length` set from that buffer's own byte length — never
 * interpolated into a shell argument (there is no shell here) and never
 * routed through a locale-dependent encoding step. Every response body is
 * read as raw bytes and decoded explicitly as UTF-8 before use.
 *
 * Mandatory post-write verification (this module's own performVerification(), below): a
 * caller that passes `verify` to `rest()`/`graphql()` gets an automatic
 * re-fetch-and-compare after a successful mutation. Two shapes are accepted:
 *   - single-field: `{expected, refetch}` — `expected` is the exact text
 *     that was sent; `refetch` describes how to read the stored value back
 *     (`method`, `path` — a string, or a function of the write's own parsed
 *     JSON response, for a resource whose id is only known after creation —
 *     `query`, and `extract(json)` to pull the stored text out of the
 *     re-fetched payload).
 *   - multi-field, ONE re-fetch, several comparisons: `{refetch: {method,
 *     path, query}, checks: [{field, expected, extract, transform}, ...]}` —
 *     `refetch` carries no `extract` of its own (each check has its own);
 *     used when a single call changes more than one text field (e.g.
 *     `mr_update`'s combined title+description) and both must be verified
 *     without a second round trip, since the re-fetch already returns the
 *     whole object.
 * By default the comparison predicts GitLab's own two known transformations
 * for a note-body-shaped field and nothing else (`predictStoredValue`):
 * every CR byte is stripped (line endings normalized to LF), and ALL of the
 * body's trailing newlines are stripped (not only one). **This default does
 * NOT hold for every field** — established empirically against a live
 * instance (Task #282): an Issue/Task description follows it exactly, a
 * Milestone title strips only trailing newlines (CR is preserved server-side,
 * which never matters in practice since this module already strips CR from
 * every outgoing body before it reaches the wire), and a Release description
 * and a Milestone description get NEITHER transformation — GitLab stores
 * them byte-for-byte. A check whose field does not follow the default names
 * its own `transform(expected) -> predictedStoredText` function; omitting it
 * means "this field behaves like a note body". A mismatch throws
 * `GitlabVerificationError`; verification is skipped only when `verify` is
 * not given at all, never silently for a request that carries a text body.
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
 *     download({path, destFile}) -> Promise<{statusCode, bytes, text}> (streams a 2xx body to destFile),
 *   }
 *   restPaginated(client, reqPath, query, {perPage, maxPages, onExhaustion}) -> Promise<array>
 *     (#327) follows a REST list endpoint's `page`/`per_page` to the end and
 *     returns the concatenated array, so a caller never receives a silently
 *     partial page shaped exactly like a complete one; throws rather than
 *     truncating if `maxPages` (default 20, 2000 rows at the default
 *     `perPage` of 100) is exhausted — unless the caller opts into
 *     `onExhaustion: 'return'` (default `'throw'`), which returns whatever
 *     was accumulated so far instead: a deliberate, explicit, non-throwing
 *     bounded-window mode for a caller who genuinely wants "the newest N
 *     rows" and never claims completeness in the first place, so exhausting
 *     a small bound is not an error to raise for it. Every existing caller
 *     that never passes `onExhaustion` keeps today's throw contract
 *     byte-for-byte. Takes an already-built client, not a
 *     token — same shape as `tools/lib/mr-support.cjs`'s own `fetchAllPages`.
 *     End-of-list is READ, not inferred (#343): the walk stops on GitLab's
 *     own `X-Next-Page` response header coming back empty, never on a page
 *     being merely shorter than the requested `per_page` — the server is
 *     never obligated to honour that number, so a page shorter than asked
 *     for is not proof it was the last one. A response carrying no usable
 *     `X-Next-Page` header (absent, or present but not a plain integer) is a
 *     fail-stop naming the endpoint and page, on purpose: silently falling
 *     back to the old length comparison would reinstate the exact silent
 *     truncation this function exists to close.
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

/**
 * Streams a GET response body straight to `destFile` (never buffered whole in
 * memory) and resolves with the byte count. A non-2xx answer is read as text
 * instead (bounded) and nothing is written. A redirect (GitLab hands artifact
 * downloads to object storage) is followed up to MAX_REDIRECTS times; the
 * PRIVATE-TOKEN header is sent only to the origin the call started at, never
 * to a redirect target on another origin.
 */
const MAX_REDIRECTS = 5;
const MAX_ERROR_BODY_BYTES = 64 * 1024;
function httpDownload({ url, headers, destFile, timeoutMs, redirects = 0 }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    let out = null;
    // ONE failure path for every way a download can die (response error, write error, idle timeout, a connection
    // closed before the body completed): close the write stream and remove the partial file, so neither a file
    // handle nor a half-written file outlives the call.
    let failed = false;
    const fail = (e) => {
      // A dying connection fires several error events (request and response); only the first one drives cleanup.
      if (failed) return;
      failed = true;
      if (out) {
        const dying = out;
        out = null;
        // destroy() does not cancel a still-pending open: the file can be created after destroy() returns, so
        // removing it right away would miss it. Remove only once the stream reports close, then reject.
        dying.once('close', () => {
          try {
            fs.rmSync(destFile, { force: true });
          } catch (_ignored) {
            // best effort: the partial file sits in a scratch location the caller cleans up too
          }
          reject(e);
        });
        dying.destroy();
        return;
      }
      reject(e);
    };
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + (url.search || ''),
        method: 'GET',
        headers,
      },
      (res) => {
        const status = res.statusCode;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirects >= MAX_REDIRECTS) {
            reject(new GitlabRequestError(`GitLab download exceeded ${MAX_REDIRECTS} redirects: GET ${url.pathname}`));
            return;
          }
          // The Location header is network input: a malformed or non-http(s) target is a refusal, never a throw
          // out of this event handler (which would end the whole server process).
          let next;
          try {
            next = new URL(res.headers.location, url);
          } catch (_ignored) {
            reject(new GitlabRequestError(`GitLab download: invalid redirect Location for GET ${url.pathname}`));
            return;
          }
          if (next.protocol !== 'http:' && next.protocol !== 'https:') {
            reject(new GitlabRequestError(`GitLab download: redirect to a non-http(s) target refused for GET ${url.pathname}`));
            return;
          }
          const nextHeaders = next.origin === url.origin ? headers : {};
          resolve(httpDownload({ url: next, headers: nextHeaders, destFile, timeoutMs, redirects: redirects + 1 }));
          return;
        }
        if (status < 200 || status >= 300) {
          const chunks = [];
          let size = 0;
          res.on('data', (c) => {
            if (size < MAX_ERROR_BODY_BYTES) chunks.push(c);
            size += c.length;
          });
          res.on('end', () => resolve({ statusCode: status, headers: res.headers, bytes: 0, bodyText: Buffer.concat(chunks).toString('utf8') }));
          res.on('error', reject);
          return;
        }
        out = fs.createWriteStream(destFile);
        const sink = out;
        let bytes = 0;
        res.on('data', (c) => {
          bytes += c.length;
        });
        res.on('error', fail);
        sink.on('error', fail);
        sink.on('finish', () => {
          if (out === sink) resolve({ statusCode: status, headers: res.headers, bytes, bodyText: '' });
        });
        res.pipe(sink);
      },
    );
    req.on('error', fail);
    if (timeoutMs) {
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`GitLab request timed out after ${timeoutMs}ms: GET ${url.pathname}`));
      });
    }
    req.end();
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Line-ending normalization shared by the request path and the
// post-write-verification path: strips EVERY CR byte, not only ones
// adjacent to a line ending.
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

// Predicts what GitLab stores for a sent text value THAT FOLLOWS THE
// NOTE-BODY RULE: CR stripped, then ALL trailing newlines stripped (not
// only one) — invariant 4's two named transformations, nothing else. This
// is the DEFAULT prediction, not a universal one: established empirically
// against a live instance (Task #282), it holds for a note body and for an
// Issue/Task description, but NOT for every text field GitLab stores (see
// the module header's own "Mandatory post-write verification" section for
// the full empirical breakdown). A check for a field that behaves
// differently passes its own `transform` instead of relying on this one.
function predictStoredValue(sentText) {
  return stripCR(sentText).replace(/\n+$/, '');
}

// ---------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------

/**
 * Runs the mandatory post-write check for one mutation. Accepts either the
 * single-field shape (`verify.expected` + `verify.refetch.extract`) or the
 * multi-field shape (`verify.checks: [{field, expected, extract, transform}]`
 * + `verify.refetch` with no `extract` of its own) — see the module header
 * for the full shape description and when to use which. Either way, ONE
 * re-fetch is made and every check compares against the SAME re-fetched
 * payload — the multi-field shape exists specifically so a caller changing
 * more than one text field in one mutation (e.g. `mr_update`'s combined
 * title+description) can verify all of them without a second round trip.
 * Each check's `expected` is the exact text that was sent (pre-normalization,
 * i.e. before this function's own transform strips anything); a check
 * without its own `transform` is predicted with `predictStoredValue` (the
 * note-body rule — see that function's own header for why this is a default,
 * not a universal). Throws `GitlabVerificationError` on the FIRST mismatch;
 * never silently loosens the comparison into a substring match.
 */
async function performVerification(ctx, verify, writeResponseJson) {
  if (!verify) return;
  const refetch = verify.refetch;
  if (!refetch || typeof refetch !== 'object') {
    throw new GitlabRequestError('verify.refetch must describe how to re-fetch the stored value');
  }
  const checks = Array.isArray(verify.checks)
    ? verify.checks
    : [{ field: verify.field, expected: verify.expected, extract: refetch.extract, transform: verify.transform }];

  for (const check of checks) {
    if (typeof check.expected !== 'string') {
      throw new GitlabRequestError(
        'verify.expected (or each verify.checks[].expected) must be the exact string that was sent — nothing to compare the re-fetch against',
      );
    }
    if (typeof check.extract !== 'function') {
      throw new GitlabRequestError(
        'verify.refetch.extract(json) (or each verify.checks[].extract) must locate the stored value in the re-fetched payload',
      );
    }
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

  for (const check of checks) {
    const transform = typeof check.transform === 'function' ? check.transform : predictStoredValue;
    const actualRaw = check.extract(refetchRes.json);
    const predicted = transform(check.expected);
    const actual = stripCR(typeof actualRaw === 'string' ? actualRaw : '');

    if (actual !== predicted) {
      const label = check.field ? ` (field: ${check.field})` : '';
      throw new GitlabVerificationError(
        `post-write verification failed${label}: the stored value does not match what was sent, after accounting ` +
          'for exactly this field\'s own known server-side transformation (not every ' +
          'field follows the note-body rule verbatim, see this module\'s own predictStoredValue) and nothing else',
        { expected: predicted, actual, field: check.field },
      );
    }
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
    // baseline (the identity between the two is the whole point) — rather
    // than trusting the caller to have
    // already normalized it, and rather than normalizing only the
    // comparison copy while the bytes actually sent stay untouched.
    const normalizedBody = normalizeDeepCR(body);
    if (verify) {
      if (typeof verify.expected === 'string') {
        verify = { ...verify, expected: stripCR(verify.expected) };
      }
      if (Array.isArray(verify.checks)) {
        verify = {
          ...verify,
          checks: verify.checks.map((c) => (typeof c.expected === 'string' ? { ...c, expected: stripCR(c.expected) } : c)),
        };
      }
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
    // Directly before the send, a retry included: the caller's gate may refuse it (call-context.cjs).
    if (ctx.beforeRequest) ctx.beforeRequest(isMutation);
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

/**
 * GET `reqPath` and stream the body to `destFile`. Resolves with
 * {statusCode, bytes, text}: `text` is the (bounded) error body for a non-2xx
 * answer, which the caller classifies — unlike rest(), a non-2xx status is
 * returned, not thrown, because an artifact 404 has several distinct causes
 * only the caller can tell apart. The file is written only for a 2xx answer.
 * Transport failures throw, with the token scrubbed.
 */
async function downloadRequest(ctx, { path: reqPath, destFile } = {}) {
  if (!reqPath || typeof reqPath !== 'string') {
    throw new GitlabRequestError('download() requires a "path" (e.g. "/projects/3/jobs/9/artifacts")');
  }
  if (!destFile || typeof destFile !== 'string') {
    throw new GitlabRequestError('download() requires a "destFile"');
  }
  const normalizedPath = reqPath.startsWith('/') ? reqPath : `/${reqPath}`;
  const target = new URL(`${ctx.baseUrl.origin}/api/v4${normalizedPath}`);
  if (ctx.beforeRequest) ctx.beforeRequest(false);
  try {
    const res = await httpDownload({ url: target, headers: { 'PRIVATE-TOKEN': ctx.token }, destFile, timeoutMs: ctx.timeoutMs });
    return scrubDeep({ statusCode: res.statusCode, bytes: res.bytes, text: res.bodyText }, ctx.token);
  } catch (e) {
    throw scrubError(e, ctx.token);
  }
}

/**
 * Fetches EVERY page of a paginated REST LIST endpoint and returns the
 * concatenated array — the canonical fix for #327: GitLab's own REST list
 * endpoints default to 20 rows per page and signal nothing when a response
 * is only the first page of a longer list, so a caller reading `res.json`
 * directly cannot tell a complete history from a truncated one.
 *
 * END-OF-LIST SIGNAL (#343 — read GitLab's own header, never infer from a
 * quantity it never promised to honour). This function used to stop when a
 * page came back shorter than the requested `per_page` — a length
 * comparison, not a signal: nothing obligates a GitLab instance (or a proxy
 * sitting in front of one) to hand back exactly `per_page` rows on every
 * non-final page, and a lower ceiling of the endpoint's own, or a proxy
 * capping the response, would make that comparison end the walk on the very
 * first page, silently — exactly the truncation #327 existed to remove, one
 * level down. #339 tested and disproved that THIS instance does that today
 * (35/35, 21/21, a 100-row control page all honoured the request exactly),
 * but "true here today" is not the same claim as "true everywhere, always".
 * GitLab's REST list responses carry an explicit signal instead — the
 * `X-Next-Page` header: the next page number while more remain, and an
 * EMPTY string on the last page. This function now reads that header and
 * ignores the batch's own length entirely for the termination decision.
 *
 * FAILURE BEHAVIOUR ON A MISSING/UNPARSEABLE HEADER — chosen deliberately,
 * not left to fall through. A response carrying no `X-Next-Page` header at
 * all, or one that is present but not a plain non-negative integer, throws
 * `GitlabRequestError` immediately, naming the endpoint and the page it
 * happened on. The alternative — quietly falling back to the old
 * length-comparison inference when the header is missing — would reinstate
 * the exact hole this rewrite closes, just one call cheaper to trigger: an
 * endpoint or proxy that drops the header is indistinguishable, under that
 * fallback, from one that genuinely caps the page size, and both would then
 * silently truncate exactly as before. A loud, immediate failure is strictly
 * safer for every caller of this function — every one of them already
 * treats "the list could not be verified complete" as fatal (see the
 * maxPages-exhaustion throw below, present since #327) — than a quiet
 * partial answer shaped exactly like a complete one.
 *
 * `client` is any object exposing `rest()` in the shape `createClient()`
 * returns (this function does no client-identity checking of its own — a
 * hand-built stand-in used only by a test oracle works exactly the same
 * way, as long as it also returns realistic `headers`). `reqPath`/`query`
 * are passed straight through to `rest()`, with `page`/`per_page`
 * added/overridden on every call.
 *
 * Bounded at `maxPages` (default 20, i.e. up to 2000 rows at the default
 * `perPage` of 100) as a deliberate safety bound — the same one
 * `labels.cjs`'s own `fetchExistingLabelNames` and
 * `tools/lib/mr-support.cjs`'s own `fetchAllPages` already use for the same
 * reason. Unlike those two, exhausting the bound here THROWS rather than
 * silently returning whatever was fetched so far: returning fewer rows than
 * the endpoint actually holds, with no signal that happened, is exactly the
 * defect this function exists to close, and a bound so generous it is hit
 * in practice is itself a finding worth raising, not something to paper
 * over silently.
 *
 * `opts.onExhaustion` — an explicit, opt-in escape from the throw above,
 * for a caller that wants a deliberate bounded window rather than a
 * verified-complete list. `'throw'` (the default, and the only behaviour
 * this function had before this option existed) is what every pre-existing
 * caller keeps getting, unchanged.
 * `'return'` returns the rows accumulated so far instead of throwing once
 * `maxPages` is exhausted — legitimate ONLY when the caller's own contract
 * never claimed completeness in the first place (e.g. "the newest ~20
 * pipelines"), so there is no silent-partial-list defect to guard against:
 * nothing here was ever promised to be the true end. This does not touch
 * `isLastPage()` / the `X-Next-Page` termination at all — both modes read
 * the identical header-based signal on every page; `onExhaustion` only
 * decides what happens when the loop's own `maxPages` bound runs out before
 * that signal ever said "done".
 */
async function restPaginated(client, reqPath, query, opts) {
  if (!client || typeof client.rest !== 'function') {
    throw new GitlabRequestError('restPaginated() requires a client exposing rest()');
  }
  const perPage = (opts && opts.perPage) || 100;
  const maxPages = (opts && opts.maxPages) || 20;
  const onExhaustion = (opts && opts.onExhaustion) || 'throw';
  if (onExhaustion !== 'throw' && onExhaustion !== 'return') {
    throw new GitlabRequestError(
      `restPaginated() received an unrecognized opts.onExhaustion value ${JSON.stringify(onExhaustion)} — ` +
        "only 'throw' (the default) or 'return' is accepted",
      { path: reqPath, onExhaustion },
    );
  }
  const items = [];
  for (let page = 1; page <= maxPages; page += 1) {
    // eslint-disable-next-line no-await-in-loop -- pagination is inherently sequential
    const res = await client.rest({
      method: 'GET',
      path: reqPath,
      query: Object.assign({}, query, { per_page: perPage, page }),
    });
    const batch = Array.isArray(res.json) ? res.json : [];
    items.push(...batch);
    if (isLastPage(res.headers, reqPath, page)) return items;
  }
  if (onExhaustion === 'return') return items;
  throw new GitlabRequestError(
    `restPaginated() exhausted its ${maxPages}-page safety bound (${maxPages * perPage} rows) fetching ` +
      `${reqPath} without reaching the end of the list — raise maxPages explicitly if that many rows is ` +
      'genuinely expected here; never silently return a partial list',
    { path: reqPath, maxPages, perPage },
  );
}

/**
 * Reads GitLab's own `X-Next-Page` response header (#343) to decide whether
 * `restPaginated`'s walk is done — see that function's own doc comment for
 * the full "why a length comparison is not a signal" reasoning and the
 * deliberate fail-stop this implements. `headers` is the lowercased header
 * map Node's own `http`/`https` client already hands back (`res.headers`),
 * so the lookup key is always `x-next-page`, never a case variant.
 *
 * Returns `true` when the header is present and empty (GitLab's own
 * "no more pages" value) — the walk should stop. Returns `false` when the
 * header is present and holds a plain non-negative integer — more pages
 * remain. Throws when the header is absent entirely, or present but not one
 * of those two shapes: this function has no better signal to fall back on,
 * and guessing would reintroduce the exact silent-truncation hole #343
 * exists to close.
 */
function isLastPage(headers, reqPath, page) {
  const raw = headers && headers['x-next-page'];
  if (raw === '') return true;
  if (typeof raw === 'string' && /^[0-9]+$/.test(raw.trim())) return false;
  throw new GitlabRequestError(
    `restPaginated(): ${reqPath} page ${page} carried no usable "X-Next-Page" response header ` +
      `(got ${JSON.stringify(raw)}) — refusing to fall back to page-length inference, since a server or proxy ` +
      'free to cap the page size below the request would then silently truncate the walk on exactly that ' +
      'inference; this is a loud failure on purpose (see restPaginated\'s own doc comment)',
    { path: reqPath, page, xNextPage: raw },
  );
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

  // Anything but a plain query counts as a change, so a new document shape is refused rather than let through.
  if (ctx.beforeRequest) ctx.beforeRequest(!/^\s*(query\b|\{)/.test(query));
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
 * into `rest()`/`graphql()` later. `beforeRequest(changes)`, when given, is
 * called directly before every request is sent and stops it by throwing.
 */
function createClient({ host, role, secretsDir, timeoutMs, beforeRequest } = {}) {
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
    beforeRequest,
  };

  return Object.freeze({
    role,
    rest: (opts) => restRequest(ctx, opts),
    graphql: (opts) => graphqlRequest(ctx, opts),
    download: (opts) => downloadRequest(ctx, opts),
  });
}

module.exports = {
  createClient,
  restPaginated,
  hasPatFile,
  scrubString,
  scrubDeep,
  scrubError,
  stripCR,
  GitlabClientError,
  GitlabTokenError,
  GitlabRequestError,
  GitlabVerificationError,
};
