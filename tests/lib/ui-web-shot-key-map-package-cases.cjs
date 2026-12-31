// Cases of tests/ui-web-shot-key.test.sh: a `browser` or `alias` map of a manifest whose target is the name of a package, not a file,
// and a package of the repository with the name of a built-in
// (stack/ui-web/tooling/ui-web-shot-key.cjs, UI-WEB-636, UI-WEB-638, UI-WEB-678). Each case builds a project in a scratch git
// repository, takes the key of a story, changes one file and takes it again.

'use strict';

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { reached } = require('./case-guard.cjs');

const { createKeyer } = require('../../stack/ui-web/tooling/ui-web-shot-key.cjs');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-key-map-package-'));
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

const json = (v) => JSON.stringify(v);
const PACKAGES = 'src/widgets/packages';
const STORY = 'src/widgets/card.stories.tsx';
const BASE = {
  'package.json': json({ name: 'app', dependencies: { react: '1.0.0' }, devDependencies: { '@storybook/react-vite': '1', vite: '1' } }),
  'package-lock.json': '{"lockfileVersion": 3}',
  '.storybook/main.ts': "export default { stories: ['../src/**/*.stories.tsx'], framework: { name: '@storybook/react-vite', options: {} } };\n",
  [STORY]: "import 'a';\n",
  'src/widgets/unused.ts': 'export {};\n',
};

// A package of the repository in `dir` under PACKAGES: its manifest and its files.
const pkg = (dir, manifest, files = { 'index.js': '' }) => ({
  [`${PACKAGES}/${dir}/package.json`]: json(manifest),
  ...Object.fromEntries(Object.entries(files).map(([f, text]) => [`${PACKAGES}/${dir}/${f}`, text])),
});
const a = (maps, index = "require('./util');\n") => pkg('a', { name: 'a', ...maps }, { 'index.js': index, 'util.js': '' });
const b = pkg('b', { name: 'b' });
const c = pkg('c', { name: 'c' });
const d = pkg('d', { name: 'd' });
const in_ = (name, file = 'index.js') => `${PACKAGES}/${name}/${file}`;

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

// The key is narrow, a change of each file of `held` moves it, and a change of each file of `left` does not.
function narrow(name, files, held, left = ['src/widgets/unused.ts']) {
  check(name, () => {
    const root = project(files);
    const first = take(root);
    assert.strictEqual(first.whole, null, 'the key is not narrow');
    for (const [list, moves] of [[held, true], [left, false]]) {
      for (const file of list) {
        const before = take(root).key;
        write(root, file, '// changed\n');
        assert.strictEqual(take(root).key !== before, moves, `${file} changed and the key ${moves ? 'stayed' : 'moved'}`);
      }
    }
  });
}
function whole(name, files) {
  check(name, () => assert.notStrictEqual(take(project(files)).whole, null, 'the key is not the whole tree'));
}

narrow('UI-WEB-636 UI-WEB-678 a file replaced by a package of the repository',
  { ...a({ browser: { './util.js': 'b' } }), ...b }, [in_('b')]);
narrow('UI-WEB-636 UI-WEB-678 a package replaced by a package of the repository',
  { ...a({ browser: { c: 'b' } }, "require('c');\n"), ...b, ...c }, [in_('b')]);
narrow('UI-WEB-678 the key of a map is a file with no ending, the map is `alias`',
  { ...a({ alias: { './util': 'b' } }), ...b }, [in_('b')]);
narrow('UI-WEB-678 the map of the application manifest',
  { 'package.json': json({ ...JSON.parse(BASE['package.json']), browser: { c: 'b' } }), ...a({}, "require('c');\n"), ...b, ...c }, [in_('b')]);
narrow('UI-WEB-678 a target with a subpath', { ...a({ browser: { './util.js': 'b/sub' } }), ...pkg('b', { name: 'b' }, { 'sub.js': '' }) }, [in_('b', 'sub.js')]);
narrow('UI-WEB-678 a scoped name, both ways',
  { ...a({ browser: { './util.js': '@w/b', '@w/c': '@w/d' } }, "require('./util');\nrequire('@w/c');\n"), ...pkg('b', { name: '@w/b' }), ...pkg('c', { name: '@w/c' }), ...pkg('d', { name: '@w/d' }) },
  [in_('b'), in_('d')]);
narrow('UI-WEB-678 a target whose own `browser` map names another package',
  { ...a({ browser: { './util.js': 'b' } }), ...pkg('b', { name: 'b', browser: { './index.js': 'c' } }), ...c }, [in_('b'), in_('c')]);
narrow('UI-WEB-636 a target with `exports`',
  { ...a({ browser: { './util.js': 'b' } }), ...pkg('b', { name: 'b', exports: { '.': './main.js', './*': './*.js' } }, { 'main.js': '', 'other.js': '' }) },
  [in_('b', 'main.js'), in_('b', 'other.js')]);
whole('UI-WEB-638 a target that reaches its own `imports` map',
  { ...a({ browser: { './util.js': 'b' } }), ...pkg('b', { name: 'b', imports: { '#x': 'c' } }, { 'index.js': "require('#x');\n" }), ...c });
narrow('UI-WEB-678 a chain of maps',
  { ...a({ browser: { './util.js': 'b', b: 'c', c: 'd' } }), ...b, ...c, ...d }, [in_('b'), in_('c'), in_('d')]);
narrow('UI-WEB-678 a cycle of maps',
  { ...a({ browser: { './util.js': 'b', b: 'c', c: 'b' } }), ...b, ...c, ...d }, [in_('b'), in_('c')], [in_('d')]);
narrow('UI-WEB-678 `false` puts nothing in the place', { ...a({ browser: { './util.js': false, c: false } }, "require('./util');\nrequire('c');\n"), ...b, ...c }, [in_('c')], [in_('b')]);
narrow('UI-WEB-636 a target that is a third-party package', { ...a({ browser: { './util.js': 'react' } }), ...b }, [], [in_('b')]);
narrow('UI-WEB-678 a bare target that is a file and no package stays that file',
  { ...pkg('a', { name: 'a', browser: { './util.js': 'swap.js' } }, { 'index.js': "require('./util');\n", 'util.js': '', 'swap.js': '' }) }, [in_('a', 'swap.js')]);
whole('UI-WEB-638 a target that does not exist', a({ browser: { './util.js': 'gone' } }));
whole('UI-WEB-638 a target of a replaced package that does not exist', { ...a({ browser: { c: 'gone' } }, "require('c');\n"), ...c });
narrow('UI-WEB-638 a target that does not exist in the place of a package nothing imports', a({ browser: { c: 'gone' } }), [in_('a', 'util.js')]);

// A package of the repository may have the name of a module of the runtime: a bundler loads the package.
const events = pkg('events', { name: 'events' }, { 'index.js': '', 'x.js': '' });
narrow('UI-WEB-636 a plain import of a package with the name of a built-in', { [STORY]: "import 'events';\n", ...events }, [in_('events')]);
narrow('UI-WEB-636 a subpath of a package with the name of a built-in', { [STORY]: "import 'events/x';\n", ...events }, [in_('events', 'x.js')]);
narrow('UI-WEB-636 UI-WEB-678 a map target with the name of a built-in', { ...a({ browser: { './util.js': 'events' } }), ...events }, [in_('events')]);
narrow('UI-WEB-636 `node:` names the built-in, whatever package has the name', { [STORY]: "import 'node:events';\n", ...events }, [], [in_('events')]);
narrow('UI-WEB-636 a built-in name that no package of the repository has', { [STORY]: "import 'events';\nimport 'fs/promises';\n" }, [], ['src/widgets/unused.ts']);
whole('UI-WEB-638 a built-in name declared as a package of the repository that is not there',
  { 'package.json': json({ ...JSON.parse(BASE['package.json']), dependencies: { events: 'link:./gone' } }), [STORY]: "import 'events';\n" });

if (failures.length > 0) {
  console.error(failures.join('\n'));
  console.error(`ui-web-shot-key-map-package: ${failures.length} of ${count} cases failed`);
  process.exit(1);
}
reached();
console.log(`OK: ui-web-shot-key-map-package — ${count} cases: a map target that names a package brings it in, or widens`);
