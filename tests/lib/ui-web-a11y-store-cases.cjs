// tests/lib/ui-web-a11y-store-cases.cjs — the cases of tests/ui-web-a11y-store.test.sh (facts UI-WA-97 to UI-WA-110): the keys of
// stack/ui-web's kept accessibility results one change at a time, a store that is hand-made, the whole run twice (the real `scan` engine and
// the real keeper against a stub driver), what the browser is watched for against a stand-in context, and the body of the job with a store
// that leaves nothing to scan. The same against a real browser is tests/ui-web-a11y-store-browser.test.sh. Node core only.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const assert = require('assert');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, eq, put, tmp, finish } = require('./ui-assert.cjs');
const F = require('./ui-web-a11y-store-fixture.cjs');

const { fx, HOME, ABOUT, SHELL } = F;
// The modules run from a copy that holds the two layers a consumer of this set selects: the adapters of other layers beside them in the source
// tree would be read as selected too.
const LAYERS = tmp('ui-web-a11y-layers');
for (const layer of ['ui', 'ui-web']) fs.cpSync(path.join(fx.repo, 'stack', layer), path.join(LAYERS, 'stack', layer), { recursive: true });
const TOOLING = path.join(LAYERS, 'stack', 'ui-web', 'tooling');
const cache = require(path.join(TOOLING, 'ui-web-a11y-cache.cjs'));
const gate = require(path.join(TOOLING, 'ui-web-a11y.cjs'));
const core = require(path.join(LAYERS, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));

process.env.UI_WEB_APP_URL = 'http://127.0.0.1:4300';
process.env.UI_WEB_APP_START = 'npm run start';
delete process.env.UI_WEB_A11Y_STORE;
delete process.env.UI_WEB_INSTALL;
delete process.env.UI_WEB_STORYBOOK_BUILD;
// The image is in every key, and the job below reads the store these in-process runs write.
process.env.UI_WEB_IMAGE = 'r/agent-core-ui-web:v1.64.1-3';
process.env.CI_JOB_IMAGE = '';

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
async function test(label, fn) {
  try { await fn(); check(label, true); } catch (e) { check(label, false, String(e.stack).split('\n').slice(0, 8).join('\n')); }
}

// Runs `fn` over a changed tree and takes the change back.
function changed(root, changes, fn) {
  for (const [rel, text] of Object.entries(changes)) {
    if (text === null) fs.rmSync(path.join(root, ...rel.split('/')));
    else put(root, rel, text);
  }
  fx.commitAll(root, 'change');
  try { return fn(); } finally {
    fx.git(root, 'reset', '-q', '--hard', 'HEAD~1');
    fx.git(root, 'clean', '-qfd');
    put(root, 'storybook-static/index.json', F.INDEX);
    put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
  }
}

// ---- the keys ---------------------------------------------------------------------------------------------
function storyKeys(root, env = {}, focus = false) {
  const keyer = cache.keyerOf(root, { ...process.env, ...env });
  assert.strictEqual(keyer.unusable, null);
  return Object.fromEntries(Object.entries(F.STORIES).map(([id, s]) => [id, cache.storyKey(keyer, s.file, id, focus)]));
}
function screenKeys(root, env = {}, listed = null) {
  const config = require(path.join(TOOLING, 'ui-web-config.cjs'));
  return cache.screenKeys(root, cache.keyerOf(root, { ...process.env, ...env }), listed || config.loadConfig(root).screens, { ...process.env, ...env });
}
const differ = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k]).sort().join(' ');
const keysOf = (r) => Object.fromEntries(Object.entries(r.screens).map(([id, v]) => [id, v.key]));

async function keyCases() {
  // With the layers vendored into it, as a consumer has them.
  const root = F.project({ layer: true });
  check('UI-WA-98 nothing puts the whole tree into the story keys of a default project', (() => { const k = cache.keyerOf(root, process.env); cache.storyKey(k, F.STORIES['btn--default'].file, 'btn--default', false); return k.firstWhole() === null; })());
  const stories = storyKeys(root);
  const base = screenKeys(root);
  const screens = keysOf(base);
  eq('UI-WA-99 one key for each state of a listed screen', 'about home menu', Object.keys(screens).sort().join(' '));
  eq('UI-WA-110 a default project has no linked entry that holds the whole tree, and an unlinked one does', 'menu', Object.entries(base.screens).filter(([, v]) => v.whole !== null).map(([id]) => id).join(' '));
  eq('UI-WA-99 the keys of an unchanged checkout are the same', '', differ(screens, keysOf(screenKeys(root))));
  eq('UI-WA-98 the story keys of an unchanged checkout are the same', '', differ(stories, storyKeys(root)));

  const story = (label, expected, changes, env) => changed(root, changes, () => eq(label, expected, differ(stories, storyKeys(root, env))));
  const all = 'btn--default btn--hover card--default card--mockup';
  story('UI-WA-98 a changed component changes its stories and those of its host', all, { 'src/btn/btn.tsx': '// implements DS-BTN@1\nexport const Btn = 2;\n' });
  story('UI-WA-98 a changed host changes its own stories only', 'card--default card--mockup', { 'src/card/card.tsx': "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = [Btn];\n" });
  story('UI-WA-98 the settings of a listed screen are in every story key', all, { '.claude/ui-web.json': { viewport: '640x480', screens: [{ id: 'home', path: '/home' }] } });
  story('UI-WA-98 UI-WA-38 allowEmpty only judges and is in no story key', '', { '.claude/ui-web.json': { viewport: '640x480', screens: [{ id: 'home', path: '/home', allowEmpty: true }, F.SCREENS[1], F.SCREENS[2]] } });
  story('UI-WEB-699 storybookSourceMaps is in no story key', '', { '.claude/ui-web.json': { viewport: '640x480', storybookSourceMaps: false, screens: F.SCREENS } });
  changed(root, { '.claude/ui-web.json': { viewport: '640x480', storybookSourceMaps: false, screens: F.SCREENS } }, () => eq('UI-WEB-699 nor in a screen key', '', differ(screens, keysOf(screenKeys(root)))));
  story('UI-WA-98 the tolerances are in no story key', '', { '.claude/ui-web.json': { viewport: '640x480', pixelTolerance: 0.5, screens: F.SCREENS } });
  story('UI-WA-98 the layers\' scan scripts are in every story key', all, { '.claude/stack/ui/tooling/ui-a11y-core.cjs': '// another scan\n' });
  story('UI-WA-98 a changed passport changes no story key by itself', '', { 'src/ui/base/controls/card/design/card.json': fs.readFileSync(path.join(root, 'src/ui/base/controls/card/design/card.json'), 'utf8').replace('"version":1', '"version":2') });
  eq('UI-WA-98 a story that emulates focus has another key', all, differ(stories, storyKeys(root, {}, true)));
  const image = tmp('ui-web-a11y-image');
  put(image, 'axe-core/package.json', { version: '0.0.1' });
  eq('UI-WA-98 UI-WA-14 another axe-core version changes every story key', all, differ(stories, storyKeys(root, { NODE_PATH: image })));
  const before = process.env.NODE_PATH;
  process.env.NODE_PATH = image;
  eq('UI-WA-99 and every screen key', 'about home menu', differ(screens, keysOf(screenKeys(root))));
  if (before === undefined) delete process.env.NODE_PATH; else process.env.NODE_PATH = before;

  const screen = (label, expected, changes, env) => changed(root, changes, () => eq(label, expected, differ(screens, keysOf(screenKeys(root, env)))));
  screen('UI-WA-110 a file of one screen changes its key and that of the unlinked entry', 'home menu', { [`${HOME}/home.page.tsx`]: 'export const homePage = 2;\n' });
  screen('UI-WA-110 a file of the other screen', 'about menu', { [`${ABOUT}/about.page.tsx`]: 'export const aboutPage = 2;\n' });
  screen('UI-WA-110 a baseline or sample of a screen is a change of that screen', 'home menu', { [`${HOME}/design/samples/default.html`]: '<p>x</p>\n' });
  screen('UI-WA-110 the layout both name changes both', 'about home menu', { [`${SHELL}/shell.ts`]: 'export const shell = 2;\n' });
  screen('UI-WA-110 an element both screens reach changes both', 'about home menu', { 'src/btn/btn.tsx': '// implements DS-BTN@1\nexport const Btn = 2;\n' });
  screen('UI-WA-110 a file the selection does not account for is in every key', 'about home menu', { 'src/i18n/en.json': '{"save":"Keep"}\n' });
  screen('UI-WA-110 a test file outside the screens and a Markdown file are in no linked key: the unlinked entry alone holds them', 'menu', { 'README.md': 'x\n', 'src/features/profile/state.spec.ts': 'export {};\n' });
  screen('UI-WA-110 a file in the folder of a screen is one of it, a test file too, as the selection says', 'home menu', { [`${HOME}/home.spec.ts`]: 'export {};\n' });
  screen('UI-WA-99 the lockfile is in every key', 'about home menu', { 'package-lock.json': '{"a":1}' });
  screen('UI-WA-99 the setup script of an entry is in its key', 'about home menu', { 'tools/setup.js': 'return 2;\n' });
  screen('UI-WA-99 a changed scan setting changes every screen', 'about home menu', { '.claude/ui-web.json': { viewport: '800x600', screens: F.SCREENS } });
  screen('UI-WA-99 UI-WA-38 allowEmpty is in no screen key', '', { '.claude/ui-web.json': { viewport: '640x480', screens: [{ id: 'home', path: '/home', allowEmpty: true }, F.SCREENS[1], F.SCREENS[2]] } });
  eq('UI-WA-99 the start command is in every key', 'about home menu', differ(screens, keysOf(screenKeys(root, { UI_WEB_APP_START: 'npm run start -- --x' }))));
  eq('UI-WA-99 the base URL is in every key', 'about home menu', differ(screens, keysOf(screenKeys(root, { UI_WEB_APP_URL: 'http://127.0.0.1:4301' }))));
  eq('UI-WA-99 a variable the start command names, through a script of the package, is in every key', 'about home menu', differ(screens, keysOf(screenKeys(root, { APP_PORT: '9' }))));
  eq('UI-WA-99 a variable nothing reads is in no key', '', differ(screens, keysOf(screenKeys(root, { SOMETHING_ELSE: '9' }))));
  changed(root, { 'vite.config.js': 'export default { define: { X: process.env.APP_FLAG } };\n' }, () => {
    const one = keysOf(screenKeys(root));
    eq('UI-WA-99 a variable a configuration file reads is in the key', 'about home menu', differ(one, keysOf(screenKeys(root, { APP_FLAG: '1' }))));
  });
  changed(root, { 'vite.config.js': 'export default process.env;\n' }, () => {
    const r = screenKeys(root);
    check('UI-WA-99 a configuration that reads the environment as a whole lets no screen be kept', Object.keys(r.screens).length === 0 && /vite\.config\.js/.test(r.reason), JSON.stringify(r));
  });
  changed(root, { 'package.json': { devDependencies: { '@storybook/react-vite': '1' } } }, () => {
    const r = screenKeys(root, { UI_WEB_INSTALL: 'sh fetch.sh' });
    check('UI-WA-99 UI-WEB-636 an install of the project\'s own puts the whole tree into every screen key', Object.values(r.screens).every((v) => v.whole !== null), JSON.stringify(Object.values(r.screens).map((v) => v.whole)));
  });
  eq('UI-WA-110 a step of an entry is in its key', 'menu', changed(root, { '.claude/ui-web.json': { viewport: '640x480', screens: [F.SCREENS[0], F.SCREENS[1], { ...F.SCREENS[2], steps: [{ press: 'Tab' }] }] } }, () => {
    // The settings file is in every key, so the entries are compared by what each holds besides it.
    const keyer = cache.keyerOf(root, process.env);
    const listed = require(path.join(TOOLING, 'ui-web-config.cjs')).loadConfig(root).screens;
    const one = cache.screenKeys(root, keyer, listed, process.env);
    const two = cache.screenKeys(root, keyer, [listed[0], listed[1], { ...listed[2], steps: [] }], process.env);
    return differ(keysOf(one), keysOf(two));
  }));
}

// ---- the whole run -------------------------------------------------------------------------------------------
const violation = (id, target) => ({ violations: [{ id, nodes: [{ target: [target] }] }], timestamp: 't' });
const KEYBOARD = () => ({ unreachable: [], notVisible: [], trap: null, cutOff: null, focusEscaped: null, escapeNotClosed: null, empty: false });

// A driver that has a finding on the hover story and on the screen `about`; `world` changes what it says of one state.
function driverOf(world, log) {
  return async () => {
    log.push('start');
    const last = {};
    const result = (name) => {
      const raw = violation('image-alt', name);
      return { violations: core.violationsOf(raw), raw, framesNotScanned: (world.frames || {})[name] || [], keyboard: { ...KEYBOARD(), ...((world.keyboard || {})[name] || {}) } };
    };
    return {
      async openStory(id, worker = 0) { last[worker] = id; log.push(`open ${id}`); const s = F.STORIES[id]; return { ds: s.ds, state: s.state }; },
      async checkStory(ds, worker = 0) {
        log.push(`scan ${last[worker]}`);
        if ((world.noRoot || []).includes(last[worker])) return null;
        return last[worker] === 'btn--hover' ? result('btn--hover') : { ...result(last[worker]), violations: [], raw: { violations: [] } };
      },
      async storyUnkept(worker = 0) { return (world.unkept || {})[last[worker]] || null; },
      async checkScreen(url, screen) {
        log.push(`screen ${screen.id}`);
        if ((world.failed || []).includes(screen.id)) return { failed: 'settle' };
        const r = screen.id === 'about' ? result('about') : { ...result(screen.id), violations: [], raw: { violations: [] } };
        return { ...r, unkept: (world.unkept || {})[screen.id] || null };
      },
      takeBlocked: () => [],
      async close() { log.push('close'); },
    };
  };
}

// One run as the job makes it: the plan, then the scan. `from` is the archive of an earlier run or null.
async function run(root, from, { world = {}, mode = 'read', release = false, afterPlan = () => {} } = {}) {
  const dir = F.storeDir(from);
  const out = path.join(root, 'ui-web-a11y');
  fs.rmSync(out, { recursive: true, force: true });
  put(root, 'storybook-static/index.json', F.INDEX);
  let todo = null;
  if (mode !== 'count') {
    todo = cache.plan({ root, dir, elements: path.join(root, 'elements.txt'), 'screen-ids': null, storybook: 'storybook-static', built: false });
    put(root, 'storybook-static/index.json', F.INDEX);
  }
  afterPlan();
  const lines = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = (text) => { lines.push(...String(text).split('\n').filter(Boolean)); return true; };
  const log = [];
  let result;
  try {
    const keeper = cache.createKeeper({ root, out, storeDir: dir, mode, env: process.env });
    result = await gate.runScan({ root, elements: path.join(root, 'elements.txt'), out, storybook: path.join(root, 'storybook-static'), routes: null, release, screenIds: null, keeper }, driverOf(world, log));
  } finally {
    process.stderr.write = write;
  }
  const files = F.filesOf(out);
  return {
    todo, log, lines, status: gate.renderScan(result).status, text: gate.renderScan(result).text,
    files: Object.fromEntries(Object.entries(files).filter(([k]) => !k.startsWith('store/')).map(([k, v]) => [k, v.toString('utf8')])),
    archive: files['store/store.json'] ? F.artifact(files) : null,
    scanned: log.filter((l) => l.startsWith('scan ') || l.startsWith('screen ')).map((l) => l.replace(/^scan /, '')).sort().join(', '),
  };
}
const has = (r, text) => assert.ok(r.lines.some((l) => l.includes(text)), `no line with ${JSON.stringify(text)} in\n${r.lines.join('\n')}`);
const EVERY = 'btn--default, btn--hover, card--default, screen about, screen home, screen menu';

async function runCases() {
  const root = F.project();
  let first;
  await test('UI-WA-97 UI-WA-107 a run with no store scans every selected state and screen and says why', async () => {
    first = await run(root, null);
    assert.deepStrictEqual(first.todo, { build: true, app: true, scan: true });
    assert.strictEqual(first.scanned, EVERY);
    assert.strictEqual(first.status, 1);
    assert.ok(/^AXE - screen about image-alt about$/m.test(first.text) && /^AXE src\/btn\/btn\.tsx DS-BTN hover image-alt btn--hover$/m.test(first.text), first.text);
    has(first, '6 states scanned, 0 taken; no store was used: no earlier run');
    has(first, 'published ');
    has(first, 'screen menu has the whole source tree in its key: it has steps or setup');
  });
  let second;
  await test('UI-WA-97 UI-WA-105 a repeated run on an unchanged commit scans nothing and starts nothing, with the same findings, files and exit code', async () => {
    second = await run(root, first.archive);
    assert.deepStrictEqual(second.todo, { build: false, app: false, scan: false });
    assert.strictEqual(second.log.join(' '), '', 'no browser is started');
    assert.strictEqual(second.text, first.text);
    assert.strictEqual(second.status, 1, 'a kept finding turns the job red again');
    assert.deepStrictEqual(second.files, first.files);
    has(second, '0 states scanned, 6 taken from pipeline 41 of the merge request');
  });
  await test('UI-WA-103 UI-WEB-648 a raw file the artifact holds is not stored a second time, and the store of a run that took everything serves the next', async () => {
    const names = Object.keys(F.filesOf(path.join(root, 'ui-web-a11y'))).filter((k) => k.startsWith('store/'));
    assert.deepStrictEqual(names, ['store/store.json']);
    const third = await run(root, second.archive);
    assert.strictEqual(third.log.join(' '), '');
    assert.strictEqual(third.text, first.text);
    assert.deepStrictEqual(third.files, first.files);
  });
  const after = async (changes, expected, options) => {
    for (const [rel, text] of Object.entries(changes)) put(root, rel, text);
    fx.commitAll(root, 'change');
    try {
      const r = await run(root, first.archive, options);
      assert.strictEqual(r.scanned, expected);
      return r;
    } finally {
      fx.git(root, 'reset', '-q', '--hard', 'HEAD~1');
      fx.git(root, 'clean', '-qfd');
    }
  };
  await test('UI-WA-97 UI-WA-99 a changed element scans its states, its host and the screens that reach it', async () => {
    // With no composition adapter an element of the run selects every screen (UI-SCK-43), as `select` does.
    await after({ 'src/btn/btn.tsx': '// implements DS-BTN@1\nexport const Btn = 2;\n' }, EVERY);
    await after({ 'src/card/card.tsx': "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = [Btn];\n" }, 'card--default, screen about, screen home, screen menu');
    const r = await after({ [`${HOME}/home.page.tsx`]: 'export const homePage = 2;\n' }, 'screen home, screen menu');
    assert.ok(r.todo.app && !r.todo.build, JSON.stringify(r.todo));
  });
  await test('UI-WA-98 a changed scan setting or axe version scans everything selected', async () => {
    await after({ '.claude/ui-web.json': { viewport: '800x600', screens: F.SCREENS } }, EVERY);
    const image = tmp('ui-web-a11y-image2');
    put(image, 'axe-core/package.json', { version: '0.0.2' });
    const before = process.env.NODE_PATH;
    process.env.NODE_PATH = image;
    try { assert.strictEqual((await run(root, first.archive)).scanned, EVERY); } finally {
      if (before === undefined) delete process.env.NODE_PATH; else process.env.NODE_PATH = before;
    }
  });
  await test('UI-WA-101 a kept result is judged by the passports of the run', async () => {
    const r = await after({ 'src/ui/base/controls/card/design/card.json': fs.readFileSync(path.join(root, 'src/ui/base/controls/card/design/card.json'), 'utf8').replace('}]', `},{"name":"open","sample":"src/ui/base/controls/card/design/samples/default.html"}]`) }, 'screen about, screen home, screen menu');
    assert.ok(/^MISSING-STORY src\/card\/card\.tsx DS-CARD open$/m.test(r.text), r.text);
  });
  const unkept = async (label, world, name) => {
    await test(label, async () => {
      const one = await run(root, null, { world });
      const two = await run(root, one.archive);
      assert.strictEqual(two.scanned, name);
    });
  };
  await unkept('UI-WA-102 a story whose browser says it is not kept is scanned again', { unkept: { 'card--default': 'it asked for x' } }, 'card--default');
  await unkept('UI-WA-102 a story with no root is never kept', { noRoot: ['card--default'] }, 'card--default');
  await unkept('UI-WA-102 a walk cut off at its cap is never kept', { keyboard: { 'card--default': { cutOff: 200 }, home: { cutOff: 200 } } }, 'card--default, screen home');
  await unkept('UI-WA-102 a state with a frame left out is never kept', { frames: { 'btn--default': ['div > iframe'], about: ['div > iframe'] } }, 'btn--default, screen about');
  await unkept('UI-WA-102 a screen that failed is never kept', { failed: ['home'] }, 'screen home');
  await unkept('UI-WA-102 a dialog that was not found is never kept', { keyboard: { home: { dialogMissing: true } } }, 'screen home');
  await test('UI-WA-100 UI-WA-107 a screen that asked for data is scanned in every run and named with why', async () => {
    const one = await run(root, null, { world: { unkept: { home: 'it asked for data: GET http://127.0.0.1:4300/api/x' } } });
    has(one, 'screen home is not kept: it asked for data: GET http://127.0.0.1:4300/api/x');
    assert.strictEqual((await run(root, one.archive)).scanned, 'screen home');
  });
  await test('UI-WA-99 UI-WA-97 a file written after the plan changes no key and no decision: nothing is opened, and what is kept is kept under the keys of the plan', async () => {
    const env = path.join(root, '.env.local');
    const before = fs.readFileSync(path.join(root, 'src/card/card.tsx'), 'utf8');
    let r;
    try {
      r = await run(root, first.archive, { afterPlan: () => { put(root, '.env.local', 'X=1\n'); put(root, 'src/card/card.tsx', `${before}export const late = 1;\n`); } });
    } finally {
      fs.rmSync(env, { force: true });
      put(root, 'src/card/card.tsx', before);
    }
    assert.deepStrictEqual(r.todo, { build: false, app: false, scan: false });
    assert.strictEqual(r.log.join(' '), '', 'no story is opened');
    assert.strictEqual(r.text, first.text);
    // The store it published serves the next run of the unchanged checkout.
    assert.strictEqual((await run(root, r.archive)).scanned, '');
  });
  await test('UI-WA-102 UI-WA-107 a story that runs into a limit is named once for its state, as a screen is, and another reason names no story', async () => {
    for (const why of ['its requests could not be judged in time', 'its requests could not be watched']) {
      const r = await run(root, null, { world: { unkept: { 'card--default': why } } });
      assert.deepStrictEqual(r.lines.filter((l) => l.includes(' story ')), [`ui-web-a11y: store: story DS-CARD default is not kept: ${why}`]);
    }
    const other = await run(root, null, { world: { unkept: { 'card--default': 'it asked for x' } } });
    assert.deepStrictEqual(other.lines.filter((l) => l.includes(' story ')), []);
  });
  await test('UI-WA-104 the push run reads no store, scans everything and publishes one; the release run publishes none and says so', async () => {
    const push = await run(root, first.archive, { mode: 'write' });
    assert.strictEqual(push.scanned, EVERY);
    assert.ok(push.archive !== null);
    const release = await run(root, first.archive, { mode: 'count', release: true });
    assert.strictEqual(release.scanned, EVERY);
    assert.strictEqual(release.archive, null);
    has(release, '6 states scanned, 0 taken; no store was used: a release run reads none');
  });
  await test('UI-WA-103 UI-WEB-647 a run that fails part way publishes what it scanned', async () => {
    const dir = F.storeDir(null);
    const out = path.join(root, 'ui-web-a11y');
    fs.rmSync(out, { recursive: true, force: true });
    cache.plan({ root, dir, elements: path.join(root, 'elements.txt'), 'screen-ids': null, storybook: 'storybook-static', built: false });
    put(root, 'storybook-static/index.json', F.INDEX);
    const keeper = cache.createKeeper({ root, out, storeDir: dir, mode: 'read', env: process.env });
    const driver = driverOf({}, []);
    const broken = async () => { const d = await driver(); return { ...d, checkScreen: async () => { throw new Error('the application went away'); } }; };
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = () => true;
    try {
      await assert.rejects(gate.runScan({ root, elements: path.join(root, 'elements.txt'), out, storybook: path.join(root, 'storybook-static'), routes: null, release: false, screenIds: null, keeper }, broken), /went away/);
    } finally {
      process.stderr.write = write;
    }
    assert.ok(Object.keys(JSON.parse(fs.readFileSync(path.join(out, 'store', 'store.json'), 'utf8')).entries).length >= 3);
  });
}

// ---- a store that is hand-made (UI-WA-103, UI-WEB-649) -----------------------------------------------------------
async function hostileCases() {
  const RAW = JSON.stringify({ violations: [] });
  const entry = (more) => ({ id: 'screen:a', key: 'a'.repeat(64), kind: 'screen', data: { keyboard: KEYBOARD() }, picture: { path: 'r.json', sha256: sha(RAW), bytes: Buffer.byteLength(RAW) }, ...more });
  const open = (entries, raw = RAW, format = 'ui-web-a11y-store/1') => {
    const file = path.join(tmp('ui-web-a11y-hostile'), 'a.zip');
    fs.writeFileSync(file, F.artifact({ 'store/store.json': JSON.stringify({ format, stories: null, entries }), 'r.json': raw }));
    return cache.store.openStore(file);
  };
  await test('UI-WA-103 a sound entry is read', async () => {
    assert.ok(open([entry({})]).get('screen:a', 'a'.repeat(64)));
  });
  const bad = [
    ['another key', entry({ key: 'b'.repeat(64) })],
    ['no keyboard', entry({ data: {} })],
    ['a line break in a target of the walk', entry({ data: { keyboard: { ...KEYBOARD(), trap: 'a\nAXE x' } } })],
    ['a dialog that was not found', entry({ data: { keyboard: { ...KEYBOARD(), dialogMissing: true } } })],
    ['a walk that was cut off', entry({ data: { keyboard: { ...KEYBOARD(), cutOff: 3 } } })],
    ['a result with no raw file', entry({ picture: null })],
    ['a path that leaves the store', entry({ picture: { path: '../r.json', sha256: sha(RAW), bytes: 17 } })],
    ['another checksum', entry({ picture: { path: 'r.json', sha256: 'c'.repeat(64), bytes: Buffer.byteLength(RAW) } })],
    ['a kind of the screenshot job', entry({ kind: 'sample' })],
  ];
  for (const [name, e] of bad) {
    await test(`UI-WA-103 UI-WEB-649 ${name}: the entry is not used`, async () => {
      assert.strictEqual(open([e]).get('screen:a', 'a'.repeat(64)), null);
    });
  }
  for (const [name, raw] of [['no JSON', 'x'], ['no list of violations', '{}'], ['a target with a line break', JSON.stringify({ violations: [{ id: 'x', nodes: [{ target: ['a\nAXE y'] }] }] })]]) {
    await test(`UI-WA-103 UI-WEB-649 a raw file with ${name} is not used`, async () => {
      const held = open([entry({ picture: { path: 'r.json', sha256: sha(raw), bytes: Buffer.byteLength(raw) } })], raw);
      assert.strictEqual(held.get('screen:a', 'a'.repeat(64)), null);
    });
  }
  await test('UI-WA-103 a store of the screenshot job is none', async () => {
    assert.match(open([entry({})], RAW, 'ui-web-shot-store/1').reason, /another format/);
  });
}

// ---- what the browser is watched for (UI-WA-100), against a stand-in for its context ----------------------------------
function context() {
  const on = {};
  const c = {
    workers: [],
    on: (name, fn) => { (on[name] = on[name] || []).push(fn); },
    emit: (name, value) => (on[name] || []).forEach((fn) => fn(value)),
    exposeBinding: async (name, fn) => { c.blind = fn; },
    addInitScript: async () => {},
    serviceWorkers: () => c.workers,
  };
  return c;
}
const ORIGIN = 'http://127.0.0.1:4300';
const BODY = Buffer.from('{"save":"Save"}\n');
function request({ url = `${ORIGIN}/i18n/en.json`, method = 'GET', type = 'fetch', status = 200, body = BODY, fromWorker = false, redirected = null, state = 'finished' } = {}) {
  const response = { status: () => status, body: async () => body, fromServiceWorker: () => fromWorker };
  return { state, url: () => url, method: () => method, resourceType: () => type, redirectedFrom: () => redirected, response: async () => response };
}
async function verdict(requests, more = () => {}) {
  const c = context();
  const watch = await cache.watchScreen(c, { origin: ORIGIN, hashes: new Set([sha(BODY)]) });
  for (const r of requests) {
    c.emit('request', r);
    if (r.state === 'finished') c.emit('requestfinished', r);
    if (r.state === 'failed') c.emit('requestfailed', r);
  }
  more(c);
  return watch.finish();
}

async function watchCases() {
  const kept = async (label, requests) => test(`UI-WA-100 kept: ${label}`, async () => assert.strictEqual(await verdict(requests), null));
  const refused = async (label, why, requests, more) => test(`UI-WA-100 not kept: ${label}`, async () => assert.match(String(await verdict(requests, more)), why));
  await kept('a page, its script and its image', [request({ type: 'document', url: `${ORIGIN}/`, body: Buffer.from('other') }), request({ type: 'script', body: Buffer.from('x') }), request({ type: 'image', url: 'data:image/png;base64,AA' })]);
  await kept('a fetch and an XHR of its own origin answered by a file of the key', [request(), request({ type: 'xhr' })]);
  await refused('the same file of another origin', /asked another origin/, [request({ url: 'http://127.0.0.1:4301/i18n/en.json' })]);
  await refused('another method', /asked for data: POST/, [request({ method: 'POST' })]);
  await refused('a 304', /asked for data/, [request({ status: 304 })]);
  await refused('a redirect', /asked for data/, [request({ status: 302 }), request({ redirected: {} })]);
  await refused('the end of a redirect alone', /asked for data/, [request({ redirected: {} })]);
  await refused('a body one byte off', /asked for data/, [request({ body: Buffer.from('{"save":"Savf"}\n') })]);
  await refused('a file the key does not hold', /asked for data/, [request({ body: Buffer.from('another file of the tree') })]);
  await refused('a service worker answering', /asked for data/, [request({ fromWorker: true })]);
  await refused('an event stream', /asked for data/, [request({ type: 'eventsource' })]);
  await refused('a beacon', /asked for data: POST/, [request({ type: 'ping', method: 'POST' })]);
  await refused('a request that was aborted or failed', /aborted or failed/, [request({ type: 'image', state: 'failed' })]);
  await refused('a status of 400 or more', /status 404/, [request({ type: 'stylesheet', status: 404 })]);
  await refused('a request still open', /not answered/, [request({ type: 'image', state: 'open' })]);
  await refused('a WebSocket', /WebSocket to ws:/, [], (c) => c.emit('page', { on: (_, fn) => fn({ url: () => 'ws://127.0.0.1:4300/live' }) }));
  await refused('a shared worker, whose requests are not seen', /SharedWorker/, [], (c) => c.blind(null, 'SharedWorker'));
  await refused('a service worker in the context', /service worker/, [], (c) => { c.workers = [{}]; });
  await kept('every kind that loads a part of the page, from its own origin', ['document', 'stylesheet', 'script', 'image', 'font', 'media'].map((type) => request({ type, body: Buffer.from('no file of the tree') })));
  // A preload of `fetch` and a prefetch are `other`.
  await kept('a preload of its own static file', [request({ type: 'other' }), request({ type: 'manifest' }), request({ type: 'texttrack' })]);
  for (const type of ['other', 'manifest', 'texttrack', 'cspviolationreport', 'a-kind-of-tomorrow']) {
    await refused(`a ${type} answer that is no file of the key`, /asked for data/, [request({ type, body: Buffer.from('from a backend') })]);
  }
  await refused('a script of another origin, a JSONP answer or a configuration of a backend', /asked another origin/, [request({ type: 'script', url: 'http://127.0.0.1:4301/config.js' })]);
  await refused('a stylesheet of another origin', /asked another origin/, [request({ type: 'stylesheet', url: 'http://localhost:4300/a.css' })]);
  await test('UI-WA-100 the first request that stops the keeping is named', async () => {
    assert.match(await verdict([request(), request({ url: `${ORIGIN}/api/one`, body: Buffer.from('1') }), request({ url: `${ORIGIN}/api/two`, body: Buffer.from('2') })]), /api\/one/);
  });
  await test('UI-WA-102 a story may ask its own Storybook alone', async () => {
    const c = context();
    const watch = await cache.watchStory(c, async () => 'http://127.0.0.1:5000');
    c.emit('request', { url: () => 'http://127.0.0.1:5000/iframe.html' });
    c.emit('request', { url: () => 'data:text/plain,x' });
    assert.strictEqual(await watch.verdict(), null);
    for (const url of ['http://example.invalid/pic.png', 'http://127.0.0.1:4300/api', 'file:///etc/hosts']) {
      watch.reset();
      c.emit('request', { url: () => url });
      assert.match(await watch.verdict(), /asked for/);
    }
    watch.reset();
    assert.strictEqual(await watch.verdict(), null);
  });
}

// ---- React Native keeps nothing (UI-WA-108) -----------------------------------------------------------------------------------
async function reactNativeCases() {
  await test('UI-WA-108 the React Native gate refuses the store options and its job keeps and reads nothing', async () => {
    const rn = path.join(fx.repo, 'stack', 'ui-react-native', 'tooling');
    const r = cp.spawnSync(process.execPath, [path.join(rn, 'ui-rn-a11y.cjs'), 'scan', '--elements', 'e', '--out', 'o', '--store', 'read'], { encoding: 'utf8' });
    assert.strictEqual(r.status, 2, r.stderr);
    assert.match(r.stderr, /unknown option --store/);
    for (const name of fs.readdirSync(rn)) assert.ok(!/a11y-cache|UI_WEB_A11Y_STORE|createKeeper|--store-dir/.test(fs.readFileSync(path.join(rn, name), 'utf8')), name);
  });
}

// ---- the body of the job with nothing left to scan (UI-WA-105, UI-WA-106, UI-WA-104) --------------------------------------
async function jobCases() {
  const root = F.project({ layer: true, screens: [F.SCREENS[0]] });
  put(root, 'node_modules/storybook/package.json', '{}');
  const origin = tmp('ui-web-a11y-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  put(root, 'design/tokens/t.json', { a: { $value: '2' } });
  fx.commitAll(root, 'token');

  const api = { zip: null, asked: 0 };
  const server = http.createServer((req, res) => {
    api.asked++;
    const url = new URL(req.url, 'http://x');
    const send = (status, body) => { res.writeHead(status); res.end(body); };
    if (url.pathname.endsWith('/pipelines')) return send(200, JSON.stringify(api.zip === null || url.searchParams.get('source') ? [] : [{ id: 5 }]));
    if (/\/pipelines\/5\/jobs$/.test(url.pathname)) return send(200, JSON.stringify([{ id: 8, name: 'ui-web-a11y', status: 'failed', artifacts: [{ file_type: 'archive' }] }]));
    if (url.pathname.endsWith('/jobs/8/artifacts/ui-web-a11y/store/store.json')) return send(200, '{}');
    if (url.pathname.endsWith('/jobs/8/artifacts')) return send(200, api.zip);
    return send(404, '{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const stubs = tmp('ui-web-a11y-job-stubs');
  fs.writeFileSync(path.join(stubs, 'npm'), '#!/bin/sh\necho "npm $*" >> "$STUB_LOG"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(stubs, 'npx'), '#!/bin/sh\necho "npx $*" >> "$STUB_LOG"\n', { mode: 0o755 });
  // The self-test needs a browser; every other command is the real one.
  fs.writeFileSync(path.join(stubs, 'node'), '#!/bin/sh\ncase "$*" in *"ui-web-a11y.cjs self-test"*) echo self-test >> "$STUB_LOG"; exit 0 ;; esac\nexec "$REAL_NODE" "$@"\n', { mode: 0o755 });
  const job = (mode, env = {}) => new Promise((resolve) => {
    fs.rmSync(path.join(root, 'stub.log'), { force: true });
    fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
    const child = cp.spawn('sh', ['.claude/stack/ui-web/tooling/ui-web-a11y-job.sh', mode], {
      cwd: root,
      env: {
        ...process.env, PATH: `${stubs}${path.delimiter}${process.env.PATH}`, STUB_LOG: path.join(root, 'stub.log'), REAL_NODE: process.execPath,
        CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main', UI_WEB_IMAGE: 'r/agent-core-ui-web:v1.64.1-3', CI_JOB_IMAGE: '', CI_JOB_TOKEN: 't', CI_PROJECT_ID: '7', CI_JOB_ID: '99', CI_DEFAULT_BRANCH: 'main',
        CI_MERGE_REQUEST_REF_PATH: 'refs/merge-requests/1/head', AGENT_CORE_CI_SERVER_URL: `http://127.0.0.1:${server.address().port}`, UI_WEB_A11Y_STORE: '', ...env,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('close', (status) => resolve({ status, stdout, stderr, calls: fs.existsSync(path.join(root, 'stub.log')) ? fs.readFileSync(path.join(root, 'stub.log'), 'utf8').trim().split('\n') : [] }));
  });

  await test('UI-WA-104 another value of UI_WEB_A11Y_STORE is exit 2 naming the variable, before the install', async () => {
    for (const mode of ['mr', 'full', 'push']) {
      const r = await job(mode, { UI_WEB_A11Y_STORE: 'no' });
      assert.strictEqual(r.status, 2, `${mode}: ${r.stderr}`);
      assert.match(r.stderr, /UI_WEB_A11Y_STORE/);
      assert.deepStrictEqual(r.calls, []);
    }
  });
  // The store of an earlier run of this checkout, as the engine writes it.
  const earlier = await run(root, null);
  api.zip = earlier.archive;
  await test('UI-WA-105 UI-WA-106 with every result kept the job installs, builds, starts and self-tests nothing, and judges everything', async () => {
    fs.rmSync(path.join(root, 'ui-web-a11y'), { recursive: true, force: true });
    const r = await job('mr', { UI_WEB_APP_START: 'npm run start', UI_WEB_APP_URL: 'http://127.0.0.1:4300' });
    assert.deepStrictEqual(r.calls, [], r.stderr);
    assert.ok(/^AXE src\/btn\/btn\.tsx DS-BTN hover image-alt btn--hover$/m.test(r.stdout), r.stdout);
    assert.match(r.stderr, /store: 0 states scanned, 4 taken from pipeline 5 of the merge request/);
  });
  await test('UI-WA-104 off reads nothing: the job installs, builds, self-tests and scans', async () => {
    api.asked = 0;
    const r = await job('mr', { UI_WEB_A11Y_STORE: 'off', UI_WEB_STORYBOOK_BUILD: 'echo built >> "$STUB_LOG"; exit 3', UI_WEB_APP_START: 'sleep 30', UI_WEB_APP_URL: 'http://127.0.0.1:4300' });
    assert.strictEqual(api.asked, 0);
    assert.ok(r.calls[0].startsWith('npm ci') && r.calls.includes('built'), r.calls.join('\n'));
  });
  const out = path.join(root, 'ui-web-a11y');
  const bytesOf = () => Object.values(F.filesOf(out)).reduce((n, b) => n + b.length, 0);
  const kept = () => JSON.parse(F.filesOf(out)['store/store.json'].toString('utf8')).entries.map((e) => e.id);
  const app = { UI_WEB_APP_START: 'npm run start', UI_WEB_APP_URL: 'http://127.0.0.1:4300' };
  await test('UI-WA-103 UI-WA-107 UI-WEB-681 UI-WEB-682 UI-WEB-684 results are left out under the default limit, the log says so, the findings stay, and the next run scans those again', async () => {
    fs.rmSync(out, { recursive: true, force: true });
    const whole = await job('mr', app);
    const all = kept();
    const size = bytesOf();
    fs.rmSync(out, { recursive: true, force: true });
    put(root, 'ui-web-a11y/seed.bin', Buffer.alloc(90 * 1048576 - size + 1));
    const r = await job('mr', app);
    assert.ok(bytesOf() <= 90 * 1048576, String(bytesOf()));
    assert.deepStrictEqual([r.status, r.stdout], [whole.status, whole.stdout]);
    const gone = all.filter((id) => !kept().includes(id));
    assert.ok(gone.length > 0 && kept().length > 0, `${gone.join()} of ${all.join()}`);
    assert.ok(r.stderr.includes(`ui-web-a11y: store: ${gone.length} entries left out to keep the artifact within the limit of 90 MB (UI_WEB_ARTIFACT_LIMIT_MB)`), r.stderr);
    assert.ok(r.stderr.includes(`published ${kept().length} entries`), r.stderr);
    // A run over that store scans exactly the states it lacks.
    const next = await run(root, F.artifact(F.filesOf(out)));
    assert.deepStrictEqual(next.log.filter((l) => /^(?:scan|screen) /.test(l)).map((l) => l.replace(/^scan /, 'story:').replace(/^screen /, 'screen:')).sort(), gone.sort());
    fs.rmSync(out, { recursive: true, force: true });
    put(root, 'ui-web-a11y/seed.bin', Buffer.alloc(90 * 1048576 - size + 1));
    const raised = await job('mr', { ...app, UI_WEB_ARTIFACT_LIMIT_MB: '91' });
    assert.deepStrictEqual(kept(), all);
    assert.ok(!raised.stderr.includes('UI_WEB_ARTIFACT_LIMIT_MB'), raised.stderr);
    fs.rmSync(out, { recursive: true, force: true });
  });
  await test('UI-WEB-682 another value of UI_WEB_ARTIFACT_LIMIT_MB is exit 2 naming the variable, before the install', async () => {
    for (const mode of ['mr', 'full', 'push']) {
      const r = await job(mode, { UI_WEB_ARTIFACT_LIMIT_MB: '0' });
      assert.strictEqual(r.status, 2, `${mode}: ${r.stderr}`);
      assert.match(r.stderr, /UI_WEB_ARTIFACT_LIMIT_MB/);
      assert.deepStrictEqual(r.calls, []);
    }
  });
  // A tree with no lockfile and nothing left to scan: the refusal is made all the same, under the name of this job.
  fs.rmSync(path.join(root, 'package-lock.json'));
  fx.commitAll(root, 'no lockfile');
  api.zip = (await run(root, null)).archive;
  await test('UI-WA-105 UI-WEB-42 the lockfile refusal of a run that installs nothing carries the name of the job', async () => {
    const r = await job('mr', { UI_WEB_APP_START: 'npm run start', UI_WEB_APP_URL: 'http://127.0.0.1:4300' });
    assert.strictEqual(r.status, 2, `${r.stdout}\n${r.stderr}`);
    assert.deepStrictEqual(r.calls, []);
    assert.match(r.stderr, /^ui-web-a11y: no lockfile /m);
  });
  await new Promise((resolve) => server.close(resolve));
}

// ---- a browser call that never settles (UI-WA-102) ----------------------------------------------------------------
const never = () => new Promise(() => {});
// The value of a promise, or 'hung' after `ms`.
const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(() => resolve('hung'), ms); })]).finally(() => clearTimeout(timer));
};

async function boundCases() {
  await test('UI-WA-102 a response that never comes, as that of the script of a service worker can, ends the judgement and the screen is not kept', async () => {
    const stuck = { state: 'finished', url: () => `${ORIGIN}/sw.js`, method: () => 'GET', resourceType: () => 'script', redirectedFrom: () => null, response: never };
    assert.match(String(await within(verdict([stuck]), 30000)), /could not be judged in time/);
  });

  const core = require(path.join(LAYERS, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
  const browser = require(path.join(LAYERS, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  const profile = { name: 'ui-web-a11y', rootAttr: 'data-ds', storyAttrs: { ds: 'a', state: 'b' } };
  // A stand-in for the browser: a screen that answers 404, and `close` of a context or a browser as `stuck` says.
  async function driven(stuck, keeping, run) {
    const launch = browser.launch;
    const seen = { launched: 0, contexts: 0 };
    browser.launch = async () => {
      seen.launched++;
      return {
        newContext: async () => {
          const n = seen.contexts++;
          return {
            route: async () => {}, on: () => {}, exposeBinding: never, addInitScript: async () => {}, serviceWorkers: () => [],
            newPage: async () => ({ on: () => {}, goto: async () => ({ status: () => 404 }) }),
            close: stuck.context === n ? never : async () => {},
          };
        },
        close: stuck.browser ? never : async () => {},
      };
    };
    const lines = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = (text) => { lines.push(String(text)); return true; };
    try {
      const value = await within((async () => {
        const driver = await core.createDriver(profile, { viewport: { width: 1, height: 1 }, storybookDir: tmp('ui-web-a11y-bound'), appOrigin: ORIGIN, keeping, closeTimeoutMs: 200 });
        return run(driver);
      })(), 30000);
      return { seen, lines, value };
    } finally {
      process.stderr.write = write;
      browser.launch = launch;
    }
  }
  const screen = (driver, id) => driver.checkScreen(ORIGIN, { id, screen: id, state: null, path: '/x', steps: [], setup: null });
  await test('UI-WA-102 a context that does not close is given up: the state returns, the log says so, the next one has a browser of its own and the driver still closes', async () => {
    // Context 0 is that of the story page of the first worker, context 1 that of the first screen state.
    const r = await driven({ context: 1, browser: true }, null, async (driver) => {
      const one = await screen(driver, 'one');
      const two = await screen(driver, 'two');
      await driver.close();
      return [one, two];
    });
    assert.deepStrictEqual(r.value, [{ failed: 'status 404' }, { failed: 'status 404' }]);
    assert.strictEqual(r.seen.launched, 2);
    assert.ok(r.lines.some((l) => /screen one: .*did not close/.test(l)), r.lines.join(''));
  });
  await test('UI-WA-102 a story whose watch is never ready says that limit', async () => {
    const r = await driven({}, { story: never, screen: async () => null }, (driver) => driver.storyUnkept(0));
    assert.strictEqual(r.value, 'its requests could not be watched');
  });
  await test('UI-WA-102 a watch that is never ready does not hold the state', async () => {
    const keeping = { story: async () => null, screen: (context) => cache.watchScreen(context, { origin: ORIGIN, hashes: new Set() }) };
    const r = await driven({}, keeping, (driver) => screen(driver, 'one'));
    assert.deepStrictEqual(r.value, { failed: 'status 404' });
  });
}

// ---- the exit of the command (UI-WA-102) ------------------------------------------------------------------------------
// The command itself with a stand-in for the browser, run once with everything closing and once with something that never closes and keeps
// the process alive, as a real connection does. What a run ends with and says does not depend on that.
const STAND = (layers) => `const path = require('path');
const lib = (...p) => path.join(${JSON.stringify(layers)}, 'stack', ...p);
const browser = require(lib('ui', 'tooling', 'ui-browser.cjs'));
const kind = process.env.KIND;
const hang = process.env.HANG;
// The limit of 15 s is not waited out here.
const race = browser.raceDeadline;
browser.raceDeadline = (promise, deadline) => race(promise, Math.min(deadline, Date.now() + 300));
const never = () => { setInterval(() => {}, 1000); return new Promise(() => {}); };
const long = 'x'.repeat(200000) + ' END';
const thrown = () => {
  if (kind === 'usage') return new (require(lib('ui', 'tooling', 'ui-linkage.cjs')).UsageError)(long);
  if (kind === 'config') return new (require(lib('ui-web', 'tooling', 'ui-web-config.cjs')).ConfigError)(long);
  if (kind === 'fail') return new (require(lib('ui', 'tooling', 'ui-screenshots-core.cjs')).FailError)(long);
  if (kind === 'browser') return new browser.BrowserError(long);
  if (kind === 'unknown') return new TypeError(long);
  return long;
};
let contexts = 0;
browser.launch = async () => ({
  newContext: async () => {
    const screen = contexts++ > 0;
    return {
      route: async () => {}, on: () => {},
      // Given up in the middle of the run, for a case that fails after that.
      close: screen && hang === 'context' ? never : async () => {},
      newPage: async () => ({ on: () => {}, goto: async () => ({ status: () => 404 }) }),
    };
  },
  close: () => {
    if (kind === 'rejection') Promise.reject(new Error('a promise nobody reads END'));
    return hang === 'browser' ? never() : Promise.resolve();
  },
});
if (!['success', 'findings', 'rejection'].includes(kind)) {
  const launch = browser.launch;
  browser.launch = async () => {
    const made = await launch();
    const open = made.newContext;
    made.newContext = async () => {
      const context = await open();
      if (contexts > 1) context.newPage = async () => { throw thrown(); };
      return context;
    };
    return made;
  };
}
`;

async function exitCases() {
  const root = F.project({ screens: [F.SCREENS[0]] });
  put(root, 'storybook-static/index.json', { v: 5, entries: {} });
  put(root, 'lone.txt', 'DS-LONE\n');
  put(root, 'btn.txt', 'DS-BTN\n');
  put(root, 'no-screens.txt', '');
  put(root, 'routes.txt', `/home\n${Array.from({ length: 4000 }, (_, i) => `/route-that-no-screen-has/${i}`).join('\n')}\n`);
  const stand = path.join(tmp('ui-web-a11y-exit'), 'stand.cjs');
  fs.writeFileSync(stand, STAND(LAYERS));
  // Read through pipes that are not drained for a while, as the log of a job can be.
  const command = (kind, hang) => new Promise((resolve) => {
    const file = (name) => path.join(root, name);
    const opened = !['success', 'findings'].includes(kind);
    const args = ['-r', stand, path.join(TOOLING, 'ui-web-a11y.cjs'), 'scan', '--root', root, '--elements', file(kind === 'findings' ? 'btn.txt' : 'lone.txt'), '--out', file(`ui-web-a11y/${kind}-${hang}`)];
    if (!opened) args.push('--screen-ids', file('no-screens.txt'));
    if (kind === 'findings') args.push('--routes', file('routes.txt'));
    const child = cp.spawn(process.execPath, args, { env: { ...process.env, KIND: kind, HANG: hang } });
    const out = [];
    const err = [];
    child.stdout.on('data', (c) => out.push(c));
    child.stderr.on('data', (c) => err.push(c));
    child.stdout.pause();
    child.stderr.pause();
    setTimeout(() => { child.stdout.resume(); child.stderr.resume(); }, 1500);
    const timer = setTimeout(() => child.kill('SIGKILL'), 40000);
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      // Node writes its own report with the line ends of the platform.
      const stderr = Buffer.concat(err).toString('utf8').replace(/\r\n/g, '\n');
      resolve({ status, signal, stdout: Buffer.concat(out).toString('utf8'), stderr, said: stderr.split('\n').filter((l) => !/did not close within/.test(l)).join('\n'), gave: /did not close within 15 s/.test(stderr) });
    });
  });
  const table = [
    ['success', 0, (r) => assert.strictEqual(r.stdout, 'ui-web-a11y: OK (0 states)\n')],
    ['findings', 1, (r) => assert.ok(r.stdout.length > 100000 && r.stdout.includes('ROUTE-NOT-COVERED /route-that-no-screen-has/999\n') && /^MISSING-STORY src\/btn\/btn\.tsx DS-BTN hover$/m.test(r.stdout), String(r.stdout.length))],
    ['usage', 2, (r) => assert.strictEqual(r.said, `ui-web-a11y: ${'x'.repeat(200000)} END\n`)],
    ['config', 2, (r) => assert.strictEqual(r.said, `ui-web-a11y: ${'x'.repeat(200000)} END\n`)],
    ['fail', 1, (r) => assert.strictEqual(r.said, `ui-web-a11y: ${'x'.repeat(200000)} END\n`)],
    ['browser', 1, (r) => assert.strictEqual(r.said, `ui-web-a11y: ${'x'.repeat(200000)} END\n`)],
    // Node reports these itself when nothing was given up, so the two runs say the same in words of their own. Its report is not waited for by
    // a pipe that is not drained (on Linux it is cut off there); what the command prints itself, after something was given up, is whole.
    ['unknown', 1, (r) => assert.ok((r.gave ? r.stderr.includes(`TypeError: ${'x'.repeat(200000)} END\n`) : r.stderr.includes(`TypeError: ${'x'.repeat(1000)}`)) && /stand\.cjs/.test(r.stderr), r.stderr.slice(-600)), 'own'],
    ['value', 1, (r) => assert.ok(r.gave ? r.stderr.includes(`${'x'.repeat(200000)} END`) : r.stderr.includes('x'.repeat(1000)), r.stderr.slice(-600)), 'own'],
    ['rejection', 1, (r) => assert.ok(r.stderr.includes('a promise nobody reads END'), r.stderr.slice(-600)), 'own'],
  ];
  const results = new Map();
  const runs = table.flatMap(([kind]) => ['', kind === 'rejection' ? 'context' : 'browser'].map((hang) => [kind, hang]));
  let next = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (next < runs.length) {
      const [kind, hang] = runs[next++];
      results.set(`${kind} ${hang === '' ? 'closing' : 'given up'}`, await command(kind, hang));
    }
  }));
  for (const [kind, status, says, words] of table) {
    await test(`UI-WA-102 UI-WA-53 the exit of a run, ${kind}: the same with something given up as with nothing given up`, async () => {
      const clean = results.get(`${kind} closing`);
      // The case of the rejection gives up the context of its screen first and leaves the promise when the browser closes.
      const held = results.get(`${kind} given up`);
      for (const r of [clean, held]) {
        assert.deepStrictEqual([r.signal, r.status], [null, status], r.stderr.slice(-600));
        says(r);
      }
      assert.strictEqual(clean.gave, false);
      assert.strictEqual(held.gave, true, 'something was given up');
      assert.strictEqual(held.stdout, clean.stdout);
      if (words !== 'own') assert.strictEqual(held.said, clean.said);
    });
  }
}

// ---- the settle of a root that came late (UI-WA-102) ----------------------------------------------------------------
async function lateRootCases() {
  const browser = require(path.join(LAYERS, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  // A page whose root is there, and whose settle answers whether it gave up on an image.
  const pageOf = (gaveUp) => ({ evaluateHandle: async () => ({ asElement: () => ({}) }), addStyleTag: async () => {}, evaluate: async () => gaveUp });
  for (const [gaveUp, calls] of [[true, 1], [false, 0]]) {
    await test(`UI-WA-102 the wait for a root tells ${gaveUp ? 'that its settle gave up on an image' : 'nothing when the images came'}`, async () => {
      let told = 0;
      await browser.waitForRoot(pageOf(gaveUp), 'DS-BTN', 'data-ds', { onLapse: () => { told++; } });
      assert.strictEqual(told, calls);
    });
  }
}

(async () => {
  await keyCases();
  await runCases();
  await hostileCases();
  await watchCases();
  await reactNativeCases();
  await lateRootCases();
  await boundCases();
  await exitCases();
  await jobCases();
  finish('the kept accessibility results: the keys, a hand-made store, a repeated run, the requests of a screen and the job with nothing to scan');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
