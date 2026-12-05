// ui-web-embed-attrs.cjs — the attributes that a stylesheet READS (facts UI-WEB-248 to UI-WEB-250): the names that an attribute selector or an
// `attr()` of a declaration value mentions. The embed command refuses a sample that declares such a name as an attribute an instance owns,
// because what a stylesheet reads is a visual state of the palette, never a value an instance may set at will. Not a command: it is
// required by ui-web-embed.cjs. Node core only.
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

'use strict';

const { scanCss, ParseError } = require('./ui-web-class-ownership.cjs');

// A CSS identifier: ASCII name characters, anything above U+0080, a hex escape or an escaped character.
const IDENT = String.raw`(?:[A-Za-z0-9_\u0080-￿-]|\\[0-9a-fA-F]{1,6}[ \t\n]?|\\.)+`;
// An optional namespace prefix (`ns|`, `*|`, `|`) before the name; `|=` is the operator, not a prefix.
const NS = String.raw`(?:(?:${IDENT}|\*)?\|(?!=))?`;
const SELECTOR_NAME = new RegExp(String.raw`^\s*${NS}(${IDENT})`, 's');
const ATTR_CALL = new RegExp(String.raw`(?<![\w-])attr\(\s*${NS}(${IDENT})`, 'gis');

// The decoded, lower-case name of an identifier: `\31 ` and `\:` are the characters they stand for.
const decode = (s) => s.replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?|\\(.)/gs, (_, hex, ch) => (hex === undefined ? ch : String.fromCodePoint(Number.parseInt(hex, 16) || 0xfffd))).toLowerCase();

// Whether the first non-space character at `from` is a quote (a quoted url("...") is a string, as the class-ownership scanner reads it).
function quotedAfter(css, from) {
  const re = /\s*["']/y;
  re.lastIndex = from;
  return re.test(css);
}

function readPrelude(prelude, out) {
  for (let i = prelude.indexOf('['); i >= 0; i = prelude.indexOf('[', i + 1)) {
    const close = prelude.indexOf(']', i);
    const m = SELECTOR_NAME.exec(prelude.slice(i + 1, close < 0 ? prelude.length : close));
    if (m !== null) out.add(decode(m[1]));
  }
}

function readDeclaration(text, out) {
  // A statement at-rule (`@custom-selector ...;`, `@import ... supports(selector([x]));`) has a prelude and no value: it is read as a
  // prelude is (UI-WEB-259).
  if (text.trimStart().startsWith('@')) { readPrelude(text, out); return; }
  for (const m of text.matchAll(ATTR_CALL)) out.add(decode(m[1]));
}

// The set of lower-case attribute names that `css` reads. Throws ParseError for a stylesheet the class-ownership parser rejects.
function attributesRead(css) {
  scanCss(css);
  const out = new Set();
  // `buf` is the text of the current statement with strings, comments and an unquoted url( ) blanked.
  let buf = '';
  let parens = 0;
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      buf += ' ';
      i = css.indexOf('*/', i + 2) + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      buf += '""';
      i = j + 1;
    } else if (c === '\\') {
      buf += css.slice(i, i + 2);
      i += 2;
    } else if (c === '(' && /(?:^|[^\w-])url$/i.test(buf) && !quotedAfter(css, i + 1)) {
      let j = i + 1;
      while (j < css.length && css[j] !== ')') j += css[j] === '\\' ? 2 : 1;
      buf += '()';
      i = j + 1;
    } else if (c === '(' || c === '[') {
      parens++;
      buf += c;
      i++;
    } else if (c === ')' || c === ']') {
      parens--;
      buf += c;
      i++;
    } else if (parens > 0) {
      buf += c;
      i++;
    } else if (c === '{') {
      readPrelude(buf, out);
      buf = '';
      i++;
    } else if (c === ';' || c === '}') {
      readDeclaration(buf, out);
      buf = '';
      i++;
    } else {
      buf += c;
      i++;
    }
  }
  readDeclaration(buf, out);
  return out;
}

module.exports = { attributesRead, ParseError };
