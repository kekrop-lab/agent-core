// VENDORED from agent-core@v2.52.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/requirements-layer.cjs — the checks over an Issue's requirement field that read the requirements layer
 * at the project's default branch (agent-core Task #974, child of Issue #973). The Issue-side counterpart of
 * facts-layer.cjs: async and read-only, required by the tools (work_item_create, work_item_update, item_close) only,
 * never by policy.cjs, which stays pure — the format itself is requirements-field.cjs.
 *
 * The layer is CONFIGURED when `.claude/docs-facts.json` at the default branch has `requirements.path` or
 * `requirements.linked`. A 404 on the config, or a config with neither key, means "layer off": nothing is validated
 * and nothing is required. ANY OTHER read or parse failure fails CLOSED — "could not tell whether the layer is on"
 * (or what it holds) must never read as "off" or as "satisfied".
 *
 * What is read, all at the default branch, never from a working copy:
 *   - the KNOWN requirements: the requirement facts of the local package (`requirements.path`; with each fact's
 *     `implemented-by` names), or for `requirements.linked` the `requirementIds` of the committed lock copy (a copy
 *     absent at its path is an empty set; the copy carries no status and no `implemented-by`).
 *   - the NAMED requirements (`item_close` only): the `implements:` line of every implementation fact file of this
 *     repository, i.e. every `.md` under `docsPaths` except the package itself and the translation directory. In a
 *     linked implementer these are its own fact files.
 *   - `checkWrite`: every write of the field refuses an ID that is not a known requirement.
 *   - the STALE PINS (`item_close`, `requirements.path` only, MCP-WI-28): the `requirementPins` of the lock at the default
 *     branch against the requirement's stamp there, taken from the lock's fact entry with doc-first-gate's stampOfEntry
 *     (the one stamp computation the server shares with docs-facts.cjs stampOf). On the default branch `check` is green,
 *     so the lock entry of a requirement equals its live text; an edit without `accept` never reaches it.
 *   - `checkClose`: the refusals of `item_close` on an Issue.
 */

'use strict';

const gate = require('./doc-first-gate.cjs');
const { RULE, refuse, validateRequirementsList } = require('./requirements-field.cjs');

const BATCH = 8;

/** Runs `fn` over `list` in bounded batches: a repository of hundreds of fact files must not open hundreds of requests at once. */
async function mapBatched(list, fn) {
  const out = [];
  for (let i = 0; i < list.length; i += BATCH) {
    // eslint-disable-next-line no-await-in-loop -- one batch at a time, on purpose
    out.push(...(await Promise.all(list.slice(i, i + BATCH).map(fn))));
  }
  return out;
}

function isUnder(file, dir) {
  return dir === '.' || file === dir || file.startsWith(`${dir}/`);
}

/**
 * Every requirement heading of one package file's text, with its `implemented-by` names (null when the item is
 * absent). Mirrors the metadata shape of the docs layer: the item sits in the bold-key list under the heading.
 */
function requirementsOfText(text) {
  const out = new Map();
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const h = /^### (\S+) — /.exec(lines[i]);
    if (!h) continue;
    let implementedBy = null;
    for (let j = i + 1; j < lines.length && lines[j].trim() !== '' && !lines[j].startsWith('### '); j += 1) {
      const m = /^- \*\*implemented-by:\*\*(.*)$/.exec(lines[j]);
      if (m) implementedBy = m[1].split(',').map((s) => s.trim()).filter((s) => s !== '');
    }
    out.set(h[1], implementedBy);
  }
  return out;
}

/** The IDs of the `implements:` line of one implementation fact file: its first non-blank line, before any fact heading. */
function implementsOfText(text) {
  for (const line of String(text).replace(/\r\n/g, '\n').split('\n')) {
    if (line.trim() === '') continue;
    const m = /^implements:(.*)$/.exec(line);
    return m ? m[1].split(',').map((s) => s.trim()).filter((s) => s !== '') : [];
  }
  return [];
}

/**
 * Reads the layer state at `ref`. Resolves `{layerActive:false}` or `{layerActive:true, mode, known:Map(id ->
 * implementedBy|null), selfName, implementersListed, docs, reqPath, configPath}`; THROWS on any read/parse failure
 * other than a 404 (callers turn that into a fail-closed refusal).
 */
async function loadState(client, projectId, ref) {
  const configRaw = await gate.readRaw(client, projectId, gate.DOCS_FACTS_CONFIG_PATH, ref);
  if (configRaw.absent) return { layerActive: false };
  // Whether the layer is on is decided first: a bad docsPaths/lockPath/translationPath in a repository without the
  // requirements layer must not change how it closes Issues. The docs paths are validated only once the layer is on.
  let cfg;
  try {
    cfg = JSON.parse(configRaw.text);
  } catch (err) {
    throw new Error(`${gate.DOCS_FACTS_CONFIG_PATH} is not valid JSON: ${err.message}`);
  }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`${gate.DOCS_FACTS_CONFIG_PATH} must be a JSON object`);
  const r = cfg.requirements;
  if (r === undefined) return { layerActive: false };
  if (!r || typeof r !== 'object' || Array.isArray(r)) {
    throw new Error(`${gate.DOCS_FACTS_CONFIG_PATH} "requirements" must be an object`);
  }
  const hasPath = Object.prototype.hasOwnProperty.call(r, 'path');
  const hasLinked = Object.prototype.hasOwnProperty.call(r, 'linked');
  if (!hasPath && !hasLinked) return { layerActive: false };
  if (hasPath && hasLinked) {
    throw new Error(`${gate.DOCS_FACTS_CONFIG_PATH} sets both requirements.path and requirements.linked; exactly one is allowed`);
  }

  const docs = gate.parseDocsConfig(configRaw.text);
  const known = new Map();
  let reqPath = null;
  let mode;
  if (hasPath) {
    mode = 'path';
    if (typeof r.path !== 'string' || r.path.trim() === '') {
      throw new Error(`${gate.DOCS_FACTS_CONFIG_PATH} "requirements.path" must be a non-empty string`);
    }
    reqPath = gate.normRel(r.path);
    const files = await gate.listPackageFiles({ client, projectId, reqPath, ref });
    const parsed = await mapBatched(files, async (file) => {
      const raw = await gate.readRaw(client, projectId, file, ref);
      return raw.absent ? new Map() : requirementsOfText(raw.text);
    });
    for (const m of parsed) for (const [id, by] of m) known.set(id, by);
  } else {
    mode = 'linked';
    const entry = Array.isArray(cfg.linkedRepositories) ? cfg.linkedRepositories.find((e) => e && e.project === r.linked) : null;
    if (!entry || typeof entry.copyPath !== 'string' || entry.copyPath.trim() === '') {
      throw new Error(`${gate.DOCS_FACTS_CONFIG_PATH} "requirements.linked" ${JSON.stringify(r.linked)} names no linkedRepositories entry with a copyPath`);
    }
    const copyPath = gate.normRel(entry.copyPath);
    const raw = await gate.readRaw(client, projectId, copyPath, ref);
    if (!raw.absent) {
      let copy;
      try {
        copy = JSON.parse(raw.text);
      } catch (err) {
        throw new Error(`the lock copy ${copyPath} is not valid JSON: ${err.message}`);
      }
      if (!copy || !Array.isArray(copy.requirementIds) || copy.requirementIds.some((x) => typeof x !== 'string')) {
        throw new Error(`the lock copy ${copyPath} has no "requirementIds" array of strings`);
      }
      for (const id of copy.requirementIds) known.set(id, null);
    }
  }

  const implementers = Array.isArray(r.implementers) ? r.implementers : null;
  const selfEntry = implementers ? implementers.find((e) => e && e.self === true) : null;
  return {
    layerActive: true,
    mode,
    known,
    implementersListed: implementers !== null,
    selfName: selfEntry && typeof selfEntry.name === 'string' ? selfEntry.name : null,
    docs,
    reqPath,
    configPath: gate.DOCS_FACTS_CONFIG_PATH,
  };
}

/** The set of requirement IDs named by an `implements:` line of this repository's fact files at `ref`. Throws on a failed read. */
async function readNamed(client, projectId, ref, state) {
  const files = new Set();
  for (const dp of state.docs.docsPaths) {
    // eslint-disable-next-line no-await-in-loop -- one small list per configured docs directory
    for (const f of await gate.listPackageFiles({ client, projectId, reqPath: dp, ref })) {
      if (isUnder(f, state.docs.translationPath)) continue;
      if (state.reqPath !== null && isUnder(f, state.reqPath)) continue; // the package holds requirements, not implementations
      files.add(f);
    }
  }
  const named = new Set();
  const lists = await mapBatched([...files].sort(), async (file) => {
    const raw = await gate.readRaw(client, projectId, file, ref);
    return raw.absent ? [] : implementsOfText(raw.text);
  });
  for (const ids of lists) for (const id of ids) named.add(id);
  return named;
}

/** A thrown read failure folded into a fail-closed refusal (never read as "layer off" or as "satisfied"). */
function failedRead(what, ref, err) {
  return refuse(
    `${what}: the requirements-layer state at ${ref} could not be read (${err && err.message ? err.message : err}) — ` +
      'refusing rather than reading "could not tell" as "layer absent"',
    { failedRead: true, ref },
  );
}

/**
 * The stale pins of `ids` in the lock at `ref`: Map(id -> sorted files whose pinned stamp differs from the requirement's
 * current one). An absent lock has no pins. THROWS on an unreadable lock, on a malformed `requirementPins`, and on a pin of
 * a requirement the lock holds no fact entry for (no current stamp to compare with): never read as "not stale".
 */
async function readStalePins(client, projectId, ref, state, ids) {
  const raw = await gate.readRaw(client, projectId, state.docs.lockPath, ref);
  const stale = new Map();
  if (raw.absent) return stale;
  const lock = gate.parseLock(raw.text, `${state.docs.lockPath}@${ref}`);
  const pins = JSON.parse(raw.text).requirementPins;
  if (pins === undefined) return stale;
  if (!pins || typeof pins !== 'object' || Array.isArray(pins)) throw new Error(`the lock ${state.docs.lockPath} has a malformed "requirementPins"`);
  for (const file of Object.keys(pins).sort()) {
    const byId = pins[file];
    if (!byId || typeof byId !== 'object' || Array.isArray(byId)) throw new Error(`the lock ${state.docs.lockPath} has a malformed requirementPins entry for ${file}`);
    for (const id of ids) {
      if (!Object.prototype.hasOwnProperty.call(byId, id)) continue;
      const entry = lock.facts[id];
      if (!entry) throw new Error(`the lock ${state.docs.lockPath} pins ${id} in ${file} but holds no fact entry for it`);
      if (byId[id] !== gate.stampOfEntry(entry)) {
        if (!stale.has(id)) stale.set(id, []);
        stale.get(id).push(file);
      }
    }
  }
  return stale;
}

const quoteAll = (ids) => ids.map((m) => JSON.stringify(m)).join(', ');

/**
 * Every write of the requirement field (MCP-WI-21): with the layer configured, an ID that is not a known
 * requirement is refused, naming it. `requirements` undefined/null = the write leaves the field untouched = not
 * validated at all (no read is made).
 */
async function checkWrite(client, projectId, ref, requirements, what) {
  if (requirements === undefined || requirements === null) return { ok: true, rule: RULE, validated: false };
  const shape = validateRequirementsList(requirements);
  if (!shape.ok) return shape;
  let state;
  try {
    state = await loadState(client, projectId, ref);
  } catch (err) {
    return failedRead(what, ref, err);
  }
  if (!state.layerActive) return { ok: true, rule: RULE, validated: false, layerActive: false };
  const missing = requirements.filter((id) => !state.known.has(id));
  if (missing.length > 0) {
    return refuse(
      `${what}: requirement ID(s) ${quoteAll(missing)} are not requirements known to this repository at ${ref}; ` +
        'a requirement field names existing requirements only (look them up with docs-facts.cjs find / show)',
      { missing, ref },
    );
  }
  return { ok: true, rule: RULE, validated: true, layerActive: true };
}

/**
 * The requirement check of `item_close` on an Issue (MCP-WI-22 to MCP-WI-27). `requirements` is the parsed field
 * (null = absent) and `requirementsError` the parse refusal text when the stored block is unreadable. Refuses
 * before any mutation; never worked around.
 */
async function checkClose(client, projectId, ref, { iid, requirements, requirementsError }) {
  const what = `Issue #${iid} cannot be closed`;
  let state;
  try {
    state = await loadState(client, projectId, ref);
  } catch (err) {
    return failedRead(what, ref, err);
  }
  if (!state.layerActive) return { ok: true, rule: RULE, applies: false, layerActive: false };

  const setField = 'set the requirement field with work_item_update (requirements: the requirement IDs this Issue delivers, or [] when it delivers none)';
  if (requirementsError) {
    return refuse(`${what}: this repository has the requirements layer and the Issue's requirement field is unreadable (${requirementsError}); ${setField}`, {
      iid,
      case: 'unreadable',
    });
  }
  // MCP-WI-23: absent is told apart from an explicit empty list.
  if (requirements === null || requirements === undefined) {
    return refuse(`${what}: this repository has the requirements layer and the Issue has no requirement field (absent); ${setField}`, {
      iid,
      case: 'absent',
    });
  }
  if (requirements.length === 0) return { ok: true, rule: RULE, applies: true, layerActive: true };

  // MCP-WI-24
  const unknown = requirements.filter((id) => !state.known.has(id));
  if (unknown.length > 0) {
    return refuse(
      `${what}: its requirement field lists ${quoteAll(unknown)}, which ${unknown.length === 1 ? 'is' : 'are'} not known to this repository at ${ref}; ` +
        'correct the list with work_item_update (requirements)',
      { iid, case: 'unknown', missing: unknown, ref },
    );
  }

  // MCP-WI-25: only where this repository can read `implemented-by` (the package repository with implementers).
  if (state.mode === 'path' && state.implementersListed) {
    const foreign = requirements.filter((id) => {
      const by = state.known.get(id);
      return !(state.selfName !== null && Array.isArray(by) && by.includes(state.selfName));
    });
    if (foreign.length > 0) {
      return refuse(
        `${what}: this repository is not in the implemented-by of ${quoteAll(foreign)}, so ${foreign.length === 1 ? 'it is' : 'they are'} not this repository's to deliver; ` +
          'correct the list with work_item_update (requirements)',
        { iid, case: 'not-implementer', missing: foreign, ref },
      );
    }
  }

  // MCP-WI-26: named by an implements line on the default branch on the server.
  let named;
  try {
    named = await readNamed(client, projectId, ref, state);
  } catch (err) {
    return failedRead(what, ref, err);
  }
  const unimplemented = requirements.filter((id) => !named.has(id));
  if (unimplemented.length > 0) {
    return refuse(
      `${what}: ${quoteAll(unimplemented)} ${unimplemented.length === 1 ? 'is' : 'are'} listed in its requirement field but no "implements:" line of this repository names ${unimplemented.length === 1 ? 'it' : 'them'} on ${ref}; ` +
        `implement ${unimplemented.length === 1 ? 'it' : 'them'} (an implements line merged to ${ref}), or correct the list with work_item_update (requirements)`,
      { iid, case: 'not-implemented', missing: unimplemented, ref },
    );
  }

  // MCP-WI-28: with the package in this repository, a named requirement whose pin is stale on the default branch.
  if (state.mode === 'path') {
    let stale;
    try {
      stale = await readStalePins(client, projectId, ref, state, requirements);
    } catch (err) {
      return failedRead(what, ref, err);
    }
    if (stale.size > 0) {
      const ids = [...stale.keys()];
      const where = ids.map((id) => `${JSON.stringify(id)} in ${stale.get(id).join(', ')}`).join('; ');
      return refuse(
        `${what}: its requirement field lists ${quoteAll(ids)}, whose implements pin is stale on ${ref} (${where}); the requirement changed after the file was accepted. ` +
          `Review the file against the changed requirement (change the fact first if they no longer match) and run docs-facts accept of a fact of the file, merged to ${ref}, ` +
          'or correct the list with work_item_update (requirements)',
        { iid, case: 'stale-pin', stale: Object.fromEntries(stale), ref },
      );
    }
  }
  return { ok: true, rule: RULE, applies: true, layerActive: true };
}

module.exports = { loadState, readNamed, requirementsOfText, implementsOfText, checkWrite, checkClose };
