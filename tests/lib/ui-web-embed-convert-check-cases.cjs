// tests/lib/ui-web-embed-convert-check-cases.cjs — the cases of tests/ui-web-embed.test.sh for the acceptance `convert` asks of an instance before
// it writes it (facts UI-WEB-365 to UI-WEB-368, with UI-WEB-205, UI-WEB-208, UI-WEB-211, UI-WEB-236): a copy becomes an instance only when `check`
// would accept that instance (no EMBED-* finding for it or the instances nested in it, its expansion equal to the copy but for the
// insignificant whitespace of UI-WEB-210 and UI-WEB-216); otherwise it stays a copy and is `CONVERT-UNMATCHED <file>:<line> <ID> check: <code>
// line <n> <ID>`, counted as unmatched and never as converted, in a dry run too. The command runs in process on a fixture project of neutral
// elements; no Storybook, no browser. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');
const SUMMARY = (e, c, u, a, dry = false) => `ui-web-embed: convert${dry ? ' --dry-run' : ''} ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (n) => `${PAGE}:${n}`;

// A button, a zone with a title and a body (the body becomes a slot once a copy fills it), a note whose two states set one attribute
// differently, and a page. No sample carries a mark of its own, but the note's: a state conflict is cleared only by an override.
const BTN = '<button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n';
const ZONE = '<section data-ds="DS-ZONE@1" class="zone">\n  <h2 class="zone__title">Zone</h2>\n  <div class="zone__body"><p class="zone__empty">Empty</p></div>\n</section>\n';
const MARKED_ZONE = ZONE.replace('<h2 class="zone__title">', '<h2 class="zone__title" data-ds-text="title">').replace('<div class="zone__body">', '<div class="zone__body" data-ds-slot="body">');
const note = (cls, title) => `<p data-ds="DS-NOTE@1" class="${cls}" title="${title}" data-ds-text="tip@title">x</p>\n`;
const NOTE = { default: note('nt', '0'), a: note('nt nt-a', '1'), b: note('nt nt-b', '2') };
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';
// Elements whose samples hold whitespace that is significant (UI-WEB-210): in `pre`, in `textarea`, inside a text run, inside an attribute value.
const PRE = '<div data-ds="DS-PRE@1" class="pre"><pre class="pre__c">a  b</pre></div>\n';
const TA = '<div data-ds="DS-TA@1" class="ta"><textarea class="ta__c">a  b</textarea></div>\n';
const RUN = '<p data-ds="DS-RUN@1" class="run">Go  now</p>\n';
const ATV = '<p data-ds="DS-ATV@1" class="atv" title="a  b">x</p>\n';
const SIB = '<p data-ds="DS-SIB@1" class="sib">Go<i></i></p>\n';
const ELEMENTS = [['sib', 'DS-SIB', { default: SIB }], ['pre', 'DS-PRE', { default: PRE }], ['ta', 'DS-TA', { default: TA }], ['run', 'DS-RUN', { default: RUN }], ['atv', 'DS-ATV', { default: ATV }],
  ['btn', 'DS-BUTTON', { default: BTN }], ['zone', 'DS-ZONE', { default: ZONE }], ['note', 'DS-NOTE', NOTE], ['page', 'DS-PAGE', { default: PAGE_SAMPLE }]];

function passport(id, dir, names) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
function project(files = {}) {
  const root = tmp('ui-web-embed-convert-check');
  for (const [dir, id, states] of ELEMENTS) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const exec = async (root, command, args = []) => {
  const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
  return { code: r.code, lines: r.lines };
};
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
// A copy of the zone with `fill` as the content of its body: the title is a text of its own, so the zone feeds the inference of a text mark.
// It has the layout of the sample, so the instance it becomes equals its expansion byte for byte; its body starts on the line after the title.
const zone = (fill, title = 'Zone', cls = 'zone') => `<section data-ds="DS-ZONE@1" class="${cls}">\n  <h2 class="zone__title">${title}</h2>\n  <div class="zone__body">${fill}</div>\n</section>`;
const FILL = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default">Go</button>';
const converted = (r) => r.lines.filter((l) => l.startsWith('CONVERT-COPY')).length;

(async () => {
  // ---- UI-WEB-365 UI-WEB-368 UI-WEB-205 UI-WEB-208: a nested instance that check rejects keeps the copy a copy -----------------------------------------------
  {
    const cases = [
      ['a nested instance drifted from its own sample (an attribute no mark covers)', FILL.replace('title="tip"', 'title="other"'), 'EMBED-DRIFT', 'DS-BUTTON'],
      ['a nested instance whose text no mark protects and `refresh` would replace', FILL.replace('>Go<', '>Other<'), 'EMBED-DRIFT', 'DS-BUTTON'],
      ['a nested instance that fills a slot its sample has not', FILL.replace('>Go<', '><b data-ds-slot="body">Go</b><'), 'EMBED-NO-SLOT', 'DS-BUTTON'],
      ['a nested instance of two states in a state conflict at a text attribute no override clears', '<p data-ds="DS-NOTE@1" class="nt nt-a nt-b" title="1" data-ds-state="a b">x</p>', 'EMBED-STATE-CONFLICT', 'DS-NOTE'],
    ];
    for (const [what, fill, code, id] of cases) {
      // The zone has its marks already (a title text, a body slot), so the nested instance is the only thing in the way.
      const root = project({ [PAGE]: page(zone(fill, 'Hello')), [SAMPLE('zone')]: MARKED_ZONE });
      const was = read(root, PAGE);
      const dry = await exec(root, 'convert', ['--dry-run']);
      eq(`UI-WEB-365 UI-WEB-368 ${what}: the zone copy stays a copy with the reason of check, counted unmatched and not converted, in a dry run`, `1 CONVERT-UNMATCHED ${at(3)} DS-ZONE check: ${code} line 5 ${id}|${SUMMARY(0, 0, 1, 0, true)}`, sum(dry));
      const real = await exec(root, 'convert');
      eq(`UI-WEB-365 UI-WEB-208 ${what}: the real run prints the lines of the dry run`, dry.lines.map((l) => l.replace('convert --dry-run', 'convert')).join('|'), real.lines.join('|'));
      eq(`UI-WEB-365 ${what}: nothing is written to the page`, was, read(root, PAGE));
    }
  }

  // ---- UI-WEB-367 UI-WEB-198: a rejected copy still feeds the inference ---------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(zone(FILL.replace('title="tip"', 'title="other"'), 'Hello')) });
    const r = await exec(root, 'convert');
    eq('UI-WEB-365 the marks inferred from a copy that is then rejected are written to the sample, as before', '<section data-ds="DS-ZONE@1" class="zone">\n  <h2 class="zone__title" data-ds-text="text-1">Zone</h2>\n  <div class="zone__body" data-ds-slot="slot-1"><p class="zone__empty">Empty</p></div>\n</section>\n', read(root, SAMPLE('zone')));
    eq('UI-WEB-365 UI-WEB-208 and they are counted as marked elements: one, with the copy unmatched', true, r.lines.includes(SUMMARY(1, 0, 1, 0)));
  }

  // ---- UI-WEB-365: a copy that check accepts is converted, and the tree is then clean ------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(zone(FILL, 'Hello'), zone(FILL.replace('title="tip"', 'title="other"'), 'Hi')) });
    const dry = await exec(root, 'convert', ['--dry-run']);
    eq('UI-WEB-365 UI-WEB-208 a dry run counts the accepted copy and not the rejected one', `1 CONVERT-COPY ${at(3)} DS-ZONE default|CONVERT-MARK ${SAMPLE('zone')}:2 DS-ZONE default text text-1|CONVERT-MARK ${SAMPLE('zone')}:3 DS-ZONE default slot slot-1|CONVERT-UNMATCHED ${at(7)} DS-ZONE check: EMBED-DRIFT line 9 DS-BUTTON|${SUMMARY(1, 1, 1, 0, true)}`, sum(dry));
    const r = await exec(root, 'convert');
    eq('UI-WEB-365 UI-WEB-208 the real run prints the same lines and converts that one', dry.lines.map((l) => l.replace('convert --dry-run', 'convert')).join('|'), r.lines.join('|'));
    eq('UI-WEB-365 the copy that stays is as it was', zone(FILL.replace('title="tip"', 'title="other"'), 'Hi'), read(root, PAGE).split('\n').slice(6, 10).join('\n').replace(/^ {2}/, ''));
    const c = await exec(root, 'check');
    eq('UI-WEB-365 after convert, check reports no finding on the instance convert created, only the drift that was already in the copy that stays', `1 EMBED-DRIFT ${at(9)} DS-BUTTON default`, sum(c));
  }

  // ---- UI-WEB-365 UI-WEB-211 UI-WEB-210: whitespace alone is no rejection --------------------------------------------------------------------------------------
  {
    const reindented = '<section data-ds="DS-ZONE@1" class="zone">\n\n        <h2 class="zone__title">\n          Hello\n        </h2>\n\n\n      <div class="zone__body">\n          <p class="zone__empty">\n            Empty\n          </p></div>\n  </section>';
    const root = project({ [PAGE]: page(reindented) });
    const dry = await exec(root, 'convert', ['--dry-run']);
    eq('UI-WEB-365 UI-WEB-210 a copy that differs from its expansion in insignificant whitespace is accepted: converted, also in a dry run', true, converted(dry) === 1 && dry.code === 0, sum(dry));
    await exec(root, 'convert');
    eq('UI-WEB-365 UI-WEB-211 the check on the converted tree reports the whitespace drift of the instance and nothing else', `1 EMBED-DRIFT ${at(3)} DS-ZONE default`, sum(await exec(root, 'check')));
    eq('UI-WEB-211 the first refresh rewrites it', 0, (await exec(root, 'refresh')).code);
    eq('UI-WEB-211 and the check after it is clean', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(root, 'check')));
  }

  // ---- UI-WEB-365: the parent of the instance is the one check gives it ---------------------------------------------------------------------------------------
  {
    // A class the zone owns, on a button in its body: a parent class while the zone is an instance, a foreign class while it is a copy.
    const inner = '<button data-ds="DS-BUTTON@1" class="btn zone__title" title="tip">Go</button>';
    const stays = project({ [PAGE]: page(zone(inner, 'Zone', 'zone extra')) });
    const sr = await exec(stays, 'convert');
    eq('UI-WEB-365 a copy inside a copy that stays a copy is judged as check judges it there, with the file as its parent: the class is foreign, the button stays a copy', `1 CONVERT-UNMATCHED ${at(3)} DS-ZONE no state matches; default first differs at line 3: root class (expected "zone", found "zone extra")|CONVERT-UNMATCHED ${at(5)} DS-BUTTON check: EMBED-FOREIGN-CLASS line 5 DS-BUTTON|${SUMMARY(0, 0, 2, 0)}`, sum(sr));
    const goes = project({ [PAGE]: page(zone(inner)) });
    const gr = await exec(goes, 'convert');
    eq('UI-WEB-365 and once the zone is an instance the button is judged with the zone as its parent: both are converted, and check finds nothing', `0 0 ${SUMMARY(1, 2, 0, 0)}`, `${gr.code} ${(await exec(goes, 'check')).code} ${gr.lines[gr.lines.length - 1]}`);
  }

  // ---- UI-WEB-365 UI-WEB-210 UI-WEB-216: only insignificant whitespace is tolerated -------------------------------------------------------------------------
  {
    // A nested instance that differs from its expansion by whitespace that is significant is a drift, so the zone copy stays a copy.
    const sig = [
      ['inside pre', '<div data-ds="DS-PRE@1" class="pre" data-ds-state="default"><pre class="pre__c">a b</pre></div>', 'DS-PRE'],
      ['at the end of the content of pre', '<div data-ds="DS-PRE@1" class="pre" data-ds-state="default"><pre class="pre__c">a  b\n</pre></div>', 'DS-PRE'],
      ['inside textarea', '<div data-ds="DS-TA@1" class="ta" data-ds-state="default"><textarea class="ta__c"> a  b</textarea></div>', 'DS-TA'],
      ['inside a text run', '<p data-ds="DS-RUN@1" class="run" data-ds-state="default">Go now</p>', 'DS-RUN'],
      ['inside an attribute value', '<p data-ds="DS-ATV@1" class="atv" title="a b" data-ds-state="default">x</p>', 'DS-ATV'],
      ['around an attribute value (the whitespace around the =)', '<p data-ds="DS-ATV@1" class="atv" title = "a  b" data-ds-state="default">x</p>', 'DS-ATV'],
      ['between a text and a sibling element (the only difference: one space before the element)', '<p data-ds="DS-SIB@1" class="sib" data-ds-state="default">Go <i></i></p>', 'DS-SIB'],
    ];
    for (const [what, fill, id] of sig) {
      const root = project({ [PAGE]: page(zone(fill, 'Hello')), [SAMPLE('zone')]: MARKED_ZONE });
      const was = read(root, PAGE);
      const dry = await exec(root, 'convert', ['--dry-run']);
      eq(`UI-WEB-365 UI-WEB-210 UI-WEB-216 a nested instance that differs from its expansion in significant whitespace ${what} is a drift: the copy stays a copy`, `1 CONVERT-UNMATCHED ${at(3)} DS-ZONE check: EMBED-DRIFT line 5 ${id}|${SUMMARY(0, 0, 1, 0, true)}`, sum(dry));
      await exec(root, 'convert');
      eq(`UI-WEB-365 ${what}: nothing is written`, was, read(root, PAGE));
    }
    // The same places with insignificant whitespace: whitespace-only text between elements, at the ends of a text, between the attributes.
    const loose = [
      '<div data-ds="DS-PRE@1"\n   class="pre" data-ds-state="default">\n  <pre class="pre__c">a  b</pre>\n</div>',
      '<p data-ds="DS-RUN@1" class="run"\n data-ds-state="default">\n  Go  now\n</p>',
    ];
    const root = project({ [PAGE]: page(zone(loose.join('\n'), 'Hello')), [SAMPLE('zone')]: MARKED_ZONE });
    const dry = await exec(root, 'convert', ['--dry-run']);
    eq('UI-WEB-365 UI-WEB-210 UI-WEB-216 nested instances that differ from their expansions in insignificant whitespace only are accepted: the zone is converted, in a dry run too', `0 CONVERT-COPY ${at(3)} DS-ZONE default|${SUMMARY(0, 1, 0, 0, true)}`, sum(dry));
    await exec(root, 'convert');
    const converted = read(root, PAGE);
    const checked = await exec(root, 'check');
    eq('UI-WEB-365 UI-WEB-211 before the first refresh check reports whitespace drift only (EMBED-DRIFT)', true, checked.lines.length > 0 && checked.lines.every((l) => l.startsWith('EMBED-DRIFT ')), sum(checked));
    eq('UI-WEB-211 the first refresh succeeds', 0, (await exec(root, 'refresh')).code);
    const refreshed = read(root, PAGE);
    eq('UI-WEB-211 and it changed whitespace only: the text without whitespace is the same', converted.replace(/\s+/g, ''), refreshed.replace(/\s+/g, ''));
    eq('UI-WEB-211 the result is the expansion byte for byte: the significant whitespace (the two spaces) as written, the rest the layout of the samples', page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n  <h2 class="zone__title" data-ds-text="title">Hello</h2>\n  <div class="zone__body" data-ds-slot="body"><div data-ds="DS-PRE@1" class="pre" data-ds-state="default"><pre class="pre__c">a  b</pre></div>\n<p data-ds="DS-RUN@1" class="run" data-ds-state="default">Go  now</p></div>\n</section>'), refreshed);
    eq('UI-WEB-211 the check after it is clean', 0, (await exec(root, 'check')).code);
  }

  // ---- UI-WEB-367 UI-WEB-366 UI-WEB-209: the reason of check is the last: it never replaces another, and a finding on an unmarked copy is no finding of an instance ----
  {
    const nest = (n) => '<div data-ds="DS-NEST@1" class="nest">'.repeat(n) + '</div>'.repeat(n);
    const deep = project({ [SAMPLE('nest')]: '<div data-ds="DS-NEST@1" class="nest" data-ds-slot="body"></div>\n', [`${DIR('nest')}/design/nest.json`]: passport('DS-NEST', DIR('nest'), ['default']), [`${DIR('nest')}/design/nest.css`]: '.nest { }\n', [PAGE]: page(nest(33)) });
    const r = await exec(deep, 'convert');
    eq('UI-WEB-367 UI-WEB-366 the 33rd level keeps the reason `too deep` and gets no reason of check; the 32 above it are converted although check reads the 33rd copy as too deep', `1 CONVERT-UNMATCHED ${at(3)} DS-NEST too deep|${SUMMARY(0, 32, 1, 0)}`, `${r.code} ${r.lines.filter((l) => !l.startsWith('CONVERT-COPY')).join('|')}`);
    eq('UI-WEB-208 and 32 copies are counted converted', 32, converted(r));
  }

  // ---- UI-WEB-365 UI-WEB-445: a copy with a copy left in its fill is no instance to write in a state sample that another instance reads ------------------------
  {
    const BAD = '<button data-ds="DS-BUTTON@1" class="btn zzz" title="tip">Go</button>';
    // The sample of the page is read by an instance of the page written in the sample of the run element.
    const reader = { [SAMPLE('run')]: '<p data-ds="DS-RUN@1" class="run"><main data-ds="DS-PAGE@1" class="page" data-ds-state="default"><div class="page__row">row</div></main></p>\n' };
    const root = project({ [PAGE]: page(zone(BAD, 'Hello')), [SAMPLE('zone')]: MARKED_ZONE, ...reader });
    const before = read(root, PAGE);
    const r = await exec(root, 'convert');
    eq('UI-WEB-365 UI-WEB-445 a copy whose fill holds a copy that does not convert stays a copy with the reason of check, EMBED-NO-STATE, in a state sample that an instance reads', `1 CONVERT-UNMATCHED ${at(3)} DS-ZONE check: EMBED-NO-STATE line 5 DS-BUTTON|CONVERT-UNMATCHED ${at(5)} DS-BUTTON no state matches; default first differs at line 5: root class (expected "btn", found "btn zzz")|${SUMMARY(0, 0, 2, 0)}`, sum(r));
    eq('UI-WEB-365 and nothing is written', before, read(root, PAGE));
    // In a file that no instance reads, the instance is written as before (UI-WEB-366 keeps its meaning: the copy left is no finding of the instance).
    const alone = project({ [PAGE]: page(zone(BAD, 'Hello')), [SAMPLE('zone')]: MARKED_ZONE });
    check('UI-WEB-365 the same copy in a file that no instance reads is converted as before', converted(await exec(alone, 'convert')) === 1);
    const ok = project({ [PAGE]: page(zone(FILL.replace(' data-ds-state="default"', ''), 'Hello')), [SAMPLE('zone')]: MARKED_ZONE, ...reader });
    await exec(ok, 'convert');
    eq('UI-WEB-365 UI-WEB-445 the same copy whose nested copy converts is converted in that sample, and refresh then writes nothing and check is clean', '0|0', `${(await exec(ok, 'refresh')).code}|${(await exec(ok, 'check')).code}`);
  }

  // ---- UI-WEB-212: a copy in the expansion of an instance that stands in a fill of another is no copy of that fill -----------------------------------------------
  {
    // The frame's own sample holds a plain markup of the zone; an instance of the frame stands in the body slot of an instance of the zone.
    const FRAME = '<div data-ds="DS-FRAME@1" class="frame"><section data-ds="DS-ZONE@1" class="zone"><i>plain</i></section></div>\n';
    const inner = '<div data-ds="DS-FRAME@1" class="frame" data-ds-state="default"><section data-ds="DS-ZONE@1" class="zone"><i>plain</i></section></div>';
    const outer = `<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n  <h2 class="zone__title" data-ds-text="title">Hello</h2>\n  <div class="zone__body" data-ds-slot="body">${inner}</div>\n</section>`;
    const root = project({ [PAGE]: page(outer), [SAMPLE('zone')]: MARKED_ZONE, [`${DIR('frame')}/design/frame.json`]: passport('DS-FRAME', DIR('frame'), ['default']), [`${DIR('frame')}/design/frame.css`]: '.frame { }\n', [SAMPLE('frame')]: FRAME });
    const before = read(root, PAGE);
    const r = await exec(root, 'convert');
    eq('UI-WEB-212 the zone inside the expansion of the frame instance, which stands in a fill, is not read: no copy of that file is converted or reported, and the file is as it was', 'true|true', `${r.lines.every((l) => !l.includes(`${PAGE}:`))}|${before === read(root, PAGE)}`);
  }

  // ---- UI-WEB-368: whether another file reads the sample is judged from the texts as they are, in any order of files and rounds -------------------------------
  {
    const BAD = '<button data-ds="DS-BUTTON@1" class="btn zzz" title="tip">Go</button>';
    const readerCopy = '<p data-ds="DS-RUN@1" class="run"><main data-ds="DS-PAGE@1" class="page"><div class="page__row">row</div></main></p>\n';
    const files = (reader) => ({ [PAGE]: page(zone(BAD, 'Hello')), [SAMPLE('zone')]: MARKED_ZONE, [SAMPLE('run')]: reader });
    // The reader is a copy of the page that becomes an instance in the same run: the answer must not depend on whether it was converted yet.
    const root = project(files(readerCopy));
    const first = sum(await exec(root, 'convert'));
    const textAfterFirst = read(root, PAGE);
    const second = sum(await exec(root, 'convert'));
    eq('UI-WEB-368 a reader converted in the same run: the zone copy stays a copy with the reason of check, in the first run and in the second', true, first.includes(`DS-ZONE check: EMBED-NO-STATE line 5 DS-BUTTON`) && second.includes(`DS-ZONE check: EMBED-NO-STATE line 5 DS-BUTTON`) && textAfterFirst === read(root, PAGE) && !textAfterFirst.includes('data-ds-state'));
    eq('UI-WEB-368 and the second run gives the summary of the first', first.split('|').pop(), second.split('|').pop());
    // A reader whose attribute value holds a `>` is a reader all the same.
    const gt = project(files('<p data-ds="DS-RUN@1" class="run"><main data-ds="DS-PAGE@1" class="page" title="a>b" data-ds-state="default"><div class="page__row">row</div></main></p>\n'));
    check('UI-WEB-368 a `>` in the value of an attribute of the reading tag does not hide the reader: the copy stays a copy', sum(await exec(gt, 'convert')).includes('DS-ZONE check: EMBED-NO-STATE') && !read(gt, PAGE).includes('data-ds-state'));
  }

  finish('ui-web-embed convert acceptance of check (a copy is converted only when check would accept its instance: nested drift, slot, state conflict and unprotected text keep the copy with the reason of check, whitespace alone does not, a rejected copy still feeds the inference, dry run and real run agree, the tree is check-clean after convert apart from whitespace)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
