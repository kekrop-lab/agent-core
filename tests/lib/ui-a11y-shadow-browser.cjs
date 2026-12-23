// tests/lib/ui-a11y-shadow-browser.cjs — the keyboard walk through open shadow roots (UI-WA-77..80) in a real browser, run by
// tests/lib/ui-web-a11y-browser-cases.cjs. Each page is checked by the driver of the shared engine as a screen, a story or a
// dialog screen; the axe lines are not the subject, only the keyboard and dialog lines are compared, targets included.

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { tmp, put, eq } = require('./ui-assert.cjs');

const STYLE = '<style>button,input{font:16px sans-serif;padding:6px 12px}.bare:focus,.bare:focus-visible{outline:none}</style>';
// A custom element with a shadow root that holds `markup`; `script` runs with `root` and `host` in scope.
const define = (tag, markup, { mode = 'open', delegates = false, script = '' } = {}) => `<script>customElements.define('${tag}', class extends HTMLElement {
constructor() { super(); var root = this.attachShadow({ mode: '${mode}', delegatesFocus: ${delegates} }); var host = this; root.innerHTML = ${JSON.stringify(STYLE + markup)}; ${script} } });</script>`;
const button = (name, attrs = '') => `<button type="button" ${attrs}>${name}</button>`;
const three = `${button('One')} ${button('Two')} ${button('Three')}`;
const AFTER = `<p>${button('After', 'id="after"')}</p>`;

// Tab from #from goes to #to, past what lies between them.
const jump = (from, to) => `<script>document.getElementById('${from}').addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); document.getElementById('${to}').focus(); } });</script>`;

// A menu in a shadow root that is open while the host holds focus (`within`), or opened by a click and closed when focus moves
// to anything but a button of the menu (`strict`: the temporary element of the gate would close it, if it were seen).
const withinMenu = (two = '') => `<x-menu></x-menu>${AFTER}${define('x-menu', `<style>#l{display:none}:host(:focus-within) #l{display:block}</style>${button('Menu', 'id="toggle"')}<div id="l">${button('One')} ${button('Two', two)}</div>`)}`;
const strictMenu = `<x-menu></x-menu>${AFTER}${define('x-menu', `<div id="m">${button('Menu', 'id="toggle"')}<div id="l" hidden>${button('One')} ${button('Two', 'class="bare"')}</div></div>`, {
  script: "var m = root.getElementById('m'), l = root.getElementById('l'); root.getElementById('toggle').addEventListener('click', function () { l.hidden = false; }); m.addEventListener('focusout', function (e) { if (e.relatedTarget === null || e.relatedTarget.localName !== 'button') l.hidden = true; });",
})}`;

const NESTED = `<x-outer></x-outer>${AFTER}${define('x-inner', `${button('Deep')} ${button('Bare', 'class="bare"')}`)}${define('x-outer', `${button('Top')}<x-inner></x-inner>`)}`;
const toolbar = (delegates) => `<div role="toolbar"><x-btn tabindex="0">Bold</x-btn><x-btn tabindex="-1">Italic</x-btn><x-btn tabindex="-1">Under</x-btn></div>${AFTER}${define('x-btn', '<button type="button"><slot></slot></button>', { delegates })}`;
const DATE =`<x-field></x-field>${AFTER}${define('x-field', `<input type="date" aria-label="Day"> ${button('Two', 'id="two" class="bare"')}`)}`;

// [name, fact ids, body, steps, the expected lines with NAME for the screen id]
const SCREENS = [
  ['controls', 'UI-WA-77', `<x-tool></x-tool>${AFTER}${define('x-tool', three)}`, [], []],
  ['nested', 'UI-WA-77 UI-WA-79', NESTED, [], ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-outer:nth-child(1) >> x-inner:nth-child(3) >> button:nth-child(3)']],
  ['unreachable', 'UI-WA-77 UI-WA-79', `<x-tool></x-tool>${AFTER}${define('x-tool', `<div>${button('One')} <span role="button">Pointer only</span></div>`)}`, [],
    ['KEYBOARD-UNREACHABLE - screen NAME body > x-tool:nth-child(1) >> div:nth-child(2) > span:nth-child(2)']],
  // Slotted content is listed once, with the path of the document; one button is slotted by name, one by default.
  ['slotted', 'UI-WA-78 UI-WA-79', `<x-card>${button('Named', 'slot="end" class="bare"')} ${button('Plain', 'class="bare" id="plain"')}</x-card>${AFTER}${define('x-card', `<div><slot></slot></div>${button('Own')}<div><slot name="end"></slot></div>`)}`, [],
    ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-card:nth-child(1) > button#plain', 'KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-card:nth-child(1) > button:nth-child(1)']],
  ['inert-host', 'UI-WA-78', `<x-tool inert></x-tool>${AFTER}${define('x-tool', three)}`, [], []],
  ['closed-root', 'UI-WA-77', `<x-tool></x-tool>${AFTER}${define('x-tool', button('One'), { mode: 'closed' })}`, [], []],
  // A button of the document and one of a shadow root with the same name: Tab goes past the radio of the shadow root, which the
  // radio of the document does not stand in for.
  ['radios', 'UI-WA-77 UI-WA-9', `<input type="radio" name="size" aria-label="S">${button('Go', 'id="go"')}<x-size></x-size>${AFTER}${define('x-size', '<input type="radio" name="size" aria-label="M">')}${jump('go', 'after')}`, [],
    ['KEYBOARD-UNREACHABLE - screen NAME body > x-size:nth-child(3) >> input:nth-child(2)']],
  ['date', 'UI-WA-73 UI-WA-77', DATE, [], ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-field:nth-child(1) >> button#two']],
  ['delegates', 'UI-WA-80', `<x-pair tabindex="0"></x-pair>${AFTER}${define('x-pair', `${button('One')} ${button('Two')}`, { delegates: true })}`, [], []],
  // Tab goes past the whole host: it is unreachable, and so are its controls.
  ['delegates-skipped', 'UI-WA-80', `${button('Go', 'id="go"')}<x-pair tabindex="0"></x-pair>${AFTER}${define('x-pair', button('One'), { delegates: true })}${jump('go', 'after')}`, [],
    ['KEYBOARD-UNREACHABLE - screen NAME body > x-pair:nth-child(2)', 'KEYBOARD-UNREACHABLE - screen NAME body > x-pair:nth-child(2) >> button:nth-child(2)']],
  // A roving tabindex: Tab skips the shadow root of a host with a negative tabindex, so its button is no candidate.
  ['toolbar', 'UI-WA-80', toolbar(false), [], []],
  ['toolbar-delegates', 'UI-WA-80', toolbar(true), [], []],
  // Nothing under such a host is one: its own tabindex, a nested root, slotted content and a delegating host change nothing.
  ['negative-host', 'UI-WA-78 UI-WA-80', `<x-off tabindex="-1">${button('Slotted')} ${button('Zero', 'tabindex="0"')}</x-off>${AFTER}${define('x-inner', button('Deep', 'tabindex="0"'))}${define('x-own', button('Own'), { delegates: true })}${define('x-off', `${button('In', 'tabindex="0"')}<x-inner></x-inner><x-own tabindex="0"></x-own><slot></slot>`)}`, [], []],
  // A slot with a negative tabindex takes what it shows out of the Tab order, but not the other controls of its root.
  ['negative-slot', 'UI-WA-78 UI-WA-80', `<x-card>${button('Slotted')}</x-card>${AFTER}${define('x-card', `<slot tabindex="-1"></slot>${button('Own', 'class="bare"')}`)}`, [],
    ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-card:nth-child(1) >> button:nth-child(3)']],
  // An ordinary ancestor with a negative tabindex excludes nothing, in a shadow root or outside one.
  ['negative-ordinary', 'UI-WA-80', `<div tabindex="-1">${button('Light', 'class="bare" id="light"')}</div><x-tool></x-tool>${AFTER}${define('x-tool', `<div tabindex="-1">${button('One', 'class="bare"')}</div>`)}`, [],
    ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > div:nth-child(1) > button#light', 'KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-tool:nth-child(2) >> div:nth-child(2) > button:nth-child(1)']],
  ['delegates-empty', 'UI-WA-80', `<x-none tabindex="0"></x-none>${AFTER}${define('x-none', '<span>Text</span>', { delegates: true })}`, [], ['KEYBOARD-UNREACHABLE - screen NAME body > x-none:nth-child(1)']],
  ['menu-within', 'UI-WA-69 UI-WA-77', withinMenu(), [{ click: '#toggle' }], []],
  ['menu-within-bare', 'UI-WA-69 UI-WA-77 UI-WA-79', withinMenu('class="bare"'), [{ click: '#toggle' }], ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-menu:nth-child(1) >> div#l > button:nth-child(2)']],
  // The judgement of One closes the menu when the focus is removed: the walk reopens it through the shadow root and reaches Two.
  ['menu-reopen', 'UI-WA-72 UI-WA-77', `<x-menu></x-menu>${AFTER}${define('x-menu', `<style>#l{display:none}:host(:focus-within) #l{display:block}</style>${button('Menu', 'id="toggle"')}<div id="l">${button('One', 'class="bare"')} ${button('Two', 'class="bare"')}</div>`)}`, [{ click: '#toggle' }],
    ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-menu:nth-child(1) >> div#l > button:nth-child(1)', 'KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-menu:nth-child(1) >> div#l > button:nth-child(2)']],
  // Items slotted by name: the element the gate puts beside one must be rendered by the same slot, or the menu closes.
  ['menu-slotted', 'UI-WA-71 UI-WA-78', `<x-menu>${button('One', 'slot="item"')} ${button('Two', 'slot="item"')}</x-menu>${AFTER}${define('x-menu', `<style>#l{display:none}:host(:focus-within) #l{display:block}</style>${button('Menu', 'id="toggle"')}<div id="l"><slot name="item"></slot></div>`)}`, [{ click: '#toggle' }], []],
  ['menu-strict', 'UI-WA-69 UI-WA-71 UI-WA-77', strictMenu, [{ click: '#toggle' }], ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-menu:nth-child(1) >> div#m > div#l > button:nth-child(2)']],
];

// A dialog inside a shadow root, shown by #open: native with its own buttons, native around a slot, or a scripted one.
const nativeDialog = (content, light = '') => `${button('Open', 'id="open"')}<x-modal>${light}</x-modal>${define('x-modal', `<dialog aria-label="Names">${content}</dialog>`)}
<script>document.getElementById('open').addEventListener('click', function () { document.querySelector('x-modal').shadowRoot.querySelector('dialog').showModal(); });</script>`;

// [name, fact ids, body, the expected lines]; the dialog selector is `dialog`.
const DIALOGS = [
  ['modal-buttons', 'UI-WA-75 UI-WA-77 UI-WA-78', nativeDialog(`${button('One')} ${button('Two')}`), []],
  ['modal-component', 'UI-WA-75 UI-WA-77', `${nativeDialog('<x-tool></x-tool>')}${define('x-tool', three)}`, []],
  ['modal-slotted', 'UI-WA-75 UI-WA-78', nativeDialog('<slot></slot>', `${button('One')} ${button('Two')}`), []],
  ['modal-bare', 'UI-WA-75 UI-WA-79', nativeDialog(`${button('One')} ${button('Two', 'class="bare"')}`), ['KEYBOARD-FOCUS-NOT-VISIBLE - screen NAME body > x-modal:nth-child(2) >> dialog:nth-child(2) > button:nth-child(2)']],
];

// [name, fact ids, body (ROOT is the tag of the element root), the expected lines without component, element and state]
const STORIES = [
  ['controls', 'UI-WA-77', `<div ROOT><x-tool></x-tool></div>${define('x-tool', three)}`, []],
  ['nested-host-root', 'UI-WA-77 UI-WA-79', `<x-outer ROOT></x-outer>${define('x-inner', button('Bare', 'class="bare"'))}${define('x-outer', `${button('Top')}<x-inner></x-inner>`)}`,
    ['KEYBOARD-FOCUS-NOT-VISIBLE x-outer:nth-child(1) >> x-inner:nth-child(3) >> button:nth-child(2)']],
  // A host that delegates focus is no focus guard and is reached through its buttons.
  ['delegates', 'UI-WA-64 UI-WA-80', `<div ROOT><x-pair tabindex="0"></x-pair></div>${define('x-pair', `${button('One')} ${button('Two')}`, { delegates: true })}`, []],
  // Focus leaves this modal: with the delegating host taken for a focus guard the exit would be a leak.
  ['delegates-modal', 'UI-WA-63 UI-WA-64 UI-WA-80', `<div ROOT><div role="dialog" aria-modal="true"><x-pair tabindex="0"></x-pair></div></div>${define('x-pair', `${button('One')} ${button('Two')}`, { delegates: true })}`, []],
  ['modal', 'UI-WA-60 UI-WA-61 UI-WA-77', `<div ROOT><x-sheet></x-sheet></div>${define('x-sheet', `<div role="dialog" aria-modal="true">${button('One')} ${button('Two', 'class="bare"')}</div>`)}`,
    ['KEYBOARD-FOCUS-NOT-VISIBLE div:nth-child(1) > x-sheet:nth-child(1) >> div:nth-child(2) > button:nth-child(2)']],
];

const html = (title, body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:24px}button{font:16px sans-serif;padding:6px 12px}.bare:focus,.bare:focus-visible{outline:none}</style></head><body>\n${body}\n</body></html>\n`;

async function shadowCases(repo, rootAttr) {
  const tooling = path.join(repo, 'stack', 'ui', 'tooling');
  const { createDriver, resultLines } = require(path.join(tooling, 'ui-a11y-core.cjs'));
  const dir = tmp('ui-a11y-shadow');
  const driver = await createDriver({ name: 'shadow-cases', rootAttr, storyAttrs: { ds: 'data-ds-id', state: 'data-state' } }, { viewport: { width: 800, height: 600 }, storybookDir: dir });
  const keyboardLines = (lines) => lines.filter((l) => !l.startsWith('AXE'));
  let server = null;
  try {
    server = await require(path.join(tooling, 'ui-browser.cjs')).serveStatic(dir);
    const screen = async (name, facts, body, steps, expected, dialog) => {
      put(dir, `${name}.html`, html(name, body));
      const state = { id: name, screen: name, state: null, path: `/${name}.html`, steps, setup: null, dialog, allowEmpty: false };
      // A walk that throws is a failed case of its own, so the cases after it still run.
      const result = await driver.checkScreen(server.url, state).catch((e) => ({ failed: e.message.split('\n')[0] }));
      const got = result.failed !== undefined ? [`SCREEN-FAILED ${result.failed}`] : keyboardLines(resultLines(`- screen ${name}`, result, state));
      eq(`${facts} shadow ${dialog === undefined ? 'screen' : 'dialog'} ${name}: its keyboard and dialog findings`, JSON.stringify(expected.map((l) => l.replace('NAME', name)).sort()), JSON.stringify(got.sort()));
    };
    for (const [name, facts, body, steps, expected] of SCREENS) await screen(name, facts, body, steps, expected);
    for (const [name, facts, body, expected] of DIALOGS) await screen(name, facts, body, [{ click: '#open' }], expected, 'dialog');
    for (const [name, facts, body, expected] of STORIES) {
      put(dir, `story-${name}.html`, html(name, body.replace('ROOT', `${rootAttr}="DS-BTN@1"`)));
      const result = await driver.checkUrl(pathToFileURL(path.join(dir, `story-${name}.html`)).href, 'DS-BTN').catch((e) => ({ failed: e.message.split('\n')[0] }));
      const prefix = ` story DS-BTN ${name} `;
      const lines = () => keyboardLines(resultLines(prefix.trim(), result)).map((l) => l.replace(prefix, ' '));
      const got = result === null ? ['NO-ROOT'] : result.failed !== undefined ? [`FAILED ${result.failed}`] : lines();
      eq(`${facts} shadow story ${name}: its keyboard findings`, JSON.stringify(expected), JSON.stringify(got));
    }
  } finally {
    if (server !== null) await server.close();
    await driver.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { shadowCases };
