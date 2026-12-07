#!/usr/bin/env node
// ui-web-a11y.cjs — the web accessibility gate: axe-core on the states of the elements of a run and on the
// listed screens of the application, and a keyboard walk of each. The specification of record is
// the UI-WA facts; where this file and that contract differ, the contract wins. The implementation is shared with
// stack/ui-react-native and lives in stack/ui (ui-a11y-core.cjs, where the commands, the exit codes and the profile
// are described); this file passes the web layer's profile: its config, the attribute `data-ds` that tags a root
// element, the two body attributes of a story and the variable UI_WEB_APP_URL.
//
//   node ui-web-a11y.cjs scan --elements <file> --out <dir> [--storybook <dir>] [--release] [--root <dir>]
//   node ui-web-a11y.cjs self-test
//
// No option and no variable skips a check or substitutes a browser: `runScan` takes its browser driver as a
// parameter for the tests of the layer, and the command line never passes one.

'use strict';

const { ConfigError, loadConfig } = require('./ui-web-config.cjs');
const core = require('../../ui/tooling/ui-a11y-core.cjs');

const gate = core.bind({
  name: 'ui-web-a11y',
  screenshotsName: 'ui-web-screenshots',
  ConfigError,
  loadConfig,
  rootAttr: 'data-ds',
  storyAttrs: { ds: 'data-ui-web-ds', state: 'data-ui-web-state' },
  // UI-WA-2: a story that names several states (UI-WEB-267) is checked as a combination, under its token.
  combinations: true,
  appUrlVar: 'UI_WEB_APP_URL',
  appUrl: () => process.env.UI_WEB_APP_URL,
});

if (require.main === module) gate.main();

module.exports = { runScan: gate.runScan, renderScan: gate.renderScan, resultLines: gate.resultLines, signature: gate.signature, TAGS: gate.TAGS, MAX_TABS: gate.MAX_TABS };
