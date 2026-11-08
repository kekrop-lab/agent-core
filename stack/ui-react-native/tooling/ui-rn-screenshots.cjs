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
// The baselines compared are `<baselines>/<ID>/<state>.png`, the react-native-web set; the subdirectory
// `<baselines>/emulator` holds the emulator's own baselines (UI-RN-41) and is read by ui-rn-emulator.cjs only.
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
    // The bounded comparison of the react-native-web leg, read from the config (on by default). The emulator
    // `tolerance` key is the emulator leg's own and is not read here.
    tolerance: (cfg) => ({ channelTolerance: cfg.channelTolerance, pixelTolerance: cfg.pixelTolerance }),
    defaultRenderer: () => require('./ui-rn-renderer.cjs'),
    RunError: BrowserError,
  });
}
