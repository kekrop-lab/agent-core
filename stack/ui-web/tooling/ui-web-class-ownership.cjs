#!/usr/bin/env node
// ui-web-class-ownership.cjs — an element stylesheet never targets a class owned by another element
// (facts UI-WEB-74..88; the static enforcement of UI-WEB-70).
//
//   node ui-web-class-ownership.cjs [--root <dir>]
//
// Ownership (UI-WEB-74): the classes of an element are the class names in the state samples of every element
// spec on the nodes whose nearest `data-ds` ancestor-or-self carries that element's ID (an `@<version>` suffix
// is ignored). A class under a nested `data-ds="<other ID>"` root belongs to that other element.
// Finding (UI-WEB-75): a selector in a stylesheet an element's spec names under `styles` that uses a class owned
// by another element and not by this one. Classes inside :is() :where() :not() :has() and inside @media,
// @container, @supports and the like count (UI-WEB-77); a class owned by both elements and a class owned by
// no element are not findings (UI-WEB-76). Not checked (UI-WEB-78): the generated `*.inline.css` copies, the
// stylesheets of the `tokens` and `globalBase` lists of `.claude/ui-affected.json`, the `tokens.css` of the
// style directory, and a `styles` pointer that is not a `.css` file (the platform's business, UI-PAL-9).
// Not caught (UI-WEB-81): a selector by tag name or attribute, a class that appears in no sample, the names
// that stay global by nature (@keyframes, @font-face).
//
// Scope rule (UI-WEB-83..86): every element stylesheet holds all its style rules inside exactly one top-level
// `@scope ([data-ds="<ID>"], [data-ds^="<ID>@"]) to ([data-ds]) { ... }` block: the root is exactly that pair,
// in that order, so it matches the component tag `<ID>` and the Designer's versioned tag `<ID>@<version>`;
// whitespace inside the parentheses and around the comma is not significant. Outside the block only @keyframes,
// @font-face and @property are allowed (UI-WEB-84). Findings (UI-WEB-85, UI-WEB-86): no block, more than one
// top-level block, a nested @scope, a root other than that pair, a missing or different limit, a rule outside the block.
// The root may be followed by exactly one third selector `[data-ds].<root class>` (UI-WEB-110, UI-WEB-114): the class
// the root node of every sample of the element carries, which also matches the root of every derived element. It is
// required when another element extends this one directly (UI-WEB-111), and a sample root that carries the root class
// of an element outside its base chain is a finding (UI-WEB-112).
//
// Findings, one per line on stdout, sorted:
//   OWNERSHIP <stylesheet> <ID>: selector "<selector>" uses class ".<name>" owned by <ID>[, <ID>]
//   SCOPE <stylesheet> <ID>: <what is wrong>[ (line N)]   the scope rule (UI-WEB-85, UI-WEB-86, UI-WEB-111)
//   ROOTCLASS <sample> <ID>: <what is wrong>   a sample root carrying a root class it must not (UI-WEB-112)
//   UNPARSEABLE <file>: <reason>        a stylesheet or sample the parser rejects (UI-WEB-80)
//   MALFORMED <spec>: <reason>          a spec the palette reader rejects, a pointer to a missing file included
// Exit: 0 clean; 1 findings; 2 usage error or bad config. The parsers are dependency-free on purpose: the
// check needs no npm install, and the shipped stylelint only judges values (UI-WEB-13).

'use strict';

const fs = require('fs');
const path = require('path');
const { readPalette, malformedLines, cmp, UsageError } = require('../../ui/tooling/ui-linkage.cjs');
const { loadConfig: loadAffectedConfig, matchEntry } = require('../../ui/tooling/ui-affected.cjs');
const { ConfigError, loadConfig } = require('./ui-web-config.cjs');

class ParseError extends Error {}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);

// ---------------------------------------------------------------------------
// HTML sample -> Map owner ID -> Set of class names
// ---------------------------------------------------------------------------

// The white space of HTML: a tab, a newline, a form feed, a carriage return and a space, nothing else. `\s`, `trim()` and `split(/\s+/)` also take U+00A0,
// the other Unicode spaces and a vertical tab, which a browser keeps inside a tag name, an attribute name and a class name. Every scan of a sample
// uses these (the markup scanner and the embed command too), so one notion of white space and of a token serves them all. `htmlTrim` is an index
// scan and one slice (linear); `htmlTokens` splits on a run of white space, so every text has one parse.
const HTML_SPACE = /[\t\n\f\r ]/;
function htmlTrim(s) {
  let from = 0;
  let to = s.length;
  while (from < to && HTML_SPACE.test(s[from])) from++;
  while (to > from && HTML_SPACE.test(s[to - 1])) to--;
  return s.slice(from, to);
}
const htmlTokens = (v) => (v || '').split(/[\t\n\f\r ]+/).filter((x) => x !== '');

// One tag at `i` (text[i] === '<' and a name follows): returns {name, attrs, selfClosing, end, spans}. An attribute
// value or a tag that runs to the end of the text is a parse error, never a quiet cut. `spans` lists every attribute as
// written, in order: {name (lower-case), start, end, valueStart, valueEnd}, offsets into `text`; the value offsets include its
// quotes and both sit at the end of the name for an attribute with no value; the markup scanner of ui-web-markup.cjs edits tags with them.
function readTag(text, i) {
  let j = i + 1;
  const nameStart = j;
  while (j < text.length && !/[\t\n\f\r />]/.test(text[j])) j++;
  const name = text.slice(nameStart, j).toLowerCase();
  const attrs = new Map();
  const spans = [];
  let selfClosing = false;
  for (;;) {
    while (j < text.length && HTML_SPACE.test(text[j])) j++;
    if (j >= text.length) throw new ParseError(`the tag <${name}> is not closed`);
    if (text[j] === '>') return { name, attrs, selfClosing, end: j + 1, spans };
    if (text[j] === '/') {
      selfClosing = text[j + 1] === '>';
      j++;
      continue;
    }
    const s = j;
    while (j < text.length && !/[\t\n\f\r =/>]/.test(text[j])) j++;
    if (j === s) { j++; continue; }
    const attr = text.slice(s, j).toLowerCase();
    let value = '';
    let k = j;
    let valueStart = j;
    let valueEnd = j;
    while (k < text.length && HTML_SPACE.test(text[k])) k++;
    if (text[k] === '=') {
      k++;
      while (k < text.length && HTML_SPACE.test(text[k])) k++;
      const q = text[k];
      if (q === '"' || q === "'") {
        const close = text.indexOf(q, k + 1);
        if (close < 0) throw new ParseError(`an attribute value of <${name}> is not closed`);
        value = text.slice(k + 1, close);
        valueStart = k;
        valueEnd = close + 1;
        j = close + 1;
      } else {
        const v = k;
        while (k < text.length && !/[\t\n\f\r >]/.test(text[k])) k++;
        value = text.slice(v, k);
        valueStart = v;
        valueEnd = k;
        j = k;
      }
    }
    spans.push({ name: attr, start: s, end: j, valueStart, valueEnd });
    if (!attrs.has(attr)) attrs.set(attr, value);
  }
}

// Returns {owned, roots}: `owned` is the Map owner ID -> Set of classes; `roots` is [{id, classes}] for every
// `data-ds` node (the root node of an element, UI-WEB-74), in document order.
function scanSample(text) {
  const owned = new Map();
  const roots = [];
  // Open elements: the owner (nearest data-ds ancestor-or-self ID, or null) is inherited from the parent.
  const stack = [{ name: '#root', owner: null }];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) {
      const close = text.indexOf('-->', lt + 4);
      if (close < 0) throw new ParseError('a comment is not closed');
      i = close + 3;
      continue;
    }
    if (text[lt + 1] === '!' || text[lt + 1] === '?') {
      const close = text.indexOf('>', lt);
      if (close < 0) throw new ParseError('a declaration is not closed');
      i = close + 1;
      continue;
    }
    if (text[lt + 1] === '/') {
      const close = text.indexOf('>', lt);
      if (close < 0) throw new ParseError('an end tag is not closed');
      const name = htmlTrim(text.slice(lt + 2, close)).toLowerCase();
      // An end tag closes the nearest open element of that name; a stray one is ignored as a browser does.
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) { stack.length = k; break; }
      }
      i = close + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(text[lt + 1] || '')) { i = lt + 1; continue; } // a bare "<" in text
    const tag = readTag(text, lt);
    let owner = stack[stack.length - 1].owner;
    if (tag.attrs.has('data-ds')) {
      const id = htmlTrim(tag.attrs.get('data-ds')).split('@')[0];
      if (id !== '') {
        owner = id;
        roots.push({ id, classes: new Set(htmlTokens(tag.attrs.get('class'))) });
      }
    }
    if (owner !== null && tag.attrs.has('class')) {
      if (!owned.has(owner)) owned.set(owner, new Set());
      for (const c of htmlTokens(tag.attrs.get('class'))) owned.get(owner).add(c);
    }
    i = tag.end;
    if (VOID.has(tag.name) || tag.selfClosing) continue;
    if (RAW_TEXT.has(tag.name)) {
      // The content is text, not markup: skip to the end tag; its absence is a parse error.
      const re = new RegExp(`</${tag.name}[\\t\\n\\f\\r >]`, 'i');
      const m = re.exec(text.slice(i));
      if (m === null) throw new ParseError(`<${tag.name}> is not closed`);
      i += m.index;
      continue;
    }
    stack.push({ name: tag.name, owner });
  }
  return { owned, roots };
}

const ownedClasses = (text) => scanSample(text).owned;

// ---------------------------------------------------------------------------
// CSS -> [{selector, classes}] for every rule prelude, at any depth
// ---------------------------------------------------------------------------

// The white space of CSS: a space, a tab and a newline, nothing else. `\s` and `trim()` also take U+00A0 and the other Unicode spaces, which
// are characters of an identifier in CSS; a carriage return and a form feed are newlines, and `preprocess` turns them into one.
// Linear: an index scan from both ends and one slice. A regular expression `[ \t\n]+$` is quadratic on a long run that is followed by text.
function trimCss(s) {
  const space = (code) => code === 32 || code === 9 || code === 10;
  let from = 0;
  let to = s.length;
  while (from < to && space(s.charCodeAt(from))) from++;
  while (to > from && space(s.charCodeAt(to - 1))) to--;
  return s.slice(from, to);
}

// A CSS escape and a CSS identifier as regular-expression source, UNAMBIGUOUS: every text has exactly one way to be split into tokens, so a
// pattern built from them never backtracks through the splits (an exponential time on a failed match). A hex escape takes its maximal run of
// at most six hex digits and one optional white-space character after it; any other escaped character is not a hex digit (`\a` is a hex
// escape, never also a character escape).
const CSS_ESCAPE = String.raw`\\(?:(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{1,5}(?![0-9a-fA-F]))[ \t\n]?|[^0-9a-fA-F])`;
const CSS_IDENT = String.raw`(?:[A-Za-z0-9_\u0080-￿-]|${CSS_ESCAPE})+`;
// A run of white space becomes one space, except the one white-space character that ends a hex escape: it belongs to the escape, so `\73  cope`
// (an escape, then a space) must not become `\73 cope` (the identifier `scope`). The escape unit is matched whole and kept, in one pass.
const squeezeCss = (s) => s.replace(/\\(?:[0-9a-fA-F]{1,6}[ \t\n]?|[^])|[ \t\n]+/g, (m) => (m[0] !== '\\' ? ' ' : (/^\\[0-9a-fA-F]/.test(m) ? m.replace(/[\t\n]$/, ' ') : m)));

// The input preprocessing of CSS Syntax: CRLF, a lone CR and FF are one newline, NUL is U+FFFD. Done once, where a stylesheet enters, so that
// every reader below sees the one white-space class. Returns {text, nl}: `nl[k]` is the number of line breaks of the ORIGINAL text before the
// character `k` of `text` (null when the text is unchanged), so that the lines a finding names are the lines of the file as written.
// The number is for a human to jump to, so a line break is what an editor shows as one: LF, CRLF (one break) and a lone CR. FF is a newline for
// CSS but no editor starts a new line at it, so it becomes a newline in `text` and is not counted.
function preprocess(css) {
  if (!/[\r\f\0]/.test(css)) return { text: css, nl: null };
  let text = '';
  const nl = [];
  let n = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    nl.push(n);
    if (c === '\r') {
      text += '\n';
      n++;
      if (css[i + 1] === '\n') i++;
    } else if (c === '\f') {
      text += '\n';
    } else if (c === '\0') {
      text += '�';
    } else {
      text += c;
      if (c === '\n') n++;
    }
  }
  return { text, nl };
}

// Decodes the CSS escapes of an identifier: `\31 ` (hex, one optional trailing space) and `\:` (any other char).
function decodeIdent(s) {
  // A hex escape of 0, of a surrogate or above U+10FFFF is U+FFFD (CSS Syntax), never an error: `fromCodePoint` throws on the last.
  const point = (hex) => {
    const cp = Number.parseInt(hex, 16);
    return cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? 0xfffd : cp;
  };
  return s.replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?|\\(.)/gs, (_, hex, ch) => (hex === undefined ? ch : String.fromCodePoint(point(hex))));
}

const CLASS_NAME = new RegExp(`^${CSS_IDENT}`, 's');

// Whether the identifier that ends right before `text[at]` (the `(` of a function) decodes to `name` (lower case): `\75 rl` and `U\52 L` are `url`;
// `xurl`, `-url` and `url\ ` are not. Only the 64 characters before `at` are read: a name of three letters is at most eight characters per letter
// long (`\000075 `), so a longer run is no such name, and a scan of the whole text at every `(` would be quadratic in a long declaration. It reads
// the stylesheet text itself, never a buffer that is built by appending (a slice of that flattens it, again at every `(`). The identifier pattern
// is unambiguous, so the run is found in one linear pass.
const NAME_TAIL = 64;
const IDENT_RUN = new RegExp(CSS_IDENT, 'gs');
function endsWithName(text, at, name) {
  const tail = text.slice(Math.max(0, at - NAME_TAIL), at);
  let last = null;
  for (const m of tail.matchAll(IDENT_RUN)) last = m;
  return last !== null && last.index + last[0].length === tail.length && decodeIdent(last[0]).toLowerCase() === name;
}

// CSS names are ASCII case-insensitive: `toLowerCase()` would also fold U+212A (the Kelvin sign) to `k`.
const asciiLower = (s) => s.replace(/[A-Z]+/g, (u) => u.toLowerCase());

// The at-keyword that opens `text` (`@` and an identifier), decoded and lower case: {name, end} (`end` is the offset after the identifier), or null
// when `text` does not start with `@` and an identifier. `@\73 cope` and `@S\43 OPE` are `@scope`; `@scope-x` and `@scopex` are other at-rules. The
// identifier pattern is unambiguous, so this is one linear parse.
const AT_KEYWORD = new RegExp(`^@(${CSS_IDENT})`, 's');
function atKeyword(text) {
  const m = AT_KEYWORD.exec(text);
  return m === null ? null : { name: asciiLower(decodeIdent(m[1])), end: m[0].length };
}

// An identifier as the plain spelling of the same name, when that spelling is a plain identifier (letters, digits, `_` and `-`, not starting with a
// digit): `data\2d ds` is `data-ds`. An identifier whose decoding is anything else stays as written, so that no escape ever changes the structure of
// the text (a decoded `,` or `)` would).
const PLAIN_IDENT = /^(?:--|-?[A-Za-z_])[A-Za-z0-9_-]*$/;
// A double-quoted string, or an identifier (in a text of one parse, left to right).
const CANON_TOKEN = new RegExp(String.raw`"((?:[^"\\\n]|\\[^])*)"|(${CSS_IDENT})`, 'gs');
// The text of a scope root or limit with every identifier and every double-quoted string that is a plain name written as that plain name, so that
// `[data\2d ds="DS-\43 HIP"]` compares equal to `[data-ds="DS-CHIP"]`. A string that holds an escaped quote, a backslash or a newline stays as written.
function canonicalCss(text) {
  return text.replace(CANON_TOKEN, (m, str, id) => {
    if (id !== undefined) {
      const plain = decodeIdent(id);
      return PLAIN_IDENT.test(plain) ? plain : m;
    }
    if (!str.includes('\\')) return m;
    const plain = decodeIdent(str);
    return /["\\\n\r\f]|�/.test(plain) ? m : `"${plain}"`;
  });
}

// The classes of one selector text; strings and attribute selectors are skipped, so a `.` inside them is no class.
function classesOf(selector) {
  const out = [];
  let i = 0;
  while (i < selector.length) {
    const c = selector[i];
    if (c === '"' || c === "'") {
      i++;
      while (i < selector.length && selector[i] !== c) i += selector[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '[') {
      let q = null;
      i++;
      while (i < selector.length && (q !== null || selector[i] !== ']')) {
        if (q !== null) { if (selector[i] === q) q = null; } else if (selector[i] === '"' || selector[i] === "'") q = selector[i];
        i += selector[i] === '\\' ? 2 : 1;
      }
      i++;
    } else if (c === '\\') {
      i += 2;
    } else if (c === '.') {
      const m = CLASS_NAME.exec(selector.slice(i + 1));
      // `.5` is a number (a keyframe offset), not a class; an identifier does not start with a digit.
      if (m !== null && !/^[0-9]/.test(m[0]) && !/^-[0-9]/.test(m[0])) {
        out.push(decodeIdent(m[0]));
        i += 1 + m[0].length;
      } else {
        i++;
      }
    } else {
      i++;
    }
  }
  return out;
}

// Splits a prelude into its comma-separated complex selectors (commas inside () or [] do not split).
function splitSelectors(prelude) {
  const parts = [];
  let depth = 0;
  let from = 0;
  let quote = null;
  for (let i = 0; i < prelude.length; i++) {
    const c = prelude[i];
    if (quote !== null) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '\\') i++;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { parts.push(prelude.slice(from, i)); from = i + 1; }
  }
  parts.push(prelude.slice(from));
  return parts.map((p) => trimCss(squeezeCss(p))).filter((p) => p !== '');
}

// True when the first non-space character at `from` is a quote (a quoted url("...") is read as a string).
function quotedAfter(css, from) {
  const re = /[ \t\n]*["']/y;
  re.lastIndex = from;
  return re.test(css);
}

// Stands in the prelude buffer of `scanCss` for a CSS comment (a private-use character, never a part of real prelude text).
const COMMENT_MARK = '\uE000';
const COMMENT_MARK_G = /\uE000/g;

// Scans a stylesheet once. Returns `found` ([{selector, classes}] for every rule prelude, at any depth) and
// `blocks` ([{prelude, depth, line}] for every block-opening prelude; depth 0 is the top level).
function scanCss(source) {
  const { text: css, nl } = preprocess(source);
  const found = [];
  const blocks = [];
  let buf = '';
  let bufFrom = -1; // the offset of the first significant character of the current prelude (for its line)
  let lineScanned = 0; // the offset up to which the newlines are counted, and how many there are before it (only when `nl` is null)
  let lineSeen = 0;
  let depthBlocks = 0;
  let parens = 0;
  let i = 0;
  const flush = (opensBlock) => {
    // `buf` keeps a COMMENT_MARK where a comment stood. Every use but the scope root sees a plain space; the scope root
    // sees the mark, because a comment inside the root is not whitespace (UI-WEB-83).
    const raw = trimCss(buf);
    buf = buf.replace(COMMENT_MARK_G, ' ');
    const prelude = trimCss(buf);
    const from = bufFrom;
    buf = '';
    bufFrom = -1;
    // A block-opening prelude at any depth, and a top-level statement at-rule (`@import ...;`, `@layer a;`): the
    // latter is no block but is judged by the same "outside the block" rule (UI-WEB-84).
    const statement = !opensBlock && depthBlocks === 0 && prelude.startsWith('@');
    // The name of the at-rule, decoded (`@\73 cope` is `scope`), or null for a rule that is no at-rule: parsed once, here, for every reader of the blocks.
    const at = prelude.startsWith('@') ? atKeyword(prelude) : null;
    if ((opensBlock || statement) && prelude !== '') {
      let line = 1;
      if (nl !== null) line += from < 0 ? 0 : nl[from];
      else if (from > 0) {
        // The preludes come in the order of the text, so the count of newlines goes on from where the last prelude stopped: one pass
        // over the stylesheet, not a scan from its start per block (UI-WEB-209).
        for (; lineScanned < from; lineScanned++) if (css.charCodeAt(lineScanned) === 10) lineSeen++;
        line += lineSeen;
      }
      blocks.push({ prelude: squeezeCss(prelude), raw, depth: depthBlocks, line, statement, at: at === null ? null : at.name });
    }
    // The prelude of an at-rule is no selector, except `@scope (<root>) to (<limit>)`, which holds two.
    if (!opensBlock || prelude === '') return;
    const isScope = at !== null && at.name === 'scope';
    const body = isScope ? prelude.slice(at.end) : (prelude.startsWith('@') ? '' : prelude);
    // The class of a well-formed third scope selector is the element's root class (UI-WEB-110): whether it is the right
    // one is the scope rule's finding (UI-WEB-86), so the ownership check does not report the same text a second time.
    const third = isScope ? thirdSelectorOf(parseScopePrelude(raw).root) : null;
    for (const selector of splitSelectors(body)) {
      const classes = classesOf(selector);
      if (third !== null && classes.lastIndexOf(third) >= 0) classes.splice(classes.lastIndexOf(third), 1);
      if (classes.length > 0) found.push({ selector, classes });
    }
  };
  while (i < css.length) {
    const c = css[i];
    if (bufFrom < 0 && !/[ \t\n{};]/.test(c) && !(c === '/' && css[i + 1] === '*')) bufFrom = i;
    if (c === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2);
      if (close < 0) throw new ParseError('a comment is not closed');
      buf += ` ${COMMENT_MARK} `;
      i = close + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      if (j >= css.length || css[j] !== c) throw new ParseError('a string is not closed');
      buf += css.slice(i, j + 1);
      i = j + 1;
    } else if (c === '\\') {
      buf += css.slice(i, i + 2);
      i += 2;
    } else if (c === '(' && endsWithName(css, i, 'url') && !quotedAfter(css, i + 1)) {
      // An unquoted url(...) is one token: a "/*", a quote or a ";" inside it opens no comment, string or
      // declaration end (`url(//cdn/*.png)` is valid CSS). It ends at the first unescaped ")".
      let j = i + 1;
      while (j < css.length && css[j] !== ')') j += css[j] === '\\' ? 2 : 1;
      if (j >= css.length) throw new ParseError('a url( is not closed');
      buf += css.slice(i, j + 1);
      i = j + 1;
    } else if (c === '(' || c === '[') {
      parens++;
      buf += c;
      i++;
    } else if (c === ')' || c === ']') {
      if (--parens < 0) throw new ParseError(`an unmatched "${c}"`);
      buf += c;
      i++;
    } else if (parens > 0) {
      buf += c;
      i++;
    } else if (c === '{') {
      flush(true);
      depthBlocks++;
      i++;
    } else if (c === '}') {
      if (--depthBlocks < 0) throw new ParseError('an unmatched "}"');
      flush(false);
      i++;
    } else if (c === ';') {
      flush(false);
      i++;
    } else {
      buf += c;
      i++;
    }
  }
  if (parens !== 0) throw new ParseError('a parenthesis is not closed');
  if (depthBlocks !== 0) throw new ParseError('a block is not closed');
  return { found, blocks };
}

const rulePreludes = (css) => scanCss(css).found;

// ---------------------------------------------------------------------------
// The scope rule (UI-WEB-83..86)
// ---------------------------------------------------------------------------

// The parenthesis group that starts at `from` (text[from] === '('): {inner, end} or null when it is not closed.
// Strings and nested parentheses are skipped.
function readGroup(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      i++;
      while (i < text.length && text[i] !== c) i += text[i] === '\\' ? 2 : 1;
    } else if (c === '\\') {
      i++;
    } else if (c === '(') {
      depth++;
    } else if (c === ')' && --depth === 0) {
      return { inner: trimCss(text.slice(from + 1, i)), end: i + 1 };
    }
  }
  return null;
}

// An identifier and the white space before the `(` that follows it (the keyword `to` of `@scope (<root>) to (<limit>)`), read from `lastIndex`.
const TO_HEAD = new RegExp(`(${CSS_IDENT})[ \\t\\n]*(?=\\()`, 'ys');

// Splits the prelude of an @scope rule into {root, limit, rest}: root and limit are the texts inside their
// parentheses, or null when absent; `rest` is whatever `@scope (<root>) to (<limit>)` does not account for. `raw` is the
// prelude with COMMENT_MARK where a comment stood: the structure is read with the marks blanked (same length, so the
// positions agree), but the root is cut from `raw`, so a comment inside the root stays visible in it.
function parseScopePrelude(raw) {
  const blank = raw.replace(COMMENT_MARK_G, ' ');
  const out = { root: null, limit: null, rest: '' };
  const skip = () => { while (pos < blank.length && /[ \t\n]/.test(blank[pos])) pos++; };
  const tidy = (s) => trimCss(squeezeCss(s));
  let pos = 0;
  skip();
  // The at-keyword is read as an identifier: only `@scope` itself (written with or without an escape) is skipped.
  const head = atKeyword(blank.slice(pos));
  if (head !== null && head.name === 'scope') pos += head.end;
  else pos = 0;
  skip();
  if (blank[pos] === '(') {
    const g = readGroup(blank, pos);
    if (g === null) { out.rest = tidy(blank.slice(pos)); return out; }
    out.root = tidy(raw.slice(pos + 1, g.end - 1));
    pos = g.end;
  }
  skip();
  // The keyword `to` is an identifier, so it is compared decoded: `\74 o` and `T\4f` are `to`; `tox` is not.
  TO_HEAD.lastIndex = pos;
  const to = TO_HEAD.exec(blank);
  if (to !== null && asciiLower(decodeIdent(to[1])) === 'to') {
    const g = readGroup(blank, pos + to[0].length);
    if (g === null) { out.rest = tidy(blank.slice(pos)); return out; }
    out.limit = tidy(g.inner);
    pos = g.end;
  }
  out.rest = tidy(blank.slice(pos));
  return out;
}

// The one scope root an element stylesheet may use (UI-WEB-83): the exact match, then the prefix match, double
// quotes. Whitespace around the comma is the only freedom (the prelude is trimmed and whitespace-collapsed already).
const scopeRootOf = (id) => `[data-ds="${id}"], [data-ds^="${id}@"]`;

// The third selector of UI-WEB-114: exactly `[data-ds].<one class>`; a compound, a pseudo-class, a type selector or a
// descendant form does not match.
const THIRD_RE = new RegExp(String.raw`^\[data-ds\]\.(${CSS_IDENT})$`, 's');
const thirdClassOf = (part) => {
  const m = THIRD_RE.exec(part);
  // An identifier does not start with a digit (same rule as classesOf).
  return m === null || /^-?[0-9]/.test(m[1]) ? null : decodeIdent(m[1]);
};
// The class of the well-formed third selector that ends a root list of three or more selectors, else null.
function thirdSelectorOf(root) {
  if (root === null) return null;
  const parts = splitSelectors(canonicalCss(root));
  return parts.length >= 3 ? thirdClassOf(parts[parts.length - 1]) : null;
}

// Reads a scope root against UI-WEB-83 and UI-WEB-86: {ok, third}; `third` is the class of the third selector or null.
// A comment inside the root (COMMENT_MARK) is no whitespace, so it never equals the pair.
function scopeRootState(root, id) {
  // The names are compared as plain names: `[data\2d ds="DS-\43 HIP"]` is `[data-ds="DS-CHIP"]`.
  const n = canonicalCss(root).replace(/[ \t\n]*,[ \t\n]*/g, ', ');
  const pair = scopeRootOf(id);
  if (n === pair) return { ok: true, third: null };
  if (n.startsWith(`${pair}, `)) {
    const third = thirdClassOf(n.slice(pair.length + 2));
    if (third !== null) return { ok: true, third };
  }
  return { ok: false, third: null };
}

// Outside the @scope block only at-rules without selectors are allowed (UI-WEB-84).
// The at-rule is compared by its decoded name: `@\6b eyframes` and `@-WEBKIT-keyframes` stand there, `@keyframes-x` does not.
const ALLOWED_OUTSIDE = /^(?:-[a-z]+-)?(?:keyframes|font-face|property)$/;
const allowedOutside = (name) => name !== null && ALLOWED_OUTSIDE.test(name);

// The problems (texts after the "SCOPE <stylesheet> <ID>: " prefix) of one stylesheet's blocks (UI-WEB-85, UI-WEB-86,
// UI-WEB-111). `ctx` carries what the third selector is judged against; without it only the form is checked:
//   rootClasses    Set of the classes every sample root of the element carries (UI-WEB-110), or null when unknown
//   extendedBy     IDs of the elements that extend the element directly, in byte order (UI-WEB-111)
function scopeProblems(blocks, id, ctx = {}) {
  const problems = [];
  const isScope = (b) => b.at === 'scope';
  const at = (b) => ` (line ${b.line})`;
  const tops = blocks.filter((b) => b.depth === 0 && isScope(b) && !b.statement);
  if (tops.length === 0) problems.push(`no top-level @scope block, expected @scope (${scopeRootOf(id)}) to ([data-ds])`);
  for (const b of tops.slice(1)) problems.push(`more than one top-level @scope block: "${b.prelude}"${at(b)}`);
  for (const b of blocks) {
    if (b.depth > 0) {
      if (isScope(b)) problems.push(`nested @scope: "${b.prelude}"${at(b)}`);
    } else if (b.statement || !isScope(b)) {
      if (!b.prelude.startsWith('@')) problems.push(`style rule outside the @scope block: "${b.prelude}"${at(b)}`);
      else if (!allowedOutside(b.at)) problems.push(`at-rule outside the @scope block (only @keyframes, @font-face and @property may stand there):"${b.prelude}"${at(b)}`);
    }
  }
  for (const b of blocks.filter((x) => isScope(x) && !x.statement)) {
    const p = parseScopePrelude(b.raw);
    if (p.root === null) {
      problems.push(`scope root is missing, expected (${scopeRootOf(id)}): "${b.prelude}"${at(b)}`);
    } else {
      const st = scopeRootState(p.root, id);
      if (!st.ok) {
        problems.push(`scope root "(${p.root.replace(COMMENT_MARK_G, '/**/')})" is not (${scopeRootOf(id)}) with at most one third selector [data-ds].<root class>: "${b.prelude}"${at(b)}`);
      } else if (st.third === null) {
        const by = ctx.extendedBy || [];
        if (by.length > 0) problems.push(`scope root has no third selector [data-ds].<root class>, so the styles of ${id} do not reach ${by.join(', ')}, which extend${by.length === 1 ? 's' : ''} it: "${b.prelude}"${at(b)}`);
      } else {
        // A class on the root of every sample is the root class whichever other element also carries or owns it (UI-WEB-110);
        // any other class is this finding only, and the ROOTCLASS check never sees it (UI-WEB-116).
        if (ctx.rootClasses && !ctx.rootClasses.has(st.third)) problems.push(`the class ".${st.third}" of the third scope selector is not carried by the root node of every sample of ${id}: "${b.prelude}"${at(b)}`);
      }
    }
    if (p.limit === null) problems.push(`scope limit is missing, expected to ([data-ds]): "${b.prelude}"${at(b)}`);
    else if (canonicalCss(p.limit) !== '[data-ds]') problems.push(`scope limit "to (${p.limit})" is not to ([data-ds]): "${b.prelude}"${at(b)}`);
    if (p.rest !== '') problems.push(`unexpected text "${p.rest}" in the scope prelude: "${b.prelude}"${at(b)}`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

function readText(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8').replace(/^﻿/, '');
}

// Returns the sorted findings (strings) and the counts. Throws UsageError / ConfigError for a bad config.
function check(root) {
  const web = loadConfig(root);
  const affected = loadAffectedConfig(root);
  const palette = readPalette(root);
  const findings = [...malformedLines(palette)];

  const globals = [...affected.globalBase, ...affected.tokens, `${web.style}/tokens.css`];
  const isGlobal = (p) => matchEntry(globals, p) !== null;

  // Ownership from every sample of every element, read once.
  const owned = new Map(); // ID -> Set of classes
  const samples = new Set();
  // Only an element's OWN samples are its files (UI-WEB-99); `states` is the resolved list that also carries the
  // base chain's samples, which the base owns and the derived element reaches through its chain (UI-WEB-101).
  for (const el of palette.elements.values()) for (const s of el.ownStates) samples.add(s.sample);
  const rootsOfFile = new Map(); // sample path -> [{id, classes}] of its data-ds nodes (an unparseable sample has no entry)
  for (const rel of [...samples].sort(cmp)) {
    let scan;
    try {
      scan = scanSample(readText(root, rel));
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      findings.push(`UNPARSEABLE ${rel}: ${e.message}`);
      continue;
    }
    rootsOfFile.set(rel, scan.roots);
    for (const [id, set] of scan.owned) {
      if (!owned.has(id)) owned.set(id, new Set());
      for (const c of set) owned.get(id).add(c);
    }
  }

  // The classes an element may style: its own plus those of every element of its base chain (UI-WEB-101), never
  // those of a derived element, so ownership flows down the chain only. The visited set ends a cycle (the
  // linkage check reports it).
  const mineOf = (id) => {
    const mine = new Set();
    const visited = new Set();
    for (let cur = id; cur && !visited.has(cur) && palette.elements.has(cur); ) {
      visited.add(cur);
      for (const c of owned.get(cur) || []) mine.add(c);
      const ext = palette.elements.get(cur).extends;
      cur = ext === null ? null : ext.base;
    }
    return mine;
  };

  // The base chain of an element, itself first, walked as far as it resolves (UI-WEB-105).
  const chainOf = (id) => {
    const chain = [];
    for (let cur = id; cur && !chain.includes(cur) && palette.elements.has(cur); ) {
      chain.push(cur);
      const ext = palette.elements.get(cur).extends;
      cur = ext === null ? null : ext.base;
    }
    return chain;
  };

  // The root nodes of every element's OWN samples (UI-WEB-110): [{sample, classes}], one entry per data-ds node of
  // that ID, or one empty entry for a sample with none. `null` when a sample of it did not parse: the check then
  // cannot judge its root class, and the UNPARSEABLE finding already stands.
  const sampleRoots = new Map();
  for (const [id, el] of palette.elements) {
    const list = [];
    let known = true;
    for (const rel of [...new Set(el.ownStates.map((s) => s.sample))].sort(cmp)) {
      const all = rootsOfFile.get(rel);
      if (all === undefined) { known = false; continue; }
      const mineRoots = all.filter((r) => r.id === id);
      if (mineRoots.length === 0) list.push({ sample: rel, classes: new Set() });
      for (const r of mineRoots) list.push({ sample: rel, classes: r.classes });
    }
    sampleRoots.set(id, known ? list : null);
  }
  // The classes carried by the root node of every sample of the element; an element with no sample has none.
  const rootClassesOf = (id) => {
    const list = sampleRoots.get(id);
    if (list === null) return null;
    if (list.length === 0) return new Set();
    return new Set([...list[0].classes].filter((c) => list.every((r) => r.classes.has(c))));
  };

  // The stylesheets an element answers for, scanned once. `styles` is the resolved list, so it also holds the
  // stylesheets of the base chain; those are the bases' own and are checked under their own element (a base sheet
  // judged as the derived element's would fail its scope root).
  const sheetsOf = new Map(); // ID -> [rel]
  const scans = new Map(); // rel -> {scan} | {error}
  for (const id of [...palette.elements.keys()].sort(cmp)) {
    const ext = palette.elements.get(id).extends;
    const base = ext === null ? undefined : palette.elements.get(ext.base);
    const inherited = new Set(base ? base.styles : []);
    const list = [];
    for (const rel of palette.elements.get(id).styles) {
      if (inherited.has(rel)) continue;
      if (!rel.endsWith('.css') || rel.endsWith('.inline.css') || isGlobal(rel)) continue;
      list.push(rel);
      if (scans.has(rel)) continue;
      try {
        scans.set(rel, { scan: scanCss(readText(root, rel)) });
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        scans.set(rel, { error: e.message });
      }
    }
    sheetsOf.set(id, list);
  }

  // The root class each element's scope root names (UI-WEB-114): class -> Map ID -> the stylesheet that names it.
  const namedBy = new Map();
  for (const [id, list] of sheetsOf) {
    for (const rel of list) {
      const s = scans.get(rel);
      if (s.scan === undefined) continue;
      for (const b of s.scan.blocks) {
        if (b.depth !== 0 || b.statement || b.at !== 'scope') continue;
        const p = parseScopePrelude(b.raw);
        const st = p.root === null ? null : scopeRootState(p.root, id);
        // Only a class that is a root class of the element (UI-WEB-110) counts: any other is the scope rule's finding.
        if (st === null || st.third === null || !(rootClassesOf(id) || new Set()).has(st.third)) continue;
        if (!namedBy.has(st.third)) namedBy.set(st.third, new Map());
        namedBy.get(st.third).set(id, rel);
      }
    }
  }

  // UI-WEB-112: the root node of a sample of F that carries the root class of an element E outside the base chain of F.
  // One line per sample, F, class and E, even when a sample holds several root nodes of F.
  const rootClassLines = new Set();
  for (const id of [...palette.elements.keys()].sort(cmp)) {
    const chain = chainOf(id);
    for (const { sample, classes } of sampleRoots.get(id) || []) {
      for (const cls of classes) {
        for (const [other, rel] of namedBy.get(cls) || []) {
          if (chain.includes(other)) continue;
          const line = `ROOTCLASS ${sample} ${id}: the root node carries the class ".${cls}", the root class of ${other} (the third scope selector of ${rel}), but ${other} is not in the base chain of ${id}, so the styles of ${other} would apply to ${id}`;
          if (!rootClassLines.has(line)) { rootClassLines.add(line); findings.push(line); }
        }
      }
    }
  }

  let sheets = 0;
  for (const id of [...palette.elements.keys()].sort(cmp)) {
    const mine = mineOf(id);
    const ctx = {
      rootClasses: rootClassesOf(id),
      extendedBy: [...palette.elements.keys()].filter((o) => { const e = palette.elements.get(o).extends; return e !== null && e.base === id; }).sort(cmp),
    };
    for (const rel of sheetsOf.get(id)) {
      sheets++;
      const s = scans.get(rel);
      if (s.scan === undefined) {
        findings.push(`UNPARSEABLE ${rel}: ${s.error}`);
        continue;
      }
      for (const p of scopeProblems(s.scan.blocks, id, ctx)) findings.push(`SCOPE ${rel} ${id}: ${p}`);
      const preludes = s.scan.found;
      const seen = new Set();
      for (const { selector, classes } of preludes) {
        for (const cls of classes) {
          if (mine.has(cls)) continue;
          const owners = [...owned.keys()].filter((o) => o !== id && owned.get(o).has(cls)).sort(cmp);
          const line = `OWNERSHIP ${rel} ${id}: selector "${selector}" uses class ".${cls}" owned by ${owners.join(', ')}`;
          if (owners.length > 0 && !seen.has(line)) { seen.add(line); findings.push(line); }
        }
      }
    }
  }
  return { findings: findings.sort(cmp), sheets, samples: samples.size };
}

// Prints the findings and returns the exit code of a run; a bad config throws and the caller exits 2.
function run(root) {
  const r = check(root);
  if (r.findings.length > 0) {
    process.stdout.write(r.findings.join('\n') + '\n');
    return 1;
  }
  process.stdout.write(`ui-web-class-ownership: OK (${r.sheets} element stylesheets, ${r.samples} samples)\n`);
  return 0;
}

function main() {
  try {
    let root = process.cwd();
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--root') {
        if (i + 1 >= argv.length) throw new UsageError('option --root needs a directory');
        root = path.resolve(argv[++i]);
      } else {
        throw new UsageError(`unknown argument ${argv[i]}`);
      }
    }
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(root)} is not a directory`);
    process.exitCode = run(root);
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`ui-web-class-ownership: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { check, run, ownedClasses, scanSample, rulePreludes, scanCss, scopeProblems, classesOf, preprocess, trimCss, endsWithName, decodeIdent, asciiLower, canonicalCss, CSS_ESCAPE, CSS_IDENT, ParseError, readTag, htmlTrim, htmlTokens, HTML_SPACE, VOID, RAW_TEXT };
