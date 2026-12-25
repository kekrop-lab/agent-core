// tests/lib/ui-web-embed-convert-invariant-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the invariant of `convert` (facts UI-WEB-585 to
// UI-WEB-590, UI-DSG-140, and UI-WEB-202, UI-WEB-208, UI-WEB-365, UI-WEB-368): after it, `check --release` reports no failing finding it did not report before, a
// mark takes one name across the states of its element, a mark that `check` would refuse is withheld with a notice while the rest is written, and a
// failed comparison of a slot's content leaves no write behind. Each case starts from a tree that `check` judges first. The fixture is a project of
// neutral elements; the command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');

const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
const onPage = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;

// `elements` maps a name to {id, states: {state: text}, base?}; the page is one of them unless it is given.
function project(elements, files = {}) {
  const root = tmp('ui-web-embed-convert-invariant');
  const all = Object.assign({ page: { id: 'DS-PAGE', states: { default: PAGE_SAMPLE } } }, elements);
  for (const [name, el] of Object.entries(all)) {
    const passport = { level: 'base', id: el.id, version: 1, sizes: [], variants: [], states: Object.keys(el.states).map((s) => ({ name: s, sample: SAMPLE(name, s) })), events: [], textSlots: [], styles: [`${DIR(name)}/design/${name}.css`] };
    if (el.base !== undefined) passport.base = el.base;
    put(root, `${DIR(name)}/design/${name}.json`, passport);
    put(root, `${DIR(name)}/design/${name}.css`, `.${name} { }\n`);
    for (const [state, text] of Object.entries(el.states)) put(root, SAMPLE(name, state), text);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, ...args) {
  const r = await embed.run(embed.parseArgs([command, '--root', root, ...args]));
  return { code: r.code, lines: r.lines };
}
const CLEAN = (r) => r.code === 0;
const findings = (r) => r.lines.filter((l) => l.startsWith('EMBED-'));
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const lines = (r, head) => r.lines.filter((l) => l.startsWith(`${head} `));

(async () => {
  // ---- UI-WEB-588 UI-WEB-585 UI-WEB-202: a new slot takes a name no state sample of the element holds --------------------------------------------------
  {
    // The base sample marks `slot-1` on the head by hand; the state `b` gets an inferred slot on the body; a page holds an instance of `b` and `c`.
    const box = (cls, body, head = ' data-ds-slot="slot-1"') => `<div data-ds="DS-BOX@1" class="${cls}"><h2 class="box__h"${head}>H</h2><div class="box__body">${body}</div></div>`;
    const states = { default: `${box('box', 'Body')}\n`, b: `${box('box box--b', 'Body', '')}\n`, c: `${box('box box--c', 'Body', '')}\n` };
    const both = '<div data-ds="DS-BOX@1" class="box box--b box--c" data-ds-state="b c"><h2 class="box__h">H</h2><div class="box__body">Body</div></div>';
    const root = project({ box: { id: 'DS-BOX', base: 'default', states } }, { [PAGE]: onPage(both, box('box box--b', '<b>new</b>', '')) });
    check('UI-WEB-585 the tree is clean before', CLEAN(await exec(root, 'check', '--release')));
    const r = await exec(root, 'convert');
    eq('UI-WEB-588 UI-WEB-202 the slot of the state is named after the one of the base: no name of the element is on two nodes', `CONVERT-MARK ${SAMPLE('box', 'b')}:1 DS-BOX b slot slot-2`, lines(r, 'CONVERT-MARK').join('|'));
    eq('UI-WEB-585 UI-WEB-588 check --release after it reports nothing, the instance of the two states included', '', findings(await exec(root, 'check', '--release')).join('|'));
  }

  // ---- UI-WEB-588: a place that another state marks takes that name ------------------------------------------------------------------------------------
  {
    const tag = (cls, text, mark = '') => `<p data-ds="DS-TAG@1" class="${cls}"><i class="tag__i"${mark}>${text}</i></p>`;
    const states = { default: `${tag('tag', 'A', ' data-ds-text="text-7"')}\n`, b: `${tag('tag tag--b', 'A')}\n` };
    const root = project({ tag: { id: 'DS-TAG', states } }, { [PAGE]: onPage(tag('tag tag--b', 'Z')) });
    check('UI-WEB-585 the tree is clean before', CLEAN(await exec(root, 'check', '--release')));
    const r = await exec(root, 'convert');
    eq('UI-WEB-588 the place the default sample marks already takes its name in the other state', `CONVERT-MARK ${SAMPLE('tag', 'b')}:1 DS-TAG b text text-7`, lines(r, 'CONVERT-MARK').join('|'));
    eq('UI-WEB-588 the copy is converted and check is clean', '1|', `${lines(r, 'CONVERT-COPY').length}|${findings(await exec(root, 'check', '--release')).join('|')}`);
  }

  // ---- UI-WEB-588 UI-WEB-202: the names and the places of EVERY state sample count, of one that is no source too ---------------------------------------
  {
    const box = (cls, body, head = '') => `<div data-ds="DS-BOX@1" class="${cls}"><h2 class="box__h"${head}>H</h2><div class="box__body">${body}</div></div>`;
    const pill = '<span data-ds="DS-PILL@1" class="pill">P</span>';
    // A copy that cannot be converted makes the sample of `b` no source.
    const stuck = '<span data-ds="DS-PILL@1" class="pill pill--zz">P</span>';
    const build = (b) => project({
      box: { id: 'DS-BOX', base: 'default', states: { default: `${box('box', 'Body')}\n`, b, c: `${box('box box--c', 'Body')}\n` } },
      pill: { id: 'DS-PILL', states: { default: `${pill}\n` } },
    }, { [PAGE]: onPage(box('box box--c', '<b>new</b>')) });
    const scopes = [['with no path', () => []], ['with paths', (root) => [path.join(root, ...DIR('page').split('/')), path.join(root, ...SAMPLE('box', 'c').split('/'))]]];
    for (const [what, args] of scopes) {
      const root = build(`${box('box box--b', stuck, ' data-ds-slot="slot-1"')}\n`);
      const r = await exec(root, 'convert', ...args(root));
      eq(`UI-WEB-588 ${what}: a new name is not one that the sample of another state holds, though that sample is no source`, `CONVERT-MARK ${SAMPLE('box', 'c')}:1 DS-BOX c slot slot-2`, lines(r, 'CONVERT-MARK').join('|'));
      // The author mends the sample of `b`; an instance of both states is then read.
      put(root, SAMPLE('box', 'b'), `${box('box box--b', 'Body', ' data-ds-slot="slot-1"')}\n`);
      put(root, PAGE, onPage(box('box box--b box--c', 'Body').replace('box--c"', 'box--c" data-ds-state="b c"')));
      eq(`UI-WEB-588 UI-WEB-585 ${what}: the two states compose once the sample is mended`, '', findings(await exec(root, 'check', '--release')).join('|'));

      // The same place, marked in the sample that is no source: its name passes on.
      const same = build(`${box('box box--b', 'Body').replace('<div class="box__body">', '<div class="box__body" data-ds-slot="slot-4">').replace('</h2>', `</h2>${stuck}`)}\n`);
      const marked = build(`${box('box box--b', 'Body', ' data-ds-text="head"').replace('<div class="box__body">Body', `<div class="box__body" data-ds-slot="slot-4">${stuck}`)}\n`);
      const m = await exec(marked, 'convert', ...args(marked));
      eq(`UI-WEB-588 ${what}: the place marked in a sample that is no source passes its name on`, `CONVERT-MARK ${SAMPLE('box', 'c')}:1 DS-BOX c slot slot-4`, lines(m, 'CONVERT-MARK').join('|'));
      eq(`UI-WEB-588 ${what}: the place is the same node in a sample that holds a node more`, `CONVERT-MARK ${SAMPLE('box', 'c')}:1 DS-BOX c slot slot-4`, lines(await exec(same, 'convert', ...args(same)), 'CONVERT-MARK').join('|'));
    }
    // A sample that cannot be parsed holds nothing and stops nothing.
    const broken = build(`<!-- ${box('box box--b', 'Body', ' data-ds-slot="slot-1"')}\n`);
    const r = await exec(broken, 'convert');
    eq('UI-WEB-588 a sample that cannot be parsed holds no name, and the mark and the copy are written all the same', `CONVERT-MARK ${SAMPLE('box', 'c')}:1 DS-BOX c slot slot-1|1`, `${lines(r, 'CONVERT-MARK').join('|')}|${lines(r, 'CONVERT-COPY').length}`);
  }

  // ---- UI-WEB-585: a failed comparison of a slot's content leaves no write of a closed node behind -----------------------------------------------------
  {
    const BOX = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="body">Empty</div></div>\n';
    const closed = '<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label">Box</span><div class="box__body" data-ds-slot="body" data-ds-closed-slot="body">A</div></div>';
    const bare = '<div data-ds="DS-BOX@1" class="box"><span class="box__label">Box</span><div class="box__body">A</div></div>';
    const frame = (inner) => `<article data-ds="DS-FRAME@1" class="frame"><div class="frame__body" data-ds-slot="content">${inner}</div></article>`;
    const root = project({
      box: { id: 'DS-BOX', states: { default: BOX } },
      frame: { id: 'DS-FRAME', states: { default: `${frame(`${closed}<p class="frame__note">Note</p>`)}\n` } },
    }, { [PAGE]: onPage(frame(`${bare}<p class="frame__note">Other</p>`)) });
    check('UI-WEB-585 the tree is clean before', CLEAN(await exec(root, 'check', '--release')));
    const r = await exec(root, 'convert');
    eq('UI-WEB-585 UI-WEB-365 the frame, whose content differs from the default, is filled, and the box inside it converts too', 2, lines(r, 'CONVERT-COPY').length);
    eq('UI-WEB-585 no closed-slot record is left outside a passed-through place', '', findings(await exec(root, 'check', '--release')).join('|'));
  }

  // ---- UI-WEB-586 UI-WEB-587 UI-WEB-368: of marks refused only together the later one is withheld ------------------------------------------------------
  {
    // `b` infers a text mark and `c` a slot on the same node: each alone is fine, the composition of the two states, which the page holds, is not.
    const box = (cls, body) => `<div data-ds="DS-BOX@1" class="${cls}"><h2 class="box__h">H</h2><div class="box__body">${body}</div></div>`;
    const states = { default: `${box('box', 'Body')}\n`, b: `${box('box box--b', 'Body')}\n`, c: `${box('box box--c', 'Body')}\n` };
    const both = box('box box--b box--c', 'Body').replace('box--c"', 'box--c" data-ds-state="b c"');
    const pill = '<span data-ds="DS-PILL@1" class="pill">P</span>';
    const elements = { box: { id: 'DS-BOX', base: 'default', states }, pill: { id: 'DS-PILL', states: { default: `${pill}\n` } } };
    const build = () => project(elements, { [PAGE]: onPage(both, box('box box--b', 'new'), box('box box--c', '<b>x</b>'), pill) });
    const reason = 'check: EMBED-SOURCE-UNPARSABLE line 3 DS-BOX';
    const expected = [
      `CONVERT-MARK ${SAMPLE('box', 'b')}:1 DS-BOX b text text-1`,
      `CONVERT-MARK-WITHHELD ${SAMPLE('box', 'c')}:1 DS-BOX c slot slot-1 ${reason}`,
    ];
    const root = build();
    const files = () => [read(root, PAGE), read(root, SAMPLE('box', 'b')), read(root, SAMPLE('box', 'c'))].join();
    const before = files();
    check('UI-WEB-585 the tree is clean before', CLEAN(await exec(root, 'check', '--release')));
    const dry = await exec(root, 'convert', '--dry-run');
    eq('UI-WEB-586 UI-WEB-587 a dry run names the withheld mark, which holds no name and marks nothing', expected.join('|'), dry.lines.filter((l) => l.startsWith('CONVERT-MARK')).join('|'));
    eq('UI-WEB-587 UI-WEB-368 the copy that needs it stays a copy with the reason of check, the other one and the other element convert', `CONVERT-UNMATCHED ${PAGE}:5 DS-BOX ${reason}|2`, `${lines(dry, 'CONVERT-UNMATCHED').join('|')}|${lines(dry, 'CONVERT-COPY').length}`);
    check('UI-WEB-587 the notice is counted nowhere: one element marked, two copies converted, one unmatched', dry.lines.includes('ui-web-embed: convert --dry-run 1 elements marked, 2 copies converted, 1 unmatched, 0 ambiguous'), sum(dry));
    eq('UI-WEB-586 the dry run writes nothing', before, files());
    const real = await exec(root, 'convert');
    eq('UI-WEB-586 the real run prints the lines of the dry run', dry.lines.map((l) => l.replace('convert --dry-run', 'convert')).join('|'), real.lines.join('|'));
    eq('UI-WEB-586 only the accepted mark is written', states.c, read(root, SAMPLE('box', 'c')));
    eq('UI-WEB-585 check --release reports nothing after it', '', findings(await exec(root, 'check', '--release')).join('|'));
    const after = files();
    const again = await exec(root, 'convert');
    eq('UI-WEB-586 a second run changes nothing and withholds the same mark', `${after}|${expected[1]}`, `${files()}|${lines(again, 'CONVERT-MARK-WITHHELD').join('|')}`);

    const scoped = build();
    const s = await exec(scoped, 'convert', path.join(scoped, ...DIR('page').split('/')), path.join(scoped, ...DIR('box').split('/')));
    eq('UI-WEB-585 a run with paths withholds the same mark', expected[1], lines(s, 'CONVERT-MARK-WITHHELD').join('|'));
    eq('UI-WEB-585 and check --release reports nothing after it', '', findings(await exec(scoped, 'check', '--release')).join('|'));
  }

  // ---- UI-WEB-586 UI-WEB-587: a mark whose adopted name the sample holds elsewhere, read by an instance in another sample ------------------------------
  {
    // The default sample marks `text-1` on the first node; `b` holds that name by hand on the second, so the name adopted on the first would be on two.
    const card = (cls, one, two, m1 = '', m2 = '') => `<p data-ds="DS-CARD@1" class="${cls}"><i class="card__i"${m1}>${one}</i><u class="card__u"${m2}>${two}</u></p>`;
    const states = { default: `${card('card', 'A', 'B', ' data-ds-text="text-1"')}\n`, b: `${card('card card--b', 'A', 'B', '', ' data-ds-text="text-1"')}\n` };
    const inst = '<p data-ds="DS-CARD@1" class="card card--b" data-ds-state="b"><i class="card__i">A</i><u class="card__u">B</u></p>';
    const root = project({ card: { id: 'DS-CARD', states } }, { [PAGE]: onPage(inst, card('card card--b', 'Z', 'B')) });
    check('UI-WEB-585 the tree is clean before', CLEAN(await exec(root, 'check', '--release')));
    const r = await exec(root, 'convert');
    eq('UI-WEB-586 UI-WEB-587 the mark that would break the sample the instance reads is withheld', `CONVERT-MARK-WITHHELD ${SAMPLE('card', 'b')}:1 DS-CARD b text text-1 check: EMBED-SOURCE-UNPARSABLE line 3 DS-CARD`, lines(r, 'CONVERT-MARK-WITHHELD').join('|'));
    eq('UI-WEB-586 the sample is as it was and check is clean', `${states.b}|`, `${read(root, SAMPLE('card', 'b'))}|${findings(await exec(root, 'check', '--release')).join('|')}`);
  }

  // ---- UI-WEB-585: a finding that was there before the run stops nothing -------------------------------------------------------------------------------
  {
    const pill = '<span data-ds="DS-PILL@1" class="pill">P</span>';
    const stale = '<span data-ds="DS-PILL@1" class="pill" data-ds-state="default">Q</span>';
    const root = project({ pill: { id: 'DS-PILL', states: { default: `${pill}\n` } } }, { [PAGE]: onPage(stale, pill) });
    const before = findings(await exec(root, 'check', '--release'));
    eq('UI-WEB-585 the tree has one finding before', 1, before.length);
    const r = await exec(root, 'convert');
    eq('UI-WEB-585 the unrelated copy converts, and no mark is withheld', '1|0', `${lines(r, 'CONVERT-COPY').length}|${lines(r, 'CONVERT-MARK-WITHHELD').length}`);
  }

  // ---- UI-WEB-587: a copy that needed a withheld mark is told the reason of that mark, not of another element's -------------------------------------
  {
    // Two elements each lose the slot of `c`. The zone copy holds a copy of the second one and stands in a sample that an instance reads, so it
    // converts only with that one: its reason is of the second element, though the finding of the first is first in byte order.
    const clash = (id, name) => {
      const one = (cls, body) => `<div data-ds="${id}@1" class="${cls}"><h2 class="${name}__h">H</h2><div class="${name}__body">${body}</div></div>`;
      const states = { default: `${one(name, 'Body')}\n`, b: `${one(`${name} ${name}--b`, 'Body')}\n`, c: `${one(`${name} ${name}--c`, 'Body')}\n` };
      return {
        el: { id, base: 'default', states }, b: one(`${name} ${name}--b`, 'new'), c: one(`${name} ${name}--c`, '<b>x</b>'),
        both: one(`${name} ${name}--b ${name}--c`, 'Body').replace(`${name}--c"`, `${name}--c" data-ds-state="b c"`),
      };
    };
    const alpha = clash('DS-ALPHA', 'alpha');
    const crate = clash('DS-CRATE', 'crate');
    const zone = (inner, mark = '') => `<section data-ds="DS-ZONE@1" class="zone"><div class="zone__body"${mark}>${inner}</div></section>`;
    const reader = '<p data-ds="DS-RUN@1" class="run"><main data-ds="DS-PAGE@1" class="page" data-ds-state="default"><div class="page__row">row</div></main></p>\n';
    const root = project({
      alpha: alpha.el, crate: crate.el,
      zone: { id: 'DS-ZONE', states: { default: `${zone('e', ' data-ds-slot="body"')}\n` } },
      run: { id: 'DS-RUN', states: { default: reader } },
    }, { [PAGE]: onPage(alpha.both, crate.both, alpha.b, alpha.c, crate.b, zone(crate.c)) });
    const r = await exec(root, 'convert');
    eq('UI-WEB-587 two marks are withheld, one for each element', 2, lines(r, 'CONVERT-MARK-WITHHELD').length);
    eq('UI-WEB-587 the zone copy, which needed the mark of the element nested in it, is told the reason of that mark', `CONVERT-UNMATCHED ${PAGE}:8 DS-ZONE check: EMBED-SOURCE-UNPARSABLE line 4 DS-CRATE`, lines(r, 'CONVERT-UNMATCHED').find((l) => l.includes('DS-ZONE')));
  }

  // ---- UI-WEB-368: the line of a `check:` reason is the line in the file as it is ----------------------------------------------------------------------
  {
    // The sample of the zone writes its records on lines of their own, so an instance written for a copy is longer than the copy.
    const zone = '<section data-ds="DS-ZONE@1" class="zone">\n  <h2 class="zone__title"\n      data-ds-text="title">Zone</h2>\n  <div class="zone__body" data-ds-slot="body">e</div>\n</section>\n';
    const button = '<button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n';
    const bad = '<button data-ds="DS-BUTTON@1" class="btn" title="other" data-ds-state="default">Go</button>';
    const copy = `<section data-ds="DS-ZONE@1" class="zone">\n  <h2 class="zone__title">Hello</h2>\n  <div class="zone__body">${bad}</div>\n</section>`;
    const root = project({ zone: { id: 'DS-ZONE', states: { default: zone } }, button: { id: 'DS-BUTTON', states: { default: button } } }, { [PAGE]: onPage(copy) });
    const r = await exec(root, 'convert');
    eq('UI-WEB-368 the nested instance is named at its line in the file, not in the instance the run would write', `CONVERT-UNMATCHED ${PAGE}:3 DS-ZONE check: EMBED-DRIFT line 5 DS-BUTTON`, lines(r, 'CONVERT-UNMATCHED').join('|'));

    // The same for the finding of a withheld mark, below a copy that the run makes longer.
    const box = (cls, body, head = '') => `<div data-ds="DS-BOX@1" class="${cls}"><h2 class="box__h"${head}>H</h2><div class="box__body">${body}</div></div>`;
    const wrapped = '\n  data-ds-text="head"';
    const states = { default: `${box('box', 'Body', wrapped)}\n`, b: `${box('box box--b', 'Body', wrapped)}\n`, c: `${box('box box--c', 'Body', wrapped)}\n` };
    const both = box('box box--b box--c', 'Body').replace('box--c"', 'box--c" data-ds-state="b c"');
    const first = box('box', 'Body').replace('>H<', '>Other<');
    const long = project({ box: { id: 'DS-BOX', base: 'default', states } }, { [PAGE]: onPage(first, both, box('box box--b', 'new'), box('box box--c', '<b>x</b>')) });
    const w = await exec(long, 'convert');
    eq('UI-WEB-368 UI-WEB-587 the finding of a withheld mark names the line of the file as it is', 'check: EMBED-SOURCE-UNPARSABLE line 4 DS-BOX', lines(w, 'CONVERT-MARK-WITHHELD').map((l) => l.slice(l.indexOf('check: '))).join('|'));
    check('UI-WEB-368 the run did make the file longer above that line', read(long, PAGE).split('\n').findIndex((l) => l.includes('data-ds-state="b c"')) > 3, read(long, PAGE));
  }

  // ---- UI-WEB-589: an instance that was there before drifts, and `refresh` clears it ------------------------------------------------------------------
  {
    // The tip in the closed fill of the panel is converted in the sample of the panel; the instance on the page holds the earlier content.
    const tip = '<a data-ds="DS-TIP@1" class="tip" data-ds-attr="data-x" data-x="none">Tip</a>\n';
    const bare = '<a data-ds="DS-TIP@1" class="tip" data-x="d">Tip</a>';
    const inner = `<div data-ds="DS-CASE@1" class="case" data-ds-state="default"><div class="case__body" data-ds-slot="body" data-ds-closed-slot="body">${bare}</div></div>`;
    const panel = `<section data-ds="DS-PANEL@1" class="panel">\n  ${inner}\n</section>\n`;
    const inst = panel.replace('class="panel"', 'class="panel" data-ds-state="default"').trim();
    const root = project({
      tip: { id: 'DS-TIP', states: { default: tip } },
      case: { id: 'DS-CASE', states: { default: '<div data-ds="DS-CASE@1" class="case"><div class="case__body" data-ds-slot="body">Empty</div></div>\n' } },
      panel: { id: 'DS-PANEL', states: { default: panel } },
    }, { [PAGE]: onPage(inst) });
    // Until the copy is converted the sample is no source, so the check cannot compare the instance with it.
    eq('UI-WEB-589 before the run the instance cannot be compared: its sample holds a copy', 'EMBED-SOURCE-UNPARSABLE', findings(await exec(root, 'check', '--release')).map((l) => l.split(' ')[0]).join('|'));
    const r = await exec(root, 'convert');
    eq('UI-WEB-589 UI-WEB-585 the copy in the sample converts, the instance that was there stopping nothing', '1|0', `${lines(r, 'CONVERT-COPY').length}|${lines(r, 'CONVERT-UNMATCHED').length}`);
    eq('UI-WEB-589 that instance is drift from then on', `EMBED-DRIFT ${PAGE}:3 DS-PANEL default`, findings(await exec(root, 'check', '--release')).join('|'));
    await exec(root, 'refresh');
    await exec(root, 'refresh');
    const now = await exec(root, 'check', '--release');
    check('UI-WEB-589 and the first refresh writes the content of the sample into it, which clears the drift', CLEAN(now) && read(root, PAGE).includes('<a data-ds="DS-TIP@1" class="tip" data-ds-state="default"'), `${sum(now)} ${read(root, PAGE)}`);
  }

  // ---- UI-WEB-590 UI-WEB-208: a new finding that no mark and no copy explains stops the run with nothing written --------------------------------------
  {
    const pill = '<span data-ds="DS-PILL@1" class="pill">P</span>';
    const root = project({ pill: { id: 'DS-PILL', states: { default: `${pill}\n` } } }, { [PAGE]: onPage(pill) });
    const before = read(root, PAGE);
    // No tree is known to reach this, so the judgement is replaced: it reports a finding on every tree the run would write.
    const preload = path.join(root, 'untraceable.cjs');
    const converter = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed-convert.cjs');
    fs.writeFileSync(preload, `const m = require(${JSON.stringify(converter)}); const real = m.convert;\nm.convert = (env) => real({ ...env, checkTree: (texts) => (texts.size === 0 ? [] : ['EMBED-DRIFT-X nowhere:1 DS-PILL']) });\n`);
    for (const flags of [[], ['--dry-run']]) {
      const what = flags.length > 0 ? 'a dry run' : 'a run';
      const out = spawnSync(process.execPath, ['-r', preload, path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'), 'convert', ...flags, '--root', root], { encoding: 'utf8' });
      eq(`UI-WEB-590 UI-WEB-208 ${what} exits 2 and prints none of its lines and no summary line`, '2|', `${out.status}|${out.stdout}`);
      eq(`UI-WEB-590 ${what} gives one message on standard error, no stack trace`, '1|false', `${out.stderr.trim().split('\n').length}|${/\n\s+at /.test(out.stderr)}`);
      check(`UI-WEB-590 the message of ${what} says that nothing is written and names the finding`, out.stderr.includes('nothing is written') && out.stderr.includes('EMBED-DRIFT-X nowhere:1 DS-PILL'), out.stderr);
      eq(`UI-WEB-590 ${what} writes no file`, before, read(root, PAGE));
    }
  }

  // ---- UI-DSG-140: the text the layer gives the Designer ------------------------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    check('UI-DSG-140 the Designer is told that convert adds no failing finding, names withheld marks and leaves the rest', ['CONVERT-MARK-WITHHELD', 'CONVERT-UNMATCHED', 'whitespace', 'takes that name'].every((x) => style.includes(x)));
  }

  finish('ui-web-embed convert invariant');
})();
