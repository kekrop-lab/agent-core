// ui-web-embed-attrs.cjs — the attributes that a stylesheet READS (facts UI-WEB-248 to UI-WEB-250, UI-WEB-259, UI-WEB-261): the names that an
// attribute selector or an `attr()` of a declaration value mentions, and for each read whether it is LOCAL to the `@scope` block of the element
// that holds the stylesheet or GLOBAL. The embed command refuses a sample that declares such a name as an attribute an instance owns, because
// what a stylesheet reads is a visual state of the palette, never a value an instance may set at will; a local read blocks the name for the
// elements that hold the stylesheet only, a global read for every element. Not a command: it is required by ui-web-embed.cjs. Node core only.
//
// It is a second reader beside the class-ownership scanner and does not touch it: that scanner keeps the class of a selector and skips an
// attribute selector (UI-WEB-81), and it ignores the values of declarations altogether. What the parser of that scanner rejects is rejected
// here too (it is run first), so a stylesheet is "unparsable" in one sense for both checks.
//
// What it reads (UI-WEB-250):
//   - the text before a `{`, at any depth, is a prelude: every `[name]` and `[name<op>...]` in it names an attribute (a namespace prefix and
//     the letter case are ignored), which covers @media / @supports / @container / @scope blocks and :is() :where() :not() :has();
//   - the text before a `;` or a `}` is a declaration (or a statement at-rule, which holds no `attr()`): every `attr(<name>` in it, at any
//     depth, names an attribute; a type or a fallback after the name is no part of it (a fallback may hold another `attr()`, read as well);
//   - a string, a comment and an unquoted url( ) name nothing: they are blanked before the text is read. A `[name]` in a declaration (a grid
//     line name) is no selector and is not read.
//
// Where a read blocks (UI-WEB-261). LOCAL is a read inside the one top-level `@scope (...) to ([data-ds])` block that is
//   - in a compound of a style rule that is bound to the scope subtree: the subject, the compound that holds `:scope` or `&`, or one between
//     it and the subject (a rule with neither stands under an implicit `:scope`), or
//   - an `attr()` in a declaration of a rule of that block, at any depth.
// Everything else is GLOBAL: a rule outside the block, a block that is not the only top-level `@scope` or lacks the lower limit
// `to ([data-ds])`, a nested `@scope`, a compound to the left of the last `:scope` or `&`, anywhere inside the argument of a functional
// pseudo-class other than the `of <selector>` form of `:nth-child()` (`:has() :is() :where() :not()` and what aliases or resembles them: such
// an argument is conservatively read as global), the prelude of an at-rule of any kind, and an `attr()` outside the block.
// Every identifier that this classification compares (the names of the pseudo-classes, the `of` keyword, `@scope`, `to` and the name of the
// lower limit) is compared decoded, as the name of an attribute is: a CSS escape in a spelling (`:\73 cope`, `:\6e th-child(`) changes nothing.

'use strict';

const { scanCss, preprocess, trimCss, endsWithName, CSS_ESCAPE, CSS_IDENT, ParseError } = require('./ui-web-class-ownership.cjs');

// A CSS identifier: ASCII name characters, anything above U+0080, a hex escape or an escaped character. The one UNAMBIGUOUS definition of the
// class-ownership scanner, so that no pattern built from it backtracks through the ways of splitting a run of escapes.
const IDENT = CSS_IDENT;
// An optional namespace prefix (`ns|`, `*|`, `|`) before the name; `|=` is the operator, not a prefix.
const NS = String.raw`(?:(?:${IDENT}|\*)?\|(?!=))?`;
const SELECTOR_NAME = new RegExp(String.raw`^[ \t\n]*${NS}(${IDENT})`, 's');
// What follows the `(` of an `attr(` call: the name of the attribute (the function name itself is found as an identifier, `attrCalls`).
const ATTR_ARG = new RegExp(String.raw`[ \t\n]*${NS}(${IDENT})`, 'ys');
// The block that is the scope of an element stylesheet: `@scope (<root>) to ([data-ds])`. The root is judged by the scope rule, not here. Every
// keyword and the name of the limit are identifiers, so each is captured and compared decoded (`isLocalScope`): `\74 o` is `to`.
const LOCAL_SCOPE = new RegExp(String.raw`^@(${IDENT})[ \t\n]*\(.*\)[ \t\n]*(${IDENT})[ \t\n]*\([ \t\n]*\[[ \t\n]*(${IDENT})[ \t\n]*\][ \t\n]*\)$`, 's');
const AT_NAME = new RegExp(String.raw`^[ \t\n]*@(${IDENT})`, 's');
// The functional pseudo-classes whose argument may stay on the subject: `:nth-child(2n of [x])` matches the subject itself, but only while
// every selector of the list holds no combinator (UI-WEB-265): `of [x] .y` names an ancestor or a sibling of the subject. Compared decoded.
const SUBJECT_FN = /^nth-(?:last-)?child$/;
// What precedes the `of` keyword of an `:nth-child()` argument: no bracket, parenthesis or string, escapes whole.
const OF_PREFIX = new RegExp(String.raw`^(?:[^[\]()"'\\]|${CSS_ESCAPE})*`, 's');
const IDENT_G = new RegExp(IDENT, 'gs');
const PSEUDO_NAME = new RegExp(IDENT, 'ys');
// One escape at a position; a lone backslash at the end of the text is an escape of nothing.
const ESCAPE = new RegExp(`${CSS_ESCAPE}|\\\\`, 'y');
// The white space of CSS is a space, a tab and a newline (`preprocess` makes the others newlines): `trimCss` (shared with the class-ownership
// scanner, linear) and never `\s` or `trim()`, which also take U+00A0 and the other Unicode spaces, characters of an identifier in CSS.

// The decoded, lower-case name of an identifier: `\31 ` and `\:` are the characters they stand for.
// A hex escape of 0, of a surrogate or above U+10FFFF is U+FFFD (CSS Syntax), never an error: `fromCodePoint` throws on the last.
const codePointOf = (hex) => {
  const cp = Number.parseInt(hex, 16);
  return cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? 0xfffd : cp;
};
const decode = (s) => s.replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?|\\(.)/gs, (_, hex, ch) => (hex === undefined ? ch : String.fromCodePoint(codePointOf(hex)))).toLowerCase();

// The end (exclusive) of the escape that starts at `from` (`s[from] === '\\'`): a hex escape takes one optional space after its digits, which
// is no combinator.
function escapeEnd(s, from) {
  ESCAPE.lastIndex = from;
  ESCAPE.exec(s);
  return ESCAPE.lastIndex;
}

// Whether the prelude of an at-rule is `@scope`, whatever way the keyword is spelled.
const isScopeAt = (prelude) => {
  const m = AT_NAME.exec(prelude);
  return m !== null && decode(m[1]) === 'scope';
};

// Whether the prelude is `@scope (<root>) to ([data-ds])`, whatever way the keywords and the name are spelled.
function isLocalScope(prelude) {
  const m = LOCAL_SCOPE.exec(prelude);
  return m !== null && decode(m[1]) === 'scope' && decode(m[2]) === 'to' && decode(m[3]) === 'data-ds';
}
// The text with every run of white space squeezed to one space, except that the one white-space character which ends a hex escape (`\31 `)
// belongs to the escape and stays, so that a second one after it still reads as the combinator it is. The readers of a selector skip an
// escape with `escapeEnd`, which takes the same terminator.
function collapse(s) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '\\') {
      const end = escapeEnd(s, i);
      out += s.slice(i, end).replace(/[ \t\n]$/, ' ');
      i = end;
    } else if (/[ \t\n]/.test(s[i])) {
      while (i < s.length && /[ \t\n]/.test(s[i])) i++;
      out += ' ';
    } else {
      out += s[i++];
    }
  }
  return trimCss(out);
}
// A line of a refusal names the selector, the prelude or the declaration whole, so a long one is cut.
const shown = (s) => { const t = collapse(s); return t.length > 160 ? `${t.slice(0, 157)}...` : t; };

// Whether the first non-space character at `from` is a quote (a quoted url("...") is a string, as the class-ownership scanner reads it).
function quotedAfter(css, from) {
  const re = /[ \t\n]*["']/y;
  re.lastIndex = from;
  return re.test(css);
}

// The end (exclusive) of the string that starts at `from` in `s`, or the end of `s` when it is not closed.
function stringEnd(s, from) {
  let j = from + 1;
  while (j < s.length && s[j] !== s[from]) j += s[j] === '\\' ? 2 : 1;
  return Math.min(j + 1, s.length);
}

// The attribute names that `attr()` calls read in a declaration (strings, comments and unquoted url( ) already blanked). A function name is an
// identifier, so `\61 ttr(` and `ATTR(` are `attr(` and `xattr(`, `-attr(` and `attr (` are not: every identifier of the text that a `(` follows is
// compared decoded. One linear pass: the identifier pattern is unambiguous.
function attrCalls(text) {
  const names = [];
  for (const m of text.matchAll(IDENT_G)) {
    const end = m.index + m[0].length;
    if (text[end] !== '(' || decode(m[0]) !== 'attr') continue;
    ATTR_ARG.lastIndex = end + 1;
    const arg = ATTR_ARG.exec(text);
    if (arg !== null) names.push(decode(arg[1]));
  }
  return names;
}

// The names an at-rule prelude or a statement at-rule reads, from text whose strings are blanked (UI-WEB-259).
function preludeNames(prelude) {
  const names = [];
  for (let i = prelude.indexOf('['); i >= 0; i = prelude.indexOf('[', i + 1)) {
    const close = prelude.indexOf(']', i);
    const m = SELECTOR_NAME.exec(prelude.slice(i + 1, close < 0 ? prelude.length : close));
    if (m !== null) names.push(decode(m[1]));
  }
  return names;
}

// Whether a selector holds a combinator at the top level: a space between compounds, `>`, `+` or `~`.
function hasCombinator(sel) {
  const t = trimCss(sel);
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'") i = stringEnd(t, i) - 1;
    else if (c === '\\') i = escapeEnd(t, i) - 1; // the space that ends a hex escape (`.\31 0`) is no combinator
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && /[ \t\n>+~]/.test(c)) return true;
  }
  return false;
}

// Whether the argument that opens at `open` (`sel[open] === '('`) of `:nth-child()` or `:nth-last-child()` has an `of` list with a combinator.
function ofListHasCombinator(sel, open) {
  let depth = 0;
  let close = sel.length;
  for (let i = open; i < sel.length; i++) {
    const c = sel[i];
    if (c === '"' || c === "'") i = stringEnd(sel, i) - 1;
    else if (c === '\\') i++;
    else if (c === '(' || c === '[') depth++;
    else if ((c === ')' || c === ']') && --depth === 0) { close = i; break; }
  }
  const inner = sel.slice(open + 1, close);
  const headEnd = ofHeadEnd(inner);
  return headEnd >= 0 && splitSelectors(inner.slice(headEnd)).some(hasCombinator);
}

// The end of the `of` keyword in the argument of `:nth-child()` (`2n + 1 of [x]`), or -1 when the argument has none. The keyword is an
// identifier: `\6f f` and `OF` are `of`.
function ofHeadEnd(inner) {
  const prefix = OF_PREFIX.exec(inner)[0];
  for (const m of prefix.matchAll(IDENT_G)) if (decode(m[0]) === 'of') return m.index + m[0].length;
  return -1;
}

// Splits a style rule's prelude into its comma-separated complex selectors (a comma inside () or [] or a string does not split).
function splitSelectors(prelude) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < prelude.length; i++) {
    const c = prelude[i];
    if (c === '"' || c === "'") i = stringEnd(prelude, i) - 1;
    else if (c === '\\') i++;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { parts.push(prelude.slice(from, i)); from = i + 1; }
  }
  parts.push(prelude.slice(from));
  return parts.map(collapse).filter((p) => p !== '');
}

// The attribute selectors of ONE complex selector, each with whether it is bound to the scope subtree (UI-WEB-261): [{name, local}].
// `scoped` is false for a rule that stands outside the `@scope` block, where nothing is local.
function selectorReads(sel, scoped) {
  const reads = []; // {name, ci, fn}: ci is the index of the compound, fn whether an enclosing argument is read as global
  const fns = []; // one flag per open parenthesis: whether its argument is read as global
  let ci = 0;
  let open = false; // the current compound has content
  let scopeAt = -1; // the index of the compound that holds the last `:scope` or `&` at the top level
  let pseudo = ''; // the name of the pseudo-class just read, for the `(` right after it
  let i = 0;
  while (i < sel.length) {
    const c = sel[i];
    const wasPseudo = pseudo;
    pseudo = '';
    if (c === '\\') {
      open = true;
      i = escapeEnd(sel, i);
    } else if (c === '"' || c === "'") {
      open = true;
      i = stringEnd(sel, i);
    } else if (c === '[') {
      let j = i + 1;
      while (j < sel.length && sel[j] !== ']') j += sel[j] === '"' || sel[j] === "'" ? stringEnd(sel, j) - j : (sel[j] === '\\' ? 2 : 1);
      const m = SELECTOR_NAME.exec(sel.slice(i + 1, j));
      if (m !== null) reads.push({ name: decode(m[1]), ci, fn: fns.includes(true) });
      open = true;
      i = j + 1;
    } else if (c === '(') {
      fns.push(!SUBJECT_FN.test(wasPseudo) || ofListHasCombinator(sel, i));
      open = true;
      i++;
    } else if (c === ')') {
      fns.pop();
      i++;
    } else if (fns.length === 0 && (c === ' ' || c === '>' || c === '+' || c === '~' || c === '\t' || c === '\n')) {
      if (open) { ci++; open = false; }
      i++;
    } else if (c === '&') {
      scopeAt = ci;
      open = true;
      i++;
    } else if (c === ':') {
      let j = i + 1;
      const double = sel[j] === ':';
      if (double) j++;
      PSEUDO_NAME.lastIndex = j;
      const m = PSEUDO_NAME.exec(sel);
      // The name is an identifier, so it is compared decoded: `:\73 cope` is `:scope` and `:\6e th-child(` is `:nth-child(`.
      const name = m === null ? '' : decode(m[0]);
      // `:scope` anywhere, inside the argument of a pseudo-class too, makes the selector explicitly scoped (UI-WEB-265)
      if (!double && name === 'scope') scopeAt = ci;
      pseudo = double ? '' : name;
      open = true;
      i = j + (m === null ? 0 : m[0].length);
    } else {
      open = true;
      i++;
    }
  }
  return reads.map((r) => ({ name: r.name, local: scoped && !r.fn && (scopeAt < 0 || r.ci >= scopeAt) }));
}

// Every read of `css`: [{name, local, via}], `via` the text that names it (the selector, the at-rule prelude or the declaration, with the
// rule it stands in). Throws ParseError for a stylesheet the class-ownership parser rejects.
function attributeReads(source) {
  // The input preprocessing of CSS Syntax once, where the stylesheet enters: from here on CR, FF and CRLF are newlines and the one white-space
  // class is `[ \t\n]` (never `\s` or `trim()`, which take U+00A0 and the other Unicode spaces, characters of an identifier in CSS).
  const css = preprocess(source).text;
  const { blocks } = scanCss(css);
  const tops = blocks.filter((b) => b.depth === 0 && !b.statement && isScopeAt(b.prelude));
  // Only a stylesheet with exactly one top-level @scope block that has the lower limit has a local read at all (UI-WEB-261).
  const scopeOk = tops.length === 1 && isLocalScope(tops[0].prelude);
  const reads = [];
  const stack = []; // {prelude, local} of every open block
  // `buf` is the text of the current statement with strings, comments and an unquoted url( ) blanked; `disp` is the same text with the strings
  // and the url( ) kept, for the selector reader and for the message.
  let buf = '';
  let disp = '';
  let parens = 0;
  let i = 0;
  const add = (b, d = b) => { buf += b; disp += d; };

  const readBlock = () => {
    const prelude = shown(disp);
    const parent = stack.length === 0 ? null : stack[stack.length - 1];
    const scopeRule = isScopeAt(prelude);
    if (prelude.startsWith('@')) {
      for (const name of preludeNames(buf)) reads.push({ name, local: false, via: prelude });
      // The block of a top-level @scope with the lower limit opens the local region; a @scope inside another block does not.
      stack.push({ prelude, local: parent === null ? scopeOk && scopeRule : parent.local && !scopeRule });
    } else {
      const scoped = parent !== null && parent.local;
      for (const sel of splitSelectors(disp)) for (const r of selectorReads(sel, scoped)) reads.push({ name: r.name, local: r.local, via: `selector ${shown(sel)}` });
      stack.push({ prelude, local: scoped });
    }
  };
  const readDeclaration = () => {
    const text = buf.replace(/^[ \t\n]+/, '');
    if (text.startsWith('@')) {
      // A statement at-rule (`@custom-selector ...;`, `@import ... supports(selector([x]));`) has a prelude and no value: it is read as a prelude
      // is (UI-WEB-259).
      for (const name of preludeNames(buf)) reads.push({ name, local: false, via: shown(disp) });
      return;
    }
    const frame = stack.length === 0 ? null : stack[stack.length - 1];
    const names = attrCalls(buf);
    if (names.length === 0) return;
    // cut once per declaration, not once per read: a declaration with thousands of calls would otherwise be cut thousands of times
    const via = `attr() in the declaration ${shown(disp)}${frame === null ? '' : ` of ${frame.prelude}`}`;
    for (const name of names) reads.push({ name, local: frame !== null && frame.local, via });
  };

  while (i < css.length) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      add(' ');
      i = css.indexOf('*/', i + 2) + 2;
    } else if (c === '"' || c === "'") {
      const end = stringEnd(css, i);
      add('""', css.slice(i, end));
      i = end;
    } else if (c === '\\') {
      add(css.slice(i, i + 2));
      i += 2;
    } else if (c === '(' && endsWithName(css, i, 'url') && !quotedAfter(css, i + 1)) {
      let j = i + 1;
      while (j < css.length && css[j] !== ')') j += css[j] === '\\' ? 2 : 1;
      add('()', css.slice(i, j + 1));
      i = j + 1;
    } else if (c === '(' || c === '[') {
      parens++;
      add(c);
      i++;
    } else if (c === ')' || c === ']') {
      parens--;
      add(c);
      i++;
    } else if (parens > 0) {
      add(c);
      i++;
    } else if (c === '{') {
      readBlock();
      buf = '';
      disp = '';
      i++;
    } else if (c === ';' || c === '}') {
      readDeclaration();
      buf = '';
      disp = '';
      if (c === '}') stack.pop();
      i++;
    } else {
      add(c);
      i++;
    }
  }
  readDeclaration();
  return reads;
}

// The set of lower-case attribute names that `css` reads, wherever the read blocks: the palette-wide set of UI-WEB-250, which no element's
// refusal may exceed (UI-WEB-262).
function attributesRead(css) {
  return new Set(attributeReads(css).map((r) => r.name));
}

module.exports = { attributeReads, attributesRead, ParseError };
