// ui-web-boundaries.mjs — the layer boundaries that the web framework layers share (`stack/angular` and `stack/react`
// eslint.boundaries.mjs, which a project imports; this module it does not). It builds flat-config entries for the four
// layers `core`, `ui`, `features` and `app`: the arrows, the entry of a feature, the wiring of adapters, the cycles and
// the inline-disable ban. It imports no package: a layer passes its plugins in, so they are resolved from its own place.
//
// `ui` holds the fixed folders `base` and `blocks`: a palette group is a direct subfolder of `ui/base` or of `ui/blocks`,
// a feature a direct subfolder of `features`, the adapters are `core/adapters`. A base element imports no `core`; a block
// may import the `core` store (UI-ANG-18, UI-ANG-72); nothing under `ui` imports `features` or `app`.
//
// Every policy is a "disallow" on top of the default "allow", and its message starts with `[<name>/<rule>]`:
// that bracketed rule name is what a test or a reader asserts on. Cycles between features and between palette groups
// are the job of ui-web-no-cycle.mjs, because eslint-plugin-boundaries judges one import at a time.
import { createRequire } from 'node:module';
import path from 'node:path';

const LAYERS = ['core', 'ui', 'features', 'app'];

// The directories of the options name folders below the application root of `.claude/project-layout.json` (UI-ROOT-8). ESLint matches `files`,
// and the plugin matches its element patterns, relative to the directory ESLint runs in, so a run started in the repository root needs the
// way from there to the application root in front of each pattern. It is empty when ESLint runs in the application root or when there
// is no layout file, so such a project gets the patterns it always got.
const { appRootOf } = createRequire(import.meta.url)('../../ui/tooling/ui-root.cjs');

// The directory of each layer in one form (forward slashes, no leading "./", no trailing slash), after the options are checked.
export function layerDirs(name, paths) {
  for (const key of Object.keys(paths)) {
    if (!LAYERS.includes(key)) {
      throw new TypeError(`${name}: unknown path option "${key}"; the options are ${LAYERS.join(', ')}`);
    }
  }
  const dir = {};
  for (const layer of LAYERS) {
    const value = paths[layer] ?? `src/${layer}`;
    if (typeof value !== 'string' || value.trim() === '') {
      throw new TypeError(`${name}: the path of "${layer}" must be a non-empty string, got ${JSON.stringify(value)}`);
    }
    dir[layer] = value.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  }
  return dir;
}

// The entries of one layer. `name` names its rules, `dir` is layerDirs(). `extensions` are the file endings judged and
// `resolverExtensions` those an import may leave out. `coreFolders` are the folders of `core` that the layer judges apart
// (element type `core-<folder>`, still part of `core`), `frameworkPolicies` its own policies, put first. `plugins` holds
// `boundaries` and `comments`, `rules` the rules of the layer itself by their short name, `[rule, options]`.
export function webBoundaries({ name, dir, extensions, resolverExtensions, coreFolders = [], frameworkPolicies, plugins, rules }) {
  // Element types. `core-adapters` is listed before `core`, and `ui-base` and `ui-blocks` before `ui`, because the first
  // matching descriptor wins; `ui` itself is what lies in `ui` outside the two fixed folders. A file sitting
  // directly in `features` (a barrel) is matched by `feature-root` so that it does not escape every rule.
  const cwd = process.cwd();
  const toApp = path.relative(cwd, appRootOf(cwd)).split(path.sep).join('/');
  const at = (d) => (toApp === '' ? d : `${toApp}/${d}`);
  const ownCore = coreFolders.map((folder) => `core-${folder}`);
  const elements = [
    { type: 'core-adapters', pattern: `${at(dir.core)}/adapters/**`, partialMatch: false },
    ...coreFolders.map((folder) => ({ type: `core-${folder}`, pattern: `${at(dir.core)}/${folder}/**`, partialMatch: false })),
    { type: 'core', pattern: `${at(dir.core)}/**`, partialMatch: false },
    { type: 'ui-base', pattern: `${at(dir.ui)}/base/**`, partialMatch: false },
    { type: 'ui-blocks', pattern: `${at(dir.ui)}/blocks/**`, partialMatch: false },
    { type: 'ui', pattern: `${at(dir.ui)}/**`, partialMatch: false },
    { type: 'feature', pattern: `${at(dir.features)}/*`, partialMatch: false, capture: ['feature'] },
    { type: 'feature-root', pattern: `${at(dir.features)}/**`, partialMatch: false },
    { type: 'app', pattern: `${at(dir.app)}/**`, partialMatch: false },
  ];
  const features = ['feature', 'feature-root'];
  const uiTypes = ['ui-base', 'ui-blocks', 'ui'];
  const core = ['core', 'core-adapters', ...ownCore];

  const policies = [
    ...frameworkPolicies,
    {
      message: `[${name}/layer-direction] imports only go down: core imports no ui, features or app.`,
      from: { element: { type: core } },
      disallow: { to: { element: { type: [...uiTypes, ...features, 'app'] } } },
    },
    {
      message: `[${name}/layer-direction] imports only go down: ui imports no features or app.`,
      from: { element: { type: uiTypes } },
      disallow: { to: { element: { type: [...features, 'app'] } } },
    },
    {
      message: `[${name}/layer-direction] imports only go down: only a block of ui/blocks imports core, a base element and any other file of ui do not.`,
      // `ui` is the fallback type: a file at the root of ui, or in no fixed folder, is no block (UI-ANG-28).
      from: { element: { type: ['ui-base', 'ui'] } },
      // core/adapters is left to adapter-wiring: a violation would otherwise match two policies. Only a block (ui/blocks)
      // may import the core store, so it has no policy of its own here.
      disallow: { to: { element: { type: ownCore.length === 0 ? 'core' : ['core', ...ownCore] } } },
    },
    {
      message: `[${name}/layer-direction] imports only go down: features import ui and core, never app.`,
      from: { element: { type: features } },
      disallow: { to: { element: { type: 'app' } } },
    },
    {
      message: `[${name}/feature-entry] a feature is imported only through its index.ts, never through a deep path.`,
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
      message: `[${name}/feature-entry] a feature is imported only through its index.ts, never through a deep path.`,
      // The shell reaches a feature too (its routes); it has no feature of its own to exempt.
      // The root barrel of features re-exports them, so it reaches a feature the same way and answers to the same rule.
      from: { element: { type: ['app', 'feature-root'] } },
      disallow: { to: { element: { type: 'feature', fileInternalPath: '!index.ts' } } },
    },
    {
      message: `[${name}/adapter-wiring] only app wires adapters: nothing else imports from core/adapters.`,
      from: { element: { type: ['core', ...ownCore, ...uiTypes, ...features] } },
      disallow: { to: { element: { type: 'core-adapters' } } },
    },
  ];

  const ending = extensions.length === 1 ? extensions[0] : `{${extensions.join(',')}}`;
  return [
    {
      files: LAYERS.map((layer) => `${at(dir[layer])}/**/*.${ending}`),
      plugins: {
        boundaries: plugins.boundaries,
        '@eslint-community/eslint-comments': plugins.comments,
        [name]: { rules: Object.fromEntries(Object.entries(rules).map(([id, [rule]]) => [id, rule])) },
      },
      settings: {
        // eslint-plugin-boundaries reads import('x').T type expressions itself (an extra node setting would report
        // each one twice); the fixture test pins this. Relative imports of TypeScript files resolve without a
        // TypeScript resolver package. A project with path aliases sets its own `import/resolver` in a later entry,
        // which concerns the layer rules only: the cycle rule reads tsconfig.json itself.
        'import/resolver': { node: { extensions: resolverExtensions } },
        'boundaries/elements': elements,
      },
      rules: {
        'boundaries/dependencies': ['error', { default: 'allow', checkAllOrigins: true, policies }],
        ...Object.fromEntries(Object.entries(rules).map(([id, [, options]]) => [`${name}/${id}`, ['error', options]])),
        // Facts UI-ANG-34, UI-ANG-35: an inline disable that names or covers one of the rules above is an error. The rule
        // also reports a blanket disable (no rule list), which covers every rule.
        '@eslint-community/eslint-comments/no-restricted-disable': ['error', 'boundaries/*', `${name}/*`],
      },
    },
  ];
}
