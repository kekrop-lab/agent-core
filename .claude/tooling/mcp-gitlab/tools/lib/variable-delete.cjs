// VENDORED from agent-core@v2.53.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/variable-delete.cjs — the ONE delete flow `variable_delete`
 * (project) and `group_variable_delete` (group) share, so the selection and
 * the read-back live in one place and differ only by the API path they are
 * handed (#901). It owns:
 *   1. selection (MCP-ADM-27): list the variables, pick exactly one by
 *      (key, environment scope); no scope given + one scope = that one,
 *      several scopes = refused naming every scope, absent = refused naming
 *      key and scope. A refused call has sent no DELETE.
 *   2. the delete request, addressed with `filter[environment_scope]` so a
 *      key that exists under several scopes can never lose the wrong one;
 *   3. the read-back (MCP-ADM-28): the list is read again, and the call is
 *      reported done only when the (key, scope) pair is gone — otherwise it
 *      is refused naming what is still there.
 * It never reads or returns a variable value: only key and scope are used
 * from the list rows. Guards, role checks and the 403 hint belong to the
 * calling tool.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const { restPaginated } = require('../../gitlab.cjs');

const VARIABLE_KEY_PATTERN = /^[A-Za-z0-9_]+$/;

function scopesOf(rows, key) {
  return rows.filter((v) => v.key === key).map((v) => v.environment_scope);
}

function quoted(scopes) {
  return scopes.map((s) => JSON.stringify(s)).join(', ');
}

/**
 * @param {object} p
 * @param {string} p.tool tool name, for refusal text.
 * @param {object} p.client gitlab client.
 * @param {string} p.listPath variables collection path (project or group).
 * @param {string} p.key
 * @param {string} [p.environmentScope]
 * @param {object} [p.extraResult] fields merged into the success result (e.g. group).
 */
async function deleteVariable({ tool, client, listPath, key, environmentScope, extraResult }) {
  const scopeGiven = typeof environmentScope === 'string' && environmentScope.trim() !== '';
  const before = scopesOf(await restPaginated(client, listPath), key);

  let scope;
  if (scopeGiven) {
    scope = environmentScope;
    if (!before.includes(scope)) {
      return ctxLib.refusedResult(
        `${tool}: no variable with key ${JSON.stringify(key)} and environment scope ${JSON.stringify(scope)} exists; nothing was deleted` +
          (before.length > 0 ? ` (the key exists under: ${quoted(before)})` : ''),
      );
    }
  } else if (before.length === 0) {
    return ctxLib.refusedResult(
      `${tool}: no variable with key ${JSON.stringify(key)} exists under any environment scope; nothing was deleted`,
    );
  } else if (before.length > 1) {
    return ctxLib.refusedResult(
      `${tool}: key ${JSON.stringify(key)} exists under several environment scopes (${quoted(before)}); ` +
        'name one with "environmentScope"; nothing was deleted',
    );
  } else {
    scope = before[0];
  }

  await client.rest({
    method: 'DELETE',
    path: `${listPath}/${encodeURIComponent(key)}`,
    query: { 'filter[environment_scope]': scope },
  });

  // Read-back: an accepted DELETE alone is not proof (MCP-ADM-28).
  const after = scopesOf(await restPaginated(client, listPath), key);
  if (after.includes(scope)) {
    return ctxLib.refusedResult(
      `${tool}: the delete request was accepted but the read-back still shows key ${JSON.stringify(key)} with environment scope ${JSON.stringify(scope)}; the variable was NOT deleted`,
    );
  }
  return ctxLib.textResult(Object.assign({}, extraResult, { key, environmentScope: scope, deleted: true, verified: true }));
}

module.exports = { VARIABLE_KEY_PATTERN, deleteVariable };
