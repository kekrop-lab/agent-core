// tests/lib/ui-web-renderer-browser-cases.cjs — the cases of tests/ui-web-renderer-browser.test.sh (facts UI-WEB-27, UI-WEB-65): the REAL
// renderer of stack/ui-web (tooling/ui-web-renderer.cjs, through the shared browser driver of stack/ui) run with a REAL
// Chromium on a synthetic static page that stands for a built Storybook. Storybook marks the body `sb-show-main` when a story
// STARTS to mount; the fixture adds the root element of a story 1.5 s after that, or never.
//
// CI-only: it needs Playwright and its Chromium (the job tests-playwright installs them). Without them it prints a SKIP line
// and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by that job for its browser tests), where their absence is a failure.
// Node core only apart from Playwright.

'use strict';

const path = require('path');
const http = require('http');
const { check, eq, tmp, put, finish, reached } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const png = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const { BrowserError } = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const renderer = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));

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
      process.stderr.write('FAIL [UI-WEB-27 the CI job has Playwright and its browser]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-renderer cases need Playwright and its Chromium (CI-only: the tests-playwright job)\n');
    // A skip is a deliberate end without the summary: lift the guard.
    reached();
    return;
  }

  // UI-WEB-28: the late root carries an image from a server that answers after 0.8 s (the root appears at 1.5 s, the image arrives at
  // about 2.3 s). A capture taken before the image has loaded would show no green.
  const GREEN = png.encodeRgba(8, 8, Buffer.from(Array.from({ length: 64 }, () => [0, 255, 0, 255]).flat()));
  const slow = http.createServer((req, res) => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(GREEN); }, 800));
  await new Promise((resolve) => slow.listen(0, '127.0.0.1', resolve));
  // UI-WEB-295, UI-WEB-296: the pages of the extent cases. The root is a 100x30 box at (20, 20); what each page adds is a descendant (or
  // a sibling, for a portal) of the stated kind. The same markup is a story of the synthetic Storybook and a sample file.
  const ROOT_OPEN = '<div data-ds="DS-BTN@1" style="position:absolute;left:20px;top:20px;width:100px;height:30px;background:#ccc">';
  const fixedOv = '<div style="position:fixed;left:20px;top:50px;width:200px;height:60px;background:#00f"></div>';
  const abs = (css) => `<div style="position:absolute;${css};background:#00f"></div>`;
  const OV = {
    // The Oracle of #1275: a child 200x60 below the root (top: 100%), so the extent is (20, 20)-(220, 110).
    'ov--overhang': ROOT_OPEN + abs('top:100%;left:0;width:200px;height:60px') + '</div>',
    // A child wholly inside the box of the root: the extent is the box, the shot is the one of a root with no child.
    'ov--inside': ROOT_OPEN + abs('top:5px;left:10px;width:20px;height:10px') + '</div>',
    'ov--plain': ROOT_OPEN + '</div>',
    // Counted descendants only: a helper parked off-screen on the left, one beyond the viewport on the right and below.
    'ov--parked-left': ROOT_OPEN + abs('top:0;left:-9999px;width:10px;height:10px') + '</div>',
    'ov--parked-right': ROOT_OPEN + abs('top:0;left:9999px;width:10px;height:10px') + abs('top:9999px;left:0;width:10px;height:10px') + '</div>',
    // Not rendered visible: each one would overhang the root by 60 px if it counted.
    'ov--visibility-hidden': ROOT_OPEN + abs('top:100%;left:0;width:200px;height:60px;visibility:hidden') + '</div>',
    'ov--opacity-zero': ROOT_OPEN + abs('top:100%;left:0;width:200px;height:60px;opacity:0') + '</div>',
    'ov--display-none': ROOT_OPEN + abs('top:100%;left:0;width:200px;height:60px;display:none') + '</div>',
    // A visible child of an invisible parent is invisible, too.
    'ov--under-opacity-zero': ROOT_OPEN + '<div style="opacity:0">' + abs('top:100%;left:0;width:200px;height:60px') + '</div></div>',
    // A box with no area does not count, even with a border-less position outside the root.
    'ov--zero-area': ROOT_OPEN + abs('top:100%;left:0;width:0;height:60px') + abs('top:100%;left:0;width:200px;height:0') + '</div>',
    // A child that reaches past the viewport (400 px wide) is clipped to it: the extent ends at x = 400.
    'ov--past-viewport': ROOT_OPEN + abs('top:0;left:0;width:700px;height:10px') + '</div>',
    // UI-WEB-299: a container with overflow hidden; its child is 20x10 at 100 px in a 50 px container inside the root
    // (wholly clipped, though it lies in the viewport and outside the root) or 300x10 (clipped to the container: the extent ends at x = 180).
    'ov--clipped-whole': ROOT_OPEN + '<div style="position:absolute;left:0;top:0;width:50px;height:20px;overflow:hidden">' + abs('top:0;left:100px;width:20px;height:10px') + '</div></div>',
    'ov--clipped-part': ROOT_OPEN + '<div style="position:absolute;left:60px;top:0;width:100px;height:20px;overflow:hidden">' + abs('top:0;left:0;width:300px;height:10px') + '</div></div>',
    // UI-WEB-300: an absolute overlay whose containing block is the root (above a static overflow-hidden wrapper) escapes the wrapper.
    'ov--escapes-static-clip': ROOT_OPEN + '<div style="width:50px;height:20px;overflow:hidden">' + abs('top:100%;left:0;width:200px;height:60px') + '</div></div>',
    // A fixed overlay in a clipping root has the viewport as its containing block: the root does not clip it (its box is at (20, 50)-(220, 110)).
    'ov--fixed-in-root-clip': '<div data-ds="DS-BTN@1" style="position:absolute;left:20px;top:20px;width:100px;height:30px;background:#ccc;overflow:hidden"><div style="position:fixed;left:20px;top:50px;width:200px;height:60px;background:#00f"></div></div>',
    // A transform on the clipping ancestor makes it the containing block of the fixed overlay: now it clips it.
    'ov--fixed-under-transform-clip': '<div data-ds="DS-BTN@1" style="position:absolute;left:20px;top:20px;width:100px;height:30px;background:#ccc;overflow:hidden;transform:translateX(0)"><div style="position:fixed;left:0;top:30px;width:200px;height:60px;background:#00f"></div></div>',
    // The root itself clips: the child that overhangs it is clipped away to its padding box.
    'ov--root-clips': '<div data-ds="DS-BTN@1" style="position:absolute;left:20px;top:20px;width:100px;height:30px;background:#ccc;overflow:hidden">' + abs('top:100%;left:0;width:200px;height:60px') + '</div>',
    // A visible child of a hidden parent counts: visibility is the computed value of the child itself.
    'ov--visible-in-hidden': ROOT_OPEN + '<div style="position:absolute;top:100%;left:0;width:10px;height:10px;visibility:hidden">' + abs('top:0;left:0;width:200px;height:60px;visibility:visible') + '</div></div>',
    // UI-WEB-301: a static wrapper (50x20, overflow hidden) with one trigger; the overlay is fixed at (20, 50) or absolute below the wrapper.
    // `contain: size` is no trigger, so the fixed overlay escapes the wrapper (the shot is 216x106); every real trigger makes the wrapper its containing block, so it clips the overlay away (116x46).
    'ov--contain-size': ROOT_OPEN + '<div style="width:50px;height:20px;overflow:hidden;contain:size">' + fixedOv + '</div></div>',
    'ov--contain-paint': ROOT_OPEN + '<div style="width:50px;height:20px;overflow:hidden;contain:paint">' + fixedOv + '</div></div>',
    'ov--will-change-transform': ROOT_OPEN + '<div style="width:50px;height:20px;overflow:hidden;will-change:opacity, transform">' + fixedOv + '</div></div>',
    'ov--backdrop-filter': ROOT_OPEN + '<div style="width:50px;height:20px;overflow:hidden;backdrop-filter:blur(1px)">' + fixedOv + '</div></div>',
    'ov--perspective-abs': ROOT_OPEN + '<div style="width:50px;height:20px;overflow:hidden;perspective:100px">' + abs('top:100%;left:0;width:200px;height:60px') + '</div></div>',
    // An overlay that is no descendant of the root (a portal into the body): found by no extent.
    'ov--portal': ROOT_OPEN + '</div>' + abs('left:20px;top:60px;width:100px;height:80px'),
  };
  const root = tmp('ui-web-renderer');
  const sb = path.join(root, 'storybook-static');
  put(sb, 'iframe.html', `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; }
.box { position: absolute; left: 20px; top: 40px; width: 40px; height: 20px; background: rgb(0, 255, 0); }
/* A focus ring drawn outside the box: 3 px wide, 2 px off it, so it spans 2..5 px outside (within the 8 px outset). */
.ring { outline: 3px solid rgb(255, 0, 0); outline-offset: 2px; }
.corner { left: 0; top: 0; }
.far { left: 160px; top: 80px; }
</style></head><body>
<div id="storybook-root"></div>
<script>
var OV = ${JSON.stringify(OV)};
var id = new URLSearchParams(location.search).get('id');
var body = document.body;
function params() { body.setAttribute('data-ui-web-ds', 'DS-BTN'); body.setAttribute('data-ui-web-state', 'default'); }
function box(extra) { var d = document.createElement('div'); d.className = 'box' + (extra ? ' ' + extra : ''); d.setAttribute('data-ds', 'DS-BTN@1'); body.appendChild(d); }
if (OV[id] !== undefined) { params(); body.insertAdjacentHTML('beforeend', OV[id]); body.className = 'sb-show-main'; }
else if (id === 'btn--now') { params(); box(); body.className = 'sb-show-main'; }
else if (id === 'btn--ring') { params(); box('ring'); body.className = 'sb-show-main'; }
else if (id === 'btn--corner') { params(); box('corner'); body.className = 'sb-show-main'; }
else if (id === 'btn--far') { params(); box('far'); body.className = 'sb-show-main'; }
else if (id === 'btn--late') { params(); body.className = 'sb-show-main'; setTimeout(box, 1500); }
else if (id === 'btn--late-image') { params(); body.className = 'sb-show-main'; setTimeout(function () { var d = document.createElement('div'); d.setAttribute('data-ds', 'DS-BTN@1'); d.style.display = 'inline-block'; d.style.verticalAlign = 'top'; var i = new Image(); i.width = 8; i.height = 8; i.style.display = 'block'; i.src = 'http://127.0.0.1:${slow.address().port}/slow.png'; d.appendChild(i); body.appendChild(d); }, 1500); }
else if (id === 'btn--never') { params(); body.className = 'sb-show-main'; }
else if (id === 'scr--home') { body.setAttribute('data-ui-web-screen', 'src/app/home'); body.setAttribute('data-ui-web-state', 'empty'); body.className = 'sb-show-main'; }
else if (id === 'scr--both') { params(); body.setAttribute('data-ui-web-screen', 'src/app/home'); body.className = 'sb-show-main'; }
// Asynchronous render: Storybook shows the marker first, the decorator that sets the parameters runs 400 ms later (UI-BRD-48).
else if (id === 'race--late-params') { body.className = 'sb-show-main'; setTimeout(function () { params(); document.getElementById('storybook-root').appendChild(document.createElement('div')); }, 400); }
else if (id === 'plain--story') { body.className = 'sb-show-main'; }
else { body.className = 'sb-show-errordisplay'; }
// A story that is shown has content in the story container, as in Storybook; the one that renders asynchronously mounts its own.
if (body.className === 'sb-show-main' && id !== 'race--late-params') document.getElementById('storybook-root').appendChild(document.createElement('div'));
</script></body></html>
`);

  const r = await renderer.create({ viewport: { width: 200, height: 100 }, storybookDir: sb });
  const dims = (buf) => { const d = png.decode(buf); return `${d.width}x${d.height}`; };
  try {
    const now = await r.story('btn--now');
    eq('UI-WEB-27 a story whose root is there at once is captured', 'DS-BTN default 56x36', `${now.ds} ${now.state} ${now.png === null ? null : dims(now.png)}`);

    // UI-WEB-27: the focus ring outside the box is in the shot, whole; the size is the box plus twice the outset; at the page edge the
    // region stops there. The pixel is read in the shot, whose (8, 8) is the box corner.
    const px = (buf, x, y) => { const d = png.decode(buf); const ch = d.colorType === 6 ? 4 : 3; return d.rows[y] === undefined ? 'outside' : Array.from(d.rows[y].subarray(x * ch, x * ch + 3)).join(','); };
    const ring = await r.story('btn--ring');
    eq('UI-WEB-27 a story with an outline focus ring outside its box is the box plus 8 px on every side', '56x36', dims(ring.png));
    eq('UI-WEB-27 the ring is in the shot on the left of the box (3..5 px outside it), the gap and the box inside it as they are', '255,0,0 255,255,255 0,255,0',
      `${px(ring.png, 4, 18)} ${px(ring.png, 7, 18)} ${px(ring.png, 10, 18)}`);
    eq('UI-WEB-27 the ring is whole on the right and below (the far corner of the region)', '255,0,0 255,0,0', `${px(ring.png, 50, 18)} ${px(ring.png, 30, 32)}`);
    put(root, 'sample.html', `<!doctype html><html><head><meta charset="utf-8"><style>body { margin: 0; }
.box { position: absolute; left: 20px; top: 40px; width: 40px; height: 20px; background: rgb(0, 255, 0); outline: 3px solid rgb(255, 0, 0); outline-offset: 2px; }
</style></head><body><div class="box" data-ds="DS-BTN@1"></div></body></html>`);
    const sampleRing = await r.sample(path.join(root, 'sample.html'), 'DS-BTN');
    eq('UI-WEB-27 a sample has the same region as a story: 56x36 with the ring in it', '56x36 255,0,0', `${dims(sampleRing)} ${px(sampleRing, 4, 18)}`);
    const corner = await r.story('btn--corner');
    eq('UI-WEB-27 a box at the top left corner of the page: the region stops at the page edge, 48x28 (not 56x36)', '48x28 0,255,0', `${dims(corner.png)} ${px(corner.png, 0, 0)}`);
    const far = await r.story('btn--far');
    eq('UI-WEB-27 a box at the bottom right corner of the page: the region stops at the page edge, 48x28', '48x28 0,255,0', `${dims(far.png)} ${px(far.png, 8, 8)}`);

    // UI-WEB-295, UI-WEB-296: the extent of the root and the manual outset, in a window of 400x300 so the viewport does not cut the pages.
    const wide = await renderer.create({ viewport: { width: 400, height: 300 }, storybookDir: sb, shotOutsetOf: (ds, state) => (ds === 'DS-BTN' && state === 'default' ? asked : { top: 0, right: 0, bottom: 0, left: 0 }) });
    let asked = { top: 0, right: 0, bottom: 0, left: 0 };
    try {
      const shot = async (name) => {
        const file = path.join(root, `${name}.html`);
        put(root, `${name}.html`, `<!doctype html><html><head><meta charset="utf-8"><style>body { margin: 0; }</style></head><body>${OV[name]}</body></html>`);
        return { story: (await wide.story(name)).png, sample: await wide.sample(file, 'DS-BTN') };
      };
      const both = async (label, name, expected) => {
        const s = await shot(name);
        eq(`${label}: the story is ${expected}`, expected, dims(s.story));
        eq(`${label}: the sample is the same size as the story`, expected, dims(s.sample));
        return s;
      };
      // The Oracle: the root alone is 116x46 (100x30 and 8 px each side); with the child it is 216x106, the child whole.
      const over = await both('UI-WEB-295 a child 200x60 below a 100x30 root widens the shot to the extent plus 8 px on every side', 'ov--overhang', '216x106');
      eq('UI-WEB-295 the corner of the overhanging child is in the shot, whole (blue at its last pixel)', '0,0,255', px(over.story, 215 - 8, 105 - 8));
      eq('UI-WEB-295 the root is where it was in the region: its corner is grey 8 px in', '204,204,204', px(over.story, 8, 8));
      await both('UI-WEB-295 a root with no child is its box plus 8 px on every side', 'ov--plain', '116x46');
      const inside = await shot('ov--inside');
      eq('UI-WEB-295 a child inside the box of the root changes no size: the shot is 116x46 as for a root with no child', '116x46 116x46', `${dims(inside.story)} ${dims(inside.sample)}`);
      await both('UI-WEB-295 a helper parked off-screen on the left never widens the shot', 'ov--parked-left', '116x46');
      await both('UI-WEB-295 a helper beyond the viewport on the right or below never widens the shot', 'ov--parked-right', '116x46');
      await both('UI-WEB-295 a child with visibility hidden does not count', 'ov--visibility-hidden', '116x46');
      await both('UI-WEB-295 a child with opacity 0 does not count', 'ov--opacity-zero', '116x46');
      await both('UI-WEB-295 a child with display none does not count', 'ov--display-none', '116x46');
      await both('UI-WEB-295 a visible child of a parent with opacity 0 does not count', 'ov--under-opacity-zero', '116x46');
      await both('UI-WEB-295 a child with no area does not count', 'ov--zero-area', '116x46');
      // The child is 700 px wide from x = 20 and the viewport 400: clipped to the viewport the extent ends at 400, the region at 408 (the
      // page itself is 720 wide, so the page edge is not what stops it).
      await both('UI-WEB-295 a child that reaches past the viewport is clipped to it before the union', 'ov--past-viewport', '396x46');

      await both('UI-WEB-300 an absolute overlay whose containing block lies above a static overflow hidden wrapper escapes it', 'ov--escapes-static-clip', '216x106');
      await both('UI-WEB-300 a fixed overlay inside a clipping root is not clipped by it', 'ov--fixed-in-root-clip', '216x106');
      await both('UI-WEB-300 a fixed overlay under a transform ancestor with overflow hidden is clipped by it', 'ov--fixed-under-transform-clip', '116x46');
      await both('UI-WEB-300 a child wholly clipped by an overflow hidden ancestor does not widen the shot', 'ov--clipped-whole', '116x46');
      await both('UI-WEB-300 a child partly clipped by an overflow hidden ancestor widens the shot to the clip only (180 px, not 320)', 'ov--clipped-part', '176x46');
      await both('UI-WEB-300 a root that clips (overflow hidden) hides its overhanging child from the extent', 'ov--root-clips', '116x46');
      await both('UI-WEB-301 contain size does not establish a containing block: a fixed overlay escapes the clipping wrapper', 'ov--contain-size', '216x106');
      await both('UI-WEB-301 contain paint establishes a containing block: the wrapper clips the fixed overlay', 'ov--contain-paint', '116x46');
      await both('UI-WEB-301 will-change naming transform establishes a containing block: the wrapper clips the fixed overlay', 'ov--will-change-transform', '116x46');
      await both('UI-WEB-301 backdrop-filter establishes a containing block: the wrapper clips the fixed overlay', 'ov--backdrop-filter', '116x46');
      await both('UI-WEB-301 perspective establishes a containing block for an absolute overlay under a static clipping wrapper', 'ov--perspective-abs', '116x46');
      await both('UI-WEB-299 a visible child of a visibility hidden parent counts', 'ov--visible-in-hidden', '216x106');

      // UI-WEB-296: the portal is no descendant, so it is not in the extent; its manual outset is added to the region, per side.
      await both('UI-WEB-296 an overlay outside the root is not found by the extent: 116x46 with no shotOutset', 'ov--portal', '116x46');
      asked = { top: 0, right: 0, bottom: 100, left: 0 };
      const portal = await shot('ov--portal');
      portal.sample = await wide.sample(path.join(root, 'ov--portal.html'), 'DS-BTN', { shotOutset: asked });
      eq('UI-WEB-296 a bottom shotOutset of 100 puts the whole portal in the story: 116x146', '116x146', dims(portal.story));
      eq('UI-WEB-296 and in the sample', '116x146', dims(portal.sample));
      eq('UI-WEB-296 the portal is in the shot (blue 16 px below the root, 12 px in from its left edge)', '0,0,255', px(portal.story, 8 + 5, 8 + 30 + 10 + 5));
      asked = { top: 5, right: 6, bottom: 7, left: 3 };
      const sides = await wide.sample(path.join(root, 'ov--portal.html'), 'DS-BTN', { shotOutset: asked });
      eq('UI-WEB-296 each side of shotOutset is added to its own side: 125x58 (100+16+3+6, 30+16+5+7)', '125x58', dims(sides));
      eq('UI-WEB-296 a story takes the shotOutset that the engine gives for its ds and state', '125x58', dims((await wide.story('ov--portal')).png));
      asked = { top: 100, right: 0, bottom: 0, left: 100 };
      eq('UI-WEB-296 the region stays clamped to the page: the top and left outsets stop at the page edge (12 px each)', '128x58', dims((await wide.story('ov--portal')).png));
    } finally {
      await wide.close();
    }

    const late = await r.story('btn--late');
    eq('UI-WEB-27 UI-WEB-65 a root that appears 1.5 s after sb-show-main is waited for and captured, not NO-ROOT', 'DS-BTN default 56x36', `${late.ds} ${late.state} ${late.png === null ? null : dims(late.png)}`);

    const lateImage = await r.story('btn--late-image');
    eq('UI-WEB-28 the image of a late root is awaited before the capture: it is green, not blank', '16x16 0,255,0', lateImage.png === null ? null : `${dims(lateImage.png)} ${Array.from(png.decode(lateImage.png).rows[0].subarray(0, 3)).join(',')}`);

    const startedAt = Date.now();
    const never = await r.story('btn--never');
    const waited = Date.now() - startedAt;
    eq('UI-WEB-27 UI-WEB-65 a story that never renders its root has no image (NO-ROOT), never a pass', 'DS-BTN default null', `${never.ds} ${never.state} ${never.png}`);
    check('UI-WEB-65 the wait for the root is bounded at about 10 s, not the 60 s story timeout', waited >= 9000 && waited < 30000, String(waited));

    let error = null;
    try { await r.story('btn--broken'); } catch (e) { error = e; }
    check('UI-WEB-27 a story that failed to render is a BrowserError naming it, with no wait for a root', error instanceof BrowserError && error.message.includes('btn--broken'), error && error.message);

    // UI-WEB-127: story() carries the screen of a screen story, for the UNDECLARED-STATE check, and no image
    const scrStory = await r.story('scr--home');
    eq('UI-WEB-127 story() of a screen story is its screen and state, no ds and no image', 'null src/app/home empty null', `${scrStory.ds} ${scrStory.screen} ${scrStory.state} ${scrStory.png}`);
    const bothStory = await r.story('scr--both');
    eq('UI-WEB-127 story() of a story with both ds and screen is an element story and ignores its screen', 'DS-BTN null default', `${bothStory.ds} ${bothStory.screen} ${bothStory.state}`);
    // UI-WEB-123, UI-BRD-24, UI-BRD-34: storyParams reads the three attributes, and waits for no root
    const pr = async (id) => JSON.stringify(await r.storyParams(id));
    eq('UI-WEB-123 UI-BRD-24 storyParams of an element story is its ds and state, and no screen', '{"ds":"DS-BTN","screen":null,"state":"default"}', await pr('btn--now'));
    eq('UI-WEB-123 UI-BRD-24 storyParams of a screen story is its screen and state, and no ds', '{"ds":null,"screen":"src/app/home","state":"empty"}', await pr('scr--home'));
    eq('UI-WEB-123 UI-BRD-24 storyParams of a story with both reports both', '{"ds":"DS-BTN","screen":"src/app/home","state":"default"}', await pr('scr--both'));
    eq('UI-WEB-123 storyParams of a story with no parameter is three nulls', '{"ds":null,"screen":null,"state":null}', await pr('plain--story'));
    const quickStart = Date.now();
    const noRoot = await pr('btn--never');
    check('UI-BRD-34 storyParams of a story whose root never appears answers at once with its parameters, no wait of 10 s for the root', noRoot === '{"ds":"DS-BTN","screen":null,"state":"default"}' && Date.now() - quickStart < 5000, `${noRoot} ${Date.now() - quickStart} ms`);
    // UI-BRD-48: the marker comes before the decorators ran, so the lookup waits for the content of the story container and never reads
    // the parameters of a story that has not rendered yet (the board would show the state as a mockup although its story exists).
    eq('UI-BRD-48 UI-BRD-24 storyParams of a story whose parameters appear after sb-show-main is its parameters, not a story with none', '{"ds":"DS-BTN","screen":null,"state":"default"}', await pr('race--late-params'));
    let broken = null;
    try { await r.storyParams('btn--broken'); } catch (e) { broken = e; }
    check('UI-BRD-34 storyParams of a story that failed to render is a BrowserError naming it', broken instanceof BrowserError && broken.message.includes('btn--broken'), broken && broken.message);
    // The per-story cost of the lookup, for the CI log (UI-BRD-24): the fixture pages carry no font or image, so this is the floor of the
    // per-story navigation. A warm-up first, so the start of the static server is not counted.
    const timed = ['btn--now', 'scr--home', 'scr--both', 'plain--story'];
    await r.storyParams(timed[0]);
    const lookupStart = Date.now();
    for (let n = 0; n < 5; n++) for (const id of timed) await r.storyParams(id);
    process.stdout.write(`TIMING storyParams: ${((Date.now() - lookupStart) / (5 * timed.length)).toFixed(1)} ms per story (${5 * timed.length} lookups)\n`);
  } finally {
    await r.close();
    slow.closeAllConnections();
    await new Promise((resolve) => slow.close(resolve));
  }

  finish('the real screenshot renderer, with a real Chromium on a synthetic static Storybook, reads the story parameters ds, screen and state without waiting for a root, captures a story whose root appears 1.5 s after sb-show-main, reports no image for a story that never renders its root after a wait of about 10 s, and raises a BrowserError for a story that failed to render');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
