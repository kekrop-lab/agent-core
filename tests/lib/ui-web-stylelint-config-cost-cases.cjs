// tests/lib/ui-web-stylelint-config-cost-cases.cjs - the cases of tests/ui-web-stylelint.test.sh for the cost of building the shipped stylelint config
// (stack/ui-web/tooling/stylelint.config.cjs; fact UI-WEB-8, the defined custom properties and the pattern of the unknown variable) for a project with a
// very long list of defined names: the read of the stylesheets and the building of the pattern grow with the number of names and nothing else. Test
// sources are ASCII only. Node core only.
//
// Why this row is its own file and builds a pattern no engine has seen: the engine keeps the compiled form of a regular expression under its source text
// and drops it on a full collection. The row used to build the same pattern in every run, so a run paid the compile of a 1 MB pattern or not by the
// timing of the collector: on a host with a small heap (a CI container) the 80000-name side lost the compile of its pattern in every repetition, the 8
// small sides kept theirs, and the ratio read 3.7 to 8 for work that is linear (measured: the same row under a 48 MB heap limit read 5.9 to 8.0, under a
// 96 MB one 0.9 to 1.1). Here every run holds one name of its own, so the pattern is new to the engine in every run on both sides and the compile is always
// paid; the ratio then reads the compile and the build (linear; about 1.3 as measured), and a collection moves both sides alike.

'use strict';

const path = require('path');
const { check, tmp, put, finish } = require('./ui-assert.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const repo = path.resolve(__dirname, '..', '..');
const configModule = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'stylelint.config.cjs'));

const nameCss = (m) => Array.from({ length: m }, (_, i) => `--n${i}x${i}: 1;`).join('\n');
const projectOf = (css) => {
  const r = tmp('ui-web-stylelint-config-cost');
  put(r, 'design/style/tokens.css', ':root { --t: 1; }\n');
  put(r, 'design/style/big.css', css);
  return r;
};

(async () => {
  // A name of its own for every call of the work: one small stylesheet, written each time (a cost that does not grow with the number of names).
  let calls = 0;
  const unknownVariableTried = (r) => {
    put(r, 'design/style/own.css', `:root { --own-${calls++}: 1; }\n`);
    return configModule.build(r).rules['declaration-property-value-disallowed-list'][0]['/.*/'][1].test('var(--zzz)');
  };
  await ratioRows([
    { label: 'the config for defined names, built and its unknown-variable pattern (new to the engine in every run) tried once', n: 80000, reps: 1, build: (m) => projectOf(nameCss(m)), work: unknownVariableTried, expected: () => 'true' },
  ], 'UI-WEB-8', check);
  // The pattern of a run is the one of its own: it knows its own name and no other run's.
  const r = projectOf(nameCss(50));
  put(r, 'design/style/own.css', ':root { --own-7: 1; }\n');
  const pattern = configModule.build(r).rules['declaration-property-value-disallowed-list'][0]['/.*/'][1];
  check('UI-WEB-8 the pattern of a project knows the name of its own stylesheet and not the name of another run', !pattern.test('var(--own-7)') && pattern.test('var(--own-8)'));
  finish('ui-web-stylelint-config-cost (the cost ratio of building the config for 80000 defined names, each run with a pattern of its own)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
