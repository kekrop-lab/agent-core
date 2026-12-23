// tests/lib/ui-a11y-modal-browser.cjs — the modal stories of the keyboard walk (UI-WA-60..65) in a real browser, shared by
// tests/lib/ui-web-a11y-browser-cases.cjs and ui-rn-a11y-browser-cases.cjs, which pass their root attribute. Each page is one
// story, checked by the driver of the shared engine the way a story is (dialog mode is chosen by the page, not by the caller).
// Only the keyboard and dialog lines are compared; the axe lines are not the subject. The dialog screens of UI-WA-75 run here
// too, on the same driver, so both gates check them.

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

// A date input before the last control, which has no focus look: the finding shows that the walk got past the inner stops of the
// input and judged it.
const dated = '<style>#last:focus,#last:focus-visible{outline:none}</style><input type="date" aria-label="Day"> <button id="last" type="button">Two</button>';
STORIES.push(
  ['date-in-story', 'UI-WA-73 UI-WA-74', `<div ROOT>${dated}</div>`, ['KEYBOARD-FOCUS-NOT-VISIBLE']],
  ['date-in-modal', 'UI-WA-73 UI-WA-74', `<div ROOT><div role="dialog" aria-modal="true">${dated}</div></div>`, ['KEYBOARD-FOCUS-NOT-VISIBLE']],
);

// Screens with a `dialog` opened by a step (UI-WA-75): a native modal lets Tab reach `body` after its last control and comes
// back. Each page shows its dialog from #open.
const opened = (inner, call, script) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Dialog</title><style>#host:has(dialog[open]){min-height:8px}#dim:focus,#dim:focus-visible{outline:none}</style></head><body>
<button id="open" type="button">Open</button>
${inner}
<script>var d = document.querySelector('dialog, [role=dialog]');
document.getElementById('open').addEventListener('click', function () { ${call} });
${script || ''}</script>
</body></html>
`;
const native = (content, script) => opened(`<div id="host"><dialog aria-label="Names">${content}</dialog></div>`, 'd.showModal();', script);
const onLastTab = (lines) => `document.getElementById('last').addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); ${lines} } });`;
const ESCAPED = 'DIALOG-FOCUS-ESCAPED - screen NAME body';
const IN_HOST = 'body > div#host > dialog:nth-child(1)';

// [name, page, dialog selector, the expected lines with NAME for the screen id]
const DIALOGS = [
  ['two-buttons', native(buttons), 'dialog', []],
  ['date-last', native('<button type="button">One</button> <input type="date" aria-label="Day">'), 'dialog', []],
  ['date-only', native('<input type="date" aria-label="Day">'), 'dialog', []],
  ['wrapping-element', native(buttons), '#host', []],
  ['inner-element', native(`<div id="content">${buttons}</div>`), '#content', []],
  ['no-look', native('<button type="button">One</button> <button id="dim" type="button">Two</button>'), 'dialog', [`KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME ${IN_HOST} > button#dim`]],
  // The script holds focus on the page for good; in the next one it closes the dialog first, which is no native modal any more.
  ['held-on-page', native(buttons, `${onLastTab('e.target.blur();')} document.addEventListener('keydown', function (e) { if (e.key === 'Tab' && document.activeElement === document.body) e.preventDefault(); });`), 'dialog', [ESCAPED]],
  ['closed-to-opener', native(buttons, onLastTab("d.close(); document.getElementById('open').focus();")), 'dialog', ['DIALOG-FOCUS-ESCAPED - screen NAME body > button#open']],
  ['same-modal-outside', native('<div id="content"><button type="button">One</button></div><button id="more" type="button">More</button>'), '#content', [`DIALOG-FOCUS-ESCAPED - screen NAME ${IN_HOST} > button#more`]],
  ['role-dialog', opened(`<div role="dialog" aria-label="Names" hidden>${buttons}</div>`, "d.hidden = false; document.getElementById('first').focus(); document.getElementById('open').hidden = true;", "document.addEventListener('keydown', function (e) { if (e.key === 'Escape') d.hidden = true; });"), '[role=dialog]', [ESCAPED]],
  ['dialog-open', opened(`<dialog aria-label="Names">${buttons}</dialog>`, "d.setAttribute('open', ''); document.getElementById('first').focus(); document.getElementById('open').hidden = true;", "document.addEventListener('keydown', function (e) { if (e.key === 'Escape') d.removeAttribute('open'); });"), 'dialog', [ESCAPED]],
  ['dialog-shown', opened(`<dialog aria-label="Names">${buttons}</dialog>`, "d.show(); document.getElementById('open').hidden = true;", "document.addEventListener('keydown', function (e) { if (e.key === 'Escape') d.close(); });"), 'dialog', [ESCAPED]],
  // The Escape press after the walk still sees a dialog that does not close.
  ['not-closed', native(buttons, "d.addEventListener('cancel', function (e) { e.preventDefault(); });"), 'dialog', [`DIALOG-ESCAPE-NOT-CLOSED - screen NAME ${IN_HOST}`]],
];

async function dialogScreens(repo, driver, dir) {
  const tooling = path.join(repo, 'stack', 'ui', 'tooling');
  const { resultLines } = require(path.join(tooling, 'ui-a11y-core.cjs'));
  for (const [name, html] of DIALOGS) put(dir, `${name}.html`, html);
  const server = await require(path.join(tooling, 'ui-browser.cjs')).serveStatic(dir);
  try {
    for (const [name, , dialog, expected] of DIALOGS) {
      const screen = { id: name, screen: name, state: null, path: `/${name}.html`, steps: [{ click: '#open' }], setup: null, dialog, allowEmpty: false };
      const result = await driver.checkScreen(server.url, screen);
      const got = result.failed !== undefined ? [`SCREEN-FAILED ${result.failed}`] : resultLines(`- screen ${name}`, result, screen).filter((l) => !l.startsWith('AXE'));
      eq(`UI-WA-75 UI-WA-36 UI-RNA-40 dialog screen ${name}: its keyboard and dialog findings`, JSON.stringify(expected.map((l) => l.replace('NAME', name))), JSON.stringify(got));
    }
  } finally {
    await server.close();
  }
}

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
    await dialogScreens(repo, driver, dir);
  } finally {
    await driver.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { modalCases };
