// VENDORED from agent-core@v2.33.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/facts-layer.cjs — the checks over the Facts field that read the docs layer at the project's default
 * branch (agent-core Task #817, child of Issue #814). Async and read-only; required by the tools
 * (work_item_create, work_item_update, status_transition) only, never by policy.cjs, which stays pure — the format
 * itself is facts-field.cjs.
 *
 * The docs layer is ACTIVE when `.claude/docs-facts.json` exists at the default branch (the project config's
 * `defaultBranch`); the fact corpus is the lock file at that config's `lockPath`, read at the same ref. Either fact
 * kind (`req`, `info`) counts as existing. A 404 on the config means "layer off" (nothing is validated, no ID is
 * looked up); a 404 on the lock means an empty corpus. ANY OTHER read or parse failure fails CLOSED — "could not
 * tell whether the layer is on" must never read as "off". The file reads reuse doc-first-gate.cjs's own reader and
 * parsers, never a second copy.
 *   - `checkWrite`: every write of the field (any status) refuses an ID missing from the corpus.
 *   - `checkAdmission`: the move into `status::ready` refuses a kind::bug / kind::change Task whose field is
 *     absent, empty or names a missing ID.
 */

'use strict';

const gate = require('./doc-first-gate.cjs');
const policy = require('../../policy.cjs');
const { RULE, refuse, validateFactsList } = require('./facts-field.cjs');

// Core kinds whose Task must carry a valid Facts field before it may become ready (the other kinds may carry one).
// A layer kind is judged by the core kind it follows (VEN-KIND-4), never listed here.
const ADMISSION_KINDS = ['bug', 'change'];
const READY_LABEL = 'status::ready';

// ---------------------------------------------------------------------------
// Layer checks
// ---------------------------------------------------------------------------

/**
 * Reads the layer state at `ref`. Resolves `{layerActive:false}` or `{layerActive:true, ids:Set, configPath,
 * lockPath}`; THROWS on any read/parse failure other than a 404 (callers turn that into a fail-closed refusal).
 */
async function loadCorpus(client, projectId, ref) {
  const configRaw = await gate.readRaw(client, projectId, gate.DOCS_FACTS_CONFIG_PATH, ref);
  if (configRaw.absent) return { layerActive: false };
  const config = gate.parseDocsConfig(configRaw.text);
  const lockRaw = await gate.readRaw(client, projectId, config.lockPath, ref);
  const lock = gate.parseLock(lockRaw.absent ? null : lockRaw.text, `${config.lockPath}@${ref}`);
  return { layerActive: true, ids: new Set(Object.keys(lock.facts)), configPath: gate.DOCS_FACTS_CONFIG_PATH, lockPath: config.lockPath };
}

/** Same as loadCorpus, but a failure is returned as a refusal instead of thrown (fail closed). */
async function readCorpus(client, projectId, ref, what) {
  try {
    return { ok: true, corpus: await loadCorpus(client, projectId, ref) };
  } catch (err) {
    return {
      ok: false,
      refusal: refuse(
        `${what}: the docs-layer state at ${ref} could not be read (${err && err.message ? err.message : err}) — ` +
          'refusing rather than reading "could not tell" as "layer absent"',
        { failedRead: true, ref },
      ),
    };
  }
}

function missingIds(corpus, list) {
  return list.filter((id) => !corpus.ids.has(id));
}

/**
 * Every write of the Facts field: with the layer active, an ID absent from the corpus is refused, naming it.
 * `facts` undefined/null = the write leaves the field untouched = not validated at all (no read is made).
 */
async function checkWrite(client, projectId, ref, facts, what) {
  if (facts === undefined || facts === null) return { ok: true, rule: RULE, validated: false };
  const shape = validateFactsList(facts);
  if (!shape.ok) return shape;
  const read = await readCorpus(client, projectId, ref, what);
  if (!read.ok) return read.refusal;
  if (!read.corpus.layerActive) return { ok: true, rule: RULE, validated: false, layerActive: false };
  const missing = missingIds(read.corpus, facts);
  if (missing.length > 0) {
    return refuse(
      `${what}: fact ID(s) ${missing.map((m) => JSON.stringify(m)).join(', ')} do not exist in the fact corpus at ${ref} ` +
        `(${read.corpus.lockPath}); a Facts field names existing facts only (look them up with docs-facts.cjs find / show)`,
      { missing, ref },
    );
  }
  return { ok: true, rule: RULE, validated: true, layerActive: true };
}

/**
 * The move into `status::ready`. `kindLabel` is the Task's `kind::*` label; `facts` its parsed field (null =
 * absent) and `factsError` the parse refusal text when the stored block is unreadable.
 */
async function checkAdmission(client, projectId, ref, { iid, to, kindLabel, facts, factsError }) {
  if (to !== READY_LABEL) return { ok: true, rule: RULE, applies: false };
  const followed = policy.effectiveKindOfLabel(kindLabel);
  // A kind outside the accepted set fails closed: never guess which core kind it would have followed (VEN-KIND-9).
  if (followed === null && typeof kindLabel === 'string' && kindLabel.startsWith('kind::')) {
    return refuse(`Task #${iid} cannot become ready: ${policy.kindRefusalText(kindLabel.slice('kind::'.length), policy.acceptedKinds())}`, {
      iid,
      case: 'undeclared-kind',
    });
  }
  if (!ADMISSION_KINDS.includes(followed)) return { ok: true, rule: RULE, applies: false };
  const what = `Task #${iid} cannot become ready`;
  const read = await readCorpus(client, projectId, ref, what);
  if (!read.ok) return read.refusal;
  if (!read.corpus.layerActive) return { ok: true, rule: RULE, applies: false, layerActive: false };

  const fix = 'set the Facts field with work_item_update (facts: fact IDs the bug / change concerns) before moving it to status::ready';
  if (factsError) {
    return refuse(`${what}: ${kindLabel} requires a valid Facts field, and the stored one is unreadable (${factsError}); ${fix}`, {
      iid,
      case: 'unreadable',
    });
  }
  if (facts === null || facts === undefined) {
    return refuse(`${what}: ${kindLabel} requires a Facts field and this Task has none (absent); ${fix}`, { iid, case: 'absent' });
  }
  if (facts.length === 0) {
    return refuse(`${what}: ${kindLabel} requires a non-empty Facts field and this Task's is explicitly empty; ${fix}`, {
      iid,
      case: 'empty',
    });
  }
  const missing = missingIds(read.corpus, facts);
  if (missing.length > 0) {
    return refuse(
      `${what}: its Facts field names fact ID(s) ${missing.map((m) => JSON.stringify(m)).join(', ')} that do not exist in the ` +
        `fact corpus at ${ref} (${read.corpus.lockPath}); ${fix}`,
      { iid, case: 'nonexistent', missing, ref },
    );
  }
  return { ok: true, rule: RULE, applies: true, layerActive: true };
}

module.exports = { ADMISSION_KINDS, loadCorpus, checkWrite, checkAdmission };
