// tests/lib/ui-rn-config-cases.cjs — the cases of tests/ui-rn-config.test.sh (fact UI-RN-3): the project config
// `.claude/ui-react-native.json` of stack/ui-react-native is defaulted and strict. The reader is judged directly and
// through the scripts that print its errors as a usage error (exit 2, one message naming the key). Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-react-native', 'tooling');
const { loadConfig, ConfigError, CONFIG_REL } = require(path.join(TOOLING, 'ui-rn-config.cjs'));

eq('UI-RN-3 the config file is .claude/ui-react-native.json', '.claude/ui-react-native.json', CONFIG_REL);

const DEFAULTS = { style: 'design/style', tokens: 'design/tokens', baselines: 'design/screenshots', e2e: 'e2e', viewport: { width: 390, height: 844 }, tolerance: 0.02, screens: [], channelTolerance: 8, pixelTolerance: 0.001 };
const withConfig = (conf) => {
  const root = tmp('ui-rn-config');
  if (conf !== undefined) put(root, CONFIG_REL, conf);
  return root;
};

eq('UI-RN-3 an absent file means all defaults: style, tokens, baselines, viewport 390x844, e2e, tolerance 0.02, channelTolerance 8, pixelTolerance 0.001', JSON.stringify(DEFAULTS), JSON.stringify(loadConfig(withConfig())));
eq('UI-RN-3 an empty object means all defaults', JSON.stringify(DEFAULTS), JSON.stringify(loadConfig(withConfig({}))));
{
  const cfg = loadConfig(withConfig({ style: 'app/styles/', tokens: './app/tokens', baselines: 'shots', viewport: '360x640', e2e: 'flows', tolerance: 0.05, screens: [{ id: 'home', path: '/' }] }));
  eq('UI-RN-3 all seven earlier keys are read; paths are normalized to repo-root-relative with /', JSON.stringify({ style: 'app/styles', tokens: 'app/tokens', baselines: 'shots', e2e: 'flows', viewport: { width: 360, height: 640 }, tolerance: 0.05, screens: [{ id: 'home', path: '/', steps: [] }] }), JSON.stringify({ style: cfg.style, tokens: cfg.tokens, baselines: cfg.baselines, e2e: cfg.e2e, viewport: cfg.viewport, tolerance: cfg.tolerance, screens: cfg.screens }));
  eq('UI-RN-3 a key left out keeps its default', 'design/style', loadConfig(withConfig({ tolerance: 0.5 })).style);
  eq('UI-RN-3 tolerance 0 is a number from 0 to 1', 0, loadConfig(withConfig({ tolerance: 0 })).tolerance);
  eq('UI-RN-3 tolerance 1 is a number from 0 to 1', 1, loadConfig(withConfig({ tolerance: 1 })).tolerance);
  const t = loadConfig(withConfig({ channelTolerance: 255, pixelTolerance: 1 }));
  eq('UI-RN-3 channelTolerance 255 and pixelTolerance 1 are read', '255 1', `${t.channelTolerance} ${t.pixelTolerance}`);
  const z = loadConfig(withConfig({ channelTolerance: 0, pixelTolerance: 0 }));
  eq('UI-RN-3 channelTolerance 0 and pixelTolerance 0 are read', '0 0', `${z.channelTolerance} ${z.pixelTolerance}`);
  eq('UI-RN-3 the emulator tolerance leaves the two bounds at their defaults', '8 0.001', (() => { const c = loadConfig(withConfig({ tolerance: 0.5 })); return `${c.channelTolerance} ${c.pixelTolerance}`; })());
}

const BAD = [
  ['an unknown key', { styles: 'x' }, 'styles'],
  ['an unknown key beside valid ones', { style: 'a', colour: 'red' }, 'colour'],
  ['style not a string', { style: 3 }, 'style'],
  ['style empty', { style: '' }, 'style'],
  ['tokens with a backslash', { tokens: 'a\\b' }, 'tokens'],
  ['baselines outside the repository', { baselines: '../shots' }, 'baselines'],
  ['baselines absolute', { baselines: '/shots' }, 'baselines'],
  ['e2e an array', { e2e: ['e2e'] }, 'e2e'],
  ['viewport not a string', { viewport: 390 }, 'viewport'],
  ['viewport an object', { viewport: { width: 390, height: 844 } }, 'viewport'],
  ['viewport without the separator', { viewport: '390,844' }, 'viewport'],
  ['viewport with a zero side', { viewport: '0x844' }, 'viewport'],
  ['viewport with a fraction', { viewport: '390.5x844' }, 'viewport'],
  ['viewport with a unit', { viewport: '390pxx844px' }, 'viewport'],
  ['tolerance a string', { tolerance: '0.02' }, 'tolerance'],
  ['tolerance above 1', { tolerance: 1.5 }, 'tolerance'],
  ['tolerance negative', { tolerance: -0.1 }, 'tolerance'],
  ['tolerance null', { tolerance: null }, 'tolerance'],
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
for (const [script, args] of [['ui-rn-tokens.cjs', ['build']], ['ui-rn-tokens.cjs', ['check']], ['ui-rn-lint.cjs', ['globs']], ['ui-rn-screenshots.cjs', ['select', '--full']], ['ui-rn-emulator.cjs', ['viewport']]]) {
  for (const [label, conf, key] of [BAD[0], BAD[14], BAD[11]]) {
    const root = withConfig(conf);
    const r = run(path.join(TOOLING, script), ['--root', root].concat(args));
    eq(`UI-RN-3 ${script} ${args[0]}: ${label} is a usage error (exit)`, 2, r.status);
    check(`UI-RN-3 ${script} ${args[0]}: ${label} prints one message naming the key`, r.stderr.includes(`"${key}"`) && r.stderr.trim().split('\n').length === 1, r.stderr);
  }
}

finish('the React Native config is defaulted (nine optional keys), strict about unknown keys and wrong types or shapes, and every script prints a bad config as a usage error (exit 2) naming the key');
