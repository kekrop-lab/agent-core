// tests/lib/ui-render-list-cases.cjs — the cases of the list of render jobs of the screenshot compare (facts UI-WEB-671 to UI-WEB-673),
// required by tests/lib/ui-render-workers-cases.cjs. No browser: the web `compare` runs through the real command against
// tests/lib/fake-list-renderer.cjs; the run with 1 worker is the serial one the others are compared with. Node core only.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { check, eq, put, run } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'fake-list-renderer.cjs');

// every file below a directory: relative path and sha256, as one string
function digest(dir) {
  const out = [];
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child); else out.push(`${child} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, child))).digest('hex')}`);
    }
  };
  if (fs.existsSync(dir)) visit('');
  return out.sort().join('\n');
}

let runs = 0;
function compare(root, workers, env, args, prepare) {
  const n = runs++;
  const log = path.join(root, `list-${n}.log`);
  const outDir = path.join(root, `list-out-${n}`);
  if (prepare) prepare(outDir);
  const r = run(SCRIPT, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', outDir, '--renderer', FAKE].concat(args || []),
    { env: Object.assign({}, process.env, { UI_LIST_LOG: log, UI_RENDER_WORKERS: String(workers) }, env || {}) });
  const seen = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : null;
  return { result: JSON.stringify([r.status, r.stdout, r.stderr, digest(outDir)]), r, seen, outDir };
}

// The fixture with `count` stories of the component `card`, all of the state `default` of DS-CARD, and `more` stories of `btn`.
function project(count, more) {
  const root = fx.project({ layer: false });
  const stories = { 'card--default': null };
  for (let i = 1; i <= count; i++) stories[`card--s${i}`] = { importPath: './src/card/card.stories.tsx', ds: 'DS-CARD', state: 'default', color: '0,255,0' };
  for (let i = 1; i <= more; i++) stories[`btn--s${i}`] = { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: i % 2 ? 'default' : 'hover', color: i % 2 ? '255,0,0' : '200,0,0' };
  fx.storybook(root, stories);
  return root;
}

// ---- UI-WEB-671: one list of render jobs -----------------------------------------------------------------------------------
{
  const root = project(8, 0);
  put(root, 'elements.txt', 'DS-CARD\n');
  const one = compare(root, 1, { UI_LIST_DELAY: '40' });
  const four = compare(root, 4, { UI_LIST_DELAY: '40' });
  eq('UI-WEB-671 with 4 workers and one component of 8 stories, 4 stories are in flight', 4, four.seen.stories);
  const all = ['sample DS-CARD default.html'].concat([1, 2, 3, 4, 5, 6, 7, 8].map((i) => `story card--s${i}`));
  eq('UI-WEB-671 each story is rendered once', JSON.stringify([...all].sort()), JSON.stringify([...four.seen.calls].sort()));
  eq('UI-WEB-672 with 1 worker the sample comes first, then the stories in their order', JSON.stringify(all), JSON.stringify(one.seen.calls));
  eq('UI-WEB-672 4 workers give the output and the files of 1', one.result, four.result);
}
{
  // the serial order over states, and a state whose sample gives no root renders no story
  const root = project(2, 2);
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\nDS-LONE\n');
  put(root, `${fx.entityDir('card')}/design/samples/default.html`, '<p>no root</p>\n');
  const one = compare(root, 1);
  eq('UI-WEB-672 with 1 worker: each state its sample and then the stories not yet rendered; no story of an element whose sample has no root', [
    'sample DS-BTN default.html', 'story btn--default', 'story btn--hover', 'story btn--other', 'story btn--s1', 'story btn--s2', 'sample DS-BTN hover.html', 'sample DS-CARD default.html', 'sample DS-LONE default.html',
  ].join('|'), one.seen.calls.join('|'));
  eq('UI-WEB-672 the same result with 4 workers', one.result, compare(root, 4).result);
  // UI-WEB-671: a sample of a later state does not wait for the stories of an earlier one
  const busy = compare(root, 4, { UI_LIST_DELAY: '40' });
  eq('UI-WEB-671 the samples of the states are rendered together while no story is known', 4, busy.seen.max);
}

// ---- UI-WEB-672, UI-LAY-9, UI-LAY-10: random delays and failures ------------------------------------------------------------
{
  const root = project(3, 3);
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\nDS-LONE\n');
  fx.adopt(root, compare(root, 1).outDir);
  const cases = [
    ['no failure', {}],
    ['a failed sample', { 'sample DS-BTN hover.html': 5 }],
    ['the first call', { 'sample DS-BTN default.html': 60 }],
    ['the last call', { 'story card--s3': 1 }],
    ['a failed story', { 'story btn--s2': 30 }],
    ['two failures, the earlier one late', { 'story btn--hover': 60, 'sample DS-LONE default.html': 1 }],
    ['two failed stories', { 'story btn--s3': 40, 'story card--s1': 1 }],
  ];
  for (const [label, fail] of cases) {
    const env = { UI_LIST_FAIL: JSON.stringify(fail) };
    const serial = compare(root, 1, env);
    eq(`UI-WEB-672 ${label}: the serial run fails as the case says`, Object.keys(fail).length > 0 ? 1 : 0, serial.r.status);
    for (const [seed, n] of [[1, 2], [2, 3], [3, 4], [4, 8]]) {
      eq(`UI-WEB-672 UI-LAY-10 ${label}: ${n} workers give the output, the files and the exit code of 1`, serial.result, compare(root, n, Object.assign({ UI_LIST_SEED: String(seed) }, env)).result);
    }
  }
}
{
  // UI-LAY-10: after a failure no job of a later place starts
  const root = project(8, 0);
  put(root, 'elements.txt', 'DS-CARD\n');
  const failed = compare(root, 2, { UI_LIST_DELAY: '30', UI_LIST_FAIL: JSON.stringify({ 'story card--s1': 1 }) });
  eq('UI-LAY-10 the jobs in flight finish and no later one starts', 'sample DS-CARD default.html|story card--s1|story card--s2', failed.seen.calls.join('|'));
}

// ---- UI-WEB-672, UI-LAY-10: a judgement that fails on the file system takes its own place ----------------------------------------
{
  const root = project(2, 0);
  put(root, 'src/pane/pane.tsx', '// implements DS-BTN@1\nexport const Pane = 1;\n');
  put(root, 'src/pane/pane.stories.tsx', 'export default {};\n');
  const stories = { 'card--default': null };
  for (let i = 1; i <= 3; i++) stories[`pane--s${i}`] = { importPath: './src/pane/pane.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0' };
  fx.storybook(root, stories);
  put(root, 'elements.txt', 'DS-BTN\nDS-LONE\n');
  // a file where the folder of the story images of a component is needed, and a folder where the proposed baseline is
  const blocked = (component) => (outDir) => put(outDir, `stories/src/${component}`, 'a file');
  const folder = (rel) => (outDir) => fs.mkdirSync(path.join(outDir, ...rel.split('/')), { recursive: true });
  // the code of the file system error: the rest of an uncaught error is the stack of the script
  const code = (c) => {
    const error = /\b(E[A-Z]{3,}): /.exec(c.r.stderr);
    return JSON.stringify([c.r.status, c.r.stdout, error ? error[1] : c.r.stderr, JSON.parse(c.result)[3]]);
  };
  const cases = [
    ['the write of the first component fails and a story of the second one fails', blocked('btn'), { 'story pane--s1': 1 }],
    ['the write of the first component fails late and a later sample fails', blocked('btn'), { 'story btn--default': 60, 'sample DS-BTN hover.html': 1 }],
    ['the write of the second component fails and a story of the first one fails late', blocked('pane'), { 'story btn--hover': 60 }],
    ['the write of a sample fails late and a story fails', folder('DS-BTN/hover.png'), { 'sample DS-BTN default.html': 60, 'story pane--s2': 1 }],
  ];
  for (const [label, prepare, fail] of cases) {
    const env = { UI_LIST_FAIL: JSON.stringify(fail) };
    const serial = compare(root, 1, env, [], prepare);
    for (const n of [2, 4, 8]) eq(`UI-WEB-672 UI-LAY-10 ${label}: ${n} workers name the failure of 1 and leave its files`, code(serial), code(compare(root, n, env, [], prepare)));
  }
  const first = compare(root, 1, { UI_LIST_FAIL: JSON.stringify({ 'story pane--s1': 1 }) }, [], blocked('btn'));
  check('UI-WEB-672 the serial run names the failed write', /\bE[A-Z]{3,}: /.test(first.r.stderr), first.r.stderr);
  eq('UI-LAY-10 with 1 worker no story of the second component starts after the failed write of the first', false, first.seen.calls.includes('story pane--s1'));
}

// ---- UI-WEB-673: the pictures held -------------------------------------------------------------------------------------------
{
  const root = project(40, 40);
  put(root, 'elements.txt', 'DS-BTN\nDS-CARD\nDS-LONE\n');
  const memory = compare(root, 4, { UI_LIST_MEMORY: '1' });
  check('UI-WEB-673 of some 90 pictures no more are held at once than the calls in flight and a judgement need', memory.seen.tracked > 80 && memory.seen.held <= 8, JSON.stringify([memory.seen.tracked, memory.seen.held]));
}
