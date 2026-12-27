// tests/lib/ui-structure-note-cases.cjs — the `repeated-note` cases of tests/ui-structure.test.sh (facts UI-SCK-46,
// UI-SCK-47 and UI-SCK-48): a sentence that stands twice in the `note` of one passport. Required by
// ui-structure-cases.cjs, which prints the verdict. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, run } = require('./ui-assert.cjs');
const fx = require('./ui-structure-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const { ENT } = fx;
const OK = 'ui-structure: OK\n';
const out = (...lines) => `${lines.join('\n')}\n`;
const CONFIG = '.claude/ui-structure.json';

// Two sentences of at least 40 characters and one below.
const LONG = 'The control keeps its place while the request runs.';
const OTHER = 'A second long sentence says something else about it.';
const SHORT = 'It stays where it is.';

const message = (n, first) => `its note repeats sentences (${n}), the first: "${first}"`;
const line = (dir, n, first) => `repeated note: ${dir}: ${message(n, first)}`;
const finding = (dir, n, first) => `${dir}: [ui-structure/repeated-note] ${message(n, first)}`;

module.exports = function noteCases() {
  const script = path.join(stackDir(), 'ui', 'tooling', 'ui-structure.cjs');
  const exec = (root, args = [], tool = script) => run(tool, ['check', '--root', root, ...args]);
  const expectRun = (label, res, status, stdout) => {
    eq(`${label}: exit code`, status, res.status);
    eq(`${label}: output`, stdout, res.stdout);
  };
  // A clean project of the platform with the notes `notes` ({entity key: note}) and the config, when given.
  const project = (platform, notes, config, over) => {
    const root = tmp(`note-${platform}`);
    const all = {};
    for (const [key, note] of Object.entries(notes)) all[key] = { passport: Object.assign({}, fxPassport(key), { note }) };
    fx.build(root, platform, Object.assign(all, over));
    if (config !== undefined && config !== null) put(root, CONFIG, JSON.stringify(config));
    return root;
  };
  // the fixture's own default passport entries are replaced by `over.passport`, so a note keeps them
  const fxPassport = (key) => ({
    field: { builtFrom: ['DS-BUTTON'] },
    form: { builtFrom: ['DS-BUTTON', 'DS-FIELD'] },
    main: { slots: [{ name: 'header', blocks: ['DS-LOGIN-FORM'] }, { name: 'content', blocks: [] }] },
    home: { builtFrom: ['DS-LOGIN-FORM'], layout: 'main' },
    other: { builtFrom: ['DS-FIELD'], layout: 'main' },
  }[key] || {});
  const twice = `${LONG} ${OTHER} ${LONG}`;
  const on = { failRepeatedNotes: true };

  for (const platform of ['angular', 'rn']) {
    const P = (s) => `${platform}: ${s}`;
    const icon = ENT.icon.dir;

    expectRun(P('UI-SCK-48 by default a repeated sentence is a line that fails nothing'), exec(project(platform, { icon: twice })), 0,
      out(line(icon, 1, LONG), OK.trim()));
    expectRun(P('UI-SCK-48 failRepeatedNotes false is the default'), exec(project(platform, { icon: twice }, { failRepeatedNotes: false })), 0,
      out(line(icon, 1, LONG), OK.trim()));
    expectRun(P('UI-SCK-48 UI-SCK-8 with the key it is a finding'), exec(project(platform, { icon: twice }, on)), 1,
      out(finding(icon, 1, LONG), 'ui-structure: 1 findings'));
    expectRun(P('UI-SCK-46 every level is compared, one message for each passport, sorted by path'),
      exec(project(platform, { icon: twice, field: twice, main: twice, home: twice })), 0,
      out(line(ENT.main.dir, 1, LONG), line(ENT.home.dir, 1, LONG), line(icon, 1, LONG), line(ENT.field.dir, 1, LONG), OK.trim()));

    const block = `${LONG} ${OTHER} Something that stands only once in the note, at length. ${LONG} ${OTHER} ${LONG}`;
    expectRun(P('UI-SCK-46 UI-SCK-48 a repeated block counts its different sentences and names the first in the note'),
      exec(project(platform, { icon: `Intro. ${block}` })), 0, out(line(icon, 2, LONG), OK.trim()));
    expectRun(P('UI-SCK-46 a repeat below 40 characters is none'), exec(project(platform, { icon: `${SHORT} ${SHORT}` }, on)), 0, OK);
    const forty = 'Exactly forty characters are counted ok.';
    eq('UI-SCK-46 the fixture sentence has 40 characters', 40, forty.length);
    expectRun(P('UI-SCK-46 40 characters are enough'), exec(project(platform, { icon: `${forty} ${forty}` })), 0, out(line(icon, 1, forty), OK.trim()));
    const thirtyNine = 'Only thirty-nine characters are counted.'.slice(1);
    eq('UI-SCK-46 the fixture sentence has 39 characters', 39, thirtyNine.length);
    const big = `N${thirtyNine.slice(1)}`;
    expectRun(P('UI-SCK-46 39 characters are not'), exec(project(platform, { icon: `${big} ${big}` }, on)), 0, OK);
    expectRun(P('UI-SCK-46 sentences that differ in white space only are equal'),
      exec(project(platform, { icon: `  ${LONG.replace(/ /g, '  ')}\n\n${LONG.replace(' place ', '\tplace\n')}   ` })), 0, out(line(icon, 1, LONG), OK.trim()));
    expectRun(P('UI-SCK-46 sentences that differ in case are different'), exec(project(platform, { icon: `${LONG} ${LONG.toUpperCase()}` }, on)), 0, OK);
    const longer = `This sentence is long enough to be cut ${'and cut again '.repeat(6)}here.`;
    expectRun(P('UI-SCK-48 a sentence longer than 80 characters is cut'), exec(project(platform, { icon: `${longer} ${longer}` })), 0,
      out(line(icon, 1, `${longer.slice(0, 80)}...`), OK.trim()));

    // versions, abbreviations, file names, brackets and quotes end nothing: the two heads differ, the tail is shared
    const tail = 'Beta and every other part of the long shared tail of the text';
    for (const [label, trap] of [
      ['a version number', 'v1.2.'], ['a version before a word', 'version 2.0'], ['a file name', 'button.css'], ['e.g.', 'e.g.'], ['i.e.', 'i.e.'],
      ['etc.', 'etc.'], ['Vs.', 'Vs.'], ['cf.', 'cf.'], ['Mrs.', 'Mrs.'], ['a mark with no space after it', 'Foo.Bar'], ['approx.', 'approx.'], ['no.', 'no.'], ['Fig.', 'Fig.'], ['Mr.', 'Mr.'], ['Dr.', 'Dr.'], ['incl.', 'incl.'],
      ['one letter', 'plan B.'], ['parentheses', '(one.'], ['square brackets', '[one!'], ['braces', '{one?'], ['double quotes', '"one.'],
      ['curly quotes', '“one.'], ['guillemets', '«one.'], ['backticks', '`one.'], ['single quotes', "'one."], ['curly single quotes', '‘one.'],
    ]) {
      const close = { '(': ')', '[': ']', '{': '}', '"': '"', '“': '”', '«': '»', '`': '`', "'": "'", '‘': '’' }[trap[0]] || '';
      const note = `First head says ${trap} ${tail}${close}. Second head says ${trap} ${tail}${close}.`;
      expectRun(P(`UI-SCK-47 ${label} ends no sentence`), exec(project(platform, { icon: note }, on)), 0, OK);
    }
    // an apostrophe inside single quotes, and where a single quote does and does not open
    for (const [label, note] of [
      ['an apostrophe closes no quote', `First head says 'the user's view. Beta ${tail}'. Second head says 'the user's view. Beta ${tail}'.`],
      ['a typographic apostrophe closes no quote', `First head says \u2018the user\u2019s view. Beta ${tail}\u2019. Second head says \u2018the user\u2019s view. Beta ${tail}\u2019.`],
      ['a single quote at the start opens', `'One. ${LONG} ${LONG} Two'`],
      ['a single quote after a bracket opens', `['Head] one. ${LONG} ${LONG} Two'`],
    ]) expectRun(P(`UI-SCK-47 ${label}`), exec(project(platform, { icon: note }, on)), 0, OK);
    for (const [label, note] of [
      ['a typographic single quote after a letter opens nothing', `The word\u2018 here. ${LONG} ${LONG}`],
      ['the abbreviation rule is that of the full stop alone', `Is it plan B? ${LONG} Or is it no! ${LONG}`],
    ]) expectRun(P(`UI-SCK-47 ${label}`), exec(project(platform, { icon: note })), 0, out(line(icon, 1, LONG), OK.trim()));

    const marker = 'See the [ui-structure/built-from] rule of the check for this case.';
    expectRun(P('UI-SCK-48 a quoted sentence puts no rule marker on the line'), exec(project(platform, { icon: `${marker} ${marker}` })), 0,
      out(line(icon, 1, marker.replace('[ui-structure/', '(ui-structure/')), OK.trim()));

    const digit = `First head says so. 2 ${tail}. Second head says so. 2 ${tail}.`;
    expectRun(P('UI-SCK-47 a mark before a digit ends nothing'), exec(project(platform, { icon: digit }, on)), 0, OK);
    const lower = `First head says so. and ${tail}. Second head says so. and ${tail}.`;
    expectRun(P('UI-SCK-47 a mark before a lower-case letter ends nothing'), exec(project(platform, { icon: lower }, on)), 0, OK);
    for (const [label, mark] of [['a question mark', '?'], ['an exclamation mark', '!']]) {
      expectRun(P(`UI-SCK-47 ${label} ends a sentence`), exec(project(platform, { icon: `Head one${mark} ${LONG} Head two${mark} ${LONG}` })), 0,
        out(line(icon, 1, LONG), OK.trim()));
    }
    for (const [label, note] of [
      ['an apostrophe opens and closes nothing', `The user's view. ${LONG} It isn't new. ${LONG}`],
      ['a closing bracket with no opening is ignored', `One) thing. ${LONG} Two] things. ${LONG}`],
      ['a mark after a closed quote ends a sentence', `He calls it 'a view'. ${LONG} And "that". ${LONG}`],
    ]) expectRun(P(`UI-SCK-47 ${label}`), exec(project(platform, { icon: note })), 0, out(line(icon, 1, LONG), OK.trim()));
    for (const opener of ['(', '"', '`', "'"]) {
      expectRun(P(`UI-SCK-47 ${opener} never closed holds the rest of the note`), exec(project(platform, { icon: `Open ${opener}here. ${LONG} ${LONG}` }, on)), 0, OK);
    }

    expectRun(P('UI-SCK-46 a passport with no note'), exec(project(platform, {}, on)), 0, OK);
    for (const [label, note] of [['a number', 5], ['an array', [LONG, LONG]], ['null', null], ['empty', '']]) {
      expectRun(P(`UI-SCK-46 UI-STP-8 a note that is ${label} is nothing to compare`), exec(project(platform, { icon: note }, on)), 0, OK);
    }
    expectRun(P('UI-SCK-46 the same sentence in two passports is no repeat'), exec(project(platform, { icon: LONG, field: LONG }, on)), 0, OK);
    expectRun(P('UI-SCK-46 a note is not resolved through extends'), exec(project(platform, {}, on, {
      icon: { passport: { note: LONG } },
      button: { passport: { extends: 'DS-ICON@1', states: [], note: LONG } },
    })), 0, OK);
    const broken = exec(project(platform, {}, on, { icon: { passport: { level: 'block', note: twice } } }));
    check(P('UI-SCK-46 UI-SCK-15 an entity with a problem is not judged'),
      broken.stdout.includes('[ui-structure/entity]') && !broken.stdout.includes('repeat'), broken.stdout);

    const release = exec(project(platform, { icon: twice }, undefined, { home: { code: false }, main: { tpl: ['slot'], passport: { slots: [{ name: 'content', blocks: [] }] } } }), ['--release']);
    check(P('UI-SCK-48 the lines stand before the designed lines'), release.stdout.indexOf('repeated note: ') >= 0
      && release.stdout.indexOf('repeated note: ') < release.stdout.indexOf('designed, not implemented: '), release.stdout);
    const after = exec(project(platform, { icon: twice }, undefined, { form: { passport: { builtFrom: ['DS-BUTTON'] } } }));
    expectRun(P('UI-SCK-48 the line stands after the findings and is not counted'), after, 1,
      out(`${ENT.form.dir}: [ui-structure/built-from] builtFrom differs from the template: missing DS-FIELD`, line(icon, 1, LONG), 'ui-structure: 1 findings'));
  }

  // UI-SCK-22: the value of the key
  for (const [label, value] of [['a string', 'true'], ['a number', 1], ['null', null], ['an array', []]]) {
    const res = exec(project('angular', {}, { failRepeatedNotes: value }));
    expectRun(`UI-SCK-22 UI-SCK-48 failRepeatedNotes ${label}`, res, 2, '');
    eq(`UI-SCK-22 failRepeatedNotes ${label}: the message`, `ui-structure: ${CONFIG}: failRepeatedNotes must be true or false\n`, res.stderr);
  }

  // UI-SCK-7: the check needs no web layer
  const noWeb = path.join(stackDir(['ui', 'ui-react-native']), 'ui', 'tooling', 'ui-structure.cjs');
  expectRun('UI-SCK-46 a React Native project with no web layer', exec(project('rn', { icon: twice }, on), [], noWeb), 1,
    out(finding(ENT.icon.dir, 1, LONG), 'ui-structure: 1 findings'));

  generated();
};

// UI-SCK-47: texts built from sentences that hold the traps. A wrong split may join two sentences, so a repeat may be
// missed; it must never cut one, so every reported text is a run of whole sentences that stands in the note twice.
function generated() {
  const { repeatedSentences } = require(path.join(__dirname, '..', '..', 'stack', 'ui', 'tooling', 'ui-structure.cjs'));
  let seed = 1470;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const pick = (list) => list[rand(list.length)];
  const traps = [
    'plain words', 'e.g. Beta', 'i.e. Gamma', 'etc. Delta', 'Dr. Smith', 'no. Four', 'version 1.2.3 Now', 'file.name.css Next',
    'plan B. Then', '(see below. Then more)', '[one! Two]', '{x? Y}', '"stop. Go"', '“halt. Go”', '«ok? Yes»', '`a. B`', "'a. B'", '‘a. B’',
    "the user's. view", 'UI-A-1. and on', 'a "b (c. D) e" f',
  ];
  // Unbalanced pieces: they may only swallow, never split.
  const noise = ['(', ')', '"', '`', "'", '[', '”', '»'];
  const tails = ['the long shared tail of every such sentence stays here', 'Another shared tail, which is long enough by itself too'];
  let bad = null;
  let reported = 0;
  for (let n = 0; n < 4000 && bad === null; n++) {
    const pool = [];
    for (let i = 0; i < 1 + rand(5); i++) {
      const stray = rand(12) === 0 ? ` ${pick(noise)}` : '';
      pool.push(`${pick(['Alpha', 'Gamma', 'Omega'])} says ${pick(traps)} ${pick(tails)}${stray}${pick(['.', '?', '!'])}`);
    }
    const sentences = [];
    for (let i = 0; i < 2 + rand(7); i++) sentences.push(pick(pool));
    const runs = new Map();
    for (let i = 0; i < sentences.length; i++) {
      for (let j = i + 1; j <= sentences.length; j++) runs.set(sentences.slice(i, j).join(' '), (runs.get(sentences.slice(i, j).join(' ')) || 0) + 1);
    }
    for (const found of repeatedSentences(sentences.join(pick([' ', '  ', '\n'])))) {
      reported++;
      if ((runs.get(found) || 0) < 2) bad = `${JSON.stringify(sentences)} names ${JSON.stringify(found)}`;
    }
  }
  check('UI-SCK-47 a generated note: no reported sentence is a part of one', bad === null, bad);
  check('UI-SCK-47 the generated notes report repeats at all', reported > 500, String(reported));
}
