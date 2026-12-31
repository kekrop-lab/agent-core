// tests/lib/weakened-tests-cases.cjs — the cases of tests/weakened-tests.test.sh (facts TOOL-TEST-1 to TOOL-TEST-15): the
// reader of both forms, the findings between two versions of a set of test files, the reason lines, the command over a real
// git history and the job fragment. The last part is a generator: random test files, random edits of known meaning. Node core
// only; git in scratch directories.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, run: node, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(REPO, 'tooling', 'weakened-tests.cjs');
const { run, compare, applyReasons, parseConfig, globToRegExp } = require(SCRIPT);
const { readTestFile } = require(path.join(REPO, 'tooling', 'weakened-tests-read.cjs'));

const CONFIG = parseConfig('{"testFiles": ["**/*.test.js", "**/*Test.java"]}');
const lines = (...l) => `${l.join('\n')}\n`;
const read = (name, text, config) => readTestFile(name, Buffer.from(text), config || CONFIG);
const cases = (name, text, config) => read(name, text, config).filter((n) => !n.suite);
const names = (name, text, config) => cases(name, text, config).map((c) => c.fullName).join(' | ');
const unreadableAt = (name, content) => {
  try { readTestFile(name, Buffer.from(content), CONFIG); return 'read'; } catch (e) { return `${e.constructor.name}:${e.line}`; }
};
// the findings between two maps path -> text, as "kind name" strings
const findingsOf = (base, head, config) => {
  const paths = [...new Set([...Object.keys(base), ...Object.keys(head)])].sort();
  const files = paths.filter((p) => base[p] !== head[p]).map((p) => ({
    path: p, base: base[p] === undefined ? null : Buffer.from(base[p]), head: head[p] === undefined ? null : Buffer.from(head[p]),
  }));
  return compare(files, config || CONFIG);
};
const short = (list) => list.map((f) => `${f.kind} ${f.name}`).sort().join(' | ');

// ---- TOOL-TEST-1: the config -------------------------------------------------------------------------------------------------
{
  const refused = (label, text, re) => {
    let message = 'accepted';
    try { parseConfig(text); } catch (e) { message = e.message; }
    check(`TOOL-TEST-1 ${label} is refused`, re.test(message), message);
  };
  refused('text that is no JSON', '{', /is not JSON/);
  refused('a list', '[]', /must be a JSON object/);
  refused('null', 'null', /must be a JSON object/);
  refused('an unknown key', '{"testFiles":["a"],"tests":[]}', /unknown key "tests"/);
  refused('a string for a list', '{"testFiles":"a"}', /"testFiles" must be a list/);
  refused('a number in a list', '{"testFiles":["a"],"marks":[1]}', /"marks" must be a list/);
  refused('no testFiles', '{}', /"testFiles" is required/);
  refused('an empty testFiles', '{"testFiles":[]}', /"testFiles" is required/);
  eq('TOOL-TEST-1 a set list replaces its default', 'check', parseConfig('{"testFiles":["a"],"testCalls":["check"]}').testCalls.join());
  eq('TOOL-TEST-1 an unset list keeps its default', 'describe,fdescribe,xdescribe,test.describe', parseConfig('{"testFiles":["a"]}').suiteCalls.join());
  const glob = (p, s) => globToRegExp(p).test(s);
  check('TOOL-TEST-1 ** stands for no directory too', glob('**/*.test.js', 'a.test.js') && glob('**/*.test.js', 'a/b/c.test.js') && glob('src/**/*.js', 'src/a.js'));
  check('TOOL-TEST-1 * stays within one name', glob('src/*.js', 'src/a.js') && !glob('src/*.js', 'src/b/a.js') && !glob('*.js', 'src/a.js'));
  check('TOOL-TEST-1 a trailing ** is everything below, and a dot is a dot', glob('test/**', 'test/a/b') && !glob('test/**', 'tests/a') && !glob('a.js', 'abjs') && glob('a+(b).js', 'a+(b).js'));
}

// ---- TOOL-TEST-2: the call form ----------------------------------------------------------------------------------------------
eq('TOOL-TEST-2 calls, modifiers, tables, computed names and nested suites', "a > b > one | a > b > two ${x} | a > b > adds %s | a > b > t $a | a > b > name + 'x' | a > last one | top", names('a.test.ts', lines(
  "describe('a', () => {",
  '  describe(`b`, () => {',
  "    it('one', () => {});",
  '    test(`two ${x}`, () => {});',
  "    it.each([[1, 2], [3, 4]])('adds %s', (a, b) => {});",
  '    it.each`',
  '      a    | b',
  '      ${1} | ${2}',
  "    `('t $a', ({ a }) => {});",
  '    it(name +',
  "       'x', () => {});",
  '  });',
  "  it.concurrent.skip('last   one', function () {});",
  '});',
  "test<Row>('top', async () => {});",
)));
eq('TOOL-TEST-2 a member call, a hook, a step and a method are neither cases nor suites', 'real', names('a.test.js', lines(
  "re.test('x'); test.step('s', () => {}); beforeEach(() => {}); this.it('no', f); obj?.test('no', f);",
  "function test(name) {} const o = { it(x) { return x; } }; test.describe.configure({ mode: 'serial' }); test.slow();",
  "it('real', () => {});",
)));
eq('TOOL-TEST-2 test.describe and its modifiers are suites by default', 'a > x | b > x | c > x | d > x | e > x | f > x.y', names('a.test.ts', lines(
  "test.describe('a', () => { test('x', async () => {}); });",
  "test.describe.skip('b', () => { test.fixme('x', async () => {}); });",
  "test.describe.only('c', () => { test.only('x', async () => {}); });",
  "test.describe.parallel('d', () => { test.parallel('x', async () => {}); });",
  "test.describe.serial.only('e', () => { test.serial('x', async () => {}); });",
  "test.describe.fixme('f', () => { test('x.y', async () => {}); });",
)));
eq('TOOL-TEST-2 a configured dotted suite name replaces the default', 's > x', names('a.test.js', "spec.group('s', () => { it('x', () => {}); });", { ...CONFIG, suiteCalls: ['spec.group'] }));
eq('TOOL-TEST-2 comments, strings, regular expressions, templates and divisions hide no case and declare none', 'a | b | c', names('a.test.js', lines(
  "// it('in a line comment', () => {});",
  "/* describe('in a block comment', () => { */",
  'const s = "it(\'in a string\', () => {})"; const t = `it(\'in a template\', ${x ? `it(${1})` : "}"})`;',
  "const r = /it\\('x'\\)[/{]/g; const d = total / 2 / count; if (x) /\\{/.test(y);",
  "it('a', () => { const q = a! / 2; i++ / 2; });",
  'const u = url.match(/\\/\\*/);',
  'function f() { return !/^\\s*\\)/.test(x) || !!/[(]/.test(y); }',
  "it('b', () => {});",
  "it('c', () => {});",
)));
eq('TOOL-TEST-2 the text between JSX tags is not code', 'renders | next', names('a.test.tsx', lines(
  "it('renders', () => {",
  "  render(<App title=\"it's\" {...rest} on={() => 1}>don't // stop, {count} it('no', () => {}) <b>`</b><></></App>);",
  '  const g = <T,>(v: T) => v; const h = useRef<HTMLDivElement>(null); const w = a < b && c > d;',
  '  return <input value={`${x}`} />;',
  '});',
  "it('next', () => {});",
)));
eq('TOOL-TEST-2 a generic call signature is no JSX', 'x', names('a.test.tsx', lines('interface A { <T>(x: T): T }', "it('x', () => {});")));
{
  const java = lines(
    'package p;',
    'import org.junit.jupiter.api.Test;',
    'class OuterTest {',
    '  private static final String JSON = """',
    '      @Test void not() { \\""" }',
    '      """;',
    '  @Mock Repository repository = mock();',
    "  @BeforeEach void setUp() { open('{'); }",
    '  @Test',
    '  void first() throws Exception {}',
    '  @org.junit.jupiter.api.Test public void second() {}',
    '  @ParameterizedTest(name = "{0}: {1}")',
    '  @ValueSource(strings = {"a", "b"})',
    '  <T> void third(List<T> value) {}',
    '  @Nested',
    '  class Inner {',
    '    @RepeatedTest(3) void fourth() {}',
    '    record Point(int x, int y) {',
    '      @TestFactory Stream<DynamicTest> fifth() { return null; }',
    '    }',
    '  }',
    '  @TestTemplate void sixth() {}',
    '  void helper() {}',
    '}',
  );
  eq('TOOL-TEST-2 annotated methods, their classes as suites; text blocks and annotation arguments are no code',
    'OuterTest > first | OuterTest > second | OuterTest > third | OuterTest > Inner > fourth | OuterTest > Inner > Point > fifth | OuterTest > sixth',
    names('OuterTest.java', java));
  eq('TOOL-TEST-2 the line of a case', '10,11,14', cases('OuterTest.java', java).slice(0, 3).map((c) => c.line).join());
}

// ---- TOOL-TEST-3: assertions -------------------------------------------------------------------------------------------------
{
  const count = (body) => cases('a.test.js', lines("it('a', () => {", body, '});'))[0].assertions;
  eq('TOOL-TEST-3 a chain on one matching call counts once', 1, count('expect(a).not.toBe(b);'));
  eq('TOOL-TEST-3 a part of a dotted name matches, a trailing * matches a beginning', 3, count('assert.equal(a, b); assertThat(x); chai.assert.ok(y);'));
  eq('TOOL-TEST-3 verify and fail are assertions, a chain after verify is not another', 2, count('verify(m).called(1); fail("x");'));
  eq('TOOL-TEST-3 text in comments and strings is no call', 0, count('// expect(a)\n /* fail() */ log("expect(a)", `verify(x)`);'));
  eq('TOOL-TEST-3 a call inside a template substitution counts', 1, count('log(`a ${expect(b)} c`);'));
  eq('TOOL-TEST-3 a call with type arguments counts', 1, count('assertType<Row>(x);'));
  eq('TOOL-TEST-3 only the body of the case is counted', '1', cases('a.test.js', lines('function helper() { expect(1); }', 'beforeEach(() => expect(2));', "it('a', () => { expect(3); });")).map((c) => c.assertions).join());
  eq('TOOL-TEST-3 the configured list replaces the default', '1', cases('a.test.js', "it('a', () => { expect(1); check(2); });", { ...CONFIG, assertions: ['check'] }).map((c) => c.assertions).join());
}

// ---- TOOL-TEST-4, TOOL-TEST-5: matching and findings, in both forms -----------------------------------------------------------
const JS = (...body) => lines("describe('s', () => {", ...body, '});');
const one = (name, extra) => `  it('${name}', () => { const value = load(one, two); expect(value.first).toEqual(3); expect(value.second).toEqual(4); ${extra || ''}});`;
const two = "  it('two', () => { expect(other).toBe(true); });";
const lessOne = one('one').replace('expect(value.second).toEqual(4); ', '');
eq('TOOL-TEST-5 a gone case', 'gone s > one', short(findingsOf({ 'a.test.js': JS(one('one'), two) }, { 'a.test.js': JS(two) })));
eq('TOOL-TEST-5 fewer assertions in a case that stays', 'assertions s > one', short(findingsOf({ 'a.test.js': JS(one('one')) }, { 'a.test.js': JS(lessOne) })));
{
  const [f] = findingsOf({ 'a.test.js': JS(one('one')) }, { 'a.test.js': JS(lessOne) });
  eq('TOOL-TEST-10 assertions gives the two counts and the line of the base', '2 1 2', `${f.before} ${f.now} ${f.line}`);
}
const JAVA = (...body) => lines('class ATest {', ...body, '}');
const javaOne = '  @Test void one() { Row r = load(1, 2, 3); assertEquals(3, r.first()); assertEquals(4, r.second()); }';
const javaTwo = '  @Test void two() {}';
eq('TOOL-TEST-5 a gone case, annotation form', 'gone ATest > one', short(findingsOf({ 'ATest.java': JAVA(javaOne, javaTwo) }, { 'ATest.java': JAVA(javaTwo) })));
eq('TOOL-TEST-5 fewer assertions, annotation form', 'assertions ATest > one', short(findingsOf({ 'ATest.java': JAVA(javaOne) }, { 'ATest.java': JAVA(javaOne.replace('assertEquals(4, r.second()); ', '')) })));
eq('TOOL-TEST-6 a new mark, annotation form, with a suffix', 'mark ATest > one', short(findingsOf({ 'ATest.java': JAVA(javaOne) }, { 'ATest.java': JAVA(`  @DisabledOnOs(OS.WINDOWS)\n${javaOne}`) })));
eq('TOOL-TEST-6 a new mark on a class names the class once', 'mark ATest', short(findingsOf({ 'ATest.java': JAVA(javaOne, javaTwo) }, { 'ATest.java': `@Disabled\n${JAVA(javaOne, javaTwo)}` })));
eq('TOOL-TEST-4 a move between files is none', '', short(findingsOf({ 'a.test.js': JS(one('one'), two), 'b.test.js': JS() }, { 'a.test.js': JS(two), 'b.test.js': JS(one('one')) })));
eq('TOOL-TEST-4 a move with a small change of a long body is none', '', short(findingsOf(
  { 'a.test.js': JS(one('one'), two), 'b.test.js': JS() }, { 'a.test.js': JS(two), 'b.test.js': JS(one('one').replace('toEqual(4)', 'toEqual(5)')) })));
eq('TOOL-TEST-4 a rename is none', '', short(findingsOf({ 'a.test.js': JS(one('one')) }, { 'a.test.js': JS(one('renamed')) })));
eq('TOOL-TEST-4 a rename with a small change of a long body is none', '', short(findingsOf({ 'a.test.js': JS(one('one')) }, { 'a.test.js': JS(one('renamed').replace('toEqual(4)', 'toEqual(5)')) })));
eq('TOOL-TEST-4 a rename of a short body that stays the same is none', '', short(findingsOf({ 'a.test.js': JS(two) }, { 'a.test.js': JS(two.replace("'two'", "'2'")) })));
eq('TOOL-TEST-4 a rename with another short body is a gone case', 'gone s > two', short(findingsOf({ 'a.test.js': JS(two) }, { 'a.test.js': JS(two.replace("'two'", "'2'").replace('true', 'false')) })));
eq('TOOL-TEST-4 an empty body does not carry a rename', 'gone a', short(findingsOf({ 'a.test.js': "it('a', () => {});\n" }, { 'a.test.js': "it('b', () => {});\n" })));
eq('TOOL-TEST-4 a comment, a new line and indentation are no change', '', short(findingsOf({ 'a.test.js': JS(one('one')) }, { 'a.test.js': JS(one('renamed').replace(/; /g, ';\n      // why\n      ')) })));
eq('TOOL-TEST-4 of two cases of one name one is gone', 'gone s > one', short(findingsOf({ 'a.test.js': JS(one('one'), one('one', 'expect(5); ')) }, { 'a.test.js': JS(one('one', 'expect(5); ')) })));
eq('TOOL-TEST-4 the case of the same file and name keeps its match, whatever the body', '', short(findingsOf({ 'a.test.js': JS(two) }, { 'a.test.js': JS("  it('two', () => { expect(x).toEqual({}); });") })));
{
  const many = Array.from({ length: 12 }, (_, i) => `expect(${i + 10}).toBe(${i + 10}); `);
  eq('TOOL-TEST-5 a moved case that lost an assertion', 'assertions s > one', short(findingsOf(
    { 'a.test.js': JS(one('one', many.join('')), two) }, { 'a.test.js': JS(two), 'b.test.js': JS(one('one', many.slice(1).join(''))) })));
}
{
  const found = findingsOf({ 'a.test.js': JS(one('one'), two), 'ATest.java': JAVA(javaOne) }, {});
  eq('TOOL-TEST-5 a removed file is one finding per file, both forms', 'file ATest.java | file a.test.js', short(found));
  eq('TOOL-TEST-5 with the count of its cases and the line of its first', '1:2 2:2', found.map((f) => `${f.cases}:${f.line}`).join(' '));
}
eq('TOOL-TEST-5 a removed file of which one case moved gives the others one by one', 'gone s > two', short(findingsOf({ 'a.test.js': JS(one('one'), two) }, { 'b.test.js': JS(one('one')) })));
eq('TOOL-TEST-5 a removed file without a case is no finding', '', short(findingsOf({ 'a.test.js': JS() }, {})));
eq('TOOL-TEST-5 an added case is never compared', '', short(findingsOf({ 'a.test.js': JS(two) }, { 'a.test.js': JS(two, "  it('new', () => {});") })));

// ---- a parametrized case is one case (TOOL-TEST-13) ---------------------------------------------------------------------------
{
  const table = (rows) => `it.each([${rows}])('adds %i', (a, b) => { expect(a + 1).toBe(b); });\n`;
  eq('TOOL-TEST-13 a removed row of a table is no finding', '', short(findingsOf({ 'a.test.js': table('[1, 2], [3, 4]') }, { 'a.test.js': table('[1, 2]') })));
  eq('TOOL-TEST-5 a removed parametrized case is a gone case', 'gone adds %i', short(findingsOf({ 'a.test.js': `${table('[1, 2]')}it('x', () => {});\n` }, { 'a.test.js': "it('x', () => {});\n" })));
}

// ---- TOOL-TEST-6: marks ------------------------------------------------------------------------------------------------------
{
  const base = { 'a.test.js': JS(one('one'), two) };
  const marked = (from, to) => short(findingsOf(base, { 'a.test.js': base['a.test.js'].replace(from, to) }));
  for (const mark of ['skip', 'only', 'todo', 'fails', 'failing']) {
    eq(`TOOL-TEST-6 a new .${mark}`, 'mark s > one', marked("it('one'", `it.${mark}('one'`));
  }
  eq('TOOL-TEST-6 xit is a mark', 'mark s > one', marked("it('one'", "xit('one'"));
  eq('TOOL-TEST-6 .skipIf(x) is a mark', 'mark s > one', marked("it('one'", "it.skipIf(ci)('one'"));
  eq('TOOL-TEST-6 a mark on a suite names the suite once', 'mark s', marked("describe('s'", "describe.skip('s'"));
  eq('TOOL-TEST-6 a marking call inside a case marks that case', 'mark s > two', marked('expect(other)', 'test.skip(); expect(other)'));
  eq('TOOL-TEST-6 a marking call with a condition and no function marks the suite around it', 'mark s', marked("describe('s', () => {", "describe('s', () => { test.skip(!ready, 'later');"));
  eq('TOOL-TEST-6 an added case carried none', 'mark s > new', marked(two, `${two}\n  it.skip('new', () => {});`));
  eq('TOOL-TEST-6 a moved and renamed case keeps what it carried', '', short(findingsOf(
    { 'a.test.js': JS(one('one').replace("it('one'", "it.skip('one'"), two) }, { 'a.test.js': JS(two), 'b.test.js': JS(one('uno').replace("it('uno'", "it.skip('uno'")) })));
  eq('TOOL-TEST-6 a mark taken from the suite onto the case is carried', '', short(findingsOf(
    { 'a.test.js': JS(one('one')).replace("describe('s'", "describe.skip('s'") }, { 'a.test.js': JS(one('one').replace("it('one'", "it.skip('one'")) })));
  eq('TOOL-TEST-6 a suite with no case is compared by its full name', '', short(findingsOf(
    { 'a.test.js': "describe.skip('e', () => {});\n" }, { 'a.test.js': "\ndescribe.skip('e', () => { });\n" })));
  eq('TOOL-TEST-6 a new mark on a suite with no case', 'mark e', short(findingsOf({ 'a.test.js': "describe('e', () => {});\n" }, { 'a.test.js': "describe.only('e', () => {});\n" })));
  eq('TOOL-TEST-6 a removed mark is no finding', '', short(findingsOf({ 'a.test.js': JS("  it.skip('a', () => {});") }, { 'a.test.js': JS("  it('a', () => {});") })));
  eq('TOOL-TEST-13 an .expect() removed from the chain of one request is not seen', '', short(findingsOf(
    { 'a.test.js': "it('a', async () => { await request(app).get('/').expect(200).expect('Content-Type', /json/); });\n" },
    { 'a.test.js': "it('a', async () => { await request(app).get('/').expect(200); });\n" })));
  eq('TOOL-TEST-13 an exact comparison replaced by a truthy one passes', '', short(findingsOf({ 'a.test.js': JS(two) }, { 'a.test.js': JS(two.replace('toBe(true)', 'toBeTruthy()')) })));
}

// ---- TOOL-TEST-6: a marking statement, in every form and position, new, removed and moved with what it stands in -----------------
{
  const FORMS = [
    ['no argument', 'test.skip();'],
    ['a condition', 'test.skip(slowMachine);'],
    ['a condition and a text', "test.fixme(!ready, 'later');"],
    ['a literal condition', "test.skip(true, 'later');"],
    ['a callback', "test.skip(({ browserName }) => browserName !== 'x', 'later');"],
    ['a function expression', "test.fixme(function () { return true; });"],
  ];
  const kase = (stmt) => `  test('one', async () => { ${stmt || ''} expect(1).toBe(1); });`;
  const suite = (stmt) => lines("test.describe('s', () => {", stmt ? `  ${stmt}` : '', kase(), '});');
  const POSITIONS = {
    'a case body': { build: (stmt) => lines("test.describe('s', () => {", kase(stmt), '});'), name: () => 's > one', line: 2 },
    'a suite': { build: suite, name: () => 's', line: 1 },
    'the top level of a file': { build: (stmt) => `${stmt || ''}\n${suite()}`, name: (file) => file, line: 1 },
  };
  for (const [position, p] of Object.entries(POSITIONS)) {
    for (const [form, stmt] of FORMS) {
      const what = `TOOL-TEST-6 a marking statement with ${form} in ${position}`;
      eq(`${what}: new`, `mark ${p.name('a.test.js')}`, short(findingsOf({ 'a.test.js': p.build('') }, { 'a.test.js': p.build(stmt) })));
      eq(`${what}: removed`, '', short(findingsOf({ 'a.test.js': p.build(stmt) }, { 'a.test.js': p.build('') })));
      eq(`${what}: moved with what it stands in`, '', short(findingsOf({ 'a.test.js': p.build(stmt) }, { 'b.test.js': p.build(stmt) })));
      eq(`${what}: it declares no case`, 's > one', names('a.test.js', p.build(stmt)));
    }
    const [f] = findingsOf({ 'a.test.js': p.build('') }, { 'a.test.js': p.build(FORMS[4][1]) });
    eq(`TOOL-TEST-10 the line of a new mark in ${position}`, p.line, f && f.line);
  }
  const marked = `test.skip(flag);\n${suite()}`;
  eq('TOOL-TEST-6 a suite that moves out of a skipped file leaves the mark behind', '', short(findingsOf(
    { 'a.test.js': marked, 'b.test.js': "it('other', () => {});\n" }, { 'a.test.js': 'test.skip(flag);\n', 'b.test.js': `it('other', () => {});\n${suite()}` })));
  eq('TOOL-TEST-6 a suite that moves into a skipped file is newly marked, and the file is named', 'mark b.test.js', short(findingsOf(
    { 'a.test.js': suite(), 'b.test.js': "test.skip(flag);\nit('other', () => {});\n" }, { 'b.test.js': `test.skip(flag);\nit('other', () => {});\n${suite()}` })));
  eq('TOOL-TEST-14 a new mark without a condition over a file with no case', 'mark a.test.js', short(findingsOf({ 'a.test.js': '\n' }, { 'a.test.js': 'test.skip();\n' })));
  eq('TOOL-TEST-14 a new conditional mark over a file with no case is none', '', short(findingsOf({ 'a.test.js': '\n' }, { 'a.test.js': 'test.skip(flag);\n' })));
  eq('TOOL-TEST-6 an old mark of a file with no case', '', short(findingsOf({ 'a.test.js': 'test.skip(flag);\n' }, { 'a.test.js': '\ntest.skip(flag);\n' })));
  eq('TOOL-TEST-6 a literal name with a function declares a marked case', 'mark x', short(findingsOf(
    { 'a.test.js': "it('other', () => {});\n" }, { 'a.test.js': "it('other', () => {});\ntest.fixme('x', async () => {});\n" })));
  eq('TOOL-TEST-6 a new .fixme on a case and on a test.describe suite', 'mark s | mark t > two', short(findingsOf(
    { 'a.test.js': `${suite()}test.describe('t', () => { test('two', () => {}); });\n` },
    { 'a.test.js': `${suite().replace("describe('s'", "describe.fixme('s'")}test.describe('t', () => { test.fixme('two', () => {}); });\n` })));
  const found = findingsOf({ 'test/a.test.js': suite() }, { 'test/a.test.js': marked });
  eq('TOOL-TEST-8 one line settles the mark of a whole file', '', String(applyReasons(found, 'test-reason: mark test/a.test.js -- the service is down').map((u) => u.why)));
  eq('TOOL-TEST-8 and sets its reason', 'the service is down', found[0] && found[0].reason);
}

// ---- TOOL-TEST-14: when a mark is a finding ---------------------------------------------------------------------------------------
{
  // call form: how each mark is written and whether it is conditional
  const STATEMENTS = [
    ['a statement without argument', 'test.skip();', false],
    ['a statement with the literal true', "test.skip(true, 'why');", false],
    ['a statement with a condition', "test.skip(slow, 'why');", true],
    ['a statement with the literal false', 'test.skip(false);', true],
    ['a statement with a callback', "test.fixme(({ b }) => b, 'why');", true],
  ];
  const DECLARATIONS = [
    ['.skip', 'it.skip', false],
    ['xit', 'xit', false],
    ['.skipIf(condition)', 'it.skipIf(slow)', true],
    ['.runIf(condition)', 'it.runIf(slow)', true],
    ['.skipIf(true)', 'it.skipIf(true)', false],
    ['.fail', 'it.fail', false],
    ['.runIf(false)', 'it.runIf(false)', false],
  ];
  const kase = (name, stmt) => `  test('${name}', async () => { ${stmt || ''}expect(${name.length}).toBe(${name.length}); });`;
  const inSuite = (stmt, ...names) => lines("test.describe('s', () => {", stmt ? `  ${stmt}` : '', ...names.map((n) => kase(n)), '});');
  const inFile = (stmt, ...names) => `${stmt || ''}\n${inSuite('', ...names)}`;
  const found = (base, head, file) => short(findingsOf({ [file || 'a.test.js']: base }, { [file || 'a.test.js']: head }));
  const other = "it('b', () => {});\n";
  for (const [form, stmt, conditional] of STATEMENTS) {
    for (const [where, build, name] of [['a suite', inSuite, 's'], ['a file', inFile, 'a.test.js']]) {
      const what = `TOOL-TEST-14 ${form} in ${where}`;
      eq(`${what}: new over a case that existed`, `mark ${name}`, found(build('', 'one'), build(stmt, 'one')));
      eq(`${what}: new over added cases alone`, conditional ? '' : `mark ${name}`, short(findingsOf({ 'b.test.js': other }, { 'b.test.js': other, 'a.test.js': build(stmt, 'new') })));
      eq(`${what}: stood at the merge base, a case is added under it`, '', found(build(stmt, 'one'), build(stmt, 'one', 'added')));
    }
    const body = (inner) => lines("describe('s', () => {", kase('one', inner), '});');
    eq(`TOOL-TEST-14 ${form} in a case that existed`, 'mark s > one', found(body(''), body(`${stmt} `)));
    eq(`TOOL-TEST-14 ${form} in an added case`, conditional ? '' : 'mark s > one', found(lines("describe('s', () => {", '});'), body(`${stmt} `)));
  }
  for (const [form, head, conditional] of DECLARATIONS) {
    const kept = "it('one', () => {});\n";
    eq(`TOOL-TEST-14 ${form} on an added case`, conditional ? '' : 'mark new', found(kept, `${kept}${head}('new', () => {});\n`));
    eq(`TOOL-TEST-14 ${form} on a case that existed`, 'mark one', found(kept, `${head}('one', () => {});\n`));
  }
  eq('TOOL-TEST-14 a conditional mark on a case that moved and was renamed is kept', '', short(findingsOf(
    { 'a.test.js': JS(one('one').replace("it('one'", "it.skipIf(slow)('one'")) }, { 'b.test.js': JS(one('uno').replace("it('uno'", "it.skipIf(slow)('uno'")) })));
  eq('TOOL-TEST-14 a conditional mark new on a case that moved', 'mark s > one', short(findingsOf(
    { 'a.test.js': JS(one('one'), two) }, { 'a.test.js': JS(two), 'b.test.js': JS(one('one').replace("it('one'", "it.skipIf(slow)('one'")) })));
  eq('TOOL-TEST-14 a case that moves under a conditional mark that stood is a finding', 'mark b.test.js', short(findingsOf(
    { 'a.test.js': inSuite('', 'one'), 'b.test.js': inFile('test.skip(slow);', 'two') }, { 'b.test.js': `test.skip(slow);\n\n${inSuite('', 'two', 'one')}` })));
  eq('TOOL-TEST-14 a marked file that moved takes a new case without a finding', '', short(findingsOf(
    { 'a.test.js': inFile('test.skip();', 'one') }, { 'b.test.js': inFile('test.skip();', 'one', 'added') })));
  eq('TOOL-TEST-14 a renamed marked suite takes a new case without a finding', '', found(inSuite('test.skip();', 'one'), inSuite('test.skip();', 'one', 'added').replace("'s'", "'t'")));
  eq('TOOL-TEST-14 an unconditional mark around a conditional one counts over an added case', 'mark t', found(
    inSuite('', 'one'), `${inSuite('', 'one')}test.describe.skip('t', () => { it.skipIf(slow)('new', () => {}); });\n`));

  eq('TOOL-TEST-14 a case that had its own mark does not make the new suite around it an old one', 'mark t', short(findingsOf(
    { 'a.test.js': "it.skip('one', () => { expect(1).toBe(1); });\n" }, { 'a.test.js': "describe.skip('t', () => { it('one', () => { expect(1).toBe(1); }); it('added', () => {}); });\n" })));
  eq('TOOL-TEST-13 a new test behind a condition that always holds passes', '', found("it('b', () => {});\n", "it('b', () => {});\nit.skipIf(1 === 1)('new', () => {});\n"));

  {
    const kept = "it('one', () => {});\n";
    eq('TOOL-TEST-14 .runIf(true) is no mark on a case that existed', '', found(kept, "it.runIf(true)('one', () => {});\n"));
    eq('TOOL-TEST-14 .runIf(true) is no mark on an added case', '', found(kept, `${kept}it.runIf(true)('new', () => {});\n`));
    eq('TOOL-TEST-14 .runIf(true) is no mark on a suite', '', found(`describe('s', () => { ${kept} });\n`, `describe.runIf(true)('s', () => { ${kept} });\n`));
    eq('TOOL-TEST-14 .skipIf(false) is no mark on a case that existed', '', found(kept, "it.skipIf(false)('one', () => {});\n"));
    eq('TOOL-TEST-14 .skipIf(false) is no mark on an added case', '', found(kept, `${kept}it.skipIf(false)('new', () => {});\n`));
    eq('TOOL-TEST-14 another mark beside .runIf(true) stays one', 'mark one', found(kept, "it.skip.runIf(true)('one', () => {});\n"));
  }

  // annotation form: a suffix makes the annotation conditional, a reason string does not
  const method = (ann, name) => `  ${ann}@Test void ${name}() { assertEquals(${name.length}, f()); }`;
  const klass = (ann, ...names) => `${ann}${JAVA(...names.map((n) => method('', n)))}`;
  const jfound = (base, head) => found(base, head, 'ATest.java');
  for (const [ann, conditional] of [['@Disabled ', false], ['@Disabled("why") ', false], ['@Ignore("why") ', false], ['@DisabledOnOs(OS.WINDOWS) ', true], ['@DisabledIf("slow") ', true]]) {
    const what = `TOOL-TEST-14 ${ann.trim()}`;
    eq(`${what} on a class over a case that existed`, 'mark ATest', jfound(klass('', 'one'), klass(ann, 'one')));
    eq(`${what} on a new class over added cases alone`, conditional ? '' : 'mark ATest', jfound(JAVA(), klass(ann, 'one')));
    eq(`${what} on a class that carried it, a case added`, '', jfound(klass(ann, 'one'), klass(ann, 'one', 'added')));
    eq(`${what} on a method that existed`, 'mark ATest > one', jfound(JAVA(method('', 'one')), JAVA(method(ann, 'one'))));
    eq(`${what} on an added method`, conditional ? '' : 'mark ATest > two', jfound(JAVA(method('', 'one')), JAVA(method('', 'one'), method(ann, 'two'))));
  }
}

// ---- TOOL-TEST-3, TOOL-TEST-6: an expected failure written `fail` -----------------------------------------------------------------
{
  const body = (inner) => lines("test.describe('s', () => {", `  test('p', async () => { ${inner} });`, '});');
  const found = (head) => short(findingsOf({ 'a.test.js': body('expect(1).toBe(1); expect(2).toBe(2);') }, { 'a.test.js': head }));
  eq('TOOL-TEST-6 a new test.fail() in a case', 'mark s > p', found(body('test.fail(); expect(1).toBe(1); expect(2).toBe(2);')));
  eq('TOOL-TEST-3 test.fail() is no assertion and hides no lost one', 'assertions s > p | mark s > p', found(body('test.fail(); expect(1).toBe(1);')));
  eq('TOOL-TEST-3 nor is a conditional one', 'assertions s > p | mark s > p', found(body("test.fail(slow, 'why'); expect(1).toBe(1);")));
  eq('TOOL-TEST-3 a bare fail() is an assertion', '', found(body("expect(1).toBe(1); fail('no');")));
  eq('TOOL-TEST-6 test.fail for test declares a marked case', 'mark s > p', found(body('expect(1).toBe(1); expect(2).toBe(2);').replace("test('p'", "test.fail('p'")));
  eq('TOOL-TEST-6 a new test.fail() at the top of a file', 'mark a.test.js', found(`test.fail();\n${body('expect(1).toBe(1); expect(2).toBe(2);')}`));
  eq('TOOL-TEST-3 assert.fail() stays an assertion', '1', cases('a.test.js', "it('a', () => { assert.fail('x'); });").map((c) => c.assertions).join());
}

// ---- TOOL-TEST-15: a mark in an options object ------------------------------------------------------------------------------------
{
  const kase = (options, name) => `it('${name || 'p'}', ${options ? `${options}, ` : ''}() => { expect(1).toBe(1); });\n`;
  const found = (head) => short(findingsOf({ 'a.test.js': kase('') }, { 'a.test.js': head }));
  for (const [options, mark] of [['{ skip: true }', true], ["{ todo: 'why' }", true], ['{ only: true }', true], ['{ "skip": 1 }', true], ['{ skip: `why` }', true],
    ['{ timeout: 5, skip: true }', true], ['{ skip: slow }', true], ["{ skip: process.env.CI ? 'why' : false }", true], ['{ skip }', true],
    ['{ skip: false }', false], ['{ timeout: 5 }', false], ['{ retry: { skip: true } }', false]]) {
    eq(`TOOL-TEST-15 ${options} on a case that existed`, mark ? 'mark p' : '', found(kase(options)));
  }
  eq('TOOL-TEST-15 TOOL-TEST-14 a literal value is a mark without a condition: it counts on an added case', 'mark new', found(kase('') + kase('{ skip: true }', 'new')));
  eq('TOOL-TEST-15 TOOL-TEST-14 anything else is conditional: none on an added case', '', found(kase('') + kase('{ skip: slow }', 'new')));
  eq('TOOL-TEST-15 on a suite', 'mark s', short(findingsOf({ 'a.test.js': `describe('s', () => { ${kase('')} });\n` }, { 'a.test.js': `describe('s', { skip: true }, () => { ${kase('')} });\n` })));
  eq('TOOL-TEST-15 the same mark moved from the modifier to the options is not new', '', short(findingsOf({ 'a.test.js': kase('').replace('it(', 'it.skip(') }, { 'a.test.js': kase('{ skip: true }') })));
  eq('TOOL-TEST-13 a skip through this or the context of a case is not seen', '', short(findingsOf({ 'a.test.js': "it('p', (t) => { expect(1); });\n" }, { 'a.test.js': "it('p', (t) => { t.skip(); ctx.skip(); this.skip(); expect(1); });\n" })));
}

// ---- TOOL-TEST-6: a condition that holds an arrow declares no case ----------------------------------------------------------------
{
  const suite = (stmt, ...names) => lines("test.describe('s', () => {", `  ${stmt}`, ...names.map((n) => `  test('${n}', () => {});`), '});');
  for (const stmt of ["test.skip(list.some((x) => x), 'why');", "test.skip(!list.every(function (x) { return x; }), 'why');", "test.fixme(slow, `for ${list.map((x) => x)}`);"]) {
    eq(`TOOL-TEST-6 ${stmt} is a statement`, 's > one', names('a.test.js', suite(stmt, 'one')));
    eq(`TOOL-TEST-14 ${stmt} over added cases alone`, '', short(findingsOf({ 'a.test.js': '\n' }, { 'a.test.js': suite(stmt, 'one') })));
  }
  eq('TOOL-TEST-6 a name that is no literal with a function after it declares a case', 'title | make((x) => x)', names('a.test.js', "it.skip(title, () => {}); it.skip(make((x) => x), fakeAsync(() => {}));"));
}

// ---- TOOL-TEST-2: a method is assumed only where one can stand --------------------------------------------------------------------
{
  const klass = (...members) => lines('class ATest {', ...members, '  @Test void p() { assertEquals(1, one()); }', '  @Test void q() { assertEquals(2, two()); }', '}');
  for (const before of [
    '  enum M { @Deprecated A("a"), B("b") }', '  enum M { @Deprecated A("a") }', '  enum M { @Deprecated A("a"), B("b"); }',
    '  enum M { @Deprecated A, B("b") }', '  enum M { @Deprecated A("a") { void x() {} }, B("b") }', '  @interface N { String[] value() default {"a"}; }',
    '  void f(@Deprecated int x) {}', '  int record; int enumerate() { return record; }', '  Object o = record; var v = enum0(record);',
  ]) {
    eq(`TOOL-TEST-2 the cases after ${before.trim()}`, 'ATest > p | ATest > q', names('ATest.java', klass(before)));
  }
  eq('TOOL-TEST-2 a throws clause with several types, an array result and a default body', 'ATest > a | ATest > b', names('ATest.java', lines(
    'class ATest {', '  @Test void a() throws A, pkg.B<C, D> { f(); }', '  @Test int b()[] { return null; }', '}')));
  eq('TOOL-TEST-5 a case removed after an annotated enum constant is the one named', 'gone ATest > p', short(findingsOf(
    { 'ATest.java': klass('  enum M { @Deprecated A("a"), B("b") }') }, { 'ATest.java': klass('  enum M { @Deprecated A("a"), B("b") }').replace('  @Test void p() { assertEquals(1, one()); }\n', '') })));
}

// ---- TOOL-TEST-7, TOOL-TEST-11: no input makes the reader exponential -------------------------------------------------------------
// The work of a file is counted by the reader itself: tokens and characters read, a second time included.
{
  const cpuMs = ({ user, system }) => (user + system) / 1000;
  const measure = (name, text) => {
    const stats = {};
    // CPU time, not wall-clock time: a loaded machine stretches the latter without the reader doing more
    const start = process.cpuUsage();
    let outcome = 'read';
    try { readTestFile(name, Buffer.from(text), CONFIG, stats); } catch (e) { outcome = e.constructor.name === 'Unreadable' || e.name === 'Error' ? 'unreadable' : e.constructor.name; if (!e.line) outcome = `unexpected ${e.message}`; }
    // per byte above the floor every file is allowed
    return { outcome, perByte: (stats.work - 100000) / text.length, own: stats.work / text.length, ms: cpuMs(process.cpuUsage(start)) };
  };
  // ordinary text of the two forms the reviewer measured: read, at a few units per byte
  const many = (piece, count) => piece.repeat(count);
  const LEGAL = {
    'generic call signatures': ['a.test.tsx', `${many('interface A { <T>(x: T): T }\n', 3000)}it('x', () => {});\n`],
    'elements nested in braces': ['a.test.tsx', `const v = ${many('(<a>{', 100)}1${many('}</a>)', 100)};\nit('x', () => {});\n`],
    'comparisons': ['a.test.js', `const v = ${many('x < y && ', 3000)}1;\nit('x', () => {});\n`],
  };
  for (const [what, [name, text]] of Object.entries(LEGAL)) {
    const r = measure(name, text);
    check(`TOOL-TEST-11 ${what}: read at a bounded work per byte`, r.outcome === 'read' && r.own <= 10, `${r.outcome} ${r.own}`);
  }
  // every opening the reader can try and give up on, alone, nested in itself and in the others, closed and not
  const OPEN = ['<a>', '<a>{', '<T>(x) => ', 'interface A { <T>(x: T): T }\n', '<a b={', '<a b=', '<>{', '`${', '(<a>{', '= /[', '(/', '({ a: () => ', '<a<b>', '/* ', "'", '<a>{`${'];
  const CLOSE = ['', '}', '</a>', '}</a>', ') }', '`}'];
  let worst = 0;
  let slowest = 0;
  let inputs = 0;
  const bad = [];
  let state = 1;
  const random = (n) => { state = (state * 48271) % 2147483647; return state % n; };
  const run = (text) => {
    for (const name of ['a.test.tsx', 'a.test.js']) {
      const r = measure(name, text);
      inputs++;
      worst = Math.max(worst, r.perByte);
      slowest = Math.max(slowest, r.ms);
      if (r.outcome !== 'read' && r.outcome !== 'unreadable') bad.push(`${r.outcome}: ${text.slice(0, 60)}`);
    }
  };
  for (const open of OPEN) {
    for (const close of CLOSE) {
      for (const depth of [22, 2000]) run(`const v = ${many(open, depth)}1${many(close, depth)};\n`);
      run(`const v = ${many(open, 500)}1;\n${close}\n`);
    }
  }
  for (let round = 0; round < 150; round++) {
    let text = '';
    const closers = [];
    for (let k = 20 + random(300); k > 0; k--) {
      text += OPEN[random(OPEN.length)];
      if (random(3) === 0) closers.push(CLOSE[random(CLOSE.length)]);
    }
    run(`${text}1${closers.reverse().join('')}\n`);
  }
  run(`${many("it('a', () => { ", 3000)}${many('});', 3000)}\n`);
  run(`${many("describe('a', () => { ", 3000)}${many('});', 3000)}\n`);
  run(`${'a.'.repeat(20000)}a();\n`);
  eq('TOOL-TEST-7 every input ends as read or unreadable', '', bad.slice(0, 3).join(' | '));
  check(`TOOL-TEST-7 TOOL-TEST-11 over ${inputs} generated inputs the work per byte stays under the limit`, inputs > 500 && worst <= 41, `${inputs} ${worst}`);
  check('TOOL-TEST-11 and no input takes seconds', slowest < 5000, slowest);
  eq('TOOL-TEST-7 a file over the work limit is unreadable', 'unreadable', measure('a.test.js', `${many("it('a', () => { ", 3000)}${many('});', 3000)}\n`).outcome);
}

// ---- TOOL-TEST-11, TOOL-TEST-13: the matching is bounded --------------------------------------------------------------------------
{
  const body = (i, extra) => Array.from({ length: 12 }, (_, k) => `expect(value${i}.field${k}).toBe(${k});`).join(' ') + (extra || '');
  const file = (count, name, extra) => Array.from({ length: count }, (_, i) => `it('${name} ${i}', () => { ${body(i, extra)} });`).join('\n');
  const start = Date.now();
  eq('TOOL-TEST-4 3000 cases renamed and changed are all matched', '', short(findingsOf({ 'a.test.js': file(3000, 'was') }, { 'a.test.js': file(3000, 'is', ' done();') })));
  check('TOOL-TEST-11 in seconds', Date.now() - start < 30000, Date.now() - start);
  const same = (count, name) => Array.from({ length: count }, (_, i) => `it('${name} ${i}', () => { expect(a).toBe(1); });`).join('\n');
  eq('TOOL-TEST-4 5000 cases of one body are renamed in order', '', short(findingsOf({ 'a.test.js': same(5000, 'was') }, { 'a.test.js': same(5000, 'is') })));
  eq('TOOL-TEST-4 5000 cases of one name and body, one deleted, one is gone', 'gone n', short(findingsOf(
    { 'a.test.js': "it('n', () => { expect(a).toBe(1); });\n".repeat(5000) }, { 'a.test.js': "it('n', () => { expect(a).toBe(1); });\n".repeat(4999) })));
  const alike = (count, name, extra) => Array.from({ length: count }, (_, i) => `it('${name} ${i}', () => { expect(screen.getByRole('b${i % 7}')).toBeVisible(); expect(other).toBe(1); expect(another).toBe(2); expect(third).toBe(3);${extra || ''} });`).join('\n');
  eq('TOOL-TEST-4 3000 renamed cases of a few bodies, each changed, are all matched', '', short(findingsOf({ 'a.test.js': alike(3000, 'was') }, { 'a.test.js': alike(3000, 'is', ' x();') })));
  const two_ = [{ path: 'a.test.js', base: Buffer.from(file(3, 'was')), head: Buffer.from(file(3, 'is', ' done();')) }];
  eq('TOOL-TEST-13 beyond the bound of compared pairs a case stays gone', 'gone was 1 | gone was 2', short(compare(two_, CONFIG, { pairs: 1, steps: 1e9 })));
  eq('TOOL-TEST-13 and beyond the bound of steps', 'gone was 0 | gone was 1 | gone was 2', short(compare(two_, CONFIG, { pairs: 100, steps: 0 })));
}

// ---- TOOL-TEST-7: a file that cannot be read ------------------------------------------------------------------------------------
eq('TOOL-TEST-7 an unclosed bracket, at the line where it shows', 'Unreadable:3', unreadableAt('a.test.js', "it('a', () => {\n  foo(;\n});\n"));
eq('TOOL-TEST-7 an unclosed string', 'Unreadable:1', unreadableAt('a.test.js', "it('a, () => {});\n"));
eq('TOOL-TEST-7 an unclosed comment', 'Unreadable:2', unreadableAt('a.test.js', "it('a', f);\n/* open\n"));
eq('TOOL-TEST-7 an unclosed template literal', 'Unreadable:1', unreadableAt('a.test.js', 'const a = `x;\n'));
eq('TOOL-TEST-7 an unclosed text block', 'Unreadable:2', unreadableAt('ATest.java', 'class ATest {\n  String s = """\n'));
eq('TOOL-TEST-7 text that is not UTF-8', 'Unreadable:1', unreadableAt('a.test.js', Buffer.from([0x69, 0xff, 0xfe])));
eq('TOOL-TEST-7 an extension of neither form', 'Unreadable:1', unreadableAt('a_test.go', 'func TestA(t *testing.T) {}'));
{
  const broken = "it('a', () => {\n";
  const found = findingsOf({ 'a.test.js': JS(two), 'b.test.js': broken }, { 'a.test.js': broken, 'b.test.js': JS() });
  eq('TOOL-TEST-7 one finding per file, and no case of either side is counted', 'unreadable a.test.js | unreadable b.test.js', short(found));
  eq('TOOL-TEST-7 an unchanged unreadable file is not reported', '', short(findingsOf({ 'a.test.js': broken }, { 'a.test.js': broken })));
}

// ---- TOOL-TEST-8, TOOL-TEST-9: reason lines ----------------------------------------------------------------------------------
{
  const fresh = () => [{ kind: 'gone', name: 'a -- b' }, { kind: 'gone', name: 'x `y` "z"' }, { kind: 'gone', name: 'x `y` "z"' }, { kind: 'file', name: 'src/a.test.js' }];
  const apply = (...l) => {
    const f = fresh();
    const useless = applyReasons(f, l.join('\r\n'));
    return { reasons: f.map((x) => x.reason || '').join('|'), useless: useless.map((u) => u.why).join('|') };
  };
  eq('TOOL-TEST-8 a name that holds dashes, whole', 'obsolete|||', apply('test-reason: gone a -- b -- obsolete').reasons);
  eq('TOOL-TEST-8 free white space, any case of the words, a list marker, a dash character', 'why|r1|r2|split', apply(
    '  *   TEST-REASON :  Gone   a  --  b   \u2014  why', '- test-reason: gone x `y` "z" \u2013 r1', '2) test-reason: gone x `y`   "z" -- r2', 'test-reason:file src/a.test.js--split').reasons);
  eq('TOOL-TEST-8 one line settles one finding', '|r||', apply('test-reason: gone x `y` "z" -- r').reasons);
  eq('TOOL-TEST-8 the name is case sensitive', 'names no finding', apply('test-reason: gone A -- B -- r').useless);
  eq('TOOL-TEST-8 quotes around the name are not the name', 'names no finding', apply('test-reason: gone "a -- b" -- r').useless);
  eq('TOOL-TEST-9 an empty reason, the unfilled placeholder and no dash settle nothing', 'has no reason|has no reason|has no reason',
    apply('test-reason: gone a -- b --', 'test-reason: gone a -- b -- <reason>', 'test-reason: gone a -- b').useless);
  eq('TOOL-TEST-9 nothing is settled by them', '|||', apply('test-reason: gone a -- b --', 'test-reason: gone a -- b -- <reason>').reasons);
  eq('TOOL-TEST-9 one line too many', 'repeats a settled one', apply('test-reason: file src/a.test.js -- r', 'test-reason: file src/a.test.js -- again').useless);
  eq('TOOL-TEST-9 the wrong kind names no finding', 'names no finding', apply('test-reason: mark src/a.test.js -- r').useless);
  eq('TOOL-TEST-9 text that is no reason line is left alone', '', apply('This test-reason: gone a -- b is prose', 'Reason: gone').useless);
}

// ---- the command over a git history: TOOL-TEST-1, 9, 10, 11, 12 -----------------------------------------------------------------
const GIT_ENV = {
  ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
};
const git = (root, ...args) => cp.execFileSync('git', args, { cwd: root, env: GIT_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commit = (root, files) => {
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')));
    else put(root, rel, content);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'c');
  return git(root, 'rev-parse', 'HEAD');
};
const repository = (files) => {
  const root = tmp('weakened');
  git(root, 'init', '-q');
  git(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  return { root, base: commit(root, files) };
};
// put() writes an object as JSON
const CFG = { '.claude/weakened-tests.json': { testFiles: ['test/**/*.test.js'] } };
const outcome = (argv, env, cwd) => {
  try { return run(argv, env, cwd); } catch (e) { return { status: 2, text: e.message }; }
};
const verdict = (r) => r.text.split('\n').pop();

{
  const { root, base } = repository({ 'test/a.test.js': JS(one('one'), two), 'src/a.js': 'x\n' });
  commit(root, { 'test/a.test.js': JS(two) });
  const off = node(SCRIPT, [], { cwd: root, env: { ...process.env, CI_MERGE_REQUEST_DIFF_BASE_SHA: base } });
  eq('TOOL-TEST-1 without the config a run says the check is off and exits 0', '0 weakened-tests: OK (the check is off: no .claude/weakened-tests.json)\n', `${off.status} ${off.stdout}`);
  eq('TOOL-TEST-1 a run by hand says the same', 0, outcome(['--base', base], {}, root).status);
  commit(root, { '.claude/weakened-tests.json': { testFiles: 1 } });
  const bad = node(SCRIPT, ['--base', base], { cwd: root });
  eq('TOOL-TEST-1 a wrong config ends with status 2', 2, bad.status);
  check('TOOL-TEST-1 and says what is wrong', /"testFiles" must be a list/.test(bad.stderr), bad.stderr);
}

{
  const { root } = repository(CFG);
  const base = commit(root, { 'test/a.test.js': JS(one('one'), two), 'test/b.test.js': "it('b', () => {});\n" });
  git(root, 'checkout', '-q', '-b', 'topic');
  commit(root, { 'test/a.test.js': JS(two), 'test/b.test.js': null });
  git(root, 'checkout', '-q', 'main');
  const target = commit(root, { 'test/c.test.js': "it('only on the target', () => {});\n" });
  git(root, 'checkout', '-q', 'topic');
  const env = { CI_MERGE_REQUEST_DIFF_BASE_SHA: base };
  const red = outcome([], env, root);
  eq('TOOL-TEST-10 an unsettled finding fails with status 1', 1, red.status);
  eq('TOOL-TEST-10 the report: each finding with file and line, then the lines to paste, then the verdict', lines(
    'test/a.test.js:2  gone  s > one',
    'test/b.test.js:1  file  test/b.test.js  (1 test case(s))',
    '',
    'After editing the description, start a new pipeline. Lines for the description, each with its reason filled in:',
    '',
    'test-reason: gone s > one -- <reason>',
    'test-reason: file test/b.test.js -- <reason>',
    '',
    'weakened-tests: FAILED (2 of 2 finding(s) have no reason)',
  ), `${red.text}\n`);
  const pasted = red.text.split('\n').filter((l) => l.startsWith('test-reason: ')).map((l) => l.replace('<reason>', 'gone with the feature')).join('\n');
  const green = outcome([], { ...env, CI_MERGE_REQUEST_DESCRIPTION: `Why.\n\n${pasted}\n` }, root);
  eq('TOOL-TEST-8 the pasted lines, filled in, settle every finding', 0, green.status);
  check('TOOL-TEST-10 a settled finding is printed with its reason', green.text.includes('    settled: gone with the feature'), green.text);
  eq('TOOL-TEST-10 the verdict of a green run', 'weakened-tests: OK (2 finding(s), all settled)', verdict(green));
  const extra = outcome([], { ...env, CI_MERGE_REQUEST_DESCRIPTION: `${pasted}\ntest-reason: gone nothing -- x` }, root);
  check('TOOL-TEST-9 a line that settles nothing is printed and does not fail the check', extra.status === 0 && extra.text.includes('names no finding: test-reason: gone nothing -- x'), extra.text);
  const cut = outcome([], { ...env, CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED: 'true' }, root);
  check('TOOL-TEST-9 a cut description is named by a failing run', /was cut by GitLab: the test-reason lines have to stand early/.test(cut.text), cut.text);
  check('TOOL-TEST-9 and not by a run without the flag', !/was cut/.test(red.text));

  eq('TOOL-TEST-11 the base variable unset', 2, outcome([], {}, root).status);
  const unset = outcome([], { CI_MERGE_REQUEST_DIFF_BASE_SHA: '' }, root);
  check('TOOL-TEST-11 and empty: named, with the history hint', unset.status === 2 && /CI_MERGE_REQUEST_DIFF_BASE_SHA/.test(unset.text) && /history has to be fetched/.test(unset.text), unset.text);
  const missing = outcome([], { CI_MERGE_REQUEST_DIFF_BASE_SHA: '1'.repeat(40) }, root);
  check('TOOL-TEST-11 a commit that is not in the clone', missing.status === 2 && /CI_MERGE_REQUEST_DIFF_BASE_SHA/.test(missing.text) && /history has to be fetched/.test(missing.text), missing.text);
  git(root, 'checkout', '-q', '--detach', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merged result', 'topic');
  const tip = git(root, 'rev-parse', 'topic');
  eq('TOOL-TEST-11 the head is the tip of the source branch, not a merge with the target', 'weakened-tests: FAILED (2 of 2 finding(s) have no reason)',
    verdict(outcome([], { CI_MERGE_REQUEST_DIFF_BASE_SHA: base, CI_MERGE_REQUEST_SOURCE_BRANCH_SHA: tip }, root)));

  git(root, 'checkout', '-q', 'topic');
  eq('TOOL-TEST-12 by hand the merge base of the ref and HEAD is compared: the target branch alone is no finding', red.text.split('\n').slice(0, 2).join('|'),
    outcome(['--base', target], {}, root).text.split('\n').slice(0, 2).join('|'));
  put(root, 'test/a.test.js', JS());
  eq('TOOL-TEST-12 uncommitted changes are not part of it', 1, outcome(['--base', 'main'], {}, root).text.split('\n').filter((l) => l.startsWith('test-reason: gone')).length);
  put(root, 'description.txt', pasted);
  eq('TOOL-TEST-12 the description is read from the file', 0, node(SCRIPT, ['--base', 'main', '--description', 'description.txt'], { cwd: root }).status);
  eq('TOOL-TEST-12 without it every finding is unsettled, whatever the environment holds', 1, outcome(['--base', 'main'], { CI_MERGE_REQUEST_DESCRIPTION: pasted }, root).status);
  eq('TOOL-TEST-12 a ref that names no commit', 2, outcome(['--base', 'nowhere'], {}, root).status);
  eq('TOOL-TEST-12 an unknown argument', 2, outcome(['--bsae', 'main'], {}, root).status);
  eq('TOOL-TEST-12 a description file that is absent', 2, outcome(['--base', 'main', '--description', 'none.txt'], {}, root).status);
}

{
  const { root, base } = repository({ ...CFG, 'test/a.test.js': JS(two) });
  commit(root, { 'test/a.test.js': JS(two, "  it('new', () => {});"), 'test/b.test.js': "it('b', () => {});\n" });
  const r = outcome(['--base', base], {}, root);
  eq('TOOL-TEST-10 a merge request that only adds tests is green', '0 weakened-tests: OK (0 finding(s), all settled)', `${r.status} ${r.text}`);
  commit(root, { 'test/a.test.js': null, 'src/kept.js': JS(two) });
  eq('TOOL-TEST-5 a test file renamed out of the patterns is a removed file', 'test-reason: file test/a.test.js -- <reason>', outcome(['--base', base], {}, root).text.split('\n').find((l) => l.startsWith('test-reason')));
}

// ---- TOOL-TEST-1, TOOL-TEST-11: the job ------------------------------------------------------------------------------------------
{
  const fragment = yaml.parse(readText(path.join(REPO, 'tooling', 'ci', 'weakened-tests.yml')));
  eq('TOOL-TEST-1 the fragment holds the one job', 'tooling-weakened-tests', Object.keys(fragment).join());
  const job = fragment['tooling-weakened-tests'];
  eq('TOOL-TEST-1 the exclusion rule first, then one entry: a merge request pipeline and the config file', JSON.stringify([
    { if: '$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB', when: 'never' },
    { if: '$CI_PIPELINE_SOURCE == "merge_request_event"', exists: ['.claude/weakened-tests.json'] },
  ]), JSON.stringify(job.rules));
  eq('TOOL-TEST-11 it blocks, is interruptible and waits for the image build', 'undefined true agent-core-base-image-build', `${job.allow_failure} ${job.interruptible} ${job.needs.join()}`);
  eq('TOOL-TEST-16 it names no stage and takes that of the hidden job of the managed block', 'undefined .agent-core-stage', `${job.stage} ${job.extends}`);
  eq('TOOL-TEST-16 it needs the image build alone', '["agent-core-base-image-build"]', JSON.stringify(job.needs));
  eq('TOOL-TEST-11 the base image variable and the full history', '$AGENT_CORE_BASE_IMAGE 0', `${job.image} ${job.variables.GIT_DEPTH}`);
  eq('TOOL-TEST-11 it installs nothing and runs the script', 'git config --global --add safe.directory "$CI_PROJECT_DIR"|node .claude/tooling/weakened-tests.cjs', job.script.join('|'));
}

// ---- the generator: random files, random edits of known meaning ----------------------------------------------------------------
// Each round builds test files of one form, applies at most one edit to each case (or one mark to a suite), and the findings
// have to be exactly those the edits mean. Every name and every assertion holds a number of its own, so no two bodies are alike.
function generator(seed) {
  let state = seed;
  const random = (n) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
  const java = random(2) === 0;
  let serial = 0;
  const next = () => ++serial;
  const assertion = () => {
    const k = next();
    return java ? `assertEquals(e${k}.f${k}(a${k}), g${k}(b${k}, "t${k}"));` : `expect(g${k}(a${k}, 't${k}')).toEqual(e${k}.f${k}(b${k}));`;
  };
  const testCase = () => ({ name: `c${next()}`, body: Array.from({ length: 2 + random(4) }, assertion), marked: false });
  const files = Array.from({ length: 2 + random(3) }, (_, f) => ({
    name: java ? `F${f}Test` : `f${f}`,
    path: java ? `F${f}Test.java` : `f${f}.test.js`,
    suites: Array.from({ length: 1 + random(2) }, () => ({ name: `S${next()}`, marked: false, cases: Array.from({ length: 1 + random(4) }, testCase) })),
  }));
  const render = (file, style) => {
    const pad = style ? '      ' : '  ';
    const out = [];
    const body = (c) => (style ? c.body.flatMap((s) => [`// ${s}`, s.replace(/, /g, ',\n        ')]) : c.body).map((s) => `${pad}  ${s}`);
    if (java) out.push(`class ${file.name} {`);
    for (const suite of file.suites) {
      if (java) {
        if (suite.marked) out.push('  @Disabled');
        out.push(`  @Nested class ${suite.name} {`);
        for (const c of suite.cases) out.push(`${pad}@Test${c.marked ? ' @Disabled("x")' : ''}`, `${pad}void ${c.name}() {`, ...body(c), `${pad}}`);
        out.push('  }');
      } else {
        out.push(`describe${suite.marked ? '.skip' : ''}('${suite.name}', () => {`);
        for (const c of suite.cases) out.push(`${pad}it${c.marked ? '.skip' : ''}('${c.name}', () => {`, ...body(c), `${pad}});`);
        out.push('});');
      }
      if (style) out.push('', '/* between */');
    }
    if (java) out.push('}');
    return lines(...out);
  };
  const base = {};
  for (const file of files) base[file.path] = render(file, false);

  const full = (file, suite, c) => `${java ? `${file.name} > ` : ''}${suite.name}${c ? ` > ${c.name}` : ''}`;
  const all = files.flatMap((file) => file.suites.flatMap((suite) => suite.cases.map((c) => ({ file, suite, c }))));
  const expected = [];
  const log = [];
  const kept = new Set(); // suites under a mark: their cases are left in place, so the one finding stays the suite's
  for (const file of files) {
    for (const suite of file.suites) {
      if (random(8) !== 0) continue;
      suite.marked = true;
      kept.add(suite);
      expected.push(`mark ${full(file, suite)}`);
      log.push(`mark suite ${suite.name}`);
    }
  }
  const removed = new Map(); // file -> the findings of its removed cases
  const left = new Set(); // files of which a case moved to another file
  for (const { file, suite, c } of all) {
    if (kept.has(suite)) continue;
    const edit = ['none', 'move', 'rename', 'delete', 'assertion', 'mark', 'reorder'][random(7)];
    log.push(`${edit} ${c.name}`);
    const drop = () => suite.cases.splice(suite.cases.indexOf(c), 1);
    if (edit === 'move') {
      // to another file, into a suite of the same name (a suite of its own, so no other edit meets the moved case)
      const others = files.filter((o) => o !== file);
      const to = others[random(others.length)];
      drop();
      to.suites.push({ name: suite.name, marked: false, cases: [c] });
      left.add(file);
    } else if (edit === 'rename') {
      c.name = `r${next()}`;
    } else if (edit === 'delete') {
      const finding = `gone ${full(file, suite, c)}`;
      expected.push(finding);
      removed.set(file, [...(removed.get(file) || []), finding]);
      drop();
    } else if (edit === 'assertion') {
      expected.push(`assertions ${full(file, suite, c)}`);
      c.body.splice(random(c.body.length), 1);
    } else if (edit === 'mark') {
      c.marked = true;
      expected.push(`mark ${full(file, suite, c)}`);
    } else if (edit === 'reorder') {
      drop();
      suite.cases.splice(random(suite.cases.length + 1), 0, c);
    }
  }
  const head = {};
  const style = random(2) === 0;
  for (const file of files) {
    const gone = removed.get(file) || [];
    // a file that holds no case any more is deleted in every second round
    if (file.suites.every((s) => s.cases.length === 0) && random(2) === 0) {
      if (!left.has(file) && gone.length === all.filter((x) => x.file === file).length) {
        for (const name of gone) expected.splice(expected.indexOf(name), 1);
        expected.push(`file ${file.path}`);
      }
      continue;
    }
    head[file.path] = render(file, style);
  }
  return { base, head, expected: expected.sort().join(' | '), log: `seed ${seed}, ${java ? 'java' : 'call'} form: ${log.join(', ')}` };
}

{
  let failed = 0;
  const seen = new Set();
  for (let seed = 1; seed <= 600 && failed < 5; seed++) {
    const round = generator(seed * 7919);
    const actual = short(findingsOf(round.base, round.head));
    for (const f of actual.split(' | ')) seen.add(f.split(' ')[0]);
    if (actual !== round.expected) {
      failed++;
      eq(`TOOL-TEST-4 TOOL-TEST-5 TOOL-TEST-6 generator, ${round.log}`, round.expected, actual);
    }
  }
  eq('TOOL-TEST-5 generator: every round has exactly the findings of its edits', 0, failed);
  eq('TOOL-TEST-5 generator: the rounds reached every kind of finding', ',assertions,file,gone,mark', [...seen].sort().join());
}

finish('weakened-tests - the reader, the findings, the reason lines, the command and the job hold');
