// ui-a11y-fixtures.cjs — the pages the self-test of ui-a11y-core.cjs opens, for the web and the React Native gate (facts
// UI-WA-12, UI-WA-22, UI-WA-25, UI-WA-34, UI-RNA-4, UI-RNA-19, UI-RNA-39). Not a command: it is required. They are kept as text in this module and written to a
// scratch directory by the self-test, because a vendored HTML file would be stamped with a comment line by the bootstrap and a fixture
// must reach the consumer byte for byte.
//
//   broken.html        an element: an image without a text alternative (axe `image-alt`), a `role="button"` element
//                      with no tabindex (unreachable), a button whose focus style is removed (focus not visible) and
//                      a pair of buttons that moves focus between them on Tab and ignores Escape (a trap)
//   clean.html         an element: two controls the walk reaches, each with the browser's own focus ring
//   screen-broken.html a screen: a `Show` button whose click appends a button with no accessible name
//                      (axe `button-name`)
//   screen-clean.html  a screen with a link and a button, nothing wrong
//   screen-fill.html   a screen with a labelled text field; typing `typed` into it appends a button with no accessible
//                      name (the `fill` step)
//   dialog-*.html      a screen with an `Open dialog` button whose click shows `#dialog` (buttons OK and Cancel) and a button
//                      `After the dialog` behind it: -modal is correct (focus moves in, Tab wraps, Escape closes), -leak
//                      lets Tab leave to the button behind it, -no-focus never moves focus in, -stuck ignores Escape
//   dialog-start-no-ring.html  like -modal, but the first button has no focus style (judged when Tab returns to it)
//   dialog-container.html      a dialog with text only that focuses itself: nothing to tab to
//   screen-empty.html  a screen with text and nothing to tab to
//   setups             the two scripts of the `setup` screens, which run on screen-clean.html
//
// The attribute that tags the root element of an element page comes from the layer's profile (`data-ds` for the web,
// `data-testid` for React Native). The expected findings are the self-test's own constants (ui-a11y-core.cjs); changing a fixture so that it
// satisfies the checks instead of the expectation defeats the self-test (a11y.md#self-test).

'use strict';

const HEAD = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>%TITLE%</title>\n<style>body{font:16px sans-serif;margin:24px}button,input{font:inherit;padding:6px 12px}%STYLE%</style>\n</head>\n<body>\n';
const FOOT = '</body>\n</html>\n';

function page(title, style, body) {
  return HEAD.replace('%TITLE%', title).replace('%STYLE%', style) + body + FOOT;
}

// The four dialog screens differ in two switches: whether opening moves focus into the dialog (focus), whether Tab wraps
// from the last button to the first (wrap) and whether Escape closes it (escape). The keys are a keydown handler of the
// document, as a real dialog's are; a Tab that is not wrapped goes on to the button behind the dialog.
function dialogPage(title, { focus, wrap, escape, startNoRing = false }) {
  // startNoRing: the button that takes focus on opening has its focus style removed, so it is judged only when Tab comes back.
  return page(title, startNoRing ? '#ok:focus,#ok:focus-visible{outline:none}' : '', `<h1>${title}</h1>
<p><button id="open" type="button">Open dialog</button></p>
<div id="dialog" role="dialog" aria-modal="true" aria-label="Settings" hidden>
<p>Settings</p>
<button id="ok" type="button">OK</button> <button id="cancel" type="button">Cancel</button>
</div>
<p><button id="after" type="button">After the dialog</button></p>
<script>
var opener = document.getElementById('open');
var dlg = document.getElementById('dialog');
var ok = document.getElementById('ok');
var cancel = document.getElementById('cancel');
opener.addEventListener('click', function () {
  dlg.hidden = false;
  ${focus ? 'ok.focus();' : ''}
});
document.addEventListener('keydown', function (e) {
  if (dlg.hidden) return;
  if (e.key === 'Escape' && ${escape}) { dlg.hidden = true; opener.focus(); }
  if (e.key === 'Tab' && ${wrap} && !e.shiftKey && document.activeElement === cancel) { e.preventDefault(); ok.focus(); }
});
</script>
`);
}

// The pages, the root element of an element page tagged with `rootAttr`.
const files = (rootAttr) => ({
  'broken.html': page('Broken element', '.nofocus:focus,.nofocus:focus-visible{outline:none}', `<main ${rootAttr}="DS-A11Y-BROKEN@1">
<p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"></p>
<p><span role="button">Reachable with a pointer only</span></p>
<p><button class="nofocus" type="button">No focus style</button></p>
<p><button id="trap-a" type="button">Trap A</button> <button id="trap-b" type="button">Trap B</button></p>
<script>
var a = document.getElementById('trap-a');
var b = document.getElementById('trap-b');
a.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); b.focus(); } });
b.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); a.focus(); } });
</script>
</main>
`),
  'clean.html': page('Clean element', '', `<main ${rootAttr}="DS-A11Y-CLEAN@1">
<p><label for="name">Name</label> <input id="name" type="text"></p>
<p><button type="button">Save</button></p>
</main>
`),
  'screen-broken.html': page('Broken screen', '', `<button id="reveal" type="button">Show</button>
<div id="slot"></div>
<script>
document.getElementById('reveal').addEventListener('click', function () {
  var b = document.createElement('button');
  b.type = 'button';
  document.getElementById('slot').appendChild(b);
});
</script>
`),
  'screen-clean.html': page('Clean screen', '', `<h1>Clean screen</h1>
<p><a href="/screen-broken.html">Another screen</a></p>
<p><button type="button">Save</button></p>
`),
  'dialog-modal.html': dialogPage('Modal dialog', { focus: true, wrap: true, escape: true }),
  'dialog-leak.html': dialogPage('Leaking dialog', { focus: true, wrap: false, escape: true }),
  'dialog-no-focus.html': dialogPage('Dialog without focus', { focus: false, wrap: true, escape: true }),
  'dialog-stuck.html': dialogPage('Dialog Escape does not close', { focus: true, wrap: true, escape: false }),
  'dialog-start-no-ring.html': dialogPage('Dialog whose first button has no focus ring', { focus: true, wrap: true, escape: true, startNoRing: true }),
  // A dialog with text only: opening focuses the dialog itself (tabindex -1), Tab stays on it, Escape closes it.
  'dialog-container.html': page('Dialog with nothing to tab to', '', `<h1>Dialog with nothing to tab to</h1>
<p><button id="open" type="button">Open dialog</button></p>
<div id="dialog" role="dialog" aria-modal="true" aria-label="Notice" tabindex="-1" hidden>
<p>Nothing to press here.</p>
</div>
<script>
var opener = document.getElementById('open');
var dlg = document.getElementById('dialog');
opener.addEventListener('click', function () {
  dlg.hidden = false;
  dlg.focus();
});
document.addEventListener('keydown', function (e) {
  if (dlg.hidden) return;
  if (e.key === 'Escape') { dlg.hidden = true; opener.focus(); }
  if (e.key === 'Tab') { e.preventDefault(); dlg.focus(); }
});
</script>
`),
  'screen-empty.html': page('Empty screen', '', `<h1>Empty screen</h1>
<p>Plain text, nothing to tab to.</p>
`),
  'screen-fill.html': page('Fill screen', '', `<p><label for="field">Name</label> <input id="field" type="text"></p>
<div id="slot"></div>
<script>
document.getElementById('field').addEventListener('input', function (e) {
  if (e.target.value === 'typed') {
    var b = document.createElement('button');
    b.type = 'button';
    document.getElementById('slot').appendChild(b);
  }
});
</script>
`),
});

// The scripts the self-test runs as the `setup` of a screen (UI-WA-22), as the text of the file a consumer would name.
// Both run on screen-clean.html. `changes` checks the argument it receives, so a wrong one is a throw and not a pass,
// and then appends a button with no accessible name (axe `button-name`); `throws` fails at once.
const setups = {
  changes: `var arg = arguments[0];
if (arg.screen !== 'setup-changes' || arg.state !== null || arg.path !== '/screen-clean.html') {
  throw new Error('unexpected argument ' + JSON.stringify(arg));
}
await new Promise(function (resolve) { setTimeout(resolve, 10); });
var b = document.createElement('button');
b.type = 'button';
document.body.appendChild(b);
`,
  throws: `throw new Error('setup fails');
`,
};

module.exports = { files, setups };
