// tests/lib/ui-web-frame-cases.cjs — the frame stylesheet of a sample (facts UI-WEB-620 to UI-WEB-626 and UI-DSG-147): what the class-ownership
// check of stack/ui-web allows in `design/<name>.frame.css` of an entity, and which files may not name it. Run by
// tests/ui-web-class-ownership.test.sh. Node core only, neutral names.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-web', 'tooling');
const SCRIPT = path.join(TOOLING, 'ui-web-class-ownership.cjs');
const ICONS = path.join(TOOLING, 'ui-web-icons.cjs');

const CHIP = 'src/ui/base/controls/chip';
const FORM = 'src/ui/blocks/forms/form';
const SCREEN = 'src/features/home/screens/main';
const LAYOUT = 'src/app/layouts/shell';
const FRAME = `${CHIP}/design/chip.frame.css`;
const SCREEN_FRAME = `${SCREEN}/design/main.frame.css`;
const OK = 'ui-web-class-ownership: OK (2 element stylesheets, 2 samples)';

const passport = (level, id, dir, name, extra) => Object.assign({
  level, id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }], events: [], textSlots: [],
  styles: [`${dir}/design/${name}.css`],
}, extra || {});
const scoped = (id) => `@scope ([data-ds="${id}"], [data-ds^="${id}@"]) to ([data-ds]) {\n:scope { margin: 0; }\n}\n`;

// A base element (a host tag, a root class and an inner class), a block, a screen and a layout. `files` adds or replaces files.
function project(files) {
  const root = tmp('ui-web-frame');
  const given = Object.assign({
    [`${CHIP}/design/chip.json`]: passport('base', 'DS-CHIP', CHIP, 'chip'),
    [`${CHIP}/design/chip.css`]: scoped('DS-CHIP'),
    [`${CHIP}/design/samples/default.html`]: '<app-chip><span data-ds="DS-CHIP" class="chip"><i class="chip-label">x</i></span></app-chip>\n',
    [`${FORM}/design/form.json`]: passport('block', 'DS-FORM', FORM, 'form', { builtFrom: ['DS-CHIP'] }),
    [`${FORM}/design/form.css`]: scoped('DS-FORM'),
    [`${FORM}/design/samples/default.html`]: '<form data-ds="DS-FORM" class="form"></form>\n',
    [`${SCREEN}/design/main.json`]: { level: 'screen', route: '/', layout: 'shell', builtFrom: ['DS-FORM'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] },
    [`${SCREEN}/design/samples/default.html`]: '<form data-ds="DS-FORM"></form>\n',
    [`${LAYOUT}/design/shell.json`]: { level: 'layout', slots: [{ name: 'content', blocks: ['DS-FORM'] }], states: [{ name: 'default', sample: `${LAYOUT}/design/samples/default.html` }] },
    [`${LAYOUT}/design/samples/default.html`]: '<form data-ds="DS-FORM"></form>\n',
  }, files || {});
  for (const [rel, text] of Object.entries(given)) if (text !== null) put(root, rel, text);
  return root;
}
const go = (root) => run(SCRIPT, ['--root', root]);
const output = (root) => go(root).stdout.trim();
const lines = (files) => output(project(files)).split('\n').filter((l) => l.startsWith('FRAME') || l.startsWith('TAGSEL') || l.startsWith('UNPARSEABLE'));
const frame = (css) => lines({ [FRAME]: css });
const notAllowed = (selector, file) => `FRAME ${file || FRAME}: selector "${selector}" is not allowed in a frame stylesheet`;
const sets = (selector, properties) => `FRAME ${FRAME}: selector "${selector}" sets ${properties} on a palette element`;
const atRule = (name) => `FRAME ${FRAME}: at-rule "@${name}" is not allowed`;
const same = (label, expected, actual) => eq(label, expected.join('\n'), actual.join('\n'));

// ---- UI-WEB-620: the file is accepted where it lies, on every level, with no `styles` pointer; a project without one gives the same output --------
{
  eq('UI-WEB-620 a project without a frame stylesheet prints the one OK line', OK, output(project()));
  const framed = project({
    [FRAME]: 'body { margin: 0; }\n', [`${FORM}/design/form.frame.css`]: '.stage { margin: 0; }\n',
    [SCREEN_FRAME]: 'body { margin: 0; }\n', [`${LAYOUT}/design/shell.frame.css`]: 'body { margin: 0; }\n',
  });
  eq('UI-WEB-620 the frame stylesheet of a base element, a block, a screen and a layout needs no styles pointer and is no finding', OK, output(framed));
  const shared = { 'design/style/frame.css': 'body { margin: 0; }\n.sample-stage .chip { color: var(--c); }\n', '.claude/ui-affected.json': { globalBase: ['design/style/frame.css'] } };
  eq('UI-WEB-620 a shared frame stylesheet under globalBase gets no new finding', OK, output(project(shared)));
}

// ---- UI-WEB-621: the allowed selectors -------------------------------------------------------------------------------------------------
{
  const allowed = [
    'body', 'body.wide', 'body:hover', ':root', '.stage', '.stage.wide', '.stage::before', 'body .stage', '.stage > .row', '.stage + .row', '.stage ~ .row',
    '.stage > .chip', '.stage > app-chip', '.stage > [data-ds="DS-CHIP"]', '.stage > [data-ds]', '.stage > .chip:hover', '.stage > .chip.wide',
    'body > .stage > .chip', ':where(.stage) > .chip', ':is(.stage, .row) > .chip', '.stage > :is(.chip, app-chip)', '.stage > :where(.chip)',
    'div.stage', '.stage:not(.wide)', '.stage:has(> .row)', ':where(body) .stage', '.stage:nth-child(2 of .row)', '.stage > .chip:not(.wide)',
    '.\\73 tage',
  ];
  for (const selector of allowed) same(`UI-WEB-621 "${selector}" is allowed`, [], frame(`${selector} { ${selector === ':root' ? '--x' : 'margin'}: 0; }\n`));
  const forbidden = [
    '*', 'div', 'html', '#stage', '[data-x]', 'body div', '.stage *', '.stage > div', '.chip', 'app-chip', 'body > .chip', ':root > .chip',
    '.stage .chip', '.stage + .chip', '.stage ~ .chip', '.stage > .chip + .row', '.stage > .chip > .row', '.stage > .chip::before',
    '.stage > .chip:before', 'div > .chip', '.chip > .chip', '.stage:has(> .chip)', '.stage:has(> .chip) .row', ':is(.chip) .row',
    ':where(.stage .chip)', ':is(.stage, div)', 'div:not(.stage)', '.stage > .row > [data-ds="DS-CHIP"] > .row', 'div:has(.stage)',
    '.stage > .row > .\\63 hip .row', '.stage[class~="chip"]', 'body[class]',
  ];
  for (const selector of forbidden) same(`UI-WEB-621 "${selector}" is not allowed`, [notAllowed(selector)], frame(`${selector} { width: 0; }\n`));
  same('UI-WEB-621 a class attribute selector makes a palette compound: a direct child of a wrapper takes size and placement only', [sets('.stage > .row[class*="hip"]', 'color')], frame('.stage > .row[class*="hip"] { color: red; width: 0; }\n'));
  same('UI-WEB-621 a selector list is judged selector by selector', [notAllowed('div'), notAllowed('span')], frame('.stage, div, body, span { width: 0; }\n'));
  same('UI-WEB-621 the same selector twice is one line', [notAllowed('div')], frame('div { width: 0; }\n@media (min-width: 1px) { div { width: 0; } }\n'));
  same('UI-WEB-621 a :root rule that declares custom properties only is allowed', [], frame(':root { --a: 1; --b: 2; }\n'));
  same('UI-WEB-621 a :root rule that declares another property is not', [notAllowed(':root')], frame(':root { --a: 1; color: red; }\n'));
  same('UI-WEB-621 body and a wrapper may set any property, paint included', [], frame('body { color: red; background: none; font: inherit; }\n.stage { border: 0; box-shadow: none; }\n'));
}

// ---- UI-WEB-621: what is not judged, as it changes the baseline and not the story ---------------------------------------------------------------
{
  same('UI-WEB-621 paint inherited from body or a wrapper, a token override and an element hook are not judged', [],
    frame(':root { --color-brand: red; }\nbody { color: red; --chip-bg: red; }\n.stage { font: inherit; --chip-bg: red; }\n'));
  same('UI-WEB-621 a class that a sample adds to a palette root is not judged: it is no palette class', [],
    lines({ [`${CHIP}/design/samples/default.html`]: '<span data-ds="DS-CHIP" class="chip">x</span>\n', [`${FORM}/design/samples/default.html`]: '<form data-ds="DS-FORM" class="form"></form>\n', [FRAME]: '.stage > .sample-x { color: red; }\n' }));
}

// ---- UI-WEB-621: nesting and at-rules ----------------------------------------------------------------------------------------------------
{
  same('UI-WEB-621 a nested rule is judged joined with its parent: allowed forms', [],
    frame('.stage { > .chip { width: 0; } & > .chip { width: 0; } & .row { color: red; } .row & { color: red; } &:hover { color: red; } & + .row { margin: 0; } }\n'));
  same('UI-WEB-621 a nested rule under a wrapper with a descendant join', [notAllowed('.chip')], frame('.stage { .chip { width: 0; } }\n'));
  same('UI-WEB-621 a nested rule under body cannot hold a palette root', [notAllowed('> .chip')], frame('body { > .chip { width: 0; } }\n'));
  same('UI-WEB-621 a nested rule below a palette root reaches into the element', [notAllowed('& .row')], frame('.stage > .chip { & .row { width: 0; } }\n'));
  same('UI-WEB-621 a nested sibling of a palette root', [notAllowed('& + .row')], frame('.stage > .chip { & + .row { width: 0; } }\n'));
  same('UI-WEB-621 a nested rule that states `&` in a selector function takes the palette compound of its parent', [notAllowed('.row:has(&)')], frame('.stage > .chip { .row:has(&) { width: 0; } }\n'));
  same('UI-WEB-621 a & that keeps the palette root last keeps it allowed', [], frame('.stage > .chip { &.wide { width: 0; } }\n'));
  same('UI-WEB-621 a parent with a list is judged with each of its selectors', [notAllowed('> .chip')], frame('.stage, body { > .chip { width: 0; } }\n'));
  same('UI-WEB-621 @media, @container and @supports around a rule are allowed, nested too', [],
    frame('@media (min-width: 1px) { @container (min-width: 1px) { @supports (display: grid) { .stage > .chip { width: 0; } } } }\n.stage { @media (min-width: 1px) { color: red; > .chip { margin: 0; } } }\n'));
  for (const [name, css] of [['layer', '@layer a { div { color: red; } }\n'], ['layer', '@layer a, b;\n'], ['scope', '@scope (.stage) { div { color: red; } }\n'],
    ['keyframes', '@keyframes k { from { margin: 0; } to { margin: 0; } }\n'], ['font-face', '@font-face { font-family: x; src: url(x.woff2); }\n'],
    ['property', '@property --x { syntax: "*"; inherits: false; }\n'], ['import', '@import "other.css";\n']]) {
    same(`UI-WEB-621 UI-WEB-623 "${css.trim()}" is the one at-rule line`, [atRule(name)], frame(css));
  }
  same('UI-WEB-623 an at-rule twice is one line, and an escaped name is read', [atRule('layer')], frame('@layer a;\n@l\\61 yer b;\n'));
  same('UI-WEB-623 a stylesheet that the parser rejects is UNPARSEABLE', [`UNPARSEABLE ${FRAME}: a block is not closed`], frame('.stage { margin: 0;\n'));
}

// ---- UI-WEB-622: the properties of a palette root ------------------------------------------------------------------------------------
{
  const names = [];
  for (const base of ['width', 'height', 'inline-size', 'block-size']) names.push(base, `min-${base}`, `max-${base}`);
  names.push('margin', 'margin-top', 'margin-inline-start', 'align-self', 'justify-self', 'place-self', 'order', 'flex', 'flex-grow', 'flex-shrink', 'flex-basis',
    'grid-area', 'grid-row', 'grid-column', 'grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end', 'inset', 'inset-block-start', 'top', 'right', 'bottom', 'left');
  for (const name of names) same(`UI-WEB-622 a palette root may set ${name}`, [], frame(`.stage > .chip { ${name}: 0; }\n`));
  for (const value of ['static', 'relative', 'absolute', 'sticky', 'RELATIVE', 'absolute !important']) same(`UI-WEB-622 position: ${value} is allowed`, [], frame(`.stage > .chip { position: ${value}; }\n`));
  for (const value of ['fixed', 'inherit', 'var(--p)']) same(`UI-WEB-622 position: ${value} is a finding`, [sets('.stage > .chip', 'position')], frame(`.stage > .chip { position: ${value}; }\n`));
  for (const name of ['color', 'background', 'border', 'font-size', 'box-shadow', 'padding', 'display', 'overflow', 'z-index', 'gap', 'transform', 'grid', 'grid-template-columns', 'flex-direction', '-webkit-order', '--own']) {
    same(`UI-WEB-622 a palette root may not set ${name}`, [sets('.stage > .chip', name)], frame(`.stage > .chip { ${name}: 0; }\n`));
  }
  same('UI-WEB-622 the properties of one selector are one line, each once, in byte order', [sets('.stage > .chip', '--Own, background, color')],
    frame('.stage > .chip { color: red; width: 0; background: none }\n@media (min-width: 1px) { .stage > .chip { color: blue; --Own: 0 } }\n'));
  same('UI-WEB-622 the block value of a custom property is one declaration of it', [sets('.stage > .chip', '--box')], frame('.stage > .chip { --box: { color: red; }; }\n'));
  same('UI-WEB-622 a declaration of a nested at-rule belongs to the palette selector around it', [sets('.stage > .chip', 'color')], frame('.stage > .chip { @media (min-width: 1px) { color: red; } }\n'));
  same('UI-WEB-623 a selector that is not allowed gets that line alone', [notAllowed('.chip')], frame('.chip { color: red; }\n'));
}

// ---- UI-WEB-623: one misuse, one line: the tag rule of a screen, the styles pointer, the imports ------------------------------------
{
  same('UI-WEB-623 a selector that UI-WEB-553 reports in a screen frame stylesheet gets that line alone',
    [`TAGSEL ${SCREEN_FRAME} ${SCREEN}: selector "app-chip > div" goes inside palette element "app-chip" owned by DS-CHIP`], lines({ [SCREEN_FRAME]: 'app-chip > div { color: red; }\n' }));
  same('UI-WEB-623 another selector of the same screen file keeps its frame line', [notAllowed('div', SCREEN_FRAME)], lines({ [SCREEN_FRAME]: 'div { color: red; }\n' }));

  const pointer = lines({ [`${CHIP}/design/chip.json`]: passport('base', 'DS-CHIP', CHIP, 'chip', { styles: [`${CHIP}/design/chip.css`, FRAME] }), [FRAME]: 'body { margin: 0; }\n' });
  same('UI-WEB-623 a styles pointer that names the frame stylesheet is one line, and the file is no element stylesheet', [`FRAME ${CHIP}/design/chip.json: styles names the frame stylesheet ${FRAME}`], pointer);
  eq('UI-WEB-623 it exits 1', 1, go(project({ [`${CHIP}/design/chip.json`]: passport('base', 'DS-CHIP', CHIP, 'chip', { styles: [`${CHIP}/design/chip.css`, FRAME] }), [FRAME]: '' })).status);

  const imports = (rel, css) => lines({ [FRAME]: 'body { margin: 0; }\n', [rel]: css });
  const line = (rel) => `FRAME ${rel}: imports the frame stylesheet ${FRAME}`;
  const component = 'src/app/chip/chip.component.css';
  for (const css of ['@import "../../ui/base/controls/chip/design/chip.frame.css";', "@import '../../ui/base/controls/chip/design/chip.frame.inline.css';",
    '@import url(../../ui/base/controls/chip/design/chip.frame.css);', '@import url("../../ui/base/controls/chip/design/chip.frame.css?v=1") screen;']) {
    same(`UI-WEB-623 a component stylesheet with ${css}`, [line(component)], imports(component, `${css}\n`));
  }
  const product = 'design/style/base.css';
  for (const file of ['chip.frame.css', 'chip.frame.inline.css']) {
    same(`UI-WEB-623 a product stylesheet that imports ${file}`, [line(product)], imports(product, `@import "../../${CHIP}/design/${file}";\n`));
  }
  same('UI-WEB-623 an element stylesheet that imports it by a name beside it', [line(`${CHIP}/design/chip.css`)],
    imports(`${CHIP}/design/chip.css`, `@import "chip.frame.css";\n${scoped('DS-CHIP')}`).filter((l) => l.startsWith('FRAME')));
  same('UI-WEB-623 an @import of another stylesheet is no finding', [], imports(component, '@import "./other.css";\n/* @import "../../ui/base/controls/chip/design/chip.frame.css"; */\n'));
}

// ---- UI-WEB-620, UI-WEB-623: a shared design/sample.frame.css under globalBase is no frame stylesheet, so importing it is no finding --------
{
  const shared = {
    'design/sample.frame.css': 'body { margin: 0; }\n', '.claude/ui-affected.json': { globalBase: ['design/sample.frame.css'] },
    'src/app/chip/chip.stories.ts': "import '../../../design/sample.frame.css';\n", 'design/style/base.css': '@import "../sample.frame.css";\n',
  };
  eq('UI-WEB-623 with no frame stylesheet, a story and a product stylesheet that import the shared one give the same output', OK, output(project(shared)));
  eq('UI-WEB-623 it exits 0', 0, go(project(shared)).status);
  same('UI-WEB-623 the same beside a frame stylesheet of an entity', [], lines(Object.assign({ [FRAME]: 'body { margin: 0; }\n' }, shared)));
}

// ---- UI-WEB-625: the stories files ----------------------------------------------------------------------------------------------------------
{
  const story = 'src/app/chip/chip.stories.ts';
  const rel = '../../ui/base/controls/chip/design/chip.frame.css';
  const stories = (text, file) => lines({ [FRAME]: 'body { margin: 0; }\n', [file || story]: text });
  const found = (named, file) => [`FRAME ${file || story}: imports the frame stylesheet ${named || FRAME}`];
  for (const text of [`import '${rel}';\n`, `import sheet from "${rel}?inline";\n`, `const s = require('${rel}');\n`, `export const A = () => \`<link rel="stylesheet" href="${rel}">\`;\n`,
    `import '${rel.replace('.css', '.inline.css')}';\n`, `await import(\`${rel}\`);\n`]) {
    same(`UI-WEB-625 a stories file with ${text.trim()}`, found(), stories(text));
  }
  for (const ext of ['tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts']) {
    same(`UI-WEB-625 a .stories.${ext} file is read`, found(FRAME, `src/a.stories.${ext}`), stories(`import './ui/base/controls/chip/design/chip.frame.css';\n`, `src/a.stories.${ext}`));
  }
  same('UI-WEB-625 a literal that ends as a frame stylesheet and does not resolve is named as written',
    found('@app/ui/x/design/x.frame.css'), stories("import '@app/ui/x/design/x.frame.css';\n"));
  for (const literal of ['@app/design/sample.frame.css', '@app/ui/x/design/y.frame.css', './design/chip.frame.css']) {
    same(`UI-WEB-623 UI-WEB-625 ${literal}, which resolves to no file and does not end in <name>/design/<name>.frame.css, is none`, [], stories(`import '${literal}';\n`));
  }
  same('UI-WEB-623 a literal that resolves to no file and ends in <name>/design/<name>.frame.inline.css names one',
    found('@app/ui/x/design/x.frame.inline.css'), stories("import '@app/ui/x/design/x.frame.inline.css';\n"));
  same('UI-WEB-623 a literal that resolves to an existing file that is no frame stylesheet is none', [],
    lines({ 'src/lib/x/design/x.frame.css': '', [story]: "import '../../lib/x/design/x.frame.css';\n" }));
  same('UI-WEB-625 one line for each stories file and frame stylesheet', found(), stories(`import '${rel}';\nimport '${rel.replace('.css', '.inline.css')}';\n`));
  same('UI-WEB-625 a comment is no literal', [], stories(`// import '${rel}';\n/* require('${rel}') */\nexport const A = () => <b>{/* '${rel}' */}</b>;\n`, 'src/a.stories.tsx'));
  same('UI-WEB-625 a name that is no frame stylesheet, and a text that only mentions one, are no finding', [],
    stories("import './chip.css';\nimport 'x.frame.css';\nexport const note = 'see chip.frame.css';\n"));
  same('UI-WEB-625 node_modules/ and dist/ are not read', [], lines({ [FRAME]: '', 'node_modules/p/a.stories.ts': `import '../../${FRAME}';\n`, 'dist/a.stories.ts': `import '../${FRAME}';\n` }));
  same('UI-WEB-625 code that is no stories file is not read by this check', [], stories(`import '${rel}';\n`, 'src/app/chip/chip.ts'));
  eq('UI-WEB-625 a story finding exits 1', 1, go(project({ [FRAME]: '', [story]: `import '${rel}';\n` })).status);
}

// ---- UI-WEB-620: the inline copy of the frame stylesheet is built like any other ---------------------------------------------------------------
{
  const root = project({ [FRAME]: '.stage { background-image: url("icons/a.svg"); }\n', [`${CHIP}/design/icons/a.svg`]: '<svg/>', 'design/style/tokens.css': ':root {}\n' });
  eq('UI-WEB-620 ui-web-icons build takes the frame stylesheet', 0, run(ICONS, ['--root', root, 'build']).status);
  eq('UI-WEB-620 its copy holds the icon as a data: URL', '.stage { background-image: url("data:image/svg+xml,%3Csvg%2F%3E"); }\n', readText(path.join(root, ...`${CHIP}/design/chip.frame.inline.css`.split('/'))));
  eq('UI-WEB-620 the copy is no finding of the check', OK, output(root));
}

// ---- UI-DSG-147: the style layer text -------------------------------------------------------------------------------------------------------------
{
  const text = fs.readFileSync(path.join(repo, 'stack', 'ui-web', 'style.md'), 'utf8').replace(/\r\n/g, '\n');
  const ownershipSection = text.slice(text.indexOf('<!-- id: ownership -->'), text.indexOf('<!-- id: rules -->'));
  check('UI-DSG-147 style.md#ownership says when to use a frame stylesheet and what it may hold', ownershipSection.includes(
    '* Rules only the samples of one entity need go to its `design/<name>.frame.css`, not to a shared stylesheet. It styles `body` and your own wrappers; a palette root only as `.wrapper > <root>`, with size and placement. A story never loads it: where it gives an element a width, the story gives the same width by its own wrapper.\n'), ownershipSection.slice(-600));
}

finish('the frame stylesheet: the allowed and forbidden selectors and properties, the at-rules, the pointer, the imports and the stories files');
