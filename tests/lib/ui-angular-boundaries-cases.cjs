'use strict';
// Cases of tests/ui-angular-boundaries.test.sh (agent-core Task #991; facts UI-ANG-5, UI-ANG-26..30, UI-ANG-32..35).
//
//   A - the shipped files and the versions: the README table holds eslint and eslint-plugin-boundaries each at one
//       exact version, the install command and the wiring line repeat it, and the own-job image of tests-eslint carries the
//       same versions (UI-ANG-27, UI-ANG-30).
//   B - the REAL eslint and eslint-plugin-boundaries run the shipped config over fixture projects written into a
//       scratch directory: each forbidden import is reported with its rule name, a feature-to-feature deep import and
//       a feature cycle are reported, a palette group cycle is reported while a one-way import between two palette
//       groups passes, a clean project passes, and the paths option moves the layers (UI-ANG-27..29).
//
// Part B needs the two npm packages resolvable from the repository root (the CI job tests-eslint installs them
// there). Anywhere else it prints one SKIP line and exits 0, unless UI_ANGULAR_LINT_REQUIRE=1, which turns a missing
// package into a failure (the CI job sets it).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { reached } = require('./case-guard.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(ROOT, 'stack', 'angular', 'tooling');
const failures = [];
let ran = 0;
function check(name, ok, detail) {
  ran += 1;
  if (!ok) failures.push(`FAIL [${name}]${detail === undefined ? '' : `: ${detail}`}`);
}
function eq(name, expected, actual) {
  check(name, expected === actual, `expected [${expected}], got [${actual}]`);
}
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r/g, '');

// ---- A: the shipped files and the versions ---------------------------------------------------------------------------
for (const f of ['eslint.boundaries.mjs', 'angular-no-cycle.mjs']) {
  check(`UI-ANG-27 UI-ANG-29 the layer ships tooling/${f}`, fs.existsSync(path.join(TOOLING, f)));
}
const readme = read('stack', 'angular', 'README.md');
const table = {};
for (const m of readme.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) table[m[1]] = m[2];
const ESLINT = table.eslint;
const PLUGIN = table['eslint-plugin-boundaries'];
const COMMENTS = table['@eslint-community/eslint-plugin-eslint-comments'];
const TSESLINT = table['typescript-eslint (test-only)'];
const TYPESCRIPT = table['typescript (test-only)'];
check('UI-ANG-30 the README table holds eslint at one exact version', /^\d+\.\d+\.\d+$/.test(ESLINT ?? ''), ESLINT);
check('UI-ANG-30 the README table holds eslint-plugin-boundaries at one exact version', /^\d+\.\d+\.\d+$/.test(PLUGIN ?? ''), PLUGIN);
check('UI-ANG-30 the README table holds @eslint-community/eslint-plugin-eslint-comments at one exact version', /^\d+\.\d+\.\d+$/.test(COMMENTS ?? ''), COMMENTS);
check('UI-ANG-30 the README table holds the TypeScript parser and TypeScript the fixtures are parsed with at exact versions', /^\d+\.\d+\.\d+$/.test(TSESLINT ?? '') && /^\d+\.\d+\.\d+$/.test(TYPESCRIPT ?? ''), `${TSESLINT} ${TYPESCRIPT}`);
check('UI-ANG-30 the README states the install command with the table versions', readme.includes(`npm install --save-dev eslint@${ESLINT} eslint-plugin-boundaries@${PLUGIN} @eslint-community/eslint-plugin-eslint-comments@${COMMENTS}`));
check('UI-ANG-30 the README states the wiring through the vendored path', readme.includes('.claude/stack/angular/tooling/eslint.boundaries.mjs'));
check('UI-ANG-30 the README names each version only in the table and the install command', (readme.match(/\b\d+\.\d+\.\d+\b/g) || []).every((v) => Object.values(table).includes(v)));

const ci = read('.gitlab-ci.yml');
const job = /^tests-eslint:\n([\s\S]*?)(?=^\S)/m.exec(ci);
check('UI-ANG-5 the repository CI has the job tests-eslint', job !== null);
if (job !== null) {
  const body = job[1];
  // The job installs nothing (TOOL-LCI-4): the own-job image the job runs on carries the packages, so the versions are held in its Dockerfile.
  check('UI-ANG-30 TOOL-LCI-4 the job runs on the own-job image agent-core-own-eslint and installs no package', /^  image: \$CI_REGISTRY_IMAGE\/agent-core-own-eslint:[1-9][0-9]*$/m.test(body) && !/npm install|apk add/.test(body.replace(/^\s*#.*$/gm, '')));
  const eslintDockerfile = read('scripts', 'docker', 'agent-core-own-eslint', 'Dockerfile');
  check('UI-ANG-30 the image of the job installs the eslint, plugin and TypeScript parser versions of the README table', eslintDockerfile.includes(`npm install --no-save --no-audit --no-fund eslint@${ESLINT} eslint-plugin-boundaries@${PLUGIN} @eslint-community/eslint-plugin-eslint-comments@${COMMENTS} typescript-eslint@${TSESLINT} typescript@${TYPESCRIPT} `));
  check('UI-ANG-5 the job turns a missing package into a failure', body.includes('UI_ANGULAR_LINT_REQUIRE: "1"'));
  check('UI-ANG-5 the job runs the group list tests-eslint', body.includes('scripts/ci-test-groups/eslint.list'));
}

// ---- B: the real linter -----------------------------------------------------------------------------------------------
async function main() {
  let ESLint;
  let tseslint;
  try {
    // A bare import resolves from this file upward: the repository's node_modules in a local workspace install, /node_modules of the image agent-core-own-eslint in CI.
    ({ ESLint } = await import('eslint'));
    await import('eslint-plugin-boundaries');
    await import('@eslint-community/eslint-plugin-eslint-comments');
    tseslint = (await import('typescript-eslint')).default;
  } catch (error) {
    if (process.env.UI_ANGULAR_LINT_REQUIRE === '1') {
      failures.push(`FAIL [UI-ANG-27 eslint, eslint-plugin-boundaries and typescript-eslint are installed]: ${error.message}`);
    } else {
      return `SKIP: eslint, eslint-plugin-boundaries or typescript-eslint is not installed here (${ran} static cases passed); the CI job tests-eslint runs the linter cases`;
    }
    return undefined;
  }
  const { default: angularBoundaries } = await import(pathToFileURL(path.join(TOOLING, 'eslint.boundaries.mjs')).href);

  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ui-angular-boundaries-')));
  const here = process.cwd();
  try {
    // eslint-plugin-boundaries resolves its element patterns against the working directory.
    process.chdir(scratch);

    // lint(layout, paths, cases): writes `cases` ([file, imported file or package, expected rule or null]) as
    // one-import files into a project folder, lints them and compares every file with its expectation.
    // The syntaxes an import can be written in; each reaches the specifier `s`.
    const SYNTAX = {
      static: (s) => `import { x } from '${s}';\nexport const y = x;\n`,
      type: (s) => `import type { x } from '${s}';\nexport type Y = typeof x;\n`,
      reexport: (s) => `export { x } from '${s}';\n`,
      dynamic: (s) => `export const y = () => import('${s}');\n`,
      importType: (s) => `export type Y = import('${s}').T;\n`,
      sideEffect: (s) => `import '${s}';\n`,
    };

    async function lint(name, layout, paths, cases, raw = {}) {
      const project = path.join(scratch, name);
      const write = (rel, text) => {
        fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
        fs.writeFileSync(path.join(project, rel), text);
      };
      for (const rel of layout) write(rel, 'export const x = 1;\n');
      for (const [rel, text] of Object.entries(raw)) write(rel, text);
      for (const [from, to, , , syntax] of cases) {
        if (to === undefined) continue; // a file given whole in `raw`
        const specifier = to.startsWith('@') ? to : (() => {
          const rel = path.posix.relative(path.posix.dirname(from), to.replace(/\.ts$/, ''));
          return rel.startsWith('.') ? rel : `./${rel}`;
        })();
        write(from, SYNTAX[syntax ?? 'static'](specifier));
      }
      process.chdir(project);
      const eslint = new ESLint({ cwd: project, overrideConfigFile: true, overrideConfig: [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } }, ...angularBoundaries(paths)] });
      const results = await eslint.lintFiles(['**/*.ts']);
      process.chdir(scratch);
      const byFile = new Map(results.map((r) => [path.relative(project, r.filePath).replaceAll('\\', '/'), r.messages]));
      for (const [from, to, rule, cycle] of cases) {
        const messages = byFile.get(from) ?? [];
        const label = `${name}: ${from} imports ${to}`;
        const fatal = messages.filter((m) => m.ruleId !== 'boundaries/dependencies' && m.ruleId !== 'angular-boundaries/no-cycle');
        if (fatal.length > 0) {
          check(`${rule ?? 'ok'} ${label} has only linter messages`, false, fatal[0].message);
        } else if (rule === null) {
          check(`${label} passes`, messages.length === 0, messages.map((m) => m.message).join(' | '));
        } else {
          check(`${rule} ${label} is reported once`, messages.length === 1, messages.map((m) => m.message).join(' | ') || 'no message');
          const text = messages[0]?.message ?? '';
          check(`${rule} ${label} names its rule`, text.startsWith(`[angular-boundaries/${rule}]`), text);
          if (cycle !== undefined) check(`${rule} ${label} lists the cycle in order`, text.includes(`: ${cycle}.`), text);
        }
      }
      return { byFile };
    }

    const L = (layer) => `src/${layer}`;
    const layout = [
      'src/core/model.ts', 'src/core/stores/store.ts', 'src/core/adapters/api/client.ts',
      'src/ui/base/kit/button/button.ts', 'src/ui/base/kit/other/other.ts', 'src/ui/base/forms/input/input.ts',
      'src/ui/blocks/forms/field/field.ts', 'src/ui/blocks/t/t.ts',
      'src/features/a/index.ts', 'src/features/a/screens/page.ts', 'src/features/b/index.ts', 'src/features/b/screens/page.ts',
      'src/app/shell.ts',
    ];
    const model = `${L('core')}/model.ts`;
    const client = `${L('core')}/adapters/api/client.ts`;
    const button = `${L('ui')}/base/kit/button/button.ts`;
    const input = `${L('ui')}/base/forms/input/input.ts`;
    const aIndex = `${L('features')}/a/index.ts`;
    const bIndex = `${L('features')}/b/index.ts`;
    const bPage = `${L('features')}/b/screens/page.ts`;
    const aPage = `${L('features')}/a/screens/page.ts`;
    const shell = `${L('app')}/shell.ts`;

    // Rule name 'layer-direction', 'core-no-angular', 'feature-entry', 'adapter-wiring', 'feature-cycle',
    // 'palette-cycle'; null means the import is legal.
    const cases = [
      // UI-ANG-28 layer-direction: a base element imports no core; nothing under ui imports features or app; core imports none of them.
      // A block of ui/blocks may import core (UI-ANG-18, UI-ANG-72), which is the one difference from a base element.
      ['src/ui/base/kit/v-core.ts', model, 'layer-direction'],
      ['src/ui/base/kit/v-feature.ts', aIndex, 'layer-direction'],
      ['src/ui/base/kit/v-app.ts', shell, 'layer-direction'],
      ['src/ui/blocks/forms/v-feature.ts', aIndex, 'layer-direction'],
      ['src/ui/blocks/forms/v-app.ts', shell, 'layer-direction'],
      ['src/ui/v-feature-root.ts', aIndex, 'layer-direction'],
      // UI-ANG-28: the fallback of ui (a file at the root of ui) is no block, so it may not import core either
      ['src/ui/v-core-root.ts', model, 'layer-direction'],
      ['src/ui/blocks/forms/field/ok-core.ts', model, null],
      ['src/ui/blocks/forms/field/ok-store.ts', `${L('core')}/stores/store.ts`, null],
      ['src/ui/blocks/forms/ok-base.ts', button, null],
      ['src/core/v-ui.ts', button, 'layer-direction'],
      ['src/core/v-feature.ts', aIndex, 'layer-direction'],
      ['src/core/v-app.ts', shell, 'layer-direction'],
      ['src/core/adapters/api/v-ui.ts', button, 'layer-direction'],
      ['src/features/a/v-app.ts', shell, 'layer-direction'],
      ['src/features/v-app-root.ts', shell, 'layer-direction'],
      // core-no-angular: core imports no @angular/*.
      ['src/core/v-angular.ts', '@angular/core', 'core-no-angular'],
      ['src/core/adapters/api/v-angular.ts', '@angular/common/http', 'core-no-angular'],
      // UI-ANG-19 feature-entry: another feature only through its index.ts.
      ['src/features/a/v-deep.ts', bPage, 'feature-entry'],
      ['src/app/v-deep.ts', aPage, 'feature-entry'],
      // adapter-wiring: only app (and the adapters themselves) import from core/adapters.
      ['src/ui/base/kit/v-adapters.ts', client, 'adapter-wiring'],
      ['src/ui/blocks/forms/v-adapters.ts', client, 'adapter-wiring'],
      ['src/features/a/v-adapters.ts', client, 'adapter-wiring'],
      ['src/features/v-adapters-root.ts', client, 'adapter-wiring'],
      ['src/core/stores/v-adapters.ts', client, 'adapter-wiring'],
      // Legal imports: the arrows down, the entry of a feature, the wiring in app, a one-way palette import.
      ['src/features/a/ok-down.ts', button, null],
      ['src/features/a/ok-core.ts', model, null],
      ['src/features/a/ok-entry.ts', bIndex, null],
      ['src/features/a/ok-own-deep.ts', aPage, null],
      ['src/app/ok-adapters.ts', client, null],
      ['src/app/ok-feature.ts', aIndex, null],
      ['src/app/ok-core.ts', model, null],
      ['src/app/ok-ui.ts', button, null],
      ['src/core/stores/ok-core.ts', model, null],
      ['src/core/adapters/api/ok-core.ts', model, null],
      ['src/core/adapters/api/ok-adapters.ts', client, null],
      ['src/core/ok-http.ts', 'node:path', null],
      ['src/ui/base/kit/ok-one-way.ts', input, null],
      ['src/ui/base/kit/button/ok-same-group.ts', `${L('ui')}/base/kit/other/other.ts`, null],
      // UI-ANG-29 cycles: two features and two palette groups import each other.
      ['src/features/c/index.ts', `${L('features')}/d/index.ts`, 'feature-cycle', 'c -> d -> c'],
      ['src/features/d/index.ts', `${L('features')}/c/index.ts`, 'feature-cycle', 'd -> c -> d'],
      ['src/ui/base/p/p.ts', `${L('ui')}/base/q/q.ts`, 'palette-cycle', 'base/p -> base/q -> base/p'],
      ['src/ui/base/q/q.ts', `${L('ui')}/base/p/p.ts`, 'palette-cycle', 'base/q -> base/p -> base/q'],
      // UI-ANG-29: a base group and a domain of the same name are two groups, so an import between them one way is none
      // and both ways is a cycle; a block of a domain imports another domain of ui/blocks like a group imports a group.
      ['src/ui/base/r/r.ts', `${L('ui')}/blocks/r/r.ts`, 'palette-cycle', 'base/r -> blocks/r -> base/r'],
      ['src/ui/blocks/r/r.ts', `${L('ui')}/base/r/r.ts`, 'palette-cycle', 'blocks/r -> base/r -> blocks/r'],
      ['src/ui/base/s/s.ts', `${L('ui')}/blocks/s/s.ts`, null],
      ['src/ui/blocks/s/s.ts', `${L('ui')}/blocks/t/t.ts`, null],
      // The root barrel of features answers to feature-entry like a feature does: it reaches a feature by its index only.
      ['src/features/v-barrel-deep.ts', bPage, 'feature-entry'],
      ['src/features/ok-barrel-entry.ts', aIndex, null],
      // Every syntax an import is written in reaches the rules: a type import, a re-export, a dynamic import(),
      // an import('x').T type expression and a side-effect import.
      ['src/core/v-syn-type.ts', button, 'layer-direction', undefined, 'type'],
      ['src/core/v-syn-reexport.ts', button, 'layer-direction', undefined, 'reexport'],
      ['src/core/v-syn-dynamic.ts', button, 'layer-direction', undefined, 'dynamic'],
      ['src/core/v-syn-import-type.ts', button, 'layer-direction', undefined, 'importType'],
      ['src/core/v-syn-side-effect.ts', button, 'layer-direction', undefined, 'sideEffect'],
      ['src/core/v-syn-angular-import-type.ts', '@angular/core', 'core-no-angular', undefined, 'importType'],
      ['src/features/a/v-syn-deep-dynamic.ts', bPage, 'feature-entry', undefined, 'dynamic'],
      ['src/ui/base/kit/v-syn-adapters-reexport.ts', client, 'adapter-wiring', undefined, 'reexport'],
      // ... and to the cycle rule: a cycle closed by a type import, and by a dynamic import with a re-export.
      ['src/features/t1/index.ts', `${L('features')}/t2/index.ts`, 'feature-cycle', 't1 -> t2 -> t1', 'type'],
      ['src/features/t2/index.ts', `${L('features')}/t1/index.ts`, 'feature-cycle', 't2 -> t1 -> t2'],
      ['src/features/u1/index.ts', `${L('features')}/u2/index.ts`, 'feature-cycle', 'u1 -> u2 -> u1', 'dynamic'],
      ['src/features/u2/index.ts', `${L('features')}/u1/index.ts`, 'feature-cycle', 'u2 -> u1 -> u2', 'reexport'],
    ];
    const project = await lint('violations', layout, {}, cases);
    // The base files of the layout import nothing, so none of them may be reported.
    for (const rel of layout) check(`UI-ANG-28 the untouched layout file ${rel} is clean`, (project.byFile.get(rel) ?? []).length === 0);

    // UI-ANG-29: a cycle that runs through the root barrel of features is found, and the barrel is no member.
    await lint('barrel', ['src/features/e/screens/page.ts'], {}, [
      ['src/features/e/index.ts', 'src/features/index.ts', 'feature-cycle', 'e -> f -> e'],
      ['src/features/index.ts', 'src/features/f/index.ts', null],
      ['src/features/f/index.ts', 'src/features/e/index.ts', 'feature-cycle', 'f -> e -> f'],
    ]);

    // UI-ANG-29: the projects above have no tsconfig.json, and none of them failed: an absent file maps no alias.
    // A specifier that the tsconfig maps (paths and baseUrl) is an edge like a relative one; a package
    // specifier no mapping resolves is none.
    const tsconfig = JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@features/*': ['src/features/*'], '@palette/*': ['src/ui/*'] } } });
    await lint('alias', [], {}, [
      ['src/features/g/index.ts', '@features/h/index', 'feature-cycle', 'g -> h -> g'],
      ['src/features/h/index.ts', '@features/g/index', 'feature-cycle', 'h -> g -> h'],
      ['src/ui/base/p/p.ts', '@palette/base/q/q', 'palette-cycle', 'base/p -> base/q -> base/p'],
      ['src/ui/base/q/q.ts', '@palette/base/p/p', 'palette-cycle', 'base/q -> base/p -> base/q'],
      ['src/ui/base/kit/ok-one-way.ts', '@palette/base/forms/input', null],
      ['src/ui/base/forms/input.ts', '@scope/package', null],
    ], { 'tsconfig.json': tsconfig, 'src/features/g/screens/page.ts': 'export const x = 1;\n' });

    // UI-ANG-29: text that only looks like an import (in a comment or a string) is no edge.
    await lint('comments', ['src/features/m/index.ts'], {}, [
      ['src/features/n/index.ts', undefined, null],
      ['src/features/o/index.ts', 'src/features/m/index.ts', null],
    ], {
      'src/features/m/index.ts': "import { x } from '../n/index';\nexport const y = x;\n",
      'src/features/n/index.ts': "// import { x } from '../m/index';\n/* export { x } from '../m/index'; */\nexport const s = \"import { x } from '../m/index'\";\nexport const t = `import('../m/index')`;\n",
    });

    // UI-ANG-27: the paths option names the directories of the four layers.
    const moved = ['lib/domain/model.ts', 'lib/ui-kit/base/kit/button.ts', 'lib/pages/a/index.ts', 'lib/shell/shell.ts'];
    await lint('moved', moved, { core: 'lib/domain', ui: 'lib/ui-kit', features: 'lib/pages', app: 'lib/shell' }, [
      ['lib/domain/v-ui.ts', 'lib/ui-kit/base/kit/button.ts', 'layer-direction'],
      ['lib/ui-kit/base/kit/v-core.ts', 'lib/domain/model.ts', 'layer-direction'],
      ['lib/shell/ok-all.ts', 'lib/pages/a/index.ts', null],
      ['lib/pages/a/ok-down.ts', 'lib/domain/model.ts', null],
    ]);

    // UI-ANG-34, UI-ANG-35: an inline disable that names or covers a boundaries rule is reported by the config as
    // `@eslint-community/eslint-comments/no-restricted-disable`, with the file, the line and the silenced rule; a blanket
    // disable is reported too; a disable of an unrelated rule is not. Each fixture is a core file importing a ui file
    // (a real layer-direction violation) under one disable form.
    {
      const BAN = '@eslint-community/eslint-comments/no-restricted-disable';
      const imp = "import { x } from '../ui/base/kit/button/button';";
      const violating = `${imp}\nexport const y = x;\n`;
      // [form, file text, rule the message must name ('*' = a blanket disable, null = nothing reported), line of the directive]
      const forms = [
        ['line', `${imp} // eslint-disable-line boundaries/dependencies\nexport const y = x;\n`, 'boundaries/dependencies', 1],
        ['next-line', `// eslint-disable-next-line boundaries/dependencies\n${violating}`, 'boundaries/dependencies', 1],
        ['block', `/* eslint-disable boundaries/dependencies */\n${violating}`, 'boundaries/dependencies', 1],
        ['block-next-line', `/* eslint-disable-next-line boundaries/dependencies */\n${violating}`, 'boundaries/dependencies', 1],
        ['cycle', `// eslint-disable-next-line angular-boundaries/no-cycle\n${violating}`, 'angular-boundaries/no-cycle', 1],
        ['angular-name', `/* eslint-disable angular-boundaries/layer-direction */\n${violating}`, 'angular-boundaries/layer-direction', 1],
        ['mixed-list', `/* eslint-disable no-console, boundaries/dependencies */\n${violating}`, 'boundaries/dependencies', 1],
        ['blanket', `/* eslint-disable */\n${violating}`, '*', 1],
        ['blanket-next-line', `// eslint-disable-next-line\n${violating}`, '*', 1],
        ['blanket-line', `${imp} // eslint-disable-line\nexport const y = x;\n`, '*', 1],
        // UI-ANG-35: the -next-line form is reported even when it names the ban rule itself.
        ['ban-next-line', `// eslint-disable-next-line ${BAN}, boundaries/dependencies\n${violating}`, 'boundaries/dependencies', 1],
        // The known gap (UI-ANG-33): a block disable or an eslint-disable-line naming the ban rule disables the reporting rule itself, so nothing is reported.
        // Pinned as unreported so that a plugin change that closes the gap is noticed. The gap is the config's alone:
        // the structure checker reports these forms (tests/ui-angular-structure.test.sh, UI-ANG-48).
        ['gap-block-with', `/* eslint-disable ${BAN}, boundaries/dependencies */\n${violating}`, 'gap', 1],
        ['gap-block-before', `/* eslint-disable ${BAN} */\n/* eslint-disable boundaries/dependencies */\n${violating}`, 'gap', 1],
        ['gap-line', `${imp} // eslint-disable-line ${BAN}, boundaries/dependencies\nexport const y = x;\n`, 'gap', 1],
        ['unrelated', `// eslint-disable-next-line no-console\n${violating}`, null, 0],
        ['unrelated-block', '/* eslint-disable no-console */\nexport const y = 1;\n', null, 0],
      ];
      const project = path.join(scratch, 'disables');
      const files = {};
      fs.mkdirSync(path.join(project, 'src/core'), { recursive: true });
      for (const [name, text] of forms) {
        files[name] = `src/core/d-${name}.ts`;
        fs.writeFileSync(path.join(project, files[name]), text);
      }
      fs.mkdirSync(path.join(project, 'src/ui/base/kit/button'), { recursive: true });
      fs.writeFileSync(path.join(project, 'src/ui/base/kit/button/button.ts'), 'export const x = 1;\n');
      process.chdir(project);
      const eslint = new ESLint({ cwd: project, overrideConfigFile: true, overrideConfig: [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, linterOptions: { reportUnusedDisableDirectives: 'off' } }, ...angularBoundaries({})] });
      const results = await eslint.lintFiles(['**/*.ts']);
      process.chdir(scratch);
      const byFile = new Map(results.map((r) => [path.relative(project, r.filePath).replaceAll('\\', '/'), r.messages]));
      const RULE_ID = '@eslint-community/eslint-comments/no-restricted-disable';
      for (const [name, , rule, line] of forms) {
        const messages = byFile.get(files[name]) ?? [];
        const text = messages.map((m) => `${m.ruleId}@${m.line}: ${m.message}`).join(' | ');
        if (rule === 'gap') {
          check(`UI-ANG-33 the disable form "${name}" naming the ban rule is a known gap and is not reported`, messages.every((m) => m.ruleId !== RULE_ID), text);
          continue;
        }
        if (rule === null) {
          check(`UI-ANG-35 the disable form "${name}" of an unrelated rule is not reported`, messages.every((m) => m.ruleId !== RULE_ID), text);
          // The unrelated disable does not touch the boundaries finding: a violating file still reports its layer error.
          if (name === 'unrelated') check('UI-ANG-35 the unrelated disable leaves the boundaries finding in place', messages.some((m) => m.ruleId === 'boundaries/dependencies'), text);
          continue;
        }
        const reported = messages.filter((m) => m.ruleId === RULE_ID);
        check(`UI-ANG-34 UI-ANG-35 the disable form "${name}" is reported once`, reported.length === 1, text || 'no message');
        check(`UI-ANG-35 the disable form "${name}" is an error`, reported[0]?.severity === 2, text);
        check(`UI-ANG-35 the disable form "${name}" reports the line of the directive`, reported[0]?.line === line, text);
        // A blanket disable lists no rule of its own, so the message must still name the boundaries rules it covers.
        const wanted = rule === '*' ? 'boundaries/' : rule;
        check(`UI-ANG-35 the disable form "${name}" names the silenced rule ${wanted}`, (reported[0]?.message ?? '').includes(wanted), text);
      }
    }

    // Fail fast: an unknown option or an empty path is refused with a message naming the option.
    let unknown = '';
    try { angularBoundaries({ domain: 'src/domain' }); } catch (error) { unknown = error.message; }
    check('UI-ANG-27 an unknown path option is refused by name', unknown.includes('"domain"'), unknown);
    let empty = '';
    try { angularBoundaries({ ui: '' }); } catch (error) { empty = error.message; }
    check('UI-ANG-27 an empty path is refused by name', empty.includes('"ui"'), empty);
  } finally {
    process.chdir(here);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

main()
  .then((skip) => {
    if (failures.length > 0) {
      console.error(failures.join('\n'));
      console.error(`FAILED: ${failures.length} case(s)`);
      process.exit(1);
    }
    reached();
    console.log(skip ?? `OK: the angular boundaries config reports each forbidden import with its rule name, the feature and palette cycles, passes a clean project and honours the paths option (${ran} cases)`);
  })
  .catch((error) => {
    console.error(`FAIL [run]: ${error.stack}`);
    process.exit(1);
  });
