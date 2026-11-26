// eslint.config.cjs — the shipped ESLint (flat) config of the React Native layer (facts UI-RN-5, UI-RN-10..13,
// UI-RN-56..59). It covers every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under the `style`
// directory of `.claude/ui-react-native.json` and under every `components` directory of `.claude/ui-linkage.json`
// with the two rules of ui-rn-style-rules.cjs; every screen component (a .tsx/.jsx file under `screenDirs` of
// `.claude/ui-react-native.json`) with `ui-rn/screen-markup`; and every style file under `screenStyles` of
// `.claude/ui-linkage.json` with `ui-rn/screen-style-props` (the style rules apply there too, so a screen
// stylesheet kept outside `style` is judged for imports and values as well). A project includes it from its own
// ESLint config and sets no rule of the `ui-rn` plugin to off:
//
//   module.exports = [...require('./.claude/stack/ui-react-native/tooling/eslint.config.cjs'), /* your own */];
//
// The config is read from the directory ESLint runs in (the repository root). The TypeScript parser is a
// dependency of the lint job (the version of the table in the layer's README), looked up from the project first.

'use strict';

const path = require('path');
const { loadConfig, styleGlobs, screenGlobs, screenStyleGlobs } = require('./ui-rn-config.cjs');
const { plugin: styleRules } = require('./ui-rn-style-rules.cjs');
const screenRules = require('./ui-rn-screen-rules.cjs');
const { loadConfig: linkageConfig } = require('../../ui/tooling/ui-linkage.cjs');

const root = process.cwd();
const parser = require(require.resolve('@typescript-eslint/parser', { paths: [root, __dirname] }));
const config = loadConfig(root);
const tokensFile = path.join(root, ...config.style.split('/'), 'tokens.ts');
// One plugin object: ESLint refuses the same plugin name bound to two objects.
const plugin = { meta: styleRules.meta, rules: { ...styleRules.rules, ...screenRules.rules } };
const languageOptions = { parser, sourceType: 'module' };
const styleRuleSet = { 'ui-rn/style-imports': ['error', { tokensFile }], 'ui-rn/style-values': ['error', { tokensFile }] };
const screens = screenGlobs(root);

module.exports = [
  {
    files: styleGlobs(root),
    languageOptions,
    plugins: { 'ui-rn': plugin },
    rules: styleRuleSet,
  },
  // An empty `screenDirs` leaves no screen to check; ESLint refuses a config object with an empty `files` list.
  ...(screens.files.length === 0 ? [] : [{
    files: screens.files,
    ignores: screens.ignores,
    languageOptions,
    plugins: { 'ui-rn': plugin },
    rules: { 'ui-rn/screen-markup': ['error', { root, screenDirs: config.screenDirs, components: linkageConfig(root).components }] },
  }]),
  {
    files: screenStyleGlobs(root),
    languageOptions,
    plugins: { 'ui-rn': plugin },
    rules: { ...styleRuleSet, 'ui-rn/screen-style-props': 'error' },
  },
];
