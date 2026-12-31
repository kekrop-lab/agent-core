#!/usr/bin/env node
// ui-linkage.cjs — the linkage check and the linkage map of the shared `stack/ui` layer.
//
// Owns: the palette as the linkage sees it (the base elements and blocks that the entity discovery of
// ui-entities.cjs finds), finding the `implements DS-<NAME>@<version>` declarations in component sources, the
// verdicts DEBT / NEWER / STALE / UNKNOWN / UNIMPLEMENTED / MALFORMED / NEAR-MISS, and the linkage map
// (element -> components, component -> composed components). The specification of record is the UI-LNK and
// UI-PAL facts; where this file and that contract differ, the contract wins.
//
// Deliberately NOT here: finding or parsing a passport (ui-entities.cjs is the one place that knows where the
// entities lie and what a passport is), any parsing of a style file or of component logic, any platform
// knowledge (the style file kind is the platform layer's business), any CI wiring (ci/ui-linkage.yml), and any
// notion of "affected components" — the map is the input of ui-affected.cjs, which computes
// the transitive closure itself.
//
// Node core only (no third-party dependency), no build step; reads only the working tree (no git
// history, no network). Run from the repository root or the application root:
//   node ui-linkage.cjs [--root <dir>] check | map
// `--root` overrides the working directory (used by tests).
// Exit: 0 success; 1 the command found failures (each printed as one line); 2 usage error (a directory of the
// old layout under the root included, UI-ENT-6).
// A DEBT line (a declaration of an older version) is printed but is not a failure.
//
// Project config (all keys optional), `.claude/ui-linkage.json`:
//   components            directories scanned for component sources    (default ["src"])
//   requireAllImplemented report an element no component declares      (default false)
//   tsconfig              TypeScript config read for import aliases     (default "tsconfig.json", may be absent)
// No key says where the palette or the screen stylesheets lie: the entities are found by their `design/`
// subfolders (UI-LNK-1). The keys `palette` and `screenStyles` of the old layout are refused.

'use strict';

const fs = require('fs');
const path = require('path');
const entities = require('./ui-entities.cjs');

const uiRoot = require('./ui-root.cjs');

const { UsageError, cmp, normalizeRel, isDirectory, isFile } = entities;
const CONFIG_REL = '.claude/ui-linkage.json';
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


// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

// The keys of the old layout (UI-LNK-1): the entities are found by their `design/` subfolders now, so no key
// says where the palette or the screen stylesheets lie, and a project that still has one is not migrated.
const OLD_LAYOUT_KEYS = ['palette', 'screenStyles'];

function loadConfig(root) {
  const cfg = { components: ['src'], requireAllImplemented: false, tsconfig: null };
  const file = uiRoot.configFile(root, CONFIG_REL);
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
    if (key === 'components') {
      if (!Array.isArray(raw.components)) throw new UsageError('config: key "components" must be an array of directory paths');
      cfg.components = raw.components.map((d) => {
        const r = normalizeRel(d);
        if (r.error) throw new UsageError(`config: key "components" entry ${JSON.stringify(d)} ${r.error}`);
        uiRoot.checkConfiguredPath(root, CONFIG_REL, 'components', r.path);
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
      uiRoot.checkConfiguredPath(root, CONFIG_REL, 'tsconfig', r.path);
      cfg.tsconfig = r.path;
    } else if (OLD_LAYOUT_KEYS.includes(key)) {
      throw new UsageError(`config: key "${key}" in ${CONFIG_REL} belongs to the old layout and is not read any more; remove it and migrate as described in ${entities.MIGRATION}`);
    } else {
      throw new UsageError(`config: unknown key "${key}" in ${CONFIG_REL} (known: components, requireAllImplemented, tsconfig)`);
    }
  }
  return cfg;
}

// ---------------------------------------------------------------------------
// Palette: the base elements and the blocks of the entity discovery
// ---------------------------------------------------------------------------

// The element as the linkage and the tools built on it read it: the entry of the discovery with the contract
// resolved as far as its `extends` chain goes. An element whose `extends` cannot be followed (a missing or
// malformed base, another level, a cycle) is still an element, with its own entries, so a reader never throws
// on it while `check` fails the run with the finding of that link.
function toElement(entry) {
  const own = entry.own;
  const resolved = entry.states !== null;
  const ext = entry.extendsRef;
  return {
    id: entry.id, level: entry.level, version: entry.version, path: entry.passport, dir: entry.path, name: entry.name,
    extends: ext,
    sizes: resolved ? entry.sizes : own.sizes, variants: resolved ? entry.variants : own.variants,
    styles: resolved ? entry.styles : own.styles,
    states: resolved ? entry.states : own.states.map(entities.stateOf),
    events: resolved ? entry.events : own.events,
    textSlots: resolved ? entry.textSlots : own.textSlots,
    ownStates: resolved ? entry.ownStates : own.states.map(entities.stateOf),
    derived: resolved ? entry.derived : [],
    builtFrom: own.builtFrom,
    // The custom properties an instance may own in `style` (UI-PAL-17): always the own spec's list, never the chain's (UI-PAL-18). Not a
    // key of the map: the one reader that needs it is the embed command.
    customProperties: own.customProperties,
    // The root tags an instance may choose (UI-PAL-19): always the own spec's list, never the chain's (UI-PAL-20); the embed command is its reader.
    ownedTags: own.ownedTags,
    // The attributes an instance owns on the root in every state (UI-PAL-40): always the own spec's list, never the chain's (UI-PAL-41); the embed
    // command is its reader.
    ownedAttributes: own.ownedAttributes,
    // The places where the stylesheets cut text (UI-PAL-28): always the own spec's list, never the chain's (UI-PAL-30). Not a key of the map:
    // the one reader that needs it is the web class-ownership check (UI-WEB-558); every other reader ignores it (UI-PAL-4).
    clipped: own.clipped,
    // The base state that combinations of states are composed against (UI-PAL-14): the resolved one, `baseDeclared` being what
    // the spec or its chain wrote. Not a key of the map (UI-LNK-32): the one reader that needs it is the embed command.
    base: resolved ? entry.base : (own.base !== null ? own.base : (own.states.some((s) => s.name === 'default' && !s.noVisual) ? 'default' : null)),
    baseDeclared: resolved ? entry.baseDeclared : own.base,
  };
}

// Returns {elements: Map id -> element, malformed: [{path, reason}], badIds: Set, extendsFindings, extendsDebts,
// entries}. An element is a base element or a block whose passport is valid. `badIds` holds every ID a
// malformed passport stands for, so a declaration naming it gets no second verdict. The problems of the
// discovery map to the lines of UI-LNK-9 and UI-LNK-30; the pinned versions of `extends` to UI-LNK-31.
function loadPalette(root) {
  const { entries, problems } = entities.discover(root);
  const malformed = [];
  const findings = [];
  const debts = [];
  for (const p of problems) {
    if (p.code === 'malformed' || p.code === 'level-mismatch') malformed.push({ path: p.path, reason: p.reason });
    else if (p.code === 'extends-cycle') findings.push(`CYCLE ${p.chain}: extends forms a cycle`);
    else if (p.code === 'cross-level-extends') findings.push(`CROSS-LEVEL ${p.path}: ${p.reason}`);
    else findings.push(`UNKNOWN-BASE ${p.path}: ${p.reason}`);
  }
  const bad = new Set(malformed.map((m) => m.path));
  const badIds = new Set();
  const elements = new Map();
  for (const e of entries) {
    if (bad.has(e.passport)) {
      if (e.id !== null) badIds.add(e.id);
    } else if (e.level === 'base' || e.level === 'block') {
      elements.set(e.id, toElement(e));
    }
  }
  for (const id of elements.keys()) badIds.delete(id);
  // A pinned version below the base's current one is a debt of the extending element, above it a failure
  // (UI-LNK-31); a base of another level or no base at all is already a finding above.
  for (const el of elements.values()) {
    if (el.extends === null) continue;
    const base = elements.get(el.extends.base);
    if (!base || base.level !== el.level || String(base.version) === el.extends.pin) continue;
    const tail = `${el.path}: ${el.id} extends ${el.extends.base}@${el.extends.pin}, current version is ${base.version}`;
    // BigInt: a canonical token may exceed the safe integer range and must still order correctly
    if (BigInt(el.extends.pin) < BigInt(base.version)) debts.push(`DEBT ${tail}`);
    else findings.push(`NEWER ${tail}`);
  }
  return { elements, malformed, badIds, extendsFindings: findings, extendsDebts: debts, entries };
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
//
// The read is linear in the length of the text. No form is searched to the end of the text from every keyword: a long commented-out list of
// imports holds thousands of keywords with no quote and no semicolon behind them.

// The keyword and the `from` with no quote, semicolon or backtick between them, read in one pass: each of those closes what a keyword opened.
// The specifier behind a `from` is only looked at, and taken when a keyword is open: a text that no keyword leads to stays to be read.
const FROM_SCAN_RE = /\b(?:import|export)\b|[;'"\x60]|(?<![\w$.])from(?=(\s*(['"])([^'"\n]+)\2))/g;
const SIDE_EFFECT_RE = /(?<![\w$.])import\s*(['"])([^'"\n]+)\1/g;
// A call argument may also be a template literal without a substitution: import(`./J`).
const CALL_RE = /(?<![\w$.])(?:require|import)\s*\(\s*(['"`])((?:(?!\$\{)[^'"`\n])+)\1\s*\)/g;

// The same forms with comments where TypeScript allows them: in the braces of an import, before the specifier, inside the parentheses (a
// bundler hint). A comment may hold quotes and semicolons, which the forms above stop at. These only add to what the forms above find.
// The name of an import or export may be a string (ES2022), in the braces and after `* as`: a string is taken whole, to its own quote on its
// line, and between the braces a brace or a semicolon can stand only inside a string or a comment.
const KEYWORD_RE = /\b(?:import|export)\b/g;
const IMPORT_RE = /(?<![\w$.])import/g;
const LOADER_RE = /(?<![\w$.])(?:require|import)/g;
const SPACE_RE = /\s/;
const TYPE_RE = /type\b/y;
const FROM_WORD_RE = /(?<![\w$.])from/y;
const SPEC_RE = /(['"])([^'"\n]+)\1/y;
const ARGUMENT_RE = /(['"\x60])((?:(?!\$\{)[^'"\x60\n])+)\1/y;
const BINDING_RE = /[^\s{},;'"\x60/*=()]+/y;

// Where the string that starts at a quote ends: the index behind its closing quote, -1 when its line or the text ends first. A backslash
// takes the next character. A string that starts at an escaped quote inside another one ends where that one does, so the end is kept for
// every such quote too, and no run of text is read once for each of them.
function quoteEnds(text) {
  // 0 is not read yet
  const ends = new Int32Array(text.length);
  return (start) => {
    if (ends[start] !== 0) return ends[start];
    const quote = text[start];
    const shared = [start];
    let end = -1;
    for (let p = start + 1; p < text.length && text[p] !== '\n'; p++) {
      if (text[p] === quote) { end = p + 1; break; }
      if (text[p] !== '\\') continue;
      p++;
      if (text[p] !== quote) continue;
      if (ends[p] !== 0) { end = ends[p]; break; }
      shared.push(p);
    }
    for (const q of shared) ends[q] = end;
    return end;
  };
}

// The forms with comments. Each step is taken at one position and can end in one place only, so what was read at a position is kept and a
// later keyword that reaches it does not read the text behind it again.
function readWithComments(text, out) {
  const n = text.length;
  // the next `needle` at or behind `i`
  const finder = (needle) => {
    let asked = n + 1;
    let at = -1;
    return (i) => {
      if (i < asked || (at !== -1 && i > at)) { asked = i; at = text.indexOf(needle, i); }
      return at;
    };
  };
  const blockClose = finder('*/');
  const lineEnd = finder('\n');
  // the end of the comment that starts at `i`, a line comment with its line end; -1 when none does
  const commentEnd = (i) => {
    if (text[i] !== '/') return -1;
    if (text[i + 1] === '*') { const at = blockClose(i + 2); return at === -1 ? -1 : at + 2; }
    if (text[i + 1] === '/') { const at = lineEnd(i + 2); return at === -1 ? -1 : at + 1; }
    return -1;
  };
  // the end of the white space and comments from `i`; kept as end + 1, 0 being not read yet
  const gaps = new Int32Array(n + 1);
  const gapEnd = (i) => {
    const passed = [];
    let p = i;
    while (gaps[p] === 0) {
      const next = p < n && SPACE_RE.test(text[p]) ? p + 1 : commentEnd(p);
      if (next === -1) { gaps[p] = p + 1; break; }
      passed.push(p);
      p = next;
    }
    for (const q of passed) gaps[q] = gaps[p];
    return gaps[p] - 1;
  };
  const reader = (re) => {
    const seen = new Map();
    return (i) => {
      let r = seen.get(i);
      if (r === undefined) { re.lastIndex = i; r = re.exec(text); seen.set(i, r); }
      return r;
    };
  };
  const specAt = reader(SPEC_RE);
  const argumentAt = reader(ARGUMENT_RE);
  const nameEnd = quoteEnds(text);
  const quotedEnd = (i) => (text[i] === '"' || text[i] === "'" ? nameEnd(i) : -1);
  const bindingAt = reader(BINDING_RE);
  const wordAt = (re, i) => { re.lastIndex = i; return re.test(text); };
  // Each of these gives the end of what it read, or -1.
  const specifier = (i) => {
    const r = specAt(i);
    if (r === null) return -1;
    out.add(r[2]);
    return i + r[0].length;
  };
  const fromClause = (i) => (wordAt(FROM_WORD_RE, i) ? specifier(gapEnd(i + 4)) : -1);
  // steps from `p` until `exit` reads the rest; a position that once led nowhere is not walked again
  const walker = (step, exit) => {
    const dead = new Uint8Array(n + 1);
    return (start) => {
      for (let p = start; p !== -1 && dead[p] === 0; p = step(p)) {
        const end = exit(p);
        if (end !== -1) return end;
        dead[p] = 1;
      }
      return -1;
    };
  };
  // as a global regex: the next keyword is looked for behind the end of what the last one read
  const each = (keyword, read) => {
    keyword.lastIndex = 0;
    while (keyword.exec(text) !== null) {
      const end = read(keyword.lastIndex);
      if (end !== -1) keyword.lastIndex = end;
    }
  };

  const clause = walker((p) => {
    if (p >= n || ';\'"\x60'.includes(text[p])) return -1;
    return text[p] === '/' ? commentEnd(p) : p + 1;
  }, fromClause);
  each(KEYWORD_RE, clause);
  each(IMPORT_RE, (k) => specifier(gapEnd(k)));
  each(LOADER_RE, (k) => {
    const open = gapEnd(k);
    if (text[open] !== '(') return -1;
    const at = gapEnd(open + 1);
    const r = argumentAt(at);
    if (r === null) return -1;
    const close = gapEnd(at + r[0].length);
    if (text[close] !== ')' && text[close] !== ',') return -1;
    out.add(r[2]);
    return close + 1;
  });

  // the places a clause can start behind the keyword: with the word `type` taken, and without
  const clauseStarts = (k) => {
    const at = gapEnd(k);
    const bare = { at, spaced: at > k };
    if (!wordAt(TYPE_RE, at)) return [bare];
    const behind = gapEnd(at + 4);
    return [{ at: behind, spaced: behind > at + 4 }, bare];
  };
  const braces = walker((p) => {
    const c = text[p];
    if (p >= n || c === '{' || c === '}' || c === ';' || c === '\x60') return -1;
    if (c === '/') return commentEnd(p);
    if (c !== '"' && c !== "'") return p + 1;
    return nameEnd(p);
  }, (p) => (text[p] === '}' ? fromClause(gapEnd(p + 1)) : -1));
  each(KEYWORD_RE, (k) => {
    for (const { at, spaced } of clauseStarts(k)) {
      let open = at;
      // a default binding stands behind white space or a comment, so no run of text is read from two keywords
      const binding = spaced ? bindingAt(at) : null;
      if (binding !== null) {
        const comma = gapEnd(at + binding[0].length);
        if (text[comma] !== ',') continue;
        open = gapEnd(comma + 1);
      }
      const end = text[open] === '{' ? braces(open + 1) : -1;
      if (end !== -1) return end;
    }
    return -1;
  });
  each(KEYWORD_RE, (k) => {
    for (const { at } of clauseStarts(k)) {
      if (text[at] !== '*') continue;
      const as = gapEnd(at + 1);
      if (!text.startsWith('as', as)) continue;
      const quoted = gapEnd(as + 2);
      const behind = quotedEnd(quoted);
      const end = behind === -1 ? -1 : fromClause(gapEnd(behind));
      if (end !== -1) return end;
    }
    return -1;
  });
}

function specifiersOf(text) {
  const out = new Set();
  FROM_SCAN_RE.lastIndex = 0;
  let open = false;
  let m;
  while ((m = FROM_SCAN_RE.exec(text)) !== null) {
    if (m[1] === undefined) open = m[0] !== 'from' && m[0].length > 1;
    else if (open) {
      out.add(m[3]);
      FROM_SCAN_RE.lastIndex += m[1].length;
      open = false;
    }
  }
  for (const re of [SIDE_EFFECT_RE, CALL_RE]) {
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) out.add(m[2]);
  }
  readWithComments(text, out);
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

// The package manifests of the project (name -> {dir, json}, a directory root-relative, '' for the root) and its TypeScript and JavaScript
// project configuration files (tsconfig*.json, jsconfig*.json), found with every parsed manifest (named or not) in one walk of the working tree. node_modules and every directory whose
// name starts with a dot are not walked: a restored dependency store holds package manifests that are no package of the project.
function scanProject(root) {
  const packages = new Map();
  const configs = [];
  const manifests = [];
  const visit = (rel) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, ...(rel === '' ? [] : rel.split('/'))), { withFileTypes: true }); } catch (_) { return; }
    entries.sort((a, b) => cmp(a.name, b.name));
    for (const e of entries) {
      const child = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && !e.name.startsWith('.')) visit(child);
      } else if (e.isFile()) {
        if (e.name === 'package.json') {
          try {
            const json = JSON.parse(fs.readFileSync(path.join(root, ...child.split('/')), 'utf8'));
            if (json !== null && typeof json === 'object') manifests.push(json);
            if (json !== null && typeof json === 'object' && typeof json.name === 'string' && !packages.has(json.name)) packages.set(json.name, { dir: rel, json });
          } catch (_) { /* a manifest that does not parse names no package */ }
        } else if (/^(?:ts|js)config.*\.json$/.test(e.name)) {
          configs.push(child);
        }
      }
    }
  };
  visit('');
  return { packages, configs, manifests };
}

// The configuration files given, and every file a relative `extends` of them reaches, transitively (the board's full-lookup trigger,
// UI-BRD-67). A file that cannot be read or parsed is a UsageError, as for the tsconfig of the linkage.
function tsconfigFamily(root, configs) {
  const family = new Set();
  const visit = (rel) => {
    if (family.has(rel)) return;
    family.add(rel);
    if (!isFile(path.join(root, ...rel.split('/')))) return;
    const json = readTsconfigFile(root, rel);
    for (const e of [].concat(json.extends === undefined ? [] : json.extends)) {
      if (typeof e !== 'string' || !slashes(e).startsWith('.')) continue;
      let target = relativeTo(rel, slashes(e));
      if (target === null) continue;
      if (!target.endsWith('.json')) target += '.json';
      visit(target);
    }
  };
  for (const c of configs) visit(c);
  return family;
}

// The module loads of a source text that no walk of literal specifiers can follow: import.meta.glob, require.context, and an import() or a
// require() whose argument is not a string literal (a template with an interpolation included). Doubt widens, so a match in a comment counts.
const GLOB_RE = /\b(?:import\.meta\.glob(?:Eager)?|require\.context)\s*\(/;
const LOAD_RE = /(?<![.\w$])(import|require)\s*\(\s*/g;
function nonLiteralLoads(text) {
  const out = [];
  const g = GLOB_RE.exec(text);
  if (g !== null) out.push(`${g[0].replace(/\s*\($/, '')} (a module load with no fixed target)`);
  LOAD_RE.lastIndex = 0;
  let m;
  while ((m = LOAD_RE.exec(text)) !== null) {
    const rest = text.slice(LOAD_RE.lastIndex, LOAD_RE.lastIndex + 400);
    if (/^(?:'[^'\\\n]*'|"[^"\\\n]*"|`[^`$\\]*`)\s*[,)]/.test(rest)) continue;
    out.push(`${m[1]}() with a non-literal argument`);
  }
  return out;
}

// One Resolver per run: file-existence answers are cached, because the same barrel is reached from
// many components (UI-LNK-21).
function makeResolver(root, tsconfig) {
  const fileCache = new Map();
  // Most candidates name no file. One listing of their folder answers for all of them, where a look-up of each is slow on Windows. The
  // names are compared without case, so what the file system finds is still asked from it.
  const listings = new Map();
  const listed = (rel) => {
    const folder = path.posix.dirname(rel);
    let names = listings.get(folder);
    if (names === undefined) {
      try { names = new Set(fs.readdirSync(path.join(root, ...folder.split('/'))).map((n) => n.normalize('NFC').toLowerCase())); } catch (_) { names = new Set(); }
      listings.set(folder, names);
    }
    return names.has(path.posix.basename(rel).normalize('NFC').toLowerCase());
  };
  const exists = (rel) => {
    let v = fileCache.get(rel);
    if (v === undefined) {
      v = listed(rel) && isFile(path.join(root, ...rel.split('/')));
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
  // the `paths` pattern a non-relative specifier matches: an exact key beats every pattern; among patterns the longest text before the
  // `*` wins (UI-LNK-22)
  // the same look-up for a reader of the same tree, so it asks the file system once
  resolve.isFile = exists;
  const bestPattern = (spec) => {
    let best = null;
    for (const e of tsconfig.patterns) {
      const hit = e.exact
        ? spec === e.prefix
        : spec.length >= e.prefix.length + e.suffix.length && spec.startsWith(e.prefix) && spec.endsWith(e.suffix);
      if (hit && (best === null || (e.exact && !best.exact) || (e.exact === best.exact && !e.exact && e.prefix.length > best.prefix.length))) best = e;
    }
    return best;
  };
  function resolve(fromFile, spec) {
    if (spec.startsWith('./') || spec.startsWith('../')) {
      return resolveBase(path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec)));
    }
    if (spec.startsWith('/')) return null; // an absolute path is no mapped specifier
    // a non-relative specifier: a longest-prefix `paths` pattern, else baseUrl, else not an edge
    const best = bestPattern(spec);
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
  }
  // A bare specifier that names a package of the project itself, one whose manifest is in the repository and not under node_modules, is followed
  // into that package's source like a relative import (UI-BRD-64): {kind: 'file', file}, {kind: 'unresolvable'} when the package is the project's
  // and no source file of it can be found, {kind: 'external'} for every other package name.
  let scan = null;
  const project = () => (scan === null ? (scan = scanProject(root)) : scan);
  // every parsed manifest of the project, from the one scan of the tree that the workspace packages come from
  resolve.manifests = () => project().manifests;
  resolve.workspace = (spec) => {
    const m = /^(@[^/]+\/[^/]+|[^@/][^/]*)(\/.+)?$/.exec(spec);
    if (m === null) return { kind: 'external' };
    const pkg = project().packages.get(m[1]);
    if (pkg === undefined) return { kind: 'external' };
    const at = (rel) => resolveBase(path.posix.normalize(pkg.dir === '' ? rel : `${pkg.dir}/${rel}`));
    const candidates = m[2] ? [m[2].slice(1)] : [...['source', 'module', 'main', 'types', 'typings'].map((k) => pkg.json[k]).filter((v) => typeof v === 'string'), 'src/index', 'index'];
    for (const c of candidates) {
      const r = at(slashes(c).replace(/^\.\//, ''));
      if (r !== null) return { kind: 'file', file: r };
    }
    return { kind: 'unresolvable' };
  };
  // A specifier that is meant for a file of the project and finds none: a relative one, or one that a `paths` pattern claims. A package
  // name no pattern claims is no such specifier (it is somebody else's code), and neither is an absolute path.
  resolve.unresolvable = (fromFile, spec) => {
    if (resolve(fromFile, spec) !== null) return false;
    if (spec.startsWith('./') || spec.startsWith('../')) return true;
    return !spec.startsWith('/') && bestPattern(spec) !== null;
  };
  return resolve;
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
    // The import closure of a file (the board's incremental lookup, UI-BRD-64): the file itself and every file reached from it by imports,
    // transitively, a file that declares a component included, with the specifiers of the walk that the resolver says were meant for a file
    // of the project and found none. The same specifiers and the same resolver as the walks above: no second parser.
    graph.importClosure = (file) => {
      const closure = new Set([file]);
      const unresolved = [];
      const queue = [file];
      while (queue.length > 0) {
        const from = queue.shift();
        let text = texts.get(from);
        if (text === undefined) {
          try { text = fs.readFileSync(path.join(root, ...from.split('/')), 'utf8'); } catch (_) { text = ''; }
        }
        for (const load of nonLiteralLoads(text)) unresolved.push(`${from}: ${load}`);
        for (const spec of specifiersOf(text)) {
          let t = resolve(from, spec);
          if (t === null) {
            if (typeof resolve.unresolvable === 'function' && resolve.unresolvable(from, spec)) {
              unresolved.push(`${from}: ${spec}`);
            } else if (typeof resolve.workspace === 'function') {
              const w = resolve.workspace(spec);
              if (w.kind === 'unresolvable') unresolved.push(`${from}: ${spec} (a package of the project with no source file to follow)`);
              else if (w.kind === 'file') t = w.file;
            }
          }
          if (t !== null && !closure.has(t)) {
            closure.add(t);
            queue.push(t);
          }
        }
      }
      return { files: closure, unresolved };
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
  return { cfg, palette: loadPalette(root) };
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

// UI-LNK-33, UI-LNK-34: the sample files and the baseline left for a state with `noVisual`, in the element's own folder.
function noVisualLeftovers(root, el) {
  const out = [];
  const hidden = el.states.filter((s) => s.noVisual).map((s) => s.name);
  if (hidden.length === 0) return out;
  const samples = `${el.dir}/design/samples`;
  let files = [];
  try { files = fs.readdirSync(path.join(root, ...samples.split('/'))); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; }
  for (const state of hidden) {
    for (const file of files) {
      if (file.split('.')[0] === state && isFile(path.join(root, ...samples.split('/'), file))) out.push(`NO-VISUAL-SAMPLE ${samples}/${file} ${el.id} ${state}`);
    }
    const baseline = `${el.dir}/design/baselines/${state}.png`;
    if (isFile(path.join(root, ...baseline.split('/')))) out.push(`NO-VISUAL-BASELINE ${baseline} ${el.id} ${state}`);
  }
  return out;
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
  for (const el of palette.elements.values()) findings.push(...noVisualLeftovers(root, el));
  // Two identical declarations in one file would print the same line twice; one line says it all.
  const failed = findings.length > 0;
  const lines = [...new Set([...findings, ...debts])].sort(cmp);
  if (lines.length > 0) process.stdout.write(lines.join('\n') + '\n');
  if (failed) return 1;
  process.stdout.write(`ui-linkage: OK (${palette.elements.size} elements, ${components.size} components)\n`);
  return 0;
}

// Returns {malformed: [lines]} when a passport is malformed, else {cfg, map, tsconfig, graph, entries}, with
// `entries` the entities of the discovery. Shared with ui-affected.cjs so the selection script reads exactly
// the map `map` prints, the roots from the same config and the same entities.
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
      extends: el.extends === null ? null : el.extends.base, states: el.states.map((s) => (s.noVisual ? { name: s.name, noVisual: true } : { name: s.name, sample: s.sample })), styles: el.styles,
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
  return { cfg, tsconfig, graph, entries: palette.entries, map: { components: comps, elements, version: 1 } };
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
  // UI-ROOT-5: the project root of every command is the application root, whichever directory the command starts in.
  root = uiRoot.appRootOf(root);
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

// Run as a script; required by ui-estimate.cjs, which reuses the palette reader instead of reading the
// passports a second time (one palette format, one reader), and by ui-affected.cjs for buildMap.
if (require.main === module) main();

// The palette of a project: {elements: Map id -> element (id, level, version, path, states, events, textSlots,
// styles, ownStates, derived, ...), malformed: [{path, reason}], badIds, entries}. Throws UsageError for a bad
// root, a bad linkage config or a directory of the old layout (UI-ENT-6).
function readPalette(root) {
  return loadConfigAndPalette(root).palette;
}

module.exports = {
  readPalette, malformedLines, cmp, UsageError, resolveDraft: entities.resolveDraft,
  buildMap, load, scanProject, tsconfigFamily, loadConfig, loadTsconfig, loadComponents, makeResolver, normalizeRel,
  specifiersOf, nonLiteralLoads, quoteEnds,
};
