// tests/lib/ui-rn-screen-cases.cjs — the cases of tests/ui-rn-screen.test.sh (facts UI-RN-56, UI-RN-57, UI-RN-58,
// UI-RN-59, UI-RN-60): the two screen rules of stack/ui-react-native (what a screen component may render, what a screen
// stylesheet may hold), the shipped config that applies them to the files under `screenDirs` and `screenStyles`, and
// the runner that picks those files.
//
// Like tests/lib/ui-rn-lint-cases.cjs, the rules are judged against recorded syntax trees (tests/lib/
// ui-rn-screen-asts.json, built by the real TypeScript parser, tests/lib/ui-rn-screen-asts.gen.cjs) because the CI test
// images have no npm packages. When the packages ARE installed (UI_RN_LINT_DEPS=<dir whose node_modules holds eslint,
// @typescript-eslint/parser and typescript>) the same corpus is parsed live and the recorded trees must equal it, and
// the shipped config is run through the real ESLint over a project of screens. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, put, run, finish } = require('./ui-assert.cjs');
const { CORPUS, MARKUP, ALIASED, STYLES } = require('./ui-rn-screen-corpus.cjs');
const { hashOf, treeOf } = require('./ui-rn-lint-tree.cjs');
const fx = require('./ui-rn-fixture.cjs');

const TOOLING = path.join(fx.repo, 'stack', 'ui-react-native', 'tooling');
const screenRules = require(path.join(TOOLING, 'ui-rn-screen-rules.cjs'));
const trees = JSON.parse(fs.readFileSync(path.join(__dirname, 'ui-rn-screen-asts.json'), 'utf8'));
const DEPS = process.env.UI_RN_LINT_DEPS ? path.resolve(process.env.UI_RN_LINT_DEPS) : null;
const REAL = DEPS !== null && fs.existsSync(path.join(DEPS, 'node_modules', 'eslint')) && fs.existsSync(path.join(DEPS, 'node_modules', '@typescript-eslint', 'parser'));

// The trees were built by the parser of the README table: a bump of the table without a regeneration fails here.
{
  const readme = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'README.md'), 'utf8');
  const cell = (name) => new RegExp(`^\\| ${name} \\| ([^|]+?) \\|$`, 'm').exec(readme)[1];
  eq('UI-RN-58 the recorded trees were built by the TypeScript parser and TypeScript of the README table', `${cell('TypeScript parser')} ${cell('TypeScript')}`, `${trees._versions.parser} ${trees._versions.typescript}`);
}

// ---- the real half runs in CI: the group, the job and the image carry what it needs ---------------------------------------
{
  const read = (...p) => fs.readFileSync(path.join(fx.repo, ...p), 'utf8');
  check('UI-RN-58 UI-RN-59 the screen test is in the tests-eslint group, which has the real packages', read('scripts', 'ci-test-groups', 'eslint.list').split('\n').includes('sh tests/ui-rn-screen.test.sh'));
  const job = /^tests-eslint:\n([\s\S]*?)(?=^\S)/m.exec(read('.gitlab-ci.yml'));
  check('UI-RN-58 UI-RN-59 the tests-eslint job points UI_RN_LINT_DEPS at the packages of its image and requires them', job !== null && job[1].includes('UI_RN_LINT_DEPS: "/"') && job[1].includes('UI_RN_LINT_REQUIRE: "1"'));
  // The image installs the parser through typescript-eslint, which is the README pin of this layer.
  const readme = read('stack', 'ui-react-native', 'README.md');
  const cell = (name) => new RegExp(`^\\| ${name} \\| ([^|]+?) \\|$`, 'm').exec(readme)[1];
  const dockerfile = read('scripts', 'docker', 'agent-core-own-eslint', 'Dockerfile');
  check('UI-RN-58 UI-RN-59 the tests-eslint image installs the TypeScript parser and TypeScript versions of this layer\'s README table', dockerfile.includes(`typescript-eslint@${cell('TypeScript parser')}`) && dockerfile.includes(`typescript@${cell('TypeScript')}`));
  // In CI a missing package is a failure, never a silent corpus-only run.
  if (process.env.UI_RN_LINT_REQUIRE === '1') check('UI-RN-58 UI-RN-59 the real ESLint and parser are installed where UI_RN_LINT_REQUIRE=1', REAL, `UI_RN_LINT_DEPS=${process.env.UI_RN_LINT_DEPS}`);
}

// ---- ui-rn/screen-markup against the recorded trees -----------------------------------------------------------------
// A stand-in for the import resolver of the linkage reader: a relative specifier names a file that exists unless it
// says "missing"; a package specifier is no file of the project.
const resolve = (from, spec) => {
  if (!spec.startsWith('.') || spec.includes('missing')) return null;
  return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
};
const ctx = (file) => ({ file, screenDirs: ['src/screens'], components: ['src/components'], resolve });

for (const item of MARKUP) {
  const tree = trees[hashOf(item.source)];
  if (tree === undefined || tree.ast === undefined) { check(`UI-RN-58 the recorded tree of "${item.name}" exists (run tests/lib/ui-rn-screen-asts.gen.cjs after editing the corpus)`, false, JSON.stringify(tree)); continue; }
  const found = screenRules.markupFindings(tree.ast, ctx(item.file));
  eq(`UI-RN-57 UI-RN-58 UI-RN-61 UI-RN-62 "${item.name}": findings at the lines`, JSON.stringify(item.findings.map(([line]) => line)), JSON.stringify(found.map((f) => f.line)));
  item.findings.forEach(([line, text], i) => {
    check(`UI-RN-58 "${item.name}": the message of the finding at line ${line} names ${text}`, found[i] !== undefined && found[i].message.includes(text), found[i] && found[i].message);
  });
}

// ---- UI-RN-61: a palette component or another screen is found by the real resolver, through paths and baseUrl --------------
{
  const root = fx.project({});
  put(root, 'tsconfig.json', { compilerOptions: { baseUrl: 'src', paths: { '@ui/*': ['components/*'], '@lib/*': ['../lib/*'] } } });
  put(root, '.claude/ui-linkage.json', { components: ['src/components'] });
  for (const f of ['src/components/PageTitle.tsx', 'src/components/Card.tsx', 'lib/Widget.tsx']) put(root, f, 'export const X = 1;\n');
  for (const item of ALIASED) {
    const tree = trees[hashOf(item.source)];
    if (tree === undefined || tree.ast === undefined) { check(`UI-RN-61 the recorded tree of "${item.name}" exists`, false); continue; }
    const reports = [];
    screenRules.rules['screen-markup'].create({ options: [{ root, screenDirs: ['src/screens'], components: ['src/components'] }], filename: path.join(root, ...item.file.split('/')), report: (r) => reports.push(r) }).Program(tree.ast);
    eq(`UI-RN-61 "${item.name}": findings at the lines`, JSON.stringify(item.findings.map(([line]) => line)), JSON.stringify(reports.map((r) => r.loc.start.line)));
    item.findings.forEach(([line, text], i) => check(`UI-RN-61 "${item.name}": the message names ${text}`, reports[i] !== undefined && reports[i].message.includes(text), reports[i] && reports[i].message));
  }
}

// The cases of UI-RN-64: an object literal judged wherever it stands (a wrapper, an array, a conditional, a return, a call argument).
const EVERY_OBJECT = /Object.freeze|StyleSheet.create|array of style|conditional|logical|return|not bound to a name|inside of a flagged key/;
// ---- ui-rn/screen-style-props against the recorded trees ------------------------------------------------------------
for (const item of STYLES) {
  const tree = trees[hashOf(item.source)];
  if (tree === undefined || tree.ast === undefined) { check(`UI-RN-59 the recorded tree of "${item.name}" exists (run tests/lib/ui-rn-screen-asts.gen.cjs after editing the corpus)`, false, JSON.stringify(tree)); continue; }
  const found = screenRules.stylePropFindings(tree.ast);
  eq(`UI-RN-59 UI-RN-63${EVERY_OBJECT.test(item.name) ? " UI-RN-64" : ""} "${item.name}": findings at the lines`, JSON.stringify(item.findings.map(([line]) => line)), JSON.stringify(found.map((f) => f.line)));
  item.findings.forEach(([line, text], i) => {
    check(`UI-RN-59 "${item.name}": the message of the finding at line ${line} names the key ${text}`, found[i] !== undefined && found[i].message.includes(`key ${text} `), found[i] && found[i].message);
  });
}
{
  // The allowed keys of UI-RN-59, as a table: each passes, and a key beside the list does not.
  const allowed = 'display flex flexBasis flexDirection flexGrow flexShrink flexWrap justifyContent alignItems alignSelf alignContent gap rowGap columnGap padding paddingTop paddingBottom paddingLeft paddingRight paddingHorizontal paddingVertical paddingStart paddingEnd margin marginTop marginBottom marginLeft marginRight marginHorizontal marginVertical marginStart marginEnd width height minWidth maxWidth minHeight maxHeight aspectRatio overflow direction'.split(' ');
  check('UI-RN-59 every key of the allowed list is a layout key', allowed.every((k) => screenRules.isLayoutKey(k)), allowed.filter((k) => !screenRules.isLayoutKey(k)).join(' '));
  const denied = 'backgroundColor color borderWidth borderColor borderRadius shadowColor shadowOpacity elevation fontSize fontFamily fontWeight lineHeight opacity transform position zIndex top left right bottom paddingx marginal gapx tintColor'.split(' ');
  check('UI-RN-59 a colour, border, shadow, font, opacity, transform, position or zIndex key is no layout key', denied.every((k) => !screenRules.isLayoutKey(k)), denied.filter((k) => screenRules.isLayoutKey(k)).join(' '));
}

// ---- the ESLint plugin glue ------------------------------------------------------------------------------------------
{
  eq('UI-RN-58 UI-RN-59 the screen rules are screen-markup and screen-style-props', 'screen-markup screen-style-props', Object.keys(screenRules.rules).sort().join(' '));
  const item = MARKUP.find((i) => i.name === 'several findings are reported in order');
  const reports = [];
  const root = path.join(path.parse(process.cwd()).root, 'project');
  const markup = screenRules.rules['screen-markup'];
  check('UI-RN-58 the markup rule requires the root, screenDirs and components options', ['root', 'screenDirs', 'components'].every((k) => markup.meta.schema[0].required.includes(k)));
  // The rule resolves imports against the project's files: a root with none leaves every import unresolved, which is
  // enough to see that the findings reach ESLint with the line of the construct.
  const context = { options: [{ root, screenDirs: ['src/screens'], components: ['src/components'] }], filename: path.join(root, ...item.file.split('/')), report: (r) => reports.push(r) };
  markup.create(context).Program(trees[hashOf(item.source)].ast);
  check('UI-RN-58 each finding is reported with the line of the construct and a message', reports.length >= 3 && reports.every((r) => typeof r.loc.start.line === 'number' && r.message.length > 0), JSON.stringify(reports));
  const style = STYLES.find((i) => i.name === 'colour, border, shadow, font, opacity, transform');
  const styleReports = [];
  screenRules.rules['screen-style-props'].create({ options: [], filename: path.join(root, ...style.file.split('/')), report: (r) => styleReports.push(r) }).Program(trees[hashOf(style.source)].ast);
  eq('UI-RN-59 the style rule reports the lines of the bad keys', '3,4,5,6,7,8,9,10', styleReports.map((r) => r.loc.start.line).join(','));
}

// ---- the shipped config ----------------------------------------------------------------------------------------------
function projectWithParser(options) {
  const o = options || {};
  const root = fx.project({ layer: true });
  // A stand-in for the parser package: the config only has to find and register it.
  put(root, 'node_modules/@typescript-eslint/parser/package.json', { name: '@typescript-eslint/parser', version: '0.0.0', main: 'index.js' });
  put(root, 'node_modules/@typescript-eslint/parser/index.js', 'module.exports = { parse() { throw new Error("stand-in"); }, parseForESLint() { throw new Error("stand-in"); } };\n');
  if (o.config) put(root, '.claude/ui-react-native.json', o.config);
  if (o.linkage) put(root, '.claude/ui-linkage.json', o.linkage);
  return root;
}
function loadShipped(root) {
  const r = run('-e', [`const c = require(${JSON.stringify(path.join(root, '.claude/stack/ui-react-native/tooling/eslint.config.cjs'))}); console.log(JSON.stringify(c.map((e) => ({ files: e.files, ignores: e.ignores, rules: e.rules, plugins: Object.entries(e.plugins).map(([k, p]) => [k, Object.keys(p.rules).sort().join(' ')]) }))));`], { cwd: root });
  return r.status === 0 ? JSON.parse(r.stdout) : r;
}
{
  const root = projectWithParser({});
  const config = loadShipped(root);
  check('UI-RN-57 the shipped config loads with the screen rules', Array.isArray(config), config && config.stderr);
  eq('UI-RN-56 the config has the style entry, the screen entry and the screen stylesheet entry', 3, config.length);
  const screens = config[1];
  eq('UI-RN-56 the default screen directory src/screens: the .tsx and .jsx files under it', 'src/screens/**/*.tsx src/screens/**/*.jsx', screens.files.join(' '));
  eq('UI-RN-56 a story, a test and a spec file are no screen', '**/*.stories.* **/*.test.* **/*.spec.*', screens.ignores.join(' '));
  eq('UI-RN-57 the markup rule is an error and gets the root, the screen directories and the component directories', JSON.stringify(['error', { root, screenDirs: ['src/screens'], components: ['src'] }]), JSON.stringify(screens.rules['ui-rn/screen-markup']));
  const sheets = config[2];
  eq('UI-RN-59 the default screenStyles directory: the three kinds of style file under design/style/screens', 'design/style/screens/**/*.styles.ts design/style/screens/**/*.styles.ios.ts design/style/screens/**/*.styles.android.ts', sheets.files.join(' '));
  eq('UI-RN-59 the stylesheet rule is an error', 'error', sheets.rules['ui-rn/screen-style-props']);
  eq('UI-RN-63 the values stay judged: the import and value rules apply to the screen stylesheets too', 'error error', `${sheets.rules['ui-rn/style-imports'][0]} ${sheets.rules['ui-rn/style-values'][0]}`);
  const names = new Set(config.flatMap((e) => e.plugins.map(([k, rulesOf]) => `${k}:${rulesOf}`)));
  eq('UI-RN-57 UI-RN-59 one plugin ui-rn holds the four rules in every entry', 'ui-rn:screen-markup screen-style-props style-imports style-values', [...names].join(' '));

  const moved = loadShipped(projectWithParser({ config: { screenDirs: ['app/screens', 'app/flows/'] }, linkage: { screenStyles: 'app/layout', components: ['app/ui'] } }));
  eq('UI-RN-56 screenDirs names several directories', 'app/screens/**/*.tsx app/screens/**/*.jsx app/flows/**/*.tsx app/flows/**/*.jsx', moved[1].files.join(' '));
  eq('UI-RN-57 the component directories of the linkage config are the palette', JSON.stringify(['app/ui']), JSON.stringify(moved[1].rules['ui-rn/screen-markup'][1].components));
  eq('UI-RN-59 screenStyles of the linkage config moves the stylesheet entry', 'app/layout/**/*.styles.ts app/layout/**/*.styles.ios.ts app/layout/**/*.styles.android.ts', moved[2].files.join(' '));
  const none = loadShipped(projectWithParser({ config: { screenDirs: [] } }));
  eq('UI-RN-56 an empty screenDirs leaves no screen entry (ESLint refuses an empty files list)', 2, none.length);

  const globs = run(path.join(TOOLING, 'ui-rn-lint.cjs'), ['--root', root, 'globs']).stdout.trim().split('\n');
  check('UI-RN-56 UI-RN-59 the runner prints the screen globs and the screen stylesheet globs too', globs.includes('src/screens/**/*.tsx') && globs.includes('src/screens/**/*.jsx') && globs.includes('design/style/screens/**/*.styles.ts'), globs.join(' '));
  eq('UI-RN-56 the runner lists each glob once', globs.length, new Set(globs).size);
}

// ---- UI-RN-60: the input list of the lint job -----------------------------------------------------------------------
{
  const yml = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'ci', 'ui-rn-lint.yml'), 'utf8');
  check('UI-RN-60 the lint job lists the screen components and the screen stylesheets in its input list', yml.includes("- '$UI_RN_SCREENS_INPUT'") && yml.includes("- '$UI_RN_SCREENSTYLES_INPUT'"));
  check('UI-RN-60 the defaults are src/screens and design/style/screens, the defaults of screenDirs and screenStyles', yml.includes('UI_RN_SCREENS_INPUT: "src/screens/**/*"') && yml.includes('UI_RN_SCREENSTYLES_INPUT: "design/style/screens/**/*"'));
}

// ---- the real thing, when the packages are installed -----------------------------------------------------------------
if (REAL) {
  const parser = require(require.resolve('@typescript-eslint/parser', { paths: [DEPS] }));
  for (const item of CORPUS) {
    eq(`UI-RN-58 UI-RN-59 the recorded tree of "${item.name}" is what the installed parser builds`, JSON.stringify(trees[hashOf(item.source)]), JSON.stringify(treeOf(parser, item.source, item.style !== true)));
  }
  const root = fx.project({ layer: true });
  fs.symlinkSync(path.join(DEPS, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  put(root, 'design/style/tokens.ts', 'export const space2 = 8 as const;\n');
  for (const f of fs.readdirSync(path.join(root, 'design/style'))) if (f.endsWith('.styles.ts')) fs.rmSync(path.join(root, 'design/style', f));
  put(root, '.claude/ui-linkage.json', { components: ['src/components'] });
  put(root, 'src/components/PageTitle.tsx', 'export const PageTitle = (p: { text: string }) => null;\n');
  put(root, 'src/screens/Header.tsx', "import { View } from 'react-native';\nexport const Header = () => <View />;\n");
  const lint = () => run(path.join(root, '.claude/stack/ui-react-native/tooling/ui-rn-lint.cjs'), ['--root', root], { cwd: root });
  const HEAD = "import { SafeAreaView, ScrollView, View, Text, Pressable } from 'react-native';\nimport { PageTitle } from '../components/PageTitle';\nimport { Header } from './Header';\n";
  const home = (body) => `${HEAD}export const Home = () => (\n${body}\n);\n`;

  put(root, 'src/screens/Home.tsx', home("  <SafeAreaView>\n    <ScrollView>\n      <Header />\n      <PageTitle text={t('home.title')} />\n    </ScrollView>\n  </SafeAreaView>"));
  eq('UI-RN-57 real ESLint: containers, a palette component and another screen pass', 0, lint().status);

  const cases = [
    ['<Text>', '  <View>\n    <Text>Hi</Text>\n  </View>', /Home\.tsx[\s\S]*6:1[\s\S]*<Text>[\s\S]*ui-rn\/screen-markup/],
    ['a bare text node', '  <View>\n    Hi\n  </View>', /Home\.tsx[\s\S]*6:1[\s\S]*"Hi"/],
    ["a {'Hi'} child", "  <View>\n    {'Hi'}\n  </View>", /Home\.tsx[\s\S]*6:1[\s\S]*"Hi"/],
    ['a text prop on a container', '  <View accessibilityLabel="x" />', /Home\.tsx[\s\S]*5:1[\s\S]*accessibilityLabel/],
    ['<Pressable>', '  <View>\n    <Pressable />\n  </View>', /Home\.tsx[\s\S]*6:1[\s\S]*<Pressable>/],
  ];
  for (const [label, body, pattern] of cases) {
    put(root, 'src/screens/Home.tsx', home(body));
    const r = lint();
    eq(`UI-RN-58 real ESLint: ${label} in a screen fails the job`, 1, r.status);
    check(`UI-RN-58 real ESLint: ${label} is reported with file, line and the rule`, pattern.test(r.stdout), r.stdout + r.stderr);
    eq(`UI-RN-58 real ESLint: ${label} is one finding`, 1, (r.stdout.match(/ui-rn\/screen-markup/g) || []).length);
  }
  put(root, 'src/screens/Home.tsx', home('  <View />'));
  put(root, 'src/screens/Home.stories.tsx', 'export const S = () => <Text>Hi</Text>;\n');
  put(root, 'src/screens/Home.test.tsx', 'export const T = () => <Text>Hi</Text>;\n');
  put(root, 'src/screens/Home.spec.jsx', 'export const T = () => <Text>Hi</Text>;\n');
  put(root, 'src/elsewhere/Other.tsx', 'export const O = () => <Text>Hi</Text>;\n');
  eq('UI-RN-56 real ESLint: a story, a test, a spec and a file outside screenDirs with <Text> have no finding', 0, lint().status);
  put(root, 'src/screens/Plain.jsx', 'export const P = () => <Text>Hi</Text>;\n');
  const jsx = lint();
  eq('UI-RN-56 real ESLint: a .jsx screen is judged', 1, jsx.status);
  fs.rmSync(path.join(root, 'src/screens/Plain.jsx'));

  put(root, 'design/style/screens/home.styles.ts', "import { space2 } from '../tokens';\nexport const root = { gap: space2, flexDirection: 'row' };\n");
  eq('UI-RN-59 real ESLint: a layout stylesheet with token values passes', 0, lint().status);
  for (const [label, body, pattern] of [
    ['backgroundColor', 'backgroundColor: space2', /home\.styles\.ts[\s\S]*2:1[\s\S]*backgroundColor/],
    ['zIndex', 'zIndex: 1', /home\.styles\.ts[\s\S]*2:1[\s\S]*zIndex/],
    ['a raw size in a layout key (the value rule)', 'gap: 8', /home\.styles\.ts[\s\S]*2:1[\s\S]*ui-rn\/style-values/],
  ]) {
    put(root, 'design/style/screens/home.styles.ts', `import { space2 } from '../tokens';\nexport const root = { ${body} };\n`);
    const r = lint();
    eq(`UI-RN-59 real ESLint: ${label} in a screen stylesheet fails the job`, 1, r.status);
    check(`UI-RN-59 real ESLint: ${label} is reported with file, line and the key or rule`, pattern.test(r.stdout), r.stdout + r.stderr);
  }
  for (const [label, source, pattern] of [
    ['Object.freeze', 'export const styles = Object.freeze({ root: { zIndex: 1 } });', /3:1[\s\S]*zIndex/],
    ['an array', 'export const styles = [{ zIndex: 1 }];', /3:1[\s\S]*zIndex/],
    ['a conditional', 'export const styles = flag ? { zIndex: 1 } : {};', /3:1[\s\S]*zIndex/],
    ['a function return', 'export const styles = () => ({ zIndex: 1 });', /3:1[\s\S]*zIndex/],
  ]) {
    put(root, 'design/style/screens/home.styles.ts', `import { space2 } from '../tokens';\n\n${source}\n`);
    const r = lint();
    eq(`UI-RN-59 UI-RN-63 UI-RN-64 real ESLint: a bad key inside ${label} in a screen stylesheet fails the job`, 1, r.status);
    check(`UI-RN-59 UI-RN-63 UI-RN-64 real ESLint: a bad key inside ${label} is reported with line and key`, pattern.test(r.stdout) && /screen-style-props/.test(r.stdout), r.stdout + r.stderr);
  }
  fs.rmSync(path.join(root, 'design/style/screens/home.styles.ts'));
  // A style file outside screenStyles is not judged for layout: a palette element's style file holds colours.
  put(root, 'design/style/btn.styles.ts', "import { space2 } from './tokens';\nexport const root = { backgroundColor: space2 };\n");
  eq('UI-RN-63 real ESLint: a style file outside screenStyles may hold a colour key', 0, lint().status);
  // screenStyles moved outside the style directory: the stylesheet is still judged for layout, imports and values.
  put(root, '.claude/ui-linkage.json', { components: ['src/components'], screenStyles: 'layout/screens' });
  put(root, 'layout/screens/home.styles.ts', "import { space2 } from '../../design/style/tokens';\nexport const root = { zIndex: 1, padding: 8 };\n");
  const outside = lint();
  eq('UI-RN-63 real ESLint: a screenStyles directory outside the style directory is judged', 1, outside.status);
  check('UI-RN-59 real ESLint: it reports the key and, from the value rule, the raw size', /zIndex/.test(outside.stdout) && /padding/.test(outside.stdout), outside.stdout);
}

finish(`ui-rn/screen-markup allows the six containers, the fragment, palette components and other screens and reports any other element, text in the markup and a text prop on a container; ui-rn/screen-style-props allows layout keys only and names the other key; the shipped config applies them to screenDirs and screenStyles; the runner and the lint job input list include both${REAL ? ' (also through the real ESLint)' : ''}`);
