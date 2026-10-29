// tests/lib/ui-rn-lint-asts.gen.cjs — regenerates tests/lib/ui-rn-lint-asts.json, the syntax trees of the sources in
// tests/lib/ui-rn-lint-corpus.cjs as the real TypeScript parser of the layer builds them (@typescript-eslint/parser).
// The CI test images have no npm packages, so the lint cases judge the rules (stack/ui-react-native/tooling/
// ui-rn-style-rules.cjs) against these recorded trees; each is keyed by the hash of its source, so a source edited
// without regenerating fails the cases. When the parser IS installed the cases also re-parse every source and require
// the recorded tree to be what the parser builds now.
//
//   node tests/lib/ui-rn-lint-asts.gen.cjs <dir with node_modules holding @typescript-eslint/parser and typescript>
//
// The versions are those of the table in stack/ui-react-native/README.md. Node core only apart from the parser.

'use strict';

const fs = require('fs');
const path = require('path');
const { CORPUS } = require('./ui-rn-lint-corpus.cjs');
const { treeOf, hashOf } = require('./ui-rn-lint-tree.cjs');

const deps = process.argv[2];
if (!deps) {
  process.stderr.write('usage: node tests/lib/ui-rn-lint-asts.gen.cjs <dir with node_modules>\n');
  process.exit(2);
}
const parser = require(require.resolve('@typescript-eslint/parser', { paths: [path.resolve(deps)] }));
const out = {};
for (const item of CORPUS) out[hashOf(item.source)] = treeOf(parser, item.source);
// The parser versions the trees were built with; the cases hold them equal to the table of the README, so a bump of
// the table without a regeneration is a red test even where the packages are not installed.
const versionOf = (pkg) => JSON.parse(fs.readFileSync(require.resolve(pkg + '/package.json', { paths: [path.resolve(deps)] }), 'utf8')).version;
out._versions = { parser: versionOf('@typescript-eslint/parser'), typescript: versionOf('typescript') };
fs.writeFileSync(path.join(__dirname, 'ui-rn-lint-asts.json'), `${JSON.stringify(out)}\n`);
process.stdout.write(`wrote ${Object.keys(out).length - 1} trees\n`);
