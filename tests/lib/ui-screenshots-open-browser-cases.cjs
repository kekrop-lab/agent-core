// tests/lib/ui-screenshots-open-browser-cases.cjs — a story that does not open in time in the screenshot compare, in a real browser
// (facts UI-LAY-15, UI-LAY-16, UI-WEB-685, UI-WEB-686, UI-WEB-688, UI-RN-77), for the web and for React Native: a server holds the
// first answer of one story and every answer of another, and a screen story keeps the main thread of its page busy at one width. The limits
// are short (tests/lib/short-limit-web-renderer.cjs). Run by
// tests/ui-screenshots-open-browser.test.sh.
//
// CI-only: without Playwright and its browser it prints a SKIP line and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER is 1 (set by the CI
// job).

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { eq, put } = require('./ui-assert.cjs');
const { WEB, RN, command, browserCases } = require('./ui-a11y-browser-harness.cjs');

const RENDERER = path.join(__dirname, 'short-limit-web-renderer.cjs');
// Far above what a local page takes; a healthy page that is slower once is opened again, with the same result.
const LIMIT_MS = 10000;

// `<name>-late` is held the first time it is asked for, `<name>-never` every time; the others are answered at once.
function application() {
  const asked = {};
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://127.0.0.1').searchParams.get('id');
    asked[name] = (asked[name] || 0) + 1;
    if (name.endsWith('-never') || (name.endsWith('-late') && asked[name] === 1)) return;
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
    res.end('shown');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    asked,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); }),
  })));
}

// Storybook marks the body once the server says so.
const iframe = (l, app, stories) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
var S = ${JSON.stringify(stories)};
var id = new URLSearchParams(location.search).get('id');
// A main thread that never comes back, at one window width: nothing that waits for it is ever answered.
function spin() { for (;;) {} }
if (window.innerWidth === S[id].busyAt) { if (S[id].busyAfterMs) setTimeout(spin, S[id].busyAfterMs); else spin(); }
if (window.innerWidth !== S[id].busyAt) fetch(${JSON.stringify(app)} + '/marker?id=' + S[id].marker).then(function () {
  document.getElementById('storybook-root').innerHTML = '<div ${l.rootAttr}="' + S[id].ds + '@1" style="width:40px;height:20px;background:#c00"></div>';
  document.body.setAttribute('${l.bodyAttr}-ds', S[id].ds);
  document.body.setAttribute('${l.bodyAttr}-state', S[id].state);
  if (S[id].screen) document.body.setAttribute('${l.bodyAttr}-screen', S[id].screen);
  document.body.className = 'sb-show-main';
});
</script></body></html>
`;

async function compare(l, stories, samples) {
  const app = await application();
  const root = l.fx.project();
  const sb = path.join(root, 'storybook-static');
  const entries = {};
  for (const id of Object.keys(stories)) entries[id] = { type: 'story', id, name: id, title: id, importPath: './src/btn/btn.stories.tsx' };
  for (const [id, s] of Object.entries(samples)) entries[id] = { type: 'story', id, name: s.file, title: 'samples', importPath: './.ui-rn-samples/samples.stories.tsx' };
  put(sb, 'index.json', { v: 5, entries });
  put(sb, 'iframe.html', iframe(l, app.url, Object.assign({}, stories, samples)));
  put(root, 'elements.txt', 'DS-BTN\n');
  const script = path.join(l.fx.repo, 'stack', l.layer, 'tooling', `${l.screenshots}.cjs`);
  const out = path.join(root, 'result');
  try {
    const r = await command({ script })(['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', out, '--renderer', RENDERER], { UI_RENDER_WORKERS: '2', UI_OPEN_LAYER: l.layer, UI_OPEN_LIMIT_MS: String(LIMIT_MS) }, 180000);
    return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim(), asked: app.asked, has: (f) => fs.existsSync(path.join(out, ...f.split('/'))) };
  } finally {
    await app.close();
  }
}

const HOVER = 'src/ui/base/controls/btn/design/samples/hover.sample.tsx';
const DEFAULT = 'src/ui/base/controls/btn/design/samples/default.sample.tsx';
const state = (name, marker) => ({ ds: 'DS-BTN', state: name, marker });

const SCREEN = 'src/app/layouts/main';

// The state stories of one layout (compared as a screen is) in the web compare, at two widths.
async function compareScreens(stories) {
  const app = await application();
  const root = WEB.fx.project();
  const sb = path.join(root, 'storybook-static');
  const importPath = `./${SCREEN}/main.stories.tsx`;
  const entries = {};
  for (const id of Object.keys(stories)) entries[id] = { type: 'story', id, name: id, title: id, importPath };
  put(sb, 'index.json', { v: 5, entries });
  put(sb, 'iframe.html', iframe(WEB, app.url, stories));
  put(root, '.claude/ui-web.json', { viewport: '640x480', screenWidths: [390, 800] });
  for (const s of Object.values(stories)) put(root, `${SCREEN}/design/samples/${s.state}.html`, '<p></p>');
  put(root, `${SCREEN}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: Object.values(stories).map((s) => ({ name: s.state, sample: `${SCREEN}/design/samples/${s.state}.html` })) });
  put(root, 'elements.txt', '');
  put(root, 'screens.txt', `layout ${SCREEN}\n`);
  const script = path.join(WEB.fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
  try {
    const r = await command({ script })(['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--screens', path.join(root, 'screens.txt'), '--out', path.join(root, 'result'), '--renderer', RENDERER], { UI_RENDER_WORKERS: '1', UI_OPEN_LAYER: 'ui-web', UI_OPEN_LIMIT_MS: String(LIMIT_MS) }, 180000);
    return { status: r.status, timedOut: r.timedOut, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
  } finally {
    await app.close();
  }
}

browserCases(WEB, async () => {
  const screen = (name, more) => Object.assign({ screen: SCREEN, state: name, ds: '', marker: `screen-${name}` }, more);
  const busy = await compareScreens({ 'home--a': screen('a', { busyAt: 390 }), 'home--b': screen('b', { busyAt: 390, busyAfterMs: 500 }), 'home--c': screen('c') });
  eq('UI-LAY-15 UI-WEB-685 a screen story whose main thread is busy at one width is given up and the run ends', false, busy.timedOut);
  eq('UI-WEB-686 UI-LAY-16 each busy story is named, every other picture is taken',
    [`MISSING-BASELINE ${SCREEN} a@800`, `MISSING-BASELINE ${SCREEN} b@800`, `MISSING-BASELINE ${SCREEN} c@390`, `MISSING-BASELINE ${SCREEN} c@800`, `STORY-FAILED ${SCREEN}/main.stories.tsx home--a open`, `STORY-FAILED ${SCREEN}/main.stories.tsx home--b open`].join('\n'), busy.stdout);
  eq('UI-LAY-16 the run of the busy stories is red, and without a stack trace', '1|', `${busy.status}|${busy.stderr.split('\n').filter((l) => !l.includes('slow story lookup')).join('\n')}`);

  const web = await compare(Object.assign({}, WEB, { screenshots: 'ui-web-screenshots' }), { 'btn--default': state('default', 'web-late'), 'btn--hover': state('hover', 'web-never') }, {});
  eq('UI-WEB-685 UI-WEB-686 UI-LAY-16 a story that never opens is named, the rest is compared', 'MISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nSTORY-FAILED src/btn/btn.tsx btn--hover open', web.stdout);
  eq('UI-LAY-16 the run is red', 1, web.status);
  eq('UI-WEB-688 the story that answers late takes a second attempt, and no stack trace', 'ui-web-screenshots: story btn--default opened at the second attempt', web.stderr);
  eq('UI-LAY-15 each was opened twice', '2 2', `${web.asked['web-late']} ${web.asked['web-never']}`);
  eq('UI-LAY-16 UI-WEB-687 the picture of the story that opened is taken, none of the other', 'true false', `${web.has('stories/src/btn/btn.tsx/DS-BTN/default.png')} ${web.has('stories/src/btn/btn.tsx/DS-BTN/hover.png')}`);

  const rn = await compare(Object.assign({}, RN, { screenshots: 'ui-rn-screenshots' }), { 'btn--default': state('default', 'rn-ok') },
    { 'sample--btn-default': Object.assign({ file: DEFAULT }, state('default', 'rn-sample-late')), 'sample--btn-hover': Object.assign({ file: HOVER }, state('hover', 'rn-sample-never')) });
  eq('UI-RN-77 a sample story that never opens is named by its file, and its state is not judged', `MISSING-BASELINE DS-BTN default\nSTORY-FAILED ${HOVER} sample--btn-hover open`, rn.stdout);
  eq('UI-RN-77 the run is red', 1, rn.status);
  eq('UI-RN-77 the sample that answers late takes a second attempt', 'ui-rn-screenshots: story sample--btn-default opened at the second attempt', rn.stderr);
  eq('UI-RN-77 each sample was opened twice', '2 2', `${rn.asked['rn-sample-late']} ${rn.asked['rn-sample-never']}`);
}, 'UI-LAY-15, UI-LAY-16, UI-WEB-685, UI-WEB-686, UI-WEB-688, UI-RN-77 in a real browser');
