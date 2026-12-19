// ui-composition.cjs — the one module that reads the templates of the UI entities (the shared `stack/ui` layer).
// Not a command: it is required, never run, like ui-entities.cjs. Node core only; reads the working tree, writes nothing.
//
// Owns: what an entity is built from. For each entity of the discovery it reads the files of the entity folder
// outside `design/` with the adapter that the files call for and returns the other entities the template uses, the
// places where a layout stands for a screen, the elements that are neither, and what could not be read (the
// UI-SCK-1 to UI-SCK-6 and UI-SCK-18 facts), and the same record per component file below a `_support/` folder, which
// is no entity (UI-SCK-32). Two adapters, one per platform, and a root may hold entities of both:
//   * Angular: the `.ts` component files of the folder, their inline `template` and their `templateUrl` file;
//   * React Native: the JSX of the `.tsx` and `.jsx` files, read by a text scan (no TypeScript parser), a use being
//     found by the import of its name.
// A tool that needs "built from" or "used in" (the structure checks, the board generator) calls this module and never
// parses a template itself.
//
// Deliberately NOT here: any verdict. Whether a use is allowed, whether a passport matches its template, whether an
// entity has code: those are the structure checks (ui-structure.cjs). No stylesheet is read, no path rule is applied.
//
// API
//   compose(root)  -> {entities, problems, support}. `problems` are those of the entity discovery (UI-ENT-4); `entities` has
//                     one entry {entity, composition} per entity of the discovery, sorted by `entity.path` in byte
//                     order. `entity` is the discovery entry of UI-ENT-3 as it is; `composition` has four lists, each
//                     sorted:
//                       uses       [{path, level, id, file, line}]  one per other entity the template uses
//                                  (`id` is null for a screen and a layout), at the first line of its use
//                       slots      [{file, line}]                    where a layout stands for a screen
//                       foreign    [{name, file, line}]              an element that is no use, container or slot
//                       unreadable [{file, line, reason}]            a template or file the adapter cannot read
//                     `support` (UI-SCK-32) has one entry {file, composition} per component file at any depth below a
//                     `_support/` folder of a group (`src/ui/base/<group>/`) or a domain (`src/ui/blocks/<domain>/`), sorted
//                     by `file`: the same record, for the templates of that file alone, read by the same two adapters. The
//                     folder is no entity, so a tag or an import of another `_support/` component is foreign.
//                     The two are never merged: the passport's `slots` of a layout are `entity.data.slots`, the places
//                     in the template are `composition.slots`. Throws the OldLayoutError of the discovery (UI-ENT-6) and, for a
//                     tsconfig that cannot be read, the UsageError of the linkage reader.
//   CONTAINERS     -> {angular: [tags], reactNative: [names]}: the one list of layout containers per platform
//                     (UI-SCK-6); the React Native fragment is not in it, it is a separate rule of the adapter.
//
// Each adapter keeps what the platform lint decides in one place, marked "RECOGNITION" below: the container lists, the
// selector rule of Angular and the import rule of React Native. A change of the platform lint's rule is a change there.

'use strict';

const fs = require('fs');
const path = require('path');
const entities = require('./ui-entities.cjs');
const linkage = require('./ui-linkage.cjs');

const { cmp, isFile } = entities;

// ---------------------------------------------------------------------------
// RECOGNITION, Angular (UI-SCK-4, UI-SCK-6; the rules of UI-ANG-61 and UI-ANG-66)
// ---------------------------------------------------------------------------

const ANGULAR_CONTAINERS = ['div', 'section', 'main', 'nav', 'header', 'footer', 'aside', 'article', 'ul', 'ol', 'li', 'ng-container', 'ng-template'];
const ANGULAR_SLOT = 'router-outlet';
// A selector counts when it is a single hyphenated element name; an attribute selector or a list makes no tag a use.
const ANGULAR_SELECTOR_RE = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+$/;

// 'container' | 'slot' | 'use' (with the entity path) | 'foreign' for one tag of an Angular template.
function classifyAngularTag(name, selectors, ownPath) {
  if (ANGULAR_CONTAINERS.includes(name.toLowerCase())) return { kind: 'container' };
  if (name === ANGULAR_SLOT) return { kind: 'slot' };
  const owner = selectors.get(name);
  if (owner !== undefined && owner !== ownPath) return { kind: 'use', path: owner };
  return { kind: 'foreign' };
}

// ---------------------------------------------------------------------------
// RECOGNITION, React Native (UI-SCK-5, UI-SCK-6, UI-SCK-18; the rules of UI-RN-57 and UI-RN-61)
// ---------------------------------------------------------------------------

const RN_CONTAINERS = ['View', 'ScrollView', 'SafeAreaView', 'KeyboardAvoidingView', 'FlatList', 'SectionList'];
// SafeAreaView is also the export of the safe-area package, which most projects use instead of the react-native one.
const RN_CONTAINER_SOURCES = ['react-native', 'react-native-safe-area-context'];

// 'nothing' | 'use' (with the entity path) | 'foreign' for one JSX element. `name` is '' for `<>`; `bindings` maps a
// local name to {source, imported}; `resolveEntity(source, imported)` is the path of the entity the import reaches.
function classifyRnElement(name, bindings, resolveEntity, ownPath) {
  if (name === '') return { kind: 'nothing' };
  const simple = /^[A-Za-z_$][\w$]*$/.test(name);
  if (name === 'React.Fragment') {
    const react = bindings.get('React');
    return react === undefined || react.source === 'react' ? { kind: 'nothing' } : { kind: 'foreign' };
  }
  if (!simple) return { kind: 'foreign' }; // a member element (Animated.View), a namespaced one
  const b = bindings.get(name);
  if (b === undefined) return { kind: 'foreign' };
  if (b.source === 'react' && b.imported === 'Fragment') return { kind: 'nothing' };
  if (RN_CONTAINER_SOURCES.includes(b.source) && RN_CONTAINERS.includes(b.imported)) return { kind: 'nothing' };
  const owner = resolveEntity(b.source, b.imported);
  if (owner !== null && owner !== ownPath) return { kind: 'use', path: owner };
  return { kind: 'foreign' };
}

const CONTAINERS = { angular: ANGULAR_CONTAINERS.slice(), reactNative: RN_CONTAINERS.slice() };

// ---------------------------------------------------------------------------
// Files of an entity folder
// ---------------------------------------------------------------------------

// The files of the entity folder outside its own `design/` subfolder, root-relative, in byte order. `skipDesign` false
// reads that subfolder too: the exclusion is that of an entity folder, not of a `_support/` folder (UI-SCK-32).
function entityFiles(root, folder, skipDesign = true) {
  const out = [];
  const visit = (rel) => {
    let list;
    try { list = fs.readdirSync(path.join(root, ...rel.split('/')), { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || (skipDesign && rel === folder && e.name === 'design')) continue;
        visit(child);
      } else if (e.isFile()) out.push(child);
    }
  };
  visit(folder);
  return out.sort(cmp);
}

const TEST_OR_STORY_RE = /\.(?:spec|test|stories)\./;
const isAngularFile = (f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && !/\.(?:spec|stories)\.ts$/.test(f);
const isRnFile = (f) => /\.(?:tsx|jsx)$/.test(f) && !TEST_OR_STORY_RE.test(path.posix.basename(f));

function readText(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8').replace(/^﻿/, '');
}

// 1-based line of an offset, by a table of the line starts of one text.
function lineTable(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

// ---------------------------------------------------------------------------
// A small lexer for strings, comments and templates (shared by both adapters)
// ---------------------------------------------------------------------------

// Each skip function returns the index after the construct, or -1 when it is not terminated.
function skipBlockComment(t, i) {
  const e = t.indexOf('*/', i + 2);
  return e < 0 ? -1 : e + 2;
}

function skipQuoted(t, i) {
  const q = t[i];
  let j = i + 1;
  while (j < t.length) {
    const c = t[j];
    if (c === '\\') { j += 2; continue; }
    if (c === q) return j + 1;
    if (c === '\n') return -1;
    j++;
  }
  return -1;
}

// The code of a `${...}` substitution or of a braced expression, up to its unmatched `}` (its index), or -1.
function skipBraced(t, i) {
  let depth = 0;
  let j = i;
  while (j < t.length) {
    const c = t[j];
    if (c === '/' && t[j + 1] === '/') { const e = t.indexOf('\n', j); j = e < 0 ? t.length : e; continue; }
    if (c === '/' && t[j + 1] === '*') { j = skipBlockComment(t, j); if (j < 0) return -1; continue; }
    if (c === '\'' || c === '"') { j = skipQuoted(t, j); if (j < 0) return -1; continue; }
    if (c === '`') { j = skipTemplate(t, j); if (j < 0) return -1; continue; }
    if (c === '{') depth++;
    else if (c === '}') { if (depth === 0) return j; depth--; }
    j++;
  }
  return -1;
}

function skipTemplate(t, i) {
  let j = i + 1;
  while (j < t.length) {
    const c = t[j];
    if (c === '\\') { j += 2; continue; }
    if (c === '`') return j + 1;
    if (c === '$' && t[j + 1] === '{') {
      const e = skipBraced(t, j + 2);
      if (e < 0) return -1;
      j = e + 1;
      continue;
    }
    j++;
  }
  return -1;
}

// The text with every comment replaced by spaces (newlines kept), so an offset keeps its line. With `blankStrings`
// the content of a string or a template is blanked too. An unterminated construct is blanked to the end: the
// Angular adapter is lenient, the compiler reports it.
function maskTs(text, blankStrings) {
  const out = text.split('');
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '; };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      const e = text.indexOf('\n', i);
      const end = e < 0 ? text.length : e;
      blank(i, end);
      i = end;
    } else if (c === '/' && text[i + 1] === '*') {
      const e = skipBlockComment(text, i);
      const end = e < 0 ? text.length : e;
      blank(i, end);
      i = end;
    } else if (c === '\'' || c === '"') {
      const e = skipQuoted(text, i);
      const end = e < 0 ? Math.max(text.indexOf('\n', i), i + 1) : e;
      if (blankStrings) blank(i + 1, e < 0 ? end : e - 1);
      i = end < 0 ? text.length : end;
    } else if (c === '`') {
      const e = skipTemplate(text, i);
      const end = e < 0 ? text.length : e;
      if (blankStrings) blank(i + 1, e < 0 ? end : e - 1);
      i = end;
    } else i++;
  }
  return out.join('');
}

// ---------------------------------------------------------------------------
// Angular adapter (UI-SCK-3, UI-SCK-4)
// ---------------------------------------------------------------------------

const skipSpace = (t, i) => { let j = i; while (j < t.length && /\s/.test(t[j])) j++; return j; };

// The end of the value that starts at `i` in an object literal: the index of its `,` or of the `}` that closes the object.
function skipValue(t, i) {
  let depth = 0;
  let j = i;
  while (j < t.length) {
    const c = t[j];
    if (c === '\'' || c === '"') { const e = skipQuoted(t, j); j = e < 0 ? t.length : e; continue; }
    if (c === '`') { const e = skipTemplate(t, j); j = e < 0 ? t.length : e; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) return j; depth--; }
    else if (c === ',' && depth === 0) return j;
    j++;
  }
  return t.length;
}

// The properties of the `@Component(` argument that opens at `open` (the index of its `(`), read from the
// comment-masked text: {props: Map key -> {start, end, line}, objectLine} or {notObject: true}.
function componentProps(t, open, lineOf) {
  let i = skipSpace(t, open + 1);
  if (t[i] !== '{') return { notObject: true, line: lineOf(open) };
  i++;
  const props = new Map();
  while (i < t.length) {
    i = skipSpace(t, i);
    while (t[i] === ',') i = skipSpace(t, i + 1);
    if (i >= t.length || t[i] === '}') break;
    if (t.startsWith('...', i)) { i = skipValue(t, i); continue; }
    const keyStart = i;
    let key;
    if (t[i] === '\'' || t[i] === '"') {
      const e = skipQuoted(t, i);
      if (e < 0) break;
      key = t.slice(i + 1, e - 1);
      i = e;
    } else {
      const m = /^[\w$]+/.exec(t.slice(i, i + 80));
      if (m === null) { i = skipValue(t, i); continue; }
      key = m[0];
      i += key.length;
    }
    i = skipSpace(t, i);
    if (t[i] !== ':') {
      // a shorthand `template,` or a method: not a literal
      const end = skipValue(t, i);
      props.set(key, { start: keyStart, end, line: lineOf(keyStart), shorthand: true });
      i = end;
      continue;
    }
    i = skipSpace(t, i + 1);
    const end = skipValue(t, i);
    props.set(key, { start: i, end, line: lineOf(keyStart) });
    i = end;
  }
  return { props };
}

// The string literal of a property value: {text, offset} (the offset of its content in the file) or null.
function stringLiteral(t, prop) {
  if (prop.shorthand) return null;
  const end = prop.start + t.slice(prop.start, prop.end).trimEnd().length;
  const q = t[prop.start];
  let e;
  if (q === '\'' || q === '"') e = skipQuoted(t, prop.start);
  else if (q === '`') e = skipTemplate(t, prop.start);
  else return null;
  if (e !== end) return null;
  const text = t.slice(prop.start + 1, end - 1);
  if (q === '`' && text.includes('${')) return null;
  return { text, offset: prop.start + 1 };
}

// The components of one `.ts` file: [{selector, template, templateUrl, unreadable: [{line, reason}]}].
function angularComponents(raw) {
  const lineOf = lineTable(raw);
  const noComments = maskTs(raw, false);
  const noStrings = maskTs(raw, true);
  const comps = [];
  const re = /@Component\s*\(/g;
  let m;
  while ((m = re.exec(noStrings)) !== null) {
    const open = m.index + m[0].length - 1;
    const c = { selector: null, template: null, templateUrl: null, unreadable: [], lineOf };
    comps.push(c);
    const r = componentProps(noComments, open, lineOf);
    if (r.notObject) { c.unreadable.push({ line: r.line, reason: 'the argument of @Component is not an object literal' }); continue; }
    const sel = r.props.get('selector');
    if (sel !== undefined) {
      const lit = stringLiteral(noComments, sel);
      if (lit !== null && ANGULAR_SELECTOR_RE.test(lit.text.trim())) c.selector = lit.text.trim();
    }
    for (const key of ['template', 'templateUrl']) {
      const p = r.props.get(key);
      if (p === undefined) continue;
      const lit = stringLiteral(noComments, p);
      if (lit === null) c.unreadable.push({ line: p.line, reason: `${key} is not a string literal` });
      else c[key] = { text: lit.text, offset: lit.offset, line: p.line };
    }
  }
  return comps;
}

// The elements of an Angular template text: [{name, offset}] for each opening or self-closing tag. Text, comments,
// interpolation, attribute values and the control flow are not elements (UI-SCK-3).
function angularElements(t) {
  const out = [];
  const CONTROL_RE = /^@(if|else|for|switch|case|default|defer|placeholder|loading|error|empty|let)\b/;
  let i = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === '{' && t[i + 1] === '{') {
      const e = t.indexOf('}}', i + 2);
      if (e < 0) break;
      i = e + 2;
    } else if (c === '@') {
      const m = CONTROL_RE.exec(t.slice(i, i + 16));
      if (m === null) { i++; continue; }
      i += m[0].length;
      if (m[1] === 'let') {
        // the declaration ends at the first `;` outside a string
        while (i < t.length && t[i] !== ';') {
          if (t[i] === '\'' || t[i] === '"') { const e = skipQuoted(t, i); i = e < 0 ? t.length : e; } else i++;
        }
        continue;
      }
      let j = skipSpace(t, i);
      if (m[1] === 'else' && /^if\b/.test(t.slice(j, j + 3))) j = skipSpace(t, j + 2);
      if (t[j] === '(') {
        let depth = 0;
        for (; j < t.length; j++) {
          const d = t[j];
          if (d === '\'' || d === '"') { const e = skipQuoted(t, j); j = (e < 0 ? t.length : e) - 1; } else if (d === '(') depth++;
          else if (d === ')' && --depth === 0) { j++; break; }
        }
        i = j;
      }
    } else if (c === '<') {
      if (t.startsWith('<!--', i)) {
        const e = t.indexOf('-->', i + 4);
        i = e < 0 ? t.length : e + 3;
        continue;
      }
      const next = t[i + 1];
      if (next === '/' || next === '!') {
        const e = t.indexOf('>', i);
        i = e < 0 ? t.length : e + 1;
        continue;
      }
      if (!/[A-Za-z]/.test(next || '')) { i++; continue; }
      const m = /^[^\s/>]+/.exec(t.slice(i + 1, i + 120));
      out.push({ name: m[0], offset: i });
      // to the end of the tag: an attribute value may hold a `>`
      let j = i + 1 + m[0].length;
      while (j < t.length && t[j] !== '>') {
        if (t[j] === '"' || t[j] === '\'') { const e = t.indexOf(t[j], j + 1); j = e < 0 ? t.length : e + 1; } else j++;
      }
      i = j + 1;
      // the body of these is raw text, never markup
      const lower = m[0].toLowerCase();
      if (lower === 'style' || lower === 'script') {
        const e = t.toLowerCase().indexOf(`</${lower}`, i);
        i = e < 0 ? t.length : e;
      }
    } else i++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// React Native adapter (UI-SCK-5, UI-SCK-18)
// ---------------------------------------------------------------------------

// The index after the type-argument list that opens at `i` (a `<`), or -1 when it does not close. Nested lists, the
// `>` of an arrow type `() => void` and string literal types are skipped, so none of them ends the list early.
function skipTypeArguments(t, i) {
  let depth = 0;
  for (let j = i; j < t.length; j++) {
    const c = t[j];
    if (c === '\'' || c === '"') { const e = skipQuoted(t, j); if (e < 0) return -1; j = e - 1; } else if (c === '<') depth++;
    else if (c === '>' && t[j - 1] !== '=') { if (--depth === 0) return j + 1; }
  }
  return -1;
}

class ScanError extends Error {
  constructor(reason, line) { super(reason); this.reason = reason; this.line = line; }
}

const EXPR_START_CHARS = '(,=:?!&|{;[>~^+-*%<';
const EXPR_START_WORDS = new Set(['return', 'case', 'default', 'else', 'yield', 'await', 'typeof', 'void', 'in', 'of', 'delete', 'throw']);

// True when the last significant token leaves the next `<` or `/` where an expression begins, so `<` opens an
// element (and `/` a regular expression); after a name, a number, `)` or `]` it is a comparison or a type argument.
function exprStart(prev, prevWord) {
  if (prev === '') return true;
  if (prevWord !== '') return EXPR_START_WORDS.has(prevWord);
  return EXPR_START_CHARS.includes(prev);
}

// Scans JSX, skipping comments, strings and templates. Returns [{name, line}] for each opening or self-closing
// element (`name` is '' for a fragment) or throws ScanError for a scan that cannot end.
function scanJsx(text) {
  const lineOf = lineTable(text);
  const elements = [];
  const s = { t: text, i: 0 };

  // JavaScript code up to the unmatched `}` when `nested` (s.i is left on it), or to the end of the file.
  const code = (nested) => {
    const t = s.t;
    let depth = 0;
    let prev = '';
    let prevWord = '';
    while (s.i < t.length) {
      const c = t[s.i];
      if (/\s/.test(c)) { s.i++; continue; }
      if (c === '/' && t[s.i + 1] === '/') { const e = t.indexOf('\n', s.i); s.i = e < 0 ? t.length : e; continue; }
      if (c === '/' && t[s.i + 1] === '*') {
        const e = skipBlockComment(t, s.i);
        if (e < 0) throw new ScanError('unterminated comment', lineOf(s.i));
        s.i = e;
        continue;
      }
      if (c === '\'' || c === '"') {
        const e = skipQuoted(t, s.i);
        if (e < 0) throw new ScanError('unterminated string', lineOf(s.i));
        s.i = e; prev = '"'; prevWord = '';
        continue;
      }
      if (c === '`') {
        const e = skipTemplate(t, s.i);
        if (e < 0) throw new ScanError('unterminated template', lineOf(s.i));
        s.i = e; prev = '`'; prevWord = '';
        continue;
      }
      if (c === '{') { depth++; s.i++; prev = c; prevWord = ''; continue; }
      if (c === '}') {
        if (depth === 0 && nested) return;
        depth--; s.i++; prev = c; prevWord = '';
        continue;
      }
      if (c === '/' && exprStart(prev, prevWord)) {
        // a regular expression literal, which may hold a quote
        let j = s.i + 1;
        let inClass = false;
        while (j < t.length && t[j] !== '\n') {
          if (t[j] === '\\') { j += 2; continue; }
          if (t[j] === '[') inClass = true;
          else if (t[j] === ']') inClass = false;
          else if (t[j] === '/' && !inClass) break;
          j++;
        }
        if (t[j] === '/') { s.i = j + 1; prev = '"'; prevWord = ''; continue; }
      }
      if (c === '<' && exprStart(prev, prevWord) && /[A-Za-z_$>]/.test(t[s.i + 1] || '')) {
        if (element()) { prev = ')'; prevWord = ''; continue; }
      }
      const w = /^[\w$]+/.exec(t.slice(s.i, s.i + 80));
      if (w !== null) { s.i += w[0].length; prev = w[0][w[0].length - 1]; prevWord = w[0]; continue; }
      prev = c; prevWord = ''; s.i++;
    }
    if (nested) throw new ScanError('unterminated expression', lineOf(t.length));
  };

  // After the `{` of an expression container or a spread: its code and the closing `}`.
  const container = () => { s.i++; code(true); s.i++; };

  const skipTagSpace = (j) => {
    let k = j;
    for (;;) {
      while (k < s.t.length && /\s/.test(s.t[k])) k++;
      if (s.t[k] === '/' && s.t[k + 1] === '*') {
        const e = skipBlockComment(s.t, k);
        if (e < 0) throw new ScanError('unterminated comment', lineOf(k));
        k = e;
      } else if (s.t[k] === '/' && s.t[k + 1] === '/') {
        const e = s.t.indexOf('\n', k);
        k = e < 0 ? s.t.length : e;
      } else return k;
    }
  };

  // One element at `<`, with its children. False, with nothing recorded and s.i unchanged, when what follows is not
  // an element after all (a type argument list, a comparison).
  const element = () => {
    const t = s.t;
    const start = s.i;
    const mark = elements.length;
    const fail = () => { s.i = start; elements.length = mark; return false; };
    const line = lineOf(start);
    if (t[start + 1] === '>') {
      elements.push({ name: '', line });
      s.i = start + 2;
      children(line);
      return true;
    }
    const nameRe = /[A-Za-z_$][\w$-]*(?:[.:][A-Za-z_$][\w$-]*)*/y;
    nameRe.lastIndex = start + 1;
    const nm = nameRe.exec(t);
    if (nm === null) return fail();
    // `<T extends X>(x) => x` and `<T,>(x) => x` are generic arrow functions, which a .tsx file needs the
    // `extends` or the comma for: no JSX attribute list starts with the word `extends` and a type constraint.
    if (/^\s+extends\s+[^\s=/>]/.test(t.slice(start + 1 + nm[0].length, start + 1 + nm[0].length + 40))) return fail();
    elements.push({ name: nm[0], line });
    let j = start + 1 + nm[0].length;
    // `<LoginForm<string> a={1} />`: the type arguments of a generic element are skipped, the element is still one
    if (t[skipTagSpace(j)] === '<') {
      const e = skipTypeArguments(t, skipTagSpace(j));
      if (e < 0) return fail();
      j = e;
    }
    for (;;) {
      j = skipTagSpace(j);
      const c = t[j];
      if (c === undefined) return fail();
      if (c === '/' && t[j + 1] === '>') { s.i = j + 2; return true; }
      if (c === '>') { s.i = j + 1; children(line); return true; }
      if (c === '{') { s.i = j; container(); j = s.i; continue; }
      const attr = /[A-Za-z_$][\w$-]*(?::[A-Za-z_$][\w$-]*)?/y;
      attr.lastIndex = j;
      const am = attr.exec(t);
      if (am === null) return fail();
      j = skipTagSpace(j + am[0].length);
      if (t[j] !== '=') continue;
      j = skipTagSpace(j + 1);
      const v = t[j];
      if (v === '"' || v === '\'') {
        const e = t.indexOf(v, j + 1);
        if (e < 0) throw new ScanError('unterminated string', lineOf(j));
        j = e + 1;
      } else if (v === '{') { s.i = j; container(); j = s.i; } else if (v === '<') {
        s.i = j;
        if (!element()) return fail();
        j = s.i;
      } else return fail();
    }
  };

  // The children of an element whose opening tag ended, up to its closing tag.
  const children = (openLine) => {
    const t = s.t;
    while (s.i < t.length) {
      const c = t[s.i];
      if (c === '<') {
        if (t[s.i + 1] === '/') {
          const e = t.indexOf('>', s.i);
          if (e < 0) break;
          s.i = e + 1;
          return;
        }
        if (!element()) throw new ScanError('malformed JSX element', lineOf(s.i));
      } else if (c === '{') container();
      else s.i++; // text: quotes and apostrophes in it are no strings
    }
    throw new ScanError('unterminated JSX element', openLine);
  };

  code(false);
  return elements;
}

// The value imports of a file as a map of the local name to {source, imported} (`imported` is the exported name,
// 'default' or '*'), read at the line starts, which keeps a commented-out line out.
function importBindings(text) {
  const map = new Map();
  const re = /^[ \t]*import\s+(type\s+)?([^;'"]*?)\s*from\s*(['"])([^'"\n]+)\3/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[1] !== undefined) continue; // `import type`
    const source = m[4];
    let clause = m[2].trim();
    const named = /\{([^}]*)\}/.exec(clause);
    if (named !== null) {
      for (const part of named[1].split(',')) {
        const p = part.trim();
        if (p === '' || /^type\s/.test(p)) continue;
        const as = /^([\w$]+)\s+as\s+([\w$]+)$/.exec(p);
        if (as !== null) map.set(as[2], { source, imported: as[1] });
        else if (/^[\w$]+$/.test(p)) map.set(p, { source, imported: p });
      }
      clause = clause.replace(named[0], '').trim();
    }
    const ns = /\*\s*as\s+([\w$]+)/.exec(clause);
    if (ns !== null) { map.set(ns[1], { source, imported: '*' }); clause = clause.replace(ns[0], '').trim(); }
    const def = /^([A-Za-z_$][\w$]*)\s*,?$/.exec(clause);
    if (def !== null) map.set(def[1], { source, imported: 'default' });
  }
  return map;
}

// The `export ... from` statements of a file: {star: true, source} for `export *`, {exported, imported, source} for
// each name of `export { a as b }`.
function reExports(text) {
  const out = [];
  const re = /^[ \t]*export\s+(type\s+)?(\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*(['"])([^'"\n]+)\3/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[1] !== undefined) continue;
    const source = m[4];
    if (m[2][0] === '*') {
      if (/\bas\b/.test(m[2])) continue; // a namespace export names a member, never an element
      out.push({ star: true, source });
      continue;
    }
    for (const part of m[2].slice(1, -1).split(',')) {
      const p = part.trim();
      if (p === '' || /^type\s/.test(p)) continue;
      const as = /^([\w$]+)\s+as\s+([\w$]+)$/.exec(p);
      if (as !== null) out.push({ imported: as[1], exported: as[2], source });
      else if (/^[\w$]+$/.test(p)) out.push({ imported: p, exported: p, source });
    }
  }
  return out;
}

// True when the text exports the name by a declaration or an export list. `export *` never carries a default.
function declaresExport(text, name) {
  if (text === null || name === 'default' || name === '*') return false;
  const n = name.replace(/\$/g, '\\$');
  return new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function\\*?|class|const|let|var|enum)\\s+${n}\\b`).test(text)
    || new RegExp(`\\bexport\\s*\\{[^}]*\\b${n}\\b[^}]*\\}`).test(text);
}

// The `_support` folders that lie directly in a group folder `src/ui/base/<group>/` or a domain folder
// `src/ui/blocks/<domain>/` (UI-ENT-2), root-relative, in byte order.
function supportFolders(root) {
  const out = [];
  for (const top of ['src/ui/base', 'src/ui/blocks']) {
    let list;
    try { list = fs.readdirSync(path.join(root, ...top.split('/')), { withFileTypes: true }); } catch (_) { continue; }
    for (const e of list) {
      if (!e.isDirectory() || e.name === 'node_modules') continue;
      const folder = `${top}/${e.name}/_support`;
      if (entities.isDirectory(path.join(root, ...folder.split('/')))) out.push(folder);
    }
  }
  return out.sort(cmp);
}

// ---------------------------------------------------------------------------
// compose
// ---------------------------------------------------------------------------

function compose(root) {
  const { entries, problems } = entities.discover(root);
  const filesOf = new Map(entries.map((e) => [e.path, entityFiles(root, e.path)]));

  // Angular selectors of every entity folder, first path in byte order wins (UI-SCK-4)
  const compsOf = new Map();
  const selectors = new Map();
  for (const e of entries) {
    const comps = [];
    for (const f of filesOf.get(e.path).filter(isAngularFile)) {
      let raw;
      try { raw = readText(root, f); } catch (_) { continue; }
      if (!raw.includes('@Component')) continue;
      for (const c of angularComponents(raw)) comps.push({ file: f, ...c });
    }
    compsOf.set(e.path, comps);
    for (const c of comps) if (c.selector !== null && !selectors.has(c.selector)) selectors.set(c.selector, e.path);
  }

  const byPath = new Map(entries.map((e) => [e.path, e]));
  const folders = entries.map((e) => e.path).sort((a, b) => b.length - a.length);
  const entityOfFile = (file) => folders.find((p) => file.startsWith(`${p}/`)) || null;

  let resolver = null;
  const resolve = (from, spec) => {
    if (resolver === null) resolver = linkage.makeResolver(root, linkage.loadTsconfig(root, { tsconfig: null }));
    return resolver(from, spec);
  };
  const textCache = new Map();
  const textOf = (file) => {
    if (!textCache.has(file)) {
      let v = null;
      try { v = readText(root, file); } catch (_) { v = null; }
      textCache.set(file, v);
    }
    return textCache.get(file);
  };
  // The entity an import of `imported` from `source` in `from` reaches: the one whose folder holds the resolved
  // file, else through the `export ... from` statements of that file, to the first file in an entity folder.
  // `viaStar`: the file was reached by `export * from`, which carries no name of its own, so the file must declare it.
  const reach = (from, source, imported, seen, viaStar) => {
    const file = resolve(from, source);
    if (file === null) return null;
    const own = entityOfFile(file);
    if (own !== null) return viaStar && !declaresExport(textOf(file), imported) ? null : own;
    const key = `${file}\n${imported}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const text = textOf(file);
    if (text === null) return null;
    for (const r of reExports(text)) {
      if (r.star || r.exported === imported) {
        const hit = reach(file, r.source, r.star ? imported : r.imported, seen, r.star);
        if (hit !== null) return hit;
      }
    }
    return null;
  };

  // The composition record of one set of files: the Angular components `comps` ({file, ...component}) and the React
  // Native files `rnFiles`. `ownPath` is the entity that owns them (never reported as its own use), null for a
  // `_support/` component, which no entity owns.
  const build = (ownPath, comps, rnFiles) => {
    const uses = new Map();
    const slots = [];
    const foreign = [];
    const unreadable = [];
    const noteUse = (target, file, line) => {
      const cur = uses.get(target);
      if (cur === undefined || cmp(file, cur.file) < 0 || (file === cur.file && line < cur.line)) {
        const t = byPath.get(target);
        uses.set(target, { path: target, level: t.level, id: t.id === undefined ? null : t.id, file, line });
      }
    };

    // Angular: the templates of every component of the folder
    for (const c of comps) {
      for (const u of c.unreadable) unreadable.push({ file: c.file, line: u.line, reason: u.reason });
      const templates = [];
      if (c.template !== null) templates.push({ file: c.file, text: c.template.text, base: c.template.offset, lineOf: c.lineOf });
      if (c.templateUrl !== null) {
        const rel = path.posix.normalize(path.posix.join(path.posix.dirname(c.file), c.templateUrl.text));
        // a templateUrl whose file is absent is skipped: the Angular build reports it
        if (!(rel === '..' || rel.startsWith('../')) && isFile(path.join(root, ...rel.split('/')))) {
          const raw = readText(root, rel);
          templates.push({ file: rel, text: raw, base: 0, lineOf: lineTable(raw), whole: true });
        }
      }
      for (const tpl of templates) {
        for (const el of angularElements(tpl.text)) {
          // an inline template is read from its content, so the line of an element is the line of its offset in the file
          const line = tpl.whole ? tpl.lineOf(el.offset) : tpl.lineOf(tpl.base + el.offset);
          const k = classifyAngularTag(el.name, selectors, ownPath);
          if (k.kind === 'use') noteUse(k.path, tpl.file, line);
          else if (k.kind === 'slot') slots.push({ file: tpl.file, line });
          else if (k.kind === 'foreign') foreign.push({ name: el.name, file: tpl.file, line });
        }
      }
    }

    // React Native: the JSX of the .tsx and .jsx files of the folder
    for (const f of rnFiles) {
      let raw;
      try { raw = readText(root, f); } catch (e) { unreadable.push({ file: f, line: 1, reason: `the file cannot be read: ${e.message}` }); continue; }
      let found;
      try { found = scanJsx(raw); } catch (e) {
        if (!(e instanceof ScanError)) throw e;
        unreadable.push({ file: f, line: e.line, reason: e.reason });
        continue;
      }
      if (found.length === 0) continue;
      const bindings = importBindings(raw);
      const memo = new Map();
      const entityOf = (source, imported) => {
        const key = `${source}\n${imported}`;
        if (!memo.has(key)) memo.set(key, reach(f, source, imported, new Set()));
        return memo.get(key);
      };
      for (const el of found) {
        const k = classifyRnElement(el.name, bindings, entityOf, ownPath);
        if (k.kind === 'use') noteUse(k.path, f, el.line);
        else if (k.kind === 'foreign') foreign.push({ name: el.name, file: f, line: el.line });
      }
    }

    const byFileLine = (a, b) => cmp(a.file, b.file) || a.line - b.line;
    // The record sits next to the discovery entry and is never merged into it: a layout passport's `slots` stay in
    // `entity.data.slots`, the record's `slots` are the places in the template.
    return {
      uses: [...uses.values()].sort((a, b) => cmp(a.path, b.path)),
      slots: slots.sort(byFileLine),
      foreign: foreign.sort((a, b) => byFileLine(a, b) || cmp(a.name, b.name)),
      unreadable: unreadable.sort(byFileLine),
    };
  };

  const out = entries.map((entry) => ({
    entity: entry,
    composition: build(entry.path, compsOf.get(entry.path), filesOf.get(entry.path).filter(isRnFile)),
  }));

  // UI-SCK-32: the component files below a `_support/` folder of a group or a domain, each read alone. The folder is no
  // entity (UI-ENT-2); its selectors and exports are in no entity, so a tag or an import of another `_support/`
  // component is foreign and is judged where that component is.
  const support = [];
  for (const folder of supportFolders(root)) {
    for (const f of entityFiles(root, folder, false)) {
      if (isAngularFile(f)) {
        let raw;
        // an unreadable file is an entry that says so, as for React Native: a `_support/` file is never a silent pass
        try { raw = readText(root, f); } catch (e) {
          support.push({ file: f, composition: { uses: [], slots: [], foreign: [], unreadable: [{ file: f, line: 1, reason: `the file cannot be read: ${e.message}` }] } });
          continue;
        }
        if (!raw.includes('@Component')) continue;
        const comps = angularComponents(raw).map((c) => ({ file: f, ...c }));
        if (comps.length > 0) support.push({ file: f, composition: build(null, comps, []) });
      } else if (isRnFile(f)) support.push({ file: f, composition: build(null, [], [f]) });
    }
  }
  support.sort((a, b) => cmp(a.file, b.file));

  return { entities: out, problems, support };
}

module.exports = { compose, CONTAINERS };
