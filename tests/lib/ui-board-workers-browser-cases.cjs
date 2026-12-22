// tests/lib/ui-board-workers-browser-cases.cjs — the cases of tests/ui-board-workers-browser.test.sh (facts UI-BRD-60, UI-BRD-61, UI-BRD-47,
// UI-LAY-8, UI-LAY-9): the board of the web fixture project built by the REAL command (stack/ui/tooling/ui-board.cjs) with a REAL Chromium
// looking up the stories of a synthetic static Storybook, with 1 and with 4 workers, must be the same tree byte for byte. The stories show
// after times that make the later ones ready first, and 40 of them claim the same state as a story that is slower and earlier in byte order, so
// a lookup that decides "the first story of a state" by the time a story took, not by its id, gives another board. Each count is built
// twice, in a directory of its own, so a difference that has nothing to do with the count (a build that is not repeatable) shows too.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright has them). Without them it prints a SKIP line and exits 0, unless
// UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish, reached } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const FIXED_TIME = '2026-12-02T10:20:30Z';

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// every file below a directory: relative path -> sha256, in byte order, as a list; the first file that differs is named by `firstDifference`
function files(dir) {
  const out = [];
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child);
      else out.push([child, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, child))).digest('hex')]);
    }
  };
  visit('');
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
function firstDifference(a, b) {
  const left = new Map(a);
  const right = new Map(b);
  for (const [name, sha] of [...left, ...right]) if (left.get(name) !== right.get(name)) return name;
  return null;
}

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-BRD-61 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-board workers cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    reached();
    return;
  }

  const root = tmp('ui-board-workers');
  fx.build(root, 'web');
  // The stories: the same table as the stand-in Storybook of tests/lib/ui-board-cases.cjs, and 40 fillers that claim the state default of
  // DS-BUTTON with ids that sort before `button--default` (and after `a-dup--disabled`).
  const stories = {
    'a-dup--disabled': { ds: fx.ENT.button.id, state: 'disabled', delay: 220 },
    'button--default': { ds: fx.ENT.button.id, state: 'default', delay: 10 },
    'button--disabled': { ds: fx.ENT.button.id, state: 'disabled', delay: 10 },
    'field--default': { ds: fx.ENT.field.id, state: 'default', delay: 30 },
    'icon--no-state': { ds: fx.ENT.icon.id, delay: 5 },
    'both--element': { ds: fx.ENT.toggle.id, screen: fx.ENT.settings.dir, state: 'default', delay: 40 },
    'home--default': { screen: fx.ENT.home.dir, state: 'default', delay: 90 },
    'home--no-state': { screen: fx.ENT.home.dir, delay: 15 },
    'layout--compact': { screen: fx.ENT.main.dir, state: 'compact', delay: 60 },
    'plain--story': { delay: 5 },
  };
  for (let k = 0; k < 40; k++) stories[`a-fill--${String(k).padStart(2, '0')}`] = { ds: fx.ENT.button.id, state: 'default', delay: 200 - k * 4 };
  const entries = {};
  Object.keys(stories).reverse().forEach((id, i) => { entries[`e${i}`] = { id, type: 'story', name: id, importPath: `./${id}.stories.ts` }; });
  put(root, 'sb/index.json', { v: 5, entries });
  put(root, 'sb/assets/app.js', Buffer.from([0, 1, 2, 255]));
  put(root, 'sb/iframe.html', `<!doctype html><html><head><meta charset="utf-8"></head><body>
<div id="storybook-root"></div>
<script>
var table = ${JSON.stringify(stories)};
var id = new URLSearchParams(location.search).get('id');
var s = table[id] || {};
// The page of no story is the preview the one call reads (UI-WEB-292): this one has no extract, so the pool lookup under test is the fallback of
// UI-WEB-293, not a wait for a preview that never comes.
if (id === null) window.__STORYBOOK_PREVIEW__ = {};
setTimeout(function () {
  // as the preview decorator of the layer does: the attributes first, then Storybook marks the story shown
  if (s.ds) document.body.setAttribute('data-ui-web-ds', s.ds);
  if (s.screen) document.body.setAttribute('data-ui-web-screen', s.screen);
  if (s.state && (s.ds || s.screen)) document.body.setAttribute('data-ui-web-state', s.state);
  document.getElementById('storybook-root').textContent = id;
  document.body.className = 'sb-show-main';
}, s.delay || 0);
</script></body></html>
`);

  const build = (n, label) => {
    const outDir = path.join(tmp('ui-board-workers-out'), 'board');
    const env = Object.assign({}, process.env);
    delete env.UI_RENDER_WORKERS;
    if (n !== null) env.UI_RENDER_WORKERS = String(n);
    const r = run(BOARD, ['--root', root, 'build', '--storybook', 'sb', '--out', outDir, '--build-time', FIXED_TIME], { cwd: root, env });
    return { label, r, outDir, tree: r.status === 0 ? files(outDir) : null };
  };
  const one = build(1, 'one');
  eq('UI-BRD-60 the real lookup with 1 worker builds the board (exit)', 0, one.r.status);
  const four = build(4, 'four');
  eq('UI-BRD-60 the real lookup with 4 workers builds the board (exit)', 0, four.r.status);
  const four2 = build(4, 'four again');
  const one2 = build(1, 'one again');
  const dflt = build(null, 'default');
  if (one.tree !== null) {
    for (const other of [one2, four, four2, dflt]) {
      eq(`UI-BRD-61 UI-LAY-9 UI-BRD-47 the board of the real lookup is the same tree, byte for byte, as with 1 worker: ${other.label}${other.tree === null ? '' : ''}`, null, other.tree === null ? `build failed: ${other.r.stderr}` : firstDifference(one.tree, other.tree));
      eq(`UI-BRD-61 the lines on both streams of the build ${other.label} are those of the build with 1 worker`, JSON.stringify([one.r.stdout, one.r.stderr]), JSON.stringify([other.r.stdout, other.r.stderr]));
    }
    const button = fs.readFileSync(path.join(four.outDir, 'entities', ...`${fx.ENT.button.dir}.html`.split('/')), 'utf8');
    check('UI-BRD-24 UI-BRD-60 the state default of the button is the story first by id of the fillers that claimed it, not the one that was ready first', button.includes('id=a-fill--00') && !button.includes('id=button--default'), 'the story of the state default');
    check('UI-BRD-24 UI-BRD-60 the state disabled is the story first by id though it was ready last', button.includes('id=a-dup--disabled') && !button.includes('id=button--disabled'), 'the story of the state disabled');
  }
  finish('the board of the web fixture built with the real lookup in a real browser is the same tree byte for byte with 1 worker, with 4 and with the default, each repeated, with the first story of a state decided by its id');
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
