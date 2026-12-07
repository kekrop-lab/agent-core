// tests/lib/ui-web-icons-escape-cases.cjs - the cases of tests/ui-web-icons.test.sh for the name of `url(` written with a CSS escape and for the
// white space of CSS in and around an icon url() (stack/ui-web/tooling/ui-web-icons.cjs; fact UI-WEB-55). A function name is an identifier, so
// `\75 rl(x.svg)` is `url(x.svg)` to a browser and gets the same data: URL; a function whose name only ends in `url` is another function. The
// white space of a url() is space, tab, newline, carriage return and form feed: U+00A0 (the byte 0xA0 that ends a UTF-8 letter such as
// U+00E0) is a character of the file name. The stylesheet is handled as bytes (latin1), so the sources below carry the bytes as escapes and
// stay ASCII. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const { ratioRows } = require('./cost-ratio-rows.cjs');
const icons = require(path.resolve(__dirname, '..', '..', 'stack', 'ui-web', 'tooling', 'ui-web-icons.cjs'));
const SVG = '<svg/>\n';
const DATA = `data:image/svg+xml,${icons.encode(Buffer.from(SVG))}`;

// The style directory holds x.svg, a file named with the letter U+00E0 (bytes C3 A0) and one named with U+00A0 first (bytes C2 A0).
const root = tmp('ui-web-icons-escape');
const NAMES = { 'x.svg': 'x.svg', a: '\u00e0.svg', nb: '\u00a0x.svg', 'y.svg': 'y.svg' };
for (const rel of Object.values(NAMES)) put(root, `design/style/${rel}`, SVG);
const dir = path.join(root, 'design', 'style');

// The bytes of a stylesheet text as the tool reads them: UTF-8 bytes, one character each.
const bytes = (text) => Buffer.from(text, 'utf8').toString('latin1');
const inline = (css) => icons.inline(root, dir, 'design/style/s.css', bytes(css));
const out = (css) => Buffer.from(inline(css).text, 'latin1').toString('utf8');
const inlined = (css, rest) => out(css) === rest;

// ---- UI-WEB-55: the name of url( written with an escape ---------------------------------------------------------------------------------------
{
  eq('UI-WEB-55 the plain url( is inlined (control)', `.a { m: url(${DATA}); }`, out('.a { m: url(x.svg); }'));
  for (const name of ['\\75 rl', 'U\\52 L', '\\000075 rl', 'u\\72 l', '\\75\\72\\6c ', 'ur\\6c ', '\\55 \\52 \\4c ', 'ur\\l', '\\u\\r\\l']) {
    const css = `.a { m: ${name}(x.svg); }`;
    check(`UI-WEB-55 ${name}(x.svg) is inlined as url(x.svg) is`, inlined(css, `.a { m: ${name}(${DATA}); }`), out(css));
    const q = `.a { m: ${name}("x.svg"); }`;
    check(`UI-WEB-55 ${name}("x.svg") is inlined, quotes kept`, inlined(q, `.a { m: ${name}("${DATA}"); }`), out(q));
  }
  // a function whose name merely ends in url, or holds an escape that is not a letter of url, is another function
  for (const name of ['xurl', '-url', '_url', '0url', 'x\\75 rl', '\\2d url', '\\2d \\75 rl', 'url\\ ', 'ur\\6d ', '\\78 url', 'url-', 'my-url', 'ur\\l\\l']) {
    const css = `.a { m: ${name}(x.svg); }`;
    eq(`UI-WEB-55 ${name}(x.svg) is not url( and is left as written`, css, out(css));
  }
  // the name decoded is `url` only when it is the whole identifier: a preceding or following identifier character makes another name
  eq('UI-WEB-55 a letter above U+0080 before url is a part of the name', '.a { m: \u00e9url(x.svg); }', out('.a { m: \u00e9url(x.svg); }'));
  eq('UI-WEB-55 an escaped url after a space is a url', `.a { m: x \\75 rl(${DATA}); }`, out('.a { m: x \\75 rl(x.svg); }'));
  eq('UI-WEB-55 an escaped url inside a comment is untouched', '/* \\75 rl(x.svg) */ .a { m: 1; }', out('/* \\75 rl(x.svg) */ .a { m: 1; }'));
  eq('UI-WEB-55 two urls, one escaped, one plain, are both inlined', `.a { m: url(${DATA}), \\75 rl(${DATA}); }`, out('.a { m: url(x.svg), \\75 rl(y.svg); }'));
}

// ---- UI-WEB-55: the white space of CSS in and around an icon url() ----------------------------------------------------------------------------
{
  const ws = [['a space', ' '], ['a tab', '\t'], ['a newline', '\n'], ['a carriage return', '\r'], ['a form feed', '\f'], ['a carriage return and a newline', '\r\n']];
  for (const [label, w] of ws) {
    const css = `.a { m: url(${w}x.svg${w}); }`;
    check(`UI-WEB-55 ${label} around a bare icon url() is kept and the icon is inlined`, inlined(css, `.a { m: url(${w}${DATA}${w}); }`), JSON.stringify(out(css)));
    const q = `.a { m: url(${w}"x.svg"${w}); }`;
    check(`UI-WEB-55 ${label} around a quoted icon url() is kept and the icon is inlined`, inlined(q, `.a { m: url(${w}"${DATA}"${w}); }`), JSON.stringify(out(q)));
  }
  // U+00A0 is no white space: it is a character of the file name, so the file named so is inlined and another is not found
  eq('UI-WEB-55 a file named with the letter U+00E0 (its UTF-8 bytes end in 0xA0) is inlined', `.a { m: url(${DATA}); }`, out('.a { m: url(\u00e0.svg); }'));
  eq('UI-WEB-55 the same file named in quotes is inlined', `.a { m: url("${DATA}"); }`, out('.a { m: url("\u00e0.svg"); }'));
  eq('UI-WEB-55 a file whose name starts with U+00A0 is inlined', `.a { m: url(${DATA}); }`, out('.a { m: url(\u00a0x.svg); }'));
  const missing = inline('.a { m: url(\u00a0y.svg); }');
  check('UI-WEB-55 U+00A0 before a name is a part of the name: the file `<U+00A0>y.svg` does not exist (an error, not a skipped url)', missing.errors.length === 1 && missing.errors[0].endsWith('the icon file does not exist'), JSON.stringify(missing.errors));
  // a vertical tab is no CSS white space either, and a url token cannot hold it: the text is left as written
  eq('UI-WEB-55 a vertical tab in an unquoted url() is left as written', '.a { m: url(x.svg\u000b); }', out('.a { m: url(x.svg\u000b); }'));
}

////// ---- the cost: the scan reads a stylesheet in linear time (the cost ratio of tests/lib/cost-ratio-rows.cjs; never a number of milliseconds) -------------
// Each N is the size at which 8 runs of N/8 units cost about 150 ms on the host that wrote the row; `reps` reads of the same input fill the rest. The
// `url(` rows are small and read many times: on the scan that reads the argument of each `url(` to the end of the text (a `(` that does not end it) the
// whole run of N units costs 64 times the small run, and such a regression turns the row red in seconds, not in minutes. The rows spawn no child
// process: the work is a call in this process, so the CPU time of the process is the cost of the work.
(async () => {
  const run = (css) => icons.inline(root, dir, 'design/style/s.css', css);
  // work: the stylesheet is left as written ('same') or every icon of it is inlined ('inlined'); the answer is a boolean
  const same = (css) => run(css).text === css;
  const inlinedAll = (css) => { const t = run(css).text; return t.includes(DATA) && !t.includes('x.svg') && !t.includes('y.svg'); };
  const b = (make) => (m) => bytes(make(m));
  await ratioRows([
    { label: 'an identifier of letters with no parenthesis', n: 80000, reps: 519, build: b((m) => `.a { m: ${'u'.repeat(m)}; }`), work: same, expected: () => 'true' },
    { label: 'an identifier of escapes `\\75 ` with no parenthesis', n: 32000, reps: 130, build: b((m) => `.a { m: ${'\\75 '.repeat(m)}; }`), work: same, expected: () => 'true' },
    { label: 'an identifier of escapes `\\75 ` before a parenthesis', n: 16000, reps: 41, build: b((m) => `.a { m: ${'\\75 '.repeat(m)}(x.svg); }`), work: same, expected: () => 'true' },
    { label: 'an identifier of letters before a parenthesis', n: 160000, reps: 327, build: b((m) => `.a { m: ${'u'.repeat(m)}(x.svg); }`), work: same, expected: () => 'true' },
    { label: 'url( of a raster image each', n: 40000, reps: 7, build: b((m) => `.a { m: ${'url(x.png) '.repeat(m)}; }`), work: same, expected: () => 'true' },
    { label: 'url( with a plain icon each (every one reads its file)', n: 1280, reps: 1, build: b((m) => `.a { m: ${'url(x.svg) '.repeat(m)}; }`), work: inlinedAll, expected: () => 'true' },
    { label: 'escaped url( of a raster image each', n: 40000, reps: 4, build: b((m) => `.a { m: ${'\\75 rl(x.png) '.repeat(m)}; }`), work: same, expected: () => 'true' },
    { label: 'escaped url( with an icon each (every one reads its file)', n: 80, reps: 6, build: b((m) => `.a { m: ${'\\75 rl(x.svg) '.repeat(m)}; }`), work: inlinedAll, expected: () => 'true' },
    { label: 'url( and a run of spaces', n: 2560000, reps: 17, build: b((m) => `.a { m: url(${' '.repeat(m)}x.svg); }`), work: inlinedAll, expected: () => 'true' },
    { label: 'url( and a run of tabs and newlines', n: 1280000, reps: 14, build: b((m) => `.a { m: url(${'\t\n'.repeat(m)}x.svg); }`), work: inlinedAll, expected: () => 'true' },
    { label: 'url( and a run of non-breaking bytes', n: 320000, reps: 41, build: b((m) => `.a { m: url(x${'\u00a0'.repeat(m)}); }`), work: same, expected: () => 'true' },
    { label: 'a comment that is not closed after escapes', n: 80000, reps: 82, build: b((m) => `/* ${'\\75 '.repeat(m)}`), work: same, expected: () => 'true' },
    { label: 'url( repeated and never closed', n: 1000, reps: 519, build: b((m) => `.a { m: ${'url('.repeat(m)}; }`), work: same, expected: () => 'true' },
    { label: 'url( repeated and one a.png) at the end', n: 1000, reps: 519, build: b((m) => `.a { m: ${'url('.repeat(m)}a.png) }`), work: same, expected: () => 'true' },
    { label: 'escaped url( written without a space after the escape, not closed', n: 1000, reps: 162, build: b((m) => `.a { m: ${'\\75rl('.repeat(m)}; }`), work: same, expected: () => 'true' },
  ], 'UI-WEB-55', check);
  // a nested url( reads as a url of its own: the inner icon is inlined, the outer one has no argument
  eq('UI-WEB-55 a url( inside an unclosed url( is a url of its own: the inner icon is inlined', `.a { m: url(url(${DATA}); }`, out('.a { m: url(url(x.svg); }'));
  finish('ui-web-icons-escape (the name of url( written with a CSS escape is url(, a function whose name ends in url is not, the white space of CSS around an icon url(), U+00A0 as a character of a file name, and the cost ratios)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
