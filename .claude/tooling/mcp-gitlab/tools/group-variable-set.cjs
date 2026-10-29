// VENDORED from agent-core@v2.19.0 — do not edit here; open a task in agent-core
/*
 * tools/group-variable-set.cjs — `group_variable_set`. Create-or-update
 * (upsert) ONE group CI/CD variable addressed by (key, environmentScope):
 * a probe GET with `filter[environment_scope]` decides POST (absent) or PUT
 * (present). Opt-in and ancestor-only through `lib/group-guard.cjs`;
 * Architect-only through policy.cjs. Deleting: group_variable_delete.
 *
 * THE VALUE IS NEVER ECHOED OR JOURNALED. The success result carries no
 * value, and every error this handler's own requests can throw is reduced
 * to method/path/status (GitLab's raw body can echo the submitted value,
 * verbatim or altered) before it reaches the tool result — and from there
 * the call journal, which records only the result text.
 *
 * REFUSED BEFORE ANY REQUEST: a key outside GitLab's key shape; an empty
 * value; a `masked` / `maskedAndHidden` value that breaks GitLab's masking
 * rules (the rule is named, the value never quoted).
 *
 * VISIBILITY IS FIXED AT CREATION. `maskedAndHidden` can only be set when
 * the variable is created; on an existing variable GitLab cannot change
 * its visibility, so a call that would (asking for `maskedAndHidden`, or
 * turning `masked` off on a hidden one) is refused with that reason and
 * nothing is written. Update sends only the fields the caller named, so an
 * omitted flag keeps the stored setting (an unnamed `masked` must never
 * silently un-mask a hidden variable).
 *
 * READ-BACK: a variable that is (or becomes) hidden cannot return its value,
 * so the usual value read-back is skipped for it and the result says
 * `verified: false`; every other write is verified by re-fetching the value.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { stripCR, GitlabRequestError, GitlabVerificationError } = require('../gitlab.cjs');
const guard = require('./lib/group-guard.cjs');

const VARIABLE_KEY_PATTERN = /^[A-Za-z0-9_]+$/;
const VARIABLE_TYPES = ['env_var', 'file'];
// GitLab's masking rule: at least 8 characters from this set. The set has
// no newline and no "$", which covers the single-line and no-reference rules.
const MASKABLE_VALUE_PATTERN = /^[A-Za-z0-9_+=/@:.~-]{8,}$/;
const MASK_RULE_TEXT =
  'a masked value must be at least 8 characters long, on a single line, using only letters, digits and ' +
  '_ + = / @ : . ~ - (no "$" and no spaces)';

const REDACTED_VALUE = '***REDACTED-VARIABLE-VALUE***';

/** Reduces any error thrown by this handler's requests so no part of the sent value can leave in it. */
function sanitizeWriteError(err, sentValue) {
  if (err instanceof GitlabVerificationError) {
    err.expected = REDACTED_VALUE;
    err.actual = REDACTED_VALUE;
    return err;
  }
  if (err instanceof GitlabRequestError) {
    return new GitlabRequestError(
      `GitLab REST ${err.method || '?'} ${err.path || '?'} failed: HTTP ${err.statusCode} ` +
        '(response body withheld for this operation — GitLab\'s raw text can echo the submitted variable value)',
      { statusCode: err.statusCode, method: err.method, path: err.path },
    );
  }
  if (err && typeof err.message === 'string' && sentValue && err.message.indexOf(sentValue) !== -1) {
    err.message = err.message.split(sentValue).join(REDACTED_VALUE);
  }
  return err;
}

module.exports = {
  name: 'group_variable_set',
  description:
    'Creates or updates (upsert) one group CI/CD variable by key and environment scope. "value" is required ' +
    'and never echoed; key shape and masked-value rules are checked before any request; maskedAndHidden only ' +
    'at creation. Needs groupWrites in the config. Architect-only. No delete.',
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'Variable key, e.g. "DEPLOY_TOKEN".' },
      value: { type: 'string', description: 'Variable value. Required, non-empty.' },
      group: {
        type: 'string',
        description: 'Optional full group path; must be an ancestor of the pinned project. Default: its parent group.',
      },
      environmentScope: { type: 'string', description: 'Defaults to "*" (all environments).' },
      variableType: { type: 'string', description: '"env_var" (default on create) or "file".' },
      protected: { type: 'boolean', description: 'Restrict to protected branches/tags.' },
      masked: { type: 'boolean', description: 'Mask the value in job logs.' },
      maskedAndHidden: { type: 'boolean', description: 'Mask and hide the value for good. Creation only.' },
      raw: { type: 'boolean', description: 'Disable variable expansion.' },
      description: { type: 'string', description: 'Optional free-text description.' },
    },
    required: ['key', 'value'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const target = guard.guardGroup(a.group);
    if (target.refusal) return target.refusal;

    if (typeof a.key !== 'string' || !VARIABLE_KEY_PATTERN.test(a.key)) {
      return ctxLib.refusedResult(
        `group_variable_set requires a "key" matching ${VARIABLE_KEY_PATTERN} (GitLab's own accepted CI/CD variable key shape), got ${JSON.stringify(a.key)}`,
      );
    }
    if (typeof a.value !== 'string' || a.value === '') {
      return ctxLib.refusedResult('group_variable_set requires a non-empty "value"');
    }
    if (a.variableType !== undefined && !VARIABLE_TYPES.includes(a.variableType)) {
      return ctxLib.refusedResult(
        `group_variable_set "variableType" must be one of ${JSON.stringify(VARIABLE_TYPES)}, got ${JSON.stringify(a.variableType)}`,
      );
    }
    if (a.maskedAndHidden === true && a.masked === false) {
      return ctxLib.refusedResult('group_variable_set: "maskedAndHidden" is masked by definition and cannot be combined with masked:false');
    }
    if ((a.masked === true || a.maskedAndHidden === true) && !MASKABLE_VALUE_PATTERN.test(a.value)) {
      return ctxLib.refusedResult(`group_variable_set refused: the value cannot be masked — ${MASK_RULE_TEXT}`);
    }
    const environmentScope = typeof a.environmentScope === 'string' && a.environmentScope.trim() !== '' ? a.environmentScope : '*';

    return ctxLib.asToolResult(
      ctxLib.withPermissionFloorHint(async () => {
        // Error-sanitization boundary: wraps every request this handler makes.
        try {
          const { client } = ctxLib.getClient();
          const variablePath = guard.groupApiPath(target.group, `/variables/${encodeURIComponent(a.key)}`);
          const filterQuery = { 'filter[environment_scope]': environmentScope };

          const existing = await ctxLib.probeStatus(
            () => client.rest({ method: 'GET', path: variablePath, query: filterQuery }),
            404,
            null,
          );
          const existingJson = existing && existing.json ? existing.json : {};

          // On an already hidden variable the flag changes nothing (it is not sent on PUT), so it is
          // accepted as a no-op; only a REAL visibility change (making a visible variable hidden) is refused.
          if (existing !== null && a.maskedAndHidden === true && existingJson.hidden !== true) {
            return ctxLib.refusedResult(
              'group_variable_set refused: "maskedAndHidden" applies only when the variable is created, and this ' +
                `variable already exists and is not hidden (${a.key}, scope ${environmentScope}); its visibility cannot be changed, nothing was written`,
            );
          }
          // Partial update leaves masking on when `masked` is omitted, so the masked-value rules still bind the
          // new value; checked here, after the probe, because only now is the stored state known.
          if (
            existing !== null &&
            (existingJson.masked === true || existingJson.hidden === true) &&
            a.masked !== false &&
            !MASKABLE_VALUE_PATTERN.test(a.value)
          ) {
            return ctxLib.refusedResult(
              `group_variable_set refused: ${a.key} (scope ${environmentScope}) is masked, and the new value cannot be masked — ${MASK_RULE_TEXT}`,
            );
          }
          if (existing !== null && existingJson.hidden === true && a.masked === false) {
            return ctxLib.refusedResult(
              `group_variable_set refused: ${a.key} (scope ${environmentScope}) is hidden, so turning "masked" off ` +
                'would change its visibility, which GitLab does not allow; nothing was written',
            );
          }

          const body = { value: a.value };
          if (existing === null) {
            body.key = a.key;
            body.variable_type = a.variableType || 'env_var';
            body.protected = a.protected === true;
            body.masked = a.masked === true || a.maskedAndHidden === true;
            body.raw = a.raw === true;
            body.environment_scope = environmentScope;
            if (a.maskedAndHidden === true) body.masked_and_hidden = true;
          } else {
            // Partial update: only what the caller named, so nothing is reset by omission.
            if (a.variableType !== undefined) body.variable_type = a.variableType;
            if (a.protected !== undefined) body.protected = a.protected;
            if (a.masked !== undefined) body.masked = a.masked;
            if (a.raw !== undefined) body.raw = a.raw;
          }
          if (typeof a.description === 'string' && a.description.trim() !== '') body.description = a.description;

          const method = existing === null ? 'POST' : 'PUT';
          const readable = !(a.maskedAndHidden === true || (existing !== null && existingJson.hidden === true));

          await client.rest({
            method,
            path: existing === null ? guard.groupApiPath(target.group, '/variables') : variablePath,
            // On PUT the filter picks WHICH variable is updated when a key is
            // defined in several scopes; the body's environment_scope would be
            // the value being written, a different thing.
            query: method === 'PUT' ? filterQuery : undefined,
            body,
            verify: readable
              ? {
                  field: 'value',
                  expected: a.value,
                  transform: stripCR,
                  refetch: {
                    method: 'GET',
                    path: variablePath,
                    query: filterQuery,
                    extract: (json) => json.value,
                  },
                }
              : undefined,
          });

          const result = {
            group: target.group,
            key: a.key,
            action: existing === null ? 'created' : 'updated',
            environmentScope,
            verified: readable,
          };
          if (existing === null) {
            result.variableType = body.variable_type;
            result.protected = body.protected;
            result.masked = body.masked;
            result.hidden = a.maskedAndHidden === true;
            result.raw = body.raw;
          }
          return ctxLib.textResult(result);
        } catch (e) {
          throw sanitizeWriteError(e, a.value);
        }
      }, guard.GROUP_ROLE_HINT),
    );
  },
};
