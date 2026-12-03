// ui-web-config.cjs — the web layer's project config reader, shared by the other ui-web scripts
// (fact UI-WEB-3). Not a command: it is required, never run.
//
// Config file `.claude/ui-web.json`, all keys optional:
//   style      directory of the style layer (CSS the Designer owns)     default "design/style"
//   tokens     directory of the design token sources (*.json)           default "design/tokens"
//   viewport   "<width>x<height>" in whole pixels, every screenshot     default "1280x800"
//   screens    application screens the accessibility gate checks besides   default []
//              the element states (UI-WA-17): [{id, path, steps?}]; id is a lower-case slug, unique; path starts
//              with "/"; a step is {click: "<CSS selector>"} or {press: "<key>"}
//   channelTolerance  integer 0..255, the most a channel may differ in a screenshot comparison   default 8
//   pixelTolerance    number 0..1, the largest share of pixels that may differ                  default 0.001
//              (both 0 is the exact comparison, UI-WEB-28)
//   embedCleanup      repo-root-relative path of the CommonJS module whose `cleanEmbeddedMarkup` cleans an embedded copy   default null
//              in the refresh of the samples (UI-WEB-156); a framework layer ships it (UI-ANG-79), stack/ui-web names none
// No key says where the baselines lie: they are `design/baselines/<state>.png` in the folder of each entity (UI-SCB-1), and the
// key `baselines` of the old layout is refused with a message that names the migration section (UI-WEB-122).
// Paths are repo-root-relative with "/" separators. Any other key, an unreadable file or a value of
// the wrong type or shape is a ConfigError, which the scripts print as a usage error (exit 2).

'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeRel } = require('../../ui/tooling/ui-linkage.cjs');
const { MIGRATION } = require('../../ui/tooling/ui-entities.cjs');
// The file helpers are shared with stack/ui-react-native, so they live in stack/ui; re-exported here.
const { isInside, listFiles } = require('../../ui/tooling/ui-files.cjs');
const { parseScreens: parseScreensShared } = require('../../ui/tooling/ui-screens.cjs');
const { toleranceKeyError } = require('../../ui/tooling/ui-png.cjs');

const CONFIG_REL = '.claude/ui-web.json';
const PATH_KEYS = ['style', 'tokens'];
// A path as well, but with no default: the key is absent unless the project sets it (UI-WEB-156).
const OPTIONAL_PATH_KEYS = ['embedCleanup'];
// The key of the old layout (UI-WEB-122): the baselines lie in the entities now (UI-SCB-1), so no key says where.
const OLD_LAYOUT_KEYS = ['baselines'];
const TOLERANCE_KEYS = ['channelTolerance', 'pixelTolerance'];
const VIEWPORT_RE = /^([1-9][0-9]*)x([1-9][0-9]*)$/;

class ConfigError extends Error {}

function parseViewport(value, what) {
  const m = typeof value === 'string' ? VIEWPORT_RE.exec(value) : null;
  if (m === null) throw new ConfigError(`${what} must be "<width>x<height>" in whole pixels, got ${JSON.stringify(value)}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

// UI-WA-17: the `screens` value is read by the reader shared with stack/ui-react-native (stack/ui).
const parseScreens = (value, root) => parseScreensShared(value, ConfigError, root);

function loadConfig(root) {
  const cfg = { style: 'design/style', tokens: 'design/tokens', viewport: { width: 1280, height: 800 }, screens: [], channelTolerance: 8, pixelTolerance: 0.001, embedCleanup: null };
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
    if (PATH_KEYS.includes(key) || OPTIONAL_PATH_KEYS.includes(key)) {
      const r = normalizeRel(raw[key]);
      if (r.error) throw new ConfigError(`config: key "${key}" ${r.error}, got ${JSON.stringify(raw[key])}`);
      cfg[key] = r.path;
    } else if (key === 'viewport') {
      cfg.viewport = parseViewport(raw.viewport, 'config: key "viewport"');
    } else if (TOLERANCE_KEYS.includes(key)) {
      const complaint = toleranceKeyError(key, raw[key]);
      if (complaint !== null) throw new ConfigError(complaint);
      cfg[key] = raw[key];
    } else if (key === 'screens') {
      cfg.screens = parseScreens(raw.screens, root);
    } else if (OLD_LAYOUT_KEYS.includes(key)) {
      throw new ConfigError(`config: unknown key "${key}" in ${CONFIG_REL}: it belongs to the old layout and is not read any more; remove it and migrate as described in ${MIGRATION}`);
    } else {
      throw new ConfigError(`config: unknown key "${key}" in ${CONFIG_REL} (known: ${[...PATH_KEYS, 'viewport', 'screens', ...TOLERANCE_KEYS, ...OPTIONAL_PATH_KEYS].join(', ')})`);
    }
  }
  return cfg;
}

module.exports = { CONFIG_REL, ConfigError, loadConfig, parseViewport, parseScreens, isInside, listFiles };
