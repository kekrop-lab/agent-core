// Cases of tests/ui-web-shot-key.test.sh for the scripts of a sample page (facts UI-WEB-693 to UI-WEB-696 and UI-WEB-702;
// stack/ui-web/tooling/ui-web-sample-script.cjs as ui-web-shot-key.cjs uses it). A script that is read as loading nothing keeps the key
// of its sample narrow; every other one puts the whole source tree into it. The attacks are the forms that reach a loading name in a
// roundabout way: each must stay wide.

'use strict';

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { reached } = require('./case-guard.cjs');
const { costRatio } = require('./cost-ratio.cjs');

const { createKeyer } = require('../../stack/ui-web/tooling/ui-web-shot-key.cjs');
const { judgeScript } = require('../../stack/ui-web/tooling/ui-web-sample-script.cjs');
const { tokenize } = require('../../stack/ui/tooling/ui-story-parameters.cjs');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-script-'));
process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));

const failures = [];
let count = 0;
function check(name, fn) {
  count++;
  try { fn(); } catch (e) { failures.push(`FAIL [${name}] ${e.stack.split('\n').slice(0, 4).join('\n')}`); }
}

function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const DESIGN = 'src/ui/base/g/box/design';
const SAMPLE = `${DESIGN}/samples/default.html`;
const STORY = 'src/ui/base/g/box/box.stories.tsx';
const UNRELATED = 'src/lib/unrelated.ts';
const VERSIONS = { node: '22', platform: 'linux', arch: 'x64', playwright: '1', browser: '1' };
const BASE = {
  'package.json': JSON.stringify({ name: 'app', devDependencies: { '@storybook/react-vite': '1' } }),
  '.storybook/main.ts': "export default { stories: ['../src/**/*.stories.tsx'], framework: '@storybook/react-vite' };\n",
  '.claude/ui-web.json': '{"viewport": "800x600"}',
  '.claude/ui-linkage.json': '{"components": ["src/ui"]}',
  [STORY]: 'export const A = 1;\n',
  [`${DESIGN}/box.css`]: '.shown { background: url(shown.png) }\n',
  [`${DESIGN}/shown.png`]: 'shown',
  [`${DESIGN}/named.png`]: 'named',
  [UNRELATED]: '1',
};

const root = path.join(scratch, 'p');
for (const [rel, text] of Object.entries(BASE)) write(root, rel, text);
cp.execFileSync('git', ['-C', root, 'init', '-q']);

const keyer = () => createKeyer({ root, env: {}, versions: VERSIONS });
const LINK = '<link rel="stylesheet" href="../box.css">';
// The key of the sample with `html` as its page, and with more files beside the fixture.
function sample(html, files = {}) {
  for (const [rel, text] of Object.entries({ [SAMPLE]: html, ...files })) write(root, rel, text);
  try {
    const keyed = keyer().sample(SAMPLE, { id: 'DS-A' });
    return keyed;
  } finally {
    for (const rel of Object.keys(files)) fs.rmSync(path.join(root, ...rel.split('/')));
  }
}
const narrow = (name, html, files) => check(name, () => assert.strictEqual(sample(html, files).whole, null));
const wide = (name, html, files) => check(name, () => assert.notStrictEqual(sample(html, files).whole, null, 'the key is narrow'));
const script = (code) => `<x-dialog></x-dialog><script>${code}</script>`;

// The reproduction: an unrelated file of the source tree changes and the key of the sample stays.
const OPEN_ALL = 'document.querySelectorAll("x-dialog").forEach((d) => d.showPopover())';
check('UI-WEB-693 UI-WEB-633 a sample that only opens its dialogs keeps its key when an unrelated file changes', () => {
  write(root, SAMPLE, script(OPEN_ALL));
  const before = keyer().sample(SAMPLE, { id: 'DS-A' });
  write(root, UNRELATED, '2');
  const after = keyer().sample(SAMPLE, { id: 'DS-A' });
  write(root, UNRELATED, '1');
  assert.strictEqual(before.whole, null);
  assert.strictEqual(after.key, before.key);
});
check('UI-WEB-693 a changed script is a new key, and the drift snapshot reads it the same way', () => {
  const a = sample(script(OPEN_ALL)).key;
  assert.notStrictEqual(sample(script(`${OPEN_ALL};`)).key, a);
  assert.strictEqual(keyer().snapshot(SAMPLE, { width: 390 }).whole, null);
});

// UI-WEB-694: find, walk, change.
for (const [name, code] of [
  ['finding by id, class and tag', 'const a = document.getElementById("a"); document.getElementsByClassName("b"); document.getElementsByTagName("p"); document.querySelector("p").closest("div").matches(".c")'],
  ['walking the tree', 'const a = document.body.shadowRoot; a.parentElement.children[0].firstElementChild.lastElementChild.nextElementSibling.previousElementSibling; document.documentElement; document.activeElement'],
  ['the lists', 'Array.from(document.querySelectorAll("p")).map((p, i) => p.textContent).filter((t) => t).find((t) => t.includes("a")); [1, 2].some((x) => x); [1].every((x) => x); [1].indexOf(1); [1].slice(0); document.querySelectorAll("p").item(0).textContent.length'],
  ['the dialogs', 'const d = document.querySelector("dialog"); d.show(); d.showModal(); d.close(); d.showPopover(); d.hidePopover(); d.togglePopover()'],
  ['the classes and the attributes it reads', 'const c = document.body.classList; c.add("shown"); c.remove("a"); c.toggle("b"); c.replace("a", "b"); c.contains("a"); document.body.getAttribute("x"); document.body.hasAttribute("x")'],
]) narrow(`UI-WEB-694 ${name}`, script(code));

// UI-WEB-695: listen, focus, scroll, compute.
for (const [name, code] of [
  ['listeners written there and declared', 'const close = (e) => { e.preventDefault(); e.stopPropagation(); e.target.closest("dialog").close(); };\ndocument.addEventListener("click", close)\nfunction key(e) { if (e.key === "Escape") e.currentTarget.blur(); }\nwindow.addEventListener("keydown", key);\ndocument.body?.addEventListener("x", function () {});\ndocument.body.addEventListener("y", async (e) => e)'],
  ['focus and scroll', 'const a = document.body; a.focus(); a.scrollIntoView(); a.scrollTo(0, 0); window.scrollBy(0, innerHeight); a.scrollTop = a.scrollHeight - a.clientHeight; a.scrollLeft += a.scrollWidth - a.clientWidth + window.innerWidth'],
  ['time, random numbers and plain values', 'const d = new Date(); const t = [d.getTime(), d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), Date.now(), d.toLocaleDateString("en"), d.toLocaleTimeString(), d.toISOString()]; const x = Math.floor(Math.random() * 10) + Math.ceil(.5) + Math.round(1.5) + Math.min(1, 2) / Math.max(3, 4); String(x).padStart(2, "0"); Number("1").toFixed(2); Boolean(x).toString(); t.length'],
]) narrow(`UI-WEB-695 UI-WEB-641 ${name}`, script(code));

// UI-WEB-696: the forms.
for (const [name, code] of [
  ['the assigned properties', 'const a = document.body; a.hidden = !a.hidden; a.open = true; a.checked = a.checked; a.selected = false; a.disabled = false; a.indeterminate = true; a.inert = false; a.value = "x"; a.className = "shown"; a.tabIndex++; a.scrollTop = 0'],
  ['the attribute calls', 'const a = document.body; for (const n of [1, 2]) { a.setAttribute("aria-hidden", n); a.setAttribute(\'data-x\', "y"); a.removeAttribute("hidden"); a.toggleAttribute("open", true); a?.setAttribute("tabindex", "0"); }'],
  ['declarations and control flow', 'const a = 1,\n  b = 2\nlet c = a + b, d\nconst e = `${c}px`\nif (a) { c++ } else { --c }\nfor (let i = 0; i < 3; i++) continue\nwhile (false) break\ndo { d = typeof a } while (false)\nswitch (a) { case 1: break; default: break }\ntry { throw a } catch (err) { void err } finally { d = null }\n(function () { var f = 1; if (f) { var g = f } return undefined })()\n;[1].map((x) => { var y = x })\nfor (const h of [1]) h.toString()'],
  ['a function used before the line that declares it', 'openFirst()\nfunction openFirst() { document.querySelector("dialog")?.showModal() }'],
  ['a conditional inside an arrow', 'document.querySelectorAll("p").forEach((d) => d.matches(".a") ? d.show() : d.close())'],
  ['a comment that names a loading name', '// fetch("x")\n/* location.href */ document.body.focus()'],
]) narrow(`UI-WEB-696 ${name}`, script(code));

// Everything else widens. The first part of the list is requirement 2, the rest the roundabout ways to a loading name.
const WIDE = [
  'fetch("x")', 'new XMLHttpRequest()', 'new Worker("w.js")', 'import("./a.js")', 'import a from "./a.js"', 'export const a = 1', 'document.body.src = "x"',
  'document.querySelector("a").href = "x"', 'document.querySelector("img").srcset = "x"', 'document.body.style.backgroundImage = "url(x)"', 'document.body.innerHTML = "<img src=x>"',
  'document.body.outerHTML = "x"', 'document.body.insertAdjacentHTML("beforeend", "x")', 'document.write("x")', 'document.createElement("img")', 'new Image()',
  'location.href = "x"', 'location = "x"', 'window.location.assign("x")', 'document.location', 'window.open("x")', 'open("x")', 'eval("1")', 'new Function("1")', 'setTimeout("x")',
  'localStorage.getItem("a")', 'document.cookie', 'navigator.sendBeacon("x")', 'customElements.define("a", b)', 'document.body.append("x")', 'document.body.click()',
  'document.body.textContent = "x"', 'document.querySelector("form").submit()', 'console.log(1)',
  // Aliases, destructuring and computed names.
  'const f = fetch', 'const f = window.fetch', 'const {fetch: f} = window', 'const {fetch} = window; fetch("x")', 'const {"fetch": f} = window',
  'const {["fet" + "ch"]: f} = window', 'const [f] = [fetch]', 'let a; ({ fetch: a } = window)', '[document.body.textContent] = ["url(x)"]', '(document.body.textContent) = "x"',
  'for (document.body.textContent of ["x"]) ;', 'for (const {fetch: f} of [window]) ;', 'try {} catch ({fetch}) {}', '(({fetch: f}) => f)(window)', '((a = fetch) => a)()', '[1].forEach((...fetch) => 1)',
  'window["fe" + "tch"]("x")', 'document["cookie"]', 'const a = "fetch"; window[a]("x")', 'const of = window; of["fetch"]("x")', 'document.body.children[window.n]', 'window?.["fetch"]',
  'globalThis.fetch("x")', 'self.fetch("x")', 'top.location', 'parent.location', 'this.fetch("x")', 'frames.fetch("x")', 'document.defaultView', 'document.body.ownerDocument',
  '[].constructor.constructor("fetch(1)")()', 'Array.from.constructor', '1..constructor.constructor("x")', '({}).__proto__', 'document.body.__proto__', 'Math.random.call(0)',
  'Array.from`x`', 'String`${1}`', 'String.raw`x`', 'const s = String\n`x`', '({ get x() { return 1 } })', '({ valueOf() {} })', 'class A {}', 'window?.fetch("x")',
  'fe/**/tch("x")', '\\u0066etch("x")', 'window.\\u{66}etch("x")', 'const a = "x\\\ny"; fetch(a)', '<!--\nfetch("x")\n-->', '-->\nfetch("x")', '#!x\n',
  'document.body.onerror = fetch', 'document.body.onclick = () => 1', 'window.onload = 1', 'document.body.setAttribute("src", "x")', 'document.body.setAttribute("style", "a:url(x)")',
  'document.body.setAttribute("srcset", "x")', 'document.body.setAttribute("onclick", "fetch(1)")', 'document.body.setAttribute("hid" + "den", "")', 'const n = "src"; document.body.setAttribute(n, "x")',
  'document.body.setAttribute(`${"src"}`, "x")', 'const s = document.body.setAttribute', 'document.body.setAttribute.call(document.body, "src", "x")', 'document.body.setAttributeNS(null, "src", "x")',
  'const a = document.body.addEventListener', 'document.body.addEventListener("x", fetch)', 'document.body.addEventListener("x", window.fetch)', 'document.body.addEventListener("x", close)',
  'document.body.addEventListener(...[1, 2])', 'document.body.dataset.x = "1"', 'document.body.open', 'if (document.body.open) ;', 'document.body.open ||= true', 'open = 1', 'value',
  // A local name is local where it is declared and nowhere else.
  '[1].forEach((fetch) => fetch); fetch("x")', '[1].forEach(fetch => 1)\nfetch("x")', '{ const fetch = 1 } fetch("x")', 'function a(fetch) {} fetch("x")', 'const a = function fetch() {}; fetch("x")',
  '(function fetch() {}); fetch("x")', 'try {} catch (fetch) {} fetch("x")', 'for (const fetch of []) ; fetch("x")', 'for (const fetch of []) { } fetch("x")', 'const a = true ? (fetch) => 1 : fetch("x")',
  'var fetch; fetch("x")', 'var fetch = 1', '{ var open } open("x")', 'var a = 1', 'let a = 1; const b = a++\n a, fetch("x")',
  'for (const fetch of []) if (1) {} fetch("x")', 'for (; function fetch() {}, fetch("x");) ;', 'const a = 1; const b = async\n a, fetch("x")',
  'const a = x => x\n fetch("x")', 'const a = 1 ? (fetch) => a ? 1 : 2 : fetch("x")', 'switch (1) { case [1].map((fetch) => 1): fetch("x") }', 'const a = 1\nb, fetch("x")', 'const a = 1\n++a, fetch("x")', 'if (1) function fetch() {}\nfetch("x")', 'var location = "x"', 'const a = 1; const location = a', '[1].forEach((location) => location)',
  'with (window) { fetch("x") }', 'delete window.x', 'new Date.constructor("x")', 'new window.Image()', 'new (fetch)()',
  // A regular expression the tokens can take for a division, and line ends they do not know.
  '/a/.test("a")', 'if (1) /\'/.test(fetch("x"))', 'const a = 1; a++ /fetch("x")/ 1', '({}) /fetch("x")/ 1', '// a\rfetch("x")', '// a\u2028fetch("x")', 'const a = "\\', 'const a = `x', 'fetch(', 'const a = <b>it\'s</b>',
];
for (const code of WIDE) wide(`UI-WEB-693 UI-WEB-694 UI-WEB-696 ${JSON.stringify(code)} widens`, script(code));

check('UI-WEB-693 UI-WEB-638 a script that widens does so for an unrelated file too', () => {
  write(root, SAMPLE, script('fetch("x")'));
  const before = keyer().sample(SAMPLE, { id: 'DS-A' }).key;
  write(root, UNRELATED, '2');
  const after = keyer().sample(SAMPLE, { id: 'DS-A' }).key;
  write(root, UNRELATED, '1');
  assert.notStrictEqual(after, before);
});

// Where a statement ends, where a declared name may be used, and what the reader does not take on trust.
for (const code of [
  'let a\n(0), fetch\nfetch("data.json")', 'let a\n[0], fetch\nfetch("data.json")', 'let a\n+1, fetch\nfetch("data.json")', 'const f = () => {}\n(0), fetch\nfetch("data.json")',
  'const a = document.body\n(0)', 'const a = document.body\n[0]', 'const a = 1\n-1', 'const a = 1\n/x/.test("a")', 'const a = 1\n* 2', 'const a = 1\n`x`', 'const a = 1\n+ 1',
  'if (0)\nfunction fetch() {}\nfetch("x")', 'if (0)\nfunction find() {}', 'while (0)\nfunction find() {}', 'for (;0;)\nfunction find() {}', 'if (0) ; else\nfunction find() {}',
  'do\nfunction find() {}\nwhile (0)', 'a: function find() {}', 'switch (1) { case 1: function find() {} }', 'if (0) const a = 1',
  // A name of the browser that can load is declared by no script, and no declared name is used outside its scope.
  'function open() {}\nopen()', 'const fetch = 1', '(Image) => 1', 'const document = 1', 'try {} catch (location) {}',
  '{ const find = 1 } find', '(close) => 1; close()', '(function key() {}); key',
  // What the grammar does not know.
  'const a = {}', 'const a = { b: 1 }', 'a: for (;;) break a', 'const [a] = []', '(a = 1) => a', '(...a) => a', 'function* a() {}', 'a => { yield 1 }', 'async\n(a)',
  'const a = 1 const b = 2', 'document.body.focus() document.body.blur()', 'if (1) return\n(1)', 'throw\n1', '(function () { return\n-1 })', 'const a = 1\n=> 1',
]) wide(`UI-WEB-693 UI-WEB-694 UI-WEB-696 ${JSON.stringify(code)} widens`, script(code));
for (const [name, code] of [
  ['lines that end statements', 'const a = document.body\nlet b\nb = a\na.focus()\n;[1].forEach((x) => x)\nif (b) b.focus()\nelse a.blur()\ndo a.focus(); while (false) a.blur()'],
  ['lines inside an expression', 'const a = 1 +\n  2\ndocument\n  .querySelectorAll("p")\n  .forEach((d) => {\n    d.show()\n  })'],
  ['templates', 'const a = [1].map((x) => `#${x}-${`${x}`}`)\nconst b = `one\ntwo`'],
  ['a function of a block used in it', 'if (document.body) { open2(); function open2() { document.body.focus() } }'],
  ['return and continue on lines of their own', '(function () { for (;;) { if (1) continue\n break }\n return\n })()'],
]) narrow(`UI-WEB-696 ${name}`, script(code));

// UI-WEB-702: moving nodes of the page and asking whether a media query holds.
for (const [name, code] of [
  ['a callback written as a function that sets the popover attribute', 'document.querySelectorAll("x-dialog").forEach(function(d){d.setAttribute("popover","manual");d.showPopover()})'],
  ['parts moved to the front of their parent in a narrow window', 'if (window.innerWidth < 768) { document.querySelectorAll(".part").forEach(function (part) { part.parentNode.prepend(part); }); }'],
  ['a template put in place where a media query holds', 'if (matchMedia("(max-width: 47.99rem)").matches) { const t = document.querySelector("template[data-narrow]"); t.replaceWith(t.content); document.querySelectorAll(".box x-dialog").forEach((d) => { d.setAttribute("popover", "manual"); d.showPopover(); }); }'],
  ['every move with nodes', 'const a = document.getElementById("a"); const b = a?.closest("p"); a.append(b); a.prepend(b, a.parentNode); a.before(document.body.firstElementChild); a.after(a.nextElementSibling.lastElementChild); a.replaceWith(document.documentElement); a.replaceChildren(); a.appendChild(document.activeElement); a.insertBefore(b, a.previousElementSibling.parentElement)'],
  ['the content of templates a list holds', 'document.querySelectorAll("template.a").forEach((t) => t.parentNode.append(t.content))\nconst u = document.body.querySelector("template#b")\nu.after(u.content)'],
  ['the walking functions of a list', 'for (const n of [1]) { document.getElementsByTagName("p").forEach((p) => p.after(p)); document.querySelectorAll("p").forEach(async (p) => { p.before(p) }) }'],
  ['a media query of the window object', 'const wide = window.matchMedia(`(min-width: 1px)`).matches; if (wide) document.body.classList.add("wide")'],
]) narrow(`UI-WEB-702 ${name}`, script(code));
for (const code of [
  'document.body.append("x")', 'document.body.append(1)', 'document.body.append(`@import url(${1})`)', 'document.body.append(null)', 'document.body.append(window)', 'document.body.append(document)',
  'document.body.append(document.body.textContent)', 'document.body.append(window.parentNode)', 'document.body.append(document.body.children[0])', 'document.body.append(...document.querySelectorAll("a"))',
  'const s = document.querySelector("a") || "x"; document.body.append(s)', 'const s = document.querySelector("a").parentNode; document.body.append(s)', 'var s = 1; document.body.append(s)',
  'let t = document.querySelector("a"); t = "x"; document.body.append(t)', 'const d = document.querySelector("a"); { var d = "x" } document.body.append(d)',
  '(function () { var t = document.querySelector("a"); document.body.append(t) })()',
  // A parameter of a function called elsewhere, and a "map" that returns something else than its node.
  'function f(d) { document.body.append(d) } f("x")', 'const f = (d) => document.body.append(d); document.querySelectorAll("a").forEach(f)',
  'document.querySelectorAll("a").forEach(function g(d) { document.body.append(d); g("x") })', 'document.querySelectorAll("a").forEach(function (d) { document.body.append(d) }("x"))',
  'document.querySelectorAll("a").forEach((d, i) => document.body.append(i))', 'document.querySelectorAll("a").forEach(function (d, d) { document.body.append(d) })',
  'document.querySelectorAll("a").forEach((d) => { d = "x"; document.body.append(d) })', '["x"].forEach((d) => document.body.append(d))',
  'Array.from(document.querySelectorAll("a")).map((d) => "x").forEach((d) => document.body.append(d))',
  // Content of anything but a template.
  'const t = document.querySelector("a"); document.body.append(t.content)', 'document.body.append(document.querySelector("meta").content)', 'document.getElementById("a").content',
  'const t = document.querySelector("template, meta"); document.body.append(t.content)', 'const t = document.querySelector("template meta"); document.body.append(t.content)',
  'document.querySelectorAll("meta").forEach((t) => document.body.append(t.content))',
  // The moves are only called, the finders are the browser's, a media query is asked with one literal string.
  'const a = document.body.append', 'append(document.body)', 'function querySelector() { return "x" } document.body.append(window.querySelector("a"))', 'const closest = 1',
  'const m = matchMedia("x")', 'matchMedia("a", "b").matches', 'const q = "x"; matchMedia(q).matches', 'matchMedia("x").media', 'matchMedia("x").addEventListener("change", () => 1)',
  'matchMedia("x").matches = 1', 'const m = window.matchMedia',
]) wide(`UI-WEB-702 UI-WEB-693 ${JSON.stringify(code)} widens`, script(code));

// UI-WEB-693: what a template may hold in a page with a script, and UI-WEB-702: the files it names are in the key.
for (const [name, html] of [
  ['text directly in a template', `<template>@import url(x.css);</template><script>${OPEN_ALL}</script>`],
  ['text behind an element of a template', `<template><br>a</template><script>${OPEN_ALL}</script>`],
  ['a character reference directly in a template', `<template>&#64;import</template><script>${OPEN_ALL}</script>`],
  ['text behind an element that a start tag ends in a template', `<template><p><div></div>a</p></template><script>${OPEN_ALL}</script>`],
  ['text in a table of a template', `<template><table>a</table></template><script>${OPEN_ALL}</script>`],
  ['a cell that is ignored in a template', `<template><div></div><td>a</td></template><script>${OPEN_ALL}</script>`],
  ['a tag that is ignored in a template', `<template><body>a</body></template><script>${OPEN_ALL}</script>`],
  ['an element that is not closed', `<div><script>${OPEN_ALL}</script>`],
  ['a template that is not closed', `<script>${OPEN_ALL}</script><template><p></p>`],
]) wide(`UI-WEB-693 ${name} widens`, html);
// An HTML tag ends SVG and MathML for a browser, and what follows it lies in the template.
const MOVED = 'document.querySelector("style").append(document.querySelector("template").content)';
for (const [name, content] of [
  ['text behind a <p> in an svg', '<svg><p></p>body{background:url(../named.png)}</svg>'],
  ['text behind a <b> in a math element', '<math><b></b>fetch("../named.png")</math>'],
  ['text behind a <div> in an svg of a paragraph', '<p><svg><div></div>a</svg></p>'],
  ['a font element with a colour in an svg', '<svg><font color="red"></font>a</svg>'],
  ['a font element with no attribute in an svg', '<svg><font></font></svg>'],
  ['a foreignObject', '<svg><foreignObject></foreignObject></svg>'],
  ['a script of an svg', '<svg><script></script></svg>'],
  ['a style of an svg', '<svg><style></style></svg>'],
  ['a math element', '<math></math>'],
  ['text behind a select that a select inside it ends', '<select><noembed><select>a</select></noembed></select>'],
  ['a title in a select', '<select><title></title></select>'],
  ['elements nested very deep', '<div>'.repeat(120) + '</div>'.repeat(120)],
]) wide(`UI-WEB-693 UI-WEB-702 a template with ${name} widens`, `<style></style><template>${content}</template><script>${MOVED}</script>`);
wide('UI-WEB-693 a template inside an svg widens', `<svg><p></p><template><image>a</image></template></svg><script>${OPEN_ALL}</script>`);
narrow('UI-WEB-693 UI-WEB-702 a template with an icon', `<template><button><svg viewBox="0 0 8 8" aria-hidden="true"><title>t</title><desc>d</desc><defs><linearGradient id="g"><stop offset="0"/></linearGradient><clipPath id="c"><rect width="8"/></clipPath></defs><g clip-path="url(#c)"><path d="M0"/><circle r="1"/><use href="#g"/><text><tspan>a</tspan></text></g></svg></button></template><script>${OPEN_ALL}</script>`);

const TEMPLATE = '<template data-narrow>\n  <div class="a"><h2>Title</h2><p>Text <b>b</b></p><ul><li>one<li>two</ul><table><tr><td>c</td></tr></table></div>\n</template>';
narrow('UI-WEB-693 UI-WEB-702 a template with markup and a script that puts it in place', `${TEMPLATE}<script>const t = document.querySelector("template[data-narrow]"); t.replaceWith(t.content)</script>`);
check('UI-WEB-702 UI-WEB-633 the files a template names are in the key', () => {
  const files = ['img.png', 'styled.png', 'linked.css', 'sheet.png'].map((f) => `${DESIGN}/${f}`);
  const a = sample(`<template><img src="../img.png"><link rel="stylesheet" href="../linked.css"><style>.a { background: url(../styled.png) }</style></template><script>${OPEN_ALL}</script>`,
    { [files[0]]: 'i', [files[1]]: 's', [files[2]]: '.b { background: url(sheet.png) }', [files[3]]: 'h' });
  assert.strictEqual(a.whole, null);
  for (const file of files) assert.ok(a.holds(file), `${file} is not held`);
});

// The elements: where a browser finds a script.
for (const [name, html] of [
  ['a module', `<script type="module">${OPEN_ALL}</script>`],
  ['a classic type and plain attributes', `<SCRIPT Type="text/javascript" defer async id=a data-x="y">${OPEN_ALL}</SCRIPT >`],
  ['a commented out script', '<!-- <script>fetch("x")</script> --><p></p>'],
  ['icons beside a script', `<svg><path d="M0"/></svg><svg/><title>t</title><style>p{}</style><script>${OPEN_ALL}</script>`],
  ['two scripts', `<script>${OPEN_ALL}</script><p></p><script>document.body.focus()</script>`],
]) narrow(`UI-WEB-693 ${name}`, html);
for (const [name, html] of [
  ['a JSON script', '<script type="application/json">{}</script>'],
  ['an import map', '<script type="importmap">{"imports": {}}</script>'],
  ['a type that is not known', '<script type="text/template">a</script>'],
  ['a second script that loads', `<script>${OPEN_ALL}</script><script>fetch("x")</script>`],
  ['a script after a comment that holds a comment start', '<!--> <script>fetch("x")</script> -->'],
  ['an end tag inside a string', '<script>const a = "</script><img src=x>";</script>'],
  ['an HTML comment that hides the end tag', '<script><!--<script></script>fetch("x")</script>'],
  ['a script tag in an attribute before a real one', `<div title="<script>"></div>`],
  ['a script inside svg', '<svg><script>document.body.focus()</script></svg>'],
  ['a script inside an svg title', '<svg><title><script>fetch("x")</script></title></svg>'],
  ['a script inside a select title', '<select><title><script>fetch("x")</script></title></select>'],
  ['a CDATA section before a script', `<svg><![CDATA[><!--]]></svg><script>${OPEN_ALL}</script>`],
  ['an event attribute', `<b onclick="x.focus()"></b><script>${OPEN_ALL}</script>`],
  ['an event attribute of the script', `<script onload="fetch(1)">${OPEN_ALL}</script>`],
  ['a charset of a script', `<script charset="x">${OPEN_ALL}</script>`],
  ['srcdoc', `<iframe srcdoc="x"></iframe><script>${OPEN_ALL}</script>`],
  ['a src on the network', '<script src="https://example.com/a.js"></script>'],
  ['a src with no scheme', '<script src="//example.com/a.js"></script>'],
  ['a src that names no file', '<script src="../gone.js"></script>'],
  ['an empty src', '<script src=""></script>'],
]) wide(`UI-WEB-693 ${name} widens`, html);

// UI-WEB-693: a page that may be read differently from a browser widens.
for (const [name, html] of [
  ['a script behind an svg element whose attribute ends with "/"', '<svg x=/><script>//&#10;fetch("x")</script></svg>'],
  ['a script behind an svg element that a math end tag does not close', '<svg></math><script>//&#10;fetch("x")</script></svg>'],
  ['a "<" in a script behind an icon', `<svg></svg><script>if (1 < 2) document.body.focus()</script>`],
  ['an end tag that does not match', `<div></span><script>${OPEN_ALL}</script>`],
  ['a quote inside an unquoted value', `<b alt=it's></b><script>${OPEN_ALL}</script>`],
  ['a tag that does not end', `<script>${OPEN_ALL}</script><b`],
  ['a script element that does not end', `<script>${OPEN_ALL}`],
  ['a plaintext element', `<script>${OPEN_ALL}</script><plaintext>`],
  ['a noscript element', `<noscript></noscript><script>${OPEN_ALL}</script>`],
  ['a script in a template', `<template><script>${OPEN_ALL}</script></template>`],
  ['a script address with a character reference', '<script src="../open.js&num;a"></script>'],
]) wide(`UI-WEB-693 ${name} widens`, html, { [`${DESIGN}/open.js`]: OPEN_ALL });
narrow('UI-WEB-693 elements whose end tag may be left out, and a template beside a script', `<ul><li>a<li>b</ul><p>c<div></div><br><input><template><p></p></template><script>${OPEN_ALL}</script>`);
check('UI-WEB-633 a picture behind a quote inside an unquoted value is in the key', () => {
  const a = sample("<img alt=it's src=../named.png><script>document.body.focus()</script>");
  assert.ok(a.holds(`${DESIGN}/named.png`), 'the picture is not held');
  assert.ok(sample("<img alt=it's src=../named.png>").holds(`${DESIGN}/named.png`), 'the picture is not held');
});
wide('UI-WEB-693 an event attribute behind a quote inside an unquoted value widens', '<img alt=it\'s onerror=fetch("x")>');

// UI-WEB-693: a linked script of the source tree is read the same way, whatever it is named.
const LINKED = `${DESIGN}/open.js`;
const linked = (name) => `<x-dialog></x-dialog><script src="../${name}"></script>`;
check('UI-WEB-693 a linked script that loads nothing keeps the key narrow, and its content is in it', () => {
  const a = sample(linked('open.js'), { [LINKED]: OPEN_ALL });
  assert.strictEqual(a.whole, null);
  assert.ok(a.holds(LINKED));
  assert.ok(!a.holds(UNRELATED));
  assert.notStrictEqual(sample(linked('open.js'), { [LINKED]: `${OPEN_ALL};` }).key, a.key);
});
wide('UI-WEB-693 a linked script that loads widens', linked('open.js'), { [LINKED]: 'fetch("x")' });
wide('UI-WEB-693 a linked script with the name of a data file is read too', linked('open.json'), { [`${DESIGN}/open.json`]: 'fetch("x")' });
wide('UI-WEB-693 a script in an SVG file widens', '<img src="../a.svg">', { [`${DESIGN}/a.svg`]: '<svg><script>document.body.focus()</script></svg>' });
wide('UI-WEB-693 a prefixed script in an SVG file widens', '<img src="../a.svg">', { [`${DESIGN}/a.svg`]: '<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:script>fetch(1)</s:script></s:svg>' });
check('UI-WEB-693 a framed page: its script is read, seen from its own folder', () => {
  const frame = `${DESIGN}/frame.html`;
  assert.strictEqual(sample('<iframe src="../frame.html"></iframe>', { [frame]: script(OPEN_ALL) }).whole, null);
  assert.notStrictEqual(sample('<iframe src="../frame.html"></iframe>', { [frame]: script('fetch("x")') }).whole, null);
});
check('UI-WEB-693 a composed page: its script is read', () => {
  write(root, SAMPLE, '<p></p>');
  assert.strictEqual(keyer().page(script(OPEN_ALL), SAMPLE, { id: 'DS-A' }).whole, null);
  assert.notStrictEqual(keyer().page(script('fetch("x")'), SAMPLE, { id: 'DS-A' }).whole, null);
});

// UI-WEB-693 requirement: what a string of the script names, and what the stylesheet of a class it sets loads, is in the key.
for (const [name, html, files] of [
  ['a string that names a file from the page', script('const a = "../named.png"'), {}],
  ['a string that names it with escapes', script('const a = "../n\\x61med.png"'), {}],
  ['a template string that names it', script('const a = `../named.png`'), {}],
  ['a string of a linked script, from the folder of the script', linked('open.js'), { [LINKED]: 'const a = "named.png"' }],
]) {
  check(`UI-WEB-693 UI-WEB-679 ${name} puts that file into the key`, () => {
    const a = sample(html, files);
    assert.strictEqual(a.whole, null);
    assert.ok(a.holds(`${DESIGN}/named.png`), 'the file is not held');
  });
}
check('UI-WEB-693 UI-WEB-633 a picture a linked stylesheet names for a class the script sets is in the key', () => {
  const a = sample(`${LINK}${script('document.body.classList.add("shown"); document.body.className = "shown"')}`);
  assert.strictEqual(a.whole, null);
  assert.ok(a.holds(`${DESIGN}/shown.png`));
});

// UI-WEB-693, UI-WA-97: the accessibility job keeps no result of a sample. Its story keys read no sample page.
check('UI-WEB-693 UI-WA-97 the script of a sample is in no story key, and a story reaches a script as before', () => {
  write(root, SAMPLE, script(OPEN_ALL));
  const before = keyer().story(STORY, { storyId: 's' });
  write(root, SAMPLE, script('fetch("x")'));
  const after = keyer().story(STORY, { storyId: 's' });
  assert.strictEqual(after.key, before.key);
  assert.strictEqual(after.whole, null);
  write(root, STORY, "import './a.svg';\n");
  write(root, 'src/ui/base/g/box/a.svg', '<svg><script>1</script></svg>');
  assert.notStrictEqual(keyer().story(STORY, { storyId: 's' }).whole, null);
  write(root, STORY, BASE[STORY]);
  fs.rmSync(path.join(root, 'src/ui/base/g/box/a.svg'));
});

// UI-WEB-633: a comment is what the HTML standard reads as one, where one can start. Nothing else hides a tag from the key.
const IMG = '<img src="../named.png">';
const HIDING = [
  ['an empty comment', (tag) => `<!-->${tag}-->`],
  ['a comment of one dash', (tag) => `<!--->${tag}-->`],
  ['a comment closed with a "!"', (tag) => `<!-- a --!>${tag}-->`],
  ['a comment start in an attribute value', (tag) => `<b title="<!--"></b>${tag}-->`],
  ['a comment start in a title', (tag) => `<title><!--</title>${tag}-->`],
  ['a comment start in a textarea', (tag) => `<textarea><!--</textarea>${tag}-->`],
  ['a comment start in a style element', (tag) => `<style><!--</style>${tag}-->`],
  ['a comment start behind a breakout of svg', (tag) => `<svg><p><title><!--</title>${tag}-->`],
  ['a comment start behind a CDATA section', (tag) => `<svg><![CDATA[><!--]]></svg>${tag}`],
];
for (const [name, hide] of HIDING) {
  check(`UI-WEB-633 ${name} hides no picture`, () => assert.ok(sample(hide(IMG)).holds(`${DESIGN}/named.png`), 'the picture is not held'));
  wide(`UI-WEB-633 UI-WEB-693 ${name} hides no script`, hide('<script>fetch("x")</script>'));
  wide(`UI-WEB-633 ${name} hides no event attribute`, hide('<b onclick="x()"></b>'));
}
wide('UI-WEB-693 an empty comment hides no script of an SVG file', '<img src="../a.svg">', { [`${DESIGN}/a.svg`]: '<svg><!--><script>1</script>--></svg>' });
wide('UI-WEB-633 a comment start in a script hides nothing', '<script><!--<script></script><!--</script><b onclick="x()"></b>');
narrow('UI-WEB-633 what a real comment holds is not read', `<!-- <b onclick="x()"></b><img src="../gone.png"> --><p></p><!-- <script>fetch("x")</script> --!>`);
check('UI-WEB-633 a real comment holds no reference', () => assert.ok(!sample(`<!-- ${IMG} --><!--${IMG}`).holds(`${DESIGN}/named.png`)));

// A component template goes through the same reader.
const BOX = 'src/ui/base/g/box';
function template(html) {
  write(root, STORY, "export const c = { templateUrl: './c.html' };\n");
  write(root, `${BOX}/c.html`, html);
  write(root, `${BOX}/named.png`, 'n');
  try {
    return keyer().story(STORY, { storyId: 's' });
  } finally {
    write(root, STORY, BASE[STORY]);
    fs.rmSync(path.join(root, ...`${BOX}/c.html`.split('/')));
    fs.rmSync(path.join(root, ...`${BOX}/named.png`.split('/')));
  }
}
for (const [name, html] of [
  ...HIDING.map(([what, hide]) => [what, hide('<img data-src="./named.png">')]),
  ['a comment start in a script', '<script>"<!--"</script><img data-src="./named.png">-->'],
  ['a quote in a title that a comment start stands before', '<title><!--<b x="</title><img data-src="./named.png" alt="">-->'],
  ['a reference inside a textarea', '<textarea><img data-src="./named.png"></textarea>'],
  ['a reference inside a style element', '<style><!-- a { b: url(./named.png) } --></style>'],
]) {
  check(`UI-WEB-632 a component template: ${name} loses no file`, () => assert.ok(template(html).holds(`${BOX}/named.png`), 'the file is not held'));
}

// UI-WEB-693: random scripts of allowed forms, loading names, declarations and line breaks. None the reader calls narrow reaches a name
// outside the list when it is run against names that record it. Seeded: a failure names its script and repeats.
check('UI-WEB-693 UI-WEB-694 UI-WEB-696 no random script read as loading nothing reaches a name outside the list', () => {
  let seed = 7;
  const random = (m) => { seed = (seed * 48271) % 2147483647; return seed % m; };
  const one = (list) => list[random(list.length)];
  // Probes may be declared, so a slip of the scopes reaches the global one.
  const probes = ['secret', 'probe'];
  const name = () => (random(8) === 0 ? 'fetch' : one([...probes, 'a', 'b', 'key', 'find']));
  const br = () => one([' ', ' ', ' ', '\n']);
  const expr = (d) => (d > 2 ? name() : one([
    name, name, () => '1', () => '"x"', () => `${expr(d + 1)}${br()}(${expr(d + 1)})`, () => `(${expr(d + 1)})`, () => `[${expr(d + 1)}]`,
    () => `${expr(d + 1)}${br()}${one(['+', '-', '*', '/', ','])}${br()}${expr(d + 1)}`, () => `${name()} =${br()}${expr(d + 1)}`, () => `(${name()}) => ${expr(d + 1)}`,
    () => `${name()} => {${br()}${statement(d + 1)}}`, () => `function ${random(2) ? name() : ''}() {${statement(d + 1)}}`, () => 'document.body', () => `window.${name()}`,
  ])());
  const statement = (d) => (d > 2 ? `${expr(d)};` : one([
    () => `${expr(d + 1)}${one([';', ''])}`, () => `${one(['const', 'let', 'var'])} ${name()}${random(2) ? ` = ${expr(d + 1)}` : ''}${one([';', ''])}`,
    () => `function${br()}${name()}() {}`, () => `if (${expr(d + 1)})${br()}${statement(d + 1)}`, () => `for (const ${name()} of [1])${br()}${statement(d + 1)}`,
    () => `{${br()}${statement(d + 1)}${br()}${statement(d + 1)}}`, () => `try {${statement(d + 1)}} catch (${name()}) {${statement(d + 1)}}`,
    () => `while (0)${br()}${statement(d + 1)}`,
  ])());
  const seen = [];
  const run = (code) => {
    const context = vm.createContext({ document: { body: {} }, seen });
    vm.runInContext(`for (const name of ${JSON.stringify([...probes, 'fetch'])}) {
      const stub = () => { seen.push('call ' + name); };
      Object.defineProperty(globalThis, name, { configurable: true, get() { seen.push('read ' + name); return stub; }, set() { seen.push('write ' + name); } });
    }
    globalThis.window = globalThis;`, context);
    try { new vm.Script(code).runInContext(context, { timeout: 100 }); } catch (e) { /* what a script throws loads nothing */ }
  };
  let ran = 0;
  for (let n = 0; n < 4000; n++) {
    const code = Array.from({ length: 1 + random(3) }, () => statement(0)).join(br());
    if (judgeScript(code).doubt !== null) continue;
    seen.length = 0;
    run(code);
    ran++;
    // A function declaration of the script writes its own name here, where a browser defines a new one.
    const reachedNames = seen.filter((r) => !r.startsWith('write ') && !seen.includes(`write ${r.slice(5)}`));
    assert.deepStrictEqual(reachedNames, [], JSON.stringify(code));
  }
  assert.ok(ran > 400, `only ${ran} scripts were read as loading nothing`);
});

// UI-WEB-702: random scripts around the moves, run against nodes that record a string that reaches one. None read as loading nothing does.
check('UI-WEB-702 no random script read as loading nothing hands a string to a move', () => {
  let seed = 11;
  const random = (m) => { seed = (seed * 48271) % 2147483647; return seed % m; };
  const one = (list) => list[random(list.length)];
  const name = () => one(['a', 'b', 't', 'd']);
  const move = () => one(['append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren', 'appendChild', 'insertBefore']);
  const selector = () => one(['"p"', '"template"', '"template[data-x]"', '"meta"']);
  const node = (d) => (d > 2 ? name() : one([
    name, name, () => `document.querySelector(${selector()})`, () => 'document.body', () => `${node(d + 1)}.parentNode`, () => `${node(d + 1)}.content`,
    () => `${node(d + 1)}.textContent`, () => '"x"', () => '1', () => `[${node(d + 1)}]`, () => `(${name()} = "x")`, () => `${node(d + 1)} || "x"`,
  ])());
  const callback = (d) => one([
    () => `(${name()}) => ${statement(d + 1)}`, () => `${name()} => { ${statement(d + 1)} }`, () => `function (${name()}, ${name()}) { ${statement(d + 1)} }`,
    () => `function ${name()}(${name()}) { ${statement(d + 1)} }`, () => `function (${name()}) { ${statement(d + 1)} }("x")`, name,
  ])();
  const statement = (d) => (d > 2 ? `${node(d)}.${move()}(${node(d)})` : one([
    () => `${node(d + 1)}.${move()}(${node(d + 1)})`, () => `${node(d + 1)}.${move()}(${node(d + 1)}, ${node(d + 1)})`,
    () => `${one(['const', 'let'])} ${name()} = ${node(d + 1)}`, () => `${name()} = ${node(d + 1)}`, () => `{ var ${name()} = ${node(d + 1)} }`,
    () => `document.querySelectorAll(${selector()}).${one(['forEach', 'map'])}(${callback(d)})`, () => `[1].map(${callback(d)})`,
    () => `function ${name()}(${name()}) { ${statement(d + 1)} }`, () => `if (matchMedia("x").matches) { ${statement(d + 1)} }`,
  ])());
  const strings = [];
  const run = (code) => {
    const element = (template) => {
      const self = { textContent: 'x', querySelector: () => element(false), querySelectorAll: (s) => [element(s.startsWith('template'))], closest: () => element(false) };
      for (const to of ['append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren', 'appendChild', 'insertBefore']) {
        self[to] = (...given) => { for (const g of given) if (g !== null && g !== undefined && !(typeof g === 'object' && g.node)) strings.push(to); };
      }
      Object.defineProperty(self, 'parentNode', { get: () => element(false) });
      Object.defineProperty(self, 'content', { get: () => (template ? element(false) : 'x') });
      self.node = true;
      return self;
    };
    const body = element(false);
    const document = { body, querySelector: (s) => element(s.startsWith('template')), querySelectorAll: (s) => [element(s.startsWith('template'))] };
    try { new vm.Script(code).runInNewContext({ document, matchMedia: () => ({ matches: true }) }, { timeout: 100 }); } catch (e) { /* what a script throws moves nothing */ }
  };
  let ran = 0;
  for (let n = 0; n < 6000; n++) {
    const code = Array.from({ length: 1 + random(3) }, () => statement(0)).join(';\n');
    if (judgeScript(code).doubt !== null) continue;
    strings.length = 0;
    run(code);
    ran++;
    assert.deepStrictEqual(strings, [], JSON.stringify(code));
  }
  assert.ok(ran > 300, `only ${ran} scripts were read as loading nothing`);
});

// The work is linear in the length of the script: many scopes, many names and nested functions.
async function cost() {
  const unit = 'const a = (x) => x\ndocument.body.addEventListener("k", (e) => e.key, a)\n[1].forEach(y => y ? y : a(y))\n';
  const shapes = {
    'statements one after another': (m) => unit.replace('\n[1]', '\n;[1]').repeat(m),
    'arrows that nest': (m) => `const f = ${'x => '.repeat(40)}1\n`.repeat(Math.ceil(m / 10)),
    'one name declared in many functions': (m) => '(function (a) { a })(1);\n'.repeat(m * 3),
  };
  const k = keyer();
  for (const [name, shape] of Object.entries(shapes)) {
    const measure = (m) => {
      const html = script(shape(m));
      assert.strictEqual(k.page(html, SAMPLE, { id: 'DS-A' }).whole, null, name);
      const start = process.cpuUsage();
      for (let i = 0; i < 4; i++) k.page(html, SAMPLE, { id: 'DS-A' });
      const used = process.cpuUsage(start);
      return used.user + used.system;
    };
    const { ratio } = await costRatio(measure, 2000, 8, 3);
    check(`UI-WEB-693 the cost of ${name} is linear`, () => assert.ok(ratio < 3, `ratio ${ratio}`));
  }
  const pages = {
    'comment starts that nothing ends': ['<!--', 800000],
    'short comments': ['<!--><!-- a --!>', 80000],
    'comment starts in attribute values and in titles': ['<b title="<!--"></b><title><!--</title>', 3000],
    'style tags that nothing closes': ['<style', 40000],
    'style elements that do not end': ['<style>', 40000],
    'tags that nothing closes': ['<a ', 20000],
    'elements that nest in a template': ['<template><div>', 20000],
  };
  for (const [name, [unit, units]] of Object.entries(pages)) {
    const measure = (m) => {
      const html = unit.repeat(m);
      const start = process.cpuUsage();
      for (let i = 0; i < 10; i++) k.page(html, SAMPLE, { id: 'DS-A' });
      const used = process.cpuUsage(start);
      return used.user + used.system;
    };
    const { ratio } = await costRatio(measure, units, 8, 3);
    check(`UI-WEB-633 the cost of a page of many ${name} is linear`, () => assert.ok(ratio < 3, `ratio ${ratio}`));
  }
  // A `/` that nothing closes is looked for once in its line, not once for each.
  for (const unit of ['(/[', '=/[']) {
    const measure = (m) => {
      const text = unit.repeat(m);
      const start = process.cpuUsage();
      for (let i = 0; i < 4; i++) tokenize(text);
      const used = process.cpuUsage(start);
      return used.user + used.system;
    };
    const { ratio } = await costRatio(measure, 40000, 8, 3);
    check(`UI-WEB-693 the cost of reading a script of many ${unit} is linear`, () => assert.ok(ratio < 3, `ratio ${ratio}`));
  }
}

cost().then(() => {
  for (const f of failures) console.log(f);
  if (failures.length > 0) process.exitCode = 1;
  else console.log(`OK: ui-web-shot-sample-script ${count} cases`);
  reached();
}, (e) => { console.log(e.stack); process.exitCode = 1; });
