// VENDORED from agent-core@v2.66.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/ui-stale-guard.cjs — the checks over the UI-elements field of a Task that read the `stack/ui` layer at the
 * project's default branch (agent-core Task #1014, child of Issue #1003; MCP-WI-30 to MCP-WI-35, MCP-WI-41). Async and
 * read-only; required by the tools (work_item_create, work_item_update, item_close) only, never by policy.cjs. The
 * format itself is ui-elements-field.cjs.
 *
 * `stack/ui` is SELECTED when the `# layers:` line of `.claude/instructions.yml` at the default branch lists it
 * (VEN-ROLE-14); a missing file means not selected, and then nothing here reads a palette or a component file
 * (MCP-WI-34). ANY read or parse failure other than a 404 fails CLOSED — "could not tell" is never "not selected" and
 * never "no debt".
 *
 * THE ENTITIES. The palette is the base elements and the blocks that the entity discovery of
 * `stack/ui/tooling/ui-entities.cjs` finds (UI-ENT-1): a folder with a `design/<name>.json` passport of that folder.
 * That module reads a working tree and `stack/ui` is not part of the layers this server is vendored with, so it cannot
 * be loaded here: this module finds the same passports in ONE recursive listing of the default branch's tree and reads
 * them over the GitLab API. A default branch whose tree holds a directory of the old layout (UI-ENT-6) is refused,
 * naming the directory and the migration section (MCP-WI-41), never read as a palette with no element.
 *
 * THE DEBT LINES (MCP-WI-31, MCP-WI-35). A `DEBT` line is what `stack/ui/tooling/ui-linkage.cjs check` prints for a
 * component that declares an older version of a palette element (UI-LNK-27). This module re-derives the lines from the
 * default branch over the GitLab API — the base and block passports (validated as the script validates them, a
 * malformed passport is no element), the component sources under the configured directories, the
 * `implements DS-<NAME>@<version>` declarations on comment lines. For everything else the reading equals the
 * check's; MCP-WI-35 names the three points where it does not: (1) a symlink (tree mode 120000) is skipped in the
 * component scan, as the script's directory walk skips it, and a symlink POINTER that leaves the repository is not
 * detected over the API (the script calls such a passport malformed, here it is an element); (2) a
 * `.claude/ui-linkage.json` that cannot be parsed or validated fails closed, where the script exits 2; (3) the tsconfig
 * and the import graph are not read, because neither decides a DEBT line. tests/mcp-gitlab-ui-stale-close.test.sh runs
 * this reader and the script over the same fixture trees and compares the lines wherever the two are meant to agree.
 *
 * THE APPLICATION ROOT (UI-ROOT-14 to UI-ROOT-16). With the project layout file naming an `appRoot`, the sources lie below that
 * directory: the file is read once per run at the same ref as the other files, a 404 for it means the repository root, and a read that
 * fails, content the shared reader refuses or an `appRoot` the tree has no directory for fails closed like the linkage config. The
 * listing is then cut to the application root and its paths are taken relative to it (the entity shapes, the debt lines), while
 * `.claude/ui-linkage.json` is still read from the repository root.
 */

'use strict';

const path = require('path');

const gate = require('./doc-first-gate.cjs');
const { walkRecursiveTreeEntries } = require('./repo-tree.cjs');
const uiField = require('./ui-elements-field.cjs');
const wi = require('../../work-items.cjs');

const RULE = uiField.RULE;
const INSTRUCTIONS_PATH = '.claude/instructions.yml';
const CONFIG_REL = '.claude/ui-linkage.json';
// The shared reader of the layout file (tooling/project-layout.cjs) is the one place that names and parses it; it is required where it is used.
const layoutReader = () => require('../../../project-layout.cjs');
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
  const cfg = { components: ['src'] };
  if (text === null) return cfg;
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`${CONFIG_REL} is unreadable: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${CONFIG_REL} must be a JSON object`);
  for (const key of Object.keys(raw)) {
    if (key === 'components') {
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
    } else if (key === 'palette' || key === 'screenStyles') {
      // The keys of the old layout, refused as the script refuses them; no directory is configured any more.
      throw new Error(`${CONFIG_REL} key "${key}" belongs to the old layout and is not read any more (${MIGRATION})`);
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

/** The level and the group-less shape of an entity folder path (UI-ENT-2): base, block, screen, layout or null. */
function levelOfPath(rel) {
  const s = rel.split('/');
  if (s.length === 5 && s[0] === 'src' && s[1] === 'ui' && s[2] === 'base') return 'base';
  if (s.length === 5 && s[0] === 'src' && s[1] === 'ui' && s[2] === 'blocks') return 'block';
  if (s.length === 5 && s[0] === 'src' && s[1] === 'features' && s[3] === 'blocks') return 'block';
  if (s.length === 5 && s[0] === 'src' && s[1] === 'features' && s[3] === 'screens') return 'screen';
  if (s.length === 4 && s[0] === 'src' && s[1] === 'app' && s[2] === 'layouts') return 'layout';
  return null;
}

/**
 * Validates one base or block passport like the script's parsePassport; `pathLevel` is `base` or `block`, the level the
 * path of the entity folder gives, and `exists(rel)` is the async file-presence probe. Returns `{element}` or `{reason}`.
 */
async function validatePassport(exists, pathLevel, text, relPath) {
  let spec;
  try { spec = JSON.parse(text); } catch (e) { return { reason: `not valid JSON: ${e.message}` }; }
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return { reason: 'the passport must be a JSON object' };
  if (spec.level !== pathLevel) return { reason: `"level" ${JSON.stringify(spec.level)} differs from the level of the path` };
  for (const k of ['id', 'version', 'sizes', 'variants', 'states', 'events', 'textSlots', 'styles']) {
    if (!(k in spec)) return { reason: `missing required key "${k}"` };
  }
  if (typeof spec.id !== 'string' || !ID_RE.test(spec.id)) return { reason: 'bad "id"' };
  const token = topLevelRawToken(text, 'version');
  if (!Number.isSafeInteger(spec.version) || spec.version < 1 || !/^[0-9]+$/.test(token || '')) return { reason: 'bad "version"' };

  // the optional `extends`: DS-<BASE>@<canonical integer>; own states may then be empty
  let ext = null;
  if ('extends' in spec) {
    const m = typeof spec.extends === 'string' ? EXTENDS_RE.exec(spec.extends) : null;
    if (m === null || !CANONICAL_VERSION_RE.test(m[2])) return { reason: 'bad "extends"' };
    ext = { base: m[1], pin: m[2] };
  }
  // the optional `base` (UI-PAL-13): a state name. Its name is judged against the declared states exactly where the spec has no
  // `extends` (UI-PAL-15); with `extends` the name may be an inherited state, which this guard cannot resolve (it reads one
  // passport), so it is never called malformed for it.
  if ('base' in spec && (typeof spec.base !== 'string' || !NAME_RE.test(spec.base))) return { reason: 'bad "base"' };
  // the optional `dropStates` (UI-PAL-22, UI-PAL-23), judged only as far as the own spec tells (UI-PAL-25): it needs `extends`, is an
  // array of state names, lists each once and never `default`, and names no state the own `states` declare (checked below, with the
  // states). Three cases need the resolution of `extends`, which this guard cannot do (it reads one passport), so it never calls the
  // spec malformed for them: a name that is the resolved base state, a name that no resolved state of the extended element has, and a
  // drop that leaves no resolved state in a spec with no own states.
  if ('dropStates' in spec) {
    if (ext === null) return { reason: '"dropStates" is allowed only in a spec with "extends"' };
    if (!Array.isArray(spec.dropStates)) return { reason: '"dropStates" must be an array' };
    const seenDrop = new Set();
    for (const n of spec.dropStates) {
      if (typeof n !== 'string' || !NAME_RE.test(n)) return { reason: `"dropStates" entry ${JSON.stringify(n)} is not a name` };
      if (n === 'default') return { reason: '"dropStates" must not name "default"' };
      if (seenDrop.has(n)) return { reason: `"dropStates" entry "${n}" is duplicated` };
      seenDrop.add(n);
    }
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
  if (pathLevel === 'block') {
    const v = spec.builtFrom;
    if (!Array.isArray(v)) return { reason: '"builtFrom" must be an array' };
    const seen = new Set();
    for (const id of v) {
      if (typeof id !== 'string' || !ID_RE.test(id) || seen.has(id) || id === spec.id) return { reason: `"builtFrom" entry ${JSON.stringify(id)} is not a unique ID of another entity` };
      seen.add(id);
    }
  }

  const pointer = async (value) => {
    const r = normalizeRel(value);
    if (r.error) return { reason: `pointer ${JSON.stringify(value)} ${r.error}` };
    if (!(await exists(r.path))) return { reason: `pointer ${JSON.stringify(value)} names no existing file` };
    return { path: r.path };
  };
  const objectList = async (key, required, optional, nonEmptyArray, mayHideVisual = false) => {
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
          // UI-PAL-34, UI-PAL-35: a state with `noVisual: true` renders nothing and names no sample.
          if (mayHideVisual && 'noVisual' in o) {
            if (o.noVisual !== true) return `"${key}" entry "${o.name}": "noVisual" must be the boolean true when present`;
            if ('sample' in o) return `"${key}" entry "${o.name}" has both "noVisual" and "sample"`;
            continue;
          }
          if (typeof o.sample !== 'string') return `"${key}" entry "${o.name}" needs a "sample" pointer`;
          const p = await pointer(o.sample); // eslint-disable-line no-await-in-loop -- few pointers per passport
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
  let err = await objectList('states', ['sample'], [], ext === null, true);
  if (err) return { reason: err };
  // `emulatesFocus` (UI-PAL-31..33): the only value is `true`; that it stands on every state with a visual (UI-PAL-34) is judged only in
  // a spec without `extends`, since this guard does not resolve it (UI-PAL-33). With no state with a visual the rule does not apply.
  const badFocus = spec.states.find((s) => 'emulatesFocus' in s && s.emulatesFocus !== true);
  if (badFocus !== undefined) return { reason: `state "${badFocus.name}", key "emulatesFocus": the only value is true, got ${JSON.stringify(badFocus.emulatesFocus)}` };
  const visible = spec.states.filter((s) => s.noVisual !== true);
  if (ext === null && visible.length > 0 && visible.every((s) => s.emulatesFocus === true)) return { reason: 'key "emulatesFocus" stands on every state with a visual, so the focus look would be checked in no state' };
  if ('dropStates' in spec) {
    const both = spec.dropStates.find((n) => spec.states.some((s) => s.name === n));
    if (both !== undefined) return { reason: `"dropStates" names "${both}", which "states" also declares` };
  }
  if ('base' in spec && ext === null && !spec.states.some((s) => s.name === spec.base)) return { reason: `"base" names the state "${spec.base}", which "states" does not declare` };
  // UI-PAL-35, as far as the own spec tells: an own `base` naming an own state with `noVisual` (the own entry replaces an inherited one), and,
  // without `extends`, a spec whose every state has none. What inherited states give needs the resolution, which only the check does.
  if (spec.states.some((s) => s.name === spec.base && s.noVisual)) return { reason: `"base" names the state "${spec.base}", which carries "noVisual"` };
  if (ext === null && spec.states.every((s) => s.noVisual)) return { reason: '"noVisual" is on every state' };
  err = await objectList('events', ['meaning'], ['payload'], false);
  if (err) return { reason: err };
  err = await objectList('textSlots', ['purpose'], [], false);
  if (err) return { reason: err };
  if (!Array.isArray(spec.styles) || spec.styles.length === 0) return { reason: '"styles" must be a non-empty array of pointers' };
  for (const s of spec.styles) {
    const p = await pointer(s); // eslint-disable-line no-await-in-loop -- few pointers per passport
    if (p.reason) return { reason: `"styles" ${p.reason}` };
  }
  return { element: { id: spec.id, level: pathLevel, version: spec.version, path: relPath, extends: ext } };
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

/**
 * The whole recursive tree at a ref. Walked with the keyset pagination of repo-tree.cjs, never the offset reader: that one
 * stops at 2000 rows and would fail every close in a repository of that size. An absent tree reads as empty.
 */
async function listTree(client, projectId, ref) {
  try {
    return await walkRecursiveTreeEntries(client, projectId, ref);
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
  const layers = parseLayersLine(raw.text);
  return layers !== null && layers.includes(UI_LAYER);
}

/** The layer names of the `# layers:` line of an instructions.yml text, or null when the file has no such line. */
function parseLayersLine(text) {
  const m = /^#\s*layers:\s*(.*)$/m.exec(String(text).replace(/\r/g, ''));
  return m === null ? null : m[1].split(',').map((s) => s.trim());
}

/**
 * Like isSelected, but STRICT about the line itself (MCP-PLAN-22): a file that exists and carries no `# layers:` line
 * throws, naming the file, instead of reading as "not selected". A missing file is still false; any read failure throws.
 */
async function isSelectedStrict(client, projectId, ref) {
  const raw = await gate.readRaw(client, projectId, INSTRUCTIONS_PATH, ref);
  if (raw.absent) return false;
  const layers = parseLayersLine(raw.text);
  if (layers === null) throw new Error(`${INSTRUCTIONS_PATH} at ${ref} has no parsable "# layers:" line`);
  return layers.includes(UI_LAYER);
}

async function readConfig(client, projectId, ref) {
  const raw = await gate.readRaw(client, projectId, CONFIG_REL, ref);
  return parseConfig(raw.absent ? null : raw.text);
}

/** The migration pointer every old-layout refusal carries (UI-STR-17). */
const MIGRATION = 'the section "Migrating from the old layout" of stack/ui/README.md';

/** A default branch that holds a directory of the old layout (MCP-WI-41); `dirs` is what was found, sorted. */
class OldLayoutError extends Error {
  constructor(dirs) {
    super(`the tree holds ${dirs.join(', ')}, a directory of the old UI layout; it is never read as a palette with no element. Migrate as described in ${MIGRATION}`);
    this.dirs = dirs;
  }
}

/** The directories of UI-ENT-6 in one recursive listing: directories only, whatever they hold. */
function oldLayoutDirs(tree) {
  const found = [];
  for (const e of tree) {
    if (!e || e.type !== 'tree' || typeof e.path !== 'string') continue;
    if (['design/palette', 'design/samples', 'design/style/screens'].includes(e.path)
      || /^src\/features\/[^/]+\/(?:pages|components)$/.test(e.path)
      || (/^src\/ui\/[^/]+$/.test(e.path) && e.path !== 'src/ui/base' && e.path !== 'src/ui/blocks')) found.push(e.path);
  }
  return found.sort(cmp);
}

/**
 * The entity folders of one recursive listing (UI-ENT-1): `[{dir, level, passport}]` for every folder that holds the
 * passport `design/<name>.json` of its own name, outside `node_modules`, and not inside the `design/` subfolder of
 * another entity; `level` is the level of the path (UI-ENT-2), null for no shape. Only a base element or a block is
 * a palette element, so only those are returned.
 */
function paletteFolders(tree) {
  const passports = new Map(); // folder -> passport path
  for (const e of tree) {
    if (!e || e.type !== 'blob' || typeof e.path !== 'string') continue;
    const m = /^(.+)\/design\/([^/]+)\.json$/.exec(e.path);
    if (m === null || path.posix.basename(m[1]) !== m[2]) continue;
    const segs = m[1].split('/');
    if (segs.includes('node_modules') || segs.includes('.git')) continue;
    passports.set(m[1], e.path);
  }
  const out = [];
  for (const [dir, passport] of passports) {
    const segs = dir.split('/');
    let inside = false;
    for (let i = 1; i < segs.length && !inside; i += 1) inside = passports.has(segs.slice(0, i).join('/')) && dir.startsWith(`${segs.slice(0, i).join('/')}/design/`);
    const level = levelOfPath(dir);
    if (!inside && (level === 'base' || level === 'block')) out.push({ dir, level, passport });
  }
  return out.sort((a, b) => cmp(a.dir, b.dir));
}

/**
 * The value of `appRoot` at `ref` (UI-ROOT-14, UI-ROOT-15): `.` for no layout file (a 404), else what the shared reader of the layout
 * file accepts. THROWS, naming the file, on a failed read and on content the reader refuses; `readTree` adds the refusal of a tree that
 * has no such directory. The shared reader is required here, the first time a selected layer needs it, so a project without the layer
 * never loads it.
 */
async function readAppRoot(client, projectId, ref) {
  const layout = layoutReader();
  let raw;
  try {
    raw = await gate.readRaw(client, projectId, layout.LAYOUT_FILE, ref);
  } catch (err) {
    throw new Error(`${layout.LAYOUT_FILE} could not be read at ${ref} (${err && err.message ? err.message : err})`);
  }
  if (raw.absent) return '.';
  try {
    return layout.parseLayout(raw.text);
  } catch (err) {
    if (err instanceof layout.LayoutError) throw new Error(err.message);
    throw err;
  }
}

/**
 * The whole tree of the default branch, once, cut to the application root, with the old layout refused (MCP-WI-41). Returns
 * `{tree, at}`: the entries with their paths relative to the application root, and `at(rel)`, the repository path of one of them
 * (the path to read it by). THROWS on a failed read.
 */
async function readTree(client, projectId, ref) {
  const full = await listTree(client, projectId, ref);
  const value = await readAppRoot(client, projectId, ref);
  let tree = full;
  let at = (rel) => rel;
  if (value !== '.') {
    const prefix = `${value}/`;
    tree = full.filter((e) => e && typeof e.path === 'string' && e.path.startsWith(prefix)).map((e) => ({ ...e, path: e.path.slice(prefix.length) }));
    if (tree.length === 0 && !full.some((e) => e && e.path === value && e.type === 'tree')) {
      throw new Error(`${layoutReader().LAYOUT_FILE}: key "appRoot" names ${JSON.stringify(value)}, but ${ref} has no such directory; create the directory or correct the value of "appRoot"`);
    }
    at = (rel) => `${prefix}${rel}`;
  }
  const old = oldLayoutDirs(tree);
  if (old.length > 0) throw new OldLayoutError(old);
  return { tree, at };
}

/**
 * The debt lines at `ref` (MCP-WI-31): `[{component, element, declared, current, line}]`, sorted like the script's
 * output. THROWS on any failed read, an invalid config or an old-layout directory (OldLayoutError).
 */
async function readDebt(client, projectId, ref) {
  const cfg = await readConfig(client, projectId, ref);
  const { tree, at } = await readTree(client, projectId, ref);

  // Palette: the passports of the base and block folders; a passport that fails validation is no element, and two
  // passports with one ID are both malformed (UI-PAL-1).
  const presence = new Map();
  const exists = async (rel) => {
    if (!presence.has(rel)) presence.set(rel, gate.readRaw(client, projectId, at(rel), ref).then((r) => !r.absent));
    return presence.get(rel);
  };
  const valid = [];
  await mapBatched(paletteFolders(tree), async (folder) => {
    const raw = await gate.readRaw(client, projectId, at(folder.passport), ref);
    if (raw.absent) return;
    const r = await validatePassport(exists, folder.level, raw.text.replace(/^﻿/, ''), folder.passport);
    if (r.element) valid.push(r.element);
  });
  const perId = new Map();
  for (const el of valid) perId.set(el.id, (perId.get(el.id) || 0) + 1);
  const elements = new Map(valid.filter((el) => perId.get(el.id) === 1).map((el) => [el.id, el]));

  // Components: source files under the configured directories (no node_modules directory, no spec/test/stories).
  const files = new Set();
  for (const dir of cfg.components) {
    for (const e of tree) {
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
  // derived element, like an older component declaration; the passport stands in for the component. A base of
  // another level is a finding of the script, not a debt.
  for (const el of elements.values()) {
    const base = el.extends === null ? undefined : elements.get(el.extends.base);
    if (!base || base.level !== el.level || String(base.version) === el.extends.pin || !(BigInt(el.extends.pin) < BigInt(base.version))) continue;
    const line = `DEBT ${el.path}: ${el.id} extends ${el.extends.base}@${el.extends.pin}, current version is ${base.version}`;
    lines.set(line, { component: el.path, element: el.id, declared: el.extends.pin, current: String(base.version), line });
  }
  await mapBatched([...files].sort(cmp), async (file) => {
    const raw = await gate.readRaw(client, projectId, at(file), ref);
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

/** The refusal of an old-layout default branch (MCP-WI-41), the same text for a write and for a close. */
function oldLayoutRefusal(what, ref, err) {
  return uiField.refuse(
    `${what}: stack/ui is selected and ${ref} holds ${err.dirs.join(', ')}, ${err.dirs.length === 1 ? 'a directory' : 'directories'} of the old UI layout. ` +
      `That is never read as a palette with no element; migrate as described in ${MIGRATION}`,
    { oldLayout: err.dirs, ref },
  );
}

/**
 * The IDs of the base elements and the blocks that the default branch's tree holds (UI-ENT-3): the passport of an
 * entity folder whose `level` is the level its path gives. Presence only, as a write needs; the full validation is the
 * debt reader's. THROWS on a failed read or an old-layout directory (OldLayoutError).
 */
async function readElementIds(client, projectId, ref) {
  const { tree, at } = await readTree(client, projectId, ref);
  const ids = new Set();
  await mapBatched(paletteFolders(tree), async (folder) => {
    const raw = await gate.readRaw(client, projectId, at(folder.passport), ref);
    if (raw.absent) return;
    let spec;
    try { spec = JSON.parse(raw.text.replace(/^﻿/, '')); } catch (_) { return; }
    if (spec !== null && typeof spec === 'object' && spec.level === folder.level && typeof spec.id === 'string') ids.add(spec.id);
  });
  return ids;
}

/**
 * Every write of the UI-elements field (MCP-WI-30): with `stack/ui` selected, an ID that no base element or block
 * passport of the default branch carries is refused, naming it. `uiElements` undefined/null = the write leaves the
 * field untouched = not validated, no read made.
 */
async function checkWrite(client, projectId, ref, uiElements, what) {
  if (uiElements === undefined || uiElements === null) return { ok: true, rule: RULE, validated: false };
  const shape = uiField.validateUiElementsList(uiElements);
  if (!shape.ok) return shape;
  let present;
  try {
    if (!(await isSelected(client, projectId, ref))) return { ok: true, rule: RULE, validated: false, layerSelected: false };
    await readConfig(client, projectId, ref); // an invalid config fails closed, as for the debt reader
    present = await readElementIds(client, projectId, ref);
  } catch (err) {
    if (err instanceof OldLayoutError) return oldLayoutRefusal(what, ref, err);
    return failedRead(what, ref, err);
  }
  // An ID that is not a well-formed element ID names no passport.
  const missing = uiElements.filter((id) => !(ID_RE.test(id) && present.has(id)));
  if (missing.length > 0) {
    return uiField.refuse(
      `${what}: UI element ID(s) ${missing.map((m) => JSON.stringify(m)).join(', ')} name no palette element at ${ref} ` +
        '(no base element or block passport with that ID there); a UI-elements field names existing palette elements only',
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
    if (err instanceof OldLayoutError) return oldLayoutRefusal(what, ref, err);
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

module.exports = { isSelected, isSelectedStrict, readDebt, checkWrite, checkClose, parseConfig, declarationsOf, validatePassport };
