// VENDORED from agent-core@v2.18.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/deploy-token.cjs — what is specific to DEPLOY tokens in the four
 * token tools: finding one token by id, and the rotate that GitLab does not
 * offer. GitLab has no rotate endpoint for a deploy token, so a rotate is
 * three requests in the one order that never loses a working credential:
 *
 *   1. read the old token (name, scopes, username)
 *   2. create a new one with those and the requested expiry, write its value
 *      to the sink with overwrite
 *   3. only then revoke the old one
 *
 * A sink failure at step 2 revokes the NEW token again: the old one keeps
 * working and nothing changed. A failed revoke at step 3 leaves both active;
 * the result names both ids and the follow-up. The value is never part of any
 * result or error: it goes from the create response to the sink and nowhere
 * else, and every reason quoted here is reduced to method/path/status.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const { restPaginated, GitlabRequestError } = require('../../gitlab.cjs');
const support = require('./token-support.cjs');
const { checkSecretSink, writeSecretToSink, SecretIssuedLostError } = require('./secret-sink.cjs');

/**
 * The deploy token with this id, or null. GitLab CE offers no dependable single-token read for a deploy token
 * on every supported version, so the collection is listed and searched (GitLab CE does not return a revoked deploy token, so a revoked id is not found).
 */
async function findDeployToken(client, target, projectId, id) {
  const list = await restPaginated(client, support.collectionPath(target, projectId));
  return list.find((t) => t && t.id === id) || null;
}

/** A failure reduced to what is safe to quote: never a response body, which could echo a submitted value. */
function reduceFailure(e) {
  if (e instanceof GitlabRequestError) return `GitLab REST ${e.method || '?'} ${e.path || '?'} failed: HTTP ${e.statusCode}`;
  return (e && (e.code || e.name)) || 'unknown error';
}

function withGroup(target, result) {
  if (target.group !== undefined) result.group = target.group;
  return result;
}

/**
 * Rotates the deploy token `args.id` into `args.sink`, with the already validated `expiresAt` (YYYY-MM-DD).
 * Returns a ready tool result.
 */
async function rotateDeployToken({ target, args, expiresAt }) {
  const { client, projectId } = ctxLib.getClient();
  const spec = target.spec;

  const old = await findDeployToken(client, target, projectId, args.id);
  if (old === null) return ctxLib.refusedResult(`token_rotate: ${spec.label} ${args.id} not found (a revoked deploy token is no longer listed by GitLab); nothing was created`);
  // GitLab CE does not list a revoked deploy token, so this is defensive for a list that does; a revoked token was taken away on purpose and rotating it would hand out a working copy of it. An expired but
  // not revoked token is the normal renewal case and goes on.
  if (old.revoked === true) {
    return ctxLib.refusedResult(
      `token_rotate refused: the ${spec.label} ${old.id} (${old.name}) is revoked; create a new token instead. Nothing was created.`,
    );
  }

  // The sink next: a refusal here comes before anything is created.
  const checked = await checkSecretSink(args.sink, { isRotate: true });
  if (!checked.ok) return ctxLib.refusedResult(checked.reason);

  const body = { name: old.name, scopes: old.scopes, expires_at: expiresAt };
  if (typeof old.username === 'string' && old.username !== '') body.username = old.username;
  const res = await client.rest({ method: 'POST', path: support.collectionPath(target, projectId), body });
  const created = res.json || {};
  const newLabel = `${spec.label} ${created.id === undefined ? '(id unknown)' : created.id}${created.name ? ` (${created.name})` : ''}`;

  let written;
  try {
    written = await writeSecretToSink(args.sink, created.token, { isRotate: true, itemLabel: newLabel });
  } catch (e) {
    const reason = e instanceof SecretIssuedLostError ? `${e.where}: ${e.reason}` : `unexpected ${(e && e.name) || 'error'}`;
    return revokeNewAfterSinkFailure({ client, target, projectId, created, old, reason });
  }

  try {
    await client.rest({ method: 'DELETE', path: support.collectionPath(target, projectId, `/${old.id}`) });
  } catch (e) {
    return ctxLib.refusedResult(
      `token_rotate incomplete: the new ${newLabel} was created and its value is already in the sink, but revoking the old ` +
        `${spec.label} ${old.id} (${old.name}) failed (${reduceFailure(e)}). The old token is not revoked. ` +
        `Follow-up: run token_revoke with type ${target.type} and id ${old.id}.`,
      withGroup(target, {
        rotateOutcome: 'old-token-not-revoked',
        newTokenId: created.id,
        oldTokenId: old.id,
        rotated: support.shapeToken(created, spec),
        sink: written,
      }),
    );
  }
  return ctxLib.textResult(
    withGroup(target, {
      type: target.type,
      rotated: support.shapeToken(created, spec),
      revoked: { id: old.id, name: old.name },
      sink: written,
    }),
  );
}

/** The sink write failed after the new token existed: take the new token away again, leave the old one alone. */
async function revokeNewAfterSinkFailure({ client, target, projectId, created, old, reason }) {
  const spec = target.spec;
  try {
    await client.rest({ method: 'DELETE', path: support.collectionPath(target, projectId, `/${created.id}`) });
  } catch (e) {
    return ctxLib.refusedResult(
      `token_rotate failed twice: storing the new value failed (${reason}) AND revoking the new ${spec.label} ${created.id} ` +
        `failed (${reduceFailure(e)}). Nothing was stored; the new token is still active but its value exists nowhere. ` +
        `The old ${spec.label} ${old.id} (${old.name}) is unchanged and not revoked. ` +
        `Follow-up: run token_revoke with type ${target.type} and id ${created.id}.`,
      withGroup(target, { rotateOutcome: 'new-token-still-active', newTokenId: created.id, oldTokenId: old.id }),
    );
  }
  return ctxLib.refusedResult(
    `token_rotate failed, nothing changed: storing the new value failed (${reason}). The new ${spec.label} ${created.id} ` +
      `was revoked again; the old ${spec.label} ${old.id} (${old.name}) is not revoked and the sink holds what it held before.`,
    withGroup(target, { rotateOutcome: 'nothing-changed', oldTokenId: old.id }),
  );
}

module.exports = { findDeployToken, rotateDeployToken };
