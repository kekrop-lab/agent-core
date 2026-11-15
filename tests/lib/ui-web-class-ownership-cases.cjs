// tests/lib/ui-web-class-ownership-cases.cjs — the cases of tests/ui-web-class-ownership.test.sh (facts
// UI-WEB-74..82): the class-ownership check of stack/ui-web. Node core only; the check parses the CSS and the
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

const spec = (id, lower, extraStyles) => ({
  id, version: 1, sizes: [], variants: [],
  states: [{ name: 'default', sample: `design/samples/${lower}-default.html` }],
  events: [], textSlots: [], styles: [`design/style/elements/${lower}.css`].concat(extraStyles || []),
});

// A project of three elements. `files` overrides or adds files (path -> text, or null to delete).
function project(files) {
  const root = tmp('ui-web-class-ownership');
  const base = {
    'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block'),
    'design/palette/DS-CHIP.json': spec('DS-CHIP', 'chip'),
    'design/palette/DS-TAB.json': spec('DS-TAB', 'tab'),
    'design/samples/sheet-block-default.html': '<!doctype html><div data-ds="DS-SHEET-BLOCK" class="sheet-block is-active"><p class="sheet-block-title">T</p></div>\n',
    'design/samples/chip-default.html': '<!doctype html><span data-ds="DS-CHIP@1" class="chip is-active">x</span>\n',
    'design/samples/tab-default.html': '<!doctype html><button data-ds="DS-TAB" class="tab is-active">x</button>\n',
    'design/style/elements/sheet-block.css': '.sheet-block { margin: 0; }\n.sheet-block-title { margin: 0; }\n.sheet-block.is-active { margin: 0; }\n',
    'design/style/elements/chip.css': '.chip { margin: 0; }\n.chip.is-active { margin: 0; }\n',
    'design/style/elements/tab.css': '.tab { margin: 0; }\n',
  };
  for (const [rel, text] of Object.entries(Object.assign(base, files || {}))) {
    if (text !== null) put(root, rel, text);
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

  const bad = go(project({ 'design/style/elements/sheet-block.css': '.sheet-block { margin: 0; }\n.sheet-block .chip { margin: 0; }\n' }));
  eq('UI-WEB-75 a class owned by another element exits 1', 1, bad.status);
  eq('UI-WEB-75 the finding names the stylesheet, the element, the selector, the class and the owner',
    'OWNERSHIP design/style/elements/sheet-block.css DS-SHEET-BLOCK: selector ".sheet-block .chip" uses class ".chip" owned by DS-CHIP', lines(bad).join('\n'));
  eq('UI-WEB-75 the same finding comes from the module', 1, own.check(project({ 'design/style/elements/sheet-block.css': '.a .chip {}' })).findings.length);

  const list = go(project({ 'design/style/elements/sheet-block.css': '.sheet-block .chip, .tab > .x, .sheet-block .tab { margin: 0; }\n' }));
  eq('UI-WEB-75 a selector list is judged selector by selector, one finding per selector and class', 3, ownership(list).length);
  check('UI-WEB-75 the finding names the one selector of the list, not the whole list', ownership(list).every((l) => !l.includes(',  ') && !l.includes('.chip, ')), list.stdout);
}

// ---- UI-WEB-76: a class owned by both, and a class owned by no element ---------------------------------------
{
  const shared = go(project({ 'design/style/elements/chip.css': '.chip.is-active { margin: 0; }\n.is-active .chip { margin: 0; }\n' }));
  eq('UI-WEB-76 a state class owned by both elements is not a finding', 0, shared.status);
  const nobody = go(project({ 'design/style/elements/chip.css': '.chip .nobody-owns-this { margin: 0; }\n' }));
  eq('UI-WEB-76 a class owned by no element is not a finding of this check', 0, nobody.status);
  const both = go(project({ 'design/style/elements/chip.css': '.chip .tab { margin: 0; }\n', 'design/samples/chip-default.html': '<span data-ds="DS-CHIP" class="chip tab">x</span>\n' }));
  eq('UI-WEB-76 a class both elements carry in their samples is owned by both', 0, both.status);
}

// ---- UI-WEB-74: a class under a nested data-ds root belongs to the inner element ----------------------------------------
{
  const nested = project({
    'design/samples/sheet-block-default.html': '<div data-ds="DS-SHEET-BLOCK" class="sheet-block"><div class="body"><span data-ds="DS-CHIP@1" class="chip chip-inner"><i class="deep"></i></span></div></div>\n',
    'design/style/elements/sheet-block.css': '.sheet-block .body { margin: 0; }\n.sheet-block .chip { margin: 0; }\n.sheet-block .deep { margin: 0; }\n.sheet-block .chip-inner { margin: 0; }\n',
    'design/style/elements/chip.css': '.chip .chip-inner { margin: 0; }\n.chip .body { margin: 0; }\n',
    'design/samples/chip-default.html': '<span data-ds="DS-CHIP" class="chip">x</span>\n',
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
  const bare = go(project({ 'design/samples/chip-default.html': '<div data-ds="DS-CHIP" class="chip is-active">a < b, <3 <i class="x"></i></div>\n', 'design/style/elements/tab.css': '.tab .x { margin: 0; }\n' }));
  eq('UI-WEB-74 a bare "<" in text is no tag: the inner class is owned by DS-CHIP and the sample is not UNPARSEABLE', 'OWNERSHIP design/style/elements/tab.css DS-TAB: selector ".tab .x" uses class ".x" owned by DS-CHIP', lines(bare).join('\n'));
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
  const form = (css) => go(project({ 'design/style/elements/sheet-block.css': css }));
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
    ['@scope', '@scope (.sheet-block) to (.chip) { p { margin: 0; } }'],
    ['an escaped class name', '.sheet-block .\\63 hip { margin: 0; }'],
    ['after a declaration without a semicolon', '.sheet-block { margin: 0 } .chip { margin: 0 }'],
  ];
  for (const [label, css] of cases) {
    const r = form(css);
    check(`UI-WEB-77 a class of DS-CHIP inside ${label} is a finding`, r.status === 1 && ownership(r).length === 1 && ownership(r)[0].includes('owned by DS-CHIP'), r.stdout + r.stderr);
  }
  eq('UI-WEB-77 the declaration before a rule without a semicolon does not leak into its selector: the exact finding line',
    'OWNERSHIP design/style/elements/sheet-block.css DS-SHEET-BLOCK: selector ".chip" uses class ".chip" owned by DS-CHIP',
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
  eq('UI-WEB-77 a rule after an unquoted url with "/*" is still read', 'OWNERSHIP design/style/elements/sheet-block.css DS-SHEET-BLOCK: selector ".chip" uses class ".chip" owned by DS-CHIP',
    lines(form('.sheet-block { background: url(//x/*.png) } .chip { margin: 0 }')).join('\n'));
  check('UI-WEB-80 an unquoted url that is not closed is UNPARSEABLE', /^UNPARSEABLE design\/style\/elements\/sheet-block\.css: .*url/m.test(form('.sheet-block { background: url(//x/*.png; }').stdout));
}

// ---- UI-WEB-78: global stylesheets and generated copies are not checked ----------------------------------------------------------
{
  const cross = '.sheet-block .chip { margin: 0; }\n';
  const named = { 'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/base.css']), 'design/style/base.css': cross };
  eq('UI-WEB-78 a stylesheet that nobody names is not read', 0, go(project({ 'design/style/base.css': cross })).status);
  eq('UI-WEB-78 with no global list the same stylesheet, named by an element, is checked', 1, go(project(named)).status);
  eq('UI-WEB-78 a stylesheet under globalBase is not checked', 0, go(project(Object.assign({ '.claude/ui-affected.json': { globalBase: ['design/style/base.css'] } }, named))).status);
  eq('UI-WEB-78 a directory entry of globalBase covers the stylesheets under it', 0, go(project(Object.assign({ '.claude/ui-affected.json': { globalBase: ['design/global'] } }, {
    'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/global/base.css']), 'design/global/base.css': cross,
  }))).status);
  eq('UI-WEB-78 a stylesheet of the tokens list is not checked', 0, go(project(Object.assign({ '.claude/ui-affected.json': { tokens: ['design/style/base.css'] } }, named))).status);
  eq('UI-WEB-78 tokens.css of the style directory is not checked', 0, go(project({ 'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/tokens.css']), 'design/style/tokens.css': cross })).status);
  eq('UI-WEB-78 tokens.css of a moved style directory is not checked', 0, go(project({
    '.claude/ui-web.json': { style: 'assets/css' }, 'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['assets/css/tokens.css']), 'assets/css/tokens.css': cross,
  })).status);
  const copy = go(project({ 'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/elements/sheet-block.inline.css']), 'design/style/elements/sheet-block.inline.css': cross }));
  eq('UI-WEB-78 a generated *.inline.css copy is not checked', 0, copy.status);
  const nonCss = go(project({ 'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/x.styles.ts']), 'design/style/x.styles.ts': 'export const a = `.chip {`;\n' }));
  eq('UI-WEB-78 a styles pointer that is not a .css file is left to the platform layer', 0, nonCss.status);
}

// ---- UI-WEB-80: failures name the file, config errors exit 2 --------------------------------------------------------------------------
{
  const broken = (css) => go(project({ 'design/style/elements/sheet-block.css': css }));
  for (const [label, css] of [['a block that is not closed', '.sheet-block { margin: 0;\n'], ['a stray closing brace', '.sheet-block { margin: 0; } }\n'], ['a comment that is not closed', '.sheet-block { margin: 0; } /* x\n'], ['a string that is not closed', '.sheet-block { content: "x; }\n'], ['a parenthesis that is not closed', '.sheet-block:is(.a { margin: 0; }\n']]) {
    const r = broken(css);
    eq(`UI-WEB-80 an unparseable stylesheet (${label}) exits 1`, 1, r.status);
    check(`UI-WEB-80 the finding names the stylesheet (${label})`, /^UNPARSEABLE design\/style\/elements\/sheet-block\.css: /m.test(r.stdout), r.stdout);
  }
  const sample = go(project({ 'design/samples/chip-default.html': '<span data-ds="DS-CHIP" class="chip>x</span>\n' }));
  eq('UI-WEB-80 an unparseable sample exits 1', 1, sample.status);
  check('UI-WEB-80 the finding names the sample', /^UNPARSEABLE design\/samples\/chip-default\.html: /m.test(sample.stdout), sample.stdout);
  for (const [label, html] of [['a comment that is not closed', '<div data-ds="DS-CHIP"><!-- x'], ['a tag that is not closed', '<div data-ds="DS-CHIP"'], ['a script that is not closed', '<div data-ds="DS-CHIP"><script>1']]) {
    eq(`UI-WEB-80 an unparseable sample (${label}) exits 1`, 1, go(project({ 'design/samples/chip-default.html': html })).status);
  }

  const missingSample = go(project({ 'design/samples/chip-default.html': null }));
  eq('UI-WEB-80 a sample pointer to a missing file exits 1', 1, missingSample.status);
  check('UI-WEB-80 the finding names the spec and the missing sample', /^MALFORMED design\/palette\/DS-CHIP\.json: .*design\/samples\/chip-default\.html.*names no existing file/m.test(missingSample.stdout), missingSample.stdout);
  const missingStyle = go(project({ 'design/style/elements/tab.css': null }));
  eq('UI-WEB-80 a styles pointer to a missing file exits 1', 1, missingStyle.status);
  check('UI-WEB-80 the finding names the spec and the missing stylesheet', /^MALFORMED design\/palette\/DS-TAB\.json: .*design\/style\/elements\/tab\.css.*names no existing file/m.test(missingStyle.stdout), missingStyle.stdout);

  const unknown = go(project({ '.claude/ui-web.json': { bogus: 1 } }));
  eq('UI-WEB-80 an unknown key of the web config exits 2', 2, unknown.status);
  check('UI-WEB-80 the config error names the key', unknown.stderr.includes('"bogus"') && unknown.stdout === '', unknown.stderr);
  eq('UI-WEB-80 an unreadable ui-affected.json exits 2', 2, go(project({ '.claude/ui-affected.json': '{ nope' })).status);
  eq('UI-WEB-80 an unknown key of ui-affected.json exits 2', 2, go(project({ '.claude/ui-affected.json': { globalBase: [], what: [] } })).status);
  eq('UI-WEB-80 an unreadable linkage config exits 2', 2, go(project({ '.claude/ui-linkage.json': '{ nope' })).status);
  eq('UI-WEB-80 an unknown argument exits 2', 2, run(SCRIPT, ['--root', project(), 'extra']).status);
  eq('UI-WEB-80 a root that is not a directory exits 2', 2, run(SCRIPT, ['--root', path.join(project(), 'nope')]).status);
}

// ---- UI-WEB-81: what the check does not catch ----------------------------------------------------------------------------------------------
{
  const r = go(project({ 'design/style/elements/sheet-block.css': '.sheet-block span { margin: 0; }\n.sheet-block [data-ds="DS-CHIP"] { margin: 0; }\n.sheet-block .never-in-a-sample { margin: 0; }\n' }));
  eq('UI-WEB-81 a selector by tag name or attribute, and a class that appears in no sample, pass', 0, r.status);
  const scss = go(project({ 'design/palette/DS-SHEET-BLOCK.json': spec('DS-SHEET-BLOCK', 'sheet-block', ['design/style/x.scss']), 'design/style/x.scss': '.sheet-block { .chip { margin: 0; } }\n' }));
  eq('UI-WEB-81 a styles pointer that is not a .css file is not read: its cross-element class passes', 0, scss.status);
}

// ---- the run through ui-web-stylelint.cjs (the job's one command) ----------------------------------------------------------------------
{
  const withFake = (files, exit) => {
    const root = project(files);
    put(root, 'node_modules/stylelint/package.json', '{"name":"stylelint","version":"0.0.0","bin":{"stylelint":"bin/fake.js"}}');
    put(root, 'node_modules/stylelint/bin/fake.js', `process.stdout.write('FAKE-STYLELINT\\n'); process.exit(${exit});\n`);
    return root;
  };
  const cross = { 'design/style/elements/sheet-block.css': '.sheet-block .chip { margin: 0; }\n' };
  const clean = run(RUNNER, ['--root', withFake({}, 0)]);
  eq('UI-WEB-75 the job command exits 0 when stylelint and the ownership check are clean', 0, clean.status);
  check('UI-WEB-75 the job command prints the ownership OK line', clean.stdout.includes('ui-web-class-ownership: OK'), clean.stdout);
  const own1 = run(RUNNER, ['--root', withFake(cross, 0)]);
  eq('UI-WEB-75 the job command exits 1 on an ownership finding with a clean stylelint', 1, own1.status);
  check('UI-WEB-75 the job command prints the finding', own1.stdout.includes('OWNERSHIP design/style/elements/sheet-block.css'), own1.stdout);
  const both = run(RUNNER, ['--root', withFake(cross, 2)]);
  eq('UI-WEB-75 a stylelint failure and an ownership finding together exit 1', 1, both.status);
  check('UI-WEB-75 both reports appear in one run', both.stdout.includes('FAKE-STYLELINT') && both.stdout.includes('OWNERSHIP'), both.stdout);
  eq('UI-WEB-75 a stylelint failure alone still exits 1', 1, run(RUNNER, ['--root', withFake({}, 2)]).status);
  eq('UI-WEB-80 a config error of the ownership check exits 2 through the job command', 2, run(RUNNER, ['--root', withFake({ '.claude/ui-affected.json': { what: [] } }, 0)]).status);
}

// ---- UI-WEB-82: the rule text names the check and what it does not catch -------------------------------------------------------
{
  const style = fs.readFileSync(path.join(repo, 'stack', 'ui-web', 'style.md'), 'utf8');
  const bullet = style.split('\n').find((l) => l.includes('it never reaches into the markup of another element')) || '';
  check('UI-WEB-82 the rule 3 bullet names the class-ownership check as its enforcement', /class-ownership check enforces this/.test(bullet), bullet.slice(0, 120));
  check('UI-WEB-82 it states the three things the check does not catch', /does not catch a selector by tag name or attribute instead of a class, a class that appears in no sample, nor a `styles` pointer that is not a `\.css` file/.test(bullet));
  check('UI-WEB-82 it says the screenshot comparison stays as the second net', /screenshot comparison stays as the second net/.test(bullet));
  check('UI-WEB-82 it says where the check runs: the stylelint job', /`ui-web-stylelint` job/.test(bullet));
}

finish('the class-ownership check of stack/ui-web');
