// tests/lib/ui-a11y-modal-browser.cjs — the modal stories of the keyboard walk (UI-WA-60..65) in a real browser, shared by
// tests/lib/ui-web-a11y-browser-cases.cjs and ui-rn-a11y-browser-cases.cjs, which pass their root attribute. Each page is one
// story, checked by the driver of the shared engine the way a story is (dialog mode is chosen by the page, not by the caller).
// Only the keyboard and dialog lines are compared; the axe lines are not the subject.

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { tmp, put, eq } = require('./ui-assert.cjs');

// A focus guard as focus-trap libraries and react-native-web write one: tabindex="0", passing focus on as soon as it gets it.
const guard = (to) => `<div tabindex="0" onfocus="document.getElementById('${to}').focus()"></div>`;
const buttons = '<button id="first" type="button">One</button> <button id="last" type="button">Two</button>';
// A trap with no guard: Tab wraps between the two buttons by a key handler.
const keyTrap = `<script>var f = document.getElementById('first'), l = document.getElementById('last');
f.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); l.focus(); } });
l.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); f.focus(); } });</script>`;

// [name, fact ids, body (ROOT is the tag of the element root), the expected lines without component, element and state]
const STORIES = [
  ['guards-inside', 'UI-WA-60 UI-WA-62 UI-WA-64', `<div ROOT><div role="dialog" aria-modal="true">${guard('last')}${buttons}${guard('first')}</div></div>`, []],
  ['modal-wraps-root', 'UI-WA-60 UI-WA-61 UI-WA-64 UI-WA-65', `${guard('last')}<div role="dialog" aria-modal="true"><div ROOT>${buttons}</div></div>${guard('first')}`, []],
  ['no-trap', 'UI-WA-63 UI-WA-65', `<div ROOT><div role="dialog" aria-modal="true">${buttons}</div></div>`, []],
  ['wraps-root-no-trap', 'UI-WA-61 UI-WA-65', `<div role="dialog" aria-modal="true"><button type="button">Close</button><div ROOT>${buttons}</div></div>`, []],
  ['non-modal-trap', 'UI-WA-11 UI-WA-60', `<div ROOT><div role="dialog">${buttons}</div></div>${keyTrap}`, ['KEYBOARD-TRAP']],
  ['unreachable-inside', 'UI-WA-10 UI-WA-61', `<div ROOT><div role="dialog" aria-modal="true">${buttons}<span role="button">Pointer only</span></div></div>${keyTrap}`, ['KEYBOARD-UNREACHABLE']],
  // A tabindex="0" element behind a native modal dialog cannot take focus, while the walk ends with focus on a button: it
  // passed nothing on and is no guard.
  ['cannot-take-focus', 'UI-WA-10 UI-WA-64', `<div ROOT><div tabindex="0">Behind</div><dialog id="native">${buttons}</dialog></div><script>var d = document.getElementById('native'); d.addEventListener('cancel', function (e) { e.preventDefault(); }); d.showModal();</script>${keyTrap}`, ['KEYBOARD-UNREACHABLE', 'KEYBOARD-TRAP']],
  ['leak', 'UI-WA-63', `<div ROOT><div role="dialog" aria-modal="true">${guard('last')}${buttons}</div></div><button id="after" type="button">Behind</button>`, ['DIALOG-FOCUS-ESCAPED']],
];

async function modalCases(repo, rootAttr) {
  const { createDriver, resultLines, signature } = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
  const dir = tmp('ui-a11y-modal');
  const driver = await createDriver({ name: 'modal-cases', rootAttr, storyAttrs: { ds: 'data-ds-id', state: 'data-state' } }, { viewport: { width: 800, height: 600 }, storybookDir: dir });
  try {
    for (const [name, facts, body, expected] of STORIES) {
      put(dir, `${name}.html`, `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${name}</title></head><body>\n${body.replace('ROOT', `${rootAttr}="DS-BTN@1"`)}\n</body></html>\n`);
      const result = await driver.checkUrl(pathToFileURL(path.join(dir, `${name}.html`)).href, 'DS-BTN');
      const got = result === null ? ['NO-ROOT'] : resultLines(`story DS-BTN ${name}`, result).map(signature).filter((s) => !s.startsWith('AXE'));
      eq(`${facts} modal story ${name}: its keyboard and dialog findings`, JSON.stringify(expected), JSON.stringify(got));
    }
  } finally {
    await driver.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { modalCases };
