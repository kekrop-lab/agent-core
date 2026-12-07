// tests/lib/ui-web-css-escape-cases.cjs — the cases of tests/ui-web-embed.test.sh for how the attribute reader (stack/ui-web/tooling/
// ui-web-embed-attrs.cjs) spells the classification of a read as local or global (facts UI-WEB-261, UI-WEB-262 and UI-WEB-265) and for how an escape in the name of attr( or url( reads (UI-WEB-250) when the
// stylesheet writes CSS escapes and white space unusually: an escaped name of a pseudo-class, of the `of` keyword and of the scope at-rule;
// the one white space that ends a hex escape against a combinator, with CR, FF, CRLF and U+00A0; a hex escape beyond what a character can be
// (U+FFFD, never a throw) in a pseudo-class name, an attribute name and through refresh, check and convert and the class-ownership check; and
// the guards against a hang on a long white-space run and on repeated escapes. The cases of the attributes an instance owns are in
// tests/lib/ui-web-embed-attr-cases.cjs; the fixture below is the neutral project of that file. No Storybook, no browser, no framework module.
// The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { attributeReads, attributesRead } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed-attrs.cjs'));
const { scanCss: scanCssOwn } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { ConfigError } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const { FailError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const CSS = (name) => `${DIR(name)}/design/${name}.css`;
const PAGE = SAMPLE('page');

// The samples: the link owns its `href`; the button owns `type` and `data-testid` (it writes `type` itself, so a copy may drop it, and it
// does not write `data-testid`, so a copy may add it); the field owns two attributes of its input, one of them also of its label.
const LINK = '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="href">Go</a>\n';
const LINK_HOVER = '<a data-ds="DS-LINK@1" class="link link-hover" href="#" data-ds-attr="href">Go</a>\n';
const BTN = '<button data-ds="DS-BUTTON@1" class="btn" type="button" data-ds-attr="type data-testid">Go</button>\n';
const BTN_WIDE = '<button data-ds="DS-BUTTON@1" class="btn btn-wide" type="submit" data-ds-attr="type data-testid">Go</button>\n';
const BTN_FLAT = '<button data-ds="DS-BUTTON@1" class="btn btn-flat" type="reset" data-ds-attr="type data-testid">Go</button>\n';
const FIELD = '<label data-ds="DS-FIELD@1" class="field" data-ds-attr="data-testid"><span class="field__name">Name</span><input class="field__input" type="text" data-ds-attr="type data-testid name"></label>\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';

const ELEMENTS = new Map([
  ['link', ['DS-LINK', ['default', 'hover']]], ['btn', ['DS-BUTTON', ['default', 'wide', 'flat']]], ['field', ['DS-FIELD', ['default']]], ['page', ['DS-PAGE', ['default']]],
]);

function passport(id, dir, states, styles) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles };
}

// `files` replaces or adds files by repo-relative path (null removes one); `styles` maps an element dir to its `styles` pointers.
function project(files = {}, styles = {}) {
  const root = tmp('ui-web-embed-attr');
  const samples = {
    [SAMPLE('link')]: LINK, [SAMPLE('link', 'hover')]: LINK_HOVER, [SAMPLE('btn')]: BTN, [SAMPLE('btn', 'wide')]: BTN_WIDE, [SAMPLE('btn', 'flat')]: BTN_FLAT,
    [SAMPLE('field')]: FIELD, [PAGE]: PAGE_SAMPLE,
  };
  for (const [dir, [id, states]] of ELEMENTS) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), states, styles[dir] || [CSS(dir)]));
    put(root, CSS(dir), `.${dir} { }\n`);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(Object.assign(samples, files))) {
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')), { force: true });
    else put(root, rel, content);
  }
  return root;
}

async function exec(root, command) {
  try {
    const r = await embed.refresh(embed.parseArgs([command, '--root', root]));
    return { code: r.code, lines: r.lines, error: null };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [], error: e.message };
    if (e instanceof FailError) return { code: 1, lines: [], error: e.message };
    throw e;
  }
}
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const link = (attrs, label = 'Go') => `<a data-ds="DS-LINK@1" class="link"${attrs}>${label}</a>`;

(async () => {
  // ---- UI-WEB-261, UI-WEB-265: a CSS escape in a pseudo-class name, the `of` keyword or the scope at-rule classifies as the plain spelling does --------
  {
    const SC = (body) => `@scope ([data-ds="X"]) to ([data-ds]) {\n${body} { }\n}\n`;
    const localsOfA = (css) => JSON.stringify(attributeReads(css).filter((r) => r.name === 'a').map((r) => r.local));
    // [label, the selector, is the read of `a` local]; a hex escape takes one trailing space (`\73 ` is `s`), `\o` is the character itself
    const rows = [
      ['UI-WEB-261 an escaped :scope (hex) puts the compound on its left outside the subtree: global', '[a] :\\73 cope .x', false],
      ['UI-WEB-261 an escaped :scope in upper case is the same boundary: global', '[a] :\\53 COPE .x', false],
      ['UI-WEB-261 an escaped :scope (a character escape) is the same boundary: global', '[a] :sc\\ope .x', false],
      ['UI-WEB-261 an escaped :scope that mixes a hex and a character escape is the same boundary: global', '[a] :\\73 c\\6f pe .x', false],
      ['UI-WEB-261 the plain :scope stays the boundary: global', '[a] :scope .x', false],
      ['UI-WEB-265 an escaped :is() holding :scope is a boundary for the compound on its left: global', '[a] :\\69 s(:scope) .x', false],
      ['UI-WEB-265 an escaped :where() holding :scope is a boundary for the compound on its left: global', '[a] :\\77 here(:scope) .x', false],
      ['UI-WEB-265 an escaped :not() holding :scope is a boundary for the compound on its left: global', '[a] :\\6e ot(:scope) .x', false],
      ['UI-WEB-265 an escaped :has() holding :scope is a boundary for the compound on its left: global', '[a] :\\68 as(:scope) .x', false],
      ['UI-WEB-265 the argument of an escaped :has() is global', ':\\68 as([a])', false],
      ['UI-WEB-265 an escaped :nth-child() with an of list that holds a combinator is global', '.x:\\6e th-child(1 of [a] .y)', false],
      ['UI-WEB-265 the plain :nth-child() with an of list that holds a combinator stays global', '.x:nth-child(1 of [a] .y)', false],
      ['UI-WEB-265 an escaped :nth-child() whose name ends in an escape and a space, with an of list that holds a combinator, is global', '.x:nth-chil\\64 (1 of [a] .y)', false],
      ['UI-WEB-265 an escaped :nth-last-child() with an of list that holds a child combinator is global', '.x:nth-last-chil\\64 (1 of [a] > .y)', false],
      ['UI-WEB-265 an escaped of keyword does not hide the combinator of the list: global', '.x:nth-child(1 \\6f f [a] .y)', false],
      ['UI-WEB-265 an escaped of keyword in upper case does not hide the combinator of the list: global', '.x:nth-child(1 O\\66  [a] .y)', false],
      ['UI-WEB-265 a class whose name ends in an escape and a space is still a compound that the descendant combinator separates: global', '.x:nth-child(1 of [a] .\\31 0)', false],
      ['UI-WEB-265 an escaped :nth-child() with an of list of single compounds stays local', '.x:\\6e th-child(1 of [a])', true],
      ['UI-WEB-265 an escaped of keyword with a list of single compounds stays local', '.x:nth-child(1 \\6f f [a])', true],
      ['UI-WEB-265 a compound that ends in a hex escape and a space is no combinator in the of list: local', '.x:\\6e th-child(1 of .\\31 0[a])', true],
      ['UI-WEB-261 the compound right of an escaped :scope is local', ':\\73 cope [a] .x', true],
      ['UI-WEB-261 the compound that holds an escaped :scope is local', ':\\73 cope[a]', true],
      ['UI-WEB-261 an escaped name that only starts like :scope is no boundary: local', '[a] :\\73 cope-x .x', true],
      ['UI-WEB-261 an escaped name that only starts like :scope is no boundary, a read right of it: local', ':\\73 coped [a] .x', true],
      ['UI-WEB-261 a compound that ends in a hex escape and a space is one compound with the :scope after it: local', '[a].\\31 0:scope', true],
      ['UI-WEB-261 a compound with a hex escape and a space in a class is local', '.\\31 0[a]', true],
    ];
    for (const [label, selector, local] of rows) {
      eq(label, JSON.stringify([local]), localsOfA(SC(selector)));
      // narrowing (UI-WEB-262): the palette-wide set holds the names the plain spelling reads, and no other
      eq(`UI-WEB-262 the palette-wide names do not depend on the spelling: ${selector}`, '["a","data-ds"]', JSON.stringify([...attributesRead(SC(selector))].sort()));
    }
    // the scope at-rule: its keywords are identifiers too (`@scope`, `to`, the name of the lower limit)
    const AT = [
      ['@scope ([data-ds="X"]) \\74 o ([data-ds])', 'an escaped to keyword'],
      ['@\\73 cope ([data-ds="X"]) to ([data-ds])', 'an escaped @scope keyword'],
      ['@scope ([data-ds="X"]) to ([data\\2d ds])', 'an escaped name of the lower limit'],
      ['@SCOPE ([data-ds="X"]) TO ([DATA-DS])', 'upper case'],
    ];
    for (const [prelude, what] of AT) eq(`UI-WEB-261 the lower limit is recognised with ${what}: a read of the block is local`, '[true]', localsOfA(`${prelude} {\n.x[a] { }\n}\n`));
    eq('UI-WEB-261 a lower limit that names another attribute is no lower limit: global', '[false]', localsOfA('@scope ([data-ds="X"]) to ([data\\2d x]) {\n.x[a] { }\n}\n'));
    eq('UI-WEB-261 an escaped keyword that is another word is no lower limit: global', '[false]', localsOfA('@scope ([data-ds="X"]) \\74 oo ([data-ds]) {\n.x[a] { }\n}\n'));
  }

  // ---- UI-WEB-261, UI-WEB-265: the space after a hex escape ends it, any further white space is a combinator ----------------------------------------------
  {
    const SC = (body) => `@scope ([data-ds="X"]) to ([data-ds]) {\n${body} { }\n}\n`;
    const localsOfA = (css) => JSON.stringify(attributeReads(css).filter((r) => r.name === 'a').map((r) => r.local));
    // [label, the selector, is the read of `a` local]: `\31` + one white space character is the class `1`; a second one is a combinator
    const rows = [
      ['UI-WEB-265 a hex escape and one space end a compound of the of list with no combinator: local', '.x:nth-child(1 of [a].\\31 .y)', true],
      ['UI-WEB-265 a hex escape, its space and a second space: the second is a descendant combinator in the of list: global', '.x:nth-child(1 of [a].\\31  .y)', false],
      ['UI-WEB-265 a hex escape and one tab end a compound of the of list with no combinator: local', '.x:nth-child(1 of [a].\\31\t.y)', true],
      ['UI-WEB-265 a hex escape, its tab and a second tab: the second is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\t\t.y)', false],
      ['UI-WEB-265 a hex escape and one newline end a compound of the of list with no combinator: local', '.x:nth-child(1 of [a].\\31\n.y)', true],
      ['UI-WEB-265 a hex escape, its newline and a second newline: the second is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\n\n.y)', false],
      ['UI-WEB-265 a hex escape, its space and a newline: the newline is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31 \n.y)', false],
      ['UI-WEB-265 a hex escape, its tab and a space: the space is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\t .y)', false],
      ['UI-WEB-265 a hex escape and one space in the second selector of the of list: local', '.x:nth-child(1 of .z, [a].\\31 .y)', true],
      ['UI-WEB-265 a hex escape, its space and a second space in the second selector of the of list: global', '.x:nth-child(1 of .z, [a].\\31  .y)', false],
      ['UI-WEB-261 a hex escape and one space keep the read in the compound of :scope: local', '[a].\\31 :scope', true],
      ['UI-WEB-261 a hex escape, its space and a second space put :scope in the next compound: global', '[a].\\31  :scope', false],
      ['UI-WEB-261 a hex escape and one tab keep the read in the compound of :scope: local', '[a].\\31\t:scope', true],
      ['UI-WEB-261 a hex escape, its tab and a second tab put :scope in the next compound: global', '[a].\\31\t\t:scope', false],
      ['UI-WEB-261 a hex escape and one newline keep the read in the compound of :scope: local', '[a].\\31\n:scope', true],
      ['UI-WEB-261 a hex escape, its newline and a second newline put :scope in the next compound: global', '[a].\\31\n\n:scope', false],
      ['UI-WEB-261 a hex escape, its space and a tab put & in the next compound: global', '[a].\\31 \t&', false],
      ['UI-WEB-261 a read right of :scope after a hex escape with two spaces stays local', ':scope .\\31  [a]', true],
      ['UI-WEB-261 a character escape takes no terminator: the space after it is a combinator: global', '[a].\\o :scope', false],
    ];
    // The white space of CSS is space, tab and newline; a carriage return, a form feed and a CRLF are a newline each. U+00A0 is no white space: it
    // is a character of an identifier, so it never ends a hex escape and never separates two compounds.
    const NB = ' ';
    const ws = [
      ['UI-WEB-265 a hex escape and one carriage return end a compound of the of list with no combinator: local', '.x:nth-child(1 of [a].\\31\r.y)', true],
      ['UI-WEB-265 a hex escape, its carriage return and a space: the space is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\r .y)', false],
      ['UI-WEB-265 a hex escape, its carriage return and a second one: a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\r\r.y)', false],
      ['UI-WEB-265 a hex escape and one form feed end a compound of the of list with no combinator: local', '.x:nth-child(1 of [a].\\31\f.y)', true],
      ['UI-WEB-265 a hex escape, its form feed and a space: the space is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\f .y)', false],
      ['UI-WEB-265 a hex escape, its form feed and a second one: a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\f\f.y)', false],
      ['UI-WEB-265 a hex escape and a CRLF (one newline) end a compound of the of list with no combinator: local', '.x:nth-child(1 of [a].\\31\r\n.y)', true],
      ['UI-WEB-265 a hex escape, its CRLF and a second CRLF: the second is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\r\n\r\n.y)', false],
      ['UI-WEB-265 a hex escape, its CRLF and a space: the space is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\r\n .y)', false],
      ['UI-WEB-265 a hex escape, its newline and a carriage return: the second is a combinator in the of list: global', '.x:nth-child(1 of [a].\\31\n\r.y)', false],
      ['UI-WEB-265 U+00A0 after a hex escape is a character of the class, no terminator: the compound goes on, local', `.x:nth-child(1 of [a].\\31${NB}.y)`, true],
      ['UI-WEB-265 U+00A0 after a hex escape is no terminator: the space after it is a combinator in the of list: global', `.x:nth-child(1 of [a].\\31${NB} .y)`, false],
      ['UI-WEB-265 a hex escape, its space and U+00A0: the compound goes on, local', `.x:nth-child(1 of [a].\\31 ${NB}.y)`, true],
      ['UI-WEB-265 a hex escape, its space, U+00A0 and a space: global', `.x:nth-child(1 of [a].\\31 ${NB} .y)`, false],
      ['UI-WEB-265 a carriage return between two compounds of the of list is a combinator: global', '.x:nth-child(1 of [a]\r.y)', false],
      ['UI-WEB-265 a form feed between two compounds of the of list is a combinator: global', '.x:nth-child(1 of [a]\f.y)', false],
      ['UI-WEB-261 a hex escape and one carriage return keep the read in the compound of :scope: local', '[a].\\31\r:scope', true],
      ['UI-WEB-261 a hex escape, its carriage return and a space put :scope in the next compound: global', '[a].\\31\r :scope', false],
      ['UI-WEB-261 a hex escape and one form feed keep the read in the compound of :scope: local', '[a].\\31\f:scope', true],
      ['UI-WEB-261 a hex escape, its form feed and a space put :scope in the next compound: global', '[a].\\31\f :scope', false],
      ['UI-WEB-261 a hex escape and a CRLF keep the read in the compound of :scope: local', '[a].\\31\r\n:scope', true],
      ['UI-WEB-261 a hex escape, its CRLF and a second CRLF put :scope in the next compound: global', '[a].\\31\r\n\r\n:scope', false],
      ['UI-WEB-261 U+00A0 after a hex escape keeps the read in the compound of :scope: local', `[a].\\31${NB}:scope`, true],
      ['UI-WEB-261 U+00A0 and a space after a hex escape put :scope in the next compound: global', `[a].\\31${NB} :scope`, false],
      ['UI-WEB-261 a hex escape and a CRLF keep the read in the compound of &: local', '[a].\\31\r\n&', true],
      ['UI-WEB-261 a hex escape, its carriage return and a space put & in the next compound: global', '[a].\\31\r &', false],
      ['UI-WEB-261 a hex escape, its form feed and a space put & in the next compound: global', '[a].\\31\f &', false],
      ['UI-WEB-261 a carriage return left of :scope is a combinator: global', '[a]\r:scope', false],
      ['UI-WEB-261 a form feed left of :scope is a combinator: global', '[a]\f:scope', false],
      ['UI-WEB-261 a CRLF left of :scope is a combinator: global', '[a]\r\n:scope', false],
      ['UI-WEB-261 a carriage return right of :scope is a combinator: the read stays local', ':scope\r[a]', true],
    ];
    for (const [label, selector, local] of ws) eq(label, JSON.stringify([local]), localsOfA(SC(selector)));

    // the input is preprocessed once: the same stylesheet with CRLF, CR or FF as its line ends reads the same, and the `via` texts do not change
    const reads = (css) => JSON.stringify(attributeReads(css));
    const sheet = '@scope ([data-ds="X"])\nto ([data-ds]) {\n.x:nth-child(1 of [a]\n.y) { }\n:scope\n[b] { }\n}\n';
    for (const [label, eol] of [['CRLF', '\r\n'], ['a lone CR', '\r'], ['a lone FF', '\f']]) {
      eq(`UI-WEB-261 a stylesheet with ${label} line ends reads as it does with LF`, reads(sheet), reads(sheet.replace(/\n/g, eol)));
    }
    // U+00A0 is a character of an identifier: kept in a name, in the text that a refusal shows, and at the end of a selector; NUL is U+FFFD
    eq('UI-WEB-261 U+00A0 inside an attribute name is kept in the name', JSON.stringify([[`a${NB}b`, true, `selector .x[a${NB}b]`]]), JSON.stringify(attributeReads(SC(`.x[a${NB}b]`)).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local, r.via])));
    eq('UI-WEB-261 U+00A0 at the start of the name in attr() is no white space and is kept in the name', JSON.stringify([[`${NB}x`, true]]), JSON.stringify(attributeReads(SC('.x::after { content: attr( x); }')).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local])));
    eq('UI-WEB-261 a statement that starts with U+00A0 is no at-rule: nothing is read from it', '[]', JSON.stringify(attributeReads(' @custom [a];\n').map((r) => r.name)));
    eq('UI-WEB-261 U+00A0 before a quote in url( ) is no white space: the url is unquoted, and the rule after it is read', JSON.stringify(['q']), JSON.stringify(attributeReads(SC('.x { background: url( "a) "y"; }\n.z[q] { }')).filter((r) => r.name !== 'data-ds').map((r) => r.name)));
    eq('UI-WEB-261 U+00A0 at the start of an attribute name is no white space and is kept in the name', JSON.stringify([[`${NB}a`, true]]), JSON.stringify(attributeReads(SC(`.x[${NB}a]`)).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local])));
    eq('UI-WEB-261 U+00A0 at the end of a selector is kept in the text of the read', JSON.stringify([['a', true, `selector .x[a]${NB}`]]), JSON.stringify(attributeReads(SC(`.x[a]${NB}`)).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local, r.via])));
    eq('UI-WEB-261 a hex escape that ends with a carriage return names the character and the rest of the identifier', JSON.stringify([['ab', true]]), JSON.stringify(attributeReads(SC('.x[\\61\rb]')).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local])));
    eq('UI-WEB-261 a hex escape that ends with U+00A0 is no escape of that character: the name keeps it', JSON.stringify([[`a${NB}b`, true]]), JSON.stringify(attributeReads(SC(`.x[\\61${NB}b]`)).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local])));
    eq('UI-WEB-261 NUL in a name is U+FFFD', JSON.stringify([['a�b', true]]), JSON.stringify(attributeReads(SC('.x[a\u0000b]')).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local])));
    eq('UI-WEB-261 the keywords of the scope at-rule are split by a carriage return, a form feed or a CRLF: the lower limit is recognised, local', '[true]', localsOfA('@scope ([data-ds="X"])\rto\f([data-ds])\r\n{\n.x[a] { }\n}\n'));
    eq('UI-WEB-261 U+00A0 between the keywords of the scope at-rule is no white space: no lower limit, global', '[false]', localsOfA(`@scope ([data-ds="X"])${NB}to ([data-ds]) {\n.x[a] { }\n}\n`));
  }

  // ---- UI-WEB-250, UI-WEB-261: a function name is an identifier, so an escape in `attr` or `url` is the same function ------------------------------
  {
    const SC = (body) => `@scope ([data-ds="X"]) to ([data-ds]) {\n${body}\n}\n`;
    const readsOf = (css) => JSON.stringify(attributeReads(css).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local]));
    const attempt = (f) => { try { return f(); } catch (e) { return `${e && e.name}: ${e && e.message}`; } };
    const NB = ' ';
    // [what, the function as written]: each one is `attr(` to a browser, so each reads `data-x`, exactly as the plain spelling does
    const ATTR_SPELLINGS = [
      ['a hex escape of the first letter and its space', '\\61 ttr(data-x)'],
      ['a hex escape of the first letter with six digits', '\\000061 ttr(data-x)'],
      ['an upper case hex escape', '\\41 ttr(data-x)'],
      ['an upper case name', 'ATTR(data-x)'],
      ['an upper case name with an escape', 'A\\54 TR(data-x)'],
      ['an escape in the middle of the name', 'at\\74 r(data-x)'],
      ['an escape of the last letter', 'att\\72 (data-x)'],
      ['every letter escaped, a backslash ends each hex escape', '\\61\\74\\74\\72 (data-x)'],
      ['a hex escape that ends with a tab', '\\61\tttr(data-x)'],
      ['a hex escape that ends with a newline', '\\61\nttr(data-x)'],
      ['a hex escape that ends with a carriage return', '\\61\rttr(data-x)'],
      ['a hex escape that ends with a form feed', '\\61\fttr(data-x)'],
      ['a hex escape that ends with a CRLF', '\\61\r\nttr(data-x)'],
      ['white space after the parenthesis', '\\61 ttr(\t data-x)'],
      ['an escaped argument', '\\61 ttr(\\64 ata-x)'],
    ];
    for (const [what, fn] of ATTR_SPELLINGS) {
      eq(`UI-WEB-250 attr() written with ${what} reads the attribute; in the scope block it is local (UI-WEB-261)`, JSON.stringify([['data-x', true]]), readsOf(SC(`.x::after { content: ${fn}; }`)));
      eq(`UI-WEB-250 attr() written with ${what} reads the attribute; outside the scope block it is global (UI-WEB-261)`, JSON.stringify([['data-x', false]]), readsOf(`.x::after { content: ${fn}; }\n`));
      eq(`UI-WEB-250 attr() written with ${what} is in the palette-wide names`, JSON.stringify(['data-x']), JSON.stringify([...attributesRead(`.x::after { content: ${fn}; }\n`)]));
    }
    eq('UI-WEB-250 the plain attr() reads the attribute (control)', JSON.stringify([['data-x', true]]), readsOf(SC('.x::after { content: attr(data-x); }')));
    eq('UI-WEB-250 an escaped attr() in a nested rule of the scope block is local', JSON.stringify([['data-x', true]]), readsOf(SC('.x { .y::after { content: \\61 ttr(data-x); } }')));
    eq('UI-WEB-250 an escaped attr() and a plain one in one declaration are two reads', JSON.stringify([['data-y', true], ['data-x', true]]), readsOf(SC('.x::after { content: \\61 ttr(data-y) attr(data-x); }')));
    eq('UI-WEB-250 two escaped attr() in one declaration are two reads', JSON.stringify([['data-x', true], ['data-y', true]]), readsOf(SC('.x::after { content: \\61 ttr(data-x) \\41 TTR(data-y); }')));
    eq('UI-WEB-250 the text that names an escaped attr() read is the declaration as written', JSON.stringify(['attr() in the declaration content: \\61 ttr(data-x) of .x::after']), JSON.stringify(attributeReads(SC('.x::after { content: \\61 ttr(data-x); }')).filter((r) => r.name === 'data-x').map((r) => r.via)));
    // what only looks like attr(): not the function, so no read
    const NOT_ATTR = [
      ['a second space after a hex escape: the name is `ttr`', '\\61  ttr(data-x)'],
      ['a letter in front of the escaped name: the name is `xattr`', 'x\\61 ttr(data-x)'],
      ['a hyphen in front of the escaped name: the name is `-attr`', '-\\61 ttr(data-x)'],
      ['an escaped hyphen in front of the name', '\\2d \\61 ttr(data-x)'],
      ['a letter after the name: the name is `attrx`', '\\61 ttrx(data-x)'],
      ['a white space before the parenthesis: no function', '\\61 ttr (data-x)'],
      ['U+00A0 before the parenthesis: a character of the name', `\\61 ttr${NB}(data-x)`],
      ['no parenthesis at all: a keyword, not a function', '\\61 ttr data-x'],
      ['a bracket instead of the parenthesis', '\\61 ttr[data-x]'],
      ['another letter: the name is `bttr`', '\\62 ttr(data-x)'],
      ['a digit in front of the name: the name is `1attr`', '1\\61 ttr(data-x)'],
      ['a letter above U+0080 in front of the name: a character of the name', 'é\\61 ttr(data-x)'],
    ];
    for (const [what, fn] of NOT_ATTR) eq(`UI-WEB-250 ${what}: no attribute is read`, '[]', readsOf(SC(`.x::after { content: ${fn}; }`)));
    eq('UI-WEB-250 an escaped attr() in a string is no read', '[]', readsOf(SC('.x::after { content: "\\61 ttr(data-x)"; }')));
    eq('UI-WEB-250 an escaped attr() in a comment is no read', '[]', readsOf(SC('.x::after { content: /* \\61 ttr(data-x) */ none; }')));

    // an unquoted url( ) is one token however the name is spelled: nothing inside it is read
    const URL_SPELLINGS = [['a hex escape of the first letter', '\\75 rl'], ['an upper case name with an escape', '\\55 RL'], ['an escape in the middle', 'u\\72 l'], ['an escape of the last letter', 'ur\\6c '], ['every letter escaped', '\\75\\72\\6c ']];
    for (const [what, fn] of URL_SPELLINGS) {
      eq(`UI-WEB-250 url( ) written with ${what}: the body is no attr() read`, '[]', readsOf(SC(`.x { background: ${fn}(attr(q); }`)));
      eq(`UI-WEB-250 url( ) written with ${what}: the body is no selector read in a statement at-rule`, '[]', readsOf(`@import ${fn}([q]);\n`));
      eq(`UI-WEB-250 url( ) written with ${what}: a comment opener, a quote and a semicolon in the body end nothing`, JSON.stringify([['q', true]]), attempt(() => readsOf(SC(`.x { background: ${fn}(//cdn/*.png;'x); }\n.z[q] { }`))));
    }
    eq('UI-WEB-250 the plain url( ) with a comment opener in the body (control)', JSON.stringify([['q', true]]), readsOf(SC('.x { background: url(//cdn/*.png;\'x); }\n.z[q] { }')));
    eq('UI-WEB-250 an escaped url( ) with a quoted string is a function with a string: the string is blanked and the rest is read', JSON.stringify([['data-x', true]]), readsOf(SC('.x { background: \\75 rl("a)b") attr(data-x); }')));
    eq('UI-WEB-250 a second space after the hex escape: the name is `rl`, the group is read as any other', JSON.stringify([['q', false]]), readsOf('@import \\75  rl([q]);\n'));
    eq('UI-WEB-250 a letter in front of the escaped name: the name is `xurl`, its body is read', JSON.stringify([['data-x', true]]), readsOf(SC('.x { background: x\\75 rl(attr(data-x)); }')));
    eq('UI-WEB-250 a letter after the escaped name: the name is `urlx`, its body is read', JSON.stringify([['data-x', true]]), readsOf(SC('.x { background: \\75 rlx(attr(data-x)); }')));
    eq('UI-WEB-250 U+00A0 after the escaped name is a character of it: not url, the body is read', JSON.stringify([['data-x', true]]), readsOf(SC(`.x { background: \\75 rl${NB}(attr(data-x)); }`)));
    // a name that only ENDS in `url` is another function, not url( ): its body is read like that of any function (CSS: the name is the whole identifier)
    const NOT_URL = [['a letter above U+0080 before url', 'éurl'], ['an escaped backslash before url', '\\\\url'], ['a hex escape of a non-ASCII letter before url', '\\e9 url'], ['an escaped hyphen before url', '\\2d url'], ['a hyphen before url', '-url']];
    for (const [what, fn] of NOT_URL) {
      eq(`UI-WEB-250 ${what} is another function: the body is read in a statement at-rule`, JSON.stringify([['q', false]]), readsOf(`@import ${fn}([q]);\n`));
      eq(`UI-WEB-250 ${what} is another function: an attr() in its body is read`, JSON.stringify([['q', true]]), readsOf(SC(`.x { background: ${fn}(attr(q)); }`)));
    }
    eq('UI-WEB-250 the plain url( ) blanks the body of a statement at-rule (control)', '[]', readsOf('@import url([q]);\n'));
    eq('UI-WEB-250 the class-ownership scan of an escaped url( ) that holds a comment opener does not throw', 'ok', attempt(() => { scanCssOwn('a { background: \\75 rl(//cdn/*.png) }\n'); return 'ok'; }));
    eq('UI-WEB-250 an escaped url( ) that is not closed is refused as the plain one is', attempt(() => scanCssOwn('a { background: url(x\n')), attempt(() => scanCssOwn('a { background: \\75 rl(x\n')));
    eq('UI-WEB-250 the class-ownership scan of an escaped url( ) with a comment opener in its body finds both blocks, on their lines', JSON.stringify([1, 2]), attempt(() => JSON.stringify(scanCssOwn('a { background: \\75 rl(x/*) }\nb { }\n').blocks.map((b) => b.line))));

    // linear time: the name of a function is found without a scan from every position
    // The cost ratio (UI-WEB-209: tests/lib/cost-ratio-rows.cjs) and no time in milliseconds, which a loaded runner moves by a factor of 10 and
    // more. Each N is the size at which 8 runs of N/8 units cost at least 150 ms on the host that wrote the row. The code before the fix took
    // 10.7 s for 5000 plain attr() calls (a scan of the whole declaration at every `(`), where the fixed code takes about 40 ms.
    const names = (css) => attributeReads(css).filter((r) => r.name !== 'data-ds').length;
    await ratioRows([
      { label: 'escaped attr() calls in one declaration', n: 32000, reps: 1, build: (m) => SC(`.x { content: ${'\\61 ttr(a) '.repeat(m)}; }`), work: names, expected: String },
      { label: 'plain attr() calls in one declaration', n: 40000, reps: 1, build: (m) => SC(`.x { content: ${'attr(a) '.repeat(m)}; }`), work: names, expected: String },
      { label: 'a run of escapes `\\a` in front of an opening parenthesis', n: 80000, reps: 10, build: (m) => SC(`.x { content: ${'\\a'.repeat(m)}(a); }`), work: readsOf, expected: () => '[]' },
      { label: 'a run of letters in front of an opening parenthesis', n: 200000, reps: 25, build: (m) => SC(`.x { content: ${'a'.repeat(m)}(a); }`), work: readsOf, expected: () => '[]' },
      { label: 'opening parentheses in the body of an escaped url', n: 400000, reps: 70, build: (m) => SC(`.x { content: \\75 rl(${'('.repeat(m)}) }`), work: readsOf, expected: () => '[]' },
      { label: 'groups of an escaped url( )', n: 32000, reps: 1, build: (m) => SC(`.x { content: ${'\\75 rl(a) '.repeat(m)}; }`), work: readsOf, expected: () => '[]' },
      { label: 'hex escapes of 7 digits in front of an opening parenthesis', n: 30000, reps: 16, build: (m) => SC(`.x { content: ${'\\aaaaaaa'.repeat(m)}(a); }`), work: readsOf, expected: () => '[]' },
    ], 'UI-WEB-250 UI-WEB-209', check);
  }

  // ---- UI-WEB-261: a hex escape beyond what a character can be decodes to U+FFFD and never throws ---------------------------------------------------
  {
    const SC = (body) => `@scope ([data-ds="X"]) to ([data-ds]) {\n${body} { }\n}\n`;
    const attempt = (f) => { try { return f(); } catch (e) { return `${e && e.name}: ${e && e.message}`; } };
    // 0, a surrogate and a value above U+10FFFF are U+FFFD (CSS Syntax); U+10FFFF is the last character
    const SPELLED = [['0', '�'], ['000000', '�'], ['d800', '�'], ['dfff', '�'], ['10ffff', '\u{10ffff}'], ['110000', '�'], ['ffffff', '�']];
    const BODIES = [];
    for (const [hex, ch] of SPELLED) {
      const names = (css) => JSON.stringify(attempt(() => attributeReads(css).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local])));
      // in a pseudo-class name: an unknown pseudo-class, so the read stays local
      const pseudo = SC(`[a] :\\${hex} y .x`);
      eq(`UI-WEB-261 the escape \\${hex} in a pseudo-class name does not throw`, JSON.stringify([['a', true]]), names(pseudo));
      // in an attribute name: the name is the decoded character and the rest of the identifier
      const attr = SC(`.x[\\${hex} y]`);
      eq(`UI-WEB-261 the escape \\${hex} in an attribute name does not throw and names the character`, JSON.stringify([[`${ch}y`, true]]), names(attr));
      eq(`UI-WEB-262 the palette-wide names of \\${hex} in an attribute name are the same`, JSON.stringify([`${ch}y`]), JSON.stringify(attempt(() => [...attributesRead(attr)].filter((n) => n !== 'data-ds'))));
      BODIES.push(`[a] :\\${hex} y .x`, `.x[\\${hex} y]`, `.\\${hex} y[a]`);
    }
    eq('UI-WEB-261 U+FFFD is what an escape of 110000 and of fffd name alike', JSON.stringify([['�y', true]]), JSON.stringify(attempt(() => attributeReads(SC('.x[\\110000 y]')).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local]))));
    eq('UI-WEB-261 and the escape fffd names the same attribute', JSON.stringify([['�y', true]]), JSON.stringify(attempt(() => attributeReads(SC('.x[\\fffd y]')).filter((r) => r.name !== 'data-ds').map((r) => [r.name, r.local]))));

    // the commands and the class-ownership check read such a stylesheet and answer, never crash
    const sheet = `@scope ([data-ds="DS-LINK"], [data-ds^="DS-LINK@"]) to ([data-ds]) {\n.link { }\n${BODIES.map((b) => `${b} { }\n`).join('')}}\n`;
    const root = project({ [SAMPLE('link')]: '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="data-state">Go</a>\n', [PAGE]: page(link(' data-ds-state="default"')), [CSS('link')]: sheet });
    for (const command of ['refresh', 'check', 'convert']) {
      const r = await (async () => { try { return await exec(root, command); } catch (e) { return { code: `${e && e.name}: ${e && e.message}` }; } })();
      check(`UI-WEB-261 the embed command ${command} accepts a stylesheet that holds the escapes (exit 0, no throw)`, r.code === 0, String(r.code) + " " + JSON.stringify(r.lines));
    }
    const own = run(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs'), ['--root', root]);
    check('UI-WEB-261 the class-ownership check answers a stylesheet that holds the escapes (no crash)', (own.status === 0 || own.status === 1) && !/RangeError/.test(own.stderr), `${own.status} ${own.stderr}`.slice(0, 300));
  }

  // ---- UI-WEB-261: a stylesheet that is made to be slow to read is read in linear time (a guard against a hang, not a benchmark) ----------------------------
  {
    const SC = (body) => `@scope ([data-ds="X"]) to ([data-ds]) {\n${body} { }\n}\n`;
    const names = (css) => JSON.stringify(attributeReads(css).filter((r) => r.name !== 'data-ds').map((r) => r.name));
    // The cost ratio (UI-WEB-209: tests/lib/cost-ratio-rows.cjs), as above. The ambiguous patterns took seconds at 27 escapes and never finished
    // at 200 (the cost grew with the power of the count), so the code before the fix does not finish these rows at all; the fixed code reads each
    // unit in a few microseconds, and N is the size at which 8 runs of N/8 units cost at least 150 ms.
    await ratioRows([
      { label: 'an at-rule prelude of escapes `\\a` that is no scope block', n: 50000, reps: 16, build: (m) => '@scope (x) ' + '\\a'.repeat(m) + ' y { }', work: names, expected: () => '[]' },
      { label: 'an attribute name of escapes `\\a`', n: 240000, reps: 1, build: (m) => SC('.x[' + '\\a'.repeat(m) + ' ]'), work: names, expected: (m) => JSON.stringify(['\n'.repeat(m)]) },
      { label: 'an attr() name of escapes `\\a`', n: 64000, reps: 7, build: (m) => SC('.x { content: attr(' + '\\a'.repeat(m) + 'x ) }'), work: names, expected: (m) => JSON.stringify([`${'\n'.repeat(m)}x`]) },
      { label: 'an at-rule prelude of escapes of 7 hex digits (the run is six digits and then a letter)', n: 20000, reps: 14, build: (m) => '@scope (x) ' + '\\aaaaaaa'.repeat(m) + ' y { }', work: names, expected: () => '[]' },
      { label: 'an attribute name of escapes of 7 hex digits', n: 16000, reps: 12, build: (m) => SC('.x[' + '\\aaaaaaa'.repeat(m) + ' ]'), work: names, expected: (m) => JSON.stringify(['\uFFFDa'.repeat(m)]) },
      { label: 'an attribute name of escapes of 16 hex digits', n: 24000, reps: 3, build: (m) => SC('.x[' + `\\${'a'.repeat(16)}`.repeat(m) + ' ]'), work: names, expected: (m) => JSON.stringify([`\uFFFD${'a'.repeat(10)}`.repeat(m)]) },
      { label: 'a run of spaces between two selectors', n: 100000, reps: 25, build: (m) => SC('.a' + ' '.repeat(m) + '[b]'), work: names, expected: () => '["b"]' },
      { label: 'a run of tabs and newlines between two selectors', n: 80000, reps: 14, build: (m) => SC('.a' + '\t\n'.repeat(m) + '[c]'), work: names, expected: () => '["c"]' },
    ], 'UI-WEB-261 UI-WEB-209', check);
  }

  finish('ui-web-css-escape (the read classification with a CSS escape in a pseudo-class name, the of keyword and the scope at-rule; the white space that ends a hex escape: CR, FF, CRLF and U+00A0; a hex escape beyond U+10FFFF; the guards against a hang)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
