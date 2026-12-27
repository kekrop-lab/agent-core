// tests/lib/ui-web-shot-cases.cjs — the cases of tests/ui-web-shot.test.sh (facts UI-WEB-17, UI-WEB-20,
// UI-WEB-21, UI-WEB-27, UI-WEB-28, UI-WEB-119, UI-WEB-122): the render command for the Designer's check and the browser driving of
// the screenshot check. No browser: the scripts run in a consumer-shaped tree whose node_modules holds the
// stand-in of tests/lib/fake-playwright.cjs, which records every request made of a browser and runs the
// in-page code against a stub of the document. Node core only.

'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const SHOT = '.claude/stack/ui-web/tooling/ui-web-shot.cjs';
const SHOTS = '.claude/stack/ui-web/tooling/ui-web-screenshots.cjs';

function tree(withPlaywright) {
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  put(root, 'storybook-static/iframe.html', '<!doctype html>');
  if (withPlaywright) {
    put(root, 'node_modules/playwright/package.json', '{"name":"playwright","version":"0.0.0","main":"index.js"}');
    fs.copyFileSync(path.join(__dirname, 'fake-playwright.cjs'), path.join(root, 'node_modules/playwright/index.js'));
  }
  return root;
}
function env(root, extra) {
  return Object.assign({}, process.env, { FAKE_PW_LOG: path.join(root, 'pw.log') }, extra || {});
}
function calls(root) {
  const f = path.join(root, 'pw.log');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
function shot(root, args, e) { return run(path.join(root, SHOT), ['--root', root].concat(args), { env: env(root, e), cwd: root }); }
const sample = (root) => path.join(root, 'src/ui/base/controls/btn/design/samples/default.html');

// ---- UI-WEB-21: usage ------------------------------------------------------------------------------------
{
  const root = tree(true);
  eq('UI-WEB-21 a missing file is a usage error', 2, shot(root, ['--out', 'o']).status);
  eq('UI-WEB-21 a missing --out is a usage error', 2, shot(root, [sample(root)]).status);
  eq('UI-WEB-21 a file that does not exist is a usage error', 2, shot(root, [path.join(root, 'nope.html'), '--out', 'o']).status);
  eq('UI-WEB-21 an unknown option is a usage error', 2, shot(root, [sample(root), '--out', 'o', '--fast']).status);
  eq('UI-WEB-21 two files are a usage error', 2, shot(root, [sample(root), sample(root), '--out', 'o']).status);
  const vp = shot(root, [sample(root), '--out', 'o', '--viewport', '800']);
  eq('UI-WEB-21 a bad --viewport is a usage error', 2, vp.status);
  check('UI-WEB-21 the message names the option', vp.stderr.includes('--viewport'), vp.stderr);
  eq('UI-WEB-21 an option without its value is a usage error', 2, shot(root, [sample(root), '--out']).status);
  eq('UI-WEB-21 no browser was started for any usage error', 0, calls(root).length);
}

// ---- UI-WEB-21, UI-SCB-2: nothing inside the `design/baselines` folder of any entity ------------------------------
{
  const root = tree(true);
  // The folder of an entity of any level is refused, whether or not it exists yet, nested folders included.
  put(root, 'src/features/home/screens/main/design/main.json', { level: 'screen' });
  const refused = [
    'src/ui/base/controls/btn/design/baselines', 'src/ui/base/controls/btn/design/baselines/default',
    'src/ui/base/controls/card/design/baselines', 'src/features/home/screens/main/design/baselines',
  ];
  for (const target of refused) {
    const r = shot(root, [sample(root), '--out', path.join(root, target)]);
    eq(`UI-WEB-21 UI-SCB-2 --out ${target} (inside the baselines of an entity) exits 2`, 2, r.status);
    check(`UI-WEB-21 UI-SCB-2 the message names the baselines folder of the entity (${target})`, r.stderr.includes('baselines folder') && r.stderr.includes('design/baselines'), r.stderr);
    eq(`UI-WEB-21 nothing is written to ${target}`, false, fs.existsSync(path.join(root, target)));
  }
  eq('UI-WEB-21 the browser is not started for it', 0, calls(root).length);
  // Beside the baselines folder, and in the design folder itself, is allowed: only the baselines folder is protected.
  eq('UI-WEB-21 an --out in the design/ folder beside baselines is written', 0, shot(root, [sample(root), '--out', path.join(root, 'src/ui/base/controls/btn/design/proposal')]).status);
  eq('UI-WEB-21 an --out that only starts like the baselines folder is written', 0, shot(root, [sample(root), '--out', path.join(root, 'src/ui/base/controls/btn/design/baselines-new')]).status);
  eq('UI-WEB-21 the browser was started for the two allowed runs', 2, calls(root).filter((c) => c.call === 'launch').length);
  // UI-WEB-122 UI-SCB-1: no key of the web config says where the baselines lie.
  put(root, '.claude/ui-web.json', { baselines: 'shots', viewport: '640x480' });
  const old = shot(root, [sample(root), '--out', path.join(root, 'shots')]);
  eq('UI-WEB-122 the key baselines of the old layout ends the render command with exit 2', 2, old.status);
  check('UI-WEB-122 the message names the key and the migration section', old.stderr.includes('unknown key "baselines"') && old.stderr.includes('Migrating from the old layout'), old.stderr);
  eq('UI-WEB-122 nothing is written to the folder the key named', false, fs.existsSync(path.join(root, 'shots')));
}
// UI-WEB-119 UI-ENT-6: a directory of the old layout under the root is a usage error of the render command too.
{
  const root = tree(true);
  fs.mkdirSync(path.join(root, 'design/palette'), { recursive: true });
  const r = shot(root, [sample(root), '--out', 'o']);
  eq('UI-WEB-119 a directory of the old layout ends the render command with exit 2', 2, r.status);
  check('UI-WEB-119 the message is the one of the discovery', r.stderr.includes('the old UI layout is not supported') && r.stderr.includes('design/palette'), r.stderr);
  eq('UI-WEB-119 the browser is not started for it', 0, calls(root).length);
}

// ---- UI-WEB-21: the browser cannot start -----------------------------------------------------------------------
{
  const missing = tree(false);
  const a = shot(missing, [sample(missing), '--out', 'o']);
  eq('UI-WEB-21 without Playwright the command exits 1', 1, a.status);
  check('UI-WEB-20 UI-WEB-21 the message names the install commands of the README', a.stderr.includes('npx playwright install chromium') && a.stderr.includes('npm install --save-dev playwright@'), a.stderr);
  const broken = tree(true);
  const b = shot(broken, [sample(broken), '--out', 'o'], { FAKE_PW_MODE: 'launch-fails' });
  eq('UI-WEB-21 a browser that cannot start exits 1', 1, b.status);
  check('UI-WEB-21 the message names the cause and the install command', b.stderr.includes('cannot start') && b.stderr.includes('npx playwright install chromium'), b.stderr);
  eq('UI-WEB-21 the message is one line', 1, b.stderr.trim().split('\n').length);
}

// ---- UI-WEB-21, UI-WEB-28: a render -----------------------------------------------------------------------------
{
  const root = tree(true);
  const out = path.join(root, 'shots');
  const r = shot(root, [sample(root), '--out', out]);
  eq('UI-WEB-21 a render exits 0', 0, r.status);
  check('UI-WEB-21 the PNG is written as <dir>/<name>.png', fs.existsSync(path.join(out, 'default.png')));
  const c = calls(root);
  const ctx = c.find((x) => x.call === 'newContext').opts;
  eq('UI-WEB-21 the window has the viewport of the web config', '640x480', `${ctx.viewport.width}x${ctx.viewport.height}`);
  eq('UI-WEB-28 the device scale factor is 1', 1, ctx.deviceScaleFactor);
  eq('UI-WEB-28 the browser is headless', true, c.find((x) => x.call === 'launch').opts.headless);
  const go = c.find((x) => x.call === 'goto');
  check('UI-WEB-21 the file is opened from file://', go.url.startsWith('file:///') && go.url.endsWith('default.html'), go.url);
  const shotCall = c.find((x) => x.call === 'page.screenshot').opts;
  eq('UI-WEB-28 the screenshot is never a full-page capture, which passes through a 1x1 window', undefined, shotCall.fullPage);
  eq('UI-WEB-28 animations are disabled in the screenshot', 'disabled', shotCall.animations);
  eq('UI-WEB-28 the caret is hidden in the screenshot', 'hide', shotCall.caret);
  const css = c.find((x) => x.call === 'addStyleTag').content;
  check('UI-WEB-28 animations and transitions are off and the caret is transparent in the page', /animation:none/.test(css) && /transition:none/.test(css) && /caret-color:transparent/.test(css), css);
  check('UI-WEB-28 the Designer\'s own render keeps the pseudo-locale toggle visible', !css.includes('data-pseudo-skip'), css);
  check('UI-WEB-28 the fonts and images are awaited before the shot', c.findIndex((x) => x.call === 'evaluate') < c.findIndex((x) => x.call === 'page.screenshot'));
  const verdicts = c.find((x) => x.call === 'route.verdicts').verdicts;
  eq('UI-WEB-28 file, local server, data and blob requests go through', 'continue continue continue continue', ['file:///x.html', 'http://127.0.0.1:1/x', 'data:text/plain,x', 'blob:x'].map((u) => verdicts[u]).join(' '));
  eq('UI-WEB-28 any other request is refused: the network never changes a rendering', 'abort abort abort', ['https://example.com/font.woff2', 'http://example.com/x', 'http://127.0.0.10/x'].map((u) => verdicts[u]).join(' '));
  eq('UI-WEB-17 without --pseudo the pseudo-locale is never switched on', false, c.some((x) => x.call === 'pseudo.enable'));
  check('UI-WEB-21 the browser is closed', c.some((x) => x.call === 'browser.close'));
  fs.rmSync(path.join(root, 'pw.log'));
  const v = shot(root, [sample(root), '--out', out, '--viewport', '300x200']);
  eq('UI-WEB-21 --viewport renders at that size (exit)', 0, v.status);
  const vctx = calls(root).find((x) => x.call === 'newContext').opts.viewport;
  eq('UI-WEB-21 --viewport renders at that size', '300x200', `${vctx.width}x${vctx.height}`);
  // UI-WEB-28: a page taller than the window is shot in a window as high as the page (the width unchanged), settled again for it, and the
  // window goes back; a page that fits the window is shot as it is.
  fs.rmSync(path.join(root, 'pw.log'));
  const tallPage = path.join(root, 'tall.json');
  fs.writeFileSync(tallPage, JSON.stringify({ width: 640, height: 2000 }));
  const tall = shot(root, [sample(root), '--out', out], { FAKE_PW_PAGE: tallPage });
  eq('UI-WEB-28 a page taller than the window renders (exit)', 0, tall.status);
  const tc = calls(root);
  const sizes = tc.filter((x) => x.call === 'setViewportSize').map((x) => `${x.size.width}x${x.size.height}`);
  eq('UI-WEB-28 the window is sized to the page height with its width unchanged, then put back', '640x2000 640x480', sizes.join(' '));
  const at = (name, nth) => tc.reduce((found, x, i) => (x.call === name ? found.concat(i) : found), [])[nth];
  const shotAt = at('page.screenshot', 0);
  check('UI-WEB-28 the shot is taken in the tall window, and the window goes back after it', at('setViewportSize', 0) < shotAt && shotAt < at('setViewportSize', 1), JSON.stringify(tc.map((x) => x.call)));
  check('UI-WEB-28 the page is settled again after the resize, before the shot', tc.slice(at('setViewportSize', 0), shotAt).some((x) => x.call === 'addStyleTag') && tc.slice(at('setViewportSize', 0), shotAt).some((x) => x.call === 'evaluate'));
  eq('UI-WEB-28 the shot of a tall page is no full-page capture', undefined, tc.find((x) => x.call === 'page.screenshot').opts.fullPage);
  // A page wider than the window is shot at its full scroll width, the horizontal overflow included, as a full-page capture did.
  fs.rmSync(path.join(root, 'pw.log'));
  fs.writeFileSync(tallPage, JSON.stringify({ width: 1000, height: 480 }));
  shot(root, [sample(root), '--out', out], { FAKE_PW_PAGE: tallPage });
  eq('UI-WEB-28 a page wider than the window is shot at its scroll width, then the window goes back', '1000x480 640x480', calls(root).filter((x) => x.call === 'setViewportSize').map((x) => `${x.size.width}x${x.size.height}`).join(' '));
  fs.rmSync(path.join(root, 'pw.log'));
  shot(root, [sample(root), '--out', out]);
  eq('UI-WEB-28 a page that fits the window is shot without a resize', 0, calls(root).filter((x) => x.call === 'setViewportSize').length);
  fs.rmSync(path.join(root, 'pw.log'));
  const p = shot(root, [sample(root), '--out', out, '--pseudo'], { FAKE_PW_PSEUDO: '1' });
  eq('UI-WEB-17 UI-WEB-21 --pseudo on a page with the toggle script renders (exit)', 0, p.status);
  eq('UI-WEB-17 --pseudo switches the pseudo-locale on before the shot', true, (() => { const l = calls(root).map((x) => x.call); return l.indexOf('pseudo.enable') > 0 && l.indexOf('pseudo.enable') < l.indexOf('page.screenshot'); })());
  const n = shot(root, [sample(root), '--out', out, '--pseudo']);
  eq('UI-WEB-17 --pseudo on a page without the script is a usage error', 2, n.status);
  check('UI-WEB-17 the message says what to include', n.stderr.includes('ui-pseudo-locale.js'), n.stderr);
  const slow = shot(root, [sample(root), '--out', out], { FAKE_PW_IMAGES: '[false,true]' });
  eq('UI-WEB-28 an image that is not yet loaded is waited for, not skipped', 0, slow.status);
}

// ---- UI-WEB-27: the captured region; the default renderer on samples and stories -----------------------------------------
{
  const root = tree(true);
  const dom = path.join(root, 'dom.json');
  fs.writeFileSync(dom, JSON.stringify([{ dataDs: 'DS-BTNX', rect: { left: 300, top: 300, width: 5, height: 5 } },
    { dataDs: ' DS-BTN@3 ', rect: { left: 20, top: 30, width: 40, height: 20 } }, { dataDs: 'DS-BTN', rect: { left: 400, top: 400, width: 5, height: 5 } }]));
  const params = path.join(root, 'params.json');
  fs.writeFileSync(params, JSON.stringify({ 'btn--default': { ds: 'DS-BTN', state: 'default' }, 'btn--hover': { ds: 'DS-BTN', state: 'hover' }, 'btn--other': {} }));
  fs.writeFileSync(path.join(root, 'one.txt'), 'DS-BTN\n');
  const args = ['--root', root, 'compare', '--elements', path.join(root, 'one.txt'), '--out', path.join(root, 'result')];
  const r = run(path.join(root, SHOTS), args, { env: env(root, { FAKE_PW_DOM: dom, FAKE_PW_PARAMS: params }), cwd: root });
  eq('UI-WEB-27 the default renderer renders samples and stories (no baseline: exit 1)', 1, r.status);
  check('UI-WEB-27 no story is missing: the parameters were read from the page', r.stdout.trim() === 'MISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover', JSON.stringify({ stdout: r.stdout, stderr: r.stderr }));
  const c = calls(root);
  const shots = c.filter((x) => x.call === 'page.screenshot');
  // UI-WEB-27: the box of the first match (20,30 40x20) grown by 8 on every side: the clip of a sample and of a story alike, and no
  // element shot (that one would crop to the box).
  const GROWN = { x: 12, y: 22, width: 56, height: 36 };
  check('UI-WEB-27 the first element in document order carrying the ID (or ID@version, whitespace ignored) is captured, never DS-BTNX', shots.length >= 3 && shots.every((x) => JSON.stringify(x.opts.clip) === JSON.stringify(GROWN)), shots);
  eq('UI-WEB-27 a web shot is never a crop to the element box', 0, c.filter((x) => x.call === 'element.screenshot').length);
  check('UI-WEB-28 no shot of the comparison is a full-page capture', shots.every((x) => x.opts.fullPage === undefined), shots);
  check('UI-WEB-28 the element screenshot disables animations and hides the caret', shots.every((x) => x.opts.animations === 'disabled' && x.opts.caret === 'hide'));
  const styles = c.filter((x) => x.call === 'addStyleTag');
  check('UI-WEB-28 every page of the comparison hides the pseudo-locale toggle, sample pages and story pages alike', styles.length >= 4 && styles.every((x) => x.content.includes('[data-pseudo-skip]{display:none!important}')), styles);
  const toggleAttr = /var SKIP_ATTR = '([^']+)'/.exec(fs.readFileSync(path.join(fx.repo, 'stack/ui/tooling/ui-pseudo-locale.js'), 'utf8'));
  eq('UI-WEB-28 the hidden attribute is the one the toggle button carries (UI-PSL-3)', 'data-pseudo-skip', toggleAttr && toggleAttr[1]);
  const served = c.filter((x) => x.call === 'served');
  check('UI-WEB-27 a story is opened from the local static server of the built Storybook', served.length >= 1 && served.every((x) => x.status === 200), served);
  check('UI-WEB-27 a story page is awaited until Storybook shows it or reports an error', c.some((x) => x.call === 'waitForSelector' && x.sel === 'body.sb-show-main, body.sb-show-errordisplay'));
  const goto = c.filter((x) => x.call === 'goto' && x.url.startsWith('http://'));
  check('UI-WEB-27 the story URL is iframe.html?id=<id>&viewMode=story', goto.some((x) => /\/iframe\.html\?id=btn--default&viewMode=story$/.test(x.url)), goto);
  check('UI-WEB-27 a story is rendered once however many states ask for it', goto.filter((x) => x.url.includes('btn--default')).length === 1);
  const sampleGoto = c.filter((x) => x.call === 'goto' && x.url.startsWith('file:///'));
  eq('UI-WEB-27 each state sample is opened from file://', 2, sampleGoto.length);
  const bad = run(path.join(root, SHOTS), args, { env: env(root, { FAKE_PW_DOM: dom, FAKE_PW_PARAMS: params, FAKE_PW_STORY_ERROR: '1' }), cwd: root });
  eq('UI-WEB-27 a story that fails to render stops the run (exit)', 1, bad.status);
  check('UI-WEB-27 a story that fails to render stops the run (message)', bad.stderr.includes('failed to render'), bad.stderr);
  fs.writeFileSync(dom, '[]');
  const none = run(path.join(root, SHOTS), args, { env: env(root, { FAKE_PW_DOM: dom, FAKE_PW_PARAMS: params }), cwd: root });
  check('UI-WEB-27 a page without the tagged element is NO-ROOT', none.stdout.trim() === 'NO-ROOT src/ui/base/controls/btn/design/samples/default.html DS-BTN default\nNO-ROOT src/ui/base/controls/btn/design/samples/hover.html DS-BTN hover', JSON.stringify({ stdout: none.stdout, stderr: none.stderr }));
  // UI-WEB-27: the region stops at the page edge. A box 3 px from the left and at the top of a 100x30 page reaches 8 px past it
  // everywhere but there: x and y clamp to 0, the right and the bottom to the page size (not box plus outset on those sides).
  const edgePage = path.join(root, 'page.json');
  const edgeShots = (rect, page) => {
    fs.writeFileSync(dom, JSON.stringify([{ dataDs: 'DS-BTN', rect }]));
    fs.writeFileSync(edgePage, JSON.stringify(page));
    fs.rmSync(path.join(root, 'pw.log'), { force: true });
    run(path.join(root, SHOTS), args, { env: env(root, { FAKE_PW_DOM: dom, FAKE_PW_PARAMS: params, FAKE_PW_PAGE: edgePage }), cwd: root });
    return calls(root).filter((x) => x.call === 'page.screenshot').map((x) => JSON.stringify(x.opts.clip));
  };
  const edge = edgeShots({ left: 3, top: 0, width: 40, height: 20 }, { width: 100, height: 30 });
  check('UI-WEB-27 at the page edge the region is clamped: top left at 0, right and bottom at the page size', edge.length >= 3 && edge.every((x) => x === JSON.stringify({ x: 0, y: 0, width: 51, height: 28 })), edge);
  const wide = edgeShots({ left: 80, top: 10, width: 20, height: 10 }, { width: 100, height: 200 });
  check('UI-WEB-27 a box that ends at the right page edge ends the region there', wide.every((x) => x === JSON.stringify({ x: 72, y: 2, width: 28, height: 26 })), wide);
  const scrolled = edgeShots({ left: 20, top: 30, width: 40, height: 20 }, { width: 640, height: 2000, scrollY: 500 });
  check('UI-WEB-27 the clip is in page coordinates: a scrolled page adds its offset', scrolled.every((x) => x === JSON.stringify({ x: 12, y: 522, width: 56, height: 36 })), scrolled);
  const fraction = edgeShots({ left: 20.4, top: 30.6, width: 40.2, height: 20 }, { width: 640, height: 480 });
  check('UI-WEB-27 a fractional box is rounded outwards to whole pixels', fraction.every((x) => x === JSON.stringify({ x: 12, y: 22, width: 57, height: 37 })), fraction);
  // UI-WEB-28: an element whose clip lies inside the window causes no resize at all; one that reaches past the bottom edge grows the window to
  // the clip's bottom edge and no further (the width stays), settles, shoots and puts the window back.
  const resizes = (rect, page) => { edgeShots(rect, page); return calls(root).filter((x) => x.call === 'setViewportSize').map((x) => `${x.size.width}x${x.size.height}`).filter((v, i, all) => all.indexOf(v) === i).join(' '); };
  eq('UI-WEB-28 a clip inside the window causes no setViewportSize call', '', resizes({ left: 20, top: 30, width: 40, height: 20 }, { width: 640, height: 2000 }));
  eq('UI-WEB-28 a clip past the bottom edge grows the window to the clip bottom only, then puts it back', '640x488 640x480', resizes({ left: 20, top: 460, width: 40, height: 20 }, { width: 640, height: 2000 }));
  const { SHOT_OUTSET_PX } = require(path.join(fx.repo, 'stack/ui-web/tooling/ui-web-renderer.cjs'));
  eq('UI-WEB-27 the outset of the layer is 8 CSS px', 8, SHOT_OUTSET_PX);
  fs.writeFileSync(dom, '[]');
  const launch = run(path.join(root, SHOTS), args, { env: env(root, { FAKE_PW_MODE: 'launch-fails' }), cwd: root });
  eq('UI-WEB-21 compare with a browser that cannot start exits 1', 1, launch.status);
  check('UI-WEB-21 compare names the install command', launch.stderr.includes('npx playwright install chromium'), launch.stderr);
}

// ---- the static server of a built Storybook ----------------------------------------------------------------------------------
const { serveStatic } = require(path.join(fx.repo, 'stack/ui/tooling/ui-browser.cjs'));
const dir = tmp('ui-web-static');
put(dir, 'iframe.html', '<!doctype html>');
put(dir, 'sub/app.js', 'x');
put(path.dirname(dir), `${path.basename(dir)}-secret.txt`, 'secret');
function get(url, p) {
  return new Promise((resolve) => {
    const u = new URL(url);
    http.get({ host: u.hostname, port: u.port, path: p }, (res) => { res.resume(); resolve([res.statusCode, res.headers['content-type']]); });
  });
}
(async () => {
  const server = await serveStatic(dir);
  const html = await get(server.url, '/iframe.html');
  eq('UI-WEB-27 the server serves a file (status)', 200, html[0]);
  eq('UI-WEB-27 the server serves a file (type)', 'text/html; charset=utf-8', html[1]);
  eq('UI-WEB-27 the server serves a nested script', 'text/javascript; charset=utf-8', (await get(server.url, '/sub/app.js'))[1]);
  eq('UI-WEB-27 the server answers 404 for a missing file', 404, (await get(server.url, '/nope.js'))[0]);
  check('UI-WEB-27 the server never leaves the served directory (encoded parent)', (await get(server.url, '/%2e%2e/secret.txt'))[0] >= 403);
  check('UI-WEB-27 the server never leaves the served directory (sibling prefix)', (await get(server.url, `/%2e%2e/${path.basename(dir)}-secret.txt`))[0] >= 403);
  check('UI-WEB-27 the server listens on the local interface only', server.url.startsWith('http://127.0.0.1:'));
  await server.close();
  // The stand-in itself: the pages of a run are used at once, and a call that ends must leave the globals of one still in flight.
  {
    const browser = await require('./fake-playwright.cjs').chromium.launch({});
    const context = await browser.newContext({ viewport: { width: 1, height: 1 } });
    const [first, second] = [await context.newPage(), await context.newPage()];
    const seen = async (wait) => {
      await new Promise((resolve) => setTimeout(resolve, wait));
      return [typeof document, typeof window, typeof requestAnimationFrame].join();
    };
    const short = first.evaluate(seen, 5);
    const long = second.evaluate(seen, 40);
    await short;
    eq('UI-WEB-27 the stand-in keeps the page globals of a call in flight when another call ends', 'object,object,function', await long);
    eq('UI-WEB-27 the stand-in removes the page globals after the last call', 'undefined,undefined,undefined', [typeof document, typeof window, typeof requestAnimationFrame].join());
  }
  finish('the render command refuses an --out inside the design/baselines folder of any entity and a baselines key or an old-layout directory, names the install command when the browser cannot start, renders the full page at the configured viewport with device scale 1, animations off, the caret hidden and the network refused, switches the pseudo-locale on only for --pseudo, and the screenshot check captures the first tagged element of samples and of stories served from a local server');
})();
