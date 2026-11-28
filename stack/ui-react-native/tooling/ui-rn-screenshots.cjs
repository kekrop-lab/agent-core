#!/usr/bin/env node
// ui-rn-screenshots.cjs — the pixel screenshot check of the React Native layer through react-native-web: which
// elements a run covers (`select`) and whether the Designer's samples, the baselines and the components' stories
// agree (`compare`). The specification of record is the fact set UI-RN-18..23; where this file and that contract
// differ, the contract wins. The implementation is shared with stack/ui-web and lives in stack/ui
// (ui-screenshots-core.cjs, where the commands and exit codes are described); this file passes the React Native
// profile: its config, its default renderer (ui-rn-renderer.cjs) and the class of that renderer's failures.
//
//   node ui-rn-screenshots.cjs select (--target <ref> | --full) [--root <dir>]
//   node ui-rn-screenshots.cjs compare --elements <file> --out <dir> [--storybook <dir>]
//                                      [--renderer <module>] [--root <dir>]
//
// The baseline of a state is `design/baselines/<state>.png` in the folder of the element's entity (UI-SCB-1), the
// react-native-web set; `compare` refuses an --out inside the `design/baselines` folder of any entity (UI-RN-67).
// --renderer exists for the tests of the layer only (UI-RN-34): no environment variable selects a renderer and
// the CI jobs never pass the flag.

'use strict';

const core = require('../../ui/tooling/ui-screenshots-core.cjs');
const { BrowserError } = require('../../ui/tooling/ui-browser.cjs');
const { CONFIG_REL, ConfigError, loadConfig } = require('./ui-rn-config.cjs');

if (require.main === module) {
  core.main({
    name: 'ui-rn-screenshots',
    configRel: CONFIG_REL,
    ConfigError,
    loadConfig,
    // The bounded comparison of the react-native-web leg, read from the config (on by default).
    tolerance: (cfg) => ({ channelTolerance: cfg.channelTolerance, pixelTolerance: cfg.pixelTolerance }),
    defaultRenderer: () => require('./ui-rn-renderer.cjs'),
    RunError: BrowserError,
  });
}
