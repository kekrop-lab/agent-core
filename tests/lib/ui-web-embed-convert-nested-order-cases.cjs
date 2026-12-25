// tests/lib/ui-web-embed-convert-nested-order-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the order of the inference of the marks
// of `ui-web-embed.cjs convert` against the copies nested in a copy (facts UI-WEB-197, UI-WEB-198, UI-WEB-395): the marks of the sample of an
// element are inferred after the copies nested in that sample and in the copies of the element are converted, so a text that differs only at
// the passed-through text mark of a nested instance infers no slot mark for the outer element. The fixture is a project of neutral elements (a
// box that marks its text, a panel whose sample holds one box as an instance, a page). The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name) => `${DIR(name)}/design/samples/default.html`;
const PAGE = SAMPLE('page');

// The sample of the box marks its text; the sample of the panel already holds one box as an instance, whose text is a mark of the panel that
// passes through (UI-WEB-330). The copies of the panel hold the box as a plain copy, not converted yet.
const BOX = (text) => `<span data-ds="DS-BOX@1" class="box" data-ds-text="text-1">${text}</span>`;
const inst = (text, cls = 'box') => `<span data-ds="DS-BOX@1" class="${cls}" data-ds-state="default" data-ds-text="text-1">${text}</span>`;
const copy = (text, cls = 'box') => `<span data-ds="DS-BOX@1" class="${cls}">${text}</span>`;
const panelWith = (inner, state = '') => `<div data-ds="DS-PANEL@1" class="panel"${state}><h2 class="panel__title">Title</h2><div class="panel__body">${inner}</div></div>`;
const panel = (text, cls = 'box') => panelWith(copy(text, cls));
const converted = (text) => panelWith(inst(text), ' data-ds-state="default"');
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (rel, n) => `${rel}:${n}`;

function passport(id, dir, lower) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }], events: [], textSlots: [], styles: [`${dir}/design/${lower}.css`] };
}

// `dirs` names the directory of the box and of the panel (their order in the tree is the order of the files); `files` replaces or adds files.
function project(files = {}, dirs = { box: 'box', panel: 'panel' }) {
  const root = tmp('ui-web-embed-convert-nested-order');
  const samples = { [dirs.box]: ['DS-BOX', BOX('Empty') + '\n'], [dirs.panel]: ['DS-PANEL', panelWith(inst('One')) + '\n'], page: ['DS-PAGE', page()] };
  for (const [dir, [id]] of Object.entries(samples)) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), dir));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
  }
  put(root, '.claude/ui-web.json', {});
  const contents = { [SAMPLE(dirs.box)]: samples[dirs.box][1], [SAMPLE(dirs.panel)]: samples[dirs.panel][1], [PAGE]: samples.page[1] };
  for (const [rel, content] of Object.entries(Object.assign(contents, files))) put(root, rel, content);
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function conv(root) {
  const r = await embed.refresh(embed.parseArgs(['convert', '--root', root]));
  return { code: r.code, lines: r.lines };
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;

(async () => {
  // ---- UI-WEB-197, UI-WEB-198, UI-WEB-395: copies of a panel that hold the box as a copy not converted yet -------------------------------------------
  {
    const root = project({ [PAGE]: page(panel('A'), panel('B')) });
    const r = await conv(root);
    // Read before the nested boxes are converted, the box of each copy differs from the instance in the sample (it has no state yet), which
    // would be a place for a slot mark at the panel. The boxes converted first, the text of each is the mark `text-1` that passes through the
    // panel (UI-WEB-330), so the copies differ from the sample at no place of the panel.
    eq('UI-WEB-395 UI-WEB-198 no mark is inferred: the panel needs no slot for the text of the nested box', `0 ${SUMMARY(0, 4, 0, 0)}`, `${r.code} ${r.lines.filter((l) => !l.startsWith('CONVERT-COPY')).join('|')}`);
    eq('UI-WEB-197 the copies nested in the copies and the copies of the panel all convert', [`CONVERT-COPY ${at(PAGE, 2)} DS-BOX default`, `CONVERT-COPY ${at(PAGE, 2)} DS-PANEL default`, `CONVERT-COPY ${at(PAGE, 3)} DS-BOX default`, `CONVERT-COPY ${at(PAGE, 3)} DS-PANEL default`].join('|'), r.lines.filter((l) => l.startsWith('CONVERT-COPY')).join('|'));
    eq('UI-WEB-395 the sample of the panel is as it was: no slot mark', panelWith(inst('One')) + '\n', read(root, SAMPLE('panel')));
    eq('UI-WEB-197 the copies of the panel are instances that keep the box as an instance of its own', page(converted('A'), converted('B')), read(root, PAGE));
    eq('UI-WEB-197 a second conversion changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root)));
  }

  // ---- UI-WEB-197: the outcome does not depend on the order of the files or of the copies ------------------------------------------------------------
  {
    const runs = [];
    for (const dirs of [{ box: 'box', panel: 'panel' }, { box: 'panel', panel: 'aaa' }, { box: 'zzz', panel: 'panel' }]) {
      for (const list of [[panel('A'), panel('B')], [panel('B'), panel('A')]]) {
        const root = project({ [PAGE]: page(...list) }, dirs);
        const r = await conv(root);
        runs.push(`${r.code} ${r.lines.filter((l) => !l.startsWith('CONVERT-COPY')).join('|')} ${/data-ds-slot/.test(read(root, SAMPLE(dirs.panel)))}`);
      }
    }
    eq('UI-WEB-197 UI-WEB-395 the files and the copies in every order give no mark, no slot and the same summary', runs.map(() => `0 ${SUMMARY(0, 4, 0, 0)} false`).join('\n'), runs.join('\n'));
  }

  // ---- UI-WEB-198: a nested copy that no state matches does not keep the outer element from its marks --------------------------------------------------
  {
    // The box of the second copy has a class no state of the box has: it stays a copy for good, and the difference is one of the panel itself.
    const root = project({ [PAGE]: page(panel('A'), panel('B', 'odd')) });
    const r = await conv(root);
    eq('UI-WEB-198 UI-WEB-197 the panel is marked at the place of the box that stays a copy: its copy converts with that box in the slot, and the box is reported', [
      `CONVERT-COPY ${at(PAGE, 2)} DS-BOX default`, `CONVERT-COPY ${at(PAGE, 2)} DS-PANEL default`, `CONVERT-COPY ${at(PAGE, 3)} DS-PANEL default`,
      `CONVERT-MARK ${at(SAMPLE('panel'), 1)} DS-PANEL default slot slot-1`,
      `CONVERT-UNMATCHED ${at(PAGE, 3)} DS-BOX no state matches; default first differs at line 3: root class (expected "box", found "odd")`,
      SUMMARY(1, 3, 1, 0)].join('|'), r.lines.join('|'));
  }

  finish('ui-web-embed convert nested order (the marks of an element are inferred after the copies nested in it are converted: no slot for a text that passes through, any order of files and copies, a nested copy that stays unmatched)');
})();
