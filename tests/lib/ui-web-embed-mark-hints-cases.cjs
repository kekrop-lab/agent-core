// tests/lib/ui-web-embed-mark-hints-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the marks that two findings name (Task #1462,
// Issues #1459 and #1460; facts UI-WEB-665 to UI-WEB-670, UI-WEB-162, UI-WEB-392, UI-DSG-150, UI-DSG-151): the tail of
// `EMBED-STATE-INDISTINCT` (a closed slot), the tail of `EMBED-DRIFT` (a node slot) and the `EMBED-NESTED-STATE` line of `refresh`. Every tail
// that `check` prints here is written as it says, on a copy of the project, and the finding is then gone with no new one (ui-web-embed-tail-proof.cjs). The fixture is a project of neutral elements (a form with a content slot, an entry
// that holds it, a list of offers with two states, a box that shows it, a panel that holds the box, a page). The command runs in process.
// Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { prove } = require('./ui-web-embed-tail-proof.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const markup = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-markup.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;

function passport(id, dir, states, baseState) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], ...(baseState ? { base: baseState } : {}), states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
// `elements` maps a directory name to {state: sample text}; `bases` names the base state of an element of several states that combine.
function project(elements, bases = {}) {
  const root = tmp('ui-web-embed-mark-hints');
  for (const [dir, states] of Object.entries(elements)) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(`DS-${dir.toUpperCase()}`, DIR(dir), Object.keys(states), bases[dir]));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), `${text}\n`);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const plainRun = async (root, command, ...extra) => {
  const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
  return { code: r.code, lines: r.lines };
};
const run = async (root, command, ...extra) => {
  const r = await plainRun(root, command, ...extra);
  if (command === 'check') await prove(root, r.lines, async (copy) => (await plainRun(copy, 'check', ...extra)).lines, check);
  return r;
};
// `eq` takes the expected value first; the cases read the other way round.
const is = (label, actual, expected) => eq(label, expected, actual);
const has = (lines, prefix) => lines.filter((l) => l.startsWith(prefix));
// Writes `text` in place of every `from` of the file `rel`; a `from` that is not there fails the case that applies a mark.
const edit = (root, rel, from, to) => {
  const t = read(root, rel);
  if (!t.includes(from)) throw new Error(`${rel} holds no ${from}`);
  put(root, rel, t.split(from).join(to));
};
const sum = (r) => `${r.code} ${r.lines.join('|')}`;

// ---- the closed slot: fixtures ----

const FORM = '<form data-ds="DS-FORM@1" data-ds-slot="content"><input></form>';
const form = (inner, extra = '') => `<form data-ds="DS-FORM@1" data-ds-state="default" data-ds-slot="content"${extra}>${inner}</form>`;
const entry = (inner, more = '') => `<div data-ds="DS-ENTRY@1">${inner}${more}</div>`;
const NAME_INPUT = '<input name="name">';
const CHILD = `${NAME_INPUT}<select></select>`;
const entries = (first, second) => project({ form: { default: FORM }, entry: { default: entry(first), child: entry(second) } });
const INDISTINCT = 'EMBED-STATE-INDISTINCT';
const CLOSE_TAIL = (slot, nid) => `; the samples differ only inside slot "${slot}" of ${nid}: data-ds-closed-slot="${slot}" on it, directly behind data-ds-slot, in every state sample makes that content part of the state`;
const LINE = (name, s1, s2) => `${INDISTINCT} ${SAMPLE(name, s2)}:1 DS-${name.toUpperCase()} ${s1} ${s2}`;
// Applies the closed slot the tail names to every state sample of the element.
const close = (root, name, states, slot) => {
  for (const s of states) edit(root, SAMPLE(name, s), `data-ds-slot="${slot}"`, `data-ds-slot="${slot}" data-ds-closed-slot="${slot}"`);
};

// ---- the node slot: fixtures ----

const chips = '<section data-ds="DS-OFFERS@1" data-ds-state="default"><b>one</b><b>two</b></section>';
const none = '<section data-ds="DS-OFFERS@1" data-ds-state="empty"><p>None yet.</p></section>';
const OFFERS = { default: '<section data-ds="DS-OFFERS@1" data-ds-state="default"><b>one</b><b>two</b></section>'.replace(' data-ds-state="default"', ''), empty: none.replace(' data-ds-state="empty"', '') };
const BOX = '<div data-ds="DS-BOX@1" data-ds-slot="content"><i>x</i></div>';
const box = (inner, state = 'default') => `<div data-ds="DS-BOX@1" data-ds-state="${state}" data-ds-slot="content" data-ds-closed-slot="content">${inner}</div>`;
const panel = (inner, title = 'Title') => `<article data-ds="DS-PANEL@1"><h2>${title}</h2>${box(inner)}</article>`;
const panelCopy = (inner, state = 'default', title = 'Title') => `<article data-ds="DS-PANEL@1" data-ds-state="${state}"><h2>${title}</h2>${box(inner)}</article>`;
const page = (...lines) => `<main data-ds="DS-PAGE@1">\n${lines.join('\n')}\n</main>`;
const WHERE = 'behind data-ds-state at the end of the start tag';
const NODE_TAIL = (nid, held, sampled, id) => `; nested ${nid} holds the state "${held}", the sample "${sampled}": data-ds-slot="<name>" on its root, ${WHERE}, in every state sample of ${id} and in this copy lets a copy choose`;
const HAS_TAIL = (nid, held, sampled, slot) => `; nested ${nid} holds the state "${held}", the sample "${sampled}": data-ds-slot="${slot}" on its root, ${WHERE}, in this copy lets a copy choose`;
const PAGE = SAMPLE('page');
const DRIFT = (id, line = 2) => `EMBED-DRIFT ${PAGE}:${line} ${id} default`;
const NSTATE = (id, nid, old, now, line = 2) => `EMBED-NESTED-STATE ${PAGE}:${line} ${id} ${nid} "${old}" "${now}"`;
const panels = (copy, sample = chips) => project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(sample) }, page: { default: page(copy) } });
// Writes a node slot, named by `name()`, on the root of each nested instance of `nid` in the files `rels`, after the attributes of its start
// tag, where the expansion writes a record.
const nodeSlot = (root, rels, nid, name = () => 'mine') => {
  for (const rel of rels) {
    const t = read(root, rel);
    const out = t.replace(new RegExp(`(<[a-z]+ data-ds="${nid}@1" data-ds-state="[^"]*"[^>]*)>`, 'g'), (_, tag) => `${tag} data-ds-slot="${name()}">`);
    if (out === t) throw new Error(`${rel} holds no instance of ${nid}`);
    put(root, rel, out);
  }
};

async function main() {
  // ---- #1459 as filed ----
  {
    const root = entries(form(NAME_INPUT), form(CHILD));
    const want = `${LINE('entry', 'default', 'child')}${CLOSE_TAIL('content', 'DS-FORM')}`;
    const r = await run(root, 'check');
    is('UI-WEB-665 UI-WEB-666: the case of #1459 gives the tail, the beginning of the line unchanged', sum(r), `1 ${want}`);
    is('UI-WEB-666: refresh prints the same line', (await run(root, 'refresh')).lines.join('|'), want);
    close(root, 'entry', ['default', 'child'], 'content');
    is('UI-WEB-665: with the mark the tail names the pair is distinct', sum(await run(root, 'check')), '0 ui-web-embed: OK (2 checked, 0 unmarked)');
  }
  {
    const root = entries(form(NAME_INPUT), form(NAME_INPUT));
    is('UI-WEB-665: equal samples get no tail', sum(await run(root, 'check')), `1 ${LINE('entry', 'default', 'child')}`);
  }
  {
    // A listed text outside the slot differs: closing the slot would still make the pair distinct, but the samples differ elsewhere too.
    const marked = (t) => `<span data-ds-text="title">${t}</span>`;
    const root = project({ form: { default: FORM }, entry: { default: entry(form(NAME_INPUT), marked('a')), child: entry(form(CHILD), marked('b')) } });
    is('UI-WEB-665: a pair that differs also at an owned place outside the slot gets no tail', sum(await run(root, 'check')), `1 ${LINE('entry', 'default', 'child')}`);
  }
  {
    // Three states, one equal to another: only the pairs that the slot tells apart get the tail.
    const root = project({ form: { default: FORM }, entry: { default: entry(form(NAME_INPUT)), child: entry(form(CHILD)), twin: entry(form(CHILD)) } });
    const lines = (await run(root, 'check')).lines;
    is('UI-WEB-665: a tail per pair that the closed slot separates, none for the equal pair', lines.join('|'), [
      `${LINE('entry', 'child', 'twin')}`, `${LINE('entry', 'default', 'child')}${CLOSE_TAIL('content', 'DS-FORM')}`, `${LINE('entry', 'default', 'twin')}${CLOSE_TAIL('content', 'DS-FORM')}`,
    ].sort().join('|'));
  }
  {
    // Two slots that differ: the first in document order and the count.
    const pane = '<aside data-ds="DS-PANE@1" data-ds-slot="extra"><u></u></aside>';
    const paneUse = (inner) => `<aside data-ds="DS-PANE@1" data-ds-state="default" data-ds-slot="extra">${inner}</aside>`;
    const sample = (a, b) => `<div data-ds="DS-ENTRY@1">${form(a)}${paneUse(b)}</div>`;
    const root = project({ form: { default: FORM }, pane: { default: pane }, entry: { default: sample(NAME_INPUT, '<u></u>'), child: sample(CHILD, '<u></u><u></u>') } });
    const want = `${LINE('entry', 'default', 'child')}; the samples differ only inside 2 slots, the first "content" of DS-FORM: data-ds-closed-slot="content" on it, directly behind data-ds-slot, in every state sample makes that content part of the state`;
    is('UI-WEB-666: several clearing slots name the first and their count', sum(await run(root, 'check')), `1 ${want}`);
    close(root, 'entry', ['default', 'child'], 'content');
    is('UI-WEB-665: the mark on that one slot clears the finding', sum(await run(root, 'check')), '0 ui-web-embed: OK (4 checked, 0 unmarked)');
  }
  {
    // A slot with equal content beside the one that differs is not counted.
    const pane = '<aside data-ds="DS-PANE@1" data-ds-slot="extra"><u></u></aside>';
    const paneUse = '<aside data-ds="DS-PANE@1" data-ds-state="default" data-ds-slot="extra"><u></u></aside>';
    const sample = (a) => `<div data-ds="DS-ENTRY@1">${paneUse}${form(a)}</div>`;
    const root = project({ form: { default: FORM }, pane: { default: pane }, entry: { default: sample(NAME_INPUT), child: sample(CHILD) } });
    is('UI-WEB-665: a slot that does not clear the pair is not counted', sum(await run(root, 'check')), `1 ${LINE('entry', 'default', 'child')}${CLOSE_TAIL('content', 'DS-FORM')}`);
  }

  {
    // The slot is a plain element inside the nested instance, with further attributes behind `data-ds-slot`.
    const crate = '<div data-ds="DS-CRATE@1"><div data-ds-slot="content" class="b">x</div></div>';
    const use = (inner) => entry(`<div data-ds="DS-CRATE@1" data-ds-state="default"><div data-ds-slot="content" class="b">${inner}</div></div>`);
    const root = project({ crate: { default: crate }, entry: { default: use('one'), child: use('two') } });
    is('UI-WEB-666: a slot element with further attributes behind data-ds-slot', sum(await run(root, 'check')), `1 ${LINE('entry', 'default', 'child')}${CLOSE_TAIL('content', 'DS-CRATE')}`);
    for (const s of ['default', 'child']) edit(root, SAMPLE('entry', s), 'data-ds-slot="content" class="b"', 'data-ds-slot="content" data-ds-closed-slot="content" class="b"');
    is('UI-WEB-666: the attribute directly behind data-ds-slot clears it and nothing drifts', (await run(root, 'check')).code, 0);
  }

  // ---- #1460 as filed ----
  {
    const root = panels(panelCopy(none));
    const want = `${DRIFT('DS-PANEL')}${NODE_TAIL('DS-OFFERS', 'empty', 'default', 'DS-PANEL')}`;
    is('UI-WEB-667 UI-WEB-668 UI-WEB-162: the case of #1460 gives the tail', sum(await run(root, 'check')), `1 ${want}`);
    nodeSlot(root, [SAMPLE('panel'), PAGE], 'DS-OFFERS');
    is('UI-WEB-667: with the node slot the tail names the drift is gone', sum(await run(root, 'check')), '0 ui-web-embed: OK (4 checked, 0 unmarked)');
  }
  {
    const root = panels(panelCopy(none));
    const before = read(root, PAGE);
    const r = await run(root, 'refresh');
    is('UI-WEB-669: refresh names the nested element and both states, and stays a success', sum(r), `0 ${NSTATE('DS-PANEL', 'DS-OFFERS', 'empty', 'default')}|ui-web-embed: OK (1 refreshed, 3 unchanged)`);
    is('UI-WEB-669: what refresh writes is the sample\'s state', read(root, PAGE), before.replace(none, chips));
    is('UI-WEB-669: an instance left untouched prints none', (await run(root, 'refresh')).lines.join('|'), 'ui-web-embed: OK (0 refreshed, 4 unchanged)');
    is('UI-WEB-669: check prints none', (await run(root, 'check')).lines.join('|'), 'ui-web-embed: OK (4 checked, 0 unmarked)');
  }
  {
    // A wrong inside under the held state is the nested element's own drift once the slot is there.
    const wrong = none.replace('None yet.', 'Other');
    const root = panels(panelCopy(wrong));
    is('UI-WEB-667: the nested instance of another state is judged by its own sample', (await run(root, 'check')).lines.join('|'), `EMBED-DRIFT ${PAGE}:2 DS-OFFERS empty|${DRIFT('DS-PANEL')}${NODE_TAIL('DS-OFFERS', 'empty', 'default', 'DS-PANEL')}`);
    nodeSlot(root, [SAMPLE('panel'), PAGE], 'DS-OFFERS');
    is('UI-WEB-667: with the slot only that element drifts', (await run(root, 'check')).lines.join('|'), `EMBED-DRIFT ${PAGE}:2 DS-OFFERS empty`);
  }

  // ---- drifts that the node slot would not clear ----
  {
    const bare = async (label, root) => {
      const lines = has((await run(root, 'check')).lines, 'EMBED-DRIFT ');
      check(label, lines.length > 0 && lines.every((l) => !l.includes(';')), lines.join('|'));
    };
    await bare('UI-WEB-667: another difference remains', panels(panelCopy(none).replace('<h2>Title</h2>', '<h2>Other</h2>')));
    // The debt line is never tailed, and `--release` makes it a failing drift that no slot clears.
    const old = panels(panelCopy(none).replace('DS-PANEL@1', 'DS-PANEL@0'));
    is('UI-WEB-667: the debt line has no tail', (await run(old, 'check')).lines.filter((l) => l.startsWith('DEBT-')).join('|'), `DEBT-EMBED-DRIFT ${PAGE}:2 DS-PANEL@0 default, current version is 1`);
    is('UI-WEB-667: an old version tag remains, so the failing line of --release has none', (await run(old, 'check', '--release')).lines.join('|'), DRIFT('DS-PANEL'));
    // The nested instance is named for itself and keeps its bytes (UI-WEB-153), so nothing drifts around it: no drift line, and so no tail.
    const gone = (await run(panels(panelCopy(none.replace('"empty"', '"gone"'))), 'check')).lines;
    check('UI-WEB-667: an undeclared held state', has(gone, 'EMBED-UNKNOWN-STATE ').length === 1 && has(gone, 'EMBED-DRIFT ').length === 0 && gone.every((l) => !l.includes(';')), gone.join('|'));
    await bare('UI-WEB-667: a root of the sample that records a closed slot', panels(panelCopy(none), chips.replace('data-ds-state="default"', 'data-ds-state="default" data-ds-closed-slot="x"')));
    await bare('UI-WEB-667: only some of the roots have a slot in the sample', project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(`${chips.replace('data-ds-state="default"', 'data-ds-state="default" data-ds-slot="one"')}${chips}`) }, page: { default: page(panelCopy(`${none}${none}`)) } }));
    await bare('UI-WEB-667: no nested state differs', panels(panelCopy(chips.replace('two', 'three'))));
    // The offers lie inside the card's own sample: no node slot of the panel is possible there.
    const card = (inner) => `<div data-ds="DS-CARD@1">${inner}</div>`;
    const cardUse = (inner) => `<div data-ds="DS-CARD@1" data-ds-state="default">${inner}</div>`;
    const deep = project({ offers: OFFERS, card: { default: card(chips) }, shelf: { default: `<nav data-ds="DS-SHELF@1">${cardUse(chips)}</nav>` }, page: { default: page(`<nav data-ds="DS-SHELF@1" data-ds-state="default">${cardUse(none)}</nav>`) } });
    const lines = (await run(deep, 'check')).lines;
    check('UI-WEB-667: no tail for the element that holds the nested one through another sample', lines.some((l) => l === DRIFT('DS-SHELF')), lines.join('|'));
  }

  // ---- levels, several nested instances, combinations ----
  {
    // Two levels: the panel is itself embedded in a shelf, which holds it in an own fill of nothing: the tail is at the level that can mark.
    const shelf = project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(chips) }, page: { default: page(panelCopy(none), panelCopy(chips), panelCopy(none)) } });
    const want = [2, 4].map((n) => `${DRIFT('DS-PANEL', n)}${NODE_TAIL('DS-OFFERS', 'empty', 'default', 'DS-PANEL')}`).sort();
    is('UI-WEB-668: every drifted copy gets the tail, the clean one none', (await run(shelf, 'check')).lines.join('|'), want.join('|'));
    nodeSlot(shelf, [SAMPLE('panel')], 'DS-OFFERS');
    edit(shelf, PAGE, none, none.replace('"empty"', '"empty" data-ds-slot="mine"'));
    is('UI-WEB-667: the named mark in each copy that drifted clears them', (await run(shelf, 'check')).code, 0);
  }
  {
    // Several nested instances: the first and the count, and one name each.
    const root = project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(`${chips}${chips}`) }, page: { default: page(panelCopy(`${none}${none}`)) } });
    const many = `${DRIFT('DS-PANEL')}; 2 nested instances hold another state than the sample, the first DS-OFFERS holds the state "empty", the sample "default": data-ds-slot="<name>" on the root of each, one name each, ${WHERE}, in every state sample of DS-PANEL and in this copy lets a copy choose`;
    is('UI-WEB-668: several nested instances', (await run(root, 'check')).lines.join('|'), many);
    const refreshed = await run(root, 'refresh');
    is('UI-WEB-669: one line per instance, the first and the count', refreshed.lines.filter((l) => l.startsWith('EMBED-NESTED')).join('|'), `${NSTATE('DS-PANEL', 'DS-OFFERS', 'empty', 'default')} (first of 2)`);
    put(root, PAGE, `${page(panelCopy(`${none}${none}`))}\n`);
    for (const rel of [SAMPLE('panel'), PAGE]) {
      let n = 0;
      nodeSlot(root, [rel], 'DS-OFFERS', () => `n${++n}`);
    }
    is('UI-WEB-667: a name each clears the drift', (await run(root, 'check')).code, 0);
  }
  {
    // A combination of states: the node slot goes into the base sample and into every named one.
    const sample = (title, flag) => `<article data-ds="DS-PANEL@1"><h2${flag}>${title}</h2>${box(chips)}</article>`;
    const root = project({ offers: OFFERS, box: { default: BOX }, panel: { default: sample('Title', ''), hot: sample('Title', ' data-hot="1"'), late: `<article data-ds="DS-PANEL@1"><h2>Title</h2><small>late</small>${box(chips)}</article>` }, page: { default: page('') } }, { panel: 'default' });
    put(root, PAGE, `${page('<article data-ds="DS-PANEL@1" data-ds-state="hot late"></article>')}\n`);
    await run(root, 'refresh');
    edit(root, PAGE, chips, none);
    const lines = (await run(root, 'check')).lines;
    is('UI-WEB-667: a combination of states gets the tail', lines.join('|'), `EMBED-DRIFT ${PAGE}:2 DS-PANEL hot,late${NODE_TAIL('DS-OFFERS', 'empty', 'default', 'DS-PANEL')}`);
    nodeSlot(root, [SAMPLE('panel'), SAMPLE('panel', 'hot'), SAMPLE('panel', 'late'), PAGE], 'DS-OFFERS');
    is('UI-WEB-667: the mark in every read sample clears it', (await run(root, 'check')).code, 0);
  }

  // ---- the nested root at the top of the sample, and three levels ----
  {
    const flat = (inner) => `<article data-ds="DS-PANEL@1">${inner}</article>`;
    const root = project({ offers: OFFERS, panel: { default: flat(chips) }, page: { default: page(`<article data-ds="DS-PANEL@1" data-ds-state="default">${none}</article>`) } });
    is('UI-WEB-667: a nested instance at the top of the sample', (await run(root, 'check')).lines.join('|'), `${DRIFT('DS-PANEL')}${NODE_TAIL('DS-OFFERS', 'empty', 'default', 'DS-PANEL')}`);
    nodeSlot(root, [SAMPLE('panel'), PAGE], 'DS-OFFERS');
    is('UI-WEB-667: the slot at the top of the sample clears it', (await run(root, 'check')).code, 0);
  }
  {
    const crate = (inner) => `<div data-ds="DS-CRATE@1" data-ds-state="default" data-ds-slot="content" data-ds-closed-slot="content">${inner}</div>`;
    const three = (offers) => box(crate(offers));
    const root = project({ offers: OFFERS, box: { default: BOX }, crate: { default: BOX.replace('DS-BOX', 'DS-CRATE') }, panel: { default: `<article data-ds="DS-PANEL@1">${three(chips)}</article>` }, page: { default: page(`<article data-ds="DS-PANEL@1" data-ds-state="default">${three(none)}</article>`) } });
    const lines = has((await run(root, 'check')).lines, DRIFT('DS-PANEL'));
    is('UI-WEB-667: three levels of nesting', lines.join('|'), `${DRIFT('DS-PANEL')}${NODE_TAIL('DS-OFFERS', 'empty', 'default', 'DS-PANEL')}`);
    nodeSlot(root, [SAMPLE('panel'), PAGE], 'DS-OFFERS');
    is('UI-WEB-667: the slot three levels down clears it', (await run(root, 'check')).code, 0);
  }
  {
    // The form stands in the closed fill of a box: its slot, which holds text only, passes through from there (UI-WEB-430).
    const root = project({ form: { default: FORM }, box: { default: BOX }, entry: { default: entry(box(form('one'))), child: entry(box(form('two'))) } });
    is('UI-WEB-665: a slot of a nested instance inside a closed fill', sum(await run(root, 'check')), `1 ${LINE('entry', 'default', 'child')}${CLOSE_TAIL('content', 'DS-FORM')}`);
    for (const s of ['default', 'child']) edit(root, SAMPLE('entry', s), 'data-ds="DS-FORM@1" data-ds-state="default" data-ds-slot="content"', 'data-ds="DS-FORM@1" data-ds-state="default" data-ds-slot="content" data-ds-closed-slot="content"');
    is('UI-WEB-665: the mark clears it', (await run(root, 'check')).code, 0);
  }

  // ---- the slot the sample already records (UI-WEB-667, UI-WEB-668) ----
  {
    const sample = chips.replace('data-ds-state="default"', 'data-ds-state="default" data-ds-slot="already"');
    const root = panels(panelCopy(none), sample);
    is('UI-WEB-668: the copy takes the name of the slot the sample records', (await run(root, 'check')).lines.join('|'), `${DRIFT('DS-PANEL')}${HAS_TAIL('DS-OFFERS', 'empty', 'default', 'already')}`);
  }
  {
    const named = (name) => chips.replace('data-ds-state="default"', `data-ds-state="default" data-ds-slot="${name}"`);
    const root = project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(`${named('one')}${named('two')}`) }, page: { default: page(panelCopy(`${none}${none}`)) } });
    const want = `${DRIFT('DS-PANEL')}; 2 nested instances hold another state than the sample, the first DS-OFFERS holds the state "empty", the sample "default": data-ds-slot="one" on the root of the first and the name of its sample on each other, ${WHERE}, in this copy lets a copy choose`;
    is('UI-WEB-668: several existing slots', (await plainRun(root, 'check')).lines.join('|'), want);
    edit(root, PAGE, `${none}${none}`, `${none.replace('"empty"', '"empty" data-ds-slot="one"')}${none.replace('"empty"', '"empty" data-ds-slot="two"')}`);
    is('UI-WEB-667: each root takes the name of its sample', (await run(root, 'check')).code, 0);
  }

  // ---- UI-WEB-670: a trial that would leave a new finding gives no tail ----
  {
    // The two states of the panel differ only in the state of the nested element: a node slot would make them indistinct.
    const root = project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(chips), bare: panel(none) }, page: { default: page(panelCopy(none)) } });
    is('UI-WEB-670: a node slot that would make two states indistinct gives no tail', (await run(root, 'check')).lines.join('|'), DRIFT('DS-PANEL'));
  }
  {
    // A state that is not read holds the node too, and there the slot cannot stand.
    const root = project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(chips), other: panel(chips.replace('data-ds-state="default"', 'data-ds-state="default" data-ds-slot="taken"'), 'Other') }, page: { default: page(panelCopy(none)) } });
    const lines = has((await run(root, 'check')).lines, 'EMBED-DRIFT ');
    check('UI-WEB-670: a node that cannot take the mark in a state that is not read gives no tail', lines.includes(DRIFT('DS-PANEL')), lines.join('|'));
  }
  {
    // The mark goes into the state sample that is not read as well: the tail says every state sample.
    const root = project({ offers: OFFERS, box: { default: BOX }, panel: { default: panel(chips), other: panel(chips, 'Other') }, page: { default: page(panelCopy(none)) } });
    is('UI-WEB-670: a second state that holds the node takes the mark too', (await run(root, 'check')).lines.join('|'), `${DRIFT('DS-PANEL')}${NODE_TAIL('DS-OFFERS', 'empty', 'default', 'DS-PANEL')}`);
  }
  {
    // A third state holds the form at the same place inside the fill of a box, where a closed slot is refused.
    const wrap = (tag, attrs, inner) => `<div data-ds="DS-ENTRY@1"><${tag}${attrs}>${inner}</${tag}></div>`;
    const root = project({ form: { default: FORM }, box: { default: BOX }, entry: { default: wrap('div', '', form(NAME_INPUT)), child: wrap('div', '', form(CHILD)), boxed: wrap('div', ' data-ds="DS-BOX@1" data-ds-state="default" data-ds-slot="content"', form(NAME_INPUT)) } });
    const lines = (await run(root, 'check')).lines;
    check('UI-WEB-670: a mark that is refused in another state gives no tail', lines.includes(LINE('entry', 'default', 'child')), lines.join('|'));
  }
  {
    const root = entries(form(NAME_INPUT), form(CHILD));
    put(root, SAMPLE('entry', 'third'), `${entry(form(CHILD, ''), '<b></b>')}\n`);
    put(root, `${DIR('entry')}/design/entry.json`, passport('DS-ENTRY', DIR('entry'), ['default', 'child', 'third']));
    const lines = (await run(root, 'check')).lines;
    is('UI-WEB-665: the mark is tried in every state sample that has the slot, the third one too', lines.join('|'), `${LINE('entry', 'default', 'child')}${CLOSE_TAIL('content', 'DS-FORM')}`);
  }

  // ---- UI-WEB-669: only what is written is named ----
  {
    const card = (inner) => `<div data-ds="DS-CARD@1">${inner}</div>`;
    const cardUse = (inner) => `<div data-ds="DS-CARD@1" data-ds-state="default">${inner}</div>`;
    const sample = `<article data-ds="DS-PANEL@1">${box('<b>x</b>')}</article>`;
    const root = project({ offers: OFFERS, card: { default: card(chips) }, box: { default: BOX }, panel: { default: sample }, page: { default: page(`<article data-ds="DS-PANEL@1" data-ds-state="default">${box(cardUse(none))}</article>`) } });
    const r = await plainRun(root, 'refresh');
    check('UI-WEB-669: an instance that the expansion throws away prints no line', !read(root, PAGE).includes('DS-CARD') && !r.lines.some((l) => l.includes('DS-CARD DS-OFFERS')), r.lines.join('|'));
  }
  {
    const card = (inner) => `<div data-ds="DS-CARD@1">${inner}</div>`;
    const cardUse = (inner) => `<div data-ds="DS-CARD@1" data-ds-state="default">${inner}</div>`;
    const root = project({ offers: OFFERS, card: { default: card(chips) }, box: { default: BOX }, page: { default: page(`<div data-ds="DS-BOX@1" data-ds-state="default" data-ds-slot="content">${cardUse(none)}</div>`) } });
    const r = await plainRun(root, 'refresh');
    is('UI-WEB-669: an instance in a kept fill that is written prints its line', has(r.lines, 'EMBED-NESTED').join('|'), NSTATE('DS-CARD', 'DS-OFFERS', 'empty', 'default'));
    check('and what it names is in the file', read(root, PAGE).includes(cardUse(chips)), read(root, PAGE));
  }
  {
    const elements = markup.elements;
    const applyEdits = markup.applyEdits;
    markup.elements = (text) => {
      if (new Error().stack.includes('nestedState')) throw new Error('trial');
      return elements(text);
    };
    try {
      const root = panels(panelCopy(none));
      const before = read(root, PAGE);
      is('UI-WEB-669: an exception at the line takes neither the write nor the status', sum(await plainRun(root, 'refresh')), '0 ui-web-embed: OK (1 refreshed, 3 unchanged)');
      is('UI-WEB-669: the bytes are those of a refresh', read(root, PAGE), before.replace(none, chips));
    } finally { markup.elements = elements; markup.applyEdits = applyEdits; }
  }

  // ---- convert asks for no tail and prints no nested state line ----
  {
    const root = panels(panelCopy(none));
    const r = await run(root, 'convert', '--dry-run');
    check('UI-WEB-669: convert prints no EMBED-NESTED-STATE', r.lines.every((l) => !l.startsWith('EMBED-NESTED')), r.lines.join('|'));
  }

  // ---- a trial that throws leaves the finding without a tail ----
  {
    const applyEdits = markup.applyEdits;
    markup.applyEdits = (text, edits) => {
      if (edits.some((e) => /^ data-ds-(closed-)?slot="/.test(e.insert))) throw new Error('trial');
      return applyEdits(text, edits);
    };
    try {
      is('UI-WEB-665: an exception in a trial keeps the indistinct finding', sum(await run(entries(form(NAME_INPUT), form(CHILD)), 'check')), `1 ${LINE('entry', 'default', 'child')}`);
      is('UI-WEB-667: an exception in a trial keeps the drift finding', sum(await run(panels(panelCopy(none)), 'check')), `1 ${DRIFT('DS-PANEL')}`);
    } finally { markup.applyEdits = applyEdits; }
  }

  // ---- the instructions of the Designer ----
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    for (const s of ['**Which mark when a composite holds a nested element.**', 'close the slot: `data-ds-closed-slot`, in every state sample', 'write a node slot: `data-ds-slot="<name>"`', 'only inside that node are `EMBED-STATE-INDISTINCT`']) {
      check(`UI-DSG-150: style.md says ${s}`, style.includes(s));
    }
    for (const s of ['A tail on `EMBED-STATE-INDISTINCT` or `EMBED-DRIFT` names the mark that clears the finding.', 'After an `EMBED-NESTED-STATE` line from `refresh`']) check(`UI-DSG-151: style.md says ${s}`, style.includes(s));
  }
  finish('ui-web-embed-mark-hints');
}

main();
