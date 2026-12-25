// tests/lib/ui-a11y-late-look-browser.cjs — a frame that draws or drops its focus look late is judged by the look it has drawn
// (UI-WA-10), a lazy one too (UI-WA-89), in a real browser; run by tests/lib/ui-a11y-topic-browser-cases.cjs. A story is a file
// and its frame is on http, so the two are in different processes. No case depends on load: the lateness is made by order. A
// frame here changes its look only when its document is next asked for an animation frame, which is when a frame draws: a
// capture that does not wait for that shows the look of before. No case has a limit in seconds: whether a wait ran into its bound
// is told by a count.

'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');
const { tmp, put, eq } = require('./ui-assert.cjs');

// Farther from the window than the distance at which the browser loads a lazy frame by itself.
const FAR = '<div style="height:5000px"></div>';
// The bound of the waits the driver is given; only the frame that never draws runs into it.
const FOCUS_TIMEOUT_MS = 4000;

const html = (body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>late look</title><style>body{font:16px sans-serif;margin:24px}button{font:16px sans-serif;padding:6px 12px;outline:none}.ring,.look:focus{outline:3px solid #c00}</style></head><body>\n${body}\n</body></html>\n`;
const button = (name, attrs = '') => `<button type="button" ${attrs}>${name}</button>`;
const two = `${button('One', 'id="one"')} ${button('Two', 'id="two"')}`;
// The script of a frame: `on` and `off` change the class of the button when it is focused and when it loses the focus, either at
// once or with the next animation frame the document is asked for.
const looks = (on, off) => `<script>(function () {
var pending = [];
var real = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = function (callback) { pending.splice(0).forEach(function (change) { change(); }); return real(callback); };
var change = function (late, act) { if (late) pending.push(act); else act(); };
document.addEventListener('focusin', function (e) { change(${on}, function () { e.target.classList.add('ring'); }); });
document.addEventListener('focusout', function (e) { change(${off}, function () { e.target.classList.remove('ring'); }); });
})();</script>`;

const INNER = {
  'late-draw': `${two}${looks(true, false)}`,
  'late-drop': `${two}${looks(false, true)}`,
  'late-both': `${two}${looks(true, true)}`,
  none: two,
  // Draws late, inside a frame of the frame.
  nested: '<iframe title="Inner" src="late-both.html" width="500" height="70"></iframe>',
  // Its look is there at once, and it never draws an animation frame: the wait for it is bounded.
  mute: `${two}<style>button:focus{outline:3px solid #c00}</style><script>window.requestAnimationFrame = function () { return 0; };</script>`,
  // No script runs in the next ones: by the sandbox of the `iframe`, or of the response.
  link: '<a href="#x">Link</a>',
  holds: '<iframe title="Inner" src="link.html" width="500" height="60"></iframe>',
  csp: '<a href="#x">Link</a>',
};
// The headers of a document besides its type.
const HEADERS = { 'csp.html': { 'Content-Security-Policy': 'sandbox' } };

const frame = (name, attrs = '') => `<iframe title="Frame" src="SERVER/${name}.html" width="600" height="120" ${attrs}></iframe>`;
const AFTER = `<p>${button('After', 'class="look"')}</p>`;

const NO_SCRIPT = [
  frame('link', 'sandbox=""'),
  frame('link', 'sandbox="allow-same-origin"'),
  '<iframe title="Doc" sandbox="" srcdoc="<a href=#x>Link</a>" width="600" height="120"></iframe>',
  frame('holds', 'sandbox=""'),
  frame('csp'),
].join('');

// [name, fact ids, content of the element root, the expected keyboard lines, the waits that ran into their bound]
const STORIES = [
  ['late-draw', 'UI-WA-10', frame('late-draw') + AFTER, []],
  ['late-drop', 'UI-WA-10', frame('late-drop') + AFTER, []],
  ['late-both', 'UI-WA-10', frame('late-both') + AFTER, []],
  ['nested', 'UI-WA-10', frame('nested') + AFTER, []],
  // A look that is really missing is still found.
  ['none', 'UI-WA-10', frame('none') + AFTER, ['KEYBOARD-FOCUS-NOT-VISIBLE div:nth-child(1) > iframe:nth-child(1)']],
  ['mute', 'UI-WA-10', frame('mute') + AFTER, [], 1],
  // Several frames that never draw cost the bound once.
  ['mute-several', 'UI-WA-10', frame('mute') + frame('mute') + frame('mute') + AFTER, [], 1],
  // A frame in which no script runs is not waited for.
  ['no-script', 'UI-WA-10 UI-WA-83', NO_SCRIPT + AFTER, [], 0],
  ['lazy', 'UI-WA-10 UI-WA-89', FAR + frame('late-both', 'loading="lazy"'), []],
  ['lazy-none', 'UI-WA-10 UI-WA-89', FAR + frame('none', 'loading="lazy"'), ['KEYBOARD-FOCUS-NOT-VISIBLE div:nth-child(1) > iframe:nth-child(2)']],
];

// The engine, with a count of its waits that ran into their bound.
function engine(repo) {
  const browserLib = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  const core = require.resolve(path.join(repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
  const race = browserLib.raceDeadline;
  const counted = { expired: 0 };
  browserLib.raceDeadline = async (promise, deadline) => {
    const value = await race(promise, deadline);
    if (value === browserLib.EXPIRED) counted.expired++;
    return value;
  };
  // The engine takes the function when it is loaded, so it is loaded again here and left to others as it was.
  const loaded = require.cache[core];
  delete require.cache[core];
  const fresh = require(core);
  browserLib.raceDeadline = race;
  require.cache[core] = loaded;
  return Object.assign({ counted }, fresh);
}

async function lateLookCases(repo, rootAttr) {
  const { createDriver, resultLines, counted } = engine(repo);
  const pages = {};
  for (const [name, body] of Object.entries(INNER)) pages[`${name}.html`] = html(body);
  const server = http.createServer((req, res) => {
    const file = req.url.slice(1);
    if (pages[file] === undefined) { res.writeHead(404).end(); return; }
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/html' }, HEADERS[file]));
    res.end(pages[file]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const dir = tmp('ui-a11y-late-look');
  let driver = null;
  try {
    driver = await createDriver({ name: 'late-look-cases', rootAttr, storyAttrs: { ds: 'data-ds-id', state: 'data-state' } }, { viewport: { width: 800, height: 600 }, storybookDir: dir, appOrigin: url, focusTimeoutMs: FOCUS_TIMEOUT_MS });
    for (const [name, facts, content, expected, expiries] of STORIES) {
      put(dir, `story-${name}.html`, html(`<div ${rootAttr}="DS-BTN@1">${content.split('SERVER').join(url)}</div>`));
      counted.expired = 0;
      const result = await driver.checkUrl(pathToFileURL(path.join(dir, `story-${name}.html`)).href, 'DS-BTN').catch((e) => ({ failed: e.message.split('\n')[0] }));
      const prefix = ` story DS-BTN ${name} `;
      const got = result === null ? ['NO-ROOT'] : result.failed !== undefined ? [`FAILED ${result.failed}`]
        : resultLines(prefix.trim(), result).filter((l) => l.startsWith('KEYBOARD')).map((l) => l.replace(prefix, ' '));
      eq(`${facts} a frame that is late to draw its look, ${name}: its keyboard findings`, JSON.stringify(expected.slice().sort()), JSON.stringify(got.sort()));
      if (expiries !== undefined) eq(`${facts} a frame that gives no animation frame, ${name}: the waits that ran into their bound`, expiries, counted.expired);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    if (driver !== null) await driver.close();
  }
}

module.exports = { lateLookCases };
