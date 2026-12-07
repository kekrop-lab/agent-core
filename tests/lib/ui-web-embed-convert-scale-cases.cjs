// tests/lib/ui-web-embed-convert-scale-cases.cjs — the scale case of tests/ui-web-embed.test.sh for `ui-web-embed.cjs convert` (fact
// UI-WEB-209: the work is bounded by the size of the input). One page with many copies of one element; the work is judged by a ratio of
// CPU times inside one process, never by a wall-clock ceiling tuned to one host (a loaded runner took 5882 ms against 5000 ms). The
// command runs in process. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { costRatio } = require('./cost-ratio.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = 'src/ui/base/controls/btn';
const SAMPLE = `${DIR}/design/samples/default.html`;
const PAGE = 'src/ui/base/controls/page/design/samples/default.html';
const btn = (label) => `<button data-ds="DS-BUTTON@1" class="btn" title="tip">${label}</button>`;
const SUMMARY = (e, c) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, 0 unmatched, 0 ambiguous`;

// A project of one button element (samples carry no marks) and a page that holds n copies of it.
function project(n) {
  const root = tmp('ui-web-embed-scale');
  put(root, `${DIR}/design/btn.json`, { level: 'base', id: 'DS-BUTTON', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE }], events: [], textSlots: [], styles: [`${DIR}/design/btn.css`] });
  put(root, `${DIR}/design/btn.css`, '.btn { }\n');
  put(root, SAMPLE, '<button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n');
  put(root, 'src/ui/base/controls/page/design/page.json', { level: 'base', id: 'DS-PAGE', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: PAGE }], events: [], textSlots: [], styles: ['src/ui/base/controls/page/design/page.css'] });
  put(root, 'src/ui/base/controls/page/design/page.css', '.page { }\n');
  put(root, PAGE, `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${Array.from({ length: n }, (_, i) => `  ${btn(`b${i}`)}\n`).join('')}</main>\n`);
  put(root, '.claude/ui-web.json', {});
  return root;
}

(async () => {
  const N = 16000;
  // The only wall-clock bound: a hang guard on a real-time timer (setTimeout is not faked by tests/lib/slow-clock.cjs, Date.now is), far
  // above any host (a run of 16000 copies takes about 0.6 s here and a few seconds on a loaded CI runner).
  const guard = setTimeout(() => { process.stderr.write('FAIL [UI-WEB-209 the scale case hangs: no result after 120 s]'+String.fromCharCode(10)); process.exit(1); }, 120000);
  // CPU time of the run, not wall-clock time, which a loaded host inflates; and the cost of N copies against the cost of 8 runs of N/8
  // copies (tests/lib/cost-ratio.cjs): linear work gives about 1 (0.63 to 1.35 over 40 runs, idle and under load), a scan of the file per copy
  // 3.8 and more. The ratio of runs of one process cancels the speed of the host; the sum of 8 small runs cancels the step of the CPU
  // clock; the least of 3 rounds cancels a stall in one of them.
  let first = null;
  const measure = async (n) => {
    const root = project(n);
    const c0 = cpu();
    const r = await embed.refresh(embed.parseArgs(['convert', '--root', root]));
    const us = cpu() - c0;
    if (first === null) first = r;
    return us;
  };
  const cpu = () => { const c = process.cpuUsage(); return c.user + c.system; };
  const { ratio, whole, parts } = await costRatio(measure, N, 8, 3);
  eq(`UI-WEB-208 ${N} copies on one page are converted`, SUMMARY(1, N), first.lines[first.lines.length - 1]);
  eq('UI-WEB-208 and the line of the last copy is its line', true, first.lines.includes(`CONVERT-COPY ${PAGE}:${N + 2} DS-BUTTON default`));
  // 2.5 sits between the linear 1 (up to about 1.4) and the quadratic (3.8 and more).
  check('UI-WEB-209 the work is bounded by the input: N copies cost less than 2.5 times the CPU time of 8 runs of N/8 copies (the line of a copy is found by a search, not by a scan of the file)', ratio < 2.5, `ratio ${ratio.toFixed(2)} (${whole} us against ${parts} us)`);
  clearTimeout(guard);
  finish('ui-web-embed convert scale (16000 copies converted, N copies cost about as much as 8 runs of N/8 copies, a hang guard only)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
