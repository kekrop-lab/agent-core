#!/usr/bin/env node
// ui-web-a11y.cjs — the web accessibility gate: axe-core on the states of the elements of a run and on the
// listed screens of the application, and a keyboard walk of each. The specification of record is
// the UI-WA facts; where this file and that contract differ, the contract wins. The implementation is shared with
// stack/ui-react-native and lives in stack/ui (ui-a11y-core.cjs, where the commands, the exit codes and the profile
// are described); this file passes the web layer's profile: its config, the attribute `data-ds` that tags a root
// element, the two body attributes of a story and the variable UI_WEB_APP_URL.
//
//   node ui-web-a11y.cjs scan --elements <file> --out <dir> [--storybook <dir>] [--release] [--screen-ids <file>] [--root <dir>]
//   node ui-web-a11y.cjs self-test
//
// scan of the job also takes `--store read|write|count --store-dir <dir>` (UI-WA-97): the run then takes what ui-web-a11y-cache.cjs has kept and
// publishes its own store. The options are read and removed here, so the shared engine does not know about them. Without them nothing is
// kept or read.
//
// `--elements` and `--screen-ids` are the input lists of a run: without `--screen-ids` every listed screen is scanned, with
// it scan prints how many it was not given, and it is refused together with `--release` (exit 2). No other option and no
// variable narrows the checks or substitutes a browser: `runScan` takes its browser driver as a parameter for the tests of
// the layer, and the command line never passes one.

'use strict';

const { ConfigError, loadConfig } = require('./ui-web-config.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const core = require('../../ui/tooling/ui-a11y-core.cjs');

// The options of the store, taken out of the arguments before the engine reads them; null when the run uses none.
function storeOptions(argv) {
  const value = (name) => {
    const at = argv.indexOf(name);
    return at === -1 ? null : argv.splice(at, 2)[1];
  };
  const mode = value('--store');
  const storeDir = value('--store-dir');
  return ['read', 'write', 'count'].includes(mode) && storeDir ? { mode, storeDir } : null;
}

const kept = require.main === module ? storeOptions(process.argv) : null;

const gate = core.bind({
  name: 'ui-web-a11y',
  screenshotsName: 'ui-web-screenshots',
  ConfigError,
  loadConfig,
  rootAttr: 'data-ds',
  storyAttrs: { ds: 'data-ui-web-ds', state: 'data-ui-web-state' },
  // UI-WA-2: a story that names several states (UI-WEB-267) is checked as a combination, under its token.
  combinations: true,
  // UI-WA-93: `--screen-ids` takes the screens a merge request run scans, as ui-web-a11y-screens.cjs writes them.
  screenNarrowing: true,
  appUrlVar: 'UI_WEB_APP_URL',
  appUrl: () => process.env.UI_WEB_APP_URL,
  // Loaded for a run that keeps results only.
  createKeeper: (o) => (kept === null ? null : require('./ui-web-a11y-cache.cjs').createKeeper({ root: o.root, out: uiRoot.dirPath(o.root, o.out), ...kept })),
});

if (require.main === module) gate.main();

module.exports = { runScan: gate.runScan, renderScan: gate.renderScan, resultLines: gate.resultLines, signature: gate.signature, TAGS: gate.TAGS, MAX_TABS: gate.MAX_TABS, selfTest: gate.selfTest };
