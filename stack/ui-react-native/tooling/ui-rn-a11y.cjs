#!/usr/bin/env node
// ui-rn-a11y.cjs — the accessibility gate of the React Native layer through react-native-web: axe-core on the states of
// the elements of a run and on the listed screens of the application's react-native-web build, and a keyboard walk of
// each. The specification of record is the UI-RNA facts; where this file and that contract differ, the contract
// wins. The implementation is shared with stack/ui-web and lives in stack/ui (ui-a11y-core.cjs, where the commands, the
// exit codes and the profile are described); this file passes the React Native profile: its config, the attribute
// `data-testid` (the form a testID takes in react-native-web, UI-RN-19) that tags a root element, the two body
// attributes of a story and the variable UI_RN_APP_URL.
//
//   node ui-rn-a11y.cjs scan --elements <file> --out <dir> [--storybook <dir>] [--release] [--root <dir>]
//   node ui-rn-a11y.cjs self-test
//
// No option and no variable skips a check or substitutes a browser: `runScan` takes its browser driver as a
// parameter for the tests of the layer, and the command line never passes one.

'use strict';

const { ConfigError, loadConfig } = require('./ui-rn-config.cjs');
const core = require('../../ui/tooling/ui-a11y-core.cjs');

const gate = core.bind({
  name: 'ui-rn-a11y',
  screenshotsName: 'ui-rn-screenshots',
  ConfigError,
  loadConfig,
  rootAttr: 'data-testid',
  storyAttrs: { ds: 'data-ui-rn-ds', state: 'data-ui-rn-state' },
  appUrlVar: 'UI_RN_APP_URL',
  appUrl: () => process.env.UI_RN_APP_URL,
});

if (require.main === module) gate.main();

module.exports = { runScan: gate.runScan, renderScan: gate.renderScan, resultLines: gate.resultLines, signature: gate.signature, TAGS: gate.TAGS, MAX_TABS: gate.MAX_TABS, selfTest: gate.selfTest };
