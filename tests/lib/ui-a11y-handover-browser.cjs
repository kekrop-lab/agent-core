// tests/lib/ui-a11y-handover-browser.cjs — a Tab press that moves the focus between two processes of the browser and has not
// landed yet is not judged (UI-WA-81), in a real browser; run by tests/lib/ui-a11y-topic-browser-cases.cjs. A story is a file and
// its frame is on http, so the two are in different processes: `keyboard.press` resolves when the process that had the focus has
// handled the key, and the other one takes the focus later. No case depends on load:
//   - into a frame the delay is made by order: an element that takes the focus tells the frame to be busy, so it is busy when the
//     next Tab hands the focus over to it;
//   - out of a frame the browser cannot be made late by order (the reads of a busy page wait behind the hand-over), so the walk
//     is given, once, the read of the element before: the hand-over ends between its first read and its check. A page of
//     one origin is in one process, so nothing but that read is late there.

'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');
const { tmp, put, eq } = require('./ui-assert.cjs');

// How long the receiving frame is busy, far more than the walk takes from one element to the next press; and the bound of the
// wait the driver is given, so that a slow machine stays far from it (one frame has half of it to answer).
const BUSY_MS = 3000;
const FOCUS_TIMEOUT_MS = 16000;

const html = (body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>handover</title><style>body{font:16px sans-serif;margin:24px}button{font:16px sans-serif;padding:6px 12px}</style></head><body>\n${body}\n</body></html>\n`;
const button = (name, attrs = '') => `<button type="button" ${attrs}>${name}</button>`;
const three = `${button('One', 'id="one"')} ${button('Two', 'id="two"')} ${button('Three', 'id="three"')}`;
const busyOnMessage = `<script>addEventListener('message', function (e) { if (e.data !== 'busy') return; var end = performance.now() + ${BUSY_MS}; while (performance.now() < end) { /* busy */ } });</script>`;
const hold = `<script>document.getElementById('two').addEventListener('keydown', function (e) { if (e.key === 'Tab') e.preventDefault(); });</script>`;

// The documents shown in the frames.
const INNER = {
  three: `${three}${busyOnMessage}`,
  one: button('One'),
  held: `${three}${hold}${busyOnMessage}`,
  // The nested frame is in the process of this one, so it is busy with it.
  nested: `<iframe title="Inner" src="three.html" width="500" height="70"></iframe>${button('Out')}${busyOnMessage}`,
};

// A button and a frame; when the button takes the focus for the second time, the frame is told to be busy. The walk judges an
// element by taking the focus off it and giving it back: the second focus is after its captures.
const entered = (n, src) => `<p>${button('Before', `id="before${n}"`)}</p><iframe id="f${n}" title="Frame ${n}" src="${src}" width="600" height="120"></iframe>
<script>(function () { var k = 0; document.getElementById('before${n}').addEventListener('focus', function () { if (++k === 2) document.getElementById('f${n}').contentWindow.postMessage('busy', '*'); }); })();</script>`;
// A lazy frame of a server that never answers, added when the walk starts: it never says whether it has the focus.
const mute = `<script>document.getElementById('before1').addEventListener('focus', function () { var f = document.createElement('iframe'); f.title = 'Mute'; f.loading = 'lazy'; f.src = 'MUTE'; document.body.appendChild(f); }, { once: true });</script>`;
const AFTER = `<p>${button('After', 'id="after"')}</p>`;

// [name, fact ids, content of the element root, the expected keyboard lines]
const STORIES = [
  ['enter', 'UI-WA-81', entered(1, 'SERVER/three.html') + AFTER, []],
  ['enter-nested', 'UI-WA-81', entered(1, 'SERVER/nested.html') + AFTER, []],
  // A frame whose script holds Tab stays a trap, also when the press into it lands late.
  ['held', 'UI-WA-81', entered(1, 'SERVER/held.html') + AFTER, ['KEYBOARD-TRAP div:nth-child(1) > iframe#f1', 'KEYBOARD-UNREACHABLE div:nth-child(1) > p:nth-child(4) > button#after']],
  // The first late press meets a frame that says nothing; the second one is still waited for.
  ['silent-sibling', 'UI-WA-81', entered(1, 'SERVER/three.html') + mute + entered(2, 'SERVER/three.html') + AFTER, []],
];

const frame = (name) => `<iframe title="Frame" src="${name}.html" width="600" height="120"></iframe>`;
// A frame in a closed shadow root, which the gate sees as its host alone (UI-WA-77).
const closed = `<x-box></x-box><script>customElements.define('x-box', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'closed' }).innerHTML = '${frame('one')}'; } });</script>`;
const between = (content) => `<p>${button('Before', 'id="before"')}</p>${content}${AFTER}`;

const leaves = (previous, value) => previous.frame === true && String(value.target).endsWith('#after');
const onHost = (previous, value) => String(value.target).includes('x-box');

// [name, fact ids, content of the page, the reads that are served late one after the other, whether the check then meets a
// frame that navigates]
const STALE = [
  ['leave', 'UI-WA-81', between(frame('three')), [leaves], false],
  ['leave-nested', 'UI-WA-81', between(frame('nested')), [leaves], false],
  ['leave-navigating', 'UI-WA-81', between(frame('three')), [leaves], true],
  // The focus is behind the host at the first check; the wait is still there for the second one. No focus look is judged there:
  // judging that of the host takes the focus out of its frame, which a closed host cannot take back.
  ['closed-root', 'UI-WA-81 UI-WA-77', between(`${closed}<p>${button('Middle')}</p>${frame('three')}`), [onHost, leaves], false],
];

// The page, but the first read that the next of `picks` takes gives the element of the read before. `served` counts them.
function late(page, picks, navigating) {
  let previous = null;
  let failing = false;
  const state = { served: 0 };
  state.page = new Proxy(page, {
    get(target, key) {
      if (key === 'evaluate') {
        return async (fn, arg) => {
          const value = await target.evaluate(fn, arg);
          if (!String(fn).includes('__uiA11y.snapshot()')) return value;
          if (state.served < picks.length && previous !== null && picks[state.served](previous, value)) {
            state.served++;
            failing = navigating;
            return previous;
          }
          previous = value;
          return value;
        };
      }
      if (key === 'evaluateHandle' && failing) {
        failing = false;
        return () => Promise.reject(new Error('Execution context was destroyed'));
      }
      const member = target[key];
      return typeof member === 'function' ? member.bind(target) : member;
    },
  });
  return state;
}

async function handoverCases(repo, rootAttr) {
  const tooling = path.join(repo, 'stack', 'ui', 'tooling');
  const { createDriver, resultLines, walk } = require(path.join(tooling, 'ui-a11y-core.cjs'));
  const pages = {};
  for (const [name, body] of Object.entries(INNER)) pages[`${name}.html`] = html(body);
  const server = http.createServer((req, res) => {
    const file = req.url.slice(1);
    if (file === 'mute') return; // never answered
    if (pages[file] === undefined) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(pages[file]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const dir = tmp('ui-a11y-handover');
  const profile = { name: 'handover-cases', rootAttr, storyAttrs: { ds: 'data-ds-id', state: 'data-state' } };
  const viewport = { width: 800, height: 600 };
  let driver = null;
  let browser = null;
  try {
    driver = await createDriver(profile, { viewport, storybookDir: dir, appOrigin: url, focusTimeoutMs: FOCUS_TIMEOUT_MS });
    for (const [name, facts, content, expected] of STORIES) {
      const story = `<div ${rootAttr}="DS-BTN@1">${content.split('SERVER').join(url).replace('MUTE', `${url}/mute`)}</div>`;
      put(dir, `story-${name}.html`, html(story));
      const result = await driver.checkUrl(pathToFileURL(path.join(dir, `story-${name}.html`)).href, 'DS-BTN').catch((e) => ({ failed: e.message.split('\n')[0] }));
      const prefix = ` story DS-BTN ${name} `;
      const got = result === null ? ['NO-ROOT'] : result.failed !== undefined ? [`FAILED ${result.failed}`]
        : resultLines(prefix.trim(), result).filter((l) => l.startsWith('KEYBOARD')).map((l) => l.replace(prefix, ' '));
      eq(`${facts} a press that lands late in another process, ${name}: its keyboard findings`, JSON.stringify(expected.slice().sort()), JSON.stringify(got.sort()));
    }
    browser = await require(path.join(tooling, 'ui-browser.cjs')).launch();
    for (const [name, facts, content, picks, navigating] of STALE) {
      pages[`page-${name}.html`] = html(content);
      const page = await browser.newPage({ viewport });
      await page.goto(`${url}/page-${name}.html`);
      const read = late(page, picks, navigating);
      const result = await walk(profile, read.page, viewport, null, { isScreen: true, emulatesFocus: name === 'closed-root' });
      await page.close();
      eq(`${facts} the focus arrives between the read and the check, ${name}: the reads before it that were served`, picks.length, read.served);
      eq(`${facts} the focus arrives between the read and the check, ${name}: nothing is unreachable and nothing traps`, '[] null', `${JSON.stringify(result.unreachable)} ${result.trap}`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    if (driver !== null) await driver.close();
    if (browser !== null) await browser.close();
  }
}

module.exports = { handoverCases };
