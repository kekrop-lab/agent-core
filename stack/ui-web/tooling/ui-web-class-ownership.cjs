#!/usr/bin/env node
// ui-web-class-ownership.cjs — an element stylesheet never targets a class owned by another element
// (facts UI-WEB-74..88 and UI-WEB-552..557; the static enforcement of UI-WEB-70).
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
// Not caught (UI-WEB-81): a selector by attribute, a class that appears in no sample, the names that stay global by nature (@keyframes,
// @font-face), and a reach into a palette element by a class from a screen or a layout stylesheet (UI-WEB-557: a screen defines generic class
// names of its own, so the class rule is not applied to it).
//
// Tag selectors (UI-WEB-552..556), by the same scanner and the same helpers as the classes: in an element stylesheet a type selector that names a
// custom element (the name contains a `-`) is a finding wherever it stands, inside :is() :where() :not() :has(), the selector after `of` in
// :nth-child(), a nested rule and an at-rule included, the host tag of the element itself too (it addresses its root by :scope); a native tag never
// is. The check also reads the `.css` files below the `design/` folder of every screen and layout (found by the entity discovery), but the
// `*.inline.css` copies and the global stylesheets: there a finding is a palette tag in a compound that a descendant or a child combinator follows
// (`app-x-tab > div`; a tag anywhere inside an argument of :has() or :not() is none, :is() :where() and `of` count as the compound that holds them), so a screen may place an element (`app-x-page > app-sheet-frame`). A palette tag is a custom-element name that stands, in a
// state sample of a base element or a block (the samples read for the classes, once), on a node that carries `data-ds` or on a host that wraps
// one; its owner is the ID in that `data-ds`. A rule nested in a rule is judged as the selector it makes with its parent. Names are compared
// ASCII case-insensitive with the escapes decoded and the namespace prefix dropped; the cost is linear in the text read.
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
// Clipping rule (UI-WEB-558 to UI-WEB-563): a rule of an element stylesheet that cuts text, that is, sets `text-overflow` to a value other than
// `clip` or `line-clamp` or `-webkit-line-clamp` to a value other than `none` (a CSS-wide keyword clips nothing; `auto` and `var(--x)` clip, since a
// value is not resolved), is a finding unless the passport of the element lists its selector in the optional key `clipped` with a reason
// (UI-PAL-28). One finding for each stylesheet and selector, naming each property once in byte order. A selector of an entry and that of a rule
// are the same after the white-space and escape normalisation of ui-entities.cjs (the one function that also judges a duplicate entry), and one
// entry covers every rule with that selector, those inside @media and the other at-rules too. An entry that names no clipping rule in a
// stylesheet of the element is a finding. Each element answers for its own stylesheets and its own list: a base rule is declared at the base
// (UI-WEB-561), and an element with a stylesheet that does not parse gets no stale-entry finding, since its rules are not known. Not judged
// (UI-WEB-562): `white-space: nowrap` with `overflow: hidden`, the visually-hidden technique and the closed popover.
//
// Findings, one per line on stdout, sorted:
//   OWNERSHIP <stylesheet> <ID>: selector "<selector>" uses class ".<name>" owned by <ID>[, <ID>]
//   TAGSEL <stylesheet> <ID>: selector "<selector>" uses custom element "<tag>"    an element stylesheet (UI-WEB-552)
//   TAGSEL <stylesheet> <entity path>: selector "<selector>" goes inside palette element "<tag>" owned by <ID>[, <ID>]
//                                       a screen or layout stylesheet (UI-WEB-553)
//   SCOPE <stylesheet> <ID>: <what is wrong>[ (line N)]   the scope rule (UI-WEB-85, UI-WEB-86, UI-WEB-111)
//   ROOTCLASS <sample> <ID>: <what is wrong>   a sample root carrying a root class it must not (UI-WEB-112)
//   CLIPPING <stylesheet> <ID>: selector "<selector>" clips text with <property>; let the text wrap or declare the place in clipped   (UI-WEB-558)
//   CLIPPED <spec> <ID>: selector "<selector>" names no clipping rule in a stylesheet of <ID>; remove the entry   (UI-WEB-560)
//   UNPARSEABLE <file>: <reason>        a stylesheet or sample the parser rejects (UI-WEB-80)
//   MALFORMED <spec>: <reason>          a spec the palette reader rejects, a pointer to a missing file included
//   FRAME <file>: <what is wrong>       the frame stylesheet rules (UI-WEB-621 to UI-WEB-625, the section "The frame stylesheet" below)
// Exit: 0 clean; 1 findings; 2 usage error or bad config. The parsers are dependency-free on purpose: the
// check needs no npm install, and the shipped stylelint only judges values (UI-WEB-13).

'use strict';

const fs = require('fs');
const path = require('path');
const { readPalette, malformedLines, cmp, UsageError } = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { normaliseSelector } = require('../../ui/tooling/ui-entities.cjs');
const { loadConfig: loadAffectedConfig, matchEntry } = require('../../ui/tooling/ui-affected.cjs');
const { loadConfig: loadLinkageConfig } = require('../../ui/tooling/ui-linkage.cjs');
const { scanJsx, ScanError } = require('../../ui/tooling/ui-composition.cjs');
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

// One tag at `i` (text[i] === '<' and a name follows): returns {name, rawName, attrs, selfClosing, end, spans}; `name` is lower case, `rawName` as written. An attribute
// value or a tag that runs to the end of the text is a parse error, never a quiet cut. `spans` lists every attribute as
// written, in order: {name (lower-case), start, end, valueStart, valueEnd}, offsets into `text`; the value offsets include its
// quotes and both sit at the end of the name for an attribute with no value; the markup scanner of ui-web-markup.cjs edits tags with them.
function readTag(text, i) {
  let j = i + 1;
  const nameStart = j;
  while (j < text.length && !/[\t\n\f\r />]/.test(text[j])) j++;
  const rawName = text.slice(nameStart, j);
  const name = rawName.toLowerCase();
  const attrs = new Map();
  const spans = [];
  let selfClosing = false;
  for (;;) {
    while (j < text.length && HTML_SPACE.test(text[j])) j++;
    if (j >= text.length) throw new ParseError(`the tag <${name}> is not closed`);
    if (text[j] === '>') return { name, rawName, attrs, selfClosing, end: j + 1, spans };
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

// Returns {owned, roots, tags}: `owned` is the Map owner ID -> Set of classes; `roots` is [{id, classes}] for every
// `data-ds` node (the root node of an element, UI-WEB-74), in document order; `tags` is [{name, owner}] for every palette tag
// of the sample (UI-WEB-554): a custom-element name (it contains a `-`) on a node that carries `data-ds`, or on a node without
// one whose only element child carries it (a host that wraps its root). `owner` is the ID that `data-ds` names, whatever the
// sample the node stands in; `name` has its ASCII letters folded and nothing else, as HTML names a tag.
function scanSample(text) {
  const owned = new Map();
  const roots = [];
  const tags = [];
  // Open elements: the owner (nearest data-ds ancestor-or-self ID, or null) is inherited from the parent. `ds` is the ID of its own
  // `data-ds`; `kids` counts its element children and `only` is the first one while it is the only one.
  const stack = [{ name: '#root', owner: null, raw: '', ds: null, kids: 0, only: null }];
  // A node that closes (by its end tag, by an end tag of an ancestor or at the end of the text) without a `data-ds` of its own
  // and with exactly one element child that has one is a host around a root.
  const closed = (f) => {
    if (f.ds === null && f.kids === 1 && f.only !== null && f.only.ds !== null && f.raw.includes('-')) tags.push({ name: asciiLower(f.raw), owner: f.only.ds });
  };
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
        if (stack[k].name === name) {
          for (let m = stack.length - 1; m >= k; m--) closed(stack[m]);
          stack.length = k;
          break;
        }
      }
      i = close + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(text[lt + 1] || '')) { i = lt + 1; continue; } // a bare "<" in text
    const tag = readTag(text, lt);
    const parent = stack[stack.length - 1];
    let owner = parent.owner;
    let ds = null;
    if (tag.attrs.has('data-ds')) {
      const id = htmlTrim(tag.attrs.get('data-ds')).split('@')[0];
      if (id !== '') {
        owner = id;
        ds = id;
        roots.push({ id, classes: new Set(htmlTokens(tag.attrs.get('class'))) });
        if (tag.rawName.includes('-')) tags.push({ name: asciiLower(tag.rawName), owner: id });
      }
    }
    parent.kids++;
    parent.only = parent.kids === 1 ? { ds } : null;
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
    stack.push({ name: tag.name, owner, raw: tag.rawName, ds, kids: 0, only: null });
  }
  for (let m = stack.length - 1; m > 0; m--) closed(stack[m]);
  return { owned, roots, tags };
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

// ---------------------------------------------------------------------------
// Type selectors (UI-WEB-552..556)
// ---------------------------------------------------------------------------

// The pseudo-class functions whose argument is a selector list, by their decoded lower-case name. `is` stands for the ones that match the
// element itself against the list (`:where`, the legacy `:matches` and `:-webkit-any`, `:host()`, `::slotted()`); `not` and `has` are the
// two the screen rule leaves alone in the last compound (UI-WEB-553); `of` is the selector after `of` in `:nth-child(2n+1 of <list>)`.
// Every other function (`:lang()`, `:dir()`, `:nth-of-type()`, `:state()`, `::part()`, an unknown one) holds no selector and is skipped whole.
const SELECTOR_FUNCTION = new Map([
  ['is', 'is'], ['where', 'is'], ['matches', 'is'], ['any', 'is'], ['-webkit-any', 'is'], ['-moz-any', 'is'],
  ['host', 'is'], ['host-context', 'is'], ['slotted', 'is'],
  ['not', 'not'], ['has', 'has'], ['nth-child', 'of'], ['nth-last-child', 'of'],
]);
const IDENT_STICKY = new RegExp(CSS_IDENT, 'ys');
const TYPE_START = /[A-Za-z_\\\u0080-￿-]/;
const isCssSpace = (c) => c === ' ' || c === '\t' || c === '\n';

// The identifier that starts at `at`, as {text, end}, or null.
function identAt(text, at) {
  IDENT_STICKY.lastIndex = at;
  const m = IDENT_STICKY.exec(text);
  return m === null ? null : { text: m[0], end: at + m[0].length };
}

// The offset after the `)` that closes the `(` at `open`; strings, escapes and brackets are skipped. The end of the text when it is not closed.
function skipGroup(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      i++;
    } else if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c; i += text[i] === '\\' ? 2 : 1);
    } else if (c === '[') {
      let q = null;
      for (i++; i < text.length && (q !== null || text[i] !== ']'); i += text[i] === '\\' ? 2 : 1) {
        if (q !== null) { if (text[i] === q) q = null; } else if (text[i] === '"' || text[i] === "'") q = text[i];
      }
    } else if (c === '(') {
      depth++;
    } else if (c === ')' && --depth === 0) {
      return i + 1;
    }
  }
  return text.length;
}

// Flattens a rope (a tree of arrays, so that a name reaches every ancestor of its function without being copied up level by level) into a Set.
function flattenRope(root) {
  const out = new Set();
  const todo = [root];
  while (todo.length > 0) {
    const r = todo.pop();
    for (const t of r.t) out.add(t);
    for (const k of r.k) todo.push(k);
  }
  return out;
}

// The type selectors of ONE complex selector (no top-level comma): one pass over the text and an explicit stack of the selector functions that
// are open, so a deep nesting costs neither recursion nor a second read. `accept(name)` says which names are collected (a name folded as CSS
// folds it in an HTML document: escapes decoded, ASCII letters lower-cased, a namespace prefix dropped, UI-WEB-556). Returns
//   all      Set of the names that stand anywhere in the selector, inside the arguments of its functions included (UI-WEB-552)
//   before   Set of the names that count whatever follows the selector (UI-WEB-553): a name in a compound that a descendant or a child
//            combinator follows, in the compound itself and in the arguments of :is(), :where() and the selector after `of` (those of the
//            argument judged as a selector of their own). A sibling combinator (+, ~, ||) puts nothing of its compound in; nothing inside an
//            argument of :not() or :has() is collected, in any compound
//   tail     Set of the names that count too when a descendant or a child combinator follows the selector: the names of its last compound(s)
//   ampB / ampT / ampTail   how a `&` reaches the parent of a nested rule: ampB, the names of the parent that precede a combinator of its
//            own count; ampT, its tail counts (a `&` in a compound that a descendant or a child combinator follows); ampTail, its tail is
//            the tail of this selector (a `&` in the last compound). A `&` only inside :not() or :has() sets none of them, but ampSeen
//   leading / leadInside   whether the selector starts with a combinator, and whether that is a child one (false: a sibling one; a selector
//            with none is joined to its parent by a descendant combinator)
function selectorTags(sel, accept) {
  const newCompound = () => ({ n: 0, tags: [], kids: [], amp: false });
  const rope = () => ({ t: [], k: [] });
  const newFrame = (kind) => ({ kind, all: rope(), before: rope(), tail: rope(), ampB: false, ampT: false, ampTail: false, ampSeen: false, lead: true, leading: false, closedAny: false, cur: newCompound() });
  const top = newFrame('top');
  const stack = [top];
  let f = top;
  // A compound is complete: a descendant or a child combinator follows it (`inside`), another combinator does, or it ends its selector in this
  // frame (`last`).
  const closeCompound = (last, inside) => {
    const c = f.cur;
    if (c.n === 0) return;
    f.closedAny = true;
    for (const t of c.tags) {
      f.all.t.push(t);
      if (last) f.tail.t.push(t);
      else if (inside) f.before.t.push(t);
    }
    for (const kid of c.kids) {
      f.all.k.push(kid.all);
      // The reference (lightningcss) does not count a `&` in the list after `of` as the nesting selector of the rule: it still joins the parent in
      // front, so such a `&` sets the flags below but not ampSeen.
      if (kid.kind !== 'of') f.ampSeen = f.ampSeen || kid.ampSeen;
      // What an argument of :not() or :has() holds only conditions the node: it counts for nothing, a `&` in it included.
      if (kid.kind === 'not' || kid.kind === 'has') continue;
      f.before.k.push(kid.before);
      if (last) f.tail.k.push(kid.tail);
      else if (inside) f.before.k.push(kid.tail);
      f.ampB = f.ampB || kid.ampB;
      f.ampT = f.ampT || kid.ampT || (kid.ampTail && !last && inside);
      f.ampTail = f.ampTail || (kid.ampTail && last);
    }
    if (c.amp) {
      f.ampSeen = true;
      f.ampB = true;
      if (last) f.ampTail = true;
      else if (inside) f.ampT = true;
    }
    f.cur = newCompound();
  };
  const popFrame = () => {
    closeCompound(true, false);
    stack.pop();
    const parent = stack[stack.length - 1];
    parent.cur.kids.push(f);
    parent.cur.n++;
    f = parent;
  };
  // A type selector (with the optional namespace prefix) at `i`: returns the offset after it, or -1 when none stands there.
  const typeAt = (i) => {
    let j = i;
    const piece = (at) => (sel[at] === '*' ? { text: '*', end: at + 1 } : (TYPE_START.test(sel[at] || '') ? identAt(sel, at) : null));
    let name = null;
    if (sel[j] === '|' && sel[j + 1] !== '|' && sel[j + 1] !== '=') {
      name = piece(j + 1);
    } else {
      const first = piece(j);
      if (first !== null && sel[first.end] === '|' && sel[first.end + 1] !== '|' && sel[first.end + 1] !== '=') {
        name = piece(first.end + 1);
        if (name === null) name = first;
      } else {
        name = first;
      }
    }
    if (name === null) return -1;
    if (name.text !== '*') {
      const tag = asciiLower(decodeIdent(name.text));
      if (accept(tag)) f.cur.tags.push(tag);
    }
    f.cur.n++;
    return name.end;
  };
  const n = sel.length;
  let i = 0;
  while (i < n) {
    const c = sel[i];
    // A type selector can only stand first in a compound.
    if (f.cur.n === 0 && (c === '*' || c === '|' || TYPE_START.test(c))) {
      const end = typeAt(i);
      if (end >= 0) { i = end; continue; }
    }
    if (isCssSpace(c)) {
      let j = i;
      while (j < n && isCssSpace(sel[j])) j++;
      const d = sel[j];
      // White space between two compounds is the descendant combinator; next to another combinator, a comma or the end it is nothing.
      if (j < n && d !== '>' && d !== '+' && d !== '~' && d !== ',' && d !== ')' && !(d === '|' && sel[j + 1] === '|')) closeCompound(false, true);
      i = j;
    } else if (c === '>' || c === '+' || c === '~') {
      if (f === top && !f.closedAny && f.cur.n === 0) { f.lead = c === '>'; f.leading = true; }
      closeCompound(false, c === '>');
      i++;
    } else if (c === '|' && sel[i + 1] === '|') {
      closeCompound(false, false);
      i += 2;
    } else if (c === ',') {
      closeCompound(true, false);
      i++;
    } else if (c === ')') {
      if (stack.length > 1) popFrame();
      i++;
    } else if (c === '.' || c === '#') {
      const id = identAt(sel, i + 1);
      i = id === null ? i + 1 : id.end;
      f.cur.n++;
    } else if (c === '[') {
      let q = null;
      i++;
      while (i < n && (q !== null || sel[i] !== ']')) {
        if (q !== null) { if (sel[i] === q) q = null; } else if (sel[i] === '"' || sel[i] === "'") q = sel[i];
        i += sel[i] === '\\' ? 2 : 1;
      }
      i++;
      f.cur.n++;
    } else if (c === ':') {
      let j = i + 1;
      if (sel[j] === ':') j++;
      const name = identAt(sel, j);
      f.cur.n++;
      if (name === null) { i = j; continue; }
      if (sel[name.end] !== '(') { i = name.end; continue; }
      const kind = SELECTOR_FUNCTION.get(asciiLower(decodeIdent(name.text)));
      let inner = name.end + 1;
      let open = kind !== undefined;
      if (kind === 'of') {
        // `:nth-child(<an+b> of <list>)`: the list starts after the first identifier `of`; with none, or past a nested parenthesis, there is no list.
        open = false;
        for (let k = inner; k < n && sel[k] !== '(' && sel[k] !== ')'; ) {
          const id = identAt(sel, k);
          if (id !== null && asciiLower(decodeIdent(id.text)) === 'of') { inner = id.end; open = true; break; }
          k += id === null ? 1 : id.text.length;
        }
      }
      if (open) {
        const frame = newFrame(kind);
        stack.push(frame);
        f = frame;
        i = inner;
      } else {
        i = skipGroup(sel, name.end);
      }
    } else if (c === '&') {
      f.cur.amp = true;
      f.cur.n++;
      i++;
    } else if (c === '(') {
      i = skipGroup(sel, i);
      f.cur.n++;
    } else if (c === '"' || c === "'") {
      for (i++; i < n && sel[i] !== c; i += sel[i] === '\\' ? 2 : 1);
      i++;
      f.cur.n++;
    } else {
      i += c === '\\' ? 2 : 1;
      f.cur.n++;
    }
  }
  while (stack.length > 1) popFrame();
  closeCompound(true, false);
  return { all: flattenRope(top.all), before: flattenRope(top.before), tail: flattenRope(top.tail), ampB: top.ampB, ampT: top.ampT, ampTail: top.ampTail, ampSeen: top.ampSeen, leading: top.leading, leadInside: top.lead };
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
const COMMENT_MARK_SPACED_G = / \uE000 /g; // the mark with the two spaces that scanCss writes around it

const EMPTY_SET = new Set();
// The union of sets that are never changed afterwards: the one non-empty set itself when it is the only one (no copy), else a new set.
function mergeSets(sets) {
  const live = sets.filter((x) => x.size > 0);
  if (live.length === 0) return EMPTY_SET;
  if (live.length === 1) return live[0];
  const out = new Set();
  for (const x of live) for (const t of x) out.add(t);
  return out;
}
const KEYFRAMES_RE = /^(?:-[a-z]+-)?keyframes$/;

// Scans a stylesheet once. Returns `found` ([{selector, classes}] for every rule prelude, at any depth),
// `blocks` ([{prelude, depth, line}] for every block-opening prelude; depth 0 is the top level) and `tagHits`
// ([{selector, tag}], one entry for each selector as written and tag, in the order of the text; empty without `tagMode`).
// `tagMode` is null (no tag is read), 'element' (UI-WEB-552: every custom element, the name contains a `-`, wherever it stands in a selector
// of a style rule) or a Map whose keys are the palette tags (UI-WEB-553: a palette tag in a compound that a descendant or a child combinator follows). In the second
// form a rule nested in a rule (CSS nesting, an at-rule between them allowed) is judged as the selector it makes with its parent: the
// parent is joined by a descendant combinator unless the nested selector starts with another combinator or holds a `&`; a `&` only inside :not() or :has() takes nothing from the parent and passes nothing on. Nothing is read in a @keyframes block
// or in the prelude of an at-rule (the root and the limit of @scope are the scope rule's, UI-WEB-86). `events`, when given, receives the structure of
// the stylesheet in the order of the text: {open: prelude, at}, {statement: prelude} (a declaration or an at-rule with no block) and {close: true}.
function scanCss(source, tagMode = null, events = null) {
  const { text: css, nl } = preprocess(source);
  const found = [];
  const blocks = [];
  const frames = []; // per open block, what the clipping reader needs (clipFrame)
  const clips = []; // [{selector, property}] for every declaration that clips text (UI-WEB-559)
  const tagHits = [];
  // One entry for each open block: {skip, node}; `node` is the tag sets of the nearest enclosing style rule ({before, tail}, palette form only).
  const open = [];
  const accept = tagMode === null ? null : (tagMode === 'element' ? (name) => name.includes('-') : (name) => tagMode.has(name));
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
    // A comment is ONE space here, as `blankComments` of ui-entities.cjs makes it for an entry: the mark with its two spaces would be three, and
    // after a hex escape the one space that ends the escape would leave the other two, so a rule and its entry would get different keys.
    buf = buf.replace(COMMENT_MARK_SPACED_G, ' ');
    const prelude = trimCss(buf);
    const from = bufFrom;
    buf = '';
    bufFrom = -1;
    // A block-opening prelude at any depth, and a top-level statement at-rule (`@import ...;`, `@layer a;`): the
    // latter is no block but is judged by the same "outside the block" rule (UI-WEB-84).
    const statement = !opensBlock && depthBlocks === 0 && prelude.startsWith('@');
    // The name of the at-rule, decoded (`@\73 cope` is `scope`), or null for a rule that is no at-rule: parsed once, here, for every reader of the blocks.
    const at = prelude.startsWith('@') ? atKeyword(prelude) : null;
    if (opensBlock) clipFrame(frames, prelude, at);
    else clipDeclaration(frames, prelude, clips);
    if (events !== null) {
      if (opensBlock) events.push({ open: prelude, at: at === null ? null : at.name });
      else if (prelude !== '') events.push({ statement: prelude });
    }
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
    if (!opensBlock) return null;
    const up = open.length > 0 ? open[open.length - 1] : null;
    const entry = { skip: up !== null && up.skip, node: up === null ? null : up.node };
    if (at !== null && KEYFRAMES_RE.test(at.name)) entry.skip = true;
    // The prelude of an at-rule is no selector, except `@scope (<root>) to (<limit>)`, which holds two.
    if (prelude === '') return entry;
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
    if (accept !== null && !entry.skip && !prelude.startsWith('@')) {
      const selectors = splitSelectors(body);
      const beforeOwn = [];
      const tailOwn = [];
      const parent = entry.node === null ? { before: EMPTY_SET, tail: EMPTY_SET } : entry.node;
      for (const selector of selectors) {
        const r = selectorTags(selector, accept);
        if (tagMode === 'element') {
          for (const tag of r.all) tagHits.push({ selector, tag });
          continue;
        }
        // A nested selector reaches its parent through its `&`; one that starts with a combinator, or has no `&` at all (not even one hidden in a
        // :not() or :has()), is relative: the parent comes first, joined by the leading combinator or by a descendant one. A top-level rule has no parent.
        let ampB = r.ampB;
        let ampT = r.ampT;
        if (r.leading || !r.ampSeen) { ampB = true; ampT = ampT || r.leadInside; }
        const before = mergeSets([r.before, ampB ? parent.before : EMPTY_SET, ampT ? parent.tail : EMPTY_SET]);
        beforeOwn.push(before);
        tailOwn.push(mergeSets([r.tail, r.ampTail ? parent.tail : EMPTY_SET]));
        for (const tag of before) tagHits.push({ selector, tag });
      }
      if (tagMode !== 'element') entry.node = { before: mergeSets(beforeOwn), tail: mergeSets(tailOwn) };
    }
    return entry;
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
      open.push(flush(true));
      depthBlocks++;
      i++;
    } else if (c === '}') {
      if (--depthBlocks < 0) throw new ParseError('an unmatched "}"');
      flush(false);
      if (events !== null) events.push({ close: true });
      frames.pop();
      open.pop();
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
  return { found, blocks, clips, tagHits };
}

const rulePreludes = (css) => scanCss(css).found;

// ---------------------------------------------------------------------------
// Declared clipping (UI-WEB-558..561)
// ---------------------------------------------------------------------------

// The CSS-wide keywords (UI-WEB-559): a value that is one of them clips nothing by itself.
const CSS_WIDE = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);
// The properties that cut text, each with the one value that does not cut (UI-WEB-559). A name is compared decoded and ASCII-lower-case, so a
// custom property such as `--text-overflow` is no clipping property.
const CLIP_OFF = new Map([['text-overflow', 'clip'], ['line-clamp', 'none'], ['-webkit-line-clamp', 'none']]);
const KEYFRAMES = /^(?:-[a-z]+-)?keyframes$/;
const CUSTOM_DECL = new RegExp(`^(${CSS_IDENT})[ \\t\\n]*:`, 's');
const IMPORTANT_TAIL = new RegExp(`^[ \\t\\n]*(${CSS_IDENT})[ \\t\\n]*$`, 's');

// Called by scanCss for every block that opens: records which style rule the declarations of this block belong to. A style rule is its own
// selector text; a block that is no style rule (an at-rule such as `@media`, `@supports` or `@scope`, or a bare block) adds none, so its
// declarations belong to the style rule around it, and a rule written under CSS nesting belongs to itself (UI-WEB-559). The blocks of a
// keyframes rule are no style rules at all: `from`, `to` and the percentages are no selectors.
function clipFrame(frames, prelude, at) {
  const up = frames.length === 0 ? null : frames[frames.length - 1];
  // `--foo: { ... }` is the value of a custom property, one declaration: no rule, and nothing inside it is judged (UI-WEB-564).
  const custom = CUSTOM_DECL.exec(prelude);
  if (custom !== null && decodeIdent(custom[1]).startsWith('--')) { frames.push({ rule: null, kf: true }); return; }
  const kf = (up !== null && up.kf) || (at !== null && KEYFRAMES.test(at.name));
  const inherits = prelude === '' || prelude.startsWith('@');
  const rule = kf ? null : (inherits ? (up === null ? null : up.rule) : squeezeCss(prelude));
  frames.push({ rule, kf });
}

// The tokens of a declaration value, split on the white space of CSS outside parentheses and strings; an escape belongs to its token, a hex
// escape with the one white-space character that ends it (`\65 llipsis` is one token). One linear scan.
function valueTokens(value) {
  const out = [];
  const space = (c) => c === ' ' || c === '\t' || c === '\n';
  const hex = (c) => c !== undefined && /[0-9a-fA-F]/.test(c);
  let from = -1;
  let parens = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (from < 0) {
      if (space(c)) continue;
      from = i;
    }
    if (c === '\\') {
      if (hex(value[i + 1])) {
        let j = i + 1;
        while (j < i + 7 && hex(value[j])) j++;
        if (space(value[j])) j++;
        i = j - 1;
      } else {
        i++;
      }
    } else if (c === '"' || c === "'") {
      i++;
      while (i < value.length && value[i] !== c) i += value[i] === '\\' ? 2 : 1;
    } else if (c === '(') {
      parens++;
    } else if (c === ')') {
      if (parens > 0) parens--;
    } else if (parens === 0 && space(c)) {
      out.push(value.slice(from, i));
      from = -1;
    }
  }
  if (from >= 0) out.push(value.slice(from));
  return out;
}

// Whether the declaration of `property` (already one of CLIP_OFF) with this value text clips (UI-WEB-559). `!important` is no part of the value.
// `text-overflow` takes up to two values, one for each end of a line, and clips when either does; `line-clamp` is judged as a whole.
function clipsValue(property, raw) {
  let value = trimCss(raw);
  const bang = value.lastIndexOf('!');
  if (bang >= 0) {
    const tail = IMPORTANT_TAIL.exec(value.slice(bang + 1));
    if (tail !== null && asciiLower(decodeIdent(tail[1])) === 'important') value = trimCss(value.slice(0, bang));
  }
  const off = CLIP_OFF.get(property);
  const clips = (text) => { const w = asciiLower(decodeIdent(text)); return w !== off && !CSS_WIDE.has(w); };
  if (property === 'text-overflow') return valueTokens(value).some(clips);
  return value !== '' && clips(value);
}

// Called by scanCss for every statement that is no block: when it is a declaration of a clipping property inside a style rule that clips,
// records the squeezed selector text of the rule and the property.
function clipDeclaration(frames, prelude, clips) {
  if (frames.length === 0 || prelude === '' || prelude.startsWith('@')) return;
  const rule = frames[frames.length - 1].rule;
  if (rule === null) return;
  let colon = -1;
  for (let i = 0; i < prelude.length && colon < 0; i++) {
    if (prelude[i] === '\\') i++;
    else if (prelude[i] === ':') colon = i;
  }
  if (colon < 0) return;
  const property = asciiLower(decodeIdent(trimCss(prelude.slice(0, colon))));
  if (CLIP_OFF.has(property) && clipsValue(property, prelude.slice(colon + 1))) clips.push({ selector: rule, property });
}

// The findings of UI-WEB-558 and UI-WEB-560 for element `id`, whose own stylesheets are `rels` (scanned in `scans`). One CLIPPING line for each
// stylesheet and selector that clips and that no entry of the element names; one CLIPPED line for each entry that names no clipping rule of
// the element. An entry is judged against the own stylesheets only (UI-WEB-561), and not at all when one of them did not parse, because the
// rules of that stylesheet are not known. The selector of an entry and that of a rule go through the one normalisation of the passport reader.
function clippingFindings(id, el, rels, scans) {
  const out = [];
  const entries = new Map(); // normalised selector -> the entry as written
  for (const c of el.clipped || []) entries.set(normaliseSelector(c.selector), c.selector);
  const clipping = new Set();
  let known = true;
  for (const rel of rels) {
    const s = scans.get(rel);
    if (s.scan === undefined) { known = false; continue; }
    const byKey = new Map(); // normalised selector -> Set of property names
    const keyOf = new Map(); // squeezed selector text -> normalised: a rule that repeats is normalised once
    for (const { selector, property } of s.scan.clips) {
      let key = keyOf.get(selector);
      if (key === undefined) { key = normaliseSelector(selector); keyOf.set(selector, key); }
      if (!byKey.has(key)) byKey.set(key, new Set());
      byKey.get(key).add(property);
    }
    for (const [key, props] of byKey) {
      clipping.add(key);
      if (!entries.has(key)) out.push(`CLIPPING ${rel} ${id}: selector "${key}" clips text with ${[...props].sort(cmp).join(', ')}; let the text wrap or declare the place in clipped`);
    }
  }
  if (known) {
    // A finding is one line, so a line break inside the spelling of an entry is written as a space.
    for (const [key, spelled] of entries) if (!clipping.has(key)) out.push(`CLIPPED ${el.path} ${id}: selector "${spelled.replace(/[\r\n\f]+/g, ' ')}" names no clipping rule in a stylesheet of ${id}; remove the entry`);
  }
  return out;
}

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
// The frame stylesheet (UI-WEB-620 to UI-WEB-625)
// ---------------------------------------------------------------------------

// The frame stylesheets that exist: `design/<name>.frame.css` of every entity, `<name>` the name of the entity folder (UI-WEB-620).
function frameSheets(root, entries) {
  const out = new Set();
  for (const e of entries) {
    const rel = `${e.path}/design/${path.posix.basename(e.path)}.frame.css`;
    if (fs.existsSync(path.join(root, ...rel.split('/')))) out.add(rel);
  }
  return out;
}

const sourceOfCopy = (rel) => (rel.endsWith('.inline.css') ? `${rel.slice(0, -'.inline.css'.length)}.css` : rel);
const FRAME_NAMED = /(?:^|\/)([^/]+)\/design\/\1\.frame(?:\.inline)?\.css$/;

// What the reference `ref`, written in the file `from`, names: the frame stylesheet it resolves to; else, only when it resolves to no file, the
// reference itself when it ends as `<name>/design/<name>.frame.css` or its copy does; else null (UI-WEB-623). A `?` or `#` suffix is ignored. `bare` says that a path with no leading `./` is relative too, as
// in CSS; in a script it names a package.
function frameNamed(root, ref, from, frames, bare) {
  const clean = ref.replace(/[?#].*$/s, '');
  if (bare ? !/^(?:\/|[A-Za-z][A-Za-z0-9+.-]*:)/.test(clean) : /^\.\.?\//.test(clean)) {
    const resolved = path.posix.join(path.posix.dirname(from), clean);
    const target = sourceOfCopy(resolved);
    if (frames.has(target)) return target;
    if (fs.existsSync(path.join(root, ...resolved.split('/')))) return null;
  }
  return FRAME_NAMED.test(clean) ? clean : null;
}

// The properties a rule for a palette root may set (UI-WEB-622).
const FRAME_PROPERTIES = /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|margin(?:-.+)?|align-self|justify-self|place-self|order|flex(?:-grow|-shrink|-basis)?|grid-area|grid-(?:row|column)(?:-start|-end)?|inset(?:-.+)?|top|right|bottom|left)$/;
const FRAME_POSITIONS = new Set(['static', 'relative', 'absolute', 'sticky']);
const FRAME_AT_RULES = new Set(['media', 'container', 'supports']);
const LEGACY_PSEUDO_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter']);
// Deeper nesting of selector functions than this is judged a palette compound (a finding), never recursed into.
const MAX_SELECTOR_DEPTH = 32;

const emptyCompound = () => ({ comb: null, body: false, root: false, cls: false, palette: false, pseudo: false, amp: false, ampArg: false, seen: false });

// The compounds of one complex selector, each with the combinator before it (null for a first compound with none), and what each holds. `palette`
// is {classes, tags} of the palette elements. A class in an argument of :is() or :where() makes a wrapper only when every branch ends in one; a
// palette class, tag or `data-ds` in any argument makes a palette compound (UI-WEB-621). So does a `class` attribute selector with any operator,
// which selects by class name, a palette one included, where the name cannot be told.
function compoundsOf(sel, palette, depth = 0) {
  const out = [];
  let cur = emptyCompound();
  let comb = null;
  const close = () => {
    if (!cur.seen) return;
    out.push(cur);
    cur = emptyCompound();
    comb = null;
  };
  const touch = () => {
    if (!cur.seen) { cur.comb = comb; cur.seen = true; }
  };
  const n = sel.length;
  let i = 0;
  while (i < n) {
    const c = sel[i];
    if (isCssSpace(c)) {
      close();
      if (comb === null && out.length > 0) comb = ' ';
      i++;
    } else if (c === '>' || c === '+' || c === '~' || (c === '|' && sel[i + 1] === '|')) {
      close();
      comb = c === '|' ? '||' : c;
      i += c === '|' ? 2 : 1;
    } else if (c === '&') {
      touch();
      cur.amp = true;
      i++;
    } else if (c === '.' || c === '#') {
      touch();
      const id = identAt(sel, i + 1);
      if (id !== null && c === '.') {
        cur.cls = true;
        if (palette.classes.has(decodeIdent(id.text))) cur.palette = true;
      }
      i = id === null ? i + 1 : id.end;
    } else if (c === '[') {
      touch();
      let j = i + 1;
      let q = null;
      while (j < n && (q !== null || sel[j] !== ']')) {
        if (q !== null) { if (sel[j] === q) q = null; } else if (sel[j] === '"' || sel[j] === "'") q = sel[j];
        j += sel[j] === '\\' ? 2 : 1;
      }
      // The attribute name, without its namespace prefix.
      let at = i + 1;
      while (at < j && isCssSpace(sel[at])) at++;
      if (sel[at] === '*') at++;
      let name = identAt(sel, at);
      if (name !== null) at = name.end;
      if (sel[at] === '|' && sel[at + 1] !== '=') name = identAt(sel, at + 1);
      const attribute = name === null ? '' : asciiLower(decodeIdent(name.text));
      if (attribute === 'data-ds' || attribute === 'class') cur.palette = true;
      i = j + 1;
    } else if (c === ':') {
      touch();
      const double = sel[i + 1] === ':';
      const at = i + (double ? 2 : 1);
      const id = identAt(sel, at);
      if (id === null) { i = at; continue; }
      const name = asciiLower(decodeIdent(id.text));
      if (double || LEGACY_PSEUDO_ELEMENTS.has(name)) cur.pseudo = true;
      if (!double && name === 'root') cur.root = true;
      if (sel[id.end] !== '(') { i = id.end; continue; }
      const end = skipGroup(sel, id.end);
      const kind = SELECTOR_FUNCTION.get(name);
      if (kind !== undefined) {
        let inner = sel.slice(id.end + 1, sel[end - 1] === ')' ? end - 1 : end);
        if (kind === 'of') {
          const of = /(?:^|[ \t\n])of(?![A-Za-z0-9_-])/i.exec(inner);
          inner = of === null ? '' : inner.slice(of.index + of[0].length);
        }
        if (depth >= MAX_SELECTOR_DEPTH) {
          cur.palette = true;
        } else {
          const branches = splitSelectors(inner).map((b) => compoundsOf(b, palette, depth + 1)).filter((b) => b.length > 0);
          for (const b of branches) {
            for (const x of b) {
              if (x.palette) cur.palette = true;
              if (x.amp || x.ampArg) cur.ampArg = true;
            }
          }
          if (kind === 'is' && branches.length > 0) {
            const last = branches.map((b) => b[b.length - 1]);
            if (last.every((x) => x.cls)) cur.cls = true;
            if (last.every((x) => x.body)) cur.body = true;
            if (last.some((x) => x.root)) cur.root = true;
          }
        }
      }
      i = end;
    } else if (c === '(') {
      touch();
      i = skipGroup(sel, i);
    } else if (c === '*' || c === '|' || TYPE_START.test(c)) {
      touch();
      // A type selector with its optional namespace prefix: the name is the part after the `|`.
      let j = i;
      let name = null;
      if (c === '*') j++;
      else if (c !== '|') { const id = identAt(sel, j); name = id === null ? null : id.text; j = id === null ? j + 1 : id.end; }
      if (sel[j] === '|' && sel[j + 1] !== '|') {
        j++;
        const id = sel[j] === '*' ? null : identAt(sel, j);
        name = id === null ? null : id.text;
        j = id === null ? j + 1 : id.end;
      }
      if (name !== null) {
        const tag = asciiLower(decodeIdent(name));
        if (tag === 'body') cur.body = true;
        if (palette.tags.has(tag)) cur.palette = true;
      }
      i = Math.max(j, i + 1);
    } else {
      touch();
      i += c === '\\' ? 2 : 1;
    }
  }
  close();
  return out;
}

// What the verdict needs of a complex selector: `bad` (a compound before the last is not allowed there), the last compound, whether the one before
// it is a wrapper, `single` (one compound only) and whether any compound is a palette one. Selectors with the same state are judged alike, so a
// deep nesting of selector lists stays bounded.
const isWrapper = (x) => x.cls && !x.palette;
const allowedCompound = (x) => x.body || x.root || x.cls || x.palette;
const badBefore = (state) => state !== null && (state.bad || !allowedCompound(state.last) || state.last.palette);
function pushCompound(state, x, comb) {
  const last = { body: x.body, root: x.root, cls: x.cls, palette: x.palette, pseudo: x.pseudo, comb };
  return {
    bad: badBefore(state), prevWrapper: state !== null && isWrapper(state.last), single: state === null,
    palette: x.palette || (state !== null && state.palette), last,
  };
}
// The compound `x` that holds `&`, merged with the last compound of the parent selector `p`, after the compounds of `state` when there are any.
function attachParent(state, p, x) {
  const last = {
    body: p.last.body || x.body, root: p.last.root || x.root, cls: p.last.cls || x.cls, palette: p.last.palette || x.palette,
    pseudo: p.last.pseudo || x.pseudo, comb: p.single && state !== null ? (x.comb || ' ') : p.last.comb,
  };
  return {
    bad: p.bad || badBefore(state),
    prevWrapper: p.single ? (state !== null && isWrapper(state.last)) : p.prevWrapper,
    single: p.single && state === null, palette: p.palette || x.palette || (state !== null && state.palette), last,
  };
}

// The states of `selector` under the states of the parent rule (null at the top): a nested rule is judged joined with its parent (UI-WEB-621).
function selectorStates(selector, parents, palette) {
  const compounds = compoundsOf(selector, palette);
  if (compounds.length === 0) return [];
  const relative = !compounds.some((x) => x.amp || x.ampArg);
  const out = new Map();
  for (const p of parents === null ? [null] : parents) {
    let state = relative ? p : null;
    for (const x of compounds) {
      const y = p !== null && x.ampArg ? { ...x, palette: x.palette || p.palette } : x;
      if (p !== null && y.amp) state = attachParent(state, p, y);
      else state = pushCompound(state, y, y.comb || (state === null ? null : ' '));
    }
    out.set(JSON.stringify(state), state);
  }
  return [...out.values()];
}

const allowedState = (s) => !s.bad && allowedCompound(s.last) && (!s.last.palette || (s.last.comb === '>' && s.prevWrapper && !s.last.pseudo));

// The declaration in `text` as {property, value}, or null. The name is decoded; a custom property keeps its case.
function declarationOf(text) {
  let colon = -1;
  for (let i = 0; i < text.length && colon < 0; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === ':') colon = i;
  }
  if (colon < 0) return null;
  const name = decodeIdent(trimCss(text.slice(0, colon)));
  let value = trimCss(text.slice(colon + 1));
  const bang = value.lastIndexOf('!');
  if (bang >= 0 && asciiLower(trimCss(value.slice(bang + 1))) === 'important') value = trimCss(value.slice(0, bang));
  return { property: name.startsWith('--') ? name : asciiLower(name), value };
}

// The lines of one frame stylesheet (UI-WEB-623): `reported` holds the selectors that the tag rule of the screen and layout stylesheets reports,
// which get that line alone.
function frameFindings(rel, events, palette, reported) {
  const bad = new Set(); // selectors that are not allowed
  const sets = new Map(); // selector on a palette element -> Set of the properties it may not set
  const atRules = new Set();
  const stack = []; // per open block: {rules: [{selector, states}] | null, skip}
  const top = () => (stack.length === 0 ? { rules: null, skip: false } : stack[stack.length - 1]);
  const declaration = (rules, text) => {
    const d = declarationOf(text);
    if (d === null || rules === null) return;
    const custom = d.property.startsWith('--');
    for (const { selector, states } of rules) {
      if (states.some((s) => !allowedState(s))) continue;
      if (states.some((s) => s.last.palette)) {
        const ok = d.property === 'position' ? FRAME_POSITIONS.has(asciiLower(decodeIdent(d.value))) : FRAME_PROPERTIES.test(d.property);
        if (ok) continue;
        if (!sets.has(selector)) sets.set(selector, new Set());
        sets.get(selector).add(d.property);
      } else if (!custom && states.some((s) => s.last.root)) {
        bad.add(selector);
      }
    }
  };
  for (const ev of events) {
    if (ev.close) { stack.pop(); continue; }
    const up = top();
    const text = ev.open !== undefined ? ev.open : ev.statement;
    if (up.skip) { if (ev.open !== undefined) stack.push({ rules: null, skip: true }); continue; }
    if (ev.open === undefined) {
      if (text.startsWith('@')) {
        const at = atKeyword(text);
        atRules.add(at === null ? '' : at.name);
      } else declaration(up.rules, text);
      continue;
    }
    const custom = CUSTOM_DECL.exec(text);
    if (custom !== null && decodeIdent(custom[1]).startsWith('--')) {
      // `--x: { ... }` is the value of a custom property, one declaration.
      declaration(up.rules, text);
      stack.push({ rules: null, skip: true });
    } else if (text.startsWith('@')) {
      const allowed = FRAME_AT_RULES.has(ev.at);
      if (!allowed) atRules.add(ev.at === null ? '' : ev.at);
      stack.push({ rules: up.rules, skip: !allowed });
    } else {
      const parents = up.rules === null ? null : [...new Map(up.rules.flatMap((r) => r.states).map((s) => [JSON.stringify(s), s])).values()];
      const rules = [];
      for (const selector of splitSelectors(text)) {
        const states = selectorStates(selector, parents, palette);
        if (states.some((s) => !allowedState(s))) bad.add(selector);
        rules.push({ selector, states });
      }
      stack.push({ rules, skip: false });
    }
  }
  const out = [];
  for (const selector of bad) if (!reported.has(selector)) out.push(`FRAME ${rel}: selector "${selector}" is not allowed in a frame stylesheet`);
  for (const [selector, props] of sets) {
    if (!bad.has(selector) && !reported.has(selector)) out.push(`FRAME ${rel}: selector "${selector}" sets ${[...props].sort(cmp).join(', ')} on a palette element`);
  }
  for (const name of atRules) out.push(`FRAME ${rel}: at-rule "@${name}" is not allowed`);
  return out;
}

// The target of an `@import` statement, or null.
function importTarget(statement) {
  const at = atKeyword(statement);
  if (at === null || at.name !== 'import') return null;
  const rest = trimCss(statement.slice(at.end));
  const m = /^(?:"((?:[^"\\]|\\[^])*)"|'((?:[^'\\]|\\[^])*)')/.exec(rest);
  if (m !== null) return decodeIdent(m[1] === undefined ? m[2] : m[1]);
  const open = rest.indexOf('(');
  if (open < 0 || !endsWithName(rest, open, 'url')) return null;
  const u = /^[ \t\n]*(?:"((?:[^"\\]|\\[^])*)"|'((?:[^'\\]|\\[^])*)'|((?:[^)\\"' \t\n]|\\[^])+))/.exec(rest.slice(open + 1));
  return u === null ? null : decodeIdent(u[1] !== undefined ? u[1] : (u[2] !== undefined ? u[2] : u[3]));
}

// The files below `dir` (repository-relative, `.` for the root) whose name `accept` takes, sorted; `skip` are the folder names left out. A
// symbolic link is not followed.
function filesUnder(root, dir, accept, skip) {
  const out = [];
  const visit = (rel) => {
    let list;
    try { list = fs.readdirSync(path.join(root, ...rel.split('/')), { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      const child = rel === '.' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) { if (!skip.has(e.name)) visit(child); } else if (e.isFile() && accept(e.name)) out.push(child);
    }
  };
  visit(dir);
  return out.sort(cmp);
}

// The stylesheets of UI-WEB-13 that import a frame stylesheet or its copy (UI-WEB-623). A frame stylesheet itself answers by its at-rule line; a
// stylesheet that does not parse is stylelint's to report.
function frameImports(root, web, entries, frames) {
  const dirs = [web.style, ...loadLinkageConfig(root).components, ...entries.map((e) => `${e.path}/design`)];
  const skip = new Set(['node_modules', '.git']);
  const files = new Set(dirs.flatMap((d) => filesUnder(root, d, (n) => n.endsWith('.css') && !n.endsWith('.inline.css'), skip)));
  const out = new Set();
  for (const rel of files) {
    if (frames.has(rel)) continue;
    const events = [];
    try { scanCss(readText(root, rel), null, events); } catch (e) { if (!(e instanceof ParseError)) throw e; continue; }
    for (const ev of events) {
      const ref = ev.statement === undefined ? null : importTarget(ev.statement);
      const named = ref === null ? null : frameNamed(root, ref, rel, frames, true);
      if (named !== null) out.add(`FRAME ${rel}: imports the frame stylesheet ${named}`);
    }
  }
  return [...out];
}

const STORIES_FILE = /\.stories\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
// A literal that names a `.frame.css` or a `.frame.inline.css`, with an optional `?` suffix.
const FRAME_LITERAL = /(["'`])([^"'`\r\n]*\.frame(?:\.inline)?\.css(?:\?[^"'`\r\n]*)?)\1/g;

// The text with every comment blanked. A file the scan cannot end is read as written: doubt widens.
function withoutComments(rel, text) {
  const comments = new Map();
  try {
    scanJsx(text, { comments, plain: /\.[cm]?ts$/.test(rel), offsets: [] });
  } catch (e) {
    if (!(e instanceof ScanError)) throw e;
    return text;
  }
  let out = '';
  let from = 0;
  for (const c of [...comments.values()].sort((a, b) => a.start - b.start)) {
    if (c.start < from) continue;
    out += `${text.slice(from, c.start)} `;
    from = c.end;
  }
  return out + text.slice(from);
}

// The stories files that link or import a frame stylesheet (UI-WEB-625).
function frameStories(root, frames) {
  const out = new Set();
  for (const rel of filesUnder(root, '.', (n) => STORIES_FILE.test(n), new Set(['node_modules', 'dist', '.git']))) {
    const text = readText(root, rel);
    if (!text.includes('.frame.')) continue;
    for (const m of withoutComments(rel, text).matchAll(FRAME_LITERAL)) {
      const named = frameNamed(root, m[2], rel, frames, false);
      if (named !== null) out.add(`FRAME ${rel}: imports the frame stylesheet ${named}`);
    }
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

// The `.css` files below the folder `dir` (repository-relative), at any depth, sorted. A symbolic link is not followed.
function cssFilesUnder(root, dir) {
  const out = [];
  const visit = (rel) => {
    let list;
    try { list = fs.readdirSync(path.join(root, ...rel.split('/')), { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      if (e.isDirectory()) { if (e.name !== 'node_modules') visit(`${rel}/${e.name}`); } else if (e.isFile() && e.name.endsWith('.css')) out.push(`${rel}/${e.name}`);
    }
  };
  visit(dir);
  return out.sort(cmp);
}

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
  const paletteTags = new Map(); // palette tag (UI-WEB-554) -> Set of the IDs its `data-ds` nodes name, from the same scan
  const samples = new Set();
  // Only an element's OWN samples are its files (UI-WEB-99); `states` is the resolved list that also carries the
  // base chain's samples, which the base owns and the derived element reaches through its chain (UI-WEB-101).
  for (const el of palette.elements.values()) for (const s of el.ownStates) if (!s.noVisual) samples.add(s.sample); // UI-PAL-37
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
    for (const { name, owner } of scan.tags) {
      if (!paletteTags.has(name)) paletteTags.set(name, new Set());
      paletteTags.get(name).add(owner);
    }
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
    for (const rel of [...new Set(el.ownStates.filter((s) => !s.noVisual).map((s) => s.sample))].sort(cmp)) {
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

  const frames = frameSheets(root, palette.entries);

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
      // A `styles` pointer that names a frame stylesheet is its own finding, and the file is judged as no element stylesheet (UI-WEB-623).
      if (frames.has(sourceOfCopy(rel))) {
        findings.push(`FRAME ${palette.elements.get(id).path}: styles names the frame stylesheet ${sourceOfCopy(rel)}`);
        continue;
      }
      if (!rel.endsWith('.css') || rel.endsWith('.inline.css') || isGlobal(rel)) continue;
      list.push(rel);
      if (scans.has(rel)) continue;
      try {
        scans.set(rel, { scan: scanCss(readText(root, rel), 'element') });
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

  const reported = new Map(); // frame stylesheet -> the selectors the tag rule below reports
  // The stylesheets of the screens and the layouts (UI-WEB-553): the `.css` files below the `design/` folder of each, but the copies and the
  // global stylesheets. They have no owner, so only the tag rule reads them (UI-WEB-121).
  for (const e of palette.entries) {
    if (e.level !== 'screen' && e.level !== 'layout') continue;
    for (const rel of cssFilesUnder(root, `${e.path}/design`)) {
      if (rel.endsWith('.inline.css') || isGlobal(rel)) continue;
      let scan;
      try {
        scan = scanCss(readText(root, rel), paletteTags.size === 0 ? null : paletteTags);
      } catch (err) {
        if (!(err instanceof ParseError)) throw err;
        findings.push(`UNPARSEABLE ${rel}: ${err.message}`);
        continue;
      }
      const lines = new Set();
      for (const { selector, tag } of scan.tagHits) {
        const owners = [...paletteTags.get(tag)].sort(cmp).join(', ');
        lines.add(`TAGSEL ${rel} ${e.path}: selector "${selector}" goes inside palette element "${tag}" owned by ${owners}`);
      }
      findings.push(...lines);
      if (frames.has(rel)) reported.set(rel, new Set(scan.tagHits.map((h) => h.selector)));
    }
  }

  const paletteNames = { classes: new Set([...owned.values()].flatMap((set) => [...set])), tags: paletteTags };
  for (const rel of [...frames].sort(cmp)) {
    const events = [];
    try {
      scanCss(readText(root, rel), null, events);
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      const line = `UNPARSEABLE ${rel}: ${e.message}`;
      if (!findings.includes(line)) findings.push(line);
      continue;
    }
    findings.push(...frameFindings(rel, events, paletteNames, reported.get(rel) || new Set()));
  }
  if (frames.size > 0) findings.push(...frameImports(root, web, palette.entries, frames));
  findings.push(...frameStories(root, frames));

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
      const tagLines = new Set();
      for (const { selector, tag } of s.scan.tagHits) tagLines.add(`TAGSEL ${rel} ${id}: selector "${selector}" uses custom element "${tag}"`);
      findings.push(...tagLines);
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
    for (const line of clippingFindings(id, palette.elements.get(id), sheetsOf.get(id), scans)) findings.push(line);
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
    // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
    root = uiRoot.appRootOf(root);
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

module.exports = { frameSheets, check, run, ownedClasses, scanSample, rulePreludes, scanCss, scopeProblems, classesOf, preprocess, trimCss, endsWithName, decodeIdent, asciiLower, canonicalCss, CSS_ESCAPE, CSS_IDENT, ParseError, readTag, htmlTrim, htmlTokens, HTML_SPACE, VOID, RAW_TEXT };
