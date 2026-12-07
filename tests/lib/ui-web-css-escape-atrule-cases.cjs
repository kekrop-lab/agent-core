// tests/lib/ui-web-css-escape-atrule-cases.cjs - the cases of tests/ui-web-class-ownership.test.sh for the names of the scope rule that a CSS escape
// can spell (stack/ui-web/tooling/ui-web-class-ownership.cjs; facts UI-WEB-84 and UI-WEB-85): the at-keyword `@scope`, the keyword `to`, the at-rules that
// may stand outside the block (`@keyframes`, `@font-face`, `@property`, with a vendor prefix) and the attribute name and the value of the scope
// root and of the lower limit. A name written with an escape (`@\73 cope`) is the same name to a browser, so the check must judge it as the plain
// spelling: the same findings, the same exit. Test sources are ASCII only. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const repo = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs');
const own = require(SCRIPT);

const spec = (id, lower) => ({
  level: 'base', id, version: 1, sizes: [], variants: [],
  states: [{ name: 'default', sample: `src/ui/base/controls/${lower}/design/samples/default.html` }],
  events: [], textSlots: [], styles: [`src/ui/base/controls/${lower}/design/${lower}.css`],
});

// A project of two elements: DS-CHIP (the stylesheet under test, written as it is given) and DS-TAB, which owns the class `tab`.
function project(chipCss) {
  const root = tmp('ui-web-css-escape-atrule');
  put(root, 'src/ui/base/controls/chip/design/chip.json', spec('DS-CHIP', 'chip'));
  put(root, 'src/ui/base/controls/tab/design/tab.json', spec('DS-TAB', 'tab'));
  put(root, 'src/ui/base/controls/chip/design/samples/default.html', '<span data-ds="DS-CHIP@1" class="chip">x</span>\n');
  put(root, 'src/ui/base/controls/tab/design/samples/default.html', '<button data-ds="DS-TAB" class="tab">x</button>\n');
  put(root, 'src/ui/base/controls/chip/design/chip.css', chipCss);
  put(root, 'src/ui/base/controls/tab/design/tab.css', '@scope ([data-ds="DS-TAB"], [data-ds^="DS-TAB@"]) to ([data-ds]) {\n.tab { margin: 0; }\n}\n');
  return root;
}
const go = (css) => run(SCRIPT, ['--root', project(css)]);
const OK = /^ui-web-class-ownership: OK/;
const accepted = (r) => r.status === 0 && OK.test(r.stdout);

const ROOT = '[data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]';
const block = (o) => {
  const e = Object.assign({ at: '@scope', root: ROOT, to: 'to', limit: '[data-ds]', body: '.chip { margin: 0; }' }, o || {});
  return `${e.at} (${e.root}) ${e.to} (${e.limit}) {\n${e.body}\n}\n`;
};

// ---- UI-WEB-85: the at-keyword of the one block, written with an escape -------------------------------------------------------------
{
  check('UI-WEB-85 the plain block is accepted (control)', accepted(go(block())), go(block()).stdout);
  for (const at of ['@\\73 cope', '@S\\43 OPE', '@\\000073 cope', '@s\\63 ope', '@\\73\\63 ope', '@\\73 \\63 ope', '@sc\\6f pe', '@scop\\65 ', '@\\53 cope']) {
    // `@scop\65 ` leaves the space that ends the escape in front of the root, which is the white space before `(` as well.
    const r = go(block({ at }));
    check(`UI-WEB-85 the block opened by ${at} is the one @scope block (accepted like the plain block)`, accepted(r), `${r.status} ${r.stdout}`);
  }
  // the same findings as the plain spelling: no block, a second block, a nested block
  const second = (at) => block() + block({ at, body: '.chip { margin: 1px; }' });
  const plainSecond = go(second('@scope')).stdout;
  check('UI-WEB-85 a second plain @scope block is a finding (control)', plainSecond.includes('more than one top-level @scope block'), plainSecond);
  for (const at of ['@\\73 cope', '@SC\\4f PE']) {
    const r = go(second(at));
    check(`UI-WEB-85 a second block opened by ${at} is a finding, as the plain one`, r.status === 1 && r.stdout.includes('more than one top-level @scope block'), r.stdout);
  }
  const nested = (at) => block({ body: `${at} (.chip) to ([data-ds]) {\n.chip { margin: 0; }\n}` });
  check('UI-WEB-85 a nested plain @scope is a finding (control)', go(nested('@scope')).stdout.includes('nested @scope'), go(nested('@scope')).stdout);
  for (const at of ['@\\73 cope', '@\\53 CO\\50 E']) {
    const r = go(nested(at));
    check(`UI-WEB-85 a @scope nested as ${at} is a finding, as the plain one`, r.status === 1 && r.stdout.includes('nested @scope'), r.stdout);
  }
  // an escaped block that is the only one is not "no block", and a sheet with no block is still the finding
  check('UI-WEB-85 a sheet of one escaped block has no "no top-level @scope block" finding', !go(block({ at: '@\\73 cope' })).stdout.includes('no top-level @scope block'));
  check('UI-WEB-85 a sheet with no @scope block is a finding (control)', go('.chip { margin: 0; }\n').stdout.includes('no top-level @scope block'));
  // a name that only starts with the keyword is another at-rule, never the block
  check('UI-WEB-85 `@scopex` is not a @scope block', go(block({ at: '@scopex' })).stdout.includes('no top-level @scope block'), go(block({ at: '@scopex' })).stdout);
  check('UI-WEB-85 `@scope-x` is not a @scope block', go(block({ at: '@scope-x' })).stdout.includes('no top-level @scope block'), go(block({ at: '@scope-x' })).stdout);
  check('UI-WEB-85 `@scop\\65 x` (escape ends in `ex`) is not a @scope block', go(block({ at: '@scop\\65 x' })).stdout.includes('no top-level @scope block'), go(block({ at: '@scop\\65 x' })).stdout);
  // the classes of the prelude of another at-rule are no selector: only a @scope prelude holds one (here the prelude of a rule that merely starts with the word)
  check('UI-WEB-85 the classes in the prelude of `@scope-x` outside the block are no selector of a stylesheet', !go(`${block()}@scope-x (.tab) { .chip { margin: 0; } }\n`).stdout.includes('OWNERSHIP'), go(`${block()}@scope-x (.tab) { .chip { margin: 0; } }\n`).stdout);
  check('UI-WEB-85 the same prelude of a real @scope block is a selector: the class is a finding (control)', go(`${block()}@scope (.tab) { .chip { margin: 0; } }\n`).stdout.includes('OWNERSHIP'), go(`${block()}@scope (.tab) { .chip { margin: 0; } }\n`).stdout);
  // the third scope selector written with an escape is the root class too, so its class is not reported as an owned class a second time
  check('UI-WEB-85 the third selector [data\\2d ds].tab is no OWNERSHIP finding, as [data-ds].tab is not', !go(block({ root: `${ROOT}, [data\\2d ds].tab` })).stdout.includes('OWNERSHIP'), go(block({ root: `${ROOT}, [data\\2d ds].tab` })).stdout);
  // the third scope selector (the root class of the element) is judged the same inside an escaped block: the same output as the plain block
  const third = (at) => block({ at, root: `${ROOT}, [data-ds].tab` });
  // (a finding quotes the prelude as written, so the spelling is put back to the plain one before the two outputs are compared)
  eq('UI-WEB-85 an escaped block with a third selector of a class owned by another element has the findings of the plain block', go(third('@scope')).stdout, go(third('@\\73 cope')).stdout.split('@\\73 cope').join('@scope'));
  check('UI-WEB-85 the third selector `.tab` is not reported a second time as an owned class in the escaped block', !go(third('@\\73 cope')).stdout.includes('OWNERSHIP'), go(third('@\\73 cope')).stdout);
  // a class in the body of an escaped block is checked like the same class in the plain block
  const own1 = (at) => block({ at, body: '.tab { margin: 0; }' });
  check('UI-WEB-85 a class owned by another element in the plain block is a finding (control)', go(own1('@scope')).stdout.includes('OWNERSHIP'), go(own1('@scope')).stdout);
  eq('UI-WEB-85 a class owned by another element in an escaped block is the finding of the plain block', go(own1('@scope')).stdout, go(own1('@\\73 cope')).stdout);
  // The one white-space character that ends a hex escape belongs to the escape: a second space is a combinator and stays one.
  check('the class `.\\74 ab` (the escape ends in its space) is the class tab owned by another element: a finding', go(block({ body: '.\\74 ab { margin: 0; }' })).stdout.includes('uses class ".tab"'), go(block({ body: '.\\74 ab { margin: 0; }' })).stdout);
  check('the selector `.\\74  ab` (the escape, then a space) is the class t and the type ab: no class tab', !go(block({ body: '.\\74  ab { margin: 0; }' })).stdout.includes('.tab'), go(block({ body: '.\\74  ab { margin: 0; }' })).stdout);
  check('the at-rule `@\\73  cope` (an escape, then a space) is the at-keyword `@s`, not @scope', go(block({ at: '@\\73  cope' })).stdout.includes('no top-level @scope block'), go(block({ at: '@\\73  cope' })).stdout);
  check('the keyword `\\74  o` (an escape, then a space) is the word t and the word o, not `to`', go(block({ to: '\\74  o' })).stdout.includes('scope limit is missing'), go(block({ to: '\\74  o' })).stdout);
}

// ---- UI-WEB-84: the at-rules outside the block, written with an escape ---------------------------------------------------------------------
{
  const outside = (rule) => `${rule}\n${block()}`;
  const KF = '{ from { margin: 0; } to { margin: 0; } }';
  for (const [label, rule] of [
    ['@keyframes', `@keyframes spin ${KF}`],
    ['@\\6b eyframes', `@\\6b eyframes spin ${KF}`],
    ['@KEY\\46 RAMES', `@KEY\\46 RAMES spin ${KF}`],
    ['@-webkit-keyframes', `@-webkit-keyframes spin ${KF}`],
    ['@-webkit-\\6b eyframes', `@-webkit-\\6b eyframes spin ${KF}`],
    ['@\\2d webkit-keyframes', `@\\2d webkit-keyframes spin ${KF}`],
    ['@-\\77 ebkit-\\6b eyframes', `@-\\77 ebkit-\\6b eyframes spin ${KF}`],
    ['@font-face', '@font-face { font-family: x; }'],
    ['@font\\2d face', '@font\\2d face { font-family: x; }'],
    ['@\\66 ont-face', '@\\66 ont-face { font-family: x; }'],
    ['@FONT-\\46 ACE', '@FONT-\\46 ACE { font-family: x; }'],
    ['@property', '@property --x { syntax: "*"; inherits: false; }'],
    ['@\\70 roperty', '@\\70 roperty --x { syntax: "*"; inherits: false; }'],
    ['@PROPERT\\59 ', '@PROPERT\\59  --x { syntax: "*"; inherits: false; }'],
  ]) {
    const r = go(outside(rule));
    check(`UI-WEB-84 ${label} may stand outside the block`, accepted(r), `${r.status} ${r.stdout}`);
  }
  // an at-rule that is not one of the three stays a finding whatever its spelling
  for (const [label, rule] of [['@media', '@media print { .chip { margin: 0; } }'], ['@\\6d edia', '@\\6d edia print { .chip { margin: 0; } }'], ['@\\6b eyframesx', `@\\6b eyframesx spin ${KF}`], ['@keyframes-x', `@keyframes-x spin ${KF}`], ['@-\\6b eyframes', `@-\\6b eyframes spin ${KF}`]]) {
    const r = go(outside(rule));
    check(`UI-WEB-84 ${label} outside the block is a finding`, r.status === 1 && r.stdout.includes('at-rule outside the @scope block'), `${r.status} ${r.stdout}`);
  }
}

// ---- the keyword `to`, the attribute name and the value of the root and of the limit, written with an escape ------------------------------
{
  for (const to of ['\\74 o', 'T\\4f', '\\54 \\4f', '\\000074 o', 't\\6f']) {
    const r = go(block({ to }));
    check(`the keyword to written ${to} is the keyword (accepted like the plain block)`, accepted(r), `${r.status} ${r.stdout}`);
  }
  check('the word `tox` is not the keyword: the limit is missing', go(block({ to: 'tox' })).stdout.includes('scope limit is missing'), go(block({ to: 'tox' })).stdout);
  for (const [label, root] of [
    ['an escaped attribute name', '[data\\2d ds="DS-CHIP"], [data\\2d ds^="DS-CHIP@"]'],
    ['an escaped first letter of the attribute name', '[\\64 ata-ds="DS-CHIP"], [\\64 ata-ds^="DS-CHIP@"]'],
    ['an escaped letter in the value', '[data-ds="DS-\\43 HIP"], [data-ds^="\\44 S-CHIP@"]'],
    ['an escaped letter in the prefix operator value', '[data-ds="DS-CHIP"], [data-ds^="DS-CHIP\\40 "]'],
  ]) {
    const r = go(block({ root }));
    check(`the scope root with ${label} is the pair (accepted like the plain root)`, accepted(r), `${r.status} ${r.stdout}`);
  }
  for (const [label, limit] of [['an escaped attribute name', '[data\\2d ds]'], ['an escaped first letter', '[\\64 ata-ds]']]) {
    const r = go(block({ limit }));
    check(`the lower limit with ${label} is [data-ds] (accepted like the plain limit)`, accepted(r), `${r.status} ${r.stdout}`);
  }
  // an escape that names another attribute or another element is still a different root or limit
  check('a root that names another element through an escape is not the pair', go(block({ root: '[data-ds="DS-\\54 AB"], [data-ds^="DS-TAB@"]' })).stdout.includes('scope root'), go(block({ root: '[data-ds="DS-\\54 AB"], [data-ds^="DS-TAB@"]' })).stdout);
  check('a limit that names another attribute through an escape is not [data-ds]', go(block({ limit: '[data\\2d dx]' })).stdout.includes('scope limit'), go(block({ limit: '[data\\2d dx]' })).stdout);
  // the third selector `[data-ds].<root class>` with the attribute name and the class written with escapes
  const thirdRoot = (t) => `${ROOT}, ${t}`;
  check('the plain third selector with the root class of the sample is accepted (control)', accepted(go(block({ root: thirdRoot('[data-ds].chip') }))), go(block({ root: thirdRoot('[data-ds].chip') })).stdout);
  for (const t of ['[data\\2d ds].chip', '[data-ds].\\63 hip', '[\\64 ata-ds].\\63 hip']) {
    const r = go(block({ root: thirdRoot(t) }));
    check(`the third selector ${t} is read as [data-ds].chip (accepted like the plain one)`, accepted(r), `${r.status} ${r.stdout}`);
  }
}

////// ---- the cost: the names above are read in linear time (the cost ratio of tests/lib/cost-ratio-rows.cjs; never a number of milliseconds) -------------
// Each N is the size at which 8 runs of N/8 units cost about 150 ms on the host that wrote the row; `reps` reads of the same input fill the rest.
(async () => {
  const problems = (css) => own.scopeProblems(own.scanCss(css).blocks, 'DS-CHIP').length;
  const PAIR = '([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"])';
  await ratioRows([
    { label: 'an at-keyword of escapes `\\73 ` that is no @scope', n: 8000, reps: 54, build: (m) => `@${'\\73 '.repeat(m)}x { }`, work: problems, expected: () => '2' },
    { label: 'an at-keyword of escapes `\\a` outside the block', n: 8000, reps: 82, build: (m) => `@${'\\a'.repeat(m)} { }`, work: problems, expected: () => '2' },
    { label: '@scope followed by a run of spaces and a root', n: 160000, reps: 17, build: (m) => `@scope${' '.repeat(m)}${PAIR} to ([data-ds]) { }`, work: problems, expected: () => '0' },
    { label: 'an escaped @scope followed by a run of tabs and newlines and a root', n: 80000, reps: 14, build: (m) => `@\\73 cope${'\t\n'.repeat(m)}${PAIR} to ([data-ds]) { }`, work: problems, expected: () => '0' },
    { label: 'a keyword to of escapes', n: 8000, reps: 21, build: (m) => `@scope ${PAIR} ${'\\74 '.repeat(m)}([data-ds]) { }`, work: problems, expected: () => '2' },
    { label: 'a root with escapes in an attribute name', n: 8000, reps: 21, build: (m) => `@scope ([${'\\64 '.repeat(m)}="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) { }`, work: problems, expected: () => '1' },
    { label: 'a root value of escapes `\\44 `', n: 8000, reps: 21, build: (m) => `@scope ([data-ds="${'\\44 '.repeat(m)}"], [data-ds^="DS-CHIP@"]) to ([data-ds]) { }`, work: problems, expected: () => '1' },
    { label: 'a root value of escapes `\\a` that fail to decode into the pair', n: 8000, reps: 21, build: (m) => `@scope ([data-ds="${'\\a'.repeat(m)}!"], [data-ds^="DS-CHIP@"]) to ([data-ds]) { }`, work: problems, expected: () => '1' },
    { label: 'a limit of escapes `\\64 `', n: 8000, reps: 27, build: (m) => `@scope ${PAIR} to ([${'\\64 '.repeat(m)}]) { }`, work: problems, expected: () => '1' },
    { label: 'an at-rule outside the block named by escapes `\\2d `', n: 8000, reps: 81, build: (m) => `@${'\\2d '.repeat(m)}keyframes x { }`, work: problems, expected: () => '2' },
  ], 'UI-WEB-85', check);
  finish('ui-web-css-escape-atrule (the at-keywords, the keyword to, the attribute name and value of the scope root and limit written with a CSS escape are read as the plain spelling, and the cost ratios)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
