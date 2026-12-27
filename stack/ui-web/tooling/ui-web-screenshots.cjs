#!/usr/bin/env node
// ui-web-screenshots.cjs — the pixel screenshot check of the web layer: which elements a run covers
// (`select`) and whether the Designer's samples, the baselines and the components' stories agree
// (`compare`). The specification of record is the fact set UI-WEB-25..38; where this file and that
// contract differ, the contract wins. The implementation is shared with stack/ui-react-native and lives in
// stack/ui (ui-screenshots-core.cjs, where the commands and exit codes are described); this file passes the
// web layer's profile: its config, its default renderer (headless Chromium, ui-web-renderer.cjs) and the
// class of the failures of that renderer.
//
//   node ui-web-screenshots.cjs select (--target <ref> | --full) [--root <dir>]
//   node ui-web-screenshots.cjs compare --elements <file> [--screens <file>] --out <dir> [--storybook <dir>]
//                                       [--renderer <module>] [--root <dir>]
//   node ui-web-screenshots.cjs check-elements --elements <file> [--root <dir>]
//
// compare of the job also takes `--store read|write --store-dir <dir> [--trial]` (UI-WEB-642, UI-WEB-653): the default renderer is then
// wrapped by ui-web-shot-cache.cjs, which answers from the store `ui-web-shot-cache.cjs fetch` left in <dir>. The options are read and
// removed here, so the shared engine does not know about them. Without them nothing is kept or read.
//
// check-elements (UI-WEB-138) prints one OK line when every ID of the file is an element of the palette, and is exit 2 naming
// every ID that is not; the on-demand job and the MCP tool ui_screenshots_run run it before anything expensive starts.
//
// --renderer exists for the tests of the layer only (UI-WEB-41): no environment variable selects a renderer
// and the CI jobs never pass the flag.

'use strict';

const path = require('path');
const core = require('../../ui/tooling/ui-screenshots-core.cjs');
const { BrowserError } = require('../../ui/tooling/ui-browser.cjs');
const { CONFIG_REL, ConfigError, loadConfig } = require('./ui-web-config.cjs');

// The options of the store, taken out of the arguments before the engine reads them; null when the run uses none.
function storeOptions(argv) {
  const value = (name) => {
    const at = argv.indexOf(name);
    return at === -1 ? null : argv.splice(at, 2)[1];
  };
  const mode = value('--store');
  const storeDir = value('--store-dir');
  const at = argv.indexOf('--trial');
  if (at !== -1) argv.splice(at, 1);
  const out = argv[argv.indexOf('--out') + 1];
  return (mode === 'read' || mode === 'write') && storeDir !== undefined && storeDir !== null && argv.includes('--out')
    ? { store: mode, storeDir, trial: at !== -1, out: path.resolve(out) } : null;
}

if (require.main === module) {
  const kept = storeOptions(process.argv);
  core.main({
    name: 'ui-web-screenshots',
    configRel: CONFIG_REL,
    ConfigError,
    // UI-WEB-281: this job alone reads and validates the key `screenWidths`.
    loadConfig: (root) => loadConfig(root, { screenWidths: true }),
    // The bounded comparison, read from the config (on by default).
    tolerance: (cfg) => ({ channelTolerance: cfg.channelTolerance, pixelTolerance: cfg.pixelTolerance }),
    defaultRenderer: () => {
      const renderer = require('./ui-web-renderer.cjs');
      return kept === null ? renderer : require('./ui-web-shot-cache.cjs').wrap(renderer, kept);
    },
    // UI-WEB-125, UI-WEB-126: only the web layer judges the states its stories name.
    undeclaredState: true,
    // UI-WEB-275..280: only the web layer judges the rendered page of a state story by the geometry rules, with no baseline.
    geometry: require('./ui-web-geometry.cjs'),
    // UI-WEB-267..270: the web layer composes the sample of a combination of states that a story names.
    // Loaded at the first combination only: a run with no combination story never reads ui-web-embed.cjs.
    combinations: { createComposer: (root, palette) => require('./ui-web-combination.cjs').createComposer(root, palette) },
    // UI-WEB-281..289: only the web layer compares the whole page of the state stories of screens and layouts at the configured widths.
    screenBaselines: true,
    // UI-WEB-305..317: only the web layer compares the sample of a screen state with its story by structure and geometry.
    sampleDrift: require('./ui-web-sample-drift.cjs'),
    // UI-WEB-296, UI-WEB-298: only the web layer reads and judges the `shotOutset` of a state.
    shotOutset: true,
    RunError: BrowserError,
  });
}
