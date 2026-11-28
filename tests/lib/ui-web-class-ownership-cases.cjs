// tests/lib/ui-web-class-ownership-cases.cjs — the cases of tests/ui-web-class-ownership.test.sh (facts
// UI-WEB-74..88): the class-ownership check of stack/ui-web. Node core only; the check parses the CSS and the
// samples itself, so no stylelint is needed here.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-web', 'tooling');
const SCRIPT = path.join(TOOLING, 'ui-web-class-ownership.cjs');
const RUNNER = path.join(TOOLING, 'ui-web-stylelint.cjs');
const own = require(SCRIPT);

// An element lives in its entity folder (the per-entity layout): passport, stylesheet and sample in its design subfolder.
const spec = (id, lower, extraStyles) => ({
  level: 'base', id, version: 1, sizes: [], variants: [],
  states: [{ name: 'default', sample: `src/ui/base/controls/${lower}/design/samples/default.html` }],
  events: [], textSlots: [], styles: [`src/ui/base/controls/${lower}/design/${lower}.css`].concat(extraStyles || []),
});

// UI-WEB-83: the one block every element stylesheet lives in.
// `third` is the root class of the optional third selector `[data-ds].<root class>` (UI-WEB-114).
const scoped = (id, css, third) => `@scope ([data-ds="${id}"], [data-ds^="${id}@"]${third ? `, [data-ds].${third}` : ''}) to ([data-ds]) {\n${css}${css.endsWith('\n') ? '' : '\n'}}\n`;
// The elements whose stylesheet the project() helper wraps with a third selector: DS-INPUT is extended (UI-WEB-111).
const THIRD_OF = { 'DS-INPUT': 'ds-input' };
// A stylesheet text that must reach the check as written, not wrapped in its element's block.
const raw = (css) => ({ raw: css });
const ELEMENT_OF = {
  'src/ui/base/controls/sheet-block/design/sheet-block.css': 'DS-SHEET-BLOCK', 'src/ui/base/controls/chip/design/chip.css': 'DS-CHIP', 'src/ui/base/controls/tab/design/tab.css': 'DS-TAB',
  'src/ui/base/controls/input/design/input.css': 'DS-INPUT', 'src/ui/base/controls/field-number/design/field-number.css': 'DS-FIELD-NUMBER', 'src/ui/base/controls/other/design/other.css': 'DS-OTHER',
};

// A project of three elements. `files` overrides or adds files (path -> text, or null to delete). The text of one
// of the three element stylesheets is wrapped in that element's @scope block unless given through raw().
function project(files) {
  const root = tmp('ui-web-class-ownership');
  const base = {
    'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block'),
    'src/ui/base/controls/chip/design/chip.json': spec('DS-CHIP', 'chip'),
    'src/ui/base/controls/tab/design/tab.json': spec('DS-TAB', 'tab'),
    'src/ui/base/controls/sheet-block/design/samples/default.html': '<!doctype html><div data-ds="DS-SHEET-BLOCK" class="sheet-block is-active"><p class="sheet-block-title">T</p></div>\n',
    'src/ui/base/controls/chip/design/samples/default.html': '<!doctype html><span data-ds="DS-CHIP@1" class="chip is-active">x</span>\n',
    'src/ui/base/controls/tab/design/samples/default.html': '<!doctype html><button data-ds="DS-TAB" class="tab is-active">x</button>\n',
    'src/ui/base/controls/sheet-block/design/sheet-block.css': '.sheet-block { margin: 0; }\n.sheet-block-title { margin: 0; }\n.sheet-block.is-active { margin: 0; }\n',
    'src/ui/base/controls/chip/design/chip.css': '.chip { margin: 0; }\n.chip.is-active { margin: 0; }\n',
    'src/ui/base/controls/tab/design/tab.css': '.tab { margin: 0; }\n',
  };
  for (const [rel, given] of Object.entries(Object.assign(base, files || {}))) {
    if (given === null) continue;
    let text = given;
    if (typeof given === 'object' && given.raw !== undefined) text = given.raw;
    else if (typeof given === 'string' && ELEMENT_OF[rel] !== undefined) text = scoped(ELEMENT_OF[rel], given, THIRD_OF[ELEMENT_OF[rel]]);
    put(root, rel, text);
  }
  return root;
}
const go = (root) => run(SCRIPT, ['--root', root]);
const lines = (r) => r.stdout.trim().split('\n').filter((l) => l !== '');
const ownership = (r) => lines(r).filter((l) => l.startsWith('OWNERSHIP'));

// ---- UI-WEB-74, UI-WEB-75: a clean palette, and a cross-element class ---------------------------------------
{
  const clean = go(project());
  eq('UI-WEB-75 a clean palette exits 0', 0, clean.status);
  check('UI-WEB-75 a clean palette prints one OK line with the counts', /^ui-web-class-ownership: OK \(3 element stylesheets, 3 samples\)$/.test(clean.stdout.trim()), clean.stdout);

  const bad = go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': '.sheet-block { margin: 0; }\n.sheet-block .chip { margin: 0; }\n' }));
  eq('UI-WEB-75 a class owned by another element exits 1', 1, bad.status);
  eq('UI-WEB-75 the finding names the stylesheet, the element, the selector, the class and the owner',
    'OWNERSHIP src/ui/base/controls/sheet-block/design/sheet-block.css DS-SHEET-BLOCK: selector ".sheet-block .chip" uses class ".chip" owned by DS-CHIP', lines(bad).join('\n'));
  eq('UI-WEB-75 the same finding comes from the module', 1, own.check(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': '.a .chip {}' })).findings.length);

  const list = go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': '.sheet-block .chip, .tab > .x, .sheet-block .tab { margin: 0; }\n' }));
  eq('UI-WEB-75 a selector list is judged selector by selector, one finding per selector and class', 3, ownership(list).length);
  check('UI-WEB-75 the finding names the one selector of the list, not the whole list', ownership(list).every((l) => !l.includes(',  ') && !l.includes('.chip, ')), list.stdout);
}

// ---- UI-WEB-76: a class owned by both, and a class owned by no element ---------------------------------------
{
  const shared = go(project({ 'src/ui/base/controls/chip/design/chip.css': '.chip.is-active { margin: 0; }\n.is-active .chip { margin: 0; }\n' }));
  eq('UI-WEB-76 a state class owned by both elements is not a finding', 0, shared.status);
  const nobody = go(project({ 'src/ui/base/controls/chip/design/chip.css': '.chip .nobody-owns-this { margin: 0; }\n' }));
  eq('UI-WEB-76 a class owned by no element is not a finding of this check', 0, nobody.status);
  const both = go(project({ 'src/ui/base/controls/chip/design/chip.css': '.chip .tab { margin: 0; }\n', 'src/ui/base/controls/chip/design/samples/default.html': '<span data-ds="DS-CHIP" class="chip tab">x</span>\n' }));
  eq('UI-WEB-76 a class both elements carry in their samples is owned by both', 0, both.status);
}

// ---- UI-WEB-74: a class under a nested data-ds root belongs to the inner element ----------------------------------------
{
  const nested = project({
    'src/ui/base/controls/sheet-block/design/samples/default.html': '<div data-ds="DS-SHEET-BLOCK" class="sheet-block"><div class="body"><span data-ds="DS-CHIP@1" class="chip chip-inner"><i class="deep"></i></span></div></div>\n',
    'src/ui/base/controls/sheet-block/design/sheet-block.css': '.sheet-block .body { margin: 0; }\n.sheet-block .chip { margin: 0; }\n.sheet-block .deep { margin: 0; }\n.sheet-block .chip-inner { margin: 0; }\n',
    'src/ui/base/controls/chip/design/chip.css': '.chip .chip-inner { margin: 0; }\n.chip .body { margin: 0; }\n',
    'src/ui/base/controls/chip/design/samples/default.html': '<span data-ds="DS-CHIP" class="chip">x</span>\n',
  });
  const r = go(nested);
  eq('UI-WEB-74 a class in the sample of the outer element, under the inner root, is the inner element\'s: three for the outer stylesheet, one for the inner', 4, ownership(r).length);
  for (const cls of ['chip', 'deep', 'chip-inner']) {
    check(`UI-WEB-74 .${cls} is attributed to DS-CHIP`, ownership(r).some((l) => l.includes(`class ".${cls}" owned by DS-CHIP`) && l.includes('DS-SHEET-BLOCK:')), r.stdout);
  }
  check('UI-WEB-74 a class of the outer element\'s own node (.body) is the outer element\'s, so the inner element using it is the finding', ownership(r).some((l) => l.includes('DS-CHIP:') && l.includes('class ".body" owned by DS-SHEET-BLOCK')), r.stdout);
  check('UI-WEB-74 the outer element using its own class is no finding', !ownership(r).some((l) => l.includes('DS-SHEET-BLOCK:') && l.includes('".body"')), r.stdout);
  check('UI-WEB-74 the inner element using the class its root carries in another element\'s sample is no finding', !ownership(r).some((l) => l.includes('DS-CHIP:') && l.includes('".chip-inner"')), r.stdout);
  const m = own.ownedClasses('<div class="outside"><div data-ds="DS-A@3" class="a1 a2"><p class="a3"></p><div data-ds="DS-B" class="b1"></div><p class="a4"></p></div></div>');
  eq('UI-WEB-74 ownership by nearest data-ds: a node outside every root has no owner', undefined, [...m.keys()].find((k) => m.get(k).has('outside')));
  eq('UI-WEB-74 ownership: the root itself and its children belong to it, a nested root to itself, the nodes after it to the outer one', 'DS-A:a1,a2,a3,a4|DS-B:b1', [...m].map(([k, v]) => `${k}:${[...v].sort()}`).join('|'));
  const bare = go(project({ 'src/ui/base/controls/chip/design/samples/default.html': '<div data-ds="DS-CHIP" class="chip is-active">a < b, <3 <i class="x"></i></div>\n', 'src/ui/base/controls/tab/design/tab.css': '.tab .x { margin: 0; }\n' }));
  eq('UI-WEB-74 a bare "<" in text is no tag: the inner class is owned by DS-CHIP and the sample is not UNPARSEABLE', 'OWNERSHIP src/ui/base/controls/tab/design/tab.css DS-TAB: selector ".tab .x" uses class ".x" owned by DS-CHIP', lines(bare).join('\n'));
  eq('UI-WEB-74 the same through ownedClasses', 'x', [...own.ownedClasses('<div data-ds="DS-CHIP">a < b, <3 <i class="x"></i></div>').get('DS-CHIP')].join(','));
  // Without the guard the "<" would swallow the next tag as its attributes, open an element that no end tag closes and move `after` to DS-TAB.
  const bareNested = own.ownedClasses('<div data-ds="DS-CHIP">a < b <i data-ds="DS-TAB" class="x"></i><p class="after"></p></div>');
  eq('UI-WEB-74 a bare "<" before a nested root: the nested tag is read as a tag and closed, so the node after it keeps the outer owner', 'DS-CHIP:after|DS-TAB:x', [...bareNested].map(([k, v]) => `${k}:${[...v].sort()}`).sort().join('|'));
  const ends = own.ownedClasses('<div data-ds="DS-A"><ul><li class="x"><li class="y"></ul><br class="z"><input class="w"><svg class="s"/><p class="after"></p></div><p class="out"></p>');
  eq('UI-WEB-74 an unclosed li, a void element and a self-closing one do not move a later node out of the root', 'x,y,z,w,s,after', [...ends.get('DS-A')].join(','));
  check('UI-WEB-74 a node after the root closed has no owner', !ends.has('out') && ![...ends.values()].some((s) => s.has('out')));
}

// ---- UI-WEB-77: selector functions and at-rules ---------------------------------------------------------------------------
{
  const form = (css) => go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': css }));
  const cases = [
    [':is()', '.sheet-block:is(.chip, .sheet-block-title) { margin: 0; }'],
    [':where()', ':where(.sheet-block .chip) { margin: 0; }'],
    [':not()', '.sheet-block:not(.chip) { margin: 0; }'],
    [':has()', '.sheet-block:has(> .chip) { margin: 0; }'],
    ['@media', '@media (min-width: 40rem) { .sheet-block .chip { margin: 0; } }'],
    ['@container', '@container card (min-width: 20rem) { .sheet-block .chip { margin: 0; } }'],
    ['@supports', '@supports (display: grid) { .sheet-block .chip { margin: 0; } }'],
    ['nested @media in @supports', '@supports (display: grid) { @media (min-width: 40rem) { .sheet-block .chip { margin: 0; } } }'],
    ['@layer', '@layer base { .sheet-block .chip { margin: 0; } }'],
    ['a nested rule', '.sheet-block { & .chip { margin: 0; } }'],
    ['@scope', null],
    ['an escaped class name', '.sheet-block .\\63 hip { margin: 0; }'],
    ['after a declaration without a semicolon', '.sheet-block { margin: 0 } .chip { margin: 0 }'],
  ];
  for (const [label, css] of cases) {
    // A user-written @scope is not the element's block (UI-WEB-83), so it goes in as written.
    const r = css === null ? go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': raw('@scope (.sheet-block) to (.chip) { p { margin: 0; } }') })) : form(css);
    check(`UI-WEB-77 a class of DS-CHIP inside ${label} is a finding`, r.status === 1 && ownership(r).length === 1 && ownership(r)[0].includes('owned by DS-CHIP'), r.stdout + r.stderr);
  }
  eq('UI-WEB-77 the declaration before a rule without a semicolon does not leak into its selector: the exact finding line',
    'OWNERSHIP src/ui/base/controls/sheet-block/design/sheet-block.css DS-SHEET-BLOCK: selector ".chip" uses class ".chip" owned by DS-CHIP',
    lines(form('.sheet-block { margin: 0 } .chip { margin: 0 }')).join('\n'));
  const quiet = [
    ['the value of a declaration', '.sheet-block { background: url("a.chip.png"); margin: 1.5rem; }'],
    ['a string in an attribute selector', '.sheet-block[data-x=".chip"] { margin: 0; }'],
    ['a comment', '/* .sheet-block .chip { margin: 0; } */ .sheet-block { margin: 0; }'],
    ['a keyframe offset', '@keyframes k { 0.5% { margin: 0; } to { margin: 0; } }'],
    ['an at-rule prelude', '@media (min-width: 1.5em) { .sheet-block { margin: 0; } }'],
  ];
  for (const [label, css] of quiet) eq(`UI-WEB-77 a "." in ${label} is no class`, 0, form(css).status);
  // A url(...) is one token: what is inside opens no comment, string or declaration end (valid CSS must never be UNPARSEABLE).
  const urls = [
    ['an unquoted url with "//" and "/*"', '.sheet-block { background: url(//x/*.png); }'],
    ['an unquoted url with "*", a quote and a double quote', '.sheet-block { background: url(a*b\'c"d.png); }'],
    ['an unquoted url with a semicolon (a data URL)', '.sheet-block { background: url(data:image/png;base64,AAAA); }'],
    ['an uppercase URL(', '.sheet-block { background: URL(//x/*.png); }'],
    ['an unquoted url with an escaped parenthesis', '.sheet-block { background: url(a\\)/*b.png); }'],
    ['a quoted url with "/*"', '.sheet-block { background: url("a/*b.png"); }'],
    ['a single-quoted url with "*" and "/*"', ".sheet-block { background: url('a*/*b.png'); }"],
    ['a url with spaces around an unquoted path', '.sheet-block { background: url( //x/*.png ); }'],
  ];
  for (const [label, css] of urls) {
    const r = form(css);
    eq(`UI-WEB-80 valid CSS with ${label} exits 0`, 0, r.status);
    check(`UI-WEB-80 valid CSS with ${label} is not UNPARSEABLE`, !r.stdout.includes('UNPARSEABLE'), r.stdout);
  }
  eq('UI-WEB-77 a rule after an unquoted url with "/*" is still read', 'OWNERSHIP src/ui/base/controls/sheet-block/design/sheet-block.css DS-SHEET-BLOCK: selector ".chip" uses class ".chip" owned by DS-CHIP',
    lines(form('.sheet-block { background: url(//x/*.png) } .chip { margin: 0 }')).join('\n'));
  check('UI-WEB-80 an unquoted url that is not closed is UNPARSEABLE', /^UNPARSEABLE src\/ui\/base\/controls\/sheet-block\/design\/sheet-block\.css: .*url/m.test(form('.sheet-block { background: url(//x/*.png; }').stdout));
}

// ---- UI-WEB-78: global stylesheets and generated copies are not checked ----------------------------------------------------------
{
  const cross = scoped('DS-SHEET-BLOCK', '.sheet-block .chip { margin: 0; }\n');
  const named = { 'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/base.css']), 'design/style/base.css': cross };
  eq('UI-WEB-78 a stylesheet that nobody names is not read', 0, go(project({ 'design/style/base.css': cross })).status);
  eq('UI-WEB-78 with no global list the same stylesheet, named by an element, is checked', 1, go(project(named)).status);
  eq('UI-WEB-78 a stylesheet under globalBase is not checked', 0, go(project(Object.assign({ '.claude/ui-affected.json': { globalBase: ['design/style/base.css'] } }, named))).status);
  eq('UI-WEB-78 a directory entry of globalBase covers the stylesheets under it', 0, go(project(Object.assign({ '.claude/ui-affected.json': { globalBase: ['design/global'] } }, {
    'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/global/base.css']), 'design/global/base.css': cross,
  }))).status);
  eq('UI-WEB-78 a stylesheet of the tokens list is not checked', 0, go(project(Object.assign({ '.claude/ui-affected.json': { tokens: ['design/style/base.css'] } }, named))).status);
  eq('UI-WEB-78 tokens.css of the style directory is not checked', 0, go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/tokens.css']), 'design/style/tokens.css': cross })).status);
  eq('UI-WEB-78 tokens.css of a moved style directory is not checked', 0, go(project({
    '.claude/ui-web.json': { style: 'assets/css' }, 'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['assets/css/tokens.css']), 'assets/css/tokens.css': cross,
  })).status);
  const copy = go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/elements/sheet-block.inline.css']), 'design/style/elements/sheet-block.inline.css': cross }));
  eq('UI-WEB-78 a generated *.inline.css copy is not checked', 0, copy.status);
  const nonCss = go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/x.styles.ts']), 'design/style/x.styles.ts': 'export const a = `.chip {`;\n' }));
  eq('UI-WEB-78 a styles pointer that is not a .css file is left to the platform layer', 0, nonCss.status);
}

// ---- UI-WEB-80: failures name the file, config errors exit 2 --------------------------------------------------------------------------
{
  const broken = (css) => go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': css }));
  for (const [label, css] of [['a block that is not closed', '.sheet-block { margin: 0;\n'], ['a stray closing brace', '.sheet-block { margin: 0; } }\n'], ['a comment that is not closed', '.sheet-block { margin: 0; } /* x\n'], ['a string that is not closed', '.sheet-block { content: "x; }\n'], ['a parenthesis that is not closed', '.sheet-block:is(.a { margin: 0; }\n']]) {
    const r = broken(css);
    eq(`UI-WEB-80 an unparseable stylesheet (${label}) exits 1`, 1, r.status);
    check(`UI-WEB-80 the finding names the stylesheet (${label})`, /^UNPARSEABLE src\/ui\/base\/controls\/sheet-block\/design\/sheet-block\.css: /m.test(r.stdout), r.stdout);
  }
  const sample = go(project({ 'src/ui/base/controls/chip/design/samples/default.html': '<span data-ds="DS-CHIP" class="chip>x</span>\n' }));
  eq('UI-WEB-80 an unparseable sample exits 1', 1, sample.status);
  check('UI-WEB-80 the finding names the sample', /^UNPARSEABLE src\/ui\/base\/controls\/chip\/design\/samples\/default\.html: /m.test(sample.stdout), sample.stdout);
  for (const [label, html] of [['a comment that is not closed', '<div data-ds="DS-CHIP"><!-- x'], ['a tag that is not closed', '<div data-ds="DS-CHIP"'], ['a script that is not closed', '<div data-ds="DS-CHIP"><script>1']]) {
    eq(`UI-WEB-80 an unparseable sample (${label}) exits 1`, 1, go(project({ 'src/ui/base/controls/chip/design/samples/default.html': html })).status);
  }

  const missingSample = go(project({ 'src/ui/base/controls/chip/design/samples/default.html': null }));
  eq('UI-WEB-80 a sample pointer to a missing file exits 1', 1, missingSample.status);
  check('UI-WEB-80 the finding names the spec and the missing sample', /^MALFORMED src\/ui\/base\/controls\/chip\/design\/chip\.json: .*src\/ui\/base\/controls\/chip\/design\/samples\/default\.html.*names no existing file/m.test(missingSample.stdout), missingSample.stdout);
  const missingStyle = go(project({ 'src/ui/base/controls/tab/design/tab.css': null }));
  eq('UI-WEB-80 a styles pointer to a missing file exits 1', 1, missingStyle.status);
  check('UI-WEB-80 the finding names the spec and the missing stylesheet', /^MALFORMED src\/ui\/base\/controls\/tab\/design\/tab\.json: .*src\/ui\/base\/controls\/tab\/design\/tab\.css.*names no existing file/m.test(missingStyle.stdout), missingStyle.stdout);

  const unknown = go(project({ '.claude/ui-web.json': { bogus: 1 } }));
  eq('UI-WEB-80 an unknown key of the web config exits 2', 2, unknown.status);
  check('UI-WEB-80 the config error names the key', unknown.stderr.includes('"bogus"') && unknown.stdout === '', unknown.stderr);
  eq('UI-WEB-80 an unreadable ui-affected.json exits 2', 2, go(project({ '.claude/ui-affected.json': '{ nope' })).status);
  eq('UI-WEB-80 an unknown key of ui-affected.json exits 2', 2, go(project({ '.claude/ui-affected.json': { globalBase: [], what: [] } })).status);
  eq('UI-WEB-80 an unreadable linkage config exits 2', 2, go(project({ '.claude/ui-linkage.json': '{ nope' })).status);
  eq('UI-WEB-80 an unknown argument exits 2', 2, run(SCRIPT, ['--root', project(), 'extra']).status);
  eq('UI-WEB-80 a root that is not a directory exits 2', 2, run(SCRIPT, ['--root', path.join(project(), 'nope')]).status);
}

// ---- UI-WEB-83..86: the scope rule -------------------------------------------------------------------------------------------------------
{
  const S = 'src/ui/base/controls/sheet-block/design/sheet-block.css';
  const PAIR = '[data-ds="DS-SHEET-BLOCK"], [data-ds^="DS-SHEET-BLOCK@"]';
  const R = `@scope (${PAIR}) to ([data-ds])`;
  const scopeLines = (r) => lines(r).filter((l) => l.startsWith('SCOPE'));
  const sheet = (css) => go(project({ [S]: raw(css) }));
  const finding = (label, css, re) => {
    const r = sheet(css);
    eq(`UI-WEB-85 UI-WEB-86 ${label}: exit 1`, 1, r.status);
    check(`UI-WEB-85 UI-WEB-86 ${label}: a SCOPE finding naming the stylesheet and the element`, scopeLines(r).length > 0 && scopeLines(r).every((l) => l.startsWith(`SCOPE ${S} DS-SHEET-BLOCK: `)) && scopeLines(r).some((l) => re.test(l)), r.stdout);
    return r;
  };
  const pass = (label, css) => {
    const r = sheet(css);
    eq(`UI-WEB-83 UI-WEB-84 ${label}: exit 0`, 0, r.status);
    check(`UI-WEB-83 UI-WEB-84 ${label}: no finding`, r.stdout.startsWith('ui-web-class-ownership: OK'), r.stdout);
  };

  finding('a stylesheet with no @scope', '.sheet-block { margin: 0; }\n', /^SCOPE \S+ \S+: no top-level @scope block/);
  finding('a stylesheet that is empty', '', /no top-level @scope block/);
  const outside = finding('a rule outside the block', `${R} { :scope { margin: 0; } }\n.sheet-block { margin: 0; }\n`, /style rule outside the @scope block: "\.sheet-block" \(line 2\)$/);
  eq('UI-WEB-86 a rule outside the block is the only SCOPE finding', 1, scopeLines(outside).length);
  finding('a conditional at-rule outside the block', `${R} { :scope { margin: 0; } }\n@media (min-width: 40rem) { .sheet-block { margin: 0; } }\n`, /at-rule outside the @scope block .*"@media \(min-width: 40rem\)" \(line 2\)$/);
  finding('an @import statement before a correct block', `@import url(x.css);\n${R} { :scope { margin: 0; } }\n`, /at-rule outside the @scope block .*"@import url\(x\.css\)" \(line 1\)$/);
  finding('a statement @layer before a correct block', `@layer a;\n${R} { :scope { margin: 0; } }\n`, /at-rule outside the @scope block .*"@layer a" \(line 1\)$/);
  finding('an @charset statement before a correct block', `@charset "utf-8";\n${R} { :scope { margin: 0; } }\n`, /at-rule outside the @scope block .*"@charset "utf-8"" \(line 1\)$/);
  finding('an @namespace statement before a correct block', `@namespace svg url(http://www.w3.org/2000/svg);\n${R} { :scope { margin: 0; } }\n`, /at-rule outside the @scope block .*"@namespace svg/);
  finding('a block @layer around the correct block', `@layer a { ${R} { :scope { margin: 0; } } }\n`, /at-rule outside the @scope block .*"@layer a" \(line 1\)$/);
  finding('two top-level @scope blocks', `${R} { :scope { margin: 0; } }\n${R} { p { margin: 0; } }\n`, /more than one top-level @scope block: .* \(line 2\)$/);
  finding('a nested @scope', `${R} {\n  @scope (.x) to (.y) { p { margin: 0; } }\n}\n`, /nested @scope: "@scope \(\.x\) to \(\.y\)" \(line 2\)$/);
  finding('the root of another element', '@scope ([data-ds="DS-OTHER"], [data-ds^="DS-OTHER@"]) to ([data-ds]) { :scope { margin: 0; } }\n', /scope root "\(\[data-ds="DS-OTHER"\], \[data-ds\^="DS-OTHER@"\]\)" is not \(\[data-ds="DS-SHEET-BLOCK"\], \[data-ds\^="DS-SHEET-BLOCK@"\]\)/);
  finding('a class as the root', '@scope (.panel) to ([data-ds]) { :scope { margin: 0; } }\n', /scope root "\(\.panel\)" is not/);
  finding('a different attribute form as the root', '@scope ([data-ds=DS-SHEET-BLOCK]) to ([data-ds]) { :scope { margin: 0; } }\n', /scope root "\(\[data-ds=DS-SHEET-BLOCK\]\)" is not/);
  finding('no root', '@scope to ([data-ds]) { p { margin: 0; } }\n', /scope root is missing/);
  finding('no limit', `@scope (${PAIR}) { :scope { margin: 0; } }\n`, /scope limit is missing, expected to \(\[data-ds\]\)/);
  finding('the limit to (.x)', `@scope (${PAIR}) to (.x) { :scope { margin: 0; } }\n`, /scope limit "to \(\.x\)" is not to \(\[data-ds\]\)/);
  // UI-WEB-83 UI-WEB-86: the root is exactly the pair; every other root is a finding that names the pair.
  const ROOT = /scope root "\(.*\)" is not \(\[data-ds="DS-SHEET-BLOCK"\], \[data-ds\^="DS-SHEET-BLOCK@"\]\) with at most one third selector \[data-ds\]\.<root class>: "@scope /;
  const EXACT = '[data-ds="DS-SHEET-BLOCK"]';
  const PREFIX = '[data-ds^="DS-SHEET-BLOCK@"]';
  const bad = {
    'only the exact match': EXACT,
    'only the prefix match': PREFIX,
    'the two in the other order': `${PREFIX}, ${EXACT}`,
    'the pair wrapped in :is()': `:is(${EXACT}, ${PREFIX})`,
    'the pair wrapped in :where()': `:where(${EXACT}, ${PREFIX})`,
    'a third selector': `${EXACT}, ${PREFIX}, .extra`,
    'another ID in the first half': `[data-ds="DS-OTHER"], ${PREFIX}`,
    'another ID in the second half': `${EXACT}, [data-ds^="DS-OTHER@"]`,
    'a prefix without the @': `${EXACT}, [data-ds^="DS-SHEET-BLOCK"]`,
    'single quotes': "[data-ds='DS-SHEET-BLOCK'], [data-ds^='DS-SHEET-BLOCK@']",
    'single quotes in the second half only': `${EXACT}, [data-ds^='DS-SHEET-BLOCK@']`,
    'the |= operator': `${EXACT}, [data-ds|="DS-SHEET-BLOCK"]`,
    'the *= operator': `${EXACT}, [data-ds*="DS-SHEET-BLOCK@"]`,
    'the ^= operator in the first half': `[data-ds^="DS-SHEET-BLOCK"], ${PREFIX}`,
    'the same selector twice': `${EXACT}, ${EXACT}`,
    'an unquoted value': `[data-ds=DS-SHEET-BLOCK], ${PREFIX}`,
    // A comment is not whitespace: the scanner reads it as a space elsewhere, but inside the root it is a finding (UI-WEB-83).
    'a comment before the first selector': `/* x */${EXACT}, ${PREFIX}`,
    'a comment after the first selector': `${EXACT} /* x */, ${PREFIX}`,
    'a comment right after the comma': `${EXACT},/**/${PREFIX}`,
    'a comment between the comma and the second selector': `${EXACT}, /* x */ ${PREFIX}`,
    'a comment after the second selector': `${EXACT}, ${PREFIX}/* x */`,
    'a comment before the closing parenthesis': `${EXACT}, ${PREFIX} /* x */ `,
  };
  for (const [label, root] of Object.entries(bad)) finding(`the root is ${label}`, `@scope (${root}) to ([data-ds]) { :scope { margin: 0; } }\n`, ROOT);
  pass('the pair', `${R} { :scope { margin: 0; } }\n`);
  pass('the pair with no whitespace around the comma', `@scope (${EXACT},${PREFIX}) to ([data-ds]) { :scope { margin: 0; } }\n`);
  pass('the pair with spaces inside the parentheses and before the comma', `@scope (  ${EXACT}  ,   ${PREFIX}  ) to ([data-ds]) { :scope { margin: 0; } }\n`);
  // A comment outside the root parentheses is not inside the root: it stays harmless.
  pass('the pair with comments around the root group and before the limit', `@scope /* a */ (${PAIR}) /* b */ to /* c */ ([data-ds]) { :scope { margin: 0; } }\n`);
  pass('the pair with tabs and newlines around the comma and inside the parentheses', `@scope (\n\t${EXACT}\n\t,\n\t${PREFIX}\n) to ([data-ds]) { :scope { margin: 0; } }\n`);
  // The sample of DS-CHIP is tagged DS-CHIP@1 and the sample of DS-TAB is tagged DS-TAB: the pair serves both forms.
  eq('UI-WEB-83 the pair passes for a sample tagged <ID>@<n> and for one tagged <ID>', 0, go(project({ 'src/ui/base/controls/chip/design/chip.css': '.chip { margin: 0; }\n', 'src/ui/base/controls/tab/design/tab.css': '.tab { margin: 0; }\n' })).status);
  const split = lines(sheet(`@scope (${EXACT},\n${PREFIX}) to (.x) { :scope { margin: 0; } }\n`)).filter((l) => l.startsWith('SCOPE'));
  eq('UI-WEB-86 a root with a comma and a wrong limit: the limit is the only finding (the prelude splitter reads the root group whole)', 1, split.length);

  const own75 = go(project({ [S]: '.sheet-block .chip { margin: 0; }\n' }));
  eq('UI-WEB-86 inside the block a class owned only by another element is still the UI-WEB-75 finding', 'OWNERSHIP src/ui/base/controls/sheet-block/design/sheet-block.css DS-SHEET-BLOCK: selector ".sheet-block .chip" uses class ".chip" owned by DS-CHIP', lines(own75).join('\n'));

  pass('a correctly scoped stylesheet with :scope, a tag, a class and an @media inside', `${R} {\n  :scope { margin: 0; }\n  label { margin: 0; }\n  .sheet-block-title { margin: 0; }\n  @media (min-width: 40rem) { :scope { margin: 0; } .sheet-block-title { margin: 0; } }\n  .sheet-block { & .is-active { margin: 0; } }\n}\n`);
  pass('@keyframes, @font-face and @property outside the block', `@font-face { font-family: "x"; src: url(x.woff2); }\n@property --a { syntax: "<length>"; inherits: false; initial-value: 0; }\n@keyframes k { from { margin: 0; } to { margin: 0; } }\n${R} { :scope { margin: 0; } }\n`);
  pass('a comment and a blank line before the block', `/* the chip */\n\n${R} { :scope { margin: 0; } }\n`);
  const line = scopeLines(sheet('/* c */\n\n.sheet-block { margin: 0; }\n'));
  check('UI-WEB-85 the line of a finding is the line the rule starts on', line.some((l) => /"\.sheet-block" \(line 3\)$/.test(l)), line.join('\n'));
  eq('UI-WEB-85 a broken stylesheet is UNPARSEABLE and has no SCOPE finding', 0, scopeLines(sheet(`${R} { :scope { margin: 0; }\n`)).length);
}

// ---- UI-WEB-81: what the check does not catch ----------------------------------------------------------------------------------------------
{
  const r = go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': '.sheet-block span { margin: 0; }\n.sheet-block [data-ds="DS-CHIP"] { margin: 0; }\n.sheet-block .never-in-a-sample { margin: 0; }\n' }));
  eq('UI-WEB-75 a selector by tag name or attribute, and a class that appears in no sample, are no ownership finding', 0, r.status);
  const scss = go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/x.scss']), 'design/style/x.scss': '.sheet-block { .chip { margin: 0; } }\n' }));
  eq('UI-WEB-81 a styles pointer that is not a .css file is not read: its cross-element class passes', 0, scss.status);
  const global = go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': raw(`@keyframes spin { to { margin: 0; } }\n@scope ([data-ds="DS-SHEET-BLOCK"], [data-ds^="DS-SHEET-BLOCK@"]) to ([data-ds]) { :scope { animation: spin 1s; } }\n`) }));
  eq('UI-WEB-81 UI-WEB-84 @keyframes stays global by nature: it is outside the block and no finding', 0, global.status);
}

// ---- the run through ui-web-stylelint.cjs (the job's one command) ----------------------------------------------------------------------
{
  const withFake = (files, exit) => {
    const root = project(files);
    put(root, 'node_modules/stylelint/package.json', '{"name":"stylelint","version":"0.0.0","bin":{"stylelint":"bin/fake.js"}}');
    put(root, 'node_modules/stylelint/bin/fake.js', `process.stdout.write('FAKE-STYLELINT\\n'); process.exit(${exit});\n`);
    return root;
  };
  const cross = { 'src/ui/base/controls/sheet-block/design/sheet-block.css': '.sheet-block .chip { margin: 0; }\n' };
  const clean = run(RUNNER, ['--root', withFake({}, 0)]);
  eq('UI-WEB-75 the job command exits 0 when stylelint and the ownership check are clean', 0, clean.status);
  check('UI-WEB-75 the job command prints the ownership OK line', clean.stdout.includes('ui-web-class-ownership: OK'), clean.stdout);
  const own1 = run(RUNNER, ['--root', withFake(cross, 0)]);
  eq('UI-WEB-75 the job command exits 1 on an ownership finding with a clean stylelint', 1, own1.status);
  check('UI-WEB-75 the job command prints the finding', own1.stdout.includes('OWNERSHIP src/ui/base/controls/sheet-block/design/sheet-block.css'), own1.stdout);
  const both = run(RUNNER, ['--root', withFake(cross, 2)]);
  eq('UI-WEB-75 a stylelint failure and an ownership finding together exit 1', 1, both.status);
  check('UI-WEB-75 both reports appear in one run', both.stdout.includes('FAKE-STYLELINT') && both.stdout.includes('OWNERSHIP'), both.stdout);
  eq('UI-WEB-75 a stylelint failure alone still exits 1', 1, run(RUNNER, ['--root', withFake({}, 2)]).status);
  eq('UI-WEB-80 a config error of the ownership check exits 2 through the job command', 2, run(RUNNER, ['--root', withFake({ '.claude/ui-affected.json': { what: [] } }, 0)]).status);
}

// ---- UI-WEB-101, UI-WEB-102: a derived element owns the classes of its base chain; ownership never flows up ------------------
{
  const derivedSpec = (id, lower, base) => Object.assign(spec(id, lower), { extends: `${base}@1` });
  const family = (files) => project(Object.assign({
    'src/ui/base/controls/input/design/input.json': spec('DS-INPUT', 'input'),
    'src/ui/base/controls/field-number/design/field-number.json': derivedSpec('DS-FIELD-NUMBER', 'field-number', 'DS-INPUT'),
    'src/ui/base/controls/other/design/other.json': spec('DS-OTHER', 'other'),
    'src/ui/base/controls/input/design/samples/default.html': '<div data-ds="DS-INPUT" class="ds-input input"><span class="input-label">x</span></div>\n',
    // UI-WEB-102: the root carries the base root class with its own, and data-ds names the derived element.
    'src/ui/base/controls/field-number/design/samples/default.html': '<div data-ds="DS-FIELD-NUMBER" class="ds-input ds-field-number input stepper">x</div>\n',
    'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="other">x</div>\n',
    'src/ui/base/controls/input/design/input.css': '.input { margin: 0; }\n',
    'src/ui/base/controls/field-number/design/field-number.css': '.input { margin: 0; }\n.stepper { margin: 0; }\n',
    'src/ui/base/controls/other/design/other.css': '.other { margin: 0; }\n',
  }, files || {}));

  const ok = go(family());
  check('UI-WEB-101 a derived stylesheet styling a base class and its own class is no finding', ownership(ok).length === 0, ok.stdout);
  eq('UI-WEB-101 the stylesheet of a base is checked under the base only: the family run is clean, six stylesheets of six elements', 0, ok.status);
  check('UI-WEB-101 the OK line counts each stylesheet and own sample once', /OK \(6 element stylesheets, 6 samples\)/.test(ok.stdout), ok.stdout);

  check('UI-WEB-103 the base stylesheet is not re-checked under the derived ID: no SCOPE finding', !lines(ok).some((l) => l.startsWith('SCOPE')), ok.stdout);
  const badBase = go(family({ 'src/ui/base/controls/input/design/input.css': { raw: '.input { margin: 0; }\n' } }));
  const scopeLines = lines(badBase).filter((l) => l.startsWith('SCOPE'));
  check('UI-WEB-103 a base stylesheet with a bad scope is reported under the base only, never under the derived ID', scopeLines.length > 0 && scopeLines.every((l) => l.startsWith('SCOPE src/ui/base/controls/input/design/input.css DS-INPUT:')), badBase.stdout);

  const up = go(family({ 'src/ui/base/controls/input/design/input.css': '.input { margin: 0; }\n.stepper { margin: 0; }\n' }));
  eq('UI-WEB-101 a base stylesheet styling a class of a derived element is a finding naming the stylesheet, selector, class and the derived owner', 'OWNERSHIP src/ui/base/controls/input/design/input.css DS-INPUT: selector ".stepper" uses class ".stepper" owned by DS-FIELD-NUMBER', ownership(up).join('\n'));

  const other = go(family({ 'src/ui/base/controls/other/design/other.css': '.other .input { margin: 0; }\n' }));
  check('UI-WEB-101 an unrelated element styling the base class is still a finding', ownership(other).some((l) => l.includes('src/ui/base/controls/other/design/other.css DS-OTHER:') && /class "\.input" owned by .*DS-INPUT/.test(l)), other.stdout);
  eq('UI-WEB-104 the owners list is every other element whose own samples carry the class, in byte order, joined by a comma and a space',
    'OWNERSHIP src/ui/base/controls/other/design/other.css DS-OTHER: selector ".other .input" uses class ".input" owned by DS-FIELD-NUMBER, DS-INPUT', ownership(other).join('\n'));
  check('UI-WEB-101 the derived element is no finding on the base chain class', !ownership(other).some((l) => l.includes('DS-FIELD-NUMBER:')), other.stdout);

  // UI-WEB-99: the base's classes come through the chain, not from the base's samples read as the derived element's.
  const own1 = go(family({ 'src/ui/base/controls/field-number/design/field-number.css': '.input-label { margin: 0; }\n' }));
  check('UI-WEB-101 a class only in the base sample, below its root, is a base-chain class and no finding', ownership(own1).length === 0, own1.stdout);
  const noOwn = go(family({ 'src/ui/base/controls/field-number/design/samples/default.html': '<div data-ds="DS-FIELD-NUMBER" class="ds-field-number">x</div>\n' }));
  check('UI-WEB-101 the classes of a derived element come from its own samples only: .stepper is owned by nobody then', ownership(noOwn).length === 0, noOwn.stdout);
  eq('UI-WEB-105 a cycle in extends ends the walk and the ownership check adds no finding for it', 0, own.check(family({
    'src/ui/base/controls/input/design/input.json': derivedSpec('DS-INPUT', 'input', 'DS-FIELD-NUMBER'),
  })).findings.filter((l) => l.startsWith('OWNERSHIP')).length);
  // UI-WEB-105: a base absent from the palette contributes nothing; no stylesheet counts as inherited, so the whole
  // resolved styles of the derived element are checked under its own ID, and the break is the linkage check's finding.
  const gone = family({
    'src/ui/base/controls/field-number/design/field-number.json': derivedSpec('DS-FIELD-NUMBER', 'field-number', 'DS-GONE'),
    'src/ui/base/controls/field-number/design/field-number.css': '.stepper { margin: 0; }\n.other { margin: 0; }\n',
  });
  const goneRun = own.check(gone);
  eq('UI-WEB-105 a base absent from the palette: the only ownership finding is the foreign class of the derived sheet, under its own ID',
    'OWNERSHIP src/ui/base/controls/field-number/design/field-number.css DS-FIELD-NUMBER: selector ".other" uses class ".other" owned by DS-OTHER', goneRun.findings.filter((l) => l.startsWith('OWNERSHIP')).join('\n'));
  // UI-WEB-112: the chain is walked as far as it resolves, so DS-INPUT is outside the chain of DS-FIELD-NUMBER; no SCOPE finding stands for the break.
  eq('UI-WEB-112 UI-WEB-105 a broken chain: the root class of DS-INPUT on the derived root is the one ROOTCLASS finding, and the break adds no SCOPE finding',
    'ROOTCLASS src/ui/base/controls/field-number/design/samples/default.html DS-FIELD-NUMBER: the root node carries the class ".ds-input", the root class of DS-INPUT (the third scope selector of src/ui/base/controls/input/design/input.css), but DS-INPUT is not in the base chain of DS-FIELD-NUMBER, so the styles of DS-INPUT would apply to DS-FIELD-NUMBER',
    goneRun.findings.filter((l) => !l.startsWith('OWNERSHIP')).join('\n'));
  eq('UI-WEB-105 the whole resolved styles of that element are checked under its own ID: six stylesheets', 6, goneRun.sheets);
}

// ---- UI-WEB-110..115: the root class and the third scope selector -------------------------------------------------------------
{
  const derivedSpec = (id, lower, base) => Object.assign(spec(id, lower), { extends: `${base}@1` });
  const IN = '[data-ds="DS-INPUT"], [data-ds^="DS-INPUT@"]';
  const T = '[data-ds].ds-input';
  const IN_CSS = 'src/ui/base/controls/input/design/input.css';
  const FN_CSS = 'src/ui/base/controls/field-number/design/field-number.css';
  const rootOf = (list, body) => ({ raw: `@scope (${list}) to ([data-ds]) { ${body || ':scope { margin: 0; }'} }\n` });
  const family = (files) => project(Object.assign({
    'src/ui/base/controls/input/design/input.json': spec('DS-INPUT', 'input'),
    'src/ui/base/controls/field-number/design/field-number.json': derivedSpec('DS-FIELD-NUMBER', 'field-number', 'DS-INPUT'),
    'src/ui/base/controls/other/design/other.json': spec('DS-OTHER', 'other'),
    'src/ui/base/controls/input/design/samples/default.html': '<div data-ds="DS-INPUT" class="ds-input input"><span class="input-label">x</span></div>\n',
    'src/ui/base/controls/field-number/design/samples/default.html': '<div data-ds="DS-FIELD-NUMBER" class="ds-input ds-field-number input stepper">x</div>\n',
    'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="other">x</div>\n',
    'src/ui/base/controls/input/design/input.css': '.input { margin: 0; }\n',
    'src/ui/base/controls/field-number/design/field-number.css': '.input { margin: 0; }\n.stepper { margin: 0; }\n',
    'src/ui/base/controls/other/design/other.css': '.other { margin: 0; }\n',
  }, files || {}));
  // A second and a third level under the family: DS-ALPHA extends DS-INPUT, DS-STEPPER extends DS-FIELD-NUMBER.
  const deeper = {
    'src/ui/base/controls/alpha/design/alpha.json': derivedSpec('DS-ALPHA', 'alpha', 'DS-INPUT'),
    'src/ui/base/controls/alpha/design/samples/default.html': '<div data-ds="DS-ALPHA" class="ds-input ds-alpha">x</div>\n',
    'src/ui/base/controls/alpha/design/alpha.css': { raw: scoped('DS-ALPHA', '.ds-alpha { margin: 0; }\n') },
    'src/ui/base/controls/stepper/design/stepper.json': derivedSpec('DS-STEPPER', 'stepper', 'DS-FIELD-NUMBER'),
    'src/ui/base/controls/stepper/design/samples/default.html': '<div data-ds="DS-STEPPER" class="ds-input ds-field-number ds-stepper">x</div>\n',
    'src/ui/base/controls/stepper/design/stepper.css': { raw: scoped('DS-STEPPER', '.ds-stepper { margin: 0; }\n') },
  };
  const FN_THIRD = { [FN_CSS]: { raw: scoped('DS-FIELD-NUMBER', '.input { margin: 0; }\n.stepper { margin: 0; }\n', 'ds-field-number') } };
  const scopeOnly = (r) => lines(r).filter((l) => l.startsWith('SCOPE'));
  const rootclass = (r) => lines(r).filter((l) => l.startsWith('ROOTCLASS'));
  const THIRD_FORM = /scope root .* is not .* with at most one third selector \[data-ds\]\.<root class>/;

  // UI-WEB-114, UI-WEB-83, UI-WEB-102: the third selector matches the derived root and is no finding.
  const ok = go(family());
  eq('UI-WEB-114 the pair plus the root class of the base, a derived root carrying it: exit 0', 0, ok.status);
  check('UI-WEB-114 UI-WEB-83 the family prints the OK line with no finding', /^ui-web-class-ownership: OK \(6 element stylesheets, 6 samples\)$/.test(ok.stdout.trim()), ok.stdout);
  eq('UI-WEB-114 no whitespace around the commas of the three selectors is the same root', 0, go(family({ [IN_CSS]: rootOf(`[data-ds="DS-INPUT"],[data-ds^="DS-INPUT@"],${T}`, '.input { margin: 0; }') })).status);
  eq('UI-WEB-114 spaces and newlines around the commas of the three selectors are the same root', 0, go(family({ [IN_CSS]: rootOf(`\n  [data-ds="DS-INPUT"] ,\n  [data-ds^="DS-INPUT@"]  ,\n  ${T}\n`, '.input { margin: 0; }') })).status);
  eq('UI-WEB-114 an element that nobody extends may carry the third selector', 0, go(family({ 'src/ui/base/controls/field-number/design/field-number.json': null, [IN_CSS]: rootOf(`${IN}, ${T}`, '.input { margin: 0; }') })).status);
  eq('UI-WEB-114 UI-WEB-111 an element that nobody extends may omit it (a two-selector root of such an element stays clean)', 0, go(family({ 'src/ui/base/controls/field-number/design/field-number.json': null, [IN_CSS]: rootOf(IN, '.input { margin: 0; }') })).status);
  eq('UI-WEB-114 a derived element may carry a third selector of its own', 0, go(family(FN_THIRD)).status);
  eq('UI-WEB-110 UI-WEB-114 the root class is any class every sample root carries: the second shared class names the root as well', 0, go(family({ [IN_CSS]: rootOf(`${IN}, [data-ds].input`, '.input { margin: 0; }') })).status);
  eq('UI-WEB-115 :scope, conditional at-rules and nesting inside the block with a third selector stay clean', 0, go(family({ [IN_CSS]: rootOf(`${IN}, ${T}`, ':scope { margin: 0; } @media (min-width: 40rem) { :scope { margin: 1px; } } @container (min-width: 1px) { .input { margin: 0; } } @supports (display: grid) { :scope { margin: 0; } } .input { & .input-label { margin: 0; } }') })).status);

  // UI-WEB-111: required when another element extends E directly.
  const noThird = go(family({ [IN_CSS]: rootOf(IN) }));
  eq('UI-WEB-111 a stylesheet without the third selector of an extended element: exit 1', 1, noThird.status);
  eq('UI-WEB-111 the finding names the stylesheet, the element and the derived element',
    `SCOPE ${IN_CSS} DS-INPUT: scope root has no third selector [data-ds].<root class>, so the styles of DS-INPUT do not reach DS-FIELD-NUMBER, which extends it: "@scope (${IN}) to ([data-ds])" (line 1)`, scopeOnly(noThird).join('\n'));
  const two = go(family(Object.assign({ [IN_CSS]: rootOf(IN) }, deeper)));
  check('UI-WEB-111 every element that extends it directly is named, in byte order, comma-separated', scopeOnly(two).some((l) => l.includes(' DS-INPUT: ') && l.includes('do not reach DS-ALPHA, DS-FIELD-NUMBER, which extend it')), two.stdout);
  check('UI-WEB-111 a derived element of a derived element (DS-STEPPER) is not named for the base: extends is direct', !scopeOnly(two).filter((l) => l.includes(' DS-INPUT: ')).some((l) => l.includes('DS-STEPPER')), two.stdout);
  const chain = go(family(Object.assign({}, deeper)));
  eq('UI-WEB-111 in a chain both levels need it: the middle element lacks it, and only DS-STEPPER is named', `SCOPE ${FN_CSS} DS-FIELD-NUMBER: scope root has no third selector [data-ds].<root class>, so the styles of DS-FIELD-NUMBER do not reach DS-STEPPER, which extends it: "@scope ([data-ds="DS-FIELD-NUMBER"], [data-ds^="DS-FIELD-NUMBER@"]) to ([data-ds])" (line 1)`, scopeOnly(chain).join('\n'));
  eq('UI-WEB-111 the chain with a third selector on every extended element is clean', 0, go(family(Object.assign({}, deeper, FN_THIRD))).status);
  const chainBase = go(family(Object.assign({ [IN_CSS]: rootOf(IN) }, deeper, FN_THIRD)));
  check('UI-WEB-111 the base lacking it while the middle has it: the finding is on the base only', scopeOnly(chainBase).length === 1 && scopeOnly(chainBase)[0].includes(` ${IN_CSS} DS-INPUT: `), chainBase.stdout);
  eq('UI-WEB-111 an extended element with a bad stylesheet root gets that one finding, not also the missing-third one', 1, scopeOnly(go(family({ [IN_CSS]: rootOf('[data-ds="DS-INPUT"]') }))).length);

  // UI-WEB-110: the root class is carried by the root node of every sample; UI-WEB-86 on a class that is not.
  const twoStates = (second) => ({
    'src/ui/base/controls/input/design/input.json': Object.assign(spec('DS-INPUT', 'input'), { states: [{ name: 'default', sample: 'src/ui/base/controls/input/design/samples/default.html' }, { name: 'error', sample: 'src/ui/base/controls/input/design/samples/error.html' }] }),
    'src/ui/base/controls/input/design/samples/error.html': second,
  });
  const NOT_CARRIED = (cls, id) => new RegExp(`the class "\\.${cls}" of the third scope selector is not carried by the root node of every sample of ${id}: `);
  const lacking = go(family(twoStates('<div data-ds="DS-INPUT" class="input">x</div>\n')));
  eq('UI-WEB-110 a class missing from the root of one of two samples: exit 1', 1, lacking.status);
  check('UI-WEB-110 UI-WEB-86 the finding names the class and the element', scopeOnly(lacking).length === 1 && NOT_CARRIED('ds-input', 'DS-INPUT').test(scopeOnly(lacking)[0]), lacking.stdout);
  eq('UI-WEB-110 a class carried by the root of both samples is the root class: exit 0', 0, go(family(twoStates('<div data-ds="DS-INPUT" class="input ds-input">x</div>\n'))).status);
  const below = go(family({ 'src/ui/base/controls/input/design/samples/default.html': '<div data-ds="DS-INPUT" class="input"><i class="ds-input"></i></div>\n' }));
  check('UI-WEB-110 a class on a node below the root is not a root class', scopeOnly(below).length === 1 && NOT_CARRIED('ds-input', 'DS-INPUT').test(scopeOnly(below)[0]), below.stdout);
  const nope = go(family({ [IN_CSS]: rootOf(`${IN}, [data-ds].nope`) }));
  check('UI-WEB-110 a class that no sample root carries', scopeOnly(nope).length === 1 && NOT_CARRIED('nope', 'DS-INPUT').test(scopeOnly(nope)[0]), nope.stdout);
  const noSample = go(family({ 'src/ui/base/controls/other/design/other.json': Object.assign(spec('DS-OTHER', 'other'), {}), 'src/ui/base/controls/other/design/samples/default.html': '<div class="other">x</div>\n', 'src/ui/base/controls/other/design/other.css': rootOf('[data-ds="DS-OTHER"], [data-ds^="DS-OTHER@"], [data-ds].other', '.other { margin: 0; }') }));
  check('UI-WEB-86 UI-WEB-110 an element whose sample has no root node of it cannot carry the third selector: the UI-WEB-86 finding, no other rule', scopeOnly(noSample).length === 1 && NOT_CARRIED('other', 'DS-OTHER').test(scopeOnly(noSample)[0]) && lines(noSample).length === 1, noSample.stdout);
  const bySample = go(family({ 'src/ui/base/controls/input/design/samples/default.html': '<div data-ds="DS-INPUT@2" class="ds-input input">x</div>\n' }));
  eq('UI-WEB-110 the root node tagged <ID>@<version> is the root of the element', 0, bySample.status);

  // UI-WEB-86: the forms of a third selector that are findings.
  const bad = {
    'the third selector first': `${T}, ${IN}`,
    'the third selector between the pair': `[data-ds="DS-INPUT"], ${T}, [data-ds^="DS-INPUT@"]`,
    'a fourth selector': `${IN}, ${T}, .input`,
    'two third selectors': `${IN}, ${T}, [data-ds].input`,
    'the pair and the third wrapped in :is()': `:is(${IN}, ${T})`,
    'the pair and the third wrapped in :where()': `:where(${IN}, ${T})`,
    'the third wrapped in :is()': `${IN}, :is(${T})`,
    'a class alone': `${IN}, .ds-input`,
    'a compound of two classes': `${IN}, [data-ds].ds-input.input`,
    'a pseudo-class after the class': `${IN}, [data-ds].ds-input:hover`,
    'a type selector in front of the class': `${IN}, div.ds-input`,
    'a descendant instead of a compound': `${IN}, [data-ds] .ds-input`,
    'no class': `${IN}, [data-ds]`,
    'an attribute instead of the class': `${IN}, [data-ds][class="ds-input"]`,
    'a class that starts with a digit': `${IN}, [data-ds].1x`,
    'a comment inside the third selector': `${IN}, [data-ds]/**/.ds-input`,
  };
  for (const [label, list] of Object.entries(bad)) {
    const r = go(family({ [IN_CSS]: rootOf(list) }));
    eq(`UI-WEB-86 UI-WEB-116 a third selector as ${label}: exit 1`, 1, r.status);
    check(`UI-WEB-86 UI-WEB-116 a third selector as ${label}: a SCOPE finding on the stylesheet`, scopeOnly(r).some((l) => l.startsWith(`SCOPE ${IN_CSS} DS-INPUT: `) && THIRD_FORM.test(l)), r.stdout);
  }
  // A class of another element: one finding, and not the ownership finding on the same text (UI-WEB-75 does not report the prelude).
  const foreign = go(family({ [IN_CSS]: rootOf(`${IN}, [data-ds].other`, '.input { margin: 0; }') }));
  eq('UI-WEB-86 UI-WEB-116 a third selector naming the class of another element: exactly one finding, the scope one', `SCOPE ${IN_CSS} DS-INPUT: the class ".other" of the third scope selector is not carried by the root node of every sample of DS-INPUT: "@scope (${IN}, [data-ds].other) to ([data-ds])" (line 1)`, lines(foreign).join('\n'));
  eq('UI-WEB-116 UI-WEB-110 a class not carried by every root of E gives the scope finding only, never also the ROOTCLASS one, even though DS-OTHER carries it on its root', 0, rootclass(foreign).length);
  // UI-WEB-110: a class on the root of every sample of E is its root class whichever other element carries or owns it.
  const belowOther = go(family({ 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="other"><i class="ds-input"></i></div>\n' }));
  eq('UI-WEB-110 a root class that another element owns below its root is still the root class: no finding at all', 'ui-web-class-ownership: OK (6 element stylesheets, 6 samples)', lines(belowOther).join('\n'));
  const belowDerived = go(family({ 'src/ui/base/controls/field-number/design/samples/default.html': '<div data-ds="DS-FIELD-NUMBER" class="ds-input ds-field-number input"><i class="input-below">x</i></div>\n', [IN_CSS]: rootOf(`${IN}, [data-ds].input`, '.input { margin: 0; }') }));
  eq('UI-WEB-110 UI-WEB-86 a root class that a derived element owns on its root and below it is the root class: no finding at all', 0, belowDerived.status);
  const asBase = go(family({ [FN_CSS]: { raw: scoped('DS-FIELD-NUMBER', '.input { margin: 0; }\n', 'ds-input') } }));
  check('UI-WEB-110 UI-WEB-112 a derived element naming the root class of its base as its own is a valid third selector: the one finding is the ROOTCLASS on DS-INPUT', rootclass(asBase).length === 1 && /ROOTCLASS \S+ DS-INPUT: .* class "\.ds-input", the root class of DS-FIELD-NUMBER/.test(rootclass(asBase)[0]) && scopeOnly(asBase).length === 0 && asBase.status === 1, asBase.stdout);
  const shared = go(family({ 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="other ds-input"></div>\n', [IN_CSS]: rootOf(`${IN}, ${T}`, '.input { margin: 0; }') }));
  eq('UI-WEB-110 UI-WEB-112 a root class that an unrelated element carries too: the one finding is the ROOTCLASS on that element, no scope finding', 'ROOTCLASS', lines(shared).map((l) => l.split(' ')[0]).join(','));
  const twoRoots = go(family({ 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="other ds-input"></div><div data-ds="DS-OTHER" class="other ds-input"></div>\n' }));
  eq('UI-WEB-112 two roots of one element in one sample with the same class: one ROOTCLASS line', 1, rootclass(twoRoots).length);
  eq('UI-WEB-113 the third selector present with a limit other than to ([data-ds]) is the limit finding only', 1, scopeOnly(go(family({ [IN_CSS]: { raw: `@scope (${IN}, ${T}) to (.x) { :scope { margin: 0; } }\n` } }))).length);
  const outsideRule = go(family({ [IN_CSS]: { raw: `@scope (${IN}, ${T}) to ([data-ds]) { :scope { margin: 0; } }\n.input { margin: 0; }\n` } }));
  check('UI-WEB-113 a style rule outside a block with a third selector is a finding naming the rule and the line', scopeOnly(outsideRule).length === 1 && /style rule outside the @scope block: "\.input" \(line 2\)$/.test(scopeOnly(outsideRule)[0]), outsideRule.stdout);
  eq('UI-WEB-113 the ownership finding still applies to a selector inside a block with a third selector', `OWNERSHIP ${IN_CSS} DS-INPUT: selector ".input .other" uses class ".other" owned by DS-OTHER`, ownership(go(family({ [IN_CSS]: '.input .other { margin: 0; }\n' }))).join('\n'));

  // UI-WEB-112: a sample root that carries the root class of an element outside its base chain.
  const misuse = go(family({ 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="ds-input other">x</div>\n' }));
  eq('UI-WEB-112 a root carrying the root class of an unrelated element: exit 1', 1, misuse.status);
  eq('UI-WEB-112 the finding names the sample, the element, the class and the other element and its stylesheet',
    `ROOTCLASS src/ui/base/controls/other/design/samples/default.html DS-OTHER: the root node carries the class ".ds-input", the root class of DS-INPUT (the third scope selector of ${IN_CSS}), but DS-INPUT is not in the base chain of DS-OTHER, so the styles of DS-INPUT would apply to DS-OTHER`, rootclass(misuse).join('\n'));
  eq('UI-WEB-112 a root tagged <ID>@<version> is a sample root as well', 1, rootclass(go(family({ 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER@2" class="ds-input other">x</div>\n' }))).length);
  const twoSamples = go(family({
    'src/ui/base/controls/other/design/other.json': Object.assign(spec('DS-OTHER', 'other'), { states: [{ name: 'default', sample: 'src/ui/base/controls/other/design/samples/default.html' }, { name: 'busy', sample: 'src/ui/base/controls/other/design/samples/busy.html' }] }),
    'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="ds-input other">x</div>\n',
    'src/ui/base/controls/other/design/samples/busy.html': '<div data-ds="DS-OTHER" class="other ds-input">x</div>\n',
  }));
  eq('UI-WEB-112 every sample of the element is checked: one finding per sample', 'src/ui/base/controls/other/design/samples/busy.html,src/ui/base/controls/other/design/samples/default.html', rootclass(twoSamples).map((l) => l.split(' ')[1]).sort().join(','));
  eq('UI-WEB-112 the class on a node below the root is no ROOTCLASS finding', 0, rootclass(go(family({ 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="other"><i class="ds-input"></i></div>\n' }))).length);
  eq('UI-WEB-112 the root of the other element nested in a sample is not a sample root of this element', 0, go(family({ 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="other"><div data-ds="DS-INPUT" class="ds-input"></div></div>\n' })).status);
  eq('UI-WEB-112 the root class of an element in the base chain on the root of the derived element is no finding (three levels)', 0, go(family(Object.assign({}, deeper, FN_THIRD))).status);
  const sibling = go(family(Object.assign({}, deeper, FN_THIRD, { 'src/ui/base/controls/alpha/design/samples/default.html': '<div data-ds="DS-ALPHA" class="ds-input ds-alpha ds-field-number">x</div>\n' })));
  eq('UI-WEB-112 a sibling carrying the root class of another derived element: that element is outside its chain', 'ROOTCLASS src/ui/base/controls/alpha/design/samples/default.html DS-ALPHA: the root node carries the class ".ds-field-number", the root class of DS-FIELD-NUMBER (the third scope selector of src/ui/base/controls/field-number/design/field-number.css), but DS-FIELD-NUMBER is not in the base chain of DS-ALPHA, so the styles of DS-FIELD-NUMBER would apply to DS-ALPHA', rootclass(sibling).join('\n'));
  eq('UI-WEB-112 an element with no third selector names no root class: the class on another root is no finding', 0, go(family({ 'src/ui/base/controls/field-number/design/field-number.json': null, [IN_CSS]: rootOf(IN, '.input { margin: 0; }'), 'src/ui/base/controls/other/design/samples/default.html': '<div data-ds="DS-OTHER" class="ds-input other">x</div>\n' })).status);
  eq('UI-WEB-112 a third selector that is no root class of its element names no root class either: only the scope finding', 0, rootclass(go(family({ [IN_CSS]: rootOf(`${IN}, [data-ds].other`, '.input { margin: 0; }') }))).length);
}

// ---- UI-WEB-121: blocks are elements of the check, screens and layouts are not ---------------------------------------------------
{
  const BLOCK = 'src/ui/blocks/forms/card';
  const SCREEN = 'src/features/shop/screens/home';
  const LAYOUT = 'src/app/layouts/shell';
  // The block DS-CARD holds a chip: its sample carries a `data-ds` root of its own and the root of the chip.
  const blockFiles = (css) => ({
    [`${BLOCK}/design/card.json`]: { level: 'block', id: 'DS-CARD', version: 1, builtFrom: ['DS-CHIP'], sizes: [], variants: [], states: [{ name: 'default', sample: `${BLOCK}/design/samples/default.html` }], events: [], textSlots: [], styles: [`${BLOCK}/design/card.css`] },
    [`${BLOCK}/design/samples/default.html`]: '<!doctype html><div data-ds="DS-CARD" class="card"><span data-ds="DS-CHIP" class="chip">x</span></div>\n',
    [`${BLOCK}/design/card.css`]: raw(css),
  });
  const scopedCard = (css) => scoped('DS-CARD', css);
  const ok = go(project(blockFiles(scopedCard('.card { margin: 0; }\n'))));
  eq('UI-WEB-121 a block with a scoped stylesheet is clean: exit 0', 0, ok.status);
  check('UI-WEB-121 the block is counted as an element stylesheet and its sample as a sample', /^ui-web-class-ownership: OK \(4 element stylesheets, 4 samples\)$/.test(ok.stdout.trim()), ok.stdout);
  const cross = go(project(blockFiles(scopedCard('.card { margin: 0; }\n.card .chip { margin: 0; }\n'))));
  eq('UI-WEB-121 UI-WEB-75 a block stylesheet that uses a class of another element is a finding: exit 1', 1, cross.status);
  eq('UI-WEB-121 UI-WEB-75 the finding names the stylesheet of the block, the selector, the class and the owner', [`OWNERSHIP ${BLOCK}/design/card.css DS-CARD: selector ".card .chip" uses class ".chip" owned by DS-CHIP`].join('\n'), ownership(cross).join('\n'));
  // a stylesheet with no @scope block is a finding of the scope rule for a block too (UI-WEB-83, UI-WEB-85)
  const noScope = go(project(blockFiles('.card { margin: 0; }\n')));
  eq('UI-WEB-121 UI-WEB-83 a block stylesheet with no @scope block is a finding: exit 1', 1, noScope.status);
  check('UI-WEB-121 UI-WEB-85 the finding names the stylesheet of the block', lines(noScope).some((l) => l.includes(`${BLOCK}/design/card.css`) && l.includes('no top-level @scope block')), noScope.stdout);
  // a screen and a layout have no owner and no scope block is required of them: their stylesheets are not checked
  const sheets = {
    [`${SCREEN}/design/home.json`]: { level: 'screen', route: '/', layout: 'shell', builtFrom: ['DS-CHIP'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] },
    [`${SCREEN}/design/samples/default.html`]: '<div class="home"><span data-ds="DS-CHIP" class="chip">x</span></div>\n',
    [`${SCREEN}/design/home.css`]: raw('.home .chip { display: grid; }\n.home .tab { display: flex; }\n'),
    [`${LAYOUT}/design/shell.json`]: { level: 'layout', slots: [{ name: 'main', blocks: [] }], states: [{ name: 'default', sample: `${LAYOUT}/design/samples/default.html` }] },
    [`${LAYOUT}/design/samples/default.html`]: '<div class="shell"></div>\n',
    [`${LAYOUT}/design/shell.css`]: raw('.shell .chip { display: grid; }\n'),
  };
  const noOwner = go(project(sheets));
  eq('UI-WEB-121 a screen and a layout stylesheet that name the classes of elements and carry no @scope block are no finding: exit 0', 0, noOwner.status);
  check('UI-WEB-121 the screen and the layout are neither element stylesheets nor samples of the count', /^ui-web-class-ownership: OK \(3 element stylesheets, 3 samples\)$/.test(noOwner.stdout.trim()), noOwner.stdout);
}

// ---- UI-WEB-119, UI-ENT-6: a directory of the old layout is exit 2 with the message of the discovery -----------------------------
for (const old of ['design/palette', 'design/samples', 'design/style/screens', 'src/features/shop/pages', 'src/features/shop/components', 'src/ui/kit']) {
  const root = project();
  fs.mkdirSync(path.join(root, ...old.split('/')), { recursive: true });
  const r = go(root);
  eq(`UI-WEB-119 the old-layout directory ${old} ends the check with exit 2`, 2, r.status);
  eq(`UI-WEB-119 ${old} prints no finding and no OK line on stdout`, '', r.stdout);
  check(`UI-WEB-119 the message is the one of the discovery and names ${old}`, r.stderr.includes('the old UI layout is not supported') && r.stderr.includes(old) && r.stderr.includes('Migrating from the old layout'), r.stderr);
  const viaRunner = run(RUNNER, ['--root', root, 'globs']);
  eq(`UI-WEB-119 the runner ends with exit 2 for ${old} as well`, 2, viaRunner.status);
}

// ---- UI-WEB-82: the rule text states the scope rule, the browser floor and what the check does not catch ----------------------
{
  const style = fs.readFileSync(path.join(repo, 'stack', 'ui-web', 'style.md'), 'utf8').split('\n');
  // The rule is one bullet: its first line, then its indented continuation (the example) up to the next bullet.
  const from = style.findIndex((l) => l.includes('it never reaches into the markup of another element'));
  let to = style.findIndex((l, k) => k > from && /^\* /.test(l));
  if (to < 0) to = style.length;
  const bullet = from < 0 ? '' : style.slice(from, to).join('\n');
  check('UI-WEB-82 the rule bullet is found', from >= 0, 'no bullet');
  check('UI-WEB-82 the rule bullet names the class-ownership check as its enforcement', /class-ownership check enforces this/.test(bullet), bullet.slice(0, 120));
  check('UI-WEB-82 UI-WEB-83 it states the scope rule: one top-level @scope block with the pair root and the limit', /@scope \(\[data-ds="<ID>"\], \[data-ds\^="<ID>@"\]\) to \(\[data-ds\]\)/.test(bullet));
  check('UI-WEB-82 UI-WEB-83 it keeps the two-selector example of DS-CHIP with :scope inside a css block', /```css\n\s*@scope \(\[data-ds="DS-CHIP"\], \[data-ds\^="DS-CHIP@"\]\) to \(\[data-ds\]\) \{\n\s*:scope \{/.test(bullet));
  check('UI-WEB-82 UI-WEB-83 UI-WEB-116 it lists a fourth selector and a third selector that comes first among the faulty ones', /a third selector that comes first or between the pair, a fourth selector/.test(bullet));
  check('UI-WEB-82 UI-WEB-83 it gives a short example with :scope inside a css block, the three-selector root of DS-INPUT',/```css\n\s*@scope \(\[data-ds="DS-INPUT"\], \[data-ds\^="DS-INPUT@"\], \[data-ds\]\.ds-input\) to \(\[data-ds\]\) \{\n\s*:scope \{/.test(bullet));
  check('UI-WEB-82 UI-WEB-84 it says what may stand outside the block', /@keyframes/.test(bullet) && /@font-face/.test(bullet) && /@property/.test(bullet));
  check('UI-WEB-82 UI-WEB-88 it states the browser floor and what a browser without @scope does', /Chrome 118/.test(bullet) && /Safari 17\.4/.test(bullet) && /Firefox 146/.test(bullet) && /drops the styles of an element entirely/.test(bullet));
  check('UI-WEB-82 UI-WEB-81 it states what the check does not catch: a styles pointer that is not a .css file and the global names', /does not catch a `styles` pointer that is not a `\.css` file/.test(bullet) && /stay global by nature/.test(bullet));
  check('UI-WEB-82 UI-WEB-81 it no longer claims the check misses a selector by tag or a class in no sample', !/instead of a class, a class that appears in no sample/.test(bullet));
  check('UI-WEB-82 it says the screenshot comparison stays as the net', /screenshot comparison stays as the net/.test(bullet));
  check('UI-WEB-82 it says where the check runs: the stylelint job', /`ui-web-stylelint` job/.test(bullet));
}

finish('the class-ownership check of stack/ui-web');
