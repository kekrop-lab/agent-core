// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/variable-set.cjs — `variable_set` (#288). Create-or-update (upsert)
 * ONE CI/CD variable by key: probes with a GET first (the same
 * `probeStatus`-on-404 idiom `tag_create.cjs`/`release-create.cjs` already
 * use, just inverted — those two REFUSE on an existing name, this one
 * UPDATES it, because "set" is meant as an idempotent upsert, not a
 * refuse-on-collision create); `POST` when the key does not exist yet,
 * `PUT` when it does. Architect-only, same rationale as the whole
 * variable-* family — see `variable-list.cjs`'s own header for the shared
 * bare-403 reasoning `withPermissionFloorHint` rewrites,
 * not repeated in full here. This is the release-path operation #288 itself
 * names as the reason this family exists at all (provisioning
 * `CONTRACT_CHECK_TOKEN`, the variable a sibling Task's job now requires
 * with no server-side way to set it).
 *
 * `key` is checked against GitLab's own accepted key shape before any
 * network call, same as `variable_get`'s own check (kept as a SEPARATE
 * local constant, not imported from that file — this module's inputs are
 * validated independently, deliberately, the same way `tag_create.cjs` and
 * `release-create.cjs` each keep their own tag-name validation call rather
 * than sharing one probe helper across files).
 *
 * THE STORED VALUE IS NEVER ECHOED BACK IN THIS TOOL'S OWN RESULT — on the
 * success path deliberately (the caller already knows the value it just
 * sent; printing it a second time into the tool result, and this session's
 * own transcript, buys nothing and needlessly re-exposes a secret that may
 * be `masked` for exactly the opposite reason), and on every ERROR path this
 * handler's own two `client.rest()` calls can throw through — the probe-GET
 * error, the write POST/PUT error, the verification re-fetch's own GET
 * failing outright, and a verification mismatch — enforced by
 * `sanitizeVariableWriteError()` below (found missing for the error paths by
 * review; see this Task's own rework history). That function drops GitLab's
 * raw response body ENTIRELY for a write/probe HTTP error rather than merely
 * redacting the known value inside it — a server can truncate, escape, or
 * case-fold whatever it echoes back, and a partial echo is still a leak a
 * literal-string scrub alone cannot catch — and separately redacts the
 * `expected`/`actual` properties a verification-mismatch error carries.
 * **Residual limit, stated plainly:** this closes every path this handler's
 * own two network calls can throw through; it does not protect a value that
 * leaves through a channel this module does not control — e.g. if
 * `asToolResult` (context.cjs) is ever changed to serialize error properties
 * beyond `message`/`statusCode`, or a future logging path reads a live error
 * object before it reaches this handler's own catch. The write IS still
 * verified — `client.rest`'s own `verify` re-fetches the stored value and
 * compares it against what was sent internally (gitlab.cjs's
 * `performVerification`); only the PASS/FAIL outcome, never the value
 * itself, reaches this module's return. `transform: stripCR` (not the note-body default,
 * `predictStoredValue`) is the same conservative choice `release-create.cjs`
 * already made for a field this project has not empirically verified against
 * a live instance (and, per this Task's own instruction, must not — a live
 * write to a real project variable is exactly the destructive-enough-to-avoid
 * class this Task was told not to exercise for real): a CI/CD variable value
 * is plausibly stored byte-for-byte, like a Release description, rather than
 * having its trailing newlines stripped like a note body; stripCR is the
 * narrower, safer assumption of the two either way, since it is a strict
 * subset of what predictStoredValue would additionally strip.
 *
 * DELETION IS OUT OF SCOPE FOR THIS WHOLE FAMILY — see `variable-list.cjs`'s
 * own header for the same note; recorded once per module rather than only
 * once anywhere, since a reader may land on any one of the three first.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { stripCR, GitlabRequestError, GitlabVerificationError } = require('../gitlab.cjs');

const VARIABLE_KEY_PATTERN = /^[A-Za-z0-9_]+$/;
const VARIABLE_TYPES = ['env_var', 'file'];

const PERMISSION_FLOOR_HINT =
  'GitLab returned a bare 403 naming no reason. On this instance that is virtually always a PERMISSION ' +
  'FLOOR, not a bad or missing token: GitLab documents Maintainer as the minimum project role for CI/CD ' +
  'variables (measured here as "above Developer" — Developer gets this same bare 403 on both read and ' +
  'write). An execution role never reaches for another role\'s PAT to work around this ' +
  '— escalate to whoever holds Maintainer+ instead (workflow.md §11).';

// Placeholder substituted for a REDACTED variable value — deliberately named
// for what it stands in for (a CI/CD variable's value), not reusing
// gitlab.cjs's own `***REDACTED-TOKEN***` marker, which names a PAT and
// would misdescribe what was actually removed here.
const REDACTED_VALUE = '***REDACTED-VARIABLE-VALUE***';

// Belt-and-braces literal scrub for the ONE catch-all branch of
// sanitizeVariableWriteError() below that still depends on it — every other
// branch drops the carrying field outright rather than relying on this.
function scrubKnownValue(str, value) {
  if (typeof str !== 'string' || !value || str.indexOf(value) === -1) return str;
  return str.split(value).join(REDACTED_VALUE);
}

/**
 * Sanitizes ANY error thrown by this handler's own network calls — the
 * probe GET, the write POST/PUT, and (because it runs inside that SAME
 * `client.rest()` call, per gitlab.cjs's own `performVerification`) the
 * verification re-fetch's own GET failing outright, or a genuine
 * verification mismatch — before it is allowed to propagate into
 * `asToolResult`. See this module's own header for the full rationale and
 * the residual limit this still leaves; summarized at each branch below.
 */
function sanitizeVariableWriteError(err, sentValue) {
  if (err instanceof GitlabVerificationError) {
    // `.message` never included these as text, and `asToolResult` only ever
    // reads `.message`/`.statusCode` — so this class does not leak through
    // TODAY's call chain even unmodified. Overwritten anyway, defensively:
    // both properties carry a real secret (the value that was sent, and the
    // value GitLab actually stored) directly on the error object, not merely
    // inside its message.
    err.expected = REDACTED_VALUE;
    err.actual = REDACTED_VALUE;
    return err;
  }
  if (err instanceof GitlabRequestError) {
    // Drop GitLab's raw response body ENTIRELY rather than merely redacting
    // the known value inside it — a server can truncate, escape, or
    // case-fold whatever it echoes back in a validation message, and a
    // partial echo is still a leak a literal-string scrub cannot catch.
    // What survives is exactly what asToolResult actually needs: method,
    // path, and status code.
    return new GitlabRequestError(
      `GitLab REST ${err.method || '?'} ${err.path || '?'} failed: HTTP ${err.statusCode} ` +
        '(response body withheld for this operation — GitLab\'s raw text can echo the submitted CI/CD ' +
        'variable value back, verbatim or altered; see statusCode for the HTTP outcome)',
      { statusCode: err.statusCode, method: err.method, path: err.path },
    );
  }
  // Any other error shape (a bug, a misconfiguration Error from
  // ctxLib.getClient()) is left alone except for a literal-value scrub of
  // `.message` if present — this is the one branch that still depends on
  // the value appearing unmodified, not a substitute for the two branches
  // above.
  if (err && typeof err.message === 'string') {
    err.message = scrubKnownValue(err.message, sentValue);
  }
  return err;
}

module.exports = {
  name: 'variable_set',
  description:
    'Creates or updates (upsert) one CI/CD variable by key. "key" must match GitLab\'s own accepted key ' +
    'shape (refused otherwise, no network call); "value" is required and never echoed back in the result. ' +
    'Architect-only. No deletion tool exists in this family — see this module\'s own header.',
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Variable key, e.g. "CONTRACT_CHECK_TOKEN".' },
      value: { type: 'string', description: 'Variable value. Required, non-empty.' },
      variableType: { type: 'string', description: '"env_var" (default) or "file".' },
      protected: { type: 'boolean', description: 'Restrict to protected branches/tags. Defaults to false.' },
      masked: { type: 'boolean', description: 'Mask the value in job logs. Defaults to false.' },
      raw: { type: 'boolean', description: 'Disable variable expansion. Defaults to false.' },
      environmentScope: { type: 'string', description: 'Defaults to "*" (all environments).' },
      description: { type: 'string', description: 'Optional free-text description.' },
    },
    required: ['key', 'value'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const key = a.key;
    if (typeof key !== 'string' || !VARIABLE_KEY_PATTERN.test(key)) {
      return ctxLib.refusedResult(
        `variable_set requires a "key" matching ${VARIABLE_KEY_PATTERN} (GitLab's own accepted CI/CD variable key shape), got ${JSON.stringify(key)}`,
      );
    }
    if (typeof a.value !== 'string' || a.value === '') {
      return ctxLib.refusedResult('variable_set requires a non-empty "value"');
    }
    const variableType = typeof a.variableType === 'string' && a.variableType.trim() !== '' ? a.variableType : 'env_var';
    if (!VARIABLE_TYPES.includes(variableType)) {
      return ctxLib.refusedResult(`variable_set "variableType" must be one of ${JSON.stringify(VARIABLE_TYPES)}, got ${JSON.stringify(variableType)}`);
    }
    const environmentScope = typeof a.environmentScope === 'string' && a.environmentScope.trim() !== '' ? a.environmentScope : '*';

    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        // The try/catch below is this handler's own error-sanitization
        // boundary (see sanitizeVariableWriteError()'s own header): it wraps
        // BOTH client.rest() calls this handler makes — the probe GET and
        // the write POST/PUT (which itself embeds the verification
        // re-fetch) — so every error either can throw is sanitized as a
        // single, closed set before it ever reaches withPermissionFloorHint
        // / asToolResult.
        try {
          const { client, projectId } = ctxLib.getClient();
          const variablePath = ctxLib.projectPath(projectId, `/variables/${encodeURIComponent(key)}`);
          const filterQuery = { 'filter[environment_scope]': environmentScope };

          const existing = await ctxLib.probeStatus(
            () => client.rest({ method: 'GET', path: variablePath, query: filterQuery }),
            404,
            null,
          );

          const body = {
            key,
            value: a.value,
            variable_type: variableType,
            protected: a.protected === true,
            masked: a.masked === true,
            raw: a.raw === true,
            environment_scope: environmentScope,
          };
          if (typeof a.description === 'string' && a.description.trim() !== '') {
            body.description = a.description;
          }

          const method = existing === null ? 'POST' : 'PUT';
          const path = existing === null ? ctxLib.projectPath(projectId, '/variables') : variablePath;

          await client.rest({
            method,
            path,
            // GitLab's own PUT contract: when more than one variable shares
            // this key across environment scopes, filter[environment_scope]
            // as a QUERY param picks which one this call updates — the
            // "environment_scope" field inside the body is the value being
            // WRITTEN, a different thing entirely. POST (create) takes no
            // such filter — there is nothing yet to disambiguate.
            query: method === 'PUT' ? filterQuery : undefined,
            body,
            verify: {
              field: 'value',
              expected: a.value,
              transform: stripCR,
              refetch: {
                method: 'GET',
                path: variablePath,
                query: filterQuery,
                extract: (json) => json.value,
              },
            },
          });

          return ctxLib.textResult({
            key,
            action: existing === null ? 'created' : 'updated',
            variableType,
            protected: body.protected,
            masked: body.masked,
            raw: body.raw,
            environmentScope,
          });
        } catch (e) {
          throw sanitizeVariableWriteError(e, a.value);
        }
      }, PERMISSION_FLOOR_HINT),
    );
  },
};
