// tests/lib/ui-run-ended-cases.cjs — the cases of tests/ui-run-ended.test.sh (facts UI-WA-107, UI-WA-116, UI-WA-117, UI-WEB-655, UI-WEB-700,
// UI-WEB-701, UI-RNA-61, UI-RN-80): a scan and a compare that are ended by a signal. The record and its line by itself, the real
// accessibility job script with the real scan engine and keeper against a stub browser that ends the process, and the real compare
// engine against the browser-free renderer. A browser lost under a call, one that never settles included, is a stand-in of Playwright
// under the real engines; the whole job scripts of both layers are run with a fake renderer or driver that ends the process. The cases
// that send signals need a POSIX system and are left out on Windows. A real browser killed under a scan
// is tests/ui-web-a11y-lost-browser.test.sh. Node core only.

'use strict';

require('./closed-env.cjs');

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, put, tmp, finish } = require('./ui-assert.cjs');
const F = require('./ui-web-a11y-store-fixture.cjs');
const webFixture = require('./ui-web-fixture.cjs');
const rnFixture = require('./ui-rn-fixture.cjs');
const records = require('../../stack/ui/tooling/ui-run-record.cjs');
const shotStore = require('../../stack/ui-web/tooling/ui-web-shot-store.cjs');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');

const { fx } = F;
const REPO = fx.repo;
const POSIX = process.platform !== 'win32';

async function test(label, fn) {
  try { await fn(); check(label, true); } catch (e) { check(label, false, String(e.stack).split('\n').slice(0, 20).join('\n')); }
}

const shells = POSIX ? ['sh', 'dash', 'bash'].filter((s) => cp.spawnSync(s, ['-c', 'true']).status === 0) : [];

// The process is started as a group of its own, so a signal to "the group" reaches what it started and nothing else.
function start(command, args, options) {
  return new Promise((resolve) => {
    const child = cp.spawn(command, args, { detached: POSIX, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
  });
}

const LINE = 'the run was ended from outside or ran out of memory';

// ---- the record by itself ---------------------------------------------------------------------------------
function recordCases() {
  const dir = tmp('ui-run-record');
  const file = (name) => path.join(dir, name);
  const env = (f, id = 'r1') => ({ [records.VARIABLE]: f, [records.ID_VARIABLE]: id });
  return test('UI-WA-116 the line names the signal of the status, the states done and the open ones; a torn last line is dropped', async () => {
    const f = file('a');
    records.createRun('ui-web-a11y', env(f));
    assert.strictEqual(records.reportLine(f, 'r1', 'ui-web-a11y', 143), `ui-web-a11y: ${LINE} (signal TERM, status 143): the states were not counted yet`);
    fs.rmSync(f);
    const run = records.createRun('ui-web-a11y', env(f));
    run.total(6);
    run.begin(0, 'story a--a');
    run.end(0, {}, 1);
    run.begin(1, 'story a--b');
    run.begin(2, 'screen home');
    fs.appendFileSync(f, '{"d":1,"c":2');
    assert.strictEqual(records.reportLine(f, 'r1', 'ui-web-a11y', 137), `ui-web-a11y: ${LINE} (signal KILL, status 137): 1 of 6 states done; open: story a--b, screen home`);
    // The signal numbers are those of the system.
    if (POSIX) assert.strictEqual(records.reportLine(f, 'r1', 'ui-web-a11y', 134).includes('(signal ABRT, status 134)'), true);
    // A record of another run or of another command is not read.
    assert.strictEqual(records.read(f, 'r2', 'ui-web-a11y'), null);
    assert.strictEqual(records.read(f, 'r1', 'ui-web-screenshots'), null);
  });
}

// ---- the accessibility job -----------------------------------------------------------------------------------------
// The command of the job in the project's copy of the layer: the real scan engine and keeper, the browser a stub that ends the process
// as END says when it is asked for its END_AT-th state.
const STUB_SCAN = `
const fs = require('fs');
const path = require('path');
const gate = require('./ui-web-a11y.real.cjs');
const cache = require('./ui-web-a11y-cache.cjs');
const core = require('../../ui/tooling/ui-a11y-core.cjs');
const argv = process.argv.slice(2);
const value = (name) => { const at = argv.indexOf(name); return at < 0 ? null : argv[at + 1]; };
if (argv[0] === 'self-test') process.exit(0);
const STORIES = JSON.parse(process.env.STUB_STORIES);
let asked = 0;
const end = async () => {
  if (++asked !== Number(process.env.END_AT)) return;
  const how = process.env.END;
  if (how === 'KILL') process.kill(process.pid, 'SIGKILL');
  else if (how === 'ABRT') process.abort();
  else if (how === 'TERM-group') process.kill(0, 'SIGTERM');
  else if (how === 'TERM-shell') { process.kill(process.ppid, 'SIGTERM'); return; }
  else if (how === 'HANG') { globalThis.loseBrowser(); await new Promise(() => {}); }
  await new Promise((resolve) => setTimeout(resolve, 60000));
};
const result = () => ({ violations: [], raw: { violations: [] }, framesNotScanned: [], keyboard: { unreachable: [], notVisible: [], trap: null, focusEscaped: null, leak: null, escapeNotClosed: null, empty: false, cutOff: null } });
const driver = async () => {
  let story = null;
  if (process.env.END === 'HANG') await require('../../ui/tooling/ui-browser.cjs').launch();
  return {
    async openStory(id) { await end(); story = id; return { ds: STORIES[id].ds, state: STORIES[id].state }; },
    async checkStory() { return result(); },
    async storyUnkept() { return null; },
    async checkScreen() { await end(); return { ...result(), unkept: null }; },
    takeBlocked: () => [],
    async close() {},
  };
};
const root = process.cwd();
const out = path.join(root, value('--out'));
const keeper = cache.createKeeper({ root, out, storeDir: value('--store-dir'), mode: value('--store'), env: process.env });
gate.runScan({ root, elements: path.join(root, value('--elements')), out, storybook: path.join(root, 'storybook-static'), routes: null, release: false, screenIds: null, keeper }, driver)
  .then((r) => { process.stdout.write(gate.renderScan(r).text); process.exitCode = gate.renderScan(r).status; });
`;

const SCREENS = [{ id: 'home', path: '/home' }, { id: 'about', path: '/about/1' }];

function jobProject() {
  const root = F.project({ layer: true, screens: SCREENS });
  const tooling = path.join(root, '.claude', 'stack', 'ui-web', 'tooling');
  fs.renameSync(path.join(tooling, 'ui-web-a11y.cjs'), path.join(tooling, 'ui-web-a11y.real.cjs'));
  put(tooling, 'ui-web-a11y.cjs', STUB_SCAN);
  put(root, 'tools/build.sh', 'mkdir -p storybook-static\ncp .sb-template.json storybook-static/index.json\n');
  put(root, '.sb-template.json', F.INDEX);
  put(root, 'node_modules/storybook/package.json', '{}');
  fx.commitAll(root, 'job');
  return root;
}

async function jobCases() {
  const app = http.createServer((req, res) => { res.writeHead(200); res.end('up'); });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const stubs = tmp('ui-run-ended-stubs');
  for (const name of ['npm', 'npx']) fs.writeFileSync(path.join(stubs, name), '#!/bin/sh\n[ "$1" = storybook ] && sh tools/build.sh\nexit 0\n', { mode: 0o755 });
  const root = jobProject();
  const job = async (shell, end, at) => {
    fs.rmSync(path.join(root, 'ui-web-a11y'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
    const r = await start(shell, ['.claude/stack/ui-web/tooling/ui-web-a11y-job.sh', 'push'], {
      cwd: root,
      env: {
        ...process.env, PATH: `${stubs}${path.delimiter}${process.env.PATH}`, END: end, END_AT: String(at), STUB_STORIES: JSON.stringify(F.STORIES), UI_RENDER_WORKERS: '1',
        UI_WEB_APP_START: 'exec sleep 30', UI_WEB_APP_URL: `http://127.0.0.1:${app.address().port}`, UI_WEB_IMAGE: 'r/agent-core-ui-web:v1.64.1-3', CI_JOB_IMAGE: '',
        UI_WEB_A11Y_STORE: '', UI_WEB_STORYBOOK_BUILD: '', UI_WEB_INSTALL: '',
      },
    });
    const out = path.join(root, 'ui-web-a11y');
    const manifest = path.join(out, 'store', 'store.json');
    return {
      ...r,
      lines: r.stderr.split('\n').filter((l) => l.includes(LINE)),
      published: fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : null,
      storeLeft: fs.existsSync(path.join(out, 'store')),
      files: fs.existsSync(out) ? F.filesOf(out) : {},
    };
  };
  // The fourth state of the serial order is the story that stands for no state: three states are done before it, of six.
  const expected = (signal, status) => [`ui-web-a11y: ${LINE} (signal ${signal}, status ${status}): 3 of 6 states done; open: story card--mockup`];
  const three = ['story:btn--default', 'story:btn--hover', 'story:card--default'];
  for (const shell of shells) {
    for (const [end, signal, status] of [['KILL', 'KILL', 137], ['ABRT', 'ABRT', 134], ['TERM-group', 'TERM', 143]]) {
      await test(`UI-WA-116 UI-WA-117 UI-WA-107 ${end} after 3 of 6 states (${shell}): the line, the status, and the store of the three`, async () => {
        const r = await job(shell, end, 4);
        assert.strictEqual(r.status, status, r.stderr);
        assert.deepStrictEqual(r.lines, expected(signal, status), r.stderr);
        assert.deepStrictEqual(r.published.entries.map((e) => e.id), three, r.stderr);
        assert.strictEqual(r.published.stories, null);
        assert.ok(r.stderr.includes('ui-web-a11y: store: published 3 entries, '), r.stderr);
      });
    }
    await test(`UI-WA-116 a TERM to the job shell alone waits for the scan and ends the job as before, with no line (${shell})`, async () => {
      const r = await job(shell, 'TERM-shell', 4);
      assert.strictEqual(r.status, 143, r.stderr);
      assert.deepStrictEqual(r.lines, []);
      assert.strictEqual(r.published.entries.length, 6);
    });
  }
  if (shells.length > 0) {
    await test('UI-WA-117 the next run takes the three kept states and scans the others', async () => {
      const killed = await job('sh', 'KILL', 4);
      const next = await nextRun(root, F.artifact(killed.files));
      assert.ok(next.includes('ui-web-a11y: store: 2 states scanned, 3 taken from pipeline 41 of the merge request'), next);
    });
    await test('UI-WA-117 with nothing done nothing is published and no store folder is left', async () => {
      const r = await job('sh', 'KILL', 1);
      assert.strictEqual(r.status, 137, r.stderr);
      assert.deepStrictEqual(r.lines, [`ui-web-a11y: ${LINE} (signal KILL, status 137): 0 of 6 states done; open: story btn--default`]);
      assert.strictEqual(r.storeLeft, false);
    });
  }
  await test('UI-WA-117 UI-WA-118 a browser lost under a call of the scan that never settles: exit 1, one line, the done states kept', async () => {
    put(root, 'node_modules/playwright/index.js', PLAYWRIGHT);
    const r = await job('sh', 'HANG', 4);
    fs.rmSync(path.join(root, 'node_modules', 'playwright'), { recursive: true, force: true });
    assert.strictEqual(r.status, 1, r.stderr);
    assert.deepStrictEqual(r.lines, [`ui-web-a11y: ${LINE} (the browser was lost, status 1): 3 of 6 states done; open: story card--mockup`], r.stderr);
    assert.deepStrictEqual(r.published.entries.map((e) => e.id), ['story:btn--default', 'story:btn--hover', 'story:card--default'], r.stderr);
    assert.strictEqual(r.stderr.split('ui-web-a11y: store: published ').length, 2, r.stderr);
  });
  await new Promise((resolve) => app.close(resolve));
}

// A stand-in of Playwright whose browser the case loses by `loseBrowser()`.
const PLAYWRIGHT = `module.exports = { chromium: { launch: async () => ({ on: (event, then) => { if (event === 'disconnected') globalThis.loseBrowser = then; }, close: async () => {} }) } };\n`;

// A merge request run of the same checkout that reads the store of `archive`: its standard error.
async function nextRun(root, archive) {
  const dir = F.storeDir(archive);
  const env = {
    ...process.env, END: '', END_AT: '0', STUB_STORIES: JSON.stringify(F.STORIES), UI_RENDER_WORKERS: '1', UI_WEB_APP_START: 'exec sleep 30',
    UI_WEB_APP_URL: 'http://127.0.0.1:1', UI_WEB_IMAGE: 'r/agent-core-ui-web:v1.64.1-3', CI_JOB_IMAGE: '', UI_WEB_A11Y_STORE: '',
  };
  put(root, 'storybook-static/index.json', F.INDEX);
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
  fs.rmSync(path.join(root, 'ui-web-a11y'), { recursive: true, force: true });
  const plan = await start(process.execPath, ['.claude/stack/ui-web/tooling/ui-web-a11y-cache.cjs', 'plan', '--dir', dir, '--elements', 'elements.txt'], { cwd: root, env });
  assert.strictEqual(plan.status, 0, plan.stderr);
  put(root, 'storybook-static/index.json', F.INDEX);
  const scan = await start(process.execPath, ['.claude/stack/ui-web/tooling/ui-web-a11y.cjs', 'scan', '--elements', 'elements.txt', '--out', 'ui-web-a11y', '--store', 'read', '--store-dir', dir], { cwd: root, env });
  return scan.stderr;
}

// ---- the compare ----------------------------------------------------------------------------------------------------
// A renderer that ends the process at the story named by END_STORY.
const ENDING_RENDERER = (fake) => `
const fake = require(${JSON.stringify(fake)});
module.exports = {
  async create(options) {
    const renderer = await fake.create(options);
    const story = renderer.story;
    renderer.story = (id, more) => {
      if (id === process.env.END_STORY) process.kill(process.pid, 'SIGKILL');
      return story.call(renderer, id, more);
    };
    return renderer;
  },
};
`;

async function compareCases() {
  if (!POSIX) return;
  const layers = [
    ['ui-web-screenshots', 'UI-WEB-700', webFixture, path.join(__dirname, 'fake-renderer.cjs'), 'stack/ui-web/tooling/ui-web-screenshots.cjs'],
    ['ui-rn-screenshots', 'UI-RN-80 UI-WEB-700', rnFixture, path.join(__dirname, 'fake-rn-renderer.cjs'), 'stack/ui-react-native/tooling/ui-rn-screenshots.cjs'],
  ];
  for (const [name, fact, fixture, fake, cli] of layers) {
    await test(`${fact} a killed compare of ${name} says how many states it finished and which render was open`, async () => {
      const root = fixture.project();
      fixture.storybook(root);
      const scratch = tmp('ui-run-ended-compare');
      put(scratch, 'renderer.cjs', ENDING_RENDERER(fake));
      put(scratch, 'elements.txt', 'DS-BTN\nDS-CARD\n');
      const record = path.join(scratch, 'record');
      const env = { ...process.env, END_STORY: 'card--default', UI_RENDER_WORKERS: '1', [records.VARIABLE]: record, [records.ID_VARIABLE]: 'r1' };
      const r = await start(process.execPath, [path.join(REPO, cli), '--root', root, 'compare', '--elements', path.join(scratch, 'elements.txt'), '--out', path.join(scratch, 'out'), '--renderer', path.join(scratch, 'renderer.cjs')], { env });
      assert.strictEqual(r.signal, 'SIGKILL', `${r.stdout}\n${r.stderr}`);
      assert.match(records.reportLine(record, 'r1', name, 137), new RegExp(`^${name}: ${LINE} \\(signal KILL, status 137\\): [1-9]\\d* of \\d+ states done; open: story card--default$`));
    });
  }
  await test('UI-WEB-701 UI-WEB-655 what a killed compare rendered is in its store, and the next run takes it', async () => {
    const root = webFixture.project({ layer: true });
    webFixture.storybook(root);
    fx.git(root, 'init', '-q', '-b', 'main');
    fx.commitAll(root, 'base');
    const tooling = path.join(root, '.claude', 'stack', 'ui-web', 'tooling');
    const scratch = tmp('ui-run-ended-store');
    put(scratch, 'renderer.cjs', ENDING_RENDERER(path.join(__dirname, 'fake-renderer.cjs')));
    put(scratch, 'elements.txt', 'DS-BTN\nDS-CARD\n');
    const out = path.join(scratch, 'out');
    const dir = tmp('ui-run-ended-found');
    put(dir, 'from.json', { reason: 'no earlier run published a store' });
    // The caching renderer of the job around the ending one.
    const kept = (mode) => `module.exports = require(${JSON.stringify(path.join(tooling, 'ui-web-shot-cache.cjs'))}).wrap(require(${JSON.stringify(path.join(scratch, 'renderer.cjs'))}), ${JSON.stringify({ out, store: mode, storeDir: dir, trial: false })});\n`;
    const compare = (mode, end) => {
      put(scratch, `${mode}.cjs`, kept(mode));
      return start('sh', ['-c', `. .claude/stack/ui/tooling/ui-run-ended.sh
ui_run_watch ui-web-screenshots node .claude/stack/ui-web/tooling/ui-web-screenshots.cjs compare --elements "$1" --out "$2" --renderer "$3"
ui_run_ended .claude/stack/ui-web/tooling/ui-web-shot-cache.cjs "$2"
ui_run_return`, 'sh', path.join(scratch, 'elements.txt'), out, path.join(scratch, `${mode}.cjs`)], { cwd: root, env: { ...process.env, END_STORY: end, UI_RENDER_WORKERS: '1' } });
    };
    const killed = await compare('write', 'card--default');
    assert.strictEqual(killed.status, 137, `${killed.stdout}\n${killed.stderr}`);
    assert.ok(killed.stderr.includes(`ui-web-screenshots: ${LINE} (signal KILL, status 137): `), killed.stderr);
    assert.match(killed.stderr, /ui-web-screenshots: store: published [1-9]\d* entries, \d+ bytes/);
    const files = F.filesOf(out);
    assert.strictEqual(JSON.parse(files['store/store.json'].toString('utf8')).stories, null);
    fs.writeFileSync(path.join(dir, 'a.zip'), F.zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [`ui-web-screenshots/${k}`, v]))));
    put(dir, 'from.json', { archive: path.join(dir, 'a.zip'), from: { pipeline: 41, where: 'the merge request' } });
    fs.rmSync(out, { recursive: true, force: true });
    const next = await compare('read', '');
    assert.match(next.stderr, /ui-web-screenshots: store: \d+ pictures rendered, [1-9]\d* taken from pipeline 41/, `${next.stdout}\n${next.stderr}`);
  });
}

// ---- a browser under watch ------------------------------------------------------------------------------------------
// The fake renderer with the stand-in browser started through ui-browser.cjs, as the real renderer starts its own. At the story END_STORY
// the browser is lost, and the call fails or, with END=HANG, never settles.
const watchedRenderer = () => `
const fake = require(${JSON.stringify(path.join(__dirname, 'fake-renderer.cjs'))});
module.exports = {
  async create(options) {
    // The copy of ui-browser.cjs that the engine of this run uses.
    await require(process.env.END_LIB || ${JSON.stringify(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'))}).launch();
    const renderer = await fake.create(options);
    const story = renderer.story;
    renderer.story = async (id, more) => {
      if (id !== process.env.END_STORY) return story.call(renderer, id, more);
      globalThis.loseBrowser();
      if (process.env.END === 'HANG') await new Promise(() => {});
      throw new Error('the page is closed');
    };
    return renderer;
  },
};
`;

function playwrightStub() {
  const dir = tmp('ui-run-ended-playwright');
  put(dir, 'playwright/index.js', PLAYWRIGHT);
  return dir;
}

async function watchedCases() {
  await test('UI-WEB-700 a watched browser adds no wait to a render that gives no picture', async () => {
    const root = webFixture.project();
    webFixture.storybook(root);
    const file = path.join(root, 'storybook-static', 'index.json');
    const index = JSON.parse(fs.readFileSync(file, 'utf8'));
    const PLAIN = 40;
    for (let i = 0; i < PLAIN; i++) {
      const id = `btn--plain-${i}`;
      index.entries[id] = { ...index.entries['btn--default'], id, name: id };
      put(root, `storybook-static/${id}.story.json`, { ds: null, state: null, color: null });
    }
    put(root, 'storybook-static/index.json', index);
    const scratch = tmp('ui-run-ended-wait');
    put(scratch, 'renderer.cjs', watchedRenderer());
    put(scratch, 'elements.txt', 'DS-BTN\n');
    const started = Date.now();
    const r = await start(process.execPath, [path.join(REPO, 'stack/ui-web/tooling/ui-web-screenshots.cjs'), '--root', root, 'compare', '--elements', path.join(scratch, 'elements.txt'), '--out', path.join(scratch, 'out'), '--renderer', path.join(scratch, 'renderer.cjs')],
      { env: { ...process.env, UI_RENDER_WORKERS: '1', NODE_PATH: playwrightStub() } });
    const took = Date.now() - started;
    assert.strictEqual(r.status, 1, `${r.stdout}\n${r.stderr}`);
    assert.ok(r.stdout.includes('MISSING-BASELINE DS-BTN default'), r.stdout);
    // Half a second a story would be 20 s.
    assert.ok(took < 10000, `${PLAIN} stories without a picture took ${took} ms`);
  });
  for (const [how, what] of [['FAIL', 'fails'], ['HANG', 'never settles']]) {
    await test(`UI-WEB-700 UI-WEB-701 a browser lost under a call of compare that ${what}: exit 1, one line, the finished renders in the store`, async () => {
      const root = webFixture.project({ layer: true });
      webFixture.storybook(root);
      fx.git(root, 'init', '-q', '-b', 'main');
      fx.commitAll(root, 'base');
      const tooling = path.join(root, '.claude', 'stack', 'ui-web', 'tooling');
      const lib = path.join(root, '.claude', 'stack', 'ui', 'tooling', 'ui-browser.cjs');
      const scratch = tmp('ui-run-ended-lost');
      const out = path.join(scratch, 'out');
      const dir = tmp('ui-run-ended-found');
      put(dir, 'from.json', { reason: 'no earlier run published a store' });
      put(scratch, 'renderer.cjs', watchedRenderer());
      put(scratch, 'kept.cjs', `module.exports = require(${JSON.stringify(path.join(tooling, 'ui-web-shot-cache.cjs'))}).wrap(require(${JSON.stringify(path.join(scratch, 'renderer.cjs'))}), ${JSON.stringify({ out, store: 'write', storeDir: dir, trial: false })});\n`);
      put(scratch, 'elements.txt', 'DS-BTN\nDS-CARD\n');
      const r = await start(process.execPath, [path.join(tooling, 'ui-web-screenshots.cjs'), 'compare', '--elements', path.join(scratch, 'elements.txt'), '--out', out, '--renderer', path.join(scratch, 'kept.cjs')],
        { cwd: root, env: { ...process.env, END: how, END_LIB: lib, END_STORY: 'card--default', UI_RENDER_WORKERS: '1', NODE_PATH: playwrightStub() } });
      assert.strictEqual(r.status, 1, `${r.stdout}\n${r.stderr}`);
      assert.match(r.stderr, new RegExp(`ui-web-screenshots: ${LINE} \\(the browser was lost, status 1\\): [1-9]\\d* of \\d+ states done; open: story card--default\n`));
      assert.strictEqual(r.stdout, '');
      const published = JSON.parse(fs.readFileSync(path.join(out, 'store', 'store.json'), 'utf8'));
      const ids = published.entries.map((e) => e.id);
      assert.ok(ids.includes('story:btn--default') && !ids.includes('story:card--default'), ids.join());
      for (const e of published.entries) if (e.picture !== null) assert.ok(fs.existsSync(path.join(out, e.picture.path)), e.picture.path);
      assert.strictEqual(r.stderr.split('ui-web-screenshots: store: published ').length, 2, r.stderr);
    });
  }
  await test('UI-WEB-701 the store names no file that is not there when its list is written', async () => {
    const out = tmp('ui-run-ended-gone');
    const writer = shotStore.createWriter(out);
    const picture = (n) => encodeRgba(4, 4, Buffer.alloc(64, n));
    for (const [id, n] of [['story:a', 1], ['story:b', 2]]) assert.strictEqual(writer.add({ id, key: 'a'.repeat(64), kind: 'story', data: { ds: 'DS-BTN', screen: null, state: id, geometry: null }, png: picture(n) }), true);
    fs.rmSync(path.join(out, 'store', `${require('crypto').createHash('sha256').update(picture(2)).digest('hex')}.png`));
    assert.strictEqual(writer.finish().entries, 1);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(out, 'store', 'store.json'), 'utf8')).entries.map((e) => e.id), ['story:a']);
  });
}

// ---- the screenshot job, run whole ----------------------------------------------------------------------------------
function shotJobProject() {
  const root = webFixture.project({ layer: true });
  webFixture.storybook(root);
  put(root, '.storybook/main.js', "export default { stories: ['../src/**/*.stories.@(ts|tsx)'], framework: '@storybook/react-vite' };\n");
  put(root, 'package.json', { devDependencies: { '@storybook/react-vite': '1' } });
  put(root, 'package-lock.json', '{}');
  put(root, 'node_modules/storybook/package.json', '{}');
  // The jobs pass no --renderer: the copy of the default renderer in the project is the fake one, which dies at the story END_STORY.
  put(root, '.claude/stack/ui-web/tooling/ui-web-renderer.cjs', ENDING_RENDERER(path.join(__dirname, 'fake-renderer.cjs')));
  fs.cpSync(path.join(root, 'storybook-static'), path.join(root, '.sb-template'), { recursive: true });
  put(root, '.gitignore', 'node_modules/\nstorybook-static/\n');
  const origin = tmp('ui-run-ended-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  put(root, 'design/tokens/t.json', { a: { $value: '2' } });
  fx.commitAll(root, 'token');
  return root;
}

async function shotJobCases() {
  if (!POSIX) return;
  // The API with the one earlier run `earlier`, an artifact archive, or none.
  let earlier = null;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (status, body) => { res.writeHead(status); res.end(body); };
    if (url.pathname.endsWith('/pipelines')) return send(200, JSON.stringify(url.searchParams.get('source') || earlier === null ? [] : [{ id: 10 }]));
    if (/\/pipelines\/10\/jobs$/.test(url.pathname)) return send(200, JSON.stringify([{ id: 10, name: 'ui-web-screenshots', status: 'failed', artifacts: [{ file_type: 'archive' }] }]));
    if (url.pathname.endsWith('/jobs/10/artifacts/ui-web-screenshots/store/store.json')) return send(200, '{}');
    if (url.pathname.endsWith('/jobs/10/artifacts')) return send(200, earlier);
    return send(404, '{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const root = shotJobProject();
  const bin = tmp('ui-run-ended-bin');
  fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\nmkdir -p storybook-static\ncp -r .sb-template/. storybook-static/\n', { mode: 0o755 });
  // Kills the try with the store alone at its n-th entry taken, END_TRIAL.
  const scratch = tmp('ui-run-ended-trial');
  put(scratch, 'kill.cjs', `
if (process.env.END_TRIAL && process.argv.includes('--trial')) {
  const store = require(${JSON.stringify(path.join(fs.realpathSync(root), '.claude', 'stack', 'ui-web', 'tooling', 'ui-web-shot-store.cjs'))});
  const open = store.openStore;
  let taken = 0;
  store.openStore = (archive) => {
    const found = open(archive);
    if (found.get) {
      const get = found.get;
      found.get = (...args) => {
        if (++taken === Number(process.env.END_TRIAL)) process.kill(process.pid, 'SIGKILL');
        return get.apply(found, args);
      };
    }
    return found;
  };
}
`);
  const job = async (more = {}) => {
    fs.rmSync(path.join(root, 'ui-web-screenshots'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
    const r = await start('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', 'mr'], {
      cwd: root,
      env: {
        ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, UI_RENDER_WORKERS: '1', UI_WEB_STORYBOOK_BUILD: '', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
        UI_WEB_IMAGE: 'r/agent-core-ui-web:v1.64.1-3', CI_JOB_IMAGE: '', CI_JOB_TOKEN: 't', CI_PROJECT_ID: '7', CI_JOB_ID: '999999', CI_DEFAULT_BRANCH: 'main',
        CI_MERGE_REQUEST_REF_PATH: 'refs/merge-requests/1/head', AGENT_CORE_CI_SERVER_URL: `http://127.0.0.1:${server.address().port}`, UI_WEB_SCREENSHOTS_STORE: '',
        NODE_OPTIONS: `--require=${path.join(scratch, 'kill.cjs')}`, END_STORY: '', END_TRIAL: '', ...more,
      },
    });
    const out = path.join(root, 'ui-web-screenshots');
    const manifest = path.join(out, 'store', 'store.json');
    return {
      ...r,
      files: fs.existsSync(out) ? F.filesOf(out) : {},
      published: fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : null,
    };
  };
  const artifact = (files) => F.zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [`ui-web-screenshots/${k}`, v])));
  const whole = (r) => {
    assert.ok(r.published !== null && r.published.entries.length > 0, r.stderr);
    for (const e of r.published.entries) {
      if (e.picture !== null) assert.ok(e.picture.path in r.files && !e.picture.path.startsWith('.'), `${e.id} names ${e.picture.path}\n${r.stderr}`);
    }
    assert.ok(!Object.keys(r.files).some((f) => f.startsWith('.trial')));
  };
  const takes = (r) => assert.match(r.stderr, /store: \d+ pictures rendered, [1-9]\d* taken from pipeline 10/, `${r.stdout}\n${r.stderr}`);
  await test('UI-WEB-700 UI-WEB-701 the screenshot job whose compare is killed: the line, the status and a store of what was rendered', async () => {
    const killed = await job({ END_STORY: 'card--default' });
    assert.strictEqual(killed.status, 137, `${killed.stdout}\n${killed.stderr}`);
    assert.ok(killed.stderr.includes(`ui-web-screenshots: ${LINE} (signal KILL, status 137): `), killed.stderr);
    whole(killed);
    earlier = artifact(killed.files);
    const next = await job();
    takes(next);
    earlier = artifact(next.files);
  });
  await test('UI-WEB-701 the screenshot job whose try with the store alone is killed publishes pictures that stay, and the next run takes them', async () => {
    const trial = await job({ END_TRIAL: '6' });
    assert.strictEqual(trial.status, 137, `${trial.stdout}\n${trial.stderr}`);
    assert.ok(trial.stderr.includes(`ui-web-screenshots: ${LINE} (signal KILL, status 137): `), trial.stderr);
    whole(trial);
    assert.ok(trial.published.entries.some((e) => e.picture !== null), trial.stderr);
    earlier = artifact(trial.files);
    takes(await job());
  });
  await new Promise((resolve) => server.close(resolve));
}

// ---- the React Native job scripts -----------------------------------------------------------------------------------
async function rnJobCases() {
  if (!POSIX) return;
  const root = rnFixture.project({ layer: true });
  rnFixture.storybook(root, {});
  put(root, 'node_modules/storybook/package.json', '{}');
  put(root, 'node_modules/react-native-web/package.json', '{}');
  put(root, 'package-lock.json', '{}');
  put(root, 'tools/build.sh', 'exit 0\n');
  const tooling = path.join(root, '.claude', 'stack', 'ui-react-native', 'tooling');
  put(tooling, 'ui-rn-renderer.cjs', ENDING_RENDERER(path.join(__dirname, 'fake-rn-renderer.cjs')));
  fs.renameSync(path.join(tooling, 'ui-rn-a11y.cjs'), path.join(tooling, 'ui-rn-a11y.real.cjs'));
  put(tooling, 'ui-rn-a11y.cjs', `
const path = require('path');
const gate = require('./ui-rn-a11y.real.cjs');
const argv = process.argv.slice(2);
const value = (name) => { const at = argv.indexOf(name); return at < 0 ? null : argv[at + 1]; };
if (argv[0] !== 'scan') process.exit(0);
const driver = async () => ({ async openStory() { process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}); }, takeBlocked: () => [], async close() {} });
const root = process.cwd();
gate.runScan({ root, elements: path.join(root, value('--elements')), out: path.join(root, value('--out')), storybook: path.join(root, 'storybook-static'), routes: null, release: false, screenIds: null }, driver);
`);
  const origin = tmp('ui-run-ended-rn-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  const bin = tmp('ui-run-ended-rn-bin');
  for (const name of ['npm', 'npx']) fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  for (const [script, name, fact, more] of [['ui-rn-screenshots-job.sh', 'ui-rn-screenshots', 'UI-RN-80', { END_STORY: 'card--default' }], ['ui-rn-a11y-job.sh', 'ui-rn-a11y', 'UI-RNA-61', {}]]) {
    await test(`${fact} a kill under ${script}: the line, the status and no store`, async () => {
      const r = await start('sh', [`.claude/stack/ui-react-native/tooling/${script}`, 'push'], {
        cwd: root,
        env: {
          ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, UI_RENDER_WORKERS: '1', UI_RN_STORYBOOK_BUILD: 'sh tools/build.sh',
          UI_RN_IMAGE: 'r/agent-core-ui-web:v1.64.1-3', CI_JOB_IMAGE: '', UI_RN_INSTALL: '', UI_RN_ROUTES: '', ...more,
        },
      });
      assert.strictEqual(r.status, 137, `${r.stdout}\n${r.stderr}`);
      const lines = r.stderr.split('\n').filter((l) => l.includes(LINE));
      assert.strictEqual(lines.length, 1, r.stderr);
      assert.match(lines[0], new RegExp(`^${name}: ${LINE} \\(signal KILL, status 137\\): \\d+ of [1-9]\\d* states done; open: story [\\w-]+$`));
      assert.ok(!fs.existsSync(path.join(root, name, 'store')));
    });
  }
}

// ---- the React Native scan --------------------------------------------------------------------------------------------
async function rnScanCases() {
  if (!POSIX) return;
  await test('UI-RNA-61 a killed React Native scan has the same line with its own name, and nothing is kept', async () => {
    const root = rnFixture.project();
    rnFixture.storybook(root);
    const scratch = tmp('ui-run-ended-rn');
    put(scratch, 'elements.txt', 'DS-BTN\n');
    put(scratch, 'scan.cjs', `
      const gate = require(${JSON.stringify(path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-a11y.cjs'))});
      const driver = async () => ({ async openStory() { process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}); }, takeBlocked: () => [], async close() {} });
      gate.runScan({ root: ${JSON.stringify(root)}, elements: ${JSON.stringify(path.join(scratch, 'elements.txt'))}, out: ${JSON.stringify(path.join(scratch, 'out'))}, storybook: ${JSON.stringify(path.join(root, 'storybook-static'))}, routes: null, release: false, screenIds: null }, driver);
    `);
    const record = path.join(scratch, 'record');
    const r = await start(process.execPath, [path.join(scratch, 'scan.cjs')], { env: { ...process.env, UI_RENDER_WORKERS: '1', [records.VARIABLE]: record, [records.ID_VARIABLE]: 'r1' } });
    assert.strictEqual(r.signal, 'SIGKILL', `${r.stdout}\n${r.stderr}`);
    assert.match(records.reportLine(record, 'r1', 'ui-rn-a11y', 137), /^ui-rn-a11y: .*\(signal KILL, status 137\): 0 of \d+ states done; open: story [\w-]+$/);
    assert.ok(!fs.existsSync(path.join(scratch, 'out', 'store')));
  });
}

(async () => {
  await recordCases();
  await jobCases();
  await compareCases();
  await rnScanCases();
  await watchedCases();
  await shotJobCases();
  await rnJobCases();
  finish(`a scan and a compare ended by a signal: the line, the status and the store of what was finished (${POSIX ? `shells ${shells.join(' ')}` : 'the signal cases need a POSIX system and were left out'})`);
})();
