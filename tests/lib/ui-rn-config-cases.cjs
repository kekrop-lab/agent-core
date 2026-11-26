// tests/lib/ui-rn-config-cases.cjs — the cases of tests/ui-rn-config.test.sh (facts UI-RN-3, UI-RN-56): the project config
// `.claude/ui-react-native.json` of stack/ui-react-native is defaulted and strict. The reader is judged directly and
// through the scripts that print its errors as a usage error (exit 2, one message naming the key). Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-react-native', 'tooling');
const { loadConfig, ConfigError, CONFIG_REL } = require(path.join(TOOLING, 'ui-rn-config.cjs'));

eq('UI-RN-3 the config file is .claude/ui-react-native.json', '.claude/ui-react-native.json', CONFIG_REL);

const DEFAULTS = { style: 'design/style', tokens: 'design/tokens', baselines: 'design/screenshots', viewport: { width: 390, height: 844 }, screens: [], screenDirs: ['src/screens'], channelTolerance: 8, pixelTolerance: 0.001 };
const withConfig = (conf) => {
  const root = tmp('ui-rn-config');
  if (conf !== undefined) put(root, CONFIG_REL, conf);
  return root;
};

eq('UI-RN-3 UI-RN-56 an absent file means all defaults: style, tokens, baselines, viewport 390x844, screenDirs src/screens, channelTolerance 8, pixelTolerance 0.001', JSON.stringify(DEFAULTS), JSON.stringify(loadConfig(withConfig())));
eq('UI-RN-3 an empty object means all defaults', JSON.stringify(DEFAULTS), JSON.stringify(loadConfig(withConfig({}))));
{
  const cfg = loadConfig(withConfig({ style: 'app/styles/', tokens: './app/tokens', baselines: 'shots', viewport: '360x640', screens: [{ id: 'home', path: '/' }] }));
  eq('UI-RN-3 the keys are read; paths are normalized to repo-root-relative with /', JSON.stringify({ style: 'app/styles', tokens: 'app/tokens', baselines: 'shots', viewport: { width: 360, height: 640 }, screens: [{ id: 'home', path: '/', steps: [] }] }), JSON.stringify({ style: cfg.style, tokens: cfg.tokens, baselines: cfg.baselines, viewport: cfg.viewport, screens: cfg.screens }));
  eq('UI-RN-3 a key left out keeps its default', 'design/style', loadConfig(withConfig({ tokens: 'x' })).style);
  eq('UI-RN-56 screenDirs is read as a list of repo-root-relative directories, normalized and without duplicates', JSON.stringify(['app/screens', 'app/flows']), JSON.stringify(loadConfig(withConfig({ screenDirs: ['app/screens/', './app/flows', 'app/screens'] })).screenDirs));
  eq('UI-RN-56 an empty screenDirs is valid: no screen directory', '[]', JSON.stringify(loadConfig(withConfig({ screenDirs: [] })).screenDirs));
  eq('UI-RN-56 a screenDirs directory that does not exist is not an error', JSON.stringify(['no/such/dir']), JSON.stringify(loadConfig(withConfig({ screenDirs: ['no/such/dir'] })).screenDirs));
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
  ['baselines outside the repository', { baselines: '../shots' }, 'baselines'],
  ['baselines absolute', { baselines: '/shots' }, 'baselines'],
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
  ['screenDirs not an array', { screenDirs: 'src/screens' }, 'screenDirs'],
  ['screenDirs an object', { screenDirs: { a: 'b' } }, 'screenDirs'],
  ['a screenDirs entry that is not a string', { screenDirs: ['src', 3] }, 'screenDirs'],
  ['a screenDirs entry with a backslash', { screenDirs: ['src\\screens'] }, 'screenDirs'],
  ['a screenDirs entry outside the repository', { screenDirs: ['../screens'] }, 'screenDirs'],
  ['an empty screenDirs entry', { screenDirs: [''] }, 'screenDirs'],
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
  for (const [label, conf, key] of [BAD[0], BAD[13], BAD[10]]) {
    const root = withConfig(conf);
    const r = run(path.join(TOOLING, script), ['--root', root].concat(args));
    eq(`UI-RN-3 ${script} ${args[0]}: ${label} is a usage error (exit)`, 2, r.status);
    check(`UI-RN-3 ${script} ${args[0]}: ${label} prints one message naming the key`, r.stderr.includes(`"${key}"`) && r.stderr.trim().split('\n').length === 1, r.stderr);
  }
}

finish('the React Native config is defaulted (seven optional keys), strict about unknown keys and wrong types or shapes, and every script prints a bad config as a usage error (exit 2) naming the key');
