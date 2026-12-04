// tests/lib/ui-config-board-widths-cases.cjs — the cases of the key `boardWidths` in the project config of the two UI layers
// (facts UI-WEB-3, UI-RN-3, UI-WEB-217, UI-RN-73; UI-BRD-77, UI-BRD-36): the board reads and validates the key, every other
// reader of `.claude/ui-web.json` / `.claude/ui-react-native.json` accepts it and ignores its value, and any other unknown key
// (`bogus`, the removed `embedCleanup`) stays a usage error. Run from tests/ui-rn-config.test.sh. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const WEB = path.join(repo, 'stack', 'ui-web', 'tooling');
const RN = path.join(repo, 'stack', 'ui-react-native', 'tooling');
const web = require(path.join(WEB, 'ui-web-config.cjs'));
const rn = require(path.join(RN, 'ui-rn-config.cjs'));

const LAYERS = [
  { fact: 'UI-WEB-3', name: 'web', mod: web, dir: WEB, scripts: [['ui-web-embed.cjs', ['check']], ['ui-web-screenshots.cjs', ['select', '--full'], false]] },
  { fact: 'UI-RN-3', name: 'react-native', mod: rn, dir: RN, scripts: [['ui-rn-screenshots.cjs', ['select', '--full'], false], ['ui-rn-lint.cjs', ['globs']]] },
];
const rootWith = (layer, conf) => {
  const root = tmp('ui-board-widths');
  put(root, layer.mod.CONFIG_REL, conf);
  return root;
};

for (const layer of LAYERS) {
  const { fact, name, mod } = layer;
  // Accepted, and the value is ignored: the loaded config is that of an empty file, whatever the value is
  const empty = JSON.stringify(mod.loadConfig(rootWith(layer, {})));
  for (const value of [[390, 1280], 'not a list', null, []]) {
    let error = null;
    let cfg = null;
    try { cfg = mod.loadConfig(rootWith(layer, { boardWidths: value })); } catch (e) { error = e; }
    check(`${fact} ${name}: boardWidths ${JSON.stringify(value)} is accepted by the loader`, error === null, error && error.message);
    eq(`${fact} ${name}: boardWidths ${JSON.stringify(value)} is ignored, the config is the defaults`, empty, JSON.stringify(cfg));
  }
  let beside = null;
  try { beside = mod.loadConfig(rootWith(layer, { boardWidths: [390], tokens: 'x/tokens' })); } catch (e) { beside = { tokens: e.message }; }
  eq(`${fact} ${name}: a key beside boardWidths is still read`, 'x/tokens', beside.tokens);

  // Any other unknown key stays a config error that names the key
  for (const [label, conf, key] of [['bogus', { bogus: 1 }, 'bogus'], ['the removed embedCleanup', { embedCleanup: 'x' }, 'embedCleanup'], ['bogus beside boardWidths', { boardWidths: [390], bogus: 1 }, 'bogus']]) {
    let error = null;
    try { mod.loadConfig(rootWith(layer, conf)); } catch (e) { error = e; }
    check(`${fact} ${name}: ${label} is a config error`, error instanceof mod.ConfigError, error && error.message);
    check(`${fact} ${name}: ${label}: the message names the key ${key}`, error !== null && error.message.includes(`unknown key "${key}"`), error && error.message);
  }

  // Through the consumers of the file: none of them ends in the usage error of an unknown key
  for (const [script, args, exitsZero = true] of layer.scripts) {
    const ok = run(path.join(layer.dir, script), ['--root', rootWith(layer, { boardWidths: [390, 1280] })].concat(args));
    check(`${fact} ${name}: ${script} ${args[0]} loads a config with boardWidths`, !ok.stderr.includes('unknown key'), ok.stderr);
    if (exitsZero) eq(`${fact} ${name}: ${script} ${args[0]} with boardWidths exits 0`, 0, ok.status);
    const bad = run(path.join(layer.dir, script), ['--root', rootWith(layer, { bogus: 1 })].concat(args));
    eq(`${fact} ${name}: ${script} ${args[0]} with an unknown key is a usage error (exit)`, 2, bad.status);
  }
}

// The accessibility gates take the very loader of their layer: a scan on a config with boardWidths gets past the config
for (const [layer, script] of [[LAYERS[0], 'ui-web-a11y.cjs'], [LAYERS[1], 'ui-rn-a11y.cjs']]) {
  const r = run(path.join(layer.dir, script), ['scan', '--elements', 'none.json', '--out', 'out', '--root', rootWith(layer, { boardWidths: [390, 1280] })]);
  check(`${layer.fact} ${layer.name}: ${script} scan loads a config with boardWidths`, !r.stderr.includes('unknown key'), r.stderr);
}

finish('the key boardWidths is accepted and ignored by the config loaders of the web and react-native layers, any other unknown key is still exit 2');
