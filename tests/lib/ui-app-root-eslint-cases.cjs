// tests/lib/ui-app-root-eslint-cases.cjs — the cases of tests/ui-app-root-eslint.test.sh (fact UI-ROOT-8): the shared ESLint configurations of the layers,
// the React Native config (stack/ui-react-native/tooling/eslint.config.cjs) and the Angular boundaries config
// (stack/angular/tooling/eslint.boundaries.mjs with the cycle rule), run by the REAL ESLint from a package in `app/` that extends them through
// `../.claude/...`, started in the repository root and in `app/`; both must report what the same project laid out in the repository root reports.
//
// The two boundaries configs, Angular and React, are also loaded from the consumer's .claude/ with their packages linked into app/node_modules and run
// through the real ESLint. That the plugins are FOUND there is judged by tests/ui-app-root-eslint-lookup.test.sh: the image of this test holds them
// above every directory, where the ordinary lookup finds them too.
//
// Needs eslint, @typescript-eslint/parser and typescript (UI_RN_LINT_DEPS names the directory whose node_modules holds them) and
// eslint-plugin-boundaries, @eslint-community/eslint-plugin-eslint-comments and typescript-eslint (resolvable from this file upward):
// the image of the CI job tests-eslint has them. Anywhere else the part that needs a missing package prints one SKIP line, unless
// UI_RN_LINT_REQUIRE=1 or UI_ANGULAR_LINT_REQUIRE=1, which turn the absence into a failure (the CI job sets both).

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { createRequire } = require('module');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const notes = [];

// ---- a project laid out in the repository root or in app/, with the layers vendored the way a consumer holds them ---------------------
function copyDir(from, to, filter) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isFile() && filter(e.name)) fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
  }
}
function project(kind, files, config) {
  const top = tmp(`ui-app-root-eslint-${kind}`);
  const base = kind === 'app' ? 'app/' : '';
  put(top, '.git/HEAD', 'ref: refs/heads/main\n');
  if (kind === 'app') put(top, '.claude/project-layout.json', { appRoot: 'app' });
  copyDir(path.join(repo, 'tooling'), path.join(top, '.claude', 'tooling'), (n) => n === 'project-layout.cjs');
  copyDir(path.join(repo, 'stack', 'ui', 'tooling'), path.join(top, '.claude', 'stack', 'ui', 'tooling'), (n) => n.endsWith('.cjs'));
  copyDir(path.join(repo, 'stack', 'ui-react-native', 'tooling'), path.join(top, '.claude', 'stack', 'ui-react-native', 'tooling'), (n) => n.endsWith('.cjs'));
  for (const [rel, content] of Object.entries(files)) put(top, base + rel, content);
  for (const [rel, content] of Object.entries(config || {})) put(top, `.claude/${rel}`, content);
  return { top, app: path.join(top, base === '' ? '.' : 'app'), base };
}

// ---- the React Native config -------------------------------------------------------------------------------------------------------------
function reactNative() {
  const DEPS = process.env.UI_RN_LINT_DEPS ? path.resolve(process.env.UI_RN_LINT_DEPS) : null;
  const real = DEPS !== null && fs.existsSync(path.join(DEPS, 'node_modules', 'eslint')) && fs.existsSync(path.join(DEPS, 'node_modules', '@typescript-eslint', 'parser'));
  if (!real) {
    if (process.env.UI_RN_LINT_REQUIRE === '1') check('UI-ROOT-8 the real ESLint and parser are installed where UI_RN_LINT_REQUIRE=1', false, `UI_RN_LINT_DEPS=${process.env.UI_RN_LINT_DEPS}`);
    else notes.push('SKIP the React Native config: no eslint and TypeScript parser in UI_RN_LINT_DEPS');
    return;
  }
  const bin = path.join(path.dirname(require.resolve('eslint/package.json', { paths: [DEPS] })), 'bin', 'eslint.js');
  const files = {
    'design/style/tokens.ts': 'export const space2 = 8 as const;\n',
    'design/style/ok.styles.ts': "import { space2 } from './tokens';\nexport const a = { padding: space2 * 2 };\n",
    'design/style/bad.styles.ts': "import { space2 } from './tokens';\nexport const a = { padding: 4, margin: space2 };\n",
    // an element stylesheet in its entity folder, found by the entity discovery; its import is a finding
    'src/ui/base/controls/chip/design/chip.json': { level: 'base', id: 'DS-CHIP', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: 'src/ui/base/controls/chip/design/samples/default.html' }], events: [], textSlots: [], styles: ['src/ui/base/controls/chip/design/chip.styles.ts'] },
    'src/ui/base/controls/chip/design/samples/default.html': '<!-- sample -->\n',
    'src/ui/base/controls/chip/design/chip.styles.ts': "import { View } from 'react-native';\nexport const a = {};\n",
  };
  const config = "module.exports = [...require('../.claude/stack/ui-react-native/tooling/eslint.config.cjs')];\n";
  const lint = (fx, cwd) => {
    fs.rmSync(path.join(fx.app, 'node_modules'), { force: true, recursive: true });
    fs.symlinkSync(path.join(DEPS, 'node_modules'), path.join(fx.app, 'node_modules'), 'junction');
    const rel = (p) => path.relative(cwd, path.join(fx.app, p)).split(path.sep).join('/');
    const r = cp.spawnSync(process.execPath, [bin, '--config', rel('eslint.config.cjs'), '--no-error-on-unmatched-pattern', '--format', 'json', rel('design'), rel('src')], { cwd, encoding: 'utf8' });
    let parsed;
    try { parsed = JSON.parse(r.stdout); } catch (e) { return { status: r.status, error: r.stdout + r.stderr }; }
    // The files relative to the application root, with each message by rule and position.
    return {
      status: r.status,
      files: parsed.filter((f) => f.messages.length > 0).map((f) => ({ file: path.relative(fx.app, f.filePath).split(path.sep).join('/'), messages: f.messages.map((m) => `${m.line}:${m.column} ${m.ruleId}`) })).sort((a, b) => (a.file < b.file ? -1 : 1)),
    };
  };
  const reference = project('root', files);
  put(reference.top, 'eslint.config.cjs', config.replace('../.claude', './.claude'));
  const ref = lint(reference, reference.top);
  check('UI-ROOT-8 the reference project reports findings, so equal is not empty', Array.isArray(ref.files) && ref.files.length === 2, JSON.stringify(ref));
  const app = project('app', files);
  put(app.top, 'app/eslint.config.cjs', config);
  for (const [where, cwd] of [['the repository root', app.top], ['app/', app.app]]) {
    const got = lint(app, cwd);
    eq(`UI-ROOT-8 the React Native config started in ${where}: exit code`, ref.status, got.status);
    eq(`UI-ROOT-8 the React Native config started in ${where}: the findings`, JSON.stringify(ref.files), JSON.stringify(got.files));
  }
  notes.push('the React Native config through the real ESLint');
}

// ---- the Angular boundaries config -----------------------------------------------------------------------------------------------------
async function angular() {
  let ESLint;
  let tseslint;
  try {
    ({ ESLint } = await import('eslint'));
    await import('eslint-plugin-boundaries');
    await import('@eslint-community/eslint-plugin-eslint-comments');
    tseslint = (await import('typescript-eslint')).default;
  } catch (error) {
    if (process.env.UI_ANGULAR_LINT_REQUIRE === '1') check('UI-ROOT-8 eslint, eslint-plugin-boundaries and typescript-eslint are installed', false, error.message);
    else notes.push('SKIP the Angular boundaries config: eslint, eslint-plugin-boundaries or typescript-eslint is not installed');
    return;
  }
  const { default: angularBoundaries } = await import(pathToFileURL(path.join(repo, 'stack', 'angular', 'tooling', 'eslint.boundaries.mjs')).href);
  const files = {
    'src/core/model.ts': 'export const x = 1;\n',
    'src/ui/base/kit/button/button.ts': 'export const b = 1;\n',
    // core imports ui: layer-direction
    'src/core/v-ui.ts': "import { b } from '../ui/base/kit/button/button';\nexport const y = b;\n",
    // two features that import each other: feature-cycle
    'src/features/a/index.ts': "export * from './screens/page';\n",
    'src/features/a/screens/page.ts': "import { p } from '../../b';\nexport const a = p;\n",
    'src/features/b/index.ts': "export * from './screens/page';\n",
    'src/features/b/screens/page.ts': "import { a } from '../../a';\nexport const p = a;\n",
  };
  const here = process.cwd();
  const lint = async (fx, cwd, target) => {
    // eslint-plugin-boundaries resolves its element patterns against the working directory.
    process.chdir(cwd);
    try {
      const eslint = new ESLint({ cwd, overrideConfigFile: true, overrideConfig: [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } }, ...angularBoundaries({})] });
      const results = await eslint.lintFiles([target]);
      return results.filter((r) => r.messages.length > 0).map((r) => ({
        file: path.relative(fx.app, r.filePath).split(path.sep).join('/'),
        messages: r.messages.map((m) => `${m.ruleId}: ${m.message}`),
      })).sort((a, b) => (a.file < b.file ? -1 : 1));
    } finally {
      process.chdir(here);
    }
  };
  const reference = project('root', files);
  const ref = await lint(reference, reference.top, 'src/**/*.ts');
  const rules = new Set(ref.flatMap((r) => r.messages.map((m) => m.split(':')[0] === 'boundaries/dependencies' ? m.split(']')[0] : m.split(']')[0])));
  check('UI-ROOT-8 the reference project reports a layer-direction finding and a cycle, so equal is not empty', ref.some((r) => r.messages.some((m) => m.includes('[angular-boundaries/layer-direction]'))) && ref.some((r) => r.messages.some((m) => m.includes('[angular-boundaries/feature-cycle]'))), JSON.stringify([...rules]));
  const app = project('app', files);
  for (const [where, cwd, target] of [['the repository root', app.top, 'app/src/**/*.ts'], ['app/', app.app, 'src/**/*.ts']]) {
    const got = await lint(app, cwd, target);
    eq(`UI-ROOT-8 the Angular boundaries config started in ${where}: the findings`, JSON.stringify(ref), JSON.stringify(got));
  }
  notes.push('the Angular boundaries config through the real ESLint');
}

// ---- the boundaries configs of Angular and React, their plugins installed in app/node_modules only ---------------------------------------
const PLUGINS = ['eslint-plugin-boundaries', '@eslint-community/eslint-plugin-eslint-comments'];
const PLATFORMS = ['angular', 'react'];

// A consumer: the layers and tooling in .claude/ of the repository root, the package in app/ (or in the repository root).
function consumer(kind, files) {
  const fx = project(kind, files || {});
  for (const layer of ['ui-web', ...PLATFORMS]) copyDir(path.join(repo, 'stack', layer, 'tooling'), path.join(fx.top, '.claude', 'stack', layer, 'tooling'), () => true);
  return fx;
}
// The real ESLint, the packages reachable from app/ through a link: UI_ANGULAR_LINT_DEPS names the directory whose node_modules holds them, else
// they are those found from this file.
function platformsThroughEslint() {
  let modules = null;
  try {
    const from = process.env.UI_ANGULAR_LINT_DEPS ? createRequire(path.join(path.resolve(process.env.UI_ANGULAR_LINT_DEPS), 'package.json')) : require;
    const found = from.resolve('eslint-plugin-boundaries').split(path.sep);
    modules = found.slice(0, found.lastIndexOf('node_modules') + 1).join(path.sep);
    for (const name of ['eslint', 'typescript-eslint', 'typescript', ...PLUGINS]) {
      if (!fs.existsSync(path.join(modules, name, 'package.json'))) throw new Error(`no ${name} in ${modules}`);
    }
  } catch (error) {
    if (process.env.UI_ANGULAR_LINT_REQUIRE === '1') check('UI-ROOT-8 eslint, its plugins and typescript-eslint are installed for the platform configs', false, error.message);
    else notes.push('SKIP the Angular and React configs through the real ESLint: the packages are not installed');
    return;
  }
  const files = {
    'src/core/model.ts': 'export const x = 1;\n',
    'src/ui/base/kit/button/button.ts': 'export const b = 1;\n',
    'src/core/v-ui.ts': "import { b } from '../ui/base/kit/button/button';\nexport const y = b;\n",
  };
  for (const platform of PLATFORMS) {
    const config = (up) => `import tseslint from 'typescript-eslint';
import boundaries from 'eslint-plugin-boundaries';
import comments from '@eslint-community/eslint-plugin-eslint-comments';
import layered from '${up}/.claude/stack/${platform}/tooling/eslint.boundaries.mjs';
export default [
  { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
  ...layered(),
  // the project registers the same plugins itself: ESLint refuses a second object of one name
  { plugins: { boundaries, '@eslint-community/eslint-comments': comments } },
];
`;
    const lint = (fx, cwd) => {
      const link = path.join(fx.app, 'node_modules');
      if (!fs.existsSync(link)) fs.symlinkSync(modules, link, 'junction');
      const rel = (p) => path.relative(cwd, path.join(fx.app, p)).split(path.sep).join('/');
      const r = cp.spawnSync(process.execPath, [path.join(link, 'eslint', 'bin', 'eslint.js'), '--config', rel('eslint.config.mjs'), '--format', 'json', rel('src')], { cwd, encoding: 'utf8', env: Object.assign({}, process.env, { NODE_PATH: '' }) });
      let parsed;
      try { parsed = JSON.parse(r.stdout); } catch (e) { return { status: r.status, error: r.stdout + r.stderr }; }
      return { status: r.status, files: parsed.filter((f) => f.messages.length > 0).map((f) => ({ file: path.relative(fx.app, f.filePath).split(path.sep).join('/'), messages: f.messages.map((m) => `${m.ruleId}: ${m.message}`) })).sort((a, b) => (a.file < b.file ? -1 : 1)) };
    };
    const reference = consumer('root', files);
    put(reference.top, 'eslint.config.mjs', config('.'));
    const ref = lint(reference, reference.top);
    check(`UI-ROOT-8 stack/${platform}: the reference project reports a layer-direction finding, so equal is not empty`, Array.isArray(ref.files) && JSON.stringify(ref.files).includes(`[${platform}-boundaries/layer-direction]`), JSON.stringify(ref));
    const app = consumer('app', files);
    put(app.top, 'app/eslint.config.mjs', config('..'));
    for (const [where, cwd] of [['the repository root', app.top], ['app/', app.app]]) {
      const got = lint(app, cwd);
      eq(`UI-ROOT-8 stack/${platform} from .claude/ started in ${where}, packages linked in app/node_modules only: exit code and findings`, JSON.stringify([ref.status, ref.files]), JSON.stringify([got.status, got.files || got.error]));
    }
    fs.rmSync(path.join(app.app, 'node_modules'), { force: true, recursive: true });
    fs.rmSync(path.join(reference.app, 'node_modules'), { force: true, recursive: true });
  }
  notes.push('the Angular and React configs loaded from .claude/ through the real ESLint');
}

(async () => {
  reactNative();
  await angular();
  platformsThroughEslint();
  finish(`the shared ESLint configurations of the layers give the findings of the project in the repository root when its package lies in app/ and extends them through ../.claude, started in either directory (${notes.join('; ')})`);
})().catch((e) => {
  process.stderr.write(`${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});
