// ui-entities.cjs — the one module that finds the UI entities of a project (the shared `stack/ui` layer).
// Not a command: it is required, never run, like ui-files.cjs. Node core only; reads only the working tree.
//
// Owns: the entity discovery (the UI-ENT facts): walking the source tree for a folder named `design` that holds
// the passport `design/<name>.json` of its parent folder `<name>`, the level and the group the path of that
// folder gives (five shapes), the read and the validation of a passport per level (base, block, screen,
// layout), the resolution of `extends` (same level only, no cycle) into the resolved contract, and the error of
// an old-layout directory. The tools that need the entities (ui-linkage, ui-affected, ui-estimate, the platform
// layers' checks) call it; none of them walks the tree for entities itself and no configuration key says where
// they lie.
//
// Deliberately NOT here: any reading of a component source, any verdict about versions or declarations (those
// are ui-linkage.cjs), and any check of what a passport names beyond its own file (that `builtFrom` matches the
// template, that a `layout` exists: the structure checks).
//
// API
//   discover(root)        -> {entries, problems}; throws OldLayoutError (a UsageError) before reading anything
//                            when a directory of the old layout is under the root (UI-ENT-6)
//   levelOfPath(rel)      -> {level, group} for the repo-relative path of an entity folder; {level: null, group: null}
//                            when no shape matches (UI-ENT-2). Applies to a path alone: no passport is read.
//   findOldLayout(root)   -> the old-layout directories found under the root, sorted
//   parsePassport(...)    -> the validation of one passport text, shared with the draft reader of ui-estimate
//   resolveDraft(...)     -> the resolved contract of a draft whose base is a palette element (UI-EST-35)
// An entry has: name, level, group, path, passport, data, extends (the path of the extended entity, or null),
// states (resolved), and for a base element and a block id, events, textSlots, styles (resolved). Beyond the
// contract the callers rely on: `version`, `sizes`, `variants`, `ownStates`, `derived` (IDs extending it
// directly), `extendsRef` (the `extends` as written, split), `own` (the own contract before resolution) and the
// level-specific keys (`builtFrom`, `route`, `layout`, `slots`, and `singleUserBase` of a block that has one).

'use strict';

const fs = require('fs');
const path = require('path');

const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// UI-PAL-17: a custom property name, `--` and at least one of A-Z a-z 0-9 - _ (letter case kept).
const CUSTOM_PROPERTY_RE = /^--[A-Za-z0-9_-]+$/;
// UI-PAL-19: a root tag name of `ownedTags`: a letter a-z, then letters a-z, digits and `-`, compared with letter case.
const OWNED_TAG_RE = /^[a-z][a-z0-9-]*$/;
// UI-PAL-40: a name of `ownedAttributes`, in the grammar of `data-ds-attr` (UI-WEB-247).
const OWNED_ATTRIBUTE_RE = /^[a-z][a-z0-9-]*$/;

// UI-PAL-29, UI-WEB-560: the selector of a `clipped` entry and the selector of a rule are the same selector when they are equal after this
// normalisation, so the reader that judges duplicates and the web check that matches rules use this one function (stack/ui works without
// stack/ui-web, so it lives here and the web check requires it). A line break of any kind is one line feed, a comment is one space, a run of CSS white space is one
// space (the one white-space character that ends a hex escape belongs to the escape), the ends are trimmed, and an identifier or a
// double-quoted string that is a plain name once its escapes are decoded is written as that plain name, bare. Nothing else is folded: not the case
// of a class name, nor the white space around a combinator or a comma, nor the kind of quote where quotes stay. Pure regular-expression work over unambiguous token patterns, so it is linear and never throws, whatever the text.
const CSS_ESCAPE = String.raw`\\(?:(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{1,5}(?![0-9a-fA-F]))[ \t\n]?|[^0-9a-fA-F])`;
const CSS_IDENT = String.raw`(?:[A-Za-z0-9_\u0080-￿-]|${CSS_ESCAPE})+`;
const SELECTOR_TOKEN = new RegExp(String.raw`"((?:[^"\\\n]|\\[^])*)"|(${CSS_IDENT})`, 'gs');
const PLAIN_IDENT = /^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/;
function decodeEscapes(s) {
  // A hex escape of 0, of a surrogate or above U+10FFFF is U+FFFD (CSS Syntax).
  const point = (hex) => {
    const cp = Number.parseInt(hex, 16);
    return cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? 0xfffd : cp;
  };
  return s.replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?|\\(.)/gs, (_, hex, ch) => (hex === undefined ? ch : String.fromCodePoint(point(hex))));
}
// A comment outside a string is one space, as the scanner of a stylesheet takes it. One index scan; a comment that is not closed stays as text,
// where the scanner would reject the stylesheet: an entry of that spelling names no rule.
function blankComments(text) {
  let out = '';
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      i++;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      if (j < text.length && text[j] === c) i = j;
    } else if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      if (close < 0) break;
      out += text.slice(from, i) + ' ';
      from = close + 2;
      i = close + 1;
    }
  }
  return out + text.slice(from);
}
function normaliseSelector(text) {
  const lines = blankComments(text.replace(/\r\n?|\f/g, '\n').replace(/\0/g, '\uFFFD'));
  const squeezed = lines.replace(/\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[^])|[ \t\n]+/g, (m) => (m[0] !== '\\' ? ' ' : (/^\\[0-9a-fA-F]/.test(m) ? m.replace(/[\t\n]$/, ' ') : m)));
  let from = 0;
  let to = squeezed.length;
  while (from < to && squeezed[from] === ' ') from++;
  while (to > from && squeezed[to - 1] === ' ') to--;
  return squeezed.slice(from, to).replace(SELECTOR_TOKEN, (m, str, id) => {
    if (id !== undefined) {
      const plain = decodeEscapes(id);
      return PLAIN_IDENT.test(plain) ? plain : m;
    }
    // A double-quoted value that is a plain name is that name written bare (`[a="x"]` is `[a=x]`); any other string keeps its quotes.
    const plain = decodeEscapes(str);
    if (PLAIN_IDENT.test(plain)) return plain;
    if (!str.includes('\\')) return m;
    return /["\\\n\r\f]|�/.test(plain) ? m : `"${plain}"`;
  });
}

const EXTENDS_RE = /^(DS-[A-Z0-9]+(?:-[A-Z0-9]+)*)@(.*)$/;
const CANONICAL_VERSION_RE = /^(?:0|[1-9][0-9]*)$/;
const SCREEN_REF_RE = /^[^\s/\\@]+$/;
const LEVELS = ['base', 'block', 'screen', 'layout'];
const MIGRATION = 'the section "Migrating from the old layout" of stack/ui/README.md';

class UsageError extends Error {}

// A directory of the old layout is a usage error of every tool that reads the entities (exit 2), so it is a
// UsageError and each tool's own handler prints it. `dirs` is what was found, root-relative.
class OldLayoutError extends UsageError {
  constructor(dirs) {
    super(`the old UI layout is not supported: found ${dirs.join(', ')}. The per-entity layout is the only one the tools read; migrate as described in ${MIGRATION}`);
    this.dirs = dirs;
  }
}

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

// ---------------------------------------------------------------------------
// The level and the group of a path (UI-ENT-2)
// ---------------------------------------------------------------------------

// The five shapes of UI-STL-1 to UI-STL-4, the same for an Angular and a React Native project.
// The one exception (UI-ENT-2, UI-ANG-7): `_support` directly in a group or domain folder holds the non-element
// code of that group, so it matches no shape. Everything below it is deeper than any shape and matches none
// either. Only `src/ui/base/<group>` and `src/ui/blocks/<domain>` carry the exception: a `_support` under
// `src/features/<feature>/blocks` is still a block of that feature.
function levelOfPath(rel) {
  const s = rel.split('/');
  if (s.length === 5 && s[0] === 'src' && s[1] === 'ui' && (s[2] === 'base' || s[2] === 'blocks') && s[4] === '_support') {
    return { level: null, group: null };
  }
  if (s.length === 5 && s[0] === 'src' && s[1] === 'ui' && s[2] === 'base') return { level: 'base', group: s[3] };
  if (s.length === 5 && s[0] === 'src' && s[1] === 'ui' && s[2] === 'blocks') return { level: 'block', group: s[3] };
  if (s.length === 5 && s[0] === 'src' && s[1] === 'features' && s[3] === 'blocks') return { level: 'block', group: null };
  if (s.length === 5 && s[0] === 'src' && s[1] === 'features' && s[3] === 'screens') return { level: 'screen', group: null };
  if (s.length === 4 && s[0] === 'src' && s[1] === 'app' && s[2] === 'layouts') return { level: 'layout', group: null };
  return { level: null, group: null };
}

// ---------------------------------------------------------------------------
// The old layout (UI-ENT-6, UI-STR-17)
// ---------------------------------------------------------------------------

function subdirs(root, rel) {
  try {
    return fs.readdirSync(path.join(root, ...rel.split('/')), { withFileTypes: true })
      .filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (_) {
    return [];
  }
}

// The old-layout rules of UI-STR-17, one table for the walk below and for the list form after it.
const OLD_LAYOUT_FIXED = ['design/palette', 'design/samples', 'design/style/screens'];
const OLD_FEATURE_DIRS = ['pages', 'components'];
const NEW_UI_DIRS = ['base', 'blocks'];

// The directories of UI-STR-17, looked at as directories only, whatever they hold.
function findOldLayout(root) {
  const found = [];
  for (const rel of OLD_LAYOUT_FIXED) {
    if (isDirectory(path.join(root, ...rel.split('/')))) found.push(rel);
  }
  for (const feature of subdirs(root, 'src/features')) {
    for (const old of OLD_FEATURE_DIRS) {
      if (isDirectory(path.join(root, 'src', 'features', feature, old))) found.push(`src/features/${feature}/${old}`);
    }
  }
  for (const d of subdirs(root, 'src/ui')) {
    if (!NEW_UI_DIRS.includes(d)) found.push(`src/ui/${d}`);
  }
  return found.sort(cmp);
}

// The same rules over a FILE path of a repository listing (a tool that holds the paths of a commit, not a checkout): the old-layout
// directory the file lies in, or null. Built from the table above, so the two forms cannot drift apart.
function oldLayoutDirOfPath(p) {
  const s = p.split('/');
  for (const dir of OLD_LAYOUT_FIXED) if (p.startsWith(`${dir}/`)) return dir;
  if (s.length >= 5 && s[0] === 'src' && s[1] === 'features' && OLD_FEATURE_DIRS.includes(s[3])) return s.slice(0, 4).join('/');
  if (s.length >= 4 && s[0] === 'src' && s[1] === 'ui' && !NEW_UI_DIRS.includes(s[2])) return s.slice(0, 3).join('/');
  return null;
}

function assertNoOldLayout(root) {
  const dirs = findOldLayout(root);
  if (dirs.length > 0) throw new OldLayoutError(dirs);
}

// ---------------------------------------------------------------------------
// Passport validation (UI-PAL-1..9, UI-STP-2..9)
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

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Entry lists of the passport. Returns an error text or null; `fill` receives nothing: the callers read the
// validated array from the spec afterwards.
function objectList(root, rootReal, spec, key, required, optional, nonEmptyArray, mayHideVisual) {
  const v = spec[key];
  if (!Array.isArray(v)) return `"${key}" must be an array`;
  if (nonEmptyArray && v.length === 0) return `"${key}" must not be empty`;
  const seen = new Set();
  for (const o of v) {
    if (!isObject(o)) return `"${key}" entry ${JSON.stringify(o)} must be an object`;
    if (typeof o.name !== 'string' || !NAME_RE.test(o.name)) return `"${key}" entry name ${JSON.stringify(o.name)} must match [a-z0-9]+(-[a-z0-9]+)*`;
    if (seen.has(o.name)) return `"${key}" entry name "${o.name}" is duplicated`;
    seen.add(o.name);
    for (const f of required) {
      if (f === 'sample') {
        // UI-PAL-34, UI-PAL-35: a state of a base element or a block with `noVisual: true` renders nothing and names no sample.
        if (mayHideVisual && 'noVisual' in o) {
          if (o.noVisual !== true) return `"${key}" entry "${o.name}": "noVisual" must be the boolean true when present, got ${JSON.stringify(o.noVisual)}`;
          if ('sample' in o) return `"${key}" entry "${o.name}" has both "noVisual" and "sample": a state with no visual names no sample`;
          continue;
        }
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
}

function idList(spec, key, nonEmpty, ownId) {
  const v = spec[key];
  if (!Array.isArray(v)) return `"${key}" must be an array`;
  if (nonEmpty && v.length === 0) return `"${key}" must not be empty`;
  const seen = new Set();
  for (const id of v) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return `"${key}" entry ${JSON.stringify(id)} must match DS-[A-Z0-9]+(-[A-Z0-9]+)*`;
    if (seen.has(id)) return `"${key}" entry "${id}" is duplicated`;
    if (id === ownId) return `"${key}" entry "${id}" is the passport's own ID`;
    seen.add(id);
  }
  return null;
}

// A state as the readers carry it: its name and sample, and the optional `shotOutset` exactly as the passport wrote it (UI-WEB-296).
// The key is read by the web screenshot layer alone, which judges its value (UI-WEB-298); here it is only kept. `emulatesFocus`
// (UI-PAL-31) is kept the same way for the accessibility gates; emulatesFocusReason judges it. An entry that has neither stays
// {name, sample}, so no other reader sees a changed shape. A state with no visual (UI-PAL-34) is {name, noVisual}, with the
// optional keys it has.
function stateOf(s) {
  const out = s.noVisual === true ? { name: s.name, noVisual: true } : { name: s.name, sample: s.sample };
  if ('shotOutset' in s) out.shotOutset = s.shotOutset;
  if ('emulatesFocus' in s) out.emulatesFocus = s.emulatesFocus;
  return out;
}

// UI-PAL-32: the only value of `emulatesFocus` is `true`, and it may not stand on every resolved state with a visual (UI-PAL-34),
// else the focus look would be checked in no state: a state with `noVisual` has no story to check it in. With no state with a
// visual the rule does not apply. `resolved` says that `states` are all the states of the element: false for an own list under `extends`.
function emulatesFocusReason(states, resolved) {
  const bad = states.find((s) => 'emulatesFocus' in s && s.emulatesFocus !== true);
  if (bad !== undefined) return `state "${bad.name}", key "emulatesFocus": the only value is true, got ${JSON.stringify(bad.emulatesFocus)}`;
  const visible = states.filter((s) => s.noVisual !== true);
  if (resolved && visible.length > 0 && visible.every((s) => s.emulatesFocus === true)) {
    return 'key "emulatesFocus" stands on every state with a visual, so the focus look would be checked in no state';
  }
  return null;
}

// `palette`: only a base element or a block defines `noVisual`; a screen and a layout ignore the key (UI-PAL-34).
function statesOf(root, rootReal, spec, nonEmpty, palette) {
  const err = objectList(root, rootReal, spec, 'states', ['sample'], [], nonEmpty, palette);
  if (err) return { reason: err };
  return {
    states: spec.states.map((s) => {
      if (palette && s.noVisual === true) return stateOf(s);
      const { noVisual, ...rest } = s;
      return stateOf({ ...rest, sample: checkPointer(root, rootReal, s.sample).path });
    }),
  };
}

// UI-PAL-35: the two verdicts on `noVisual` that need the resolved states and the `base` that a spec or its chain wrote.
function noVisualReason(states, declaredBase) {
  if (states.some((s) => s.name === declaredBase && s.noVisual)) return `"base" names the state "${declaredBase}", which carries "noVisual": the base state needs a visual`;
  if (states.length > 0 && states.every((s) => s.noVisual)) return '"noVisual" is on every state: an element with no visual at all has nothing to show';
  return null;
}

// The `extends` of a base element or a block: `DS-<BASE>@<version>` with the version spelled as a canonical
// integer, the spelling a declaration is judged by (UI-LNK-16). Whether the base exists is not a property of
// this file alone, so it is judged after the whole project is read.
function paletteExtends(spec) {
  if (!('extends' in spec)) return { ext: null };
  const m = typeof spec.extends === 'string' ? EXTENDS_RE.exec(spec.extends) : null;
  if (m === null) return { reason: `"extends" must be a string DS-<BASE>@<version>, got ${JSON.stringify(spec.extends)}` };
  if (!CANONICAL_VERSION_RE.test(m[2])) {
    return { reason: `"extends" version ${JSON.stringify(m[2])} must be a plain integer without a sign, fraction or leading zero` };
  }
  return { ext: { base: m[1], pin: m[2] } };
}

// UI-PAL-22, UI-PAL-23: the optional `dropStates` of a derived element, judged as far as the own spec tells: it needs `extends`, is an array
// of state names, lists each once and never `default`. What needs the resolved states (the base state, a name the base does not resolve) is
// judged by resolveStates, and a name that the own `states` declare by the caller once the states are read.
function dropStatesOf(spec, hasExtends) {
  if (!('dropStates' in spec)) return { drops: [] };
  if (!hasExtends) return { reason: '"dropStates" is allowed only in a spec with "extends": there is no inherited state to drop' };
  if (!Array.isArray(spec.dropStates)) return { reason: `"dropStates" must be an array of state names, got ${JSON.stringify(spec.dropStates)}` };
  const drops = [];
  for (const n of spec.dropStates) {
    if (typeof n !== 'string' || !NAME_RE.test(n)) return { reason: `"dropStates" entry ${JSON.stringify(n)} must match [a-z0-9]+(-[a-z0-9]+)*` };
    if (n === 'default') return { reason: '"dropStates" must not name "default"' };
    if (drops.includes(n)) return { reason: `"dropStates" entry "${n}" is duplicated` };
    drops.push(n);
  }
  return { drops };
}

function validatePalette(root, rootReal, spec, text, level) {
  for (const k of ['id', 'version', 'sizes', 'variants', 'states', 'events', 'textSlots', 'styles']) {
    if (!(k in spec)) return { reason: `missing required key "${k}"` };
  }
  if (typeof spec.id !== 'string' || !ID_RE.test(spec.id)) {
    return { reason: `"id" must match DS-[A-Z0-9]+(-[A-Z0-9]+)*, got ${JSON.stringify(spec.id)}` };
  }
  const token = topLevelRawToken(text, 'version');
  if (!Number.isSafeInteger(spec.version) || spec.version < 1 || !/^[0-9]+$/.test(token || '')) {
    return { reason: `"version" must be an integer of 1 or more written without a fraction or exponent, got ${token}` };
  }
  const e = paletteExtends(spec);
  if (e.reason) return { reason: e.reason };
  const dr = dropStatesOf(spec, e.ext !== null);
  if (dr.reason) return { reason: dr.reason };
  // UI-PAL-13: the optional `base` is a state name; that it names a declared state is judged below, or after the
  // resolution of `extends` (UI-PAL-15), because the name may be an inherited state.
  let base = null;
  if ('base' in spec) {
    if (typeof spec.base !== 'string' || !NAME_RE.test(spec.base)) {
      return { reason: `"base" must be a state name matching [a-z0-9]+(-[a-z0-9]+)*, got ${JSON.stringify(spec.base)}` };
    }
    base = spec.base;
  }
  // UI-PAL-17: the optional list of the custom properties an instance may own in its `style`; an empty list is no list. It belongs to
  // the own spec (UI-PAL-18): `extends` does not carry it, so it stays out of the resolved contract.
  const customProperties = [];
  if ('customProperties' in spec) {
    if (!Array.isArray(spec.customProperties)) return { reason: `"customProperties" must be an array of custom property names, got ${JSON.stringify(spec.customProperties)}` };
    for (const n of spec.customProperties) {
      if (typeof n !== 'string' || !CUSTOM_PROPERTY_RE.test(n)) return { reason: `"customProperties" entry ${JSON.stringify(n)} must be "--" followed by letters, digits, "-" or "_"` };
      if (customProperties.includes(n)) return { reason: `"customProperties" entry ${JSON.stringify(n)} is duplicated` };
      customProperties.push(n);
    }
  }

  // UI-PAL-19: the optional list of the root tags an instance may choose; an empty list is no list. Like `customProperties` it belongs to
  // the own spec (UI-PAL-20) and stays out of the resolved contract.
  const ownedTags = [];
  if ('ownedTags' in spec) {
    if (!Array.isArray(spec.ownedTags)) return { reason: `"ownedTags" must be an array of root tag names, got ${JSON.stringify(spec.ownedTags)}` };
    if (spec.ownedTags.length === 0) return { reason: '"ownedTags" must not be empty: leave the key out for an element that owns no root tag' };
    for (const n of spec.ownedTags) {
      if (typeof n !== 'string' || !OWNED_TAG_RE.test(n)) return { reason: `"ownedTags" entry ${JSON.stringify(n)} must be a lower-case tag name: a letter a-z followed by letters a-z, digits or "-"` };
      if (ownedTags.includes(n)) return { reason: `"ownedTags" entry ${JSON.stringify(n)} is duplicated` };
      ownedTags.push(n);
    }
  }

  // UI-PAL-40: the optional list of the attributes an instance owns on the root in every state; an empty list is no list. Like `ownedTags` it
  // belongs to the own spec (UI-PAL-41) and stays out of the resolved contract.
  const ownedAttributes = [];
  if ('ownedAttributes' in spec) {
    if (!Array.isArray(spec.ownedAttributes)) return { reason: `"ownedAttributes" must be an array of attribute names, got ${JSON.stringify(spec.ownedAttributes)}` };
    if (spec.ownedAttributes.length === 0) return { reason: '"ownedAttributes" must not be empty: leave the key out for an element that declares none' };
    for (const n of spec.ownedAttributes) {
      if (typeof n !== 'string' || !OWNED_ATTRIBUTE_RE.test(n)) return { reason: `"ownedAttributes" entry ${JSON.stringify(n)} must be a lower-case attribute name: a letter a-z followed by letters a-z, digits or "-"` };
      if (ownedAttributes.includes(n)) return { reason: `"ownedAttributes" entry ${JSON.stringify(n)} is duplicated` };
      ownedAttributes.push(n);
    }
  }

  // UI-PAL-28, UI-PAL-29: the optional list of the places where the stylesheets of the element cut text, each a selector and a reason. An empty
  // list declares no place, so it is no list. It belongs to the own spec (UI-PAL-30) and stays out of the resolved contract. No entry is ignored:
  // any shape that UI-PAL-29 does not describe makes the spec malformed. Only the web class-ownership check reads the entries (UI-WEB-558).
  const clipped = [];
  if ('clipped' in spec) {
    if (!Array.isArray(spec.clipped)) return { reason: `"clipped" must be an array of {"selector", "reason"} objects, got ${JSON.stringify(spec.clipped)}` };
    const seenSelectors = new Set();
    for (const c of spec.clipped) {
      if (c === null || typeof c !== 'object' || Array.isArray(c)) return { reason: `"clipped" entry ${JSON.stringify(c)} must be an object with the keys "selector" and "reason"` };
      const other = Object.keys(c).find((k) => k !== 'selector' && k !== 'reason');
      if (other !== undefined) return { reason: `"clipped" entry ${JSON.stringify(c)} has the key ${JSON.stringify(other)}; only "selector" and "reason" are allowed` };
      for (const k of ['selector', 'reason']) {
        if (!(k in c)) return { reason: `"clipped" entry ${JSON.stringify(c)} lacks the key "${k}"` };
        // The white space is the one of singleUserBase (UI-STP-12): a string of nothing but white space names nothing and says nothing.
        if (typeof c[k] !== 'string' || c[k].trim() === '') return { reason: `"clipped" entry ${JSON.stringify(c)}: "${k}" must be a string with at least one character other than white space` };
      }
      const key = normaliseSelector(c.selector);
      if (seenSelectors.has(key)) return { reason: `"clipped" entry ${JSON.stringify(c.selector)} repeats a selector: one entry covers every rule with that selector` };
      seenSelectors.add(key);
      clipped.push({ selector: c.selector, reason: c.reason });
    }
  }

  for (const key of ['sizes', 'variants']) {
    const v = spec[key];
    if (!Array.isArray(v)) return { reason: `"${key}" must be an array` };
    const seen = new Set();
    for (const n of v) {
      if (typeof n !== 'string' || !NAME_RE.test(n)) return { reason: `"${key}" entry ${JSON.stringify(n)} must match [a-z0-9]+(-[a-z0-9]+)*` };
      if (seen.has(n)) return { reason: `"${key}" entry "${n}" is duplicated` };
      seen.add(n);
    }
  }
  if (level === 'block') {
    if (!('builtFrom' in spec)) return { reason: 'missing required key "builtFrom"' };
    const err = idList(spec, 'builtFrom', false, spec.id);
    if (err) return { reason: err };
    // UI-STP-12: the opt-out of the `base-pair` rule is a reason, so a blank or non-string value is no opt-out at all
    if ('singleUserBase' in spec && (typeof spec.singleUserBase !== 'string' || spec.singleUserBase.trim() === '')) {
      return { reason: `"singleUserBase" must be a string with at least one character other than whitespace, got ${JSON.stringify(spec.singleUserBase)}` };
    }
  }
  // With `extends` the own states may be empty: the resolved states must be non-empty, and a base whose
  // own list is non-empty (or itself extends one) guarantees that.
  const st = statesOf(root, rootReal, spec, e.ext === null, true);
  if (st.reason) return { reason: st.reason };
  const focus = emulatesFocusReason(st.states, e.ext === null);
  if (focus !== null) return { reason: focus };
  // A name both dropped and declared would drop and declare one state at once (UI-PAL-23).
  const both = dr.drops.find((n) => st.states.some((s) => s.name === n));
  if (both !== undefined) return { reason: `"dropStates" names "${both}", which "states" also declares` };
  // A spec without `extends` is judged on its own states (UI-PAL-15).
  if (base !== null && e.ext === null && !st.states.some((s) => s.name === base)) {
    return { reason: `"base" names the state "${base}", which "states" does not declare` };
  }
  if (e.ext === null) {
    const hidden = noVisualReason(st.states, base);
    if (hidden !== null) return { reason: hidden };
  }
  let err = objectList(root, rootReal, spec, 'events', ['meaning'], ['payload'], false);
  if (err) return { reason: err };
  err = objectList(root, rootReal, spec, 'textSlots', ['purpose'], [], false);
  if (err) return { reason: err };

  if (!Array.isArray(spec.styles) || spec.styles.length === 0) return { reason: '"styles" must be a non-empty array of pointers' };
  const styles = [];
  for (const s of spec.styles) {
    const p = checkPointer(root, rootReal, s);
    if (p.reason) return { reason: `"styles" ${p.reason}` };
    styles.push(p.path);
  }
  return {
    own: {
      id: spec.id, version: spec.version, ext: e.ext, base, dropStates: dr.drops, customProperties, ownedTags, ownedAttributes, clipped,
      sizes: [...spec.sizes], variants: [...spec.variants], states: st.states,
      // Entries keep the form of the spec and print their keys in byte order, which is the order `map` writes.
      events: spec.events.map((ev) => (ev.payload === undefined ? { meaning: ev.meaning, name: ev.name } : { meaning: ev.meaning, name: ev.name, payload: ev.payload })),
      textSlots: spec.textSlots.map((t) => ({ name: t.name, purpose: t.purpose })),
      styles: styles.sort(cmp),
      builtFrom: level === 'block' ? [...spec.builtFrom] : null,
      singleUserBase: level === 'block' && 'singleUserBase' in spec ? spec.singleUserBase : null,
    },
  };
}

// `extends` of a screen: the folder name of another screen, without a version (UI-STP-9).
function screenExtends(spec) {
  if (!('extends' in spec)) return { ext: null };
  if (typeof spec.extends !== 'string' || !SCREEN_REF_RE.test(spec.extends)) {
    return { reason: `"extends" must be the folder name of another screen without a version, got ${JSON.stringify(spec.extends)}` };
  }
  return { ext: { base: spec.extends, pin: null } };
}

function validateScreen(root, rootReal, spec) {
  for (const k of ['route', 'layout', 'builtFrom', 'states']) {
    if (!(k in spec)) return { reason: `missing required key "${k}"` };
  }
  if (!isNonEmptyString(spec.route)) return { reason: '"route" must be a non-empty string' };
  if (!isNonEmptyString(spec.layout)) return { reason: '"layout" must be the non-empty folder name of a layout' };
  const err = idList(spec, 'builtFrom', true, null);
  if (err) return { reason: err };
  const e = screenExtends(spec);
  if (e.reason) return { reason: e.reason };
  const st = statesOf(root, rootReal, spec, e.ext === null);
  if (st.reason) return { reason: st.reason };
  return { own: { ext: e.ext, states: st.states, route: spec.route, layout: spec.layout, builtFrom: [...spec.builtFrom] } };
}

function validateLayout(root, rootReal, spec) {
  for (const k of ['slots', 'states']) {
    if (!(k in spec)) return { reason: `missing required key "${k}"` };
  }
  // A layout is not extended and extends nothing (UI-STR-15): the key is an error, not an ignored extra.
  if ('extends' in spec) return { reason: '"extends" is not allowed in a layout passport' };
  if (!Array.isArray(spec.slots) || spec.slots.length === 0) return { reason: '"slots" must be a non-empty array' };
  const seen = new Set();
  for (const s of spec.slots) {
    if (!isObject(s)) return { reason: `"slots" entry ${JSON.stringify(s)} must be an object` };
    if (typeof s.name !== 'string' || !NAME_RE.test(s.name)) return { reason: `"slots" entry name ${JSON.stringify(s.name)} must match [a-z0-9]+(-[a-z0-9]+)*` };
    if (seen.has(s.name)) return { reason: `"slots" entry name "${s.name}" is duplicated` };
    seen.add(s.name);
    const err = idList(s, 'blocks', false, null);
    if (err) return { reason: `"slots" entry "${s.name}": ${err}` };
  }
  const st = statesOf(root, rootReal, spec, true);
  if (st.reason) return { reason: st.reason };
  return { own: { ext: null, states: st.states, slots: spec.slots.map((s) => ({ blocks: [...s.blocks], name: s.name })) } };
}

// Validates one passport text. `pathLevel` is the level the path of the entity folder gives (`null` for a path
// with no shape); `undefined` stands for a draft, which lies in no entity folder and must be a base element or a
// block. Returns {level, own} or {code, reason}: `level-mismatch` for a level that is missing, unknown or not the
// path's (UI-ENT-5), `malformed` for everything else (UI-ENT-4). One reason is enough: the author fixes it and reruns.
function parsePassport(root, rootReal, text, pathLevel) {
  let spec;
  try { spec = JSON.parse(text); } catch (e) { return { code: 'malformed', reason: `not valid JSON: ${e.message}` }; }
  if (!isObject(spec)) return { code: 'malformed', reason: 'the passport must be a JSON object' };
  const level = spec.level;
  if (typeof level !== 'string' || !LEVELS.includes(level)) {
    return { code: 'level-mismatch', reason: `"level" must be one of ${LEVELS.join(', ')}, got ${JSON.stringify(level)}`, spec };
  }
  if (pathLevel === undefined) {
    if (level !== 'base' && level !== 'block') return { code: 'level-mismatch', reason: `a draft must have the "level" base or block, got ${JSON.stringify(level)}`, spec };
  } else if (pathLevel === null) {
    return { code: 'level-mismatch', reason: 'the path of the folder is none of the five entity shapes, so no "level" fits it', spec };
  } else if (level !== pathLevel) {
    return { code: 'level-mismatch', reason: `"level" ${JSON.stringify(level)} differs from the level ${JSON.stringify(pathLevel)} that the path gives`, spec };
  }
  let r;
  if (level === 'base' || level === 'block') r = validatePalette(root, rootReal, spec, text, level);
  else if (level === 'screen') r = validateScreen(root, rootReal, spec);
  else r = validateLayout(root, rootReal, spec);
  if (r.reason) return { code: 'malformed', reason: r.reason, spec };
  return { level, own: r.own, spec };
}

// ---------------------------------------------------------------------------
// Discovery (UI-ENT-1, UI-ENT-3)
// ---------------------------------------------------------------------------

// The entity folders: every folder below the root, except under node_modules and under a board output directory
// (UI-ENT-7), that holds a `design` subfolder with the passport `design/<name>.json` of that folder. The `design`
// folder directly under the root is the global design directory (UI-STR-9), never an entity's. An entity's own
// `design/` is not walked.
const BOARD_MARKER = '.ui-board';
function findEntityFolders(root) {
  const found = [];
  const visit = (rel) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, ...(rel === '' ? [] : rel.split('/'))), { withFileTypes: true }); } catch (_) { return; }
    // A directory that holds the board marker is the output of ui-board.cjs: the passports it copied are no entities, so nothing below it is read.
    if (entries.some((e) => e.name === BOARD_MARKER && e.isFile())) return;
    const isEntity = rel !== '' && entries.some((e) => e.isDirectory() && e.name === 'design')
      && isFile(path.join(root, ...rel.split('/'), 'design', `${path.posix.basename(rel)}.json`));
    if (isEntity) found.push(rel);
    for (const e of entries) {
      // dirent.isDirectory() is false for a symlink, which also keeps a link loop out of the walk
      if (!e.isDirectory() || e.name === 'node_modules' || e.name === '.git') continue;
      if (isEntity && e.name === 'design') continue;
      visit(rel === '' ? e.name : `${rel}/${e.name}`);
    }
  };
  visit('');
  return found.sort(cmp);
}

// The discovery rule of findEntityFolders over the FILE paths of a repository listing: the passports it would find, sorted. An entity
// folder holds `design/<its own name>.json`, lies below the root and not under node_modules or .git, and is not inside the `design`
// folder of another entity. `isBlob(path)` says whether a listed path is a regular file (the walk asks isFile).
function passportPathsOf(paths, isBlob) {
  const entities = new Set();
  for (const p of paths) {
    const m = /^(.+)\/design\/([^/]+)\.json$/.exec(p);
    if (!m || path.posix.basename(m[1]) !== m[2] || !isBlob(p)) continue;
    if (m[1].split('/').some((seg) => seg === 'node_modules' || seg === '.git')) continue;
    entities.add(m[1]);
  }
  return [...entities].filter((e) => ![...entities].some((o) => e.startsWith(`${o}/design/`))).sort(cmp).map((e) => `${e}/design/${path.posix.basename(e)}.json`);
}

// An own entry with the name of an inherited one replaces it in place, a new one is appended (UI-PAL-11).
function mergeByName(acc, entries, mark) {
  for (const e of entries) {
    const i = acc.findIndex((a) => a.name === e.name);
    const entry = mark ? { ...e, own: true } : e;
    if (i >= 0) acc[i] = entry; else acc.push(entry);
  }
}

const labelOf = (e) => (e.id !== null ? e.id : e.name);

// The base state of an element (UI-PAL-14): its own `base`, else the declared one it inherits down the chain, else `default` when
// the resolved `states` hold one, else none. `declared` is the `base` that a spec or its chain wrote, kept apart from the `default`
// fallback so a derived element that adds a `default` state does not take it over a base that has none. {reason} when the name is
// no resolved state (UI-PAL-15).
function resolveBase(ownBase, inheritedDeclared, states, label) {
  const declared = ownBase !== null && ownBase !== undefined ? ownBase : (inheritedDeclared === undefined ? null : inheritedDeclared);
  if (ownBase !== null && ownBase !== undefined && !states.some((s) => s.name === ownBase)) {
    return { reason: `"base" names the state "${ownBase}", which the resolved states of ${label} do not declare` };
  }
  return { declared, base: declared !== null ? declared : (states.some((s) => s.name === 'default' && !s.noVisual) ? 'default' : null) };
}

// The resolved states of an element under `extends` (UI-PAL-11, UI-PAL-22): the resolved states of the element it extends minus the
// names in its own `dropStates`, then its own entries. The one place that does it, for the palette reader and for the draft of a new
// element alike, so no reader keeps a resolution that leaves the drop out (UI-PAL-26). {reason} for a drop the resolved states refuse
// (UI-PAL-23): a name the extended element does not resolve, or the resolved base state, which the element then would not have.
// `extended` is null for an element that extends nothing; `inheritedBase` is the `base` its chain declares.
function resolveStates(extended, inheritedBase, o, mark, label) {
  const states = extended ? extended.map(stateOf) : [];
  const drops = o.dropStates || [];
  // The base state in force before the drop: the own `base`, else the inherited one. `default` is never listed here, because it
  // cannot be dropped at all (UI-PAL-23); an own `base` that names a dropped state is judged by resolveBase as a missing state.
  const baseState = o.base !== null && o.base !== undefined ? o.base : inheritedBase;
  for (const n of drops) {
    if (!states.some((s) => s.name === n)) return { reason: `"dropStates" names the state "${n}", which the element extended by ${label} does not resolve` };
    if (n === baseState && n !== o.base) return { reason: `"dropStates" names the base state "${n}" of ${label}` };
  }
  const kept = states.filter((s) => !drops.includes(s.name));
  mergeByName(kept, o.states, mark);
  // The resolved states must not be empty (UI-PAL-11): an element extending states that it all drops, with none of its own, has none.
  if (extended && kept.length === 0) return { reason: `"dropStates" leaves ${label} no state: the resolved states must not be empty` };
  return { states: kept };
}

// The resolved contract of an entry whose base is resolved (UI-PAL-11, UI-STP-9): the base's entries first. {reason} when the
// contract of a base element or a block cannot stand (a `base` naming no resolved state, UI-PAL-15).
function resolveContract(e, target) {
  const o = e.own;
  const res = {};
  const rs = resolveStates(target ? target.states : null, target ? target.baseDeclared : null, o, true, labelOf(e));
  if (rs.reason) return { reason: rs.reason };
  const states = rs.states;
  res.states = states.map(stateOf);
  res.ownStates = states.filter((s) => s.own).map(stateOf);
  if (e.level === 'base' || e.level === 'block') {
    const union = (a, b) => [...a, ...b.filter((x) => !a.includes(x))];
    res.sizes = union(target ? target.sizes : [], o.sizes);
    res.variants = union(target ? target.variants : [], o.variants);
    res.events = target ? [...target.events] : [];
    mergeByName(res.events, o.events, false);
    res.textSlots = target ? [...target.textSlots] : [];
    mergeByName(res.textSlots, o.textSlots, false);
    res.styles = union(target ? target.styles : [], o.styles);
    const focus = emulatesFocusReason(res.states, true);
    if (focus !== null) return { reason: focus };
    const b = resolveBase(o.base, target ? target.baseDeclared : null, res.states, labelOf(e));
    if (b.reason) return { reason: b.reason };
    const hidden = noVisualReason(res.states, b.declared);
    if (hidden !== null) return { reason: hidden };
    res.baseDeclared = b.declared;
    res.base = b.base;
  }
  return res;
}

// Resolves every `extends` (UI-ENT-3, UI-ENT-4, UI-ENT-5). A usable entry is one whose passport is valid; a
// link that cannot be followed gives its entry a problem and no resolved contract, and an entry that extends
// such an entry cannot be resolved either, so it gets a problem too: a contract is never half-resolved.
function resolveExtends(entries, problems) {
  const usable = entries.filter((e) => !e.failed);
  const byId = new Map();
  const byName = new Map();
  for (const e of usable) {
    if (e.id !== null) byId.set(e.id, e);
    if (!byName.has(e.name)) byName.set(e.name, []);
    byName.get(e.name).push(e);
  }
  const fail = (e, code, reason) => {
    e.failed = true;
    problems.push({ code, path: e.passport, reason });
  };

  // 1. each link: the entity it names, and the problems of a name that resolves to nothing or to another level
  for (const e of usable) {
    const ext = e.extendsRef;
    e.target = null;
    if (ext === null) continue;
    const named = e.level === 'screen' ? ext.base : `${ext.base}@${ext.pin}`;
    let target;
    let other = null;
    if (e.level === 'screen') {
      const cands = byName.get(ext.base) || [];
      target = cands.find((c) => c.level === 'screen');
      if (!target && cands.length > 0) other = cands[0];
    } else {
      const t = byId.get(ext.base);
      if (t && t.level === e.level) target = t;
      else if (t) other = t;
    }
    if (target) { e.target = target; continue; }
    if (other) {
      fail(e, 'cross-level-extends', `${labelOf(e)} extends ${named}, an entity of the level ${other.level}, but extends stays within the level ${e.level}`);
    } else {
      fail(e, 'extends-missing', `${labelOf(e)} extends ${named}, which names no usable ${e.level === 'screen' ? 'screen' : 'palette element'}`);
    }
  }

  // 2. cycles and the entries that reach a bad entry; every entry is walked once
  const status = new Map();
  for (const e of entries) if (e.failed) status.set(e, 'bad');
  for (const start of usable) {
    if (status.has(start)) continue;
    const chain = [];
    const pos = new Map();
    let cur = start;
    let verdict;
    let cycleAt = -1;
    for (;;) {
      if (status.has(cur)) { verdict = status.get(cur); break; }
      if (pos.has(cur)) { verdict = 'cycle'; cycleAt = pos.get(cur); break; }
      pos.set(cur, chain.length);
      chain.push(cur);
      if (cur.target === null) { verdict = 'ok'; break; }
      cur = cur.target;
    }
    if (verdict === 'ok') {
      for (const c of chain) status.set(c, 'ok');
      continue;
    }
    let tail = chain;
    if (verdict === 'cycle') {
      const members = chain.slice(cycleAt);
      // rotated to start at its smallest label, so the one cycle is one line however many members reach it
      const k = members.indexOf([...members].sort((a, b) => cmp(labelOf(a), labelOf(b)))[0]);
      const rot = [...members.slice(k), ...members.slice(0, k)];
      const names = [...rot, rot[0]].map(labelOf);
      problems.push({ code: 'extends-cycle', path: rot[0].passport, reason: `extends forms a cycle: ${names.join(' -> ')}`, chain: names.join(' -> ') });
      for (const m of members) { m.failed = true; status.set(m, 'bad'); }
      tail = chain.slice(0, cycleAt);
    }
    for (const c of tail) {
      const ext = c.extendsRef;
      fail(c, 'extends-missing', `${labelOf(c)} extends ${c.level === 'screen' ? ext.base : `${ext.base}@${ext.pin}`}, whose contract cannot be resolved`);
      status.set(c, 'bad');
    }
  }

  // 3. the resolved contract of every entry that is still usable, bases first
  const done = new Set();
  const resolve = (e) => {
    if (done.has(e)) return;
    if (e.target) resolve(e.target);
    done.add(e);
    // A base that a `base` of its own made malformed (UI-PAL-15) gives no contract to resolve from.
    if (e.target && e.target.failed) {
      const ext = e.extendsRef;
      fail(e, 'extends-missing', `${labelOf(e)} extends ${e.level === 'screen' ? ext.base : `${ext.base}@${ext.pin}`}, whose contract cannot be resolved`);
      return;
    }
    const contract = resolveContract(e, e.target);
    if (contract.reason) {
      fail(e, 'malformed', contract.reason);
      return;
    }
    Object.assign(e, contract);
    e.extends = e.target ? e.target.path : null;
    if (e.target && e.id !== null) e.target.derived.push(e.id);
  };
  for (const e of usable) if (!e.failed) resolve(e);
  for (const e of entries) if (e.derived) e.derived.sort(cmp);
}

// Returns {entries, problems}. The entries are sorted by `path`, the problems by passport path then code. A
// directory of the old layout is an error before anything is read (UI-ENT-6).
function discover(root) {
  assertNoOldLayout(root);
  const rootReal = fs.realpathSync(root);
  const entries = [];
  const problems = [];
  for (const rel of findEntityFolders(root)) {
    const name = path.posix.basename(rel);
    const passport = `${rel}/design/${name}.json`;
    const { level: pathLevel, group } = levelOfPath(rel);
    const entry = {
      name, level: pathLevel, group, path: rel, passport, data: null, extends: null, states: null,
      failed: false, own: null, extendsRef: null, target: null,
    };
    entries.push(entry);
    const text = fs.readFileSync(path.join(root, ...passport.split('/')), 'utf8').replace(/^﻿/, '');
    const r = parsePassport(root, rootReal, text, pathLevel);
    if (r.spec !== undefined) entry.data = r.spec;
    if (typeof entry.data === 'object' && entry.data !== null && LEVELS.includes(entry.data.level)) entry.level = entry.data.level;
    const baseOrBlock = entry.level === 'base' || entry.level === 'block';
    // The ID is read by the level of the path too: a passport on a base or block path that states another level is a
    // mismatch, but its intact ID still names the element, so a declaration of it is not also UNKNOWN (UI-LNK-9).
    const idLevel = baseOrBlock || pathLevel === 'base' || pathLevel === 'block';
    entry.id = idLevel && entry.data !== null && typeof entry.data.id === 'string' ? entry.data.id : null;
    if (r.reason) {
      entry.failed = true;
      problems.push({ code: r.code, path: passport, reason: r.reason });
      continue;
    }
    entry.own = r.own;
    entry.extendsRef = r.own.ext;
    if (baseOrBlock) {
      entry.version = r.own.version;
      entry.derived = [];
    }
    for (const k of ['route', 'layout', 'builtFrom', 'slots', 'singleUserBase']) if (r.own[k] !== undefined && r.own[k] !== null) entry[k] = r.own[k];
  }

  // two passports that carry one ID are malformed, both (UI-PAL-1)
  const byId = new Map();
  for (const e of entries) {
    if (e.failed || e.id === null) continue;
    if (!byId.has(e.id)) byId.set(e.id, []);
    byId.get(e.id).push(e);
  }
  for (const [id, list] of byId) {
    if (list.length < 2) continue;
    for (const e of list) {
      e.failed = true;
      problems.push({ code: 'malformed', path: e.passport, reason: `"id" ${id} is also the ID of ${list.filter((x) => x !== e).map((x) => x.passport).join(', ')}` });
    }
  }

  resolveExtends(entries, problems);

  for (const e of entries) {
    if (e.failed) {
      e.extends = null;
      e.states = null;
      if (e.level === 'base' || e.level === 'block') { e.events = null; e.textSlots = null; e.styles = null; }
    }
    delete e.failed;
    delete e.target;
  }
  problems.sort((a, b) => cmp(a.path, b.path) || cmp(a.code, b.code));
  return { entries, problems };
}

// The resolved contract of a draft spec that is in no palette (UI-EST-35) whose base is a palette element: the
// base is already resolved, so the draft only lays its own entries over it. Read-only: the palette is never
// changed. `own` is the `own` of parsePassport. Returns {element} with states, events and textSlots resolved,
// or {reason}.
function resolveDraft(palette, level, own) {
  const element = { id: own.id, level, version: own.version, extendsRef: own.ext, own, ownStates: own.states, states: own.states, events: own.events, textSlots: own.textSlots, sizes: own.sizes, variants: own.variants, styles: own.styles };
  if (own.ext === null) {
    // Its `base` was judged against its own states with the rest of the spec (UI-PAL-15).
    const b = resolveBase(own.base, null, own.states, own.id);
    return { element: { ...element, base: b.base, baseDeclared: b.declared } };
  }
  const base = palette.elements.get(own.ext.base);
  if (!base) return { reason: `"extends" names ${own.ext.base}, which is no usable palette element` };
  if (base.level !== level) return { reason: `"extends" names ${own.ext.base}, an entity of the level ${base.level}, but extends stays within the level ${level}` };
  const rs = resolveStates(base.states, base.baseDeclared, own, false, own.id);
  if (rs.reason) return { reason: rs.reason };
  const states = rs.states;
  const focus = emulatesFocusReason(states, true);
  if (focus !== null) return { reason: focus };
  const events = [...base.events];
  const textSlots = [...base.textSlots];
  mergeByName(events, own.events, false);
  mergeByName(textSlots, own.textSlots, false);
  const b = resolveBase(own.base, base.baseDeclared, states, own.id);
  if (b.reason) return { reason: b.reason };
  const hidden = noVisualReason(states, b.declared);
  if (hidden !== null) return { reason: hidden };
  return { element: { ...element, states, events, textSlots, base: b.base, baseDeclared: b.declared } };
}

module.exports = {
  discover, stateOf, levelOfPath, findOldLayout, oldLayoutDirOfPath, passportPathsOf, assertNoOldLayout, parsePassport, resolveDraft,
  UsageError, OldLayoutError, cmp, normalizeRel, isDirectory, isFile, normaliseSelector,
  ID_RE, NAME_RE, CANONICAL_VERSION_RE, LEVELS, MIGRATION,
};
