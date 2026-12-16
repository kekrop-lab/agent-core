// tests/lib/ui-web-tag-selector-cases.cjs — the cases of tests/ui-web-class-ownership.test.sh for the tag rules of the class-ownership check of
// stack/ui-web (facts UI-WEB-552..556, with UI-WEB-78 and UI-WEB-557): a type selector that names a custom element in an element stylesheet is a
// finding, and in a screen or layout stylesheet a palette tag in a compound that a combinator follows is one. The palette tags come from the state
// samples of the palette elements; the names are compared as CSS compares them in an HTML document; the cost grows linearly. The fixture has two base
// elements and a block with neutral names, and a screen and a layout whose stylesheets the cases replace. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const repo = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs');
const own = require(SCRIPT);

const BUTTON = 'src/ui/base/controls/button/design';
const TAB = 'src/ui/base/controls/tab/design';
const FORM = 'src/ui/blocks/forms/form/design';
const SCREEN = 'src/features/home/screens/main/design';
const LAYOUT = 'src/app/layouts/shell/design';
const FORM_CSS = `${FORM}/form.css`;
const SCREEN_CSS = `${SCREEN}/main.css`;
const LAYOUT_CSS = `${LAYOUT}/shell.css`;

const palette = (level, id, dir, name, extra) => Object.assign({
  level, id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/samples/default.html` }], events: [], textSlots: [], styles: [`${dir}/${name}.css`],
}, extra || {});
const scoped = (id, css) => `@scope ([data-ds="${id}"], [data-ds^="${id}@"]) to ([data-ds]) {\n${css}\n}\n`;
const BODY = ':scope { margin: 0; }';

// The fixture. A host (`app-button`) wraps the root of DS-BUTTON, `app-tab` is the root of DS-TAB, and a sample of the block holds both. The tag of the
// screen shell (`app-main-page`) stands in no sample. `files` replaces or adds files; a stylesheet of an element given as a string is wrapped in its block.
function project(files) {
  const root = tmp('ui-web-tag-selector');
  const given = Object.assign({
    [`${BUTTON}/button.json`]: palette('base', 'DS-BUTTON', BUTTON, 'button'),
    [`${TAB}/tab.json`]: palette('base', 'DS-TAB', TAB, 'tab'),
    [`${FORM}/form.json`]: palette('block', 'DS-FORM', FORM, 'form', { builtFrom: ['DS-BUTTON', 'DS-TAB'] }),
    [`${BUTTON}/samples/default.html`]: '<app-button><button data-ds="DS-BUTTON@3" class="btn">x</button></app-button>\n',
    [`${TAB}/samples/default.html`]: '<app-tab data-ds="DS-TAB" class="tab">t</app-tab>\n',
    [`${FORM}/samples/default.html`]: '<form data-ds="DS-FORM" class="form"><app-button><button data-ds="DS-BUTTON@3" class="btn">x</button></app-button><app-tab data-ds="DS-TAB" class="tab">t</app-tab></form>\n',
    [`${BUTTON}/button.css`]: BODY,
    [`${TAB}/tab.css`]: BODY,
    [FORM_CSS]: BODY,
    [`${SCREEN}/main.json`]: { level: 'screen', route: '/', layout: 'shell', builtFrom: ['DS-FORM'], states: [{ name: 'default', sample: `${SCREEN}/samples/default.html` }] },
    [`${SCREEN}/samples/default.html`]: '<app-main-page><form data-ds="DS-FORM"></form></app-main-page>\n',
    [SCREEN_CSS]: 'app-main-page { display: block; }\n',
    [`${LAYOUT}/shell.json`]: { level: 'layout', slots: [{ name: 'content', blocks: ['DS-FORM'] }], states: [{ name: 'default', sample: `${LAYOUT}/samples/default.html` }] },
    [`${LAYOUT}/samples/default.html`]: '<app-shell><form data-ds="DS-FORM"></form></app-shell>\n',
    [LAYOUT_CSS]: 'app-shell { display: block; }\n',
  }, files || {});
  const elementOf = { [`${BUTTON}/button.css`]: 'DS-BUTTON', [`${TAB}/tab.css`]: 'DS-TAB', [FORM_CSS]: 'DS-FORM' };
  for (const [rel, text] of Object.entries(given)) {
    if (text === null) continue;
    put(root, rel, typeof text === 'string' && elementOf[rel] !== undefined ? scoped(elementOf[rel], text) : text);
  }
  return root;
}
const go = (root) => run(SCRIPT, ['--root', root]);
const lines = (r) => r.stdout.split('\n').filter((l) => l !== '');
const tagLines = (r) => lines(r).filter((l) => l.startsWith('TAGSEL'));
// The `selector => tag` pairs of an element stylesheet of DS-FORM, and of the screen or the layout stylesheet, sorted.
const ELEMENT_RE = /^TAGSEL (\S+) DS-FORM: selector "(.*)" uses custom element "(.*)"$/;
const ENTITY_RE = /^TAGSEL (\S+) (\S+): selector "(.*)" goes inside palette element "(.*)" owned by (.*)$/;
// The cases of a table read the findings through the module, in this process; the cases of an exit code and of a line run the script.
const viaModule = (root) => own.check(root).findings.filter((l) => l.startsWith('TAGSEL'));
const elementPairs = (css, files) => viaModule(project(Object.assign({ [FORM_CSS]: css }, files))).map((l) => { const m = ELEMENT_RE.exec(l); return m === null ? `?? ${l}` : `${m[2]} => ${m[3]}`; }).sort();
const entityPairs = (css, where, files) => viaModule(project(Object.assign({ [where || SCREEN_CSS]: css }, files))).map((l) => { const m = ENTITY_RE.exec(l); return m === null ? `?? ${l}` : `${m[3]} => ${m[4]}`; }).sort();
const sortedPairs = (list) => list.slice().sort();

// ---- UI-WEB-552: a custom element in an element stylesheet is a finding wherever it stands --------------------------------------------------
{
  const cases = [
    ['a descendant of a class', '.x app-button { margin: 0; }', ['.x app-button => app-button']],
    ['the subject of the selector, with a pseudo-class', 'app-tab:hover { margin: 0; }', ['app-tab:hover => app-tab']],
    ['a child of :scope', ':scope > app-tab { margin: 0; }', [':scope > app-tab => app-tab']],
    ['inside :is()', ':is(.a, app-tab) .b { margin: 0; }', [':is(.a, app-tab) .b => app-tab']],
    ['inside :where()', ':where(app-tab) { margin: 0; }', [':where(app-tab) => app-tab']],
    ['inside :not()', '.a:not(app-tab) { margin: 0; }', ['.a:not(app-tab) => app-tab']],
    ['inside :has()', '.a:has(> app-tab) { margin: 0; }', ['.a:has(> app-tab) => app-tab']],
    ['inside :not() inside :has()', ':scope:not(:has(> .lv app-button)) { margin: 0; }', [':scope:not(:has(> .lv app-button)) => app-button']],
    ['inside :has() of a compound that a combinator follows', 'div:has(app-tab) > p { margin: 0; }', ['div:has(app-tab) > p => app-tab']],
    ['inside :not() inside :is()', ':is(:not(app-tab), .a) > b { margin: 0; }', [':is(:not(app-tab), .a) > b => app-tab']],
    ['inside @media', '@media (min-width: 1px) { app-tab { margin: 0; } }', ['app-tab => app-tab']],
    ['inside @container', '@container card (min-width: 20rem) { .a app-tab { margin: 0; } }', ['.a app-tab => app-tab']],
    ['inside @supports', '@supports (display: grid) { app-tab { margin: 0; } }', ['app-tab => app-tab']],
    ['inside @media inside @supports', '@supports (display: grid) { @media (min-width: 1px) { .a > app-tab { margin: 0; } } }', ['.a > app-tab => app-tab']],
    ['a nested rule', '.a { app-tab { margin: 0; } }', ['app-tab => app-tab']],
    ['a nested rule with &', '.a { & app-tab { margin: 0; } }', ['& app-tab => app-tab']],
    ['the host tag of the element itself', 'app-form .x { margin: 0; }', ['app-form .x => app-form']],
    ['a custom element that is no palette tag', '.x > unknown-thing { margin: 0; }', ['.x > unknown-thing => unknown-thing']],
    ['the subject of a selector after a comma', '.a, app-tab { margin: 0; }', ['app-tab => app-tab']],
    ['the selector after `of`', 'li:nth-child(2 of app-tab) { margin: 0; }', ['li:nth-child(2 of app-tab) => app-tab']],
    ['the list after `of`', 'li:nth-child(2n + 1 of .x, app-tab) { margin: 0; }', ['li:nth-child(2n + 1 of .x, app-tab) => app-tab']],
    ['the selector after `of` in :nth-last-child()', 'li:nth-last-child(1 of :is(app-tab)) { margin: 0; }', ['li:nth-last-child(1 of :is(app-tab)) => app-tab']],
    ['a tag with a universal namespace', '*|app-tab { margin: 0; }', ['*|app-tab => app-tab']],
    ['a tag with a namespace prefix', 'ns|app-tab { margin: 0; }', ['ns|app-tab => app-tab']],
    ['a tag with the empty namespace', '|app-tab { margin: 0; }', ['|app-tab => app-tab']],
    ['a tag in upper case', 'APP-Tab { margin: 0; }', ['APP-Tab => app-tab']],
    ['a tag written with an escape', 'app\\2d tab { margin: 0; }', ['app\\2d tab => app-tab']],
    ['a tag with an escaped letter', '\\61 pp-tab { margin: 0; }', ['\\61 pp-tab => app-tab']],
    ['two tags of one selector, one line each', 'app-tab > app-button { margin: 0; }', ['app-tab > app-button => app-button', 'app-tab > app-button => app-tab']],
    ['the same tag twice in one selector, one line', 'app-tab + app-tab { margin: 0; }', ['app-tab + app-tab => app-tab']],
    ['the same selector in two rules, one line', 'app-tab { margin: 0; }\n@media (min-width: 1px) { app-tab { margin: 0; } }', ['app-tab => app-tab']],
  ];
  for (const [label, css, expected] of cases) eq(`UI-WEB-552 UI-WEB-555 a custom element ${label}`, JSON.stringify(sortedPairs(expected)), JSON.stringify(elementPairs(css)));

  const quiet = [
    ['native tags', 'th:hover input[type="text"] { margin: 0; }'],
    ['a native tag and a list', 'th, td > input { margin: 0; }'],
    ['a class with a hyphen', '.app-button { margin: 0; }'],
    ['an ID with a hyphen', '#app-button .x { margin: 0; }'],
    ['an attribute value that looks like a selector', '[title="app-button > x"] { margin: 0; }'],
    ['an unquoted attribute value', '[data-x=app-button] { margin: 0; }'],
    ['a pseudo-class with an and an offset', '.x:nth-child(2n - 1) { margin: 0; }'],
    ['a pseudo-class with a negative n', '.x:nth-child(-n + 3) { margin: 0; }'],
    ['an offset before `of` and a native tag after it', 'li:nth-child(2n + 1 of th) { margin: 0; }'],
    ['a language tag', '.x:lang(en-US) { margin: 0; }'],
    ['a direction', '.x:dir(rtl) { margin: 0; }'],
    ['the argument of :nth-of-type()', 'li:nth-of-type(2n - 1) { margin: 0; }'],
    ['a name with a hyphen only in its namespace prefix', 'ns-x|th { margin: 0; }'],
    ['a universal namespace and a native tag', '*|th { margin: 0; }'],
    ['the name of a keyframes and its offsets', '@keyframes fade-in { from { margin: 0; } 50% { margin: 1px; } to { margin: 0; } }'],
    ['an at-rule prelude', '@media (min-width: 1px) and (max-width: 3px) { .x { margin: 0; } }'],
    ['a declaration value', '.x { animation-name: fade-in; grid-area: a-b; }'],
    ['a custom property', '.x { --my-prop: 1px; margin: var(--my-prop); }'],
  ];
  for (const [label, css] of quiet) eq(`UI-WEB-552 ${label} is no custom element`, '[]', JSON.stringify(elementPairs(css)));

  const bad = go(project({ [FORM_CSS]: '.x app-button { margin: 0; }' }));
  eq('UI-WEB-552 UI-WEB-555 a custom element in an element stylesheet exits 1', 1, bad.status);
  eq('UI-WEB-555 the finding line names the stylesheet, the element, the selector and the tag', `TAGSEL ${FORM_CSS} DS-FORM: selector ".x app-button" uses custom element "app-button"`, lines(bad).join('\n'));
  check('UI-WEB-555 the finding is no OWNERSHIP line and has its own prefix', lines(bad).every((l) => l.startsWith('TAGSEL ')), bad.stdout);
  eq('UI-WEB-552 a custom element in a stylesheet that the passport of a block names is a finding as well as in a base element', 1, tagLines(go(project({ [`${TAB}/tab.css`]: 'app-button { margin: 0; }' }))).length);

  // The check is one with the class rule: both kinds of finding of one run are in one sorted output.
  const both = go(project({ [FORM_CSS]: '.form .btn { margin: 0; }\n.form app-tab { margin: 0; }' }));
  eq('UI-WEB-555 a tag finding and an ownership finding stand together in one sorted output', JSON.stringify([...lines(both)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))), JSON.stringify(lines(both)));
  eq('UI-WEB-555 the run holds both findings', 'OWNERSHIP,TAGSEL', lines(both).map((l) => l.split(' ')[0]).sort().join(','));

  // UI-WEB-78: the global stylesheets and the generated copies are not read for a tag either.
  const named = (extra) => Object.assign({ [`${FORM}/form.json`]: palette('block', 'DS-FORM', FORM, 'form', { builtFrom: ['DS-BUTTON', 'DS-TAB'], styles: [FORM_CSS, 'design/style/base.css', 'design/style/form.inline.css'] }), 'design/style/base.css': 'app-tab > div { margin: 0; }\n', 'design/style/form.inline.css': 'app-tab > div { margin: 0; }\n' }, extra || {});
  const ungloballed = tagLines(go(project(named())));
  eq('UI-WEB-78 a stylesheet that an element names and that is no global one is read for the tag rule', 1, ungloballed.filter((l) => l.includes(' design/style/base.css ')).length);
  eq('UI-WEB-78 the generated *.inline.css copy is not read, whatever else is', 0, ungloballed.filter((l) => l.includes('.inline.css')).length);
  eq('UI-WEB-78 the generated *.inline.css copy and the global stylesheet are not read for a tag', 0, tagLines(go(project(named({ '.claude/ui-affected.json': { globalBase: ['design/style/base.css'] } })))).length);
}

// ---- UI-WEB-553: a palette tag before a combinator in a screen or layout stylesheet is a finding, in the last compound it is none -----------------------
{
  const cases = [
    ['a child combinator', 'app-tab > div { margin: 0; }', ['app-tab > div => app-tab']],
    ['a descendant combinator', 'app-tab .two { margin: 0; }', ['app-tab .two => app-tab']],
    ['what follows a sibling combinator is judged by its own compounds', 'app-tab + app-button > div { margin: 0; }', ['app-tab + app-button > div => app-button']],
    ['what follows a general sibling combinator is judged by its own compounds', 'app-tab ~ app-button .x { margin: 0; }', ['app-tab ~ app-button .x => app-button']],
    ['a tag before a sibling combinator and a tag before a child one', 'app-button + app-tab > div, app-tab > app-button + b { margin: 0; }', ['app-button + app-tab > div => app-tab', 'app-tab > app-button + b => app-tab']],
    ['a list of tags inside :is()', ':is(app-tab, app-button) > div { margin: 0; }', [':is(app-tab, app-button) > div => app-tab', ':is(app-tab, app-button) > div => app-button']],
    ['a tag inside :where()', ':where(app-tab) .x { margin: 0; }', [':where(app-tab) .x => app-tab']],
    ['a selector inside :is() of the last compound', ':is(app-tab > div) { margin: 0; }', [':is(app-tab > div) => app-tab']],
    ['a selector inside :where() of the last compound after another', '.a :where(app-tab .b, .c) { margin: 0; }', ['.a :where(app-tab .b, .c) => app-tab']],
    ['a selector after `of` in the last compound', 'li:nth-child(2 of app-tab > div) { margin: 0; }', ['li:nth-child(2 of app-tab > div) => app-tab']],
    ['a tag before another palette tag', 'app-tab > app-button { margin: 0; }', ['app-tab > app-button => app-tab']],
    ['a tag in the middle of a selector', 'app-main-page > app-tab .x { margin: 0; }', ['app-main-page > app-tab .x => app-tab']],
    ['a tag with the compound\'s other parts', 'app-tab.on:hover > div { margin: 0; }', ['app-tab.on:hover > div => app-tab']],
    ['the first selector of a list', 'app-tab > div, app-button { margin: 0; }', ['app-tab > div => app-tab']],
    ['a selector in @media', '@media (min-width: 1px) { app-tab > div { margin: 0; } }', ['app-tab > div => app-tab']],
    ['a selector in @container inside @supports', '@supports (display: grid) { @container c (min-width: 1px) { app-tab .x { margin: 0; } } }', ['app-tab .x => app-tab']],
    ['a selector over several lines', 'app-tab\n  >\n  div { margin: 0; }', ['app-tab > div => app-tab']],
    ['a tag with a namespace prefix', '*|app-tab > div { margin: 0; }', ['*|app-tab > div => app-tab']],
    ['a tag in another letter case', 'APP-Tab .x { margin: 0; }', ['APP-Tab .x => app-tab']],
    ['a tag written with an escape', 'app\\2d tab .x { margin: 0; }', ['app\\2d tab .x => app-tab']],
    ['a tag beside :not() inside :is()', ':is(:not(app-button), app-tab) > b { margin: 0; }', [':is(:not(app-button), app-tab) > b => app-tab']],
    ['a tag in :is() beside :has()', 'div:has(app-button):is(app-tab) > b { margin: 0; }', ['div:has(app-button):is(app-tab) > b => app-tab']],
    ['a tag outside :not() in the same compound', 'app-tab:not(app-button) > b { margin: 0; }', ['app-tab:not(app-button) > b => app-tab']],
    ['the same tag twice, one line', 'app-tab app-tab > div { margin: 0; }', ['app-tab app-tab > div => app-tab']],
  ];
  for (const [label, css, expected] of cases) {
    eq(`UI-WEB-553 UI-WEB-555 a palette tag before a combinator: ${label}`, JSON.stringify(sortedPairs(expected)), JSON.stringify(entityPairs(css)));
    eq(`UI-WEB-553 the same selector in a layout stylesheet: ${label}`, JSON.stringify(sortedPairs(expected)), JSON.stringify(entityPairs(css, LAYOUT_CSS)));
  }

  const quiet = [
    ['a tag placed as the last compound', 'app-main-page > app-tab { margin: 0; }'],
    ['a tag placed with :not()', 'app-main-page > :not(app-tab) { margin: 0; }'],
    ['a tag in :is() of the last compound', 'app-main-page > :is(app-tab) { margin: 0; }'],
    ['a tag in :has() of the last compound', '.a:has(app-tab) { margin: 0; }'],
    ['a tag in :has() with a combinator inside, last compound', '.a:has(> app-tab .b) { margin: 0; }'],
    ['a tag in :not() with a combinator inside, last compound', '.a:not(app-tab > div) { margin: 0; }'],
    ['a tag in :has() of a compound that a combinator follows', 'div:has(app-tab) > p { margin: 0; }'],
    ['a tag in :not() of a compound that a combinator follows', ':not(app-tab) .two { margin: 0; }'],
    ['a selector with a combinator in :has() of a compound that a combinator follows', ':has(app-tab > div) .two { margin: 0; }'],
    ['a tag in :not() inside :is()', ':is(:not(app-tab), .a) > b { margin: 0; }'],
    ['a tag in :has() inside :where() inside :not()', '.x:not(:where(:has(app-tab))) + b { margin: 0; }'],
    ['a tag in :not() inside :has()', '.x:has(:not(app-tab)) ~ b { margin: 0; }'],
    ['a tag in :not() inside the selector after `of`', 'li:nth-child(2 of :not(app-tab)) > a { margin: 0; }'],
    ['a rule nested under a parent that holds the tag only in :not()', 'a:not(app-tab) { .two { margin: 0; } & > b { margin: 0; } }'],
    ['a & only inside :not() under the placed element', 'app-tab { :not(&) { margin: 0; } }'],
    ['a tag before an adjacent sibling combinator', 'app-tab + div { margin: 0; }'],
    ['a tag before a general sibling combinator', 'app-tab ~ div { margin: 0; }'],
    ['two placed elements spaced by a sibling rule', 'app-tab + app-tab { margin: 0; }'],
    ['a column combinator is no special case and no finding', 'app-tab || td { margin: 0; }'],
    ['a & with a sibling combinator, and a relative sibling selector', 'app-tab { & + b { margin: 0; } & + & { margin: 0; } + b { margin: 0; } ~ b { margin: 0; } }'],
    ['a rule below a rule that starts with a sibling combinator', 'app-tab { + b { .z { margin: 0; } } }'],
    ['a rule below a rule whose & is only in :has()', 'app-tab { .p:has(&) { .zz { margin: 0; } } }'],
    ['a rule below a rule whose & is only in :not()', 'app-tab { :not(&) .p { .zz { margin: 0; } } }'],
    ['a rule below a rule whose & is only in :has(), in an at-rule', 'app-tab { .p:has(&) { @media print { .zz { margin: 0; } } } }'],
    ['a tag alone', 'app-tab { margin: 0; }'],
    ['a tag with a pseudo-class', 'app-tab:hover { margin: 0; }'],
    ['a tag in the last compound after a descendant combinator', 'app-main-page app-button:hover { margin: 0; }'],
    ['a tag in :is() inside the last compound', '.a > :is(app-tab, app-button) { margin: 0; }'],
    ['a tag in a selector after `of` in the last compound', '.a:nth-child(2 of app-tab) { margin: 0; }'],
    ['a custom element that is no palette tag', 'app-unknown > div { margin: 0; }'],
    ['the tag of the screen shell', 'app-main-page > div { margin: 0; }'],
    ['native tags', 'ul > li th input { margin: 0; }'],
    ['a class with the name of a palette tag', '.app-tab > div { margin: 0; }'],
    ['an ID with the name of a palette tag', '#app-tab .x { margin: 0; }'],
    ['an attribute value that looks like a selector', '[title="app-tab > x"] > div { margin: 0; }'],
    ['a pseudo-class with an offset', ':nth-child(2n - 1) > div { margin: 0; }'],
    ['a pseudo-class with a negative n', ':nth-child(-n + 3) > div { margin: 0; }'],
    ['a language tag', ':lang(en-US) > div { margin: 0; }'],
    ['a direction', ':dir(rtl) .x { margin: 0; }'],
    ['the name of a keyframes', '@keyframes app-tab { from { margin: 0; } to { margin: 0; } }'],
    ['a class owned by a palette element (the class rule is not extended)', '.btn .tab > .form { margin: 0; }'],
    ['a rule nested in a rule with no palette tag', '.a { .b { .c { margin: 0; } } }'],
    ['a rule nested under the placed element, in its last compound', 'app-main-page { & > app-tab { margin: 0; } }'],
    ['a rule that adds to the compound of the placed element', 'app-tab { &.on { margin: 0; } &:hover { margin: 0; } }'],
  ];
  for (const [label, css] of quiet) {
    eq(`UI-WEB-553 no finding for ${label}`, '[]', JSON.stringify(entityPairs(css)));
    eq(`UI-WEB-553 no finding for ${label}, in a layout`, '[]', JSON.stringify(entityPairs(css, LAYOUT_CSS)));
  }
  eq('UI-WEB-553 a clean screen and layout exit 0', 0, go(project({ [SCREEN_CSS]: 'app-main-page > app-tab { margin: 0; }\n', [LAYOUT_CSS]: 'app-shell > :not(app-tab) { margin: 0; }\n' })).status);

  // CSS nesting: a rule nested in a rule is the selector it makes with its parent.
  const nested = [
    ['a class under the palette tag', 'app-tab { .two { margin: 0; } }', ['.two => app-tab']],
    ['a & and a combinator under the palette tag', 'app-tab { & > div { margin: 0; } }', ['& > div => app-tab']],
    ['a relative selector under the palette tag', 'app-tab { > div { margin: 0; } }', ['> div => app-tab']],
    ['an at-rule between the rules', 'app-tab { @media (min-width: 1px) { .two { margin: 0; } } }', ['.two => app-tab']],
    ['two levels under the palette tag', '.wrap { app-tab { .x { margin: 0; } } }', ['.x => app-tab']],
    ['a & in the last compound of the middle rule', 'app-tab { &.on { .z { margin: 0; } } }', ['.z => app-tab']],
    ['a list of palette tags as the parent', ':is(app-tab, app-button) { .two { margin: 0; } }', ['.two => app-tab', '.two => app-button']],
    ['a & that a descendant combinator follows, with a parent of two levels', 'app-tab { &.on { & div { margin: 0; } } }', ['& div => app-tab']],
    ['a rule below a rule with & in its last compound', 'app-tab { .p & { .zz { margin: 0; } } }', ['.zz => app-tab']],
    ['a rule below a rule with & in its last compound, in an at-rule', 'app-tab { .p & { @media print { .zz { margin: 0; } } } }', ['.zz => app-tab']],
    ['a rule below a rule with & before a child combinator and a sibling one', 'app-tab { & > b + i { .z { margin: 0; } } }', ['& > b + i => app-tab', '.z => app-tab']],
    ['a sibling of the placed element, then a descendant of the sibling', 'app-main-page { app-tab { + app-button { .z { margin: 0; } } } }', ['.z => app-button']],
    ['a leading combinator joins the parent in front whatever a & hidden in :not() does', 'app-tab { > b:not(&) { .z { margin: 0; } } }', ['> b:not(&) => app-tab', '.z => app-tab']],
    ['a & in :is() followed by a combinator', 'app-tab { :is(&) > b { margin: 0; } }', [':is(&) > b => app-tab']],
    ['a & in :is() in the last compound', 'app-tab { .a :is(&) { .z { margin: 0; } } }', ['.z => app-tab']],
    ['the palette tag under a parent that places it, then a child', 'app-main-page { > app-tab { .x { margin: 0; } } }', ['.x => app-tab']],
  ];
  for (const [label, css, expected] of nested) eq(`UI-WEB-553 a nested rule: ${label}`, JSON.stringify(sortedPairs(expected)), JSON.stringify(entityPairs(css)));

  // The line of a finding.
  const r = go(project({ [SCREEN_CSS]: 'app-tab > div { margin: 0; }\n' }));
  eq('UI-WEB-553 UI-WEB-555 a palette tag before a combinator exits 1', 1, r.status);
  eq('UI-WEB-555 the line names the stylesheet, the entity path, the selector, the tag and the owner', `TAGSEL ${SCREEN_CSS} src/features/home/screens/main: selector "app-tab > div" goes inside palette element "app-tab" owned by DS-TAB`, lines(r).join('\n'));
  eq('UI-WEB-555 the line of a layout names the path of the layout', `TAGSEL ${LAYOUT_CSS} src/app/layouts/shell: selector "app-tab > div" goes inside palette element "app-tab" owned by DS-TAB`, lines(go(project({ [LAYOUT_CSS]: 'app-tab > div { margin: 0; }\n' }))).join('\n'));

  // Which stylesheets are read.
  eq('UI-WEB-553 a stylesheet in a subfolder of design/ is read', 1, tagLines(go(project({ [`${SCREEN}/parts/extra.css`]: 'app-tab > div { margin: 0; }\n' }))).length);
  eq('UI-WEB-553 a stylesheet outside design/ is not read', 0, tagLines(go(project({ 'src/features/home/screens/main/extra.css': 'app-tab > div { margin: 0; }\n' }))).length);
  eq('UI-WEB-78 UI-WEB-553 a *.inline.css copy of a screen stylesheet is not read', 0, tagLines(go(project({ [`${SCREEN}/main.inline.css`]: 'app-tab > div { margin: 0; }\n' }))).length);
  eq('UI-WEB-78 UI-WEB-553 a global stylesheet is not read, also when it lies in a design/ folder of a screen', 0, tagLines(go(project({ [`${SCREEN}/main.css`]: 'app-tab > div { margin: 0; }\n', '.claude/ui-affected.json': { globalBase: [`${SCREEN}/main.css`] } }))).length);
  eq('UI-WEB-78 UI-WEB-553 a stylesheet of the tokens list is not read', 0, tagLines(go(project({ [`${SCREEN}/main.css`]: 'app-tab > div { margin: 0; }\n', '.claude/ui-affected.json': { tokens: [SCREEN] } }))).length);
  eq('UI-WEB-553 a stylesheet of a base element or a block is read as an element stylesheet and not as a screen', 0, tagLines(go(project({ [FORM_CSS]: ':scope > app-main-page { margin: 0; }' }))).filter((l) => l.includes('goes inside')).length);

  // The class rule is not extended to a screen or layout stylesheet (UI-WEB-557), and a screen stylesheet has no @scope block to be judged.
  const clean = go(project({ [SCREEN_CSS]: '.btn .tab { margin: 0; }\n.form > .btn { margin: 0; }\n', [LAYOUT_CSS]: '.tab .btn { margin: 0; }\n' }));
  eq('UI-WEB-557 UI-WEB-121 a class that a palette element owns, in a screen or layout stylesheet, is no finding and needs no @scope block', 0, clean.status);
  check('UI-WEB-555 the OK line is the one of the element stylesheets and the samples', /^ui-web-class-ownership: OK \(3 element stylesheets, 3 samples\)$/.test(clean.stdout.trim()), clean.stdout);
}

// ---- UI-WEB-554: the palette tags, from the same samples, owned by the data-ds they carry or wrap ---------------------------------------------------
{
  const tagsOf = (html) => JSON.stringify(own.scanSample(html).tags);
  const t = (name, owner) => ({ name, owner });
  eq('UI-WEB-554 a custom element that carries data-ds is a palette tag of the ID, the version suffix ignored', JSON.stringify([t('app-a', 'DS-A')]), tagsOf('<app-a data-ds="DS-A@3" class="a"></app-a>'));
  eq('UI-WEB-554 a host with no data-ds and only one element child that carries it is a palette tag of the ID of the child', JSON.stringify([t('app-box', 'DS-A')]), tagsOf('<app-box><button data-ds="DS-A@3"></button></app-box>'));
  eq('UI-WEB-554 text, white space and a comment around the only element child do not matter', JSON.stringify([t('app-box', 'DS-A')]), tagsOf('<app-box> text <!-- c --> <button data-ds="DS-A"></button>\n</app-box>'));
  eq('UI-WEB-554 a void element is the only element child', JSON.stringify([t('app-box', 'DS-A')]), tagsOf('<app-box><input data-ds="DS-A"></app-box>'));
  eq('UI-WEB-554 a host that an end tag of its parent closes is judged', JSON.stringify([t('app-box', 'DS-A')]), tagsOf('<ul><app-box><i data-ds="DS-A"></i></ul>'));
  eq('UI-WEB-554 a host that the end of the text closes is judged', JSON.stringify([t('app-box', 'DS-A')]), tagsOf('<app-box><i data-ds="DS-A"></i>'));
  eq('UI-WEB-554 a host with two element children is none', '[]', tagsOf('<app-box><i data-ds="DS-A"></i><b></b></app-box>'));
  eq('UI-WEB-554 a host with two roots as children is none', '[]', tagsOf('<app-box><i data-ds="DS-A"></i><i data-ds="DS-B"></i></app-box>'));
  eq('UI-WEB-554 a host whose only child has no data-ds is none, whatever it holds', '[]', tagsOf('<app-box><div><span data-ds="DS-A"></span></div></app-box>'));
  eq('UI-WEB-554 a custom element with no data-ds and no root child is none', '[]', tagsOf('<app-box><span class="a"></span></app-box>'));
  eq('UI-WEB-554 a native tag that carries data-ds is no custom element', '[]', tagsOf('<div data-ds="DS-A"><span data-ds="DS-B"></span></div>'));
  eq('UI-WEB-554 an empty data-ds names no element', '[]', tagsOf('<app-box data-ds=""></app-box>'));
  eq('UI-WEB-554 a host inside a root and a root inside a host are both read, each with the ID of its own data-ds', JSON.stringify([t('app-a', 'DS-A'), t('app-b', 'DS-B')]), tagsOf('<app-a data-ds="DS-A"><app-b><i data-ds="DS-B"></i></app-b></app-a>'));
  eq('UI-WEB-556 UI-WEB-554 the tag of a sample is folded for ASCII letters only', JSON.stringify([t('app-box', 'DS-A'), t('app-Key', 'DS-A')]), tagsOf('<APP-Box data-ds="DS-A"></APP-Box><app-Key data-ds="DS-A"></app-Key>'));

  // In a project: the owner is the ID of data-ds, not the element whose sample holds the node.
  eq('UI-WEB-554 the host in a sample of the block is owned by the base element whose root it wraps, not by the block', JSON.stringify(['app-button > x => app-button']), JSON.stringify(entityPairs('app-button > x { margin: 0; }')));
  const owner = tagLines(go(project({ [SCREEN_CSS]: 'app-button > x { margin: 0; }\n' })))[0];
  check('UI-WEB-554 UI-WEB-555 the line names DS-BUTTON alone', owner !== undefined && owner.endsWith('owned by DS-BUTTON'), owner);
  const several = tagLines(go(project({ [SCREEN_CSS]: 'app-button > x { margin: 0; }\n', [`${TAB}/samples/default.html`]: '<app-button><span data-ds="DS-TAB" class="tab">t</span></app-button>\n' })))[0];
  check('UI-WEB-554 UI-WEB-555 a tag with two owners lists them in byte order, a comma and a space between', several !== undefined && several.endsWith('owned by DS-BUTTON, DS-TAB'), several);
  eq('UI-WEB-554 the tag of a screen is in no sample of a palette element, so it is none', '[]', JSON.stringify(entityPairs('app-main-page > x { margin: 0; }')));
  eq('UI-WEB-554 the sample of a screen is not read for a palette tag', '[]', JSON.stringify(entityPairs('app-zzz > x { margin: 0; }', SCREEN_CSS, { [`${SCREEN}/samples/default.html`]: '<app-zzz data-ds="DS-TAB"></app-zzz>\n' })));
  eq('UI-WEB-554 a custom element that no sample of the palette carries on a root is none, and a finding only in an element stylesheet', JSON.stringify(['app-hidden > x => app-hidden']),
    JSON.stringify(elementPairs('app-hidden > x { margin: 0; }', { [`${BUTTON}/samples/default.html`]: '<app-hidden class="a"><button data-ds="DS-BUTTON" class="btn"></button><b></b></app-hidden>\n' })));
  eq('UI-WEB-554 and no finding in a screen stylesheet', '[]', JSON.stringify(entityPairs('app-hidden > x { margin: 0; }', SCREEN_CSS, { [`${BUTTON}/samples/default.html`]: '<app-hidden class="a"><button data-ds="DS-BUTTON" class="btn"></button><b></b></app-hidden>\n' })));
  // A palette whose components use no custom element has no palette tag.
  const plain = { [`${BUTTON}/samples/default.html`]: '<button data-ds="DS-BUTTON" class="btn">x</button>\n', [`${TAB}/samples/default.html`]: '<span data-ds="DS-TAB" class="tab">t</span>\n', [`${FORM}/samples/default.html`]: '<form data-ds="DS-FORM" class="form"></form>\n' };
  const none = go(project(Object.assign({ [SCREEN_CSS]: 'app-tab > div, app-button .x { margin: 0; }\n', [LAYOUT_CSS]: 'app-shell > div { margin: 0; }\n' }, plain)));
  eq('UI-WEB-554 a palette with no custom element has no palette tag: no finding in a screen or a layout', 0, none.status);
  check('UI-WEB-554 and the OK line is printed', /: OK \(3 element stylesheets, 3 samples\)$/.test(none.stdout.trim()), none.stdout);
  // A sample that does not parse gives no tag, and its UNPARSEABLE line is the only trace.
  const broken = go(project({ [SCREEN_CSS]: 'app-only > div { margin: 0; }\n', [`${TAB}/samples/default.html`]: '<app-only data-ds="DS-TAB" class="tab>t</app-only>\n' }));
  check('UI-WEB-554 UI-WEB-80 a sample that does not parse is UNPARSEABLE and its tags are not palette tags', lines(broken).some((l) => l.startsWith('UNPARSEABLE ')) && !lines(broken).some((l) => l.startsWith('TAGSEL ')), broken.stdout);
}

// ---- UI-WEB-555: the findings of a screen or layout stylesheet that does not parse --------------------------------------------------------------
{
  const r = go(project({ [SCREEN_CSS]: 'app-tab > div { margin: 0;\n' }));
  eq('UI-WEB-555 UI-WEB-80 a screen stylesheet that the parser rejects exits 1', 1, r.status);
  eq('UI-WEB-555 UI-WEB-80 and is one UNPARSEABLE line that names the file', `UNPARSEABLE ${SCREEN_CSS}: a block is not closed`, lines(r).join('\n'));
  eq('UI-WEB-555 UI-WEB-80 a layout stylesheet that the parser rejects is the same', `UNPARSEABLE ${LAYOUT_CSS}: a comment is not closed`, lines(go(project({ [LAYOUT_CSS]: 'a { margin: 0; } /* x' }))).join('\n'));
  const noPalette = go(project({
    [SCREEN_CSS]: 'a { margin: 0;\n',
    [`${BUTTON}/samples/default.html`]: '<button data-ds="DS-BUTTON" class="btn">x</button>\n', [`${TAB}/samples/default.html`]: '<span data-ds="DS-TAB" class="tab">t</span>\n', [`${FORM}/samples/default.html`]: '<form data-ds="DS-FORM" class="form"></form>\n',
  }));
  eq('UI-WEB-555 a screen stylesheet that the parser rejects is a finding also when the palette has no custom element', `UNPARSEABLE ${SCREEN_CSS}: a block is not closed`, lines(noPalette).join('\n'));
  eq('UI-WEB-555 the exit code of a config error is still 2', 2, run(SCRIPT, ['--root', path.join(repo, 'no-such-dir-for-tag-selector-cases')]).status);
  eq('UI-WEB-555 a missing option value is still exit 2', 2, run(SCRIPT, ['--root']).status);
}

// ---- UI-WEB-556: names compared as CSS compares them, a namespace prefix hides nothing, only ASCII letters fold ---------------------------------
{
  const palette1 = (names) => new Map(names.map((n) => [n, new Set(['DS-A'])]));
  const hits = (css, mode) => own.scanCss(css, mode).tagHits.map((h) => `${h.selector} => ${h.tag}`);
  const P = palette1(['app-tab', 'app-Key']);
  eq('UI-WEB-556 an escaped hyphen, an escaped letter and a capital name one tag, in a screen stylesheet', JSON.stringify(['app\\2d tab > x => app-tab', '\\61 pp-TAB > x => app-tab', 'APP-Tab > x => app-tab']),
    JSON.stringify(hits('app\\2d tab > x {}\n\\61 pp-TAB > x {}\nAPP-Tab > x {}', P)));
  eq('UI-WEB-556 the one space that ends a hex escape belongs to it: after a second space the next name is another compound, so no palette tag stands here', '[]', JSON.stringify(hits('app\\2d  tab > x {}', palette1(['app-tab']))));
  eq('UI-WEB-556 and the first compound is the custom element `app-`, in an element stylesheet', JSON.stringify(['app\\2d  tab > x => app-']), JSON.stringify(hits('app\\2d  tab > x {}', 'element')));
  eq('UI-WEB-556 a name with a namespace prefix is judged by the name after it', JSON.stringify(['*|app-tab > x => app-tab', 'ns|app-tab > x => app-tab', '|app-tab > x => app-tab', 'ns-x|app-tab > x => app-tab']), JSON.stringify(hits('*|app-tab > x {}\nns|app-tab > x {}\n|app-tab > x {}\nns-x|app-tab > x {}', P)));
  eq('UI-WEB-556 a hyphen only in the namespace prefix is no custom element', '[]', JSON.stringify(hits('ns-x|th, ns-x|* { margin: 0; }', 'element')));
  eq('UI-WEB-556 a name with a prefix and a hyphen is a custom element, in an element stylesheet', JSON.stringify(['ns|app-b => app-b', '*|App-B => app-b']), JSON.stringify(hits('ns|app-b {}\n*|App-B {}', 'element')));
  eq('UI-WEB-556 the Kelvin sign is not folded: a selector with it names the tag of the sample that has it, and the plain letter does not', JSON.stringify(['app-Key > x => app-Key']), JSON.stringify(hits('app-Key > x {}\napp-key > x {}', P)));
  eq('UI-WEB-556 an upper-case Kelvin sign selector folds only the ASCII letters', JSON.stringify(['APP-Key > x => app-Key']), JSON.stringify(hits('APP-Key > x {}', P)));
  eq('UI-WEB-556 the plain letter does not match the tag that has the Kelvin sign', '[]', JSON.stringify(hits('app-key > x {}', palette1(['app-Key']))));
  eq('UI-WEB-556 a custom element is one with a hyphen in the decoded name, whatever the spelling', JSON.stringify(['a\\2d b => a-b']), JSON.stringify(hits('a\\2d b {}', 'element')));
  eq('UI-WEB-556 an escaped non-letter in a name is no hyphen', '[]', JSON.stringify(hits('a\\.b {}', 'element')));
  eq('UI-WEB-556 an attribute selector with a namespace names no tag', '[]', JSON.stringify(hits('[ns|app-x] > th, [*|data-y="a-b"] {}', 'element')));
  eq('UI-WEB-556 a string with a parenthesis, a combinator and an escaped quote does not end the selector early and hides no tag after it', JSON.stringify(['[x="\\"] > y"] app-tab > b => app-tab']), JSON.stringify(hits('[title=") app-tab > x"] > div {}\n[x="\\"] > y"] app-tab > b {}', palette1(['app-tab']))));
}

// ---- UI-WEB-556: the cost of the tag rules grows linearly with the text read (a cost ratio, never a time in milliseconds) -----------------------
(async () => {
  const tags = (m) => new Map(Array.from({ length: m }, (_, i) => [`app-t${i}`, new Set(['DS-A'])]));
  const count = (input) => String(own.scanCss(input.css, input.mode).tagHits.length);
  await ratioRows([
    { label: 'many rules that each go inside the one palette tag', n: 48000, reps: 1, build: (m) => ({ css: 'app-tab > div { margin: 0 }\n'.repeat(m), mode: new Map([['app-tab', new Set(['A'])]]) }), work: count, expected: (m) => String(m) },
    { label: 'as many palette tags as rules, each rule with one of them', n: 40000, reps: 1, build: (m) => ({ css: Array.from({ length: m }, (_, i) => `app-t${i} > div { margin: 0 }\n`).join(''), mode: tags(m) }), work: count, expected: (m) => String(m) },
    { label: 'one :is() list of as many palette tags as there are', n: 80000, reps: 2, build: (m) => ({ css: `:is(${Array.from({ length: m }, (_, i) => `app-t${i}`).join(', ')}) > div { margin: 0 }`, mode: tags(m) }), work: count, expected: (m) => String(m) },
    { label: 'a :is() nested as deep as the text is long', n: 80000, reps: 1, build: (m) => ({ css: `${':is('.repeat(m)}app-t0${')'.repeat(m)} > div { margin: 0 }`, mode: tags(1) }), work: count, expected: () => '1' },
    { label: 'rules nested as deep as the text is long under a palette tag', n: 120000, reps: 1, build: (m) => ({ css: `app-t0 {${' .a {'.repeat(m)}${'}'.repeat(m + 1)}`, mode: tags(1) }), work: count, expected: (m) => String(m) },
    { label: 'rules nested as deep as the text is long, each adding a palette tag', n: 30000, reps: 3, build: (m) => ({ css: Array.from({ length: m }, (_, i) => `app-t${i % 8} {`).join('') + '}'.repeat(m), mode: tags(8) }), work: (input) => String(own.scanCss(input.css, input.mode).tagHits.length > 0), expected: () => 'true' },
    { label: 'a long selector of descendant compounds after a palette tag', n: 160000, reps: 3, build: (m) => ({ css: `app-t0${' .a'.repeat(m)} { margin: 0 }`, mode: tags(1) }), work: count, expected: () => '1' },
    { label: 'a long run of palette tags inside :not() of the last compound', n: 80000, reps: 2, build: (m) => ({ css: `.a:not(${Array.from({ length: m }, (_, i) => `app-t${i}`).join(', ')}) { margin: 0 }`, mode: tags(m) }), work: count, expected: () => '0' },
    { label: 'many custom elements in element stylesheets', n: 60000, reps: 1, build: (m) => ({ css: 'a-b > c-d { margin: 0 }\n'.repeat(m), mode: 'element' }), work: count, expected: (m) => String(2 * m) },
    { label: 'one :nth-child() with a long argument that holds no selector', n: 160000, reps: 1, build: (m) => ({ css: `li:nth-child(${'2n + 1 '.repeat(m)}) { margin: 0 }`, mode: 'element' }), work: count, expected: () => '0' },
    { label: 'a long run of white space between two compounds', n: 160000, reps: 40, build: (m) => ({ css: `app-t0${' '.repeat(m)}.a { margin: 0 }`, mode: tags(1) }), work: count, expected: () => '1' },
  ], 'UI-WEB-556', check);

  finish('ui-web-tag-selector (a custom element in an element stylesheet, a palette tag before a combinator in a screen or layout stylesheet, the palette tags of the samples, the names compared as CSS compares them, and the cost ratios)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
