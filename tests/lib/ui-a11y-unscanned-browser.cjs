// tests/lib/ui-a11y-unscanned-browser.cjs — a frame left out of the axe scan (UI-WA-83..85) and the Escape of a dialog that
// starts with a frame (UI-WA-86) in a real browser, run by the browser cases of both layers through the real `scan` command.
// The pages are served by one loopback server; they are opened on `localhost`, so a frame on 127.0.0.1 is of another origin.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const http = require('http');
const { check, eq, put } = require('./ui-assert.cjs');

// A run that hangs on a frame takes a minute per state and more; one that does not is far below this.
const RUN_LIMIT_MS = 120000;
// The bound of a case in which one frame has to run into it: it ends inside the run limit, and is far above what a healthy frame of a
// loaded machine needs.
const SILENT_BOUND_MS = RUN_LIMIT_MS / 4;

const html = (body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>frames</title><style>body{font:16px sans-serif;margin:24px}button{font:16px sans-serif;padding:6px 12px}</style></head><body>\n${body}\n</body></html>\n`;
// A real violation beside every frame: an image with no alternative.
const IMAGE = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24">';
// The content of a frame that no script can run in, with a violation of its own that the scan does not judge.
const MAIL = '<p>Mail</p><img src=data:,x width=8 height=8><a href=#>link</a>';
const sandboxed = (attrs) => `<iframe id="mail" title="Mail" sandbox srcdoc="${MAIL}" width="400" height="80" ${attrs || ''}></iframe>`;

// A native modal dialog whose first control is a frame; `script` runs with `d` the dialog.
const dialog = (inner, script) => `<button type="button" id="open">Open</button><dialog id="dialog" aria-label="Player">${inner}</dialog>
<script>var d = document.getElementById('dialog'); document.getElementById('open').addEventListener('click', function () { d.showModal(); });${script || ''}</script>`;
const player = (src) => `<iframe id="f" title="Video" src="${src}" width="400" height="60" autofocus></iframe> <button type="button">Close</button>`;
const CANCELS = "d.addEventListener('cancel', function (e) { e.preventDefault(); }); d.addEventListener('keydown', function (e) { if (e.key === 'Escape') e.preventDefault(); });";

async function unscannedCases({ repo, fx, script, name, layer, rootAttr, bodyAttr, urlVar }) {
  const pages = {};
  const server = http.createServer((req, res) => {
    const file = new URL(req.url, 'http://127.0.0.1').pathname.slice(1);
    if (pages[file] === undefined) { res.writeHead(404).end(); return; }
    const headers = { 'Content-Type': 'text/html' };
    // A sandbox of the response: no script runs, and the `iframe` element says nothing about it.
    if (file === 'policy.html') headers['Content-Security-Policy'] = 'sandbox';
    res.writeHead(200, headers);
    res.end(pages[file]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const other = `http://127.0.0.1:${server.address().port}`;
  const app = `http://localhost:${server.address().port}`;

  Object.assign(pages, {
    'inner.html': html('<button type="button">Play</button>'),
    'policy.html': html(MAIL),
    // Scripts run here, but what the frame is asked to run is never answered.
    'mute.html': html('<p>Mute</p><img src=data:,x width=8 height=8><script>window.setTimeout = function () {};</script>'),
    'sandbox.html': html(`<h1>Mail</h1>${sandboxed()} ${IMAGE}`),
    'untitled.html': html('<h1>Mail</h1><iframe id="mail" sandbox srcdoc="x" width="400" height="80"></iframe>'),
    'sandbox-other.html': html(`<h1>Mail</h1><iframe id="mail" title="Mail" sandbox src="${other}/inner.html" width="400" height="80"></iframe> ${IMAGE}`),
    'policy-page.html': html(`<h1>Mail</h1><iframe id="mail" title="Mail" src="policy.html" width="400" height="80"></iframe> ${IMAGE}`),
    'nested.html': html(`<h1>Mail</h1><iframe id="outer" title="Outer" srcdoc="<iframe title=Inner sandbox srcdoc=Hi></iframe>" width="400" height="200"></iframe> ${IMAGE}`),
    'mute-page.html': html(`<h1>Mail</h1><iframe id="mute" title="Mute" src="mute.html" width="400" height="80"></iframe> ${IMAGE}`),
    // UI-WA-83: healthy frames that are only slow, as on a loaded machine. One runs the timer it is asked to run 1.5 s late; the other takes
    // 1.2 s to take the axe source in. Each holds the violation the scan is to find.
    'late-timer.html': html(`${IMAGE}<script>var later = window.setTimeout; window.setTimeout = function (f, ms) { return later(f, ms ? ms : 1500); };</script>`),
    'late-axe.html': html(`${IMAGE}<script>Object.defineProperty(window, 'axe', { configurable: true, get: function () {}, set: function (v) { var end = performance.now() + 1200; while (performance.now() < end) { /* busy */ } Object.defineProperty(window, 'axe', { configurable: true, writable: true, value: v }); } });</script>`),
    'slow-probe.html': html('<h1>Mail</h1><iframe id="slow" title="Slow" src="late-timer.html" width="400" height="80"></iframe>'),
    'slow-inject.html': html('<h1>Mail</h1><iframe id="slow" title="Slow" src="late-axe.html" width="400" height="80"></iframe>'),
    // UI-WA-83: several frames that never answer, two of them inside a healthy frame; and several that answer, then never take in the axe source.
    'mute-nest.html': html('<iframe title="Deep one" src="mute.html" width="300" height="40"></iframe> <iframe title="Deep two" src="mute.html" width="300" height="40"></iframe>'),
    'mute-many.html': html(`<h1>Mail</h1><iframe id="nest" title="Nest" src="mute-nest.html" width="400" height="120"></iframe> ${[1, 2, 3, 4].map((n) => `<iframe id="m${n}" title="Mute ${n}" src="mute.html" width="400" height="40"></iframe>`).join(' ')} ${IMAGE}`),
    'unheard.html': html(`<p>Unheard</p><script>Object.defineProperty(window, 'axe', { configurable: true, get: function () {}, set: function (v) { Object.defineProperty(v, 'configure', { configurable: true, get: function () { return function () { return new Promise(function () {}); }; }, set: function () {} }); Object.defineProperty(window, 'axe', { configurable: true, writable: true, value: v }); } });</script>`),
    'unheard-many.html': html(`<h1>Mail</h1>${[1, 2, 3, 4, 5].map((n) => `<iframe id="u${n}" title="Unheard ${n}" src="unheard.html" width="400" height="40"></iframe>`).join(' ')} ${IMAGE}`),
    // UI-WA-83: the order in which frames are asked, told by the frames themselves and by no clock. Each holds its answer until all of them
    // have been asked: asked at once, all answer and are scanned; asked one after the other, each but the last runs into its bound and is
    // left out. `gate-*`: the question whether scripts run. `source-*`: the axe source, after a first frame that never takes it in.
    'gate.html': html(`<p>Gate</p><script>var later = window.setTimeout; window.setTimeout = function (f, ms) { if (ms || top.gateOpen) return later(f, ms); var held = top.held || (top.held = []); held.push(function () { later(f, 0); }); if (held.length >= top.asked) { top.gateOpen = true; held.forEach(function (go) { go(); }); } return 0; };</script>`),
    'gate-nest.html': html('<iframe title="Deep one" src="gate.html" width="300" height="40"></iframe> <iframe title="Deep two" src="gate.html" width="300" height="40"></iframe>'),
    'gate-many.html': html(`<h1>Mail</h1><script>window.asked = 6;</script><iframe id="nest" title="Nest" src="gate-nest.html" width="400" height="120"></iframe> ${[1, 2, 3, 4].map((n) => `<iframe id="g${n}" title="Gate ${n}" src="gate.html" width="400" height="40"></iframe>`).join(' ')} ${IMAGE}`),
    'source.html': html(`<p>Source</p><script>Object.defineProperty(window, 'axe', { configurable: true, get: function () {}, set: function (v) { var real = v.configure; Object.defineProperty(v, 'configure', { configurable: true, set: function (x) { real = x; }, get: function () { return function () { var self = this, args = arguments; return new Promise(function (resolve) { var held = top.held || (top.held = []); held.push(function () { real.apply(self, args); resolve(); }); if (top.gateOpen || held.length >= top.asked) { top.gateOpen = true; held.splice(0).forEach(function (go) { go(); }); } }); }; } }); Object.defineProperty(window, 'axe', { configurable: true, writable: true, value: v }); } });</script>`),
    'source-many.html': html(`<h1>Mail</h1><script>window.asked = 4;</script><iframe id="u1" title="Unheard" src="unheard.html" width="400" height="40"></iframe> ${[2, 3, 4, 5].map((n) => `<iframe id="u${n}" title="Source ${n}" src="source.html" width="400" height="40"></iframe>`).join(' ')} ${IMAGE}`),
    // Silent to the first question and not to a later one: it is named only if the answer to the first is kept.
    'once.html': html('<p>Once</p><script>var later = window.setTimeout, n = 0; window.setTimeout = function (f, ms) { if (ms || n++) return later(f, ms); return 0; };</script>'),
    'once-mute.html': html(`<h1>Mail</h1><iframe id="once" title="Once" src="once.html" width="400" height="40"></iframe> ${IMAGE}`),
    // UI-WA-89: a lazy frame far below the fold is loaded before the scan, so its content is scanned and walked.
    'lazy-inner.html': html(`<button type="button">Play</button> ${IMAGE}`),
    'lazy-page.html': html('<div style="height:5000px"></div><iframe id="f" title="Video" loading="lazy" src="lazy-inner.html" width="400" height="60"></iframe>'),
    // UI-WA-89: what a page does once its lazy frame has loaded. One adds an image that never loads, far below the fold; the other
    // goes on drawing for a second and then adds the violation the scan is to find.
    'lazy-hang.html': html(`${IMAGE}<div style="height:5000px"></div><iframe title="Video" loading="lazy" src="inner.html" onload="document.body.insertAdjacentHTML('beforeend', '<div style=height:9000px></div><img alt=chart loading=lazy src=inner.html>')"></iframe>`),
    'lazy-draws.html': html(`<div style="height:5000px"></div><iframe title="Video" loading="lazy" src="inner.html" onload="var n = 0, t = setInterval(function () { document.body.appendChild(document.createElement('div')); if (++n === 10) { clearInterval(t); var i = new Image(); i.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='; document.body.appendChild(i); } }, 100);"></iframe>`),
    'two.html': html(`<h1>Mail</h1>${sandboxed()} <iframe title="Second" sandbox="allow-same-origin" srcdoc="x" width="400" height="80"></iframe>`),
    'dialog-same.html': html(dialog(player('/inner.html'))),
    'dialog-other.html': html(dialog(player(`${other}/inner.html`))),
    'dialog-cancels.html': html(dialog(player('/inner.html'), CANCELS)),
    'dialog-cancels-other.html': html(dialog(player(`${other}/inner.html`), CANCELS)),
    'text.html': html('<p>Terms</p>'),
    'screen-only.html': html(`<iframe id="f" title="Payment" src="${other}/inner.html" width="400" height="60"></iframe>`),
    'screen-text.html': html('<iframe id="f" title="Terms" src="text.html" width="400" height="60"></iframe>'),
    'dialog-text.html': html(dialog('<iframe id="f" title="Terms" src="text.html" width="400" height="60" autofocus></iframe>')),
    'dialog-only.html': html(dialog(`<iframe id="f" title="Video" src="${other}/inner.html" width="400" height="60" autofocus></iframe>`)),
    // Escape is the page's own: it closes on a keydown of the dialog, and not once the dialog has seen the gate's element focused.
    'dialog-own.html': html(dialog(player('/inner.html'), "var seen = false; d.addEventListener('focusin', function (e) { seen = seen || Array.from(e.target.attributes).some(function (a) { return /-temp$/.test(a.name); }); }); d.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); if (!seen) d.close(); } });")),
  });
  const root = fx.project();
  const sb = path.join(root, 'storybook-static');
  const story = `<div ${rootAttr}="DS-BTN@1">${sandboxed()}${IMAGE}</div>`;
  put(sb, 'index.json', { v: 5, entries: { 'btn--default': { type: 'story', id: 'btn--default', name: 'btn--default', title: 'btn--default', importPath: './src/btn/btn.stories.tsx' } } });
  put(sb, 'iframe.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sb</title></head><body><div id="storybook-root"></div>
<script>
document.getElementById('storybook-root').innerHTML = ${JSON.stringify(story).replace(/</g, '\\u003c')};
document.body.setAttribute('${bodyAttr}-ds', 'DS-BTN');
document.body.setAttribute('${bodyAttr}-state', 'default');
document.body.className = 'sb-show-main';
</script></body></html>
`);
  put(root, 'btn.txt', 'DS-BTN\n');
  put(root, 'skip.txt', `${name.replace('a11y', 'screenshots')}: skipped (no affected element)\n`);

  const scan = (screens, elements, out) => {
    put(root, `.claude/${layer}.json`, { screens });
    return new Promise((resolve) => {
      const child = cp.spawn(process.execPath, [script, 'scan', '--root', root, '--elements', path.join(root, elements), '--out', path.join(root, out)], { env: Object.assign({}, process.env, { [urlVar]: app }) });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), RUN_LIMIT_MS);
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
    });
  };
  // An AXE line up to the rule id: the rest is the browser's own text.
  const findings = (r) => r.stdout.trim().split('\n').map((l) => (l.startsWith('AXE ') ? l.split(' ').slice(0, 5).join(' ') : l)).join('\n');
  const artifact = (out) => {
    const file = path.join(root, out, 'frames-not-scanned.txt');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };

  try {
    const ids = ['mute-page', 'nested', 'policy-page', 'sandbox', 'sandbox-other', 'two', 'untitled'];
    const screens = ids.map((id) => (id === 'sandbox' ? { id, path: `/${id}.html`, states: [{ name: 'open' }] } : { id, path: `/${id}.html` }));
    const left = await scan(screens, 'btn.txt', 'out-frames');
    // The story and the screens have a violation beside the frame; the frame that has no title is still judged as an element.
    const axe = findings(left).split('\n').filter((l) => !/^(KEYBOARD|MISSING-STORY)/.test(l));
    eq(`UI-WA-83 UI-WA-84 UI-RNA-13 ${name} a frame that runs no script or does not answer neither hangs nor fails the run; what is beside it is still found, the frame element included`, [
      'AXE - screen mute-page image-alt',
      'AXE - screen nested image-alt',
      'AXE - screen policy-page image-alt',
      'AXE - screen sandbox-other image-alt',
      'AXE - screen sandbox/open image-alt',
      'AXE - screen untitled frame-title',
      'AXE src/btn/btn.tsx DS-BTN default image-alt',
    ].join('\n'), axe.join('\n'));
    check(`UI-WA-84 ${name} nothing was written to standard error`, left.stderr === '', left.stderr);
    eq(`UI-WA-85 ${name} every left-out frame is a line of frames-not-scanned.txt: element or screen, state, the path of the iframe of the page`, [
      'DS-BTN default div:nth-child(1) > iframe#mail',
      'screen mute-page body > iframe#mute',
      'screen nested body > iframe#outer',
      'screen policy-page body > iframe#mail',
      'screen sandbox-other body > iframe#mail',
      'screen sandbox/open body > iframe#mail',
      'screen two body > iframe#mail',
      'screen two body > iframe:nth-child(3)',
      'screen untitled body > iframe#mail',
      '',
    ].join('\n'), artifact('out-frames'));

    const drawn = await scan(['lazy-draws', 'lazy-hang'].map((id) => ({ id, path: `/${id}.html` })), 'skip.txt', 'out-lazy');
    eq(`UI-WA-89 UI-WA-19 ${name} the check ends and finds what is there when the page, on the load of a lazy frame, adds an image that never loads or goes on drawing`,
      'AXE - screen lazy-draws image-alt\nAXE - screen lazy-hang image-alt', findings(drawn).split('\n').filter((l) => !l.startsWith('KEYBOARD') && l.includes(' screen ')).join('\n'));

    // UI-WA-83: a case that expects a healthy frame to be scanned runs through the driver, which widens the bound of a frame, so it does
    // not run against the load of the machine.
    const { createDriver, FRAME_PROBE_TIMEOUT_MS } = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
    check(`UI-WA-83 ${name} unless a test widens it, a frame has at least 5 s to answer`, FRAME_PROBE_TIMEOUT_MS >= 5000, String(FRAME_PROBE_TIMEOUT_MS));
    // What the driver finds on each page, given by its id or by its id, steps and dialog. A page not done within the run limit says so;
    // closing the driver ends it.
    const checked = async (frameProbeTimeoutMs, pagesToCheck) => {
      const driver = await createDriver({ name: 'unscanned-cases', rootAttr, storyAttrs: { ds: 'data-ds-id', state: 'data-state' } }, { viewport: { width: 800, height: 600 }, storybookDir: sb, appOrigin: app, frameProbeTimeoutMs });
      const found = {};
      try {
        for (const entry of pagesToCheck) {
          const { id, steps = [], dialog } = typeof entry === 'string' ? { id: entry } : entry;
          let timer;
          const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), RUN_LIMIT_MS); });
          const result = await Promise.race([driver.checkScreen(app, { id, screen: id, state: null, path: `/${id}.html`, steps, setup: null, dialog, allowEmpty: false }), late]);
          clearTimeout(timer);
          found[id] = result === null ? 'not done within the run limit' : `${result.violations.map((v) => v.rule).join(' ')}, left out: ${result.framesNotScanned.join(' ') || 'none'}`;
        }
      } finally {
        await driver.close();
      }
      return found;
    };
    const wide = await checked(RUN_LIMIT_MS, ['slow-inject', 'slow-probe', 'gate-many', 'lazy-page']);
    for (const id of ['slow-inject', 'slow-probe']) eq(`UI-WA-83 ${name} a healthy frame that is only slow is scanned: ${id}`, 'image-alt, left out: none', wide[id]);
    eq(`UI-WA-83 ${name} every frame, nested ones included, is asked before the first one runs into its bound: frames that answer only once all are asked are all scanned`, 'image-alt, left out: none', wide['gate-many']);
    eq(`UI-WA-89 ${name} the content of a lazy frame below the fold is scanned`, 'image-alt, left out: none', wide['lazy-page']);
    const ending = await checked(SILENT_BOUND_MS, ['source-many']);
    eq(`UI-WA-83 ${name} once a frame has not taken the axe source in, the others are all given it before the next one runs into its bound: only that frame is left out`, 'image-alt, left out: body > iframe#u1', ending['source-many']);

    // One run for the pages with silent frames: they are named, each in the order of its page. The run has the kill limit of every run here.
    const silent = ['mute-many', 'once-mute', 'unheard-many'];
    const run = await scan(silent.map((id) => ({ id, path: `/${id}.html` })), 'skip.txt', 'out-silent');
    eq(`UI-WA-83 UI-WA-84 ${name} a page with several frames that do not answer is still checked`, silent.map((id) => `AXE - screen ${id} image-alt`).join('\n'), findings(run).split('\n').filter((l) => l.startsWith('AXE ')).join('\n'));
    const named = (id, frames) => frames.map((f) => `screen ${id} body > iframe#${f}`);
    const lines = (artifact('out-silent') || '').split('\n');
    const of = (id) => lines.filter((l) => l.startsWith(`screen ${id} `)).join('\n');
    eq(`UI-WA-85 ${name} six frames that never answer, two of them nested in one frame of the page, are named in the order of the page`, named('mute-many', ['m1', 'm2', 'm3', 'm4', 'nest']).join('\n'), of('mute-many'));
    eq(`UI-WA-85 ${name} five frames that answer and then never take in the axe source are named in the order of the page`, named('unheard-many', ['u1', 'u2', 'u3', 'u4', 'u5']).join('\n'), of('unheard-many'));
    eq(`UI-WA-83 ${name} a frame that did not answer is not asked alone again in the same scan`, named('once-mute', ['once']).join('\n'), of('once-mute'));

    const dialogs = ['dialog-cancels', 'dialog-cancels-other', 'dialog-only', 'dialog-other', 'dialog-own', 'dialog-same', 'dialog-text'];
    const states = dialogs.map((id) => ({ id, path: `/${id}.html`, steps: [{ click: '#open' }], dialog: '#dialog' }));
    const escaped = await scan([...states, { id: 'lazy-page', path: '/lazy-page.html' }, { id: 'screen-only', path: '/screen-only.html' }, { id: 'screen-text', path: '/screen-text.html' }], 'skip.txt', 'out-walked');
    // UI-WA-83: no frame of these pages is left out, the ones of another origin and the ones in an open dialog included.
    const healthy = [...states, { id: 'screen-only' }, { id: 'screen-text' }];
    const scanned = await checked(RUN_LIMIT_MS, healthy);
    for (const { id } of healthy) eq(`UI-WA-83 ${name} a healthy frame is not left out: ${id}`, ', left out: none', scanned[id]);
    const walked = escaped.stdout.trim().split('\n').filter((l) => !l.startsWith('AXE '));
    eq(`UI-WA-86 UI-RNA-41 ${name} a dialog that starts with a frame and closes on Escape reports nothing, the one that cancels Escape is reported`, [
      'DIALOG-ESCAPE-NOT-CLOSED - screen dialog-cancels body > dialog#dialog',
      'DIALOG-ESCAPE-NOT-CLOSED - screen dialog-cancels-other body > dialog#dialog',
    ].join('\n'), walked.filter((l) => l.startsWith('DIALOG-')).join('\n'));
    eq(`UI-WA-87 UI-WA-37 ${name} a dialog and a screen that hold only a frame with a control are not empty; with text only the dialog that starts on the frame is, the screen whose \`iframe\` Tab reaches is not`, [
      'KEYBOARD-EMPTY - screen dialog-text',
      // Chromium stops on the `iframe` itself and draws no ring on it.
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen screen-text body > iframe#f',
    ].join('\n'), walked.filter((l) => !l.startsWith('DIALOG-')).join('\n'));
    // A page with no frame at all: a healthy frame left out on a loaded machine would write the file.
    const bare = await scan([{ id: 'text', path: '/text.html' }], 'skip.txt', 'out-frames');
    eq(`UI-WA-85 ${name} with no frame left out the file is not written, and the one of an earlier run is gone`, 'file: null', `file: ${artifact('out-frames')}`);
    eq(`UI-WA-85 ${name} the run with no frame left out scanned its page`, 'KEYBOARD-EMPTY - screen text', findings(bare));
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

module.exports = { unscannedCases };
