// tests/lib/ui-rn-screen-asts.gen.cjs — regenerates tests/lib/ui-rn-screen-asts.json, the syntax trees of the sources in
// tests/lib/ui-rn-screen-corpus.cjs as the real TypeScript parser of the layer builds them (@typescript-eslint/parser),
// the markup sources read as .tsx. Same method and same reasons as tests/lib/ui-rn-lint-asts.gen.cjs: the CI test images
// have no npm packages, each tree is keyed by the hash of its source, and with the parser installed the cases re-parse
// every source and require the recorded tree to be what the parser builds now.
//
//   node tests/lib/ui-rn-screen-asts.gen.cjs <dir with node_modules holding @typescript-eslint/parser and typescript>
//
// Node core only apart from the parser.

'use strict';

const fs = require('fs');
const path = require('path');
const { CORPUS } = require('./ui-rn-screen-corpus.cjs');
const { treeOf, hashOf } = require('./ui-rn-lint-tree.cjs');

const deps = process.argv[2];
if (!deps) {
  process.stderr.write('usage: node tests/lib/ui-rn-screen-asts.gen.cjs <dir with node_modules>\n');
  process.exit(2);
}
const parser = require(require.resolve('@typescript-eslint/parser', { paths: [path.resolve(deps)] }));
const out = {};
for (const item of CORPUS) out[hashOf(item.source)] = treeOf(parser, item.source, item.style !== true);
const versionOf = (pkg) => JSON.parse(fs.readFileSync(require.resolve(pkg + '/package.json', { paths: [path.resolve(deps)] }), 'utf8')).version;
out._versions = { parser: versionOf('@typescript-eslint/parser'), typescript: versionOf('typescript') };
fs.writeFileSync(path.join(__dirname, 'ui-rn-screen-asts.json'), `${JSON.stringify(out)}\n`);
process.stdout.write(`wrote ${Object.keys(out).length - 1} trees\n`);
