// tests/lib/ui-web-embed-optional-attr-cases.cjs — the cases of tests/ui-web-embed.test.sh for the optional text-valued attribute (Task #1340,
// facts UI-WEB-464 to UI-WEB-470, UI-DSG-104, and the facts they edit, named in the label of each case): a `<name>@<attr>` entry may stand on
// an element whose sample lacks `<attr>`; an instance carries the attribute or leaves it out, the expansion writes it at the end of the
// start tag in the order of the entries, it is no change of any state and no conflict, `convert` infers such an entry from a copy that holds
// the attribute, and `hidden` and a text-valued name in `data-ds-attr` stay refused. The command runs in process on a fixture project of
// neutral elements; no Storybook, no browser. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page');
const at = (n) => `${PAGE}:${n}`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;

// An element that marks an optional `aria-label` on its root, in the base state and in two states that add a class each.
const opt = (cls) => `<button data-ds="DS-OPT@1" class="${cls}" data-ds-text="tip@aria-label">Go</button>\n`;
const OPT = { default: opt('o'), compact: opt('o o-compact'), wide: opt('o o-wide') };
// An element with two optional attributes on its root, `cap` before `lab` in the entries, and one on an inner element after a record.
const TWO = {
  default: '<p data-ds="DS-TWO@1" class="two" data-ds-text="cap@title lab@aria-label">x</p>\n',
  a: '<p data-ds="DS-TWO@1" class="two two-a" data-ds-text="cap@title lab@aria-label">x</p>\n',
};
const INNER = {
  default: '<div data-ds="DS-INNER@1" class="i"><span class="i__t" lang="en" data-ds-text="hint@title">x</span></div>\n',
  // the entry stands before the last attribute of the sample: the written attribute still goes behind it
  last: '<div data-ds="DS-INNER@1" class="i i-last"><span class="i__t" data-ds-text="hint@title" lang="en">x</span></div>\n',
};
// Two states that each set the attribute the base marks as optional, with a different value, and one that adds a class.
const cnf = (cls, extra = '', id = 'DS-CNF') => `<p data-ds="${id}@1" class="${cls}" data-ds-text="tip@title"${extra}>x</p>\n`;
const CNF = { default: cnf('c'), a: cnf('c c-a'), b: cnf('c c-b') };
// The same entry, with two states whose own samples hold the attribute (with the entry, an ordinary text mark there) and one that does not.
const CNH = { default: cnf('h', '', 'DS-CNH'), h1: cnf('h h-1', ' title="1"', 'DS-CNH'), h2: cnf('h h-2', ' title="2"', 'DS-CNH'), p: cnf('h h-p', '', 'DS-CNH') };
// An element whose sample marks nothing: `convert` infers the optional entry from the copies.
const pln = (cls) => `<button data-ds="DS-PLN@1" class="${cls}">Go</button>\n`;
// An element whose BASE sample alone marks the optional `aria-label` (with a text entry beside it): the entry is element-wide, so the state samples
// that lack the mark neither lose it nor conflict at the `data-ds-text` of the root. `s3` drops the text mark of the base as well.
const ew = (cls, list) => `<button data-ds="DS-EW@1" class="${cls}"${list === null ? '' : ` data-ds-text="${list}"`}>Go</button>\n`;
const EW = { default: ew('e', 't tip@aria-label'), s1: ew('e e-1', 't'), s2: ew('e e-2', 't'), s3: ew('e e-3', null), s4: ew('e e-4', 'tip@aria-label t') };
// Three optional entries that two states list in another order each: the order of an optional entry is no change of a state.
const ex = (cls, list) => `<img data-ds="DS-EX@1" class="${cls}" data-ds-text="${list}">\n`;
const EX = { default: ex('x', 'p@title q@aria-label r@alt'), x: ex('x x-x', 'q@aria-label p@title r@alt'), y: ex('x x-y', 'r@alt p@title q@aria-label') };
// A state that holds the attribute its base marks as optional, and lists a second entry after it: its order of the entries stays in a composition.
const od = (cls, attrs, list) => `<button data-ds="DS-OD@1" class="${cls}"${attrs} data-ds-text="${list}">Go</button>\n`;
const OD = { default: od('d', '', 'tip@aria-label'), i: od('d d-i', ' aria-label="I" title="T"', 'tip@aria-label cap@title'), j: od('d d-j', '', 'tip@aria-label') };
const PLN = { default: pln('pl'), a: pln('pl pl-a') };
// The attribute that a sample declares owned, beside an optional entry for the same name, and `hidden`.
const BAD_A = '<button data-ds="DS-BADA@1" class="b" data-ds-text="tip@aria-label" data-ds-attr="aria-label">Go</button>\n';
const BAD_H = '<button data-ds="DS-BADH@1" class="b" data-ds-text="tip@aria-label" data-ds-attr="hidden">Go</button>\n';
const BAD_T = '<button data-ds="DS-BADT@1" class="b" data-ds-text="tip@title" data-ds-attr="title">Go</button>\n';
// A sample whose entry names an attribute the sample lacks and that is no text-valued attribute, and one whose entry occurs twice.
const BAD_N = '<button data-ds="DS-BADN@1" class="b" data-ds-text="tip@hidden">Go</button>\n';
const BAD_2 = '<button data-ds="DS-BAD2@1" class="b" data-ds-text="a@title b@title">Go</button>\n';
// A sample with an unmarked copy of another element inside: its mark on a node that lacks the attribute is a mark of the wrapping element
// (a passed-through node, UI-WEB-336).
const WRAP = { default: '<section data-ds="DS-WRAP@1" class="w"><button data-ds="DS-OPT@1" class="o" data-ds-text="tip@aria-label">Go</button></section>\n' };

const ELEMENTS = [
  ['opt', 'DS-OPT', OPT], ['two', 'DS-TWO', TWO], ['inner', 'DS-INNER', INNER], ['cnf', 'DS-CNF', CNF], ['cnh', 'DS-CNH', CNH], ['pln', 'DS-PLN', PLN], ['ew', 'DS-EW', EW], ['ex', 'DS-EX', EX], ['od', 'DS-OD', OD],
];
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';

function passport(id, dir, names) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
// A project of the elements above and a page; `only` keeps the elements named, `files` replaces or adds files, `extra` adds elements.
function project(files = {}, only = null, extra = []) {
  const root = tmp('ui-web-embed-optional');
  for (const [dir, id, states] of [...ELEMENTS, ...extra]) {
    if (only !== null && !only.includes(id) && !extra.some((x) => x[1] === id)) continue;
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(states)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(states)) put(root, SAMPLE(dir, name), text);
  }
  put(root, `${DIR('page')}/design/page.json`, passport('DS-PAGE', DIR('page'), ['default']));
  put(root, `${DIR('page')}/design/page.css`, '.page { }\n');
  put(root, PAGE, PAGE_SAMPLE);
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(files)) put(root, rel, content);
  return root;
}
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const exec = async (root, command, args = []) => {
  const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
  return { code: r.code, lines: r.lines };
};
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
// The lines about the page sample only (the samples of the elements are judged in every run too).
const sumPage = (r) => `${r.code} ${r.lines.filter((l) => l.includes(PAGE)).join('|')}`;
const OK = (r, u) => `0 ui-web-embed: OK (${r} refreshed, ${u} unchanged)`;
const CHECK_OK = (n) => `0 ui-web-embed: OK (${n} checked, 0 unmarked)`;

(async () => {
  // ---- UI-WEB-464 UI-WEB-465 UI-WEB-176 UI-WEB-177: the expansion writes the optional attribute at the end of the start tag ------------------------------
  {
    const inst = (extra) => `<button data-ds="DS-OPT@1" data-ds-state="default"${extra}></button>`;
    const root = project({ [PAGE]: page('<button data-ds="DS-OPT@1" data-ds-state="default" data-ds-text="tip@aria-label" aria-label=\'Save "all"\'></button>') }, ['DS-OPT']);
    eq('UI-WEB-464 UI-WEB-465 a sample whose entry names an attribute the element lacks is a source: the instance is refreshed, the attribute written as the instance has it, quotes included', OK(1, 0), sum(await exec(root, 'refresh')));
    eq('UI-WEB-465 UI-WEB-177 the expansion has the class, then the records, then the optional attribute last, before `>`', page('<button data-ds="DS-OPT@1" class="o" data-ds-state="default" data-ds-text="tip@aria-label" aria-label=\'Save "all"\'>Go</button>'), read(root, PAGE));
    eq('UI-WEB-465 UI-WEB-155 a second refresh changes nothing', OK(0, 1), sum(await exec(root, 'refresh')));
    eq('UI-WEB-465 and check is clean', CHECK_OK(1), sum(await exec(root, 'check')));

    // an instance that does not list the entry has no attribute: there is no default and none is written
    const none = project({ [PAGE]: page(inst('')) }, ['DS-OPT']);
    await exec(none, 'refresh');
    eq('UI-WEB-464 an instance that does not list the entry has the element without the attribute: no space or other byte stands for it', page('<button data-ds="DS-OPT@1" class="o" data-ds-state="default">Go</button>'), read(none, PAGE));

    // an empty value is a value: the attribute is carried, written as `aria-label=""`
    const empty = project({ [PAGE]: page(inst(' data-ds-text="tip@aria-label" aria-label=""')) }, ['DS-OPT']);
    await exec(empty, 'refresh');
    eq('UI-WEB-464 UI-WEB-176 an attribute carried with an empty value is carried, written as the instance has it', page('<button data-ds="DS-OPT@1" class="o" data-ds-state="default" data-ds-text="tip@aria-label" aria-label="">Go</button>'), read(empty, PAGE));

    // the attribute carried elsewhere in the start tag than the end is moved there by the refresh; check reports it as drift first
    const before = project({ [PAGE]: page('<button data-ds="DS-OPT@1" aria-label="Save" data-ds-state="default" data-ds-text="tip@aria-label"></button>') }, ['DS-OPT']);
    eq('UI-WEB-465 UI-WEB-466 UI-WEB-161 an instance that carries the attribute elsewhere in the start tag than the end is drift, as any other byte that is not the expansion', `1 EMBED-DRIFT ${at(3)} DS-OPT default`, sumPage(await exec(before, 'check')));
    await exec(before, 'refresh');
    eq('UI-WEB-465 UI-WEB-176 the refresh writes it at the end of the start tag', page('<button data-ds="DS-OPT@1" class="o" data-ds-state="default" data-ds-text="tip@aria-label" aria-label="Save">Go</button>'), read(before, PAGE));

    // an entry listed on an instance that has no such attribute: EMBED-NO-TARGET as before
    const noTarget = project({ [PAGE]: page(inst(' data-ds-text="tip@aria-label"')) }, ['DS-OPT']);
    eq('UI-WEB-464 UI-WEB-181 a listed entry whose element of the instance has no such attribute is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${at(3)} DS-OPT default tip@aria-label`, sumPage(await exec(noTarget, 'refresh')));
  }

  // ---- UI-WEB-465: several optional attributes of one element, in the order of the entries; one on an inner element --------------------------------------
  {
    const two = project({ [PAGE]: page('<p data-ds="DS-TWO@1" data-ds-state="default" data-ds-text="lab@aria-label cap@title" aria-label="L" title="C"></p>') }, ['DS-TWO']);
    await exec(two, 'refresh');
    eq('UI-WEB-465 several optional attributes of one element follow one another in the order of the entries of the sample (`cap@title` before `lab@aria-label`), whatever order the instance has', page('<p data-ds="DS-TWO@1" class="two" data-ds-state="default" data-ds-text="cap@title lab@aria-label" title="C" aria-label="L">x</p>'), read(two, PAGE));
    eq('UI-WEB-465 UI-WEB-155 a second refresh changes nothing', OK(0, 1), sum(await exec(two, 'refresh')));
    const only = project({ [PAGE]: page('<p data-ds="DS-TWO@1" data-ds-state="default" data-ds-text="lab@aria-label" aria-label="L"></p>') }, ['DS-TWO']);
    await exec(only, 'refresh');
    eq('UI-WEB-465 an instance that carries only one of two optional attributes writes only that one', page('<p data-ds="DS-TWO@1" class="two" data-ds-state="default" data-ds-text="lab@aria-label" aria-label="L">x</p>'), read(only, PAGE));

    // a non-root element: after the last attribute of its start tag, the record of the entry kept where the sample has it
    const inner = project({ [PAGE]: page('<div data-ds="DS-INNER@1" data-ds-state="default"><span data-ds-text="hint@title" title="T"></span></div>') }, ['DS-INNER']);
    await exec(inner, 'refresh');
    eq('UI-WEB-465 UI-WEB-177 on an element below the root the attribute stands after the last attribute of the start tag, the record in the place of the sample', page('<div data-ds="DS-INNER@1" class="i" data-ds-state="default"><span class="i__t" lang="en" data-ds-text="hint@title" title="T">x</span></div>'), read(inner, PAGE));
    const last = project({ [PAGE]: page('<div data-ds="DS-INNER@1" data-ds-state="last"><span data-ds-text="hint@title" title="T"></span></div>') }, ['DS-INNER']);
    await exec(last, 'refresh');
    eq('UI-WEB-465 the same where the sample has an attribute after the record: the written attribute is behind it', page('<div data-ds="DS-INNER@1" class="i i-last" data-ds-state="last"><span class="i__t" data-ds-text="hint@title" lang="en" title="T">x</span></div>'), read(last, PAGE));
    eq('UI-WEB-465 UI-WEB-155 and the refresh is stable', OK(0, 1), sum(await exec(last, 'refresh')));
  }

  // ---- UI-WEB-464: an entry on an element that holds the attribute behaves as before -------------------------------------------------------------------------
  {
    const held = '<button data-ds="DS-HELD@1" class="h" title="dflt" data-ds-text="tip@title">Go</button>\n';
    const els = [['held', 'DS-HELD', { default: held }]];
    const by = project({ [PAGE]: page('<button data-ds="DS-HELD@1" data-ds-state="default" data-ds-text="tip@title" title="T"></button>') }, ['DS-HELD'], els);
    await exec(by, 'refresh');
    eq('UI-WEB-464 an entry on an element that has the attribute: the sample value is the default, the instance value stands where the sample has it', page('<button data-ds="DS-HELD@1" class="h" title="T" data-ds-state="default" data-ds-text="tip@title">Go</button>'), read(by, PAGE));
    const dflt = project({ [PAGE]: page('<button data-ds="DS-HELD@1" data-ds-state="default"></button>') }, ['DS-HELD'], els);
    await exec(dflt, 'refresh');
    eq('UI-WEB-464 an instance that does not list the entry has the default of the sample', page('<button data-ds="DS-HELD@1" class="h" title="dflt" data-ds-state="default">Go</button>'), read(dflt, PAGE));
  }

  // ---- UI-WEB-464 UI-WEB-174 UI-WEB-182: the rules of the entries stay; UI-WEB-336 UI-WEB-469: a passed-through node ----------------------------------------
  {
    for (const [label, id, sample, why] of [
      ['an entry whose attribute is none of the five (hidden)', 'DS-BADN', BAD_N, 'entry "tip@hidden" is not <name> or <name>@<attr>'],
      ['two entries naming one attribute on an element that lacks it', 'DS-BAD2', BAD_2, 'two entries name the attribute title of one element'],
    ]) {
      const dir = id.toLowerCase().replace('-', '');
      const root = project({ [PAGE]: page(`<button data-ds="${id}@1" data-ds-state="default"></button>`) }, [], [[dir, id, { default: sample }]]);
      eq(`UI-WEB-174 UI-WEB-464 UI-WEB-182 ${label} breaks the rules of the marks`, `1 EMBED-SOURCE-UNPARSABLE ${at(3)} ${id} default ${SAMPLE(dir)} mark rule broken: ${why}`, sumPage(await exec(root, 'refresh')));
    }
    // the node of a nested instance in the sample lacks the attribute: the entry there is a mark of the wrapping element
    const wrap = project({ [PAGE]: page('<section data-ds="DS-WRAP@1" data-ds-state="default"><button data-ds="DS-OPT@1" data-ds-text="tip@aria-label" aria-label="L"></button></section>') }, [], [['wrap', 'DS-WRAP', WRAP]]);
    eq('UI-WEB-336 UI-WEB-469 a mark on a node of an unmarked copy in the sample that lacks the attribute is accepted: the sample of the wrapping element is a source', OK(1, 0), sum(await exec(wrap, 'refresh')));
    eq('UI-WEB-336 UI-WEB-465 the instance of the wrapping element carries the attribute at that node, at the end of its start tag, the record kept on the node', page('<section data-ds="DS-WRAP@1" class="w" data-ds-state="default"><button data-ds="DS-OPT@1" class="o" data-ds-text="tip@aria-label" aria-label="L">Go</button></section>'), read(wrap, PAGE));
    eq('UI-WEB-336 UI-WEB-155 a second refresh changes nothing', OK(0, 1), sum(await exec(wrap, 'refresh')));
  }

  // ---- UI-WEB-466 UI-WEB-467 UI-WEB-222: it is no change of any state, no conflict -------------------------------------------------------------------------
  {
    const inst = (state, extra) => `<p data-ds="DS-CNF@1" data-ds-state="${state}"${extra}></p>`;
    const root = project({ [PAGE]: page(inst('a b', ' data-ds-text="tip@title" title="Z"')) }, ['DS-CNF']);
    eq('UI-WEB-467 UI-WEB-222 two states that set the optional attribute differently are no conflict, whatever the combination', OK(1, 0), sum(await exec(root, 'refresh')));
    eq('UI-WEB-467 UI-WEB-466 the expansion has the classes of both states and the attribute of the instance, written by no state', page('<p data-ds="DS-CNF@1" class="c c-a c-b" data-ds-state="a b" data-ds-text="tip@title" title="Z">x</p>'), read(root, PAGE));
    const plain = project({ [PAGE]: page(inst('a b', '')) }, ['DS-CNF']);
    await exec(plain, 'refresh');
    eq('UI-WEB-467 an instance that does not carry the attribute has none of the value any state sets: no value of it is written from a state', page('<p data-ds="DS-CNF@1" class="c c-a c-b" data-ds-state="a b">x</p>'), read(plain, PAGE));
    check('UI-WEB-467 EMBED-STATE-CONFLICT is never printed for the place of an optional attribute', !sum(await exec(plain, 'check')).includes('EMBED-STATE-CONFLICT'));

    // convert: a copy carrying the attribute together with any combination of states matches it
    const conv = project({ [PAGE]: page('<p data-ds="DS-CNF@1" class="c c-a c-b" title="Q">x</p>') }, ['DS-CNF']);
    eq('UI-WEB-466 UI-WEB-418 UI-WEB-244 a copy of two states that carries the optional attribute with any value matches that combination', `0 CONVERT-COPY ${at(3)} DS-CNF a,b|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(conv, 'convert')));
    eq('UI-WEB-466 UI-WEB-204 the instance has the records before the attribute, which stays the last of the start tag', page('<p data-ds="DS-CNF@1" class="c c-a c-b" data-ds-state="a b" data-ds-text="tip@title" title="Q">x</p>'), read(conv, PAGE));
    eq('UI-WEB-466 UI-WEB-211 the refresh writes nothing after the conversion', OK(0, 1), sum(await exec(conv, 'refresh')));
    eq('UI-WEB-466 and check is clean', CHECK_OK(1), sum(await exec(conv, 'check')));
    const without = project({ [PAGE]: page('<p data-ds="DS-CNF@1" class="c c-a c-b">x</p>') }, ['DS-CNF']);
    eq('UI-WEB-466 the same copy without the attribute matches the same combination', `0 CONVERT-COPY ${at(3)} DS-CNF a,b|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(without, 'convert')));
    eq('UI-WEB-466 and its instance lists no entry and carries no attribute', page('<p data-ds="DS-CNF@1" class="c c-a c-b" data-ds-state="a b">x</p>'), read(without, PAGE));
    // a copy that carries the attribute elsewhere in the start tag is no difference: the order of attributes is not compared (UI-WEB-479), the attribute is written where UI-WEB-465 puts it
    const elsewhere = project({ [PAGE]: page('<p data-ds="DS-CNF@1" title="Q" class="c c-a c-b">x</p>') }, ['DS-CNF']);
    const r = await exec(elsewhere, 'convert');
    eq('UI-WEB-466 UI-WEB-479 a copy that carries the attribute elsewhere than the end of the start tag matches the combination all the same', `0 CONVERT-COPY ${at(3)} DS-CNF a,b|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-466 UI-WEB-481 and its instance carries the attribute where UI-WEB-465 puts it, at the end', page('<p data-ds="DS-CNF@1" class="c c-a c-b" data-ds-state="a b" data-ds-text="tip@title" title="Q">x</p>'), read(elsewhere, PAGE));
  }

  // ---- UI-WEB-467: where a state's own sample holds the attribute at the node, the entry is an ordinary text mark there and in every composition ----------
  {
    const inst = (state, extra = '') => `<p data-ds="DS-CNH@1" data-ds-state="${state}"${extra}></p>`;
    const alone = project({ [PAGE]: page(inst('h1')) }, ['DS-CNH']);
    await exec(alone, 'refresh');
    eq('UI-WEB-467 an instance of a state that holds the attribute has the state\'s value as the default, the entry unlisted', page('<p data-ds="DS-CNH@1" class="h h-1" title="1" data-ds-state="h1">x</p>'), read(alone, PAGE));
    const combo = project({ [PAGE]: page(inst('h1 p')) }, ['DS-CNH']);
    eq('UI-WEB-467 UI-WEB-221 in a composition that includes the state the attribute is not dropped', OK(1, 0), sum(await exec(combo, 'refresh')));
    eq('UI-WEB-467 the composed expansion holds the state\'s value', page('<p data-ds="DS-CNH@1" class="h h-1 h-p" title="1" data-ds-state="h1 p">x</p>'), read(combo, PAGE));
    eq('UI-WEB-467 UI-WEB-155 it is no drift: a second refresh changes nothing and check is clean', `${OK(0, 1)}|${CHECK_OK(1)}`, `${sum(await exec(combo, 'refresh'))}|${sum(await exec(combo, 'check'))}`);
    const over = project({ [PAGE]: page(inst('h1 p', ' data-ds-text="tip@title" title="Own"')) }, ['DS-CNH']);
    await exec(over, 'refresh');
    eq('UI-WEB-467 an instance may override the value of the state in the composition', page('<p data-ds="DS-CNH@1" class="h h-1 h-p" title="Own" data-ds-state="h1 p" data-ds-text="tip@title">x</p>'), read(over, PAGE));
    const two = project({ [PAGE]: page(inst('h1 h2')) }, ['DS-CNH']);
    eq('UI-WEB-467 UI-WEB-222 two states that hold the attribute with different values conflict there as for any text mark', true, sum(await exec(two, 'refresh')).includes('EMBED-STATE-CONFLICT'));
    const cleared = project({ [PAGE]: page(inst('h1 h2', ' data-ds-text="tip@title" title="Own"')) }, ['DS-CNH']);
    eq('UI-WEB-467 and an override of the entry clears it', OK(1, 0), sum(await exec(cleared, 'refresh')));
    // a state that holds the attribute is matched as an ordinary mark by convert; one that lacks it takes the attribute as optional
    const copy = project({ [PAGE]: page('<p data-ds="DS-CNH@1" class="h h-p" title="Q">x</p>') }, ['DS-CNH']);
    eq('UI-WEB-466 a copy of a state that lacks the attribute carries it as optional with any value', `0 CONVERT-COPY ${at(3)} DS-CNH p|ui-web-embed: convert 0 elements marked, 1 copies converted, 0 unmatched, 0 ambiguous`, sum(await exec(copy, 'convert')));
  }

  // ---- UI-WEB-468 UI-WEB-199 UI-WEB-202: convert infers the entry from the copies --------------------------------------------------------------------------
  {
    const copies = [
      '<button data-ds="DS-PLN@1" class="pl" aria-label="Save">Go</button>',
      '<button data-ds="DS-PLN@1" class="pl pl-a">Go</button>',
      '<button data-ds="DS-PLN@1" class="pl pl-a" aria-label="Open" title="Hello">Go</button>',
    ];
    const root = project({ [PAGE]: page(...copies) }, ['DS-PLN']);
    const dry = await exec(root, 'convert', ['--dry-run']);
    check('UI-WEB-468 UI-WEB-207 the dry run lists the marks it would write, an optional one among them', dry.lines.some((l) => l === `CONVERT-MARK ${SAMPLE('pln')}:1 DS-PLN default text aria-label-1@aria-label`) && dry.lines.some((l) => l === `CONVERT-MARK ${SAMPLE('pln', 'a')}:1 DS-PLN a text aria-label-1@aria-label`), sum(dry));
    const r = await exec(root, 'convert');
    eq('UI-WEB-468 UI-WEB-199 a copy that holds an attribute the sample lacks is aligned, so the entry is written and the copy converted, whatever the value; the second attribute of the third copy (`title`) is marked in the sample of its state too, in the order of the attributes the copy holds', true, r.lines.some((l) => l.startsWith(`CONVERT-COPY ${at(3)} DS-PLN default`)));
    const base = read(root, SAMPLE('pln'));
    eq('UI-WEB-468 UI-WEB-202 the entries are named `<attr>-<n>@<attr>` and written as the last attribute of the start tag; the sample still lacks the attributes, and holds the entry of the attributes a copy of another state gives (UI-WEB-468)', '<button data-ds="DS-PLN@1" class="pl" data-ds-text="aria-label-1@aria-label title-1@title">Go</button>\n', base);
    eq('UI-WEB-468 UI-WEB-204 the copy is the instance, listing the entry and keeping its attribute at the end', page('<button data-ds="DS-PLN@1" class="pl" data-ds-state="default" data-ds-text="aria-label-1@aria-label" aria-label="Save">Go</button>').split('\n')[2], read(root, PAGE).split('\n')[2]);
    eq('UI-WEB-468 UI-WEB-211 the refresh after the conversion writes nothing', OK(0, 3), sum(await exec(root, 'refresh')));
    eq('UI-WEB-468 UI-WEB-155 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));

    // a copy that holds none of the five attributes marks nothing: inference marks only a place where a copy differs
    const bare = project({ [PAGE]: page('<button data-ds="DS-PLN@1" class="pl">Go</button>') }, ['DS-PLN']);
    await exec(bare, 'convert');
    eq('UI-WEB-468 a sample that no copy gives the attribute is left unmarked', pln('pl'), read(bare, SAMPLE('pln')));
    // a copy that holds the attribute elsewhere than the end of the start tag is aligned all the same (UI-WEB-483): the entry is written and the copy converted
    const elsewhere = project({ [PAGE]: page('<button data-ds="DS-PLN@1" aria-label="Save" class="pl">Go</button>') }, ['DS-PLN']);
    const e = await exec(elsewhere, 'convert');
    eq('UI-WEB-468 UI-WEB-483 a copy that holds the attribute elsewhere than at the end of the start tag is aligned: the entry is written', '<button data-ds="DS-PLN@1" class="pl" data-ds-text="aria-label-1@aria-label">Go</button>\n', read(elsewhere, SAMPLE('pln')));
    check('UI-WEB-468 UI-WEB-481 and the copy is converted, with the attribute at the end of its start tag', e.lines.some((l) => l.startsWith(`CONVERT-COPY ${at(3)} DS-PLN`)) && read(elsewhere, PAGE).includes('<button data-ds="DS-PLN@1" class="pl" data-ds-state="default" data-ds-text="aria-label-1@aria-label" aria-label="Save">Go</button>'), sum(e) + read(elsewhere, PAGE));
    // an element that already has an entry for the attribute is not marked again
    const marked = project({ [PAGE]: page('<button data-ds="DS-PLN@1" class="pl" aria-label="Save">Go</button>'), [SAMPLE('pln')]: '<button data-ds="DS-PLN@1" class="pl" data-ds-text="own@aria-label">Go</button>\n' }, ['DS-PLN']);
    await exec(marked, 'convert');
    eq('UI-WEB-468 an element that has an entry for the attribute already is not marked again', '<button data-ds="DS-PLN@1" class="pl" data-ds-text="own@aria-label">Go</button>\n', read(marked, SAMPLE('pln')));
    // two attributes the copy holds: both marked, in the order of the entries, the copy converted
    const both = project({ [PAGE]: page('<button data-ds="DS-PLN@1" class="pl" aria-label="A" title="B">Go</button>') }, ['DS-PLN']);
    await exec(both, 'convert');
    eq('UI-WEB-468 UI-WEB-202 two attributes the sample lacks are two entries, `aria-label` before `title`', '<button data-ds="DS-PLN@1" class="pl" data-ds-text="aria-label-1@aria-label title-1@title">Go</button>\n', read(both, SAMPLE('pln')));
    eq('UI-WEB-465 UI-WEB-468 and the instance carries them in the order of the entries', page('<button data-ds="DS-PLN@1" class="pl" data-ds-state="default" data-ds-text="aria-label-1@aria-label title-1@title" aria-label="A" title="B">Go</button>'), read(both, PAGE));
  }

  // ---- UI-WEB-468: where a state holds the attribute at the node nothing is inferred; an inferred entry goes into every state sample that holds the node ----
  {
    // a state of the element holds the attribute at the node: the copy's attribute is no optional one, and no entry is written anywhere
    const hld = (cls, extra = '') => `<button data-ds="DS-HLD@1" class="${cls}"${extra}>Go</button>\n`;
    const held = { default: hld('hd'), a: hld('hd hd-a', ' title="T"'), b: hld('hd hd-b') };
    const root = project({ [PAGE]: page('<button data-ds="DS-HLD@1" class="hd hd-b" title="Q">Go</button>') }, [], [['hld', 'DS-HLD', held]]);
    const r = await exec(root, 'convert');
    check('UI-WEB-468 UI-WEB-467 a copy that carries an attribute which another state of the element holds at that node infers no entry: the copy stays unmatched', r.lines.some((l) => l.startsWith(`CONVERT-UNMATCHED ${at(3)} DS-HLD`)) && !r.lines.some((l) => l.startsWith('CONVERT-MARK')), sum(r));
    eq('UI-WEB-468 and no sample is marked', `${held.default}|${held.a}|${held.b}`, `${read(root, SAMPLE('hld'))}|${read(root, SAMPLE('hld', 'a'))}|${read(root, SAMPLE('hld', 'b'))}`);

    // a copy of one state feeds the entry into every state sample of the element, so a copy of a combination can carry it
    const three = { default: cnf('t', '', 'DS-TRE').replace(' data-ds-text="tip@title"', ''), a: cnf('t t-a', '', 'DS-TRE').replace(' data-ds-text="tip@title"', ''), b: cnf('t t-b', '', 'DS-TRE').replace(' data-ds-text="tip@title"', '') };
    const files = { [PAGE]: page('<p data-ds="DS-TRE@1" class="t t-a" title="One">x</p>', '<p data-ds="DS-TRE@1" class="t t-a t-b" title="Two">x</p>') };
    const fed = project(files, [], [['tre', 'DS-TRE', three]]);
    const d = await exec(fed, 'convert');
    eq('UI-WEB-468 the copy of a state converts, and so does the copy of the combination, which only the entry in every state sample makes possible', `CONVERT-COPY ${at(3)} DS-TRE a|CONVERT-COPY ${at(4)} DS-TRE a,b`, d.lines.filter((l) => l.startsWith('CONVERT-COPY')).join('|'));
    for (const st of ['default', 'a', 'b']) check(`UI-WEB-468 UI-WEB-202 the sample of ${st} holds the entry, written as the last attribute of the start tag`, /<p data-ds="DS-TRE@1" class="[^"]*" data-ds-text="title-1@title">x<\/p>/.test(read(fed, SAMPLE('tre', st))), read(fed, SAMPLE('tre', st)));
    eq('UI-WEB-468 UI-WEB-211 the refresh after it writes nothing', OK(0, 2), sum(await exec(fed, 'refresh')));
    // a state sample that has the entry for the attribute already is not marked again
    const own = { ...three, b: three.b.replace('>x</p>', ' data-ds-text="mine@title">x</p>') };
    const some = project(files, [], [['tre', 'DS-TRE', own]]);
    await exec(some, 'convert');
    eq('UI-WEB-468 a state sample that has an entry for the attribute is not marked again', own.b, read(some, SAMPLE('tre', 'b')));
  }

  // ---- UI-WEB-467 UI-WEB-464: an optional entry is element-wide, a state sample that lacks the mark does not remove it ------------------------------------
  {
    const inst = (state, extra = '') => `<button data-ds="DS-EW@1" data-ds-state="${state}"${extra}></button>`;
    const label = ' data-ds-text="tip@aria-label" aria-label="L"';
    for (const [state, cls] of [['s1', 'e e-1'], ['s1 s2', 'e e-1 e-2'], ['s1 s3', 'e e-1 e-3'], ['s1 s4', 'e e-1 e-4']]) {
      const root = project({ [PAGE]: page(inst(state, label)) }, ['DS-EW']);
      eq(`UI-WEB-467 an instance of \`${state}\` carries the attribute of an entry that only the base sample marks: no EMBED-NO-TARGET, no EMBED-STATE-CONFLICT`, OK(1, 0), sum(await exec(root, 'refresh')));
      check(`UI-WEB-467 UI-WEB-465 the expansion of \`${state}\` has the attribute last and the classes of the states`, read(root, PAGE).includes(`class="${cls}" data-ds-state="${state}"`) && /data-ds-text="tip@aria-label" aria-label="L">/.test(read(root, PAGE)), read(root, PAGE));
      eq(`UI-WEB-467 UI-WEB-155 \`${state}\`: a second refresh changes nothing and check is clean`, `${OK(0, 1)}|${CHECK_OK(1)}`, `${sum(await exec(root, 'refresh'))}|${sum(await exec(root, 'check'))}`);
    }
    const order = project({ [PAGE]: page('<img data-ds="DS-EX@1" data-ds-state="x y" data-ds-text="r@alt p@title" alt="A" title="T">') }, ['DS-EX']);
    eq('UI-WEB-467 UI-WEB-222 two states that list the optional entries in another order each are no conflict at the data-ds-text, and no state writes a value', OK(1, 0), sum(await exec(order, 'refresh')));
    eq('UI-WEB-465 the attributes follow in the order of the entries of the composed sample', page('<img data-ds="DS-EX@1" class="x x-x x-y" data-ds-state="x y" data-ds-text="p@title r@alt" title="T" alt="A">'), read(order, PAGE));
    const keep = project({ [PAGE]: page('<button data-ds="DS-OD@1" data-ds-state="i j" data-ds-text="tip@aria-label cap@title" aria-label="A" title="B"></button>') }, ['DS-OD']);
    eq('UI-WEB-467 an entry that a state holds the attribute for is an ordinary mark in the composition that includes it', OK(1, 0), sum(await exec(keep, 'refresh')));
    eq('UI-WEB-467 the state keeps the order of its entries and its attributes stand where its sample has them: no drift', page('<button data-ds="DS-OD@1" class="d d-i d-j" aria-label="A" title="B" data-ds-state="i j" data-ds-text="tip@aria-label cap@title">Go</button>'), read(keep, PAGE));
    eq('UI-WEB-467 UI-WEB-155 a second refresh changes nothing and check is clean', `${OK(0, 1)}|${CHECK_OK(1)}`, `${sum(await exec(keep, 'refresh'))}|${sum(await exec(keep, 'check'))}`);
    // an instance that does not list the entry has no attribute, and a copy of a combination carries it where the base alone marks it
    const none = project({ [PAGE]: page(inst('s1 s2')) }, ['DS-EW']);
    await exec(none, 'refresh');
    check('UI-WEB-467 an instance of two states that does not list the entry has no attribute', !read(none, PAGE).includes('aria-label'), read(none, PAGE));
    const copies = ['<button data-ds="DS-EW@1" class="e e-1" aria-label="A">Go</button>', '<button data-ds="DS-EW@1" class="e e-1 e-2" aria-label="B">Go</button>', '<button data-ds="DS-EW@1" class="e e-1 e-2">Go</button>'];
    const conv = project({ [PAGE]: page(...copies) }, ['DS-EW']);
    const c = await exec(conv, 'convert');
    eq('UI-WEB-467 UI-WEB-466 copies of a state and of a combination that carry the attribute match with only the base sample marked, as the one that does not', `0 CONVERT-COPY ${at(3)} DS-EW s1|CONVERT-COPY ${at(4)} DS-EW s1,s2|CONVERT-COPY ${at(5)} DS-EW s1,s2|${SUMMARY(0, 3, 0, 0)}`, sum(c));
    eq('UI-WEB-467 UI-WEB-211 the refresh after the conversion writes nothing and check is clean', `${OK(0, 3)}|${CHECK_OK(3)}`, `${sum(await exec(conv, 'refresh'))}|${sum(await exec(conv, 'check'))}`);
    eq('UI-WEB-467 convert writes no mark into a state sample: the base already marks the attribute', `${EW.s1}|${EW.s2}`, `${read(conv, SAMPLE('ew', 's1'))}|${read(conv, SAMPLE('ew', 's2'))}`);
  }

  // ---- UI-WEB-467: a state that holds the attribute gets an entry that only the base marks, as an ordinary text mark --------------------------------------
  const solo = (id, dir, states, instance) => project({ [PAGE]: page(instance) }, [], [[dir, id, states]]);
  {
    const p = (cls, extra = '', list = null) => `<p data-ds="DS-HB@1" class="${cls}"${extra}${list === null ? '' : ` data-ds-text="${list}"`}>x</p>\n`;
    const HB = { default: p('p', '', 'tip@title'), a: p('p p-a', ' title="A"'), b: p('p p-b') };
    const inst = (state, extra = '') => `<p data-ds="DS-HB@1" data-ds-state="${state}"${extra}></p>`;
    const one = solo('DS-HB', 'hb', HB, inst('a', ' data-ds-text="tip@title" title="X"'));
    eq('UI-WEB-467 an instance of a state that holds the attribute lists the entry that only the base marks and overrides the value of the state', OK(1, 0), sum(await exec(one, 'refresh')));
    eq('UI-WEB-467 the value stands where the sample of the state has it', page('<p data-ds="DS-HB@1" class="p p-a" title="X" data-ds-state="a" data-ds-text="tip@title">x</p>'), read(one, PAGE));
    eq('UI-WEB-467 UI-WEB-155 a second refresh changes nothing and check is clean', `${OK(0, 1)}|${CHECK_OK(1)}`, `${sum(await exec(one, 'refresh'))}|${sum(await exec(one, 'check'))}`);
    const combo = solo('DS-HB', 'hb', HB, inst('default a', ' data-ds-text="tip@title" title="Y"'));
    eq('UI-WEB-467 the same in a composition that includes the state', OK(1, 0), sum(await exec(combo, 'refresh')));
    eq('UI-WEB-467 and the composed expansion holds the override', page('<p data-ds="DS-HB@1" class="p p-a" title="Y" data-ds-state="default a" data-ds-text="tip@title">x</p>'), read(combo, PAGE));
    const dflt = solo('DS-HB', 'hb', HB, inst('a b'));
    await exec(dflt, 'refresh');
    eq('UI-WEB-467 an instance that does not list the entry has the value of the state as the default', page('<p data-ds="DS-HB@1" class="p p-a p-b" title="A" data-ds-state="a b">x</p>'), read(dflt, PAGE));
  }

  // ---- UI-WEB-467 UI-WEB-241: two names for one attribute at one node in two state samples ---------------------------------------------------------------
  {
    const p = (cls, list) => `<p data-ds="DS-TN@1" class="${cls}" data-ds-text="${list}">x</p>\n`;
    const TN = { default: p('n', 'tip@title'), a: p('n n-a', 'lab@title') };
    const REASON = 'mark rule broken: two names mark the attribute title at the node r (<p>): tip@title in the sample of default and lab@title in the sample of a';
    const inst = (state) => `<p data-ds="DS-TN@1" data-ds-state="${state}"></p>`;
    const second = solo('DS-TN', 'tn', TN, inst('a'));
    eq('UI-WEB-467 UI-WEB-241 two names for one attribute at one node are EMBED-SOURCE-UNPARSABLE at the sample of the state that comes second, the reason naming the attribute, the node and both names', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TN a ${SAMPLE('tn', 'a')} ${REASON}`, sumPage(await exec(second, 'refresh')));
    eq('UI-WEB-467 and check prints the same finding', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TN a ${SAMPLE('tn', 'a')} ${REASON}`, sumPage(await exec(second, 'check')));
    const combo = solo('DS-TN', 'tn', TN, inst('default a'));
    eq('UI-WEB-467 a composition that includes the second state has the same finding', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-TN default,a ${SAMPLE('tn', 'a')} ${REASON}`, sumPage(await exec(combo, 'refresh')));
    const first = solo('DS-TN', 'tn', TN, inst('default'));
    eq('UI-WEB-467 an instance of the first state alone is no finding: the sample that comes second carries it', OK(1, 0), sum(await exec(first, 'refresh')));
  }

  // ---- UI-WEB-464 UI-WEB-467: the forms of the data-ds-text of a state sample that is completed with an entry of the base ------------------------------------
  {
    const f = (cls, attr) => `<button data-ds="DS-EF@1" class="${cls}"${attr}>Go</button>\n`;
    const forms = [['f1', ' data-ds-text=""'], ['f2', ' data-ds-text'], ['f3', " data-ds-text='t'"], ['f4', ' data-ds-text=t'], ['f5', ' data-ds-text="  "'], ['f6', ' data-ds-text="t"']];
    const EF = { default: f('f', ' data-ds-text="tip@title"') };
    for (const [name, attr] of forms) EF[name] = f(`f f-${name}`, attr);
    for (const [name, attr] of forms) {
      const root = solo('DS-EF', 'ef', EF, `<button data-ds="DS-EF@1" data-ds-state="${name}" data-ds-text="tip@title" title="V"></button>`);
      eq(`UI-WEB-467 a state whose data-ds-text is ${JSON.stringify(attr.trim())} is completed with the entry of the base: an instance carries the attribute`, OK(1, 0), sum(await exec(root, 'refresh')));
      check(`UI-WEB-467 UI-WEB-465 the attribute stands last in the expansion of ${name}`, read(root, PAGE).includes(`class="f f-${name}" data-ds-state="${name}" data-ds-text="tip@title" title="V">Go</button>`), read(root, PAGE));
      eq(`UI-WEB-467 UI-WEB-155 ${name}: a second refresh changes nothing and check is clean`, `${OK(0, 1)}|${CHECK_OK(1)}`, `${sum(await exec(root, 'refresh'))}|${sum(await exec(root, 'check'))}`);
    }
  }

  // ---- UI-WEB-467: a sample that cannot take the completion is read as written; states that cannot be paired are not completed -----------------------------
  {
    // the base marks no name that two other states mark at two nodes: both would complete the base with one name twice
    const sp = (cls, a, b) => `<div data-ds="DS-CE@1" class="${cls}"><span class="c1"${a}>1</span><span class="c2"${b}>2</span></div>\n`;
    const CE = { default: sp('c', '', ''), a: sp('c c-a', ' data-ds-text="n@title"', ''), b: sp('c c-b', '', ' data-ds-text="n@title"') };
    const ce = solo('DS-CE', 'ce', CE, '<div data-ds="DS-CE@1" data-ds-state="default"><span data-ds-text="n@title" title="V"></span></div>');
    eq('UI-WEB-467 a completion that would break the rules of the marks is dropped: the sample is read as written, so an entry that only another state marks is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${at(3)} DS-CE default n@title`, sumPage(await exec(ce, 'refresh')));
    // a state whose root is another tag cannot be paired with the base: it takes no entry
    const q = (tag, cls, list) => `<${tag} data-ds="DS-PE@1" class="${cls}"${list === null ? '' : ` data-ds-text="${list}"`}>x</${tag}>\n`;
    const PE = { default: q('p', 'q', 'tip@title'), d: q('div', 'q q-d', null) };
    const pe = solo('DS-PE', 'pe', PE, '<div data-ds="DS-PE@1" data-ds-state="d" data-ds-text="tip@title" title="V"></div>');
    eq('UI-WEB-467 a state that cannot be paired with the other samples is not completed: its entry is EMBED-NO-TARGET as before', `1 EMBED-NO-TARGET ${at(3)} DS-PE d tip@title`, sumPage(await exec(pe, 'refresh')));
  }

  // ---- UI-WEB-396 UI-WEB-467: the neutral form reads an optional entry as the composition applies it -----------------------------------------------------------
  {
    const q = (cls, extra = '', list = null) => `<p data-ds="DS-IN@1" class="${cls}"${extra}${list === null ? '' : ` data-ds-text="${list}"`}>x</p>\n`;
    const indistinct = async (states) => (await exec(solo('DS-IN', 'in', states, '<p data-ds="DS-IN@1" data-ds-state="default"></p>'), 'check')).lines.filter((l) => l.startsWith('EMBED-STATE-INDISTINCT')).join('|');
    eq('UI-WEB-396 two states that differ only by the mark of an optional entry are EMBED-STATE-INDISTINCT, at the sample of the second', `EMBED-STATE-INDISTINCT ${SAMPLE('in', 'a')}:1 DS-IN default a`, await indistinct({ default: q('r', '', 'tip@title'), a: q('r') }));
    eq('UI-WEB-396 and a state that differs by a class is no pair', '', await indistinct({ default: q('r', '', 'tip@title'), a: q('r r-a') }));
    eq('UI-WEB-396 two states that hold the attribute with another value each are indistinct: the value of an owned place takes no part', `EMBED-STATE-INDISTINCT ${SAMPLE('in', 'b')}:1 DS-IN a b`, await indistinct({ default: q('r', '', 'tip@title'), a: q('r r-s', ' title="1"', 'tip@title'), b: q('r r-s', ' title="2"', 'tip@title') }));
    eq('UI-WEB-396 a state that holds the attribute is not indistinct from one that lacks it: the attribute stands in the form', '', await indistinct({ default: q('r', '', 'tip@title'), a: q('r', ' title="1"') }));
  }

  // ---- UI-WEB-469: every reader of an entry takes one whose attribute the sample lacks -------------------------------------------------------------------------
  {
    // an instance of an element that nests the optional element, and a sample that holds a combination: check reads every entry
    const root = project({ [PAGE]: page('<button data-ds="DS-OPT@1" data-ds-state="compact wide" data-ds-text="tip@aria-label" aria-label="X"></button>') }, ['DS-OPT']);
    eq('UI-WEB-469 UI-WEB-467 the composition of two states of an element that marks an optional attribute reads the entry: no refusal of the sample', OK(1, 0), sum(await exec(root, 'refresh')));
    eq('UI-WEB-469 the composed expansion carries the classes of both states and the attribute last', page('<button data-ds="DS-OPT@1" class="o o-compact o-wide" data-ds-state="compact wide" data-ds-text="tip@aria-label" aria-label="X">Go</button>'), read(root, PAGE));
    eq('UI-WEB-469 and check reads the same sample clean', CHECK_OK(1), sum(await exec(root, 'check')));
    const plainCopy = project({ [PAGE]: page('<button data-ds="DS-OPT@1" class="o o-compact o-wide" aria-label="Y">Go</button>') }, ['DS-OPT']);
    eq('UI-WEB-469 UI-WEB-466 convert reads the entry of the composition and converts the copy of two states that carries the attribute', `0 CONVERT-COPY ${at(3)} DS-OPT compact,wide|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(plainCopy, 'convert')));
    eq('UI-WEB-469 UI-WEB-465 the converted instance lists the entry before the attribute', page('<button data-ds="DS-OPT@1" class="o o-compact o-wide" data-ds-state="compact wide" data-ds-text="tip@aria-label" aria-label="Y">Go</button>'), read(plainCopy, PAGE));
  }

  // ---- UI-WEB-470 UI-WEB-248: hidden and a text-valued name in data-ds-attr stay refused -------------------------------------------------------------------
  {
    const refused = async (id, sample) => {
      const dir = id.toLowerCase().replace('-', '');
      const root = project({ [PAGE]: page(`<button data-ds="${id}@1" data-ds-state="default"></button>`) }, [], [[dir, id, { default: sample }]]);
      return sumPage(await exec(root, 'refresh'));
    };
    const REFUSED = (id, name, why) => `1 EMBED-SOURCE-UNPARSABLE ${at(3)} ${id} default ${SAMPLE(id.toLowerCase().replace('-', ''))} owned attribute "${name}" is refused for ${id}: ${why}`;
    eq('UI-WEB-470 UI-WEB-248 a text-valued attribute declared in data-ds-attr is refused although the same element holds an optional entry for it', REFUSED('DS-BADA', 'aria-label', 'a text-valued attribute is overridden with data-ds-text'), await refused('DS-BADA', BAD_A));
    eq('UI-WEB-470 UI-WEB-248 the same for title', REFUSED('DS-BADT', 'title', 'a text-valued attribute is overridden with data-ds-text'), await refused('DS-BADT', BAD_T));
    eq('UI-WEB-470 UI-WEB-248 `hidden` in data-ds-attr is refused as before, beside an optional entry on the element', REFUSED('DS-BADH', 'hidden', 'hidden is never owned by an instance'), await refused('DS-BADH', BAD_H));
    // the entry itself cannot name hidden: it is no text-valued attribute
    const n = await refused('DS-BADN', BAD_N);
    check('UI-WEB-470 UI-WEB-174 no text entry names `hidden`: it stays a state of the element', n.includes('mark rule broken: entry "tip@hidden" is not <name> or <name>@<attr>'), n);
  }

  // ---- UI-DSG-104: the Designer's text ------------------------------------------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const from = style.indexOf('<!-- id: embedded -->');
    const section = style.slice(from, style.indexOf('\n## ', from + 30) < 0 ? style.length : style.indexOf('\n## ', from + 30));
    check('UI-DSG-104 UI-WEB-464 the text tells that an entry may stand on an element that lacks the attribute and that the instance lists it or has none', /an entry on an element that lacks it makes the attribute optional/.test(section) && /one that does not has none/.test(section));
    check('UI-DSG-104 UI-WEB-465 it says where the expansion writes it: at the end of the start tag, in the order of the entries', /at the end of the start tag/.test(section) && /in the order of the entries/.test(section));
    check('UI-DSG-104 UI-WEB-466 it says the attribute is no state, so a copy or an instance carrying it combines with any state', /no state/.test(section) && /combines with any state/.test(section));
    check('UI-DSG-105 UI-WEB-467 it says two different names for one attribute at one node in different state samples make the sample EMBED-SOURCE-UNPARSABLE', /Two different names for one attribute at one node in different state samples make the sample `EMBED-SOURCE-UNPARSABLE`/.test(section));
    check('UI-DSG-105 UI-WEB-396 it says two states that differ only by the mark or by its value are EMBED-STATE-INDISTINCT, and that hidden stays a state', /two states that differ only by this mark or its value are `EMBED-STATE-INDISTINCT`/.test(section) && /`hidden` stays a state/.test(section));
    check('UI-DSG-104 UI-WEB-470 it says `hidden` stays a state and neither it nor a text-valued attribute is declared in data-ds-attr', /`hidden`, and a text-valued attribute in `data-ds-attr`, stay refused/.test(section) && /`hidden` stays a state/.test(section));
  }

  finish('ui-web-embed optional text-valued attribute (an entry on an element that lacks the attribute; written at the end of the start tag in the order of the entries; no change of any state and no conflict; inferred by convert; hidden and owned text-valued names still refused; the Designer text)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
