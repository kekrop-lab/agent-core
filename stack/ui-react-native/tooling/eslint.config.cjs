// eslint.config.cjs — the shipped ESLint (flat) config of the React Native layer (facts UI-RN-5, UI-RN-10..13,
// UI-RN-56..59, UI-RN-63). It covers every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under the `style`
// directory of `.claude/ui-react-native.json`, under every `components` directory of `.claude/ui-linkage.json` and in the
// `design/` subfolder of every entity (ui-entities.cjs) with the two rules of ui-rn-style-rules.cjs; every screen
// component (a .tsx/.jsx file in the folder of a screen or layout entity) with `ui-rn/screen-markup`; and every style
// file in the `design/` subfolder of a block, a screen or a layout with `ui-rn/screen-style-props`, so what such a
// stylesheet holds is layout and token values only. A project includes it from its own ESLint config and sets no
// rule of the `ui-rn` plugin to off:
//
//   module.exports = [...require('./.claude/stack/ui-react-native/tooling/eslint.config.cjs'), /* your own */];
//
// The config is read for the application root: the directory ESLint runs in, or, when `.claude/project-layout.json` names an
// `appRoot`, that directory, whichever of the two ESLint is started in (UI-ROOT-8). The TypeScript parser is a
// dependency of the lint job (the version of the table in the layer's README), looked up from the project first.

'use strict';

const path = require('path');
const { loadConfig, styleGlobs, screenFolders, screenGlobs, layoutStyleGlobs } = require('./ui-rn-config.cjs');
const { plugin: styleRules } = require('./ui-rn-style-rules.cjs');
const screenRules = require('./ui-rn-screen-rules.cjs');
const { loadConfig: linkageConfig } = require('../../ui/tooling/ui-linkage.cjs');
const { appRootOf } = require('../../ui/tooling/ui-root.cjs');

const root = appRootOf(process.cwd());
// ESLint matches `files` and `ignores` relative to the directory it runs in: the way from there to the application root goes in front
// of each glob, and is empty when ESLint runs in the application root or there is no layout file.
const toApp = path.relative(process.cwd(), root).split(path.sep).join('/');
const at = (globs) => (toApp === '' ? globs : globs.map((g) => `${toApp}/${g}`));
const parser = require(require.resolve('@typescript-eslint/parser', { paths: [root, __dirname] }));
const config = loadConfig(root);
const tokensFile = path.join(root, ...config.style.split('/'), 'tokens.ts');
// One plugin object: ESLint refuses the same plugin name bound to two objects.
const plugin = { meta: styleRules.meta, rules: { ...styleRules.rules, ...screenRules.rules } };
const languageOptions = { parser, sourceType: 'module' };
const styleRuleSet = { 'ui-rn/style-imports': ['error', { tokensFile }], 'ui-rn/style-values': ['error', { tokensFile }] };
const screens = screenGlobs(root);
const layoutStyles = at(layoutStyleGlobs(root));

module.exports = [
  {
    files: at(styleGlobs(root)),
    languageOptions,
    plugins: { 'ui-rn': plugin },
    rules: styleRuleSet,
  },
  // A project with no screen and no layout entity has no screen to check; ESLint refuses a config object with an empty `files` list.
  ...(screens.files.length === 0 ? [] : [{
    files: at(screens.files),
    ignores: at(screens.ignores),
    languageOptions,
    plugins: { 'ui-rn': plugin },
    rules: { 'ui-rn/screen-markup': ['error', { root, screenFolders: screenFolders(root), components: linkageConfig(root).components }] },
  }]),
  // ESLint refuses a config object with an empty `files` list: a project with no block, screen or layout entity has none.
  ...(layoutStyles.length === 0 ? [] : [{
    files: layoutStyles,
    languageOptions,
    plugins: { 'ui-rn': plugin },
    rules: { ...styleRuleSet, 'ui-rn/screen-style-props': 'error' },
  }]),
];
