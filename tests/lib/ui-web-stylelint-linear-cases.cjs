// tests/lib/ui-web-stylelint-linear-cases.cjs - the cases of tests/ui-web-stylelint.test.sh for the cost of the raw-length pattern of the shipped
// stylelint config (stack/ui-web/tooling/stylelint.config.cjs; fact UI-WEB-10): the body of a url( is skipped once, from the left, so a value is read in
// linear time (a lookbehind for an open url( at every position was quadratic in the length of the value), and the findings are those of the pattern
// it replaces: a random corpus of plain values is judged by both. Test sources are ASCII only. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const { ratioRows, BOUND } = require('./cost-ratio-rows.cjs');
const { costRatio } = require('./cost-ratio.cjs');

const repo = path.resolve(__dirname, '..', '..');
const configModule = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'stylelint.config.cjs'));

const root = tmp('ui-web-stylelint-linear');
put(root, 'design/style/tokens.css', ':root {\n  --space-2: 8px;\n}\n');
const everyProperty = configModule.build(root).rules['declaration-property-value-disallowed-list'][0]['/.*/'];
const RAW_UNIT = everyProperty[0];

// The pattern as it was before the skip of url( bodies: the lookbehind at every position. Plain spellings only (the units are the plain list).
const UNITS = ['px', 'rem', 'em', 'ch', 'ex', 'vw', 'vh', 'vmin', 'vmax', 'pt', 'pc', 'cm', 'mm', 'in', 'q', 'lh', 'rlh', 'vi', 'vb', 'svw', 'svh', 'lvw', 'lvh', 'dvw', 'dvh', 'cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax', 's', 'ms', 'deg', 'rad', 'turn', 'grad']
  .sort((a, b) => b.length - a.length).join('|');
const EXPONENT = '(?:e[+-]?\\d+)?';
const OUTSIDE = '(?=(?:[^"\'\\\\]|\\\\[^]|\\\\(?![^])|"(?:[^"\\\\]|\\\\[^])*"|\'(?:[^\'\\\\]|\\\\[^])*\')*$)';
const OLD = new RegExp(
  `(?<![\\w.#$])(?<!\\w-)(?<!\\burl\\([^)]*)(?!0*\\.?0*${EXPONENT}(?:${UNITS})(?![\\w%-]))(?:\\d+\\.?\\d*|\\.\\d+)${EXPONENT}(?:${UNITS})(?![\\w%-])${OUTSIDE}`,
  'i',
);

// ---- the same findings as the pattern it replaces ----------------------------------------------------------------------------------------------------
{
  let seed = 20260612;
  const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const pieces = ['url(', 'URL(', 'xurl(', '-url(', 'url (', ')', '(', '1', '10', '0', '0.5', '.5', '1e3', 'px', 'rem', 'ms', 's', 'x', 'a', '-', '#', '.', ' ', ' ', ',', '"', "'", 'calc(', 'var(--space-2)', '4px', '%', '_', '/'];
  let differing = 0;
  let rejects = 0;
  const N = 40000;
  for (let i = 0; i < N; i++) {
    let value = '';
    for (let k = 1 + next(14); k > 0; k--) value += pieces[next(pieces.length)];
    const a = OLD.test(value);
    const b = RAW_UNIT.test(value);
    if (b) rejects++;
    if (a !== b) { differing++; if (differing <= 5) check(`UI-WEB-10 the findings of the old and the new pattern agree on ${JSON.stringify(value)}`, false, `old ${a}, new ${b}`); }
  }
  eq(`UI-WEB-10 the old and the new pattern judge ${N} random plain values alike`, 0, differing);
  check('UI-WEB-10 the random corpus holds both findings and passes (a corpus of one answer proves nothing)', rejects > N / 20 && rejects < N * 0.95, `${rejects} of ${N}`);
  for (const [value, expected, label] of [
    ['url(10px.png)', false, 'a size inside url('], ['url(a) 10px', true, 'a size after the url( is closed'], ['url(a 10px', false, 'a size inside a url( that is not closed'],
    ['xurl(10px)', true, 'a size inside a function whose name ends in url'], ['url(a) url(b) 4px', true, 'a size after two closed url('], ['url(a url(b) 5px', true, 'a size after the first `)` of nested url('],
    ['URL(1px)', false, 'a capital URL('], ['url( 1px )', false, 'a url( with white space'], ['1px url(a)', true, 'a size before url('], ['url()1px', true, 'a size right after an empty url()'],
  ]) {
    eq(`UI-WEB-10 ${label}: ${value}`, expected, RAW_UNIT.test(value));
    eq(`UI-WEB-10 ${label}: the old pattern agrees`, expected, OLD.test(value));
  }
}

////// ---- the cost: the patterns of the value rules read a long value in linear time (the cost ratio of tests/lib/cost-ratio-rows.cjs; never milliseconds) ---------
// Each N is the size at which 8 runs of N/8 units cost about 150 ms on the host that wrote the row; `reps` reads of the same input fill the rest. The answer of a
// row is what the four patterns of the value rules say about the value (the raw-length pattern first, the three others judge no raw length and say false).
(async () => {
  // The first value a pattern judges also compiles it (a one-time cost of a few tens of milliseconds, paid once per stylelint run): warmed here, so the rows measure the reading.
  for (const re of everyProperty) re.test('margin 1px var(--space-2) rgb(0 0 0)');
  const DATA = 'iVBORw0KGgoAAAANSUhEUgAA';
  const four = (v) => everyProperty.map((re) => re.test(v));
  const shape = (make, raw) => ({ build: make, work: four, expected: () => JSON.stringify([raw, false, false, false]) });
  // each shape is also judged by the old pattern on a short value: the same answer
  const shortChecks = [];
  const rows = [
    { label: 'a value of characters with no number', n: 80000, reps: 54, make: (m) => 'a '.repeat(m), raw: false },
    { label: 'a data URI', n: 4000, reps: 861, make: (m) => `url(data:image/png;base64,${DATA.repeat(m)})`, raw: false },
    { label: 'a data URI and a raw length after it', n: 4000, reps: 870, make: (m) => `url(data:image/png;base64,${DATA.repeat(m)}) 4px`, raw: true },
    { label: 'numbers with no unit', n: 80000, reps: 65, make: (m) => '1 '.repeat(m), raw: false },
    { label: 'numbers with a letter after each', n: 80000, reps: 27, make: (m) => '1x '.repeat(m), raw: false },
    { label: 'numbers and a raw length last', n: 80000, reps: 65, make: (m) => `${'1 '.repeat(m)}4px`, raw: true },
    { label: 'url( that are closed, and a raw length last', n: 40000, reps: 82, make: (m) => `${'url(a) '.repeat(m)}4px`, raw: true },
    { label: 'url( that are closed, with a number inside each', n: 40000, reps: 81, make: (m) => 'url(1) '.repeat(m), raw: false },
    { label: 'one url( that is not closed and numbers in it', n: 80000, reps: 1305, make: (m) => `url(${'1 '.repeat(m)}`, raw: false },
    { label: 'opening parentheses', n: 160000, reps: 54, make: (m) => '('.repeat(m), raw: false },
    { label: 'a run of zeros and px (a zero is no raw length)', n: 160000, reps: 65, make: (m) => `${'0'.repeat(m)}px`, raw: false },
    { label: 'a run of ones and x', n: 160000, reps: 65, make: (m) => `${'1'.repeat(m)}x`, raw: false },
    { label: 'a run of zeros', n: 160000, reps: 64, make: (m) => '0'.repeat(m), raw: false },
    { label: 'a run of ones', n: 160000, reps: 82, make: (m) => '1'.repeat(m), raw: false },
    { label: 'a run of zeros, a point and a run of zeros and px', n: 80000, reps: 82, make: (m) => `${'0'.repeat(m)}.${'0'.repeat(m)}px`, raw: false },
    { label: 'a run of zeros and px twice', n: 80000, reps: 65, make: (m) => `${'0'.repeat(m)}px ${'0'.repeat(m)}x`, raw: false },
  ];
  for (const r of rows) eq(`UI-WEB-10 ${r.label}: the old pattern judges a short one the same`, r.raw, OLD.test(r.make(2000)));
  await ratioRows(rows.map(({ make, raw, ...row }) => Object.assign(row, shape(make, raw))), 'UI-WEB-10', check);
  // The row can fail: the old pattern, a lookbehind for an open url( at every position, costs about 8 times at 8 times the numbers (a regression turns the row red).
  const costOf = async (units) => { const v = '1 '.repeat(units); const c0 = process.cpuUsage(); for (let i = 0; i < 3; i++) OLD.test(v); const c1 = process.cpuUsage(c0); return c1.user + c1.system; };
  const oldRatio = (await costRatio(costOf, 16000, 8, 3)).ratio;
  check('UI-WEB-10 the cost ratio is red on the pattern with a lookbehind at every position (the row can fail)', oldRatio >= BOUND, `ratio ${oldRatio.toFixed(2)}`);
  finish('ui-web-stylelint-linear (the raw-length pattern skips the body of a url( once and judges a random corpus as the pattern it replaces did, and the value rules read a long value in linear time)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
