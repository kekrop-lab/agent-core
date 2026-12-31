// tests/lib/ui-linkage-quoted-names-cases.cjs — the cases of tests/ui-linkage-quoted-names.test.sh (facts UI-LNK-13, UI-ANG-29,
// UI-RCT-38): the name of an import or export may be a string (ES2022), and the module of such a statement is read as that of any other.
// The readers of the linkage and of the cycle rule take a time linear in the text. Node core only.

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
require('./case-guard.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const LINKAGE = path.resolve(__dirname, '..', '..', 'stack', 'ui', 'tooling', 'ui-linkage.cjs');
const { specifiersOf } = require(LINKAGE);
const { analyze } = require(path.join(path.dirname(LINKAGE), 'ui-story-parameters.cjs'));
const { moduleSpecifiers } = require(path.join(path.dirname(LINKAGE), 'ui-composition.cjs'));
const NO_CYCLE = path.resolve(path.dirname(LINKAGE), '..', '..', 'ui-web', 'tooling', 'ui-web-no-cycle.mjs');

const read = (text) => specifiersOf(text).sort().join(' ');

// ---- the forms the grammar allows --------------------------------------------------------------------------------
for (const [what, text] of Object.entries({
  'a quoted name in the braces of an import': 'import { "a b" as x } from "./y"',
  'a single-quoted one': "import { 'a b' as x } from './y'",
  'a quoted name after * as of an export': 'export * as "a b" from "./y"',
  'the same with no space': "export*as'a b'from'./y'",
  'a quoted name given by a re-export': 'export { x as "a b" } from "./y"',
  'a quoted name re-exported as it is': 'export { "a b" } from "./y"',
  'two quoted names': 'export { "a b" as \'c d\' } from "./y"',
  'a default binding before the braces': 'import d, { "a b" as x } from "./y"',
  'a type-only import': 'import type { "a b" as X } from "./y"',
  'a type-only export of a namespace': 'export type * as "a b" from "./y"',
  'a name that holds a semicolon, a brace, a quote and the word from': 'import { "; } it\'s from" as x } from "./y"',
  'an escaped quote in a name': 'import { "a\\"b" as x } from "./y"',
  'comments around a quoted name': "import /* it's */ {\n  // the card's; }\n  \"a b\" /* ; */ as x,\n} /* ' */ from // ;\n './y';",
  'comments around * as': 'export /* \' */ * /* ; */ as // "\n "a b" /* ; */ from "./y"',
})) {
  eq(`UI-LNK-13 ${what}`, './y', read(text));
}

// ---- what was read before is read as before ----------------------------------------------------------------------
eq('UI-LNK-13 a side-effect import with a statement after it', './a ./b', read("import './a'\nexport { \"x y\" } from './b'"));
eq('UI-LNK-13 two statements on one line', './a ./b', read('import { "a b" as x } from "./a"; export * as "c d" from "./b";'));
eq('UI-LNK-13 a string that holds the word from is no import', '', read("export const a = { b: 'from', c: \"./y\" };"));
eq('UI-LNK-13 braces of a declaration that hold strings are no import', '', read('export const a = { "b c": 1 };\nconst from = "./y";'));
eq('UI-LNK-13 an export of local names takes no module of the next line', '', read('export { a as "b c" };\nconst s = "./y";'));

// ---- the module is composed --------------------------------------------------------------------------------------
{
  const root = tmp('ui-linkage-quoted');
  const passport = (name) => {
    const dir = `src/ui/base/controls/ds-${name}/design`;
    put(root, `${dir}/ds-${name}.css`, 'x\n');
    put(root, `${dir}/samples/default.html`, `<div data-ds="DS-${name.toUpperCase()}@1">x</div>\n`);
    put(root, `${dir}/ds-${name}.json`, { level: 'base', id: `DS-${name.toUpperCase()}`, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/samples/default.html` }], events: [], textSlots: [], styles: [`${dir}/ds-${name}.css`] });
  };
  const component = (name, body) => put(root, `src/c/${name}.ts`, `// implements DS-${name.toUpperCase()}@1\n${body}\n`);
  for (const name of ['card', 'one', 'two', 'three', 'four']) passport(name);
  component('card', 'import { "a b" as x } from "./one";\nexport * as "c d" from "./two";\nexport { y as "e f" } from "./three";\nimport { "g h" as z } from "./helper";');
  component('one', 'export const x = 1;');
  component('two', 'export const x = 1;');
  component('three', 'export const y = 1;');
  component('four', 'export const z = 1;');
  put(root, 'src/c/helper.ts', 'export { z as "g h" } from "./four";\n');
  const r = run(LINKAGE, ['--root', root, 'map']);
  check('UI-LNK-13 the map of the fixture is written', r.status === 0, `status ${r.status}: ${r.stderr}`);
  if (r.status === 0) {
    const card = JSON.parse(r.stdout).components['src/c/card.ts'];
    eq('UI-LNK-13 a component reached only through such a statement is in composes', 'src/c/four.ts src/c/one.ts src/c/three.ts src/c/two.ts', card.composes.join(' '));
  }
}

// ---- the token reader of a stories file ----------------------------------------------------------------------
for (const [what, clause] of [['alone', '{ "a b" as x }'], ['before another name', '{ "a b" as y, x }'], ['after a default binding', 'd, { "a b" as x }']]) {
  eq(`UI-AFF-47 a name bound by an import with a quoted name, ${what}, is a re-export when exported`, true, analyze(`import ${clause} from './y';\nexport { x };\n`).reexports);
}

// ---- the JSX scan, whose specifiers the cycle rule of React adds --------------------------------------------------
eq('UI-RCT-38 the JSX scan reads a quoted name after * as', './y', moduleSpecifiers('export * as "a b" from "./y";\n', true).map((m) => m.source).join(' '));

// ---- the cycle rule ------------------------------------------------------------------------------------------------
// The feature 'one' imports 'two' by a plain statement; the way back is the statement of the case alone.
function cycles({ noCycleRule }) {
  for (const [fact, prefix] of [['UI-ANG-29', 'angular-boundaries'], ['UI-RCT-38', 'react-boundaries']]) {
    for (const [what, back] of [['a quoted name in the braces of an import', 'import { "a b" as x } from \'../one/a\';'], ['export * as a quoted name', 'export * as "a b" from \'../one/a\';']]) {
      const root = tmp('ui-no-cycle-quoted');
      const first = "import { b } from '../two/b';\nexport const a = b;\n";
      put(root, 'src/features/one/a.ts', first);
      put(root, 'src/features/two/b.ts', [back, 'export const b = 1;', ''].join('\n'));
      const reports = [];
      const rule = noCycleRule({ prefix, sourceFile: /\.tsx?$/ });
      const visitor = rule.create({ cwd: root, filename: path.join(root, 'src', 'features', 'one', 'a.ts'), options: [{ features: 'src/features' }], sourceCode: { text: first }, report: (r) => reports.push([r.messageId, r.data.cycle].join(' ')) });
      visitor.Program({});
      eq([fact, 'a cycle that closes only through', what, 'is reported'].join(' '), 'featureCycle one -> two -> one', reports.join('; '));
    }
  }
}

// ---- what the cycle rule read before is read as before -------------------------------------------------------------
function cycleSpecifiers({ specifiersOf: ofRule }) {
  const names = (text) => ofRule(text).sort().join(' ');
  eq('UI-ANG-29 every form of a quoted name gives its module', './a ./b ./c ./d', names('import d, { "x y" as x } from "./a";\nimport type { "x y" as y } from "./b";\nexport type * as "x y" from "./c";\nexport { z as "x y" } from "./d";'));
  eq('UI-ANG-29 an import in a comment or a string is still none', '', names('// import { "a b" as x } from "./a";\n/* export * as "a b" from "./b" */\nconst s = \'import { "a b" as x } from "./c"\';'));
  eq('UI-ANG-29 an export of local names takes no module of the next line', '', names('export { a as "b c" };\nconst s = "./y";'));
}

// ---- the match stays linear ----------------------------------------------------------------------------------------
const scan = (text) => moduleSpecifiers(text, true).map((m) => m.source).join(' ');
const row = (label, n, reps, build, answer, work = read) => ({ label, n, reps, build, work, expected: () => answer });
const rows = [
  row('quoted names in braces that close', 16000, 27, (u) => 'import {' + ' "a b" as x,'.repeat(u) + ' } from "./y"', './y'),
  row('quoted names in braces that never close', 16000, 22, (u) => 'import {' + ' "a b" as x,'.repeat(u), ''),
  row('comments between quoted names in braces that never close', 16000, 17, (u) => 'import {' + ' /* \' */ "a" as x, // "\n'.repeat(u), ''),
  row('an unterminated name full of escapes', 64000, 24, (u) => 'import { "' + '\\"'.repeat(u), ''),
  row('a statement start in every string', 16000, 8, (u) => '"import{",'.repeat(u), ''),
  row('a quoted namespace name with no from, again and again', 16000, 6, (u) => 'export * as "a b" '.repeat(u), ''),
  row('white space and comments before braces that never come', 16000, 33, (u) => 'import ' + '/**/ '.repeat(u) + 'x', ''),
  row('import words with nothing behind them', 16000, 7, (u) => 'import\n'.repeat(u), ''),
  row('export words with nothing behind them', 16000, 11, (u) => 'export '.repeat(u), ''),
  row('a commented-out list of imports', 16000, 6, (u) => '// import a\n'.repeat(u), ''),
  row('a commented-out list of braces that never close', 16000, 7, (u) => '// import {\n'.repeat(u), ''),
  row('a from in every commented-out line', 16000, 6, (u) => '// import from\n'.repeat(u), ''),
  row('import words joined into one run', 16000, 11, (u) => 'import-'.repeat(u), ''),
  // many keywords, each in front of the same name that never closes: every quote behind a backslash is a start inside it
  row('a name that never closes behind many keywords', 8000, 10, (u) => 'import {x\\"'.repeat(u), ''),
  row('a single-quoted name that never closes behind many keywords', 8000, 16, (u) => "import {x\\'".repeat(u), ''),
  row('a name that closes at the end of many keywords', 8000, 16, (u) => 'import {x\\"'.repeat(u) + '"', ''),
  // the JSX scan of the composition, whose specifiers the cycle rule of React adds
  row('the JSX scan: import words and names with no from', 2000, 15, (u) => 'import a '.repeat(u), '', scan),
  row('the JSX scan: import words and commas with no from', 2000, 13, (u) => 'import a, '.repeat(u), '', scan),
  row('the JSX scan: braces closed that were never opened', 2000, 17, (u) => 'import } '.repeat(u), '', scan),
];
const ruleRows = (work) => [
  row('the cycle rule: import words with nothing behind them', 16000, 32, (u) => 'import\n'.repeat(u), '', work),
  row('the cycle rule: import words joined into one run', 16000, 42, (u) => 'import-'.repeat(u), '', work),
  row('the cycle rule: braces that never close', 16000, 42, (u) => 'import {'.repeat(u), '', work),
];

const done = () => finish('ui-linkage and the cycle rule, quoted import and export names');
(async () => {
  const rule = await import(pathToFileURL(NO_CYCLE).href);
  cycles(rule);
  cycleSpecifiers(rule);
  await ratioRows(rows, 'UI-LNK-13 linear', check);
  await ratioRows(ruleRows((text) => rule.specifiersOf(text).join(' ')), 'UI-ANG-29 linear', check);
})().then(done, (e) => { check('UI-LNK-13 the cases ran to the end', false, e.message); done(); });
