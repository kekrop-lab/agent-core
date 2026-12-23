// tests/lib/ui-a11y-frame-browser.cjs — the keyboard walk through an `iframe` (UI-WA-81, UI-WA-82) in a real browser, run by
// tests/lib/ui-web-a11y-browser-cases.cjs. Each page is checked by the driver of the shared engine as a screen, a story or a
// dialog screen; only the keyboard and dialog lines are compared, targets included. A screen is opened on the host name
// `localhost`, so a frame on 127.0.0.1 is of another origin and another site, served by the same loopback server.

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { tmp, put, eq } = require('./ui-assert.cjs');

const html = (title, body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:24px}button,input{font:16px sans-serif;padding:6px 12px}.bare:focus,.bare:focus-visible{outline:none}</style></head><body>\n${body}\n</body></html>\n`;

const button = (name, attrs = '') => `<button type="button" ${attrs}>${name}</button>`;
const three = `${button('One', 'id="one"')} ${button('Two', 'id="two"')} ${button('Three')}`;
// Tab is held on the element #id of the frame.
const hold = (id) => `<script>document.getElementById('${id}').addEventListener('keydown', function (e) { if (e.key === 'Tab') e.preventDefault(); });</script>`;
const AFTER = `<p>${button('After', 'id="after"')}</p>`;
const SHADOW = `<x-tool></x-tool><script>customElements.define('x-tool', class extends HTMLElement {
constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(three)}; } });</script>`;

// The documents shown in the frames.
const INNER = {
  three,
  held: `${three}${hold('two')}`,
  date: `<input type="date" aria-label="Day"> ${button('Two')}`,
  'date-held': `<input id="day" type="date" aria-label="Day"> ${button('Two')}${hold('day')}`,
  nested: `<iframe title="Inner" src="three.html" width="500" height="60"></iframe> ${button('Out')}`,
  'nested-held': `<iframe title="Inner" src="held.html" width="500" height="60"></iframe> ${button('Out')}`,
  shadow: SHADOW,
  // Content of a frame is not judged: a button with no focus look after one that has it, and a control for the pointer alone.
  unjudged: `${button('One')} ${button('Two', 'class="bare"')} <span role="button">Pointer only</span>`,
  bare: `${button('One', 'class="bare"')} ${button('Two', 'class="bare"')}`,
  // The frame takes itself away, or loads again, while Tab is inside it.
  removed: `${three}<script>document.getElementById('two').addEventListener('focus', function () { parent.document.getElementById('f').remove(); });</script>`,
  navigated: `${three}<script>if (location.search === '') document.getElementById('two').addEventListener('focus', function () { location.search = '?again'; });</script>`,
};

const frame = (src, style = '') => `<iframe id="f" title="Frame" src="${src}" width="600" height="90" ${style}></iframe>`;
const between = (src, style) => `<p>${button('Before', 'id="before"')}</p>${frame(src, style)}${AFTER}`;

const trapped = ['KEYBOARD-TRAP - screen NAME body > iframe#f', 'KEYBOARD-UNREACHABLE - screen NAME body > p:nth-child(3) > button#after'];
const tabs = (n) => Array.from({ length: n }, () => ({ press: 'Tab' }));

// [name, fact ids, document of the frame, steps, the expected lines with NAME for the screen id, the style of the iframe, also
// from another origin]
const SCREENS = [
  ['three', 'UI-WA-81', 'three', [], [], '', true],
  ['held', 'UI-WA-81', 'held', [], trapped, '', true],
  ['nested', 'UI-WA-81 UI-WA-82', 'nested', [], [], '', true],
  ['nested-held', 'UI-WA-81', 'nested-held', [], trapped, '', true],
  ['shadow', 'UI-WA-81 UI-WA-77', 'shadow', [], [], '', true],
  ['date', 'UI-WA-81 UI-WA-73', 'date', [], [], '', true],
  ['date-held', 'UI-WA-81 UI-WA-73', 'date-held', [], trapped, '', false],
  // The walk starts in place on the first button of the frame.
  ['started-inside', 'UI-WA-82 UI-WA-69', 'three', tabs(2), [], '', true],
  ['unjudged', 'UI-WA-82', 'unjudged', [], [], '', true],
  ['bare', 'UI-WA-82', 'bare', [], ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > iframe#f'], 'style="outline:none"', true],
  // The focus falls to `body`, as for any element that takes itself away; the walk goes on without the frame and does not fail.
  ['removed', 'UI-WA-82', 'removed', [], ['KEYBOARD-UNREACHABLE - screen NAME body > p:nth-child(3) > button#after'], '', false],
  ['navigated', 'UI-WA-82', 'navigated', [], [], '', true],
];

// A native modal that Tab goes round: the walk starts on its first button and ends back on it.
const dialog = (src) => `${button('Open', 'id="open"')}<dialog aria-label="Player">${button('First', 'autofocus')}${frame(src)}${AFTER}</dialog>
<script>document.getElementById('open').addEventListener('click', function () { document.querySelector('dialog').showModal(); });</script>`;

// [name, fact ids, body (ROOT is the tag of the element root, SRC the address of the frame), document of the frame, the
// expected lines without component, element and state]
const modal = (rest) => `<div ROOT><div role="dialog" aria-modal="true" aria-label="Player">${frame('SRC')}${rest}</div></div>`;
const STORIES = [
  ['three', 'UI-WA-81', `<div ROOT>${frame('SRC')}${AFTER}</div>`, 'three', []],
  ['held', 'UI-WA-81', `<div ROOT>${frame('SRC')}${AFTER}</div>`, 'held', ['KEYBOARD-TRAP div:nth-child(1) > iframe#f', 'KEYBOARD-UNREACHABLE div:nth-child(1) > p:nth-child(2) > button#after']],
  ['modal', 'UI-WA-81 UI-WA-62', modal(` ${button('Two', 'class="bare"')}`), 'three',
    ['KEYBOARD-FOCUS-NOT-VISIBLE div:nth-child(1) > div:nth-child(1) > button:nth-child(2)']],
];

async function frameCases(repo, rootAttr) {
  const tooling = path.join(repo, 'stack', 'ui', 'tooling');
  const { createDriver, resultLines } = require(path.join(tooling, 'ui-a11y-core.cjs'));
  const dir = tmp('ui-a11y-frame');
  for (const [name, body] of Object.entries(INNER)) put(dir, `${name}.html`, html(name, body));
  const server = await require(path.join(tooling, 'ui-browser.cjs')).serveStatic(dir);
  const app = server.url.replace('127.0.0.1', 'localhost');
  let driver = null;
  const keyboardLines = (lines) => lines.filter((l) => !l.startsWith('AXE'));
  try {
    driver = await createDriver({ name: 'frame-cases', rootAttr, storyAttrs: { ds: 'data-ds-id', state: 'data-state' } }, { viewport: { width: 800, height: 600 }, storybookDir: dir, appOrigin: app });
    const screen = async (name, facts, body, steps, expected, selector) => {
      put(dir, `${name}-page.html`, html(name, body));
      const state = { id: name, screen: name, state: null, path: `/${name}-page.html`, steps, setup: null, dialog: selector, allowEmpty: false };
      // A walk that throws is a failed case of its own, so the cases after it still run.
      const result = await driver.checkScreen(app, state).catch((e) => ({ failed: e.message.split('\n')[0] }));
      const got = result.failed !== undefined ? [`SCREEN-FAILED ${result.failed}`] : keyboardLines(resultLines(`- screen ${name}`, result, state));
      eq(`${facts} frame ${selector === undefined ? 'screen' : 'dialog'} ${name}: its keyboard and dialog findings`, JSON.stringify(expected.map((l) => l.replace('NAME', name)).sort()), JSON.stringify(got.sort()));
    };
    for (const [name, facts, inner, steps, expected, style, other] of SCREENS) {
      await screen(name, facts, between(`${inner}.html`, style), steps, expected);
      if (other) await screen(`${name}-other`, facts, between(`${server.url}/${inner}.html`, style), steps, expected);
    }
    for (const [name, src] of [['dialog', 'three.html'], ['dialog-other', `${server.url}/three.html`], ['dialog-nested', 'nested.html']]) {
      await screen(name, 'UI-WA-81 UI-WA-82 UI-WA-35', dialog(src), [{ click: '#open' }], [], 'dialog');
    }
    // A story is a file, so its frame is of another origin.
    for (const [name, facts, body, inner, expected] of STORIES) {
      put(dir, `story-${name}.html`, html(name, body.replace('ROOT', `${rootAttr}="DS-BTN@1"`).replace('SRC', `${server.url}/${inner}.html`)));
      const result = await driver.checkUrl(pathToFileURL(path.join(dir, `story-${name}.html`)).href, 'DS-BTN').catch((e) => ({ failed: e.message.split('\n')[0] }));
      const prefix = ` story DS-BTN ${name} `;
      const lines = () => keyboardLines(resultLines(prefix.trim(), result)).map((l) => l.replace(prefix, ' '));
      const got = result === null ? ['NO-ROOT'] : result.failed !== undefined ? [`FAILED ${result.failed}`] : lines();
      eq(`${facts} frame story ${name}: its keyboard findings`, JSON.stringify(expected.slice().sort()), JSON.stringify(got.sort()));
    }
  } finally {
    await server.close();
    if (driver !== null) await driver.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { frameCases };
