// tests/lib/ui-web-embed-convert-nested-combination-cases.cjs -- the cases of tests/ui-web-embed.test.sh for a copy nested in a copy that
// matches only a combination of states of its element (facts UI-WEB-197, UI-WEB-198, UI-WEB-232, UI-WEB-395): the nested copy converts before
// the marks of the outer element are inferred, so a text that passes through the converted instance infers no slot mark for the outer element.
// The fixture is a project of neutral elements (a box with three states that marks its text, a panel whose sample holds the box as an instance of
// two states, a page). The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');

const boxSample = (cls, text) => `<span data-ds="DS-BOX@1" class="${cls}" data-ds-text="text-1">${text}</span>\n`;
const BOX = { default: 'box', a: 'box box-a', b: 'box box-b' };
const BOTH = 'box box-a box-b';
const inst = (text) => `<span data-ds="DS-BOX@1" class="${BOTH}" data-ds-state="a b" data-ds-text="text-1">${text}</span>`;
const copy = (text) => `<span data-ds="DS-BOX@1" class="${BOTH}">${text}</span>`;
const panelWith = (inner, state = '') => `<div data-ds="DS-PANEL@1" class="panel"${state}><h2 class="panel__title">Title</h2><div class="panel__body">${inner}</div></div>`;
const panel = (text) => panelWith(copy(text));
const converted = (text) => panelWith(inst(text), ' data-ds-state="default"');
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (rel, n) => `${rel}:${n}`;

function passport(id, dir, lower, states) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${lower}.css`] };
}

function project(files = {}, dirs = { box: 'box', panel: 'panel' }) {
  const root = tmp('ui-web-embed-convert-nested-combination');
  const defs = { [dirs.box]: ['DS-BOX', ['default', 'a', 'b']], [dirs.panel]: ['DS-PANEL', ['default']], page: ['DS-PAGE', ['default']] };
  for (const [dir, [id, states]] of Object.entries(defs)) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), dir, states));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
  }
  put(root, '.claude/ui-web.json', {});
  const contents = { [SAMPLE(dirs.panel)]: panelWith(inst('One')) + '\n', [PAGE]: page() };
  for (const [state, cls] of Object.entries(BOX)) contents[SAMPLE(dirs.box, state)] = boxSample(cls, 'Empty');
  for (const [rel, content] of Object.entries(Object.assign(contents, files))) put(root, rel, content);
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function conv(root) {
  const r = await embed.refresh(embed.parseArgs(['convert', '--root', root]));
  return { code: r.code, lines: r.lines };
}

(async () => {
  // ---- UI-WEB-232, UI-WEB-197, UI-WEB-198: the box of each copy matches only the combination of two states --------------------------------------------
  for (const dirs of [{ box: 'box', panel: 'panel' }, { box: 'zzz', panel: 'panel' }, { box: 'panel', panel: 'aaa' }]) {
    const root = project({ [PAGE]: page(panel('A'), panel('B')) }, dirs);
    const r = await conv(root);
    const tag = `(box in ${dirs.box}, panel in ${dirs.panel})`;
    eq(`UI-WEB-232 UI-WEB-198 no mark is inferred: the panel needs no slot for the text of a nested box that matches a combination ${tag}`, `0 ${SUMMARY(0, 4, 0, 0)}`, `${r.code} ${r.lines.filter((l) => !l.startsWith('CONVERT-COPY')).join('|')}`);
    eq(`UI-WEB-197 the nested boxes and the panels all convert ${tag}`, [`CONVERT-COPY ${at(PAGE, 2)} DS-BOX a,b`, `CONVERT-COPY ${at(PAGE, 2)} DS-PANEL default`, `CONVERT-COPY ${at(PAGE, 3)} DS-BOX a,b`, `CONVERT-COPY ${at(PAGE, 3)} DS-PANEL default`].join('|'), r.lines.filter((l) => l.startsWith('CONVERT-COPY')).join('|'));
    eq(`UI-WEB-232 the sample of the panel has no slot ${tag}`, panelWith(inst('One')) + '\n', read(root, SAMPLE(dirs.panel)));
    eq(`UI-WEB-197 the copies of the panel keep the box as an instance of two states ${tag}`, page(converted('A'), converted('B')), read(root, PAGE));
  }

  // ---- UI-WEB-197: a copy of the box that stays a copy for good does not keep the other copies of the box from converting ------------------------------
  for (const dirs of [{ box: 'box', panel: 'panel' }, { box: 'zzz', panel: 'panel' }, { box: 'panel', panel: 'aaa' }]) {
    // The third copy of the box holds a nested copy of a one-state element that no state matches: it stays a copy, and the box has an unconverted
    // nested copy for as long as the run lasts. The result for the two panels must be the same as without that copy.
    const stuck = '<span data-ds="DS-BOX@1" class="box">T<em data-ds="DS-ZED@1" class="zed zed-q">z</em></span>';
    const root = project({
      [PAGE]: page(panel('A'), panel('B'), stuck),
      [`${DIR('zed')}/design/zed.json`]: passport('DS-ZED', DIR('zed'), 'zed', ['default']),
      [`${DIR('zed')}/design/zed.css`]: '.zed { }\n',
      [SAMPLE('zed')]: '<em data-ds="DS-ZED@1" class="zed">z</em>\n',
    }, dirs);
    const r = await conv(root);
    const tag = `(box in ${dirs.box}, panel in ${dirs.panel})`;
    eq(`UI-WEB-197 UI-WEB-198 no mark is inferred for the panel although another copy of the box stays a copy ${tag}`, '', r.lines.filter((l) => l.startsWith('CONVERT-MARK')).join('|'));
    eq(`UI-WEB-232 the sample of the panel has no slot although another copy of the box stays a copy ${tag}`, panelWith(inst('One')) + '\n', read(root, SAMPLE(dirs.panel)));
    eq(`UI-WEB-197 the two panels and their boxes convert whatever other copy of the box exists ${tag}`, [`CONVERT-COPY ${at(PAGE, 2)} DS-BOX a,b`, `CONVERT-COPY ${at(PAGE, 2)} DS-PANEL default`, `CONVERT-COPY ${at(PAGE, 3)} DS-BOX a,b`, `CONVERT-COPY ${at(PAGE, 3)} DS-PANEL default`].join('|'), r.lines.filter((l) => l.startsWith('CONVERT-COPY')).join('|'));
    eq(`UI-WEB-197 the stuck copy is reported as unmatched, twice (the box and the nested element) ${tag}`, `1 ${SUMMARY(0, 4, 2, 0)}`, `${r.code} ${r.lines[r.lines.length - 1]}`.replace(/^(\d+) (.*)$/, '$1 $2'));
  }

  finish('ui-web-embed convert nested combination (a nested copy that matches only a combination of states converts before the marks of the outer element are inferred)');
})();
