// VENDORED from agent-core@v2.33.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/token-support.cjs — what the four token tools share: resolving
 * the type to a REST base path (the group guard runs here, before any
 * request), the expiry rule, the shape of a token in a result, and the 403
 * text naming the role GitLab requires. It issues no request of its own and
 * never sees a token value.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const guard = require('./group-guard.cjs');
const { TOKEN_TYPE_NAMES, tokenTypeSpec } = require('./token-types.cjs');
const { checkSecretSink, writeSecretToSink, lostToolResult, SecretIssuedLostError } = require('./secret-sink.cjs');

// GitLab's longest allowed lifetime for an access token: 400 days from today (the ceiling GitLab documents
// since 17.6). An instance may configure a shorter one; GitLab then refuses the request, before it issues
// anything, with a message naming its limit, and that message reaches the caller.
const MAX_LIFETIME_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

const TYPE_SCHEMA = {
  type: 'string',
  enum: TOKEN_TYPE_NAMES,
  description: 'project_access / project_deploy (the pinned project) or group_access / group_deploy (an ancestor group).',
};
const GROUP_SCHEMA = {
  type: 'string',
  description: 'Group types only: an ancestor group path. Default: the parent group.',
};
const SINK_SCHEMA = {
  type: 'object',
  description: 'Where the value goes, never returned: {file: absolute path} or {variable: {level, key, environmentScope?, protected?}}.',
};

/** UTC calendar date of a Date as YYYY-MM-DD. */
function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

/**
 * Validates an expiry (YYYY-MM-DD) against today and GitLab's longest lifetime. Pure; `now` is injectable.
 * Returns `{ok:true, date}` or `{ok:false, reason}` naming the rule.
 */
function validateExpiry(value, now) {
  if (value === undefined || value === null || value === '') {
    return { ok: false, reason: 'an expiry ("expiresAt", YYYY-MM-DD) is required: there is no default and no non-expiring token' };
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { ok: false, reason: `"expiresAt" must be a date written YYYY-MM-DD, got ${JSON.stringify(value)}` };
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  // new Date rolls 2026-02-31 over to March; the round trip catches a date that does not exist.
  if (Number.isNaN(parsed.getTime()) || isoDate(parsed) !== value) {
    return { ok: false, reason: `"expiresAt" is not a real calendar date: ${JSON.stringify(value)}` };
  }
  const today = new Date(`${isoDate(now || new Date())}T00:00:00Z`);
  if (parsed.getTime() < today.getTime()) {
    return { ok: false, reason: `"expiresAt" ${value} is in the past (today is ${isoDate(today)} UTC)` };
  }
  const latest = new Date(today.getTime() + MAX_LIFETIME_DAYS * DAY_MS);
  if (parsed.getTime() > latest.getTime()) {
    return {
      ok: false,
      reason: `"expiresAt" ${value} is beyond the longest lifetime GitLab allows for an access token (${MAX_LIFETIME_DAYS} days, so ${isoDate(latest)} at the latest)`,
    };
  }
  return { ok: true, date: value };
}

/**
 * Resolves `args.type` (and the group for a group-level type) from the config alone. Returns
 * `{refusal}` (a ready refused result) or `{type, spec, group?}`. No request is sent here.
 */
function resolveTokenTarget(args) {
  const a = args || {};
  const spec = tokenTypeSpec(a.type);
  if (spec === null) {
    return { refusal: ctxLib.refusedResult(`"type" must be one of ${JSON.stringify(TOKEN_TYPE_NAMES)}, got ${JSON.stringify(a.type)}`) };
  }
  if (spec.level === 'group') {
    const target = guard.guardGroup(a.group);
    if (target.refusal) return { refusal: target.refusal };
    return { type: a.type, spec, group: target.group };
  }
  if (a.group !== undefined) {
    return { refusal: ctxLib.refusedResult(`"group" applies to group-level types only; "${a.type}" acts on the pinned project`) };
  }
  return { type: a.type, spec };
}

/** REST path of the type's collection (plus `suffix`) once a client exists; the project id comes from the client. */
function collectionPath(target, projectId, suffix) {
  const base = target.spec.level === 'group' ? guard.groupApiPath(target.group, '') : ctxLib.projectPath(projectId, '');
  return `${base}/${target.spec.resource}${suffix || ''}`;
}

/** A token as a result shows it: attributes only, never a value. Fields are listed one by one on purpose. */
function shapeToken(t, spec) {
  if (spec && spec.family === 'deploy') {
    // A real CE deploy token carries `revoked` and `expired` (no `active`, no access level, a username).
    return {
      id: t.id,
      name: t.name,
      username: t.username,
      scopes: t.scopes,
      expiresAt: t.expires_at,
      active: t.revoked !== true && t.expired !== true,
      revoked: t.revoked === true,
      expired: t.expired === true,
    };
  }
  return {
    id: t.id,
    name: t.name,
    scopes: t.scopes,
    accessLevel: t.access_level,
    expiresAt: t.expires_at,
    active: t.active,
    revoked: t.revoked,
    createdAt: t.created_at,
    lastUsedAt: t.last_used_at,
  };
}

/** The 403 text, naming the role GitLab requires for the type; a DevOps identity is told whom to ask. */
function roleHints(spec) {
  const base = `GitLab answered 403: managing a ${spec.label} requires the ${spec.requiredRole} role, and the acting identity does not hold it.`;
  return {
    hint: `${base} Grant the acting identity that role, or escalate to whoever can.`,
    devopsHint: `${base} Ask the Architect to have the DevOps identity's member role raised; never use another role's PAT to work around this.`,
  };
}

/** Runs `fn` so a 403 from GitLab names the role the type requires. */
function withRoleHint(spec, fn) {
  const { hint, devopsHint } = roleHints(spec);
  return ctxLib.withPermissionFloorHint(fn, hint, devopsHint);
}

function validateTokenId(id, tool) {
  if (!Number.isInteger(id) || id <= 0) return `${tool} requires "id", the numeric token id (a positive integer), got ${JSON.stringify(id)}`;
  return null;
}

/**
 * The create / rotate flow, in the one order that keeps a secret from being lost: check the sink (no secret
 * exists yet, a refusal issues nothing), send the request that issues the token, then store the value in the
 * sink. `issue()` performs the request and returns GitLab's JSON, which carries the value in `token`. Returns
 * `{json, sink}` (the token's attributes and the sink metadata, never the value) or `{result}`, a ready
 * refused tool result (a sink refusal, or the issued-then-lost error).
 */
async function issueIntoSink({ sink, isRotate, spec, issue }) {
  const checked = await checkSecretSink(sink, { isRotate });
  if (!checked.ok) return { result: ctxLib.refusedResult(checked.reason) };
  const json = (await issue()) || {};
  const itemLabel = `${spec.label} ${json.id === undefined ? '(id unknown)' : json.id}${json.name ? ` (${json.name})` : ''}`;
  try {
    const written = await writeSecretToSink(sink, json.token, { isRotate, itemLabel });
    return { json, sink: written };
  } catch (e) {
    if (e instanceof SecretIssuedLostError) return { result: lostToolResult(e) };
    throw e;
  }
}

module.exports = {
  issueIntoSink,
  MAX_LIFETIME_DAYS,
  TYPE_SCHEMA,
  GROUP_SCHEMA,
  SINK_SCHEMA,
  validateExpiry,
  resolveTokenTarget,
  collectionPath,
  shapeToken,
  withRoleHint,
  validateTokenId,
};
