// tests/lib/weakened-tests-type-args-cases.cjs — the cases of tests/weakened-tests-type-args.test.sh (fact TOOL-TEST-2):
// test calls with type arguments, above all the tagged table. Node core only.

'use strict';

const path = require('path');
const { reached } = require('./case-guard.cjs');
const { check, eq, finish } = require('./ui-assert.cjs');
const { costRatio } = require('./cost-ratio.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const { compare, parseConfig } = require(path.join(REPO, 'tooling', 'weakened-tests.cjs'));
const { readTestFile } = require(path.join(REPO, 'tooling', 'weakened-tests-read.cjs'));

const CONFIG = parseConfig('{"testFiles": ["**/*.test.ts", "**/*.test.tsx"]}');
const lines = (...l) => `${l.join('\n')}\n`;
const read = (name, text) => readTestFile(name, Buffer.from(text), CONFIG);
const names = (text, name) => read(name || 'a.test.ts', text).filter((n) => !n.suite).map((c) => c.fullName).join(' | ');
const short = (base, head) => compare([{ path: 'a.test.ts', base: Buffer.from(base), head: Buffer.from(head) }], CONFIG)
  .map((f) => `${f.kind} ${f.name}`).sort().join(' | ');

// ---- the tagged table ---------------------------------------------------------------------------------------------------------
const TYPES = {
  'one name': 'T',
  nested: 'A<B>',
  'closing twice': 'A<B<C>>',
  'closing three times': 'A<B<C<D>>>',
  commas: 'Record<string, number>, U',
  'a function type': '(a: number, b?: string) => Promise<void>',
  'a generic function type': '<U = string>(a: U) => U',
  'an object type': '{ a: number; b: { c: string }; d(): void }',
  'a mapped type': '{ readonly [K in keyof T]-?: T[K] }',
  'a string that holds >': "{ a: '>' | \">>\"; b: `x>${string}` }",
  'comments and line breaks': '\n  // > a row (\n  {\n    a: number /* > */\n    b: string\n  }\n',
  'a long object type': `{ ${Array.from({ length: 60 }, (_, i) => `f${i}: number`).join('; ')} }`,
};
for (const [label, type] of Object.entries(TYPES)) {
  for (const file of ['a.test.ts', 'a.test.tsx']) {
    eq(`TOOL-TEST-2 a tagged table with type arguments, ${label}, ${file}`, 'x | after',
      names(lines(`test.each<${type}>\`a\`('x', () => { expect(1); });`, "it('after', () => {});"), file));
  }
}
eq('TOOL-TEST-2 a table on a suite, a skipped one, and type arguments after a condition', 's > x | y | z', names(lines(
  "describe.each<T>`a`('s', () => { it('x', () => {}); });",
  "test.skip.each<T>`a`('y', () => {});",
  "it.skipIf(ci).each<T>`a`('z', () => {});",
)));

// ---- the forms with parentheses -----------------------------------------------------------------------------------------------
const OBJECT = '{ a: number; b: string }';
eq('TOOL-TEST-2 a table in parentheses and a call, with an object type', 'x | y', names(lines(
  `test.each<${OBJECT}>([{ a: 1, b: '' }])('x', () => {});`,
  `test<${OBJECT}>('y', () => {});`,
)));
eq('TOOL-TEST-2 type arguments after the table', 'x %s', names("test.each([1, 2])<number>('x %s', (n) => {});"));
eq('TOOL-TEST-2 an assertion whose type argument is an object type counts', '1',
  read('a.test.ts', `it('a', () => { assertType<${OBJECT}>(v); });`).map((c) => c.assertions).join());

// ---- what the check reports ---------------------------------------------------------------------------------------------------
const OTHER = "it('other', () => { expect(2); });";
for (const [call, skipped] of [['test.each', 'test.skip.each'], ['it.each', 'it.skip.each']]) {
  const one = (head, body) => `${head}<${OBJECT}>\`a\`('x', () => { ${body} });`;
  const base = lines(one(call, 'expect(1);'), OTHER);
  eq(`TOOL-TEST-2 a deleted ${call} table is named`, 'gone x', short(base, lines(OTHER)));
  eq(`TOOL-TEST-2 a skipped ${call} table is named`, 'mark x', short(base, lines(one(skipped, 'expect(1);'), OTHER)));
  eq(`TOOL-TEST-2 a ${call} table without its assertion is named`, 'assertions x', short(base, lines(one(call, ''), OTHER)));
}
{
  const suite = (head) => lines(`${head}<T>\`a\`('s', () => { it('x', () => { expect(1); }); });`, OTHER);
  eq('TOOL-TEST-2 a skipped describe.each table is named', 'mark s', short(suite('describe.each'), suite('describe.skip.each')));
  eq('TOOL-TEST-2 a deleted describe.each table is named', 'gone s > x', short(suite('describe.each'), lines(OTHER)));
}

// ---- a comparison and a shift stay what they are ------------------------------------------------------------------------------
for (const [label, text] of [
  ['a comparison', 'test.each < b;'],
  ['a comparison before a template', 'test.each < b; c > `t`;'],
  ['two comparisons with an operator between them and a template', "test.each < b && c > `t`('n', f);"],
  ['two comparisons with a product between them and a template', "test.each < b * c > `t`('n', f);"],
  ['a shift', "test.each << 2 > `t`('n', f);"],
  ['a comparison inside brackets', "g(test.each < b) > `t`('n', f);"],
  ['greater or equal', "test.each < b >= `t`('n', f);"],
  ['type arguments with no table and no call', 'const e = test.each<T>;'],
]) {
  eq(`TOOL-TEST-2 ${label} declares no case`, 'real', names(lines(text, "it('real', () => {});")));
}

// ---- linear time --------------------------------------------------------------------------------------------------------------
async function scale() {
  // every `<` stays open to the end of the file: a scan from each of them to the end grows with the square of the count
  const texts = new Map();
  const textOf = (m) => {
    if (!texts.has(m)) texts.set(m, Buffer.from(`${'test.each<a,\n'.repeat(m)}b\n`));
    return texts.get(m);
  };
  const measure = (m) => {
    const bytes = textOf(m);
    const from = process.cpuUsage();
    readTestFile('a.test.ts', bytes, CONFIG);
    const used = process.cpuUsage(from);
    return used.user + used.system;
  };
  const { ratio, whole, parts } = await costRatio(measure, 16000, 8, 3);
  check('TOOL-TEST-2 many `each<` are read in linear time', ratio < 3, `ratio ${ratio.toFixed(2)}: ${whole} us against ${parts} us`);
}

scale().then(() => {
  reached();
  finish('weakened-tests-type-args');
});
