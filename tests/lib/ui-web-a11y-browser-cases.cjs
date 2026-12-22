// tests/lib/ui-web-a11y-browser-cases.cjs — the cases of tests/ui-web-a11y-browser.test.sh (facts UI-WA-6, UI-WA-9..13, UI-WA-19,
// UI-WA-20, UI-WA-22): the REAL accessibility gate of stack/ui-web (tooling/ui-web-a11y.cjs) with a REAL Chromium, axe-core and
// @axe-core/playwright, on pages the test serves itself: the self-test, and `scan` over a synthetic static page that stands for a
// built Storybook and over screens (a Tab-trapping dialog that closes on Escape, a radio group, elements the walk must not
// demand, a scrolled page, a missing page, a key press step). No fake of Playwright or of axe is involved. The Storybook
// build itself is not run here.
//
// CI-only: it needs Playwright, its browser and @axe-core/playwright (the job tests-playwright installs them at the versions of
// the README table of the layer). Without them it prints a SKIP line and exits 0, unless UI_WEB_A11Y_REQUIRE_BROWSER=1 (set by
// the CI job), where their absence is a failure. Node core only apart from those packages.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const http = require('http');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const GREEN_PNG = require('../../stack/ui/tooling/ui-png.cjs').encodeRgba(8, 8, Buffer.from(Array.from({ length: 64 }, () => [0, 255, 0, 255]).flat()));
const fx = require('./ui-web-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-a11y.cjs');
const { serveStatic } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));

const { runBlockedCases, checkSettleBound, SETTLE_RUN_LIMIT_MS } = require('./ui-a11y-settle-blocked.cjs');

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// limitMs: kill the run when it has not ended in that time (timedOut: true), so a gate that hangs fails its case instead of the test.
function node(args, env, limitMs) {
  return new Promise((resolve) => {
    const child = cp.spawn(process.execPath, [SCRIPT, ...args], { env: Object.assign({}, process.env, env || {}) });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = limitMs === undefined ? null : setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, limitMs);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => { if (timer !== null) clearTimeout(timer); resolve({ status, stdout, stderr, timedOut }); });
  });
}

const page = (title, body, style) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:24px}button,input{font:inherit;padding:6px 12px}${style || ''}</style></head><body>\n${body}\n</body></html>\n`;

const SCREEN_PAGES = {
  // Tab moves between the two buttons of the dialog for good, until Escape closes the dialog, the last thing on the page: a dialog
  // that closes on Escape is no trap (UI-WA-11).
  'dialog.html': page('Dialog', `<button id="open" type="button">Open</button>
<div id="dlg"><button id="a" type="button">One</button> <button id="b" type="button">Two</button></div>
<script>
var a = document.getElementById('a'), b = document.getElementById('b'), dlg = document.getElementById('dlg');
a.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); b.focus(); } });
b.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); a.focus(); } });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { dlg.hidden = true; document.getElementById('open').focus(); } });
</script>`),
  // One radio group: Tab reaches one radio button, the others count as reached (UI-WA-9).
  'radio.html': page('Radio', `<fieldset><legend>Size</legend>
<label><input type="radio" name="size" value="s"> Small</label>
<label><input type="radio" name="size" value="m"> Medium</label>
<label><input type="radio" name="size" value="l"> Large</label></fieldset>
<p><button type="button">Done</button></p>`),
  // Nothing here is demanded of the walk (UI-WA-9): disabled, aria-disabled elements are skipped by the finding, a negative tabindex,
  // an inert subtree and a hidden element are not interactive.
  'skipped.html': page('Skipped', `<button type="button" disabled>Disabled</button>
<button type="button" tabindex="-1">Not in the tab order</button>
<div inert><button type="button">Inert</button></div>
<button type="button" style="display:none">Hidden</button>
<p><button type="button">Reachable</button></p>`),
  // The first button has no focus style and sits below the fold: the capture region must follow the scrolled element (UI-WA-10).
  'scroll.html': page('Scrolled', `<div style="height:2400px">spacer</div>
<button id="nostyle" type="button">No focus style</button>
<button id="styled" type="button">Styled</button>`, '#nostyle:focus,#nostyle:focus-visible{outline:none}'),
  // More than 200 tab stops: the walk is cut off at its cap, which is no trap and leaves no element unreachable (UI-WA-10, UI-WA-11).
  'long.html': page('Long', '<h1>Long</h1>' + Array.from({ length: 250 }, (_, i) => `<button type="button">Item ${i}</button>`).join('\n')),
  // A request to another host is aborted and recorded, and the page is still checked (UI-WA-24).
  'ext.html': page('External', '<h1>External</h1><script src="http://example.invalid/lib.js"></script><p><button type="button">Save</button></p>'),
  // A labelled field: typing `typed` into it appends a button with no accessible name (the fill step).
  'input.html': page('Input', '<p><label for="f">Name</label> <input id="f" type="text"></p><div id="slot"></div><script>document.getElementById("f").addEventListener("input", function (e) { if (e.target.value === "typed") { var b = document.createElement("button"); b.type = "button"; document.getElementById("slot").appendChild(b); } });</script>'),
  // Adds a button with no accessible name only when localStorage carries what a setup script of another screen wrote.
  'storage.html': page('Storage', '<h1>Storage</h1><script>if (localStorage.getItem("signed")) { var b = document.createElement("button"); b.type = "button"; document.body.appendChild(b); }</script>'),
  'clean.html': page('Clean', '<h1>Clean</h1><p><button type="button">Save</button></p>'),
};

// The settle wait of a screen with no setup (UI-WA-19): a server that answers /api/labels 1.5 s after it is asked and /api/poll at
// once, besides the files of a directory.
const SETTLE_PAGES = {
  // The labels of the button and of the field arrive through a fetch answered 1.5 s after the page asked: until then the button
  // has no name and the field no label.
  'delayed.html': page('Delayed', `<h1>Delayed</h1><p><button id="b" type="button"></button></p><p><label for="n" id="ln"></label> <input id="n" type="text"></p>
<script>fetch('/api/labels').then(function (r) { return r.json(); }).then(function (l) { document.getElementById('b').textContent = l.save; document.getElementById('ln').textContent = l.name; });</script>`),
  // Never settles: a request every 100 ms and a DOM change with every answer, and a button with a name all the while.
  'polling.html': page('Polling', `<h1>Polling</h1><p><button type="button">Save</button></p><p id="tick">0</p>
<script>setInterval(function () { fetch('/api/poll').then(function (r) { return r.text(); }).then(function (t) { document.getElementById('tick').textContent = t + Math.random(); }); }, 100);</script>`),
  // A page that stays busy with its own DOM (a counter changes every 150 ms for 750 ms) and asks for its labels at 700 ms, after the
  // network was idle for a while; the answer comes 1.5 s later. A request that starts while the page is still changing must be waited
  // for, not missed because the network was idle a moment earlier.
  'late.html': page('Late', `<h1>Late</h1><p><button id="b" type="button"></button></p><p id="tick">0</p>
<script>var n = 0; var t = setInterval(function () { document.getElementById('tick').textContent = String(++n); if (n >= 5) clearInterval(t); }, 150);
setTimeout(function () { fetch('/api/labels').then(function (r) { return r.json(); }).then(function (l) { document.getElementById('b').textContent = l.save; }); }, 700);</script>`),
  // Settled, and broken for good: a button with no name.
  'broken.html': page('Broken', '<h1>Broken</h1><p><button type="button"></button></p>'),
};

async function serveSettle(dir) {
  const http = require('http');
  // The first and last /api/poll request of each polling screen, keyed by the "w" query of its page (the Referer): the span is the
  // wait the gate applied, measured where the page is, not in the wall time of the whole run.
  const polls = {};
  // The time of the first request of every page ("get:/x.html") and of every beacon a blocked page sends before it blocks ("beacon:<id>"),
  // for the interval from a blocked screen to the next one (tests/lib/ui-a11y-settle-blocked.cjs).
  const marks = {};
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/labels') {
      setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"save":"Save","name":"Name"}'); }, 1500);
      return;
    }
    if (url.pathname === '/api/beacon') {
      marks[`beacon:${url.searchParams.get('w')}`] = Date.now();
      res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return;
    }
    if (url.pathname === '/api/poll') {
      const w = new URL(req.headers.referer || 'http://127.0.0.1/', 'http://127.0.0.1').searchParams.get('w') || 'unknown';
      const now = Date.now();
      polls[w] = polls[w] ? { first: polls[w].first, last: now } : { first: now, last: now };
      res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('tick'); return;
    }
    if (marks[`get:${url.pathname}`] === undefined) marks[`get:${url.pathname}`] = Date.now();
    fs.readFile(path.join(dir, url.pathname), (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return {
    polls,
    marks,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { server.close(() => done()); if (server.closeAllConnections) server.closeAllConnections(); }),
  };
}

async function main() {
  const playwright = available('playwright');
  const axe = available('@axe-core/playwright');
  let launchable = false;
  if (playwright !== null && axe !== null) {
    try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
  }
  if (!launchable) {
    if (process.env.UI_WEB_A11Y_REQUIRE_BROWSER === '1') {
      process.stderr.write('FAIL [UI-WA-13 the CI job has Playwright, its browser and @axe-core/playwright]: the browser cannot start\n');
      process.exit(1);
    }
    process.stdout.write('SKIP: ui-web-a11y cases need Playwright, its Chromium and @axe-core/playwright (CI-only: the tests-playwright job)\n');
    return;
  }

  // ---- the self-test (UI-WA-12, UI-WA-22)
  const st = await node(['self-test']);
  eq('UI-WA-12 the self-test passes in the CI image (exit)', 0, st.status);
  eq('UI-WA-12 UI-WA-22 UI-WA-34 the self-test prints its OK line and nothing else', 'ui-web-a11y: self-test OK', st.stdout.trim());

  // ---- the stories of a modal element (UI-WA-60..65)
  await require('./ui-a11y-modal-browser.cjs').modalCases(fx.repo, 'data-ds');

  // ---- scan over a synthetic Storybook and screens
  const root = fx.project();
  const sb = path.join(root, 'storybook-static');
  const STORIES = {
    'btn--default': { ds: 'DS-BTN', state: 'default', html: '<div data-ds="DS-BTN@1"><button type="button">Go</button><img alt="" src="http://example.invalid/pic.png" width="4" height="4"></div>' },
    'btn--hover': { ds: 'DS-BTN', state: 'hover', html: '<div data-ds="DS-BTN@1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"></div>' },
    'card--default': { ds: 'DS-CARD', state: 'default', html: '<div data-ds="DS-CARD@1"><button type="button" style="outline:none">No focus style</button><span role="button">Pointer only</span></div>' },
  };
  const index = { v: 5, entries: {} };
  for (const id of Object.keys(STORIES)) index.entries[id] = { type: 'story', id, name: id, title: id, importPath: id.startsWith('btn') ? './src/btn/btn.stories.tsx' : './src/card/card.stories.tsx' };
  put(sb, 'index.json', index);
  const iframe = (stories) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
var S = ${JSON.stringify(stories)};
var s = S[new URLSearchParams(location.search).get('id')];
if (!s) { document.body.className = 'sb-show-errordisplay'; } else {
  document.getElementById('storybook-root').innerHTML = s.html;
  document.body.setAttribute('data-ui-web-ds', s.ds);
  document.body.setAttribute('data-ui-web-state', s.state);
  document.body.className = 'sb-show-main';
}
</script></body></html>
`;
  put(sb, 'iframe.html', iframe(STORIES));
  const pages = tmp('ui-web-a11y-screens');
  for (const [name, html] of Object.entries(SCREEN_PAGES)) put(pages, name, html);
  const shipped = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-fixtures.cjs')).files('data-ds');
  for (const name of ['dialog-modal.html', 'dialog-leak.html']) put(pages, name, shipped[name]);
  const server = await serveStatic(pages);
  try {
    put(root, '.claude/ui-web.json', {
      screens: [
        { id: 'dialog', path: '/dialog.html' },
        { id: 'long', path: '/long.html' },
        { id: 'ext', path: '/ext.html' },
        { id: 'radio', path: '/radio.html' },
        { id: 'skipped', path: '/skipped.html' },
        { id: 'scroll', path: '/scroll.html' },
        { id: 'missing', path: '/nope.html' },
        { id: 'press-ok', path: '/clean.html', steps: [{ press: 'Tab' }] },
        { id: 'press-bad', path: '/clean.html', steps: [{ press: 'NoSuchKey' }] },
        { id: 'clean', path: '/clean.html' },
      ],
    });
    put(root, 'elements.txt', 'DS-BTN\nDS-CARD\n');
    const out = path.join(root, 'out');
    const r = await node(['scan', '--root', root, '--elements', path.join(root, 'elements.txt'), '--out', out], { UI_WEB_APP_URL: server.url.replace('127.0.0.1', 'localhost') });
    eq('UI-WA-7 a scan with findings exits 1', 1, r.status);
    const lines = r.stdout.trim().split('\n');
    eq('UI-WA-7 the lines are sorted in byte order', lines.slice().sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).join('\n'), lines.join('\n'));
    const axeLines = lines.filter((l) => l.startsWith('AXE '));
    eq('UI-WA-6 exactly one axe finding: the image without an alternative, in the root of the hover story', 1, axeLines.length);
    check('UI-WA-6 its fields: component, element, state, rule id, target', axeLines[0].startsWith('AXE src/btn/btn.tsx DS-BTN hover image-alt '), axeLines[0]);
    eq('UI-WA-10 UI-WA-20 the keyboard findings are exactly these, with the targets of the contract', [
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen scroll body > button#nostyle',
      'KEYBOARD-FOCUS-NOT-VISIBLE src/card/card.tsx DS-CARD default div:nth-child(1) > button:nth-child(1)',
      'KEYBOARD-UNREACHABLE src/card/card.tsx DS-CARD default div:nth-child(1) > span:nth-child(2)',
    ].join('\n'), lines.filter((l) => l.startsWith('KEYBOARD-')).join('\n'));
    eq('UI-WA-19 UI-WA-20 a status of 400 or more and a rejected key are SCREEN-FAILED, never a pass', [
      'SCREEN-FAILED - screen missing status 404',
      'SCREEN-FAILED - screen press-bad step 1',
    ].join('\n'), lines.filter((l) => l.startsWith('SCREEN-FAILED ')).join('\n'));
    eq('UI-WA-11 a dialog that closes on Escape is no trap; the radio group, the skipped elements and the clean page give nothing', 0, lines.filter((l) => /screen (?:dialog|radio|skipped|press-ok|clean)\b/.test(l)).length);
    eq('UI-WA-10 UI-WA-11 a screen of 250 tab stops is cut off at the cap: no KEYBOARD-UNREACHABLE for the elements after it, and no trap, since Escape and Tab reach a new element', 0, lines.filter((l) => /screen long\b/.test(l)).length);
    eq('UI-WA-26 the cut-off screen is recorded with the 200 elements reached, and it is the only one', 'screen long 200\n', fs.readFileSync(path.join(out, 'walk-cut-off.txt'), 'utf8'));
    eq('UI-WA-24 a base URL on localhost works (the screens were opened), and the aborted requests of a story and of a screen are recorded with their state', 'http://example.invalid/lib.js screen ext\nhttp://example.invalid/pic.png DS-BTN default\n', fs.readFileSync(path.join(out, 'blocked-requests.txt'), 'utf8'));
    eq('UI-WA-24 a blocked request is no finding: the ext screen is checked and clean', 0, lines.filter((l) => /screen ext\b/.test(l)).length);
    eq('UI-WA-7 no other line', lines.length, axeLines.length + 3 + 2);
    check('UI-WA-6 the raw axe result of a state and of a screen is kept', fs.existsSync(path.join(out, 'axe/src/btn/btn.tsx/DS-BTN/hover.json')) && fs.existsSync(path.join(out, 'axe/screens/clean.json')));
    check('UI-WA-6 incomplete results are in the JSON, not among the findings', Array.isArray(JSON.parse(fs.readFileSync(path.join(out, 'axe/screens/clean.json'), 'utf8')).incomplete));

    // UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-32: named states, a setup script and a fill step, through the real command. The finding lines are checked
    // up to the rule id, since the target of an axe node is the browser's own text.
    put(root, 'e2e/seed.js', "if (arguments[0].screen !== 'seeded' || arguments[0].state !== null || arguments[0].path !== '/clean.html') throw new Error('unexpected argument');\nvar b = document.createElement('button'); b.type = 'button'; document.body.appendChild(b);\n");
    put(root, 'e2e/storage.js', "localStorage.setItem('signed', '1');\nvar b = document.createElement('button'); b.type = 'button'; document.body.appendChild(b);\n");
    put(root, 'e2e/hang.js', "await new Promise(function () {});\n");
    put(root, 'e2e/boom.js', "await Promise.reject(new Error('boom'));\n");
    put(root, '.claude/ui-web.json', {
      screens: [
        { id: 'multi', path: '/clean.html', states: [{ name: 'plain' }, { name: 'typed', path: '/input.html', steps: [{ fill: '#f', value: 'typed' }] }, { name: 'bad-key', steps: [{ press: 'NoSuchKey' }] }] },
        { id: 'seeded', path: '/clean.html', setup: 'e2e/seed.js' },
        { id: 'signed-in', path: '/clean.html', setup: 'e2e/storage.js' },
        { id: 'later', path: '/storage.html' },
        { id: 'later-allowed', path: '/storage.html', allowEmpty: true },
        { id: 'real-modal', path: '/dialog-modal.html', steps: [{ click: '#open' }], dialog: '#dialog' },
        { id: 'real-leak', path: '/dialog-leak.html', states: [{ name: 'open', steps: [{ click: '#open' }], dialog: '#dialog' }] },
        { id: 'dialog-gone', path: '/clean.html', dialog: '#nothing' },
        { id: 'dialog-rejected', path: '/clean.html', dialog: '##' },
        { id: 'hang', path: '/clean.html', setup: 'e2e/hang.js' },
        { id: 'broken-setup', path: '/clean.html', setup: 'e2e/boom.js', states: [{ name: 'one' }] },
      ],
    });
    put(root, 'skip.txt', 'ui-web-screenshots: skipped (no affected element)\n');
    const st = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-states')], { UI_WEB_APP_URL: server.url });
    eq('UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-32 a state, a fill step, a setup script and a failing setup are checked, and the lines name the state (exit)', 1, st.status);
    eq('UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-27 UI-WA-30 UI-WA-32 UI-WA-33 UI-WA-34 UI-WA-36 UI-WA-37 UI-WA-38 the findings are exactly these (no state carries storage to the next, a setup that never settles is a setup failure), the state written as <id>/<state-name>', [
      'AXE - screen multi/typed button-name',
      'AXE - screen seeded button-name',
      'AXE - screen signed-in button-name',
      'DIALOG-FOCUS-ESCAPED - screen real-leak/open body > p:nth-child(4) > button#after',
      'DIALOG-MISSING - screen dialog-gone #nothing',
      'KEYBOARD-EMPTY - screen later',
      'SCREEN-FAILED - screen broken-setup/one setup',
      'SCREEN-FAILED - screen dialog-rejected dialog',
      'SCREEN-FAILED - screen hang setup',
      'SCREEN-FAILED - screen multi/bad-key step 1',
    ].join('\n'), st.stdout.trim().split('\n').map((l) => (l.startsWith('AXE ') ? l.split(' ').slice(0, 5).join(' ') : l)).join('\n'));
    check('UI-WA-27 UI-WA-28 UI-WA-30 UI-WA-31 UI-WA-32 a named state keeps its raw axe result under the screen id', fs.existsSync(path.join(root, 'out-states/axe/screens/multi/plain.json')) && fs.existsSync(path.join(root, 'out-states/axe/screens/seeded.json')));

    // The clean states give the OK line with the number of states.
    put(root, '.claude/ui-web.json', { screens: [{ id: 'clean', path: '/clean.html' }, { id: 'radio', path: '/radio.html' }] });
    put(root, 'btn.txt', 'DS-BTN\n');
    put(sb, 'index.json', { v: 5, entries: { 'btn--default': index.entries['btn--default'] } });
    const ok = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out2')], { UI_WEB_APP_URL: server.url });
    check('UI-WA-7 a state without a story is MISSING-STORY, the rest is checked', ok.status === 1 && ok.stdout.trim() === 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', ok.stdout + ok.stderr);
    put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), {
      states: [{ name: 'default', sample: 'src/ui/base/controls/btn/design/samples/default.html' }],
    }));
    const clean = await node(['scan', '--root', root, '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'out3')], { UI_WEB_APP_URL: server.url });
    eq('UI-WA-7 a clean run prints the OK line with one story and two screens (exit)', 0, clean.status);
    eq('UI-WA-7 a clean run prints the OK line with one story and two screens (line)', 'ui-web-a11y: OK (3 states)', clean.stdout.trim());

    // A story that fails to render is a failed run (UI-WA-8): one message on standard error, no OK line.
    put(sb, 'iframe.html', iframe({}));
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

    // A screen on a base URL that does not answer at all is a failed run, not a finding.
    put(root, 'none.txt', 'ui-web-screenshots: skipped (no affected element)\n');
    const dead = await node(['scan', '--root', root, '--elements', path.join(root, 'none.txt'), '--out', path.join(root, 'out5')], { UI_WEB_APP_URL: 'http://127.0.0.1:1' });
    check('UI-WA-8 an application that does not answer is exit 1 with one message', dead.status === 1 && /cannot be opened/.test(dead.stderr) && !/OK/.test(dead.stdout), dead.stderr);

    // UI-WA-19 UI-WA-20 UI-WA-32: the settle wait of a state with no setup, through the real command. A screen whose labels arrive 1.5 s after the
    // load is scanned once they are there; one that never goes quiet within 10 s is SCREEN-FAILED settle (a named state too) and is
    // not scanned; the same page with a setup is scanned; a label broken for good on a settled page is still an AXE finding.
    const settleDir = tmp('ui-web-a11y-settle');
    for (const [n, html] of Object.entries(SETTLE_PAGES)) put(settleDir, n, html);
    put(root, 'e2e/ready.js', '// the application is ready: the setup is the declared readiness\n');
    put(root, '.claude/ui-web.json', {
      screens: [
        { id: 'delayed', path: '/delayed.html' },
        { id: 'late', path: '/late.html' },
        { id: 'broken', path: '/broken.html' },
        { id: 'polled', path: '/polling.html?w=polled' },
        { id: 'polled-states', path: '/polling.html?w=live', states: [{ name: 'live' }] },
        { id: 'polled-setup', path: '/polling.html?w=setup', setup: 'e2e/ready.js' },
      ],
    });
    const settleServer = await serveSettle(settleDir);
    try {
      const began = Date.now();
      const se = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-settle')], { UI_WEB_APP_URL: settleServer.url }, SETTLE_RUN_LIMIT_MS);
      const took = Date.now() - began;
      eq('UI-WA-19 UI-WA-47 UI-WA-48 a screen that never settles and a broken label are findings (exit)', 1, se.status);
      eq('UI-WA-19 UI-WA-20 UI-WA-32 UI-WA-47 UI-WA-48 the labels that arrive late are waited for, a screen that never settles with no setup is SCREEN-FAILED settle (also for a named state) and is not scanned, the same page with a setup is scanned, a broken label is AXE', [
        'AXE - screen broken button-name',
        'SCREEN-FAILED - screen polled settle',
        'SCREEN-FAILED - screen polled-states/live settle',
      ].join('\n'), se.stdout.trim().split('\n').map((l) => (l.startsWith('AXE ') ? l.split(' ').slice(0, 5).join(' ') : l)).join('\n'));
      check('UI-WA-19 UI-WA-47 UI-WA-48 a screen that did not settle has no raw axe result, one that settled or has a setup has', !fs.existsSync(path.join(root, 'out-settle/axe/screens/polled.json')) && !fs.existsSync(path.join(root, 'out-settle/axe/screens/polled-states/live.json')) && fs.existsSync(path.join(root, 'out-settle/axe/screens/delayed.json')) && fs.existsSync(path.join(root, 'out-settle/axe/screens/late.json')) && fs.existsSync(path.join(root, 'out-settle/axe/screens/polled-setup.json')));
      checkSettleBound(check, se, took, settleServer.polls, ['polled', 'live']);
      // UI-WA-47 UI-WA-48: a page whose main thread is blocked for good (tests/lib/ui-a11y-settle-blocked.cjs).
      await runBlockedCases({ fs, path, check, eq, put, node, root, settleDir, configFile: '.claude/ui-web.json', envName: 'UI_WEB_APP_URL', url: settleServer.url, marks: settleServer.marks });
    } finally {
      await settleServer.close();
    }
    // UI-WA-57, UI-WA-10: a story that paints the focus ring with a class looks the same with and without focus. Without the key it is
    // KEYBOARD-FOCUS-NOT-VISIBLE (what the unfixed gate says with or without it), with the key on that state it is not; the control with
    // no ring in the ordinary state is reported either way.
    const ringRoot = fx.project();
    const ringSb = path.join(ringRoot, 'storybook-static');
    const ringStyle = '<style>button{outline:none}button.ring{outline:3px solid #00f}</style>';
    put(ringSb, 'index.json', { v: 5, entries: { 'btn--default': index.entries['btn--default'], 'btn--hover': index.entries['btn--hover'] } });
    put(ringSb, 'iframe.html', iframe({
      'btn--default': { ds: 'DS-BTN', state: 'default', html: `<div data-ds="DS-BTN@1"><button type="button">Go</button></div>${ringStyle}` },
      'btn--hover': { ds: 'DS-BTN', state: 'hover', html: `<div data-ds="DS-BTN@1"><button class="ring" type="button">Go</button></div>${ringStyle}` },
    }));
    put(ringRoot, 'btn.txt', 'DS-BTN\n');
    const ringScan = async (outName) => (await node(['scan', '--root', ringRoot, '--elements', path.join(ringRoot, 'btn.txt'), '--out', path.join(ringRoot, outName)])).stdout.trim().split('\n');
    const ringLine = (state) => `KEYBOARD-FOCUS-NOT-VISIBLE src/btn/btn.tsx DS-BTN ${state} div:nth-child(1) > button:nth-child(1)`;
    const without = await ringScan('out-ring');
    eq('UI-WA-10 UI-WA-57 without the key the class-painted ring is reported, as is the control with no ring', [ringLine('default'), ringLine('hover')].join('\n'), without.join('\n'));
    const passport = path.join(ringRoot, 'src/ui/base/controls/btn/design/btn.json');
    const ringSpec = JSON.parse(fs.readFileSync(passport, 'utf8'));
    ringSpec.states.find((s) => s.name === 'hover').emulatesFocus = true;
    put(ringRoot, 'src/ui/base/controls/btn/design/btn.json', ringSpec);
    eq('UI-WA-57 with the key the state is not judged for a visible focus, the ordinary state still is', ringLine('default'), (await ringScan('out-ring-key')).join('\n'));
  } finally {
    await server.close();
  }
}

main().then(() => finish('the self-test passes in the real browser, and scan finds exactly the axe violation, the unreachable and unfocused elements and the failed screens on a synthetic Storybook and served screens, passes a dialog that closes on Escape, a radio group and the elements the walk must not demand, judges focus on a scrolled page, and fails a run whose story does not render or whose application does not answer'))
  .catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
