// tests/lib/ui-web-stylelint-strings-cases.cjs - the cases of tests/ui-web-stylelint.test.sh for the cost of the strings of a value in the shipped stylelint config
// (stack/ui-web/tooling/stylelint.config.cjs; fact UI-WEB-10): a value that holds a string with many numbers is read once from the left, a string skipped whole, and
// not once from each number (the guard that a position is outside every string read the rest of the value from each position: quadratic in the length of the string).
// The findings are those of the judgment at each position, on every value: two random corpora are judged by both, and a table of values with their findings.
// Test sources are ASCII only. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const { ratioRows, BOUND } = require('./cost-ratio-rows.cjs');
const { costRatio } = require('./cost-ratio.cjs');

const repo = path.resolve(__dirname, '..', '..');
const configModule = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'stylelint.config.cjs'));

const root = tmp('ui-web-stylelint-strings');
put(root, 'design/style/tokens.css', ':root {\n  --space-2: 8px;\n}\n');
const everyProperty = configModule.build(root).rules['declaration-property-value-disallowed-list'][0]['/.*/'];
const RAW_UNIT = everyProperty[0];
const ESCAPED_COLOUR_FUNCTION = everyProperty[3];
// The judgment at each position: the patterns as they were before a value was read once from the left.
const each = configModule.eachPosition;

// ---- the findings: a table of values, then three random corpora ------------------------------------------------------------------------------------------
{
  const table = [
    // [value, RAW_UNIT, ESCAPED_COLOUR_FUNCTION]
    ['"4px"', false, false], ['"4px" 4px', true, false], ['"a" 4px "b"', true, false], ["'it\\'s 4px'", false, false], ['"a \\" 4px"', false, false],
    ['"a\\\\" 4px', true, false], ['\\" 4px', true, false], ['"4px', true, false], ['4px "', false, false], ['"a 4px" "', true, false],
    ['"1px 2px 3px" "4px 5px"', false, false], ['"1px" 2px "3px"', true, false], ["'a\"b' 4px", true, false], ["\"a'b\" 4px", true, false], ["\"a'b 4px", true, false],
    ['url("a) 4px', true, false], ['"url(" 4px )', false, false], ['url(a) "4px"', false, false], ['url(a) "x" 4px', true, false], ['"a" url(b 4px', false, false],
    ['"\\72 gb(0 0 0)"', false, false], ['\\72 gb(0 0 0)', false, true], ['"a" \\72 gb(0 0 0)', false, true], ['\\\\72 gb(0 0 0)', false, true], ['"\\72 gb(', false, true],
    ["'a' \"b\" r\\67 b(", false, true], ['\\"\\72 gb(', false, true], ['"x \\" \\72 gb(" \\72 gb(', false, true], ['"\\72 gb(" "', false, true],
    // a quoted url( (the skip of a url( ends at its first `)`, inside the quotes too), a stray quote in an unquoted url(, an escaped identifier
    ['url("a.png") 4px', true, false], ['url("a.png") "4px"', false, false], ['url(a") 4px', true, false], ['url("a)b") 4px', true, false], ['url("a)b 4px")', false, false],
    ["url('a\\'b.png') '4px 4px'", false, false], ['url(a") "4px 4px"', false, false], ['url(a") "4px 4px" 4px', true, false], ['\\31 0px "4px"', false, false], ['\\31 0px 4px', true, false],
  ];
  for (const [value, raw, colour] of table) {
    eq(`UI-WEB-10 the raw-length finding for ${JSON.stringify(value)}`, raw, RAW_UNIT.test(value));
    eq(`UI-WEB-10 the judgment at each position agrees on the raw length of ${JSON.stringify(value)}`, raw, each.RAW_UNIT.test(value));
    eq(`UI-WEB-10 the escaped colour function finding for ${JSON.stringify(value)}`, colour, ESCAPED_COLOUR_FUNCTION.test(value));
    eq(`UI-WEB-10 the judgment at each position agrees on the escaped colour function of ${JSON.stringify(value)}`, colour, each.ESCAPED_COLOUR_FUNCTION.test(value));
  }

  // The values of a corpus are built from pieces: a free corpus (quotes, backslashes, url( and names anywhere, so most values have a string that is not closed) and a
  // corpus of values made of closed strings and the plain pieces between them (the values that are read once from the left), a string left open now and then.
  const run = (label, seed0, make) => {
    let seed = seed0;
    const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >>> 8) % n; };
    const N = 40000;
    const found = [0, 0];
    let differing = 0;
    for (let i = 0; i < N; i++) {
      const value = make(next);
      const a = [each.RAW_UNIT.test(value), each.ESCAPED_COLOUR_FUNCTION.test(value)];
      const b = [RAW_UNIT.test(value), ESCAPED_COLOUR_FUNCTION.test(value)];
      if (b[0]) found[0]++;
      if (b[1]) found[1]++;
      if (a[0] !== b[0] || a[1] !== b[1]) { differing++; if (differing <= 5) check(`UI-WEB-10 the judgments agree on ${JSON.stringify(value)}`, false, `each position ${a}, one reading ${b}`); }
    }
    eq(`UI-WEB-10 the judgment at each position and the one reading differ on none of ${N} values of the ${label} corpus`, 0, differing);
    for (const [k, name] of [[0, 'a raw length'], [1, 'an escaped colour function']]) {
      check(`UI-WEB-10 the ${label} corpus holds values with and without ${name} (a corpus of one answer proves nothing)`, found[k] > N / 40 && found[k] < N * 0.9, `${found[k]} of ${N}`);
    }
  };
  const free = ['url(', 'URL(', 'xurl(', '\\75 rl(', '\\url(', ')', '(', '1', '10', '0', '0.5', '.5', '1e3', 'px', 'rem', 'ms', 's', 'x', 'a', '-', '#', '.', ' ', ' ', ',', '"', "'", '"', "'",
    '\\', '\\', '\\"', "\\'", '\\\\', 'calc(', 'var(--space-2)', '4px', '%', '_', '/', '/* ', ' */', 'rgb(', '\\72 gb(', '\\72gb(', 'r\\67 b(', '\\6c ab(', 'hsl(', '\\68 sl(', '\\r', '\\g', '\n'];
  run('free', 20261207, (next) => { let v = ''; for (let k = 1 + next(16); k > 0; k--) v += free[next(free.length)]; return v; });
  const inside = ['1', '10', '0', '0.5', '4px', '1px', 'px', 'a', ' ', ',', '\\"', "\\'", '\\\\', "'", '"', 'url(', 'url(a)', '(', ')', '\\72 gb(', 'rgb(', '\\', '.5em', 'x', '-', '#'];
  const outside = ['1', '10', '0', '0.5', '4px', '2rem', 'px', 'a', ' ', ' ', ',', '(', ')', 'url(', 'url(a)', 'URL(', 'var(--space-2)', 'calc(', '%', '\\72 gb(', 'rgb(', '\\75 rl(', '\\',
    '\\\\', '\\"', 'x', '-', '#', '.', '/'];
  run('strings', 20261208, (next) => {
    let v = '';
    for (let k = 1 + next(8); k > 0; k--) {
      if (next(3) === 0) {
        const q = next(2) ? '"' : "'";
        let body = '';
        for (let m = next(8); m > 0; m--) body += inside[next(inside.length)];
        v += q + body + (next(12) ? q : '');
      } else v += outside[next(outside.length)];
    }
    return v;
  });
  // The url( and quote shapes: a quoted url(, a stray quote in an unquoted url(, a `)` in a quoted url(, an escaped quote, a backslash outside strings. A generator of its
  // own (mulberry32) so that the values are not those of the first two.
  const urlPieces = ['4px', '4px', 'a', ' ', ' ', ')', '(', 'url(', 'url(', 'URL(', 'url("a")', 'url(a")', "url('a')", "url('a)", 'url(a\\")', '"', "'", '"', "'", '\\', '\\"', "\\'", '\\\\',
    '\\)', '\\75 rl(', '\\72 gb(', '2rem', 'x', '1'];
  let state = 20261209;
  const next = (n) => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  run('url and quote', 0, () => {
    let v = '';
    for (let k = 1 + next(12); k > 0; k--) v += urlPieces[next(urlPieces.length)];
    return v;
  });
}

// ---- the cost: a long string with many numbers is read in linear time (the cost ratio of tests/lib/cost-ratio-rows.cjs; never milliseconds) --------------
// Each row is the size at which 8 runs of N/8 units, `reps` reads each, cost about 150 ms on the host that wrote the row. The answer of a row is what the four patterns of
// the value rules say about the value (the raw-length pattern first, the escaped colour function pattern last).
(async () => {
  for (const re of everyProperty) re.test('margin 1px var(--space-2) rgb(0 0 0)');
  const four = (v) => everyProperty.map((re) => re.test(v));
  const B = '\\';
  const row = (label, n, reps, make, raw, colour) => ({ label, n, reps, build: make, work: four, expected: () => JSON.stringify([raw, false, false, colour]) });
  const rows = [
    row('one string of lengths', 800, 3300, (m) => `"${'4px '.repeat(m)}"`, false, false),
    row('one string of lengths and a raw length after it', 800, 5400, (m) => `"${'4px '.repeat(m)}" 4px`, true, false),
    row('one string of lengths with an escaped quote in each', 800, 1200, (m) => `"${'a \\" 4px '.repeat(m)}"`, false, false),
    row('many closed strings, a length in each', 800, 1420, (m) => '"4px" '.repeat(m), false, false),
    row('one string of escaped colour function names', 800, 1240, (m) => `"${'\\72 gb( '.repeat(m)}"`, false, false),
    // the url( shapes that the one-pass reading does or does not take
    row('a quoted url( and one string of lengths', 800, 1950, (m) => `url("a.png") "${'4px '.repeat(m)}"`, false, false),
    row('a single-quoted url( with an escaped quote and one string of lengths', 800, 1750, (m) => `url('a${B}'b.png') '${'4px '.repeat(m)}'`, false, false),
    row('a stray quote in an unquoted url( and one string of lengths', 800, 1625, (m) => `url(a") "${'4px '.repeat(m)}"`, false, false),
    row('an escaped identifier and one string of lengths', 800, 1900, (m) => `${B}31 0px "${'4px '.repeat(m)}"`, false, false),
  ];
  await ratioRows(rows, 'UI-WEB-10', check);
  // A value that the one-pass reading does not take never costs more than the judgment at each position (the pattern that was in force before), whatever the number of its
  // strings: the same value is read by both in the same run, so the comparison does not move with the load of the host. The two shapes that cost most (a stray quote in an
  // unquoted url( and an escaped identifier, then many strings that each hold a length), at 2000 strings; the least of 2 rounds on each side. The bound sits between the
  // measured 1.0 and the 2.1 to 3.0 of the reading that was refused (a read of 140 ms is 9 steps of the CPU clock on Windows, so one step is 11 percent of a side).
  const eachFour = [each.RAW_UNIT, everyProperty[1], everyProperty[2], each.ESCAPED_COLOUR_FUNCTION];
  const cpuOf = (patterns, value, reps) => { const c0 = process.cpuUsage(); for (let i = 0; i < reps; i++) patterns.map((re) => re.test(value)); const c1 = process.cpuUsage(c0); return c1.user + c1.system; };
  for (const [label, make] of [
    ['a stray quote in an unquoted url( and many strings of lengths', (n) => `url(a") ${'"4px " '.repeat(n)}`],
    ['an escaped identifier and many strings of lengths', (n) => `${B}31 0px ${'"4px " '.repeat(n)}`],
  ]) {
    for (const [n, reps] of [[2000, 3]]) {
      const value = make(n);
      let now = Infinity;
      let before = Infinity;
      for (let round = 0; round < 2; round++) { now = Math.min(now, cpuOf(everyProperty, value, reps)); before = Math.min(before, cpuOf(eachFour, value, reps)); }
      eq(`UI-WEB-10 ${label} (${n}): the same findings as the judgment at each position`, JSON.stringify(eachFour.map((re) => re.test(value))), JSON.stringify(everyProperty.map((re) => re.test(value))));
      check(`UI-WEB-10 ${label} (${n}): the cost is not above 1.5 times that of the judgment at each position`, now <= 1.5 * before, `${now} us against ${before} us`);
    }
  }
  // The rows can fail: the judgment at each position costs about 8 times at 8 times the numbers inside the string (a regression turns the rows red).
  const costOf = async (units) => { const v = `"${'4px '.repeat(units)}"`; const c0 = process.cpuUsage(); for (let i = 0; i < 16; i++) each.RAW_UNIT.test(v); const c1 = process.cpuUsage(c0); return c1.user + c1.system; };
  const eachRatio = (await costRatio(costOf, 4000, 8, 1)).ratio;
  check('UI-WEB-10 the cost ratio is red on the judgment at each position (the rows can fail)', eachRatio >= BOUND, `ratio ${eachRatio.toFixed(2)}`);
  finish('ui-web-stylelint-strings (a value is read once from the left, a string skipped whole: the findings of the judgment at each position on every value, and a linear cost for a string with many numbers)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
