// stylelint.config.cjs — the web layer's stylelint config: no raw design value in the style layer or in a
// component's CSS (facts UI-WEB-8..13). Extend it from a consumer config and set none of its rules to off:
//   module.exports = { extends: ['./.claude/stack/ui-web/tooling/stylelint.config.cjs'] };
//
// Built-in stylelint rules only, so a consumer installs stylelint and nothing else. A value is judged by
// its text, the way the facts state it:
//   - a colour literal (hex, a colour function, a named colour other than transparent / currentColor);
//   - a number with a length, time or angle unit unless the number is zero, and a bare number in
//     font-weight, line-height, z-index and opacity unless it is zero;
//   - a var() naming a custom property that tokens.css, the style layer files and the entity design/ stylesheets do not define, and a
//     var() fallback that is not itself a var();
//   - a font-family that is not a token reference or a keyword.
// A percentage, a `fr` track, a keyword, zero, a string, url(), and calc()/min()/max()/clamp() over tokens
// and unitless numbers pass, except in a size property (width, height, flex, grid-template-columns and the rest, UI-WEB-549), where a calc(), or an argument of min(),
// max(), clamp(), minmax() or fit-content(), that is nothing but a spacing token (`--space-`) times or over a number is a finding: a size is a size token. Not judged: tokens.css itself, at-rule conditions (@media, @container,
// @supports: they are not declarations), and the declarations of a file named `*.fonts.css`, where the
// @font-face descriptors (a quoted font-family, a numeric font-weight) live: no built-in rule can skip one
// at-rule block, so the exemption is by file name and the Designer keeps @font-face blocks there.
//
// A layout-only stylesheet (UI-WEB-117: a file in the `design/` subfolder of a block, a screen or a layout entity, found by
// ui-entities.cjs, nested folders included) is layout and nothing else, since those entities have no look of their own
// (UI-DSG-40); the `design/` subfolder of a base element paints and has no such limit. Only the properties below,
// `position` only as sticky or static, the values token-only by the rules above. At-rules are not
// declarations, and only @media, @container and @supports are allowed. A custom property (`--x`) matches no entry of the
// property list, so it is a finding too (measured with stylelint 17.16.0: `property-allowed-list` reports `--*`).
// Every name in the list is matched in every spelling CSS allows (`spell` below): `\64 isplay` is `display` to a browser, and the list is a regular
// expression of stylelint's, so it has to hold the spellings itself. The built regular expression is `LAYOUT_PROPERTIES`, below `spell`.

// The set of defined custom properties is read from `<style>/tokens.css`, from every `*.css` under `<style>` and
// from every `*.css` under the `design/` subfolder of every entity (UI-WEB-8), of the project the command runs in
// (the current directory, or its application root), once, when the config loads. Visibility is global: a hook one entity declares is
// defined for the stylesheets of all.
//
// A frame stylesheet (UI-WEB-620, `design/<name>.frame.css`) is for the samples only: it takes the value rules and no layout-only rule, and a
// name that only frame stylesheets declare is defined for frame stylesheets and for no other (UI-WEB-8). What it may select and set is the
// class-ownership check's.

'use strict';

const fs = require('fs');
const path = require('path');
const { loadConfig, listFiles } = require('./ui-web-config.cjs');
const { discover } = require('../../ui/tooling/ui-entities.cjs');
const { appRootOf } = require('../../ui/tooling/ui-root.cjs');
const { CSS_ESCAPE, CSS_IDENT, decodeIdent, asciiLower, preprocess, frameSheets } = require('./ui-web-class-ownership.cjs');

// The white space of CSS in the text of a value: a space, a tab, a newline, a carriage return and a form feed (stylelint hands over the value as
// written, so CR and FF are still there). Never `\s`, which also takes U+00A0 and the other Unicode spaces, characters of an identifier in CSS.
const WS = '[ \\t\\n\\r\\f]';

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A regular-expression source that matches `name` in every spelling CSS allows for its characters: the character itself (a letter in either case: CSS
// names are ASCII case-insensitive), a hex escape of its code point (up to 6 digits, one optional white-space character ends it: `\70 x` and `\000070x`
// are `px`) and, for a character that is no hex digit and no newline, a backslash before it (`\g`). Each character is a group of its own with
// alternatives that start differently, so a match never backtracks through the splits (an exponential time on a failed match).
function spellChar(ch, exact = false) {
  const letter = /[A-Za-z]/.test(ch) && !exact;
  const forms = letter ? [ch.toLowerCase(), ch.toUpperCase()] : [ch];
  const plain = letter ? `[${forms.join('')}]` : escapeRegExp(ch);
  const hex = [];
  for (const c of forms) {
    const raw = c.codePointAt(0).toString(16);
    const digits = raw.replace(/[a-f]/g, (d) => `[${d}${d.toUpperCase()}]`);
    // Fewer than 6 digits: leading zeros are allowed and no hex digit may follow (it would be a digit of the escape); 6 digits end the escape alone.
    if (raw.length < 6) hex.push(`0{0,${5 - raw.length}}${digits}(?![0-9a-fA-F])`, `0{${6 - raw.length}}${digits}`);
    else hex.push(digits);
  }
  const escapes = [`(?:${hex.join('|')})${WS}?`];
  if (!/[0-9a-fA-F\n\r\f]/.test(ch)) escapes.push(...forms.map(escapeRegExp));
  return `(?:${plain}|\\\\(?:${escapes.join('|')}))`;
}
const spell = (name) => [...name].map((c) => spellChar(c)).join('');
// The same with the case of a letter kept: a custom property name is case-sensitive (`--Space-8` is not `--space-8`), unlike a function name or a unit.
const spellExact = (name) => [...name].map((c) => spellChar(c, true)).join('');
// Several names as one pattern, built as a trie so that names that share a start are spelled once (the pattern is small, which is its compile time, paid on
// the first value that is judged). A run of nodes with one child each is spelled in a loop: a name of any length is no recursion.
function spellTrie(names) {
  const root = { next: new Map(), end: false };
  for (const name of names) {
    let node = root;
    for (const c of name) {
      if (!node.next.has(c)) node.next.set(c, { next: new Map(), end: false });
      node = node.next.get(c);
    }
    node.end = true;
  }
  const emit = (start) => {
    let node = start;
    let head = '';
    while (node.next.size === 1 && !node.end) {
      const [[c, child]] = [...node.next];
      head += spellChar(c);
      node = child;
    }
    if (node.next.size === 0) return head;
    const alternatives = [...node.next].map(([c, child]) => `${spellChar(c)}${emit(child)}`);
    if (node.end) alternatives.push('');
    return `${head}(?:${alternatives.join('|')})`;
  };
  return emit(root);
}
const spellAny = spellTrie;

const UNITS = spellAny([
  'px', 'rem', 'em', 'ch', 'ex', 'vw', 'vh', 'vmin', 'vmax', 'pt', 'pc', 'cm', 'mm', 'in', 'q', 'lh', 'rlh',
  'vi', 'vb', 'svw', 'svh', 'lvw', 'lvh', 'dvw', 'dvh', 'cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax',
  's', 'ms', 'deg', 'rad', 'turn', 'grad',
]);
const VAR = spell('var');
const URL_FUNCTION = spell('url');
const TWO_DASHES = spell('--');
// The characters of an identifier, an escape included: the name of a custom property written `--a\31 ` is one name.
const NAME_CHARS = `(?:[A-Za-z0-9_\\u0080-\\uffff-]|${CSS_ESCAPE})`;
// The names are matched in every spelling CSS allows (`spell`); a value that holds an escaped function name is judged by ESCAPED_COLOUR_FUNCTION below.
const COLOUR_FUNCTIONS = ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix', 'light-dark'];
const KEYWORD_FONT_FAMILIES = [
  'inherit', 'initial', 'unset', 'revert', 'revert-layer', 'serif', 'sans-serif', 'monospace', 'cursive',
  'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong',
];

const LAYOUT_PROPERTIES = new RegExp(
  `^(?:${spellAny(['display', 'gap', 'row-gap', 'column-gap', 'order', 'position', 'top', 'bottom', 'left', 'right', 'box-sizing', 'container-type', 'container-name'])}` +
  // the name alone, or the name and `-` and anything
  `|(?:${spellAny(['grid', 'flex', 'padding', 'margin', 'overflow', 'inset'])})(?:${spell('-')}[^]*)?` +
  // the name, `-` and anything
  `|(?:${spellAny(['align', 'justify', 'place'])})${spell('-')}[^]*` +
  `|(?:${spellAny(['min-', 'max-'])})?(?:${spellAny(['width', 'height', 'inline-size', 'block-size'])}))$`,
  'i',
);

// A text position outside every quoted string, so "10px" in `content: "10px"` is not a size. A backslash and the character after it are one unit,
// inside a string and outside: an escaped quote neither ends a string nor starts one (a backslash at the very end is a unit of its own).
const OUTSIDE_BODY = '(?:[^"\'\\\\]|\\\\[^]|\\\\(?![^])|"(?:[^"\\\\]|\\\\[^])*"|\'(?:[^\'\\\\]|\\\\[^])*\')*$';
const OUTSIDE_STRINGS = `(?=${OUTSIDE_BODY})`;
// The guard reads the rest of the value from the position it is asked about, so a pattern that asks it at each of many positions inside one long string (a string
// that holds many numbers) is quadratic in the length of the value. Three readings of a value exist, and each value is read by the one that gives the finding of the guard
// at each position (RAW_UNIT_EACH_POSITION, kept as the reference of the tests), at a cost that grows no faster with the length of the value than the guard's (see the end):
// 1. The one-pass reading, linear. When the whole value is read from its start with every string closed (OUTSIDE_BODY holds at the start), a position is outside the
//    strings exactly when the left-to-right reading is outside a string there, so the value is read once from the left, a string is skipped whole and a position is tried
//    only between strings. For RAW_UNIT the value must also be read the same way by the skip of a url( body (ONE_PASS_READABLE): a url( body holds only plain characters,
//    a backslash with the character after it, and closed strings with no `)` in them (`url("a.png")`, `url('a\'b.png')`); a string holds no url( that is closed outside it; a
//    backslash outside a string and outside a url( body is not read (an escaped identifier).
// 2. The reading by stretches, for a value that reading 1 does not take and that holds at most STRETCH_QUOTES quote characters. The guard gives the same answer at every
//    position between two quote characters (the same quotes follow), so it is asked once per stretch (the text between two quote characters, or after a url( body that holds a
//    quote) and not once per candidate: a long string with many numbers is one stretch, read in linear time. A stretch is skipped, with no guard, when no digit
//    followed by a letter or a backslash (no possible number with a unit) is left before the next quote.
// 3. The guard at each position, for every other value (not read by 1, and more than STRETCH_QUOTES quote characters): the pattern that was in force before, at the cost it had.
// What stays quadratic: a value that reading 1 does not take and that holds more than STRETCH_QUOTES quote characters, when many of its strings each hold a number. The shapes
// that reading 1 does not take are: a quote that no later quote closes; a stray quote in an unquoted url( body (`url(a")`); a url( in a string that is closed outside the
// string; a backslash outside strings and url( bodies (an escaped identifier). They are real input: each of them reaches the rules in a real stylelint run (stylelint 17.16.0
// parses `a { margin: url(a") "4px" "4px"; }` and `a { margin: \31 0px "4px" "4px"; }`), and the findings are those of the guard at each position in every case.
// Cost, as measured (CPU, stylelint 17.16.0 and the patterns alone; the guard at each position is the cost before this change):
// - Quadratic, the same as the guard at each position: that value with many strings that each hold a number (`url(a") ` + 4000 x `"4px " `: 164 ms against 154 ms for the
//   guard at each position; `\31 0px ` + 4000 x `"4px " `: 162 against 169 ms). It grows no faster than the guard does.
// - Linear with a higher constant than the guard: a value that reading 1 does not take, with at most STRETCH_QUOTES quote characters and no finding, where the guard at each
//   position asks nothing (no number with a unit): it pays one reading of the value to find that out, and up to STRETCH_QUOTES + 1 reads of its rest by the guard. The factor
//   is 1.3 to 3.65 at the pattern level on a value of 100000 characters (about 2 ms); in stylelint a value of 600000 characters costs 21 to 29 ms against 16 to 18 ms.
// - Less than the guard: a value that reading 1 takes and that holds a long string with many numbers (the guard reads the rest of the value from each number).
// - A small constant more, in microseconds: a short value (26 typical declaration values measured at the pattern level: 1.2 to 3.2 times the guard per value, 6.5 times for
//   `url(a")`), because the one-pass reading reads the value once before it is judged. It does not show in stylelint: a file of 3000 typical declarations costs 55 ms against 55 ms.
// The single shared tail below (one copy of the number and its guard) keeps the pattern small enough for the regular-expression engine to compile it to native code, which a
// pattern of more than about 20000 characters is not (it is the reason the readings share one tail).
// The most quote characters a value may hold for reading 2 (each can add a stretch, and a guard, to what reading 2 reads).
const STRETCH_QUOTES = 8;
const STRING_DOUBLE = '"(?:[^"\\\\]|\\\\[^])*"';
const STRING_SINGLE = "'(?:[^'\\\\]|\\\\[^])*'";
// A number that is not zero, followed by a unit; the lookbehinds skip a digit inside an identifier
// (`--space-4px`, `h1`) and inside url(...).
// A number may carry an exponent (`1e1px`, `1.5E1px`); the exponent needs digits, so `1em` stays a unit.
const EXPONENT = '(?:e[+-]?\\d+)?';
// The body of a url( is skipped whole (to its `)`, or to the end of the value when it has none) while the value is read from the left: a lookbehind for an
// open url( at every position is quadratic in the length of the value. The skip is one atomic step (the lookahead and its back-reference), so a position
// inside a url( is never read as the start of a number.
const URL_START = `(?<![A-Za-z0-9_])${URL_FUNCTION}\\(`;
const NUMBER_WITH_UNIT = `(?<![\\w.#$])(?<!\\w-)(?=0*(?:\\.0*)?[1-9])(?:\\d+(?:\\.\\d*)?|\\.\\d+)${EXPONENT}(?:${UNITS})(?![\\w%-])`;
// Reading 3: the judgment at each position (the guard at the end of the number).
const LOOP_EACH_POSITION = `(?:(?=(?<each>${URL_START}[^)]*\\)?))\\k<each>|(?!${URL_START})[^])*?`;
const RAW_UNIT_EACH_POSITION = `${LOOP_EACH_POSITION}${NUMBER_WITH_UNIT}${OUTSIDE_STRINGS}`;
// Reading 1. A string with no `)` in it (the skip of a url( ends at the first `)`, an escaped one included), and the body of a url( that the skip and the strings read alike.
const CLOSED_STRING_NO_PAREN = (quote) => `${quote}(?:[^${quote}\\\\)]|\\\\[^)])*${quote}`;
const NO_URL_STRING = (quote) => `${quote}(?:(?!${URL_START})(?:[^${quote}\\\\]|\\\\(?!${URL_START})[^]))*${quote}`;
const ONE_PASS_READABLE = `(?:(?!${URL_START})[^"'\\\\]|${URL_START}(?:[^)"'\\\\]|\\\\[^)]|${CLOSED_STRING_NO_PAREN('"')}|${CLOSED_STRING_NO_PAREN("'")})*(?:\\\\?\\)|\\\\$|$)|` +
  `${NO_URL_STRING('"')}|${NO_URL_STRING("'")})*$`;
const LOOP_ONE_PASS = `(?:(?=(?<skip>${URL_START}[^)]*\\)?))\\k<skip>|(?!${URL_START})[^"'\\\\]|${STRING_DOUBLE}|${STRING_SINGLE})*?`;
// Reading 2. The units are those of the skip from the left (a url( body is one unit; any other character is one, a backslash with a quote or a backslash after it is one,
// and a backslash before a url( that starts at the character after it, or in the middle of a pair of backslashes, is a unit of its own); an event is a quote character or a
// url( body that holds a quote. A unit has one reading.
const NOT_URL = `(?!${URL_START})`;
const URL_SKIP = `${URL_START}[^)]*(?:\\)|$)`;
const URL_SKIP_WITH_QUOTE = `(?=${URL_START}[^)"']*["'])${URL_SKIP}`;
const URL_SKIP_WITHOUT_QUOTE = `(?=${URL_START}[^)"']*(?:\\)|$))${URL_SKIP}`;
const PLAIN_UNIT = `(?:${URL_SKIP_WITHOUT_QUOTE}|${NOT_URL}(?:\\\\["']|\\\\(?=(?!${URL_START})\\\\)\\\\|\\\\(?=\\\\)(?=${URL_START})|\\\\(?![\\\\"'])|[^"'\\\\]))`;
const EVENT_UNIT = `(?:${URL_SKIP_WITH_QUOTE}|${NOT_URL}["'])`;
// A text that a stretch may hold a number in: a digit, then a letter or a backslash (a point may come between). Read up to the next quote that is not escaped.
const NUMBER_NEAR = `(?:\\\\["']|[^"'])*?\\d\\.?[A-Za-z\\\\]`;
const loopStretch = (near) => `(?:|(?:${EVENT_UNIT}|${PLAIN_UNIT})*?${EVENT_UNIT})(?=${near})${OUTSIDE_STRINGS}(?:${PLAIN_UNIT})*?`;
const FEW_QUOTES = `(?:[^"']*["']){0,${STRETCH_QUOTES}}[^"']*$`;
// The three readings differ in the units read before the finding; the finding (`tail`) and its guard are one tail (the guard is true there under readings 1 and 2).
// `near` is the text a stretch must still hold for the tail to be possible in it (reading 2). The raw-length pattern and the spacing product (below) are read alike.
const readValue = (tail, near, flags = 'i') => new RegExp(
  `^(?:(?=${ONE_PASS_READABLE})${LOOP_ONE_PASS}|(?!${ONE_PASS_READABLE})(?:(?=${FEW_QUOTES})${loopStretch(near)}|(?!${FEW_QUOTES})${LOOP_EACH_POSITION}))${tail}${OUTSIDE_STRINGS}`,
  flags,
);
const RAW_UNIT = readValue(NUMBER_WITH_UNIT, NUMBER_NEAR);
// The whole value is one number (exponent allowed) and the number is not zero.
const RAW_BARE_NUMBER = new RegExp(`^${WS}*[+-]?(?!0*\\.?0*(?:e[+-]?\\d+)?${WS}*$)(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?${WS}*$`, 'i');
// A var() whose fallback (after the first comma) does not start with another var().
const RAW_FALLBACK = new RegExp(`${VAR}\\(${WS}*${TWO_DASHES}${NAME_CHARS}+${WS}*,(?!${WS}*${VAR}\\()`);

// A size made by multiplying a spacing token (UI-WEB-549), judged in a size property only. A spacing token is `var(--space-<name>)`; the group is the name prefix
// and nothing is configured (UI-WEB-551). A lone product is `token * n`, `n * token` or `token / n` (white space around the operator is optional) and nothing else
// between its two delimiters. It is a finding when the delimiter before it is the `(` of calc(), min(), max(), clamp(), minmax() or fit-content() (the first argument) or
// a comma (a later argument), and the one after it is a comma or the `)`. A product that is an operand of a sum or a difference has a `+` or `-` beside it, and a product
// inside a bare group follows a `(` that no listed function owns: neither is a finding. A comma is the delimiter of a later argument of ANY function (UI-WEB-566): min(), max(),
// clamp() and minmax(), and also the fallback of var(), round(), mod(), repeat() and a custom function, all valid CSS; the pattern cannot know which function owns the
// comma without reading balanced groups, which is not linear, and a product there is the same design size. A product in a group of its own (`calc((var(--space-8) * 2))`)
// follows a `(` that no function owns and is not judged (UI-WEB-551). The anchor is local (one function name or one comma), so a failed attempt reads a few characters and the value is read once from the left, like RAW_UNIT, by the same three readings;
// the hint of reading 2 is that a product holds `*` or `/`.
const SPACE_TOKEN = `${VAR}\\(${WS}*${TWO_DASHES}${spellExact('space-')}${NAME_CHARS}*${WS}*\\)`;
const SIGNED_NUMBER = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const SPACING_PRODUCT_ONLY = `(?:${SPACE_TOKEN}${WS}*[*/]${WS}*${SIGNED_NUMBER}|${SIGNED_NUMBER}${WS}*\\*${WS}*${SPACE_TOKEN})`;
const PRODUCT_ARGUMENT_FUNCTIONS = spellAny(['calc', 'min', 'max', 'clamp', 'minmax', 'fit-content']);
const SPACING_PRODUCT_TAIL = `(?:(?<![A-Za-z0-9_\\u0080-\\uffff-])(?:${PRODUCT_ARGUMENT_FUNCTIONS})\\(|,)${WS}*${SPACING_PRODUCT_ONLY}${WS}*[,)]`;
const SPACING_PRODUCT = readValue(SPACING_PRODUCT_TAIL, '(?:\\\\["\']|[^"\'])*?[*/]', '');
// The size properties (UI-WEB-549), in every spelling.
const SIZE_PROPERTIES = `(?:(?:${spellAny(['min-', 'max-'])})?(?:${spellAny(['width', 'height', 'inline-size', 'block-size'])})|` +
  `${spellAny(['flex', 'flex-basis', 'grid-template', 'grid-template-columns', 'grid-template-rows', 'grid-auto-columns', 'grid-auto-rows'])})`;
const SIZE_PROPERTY = new RegExp(`^${SIZE_PROPERTIES}$`);
// The text of a finding of declaration-property-value-disallowed-list (the rule reports through one message for every pattern it holds): the product asks for a size
// token, every other finding keeps the message of stylelint.
function disallowedMessage(property, value) {
  if (SIZE_PROPERTY.test(property) && SPACING_PRODUCT.test(value)) {
    return `Use a size token: "${value}" in "${property}" is a multiple of a spacing token, a design size that no token names`;
  }
  return `Disallowed value "${value}" for property "${property}"`;
}

// A colour function whose name is written with an escape (`\72 gb(0 0 0)`). Stylelint's function rule reads the name as the value parser splits it, and
// an escape with its white space splits it, so the text of the value is judged here. A name with no backslash is the function rule's alone (one finding,
// not two). Outside strings, like a unit. The lookahead for the backslash reads at most 96 characters (the longest spelled name, `light-dark`, has 10
// characters of at most 8 each, white space and the escape's own digits included), so that a long run of characters is not read again from every position.
// Read like RAW_UNIT (the three readings, see OUTSIDE_BODY): a value with every string closed is read once from the left, where a unit is a string, a backslash with a quote or
// a backslash, a backslash before any other character (that character is then a unit of its own, so a name may start there), or any other character; a name is tried at the
// start of a unit, and after the first backslash of a pair of backslashes (the name's own first backslash is the second of the pair). Any other value with at most
// STRETCH_QUOTES quote characters is read by stretches (the guard asked once per stretch between two quote characters that may hold a name, a stretch with no backslash skipped);
// any other value is judged by the guard at each position, as before: quadratic only when many of its strings each hold a name, the cost the guard had; a value with no
// name and at most STRETCH_QUOTES quote characters is linear with a higher constant than the guard (see the end of the comment at OUTSIDE_BODY for the measured factors).
const ESCAPED_NAME = `(?<![A-Za-z0-9_-])(?=[^\\s(,]{0,96}\\\\)(?:${spellAny(COLOUR_FUNCTIONS)})\\(`;
const ESCAPED_NAME_AT_UNIT = `(?:\\\\(?=\\\\))?${ESCAPED_NAME}`;
const ESCAPED_PLAIN_UNIT = `(?:\\\\["'\\\\]|\\\\(?![\\\\"'])|[^"'\\\\])`;
const ESCAPED_NEAR = `(?:\\\\["']|[^"'])*?\\\\`;
const ESCAPED_LOOP_ONE_PASS = `(?:${STRING_DOUBLE}|${STRING_SINGLE}|${ESCAPED_PLAIN_UNIT})*?`;
const ESCAPED_LOOP_STRETCH = `(?:|(?:${ESCAPED_PLAIN_UNIT}|["'])*?["'])(?=${ESCAPED_NEAR})${OUTSIDE_STRINGS}${ESCAPED_PLAIN_UNIT}*?`;
const ESCAPED_COLOUR_FUNCTION = new RegExp(
  `^(?:(?=${OUTSIDE_BODY})${ESCAPED_LOOP_ONE_PASS}|(?!${OUTSIDE_BODY})(?:(?=${FEW_QUOTES})${ESCAPED_LOOP_STRETCH}|(?!${FEW_QUOTES})[^]*?))${ESCAPED_NAME_AT_UNIT}${OUTSIDE_STRINGS}`,
);

// A token of a stylesheet, left to right: an at-keyword, or an identifier (an escape in it included), read whole. Strings and comments are skipped by the scan.
const AT_KEYWORD_Y = new RegExp(`@(${CSS_IDENT})`, 'ys');
const IDENT_Y = new RegExp(CSS_IDENT, 'ys');

// The names (without the leading "--") of the custom properties that the text of a stylesheet defines, added to `names`: a declaration `--name: ...`
// at the start of a statement and a registration `@property --name`. The name and the at-keyword are identifiers, so they are read decoded (`@\70 roperty
// --\61 `, a declaration of the name `--a`); the white space is that of CSS (U+00A0 is a character of a name); a comment, a string and an escaped
// character (`\/` opens no comment) are skipped. One pass, left to right.
function definedNames(source, names) {
  const css = preprocess(source).text;
  const n = css.length;
  const isSpace = (c) => c === ' ' || c === '\t' || c === '\n';
  let i = 0;
  let boundary = true; // a declaration may start here: after the start, white space, a comment, `;`, `{` or `}`
  let afterProperty = false; // the last token was the at-keyword @property
  while (i < n) {
    const c = css[i];
    if (isSpace(c)) {
      i++;
      boundary = true;
    } else if (c === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2);
      if (close < 0) break; // a comment that is not closed runs to the end of the text
      i = close + 2;
      boundary = true;
    } else if (c === '"' || c === "'") {
      // A string ends at its quote, or before a newline (a string that is not closed); an escape is one unit.
      let j = i + 1;
      while (j < n && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      i = Math.min(j + (css[j] === c ? 1 : 0), n);
      boundary = false;
      afterProperty = false;
    } else if (c === '@') {
      AT_KEYWORD_Y.lastIndex = i;
      const m = AT_KEYWORD_Y.exec(css);
      afterProperty = m !== null && asciiLower(decodeIdent(m[1])) === 'property';
      i = m === null ? i + 1 : AT_KEYWORD_Y.lastIndex;
      boundary = false;
    } else {
      IDENT_Y.lastIndex = i;
      const m = IDENT_Y.exec(css);
      if (m === null) {
        i++;
        boundary = c === ';' || c === '{' || c === '}';
        afterProperty = false;
        continue;
      }
      const name = decodeIdent(m[0]);
      i = IDENT_Y.lastIndex;
      if (name.length > 2 && name.startsWith('--')) {
        let j = i;
        while (j < n && isSpace(css[j])) j++;
        if (afterProperty || (boundary && css[j] === ':')) names.add(name.slice(2));
      }
      boundary = false;
      afterProperty = false;
    }
  }
}

// The names (without the leading "--") of the custom properties declared in the style layer and the entity stylesheets: `names` for every
// stylesheet, `frameNames` for the frame stylesheets, which see those and their own (UI-WEB-8). `frames` are the frame stylesheets.
function definedCustomProperties(root, style) {
  const names = new Set();
  const { entries } = discover(root);
  const frames = frameSheets(root, entries);
  // A block sets the hook of a base element nested in it, so the hooks of an entity are not private (UI-WEB-8).
  const dirs = [style, ...entries.map((e) => `${e.path}/design`)];
  const files = [...new Set(dirs.flatMap((d) => listFiles(root, d, '.css')))];
  const read = (rel, into) => definedNames(fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8'), into);
  // The copy of a frame stylesheet declares what its source declares.
  const isFrame = (rel) => frames.has(rel) || frames.has(rel.replace(/\.inline\.css$/, '.css'));
  for (const rel of files) if (!isFrame(rel)) read(rel, names);
  const frameNames = new Set(names);
  for (const rel of frames) read(rel, frameNames);
  return { names: [...names].sort(), frameNames: [...frameNames].sort(), frames: [...frames].sort() };
}

// A var() naming anything but a defined name. With no definition at all every var() is unknown. The name that a var() references is compared as written, with
// the names that the stylesheets define decoded: `var(--a\31 )` is reported as an unknown variable, and the name is spelled plain (`var(--a1)`). A pattern that
// spelled every defined name in every spelling grows with the number of names (3000 names: a pattern too large to compile), so the escaped reference is a known
// limit of this rule, not a case it supports.
function unknownVariable(names) {
  const known = names.length === 0 ? '(?!)' : `(?:${names.map(escapeRegExp).join('|')})`;
  return new RegExp(`${VAR}\\(${WS}*${TWO_DASHES}(?!${known}${WS}*[,)])`);
}

function fontFamilyPart() {
  const reference = `${VAR}\\(${WS}*${TWO_DASHES}${NAME_CHARS}+${WS}*`;
  return `(?:${reference}(?:,${WS}*${reference}\\))?\\)|${spellAny(KEYWORD_FONT_FAMILIES)})`;
}

// A path as literal glob text: each metacharacter goes into a one-character class. A backslash escape does not
// work (measured with stylelint 17.16.0: the glob then matches nothing), the class does.
function globLiteral(p) {
  return p.replace(/[()[\]{}!@+?*|]/g, '[$&]');
}

function build(root) {
  const cfg = loadConfig(root);
  const { names: defined, frameNames, frames } = definedCustomProperties(root, cfg.style);
  const everyProperty = '/.*/';
  const sizeProperties = `/^${SIZE_PROPERTIES}$/i`;
  const fourProperties = `/^(?:${spellAny(['font-weight', 'line-height', 'z-index', 'opacity'])})$/i`;
  const part = fontFamilyPart();
  const fontFamily = new RegExp(`^${WS}*${part}(?:${WS}*,${WS}*${part})*${WS}*$`, 'i');
  // A property key of stylelint's rules is the name or a `/regular expression/`: a name would miss the spellings of the property (`\66 ont-family`).
  const propertyKey = (name) => `/^${spell(name)}$/i`;
  const valueRules = (withFourProperties, names) => {
    const list = { [everyProperty]: [RAW_UNIT, unknownVariable(names), RAW_FALLBACK, ESCAPED_COLOUR_FUNCTION] };
    if (withFourProperties) list[fourProperties] = [RAW_BARE_NUMBER];
    // The rule reports a declaration when any entry whose key matches the property holds a matching pattern, so this key adds to the one above and replaces nothing (a size
    // property is still judged for a raw length and the rest); only a key written the same would replace another, and the keys differ.
    list[sizeProperties] = [SPACING_PRODUCT];
    return list;
  };
  // The primary option, and the one secondary option the rule takes: the text of a finding.
  const disallowed = (withFourProperties, names = defined) => [valueRules(withFourProperties, names), { message: disallowedMessage }];
  const slash = (p) => p.split(path.sep).join('/');
  // One glob per block, screen and layout entity: its `design/` subfolder (UI-WEB-117). A base element paints, so its
  // subfolder has none. A directory of the old layout under the root is the error of the discovery (UI-WEB-119).
  const layoutOnly = discover(root).entries.filter((e) => e.level === 'block' || e.level === 'screen' || e.level === 'layout')
    .map((e) => `${globLiteral(slash(path.join(root, ...e.path.split('/'), 'design')))}/**/*.css`);
  const blockOnly = discover(root).entries.filter((e) => e.level === 'block')
    .map((e) => `${globLiteral(slash(path.join(root, ...e.path.split('/'), 'design')))}/**/*.css`);
  return {
    // The generated file is the one place a value is written down. A generated style copy (`*.inline.css`,
    // UI-WEB-55) is its stylesheet with icons inlined as data: URLs; the original is what is linted.
    // Both entries are absolute: stylelint resolves a relative glob against the directory of the config file
    // that declares it, and a consumer extends this config from the vendored directory, so `**/*.inline.css`
    // would match nothing under the consumer's style directory (UI-WEB-13).
    // The root is literal text inside a glob, so its metacharacters are neutralised (a Windows checkout under
    // `Program Files (x86)` otherwise matches nothing).
    ignoreFiles: [
      `${globLiteral(slash(path.join(root, ...cfg.style.split('/'))))}/tokens.css`,
      `${globLiteral(slash(path.join(root, ...cfg.style.split('/'))))}/**/*.inline.css`,
      // The generated copies in the `design/` subfolder of an entity are not linted either (UI-WEB-13, UI-WEB-55).
      `${globLiteral(slash(root))}/**/design/**/*.inline.css`,
    ],
    rules: {
      'color-no-hex': true,
      'color-named': 'never',
      'function-disallowed-list': [new RegExp(`^(?:${spellAny(COLOUR_FUNCTIONS)})$`, 'i')],
      'declaration-property-value-disallowed-list': disallowed(true),
      'declaration-property-value-allowed-list': { [propertyKey('font-family')]: [fontFamily] },
    },
    overrides: [
      // Stylelint refuses an override with no file: a project with no such entity has no such stylesheet.
      ...(layoutOnly.length === 0 ? [] : [{
        // Absolute, like ignoreFiles above: a consumer extends this config from the vendored directory.
        files: layoutOnly,
        rules: {
          'property-allowed-list': [LAYOUT_PROPERTIES],
          'at-rule-allowed-list': ['media', 'container', 'supports'],
          'declaration-property-value-allowed-list': { [propertyKey('position')]: [new RegExp(`^${WS}*(?:${spellAny(['sticky', 'static'])})${WS}*$`, 'i')] },
        },
      }]),
      // A block stylesheet keeps its one required top-level `@scope` block (UI-WEB-83) and inside it holds layout properties
      // and token values only, which the override above judges at any depth; a screen or a layout has no `@scope` block, so
      // `@scope` there stays a disallowed at-rule (UI-WEB-109). That the block is single and top-level is the scope rule of the
      // class-ownership check (UI-WEB-85), not a stylelint rule. Listed after the override above so its at-rule list wins.
      ...(blockOnly.length === 0 ? [] : [{
        files: blockOnly,
        rules: { 'at-rule-allowed-list': ['media', 'container', 'supports', 'scope'] },
      }]),
      // Listed after the layout-only overrides, so a frame stylesheet takes none of them (UI-WEB-117).
      ...(frames.length === 0 ? [] : [{
        files: frames.map((rel) => globLiteral(slash(path.join(root, ...rel.split('/'))))),
        rules: {
          'property-allowed-list': null,
          'at-rule-allowed-list': null,
          'declaration-property-value-disallowed-list': disallowed(true, frameNames),
          'declaration-property-value-allowed-list': { [propertyKey('font-family')]: [fontFamily] },
        },
      }]),
      {
        files: ['**/*.fonts.css'],
        rules: {
          'declaration-property-value-disallowed-list': disallowed(false),
          'declaration-property-value-allowed-list': null,
        },
      },
    ],
  };
}

// The project is the application root of `.claude/project-layout.json` (UI-ROOT-8): the directory stylelint runs in, or the application root
// when stylelint runs in the repository root of a project whose package lies below it. Without a layout file the two are one.
module.exports = build(appRootOf(process.cwd()));
// Not enumerable, so stylelint never sees them as config keys; the tests build a config for a fixture root.
Object.defineProperty(module.exports, 'build', { value: build });
// The scan of the defined names, for the cost rows of the tests (a scan of the text, with no directory to read).
Object.defineProperty(module.exports, 'definedNames', { value: definedNames });
// The two patterns that judge a value at each position (the judgment of RAW_UNIT and ESCAPED_COLOUR_FUNCTION before they read a value once from the left), for the
// tests: the one-pass reading must give the same finding on every value.
Object.defineProperty(module.exports, 'eachPosition', {
  value: {
    RAW_UNIT: new RegExp(`^${RAW_UNIT_EACH_POSITION}`, 'i'),
    SPACING_PRODUCT: new RegExp(`^${LOOP_EACH_POSITION}${SPACING_PRODUCT_TAIL}${OUTSIDE_STRINGS}`),
    ESCAPED_COLOUR_FUNCTION: new RegExp(`${ESCAPED_NAME}${OUTSIDE_STRINGS}`),
  },
});
