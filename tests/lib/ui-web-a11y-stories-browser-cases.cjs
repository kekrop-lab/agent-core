// tests/lib/ui-web-a11y-stories-browser-cases.cjs — the stories of a scan of stack/ui-web (UI-WA-7, UI-WA-8, UI-WEB-27, UI-WEB-28, UI-WEB-65): the OK line, a
// story that fails to render and a root that appears late or never.
// Run by tests/ui-web-a11y-stories-browser.test.sh. The shared helpers are tests/lib/ui-a11y-browser-harness.cjs.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of
// the layer (UI_WEB_A11Y_REQUIRE_BROWSER / UI_RN_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

const { check, eq, tmp, put } = require('./ui-assert.cjs');
const http = require('http');
const GREEN_PNG = require('../../stack/ui/tooling/ui-png.cjs').encodeRgba(8, 8, Buffer.from(Array.from({ length: 64 }, () => [0, 255, 0, 255]).flat()));
const { fs, path, WEB, serveStatic, command, SCREEN_PAGES, storybook, project, browserCases } = require('./ui-a11y-browser-harness.cjs');

const fx = WEB.fx;
const node = command(WEB);

async function cases() {
  const STORIES = {
    'btn--default': { ds: 'DS-BTN', state: 'default', html: '<div data-ds="DS-BTN@1"><button type="button">Go</button><img alt="" src="http://example.invalid/pic.png" width="4" height="4"></div>' },
    'btn--hover': { ds: 'DS-BTN', state: 'hover', html: '<div data-ds="DS-BTN@1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"></div>' },
    'card--default': { ds: 'DS-CARD', state: 'default', html: '<div data-ds="DS-CARD@1"><button type="button" style="outline:none">No focus style</button><span role="button">Pointer only</span></div>' },
  };
  const { root, sb, index } = project(WEB, STORIES);
  const pages = tmp('ui-web-a11y-stories');
  for (const name of ['clean.html', 'radio.html']) put(pages, name, SCREEN_PAGES[name]);
  const server = await serveStatic(pages);
  try {
    // The clean states give the OK line with the number of states.
    put(root, '.claude/ui-web.json', { screens: [{ id: 'clean', path: '/clean.html' }, { id: 'radio', path: '/radio.html' }] });
    put(root, 'btn.txt', 'DS-BTN\n');
    put(sb, 'index.json', { v: 5, entries: { 'btn--default': index.entries['btn--default'] } });
    const ok = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out2')], { UI_WEB_APP_URL: server.url });
    check('UI-WA-7 a state without a story is MISSING-STORY, the rest is checked', ok.status === 1 && ok.stdout.trim() === 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', ok.stdout + ok.stderr);
    put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), {
      states: [{ name: 'default', sample: 'src/ui/base/controls/btn/design/samples/default.html' }],
    }));
    // UI-WEB-578: the button of this story has a name only once its lazy image far below the fold has loaded, so the OK line says it did.
    put(sb, 'lazy.png', GREEN_PNG);
    put(sb, 'iframe.html', storybook(WEB, { 'btn--default': { ds: 'DS-BTN', state: 'default', html: '<div data-ds="DS-BTN@1"><button id="lz" type="button"></button></div><div style="height:20000px"></div><img alt="" loading="lazy" src="lazy.png" width="8" height="8" onload="document.getElementById(\'lz\').textContent=\'Go\'">' } }));
    const clean = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out3')], { UI_WEB_APP_URL: server.url }, 120000);
    check('UI-WEB-578 a story with a lazy image far below the fold is checked, the run is not left hanging', !clean.timedOut, clean.stdout + clean.stderr);
    eq('UI-WA-7 a clean run prints the OK line with one story and two screens (exit)', 0, clean.status);
    eq('UI-WA-7 a clean run prints the OK line with one story and two screens (line)', 'ui-web-a11y: OK (3 states)', clean.stdout.trim());

    // A story that fails to render is a failed run (UI-WA-8): one message on standard error, no OK line.
    put(sb, 'iframe.html', storybook(WEB, {}));
    const broken = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out4')], { UI_WEB_APP_URL: server.url });
    eq('UI-WA-8 a story that fails to render is exit 1', 1, broken.status);
    check('UI-WA-8 one message names the story, no OK line', broken.stderr.trim() === 'ui-web-a11y: the story btn--default failed to render' && !/OK/.test(broken.stdout), broken.stderr + broken.stdout);

    // UI-WEB-65: Storybook marks the body when the story STARTS to mount; the component can appear later. A root that shows up
    // 1.5 s after the class is found (not NO-ROOT), a broken label in it still fails, and a root that never shows up stays NO-ROOT
    // after a bounded wait of about 10 s, never the 60 s story timeout.
    const lateIframe = (html) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
document.body.setAttribute('data-ui-web-ds', 'DS-BTN');
document.body.setAttribute('data-ui-web-state', 'default');
document.body.className = 'sb-show-main';
var html = ${JSON.stringify(html)};
if (html !== null) setTimeout(function () { document.getElementById('storybook-root').innerHTML = html; }, 1500);
</script></body></html>
`;
    put(sb, 'iframe.html', lateIframe('<div data-ds="DS-BTN@1"><button type="button">Go</button></div>'));
    const late = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out6')], { UI_WEB_APP_URL: server.url });
    check('UI-WEB-27 UI-WEB-65 a root that appears 1.5 s after sb-show-main is found: no NO-ROOT, exit 0', late.status === 0 && !/NO-ROOT/.test(late.stdout) && late.stdout.startsWith('ui-web-a11y: OK ('), late.stdout + late.stderr);
    put(sb, 'iframe.html', lateIframe('<div data-ds="DS-BTN@1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"></div>'));
    const lateBroken = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out7')], { UI_WEB_APP_URL: server.url });
    check('UI-WEB-65 a broken label in a late root still fails the gate', lateBroken.status === 1 && lateBroken.stdout.trim().startsWith('AXE src/btn/btn.tsx DS-BTN default image-alt ') && !/NO-ROOT/.test(lateBroken.stdout), lateBroken.stdout + lateBroken.stderr);
    // UI-WEB-28: a late root starts its images only when it is inserted, after the first settle of the page. The image comes from a
    // server that answers after 0.8 s (the root is inserted at 1.5 s, the image arrives at about 2.3 s); when it has loaded, it
    // adds a button without a name to the root. The gate sees that button only if it settled again after the root appeared.
    const slow = http.createServer((req, res) => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(GREEN_PNG); }, 800));
    await new Promise((resolve) => slow.listen(0, '127.0.0.1', resolve));
    try {
      put(sb, 'iframe.html', lateIframe(`<div data-ds="DS-BTN@1"><img alt="" width="8" height="8" src="http://127.0.0.1:${slow.address().port}/slow.png" onload="var b = document.createElement('button'); b.type = 'button'; this.parentNode.appendChild(b);"></div>`));
      const lateImage = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out9')], { UI_WEB_APP_URL: server.url });
      check('UI-WEB-28 the image of a late root is awaited: the button it adds on load is judged', lateImage.status === 1 && lateImage.stdout.split('\n').some((l) => l.startsWith('AXE src/btn/btn.tsx DS-BTN default button-name ')), lateImage.stdout + lateImage.stderr);
    } finally {
      slow.closeAllConnections();
      await new Promise((resolve) => slow.close(resolve));
    }
    put(sb, 'iframe.html', lateIframe(null));
    const startedAt = Date.now();
    const never = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out8')], { UI_WEB_APP_URL: server.url });
    const waited = Date.now() - startedAt;
    check('UI-WEB-27 UI-WEB-65 a story that never renders its root is NO-ROOT, never a pass', never.status === 1 && never.stdout.trim().startsWith('NO-ROOT ') && never.stdout.trim().endsWith('/btn/btn.stories.tsx DS-BTN default'), never.stdout + never.stderr);
    check('UI-WEB-65 the wait for the root is bounded at about 10 s, not the 60 s story timeout', waited >= 9000 && waited < 40000, String(waited));

  } finally {
    await server.close();
  }
}

browserCases(WEB, cases, 'a scan of the stories prints its OK line, fails on a story that does not render and waits for a root that appears late');
