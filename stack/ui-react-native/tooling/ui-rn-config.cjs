// ui-rn-config.cjs — the React Native layer's project config reader, shared by the other ui-rn scripts
// (fact UI-RN-3). Not a command: it is required, never run.
//
// Config file `.claude/ui-react-native.json`, all keys optional:
//   style      directory of the style layer (*.styles.ts the Designer owns)   default "design/style"
//   tokens     directory of the design token sources (*.json)                 default "design/tokens"
//   baselines  directory of the screenshot baselines                          default "design/screenshots"
//   viewport   "<width>x<height>" in whole points, every screenshot           default "390x844"
//   channelTolerance  integer 0..255, the most a channel may differ in a react-native-web screenshot
//              comparison                                                      default 8
//   pixelTolerance    number 0..1, the largest share of pixels that may differ  default 0.001
//              (both 0 compares exactly)
//   screens    application screens of the react-native-web build that the
//              accessibility gate checks besides the element states (UI-RNA-15):
//              [{id, path, steps?}]; id is a lower-case slug, unique; path starts
//              with "/"; a step is {click: "<CSS selector>"} or {press: "<key>"}   default []
//   screenDirs directories that hold the screen components (UI-RN-56): a .tsx/.jsx file under one
//              of them, other than *.stories.*, *.test.*, *.spec.*, is a screen        default ["src/screens"]
// Paths are repo-root-relative with "/" separators. Any other key, an unreadable file or a value of the wrong
// type or shape is a ConfigError, which the scripts print as a usage error (exit 2).

'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeRel, loadConfig: linkageConfig } = require('../../ui/tooling/ui-linkage.cjs');
const { parseScreens } = require('../../ui/tooling/ui-screens.cjs');
const { toleranceKeyError } = require('../../ui/tooling/ui-png.cjs');

const CONFIG_REL = '.claude/ui-react-native.json';
const PATH_KEYS = ['style', 'tokens', 'baselines'];
const TOLERANCE_KEYS = ['channelTolerance', 'pixelTolerance'];
const KNOWN_KEYS = [...PATH_KEYS, 'viewport', 'screens', 'screenDirs', ...TOLERANCE_KEYS];
const VIEWPORT_RE = /^([1-9][0-9]*)x([1-9][0-9]*)$/;

class ConfigError extends Error {}

function parseViewport(value, what) {
  const m = typeof value === 'string' ? VIEWPORT_RE.exec(value) : null;
  if (m === null) throw new ConfigError(`${what} must be "<width>x<height>" in whole points, got ${JSON.stringify(value)}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

function loadConfig(root) {
  const cfg = {
    style: 'design/style', tokens: 'design/tokens', baselines: 'design/screenshots',
    viewport: { width: 390, height: 844 }, screens: [], screenDirs: ['src/screens'], channelTolerance: 8, pixelTolerance: 0.001,
  };
  const file = path.join(root, CONFIG_REL);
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
      cfg[key] = r.path;
    } else if (key === 'viewport') {
      cfg.viewport = parseViewport(raw.viewport, 'config: key "viewport"');
    } else if (TOLERANCE_KEYS.includes(key)) {
      const complaint = toleranceKeyError(key, raw[key]);
      if (complaint !== null) throw new ConfigError(complaint);
      cfg[key] = raw[key];
    } else if (key === 'screenDirs') {
      if (!Array.isArray(raw.screenDirs)) throw new ConfigError('config: key "screenDirs" must be an array of directory paths');
      cfg.screenDirs = [...new Set(raw.screenDirs.map((d) => {
        const r = normalizeRel(d);
        if (r.error) throw new ConfigError(`config: key "screenDirs" entry ${JSON.stringify(d)} ${r.error}`);
        return r.path;
      }))];
    } else if (key === 'screens') {
      cfg.screens = parseScreens(raw.screens, ConfigError, root);
    } else {
      throw new ConfigError(`config: unknown key "${key}" in ${CONFIG_REL} (known: ${KNOWN_KEYS.join(', ')})`);
    }
  }
  return cfg;
}

const STYLE_SUFFIXES = ['styles.ts', 'styles.ios.ts', 'styles.android.ts'];

// The globs of the style files the lint covers (UI-RN-10): the three kinds of style file under the `style`
// directory and under every `components` directory of the linkage config, relative to the root.
function styleGlobs(root) {
  const dirs = [loadConfig(root).style, ...linkageConfig(root).components];
  return [...new Set(dirs)].flatMap((d) => STYLE_SUFFIXES.map((s) => (d === '.' ? `**/*.${s}` : `${d}/**/*.${s}`)));
}

// The globs of the screen components (UI-RN-56): the .tsx and .jsx files under each of `screenDirs`, relative to the
// root, and the globs of the files that are not screens even there.
const SCREEN_EXTENSIONS = ['tsx', 'jsx'];
const NOT_SCREEN_GLOBS = ['**/*.stories.*', '**/*.test.*', '**/*.spec.*'];
function screenGlobs(root) {
  const { screenDirs } = loadConfig(root);
  return { files: screenDirs.flatMap((d) => SCREEN_EXTENSIONS.map((x) => (d === '.' ? `**/*.${x}` : `${d}/**/*.${x}`))), ignores: NOT_SCREEN_GLOBS };
}

// The globs of the screen stylesheets (UI-RN-59): the three kinds of style file under the `screenStyles` directory of
// the linkage config.
function screenStyleGlobs(root) {
  const d = linkageConfig(root).screenStyles;
  return STYLE_SUFFIXES.map((s) => `${d}/**/*.${s}`);
}

module.exports = { CONFIG_REL, ConfigError, loadConfig, parseViewport, styleGlobs, screenGlobs, screenStyleGlobs };
