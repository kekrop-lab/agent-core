// tests/lib/ui-web-embed-lineof-cases.cjs -- the line lookup of the ui-web tools is linear in the size of the file (fact UI-WEB-209: the cost
// of a tool is bounded by the size of what it processes). Three parts: (1) `markup.lineOf` answers the same line as the scan from the start
// of the text it replaced, on the edge cases and on random texts; (2) the line of a rule that the class-ownership scan names is the line of
// the file; (3) the work is judged by a ratio of CPU times inside one process (tests/lib/cost-ratio.cjs), never by a wall-clock ceiling:
// `refresh` on a page of N instances (one `lineOf` per instance) and the scan of a stylesheet of N rules (one line per rule). Node core
// only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { costRatio } = require('./cost-ratio.cjs');

const tooling = path.join(fx.repo, 'stack', 'ui-web', 'tooling');
const embed = require(path.join(tooling, 'ui-web-embed.cjs'));
const markup = require(path.join(tooling, 'ui-web-markup.cjs'));
const ownership = require(path.join(tooling, 'ui-web-class-ownership.cjs'));

// The lookup that `lineOf` replaced: a scan from the start of the text for every call. It is the reference of the comparison.
function scanLineOf(text, at) {
  let line = 1;
  // A break is an LF, a CRLF (one) or a lone CR, at the offset of its last character.
  const BREAK = /\r\n?|\n/g;
  for (let m = BREAK.exec(text); m !== null && m.index + m[0].length - 1 < at; m = BREAK.exec(text)) line++;
  return line;
}

// A fixed generator, so a failure reproduces: the same numbers on every run.
function prng(seed) {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

// ---- (1) the same line as the scan on every input ------------------------------------------------------------------------------------
const L = (label, text, at, expected) => eq(`UI-WEB-209 lineOf ${label}`, expected, markup.lineOf(text, at));
L('of an empty text at 0', '', 0, 1);
L('of offset 0', 'a\nb', 0, 1);
L('of the newline itself belongs to its own line', 'a\nb', 1, 1);
L('of the character after a newline', 'a\nb', 2, 2);
L('of the end of a text without a trailing newline', 'a\nb', 3, 2);
L('of the end of a text with a trailing newline', 'a\n', 2, 2);
L('of the end of a text of one line', 'abc', 3, 1);
L('of a CRLF: the LF ends the line', 'a\r\nb', 2, 1);
L('of a CRLF: the character after it', 'a\r\nb', 3, 2);
L('of a lone CR: a line break', 'a\rb', 2, 2);
L('of two lone CRs and an LF: three breaks', 'a\r\rb\nc', 6, 4);
L('of several empty lines', '\n\n\nx', 3, 4);
L('of an offset past the end of the text', 'a\nb\nc', 100, 3);
L('of an offset past the end of a text without a newline', 'abc', 100, 1);

// Many texts, so the few entries that `lineOf` keeps are evicted and asked about again; two strings of the same content are one text.
const rnd = prng(1252);
const pieces = ['a', 'b', ' ', '\n', '\n', '\r', '\r\n', '<p>', '\n\n'];
const randomText = () => {
  let t = '';
  for (let n = rnd(40), i = 0; i < n; i++) t += pieces[rnd(pieces.length)];
  return t;
};
const texts = Array.from({ length: 60 }, randomText);
texts.push('', '\n', '\r', '\r\n', '\n\n\n');
let compared = 0;
const different = [];
for (let round = 0; round < 6; round++) {
  for (const t of texts) {
    const copy = (t + '.').slice(0, -1);
    for (let at = 0; at <= t.length + 2; at += 1 + rnd(3)) {
      const want = scanLineOf(t, at);
      compared++;
      if (markup.lineOf(t, at) !== want || markup.lineOf(copy, at) !== want) different.push(`${JSON.stringify(t)} at ${at}`);
    }
    // The ends of the text, always.
    for (const at of [0, t.length]) {
      compared++;
      if (markup.lineOf(t, at) !== scanLineOf(t, at)) different.push(`${JSON.stringify(t)} at ${at}`);
    }
  }
}
check('UI-WEB-209 lineOf on random texts: some offsets were compared', compared > 5000, `${compared} compared`);
eq(`UI-WEB-209 lineOf on random texts: ${compared} offsets, no difference from the scan from the start`, '', different.slice(0, 3).join('; '));

// ---- (2) the line of a rule of a stylesheet is the line of the file ------------------------------------------------------------------
// The rules are written with a random number of newlines before them, so the line of each is known when it is written.
function stylesheet(rules, eol) {
  let css = '';
  let line = 1;
  const lines = [];
  for (let i = 0; i < rules; i++) {
    for (let n = rnd(4), j = 0; j < n; j++) { css += eol; line++; }
    lines.push(line);
    css += `.r${i} { color: red; }`;
    css += i % 7 === 0 ? ` /* a comment${eol}over two lines */${eol}` : eol;
    line += i % 7 === 0 ? 2 : 1;
  }
  return { css, lines };
}
for (const [name, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) {
  const { css, lines } = stylesheet(300, eol);
  const got = ownership.scanCss(css).blocks.map((b) => b.line);
  eq(`UI-WEB-209 scanCss: the line of each of 300 rules written with ${name} is the line of the file`, lines.join(','), got.join(','));
}
{
  const css = '/* top */\n@media (min-width: 1px) {\n  .a { color: red; }\n\n  .b { color: red; }\n}\n\n.c { }';
  eq('UI-WEB-209 scanCss: the lines of a nested rule and of a rule without a trailing newline', '2,3,5,8', ownership.scanCss(css).blocks.map((b) => b.line).join(','));
}

// ---- (3) the cost is linear: a ratio of CPU times, not a wall-clock ceiling --------------------------------------------------------------
const cpu = () => { const c = process.cpuUsage(); return c.user + c.system; };
// The bound of the ratio of tests/lib/ui-web-embed-convert-scale-cases.cjs: linear work gives about 1, a scan from the start per
// element gives 4 and more (about 36 for the stylesheet).
const BOUND = 2.5;

const DIR = 'src/ui/base/controls/btn';
const SAMPLE = `${DIR}/design/samples/default.html`;
const PAGE = 'src/ui/base/controls/page/design/samples/default.html';
const btn = (label) => `<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default">${label}</button>`;

// A project of one button element and a page that holds n instances of it, one per line.
function project(n) {
  const root = tmp('ui-web-embed-lineof');
  put(root, `${DIR}/design/btn.json`, { level: 'base', id: 'DS-BUTTON', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE }], events: [], textSlots: [], styles: [`${DIR}/design/btn.css`] });
  put(root, `${DIR}/design/btn.css`, '.btn { }\n');
  put(root, SAMPLE, `${btn('Go')}\n`);
  put(root, 'src/ui/base/controls/page/design/page.json', { level: 'base', id: 'DS-PAGE', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: PAGE }], events: [], textSlots: [], styles: ['src/ui/base/controls/page/design/page.css'] });
  put(root, 'src/ui/base/controls/page/design/page.css', '.page { }\n');
  put(root, PAGE, `<main data-ds="DS-PAGE@1" class="page">\n${Array.from({ length: n }, () => `  ${btn('Go')}\n`).join('')}</main>\n`);
  put(root, '.claude/ui-web.json', {});
  return root;
}

(async () => {
  // A hang guard on a real-time timer, far above any host (tests/lib/slow-clock.cjs fakes Date.now, not setTimeout).
  const guard = setTimeout(() => { process.stderr.write(`FAIL [UI-WEB-209 the line lookup case hangs: no result after 180 s]${String.fromCharCode(10)}`); process.exit(1); }, 180000);

  // `refresh` of a page of N instances: N copies against 8 runs of N/8 copies. The files are written before the clock starts.
  const N = 16000;
  let last = null;
  const refreshCost = async (n) => {
    const args = embed.parseArgs(['refresh', '--root', project(n)]);
    const c0 = cpu();
    const r = await embed.refresh(args);
    const us = cpu() - c0;
    if (n === N) last = r.lines[r.lines.length - 1];
    return us;
  };
  const page = await costRatio(refreshCost, N, 8, 3);
  eq(`UI-WEB-209 refresh reads the ${N} instances of a page`, `ui-web-embed: OK (0 refreshed, ${N} unchanged)`, last);
  check('UI-WEB-209 the work of refresh is bounded by the input: N instances cost less than 2.5 times the CPU time of 8 runs of N/8 instances (the line of an instance is found by a search, not by a scan of the file)', page.ratio < BOUND, `ratio ${page.ratio.toFixed(2)} (${page.whole} us against ${page.parts} us)`);

  // The scan of a stylesheet of N rules, 32 scans of fresh texts in one measure, so the small side (8 measures) is about 150 ms and a step of the CPU clock (16 ms) is a tenth of it.
  const M = 4000;
  const TEXTS = 32;
  const scanCost = async (m) => {
    const fresh = Array.from({ length: TEXTS }, (_, k) => k).map((k) => `${Array.from({ length: m }, (_, i) => `.r${k}-${i} { color: red; }\n`).join('')}`);
    const c0 = cpu();
    let blocks = 0;
    for (const css of fresh) blocks += ownership.scanCss(css).blocks.length;
    const us = cpu() - c0;
    if (blocks !== TEXTS * m) throw new Error(`the scan found ${blocks} rules of ${TEXTS * m}`);
    return us;
  };
  const sheet = await costRatio(scanCost, M, 8, 3);
  check('UI-WEB-209 the work of the class-ownership scan is bounded by the input: N rules cost less than 2.5 times the CPU time of 8 runs of N/8 rules (the line of a rule is counted on, not found by a scan of the stylesheet)', sheet.ratio < BOUND, `ratio ${sheet.ratio.toFixed(2)} (${sheet.whole} us against ${sheet.parts} us)`);

  clearTimeout(guard);
  finish('ui-web-embed line lookup (lineOf equals the scan on every input, a rule is on the line of the file, N elements cost about as much as 8 runs of N/8)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
