'use strict';
// Cases of tests/ui-react-boundaries.test.sh (agent-core Task #1402; facts UI-RCT-35 to UI-RCT-39, UI-RCT-54).
//
//   A - the shipped files and the versions: the README table holds the exact versions of the three packages, the install
//       command and the wiring line repeat them, and the image of tests-eslint carries the same versions.
//   B - the REAL eslint and eslint-plugin-boundaries run the shipped config over fixture projects: each violating file is
//       reported once with its rule name and each legal one passes; the cycles, the disable ban, the paths option and the
//       application root of `.claude/project-layout.json`.
//
// Part B needs the npm packages resolvable from the repository root (the CI job tests-eslint). Anywhere else it prints one
// SKIP line and exits 0, unless UI_ANGULAR_LINT_REQUIRE=1, the switch of that job, which turns a missing package into a
// failure.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { reached } = require('./case-guard.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(ROOT, 'stack', 'react', 'tooling');
const failures = [];
let ran = 0;
function check(name, ok, detail) {
  ran += 1;
  if (!ok) failures.push(`FAIL [${name}]${detail === undefined ? '' : `: ${detail}`}`);
}
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r/g, '');

// ---- A: the shipped files and the versions ---------------------------------------------------------------------------
check('UI-RCT-36 the layer ships tooling/eslint.boundaries.mjs', fs.existsSync(path.join(TOOLING, 'eslint.boundaries.mjs')));
const readme = read('stack', 'react', 'README.md');
const table = {};
for (const m of readme.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) table[m[1]] = m[2];
const versions = { eslint: '10.14.0', 'eslint-plugin-boundaries': '7.4.2', '@eslint-community/eslint-plugin-eslint-comments': '4.8.1' };
for (const [name, version] of Object.entries(versions)) check(`UI-RCT-39 the README table holds ${name} at ${version}`, table[name] === version, table[name]);
const spec = Object.entries(versions).map(([name, version]) => `${name}@${version}`).join(' ');
check('UI-RCT-39 the README states the install command with the table versions', readme.includes(`npm install --save-dev ${spec}`));
check('UI-RCT-39 the README states the wiring through the vendored path', readme.includes('.claude/stack/react/tooling/eslint.boundaries.mjs'));
check('UI-RCT-39 the image of tests-eslint installs the versions of the README table', read('scripts', 'docker', 'agent-core-own-eslint', 'Dockerfile').includes(`${spec} `));

// ---- B: the real linter ----------------------------------------------------------------------------------------------
async function main() {
  let ESLint;
  let tseslint;
  try {
    ({ ESLint } = await import('eslint'));
    await import('eslint-plugin-boundaries');
    await import('@eslint-community/eslint-plugin-eslint-comments');
    tseslint = (await import('typescript-eslint')).default;
  } catch (error) {
    if (process.env.UI_ANGULAR_LINT_REQUIRE === '1') {
      failures.push(`FAIL [UI-RCT-36 eslint, eslint-plugin-boundaries and typescript-eslint are installed]: ${error.message}`);
      return undefined;
    }
    return `SKIP: eslint, eslint-plugin-boundaries or typescript-eslint is not installed here (${ran} static cases passed); the CI job tests-eslint runs the linter cases`;
  }
  const { default: reactBoundaries } = await import(pathToFileURL(path.join(TOOLING, 'eslint.boundaries.mjs')).href);

  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ui-react-boundaries-')));
  const here = process.cwd();
  const EXT = '{ts,tsx,js,jsx}';
  const parse = {
    files: [`**/*.${EXT}`],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  };
  const write = (project, rel, text) => {
    fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
    fs.writeFileSync(path.join(project, rel), text);
  };
  // The messages of each file of `project`, linted from `cwd`, keyed by the path below `base`.
  async function lint(project, paths = {}, { cwd = project, base = project, target = `**/*.${EXT}` } = {}) {
    // eslint-plugin-boundaries resolves its element patterns against the working directory.
    process.chdir(cwd);
    try {
      const eslint = new ESLint({ cwd, overrideConfigFile: true, overrideConfig: [parse, ...reactBoundaries(paths)] });
      const results = await eslint.lintFiles([target]);
      return new Map(results.map((r) => [path.relative(base, r.filePath).replaceAll('\\', '/'), r.messages]));
    } finally {
      process.chdir(scratch);
    }
  }
  // cases: [file, text, expected rule or null, text the message must hold]
  async function verdicts(name, layout, cases, paths = {}, extra = {}) {
    const project = path.join(scratch, name);
    for (const rel of layout) write(project, rel, 'export const x = 1;\n');
    for (const [rel, text] of Object.entries(extra)) write(project, rel, text);
    for (const [from, text] of cases) write(project, from, text);
    const byFile = await lint(project, paths);
    for (const [from, , rule, holds] of cases) {
      const messages = byFile.get(from) ?? [];
      const got = messages.map((m) => m.message).join(' | ');
      if (rule === null) check(`${name}: ${from} passes`, messages.length === 0, got);
      else {
        check(`${rule} ${name}: ${from} is reported once`, messages.length === 1, got || 'no message');
        check(`${rule} ${name}: ${from} names its rule`, (messages[0]?.message ?? '').startsWith(`[react-boundaries/${rule}]`), got);
        if (holds !== undefined) check(`${rule} ${name}: ${from} lists ${holds}`, got.includes(holds), got);
      }
    }
    for (const rel of layout) check(`${name}: the untouched file ${rel} is clean`, (byFile.get(rel) ?? []).length === 0);
  }

  const imp = (from, to) => {
    let spec = to;
    if (/^(?:src|lib)\//.test(to)) {
      spec = path.posix.relative(path.posix.dirname(from), to.replace(/\.tsx?$/, ''));
      if (!spec.startsWith('.')) spec = `./${spec}`;
    }
    return `import { x } from '${spec}';\nexport const y = x;\n`;
  };
  const one = (from, to, rule) => [from, imp(from, to), rule];

  try {
    process.chdir(scratch);
    const layout = [
      'src/core/model.ts', 'src/core/hooks/useModel.ts', 'src/core/adapters/api/client.ts',
      'src/ui/base/kit/button/Button.tsx', 'src/ui/blocks/forms/field/Field.tsx',
      'src/features/a/index.ts', 'src/features/a/screens/page/Page.tsx', 'src/features/b/index.ts', 'src/features/b/screens/page/Page.tsx',
      'src/app/Shell.tsx',
    ];
    const [model, hook, client, button, , aIndex, , bIndex, bPage, shell] = layout;
    // UI-RCT-37: each violation with its rule name
    await verdicts('violations', layout, [
      // layer-direction, core/hooks/ being part of core
      one('src/core/v-ui.ts', button, 'layer-direction'),
      one('src/core/hooks/v-feature.ts', aIndex, 'layer-direction'),
      one('src/ui/base/kit/v-core.ts', model, 'layer-direction'),
      one('src/ui/base/kit/v-hook.ts', hook, 'layer-direction'),
      one('src/ui/blocks/forms/v-app.ts', shell, 'layer-direction'),
      one('src/features/a/v-app.tsx', shell, 'layer-direction'),
      one('src/ui/blocks/forms/field/ok-hook.tsx', hook, null),
      // core-no-react: react, react-dom, React Router and their subpaths
      one('src/core/v-react.ts', 'react', 'core-no-react'),
      one('src/core/v-jsx-runtime.ts', 'react/jsx-runtime', 'core-no-react'),
      one('src/core/adapters/api/v-react.ts', 'react', 'core-no-react'),
      one('src/core/v-dom.js', 'react-dom/client', 'core-no-react'),
      one('src/core/v-router.ts', 'react-router', 'core-no-react'),
      one('src/core/hooks/v-dom.ts', 'react-dom', 'core-no-react'),
      one('src/core/hooks/v-router.ts', 'react-router-dom', 'core-no-react'),
      one('src/core/hooks/ok-react.ts', 'react', null),
      one('src/core/ok-state.ts', 'some-state-library', null),
      one('src/features/a/ok-react.tsx', 'react', null),
      // core holds no .tsx file but a test
      ['src/core/v-file.tsx', 'export const y = 1;\n', 'core-no-react'],
      ['src/core/hooks/v-file.tsx', 'export const y = <div />;\n', 'core-no-react'],
      ['src/core/hooks/ok-file.test.tsx', 'export const y = <div />;\n', null],
      // feature-entry and adapter-wiring
      one('src/features/a/v-deep.ts', bPage, 'feature-entry'),
      one('src/app/v-deep.tsx', bPage, 'feature-entry'),
      one('src/features/a/ok-entry.jsx', bIndex, null),
      one('src/features/a/v-adapters.ts', client, 'adapter-wiring'),
      one('src/core/hooks/v-adapters.ts', client, 'adapter-wiring'),
      one('src/app/ok-adapters.ts', client, null),
    ]);

    // UI-RCT-38: cycles between features and between palette groups, through .tsx and .jsx files, through a lazy import
    // below a backtick in JSX text, and through a path alias.
    const tsconfig = JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@features/*': ['src/features/*'] } } });
    await verdicts('cycles', [], [
      ['src/features/c/index.ts', "export * from './C';\n", null],
      ['src/features/c/C.tsx', "import { d } from '@features/d';\nexport const C = () => <p>{d}</p>;\n", 'feature-cycle', 'c -> d -> c'],
      ['src/features/d/index.ts', "export { D as d } from './D';\n", null],
      ['src/features/d/D.jsx', "export const D = () => <p>a ` b</p>;\nexport const load = () => import('../c/index');\n", 'feature-cycle', 'd -> c -> d'],
      ['src/ui/base/p/P.tsx', "import { Q } from '../q/Q';\nexport const P = Q;\n", 'palette-cycle', 'base/p -> base/q -> base/p'],
      ['src/ui/base/q/Q.tsx', "import { P } from '../p/P';\nexport const Q = P;\n", 'palette-cycle', 'base/q -> base/p -> base/q'],
      ['src/ui/base/r/R.tsx', "import { S } from '../../blocks/s/S';\nexport const R = S;\n", null],
    ], {}, { 'tsconfig.json': tsconfig, 'src/ui/blocks/s/S.tsx': 'export const S = 1;\n' });

    // UI-RCT-35, UI-RCT-36: a disable that names or covers a boundaries rule is reported, an unrelated one is not.
    {
      const RULE_ID = '@eslint-community/eslint-comments/no-restricted-disable';
      const project = path.join(scratch, 'disables');
      const forms = [
        ['line', '// eslint-disable-next-line boundaries/dependencies\n', true],
        ['cycle', '/* eslint-disable react-boundaries/no-cycle */\n', true],
        ['any-name', '/* eslint-disable react-boundaries/core-no-react */\n', true],
        ['blanket', '/* eslint-disable */\n', true],
        ['unrelated', '/* eslint-disable no-console */\n', false],
      ];
      for (const [name, text] of forms) write(project, `src/app/d-${name}.ts`, `${text}export const y = 1;\n`);
      const byFile = await lint(project);
      for (const [name, , reported] of forms) {
        const messages = byFile.get(`src/app/d-${name}.ts`) ?? [];
        check(`UI-RCT-35 UI-RCT-36 the disable form "${name}" is ${reported ? '' : 'not '}reported`, messages.some((m) => m.ruleId === RULE_ID && m.severity === 2) === reported, messages.map((m) => m.message).join(' | ') || 'no message');
      }
    }

    // UI-RCT-36: the paths option names the directories of the four layers.
    await verdicts('moved', ['lib/domain/model.ts', 'lib/kit/base/kit/Button.tsx'], [
      ['lib/domain/v-react.ts', "import 'react';\n", 'core-no-react'],
      ['lib/domain/v-file.tsx', 'export const y = 1;\n', 'core-no-react'],
      one('lib/shell/ok-domain.ts', 'lib/domain/model.ts', null),
    ], { core: 'lib/domain', ui: 'lib/kit', features: 'lib/pages', app: 'lib/shell' });

    // UI-RCT-54: the same verdicts started in the repository root and in the application root.
    {
      const project = path.join(scratch, 'approot');
      const app = path.join(project, 'app');
      fs.mkdirSync(path.join(project, '.git'), { recursive: true });
      write(project, '.claude/project-layout.json', JSON.stringify({ appRoot: 'app' }));
      write(app, 'src/core/v-file.tsx', 'export const y = 1;\n');
      write(app, 'src/core/v-react.ts', "import 'react';\n");
      write(app, 'src/features/a/index.ts', "export * from '../b';\n");
      write(app, 'src/features/b/index.ts', "export * from '../a';\n");
      const summary = (byFile) => JSON.stringify([...byFile].filter(([, m]) => m.length > 0).map(([f, m]) => [f, m.map((x) => x.message)]).sort());
      const inApp = summary(await lint(app, {}, { target: `src/**/*.${EXT}` }));
      const inRoot = summary(await lint(project, {}, { base: app, target: `app/src/**/*.${EXT}` }));
      check('UI-RCT-54 the findings in the application root are not empty', inApp.includes('feature-cycle') && inApp.includes('core-no-react'), inApp);
      check('UI-RCT-54 the repository root gives the findings of the application root', inRoot === inApp, `${inRoot} != ${inApp}`);
    }

    let unknown = '';
    try { reactBoundaries({ domain: 'src/domain' }); } catch (error) { unknown = error.message; }
    check('UI-RCT-36 an unknown path option is refused by name', unknown.includes('"domain"'), unknown);
  } finally {
    process.chdir(here);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return undefined;
}

main()
  .then((skip) => {
    if (failures.length > 0) {
      console.error(failures.join('\n'));
      console.error(`FAILED: ${failures.length} case(s)`);
      process.exit(1);
    }
    reached();
    console.log(skip ?? `OK: the react boundaries config reports each forbidden import and each .tsx file of core with its rule name, the feature and palette cycles and the inline disables, honours the paths option and appRoot (${ran} cases)`);
  })
  .catch((error) => {
    console.error(`FAIL [run]: ${error.stack}`);
    process.exit(1);
  });
