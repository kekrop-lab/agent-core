// tests/lib/ui-rn-screen-cases.cjs — the cases of tests/ui-rn-screen.test.sh (facts UI-RN-56, UI-RN-57, UI-RN-58,
// UI-RN-59, UI-RN-60, UI-RN-63, UI-RN-65): the two screen rules of stack/ui-react-native (what a screen component may
// render, what the stylesheet of a block, a screen or a layout may hold), the shipped config that applies them to the
// folders of the screen and layout entities and to their `design/` subfolders, and the runner that picks those files.
//
// Like tests/lib/ui-rn-lint-cases.cjs, the rules are judged against recorded syntax trees (tests/lib/
// ui-rn-screen-asts.json, built by the real TypeScript parser, tests/lib/ui-rn-screen-asts.gen.cjs) because the CI test
// images have no npm packages. When the packages ARE installed (UI_RN_LINT_DEPS=<dir whose node_modules holds eslint,
// @typescript-eslint/parser and typescript>) the same corpus is parsed live and the recorded trees must equal it, and
// the shipped config is run through the real ESLint over a project of screens. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, put, run, finish, readText } = require('./ui-assert.cjs');
const { CORPUS, MARKUP, ALIASED, STYLES } = require('./ui-rn-screen-corpus.cjs');
const { hashOf, treeOf } = require('./ui-rn-lint-tree.cjs');
const fx = require('./ui-rn-fixture.cjs');
const { renderFragment } = require('./app-root-render.cjs');

const TOOLING = path.join(fx.repo, 'stack', 'ui-react-native', 'tooling');
const screenRules = require(path.join(TOOLING, 'ui-rn-screen-rules.cjs'));
const trees = JSON.parse(fs.readFileSync(path.join(__dirname, 'ui-rn-screen-asts.json'), 'utf8'));
const DEPS = process.env.UI_RN_LINT_DEPS ? path.resolve(process.env.UI_RN_LINT_DEPS) : null;
const REAL = DEPS !== null && fs.existsSync(path.join(DEPS, 'node_modules', 'eslint')) && fs.existsSync(path.join(DEPS, 'node_modules', '@typescript-eslint', 'parser'));

// The trees were built by the parser of the README table: a bump of the table without a regeneration fails here.
{
  const readme = readText(path.join(fx.repo, 'stack', 'ui-react-native', 'README.md'));
  const cell = (name) => new RegExp(`^\\| ${name} \\| ([^|]+?) \\|$`, 'm').exec(readme)[1];
  eq('UI-RN-58 the recorded trees were built by the TypeScript parser and TypeScript of the README table', `${cell('TypeScript parser')} ${cell('TypeScript')}`, `${trees._versions.parser} ${trees._versions.typescript}`);
}

// ---- the real half runs in CI: the group, the job and the image carry what it needs ---------------------------------------
{
  const read = (...p) => readText(path.join(fx.repo, ...p));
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
const ctx = (file) => ({ file, screenFolders: ['src/screens'], components: ['src/components'], resolve });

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
    screenRules.rules['screen-markup'].create({ options: [{ root, screenFolders: ['src/screens'], components: ['src/components'] }], filename: path.join(root, ...item.file.split('/')), report: (r) => reports.push(r) }).Program(tree.ast);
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
  check('UI-RN-58 the markup rule requires the root, screenFolders and components options', ['root', 'screenFolders', 'components'].every((k) => markup.meta.schema[0].required.includes(k)));
  // The rule resolves imports against the project's files: a root with none leaves every import unresolved, which is
  // enough to see that the findings reach ESLint with the line of the construct.
  const context = { options: [{ root, screenFolders: ['src/screens'], components: ['src/components'] }], filename: path.join(root, ...item.file.split('/')), report: (r) => reports.push(r) };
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
// The style files of the three kinds in a list of directories, as the config prints them.
const KINDS = ['styles.ts', 'styles.ios.ts', 'styles.android.ts'];
const globsOf = (dirs) => dirs.flatMap((d) => KINDS.map((k) => `${d}/**/*.${k}`));
// A block entity (UI-STL-2) and a layout entity (UI-STL-3), added to a project that has a screen and base elements.
function addBlock(root) {
  const dir = 'src/features/shop/blocks/promo';
  put(root, `${dir}/design/samples/default.sample.tsx`, 'export default () => <View />;\n');
  put(root, `${dir}/design/promo.styles.ts`, 'export const root = { flex: 1 };\n');
  put(root, `${dir}/design/promo.json`, { level: 'block', id: 'DS-PROMO', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.sample.tsx` }], events: [], textSlots: [], styles: [`${dir}/design/promo.styles.ts`], builtFrom: ['DS-BTN'] });
}
function addLayout(root) {
  const dir = 'src/app/layouts/main';
  put(root, `${dir}/design/samples/default.sample.tsx`, 'export default () => <View />;\n');
  put(root, `${dir}/design/main.styles.ts`, 'export const root = { flex: 1 };\n');
  put(root, `${dir}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${dir}/design/samples/default.sample.tsx` }] });
}
// A file-name glob of the config as a regular expression: `**/` is any number of directories, `*` a part of a name.
const globRe = (g) => new RegExp(`^${g.split('**/').map((part) => part.split('*').map((x) => x.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('(?:.*/)?')}$`);
{
  const root = projectWithParser({});
  const config = loadShipped(root);
  check('UI-RN-57 the shipped config loads with the screen rules', Array.isArray(config), config && config.stderr);
  eq('UI-RN-56 UI-RN-59 the config has the style entry, the screen entry and the layout stylesheet entry', 3, config.length);
  const screens = config[1];
  eq('UI-RN-56 the screen components: the .tsx and .jsx files at any depth of the folder of the screen entity', 'src/features/shop/screens/home/**/*.tsx src/features/shop/screens/home/**/*.jsx', screens.files.join(' '));
  eq('UI-RN-56 a story, a test, a spec file and the design subfolder of the entity are no screen', '**/*.stories.* **/*.test.* **/*.spec.* src/features/shop/screens/home/design/**', screens.ignores.join(' '));
  eq('UI-RN-57 the markup rule is an error and gets the root, the folders of the screen entities and the component directories', JSON.stringify(['error', { root, screenFolders: ['src/features/shop/screens/home'], components: ['src'] }]), JSON.stringify(screens.rules['ui-rn/screen-markup']));
  const sheets = config[2];
  eq('UI-RN-59 UI-RN-63 the stylesheets that hold layout only: the design subfolder of the screen entity, and not that of a base element', globsOf(['src/features/shop/screens/home/design']).join(' '), sheets.files.join(' '));
  eq('UI-RN-59 the stylesheet rule is an error', 'error', sheets.rules['ui-rn/screen-style-props']);
  eq('UI-RN-63 the values stay judged: the import and value rules apply to these stylesheets too', 'error error', `${sheets.rules['ui-rn/style-imports'][0]} ${sheets.rules['ui-rn/style-values'][0]}`);
  const names = new Set(config.flatMap((e) => e.plugins.map(([k, rulesOf]) => `${k}:${rulesOf}`)));
  eq('UI-RN-57 UI-RN-59 one plugin ui-rn holds the four rules in every entry', 'ui-rn:screen-markup screen-style-props style-imports style-values', [...names].join(' '));

  // UI-RN-56, UI-RN-59: a layout entity holds screen components too, and a block, a screen and a layout hold layout only
  const rich = projectWithParser({ linkage: { components: ['app/ui'] } });
  addBlock(rich);
  addLayout(rich);
  put(rich, 'src/features/cart/screens/cart/design/cart.styles.ts', 'export const root = { flex: 1 };\n');
  put(rich, 'src/features/cart/screens/cart/design/samples/default.sample.tsx', 'export default () => <View />;\n');
  put(rich, 'src/features/cart/screens/cart/design/cart.json', { level: 'screen', route: '/cart', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: 'src/features/cart/screens/cart/design/samples/default.sample.tsx' }] });
  const moved = loadShipped(rich);
  const folders = ['src/app/layouts/main', 'src/features/cart/screens/cart', 'src/features/shop/screens/home'];
  eq('UI-RN-56 every screen entity and every layout entity adds the files of its folder, in the order of the paths', folders.flatMap((d) => [`${d}/**/*.tsx`, `${d}/**/*.jsx`]).join(' '), moved[1].files.join(' '));
  eq('UI-RN-56 the design subfolder of each of them is excluded', ['**/*.stories.*', '**/*.test.*', '**/*.spec.*', ...folders.map((d) => `${d}/design/**`)].join(' '), moved[1].ignores.join(' '));
  eq('UI-RN-57 the markup rule gets the folders of the screen and layout entities and the component directories of the linkage config', JSON.stringify({ root: rich, screenFolders: folders, components: ['app/ui'] }), JSON.stringify(moved[1].rules['ui-rn/screen-markup'][1]));
  const layoutDesigns = ['src/app/layouts/main/design', 'src/features/cart/screens/cart/design', 'src/features/shop/blocks/promo/design', 'src/features/shop/screens/home/design'];
  eq('UI-RN-59 the stylesheet entry holds the design subfolder of every block, screen and layout, in the order of the paths, and none of a base element', globsOf(layoutDesigns).join(' '), moved[2].files.join(' '));

  // UI-RN-59: a paint property in the stylesheet of a block is rejected, like one in a screen; that of a base element may paint (UI-RN-63)
  const withRule = (file) => moved.filter((e) => e.rules && e.rules['ui-rn/screen-style-props'] && e.files.some((g) => globRe(g).test(file)));
  for (const file of ['src/features/shop/blocks/promo/design/promo.styles.ts', 'src/features/shop/blocks/promo/design/promo.styles.ios.ts', 'src/features/shop/blocks/promo/design/promo.styles.android.ts', 'src/features/shop/screens/home/design/home.styles.ts', 'src/app/layouts/main/design/main.styles.ts']) {
    eq(`UI-RN-59 the layout rule applies to ${file}`, 1, withRule(file).length);
  }
  for (const file of ['src/ui/base/controls/btn/design/btn.styles.ts', 'src/ui/base/controls/btn/design/btn.styles.ios.ts', 'design/style/reset.styles.ts', 'src/features/shop/blocks/promo/promo.styles.ts']) {
    eq(`UI-RN-63 the layout rule does not apply to ${file}`, 0, withRule(file).length);
  }
  const paint = STYLES.find((i) => i.name === 'colour, border, shadow, font, opacity, transform');
  const paintFindings = screenRules.stylePropFindings(trees[hashOf(paint.source)].ast);
  eq('UI-RN-59 a block stylesheet with colour, border, shadow, font, opacity and transform keys: the rule the block entry carries reports each of them', paint.findings.map(([line]) => line).join(','), paintFindings.map((f) => f.line).join(','));
  eq('UI-RN-59 the first finding names the paint key', true, paintFindings[0].message.includes(`key ${paint.findings[0][1]} `));

  // a block alone: the stylesheet entry, and no screen to check
  const blockOnly = projectWithParser({});
  fs.rmSync(path.join(blockOnly, 'src/features/shop/screens/home'), { recursive: true });
  addBlock(blockOnly);
  const blockConfig = loadShipped(blockOnly);
  eq('UI-RN-59 a project with a block and no screen or layout entity has the style entry and the layout stylesheet entry', 2, blockConfig.length);
  eq('UI-RN-59 the stylesheet entry is the design subfolder of the block', globsOf(['src/features/shop/blocks/promo/design']).join(' '), blockConfig[1].files.join(' '));
  // no screen, layout or block entity: no screen rule and no stylesheet entry (ESLint refuses an entry with an empty files list)
  const bare = projectWithParser({});
  fs.rmSync(path.join(bare, 'src/features/shop/screens/home'), { recursive: true });
  const bareConfig = loadShipped(bare);
  check('UI-RN-56 UI-RN-59 a project with no screen, layout or block entity has no screen rule and no layout stylesheet entry', Array.isArray(bareConfig) && bareConfig.every((e) => !(e.rules && (e.rules['ui-rn/screen-style-props'] || e.rules['ui-rn/screen-markup']))), JSON.stringify(bareConfig));
  check('UI-RN-59 no entry of the config has an empty files list', Array.isArray(bareConfig) && bareConfig.every((e) => e.files.length > 0));
  eq('UI-RN-56 the style entry remains and is the only one', 1, bareConfig.length);

  const globs = run(path.join(TOOLING, 'ui-rn-lint.cjs'), ['--root', root, 'globs']).stdout.trim().split('\n');
  check('UI-RN-56 UI-RN-59 the runner prints the screen globs of the folder of the screen entity and the style globs of its design subfolder', globs.includes('src/features/shop/screens/home/**/*.tsx') && globs.includes('src/features/shop/screens/home/**/*.jsx') && globs.includes('src/features/shop/screens/home/design/**/*.styles.ts'), globs.join(' '));
  check('UI-RN-56 the runner prints no glob of the old screen directory', !globs.some((g) => g.startsWith('src/screens/')), globs.join(' '));
  eq('UI-RN-56 the runner lists each glob once', globs.length, new Set(globs).size);

  // UI-RN-56: a root that holds a directory of the old layout fails as UI-ENT-6 says, and the lint reports no result in its place
  const old = projectWithParser({});
  put(old, 'design/palette/DS-X.json', {});
  for (const args of [['globs']]) {
    const r = run(path.join(TOOLING, 'ui-rn-lint.cjs'), ['--root', old].concat(args));
    eq(`UI-RN-56 a directory of the old layout is a usage error of ui-rn-lint ${args[0] || 'run'} (exit)`, 2, r.status);
    check(`UI-RN-56 ui-rn-lint ${args[0] || 'run'} names the directory and the migration section and prints no result`, r.stdout === '' && r.stderr.includes('design/palette') && r.stderr.includes('Migrating from the old layout'), r.stdout + r.stderr);
  }
  const oldConfig = run('-e', [`require(${JSON.stringify(path.join(old, '.claude/stack/ui-react-native/tooling/eslint.config.cjs'))});`], { cwd: old });
  check('UI-RN-56 the shipped ESLint config fails on a root with an old layout directory, with no config in its place', oldConfig.status !== 0 && oldConfig.stderr.includes('Migrating from the old layout'), oldConfig.stderr);
}

// ---- UI-RN-60, UI-RN-65: the input list of the lint job -----------------------------------------------------------------
{
  // The fragment as the repository root sees it: the token of the application root is deleted.
  const yml = renderFragment(readText(path.join(fx.repo, 'stack', 'ui-react-native', 'ci', 'ui-rn-lint.yml')), '.');
  check('UI-RN-60 the lint job lists the screen and layout folders and the design subfolders in its input list', yml.includes("- '$UI_RN_SCREENS_INPUT'") && yml.includes("- '$UI_RN_DESIGN_INPUT'"));
  check('UI-RN-60 UI-RN-65 the defaults are the folders of the screen and layout entities and the design subfolders of all entities', yml.includes('UI_RN_SCREENS_INPUT: "src/{features/*/screens,app/layouts}/**/*"') && yml.includes('UI_RN_DESIGN_INPUT: "src/**/design/**/*"'));
  check('UI-RN-60 UI-RN-65 the variable of the old screen stylesheet directory is gone', !yml.includes('UI_RN_SCREENSTYLES_INPUT') && !yml.includes('design/style/screens'));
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
  // The element stylesheets of the fixture lie in the design subfolders of their entities, which the lint covers, and import a
  // `./tokens` that is not there: they are the fixture's, not the cases', so they go.
  for (const [, lower] of fx.ELEMENTS) fs.rmSync(path.join(root, 'src/ui/base/controls', lower, 'design', `${lower}.styles.ts`), { force: true });
  const SCREENS = 'src/features/shop/screens/home';
  put(root, '.claude/ui-linkage.json', { components: ['src/components'] });
  put(root, 'src/components/PageTitle.tsx', 'export const PageTitle = (p: { text: string }) => null;\n');
  put(root, `${SCREENS}/Header.tsx`, "import { View } from 'react-native';\nexport const Header = () => <View />;\n");
  const lint = () => run(path.join(root, '.claude/stack/ui-react-native/tooling/ui-rn-lint.cjs'), ['--root', root], { cwd: root });
  const HEAD = "import { SafeAreaView, ScrollView, View, Text, Pressable } from 'react-native';\nimport { PageTitle } from '../../../../components/PageTitle';\nimport { Header } from './Header';\n";
  const home = (body) => `${HEAD}export const Home = () => (\n${body}\n);\n`;

  put(root, `${SCREENS}/Home.tsx`, home("  <SafeAreaView>\n    <ScrollView>\n      <Header />\n      <PageTitle text={t('home.title')} />\n    </ScrollView>\n  </SafeAreaView>"));
  eq('UI-RN-57 real ESLint: containers, a palette component and another screen pass', 0, lint().status);

  const cases = [
    ['<Text>', '  <View>\n    <Text>Hi</Text>\n  </View>', /Home\.tsx[\s\S]*6:1[\s\S]*<Text>[\s\S]*ui-rn\/screen-markup/],
    ['a bare text node', '  <View>\n    Hi\n  </View>', /Home\.tsx[\s\S]*6:1[\s\S]*"Hi"/],
    ["a {'Hi'} child", "  <View>\n    {'Hi'}\n  </View>", /Home\.tsx[\s\S]*6:1[\s\S]*"Hi"/],
    ['a text prop on a container', '  <View accessibilityLabel="x" />', /Home\.tsx[\s\S]*5:1[\s\S]*accessibilityLabel/],
    ['<Pressable>', '  <View>\n    <Pressable />\n  </View>', /Home\.tsx[\s\S]*6:1[\s\S]*<Pressable>/],
  ];
  for (const [label, body, pattern] of cases) {
    put(root, `${SCREENS}/Home.tsx`, home(body));
    const r = lint();
    eq(`UI-RN-58 real ESLint: ${label} in a screen fails the job`, 1, r.status);
    check(`UI-RN-58 real ESLint: ${label} is reported with file, line and the rule`, pattern.test(r.stdout), r.stdout + r.stderr);
    eq(`UI-RN-58 real ESLint: ${label} is one finding`, 1, (r.stdout.match(/ui-rn\/screen-markup/g) || []).length);
  }
  put(root, `${SCREENS}/Home.tsx`, home('  <View />'));
  put(root, `${SCREENS}/Home.stories.tsx`, 'export const S = () => <Text>Hi</Text>;\n');
  put(root, `${SCREENS}/Home.test.tsx`, 'export const T = () => <Text>Hi</Text>;\n');
  put(root, `${SCREENS}/Home.spec.jsx`, 'export const T = () => <Text>Hi</Text>;\n');
  put(root, 'src/elsewhere/Other.tsx', 'export const O = () => <Text>Hi</Text>;\n');
  put(root, `${SCREENS}/design/samples/extra.sample.tsx`, 'export default () => <Text>Hi</Text>;\n');
  eq('UI-RN-56 real ESLint: a story, a test, a spec, a sample in the design subfolder and a file outside every screen folder with <Text> have no finding', 0, lint().status);
  put(root, `${SCREENS}/Plain.jsx`, 'export const P = () => <Text>Hi</Text>;\n');
  const jsx = lint();
  eq('UI-RN-56 real ESLint: a .jsx screen is judged', 1, jsx.status);
  fs.rmSync(path.join(root, `${SCREENS}/Plain.jsx`));

  const HOME_STYLE = 'src/features/shop/screens/home/design/home.styles.ts';
  const TOKENS = '../../../../../../design/style/tokens';
  put(root, HOME_STYLE, `import { space2 } from '${TOKENS}';\nexport const root = { gap: space2, flexDirection: 'row' };\n`);
  eq('UI-RN-59 real ESLint: a layout stylesheet with token values passes', 0, lint().status);
  // UI-RN-59: the stylesheet of a block is judged for layout like that of a screen; the style file of a base element paints.
  const PROMO = 'src/features/shop/blocks/promo';
  addBlock(root);
  put(root, `${PROMO}/design/promo.styles.ts`, `import { space2 } from '../../../../../../design/style/tokens';\nexport const root = { backgroundColor: space2 };\n`);
  const blockLint = lint();
  eq('UI-RN-59 real ESLint: a paint property in the stylesheet of a block fails the job', 1, blockLint.status);
  check('UI-RN-59 real ESLint: it is reported with file, line and the key', /promo\.styles\.ts[\s\S]*2:1[\s\S]*backgroundColor[\s\S]*ui-rn\/screen-style-props/.test(blockLint.stdout), blockLint.stdout + blockLint.stderr);
  put(root, 'src/ui/base/controls/btn/design/btn.styles.ts', "import { space2 } from '../../../../../../design/style/tokens';\nexport const root = { backgroundColor: space2 };\n");
  put(root, `${PROMO}/design/promo.styles.ts`, `import { space2 } from '../../../../../../design/style/tokens';\nexport const root = { padding: space2 };\n`);
  eq('UI-RN-59 UI-RN-63 real ESLint: a layout block stylesheet passes and the style file of a base element may paint', 0, lint().status);
  fs.rmSync(path.join(root, 'src/ui/base/controls/btn/design/btn.styles.ts'));
  for (const [label, body, pattern] of [
    ['backgroundColor', 'backgroundColor: space2', /home\.styles\.ts[\s\S]*2:1[\s\S]*backgroundColor/],
    ['zIndex', 'zIndex: 1', /home\.styles\.ts[\s\S]*2:1[\s\S]*zIndex/],
    ['a raw size in a layout key (the value rule)', 'gap: 8', /home\.styles\.ts[\s\S]*2:1[\s\S]*ui-rn\/style-values/],
  ]) {
    put(root, HOME_STYLE, `import { space2 } from '${TOKENS}';\nexport const root = { ${body} };\n`);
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
    put(root, HOME_STYLE, `import { space2 } from '${TOKENS}';\n\n${source}\n`);
    const r = lint();
    eq(`UI-RN-59 UI-RN-63 UI-RN-64 real ESLint: a bad key inside ${label} in a screen stylesheet fails the job`, 1, r.status);
    check(`UI-RN-59 UI-RN-63 UI-RN-64 real ESLint: a bad key inside ${label} is reported with line and key`, pattern.test(r.stdout) && /screen-style-props/.test(r.stdout), r.stdout + r.stderr);
  }
  fs.rmSync(path.join(root, HOME_STYLE));
  // A style file outside the design subfolder of a screen is not judged for layout: a palette element's style file holds colours.
  put(root, 'design/style/btn.styles.ts', "import { space2 } from './tokens';\nexport const root = { backgroundColor: space2 };\n");
  eq('UI-RN-63 real ESLint: a style file outside the design subfolder of a screen may hold a colour key', 0, lint().status);
  // another screen entity, outside the style directory: its stylesheet is judged for layout, imports and values too.
  put(root, 'src/features/cart/screens/cart/design/cart.styles.ts', "import { space2 } from '../../../../../../design/style/tokens';\nexport const root = { zIndex: 1, padding: 8 };\n");
  put(root, 'src/features/cart/screens/cart/design/samples/default.sample.tsx', 'export default () => <View />;\n');
  put(root, 'src/features/cart/screens/cart/design/cart.json', { level: 'screen', route: '/cart', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: 'src/features/cart/screens/cart/design/samples/default.sample.tsx' }] });
  const outside = lint();
  eq('UI-RN-63 real ESLint: the stylesheet of a second screen entity outside the style directory is judged', 1, outside.status);
  check('UI-RN-59 real ESLint: it reports the key and, from the value rule, the raw size', /zIndex/.test(outside.stdout) && /padding/.test(outside.stdout), outside.stdout);
}

finish(`ui-rn/screen-markup allows the six containers, the fragment, palette components and other screens and reports any other element, text in the markup and a text prop on a container; ui-rn/screen-style-props allows layout keys only and names the other key; the shipped config applies them to the folders of the screen and layout entities and to the design subfolders of the blocks, screens and layouts; the runner and the lint job input list include both${REAL ? ' (also through the real ESLint)' : ''}`);
