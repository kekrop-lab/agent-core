// tests/lib/ui-web-lone-cr-html-lines-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the lines that the finding lines of the embed command name
// for an HTML sample (stack/ui-web/tooling/ui-web-markup.cjs `lineOf`, ui-web-embed-convert.cjs `lineAt`): the line is the line of the sample as written, so
// every line break of the file counts once: LF, CRLF (one break) and a lone CR, the same rule as for a stylesheet (tests/lib/ui-web-lone-cr-lines-cases.cjs).
// A form feed is no line break: an editor does not start a new line at it, and the number is for a human to jump to. Rows: `lineOf` itself, the
// EMBED-DRIFT line of `check` and the CONVERT-COPY line of `convert`, for LF, CRLF, CR-only, mixed line ends and a form feed. Node core only.

'use strict';

const path = require('path');
const { eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-web', 'tooling');
const EMBED = path.join(TOOLING, 'ui-web-embed.cjs');
const markup = require(path.join(TOOLING, 'ui-web-markup.cjs'));

const DIR = 'src/ui/base/controls/btn';
const SAMPLE = `${DIR}/design/samples/default.html`;
const PAGE = 'src/ui/base/controls/page/design/samples/default.html';

// A project of one button element and a page whose sample is `page`; the button sample is `btnSample`.
function project(btnSample, page) {
  const root = tmp('ui-web-lone-cr-html-lines');
  put(root, `${DIR}/design/btn.json`, { level: 'base', id: 'DS-BUTTON', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE }], events: [], textSlots: [], styles: [`${DIR}/design/btn.css`] });
  put(root, `${DIR}/design/btn.css`, '.btn { }\n');
  put(root, SAMPLE, btnSample);
  put(root, 'src/ui/base/controls/page/design/page.json', { level: 'base', id: 'DS-PAGE', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: PAGE }], events: [], textSlots: [], styles: ['src/ui/base/controls/page/design/page.css'] });
  put(root, 'src/ui/base/controls/page/design/page.css', '.page { }\n');
  put(root, PAGE, page);
  put(root, '.claude/ui-web.json', {});
  return root;
}
const lines = (r) => r.stdout.split('\n').filter((l) => l !== '');

// An instance with a stale title: drift. A copy with no mark of an unmarked sample: converted.
const STATE = 'data-ds-state="default"';
const stale = (a, b) => `<main data-ds="DS-PAGE@1" class="page">${a}${b}  <button data-ds="DS-BUTTON@1" class="btn" title="OLD" ${STATE}>Go</button>${a}</main>${a}`;
const copy = (a, b) => `<main data-ds="DS-PAGE@1" class="page">${a}${b}  <button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>${a}</main>${a}`;
const BTN_MARKED = `<button data-ds="DS-BUTTON@1" class="btn" title="tip" ${STATE}>Go</button>\n`;
const BTN_PLAIN = '<button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n';

// [label, the break before the button, the second break, the line the button is on]
const rows = [
  ['an LF sample', '\n', '\n', 3],
  ['a CRLF sample', '\r\n', '\r\n', 3],
  ['a CR-only sample', '\r', '\r', 3],
  ['mixed line ends CR then CRLF', '\r', '\r\n', 3],
  ['mixed line ends LF then CR', '\n', '\r', 3],
  ['mixed line ends CRLF then LF', '\r\n', '\n', 3],
  ['a form feed and a CR: the form feed is no break', '\f', '\r', 2],
];
for (const [label, a, b, line] of rows) {
  // `lineOf` of the button start tag, whatever the finding.
  const page = copy(a, b);
  eq(`HTML lone CR: lineOf, ${label}`, line, markup.lineOf(page, page.indexOf('<button')));

  const drift = lines(run(EMBED, ['check', '--root', project(BTN_MARKED, stale(a, b))]));
  eq(`HTML lone CR: the EMBED-DRIFT line of check, ${label}`, `EMBED-DRIFT ${PAGE}:${line} DS-BUTTON default`, drift.join('|'));

  const conv = lines(run(EMBED, ['convert', '--dry-run', '--root', project(BTN_PLAIN, copy(a, b))]));
  eq(`HTML lone CR: the CONVERT-COPY line of convert, ${label}`, `CONVERT-COPY ${PAGE}:${line} DS-BUTTON default`, conv.filter((l) => l.startsWith('CONVERT-COPY')).join('|'));
}

// Breaks that are not adjacent are not one CRLF.
eq('HTML lone CR: a CR and an LF that are not adjacent are two breaks', 3, markup.lineOf('a\rb\nc', 4));
eq('HTML lone CR: a CRLF is one break', 2, markup.lineOf('a\r\nb', 3));
eq('HTML lone CR: a lone CR is not before its own offset', 1, markup.lineOf('a\r', 1));

finish('ui-web-lone-cr-html-lines (the line of an embed or convert finding counts LF, CRLF as one and a lone CR, and not a form feed)');
