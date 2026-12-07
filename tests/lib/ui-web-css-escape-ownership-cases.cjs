// tests/lib/ui-web-css-escape-ownership-cases.cjs — the cases of tests/ui-web-class-ownership.test.sh for how the class-ownership scanner
// (stack/ui-web/tooling/ui-web-class-ownership.cjs, facts UI-WEB-74 and the facts of the scope rule, the class a rule names being the unit of UI-WEB-74 and
// UI-WEB-77) reads a CSS escape and CSS white space: the class that an out-of-range hex escape names (U+FFFD, as in the attribute reader of
// UI-WEB-261 and UI-WEB-265), the one white space that ends a hex escape, U+00A0 as a character of an identifier, the lines of a file with CR,
// FF or CRLF line ends, and the guard against a hang on a long white-space run and on repeated escapes. The helpers are those of
// tests/lib/ui-web-class-ownership-cases.cjs, whose fixture of three neutral elements it repeats. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-web', 'tooling');
const SCRIPT = path.join(TOOLING, 'ui-web-class-ownership.cjs');
const own = require(SCRIPT);

// An element lives in its entity folder (the per-entity layout): passport, stylesheet and sample in its design subfolder.
const spec = (id, lower, extraStyles) => ({
  level: 'base', id, version: 1, sizes: [], variants: [],
  states: [{ name: 'default', sample: `src/ui/base/controls/${lower}/design/samples/default.html` }],
  events: [], textSlots: [], styles: [`src/ui/base/controls/${lower}/design/${lower}.css`].concat(extraStyles || []),
});

// the one scope block every element stylesheet lives in.
// `third` is the root class of the optional third selector `[data-ds].<root class>`.
const scoped = (id, css, third) => `@scope ([data-ds="${id}"], [data-ds^="${id}@"]${third ? `, [data-ds].${third}` : ''}) to ([data-ds]) {\n${css}${css.endsWith('\n') ? '' : '\n'}}\n`;
// The elements whose stylesheet the project() helper wraps with a third selector: DS-INPUT is extended.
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

// ---- UI-WEB-77: the class that a hex escape names, and the white space of CSS --------------------------------------------------------------------
{
  // A hex escape of 0, of a surrogate or above U+10FFFF is U+FFFD, the same class as `\fffd`; U+10FFFF is the last character.
  const named = (sel) => JSON.stringify(own.classesOf(sel));
  const fffd = named('.\\fffd x');
  eq('UI-WEB-77 the escape fffd names the class U+FFFD and x', JSON.stringify(['�x']), fffd);
  for (const hex of ['d800', 'dfff', '0', '000000', '110000', 'ffffff']) {
    eq(`UI-WEB-77 the class named by the escape \\${hex} is the class named by \\fffd`, fffd, named(`.\\${hex} x`));
  }
  eq('UI-WEB-77 the escape 10ffff names U+10FFFF', JSON.stringify(['\u{10ffff}x']), named('.\\10ffff x'));

  // The white space of CSS is space, tab and newline (a carriage return and a form feed are newlines): one of them ends a hex escape,
  // and U+00A0 is no white space but a character of an identifier.
  const form = (css) => go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': css }));
  const owned = (r) => r.status === 1 && ownership(r).length === 1 && ownership(r)[0].includes('owned by DS-CHIP');
  for (const [label, eol] of [['a carriage return', '\r'], ['a form feed', '\f'], ['a carriage return and a newline', '\r\n']]) {
    check(`UI-WEB-77 ${label} ends the hex escape of a class: .\\63<it>hip is the class chip of DS-CHIP`, owned(form(`.sheet-block .\\63${eol}hip { margin: 0; }`)), form(`.sheet-block .\\63${eol}hip { margin: 0; }`).stdout);
  }
  check('UI-WEB-77 U+00A0 after a class is a part of the class: .chip<NBSP> is not the class chip', ownership(form('.sheet-block .chip  { margin: 0; }')).length === 0, form('.sheet-block .chip  { margin: 0; }').stdout);
  check('UI-WEB-77 U+00A0 inside a class is kept: .chip<NBSP>x is not the class chip', ownership(form('.sheet-block .chip x { margin: 0; }')).length === 0);
  // the lines of the blocks do not move with the line ends of the file
  const linesOf = (css) => JSON.stringify(own.scanCss(css).blocks.map((b) => b.line));
  eq('UI-WEB-85 the lines of the blocks of a file with CRLF line ends are the lines of the same file with LF', linesOf('a { }\nb { }\nc { }\n'), linesOf('a { }\r\nb { }\r\nc { }\r\n'));
  eq('UI-WEB-85 a form feed alone moves no line number (an editor starts no line at it; a carriage return alone does, see ui-web-lone-cr-lines-cases.cjs)', JSON.stringify([1, 1, 1]), linesOf('a { }\fb { }\fc { }\f'));
  eq('UI-WEB-85 a block that starts with U+00A0 on the first line is on line 1: the character is no white space', JSON.stringify([1]), linesOf(' \na { }\n'));
  let unquoted = 'no error';
  try { own.scanCss('a { background: url( "a)b") }\n'); } catch (e) { unquoted = e instanceof own.ParseError ? 'ParseError' : String(e); }
  eq('UI-WEB-77 U+00A0 before a quote in url( ) is no white space: the url is unquoted and ends at the first parenthesis, a quote is left open', 'ParseError', unquoted);
  // the scope rule reads the white space of CSS only: U+00A0 in the root or in the limit is a character that makes it another selector
  const scopeSheet = (afterRoot, limit) => `@scope ([data-ds="DS-SHEET-BLOCK"], [data-ds^="DS-SHEET-BLOCK@"]${afterRoot}) to (${limit}) {\n.sheet-block { margin: 0; }\n}\n`;
  const scopeFindings = (css) => lines(go(project({ 'src/ui/base/controls/sheet-block/design/sheet-block.css': raw(css) }))).filter((l) => l.startsWith('SCOPE'));
  eq('UI-WEB-86 the plain scope block has no finding (control)', 0, scopeFindings(scopeSheet('', '[data-ds]')).length);
  eq('UI-WEB-86 U+00A0 before the comma of the root pair is no white space: the root is not the pair, one finding', 1, scopeFindings('@scope ([data-ds="DS-SHEET-BLOCK"] , [data-ds^="DS-SHEET-BLOCK@"]) to ([data-ds]) {\n.sheet-block { margin: 0; }\n}\n').length);
  eq('UI-WEB-86 U+00A0 between the root and to is no white space: the limit is missing', true, scopeFindings('@scope ([data-ds="DS-SHEET-BLOCK"], [data-ds^="DS-SHEET-BLOCK@"]) to ([data-ds]) {\n.sheet-block { margin: 0; }\n}\n').length > 0);
  eq('UI-WEB-86 U+00A0 between to and the limit is no white space: the limit is missing', true, scopeFindings('@scope ([data-ds="DS-SHEET-BLOCK"], [data-ds^="DS-SHEET-BLOCK@"]) to ([data-ds]) {\n.sheet-block { margin: 0; }\n}\n').length > 0);
  eq('UI-WEB-86 U+00A0 after the root pair, inside the parentheses, is no white space: the root is not the pair, one finding', 1, scopeFindings(scopeSheet(' ', '[data-ds]')).length);
  eq('UI-WEB-86 U+00A0 before the lower limit is no white space: the limit is not [data-ds], one finding', 1, scopeFindings(scopeSheet('', ' [data-ds]')).length);
  eq('UI-WEB-85 the blocks of a file with U+00A0 in a prelude keep the character', JSON.stringify(['a b']), JSON.stringify(own.scanCss('a b { }\n').blocks.map((b) => b.prelude)));
}

// ---- UI-WEB-77: a stylesheet that is made to be slow to scan is scanned in linear time (a guard against a hang, not a benchmark) ------------------------
(async () => {
  // The cost ratio (tests/lib/cost-ratio-rows.cjs) and no time in milliseconds, which a loaded runner moves by a factor of 10 and more. Each N is
  // the size at which 8 runs of N/8 units cost at least 150 ms on the host that wrote the row.
  await ratioRows([
    { label: 'a run of spaces between two selectors', n: 160000, reps: 80, build: (m) => '.a' + ' '.repeat(m) + '.b { color: red }', work: (css) => JSON.stringify(own.scanCss(css).blocks.map((b) => b.prelude)), expected: () => JSON.stringify(['.a .b']) },
    { label: 'a run of tabs and newlines between two selectors', n: 100000, reps: 60, build: (m) => '.a' + '\t\n'.repeat(m) + '.b { }', work: (css) => JSON.stringify(own.scanCss(css).blocks.map((b) => b.prelude)), expected: () => JSON.stringify(['.a .b']) },
    { label: 'a third selector of escapes `\\a` and a stray character', n: 128000, reps: 7, build: (m) => `@scope ([data-ds="X"], [data-ds^="X@"], [data-ds].${'\\a'.repeat(m)}!) to ([data-ds]) { }`, work: (css) => String(own.scanCss(css).blocks.length), expected: () => '1' },
    { label: 'a third selector of escapes of 7 hex digits and a stray character', n: 48000, reps: 8, build: (m) => `@scope ([data-ds="X"], [data-ds^="X@"], [data-ds].${'\\aaaaaaa'.repeat(m)}!) to ([data-ds]) { }`, work: (css) => String(own.scanCss(css).blocks.length), expected: () => '1' },
    // The old comment of this row says that a greedy match is fast on any code: the row is a guard of the answer and of the linear cost, not one the old code failed.
    { label: 'a class of escapes `\\a` in a selector', n: 112000, reps: 11, build: (m) => `.${'\\a'.repeat(m)}x .y`, work: (css) => JSON.stringify(own.classesOf(css)), expected: (m) => JSON.stringify([`${'\n'.repeat(m)}x`, 'y']) },
  ], 'UI-WEB-77', check);

  finish('ui-web-css-escape-ownership (the class that an out-of-range hex escape names, the white space that ends a hex escape, U+00A0 as a character of an identifier, the lines of a file with CR, FF or CRLF line ends, and the guards against a hang)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
