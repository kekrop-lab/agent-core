// tests/lib/ui-rn-lint-cases.cjs — the cases of tests/ui-rn-lint.test.sh (facts UI-RN-5, UI-RN-10..13): the two
// ESLint rules of stack/ui-react-native (what a style file may import, what a value in it may be), the shipped config
// that applies them to the three kinds of style file, and the runner that picks the files and starts ESLint.
//
// The CI test images have no npm packages, so the rules are judged against the recorded syntax trees of
// tests/lib/ui-rn-lint-asts.json, built by the real TypeScript parser (tests/lib/ui-rn-lint-asts.gen.cjs) and keyed
// by the hash of each source in tests/lib/ui-rn-lint-corpus.cjs. When the packages ARE installed (the directory in
// UI_RN_LINT_DEPS holds node_modules with eslint, @typescript-eslint/parser and typescript), the same corpus is also
// parsed live and the recorded trees must equal it, and the shipped config is run through the real ESLint over a
// project of style files. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const { CORPUS } = require('./ui-rn-lint-corpus.cjs');
const { hashOf, treeOf } = require('./ui-rn-lint-tree.cjs');
const fx = require('./ui-rn-fixture.cjs');

const TOOLING = path.join(fx.repo, 'stack', 'ui-react-native', 'tooling');
const rules = require(path.join(TOOLING, 'ui-rn-style-rules.cjs'));
const trees = JSON.parse(fs.readFileSync(path.join(__dirname, 'ui-rn-lint-asts.json'), 'utf8'));
const DEPS = process.env.UI_RN_LINT_DEPS ? path.resolve(process.env.UI_RN_LINT_DEPS) : null;
const REAL = DEPS !== null && fs.existsSync(path.join(DEPS, 'node_modules', 'eslint')) && fs.existsSync(path.join(DEPS, 'node_modules', '@typescript-eslint', 'parser'));

// ---- the rules against the recorded trees -----------------------------------------------------------------------
const ROOT = path.join(path.parse(process.cwd()).root, 'project');
const abs = (rel) => path.join(ROOT, ...rel.split('/'));
const tokensFile = abs('design/style/tokens.ts');

// The trees were built by the parser of the README table: a bump of the table without a regeneration fails here.
{
  const readme = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'README.md'), 'utf8');
  const cell = (name) => new RegExp(`^\\| ${name} \\| ([^|]+?) \\|$`, 'm').exec(readme)[1];
  eq('UI-RN-13 the recorded trees were built by the TypeScript parser and TypeScript of the README table', `${cell('TypeScript parser')} ${cell('TypeScript')}`, `${trees._versions.parser} ${trees._versions.typescript}`);
}

let parseErrors = 0;
for (const item of CORPUS) {
  const recorded = trees[hashOf(item.source)];
  if (recorded === undefined) {
    check(`UI-RN-10 the recorded tree of "${item.name}" exists (run tests/lib/ui-rn-lint-asts.gen.cjs after editing the corpus)`, false);
    continue;
  }
  if (item.parseError) {
    parseErrors++;
    check(`UI-RN-13 "${item.name}": the parser rejects it, and says where`, recorded.error !== undefined && typeof recorded.line === 'number', JSON.stringify(recorded));
    continue;
  }
  check(`UI-RN-10 "${item.name}": the parser accepts it`, recorded.ast !== undefined, JSON.stringify(recorded));
  if (recorded.ast === undefined) continue;
  const ctx = { file: abs(item.file), tokensFile };
  const imports = rules.importFindings(recorded.ast, ctx);
  eq(`UI-RN-10 "${item.name}": import findings at the lines`, JSON.stringify(item.imports), JSON.stringify(imports.map((f) => f.line)));
  const values = rules.valueFindings(recorded.ast, ctx);
  eq(`UI-RN-11 UI-RN-12 "${item.name}": value findings at the lines`, JSON.stringify(item.values.map(([line]) => line)), JSON.stringify(values.map((f) => f.line)));
  item.values.forEach(([line, text], i) => {
    check(`UI-RN-11 "${item.name}": the message of the finding at line ${line} names ${text}`, values[i] !== undefined && values[i].message.includes(text), values[i] && values[i].message);
  });
}
check('UI-RN-13 the corpus has an unparsable file', parseErrors >= 2);

// Every form of loading a module is a finding (UI-RN-10): the corpus above holds each of them, naming the rule's reach.
{
  const reported = new Set();
  for (const item of CORPUS) {
    if (item.parseError || item.imports.length === 0) continue;
    for (const f of rules.importFindings(trees[hashOf(item.source)].ast, { file: abs(item.file), tokensFile })) reported.add(f.message.includes('computed') ? 'computed' : 'literal');
  }
  check('UI-RN-10 a literal specifier and a computed one are both findings', reported.has('literal') && reported.has('computed'));
  const forms = ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression', 'TSImportEqualsDeclaration', 'TSImportType'];
  const seen = new Set();
  for (const item of CORPUS) {
    if (item.parseError || item.imports.length === 0) continue;
    const walk = (n) => { if (n && typeof n === 'object') { if (n.type) seen.add(n.type); for (const k of Object.keys(n)) walk(n[k]); } };
    walk(trees[hashOf(item.source)].ast);
  }
  for (const form of forms) check(`UI-RN-10 the corpus rejects a ${form}`, seen.has(form));
  check('UI-RN-10 the corpus rejects a require() call', CORPUS.some((i) => /\brequire\(/.test(i.source) && (i.imports || []).length > 0));
}

// ---- the ESLint plugin glue --------------------------------------------------------------------------------------
{
  const { plugin } = rules;
  eq('UI-RN-10 the plugin has exactly the two rules', 'style-imports style-values', Object.keys(plugin.rules).sort().join(' '));
  const item = CORPUS.find((i) => i.name === 'several problems are all reported, in order');
  const reports = [];
  const context = { options: [{ tokensFile }], filename: abs(item.file), report: (r) => reports.push(r) };
  plugin.rules['style-values'].create(context).Program(trees[hashOf(item.source)].ast);
  eq('UI-RN-13 each finding is reported with the file\'s line (ESLint names the file)', '2,2,2', reports.map((r) => r.loc.start.line).join(','));
  check('UI-RN-11 the report carries the message', reports.every((r) => typeof r.message === 'string' && r.message.length > 0));
  const bad = CORPUS.find((i) => i.name === 'several imports: only the bad ones are reported');
  const importReports = [];
  plugin.rules['style-imports'].create({ options: [{ tokensFile }], filename: abs(bad.file), report: (r) => importReports.push(r) }).Program(trees[hashOf(bad.source)].ast);
  eq('UI-RN-10 the import rule reports the lines of the bad imports', '2,4', importReports.map((r) => r.loc.start.line).join(','));
  check('UI-RN-10 the rule requires its tokensFile option', plugin.rules['style-imports'].meta.schema[0].required.includes('tokensFile'));
}

// ---- the shipped config ------------------------------------------------------------------------------------------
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
// The style files of the three kinds in a list of directories, as the config and the runner print them.
const KINDS = ['styles.ts', 'styles.ios.ts', 'styles.android.ts'];
const globsOf = (dirs) => dirs.flatMap((d) => KINDS.map((k) => `${d}/**/*.${k}`));
// The `design/` subfolder of every entity of the fixture (UI-ENT-1), in the order of the entity paths.
const ENTITY_DESIGNS = ['src/features/shop/screens/home/design', 'src/ui/base/controls/btn/design', 'src/ui/base/controls/card/design', 'src/ui/base/controls/lone/design'];
function loadShipped(root) {
  const r = run('-e', [`const c = require(${JSON.stringify(path.join(root, '.claude/stack/ui-react-native/tooling/eslint.config.cjs'))}); console.log(JSON.stringify(c.map((e) => ({ files: e.files, rules: e.rules, plugins: Object.keys(e.plugins), parser: typeof e.languageOptions.parser.parse }))));`], { cwd: root });
  return r.status === 0 ? JSON.parse(r.stdout) : r;
}
{
  const root = projectWithParser({});
  const config = loadShipped(root);
  check('UI-RN-10 the shipped config loads from the vendored path (the parser is found in the project)', Array.isArray(config), config && config.stderr);
  const entry = config[0];
  eq('UI-RN-5 UI-RN-10 the config covers the three kinds of style file under the style directory, the component directories and the design subfolder of every entity', globsOf(['design/style', 'src', ...ENTITY_DESIGNS]).join(' '), entry.files.join(' '));
  eq('UI-RN-10 the plugin is registered as ui-rn', 'ui-rn', entry.plugins.join(' '));
  eq('UI-RN-10 both rules are errors', 'error error', `${entry.rules['ui-rn/style-imports'][0]} ${entry.rules['ui-rn/style-values'][0]}`);
  eq('UI-RN-10 the token file is <style>/tokens.ts under the root', path.join(root, 'design', 'style', 'tokens.ts'), entry.rules['ui-rn/style-imports'][1].tokensFile);
  eq('UI-RN-10 the TypeScript parser is the one in use', 'function', entry.parser);
  const moved = loadShipped(projectWithParser({ config: { style: 'app/style' }, linkage: { components: ['app/ui', 'app/screens'] } }));
  eq('UI-RN-10 the directories come from the React Native config and the linkage config, and the design subfolders of the entities are covered whichever component directories are listed', globsOf(['app/style', 'app/ui', 'app/screens', ...ENTITY_DESIGNS]).join(' '), moved[0].files.join(' '));
  eq('UI-RN-10 the token file follows the style directory', path.join('app', 'style', 'tokens.ts'), path.relative(path.join(root, '..'), moved[0].rules['ui-rn/style-imports'][1].tokensFile).split(path.sep).slice(1).join(path.sep));
  const globs = run(path.join(TOOLING, 'ui-rn-lint.cjs'), ['--root', root, 'globs']);
  eq('UI-RN-10 UI-RN-56 the runner prints the same globs, then the screen globs of the folder of each screen entity', [...entry.files, 'src/features/shop/screens/home/**/*.tsx', 'src/features/shop/screens/home/**/*.jsx'].join('\n'), globs.stdout.trim());
}

// ---- the runner, with a stand-in for ESLint ------------------------------------------------------------------
function withFakeEslint(root) {
  put(root, 'node_modules/eslint/package.json', { name: 'eslint', version: '0.0.0', bin: { eslint: 'bin/eslint.js' } });
  put(root, 'node_modules/eslint/bin/eslint.js', "require('fs').appendFileSync(process.env.FAKE_ESLINT_LOG, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }) + '\\n');\nprocess.exit(Number(process.env.FAKE_ESLINT_EXIT || 0));\n");
}
function runner(root, exitCode) {
  const log = path.join(root, 'eslint.log');
  fs.rmSync(log, { force: true });
  const r = run(path.join(TOOLING, 'ui-rn-lint.cjs'), ['--root', root], { env: Object.assign({}, process.env, { FAKE_ESLINT_LOG: log, FAKE_ESLINT_EXIT: String(exitCode) }) });
  return { status: r.status, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [] };
}
{
  const root = projectWithParser({});
  withFakeEslint(root);
  const clean = runner(root, 0);
  eq('UI-RN-10 the runner passes a clean ESLint run (exit)', 0, clean.status);
  eq('UI-RN-10 the runner starts ESLint once, in the project root', 1, clean.calls.length);
  eq('UI-RN-10 with no ESLint config of the project it uses the shipped one', path.join(TOOLING, 'eslint.config.cjs'), clean.calls[0].args[clean.calls[0].args.indexOf('--config') + 1]);
  check('UI-RN-5 it passes the globs of the three kinds of style file, and a missing directory is no error', clean.calls[0].args.includes('--no-error-on-unmatched-pattern') && clean.calls[0].args.includes('design/style/**/*.styles.ios.ts') && clean.calls[0].args.includes('src/**/*.styles.android.ts') && clean.calls[0].args.includes('src/ui/base/controls/btn/design/**/*.styles.ts'), clean.calls[0].args.join(' '));
  eq('UI-RN-10 ESLint finding problems (exit 1) fails the job (exit 1)', 1, runner(root, 1).status);
  const crashed = runner(root, 2);
  eq('UI-RN-13 ESLint failing to run (exit 2) never passes: exit 1', 1, crashed.status);
  check('UI-RN-13 and the runner says so', crashed.stderr.includes('could not run'), crashed.stderr);
  eq('UI-RN-13 ESLint killed by a signal-like exit code never passes', 1, runner(root, 130).status);
  put(root, 'eslint.config.cjs', 'module.exports = [];\n');
  const own = runner(root, 0);
  check('UI-RN-10 with a config of the project\'s own the runner passes no --config (the project includes the shipped one)', !own.calls[0].args.includes('--config'), own.calls[0].args.join(' '));
  const bare = fx.project({ layer: true });
  // The runner also looks up from its own directory, so an image with ESLint at an ancestor (/node_modules in the tests-eslint
  // image) would find it; a preload makes the package unresolvable whatever the image carries.
  const hide = tmp('ui-rn-no-eslint');
  put(hide, 'hide-eslint.cjs', "const M = require('module');\nconst orig = M._resolveFilename;\nM._resolveFilename = function (request, ...rest) {\n  if (request === 'eslint' || request.startsWith('eslint/')) { const e = new Error(`Cannot find module '${request}'`); e.code = 'MODULE_NOT_FOUND'; throw e; }\n  return orig.call(this, request, ...rest);\n};\n");
  const missing = run(path.join(TOOLING, 'ui-rn-lint.cjs'), ['--root', bare], { env: Object.assign({}, process.env, { NODE_OPTIONS: `--require=${path.join(hide, 'hide-eslint.cjs').replace(/\\/g, '/')}` }) });
  eq('UI-RN-10 without ESLint installed the runner fails (exit)', 1, missing.status);
  check('UI-RN-10 and names the table of versions', missing.stderr.includes('ESLint is not installed') && missing.stderr.includes('README.md'), missing.stderr);
  eq('UI-RN-10 an unknown command is a usage error', 2, run(path.join(TOOLING, 'ui-rn-lint.cjs'), ['--root', root, 'fix']).status);
}

// ---- the real thing, when the packages are installed -------------------------------------------------------------
// In CI a missing package is a failure, never a silent corpus-only run.
if (process.env.UI_RN_LINT_REQUIRE === '1') check('UI-RN-10 the real ESLint and parser are installed where UI_RN_LINT_REQUIRE=1', REAL, `UI_RN_LINT_DEPS=${process.env.UI_RN_LINT_DEPS}`);
if (REAL) {
  for (const item of CORPUS) {
    const live = treeOf(require(require.resolve('@typescript-eslint/parser', { paths: [DEPS] })), item.source);
    eq(`UI-RN-10 the recorded tree of "${item.name}" is what the installed parser builds`, JSON.stringify(trees[hashOf(item.source)]), JSON.stringify(live));
  }
  const root = fx.project({ layer: true });
  fs.symlinkSync(path.join(DEPS, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  put(root, 'design/style/tokens.ts', 'export const space2 = 8 as const;\nexport const colorBrandPrimary = "#0055ff" as const;\n');
  for (const f of fs.readdirSync(path.join(root, 'design/style'))) if (f.endsWith('.styles.ts') && f !== 'tokens.ts') fs.rmSync(path.join(root, 'design/style', f));
  // The element stylesheets of the fixture lie in their entity folders, under the default components directory `src`, and
  // import a `./tokens` that is not there: they are the fixture's, not the cases', so they go too.
  for (const [, lower] of fx.ELEMENTS) fs.rmSync(path.join(root, 'src/ui/base/controls', lower, 'design', `${lower}.styles.ts`), { force: true });
  const lint = () => run(path.join(root, '.claude/stack/ui-react-native/tooling/ui-rn-lint.cjs'), ['--root', root], { cwd: root });
  put(root, 'design/style/ok.styles.ts', "import { space2, colorBrandPrimary } from './tokens';\nexport const root = { padding: space2 * 2, color: colorBrandPrimary, flex: 1, margin: 0, flexDirection: 'row' };\n");
  const ok = lint();
  eq('UI-RN-10 real ESLint: a clean style file passes', 0, ok.status);
  const cases = [
    ['bad-import.styles.ts', "import { View } from 'react-native';\nexport const a = {};\n", /bad-import\.styles\.ts[\s\S]*1:1[\s\S]*import/],
    ['bad-value.styles.ts', "import { space2 } from './tokens';\nexport const a = {\n  padding: space2 + 4,\n};\n", /bad-value\.styles\.ts[\s\S]*3:1/],
    ['bad.styles.ios.ts', "import { space2 } from './tokens';\nexport const a = { color: '#fff' };\n", /bad\.styles\.ios\.ts[\s\S]*2:1/],
    ['bad.styles.android.ts', "import { space2 } from './tokens';\nexport const a = { margin: 4 };\n", /bad\.styles\.android\.ts[\s\S]*2:1/],
    ['unparsable.styles.ts', "import { space2 } from './tokens';\nexport const a = { padding: ;\n", /unparsable\.styles\.ts[\s\S]*Parsing error/],
  ];
  for (const [file, source, pattern] of cases) {
    put(root, `design/style/${file}`, source);
    const r = lint();
    eq(`UI-RN-10 real ESLint: ${file} fails the job`, 1, r.status);
    check(`UI-RN-13 real ESLint: ${file} is reported with file and line`, pattern.test(r.stdout), r.stdout + r.stderr);
    fs.rmSync(path.join(root, 'design/style', file));
  }
  put(root, 'src/comp/comp.styles.ts', "import { space2 } from '../../design/style/tokens';\nexport const a = { padding: 8 };\n");
  eq('UI-RN-10 real ESLint: a style file in a components directory is covered', 1, lint().status);
  fs.rmSync(path.join(root, 'src/comp/comp.styles.ts'));
  // The design subfolder of an entity is covered whichever directories the linkage config lists as components (UI-RN-10).
  put(root, '.claude/ui-linkage.json', { components: ['elsewhere'] });
  eq('UI-RN-10 real ESLint: with no component directory over src the clean tree still passes', 0, lint().status);
  put(root, 'src/ui/base/controls/lone/design/lone.styles.ts', "import { View } from 'react-native';\nexport const a = {};\n");
  const entityLint = lint();
  eq('UI-RN-10 real ESLint: the style file of an entity in its design subfolder is judged though no component directory lists it', 1, entityLint.status);
  check('UI-RN-10 real ESLint: it is reported with its file and line', /lone\.styles\.ts[\s\S]*1:1[\s\S]*import/.test(entityLint.stdout), entityLint.stdout + entityLint.stderr);
}

finish(`the import rule rejects every form of loading a module but the token file, the value rule rejects raw colours, fonts, weights and sizes at any depth and what it cannot judge while accepting tokens, keywords, zero, proportions and token arithmetic, a parse error is reported with the line, the shipped config covers the default, ios and android style files in the style and component directories and in the design subfolder of every entity, and the runner never turns a failed or crashed ESLint into a pass${REAL ? ' (also through the real ESLint)' : ''}`);
