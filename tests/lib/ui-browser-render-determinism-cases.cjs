// tests/lib/ui-browser-render-determinism-cases.cjs — the cases of tests/ui-browser-render-determinism.test.sh (fact UI-WEB-28,
// Task #1106): the real sample capture (ui-web-renderer.cjs through ui-browser.cjs, the default launch) of a segmented control —
// rounded pill segments inside an `overflow:hidden` container with rounded corners and fractional sizes, the focused segment
// showing a ring forced by a class — gives ONE image over RUNS fresh browser launches. Before the launch switches
// `--disable-gpu-rasterization --disable-partial-raster` it gave 2 images (channel delta 2, 6 pixels) in some CI jobs.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line
// and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1, where their absence is a failure. Node core only apart from Playwright.

'use strict';

const path = require('path');
const crypto = require('crypto');
const { eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));

const RUNS = 30;

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

const FIXTURE = `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; background: #fff; font: 13px sans-serif; }
.seg { display: flex; width: 187.5px; height: 31px; margin: 11px 7.5px; border-radius: 15.5px; overflow: hidden; background: #e8eaed; }
.seg button { flex: 1 1 0; margin: 2px; padding: 0; border: 0; border-radius: 13.5px; background: #fff; color: #202124; font: inherit; }
.seg button:nth-child(2) { background: #d2e3fc; }
button:focus { outline: none; }
.seg button.is-focus { outline: 2px solid #1a73e8; outline-offset: -2px; box-shadow: 0 0 0 3px rgba(26, 115, 232, 0.35); }
</style><div class="seg" data-ds="DS-SEG@1"><button type="button">One</button><button type="button" class="is-focus">Two</button><button type="button">Three</button></div>
`;

async function capture(file) {
  // A fresh renderer is a fresh browser launch, with the default launch of ui-browser.cjs.
  const r = await renderer.create({ viewport: { width: 220, height: 60 }, storybookDir: null });
  try { return await r.sample(file, 'DS-SEG'); } finally { await r.close(); }
}

async function main() {
  const playwright = available('playwright');
  let launchable = false;
  if (playwright !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WEB-28 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-browser render determinism cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    reached();
    return;
  }

  const root = tmp('ui-browser-render-determinism');
  put(root, 'seg.html', FIXTURE);
  const hashes = [];
  for (let i = 0; i < RUNS; i++) {
    const buf = await capture(path.join(root, 'seg.html'));
    if (buf === null) throw new Error('the sample has no DS-SEG root');
    hashes.push(crypto.createHash('sha256').update(buf).digest('hex'));
  }
  const distinct = new Set(hashes).size;
  process.stdout.write(`MEASURE default launch: renders=${RUNS} distinct_images=${distinct} first_hash=${hashes[0]}\n`);
  eq(`UI-WEB-28 the default launch renders one image over ${RUNS} fresh launches (rounded edges are not anti-aliased differently)`, 1, distinct);

  finish(`the real sample capture with the default launch gives one image over ${RUNS} fresh browser launches`);
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
