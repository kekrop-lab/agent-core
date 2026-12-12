// tests/lib/ui-web-embed-closed-slot-nested-cases.cjs -- the cases of tests/ui-web-embed.test.sh for `data-ds-closed-slot` at the node where the
// expansion of an instance B writes it from B's own sample while B stands in the slot fill of another instance A (fact UI-WEB-427, with
// UI-WEB-399 and UI-WEB-401). The slot that A passes through is the slot element of an unmarked copy of another element inside A's sample (a
// nested root with no `data-ds-state`), so B stands below that copy, not directly below A: `refresh` writes the attribute into the expansion of
// B and `check` must accept what `refresh` wrote, in a screen, in the sample of an element X and in a fill within a fill. A hand-written
// attribute on an instance in such a fill whose own sample does not write it there, and one on a copy outside every fill, stay
// `EMBED-CLOSED-SLOT ... outside a passed-through place`. The fixture is a project of neutral elements (a card whose sample holds a panel copy
// with a slot, a block that closes the slot of its tray, a tray whose root is a slot, a box, a page), a screen and a layout; no Storybook, no
// browser. The command runs in process. Node core only.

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
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN = `${SCREEN_DIR}/design/samples/default.html`;
const LAYOUT_DIR = 'src/app/layouts/main';
const LAYOUT = `${LAYOUT_DIR}/design/samples/default.html`;

const CLOSED = ' data-ds-closed-slot="content"';
// The box has a slot named `content`, the same name as the slot of the tray that holds it below.
const BOX = '<div data-ds="DS-BOX@1" class="box"><span class="box__label" data-ds-text="label">Box</span><div class="box__body" data-ds-slot="content">Empty</div></div>\n';
const box = (label, body) => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><span class="box__label" data-ds-text="label">${label}</span><div class="box__body" data-ds-slot="content">${body}</div></div>`;
// The tray is a slot itself (its root). The block B closes that slot: its sample writes the attribute at the tray.
const TRAY = '<div data-ds="DS-TRAY@1" class="tray" data-ds-slot="content">Empty</div>\n';
const tray = (body, attr = '') => `<div data-ds="DS-TRAY@1" class="tray" data-ds-state="default" data-ds-slot="content"${attr}>${body}</div>`;
const BLOCK = `<section data-ds="DS-BLOCK@1" class="block">${tray(box('Box', 'A'), CLOSED)}</section>\n`;
// The card embeds a copy of the panel that has no state (not an instance) and passes the slot of that copy through.
const PANEL = '<div data-ds="DS-PANEL@1" class="panel"><h2 data-ds-text="title">T</h2><div class="panel__body" data-ds-slot="body">Empty</div></div>\n';
const CARD = '<div data-ds="DS-CARD@1" class="card"><div data-ds="DS-PANEL@1" class="panel"><h2 data-ds-text="title">T</h2><div class="panel__body" data-ds-slot="body">Empty</div></div></div>\n';
const card = (fill) => `<div data-ds="DS-CARD@1" class="card" data-ds-state="default"><div data-ds="DS-PANEL@1" class="panel"><h2 data-ds-text="title">T</h2><div class="panel__body" data-ds-slot="body">${fill}</div></div></div>`;
// An instance of the block as the author wrote it before `refresh`.
const BARE = '<section data-ds="DS-BLOCK@1" data-ds-state="default"></section>';

function passport(id, dir) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }], events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

// `files` replaces or adds files by path.
function project(files = {}) {
  const root = tmp('ui-web-embed-closed-slot-nested');
  const samples = { card: CARD, panel: PANEL, block: BLOCK, box: BOX, tray: TRAY, page: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n' };
  for (const [dir, text] of Object.entries(samples)) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(`DS-${dir.toUpperCase()}`, DIR(dir)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    put(root, SAMPLE(dir), text);
  }
  put(root, `${SCREEN_DIR}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: [{ name: 'default', sample: SCREEN }] });
  put(root, SCREEN, '<div class="screen__row"><i>x</i></div>\n');
  put(root, `${LAYOUT_DIR}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: LAYOUT }] });
  put(root, LAYOUT, '<div class="layout__side"><i>x</i></div>\n');
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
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
const OUTSIDE = 'outside a passed-through place';
const inScreen = (inner) => `<div class="screen__row">\n${inner}\n</div>\n`;
const inPage = (inner) => `<main data-ds="DS-PAGE@1" class="page">\n${inner}\n</main>\n`;

(async () => {
  // The block in the fill of a card in three places: a screen, the sample of an element X (the page), and a fill within a fill.
  const where = [
    ['a screen', SCREEN, inScreen(card(`\n${BARE}\n`))],
    ['the sample of an element X', PAGE, inPage(card(`\n${BARE}\n`))],
    ['a fill within a fill', SCREEN, inScreen(card(`\n${card(`\n${BARE}\n`)}\n`))],
  ];
  // The check on the sample of the block alone is clean: the attribute stands in its own sample.
  eq('UI-WEB-427 the sample of the block with the attribute is clean on its own', '0|', await (async () => { const c = await exec(project(), 'check'); return `${c.code}|${closedLines(c).join('|')}`; })());
  for (const [label, rel, text] of where) {
    const root = project({ [rel]: text });
    await exec(root, 'refresh');
    const after = read(root, rel);
    check(`UI-WEB-427 UI-WEB-399 refresh in ${label} writes the attribute at the tray inside the expansion of the block`, after.includes(`data-ds-slot="content"${CLOSED}>`), after);
    const c = await exec(root, 'check');
    eq(`UI-WEB-427 UI-WEB-401 check accepts in ${label} what refresh wrote, with no EMBED-CLOSED-SLOT`, '0|', `${c.code}|${closedLines(c).join('|')}`);
    await exec(root, 'refresh');
    eq(`UI-WEB-427 a second refresh in ${label} changes nothing`, after, read(root, rel));
  }

  // The refusals that stay: the sample of the tray writes no attribute, so a hand-written one on a tray in a fill is refused, and so is one on a
  // copy in a screen that stands in no fill at all.
  const refused = [
    ['a tray in the fill of a card in a screen', SCREEN, inScreen(card(`\n${tray('x', CLOSED)}\n`))],
    ['a tray in the fill of a card in the sample of an element X', PAGE, inPage(card(`\n${tray('x', CLOSED)}\n`))],
    ['a tray in a panel copy that stands in no fill of a screen', SCREEN, inScreen(`<div data-ds="DS-PANEL@1" class="panel"><div class="panel__body" data-ds-slot="body">\n${tray('x', CLOSED)}\n</div></div>`)],
  ];
  for (const [label, rel, text] of refused) {
    const root = project({ [rel]: text });
    const r = await exec(root, 'check');
    check(`UI-WEB-427 UI-WEB-401 the attribute written by hand on ${label}, whose sample writes none there, is still refused`, closedLines(r).length === 1 && closedLines(r)[0].endsWith(OUTSIDE), JSON.stringify(r.lines));
    await exec(root, 'refresh');
    eq(`UI-WEB-427 UI-WEB-402 and refresh leaves ${label} as it is`, text, read(root, rel));
  }

  finish('ui-web embed closed slot nested (the attribute that the expansion of an instance writes from its own sample, accepted where the instance stands below the slot of an unmarked copy that a card passes through: a screen, the sample of an element, a fill within a fill; the hand-written attribute still refused)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
