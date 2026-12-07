// tests/lib/ui-web-lone-cr-lines-cases.cjs -- the cases of tests/ui-web-class-ownership.test.sh for the lines that a SCOPE finding of the
// class-ownership check names (stack/ui-web/tooling/ui-web-class-ownership.cjs, UI-WEB-86): the line is the line of the stylesheet as written, so every
// line break of the file counts once: LF, CRLF (one break) and a lone CR (CSS Syntax turns it into LF, and an editor shows it as a line break).
// A form feed is no line break here: CSS Syntax turns it into LF, but an editor does not start a new line at it, and the number is for a human to jump to.
// Rows: LF and CRLF files (the line did not change), a CR-only file, mixed line ends, a form feed, and a break inside a comment. Node core only.

'use strict';

const path = require('path');
const { eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs');
const own = require(SCRIPT);

const ID = 'DS-SHEET-BLOCK';
const CSS = 'src/ui/base/controls/sheet-block/design/sheet-block.css';
const ROOT = `@scope ([data-ds="${ID}"], [data-ds^="${ID}@"]) to ([data-ds]) { :scope { margin: 0; } }`;
const RULE = '.sheet-block { margin: 0; }';

// A project of one element whose stylesheet is `css` as written; returns the SCOPE lines of the run.
function scopeLines(css) {
  const root = tmp('ui-web-lone-cr-lines');
  put(root, 'src/ui/base/controls/sheet-block/design/sheet-block.json', {
    level: 'base', id: ID, version: 1, sizes: [], variants: [],
    states: [{ name: 'default', sample: 'src/ui/base/controls/sheet-block/design/samples/default.html' }],
    events: [], textSlots: [], styles: [CSS],
  });
  put(root, 'src/ui/base/controls/sheet-block/design/samples/default.html', `<!doctype html><div data-ds="${ID}" class="sheet-block">x</div>\n`);
  put(root, CSS, css);
  return run(SCRIPT, ['--root', root]).stdout.split('\n').filter((l) => l.startsWith('SCOPE'));
}
// The finding of a rule outside the block, for a stylesheet of the block, the line ends `eol`, and the rule.
const outside = (eol) => scopeLines(`${ROOT}${eol}${RULE}${eol}`);
const found = (line) => [`SCOPE ${CSS} ${ID}: style rule outside the @scope block: ".sheet-block" (line ${line})`];

const rows = [
  // unchanged: LF and CRLF
  ['an LF file: the rule on line 2', '\n', 2],
  ['a CRLF file: the rule on line 2, one break per CRLF', '\r\n', 2],
  ['an LF file: three breaks, the rule on line 4', '\n\n\n', 4],
  ['a CRLF file: three breaks, the rule on line 4', '\r\n\r\n\r\n', 4],
  // the defect: a lone CR is a line break
  ['a CR-only file: the rule on line 2', '\r', 2],
  ['a CR-only file: three breaks, the rule on line 4', '\r\r\r', 4],
  ['mixed line ends CR, CRLF and LF: three breaks, the rule on line 4', '\r\r\n\n', 4],
  ['mixed line ends LF, CR and CRLF: three breaks, the rule on line 4', '\n\r\r\n', 4],
  ['a CR, a form feed and an LF: CR and LF are two breaks, the rule on line 3', '\r\f\n', 3],
  // a form feed alone is no line break for the number
  ['a form feed alone: the rule stays on line 1', '\f', 1],
  ['a form feed and a CRLF: one break, the rule on line 2', '\f\r\n', 2],
];
for (const [label, eol, line] of rows) {
  eq(`UI-WEB-86 ${label}`, found(line).join('\n'), outside(eol).join('\n'));
}

// A break inside a comment before the rule counts too (the rule starts after it).
eq('UI-WEB-86 a CR inside a comment before the rule: the rule on line 3', found(3).join('\n'), scopeLines(`${ROOT}\n/* a\rb */ ${RULE}\n`).join('\n'));

// The blocks the scanner returns carry the same lines.
const linesOf = (css) => JSON.stringify(own.scanCss(css).blocks.map((b) => b.line));
eq('UI-WEB-86 the blocks of a CR-only file are on lines 1, 2, 3', JSON.stringify([1, 2, 3]), linesOf('a { }\rb { }\rc { }\r'));
eq('UI-WEB-86 the blocks of a CRLF file are on lines 1, 2, 3', JSON.stringify([1, 2, 3]), linesOf('a { }\r\nb { }\r\nc { }\r\n'));
eq('UI-WEB-86 the blocks of an LF file are on lines 1, 2, 3', JSON.stringify([1, 2, 3]), linesOf('a { }\nb { }\nc { }\n'));
eq('UI-WEB-86 a form feed between blocks moves no line', JSON.stringify([1, 1, 1]), linesOf('a { }\fb { }\fc { }\f'));

finish('ui-web-lone-cr-lines (the line of a SCOPE finding counts LF, CRLF as one and a lone CR, and not a form feed)');
