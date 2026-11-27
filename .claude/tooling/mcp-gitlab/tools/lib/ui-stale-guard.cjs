// VENDORED from agent-core@v2.39.3 — do not edit here; open a task in agent-core
/*
 * tools/lib/ui-stale-guard.cjs — the checks over the UI-elements field of a Task that read the `stack/ui` layer at the
 * project's default branch (agent-core Task #1014, child of Issue #1003; MCP-WI-30 to MCP-WI-35). Async and read-only;
 * required by the tools (work_item_create, work_item_update, item_close) only, never by policy.cjs. The format itself
 * is ui-elements-field.cjs.
 *
 * `stack/ui` is SELECTED when the `# layers:` line of `.claude/instructions.yml` at the default branch lists it
 * (VEN-ROLE-14); a missing file means not selected, and then nothing here reads a palette or a component file
 * (MCP-WI-34). ANY read or parse failure other than a 404 fails CLOSED — "could not tell" is never "not selected" and
 * never "no debt".
 *
 * THE DEBT LINES (MCP-WI-31, MCP-WI-35). A `DEBT` line is what `stack/ui/tooling/ui-linkage.cjs check` prints for a
 * component that declares an older version of a palette element (UI-LNK-27). That script reads a working tree and
 * `stack/ui` is not part of the layers this server is vendored with, so it cannot be loaded here: this module re-derives
 * the lines from the default branch over the GitLab API — the palette specs (validated as the script validates them,
 * a malformed spec is no element), the component sources under the configured directories, the
 * `implements DS-<NAME>@<version>` declarations on comment lines. For everything else the reading equals the
 * check's; MCP-WI-35 names the three points where it does not: (1) a symlink (tree mode 120000) is skipped in the
 * component scan, as the script's directory walk skips it, and a symlink POINTER that leaves the repository is not
 * detected over the API (the script calls such a spec malformed, here it is an element); (2) a
 * `.claude/ui-linkage.json` that cannot be parsed or validated fails closed, where the script exits 2; (3) the tsconfig
 * and the import graph are not read, because neither decides a DEBT line. tests/mcp-gitlab-ui-stale-close.test.sh runs
 * this reader and the script over the same fixture trees and compares the lines wherever the two are meant to agree.
 */

'use strict';

const path = require('path');

const ctxLib = require('../../context.cjs');
const { restPaginated } = require('../../gitlab.cjs');
const gate = require('./doc-first-gate.cjs');
const uiField = require('./ui-elements-field.cjs');
const wi = require('../../work-items.cjs');

const RULE = uiField.RULE;
const INSTRUCTIONS_PATH = '.claude/instructions.yml';
const CONFIG_REL = '.claude/ui-linkage.json';
const UI_LAYER = 'stack/ui';
const DESIGN_KIND_LABEL = 'kind::design';
const BATCH = 8;

// ---- the parts below mirror stack/ui/tooling/ui-linkage.cjs; keep them equal (the shared-fixture test compares) ----
const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXTENDS_RE = /^(DS-[A-Z0-9]+(?:-[A-Z0-9]+)*)@(.*)$/;
const SOURCE_EXTS = ['.ts', '.tsx', '.js', '.jsx'];
const NOT_COMPONENT_RE = /\.(?:spec|test|stories)\./;
const DECL_RE = /\bimplements[ \t]+(DS-[A-Z0-9]+(?:-[A-Z0-9]+)*)@(\S+)/g;
const TRAILING_PUNCTUATION = '.,;:)]}>\'"`';
const CANONICAL_VERSION_RE = /^(?:0|[1-9][0-9]*)$/;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*)/;

function versionToken(raw) {
  let t = raw;
  for (;;) {
    if (t.endsWith('*/')) t = t.slice(0, -2);
    else if (t.length > 0 && TRAILING_PUNCTUATION.includes(t[t.length - 1])) t = t.slice(0, -1);
    else return t;
  }
}

function cmp(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function normalizeRel(value) {
  if (typeof value !== 'string' || value.trim() === '') return { error: 'must be a non-empty string path' };
  if (value.includes('\\')) return { error: 'must use "/" separators' };
  const n = path.posix.normalize(value).replace(/\/+$/, '') || '.';
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n) || n === '..' || n.startsWith('../')) {
    return { error: 'must be a repo-root-relative path inside the repository' };
  }
  return { path: n };
}

/** The linkage config (all keys optional); throws on an unreadable or invalid one, as the script's usage error. */
function parseConfig(text) {
  const cfg = { palette: 'design/palette', components: ['src'] };
  if (text === null) return cfg;
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`${CONFIG_REL} is unreadable: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${CONFIG_REL} must be a JSON object`);
  for (const key of Object.keys(raw)) {
    if (key === 'palette') {
      const r = normalizeRel(raw.palette);
      if (r.error) throw new Error(`${CONFIG_REL} key "palette" ${r.error}`);
      cfg.palette = r.path;
    } else if (key === 'components') {
      if (!Array.isArray(raw.components)) throw new Error(`${CONFIG_REL} key "components" must be an array of directory paths`);
      cfg.components = raw.components.map((d) => {
        const r = normalizeRel(d);
        if (r.error) throw new Error(`${CONFIG_REL} key "components" entry ${JSON.stringify(d)} ${r.error}`);
        return r.path;
      });
    } else if (key === 'requireAllImplemented') {
      if (typeof raw.requireAllImplemented !== 'boolean') throw new Error(`${CONFIG_REL} key "requireAllImplemented" must be a boolean`);
    } else if (key === 'tsconfig') {
      const r = normalizeRel(raw.tsconfig);
      if (r.error) throw new Error(`${CONFIG_REL} key "tsconfig" ${r.error}`);
    } else if (key === 'screenStyles') {
      // Validated as the script validates it; the guard reads no screen stylesheet.
      const r = normalizeRel(raw.screenStyles);
      if (r.error || r.path === '.') throw new Error(`${CONFIG_REL} key "screenStyles" ${r.error || 'must be a directory below the repository root'}`);
    } else {
      throw new Error(`${CONFIG_REL} has an unknown key "${key}"`);
    }
  }
  return cfg;
}

// The raw JSON token of a TOP-LEVEL key (`version` must be written without a fraction or exponent).
function topLevelRawToken(text, key) {
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (depth === 1 && text.slice(i + 1, j) === key) {
        let k = j + 1;
        while (/\s/.test(text[k])) k++;
        if (text[k] === ':') {
          k++;
          while (/\s/.test(text[k])) k++;
          let e = k;
          while (e < text.length && !/[\s,}\]]/.test(text[e])) e++;
          return text.slice(k, e);
        }
      }
      i = j + 1;
      continue;
    }
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
    i++;
  }
  return null;
}

const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

/** Validates one parsed spec like the script's validateSpec; `exists(rel)` is the async file-presence probe. Returns `{element}` or `{reason}`. */
async function validateSpec(exists, baseName, text, relPath) {
  let spec;
  try { spec = JSON.parse(text); } catch (e) { return { reason: `not valid JSON: ${e.message}` }; }
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return { reason: 'the spec must be a JSON object' };
  for (const k of ['id', 'version', 'sizes', 'variants', 'states', 'events', 'textSlots', 'styles']) {
    if (!(k in spec)) return { reason: `missing required key "${k}"` };
  }
  if (typeof spec.id !== 'string' || !ID_RE.test(spec.id)) return { reason: 'bad "id"' };
  if (spec.id !== baseName) return { reason: `"id" ${spec.id} must equal the file base name ${baseName}` };
  const token = topLevelRawToken(text, 'version');
  if (!Number.isSafeInteger(spec.version) || spec.version < 1 || !/^[0-9]+$/.test(token || '')) return { reason: 'bad "version"' };

  // the optional `extends`: DS-<BASE>@<canonical integer>; own states may then be empty
  let ext = null;
  if ('extends' in spec) {
    const m = typeof spec.extends === 'string' ? EXTENDS_RE.exec(spec.extends) : null;
    if (m === null || !CANONICAL_VERSION_RE.test(m[2])) return { reason: 'bad "extends"' };
    ext = { base: m[1], pin: m[2] };
  }

  const nameList = (key) => {
    const v = spec[key];
    if (!Array.isArray(v)) return `"${key}" must be an array`;
    const seen = new Set();
    for (const n of v) {
      if (typeof n !== 'string' || !NAME_RE.test(n)) return `"${key}" entry ${JSON.stringify(n)} is not a name`;
      if (seen.has(n)) return `"${key}" entry "${n}" is duplicated`;
      seen.add(n);
    }
    return null;
  };
  for (const key of ['sizes', 'variants']) {
    const err = nameList(key);
    if (err) return { reason: err };
  }

  const pointer = async (value) => {
    const r = normalizeRel(value);
    if (r.error) return { reason: `pointer ${JSON.stringify(value)} ${r.error}` };
    if (!(await exists(r.path))) return { reason: `pointer ${JSON.stringify(value)} names no existing file` };
    return { path: r.path };
  };
  const objectList = async (key, required, optional, nonEmptyArray) => {
    const v = spec[key];
    if (!Array.isArray(v)) return `"${key}" must be an array`;
    if (nonEmptyArray && v.length === 0) return `"${key}" must not be empty`;
    const seen = new Set();
    for (const o of v) {
      if (o === null || typeof o !== 'object' || Array.isArray(o)) return `"${key}" entry must be an object`;
      if (typeof o.name !== 'string' || !NAME_RE.test(o.name)) return `"${key}" entry name is not a name`;
      if (seen.has(o.name)) return `"${key}" entry name "${o.name}" is duplicated`;
      seen.add(o.name);
      for (const f of required) {
        if (f === 'sample') {
          if (typeof o.sample !== 'string') return `"${key}" entry "${o.name}" needs a "sample" pointer`;
          const p = await pointer(o.sample); // eslint-disable-line no-await-in-loop -- few pointers per spec
          if (p.reason) return `"${key}" entry "${o.name}": ${p.reason}`;
        } else if (!isNonEmptyString(o[f])) {
          return `"${key}" entry "${o.name}" needs a non-empty string "${f}"`;
        }
      }
      for (const f of optional) {
        if (f in o && !isNonEmptyString(o[f])) return `"${key}" entry "${o.name}": "${f}" must be a non-empty string when present`;
      }
    }
    return null;
  };
  let err = await objectList('states', ['sample'], [], ext === null);
  if (err) return { reason: err };
  err = await objectList('events', ['meaning'], ['payload'], false);
  if (err) return { reason: err };
  err = await objectList('textSlots', ['purpose'], [], false);
  if (err) return { reason: err };
  if (!Array.isArray(spec.styles) || spec.styles.length === 0) return { reason: '"styles" must be a non-empty array of pointers' };
  for (const s of spec.styles) {
    const p = await pointer(s); // eslint-disable-line no-await-in-loop -- few pointers per spec
    if (p.reason) return { reason: `"styles" ${p.reason}` };
  }
  return { element: { id: spec.id, version: spec.version, path: relPath, extends: ext } };
}

/** `implements DS-<NAME>@<version>` declarations of one source text: only comment lines count. */
function declarationsOf(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line) => {
    if (!COMMENT_LINE_RE.test(line)) return;
    DECL_RE.lastIndex = 0;
    let m;
    while ((m = DECL_RE.exec(line)) !== null) {
      const version = versionToken(m[2]);
      if (version === '') continue;
      found.push({ id: m[1], version });
    }
  });
  return found;
}
// ---- end of the mirrored parts ----

async function mapBatched(list, fn) {
  const out = [];
  for (let i = 0; i < list.length; i += BATCH) {
    // eslint-disable-next-line no-await-in-loop -- one batch at a time, on purpose
    out.push(...(await Promise.all(list.slice(i, i + BATCH).map(fn))));
  }
  return out;
}

/** The entries of one directory (or, `recursive`, of its whole subtree) at a ref; an absent directory is an empty list. */
async function listTree(client, projectId, dir, ref, recursive) {
  const query = { ref };
  if (recursive) query.recursive = 'true';
  if (dir !== '.') query.path = dir;
  try {
    return await restPaginated(client, ctxLib.projectPath(projectId, '/repository/tree'), query);
  } catch (err) {
    if (err && err.statusCode === 404) return [];
    throw err;
  }
}

function failedRead(what, ref, err) {
  return {
    ok: false,
    rule: RULE,
    reason:
      `${what}: the stack/ui state at ${ref} could not be read (${err && err.message ? err.message : err}) — ` +
      'refusing rather than reading "could not tell" as "stack/ui not selected" or "no debt"',
    failedRead: true,
    ref,
  };
}

/** Whether `stack/ui` is selected at `ref` (MCP-WI-31). THROWS on a failed read. */
async function isSelected(client, projectId, ref) {
  const raw = await gate.readRaw(client, projectId, INSTRUCTIONS_PATH, ref);
  if (raw.absent) return false;
  const m = /^#\s*layers:\s*(.*)$/m.exec(raw.text.replace(/\r/g, ''));
  return m !== null && m[1].split(',').map((s) => s.trim()).includes(UI_LAYER);
}

async function readConfig(client, projectId, ref) {
  const raw = await gate.readRaw(client, projectId, CONFIG_REL, ref);
  return parseConfig(raw.absent ? null : raw.text);
}

/**
 * The debt lines at `ref` (MCP-WI-31): `[{component, element, declared, current, line}]`, sorted like the script's
 * output. THROWS on any failed read or invalid config.
 */
async function readDebt(client, projectId, ref) {
  const cfg = await readConfig(client, projectId, ref);

  // Palette: the immediate `.json` files of the palette directory; a spec that fails validation is no element.
  const entries = await listTree(client, projectId, cfg.palette, ref, false);
  const prefix = cfg.palette === '.' ? '' : `${cfg.palette}/`;
  const names = entries
    .filter((e) => e && e.type === 'blob' && typeof e.path === 'string' && e.path.startsWith(prefix)
      && !e.path.slice(prefix.length).includes('/') && e.path.endsWith('.json'))
    .map((e) => e.path.slice(prefix.length))
    .sort(cmp);
  const presence = new Map();
  const exists = async (rel) => {
    if (!presence.has(rel)) presence.set(rel, gate.readRaw(client, projectId, rel, ref).then((r) => !r.absent));
    return presence.get(rel);
  };
  const elements = new Map();
  await mapBatched(names, async (name) => {
    const raw = await gate.readRaw(client, projectId, prefix + name, ref);
    if (raw.absent) return;
    const r = await validateSpec(exists, name.slice(0, -'.json'.length), raw.text.replace(/^﻿/, ''), prefix + name);
    if (r.element) elements.set(r.element.id, r.element);
  });

  // Components: source files under the configured directories (no node_modules directory, no spec/test/stories).
  const files = new Set();
  for (const dir of cfg.components) {
    // eslint-disable-next-line no-await-in-loop -- a handful of configured directories
    for (const e of await listTree(client, projectId, dir, ref, true)) {
      if (!e || e.type !== 'blob' || typeof e.path !== 'string' || e.mode === '120000') continue;
      const rel = dir === '.' || e.path.startsWith(`${dir}/`) ? (dir === '.' ? e.path : e.path.slice(dir.length + 1)) : null;
      if (rel === null) continue;
      if (rel.split('/').slice(0, -1).includes('node_modules')) continue;
      const base = path.posix.basename(e.path);
      if (SOURCE_EXTS.includes(path.posix.extname(base)) && !NOT_COMPONENT_RE.test(base)) files.add(e.path);
    }
  }
  const lines = new Map();
  // A derived element whose pinned base version is a plain integer below the base's current one is a debt of the
  // derived element, like an older component declaration; the spec file stands in for the component.
  for (const el of elements.values()) {
    const base = el.extends === null ? undefined : elements.get(el.extends.base);
    if (!base || String(base.version) === el.extends.pin || !(BigInt(el.extends.pin) < BigInt(base.version))) continue;
    const line = `DEBT ${el.path}: ${el.id} extends ${el.extends.base}@${el.extends.pin}, current version is ${base.version}`;
    lines.set(line, { component: el.path, element: el.id, declared: el.extends.pin, current: String(base.version), line });
  }
  await mapBatched([...files].sort(cmp), async (file) => {
    const raw = await gate.readRaw(client, projectId, file, ref);
    if (raw.absent) return;
    for (const d of declarationsOf(raw.text)) {
      const el = elements.get(d.id);
      if (!el || String(el.version) === d.version) continue;
      // Only a plain integer below the element's version is a debt; any other spelling is a failure of the script, not a debt.
      if (!CANONICAL_VERSION_RE.test(d.version) || !(BigInt(d.version) < BigInt(el.version))) continue;
      const line = `DEBT ${file}: ${d.id}@${d.version} declared, current version is ${el.version}`;
      lines.set(line, { component: file, element: d.id, declared: d.version, current: String(el.version), line });
    }
  });
  return [...lines.values()].sort((a, b) => cmp(a.line, b.line));
}

/** Debt elements -> sorted list of the components declaring them. */
function groupByElement(debt) {
  const by = new Map();
  for (const d of debt) {
    if (!by.has(d.element)) by.set(d.element, new Set());
    by.get(d.element).add(d.component);
  }
  return new Map([...by].sort((a, b) => cmp(a[0], b[0])).map(([id, set]) => [id, [...set].sort(cmp)]));
}

const describe = (by, ids) => ids.map((id) => `${JSON.stringify(id)} (declared by ${by.get(id).join(', ')})`).join('; ');

/**
 * Every write of the UI-elements field (MCP-WI-30): with `stack/ui` selected, an ID with no `<palette>/<ID>.json` at
 * the default branch is refused, naming it. `uiElements` undefined/null = the write leaves the field untouched = not
 * validated, no read made.
 */
async function checkWrite(client, projectId, ref, uiElements, what) {
  if (uiElements === undefined || uiElements === null) return { ok: true, rule: RULE, validated: false };
  const shape = uiField.validateUiElementsList(uiElements);
  if (!shape.ok) return shape;
  let palette;
  try {
    if (!(await isSelected(client, projectId, ref))) return { ok: true, rule: RULE, validated: false, layerSelected: false };
    palette = (await readConfig(client, projectId, ref)).palette;
  } catch (err) {
    return failedRead(what, ref, err);
  }
  const missing = [];
  try {
    for (const id of uiElements) {
      // An ID that is not a well-formed element ID names no file; it is never put into a path.
      // eslint-disable-next-line no-await-in-loop -- one small file probe per listed ID
      const present = ID_RE.test(id) && !(await gate.readRaw(client, projectId, `${palette === '.' ? '' : `${palette}/`}${id}.json`, ref)).absent;
      if (!present) missing.push(id);
    }
  } catch (err) {
    return failedRead(what, ref, err);
  }
  if (missing.length > 0) {
    return uiField.refuse(
      `${what}: UI element ID(s) ${missing.map((m) => JSON.stringify(m)).join(', ')} name no palette element at ${ref} ` +
        `(no ${palette}/<ID>.json there); a UI-elements field names existing palette elements only`,
      { missing, ref },
    );
  }
  return { ok: true, rule: RULE, validated: true, layerSelected: true };
}

/** The element IDs named by the UI-elements field of every OPEN Task other than `exceptIid`. */
async function namedByOpenTasks(client, projectId, exceptIid) {
  const issues = await wi.listIssues(client, projectId, { state: 'opened' });
  const named = new Set();
  for (const issue of issues) {
    if (!issue || Number(issue.iid) === exceptIid) continue;
    if (String(issue.issue_type || issue.type || '').toLowerCase() !== 'task') continue;
    const parsed = uiField.parseUiElements(typeof issue.description === 'string' ? issue.description : '');
    if (parsed.ok && Array.isArray(parsed.value)) for (const id of parsed.value) named.add(id);
  }
  return named;
}

/**
 * The `item_close` checks on a Task (MCP-WI-32, MCP-WI-33). `labels` are the Task's labels, `uiElements` its parsed
 * field (null = absent) and `uiElementsError` the parse refusal text when the stored block is unreadable. Refuses
 * before any mutation; never worked around.
 */
async function checkClose(client, projectId, ref, { iid, labels, uiElements, uiElementsError }) {
  const what = `Task #${iid} cannot be closed`;
  try {
    if (!(await isSelected(client, projectId, ref))) return { ok: true, rule: RULE, applies: false, layerSelected: false };
  } catch (err) {
    return failedRead(what, ref, err);
  }
  if (uiElementsError) {
    return uiField.refuse(
      `${what}: stack/ui is selected and the Task's UI-elements field is unreadable (${uiElementsError}); ` +
        'set it with work_item_update (uiElements: the palette element IDs the Task brings up to date, or [])',
      { iid, case: 'unreadable' },
    );
  }
  const isDesign = Array.isArray(labels) && labels.includes(DESIGN_KIND_LABEL);
  const listed = Array.isArray(uiElements) ? uiElements : [];
  if (!isDesign && listed.length === 0) return { ok: true, rule: RULE, applies: false, layerSelected: true };

  let by;
  let named = null;
  try {
    by = groupByElement(await readDebt(client, projectId, ref));
    if (isDesign && by.size > 0) named = await namedByOpenTasks(client, projectId, iid);
  } catch (err) {
    return failedRead(what, ref, err);
  }

  // MCP-WI-32: a debt element no other open Task names.
  if (isDesign) {
    const uncovered = [...by.keys()].filter((id) => !named.has(id));
    if (uncovered.length > 0) {
      return uiField.refuse(
        `${what}: stack/ui is selected and ${ref} has older-version debt (DEBT lines of the linkage check) in ${uncovered.length === 1 ? 'an element' : 'elements'} that no open Task names in its UI-elements field: ` +
          `${describe(by, uncovered)}. Create a catch-up Task whose uiElements names ${uncovered.length === 1 ? 'it' : 'them'} ` +
          '(work_item_create with uiElements), then close this Task again',
        { iid, case: 'design-debt-uncovered', elements: Object.fromEntries(uncovered.map((id) => [id, by.get(id)])), ref },
      );
    }
  }
  // MCP-WI-33: a named element that is still a debt element.
  const stillDebt = listed.filter((id) => by.has(id));
  if (stillDebt.length > 0) {
    return uiField.refuse(
      `${what}: its UI-elements field names ${stillDebt.length === 1 ? 'an element' : 'elements'} whose code is still on an older version on ${ref}: ` +
        `${describe(by, stillDebt)}. Merge the component change that declares the current version to ${ref}, ` +
        'or correct the list with work_item_update (uiElements)',
      { iid, case: 'named-element-still-debt', elements: Object.fromEntries(stillDebt.map((id) => [id, by.get(id)])), ref },
    );
  }
  return { ok: true, rule: RULE, applies: true, layerSelected: true };
}

module.exports = { isSelected, readDebt, checkWrite, checkClose, parseConfig, declarationsOf };
