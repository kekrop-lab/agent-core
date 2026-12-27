// tests/lib/ui-web-a11y-store-fixture.cjs — the project the cases of the kept accessibility results share: the palette of the web fixture
// with stories that import their components (card holds btn), two screens with routes under one layout, three listed screens, a Storybook
// configuration the keys can read, and an artifact archive made of an output directory. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const fx = require('./ui-web-fixture.cjs');
const { put, tmp } = require('./ui-assert.cjs');

const HOME = 'src/features/profile/screens/home';
const ABOUT = 'src/features/profile/screens/about';
const SHELL = 'src/app/layouts/main';
const SCREENS = [{ id: 'home', path: '/home' }, { id: 'about', path: '/about/1' }, { id: 'menu', path: '/home', setup: 'tools/setup.js' }];
const STORIES = {
  'btn--default': { ds: 'DS-BTN', state: 'default', file: 'src/btn/btn.stories.tsx' },
  'btn--hover': { ds: 'DS-BTN', state: 'hover', file: 'src/btn/btn.stories.tsx' },
  'card--default': { ds: 'DS-CARD', state: 'default', file: 'src/card/card.stories.tsx' },
  // A story that stands for no state of a run.
  'card--mockup': { ds: null, state: null, file: 'src/card/card.stories.tsx' },
};
const INDEX = { v: 5, entries: Object.fromEntries(Object.entries(STORIES).map(([id, s]) => [id, { type: 'story', id, name: id, title: id, importPath: `./${s.file}` }])) };

function project({ screens = SCREENS, layer = false } = {}) {
  const root = fx.project({ layer });
  const w = (rel, text) => put(root, rel, text);
  w('src/btn/btn.stories.tsx', "// implements DS-BTN@1\nimport './btn';\nexport default {};\n");
  w('src/card/card.stories.tsx', "import './card';\nexport default {};\n");
  for (const [dir, route] of [[HOME, '/home'], [ABOUT, '/about/:id']]) {
    const name = path.posix.basename(dir);
    w(`${dir}/design/samples/default.html`, '<p></p>\n');
    w(`${dir}/design/${name}.json`, { level: 'screen', route, layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }] });
    w(`${dir}/${name}.page.tsx`, `export const ${name}Page = () => null;\n`);
  }
  w(`${SHELL}/design/samples/default.html`, '<p></p>\n');
  w(`${SHELL}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${SHELL}/design/samples/default.html` }] });
  w(`${SHELL}/shell.ts`, 'export const shell = 1;\n');
  w('index.html', '<script type="module" src="/src/main.ts"></script>\n');
  // A route file that loads each screen lazily, so a change of one screen names that screen alone (UI-AFF-42).
  w('src/main.ts', "import './app/layouts/main/shell';\nexport const routes = [\n  { path: '/home', lazy: () => import('./features/profile/screens/home/home.page') },\n  { path: '/about/:id', lazy: () => import('./features/profile/screens/about/about.page') },\n];\n");
  w('src/i18n/en.json', '{"save":"Save"}\n');
  w('tools/setup.js', 'return 1;\n');
  w('.storybook/main.js', "export default { stories: ['../src/**/*.stories.@(ts|tsx)'], framework: '@storybook/react-vite' };\n");
  w('package.json', { devDependencies: { '@storybook/react-vite': '1' }, scripts: { start: 'serve --port $APP_PORT' } });
  w('package-lock.json', '{}');
  w('.gitignore', 'node_modules/\nstorybook-static/\nui-web-a11y/\nstub.log\nelements.txt\napp.pid\n');
  w('.claude/ui-web.json', { viewport: '640x480', screens });
  put(root, 'storybook-static/index.json', INDEX);
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  return root;
}

// ---- an artifact archive of an output directory
function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    let c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const bytes = Buffer.from(data);
    const packed = zlib.deflateRawSync(bytes);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(8, 10); head.writeUInt32LE(crc32(bytes), 16); head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(bytes.length, 24); head.writeUInt16LE(nameBuf.length, 28); head.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    central.push(head, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
function filesOf(dir) {
  const out = {};
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) walk(child); else out[child] = fs.readFileSync(path.join(dir, child));
    }
  };
  walk('');
  return out;
}
const artifact = (files) => zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [`ui-web-a11y/${k}`, v])));

// A directory as `fetch` leaves it, the store of `archive` in it (null: the reason there is none).
function storeDir(archive, reason = 'no earlier run published a store') {
  const dir = tmp('ui-web-a11y-store');
  if (archive !== null) fs.writeFileSync(path.join(dir, 'a.zip'), archive);
  fs.writeFileSync(path.join(dir, 'from.json'), JSON.stringify(archive === null ? { reason } : { archive: path.join(dir, 'a.zip'), from: { pipeline: 41, where: 'the merge request' } }));
  return dir;
}

module.exports = { fx, HOME, ABOUT, SHELL, SCREENS, STORIES, INDEX, project, zip, filesOf, artifact, storeDir };
