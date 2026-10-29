// eslint.config.cjs — the shipped ESLint (flat) config of the React Native layer (facts UI-RN-5, UI-RN-10..13). It
// covers every `*.styles.ts`, `*.styles.ios.ts` and `*.styles.android.ts` under the `style` directory of
// `.claude/ui-react-native.json` and under every `components` directory of `.claude/ui-linkage.json`, and applies
// the two rules of ui-rn-style-rules.cjs to them. A project includes it from its own ESLint config and sets no
// rule of the `ui-rn` plugin to off:
//
//   module.exports = [...require('./.claude/stack/ui-react-native/tooling/eslint.config.cjs'), /* your own */];
//
// The config is read from the directory ESLint runs in (the repository root). The TypeScript parser is a
// dependency of the lint job (the version of the table in the layer's README), looked up from the project first.

'use strict';

const path = require('path');
const { loadConfig, styleGlobs } = require('./ui-rn-config.cjs');
const { plugin } = require('./ui-rn-style-rules.cjs');

const root = process.cwd();
const parser = require(require.resolve('@typescript-eslint/parser', { paths: [root, __dirname] }));
const tokensFile = path.join(root, ...loadConfig(root).style.split('/'), 'tokens.ts');

module.exports = [
  {
    files: styleGlobs(root),
    languageOptions: { parser, sourceType: 'module' },
    plugins: { 'ui-rn': plugin },
    rules: {
      'ui-rn/style-imports': ['error', { tokensFile }],
      'ui-rn/style-values': ['error', { tokensFile }],
    },
  },
];
