// tests/lib/ui-board-incremental-cases.cjs — the cases of tests/ui-board-incremental.test.sh (facts UI-BRD-51 to UI-BRD-54, UI-BRD-58, UI-BRD-59, UI-BRD-64, UI-BRD-65, UI-BRD-66, UI-BRD-67, UI-BRD-68, UI-BRD-69, and UI-BRD-24 as the
// lookup reads with a cache): the board generator stack/ui/tooling/ui-board.cjs is RUN with `--story-cache` on fixture projects that are real
// git repositories made here, over a stand-in Storybook index, with the headless browser replaced by tests/lib/ui-board-browser-stub.cjs, whose log
// names every story the board opened. The case that matters is UI-BRD-54: for each kind of change (a changed story file, a removed story, an added
// one, an uncommitted edit, an untracked file) the output tree of the incremental build is compared byte for byte with the output tree of a full
// build of a copy of the same repository, and the stories opened are the ones UI-BRD-52 names. Then every reason for a full lookup of UI-BRD-53, and
// a git that fails (exit 2). Node core only, plus `git` on PATH. No real browser, no network.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const SCRIPT = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const STUB = path.join(__dirname, 'ui-board-browser-stub.cjs');
const P = Object.fromEntries(Object.entries(fx.ENT).map(([k, e]) => [k, e.dir]));
const TIME = '2026-12-02T10:20:30Z';
const CACHE = 'cache/story-map.json';
const FORMAT = 'ui-board-story-cache/1';
const ANY_REASON = /^ui-board: story cache not used, every story is looked up: .+\n$/;
const REPO = path.join(__dirname, '..', '..');
const { fingerprint } = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-board-story-cache.cjs'));

// ---------------------------------------------------------------------------------------------------------------------------
// git, for the fixtures only: the identity is inline and no configuration of the machine is read
// ---------------------------------------------------------------------------------------------------------------------------
const GIT_ENV = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: path.join(__dirname, 'no-such-gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
});
function git(cwd, ...args) {
  const r = cp.spawnSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV });
  if (r.error || r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${r.error ? r.error.message : r.stderr}`);
  return r.stdout.trim();
}
const commitAll = (repo, message) => { git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', message); };

// ---------------------------------------------------------------------------------------------------------------------------
// the project: the ten entities of the fixture, a story file for some of them, the files every story depends on, and a built Storybook
// ---------------------------------------------------------------------------------------------------------------------------
const FILE = {
  dup: 'src/dup.stories.ts',
  button: `${P.button}/button.stories.ts`,
  field: `${P.field}/field.stories.ts`,
  home: `${P.home}/home.stories.ts`,
  icon: `${P.icon}/icon.stories.ts`,
  plain: 'src/plain.stories.ts',
  shape: 'src/shape.stories.ts',
  ws: 'src/ws.stories.ts',
};
// [story id, story file, the parameters the story shows]. a-dup--disabled comes first by id, so it wins the state `disabled` of the button
// while button--disabled names it too; when button--disabled stops naming it the cached a-dup--disabled is still the one that wins.
const BASE = [
  ['a-dup--disabled', FILE.dup, { ds: 'DS-BUTTON', state: 'disabled' }],
  ['button--default', FILE.button, { ds: 'DS-BUTTON', state: 'default' }],
  ['button--disabled', FILE.button, { ds: 'DS-BUTTON', state: 'disabled' }],
  ['field--default', FILE.field, { ds: 'DS-FIELD', state: 'default' }],
  ['home--default', FILE.home, { screen: P.home, state: 'default' }],
  ['icon--no-state', FILE.icon, { ds: 'DS-ICON' }],
  ['plain--story', FILE.plain, {}],
  // imports a helper module and no component; the field component imports the same helper (the shape of the review of UI-BRD-52)
  ['shape--default', FILE.shape, {}],
  // imports a package of the project itself by its bare name (UI-BRD-64)
  ['ws--default', FILE.ws, {}],
];
// The component each story file stands for, and the shared module the button and its stories import.
const COMPONENT_OF = {
  [FILE.dup]: fx.ENT.button, [FILE.button]: fx.ENT.button, [FILE.field]: fx.ENT.field, [FILE.home]: fx.ENT.home, [FILE.icon]: fx.ENT.icon, [FILE.plain]: fx.ENT.toggle,
};
const SHARED_MODULE = 'src/shared/params.ts';
const HELPER = 'src/shared/helper.ts';
const SUMMARY_ONLY = 'src/shared/summary-only.ts';
const IDS = BASE.map((s) => s[0]).sort();
// What every story depends on besides its own file (UI-BRD-53), as files of the project.
const SHARED = {
  '.storybook/main.ts': 'export default {};\n',
  'projects/app/.storybook/preview.ts': 'export default {};\n',
  '.claude/stack/ui-web/templates/preview.ts': 'export const preview = 1;\n',
  '.claude/stack/angular/templates/preview.ts': 'export const preview = 2;\n',
  '.claude/stack/zz-platform/templates/preview.ts': 'export const preview = 3;\n',
  'package-lock.json': '{}\n',
  'pnpm-lock.yaml': 'lockfileVersion: 1\n',
  'yarn.lock': '# yarn\n',
  'package.json': '{"name":"x"}\n',
  'projects/app/package.json': '{"name":"y"}\n',
  'docs/readme.md': 'notes\n',
  // the TypeScript configuration and a file it extends (UI-BRD-67), and a package of the project itself
  'tsconfig.json': '{ "extends": "./config/ts-base.json" }\n',
  'config/ts-base.json': '{ "compilerOptions": {} }\n',
  'config/other.json': '{}\n',
  'packages/ids/package.json': '{ "name": "@scope/ids", "main": "src/index.ts" }\n',
  'packages/ids/src/index.ts': 'export const IDS = 1;\n',
};

// The stand-in Storybook of a model: the index with the entries in the given order, and the files a copy keeps byte for byte.
function writeStorybook(root, stories) {
  const entries = {};
  stories.forEach(([id, file], i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: `./${file}` }; });
  entries.d0 = { id: 'zz--docs', type: 'docs', name: 'Docs', importPath: './zz.mdx' };
  put(root, 'storybook-static/index.json', { v: 5, entries });
  put(root, 'storybook-static/iframe.html', '<!doctype html><title>storybook</title>\n');
}

function project() {
  const root = tmp('ui-board-incremental');
  fx.build(root, 'web');
  put(root, '.gitignore', 'storybook-static/\nui-board/\ncache/\nnode_modules/\n');
  put(root, 'src/shared/orphan.ts', 'export const ORPHAN = 1;\n');
  put(root, HELPER, 'export const HELPER = 1;\n');
  put(root, SUMMARY_ONLY, 'export const SUMMARY_ONLY = 1;\n');
  for (const [f, text] of Object.entries(SHARED)) put(root, f, text);
  // A story file imports the component it stands for, as a real one does: the import closure of a story (UI-BRD-64) is made of those imports.
  // The button and its stories also import one shared module, a helper that a change can touch without touching a story file.
  put(root, SHARED_MODULE, "export const BUTTON_ID = 'DS-BUTTON';\n");
  const importOf = (from, to) => { const r = path.posix.relative(path.posix.dirname(from), to); return r.startsWith('.') ? r : `./${r}`; };
  for (const [f, e] of Object.entries(COMPONENT_OF)) {
    put(root, f, `import { ${e.comp}Component } from '${importOf(f, `${e.dir}/${e.name}.component`)}';\n${e === fx.ENT.button ? `import { BUTTON_ID } from '${importOf(f, SHARED_MODULE.replace(/\.ts$/, ''))}';\n` : ''}export default {};\n`);
  }
  put(root, FILE.ws, "import { ToggleComponent } from './ui/base/inputs/toggle/toggle.component';\nimport { IDS } from '@scope/ids';\nexport default {};\n");
  put(root, FILE.shape, `import { HELPER } from '${importOf(FILE.shape, HELPER.replace(/\.ts$/, ''))}';\nexport default {};\n`);
  // A component is a file that declares the element it implements (the linkage map the verdict is made from); the screen is none. The field
  // component imports the helper the shape story imports, and the summary component (no story imports it) a module of its own.
  const importsOfComponent = (e) => (e === fx.ENT.button ? [SHARED_MODULE] : e === fx.ENT.field ? [HELPER] : e === fx.ENT.summary ? [SUMMARY_ONLY] : []);
  for (const e of [fx.ENT.button, fx.ENT.icon, fx.ENT.toggle, fx.ENT.field, fx.ENT.summary]) {
    const file = `${e.dir}/${e.name}.component.ts`;
    const own = fs.readFileSync(path.join(root, ...file.split('/')), 'utf8');
    const imports = importsOfComponent(e).map((m) => `import '${importOf(file, m.replace(/\.ts$/, ''))}';\n`).join('');
    put(root, file, `${imports}// implements ${e.id}@1\n${own}`);
  }
  writeStorybook(root, BASE);
  git(root, 'init', '-q');
  commitAll(root, 'base');
  return root;
}

// ---------------------------------------------------------------------------------------------------------------------------
// the board, run
// ---------------------------------------------------------------------------------------------------------------------------
const tableOf = (stories) => Object.fromEntries(stories.map(([id, , params]) => [id, params]));
// `opts.launchFail` makes the stand-in browser refuse to start, which proves that no browser was needed; `cache` is a path or null.
function board(root, stories, cache, opts, ...extra) {
  const o = opts || {};
  // A CI job starts from a checkout, where the board of an earlier run is not: its copied design files would be read as entities of the project.
  fs.rmSync(path.join(root, 'ui-board'), { recursive: true, force: true });
  const dir = tmp('ui-board-incremental-run');
  const log = path.join(dir, 'opened.txt');
  const file = path.join(dir, 'stub.json');
  const settleLog = path.join(dir, 'settled.txt');
  const previewLog = path.join(dir, 'previews.txt');
  const waitLog = path.join(dir, 'waits.txt');
  // `opts.oneCall` is the preview the stand-in browser offers (its header): absent, a preview with no one-call read, which is a test of the fallback lookup.
  fs.writeFileSync(file, JSON.stringify({ stories: tableOf(stories), log, settleLog, previewLog, waitLog, oneCall: o.oneCall, launchFail: o.launchFail === true }));
  // `opts.layers` runs the board of a copy of the layers (a directory that holds stack/ui and stack/ui-web) instead of this repository's.
  const script = o.layers ? path.join(o.layers, 'stack', 'ui', 'tooling', 'ui-board.cjs') : SCRIPT;
  const args = ['--require', STUB, script, '--root', root, 'build', '--build-time', TIME, '--storybook', 'storybook-static', ...(cache === null ? [] : ['--story-cache', cache]), ...extra];
  const r = cp.spawnSync(process.execPath, args, { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { GIT_CONFIG_GLOBAL: GIT_ENV.GIT_CONFIG_GLOBAL, UI_BOARD_STUB: file }, o.layers ? { UI_BOARD_STUB_LAYERS: o.layers } : {}) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, waits: fs.existsSync(waitLog) ? fs.readFileSync(waitLog, 'utf8').split('\n').filter((l) => l !== '') : [], previews: fs.existsSync(previewLog) ? fs.readFileSync(previewLog, 'utf8').split('\n').filter((l) => l !== '').length : 0, opened: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l !== '') : [], settled: fs.existsSync(settleLog) ? fs.readFileSync(settleLog, 'utf8').split('\n').filter((l) => l !== '').length : 0, out: path.join(root, 'ui-board') };
}
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function snap(dir) {
  const out = {};
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child); else out[child] = hash(fs.readFileSync(path.join(dir, child)));
    }
  };
  visit('');
  return JSON.stringify(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}
const readCache = (root) => fs.readFileSync(path.join(root, ...CACHE.split('/')), 'utf8');
const sorted = (ids) => [...ids].sort();

// A project with its first build done: the cache of the base commit exists.
function warm() {
  const root = project();
  const first = board(root, BASE, CACHE);
  eq('UI-BRD-51 the first build with an empty cache path exits 0', 0, first.status);
  eq('UI-BRD-24 UI-BRD-53 and looks up every story, in byte order of the id', JSON.stringify(IDS), JSON.stringify(first.opened));
  return root;
}

// An incremental build in `root` and a full build of a copy of it (no cache), over the same stories. The output trees must be byte for byte
// the same (UI-BRD-54). Returns both runs. `expectOpened` is what the incremental build must have opened.
function compare(label, root, stories, expectOpened, opts) {
  // The index is the one of the stories of this build; git ignores it, so it is no change of its own.
  writeStorybook(root, stories);
  const copy = tmp('ui-board-incremental-copy');
  fs.rmSync(copy, { recursive: true, force: true });
  fs.cpSync(root, copy, { recursive: true });
  fs.rmSync(path.join(copy, 'ui-board'), { recursive: true, force: true });
  fs.rmSync(path.join(copy, 'cache'), { recursive: true, force: true });
  const inc = board(root, stories, CACHE, opts);
  const full = board(copy, stories, null);
  eq(`UI-BRD-54 ${label}: the incremental build exits 0`, `0 ${inc.stderr}`, `${inc.status} ${inc.stderr}`);
  eq(`UI-BRD-54 ${label}: the full build exits 0`, `0 ${full.stderr}`, `${full.status} ${full.stderr}`);
  eq(`UI-BRD-54 UI-BRD-3 ${label}: the same last line`, full.stdout, inc.stdout);
  eq(`UI-BRD-56 UI-BRD-24 ${label}: the lookup, with the cache or without, waits for no font, image or quiet page: it takes only the three story values`, 0, inc.settled + full.settled);
  // A build that uses the cache says nothing about it; one that does not says why, in fallsBack().
  if (expectOpened.length < stories.length) check(`UI-BRD-66 ${label}: no word about the cache when it is used`, inc.stderr === '', JSON.stringify(inc.stderr));
  eq(`UI-BRD-52 ${label}: the stories opened`, JSON.stringify(expectOpened), JSON.stringify(inc.opened));
  eq(`UI-BRD-54 ${label}: the full build opens every story`, JSON.stringify(sorted(stories.map((s) => s[0]))), JSON.stringify(full.opened));
  eq(`UI-BRD-54 UI-BRD-16 ${label}: the output tree of the incremental build is byte-identical to the full build's`, snap(full.out), snap(inc.out));
  // The cache the incremental build left is the cache a full build writes for the same stories and commit (UI-BRD-51).
  const fresh = board(copy, stories, CACHE);
  eq(`UI-BRD-51 UI-BRD-53 ${label}: the cache after the incremental build is the one a full lookup writes`, readCache(copy), readCache(root));
  return { inc, full, fresh };
}

const replaceStory = (stories, id, edit) => stories.map((s) => (s[0] === id ? edit(s) : s));
const append = (root, f) => fs.appendFileSync(path.join(root, ...f.split('/')), '// changed\n');

// ---------------------------------------------------------------------------------------------------------------------------
// the cache file (UI-BRD-51)
// ---------------------------------------------------------------------------------------------------------------------------
{
  const root = warm();
  const head = git(root, 'rev-parse', 'HEAD');
  const expected = `${JSON.stringify({ format: FORMAT, commit: head, fingerprint: fingerprint(), stories: [
    ['a-dup--disabled', ['element', 'DS-BUTTON', 'disabled']],
    ['button--default', ['element', 'DS-BUTTON', 'default']],
    ['button--disabled', ['element', 'DS-BUTTON', 'disabled']],
    ['field--default', ['element', 'DS-FIELD', 'default']],
    ['home--default', ['screen', P.home, 'default']],
    ['icon--no-state', null],
    ['plain--story', null],
    ['shape--default', null],
    ['ws--default', null],
  ] })}\n`;
  eq('UI-BRD-51 the cache holds the marker, the commit and the entity state of every story by id in byte order, a docs entry none, and nothing else', expected, readCache(root));
  eq('UI-BRD-51 the commit of the cache is the one git rev-parse HEAD prints', head, JSON.parse(readCache(root)).commit);
  check('UI-BRD-51 the cache names no path of the host', !readCache(root).includes(root.replace(/\\/g, '/')) && !readCache(root).includes(root));

  const nocache = tmp('ui-board-incremental-nocache');
  fs.rmSync(nocache, { recursive: true, force: true });
  fs.cpSync(root, nocache, { recursive: true });
  fs.rmSync(path.join(nocache, 'cache'), { recursive: true, force: true });
  fs.rmSync(path.join(nocache, 'ui-board'), { recursive: true, force: true });
  const plain = board(nocache, BASE, null);
  eq('UI-BRD-51 a build without --story-cache exits 0 and looks up every story', JSON.stringify([0, IDS]), JSON.stringify([plain.status, plain.opened]));
  check('UI-BRD-51 and writes no cache file', !fs.existsSync(path.join(nocache, 'cache')));
  eq('UI-BRD-66 and says nothing about a cache on standard error, which was not asked for', '', plain.stderr);
  eq('UI-BRD-54 the cache is no input of the build: the tree written with a cache is the tree written without', snap(plain.out), snap(path.join(root, 'ui-board')));
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-52, UI-BRD-54: an incremental build is the full build, for every kind of change
// ---------------------------------------------------------------------------------------------------------------------------
{
  // a changed story file: one story stops naming its state, so the cached story with the same state wins, judged against every other story
  const root = warm();
  append(root, FILE.button);
  commitAll(root, 'change the button stories');
  const stories = replaceStory(replaceStory(BASE, 'button--disabled', (s) => [s[0], s[1], { ds: 'DS-BUTTON' }]), 'button--default', (s) => [s[0], s[1], { ds: 'DS-BUTTON', state: 'default', screen: 'ignored' }]);
  // Only the two stories of the changed file are looked up again: the dup story reaches the button component, not the button story file (UI-BRD-52).
  const r = compare('a changed story file', root, stories, ['button--default', 'button--disabled']);
  const button = fs.readFileSync(path.join(root, 'ui-board', 'entities', `${P.button}.html`), 'utf8');
  check('UI-BRD-52 the cached story a-dup--disabled is judged against the looked-up ones: it is now the story of the disabled state', button.includes('id=a-dup--disabled'), 'no frame onto a-dup--disabled');
  check('UI-BRD-24 the story that stopped naming the state is no longer its story', !button.includes('id=button--disabled'));
  const again = board(root, stories, CACHE, { launchFail: true });
  eq('UI-BRD-59 UI-BRD-52 a second build on the same commit opens nothing, starts no browser and writes the same tree', JSON.stringify([0, [], snap(r.full.out)]), JSON.stringify([again.status, again.opened, snap(again.out)]));
}
{
  // a removed story, from a story file that stays: the stories of its component are looked up again, and the removed one is dropped
  const root = warm();
  append(root, FILE.button);
  commitAll(root, 'remove a button story');
  const stories = BASE.filter((s) => s[0] !== 'button--disabled');
  compare('a removed story', root, stories, ['button--default']);
  check('UI-BRD-59 a cached story the build no longer has is dropped from the cache', !readCache(root).includes('button--disabled'));
}
{
  // a removed story file: no remaining story reaches it, so nothing is looked up and no browser starts
  const root = warm();
  git(root, 'rm', '-q', FILE.field);
  commitAll(root, 'remove the field stories');
  const stories = BASE.filter((s) => s[0] !== 'field--default');
  compare('a removed story file', root, stories, [], { launchFail: true });
  check('UI-BRD-59 the dropped story is gone from the renewed cache', !readCache(root).includes('field--default'));
}
{
  // an added story, in a new file that imports the toggle component: the stories of the toggle are looked up again with it
  const root = warm();
  put(root, 'src/new.stories.ts', "import { ToggleComponent } from './ui/base/inputs/toggle/toggle.component';\nexport default {};\n");
  commitAll(root, 'add stories');
  const stories = [...BASE, ['new--default', 'src/new.stories.ts', { ds: 'DS-TOGGLE', state: 'default' }]];
  compare('an added story', root, stories, ['new--default']);
  const toggle = fs.readFileSync(path.join(root, 'ui-board', 'entities', `${P.toggle}.html`), 'utf8');
  check('UI-BRD-24 the added story is the story of the toggle', toggle.includes('id=new--default'));
}
{
  // a story the cache does not hold, in a file that did not change
  const root = warm();
  const stories = [...BASE, ['icon--extra', FILE.icon, { ds: 'DS-ICON', state: 'default' }]];
  writeStorybook(root, stories);
  compare('a story the cache lacks, in a file that did not change', root, stories, ['icon--extra']);
}
{
  // a change that is not committed, and a file that is untracked, are changes (UI-BRD-52)
  const root = warm();
  append(root, FILE.home);
  put(root, 'src/untracked.stories.ts', '// untracked\n');
  const stories = [...replaceStory(BASE, 'home--default', (s) => [s[0], s[1], { screen: P.home, state: 'empty' }]), ['untracked--default', 'src/untracked.stories.ts', { ds: 'DS-ICON', state: 'default' }]];
  compare('an uncommitted edit and an untracked story file', root, stories, ['home--default', 'untracked--default']);
}
{
  // nothing a story reads changed: no story is opened and no browser starts
  const root = warm();
  append(root, 'docs/readme.md');
  commitAll(root, 'edit a document');
  compare('a change outside every story file', root, BASE, [], { launchFail: true });
  eq('UI-BRD-51 the cache carries the commit it was last written at', git(root, 'rev-parse', 'HEAD'), JSON.parse(readCache(root)).commit);
}
{
  // two commits since the cached one, history of several steps
  const root = warm();
  append(root, FILE.icon);
  commitAll(root, 'one');
  append(root, FILE.plain);
  commitAll(root, 'two');
  const stories = replaceStory(replaceStory(BASE, 'icon--no-state', (s) => [s[0], s[1], { ds: 'DS-ICON', state: 'default' }]), 'plain--story', (s) => [s[0], s[1], { screen: P.settings, state: 'default' }]);
  compare('two commits since the cached one', root, stories, ['icon--no-state', 'plain--story']);
}
{
  // a helper module that no story file of the button contains, imported by the button component and by its stories: a change to it leaves every story
  // file untouched, and the stories of the component it reaches are looked up again all the same (UI-BRD-52)
  const root = warm();
  append(root, SHARED_MODULE);
  commitAll(root, 'change the shared module');
  const stories = replaceStory(BASE, 'button--default', (s) => [s[0], s[1], { ds: 'DS-BUTTON', state: 'pressed' }]);
  const r = compare('a change to a module the button and its stories import', root, stories, ['a-dup--disabled', 'button--default', 'button--disabled']);
  const button = fs.readFileSync(path.join(root, 'ui-board', 'entities', `${P.button}.html`), 'utf8');
  check('UI-BRD-52 UI-BRD-54 the state the helper change gave the story is on the page of the button, as in the full build', !button.includes('id=button--default') && snap(r.inc.out) === snap(r.full.out));
}
{
  // a changed module that no story and no component reaches: in no closure, so no story is looked up again
  const root = warm();
  append(root, 'src/shared/orphan.ts');
  commitAll(root, 'change a module nothing imports');
  compare('a change to a module no story reaches', root, BASE, [], { launchFail: true });
  // a global stylesheet or token file nobody imports from a story: no trigger of UI-BRD-53, so no full lookup either
  const global = warm();
  put(global, 'design/style/base.css', ':root { --x: 1; }\n');
  put(global, 'design/tokens/colors.json', '{}\n');
  commitAll(global, 'global style and tokens');
  compare('a change to a global stylesheet and a token file', global, BASE, [], { launchFail: true });
}
{
  // the shape of the review: the story imports a helper, a component imports the same helper, the story does not import the component. A
  // change to the helper re-looks up the story (it is in its own closure) and the stories of the component (the helper is in theirs); the
  // output is the full build's.
  const root = warm();
  append(root, HELPER);
  commitAll(root, 'change the helper');
  const stories = replaceStory(replaceStory(BASE, 'shape--default', (s) => [s[0], s[1], { ds: 'DS-TOGGLE', state: 'default' }]), 'field--default', (s) => [s[0], s[1], { ds: 'DS-FIELD', state: 'error' }]);
  const r = compare('a change to a helper that a story and a component import, the story not importing the component', root, stories, ['field--default', 'shape--default']);
  const toggle = fs.readFileSync(path.join(root, 'ui-board', 'entities', `${P.toggle}.html`), 'utf8');
  check('UI-BRD-52 UI-BRD-64 the story that imports the helper alone was looked up again: its new state is on the page of the toggle', toggle.includes('id=shape--default') && snap(r.inc.out) === snap(r.full.out));
}
{
  // a module that only a component imports and no story reaches: no story is looked up again, and no browser starts
  const root = warm();
  append(root, SUMMARY_ONLY);
  commitAll(root, 'change a module only the summary component imports');
  compare('a change to a module only a component imports that no story reaches', root, BASE, [], { launchFail: true });
}
{
  // a module reached only by the icon component: the other stories, which do not reach it, are not looked up again
  const root = warm();
  append(root, SHARED_MODULE);
  commitAll(root, 'change the button module');
  const r = compare('a change to a module of the button alone leaves the stories of other components alone', root, BASE, ['a-dup--disabled', 'button--default', 'button--disabled']);
  check('UI-BRD-52 the stories of the field, the home screen, the icon and the toggle were not opened', !r.inc.opened.some((id) => /^(field|home|icon|plain|shape)--/.test(id)));
}
{
  // an unresolvable specifier in the closure of a story: a full lookup, before any cached state is used (UI-BRD-64, UI-BRD-53)
  const root = warm();
  put(root, 'src/broken.stories.ts', "import { ToggleComponent } from './ui/base/inputs/toggle/toggle.component';\nimport { Missing } from './does-not-exist';\nexport default {};\n");
  commitAll(root, 'a story that imports a file that is not there');
  const stories = [...BASE, ['broken--default', 'src/broken.stories.ts', { ds: 'DS-ICON', state: 'default' }]];
  fallsBack('a story whose import cannot be resolved', root, stories, /the story file src\/broken\.stories\.ts has an import or module load that cannot be followed \(src\/broken\.stories\.ts: \.\/does-not-exist\)/);
  const nested = warm();
  put(nested, HELPER, "import './gone';\nexport const HELPER = 2;\n");
  commitAll(nested, 'the helper imports a file that is not there');
  fallsBack('an import that cannot be resolved further down a closure', nested, BASE);
  const pkg = warm();
  put(pkg, FILE.icon, `import 'left-pad';\n${fs.readFileSync(path.join(pkg, ...FILE.icon.split('/')), 'utf8')}`);
  commitAll(pkg, 'a story imports a package');
  compare('a package import is no unresolvable specifier: it is somebody else\'s code', pkg, BASE, ['icon--no-state']);
}
{
  // A changed story of a component that declares no element (a screen, a layout) re-looks up that story only (UI-BRD-64): the verdict of
  // ui-affected.cjs takes no part in the decision. The output is the full build's.
  const root = warm();
  append(root, FILE.home);
  commitAll(root, 'change the stories of a screen, whose component declares no element');
  const stories = replaceStory(BASE, 'home--default', (s) => [s[0], s[1], { screen: P.home, state: 'empty' }]);
  const r = compare('a changed story whose component declares no element', root, stories, ['home--default']);
  check('UI-BRD-64 UI-BRD-66 and the build says nothing about the cache', r.inc.stderr === '');
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-67: the TypeScript and JavaScript project configuration remaps imports; a change to one of them, or to a file one extends, is a full lookup
// ---------------------------------------------------------------------------------------------------------------------------
{
  for (const [what, file, edit] of [
    ['tsconfig.json', 'tsconfig.json', 'append'],
    ['a file the tsconfig extends', 'config/ts-base.json', 'append'],
    ['a tsconfig of a nested directory, new', 'projects/app/tsconfig.app.json', 'new'],
    ['a tsconfig of another name', 'tsconfig.paths.json', 'new'],
    ['a jsconfig', 'jsconfig.json', 'new'],
  ]) {
    const root = warm();
    if (edit === 'append') fs.appendFileSync(path.join(root, ...file.split('/')), '\n// changed\n');
    else put(root, file, '{}\n');
    commitAll(root, `change ${file}`);
    fallsBack(`a change to ${what}`, root, BASE, new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} differs from the cached commit and every story depends on it`));
  }
  // the control: a JSON file that is no configuration of the project, and an uncommitted edit of a configuration, which is a change too
  const control = warm();
  fs.appendFileSync(path.join(control, 'config', 'other.json'), '\n');
  commitAll(control, 'change another json file');
  compare('a change to a JSON file that is no TypeScript configuration and extended by none', control, BASE, [], { launchFail: true });
  const open = warm();
  fs.appendFileSync(path.join(open, 'config', 'ts-base.json'), '\n// not committed\n');
  fallsBack('an uncommitted change to a file the tsconfig extends', open, BASE);
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-68: a module load the walk cannot follow, and a failure to load the import graph, are a full lookup with the line of UI-BRD-66
// ---------------------------------------------------------------------------------------------------------------------------
{
  const dyn = (label, body, wide, componentFile) => {
    const root = warm();
    const text = `import { ToggleComponent } from './ui/base/inputs/toggle/toggle.component';\n${body}\nexport default {};\n`;
    if (componentFile) fs.appendFileSync(path.join(root, ...componentFile.split('/')), `\n${body}\n`);
    else put(root, 'src/dyn.stories.ts', text);
    commitAll(root, 'a story with a module load');
    const stories = componentFile ? BASE : [...BASE, ['dyn--default', 'src/dyn.stories.ts', { ds: 'DS-ICON', state: 'default' }]];
    if (wide) fallsBack(label, root, stories, /has an import or module load that cannot be followed \(.*(?:non-literal|no fixed target)/);
    else compare(label, root, stories, componentFile ? [...new Set(BASE.filter((s) => s[1] === FILE.plain).map((s) => s[0]))] : ['dyn--default']);
  };
  dyn('an import() with a variable argument in a story', 'const m = import(name);', true);
  dyn('an import() of a template with an interpolation', 'const m = import(`./samples/${name}`);', true);
  dyn('a require() with a variable argument', 'const m = require(name);', true);
  dyn('import.meta.glob', "const m = import.meta.glob('./samples/*.ts');", true);
  dyn('require.context', "const m = require.context('./samples', true);", true);
  dyn('a non-literal load in a component file the story imports', 'const m = import(name);', true, `${fx.ENT.toggle.dir}/toggle.component.ts`);
  dyn('an import() of a string literal is no widening', "const m = import('./ui/base/inputs/toggle/toggle.component');", false);
  dyn('an import() of a template without an interpolation is no widening', 'const m = import(`./ui/base/inputs/toggle/toggle.component`);', false);
  dyn('a require() of a string literal is no widening', "const m = require('left-pad');", false);

  // a configuration the import graph cannot be built from: a full lookup, exit 0, the reason named (never an exit 2 of the cache path)
  const broken = warm();
  put(broken, '.claude/ui-linkage.json', '{ not json');
  commitAll(broken, 'a broken linkage configuration');
  const bc = compare('a broken linkage configuration', broken, BASE, sorted(BASE.map((s) => s[0])));
  check('UI-BRD-68 UI-BRD-66 the line names the import graph and the configuration', /the import graph cannot be built: config: \.claude\/ui-linkage\.json is unreadable/.test(bc.inc.stderr), JSON.stringify(bc.inc.stderr));
  const badTs = warm();
  put(badTs, 'tsconfig.json', '{ not json');
  commitAll(badTs, 'a broken tsconfig');
  fallsBack('a tsconfig that cannot be parsed', badTs, BASE);
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-69: a story whose closure holds a file git ignores is looked up again on every build that uses the cache
// ---------------------------------------------------------------------------------------------------------------------------
{
  const root = warm();
  fs.appendFileSync(path.join(root, '.gitignore'), 'src/generated/\n');
  put(root, 'src/generated/ids.ts', 'export const GEN = 1;\n');
  put(root, 'src/gen.stories.ts', "import { ToggleComponent } from './ui/base/inputs/toggle/toggle.component';\nimport { GEN } from './generated/ids';\nexport default {};\n");
  commitAll(root, 'a story that imports a generated, ignored module');
  check('UI-BRD-69 the generated module is ignored, not committed', git(root, 'ls-files', 'src/generated').length === 0);
  const stories = [...BASE, ['gen--default', 'src/gen.stories.ts', { ds: 'DS-ICON', state: 'default' }]];
  compare('a story whose closure holds an ignored file, new', root, stories, ['gen--default']);
  // nothing else changed; the ignored file did, and no git comparison can see it: the story is looked up again, the others are not
  fs.writeFileSync(path.join(root, 'src', 'generated', 'ids.ts'), 'export const GEN = 2;\n');
  const changed = replaceStory(stories, 'gen--default', (s) => [s[0], s[1], { ds: 'DS-ICON', state: 'pressed' }]);
  compare('a regenerated ignored file in a closure', root, changed, ['gen--default']);
  // and a build that has no ignored file in any closure judges as UI-BRD-52 says: nothing opened
  const clean = warm();
  compare('no closure holds an ignored file', clean, BASE, [], { launchFail: true });
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-64: a bare specifier that names a package of the project itself is followed into its source
// ---------------------------------------------------------------------------------------------------------------------------
{
  const root = warm();
  fs.appendFileSync(path.join(root, 'packages', 'ids', 'src', 'index.ts'), '\n// changed\n');
  commitAll(root, 'change the source of the package of the project');
  const stories = replaceStory(BASE, 'ws--default', (s) => [s[0], s[1], { ds: 'DS-TOGGLE', state: 'default' }]);
  const r = compare('a change to the source of a package of the project that a story imports by name', root, stories, ['ws--default']);
  check('UI-BRD-64 the story that imports the package by name is looked up again, as in the full build', r.inc.opened.join() === 'ws--default' && snap(r.inc.out) === snap(r.full.out));
  // a package of the project whose source cannot be found is unresolvable: a full lookup
  const gone = warm();
  git(gone, 'rm', '-q', 'packages/ids/src/index.ts');
  commitAll(gone, 'the package has no source');
  fallsBack('a package of the project with no source file to follow', gone, BASE, /@scope\/ids \(a package of the project with no source file to follow\)/);
  // a package name that is the project's own only under node_modules is somebody else's code: no widening
  const ext = warm();
  put(ext, 'node_modules/left-pad/package.json', '{ "name": "left-pad", "main": "nope.js" }\n');
  put(ext, 'src/ext.stories.ts', "import { ToggleComponent } from './ui/base/inputs/toggle/toggle.component';\nimport 'left-pad';\nexport default {};\n");
  commitAll(ext, 'a story imports a package installed under node_modules');
  compare('a package under node_modules is no package of the project', ext, [...BASE, ['ext--default', 'src/ext.stories.ts', { ds: 'DS-ICON', state: 'default' }]], ['ext--default']);
}
{
  // UI-BRD-65: a full lookup writes the cache afresh; a cache that fell back keeps nothing of what it held
  const root = warm();
  const doc = JSON.parse(readCache(root));
  doc.stories = doc.stories.map(([id, e]) => (id === 'a-dup--disabled' ? [id, ['element', 'DS-WRONG', 'stale']] : [id, e]));
  doc.fingerprint = '1'.repeat(64);
  fs.writeFileSync(path.join(root, ...CACHE.split('/')), JSON.stringify(doc));
  fallsBack('a cache of another fingerprint that holds a stale state', root, BASE, /the fingerprint differs/);
  check('UI-BRD-65 the stale state of the fallen-back cache is gone from the cache the full lookup wrote', !readCache(root).includes('DS-WRONG') && !readCache(root).includes('1'.repeat(64)));
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-53: a restored dependency cache, or an ignored directory, is no change; an untracked package.json elsewhere is
// ---------------------------------------------------------------------------------------------------------------------------
{
  const root = warm();
  // what a Yarn classic cache restored by the CI job looks like: unpacked packages with their own package.json, not ignored by the project
  put(root, '.ui-deps-cache/yarn/v6/npm-left-pad-1.3.0-abc/node_modules/left-pad/package.json', '{"name":"left-pad"}');
  put(root, '.ui-deps-cache/npm/_cacache/index-v5/aa/bb', 'x');
  put(root, '.ui-deps-cache/pnpm/v3/files/00/package.json', '{}');
  const restored = compare('a restored dependency cache that holds package.json files', root, BASE, [], { launchFail: true });
  eq('UI-BRD-63 UI-WEB-93 a restored dependency cache is no change: the build stays incremental and opens nothing', JSON.stringify([0, []]), JSON.stringify([restored.inc.status, restored.inc.opened]));
}
{
  const root = warm();
  put(root, 'node_modules/left-pad/package.json', '{"name":"left-pad"}');
  compare('an ignored node_modules directory that holds package.json files', root, BASE, [], { launchFail: true });
}
{
  const root = warm();
  put(root, 'packages/new/package.json', '{"name":"new"}');
  fallsBack('an untracked package.json outside the dependency cache', root, BASE);
  check('UI-BRD-63 an untracked trigger file outside the dependency cache counts as changed', JSON.parse(readCache(root)).stories.length === BASE.length);
  const lock = warm();
  put(lock,'.ui-deps-cache/yarn.lock', '# in the cache\n');
  compare('an untracked lock file inside the dependency cache', lock, BASE, [], { launchFail: true });
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-58: the fingerprint of the tooling; a cache written by other tooling is not used
// ---------------------------------------------------------------------------------------------------------------------------
{
  const layers = tmp('ui-board-layers');
  for (const l of ['ui', 'ui-web']) fs.cpSync(path.join(REPO, 'stack', l), path.join(layers, 'stack', l), { recursive: true });
  put(layers, 'tooling/project-layout.cjs', fs.readFileSync(path.join(REPO, 'tooling', 'project-layout.cjs')));
  const root = project();
  const first = board(root, BASE, CACHE, { layers });
  eq('UI-BRD-58 the board of a copy of the layers writes its cache and looks up every story', JSON.stringify([0, IDS]), JSON.stringify([first.status, first.opened]));
  const f0 = JSON.parse(readCache(root)).fingerprint;
  eq('UI-BRD-58 the fingerprint of a copy of the layers is the one of this repository, the same bytes', fingerprint(), f0);
  check('UI-BRD-58 it is a hash and names no host path and no time', /^[0-9a-f]{64}$/.test(f0));
  fs.appendFileSync(path.join(layers, 'stack', 'ui-web', 'tooling', 'ui-web-a11y.cjs'), '\n// not read by a lookup\n');
  fs.appendFileSync(path.join(layers, 'stack', 'ui', 'tooling', 'ui-structure.cjs'), '\n// not read by a lookup\n');
  const same = board(root, BASE, CACHE, { layers, launchFail: true });
  eq('UI-BRD-58 a change to a file the lookup does not run leaves the cache in use: nothing is opened', JSON.stringify([0, []]), JSON.stringify([same.status, same.opened]));
  eq('UI-BRD-58 and the fingerprint is the same', f0, JSON.parse(readCache(root)).fingerprint);
  for (const rel of ['ui/tooling/ui-board.cjs', 'ui/tooling/ui-board-story-cache.cjs', 'ui/tooling/ui-board-delta.cjs', 'ui/tooling/ui-linkage.cjs',
    'ui/tooling/ui-entities.cjs', 'ui/tooling/ui-root.cjs', 'ui/tooling/ui-browser.cjs', 'ui/tooling/ui-workers.cjs', 'ui/tooling/ui-screenshots-core.cjs',
    'ui-web/tooling/ui-web-renderer.cjs', 'ui-web/templates/storybook-preview.ts', '../tooling/project-layout.cjs']) {
    const before = JSON.parse(readCache(root)).fingerprint;
    fs.appendFileSync(path.join(layers, 'stack', ...rel.split('/')), '\n// changed\n');
    const run = board(root, BASE, CACHE, { layers });
    eq(`UI-BRD-58 UI-BRD-53 a change to ${rel} is a full lookup`, JSON.stringify([0, IDS]), JSON.stringify([run.status, run.opened]));
    check(`UI-BRD-58 ${rel}: the cache is renewed under the new fingerprint`, JSON.parse(readCache(root)).fingerprint !== before && /^[0-9a-f]{64}$/.test(JSON.parse(readCache(root)).fingerprint));
  }
  const kept = board(root, BASE, CACHE, { layers, launchFail: true });
  eq('UI-BRD-58 the cache of the new fingerprint is used by the next build', JSON.stringify([0, []]), JSON.stringify([kept.status, kept.opened]));
  const other = warm();
  const doc = JSON.parse(readCache(other));
  doc.fingerprint = '0'.repeat(64);
  fs.writeFileSync(path.join(other, ...CACHE.split('/')), JSON.stringify(doc));
  fallsBack('a cache written under another fingerprint', other, BASE);
  const none = warm();
  const nd = JSON.parse(readCache(none));
  delete nd.fingerprint;
  fs.writeFileSync(path.join(none, ...CACHE.split('/')), JSON.stringify(nd));
  fallsBack('a cache with no fingerprint', none, BASE);
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-53: a cache that cannot be trusted, or a change to what every story depends on, is a full lookup, and the cache is written afresh
// ---------------------------------------------------------------------------------------------------------------------------
function fallsBack(label, root, stories, reason) {
  const r = compare(label, root, stories, sorted(stories.map((s) => s[0])));
  // One line on stderr names why the cache was not used, and what or which file triggered it (an operator reads it)
  check(`UI-BRD-66 UI-BRD-53 ${label}: one line says the cache was not used and why`, ANY_REASON.test(r.inc.stderr) && (reason === undefined || reason.test(r.inc.stderr)), JSON.stringify(r.inc.stderr));
  eq(`UI-BRD-65 UI-BRD-53 ${label}: the cache is renewed whole: it holds every story of the build`, JSON.stringify(sorted(stories.map((s) => s[0]))), JSON.stringify(JSON.parse(readCache(root)).stories.map((p) => p[0])));
  return r;
}
{
  const root = warm();
  fs.rmSync(path.join(root, 'cache'), { recursive: true, force: true });
  fallsBack('a cache file that is missing', root, BASE, /cache file .*story-map\.json is missing, unreadable or of another format/);

  const garbled = warm();
  fs.writeFileSync(path.join(garbled, ...CACHE.split('/')), '{"format": "ui-board-story-cache/1", "commit": ');
  fallsBack('a cache file that cannot be parsed', garbled, BASE);

  const empty = warm();
  fs.writeFileSync(path.join(empty, ...CACHE.split('/')), '');
  fallsBack('an empty cache file', empty, BASE);

  const foreign = warm();
  fs.writeFileSync(path.join(foreign, ...CACHE.split('/')), readCache(foreign).replace(FORMAT, 'ui-board-story-cache/2'));
  fallsBack('a cache file of another format marker', foreign, BASE);

  const noMarker = warm();
  const doc = JSON.parse(readCache(noMarker));
  delete doc.format;
  fs.writeFileSync(path.join(noMarker, ...CACHE.split('/')), JSON.stringify(doc));
  fallsBack('a cache file with no format marker', noMarker, BASE);

  const shape = warm();
  const bad = JSON.parse(readCache(shape));
  bad.stories[1][1] = ['element', 'DS-BUTTON'];
  fs.writeFileSync(path.join(shape, ...CACHE.split('/')), JSON.stringify(bad));
  fallsBack('a cache file whose entity state is of the wrong shape', shape, BASE);

  const kind = warm();
  const odd = JSON.parse(readCache(kind));
  odd.stories[1][1][0] = 'layout';
  fs.writeFileSync(path.join(kind, ...CACHE.split('/')), JSON.stringify(odd));
  fallsBack('a cache file with a kind of state nobody writes', kind, BASE);

  const notHex = warm();
  const nh = JSON.parse(readCache(notHex));
  nh.commit = 'HEAD';
  fs.writeFileSync(path.join(notHex, ...CACHE.split('/')), JSON.stringify(nh));
  fallsBack('a cache file whose commit is no commit hash', notHex, BASE);

  const lost = warm();
  const l = JSON.parse(readCache(lost));
  l.commit = 'a'.repeat(40);
  fs.writeFileSync(path.join(lost, ...CACHE.split('/')), JSON.stringify(l));
  fallsBack('a cached commit that is not in the repository', lost, BASE, /the cached commit aaaaaaaaaaaa is not in the repository/);
}
{
  // a cached commit that is in the repository and is not an ancestor of the built one
  const root = project();
  const trunk = git(root, 'rev-parse', '--abbrev-ref', 'HEAD');
  git(root, 'checkout', '-q', '-b', 'side');
  append(root, FILE.icon);
  commitAll(root, 'on the side');
  board(root, BASE, CACHE);
  git(root, 'checkout', '-q', trunk);
  fallsBack('a cached commit that is not an ancestor of the built commit', root, BASE, /is not an ancestor of the built commit/);
}
{
  // a change to what every story depends on: each is a full lookup, by itself
  const kinds = [
    ['a Storybook configuration file', '.storybook/main.ts'],
    ['a Storybook configuration file of a workspace project', 'projects/app/.storybook/preview.ts'],
    ['the preview template of the web layer', '.claude/stack/ui-web/templates/preview.ts'],
    ['the preview template of the Angular layer', '.claude/stack/angular/templates/preview.ts'],
    ['UI-BRD-67 the preview template of a layer no script names', '.claude/stack/zz-platform/templates/preview.ts'],
    ['package-lock.json', 'package-lock.json'],
    ['pnpm-lock.yaml', 'pnpm-lock.yaml'],
    ['yarn.lock', 'yarn.lock'],
    ['package.json', 'package.json'],
    ['the package.json of a workspace project', 'projects/app/package.json'],
  ];
  for (const [what, file] of kinds) {
    const root = warm();
    fs.appendFileSync(path.join(root, ...file.split('/')), '\n');
    commitAll(root, `change ${file}`);
    fallsBack(`a change to ${what}`, root, BASE, new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} differs from the cached commit and every story depends on it`));
  }
  // not committed, and removed: the same
  const open = warm();
  fs.appendFileSync(path.join(open, '.storybook', 'main.ts'), '\n');
  fallsBack('an uncommitted change to a Storybook configuration file', open, BASE);
  const gone = warm();
  git(gone, 'rm', '-q', 'package-lock.json');
  commitAll(gone, 'remove the lock file');
  fallsBack('a removed lock file', gone, BASE);
  const fresh = warm();
  put(fresh, '.storybook/addons.ts', 'export {};\n');
  fallsBack('a new, untracked Storybook configuration file', fresh, BASE);
}

// ---------------------------------------------------------------------------------------------------------------------------
// a git that fails is exit 2, and never a quiet fall back (UI-BRD-53, UI-BRD-44)
// ---------------------------------------------------------------------------------------------------------------------------
{
  const root = warm();
  append(root, FILE.icon);
  commitAll(root, 'change the icon stories');
  const before = readCache(root);
  // The index is read by the diff of the cache and by nothing the marks use, so a broken one fails exactly the history read of the cache.
  fs.writeFileSync(path.join(root, '.git', 'index'), 'not an index');
  const r = board(root, BASE, CACHE);
  eq('UI-BRD-53 UI-BRD-44 a failure of git while the cache is read is exit 2', 2, r.status);
  check('UI-BRD-53 UI-BRD-44 it names the command that failed', r.stderr.startsWith('ui-board: git diff ') && r.stderr.includes(' failed: '), JSON.stringify(r.stderr));
  eq('UI-BRD-53 UI-BRD-44 nothing is looked up', JSON.stringify([]), JSON.stringify(r.opened));
  eq('UI-BRD-53 UI-BRD-44 the cache is left as it was', before, readCache(root));
  eq('UI-BRD-44 nothing is written to stdout', '', r.stdout);
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-24, UI-BRD-48, UI-BRD-52, UI-BRD-56, UI-BRD-60: the one preview call finds the stories; opening them is the fallback
// ---------------------------------------------------------------------------------------------------------------------------
{
  const SLOW = 'ui-board: slow story lookup, every story is opened: ';
  const root = warm();
  append(root, FILE.button);
  commitAll(root, 'change the button stories');
  const stories = replaceStory(replaceStory(BASE, 'button--disabled', (s) => [s[0], s[1], { ds: 'DS-BUTTON' }]), 'button--default', (s) => [s[0], s[1], { ds: 'DS-BUTTON', state: 'default', screen: 'ignored' }]);
  writeStorybook(root, stories);
  // The same project, with its cache of the base commit, in a directory of its own for each run.
  const clone = (keepCache) => {
    const dir = tmp('ui-board-incremental-call');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(root, dir, { recursive: true });
    fs.rmSync(path.join(dir, 'ui-board'), { recursive: true, force: true });
    if (!keepCache) fs.rmSync(path.join(dir, 'cache'), { recursive: true, force: true });
    return dir;
  };
  const AFTER = ['button--default', 'button--disabled'];

  // A usable cache and a changed story file: the one call reads every story and no story page is opened.
  const viaCall = clone(true);
  const call = board(viaCall, stories, CACHE, { oneCall: 'ok' });
  eq('UI-BRD-24 UI-BRD-52 the build exits 0 and says nothing on standard error when the one call serves it', JSON.stringify([0, '']), JSON.stringify([call.status, call.stderr]));
  eq('UI-BRD-24 UI-BRD-48 the one call opens no story page: no navigation to a story', JSON.stringify([]), JSON.stringify(call.opened));
  eq('UI-BRD-52 UI-BRD-56 the one call is made once, for all stories, although the cache could serve all but two', 1, call.previews);
  eq('UI-BRD-48 the one call settles no page', 0, call.settled);
  eq('UI-WEB-297 a preview that has the object waits 5000 ms for it and keeps the bound of one story, 60000 ms, for the wait that remains', JSON.stringify(['5000', '60000']), JSON.stringify(call.waits));

  // The same build where the preview has no such call: the cached fallback opens the two stories of the changed file, and the board is the same.
  const viaOpen = clone(true);
  const open = board(viaOpen, stories, CACHE);
  eq('UI-BRD-24 UI-BRD-52 the fallback opens only the stories of the changed file', JSON.stringify(AFTER), JSON.stringify(open.opened));
  eq('UI-BRD-24 UI-BRD-48 UI-BRD-16 the one call and the opened stories give the same story map: the same output tree, byte for byte', snap(open.out), snap(call.out));
  eq('UI-BRD-51 UI-BRD-56 the cache the one call leaves is the cache the fallback leaves', readCache(viaOpen), readCache(viaCall));

  // Without a cache: every story by the one call, and the tree of the build that opened every story.
  const bare = board(clone(false), stories, null, { oneCall: 'ok' });
  const bareOpen = board(clone(false), stories, null);
  eq('UI-BRD-24 a build with no cache reads every story by the one call and opens none', JSON.stringify([0, '', [], 1]), JSON.stringify([bare.status, bare.stderr, bare.opened, bare.previews]));
  eq('UI-BRD-24 UI-BRD-60 the build that opened every story gives the tree of the one call', JSON.stringify([IDS.length, snap(bareOpen.out)]), JSON.stringify([bareOpen.opened.length, snap(bare.out)]));

  // Nothing to look up: no browser starts and no call is made, whatever the preview would have given.
  const same = board(viaCall, stories, CACHE, { launchFail: true, oneCall: 'ok' });
  eq('UI-BRD-52 UI-BRD-59 a build on a usable cache where no story needs a lookup starts no browser and makes no call', JSON.stringify([0, '', [], 0, snap(call.out)]), JSON.stringify([same.status, same.stderr, same.opened, same.previews, snap(same.out)]));

  // The call fails, or gives nothing for a story, or does not exist: one line with the reason, then the cached fallback (or every story without a cache).
  for (const [label, mode, reason] of [
    ['the call fails', 'fail', 'the call to the preview of Storybook failed: extract: the store is not initialised'],
    ['the call gives nothing for a story', 'hole', 'the call to the preview of Storybook failed: extract gave no parameters for the story a-dup--disabled'],
    ['the preview has no call', 'none', 'the preview of Storybook has no extract call'],
    ['the preview has no object', 'absent', 'the preview of Storybook has no object window.__STORYBOOK_PREVIEW__ within 5000 ms after the load of its page'],
  ]) {
    const dir = clone(true);
    const r = board(dir, stories, CACHE, { oneCall: mode });
    // UI-WEB-297: the wait for the object is bounded by 5 s; the stand-in browser logs the timeout each wait on the page of the call asks for, so a
    // renderer that waits the 60 s of a story for an absent object fails here without the test waiting.
    if (mode === 'absent') eq('UI-WEB-297 UI-BRD-24 a preview with no object is waited for 5000 ms after the load of its page, and no longer', JSON.stringify(['5000']), JSON.stringify(r.waits));
    eq(`UI-BRD-24 UI-WEB-293 ${label}: one line names the reason, and the cached fallback opens only the stories of the changed file`, JSON.stringify([0, `${SLOW}${reason}\n`, AFTER]), JSON.stringify([r.status, r.stderr, r.opened]));
    eq(`UI-BRD-24 UI-BRD-48 ${label}: the board is the one the one call gives`, snap(call.out), snap(r.out));
    const whole = board(clone(false), stories, null, { oneCall: mode });
    eq(`UI-BRD-24 UI-WEB-293 ${label}: with no cache every story is opened, in byte order of the id`, JSON.stringify([0, `${SLOW}${reason}\n`, IDS]), JSON.stringify([whole.status, whole.stderr, whole.opened]));
  }

  // A story that fails to render: the one call renders no story, so it does not see the failure and the story is in the map (exit 0); the fallback
  // opens the story and keeps the exit 2 of UI-BRD-34.
  const broken = replaceStory(stories, 'field--default', (s) => [s[0], s[1], Object.assign({}, s[2], { error: true })]);
  const seen = board(clone(false), broken, null, { oneCall: 'ok' });
  eq('UI-BRD-48 UI-BRD-34 a story that fails to render is not detected by the one call: exit 0, no story opened, nothing on standard error', JSON.stringify([0, '', []]), JSON.stringify([seen.status, seen.stderr, seen.opened]));
  const plainOne = board(clone(false), stories, null, { oneCall: 'ok' });
  eq('UI-BRD-48 UI-BRD-24 the story that fails to render is in the map: the board is the one of the build without the failure', snap(plainOne.out), snap(seen.out));
  const refused = board(clone(false), broken, null, { oneCall: 'none' });
  eq('UI-BRD-34 UI-BRD-48 the same story on the fallback lookup is exit 2 naming the story', JSON.stringify([2, true]), JSON.stringify([refused.status, refused.stderr.includes('story field--default failed to render')]));
}

// ---------------------------------------------------------------------------------------------------------------------------
// the option itself
// ---------------------------------------------------------------------------------------------------------------------------
{
  const root = project();
  const noValue = cp.spawnSync(process.execPath, [SCRIPT, '--root', root, 'build', '--story-cache'], { encoding: 'utf8', cwd: root });
  eq('UI-BRD-51 --story-cache with no file is exit 2', `2 ui-board: option --story-cache needs a file\n`, `${noValue.status} ${noValue.stderr}`);
  const stories = cp.spawnSync(process.execPath, [SCRIPT, '--root', root, 'stories', '--story-cache', CACHE], { encoding: 'utf8', cwd: root });
  eq('UI-BRD-51 the command stories takes no --story-cache', `2 ui-board: the command stories takes only --root\n`, `${stories.status} ${stories.stderr}`);
  const inOut = board(root, BASE, 'ui-board/cache.json');
  eq('UI-BRD-51 a cache file inside --out, which the build empties, is exit 2', 2, inOut.status);
  const inSb = board(root, BASE, 'storybook-static/cache.json');
  eq('UI-BRD-51 a cache file inside --storybook, which the build copies, is exit 2', 2, inSb.status);
  fs.mkdirSync(path.join(root, 'cache', 'dir'), { recursive: true });
  const dir = board(root, BASE, 'cache/dir');
  eq('UI-BRD-51 a cache path that is a directory is exit 2', 2, dir.status);
  // no Storybook, no web state to look up: the build writes no cache and is the board of every build without one
  const noSb = cp.spawnSync(process.execPath, [SCRIPT, '--root', root, 'build', '--build-time', TIME, '--story-cache', CACHE], { encoding: 'utf8', cwd: root, env: Object.assign({}, process.env, { GIT_CONFIG_GLOBAL: GIT_ENV.GIT_CONFIG_GLOBAL }) });
  eq('UI-BRD-51 a build with no --storybook has no lookup, exits 0 and writes no cache', JSON.stringify([0, false]), JSON.stringify([noSb.status, fs.existsSync(path.join(root, ...CACHE.split('/')))]));
}

finish('the incremental story lookup of the board: byte-identical to a full build for a changed, a removed, an added and an uncommitted story, every full-lookup fallback, and a git that fails');
