// Layer boundaries of an Angular frontend (stack/angular: invariants.md#layers, #feature-entry, #adapter-wiring
// and #linter; facts UI-ANG-27..29, UI-ANG-34..35). Vendored with the layer and consumed by import from the project's own
// ESLint flat config:
//
//   import angularBoundaries from './.claude/stack/angular/tooling/eslint.boundaries.mjs';
//   export default [ ...angularBoundaries({ core: 'src/core', ui: 'src/ui', features: 'src/features', app: 'src/app' }) ];
//
// The application root is the working directory, or the `appRoot` of `.claude/project-layout.json` when ESLint is started in the repository root
// of a project with that file. The cycle rule reads `baseUrl` and `paths` from `tsconfig.json` there; without that file it maps no alias.
//
// The function takes the directories of the four layers (relative to the application root, each defaulting to
// `src/<layer>`) and returns flat-config entries; none of its rules may be set to off by the project.
// The arrows, the entry of a feature, the wiring of adapters and the disable ban are shared with stack/react and vendored
// with stack/ui-web (ui-web-boundaries.mjs); here is what Angular adds.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import noCycle from './angular-no-cycle.mjs';
import { layerDirs, webBoundaries } from '../../ui-web/tooling/ui-web-boundaries.mjs';

const { projectPackage } = createRequire(import.meta.url)('../../ui/tooling/ui-root.cjs');
// The two plugins are found from here and else from the application root, which alone may hold the node_modules of the project (UI-ROOT-8).
const HOW = 'install it in the application root at the version of the table in .claude/stack/angular/README.md, e.g. npm install --save-dev <package>@<version>';
const boundaries = projectPackage('eslint-plugin-boundaries', fileURLToPath(import.meta.url), HOW);
const comments = projectPackage('@eslint-community/eslint-plugin-eslint-comments', fileURLToPath(import.meta.url), HOW);

export default function angularBoundaries(paths = {}) {
  const dir = layerDirs('angular-boundaries', paths);
  return webBoundaries({
    name: 'angular-boundaries',
    dir,
    extensions: ['ts'],
    resolverExtensions: ['.ts', '.mjs', '.js', '.json'],
    frameworkPolicies: [
      {
        message: '[angular-boundaries/core-no-angular] core is framework-free: it must not import @angular/*.',
        from: { element: { type: ['core', 'core-adapters'] } },
        disallow: { to: { module: { origin: 'external', source: '@angular/**' } } },
      },
    ],
    plugins: { boundaries, comments },
    rules: { 'no-cycle': [noCycle, { ui: dir.ui, features: dir.features }] },
  });
}
