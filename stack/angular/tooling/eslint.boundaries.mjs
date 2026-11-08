// Layer boundaries of an Angular frontend (stack/angular: invariants.md#layers, #feature-entry, #adapter-wiring
// and #linter; facts UI-ANG-27..29, UI-ANG-34..35). Vendored with the layer and consumed by import from the project's own
// ESLint flat config:
//
//   import angularBoundaries from './.claude/stack/angular/tooling/eslint.boundaries.mjs';
//   export default [ ...angularBoundaries({ core: 'src/core', ui: 'src/ui', features: 'src/features', app: 'src/app' }) ];
//
// The cycle rule reads `baseUrl` and `paths` from `tsconfig.json` at the working directory; without that file it maps no alias.
//
// The function takes the directories of the four layers (relative to the repository root, each defaulting to
// `src/<layer>`) and returns flat-config entries; none of its rules may be set to off by the project.
// A palette group is a direct subfolder of `ui`, a feature a direct subfolder of `features`, the adapters are
// `core/adapters`.
//
// Every policy is a "disallow" on top of the default "allow", and its message starts with `[angular-boundaries/<rule>]`:
// that bracketed rule name is what a test or a reader asserts on. Cycles between features and between palette groups
// are the job of angular-no-cycle.mjs, because eslint-plugin-boundaries judges one import at a time.
import boundaries from 'eslint-plugin-boundaries';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';
import noCycle from './angular-no-cycle.mjs';

const LAYERS = ['core', 'ui', 'features', 'app'];

export default function angularBoundaries(paths = {}) {
  for (const key of Object.keys(paths)) {
    if (!LAYERS.includes(key)) {
      throw new TypeError(`angular-boundaries: unknown path option "${key}"; the options are ${LAYERS.join(', ')}`);
    }
  }
  const dir = {};
  for (const layer of LAYERS) {
    const value = paths[layer] ?? `src/${layer}`;
    if (typeof value !== 'string' || value.trim() === '') {
      throw new TypeError(`angular-boundaries: the path of "${layer}" must be a non-empty string, got ${JSON.stringify(value)}`);
    }
    // One form for the patterns below: forward slashes, no leading "./", no trailing slash.
    dir[layer] = value.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  }

  // Element types. `core-adapters` is listed before `core` because the first matching descriptor wins. A file sitting
  // directly in `features` (a barrel) is matched by `feature-root` so that it does not escape every rule.
  const elements = [
    { type: 'core-adapters', pattern: `${dir.core}/adapters/**`, partialMatch: false },
    { type: 'core', pattern: `${dir.core}/**`, partialMatch: false },
    { type: 'ui', pattern: `${dir.ui}/**`, partialMatch: false },
    { type: 'feature', pattern: `${dir.features}/*`, partialMatch: false, capture: ['feature'] },
    { type: 'feature-root', pattern: `${dir.features}/**`, partialMatch: false },
    { type: 'app', pattern: `${dir.app}/**`, partialMatch: false },
  ];
  const features = ['feature', 'feature-root'];

  const policies = [
    {
      message: '[angular-boundaries/core-no-angular] core is framework-free: it must not import @angular/*.',
      from: { element: { type: ['core', 'core-adapters'] } },
      disallow: { to: { module: { origin: 'external', source: '@angular/**' } } },
    },
    {
      message: '[angular-boundaries/layer-direction] imports only go down: core imports no ui, features or app.',
      from: { element: { type: ['core', 'core-adapters'] } },
      disallow: { to: { element: { type: ['ui', ...features, 'app'] } } },
    },
    {
      message: '[angular-boundaries/layer-direction] imports only go down: ui imports no core, features or app.',
      from: { element: { type: 'ui' } },
      // core/adapters is left to adapter-wiring: a violation would otherwise match two policies.
      disallow: { to: { element: { type: ['core', ...features, 'app'] } } },
    },
    {
      message: '[angular-boundaries/layer-direction] imports only go down: features import ui and core, never app.',
      from: { element: { type: features } },
      disallow: { to: { element: { type: 'app' } } },
    },
    {
      message:
        '[angular-boundaries/feature-entry] a feature is imported only through its index.ts, never through a deep path.',
      from: { element: { type: 'feature' } },
      disallow: {
        to: {
          element: {
            type: 'feature',
            captured: { feature: '!{{ from.captured.feature }}' },
            fileInternalPath: '!index.ts',
          },
        },
      },
    },
    {
      message:
        '[angular-boundaries/feature-entry] a feature is imported only through its index.ts, never through a deep path.',
      // The shell reaches a feature too (its routes); it has no feature of its own to exempt.
      // The root barrel of features re-exports them, so it reaches a feature the same way and answers to the same rule.
      from: { element: { type: ['app', 'feature-root'] } },
      disallow: { to: { element: { type: 'feature', fileInternalPath: '!index.ts' } } },
    },
    {
      message: '[angular-boundaries/adapter-wiring] only app wires adapters: nothing else imports from core/adapters.',
      from: { element: { type: ['core', 'ui', ...features] } },
      disallow: { to: { element: { type: 'core-adapters' } } },
    },
  ];

  return [
    {
      files: LAYERS.map((layer) => `${dir[layer]}/**/*.ts`),
      plugins: { boundaries, '@eslint-community/eslint-comments': eslintComments, 'angular-boundaries': { rules: { 'no-cycle': noCycle } } },
      settings: {
        // eslint-plugin-boundaries reads import('x').T type expressions itself (an extra node setting would report
        // each one twice); the fixture test pins this. Relative imports of TypeScript files resolve without a
        // TypeScript resolver package. A project with path aliases sets its own `import/resolver` in a later entry,
        // which concerns the layer rules only: the cycle rule reads tsconfig.json itself.
        'import/resolver': { node: { extensions: ['.ts', '.mjs', '.js', '.json'] } },
        'boundaries/elements': elements,
      },
      rules: {
        'boundaries/dependencies': ['error', { default: 'allow', checkAllOrigins: true, policies }],
        'angular-boundaries/no-cycle': ['error', { ui: dir.ui, features: dir.features }],
        // Facts UI-ANG-34, UI-ANG-35: an inline disable that names or covers one of the rules above is an error. The rule
        // also reports a blanket disable (no rule list), which covers every rule.
        '@eslint-community/eslint-comments/no-restricted-disable': ['error', 'boundaries/*', 'angular-boundaries/*'],
      },
    },
  ];
}
