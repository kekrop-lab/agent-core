// tests/lib/ui-frozen-cases.cjs — a page that freezes after it has opened, with no browser (facts UI-LAY-16 to UI-LAY-20, UI-WA-8,
// UI-WA-112 to UI-WA-114, UI-RNA-60, UI-WEB-643, UI-WEB-688, UI-WEB-690 to UI-WEB-692, UI-RN-78): the limit of a call, the second
// attempt and its lines, `compare` against the fake renderer, the scan against a stub driver, the driver and the web renderer against
// a stand-in for the browser, and the sources, for a call to a page that bypasses the limit. Run by tests/ui-frozen.test.sh; the
// real browser is tests/ui-frozen-browser.test.sh.

'use strict';

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { tmp, put, finish, check, run } = require('./ui-assert.cjs');
const webFx = require('./ui-web-fixture.cjs');
const rnFx = require('./ui-rn-fixture.cjs');
const combination = require('./combination-world.cjs');

const repo = path.resolve(__dirname, '..', '..');
const lib = (...p) => path.join(repo, 'stack', ...p);
const browser = require(lib('ui', 'tooling', 'ui-browser.cjs'));
const opening = require(lib('ui', 'tooling', 'ui-open.cjs'));
const core = require(lib('ui', 'tooling', 'ui-a11y-core.cjs'));

async function test(label, body) {
  try {
    await body();
    check(label, true);
  } catch (e) {
    check(label, false, e.stack);
  }
}

const never = () => new Promise(() => {});
const later = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));
const rejected = (promise) => promise.then(() => assert.fail('it did not fail'), (e) => e);
const LIMIT = 40;

// A stand-in for a page: `calls` counts what reached it.
function fakePage(script = {}) {
  const calls = [];
  const note = (name, fn) => (...args) => { calls.push(name); return (script[name] || fn)(...args); };
  const handle = () => ({ screenshot: note('handle.screenshot', async () => 'png'), asElement() { return this; } });
  const page = {
    calls,
    evaluate: note('evaluate', async () => 'answer'),
    evaluateHandle: note('evaluateHandle', async () => handle()),
    screenshot: note('screenshot', async () => 'png'),
    setViewportSize: note('setViewportSize', async () => {}),
    keyboard: { press: note('press', async () => {}) },
    mainFrame: () => ({ evaluate: note('frame.evaluate', never) }),
    viewportSize: () => ({ width: 1, height: 2 }),
  };
  return page;
}
const timeoutError = () => Object.assign(new Error('Timeout 30000ms exceeded.'), { name: 'TimeoutError' });

async function limitCases() {
  await test('UI-LAY-18 the limit of one call is a fixed 30 s of the shared code', async () => {
    assert.strictEqual(opening.CALL_TIMEOUT_MS, 30000);
    assert.strictEqual(opening.CALL_TIMEOUT_MS, opening.NAVIGATION_TIMEOUT_MS);
  });
  await test('UI-LAY-18 UI-LAY-19 a call with no answer ends in a FrozenError, and the page gets no other call', async () => {
    const page = browser.limitPage(fakePage({ evaluate: never }), LIMIT);
    const e = await rejected(page.evaluate(() => 1));
    assert.ok(e instanceof opening.FrozenError && e instanceof opening.NotOpenedError && e.word === 'frozen', e.stack);
    assert.strictEqual(e.message, 'a page gave no answer to a call within 0.04 s');
    assert.ok((await rejected(page.setViewportSize({ width: 1, height: 1 }))) instanceof opening.FrozenError);
    assert.ok((await rejected(page.keyboard.press('Tab'))) instanceof opening.FrozenError);
    assert.deepStrictEqual(page.calls, ['evaluate']);
    assert.strictEqual(browser.hasFrozen(page), true);
  });
  await test('UI-LAY-18 many answered calls are never cut, and a call that answers late within the limit is judged as usual', async () => {
    const page = browser.limitPage(fakePage({ evaluate: () => later(15, 'slow') }), 200);
    for (let i = 0; i < 20; i++) assert.strictEqual(await page.evaluate(() => 1), 'slow');
    assert.strictEqual(browser.hasFrozen(page), false);
    assert.deepStrictEqual(page.viewportSize(), { width: 1, height: 2 });
  });
  await test('UI-LAY-18 what a page gives is limited as the page is: a frame, a handle, the keyboard', async () => {
    for (const call of [
      (page) => page.mainFrame().evaluate(() => 1),
      async (page) => (await page.evaluateHandle(() => 1)).asElement().screenshot(),
      (page) => page.keyboard.press('Tab'),
    ]) {
      // The frame, the handle and the keyboard are silent, and so is the page to the call that asks it.
      const page = browser.limitPage(fakePage({ 'handle.screenshot': never, press: never, evaluate: never }), LIMIT);
      assert.ok((await rejected(call(page))) instanceof opening.FrozenError);
      assert.strictEqual(browser.hasFrozen(page), true);
    }
  });
  await test('UI-LAY-18 the time-out of Playwright on a call is a frozen page only when the page gives no answer to a short call either', async () => {
    const fails = async () => { throw timeoutError(); };
    const silent = browser.limitPage(fakePage({ screenshot: fails, evaluate: never }), LIMIT);
    assert.ok((await rejected(silent.screenshot({}))) instanceof opening.FrozenError);
    const answering = browser.limitPage(fakePage({ screenshot: fails }), LIMIT);
    assert.strictEqual((await rejected(answering.screenshot({}))).name, 'TimeoutError');
    assert.strictEqual(browser.hasFrozen(answering), false);
  });
  await test('UI-LAY-18 a call that waits for a condition of the page runs past the limit on a page that answers, and ends by itself', async () => {
    for (const end of [() => later(3 * LIMIT, 'late'), () => later(3 * LIMIT).then(() => { throw timeoutError(); })]) {
      const page = browser.limitPage(fakePage({ screenshot: end }), LIMIT);
      const r = await page.screenshot({}).then((v) => v, (e) => e.name);
      assert.ok(r === 'late' || r === 'TimeoutError', String(r));
      assert.strictEqual(browser.hasFrozen(page), false);
    }
    // A locator waits for its element before it evaluates.
    const element = () => ({ nth() { return this; }, evaluate: () => later(3 * LIMIT, 'there') });
    const page = browser.limitPage(Object.assign(fakePage(), { locator: element }), LIMIT);
    assert.strictEqual(await page.locator('a').evaluate(() => 1), 'there');
    assert.strictEqual(browser.hasFrozen(page), false);
    // A call that waits for nothing has no such second look: a page that answers others has still given this one no answer.
    const read = browser.limitPage(fakePage({ setViewportSize: never }), LIMIT);
    assert.ok((await rejected(read.setViewportSize({ width: 1, height: 1 }))) instanceof opening.FrozenError);
  });
  await test('UI-LAY-18 a load that runs into its limit on a page that answers is not a frozen page', async () => {
    const answering = browser.limitPage(fakePage(), LIMIT);
    assert.strictEqual((await rejected(opening.loaded(Promise.reject(timeoutError()), answering))).name, 'TimeoutError');
    assert.strictEqual(browser.hasFrozen(answering), false);
    const silent = browser.limitPage(fakePage({ evaluate: never }), LIMIT);
    assert.ok((await rejected(opening.loaded(Promise.reject(timeoutError()), silent))) instanceof opening.FrozenError);
  });
  await test('UI-WEB-570 UI-LAY-18 a root of zero size on a page under the limit is the finding after the time-out of the library, never a frozen page', async () => {
    const taken = [];
    const root = { asElement() { return this; }, evaluate: async () => true, screenshot: async (o) => { taken.push(o.timeout); await later(3 * LIMIT); throw timeoutError(); } };
    const page = browser.limitPage(fakePage({ evaluateHandle: async () => root }), LIMIT);
    assert.strictEqual(await browser.shootRoot(page, 'DS-X'), browser.ZERO_SIZE_ROOT);
    // The capture keeps the time-out of the library (UI-WEB-571): a box that is still coming is captured.
    assert.deepStrictEqual([taken, browser.hasFrozen(page)], [[undefined], false]);
  });
  await test('UI-WA-55 the wait for a root takes the bound it is handed: with none left it looks once', async () => {
    let looks = 0;
    const page = { evaluateHandle: async () => { looks++; return { asElement: () => null }; } };
    assert.strictEqual(await browser.waitForRoot(page, 'DS-X', 'data-ds', { rootWaitMs: 0 }), null);
    assert.strictEqual(looks, 1);
  });
  await test('UI-LAY-19 a browser that does not close is given up without ending the process inside the close; the command ends itself last', async () => {
    const script = `const o = require(${JSON.stringify(lib('ui', 'tooling', 'ui-open.cjs'))});
setInterval(() => {}, 1000);
(async () => {
  await o.closeBrowser({ close: () => new Promise(() => {}) }, 20);
  await new Promise((r) => setTimeout(r, 100));
  process.stdout.write('work done ' + o.gaveUpABrowser());
  process.exitCode = 1;
  o.endIfGivenUp();
})();`;
    const r = cp.spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 20000 });
    assert.deepStrictEqual([r.status, r.stdout, r.stderr], [1, 'work done true', 'a browser did not close within 0.02 s and is given up\n']);
  });
  await test('UI-LAY-19 a context that did not close is said for the story whose page froze, which carries no story id itself', async () => {
    const lines = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = (text) => { lines.push(String(text)); return true; };
    try {
      assert.strictEqual(await opening.retireHung('cmd', 'a--b', 20)(new opening.FrozenError('x'), { close: never }), true);
    } finally {
      process.stderr.write = write;
    }
    assert.deepStrictEqual(lines, ['cmd: story a--b: its browser context did not close within 0.02 s and is given up\n']);
  });
  await test('UI-LAY-18 a call under a limit of its own is not cut and never held against the page', async () => {
    const page = browser.limitPage(fakePage({ evaluate: () => later(2 * LIMIT, 'own') }), LIMIT);
    assert.strictEqual(await browser.underOwnLimit(() => page.evaluate(() => 1)), 'own');
    assert.strictEqual(browser.hasFrozen(page), false);
  });
  await test('UI-LAY-19 a catch on the way does not turn a frozen page into another outcome', async () => {
    const page = browser.limitPage(fakePage({ evaluate: never }), LIMIT);
    const e = await rejected(browser.answered(page, 'the screen home', async () => page.evaluate(() => 1).catch(() => 'step 1')));
    assert.ok(e instanceof opening.FrozenError);
    assert.strictEqual(e.message, 'the screen home froze: a page gave no answer to a call within 0.04 s');
  });
  await test('UI-LAY-19 a call given up is neither an unhandled rejection when it fails late nor what keeps the process alive', async () => {
    const script = `const b = require(${JSON.stringify(lib('ui', 'tooling', 'ui-browser.cjs'))});
let fail;
const page = b.limitPage({ evaluate: () => new Promise((_, reject) => { fail = reject; }) }, 20);
const hold = setInterval(() => {}, 5);
page.evaluate(() => 1).catch(() => { fail(new Error('late')); clearInterval(hold); process.stdout.write('cut'); });`;
    const late = cp.spawnSync(process.execPath, ['--unhandled-rejections=strict', '-e', script], { encoding: 'utf8', timeout: 20000 });
    assert.deepStrictEqual([late.status, late.stdout, late.stderr], [0, 'cut', '']);
    // A call still running holds nothing: the process ends at once, long before the limit of the call.
    const left = `const b = require(${JSON.stringify(lib('ui', 'tooling', 'ui-browser.cjs'))});
b.limitPage({ evaluate: () => new Promise(() => {}) }, 60000).evaluate(() => 1);`;
    const r = cp.spawnSync(process.execPath, ['-e', left], { encoding: 'utf8', timeout: 20000 });
    assert.strictEqual(r.status, 0, String(r.error));
  });
  await test('UI-LAY-15 UI-LAY-19 two attempts in all, not opening and freezing counted alike; the second decides', async () => {
    const attempts = (...errors) => {
      let n = 0;
      return opening.openTwice(async () => { const Kind = errors[n++]; if (Kind !== undefined && Kind !== null) throw new Kind('x'); return n; });
    };
    const { FrozenError: F, NotOpenedError: N } = opening;
    assert.deepStrictEqual(await attempts(), { failed: false, value: 1, second: false });
    assert.deepStrictEqual(await attempts(F), { failed: false, value: 2, second: 'frozen' });
    assert.deepStrictEqual(await attempts(N), { failed: false, value: 2, second: 'open' });
    assert.deepStrictEqual(await attempts(F, F), { failed: true, word: 'frozen' });
    assert.deepStrictEqual(await attempts(F, N), { failed: true, word: 'open' });
    assert.deepStrictEqual(await attempts(N, F), { failed: true, word: 'frozen' });
  });
  await test('UI-LAY-20 the lines of a second attempt and of the stop say that a state froze', async () => {
    assert.strictEqual(opening.secondAttemptText('story a--b', 'frozen'), 'story a--b answered at the second attempt');
    assert.strictEqual(opening.secondAttemptText('story a--b', 'open'), 'story a--b opened at the second attempt');
    assert.strictEqual(opening.stoppedText(['a', 'b'], 3, true), 'stopped after 5 states that did not open or froze: a, b; 3 not checked');
    assert.strictEqual(opening.stoppedText(['a', 'b'], 3, false), 'stopped after 5 states that did not open: a, b; 3 not checked');
  });
}

// ---- the sources: no call to a page bypasses the limit ---------------------------------------------------------------------

// The calls that are under no limit of a call: they have a limit of their own, or ask nothing of the page.
const OTHERWISE = ['goto', 'waitForSelector', 'waitForFunction', 'waitForLoadState', 'waitForTimeout', 'waitFor', 'click', 'fill',
  'on', 'off', 'viewportSize', 'url', 'route', 'close', 'status'];
// What Playwright offers on a page, a frame, an element or a locator that the limit does not know and that has no limit of its own
// handled here. It is looked for on every receiver, whatever the variable is called.
const UNKNOWN_TO_THE_LIMIT = ['reload', 'goBack', 'goForward', 'dblclick', 'tap', 'selectText', 'setInputFiles', 'setChecked', 'dragTo',
  'dragAndDrop', 'pdf', 'pressSequentially', 'ariaSnapshot', 'highlight', 'waitForURL', 'waitForEvent', 'waitForRequest', 'waitForResponse',
  'waitForNavigation', 'waitForElementState', 'bringToFront', 'opener', 'consoleMessages', 'pageErrors'];
// `frame` in the script of the built board (ui-board.cjs) is an `iframe` element of the DOM, not a frame of Playwright.
const OF_THE_DOM = ['frame.hasAttribute(', 'frame.setAttribute('];
// The script of one picture for the Designer (UI-WEB-shot) is neither the scan nor the compare.
const NOT_LIMITED = ['ui-web-shot.cjs'];

function sources() {
  const files = [];
  for (const layer of ['ui', 'ui-web', 'ui-react-native']) {
    const dir = lib(layer, 'tooling');
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.cjs'))) {
      // Only a script that drives the browser holds a page: elsewhere a `page` is a text or an element of the DOM.
      if (name !== 'ui-browser.cjs' && !/ui-browser[.]cjs/.test(fs.readFileSync(path.join(dir, name), 'utf8'))) continue;
      files.push({ name, text: fs.readFileSync(path.join(dir, name), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n') });
    }
  }
  return files;
}

function sourceCases() {
  const files = sources();
  const bypasses = [];
  for (const { name, text } of files) {
    if (NOT_LIMITED.includes(name)) continue;
    // A page is made only with the limit, and a context only by ui-browser.cjs.
    for (const line of text.split('\n')) {
      if (/\.newPage\(\)/.test(line) && !/limitPage\(await \w+\.newPage\(\)|slot\.page = await slot\.context\.newPage\(\)|w\.page = limitPage/.test(line)) bypasses.push(`${name}: ${line.trim()}`);
      if (name !== 'ui-browser.cjs' && /\bbrowser\.newContext\(/.test(line)) bypasses.push(`${name}: ${line.trim()}`);
      if (/\bpagePool\(browser,/.test(line) && !/function pagePool/.test(line) && !/openInTime \? callTimeoutMs : undefined\)/.test(line)) bypasses.push(`${name}: ${line.trim()}`);
    }
    // On the names a page or a frame goes by, any call the limit does not know.
    for (const m of text.matchAll(/\b(?:page|sp|w\.page|pg|frame)(?:\.keyboard)?\.([$\w]+)\(/g)) {
      const call = m[1];
      if (name === 'ui-board.cjs' && OF_THE_DOM.includes(m[0])) continue;
      if (!browser.LIMITED_CALLS.includes(call) && !browser.PARTS_OF_A_PAGE.includes(call) && !OTHERWISE.includes(call)) bypasses.push(`${name}: ${m[0]}`);
    }
    // And on every receiver, what is known to be outside it.
    for (const m of text.matchAll(/[\w$\])]\.([$\w]+)\(/g)) {
      if (UNKNOWN_TO_THE_LIMIT.includes(m[1])) bypasses.push(`${name}: .${m[1]}(`);
    }
  }
  // The pages of the pool are limited, not only made.
  if (!files.some((f) => f.name === 'ui-browser.cjs' && f.text.includes('limitPage(slot.page, callTimeoutMs)'))) bypasses.push('ui-browser.cjs: pagePool does not limit its page');
  check('UI-LAY-18 the sources make every page with the limit of a call and call nothing on it that the limit does not know',
    bypasses.length === 0, bypasses.join('\n'));
  check('UI-LAY-18 the check reads the sources of the scan and the compare', ['ui-a11y-core.cjs', 'ui-web-renderer.cjs', 'ui-rn-renderer.cjs', 'ui-browser.cjs'].every((n) => files.some((f) => f.name === n)));
}

// ---- compare against the fake renderer -------------------------------------------------------------------------------------

const SCRIPT = path.join(webFx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const CONCURRENT = path.join(__dirname, 'fake-concurrent-renderer.cjs');
const COMBINATION = path.join(__dirname, 'combination-renderer.cjs');
const BTN_SAMPLES = 'src/ui/base/controls/btn/design/samples';

function listing(dir, prefix = '') {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listing(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`])).sort();
}

function compare(root, workers, freeze, { ids = 'DS-BTN\nDS-CARD\nDS-LONE\n', args = [], renderer, env = {}, script = SCRIPT } = {}) {
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  put(root, 'elements.txt', ids);
  const log = path.join(root, 'fake.log');
  fs.rmSync(log, { force: true });
  const r = run(script, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'result'),
    '--renderer', renderer || (workers === 1 ? FAKE : CONCURRENT)].concat(args),
  { env: Object.assign({}, process.env, { UI_RENDER_WORKERS: String(workers), UI_WEB_FAKE_LOG: log, UI_FAKE_FREEZE: JSON.stringify(freeze) }, env) });
  return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim(), files: listing(path.join(root, 'result')), calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
}
const count = (r, call) => r.calls.filter((c) => c === call).length;
const alike = (one, four) => assert.deepStrictEqual([four.status, four.stdout, four.stderr, four.files], [one.status, one.stdout, one.stderr, one.files]);

function webProject(stories) {
  const root = webFx.project({ layer: false });
  webFx.storybook(root, stories);
  compare(root, 1, {});
  webFx.adopt(root, path.join(root, 'result'));
  return root;
}

async function compareCases() {
  await test('UI-LAY-19 UI-LAY-20 UI-WEB-688 a story that froze once is rendered again and judged as any other, with one line', async () => {
    const root = webProject();
    const plain = compare(root, 1, {});
    const once = compare(root, 1, { 'story btn--hover': 1 });
    assert.deepStrictEqual([once.status, once.stdout, once.files], [plain.status, plain.stdout, plain.files]);
    assert.strictEqual(once.stderr, 'ui-web-screenshots: story btn--hover answered at the second attempt');
    assert.strictEqual(count(once, 'story btn--hover'), 2);
  });
  await test('UI-WEB-690 UI-WEB-643 a story that froze twice is its own line; nothing of it is judged or written, the rest is', async () => {
    const root = webProject();
    const r = compare(root, 1, { 'story btn--hover': -1 });
    assert.strictEqual(r.stdout, 'STORY-FAILED src/btn/btn.tsx btn--hover frozen');
    assert.deepStrictEqual([r.status, r.stderr, count(r, 'story btn--hover')], [1, '', 2]);
    assert.ok(!r.files.includes('stories/src/btn/btn.tsx/DS-BTN/hover.png') && r.files.includes('stories/src/card/card.tsx/DS-CARD/default.png'), r.files.join(' '));
    alike(r, compare(root, 4, { 'story btn--hover': -1 }));
  });
  await test('UI-WEB-690 a story that froze twice is not opened again for its parameters', async () => {
    const root = webProject();
    const r = compare(root, 1, { 'story btn--hover': -1 }, { args: ['--release'], env: { UI_WEB_FAKE_ALL: 'none' } });
    assert.ok(r.stdout.split('\n').includes('STORY-FAILED src/btn/btn.tsx btn--hover frozen'), r.stdout);
    assert.deepStrictEqual([count(r, 'story btn--hover'), count(r, 'params btn--hover')], [2, 0]);
  });
  await test('UI-LAY-19 UI-WEB-690 where the two attempts failed differently the second decides the word', async () => {
    const root = webProject();
    webFx.storybook(root, { 'btn--hover': { hang: 1 } });
    const r = compare(root, 1, { 'story btn--hover': 1 });
    assert.strictEqual(r.stdout, 'STORY-FAILED src/btn/btn.tsx btn--hover open');
  });
  await test('UI-WEB-691 a sample that froze twice is a SAMPLE-FAILED line, and its state is not judged', async () => {
    const root = webProject();
    const r = compare(root, 1, { 'sample hover.html DS-BTN': -1 });
    assert.strictEqual(r.stdout, `SAMPLE-FAILED ${BTN_SAMPLES}/hover.html DS-BTN hover frozen`);
    assert.deepStrictEqual([r.status, r.stderr, count(r, 'sample hover.html DS-BTN')], [1, '', 2]);
    assert.ok(!r.files.includes('DS-BTN/hover.png') && !r.files.includes('stories/src/btn/btn.tsx/DS-BTN/hover.png'), r.files.join(' '));
    alike(r, compare(root, 4, { 'sample hover.html DS-BTN': -1 }));
    const once = compare(root, 1, { 'sample hover.html DS-BTN': 1 });
    assert.deepStrictEqual([once.status, once.stderr], [0, `ui-web-screenshots: sample ${BTN_SAMPLES}/hover.html DS-BTN hover answered at the second attempt`]);
  });
  await test('UI-LAY-17 UI-LAY-20 UI-WEB-689 the stop counts frozen states with the ones that did not open, and names them', async () => {
    const extra = {};
    for (let i = 1; i <= 6; i++) extra[`btn--s${i}`] = { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0' };
    extra['btn--s2'].hang = -1;
    const root = webProject();
    webFx.storybook(root, extra);
    const freeze = Object.fromEntries([1, 3, 4, 5, 6].map((i) => [`story btn--s${i}`, -1]));
    const r = compare(root, 1, freeze);
    assert.strictEqual(r.stdout, [1, 2, 3, 4, 5].map((i) => `STORY-FAILED src/btn/btn.tsx btn--s${i} ${i === 2 ? 'open' : 'frozen'}`).join('\n'));
    assert.strictEqual(r.stderr, `ui-web-screenshots: stopped after 5 states that did not open or froze: ${[1, 2, 3, 4, 5].map((i) => `story btn--s${i}`).join(', ')}; 4 not checked`);
    assert.strictEqual(count(r, 'story btn--s6'), 0);
    const four = compare(root, 4, freeze);
    assert.deepStrictEqual([four.status, four.stdout, four.stderr], [r.status, r.stdout, r.stderr]);
  });
  await test('UI-WEB-691 UI-LAY-17 the stop names a frozen sample by its file, ID and state', async () => {
    const root = webProject();
    const extra = {};
    for (let i = 1; i <= 4; i++) extra[`btn--s${i}`] = { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0' };
    webFx.storybook(root, extra);
    const freeze = Object.assign({ 'sample hover.html DS-BTN': -1 }, Object.fromEntries([1, 2, 3, 4].map((i) => [`story btn--s${i}`, -1])));
    const r = compare(root, 1, freeze);
    assert.ok(r.stderr.startsWith('ui-web-screenshots: stopped after 5 states that did not open or froze: ') && r.stderr.includes(`sample ${BTN_SAMPLES}/hover.html DS-BTN hover`), r.stderr);
  });
  await test('UI-WEB-691 UI-LAY-9 a composed sample that froze has its own line and place; its stories are compared with nothing', async () => {
    const root = combination.world();
    webFx.storybook(root, { 'tog--both': { importPath: `./${combination.STORY_FILE}`, ds: 'DS-TOG', state: 'secondary,pressed', color: '9,9,9' } });
    const freeze = { 'sample sample.html DS-TOG': -1 };
    const r = compare(root, 1, freeze, { ids: 'DS-TOG\n', renderer: COMBINATION });
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('SAMPLE-FAILED '));
    assert.deepStrictEqual(lines, [`SAMPLE-FAILED ${combination.TOG}/design/samples/default.html DS-TOG secondary,pressed frozen`]);
    assert.strictEqual(r.status, 1);
    assert.ok(!r.files.some((f) => f.includes('secondary,pressed')), r.files.join(' '));
    assert.ok(r.files.includes('DS-TOG/secondary.png'), r.files.join(' '));
    assert.ok(!/MISSING-BASELINE DS-TOG secondary,pressed/.test(r.stdout), r.stdout);
  });
  await test('UI-WEB-691 a drift sample that froze has that line and no SAMPLE-DRIFT line at the width', async () => {
    const screen = 'src/features/profile/screens/home';
    const root = webFx.project({ layer: false });
    put(root, '.claude/ui-web.json', { viewport: '640x480', screenWidths: [800] });
    const EMPTY = { instances: [], drift: JSON.stringify({ blocks: [], scrollWidth: 0, clientWidth: 0 }) };
    put(root, `${screen}/design/samples/default.html`, `<p></p><!--drift ${JSON.stringify(EMPTY)}-->`);
    put(root, `${screen}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${screen}/design/samples/default.html` }] });
    webFx.storybook(root, { 'home--default': { importPath: `./${screen}/home.stories.tsx`, ds: null, screen, state: 'default', color: '1,2,3', geometry: EMPTY } });
    put(root, 'screens.txt', `screen ${screen}\n`);
    const args = ['--screens', path.join(root, 'screens.txt')];
    const window = compare(root, 1, {}, { ids: '', args }).calls.find((c) => c.startsWith('sampleSnapshot ')).split(' ')[2];
    const r = compare(root, 1, { [`sampleSnapshot default.html ${window}`]: -1 }, { ids: '', args });
    assert.strictEqual(r.stdout, `MISSING-BASELINE ${screen} default@800\nSAMPLE-FAILED ${screen}/design/samples/default.html ${screen} default frozen`);
    assert.strictEqual(r.status, 1);
    const picture = compare(root, 1, { 'screenStory home--default 800': -1 }, { ids: '', args });
    assert.strictEqual(picture.stdout.split('\n').filter((l) => l.includes('home--default')).join(), `STORY-FAILED ${screen}/home.stories.tsx home--default frozen`);
  });
  await test('UI-RN-78 a frozen story of the React Native compare is a STORY-FAILED line with its component', async () => {
    const root = rnFx.project();
    rnFx.storybook(root);
    const script = path.join(rnFx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs');
    const r = compare(root, 1, { 'story btn--hover': -1 }, { ids: 'DS-BTN\n', script, renderer: path.join(__dirname, 'fake-rn-renderer.cjs') });
    assert.ok(r.stdout.split('\n').includes('STORY-FAILED src/btn/btn.tsx btn--hover frozen'), `${r.stdout}\n${r.stderr}`);
    assert.strictEqual(r.status, 1);
  });
}

// ---- the scan against a stub driver ----------------------------------------------------------------------------------------

const KEYBOARD = () => ({ unreachable: [], notVisible: [], trap: null, cutOff: null, focusEscaped: null, escapeNotClosed: null, empty: false });
const result = () => ({ violations: [], raw: { violations: [] }, keyboard: KEYBOARD(), framesNotScanned: [] });
const froze = () => new opening.FrozenError('froze');
const ORIGIN = 'http://app.invalid';

// `freeze[key]` is how many of the first attempts of the state `key` freeze (-1: all); a story freezes in its check, after it opened.
async function scan(layer, freeze, workers = 1) {
  const l = layer === 'web'
    ? { fx: webFx, gate: require(lib('ui-web', 'tooling', 'ui-web-a11y.cjs')), config: '.claude/ui-web.json', urlVar: 'UI_WEB_APP_URL' }
    : { fx: rnFx, gate: require(lib('ui-react-native', 'tooling', 'ui-rn-a11y.cjs')), config: '.claude/ui-react-native.json', urlVar: 'UI_RN_APP_URL' };
  const stories = { 'btn--default': 'default', 'btn--hover': 'hover' };
  const root = l.fx.project();
  l.fx.storybook(root, Object.assign({ 'btn--other': null, 'card--default': null }, Object.fromEntries(Object.keys(stories).map((id) => [id, null]))));
  put(root, 'storybook-static/index.json', { v: 5, entries: Object.fromEntries(Object.keys(stories).map((id) => [id, { type: 'story', id, name: id, title: id, importPath: './src/btn/btn.stories.tsx' }])) });
  put(root, l.config, { viewport: '640x480', screens: [{ id: 'home', path: '/home' }] });
  put(root, 'elements.txt', 'DS-BTN\n');
  const tries = {};
  const attempt = (key) => {
    tries[key] = (tries[key] || 0) + 1;
    const times = freeze[key];
    if (times !== undefined && (times === -1 || tries[key] <= times)) throw froze();
  };
  const stored = [];
  const keeper = { project: null, index: null, keeping: null, story: () => null, screen: () => null, storyDone: (s) => stored.push(`story ${s.id}`), screenDone: (id) => stored.push(`screen ${id}`), finish: () => {} };
  const make = async () => {
    const last = {};
    return {
      async openStory(id, worker = 0) { last[worker] = id; return { ds: 'DS-BTN', state: stories[id] }; },
      async checkStory(ds, worker = 0) { attempt(`story ${last[worker]}`); return result(); },
      async storyUnkept() { return null; },
      async checkScreen(url, screen) { attempt(`screen ${screen.id}`); return result(); },
      takeBlocked: () => [],
      async close() {},
    };
  };
  const lines = [];
  const write = process.stderr.write.bind(process.stderr);
  const url = process.env[l.urlVar];
  process.env[l.urlVar] = ORIGIN;
  process.stderr.write = (text) => { lines.push(...String(text).split('\n').filter(Boolean)); return true; };
  const out = path.join(root, 'out');
  try {
    const res = await l.gate.runScan({ root, elements: path.join(root, 'elements.txt'), out, storybook: path.join(root, 'storybook-static'), routes: null, release: false, screenIds: null, keeper, workers }, make);
    return { lines: res.lines, status: l.gate.renderScan(res).status, stderr: lines, stored, tries, files: listing(out) };
  } finally {
    process.stderr.write = write;
    if (url === undefined) delete process.env[l.urlVar]; else process.env[l.urlVar] = url;
  }
}

async function scanCases() {
  for (const [layer, name] of [['web', 'ui-web-a11y'], ['rn', 'ui-rn-a11y']]) {
    const fact = layer === 'web' ? 'UI-WA-113 UI-WA-8 UI-WA-48 UI-WA-102' : 'UI-RNA-60';
    await test(`${fact} ${layer}: a story and a screen that froze twice are lines ending in frozen, with nothing kept or written of them`, async () => {
      const r = await scan(layer, { 'story btn--hover': -1, 'screen home': -1 });
      assert.deepStrictEqual(r.lines, ['SCREEN-FAILED - screen home frozen', 'STORY-FAILED src/btn/btn.tsx btn--hover frozen']);
      assert.strictEqual(r.status, 1);
      assert.deepStrictEqual([r.stderr, r.tries['story btn--hover'], r.tries['screen home']], [[], 2, 2]);
      assert.deepStrictEqual(r.stored, ['story btn--default']);
      assert.ok(!r.files.some((f) => f.includes('hover.json') || f.includes('home.json')), r.files.join(' '));
      const four = await scan(layer, { 'story btn--hover': -1, 'screen home': -1 }, 4);
      assert.deepStrictEqual([four.lines, four.stderr, four.files], [r.lines, r.stderr, r.files]);
    });
    await test(`UI-WA-112 UI-LAY-20 ${layer}: a state that froze once is checked from the start and said to have answered`, async () => {
      const r = await scan(layer, { 'story btn--hover': 1, 'screen home': 1 });
      assert.deepStrictEqual([r.lines, r.status], [[], 0]);
      assert.deepStrictEqual(r.stderr, [`${name}: story btn--hover answered at the second attempt`, `${name}: screen home answered at the second attempt`]);
      assert.deepStrictEqual(r.stored, ['story btn--default', 'story btn--hover', 'screen home']);
    });
  }
}

// ---- the driver and the web renderer against a stand-in for the browser ------------------------------------------------------

// A page that answers navigations and the marker of Storybook, and whose other calls are those of `script`.
async function withBrowser(script, body) {
  const launch = browser.launch;
  const seen = { contexts: [] };
  browser.launch = async () => ({
    newContext: async () => {
      const context = { closed: false };
      seen.contexts.push(context);
      return {
        route: async () => {}, on: () => {},
        newPage: async () => Object.assign({ on: () => {}, off: () => {}, goto: async () => null, waitForSelector: async () => null, waitForFunction: async () => null, $: async () => null, addStyleTag: async () => null, evaluate: async () => null }, script),
        close: async () => { context.closed = true; },
      };
    },
    close: async () => {},
  });
  const hold = setInterval(() => {}, 10);
  try {
    await body(seen);
  } finally {
    clearInterval(hold);
    browser.launch = launch;
  }
}

const PROFILE = { name: 'ui-web-a11y', rootAttr: 'data-ds', storyAttrs: { ds: 'a', state: 'b' } };

async function standInCases() {
  await test('UI-LAY-19 the page that froze is closed with its context and never used again', async () => {
    await withBrowser({ $: never }, async (seen) => {
      const driver = await core.createDriver(PROFILE, { viewport: { width: 3, height: 4 }, storybookDir: tmp('ui-frozen'), appOrigin: ORIGIN, callTimeoutMs: LIMIT });
      try {
        const e = await rejected(driver.openStory('a--b'));
        assert.ok(e instanceof opening.FrozenError, e.stack);
        assert.strictEqual(e.message, 'story a--b froze: a page gave no answer to a call within 0.04 s');
        assert.strictEqual(seen.contexts[0].closed, true);
        await rejected(driver.openStory('a--b'));
        assert.strictEqual(seen.contexts.length, 2);
      } finally {
        await driver.close();
      }
    });
  });
  await test('UI-WA-114 UI-RNA-60 a page that freezes in the self-test ends it, with no second attempt and no OK line', async () => {
    for (const layer of ['ui-web', 'ui-react-native']) {
      const name = layer === 'ui-web' ? 'ui-web-a11y' : 'ui-rn-a11y';
      const gate = require(lib(layer, 'tooling', `${name}.cjs`));
      await withBrowser({ addStyleTag: never }, async (seen) => {
        const lines = [];
        const write = process.stdout.write.bind(process.stdout);
        process.stdout.write = (text) => { lines.push(String(text)); return true; };
        let e;
        try {
          e = await rejected(gate.selfTest((options) => core.createDriver(Object.assign({}, PROFILE, { name }), Object.assign({ callTimeoutMs: LIMIT }, options))));
        } finally {
          process.stdout.write = write;
        }
        // `main` prints the message of a BrowserError and exits 1.
        assert.ok(e instanceof browser.BrowserError, e.stack);
        assert.strictEqual(e.message, 'self-test DS-A11Y-BROKEN froze: a page gave no answer to a call within 0.04 s');
        assert.deepStrictEqual(lines, []);
        assert.strictEqual(seen.contexts.length, 1);
      });
    }
  });
  await test('UI-WEB-692 the one call for the story parameters with no answer is a failed call, whose page is closed and not used again', async () => {
    const web = require(lib('ui-web', 'tooling', 'ui-web-renderer.cjs'));
    let calls = 0;
    await withBrowser({ evaluate: () => (calls++ === 0 ? never() : Promise.resolve({ ds: null, screen: null, state: null })) }, async (seen) => {
      const renderer = await web.create({ viewport: { width: 3, height: 4 }, storybookDir: tmp('ui-frozen'), openInTime: true, callTimeoutMs: LIMIT });
      try {
        const e = await rejected(renderer.allStoryParams(['a--b']));
        assert.ok(e instanceof browser.BrowserError, e.stack);
        assert.strictEqual(seen.contexts[0].closed, true);
        assert.deepStrictEqual(await renderer.storyParams('a--b'), { ds: null, screen: null, state: null });
        assert.strictEqual(seen.contexts.length, 2);
      } finally {
        await renderer.close();
      }
    });
  });
  await test('UI-LAY-19 each renderer names the story of a call, and closes as before when it is not that of `compare`', async () => {
    for (const [layer, name] of [['ui-web', 'ui-web-renderer.cjs'], ['ui-react-native', 'ui-rn-renderer.cjs']]) {
      const renderers = require(lib(layer, 'tooling', name));
      const { closeBrowser, retireHung } = opening;
      const closed = [];
      const retired = [];
      opening.closeBrowser = async () => { closed.push('under the rule'); };
      opening.retireHung = (command, storyId) => { retired.push(storyId); return retireHung(command, storyId); };
      try {
        await withBrowser({ evaluate: async () => ({ ds: null, screen: null, state: null }) }, async () => {
          for (const openInTime of [false, true]) {
            const renderer = await renderers.create({ viewport: { width: 3, height: 4 }, storybookDir: tmp('ui-frozen'), root: tmp('ui-frozen'), openInTime, storyTimeoutMs: 1000 });
            if (openInTime) await renderer.story('a--b').catch(() => {});
            await renderer.close();
            assert.deepStrictEqual(closed, openInTime ? ['under the rule'] : [], `${layer} ${openInTime}`);
          }
        });
        assert.ok(retired.includes('a--b'), `${layer}: ${retired.join()}`);
      } finally {
        Object.assign(opening, { closeBrowser, retireHung });
      }
    }
  });
  await test('UI-LAY-18 the renderer of a run that is not `compare`, the board, puts no limit on a call', async () => {
    const web = require(lib('ui-web', 'tooling', 'ui-web-renderer.cjs'));
    await withBrowser({ evaluate: () => later(3 * LIMIT, { ds: null, screen: null, state: null }) }, async () => {
      const renderer = await web.create({ viewport: { width: 3, height: 4 }, storybookDir: tmp('ui-frozen'), callTimeoutMs: LIMIT });
      try {
        assert.deepStrictEqual(await renderer.storyParams('a--b'), { ds: null, screen: null, state: null });
      } finally {
        await renderer.close();
      }
    });
  });
}

(async () => {
  // The timer of a limit holds nothing by itself, and a stand-in for a page has no connection that would.
  const hold = setInterval(() => {}, 1000);
  await limitCases();
  sourceCases();
  await compareCases();
  await scanCases();
  await standInCases();
  clearInterval(hold);
  finish('UI-LAY-16..20, UI-WA-8, UI-WA-112..114, UI-RNA-60, UI-WEB-643, UI-WEB-688..692, UI-RN-78: the limit of a call, the frozen lines, the stop, and no call that bypasses the limit');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
