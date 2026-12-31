// ui-composition.cjs — the one module that reads the templates of the UI entities (the shared `stack/ui` layer).
// Not a command: it is required, never run, like ui-entities.cjs. Node core only; reads the working tree, writes nothing.
//
// Owns: what an entity is built from: which files are handed to which platform adapter, the composition record, the
// records of the `_support/` components (UI-SCK-32) and the readers the adapters share. It names no framework.
// A tool that needs "built from" or "used in" (the structure checks, the board generator) calls this module and never
// parses a template itself.
//
// Deliberately NOT here: recognition (which element is a container, a slot, a use or foreign), which is the adapter's,
// and any verdict (ui-structure.cjs). No stylesheet is read, no path rule is applied.
//
// ADAPTER CONTRACT (UI-SCK-34 to UI-SCK-38). A layer declares `"compositionAdapter": "<path inside the layer>"` in its
// `layer.json`; the layer directories lying beside `stack/ui` are read. The module exports:
//   extensions  ['.ext', ...]: the file endings it claims. Two adapters claiming one ending, or endings of which one
//               ends with the other (`.web.tsx` and `.tsx`), are a usage error.
//   create(shared) -> {prepare(entityPath, files), read(file, ownPath)}; called once per compose() run.
//     prepare   optional. Called for every entity, before any read(), with its files that carry a claimed ending
//               (outside `design/`, root-relative, byte order): collect the names that entities declare.
//     read      one claimed file, of an entity (`ownPath` is its path) or of a `_support/` folder (`ownPath` is null).
//               Returns null when the file is no component file of the platform, else
//               {uses: [{path, file, line}], slots: [{file, line}], foreign: [{name, file, line}],
//                unreadable: [{file, line, reason}]}. `path` is an entity, never `ownPath`; lines are 1-based.
//               Order and repeated uses are free: the shared module merges, deduplicates and sorts.
//   shared      root, readText(file), isFile(file), lineTable(text) -> (offset -> line),
//               skipSpace / skipQuoted / skipTemplate(text, index), maskTs(text, blankStrings),
//               scanJsx(text) -> [{name, line}] (throws shared.ScanError {reason, line}), importBindings(text),
//               entityOfImport(fromFile, source, imported) -> entity path or null (UI-SCK-36),
//               readJsx(file, classify) -> the whole `read` of a JSX platform: null for a test or story file, else the
//                 record of the file. classify(name, bindings, entityOf) judges each element of scanJsx() (`bindings` of
//                 importBindings(), entityOf(source, imported) of entityOfImport()) and returns {kind: 'nothing' | 'slot'
//                 | 'foreign'} or {kind: 'use', path}. A file that cannot be read or scanned is `unreadable`.
// All three calls are synchronous. An exception out of them, or a result of another shape, is a usage error naming the
// layer and the file; a failed shared.readText() that the adapter lets through stays what it is.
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
//                       unreadable [{file, line, reason}]            a template or file no adapter can read
//                     `support` (UI-SCK-32) has one entry {file, composition} per component file at any depth below a
//                     `_support/` folder of a group (`src/ui/base/<group>/`) or a domain (`src/ui/blocks/<domain>/`), sorted
//                     by `file`: the same record, for the templates of that file alone. The folder is no entity, so a tag
//                     or an import of another `_support/` component is foreign.
//                     The two are never merged: the passport's `slots` of a layout are `entity.data.slots`, the places
//                     in the template are `composition.slots`. Throws the OldLayoutError of the discovery (UI-ENT-6) and a
//                     UsageError for a tsconfig that cannot be read, a broken adapter or two adapters of one ending.
//   hasAdapter()   -> whether any layer beside `stack/ui` supplies an adapter; throws the adapter UsageErrors.

'use strict';

const fs = require('fs');
const path = require('path');
const entities = require('./ui-entities.cjs');
const linkage = require('./ui-linkage.cjs');

const { UsageError, cmp, isFile } = entities;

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
// A small lexer for strings, comments and templates (shared by the adapters)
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

// The index after the regular expression literal at `i` (a `/`), or -1 when it does not close on its line.
function skipRegex(t, i) {
  let inClass = false;
  for (let j = i + 1; j < t.length && t[j] !== '\n'; j++) {
    if (t[j] === '\\') j++;
    else if (t[j] === '[') inClass = true;
    else if (t[j] === ']') inClass = false;
    else if (t[j] === '/' && !inClass) return j + 1;
  }
  return -1;
}

// The index after one word or punctuator of code at `i`. `state` says whether a value has just ended (`ended`), so that
// the next `/` is known to divide or to open a regular expression, and `<` to compare or to open an element; `member`
// says that the next word is a property name.
function codeToken(t, i, state) {
  const c = t[i];
  if (/\s/.test(c)) return i + 1;
  const w = /[\w$]+/y;
  w.lastIndex = i;
  const word = w.exec(t);
  if (word !== null) {
    state.ended = state.member || !EXPR_START_WORDS.has(word[0]); // `a.of / 2`: a property named like a keyword
    state.member = false;
    return i + word[0].length;
  }
  state.member = false;
  // `++`, `--` and `a!` leave things as they are: postfix behind a value, prefix where an expression begins
  if ((c === '+' || c === '-') && t[i + 1] === c) return i + 2;
  if (c === '!' && t[i + 1] !== '=') {
    // a `!` that starts a line is no non-null assertion
    if (t.slice(t.lastIndexOf('\n', i - 1) + 1, i).trim() === '') state.ended = false;
    return i + 1;
  }
  if (c === '.') {
    // the second and third dot of a spread name no member
    state.member = t[i - 1] !== '.';
    state.ended = state.member;
  } else {
    state.member = c === '#';
    state.ended = !EXPR_START_CHARS.includes(c);
  }
  return i + 1;
}

// A string, a template or a regular expression just ended: the next `/` divides.
const afterLiteral = (state) => { state.ended = true; state.member = false; };

// The code of a `${...}` substitution or of a braced expression, up to its unmatched `}` (its index), or -1.
function skipBraced(t, i) {
  let depth = 0;
  let j = i;
  const state = { ended: false, member: false };
  while (j < t.length) {
    const c = t[j];
    if (c === '/' && t[j + 1] === '/') { const e = t.indexOf('\n', j); j = e < 0 ? t.length : e; continue; }
    if (c === '/' && t[j + 1] === '*') { j = skipBlockComment(t, j); if (j < 0) return -1; continue; }
    if (c === '\'' || c === '"') { j = skipQuoted(t, j); if (j < 0) return -1; afterLiteral(state); continue; }
    if (c === '`') { j = skipTemplate(t, j); if (j < 0) return -1; afterLiteral(state); continue; }
    if (c === '/' && !state.ended) {
      const e = skipRegex(t, j);
      if (e >= 0) { j = e; afterLiteral(state); continue; }
    }
    if (c === '{') depth++;
    else if (c === '}') { if (depth === 0) return j; depth--; }
    j = codeToken(t, j, state);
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

// The text with every comment and the content of every regular expression literal replaced by spaces (newlines
// kept), so an offset keeps its line. With `blankStrings` the content of a string or a template is blanked too. An unterminated construct is blanked to the end: the
// markup adapter is lenient, the platform compiler reports it.
function maskTs(text, blankStrings) {
  const out = text.split('');
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '; };
  const state = { ended: false, member: false };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const regexEnd = c === '/' && text[i + 1] !== '/' && text[i + 1] !== '*' && !state.ended ? skipRegex(text, i) : -1;
    if (regexEnd >= 0) {
      blank(i + 1, regexEnd - 1);
      i = regexEnd;
      afterLiteral(state);
    } else if (c === '/' && text[i + 1] === '/') {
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
      afterLiteral(state);
    } else if (c === '`') {
      const e = skipTemplate(text, i);
      const end = e < 0 ? text.length : e;
      if (blankStrings) blank(i + 1, e < 0 ? end : e - 1);
      i = end;
      afterLiteral(state);
    } else i = codeToken(text, i, state);
  }
  return out.join('');
}

const skipSpace = (t, i) => { let j = i; while (j < t.length && /\s/.test(t[j])) j++; return j; };

// ---------------------------------------------------------------------------
// JSX scan, imports and re-exports (UI-SCK-36)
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

// The static text of an expression that is one string or template literal (of a template, without its substitutions),
// else null. `code` is what stands between the braces; comments are allowed around the literal.
function literalText(code) {
  const source = maskTs(code, false).trim();
  if (source[0] === '\'' || source[0] === '"') return skipQuoted(source, 0) === source.length ? source.slice(1, -1) : null;
  if (source[0] !== '`' || skipTemplate(source, 0) !== source.length) return null;
  let text = '';
  for (let i = 1; i < source.length - 1; i++) {
    if (source[i] === '\\') { text += source.slice(i, i + 2); i++; } else if (source[i] === '$' && source[i + 1] === '{') i = skipBraced(source, i + 2);
    else text += source[i];
  }
  return text;
}

// The characters that begin and continue a JavaScript identifier, for the names of tags, imports and exports.
const ID_START = '[\\p{ID_Start}$_]';
const ID_PART = '[\\p{ID_Continue}$\\u200C\\u200D]';
// What may follow the `<` of an element: the start of its name, or `>` of a fragment.
const TAG_OPEN_RE = new RegExp(`${ID_START}|>`, 'uy');

// Scans JSX, skipping comments, strings and templates. Returns [{name, line}] for each opening or self-closing
// element (`name` is '' for a fragment) or throws ScanError for a scan that cannot end. `watch`, when given, is
// {word, offsets, plain}: `offsets` receives the offset after each `word` that stands in code (never one of a comment,
// a string, a template, a regular expression or the text of an element); `plain` reads `<` as no element. With
// `detail` each element also carries `attrs` ([{name, line, literal}]) and `texts` ([{line, text}], its own literal
// text: JSX text and a string or template literal that is itself a child); `literal` is the static text of a literal
// value, else null. With `detail` an attribute whose value is written in braces also has `value` ({source, mask}): the
// source between the braces and a text of the same length in which each comment is blank and each string, template,
// regular expression and element is filled, so that every bracket, comma and colon left in it is one of the expression.
// A `/` that may divide, behind a `}`, a `>` or a word, is left as written; where what the scan passed over
// as a regular expression then holds a bracket or a quote, or ends at the start of a comment, the mask holds `\0` there
// and the value cannot be read. `comments`, when given, is a Map that receives {start, end, kind, raw} by the start offset.
function scanJsx(text, watch = {}) {
  const lineOf = lineTable(text);
  const elements = [];
  const s = { t: text, i: 0 };

  // the comments and literals that the scan passed, as [start, end, filler], for the masks of the attribute values
  const passed = [];
  const pass = (start, end, filler = 'x') => { if (watch.detail) passed.push([start, end, filler]); };

  const noteComment = (start, end, kind) => {
    pass(start, end, ' ');
    if (watch.comments !== undefined) watch.comments.set(start, { start, end, kind, raw: s.t.slice(start, end) });
  };

  // True when no value can end before `at`, comments aside: a `>` may close type arguments, so only an arrow counts.
  const certainlyRegex = (at) => {
    const from = Math.max(0, at - 80);
    const before = s.t.slice(from, at).split('');
    for (const [a, b, filler] of passed) if (filler === ' ' && b > from) before.fill(' ', Math.max(a - from, 0), b - from);
    return /(?:[(,=:?&|{;[]|=>)\s*!*\s*$/.test(before.join(''));
  };

  // JavaScript code up to the unmatched `}` when `nested` (s.i is left on it), or to the end of the file.
  const code = (nested) => {
    const t = s.t;
    let depth = 0;
    const state = { ended: false, member: false };
    while (s.i < t.length) {
      const c = t[s.i];
      if (/\s/.test(c)) { s.i++; continue; }
      if (c === '/' && t[s.i + 1] === '/') {
        const e = t.indexOf('\n', s.i);
        noteComment(s.i, e < 0 ? t.length : e, 'line');
        s.i = e < 0 ? t.length : e;
        continue;
      }
      if (c === '/' && t[s.i + 1] === '*') {
        const e = skipBlockComment(t, s.i);
        if (e < 0) throw new ScanError('unterminated comment', lineOf(s.i));
        noteComment(s.i, e, 'block');
        s.i = e;
        continue;
      }
      if (c === '\'' || c === '"') {
        const e = skipQuoted(t, s.i);
        if (e < 0) throw new ScanError('unterminated string', lineOf(s.i));
        pass(s.i, e);
        s.i = e; afterLiteral(state);
        continue;
      }
      if (c === '`') {
        const e = skipTemplate(t, s.i);
        if (e < 0) throw new ScanError('unterminated template', lineOf(s.i));
        pass(s.i, e);
        s.i = e; afterLiteral(state);
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') {
        if (depth === 0 && nested) return;
        depth--;
      }
      if (c === '/' && !state.ended) {
        // a regular expression literal, which may hold a quote
        const e = skipRegex(t, s.i);
        if (e >= 0) {
          // only behind an operator or an opening bracket is it certainly no division
          if (watch.detail && certainlyRegex(s.i)) pass(s.i, e);
          // an uncertain piece must not take part in the brackets of the expression
          else if (/[()[\]{}"'`]/.test(t.slice(s.i, e)) || t[e] === '/' || t[e] === '*') pass(s.i, e, '\0');
          s.i = e; afterLiteral(state);
          continue;
        }
      }
      TAG_OPEN_RE.lastIndex = s.i + 1;
      if (c === '<' && !watch.plain && !state.ended && TAG_OPEN_RE.test(t)) {
        const start = s.i;
        if (element()) { pass(start, s.i); afterLiteral(state); continue; }
      }
      const next = codeToken(t, s.i, state);
      if (!nested && t.slice(s.i, next) === watch.word) watch.offsets.push(next);
      s.i = next;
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
        noteComment(k, e, 'block');
        k = e;
      } else if (s.t[k] === '/' && s.t[k + 1] === '/') {
        const e = s.t.indexOf('\n', k);
        noteComment(k, e < 0 ? s.t.length : e, 'line');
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
    const passedMark = passed.length;
    const fail = () => { s.i = start; elements.length = mark; passed.length = passedMark; return false; };
    const line = lineOf(start);
    if (t[start + 1] === '>') {
      const fragment = { name: '', line, ...(watch.detail ? { attrs: [], texts: [] } : {}) };
      elements.push(fragment);
      s.i = start + 2;
      children(line, fragment);
      return true;
    }
    const segment = `${ID_START}(?:${ID_PART}|-)*`;
    const nameRe = new RegExp(`${segment}(?:[.:]${segment})*`, 'uy');
    nameRe.lastIndex = start + 1;
    const nm = nameRe.exec(t);
    if (nm === null) return fail();
    // `<T extends X>(x) => x` and `<T,>(x) => x` are generic arrow functions, which a .tsx file needs the
    // `extends` or the comma for: no JSX attribute list starts with the word `extends` and a type constraint.
    const afterName = start + 1 + nm[0].length;
    const word = skipTagSpace(afterName);
    if (word > afterName && /^extends(?:\s|\/[/*])/.test(t.slice(word, word + 9))) {
      const constraint = skipTagSpace(word + 7);
      if (t[constraint] !== undefined && !'=/>'.includes(t[constraint])) return fail();
    }
    const record = { name: nm[0], line, ...(watch.detail ? { attrs: [], texts: [] } : {}) };
    elements.push(record);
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
      if (c === '>') { s.i = j + 1; children(line, record); return true; }
      if (c === '{') { s.i = j; container(); j = s.i; continue; }
      const attr = /[A-Za-z_$][\w$-]*(?::[A-Za-z_$][\w$-]*)?/y;
      attr.lastIndex = j;
      const am = attr.exec(t);
      if (am === null) return fail();
      const attribute = { name: am[0], line: watch.detail ? lineOf(j) : 0, literal: null };
      record.attrs?.push(attribute);
      j = skipTagSpace(j + am[0].length);
      if (t[j] !== '=') continue;
      j = skipTagSpace(j + 1);
      const v = t[j];
      if (v === '"' || v === '\'') {
        const e = t.indexOf(v, j + 1);
        if (e < 0) throw new ScanError('unterminated string', lineOf(j));
        attribute.literal = t.slice(j + 1, e);
        j = e + 1;
      } else if (v === '{') {
        s.i = j;
        const from = passed.length;
        container();
        if (watch.detail) {
          const source = t.slice(j + 1, s.i - 1);
          attribute.literal = literalText(source);
          const mask = source.split('');
          for (const [a, b, filler] of passed.slice(from)) mask.fill(filler, a - j - 1, b - j - 1);
          attribute.value = { source, mask: mask.join('') };
        }
        j = s.i;
      } else if (v === '<') {
        s.i = j;
        if (!element()) return fail();
        j = s.i;
      } else return fail();
    }
  };

  // The children of an element whose opening tag ended, up to its closing tag.
  const children = (openLine, owner) => {
    const t = s.t;
    while (s.i < t.length) {
      const c = t[s.i];
      if (c === '<') {
        if (t[s.i + 1] === '/') {
          const closing = new RegExp(`(?:${ID_PART}|[.:-])*`, 'uy');
          closing.lastIndex = skipTagSpace(s.i + 2);
          closing.exec(t);
          const e = t.indexOf('>', skipTagSpace(closing.lastIndex));
          if (e < 0) break;
          s.i = e + 1;
          return;
        }
        if (!element()) throw new ScanError('malformed JSX element', lineOf(s.i));
      } else if (c === '{') {
        const open = s.i;
        container();
        if (watch.detail) {
          const text = literalText(t.slice(open + 1, s.i - 1));
          if (text !== null && text.trim() !== '') owner.texts.push({ line: lineOf(open), text });
        }
      } else if (watch.detail) {
        // text up to the next element or expression; quotes and apostrophes in it are no strings
        const from = s.i;
        while (s.i < t.length && t[s.i] !== '<' && t[s.i] !== '{') s.i++;
        const text = t.slice(from, s.i);
        if (text.trim() !== '') owner.texts.push({ line: lineOf(from + text.search(/\S/)), text });
      } else s.i++; // text: quotes and apostrophes in it are no strings
    }
    throw new ScanError('unterminated JSX element', openLine);
  };

  code(false);
  return elements;
}

// The tokens of one `import` or `export` statement from `from` on, comments and line breaks between them skipped: names, strings
// (`{string}`) and single characters. `next()` gives null at the end of the text or at an unterminated construct.
function tokenReader(text, from, quoted = (at) => skipQuoted(text, at)) {
  let i = from;
  const next = () => {
    for (;;) {
      i = skipSpace(text, i);
      if (text.startsWith('//', i)) { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; continue; }
      if (text.startsWith('/*', i)) { const e = skipBlockComment(text, i); if (e < 0) return null; i = e; continue; }
      break;
    }
    if (i >= text.length) return null;
    if (text[i] === '\'' || text[i] === '"') {
      const e = quoted(i);
      if (e < 0) return null;
      const string = text.slice(i + 1, e - 1);
      i = e;
      return { string };
    }
    if (text[i] === '`') {
      // a template without substitutions is a string; any other stays the single character
      const e = skipTemplate(text, i);
      if (e >= 0 && !text.slice(i + 1, e - 1).includes('${')) {
        const string = text.slice(i + 1, e - 1);
        i = e;
        return { string };
      }
    }
    const word = new RegExp(`${ID_PART}+`, 'uy');
    word.lastIndex = i;
    const m = word.exec(text);
    const token = m === null ? text[i] : m[0];
    i += token.length;
    return token;
  };
  // the index behind the last token read
  next.at = () => i;
  return next;
}

const NAME_RE = new RegExp(`^${ID_START}${ID_PART}*$`, 'u');
const isName = (token) => typeof token === 'string' && NAME_RE.test(token);
// a name of a list may also be a string literal: `a as 'x y'`
const nameOf = (token) => (typeof token === 'string' ? token : token.string);

// The names of a `{...}` clause after its `{`, as [outer, inner]: `a` gives [a, a], `a as b` gives [b, a] (`b` is the
// local name of an import and the exported name of a re-export). A type is left out. `token` is what follows the `{`;
// the closing `}` is read. null when this is no such clause.
function namedClause(next, token) {
  const names = [];
  while (token !== '}') {
    const words = [];
    for (; token !== ',' && token !== '}'; token = next()) {
      if (token === null || (typeof token !== 'object' && !isName(token))) return null;
      words.push(nameOf(token));
    }
    // `type A` and `type A as B` name a type; `type` and `type as B` name a value called `type`
    const typeOnly = words[0] === 'type' && (words.length === 2 || words.length === 4);
    if (!typeOnly && words.length === 1) names.push([words[0], words[0]]);
    else if (!typeOnly && words.length === 3 && words[1] === 'as') names.push([words[2], words[0]]);
    if (token === ',') token = next();
  }
  return names;
}

// The `from '<source>'` that `token` opens: the source, or null.
function fromSource(next, token) {
  if (token !== 'from') return null;
  const source = next();
  return source !== null && typeof source === 'object' ? source.string : null;
}

// The bindings [local, imported] of the statement whose `import` word ends at `from`, with its source, or null when it
// is no import with a `from` clause (a side effect, `import(`, `import.meta`) or one of types only.
function importStatement(text, from) {
  const next = tokenReader(text, from);
  let names = [];
  let token = next();
  if (token === 'type') {
    token = next();
    if (token !== 'from' && token !== ',') return null; // `import type X`; `import type from 'x'` names a value
    names.push(['type', 'default']);
    if (token === ',') token = next();
  } else if (isName(token)) {
    names.push([token, 'default']);
    token = next();
    if (token === ',') token = next();
  }
  if (token === '*') {
    if (next() !== 'as') return null;
    const local = next();
    if (!isName(local)) return null;
    names.push([local, '*']);
    token = next();
  } else if (token === '{') {
    const clause = namedClause(next, next());
    if (clause === null) return null;
    names = names.concat(clause);
    token = next();
  }
  const source = fromSource(next, token);
  return source === null ? null : { source, names };
}

// The statement whose `export` word ends at `from`, as the entries of reExports(); none when it re-exports nothing.
function reExportStatement(text, from) {
  const next = tokenReader(text, from);
  const token = next();
  if (token === '*') {
    // `export * as ns` names a member, never an element
    const source = fromSource(next, next());
    return source === null ? [] : [{ star: true, source }];
  }
  if (token !== '{') return []; // a declaration, or `export type`
  const clause = namedClause(next, next());
  if (clause === null) return [];
  const source = fromSource(next, next());
  return source === null ? [] : clause.map(([exported, imported]) => ({ imported, exported, source }));
}

// The offsets after each `word` that stands in the code of a file; a scan that cannot end keeps those before. A file
// that is `plain` holds no JSX, so a type argument or assertion in it is never taken for an element.
function wordsInCode(text, word, plain) {
  const offsets = [];
  try { scanJsx(text, { word, offsets, plain }); } catch (e) { if (!(e instanceof ScanError)) throw e; }
  return offsets;
}

// The specifiers of the statements and calls of one text, as a function of the index where their first word ends and of that word. It
// gives {source, kind} or null; `kind` is 'side-effect' (`import 'x'`), 'from' or 'call' (a dynamic import or a require call).
// A clause is read up to `from`: names, `*`, commas and braces, with string names inside the braces and after `* as`. A file may hold
// thousands of words that are followed by names and no `from`, so what a walk learned at a position is kept for every later walk that gets
// there, and the text is read once.
function specifierReader(text) {
  const quoted = linkage.quoteEnds(text);
  const tokens = new Map();
  const read = (at) => {
    let r = tokens.get(at);
    if (r === undefined) {
      const next = tokenReader(text, at, quoted);
      const token = next();
      r = { token, end: next.at() };
      tokens.set(at, r);
    }
    return r;
  };
  // a token that may stand in a clause beside the braces
  const inClause = (token) => token !== null && (typeof token === 'object' || token === ',' || token === '*' || isName(token));

  // Inside braces only the braces count. The function gives the index behind the `close` that has no `open` of its own from `start` on,
  // or -1 when a token that stands in no clause comes first.
  const leaver = (open, close) => {
    const known = new Map();
    return (start) => {
      // one list of positions for each brace that is open; they all leave their level at the same place
      const levels = [[]];
      let at = start;
      for (;;) {
        let out = known.get(at);
        if (out === undefined) {
          levels[levels.length - 1].push(at);
          const { token, end } = read(at);
          if (token === open) { levels.push([]); at = end; continue; }
          if (token === close) out = end;
          else if (inClause(token)) { at = end; continue; }
          else out = -1;
        }
        do { for (const p of levels.pop()) known.set(p, out); } while (out === -1 && levels.length > 0);
        if (levels.length === 0) return out;
        at = out;
      }
    };
  };
  const afterOpening = leaver('{', '}');
  const afterClosing = leaver('}', '{');

  // the clause from `start` outside every brace; kept apart by whether `as` stands before it, which lets a string follow
  const clauses = [new Map(), new Map()];
  const clause = (start) => {
    const passed = [];
    let at = start;
    let afterAs = false;
    let found = null;
    for (;;) {
      const known = clauses[Number(afterAs)];
      if (known.has(at)) { found = known.get(at); break; }
      passed.push([known, at]);
      const { token, end } = read(at);
      if (token === '{' || token === '}') {
        at = token === '{' ? afterOpening(end) : afterClosing(end);
        if (at === -1) break;
        afterAs = false;
      } else if (token === 'from') {
        const source = read(end);
        if (source.token !== null && typeof source.token === 'object') { found = { source: source.token.string, kind: 'from' }; break; }
        if (source.token === null) break;
        at = source.end;
        afterAs = source.token === 'as';
      } else if (inClause(token) && (typeof token !== 'object' || afterAs)) {
        at = end;
        afterAs = token === 'as';
      } else break;
    }
    for (const [known, p] of passed) known.set(p, found);
    return found;
  };

  const called = (at) => {
    const { token } = read(at);
    return token !== null && typeof token === 'object' ? { source: token.string, kind: 'call' } : null;
  };
  return (from, word) => {
    const { token, end } = read(from);
    if (word === 'require') return token === '(' ? called(end) : null;
    if (word === 'import') {
      if (token !== null && typeof token === 'object') return { source: token.string, kind: 'side-effect' };
      if (token === '(') return called(end);
    }
    return clause(from);
  };
}

// Every module specifier that stands in the code of a file (never one of a comment, a string or the text of an element),
// type-only statements included: [{source, kind, offset}] in the order of the file.
function moduleSpecifiers(text, plain) {
  const out = [];
  const specifierAt = specifierReader(text);
  for (const word of ['import', 'export', 'require']) {
    for (const offset of wordsInCode(text, word, plain)) {
      const found = specifierAt(offset, word);
      if (found !== null) out.push({ ...found, offset: offset - word.length });
    }
  }
  return out.sort((a, b) => a.offset - b.offset);
}

// The value imports of a file as a map of the local name to {source, imported} (`imported` is the exported name,
// 'default' or '*'). The JSX scan says which `import` words stand in code.
function importBindings(text) {
  const map = new Map();
  for (const offset of wordsInCode(text, 'import', false)) {
    const statement = importStatement(text, offset);
    if (statement === null) continue;
    for (const [local, imported] of statement.names) map.set(local, { source: statement.source, imported });
  }
  return map;
}

// The `export ... from` statements of a file: {star: true, source} for `export *`, {exported, imported, source} for
// each name of `export { a as b }`.
function reExports(text, plain) {
  return wordsInCode(text, 'export', plain).flatMap((offset) => reExportStatement(text, offset));
}

// True when the text exports the name by a declaration or an export list. `export *` never carries a default.
function declaresExport(text, name, plain) {
  if (text === null || name === 'default' || name === '*') return false;
  return wordsInCode(text, 'export', plain).some((offset) => {
    const next = tokenReader(text, offset);
    let token = next();
    if (token === '{') {
      for (token = next(); token !== null && token !== '}'; token = next()) if (nameOf(token) === name) return true;
      return false;
    }
    if (token === 'async') token = next();
    if (token === 'function') {
      token = next();
      if (token === '*') token = next();
    } else if (['class', 'const', 'let', 'var', 'enum'].includes(token)) token = next();
    else return false;
    return token === name;
  });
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
// The adapters of the platform layers (UI-SCK-34, UI-SCK-37, UI-SCK-38)
// ---------------------------------------------------------------------------

// The directory that holds `stack/ui` and its sibling layers: `.claude/stack` in a project, `stack` in the source.
const LAYERS_DIR = path.resolve(__dirname, '..', '..');
const MANIFEST_KEY = 'compositionAdapter';

const firstLine = (e) => String((e && e.message) || e).split('\n')[0];

// The layers below `layersDir` whose `layer.json` declares `key`, a path inside the layer, in byte order of the layer name:
// [{layer: 'stack/<name>', rel, file}]. A directory with no manifest is no layer and is skipped; anything broken is a
// UsageError naming the layer, never a skipped one. It reads both `compositionAdapter` and `storybookBuild` (UI-WEB-577).
function layerFiles(layersDir, key) {
  const out = [];
  for (const name of fs.readdirSync(layersDir).sort(cmp)) {
    const dir = path.join(layersDir, name);
    const manifestFile = path.join(dir, 'layer.json');
    if (!isFile(manifestFile)) continue;
    const layer = `stack/${name}`;
    const bad = (why) => new UsageError(`${layer}: ${why}`);
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
      throw bad(`layer.json is not valid JSON: ${firstLine(e)}`);
    }
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) throw bad('layer.json must be a JSON object');
    if (!Object.prototype.hasOwnProperty.call(manifest, key)) continue;
    const rel = manifest[key];
    const inside = typeof rel === 'string' && rel !== '' && !rel.includes('\\') && !path.posix.isAbsolute(rel) && !path.win32.isAbsolute(rel)
      && !/^\.\.(\/|$)/.test(path.posix.normalize(rel));
    if (!inside) throw bad(`layer.json: "${key}" must be a path inside the layer with "/" separators, got ${JSON.stringify(rel)}`);
    const file = path.join(dir, ...rel.split('/'));
    if (!isFile(file)) throw bad(`layer.json: "${key}" names no file: ${rel}`);
    out.push({ layer, rel, file });
  }
  return out;
}

function loadAdapter({ layer, rel, file }) {
  const bad = (why) => new UsageError(`${layer}: ${why}`);
  let adapter;
  try { adapter = require(file); } catch (e) { throw bad(`the composition adapter ${rel} cannot be loaded: ${firstLine(e)}`); }
  const ok = adapter !== null && typeof adapter === 'object' && typeof adapter.create === 'function' && Array.isArray(adapter.extensions)
    && adapter.extensions.length > 0 && adapter.extensions.every((x) => typeof x === 'string' && x.length > 1 && x.startsWith('.'));
  if (!ok) throw bad(`the composition adapter ${rel} must export "extensions", a non-empty list of file endings, and "create"`);
  return { layer, extensions: adapter.extensions, create: adapter.create };
}

// The adapters of every layer beside this one, in byte order of the layer name; anything broken is an error, never
// a skipped adapter.
function loadAdapters() {
  const out = layerFiles(LAYERS_DIR, MANIFEST_KEY).map(loadAdapter);
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      // claims() matches by the end of a name, so an ending that ends another one takes the same files (UI-SCK-37)
      for (const x of out[i].extensions) {
        const y = out[j].extensions.find((z) => x.endsWith(z) || z.endsWith(x));
        if (y !== undefined) throw new UsageError(`${out[i].layer} and ${out[j].layer} both read ${x.length > y.length ? x : y} files; select one of the two layers`);
      }
    }
  }
  return out;
}

const hasAdapter = () => loadAdapters().length > 0;

const isObject = (v) => v !== null && typeof v === 'object';

// An adapter call is synchronous. A promise is no result, and its rejection must not end the run a second time.
function isPromise(v) {
  if (!isObject(v) || typeof v.then !== 'function') return false;
  v.then(() => {}, () => {});
  return true;
}

// What is wrong with a record that read() returned, or null. `isUsed` says whether a path may stand in `uses`.
function recordFault(record, isUsed) {
  if (!isObject(record) || isPromise(record)) return 'it is neither null nor an object';
  const at = (x) => isObject(x) && typeof x.file === 'string' && x.file !== '' && Number.isInteger(x.line) && x.line > 0;
  const lists = {
    uses: (x) => at(x) && isUsed(x.path),
    slots: at,
    foreign: (x) => at(x) && typeof x.name === 'string',
    unreadable: (x) => at(x) && typeof x.reason === 'string',
  };
  for (const [name, ok] of Object.entries(lists)) {
    if (!Array.isArray(record[name])) return `"${name}" is not a list`;
    const bad = record[name].findIndex((x) => !ok(x));
    if (bad >= 0) return `"${name}" entry ${bad + 1} is not of the contract: ${JSON.stringify(record[name][bad])}`;
  }
  return null;
}

// The reader of one adapter for one run, every call held to the contract (UI-SCK-38). `passes(e)` says that an error is
// the project's own and keeps its treatment; `byPath` holds the entities.
function openAdapter(adapter, shared, byPath, passes) {
  const bad = (why) => new UsageError(`${adapter.layer}: the composition adapter ${why}`);
  const call = (what, f) => {
    try { return f(); } catch (e) {
      if (passes(e)) throw e;
      throw bad(`${what}: ${firstLine(e)}`);
    }
  };
  const reader = call('cannot be created', () => adapter.create(shared));
  if (!isObject(reader) || typeof reader.read !== 'function') throw bad('must create an object with a "read" function');
  if (reader.prepare !== undefined && typeof reader.prepare !== 'function') throw bad('must create "prepare" as a function or leave it out');
  const prepare = (entityPath, files) => {
    if (reader.prepare === undefined) return;
    const what = `failed to prepare ${entityPath}`;
    if (isPromise(call(what, () => reader.prepare(entityPath, files)))) throw bad(`${what}: "prepare" returned a promise`);
  };
  const read = (file, ownPath) => {
    const record = call(`failed to read ${file}`, () => reader.read(file, ownPath));
    if (record === null) return null;
    const fault = recordFault(record, (p) => byPath.has(p) && p !== ownPath);
    if (fault !== null) throw bad(`returned a malformed record for ${file}: ${fault}`);
    return record;
  };
  return { extensions: adapter.extensions, prepare, read };
}

// ---------------------------------------------------------------------------
// compose
// ---------------------------------------------------------------------------

// UI-SCK-45: a JSX component file that no adapter claims is unreadable, never a silent pass.
const JSX_FILE_RE = /\.(?:tsx|jsx)$/;
const PLAIN_RE = /\.[cm]?ts$/;
const TEST_OR_STORY_RE = /\.(?:spec|test|stories)\./;

// `(from, source, imported) -> target or null`: the target an import of `imported` from `source` in `from` reaches.
// `ownerOf(file)` names the target a file belongs to, or null: then the `export ... from` statements of the file are
// followed, to the first file with a target.
function importResolver(root, ownerOf) {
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
  // `viaStar`: the file was reached by `export * from`, which carries no name of its own, so the file must declare it.
  const reach = (from, source, imported, seen, viaStar) => {
    const file = resolve(from, source);
    if (file === null) return null;
    const own = ownerOf(file);
    if (own !== null) return viaStar && !declaresExport(textOf(file), imported, PLAIN_RE.test(file)) ? null : own;
    const key = `${file}\n${imported}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const text = textOf(file);
    if (text === null) return null;
    for (const r of reExports(text, PLAIN_RE.test(file))) {
      if (r.star || r.exported === imported) {
        const hit = reach(file, r.source, r.star ? imported : r.imported, seen, r.star);
        if (hit !== null) return hit;
      }
    }
    return null;
  };
  const memo = new Map();
  return (from, source, imported) => {
    const key = `${from}\n${source}\n${imported}`;
    if (!memo.has(key)) memo.set(key, reach(from, source, imported, new Set()));
    return memo.get(key);
  };
}

function compose(root) {
  const { entries, problems } = entities.discover(root);
  const adapters = loadAdapters();
  const filesOf = new Map(entries.map((e) => [e.path, entityFiles(root, e.path)]));

  const byPath = new Map(entries.map((e) => [e.path, e]));
  const folders = entries.map((e) => e.path).sort((a, b) => b.length - a.length);
  const entityOfFile = (file) => folders.find((p) => file.startsWith(`${p}/`)) || null;

  // The entity an import reaches: the one whose folder holds the resolved file, else through re-exports.
  const entityOfImport = importResolver(root, entityOfFile);

  const readJsx = (file, classify) => {
    if (TEST_OR_STORY_RE.test(path.posix.basename(file))) return null;
    const record = { uses: [], slots: [], foreign: [], unreadable: [] };
    let raw;
    try { raw = readText(root, file); } catch (e) {
      record.unreadable.push({ file, line: 1, reason: `the file cannot be read: ${e.message}` });
      return record;
    }
    let found;
    try { found = scanJsx(raw); } catch (e) {
      if (!(e instanceof ScanError)) throw e;
      record.unreadable.push({ file, line: e.line, reason: e.reason });
      return record;
    }
    if (found.length === 0) return record;
    const bindings = importBindings(raw);
    const entityOf = (source, imported) => entityOfImport(file, source, imported);
    for (const el of found) {
      const k = classify(el.name, bindings, entityOf);
      if (k.kind === 'use') record.uses.push({ path: k.path, file, line: el.line });
      else if (k.kind === 'slot') record.slots.push({ file, line: el.line });
      else if (k.kind === 'foreign') record.foreign.push({ name: el.name, file, line: el.line });
    }
    return record;
  };

  // the errors of reading a project file, so that openAdapter() tells them from the adapter's own
  const readErrors = new WeakSet();
  const passes = (e) => e instanceof UsageError || (isObject(e) && readErrors.has(e));
  const shared = {
    root,
    readText: (file) => {
      try { return readText(root, file); } catch (e) { readErrors.add(e); throw e; }
    },
    isFile: (file) => isFile(path.join(root, ...file.split('/'))),
    lineTable, skipSpace, skipQuoted, skipTemplate, maskTs, scanJsx, ScanError, importBindings, entityOfImport, readJsx,
  };
  const opened = adapters.map((a) => openAdapter(a, shared, byPath, passes));
  const claims = (a, file) => a.extensions.some((x) => file.endsWith(x));
  for (const a of opened) {
    for (const e of entries) a.prepare(e.path, filesOf.get(e.path).filter((f) => claims(a, f)));
  }

  // The composition record of one set of files, and how many of them are component files. `ownPath` is the entity that
  // owns them, null for a `_support/` component, which no entity owns.
  const build = (ownPath, files) => {
    const uses = new Map();
    const slots = [];
    const foreign = [];
    const unreadable = [];
    let components = 0;
    const noteUse = ({ path: target, file, line }) => {
      const cur = uses.get(target);
      if (cur === undefined || cmp(file, cur.file) < 0 || (file === cur.file && line < cur.line)) {
        const t = byPath.get(target);
        uses.set(target, { path: target, level: t.level, id: t.id === undefined ? null : t.id, file, line });
      }
    };

    for (const file of files) {
      const owner = opened.find((a) => claims(a, file));
      if (owner === undefined) {
        if (opened.length > 0 && JSX_FILE_RE.test(file) && !TEST_OR_STORY_RE.test(path.posix.basename(file))) {
          components++;
          unreadable.push({ file, line: 1, reason: 'no selected layer reads JSX' });
        }
        continue;
      }
      const record = owner.read(file, ownPath);
      if (record === null) continue;
      components++;
      record.uses.forEach(noteUse);
      slots.push(...record.slots);
      foreign.push(...record.foreign);
      unreadable.push(...record.unreadable);
    }

    const byFileLine = (a, b) => cmp(a.file, b.file) || a.line - b.line;
    // The record sits next to the discovery entry and is never merged into it: a layout passport's `slots` stay in
    // `entity.data.slots`, the record's `slots` are the places in the template.
    const composition = {
      uses: [...uses.values()].sort((a, b) => cmp(a.path, b.path)),
      slots: slots.sort(byFileLine),
      foreign: foreign.sort((a, b) => byFileLine(a, b) || cmp(a.name, b.name)),
      unreadable: unreadable.sort(byFileLine),
    };
    return { components, composition };
  };

  const out = entries.map((entry) => ({ entity: entry, composition: build(entry.path, filesOf.get(entry.path)).composition }));

  // UI-SCK-32: the component files below a `_support/` folder of a group or a domain, each read alone. The folder is no
  // entity (UI-ENT-2); its names and exports are in no entity, so a tag or an import of another `_support/` component
  // is foreign and is judged where that component is.
  const support = [];
  for (const folder of supportFolders(root)) {
    for (const file of entityFiles(root, folder, false)) {
      const { components, composition } = build(null, [file]);
      if (components > 0) support.push({ file, composition });
    }
  }
  support.sort((a, b) => cmp(a.file, b.file));

  return { entities: out, problems, support };
}

// The readers of JavaScript and JSX are exported for the structure checker of `stack/react`.
module.exports = { compose, hasAdapter, layerFiles, scanJsx, ScanError, importBindings, moduleSpecifiers, importResolver, wordsInCode };
