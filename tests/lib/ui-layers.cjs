// tests/lib/ui-layers.cjs — a scratch `.claude/stack` for the tests that run the shared UI tooling. In the source tree
// every layer lies beside every other, and `stack/react` and `stack/ui-react-native` both claim `.tsx`, so a tool run
// from `stack/` refuses to read any template. A test runs a copy that holds only the layers it uses. Node core only.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const repo = path.resolve(__dirname, '..', '..');
const DEFAULT_LAYERS = ['ui', 'ui-web', 'ui-react-native', 'angular'];

const made = new Map();

// The path of `.claude/stack` with the given layers, copied once per process and removed when it exits. The reader of
// the project layout file lies where the copies look for it.
function stackDir(layers = DEFAULT_LAYERS) {
  const key = layers.join(',');
  if (!made.has(key)) {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-layers-'));
    process.on('exit', () => fs.rmSync(top, { recursive: true, force: true }));
    for (const name of layers) fs.cpSync(path.join(repo, 'stack', name), path.join(top, '.claude', 'stack', name), { recursive: true });
    fs.mkdirSync(path.join(top, '.claude', 'tooling'), { recursive: true });
    fs.copyFileSync(path.join(repo, 'tooling', 'project-layout.cjs'), path.join(top, '.claude', 'tooling', 'project-layout.cjs'));
    made.set(key, path.join(top, '.claude', 'stack'));
  }
  return made.get(key);
}

module.exports = { stackDir, DEFAULT_LAYERS };
