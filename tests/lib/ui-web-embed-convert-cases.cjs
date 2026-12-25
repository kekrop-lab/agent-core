// tests/lib/ui-web-embed-convert-cases.cjs — the cases of tests/ui-web-embed.test.sh for the conversion of `ui-web-embed.cjs convert` (facts
// UI-WEB-192 to UI-WEB-211, UI-DSG-64 to UI-DSG-69): the embedded copies that carry no instance marks become instances, and the text and
// slot marks the samples of their elements lack are inferred from how the copies differ. The fixture is a project of neutral elements
// whose samples carry no marks at all; no Storybook, no browser, no framework module. The command runs in process and the exit codes
// and usage errors run through the real command line. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs');
const embed = require(SCRIPT);
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { ConfigError } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const { FailError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN = `${SCREEN_DIR}/design/samples/default.html`;

// Samples with no mark in them (the state of a project before instances).
const BTN = '<button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n';
const BTN_HOVER = '<button data-ds="DS-BUTTON@1" class="btn btn-hover" title="tip">Go</button>\n';
const FIELD = '<label data-ds="DS-FIELD@1" class="field"><span class="field__name">Name</span><input class="field__input" placeholder="Type"></label>\n';
const ZONE = '<section data-ds="DS-ZONE@1" class="zone">\n  <h2 class="zone__title">Zone</h2>\n  <div class="zone__body"><p class="zone__empty">Empty</p></div>\n</section>\n';
const CARD = '<article data-ds="DS-CARD@1" class="card">\n  <button data-ds="DS-BUTTON@1" class="btn" title="tip">Card go</button>\n</article>\n';
const BADGE = '<span data-ds="DS-BADGE@1" class="badge">B</span>\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const CODE = '<div data-ds="DS-CODE@1" class="code"><pre class="code__pre" data-ds-text="code">a  b</pre><p class="code__note">Note</p></div>\n';

const ALL = new Map([
  ['btn', ['DS-BUTTON', ['default', 'hover']]], ['field', ['DS-FIELD', ['default']]], ['zone', ['DS-ZONE', ['default']]],
  ['badge', ['DS-BADGE', ['default']]], ['page', ['DS-PAGE', ['default']]],
]);

function passport(id, dir, lower, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${lower}.css`] };
}

// `files` replaces or adds files by repo-relative path; `more` adds elements: {dir: [ID, [states]]}.
function project(files = {}, more = {}) {
  const root = tmp('ui-web-embed-convert');
  const base = new Map([...ALL, ...Object.entries(more)]);
  const samples = {
    [SAMPLE('btn')]: BTN, [SAMPLE('btn', 'hover')]: BTN_HOVER, [SAMPLE('field')]: FIELD, [SAMPLE('zone')]: ZONE, [SAMPLE('badge')]: BADGE, [PAGE]: PAGE_SAMPLE,
    [SCREEN]: '<div class="screen__row"><i>x</i></div>\n',
  };
  for (const [dir, [id, states]] of base) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), dir, states));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
  }
  put(root, `${SCREEN_DIR}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: [{ name: 'default', sample: SCREEN }] });
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(Object.assign(samples, files))) {
    if (content === null) continue;
    put(root, rel, content);
  }
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');

// Runs a command in process as the command line does; returns {code, lines, error}.
async function exec(root, command, args = []) {
  try {
    const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
    return { code: r.code, lines: r.lines, error: null };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [], error: e.message };
    if (e instanceof FailError) return { code: 1, lines: [], error: e.message };
    throw e;
  }
}
const conv = (root, args = []) => exec(root, 'convert', args);
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const btn = (label, extra = '', attrs = '') => `<button data-ds="DS-BUTTON@1" class="btn${extra}" title="tip"${attrs}>${label}</button>`;
const SUMMARY = (e, c, u, a, dry = false) => `ui-web-embed: convert${dry ? ' --dry-run' : ''} ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
// The markup with every instance mark taken out (the mark and the whitespace before it): what a stylesheet and a screenshot see.
const unmarked = (text) => text.replace(/\s+data-ds-(state|text|slot|class)="[^"]*"/g, '');
function tree(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) walk(path.join(dir, e.name), p);
      else out.push(`${p}:${fs.statSync(path.join(dir, e.name)).mtimeMs}:${fs.readFileSync(path.join(dir, e.name)).toString('base64')}`);
    }
  };
  walk(root, '');
  return out.sort().join('\n');
}
const at = (rel, n) => `${rel}:${n}`;

// UI-WEB-395, UI-WEB-197: the same copies in the order given and in the reverse order, in a file that comes before the samples and in one that
// comes after them, with the sample of the outer element in a directory that sorts before and after the one of the nested element: the run
// prints the same lines and leaves the same samples. `build(dir, loc, copies)` gives {files, more} for the outer element in the directory
// `dir` and its copies, in the order given, in the file `loc`. Returns the signature of the first run of each location.
async function inEveryOrder(label, copies, build) {
  const sigs = [];
  for (const loc of [PAGE, SCREEN]) {
    const where = loc === PAGE ? 'copies after the samples' : 'copies before the samples';
    const runs = [];
    for (const dir of ['card', 'aard']) {
      for (const list of [copies, [...copies].reverse()]) {
        const { files, more } = build(dir, loc, list);
        const root = project(files, more);
        const r = await conv(root);
        // Only the directory name differs between the runs, so it is normalised; the file of the copies holds them in another order.
        runs.push(`${r.code} ${r.lines.join('|')}\n${[SAMPLE(dir), SAMPLE('btn'), SAMPLE('zone')].map((f) => read(root, f)).join('\n--\n')}`.replace(/aard/g, 'card'));
      }
    }
    eq(`UI-WEB-395 UI-WEB-197 ${label}: the reverse order of the copies gives the same lines and samples (${where})`, runs[0], runs[1]);
    eq(`UI-WEB-395 UI-WEB-197 ${label}: the sample of the outer element in the directory that sorts first gives the same lines and samples (${where})`, runs[0], runs[2]);
    eq(`UI-WEB-395 UI-WEB-197 ${label}: both together give the same lines and samples (${where})`, runs[0], runs[3]);
    sigs.push(runs[0]);
  }
  return sigs;
}
const wrap = (loc, items) => (loc === PAGE ? page(...items) : `<div class="screen__row">\n${items.map((x) => `  ${x}\n`).join('')}</div>\n`);

(async () => {
  // ---- UI-WEB-192, 194, 198, 199, 202, 203, 204, 207, 208: two copies with different labels, an unmarked sample ------------------------------------------
  {
    const root = project({ [PAGE]: page(btn('Add'), btn('Save')) });
    const before = tree(root);
    const dry = await conv(root, ['--dry-run']);
    eq('UI-WEB-207 UI-WEB-208 the dry run prints the lines of the real run and a summary that says --dry-run', [
      `CONVERT-COPY ${at(PAGE, 3)} DS-BUTTON default`, `CONVERT-COPY ${at(PAGE, 4)} DS-BUTTON default`, `CONVERT-MARK ${at(SAMPLE('btn'), 1)} DS-BUTTON default text text-1`, SUMMARY(1, 2, 0, 0, true),
    ].join('|') + '|0', `${dry.lines.join('|')}|${dry.code}`);
    eq('UI-WEB-207 the dry run writes nothing: no file, no scratch file, not a modification time', before, tree(root));
    const r = await conv(root);
    eq('UI-WEB-208 the real run prints the same lines and a summary of one element marked and two copies converted, exit 0', `0 CONVERT-COPY ${at(PAGE, 3)} DS-BUTTON default|CONVERT-COPY ${at(PAGE, 4)} DS-BUTTON default|CONVERT-MARK ${at(SAMPLE('btn'), 1)} DS-BUTTON default text text-1|${SUMMARY(1, 2, 0, 0)}`, sum(r));
    eq('UI-WEB-202 the inferred text mark is the last attribute of the start tag in the sample of the element, named text-1', '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-text="text-1">Go</button>\n', read(root, SAMPLE('btn')));
    eq('UI-WEB-204 each copy gets data-ds-state and data-ds-text and keeps its own text and every other byte', page(btn('Add', '', ' data-ds-state="default" data-ds-text="text-1"'), btn('Save', '', ' data-ds-state="default" data-ds-text="text-1"')), read(root, PAGE));
    eq('UI-WEB-203 the sample of the element is, without its marks, the bytes it was: nothing but the mark was written (an inert mark, so its shot is the same: UI-WEB-183)', BTN, unmarked(read(root, SAMPLE('btn'))));
    eq('UI-WEB-203 the page is, without the marks, the bytes it was', page(btn('Add'), btn('Save')), unmarked(read(root, PAGE)));
    eq('UI-WEB-203 a file with nothing to mark is not written: the hover sample and the other samples are as they were', true, read(root, SAMPLE('btn', 'hover')) === BTN_HOVER && read(root, SAMPLE('zone')) === ZONE);
    const done = tree(root);
    eq('UI-WEB-204 a second run converts nothing: no mark line, no copy line, the summary is all zeros', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-204 and writes nothing', done, tree(root));
    eq('UI-WEB-211 the refresh after the conversion writes nothing when the copies have the layout of the sample', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-211 the refresh leaves the files as they are', done, tree(root));
    eq('UI-WEB-211 and the check finds no drift', '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(root, 'check')));
  }

  // ---- UI-WEB-199: an attribute value and a text of a field; the other states of the same element -------------------------------------------------
  {
    const f = (name, hint) => `<label data-ds="DS-FIELD@1" class="field"><span class="field__name">${name}</span><input class="field__input" placeholder="${hint}"></label>`;
    const root = project({ [PAGE]: page(f('Email', 'a@b'), f('Phone', '555')) });
    const r = await conv(root);
    eq('UI-WEB-199 UI-WEB-202 a text and a placeholder that differ become a text mark and an attribute mark, named by their kind', `0 CONVERT-COPY ${at(PAGE, 3)} DS-FIELD default|CONVERT-COPY ${at(PAGE, 4)} DS-FIELD default|CONVERT-MARK ${at(SAMPLE('field'), 1)} DS-FIELD default text placeholder-1@placeholder|CONVERT-MARK ${at(SAMPLE('field'), 1)} DS-FIELD default text text-1|${SUMMARY(1, 2, 0, 0)}`, sum(r));
    eq('UI-WEB-202 the marks are written after the last attribute of each start tag', '<label data-ds="DS-FIELD@1" class="field"><span class="field__name" data-ds-text="text-1">Name</span><input class="field__input" placeholder="Type" data-ds-text="placeholder-1@placeholder"></label>\n', read(root, SAMPLE('field')));
    eq('UI-WEB-204 the copy records the overridden text and the overridden attribute value, as written', page(
      '<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-text="text-1">Email</span><input class="field__input" placeholder="a@b" data-ds-text="placeholder-1@placeholder"></label>',
      '<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-text="text-1">Phone</span><input class="field__input" placeholder="555" data-ds-text="placeholder-1@placeholder"></label>'), read(root, PAGE));
    eq('UI-WEB-211 the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-194 a copy in the other state is matched to that state only (the class of the hover state is the element\'s own)', true, (await conv(project({ [PAGE]: page(btn('Add', ' btn-hover')) }))).lines.includes(`CONVERT-COPY ${at(PAGE, 3)} DS-BUTTON hover`));
  }

  // ---- UI-WEB-195: parent classes ------------------------------------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(btn('Add', ' page__row'), btn('Save')) });
    const r = await conv(root);
    eq('UI-WEB-195 UI-WEB-204 a class the parent owns and the element does not goes to data-ds-class and stays in class', `0 CONVERT-COPY ${at(PAGE, 3)} DS-BUTTON default|CONVERT-COPY ${at(PAGE, 4)} DS-BUTTON default|CONVERT-MARK ${at(SAMPLE('btn'), 1)} DS-BUTTON default text text-1|${SUMMARY(1, 2, 0, 0)}`, sum(r));
    eq('UI-WEB-195 the page after the conversion', page(btn('Add', ' page__row', ' data-ds-state="default" data-ds-class="page__row" data-ds-text="text-1"'), btn('Save', '', ' data-ds-state="default" data-ds-text="text-1"')), read(root, PAGE));
    eq('UI-WEB-211 the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    const foreign = project({ [PAGE]: page(btn('Add', ' badge'), btn('Add', ' big')) });
    const f = await conv(foreign);
    eq('UI-WEB-195 UI-WEB-205 a class owned by a third element and one nobody owns is the root class, naming the nearest state, the line of the start tag and the place', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-BUTTON no state matches; default first differs at line 3: root class (expected "btn", found "btn badge")|CONVERT-UNMATCHED ${at(PAGE, 4)} DS-BUTTON no state matches; default first differs at line 4: root class (expected "btn", found "btn big")|${SUMMARY(0, 0, 2, 0)}`, sum(f));
    eq('UI-WEB-205 the copies are left as they are and no mark is inferred from them', `${page(btn('Add', ' badge'), btn('Add', ' big'))}|${BTN}`, `${read(foreign, PAGE)}|${read(foreign, SAMPLE('btn'))}`);
  }

  // ---- UI-WEB-175, 200, 190, 197: a container whose copy holds a nested copy ------------------------------------------------------------------------
  {
    const zoneCopy = (title, content) => `<section data-ds="DS-ZONE@1" class="zone">\n    <h2 class="zone__title">${title}</h2>\n    <div class="zone__body">${content}</div>\n  </section>`;
    const root = project({ [PAGE]: page(zoneCopy('Hello', btn('Add'))) });
    const r = await conv(root);
    eq('UI-WEB-200 UI-WEB-197 the container gets a text mark and a slot mark and both levels are converted, the inner copy as an instance in the fill', [
      `CONVERT-COPY ${at(PAGE, 3)} DS-ZONE default`, `CONVERT-COPY ${at(PAGE, 5)} DS-BUTTON default`,
      `CONVERT-MARK ${at(SAMPLE('btn'), 1)} DS-BUTTON default text text-1`, `CONVERT-MARK ${at(SAMPLE('zone'), 2)} DS-ZONE default text text-1`, `CONVERT-MARK ${at(SAMPLE('zone'), 3)} DS-ZONE default slot slot-1`, SUMMARY(2, 2, 0, 0),
    ].join('|') + '|0', `${r.lines.join('|')}|${r.code}`);
    eq('UI-WEB-175 UI-WEB-202 the slot mark is on the element whose children differ', '<section data-ds="DS-ZONE@1" class="zone">\n  <h2 class="zone__title" data-ds-text="text-1">Zone</h2>\n  <div class="zone__body" data-ds-slot="slot-1"><p class="zone__empty">Empty</p></div>\n</section>\n', read(root, SAMPLE('zone')));
    eq('UI-WEB-204 the copy records the text and the fill, and the inner copy is an instance', page(
      '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n    <h2 class="zone__title" data-ds-text="text-1">Hello</h2>\n    <div class="zone__body" data-ds-slot="slot-1">' + btn('Add', '', ' data-ds-state="default" data-ds-text="text-1"') + '</div>\n  </section>'), read(root, PAGE));
    const zoneBefore = read(root, PAGE);
    check('UI-WEB-211 the first refresh rewrites the copy of the zone, which has the indentation of the page, and changes whitespace only', (await exec(root, 'refresh')).lines.pop().startsWith('ui-web-embed: OK (1 refreshed,') && read(root, PAGE) !== zoneBefore && read(root, PAGE).replace(/\s+/g, '') === zoneBefore.replace(/\s+/g, ''));
    eq('UI-WEB-211 the second refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-211 a second conversion writes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
  }

  // ---- UI-WEB-200, UI-WEB-190, UI-WEB-197: the sample of an element holds a copy of another element --------------------------------------------------
  {
    const CARDEL = { card: ['DS-CARD', ['default']] };
    const cardCopy = (label) => `<article data-ds="DS-CARD@1" class="card">\n    ${btn(label)}\n  </article>`;
    const root = project({ [PAGE]: page(cardCopy('Card go'), cardCopy('Other')), [SAMPLE('card')]: CARD }, CARDEL);
    const r = await conv(root);
    eq('UI-WEB-197 the copies nested in a sample and in a copy are converted first: both cards become instances, the nested button of the sample is an instance too', 0, r.code);
    eq('UI-WEB-330 UI-WEB-200 the text of the nested button that the sample of the card holds as an instance is a mark of the card by then, so the other card needs no slot mark: the sample of the card has none', '<article data-ds="DS-CARD@1" class="card">\n  ' + btn('Card go', '', ' data-ds-state="default" data-ds-text="text-1"') + '\n</article>\n', read(root, SAMPLE('card')));
    eq('UI-WEB-204 both cards are instances with no record of their own: the text of the other one is the record of its nested button', page(
      '<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n    ' + btn('Card go', '', ' data-ds-state="default" data-ds-text="text-1"') + '\n  </article>',
      '<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n    ' + btn('Other', '', ' data-ds-state="default" data-ds-text="text-1"') + '\n  </article>'), read(root, PAGE));
    const cardBefore = read(root, PAGE);
    check('UI-WEB-211 the first refresh changes whitespace only (both cards have the indentation of the page)', (await exec(root, 'refresh')).lines.pop().startsWith('ui-web-embed: OK (2 refreshed,') && read(root, PAGE).replace(/\s+/g, '') === cardBefore.replace(/\s+/g, ''));
    eq('UI-WEB-211 and the second writes nothing', '0 ui-web-embed: OK (0 refreshed, 3 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-197 the same files in the reverse order of the copies give the same marks (the outcome is a function of the files)', read(root, SAMPLE('card')), read((await (async () => { const o = project({ [PAGE]: page(cardCopy('Other'), cardCopy('Card go')), [SAMPLE('card')]: CARD }, CARDEL); await conv(o); return o; })()), SAMPLE('card')));
  }

  {
    // The nested copy in the sample gets its record in this run: it is a passed-through mark of the card for the other copies, in any order (UI-WEB-395).
    const cardCopy = (label) => `<article data-ds="DS-CARD@1" class="card">\n    ${btn(label)}\n  </article>`;
    const sigs = await inEveryOrder('a nested copy in the sample of the card', [cardCopy('Card go'), cardCopy('Other'), cardCopy('Third')], (dir, loc, list) => ({ files: { [loc]: wrap(loc, list), [SAMPLE(dir)]: CARD }, more: { [dir]: ['DS-CARD', ['default']] } }));
    check('UI-WEB-395 no slot is inferred for the card in any order, and every copy of the card is converted', sigs.every((x) => !x.includes('slot-') && x.split('CONVERT-COPY').length === 8), sigs[0]);
  }

  // ---- UI-WEB-330, UI-WEB-331, UI-WEB-197, UI-WEB-200: a mark that passes through a nested instance of the sample ----------------------------------------
  {
    const CARDEL = { card: ['DS-CARD', ['default']] };
    // The sample of the button marks its text `label`; the sample of the card holds an instance of the button that records `label`: a mark of the card.
    const BTN_LABEL = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-text="label">Go</button>\n';
    const inst = (text) => btn(text, '', ' data-ds-state="default" data-ds-text="label"');
    const CARD_TEXT = `<article data-ds="DS-CARD@1" class="card">\n  ${inst('Card go')}\n</article>\n`;
    const cardCopy = (inner, extra = '') => `<article data-ds="DS-CARD@1" class="card">\n    ${inner}${extra}\n  </article>`;
    const root = project({ [SAMPLE('btn')]: BTN_LABEL, [SAMPLE('card')]: CARD_TEXT, [PAGE]: page(cardCopy(inst('Other'))) }, CARDEL);
    const r = await conv(root);
    eq('UI-WEB-197 UI-WEB-330 a copy that differs from the sample of the card only in the text that passes through the nested button converts, and no mark is inferred for the nested difference', `0 CONVERT-COPY ${at(PAGE, 3)} DS-CARD default|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-331 UI-WEB-204 nothing is written at the passed-through node (the nested button holds its own record) and the sample of the card is as it was', `${page(cardCopy(inst('Other')).replace('class="card">', 'class="card" data-ds-state="default">'))}|${CARD_TEXT}`, `${read(root, PAGE)}|${read(root, SAMPLE('card'))}`);
    const done = tree(root);
    eq('UI-WEB-204 a second conversion changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-204 and writes no file', done, tree(root));
    const converted = read(root, PAGE);
    check('UI-WEB-211 the first refresh brings the layout of the sample and changes whitespace only', (await exec(root, 'refresh')).code === 0 && read(root, PAGE) !== converted && read(root, PAGE).replace(/\s+/g, '') === converted.replace(/\s+/g, ''));
    eq('UI-WEB-365 UI-WEB-211 the check accepts the instance after it', '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(root, 'check')));

    const sigsT = await inEveryOrder('text through the nested button, two copies', [cardCopy(inst('Other')), cardCopy(inst('Third'))], (dir, loc, list) => ({ files: { [SAMPLE('btn')]: BTN_LABEL, [SAMPLE(dir)]: CARD_TEXT, [loc]: wrap(loc, list) }, more: { [dir]: ['DS-CARD', ['default']] } }));
    check('UI-WEB-395 UI-WEB-330 both copies differing only in the passed-through text convert and the card gets no slot mark', sigsT.every((x) => x.startsWith('0 CONVERT-COPY') && x.split('CONVERT-COPY').length === 3 && !x.includes('CONVERT-MARK') && !x.includes('slot-')), sigsT[0]);

    // The same card with the nested button in another state: the state is no mark of the card, so the difference is compared as ever and
    // makes the child list differ (UI-WEB-200): the root of the card is the slot.
    const hover = project({ [SAMPLE('btn')]: BTN_LABEL, [SAMPLE('card')]: CARD_TEXT, [PAGE]: page(cardCopy(btn('Go', ' btn-hover', ' data-ds-state="hover"'))) }, CARDEL);
    eq('UI-WEB-200 UI-WEB-330 a difference of the nested instance at a place the sample of the card does not mark is no pass-through difference: it marks the slot of the card', `0 CONVERT-COPY ${at(PAGE, 3)} DS-CARD default|CONVERT-MARK ${at(SAMPLE('card'), 1)} DS-CARD default slot slot-1|${SUMMARY(1, 1, 0, 0)}`, sum(await conv(hover)));

    // A name that the card marks on its own markup stays its own mark; the nested record of that name is no mark of the card (UI-WEB-338).
    const own = `<article data-ds="DS-CARD@1" class="card">\n  ${inst('Card go')}\n  <p class="card__note" data-ds-text="label">Note</p>\n</article>\n`;
    const ownCopy = (text) => `<article data-ds="DS-CARD@1" class="card">\n    ${inst(text)}\n    <p class="card__note">Note</p>\n  </article>`;
    const named = project({ [SAMPLE('btn')]: BTN_LABEL, [SAMPLE('card')]: own, [PAGE]: page(ownCopy('Other')) }, CARDEL);
    eq('UI-WEB-338 UI-WEB-330 the text of a nested record of a name the card marks itself is compared as ever: it marks the slot of the card', `0 CONVERT-COPY ${at(PAGE, 3)} DS-CARD default|CONVERT-MARK ${at(SAMPLE('card'), 1)} DS-CARD default slot slot-1|${SUMMARY(1, 1, 0, 0)}`, sum(await conv(named)));
  }

  // ---- UI-WEB-330, UI-WEB-331: a slot mark that passes through a nested instance of the sample ----------------------------------------------------------
  {
    const CARDEL = { card: ['DS-CARD', ['default']] };
    const ZONE_SLOT = '<section data-ds="DS-ZONE@1" class="zone"><h2 class="zone__title">Zone</h2><div class="zone__body" data-ds-slot="body"><p class="zone__empty">Empty</p></div></section>\n';
    const zoneIn = (fill) => `<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><h2 class="zone__title">Zone</h2><div class="zone__body" data-ds-slot="body">${fill}</div></section>`;
    const CARD_SLOT = `<article data-ds="DS-CARD@1" class="card">\n  ${zoneIn('<p class="zone__empty">Card note</p>')}\n</article>\n`;
    const cardCopy = (inner) => `<article data-ds="DS-CARD@1" class="card">\n    ${inner}\n  </article>`;
    const root = project({ [SAMPLE('zone')]: ZONE_SLOT, [SAMPLE('card')]: CARD_SLOT, [PAGE]: page(cardCopy(zoneIn('<b>Other</b>'))) }, CARDEL);
    const r = await conv(root);
    eq('UI-WEB-197 UI-WEB-330 a copy that differs from the sample of the card only in the content of the slot that passes through the nested zone converts, with no mark inferred', `0 CONVERT-COPY ${at(PAGE, 3)} DS-CARD default|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-331 UI-WEB-204 the fill stays the nested zone\'s own and the sample of the card is as it was', `${page(cardCopy(zoneIn('<b>Other</b>')).replace('class="card">', 'class="card" data-ds-state="default">'))}|${CARD_SLOT}`, `${read(root, PAGE)}|${read(root, SAMPLE('card'))}`);
    const done = tree(root);
    eq('UI-WEB-204 a second conversion changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
    eq('UI-WEB-204 and writes no file', done, tree(root));
    const sigsS = await inEveryOrder('slot through the nested zone, two copies', [cardCopy(zoneIn('<b>Other</b>')), cardCopy(zoneIn('<i>Third</i>'))], (dir, loc, list) => ({ files: { [SAMPLE('zone')]: ZONE_SLOT, [SAMPLE(dir)]: CARD_SLOT, [loc]: wrap(loc, list) }, more: { [dir]: ['DS-CARD', ['default']] } }));
    check('UI-WEB-395 UI-WEB-330 both copies differing only in the passed-through fill convert and the card gets no slot mark', sigsS.every((x) => x.startsWith('0 CONVERT-COPY') && x.split('CONVERT-COPY').length === 3 && !x.includes('CONVERT-MARK') && !x.includes('slot-')), sigsS[0]);
    const converted = read(root, PAGE);
    check('UI-WEB-211 the first refresh brings the layout of the sample and changes whitespace only', (await exec(root, 'refresh')).code === 0 && read(root, PAGE) !== converted && read(root, PAGE).replace(/\s+/g, '') === converted.replace(/\s+/g, ''));
    eq('UI-WEB-365 UI-WEB-211 the check accepts the instance after it', '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(root, 'check')));
  }

  // ---- UI-WEB-210: insignificant whitespace; pre, textarea and attribute values are significant -----------------------------------------------------
  {
    const reindented = '<section data-ds="DS-ZONE@1" class="zone">\n\n        <h2 class="zone__title">\n          Hello\n        </h2>\n\n\n      <div class="zone__body">\n          <p class="zone__empty">\n            Empty\n          </p></div>\n  </section>';
    const root = project({ [PAGE]: page(reindented) });
    const r = await conv(root);
    check('UI-WEB-210 a re-indented copy converts, its title being the one override (whitespace between elements and around texts is not compared)', r.code === 0 && r.lines.includes(`CONVERT-COPY ${at(PAGE, 3)} DS-ZONE default`), sum(r));
    check('UI-WEB-210 the whitespace is not an override: the body is no fill and the sample gets no slot mark', !read(root, SAMPLE('zone')).includes('data-ds-slot') && !read(root, PAGE).includes('data-ds-slot'));
    const kept = read(root, PAGE);
    check('UI-WEB-203 the layout of the copy is kept: only marks were inserted', unmarked(kept) === page(reindented));
    const ref = await exec(root, 'refresh');
    eq('UI-WEB-211 the first refresh rewrites the copy and changes whitespace only: its text is as the copy had it, the layout is the sample\'s', page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n  <h2 class="zone__title" data-ds-text="text-1">\n          Hello\n        </h2>\n  <div class="zone__body"><p class="zone__empty">Empty</p></div>\n</section>'), read(root, PAGE));
    eq('UI-WEB-211 and counts it as refreshed', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(ref));
    const after = tree(root);
    eq('UI-WEB-211 the runs after it write nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-211 and the files are the same', after, tree(root));

    // The mark of the sample is the hand-written `code` entry on the `pre`: whitespace in it is a text, in the note it is not.
    const pre = (body, note) => `<div data-ds="DS-CODE@1" class="code"><pre class="code__pre">${body}</pre><p class="code__note">${note}</p></div>`;
    const code = project({ [PAGE]: page(pre('a  b', '\n   Note\n  '), pre(' a  b ', 'Note')), [SAMPLE('code')]: CODE }, { code: ['DS-CODE', ['default']] });
    const cr = await conv(code);
    eq('UI-WEB-210 leading and trailing whitespace in the content of pre is compared as written (a text of its own), around the note it is not', page(
      pre('a  b', '\n   Note\n  ').replace('class="code">', 'class="code" data-ds-state="default">'),
      pre(' a  b ', 'Note').replace('class="code">', 'class="code" data-ds-state="default">').replace('class="code__pre">', 'class="code__pre" data-ds-text="code">')), read(code, PAGE));
    eq('UI-WEB-210 UI-WEB-208 two copies converted, no mark written', `0 CONVERT-COPY ${at(PAGE, 3)} DS-CODE default|CONVERT-COPY ${at(PAGE, 6)} DS-CODE default|${SUMMARY(0, 2, 0, 0)}`, sum(cr));
    // Whitespace in an attribute value, and between words, is significant and the attribute is no overridable one.
    const attr = project({ [SAMPLE('btn')]: '<button data-ds="DS-BUTTON@1" class="btn" data-x="a b">Go</button>\n', [SAMPLE('btn', 'hover')]: BTN_HOVER, [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn" data-x="a  b">Go</button>') });
    eq('UI-WEB-210 UI-WEB-205 whitespace in an attribute value is a difference, naming the attribute', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-BUTTON no state matches; default first differs at line 3: attribute data-x|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(attr)));
  }

  // ---- UI-WEB-205, 196: findings -----------------------------------------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(btn('Add'), '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-extra="1">Go</button>', '<a data-ds="DS-NONE@1">x</a>', '<button data-ds="DS-BUTTON@1" class="btn" data-ds-text="label">Go</button>', '<b data-ds="DS-BUTTON@1" class="btn" title="tip">Go</b>') });
    const was = read(root, PAGE);
    const r = await conv(root);
    eq('UI-WEB-205 a copy with an attribute the sample lacks, an unknown element, marks without a state and another tag are findings that name the place (for the other tag the nearest state is the one whose difference comes last in the copy); the other copy is converted', [
      `CONVERT-COPY ${at(PAGE, 3)} DS-BUTTON default`,
      `CONVERT-MARK ${at(SAMPLE('btn'), 1)} DS-BUTTON default text text-1`,
      `CONVERT-UNMATCHED ${at(PAGE, 4)} DS-BUTTON no state matches; default first differs at line 4: attribute data-extra`,
      `CONVERT-UNMATCHED ${at(PAGE, 5)} DS-NONE unknown element`,
      `CONVERT-UNMATCHED ${at(PAGE, 6)} DS-BUTTON marks without a state`,
      `CONVERT-UNMATCHED ${at(PAGE, 7)} DS-BUTTON no state matches; hover first differs at line 7: root class (expected "btn btn-hover", found "btn")`,
      SUMMARY(1, 1, 4, 0),
    ].join('|'), r.lines.join('|'));
    eq('UI-WEB-208 a finding is exit 1 and does not stop the run', 1, r.code);
    eq('UI-WEB-205 the copies named are left as they are, only the converted one has marks', [
      '  ' + btn('Add', '', ' data-ds-state="default" data-ds-text="text-1"'),
      ...was.split('\n').slice(3, 7).map((l) => l),
    ].join('\n'), read(root, PAGE).split('\n').slice(2, 7).join('\n').replace(/^ {2}/, '  '));
    const again = await conv(root);
    eq('UI-WEB-204 UI-WEB-205 a second run converts nothing and prints the findings again', [
      `CONVERT-UNMATCHED ${at(PAGE, 4)} DS-BUTTON no state matches; default first differs at line 4: attribute data-extra`,
      `CONVERT-UNMATCHED ${at(PAGE, 5)} DS-NONE unknown element`,
      `CONVERT-UNMATCHED ${at(PAGE, 6)} DS-BUTTON marks without a state`,
      `CONVERT-UNMATCHED ${at(PAGE, 7)} DS-BUTTON no state matches; hover first differs at line 7: root class (expected "btn btn-hover", found "btn")`,
      SUMMARY(0, 0, 4, 0),
    ].join('|'), again.lines.join('|'));

    // The instance itself is skipped with no line, and so is what lies in it outside its filled slots; an extension is left whole with no
    // line (UI-WEB-193). The copies in filled slots of an instance are judged (UI-WEB-212, the case below).
    const own = project({ [PAGE]: page(btn('Add', '', ' data-ds-state="default" data-ds-text="text-1"'), '<button data-ds="DS-BUTTON@1" class="btn" data-ds-change="wider">Go</button>', '<div data-ds="DS-ZONE@1" data-ds-change="wider"><b data-ds="DS-BUTTON@1">x</b></div>', '<div data-ds="DS-ZONE@1" data-ds-state="default"><b data-ds="DS-BUTTON@1">x</b></div>') });
    const own0 = read(own, PAGE);
    eq('UI-WEB-193 an instance, what lies in it outside a filled slot, and an extension with everything inside it are left as they are and without a line', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(own)));
    eq('UI-WEB-193 and nothing is written', own0, read(own, PAGE));
  }

  // ---- UI-WEB-196, 198: several states match; a copy aligned with two states feeds neither -------------------------------------------------------------
  {
    const twin = '<i data-ds="DS-TWIN@1" class="twin">T</i>\n';
    const more = { twin: ['DS-TWIN', ['alpha', 'beta']] };
    const root = project({ [PAGE]: page('<i data-ds="DS-TWIN@1" class="twin">T</i>'), [SAMPLE('twin', 'alpha')]: twin, [SAMPLE('twin', 'beta')]: twin }, more);
    eq('UI-WEB-196 UI-WEB-206 a copy that matches two states is CONVERT-AMBIGUOUS naming them in byte order and is left as it is', `1 CONVERT-AMBIGUOUS ${at(PAGE, 3)} DS-TWIN states alpha,beta|${SUMMARY(0, 0, 0, 1)}`, sum(await conv(root)));
    const diff = project({ [PAGE]: page('<i data-ds="DS-TWIN@1" class="twin">U</i>'), [SAMPLE('twin', 'alpha')]: twin, [SAMPLE('twin', 'beta')]: twin }, more);
    const d = await conv(diff);
    eq('UI-WEB-198 a copy aligned with two states feeds neither: no mark is written and the copy matches no state', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-TWIN no state matches; alpha first differs at line 3: text|${SUMMARY(0, 0, 1, 0)}`, sum(d));
    eq('UI-WEB-198 the samples of the element are as they were', twin, read(diff, SAMPLE('twin', 'alpha')) + '');
  }

  // ---- UI-WEB-201, 206: ambiguous inference ------------------------------------------------------------------------------------------------------------
  {
    const tag = '<span data-ds="DS-TAG@1" class="tag"><b class="tag__name" data-ds-text="name">N</b><i class="tag__dot"></i></span>\n';
    const more = { tag: ['DS-TAG', ['default']] };
    const root = project({
      [SAMPLE('tag')]: tag,
      [PAGE]: page('<span data-ds="DS-TAG@1" class="tag"><b class="tag__name">Fresh</b><i class="tag__dot"></i></span>', '<span data-ds="DS-TAG@1" class="tag"><b class="tag__name">N</b><i class="tag__dot">x</i></span>'),
    }, more);
    const r = await conv(root);
    eq('UI-WEB-201 UI-WEB-206 an element empty in the sample that holds text in the copy is ambiguous: CONVERT-AMBIGUOUS at the sample, nothing written; the copy that matches the marks already there is converted, the other is unmatched', [
      `CONVERT-AMBIGUOUS ${at(SAMPLE('tag'), 1)} DS-TAG default empty element holds text`,
      `CONVERT-COPY ${at(PAGE, 3)} DS-TAG default`,
      `CONVERT-UNMATCHED ${at(PAGE, 4)} DS-TAG marks of DS-TAG ambiguous`,
      SUMMARY(0, 1, 1, 1),
    ].join('|'), r.lines.join('|'));
    eq('UI-WEB-201 no sample of the element is written', tag, read(root, SAMPLE('tag')));
    eq('UI-WEB-208 an ambiguity is exit 1', 1, r.code);

    const note = '<p data-ds="DS-NOTE@1" class="note">Hello <b>x</b></p>\n';
    const mixed = project({ [SAMPLE('note')]: note, [PAGE]: page('<p data-ds="DS-NOTE@1" class="note">Hi <b>x</b></p>') }, { note: ['DS-NOTE', ['default']] });
    eq('UI-WEB-201 a text that differs beside elements is ambiguous, the sample is not written and the copy is unmatched', `1 CONVERT-AMBIGUOUS ${at(SAMPLE('note'), 1)} DS-NOTE default text beside elements|CONVERT-UNMATCHED ${at(PAGE, 3)} DS-NOTE marks of DS-NOTE ambiguous|${SUMMARY(0, 0, 1, 1)}`, sum(await conv(mixed)));
    eq('UI-WEB-201 the sample of that element is as it was', note, read(mixed, SAMPLE('note')));
    eq('UI-WEB-210 a difference of insignificant whitespace only is no ambiguity: the same copy with the layout changed converts', 0, (await conv(project({ [SAMPLE('note')]: note, [PAGE]: page('<p data-ds="DS-NOTE@1" class="note">\n  Hello <b>x</b>\n</p>') }, { note: ['DS-NOTE', ['default']] }))).code);
  }

  // ---- UI-WEB-212, 204, 205, 190: a copy that stays unmatched inside the fill of an instance is reported on every run -------------------------------------------
  {
    const bad = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-extra="1">Add</button>';
    const zoneCopy = (inner) => `<section data-ds="DS-ZONE@1" class="zone">\n  <h2 class="zone__title">Zone</h2>\n  <div class="zone__body">${inner}</div>\n</section>`;
    const root = project({ [PAGE]: page(zoneCopy(bad)) });
    const first = await conv(root);
    const unmatched = `CONVERT-UNMATCHED ${at(PAGE, 5)} DS-BUTTON no state matches; default first differs at line 5: attribute data-extra`;
    eq('UI-WEB-212 UI-WEB-205 the outer copy converts and the unmatched copy in its fill is reported', `1 CONVERT-COPY ${at(PAGE, 3)} DS-ZONE default|CONVERT-MARK ${at(SAMPLE('zone'), 3)} DS-ZONE default slot slot-1|${unmatched}|${SUMMARY(1, 1, 1, 0)}`, sum(first));
    const done = read(root, PAGE);
    eq('UI-WEB-212 UI-WEB-204 UI-WEB-205 the second run converts nothing and reports the same finding, as the first did', `1 ${unmatched}|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(root)));
    eq('UI-WEB-190 the fill is left as it was', done, read(root, PAGE));
    eq('UI-WEB-204 the refresh still reports the unconverted copy in the fill as EMBED-NO-STATE', `EMBED-NO-STATE ${at(PAGE, 5)} DS-BUTTON`, (await exec(root, 'refresh')).lines[0]);
    eq('UI-WEB-190 and the page is as it was', done, read(root, PAGE));
    put(root, PAGE, read(root, PAGE).replace(bad, btn('Add')));
    const fixed = await conv(root);
    check('UI-WEB-212 UI-WEB-205 the copy fixed by hand is converted on the next run, in the fill of the instance', fixed.code === 0 && fixed.lines.includes(`CONVERT-COPY ${at(PAGE, 5)} DS-BUTTON default`), sum(fixed));
  }

  // ---- UI-WEB-174, 177, 202, 204, 211: marks the sample already has, in any position; names that are free; an empty text ----------------------------------
  {
    // A mark written by hand in the middle of a start tag, and a mark that holds the name text-1 already: the new entry is text-2.
    const duo = '<div data-ds="DS-DUO@1" class="duo"><b class="duo__a" data-ds-text="text-1">A</b><input data-ds-text="hint@placeholder" class="duo__in" placeholder="Type"><i class="duo__b">B</i></div>\n';
    const more = { duo: ['DS-DUO', ['default']] };
    const copy = (a, hint, b) => `<div data-ds="DS-DUO@1" class="duo"><b class="duo__a">${a}</b><input class="duo__in" placeholder="${hint}"><i class="duo__b">${b}</i></div>`;
    const root = project({ [SAMPLE('duo')]: duo, [PAGE]: page(copy('A', 'Type', 'Other'), copy('Z', 'Q', 'B'), copy('A', 'Type', 'B')) }, more);
    const r = await conv(root);
    eq('UI-WEB-202 the least number no entry of the sample holds is used: text-2 beside the text-1 that is there', `0 CONVERT-COPY ${at(PAGE, 3)} DS-DUO default|CONVERT-COPY ${at(PAGE, 4)} DS-DUO default|CONVERT-COPY ${at(PAGE, 5)} DS-DUO default|CONVERT-MARK ${at(SAMPLE('duo'), 1)} DS-DUO default text text-2|${SUMMARY(1, 3, 0, 0)}`, sum(r));
    eq('UI-WEB-202 the entry is written as the last attribute of its element', duo.replace('<i class="duo__b">', '<i class="duo__b" data-ds-text="text-2">'), read(root, SAMPLE('duo')));
    eq('UI-WEB-204 the marks of the copy stand where the expansion has them (a mark in the middle of the start tag included), so the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 3 unchanged)', sum(await exec(root, 'refresh')));
    check('UI-WEB-204 the copy with the placeholder that differs records it where the sample has the mark', read(root, PAGE).includes('<input data-ds-text="hint@placeholder" class="duo__in" placeholder="Q">'));
    eq('UI-WEB-176 a value equal to the default is recorded as nothing: the third copy has the state only', true, read(root, PAGE).includes('<div data-ds="DS-DUO@1" class="duo" data-ds-state="default">'));

    const empty = project({ [PAGE]: page(btn(''), btn('Save')) });
    const er = await conv(empty);
    eq('UI-WEB-199 a copy with no text where the sample has one is an override of an empty text', `0 ${SUMMARY(1, 2, 0, 0)}`, `${er.code} ${er.lines[er.lines.length - 1]}`);
    eq('UI-WEB-204 and is written as it is', page(btn('', '', ' data-ds-state="default" data-ds-text="text-1"'), btn('Save', '', ' data-ds-state="default" data-ds-text="text-1"')), read(empty, PAGE));
  }

  // ---- UI-WEB-197: the outcome is a function of the files, not of their order or of where the copies stand -------------------------------------------------
  {
    const a = project({ [PAGE]: page(btn('Add')), [SCREEN]: `<div class="screen__row">${btn('Save')}</div>\n` });
    const b = project({ [PAGE]: page(btn('Save')), [SCREEN]: `<div class="screen__row">${btn('Add')}</div>\n` });
    const ra = await conv(a);
    const rb = await conv(b);
    eq('UI-WEB-197 the marks of the sample are the same whichever file holds which copy', read(a, SAMPLE('btn')), read(b, SAMPLE('btn')));
    eq('UI-WEB-197 the findings and the summary are the same', ra.lines.filter((l) => !l.startsWith('CONVERT-COPY')).join('|'), rb.lines.filter((l) => !l.startsWith('CONVERT-COPY')).join('|'));
  }

  // ---- UI-WEB-213, 199, 204: a text with a comment or a bare `<` is no text for a mark (readInstance refuses it), so it is a child list -------------------------------
  {
    for (const odd of ['x<!-- c -->', 'a < b']) {
      const root = project({ [PAGE]: page(btn('Add'), btn(odd)) });
      const r = await conv(root);
      eq(`UI-WEB-213 UI-WEB-199 a text "${odd}" is no text mark: the element is a slot, both copies are converted`, 0, r.code);
      check(`UI-WEB-213 UI-WEB-199 the sample gets a slot mark and no text mark for "${odd}"`, read(root, SAMPLE('btn')).includes('data-ds-slot="slot-1"') && !read(root, SAMPLE('btn')).includes('data-ds-text'), read(root, SAMPLE('btn')));
      eq(`UI-WEB-204 after the conversion the refresh finds nothing wrong with "${odd}" (no EMBED-NO-TARGET)`, 0, (await exec(root, 'refresh')).code);
      eq(`UI-WEB-204 and the check passes for "${odd}"`, 0, (await exec(root, 'check')).code);
      // With a text mark the sample already has, the copy does not match: the place is the text.
      const marked = project({ [SAMPLE('btn')]: '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-text="label">Go</button>\n', [PAGE]: page(btn(odd)) });
      const was = read(marked, PAGE);
      eq(`UI-WEB-213 UI-WEB-199 UI-WEB-205 against a text mark "${odd}" is UNMATCHED at the text and nothing is written`, `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-BUTTON no state matches; default first differs at line 3: text|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(marked)));
      eq(`UI-WEB-205 the copy is as it was for "${odd}"`, was, read(marked, PAGE));
    }
  }

  // ---- UI-WEB-216, 210, 211: whitespace between the attributes of a start tag is insignificant, the attributes are not --------------------------------------------------
  {
    const wrapped = '<button\n    data-ds="DS-BUTTON@1"\n    class="btn"\n    title="tip"\n  >Add</button>';
    const root = project({ [PAGE]: page(wrapped, btn('Save')) });
    const r = await conv(root);
    eq('UI-WEB-216 UI-WEB-210 a copy whose start tag is wrapped over lines converts', `0 CONVERT-COPY ${at(PAGE, 3)} DS-BUTTON default|CONVERT-COPY ${at(PAGE, 8)} DS-BUTTON default|CONVERT-MARK ${at(SAMPLE('btn'), 1)} DS-BUTTON default text text-1|${SUMMARY(1, 2, 0, 0)}`, sum(r));
    check('UI-WEB-216 UI-WEB-203 only marks are written: the layout of the wrapped tag is kept', read(root, PAGE).includes('<button\n    data-ds="DS-BUTTON@1"\n    class="btn"\n    title="tip" data-ds-state="default" data-ds-text="text-1"\n  >Add</button>'), read(root, PAGE));
    const before = read(root, PAGE);
    check('UI-WEB-211 the first refresh changes whitespace only', (await exec(root, 'refresh')).code === 0 && read(root, PAGE) !== before && read(root, PAGE).replace(/\s+/g, '') === before.replace(/\s+/g, ''));
    eq('UI-WEB-211 and the second writes nothing', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    const order = project({ [PAGE]: page('<button\n    class="btn"\n    data-ds="DS-BUTTON@1"\n    title="tip"\n  >Add</button>') });
    eq('UI-WEB-216 UI-WEB-479 the order of the attributes is no part of the comparison: the copy converts (tests/lib/ui-web-embed-convert-attr-order-cases.cjs)', 0, (await conv(order)).code);
    const gap = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" class = "btn" title="tip">Add</button>') });
    eq('UI-WEB-216 whitespace inside an attribute (around the =) stays significant', 1, (await conv(gap)).code);
  }

  // ---- UI-WEB-214, 205, 208: a sample nested deeper than the walk follows is `sample unusable`, never a stack that runs out -------------------------------------------
  {
    // UI-WEB-205 UI-WEB-263: a missing sample is `sample unusable: <reason>` with the text that `refresh` prints for it
    {
      const gone = project({ [PAGE]: page(BTN.trim()) });
      const real = fs.readFileSync;
      const abs = path.join(gone, ...SAMPLE('btn').split('/'));
      // the palette refuses a pointer to a file that does not exist, so the sample vanishes only after the palette was read: its read fails with ENOENT
      fs.readFileSync = function (p, ...a) { if (typeof p === 'string' && path.resolve(p).startsWith(path.dirname(path.resolve(abs)))) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return real.call(this, p, ...a); };
      let gone1;
      try { gone1 = await conv(gone); } finally { fs.readFileSync = real; }
      eq('UI-WEB-205 UI-WEB-263 UI-WEB-264 a copy of an element whose sample file is missing is CONVERT-UNMATCHED with the reason sample unusable: sample missing', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-BUTTON sample unusable: sample missing: ${SAMPLE('btn')} does not exist`, `1 ${gone1.lines.filter((l) => l.includes(`${PAGE}:3`)).join('|')}`);
    }
    // UI-WEB-264: an element whose extends names no element and whose base is no state of it: convert is no crash either
    {
      const sampleOf = (n) => `<button data-ds="DS-BUTTON@1" class="btn btn-${n}" title="tip">Go</button>\n`;
      const files = {
        [`${DIR('btn')}/design/btn.json`]: { ...passport('DS-BUTTON', DIR('btn'), 'btn', ['default', 'hover', 'compact']), extends: 'DS-NOPE@1', base: 'zzz' },
        [SAMPLE('btn', 'compact')]: sampleOf('compact'),
        [SAMPLE('btn', 'hover')]: sampleOf('hover'),
        [SAMPLE('btn')]: sampleOf('default'),
      };
      const one = project({ ...files, [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-compact" title="tip">Go</button>') });
      eq('UI-WEB-264 a copy of one state of such an element converts', `0 CONVERT-COPY ${at(PAGE, 3)} DS-BUTTON compact|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(one)));
      const two = project({ ...files, [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-compact btn-hover" title="tip">Go</button>') });
      const o = await conv(two);
      check('UI-WEB-264 a copy that would need the base state of such an element is a finding, never a crash', o.code === 1 && o.lines.some((l) => l.startsWith(`CONVERT-UNMATCHED ${at(PAGE, 3)} DS-BUTTON `)), o.lines.join('|'));
    }
    // UI-WEB-266: the two causes that only convert finds, each with its own text
    {
      const odd = { odd: ['DS-ODD', ['default']] };
      const copy = '<div data-ds="DS-ODD@1" class="odd"><b>x</b></div>';
      const noEnd = project({ [SAMPLE('odd')]: '<div data-ds="DS-ODD@1" class="odd"><ul><li>x</ul></div>\n', [PAGE]: page(copy) }, odd);
      const o1 = await conv(noEnd);
      eq('UI-WEB-266 UI-WEB-205 a sample with an element no end tag closes, and no mark or instance, is sample unusable: sample unparsable, an element has no end tag', `1 ${o1.lines.filter((l) => l.includes(`${PAGE}:3`)).join('|')}`, `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-ODD sample unusable: sample unparsable: an element of the sample has no end tag`);
      const stray = project({ [SAMPLE('odd')]: '<div data-ds="DS-ODD@1" class="odd"><button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button></div>\n<ul><li>x</ul>\n', [PAGE]: page(copy) }, odd);
      const o2 = await conv(stray);
      eq('UI-WEB-266 UI-WEB-205 a sample file that convert reports as EMBED-UNPARSABLE is sample unusable: sample unparsable, naming the file', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-ODD sample unusable: sample unparsable: the file ${SAMPLE('odd')} cannot be parsed`, `1 ${o2.lines.filter((l) => l.includes(`${PAGE}:3`)).join('|')}`);
      // one reason per copy (UI-WEB-266): a file that convert reports as EMBED-UNPARSABLE gives its own text even when an instance in it fails too
      const both = project({ [SAMPLE('odd')]: '<div data-ds="DS-ODD@1" class="odd"><button data-ds="DS-BUTTON@1" class="btn" data-ds-state="nope">Go</button><button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button></div>\n<ul><li>x</ul>\n', [PAGE]: page(copy) }, odd);
      const o3 = await conv(both);
      eq('UI-WEB-266 a flagged sample file with a failing instance in it gives the text of the file, not the failure of the instance', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-ODD sample unusable: sample unparsable: the file ${SAMPLE('odd')} cannot be parsed`, `1 ${o3.lines.filter((l) => l.includes(`${PAGE}:3`)).join('|')}`);
      check('UI-WEB-266 and the file itself is the EMBED-UNPARSABLE line', o2.lines.includes(`EMBED-UNPARSABLE ${SAMPLE('odd')}`), o2.lines.join('|'));
    }
    const deep = (n, text) => '<div data-ds="DS-DEEP@1" class="deep">' + '<i>'.repeat(n) + text + '</i>'.repeat(n) + '</div>';
    const more = { deep: ['DS-DEEP', ['default']] };
    const at500 = project({ [SAMPLE('deep')]: `${deep(499, 'x')}\n`, [PAGE]: page(deep(499, 'y')) }, more);
    eq('UI-WEB-214 UI-WEB-208 a sample nested 500 levels deep is walked: the copy converts', 0, (await conv(at500)).code);
    for (const n of [500, 6000]) {
      const over = project({ [SAMPLE('deep')]: `${deep(n, 'x')}\n`, [PAGE]: page(deep(n, 'y')) }, more);
      const was = read(over, PAGE);
      const o = await conv(over);
      eq(`UI-WEB-214 UI-WEB-205 a sample nested ${n + 1} levels deep is a finding, exit 1, no crash`, `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-DEEP sample unusable: the elements of the sample nest more than 500 levels, past the bound of the walk|${SUMMARY(0, 0, 1, 0)}`, sum(o));
      eq(`UI-WEB-214 and the copy is as it was (${n + 1})`, was, read(over, PAGE));
    }
    // The bound is on the sample that is read as a source, not on the file that is converted: the walk follows the sample down only.
    const wrap = (n, inner) => '<div>'.repeat(n) + inner + '</div>'.repeat(n);
    const nested = project({ [PAGE]: `<main data-ds="DS-PAGE@1" class="page">${wrap(6001, btn('Add'))}</main>\n` });
    eq('UI-WEB-214 a file that nests 6001 levels around a copy is converted, no crash', `0 ${SUMMARY(1, 1, 0, 0)}`, sum(await conv(nested)).replace(/^0 CONVERT-COPY [^|]*\|CONVERT-MARK [^|]*\|/, '0 '));
    eq('UI-WEB-214 and the refresh and the check of it pass', '0 0', `${(await exec(nested, 'refresh')).code} ${(await exec(nested, 'check')).code}`);
    const inFill = project({ [PAGE]: `<main data-ds="DS-PAGE@1" class="page"><section data-ds="DS-ZONE@1" class="zone"><h2 class="zone__title">Zone</h2><div class="zone__body">${wrap(6001, '<p>x</p>')}</div></section></main>\n` });
    const fr = await conv(inFill);
    eq('UI-WEB-214 a copy whose content nests 6001 levels is a fill of the slot: converted, no crash', `0 ${SUMMARY(1, 1, 0, 0)}`, sum(fr).replace(/^0 CONVERT-COPY [^|]*\|CONVERT-MARK [^|]*\|/, '0 '));
  }

  // The scale case (many copies on one page) lives in tests/lib/ui-web-embed-convert-scale-cases.cjs: it judges the work, not a wall clock.

  // ---- UI-WEB-209: the nesting cap, the size bound and a cycle -----------------------------------------------------------------------------------------
  {
    const nest = (n) => '<div data-ds="DS-NEST@1" class="nest">'.repeat(n) + '</div>'.repeat(n);
    const more = { nest: ['DS-NEST', ['default']] };
    const sample = '<div data-ds="DS-NEST@1" class="nest" data-ds-slot="body"></div>\n';
    const ok = project({ [SAMPLE('nest')]: sample, [PAGE]: page(nest(32)) }, more);
    eq('UI-WEB-209 32 levels of nesting are converted', `0 ${SUMMARY(0, 32, 0, 0)}`, sum(await conv(ok)).replace(/^0 (?:CONVERT-COPY[^|]*\|)+/, '0 '));
    const deep = project({ [SAMPLE('nest')]: sample, [PAGE]: page(nest(33)) }, more);
    const dr = await conv(deep);
    eq('UI-WEB-209 the 33rd level is CONVERT-UNMATCHED too deep, naming the line of its start tag, and the 32 above it are converted', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-NEST too deep|${SUMMARY(0, 32, 1, 0)}`, `${dr.code} ${dr.lines.filter((l) => !l.startsWith('CONVERT-COPY')).join('|')}`);
    eq('UI-WEB-209 32 CONVERT-COPY lines', 32, dr.lines.filter((l) => l.startsWith('CONVERT-COPY')).length);

    const LIMIT = 1048576;
    const marks = ' data-ds-state="default" data-ds-text="label"';
    const badge = '<span data-ds="DS-BADGE@1" class="badge" data-ds-text="label">B</span>\n';
    const sized = (chars) => {
      const head = '<span data-ds="DS-BADGE@1" class="badge">';
      const body = 'x'.repeat(chars - marks.length - head.length - '</span>'.length);
      return project({ [SAMPLE('badge')]: badge, [PAGE]: page(`${head}${body}</span>`) });
    };
    const exact = sized(LIMIT);
    eq('UI-WEB-209 the text written for an instance of exactly 1048576 characters is converted', 'CONVERT-COPY', (await conv(exact)).lines[0].split(' ')[0]);
    const over = sized(LIMIT + 1);
    const before = read(over, PAGE);
    eq('UI-WEB-209 one character more is too large, the copy left as it is', `1 CONVERT-UNMATCHED ${at(PAGE, 3)} DS-BADGE too large|${SUMMARY(0, 0, 1, 0)}`, sum(await conv(over)));
    eq('UI-WEB-209 and not written', before, read(over, PAGE));

    // A cycle has no conversion, and takes priority over the size.
    const self = project({ [SAMPLE('self')]: '<div data-ds="DS-SELF@1" class="self"><i data-ds="DS-SELF@1" class="self"></i></div>\n', [PAGE]: page('<div data-ds="DS-SELF@1" class="self"><i data-ds="DS-SELF@1" class="self"></i></div>') }, { self: ['DS-SELF', ['default']] });
    const sr = await conv(self);
    check('UI-WEB-209 a sample that embeds its own element is a cycle: each copy whose expansion reaches it is CONVERT-UNMATCHED cycle', sr.code === 1 && sr.lines.includes(`CONVERT-UNMATCHED ${at(PAGE, 3)} DS-SELF cycle`) && sr.lines.includes(`CONVERT-UNMATCHED ${at(SAMPLE('self'), 1)} DS-SELF cycle`), sr.lines.join('|'));
    const pair = project({
      [SAMPLE('aaa')]: '<div data-ds="DS-AAA@1"><i data-ds="DS-BBB@1"></i></div>\n', [SAMPLE('bbb')]: '<div data-ds="DS-BBB@1"><i data-ds="DS-AAA@1"></i></div>\n',
      [PAGE]: page('<div data-ds="DS-AAA@1"><i data-ds="DS-BBB@1"></i></div>'),
    }, { aaa: ['DS-AAA', ['default']], bbb: ['DS-BBB', ['default']] });
    check('UI-WEB-209 a cycle through the samples of other elements is reported at the copies whose expansion reaches it', (await conv(pair)).lines.includes(`CONVERT-UNMATCHED ${at(PAGE, 3)} DS-AAA cycle`));
  }

  // ---- UI-WEB-182, 205: a file that cannot be read; UI-WEB-192, 154: usage errors -----------------------------------------------------------------------
  {
    const open = project({ [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <p>open\n  ' + btn('Add') + '\n</main>\n' });
    const was = read(open, PAGE);
    const r = await conv(open);
    eq('UI-WEB-205 a file with a copy and an element no end tag closes is EMBED-UNPARSABLE, left whole and counted as unmatched', `1 EMBED-UNPARSABLE ${PAGE}|${SUMMARY(0, 0, 1, 0)}`, sum(r));
    eq('UI-WEB-205 the file is as it was', was, read(open, PAGE));
    const root = project({ [PAGE]: page(btn('Add')) });
    for (const [args, label] of [[['convert', '--only', 'DS-BUTTON'], '--only'], [['convert', '--elements', 'x'], '--elements'], [['convert', '--release'], '--release'], [['convert', '--bogus'], 'unknown option'], [['refresh', '--dry-run'], 'refresh --dry-run'], [['check', '--dry-run'], 'check --dry-run']]) {
      const cli = run(SCRIPT, [...args, '--root', root]);
      eq(`UI-WEB-192 UI-WEB-154 ${label} is a usage error: exit 2 and nothing written`, '2 true', `${cli.status} ${read(root, PAGE) === page(btn('Add')) && cli.stdout === ''}`);
    }
    const cli = run(SCRIPT, ['convert', '--root', root]);
    eq('UI-WEB-208 the command line exits 0 on a clean run and prints the lines and the summary', `0 ${SUMMARY(1, 1, 0, 0)}`, `${cli.status} ${cli.stdout.trim().split('\n').pop()}`);
    const baseline = project({ [PAGE]: page(btn('Add')) });
    const bp = JSON.parse(read(baseline, `${DIR('btn')}/design/btn.json`));
    bp.states[0].sample = `${DIR('btn')}/design/baselines/default.html`;
    put(baseline, `${DIR('btn')}/design/btn.json`, bp);
    put(baseline, `${DIR('btn')}/design/baselines/default.html`, BTN);
    const baseBefore = read(baseline, PAGE);
    const bc = run(SCRIPT, ['convert', '--root', baseline]);
    eq('UI-WEB-192 a sample pointer inside a baselines folder is a usage error, decided before anything is written', '2 true', `${bc.status} ${read(baseline, PAGE) === baseBefore}`);
    const noCfg = project({ [PAGE]: page(btn('Add')) });
    put(noCfg, '.claude/ui-web.json', '{ not json');
    const ncr = run(SCRIPT, ['convert', '--root', noCfg]);
    eq('UI-WEB-192 an unreadable config is exit 2 and nothing is written', '2 true', `${ncr.status} ${read(noCfg, PAGE) === page(btn('Add'))}`);
    check('UI-WEB-192 the command reads samples and the palette only: its module names no Storybook, no browser', !/storybook|puppeteer|playwright/i.test(readText(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed-convert.cjs')).replace(/\/\/.*$/gm, '')));
  }

  // ---- UI-WEB-193, 197: the parent of a copy nested in a copy is the copy's element ------------------------------------------------------------------
  {
    // A class owned by the zone (a layout class on its own nodes) given to a button in its body is a parent class there.
    const copy = `<section data-ds="DS-ZONE@1" class="zone">\n    <h2 class="zone__title">Zone</h2>\n    <div class="zone__body">${btn('Add', ' zone__title')}</div>\n  </section>`;
    const root = project({ [PAGE]: page(copy) });
    const r = await conv(root);
    check('UI-WEB-195 the parent of a copy nested in a copy is that copy\'s element: a class the zone owns passes as a parent class', r.lines.includes(`CONVERT-COPY ${at(PAGE, 5)} DS-BUTTON default`) && read(root, PAGE).includes('data-ds-class="zone__title"'), r.lines.join('|'));
  }

  // ---- UI-DSG-64 to UI-DSG-69: the text the layer gives the Designer ------------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    check('UI-DSG-64 the text says to run `ui-web-embed.cjs convert` once, on samples that hold copies written without instance marks, and that an instance, an extension and a sample authored with instances need nothing', section.includes('ui-web-embed.cjs convert') && /once/.test(section) && /without (instance )?marks/.test(section) && /data-ds-change/.test(section));
    check('UI-DSG-65 the text gives the order: dry run, run, handle the findings, refresh, commit; the first refresh may rewrite whitespace only, and no screenshot is retaken because convert writes only marks and, for a copy of several states, the same classes in another order or spacing (UI-WEB-203)', /convert --dry-run/.test(section) && /findings/.test(section) && /whitespace only/.test(section) && /retake/.test(section) && /writes only marks and, for a copy of several states, the same classes in another order or with other spacing/.test(section));
    check('UI-DSG-66 the text says the tool infers the text and slot marks in the sample of the element and the Designer does not write them for it, naming CONVERT-MARK and the inert mark', /infers/.test(section) && /CONVERT-MARK/.test(section) && /inert/.test(section));
    check('UI-DSG-67 the text says how CONVERT-UNMATCHED and CONVERT-AMBIGUOUS are cleared by hand, a root class by moving a layout class to data-ds-class', /CONVERT-UNMATCHED/.test(section) && /CONVERT-AMBIGUOUS/.test(section) && /root class/.test(section));
    check('UI-DSG-68 the text says a second run changes nothing and prints the same findings, and that refresh, not convert, brings the whitespace to the sample', /second run of `convert`|run `convert` again|second run/.test(section) && /same findings/.test(section));
    check('UI-DSG-69 the text says the nesting cap of 32 and the size bound of 1048576 apply, reported as too deep and too large, a cycle as cycle', /too deep/.test(section) && /too large/.test(section) && /cycle/.test(section) && /1048576/.test(section));
  }

  finish('ui-web-embed convert (the copies without instance marks become instances: inferred text and slot marks, matching modulo insignificant whitespace, parent classes, nested copies inner first, every finding, dry run, idempotence, the refresh after it, the bounds and cycles, usage errors, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
