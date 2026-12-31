// The cases of tests/ui-web-shot-key.test.sh: the key of a render of the screenshot job (stack/ui-web/tooling/ui-web-shot-key.cjs).
// Every case builds a project in a scratch git repository, takes the keys, changes one thing and takes them again. A key that stays
// after a change that can reach a picture shows an old picture as good, so each input has the case "it changed, the key changed" and
// the fixtures have files whose change leaves the key.

'use strict';

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { reached } = require('./case-guard.cjs');

const { createKeyer } = require('../../stack/ui-web/tooling/ui-web-shot-key.cjs');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-key-'));
process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));

const failures = [];
let count = 0;
function check(name, fn) {
  count++;
  try { fn(); } catch (e) { failures.push(`FAIL [${name}] ${e.stack.split('\n').slice(0, 4).join('\n')}`); }
}

let projects = 0;
function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
const json = (v) => JSON.stringify(v, null, 2);
const TOOLS = { '@storybook/react-vite': '1', '@storybook/angular': '1', '@vitejs/plugin-react': '1', vite: '1', 'vite-plugin-svgr': '1' };
function project(files) {
  const root = path.join(scratch, `p${++projects}`);
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  cp.execFileSync('git', ['-C', root, 'init', '-q']);
  cp.execFileSync('git', ['-C', root, '-c', 'core.autocrlf=false', 'add', '-A']);
  return root;
}

const MAIN = `import type { StorybookConfig } from '@storybook/react-vite';
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-a11y'],
  framework: { name: '@storybook/react-vite', options: {} },
  staticDirs: ['../assets'],
};
export default config;
`;

const VITE = `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: Number(3000) },
});
`;

const BASE = {
  'package.json': json({ name: 'app', dependencies: { react: '1.0.0', '@app/kit': 'workspace:*' }, devDependencies: TOOLS }),
  'package-lock.json': '{"lockfileVersion": 3}',
  'tsconfig.json': json({ compilerOptions: { paths: { '@ui/*': ['src/ui/*'] } } }),
  'vite.config.ts': VITE,
  '.gitignore': 'dist/\nnode_modules/\n.env.local\n',
  '.env': 'A=1\n',
  'README.md': '# readme\n',
  '.gitlab-ci.yml': 'stages: []\n',
  'data/rows.json': '[]',
  '.claude/ui-web.json': json({ viewport: '800x600' }),
  '.claude/ui-linkage.json': json({ components: ['src/ui'] }),
  '.claude/stack/ui/tooling/renderer.cjs': 'module.exports = 1;\n',
  '.claude/field-notes.md': 'notes\n',
  '.claude/logs/run.log': 'x\n',
  '.storybook/main.ts': MAIN,
  '.storybook/preview.ts': "import '../design/style/tokens.css';\nimport './decorate';\n",
  '.storybook/decorate.ts': 'export const d = 1;\n',
  '.storybook/preview-head.html': '<style>body{margin:0}</style>\n',
  'assets/logo.svg': '<svg/>',
  'design/style/tokens.css': ':root{--a:1}\n',
  'design/tokens/color.json': '{}',
  'packages/kit/package.json': json({ name: '@app/kit', main: 'src/index.ts' }),
  'packages/kit/src/index.ts': 'export const kit = 1;\n',
  'packages/kit/src/extra.ts': 'export const extra = 1;\n',
  'src/ui/base/g/button/button.tsx': "import './button.css';\nimport { label } from '@ui/base/g/label/label';\nimport { kit } from '@app/kit';\nimport react from 'react';\nexport const icon = new URL('./icon.png', import.meta.url);\n",
  'src/ui/base/g/button/button.css': "@import './button-base.css';\n.a { composes: b from './shared.module.css'; }\n.b { background: url(\"./bg.png\") }\n",
  'src/ui/base/g/button/button-base.css': '.x{}\n',
  'src/ui/base/g/button/shared.module.css': '.b{}\n',
  'src/ui/base/g/button/bg.png': 'bg',
  'src/ui/base/g/button/icon.png': 'icon',
  'src/ui/base/g/button/button.stories.tsx': "import './button';\n",
  'src/ui/base/g/button/button.spec.ts': 'it();\n',
  'src/ui/base/g/label/label.ts': "export const label = { templateUrl: './label.html', styleUrls: ['./label.scss'] };\n",
  'src/ui/base/g/label/label.html': '<span></span>\n',
  'src/ui/base/g/label/label.scss': "@use 'parts';\n",
  'src/ui/base/g/label/_parts.scss': '.p{}\n',
  'src/ui/base/g/other/other.tsx': 'export const other = 1;\n',
  'src/ui/base/g/other/other.css': '.o{}\n',
  'src/ui/base/g/other/other.stories.tsx': "import './other';\n",
  'src/ui/base/g/button/design/samples/default.html': '<!doctype html><link rel="stylesheet" href="../button.sample.css"><img src="../pic.png" srcset="../pic-2.png 2x"><svg><use href="../sprite.svg#a"/></svg><a href="other.html">x</a>\n',
  'src/ui/base/g/button/design/button.sample.css': '.s{ background: url(../bg.png) }\n',
  'src/ui/base/g/button/design/pic.png': 'pic',
  'src/ui/base/g/button/design/pic-2.png': 'pic2',
  'src/ui/base/g/button/design/sprite.svg': '<svg/>',
  'src/ui/base/g/button/design/baselines/default.png': 'baseline',
};

const STORY = 'src/ui/base/g/button/button.stories.tsx';
const OTHER = 'src/ui/base/g/other/other.stories.tsx';
const SAMPLE = 'src/ui/base/g/button/design/samples/default.html';

const VERSIONS = { node: '22', platform: 'linux', arch: 'x64', playwright: '1', browser: '1' };
function keys(root, env = {}, versions = VERSIONS) {
  const k = createKeyer({ root, env, versions });
  const story = k.story(STORY, { storyId: 's' });
  const other = k.story(OTHER, { storyId: 'o' });
  const sample = k.sample(SAMPLE, { id: 'DS-A' });
  return { story: story.key, other: other.key, sample: sample.key, wholeOfStory: story.whole, wholeOfSample: sample.whole, unusable: k.unusable, keyer: k };
}

const changedKeys = (a, b) => ['story', 'other', 'sample'].filter((n) => a[n] !== b[n]);

// UI-WEB-699: storybookSourceMaps of either file is in no key, and a file with nothing else counts as an absent one. A computed
// require asks for the whole tree (UI-WEB-638), so the file list counts too.
for (const whole of [false, true]) {
  const files = Object.assign({}, BASE, whole ? { 'src/ui/base/g/button/button.tsx': "export const f = require.context('./', false);\n" } : {});
  for (const rel of ['.claude/ui-web.json', '.claude/ui-react-native.json']) {
    check(`UI-WEB-699 ${rel}${whole ? ', whole tree' : ''}: switched, created and removed, the keys are the same`, () => {
      delete files[rel];
      const absent = keys(project(files));
      const alone = keys(project(Object.assign({}, files, { [rel]: json({ storybookSourceMaps: false }) })));
      assert.deepStrictEqual(changedKeys(absent, alone), []);
      const plain = keys(project(Object.assign({}, files, { [rel]: json({ viewport: '800x600' }) })));
      for (const value of [true, false]) {
        const switched = keys(project(Object.assign({}, files, { [rel]: json({ viewport: '800x600', storybookSourceMaps: value }) })));
        assert.deepStrictEqual(changedKeys(plain, switched), []);
      }
    });
  }
}

// One project, one change per row: the keys that must differ, and no others.
const root = project(BASE);
const before = keys(root);
check('UI-WEB-631 the fixture widens nothing', () => {
  assert.strictEqual(before.wholeOfStory, null);
  assert.strictEqual(before.wholeOfSample, null);
  assert.strictEqual(before.unusable, null);
  assert.strictEqual(before.keyer.firstWhole(), null);
});

const ALL = ['story', 'other', 'sample'];
const ROWS = [
  // UI-WEB-632: what a story reaches.
  ['UI-WEB-632 the story file', STORY, ['story']],
  ['UI-WEB-632 an imported component', 'src/ui/base/g/button/button.tsx', ['story']],
  ['UI-WEB-632 a stylesheet', 'src/ui/base/g/button/button.css', ['story']],
  ['UI-WEB-632 a stylesheet reached by @import only', 'src/ui/base/g/button/button-base.css', ['story']],
  ['UI-WEB-632 a composed stylesheet', 'src/ui/base/g/button/shared.module.css', ['story']],
  ['UI-WEB-632 a file reached by url() only', 'src/ui/base/g/button/bg.png', ['story', 'sample']],
  ['UI-WEB-632 a file reached by new URL only', 'src/ui/base/g/button/icon.png', ['story']],
  ['UI-WEB-632 a module mapped by tsconfig', 'src/ui/base/g/label/label.ts', ['story']],
  ['UI-WEB-632 a template named as a string', 'src/ui/base/g/label/label.html', ['story']],
  ['UI-WEB-632 a style file named as a string', 'src/ui/base/g/label/label.scss', ['story']],
  ['UI-WEB-632 a sass partial', 'src/ui/base/g/label/_parts.scss', ['story']],
  ['UI-WEB-635 a package outside the folders that enter by reference', 'packages/kit/src/index.ts', ALL],
  ['UI-WEB-635 another file of that package', 'packages/kit/src/extra.ts', ALL],
  // UI-WEB-633: what a sample links.
  ['UI-WEB-633 the sample', SAMPLE, ['sample']],
  ['UI-WEB-633 a linked stylesheet', 'src/ui/base/g/button/design/button.sample.css', ['sample']],
  ['UI-WEB-633 an image', 'src/ui/base/g/button/design/pic.png', ['sample']],
  ['UI-WEB-633 an srcset entry', 'src/ui/base/g/button/design/pic-2.png', ['sample']],
  ['UI-WEB-633 a referenced svg', 'src/ui/base/g/button/design/sprite.svg', ['sample']],
  // UI-WEB-634, UI-WEB-635, UI-WEB-636: what every key holds.
  ['UI-WEB-634 the preview file', '.storybook/preview.ts', ALL],
  ['UI-WEB-634 a file the preview imports', '.storybook/decorate.ts', ALL],
  ['UI-WEB-634 the preview head', '.storybook/preview-head.html', ALL],
  ['UI-WEB-634 a static directory', 'assets/logo.svg', ALL],
  ['UI-WEB-634 a static directory, a new file', 'assets/new.bin', ALL],
  ['UI-WEB-634 the style directory', 'design/style/tokens.css', ALL],
  ['UI-WEB-634 the token directory', 'design/tokens/color.json', ALL],
  ['UI-WEB-635 a data file', 'data/rows.json', ALL],
  ['UI-WEB-635 a CI file', '.gitlab-ci.yml', ALL],
  ['UI-WEB-635 the build configuration', 'vite.config.ts', ALL, `${VITE}// changed\n`],
  ['UI-WEB-635 an env file', '.env', ALL],
  ['UI-WEB-635 an ignored env file', '.env.local', ALL],
  ['UI-WEB-636 the lockfile', 'package-lock.json', ALL, '{"lockfileVersion": 3, "a": 1}'],
  ['UI-WEB-636 a manifest', 'packages/kit/package.json', ALL, json({ name: '@app/kit', main: 'src/index.ts', version: '2' })],
  ['UI-WEB-640 a vendored layer file', '.claude/stack/ui/tooling/renderer.cjs', ALL],
  ['UI-WEB-640 a setting that changes a picture', '.claude/ui-web.json', ALL, json({ viewport: '801x600' })],
  // And what does not matter.
  ['UI-WEB-640 settings that only judge, and the widths', '.claude/ui-web.json', [], json({ viewport: '800x600', channelTolerance: 3, pixelTolerance: 0.5, screenWidths: [1, 2] })],
  ['UI-WEB-635 Markdown', 'README.md', []],
  ['UI-WEB-635 a test script', 'src/ui/base/g/button/button.spec.ts', []],
  ['UI-WEB-635 the rest of .claude', '.claude/field-notes.md', []],
  ['UI-WEB-635 a new log of .claude', '.claude/logs/new.log', []],
  ['UI-WEB-631 a baseline', 'src/ui/base/g/button/design/baselines/default.png', []],
  ['UI-WEB-632 a component no other story reaches', 'src/ui/base/g/other/other.tsx', ['other']],
  ['UI-WEB-635 a stylesheet below a UI root that nothing names', 'src/ui/base/g/other/unused.css', []],
  ['UI-WEB-635 a script below a first level folder of a UI root', 'src/lib/unused.ts', []],
  ['UI-WEB-633 a page a sample names by a link', 'src/ui/base/g/button/design/samples/other.html', ['sample']],
  ['UI-WEB-633 a page nothing names', 'src/ui/base/g/button/design/samples/unnamed.html', []],
  ['UI-WEB-638 the dependency cache', '.ui-deps-cache/x', []],
  ['UI-WEB-631 what node_modules holds', 'node_modules/react/index.js', []],
  ['UI-WEB-638 the output of the job', 'ui-web-screenshots/x.png', []],
  ['UI-WEB-635 a __mocks__ file', 'src/ui/base/g/other/__mocks__/a.ts', ALL],
  ['UI-WEB-635 a config file below a UI root', 'src/ui/base/g/other/x.config.ts', ALL],
];
for (const [name, rel, expected, text] of ROWS) {
  check(name, () => {
    const file = path.join(root, ...rel.split('/'));
    const old = fs.existsSync(file) ? fs.readFileSync(file) : null;
    write(root, rel, text !== undefined ? text : old === null ? '/* new */' : `${old.toString('utf8')}\n`);
    try {
      const after = keys(root);
      assert.deepStrictEqual(changedKeys(before, after), expected, `${rel}: ${after.keyer.firstWhole()}`);
    } finally {
      if (old === null) fs.rmSync(file); else fs.writeFileSync(file, old);
    }
  });
}

check('UI-WEB-631 the same checkout in another folder gives the same keys', () => {
  const copy = keys(project(BASE));
  assert.deepStrictEqual(changedKeys(before, copy), []);
});

check('UI-WEB-631 a moved file is a new key', () => {
  const r = project(BASE);
  fs.renameSync(path.join(r, 'src/ui/base/g/button/bg.png'), path.join(r, 'src/ui/base/g/button/bg2.png'));
  write(r, 'src/ui/base/g/button/button.css', BASE['src/ui/base/g/button/button.css'].replace('bg.png', 'bg2.png'));
  write(r, 'src/ui/base/g/button/design/button.sample.css', BASE['src/ui/base/g/button/design/button.sample.css'].replace('bg.png', 'bg2.png'));
  assert.deepStrictEqual(changedKeys(before, keys(r)), ['story', 'sample']);
});

check('UI-WEB-631 which render, width and outset are part of the key', () => {
  const k = createKeyer({ root, env: {}, versions: VERSIONS });
  const a = k.story(STORY, { storyId: 's' }).key;
  assert.strictEqual(k.story(STORY, { storyId: 's' }).key, a);
  assert.notStrictEqual(k.story(STORY, { storyId: 't' }).key, a);
  assert.notStrictEqual(k.story(STORY, { storyId: 's', width: 390 }).key, a);
  assert.notStrictEqual(k.story(STORY, { storyId: 's', outset: { top: 1 } }).key, a);
  assert.notStrictEqual(k.snapshot(SAMPLE, { width: 390 }).key, k.snapshot(SAMPLE, { width: 391 }).key);
});

check('UI-WEB-633 a composed page: its text and what it links', () => {
  const k = createKeyer({ root, env: {}, versions: VERSIONS });
  const page = (body) => `<!doctype html><base href="file:///somewhere/else/"><link rel="stylesheet" href="../button.sample.css">${body}`;
  const a = k.page(page('<b>'), SAMPLE, { id: 'DS-A' });
  assert.strictEqual(a.whole, null);
  assert.ok(a.holds('src/ui/base/g/button/design/button.sample.css'));
  assert.ok(!a.holds('src/ui/base/g/other/other.tsx'));
  assert.strictEqual(k.page(page('<b>').replace('somewhere/else', 'another'), SAMPLE, { id: 'DS-A' }).key, a.key);
  assert.notStrictEqual(k.page(page('<i>'), SAMPLE, { id: 'DS-A' }).key, a.key);
  write(root, 'src/ui/base/g/button/design/button.sample.css', '.s{color:red}\n');
  try {
    assert.notStrictEqual(createKeyer({ root, env: {}, versions: VERSIONS }).page(page('<b>'), SAMPLE, { id: 'DS-A' }).key, a.key);
  } finally {
    write(root, 'src/ui/base/g/button/design/button.sample.css', BASE['src/ui/base/g/button/design/button.sample.css']);
  }
});

// The page the composer of the job really writes: its key follows every sample the page is composed from and what the page links.
check('UI-WEB-633 the page the composer writes for a combination: a change of a sample it is composed from is a new key', () => {
  const design = 'src/ui/base/g/box/design';
  const states = ['default', 'hover', 'large'];
  const sample = (attributes) => `<!doctype html><link rel="stylesheet" href="../box.css"><div data-ds="DS-BOX@1" class="box"${attributes}>text</div>\n`;
  const r = project({
    ...BASE,
    [`${design}/box.json`]: json({ level: 'base', id: 'DS-BOX', version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${design}/samples/${name}.html` })), events: [], textSlots: [], styles: [`${design}/box.css`] }),
    [`${design}/box.css`]: '.box{}',
    [`${design}/samples/default.html`]: sample(''),
    [`${design}/samples/hover.html`]: sample(' title="hover"'),
    [`${design}/samples/large.html`]: sample(' lang="en"'),
  });
  const take = () => {
    const palette = require('../../stack/ui/tooling/ui-linkage.cjs').readPalette(r).elements;
    const composed = require('../../stack/ui-web/tooling/ui-web-combination.cjs').createComposer(r, palette)('DS-BOX', ['hover', 'large']);
    assert.strictEqual(composed.refused, undefined);
    return createKeyer({ root: r, env: {}, versions: VERSIONS }).page(composed.html, composed.sample, { id: 'DS-BOX' });
  };
  const first = take();
  assert.strictEqual(first.whole, null);
  assert.ok(first.holds(`${design}/box.css`));
  for (const [file, text] of [[`${design}/samples/hover.html`, sample(' title="other"')], [`${design}/samples/large.html`, sample(' lang="de"')], [`${design}/samples/default.html`, `${sample('')}<p>beside the element</p>`], [`${design}/box.css`, '.box{color:red}']]) {
    const old = fs.readFileSync(path.join(r, ...file.split('/')), 'utf8');
    write(r, file, text);
    assert.notStrictEqual(take().key, first.key, file);
    write(r, file, old);
  }
  assert.strictEqual(take().key, first.key);
});

// UI-WEB-639: the environment of the render.
check('UI-WEB-639 the image, the versions and the variables that enter the build', () => {
  const differs = (env, versions) => assert.deepStrictEqual(changedKeys(before, keys(root, env, versions)), ALL, JSON.stringify([env, versions]));
  differs({ CI_JOB_IMAGE: 'registry/image:2' });
  for (const name of ['node', 'platform', 'arch', 'playwright', 'browser']) differs({}, { ...VERSIONS, [name]: 'x' });
  for (const name of ['TZ', 'LANG', 'LC_ALL', 'NODE_ENV', 'BABEL_ENV', 'NODE_OPTIONS', 'STORYBOOK_THEME', 'VITE_FLAG', 'BROWSERSLIST_ENV']) differs({ [name]: 'x' });
  assert.deepStrictEqual(changedKeys(before, keys(root, { CI_PIPELINE_ID: '7', HOME: '/h', UI_WEB_SCREENSHOTS_STORE: 'off' })), []);
});

check('UI-WEB-639 a variable a configuration reads by a literal name', () => {
  const r = project({ ...BASE, '.storybook/main.ts': MAIN, 'vite.config.ts': VITE.replace('server: { port: Number(3000) }', 'define: { X: "1" }, server: { port: process.env.PORT }') });
  const a = keys(r, { PORT: '1' });
  assert.strictEqual(a.unusable, null);
  assert.deepStrictEqual(changedKeys(a, keys(r, { PORT: '2' })), ALL);
});

for (const [name, code] of [['a computed name', 'const n = "A"; export default { server: process.env[n] };'], ['the whole environment', 'export default { server: { ...process.env } };'], ['loadEnv', 'export default { server: loadEnv("a") };']]) {
  check(`UI-WEB-639 a configuration that reads ${name} takes nothing from the store`, () => {
    assert.ok(keys(project({ ...BASE, 'vite.config.ts': code })).unusable.includes('vite.config.ts'));
  });
}

check('UI-WEB-636 an install command of the project with no lockfile takes nothing from the store', () => {
  const files = { ...BASE };
  delete files['package-lock.json'];
  const r = project(files);
  assert.ok(keys(r, { UI_WEB_INSTALL: 'npm ci' }).unusable.includes('lockfile'));
  assert.strictEqual(keys(r).unusable, null);
});

// UI-WEB-637, UI-WEB-638: what cannot be told widens the key to the whole tree.
const BUTTON = 'src/ui/base/g/button/button.tsx';
const widens = (name, files, env = {}) => check(name, () => {
  const r = project({ ...BASE, ...files });
  const a = keys(r, env);
  assert.notStrictEqual(a.wholeOfStory, null, 'the story key is not the whole tree');
  write(r, 'src/ui/base/g/other/unused.css', '.z{}');
  assert.ok(changedKeys(a, keys(r, env)).includes('story'));
});
widens('UI-WEB-638 a non-literal import', { [BUTTON]: 'export const f = (n) => import(n);\n' });
widens('UI-WEB-638 a glob import', { [BUTTON]: "export const f = import.meta.glob('./*.ts');\n" });
widens('UI-WEB-638 require.context', { [BUTTON]: "export const f = require.context('./', false);\n" });
widens('UI-WEB-638 an import that resolves to nothing', { [BUTTON]: "import './gone';\n" });
widens('UI-WEB-638 an unknown package', { [BUTTON]: "import x from 'nobody-declares-this';\n" });
widens('UI-WEB-638 a virtual module', { [BUTTON]: "import x from 'virtual:icons';\n" });
widens('UI-WEB-638 an unknown loader', { [BUTTON]: "import x from './icon.png?component';\n" });
widens('UI-WEB-638 a loader prefix', { [BUTTON]: "import x from 'raw-loader!./bg.png';\n" });
widens('UI-WEB-638 a new URL with a computed path', { [BUTTON]: 'export const f = (n) => new URL(`./${n}.png`, import.meta.url);\n' });
widens('UI-WEB-638 an ignored file', { [BUTTON]: "import '../../../../../dist/generated';\n", 'dist/generated.ts': 'export {};' });
widens('UI-WEB-638 a file outside the repository', { [BUTTON]: "import '../../../../../../elsewhere';\n" });
widens('UI-WEB-638 a url() to nothing', { 'src/ui/base/g/button/button.css': '.a{background:url(./gone.png)}' });
widens('UI-WEB-638 a computed url()', { 'src/ui/base/g/button/button.css': '.a{background:url(#{$x}.png)}' });
widens('UI-WEB-638 a stylesheet that scans sources', { 'src/ui/base/g/button/button.css': '@import "tailwindcss";\n' });
widens('UI-WEB-638 a file kind whose references are not read', { [BUTTON]: "import x from './x.vue';\n", 'src/ui/base/g/button/x.vue': '<template/>' });
widens('UI-WEB-636 a package of the repository whose entry is built output', { 'packages/kit/package.json': json({ name: '@app/kit', main: 'dist/index.js' }) });
widens('UI-WEB-636 a linked package that cannot be found', { 'package.json': json({ name: 'app', dependencies: { x: 'link:../x' } }), [BUTTON]: "import 'x';\n" });
widens('UI-WEB-637 an unknown Vite plugin', { 'vite.config.ts': "import svgr from 'vite-plugin-svgr';\nexport default { plugins: [svgr()] };\n" });
widens('UI-WEB-637 a plugin option', { 'vite.config.ts': "import react from '@vitejs/plugin-react';\nexport default { plugins: [react({ babel: {} })] };\n" });
widens('UI-WEB-637 an alias', { 'vite.config.ts': "export default { resolve: { alias: { react: './src/fake-react.ts' } } };\n" });
widens('UI-WEB-637 a css option of Vite', { 'vite.config.ts': "export default { css: { preprocessorOptions: {} } };\n" });
widens('UI-WEB-637 a configuration that is computed', { 'vite.config.ts': 'const c = {}; c.plugins = [];\nexport default c;\n' });
widens('UI-WEB-637 a mapping that swaps a third-party package', { 'tsconfig.json': json({ compilerOptions: { paths: { react: ['src/ui/base/g/other/other.tsx'] } } }) });
widens('UI-WEB-637 viteFinal', { '.storybook/main.ts': MAIN.replace("staticDirs: ['../assets'],", 'viteFinal: (c) => c,') });
widens('UI-WEB-637 an unknown addon', { '.storybook/main.ts': MAIN.replace('@storybook/addon-a11y', 'storybook-addon-mystery') });
widens('UI-WEB-637 an unknown framework', { '.storybook/main.ts': MAIN.split("'@storybook/react-vite', options").join("'@storybook/vue3-vite', options") });
widens('UI-WEB-637 a computed staticDirs', { '.storybook/main.ts': MAIN.replace("['../assets']", 'dirs()') });
widens('UI-WEB-637 a PostCSS configuration', { 'postcss.config.js': 'module.exports = {};\n' });
widens('UI-WEB-637 a babel key in a manifest', { 'package.json': json({ name: 'app', babel: {}, dependencies: { react: '1.0.0', '@app/kit': 'workspace:*' }, devDependencies: TOOLS }) });
widens('UI-WEB-637 a preview head with a script', { '.storybook/preview-head.html': '<script>1</script>' });
widens('UI-WEB-636 a build command of the project', {}, { UI_WEB_STORYBOOK_BUILD: 'node build.js' });
widens('UI-WEB-636 an install command of the project', {}, { UI_WEB_INSTALL: 'npm install && node gen.js' });
widens('UI-WEB-636 a package script that does more', { 'package.json': json({ name: 'app', scripts: { sb: 'node gen.js && storybook build' }, dependencies: { react: '1.0.0', '@app/kit': 'workspace:*' }, devDependencies: TOOLS }) }, { UI_WEB_STORYBOOK_BUILD: 'npm run sb' });

check('UI-WEB-636 the standard commands, spelled out, widen nothing', () => {
  const r = project({ ...BASE, 'package.json': json({ name: 'app', scripts: { sb: 'storybook build -o storybook-static' }, dependencies: { react: '1.0.0', '@app/kit': 'workspace:*' }, devDependencies: TOOLS }) });
  for (const env of [{ UI_WEB_INSTALL: 'npm ci --no-audit' }, { UI_WEB_STORYBOOK_BUILD: 'npx storybook build -o storybook-static --quiet' }, { UI_WEB_STORYBOOK_BUILD: 'npm run sb' }, { UI_WEB_INSTALL: 'pnpm install --frozen-lockfile' }, { UI_WEB_INSTALL: 'yarn install --immutable' }]) {
    assert.strictEqual(keys(r, env).wholeOfStory, null, JSON.stringify(env));
  }
});

check('UI-WEB-637 a file a configuration names by a literal string is in every key', () => {
  const r = project({ ...BASE, '.storybook/main.ts': MAIN.replace("addons: ['@storybook/addon-a11y'],", "addons: [{ name: '@storybook/addon-docs', options: { file: '../src/ui/base/g/other/named.css' } }],"), 'src/ui/base/g/other/named.css': '.n{}' });
  const a = keys(r);
  write(r, 'src/ui/base/g/other/named.css', '.n{color:red}');
  assert.deepStrictEqual(changedKeys(a, keys(r)), ALL);
});

for (const [name, body] of [['a script that loads', '<script>fetch("x")</script>'], ['a handler', '<b onclick="x()">'], ['a frame of its own', '<iframe srcdoc="x"></iframe>'], ['a base', '<base href="../">'], ['a link that leaves the tree', '<img src="../../../../../../../../gone.png">'], ['a root path', '<img src="/x.png">']]) {
  check(`UI-WEB-633 a sample with ${name} has the whole tree in its key`, () => {
    const r = project({ ...BASE, [SAMPLE]: body });
    assert.notStrictEqual(keys(r).wholeOfSample, null);
    assert.strictEqual(keys(r).wholeOfStory, null);
  });
}

check('UI-WEB-633 a sample that frames a page reads what that page loads', () => {
  const r = project({ ...BASE, [SAMPLE]: '<iframe src="frame.html"></iframe>', 'src/ui/base/g/button/design/samples/frame.html': '<img src="../pic.png">' });
  const a = keys(r);
  assert.strictEqual(a.wholeOfSample, null);
  write(r, 'src/ui/base/g/button/design/pic.png', 'other');
  assert.deepStrictEqual(changedKeys(a, keys(r)), ['sample']);
});

check('UI-WEB-640 a tolerance moves no key that holds the whole tree either', () => {
  const r = project({ ...BASE, [SAMPLE]: '<script>fetch("x")</script>' });
  const a = keys(r);
  assert.notStrictEqual(a.wholeOfSample, null);
  write(r, '.claude/ui-web.json', json({ viewport: '800x600', pixelTolerance: 0.5 }));
  assert.deepStrictEqual(changedKeys(a, keys(r)), []);
});

check('UI-WEB-634 a story helper under a global base entry is in every key, what it imports only with its importers', () => {
  const r = project({ ...BASE, '.claude/ui-affected.json': json({ globalBase: ['.storybook'] }), '.storybook/helper.ts': "import '../src/ui/base/g/other/other';\n" });
  const a = keys(r);
  assert.strictEqual(a.wholeOfStory, null);
  write(r, 'src/ui/base/g/other/other.tsx', 'export const other = 2;\n');
  assert.deepStrictEqual(changedKeys(a, keys(r)), ['other']);
  write(r, '.storybook/helper.ts', '// changed\n');
  assert.deepStrictEqual(changedKeys(a, keys(r)), ALL);
});

for (const [name, html] of [['an element', '<link rel="stylesheet" href="../gone/x.inline.css">'], ['a stylesheet', '<link rel="stylesheet" href="../s.css">']]) {
  check(`UI-WEB-633 a missing file a sample links through ${name} is in its key as missing, and the file appearing is a new key`, () => {
    const r = project({ ...BASE, [SAMPLE]: html, 'src/ui/base/g/button/design/s.css': '.a{background:url(gone/x.inline.css)}' });
    const a = keys(r);
    assert.strictEqual(a.wholeOfSample, null);
    const missing = 'src/ui/base/g/button/design/gone/x.inline.css';
    assert.ok(createKeyer({ root: r, env: {}, versions: VERSIONS }).sample(SAMPLE, { id: 'DS-A' }).holds(missing));
    write(r, missing, '.x{}');
    assert.deepStrictEqual(changedKeys(a, keys(r)), ['sample']);
  });
}

check('UI-WEB-633 UI-WEB-638 a missing file that git ignores widens', () => {
  const r = project({ ...BASE, [SAMPLE]: '<img src="../dist/gone.png">' });
  assert.notStrictEqual(keys(r).wholeOfSample, null);
});

check('UI-WEB-638 a missing file a stylesheet of a story names still widens', () => {
  const r = project({ ...BASE, 'src/ui/base/g/button/button.css': '.a{background:url(./gone.png)}' });
  assert.notStrictEqual(keys(r).wholeOfStory, null);
});

check('UI-WEB-638 a symbolic link that is reached', () => {
  const r = project(BASE);
  try { fs.symlinkSync('button.css', path.join(r, 'src/ui/base/g/button/link.css'), 'file'); } catch (_) { return; }
  write(r, BUTTON, "import './link.css';\n");
  assert.ok(keys(r).wholeOfStory.includes('symbolic link'));
});

for (const [name, at, prepare] of [['a linked picture a story reaches', 'src/ui/base/g/button/bg-link.png', (r) => write(r, 'src/ui/base/g/button/button.css', '.a{background:url(./bg-link.png)}')], ['a link in a static directory', 'assets/linked.png', () => {}]]) {
  check(`UI-WEB-638 ${name} puts the whole tree into the key`, () => {
    const r = project(BASE);
    try { fs.symlinkSync(path.join(r, 'src/ui/base/g/button/bg.png'), path.join(r, ...at.split('/')), 'file'); } catch (_) { return; }
    prepare(r);
    assert.ok(String(keys(r).wholeOfStory).includes('symbolic link'), String(keys(r).wholeOfStory));
  });
}

// UI-WEB-631, UI-WEB-632, UI-WEB-634: whatever stands around a string that names a file, the file is in the key. Each row: the files
// that hold the reference, and the file whose change must move the key.
const TARGET = 'src/ui/base/g/other/named.css';
const moves = (name, files, target = TARGET, render = 'story', change = 'x') => check(name, () => {
  const r = project({ ...BASE, [target]: '.n{}', ...files });
  const a = keys(r);
  assert.strictEqual(render === 'story' ? a.wholeOfStory : a.wholeOfSample, null, 'the key is not narrow');
  write(r, target, change);
  assert.ok(changedKeys(a, keys(r)).includes(render), `${target} changed and the ${render} key stayed`);
});
const BUTTON_CSS = 'src/ui/base/g/button/button.css';
const HEAD = '.storybook/preview-head.html';
moves('UI-WEB-634 an @import in the preview head', { [HEAD]: '<style>@import "../src/ui/base/g/other/named.css";</style>' });
moves('UI-WEB-634 a link in the preview head, from the root', { [HEAD]: '<link rel="stylesheet" href="/src/ui/base/g/other/named.css">' });
moves('UI-WEB-634 a link in the preview body, unquoted', { '.storybook/preview-body.html': '<link rel=stylesheet href=../src/ui/base/g/other/named.css>' });
moves('UI-WEB-634 a link in the preview head to a static file by its address', { [HEAD]: '<link rel="icon" href="logo.svg">' }, 'assets/logo.svg');
moves('UI-WEB-675 an unquoted url() argument', { [BUTTON_CSS]: '.a{ b: url(../other/named.css) }\n' });
moves('UI-WEB-675 a quoted string of a configuration', { '.storybook/main.ts': MAIN.replace("addons: ['@storybook/addon-a11y'],", "addons: [{ name: '@storybook/addon-docs', options: { x: '../src/ui/base/g/other/named.css' } }],") });
moves('UI-WEB-632 UI-WEB-675 @value from', { [BUTTON_CSS]: '@value primary from "../other/named.css";\n' });
moves('UI-WEB-632 :import', { [BUTTON_CSS]: ':import("../other/named.css") { a: b; }\n' });
moves('UI-WEB-632 meta.load-css of a partial', { [BUTTON_CSS]: "@import './s.scss';\n", 'src/ui/base/g/button/s.scss': "@use 'sass:meta';\n.a{ @include meta.load-css('theme'); }\n" }, 'src/ui/base/g/button/_theme.scss');
moves('UI-WEB-632 data-uri', { [BUTTON_CSS]: "@import './s.less';\n", 'src/ui/base/g/button/s.less': ".a{ b: data-uri('../other/x.png'); }\n" }, 'src/ui/base/g/other/x.png');
moves('UI-WEB-632 data-uri with a type', { [BUTTON_CSS]: "@import './s.less';\n", 'src/ui/base/g/button/s.less': ".a{ b: data-uri('image/png;base64', '../other/x.png'); }\n" }, 'src/ui/base/g/other/x.png');
moves('UI-WEB-632 UI-WEB-675 a string of a custom property', { [BUTTON_CSS]: '.a{ --part: "../other/named.css"; }\n' });
moves('UI-WEB-632 a string of an at-rule nobody knows', { [BUTTON_CSS]: '@fragment "../other/named.css";\n' });
moves('UI-WEB-632 a folder of parts by its name', { [BUTTON_CSS]: "@import './s.scss';\n", 'src/ui/base/g/button/s.scss': '.a{ x: "parts"; }\n' }, 'src/ui/base/g/button/parts/_index.scss');
moves('UI-WEB-633 a data attribute of a sample', { [SAMPLE]: '<div data-part="../named.css">' }, 'src/ui/base/g/button/design/named.css', 'sample');
moves('UI-WEB-633 UI-WEB-675 an unquoted attribute of a sample', { [SAMPLE]: '<div data-part=../named.css>' }, 'src/ui/base/g/button/design/named.css', 'sample');
moves('UI-WEB-633 a quoted string inside an attribute', { [SAMPLE]: '<div data-part="{\'src\': \'../named.css\'}">' }, 'src/ui/base/g/button/design/named.css', 'sample');
moves('UI-WEB-632 a static address in a component template', { [BUTTON]: "export const c = { templateUrl: './c.html' };\n", 'src/ui/base/g/button/c.html': '<img src="pictures/p.png">', '.storybook/main.ts': MAIN.replace("['../assets']", "[{ from: '../design/pictures', to: '/pictures' }]") }, 'design/pictures/p.png');
moves('UI-WEB-632 a file a component template names', { [BUTTON]: "export const c = { templateUrl: './c.html' };\n", 'src/ui/base/g/button/c.html': '<img data-src="./named.png">' }, 'src/ui/base/g/button/named.png');
moves('UI-WEB-637 a folder a configuration names', { '.storybook/main.ts': MAIN.replace("addons: ['@storybook/addon-a11y'],", "addons: [{ name: '@storybook/addon-docs', options: { dir: '../src/ui/base/g/other/' } }],") });
moves('UI-WEB-632 require.resolve of a file with no extension', { [BUTTON]: "export const u = require.resolve('../other/named');\n" }, 'src/ui/base/g/other/named.ts');
moves('UI-WEB-633 a list of paths in one attribute', { [SAMPLE]: '<div data-files="../a.css ../named.css">' }, 'src/ui/base/g/button/design/named.css', 'sample');
for (const field of ["templateUrl: dir + '/named.html'", "styleUrl: `${dir}/named.css`", "styleUrls: ['./button.css', dir + '/named.css']", 'styleUrls: files']) {
  widens(`UI-WEB-638 a component whose ${field.split(':')[0]} is computed (${field})`, { [BUTTON]: `@Component({ ${field} })\nexport class C {}\n` });
}

moves('UI-WEB-632 UI-WEB-680 a string behind what only looks like a comment in JSX text', { [BUTTON]: "import './text';\n", 'src/ui/base/g/button/text.tsx': "export const A = () => <p>see http://x</p>; export const u = new URL('../other/named.css', import.meta.url);\n" });
moves('UI-WEB-632 UI-WEB-680 an import behind what only looks like a block comment in JSX text', { [BUTTON]: "import './text';\n", 'src/ui/base/g/button/text.tsx': "export const A = () => <p>a /* b</p>;\nimport '../other/named.css';\nexport const B = () => <p>c */ d</p>;\n" });

// UI-WEB-680: a script that cannot be parsed is judged by its text.
const JSX = "export const A = () => <p>it's</p>;";
for (const [name, code] of [
  ['a use of a loading name', `${JSX}\nexport const r = require;`],
  ['a local declaration of a loading name', `${JSX}\nconst module = 1;`],
  ['a component', `${JSX}\n@Component({ selector: 'a' })\nexport class C {}`],
]) {
  widens(`UI-WEB-680 ${name} in a file that cannot be parsed`, { [BUTTON]: "import './text';\n", 'src/ui/base/g/button/text.tsx': `${code}\n` });
}
check('UI-WEB-680 the read forms in a file that cannot be parsed widen nothing', () => {
  const code = `${JSX}\nif (typeof require === 'function' && module && module.exports) module.exports = import.meta.env;\n`;
  assert.strictEqual(keys(project({ ...BASE, [BUTTON]: "import './text';\n", 'src/ui/base/g/button/text.tsx': code })).wholeOfStory, null);
});

// UI-WEB-638: every use of import.meta, require, module and System is of a form that is read, or it widens.
for (const [name, code] of [
  ['a glob with type arguments', "export const s = import.meta.glob<{ default: number }>('./set/*.ts', { eager: true });"],
  ['require.context with type arguments', "export const s = require.context<string>('./set', false);"],
  ['an optional call of the glob', "export const s = import.meta.glob?.('./set/*.ts');"],
  ['the glob under another name', "const g = import.meta.glob; export const s = g('./set/*.ts');"],
  ['the glob in brackets', "export const s = import.meta['glob']('./set/*.ts');"],
  ['a comment inside import.meta', "export const s = import/* a */.meta/* b */.glob('./set/*.ts');"],
  ['import.meta under another name', "const m = import.meta; export const s = m.glob('./set/*.ts');"],
  ['import.meta.url outside a new URL', "export const base = import.meta.url;"],
  ['a require with type arguments', "export const s = require<string>('./button.css');"],
  ['an optional require', "export const s = require?.('./button.css');"],
  ['require under another name', "const r = require; export const s = r('./button.css');"],
  ['another member of require', "export const s = require.cache;"],
  ['require in brackets', "export const s = require['context']('./set');"],
  ['require.resolve of a computed name', "export const f = (n) => require.resolve(n);"],
  ['a require of a computed name behind a comment', "export const f = (n) => require /* x */ (n);"],
  ['an import of a computed name behind a comment', "export const f = (n) => import /* x */ (n);"],
  ['module.require', "export const s = module.require('./button.css');"],
  ['module under another name', "const m = module; export const s = m;"],
  ['System.import', "export const s = System.import('./button.css');"],
  ['a require of the global object', "export const s = globalThis.require('./button.css');"],
]) {
  widens(`UI-WEB-638 ${name}`, { [BUTTON]: `${code}\n` });
}
check('UI-WEB-638 the forms that are read widen nothing', () => {
  const code = [
    "const a = require('./button.css'); const b = require /* x */ ('./button.css'); const c = require.resolve('./button.css');",
    "export const d = new URL('./bg.png', /* x */ import.meta.url);",
    'export const e = import.meta.env.MODE; export const f = import.meta.env;',
    'module.exports = { require: true, module: 1, System: 2 }; const o = { x: a.require, y: b.module, z: c.System };',
    "export const g = (module) => module.default; export const h = import('./button.css').then((module) => module.x);",
    "declare module '*.svg';",
  ].join('\n');
  assert.strictEqual(keys(project({ ...BASE, [BUTTON]: `${code}\n` })).wholeOfStory, null);
});

// UI-WEB-638: `typeof X` and `X &&` load nothing. A script a preview imports ends so, to serve a test as well as a page.
for (const [name, code] of [
  ['the export of a script that is also a module, inside a function', "(function () { var api = {}; if (typeof module !== 'undefined' && module && module.exports) module.exports = api; }());"],
  ['the same at the top of a script', "var CSS = ''; if (typeof module !== 'undefined' && module && module.exports) module.exports = { CSS: CSS };"],
  ['the same in a file the tokens cannot read', "export const A = () => <p>it's</p>; if (typeof module !== 'undefined' && module && module.exports) module.exports = A;"],
  ['a test for each of the three names', "export const a = typeof require === 'function' && typeof System; export const b = require && 1; export const c = System && 2;"],
]) {
  check(`UI-WEB-638 ${name} widens nothing`, () => {
    const helper = code.includes('<p>') ? '.storybook/helper.tsx' : '.storybook/helper.js';
    const r = project({ ...BASE, '.storybook/preview.ts': "import '../design/style/tokens.css';\nimport './helper';\n", [helper]: `${code}\n` });
    assert.strictEqual(keys(r).wholeOfStory, null);
  });
}
for (const [name, code] of [
  ['typeof of a call', "export const t = typeof require(name);"],
  ['typeof of a member', "export const t = typeof require.context;"],
  ['a name handed on behind a test', "export const m = ready && module;"],
  ['an assignment that keeps the name', "let m = 0; export const n = module &&= m;"],
  ['a member behind the test', "export const s = module && module.require('./button.css');"],
]) {
  widens(`UI-WEB-638 ${name}`, { [BUTTON]: `${code}\n` });
}

// UI-WEB-632: a stylesheet or a template written inside a script is read as a file of that kind.
const inline = (name, code, target = 'src/ui/base/g/other/_named.scss') => moves(`UI-WEB-632 ${name}`, { [BUTTON]: `${code}\n` }, target);
inline('@use in styles of a component', "@Component({ styles: [`@use '../other/named' as t; .a { color: t.$c; }`] })\nexport class C {}");
inline('@forward in styles written as one string', "@Component({ styles: \"@forward '../other/named';\" })\nexport class C {}");
inline('load-css in styles', "@Component({ styles: [`.a { @include meta.load-css('../other/named'); }`] })\nexport class C {}");
inline('@import with no blank', "@Component({ styles: `@import\"../other/named\";` })\nexport class C {}");
inline('@value in a tagged css text', 'export const s = css`@value x from "../other/named.css";`;', 'src/ui/base/g/other/named.css');
inline('composes in a styled component', 'export const S = styled.div`composes: a from "../other/named.css";`;', 'src/ui/base/g/other/named.css');
inline('@use in a style element of an inline template', "@Component({ template: `<style>@use '../other/named';</style><b></b>` })\nexport class C {}");
inline('a stylesheet link of an inline template', "@Component({ template: '<link rel=\"stylesheet\" href=\"../other/named.css\">' })\nexport class C {}", 'src/ui/base/g/other/named.css');
moves('UI-WEB-632 a style element of a template file', { [BUTTON]: "export const c = { templateUrl: './c.html' };\n", 'src/ui/base/g/button/c.html': "<style>@use '../other/named';</style>" }, 'src/ui/base/g/other/_named.scss');
for (const [name, code] of [
  ['an interpolated import in styles', '@Component({ styles: [`@use "${x}";`] })\nexport class C {}'],
  ['an interpolated url() in a tagged css text', 'export const s = css`.a { b: url(${x}); }`;'],
  ['styles of a component held in a variable', "import { shared } from './button.css';\n@Component({ styles: [shared] })\nexport class C {}"],
  ['a template of a component put together', "@Component({ template: head + '<b></b>' })\nexport class C {}"],
  ['a templateUrl that names no file', "@Component({ templateUrl: './gone.html' })\nexport class C {}"],
]) {
  widens(`UI-WEB-638 ${name}`, { [BUTTON]: `${code}\n` });
}
check('UI-WEB-674 an interpolated colour in a styled component widens nothing', () => {
  assert.strictEqual(keys(project({ ...BASE, [BUTTON]: 'export const S = styled.div`color: ${c}; margin: ${m}px;`;\n' })).wholeOfStory, null);
});

// UI-WEB-632: the maps of every manifest that applies to a file.
const PANEL_FILES = { [BUTTON]: "import './panel/real';\n", 'src/ui/base/g/button/panel/real.ts': 'export {};' };
const SWAP = 'src/ui/base/g/button/panel/swap.ts';
for (const [name, at, manifest] of [
  ['the browser map of the application manifest', 'package.json', { browser: { './src/ui/base/g/button/panel/real.ts': './src/ui/base/g/button/panel/swap.ts' } }],
  ['the browser map of a folder above', 'src/ui/base/g/button/package.json', { browser: { './panel/real.ts': './panel/swap.ts' } }],
  ['the browser map of the folder itself, with no endings', 'src/ui/base/g/button/panel/package.json', { browser: { './real': './swap' } }],
  ['the alias map of a folder above', 'src/ui/base/g/package.json', { alias: { './button/panel/real.ts': './button/panel/swap.ts' } }],
  ['the imports map of a folder above', 'src/ui/base/g/button/package.json', { imports: { './panel/real.ts': './panel/swap.ts' } }],
  ['the exports map of a folder above', 'src/ui/base/g/button/package.json', { exports: { './panel/real.ts': { browser: './panel/swap.ts' } } }],
  ['a map written from the replacement to the replaced', 'src/ui/base/g/button/package.json', { browser: { './panel/swap.ts': './panel/real.ts' } }],
]) {
  const files = { ...PANEL_FILES, [at]: json(at === 'package.json' ? { ...JSON.parse(BASE['package.json']), ...manifest } : manifest) };
  moves(`UI-WEB-632 ${name}`, files, SWAP, 'story', 'export const s = 1;');
}
moves('UI-WEB-632 a package swapped for a file by a browser map', { [BUTTON]: "import 'react';\n", 'package.json': json({ ...JSON.parse(BASE['package.json']), browser: { react: './src/ui/base/g/other/shim.js' } }) }, 'src/ui/base/g/other/shim.js', 'story', 'export const s = 1;');
widens('UI-WEB-638 a map that names no file', { ...PANEL_FILES, 'src/ui/base/g/button/package.json': json({ browser: { './panel/real.ts': './gone.ts' } }) });
widens('UI-WEB-638 a map of a manifest above with a pattern', { ...PANEL_FILES, 'src/ui/base/g/button/package.json': json({ imports: { '#x/*': './panel/*.ts' } }) });

// UI-WEB-632: a path is taken as the bundler takes it.
for (const [name, files, target] of [
  ['a templateUrl with a blank in it', { [BUTTON]: "@Component({ templateUrl: './my view.html' })\nexport class C {}\n" }, 'src/ui/base/g/button/my view.html'],
  ['a string of a script with a blank in it', { [BUTTON]: "export const c = { x: './my view.css' };\n" }, 'src/ui/base/g/button/my view.css'],
  ['an import with a blank in it', { [BUTTON]: "import './my part';\n" }, 'src/ui/base/g/button/my part.ts'],
  ['a percent encoded url()', { [BUTTON_CSS]: '.a{ b: url(my%20pic.png) }\n' }, 'src/ui/base/g/button/my pic.png'],
  ['a percent encoded new URL', { [BUTTON]: "export const u = new URL('./my%20pic.png', import.meta.url);\n" }, 'src/ui/base/g/button/my pic.png'],
  ['a url() with a query and a fragment', { [BUTTON_CSS]: '.a{ b: url("./my pic.png?v=2#x") }\n' }, 'src/ui/base/g/button/my pic.png'],
  ['a file name that holds a hash', { [BUTTON_CSS]: '.a{ --p: "./a#b.png" }\n' }, 'src/ui/base/g/button/a#b.png'],
  ['a CSS escape in a string', { [BUTTON_CSS]: '.a{ --p: "./my\\ pic.png" }\n' }, 'src/ui/base/g/button/my pic.png'],
  ['a second path of an @import that holds a word of @use', { [BUTTON_CSS]: "@import './button-base.css', './x with y.css';\n" }, 'src/ui/base/g/button/x with y.css'],
]) {
  moves(`UI-WEB-632 UI-WEB-679 ${name}`, files, target);
}
// UI-WEB-679: every file that any spelling names counts, not the first one found.
for (const file of ['my%20pic.png', 'my pic.png']) {
  moves(`UI-WEB-679 both spellings of one url(): ${file}`, { [BUTTON_CSS]: '.a{ b: url(my%20pic.png) }\n', 'src/ui/base/g/button/my%20pic.png': 'a', 'src/ui/base/g/button/my pic.png': 'b' }, `src/ui/base/g/button/${file}`);
}
moves('UI-WEB-633 UI-WEB-679 a numeric entity in an attribute of a sample', { [SAMPLE]: '<div data-part="../na&#109;ed.css">' }, 'src/ui/base/g/button/design/named.css', 'sample');

// UI-WEB-632, UI-WEB-638: every file that can win.
const PANEL = 'src/ui/base/g/button/panel';
const importsPanel = { [BUTTON]: "import './panel';\n", [`${PANEL}/index.ts`]: 'export {};' };
for (const [field, manifest] of [['main', { main: 'real.ts' }], ['module', { module: './real.ts' }], ['browser', { browser: 'real.ts' }], ['exports', { exports: { '.': { import: './real.ts' } } }]]) {
  moves(`UI-WEB-632 the ${field} of the manifest of a folder`, { ...importsPanel, [`${PANEL}/package.json`]: json(manifest) }, `${PANEL}/real.ts`);
  moves(`UI-WEB-632 the index beside the ${field} of the manifest`, { ...importsPanel, [`${PANEL}/package.json`]: json(manifest), [`${PANEL}/real.ts`]: 'export {};' }, `${PANEL}/index.ts`, 'story', 'export const x = 1;');
}
moves('UI-WEB-632 the style of the manifest of a folder', { [BUTTON_CSS]: '@import "./panel";\n', [`${PANEL}/package.json`]: json({ style: 'look.css' }) }, `${PANEL}/look.css`);
moves('UI-WEB-632 a platform variant', { ...importsPanel, [BUTTON]: "import './panel/real';\n", [`${PANEL}/real.ts`]: 'export {};' }, `${PANEL}/real.web.ts`);

// UI-WEB-674: where a computed argument goes decides. The project installs two packages that ship stylesheets.
const STYLED = { 'package.json': json({ name: 'app', dependencies: { react: '1.0.0', '@app/kit': 'workspace:*', '@angular/material': '1', bootstrap: '5' }, devDependencies: TOOLS }) };
const styleRun = (files) => keys(project({ ...BASE, ...STYLED, [BUTTON_CSS]: "@import './s.scss';\n", ...files }));
const S = 'src/ui/base/g/button/s.scss';
for (const [name, files] of [
  ['a mixin of a package under its namespace', { [S]: "@use '@angular/material' as mat;\n.a{ @include mat.theme($x); }\n" }],
  ['a function of a package under its default namespace', { [S]: "@use '@angular/material';\n.a{ b: material.define-theme($x); }\n" }],
  ['a mixin of a package imported into the one namespace', { [S]: "@import '~bootstrap/scss/mixins';\n.a{ @include button-variant($a, #{$b}); }\n" }],
  ['a mixin of a package imported by another stylesheet of the project', { [S]: '.a{ @include button-variant($a); }\n', 'design/style/vendor.scss': "@import 'bootstrap/scss/bootstrap';\n" }],
  ['a mixin of a package a stylesheet of the project forwards', { [S]: "@use './tools' as t;\n.a{ @include t.theme($x); }\n", 'src/ui/base/g/button/_tools.scss': "@forward '@angular/material';\n" }],
  ['a function of the project that loads nothing', { [S]: "@use './own' as o;\n.a{ @include o.pad($x); }\n", 'src/ui/base/g/button/_own.scss': '@mixin pad($x) { padding: $x; }\n' }],
]) {
  check(`UI-WEB-674 ${name} does not widen for a variable argument`, () => assert.strictEqual(styleRun(files).wholeOfStory, null));
}
for (const [name, files] of [
  ['image-set() with a variable', { [S]: '.a{ b: image-set($x); }\n' }],
  ['image-set() with a path put together', { [S]: '.a{ b: image-set("#{$d}/a.png" 1x); }\n' }],
  ['-webkit-image-set() with a custom property', { [S]: '.a{ b: -webkit-image-set(var(--a) 1x); }\n' }],
  ['image() with a variable', { [S]: '.a{ b: image($x); }\n' }],
  ['cross-fade() with a variable', { [S]: '.a{ b: cross-fade($x, white, 50%); }\n' }],
  ['url() inside a mixin of the project', { [S]: "@use './own' as o;\n.a{ @include o.icon($x); }\n", 'src/ui/base/g/button/_own.scss': '@mixin icon($x) { background: url($x); }\n' }],
  ['url() given to a mixin of a package', { [S]: "@use '@angular/material' as mat;\n.a{ @include mat.theme(url($x)); }\n" }],
  ['a function that nothing defines and no package brings', { [S]: '.a{ @include nowhere($x); }\n' }],
  ['a namespace no @use binds', { [S]: "@use '@angular/material' as mat;\n.a{ @include ghost.theme($x); }\n" }],
  ['a namespace of a stylesheet of the project that brings no package', { [S]: "@use './own' as o;\n.a{ @include o.gone($x); }\n", 'src/ui/base/g/button/_own.scss': '.b{}\n' }],
]) {
  check(`UI-WEB-674 ${name} widens`, () => assert.notStrictEqual(styleRun(files).wholeOfStory, null));
}
check('UI-WEB-674 a list that holds only literals and resolutions does not widen', () => {
  assert.strictEqual(styleRun({ [S]: '.a{ b: image-set("../other/a.png" 1x, url(../other/b.png) 2x, "../other/a.png" type("image/png")); c: cross-fade(url(../other/b.png), white, 50%); }\n', 'src/ui/base/g/other/a.png': 'a', 'src/ui/base/g/other/b.png': 'b' }).wholeOfStory, null);
});

check('UI-WEB-637 a computed path widens, a computed value of a plain function and of a mixin of the tree does not', () => {
  const run = (scss, extra = {}) => keys(project({ ...BASE, [BUTTON_CSS]: "@import './s.scss';\n", 'src/ui/base/g/button/s.scss': scss, ...extra })).wholeOfStory;
  for (const scss of ["@include meta.load-css($x);", ".a{ b: url('a' + 'b'); }", ".a{ b: url($x); }", ".a{ b: url(#{$x}/y.png); }", ".a{ @include lib.icon($name); }", ".a{ b: asset-of($name); }", '@import "a#{$b}";', ".a{ b: data-uri(@x); }"]) {
    assert.notStrictEqual(run(`${scss}\n`), null, scss);
  }
  for (const scss of [".a{ color: rgba($c, .5); width: math.div($a, 2); margin: calc(var(--x) * 2); }", "@mixin own($x) { width: $x; }\n.a{ @include own($y); }", "@function twice($x) { @return $x * 2; }\n.a{ width: twice($y); }", ".a:not(.b){ transform: translateX(-$x); }"]) {
    assert.strictEqual(run(`${scss}\n`), null, scss);
  }
});

widens('UI-WEB-638 a manifest of a folder whose entry is not there', { [BUTTON]: "import './panel';\n", [`${PANEL}/index.ts`]: 'export {};', [`${PANEL}/package.json`]: json({ main: 'dist/x.js' }) });
widens('UI-WEB-638 a manifest of a folder that cannot be read', { [BUTTON]: "import './panel';\n", [`${PANEL}/index.ts`]: 'export {};', [`${PANEL}/package.json`]: '{ nope' });
widens('UI-WEB-638 a manifest of a folder with a pattern entry', { [BUTTON]: "import './panel';\n", [`${PANEL}/index.ts`]: 'export {};', [`${PANEL}/package.json`]: json({ exports: { './*': './*.js' } }) });
widens('UI-WEB-634 a link of the preview head to nothing', { [HEAD]: '<link rel="stylesheet" href="./gone.css">' });
check('UI-WEB-633 a page that moves its base by xml:base has the whole tree in its key', () => {
  assert.notStrictEqual(keys(project({ ...BASE, [SAMPLE]: '<svg xml:base="../"></svg>' })).wholeOfSample, null);
});

// UI-WEB-653: only a glob form that is read completely closes the story list.
check('UI-WEB-653 the glob forms that close the story list, and those that leave it open', () => {
  const closed = (glob) => createKeyer({ root: project({ ...BASE, '.storybook/main.ts': MAIN.replace("'../src/**/*.stories.@(ts|tsx)'", JSON.stringify(glob)) }), env: {}, versions: VERSIONS }).stories().closed;
  for (const glob of ['../src/**/*.stories.tsx', '../src/**/*.stories.@(ts|tsx)', '../src/**/*.stories.{js,jsx,mjs,ts,tsx}', '../{src,lib}/**/*.stories.ts']) assert.strictEqual(closed(glob), true, glob);
  for (const glob of ['../src/**/@(*.stories.tsx|*.story.tsx)', '../src/**/*.@(mdx|stories.tsx)', '../src/**/*.stories.@(tsx|story.tsx)', '../src/**/*.stories.!(x)', '../src/**/*.stories.*', '../src/@(a|b.stories.ts)/*', '../src/**/*.stor?es.ts', '../src/**/{*.stories.tsx,*.story.tsx}']) assert.strictEqual(closed(glob), false, glob);
});

check('UI-WEB-653 the stories of the checkout, and whether others can be stories', () => {
  assert.deepStrictEqual(createKeyer({ root, env: {}, versions: VERSIONS }).stories(), { files: [STORY, OTHER], closed: true });
  const r = project({ ...BASE, '.storybook/main.ts': MAIN.replace("stories: ['../src/**/*.stories.@(ts|tsx)']", "stories: ['../src/**/*.@(mdx|stories.tsx)']") });
  assert.strictEqual(createKeyer({ root: r, env: {}, versions: VERSIONS }).stories().closed, false);
});

// An Angular workspace: the builder options name the styles and the assets.
const ANGULAR = {
  'package.json': json({ name: 'app', dependencies: { '@angular/core': '1' }, devDependencies: TOOLS }),
  'package-lock.json': '{}',
  '.claude/ui-linkage.json': json({ components: ['src/ui'] }),
  '.storybook/main.ts': "import type { StorybookConfig } from '@storybook/angular';\nconst config: StorybookConfig = { stories: ['../src/**/*.stories.ts'], framework: { name: '@storybook/angular', options: {} } };\nexport default config;\n",
  '.storybook/preview.ts': 'export default {};\n',
  'angular.json': json({
    projects: {
      app: {
        architect: {
          build: { builder: '@angular/build:application', options: { browser: 'src/main.ts', styles: ['src/styles.css'], assets: [{ glob: '**/*', input: 'public' }] }, configurations: { development: { fileReplacements: [{ replace: 'src/env.ts', with: 'src/env.dev.ts' }] } } },
          'build-storybook': { builder: '@storybook/angular:build-storybook', options: { configDir: '.storybook', browserTarget: 'app:build', compodoc: false, outputDir: 'storybook-static', styles: ['src/story.css'] } },
        },
      },
    },
  }),
  'src/styles.css': "@import './base.css';\n",
  'src/base.css': 'b{}',
  'src/story.css': 's{}',
  'src/env.ts': 'export {};',
  'src/env.dev.ts': 'export {};',
  'public/a.txt': 'a',
  'src/main.ts': 'export {};',
  'src/ui/base/g/b/b.stories.ts': "import './b';\n",
  'src/ui/base/g/b/b.ts': "import '@angular/core';\nexport const c = { templateUrl: './b.html', styleUrl: './b.css' };\n",
  'src/ui/base/g/b/b.html': '<img [src]="x">',
  'src/ui/base/g/b/b.css': 'p{}',
};
check('UI-WEB-637 the Angular set-up widens nothing, and its styles and assets are in every key', () => {
  const r = project(ANGULAR);
  const key = () => createKeyer({ root: r, env: {}, versions: VERSIONS }).story('src/ui/base/g/b/b.stories.ts', { storyId: 'b' });
  const a = key();
  assert.strictEqual(a.whole, null);
  for (const rel of ['src/styles.css', 'src/base.css', 'src/story.css', 'public/a.txt', 'angular.json', 'src/ui/base/g/b/b.html', 'src/ui/base/g/b/b.css']) {
    const old = fs.readFileSync(path.join(r, rel), 'utf8');
    write(r, rel, `${old} `);
    assert.notStrictEqual(key().key, a.key, rel);
    write(r, rel, old);
  }
  assert.strictEqual(key().key, a.key);
});
check('UI-WEB-637 Angular: a replacement counts where the replaced file is reached, the application entry nowhere', () => {
  const r = project({ ...ANGULAR, 'src/ui/base/g/c/c.stories.ts': "import './c';\n", 'src/ui/base/g/c/c.ts': "import '../../../../env';\n", 'src/env.ts': 'export {};', 'src/env.dev.ts': "import './only-dev';\n", 'src/only-dev.ts': 'export {};', 'src/main.ts': "import './only-main';\n", 'src/only-main.ts': 'export {};' });
  const take = () => {
    const k = createKeyer({ root: r, env: {}, versions: VERSIONS });
    return ['b', 'c'].map((n) => k.story(`src/ui/base/g/${n}/${n}.stories.ts`, { storyId: n }).key);
  };
  const changedBy = (rel) => {
    const a = take();
    const old = fs.readFileSync(path.join(r, rel), 'utf8');
    write(r, rel, `${old} `);
    const b = take();
    write(r, rel, old);
    return ['b', 'c'].filter((_, i) => a[i] !== b[i]);
  };
  for (const rel of ['src/env.ts', 'src/env.dev.ts', 'src/only-dev.ts']) assert.deepStrictEqual(changedBy(rel), ['c'], rel);
  for (const rel of ['src/main.ts', 'src/only-main.ts']) assert.deepStrictEqual(changedBy(rel), [], rel);
});

for (const [name, change] of [['an unknown builder', (w) => { w.architect.build.builder = 'custom:builder'; }], ['an unknown option', (w) => { w.architect.build.options.plugins = ['x']; }], ['an unknown option of a configuration', (w) => { w.architect.build.configurations.development.loader = {}; }]]) {
  check(`UI-WEB-637 Angular: ${name} puts the whole tree into every key`, () => {
    const workspace = JSON.parse(ANGULAR['angular.json']);
    change(workspace.projects.app);
    const k = createKeyer({ root: project({ ...ANGULAR, 'angular.json': json(workspace) }), env: {}, versions: VERSIONS });
    assert.notStrictEqual(k.story('src/ui/base/g/b/b.stories.ts', { storyId: 'b' }).whole, null);
  });
}

// UI-WEB-638: what the layers ship into a project widens nothing: the preview templates with the scripts of the layer they import.
const shipped = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', 'stack', ...rel.split('/')), 'utf8');
const SHIPPED_SCRIPTS = Object.fromEntries(['ui-pseudo-locale.js', 'ui-determinism.js', 'ui-board-reporter.js'].map((n) => [`.claude/stack/ui/tooling/${n}`, shipped(`ui/tooling/${n}`)]));
const DEFAULT = {
  ...SHIPPED_SCRIPTS,
  'package.json': json({ devDependencies: TOOLS }),
  'package-lock.json': '{}',
  '.claude/ui-linkage.json': json({ components: ['src/ui'] }),
  'design/style/tokens.css': ':root{}\n',
  'design/style/base.css': 'b{}\n',
  'src/ui/base/g/b/b.stories.tsx': "import './b';\n",
  'src/ui/base/g/b/b.tsx': "import './b.css';\nexport const b = 1;\n",
  'src/ui/base/g/b/b.css': '.b{}\n',
  'src/ui/base/g/b/design/samples/default.html': '<!doctype html><link rel="stylesheet" href="../../../../../../../design/style/tokens.css"><div data-ds="DS-B@1">b</div>\n',
};
for (const [name, files] of [
  ['React with Vite', { '.storybook/main.ts': shipped('react/templates/storybook-main.ts'), '.storybook/preview.ts': shipped('ui-web/templates/storybook-preview.ts') }],
  ['Angular', {
    '.storybook/main.ts': ANGULAR['.storybook/main.ts'],
    '.storybook/preview.ts': shipped('angular/templates/storybook-preview.ts'),
    'angular.json': json({ projects: { app: { architect: { build: { builder: '@angular/build:application', options: {} }, 'build-storybook': JSON.parse(shipped('angular/templates/storybook-target.json')) } } } }),
  }],
]) {
  check(`UI-WEB-637 UI-WEB-638 a default project of ${name} has no key that holds the whole tree`, () => {
    const k = createKeyer({ root: project({ ...DEFAULT, ...files }), env: {}, versions: VERSIONS });
    assert.strictEqual(k.story('src/ui/base/g/b/b.stories.tsx', { storyId: 'b' }).whole, null);
    assert.strictEqual(k.sample('src/ui/base/g/b/design/samples/default.html', { id: 'DS-B' }).whole, null);
    assert.strictEqual(k.firstWhole(), null);
    assert.strictEqual(k.unusable, null);
  });
}

// UI-WEB-678: `exports` and `imports` of the manifest of the application and of the repository root act on a specifier that widens by
// itself, so a library that exports its built output keeps a narrow key.
const manifestWith = (extra) => json({ ...JSON.parse(BASE['package.json']), ...extra });
// The application in a folder of the repository: the manifest of the repository root above the one of the application.
const inFolder = (extra, button = '') => ({
  '.claude/project-layout.json': json({ appRoot: 'web' }),
  '.claude/ui-linkage.json': BASE['.claude/ui-linkage.json'],
  'package.json': json({ name: 'top', private: true, ...extra.top }),
  'package-lock.json': BASE['package-lock.json'],
  '.gitignore': 'dist/\nnode_modules/\n',
  'web/package.json': json({ name: 'ui-lib', dependencies: { react: '1.0.0' }, devDependencies: TOOLS, ...extra.app }),
  'web/.storybook/main.ts': MAIN.replace("staticDirs: ['../assets'],", ''),
  'web/src/ui/base/g/b/b.stories.tsx': "import './b';\n",
  'web/src/ui/base/g/b/b.tsx': `${button}export const b = 1;\n`,
  'web/src/ui/base/g/other/other.ts': 'export const o = 1;\n',
  'web/src/index.ts': 'export const i = 1;\n',
});
const folderStory = (files) => {
  const r = project(files);
  const key = () => createKeyer({ root: path.join(r, 'web'), env: {}, versions: VERSIONS }).story('web/src/ui/base/g/b/b.stories.tsx', { storyId: 'b' });
  return { r, key };
};
const BUILT = { '.': { import: './dist/index.js' }, './styles.css': './dist/style.css' };
for (const [name, extra] of [
  ['`exports` of built output', { exports: BUILT }],
  ['`exports` with a pattern', { exports: { './*': './src/ui/*' } }],
  ['`imports` that names a missing file and is never used', { imports: { '#gen': './dist/gen.js', '#p/*': './src/*' } }],
]) {
  check(`UI-WEB-678 ${name} in the manifest of the root widens nothing`, () => {
    const r = project({ ...BASE, 'package.json': manifestWith(extra) });
    const first = keys(r);
    assert.strictEqual(first.wholeOfStory, null);
    write(r, 'src/ui/base/g/other/other.css', '.o{a:b}\n');
    assert.strictEqual(keys(r).story, first.story);
  });
  for (const [where, at] of [['the application in a folder', 'app'], ['the repository root above it', 'top']]) {
    check(`UI-WEB-678 ${name} in the manifest of ${where} widens nothing`, () => {
      const { r, key } = folderStory(inFolder({ [at]: extra }));
      const first = key();
      assert.strictEqual(first.whole, null);
      write(r, 'web/src/ui/base/g/other/other.ts', 'export const o = 2;\n');
      assert.strictEqual(key().key, first.key);
    });
  }
}
widens('UI-WEB-678 an import of the root package by its own name, with `exports` of built output', { 'package.json': manifestWith({ exports: BUILT }), [BUTTON]: "import 'app';\n" });
widens('UI-WEB-678 a `#` import, with `imports` in the manifest of the root', { 'package.json': manifestWith({ imports: { '#gen': './src/ui/base/g/other/other.tsx' } }), [BUTTON]: "import '#gen';\n" });
check('UI-WEB-636 UI-WEB-678 an import of the application in a folder by its own name takes the whole package', () => {
  const { r, key } = folderStory(inFolder({ app: { exports: { '.': './src/index.ts', './*': './src/ui/*' } } }, "import 'ui-lib';\n"));
  const first = key();
  write(r, 'web/src/ui/base/g/other/other.ts', 'export const o = 2;\n');
  assert.notStrictEqual(key().key, first.key);
});
check('UI-WEB-636 UI-WEB-678 an import of the application in a folder by its own name, with `exports` of built output, widens', () => {
  const { key } = folderStory(inFolder({ app: { exports: BUILT } }, "import 'ui-lib';\n"));
  assert.ok(key().whole !== null);
});

// UI-WEB-676: a name declared with `declare` is the global one, and a parameter is local in its own function only.
const CONTEXT = "export const s = require.context<string>('./set', false);";
for (const [name, code] of [
  ['`declare const require`', `declare const require: any;\n${CONTEXT}`],
  ['`declare let module`', 'declare let module: any;\nexport const m = module.hot;'],
  ['`declare function module`', 'declare function module(n: string): any;\nexport const m = module.hot;'],
  ['a `declare global` block', `declare global { interface W {} var require: any; }\n${CONTEXT}`],
  ['`declare module` of a pattern', "declare module '*.svg';\nexport const m = module.hot;"],
  ['a parameter of another arrow function', `export const f = (require) => require;\n${CONTEXT}`],
  ['a parameter of another function with a body', `export const f = require => { return 1; };\n${CONTEXT}`],
  ['a use after the arrow function on its own line', `export const f = require => 1\n${CONTEXT}`],
  ['a use after the arrow function in a list', `export const f = [require => 1, require.context('./set')];`],
]) {
  widens(`UI-WEB-676 ${name}`, { [BUTTON]: `${code}\n` });
}
for (const [name, code] of [
  ['a parameter in its own expression', 'export const ids = list.map((module) => module.name + module.other);'],
  ['a parameter in its own body', 'export const ids = list.map(module => { if (module) { return module.name; } return module.other; });'],
]) {
  check(`UI-WEB-676 ${name} widens nothing`, () => {
    assert.strictEqual(keys(project({ ...BASE, [BUTTON]: `${code}\n` })).wholeOfStory, null);
  });
}

// UI-WEB-676: a configuration script of the project may ask where it is.
for (const member of ['url', 'dirname', 'filename']) {
  check(`UI-WEB-676 import.meta.${member} of a configuration script widens nothing`, () => {
    const r = project({ ...BASE, 'vite.config.ts': VITE.replace('plugins:', `test: { root: import.meta.${member} },\n  plugins:`) });
    assert.strictEqual(keys(r).wholeOfStory, null);
  });
  widens(`UI-WEB-676 import.meta.${member} of a script that is no configuration`, { [BUTTON]: `export const at = import.meta.${member};\n` });
}
widens('UI-WEB-676 another member of import.meta in a configuration script', { 'vite.config.ts': VITE.replace('plugins:', 'test: { root: import.meta.other },\n  plugins:') });

// UI-WEB-677: metadata that is not an object written in place may name anything.
for (const [name, code] of [
  ['spread first', "@Component({ ...base, selector: 'a' })\nexport class C {}"],
  ['spread last', "@Component({ selector: 'a', ...base })\nexport class C {}"],
  ['passed as a variable', '@Component(meta)\nexport class C {}'],
  ['made by a call', '@Component(metaOf("a"))\nexport class C {}'],
]) {
  widens(`UI-WEB-677 component metadata ${name}`, { [BUTTON]: `${code}\n` });
}
check('UI-WEB-677 a spread inside a value of the metadata widens nothing', () => {
  const code = "@Component({ selector: 'a', imports: [...SHARED], host: { ...HOST } })\nexport class C {}\n@Component({})\nexport class D {}\n";
  assert.strictEqual(keys(project({ ...BASE, [BUTTON]: code })).wholeOfStory, null);
});

// ---------------------------------------------------------------------------
// The differential run: random projects, random changes. What a render loads is written down by the generator as it writes each
// reference, so the truth does not come from the walk under test.
// ---------------------------------------------------------------------------

let seed = 20261226;
const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };

const rel = (from, to) => { const r = path.posix.relative(path.posix.dirname(from), to); return r.startsWith('.') ? r : `./${r}`; };
const SCRIPT_FORMS = [
  (s) => `import '${s}';`, (s) => `import x from '${s}';`, (s) => `export * from '${s}';`, (s) => `export { a } from "${s}";`,
  (s) => `const y = require('${s}');`, (s) => `const z = () => import('${s}');`, (s) => `import {\n  a, // it's one\n  b,\n} from\n  '${s}';`,
];

function generate() {
  const files = { ...ANGULAR, 'angular.json': ANGULAR['angular.json'] };
  const truth = new Map();
  const names = (ext, n) => Array.from({ length: n }, (_, i) => `src/ui/base/g${random(3)}/${ext}${i}.${ext}`);
  const scripts = names('ts', 14);
  const styles = names('scss', 8);
  const images = names('png', 6);
  const pages = Array.from({ length: 4 }, (_, i) => `src/ui/base/g0/design/samples/s${i}.html`);
  const stories = Array.from({ length: 5 }, (_, i) => `src/ui/base/g1/c${i}.stories.ts`);
  const pick = (list) => list[random(list.length)];
  const refs = (from) => { const set = new Set(); truth.set(from, set); return set; };
  for (const image of images) { files[image] = 'i'; refs(image); }
  // Files whose names a bundler decodes or cuts, and the forms that name them.
  const spaced = Array.from({ length: 3 }, (_, i) => `src/ui/base/g${random(3)}/my pic ${i}.png`);
  for (const image of spaced) { files[image] = 'i'; refs(image); }
  const spelled = (from, to) => { const r = rel(from, to); return pick([r, r.replace(/ /g, '%20'), `${r}?v=${random(9)}`, `${r.replace(/ /g, '%20')}#f`]); };
  // A reference in a form of its own making: the quotes, the blanks and what stands around the path are random.
  const q = (t) => (random(2) === 0 ? `"${t}"` : `'${t}'`);
  const blank = () => pick(['', ' ', '  ', '\n  ']);
  const word = () => `${pick(['a', 'b', 'load', 'ref', 'x-y'])}${random(9)}`;
  const STYLE_FORMS = [
    (t) => `@${word()} ${q(t)};`, (t) => `.a { --${word()}:${blank()}${q(t)}; }`, (t) => `@value ${word()} from${blank() || ' '}${q(t)};`,
    (t) => `:import(${blank()}${q(t)}${blank()}) { a: b; }`, (t) => `.a { @include meta.load-css(${q(t)}); }`, (t) => `.a { b: data-uri(${q(t)}); }`,
    (t) => `.a { b: image(${blank()}${q(t)}); }`, (t) => `@media (x: ${q(t)}) { .a { c: d } }`, (t) => `.a { b: src(${q(t)}); }`,
  ];
  const PAGE_FORMS = [
    (t) => `<div data-${word()}=${q(t)}></div>`, (t) => `<div data-${word()}=${t}></div>`, (t) => `<${word()} ${word()}${blank() || ' '}=${blank()}${q(t)}>`,
    (t) => `<a href=${q(t)}>x</a>`, (t) => `<div data-x="{'p': '${t}'}"></div>`, (t) => `<style>.a{ --p: ${q(t)} }</style>`, (t) => `<link ${word()} href=${q(t)}>`,
  ];
  for (const style of styles) {
    const set = refs(style);
    let text = '';
    for (let i = 0; i < 2; i++) {
      const target = random(2) === 0 ? pick(styles) : pick(images);
      set.add(target);
      if (target.endsWith('.png')) text += random(2) === 0 ? `.a { background: url(${rel(style, target)}); }\n` : `.b { mask: url('${rel(style, target)}'); }\n`;
      else text += random(2) === 0 ? `@import '${rel(style, target)}';\n` : `@use "${rel(style, target).replace(/\.scss$/, '')}" as u${i};\n`;
    }
    const extra = pick([...styles, ...images]);
    set.add(extra);
    const odd = pick(spaced);
    set.add(odd);
    files[style] = `/* url(nowhere.png) */\n${text}${pick(STYLE_FORMS)(rel(style, extra))}\n.s { c: url("${spelled(style, odd)}"); }\n`;
  }
  const comment = () => pick(['', ' ', ' /* c */ ', '\n  ']);
  // A script form and whether it loads its target by name or widens; both must move the key.
  const LOADS = [
    (s) => `export const a = require${comment()}('${s}');`, (s) => `export const b = import${comment()}('${s}');`,
    (s) => `export const c = require.resolve(${comment()}'${s}');`, (s) => `import${comment()}'${s}';`,
  ];
  const INLINE = [
    (s) => `export const s${random(99)} = css\`@import${pick([' ', ''])}'${s}';\`;`, (s) => `export const t${random(99)} = { styles: [\`@use '${s}';\`] };`,
    (s) => `export const u${random(99)} = { styles: '@forward "${s}";' };`, (s) => `export const v${random(99)} = html\`<style>@import "${s}";</style>\`;`,
    (s) => `export const w${random(99)} = { template: "<style>@import '${s}';</style>" };`,
  ];
  // A map of a manifest beside the scripts of a folder: where the key file is reached, the value file is loaded.
  const maps = new Map();
  for (const script of scripts) {
    const folder = path.posix.dirname(script);
    if (maps.has(folder) || random(2) === 0) continue;
    const swap = `${folder}/swap${random(9)}.js`;
    files[swap] = 'export {};\n';
    refs(swap);
    maps.set(folder, { from: script, to: swap });
    files[`${folder}/package.json`] = json({ [pick(['browser', 'alias', 'exports', 'imports'])]: { [`./${path.posix.basename(script)}`]: `./${path.posix.basename(swap)}` } });
  }
  for (const script of scripts) {
    const set = refs(script);
    let text = "// import './commented-out';\n";
    const swapped = maps.get(path.posix.dirname(script));
    if (swapped !== undefined && swapped.from === script) set.add(swapped.to);
    const extra = random(3);
    if (extra === 0) { const t = pick(spaced); set.add(t); text += `export const p = new URL('${spelled(script, t).replace(/\?.*|#.*/, '')}', import.meta.url);\n`; }
    if (extra === 1) { const t = pick(styles); set.add(t); text += `${pick(INLINE)(rel(script, t))}\n`; }
    if (extra === 2) { const t = pick(scripts); set.add(t); text += `${pick(LOADS)(rel(script, t).replace(/\.ts$/, ''))}\n`; }
    for (let i = 0; i < 2; i++) {
      const kind = random(5);
      if (kind === 0) { const t = pick(styles); set.add(t); text += `export const s${i} = { styleUrls: ['${rel(script, t)}'] };\n`; } else if (kind === 1) { const t = pick(images); set.add(t); text += `export const u${i} = new URL('${rel(script, t)}', import.meta.url);\n`; } else {
        const t = pick(scripts);
        set.add(t);
        text += `${pick(SCRIPT_FORMS)(rel(script, t).replace(/\.ts$/, ''))}\n`;
      }
    }
    files[script] = text;
  }
  for (const story of stories) {
    const t = pick(scripts);
    refs(story).add(t);
    files[story] = `import '${rel(story, t).replace(/\.ts$/, '')}';\n`;
  }
  for (const page of pages) {
    const set = refs(page);
    let text = '<!doctype html>\n';
    for (let i = 0; i < 3; i++) {
      const style = random(2) === 0;
      const t = style ? pick(styles) : pick(images);
      set.add(t);
      text += style ? `<link rel="stylesheet" href="${rel(page, t)}">\n` : random(2) === 0 ? `<img src="${rel(page, t)}">\n` : `<div style="background:url(${rel(page, t)})"></div>\n`;
    }
    const extra = pick([...styles, ...images]);
    set.add(extra);
    files[page] = `${text}${pick(PAGE_FORMS)(rel(page, extra))}\n`;
  }
  // The head of the preview is in every key: what it names moves every one.
  const headed = pick(styles);
  files['.storybook/preview-head.html'] = `${pick([(t) => `<style>@import ${q(t)};</style>`, (t) => `<link rel="stylesheet" href=${q(t)}>`, (t) => `<link href=${q(`/${t.slice(3)}`)}>`])(`../${headed}`)}\n`;
  refs('.storybook/preview-head.html').add(headed);
  return { files, truth, head: '.storybook/preview-head.html', renders: [...stories.map((f) => ({ f, story: true })), ...pages.map((f) => ({ f, story: false }))] };
}

const reach = (truth, from) => {
  const seen = new Set([from]);
  for (const f of seen) for (const t of truth.get(f) || []) seen.add(t);
  return seen;
};

check('UI-WEB-631 a random change changes the key of every render that loads the file', () => {
  let held = 0;
  let kept = 0;
  for (let round = 0; round < 6; round++) {
    const { files, truth, head, renders } = generate();
    const r = project(files);
    const take = () => {
      const k = createKeyer({ root: r, env: {}, versions: VERSIONS });
      return renders.map(({ f, story }) => (story ? k.story(f, { storyId: f }) : k.sample(f, { id: f })));
    };
    const first = take();
    first.forEach((x, i) => assert.strictEqual(x.whole, null, `round ${round}: ${renders[i].f}: ${x.whole}`));
    for (let m = 0; m < 8; m++) {
      const all = [...truth.keys()];
      const changed = all[random(all.length)];
      const old = files[changed];
      write(r, changed, `${old}\n `);
      take().forEach((x, i) => {
        if (reach(truth, renders[i].f).has(changed) || reach(truth, head).has(changed)) {
          held++;
          assert.notStrictEqual(x.key, first[i].key, `round ${round}: ${changed} is loaded by ${renders[i].f} and its key stayed`);
        } else if (x.key === first[i].key) kept++;
      });
      write(r, changed, old);
    }
  }
  assert.ok(held > 40 && kept > 10, `the run says too little: ${held} loaded, ${kept} kept`);
});

if (failures.length > 0) {
  console.error(failures.join('\n'));
  console.error(`ui-web-shot-key: ${failures.length} of ${count} cases failed`);
  process.exit(1);
}
reached();
console.log(`OK: ui-web-shot-key — ${count} cases: every input of the key both ways, what widens it, the two known set-ups, a differential run`);
