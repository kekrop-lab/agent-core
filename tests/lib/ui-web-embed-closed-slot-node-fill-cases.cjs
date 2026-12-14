// tests/lib/ui-web-embed-closed-slot-node-fill-cases.cjs -- the cases of tests/ui-web-embed-closed-slot-node-fill.test.sh for `data-ds-closed-slot` at the node where the
// expansion of a nested instance Z writes it from Z's own sample, while Z stands inside an instance Y that fills a node slot or a template slot of an
// instance X (Task #1368; fact UI-WEB-427, with UI-WEB-155, UI-WEB-161, UI-WEB-401, UI-WEB-486, UI-WEB-525). The fill of Y is recorded by `data-ds-fill` (UI-WEB-525), by
// the v2.60.0 form `data-ds-slot` for a node slot (UI-WEB-486), and by `data-ds-fill` on a template slot (UI-WEB-511). `refresh` writes the expansion, the
// attribute of Z included, and `check` must accept what `refresh` wrote: a second `refresh` changes nothing. The same attribute written by hand where no
// sample writes it stays refused. The fixture is a project of neutral elements (a block that closes the slot of its tray, a tray, a box, a panel that nests
// a block, a row with a node slot, a card with a template slot, a page); no Storybook, no browser. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name) => `${DIR(name)}/design/samples/default.html`;
const PAGE = SAMPLE('page');

const CLOSED = ' data-ds-closed-slot="content"';
const BOX = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="content">Empty</div></div>\n';
const box = (label, body) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">${label}</span><div class="box__body" data-ds-slot="content">${body}</div></div>`;
const TRAY = '<div data-ds="DS-TRAY@1" class="tray" data-ds-slot="content">Empty</div>\n';
const tray = (body, attr = '') => `<div data-ds="DS-TRAY@1" class="tray" data-ds-state="default" data-ds-slot="content"${attr}>${body}</div>`;
// The block (Z): its sample fills the slot of its tray itself and closes it.
const BLOCK = `<section data-ds="DS-BLOCK@1" class="block">${tray(box('Box', 'A'), CLOSED)}</section>\n`;
const block = () => `<section data-ds="DS-BLOCK@1" class="block" data-ds-state="default">${tray(box('Box', 'A'), CLOSED)}</section>`;
// The panel (Y): its sample nests an instance of the block.
const PANEL = `<section data-ds="DS-PANEL@1" class="panel">${block()}</section>\n`;
const panel = (rec = '', inner = block()) => `<section data-ds="DS-PANEL@1" class="panel" data-ds-state="default"${rec}>${inner}</section>`;
const bare = (rec = '') => `<section data-ds="DS-PANEL@1" data-ds-state="default"${rec}></section>`;
// The row (X): a node slot `total`, the default node being a plain element. The card (X'): a template slot `extra`.
const VALA = '<b data-ds="DS-VALA@1" class="vala" data-ds-text="atext">A</b>\n';
const VALA_AT = '<b data-ds="DS-VALA@1" class="vala" data-ds-state="default" data-ds-slot="total">A</b>';
const ROW = '<div data-ds="DS-ROW@1" class="row">' + tray(box('Box', '<span class="row__name" data-ds-text="name">Name</span>' + VALA_AT), CLOSED) + '</div>\n';
const row = (n) => `<div data-ds="DS-ROW@1" class="row" data-ds-state="default">${tray(box('Box', `<span class="row__name">Name</span>${n}`), CLOSED)}</div>`;
// The card: the template slot `extra` stands in the closed fill of the tray of its sample, as the node slot of the row does.
const CARD = '<article data-ds="DS-CARD@1" class="card">' + tray('<h3 class="card__title" data-ds-text="title">Title</h3><template data-ds-slot="extra"></template>', CLOSED) + '</article>\n';
const card = (n) => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">${tray(`<h3 class="card__title">Title</h3>${n}`, CLOSED)}</article>`;
const page = (...lines) => `<main data-ds="DS-PAGE@1" class="page">\n${lines.map((l) => `  ${l}`).join('\n')}\n</main>\n`;

function passport(id, dir) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }], events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
function project(pageSample) {
  const root = tmp('ui-web-embed-closed-slot-node-fill');
  const samples = { block: BLOCK, box: BOX, tray: TRAY, panel: PANEL, row: ROW, vala: VALA, card: CARD, page: pageSample };
  for (const [dir, text] of Object.entries(samples)) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(`DS-${dir.toUpperCase()}`, DIR(dir)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    put(root, SAMPLE(dir), text);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, lines: [e.message] };
    throw e;
  }
}
const closedLines = (r) => r.lines.filter((l) => l.startsWith('EMBED-CLOSED-SLOT'));

(async () => {
  const fills = [
    ['a node slot filled with data-ds-fill', page(tray(row(bare(' data-ds-fill="total"')))), ' data-ds-fill="total"'],
    ['a node slot filled with the legacy data-ds-slot', page(tray(row(bare(' data-ds-slot="total"')))), ' data-ds-slot="total"'],
    ['a template slot filled with data-ds-fill', page(tray(card(bare(' data-ds-fill="extra"')))), ' data-ds-fill="extra"'],
  ];
  for (const [label, text, rec] of fills) {
    const root = project(text);
    await exec(root, 'refresh');
    const after = read(root, PAGE);
    check(`UI-WEB-427 UI-WEB-399 refresh writes the attribute at the tray of the nested block in ${label}`, after.includes(`data-ds-slot="content"${CLOSED}>`) && after.includes(rec), after);
    const c = await exec(root, 'check');
    eq(`UI-WEB-427 UI-WEB-401 UI-WEB-161 check accepts what refresh wrote in ${label}, with no EMBED-CLOSED-SLOT`, '0|', `${c.code}|${closedLines(c).join('|')}`);
    const again = await exec(root, 'refresh');
    eq(`UI-WEB-155 a second refresh in ${label} exits 0 and changes nothing`, `0|${after}`, `${again.code}|${read(root, PAGE)}`);
  }

  // The refusal that stays: the box in the nested block, whose sample writes the attribute at no node of the box, carries one written by hand in the same fill.
  const handmade = project(fills[0][1]);
  await exec(handmade, 'refresh');
  const good = read(handmade, PAGE);
  const mark = '<div class="box__body" data-ds-slot="content">A</div>';
  check('the refreshed page holds the box body to be marked', good.split(mark).length === 2, good);
  put(handmade, PAGE, good.replace(mark, '<div class="box__body" data-ds-slot="content"' + CLOSED + '>A</div>'));
  const r = await exec(handmade, 'check');
  check('UI-WEB-427 UI-WEB-401 the attribute written by hand where no sample writes it, inside a node-slot fill, is still refused', closedLines(r).length === 1 && closedLines(r)[0].endsWith('outside a passed-through place'), JSON.stringify(r.lines));

  finish('ui-web embed closed slot node fill (the attribute that the expansion of a nested instance writes from its own sample, accepted inside an instance that fills a node slot or a template slot; the hand-written attribute still refused)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
