// tests/lib/ui-a11y-open-cases.cjs — a story or screen state that does not open in time (facts UI-LAY-15..17, UI-WA-111, UI-WA-112,
// UI-RNA-58, UI-RNA-59): the scan of the shared accessibility core against a stub driver, and its driver against a stand-in for
// the browser. No browser and no wait by time: the order in which the states finish is set by promises.
// Run by tests/ui-a11y-open.test.sh. The real browser is tests/ui-a11y-open-browser.test.sh.

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { tmp, put, finish, check } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const lib = (...p) => path.join(repo, 'stack', ...p);
const opening = require(lib('ui', 'tooling', 'ui-open.cjs'));
const browser = require(lib('ui', 'tooling', 'ui-browser.cjs'));
const core = require(lib('ui', 'tooling', 'ui-a11y-core.cjs'));

const LAYERS = {
  web: { gate: require(lib('ui-web', 'tooling', 'ui-web-a11y.cjs')), fx: require('./ui-web-fixture.cjs'), config: '.claude/ui-web.json', urlVar: 'UI_WEB_APP_URL', name: 'ui-web-a11y' },
  rn: { gate: require(lib('ui-react-native', 'tooling', 'ui-rn-a11y.cjs')), fx: require('./ui-rn-fixture.cjs'), config: '.claude/ui-react-native.json', urlVar: 'UI_RN_APP_URL', name: 'ui-rn-a11y' },
};
const ORIGIN = 'http://app.invalid';

async function test(label, run) {
  try {
    await run();
    check(label, true);
  } catch (e) {
    check(label, false, e.stack);
  }
}

const signal = () => {
  let release;
  const done = new Promise((resolve) => { release = resolve; });
  return { done, release };
};

// ---- the scan against a stub driver ------------------------------------------------------------------------------

const KEYBOARD = () => ({ unreachable: [], notVisible: [], trap: null, cutOff: null, focusEscaped: null, escapeNotClosed: null, empty: false });
const result = () => ({ violations: [], raw: { violations: [] }, keyboard: KEYBOARD(), framesNotScanned: [] });
const notOpened = () => new opening.NotOpenedError('it did not open in time');

// `world.fail[key]` is how often the state `key` (`story <id>` or `screen <id>`) does not open (Infinity: never);
// `world.error[key]` is what it throws; `world.hold[key]` delays its first opening until the promise settles;
// `world.after[key]` runs once it has been checked or has failed.
function stubDriver(world, stories, log) {
  const tries = {};
  let blocked = [];
  const open = async (key) => {
    tries[key] = (tries[key] || 0) + 1;
    log.push(key);
    if (world.hold && world.hold[key] && tries[key] === 1) await world.hold[key];
    if ((world.error || {})[key]) throw world.error[key];
    if (tries[key] <= ((world.fail || {})[key] || 0)) {
      if (world.after && world.after[key]) world.after[key]();
      throw notOpened();
    }
    blocked.push({ url: 'http://elsewhere.invalid/x', where: key, key });
  };
  const checked = (key) => { if (world.after && world.after[key]) world.after[key](); return result(); };
  return async () => {
    const last = {};
    return {
      async openStory(id, worker = 0) { last[worker] = id; await open(`story ${id}`); return { ds: stories[id].ds, state: stories[id].state }; },
      async checkStory(ds, worker = 0) { return checked(`story ${last[worker]}`); },
      async checkScreen(url, screen) { await open(`screen ${screen.id}`); return checked(`screen ${screen.id}`); },
      takeBlocked() { const taken = blocked; blocked = []; return taken; },
      async close() {},
    };
  };
}

const FILES = { btn: './src/btn/btn.stories.tsx', card: './src/card/card.stories.tsx' };
const story = (kind, state) => ({ importPath: FILES[kind], ds: kind === 'btn' ? 'DS-BTN' : 'DS-CARD', state, color: '1,1,1' });
const DEFAULT_STORIES = () => ({ 'btn--default': story('btn', 'default'), 'btn--hover': story('btn', 'hover'), 'card--default': story('card', 'default') });

function filesOf(dir, prefix = '') {
  if (!fs.existsSync(dir)) return {};
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((all, e) => Object.assign(all, e.isDirectory()
    ? filesOf(path.join(dir, e.name), `${prefix}${e.name}/`)
    : { [`${prefix}${e.name}`]: fs.readFileSync(path.join(dir, e.name), 'utf8') }), {});
}

// One scan. Returns the findings, what was written to standard error, the files of --out, what was handed to the store, the
// openings in the order made, and the error of a run that failed.
async function scan({ layer = 'web', stories = DEFAULT_STORIES(), screens = [], world = {}, workers = 1, routes = null }) {
  const l = LAYERS[layer];
  const root = l.fx.project();
  l.fx.storybook(root, Object.assign({ 'btn--default': null, 'btn--hover': null, 'btn--other': null, 'card--default': null }, {}));
  const entries = {};
  for (const [id, s] of Object.entries(stories)) entries[id] = { type: 'story', id, name: id, title: id, importPath: s.importPath };
  put(root, 'storybook-static/index.json', { v: 5, entries });
  if (screens.length > 0) put(root, l.config, { viewport: '640x480', screens: screens.map((id) => ({ id, path: `/${id}` })) });
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
  if (routes !== null) put(root, 'routes.txt', routes);
  const stored = [];
  const keeper = {
    project: null, index: null, keeping: null,
    story: () => null, screen: () => null,
    storyDone: (s) => stored.push(`story ${s.id}`),
    screenDone: (id) => stored.push(`screen ${id}`),
    finish: () => {},
  };
  // the stub answers for what the driver would say of a story that is kept
  const log = [];
  const driverFn = stubDriver(world, stories, log);
  const make = async () => Object.assign(await driverFn(), { storyUnkept: async () => null });
  const lines = [];
  const write = process.stderr.write.bind(process.stderr);
  const url = process.env[l.urlVar];
  process.env[l.urlVar] = ORIGIN;
  process.stderr.write = (text) => { lines.push(...String(text).split('\n').filter(Boolean)); return true; };
  const out = path.join(root, 'out');
  let res = null;
  let error = null;
  try {
    res = await l.gate.runScan({ root, elements: path.join(root, 'elements.txt'), out, storybook: path.join(root, 'storybook-static'), routes: routes === null ? null : path.join(root, 'routes.txt'), release: false, screenIds: null, keeper, workers }, make);
  } catch (e) {
    error = e;
  } finally {
    process.stderr.write = write;
    if (url === undefined) delete process.env[l.urlVar]; else process.env[l.urlVar] = url;
  }
  return {
    lines: res === null ? null : res.lines,
    status: res === null ? null : l.gate.renderScan(res).status,
    stderr: lines, stored, log, error, files: filesOf(out),
  };
}

const same = (a, b) => {
  const pick = (r) => ({ lines: r.lines, status: r.status, stderr: r.stderr, stored: r.stored, files: r.files });
  assert.deepStrictEqual(pick(a), pick(b));
};
const both = async (spec) => {
  const serial = await scan(Object.assign({}, spec(), { workers: 1 }));
  const four = await scan(Object.assign({}, spec(), { workers: 4 }));
  same(serial, four);
  return serial;
};
const tries = (r, key) => r.log.filter((k) => k === key).length;

async function scanCases() {
  await test('UI-LAY-15 UI-WA-112 a story that answers late once is opened again: exit 0 and the line of the second attempt, workers 1 and 4 alike', async () => {
    const r = await both(() => ({ world: { fail: { 'story btn--hover': 1 } } }));
    assert.deepStrictEqual([r.lines, r.status], [[], 0]);
    assert.deepStrictEqual(r.stderr, ['ui-web-a11y: story btn--hover opened at the second attempt']);
    assert.strictEqual(tries(r, 'story btn--hover'), 2);
    assert.ok(r.stored.includes('story btn--hover'));
  });
  await test('UI-LAY-16 UI-WA-111 a story that never answers is its own line, without MISSING-STORY for its component; every other state is scanned and stored', async () => {
    const r = await both(() => ({ world: { fail: { 'story btn--default': Infinity } } }));
    assert.deepStrictEqual(r.lines, ['STORY-FAILED src/btn/btn.tsx btn--default open']);
    assert.strictEqual(r.status, 1);
    assert.strictEqual(tries(r, 'story btn--default'), 2);
    assert.deepStrictEqual(r.stored, ['story btn--hover', 'story card--default']);
    assert.deepStrictEqual(Object.keys(r.files).sort(), ['axe/src/btn/btn.tsx/DS-BTN/hover.json', 'axe/src/card/card.tsx/DS-CARD/default.json', 'blocked-requests.txt']);
  });
  await test('UI-WA-111 a component whose stories all opened keeps its MISSING-STORY beside the failed one', async () => {
    const stories = { 'btn--default': story('btn', 'default'), 'card--default': story('card', 'default') };
    const r = await scan({ stories, world: { fail: { 'story card--default': Infinity } } });
    assert.deepStrictEqual(r.lines, ['MISSING-STORY src/btn/btn.tsx DS-BTN hover', 'STORY-FAILED src/card/card.tsx card--default open']);
  });
  await test('UI-LAY-15 UI-WA-112 a screen that answers late once: exit 0 and the line of the second attempt', async () => {
    const r = await both(() => ({ screens: ['home'], world: { fail: { 'screen home': 1 } } }));
    assert.deepStrictEqual([r.lines, r.status], [[], 0]);
    assert.deepStrictEqual(r.stderr, ['ui-web-a11y: screen home opened at the second attempt']);
  });
  await test('UI-LAY-16 UI-WA-48 a screen that never answers is SCREEN-FAILED open, the rest is scanned and stored', async () => {
    const r = await both(() => ({ screens: ['home', 'about'], world: { fail: { 'screen home': Infinity } } }));
    assert.deepStrictEqual(r.lines, ['SCREEN-FAILED - screen home open']);
    assert.strictEqual(r.status, 1);
    assert.ok(r.stored.includes('screen about') && !r.stored.includes('screen home'), r.stored.join());
    assert.ok(!Object.keys(r.files).includes('axe/screens/home.json') && Object.keys(r.files).includes('axe/screens/about.json'));
  });
  await test('UI-RNA-58 the React Native scan does the same, with its own command name', async () => {
    const r = await scan({ layer: 'rn', screens: ['home', 'about'], world: { fail: { 'screen home': Infinity, 'story btn--hover': 1, 'story card--default': Infinity } } });
    assert.deepStrictEqual(r.lines, ['SCREEN-FAILED - screen home open', 'STORY-FAILED src/card/card.tsx card--default open']);
    assert.deepStrictEqual(r.stderr, ['ui-rn-a11y: story btn--hover opened at the second attempt']);
  });
  await test('UI-RNA-59 with route coverage on a screen with no route is SCREEN-NO-ROUTE beside the result of its opening', async () => {
    const r = await scan({ layer: 'rn', screens: ['home', 'about'], routes: '/home\n', world: { fail: { 'screen about': Infinity } } });
    assert.deepStrictEqual(r.lines, ['SCREEN-FAILED - screen about open', 'SCREEN-NO-ROUTE - screen about /about']);
  });

  // Serial order: the stories of btn (n1..n8), then card. n1 n2 n3 n4 n6 never open: the fifth of the order is n6.
  const five = () => {
    const stories = {};
    for (let i = 1; i <= 8; i++) stories[`btn--n${i}`] = story('btn', i % 2 ? 'default' : 'hover');
    stories['card--default'] = story('card', 'default');
    const fail = {};
    for (const i of [1, 2, 3, 4, 6]) fail[`story btn--n${i}`] = Infinity;
    fail['story btn--n7'] = 1;
    return { stories, screens: ['home'], fail };
  };
  await test('UI-LAY-17 UI-WA-112 the fifth state that did not open twice stops the run, with its line, the five and the count not checked', async () => {
    const { stories, screens, fail } = five();
    const r = await scan({ stories, screens, world: { fail } });
    assert.deepStrictEqual(r.lines, [1, 2, 3, 4, 6].map((i) => `STORY-FAILED src/btn/btn.tsx btn--n${i} open`));
    assert.strictEqual(r.status, 1);
    assert.deepStrictEqual(r.stderr, ['ui-web-a11y: stopped after 5 states that did not open: story btn--n1, story btn--n2, story btn--n3, story btn--n4, story btn--n6; 4 not checked']);
    assert.strictEqual(tries(r, 'story btn--n7'), 0);
    assert.deepStrictEqual(r.stored, ['story btn--n5']);
    assert.strictEqual(r.files['blocked-requests.txt'], 'http://elsewhere.invalid/x story btn--n5\n');
  });
  await test('UI-LAY-17 UI-LAY-9 with 4 workers and the late states finished first, what follows the fifth leaves no trace and the output is that of one worker', async () => {
    const { stories, screens, fail } = five();
    const serial = await scan({ stories, screens, world: { fail } });
    const late = signal();
    const world = { fail, hold: { 'story btn--n1': late.done }, after: { 'story btn--n8': late.release } };
    const r = await scan({ stories, screens, world, workers: 4 });
    assert.ok(tries(r, 'story btn--n7') === 2 && tries(r, 'story btn--n8') === 1, r.log.join());
    same(serial, r);
  });
  await test('UI-LAY-16 a failure of another kind ends the run as before and is not retried', async () => {
    const error = { 'story btn--hover': new browser.BrowserError('the story btn--hover failed to render') };
    const r = await scan({ world: { error } });
    assert.strictEqual(r.error.message, 'the story btn--hover failed to render');
    assert.strictEqual(tries(r, 'story btn--hover'), 1);
    assert.strictEqual(tries(r, 'story card--default'), 0);
  });
  await test('UI-LAY-17 UI-LAY-10 a failure behind the fifth state in the serial order is none of the run; one before it is', async () => {
    const { stories, screens, fail } = five();
    const late = signal();
    const behind = { 'story btn--n8': new browser.BrowserError('behind') };
    const r = await scan({ stories, screens, workers: 4, world: { fail, error: behind, hold: { 'story btn--n1': late.done }, after: { 'story btn--n7': late.release } } });
    assert.strictEqual(r.error, null);
    assert.strictEqual(r.lines.length, 5);
    const before = await scan({ stories, screens, world: { fail, error: { 'story btn--n5': new browser.BrowserError('before') } } });
    assert.strictEqual(before.error.message, 'before');
  });
}

// ---- the driver against a stand-in for the browser ---------------------------------------------------------------

const timeout = () => Object.assign(new Error('Timeout 1ms exceeded.'), { name: 'TimeoutError' });
const never = () => new Promise(() => {});

// `script.goto(url)`, `script.selector()` and `script.query()` answer for the page; `script.close(n)` for the close of the
// context number n. What the driver asked for is in `seen`.
async function driven(script, run, options = {}) {
  const launch = browser.launch;
  const seen = { launched: 0, contexts: [], goto: [], selector: [] };
  browser.launch = async () => {
    const b = seen.launched++;
    return {
      newContext: async (opts) => {
        const n = seen.contexts.length;
        const context = { browser: b, opts, closed: false, routed: null, pages: 0 };
        seen.contexts.push(context);
        return {
          route: async (pattern, handler) => { context.routed = handler; }, on: () => {},
          newPage: async () => {
            context.pages++;
            return {
              on: () => {},
              goto: async (url, o) => {
                seen.goto.push(o);
                context.routed({ request: () => ({ url: () => `http://elsewhere.invalid/${n}` }), continue: () => {}, abort: () => {} });
                return script.goto ? script.goto(url) : null;
              },
              waitForSelector: async (selector, o) => { seen.selector.push(o); if (script.selector) await script.selector(); },
              $: async () => (script.query ? script.query() : null),
            };
          },
          close: async () => { context.closed = true; if (script.close) await script.close(n); },
        };
      },
      close: async () => {},
    };
  };
  const write = process.stderr.write.bind(process.stderr);
  const lines = [];
  process.stderr.write = (text) => { lines.push(String(text)); return true; };
  try {
    const profile = { name: 'ui-web-a11y', rootAttr: 'data-ds', storyAttrs: { ds: 'a', state: 'b' } };
    const driver = await core.createDriver(profile, Object.assign({ viewport: { width: 3, height: 4 }, storybookDir: tmp('ui-a11y-open'), appOrigin: ORIGIN, closeTimeoutMs: 50 }, options));
    try {
      await run(driver, seen);
    } finally {
      await driver.close();
    }
    return { seen, lines };
  } finally {
    process.stderr.write = write;
    browser.launch = launch;
  }
}
const SCREEN = { id: 'home', screen: 'home', state: null, path: '/home', steps: [], setup: null };
const LIMITS = { navigationTimeoutMs: 7, markerTimeoutMs: 9 };
const rejected = (promise) => promise.then(() => assert.fail('it did not fail'), (e) => e);

async function driverCases() {
  await test('UI-LAY-15 the navigation of a story and of a screen is bound by 30 s and the marker wait by the story timeout unless a test narrows them', async () => {
    const stop = { goto: async () => {}, selector: async () => { throw timeout(); } };
    const fixed = await driven(stop, async (driver) => { await rejected(driver.openStory('a--b')); });
    assert.strictEqual(fixed.seen.goto[0].timeout, 30000);
    assert.strictEqual(fixed.seen.selector[0].timeout, browser.STORY_TIMEOUT_MS);
    const narrowed = await driven(Object.assign({ goto: async () => {} }, { selector: stop.selector }), async (driver) => { await rejected(driver.openStory('a--b')); }, LIMITS);
    assert.deepStrictEqual([narrowed.seen.goto[0].timeout, narrowed.seen.selector[0].timeout], [7, 9]);
    const screen = await driven({ goto: async () => { throw timeout(); } }, async (driver) => { await rejected(driver.checkScreen(ORIGIN, SCREEN)); }, LIMITS);
    assert.strictEqual(screen.seen.goto[0].timeout, 7);
  });
  for (const [what, script] of [['navigation', { goto: async () => { throw timeout(); } }], ['marker wait', { selector: async () => { throw timeout(); } }]]) {
    await test(`UI-LAY-15 a time-out of the ${what} of a story is "not opened": the context is closed, the next opening has a new one with the same settings, no request line stays`, async () => {
      const watched = [];
      const keeping = { story: async (context) => { watched.push(context); return { reset() {}, verdict: async () => null }; } };
      const r = await driven(script, async (driver, seen) => {
        assert.ok((await rejected(driver.openStory('a--b'))) instanceof opening.NotOpenedError);
        assert.strictEqual(seen.contexts[0].closed, true);
        assert.ok((await rejected(driver.openStory('a--b'))) instanceof opening.NotOpenedError);
        assert.strictEqual(seen.contexts.length, 2);
        assert.deepStrictEqual(driver.takeBlocked(), []);
      }, Object.assign({ keeping }, LIMITS));
      const [one, two] = r.seen.contexts;
      assert.deepStrictEqual(one.opts, two.opts);
      assert.strictEqual(typeof two.routed, 'function');
      assert.strictEqual(watched.length, 2);
    });
  }
  await test('UI-LAY-16 any other failure of an opening is a BrowserError, never "not opened": refused at once, and a time-out somewhere else', async () => {
    await driven({ goto: async () => { throw new Error('net::ERR_CONNECTION_REFUSED\n  call log'); } }, async (driver) => {
      const e = await rejected(driver.openStory('a--b'));
      assert.ok(e instanceof browser.BrowserError && !(e instanceof opening.NotOpenedError));
      assert.strictEqual(e.message, 'the story a--b cannot be opened: net::ERR_CONNECTION_REFUSED');
      const s = await rejected(driver.checkScreen(ORIGIN, SCREEN));
      assert.ok(s instanceof browser.BrowserError && !(s instanceof opening.NotOpenedError));
    });
    await driven({ query: async () => { throw timeout(); } }, async (driver) => {
      const e = await rejected(driver.openStory('a--b'));
      assert.ok(e instanceof browser.BrowserError && !(e instanceof opening.NotOpenedError), e.stack);
    });
  });
  await test('UI-LAY-15 UI-WA-102 a hung context that does not close is given up: the state is still "not opened" and the next one has a new browser', async () => {
    const r = await driven({ goto: async () => { throw timeout(); }, close: () => never() }, async (driver, seen) => {
      assert.ok((await rejected(driver.openStory('a--b'))) instanceof opening.NotOpenedError);
      assert.ok((await rejected(driver.openStory('a--b'))) instanceof opening.NotOpenedError);
      assert.strictEqual(seen.contexts[1].browser, 1);
    }, LIMITS);
    assert.ok(r.lines.some((l) => /story a--b: its browser context did not close/.test(l)), r.lines.join(''));
  });
  await test('UI-LAY-15 UI-WA-102 the same for a screen, and a context whose close rejects does not replace the reason', async () => {
    for (const close of [() => never(), async () => { throw new Error('closing failed'); }]) {
      await driven({ goto: async () => { throw timeout(); }, close: (n) => (n === 0 ? Promise.resolve() : close()) }, async (driver, seen) => {
        assert.ok((await rejected(driver.checkScreen(ORIGIN, SCREEN))) instanceof opening.NotOpenedError);
        assert.strictEqual(seen.contexts[1].closed, true);
        assert.deepStrictEqual(driver.takeBlocked(), []);
      }, LIMITS);
    }
  });
}

(async () => {
  await scanCases();
  await driverCases();
  finish('UI-LAY-15..17, UI-WA-111, UI-WA-112, UI-RNA-58, UI-RNA-59: the second attempt, the finding line, the stop after 5, the same output for 1 and 4 workers');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
