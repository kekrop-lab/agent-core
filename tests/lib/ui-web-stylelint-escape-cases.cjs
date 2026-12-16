// tests/lib/ui-web-stylelint-escape-cases.cjs - the cases of tests/ui-web-stylelint.test.sh for the names that the shipped stylelint config
// (stack/ui-web/tooling/stylelint.config.cjs; fact UI-WEB-8 for the defined custom properties) reads as text: the `@property` registration and the
// declarations that define a custom property, the name `var`, a unit, `url`, a property name and a keyword written with a CSS escape (`v\61 r(`,
// `1\70 x`, `\66 ont-family`), and the white space of CSS (space, tab, newline, carriage return, form feed; never U+00A0). An escape spells the
// same name to a browser, so the config must judge it as the plain spelling. The rules are evaluated as data by a copy of stylelint's matching, as in
// tests/lib/ui-web-stylelint-cases.cjs. Test sources are ASCII only. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const repo = path.resolve(__dirname, '..', '..');
const configModule = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'stylelint.config.cjs'));

// A screen entity: its stylesheet is a layout-only one (the layout property list and the values of `position`).
const SCREEN = 'src/features/shop/screens/home';
const root = tmp('ui-web-stylelint-escape');
put(root, `${SCREEN}/design/samples/default.html`, '<p></p>');
put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-X'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] });
put(root, 'design/style/tokens.css', ':root {\n  --space-2: 8px;\n  --font-body: Inter, sans-serif;\n  --color-brand-primary: #0055ff;\n}\n');
// The defined names: a registration and a declaration written with an escape, with CSS white space of every kind, and the ones that U+00A0 would
// make another name or no name.
put(root, 'design/style/escape.css', [
  '@\\70 roperty --esc-reg { syntax: "*"; inherits: false; }',
  '@PROPERT\\59  --esc-upper { syntax: "*"; inherits: false; }',
  '@property\n\t--esc-nl { syntax: "*"; inherits: false; }',
  '@property\r\n--esc-crlf { syntax: "*"; inherits: false; }',
  '@property\f--esc-ff { syntax: "*"; inherits: false; }',
  '@\\70 roperty --\\65 sc-both { syntax: "*"; inherits: false; }',
  '@property\u00a0--nbsp-reg { syntax: "*"; inherits: false; }',
  '.x { --\\65 sc-decl: 1; --nbsp-decl\u00a0: 1; \u00a0--nbsp-before: 1; --plain-decl : 1; }',
  '.a\\/*b { --keep-slash: 1; }',
  '/* a comment */ .y { --after-comment: 1; }',
  '/* --in-comment: 1; */',
  '.z { a:--no-colon-start: 1; b: (--no-paren-start: 1); }',
  '.w { --a1x: 1; --\\72 ef-e: 1; --Mixed-Case: 1; }',
  '@propertyx --not-reg { }',
  '@property-x --not-reg2 { }',
  '',
].join('\n'), 'utf8');
// the text above has U+00A0 as a JavaScript escape; the file holds the UTF-8 character
const config = configModule.build(root);

function parseKey(key) {
  const m = /^\/(.*)\/([a-z]*)$/.exec(key);
  return m ? new RegExp(m[1], m[2]) : null;
}
function keyMatches(key, prop) {
  const re = parseKey(key);
  return re ? re.test(prop) : key === prop;
}
function rulesFor(file) {
  const rules = Object.assign({}, config.rules);
  for (const o of config.overrides) {
    if (o.files.some((g) => overrideMatches(g, file))) Object.assign(rules, o.rules);
  }
  return rules;
}
function overrideMatches(glob, file) {
  if (glob === '**/*.fonts.css') return file.endsWith('.fonts.css');
  const dir = glob.slice(0, -'/**/*.css'.length).replace(/\[([()[\]{}!@+?*|])\]/g, '$1');
  return glob.endsWith('/**/*.css') && file.startsWith(dir + '/') && file.endsWith('.css');
}
// The reason a declaration is rejected, or null (the matching of the three stylelint rules, as in the main case file).
const recorded = [];
function reject(prop, value, file) {
  const result = rejectModel(prop, value, file);
  if (value.length < 300) recorded.push([prop, value, file, result !== null]);
  return result;
}
function rejectModel(prop, value, file) {
  const rules = rulesFor(file || 'src/comp/c.css');
  const props = rules['property-allowed-list'];
  if (props && !props.some((p) => (p instanceof RegExp ? p.test(prop) : p === prop))) return 'property-allowed-list';
  const dis = (rules['declaration-property-value-disallowed-list'] || [])[0];
  if (dis) {
    for (const [key, list] of Object.entries(dis)) {
      if (keyMatches(key, prop) && list.some((re) => re.test(value))) return 'disallowed-list';
    }
  }
  const allowed = rules['declaration-property-value-allowed-list'];
  if (allowed) {
    for (const [key, list] of Object.entries(allowed)) {
      if (keyMatches(key, prop) && !list.some((re) => re.test(value))) return 'allowed-list';
    }
  }
  return null;
}
const base = root.split(path.sep).join('/');
const screenFile = `${base}/${SCREEN}/design/home.css`;
const rejected = (prop, value, file) => reject(prop, value, file) !== null;

// ---- UI-WEB-8: the custom properties that a stylesheet defines, written with an escape or with CSS white space ---------------------------------------
{
  for (const [name, why] of [
    ['esc-reg', 'an escaped @property'], ['esc-upper', 'an escaped upper-case @property'], ['esc-nl', 'a newline and a tab after @property'], ['esc-crlf', 'a carriage return and a newline after @property'],
    ['esc-ff', 'a form feed after @property'], ['esc-both', 'an escaped @property and an escaped name'], ['esc-decl', 'a declaration of an escaped name'], ['plain-decl', 'a declaration with a space before the colon'],
    ['keep-slash', 'a declaration after an escaped slash that opens no comment'], ['after-comment', 'a declaration after a comment'],
  ]) {
    eq(`UI-WEB-8 var(--${name}) is defined: ${why}`, null, reject('color', `var(--${name})`));
  }
  for (const [name, why] of [
    ['nbsp-reg', 'U+00A0 after @property is no white space'], ['nbsp-decl', 'U+00A0 before the colon is a character of the name'], ['nbsp-before', 'U+00A0 before the name is a character of the name'],
    ['in-comment', 'a definition inside a comment'], ['no-colon-start', 'a name after a colon starts no declaration'], ['no-paren-start', 'a name after a parenthesis starts no declaration'], ['not-reg', '@propertyx is another at-rule'], ['not-reg2', '@property-x is another at-rule'],
  ]) {
    eq(`UI-WEB-8 var(--${name}) is not defined: ${why}`, 'disallowed-list', reject('color', `var(--${name})`));
  }
  eq('UI-WEB-8 a defined name still passes (control)', null, reject('color', 'var(--space-2)'));
  eq('UI-WEB-8 an undefined name is still rejected (control)', 'disallowed-list', reject('color', 'var(--nope)'));
}

// ---- UI-WEB-8: the name `var` and the white space of CSS in a reference and in its fallback ------------------------------------------------------
{
  for (const v of ['v\\61 r(--nope)', 'V\\41 R(--nope)', 'v\\61 r( --nope )', '\\76 ar(--nope)', 'va\\72 (--nope)', '\\76\\61\\72 (--nope)']) {
    eq(`UI-WEB-8 ${v} is var(--nope): an undefined name is rejected`, 'disallowed-list', reject('color', v));
  }
  // `v\a r(` is `v`, U+000A, `r(`: the escape `\a` is a newline, never the letter a, so it is no var() at all
  eq('UI-WEB-8 v\\a r(--nope) is not var(): not judged', null, reject('color', 'v\\a r(--nope)'));
  eq('UI-WEB-8 an escaped var() of a defined name passes', null, reject('color', 'v\\61 r(--space-2)'));
  eq('UI-WEB-8 a raw fallback in an escaped var() is rejected', 'disallowed-list', reject('color', 'v\\61 r(--space-2, red)'));
  eq('UI-WEB-8 an escaped var() as the fallback of a var() passes', null, reject('color', 'var(--space-2, v\\61 r(--space-2))'));
  eq('UI-WEB-8 an escaped var() as the fallback of an escaped var() passes', null, reject('color', 'v\\61 r(--space-2, v\\61 r(--space-2))'));
  for (const [label, w] of [['a space', ' '], ['a tab', '\t'], ['a newline', '\n'], ['a carriage return', '\r'], ['a form feed', '\f'], ['a carriage return and a newline', '\r\n']]) {
    eq(`UI-WEB-8 ${label} before the fallback var() passes`, null, reject('color', `var(--space-2,${w}var(--space-2))`));
    eq(`UI-WEB-8 ${label} after the opening parenthesis of var() is white space`, 'disallowed-list', reject('color', `var(${w}--nope)`));
  }
  eq('UI-WEB-8 U+00A0 before the fallback var() makes another name: the fallback is not a token reference', 'disallowed-list', reject('color', 'var(--space-2,\u00a0var(--space-2))'));
  eq('UI-WEB-8 a raw fallback is rejected (control)', 'disallowed-list', reject('color', 'var(--space-2, red)'));
}

// ---- UI-WEB-8: the name that a var() references is compared as written; the names that a stylesheet defines are decoded --------------------------
{
  // defined: --a1x (plain), --ref-e (written `--\72 ef-e`), --Mixed-Case, --space-2 and --font-body (tokens.css)
  for (const v of ['var(--a1x)', 'var(--space-2)', 'var( --space-2 )', 'v\\61 r(--space-2)', 'var(--ref-e)', 'var(--Mixed-Case)', 'var(--space-2, var(--space-2))']) {
    eq(`UI-WEB-8 ${v} names a defined custom property`, null, reject('margin', v));
  }
  // The documented limit of the rule: a reference written with an escape is reported as an unknown variable, whichever name it spells. The reference is
  // written plain (`var(--a1)`); a pattern that spelled every defined name in every spelling grows with the number of names and stops compiling.
  for (const v of ['var(--a\\31 x)', 'var(--\\61 1x)', 'var(--a1\\78 )', 'var(--s\\70 ace-2)', 'var(--space-\\32 )', 'var(--\\73 pace-2)', 'var(--space\\2d 2)', 'var(--space-\\000032 )', 'var( --s\\70 ace-2 )', 'v\\61 r(--s\\70 ace-2)', 'var(--\\72 ef-e)', 'var(--re\\66 -e)', 'var(--\\4d ixed-\\43 ase)']) {
    eq(`UI-WEB-8 the escaped reference ${v} is reported as an unknown variable (a known limit)`, 'disallowed-list', reject('margin', v));
  }
  for (const v of ['var(--s\\70 ace-3)', 'var(--S\\70 ace-2)', 'var(--space-\\32 2)', 'var(--space-\\32x)', 'var(--space-2\\78 )', 'var(--mixed-case)', 'var(--a1)', 'var(--a\\31 )']) {
    eq(`UI-WEB-8 ${v} names no defined custom property`, 'disallowed-list', reject('margin', v));
  }
  eq('UI-WEB-8 a plain name and a raw fallback is rejected', 'disallowed-list', reject('margin', 'var(--space-2, 4px)'));
  eq('UI-WEB-8 an escaped name and a token fallback is reported as an unknown variable (a known limit)', 'disallowed-list', reject('margin', 'var(--s\\70 ace-2, var(--space-2))'));
  eq('UI-WEB-8 an escaped token reference in font-family is reported as an unknown variable (a known limit)', 'disallowed-list', reject('font-family', 'var(--f\\6fnt-body)'));
  eq('UI-WEB-8 a plain token reference in font-family passes', null, reject('font-family', 'var(--font-body)'));
}

// ---- units, `url`, strings, property names and keywords written with an escape ---------------------------------------------------------------------
{
  for (const v of ['1\\70 x', '1P\\58 ', '1\\000070 x', '1\\70x', '1\\72 em', '10\\6ds', '1\\52 \\45 M', '2\\56 w', '1.5\\64 eg', '-4\\70 x']) {
    eq(`the unit written ${v} is a raw length, time or angle`, 'disallowed-list', reject('width', v));
  }
  for (const v of ['0\\70 x', '0\\70 x 0\\70 x', '1\\70 xy', '1\\70 x-y', '50%', '1\\66 r']) {
    // the zero with an escaped unit, a word that only starts with a unit and a `fr` track are not raw
    eq(`${v} is not a raw value`, null, reject('grid-template-columns', v));
  }
  // a hex digit right after the escape belongs to it: `\71b` is one character (U+071B), never `q` and `b`
  eq('the escape \\71b is one character, so `1c\\71b` is no `cqb` length', null, reject('width', '1c\\71b'));
  eq('the escape \\71 b is `q` and `b`, so `1c\\71 b` is a `cqb` length', 'disallowed-list', reject('width', '1c\\71 b'));
  eq('a unit written with an escape inside a string is no unit', null, reject('content', '"1\\70 x"'));
  eq('a unit written with an escape inside url( is no unit', null, reject('background', 'url(img-1\\70 x.png)'));
  for (const v of ['\\75 rl(10px.png)', 'U\\52 L(10px.png)', '\\000075 rl(10px.png)', 'ur\\l(10px.png)', 'url(10px.png)']) {
    eq(`${v} is a url(): the size inside is no unit`, null, reject('background', v));
  }
  eq('a function whose name ends in an escaped url is another function: the size inside is raw', 'disallowed-list', reject('background', 'x\\75 rl(10px)'));
  eq('a function whose name ends in url is another function: the size inside is raw', 'disallowed-list', reject('background', 'xurl(10px)'));
  // an escaped quote does not end a string
  eq('a raw length after a string that holds an escaped quote is rejected', 'disallowed-list', reject('margin', '"a\\"b" 10px'));
  eq('a raw length before a string that holds an escaped quote is rejected', 'disallowed-list', reject('margin', '10px "a\\"b"'));
  eq('a raw length before a string that ends in an escaped backslash is rejected', 'disallowed-list', reject('margin', '10px "a\\\\" "b"'));
  eq('a raw length after a string that ends in an escaped backslash is rejected', 'disallowed-list', reject('margin', '"a\\\\" 10px'));
  eq('a length inside a string that holds an escaped quote is no length', null, reject('content', '"a\\" 10px"'));
  eq('a length inside a single-quoted string that holds an escaped quote is no length', null, reject('content', "'a\\' 10px'"));
  eq('an escaped quote outside a string is a character of an identifier, not the start of a string', 'disallowed-list', reject('margin', '10px a\\"b'));

  // a colour function whose name is written with an escape is a raw colour, as the plain name is (the value parser splits `\72 gb` at the escape's space)
  for (const v of ['\\72 gb(0 0 0)', 'r\\67 b(0 0 0)', '\\000072 gb(0, 0, 0)', 'R\\47 B(0 0 0)', '\\72 gba(0, 0, 0, 0.5)', '\\68 sl(0 0% 0%)', '\\63 olor-mix(in srgb, var(--space-2), var(--space-2))', 'color\\2d mix(in srgb, var(--space-2), var(--space-2))', '\\6c ight-dark(var(--space-2), var(--space-2))', '1px \\72 gb(0 0 0)', 'var(--space-2) \\72 gb(0 0 0)']) {
    eq(`the colour function written ${v} is a raw colour`, 'disallowed-list', reject('color', v));
  }
  eq('an escaped colour function name inside a string is no function', null, reject('content', '"\\72 gb(0 0 0)"'));
  eq('a function whose name only ends in a colour function name after an escape is another function', null, reject('color', 'x\\72 gb(0 0 0)'));
  eq('an escaped name that is no colour function is not judged', null, reject('color', '\\72 gx(0 0 0)'));
  check('the function rule holds the colour functions in every spelling', ['rgb', '\\72 gb', 'R\\47 B', 'color\\2d mix'].every((n) => config.rules['function-disallowed-list'][0].test(n)) && !config.rules['function-disallowed-list'][0].test('rgbx') && !config.rules['function-disallowed-list'][0].test('x\\72 gb'));

  // property names
  eq('the property font-family written with an escape is judged as font-family', 'allowed-list', reject('\\66 ont-family', 'Inter, sans-serif'));
  eq('the property font-family written with a hyphen escape is judged as font-family', 'allowed-list', reject('font\\2d family', 'Inter'));
  eq('the property font-family in capitals is judged as font-family', 'allowed-list', reject('FONT-FAMILY', 'Inter'));
  eq('font-family with a token written with an escape passes', null, reject('\\66 ont-family', 'var(--font-body)'));
  for (const [prop, value] of [['font-\\77 eight', '700'], ['\\6f pacity', '0.5'], ['z-\\69 ndex', '10'], ['line\\2d height', '1.5'], ['Z-INDEX', '10']]) {
    eq(`the property ${prop} is judged as its plain name: a bare number is raw`, 'disallowed-list', reject(prop, value));
  }
  for (const [prop, value] of [['font-\\77 eight', 'bold'], ['\\6f pacity', '0'], ['z-\\69 ndex', 'var(--space-2)']]) {
    eq(`the property ${prop} with ${value} passes as the plain name does`, null, reject(prop, value));
  }
  // the layout list of a screen stylesheet
  for (const prop of ['\\64 isplay', 'DISPLAY', 'grid\\2dtemplate-columns', '\\70 adding-top', 'padding\\2d top', '\\6d argin', 'min\\2d width', '\\6d in-width', '\\47 ap', 'flex\\2d direction', 'justify\\2d content', 'align-\\69 tems', 'inset\\2d inline']) {
    eq(`the property ${prop} is a layout property of a screen stylesheet`, null, reject(prop, 'var(--space-2)', screenFile));
  }
  for (const prop of ['col\\6f r', '\\63 olor', 'back\\67 round', 'z\\2d index', '\\2d \\2d local']) {
    eq(`the property ${prop} is no layout property of a screen stylesheet`, 'property-allowed-list', reject(prop, 'var(--space-2)', screenFile));
  }
  eq('the property `gridx` is not a layout property (control)', 'property-allowed-list', reject('gridx', 'var(--space-2)', screenFile));
  eq('the property `grid\\2d` followed by nothing is the property grid- (control)', null, reject('grid\\2d', 'var(--space-2)', screenFile));
  for (const v of ['sticky', '\\73 ticky', 'S\\54 ICKY', '\\73\\74 atic', 'stat\\69 c', '\\53 tatic']) {
    eq(`position: ${v} is sticky or static`, null, reject('position', v, screenFile));
  }
  for (const v of ['fixed', '\\66 ixed', 'sticky\\ ', 'stickyx', '\\73 tickyx']) {
    eq(`position: ${v} is neither sticky nor static`, 'allowed-list', reject('position', v, screenFile));
  }
  eq('position with U+00A0 around the keyword is not the keyword', 'allowed-list', reject('position', '\u00a0sticky', screenFile));
  // the keywords of font-family
  for (const v of ['\\69 nherit', 'INHERIT', 'sans\\2d serif', '\\73 ans-serif', 'monospace\\ ', 'var(--font-body), \\73 ans-serif', 'v\\61 r(--font-body)', 'v\\61 r(--font-body), v\\61 r(--font-body)', 'system\\2d ui']) {
    eq(`font-family: ${v}`, v === 'monospace\\ ' ? 'allowed-list' : null, reject('font-family', v));
  }
  eq('font-family with U+00A0 before a keyword is not the keyword', 'allowed-list', reject('font-family', '\u00a0inherit'));
  eq('font-family with U+00A0 around a var() is not a token reference', 'allowed-list', reject('font-family', 'var(\u00a0--font-body)'));
  eq('font-family with a tab, a newline, a carriage return and a form feed around a keyword passes', null, reject('font-family', '\t\n\r\finherit \t\n\r\f'));
  eq('font-family with a comma and a carriage return passes', null, reject('font-family', 'inherit,\r\nsans-serif'));
  // a bare number with CSS white space around it is still a bare number
  for (const [label, w] of [['a tab', '\t'], ['a newline', '\n'], ['a carriage return', '\r'], ['a form feed', '\f']]) {
    eq(`a bare number with ${label} around it in z-index is raw`, 'disallowed-list', reject('z-index', `${w}10${w}`));
  }
}

////// ---- the cost: the escape-tolerant patterns and the scan of the stylesheets are linear (the cost ratio of tests/lib/cost-ratio-rows.cjs; never milliseconds) ---
// Each N is the size at which 8 runs of N/8 units cost about 150 ms on the host that wrote the row; `reps` reads of the same input fill the rest. The rows
// spawn no child process: the work is a call in this process, so the CPU time of the process is the cost of the work.
const costDone = (async () => {
  // The model is called without recording the row for the real stylelint. `answer` is the answer of a row: null, or the name of the rule that rejects.
  const judge = ([prop, value, file]) => rejectModel(prop, value, file);
  const val = (make, answer) => ({ build: make, work: judge, expected: () => String(answer) });
  await ratioRows([
    { label: 'numbers followed by an unknown unit', n: 24000, reps: 130, ...val((m) => ['margin', '1x '.repeat(m)], null) },
    { label: 'numbers and an escaped unit last', n: 24000, reps: 130, ...val((m) => ['margin', `${'1x '.repeat(m)}1\\70 x`], 'disallowed-list') },
    { label: 'a unit of escapes `\\70 `', n: 24000, reps: 54, ...val((m) => ['margin', `1${'\\70 '.repeat(m)}`], null) },
    { label: 'a raw length and strings with escaped quotes', n: 24000, reps: 653, ...val((m) => ['margin', `10px ${'"a\\"b" '.repeat(m)}`], 'disallowed-list') },
    { label: 'a string of escaped quotes', n: 80000, reps: 65, ...val((m) => ['content', `"${'\\"'.repeat(m)}" 10px`], 'disallowed-list') },
    { label: 'a string of escaped quotes that is not closed', n: 80000, reps: 9, ...val((m) => ['content', `10px "${'\\"'.repeat(m)}`], null) },
    { label: 'a var() name of escapes `\\76 `', n: 24000, reps: 82, ...val((m) => ['color', `${'\\76 '.repeat(m)}ar(--nope)`], 'disallowed-list') },
    { label: 'a var() with a name of escapes and a raw fallback', n: 24000, reps: 65, ...val((m) => ['color', `var(--${'\\61 '.repeat(m)}, red)`], 'disallowed-list') },
    { label: 'a font-family of keywords written with an escape', n: 24000, reps: 14, ...val((m) => ['font-family', Array(m).fill('\\69 nherit').join(', ')], null) },
    { label: 'a font-family of words that are no keyword', n: 24000, reps: 28, ...val((m) => ['font-family', Array(m).fill('\\69 nheri').join(', ')], 'allowed-list') },
    { label: 'a property name `grid-` and escapes in a screen stylesheet', n: 48000, reps: 743, ...val((m) => [`grid-${'\\61 '.repeat(m)}`, 'var(--space-2)', screenFile], null) },
    { label: 'a value of dots', n: 160000, reps: 54, ...val((m) => ['color', '.'.repeat(m)], null) },
    { label: 'a value of backslashes', n: 160000, reps: 5, ...val((m) => ['color', '\\'.repeat(m)], null) },
    { label: 'a value of escapes `\\72 ` and an escaped colour function last', n: 24000, reps: 54, ...val((m) => ['color', `${'\\72 '.repeat(m)}\\72 gb(0 0 0)`], 'disallowed-list') },
    { label: 'a value of escaped colour functions', n: 24000, reps: 21, ...val((m) => ['color', '\\72 gb(0 0 0) '.repeat(m)], 'disallowed-list') },
    { label: 'a value of spaces and a number', n: 160000, reps: 54, ...val((m) => ['z-index', `${' '.repeat(m)}10`], 'disallowed-list') },
    { label: 'a value of tabs and newlines around a bare number', n: 80000, reps: 47, ...val((m) => ['z-index', `${'\t\n'.repeat(m)}10${'\t\n'.repeat(m)}`], 'disallowed-list') },
    { label: 'a value of non-breaking spaces after a number', n: 160000, reps: 82, ...val((m) => ['z-index', `10${'\u00a0'.repeat(m)}`], null) },
  ], 'ui-web-stylelint-escape', check);
  // the scan of the defined names reads a long stylesheet in linear time (the scan itself: building a config reads directories, a cost that does not grow with the text);
  // the answer is the number of names it found
  const names = (css) => { const set = new Set(); configModule.definedNames(css, set); return set.size; };
  const sheet = (make, count) => ({ build: make, work: names, expected: count });
  await ratioRows([
    { label: 'declarations of custom properties', n: 40000, reps: 8, ...sheet((m) => Array.from({ length: m }, (_, i) => `--p${i}: 1;`).join('\n'), (m) => String(m)) },
    { label: 'a custom property name of escapes', n: 80000, reps: 12, ...sheet((m) => `.x { --${'\\65 '.repeat(m)}a: 1; }`, () => '1') },
    { label: '@property and a run of spaces', n: 160000, reps: 260, ...sheet((m) => `@property${' '.repeat(m)}--x { }`, () => '1') },
    { label: '@property and a run of tabs and newlines', n: 80000, reps: 322, ...sheet((m) => `@property${'\t\n'.repeat(m)}--x { }`, () => '1') },
    { label: 'an at-keyword of escapes', n: 80000, reps: 11, ...sheet((m) => `@${'\\70 '.repeat(m)}x --y { }`, () => '0') },
    { label: 'a comment that is not closed', n: 80000, reps: 4149, ...sheet((m) => `.x { --a: 1; } /* ${'\\65 '.repeat(m)}`, () => '1') },
    { label: 'comments', n: 40000, reps: 11, ...sheet((m) => Array.from({ length: m }, () => '/* c */ --a: 1;').join('\n'), () => '1') },
    { label: 'strings with escaped quotes', n: 40000, reps: 10, ...sheet((m) => Array.from({ length: m }, () => 'a { content: "\\"" }').join('\n'), () => '0') },
    { label: 'a run of non-breaking spaces before a name', n: 160000, reps: 736, ...sheet((m) => `.x { ${'\u00a0'.repeat(m)}--a: 1; }`, () => '0') },
  ], 'ui-web-stylelint-escape', check);
  const projectOf = (css) => {
    const r = tmp('ui-web-stylelint-escape-scan');
    put(r, 'design/style/tokens.css', ':root { --t: 1; }\n');
    put(r, 'design/style/big.css', css);
    return r;
  };
  for (const [label, css] of [['declarations', Array.from({ length: 50 }, (_, i) => `--p${i}: 1;`).join('\n')], ['an escaped name', '.x { --\\65 a: 1; }']]) {
    check(`the config is built for a project that holds a stylesheet of ${label}`, configModule.build(projectOf(css)).rules !== undefined);
  }
  // UI-WEB-8: the pattern of the unknown variable holds the names of the project as written, so it grows with the sum of their lengths and nothing else
  // (a pattern that spelled every name in every spelling was 990 KB for 3000 names and did not compile): 5000 names with digits stay small and compile.
  const nameCss = (m) => Array.from({ length: m }, (_, i) => `--n${i}x${i}: 1;`).join('\n');
  const built = configModule.build(projectOf(nameCss(5000)));
  const unknown = built.rules['declaration-property-value-disallowed-list'][0]['/.*/'][1];
  check('UI-WEB-8 the pattern of the unknown variable for 5000 defined names with digits is under 150 KB', unknown.source.length < 150000, `${unknown.source.length} characters`);
  check('UI-WEB-8 the pattern of the unknown variable for 5000 defined names compiles again from its source', new RegExp(unknown.source).source === unknown.source);
  check('UI-WEB-8 a defined name of the 5000 is no unknown variable, the one after them is', !unknown.test('var(--n4999x4999)') && unknown.test('var(--n5000x5000)') && !unknown.test('var(--n0x0, 1)') && unknown.test('var(--n0x1)'));
  // The cost of building the config for 80000 defined names is in tests/lib/ui-web-stylelint-config-cost-cases.cjs (its pattern must be new to the engine in every run).
})();

// ---- the real stylelint, when this machine has it: every row above that holds a declaration is judged by it too ------------------------------------
let stylelint = null;
try { stylelint = require('stylelint'); } catch (_) { stylelint = null; }
const SUMMARY = 'ui-web-stylelint-escape (the custom properties a stylesheet defines, the name var, a unit, url, a property name and a keyword written with a CSS escape, the white space of CSS, and the cost ratios';
const fail = (e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); };
if (stylelint === null) {
  costDone.then(() => finish(`${SUMMARY}; stylelint itself is not installed here, so its own run is skipped)`)).catch(fail);
} else {
  put(root, 'stylelint.config.cjs', `module.exports = require(${JSON.stringify(path.join(repo, 'stack', 'ui-web', 'tooling', 'stylelint.config.cjs'))}).build(${JSON.stringify(root)});\n`);
  const rows = recorded.filter(([p]) => !/^--|[\n\r]/.test(p));
  (async () => {
    await costDone;
    for (const [prop, value, file, modelRejects] of rows) {
      const rel = (file === undefined ? 'src/comp/c.css' : path.relative(root, file)).split(path.sep).join('/');
      put(root, rel, `.a { ${prop}: ${value}; }\n`);
      const r = await stylelint.lint({ files: [path.join(root, ...rel.split('/'))], configFile: path.join(root, 'stylelint.config.cjs') });
      eq(`the real stylelint judges as the model does: ${prop}: ${JSON.stringify(value)}${file === undefined ? '' : ' (screen stylesheet)'}`, modelRejects, r.results[0].warnings.length > 0);
    }
    finish(`${SUMMARY}; also run through the real stylelint: ${rows.length} declarations)`);
  })().catch(fail);
}
