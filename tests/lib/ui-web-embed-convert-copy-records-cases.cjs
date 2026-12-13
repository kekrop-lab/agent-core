// tests/lib/ui-web-embed-convert-copy-records-cases.cjs -- the cases of tests/ui-web-embed.test.sh for a copy that holds, at the inner nodes of its
// element, the records `data-ds-text`, `data-ds-slot` and `data-ds-attr` that the expansion of its state writes there (fact UI-WEB-459: the
// records are not required of a copy, and a copy may hold them). Such a copy is compared as if it did not hold them, converts as the copy without
// them does, and keeps its records; a record the expansion does not write as the copy holds it is a difference at that record. The command runs in
// process on a fixture project of neutral elements (a dropdown-like field with a label wrapper, a value holder and a state that hides the label,
// a block that embeds the field in its sample, a page); no Storybook, no browser. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DD = 'src/ui/base/controls/dd';
const LK = 'src/ui/blocks/common/lk';
const PAGE = 'src/ui/base/controls/page/design/samples/default.html';
const LKS = `${LK}/design/samples/default.html`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;

// The field: a label (in a wrapper, or alone when the state hides the wrapper), then a face with a value holder. The label text, the value
// holder and the owned attributes of the face are marks; the root owns two attributes.
const OWN = 'data-ds-attr="data-testid variant"';
const FACE_ATTR = 'data-ds-attr="id aria-labelledby"';
const LABEL = { wrapped: '<div class="dd__fl"><span class="dd__lb" id="d1l" data-ds-attr="id" data-ds-text="label">Name</span></div>', alone: '<span class="dd__lb dd__lb-hidden" id="d1l" data-ds-attr="id" data-ds-text="label">Name</span>' };
// Two more nodes whose sample stands the text mark (a hint) and the slot (a spare box) BEFORE the owned names: a copy that holds the first record and
// lacks the owned names gets them after the held record, as the expansion has it.
const NOTES = '<p class="dd__hint" id="h1" data-ds-text="hint" data-ds-attr="id">Hint</p><div class="dd__extra" data-ds-slot="extra" data-ds-attr="data-testid" data-testid="t">Spare</div>';
const field = (label, valClass, value, cls = 'dd') => `<div data-ds="DS-DD@1" class="${cls}" data-state="closed" ${OWN}>${label}<div class="dd__wrap"><button type="button" class="dd__face" id="d1" aria-labelledby="d1l d1" ${FACE_ATTR}><span class="${valClass}" data-ds-slot="name">${value}</span></button></div>${NOTES}</div>\n`;
const CHOSEN = 'Citrus <span class="dd__sub">- Lemon</span>';
// `filled` shows a chosen value; `hidden` and `hidden-too` show it as well and take the label out of its wrapper: the copy that equals `filled`
// shows the change of the value that they have, not the change of the label (the state is shown in part only).
const STATES = {
  default: field(LABEL.wrapped, 'dd__val is-empty', 'None'),
  filled: field(LABEL.wrapped, 'dd__val', CHOSEN),
  hidden: field(LABEL.alone, 'dd__val', CHOSEN),
  'hidden-too': field(LABEL.alone.replace('dd__lb-hidden', 'dd__lb-hidden dd__lb-too'), 'dd__val', CHOSEN),
};
// An element of two states whose `filled` also adds a class of the root: the first place a copy differs from `default` is its root class, so the
// nearest state of a copy that differs at a record is `filled`, not `default`.
const ONLY = { default: STATES.default, filled: field(LABEL.wrapped, 'dd__val', CHOSEN, 'dd dd-on') };

function passport(id, level, dir, names, extra = {}) {
  return { level, id, version: 1, sizes: [], variants: [], ...extra, states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
// The copy the way a designer pastes it from the sample of `filled`: its root has no mark, its text and its value differ from the sample, the
// records stay as the sample has them (`records`) or are taken out (`strip`).
const strip = (s) => s.replace(/ data-ds-(attr|text|slot)="[^"]*"/g, '');
const paste = (records) => {
  const copy = STATES.filled.replace(` ${OWN}`, '').replace('>Name</span>', '>Race</span>').replace(CHOSEN, 'Dwarf <span class="dd__sub">- Hill</span>').replace('>Hint</p>', '>Note</p>').replace('data-testid="t">Spare', 'data-testid="u">More');
  return records ? copy : strip(copy);
};
const instance = (copy) => copy.replace('data-state="closed"', 'data-state="closed" data-ds-state="filled"');

function project(states, samples) {
  const root = tmp('ui-web-embed-convert-copy-records');
  put(root, `${DD}/design/dd.json`, passport('DS-DD', 'base', DD, Object.keys(states)));
  put(root, `${DD}/design/dd.css`, '.dd { }\n');
  for (const [name, text] of Object.entries(states)) put(root, `${DD}/design/samples/${name}.html`, text);
  put(root, 'src/ui/base/controls/page/design/page.json', passport('DS-PAGE', 'base', 'src/ui/base/controls/page', ['default']));
  put(root, 'src/ui/base/controls/page/design/page.css', '.page { }\n');
  put(root, LK + '/design/lk.json', passport('DS-LK', 'block', LK, ['default'], { builtFrom: ['DS-DD'] }));
  put(root, `${LK}/design/lk.css`, '.lk { }\n');
  put(root, PAGE, `<main data-ds="DS-PAGE@1" class="page">\n  ${samples.page}</main>\n`);
  put(root, LKS, `<div data-ds="DS-LK@1" class="lk">${samples.lk}</div>\n`);
  put(root, '.claude/ui-web.json', {});
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const exec = async (root, command, args = []) => {
  const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
  return { code: r.code, lines: r.lines };
};
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const COPIED = `CONVERT-COPY ${PAGE}:2 DS-DD filled|CONVERT-COPY ${LKS}:1 DS-DD filled`;
const unmatched = (file, line, reason) => `CONVERT-UNMATCHED ${file}:${line} DS-DD ${reason}`;

(async () => {
  // ---- UI-WEB-459: a copy that holds the records of its state converts -----------------------------------------------------------------------------
  {
    const copy = paste(true);
    const root = project(STATES, { page: copy, lk: copy });
    const r = await exec(root, 'convert');
    eq('UI-WEB-459 a copy whose inner nodes hold the records of the expansion (the label text, the owned attributes, the fill of the value holder), nested in another element\'s sample as well, is converted as the copy without them: the state `filled`, not a state dropped at an unrelated node', `0 ${COPIED}|${SUMMARY(0, 2, 0, 0)}`, sum(r));
    eq('UI-WEB-459 UI-WEB-204 convert writes the root mark only and leaves the records the copy holds, every other byte kept', `<main data-ds="DS-PAGE@1" class="page">\n  ${instance(copy)}</main>\n`, read(root, PAGE));
    eq('UI-WEB-459 the same in the sample that embeds the copy', `<div data-ds="DS-LK@1" class="lk">${instance(copy)}</div>\n`, read(root, LKS));
    eq('UI-WEB-459 UI-WEB-204 the instance is the expansion of its state: the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-459 UI-WEB-204 the instance passes check --release', '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(root, 'check', ['--release'])));
    eq('UI-WEB-459 UI-WEB-204 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-459 the second convert leaves the bytes', `<main data-ds="DS-PAGE@1" class="page">\n  ${instance(copy)}</main>\n`, read(root, PAGE));
  }

  // ---- UI-WEB-459 UI-WEB-194: the copy without the records converts as before, and the instance of the two is the same expansion ------------------
  {
    const copy = paste(false);
    const root = project(STATES, { page: copy, lk: copy });
    const r = await exec(root, 'convert');
    eq('UI-WEB-459 UI-WEB-194 the copy of the same content with no record is converted as `filled`, as before', `0 ${COPIED}|${SUMMARY(0, 2, 0, 0)}`, sum(r));
    eq('UI-WEB-459 UI-WEB-204 the instance of it is written with the records of the expansion', `<main data-ds="DS-PAGE@1" class="page">\n  ${instance(copy).replace(' id="d1l"', ' id="d1l" data-ds-attr="id" data-ds-text="label"').replace(' id="d1" aria-labelledby="d1l d1"', ' id="d1" aria-labelledby="d1l d1" data-ds-attr="id aria-labelledby"').replace('<span class="dd__val">', '<span class="dd__val" data-ds-slot="name">').replace(' id="h1"', ' id="h1" data-ds-text="hint" data-ds-attr="id"').replace('<div class="dd__extra"', '<div class="dd__extra" data-ds-slot="extra" data-ds-attr="data-testid"')}</main>\n`, read(root, PAGE));
    eq('UI-WEB-459 UI-WEB-204 the refresh writes nothing for it', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
  }

  // ---- UI-WEB-459: a copy that holds some of the records converts and gets the rest ------------------------------------------------------------------
  {
    const part = paste(true).replace(' data-ds-attr="id" data-ds-text="label"', '').replace(` ${FACE_ATTR}`, '');
    const root = project(STATES, { page: part, lk: part });
    const r = await exec(root, 'convert');
    eq('UI-WEB-459 a copy that holds the record of the fill only is converted', `0 ${COPIED}|${SUMMARY(0, 2, 0, 0)}`, sum(r));
    eq('UI-WEB-459 UI-WEB-204 the instance holds the record it had and the records the expansion writes at the other nodes: the refresh writes nothing', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
    eq('UI-WEB-459 UI-WEB-204 and passes check --release', '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(root, 'check', ['--release'])));
    eq('UI-WEB-459 UI-WEB-204 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
  }

  // ---- UI-WEB-459: a node that holds one of its records and lacks the other gets it where the expansion has it ---------------------------------------
  {
    const full = paste(true);
    const mixed = [
      ['label that holds the owned names but not the text entry', ' data-ds-text="label"', ''],
      ['label that holds the text entry but not the owned names', ' data-ds-attr="id" data-ds-text="label"', ' data-ds-text="label"'],
      ['hint that holds the text entry (stood before the owned names in the sample) but not the owned names', ' data-ds-text="hint" data-ds-attr="id"', ' data-ds-text="hint"'],
      ['hint that holds the owned names but not the text entry', ' data-ds-text="hint" data-ds-attr="id"', ' data-ds-attr="id"'],
      ['spare box that holds the slot (stood before the owned names in the sample) but not the owned names', ' data-ds-slot="extra" data-ds-attr="data-testid"', ' data-ds-slot="extra"'],
      ['spare box that holds the owned names but not the slot', ' data-ds-slot="extra" data-ds-attr="data-testid"', ' data-ds-attr="data-testid"'],
    ];
    for (const [what, from, to] of mixed) {
      const copy = full.replace(from, to);
      if (copy === full) throw new Error(`the fixture holds no ${what}`);
      const root = project(STATES, { page: copy, lk: copy });
      eq(`UI-WEB-459 a ${what} is converted`, `0 ${COPIED}|${SUMMARY(0, 2, 0, 0)}`, sum(await exec(root, 'convert')));
      eq(`UI-WEB-459 UI-WEB-204 the record the label lacked is written in the order of the sample's marks, the record it held stays`, `<main data-ds="DS-PAGE@1" class="page">\n  ${instance(full)}</main>\n`, read(root, PAGE));
      eq(`UI-WEB-459 UI-WEB-204 the refresh writes nothing for it (${what})`, '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(root, 'refresh')));
      eq(`UI-WEB-459 UI-WEB-204 and it passes check --release (${what})`, '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(root, 'check', ['--release'])));
      eq(`UI-WEB-459 UI-WEB-204 a second convert changes nothing (${what})`, `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    }
  }

  // ---- UI-WEB-459 UI-WEB-205: a record the expansion does not write as the copy holds it is a difference at that record -----------------------------
  {
    const page = (copy) => ({ page: copy, lk: '' });
    const differs = [
      ['the name of the fill', paste(true).replace('data-ds-slot="name"', 'data-ds-slot="other"'), 'data-ds-slot'],
      ['the entry of the text', paste(true).replace('data-ds-text="label"', 'data-ds-text="other"'), 'data-ds-text'],
      ['the list of the owned names, with one name short', paste(true).replace(FACE_ATTR, 'data-ds-attr="id"'), 'data-ds-attr'],
      ['the list of the owned names, with a name the copy does not carry', paste(true).replace(FACE_ATTR, 'data-ds-attr="id aria-labelledby aria-describedby"'), 'data-ds-attr'],
      ['a record of a text the copy leaves as the sample has it (the expansion writes none)', paste(true).replace('>Race</span>', '>Name</span>'), 'data-ds-text'],
      ['a record of a content the copy leaves as the sample has it', paste(true).replace('Dwarf <span class="dd__sub">- Hill</span>', CHOSEN), 'data-ds-slot'],
    ];
    for (const [what, copy, name] of differs) {
      const root = project(ONLY, page(copy.replace('class="dd"', 'class="dd dd-on"')));
      const r = await exec(root, 'convert');
      eq(`UI-WEB-459 UI-WEB-205 a record that differs by ${what} is a difference at that record: the nearest state and the attribute`, `1 ${unmatched(PAGE, 2, `no state matches; filled first differs at line 2: attribute ${name}`)}|${SUMMARY(0, 0, 1, 0)}`, sum(r));
      eq(`UI-WEB-459 the copy with that record is left as it is`, `<main data-ds="DS-PAGE@1" class="page">\n  ${copy.replace('class="dd"', 'class="dd dd-on"')}</main>\n`, read(root, PAGE));
    }
  }

  finish('ui-web-embed convert of a copy that holds the records of its expansion (compared as if it did not hold them, the records kept, the instance the expansion of its state, a record that differs a difference at that record)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
