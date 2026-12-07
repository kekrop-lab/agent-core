// tests/lib/ui-web-html-whitespace-cases.cjs - the cases of tests/ui-web-class-ownership.test.sh for the white space of HTML in the sample
// readers of stack/ui-web (tooling/ui-web-class-ownership.cjs, whose tag reader tooling/ui-web-markup.cjs shares; facts UI-WEB-74 and UI-WEB-110,
// whose unit is the class names of a node as a browser reads them). HTML ends a tag name, separates attributes and splits the value of `class`
// at a tab, a newline, a form feed, a carriage return and a space and nowhere else: U+00A0 and the other Unicode spaces, and a vertical tab, are
// characters of a name and of a class. The CSS side of the same distinction is in tests/lib/ui-web-css-escape-ownership-cases.cjs.
// Node core only.

'use strict';

const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const own = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs'));
const markup = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-markup.cjs'));

const NBSP = '\u00a0';
// Characters JavaScript `\s` takes that are not HTML white space: they stay inside a name and inside a class.
const NOT_HTML_WS = [['U+00A0', NBSP], ['U+2003', '\u2003'], ['U+3000', '\u3000'], ['U+FEFF', '\ufeff'], ['U+2028', '\u2028'], ['a vertical tab', '\v']];
const HTML_WS = [['a tab', '\t'], ['a newline', '\n'], ['a form feed', '\f'], ['a carriage return', '\r'], ['a space', ' ']];

const j = (a) => JSON.stringify([...a].sort());
const classesOf = (html, id = 'DS-A') => j(own.scanSample(html).owned.get(id) || []);

// ---- UI-WEB-74: the split of a class value --------------------------------------------------------------------------------------------------
for (const [label, ch] of HTML_WS) {
  eq(`UI-WEB-74 ${label} between two classes splits them (control)`, j(['a', 'b']), classesOf(`<div data-ds="DS-A" class="a${ch}b"></div>`));
}
for (const [label, ch] of NOT_HTML_WS) {
  eq(`UI-WEB-74 ${label} inside a class value is a character of one class`, j([`a${ch}b`, 'c']), classesOf(`<div data-ds="DS-A" class="a${ch}b c"></div>`));
  eq(`UI-WEB-74 ${label} around a class value is part of the class, never trimmed`, j([`${ch}a${ch}`]), classesOf(`<div data-ds="DS-A" class="${ch}a${ch}"></div>`));
}
eq('UI-WEB-74 an unquoted class value ends at an HTML white space and not at U+00A0', j([`a${NBSP}b`]), classesOf(`<div data-ds="DS-A" class=a${NBSP}b></div>`));
eq('UI-WEB-74 an unquoted class value with a tab after it ends there (control)', j(['a']), classesOf('<div data-ds="DS-A" class=a\t></div>'));

// ---- UI-WEB-74: the scans of a tag ----------------------------------------------------------------------------------------------------------
// a tag name runs to the first HTML white space, "/" or ">": `p<NBSP>class` is one name, so that element has no class
eq('UI-WEB-74 U+00A0 inside a tag name does not end it: the attributes of <p<NBSP>class="b"> are not read', j(['a']), classesOf(`<div data-ds="DS-A" class="a"><p${NBSP}class="b"></p></div>`));
eq('UI-WEB-74 a vertical tab inside a tag name does not end it either', j(['a']), classesOf('<div data-ds="DS-A" class="a"><p\vclass="b"></p></div>'));
// an attribute name runs to the first HTML white space, "=", "/" or ">"
eq('UI-WEB-74 U+00A0 inside an attribute name does not end it: x<NBSP>class="b" is one attribute, not the class', j([]), classesOf(`<div data-ds="DS-A" x${NBSP}class="b"></div>`));
eq('UI-WEB-74 U+00A0 right after a quoted value does not separate attributes: it starts the next attribute name', j([]), classesOf(`<div data-ds="DS-A"${NBSP}class="b"></div>`));
eq('UI-WEB-74 U+00A0 after a space after an attribute name is not skipped before "=": class <NBSP>="b" has no value', j([]), classesOf(`<div data-ds="DS-A" class ${NBSP}="b"></div>`));
eq('UI-WEB-74 a form feed separates attributes (control)', j(['b']), classesOf('<div data-ds="DS-A"\fclass="b"></div>'));
eq('UI-WEB-74 a form feed between an attribute name and "=" is skipped (control)', j(['b']), classesOf('<div data-ds="DS-A" class\f="b"></div>'));
eq('UI-WEB-74 U+00A0 between an attribute name and "=" is part of the name: class<NBSP>="b" is not the class', j([]), classesOf(`<div data-ds="DS-A" class${NBSP}="b"></div>`));
eq('UI-WEB-74 U+00A0 after "=" starts an unquoted value: class=<NBSP>"b" is the class <NBSP>"b"', j([`${NBSP}"b"`]), classesOf(`<div data-ds="DS-A" class=${NBSP}"b"></div>`));
eq('UI-WEB-74 a tab after "=" and before the quote is skipped (control)', j(['b']), classesOf('<div data-ds="DS-A" class=\t"b"></div>'));
// an end tag: the name is the text up to the first HTML white space; one that carries U+00A0 closes nothing
const nested = (end) => `<div data-ds="DS-A"><div data-ds="DS-B" class="x"></div${end}><p class="y"></p></div>`;
eq('UI-WEB-74 an end tag followed by a tab closes its element: p is owned by DS-A (control)', j(['y']), classesOf(nested('\t'), 'DS-A'));
eq('UI-WEB-74 an end tag followed by U+00A0 is another name and closes nothing: p stays under DS-B', j(['x', 'y']), classesOf(nested(NBSP), 'DS-B'));
eq('UI-WEB-74 and DS-A owns no class then', j([]), classesOf(nested(NBSP), 'DS-A'));
// the end of a raw-text element: `</style<NBSP>>` is text in it
const styled = (end) => `<style>.x{}</style${end}><div data-ds="DS-A" class="a"></div></style>`;
eq('UI-WEB-74 a style end tag followed by a tab ends the style: the div is read (control)', j(['a']), classesOf(styled('\t')));
eq('UI-WEB-74 </style<NBSP>> is text in the style element: the div after it is no element', j([]), classesOf(styled(NBSP)));

// ---- UI-WEB-110: the root classes and the id of a root ----------------------------------------------------------------------------------------
eq('UI-WEB-110 the root class of a sample with U+00A0 in the value is the one class a browser reads', j([`r${NBSP}s`, 't']), j(own.scanSample(`<div data-ds="DS-A" class="r${NBSP}s t"></div>`).roots[0].classes));
eq('UI-WEB-110 a tab and a newline split the root classes (control)', j(['r', 's', 't']), j(own.scanSample('<div data-ds="DS-A" class="r\ts\nt"></div>').roots[0].classes));
eq('UI-WEB-110 U+00A0 around the data-ds value is part of the id, never trimmed', `${NBSP}DS-A${NBSP}`, own.scanSample(`<div data-ds="${NBSP}DS-A${NBSP}@1"></div>`).roots[0].id);
eq('UI-WEB-110 a tab and a newline around the whole data-ds value are trimmed (control)', 'DS-A', own.scanSample('<div data-ds="\tDS-A@1\n"></div>').roots[0].id);
eq('UI-WEB-110 a data-ds value of U+00A0 only is an id, not an empty one', 1, own.scanSample(`<div data-ds="${NBSP}" class="r"></div>`).roots.length);

// ---- the tag reader the markup scanner shares -------------------------------------------------------------------------------------------------
{
  const end = markup.tokenize(`<div>x</div${NBSP}></div>`).filter((t) => t.type === 'end');
  eq('UI-WEB-74 the markup scanner names an end tag by the text up to an HTML white space only: </div<NBSP>> is the name div<NBSP>', JSON.stringify([`div${NBSP}`, 'div']), JSON.stringify(end.map((t) => t.name)));
  eq('UI-WEB-74 an end tag with a tab in it is named div (control)', JSON.stringify(['div']), JSON.stringify(markup.tokenize('<div></div\t>').filter((t) => t.type === 'end').map((t) => t.name)));
  const html = `<a${NBSP}b c="1">`;
  eq('UI-WEB-74 the offset after a tag name stops at an HTML white space: U+00A0 is inside the name', 4, markup.nameEnd(html, markup.elements(html)[0]));
  const tagText = `<div${NBSP} y="2">`;
  const el = markup.elements(tagText)[0];
  eq('UI-WEB-74 removing an attribute takes the HTML white space before it and leaves U+00A0', `<div${NBSP}>`, markup.applyEdits(tagText, [markup.removal(tagText, el, el.spans[0])]));
  const t = markup.tokenize(`<style>a</style${NBSP}>b</style>`);
  eq('UI-WEB-74 the markup scanner ends a style element at </style> only: the end tag with U+00A0 is text in it', JSON.stringify(['start', 'end']), JSON.stringify(t.map((x) => x.type)));
  const vt = markup.elements('<div\vx="1"></div>')[0];
  check('UI-WEB-74 a vertical tab does not end a tag name in the markup scanner either', vt.name === 'div\vx="1"', vt.name);
}

finish('ui-web-html-whitespace (the split of a class value, the scans of a tag, an end tag and a raw-text end tag, and the root class and id of a sample, on HTML white space only)');
