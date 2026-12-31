// ui-rn-config.cjs — the React Native layer's project config reader, shared by the other ui-rn scripts
// (facts UI-RN-3, UI-RN-66). Not a command: it is required, never run.
//
// Config file `.claude/ui-react-native.json`, all keys optional:
//   style      directory of the global style files: the generated tokens.ts and any style
//              file common to the whole application                            default "design/style"
//   tokens     directory of the design token sources (*.json)                 default "design/tokens"
//   viewport   "<width>x<height>" in whole points, every screenshot           default "390x844"
//   channelTolerance  integer 0..255, the most a channel may differ in a react-native-web screenshot
//              comparison                                                      default 8
//   pixelTolerance    number 0..1, the largest share of pixels that may differ  default 0.001
//              (both 0 compares exactly)
//   screens    application screens of the react-native-web build that the
//              accessibility gate checks besides the element states (UI-RNA-15):
//              [{id, path, steps?}]; id is a lower-case slug, unique; path starts
//              with "/"; a step is {click: "<CSS selector>"} or {press: "<key>"}   default []
//   boardWidths  list of widths of the board's width switch; read and validated by ui-board.cjs only (UI-BRD-77), accepted and ignored here
//   storybookSourceMaps  boolean: false leaves the source maps out of the Storybook build the board jobs store (UI-RN-79); default true.
//              Every reader checks the type and takes no other meaning from it (ui-source-maps.cjs)
// No key says where the entities, their style files, samples, baselines or screen components lie: all of them are
// found through the entities (ui-entities.cjs, UI-RN-66). The keys `baselines` and `screenDirs` of the old layout are
// refused with a message that names the migration section. Paths are relative to the application root, with "/" separators. Any
// other key, an unreadable file or a value of the wrong type or shape is a ConfigError, which the scripts print as a
// usage error (exit 2).

'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeRel, loadConfig: linkageConfig } = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { discover, MIGRATION } = require('../../ui/tooling/ui-entities.cjs');
const { parseScreens } = require('../../ui/tooling/ui-screens.cjs');
const { toleranceKeyError } = require('../../ui/tooling/ui-png.cjs');
const { SWITCH_KEY, switchError } = require('../../ui/tooling/ui-source-maps.cjs');

const CONFIG_REL = '.claude/ui-react-native.json';
const PATH_KEYS = ['style', 'tokens'];
const TOLERANCE_KEYS = ['channelTolerance', 'pixelTolerance'];
// Not read here: the board validates its shape (UI-BRD-77, UI-BRD-36); this reader only must not call it unknown.
const BOARD_KEYS = ['boardWidths'];
const KNOWN_KEYS = [...PATH_KEYS, 'viewport', 'screens', ...TOLERANCE_KEYS, ...BOARD_KEYS, SWITCH_KEY];
// The keys of the old layout (UI-RN-66): the entities say where these things lie now, so a project that still has
// one is not migrated.
const OLD_LAYOUT_KEYS = ['baselines', 'screenDirs'];
const VIEWPORT_RE = /^([1-9][0-9]*)x([1-9][0-9]*)$/;

class ConfigError extends Error {}

function parseViewport(value, what) {
  const m = typeof value === 'string' ? VIEWPORT_RE.exec(value) : null;
  if (m === null) throw new ConfigError(`${what} must be "<width>x<height>" in whole points, got ${JSON.stringify(value)}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

function loadConfig(root) {
  const cfg = {
    style: 'design/style', tokens: 'design/tokens',
    viewport: { width: 390, height: 844 }, screens: [], channelTolerance: 8, pixelTolerance: 0.001,
  };
  const file = uiRoot.configFile(root, CONFIG_REL);
  if (!fs.existsSync(file)) return cfg;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new ConfigError(`config: ${CONFIG_REL} is unreadable: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError(`config: ${CONFIG_REL} must be a JSON object`);
  }
  for (const key of Object.keys(raw)) {
    if (PATH_KEYS.includes(key)) {
      const r = normalizeRel(raw[key]);
      if (r.error) throw new ConfigError(`config: key "${key}" ${r.error}, got ${JSON.stringify(raw[key])}`);
      uiRoot.checkConfiguredPath(root, CONFIG_REL, key, r.path);
      cfg[key] = r.path;
    } else if (key === 'viewport') {
      cfg.viewport = parseViewport(raw.viewport, 'config: key "viewport"');
    } else if (TOLERANCE_KEYS.includes(key)) {
      const complaint = toleranceKeyError(key, raw[key]);
      if (complaint !== null) throw new ConfigError(complaint);
      cfg[key] = raw[key];
    } else if (key === 'screens') {
      cfg.screens = parseScreens(raw.screens, ConfigError, root, CONFIG_REL);
    } else if (BOARD_KEYS.includes(key)) {
      // Read and validated by ui-board.cjs only (UI-BRD-77): every other reader accepts the key and ignores its value.
    } else if (key === SWITCH_KEY) {
      const complaint = switchError(CONFIG_REL, raw[key]);
      if (complaint !== null) throw new ConfigError(complaint);
    } else if (OLD_LAYOUT_KEYS.includes(key)) {
      throw new ConfigError(`config: unknown key "${key}" in ${CONFIG_REL}: it belongs to the old layout and is not read any more; remove it and migrate as described in ${MIGRATION}`);
    } else {
      throw new ConfigError(`config: unknown key "${key}" in ${CONFIG_REL} (known: ${KNOWN_KEYS.join(', ')})`);
    }
  }
  return cfg;
}

const STYLE_SUFFIXES = ['styles.ts', 'styles.ios.ts', 'styles.android.ts'];
const styleGlobsIn = (dirs) => dirs.flatMap((d) => STYLE_SUFFIXES.map((s) => (d === '.' ? `**/*.${s}` : `${d}/**/*.${s}`)));

// The globs of the style files the lint covers (UI-RN-10): the three kinds of style file under the `style`
// directory, under every `components` directory of the linkage config and in the `design/` subfolder of every entity
// that ui-entities.cjs finds, whichever directories `components` lists, relative to the root.
function styleGlobs(root) {
  const entityDirs = discover(root).entries.map((e) => `${e.path}/design`);
  return [...new Set(styleGlobsIn([loadConfig(root).style, ...linkageConfig(root).components, ...entityDirs]))];
}

// The folders of the screen and layout entities (UI-RN-56), sorted as discover returns them. No such entity gives none.
function screenFolders(root) {
  return discover(root).entries.filter((e) => e.level === 'screen' || e.level === 'layout').map((e) => e.path);
}

// The globs of the screen components (UI-RN-56): the .tsx and .jsx files at any depth of the folder of a screen or
// layout entity, relative to the root, and the globs of the files that are not screens even there: stories, tests,
// specs and the `design/` subfolder of the entity.
const SCREEN_EXTENSIONS = ['tsx', 'jsx'];
const NOT_SCREEN_GLOBS = ['**/*.stories.*', '**/*.test.*', '**/*.spec.*'];
function screenGlobs(root) {
  const folders = screenFolders(root);
  return {
    files: folders.flatMap((d) => SCREEN_EXTENSIONS.map((x) => `${d}/**/*.${x}`)),
    ignores: [...NOT_SCREEN_GLOBS, ...folders.map((d) => `${d}/design/**`)],
  };
}

// The globs of the stylesheets that hold layout only (UI-RN-59): the three kinds of style file in the `design/`
// subfolder of every block, screen and layout entity that ui-entities.cjs finds. The style file of a base element
// paints and is not among them (UI-RN-63). No such entity gives no glob.
function layoutStyleGlobs(root) {
  const dirs = discover(root).entries.filter((e) => e.level === 'block' || e.level === 'screen' || e.level === 'layout').map((e) => `${e.path}/design`);
  return styleGlobsIn(dirs);
}

module.exports = { CONFIG_REL, ConfigError, loadConfig, parseViewport, styleGlobs, screenFolders, screenGlobs, layoutStyleGlobs };
