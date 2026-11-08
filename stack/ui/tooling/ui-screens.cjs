// ui-screens.cjs — the reader of the `screens` config key of the accessibility gate, shared by the config readers of
// stack/ui-web (UI-WA-17) and stack/ui-react-native (UI-RNA-15), which pass their own ConfigError class so that a bad
// value is the usage error (exit 2) of the script that read it. Not a command: it is required.
//
// `screens` is an array of {id, path, steps?}: id is a lower-case slug, unique; path starts with "/"; a step is
// {click: "<CSS selector>"} or {press: "<key>"}.

'use strict';

const SCREEN_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SCREEN_KEYS = ['id', 'path', 'steps'];

// Validates the `screens` value and returns it as {id, path, steps: [{click}|{press}]} entries.
function parseScreens(value, ConfigError) {
  const what = 'config: key "screens"';
  if (!Array.isArray(value)) throw new ConfigError(`${what} must be an array, got ${JSON.stringify(value)}`);
  const seen = new Set();
  return value.map((entry, n) => {
    const at = `${what} entry ${n + 1}`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw new ConfigError(`${at} must be an object`);
    for (const key of Object.keys(entry)) {
      if (!SCREEN_KEYS.includes(key)) throw new ConfigError(`${at}: unknown key "${key}" (known: ${SCREEN_KEYS.join(', ')})`);
    }
    if (typeof entry.id !== 'string' || !SCREEN_ID_RE.test(entry.id)) throw new ConfigError(`${at}: key "id" must match ${SCREEN_ID_RE}, got ${JSON.stringify(entry.id)}`);
    if (seen.has(entry.id)) throw new ConfigError(`${at}: key "id" ${JSON.stringify(entry.id)} is a duplicate`);
    seen.add(entry.id);
    if (typeof entry.path !== 'string' || !entry.path.startsWith('/')) throw new ConfigError(`${at}: key "path" must be a string starting with "/", got ${JSON.stringify(entry.path)}`);
    let steps = [];
    if ('steps' in entry) {
      if (!Array.isArray(entry.steps)) throw new ConfigError(`${at}: key "steps" must be an array`);
      steps = entry.steps.map((step, i) => {
        const keys = step !== null && typeof step === 'object' && !Array.isArray(step) ? Object.keys(step) : [];
        const kind = keys.length === 1 ? keys[0] : null;
        if ((kind !== 'click' && kind !== 'press') || typeof step[kind] !== 'string' || step[kind] === '') {
          throw new ConfigError(`${at}: key "steps" item ${i + 1} must be {"click": "<CSS selector>"} or {"press": "<key>"}, got ${JSON.stringify(step)}`);
        }
        return { [kind]: step[kind] };
      });
    }
    return { id: entry.id, path: entry.path, steps };
  });
}

module.exports = { parseScreens };
