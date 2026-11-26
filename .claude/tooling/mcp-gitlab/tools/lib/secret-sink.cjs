// VENDORED from agent-core@v2.38.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/secret-sink.cjs — the shared SECRET SINK: where a secret GitLab
 * has just issued (an access-token value, a runner authentication token) is
 * stored INSTEAD of being returned in a tool result. It exposes no tool of
 * its own; the token and runner tools call it.
 *
 * TWO CALLS, because a refusal must come BEFORE the request that issues the
 * secret (a rotate revokes the old value at once, so issuing into a sink that
 * will refuse is unrecoverable):
 *   await checkSecretSink(sink, {isRotate}) -> {ok:true, plan} | {ok:false, reason}
 *     No write. Its only request is one GET, for a variable sink on a create, to refuse an existing variable. Run it first; on !ok return the reason as an
 *     ordinary refusal (nothing was issued, the "issued and lost" wording must
 *     not appear).
 *   writeSecretToSink(sink, value, {isRotate, itemLabel}) -> metadata
 *     Re-validates the sink SHAPE and, for a file, the path and the
 *     create-vs-rotate rule (no variable probe), writes, and returns METADATA
 *     ONLY (the sink, the path or variable key, the action). The create rule
 *     is enforced AT WRITE TIME by the write itself, so a skipped or stale
 *     check cannot overwrite: a file create links the temp file into place
 *     (fails if the target exists) and a variable create is a POST (GitLab
 *     refuses an existing key+scope); a rotate renames / PUTs. Any failure
 *     here happens after issue and throws SecretIssuedLostError, which names
 *     the item (itemLabel; an explicit "unnamed item" text when omitted).
 *
 * SINKS
 *   {file}      Local file under a directory of the config key
 *               `secretSinkDirs` (absolute paths; absent = every file sink
 *               refused). The path is normalised and every symlink resolved
 *               before the containment test, so `..` and a symlink pointing
 *               out of the allowlist both fail. An existing target is
 *               refused unless the caller is a rotate. The write goes to a
 *               temporary file in the SAME directory (mode 0600), is flushed,
 *               then renamed over the target (rotate) or hard-linked into
 *               place (create; fails if the target exists, so a file that
 *               appeared meanwhile is never replaced; a filesystem without
 *               hard links refuses the create instead of overwriting). A
 *               failure at any step leaves the previous file intact.
 *               Content = value + one "\n".
 *               RESIDUAL: the path is resolved before the write, so someone
 *               who can already write into the allowlisted directory could
 *               swap a parent directory for a symlink in between; the
 *               directory's permissions are the defence, as for any file the
 *               operator keeps secrets in.
 *               Windows has no 0600; the allowlisted directory's ACL protects
 *               the file there (this module neither reads nor changes an ACL).
 *   {variable}  A masked-AND-hidden CI/CD variable. Behind the groupWrites
 *               flag and group-guard.cjs's ancestor rule for level "group".
 *               A create is a plain POST at both levels (written here,
 *               because variable-set.cjs cannot create a hidden variable and
 *               group-variable-set.cjs is an upsert); a project rotate PUTs
 *               here, a group rotate goes through group-variable-set.cjs's
 *               handler (an upsert is right for a rotate).
 *
 * THE VALUE NEVER LEAVES THROUGH THIS MODULE: no metadata field, no error
 * text (HTTP failures are reduced to method/path/status, any other message is
 * scrubbed of the value) and nothing is logged here.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ctxLib = require('../../context.cjs');
const { GitlabRequestError } = require('../../gitlab.cjs');
const guard = require('./group-guard.cjs');
const groupVariableSet = require('../group-variable-set.cjs');

const VARIABLE_KEY_PATTERN = /^[A-Za-z0-9_]+$/;
const REDACTED = '***REDACTED-SECRET***';

/** The secret was issued by GitLab and the sink write then failed: the value is gone. */
class SecretIssuedLostError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'SecretIssuedLostError';
    // where / reason (both scrubbed of the value) let a caller that can undo the issue, such as a deploy-token
    // rotate that revokes the new token again, word its own message without the "lost" advice.
    this.where = cause && cause.where;
    this.reason = cause && cause.reason;
  }
}

/** Replaces every occurrence of the value in text; text is returned unchanged when there is nothing to scrub. */
function scrub(text, value) {
  const s = String(text);
  return typeof value === 'string' && value !== '' && s.includes(value) ? s.split(value).join(REDACTED) : s;
}

function isPlainObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

// ---- file sink: planning (no network, no write) -----------------------------

function realpathOrNull(p) {
  try {
    return fs.realpathSync(p);
  } catch (e) {
    return null;
  }
}

function isInside(dir, target) {
  const rel = path.relative(dir, target);
  // '' = the directory itself; '..' / '../x' = outside; absolute = another drive (Windows).
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function planFile(filePath, isRotate) {
  if (typeof filePath !== 'string' || filePath.trim() === '' || filePath.includes('\0')) {
    return { ok: false, reason: 'file sink: "file" must be a non-empty path string' };
  }
  if (!path.isAbsolute(filePath)) {
    return { ok: false, reason: `file sink: the path must be absolute, got ${JSON.stringify(filePath)}` };
  }
  const config = ctxLib.getProjectConfig();
  const dirs = config && Array.isArray(config.secretSinkDirs) ? config.secretSinkDirs : [];
  if (dirs.length === 0) {
    return {
      ok: false,
      reason:
        'file sink refused: no "secretSinkDirs" is configured, so no file may receive a secret ' +
        '(list the allowed directories in the project config); nothing was issued',
    };
  }
  // Normalise first (collapses "..", so an escape shows up as an outside path), then resolve symlinks
  // through the parent: the target itself may not exist yet.
  const abs = path.resolve(filePath);
  const parent = realpathOrNull(path.dirname(abs));
  if (parent === null) {
    return { ok: false, reason: `file sink refused: the directory of ${JSON.stringify(filePath)} does not exist; nothing was issued` };
  }
  let target = path.join(parent, path.basename(abs));
  let st = null;
  try {
    st = fs.lstatSync(target);
  } catch (e) {
    if (!e || e.code !== 'ENOENT') {
      return { ok: false, reason: `file sink refused: cannot inspect ${JSON.stringify(target)} (${e && e.code}); nothing was issued` };
    }
  }
  if (st !== null && st.isSymbolicLink()) {
    // A link is followed: what counts is where it points (a dangling one cannot be judged, so it is refused).
    const resolved = realpathOrNull(target);
    if (resolved === null) {
      return { ok: false, reason: `file sink refused: ${JSON.stringify(target)} is a dangling symlink; nothing was issued` };
    }
    target = resolved;
    st = fs.lstatSync(target);
  }
  const allowed = dirs.map(realpathOrNull).filter((d) => d !== null);
  if (!allowed.some((d) => isInside(d, target))) {
    return {
      ok: false,
      reason:
        `file sink refused: ${JSON.stringify(filePath)} resolves to ${JSON.stringify(target)}, which is not inside ` +
        'a directory listed in "secretSinkDirs"; nothing was issued',
    };
  }
  if (st !== null) {
    if (!isRotate) {
      return {
        ok: false,
        reason: `file sink refused: ${JSON.stringify(target)} already exists and only a rotate may replace it; the file was left untouched, nothing was issued`,
      };
    }
    if (!st.isFile()) {
      return { ok: false, reason: `file sink refused: ${JSON.stringify(target)} exists and is not a regular file; nothing was issued` };
    }
  }
  return { ok: true, plan: { kind: 'file', target, exists: st !== null } };
}

// ---- variable sink: planning --------------------------------------------------

function planVariable(v) {
  if (!isPlainObject(v)) return { ok: false, reason: 'variable sink: "variable" must be an object' };
  const unknown = Object.keys(v).filter((k) => !['level', 'key', 'environmentScope', 'protected'].includes(k));
  if (unknown.length > 0) return { ok: false, reason: `variable sink: unknown field(s) ${unknown.join(', ')}` };
  if (v.level !== 'project' && v.level !== 'group') {
    return { ok: false, reason: `variable sink: "level" must be "project" or "group", got ${JSON.stringify(v.level)}` };
  }
  if (typeof v.key !== 'string' || !VARIABLE_KEY_PATTERN.test(v.key)) {
    return { ok: false, reason: `variable sink: "key" must match ${VARIABLE_KEY_PATTERN}, got ${JSON.stringify(v.key)}` };
  }
  if (v.environmentScope !== undefined && (typeof v.environmentScope !== 'string' || v.environmentScope.trim() === '')) {
    return { ok: false, reason: 'variable sink: "environmentScope", when given, must be a non-empty string' };
  }
  if (v.protected !== undefined && typeof v.protected !== 'boolean') {
    return { ok: false, reason: 'variable sink: "protected", when given, must be a boolean' };
  }
  const plan = {
    kind: 'variable',
    level: v.level,
    key: v.key,
    environmentScope: v.environmentScope === undefined ? '*' : v.environmentScope,
    protected: v.protected === true,
  };
  if (v.level === 'group') {
    // The opt-in flag and the ancestor rule, decided from config alone: a refusal issues nothing.
    const decision = guard.resolveTargetGroup(ctxLib.getProjectConfig(), undefined);
    if (!decision.ok) return { ok: false, reason: `variable sink refused: ${decision.reason}` };
    plan.group = decision.group;
  }
  return { ok: true, plan };
}

function planSecretSink(sink, opts) {
  const isRotate = !!(opts && opts.isRotate);
  if (!isPlainObject(sink)) return { ok: false, reason: 'a secret sink is required: {"file": "<path>"} or {"variable": {...}}' };
  const kinds = ['file', 'variable'].filter((k) => sink[k] !== undefined);
  if (kinds.length !== 1 || Object.keys(sink).length !== 1) {
    return { ok: false, reason: 'name exactly one sink: {"file": "<path>"} or {"variable": {"level", "key", "environmentScope", "protected"}}' };
  }
  return kinds[0] === 'file' ? planFile(sink.file, isRotate) : planVariable(sink.variable);
}

// ---- file sink: write ---------------------------------------------------------

/** writeSync may return short; loop so a truncated secret is never stored. */
function writeAll(fd, text) {
  const buf = Buffer.from(text, 'utf8');
  let off = 0;
  while (off < buf.length) {
    off += fs.writeSync(fd, buf, off, buf.length - off);
  }
}

function writeFileSink(plan, value, isRotate) {
  const dir = path.dirname(plan.target);
  const tmp = path.join(dir, `.${path.basename(plan.target)}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  let fd = null;
  let leftoverTemp = null;
  try {
    // 'wx': never reuse a pre-existing name; 0o600 is a ceiling the umask can only lower.
    fd = fs.openSync(tmp, 'wx', 0o600);
    writeAll(fd, `${value}\n`);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    if (isRotate) {
      fs.renameSync(tmp, plan.target);
    } else {
      // A create must never clobber a file that appeared after the check: linkSync fails with EEXIST
      // atomically, where exists-then-rename would leave a window.
      fs.linkSync(tmp, plan.target);
      // The target already holds the secret, so a failing cleanup must not report it lost: best-effort,
      // and the leftover (a second 0600 name for the same file) is named in the result for the operator.
      try {
        fs.unlinkSync(tmp);
      } catch (ignored) {
        leftoverTemp = tmp;
      }
    }
  } catch (e) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (ignored) {
        // already failing; the original error is the one to report
      }
    }
    try {
      fs.unlinkSync(tmp);
    } catch (ignored) {
      // the temp file may never have been created
    }
    throw e;
  }
  const meta = { sink: 'file', path: plan.target, action: plan.exists ? 'replaced' : 'created' };
  if (leftoverTemp !== null) meta.leftoverTempFile = leftoverTemp;
  return meta;
}

// ---- variable sink: write -----------------------------------------------------

function reduceRequestError(e) {
  if (e instanceof GitlabRequestError) {
    // GitLab's body can echo the submitted value, verbatim or altered: only method/path/status survive.
    return `GitLab REST ${e.method || '?'} ${e.path || '?'} failed: HTTP ${e.statusCode} (response body withheld)`;
  }
  return null;
}

// GitLab's masking rule, checked here for a create (the group handler checks it for a rotate); same set and
// length as group-variable-set.cjs, so a value GitLab would reject is named before the request.
const MASKABLE_VALUE_PATTERN = /^[A-Za-z0-9_+=/@:.~-]{8,}$/;

function variableBase(plan) {
  const { client, projectId } = ctxLib.getClient();
  return { client, base: plan.level === 'group' ? guard.groupApiPath(plan.group, '') : ctxLib.projectPath(projectId, '') };
}

/** Create-only: a POST, never an upsert, so an existing key+scope makes GitLab refuse. */
async function createVariable(plan, value) {
  if (!MASKABLE_VALUE_PATTERN.test(value)) {
    throw new Error(
      'the value cannot be masked: a masked value must be at least 8 characters long, on a single line, using only ' +
        'letters, digits and _ + = / @ : . ~ - (no "$" and no spaces)',
    );
  }
  const { client, base } = variableBase(plan);
  await client.rest({
    method: 'POST',
    path: `${base}/variables`,
    body: {
      key: plan.key,
      value,
      variable_type: 'env_var',
      protected: plan.protected,
      masked: true,
      masked_and_hidden: true,
      raw: false,
      environment_scope: plan.environmentScope,
    },
  });
}

function variableMeta(plan, action) {
  const meta = { sink: 'variable', level: plan.level, key: plan.key, environmentScope: plan.environmentScope, action };
  if (plan.level === 'group') meta.group = plan.group;
  return meta;
}

async function writeProjectVariable(plan, value, isRotate) {
  if (!isRotate) {
    await createVariable(plan, value);
    return variableMeta(plan, 'created');
  }
  const { client, base } = variableBase(plan);
  const variablePath = `${base}/variables/${encodeURIComponent(plan.key)}`;
  const filterQuery = { 'filter[environment_scope]': plan.environmentScope };
  const existing = await ctxLib.probeStatus(() => client.rest({ method: 'GET', path: variablePath, query: filterQuery }), 404, null);
  if (existing === null) {
    // A rotate whose variable is gone creates it again.
    await createVariable(plan, value);
    return variableMeta(plan, 'created');
  }
  // Visibility is fixed at creation: a visible variable cannot be turned hidden by an update.
  if (!(existing.json && existing.json.hidden === true)) {
    throw new Error(`project variable ${plan.key} (scope ${plan.environmentScope}) already exists and is not hidden; its visibility cannot be changed`);
  }
  await client.rest({ method: 'PUT', path: variablePath, query: filterQuery, body: { value, protected: plan.protected } });
  return variableMeta(plan, 'updated');
}

async function writeGroupVariable(plan, value, isRotate) {
  if (!isRotate) {
    await createVariable(plan, value);
    return variableMeta(plan, 'created');
  }
  // A rotate: group-variable-set owns the group HTTP calls, masked-value rules and error sanitising.
  const result = await groupVariableSet.handler({
    key: plan.key,
    value,
    environmentScope: plan.environmentScope,
    protected: plan.protected,
    maskedAndHidden: true,
  });
  const text = result && result.content && result.content[0] ? result.content[0].text : '';
  if (result.isError) {
    let reason = text;
    try {
      reason = JSON.parse(text).error || text;
    } catch (ignored) {
      // not JSON: use the text as is
    }
    throw new Error(reason);
  }
  return variableMeta(plan, JSON.parse(text).action);
}

function describeTarget(plan) {
  if (plan.kind === 'file') return `file ${plan.target}`;
  return `${plan.level} variable ${plan.key}${plan.level === 'group' ? ` of group ${plan.group}` : ''} (scope ${plan.environmentScope})`;
}

/**
 * Stores `value` in the sink and returns metadata only. Call checkSecretSink first (before the request that
 * issues the secret); every failure here is after issue and throws SecretIssuedLostError.
 */
async function writeSecretToSink(sink, value, opts) {
  const isRotate = !!(opts && opts.isRotate);
  // The secret is already issued when this runs, so a missing label must not throw (that would lose it): the
  // message says plainly that the item is unnamed instead.
  const itemLabel =
    opts && typeof opts.itemLabel === 'string' && opts.itemLabel.trim() !== ''
      ? opts.itemLabel
      : 'an unnamed item (the caller passed no itemLabel; find it by listing the tokens or runners)';
  const lost = (where, reason) =>
    new SecretIssuedLostError(
      scrub(
        `SECRET ISSUED AND LOST: GitLab issued the secret for ${itemLabel}, but storing it in ${where} failed (${reason}). ` +
          'The value was not stored anywhere and cannot be read back; a rotate revokes the old value at once. ' +
          `Recovery: rotate ${itemLabel} again with a working sink.`,
        value,
      ),
      { where: scrub(String(where), value), reason: scrub(String(reason), value) },
    );
  // No existence probe here: a variable create is a POST that GitLab refuses on an existing key+scope.
  const checked = planSecretSink(sink, { isRotate });
  if (!checked.ok) throw lost('the requested sink', checked.reason);
  const plan = checked.plan;
  if (typeof value !== 'string' || value === '') throw lost(describeTarget(plan), 'GitLab returned no secret value');
  try {
    if (plan.kind === 'file') return writeFileSink(plan, value, isRotate);
    return plan.level === 'group' ? await writeGroupVariable(plan, value, isRotate) : await writeProjectVariable(plan, value, isRotate);
  } catch (e) {
    const reduced = reduceRequestError(e);
    throw lost(describeTarget(plan), reduced !== null ? reduced : `${e && e.code ? `${e.code}: ` : ''}${e && e.message ? e.message : e}`);
  }
}

/** A tool result for a SecretIssuedLostError, for the caller's catch block (asToolResult passes it through otherwise). */
function lostToolResult(err) {
  return ctxLib.refusedResult(err.message, { secretIssuedAndLost: true });
}

/** Existing variable of this key and scope at the sink's level, or null; a probe failure other than 404 is thrown. */
async function probeVariable(plan) {
  const { client, projectId } = ctxLib.getClient();
  const base = plan.level === 'group' ? guard.groupApiPath(plan.group, '') : ctxLib.projectPath(projectId, '');
  return ctxLib.probeStatus(
    () =>
      client.rest({
        method: 'GET',
        path: `${base}/variables/${encodeURIComponent(plan.key)}`,
        query: { 'filter[environment_scope]': plan.environmentScope },
      }),
    404,
    null,
  );
}

/**
 * Pre-issue check, async because a create into a variable sink must first learn whether the variable exists
 * (one GET; the secret is not issued yet, so a refusal here loses nothing).
 */
async function checkSecretSink(sink, opts) {
  const planned = planSecretSink(sink, opts);
  if (!planned.ok || planned.plan.kind !== 'variable' || (opts && opts.isRotate)) return planned;
  const plan = planned.plan;
  let existing;
  try {
    existing = await probeVariable(plan);
  } catch (e) {
    const reduced = reduceRequestError(e);
    return {
      ok: false,
      reason: `variable sink refused: could not check whether ${plan.key} exists (${reduced !== null ? reduced : (e && e.message) || e}); nothing was issued`,
    };
  }
  if (existing !== null) {
    return {
      ok: false,
      reason:
        `variable sink refused: ${plan.level} variable ${plan.key} (scope ${plan.environmentScope}) already exists and only a rotate may replace it; ` +
        'the variable was left untouched, nothing was issued',
    };
  }
  return planned;
}

module.exports = { checkSecretSink, writeSecretToSink, lostToolResult, SecretIssuedLostError };
