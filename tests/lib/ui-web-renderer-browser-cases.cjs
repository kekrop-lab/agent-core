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
const embed = require(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const fx = require('./ui-web-fixture.cjs');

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
  const root = tmp('ui-web-renderer');
  const sb = path.join(root, 'storybook-static');
  put(sb, 'iframe.html', `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; }
.box { position: absolute; left: 20px; top: 40px; width: 40px; height: 20px; background: rgb(0, 255, 0); }
</style></head><body>
<div id="storybook-root"></div>
<script>
var id = new URLSearchParams(location.search).get('id');
var body = document.body;
function params() { body.setAttribute('data-ui-web-ds', 'DS-BTN'); body.setAttribute('data-ui-web-state', 'default'); }
function box() { var d = document.createElement('div'); d.className = 'box'; d.setAttribute('data-ds', 'DS-BTN@1'); body.appendChild(d); }
if (id === 'btn--now') { params(); box(); body.className = 'sb-show-main'; }
else if (id === 'btn--late') { params(); body.className = 'sb-show-main'; setTimeout(box, 1500); }
else if (id === 'btn--late-image') { params(); body.className = 'sb-show-main'; setTimeout(function () { var d = document.createElement('div'); d.setAttribute('data-ds', 'DS-BTN@1'); d.style.display = 'inline-block'; var i = new Image(); i.width = 8; i.height = 8; i.style.display = 'block'; i.src = 'http://127.0.0.1:${slow.address().port}/slow.png'; d.appendChild(i); body.appendChild(d); }, 1500); }
else if (id === 'btn--form') {
  // A story whose controls hold live state that no attribute shows (UI-WEB-158): properties only, as a user typing would leave them.
  params();
  var f = document.createElement('div'); f.setAttribute('data-ds', 'DS-BTN@1'); f.className = 'f';
  var t = document.createElement('input'); t.type = 'text'; t.value = 'typed'; f.appendChild(t);
  var e = document.createElement('input'); e.type = 'text'; f.appendChild(e);
  var c = document.createElement('input'); c.type = 'checkbox'; c.checked = true; f.appendChild(c);
  var u = document.createElement('input'); u.type = 'checkbox'; u.setAttribute('checked', ''); u.checked = false; f.appendChild(u);
  var a = document.createElement('textarea'); a.value = 'hello'; f.appendChild(a);
  var s = document.createElement('select');
  var o1 = document.createElement('option'); o1.value = 'a'; o1.textContent = 'A'; s.appendChild(o1);
  var o2 = document.createElement('option'); o2.value = 'b'; o2.textContent = 'B'; s.appendChild(o2); o2.selected = true;
  f.appendChild(s);
  body.appendChild(f); body.className = 'sb-show-main';
}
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
    eq('UI-WEB-27 a story whose root is there at once is captured', 'DS-BTN default 40x20', `${now.ds} ${now.state} ${now.png === null ? null : dims(now.png)}`);

    // UI-WEB-150, UI-WEB-158: storyMarkup is what the refresh of the embedded copies reads: the parameters and the serialized root.
    const sm = await r.storyMarkup('btn--now');
    eq('UI-WEB-150 storyMarkup of a story is its parameters and the markup of its root element', 'DS-BTN default <div class="box" data-ds="DS-BTN@1"></div>', `${sm.ds} ${sm.state} ${sm.markup}`);
    const form = await r.storyMarkup('btn--form');
    eq('UI-WEB-158 the live state of the form controls is written as attributes: value, checked, textarea text, selected; an empty input and an unchecked box get none',
      '<div data-ds="DS-BTN@1" class="f"><input type="text" value="typed"><input type="text"><input type="checkbox" checked=""><input type="checkbox"><textarea>hello</textarea><select><option value="a">A</option><option value="b" selected="">B</option></select></div>', form.markup);
    const plainMarkup = await r.storyMarkup('plain--story');
    eq('UI-WEB-150 storyMarkup of a story with no parameter is three nulls', 'null null null', `${plainMarkup.ds} ${plainMarkup.state} ${plainMarkup.markup}`);
    let brokenMarkup = null;
    try { await r.storyMarkup('btn--broken'); } catch (e) { brokenMarkup = e; }
    check('UI-WEB-154 storyMarkup of a story that failed to render is a BrowserError naming it', brokenMarkup instanceof BrowserError && brokenMarkup.message.includes('btn--broken'), brokenMarkup && brokenMarkup.message);

    const late = await r.story('btn--late');
    eq('UI-WEB-27 UI-WEB-65 a root that appears 1.5 s after sb-show-main is waited for and captured, not NO-ROOT', 'DS-BTN default 40x20', `${late.ds} ${late.state} ${late.png === null ? null : dims(late.png)}`);

    const lateImage = await r.story('btn--late-image');
    eq('UI-WEB-28 the image of a late root is awaited before the capture: it is green, not blank', '8x8 0,255,0', lateImage.png === null ? null : `${dims(lateImage.png)} ${Array.from(png.decode(lateImage.png).rows[0].subarray(0, 3)).join(',')}`);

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

    // UI-WEB-161, UI-WEB-166: the check run end to end with the real renderer on the synthetic Storybook: a marked copy that equals the markup of
    // its story is clean, a drifted one is EMBED-DRIFT, and the seconds of the step are printed for the CI log (the figure UI-WEB-166 records).
    const project = fx.project();
    fx.copyDir(sb, path.join(project, 'storybook-static'));
    put(project, 'storybook-static/index.json', { v: 5, entries: { 'btn--now': { type: 'story', id: 'btn--now', name: 'now', title: 'btn', importPath: './src/btn/btn.stories.tsx' } } });
    const SAMPLE = 'src/ui/base/controls/card/design/samples/default.html';
    const sample = (inner) => `<!doctype html><div data-ds="DS-CARD@1">${inner}</div>\n`;
    const runCheck = async () => embed.run(embed.parseArgs(['check', '--root', project, '--storybook', 'storybook-static']));
    put(project, SAMPLE, sample('<div class="box" data-ds="DS-BTN@1" data-ds-state="default"></div>'));
    const checkStart = Date.now();
    const clean = await runCheck();
    const checkMs = Date.now() - checkStart;
    eq('UI-WEB-161 a marked copy that equals the story markup the real browser serialized is clean', '0 ui-web-embed: OK (1 checked, 0 unmarked)', `${clean.code} ${clean.lines.join('|')}`);
    process.stdout.write(`TIMING embed-check: ${(checkMs / 1000).toFixed(2)} s (one copy of one story, the browser start included)\n`);
    put(project, SAMPLE, sample('<div class="box old" data-ds="DS-BTN@1" data-ds-state="default"></div>'));
    const drifted = await runCheck();
    eq('UI-WEB-161 a copy that differs from the real story markup is one EMBED-DRIFT', `1 EMBED-DRIFT ${SAMPLE}:1 DS-BTN default`, `${drifted.code} ${drifted.lines.join('|')}`);
  } finally {
    await r.close();
    slow.closeAllConnections();
    await new Promise((resolve) => slow.close(resolve));
  }

  finish('the real screenshot renderer, with a real Chromium on a synthetic static Storybook, reads the story parameters ds, screen and state without waiting for a root, captures a story whose root appears 1.5 s after sb-show-main, reports no image for a story that never renders its root after a wait of about 10 s, and raises a BrowserError for a story that failed to render');
}

main().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
