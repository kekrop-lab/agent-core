// ui-a11y-fixtures.cjs — the pages the self-test of ui-a11y-core.cjs opens, for the web and the React Native gate (facts
// UI-WA-12, UI-WA-22, UI-WA-25, UI-RNA-4, UI-RNA-19). Not a command: it is required. They are kept as text in this module and written to a scratch directory by the
// self-test, because a vendored HTML file would be stamped with a comment line by the bootstrap and a fixture
// must reach the consumer byte for byte.
//
//   broken.html        an element: an image without a text alternative (axe `image-alt`), a `role="button"` element
//                      with no tabindex (unreachable), a button whose focus style is removed (focus not visible) and
//                      a pair of buttons that moves focus between them on Tab and ignores Escape (a trap)
//   clean.html         an element: two controls the walk reaches, each with the browser's own focus ring
//   screen-broken.html a screen: a `Show` button whose click appends a button with no accessible name
//                      (axe `button-name`)
//   screen-clean.html  a screen with a link and a button, nothing wrong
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
});

module.exports = { files };
