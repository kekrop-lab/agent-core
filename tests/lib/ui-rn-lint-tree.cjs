// tests/lib/ui-rn-lint-tree.cjs — the two helpers shared by the generator of the recorded syntax trees and the lint
// cases: the hash that keys a source, and the reduction of a parser's output to the tree the rules read. Node core only.

'use strict';

const crypto = require('crypto');

const hashOf = (source) => crypto.createHash('sha256').update(source).digest('hex').slice(0, 16);

// Keeps what the rules read (node types, the structure, the start line) and drops the rest, so the recorded trees
// stay small and do not change with an editor's position data.
function prune(node) {
  if (Array.isArray(node)) return node.map(prune);
  if (node === null || typeof node !== 'object') return node;
  const out = {};
  for (const key of Object.keys(node)) {
    if (key === 'range' || key === 'tokens' || key === 'comments' || key === 'parent') continue;
    if (key === 'loc') { out.loc = { start: { line: node.loc.start.line } }; continue; }
    out[key] = prune(node[key]);
  }
  return out;
}

// {ast} for a source the parser accepts, {error} for one it rejects. `jsx` reads the source as .tsx (a screen component).
function treeOf(parser, source, jsx) {
  try {
    return { ast: prune(parser.parse(source, { loc: true, range: false, sourceType: 'module', ecmaVersion: 'latest', ...(jsx ? { ecmaFeatures: { jsx: true } } : {}) })) };
  } catch (e) {
    return { error: String(e.message).split('\n')[0], line: e.lineNumber === undefined ? null : e.lineNumber };
  }
}

module.exports = { hashOf, treeOf, prune };
