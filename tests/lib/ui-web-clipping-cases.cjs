// tests/lib/ui-web-clipping-cases.cjs — the cases of tests/ui-web-class-ownership.test.sh for the clipping rule of the class-ownership check
// (stack/ui-web/tooling/ui-web-class-ownership.cjs; facts UI-WEB-558 to UI-WEB-563): a rule of an element stylesheet that cuts text with
// `text-overflow` or a line clamp is a finding unless the passport lists its selector in `clipped`, and an entry that names no clipping rule
// is a finding. The passport key itself (UI-PAL-28 to UI-PAL-30) is in tests/lib/ui-entities-cases.cjs, and the readers that ignore it are in
// tests/lib/ui-clipped-ignored-cases.cjs. Every project here is two or three elements in neutral names built in a scratch directory. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');
const { normaliseSelector } = require('../../stack/ui/tooling/ui-entities.cjs');

const repo = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs');
const own = require(SCRIPT);

const DIR = (lower) => `src/ui/base/controls/${lower}/design`;
const CHIP_CSS = `${DIR('chip')}/chip.css`;
const CHIP_JSON = `${DIR('chip')}/chip.json`;
const WIDE_CSS = `${DIR('wide')}/wide.css`;
const WIDE_JSON = `${DIR('wide')}/wide.json`;
const TAB_CSS = `${DIR('tab')}/tab.css`;
const TAB_JSON = `${DIR('tab')}/tab.json`;

// The one scope block every element stylesheet lives in; `third` is the root class that a derived element reaches the base through.
const scoped = (id, css, third) => `@scope ([data-ds="${id}"], [data-ds^="${id}@"]${third ? `, [data-ds].${third}` : ''}) to ([data-ds]) {\n${css}${css.endsWith('\n') ? '' : '\n'}}\n`;
const passport = (id, lower, over) => ({
  level: 'base', id, version: 1, sizes: [], variants: [],
  states: [{ name: 'default', sample: `${DIR(lower)}/samples/default.html` }],
  events: [], textSlots: [], styles: [`${DIR(lower)}/${lower}.css`], ...over,
});

// A project of DS-CHIP (extended by DS-WIDE) and DS-TAB. `css` maps a stylesheet path to the rules inside its scope block (or { raw }), `pass` maps a
// passport path to the keys that replace or add keys of it (undefined drops one), and `files` adds or replaces any file (null deletes it).
function project({ css = {}, pass = {}, files = {} } = {}) {
  const root = tmp('ui-web-clipping');
  const sheets = { [CHIP_CSS]: '.chip { margin: 0; }\n', [WIDE_CSS]: '.wide { margin: 0; }\n', [TAB_CSS]: '.tab { margin: 0; }\n', ...css };
  const third = { [CHIP_CSS]: 'chip' };
  const ids = { [CHIP_CSS]: 'DS-CHIP', [WIDE_CSS]: 'DS-WIDE', [TAB_CSS]: 'DS-TAB' };
  const docs = {
    [CHIP_JSON]: passport('DS-CHIP', 'chip'),
    [WIDE_JSON]: passport('DS-WIDE', 'wide', { extends: 'DS-CHIP@1' }),
    [TAB_JSON]: passport('DS-TAB', 'tab'),
  };
  for (const [p, over] of Object.entries(pass)) {
    for (const [k, v] of Object.entries(over)) { if (v === undefined) delete docs[p][k]; else docs[p][k] = v; }
  }
  for (const [p, d] of Object.entries(docs)) put(root, p, d);
  put(root, `${DIR('chip')}/samples/default.html`, '<span data-ds="DS-CHIP" class="chip">x</span>\n');
  put(root, `${DIR('wide')}/samples/default.html`, '<span data-ds="DS-WIDE" class="chip wide">x</span>\n');
  put(root, `${DIR('tab')}/samples/default.html`, '<button data-ds="DS-TAB" class="tab">x</button>\n');
  for (const [p, text] of Object.entries(sheets)) put(root, p, typeof text === 'object' ? text.raw : scoped(ids[p] || 'DS-X', text, third[p]));
  for (const [p, text] of Object.entries(files)) { if (text !== null) put(root, p, typeof text === 'object' ? text.raw : text); }
  return root;
}
const go = (root) => run(SCRIPT, ['--root', root]);
const lines = (r) => r.stdout.trim().split('\n').filter((l) => l !== '');
const clipping = (r) => lines(r).filter((l) => l.startsWith('CLIPPING '));
const clipped = (r) => lines(r).filter((l) => l.startsWith('CLIPPED '));
const fin = (sheet, id, selector, props) => `CLIPPING ${sheet} ${id}: selector "${selector}" clips text with ${props}; let the text wrap or declare the place in clipped`;
const stale = (spec, id, selector) => `CLIPPED ${spec} ${id}: selector "${selector}" names no clipping rule in a stylesheet of ${id}; remove the entry`;
const entry = (selector, reason = 'the full text is in the title') => ({ selector, reason });
// The finding lines of the clipping rule for one chip stylesheet text.
const ofChip = (cssText, clippedList) => lines(go(project({ css: { [CHIP_CSS]: cssText }, pass: clippedList === undefined ? {} : { [CHIP_JSON]: { clipped: clippedList } } }))).filter((l) => /^CLIPP(ING|ED) /.test(l));

// ---- UI-WEB-558: an undeclared clipping rule is a finding that names the stylesheet, the element, the selector and the property ---------------------
{
  const e = go(project({ css: { [CHIP_CSS]: '.chip-label { text-overflow: ellipsis; }\n' } }));
  eq('UI-WEB-558 an undeclared text-overflow: ellipsis exits 1', 1, e.status);
  eq('UI-WEB-558 the finding names the stylesheet, the element, the selector and the property, and says what to do', fin(CHIP_CSS, 'DS-CHIP', '.chip-label', 'text-overflow'), clipping(e).join('\n'));
  eq('UI-WEB-558 UI-WEB-562 nothing else is reported for the rule', 1, lines(e).length);
  const w = go(project({ css: { [CHIP_CSS]: '.chip-label { -webkit-line-clamp: 3; }\n' } }));
  eq('UI-WEB-558 an undeclared -webkit-line-clamp exits 1', 1, w.status);
  eq('UI-WEB-558 the finding names -webkit-line-clamp', fin(CHIP_CSS, 'DS-CHIP', '.chip-label', '-webkit-line-clamp'), clipping(w).join('\n'));
  const l = go(project({ css: { [CHIP_CSS]: '.chip-label { line-clamp: 2; }\n' } }));
  eq('UI-WEB-558 an undeclared line-clamp exits 1 and names line-clamp', fin(CHIP_CSS, 'DS-CHIP', '.chip-label', 'line-clamp'), clipping(l).join('\n'));

  const declared = go(project({ css: { [CHIP_CSS]: '.chip-label { text-overflow: ellipsis; }\n' }, pass: { [CHIP_JSON]: { clipped: [entry('.chip-label')] } } }));
  eq('UI-WEB-558 a declared place gives no finding and exits 0', 0, declared.status);
  check('UI-WEB-558 a clean run prints the one OK line, as before', /^ui-web-class-ownership: OK \(3 element stylesheets, 3 samples\)$/.test(declared.stdout.trim()), declared.stdout);

  eq('UI-WEB-558 one rule with the three properties gives one finding that names each once, in byte order, separated by ", "',
    fin(CHIP_CSS, 'DS-CHIP', '.chip-label', '-webkit-line-clamp, line-clamp, text-overflow'),
    ofChip('.chip-label { text-overflow: ellipsis; line-clamp: 2; -webkit-line-clamp: 2; display: block; }\n').join('\n'));
  eq('UI-WEB-558 the same property twice in a rule is named once', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), ofChip('.a { text-overflow: ellipsis; text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-558 the property is spelled in lower case whatever the stylesheet writes', fin(CHIP_CSS, 'DS-CHIP', '.a', '-webkit-line-clamp, text-overflow'), ofChip('.a { TEXT-OVERFLOW: ellipsis; -WebKit-Line-Clamp: 2; }\n').join('\n'));
  eq('UI-WEB-558 two rules with one selector in one stylesheet are one finding that names the properties of both', fin(CHIP_CSS, 'DS-CHIP', '.a', 'line-clamp, text-overflow'), ofChip('.a { text-overflow: ellipsis; }\n.b { margin: 0; }\n.a { line-clamp: 2; }\n').join('\n'));
  eq('UI-WEB-558 two selectors are two findings', [fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), fin(CHIP_CSS, 'DS-CHIP', '.b', 'text-overflow')].join('\n'), ofChip('.b { text-overflow: ellipsis; }\n.a { text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-558 a comment in the stylesheet declares nothing', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), ofChip('/* clipped: .a, the full text is in the title */\n.a { text-overflow: ellipsis; }\n').join('\n'));

  // One finding for each stylesheet: an element with two stylesheets that cut the same selector gets two lines.
  const two = go(project({
    css: { [CHIP_CSS]: '.a { text-overflow: ellipsis; }\n' },
    pass: { [CHIP_JSON]: { styles: [CHIP_CSS, `${DIR('chip')}/chip.more.css`] } },
    files: { [`${DIR('chip')}/chip.more.css`]: scoped('DS-CHIP', '.a { text-overflow: ellipsis; }\n', 'chip') },
  }));
  eq('UI-WEB-558 one finding for each stylesheet and selector', [fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), fin(`${DIR('chip')}/chip.more.css`, 'DS-CHIP', '.a', 'text-overflow')].join('\n'), clipping(two).join('\n'));
  const oneEntry = go(project({
    css: { [CHIP_CSS]: '.a { text-overflow: ellipsis; }\n' },
    pass: { [CHIP_JSON]: { styles: [CHIP_CSS, `${DIR('chip')}/chip.more.css`], clipped: [entry('.a')] } },
    files: { [`${DIR('chip')}/chip.more.css`]: scoped('DS-CHIP', '.a { text-overflow: ellipsis; }\n', 'chip') },
  }));
  eq('UI-WEB-560 one entry covers the rule of every stylesheet of the element', 0, oneEntry.status);
}

// ---- UI-WEB-559: which declarations clip -------------------------------------------------------------------------------------------------------
{
  // Whether a value clips is decided by scanCss alone, so these cases read it in process; the path from a stylesheet to the printed line is proven
  // by the cases above and by the three end-to-end runs below.
  const clipsOf = (decl) => own.scanCss(`.a { ${decl} }\n`).clips;
  const clips = (decl) => clipsOf(decl).length === 1;
  for (const d of ['text-overflow: \\65 llipsis', 'TEXT-OVERFLOW: Ellipsis', '-webkit-line-clamp: 3 !important']) {
    eq(`UI-WEB-559 end to end: ${JSON.stringify(d)} is one finding`, 1, ofChip(`.a { ${d} }\n`).filter((x) => x.startsWith('CLIPPING')).length);
  }
  for (const d of ['text-overflow: ellipsis', 'text-overflow: auto', 'text-overflow: var(--x)', 'text-overflow: var(--x, clip)', 'text-overflow: "…"', "text-overflow: '-'", 'text-overflow: ellipsis !important', 'text-overflow: ellipsis!important',
    'text-overflow: clip ellipsis', 'text-overflow: ellipsis clip', 'text-overflow: ellipsis ellipsis', 'text-overflow: clip "…"', 'text-overflow: clip var(--x)', 'text-overflow: ellipsis inherit',
    'line-clamp: 3', 'line-clamp: auto', 'line-clamp: var(--n)', 'line-clamp: 2 !important', '-webkit-line-clamp: 3', '-webkit-line-clamp: var(--n)', '-webkit-line-clamp: auto', 'line-clamp: none 2',
    'TEXT-OVERFLOW: Ellipsis', 'Text-Overflow : ELLIPSIS', 'text-overflow: \\65 llipsis', 'text-overflow:\\65  llipsis', 'text-overflow: \\000065llipsis', 'text\\2d overflow: ellipsis', '\\74 ext-overflow: ellipsis', 'line\\2d clamp: 2',
    'text-overflow:ellipsis', 'text-overflow: /* c */ ellipsis', 'text-overflow: ellipsis /* clip */', 'text-overflow:\n  ellipsis\n', 'text-overflow: Clip\\ x', 'text-overflow: ellipsis !IMPORTANT', 'text-overflow: ellipsis ! important', 'text-overflow: ellipsis !imp\\6frtant']) {
    { const c = clipsOf(d); check(`UI-WEB-559 ${JSON.stringify(d)} clips`, c.length === 1, JSON.stringify(c)); }
  }
  for (const d of ['text-overflow: clip', 'text-overflow: CLIP', 'text-overflow: \\63 lip', 'text-overflow: clip !important', 'text-overflow: clip clip', 'text-overflow: clip ! important', 'text-overflow: clip !imp\\6frtant', 'text-overflow: initial', 'text-overflow: inherit', 'text-overflow: unset', 'text-overflow: revert', 'text-overflow: revert-layer',
    'text-overflow: INHERIT', 'text-overflow: inherit !important', 'text-overflow: inherit inherit', 'text-overflow: clip inherit', 'text-overflow: /* ellipsis */ clip', 'text-overflow: clip /* ellipsis */',
    'line-clamp: none', 'line-clamp: NONE', 'line-clamp: \\6eone', 'line-clamp: none !important', 'line-clamp: initial', 'line-clamp: inherit', 'line-clamp: unset', 'line-clamp: revert', 'line-clamp: revert-layer',
    '-webkit-line-clamp: none', '-webkit-line-clamp: unset', '-webkit-line-clamp: revert-layer', '-webkit-line-clamp: none !important',
    '--text-overflow: ellipsis', '--line-clamp: 3', '--webkit-line-clamp: 3', '--label-text-overflow: ellipsis', 'x-text-overflow: ellipsis', 'text-overflow-x: ellipsis', 'line-clamp-x: 3', 'text-overflow', 'text-overflow:', 'text-overflow: ;',
    'content: "text-overflow: ellipsis"', 'content: "; text-overflow: ellipsis"', 'background: url(//x/text-overflow:ellipsis.png)', '/* text-overflow: ellipsis */', 'overflow: hidden; white-space: nowrap', 'color: red']) {
    { const c = clipsOf(d); check(`UI-WEB-559 ${JSON.stringify(d)} does not clip`, c.length === 0, JSON.stringify(c)); }
  }
  eq('UI-WEB-559 an escaped colon is no end of the property name', 0, ofChip('.a { text-overflow\\: x: ellipsis; }\n').length);

  // Where a declaration belongs.
  eq('UI-WEB-559 UI-WEB-558 a declaration in @media belongs to the selector of the rule that holds the @media, which is one finding with the plain rule', fin(CHIP_CSS, 'DS-CHIP', '.a', 'line-clamp, text-overflow'),
    ofChip('.a { text-overflow: ellipsis; @media (width < 40rem) { line-clamp: 2; } }\n').join('\n'));
  eq('UI-WEB-559 a rule repeated in @media is the same selector: one finding', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), ofChip('.a { text-overflow: ellipsis; }\n@media (width < 40rem) { .a { text-overflow: ellipsis; } }\n@supports (display: grid) { .a { text-overflow: ellipsis; } }\n').join('\n'));
  eq('UI-WEB-559 a rule inside @media alone is found under its selector', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), ofChip('@media (width < 40rem) { .a { text-overflow: ellipsis; } }\n').join('\n'));
  eq('UI-WEB-559 a rule inside @container and @layer is found under its selector', [fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), fin(CHIP_CSS, 'DS-CHIP', '.b', 'line-clamp')].join('\n'),
    ofChip('@container host (width < 40rem) { .a { text-overflow: ellipsis; } }\n@layer base { .b { line-clamp: 2; } }\n').join('\n'));
  eq('UI-WEB-559 a nested rule is judged under its own selector as written, the outer rule is not', fin(CHIP_CSS, 'DS-CHIP', '.b', 'text-overflow'), ofChip('.a { margin: 0; .b { text-overflow: ellipsis; } }\n').join('\n'));
  eq('UI-WEB-559 a nested rule with & is judged under the selector as written', fin(CHIP_CSS, 'DS-CHIP', '& .b', 'text-overflow'), ofChip('.a { margin: 0; & .b { text-overflow: ellipsis; } }\n').join('\n'));
  eq('UI-WEB-559 a declaration after a nested rule belongs to the outer rule', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), ofChip('.a { .b { margin: 0; } text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-559 the last declaration of a rule, with no semicolon, is read', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), ofChip('.a { margin: 0; text-overflow: ellipsis }\n').join('\n'));
  eq('UI-WEB-559 a nested rule inside an at-rule inside a rule is judged under its own selector', fin(CHIP_CSS, 'DS-CHIP', '.c', 'text-overflow'), ofChip('.a { @media (width < 40rem) { .c { text-overflow: ellipsis; } } }\n').join('\n'));
  eq('UI-WEB-559 the blocks of @keyframes are no style rules: from, to and the percentages are no selectors', 0, ofChip('@keyframes k { from { text-overflow: clip; } 50% { text-overflow: ellipsis; } to { line-clamp: 3; } }\n').length);
  eq('UI-WEB-559 a declaration in an at-rule that no style rule holds belongs to no selector', 0, ofChip('@media (width < 40rem) { text-overflow: ellipsis; }\n').length);
  eq('UI-WEB-559 the selector is the whole selector text of the rule, a list of selectors included', fin(CHIP_CSS, 'DS-CHIP', '.a, .b > .c', 'text-overflow'), ofChip('.a,\n  .b   >   .c { text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-559 a pseudo-class function and an attribute selector with a string are part of the selector text', fin(CHIP_CSS, 'DS-CHIP', ':where(:scope)[data-x="a b"] .c:not(.d, .e)', 'text-overflow'), ofChip(':where(:scope)[data-x="a b"] .c:not(.d, .e) { text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-559 a declaration whose value holds a ";" in a string or a url is read whole', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), ofChip('.a { background: url(a;b.png); content: ";"; text-overflow: ellipsis; }\n').join('\n'));

  // The scanner's own handling of what hides a declaration.
  eq('UI-WEB-559 a comment inside the selector is no part of it', fin(CHIP_CSS, 'DS-CHIP', '.a .b', 'text-overflow'), ofChip('.a /* x */ .b { text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-559 an escape in the selector is decoded as a name', fin(CHIP_CSS, 'DS-CHIP', '.box', 'text-overflow'), ofChip('.\\62 ox { text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-559 a CRLF stylesheet is read as one with LF', fin(CHIP_CSS, 'DS-CHIP', '.a .b', 'text-overflow'), ofChip('.a\r\n.b {\r\n  text-overflow: ellipsis;\r\n}\r\n').join('\n'));
}

// ---- UI-WEB-560: the selector of an entry is compared as the selector of a rule, and an entry that names no clipping rule is a finding ---------------
{
  const D = [entry('.a')];
  eq('UI-WEB-560 a run of white space in the rule or the entry is one space', '', ofChip('.x   >\t.y\n  .z { text-overflow: ellipsis; }\n', [entry('.x > .y .z')]).join('\n'));
  eq('UI-WEB-560 the same with the white space in the entry', '', ofChip('.x > .y .z { text-overflow: ellipsis; }\n', [entry('  .x  >\n .y\t.z ')]).join('\n'));
  eq('UI-WEB-560 an escape in the rule is decoded', '', ofChip('.\\62 ox { text-overflow: ellipsis; }\n', [entry('.box')]).join('\n'));
  eq('UI-WEB-560 an escape in the entry is decoded', '', ofChip('.box { text-overflow: ellipsis; }\n', [entry('.\\62 ox')]).join('\n'));
  eq('UI-WEB-560 a plain letter written as an escape on both sides is one name', '', ofChip('.b\\6fx { text-overflow: ellipsis; }\n', [entry('.\\62 o\\78')]).join('\n'));
  eq('UI-WEB-560 nothing else is folded: the case of a class name makes another selector, so the rule is a finding and the entry is stale',
    [stale(CHIP_JSON, 'DS-CHIP', '.box'), fin(CHIP_CSS, 'DS-CHIP', '.Box', 'text-overflow')].join('\n'), ofChip('.Box { text-overflow: ellipsis; }\n', [entry('.box')]).join('\n'));
  eq('UI-WEB-560 a selector list is one selector: an entry for one part does not cover it', [stale(CHIP_JSON, 'DS-CHIP', '.a'), fin(CHIP_CSS, 'DS-CHIP', '.a, .b', 'text-overflow')].join('\n'), ofChip('.a, .b { text-overflow: ellipsis; }\n', D).join('\n'));
  eq('UI-WEB-560 the whole selector list, normalised, is covered', '', ofChip('.a,.b { text-overflow: ellipsis; }\n', [entry('.a,.b')]).join('\n'));
  eq('UI-WEB-560 one entry covers every rule with the selector, in @media and in a nested at-rule included', '', ofChip('.a { text-overflow: ellipsis; }\n@media (width < 40rem) { .a { line-clamp: 2; } }\n@supports (display: grid) { @media print { .a { -webkit-line-clamp: 2; } } }\n', D).join('\n'));

  const spec = CHIP_JSON;
  eq('UI-WEB-560 an entry whose selector is in no rule is stale and the finding names the passport, the element and the selector as the entry spells it', stale(spec, 'DS-CHIP', '.gone  .x'), ofChip('.a { margin: 0; }\n', [entry('.gone  .x')]).join('\n'));
  eq('UI-WEB-560 an entry whose selector is in a rule that does not clip is stale', stale(spec, 'DS-CHIP', '.a'), ofChip('.a { text-overflow: clip; line-clamp: none; }\n', D).join('\n'));
  eq('UI-WEB-560 an entry for a rule that clips only through a CSS-wide keyword is stale', stale(spec, 'DS-CHIP', '.a'), ofChip('.a { text-overflow: inherit; }\n', D).join('\n'));
  eq('UI-WEB-560 an entry for a rule with only the visually-hidden technique is stale', stale(spec, 'DS-CHIP', '.a'), ofChip('.a { white-space: nowrap; overflow: hidden; }\n', D).join('\n'));
  eq('UI-WEB-560 an entry for a custom property that is named like a clipping property is stale', stale(spec, 'DS-CHIP', '.a'), ofChip('.a { --text-overflow: ellipsis; }\n', D).join('\n'));
  eq('UI-WEB-560 the entries that name a clipping rule are not stale, and each stale one is a line', [stale(spec, 'DS-CHIP', '.s1'), stale(spec, 'DS-CHIP', '.s2')].join('\n'),
    ofChip('.a { text-overflow: ellipsis; }\n.b { line-clamp: 2; }\n', [entry('.s2'), entry('.a'), entry('.b'), entry('.s1')]).join('\n'));
  // An entry that the scanner cannot read as a selector is an entry like any other: it names no rule and the run does not crash.
  const ODD = ['"unclosed', '.a[x="y', '/* unclosed', '(((', '))', '}', '{', '\\', '.a\\', '\ud800', '\u0000', '.a { text-overflow: ellipsis; }', '@scope (', '\\0 ', '"\\"', "'", 'url(', '/*', '/**', '"/*"'];
  // The normalisation is a pure text function: every odd spelling goes through it in process, and one run of the check carries them all.
  for (const odd of ODD) {
    let key = null;
    try { key = normaliseSelector(odd); } catch (e) { key = `threw ${e.message}`; }
    check(`UI-WEB-560 the normalisation of the entry ${JSON.stringify(odd)} does not throw`, typeof key === 'string' && !key.startsWith('threw'), String(key));
  }
  const oddRun = go(project({ css: { [CHIP_CSS]: '.a { text-overflow: ellipsis; }\n' }, pass: { [CHIP_JSON]: { clipped: [entry('.a'), ...ODD.map((o) => entry(o))] } } }));
  eq('UI-WEB-560 a run with every odd entry does not crash: one stale line each, exit 1', `1|${ODD.length}|`, `${oddRun.status}|${clipped(oddRun).length}|${oddRun.stderr}`);
  eq('UI-WEB-560 the finding stays one line when the entry spells a line break', 1, lines(go(project({ css: { [CHIP_CSS]: '.b { margin: 0; }\n' }, pass: { [CHIP_JSON]: { clipped: [entry('.a\n.b')] } } }))).length);
  eq('UI-WEB-560 the normalisation of an entry makes a run of white space one space and trims it', '.a .b', normaliseSelector('.a\n  .b '));
  // The pair the check really compares: the key of the rule, read from a stylesheet by scanCss, and the key of the same text as an entry.
  const pair = (s) => { const r = own.scanCss(`${s} { text-overflow: ellipsis }`); return r.clips.length === 1 ? [normaliseSelector(r.clips[0].selector), normaliseSelector(s)] : null; };
  for (const s of ['.a  .b', '.a\t\n.b', '\n .a ', '.\\62 ox', '.b\\6fx', '.\\31 23', '[data\\2d ds="DS-\\43 HIP"]', '.a\\,b', '.\\a x', '.a\\ \\ b', '.a\\62  .c', '.a\\62   .c', '.\\62\n.c', '.a >  .b ~ .c + .d', ':is(.A,\n.B)', '.\\0 x', '.\\110000 x', '.a  ', '[a="x\\" y"]', '.a /* c */ .b', '.\\62  x',
    '.a\\62/**/.b', '.a\\62/* x */ .b', '.a\\31/**/,/**/.z', '.a\\62 /**/.b', '.a\\62/**//**/.b', '.a\\62\r\n.b', '.a\\62\f.b', '.a\\62\r/**/.b', '.a/**/\\62 .b']) {
    const p = pair(s);
    check(`UI-WEB-560 UI-WEB-565 the key of a rule and the key of its entry are equal for ${JSON.stringify(s)}`, p !== null && p[0] === p[1], JSON.stringify(p));
  }
  // A seeded random run over pieces that hold the shapes (hex escapes, comments, every line break, strings, attribute selectors, combinators).
  {
    let seed = 20261216;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const pieces = ['.a', '.b', ' ', '  ', '\n', '\r\n', '\r', '\f', '\t', '>', '+', '~', ',', ' > ', ', ', '/* x */', '/**/', '/*x*/', '\\62 ', '\\62', '\\31 ', '\\31', '\\2c', '\\:', '\\ ', '"s p"', "'s'", '[a="b c"]', "[a='b']", '[a="/*x*/"]', ':is(.a,.b)', '::before', '&', '\\0 ', 'x', '\\110000 '];
    let bad = 0;
    let first = '';
    let n = 0;
    for (let k = 0; k < 6000; k++) {
      let s = '.a';
      for (let i = 1 + Math.floor(rnd() * 7); i > 0; i--) s += pieces[Math.floor(rnd() * pieces.length)];
      s += '.z';
      const p = pair(s);
      if (p === null) continue;
      n++;
      if (p[0] !== p[1]) { bad++; if (first === '') first = JSON.stringify([s, p]); }
    }
    check('UI-WEB-560 UI-WEB-565 6000 random selectors: the key of the rule equals the key of its entry (0 mismatches)', bad === 0 && n > 3000, `${bad} mismatches of ${n}, first ${first}`);
  }
  // UI-WEB-565: what is folded and what is not.
  eq('UI-WEB-565 a line break, a run of white space and a comment are one space each', '.a .b .c', normaliseSelector('.a\r\n\t.b/* x */  /* y */.c'));
  eq('UI-WEB-565 a double-quoted attribute value that is a plain name equals the name written bare', normaliseSelector('[a=x]'), normaliseSelector('[a="x"]'));
  eq('UI-WEB-565 an escape that spells a plain letter in a double-quoted value is the plain name too', normaliseSelector('[a="x"]'), normaliseSelector('[a="\\78"]'));
  for (const [x, y, what] of [['.a>.b', '.a > .b', 'white space around a combinator'], ['.a,.b', '.a, .b', 'white space around a comma'], ["[a='x']", '[a="x"]', 'the kind of quote'], ['.Box', '.box', 'the case of a class name']]) {
    check(`UI-WEB-565 ${what} is not folded: ${JSON.stringify(x)} and ${JSON.stringify(y)} are two selectors`, normaliseSelector(x) !== normaliseSelector(y), normaliseSelector(x));
  }
  const spelled = go(project({ css: { [CHIP_CSS]: '.\\62 ox  > .y { text-overflow: ellipsis; }\n' } }));
  eq('UI-WEB-565 the CLIPPING line prints the normal form', fin(CHIP_CSS, 'DS-CHIP', '.box > .y', 'text-overflow'), clipping(spelled).join('\n'));
  eq('UI-WEB-565 the printed selector, written as an entry, names the same rule', 0, go(project({ css: { [CHIP_CSS]: '.\\62 ox  > .y { text-overflow: ellipsis; }\n' }, pass: { [CHIP_JSON]: { clipped: [entry('.box > .y')] } } })).status);
  eq('UI-WEB-565 UI-WEB-560 a rule and an entry that differ in white space around a combinator are a finding and a stale entry', '1|1', (() => { const r = go(project({ css: { [CHIP_CSS]: '.a>.b { text-overflow: ellipsis; }\n' }, pass: { [CHIP_JSON]: { clipped: [entry('.a > .b')] } } })); return `${clipping(r).length}|${clipped(r).length}`; })());
  // UI-WEB-564: a custom property whose value is a block holds no declaration to judge; a declaration no style rule holds is not judged (UI-WEB-562).
  eq('UI-WEB-564 a custom property with a block value is no rule, and nothing in it clips', 0, own.scanCss('.a { --foo: { text-overflow: ellipsis } }\n').clips.length);
  eq('UI-WEB-564 the same with the spelling of the name through an escape, white space before the colon, and a nested block', 0, own.scanCss('.a { \\2d\\2d foo : { .b { line-clamp: 2 } text-overflow: ellipsis } }\n').clips.length);
  eq('UI-WEB-564 a real rule after the custom property is still judged under its own selector', JSON.stringify([{ selector: '.c', property: 'text-overflow' }]), JSON.stringify(own.scanCss('.a { --foo: { text-overflow: ellipsis } .c { text-overflow: ellipsis } }\n').clips));
  eq('UI-WEB-564 a declaration after the custom property belongs to the outer rule', JSON.stringify([{ selector: '.a', property: 'text-overflow' }]), JSON.stringify(own.scanCss('.a { --foo: { margin: 0 } text-overflow: ellipsis }\n').clips));
  eq('UI-WEB-564 a rule with a pseudo-class is no custom property: a:hover is a rule', 1, own.scanCss('a:hover { text-overflow: ellipsis }\n').clips.length);
  eq('UI-WEB-562 UI-WEB-564 a declaration directly inside @scope belongs to no selector and is not judged', 0, own.scanCss('@scope ([data-ds="X"]) to ([data-ds]) { text-overflow: ellipsis; }\n').clips.length);
  eq('UI-WEB-562 UI-WEB-564 the same inside a top-level @media or @supports', 0, own.scanCss('@media (width < 4rem) { text-overflow: ellipsis; @supports (a: b) { line-clamp: 2; } }\n').clips.length);
  eq('UI-WEB-562 UI-WEB-564 a rule inside @scope is judged as before', 1, own.scanCss('@scope ([data-ds="X"]) to ([data-ds]) { .a { text-overflow: ellipsis; } }\n').clips.length);
}

// ---- UI-WEB-561: each element is judged on its own stylesheets ---------------------------------------------------------------------------------
{
  const baseRule = '.a { text-overflow: ellipsis; }\n';
  const wideSheet = (text) => ({ [WIDE_CSS]: text });
  const r1 = go(project({ css: { [CHIP_CSS]: baseRule }, pass: { [CHIP_JSON]: { clipped: [entry('.a')] } } }));
  eq('UI-WEB-561 a base rule declared at the base is no finding, and the derived element is not reported for the stylesheet it inherits', 0, r1.status);
  const r2 = go(project({ css: { [CHIP_CSS]: baseRule } }));
  eq('UI-WEB-561 a base rule that the base does not declare is one finding, under the base and never under the derived element', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), clipping(r2).join('\n'));
  const r3 = go(project({ css: { [CHIP_CSS]: baseRule }, pass: { [CHIP_JSON]: { clipped: [entry('.a')] }, [WIDE_JSON]: { clipped: [entry('.a')] } } }));
  eq('UI-WEB-561 UI-PAL-30 an entry of the derived element for a selector found only in a stylesheet of its base is stale', stale(WIDE_JSON, 'DS-WIDE', '.a'), clipped(r3).join('\n'));
  const r4 = go(project({ css: { [CHIP_CSS]: baseRule, ...wideSheet('.a { text-overflow: ellipsis; }\n') }, pass: { [CHIP_JSON]: { clipped: [entry('.a')] } } }));
  eq('UI-WEB-561 UI-PAL-30 the list of the base is not inherited: the derived element\'s own rule needs its own entry', fin(WIDE_CSS, 'DS-WIDE', '.a', 'text-overflow'), clipping(r4).join('\n'));
  const r5 = go(project({ css: { [CHIP_CSS]: baseRule, ...wideSheet('.a { text-overflow: ellipsis; }\n') }, pass: { [CHIP_JSON]: { clipped: [entry('.a')] }, [WIDE_JSON]: { clipped: [entry('.a')] } } }));
  eq('UI-WEB-561 each element declares its own rule: both lists, no finding', 0, r5.status);

  // A spec that is malformed has the MALFORMED finding of the check and no clipping finding.
  for (const [what, bad] of [['an entry with no reason', [{ selector: '.a' }]], ['a value that is no array', 'x'], ['a blank reason', [entry('.a', '  ')]], ['a repeated selector', [entry('.a'), entry('.a  ')]]]) {
    const m = go(project({ css: { [CHIP_CSS]: baseRule }, pass: { [CHIP_JSON]: { clipped: bad } } }));
    const l = lines(m);
    eq(`UI-WEB-561 UI-PAL-29 ${what}: the MALFORMED finding of the check and no clipping finding`, '1|1|0', `${m.status}|${l.filter((x) => x.startsWith('MALFORMED ')).length}|${l.filter((x) => /^CLIPP(ING|ED) /.test(x)).length}`);
  }

  // A stylesheet that the parser rejects: its own line, no stale finding, the other stylesheets are judged.
  const more = `${DIR('chip')}/chip.more.css`;
  const broken = go(project({
    css: { [CHIP_CSS]: baseRule },
    pass: { [CHIP_JSON]: { styles: [CHIP_CSS, more], clipped: [entry('.a'), entry('.only-in-the-broken-sheet')] } },
    files: { [more]: { raw: '.only-in-the-broken-sheet { text-overflow: ellipsis;\n' } },
  }));
  eq('UI-WEB-561 UI-WEB-80 a stylesheet that does not parse is an UNPARSEABLE line and no stale entry is reported for the element', `1|1|0`, `${broken.status}|${lines(broken).filter((x) => x.startsWith(`UNPARSEABLE ${more}`)).length}|${clipped(broken).length}`);
  const brokenMore = go(project({
    css: { [CHIP_CSS]: baseRule },
    pass: { [CHIP_JSON]: { styles: [CHIP_CSS, more] } },
    files: { [more]: { raw: '.b { text-overflow: ellipsis; /* \n' } },
  }));
  eq('UI-WEB-561 UI-WEB-558 the other stylesheets of an element with an unparseable one are still judged for undeclared clipping', fin(CHIP_CSS, 'DS-CHIP', '.a', 'text-overflow'), clipping(brokenMore).join('\n'));
  const otherElement = go(project({ css: { [CHIP_CSS]: baseRule, [TAB_CSS]: { raw: '.a { text-overflow: ellipsis;\n' } }, pass: { [CHIP_JSON]: { clipped: [entry('.a'), entry('.zzz')] } } }));
  eq('UI-WEB-561 an unparseable stylesheet of another element does not hide a stale entry', stale(CHIP_JSON, 'DS-CHIP', '.zzz'), clipped(otherElement).join('\n'));

  // The stylesheets that are not judged: a generated copy and a global stylesheet.
  const inline = `${DIR('chip')}/chip.inline.css`;
  const skipped = go(project({
    pass: { [CHIP_JSON]: { styles: [CHIP_CSS, inline, 'src/ui/global.css'] } },
    files: { [inline]: '.a { text-overflow: ellipsis; }\n', 'src/ui/global.css': '.a { text-overflow: ellipsis; }\n', '.claude/ui-affected.json': JSON.stringify({ globalBase: ['src/ui/global.css'] }) },
  }));
  eq('UI-WEB-561 UI-WEB-78 a generated *.inline.css copy and a global stylesheet are not judged for clipping', 0, skipped.status);
  const withEntry = go(project({
    pass: { [CHIP_JSON]: { styles: [CHIP_CSS, inline], clipped: [entry('.a')] } },
    files: { [inline]: '.a { text-overflow: ellipsis; }\n' },
  }));
  eq('UI-WEB-561 UI-WEB-78 a rule that only a generated copy holds does not make an entry current', stale(CHIP_JSON, 'DS-CHIP', '.a'), clipped(withEntry).join('\n'));
  const notCss = go(project({
    pass: { [CHIP_JSON]: { styles: [CHIP_CSS, `${DIR('chip')}/chip.scss`], clipped: [entry('.a')] } },
    files: { [`${DIR('chip')}/chip.scss`]: '.a { text-overflow: ellipsis; }\n' },
  }));
  eq('UI-WEB-561 UI-WEB-81 a styles pointer that is no .css file is not read for clipping, so its entry is stale', stale(CHIP_JSON, 'DS-CHIP', '.a'), clipped(notCss).join('\n'));
}

// ---- UI-WEB-562: the pair white-space: nowrap with overflow: hidden is not judged; exit codes ---------------------------------------------------
{
  const vh = go(project({ css: { [CHIP_CSS]: '.vh { position: absolute; overflow: hidden; white-space: nowrap; width: 1px; height: 1px; clip-path: inset(50%); }\n.pop { overflow: hidden; white-space: nowrap; }\n' } }));
  eq('UI-WEB-562 the visually-hidden technique and the closed popover give no finding and exit 0', '0|', `${vh.status}|${clipping(vh).concat(clipped(vh)).join('\n')}`);
  eq('UI-WEB-562 a rule that holds the pair and a real clip is judged for the clip alone', fin(CHIP_CSS, 'DS-CHIP', '.vh', 'text-overflow'), ofChip('.vh { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }\n').join('\n'));
  eq('UI-WEB-562 the exit code is 2 for a usage error, as before', 2, run(SCRIPT, ['--nope']).status);
  eq('UI-WEB-562 the exit code is 2 for a root that is no directory', 2, run(SCRIPT, ['--root', path.join(repo, 'no-such-dir')]).status);
  const cfg = project({ css: { [CHIP_CSS]: '.a { text-overflow: ellipsis; }\n' }, files: { '.claude/ui-web.json': '{ "style": 5 }' } });
  eq('UI-WEB-562 the exit code is 2 for a config error, whatever the stylesheets hold', 2, go(cfg).status);
}

// ---- UI-WEB-563: the passport reference, the rule text, the script header and the README state the rule and its limit ---------------------------------
{
  const palette = readText(path.join(repo, 'stack', 'ui', 'palette.md'));
  const style = readText(path.join(repo, 'stack', 'ui-web', 'style.md'));
  const readme = readText(path.join(repo, 'stack', 'ui-web', 'README.md'));
  const header = readText(SCRIPT).split('\n').filter((l) => l.startsWith('//')).join('\n');
  check('UI-WEB-563 the passport reference lists `clipped` with its shape', /`clipped`/.test(palette) && /"selector"/.test(palette) && /"reason"/.test(palette), 'palette.md');
  check('UI-WEB-563 the passport reference says that `extends` does not inherit the key', /clipped[^\n]*(not inherit|never inherit|does not carry|is not inherited)/i.test(palette), 'palette.md');
  check('UI-WEB-563 the rule text states that clipped text is a finding unless the passport declares the place with a reason', /clipped/.test(style) && /text-overflow/.test(style) && /line-clamp/.test(style) && /reason/.test(style), 'style.md');
  check('UI-WEB-563 the rule text carries the finding line of UI-WEB-558', style.includes('CLIPPING <stylesheet> <ID>: selector "<selector>" clips text with <property>; let the text wrap or declare the place in clipped'), 'style.md');
  check('UI-WEB-563 the rule text carries the finding line of UI-WEB-560', style.includes('CLIPPED <spec> <ID>: selector "<selector>" names no clipping rule in a stylesheet of <ID>; remove the entry'), 'style.md');
  check('UI-WEB-563 the rule text states the limit of UI-WEB-562', /white-space: nowrap/.test(style) && /overflow: hidden/.test(style), 'style.md');
  check('UI-WEB-563 the rule text states that a base rule is declared at the base', /declared at the base|declared once, at the base|at the base/.test(style), 'style.md');
  check('UI-WEB-563 the header of the script lists the two finding lines', header.includes('CLIPPING <stylesheet> <ID>: selector "<selector>" clips text with <property>') && header.includes('CLIPPED <spec> <ID>: selector "<selector>" names no clipping rule'), 'script header');
  check('UI-WEB-563 the README names the clipping rule where it describes the element stylesheet check', /clipp/i.test(readme) && /clipped/.test(readme), 'README.md');
}

// ---- UI-WEB-558: the cost stays linear (a guard against a hang, not a benchmark) --------------------------------------------------------------------
(async () => {
  // The cost ratio (tests/lib/cost-ratio-rows.cjs) and no time in milliseconds. Each row reads one stylesheet text of `m` units through scanCss and
  // judges the clipping of the element's own stylesheet through check(); the answer is checked at N and at N/8.
  const clipsOf = (css) => own.scanCss(css).clips.length;
  await ratioRows([
    { label: 'many declarations that clip in one rule', n: 80000, reps: 1, build: (m) => `.a {${' text-overflow: ellipsis;'.repeat(m)} }`, work: (css) => String(clipsOf(css)), expected: (m) => String(m) },
    { label: 'many rules that clip', n: 40000, reps: 1, build: (m) => `${'.a { text-overflow: ellipsis; }\n'.repeat(m)}`, work: (css) => String(clipsOf(css)), expected: (m) => String(m) },
    { label: 'nested rules, each with a declaration that clips', n: 24000, reps: 2, build: (m) => `${'.a { text-overflow: ellipsis; '.repeat(m)}${'}'.repeat(m)}`, work: (css) => String(clipsOf(css)), expected: (m) => String(m) },
    { label: 'a value of many tokens', n: 80000, reps: 5, build: (m) => `.a { text-overflow: clip${' clip'.repeat(m)}; }`, work: (css) => String(clipsOf(css)), expected: () => '0' },
    { label: 'a value of many "!" and escapes', n: 60000, reps: 10, build: (m) => `.a { text-overflow: clip${' \\65 !'.repeat(m)}; }`, work: (css) => String(clipsOf(css)), expected: () => '1' },
    { label: 'a value of many parentheses', n: 30000, reps: 3, build: (m) => `.a { text-overflow: var(${'(a b) '.repeat(m)}); }`, work: (css) => String(clipsOf(css)), expected: () => '1' },
    { label: 'a selector with a long run of white space and escapes, normalised', n: 30000, reps: 4, build: (m) => `.a${' \\62 '.repeat(m)} { text-overflow: ellipsis; }`, work: (css) => String(normaliseSelector(own.scanCss(css).clips[0].selector).length), expected: (m) => String(2 + 2 * m) },
    { label: 'an entry selector with many comments', n: 60000, reps: 16, build: (m) => `.a${' /* x */ '.repeat(m)}`, work: (text) => normaliseSelector(text), expected: () => '.a' },
    { label: 'an entry selector with many comment openers and no closer', n: 60000, reps: 16, build: (m) => '/* '.repeat(m), work: (text) => String(normaliseSelector(text).length), expected: (m) => String(3 * m - 1) },
  ], 'UI-WEB-558', check);

  finish('ui-web-clipping (an undeclared clipping rule is a finding, the declarations that clip, the selector of an entry compared as the selector of a rule, the stale entry, each element judged on its own stylesheets, the pair nowrap with hidden left alone, the text that states the rule, and linear cost)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
