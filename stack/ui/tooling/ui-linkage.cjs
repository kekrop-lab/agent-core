#!/usr/bin/env node
// ui-linkage.cjs — the linkage check and the linkage map of the shared `stack/ui` layer.
//
// Owns: reading the palette (one JSON element spec per file, stack/ui/palette.md), finding the
// `implements DS-<NAME>@<version>` declarations in component sources, the verdicts DEBT / NEWER / STALE /
// UNKNOWN / UNIMPLEMENTED / MALFORMED / NEAR-MISS, and the linkage map (element -> components, component -> composed
// components). The specification of record is stack/ui/palette.md; where this file and that contract
// differ, the contract wins.
//
// Deliberately NOT here: any parsing of a style file or of component logic, any platform knowledge
// (the style file kind is the platform layer's business), any CI wiring (ci/ui-linkage.yml), and any
// notion of "affected components" — the map is the input of ui-affected.cjs, which computes
// the transitive closure itself.
//
// Node core only (no third-party dependency), no build step; reads only the working tree (no git
// history, no network). Run from the project root:
//   node ui-linkage.cjs [--root <dir>] check | map
// `--root` overrides the working directory as the project root (used by tests).
// Exit: 0 success; 1 the command found failures (each printed as one line); 2 usage error.
// A DEBT line (a declaration of an older version) is printed but is not a failure.
//
// Project config (all keys optional), `.claude/ui-linkage.json`:
//   palette               directory of the element specs               (default "design/palette")
//   components            directories scanned for component sources    (default ["src"])
//   requireAllImplemented report an element no component declares      (default false)
//   tsconfig              TypeScript config read for import aliases     (default "tsconfig.json", may be absent)
//   screenStyles          directory of the screen stylesheets          (default "design/style/screens")

'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_REL = '.claude/ui-linkage.json';
const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXTENDS_RE = /^(DS-[A-Z0-9]+(?:-[A-Z0-9]+)*)@(.*)$/;
const SOURCE_EXTS = ['.ts', '.tsx', '.js', '.jsx'];
const NOT_COMPONENT_RE = /\.(?:spec|test|stories)\./;
// A declaration is read only on a comment line, so the class keyword `implements` in code never
// matches. The version token is everything up to the next whitespace, minus trailing sentence or
// comment punctuation (see versionToken), and is compared AS WRITTEN with the element version: a
// non-canonical spelling ("3.1", "03", "3x", "3.x", "3_") can only differ from it, so it surfaces as
// STALE (or UNKNOWN), never as DEBT or NEWER, instead of being truncated to its integer prefix and passing silently. A
// pattern that tried to describe a valid version and fall back on a shorter match would do exactly
// that truncation, which is why the token is taken whole.
const DECL_RE = /\bimplements[ \t]+(DS-[A-Z0-9]+(?:-[A-Z0-9]+)*)@(\S+)/g;
// A near-miss (UI-LNK-23): the word `implements` in any case followed by a DS-like operand. It is
// only a finding on a comment line that carries no valid declaration, so a bare `@` (no version
// token) lands here too: DECL_RE needs at least one non-space character after the `@`.
const NEAR_MISS_RE = /\bimplements\s+ds-/i;
const TRAILING_PUNCTUATION = '.,;:)]}>\'"`';

// "@3." and "@3.1." end a sentence and "@3*/" ends a block comment; none of that is the version.
function versionToken(raw) {
  let t = raw;
  for (;;) {
    if (t.endsWith('*/')) t = t.slice(0, -2);
    else if (t.length > 0 && TRAILING_PUNCTUATION.includes(t[t.length - 1])) t = t.slice(0, -1);
    else return t;
  }
}
const CANONICAL_VERSION_RE = /^(?:0|[1-9][0-9]*)$/;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*)/;

class UsageError extends Error {}

// Byte order, not UTF-16 code-unit order, so two trees always print the same bytes.
function cmp(a, b) {
  // Fast path: two code units that are not surrogates order the same as their UTF-8 bytes, so the first
  // difference decides without allocating (the sort of a large composes list calls this millions of times).
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x !== y) {
      if ((x < 0xD800 || x > 0xDFFF) && (y < 0xD800 || y > 0xDFFF)) return x - y;
      return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
    }
  }
  return a.length - b.length;
}

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch (_) { return false; }
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch (_) { return false; }
}

// ---------------------------------------------------------------------------
// Pointers and config
// ---------------------------------------------------------------------------

// A repo-root-relative path with "/" separators that stays inside the repository. Returns the
// normalized path or a reason string via {error}.
function normalizeRel(value) {
  if (typeof value !== 'string' || value.trim() === '') return { error: 'must be a non-empty string path' };
  if (value.includes('\\')) return { error: 'must use "/" separators' };
  const n = path.posix.normalize(value).replace(/\/+$/, '') || '.';
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n) || n === '..' || n.startsWith('../')) {
    return { error: 'must be a repo-root-relative path inside the repository' };
  }
  return { path: n };
}

function loadConfig(root) {
  const cfg = { palette: 'design/palette', components: ['src'], requireAllImplemented: false, tsconfig: null, screenStyles: 'design/style/screens', screenStylesSet: false };
  const file = path.join(root, CONFIG_REL);
  if (!fs.existsSync(file)) return cfg;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`config: ${CONFIG_REL} is unreadable: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new UsageError(`config: ${CONFIG_REL} must be a JSON object`);
  }
  for (const key of Object.keys(raw)) {
    if (key === 'palette') {
      const r = normalizeRel(raw.palette);
      if (r.error) throw new UsageError(`config: key "palette" ${r.error}, got ${JSON.stringify(raw.palette)}`);
      cfg.palette = r.path;
    } else if (key === 'components') {
      if (!Array.isArray(raw.components)) throw new UsageError('config: key "components" must be an array of directory paths');
      cfg.components = raw.components.map((d) => {
        const r = normalizeRel(d);
        if (r.error) throw new UsageError(`config: key "components" entry ${JSON.stringify(d)} ${r.error}`);
        return r.path;
      });
    } else if (key === 'requireAllImplemented') {
      if (typeof raw.requireAllImplemented !== 'boolean') {
        throw new UsageError('config: key "requireAllImplemented" must be a boolean');
      }
      cfg.requireAllImplemented = raw.requireAllImplemented;
    } else if (key === 'tsconfig') {
      const r = normalizeRel(raw.tsconfig);
      if (r.error) throw new UsageError(`config: key "tsconfig" ${r.error}, got ${JSON.stringify(raw.tsconfig)}`);
      cfg.tsconfig = r.path;
    } else if (key === 'screenStyles') {
      // A directory that is the repository itself would make every path a screen stylesheet.
      const r = normalizeRel(raw.screenStyles);
      if (r.error || r.path === '.') {
        throw new UsageError(`config: key "screenStyles" ${r.error || 'must be a directory below the repository root'}, got ${JSON.stringify(raw.screenStyles)}`);
      }
      cfg.screenStyles = r.path;
      cfg.screenStylesSet = true;
    } else {
      throw new UsageError(`config: unknown key "${key}" in ${CONFIG_REL} (known: palette, components, requireAllImplemented, tsconfig, screenStyles)`);
    }
  }
  return cfg;
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

// The raw JSON token of a TOP-LEVEL key. `version` must be written without a fraction or exponent,
// and 1.0 parses to the same number as 1, so the check has to look at the source text. The text is
// already known to be valid JSON here, which keeps this scan simple.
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

function checkPointer(root, rootReal, value) {
  const r = normalizeRel(value);
  if (r.error) return { reason: `pointer ${JSON.stringify(value)} ${r.error}` };
  const abs = path.join(root, ...r.path.split('/'));
  if (!isFile(abs)) return { reason: `pointer ${JSON.stringify(value)} names no existing file` };
  // A symlink may stay lexically inside the repository and still lead out of it.
  const real = fs.realpathSync(abs);
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    return { reason: `pointer ${JSON.stringify(value)} leads outside the repository` };
  }
  return { path: r.path };
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim() !== '';
}

// Validates one parsed spec; returns {element} or {reason}. One reason per file is enough: the
// author fixes it and reruns.
function validateSpec(root, rootReal, baseName, text, relPath) {
  let spec;
  try { spec = JSON.parse(text); } catch (e) { return { reason: `not valid JSON: ${e.message}` }; }
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return { reason: 'the spec must be a JSON object' };

  for (const k of ['id', 'version', 'sizes', 'variants', 'states', 'events', 'textSlots', 'styles']) {
    if (!(k in spec)) return { reason: `missing required key "${k}"` };
  }
  if (typeof spec.id !== 'string' || !ID_RE.test(spec.id)) {
    return { reason: `"id" must match DS-[A-Z0-9]+(-[A-Z0-9]+)*, got ${JSON.stringify(spec.id)}` };
  }
  if (spec.id !== baseName) return { reason: `"id" ${spec.id} must equal the file base name ${baseName}` };

  const token = topLevelRawToken(text, 'version');
  if (!Number.isSafeInteger(spec.version) || spec.version < 1 || !/^[0-9]+$/.test(token || '')) {
    return { reason: `"version" must be an integer of 1 or more written without a fraction or exponent, got ${token}` };
  }

  // `extends` (UI-PAL-10) is the one optional key: `DS-<BASE>@<version>` with the version spelled as a
  // canonical integer, the spelling a declaration is judged by (UI-LNK-16). Whether the base exists is
  // not a property of this file alone, so it is judged after the whole palette is read (resolveExtends).
  let ext = null;
  if ('extends' in spec) {
    const m = typeof spec.extends === 'string' ? EXTENDS_RE.exec(spec.extends) : null;
    if (m === null) return { reason: `"extends" must be a string DS-<BASE>@<version>, got ${JSON.stringify(spec.extends)}` };
    if (!CANONICAL_VERSION_RE.test(m[2])) {
      return { reason: `"extends" version ${JSON.stringify(m[2])} must be a plain integer without a sign, fraction or leading zero` };
    }
    ext = { base: m[1], pin: m[2] };
  }

  const nameList = (key) => {
    const v = spec[key];
    if (!Array.isArray(v)) return `"${key}" must be an array`;
    const seen = new Set();
    for (const n of v) {
      if (typeof n !== 'string' || !NAME_RE.test(n)) return `"${key}" entry ${JSON.stringify(n)} must match [a-z0-9]+(-[a-z0-9]+)*`;
      if (seen.has(n)) return `"${key}" entry "${n}" is duplicated`;
      seen.add(n);
    }
    return null;
  };
  for (const key of ['sizes', 'variants']) {
    const err = nameList(key);
    if (err) return { reason: err };
  }

  // objects with a unique `name` and the listed string fields (required) / optional string fields
  const objectList = (key, required, optional, nonEmptyArray) => {
    const v = spec[key];
    if (!Array.isArray(v)) return `"${key}" must be an array`;
    if (nonEmptyArray && v.length === 0) return `"${key}" must not be empty`;
    const seen = new Set();
    for (const o of v) {
      if (o === null || typeof o !== 'object' || Array.isArray(o)) return `"${key}" entry ${JSON.stringify(o)} must be an object`;
      if (typeof o.name !== 'string' || !NAME_RE.test(o.name)) return `"${key}" entry name ${JSON.stringify(o.name)} must match [a-z0-9]+(-[a-z0-9]+)*`;
      if (seen.has(o.name)) return `"${key}" entry name "${o.name}" is duplicated`;
      seen.add(o.name);
      for (const f of required) {
        if (f === 'sample') {
          if (typeof o.sample !== 'string') return `"${key}" entry "${o.name}" needs a "sample" pointer`;
          const p = checkPointer(root, rootReal, o.sample);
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
  // With `extends` the own states may be empty: the resolved states must be non-empty, and a base whose
  // own list is non-empty (or itself extends one) guarantees that.
  let err = objectList('states', ['sample'], [], ext === null);
  if (err) return { reason: err };
  err = objectList('events', ['meaning'], ['payload'], false);
  if (err) return { reason: err };
  err = objectList('textSlots', ['purpose'], [], false);
  if (err) return { reason: err };

  if (!Array.isArray(spec.styles) || spec.styles.length === 0) return { reason: '"styles" must be a non-empty array of pointers' };
  const styles = [];
  for (const s of spec.styles) {
    const p = checkPointer(root, rootReal, s);
    if (p.reason) return { reason: `"styles" ${p.reason}` };
    styles.push(p.path);
  }
  // `states` (name + validated sample pointer, spec order) is read by the platform layers' screenshot
  // checks, so they take the states from this one reader instead of parsing the spec a second time.
  const states = spec.states.map((s) => ({ name: s.name, sample: checkPointer(root, rootReal, s.sample).path }));
  // Entries keep the form of the spec and print their keys in byte order, which is the order `map` writes.
  const events = spec.events.map((e) => (e.payload === undefined ? { meaning: e.meaning, name: e.name } : { meaning: e.meaning, name: e.name, payload: e.payload }));
  const textSlots = spec.textSlots.map((t) => ({ name: t.name, purpose: t.purpose }));
  return {
    element: {
      id: spec.id, version: spec.version, path: relPath, extends: ext,
      // the own entries; loadPalette replaces them by the resolved ones (UI-PAL-11)
      sizes: [...spec.sizes], variants: [...spec.variants], styles: styles.sort(cmp), states, events, textSlots,
    },
  };
}

// Returns {elements: Map id -> element, malformed: [{path, reason}], badIds: Set}. An absent palette
// directory is an empty palette. `badIds` holds every ID a malformed spec stands for (its file base
// name, and its own `id` when that is a string) so a declaration naming it gets no second verdict.
function loadPalette(root, rootReal, cfg) {
  const elements = new Map();
  const malformed = [];
  const badIds = new Set();
  const dir = path.join(root, ...cfg.palette.split('/'));
  if (!fs.existsSync(dir)) return { elements, malformed, badIds, extendsFindings: [], extendsDebts: [] };
  if (!isDirectory(dir)) throw new UsageError(`config: palette ${JSON.stringify(cfg.palette)} is not a directory`);
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort(cmp);
  const good = [];
  for (const name of names) {
    const abs = path.join(dir, name);
    if (!isFile(abs)) continue;
    const rel = path.posix.join(cfg.palette, name);
    const base = name.slice(0, -'.json'.length);
    const text = fs.readFileSync(abs, 'utf8').replace(/^﻿/, '');
    const r = validateSpec(root, rootReal, base, text, rel);
    if (r.reason) {
      malformed.push({ path: rel, reason: r.reason });
      badIds.add(base);
      try {
        const j = JSON.parse(text);
        if (j && typeof j.id === 'string') badIds.add(j.id);
      } catch (_) { /* already reported as not valid JSON */ }
    } else {
      good.push(r.element);
    }
  }
  for (const el of good) elements.set(el.id, el);
  for (const id of elements.keys()) badIds.delete(id);
  const { findings, debts } = resolveExtends(elements);
  return { elements, malformed, badIds, extendsFindings: findings, extendsDebts: debts };
}

// An own entry with the name of an inherited one replaces it in place, a new one is appended (UI-PAL-11).
function mergeByName(acc, entries, mark) {
  for (const e of entries) {
    const i = acc.findIndex((a) => a.name === e.name);
    const entry = mark ? { ...e, own: true } : e;
    if (i >= 0) acc[i] = entry; else acc.push(entry);
  }
}

// The resolved contract of a spec that is in no palette (a draft, UI-EST-35) whose base is a palette
// element: the base is already resolved, so the draft only lays its own entries over it. Read-only: the
// palette is never changed. Returns {element} with states, events and textSlots resolved, or {reason}.
function resolveDraft(palette, el) {
  // `ownStates` as for a palette element (UI-PAL-12): the states the draft itself gives a sample for
  if (el.extends === null) return { element: { ...el, ownStates: el.states } };
  const base = palette.elements.get(el.extends.base);
  if (!base) return { reason: `"extends" names ${el.extends.base}, which is no usable palette element` };
  const states = [...base.states];
  const events = [...base.events];
  const textSlots = [...base.textSlots];
  mergeByName(states, el.states, false);
  mergeByName(events, el.events, false);
  mergeByName(textSlots, el.textSlots, false);
  return { element: { ...el, ownStates: el.states, states, events, textSlots } };
}

// Inheritance (UI-PAL-10, UI-PAL-11, UI-LNK-30, UI-LNK-31). Replaces every element's own entries by its
// resolved contract in place, so every reader of the palette sees the resolved one, and returns the
// findings of the `extends` links. A link that cannot be followed (the base is no usable element, or the
// chain is a cycle) is a finding and contributes nothing: the element is resolved as far as its chain
// goes, so a reader never throws on it while `check` fails the run. Own `styles` are already sorted.
function resolveExtends(elements) {
  const findings = [];
  const debts = [];
  const own = new Map();
  for (const [id, el] of elements) {
    own.set(id, { sizes: el.sizes, variants: el.variants, states: el.states, events: el.events, textSlots: el.textSlots, styles: el.styles });
  }
  const cycles = new Set();
  const chains = new Map();
  for (const [id, el] of elements) {
    const chain = [];
    const pos = new Map();
    let cur = id;
    for (;;) {
      if (pos.has(cur)) {
        // rotated to start at its smallest ID, so the one cycle is one line however many members reach it
        const members = chain.slice(pos.get(cur));
        const k = members.indexOf([...members].sort(cmp)[0]);
        const rot = [...members.slice(k), ...members.slice(0, k)];
        cycles.add([...rot, rot[0]].join(' -> '));
        break;
      }
      pos.set(cur, chain.length);
      chain.push(cur);
      const ext = elements.get(cur).extends;
      if (ext === null || !elements.has(ext.base)) break;
      cur = ext.base;
    }
    chains.set(id, chain);
    const ext = el.extends;
    if (ext === null) continue;
    const base = elements.get(ext.base);
    if (!base) {
      // a base that does not exist and a base that is malformed give one line: the contract is unresolvable
      findings.push(`UNKNOWN-BASE ${el.path}: ${id} extends ${ext.base}@${ext.pin}, which names no usable palette element`);
    } else if (String(base.version) !== ext.pin) {
      const tail = `${el.path}: ${id} extends ${ext.base}@${ext.pin}, current version is ${base.version}`;
      // BigInt: a canonical token may exceed the safe integer range and must still order correctly
      if (BigInt(ext.pin) < BigInt(base.version)) debts.push(`DEBT ${tail}`);
      else findings.push(`NEWER ${tail}`);
    }
  }
  for (const c of cycles) findings.push(`CYCLE ${c}: extends forms a cycle`);

  const derived = new Map();
  for (const [id, el] of elements) {
    if (el.extends !== null && elements.has(el.extends.base)) {
      if (!derived.has(el.extends.base)) derived.set(el.extends.base, []);
      derived.get(el.extends.base).push(id);
    }
  }
  const byName = mergeByName;
  for (const [id, el] of elements) {
    const r = { sizes: [], variants: [], states: [], events: [], textSlots: [], styles: [] };
    // root-most element first, the element itself last
    for (const link of [...chains.get(id)].reverse()) {
      const o = own.get(link);
      const mine = link === id;
      for (const k of ['sizes', 'variants']) for (const n of o[k]) if (!r[k].includes(n)) r[k].push(n);
      byName(r.states, o.states, mine);
      byName(r.events, o.events, false);
      byName(r.textSlots, o.textSlots, false);
      for (const s of o.styles) if (!r.styles.includes(s)) r.styles.push(s);
    }
    // `ownStates`: the resolved states the element itself gives a sample for. The state enumeration of the
    // accessibility and screenshot checks reads it, so a derived element is never checked through a base's sample (UI-PAL-12).
    el.ownStates = r.states.filter((s) => s.own).map((s) => ({ name: s.name, sample: s.sample }));
    el.states = r.states.map((s) => ({ name: s.name, sample: s.sample }));
    el.sizes = r.sizes;
    el.variants = r.variants;
    el.events = r.events;
    el.textSlots = r.textSlots;
    el.styles = r.styles;
    el.derived = (derived.get(id) || []).sort(cmp);
  }
  return { findings, debts };
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

function walk(rootDir, relDir, out) {
  let entries;
  try { entries = fs.readdirSync(path.join(rootDir, ...(relDir === '.' ? [] : relDir.split('/'))), { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    const rel = relDir === '.' ? e.name : `${relDir}/${e.name}`;
    // dirent.isDirectory() is false for a symlink, which also keeps a link loop out of the scan
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') walk(rootDir, rel, out);
    } else if (e.isFile() && SOURCE_EXTS.includes(path.posix.extname(e.name)) && !NOT_COMPONENT_RE.test(e.name)) {
      out.add(rel);
    }
  }
}

// Returns {found: [{id, version}], nearMisses: [{line, text}]}. A line is judged once: a line with a
// valid declaration is never a near-miss, so a typo cannot hide behind (or double up with) a good one.
function declarationsOf(text) {
  const found = [];
  const nearMisses = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!COMMENT_LINE_RE.test(line)) return;
    DECL_RE.lastIndex = 0;
    let m;
    let valid = false;
    while ((m = DECL_RE.exec(line)) !== null) {
      const version = versionToken(m[2]);
      // A token that is empty after the stripping (`@*/`, `@.`, `@,`) is no version at all: it is
      // not a declaration, so the line falls through to the near-miss test like a bare `@`.
      if (version === '') continue;
      valid = true;
      found.push({ id: m[1], version });
    }
    if (!valid && NEAR_MISS_RE.test(line)) nearMisses.push({ line: i + 1, text: line.trim() });
  });
  return { found, nearMisses };
}

// Specifiers of `import ... from`, `export ... from`, `import "<spec>"` (side effect), `require()` and
// dynamic `import()`. Not comment-aware: an import inside a comment counts, the same as the declaration
// scan reading a comment on purpose. The `from` must not follow a `.` or a word character, so
// `Array.from('./x')` is no import. Relative and other specifiers are returned alike; the resolver
// decides which one is an edge (UI-LNK-17, UI-LNK-19, UI-LNK-20).
const FROM_RE = /\b(?:import|export)\b[^;'"`]*?(?<![\w$.])from\s*(['"])([^'"\n]+)\1/g;
const SIDE_EFFECT_RE = /(?<![\w$.])import\s*(['"])([^'"\n]+)\1/g;
// A call argument may also be a template literal without a substitution: import(`./J`).
const CALL_RE = /(?<![\w$.])(?:require|import)\s*\(\s*(['"`])((?:(?!\$\{)[^'"`\n])+)\1\s*\)/g;

function specifiersOf(text) {
  const out = new Set();
  for (const re of [FROM_RE, SIDE_EFFECT_RE, CALL_RE]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) out.add(m[2]);
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// tsconfig (UI-LNK-18, UI-LNK-19)
// ---------------------------------------------------------------------------

// A tsconfig is JSON with comments and trailing commas. Both are removed by a string-aware scan, so a
// "//" inside a string (a path pattern, a URL) survives; no third-party parser.
function stripJsonc(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
      out += ' ';
    } else {
      out += c;
      i++;
    }
  }
  // trailing commas: a "," whose next significant character closes an object or an array
  let res = '';
  i = 0;
  while (i < out.length) {
    const c = out[i];
    if (c === '"') {
      let j = i + 1;
      while (j < out.length && out[j] !== '"') j += out[j] === '\\' ? 2 : 1;
      res += out.slice(i, j + 1);
      i = j + 1;
    } else if (c === ',') {
      let k = i + 1;
      while (k < out.length && /\s/.test(out[k])) k++;
      if (out[k] !== '}' && out[k] !== ']') res += c;
      i++;
    } else {
      res += c;
      i++;
    }
  }
  return res;
}

function readTsconfigFile(root, rel) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8').replace(/^﻿/, '');
  } catch (e) {
    throw new UsageError(`tsconfig: ${rel} cannot be read: ${e.message}`);
  }
  let json;
  try {
    json = JSON.parse(stripJsonc(text));
  } catch (e) {
    throw new UsageError(`tsconfig: ${rel} cannot be parsed: ${e.message}`);
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new UsageError(`tsconfig: ${rel} cannot be parsed: the document must be a JSON object`);
  }
  return json;
}

// Repo-root-relative posix path of `target` taken relative to the directory of file `fromRel`; null
// when it leaves the root (the file is then outside every scan and every diff).
// A backslash in a baseUrl, a paths target or an extends value is a path separator for TypeScript.
function slashes(value) {
  return value.replace(/\\/g, '/');
}

function relativeTo(fromRel, target) {
  const p = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), target));
  return p === '..' || p.startsWith('../') ? null : p;
}

// Returns {files, baseUrl, patterns}: `files` is every config file the chain names (the configured
// one, present or not, and each relative `extends` target reached), `baseUrl` a root-relative
// directory or null, `patterns` the `paths` entries. The nearest file that sets a key wins and `paths`
// is replaced whole; an `extends` array lets the last entry win, as TypeScript does. A cycle ends the
// chain; an `extends` that is not a relative path is never followed.
function loadTsconfig(root, cfg) {
  const start = cfg.tsconfig === null ? 'tsconfig.json' : cfg.tsconfig;
  const startAbs = path.join(root, ...start.split('/'));
  const result = { files: [start], baseUrl: null, patterns: [] };
  if (!isFile(startAbs)) {
    if (cfg.tsconfig !== null) throw new UsageError(`config: tsconfig ${JSON.stringify(start)} does not exist`);
    return result;
  }
  const visited = new Set();
  let baseSet = false;
  let pathsSet = false;
  const visit = (rel) => {
    if (visited.has(rel)) return;
    visited.add(rel);
    if (!result.files.includes(rel)) result.files.push(rel);
    if (!isFile(path.join(root, ...rel.split('/')))) return; // a missing extends target ends the chain
    const json = readTsconfigFile(root, rel);
    const co = json.compilerOptions !== null && typeof json.compilerOptions === 'object' ? json.compilerOptions : {};
    if (!baseSet && typeof co.baseUrl === 'string') {
      baseSet = true;
      result.baseUrl = relativeTo(rel, slashes(co.baseUrl));
    }
    if (!pathsSet && co.paths !== null && typeof co.paths === 'object' && !Array.isArray(co.paths)) {
      pathsSet = true;
      result.patterns = Object.entries(co.paths)
        .filter(([, targets]) => Array.isArray(targets))
        .map(([pattern, targets]) => ({ pattern, targets: targets.filter((t) => typeof t === 'string').map(slashes), setBy: rel }));
    }
    const ext = typeof json.extends === 'string' ? [json.extends] : Array.isArray(json.extends) ? json.extends : [];
    for (const e of [...ext].reverse()) {
      if (typeof e !== 'string') continue;
      const ev = slashes(e); // TypeScript reads a backslash as a slash
      if (!(ev.startsWith('./') || ev.startsWith('../'))) continue;
      const t = relativeTo(rel, ev.endsWith('.json') ? ev : `${ev}.json`);
      if (t !== null) visit(t);
    }
  };
  visit(start);
  // Each `paths` target is relative to baseUrl, or to the file that sets `paths` when there is none.
  // The pattern is resolved to a root-relative template here, once; `*` stays in it.
  const toTemplate = (setBy, target) => {
    const base = result.baseUrl !== null ? result.baseUrl : path.posix.dirname(setBy);
    const p = path.posix.normalize(path.posix.join(base, target));
    return p === '..' || p.startsWith('../') ? null : p;
  };
  result.patterns = result.patterns.map((e) => {
    const star = e.pattern.indexOf('*');
    if (star !== e.pattern.lastIndexOf('*')) return null; // at most one `*`
    return {
      prefix: star === -1 ? e.pattern : e.pattern.slice(0, star),
      suffix: star === -1 ? '' : e.pattern.slice(star + 1),
      exact: star === -1,
      targets: e.targets.map((t) => toTemplate(e.setBy, t)).filter((t) => t !== null),
    };
  }).filter((e) => e !== null);
  return result;
}

// ---------------------------------------------------------------------------
// Import resolution (UI-LNK-17, UI-LNK-19, UI-LNK-20)
// ---------------------------------------------------------------------------

const JS_EXT_RE = /\.(?:js|jsx|mjs|cjs)$/;

// One Resolver per run: file-existence answers are cached, because the same barrel is reached from
// many components (UI-LNK-21).
function makeResolver(root, tsconfig) {
  const fileCache = new Map();
  const exists = (rel) => {
    let v = fileCache.get(rel);
    if (v === undefined) {
      v = isFile(path.join(root, ...rel.split('/')));
      fileCache.set(rel, v);
    }
    return v;
  };
  // `base` is a normalized root-relative path; a .js/.jsx/.mjs/.cjs spelling also reaches the .ts/.tsx
  // source, tried before the appended extensions (UI-LNK-17).
  const resolveBase = (rawBase) => {
    const base = rawBase.replace(/\/+$/, ''); // a target such as `dir/*` with an empty match ends in a slash
    if (base === '..' || base.startsWith('../') || base === '.') return null;
    if (exists(base)) return base;
    if (JS_EXT_RE.test(base)) {
      const stem = base.replace(JS_EXT_RE, '');
      for (const x of ['.ts', '.tsx']) if (exists(stem + x)) return stem + x;
    }
    for (const x of SOURCE_EXTS) if (exists(base + x)) return base + x;
    for (const x of SOURCE_EXTS) if (exists(`${base}/index${x}`)) return `${base}/index${x}`;
    return null;
  };
  return function resolve(fromFile, spec) {
    if (spec.startsWith('./') || spec.startsWith('../')) {
      return resolveBase(path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec)));
    }
    if (spec.startsWith('/')) return null; // an absolute path is no mapped specifier
    // a non-relative specifier: a longest-prefix `paths` pattern, else baseUrl, else not an edge
    let best = null;
    for (const e of tsconfig.patterns) {
      const hit = e.exact
        ? spec === e.prefix
        : spec.length >= e.prefix.length + e.suffix.length && spec.startsWith(e.prefix) && spec.endsWith(e.suffix);
      // an exact key beats every pattern; among patterns the longest text before the `*` wins (UI-LNK-22)
      if (hit && (best === null || (e.exact && !best.exact) || (e.exact === best.exact && !e.exact && e.prefix.length > best.prefix.length))) best = e;
    }
    if (best !== null) {
      const matched = best.exact ? '' : spec.slice(best.prefix.length, spec.length - best.suffix.length);
      for (const t of best.targets) {
        const r = resolveBase(path.posix.normalize(t.replace('*', matched)));
        if (r !== null) return r;
      }
      // no target resolved: fall through to baseUrl, as TypeScript does (a match never loses an edge)
    }
    if (tsconfig.baseUrl !== null) {
      return resolveBase(path.posix.normalize(path.posix.join(tsconfig.baseUrl, spec)));
    }
    return null;
  };
}

// ---------------------------------------------------------------------------
// Components and their composition (UI-LNK-12, UI-LNK-13, UI-LNK-14, UI-LNK-21)
// ---------------------------------------------------------------------------

// Returns Map path -> {declarations: [{id, version}], composes: [paths]}; only files with at least
// one declaration are components. The optional `nearMisses` array receives {path, line, text} for
// every near-miss declaration (UI-LNK-23) of every scanned file, component or not.
//
// An edge is the first declaring file reached by imports: the walk stops at a declaring file (its own
// composes continues the chain) and goes THROUGH any other resolved source file (a barrel, a wrapper,
// a helper, a scan-skipped *.spec.* / *.stories.* file, a file outside the components directories).
//
// The walk is linear (UI-LNK-21): the specifiers of a file are extracted and resolved once per run,
// and for the files without a declaration the set of declaring files first reached from them is
// computed once per strongly connected component of that graph (Tarjan, iterative, so a long chain
// cannot overflow the stack) and shared, however many components import the barrel.
//
// The optional `graph` object receives two queries over the very same scan (UI-AFF-28, UI-AFF-29; no
// second resolver, no second pass over the components): `reachFrom(file)` is the set of declaring files
// the walk of `file` reaches (what `composes` is for a component, for any other file, e.g. a stories
// file), and `reachedBy(file)` is the set of components whose walk reaches `file`.
function loadComponents(root, cfg, resolve, nearMisses = [], graph = null) {
  const files = new Set();
  for (const d of cfg.components) walk(root, d, files);
  const components = new Map();
  const texts = new Map();
  for (const f of [...files].sort(cmp)) {
    const text = fs.readFileSync(path.join(root, ...f.split('/')), 'utf8');
    const { found: decls, nearMisses: misses } = declarationsOf(text);
    for (const nm of misses) nearMisses.push({ path: f, line: nm.line, text: nm.text });
    if (decls.length > 0) {
      components.set(f, { declarations: decls, composes: [] });
      texts.set(f, text);
    }
  }

  // resolved targets of a file, once per run
  const targetCache = new Map();
  const targetsOf = (file) => {
    let t = targetCache.get(file);
    if (t === undefined) {
      let text = texts.get(file);
      if (text === undefined) {
        try { text = fs.readFileSync(path.join(root, ...file.split('/')), 'utf8'); } catch (_) { text = ''; }
      }
      const set = new Set();
      for (const spec of specifiersOf(text)) {
        const target = resolve(file, spec);
        if (target !== null) set.add(target);
      }
      t = [...set];
      targetCache.set(file, t);
    }
    return t;
  };
  // a node of the undeclared graph is a resolved source file that is no component
  const isNode = (file) => !components.has(file) && SOURCE_EXTS.includes(path.posix.extname(file));

  // reach: undeclared file -> Set of declaring files first reached from it (shared per SCC)
  const reach = new Map();
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const tarjanStack = [];
  let counter = 0;
  const computeReach = (start) => {
    const frames = [{ node: start, targets: null, i: 0 }];
    index.set(start, counter);
    low.set(start, counter);
    counter++;
    tarjanStack.push(start);
    onStack.add(start);
    while (frames.length > 0) {
      const fr = frames[frames.length - 1];
      if (fr.targets === null) fr.targets = targetsOf(fr.node).filter(isNode);
      if (fr.i < fr.targets.length) {
        const w = fr.targets[fr.i++];
        if (reach.has(w)) continue;
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter);
          counter++;
          tarjanStack.push(w);
          onStack.add(w);
          frames.push({ node: w, targets: null, i: 0 });
        } else if (onStack.has(w)) {
          low.set(fr.node, Math.min(low.get(fr.node), index.get(w)));
        }
        continue;
      }
      frames.pop();
      if (frames.length > 0) {
        const parent = frames[frames.length - 1].node;
        low.set(parent, Math.min(low.get(parent), low.get(fr.node)));
      }
      if (low.get(fr.node) === index.get(fr.node)) {
        const members = [];
        let m;
        do {
          m = tarjanStack.pop();
          onStack.delete(m);
          members.push(m);
        } while (m !== fr.node);
        const memberSet = new Set(members);
        const set = new Set();
        for (const member of members) {
          for (const t of targetsOf(member)) {
            if (components.has(t)) set.add(t);
            else if (isNode(t) && !memberSet.has(t)) for (const c of reach.get(t)) set.add(c);
          }
        }
        for (const member of members) reach.set(member, set);
      }
    }
  };

  for (const [f, comp] of components) {
    const set = new Set();
    for (const t of targetsOf(f)) {
      if (components.has(t)) {
        set.add(t);
      } else if (isNode(t)) {
        if (!reach.has(t)) computeReach(t);
        for (const c of reach.get(t)) set.add(c);
      }
    }
    set.delete(f); // a file reaching itself is no edge
    comp.composes = [...set].sort(cmp);
  }

  if (graph !== null) {
    graph.reachFrom = (file) => {
      const set = new Set();
      for (const t of targetsOf(file)) {
        if (components.has(t)) {
          set.add(t);
        } else if (isNode(t)) {
          if (!reach.has(t)) computeReach(t);
          for (const c of reach.get(t)) set.add(c);
        }
      }
      set.delete(file);
      return set;
    };
    // Reverse edges over every file whose targets were resolved so far; rebuilt only when reachFrom
    // resolved more files in between, so many changed paths share one index.
    let reverse = null;
    let reverseSize = -1;
    graph.reachedBy = (file) => {
      if (reverse === null || reverseSize !== targetCache.size) {
        reverse = new Map();
        for (const [from, targets] of targetCache) {
          for (const t of targets) {
            if (!reverse.has(t)) reverse.set(t, []);
            reverse.get(t).push(from);
          }
        }
        reverseSize = targetCache.size;
      }
      // Climb through undeclared files; stop at a component (it is the importer that counts, its own
      // composers follow from the closure of the caller).
      const out = new Set();
      const seen = new Set([file]);
      const queue = [file];
      while (queue.length > 0) {
        for (const from of reverse.get(queue.shift()) || []) {
          if (seen.has(from)) continue;
          seen.add(from);
          if (components.has(from)) out.add(from);
          else queue.push(from);
        }
      }
      return out;
    };
  }
  return components;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

// The one place that checks the root, reads the config and reads the palette, for the commands here
// and for ui-estimate.cjs (through readPalette).
function loadConfigAndPalette(root) {
  if (!isDirectory(root)) throw new UsageError(`--root ${JSON.stringify(root)} is not a directory`);
  const cfg = loadConfig(root);
  return { cfg, palette: loadPalette(root, fs.realpathSync(root), cfg) };
}

function load(root) {
  const { cfg, palette } = loadConfigAndPalette(root);
  const tsconfig = loadTsconfig(root, cfg);
  const nearMisses = [];
  const graph = {};
  const components = loadComponents(root, cfg, makeResolver(root, tsconfig), nearMisses, graph);
  return { cfg, palette, components, nearMisses, tsconfig, graph };
}

function malformedLines(palette) {
  return palette.malformed.map((m) => `MALFORMED ${m.path}: ${m.reason}`).sort(cmp);
}

function cmdCheck(root) {
  const { cfg, palette, components, nearMisses } = load(root);
  const findings = [...malformedLines(palette), ...palette.extendsFindings];
  // Debt lines are printed with the findings but never change the exit status.
  const debts = [...palette.extendsDebts];
  for (const nm of nearMisses) findings.push(`NEAR-MISS ${nm.path}:${nm.line}: ${nm.text}`);
  const declared = new Set();
  for (const [file, comp] of components) {
    for (const d of comp.declarations) {
      declared.add(d.id);
      const el = palette.elements.get(d.id);
      if (el) {
        if (String(el.version) !== d.version) {
          const tail = `${file}: ${d.id}@${d.version} declared, current version is ${el.version}`;
          if (!CANONICAL_VERSION_RE.test(d.version)) {
            // cannot be ordered against the element version: stays a failure
            findings.push(`STALE ${tail}`);
          } else if (BigInt(d.version) < BigInt(el.version)) {
            // BigInt: a canonical token may exceed the safe integer range and must still order correctly
            debts.push(`DEBT ${tail}`);
          } else {
            findings.push(`NEWER ${tail}`);
          }
        }
      } else if (!palette.badIds.has(d.id)) {
        findings.push(`UNKNOWN ${file}: ${d.id}@${d.version} names no palette element`);
      }
    }
  }
  if (cfg.requireAllImplemented) {
    for (const id of palette.elements.keys()) {
      if (!declared.has(id)) findings.push(`UNIMPLEMENTED ${id}: no component declares it`);
    }
  }
  // Two identical declarations in one file would print the same line twice; one line says it all.
  const failed = findings.length > 0;
  const lines = [...new Set([...findings, ...debts])].sort(cmp);
  if (lines.length > 0) process.stdout.write(lines.join('\n') + '\n');
  if (failed) return 1;
  process.stdout.write(`ui-linkage: OK (${palette.elements.size} elements, ${components.size} components)\n`);
  return 0;
}

// Returns {malformed: [lines]} when a spec is malformed, else {cfg, map}. Shared with ui-affected.cjs
// so the selection script reads exactly the map `map` prints, and the roots from the same config.
function buildMap(root) {
  const { cfg, palette, components, tsconfig, graph } = load(root);
  if (palette.malformed.length > 0) return { malformed: malformedLines(palette) };
  const implementers = new Map();
  for (const [file, comp] of components) {
    for (const d of comp.declarations) {
      if (!implementers.has(d.id)) implementers.set(d.id, new Set());
      implementers.get(d.id).add(file);
    }
  }
  const elements = {};
  for (const id of [...palette.elements.keys()].sort(cmp)) {
    const el = palette.elements.get(id);
    // `styles`, `states`, `events` and `textSlots` are the resolved contract, in the order of resolution
    elements[id] = {
      components: [...(implementers.get(id) || [])].sort(cmp), derived: el.derived, events: el.events,
      extends: el.extends === null ? null : el.extends.base, states: el.states, styles: el.styles,
      textSlots: el.textSlots, version: el.version,
    };
  }
  const comps = {};
  for (const file of [...components.keys()].sort(cmp)) {
    const comp = components.get(file);
    // One entry per element ID: when a file declares an element twice, the first declaration is the
    // one the map keeps (the check judges both).
    const impl = new Map();
    for (const d of comp.declarations) if (!impl.has(d.id)) impl.set(d.id, CANONICAL_VERSION_RE.test(d.version) ? Number(d.version) : d.version);
    const implementsObj = {};
    for (const id of [...impl.keys()].sort(cmp)) implementsObj[id] = impl.get(id);
    comps[file] = { composes: comp.composes, implements: implementsObj };
  }
  return { cfg, tsconfig, graph, map: { components: comps, elements, version: 1 } };
}

function cmdMap(root) {
  const r = buildMap(root);
  if (r.malformed) {
    process.stdout.write(r.malformed.join('\n') + '\n');
    return 1;
  }
  process.stdout.write(JSON.stringify(r.map, null, 2) + '\n');
  return 0;
}

const COMMANDS = { check: cmdCheck, map: cmdMap };

function parseArgs(argv) {
  let root = process.cwd();
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') {
      if (i + 1 >= argv.length) throw new UsageError('option --root needs a directory');
      root = path.resolve(argv[++i]);
    } else if (a.startsWith('-')) {
      throw new UsageError(`unknown option ${a}`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length === 0) throw new UsageError(`missing command (one of: ${Object.keys(COMMANDS).join(', ')})`);
  if (positional.length > 1) throw new UsageError(`unexpected argument ${JSON.stringify(positional[1])}`);
  if (!Object.prototype.hasOwnProperty.call(COMMANDS, positional[0])) {
    throw new UsageError(`unknown command ${JSON.stringify(positional[0])} (one of: ${Object.keys(COMMANDS).join(', ')})`);
  }
  return { command: positional[0], root };
}

function main() {
  try {
    const { command, root } = parseArgs(process.argv.slice(2));
    process.exitCode = COMMANDS[command](root);
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`ui-linkage: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

// Run as a script; required by ui-estimate.cjs, which reuses the palette reader instead of parsing the
// element specs a second time (one palette format, one reader), and by ui-affected.cjs for buildMap.
if (require.main === module) main();

// The palette of a project: {elements: Map id -> {id, version, styles}, malformed: [{path, reason}],
// badIds}. Throws UsageError for a bad root or a bad linkage config.
function readPalette(root) {
  return loadConfigAndPalette(root).palette;
}

module.exports = {
  readPalette, malformedLines, cmp, UsageError, validateSpec, resolveDraft,
  buildMap, loadConfig, loadTsconfig, loadComponents, makeResolver, normalizeRel,
};
