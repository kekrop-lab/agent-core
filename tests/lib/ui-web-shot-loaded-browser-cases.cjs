// tests/lib/ui-web-shot-loaded-browser-cases.cjs — the cases of tests/ui-web-shot-loaded-browser.test.sh (facts UI-WEB-633, UI-WEB-644):
// the REAL renderer of stack/ui-web with a REAL Chromium. What a page loaded is read from the browser, not from the walk of the key: every
// file it loaded must be held by the key of that render. Then the real renderer behind the caching one: a kept picture is the rendered one,
// and no browser starts for it.
//
// CI-only: it needs Playwright and its Chromium. Without them it prints a SKIP line and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1
// (set by the job tests-playwright), where their absence is a failure.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const tooling = (name) => require(path.join(REPO, 'stack', 'ui-web', 'tooling', name));
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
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
      process.stderr.write('FAIL [UI-WEB-644 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-shot-loaded cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    reached();
    return;
  }
  const renderer = tooling('ui-web-renderer.cjs');
  const { createKeyer } = tooling('ui-web-shot-key.cjs');
  const { wrap } = tooling('ui-web-shot-cache.cjs');

  const root = tmp('ui-shot-loaded');
  const image = (n) => png.encodeRgba(8, 8, Buffer.from(Array.from({ length: 64 }, () => [n, 255 - n, 0, 255]).flat()));
  const dir = 'src/ui/base/g/box/design';
  put(root, '.storybook/main.js', "export default { stories: ['../src/**/*.stories.@(ts|tsx)'], framework: '@storybook/react-vite' };\n");
  put(root, 'package.json', { devDependencies: { '@storybook/react-vite': '1' } });
  put(root, `${dir}/box.css`, "@import './imported.css';\n.bg { width: 8px; height: 8px; background: url(bg.png) }\n.mask { width: 8px; height: 8px; background: red; mask-image: url('mask.svg') }\n");
  put(root, `${dir}/imported.css`, '@font-face { font-family: own; src: url(own.woff2) }\n.text { font-family: own }\n.more { width: 8px; height: 8px; background: url("deep/more.png") }\n');
  for (const [name, n] of [['bg.png', 10], ['deep/more.png', 20], ['img.png', 30], ['set.png', 40], ['inline.png', 50], ['used.png', 60], ['framed.png', 70], ['unused.png', 80]]) {
    fs.mkdirSync(path.dirname(path.join(root, dir, name)), { recursive: true });
    fs.writeFileSync(path.join(root, dir, name), image(n));
  }
  put(root, `${dir}/mask.svg`, '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>');
  put(root, `${dir}/sprite.svg`, '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="a" viewBox="0 0 8 8"><rect width="8" height="8"/></symbol></svg>');
  put(root, `${dir}/own.woff2`, 'no font, but asked for');
  put(root, `${dir}/frame.html`, '<!doctype html><img src="framed.png">');
  const page = [
    '<!doctype html><link rel="stylesheet" href="../box.css"><link rel="stylesheet" href="../gone.inline.css">',
    '<div data-ds="DS-BOX@1"><div class="bg"></div><div class="mask"></div><div class="more"></div><span class="text">text</span>',
    '<img src="../img.png"><img srcset="../set.png 1x"><div style="width:8px;height:8px;background:url(../inline.png)"></div>',
    '<svg width="8" height="8"><use href="../sprite.svg#a"/></svg><svg width="8" height="8"><image href="../used.png" width="8" height="8"/></svg>',
    '<iframe src="../frame.html" width="40" height="40"></iframe></div>\n',
  ].join('');
  put(root, `${dir}/samples/default.html`, page);
  const remote = `${dir}/samples/remote.html`;
  put(root, remote, '<!doctype html><div data-ds="DS-BOX@1" style="width:8px;height:8px"><img src="https://example.invalid/x.png"></div>\n');
  cp.execFileSync('git', ['-C', root, 'init', '-q']);
  cp.execFileSync('git', ['-C', root, '-c', 'core.autocrlf=false', 'add', '-A']);

  const real = fs.realpathSync(root);
  const relOf = (file) => path.relative(real, fs.realpathSync(path.dirname(file))).split(path.sep).join('/') + `/${path.basename(file)}`;
  const file = path.join(root, dir, 'samples', 'default.html');
  const keyer = createKeyer({ root, env: {}, versions: {} });
  const keyed = keyer.sample(`${dir}/samples/default.html`, { id: 'DS-BOX' });
  eq('UI-WEB-633 the sample page widens nothing, its missing stylesheet included', null, keyed.whole);

  const r = await renderer.create({ viewport: { width: 320, height: 240 }, storybookDir: root });
  let rendered;
  try {
    const report = {};
    rendered = await r.sample(file, 'DS-BOX', { report });
    check('UI-WEB-644 the sample is rendered', Buffer.isBuffer(rendered), String(rendered));
    const loaded = [...new Set((report.files || []).map(relOf))].sort();
    // The reading of the browser: without it the case below would say nothing.
    for (const name of ['samples/default.html', 'box.css', 'imported.css', 'bg.png', 'deep/more.png', 'img.png', 'set.png', 'inline.png', 'used.png', 'frame.html', 'framed.png', 'sprite.svg']) {
      check(`UI-WEB-644 the browser reports that it loaded ${name}`, loaded.includes(`${dir}/${name}`), loaded.join(' '));
    }
    eq('UI-WEB-633 UI-WEB-644 every file the page loaded is in the key of that render', '', loaded.filter((f) => !keyed.holds(f)).join(' '));
    eq('UI-WEB-644 it asked for nothing beyond the file system', '', (report.outside || []).join(' '));
    eq('UI-WEB-644 the settle gave up on nothing', false, report.unsettled);
    const outward = {};
    await r.sample(path.join(root, ...remote.split('/')), 'DS-BOX', { report: outward });
    check('UI-WEB-644 a request beyond the checkout is reported', (outward.outside || []).includes('https://example.invalid/x.png'), JSON.stringify(outward));
    const drift = {};
    await r.sampleSnapshot(file, 320, { report: drift });
    eq('UI-WEB-633 UI-WEB-644 every file the drift reading loaded is in its key', '', (drift.files || []).map(relOf).filter((f) => !keyer.snapshot(`${dir}/samples/default.html`, { width: 320 }).holds(f)).join(' '));
  } finally {
    await r.close();
  }

  // The caching renderer around the real one: the first run renders and keeps, the second takes and starts no browser.
  let started = 0;
  const counting = { create: (o) => { started++; return renderer.create(o); } };
  const run = async (archive) => {
    const store = tmp('ui-shot-loaded-store');
    fs.writeFileSync(path.join(store, 'from.json'), JSON.stringify(archive === null ? { reason: 'none' } : { from: { pipeline: 1, where: 'the merge request' }, archive }));
    const out = tmp('ui-shot-loaded-out');
    const cached = await wrap(counting, { out, store: 'read', storeDir: store }).create({ root, viewport: { width: 320, height: 240 }, storybookDir: root });
    const picture = await cached.sample(file, 'DS-BOX', {});
    await cached.close();
    return { picture, out };
  };
  const first = await run(null);
  const archive = path.join(tmp('ui-shot-loaded-zip'), 'a.zip');
  fs.writeFileSync(archive, storedZip(first.out));
  started = 0;
  const second = await run(archive);
  eq('UI-WEB-643 UI-WEB-644 the render of a clean page is kept: the next run takes the same picture and starts no browser', '0 true', `${started} ${Buffer.isBuffer(second.picture) && second.picture.equals(first.picture)}`);
  finish('ui-web-shot-loaded — every file a real page loaded is in the key of its render, and a kept picture is the rendered one');
}

// The output directory as an artifact archive, entries stored.
function storedZip(out) {
  const locals = [];
  const central = [];
  let offset = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(out, rel), { withFileTypes: true })) {
      const child = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) { walk(child); continue; }
      const data = fs.readFileSync(path.join(out, child));
      const name = Buffer.from(`ui-web-screenshots/${child}`);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
      const head = Buffer.alloc(46);
      head.writeUInt32LE(0x02014b50, 0); head.writeUInt32LE(data.length, 20); head.writeUInt32LE(data.length, 24); head.writeUInt16LE(name.length, 28); head.writeUInt32LE(offset, 42);
      locals.push(local, name, data);
      central.push(head, name);
      offset += 30 + name.length + data.length;
    }
  };
  walk('');
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

main().catch((e) => {
  process.stderr.write(`FAIL [ui-web-shot-loaded]: ${e.stack}\n`);
  process.exit(1);
});
