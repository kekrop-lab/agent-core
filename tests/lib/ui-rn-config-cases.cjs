// tests/lib/ui-rn-config-cases.cjs — the cases of tests/ui-rn-config.test.sh (facts UI-RN-3, UI-RN-66): the project config
// `.claude/ui-react-native.json` of stack/ui-react-native is defaulted and strict. The reader is judged directly and
// through the scripts that print its errors as a usage error (exit 2, one message naming the key). Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-react-native', 'tooling');
const { loadConfig, ConfigError, CONFIG_REL } = require(path.join(TOOLING, 'ui-rn-config.cjs'));

eq('UI-RN-3 the config file is .claude/ui-react-native.json', '.claude/ui-react-native.json', CONFIG_REL);

const DEFAULTS = { style: 'design/style', tokens: 'design/tokens', viewport: { width: 390, height: 844 }, screens: [], channelTolerance: 8, pixelTolerance: 0.001 };
const withConfig = (conf) => {
  const root = tmp('ui-rn-config');
  if (conf !== undefined) put(root, CONFIG_REL, conf);
  return root;
};

eq('UI-RN-3 an absent file means all defaults: style, tokens, viewport 390x844, screens, channelTolerance 8, pixelTolerance 0.001', JSON.stringify(DEFAULTS), JSON.stringify(loadConfig(withConfig())));
eq('UI-RN-3 UI-RN-66 the config holds six keys: no key for the baselines or the screen components', 'channelTolerance pixelTolerance screens style tokens viewport', Object.keys(loadConfig(withConfig())).sort().join(' '));
eq('UI-RN-3 an empty object means all defaults', JSON.stringify(DEFAULTS), JSON.stringify(loadConfig(withConfig({}))));
{
  const cfg = loadConfig(withConfig({ style: 'app/styles/', tokens: './app/tokens', viewport: '360x640', screens: [{ id: 'home', path: '/' }] }));
  eq('UI-RN-3 the keys are read; paths are normalized to repo-root-relative with /', JSON.stringify({ style: 'app/styles', tokens: 'app/tokens', viewport: { width: 360, height: 640 }, screens: [{ id: 'home', path: '/', steps: [] }] }), JSON.stringify({ style: cfg.style, tokens: cfg.tokens, viewport: cfg.viewport, screens: cfg.screens }));
  eq('UI-RN-3 a key left out keeps its default', 'design/style', loadConfig(withConfig({ tokens: 'x' })).style);
  const t = loadConfig(withConfig({ channelTolerance: 255, pixelTolerance: 1 }));
  eq('UI-RN-3 channelTolerance 255 and pixelTolerance 1 are read', '255 1', `${t.channelTolerance} ${t.pixelTolerance}`);
  const z = loadConfig(withConfig({ channelTolerance: 0, pixelTolerance: 0 }));
  eq('UI-RN-3 channelTolerance 0 and pixelTolerance 0 are read', '0 0', `${z.channelTolerance} ${z.pixelTolerance}`);
}

const BAD = [
  ['an unknown key', { styles: 'x' }, 'styles'],
  ['an unknown key beside valid ones', { style: 'a', colour: 'red' }, 'colour'],
  ['style not a string', { style: 3 }, 'style'],
  ['style empty', { style: '' }, 'style'],
  ['tokens with a backslash', { tokens: 'a\\b' }, 'tokens'],
  ['viewport not a string', { viewport: 390 }, 'viewport'],
  ['viewport an object', { viewport: { width: 390, height: 844 } }, 'viewport'],
  ['viewport without the separator', { viewport: '390,844' }, 'viewport'],
  ['viewport with a zero side', { viewport: '0x844' }, 'viewport'],
  ['viewport with a fraction', { viewport: '390.5x844' }, 'viewport'],
  ['viewport with a unit', { viewport: '390pxx844px' }, 'viewport'],
  ['channelTolerance above 255', { channelTolerance: 256 }, 'channelTolerance'],
  ['channelTolerance negative', { channelTolerance: -1 }, 'channelTolerance'],
  ['channelTolerance a fraction', { channelTolerance: 1.5 }, 'channelTolerance'],
  ['channelTolerance a string', { channelTolerance: '8' }, 'channelTolerance'],
  ['pixelTolerance above 1', { pixelTolerance: 1.5 }, 'pixelTolerance'],
  ['pixelTolerance negative', { pixelTolerance: -0.1 }, 'pixelTolerance'],
  ['pixelTolerance a string', { pixelTolerance: '0.1' }, 'pixelTolerance'],
  ['pixelTolerance null', { pixelTolerance: null }, 'pixelTolerance'],
  ['screens not an array', { screens: { id: 'x' } }, 'screens'],
  ['a screen with a non-slug id', { screens: [{ id: 'Home', path: '/' }] }, 'screens'],
  ['a screen path without a slash', { screens: [{ id: 'a', path: 'x' }] }, 'screens'],
  ['a duplicate screen id', { screens: [{ id: 'a', path: '/' }, { id: 'a', path: '/b' }] }, 'screens'],
  ['a screen step of another shape', { screens: [{ id: 'a', path: '/', steps: [{ fill: 'x' }] }] }, 'screens'],
  ['the removed key e2e is unknown', { e2e: 'e2e' }, 'e2e'],
  ['the removed key tolerance is unknown', { tolerance: 0.02 }, 'tolerance'],
];
for (const [label, conf, key] of BAD) {
  let error = null;
  try { loadConfig(withConfig(conf)); } catch (e) { error = e; }
  check(`UI-RN-3 ${label} is a config error`, error instanceof ConfigError, error && error.message);
  check(`UI-RN-3 ${label}: the message names the key ${key}`, error !== null && error.message.includes(`"${key}"`), error && error.message);
}
for (const [label, text] of [['an unreadable file', '{ nope'], ['a JSON array', '[]'], ['JSON null', 'null'], ['a JSON string', '"x"']]) {
  let error = null;
  try { loadConfig(withConfig(text)); } catch (e) { error = e; }
  check(`UI-RN-3 ${label} is a config error`, error instanceof ConfigError, error && error.message);
  check(`UI-RN-3 ${label}: the message names the file`, error !== null && error.message.includes('.claude/ui-react-native.json'), error && error.message);
}

// Through the scripts: exit 2 and one message naming the key
for (const [script, args] of [['ui-rn-tokens.cjs', ['build']], ['ui-rn-tokens.cjs', ['check']], ['ui-rn-lint.cjs', ['globs']], ['ui-rn-screenshots.cjs', ['select', '--full']]]) {
  for (const [label, conf, key] of ['an unknown key', 'channelTolerance above 255', 'viewport with a zero side'].map((l) => BAD.find((b) => b[0] === l))) {
    const root = withConfig(conf);
    const r = run(path.join(TOOLING, script), ['--root', root].concat(args));
    eq(`UI-RN-3 ${script} ${args[0]}: ${label} is a usage error (exit)`, 2, r.status);
    check(`UI-RN-3 ${script} ${args[0]}: ${label} prints one message naming the key`, r.stderr.includes(`"${key}"`) && r.stderr.trim().split('\n').length === 1, r.stderr);
  }
}

// UI-RN-66: no key says where the entities, the baselines or the screen components lie, and the keys of the old layout are refused
// as unknown keys whose message also names the migration section
const MIGRATION_SECTION = 'the section "Migrating from the old layout" of stack/ui/README.md';
for (const [label, conf, key] of [
  ['baselines as the old layout had it', { baselines: 'design/screenshots' }, 'baselines'],
  ['baselines with a value of the wrong type', { baselines: 3 }, 'baselines'],
  ['screenDirs as the old layout had it', { screenDirs: ['src/screens'] }, 'screenDirs'],
  ['an empty screenDirs', { screenDirs: [] }, 'screenDirs'],
  ['screenDirs of the wrong type', { screenDirs: 'src/screens' }, 'screenDirs'],
  ['an old key beside valid ones', { style: 'design/style', baselines: 'shots' }, 'baselines'],
]) {
  let error = null;
  try { loadConfig(withConfig(conf)); } catch (e) { error = e; }
  check(`UI-RN-66 ${label} is a config error`, error instanceof ConfigError, error && error.message);
  check(`UI-RN-66 ${label}: the message calls it an unknown key and names it`, error !== null && error.message.includes(`unknown key "${key}"`), error && error.message);
  check(`UI-RN-66 ${label}: the message names the migration section`, error !== null && error.message.includes(MIGRATION_SECTION), error && error.message);
  for (const [script, args] of [['ui-rn-tokens.cjs', ['build']], ['ui-rn-lint.cjs', ['globs']], ['ui-rn-screenshots.cjs', ['select', '--full']]]) {
    const r = run(path.join(TOOLING, script), ['--root', withConfig(conf)].concat(args));
    eq(`UI-RN-66 ${script} ${args[0]}: ${label} is a usage error (exit)`, 2, r.status);
    check(`UI-RN-66 ${script} ${args[0]}: ${label} prints one message with the key and the migration section`, r.stderr.includes(`"${key}"`) && r.stderr.includes(MIGRATION_SECTION) && r.stderr.trim().split('\n').length === 1, r.stderr);
  }
}

finish('the React Native config is defaulted (six optional keys), refuses the keys of the old layout naming the migration section, strict about unknown keys and wrong types or shapes, and every script prints a bad config as a usage error (exit 2) naming the key');
