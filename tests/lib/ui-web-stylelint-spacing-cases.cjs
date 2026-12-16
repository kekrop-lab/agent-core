// tests/lib/ui-web-stylelint-spacing-cases.cjs - the cases of tests/ui-web-stylelint.test.sh for a size made by multiplying a spacing token (facts UI-WEB-549,
// UI-WEB-550, UI-WEB-551; UI-WEB-11 and UI-WEB-108 for the rules that keep applying beside it): the shipped stylelint config of stack/ui-web rejects a size property whose value
// holds a lone product or quotient of a `--space-` token and a number, and nothing else. Every size property and every form of the facts, the negative forms, the spellings,
// CSS white space, strings and url(), the one reading from the left against the judgment at each position, and the cost ratio on long values. Each declaration is judged
// by the rules as data (a copy of stylelint's matching) and, when the stylelint package is installed, by the real stylelint on the same text. Test sources are ASCII only.
// Node core only.
// The cost rows were cut to those a mutant of the pattern needs: each kept row is the only one that a semantics-preserving cost mutant of its position breaks (a nested quantifier
// on the token name or on the white space after the operator, a scan ahead for `(` after a function name or after `(`); a dropped row is one whose mutant another row breaks.
// The split: the model sections (the fuzz corpora, the cost rows, the ratio check) read the regular expressions only, so they run when stylelint is NOT installed (the core job) and
// are skipped when it is (the real run repeats nothing); the real run adds what needs stylelint: the declarations through it and the messages.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const { ratioRows, BOUND } = require('./cost-ratio-rows.cjs');
const { costRatio } = require('./cost-ratio.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-web', 'tooling');
const configModule = require(path.join(TOOLING, 'stylelint.config.cjs'));

// ---- the project: one entity of each level that has a stylesheet of its own, and the tokens the cases name ---------------------------------------------
const SCREEN = 'src/features/shop/screens/home';
const BLOCK = 'src/ui/blocks/forms/field';
const BASE = 'src/ui/base/kit/chip';
const root = tmp('ui-web-stylelint-spacing');
function putEntity(dir, level) {
  const name = path.posix.basename(dir);
  const states = [{ name: 'default', sample: `${dir}/design/samples/default.html` }];
  put(root, `${dir}/design/samples/default.html`, '<p></p>');
  put(root, `${dir}/design/${name}.css`, '.x { }\n');
  let spec;
  if (level === 'screen') spec = { level, route: '/x', layout: 'main', builtFrom: ['DS-X'], states };
  else {
    spec = { level, id: `DS-${name.toUpperCase()}`, version: 1, sizes: [], variants: [], states, events: [], textSlots: [], styles: [`${dir}/design/${name}.css`] };
    if (level === 'block') spec.builtFrom = ['DS-X'];
  }
  put(root, `${dir}/design/${name}.json`, spec);
}
putEntity(SCREEN, 'screen');
putEntity(BLOCK, 'block');
putEntity(BASE, 'base');
// Every name a case uses is defined, so that no case is a finding of the rule for an unknown var(). `--Space-8`, `--spacer-2`, `--space2`, `--gap-2` and `--spacing-2` are
// tokens of another group, or named so that they do not start with `--space-`.
const TOKENS = ['space-2', 'space-5', 'space-8', 'space-a1', 'space-', 'Space-8', 'SPACE-8', 'spacer-2', 'space2', 'gap-2', 'spacing-2', 'size-card', 'size-cell', 'cols', 'w'];
put(root, 'design/style/tokens.css', `:root {\n${TOKENS.map((t) => `  --${t}: 1;`).join('\n')}\n}\n`);
const config = configModule.build(root);
const base = root.split(path.sep).join('/');
const FILES = {
  base: 'src/comp/c.css',
  'base element': `${BASE}/design/chip.css`,
  block: `${BLOCK}/design/field.css`,
  'layout-only (screen)': `${SCREEN}/design/home.css`,
  fonts: 'design/style/inter.fonts.css',
};
const STYLESHEETS = ['base', 'layout-only (screen)'];

// ---- the rules as data -------------------------------------------------------------------------------------------------------------------------------
const keyRegExp = (key) => { const m = /^\/(.*)\/([a-z]*)$/.exec(key); return m ? new RegExp(m[1], m[2]) : null; };
const keyMatches = (key, prop) => { const re = keyRegExp(key); return re ? re.test(prop) : key === prop; };
function rulesFor(file) {
  const rules = Object.assign({}, config.rules);
  for (const o of config.overrides) {
    const hit = o.files.some((g) => {
      if (g === '**/*.fonts.css') return file.endsWith('.fonts.css');
      const dir = g.slice(0, -'/**/*.css'.length).replace(/\[([()[\]{}!@+?*|])\]/g, '$1');
      return g.endsWith('/**/*.css') && file.startsWith(`${dir}/`);
    });
    if (hit) Object.assign(rules, o.rules);
  }
  return rules;
}
// The rule reports a declaration when ANY key that matches the property holds a pattern that matches the value (the source of stylelint 17.16.0); the allowed list of a
// property reports when no pattern of it matches. The property list of a layout-only stylesheet reports a property that no entry matches.
function modelRejects(prop, value, file) {
  const rules = rulesFor(`${base}/${file}`);
  const props = rules['property-allowed-list'];
  if (props && !props.some((p) => (p instanceof RegExp ? p.test(prop) : p === prop))) return true;
  const dis = rules['declaration-property-value-disallowed-list'][0];
  for (const [key, list] of Object.entries(dis)) if (keyMatches(key, prop) && list.some((re) => re.test(value))) return true;
  const allowed = rules['declaration-property-value-allowed-list'];
  if (allowed) for (const [key, list] of Object.entries(allowed)) if (keyMatches(key, prop) && !list.some((re) => re.test(value))) return true;
  return false;
}

// ---- the real stylelint, when this machine has it -----------------------------------------------------------------------------------------------------
let stylelint = null;
try { stylelint = require('stylelint'); } catch (_) { stylelint = null; }
put(root, 'stylelint.config.cjs', `module.exports = require(${JSON.stringify(path.join(TOOLING, 'stylelint.config.cjs'))}).build(${JSON.stringify(root)});\n`);
// The warnings of a stylesheet, whole.
const lintWarnings = async (file, css) => {
  put(root, file, css);
  const r = await stylelint.lint({ files: [path.join(root, file)], configFile: path.join(root, 'stylelint.config.cjs') });
  return r.results[0].warnings;
};
// Many declarations in one stylesheet, one run: a declaration is a finding when a warning starts on its first line.
const realRejects = async (file, decls) => {
  let css = '.a {\n';
  const lines = [];
  let line = 2;
  for (const [prop, value] of decls) {
    lines.push(line);
    const text = `  ${prop}: ${value};\n`;
    css += text;
    line += text.split('\n').length - 1;
  }
  css += '}\n';
  const hit = new Set((await lintWarnings(file, css)).map((w) => w.line));
  return lines.map((l) => hit.has(l));
};

// ---- the cases ---------------------------------------------------------------------------------------------------------------------------------------
const WIDTHS = ['width', 'height', 'inline-size', 'block-size'];
const SIZE_PROPERTIES = [...WIDTHS, ...WIDTHS.map((p) => `min-${p}`), ...WIDTHS.map((p) => `max-${p}`), 'flex', 'flex-basis', 'grid-template', 'grid-template-columns', 'grid-template-rows',
  'grid-auto-columns', 'grid-auto-rows'];
const FORMS = ['var(--space-8) * 2.3', '2.3 * var(--space-8)', 'var(--space-8) / 2', 'var(--space-8)*2', '2*var(--space-8)', 'var(--space-8)/2', 'var(--space-8) * -2', '.5 * var(--space-8)',
  '1e1 * var(--space-8)', 'var(--space-a1) * 3', 'var(--space-) * 3', 'var( --space-8 ) * 3', 'var(--space-8) * +2'];
// [property, value, finding, label, fact ids]
const cases = [];
// A layout-only stylesheet rejects a property outside its list whatever the value, so a case on such a property runs in a base stylesheet only.
const add = (prop, value, finding, label, ids, baseOnly = false) => cases.push([prop, value, finding, label, ids, baseOnly]);
const wrap = (prop, inner) => (prop === 'flex' ? `1 1 ${inner}` : inner);

// UI-WEB-549: every size property, every form of a product, in calc()
for (const prop of SIZE_PROPERTIES) for (const form of FORMS) add(prop, wrap(prop, `calc(${form})`), true, `${prop} holds calc(${form})`, 'UI-WEB-549');
// the forms the fact names
add('width', 'calc(var(--space-8) * 2.3)', true, 'the example of the fact', 'UI-WEB-549');
add('flex', '1 1 calc(var(--space-8) * 3)', true, 'the flex example of the fact', 'UI-WEB-549');
add('grid-template-columns', 'repeat(auto-fit, minmax(calc(var(--space-8) * 2.4), 1fr))', true, 'the grid example of the fact', 'UI-WEB-549');
// an argument of min(), max(), clamp(), minmax() and fit-content(), the first and a later one
for (const prop of ['width', 'min-height', 'inline-size']) {
  for (const [fn, args] of [
    ['min', ['PRODUCT, 100%', '100%, PRODUCT', '100%,PRODUCT', '10%, PRODUCT, 100%']], ['max', ['PRODUCT, 100%', '100%, PRODUCT']],
    ['clamp', ['PRODUCT, 50%, 100%', '10%, PRODUCT, 100%', '10%, 50%, PRODUCT', '10%, 50%,\tPRODUCT']],
    ['minmax', ['PRODUCT, 1fr', '1fr, PRODUCT']], ['fit-content', ['PRODUCT']],
  ]) {
    for (const a of args) for (const p of ['var(--space-8) * 2', '3 * var(--space-8)', 'var(--space-8) / 4']) {
      add(prop, `${fn}(${a.replace('PRODUCT', p)})`, true, `${prop}: ${fn}(${a.replace('PRODUCT', p)})`, 'UI-WEB-549');
    }
  }
}
for (const prop of ['grid-template-columns', 'grid-template-rows', 'grid-auto-columns', 'grid-auto-rows']) {
  add(prop, 'repeat(3, minmax(var(--space-8) * 2, 1fr))', true, `${prop}: a product as the first argument of minmax()`, 'UI-WEB-549');
  add(prop, 'minmax(10%, calc(var(--space-8) * 2)) 1fr', true, `${prop}: a calc() product in the second argument of minmax()`, 'UI-WEB-549');
  add(prop, 'fit-content(calc(var(--space-8) * 2)) 1fr', true, `${prop}: a calc() product in fit-content()`, 'UI-WEB-549');
}
// a nested calc() that holds only the product is a finding wherever it stands
for (const [v, label] of [
  ['calc(100% - calc(var(--space-8) * 2))', 'as the second operand of a difference'], ['calc(calc(var(--space-8) * 2) + 10%)', 'as the first operand of a sum'],
  ['calc(calc(var(--space-8) * 2))', 'as the only content of a calc()'], ['calc(100% - calc(50% - calc(var(--space-8) * 2)))', 'three deep'],
  ['min(100%, calc(var(--space-8) * 2))', 'inside min()'], ['calc(100% - min(var(--space-8) * 2, 5%))', 'a product argument of min() inside a difference'],
  ['clamp(1px, calc(10% + calc(2 * var(--space-8))), 100%)', 'inside clamp() and a sum'], ['max(calc(var(--space-8) * 2), calc(100% - var(--space-5) * 2))', 'next to a correction'],
  ['calc(100% - var(--space-5) * 2) calc(var(--space-8) * 3)', 'the second of two values'], ['calc(var(--space-8) * 3) calc(100% - var(--space-5) * 2)', 'the first of two values'],
  ['calc((var(--space-8) * 2) + calc(var(--space-8) / 2))', 'next to a bare group'],
]) add('width', v, true, `a nested product ${label}: ${v}`, 'UI-WEB-549');

// UI-WEB-550: what is not a finding
for (const prop of SIZE_PROPERTIES) {
  for (const [v, label] of [
    ['calc(100% - var(--space-5) * 2)', 'a correction'], ['calc(var(--size-card) + var(--space-8) * 2)', 'an offset'], ['calc(var(--space-8) * 2 + 10%)', 'a product first, then a sum'],
    ['calc(10% - 2 * var(--space-8))', 'a number first, then a difference'], ['calc(var(--size-cell) * 7)', 'a token of another group'], ['calc(7 * var(--size-cell))', 'a token of another group, number first'],
    ['calc(var(--size-cell) / 2)', 'a quotient of a token of another group'], ['var(--space-8)', 'a spacing token alone'], ['calc(var(--space-8))', 'a spacing token alone in calc()'],
    ['calc(100% - (var(--space-8) * 2))', 'a product in a bare group, an operand of a difference'], ['calc((var(--space-8) * 2) + 10%)', 'a product in a bare group, an operand of a sum'],
    ['calc(var(--spacer-2) * 2)', 'a name that starts with --spacer-'], ['calc(var(--space2) * 2)', 'a name with no dash after space'], ['calc(var(--gap-2) * 2)', 'a token of the group gap'],
    ['calc(var(--spacing-2) * 2)', 'a token of the group spacing'], ['calc(var(--Space-8) * 2)', 'a name in another case: custom property names are case-sensitive'],
    ['min(100%, var(--space-8))', 'a spacing token alone in min()'], ['min(100%, var(--size-cell) * 2)', 'a token of another group as an argument'],
  ]) add(prop, wrap(prop, v), false, `${prop} holds ${v}: ${label}`, 'UI-WEB-550');
}
// the same product in another property
for (const prop of ['padding', 'margin', 'gap', 'row-gap', 'column-gap', 'inset', 'top', 'left', 'translate', 'flex-grow', 'flex-shrink', 'order', 'grid-column', 'grid-row']) {
  for (const v of ['calc(var(--space-8) * 2)', 'calc(2.3 * var(--space-8))', 'calc(var(--space-8) / 2)', 'min(100%, var(--space-8) * 2)']) add(prop, v, false, `${prop} holds ${v}: not a size property`, 'UI-WEB-550', prop === 'translate');
}
add('transform', 'translate(calc(var(--space-8) * 2), 0)', false, 'transform holds a product', 'UI-WEB-550', true);
add('margin-inline', 'calc(var(--space-8) * 2)', false, 'margin-inline holds a product', 'UI-WEB-550');
add('padding-block', 'calc(var(--space-8) * 2)', false, 'padding-block holds a product', 'UI-WEB-550');
add('overflow', 'calc(var(--space-8) * 2)', false, 'overflow holds a product (a name that merely starts like a size property)', 'UI-WEB-550');
add('width-x', 'calc(var(--space-8) * 2)', false, 'a name that only starts with width', 'UI-WEB-550', true);
add('flexx', 'calc(var(--space-8) * 2)', false, 'a name that only starts with flex', 'UI-WEB-550', true);

// UI-WEB-551: every spelling CSS allows for the names, CSS white space, strings and url()
for (const [v, label] of [
  ['CALC(var(--space-8) * 2)', 'a capital function name'], ['Calc(var(--space-8) * 2)', 'a mixed-case function name'], ['\\63 alc(var(--space-8) * 2)', 'an escaped first letter of calc'],
  ['c\\61 lc(var(--space-8) * 2)', 'an escaped letter of calc'], ['\\63\\61\\6c\\63 (var(--space-8) * 2)', 'calc escaped letter by letter'],   ['calc(VAR(--space-8) * 2)', 'a capital var in calc'], ['calc(v\\61 r(--space-8) * 2)', 'an escaped var'], ['calc(\\76 ar(--space-8) * 2)', 'an escaped v'],
  ['calc(var(--\\73 pace-8) * 2)', 'an escaped s in the name of the token'], ['calc(var(--s\\70 ace-8) * 2)', 'an escaped p in the name of the token'], ['calc(var(--space\\2d 8) * 2)', 'an escaped dash in the name'],
  ['calc(var(-\\2d space-8) * 2)', 'an escaped second dash'], ['calc(var(--space-a\\31 ) * 2)', 'an escaped digit in the name of the token'], ['calc(var(--space-\\31 0) * 2)', 'an escaped digit first'],
  ['calc(var(--space-8) * 2E1)', 'a capital exponent'], ['calc(var(--space-8) * 2e-1)', 'a negative exponent'], ['MIN(100%, var(--space-8) * 2)', 'a capital min'],
  ['m\\69 n(100%, var(--space-8) * 2)', 'an escaped letter of min'], ['\\6d ax(100%, var(--space-8) * 2)', 'an escaped max'], ['CLAMP(1px, var(--space-8) * 2, 5px)', 'a capital clamp'],
  ['MINMAX(var(--space-8) * 2, 1fr)', 'a capital minmax'], ['m\\69 nmax(var(--space-8) * 2, 1fr)', 'an escaped minmax'], ['FIT-CONTENT(var(--space-8) * 2)', 'a capital fit-content'],
  ['fit\\2d content(var(--space-8) * 2)', 'an escaped dash of fit-content'], ['f\\69 t-content(var(--space-8) * 2)', 'an escaped letter of fit-content'],
  ['1fr, \\63 alc(var(--space-8) * 2)', 'after a comma, an escaped calc'],
]) add('width', v, true, `a spelling: ${v}: ${label}`, 'UI-WEB-551');
for (const [label, ws] of [['a space', ' '], ['a tab', '\t'], ['a newline', '\n'], ['a carriage return', '\r'], ['a form feed', '\f'], ['a carriage return and a newline', '\r\n'], ['two kinds', ' \t\n']]) {
  add('width', `calc(${ws}var(--space-8)${ws}*${ws}2${ws})`, true, `${label} around every part of the product`, 'UI-WEB-551');
  add('width', `calc(var(--space-8)${ws}/${ws}2)`, true, `${label} around the slash`, 'UI-WEB-551');
  add('width', `calc(var(${ws}--space-8${ws})${ws}*${ws}2)`, true, `${label} inside var()`, 'UI-WEB-551');
  add('width', `min(100%,${ws}var(--space-8) * 2${ws})`, true, `${label} after the comma of min()`, 'UI-WEB-551');
  add('width', `clamp(1px${ws},${ws}var(--space-8) * 2${ws},${ws}5px)`, true, `${label} around the commas of clamp()`, 'UI-WEB-551');
}
// U+00A0 and the other Unicode spaces are no CSS white space: they are characters of an identifier, so the value is not a lone product of a spacing token
for (const [label, v] of [
  ['before the token', 'calc(\u00a0var(--space-8) * 2)'], ['after the token', 'calc(var(--space-8)\u00a0* 2)'], ['after the operator', 'calc(var(--space-8) *\u00a02)'], ['before the closing parenthesis', 'calc(var(--space-8) * 2\u00a0)'],
  ['inside var() before the name', 'calc(var(\u00a0--space-8) * 2)'], ['an ideographic space', 'calc(var(--space-8)\u3000* 2)'],
  ['an em space after the comma of min()', 'min(100%,\u2003var(--space-8) * 2)'],
]) add('width', v, false, `a Unicode space is no CSS white space: ${label}`, 'UI-WEB-551');
add('width', 'x\u00a0calc(var(--space-8) * 2)', false, 'U+00A0 before the function name is a character of an identifier: another function', 'UI-WEB-551');
add('width', 'calc(var(--space-8\u00a0) * 2)', true, 'U+00A0 inside the name of the token is a character of the name, which still starts with --space-', 'UI-WEB-551');
// a function whose name only ends in a listed name is another function
for (const [v, label] of [['xcalc(var(--space-8) * 2)', 'xcalc'], ['mcalc(var(--space-8) * 2)', 'mcalc'], ['-calc(var(--space-8) * 2)', '-calc'], ['_min(var(--space-8) * 2, 100%)', '_min'], ['calc2(var(--space-8) * 2)', 'calc2'],
  ['x\\63 alc(var(--space-8) * 2)', 'an escaped calc after a name character']]) add('width', v, false, `another function: ${label}`, 'UI-WEB-551');
// strings and url(): nothing is judged inside
for (const [v, finding, label] of [
  ['"calc(var(--space-8) * 2)"', false, 'a quoted product'], ["'calc(var(--space-8) * 2)'", false, 'a single-quoted product'], ['"a" "calc(var(--space-8) * 2)" "b"', false, 'a product in the middle string'],
  ['url(calc(var(--space-8) * 2))', false, 'a product in an unquoted url()'], ['url("calc(var(--space-8) * 2)")', false, 'a product in a quoted url()'], ['URL(a, var(--space-8) * 2)', false, 'a product after a comma inside a capital URL('],
  ['url(a) calc(var(--space-8) * 2)', true, 'a product after a closed url()'], ['"a" calc(var(--space-8) * 2)', true, 'a product after a string'], ['calc(var(--space-8) * 2) "a"', true, 'a product before a string'],
  ['calc(var(--space-8) * 2) "calc(var(--space-8) * 2)"', true, 'a product outside and one inside a string'], ['"a \\" calc(var(--space-8) * 2) \\" b"', false, 'a product after an escaped quote inside a string'],
  ['"a \\\\" calc(var(--space-8) * 2)', true, 'a product after a string that ends in an escaped backslash'], ['url(a") calc(var(--space-8) * 2)', true, 'a product after a stray quote in an unquoted url('],
  ['\\31 0px "calc(var(--space-8) * 2)"', false, 'a product in a string after an escaped identifier'], ['url("a)b") calc(var(--space-8) * 2)', true, 'a product after a quoted url( with a parenthesis in it'],
  ['"calc(" calc(var(--space-8) * 2)', true, 'a string that holds an open function name'], ['"," var(--space-8) * 2', false, 'a comma inside a string is no argument separator'],
]) add('grid-template', v, finding, `${label}: ${v}`, 'UI-WEB-551');
add('grid-template', '"a b" calc(var(--space-8) * 2) / 1fr', true, 'a grid-template with an area string and a product track', 'UI-WEB-549');
add('grid-template', '"calc(var(--space-8) * 2)" 1fr / 1fr', false, 'a grid-template whose area string reads like a product', 'UI-WEB-551');

// UI-WEB-566: a lone product that is an argument after a comma, of any function, is a finding in a size property
for (const [v, label] of [
  ['calc(var(--w, var(--space-8) * 2))', 'the fallback of var()'], ['var(--w, var(--space-8) / 2)', 'the fallback of var() with no calc()'], ['round(var(--size-card), var(--space-8) * 2)', 'a second argument of round()'],
  ['mod(100%, 3 * var(--space-8))', 'a second argument of mod()'], ['--f(1, var(--space-8) * 2)', 'an argument of a custom function'], ['repeat(2, var(--space-8) * 2)', 'an argument of repeat()'],
  ['calc(100% - round(var(--size-card), var(--space-8) * 2))', 'inside a difference'],
]) add('width', v, true, `a later argument: ${v}: ${label}`, 'UI-WEB-566');
for (const [v, label] of [
  ['round(var(--size-card), var(--space-8) * 2 + 1%)', 'a sum after the comma'], ['round(var(--size-card), 1% + var(--space-8) * 2)', 'a sum after the comma, product last'], ['round(var(--size-card), var(--size-cell) * 2)', 'a token of another group'],
  ['round(var(--space-8) * 2 + 1%, 2)', 'a product first in a sum, no comma before it'],
]) add('width', v, false, `a later argument that is no lone product: ${v}: ${label}`, 'UI-WEB-566');
add('margin', 'round(var(--size-card), var(--space-8) * 2)', false, 'the same later argument in margin', 'UI-WEB-566');
// UI-WEB-551: a product wrapped in a group of its own is not judged
for (const v of ['calc((var(--space-8) * 2.3))', 'min((var(--space-8) * 2), 100%)', 'min(100%, (var(--space-8) * 2))', 'calc(calc((var(--space-8) * 2)))']) {
  add('width', v, false, `a product in a group of its own is not judged: ${v}`, 'UI-WEB-551');
}

// UI-WEB-11, UI-WEB-108, UI-WEB-117, UI-WEB-549: the rules for the same property keep applying beside it, in a base and in a layout-only stylesheet
const BESIDE = [
  ['width', '4px', true, 'a raw unit alone (no product): the rule of the every-property key'], ['width', 'calc(var(--space-8) * 2)', true, 'a lone product alone (no raw unit): the size key'],
  ['width', 'calc(var(--space-8) * 2) 4px', true, 'a product and a raw unit'], ['width', 'calc(var(--space-8) * 2 + 4px)', true, 'a raw unit in a sum'], ['min-width', '4px', true, 'a raw unit in min-width'],
  ['max-inline-size', '2rem', true, 'a raw unit in max-inline-size'], ['flex', '1 1 4px', true, 'a raw unit in flex'], ['flex-basis', '10vh', true, 'a raw unit in flex-basis'],
  ['grid-template-columns', 'repeat(2, 4px)', true, 'a raw unit in grid-template-columns'], ['grid-auto-rows', 'minmax(4px, 1fr)', true, 'a raw unit in grid-auto-rows'],
  ['width', 'var(--nope)', true, 'an undefined custom property'], ['width', 'var(--space-8, 4px)', true, 'a raw fallback'], ['width', 'var(--space-8, red)', true, 'a raw fallback of another kind'],
  ['width', 'calc(var(--space-8) * 2) var(--nope)', true, 'a product and an undefined custom property'], ['grid-template', '"a" calc(var(--space-8) * 2) / 1fr', true, 'a product in grid-template'],
  ['width', '50%', false, 'a percentage'], ['width', 'var(--size-card)', false, 'a size token'], ['width', 'calc(var(--size-card) + var(--space-8) * 2)', false, 'a size token and a spacing offset'],
  ['width', 'calc(100% - var(--space-5) * 2)', false, 'a correction'], ['width', '0', false, 'zero'], ['flex', '1 1 0', false, 'flex numbers'], ['grid-template-columns', '1fr 2fr', false, 'fr tracks'],
  ['grid-template-columns', 'repeat(auto-fit, minmax(var(--size-cell), 1fr))', false, 'a size token in minmax()'],
];
for (const [prop, value, finding, label] of BESIDE) add(prop, value, finding, `beside: ${label}`, 'UI-WEB-11 UI-WEB-108 UI-WEB-549');

// ---- the model on every case, in every kind of stylesheet --------------------------------------------------------------------------------------------------
for (const [prop, value, finding, label, ids, baseOnly] of cases) {
  for (const kind of STYLESHEETS) if (!baseOnly || kind === 'base') eq(`${ids} [${kind}] ${label}`, finding, modelRejects(prop, value, FILES[kind]));
}
// A product is a finding in every stylesheet the value rules reach (UI-WEB-549 applies where UI-WEB-13 applies: base elements, blocks, screens, layouts and the style layer).
for (const kind of Object.keys(FILES)) {
  eq(`UI-WEB-549 [${kind}] the product of the fact is a finding`, true, modelRejects('width', 'calc(var(--space-8) * 2.3)', FILES[kind]));
  eq(`UI-WEB-549 [${kind}] a raw unit in width is still a finding beside it`, true, modelRejects('width', '4px', FILES[kind]));
  eq(`UI-WEB-550 [${kind}] a correction is none`, false, modelRejects('width', 'calc(100% - var(--space-5) * 2)', FILES[kind]));
  eq(`UI-WEB-549 UI-WEB-550 [${kind}] the same product in padding is none`, false, modelRejects('padding', 'calc(var(--space-8) * 2)', FILES[kind]));
}
// The declaration of a custom property is not judged by the product (UI-WEB-550); in a base stylesheet its value is judged as any value is.
eq('UI-WEB-550 a custom property declaration that holds a product is none', false, modelRejects('--panel', 'calc(var(--space-8) * 2)', FILES.base));
eq('UI-WEB-550 a custom property that holds a raw unit is still a finding (UI-WEB-12)', true, modelRejects('--panel', '4px', FILES.base));

// ---- the keys: the size key adds to the every-property key and replaces nothing --------------------------------------------------------------------------
{
  const keys = Object.keys(config.rules['declaration-property-value-disallowed-list'][0]);
  eq('UI-WEB-11 UI-WEB-549 the rule holds three keys: every property, the size properties, the four bare-number properties', 3, keys.length);
  check('UI-WEB-549 the key of the size properties is not the key of every property', keys.filter((k) => k === '/.*/').length === 1, keys);
  const fonts = config.overrides.find((o) => o.files.includes('**/*.fonts.css'));
  eq('UI-WEB-549 the override of *.fonts.css holds the size key too', 2, Object.keys(fonts.rules['declaration-property-value-disallowed-list'][0]).length);
  eq('UI-WEB-549 the override of *.fonts.css keeps the message', 'function', typeof fonts.rules['declaration-property-value-disallowed-list'][1].message);
  const message = config.rules['declaration-property-value-disallowed-list'][1].message;
  check('UI-WEB-549 the message of a product asks for a size token and names the value', /size token/.test(message('width', 'calc(var(--space-8) * 2.3)')) && message('width', 'calc(var(--space-8) * 2.3)').includes('"calc(var(--space-8) * 2.3)"'), message('width', 'calc(var(--space-8) * 2.3)'));
  eq('UI-WEB-549 the message of another finding is the message of stylelint', 'Disallowed value "4px" for property "width"', message('width', '4px'));
  eq('UI-WEB-549 the message of a product in another property is the message of stylelint', 'Disallowed value "calc(var(--space-8) * 2)4px" for property "padding"', message('padding', 'calc(var(--space-8) * 2)4px'));
  check('UI-WEB-549 the message of a value that holds both a product and a raw unit asks for a size token', /size token/.test(message('width', 'calc(var(--space-8) * 2) 4px')), message('width', 'calc(var(--space-8) * 2) 4px'));
}

// ---- the one reading from the left and the judgment at each position agree --------------------------------------------------------------------------------
// The pattern of the product: the one pattern of the keys that match `width` that takes the plain product (no other pattern of the rule takes it: it holds no raw unit).
const PRODUCT = Object.entries(config.rules['declaration-property-value-disallowed-list'][0]).filter(([k]) => keyMatches(k, 'width')).flatMap(([, list]) => list).find((re) => re.test('calc(var(--space-8) * 2)'));
const eachPosition = configModule.eachPosition.SPACING_PRODUCT;
// A pattern of more than about 20000 characters is not compiled to native code (the comment at OUTSIDE_BODY in the config): the three readings of a value are repeated per pattern.
const RAW_UNIT_PATTERN = config.rules['declaration-property-value-disallowed-list'][0]['/.*/'][0];
for (const [name, re] of [['RAW_UNIT', RAW_UNIT_PATTERN], ['the spacing product', PRODUCT]]) {
  check(`UI-WEB-551 the source of ${name} stays under 20000 characters, the limit of the native compile that the comment at OUTSIDE_BODY names`, re.source.length < 20000, `${re.source.length} characters`);
}
{
  for (const [prop, value, finding, label] of cases) {
    if (!/^(?:width|grid-template)$/.test(prop)) continue;
    eq(`UI-WEB-551 the judgment at each position agrees: ${label}`, PRODUCT.test(value), eachPosition.test(value));
  }
  let seed = 20261215;
  const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >>> 8) % n; };
  const free = ['calc(var(--space-8) * 2)', '2 * var(--space-8)', ', var(--space-8) / 2', 'min(1px, var(--space-8) * 2)', 'calc(', 'CALC(', 'min(', 'max(', 'clamp(', 'minmax(', 'fit-content(', 'repeat(', 'var(--space-8)', 'var(--size-cell)', 'var(--space-2', ')', '(', ',', ', ', ' ', ' ', '*', ' * ', '/', '+', '-', '2', '2.5', '0',
    'px', '"', "'", '"', "'", '\\', '\\"', '\\63 alc(', 'url(', 'url(a)', 'x', '\n', '\u00a0', 'e1', '1fr'];
  const inside = ['calc(var(--space-8) * 2)', 'min(1px, var(--space-8) / 2)', ',', ' ', 'a', '\\"', "\\'", '\\\\', '"', "'", 'url(', '(', ')', '2 * var(--space-8)', 'var(--space-8)'];
  const outside = ['calc(var(--space-8) * 2)', 'calc(var(--space-8) * 2) ', 'calc(100% - var(--space-5) * 2) ', 'min(100%, ', 'var(--space-8) / 2', ')', ' ', ',', 'url(a)', 'url(', '\\', '1fr ', 'x'];
  if (stylelint === null) for (const [label, make] of [
    ['free', () => { let v = ''; for (let k = 1 + next(16); k > 0; k--) v += free[next(free.length)]; return v; }],
    ['strings', () => {
      let v = '';
      for (let k = 1 + next(8); k > 0; k--) {
        if (next(3) === 0) {
          const q = next(2) ? '"' : "'";
          let body = '';
          for (let m = next(8); m > 0; m--) body += inside[next(inside.length)];
          v += q + body + (next(12) ? q : '');
        } else v += outside[next(outside.length)];
      }
      return v;
    }],
  ]) {
    const N = 20000;
    let differing = 0;
    let found = 0;
    for (let i = 0; i < N; i++) {
      const value = make();
      const a = eachPosition.test(value);
      const b = PRODUCT.test(value);
      if (b) found++;
      if (a !== b) { differing++; if (differing <= 5) check(`UI-WEB-551 the judgments agree on ${JSON.stringify(value)}`, false, `each position ${a}, one reading ${b}`); }
    }
    eq(`UI-WEB-551 the judgment at each position and the one reading differ on none of ${N} values of the ${label} corpus`, 0, differing);
    check(`UI-WEB-551 the ${label} corpus holds values with and without a product (a corpus of one answer proves nothing)`, found > N / 40 && found < N * 0.9, `${found} of ${N}`);
  }
}

// ---- the real stylelint, and the cost -----------------------------------------------------------------------------------------------------------------------
(async () => {
  if (stylelint !== null) {
    for (const kind of STYLESHEETS) {
      // One stylesheet per declaration: a value with a quote that is never closed or a stray `)` makes the whole file one syntax error, and a case is judged alone.
      let judged = 0;
      let asked = 0;
      for (const [prop, value, finding, label, ids, baseOnly] of cases) {
        if (baseOnly && kind !== 'base') continue;
        // The layout-only run asks stylelint for the three properties of the facts' examples and the cases beside: the model above has judged every case in both kinds.
        if (kind !== 'base' && !/^(?:width|flex|grid-template-columns)$/.test(prop) && !/beside/.test(label)) continue;
        asked++;
        let got;
        try { [got] = await realRejects(FILES[kind], [[prop, value]]); } catch (e) { got = null; }
        // A value that stylelint cannot parse is judged by no rule (a syntax error is the finding of the parser, not of the config): only a case that is no finding may be one.
        if (got === null) { check(`${ids} [${kind}, stylelint] ${label}: ${prop}: ${JSON.stringify(value)} is not parsed, so it is no finding of a rule`, finding === false); continue; }
        judged++;
        eq(`${ids} [${kind}, stylelint] ${label}: ${prop}: ${JSON.stringify(value)}`, finding, got);
      }
      check(`UI-WEB-549 [${kind}, stylelint] nearly every case is parsed and judged`, judged > asked * 0.95, `${judged} of ${asked}`);
    }
    for (const kind of ['base element', 'block', 'fonts']) {
      const sample = [['width', 'calc(var(--space-8) * 2.3)'], ['width', '4px'], ['width', 'calc(100% - var(--space-5) * 2)'], ['padding', 'calc(var(--space-8) * 2)'], ['flex', '1 1 calc(var(--space-8) * 3)']];
      const got = await realRejects(FILES[kind], sample);
      // a layout-only stylesheet is not among these kinds; the property list there is the one of the screen above
      eq(`UI-WEB-549 [${kind}, stylelint] the product, the raw unit, the correction, the padding and the flex product`, JSON.stringify([true, true, false, false, true]), JSON.stringify(got));
    }
    // the report names the value and the line, and the message asks for a size token (UI-WEB-549)
    const w = await lintWarnings(FILES.base, '.a {\n  color: var(--space-2);\n  width: calc(var(--space-8) * 2.3);\n}\n');
    check('UI-WEB-549 the finding names the rejected value, asks for a size token and sits on the line of the declaration', w.length === 1 && w[0].line === 3 && w[0].rule === 'declaration-property-value-disallowed-list' &&
      w[0].text.includes('"calc(var(--space-8) * 2.3)"') && /size token/.test(w[0].text), JSON.stringify(w));
    const raw = await lintWarnings(FILES.base, '.a {\n  width: 4px;\n}\n');
    check('UI-WEB-549 a raw unit in a size property keeps the message of stylelint', raw.length === 1 && raw[0].text === 'Disallowed value "4px" for property "width" (declaration-property-value-disallowed-list)', JSON.stringify(raw));
    const both = await lintWarnings(FILES['layout-only (screen)'], '.s {\n  width: 4px;\n  min-width: calc(2 * var(--space-8));\n}\n');
    check('UI-WEB-549 a layout-only stylesheet reports both, each on its line', both.length === 2 && both[0].line === 2 && both[1].line === 3 && /size token/.test(both[1].text) && !/size token/.test(both[0].text), JSON.stringify(both));
  }

  // ---- the cost: the product pattern reads a long value in linear time (the cost ratio of tests/lib/cost-ratio-rows.cjs; never milliseconds) ----------------------------
  // Each row is the size at which 8 runs of N/8 units, `reps` reads each, cost about 150 ms on the host that wrote the row. The answer is what the product pattern says.
  if (stylelint === null) {
  const B = '\\';
  const P = 'calc(var(--space-8) * 2)';
  for (const re of [PRODUCT]) re.test('width calc(var(--space-8) * 2) min(1px, 2px)');
  const work = (v) => PRODUCT.test(v);
  const row = (label, n, reps, make, finding) => ({ label, n, reps, build: make, work, expected: () => String(finding) });
  const rows = [
    row('a value of characters with no product', 80000, 48, (m) => 'a '.repeat(m), false),
    row('commas and a near miss each', 20000, 19, (m) => ', var(--space-8) * '.repeat(m), false),
    row('function names that are never opened', 20000, 18, (m) => 'calc min max clamp '.repeat(m), false),
    row('opened functions that are never closed', 40000, 32, (m) => 'calc('.repeat(m), false),
    row('a product and a sum after it, each', 10000, 24, (m) => 'calc(var(--space-8) * 2 + '.repeat(m), false),
    row('white space after calc( and nothing else', 160000, 48, (m) => `calc(${' '.repeat(m)}x`, false),
    row('white space after the operator and nothing else', 160000, 48, (m) => `calc(var(--space-8) *${' '.repeat(m)}x`, false),
    row('a long name of the token', 160000, 43, (m) => `calc(var(--space-${'a'.repeat(m)}`, false),
    row('a long run of digits that ends in a letter', 160000, 55, (m) => `calc(var(--space-8) * ${'1'.repeat(m)}x`, false),
    row('a long run of escapes in a function name', 40000, 28, (m) => `${'\\63 '.repeat(m)}alc(var(--space-8) * 2`, false),
    row('a product that is a finding, after many near misses', 10000, 32, (m) => `${'calc(var(--space-8) * 2 + '.repeat(m)}${P}`, true),
    // strings and url(): a string is skipped whole, a url( body once
    row('one string of products', 10000, 64, (m) => `"${`${P} `.repeat(m)}"`, false),
    row('many closed strings, a product in each', 10000, 64, (m) => `"${P}" `.repeat(m), false),
    row('one url( that the first parenthesis closes, and products after it', 10000, 97, (m) => `url(${`${P} `.repeat(m)}`, true),
    row('a stray quote in an unquoted url( and one string of products', 10000, 64, (m) => `url(a") "${`${P} `.repeat(m)}"`, false),
  ];
  await ratioRows(rows, 'UI-WEB-551', check);
  // A value that the one-pass reading does not take never costs more than the judgment at each position, whatever the number of its strings (the same bound as the raw length).
  const cpuOf = (re, value, reps) => { const c0 = process.cpuUsage(); for (let i = 0; i < reps; i++) re.test(value); const c1 = process.cpuUsage(c0); return c1.user + c1.system; };
  for (const [label, make] of [
    ['a stray quote in an unquoted url( and many strings of products', (n) => `url(a") ${`"${P}" `.repeat(n)}`],
  ]) {
    const value = make(2000);
    let now = Infinity;
    let before = Infinity;
    for (let round = 0; round < 2; round++) { now = Math.min(now, cpuOf(PRODUCT, value, 3)); before = Math.min(before, cpuOf(eachPosition, value, 3)); }
    eq(`UI-WEB-551 ${label}: the same finding as the judgment at each position`, eachPosition.test(value), PRODUCT.test(value));
    check(`UI-WEB-551 ${label}: the cost is not above 1.5 times that of the judgment at each position`, now <= 1.5 * before, `${now} us against ${before} us`);
  }
  // The rows can fail: the judgment at each position costs about 8 times at 8 times the products inside one string (a regression turns the rows red).
  const costOf = async (units) => { const v = `"${`${P} `.repeat(units)}"`; const c0 = process.cpuUsage(); for (let i = 0; i < 4; i++) eachPosition.test(v); const c1 = process.cpuUsage(c0); return c1.user + c1.system; };
  const eachRatio = (await costRatio(costOf, 2400, 8, 1)).ratio;
  check('UI-WEB-551 the cost ratio is red on the judgment at each position (the rows can fail)', eachRatio >= BOUND, `ratio ${eachRatio.toFixed(2)}`);
  }
  finish(`ui-web-stylelint-spacing (a size made by multiplying a spacing token is a finding in every size property and form, none outside them, the other value rules keep applying beside it, every spelling and CSS white space, strings and url(), and a linear cost${stylelint !== null ? ' (also run through the real stylelint)' : ' (stylelint itself is not installed here, so its own run is skipped)'})`);
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
