// tests/lib/ui-web-stylelint-cases.cjs — the cases of tests/ui-web-stylelint.test.sh (facts UI-WEB-8..14, UI-WEB-87):
// the shipped stylelint config of stack/ui-web and the runner that picks the files. Node core only.
//
// The config is data: stylelint's rules `declaration-property-value-disallowed-list`,
// `declaration-property-value-allowed-list` and `function-disallowed-list` are evaluated here by a
// faithful copy of their matching semantics (a property key matches when it equals the property or is a
// /regexp/; a value is rejected when any pattern of a matching disallowed key matches it, or when no
// pattern of a matching allowed key does). The two rules that judge a colour (`color-no-hex`,
// `color-named`) are asserted as configured. When the stylelint package is installed on the machine that
// runs this test, the same corpus is also run through the real thing; CI test images have no npm packages,
// so there only the first half runs.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-web', 'tooling');
const configModule = require(path.join(TOOLING, 'stylelint.config.cjs'));
const RUNNER = path.join(TOOLING, 'ui-web-stylelint.cjs');

// A screen entity (the per-entity layout): the passport and the stylesheet lie in its design subfolder, which is the screen stylesheet directory.
const SCREEN = 'src/features/shop/screens/home';
function putScreen(r, dir) {
  const d = dir || SCREEN;
  put(r, `${d}/design/samples/default.html`, '<p></p>');
  put(r, `${d}/design/${path.posix.basename(d)}.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-X'], states: [{ name: 'default', sample: `${d}/design/samples/default.html` }] });
}

// An entity of any level (the per-entity layout, UI-ENT-2): a passport with the keys of its level, its stylesheet and one sample in
// its design subfolder. A base element and a block carry the stylesheet in `styles`.
function putEntity(r, dir, level) {
  const name = path.posix.basename(dir);
  const states = [{ name: 'default', sample: `${dir}/design/samples/default.html` }];
  put(r, `${dir}/design/samples/default.html`, '<p></p>');
  put(r, `${dir}/design/${name}.css`, '.x { }\n');
  let spec;
  if (level === 'screen') spec = { level, route: '/x', layout: 'main', builtFrom: ['DS-X'], states };
  else if (level === 'layout') spec = { level, slots: [{ name: 'main', blocks: [] }], states };
  else {
    spec = { level, id: `DS-${name.toUpperCase()}`, version: 1, sizes: [], variants: [], states, events: [], textSlots: [], styles: [`${dir}/design/${name}.css`] };
    if (level === 'block') spec.builtFrom = ['DS-X'];
  }
  put(r, `${dir}/design/${name}.json`, spec);
}
const BASE_ENTITY = 'src/ui/base/kit/chip';
const BLOCK_ENTITY = 'src/ui/blocks/forms/field';
const FEATURE_BLOCK_ENTITY = 'src/features/shop/blocks/row';
const LAYOUT_ENTITY = 'src/app/layouts/shell';

const root = tmp('ui-web-stylelint');
putScreen(root);
putEntity(root, BASE_ENTITY, 'base');
putEntity(root, BLOCK_ENTITY, 'block');
putEntity(root, FEATURE_BLOCK_ENTITY, 'block');
putEntity(root, LAYOUT_ENTITY, 'layout');
put(root, 'design/style/tokens.css', ':root {\n  --color-brand-primary: #0055ff;\n  --space-2: 8px;\n  --font-body: Inter, sans-serif;\n  --space-4px: 4px;\n}\n');
put(root, 'design/style/base.css', '/* --in-comment: 1; */\n:root { --local: var(--space-2); }\n@property --registered { syntax: "<length>"; inherits: false; initial-value: 0; }\n');
put(root, 'src/comp/own.css', ':root { --component-own: 0; }\n');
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
// An override glob: `**/*.fonts.css`, or the absolute `<root>/<screen entity>/design/**/*.css` of a screen stylesheet (its
// metacharacters in one-character classes, as the config writes them).
function overrideMatches(glob, file) {
  if (glob === '**/*.fonts.css') return file.endsWith('.fonts.css');
  // A frame stylesheet override names the one file.
  if (glob.endsWith('.frame.css')) return glob.replace(/\[([()[\]{}!@+?*|])\]/g, '$1') === file;
  const dir = glob.slice(0, -'/**/*.css'.length).replace(/\[([()[\]{}!@+?*|])\]/g, '$1');
  return glob.endsWith('/**/*.css') && file.startsWith(dir + '/') && file.endsWith('.css');
}
// The reason a declaration is rejected, or null.
function reject(prop, value, file) {
  const rules = rulesFor(file || 'src/comp/c.css');
  // stylelint's `property-allowed-list`: a property that matches no entry is rejected (custom properties included, as the
  // real stylelint does; the real-stylelint case of UI-WEB-109 below keeps this model honest).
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
  const fns = rules['function-disallowed-list'];
  for (const m of value.matchAll(/([A-Za-z-]+)\(/g)) if (fns.some((re) => re.test(m[1]))) return 'function-disallowed-list';
  return null;
}

// [property, value, rejected, label]
const corpus = [
  ['margin', '4px', true, 'px (UI-WEB-10)'],
  ['margin', '-4px', true, 'negative px'],
  ['margin', '0.5rem', true, 'rem'],
  ['margin', '1.5em', true, 'em'],
  ['top', '.5px', true, 'leading dot'],
  ['width', '10PX', true, 'upper case unit'],
  ['width', '100vh', true, 'vh'],
  
  ['transition', 'opacity 0.2s', true, 's'],
  ['transition', 'opacity 200ms', true, 'ms'],
  ['transform', 'rotate(45deg)', true, 'deg'],
  ['animation', 'spin 1s linear', true, 'animation 1s'],
  ['border', '1px solid var(--color-brand-primary)', true, 'border 1px'],
  ['margin', '0', false, 'zero'],
  ['padding', '0px', false, 'zero with a unit'],
  ['margin', '00.0px', false, 'zero spelled long'],
  ['width', '1e1px', true, 'exponent before a unit'],
  ['width', '1.5E1px', true, 'capital exponent before a unit'],
  ['width', '1e-1rem', true, 'negative exponent before a unit'],
  ['width', '1.50E1px', true, 'trailing zero and exponent'],
  ['width', '0e5px', false, 'zero with an exponent'],
  ['width', '1em', true, 'em is a unit and raw, not an exponent'],
  ['z-index', '1e3', true, 'exponent in z-index'],
  ['opacity', '5e-1', true, 'negative exponent in opacity'],
  ['opacity', '0e3', false, 'zero with an exponent in opacity'],
  ['line-height', '1.5E0', true, 'capital exponent in line-height'],
  ['font-weight', 'bold', false, 'keyword still passes'],
  ['border', '0 none', false, 'border 0'],
  ['width', '50%', false, 'percentage (UI-WEB-10)'],
  ['grid-template-columns', '1fr 2fr', false, 'fr track'],
  ['flex', '1 1 0', false, 'flex numbers'],
  ['aspect-ratio', '16 / 9', false, 'aspect ratio'],
  ['grid-area', '1 / 2', false, 'grid-area'],
  ['margin', 'var(--space-2)', false, 'token reference (UI-WEB-11)'],
  ['padding', 'var(--space-4px)', false, 'a token whose name ends in 4px'],
  ['margin', 'calc(var(--space-2) * 2)', false, 'calc over tokens (outside a size property, UI-WEB-11)'],
  ['width', 'calc(var(--space-2) + 4px)', true, 'calc with a raw operand'],
  ['width', 'min(100%, var(--space-2))', false, 'min over tokens'],
  ['width', 'clamp(var(--space-2), 50%, 100%)', false, 'clamp over tokens'],
  ['content', '"10px"', false, 'a string'],
  ['content', "'10px'", false, 'a single-quoted string'],
  ['background', 'url(img-10px.png)', false, 'url()'],
  ['background', 'url("a/10px.png")', false, 'url() with a string'],
  ['font-weight', '700', true, 'bare number in font-weight (UI-WEB-10)'],
  ['font-weight', '0', false, 'font-weight zero'],
  ['font-weight', 'bold', false, 'font-weight keyword'],
  ['font-weight', 'var(--space-2)', false, 'font-weight token'],
  ['line-height', '1.5', true, 'bare number in line-height'],
  ['line-height', 'normal', false, 'line-height keyword'],
  ['z-index', '10', true, 'bare number in z-index'],
  ['opacity', '0.5', true, 'bare number in opacity'],
  ['opacity', '0', false, 'opacity zero'],
  ['opacity', '50%', false, 'opacity percentage'],
  ['color', 'var(--nope)', true, 'a var() no file defines (UI-WEB-8)'],
  ['color', 'var(--local)', false, 'a var() a style layer file defines'],
  ['color', 'var(--registered)', false, 'a var() a style layer file registers with @property'],
  ['color', 'var(--color-brand-primary)', false, 'a var() tokens.css defines'],
  ['color', 'var(--color-brand-primary-x)', true, 'a longer name is not the defined name'],
  ['color', 'var(--in-comment)', true, 'a definition in a comment does not count'],
  ['color', 'var(--component-own)', true, 'a definition in a component file does not count'],
  ['color', 'var(--color-brand-primary, red)', true, 'a raw fallback'],
  ['color', 'var(--color-brand-primary, var(--space-2))', false, 'a token fallback'],
  ['--local-gap', '4px', true, 'a raw value hidden in a custom property (UI-WEB-12)'],
  ['--local-gap', 'var(--space-2)', false, 'a token in a custom property'],
  ['font-family', '"Inter"', true, 'font-family string (UI-WEB-12)'],
  ['font-family', 'Inter, sans-serif', true, 'font-family identifiers'],
  ['font-family', 'var(--font-body)', false, 'font-family token'],
  ['font-family', 'inherit', false, 'font-family keyword'],
  ['font-family', 'var(--font-body), sans-serif', false, 'font-family token and keyword'],
  ['color', 'rgb(0 0 0)', true, 'rgb() (UI-WEB-9)'],
  ['color', 'rgba(0, 0, 0, 0.5)', true, 'rgba()'],
  ['color', 'hsl(0 0% 0%)', true, 'hsl()'],
  ['color', 'hsla(0, 0%, 0%, 1)', true, 'hsla()'],
  ['color', 'hwb(0 0% 0%)', true, 'hwb()'],
  ['color', 'lab(50% 0 0)', true, 'lab()'],
  ['color', 'lch(50% 0 0)', true, 'lch()'],
  ['color', 'oklab(50% 0 0)', true, 'oklab()'],
  ['color', 'oklch(50% 0 0)', true, 'oklch()'],
  ['color', 'color(display-p3 1 0 0)', true, 'color()'],
  ['color', 'color-mix(in srgb, var(--space-2), var(--space-2))', true, 'color-mix()'],
  ['color', 'light-dark(var(--space-2), var(--space-2))', true, 'light-dark()'],
  ['color', 'RGB(0 0 0)', true, 'upper case function name'],
  ['color', 'transparent', false, 'transparent'],
  ['background', 'currentColor', false, 'currentColor'],
];
for (const [prop, value, expected, label] of corpus) {
  eq(`UI-WEB-9 UI-WEB-10 UI-WEB-11 UI-WEB-12 ${label}: ${prop}: ${value}`, expected, reject(prop, value) !== null);
}

// The two colour rules are stylelint's own: hex literals and named colours.
eq('UI-WEB-9 a hexadecimal colour is rejected by color-no-hex', true, config.rules['color-no-hex']);
eq('UI-WEB-9 a named colour is rejected by color-named', 'never', config.rules['color-named']);

// UI-WEB-12: the font-face exemption is by file name and keeps the colour and unit rules.
eq('UI-WEB-12 a font-face descriptor is rejected in an ordinary file', true, reject('font-family', '"Inter"') !== null);
eq('UI-WEB-12 UI-WEB-40 a quoted font-family passes in a *.fonts.css file', null, reject('font-family', '"Inter"', 'design/style/inter.fonts.css'));
eq('UI-WEB-12 UI-WEB-40 a numeric font-weight passes in a *.fonts.css file', null, reject('font-weight', '400', 'design/style/inter.fonts.css'));
eq('UI-WEB-12 UI-WEB-40 a raw size is still rejected in a *.fonts.css file', 'disallowed-list', reject('margin', '4px', 'design/style/inter.fonts.css'));
for (const [p, v] of [['line-height', '1.5'], ['z-index', '10'], ['opacity', '0.5'], ['font-family', 'Arial']]) {
  eq(`UI-WEB-40 ${p}: ${v} passes in a *.fonts.css file (the font-family and bare-number rules are off for every declaration)`, null, reject(p, v, 'src/comp/inter.fonts.css'));
}
eq('UI-WEB-40 a colour function is still rejected in a *.fonts.css file', 'function-disallowed-list', reject('color', 'rgb(0 0 0)', 'src/comp/inter.fonts.css'));
eq('UI-WEB-12 UI-WEB-40 a raw variable is still rejected in a *.fonts.css file', 'disallowed-list', reject('color', 'var(--nope)', 'design/style/inter.fonts.css'));

// UI-WEB-12: tokens.css itself is not judged; the conditions of at-rules are not declarations.
eq('UI-WEB-12 UI-WEB-13 tokens.css, the generated copies of the style directory and those of every entity design/ subfolder are ignored: three entries', 3, config.ignoreFiles.length);
check('UI-WEB-13 UI-WEB-55 the third ignored entry is the *.inline.css copies below any design/ folder', config.ignoreFiles[2].endsWith('/**/design/**/*.inline.css'), config.ignoreFiles);
check('UI-WEB-12 the ignored file is <root>/design/style/tokens.css', config.ignoreFiles[0].endsWith('/design/style/tokens.css'), config.ignoreFiles);
eq('UI-WEB-12 no rule judges an at-rule condition', undefined, config.rules['media-feature-name-value-allowed-list']);
check('UI-WEB-13 the shipped config enables no rule of another family', Object.keys(config.rules).sort().join(' ') === 'color-named color-no-hex declaration-property-value-allowed-list declaration-property-value-disallowed-list function-disallowed-list', Object.keys(config.rules));
check('UI-WEB-13 the config is built from stylelint rules only (no plugin, no custom syntax)', !('plugins' in config) && !('customSyntax' in config) && !('processors' in config), Object.keys(config));
check('UI-WEB-13 the config object holds no enumerable key but stylelint\'s own', Object.keys(configModule).sort().join(' ') === 'ignoreFiles overrides rules', Object.keys(configModule));

// UI-WEB-69: the per-element stylesheets sit in a subdirectory of the style directory (design/style/elements/<id>.css),
// so the runner's glob and the config's ignore entries must reach it: it is linted, its generated copy and only the
// top-level tokens.css are not.
{
  // The one glob feature the shipped entries use: `**/` is any number of directories, `*` is within one segment.
  const globMatches = (glob, file) => new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*/g, '[^/]*') + '$').test(file);
  const element = 'design/style/elements/ds-chip.css';
  const g = run(RUNNER, ['--root', tmp('ui-web-stylelint-elements'), 'globs']);
  check('UI-WEB-69 the runner glob of the style directory reaches an element stylesheet in a subdirectory', g.stdout.trim().split('\n').some((glob) => globMatches(glob, element)), g.stdout);
  eq('UI-WEB-69 a raw colour in an element stylesheet is rejected', 'function-disallowed-list', reject('color', 'rgb(0 0 0)', element));
  eq('UI-WEB-69 a raw size in an element stylesheet is rejected', 'disallowed-list', reject('margin', '4px', element));
  eq('UI-WEB-69 a token in an element stylesheet passes', null, reject('margin', 'var(--space-2)', element));
  const slash = root.split(path.sep).join('/');
  const ignored = (file) => config.ignoreFiles.some((glob) => globMatches(glob.replace(/\\([^\\])/g, '$1'), `${slash}/${file}`));
  eq('UI-WEB-69 UI-WEB-55 the generated copy of an element stylesheet is not linted', true, ignored('design/style/elements/ds-chip.inline.css'));
  eq('UI-WEB-69 the original element stylesheet is not ignored', false, ignored(element));
  eq('UI-WEB-69 only the tokens.css of the style directory is ignored, not one in the element directory', false, ignored('design/style/elements/tokens.css'));
}

// UI-WEB-87: a correctly scoped element stylesheet (UI-WEB-83) is no finding of the layer's stylelint run, and its
// generated *.inline.css copy keeps the @scope block. The config sets no rule that would report @scope (an
// unknown-at-rule, a selector or a nesting rule); the real stylelint, when installed, is run on the same text below.
const SCOPED_ELEMENT = [
  '@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) {',
  '  :scope { margin: var(--space-2); mask-image: url("../icons/x.svg"); }',
  '  .chip-label { color: var(--color-brand-primary); }',
  '  @media (min-width: 40rem) { :scope { margin: 0; } }',
  '}',
  '',
].join('\n');
{
  // The real shipped config, not a copy: the rules it enables (the base set and every override) are exactly the five
  // value rules. None of them reports an at-rule by name, so `@scope` cannot be reported as an unknown at-rule; a
  // rule such as at-rule-no-unknown, at-rule-disallowed-list or selector-pseudo-class-no-unknown added later changes
  // this set and fails here.
  const VALUE_RULES = ['color-named', 'color-no-hex', 'declaration-property-value-allowed-list', 'declaration-property-value-disallowed-list', 'function-disallowed-list'];
  const enabled = new Set(Object.keys(config.rules));
  // the override of the screen stylesheets is judged on its own below: it has an at-rule list by design
  for (const o of config.overrides) if (o.files.every((g) => g === '**/*.fonts.css')) for (const n of Object.keys(o.rules)) enabled.add(n);
  eq('UI-WEB-87 the shipped config enables only the five value rules, none of which reports an at-rule or a selector', VALUE_RULES.join(' '), [...enabled].sort().join(' '));
  eq('UI-WEB-87 the shipped config has no at-rule rule (at-rule-no-unknown and the like), so @scope is not reported', '', [...enabled].filter((n) => /^at-rule/.test(n)).join(' '));
  eq('UI-WEB-83 UI-WEB-87 the shipped config has no selector rule, so the pair root [data-ds="<ID>"], [data-ds^="<ID>@"] (a selector list with ^=) is not reported', '', [...enabled].filter((n) => /^selector/.test(n)).join(' '));
  eq('UI-WEB-83 UI-WEB-87 the scoped element used for the real stylelint run below carries the pair root', true, SCOPED_ELEMENT.startsWith('@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) {'));
  eq('UI-WEB-87 the shipped config extends no other config that could add one', undefined, config.extends);
  // Value rules by declaration (the file path decides the override, no @scope text is involved).
  eq('UI-WEB-10 a raw size in an element stylesheet declaration is rejected by the value rules', 'disallowed-list', reject('margin', '4px', 'design/style/elements/ds-chip.css'));
  eq('UI-WEB-9 a token in an element stylesheet declaration passes the value rules', null, reject('margin', 'var(--space-2)', 'design/style/elements/ds-chip.css'));
  const web = tmp('ui-web-stylelint-scope');
  put(web, 'design/style/elements/ds-chip.css', SCOPED_ELEMENT);
  put(web, 'design/style/icons/x.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
  const built = run(path.join(TOOLING, 'ui-web-icons.cjs'), ['--root', web, 'build']);
  eq('UI-WEB-87 the copy of a scoped element stylesheet is built (exit)', 0, built.status);
  const copy = fs.readFileSync(path.join(web, 'design/style/elements/ds-chip.inline.css'), 'utf8');
  check('UI-WEB-87 the generated *.inline.css copy keeps the @scope block with its root and limit', copy.startsWith('@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) {\n') && copy.trimEnd().endsWith('}'), copy);
  check('UI-WEB-87 the copy keeps the rules and the @media inside the block and inlines the icon', copy.includes(':scope { margin: var(--space-2); mask-image: url("data:image/svg+xml,') && copy.includes('@media (min-width: 40rem) { :scope { margin: 0; } }'), copy);
  eq('UI-WEB-87 the fresh copy passes the check of the icons tool', 0, run(path.join(TOOLING, 'ui-web-icons.cjs'), ['--root', web, 'check']).status);
}

// UI-WEB-3: the style directory comes from .claude/ui-web.json.
{
  const other = tmp('ui-web-stylelint-style');
  put(other, '.claude/ui-web.json', '{"style": "assets/css"}');
  put(other, 'assets/css/tokens.css', ':root { --only-here: 1; }');
  put(other, 'design/style/tokens.css', ':root { --elsewhere: 1; }');
  const c = configModule.build(other);
  eq('UI-WEB-13 the style directory of the config decides which file is ignored', true, c.ignoreFiles[0].endsWith('/assets/css/tokens.css'));
  const re = c.rules['declaration-property-value-disallowed-list'][0]['/.*/'][1];
  eq('UI-WEB-8 a name defined under the style directory of the config is known', false, re.test('var(--only-here)'));
  eq('UI-WEB-8 a name defined in a file outside the style directory and outside every entity is unknown', true, re.test('var(--elsewhere)'));
  const empty = configModule.build(tmp('ui-web-stylelint-empty'));
  eq('UI-WEB-8 with no definition at all every var() is unknown', true, empty.rules['declaration-property-value-disallowed-list'][0]['/.*/'][1].test('var(--a)'));
}

// UI-WEB-8: a custom property declared in the design/ stylesheet of any entity is defined for every stylesheet (global
// visibility, no registry file in the style layer).
{
  const two = tmp('ui-web-stylelint-entity-props');
  putEntity(two, 'src/ui/base/kit/alpha', 'base');
  putEntity(two, 'src/ui/base/kit/beta', 'base');
  put(two, 'design/style/tokens.css', ':root { --space-2: 8px; }\n');
  put(two, 'src/ui/base/kit/alpha/design/alpha.css', '.x { --a-gap: var(--space-2); }\n');
  put(two, 'src/ui/base/kit/beta/design/beta.css', '.x { margin: var(--a-gap); }\n');
  const c = configModule.build(two);
  const unknown = c.rules['declaration-property-value-disallowed-list'][0]['/.*/'][1];
  eq('UI-WEB-8 a custom property declared in the design stylesheet of entity A is defined for the stylesheet of entity B', false, unknown.test('var(--a-gap)'));
  eq('UI-WEB-8 the declaration of the hook itself, over a token, is no finding', false, c.rules['declaration-property-value-disallowed-list'][0]['/.*/'].some((re) => re.test('var(--space-2)')));
  eq('UI-WEB-8 a name declared nowhere is still unknown', true, unknown.test('var(--undeclared-anywhere)'));
  eq('UI-WEB-8 a name declared nowhere is unknown with a fallback too', true, unknown.test('var(--undeclared-anywhere, var(--space-2))'));
  eq('UI-WEB-8 a name that only shares the prefix of a declared hook is unknown', true, unknown.test('var(--a-gap-wide)'));
  put(two, 'src/ui/base/kit/alpha/design/nested/more.css', '.x { --deep-hook: var(--space-2); }\n');
  eq('UI-WEB-8 a hook declared in a nested folder of the design subfolder is defined', false, configModule.build(two).rules['declaration-property-value-disallowed-list'][0]['/.*/'][1].test('var(--deep-hook)'));
  // A raw value hidden in a hook stays a finding wherever it is declared (UI-WEB-12).
  eq('UI-WEB-12 a raw value in an entity hook is still rejected', true, c.rules['declaration-property-value-disallowed-list'][0]['/.*/'][0].test('4px'));
}

// The runner picks the files (UI-WEB-13): the style directory and every components directory.
{
  const r1 = tmp('ui-web-stylelint-run');
  putScreen(r1);
  const g1 = run(RUNNER, ['--root', r1, 'globs']);
  eq('UI-WEB-13 default globs: the style layer and the default components directory (exit)', 0, g1.status);
  eq('UI-WEB-13 default globs: the style layer and the default components directory', `design/style/**/*.css\nsrc/**/*.css\n${SCREEN}/design/**/*.css`, g1.stdout.trim());
  put(r1, '.claude/ui-web.json', '{"style": "assets/css"}');
  put(r1, '.claude/ui-linkage.json', '{"components": ["app", "libs/ui"]}');
  eq('UI-WEB-13 configured globs', `assets/css/**/*.css\napp/**/*.css\nlibs/ui/**/*.css\n${SCREEN}/design/**/*.css`, run(RUNNER, ['--root', r1, 'globs']).stdout.trim());
  put(r1, '.claude/ui-web.json', '{"style": "app"}');
  eq('UI-WEB-13 a directory named twice is listed once', `app/**/*.css\nlibs/ui/**/*.css\n${SCREEN}/design/**/*.css`, run(RUNNER, ['--root', r1, 'globs']).stdout.trim());
  put(r1, '.claude/ui-web.json', '{"bogus": 1}');
  const bad = run(RUNNER, ['--root', r1, 'globs']);
  eq('UI-WEB-3 an unknown key of the web config exits 2', 2, bad.status);
  check('UI-WEB-3 the message names the key', bad.stderr.includes('"bogus"'), bad.stderr);
  eq('UI-WEB-13 an unknown command exits 2', 2, run(RUNNER, ['--root', r1, 'fix']).status);
  const hooks = require(RUNNER);
  eq('UI-WEB-13 no project stylelint config: the shipped one is used', false, hooks.hasProjectConfig(tmp('ui-web-stylelint-noconf')));
  const withConf = tmp('ui-web-stylelint-conf');
  put(withConf, 'stylelint.config.cjs', 'module.exports = {};');
  eq('UI-WEB-13 a project stylelint config is found', true, hooks.hasProjectConfig(withConf));
  const withPkg = tmp('ui-web-stylelint-pkg');
  put(withPkg, 'package.json', '{"stylelint": {}}');
  eq('UI-WEB-13 a stylelint key of package.json is found', true, hooks.hasProjectConfig(withPkg));
  const withPkgOther = tmp('ui-web-stylelint-pkg2');
  put(withPkgOther, 'package.json', '{"name": "x"}');
  eq('UI-WEB-13 a package.json without the key is not a config', false, hooks.hasProjectConfig(withPkgOther));
}

// The runner starts stylelint through Node with no shell, so a project path with a space stays one argument.
{
  const spaced = tmp('ui-web-stylelint with space');
  putScreen(spaced);
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      if (e.isDirectory()) copy(path.join(from, e.name), path.join(to, e.name));
      else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
    }
  };
  copy(path.join(repo, 'stack', 'ui-web'), path.join(spaced, '.claude', 'stack', 'ui-web'));
  copy(path.join(repo, 'stack', 'ui'), path.join(spaced, '.claude', 'stack', 'ui'));
  const vendored = path.join(spaced, '.claude/stack/ui-web/tooling/ui-web-stylelint.cjs');
  // NODE_PATH is cleared: a machine that has stylelint installed globally must not hide the missing case.
  const none = run(vendored, ['--root', spaced], { env: Object.assign({}, process.env, { NODE_PATH: '' }) });
  eq('UI-WEB-13 without stylelint installed the runner exits 1', 1, none.status);
  check('UI-WEB-13 the message points at the version table', none.stderr.includes('not installed') && none.stderr.includes('README.md'), none.stderr);
  put(spaced, 'node_modules/stylelint/package.json', '{"name":"stylelint","version":"0.0.0","bin":{"stylelint":"bin/fake.js"}}');
  put(spaced, 'node_modules/stylelint/bin/fake.js', "require('fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));\nprocess.exit(Number(process.env.FAKE_STYLELINT_EXIT || 0));\n");
  const withEnv = (code) => ({ env: Object.assign({}, process.env, { FAKE_STYLELINT_EXIT: String(code) }) });
  const ok = run(vendored, ['--root', spaced], withEnv(0));
  eq('UI-WEB-13 a clean stylelint run exits 0', 0, ok.status);
  const args = JSON.parse(fs.readFileSync(path.join(spaced, 'args.json'), 'utf8'));
  eq('UI-WEB-13 a path with a space is one argument: the shipped config, then the empty-input flag, then the globs', ['--config', path.join(spaced, '.claude/stack/ui-web/tooling/stylelint.config.cjs'), '--allow-empty-input', 'design/style/**/*.css', 'src/**/*.css', SCREEN + '/design/**/*.css'].join('|'), args.join('|'));
  eq('UI-WEB-13 stylelint found problems: exit 1', 1, run(vendored, ['--root', spaced], withEnv(2)).status);
  const broken = run(vendored, ['--root', spaced], withEnv(78));
  eq('UI-WEB-13 stylelint could not run: exit 1', 1, broken.status);
  check('UI-WEB-13 stylelint could not run: the message', broken.stderr.includes('could not run (exit 78)'), broken.stderr);
  put(spaced, 'stylelint.config.cjs', 'module.exports = {};');
  run(vendored, ['--root', spaced], withEnv(0));
  eq('UI-WEB-13 with a project config of its own no --config is passed', '--allow-empty-input', JSON.parse(fs.readFileSync(path.join(spaced, 'args.json'), 'utf8'))[0]);
}

// ---- screen stylesheets: layout properties only, token values (UI-WEB-106, UI-WEB-108) --------------------------------
{
  const base = root.split(path.sep).join('/');
  const screenFile = `${base}/${SCREEN}/design/home.css`;
  const judge = (prop, value, file) => reject(prop, value, file);
  for (const [prop, value] of [['display', 'grid'], ['gap', 'var(--space-2)'], ['row-gap', 'var(--space-2)'], ['grid-template-columns', '1fr 2fr'], ['flex-direction', 'column'], ['order', '1'], ['align-items', 'center'], ['justify-content', 'center'], ['place-items', 'center'], ['padding-inline', 'var(--space-2)'], ['margin', 'var(--space-2)'], ['width', '100%'], ['max-width', 'var(--space-2)'], ['min-block-size', '0'], ['inline-size', '50%'], ['overflow-x', 'auto'], ['position', 'sticky'], ['position', 'static'], ['inset-block-start', '0'], ['top', '0'], ['left', '0'], ['box-sizing', 'border-box'], ['container-type', 'inline-size'], ['container-name', 'screen']]) {
    eq(`UI-WEB-106 a screen stylesheet may set ${prop}: ${value}`, null, judge(prop, value, screenFile));
  }
  for (const prop of ['color', 'border', 'background', 'font-family', 'font-size', 'z-index', 'opacity', 'transition', 'box-shadow', 'container', 'content', '--local']) {
    eq(`UI-WEB-106 UI-WEB-109 a screen stylesheet may not set ${prop}`, 'property-allowed-list', judge(prop, 'var(--fg)', screenFile));
  }
  const screenOverride = config.overrides.find((o) => !o.files.includes('**/*.fonts.css'));
  eq('UI-WEB-108 the screen override allows exactly the at-rules media, container and supports', 'container media supports', [...screenOverride.rules['at-rule-allowed-list']].sort().join(' '));
  for (const value of ['fixed', 'absolute', 'relative']) eq(`UI-WEB-106 UI-WEB-109 position: ${value} is rejected in a screen stylesheet`, 'allowed-list', judge('position', value, screenFile));
  eq('UI-WEB-108 a raw value is the existing raw-value finding in a screen stylesheet', 'disallowed-list', judge('gap', '8px', screenFile));
  eq('UI-WEB-108 an undefined token is the existing finding in a screen stylesheet', 'disallowed-list', judge('gap', 'var(--nowhere)', screenFile));
  eq('UI-WEB-106 the same property in another stylesheet is not judged by the list', null, judge('color', 'var(--color-brand-primary)', `${base}/design/style/elements/chip.css`));
  eq('UI-WEB-106 a file below the design subfolder of a screen with another name is a screen stylesheet', 'property-allowed-list', judge('color', 'var(--fg)', `${base}/${SCREEN}/design/deep/x.css`));
  // UI-WEB-117: the layout-only rules apply to the stylesheets of a block, a screen and a layout, wherever the entity lies, and never to a base element
  const levels = [['block of ui/blocks', BLOCK_ENTITY, 'field'], ['block of a feature', FEATURE_BLOCK_ENTITY, 'row'], ['layout', LAYOUT_ENTITY, 'shell']];
  for (const [label, dir, name] of levels) {
    const file = `${base}/${dir}/design/${name}.css`;
    for (const prop of ['color', 'background', 'border', 'font-size', 'box-shadow']) {
      eq(`UI-WEB-117 UI-WEB-106 a paint property (${prop}) in the stylesheet of a ${label} is a finding`, 'property-allowed-list', judge(prop, 'var(--fg)', file));
    }
    eq(`UI-WEB-117 a layout property with a token in the stylesheet of a ${label} passes`, null, judge('gap', 'var(--space-2)', file));
    eq(`UI-WEB-117 UI-WEB-108 a raw value in the stylesheet of a ${label} is the raw-value finding`, 'disallowed-list', judge('gap', '8px', file));
    eq(`UI-WEB-117 UI-WEB-109 position: fixed in the stylesheet of a ${label} is a finding`, 'allowed-list', judge('position', 'fixed', file));
    eq(`UI-WEB-117 UI-WEB-109 a custom property in the stylesheet of a ${label} is a finding`, 'property-allowed-list', judge('--local', 'var(--space-2)', file));
    eq(`UI-WEB-117 a nested folder below the design/ subfolder of a ${label} is covered`, 'property-allowed-list', judge('color', 'var(--fg)', `${base}/${dir}/design/deep/er/x.css`));
  }
  // UI-WEB-109, UI-WEB-83: the one top-level @scope of a block stylesheet is allowed, in a screen or a layout stylesheet it is not
  const atRules = (file) => [...rulesFor(file)['at-rule-allowed-list']].sort().join(' ');
  eq('UI-WEB-624 UI-WEB-109 a block of ui/blocks may hold @scope besides the three at-rules', 'container media scope supports', atRules(`${base}/${BLOCK_ENTITY}/design/field.css`));
  eq('UI-WEB-109 a block of a feature may hold @scope besides the three at-rules', 'container media scope supports', atRules(`${base}/${FEATURE_BLOCK_ENTITY}/design/row.css`));
  eq('UI-WEB-624 UI-WEB-109 a screen stylesheet allows exactly the three at-rules', 'container media supports', atRules(screenFile));
  eq('UI-WEB-109 a layout stylesheet allows exactly the three at-rules', 'container media supports', atRules(`${base}/${LAYOUT_ENTITY}/design/shell.css`));
  const baseFile = `${base}/${BASE_ENTITY}/design/chip.css`;
  eq('UI-WEB-117 UI-DSG-40 a base stylesheet paints: color with a token passes', null, judge('color', 'var(--color-brand-primary)', baseFile));
  eq('UI-WEB-117 a base stylesheet may set any property: box-shadow with a token passes', null, judge('box-shadow', 'var(--space-2)', baseFile));
  eq('UI-WEB-117 UI-WEB-8 the value rules still apply to a base stylesheet: a raw colour is rejected', 'function-disallowed-list', judge('color', 'rgb(0 0 0)', baseFile));
  eq('UI-WEB-117 UI-WEB-8 the value rules still apply to a base stylesheet: a raw size is rejected', 'disallowed-list', judge('margin', '4px', baseFile));
  check('UI-WEB-117 a base stylesheet has no at-rule list', rulesFor(baseFile)['at-rule-allowed-list'] === undefined, rulesFor(baseFile));
  eq('UI-WEB-117 a global stylesheet (UI-WEB-73) is limited by neither: color passes', null, judge('color', 'var(--color-brand-primary)', `${base}/design/style/base.css`));
  eq('UI-WEB-117 a stylesheet beside an entity outside its design/ subfolder is no entity stylesheet', null, judge('color', 'var(--color-brand-primary)', `${base}/${BLOCK_ENTITY}/stray.css`));
  const DESIGN_COPIES = '/**/design/**/*.inline.css';
  const ignoredCopy = (file) => config.ignoreFiles.some((g) => g.endsWith(DESIGN_COPIES) && file.startsWith(`${g.slice(0, -DESIGN_COPIES.length)}/`) && /\/design\/.*\.inline\.css$/.test(file));
  eq('UI-WEB-13 the generated copy of the stylesheet of a block is not linted', true, ignoredCopy(`${base}/${BLOCK_ENTITY}/design/field.inline.css`));
  eq('UI-WEB-13 the generated copy of a stylesheet outside a design/ folder is not covered by that entry', false, ignoredCopy(`${base}/${BLOCK_ENTITY}/field.inline.css`));
  // no block, screen or layout entity: no layout-only override (stylelint refuses an override with no file), only the fonts one remains;
  // a base element alone does not make one, since its stylesheet paints
  const noScreen = tmp('ui-web-stylelint-no-screen');
  put(noScreen, 'design/style/tokens.css', ':root { --space-2: 8px; }\n');
  putEntity(noScreen, BASE_ENTITY, 'base');
  const noScreenConfig = configModule.build(noScreen);
  eq('UI-WEB-106 UI-WEB-117 a project with no block, screen or layout entity has no layout-only override: only the fonts override', JSON.stringify([['**/*.fonts.css']]), JSON.stringify(noScreenConfig.overrides.map((o) => o.files)));
  check('UI-WEB-106 no override of the config has an empty files list', noScreenConfig.overrides.every((o) => o.files.length > 0));
  // another screen entity, in another feature: its design subfolder is a screen stylesheet directory too, and nothing else is
  const moved = tmp('ui-web-stylelint-screens-moved');
  putScreen(moved, 'src/features/cart/screens/cart');
  const movedConfig = configModule.build(moved);
  const movedBase = moved.split(path.sep).join('/');
  const applies = (file) => movedConfig.overrides.some((o) => o.files.some((g) => overrideMatches(g, file) && g.includes('cart')));
  eq('UI-WEB-106 the design subfolder of any screen entity is a screen stylesheet directory', true, applies(`${movedBase}/src/features/cart/screens/cart/design/a.css`));
  eq('UI-WEB-106 a stylesheet beside the screen entity, outside its design subfolder, is no screen stylesheet', false, applies(`${movedBase}/src/features/cart/screens/cart/a.css`));
  eq('UI-WEB-13 UI-WEB-117 the runner lists the design subfolder of every entity, whatever its level, sorted by entity path', 'design/style/**/*.css\nsrc/**/*.css\nsrc/app/layouts/shell/design/**/*.css\nsrc/features/shop/blocks/row/design/**/*.css\nsrc/features/shop/screens/home/design/**/*.css\nsrc/ui/base/kit/chip/design/**/*.css\nsrc/ui/blocks/forms/field/design/**/*.css', run(RUNNER, ['--root', root, 'globs']).stdout.trim());
  // UI-WEB-119 UI-ENT-6: a directory of the old layout under the root is exit 2 with the message of the discovery, for both commands
  for (const old of ['design/palette', 'design/samples', 'design/style/screens', 'src/features/shop/pages', 'src/features/shop/components', 'src/ui/kit']) {
    const oldRoot = tmp('ui-web-stylelint-old-layout');
    putEntity(oldRoot, BASE_ENTITY, 'base');
    put(oldRoot, 'design/style/tokens.css', ':root { --space-2: 8px; }\n');
    fs.mkdirSync(path.join(oldRoot, ...old.split('/')), { recursive: true });
    for (const command of ['globs', 'run']) {
      const r = run(RUNNER, ['--root', oldRoot, command]);
      eq(`UI-WEB-119 ${command}: the old-layout directory ${old} ends the run with exit 2`, 2, r.status);
      eq(`UI-WEB-119 ${command}: ${old} prints no finding and no OK line on stdout`, '', r.stdout);
      check(`UI-WEB-119 ${command}: the message is the one of the discovery and names ${old}`, r.stderr.includes('the old UI layout is not supported') && r.stderr.includes(old) && r.stderr.includes('Migrating from the old layout'), r.stderr);
    }
  }
  eq('UI-WEB-106 the runner lists the design subfolder of the screen entity','design/style/**/*.css\nsrc/**/*.css\nsrc/features/cart/screens/cart/design/**/*.css', run(RUNNER, ['--root', moved, 'globs']).stdout.trim());
}

// ---- the frame stylesheet of an entity (UI-WEB-620): value rules, no layout-only rule, and names of its own (UI-WEB-8, UI-WEB-117) -----------------
const FRAME_ENTITIES = [[BASE_ENTITY, 'chip', 'base'], [BLOCK_ENTITY, 'field', 'block'], [LAYOUT_ENTITY, 'shell', 'layout']];
function putFrames(dir) {
  putScreen(dir);
  for (const [entity, , level] of FRAME_ENTITIES) putEntity(dir, entity, level);
  put(dir, 'design/style/tokens.css', ':root { --space-2: 8px; --color-brand-primary: #000; }\n');
  for (const [entity, name] of FRAME_ENTITIES.concat([[SCREEN, 'home']])) put(dir, `${entity}/design/${name}.frame.css`, `body { --${name}-stage: var(--space-2); }\n`);
}
{
  const framed = tmp('ui-web-stylelint-frame');
  putFrames(framed);
  const c = configModule.build(framed);
  const base = framed.split(path.sep).join('/');
  const rulesOf = (file) => c.overrides.filter((o) => o.files.some((g) => overrideMatches(g, file))).reduce((all, o) => Object.assign(all, o.rules), Object.assign({}, c.rules));
  const unknown = (file, name) => {
    const entries = rulesOf(file)['declaration-property-value-disallowed-list'][0];
    return Object.entries(entries).some(([key, list]) => keyMatches(key, 'width') && list.some((re) => re.test(`var(--${name})`)));
  };
  for (const [entity, name] of FRAME_ENTITIES.concat([[SCREEN, 'home']])) {
    const frame = `${base}/${entity}/design/${name}.frame.css`;
    const rules = rulesOf(frame);
    eq(`UI-WEB-117 UI-WEB-620 ${name}.frame.css takes no property list`, true, rules['property-allowed-list'] === undefined || rules['property-allowed-list'] === null);
    eq(`UI-WEB-117 UI-WEB-620 ${name}.frame.css takes no at-rule list of stylelint`, true, rules['at-rule-allowed-list'] === undefined || rules['at-rule-allowed-list'] === null);
    eq(`UI-WEB-620 ${name}.frame.css takes no position list, only the font-family list`, 1, Object.keys(rules['declaration-property-value-allowed-list']).length);
    eq(`UI-WEB-620 the value rules of ${name}.frame.css reject a function colour`, true, rules['function-disallowed-list'].some((re) => re.test('rgb')));
    eq(`UI-WEB-8 ${name}.frame.css knows the name it declares`, false, unknown(frame, `${name}-stage`));
    eq(`UI-WEB-8 ${name}.frame.css knows a name another frame stylesheet declares`, false, unknown(frame, 'chip-stage'));
    eq(`UI-WEB-8 ${name}.frame.css knows a token`, false, unknown(frame, 'space-2'));
    eq(`UI-WEB-8 ${name}.frame.css reports a name nobody declares`, true, unknown(frame, 'nowhere'));
    eq(`UI-WEB-8 the stylesheet ${name}.css does not know a name only a frame stylesheet declares`, true, unknown(`${base}/${entity}/design/${name}.css`, `${name}-stage`));
  }
  eq('UI-WEB-8 a style layer stylesheet does not know a name only a frame stylesheet declares', true, unknown(`${base}/design/style/base.css`, 'field-stage'));
  eq('UI-WEB-117 a stylesheet beside the frame stylesheet keeps the layout-only rules', true, rulesOf(`${base}/${BLOCK_ENTITY}/design/field.css`)['property-allowed-list'] !== undefined);
  eq('UI-WEB-620 a project with no frame stylesheet has no frame override', true, config.overrides.every((o) => o.files.every((g) => !g.endsWith('.frame.css'))));
}

// ---- the real stylelint, when this machine has it ---------------------------------------------------------
let stylelint = null;
try { stylelint = require('stylelint'); } catch (_) { stylelint = null; }
if (stylelint !== null) {
  const real = tmp('ui-web-stylelint-real');
  putScreen(real);
  putEntity(real, BASE_ENTITY, 'base');
  putEntity(real, BLOCK_ENTITY, 'block');
  putEntity(real, FEATURE_BLOCK_ENTITY, 'block');
  putEntity(real, LAYOUT_ENTITY, 'layout');
  put(real, 'design/style/tokens.css', fs.readFileSync(path.join(root, 'design/style/tokens.css'), 'utf8'));
  put(real, 'design/style/base.css', fs.readFileSync(path.join(root, 'design/style/base.css'), 'utf8'));
  put(real, 'stylelint.config.cjs', `module.exports = require(${JSON.stringify(path.join(TOOLING, 'stylelint.config.cjs'))}).build(${JSON.stringify(real)});\n`);
  const lint = async (file, css) => {
    put(real, file, css);
    const r = await stylelint.lint({ files: [path.join(real, file)], configFile: path.join(real, 'stylelint.config.cjs') });
    return r.results[0].warnings.length > 0;
  };
  const realCases = [
    ['.a { color: #fff; }', true, 'hex'], ['.a { color: red; }', true, 'named'], ['.a { color: Red; }', true, 'named, capital'],
    ['.a { color: transparent; background: currentColor; }', false, 'transparent and currentColor'],
    ['.a { color: var(--color-brand-primary); margin: var(--space-2); }', false, 'tokens'],
    ['@media (min-width: 600px) { .a { margin: var(--space-2); } }', false, 'media condition'],
    ['@container (min-width: 20rem) { .a { margin: var(--space-2); } }', false, 'container condition'],
    ['@supports (width: 10px) { .a { margin: var(--space-2); } }', false, 'supports condition'],
    ['@keyframes k { from { opacity: 0 } to { opacity: var(--space-2) } }', false, 'keyframes'],
    [SCOPED_ELEMENT.replace('mask-image: url("../icons/x.svg");', '').replace('margin: 0;', 'margin: var(--space-2);'), false, 'a correctly scoped element stylesheet (UI-WEB-87)'],
    ['@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) { :scope { margin: 4px; } }', true, 'a raw size inside @scope (UI-WEB-87)'],
    ['.a { color: rgb(0 0 0); }', true, 'rgb()'], ['.a { margin: 4px; }', true, 'px'], ['.a { font-weight: 700; }', true, 'font-weight'],
  ];
  const cases = corpus.map(([p, v, e, l]) => [`.a { ${p}: ${v}; }`, e, l]).concat(realCases);
  putFrames(real);
  put(real, 'design/style/tokens.css', fs.readFileSync(path.join(root, 'design/style/tokens.css'), 'utf8'));
  (async () => {
    const frameFile = `${BLOCK_ENTITY}/design/field.frame.css`;
    eq('stylelint UI-WEB-117 UI-WEB-620 a frame stylesheet of a block may paint its wrappers, with @media', false, await lint(frameFile, ':root { --field-stage: var(--space-2); }\n@media (min-width: 600px) { .stage { background: var(--color-brand-primary); width: var(--field-stage); position: absolute; } }\n'));
    eq('stylelint UI-WEB-620 a raw value in a frame stylesheet is a finding', true, await lint(frameFile, '.stage { width: 320px; }'));
    eq('stylelint UI-WEB-8 a name only a frame stylesheet declares is unknown to the block stylesheet', true, await lint(`${BLOCK_ENTITY}/design/field.css`, '.a { width: var(--field-stage); }'));
    put(real, frameFile, 'body { --field-stage: var(--space-2); }\n');
    for (const [css, expected, label] of cases) eq(`stylelint ${label}: ${css}`, expected, await lint('src/comp/c.css', css));
    eq('stylelint accepts @font-face descriptors in a *.fonts.css file', false, await lint('design/style/inter.fonts.css', '@font-face { font-family: "Inter"; font-weight: 400; src: url(fonts/inter.woff2) format("woff2"); font-display: swap; unicode-range: U+0000-00FF; }'));
    // UI-WEB-106, UI-WEB-108: a screen stylesheet under the default screenStyles directory
    eq('UI-WEB-106 stylelint accepts layout properties with tokens in a screen stylesheet', false, await lint('src/features/shop/screens/home/design/home.css', '.s { display: grid; gap: var(--space-2); position: sticky; top: 0; }\n@media (min-width: 40rem) { .s { padding: var(--space-2); } }\n@container (min-width: 20rem) { .s { margin: var(--space-2); } }\n@supports (display: grid) { .s { gap: var(--space-2); } }'));
    eq('UI-WEB-106 stylelint rejects color in a screen stylesheet', true, await lint('src/features/shop/screens/home/design/home.css', '.s { color: var(--color-brand-primary); }'));
    eq('UI-WEB-106 stylelint rejects border in a screen stylesheet', true, await lint('src/features/shop/screens/home/design/home.css', '.s { border: 0 none; }'));
    eq('UI-WEB-106 stylelint rejects position: fixed in a screen stylesheet', true, await lint('src/features/shop/screens/home/design/home.css', '.s { position: fixed; }'));
    eq('UI-WEB-108 stylelint rejects a raw gap in a screen stylesheet', true, await lint('src/features/shop/screens/home/design/home.css', '.s { gap: 8px; }'));
    for (const atRule of ['@font-face { font-display: swap; }', '@keyframes k { from { gap: 0 } to { gap: 0 } }', '@layer base { .s { gap: 0; } }', '@import "a.css";']) {
      eq(`UI-WEB-108 stylelint rejects an at-rule other than media, container and supports in a screen stylesheet: ${atRule}`, true, await lint('src/features/shop/screens/home/design/home.css', atRule));
    }
    eq('UI-WEB-108 stylelint accepts an at-rule of another stylesheet', false, await lint('design/style/elements/chip.css', '@keyframes k { from { opacity: 0 } to { opacity: 0 } }'));
    put(real, 'src/features/shop/screens/home/design/home.css', '@keyframes k { from { gap: 0 } }');
    const at = (await stylelint.lint({ files: [path.join(real, 'src/features/shop/screens/home/design/home.css')], configFile: path.join(real, 'stylelint.config.cjs') })).results[0].warnings;
    check('UI-WEB-108 UI-WEB-109 the finding names the at-rule and its line', at.length === 1 && at[0].text === 'Disallowed at-rule "@keyframes" (at-rule-allowed-list)' && at[0].line === 1, JSON.stringify(at));
    put(real, 'src/features/shop/screens/home/design/home.css', '.s {\n  --x: var(--space-2);\n}');
    const custom = (await stylelint.lint({ files: [path.join(real, 'src/features/shop/screens/home/design/home.css')], configFile: path.join(real, 'stylelint.config.cjs') })).results[0].warnings;
    check('UI-WEB-109 a custom property in a screen stylesheet is one finding naming the line', custom.length === 1 && custom[0].line === 2 && custom[0].text.includes('"--x"'), JSON.stringify(custom));
    eq('UI-WEB-109 stylelint accepts a custom property in another stylesheet', false, await lint('design/style/elements/chip.css', ':root { --x: var(--space-2); }'));
    eq('UI-WEB-106 stylelint does not apply the list to another stylesheet', false, await lint('design/style/elements/chip.css', '.s { color: var(--color-brand-primary); }'));
    put(real, 'src/features/shop/screens/home/design/home.css', '.s { color: var(--color-brand-primary); }');
    const found = (await stylelint.lint({ files: [path.join(real, 'src/features/shop/screens/home/design/home.css')], configFile: path.join(real, 'stylelint.config.cjs') })).results[0].warnings;
    check('UI-WEB-106 the finding names the property and its line', found.length === 1 && found[0].text.includes('"color"') && found[0].line === 1, JSON.stringify(found));
    // UI-WEB-117: the same rules in the stylesheets of a block, a layout and a feature block, and none in that of a base element
    for (const [label, dir, name] of [['block', BLOCK_ENTITY, 'field'], ['feature block', FEATURE_BLOCK_ENTITY, 'row'], ['layout', LAYOUT_ENTITY, 'shell']]) {
      const sheet = `${dir}/design/${name}.css`;
      eq(`UI-WEB-117 stylelint accepts layout properties with tokens in the stylesheet of a ${label}`, false, await lint(sheet, '.s { display: grid; gap: var(--space-2); position: sticky; top: 0; }\n@media (min-width: 40rem) { .s { padding: var(--space-2); } }'));
      eq(`UI-WEB-117 stylelint rejects a paint property in the stylesheet of a ${label}`, true, await lint(sheet, '.s { color: var(--color-brand-primary); }'));
      eq(`UI-WEB-117 stylelint rejects a background in the stylesheet of a ${label}`, true, await lint(sheet, '.s { background: var(--color-brand-primary); }'));
      eq(`UI-WEB-117 stylelint rejects a raw gap in the stylesheet of a ${label}`, true, await lint(sheet, '.s { gap: 8px; }'));
      eq(`UI-WEB-117 stylelint rejects position: fixed in the stylesheet of a ${label}`, true, await lint(sheet, '.s { position: fixed; }'));
      eq(`UI-WEB-117 stylelint rejects an at-rule outside the three in the stylesheet of a ${label}`, true, await lint(sheet, '@keyframes k { from { gap: 0 } }'));
      eq(`UI-WEB-117 stylelint rejects a paint property below a nested folder of the design/ subfolder of a ${label}`, true, await lint(`${dir}/design/deep/x.css`, '.s { color: var(--color-brand-primary); }'));
    }
    // UI-WEB-109 UI-WEB-83: a block stylesheet keeps its @scope block and holds layout properties and token values inside it
    const scopeOpen = '@scope ([data-ds="DS-FIELD"], [data-ds^="DS-FIELD@"]) to ([data-ds]) {\n';
    for (const [label, dir, name] of [['block', BLOCK_ENTITY, 'field'], ['feature block', FEATURE_BLOCK_ENTITY, 'row']]) {
      const sheet = `${dir}/design/${name}.css`;
      eq(`UI-WEB-109 stylelint accepts a scoped ${label} stylesheet with layout properties and tokens inside the @scope`, false, await lint(sheet, `${scopeOpen}  :scope { display: grid; gap: var(--space-2); }\n  @media (min-width: 40rem) { .s { padding: var(--space-2); } }\n}\n`));
      eq(`UI-WEB-109 stylelint rejects a paint property inside the @scope of a ${label} stylesheet`, true, await lint(sheet, `${scopeOpen}  :scope { color: var(--color-brand-primary); }\n}\n`));
      eq(`UI-WEB-109 stylelint rejects a raw value inside the @scope of a ${label} stylesheet`, true, await lint(sheet, `${scopeOpen}  :scope { gap: 8px; }\n}\n`));
      eq(`UI-WEB-109 stylelint rejects a custom property inside the @scope of a ${label} stylesheet`, true, await lint(sheet, `${scopeOpen}  :scope { --x: var(--space-2); }\n}\n`));
      eq(`UI-WEB-109 stylelint still rejects @keyframes at the top level of a ${label} stylesheet`, true, await lint(sheet, `${scopeOpen}  :scope { gap: 0; }\n}\n@keyframes k { from { gap: 0 } }\n`));
    }
    put(real, `${BLOCK_ENTITY}/design/field.css`, `${scopeOpen}  :scope {\n    color: var(--color-brand-primary);\n  }\n}\n`);
    const scopedPaint = (await stylelint.lint({ files: [path.join(real, BLOCK_ENTITY, 'design', 'field.css')], configFile: path.join(real, 'stylelint.config.cjs') })).results[0].warnings;
    check('UI-WEB-117 the finding for a paint property inside the @scope of a block names the property and its line', scopedPaint.length === 1 && scopedPaint[0].text.includes('"color"') && scopedPaint[0].line === 3, JSON.stringify(scopedPaint));
    for (const [label, sheet] of [['screen', 'src/features/shop/screens/home/design/home.css'], ['layout', `${LAYOUT_ENTITY}/design/shell.css`]]) {
      const text = '@scope ([data-ds="DS-X"], [data-ds^="DS-X@"]) to ([data-ds]) {\n  :scope { gap: var(--space-2); }\n}\n';
      eq(`UI-WEB-109 stylelint rejects @scope in a ${label} stylesheet`, true, await lint(sheet, text));
      put(real, sheet, text);
      const w = (await stylelint.lint({ files: [path.join(real, sheet)], configFile: path.join(real, 'stylelint.config.cjs') })).results[0].warnings;
      check(`UI-WEB-109 the finding for @scope in a ${label} stylesheet names the at-rule and its line`, w.length === 1 && w[0].text === 'Disallowed at-rule "@scope" (at-rule-allowed-list)' && w[0].line === 1, JSON.stringify(w));
    }
    // the finding of a paint property in a block stylesheet names the file, the line and the property (UI-WEB-106, UI-WEB-117)
    put(real, `${BLOCK_ENTITY}/design/field.css`, '.s {\n  color: var(--color-brand-primary);\n}');
    const paint = (await stylelint.lint({ files: [path.join(real, BLOCK_ENTITY, 'design', 'field.css')], configFile: path.join(real, 'stylelint.config.cjs') })).results[0];
    check('UI-WEB-117 UI-WEB-106 the finding for a paint property in a block stylesheet names the file, the line and the property', paint.warnings.length === 1 && paint.warnings[0].text.includes('"color"') && paint.warnings[0].line === 2 && paint.source.split(path.sep).join('/').endsWith(`${BLOCK_ENTITY}/design/field.css`), JSON.stringify(paint.warnings));
    // a base element paints: no limit but the value rules (UI-WEB-117, UI-DSG-40)
    eq('UI-WEB-117 stylelint accepts a paint property with a token in the stylesheet of a base element', false, await lint(`${BASE_ENTITY}/design/chip.css`, '.s { color: var(--color-brand-primary); box-shadow: var(--space-2); }\n@keyframes k { from { opacity: 0 } }'));
    eq('UI-WEB-117 UI-WEB-8 stylelint rejects a raw colour in the stylesheet of a base element', true, await lint(`${BASE_ENTITY}/design/chip.css`, '.s { color: #fff; }'));
    put(real, `${BLOCK_ENTITY}/design/field.inline.css`, '.s { color: #fff; }\n');
    const blockCopy = await stylelint.lint({ files: [path.join(real, BLOCK_ENTITY, 'design', 'field.inline.css')], configFile: path.join(real, 'stylelint.config.cjs') });
    eq('UI-WEB-13 UI-WEB-55 stylelint does not judge the generated copy of a block stylesheet', true, blockCopy.results[0].ignored === true);
    eq('stylelint rejects @font-face descriptors in an ordinary file', true, await lint('design/style/inter.css', '@font-face { font-family: "Inter"; src: url(a.woff2); }'));
    const t = await stylelint.lint({ files: [path.join(real, 'design/style/tokens.css')], configFile: path.join(real, 'stylelint.config.cjs') });
    put(real, 'design/style/a.inline.css', '.a { color: #fff; }\n');
    const inl = await stylelint.lint({ files: [path.join(real, 'design/style/a.inline.css')], configFile: path.join(real, 'stylelint.config.cjs') });
    eq('UI-WEB-13 stylelint does not judge a generated *.inline.css copy', true, inl.results[0].ignored === true);
    eq('stylelint does not judge tokens.css', true, t.results[0].ignored === true);
    finish('the stylelint config rejects raw colours, sizes, bare numbers, undefined var() and non-token font-family, accepts tokens and keywords, and the runner picks the style and component files (also run through the real stylelint)');
  })();
} else {
  finish('the stylelint config rejects raw colours, sizes, bare numbers, undefined var() and non-token font-family, accepts tokens and keywords, and the runner picks the style and component files (stylelint itself is not installed here, so its own run is skipped)');
}
