// Cases of tests/ui-web-shot-key.test.sh: the import-only files of Sass (`x.import.scss`), which `@import` loads in place of the normal
// file of the same name (stack/ui-web/tooling/ui-web-shot-key.cjs, UI-WEB-632). Each case builds a project in a scratch git repository,
// takes the key of a story, changes one file and takes it again.

'use strict';

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { reached } = require('./case-guard.cjs');

const { createKeyer } = require('../../stack/ui-web/tooling/ui-web-shot-key.cjs');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-key-import-only-'));
process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));

const failures = [];
let count = 0;
function check(name, fn) {
  count++;
  try { fn(); } catch (e) { failures.push(`FAIL [${name}] ${e.stack.split('\n').slice(0, 4).join('\n')}`); }
}

function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const DIR = 'src/card';
const STORY = `${DIR}/card.stories.tsx`;
const BASE = {
  'package.json': JSON.stringify({ name: 'app', devDependencies: { '@storybook/react-vite': '1', vite: '1' } }),
  'package-lock.json': '{"lockfileVersion": 3}',
  '.storybook/main.ts': "export default { stories: ['../src/**/*.stories.tsx'], framework: { name: '@storybook/react-vite', options: {} } };\n",
  [STORY]: "import './card.scss';\n",
};

let projects = 0;
function project(files) {
  const root = path.join(scratch, `p${++projects}`);
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, text] of Object.entries({ ...BASE, ...files })) write(root, rel, text);
  cp.execFileSync('git', ['-C', root, 'init', '-q']);
  return root;
}
const VERSIONS = { node: '22', platform: 'linux', arch: 'x64', playwright: '1', browser: '1' };
const take = (root) => createKeyer({ root, env: {}, versions: VERSIONS }).story(STORY, { storyId: 's' });

// The story imports card.scss, which holds `scss`; `files` lie beside it. `changed` is written anew: the key must move, or stay.
function row(name, scss, files, changed, moves = true) {
  check(`UI-WEB-632 ${name}`, () => {
    const root = project({ [`${DIR}/card.scss`]: scss, ...files });
    const before = take(root);
    assert.strictEqual(before.whole, null, 'the key is not narrow');
    write(root, changed, '$c: green;\n');
    const after = take(root);
    assert.strictEqual(after.whole, null, 'the key is not narrow');
    if (moves) assert.notStrictEqual(after.key, before.key, `${changed} changed and the key stayed`);
    else assert.strictEqual(after.key, before.key, `${changed} is not loaded and the key moved`);
  });
}

const IMPORT = "@import 'theme';\n.card { color: $c; }\n";
const NORMAL = { [`${DIR}/_theme.scss`]: '$c: red;\n' };
for (const [form, file] of [
  ['partial', `${DIR}/_theme.import.scss`],
  ['plain', `${DIR}/theme.import.scss`],
  ['index partial', `${DIR}/theme/_index.import.scss`],
  ['index plain', `${DIR}/theme/index.import.scss`],
  ['.sass partial', `${DIR}/_theme.import.sass`],
  ['.sass plain', `${DIR}/theme.import.sass`],
  ['.sass index', `${DIR}/theme/_index.import.sass`],
  ['.css', `${DIR}/_theme.import.css`],
]) {
  row(`the ${form} import-only file changes`, IMPORT, { ...NORMAL, [file]: '$c: blue;\n' }, file);
  row(`the ${form} import-only file is added`, IMPORT, NORMAL, file);
}
row('an import-only file with no normal file beside it', IMPORT, { [`${DIR}/_theme.import.scss`]: '$c: blue;\n' }, `${DIR}/_theme.import.scss`);
row('a reference that writes the extension', "@import 'theme.scss';\n", { ...NORMAL, [`${DIR}/_theme.import.scss`]: '$c: blue;\n' }, `${DIR}/_theme.import.scss`);
row('a reference from the application root, as from a load path', "@import 'src/shared/theme';\n",
  { 'src/shared/_theme.scss': '$c: red;\n', 'src/shared/_theme.import.scss': '$c: blue;\n' }, 'src/shared/_theme.import.scss');
row('an address from the root that writes the extension', "@import '/src/shared/theme.scss';\n",
  { 'src/shared/theme.scss': '$c: red;\n', 'src/shared/theme.import.scss': '$c: blue;\n' }, 'src/shared/theme.import.scss');
row('an import-only file that no reference names stays out', IMPORT,
  { ...NORMAL, [`${DIR}/_other.import.scss`]: '$c: blue;\n' }, `${DIR}/_other.import.scss`, false);

if (failures.length > 0) {
  console.error(failures.join('\n'));
  console.error(`ui-web-shot-key-import-only: ${failures.length} of ${count} cases failed`);
  process.exit(1);
}
reached();
console.log(`OK: ui-web-shot-key-import-only — ${count} cases: every form of an import-only file of Sass, changed and added`);
