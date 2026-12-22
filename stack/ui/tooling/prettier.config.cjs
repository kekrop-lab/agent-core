// prettier.config.cjs — the shared Prettier config of the two TypeScript UI layers (stack/ui-web and
// stack/ui-react-native; facts UI-FMT-1, UI-FMT-2). One source, vendored once with stack/ui, so neither layer carries a
// copy. A project's own config at the application root is one line (in a subfolder the path gains one `../` per level):
//
//   module.exports = require('./.claude/stack/ui/tooling/prettier.config.cjs');
//
// Everything not set here is the Prettier default, so a formatting change between two Prettier versions is the
// only thing that can move the output; the layers pin the version for that reason (their README tables).
//
// It holds no override of its own and names no framework: every vendored layer may declare `prettierOverrides` in its
// `layer.json` (UI-LAY-12), a CommonJS module that exports Prettier override entries. They are collected from the
// directories lying beside `stack/ui`, found from this file's own location (never the current directory), so a
// project that only re-exports this file needs no edit when a layer adds one. A broken entry throws here (UI-LAY-14):
// Prettier then cannot load its config and formats nothing, never a run without the override.

'use strict';

const path = require('path');
const { layerFiles } = require('./ui-composition.cjs');

// `.claude/stack` in a project, `stack` in the source.
const LAYERS_DIR = path.resolve(__dirname, '..', '..');
const KEY = 'prettierOverrides';

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isGlob = (v) => typeof v === 'string' && v !== '';
const isEntry = (e) => isPlainObject(e) && isPlainObject(e.options)
  && (isGlob(e.files) || (Array.isArray(e.files) && e.files.length > 0 && e.files.every(isGlob)));

function overridesOf({ layer, rel, file }) {
  const bad = (why) => new Error(`${layer}: ${KEY} ${rel} ${why}`);
  let list;
  try { list = require(file); } catch (e) { throw bad(`cannot be loaded: ${String((e && e.message) || e).split('\n')[0]}`); }
  if (!Array.isArray(list) || !list.every(isEntry)) {
    throw bad('must export an array of entries, each with "files" (a non-empty string or array of them) and "options" (an object)');
  }
  return list;
}

module.exports = {
  printWidth: 120,
  singleQuote: true,
  // byte order of the layer name, each layer in its own order: where two entries set one option of a file, the later wins
  overrides: layerFiles(LAYERS_DIR, KEY).flatMap(overridesOf),
};
