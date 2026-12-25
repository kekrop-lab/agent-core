// tests/lib/ui-web-embed-convert-reason-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the reason of an unmatched copy (Task #1435,
// facts UI-WEB-595 to UI-WEB-597, UI-DSG-142, UI-DSG-143): the difference to the nearest state comes first and a state shown in part only is a
// second note, and the place `root class` prints the class list expected and the class list found. The command runs in process on a fixture
// project of neutral elements; no Storybook, no browser. Node core only.

'use strict';

const path = require('path');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state) => `${DIR(name)}/design/samples/${state}.html`;
const PAGE = SAMPLE('page', 'default');

// `hover` adds two attributes and `wide` another: a copy with one of those of `hover` shows it in part.
const btn = (attrs) => `<button data-ds="DS-BTN@1" ${attrs}>Go</button>\n`;
const BTN = { default: btn('class="btn"'), hover: btn('class="btn" data-h="1" data-k="1"'), wide: btn('class="btn" data-e="1"') };
// `bare` swaps the class of the look and `big` adds one: a copy that lacks the look shows `bare` in part, and `bare` is the nearest state too.
const LOOK = { default: '<p data-ds="DS-LOOK@1" class="lk lk-main">x</p>\n', bare: '<p data-ds="DS-LOOK@1" class="lk lk-bare">x</p>\n', big: '<p data-ds="DS-LOOK@1" class="lk lk-main lk-big">x</p>\n' };
const BADGE = { default: '<b data-ds="DS-BADGE@1" class="bd bd-on">x</b>\n' };
const PLAIN = { default: '<i data-ds="DS-PLAIN@1">x</i>\n' };
const LABEL = { default: '<s data-ds="DS-LAB@1" aria-label="l" class="lab">x</s>\n' };
const REF = { default: '<u data-ds="DS-REF@1" class="r&amp;s  t">x</u>\n' };
// `m` and `n` each add an attribute: a copy with both and no `class` is nearest to the set of the two.
const SET = { default: '<em data-ds="DS-SET@1" class="st">x</em>\n', m: '<em data-ds="DS-SET@1" class="st" aria-a="1">x</em>\n', n: '<em data-ds="DS-SET@1" class="st" aria-b="1">x</em>\n' };
const ELEMENTS = [['btn', 'DS-BTN', BTN], ['look', 'DS-LOOK', LOOK], ['badge', 'DS-BADGE', BADGE], ['plain', 'DS-PLAIN', PLAIN], ['lab', 'DS-LAB', LABEL], ['ref', 'DS-REF', REF], ['set', 'DS-SET', SET]];

function passport(id, dir, names) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}
// `broken` is a state of the button whose sample has no end tag, so it is unusable.
function project(copy, broken) {
  const root = tmp('ui-web-embed-convert-reason');
  for (const [dir, id, states] of ELEMENTS) {
    const all = broken && id === 'DS-BTN' ? { ...states, broken: '<button data-ds="DS-BTN@1" class="btn">\n' } : states;
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), Object.keys(all)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    for (const [name, text] of Object.entries(all)) put(root, SAMPLE(dir, name), text);
  }
  put(root, `${DIR('page')}/design/page.json`, passport('DS-PAGE', DIR('page'), ['default']));
  put(root, `${DIR('page')}/design/page.css`, '.page { }\n');
  put(root, PAGE, `<main data-ds="DS-PAGE@1" class="page">\n  <div>row</div>\n  ${copy}\n</main>\n`);
  put(root, '.claude/ui-web.json', {});
  return root;
}
const first = async (copy, broken) => {
  const r = await embed.refresh(embed.parseArgs(['convert', '--root', project(copy, broken), '--dry-run']));
  return r.lines.find((l) => l.startsWith('CONVERT-UNMATCHED')) || r.lines.join('|');
};
const line = (id, rest) => `CONVERT-UNMATCHED ${PAGE}:3 ${id} ${rest}`;
const rootClass = (expected, found) => `root class (expected ${expected}, found ${found})`;
const no = (near, place) => `no state matches; ${near} first differs at line 3: ${place}`;

(async () => {
  // ---- UI-WEB-597: the nearest difference first, the dropped state second ----------------------------------------------------------------------
  {
    const copy = '<button data-ds="DS-BTN@1" class="btn" data-e="1" data-h="1">Go</button>';
    eq('UI-WEB-597 UI-WEB-367 UI-WEB-461 UI-WEB-462 a copy near one state that shows part of another names the nearest difference first and the dropped state second', line('DS-BTN', `${no('wide', 'attribute data-h')}; state hover dropped at attribute root data-k`), await first(copy));
    eq('UI-WEB-597 UI-WEB-205 with an unusable sample the list comes before the nearest state and the note stays last', line('DS-BTN', 'no state matches (unusable: broken); wide first differs at line 3: attribute data-h; state hover dropped at attribute root data-k'), await first(copy, true));
    eq('UI-WEB-597 the note is written also when the dropped state is the nearest one', line('DS-LOOK', `${no('bare', rootClass('"lk lk-bare"', '"lk"'))}; state bare dropped at class lk-bare`), await first('<p data-ds="DS-LOOK@1" class="lk">x</p>'));
  }

  // ---- UI-WEB-595 UI-WEB-596: the two class lists --------------------------------------------------------------------------------------------------
  {
    const badge = (attrs) => first(`<b data-ds="DS-BADGE@1"${attrs}>x</b>`);
    const want = (found) => line('DS-BADGE', no('default', rootClass('"bd bd-on"', found)));
    eq('UI-WEB-595 a missing class', want('"bd"'), await badge(' class="bd"'));
    eq('UI-WEB-595 an extra class, the whole value of the copy', want('"bd bd-on zz"'), await badge(' class="bd bd-on zz"'));
    eq('UI-WEB-595 a wrong order, order and spacing as written', want('"bd-on   bd"'), await badge(' class="bd-on   bd"'));
    eq('UI-WEB-595 UI-WEB-596 no `class` at all is `none`, not the attribute that stands in its place', want('none'), await badge(''));
    eq('UI-WEB-596 an empty `class` is `""`', want('""'), await badge(' class=""'));
    eq('UI-WEB-596 a `class` with no value is empty', want('""'), await badge(' class'));
    eq('UI-WEB-596 a quote, a backslash, a tab and a line feed are escaped, so the finding stays one line', want('"a\\"b\\\\c\\td\\ne"'), await badge(' class=\'a"b\\c\td\ne\''));
    eq('UI-WEB-595 character references are kept as written, on both sides', line('DS-REF', no('default', rootClass('"r&amp;s  t"', '"r&#38;s"'))), await first('<u data-ds="DS-REF@1" class="r&#38;s">x</u>'));
    eq('UI-WEB-595 a sample with no `class` expects `none`', line('DS-PLAIN', no('default', rootClass('none', '""'))), await first('<i data-ds="DS-PLAIN@1" class="">x</i>'));
    eq('UI-WEB-595 an attribute that sorts before `class` and that the copy lacks is named itself, the class lists being equal', line('DS-LAB', no('default', 'attribute aria-label')), await first('<s data-ds="DS-LAB@1" class="lab">x</s>'));
    eq('UI-WEB-595 a copy that lacks `class` and an attribute that sorts before it differs at `root class`, not at the next attribute', line('DS-LAB', no('default', rootClass('"lab"', 'none'))), await first('<s data-ds="DS-LAB@1">x</s>'));
    eq('UI-WEB-595 an extra attribute that sorts before `class` is named itself', line('DS-BADGE', no('default', 'attribute aria-x')), await badge(' aria-x="1" class="bd bd-on"'));
    eq('UI-WEB-595 UI-WEB-239 for a set the expected classes are those of the composed result', line('DS-SET', no('m,n', rootClass('"st"', 'none'))), await first('<em aria-a="1" aria-b="1" data-ds="DS-SET@1">x</em>'));
  }

  // ---- UI-DSG-142 UI-DSG-143: the text the layer gives the Designer --------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    check('UI-DSG-142 the text says `root class` prints the classes expected and found, `none` and `""`, how the copy is cleared, and that an unread attribute is declared with `data-ds-attr`, never by `convert`', section.includes('root class (expected <E>, found <F>)') && /`none` for a root with no `class` and `""` for an empty one/.test(section) && /in their order, with the parent's classes after them/.test(section) && /in `data-ds-class`/.test(section) && /no stylesheet reads/.test(section) && /with `data-ds-attr`/.test(section) && /`convert` never declares it/.test(section));
    check('UI-DSG-143 the text says the Designer reads the difference to the nearest state first, the note naming only a candidate, and how the finding is cleared', /read the difference to the nearest state first, the note only names a candidate/.test(section) && /bring the copy to the nearest state or, if the dropped state is the one meant, to that place, or mark it as an instance by hand/.test(section));
  }

  finish('ui-web-embed convert reason of an unmatched copy (the nearest difference first and the dropped state second, the two class lists of `root class`, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
