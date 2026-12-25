// tests/lib/ui-web-embed-convert-lines-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the line numbers `convert` prints (Task #1439,
// facts UI-WEB-205 and UI-WEB-207): a copy converted in an earlier round writes records that hold line breaks, and every line printed after it
// still names the line of the file as it was on disk when the run began, with and without `--dry-run`. The command runs in process on a fixture
// project of neutral elements. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');

// `elements`: name -> {state: text}; the ID is DS-<NAME>.
function project(elements) {
  const root = tmp('ui-web-embed-convert-lines');
  for (const [name, states] of Object.entries(elements)) {
    const passport = { level: 'base', id: `DS-${name.toUpperCase()}`, version: 1, sizes: [], variants: [], states: Object.keys(states).map((s) => ({ name: s, sample: SAMPLE(name, s) })), events: [], textSlots: [], styles: [`${DIR(name)}/design/${name}.css`] };
    put(root, `${DIR(name)}/design/${name}.json`, passport);
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
    for (const [state, text] of Object.entries(states)) put(root, SAMPLE(name, state), text);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}
const convert = async (root, ...args) => (await embed.run(embed.parseArgs(['convert', '--root', root, ...args]))).lines;

// The record of the title of a box holds two line breaks, as its sample writes the attribute: each box copy converted adds two lines.
const BOX = '<div data-ds="DS-BOX@1" class="box"><h2\n  data-ds-text="title"\n>H</h2></div>\n';
const box = (title) => `<div data-ds="DS-BOX@1" class="box"><h2>${title}</h2></div>`;
const PILL = '<span data-ds="DS-PILL@1" class="pill">P</span>\n';
const TWIN = '<em data-ds="DS-TWIN@1" class="twin">t</em>\n';
// The card holds a box copy above the node its mark is inferred on; the mixed one has text beside an element below such a copy.
const card = (title, text) => `<div data-ds="DS-CARD@1" class="card">\n  ${box(title)}\n  <p class="card__p">${text}</p>\n</div>`;
const mix = (title, text) => `<div data-ds="DS-MIX@1" class="mix">\n  ${box(title)}\n  <p class="mix__p">${text}<i class="mix__i">i</i></p>\n</div>`;

const PAGE_TEXT = [
  '<main data-ds="DS-PAGE@1" class="page">', // 1
  `  ${box('One')}`, // 2
  `  ${card('X', 'B')}`, // 3 to 6
  '  <span data-ds="DS-PILL@1" class="pill pill--zz">P</span>', // 7
  '  <em data-ds="DS-TWIN@1" class="twin">t</em>', // 8
  '  <span data-ds="DS-PILL@1"', // 9
  '    class="pill"',
  '    data-x="1">P</span>', // 11
  `  ${box('Two')} ${box('Three')}`, // 12
  `  ${mix('X', 'y')}`, // 13 to 16
  '  <em data-ds="DS-TWIN@1" class="twin">', // 17
  'u</em>', // 18
  '</main>',
  '',
].join('\n');

const build = () => project({
  box: { default: BOX },
  pill: { default: PILL },
  twin: { default: TWIN, same: TWIN },
  card: { default: `${card('X', 'A')}\n` },
  mix: { default: `${mix('X', 'x')}\n` },
  page: { default: PAGE_TEXT },
});

(async () => {
  const dry = await convert(build(), '--dry-run');
  const root = build();
  const real = await convert(root);
  const of = (lines, head) => lines.filter((l) => l.startsWith(`${head} `));

  eq('UI-WEB-207 a dry run prints what a real run prints', dry.slice(0, -1).join('\n'), real.slice(0, -1).join('\n'));
  check('UI-WEB-205 the run has added lines to the page, so the lines printed are not those of the file it leaves', readText(path.join(root, PAGE)).split('\n').length > PAGE_TEXT.split('\n').length);

  eq('UI-WEB-207 CONVERT-COPY names the line of the start tag, two copies of one line included', [
    `CONVERT-COPY ${SAMPLE('card')}:2 DS-BOX default`,
    `CONVERT-COPY ${SAMPLE('mix')}:2 DS-BOX default`,
    `CONVERT-COPY ${PAGE}:12 DS-BOX default`,
    `CONVERT-COPY ${PAGE}:12 DS-BOX default`,
    `CONVERT-COPY ${PAGE}:14 DS-BOX default`,
    `CONVERT-COPY ${PAGE}:2 DS-BOX default`,
    `CONVERT-COPY ${PAGE}:3 DS-CARD default`,
    `CONVERT-COPY ${PAGE}:4 DS-BOX default`,
  ].sort().join('\n'), of(real, 'CONVERT-COPY').sort().join('\n'));
  eq('UI-WEB-207 CONVERT-MARK names the line of the element that takes the mark, below a copy converted in its sample', `CONVERT-MARK ${SAMPLE('card')}:3 DS-CARD default text text-1`, of(real, 'CONVERT-MARK').filter((l) => l.includes('DS-CARD')).join('\n'));
  eq('UI-WEB-205 the line of a first difference in a text is that of the file as it was', `CONVERT-UNMATCHED ${PAGE}:17 DS-TWIN no state matches; default first differs at line 18: text`, of(real, 'CONVERT-UNMATCHED').filter((l) => l.includes(':17 ')).join('\n'));
  eq('UI-WEB-205 CONVERT-UNMATCHED names the line of the start tag, and of the first difference, in the file as it was', [
    `CONVERT-UNMATCHED ${PAGE}:13 DS-MIX marks of DS-MIX ambiguous`,
    `CONVERT-UNMATCHED ${PAGE}:7 DS-PILL no state matches; default first differs at line 7: root class (expected "pill", found "pill pill--zz")`,
    `CONVERT-UNMATCHED ${PAGE}:9 DS-PILL no state matches; default first differs at line 11: attribute data-x`,
  ].join('\n'), of(real, 'CONVERT-UNMATCHED').filter((l) => !l.includes(':17 ')).join('\n'));
  eq('UI-WEB-205 CONVERT-AMBIGUOUS names the line of the copy and that of the node of a sample', [
    `CONVERT-AMBIGUOUS ${PAGE}:8 DS-TWIN states default,same`,
    `CONVERT-AMBIGUOUS ${SAMPLE('mix')}:3 DS-MIX default text beside elements`,
  ].sort().join('\n'), of(real, 'CONVERT-AMBIGUOUS').sort().join('\n'));

  finish('ui-web-embed convert lines of the file as it was (UI-WEB-205, UI-WEB-207)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
