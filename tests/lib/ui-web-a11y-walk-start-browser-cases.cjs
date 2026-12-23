// tests/lib/ui-web-a11y-walk-start-browser-cases.cjs — the walk that starts where the steps left the focus and the native controls with inner Tab stops
// (UI-WA-69..74) through the real command of stack/ui-web.
// Run by tests/ui-web-a11y-walk-start-browser.test.sh. The shared helpers are tests/lib/ui-a11y-browser-harness.cjs.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of
// the layer (UI_WEB_A11Y_REQUIRE_BROWSER / UI_RN_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

const { check, eq, tmp, put } = require('./ui-assert.cjs');
const { fs, path, WEB, serveStatic, command, page, browserCases } = require('./ui-a11y-browser-harness.cjs');

const fx = WEB.fx;
const node = command(WEB);

// A non-modal dropdown that closes when focus leaves it for an element outside it (UI-WA-69, UI-WA-70). The button that opens it
// keeps the focus of the click, so a walk that first moves focus to the document start closes the dropdown before its first Tab.
// `bare` names the buttons without a focus look, `gone` removes the dropdown from the DOM instead of hiding it, `lead` and
// `tail` add a pair of buttons that hold Tab for good, before the dropdown or after it. `strict` closes it also when focus goes
// nowhere (`relatedTarget === null`), so a walk that lets the page see the blur of a judgement closes it (UI-WA-71).
function dropdownPage({ bare = [], gone = false, lead = false, tail = false, strict = false } = {}) {
  const trap = (name) => `<p><button id="${name}1" type="button">${name} 1</button> <button id="${name}2" type="button">${name} 2</button></p>
<script>(function () { var a = document.getElementById('${name}1'), b = document.getElementById('${name}2');
a.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); b.focus(); } });
b.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); a.focus(); } }); })();</script>`;
  const style = bare.map((id) => `#${id}:focus,#${id}:focus-visible{outline:none}`).join('');
  return page('Dropdown', `<h1 id="title">Dropdown</h1>
${lead ? trap('lead') : ''}
<p><button id="before" type="button">Before</button></p>
<div id="menu"><button id="toggle" type="button">Menu</button>
<div id="list" hidden><button id="one" type="button">One</button> <button id="two" type="button">Two</button></div></div>
${tail ? trap('tail') : '<p><button id="after" type="button">After</button></p>'}
<script>
var menu = document.getElementById('menu'), list = document.getElementById('list');
document.getElementById('toggle').addEventListener('click', function () { list.hidden = false; });
menu.addEventListener('focusout', function (e) {
  if (${strict ? '' : 'e.relatedTarget === null || '}menu.contains(e.relatedTarget)) return;
  ${gone ? 'setTimeout(function () { list.remove(); }, 0);' : 'list.hidden = true;'}
});
</script>`, style);
}
const DROPDOWN_PAGES = {
  'menu.html': dropdownPage(),
  'menu-two.html': dropdownPage({ bare: ['two'] }),
  'menu-toggle.html': dropdownPage({ bare: ['toggle'] }),
  'menu-before.html': dropdownPage({ bare: ['before'] }),
  'menu-gone.html': dropdownPage({ gone: true }),
  'menu-tail.html': dropdownPage({ tail: true }),
  'menu-lead.html': dropdownPage({ lead: true }),
  'menu-strict.html': dropdownPage({ strict: true }),
  'menu-strict-two.html': dropdownPage({ strict: true, bare: ['two'] }),
  // The focus look of #own is a class its own listeners set and remove: with the page not seeing the blur the two captures are
  // equal, and only the comparison the page sees shows the look (UI-WA-71).
  'own-look.html': page('Own look', `<p><button id="first" type="button">First</button> <button id="own" type="button">Own look</button></p>
<script>
var own = document.getElementById('own');
own.addEventListener('focus', function () { own.classList.add('ring'); });
own.addEventListener('blur', function () { own.classList.remove('ring'); });
</script>`, '#own{outline:none}#own.ring{outline:3px solid #00f}'),
  // Nothing interactive; a click leaves the focus on a container.
  'box.html': page('Box', '<div id="box" tabindex="-1">Only text</div>'),
};

// A dropdown that CSS alone keeps open while focus is inside it (`:focus-within`, UI-WA-71), with no script at all.
function withinPage(bare = [], shown = '#l{display:none}#m:focus-within #l{display:block}') {
  const style = bare.map((id) => `#${id}:focus,#${id}:focus-visible{outline:none}`).join('');
  return page('Within', `<div id="m"><button id="toggle" type="button">Menu</button>
<div id="l"><button id="one" type="button">One</button> <button id="two" type="button">Two</button> <button id="three" type="button">Three</button></div></div>
<p><button id="after" type="button">After</button></p>`, `${shown}${style}`);
}
// A custom element whose open shadow root holds a menu: the walk goes through it (UI-WA-77) and starts in place there.
// `menu` is the markup of the shadow root, `script` what wires it.
function shadowPage(menu, script = '') {
  return page('Shadow', `<x-menu id="x"></x-menu>
<p><button id="after" type="button">After</button></p>
<script>
customElements.define('x-menu', class extends HTMLElement {
  connectedCallback() {
    var root = this.attachShadow({ mode: 'open' });
    root.innerHTML = ${JSON.stringify(menu)};
    var host = this;
    ${script}
  }
});
</script>`);
}
const WITHIN_PAGES = {
  'within.html': withinPage(),
  'within-two.html': withinPage(['two']),
  // Shown with a transition: right after focus comes back the menu is still at its start, and `visibility` still hidden. The gate
  // switches transitions off (ui-determinism.js), so only one that outranks that rule, as in `within-forced`, still runs.
  'within-fade.html': withinPage(['two', 'three'], '#l{visibility:hidden;opacity:0;transition:all .3s}#m:focus-within #l{visibility:visible;opacity:1}'),
  'within-forced.html': withinPage(['two', 'three'], '#l{visibility:hidden;opacity:0;transition:visibility .3s,opacity .3s!important}#m:focus-within #l{visibility:visible;opacity:1}'),
  'shadow-within.html': shadowPage('<style>button{font:16px sans-serif;padding:6px 12px}#l{display:none}:host(:focus-within) #l{display:block}</style><button id="toggle" type="button">Menu</button><div id="l"><button type="button">One</button> <button type="button">Two</button></div>'),
  // Opened by the click and closed when focus leaves the element: the walk starts in place, so the menu is open for it.
  'shadow-click.html': shadowPage('<style>button{font:16px sans-serif;padding:6px 12px}</style><button id="toggle" type="button">Menu</button><div id="l" hidden><button type="button">One</button> <button type="button">Two</button></div>',
    "var list = root.getElementById('l'); root.getElementById('toggle').addEventListener('click', function () { list.hidden = false; }); host.addEventListener('focusout', function (e) { if (e.relatedTarget !== null && !host.contains(e.relatedTarget)) list.hidden = true; });"),
  // The steps leave the focus on a control in the middle of a popover: the first leg closes it, so the controls before the
  // start are closed when the second leg passes (UI-WA-70).
  'popover.html': page('Popover', `<p><button id="open" type="button">Open</button></p>
<div id="pop" hidden><button id="prev" type="button">Previous</button> <button id="next" type="button">Next</button> <button id="day" type="button">Day</button> <button id="ok" type="button">OK</button></div>
<p><button id="after" type="button">After</button></p>
<script>
var pop = document.getElementById('pop');
document.getElementById('open').addEventListener('click', function () { pop.hidden = false; document.getElementById('day').focus(); });
pop.addEventListener('focusout', function (e) { if (e.relatedTarget !== null && !pop.contains(e.relatedTarget)) pop.hidden = true; });
</script>`),
  // The ring of the input is drawn by its wrapper through :focus-within, inside a dropdown that closes on every focusout without a
  // target inside it: only removing the focus altogether, unseen, shows the look (UI-WA-71).
  'wrapped.html': page('Wrapped', `<div id="menu"><button id="toggle" type="button">Menu</button>
<div id="list" hidden><span class="wrap"><input id="q" type="text" aria-label="Query"></span> <button id="two" type="button">Two</button></div></div>
<p><button id="after" type="button">After</button></p>
<script>
var menu = document.getElementById('menu'), list = document.getElementById('list');
document.getElementById('toggle').addEventListener('click', function () { list.hidden = false; });
menu.addEventListener('focusout', function (e) { if (!menu.contains(e.relatedTarget)) list.hidden = true; });
</script>`, '.wrap{display:inline-block}.wrap:focus-within{outline:3px solid #00f}#q:focus,#q:focus-visible{outline:none}'),
};

// The native controls with inner Tab stops (UI-WA-73), each between two buttons: the active element stays the control while Tab
// moves through its parts. `datetime-local` with step="0.001" has the most stops of them. The media source is one second of
// silence, so that `video` and `audio` show all their buttons.
const SILENCE = (() => {
  const b = Buffer.alloc(44 + 8000, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + 8000, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(8000, 40);
  return `data:audio/wav;base64,${b.toString('base64')}`;
})();
const nativeControls = {
  date: '<input id="c" type="date" aria-label="Value">',
  time: '<input id="c" type="time" aria-label="Value">',
  'datetime-local': '<input id="c" type="datetime-local" aria-label="Value">',
  month: '<input id="c" type="month" aria-label="Value">',
  week: '<input id="c" type="week" aria-label="Value">',
  'datetime-precise': '<input id="c" type="datetime-local" step="0.001" aria-label="Value">',
  video: `<video id="c" controls width="640" src="${SILENCE}"></video>`,
  audio: `<audio id="c" controls src="${SILENCE}"></audio>`,
};
const between = (control) => `<p><button type="button">Before</button></p>\n<p>${control}</p>\n<p><button id="after" type="button">After</button></p>`;
const NATIVE_PAGES = Object.fromEntries(Object.entries(nativeControls).map(([name, control]) => [`native-${name}.html`, page(name, between(control))]));
// A date input that really holds Tab stays a trap; a dialog with a date input before its last control, which has no focus look.
NATIVE_PAGES['native-held.html'] = page('Held', `${between(nativeControls.date)}
<script>document.getElementById('c').addEventListener('keydown', function (e) { if (e.key === 'Tab') e.preventDefault(); });</script>`);
NATIVE_PAGES['native-dialog.html'] = page('Date dialog', `<button id="open" type="button">Open</button>
<div id="dialog" role="dialog" aria-label="Dates" hidden>${nativeControls.date} <button id="ok" type="button">OK</button></div>
<script>var d = document.getElementById('dialog');
document.getElementById('open').addEventListener('click', function () { d.hidden = false; document.getElementById('c').focus(); });
d.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') d.hidden = true;
  if (e.key === 'Tab' && e.target.id === 'ok') { e.preventDefault(); document.getElementById('c').focus(); }
});</script>`, '#ok:focus,#ok:focus-visible{outline:none}');

async function cases() {
  const root = fx.project();
  put(root, 'skip.txt', 'ui-web-screenshots: skipped (no affected element)\n');
  const pages = tmp('ui-web-a11y-walk-start');
  const server = await serveStatic(pages);
  try {
    // UI-WA-69, UI-WA-70: the walk of a state starts where its steps left the focus, then covers the page from its start.
    for (const [n, html] of Object.entries(Object.assign({}, DROPDOWN_PAGES, WITHIN_PAGES))) put(pages, n, html);
    const open = [{ click: '#toggle' }];
    put(root, '.claude/ui-web.json', {
      screens: [
        ...['menu', 'menu-two', 'menu-toggle', 'menu-before', 'menu-gone', 'menu-tail', 'menu-lead'].map((id) => ({ id, path: `/${id}.html`, steps: open })),
        { id: 'on-body', path: '/menu-before.html', steps: [{ click: '#title' }] },
        { id: 'box', path: '/box.html', steps: [{ click: '#box' }] },
        { id: 'menu-strict', path: '/menu-strict.html', steps: open },
        { id: 'menu-strict-two', path: '/menu-strict-two.html', steps: open },
        { id: 'own-look', path: '/own-look.html', steps: [{ click: '#first' }] },
        { id: 'within', path: '/within.html', steps: open },
        { id: 'within-two', path: '/within-two.html', steps: open },
        { id: 'within-fade', path: '/within-fade.html', steps: open },
        { id: 'within-forced', path: '/within-forced.html', steps: open },
        { id: 'shadow-within', path: '/shadow-within.html', steps: open },
        { id: 'shadow-click', path: '/shadow-click.html', steps: open },
        { id: 'popover', path: '/popover.html', steps: [{ click: '#open' }] },
        { id: 'wrapped', path: '/wrapped.html', steps: open },
      ],
    });
    const walked = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-walk')], { UI_WEB_APP_URL: server.url });
    eq('UI-WA-69 UI-WA-70 the dropdown is still open for the walk, both legs judge, a trap in either is reported (exit)', 1, walked.status);
    eq('UI-WA-69 UI-WA-70 UI-WA-71 UI-WA-72 the findings of the walks that start where the steps left the focus, exactly', [
      'KEYBOARD-EMPTY - screen box',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen menu-before body > p:nth-child(2) > button#before',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen menu-strict-two body > div#menu > div#list > button#two',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen menu-toggle body > div#menu > button#toggle',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen menu-two body > div#menu > div#list > button#two',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen on-body body > p:nth-child(2) > button#before',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen within-fade body > div#m > div#l > button#three',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen within-fade body > div#m > div#l > button#two',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen within-forced body > div#m > div#l > button#three',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen within-forced body > div#m > div#l > button#two',
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen within-two body > div#m > div#l > button#two',
      'KEYBOARD-TRAP - screen menu-lead body > p:nth-child(2) > button#lead2',
      'KEYBOARD-TRAP - screen menu-tail body > p:nth-child(4) > button#tail2',
      'KEYBOARD-UNREACHABLE - screen menu-lead body > p:nth-child(4) > button#before',
      'KEYBOARD-UNREACHABLE - screen menu-tail body > p:nth-child(2) > button#before',
    ].join('\n'), walked.stdout.trim());

    // UI-WA-73, UI-WA-74: Tab through the parts of a native control is no revisit.
    for (const [n, html] of Object.entries(NATIVE_PAGES)) put(pages, n, html);
    put(root, '.claude/ui-web.json', {
      screens: [
        ...Object.keys(nativeControls).map((name) => ({ id: `native-${name}`, path: `/native-${name}.html` })),
        { id: 'native-filled', path: '/native-date.html', steps: [{ fill: '#c', value: '2026-01-31' }] },
        { id: 'native-held', path: '/native-held.html' },
        { id: 'native-dialog', path: '/native-dialog.html', steps: [{ click: '#open' }], dialog: '#dialog' },
      ],
    });
    const native = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-native')], { UI_WEB_APP_URL: server.url });
    eq('UI-WA-73 UI-WA-74 native controls with inner stops are walked through, a held one is a trap, a dialog judges the control after one', [
      'KEYBOARD-FOCUS-NOT-VISIBLE - screen native-dialog body > div#dialog > button#ok',
      'KEYBOARD-TRAP - screen native-held body > p:nth-child(2) > input#c',
      'KEYBOARD-UNREACHABLE - screen native-held body > p:nth-child(3) > button#after',
    ].join('\n'), native.stdout.trim());

  } finally {
    await server.close();
  }
}

browserCases(WEB, cases, 'a walk starts where the steps left the focus and native controls with inner stops are walked through');
