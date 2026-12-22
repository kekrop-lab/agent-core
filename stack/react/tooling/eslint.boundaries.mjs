// Layer boundaries of a React web frontend (stack/react: invariants.md#layers, #feature-entry, #adapter-wiring and
// #linter; facts UI-RCT-35 to UI-RCT-38). Vendored with the layer and consumed by import from the project's own ESLint
// flat config:
//
//   import reactBoundaries from './.claude/stack/react/tooling/eslint.boundaries.mjs';
//   export default [ ...reactBoundaries({ core: 'src/core', ui: 'src/ui', features: 'src/features', app: 'src/app' }) ];
//
// The application root is the working directory, or the `appRoot` of `.claude/project-layout.json` when ESLint is started in the repository root
// of a project with that file. The cycle rule reads `baseUrl` and `paths` from `tsconfig.json` there; without that file it maps no alias.
// The parser for TypeScript and JSX is the project's own.
//
// The function takes the directories of the four layers (relative to the application root, each defaulting to
// `src/<layer>`) and returns flat-config entries; none of its rules may be set to off by the project.
// The arrows, the entry of a feature, the wiring of adapters and the disable ban are shared with stack/angular and
// vendored with stack/ui-web (ui-web-boundaries.mjs); here is what React adds: `core` holds no React, except `core/hooks/`
// which may import `react`, and no `.tsx` file but a test.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layerDirs, webBoundaries } from '../../ui-web/tooling/ui-web-boundaries.mjs';
import { noCycleRule, specifiersOf } from '../../ui-web/tooling/ui-web-no-cycle.mjs';

// The one scan of JSX (stack/ui), so that a file is read the way the structure checks read it.
const { moduleSpecifiers } = createRequire(import.meta.url)('../../ui/tooling/ui-composition.cjs');
const { appRootOf, projectPackage } = createRequire(import.meta.url)('../../ui/tooling/ui-root.cjs');
// The two plugins are found from here and else from the application root, which alone may hold the node_modules of the project (UI-ROOT-8).
const HOW = 'install it in the application root at the version of the table in .claude/stack/react/README.md, e.g. npm install --save-dev <package>@<version>';
const boundaries = projectPackage('eslint-plugin-boundaries', fileURLToPath(import.meta.url), HOW);
const comments = projectPackage('@eslint-community/eslint-plugin-eslint-comments', fileURLToPath(import.meta.url), HOW);

const NAME = 'react-boundaries';
const ROUTERS = ['react-dom', 'react-router', 'react-router-dom'];
// a package and its subpaths
const sources = (packages) => packages.flatMap((p) => [p, `${p}/**`]);

// The plain reader of the cycle rule loses the rest of a file at a backtick in JSX text, so the specifiers that the JSX
// scan sees are added to what it finds.
const noCycle = noCycleRule({
  prefix: NAME,
  sourceFile: /\.[jt]sx?$/,
  specifiers: (from, text) => [...new Set([...specifiersOf(text), ...moduleSpecifiers(text, /\.ts$/.test(from)).map((m) => m.source)])],
});

// A file of `core` that holds JSX by its name: every `.tsx` but a test.
const coreNoTsx = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { core: { type: 'string' } }, additionalProperties: false }],
    messages: { tsx: `[${NAME}/core-no-react] core holds no JSX: a .tsx file of core is a test only.` },
  },
  create(context) {
    const root = appRootOf(path.resolve(context.cwd));
    const rel = path.relative(root, path.resolve(context.filename)).split(path.sep).join('/');
    const { core } = context.options[0];
    if (!rel.startsWith(`${core}/`) || !rel.endsWith('.tsx') || rel.endsWith('.test.tsx')) return {};
    return { Program: (node) => context.report({ node, loc: { line: 1, column: 0 }, messageId: 'tsx' }) };
  },
};

export default function reactBoundaries(paths = {}) {
  const dir = layerDirs(NAME, paths);
  const noReact = (types, packages, message) => ({
    message: `[${NAME}/core-no-react] ${message}`,
    from: { element: { type: types } },
    disallow: { to: { module: { origin: 'external', source: sources(packages) } } },
  });
  return webBoundaries({
    name: NAME,
    dir,
    extensions: ['ts', 'tsx', 'js', 'jsx'],
    resolverExtensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.json'],
    coreFolders: ['hooks'],
    frameworkPolicies: [
      noReact(['core', 'core-adapters'], ['react', ...ROUTERS], 'core holds no React: only core/hooks/ imports react, and nothing of core react-dom or React Router.'),
      noReact(['core-hooks'], ROUTERS, 'core/hooks/ may import react, never react-dom or React Router.'),
    ],
    plugins: { boundaries, comments },
    rules: {
      'no-cycle': [noCycle, { ui: dir.ui, features: dir.features }],
      'core-no-tsx': [coreNoTsx, { core: dir.core }],
    },
  });
}
