// tests/lib/ui-a11y-browser-harness.cjs — what the real-browser cases of the accessibility gates of stack/ui-web and
// stack/ui-react-native share: the two layers, the command, the pages and servers, and the browser check. The cases are split
// over several test files so that each stays well below the time limit of one test file.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { put, finish } = require('./ui-assert.cjs');

const layer = (l) => Object.assign(l, { script: path.join(l.fx.repo, 'stack', l.layer, 'tooling', `${l.name}.cjs`) });
const WEB = layer({ fx: require('./ui-web-fixture.cjs'), name: 'ui-web-a11y', layer: 'ui-web', rootAttr: 'data-ds', bodyAttr: 'data-ui-web', urlVar: 'UI_WEB_APP_URL', requireVar: 'UI_WEB_A11Y_REQUIRE_BROWSER', requireFact: 'UI-WA-13' });
const RN = layer({ fx: require('./ui-rn-fixture.cjs'), name: 'ui-rn-a11y', layer: 'ui-react-native', rootAttr: 'data-testid', bodyAttr: 'data-ui-rn', urlVar: 'UI_RN_APP_URL', requireVar: 'UI_RN_A11Y_REQUIRE_BROWSER', requireFact: 'UI-RNA-8' });
const { serveStatic } = require(path.join(WEB.fx.repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));

function available(name) {
  for (const attempt of [() => require(name), () => require(require.resolve(name, { paths: [process.cwd()] }))]) {
    try { return attempt(); } catch (_) { /* try the next */ }
  }
  return null;
}

// limitMs: kill the run when it has not ended in that time (timedOut: true), so a gate that hangs fails its case instead of the test.
const command = (l) => (args, env, limitMs) => new Promise((resolve) => {
  const child = cp.spawn(process.execPath, [l.script, ...args], { env: Object.assign({}, process.env, env || {}) });
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  const timer = limitMs === undefined ? null : setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, limitMs);
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status) => { if (timer !== null) clearTimeout(timer); resolve({ status, stdout, stderr, timedOut }); });
});

const page = (title, body, style) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:24px}button,input{font:inherit;padding:6px 12px}${style || ''}</style></head><body>\n${body}\n</body></html>\n`;

const SCREEN_PAGES = {
  // Tab moves between the two buttons of the dialog for good, until Escape closes the dialog, the last thing on the page: a dialog
  // that closes on Escape is no trap (UI-WA-11, UI-RNA-14).
  'dialog.html': page('Dialog', `<button id="open" type="button">Open</button>
<div id="dlg"><button id="a" type="button">One</button> <button id="b" type="button">Two</button></div>
<script>
var a = document.getElementById('a'), b = document.getElementById('b'), dlg = document.getElementById('dlg');
a.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); b.focus(); } });
b.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); a.focus(); } });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { dlg.hidden = true; document.getElementById('open').focus(); } });
</script>`),
  // One radio group: Tab reaches one radio button, the others count as reached (UI-WA-9, UI-RNA-14).
  'radio.html': page('Radio', `<fieldset><legend>Size</legend>
<label><input type="radio" name="size" value="s"> Small</label>
<label><input type="radio" name="size" value="m"> Medium</label>
<label><input type="radio" name="size" value="l"> Large</label></fieldset>
<p><button type="button">Done</button></p>`),
  // Nothing here is demanded of the walk (UI-WA-9, UI-RNA-14): disabled, aria-disabled elements are skipped by the finding, a negative tabindex,
  // an inert subtree and a hidden element are not interactive.
  'skipped.html': page('Skipped', `<button type="button" disabled>Disabled</button>
<button type="button" tabindex="-1">Not in the tab order</button>
<div inert><button type="button">Inert</button></div>
<button type="button" style="display:none">Hidden</button>
<p><button type="button">Reachable</button></p>`),
  // The first button has no focus style and sits below the fold: the capture region must follow the scrolled element (UI-WA-10, UI-RNA-14).
  'scroll.html': page('Scrolled', `<div style="height:2400px">spacer</div>
<button id="nostyle" type="button">No focus style</button>
<button id="styled" type="button">Styled</button>`, '#nostyle:focus,#nostyle:focus-visible{outline:none}'),
  // More than 200 tab stops: the walk is cut off at its cap, which is no trap and leaves no element unreachable (UI-WA-10, UI-WA-11).
  'long.html': page('Long', '<h1>Long</h1>' + Array.from({ length: 250 }, (_, i) => `<button type="button">Item ${i}</button>`).join('\n')),
  // A request to another host is aborted and recorded, and the page is still checked (UI-WA-24, UI-RNA-18).
  'ext.html': page('External', '<h1>External</h1><script src="http://example.invalid/lib.js"></script><p><button type="button">Save</button></p>'),
  // A labelled field: typing `typed` into it appends a button with no accessible name (the fill step).
  'input.html': page('Input', '<p><label for="f">Name</label> <input id="f" type="text"></p><div id="slot"></div><script>document.getElementById("f").addEventListener("input", function (e) { if (e.target.value === "typed") { var b = document.createElement("button"); b.type = "button"; document.getElementById("slot").appendChild(b); } });</script>'),
  // Adds a button with no accessible name only when localStorage carries what a setup script of another screen wrote.
  'storage.html': page('Storage', '<h1>Storage</h1><script>if (localStorage.getItem("signed")) { var b = document.createElement("button"); b.type = "button"; document.body.appendChild(b); }</script>'),
  'clean.html': page('Clean', '<h1>Clean</h1><p><button type="button">Save</button></p>'),
};

// The settle wait of a screen with no setup (UI-WA-19, UI-RNA-17): a server that answers /api/labels 1.5 s after it is asked and /api/poll at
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
  // UI-WA-88: never settles, on a main thread that is stalled for 450 ms again and again. 30 ms after each stall a timer changes the DOM
  // (w=stalled-dom) or only polls the network, with no DOM change (w=stalled-net), and 30 ms after that the next stall begins; for a
  // poll, after its answer is read, so its end is reported before the stall. The page runs for too little of each cycle to have gone
  // quiet, though every stall is longer than the 300 ms of quiet.
  'stalled.html': page('Stalled', `<h1>Stalled</h1><p><button type="button">Save</button></p><p id="tick">0</p>
<script>var w = new URLSearchParams(location.search).get('w'); var n = 0;
function next() { setTimeout(stall, 30); }
function change() { if (w === 'stalled-net') fetch('/api/poll').then(function (r) { return r.text(); }).then(next); else { document.getElementById('tick').textContent = String(++n); next(); } }
function stall() { var end = performance.now() + 450; while (performance.now() < end) { /* busy */ } setTimeout(change, 30); }
addEventListener('load', function () { setTimeout(stall, 0); });</script>`),
  // UI-WA-88: a page that renders in long tasks back to back (w=long: 500 ms, w=short: 120 ms, w=paused: 500 ms with a 30 ms pause) and
  // changes its DOM only after the last one, with no mutation and no request before that. Until then the button has no name, so a scan of
  // the page before it has gone on is an AXE finding.
  'chunked.html': page('Chunked', `<h1>Chunked</h1><p><button id="b" type="button"></button></p>
<script>var S = { long: [500, 0, 12], short: [120, 0, 30], paused: [500, 30, 7] }[new URLSearchParams(location.search).get('w')]; var n = 0;
function go() { var end = performance.now() + S[0]; while (performance.now() < end) { /* busy */ } if (++n < S[2]) setTimeout(go, S[1]); else document.getElementById('b').textContent = 'Save'; }
addEventListener('load', function () { setTimeout(go, 0); });</script>`),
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
    // UI-WEB-578: an image that is never answered; close() ends its connection.
    if (url.pathname.startsWith('/never')) return;
    fs.readFile(path.join(dir, url.pathname), (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.png') ? 'image/png' : 'text/html' });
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

// The page of a synthetic built Storybook: the stories by id, with the two body attributes of the layer.
const storybook = (l, stories) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body>
<div id="storybook-root"></div>
<script>
var S = ${JSON.stringify(stories)};
var s = S[new URLSearchParams(location.search).get('id')];
if (!s) { document.body.className = 'sb-show-errordisplay'; } else {
  document.getElementById('storybook-root').innerHTML = s.html;
  document.body.setAttribute('${l.bodyAttr}-ds', s.ds);
  document.body.setAttribute('${l.bodyAttr}-state', s.state);
  document.body.className = 'sb-show-main';
}
</script></body></html>
`;

// A project of the layer whose built Storybook holds the stories.
function project(l, stories) {
  const root = l.fx.project();
  const sb = path.join(root, 'storybook-static');
  const index = { v: 5, entries: {} };
  for (const id of Object.keys(stories)) index.entries[id] = { type: 'story', id, name: id, title: id, importPath: id.startsWith('btn') ? './src/btn/btn.stories.tsx' : './src/card/card.stories.tsx' };
  put(sb, 'index.json', index);
  put(sb, 'iframe.html', storybook(l, stories));
  return { root, sb, index };
}

// Runs the cases when the browser can start. Without it the file prints one SKIP line, unless the CI job asked for a failure.
function browserCases(l, cases, okLine) {
  const run = async () => {
    const playwright = available('playwright');
    const axe = available('@axe-core/playwright');
    let launchable = false;
    if (playwright !== null && axe !== null) {
      try { await (await playwright.chromium.launch({ headless: true })).close(); launchable = true; } catch (_) { /* no browser */ }
    }
    if (!launchable) {
      if (process.env[l.requireVar] === '1') {
        process.stderr.write(`FAIL [${l.requireFact} the CI job has Playwright, its browser and @axe-core/playwright]: the browser cannot start\n`);
        process.exit(1);
      }
      process.stdout.write(`SKIP: ${l.name} cases need Playwright, its Chromium and @axe-core/playwright (CI-only: the tests-playwright job)\n`);
      return false;
    }
    await cases();
    return true;
  };
  return run().then((ran) => { if (ran) finish(okLine); else require('./case-guard.cjs').reached(); })
    .catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
}

module.exports = { fs, path, WEB, RN, serveStatic, command, page, SCREEN_PAGES, SETTLE_PAGES, serveSettle, storybook, project, browserCases };
