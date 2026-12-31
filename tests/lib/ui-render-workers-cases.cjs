// tests/lib/ui-render-workers-cases.cjs — the cases of tests/ui-render-workers.test.sh (facts UI-LAY-8 to UI-LAY-11, UI-WEB-132, UI-WEB-133,
// UI-RN-72, UI-WA-53, UI-WA-54, UI-RNA-55; the board's UI-BRD-60 to UI-BRD-62 and UI-BRD-47 are the cases of tests/lib/ui-board-cases.cjs):
// the worker count of the browser work. No browser: the pool and the reader of the variable are run directly, the screenshot compare of
// the web and the React Native layer runs through the real command against tests/lib/fake-concurrent-renderer.cjs (answers out of order,
// reports the most calls in flight), and the accessibility scan of both layers runs in-process against a stub driver that does the same.
// Node core only.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const webfx = require('./ui-web-fixture.cjs');
const rnfx = require('./ui-rn-fixture.cjs');

const REPO = webfx.repo;
const TOOLING = path.join(REPO, 'stack', 'ui', 'tooling');
const { readWorkerCount, runPool, VARIABLE } = require(path.join(TOOLING, 'ui-workers.cjs'));
const { BrowserError } = require(path.join(TOOLING, 'ui-browser.cjs'));
const WEB_SHOTS = path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const RN_SHOTS = path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs');
const WEB_A11Y = path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-a11y.cjs');
const RN_A11Y = path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-a11y.cjs');
const FAKE = path.join(__dirname, 'fake-concurrent-renderer.cjs');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const message = (n) => `${VARIABLE} ${JSON.stringify(n)} is not a whole number from 1 to 8`;
const BAD = ['0', '9', '-1', '1.5', 'four', ' 4', '4 ', '0x4', '1e1', '٤', '+4'];

// every file below a directory: relative path -> sha256, as one string
function digest(dir) {
  const out = {};
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child); else out[child] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, child))).digest('hex');
    }
  };
  if (fs.existsSync(dir)) visit('');
  return JSON.stringify(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

// ---- UI-LAY-8, UI-LAY-11: the reader of the variable ------------------------------------------------------------------------
{
  class Bad extends Error {}
  const read = (value) => readWorkerCount(value === undefined ? {} : { [VARIABLE]: value }, Bad);
  eq('UI-LAY-8 the variable is UI_RENDER_WORKERS', 'UI_RENDER_WORKERS', VARIABLE);
  eq('UI-LAY-8 an unset variable is 4', 4, read(undefined));
  eq('UI-LAY-8 an empty variable is 4', 4, read(''));
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) eq(`UI-LAY-8 the value ${n} is legal and is that number`, n, read(String(n)));
  for (const bad of BAD) {
    let thrown = null;
    try { read(bad); } catch (e) { thrown = e; }
    check(`UI-LAY-11 ${JSON.stringify(bad)} throws the usage error of the caller naming the variable and the value`, thrown instanceof Bad && thrown.message === message(bad), thrown && thrown.message);
  }
}

// ---- UI-LAY-9, UI-LAY-10: the pool ---------------------------------------------------------------------------------------
(async () => {
  {
    // never more than N in flight, every item once, the results by index whatever order the items finished in, one item at a time per worker
    for (const n of [1, 2, 3, 8]) {
      let live = 0;
      let max = 0;
      const busy = new Set();
      const started = [];
      const clash = [];
      const results = await runPool(20, n, async (i, worker) => {
        if (busy.has(worker)) clash.push(worker);
        busy.add(worker);
        started.push(i);
        live++;
        max = Math.max(max, live);
        await pause(1 + ((20 - i) % 7) * 4);
        live--;
        busy.delete(worker);
        return i * 10;
      });
      eq(`UI-LAY-10 with ${n} workers never more than ${n} items are in flight, and ${n} are`, n, max);
      eq(`UI-LAY-9 with ${n} workers the results are by index, whatever order the items finished in`, JSON.stringify([...Array(20).keys()].map((i) => i * 10)), JSON.stringify(results));
      eq(`UI-LAY-10 with ${n} workers the items are started in index order, each once`, JSON.stringify([...Array(20).keys()]), JSON.stringify(started));
      eq(`UI-LAY-10 with ${n} workers a worker runs one item at a time`, '[]', JSON.stringify(clash));
    }
    eq('UI-LAY-8 an empty list is no work and no result', '[]', JSON.stringify(await runPool(0, 4, async () => { throw new Error('never'); })));
    const seen = new Set();
    await runPool(3, 8, async (i, worker) => { seen.add(worker); await pause(10); });
    eq('UI-LAY-10 more workers than items never numbers a worker beyond the items', '[0,1,2]', JSON.stringify([...seen].sort()));
  }
  {
    // the first failure in serial order: item 3 fails late, item 5 fails first; the error is the one of item 3, the ones in flight finish
    const finished = [];
    let thrown = null;
    try {
      await runPool(12, 4, async (i) => {
        if (i === 3) { await pause(60); throw new Error('item 3'); }
        if (i === 5) { await pause(2); throw new Error('item 5'); }
        await pause(20);
        finished.push(i);
      });
    } catch (e) { thrown = e; }
    eq('UI-LAY-10 of several failures the one thrown is the one of the lowest index, the first of the serial order', 'item 3', thrown && thrown.message);
    check('UI-LAY-10 the items in flight when the first failure happened finish', [0, 1, 2].every((i) => finished.includes(i)), JSON.stringify(finished));
    check('UI-LAY-10 no new item is started after the first failure', finished.every((i) => i < 8), JSON.stringify(finished));
    const serial = [];
    let serialError = null;
    try {
      await runPool(12, 1, async (i) => { serial.push(i); if (i === 3) throw new Error('item 3'); });
    } catch (e) { serialError = e; }
    eq('UI-LAY-10 with one worker the run stops at the first failure: the items up to it are started, no other', '[0,1,2,3]', JSON.stringify(serial));
    eq('UI-LAY-10 with one worker the error is the same one', 'item 3', serialError && serialError.message);
  }

  // ---- UI-WEB-132, UI-WEB-133, UI-LAY-8..11: the screenshot compare of the web layer ----------------------------------------
  const readLog = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l !== '') : null);
  // One run of `compare` in `root` with the count `n` (null: the variable unset); `label` names its --out and its log.
  const compareRun = (script, root, n, label, env, args) => {
    const log = path.join(root, `concurrent-${label}.log`);
    const outDir = path.join(root, `result-${label}`);
    const e = Object.assign({}, process.env, { UI_FAKE_CONCURRENT_LOG: log }, env || {});
    delete e.UI_RENDER_WORKERS;
    if (n !== null) e.UI_RENDER_WORKERS = n;
    const r = run(script, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', outDir, '--renderer', FAKE].concat(args || []), { env: e });
    return { r, log: readLog(log), files: digest(outDir), outDir };
  };
  {
    const root = webfx.project({ layer: false });
    webfx.storybook(root);
    put(root, 'elements.txt', 'DS-BTN\nDS-CARD\nDS-LONE\n');
    const first = compareRun(WEB_SHOTS, root, '1', 'seed');
    webfx.adopt(root, first.outDir);
    // The state of the run: one story that no longer matches its baseline, one state with no story, and one story of no component that names a
    // state its element does not declare (read by storyParams in a release run).
    webfx.storybook(root, {
      'btn--hover': { color: '1,2,3' },
      'card--default': null,
      'misc--ghost': { importPath: './src/misc/misc.stories.tsx', ds: 'DS-BTN', state: 'ghost', color: '9,9,9' },
    });
    const EXPECTED = 'MISMATCH src/btn/btn.tsx DS-BTN hover\nMISSING-STORY src/card/card.tsx DS-CARD default\nUNDECLARED-STATE src/misc/misc.stories.tsx DS-BTN ghost\n';
    const one = compareRun(WEB_SHOTS, root, '1', 'one', {}, ['--release']);
    eq('UI-WEB-133 UI-LAY-9 the serial run: the findings, in byte order', EXPECTED, one.r.stdout);
    eq('UI-WEB-133 the serial run exits 1 on findings', 1, one.r.status);
    eq('UI-WEB-132 UI-LAY-10 with 1 the renderer is asked for 1 worker and has one call in flight at a time, one call per sample and per story', 'max 1 calls 8 workers 1', (one.log || []).join('|'));
    for (const n of ['2', '4', '8', null]) {
      const label = `n${n}`;
      const many = compareRun(WEB_SHOTS, root, n, label, {}, ['--release']);
      const want = n === null ? 4 : Number(n);
      eq(`UI-WEB-133 UI-LAY-9 the findings, the lines on both streams and the exit code are the serial ones with ${n === null ? 'the default' : n} workers, the calls answering out of order`, JSON.stringify([one.r.status, one.r.stdout, one.r.stderr]), JSON.stringify([many.r.status, many.r.stdout, many.r.stderr]));
      eq(`UI-WEB-133 UI-LAY-9 the files written, names and bytes, are the serial ones with ${n === null ? 'the default' : n} workers`, one.files, many.files);
      // The stories of a state enter the list when its own sample is done, so beyond the 4 samples that start at once
      // the calls in flight depend on timing: from min(workers, 4) to the count of workers, which pins the value for 2 and 4 workers.
      const [, inFlight, rest] = /^max (\d+) (.*)$/.exec((many.log || []).join('|')) || [];
      const least = Math.min(want, 4);
      check(`UI-WEB-132 UI-LAY-8 UI-LAY-10 with ${n === null ? 'the variable unset (4)' : n} workers the renderer gets that count, has ${least} to ${want} calls in flight and never more, and a story several states match is rendered once (the same 8 calls)`, Number(inFlight) >= least && Number(inFlight) <= want && rest === `calls 8 workers ${want}`, (many.log || []).join('|'));
    }
    // a run without --release: the same findings but the UNDECLARED-STATE of a story no run opened, and one call fewer
    const plain1 = compareRun(WEB_SHOTS, root, '1', 'plain1');
    const plain4 = compareRun(WEB_SHOTS, root, '4', 'plain4');
    eq('UI-WEB-133 a run without --release gives the same output for 1 and 4', JSON.stringify([plain1.r.status, plain1.r.stdout, plain1.files]), JSON.stringify([plain4.r.status, plain4.r.stdout, plain4.files]));
    eq('UI-WEB-132 a run without --release renders the 4 samples and the 3 stories of the components of the elements, once each, and never reads the parameters of the other story', 'max 1 calls 7 workers 1', (plain1.log || []).join('|'));

    // the failed run names the first of the serial order (UI-LAY-10): the sample of the second state fails late, that of the third first
    const sampleFail = { UI_FAKE_FAIL: JSON.stringify({ 'sample DS-BTN hover.html': 120, 'sample DS-CARD default.html': 5 }) };
    const s1 = compareRun(WEB_SHOTS, root, '1', 'sfail1', sampleFail);
    const s4 = compareRun(WEB_SHOTS, root, '4', 'sfail4', sampleFail);
    eq('UI-LAY-10 a failed sample is a failed run: exit 1, nothing on standard output', JSON.stringify([1, '']), JSON.stringify([s1.r.status, s1.r.stdout]));
    eq('UI-LAY-10 the failed run names the sample of the first state of the serial order', 'ui-web-screenshots: the call sample DS-BTN hover.html failed\n', s1.r.stderr);
    eq('UI-LAY-10 UI-LAY-9 with 4 workers, where the third state failed first, the message and the exit code are the same', JSON.stringify([s1.r.status, s1.r.stdout, s1.r.stderr]), JSON.stringify([s4.r.status, s4.r.stdout, s4.r.stderr]));
    const storyFail = { UI_FAKE_FAIL: JSON.stringify({ 'story btn--hover': 100, 'sample DS-LONE default.html': 5 }) };
    const t1 = compareRun(WEB_SHOTS, root, '1', 'tfail1', storyFail);
    const t4 = compareRun(WEB_SHOTS, root, '4', 'tfail4', storyFail);
    eq('UI-LAY-10 the failed run names the story the serial run reached first', 'ui-web-screenshots: the call story btn--hover failed\n', t1.r.stderr);
    eq('UI-LAY-10 UI-LAY-9 with 4 workers the failed story is the same one though another story failed first', JSON.stringify([t1.r.status, t1.r.stdout, t1.r.stderr]), JSON.stringify([t4.r.status, t4.r.stdout, t4.r.stderr]));
    const paramsFail = { UI_FAKE_FAIL: JSON.stringify({ 'params misc--ghost': 5 }) };
    const p1 = compareRun(WEB_SHOTS, root, '1', 'pfail1', paramsFail, ['--release']);
    const p4 = compareRun(WEB_SHOTS, root, '4', 'pfail4', paramsFail, ['--release']);
    // This renderer has no one-call read of the parameters (a preview without it, UI-WEB-293): the lookup opens every story, after the one line that says so.
    eq('UI-WEB-132 UI-LAY-10 UI-WEB-293 a parameter lookup of a release run that fails is the same failed run for 1 and 4 workers', JSON.stringify([1, '', 'ui-web-screenshots: slow story lookup, every story is opened: the renderer has no one-call read of the story parameters\nui-web-screenshots: the call params misc--ghost failed\n']), JSON.stringify([p4.r.status, p4.r.stdout, p4.r.stderr]));
    eq('UI-LAY-9 the same for the serial run', JSON.stringify([p1.r.status, p1.r.stdout, p1.r.stderr]), JSON.stringify([p4.r.status, p4.r.stdout, p4.r.stderr]));

    // UI-LAY-11: a bad value is exit 2 naming the variable, before the renderer exists and with nothing written
    for (const bad of BAD) {
      const b = compareRun(WEB_SHOTS, root, bad, `bad${BAD.indexOf(bad)}`);
      eq(`UI-LAY-11 UI-WEB-132 UI_RENDER_WORKERS=${JSON.stringify(bad)} is exit 2`, 2, b.r.status);
      eq(`UI-LAY-11 UI_RENDER_WORKERS=${JSON.stringify(bad)}: the one message names the variable and the value`, `ui-web-screenshots: ${message(bad)}\n`, b.r.stderr);
      check(`UI-LAY-11 UI_RENDER_WORKERS=${JSON.stringify(bad)}: no renderer was created and nothing was written`, b.r.stdout === '' && b.log === null && b.files === '[]', `${b.log} ${b.files}`);
    }
    // a script that opens no browser does not read it: select
    const sel = run(WEB_SHOTS, ['--root', root, 'select', '--full'], { env: Object.assign({}, process.env, { UI_RENDER_WORKERS: 'many' }) });
    eq('UI-LAY-11 select opens no browser and does not read UI_RENDER_WORKERS', 0, sel.status);
  }

  // ---- UI-RN-72: the same engine for the React Native layer -------------------------------------------------------------------
  {
    const root = rnfx.project({ layer: false });
    rnfx.storybook(root);
    put(root, 'elements.txt', 'DS-BTN\nDS-CARD\nDS-LONE\n');
    const rn = { UI_FAKE_ATTRIBUTE: 'testID' };
    const one = compareRun(RN_SHOTS, root, '1', 'one', rn);
    eq('UI-RN-72 the serial run of ui-rn-screenshots: the findings in byte order, exit 1', JSON.stringify([1, 'MISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default\n']), JSON.stringify([one.r.status, one.r.stdout]));
    eq('UI-RN-72 UI-LAY-10 with 1 the renderer has one call in flight at a time', 'max 1 calls 8 workers 1', (one.log || []).join('|'));
    const four = compareRun(RN_SHOTS, root, '4', 'four', rn);
    eq('UI-RN-72 UI-LAY-9 the findings, the lines on both streams and the exit code are the serial ones with 4 workers', JSON.stringify([one.r.status, one.r.stdout, one.r.stderr]), JSON.stringify([four.r.status, four.r.stdout, four.r.stderr]));
    eq('UI-RN-72 UI-LAY-9 the files written are the serial ones with 4 workers', one.files, four.files);
    eq('UI-RN-72 UI-LAY-10 with 4 the renderer gets 4 workers and has 4 calls in flight, each story rendered once', 'max 4 calls 8 workers 4', (four.log || []).join('|'));
    const dflt = compareRun(RN_SHOTS, root, null, 'dflt', rn);
    eq('UI-RN-72 UI-LAY-8 the default is 4 workers', 'max 4 calls 8 workers 4', (dflt.log || []).join('|'));
    const fail = compareRun(RN_SHOTS, root, '4', 'fail', Object.assign({ UI_FAKE_FAIL: JSON.stringify({ 'sample DS-BTN hover.sample.tsx': 120, 'sample DS-CARD default.sample.tsx': 5 }) }, rn));
    const failSerial = compareRun(RN_SHOTS, root, '1', 'failserial', Object.assign({ UI_FAKE_FAIL: JSON.stringify({ 'sample DS-BTN hover.sample.tsx': 120, 'sample DS-CARD default.sample.tsx': 5 }) }, rn));
    eq('UI-RN-72 UI-LAY-10 a failed run names the first failing sample of the serial order for 4 workers as for 1', 'ui-rn-screenshots: the call sample DS-BTN hover.sample.tsx failed\n', fail.r.stderr);
    eq('UI-RN-72 UI-LAY-9 and the exit code is the same', JSON.stringify([failSerial.r.status, failSerial.r.stderr]), JSON.stringify([fail.r.status, fail.r.stderr]));
    for (const bad of ['0', '9', 'x']) {
      const b = compareRun(RN_SHOTS, root, bad, `bad${bad}`, rn);
      eq(`UI-RN-72 UI-LAY-11 UI_RENDER_WORKERS=${JSON.stringify(bad)} is exit 2 naming the variable, nothing written`, JSON.stringify([2, `ui-rn-screenshots: ${message(bad)}\n`, null, '[]']), JSON.stringify([b.r.status, b.r.stderr, b.log, b.files]));
    }
  }

  // ---- UI-WA-53, UI-WA-54, UI-RNA-55: the accessibility scan, against a stub driver --------------------------------------------
  const result = (spec) => ({
    violations: (spec.axe || []).map(([rule, target]) => ({ rule, target })),
    raw: { violations: (spec.axe || []).map(([rule]) => ({ id: rule })), incomplete: [] },
    keyboard: { unreachable: spec.unreachable || [], notVisible: [], trap: null, cutOff: spec.cutOff === undefined ? null : spec.cutOff, focusEscaped: null, escapeNotClosed: null, dialogMissing: false, empty: false },
  });
  // A driver that answers out of order, keeps count of the calls in flight and of the worker of each story, and fails the calls named in `fail`.
  function stubDriver(root, stories, screens, fail, record) {
    return async (options) => {
      record.workers = options.workers;
      let live = 0;
      const openOn = new Map();
      const pause2 = (id) => pause(5 + ((id.length * 7) % 5) * 12);
      const enter = () => { live++; record.max = Math.max(record.max || 0, live); };
      return {
        async openStory(id, worker) {
          enter();
          try {
            if (openOn.has(worker)) record.clash = (record.clash || []).concat(worker);
            openOn.set(worker, id);
            record.workersSeen = (record.workersSeen || new Set()).add(worker);
            await pause2(id);
            if (fail[`open ${id}`] !== undefined) { await pause(fail[`open ${id}`]); throw new BrowserError(`the story ${id} failed to render`); }
            const data = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static', `${id}.story.json`), 'utf8'));
            // A story that is no state of the run is not checked, so its worker is free again.
            if (!['DS-BTN', 'DS-CARD'].includes(data.ds)) openOn.delete(worker);
            return { ds: data.ds, state: data.state };
          } finally { live--; }
        },
        async checkStory(ds, worker) {
          enter();
          try {
            const id = openOn.get(worker);
            if (id === undefined) record.unpaired = true;
            await pause2(id || ds);
            openOn.delete(worker);
            return stories[id] === null || stories[id] === undefined ? null : result(stories[id]);
          } finally { live--; }
        },
        async checkScreen(baseUrl, screen) {
          enter();
          try {
            if (fail[`screen ${screen.id}`] !== undefined) { await pause(fail[`screen ${screen.id}`]); throw new BrowserError(`the screen ${screen.id} cannot be opened`); }
            await pause2(screen.id);
            const s = screens[screen.id];
            return s.failed !== undefined ? { failed: s.failed } : result(s);
          } finally { live--; }
        },
        takeBlocked() { return [{ url: 'https://example.invalid/x.png', where: 'startup' }]; },
        async close() { record.closed = true; },
      };
    };
  }
  const scan = async (gate, fx, appVar, n, extra) => {
    const root = fx.project();
    fx.storybook(root);
    put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
    const cfg = path.join(root, fx === webfx ? '.claude/ui-web.json' : '.claude/ui-react-native.json');
    put(root, path.relative(root, cfg), { viewport: '640x480', screens: [{ id: 'main', path: '/' }, { id: 'side', path: '/side', states: [{ name: 'open' }, { name: 'closed' }] }] });
    const stories = { 'btn--default': { axe: [['image-alt', 'img']], cutOff: 3 }, 'btn--hover': {}, 'card--default': { unreachable: ['a#x'] } };
    const screens = { main: {}, 'side/open': { axe: [['button-name', 'button']] }, 'side/closed': { failed: 'status 500' } };
    const record = {};
    const saved = process.env[appVar];
    process.env[appVar] = 'http://127.0.0.1:1';
    try {
      const out = await gate.runScan({ root, elements: path.join(root, 'elements.txt'), out: path.join(root, 'out'), storybook: 'storybook-static', routes: undefined, release: false, workers: n }, stubDriver(root, stories, screens, (extra && extra.fail) || {}, record));
      return { out, record, files: digest(path.join(root, 'out')) };
    } catch (e) {
      return { error: e, record };
    } finally {
      if (saved === undefined) delete process.env[appVar]; else process.env[appVar] = saved;
    }
  };
  for (const [label, gate, fx, appVar, name, fact] of [
    ['web', require(WEB_A11Y), webfx, 'UI_WEB_APP_URL', 'ui-web-a11y', 'UI-WA-53 UI-WA-54'],
    ['React Native', require(RN_A11Y), rnfx, 'UI_RN_APP_URL', 'ui-rn-a11y', 'UI-RNA-55 UI-WA-53'],
  ]) {
    const one = await scan(gate, fx, appVar, 1);
    check(`${fact} the serial scan of the ${label} layer has findings from the stories and the screens`, one.out && one.out.lines.length > 0, one.error && one.error.message);
    eq(`${fact} UI-LAY-10 the serial scan has one call in flight at a time, on worker 0`, 'max 1 workers [0]', `max ${one.record.max} workers ${JSON.stringify([...one.record.workersSeen])}`);
    eq(`${fact} the states counted are the 3 stories, 3 screen states (the failed one counted too)`, 6, one.out.count);
    for (const n of [2, 4, 8]) {
      const many = await scan(gate, fx, appVar, n);
      eq(`${fact} UI-LAY-9 the findings and the number of states of the ${label} scan are the serial ones with ${n} workers, the calls answering out of order`, JSON.stringify(one.out), JSON.stringify(many.out));
      eq(`${fact} UI-WA-54 the rendered text of the scan (the lines and the OK count) is the serial one with ${n} workers`, JSON.stringify(gate.renderScan(one.out)), JSON.stringify(gate.renderScan(many.out)));
      eq(`${fact} UI-WA-54 the files of the artifact, the raw results, the blocked requests and the cut-off file, are the serial ones with ${n} workers`, one.files, many.files);
      eq(`${fact} UI-LAY-8 UI-LAY-10 with ${n} workers the driver is made for ${n} and never has more than ${Math.min(n, 7)} calls in flight`, `workers ${n} max ${Math.min(n, 7)}`, `workers ${many.record.workers} max ${many.record.max}`);
      eq(`${fact} UI-LAY-10 a story is opened and checked on the page of one worker, one story at a time on it, and the worker numbers are below ${n}`, JSON.stringify([undefined, undefined, true]), JSON.stringify([many.record.clash, many.record.unpaired, [...many.record.workersSeen].every((w) => w >= 0 && w < n)]));
      check(`${fact} the driver is closed after the scan`, many.record.closed === true);
    }
    check(`${fact} the artifact is the one of UI-WA-26, UI-WA-24: the cut-off file and the blocked file are written`, one.files.includes('walk-cut-off.txt') && one.files.includes('blocked-requests.txt'), one.files);
    // the first failure of the serial order: a story (index 1) fails late, a screen (index 4) first
    const fail = { fail: { 'open btn--hover': 80, 'screen side/open': 2 } };
    const f1 = await scan(gate, fx, appVar, 1, fail);
    const f4 = await scan(gate, fx, appVar, 4, fail);
    eq(`${fact} UI-LAY-10 a failed run names the first failing story or screen of the serial order`, 'the story btn--hover failed to render', f1.error && f1.error.message);
    eq(`${fact} UI-LAY-10 UI-LAY-9 with 4 workers, where a screen failed first, the failure is the same one`, f1.error && f1.error.message, f4.error && f4.error.message);
    check(`${fact} a failed run still closes the driver`, f1.record.closed === true && f4.record.closed === true);
    const screenFail = { fail: { 'screen side/open': 40 } };
    const g4 = await scan(gate, fx, appVar, 4, screenFail);
    eq(`${fact} UI-WA-27 UI-LAY-10 a screen state that fails to open fails the run with the state named, whatever the count`, 'the screen side/open cannot be opened', g4.error && g4.error.message);
    // UI-LAY-11: the command reads the variable where a browser opens and exits 2 naming it
    const root = fx.project();
    // a run that opens nothing (the skipped line of select, no screen: UI-WA-44) never reads it
    put(root, 'none.txt', `${name.replace('a11y', 'screenshots')}: skipped (no affected element)\n`);
    const nothing = run(fx === webfx ? WEB_A11Y : RN_A11Y, ['scan', '--elements', path.join(root, 'none.txt'), '--out', path.join(root, 'o-none'), '--root', root], { env: Object.assign({}, process.env, { UI_RENDER_WORKERS: 'many' }) });
    eq(`${fact} UI-LAY-11 UI-WA-44 a scan that opens no browser does not read UI_RENDER_WORKERS`, JSON.stringify([0, `${name}: OK (0 states)\n`]), JSON.stringify([nothing.status, nothing.stdout]));
    fx.storybook(root);
    put(root, 'elements.txt', 'DS-BTN\n');
    for (const bad of ['0', '9', 'many']) {
      const b = run(fx === webfx ? WEB_A11Y : RN_A11Y, ['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o'), '--root', root], { env: Object.assign({}, process.env, { UI_RENDER_WORKERS: bad }) });
      eq(`${fact} UI-LAY-11 UI_RENDER_WORKERS=${JSON.stringify(bad)} is exit 2 naming the variable, before a browser starts and with nothing written`, JSON.stringify([2, '', `${name}: ${message(bad)}\n`, false]), JSON.stringify([b.status, b.stdout, b.stderr, fs.existsSync(path.join(root, 'o'))]));
    }
  }
  const core = fs.readFileSync(path.join(TOOLING, 'ui-a11y-core.cjs'), 'utf8');
  const reads = core.match(/readWorkerCount\(process\.env/g) || [];
  const selfTest = core.slice(core.indexOf('async function cmdSelfTest'), core.indexOf('// Arguments'));
  check('UI-WA-54 self-test stays serial: the variable is read once, by scan, and the self-test code never reads it or makes a driver for more than one worker', reads.length === 1 && !/readWorkerCount|workers/.test(selfTest), `${reads.length}`);

  // ---- UI-WEB-671 to UI-WEB-673: the list of render jobs ------------------------------------------------------------------
  require('./ui-render-list-cases.cjs');

  finish('the worker count of the browser work: UI_RENDER_WORKERS is 4 unset, 1 to 8 legal and anything else a usage error naming it before a browser; the pool keeps at most N items in flight, one per worker, returns the results by index and names the first failure of the serial order; the screenshot compare of the web and the React Native layer and the accessibility scan of both give the serial findings, files and exit code for 2, 4 and 8 workers with the calls answering out of order; the screenshot compare takes its renders from one list, holds no more pictures than it needs, and with random delays and failures gives the result of the run with 1 worker');
})();
