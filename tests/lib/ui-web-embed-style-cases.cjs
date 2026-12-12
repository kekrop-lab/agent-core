// tests/lib/ui-web-embed-style-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the custom properties that an instance owns in its
// `style` (facts UI-WEB-380 to UI-WEB-388, UI-PAL-17, UI-PAL-18, UI-DSG-78 and UI-DSG-79, and the facts they edit, named in the label of each
// case): an element lists the names in `customProperties` of its own passport, the sample of a state declares `style` on its root, an
// instance keeps its own value, `convert` matches a copy that differs only there, and a real property, a name outside the list or a value of
// the wrong shape is refused in a sample and in an instance. The fixture is a project of neutral elements (a meter that lists two custom
// properties, a link that lists none, a pill that extends the meter, a badge that lists a name and has two states, and a page); no Storybook,
// no browser, no framework module. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { ConfigError } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const { FailError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const CSS = (name) => `${DIR(name)}/design/${name}.css`;
const PAGE = SAMPLE('page');

const METER = (style = ' style="--width-chars: 10;"') => `<div data-ds="DS-METER@1" class="meter"${style} data-ds-attr="style">Go</div>\n`;
const LINK = '<a data-ds="DS-LINK@1" class="link" href="#">Go</a>\n';
const PILL = (decl = ' data-ds-attr="style"') => `<span data-ds="DS-PILL@1" class="pill"${decl}>Go</span>\n`;
const BADGE = '<b data-ds="DS-BADGE@1" class="badge" style="--tone: 1;" data-ds-attr="style">Go</b>\n';
const BADGE_WIDE = '<b data-ds="DS-BADGE@1" class="badge badge-wide" style="--tone: 2;" data-ds-attr="style">Go</b>\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';

// id, states, the keys that the passport adds (the own list, an `extends`)
const ELEMENTS = new Map([
  ['meter', ['DS-METER', ['default'], { customProperties: ['--width-chars', '--Gap_1'] }]],
  ['link', ['DS-LINK', ['default'], {}]],
  ['pill', ['DS-PILL', ['default'], { extends: 'DS-METER@1' }]],
  ['badge', ['DS-BADGE', ['default', 'wide'], { customProperties: ['--tone'], base: 'default' }]],
  ['page', ['DS-PAGE', ['default'], {}]],
]);

function passport(id, dir, states, styles, more) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles, ...more };
}

// `files` replaces or adds files by repo-relative path; `more` replaces the extra keys of a passport by element dir; `css` the stylesheet text.
function project(files = {}, more = {}, css = {}) {
  const root = tmp('ui-web-embed-style');
  const samples = {
    [SAMPLE('meter')]: METER(), [SAMPLE('link')]: LINK, [SAMPLE('pill')]: PILL(''), [SAMPLE('badge')]: BADGE, [SAMPLE('badge', 'wide')]: BADGE_WIDE, [PAGE]: PAGE_SAMPLE,
  };
  for (const [dir, [id, states, extra]] of ELEMENTS) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), states, [CSS(dir)], dir in more ? more[dir] : extra));
    put(root, CSS(dir), css[dir] === undefined ? `.${dir} { }\n` : css[dir]);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries({ ...samples, ...files })) put(root, rel, content);
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, ...extra) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [e.message] };
    if (e instanceof FailError) return { code: 1, lines: [e.message] };
    throw e;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const at = (n) => `${PAGE}:${n}`;
const OK = (r, u) => `0 ui-web-embed: OK (${r} refreshed, ${u} unchanged)`;
const CHECK_OK = (n) => `0 ui-web-embed: OK (${n} checked, 0 unmarked)`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
// A copy of the sample of the meter as a Designer pastes it, and the instance that convert makes of it.
const copy = (style) => `<div data-ds="DS-METER@1" class="meter"${style}>Go</div>`;
const inst = (style, record = ' data-ds-attr="style"') => `<div data-ds="DS-METER@1" class="meter"${style} data-ds-state="default"${record}>Go</div>`;
const SELF = /^EMBED-SOURCE-UNPARSABLE (\S+):\d+ \S+ \S+ \1 /;
const instanceOnly = (r) => ({ ...r, lines: r.lines.filter((l) => !SELF.test(l)) });
const samplesOnly = (r) => ({ ...r, lines: r.lines.filter((l) => SELF.test(l)) });
const REASON = (p, id = 'DS-METER') => `owned attribute "style" is refused for ${id}: the property ${JSON.stringify(p)} is not listed in customProperties`;
const BRACES = (p, id = 'DS-METER') => `owned attribute "style" is refused for ${id}: the property ${JSON.stringify(p)} has a value that holds "{" or "}"`;
const SHAPE = (why, id = 'DS-METER') => `owned attribute "style" is refused for ${id}: the value of style is unparsable, ${why}`;

(async () => {
  // ---- UI-WEB-380, 384, 385, 251, 256: a copy that differs only by the value of the custom property converts, refresh keeps it ----------------
  {
    const root = project({ [PAGE]: page(copy(' style="--width-chars: 23;"')) });
    const r = await exec(root, 'convert');
    eq('UI-WEB-385 UI-WEB-254 a copy that differs from the sample only by the value of style at the root matches, and no CONVERT-MARK line is printed', `0 CONVERT-COPY ${at(3)} DS-METER default|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    const converted = page(inst(' style="--width-chars: 23;"'));
    eq('UI-WEB-385 UI-WEB-255 convert writes the record with style among the entries and keeps the value as the copy has it', converted, read(root, PAGE));
    eq('UI-WEB-385 UI-WEB-255 the sample of the element gets no declaration from convert and keeps its own value', METER(), read(root, SAMPLE('meter')));
    eq('UI-WEB-384 UI-WEB-256 a check right after convert finds no drift at the owned style', CHECK_OK(1), sum(await exec(root, 'check')));
    eq('UI-WEB-384 UI-WEB-256 UI-WEB-251 refresh keeps the value: the value of the sample (10) is no default and nothing is rewritten', OK(0, 1), sum(await exec(root, 'refresh')));
    eq('UI-WEB-384 the bytes of the instance are those of the conversion', converted, read(root, PAGE));
    eq('UI-WEB-384 a second refresh changes nothing', OK(0, 1), sum(await exec(root, 'refresh')));

    // the value is never compared, whatever it is (UI-WEB-381 allows any text without a brace)
    for (const v of ['--width-chars: 1', '--width-chars:calc(2ch + 3px)', '--width-chars: a:b;', '  --width-chars : 1 ;  ', '--Gap_1: 0; --width-chars: 7;', '--width-chars: 1; --width-chars: 2', '--width-chars:', '', ' ']) {
      const r2 = project({ [PAGE]: page(copy(` style="${v}"`)) });
      eq(`UI-WEB-381 UI-WEB-385 the value ${JSON.stringify(v)} obeys UI-WEB-381: the copy is converted as written`, `0 CONVERT-COPY ${at(3)} DS-METER default|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(r2, 'convert')));
      eq(`UI-WEB-381 UI-WEB-384 the converted instance with the value ${JSON.stringify(v)} is clean for check and unchanged by refresh`, `${CHECK_OK(1)}|${OK(0, 1)}`, `${sum(await exec(r2, 'check'))}|${sum(await exec(r2, 'refresh'))}`);
    }

    // presence: a copy with no style at all matches as well, and the instance lists no name
    const none = project({ [PAGE]: page(copy('')) });
    eq('UI-WEB-385 UI-WEB-251 a copy with no style at the root matches too, and its instance lists nothing', `0 CONVERT-COPY ${at(3)} DS-METER default|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(none, 'convert')));
    eq('UI-WEB-251 UI-WEB-384 the instance without a style carries none (the sample\'s own is no default)', page('<div data-ds="DS-METER@1" class="meter" data-ds-state="default">Go</div>'), read(none, PAGE));
    eq('UI-WEB-384 a check of the instance without style is clean', CHECK_OK(1), sum(await exec(none, 'check')));

    // a stale instance is rewritten and keeps the style as UI-WEB-252 places it
    const stale = project({ [PAGE]: page('<div data-ds="DS-METER@1" class="meter" style="--Gap_1: 3px" data-ds-state="default" data-ds-attr="style">Old</div>') });
    eq('UI-WEB-384 UI-WEB-256 an instance whose rest is stale is drift of check, whatever its style', `1 EMBED-DRIFT ${at(3)} DS-METER default`, sum(await exec(stale, 'check')));
    await exec(stale, 'refresh');
    eq('UI-WEB-384 UI-WEB-252 refresh rewrites the stale rest and keeps the style at the place of the sample\'s own', page(inst(' style="--Gap_1: 3px"')), read(stale, PAGE));
    eq('UI-WEB-384 the second refresh of that file changes nothing', OK(0, 1), sum(await exec(stale, 'refresh')));

    // an instance that does not list style carries none: its style is dropped by a refresh, as for any owned attribute that is not listed
    const unlisted = project({ [PAGE]: page('<div data-ds="DS-METER@1" class="meter" style="--width-chars: 5" data-ds-state="default">Go</div>') });
    eq('UI-WEB-251 UI-WEB-383 a style that the instance does not list is not owned: it is drift and its value is not judged', `1 EMBED-DRIFT ${at(3)} DS-METER default`, sum(await exec(unlisted, 'check')));
    const unlistedBad = project({ [PAGE]: page('<div data-ds="DS-METER@1" class="meter" style="color: red" data-ds-state="default">Go</div>') });
    eq('UI-WEB-383 a style that the record does not list is judged by no one: no EMBED-STYLE-REFUSED, only drift', `1 EMBED-DRIFT ${at(3)} DS-METER default`, sum(await exec(unlistedBad, 'check')));
  }

  // ---- UI-WEB-383, 381: an instance whose style is refused is EMBED-STYLE-REFUSED and is left untouched --------------------------------------------
  {
    const REFUSED = [
      ['a real CSS property', 'color: red', 'color'],
      ['an undeclared custom property', '--other: 1', '--other'],
      ['the first refused one of two', '--width-chars: 1; color: red; --other: 2', 'color'],
      ['a name that differs in letter case', '--Width-Chars: 1', '--Width-Chars'],
      ['a value that holds a brace {', '--width-chars: {', '--width-chars'],
      ['a value that holds a brace }', '--width-chars: 1}', '--width-chars'],
      ['no colon', '--width-chars 1', 'style'],
      ['no name', ': 1', 'style'],
      ['a name with white space inside', '--width chars: 1', 'style'],
      ['a ; with no declaration before it', '; --width-chars: 1', 'style'],
      ['two ; in a row', '--width-chars: 1;; --Gap_1: 2', 'style'],
      ['two ; at the end', '--width-chars: 1;;', 'style'],
    ];
    for (const [label, v, entry] of REFUSED) {
      const text = page(inst(` style="${v}"`));
      const root = project({ [PAGE]: text });
      const want = `1 EMBED-STYLE-REFUSED ${at(3)} DS-METER default ${entry}`;
      eq(`UI-WEB-383 UI-WEB-381 check: ${label} is EMBED-STYLE-REFUSED naming ${entry}`, want, sum(await exec(root, 'check')));
      eq(`UI-WEB-383 refresh: ${label} is the same finding, the same line`, want, sum(await exec(root, 'refresh')));
      eq(`UI-WEB-383 ${label}: the instance is left untouched`, text, read(root, PAGE));
    }
    // a stale instance with a refused style is not rewritten either
    const staleText = page('<div data-ds="DS-METER@1" class="meter" style="color: red" data-ds-state="default" data-ds-attr="style">Old</div>');
    const stale = project({ [PAGE]: staleText });
    eq('UI-WEB-383 UI-WEB-384 an instance whose style is refused and whose rest is stale is the finding, not drift, and is not rewritten', `1 EMBED-STYLE-REFUSED ${at(3)} DS-METER default color`, sum(await exec(stale, 'refresh')));
    eq('UI-WEB-383 the stale instance is left as written', staleText, read(stale, PAGE));
    // the line is that of the start tag of the root, and it sorts and fails the run as the other findings do
    const two = project({ [PAGE]: page(inst(' style="color: red"'), '<a data-ds="DS-LINK@1" class="link" data-ds-state="nosuch">Go</a>') });
    const lines = (await exec(two, 'check')).lines;
    eq('UI-WEB-383 UI-WEB-153 UI-WEB-162 the finding sorts in byte order with the other findings and fails the run', `1 EMBED-STYLE-REFUSED ${at(3)} DS-METER default color|EMBED-UNKNOWN-STATE ${at(4)} DS-LINK nosuch`, sum(await exec(two, 'check')));
    check('UI-WEB-383 the other instance of the page is judged as ever', lines.length === 2, lines.join('|'));
    // valid forms are no finding
    for (const v of ['', '--width-chars: 1;', ' --width-chars:1 ;\n --Gap_1: 2px ', '--width-chars: url(a:b)', '--Gap_1: "x;y"']) {
      const ok = project({ [PAGE]: page(inst(` style="${v.replace(/"/g, '&quot;')}"`)) });
      const res = sum(await exec(ok, 'check'));
      // a `;` inside a quoted string is read as a separator (UI-WEB-381 splits at every `;`): that one is a wrong shape
      eq(`UI-WEB-381 UI-WEB-383 the value ${JSON.stringify(v)}`, v.includes('"x;y"') ? `1 EMBED-STYLE-REFUSED ${at(3)} DS-METER default style` : CHECK_OK(1), res);
    }
  }

  // ---- UI-WEB-385, 365, 368: convert leaves a copy whose style UI-WEB-381 refuses unmatched, with the reason of check ----------------------------
  {
    for (const [v, label] of [[' style="color: red"', 'a real property'], [' style="--other: 1"', 'an undeclared custom property'], [' style="--width-chars 1"', 'a wrong shape']]) {
      const text = page(copy(v));
      const root = project({ [PAGE]: text });
      const r = await exec(root, 'convert');
      eq(`UI-WEB-385 UI-WEB-365 UI-WEB-368 a copy whose style is ${label} is CONVERT-UNMATCHED with the reason of check`, `1 CONVERT-UNMATCHED ${at(3)} DS-METER check: EMBED-STYLE-REFUSED line 3 DS-METER|${SUMMARY(0, 0, 1, 0)}`, sum(r));
      eq(`UI-WEB-385 the copy with ${label} is left as written`, text, read(root, PAGE));
      eq(`UI-WEB-385 convert --dry-run finds the same refusal for ${label}`, sum(r).split('|')[0], sum(await exec(root, 'convert', '--dry-run')).split('|')[0]);
    }
    // an element whose sample declares no style: a copy that differs at style is unmatched at the attribute
    const root = project({ [PAGE]: page('<a data-ds="DS-LINK@1" class="link" href="#" style="--a: 1">Go</a>') });
    check('UI-WEB-385 UI-WEB-254 a copy of an element whose sample does not declare style and that differs at style is CONVERT-UNMATCHED at the attribute style', /^1 CONVERT-UNMATCHED \S+ DS-LINK .*attribute style\|/.test(sum(await exec(root, 'convert'))), sum(await exec(root, 'convert')));
  }

  // ---- UI-WEB-380, 382, 248, 264: the samples ----------------------------------------------------------------------------------------------------
  {
    const OWN = (rel, line, id, state, reason) => `EMBED-SOURCE-UNPARSABLE ${rel}:${line} ${id} ${state} ${rel} ${reason}`;
    const instance = '<div data-ds="DS-METER@1" class="meter" data-ds-state="default">Go</div>';
    // a style that is no declared custom property in the sample is refused at the sample and at each instance
    const SAMPLES = [
      ['a real CSS property', METER(' style="color: red"'), REASON('color')],
      ['an undeclared custom property', METER(' style="--other: 1"'), REASON('--other')],
      ['the first refused one of several', METER(' style="--width-chars: 1; --other: 1; color: red"'), REASON('--other')],
      ['a brace in a value', METER(' style="--width-chars: }"'), BRACES('--width-chars')],
      ['a value of the wrong shape', METER(' style="--width-chars 1"'), SHAPE('the declaration "--width-chars 1" has no ":"')],
      ['a ; with no declaration before it', METER(' style="; --width-chars: 1"'), SHAPE('a ";" has no declaration before it')],
    ];
    for (const [label, sample, reason] of SAMPLES) {
      const root = project({ [SAMPLE('meter')]: sample, [PAGE]: page(instance) });
      const lines = (await exec(root, 'check')).lines;
      check(`UI-WEB-382 UI-WEB-264 UI-WEB-263 ${label}: the sample is EMBED-SOURCE-UNPARSABLE at the sample with the reason naming the attribute, the element and the property`, lines.includes(OWN(SAMPLE('meter'), 1, 'DS-METER', 'default', reason)), lines.join('|'));
      check(`UI-WEB-382 UI-WEB-182 ${label}: the instance that reads the sample prints its own line with the same reason`, lines.includes(OWN(SAMPLE('meter'), 1, 'DS-METER', 'default', reason).replace(`${SAMPLE('meter')}:1 DS-METER default ${SAMPLE('meter')}`, `${PAGE}:3 DS-METER default ${SAMPLE('meter')}`)), lines.join('|'));
      eq(`UI-WEB-382 UI-WEB-370 ${label}: with no instance the sample alone is the finding`, `1 ${OWN(SAMPLE('meter'), 1, 'DS-METER', 'default', reason)}`, sum(await exec(project({ [SAMPLE('meter')]: sample }), 'check')));
      eq(`UI-WEB-382 UI-WEB-387 ${label}: refresh refuses it too and writes no instance`, 1, (await exec(root, 'refresh')).code);
      const conv = project({ [SAMPLE('meter')]: sample, [PAGE]: page(copy(' style="--width-chars: 2"')) });
      eq(`UI-WEB-382 UI-WEB-387 UI-WEB-205 ${label}: a copy of the element is CONVERT-UNMATCHED with sample unusable and the same reason`, `1 CONVERT-UNMATCHED ${at(3)} DS-METER sample unusable: ${reason}|${SUMMARY(0, 0, 1, 0)}`, sum(instanceOnly(await exec(conv, 'convert'))));
    }
    // a sample whose root writes style but does not declare it is an ordinary sample: its style is not judged
    const plainDrift = project({ [SAMPLE('meter')]: '<div data-ds="DS-METER@1" class="meter" style="color: red">Go</div>\n', [PAGE]: page('<div data-ds="DS-METER@1" class="meter" data-ds-state="default">Go</div>') });
    eq('UI-WEB-382 a sample whose root writes a style without declaring it is an ordinary sample: its style is not judged, so an instance without it is plain drift', `1 EMBED-DRIFT ${at(3)} DS-METER default`, sum(await exec(plainDrift, 'check')));
    const plainOk = project({ [SAMPLE('meter')]: '<div data-ds="DS-METER@1" class="meter" style="color: red">Go</div>\n', [PAGE]: page('<div data-ds="DS-METER@1" class="meter" style="color: red" data-ds-state="default">Go</div>') });
    eq('UI-WEB-382 UI-WEB-380 an undeclared style of the sample is plain markup: the instance that expands it is clean', CHECK_OK(1), sum(await exec(plainOk, 'check')));
    // a sample with a valid value that differs from the instance's is no drift and no finding
    const valid = project({ [PAGE]: page(inst(' style="--Gap_1: 9"')) });
    eq('UI-WEB-382 UI-WEB-384 a sample whose style is valid is clean, and its value is no default of the instance', CHECK_OK(1), sum(await exec(valid, 'check')));
    // an empty style attribute and one with no value are valid
    for (const s of [' style=""', ' style']) {
      const r = project({ [SAMPLE('meter')]: METER(s) });
      eq(`UI-WEB-381 UI-WEB-382 a sample whose root writes ${JSON.stringify(s.trim())} holds no declaration and is valid`, CHECK_OK(0), sum(await exec(r, 'check')));
    }
    // a sample with no style at all
    const none = project({ [SAMPLE('meter')]: '<div data-ds="DS-METER@1" class="meter" data-ds-attr="style">Go</div>\n' });
    eq('UI-WEB-380 UI-WEB-382 a root that declares style and writes none is valid', CHECK_OK(0), sum(await exec(none, 'check')));
  }

  // ---- UI-WEB-380, 248, 264, 387, UI-PAL-17, UI-PAL-18, UI-DSG-77: where `style` stays refused as it was ------------------------------------------------
  {
    const KIND = 'style is owned only on the root of a sample whose element lists customProperties';
    const REF = (id) => `owned attribute "style" is refused for ${id}: ${KIND}`;
    const OWN = (rel, line, id, state, reason) => `EMBED-SOURCE-UNPARSABLE ${rel}:${line} ${id} ${state} ${rel} ${reason}`;
    const linkDecl = '<a data-ds="DS-LINK@1" class="link" href="#" style="--a: 1" data-ds-attr="style">Go</a>\n';
    eq('UI-WEB-380 UI-WEB-248 UI-DSG-77 an element without the list still has `style` refused in a declaration, as before', `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', REF('DS-LINK'))}`, sum(await exec(project({ [SAMPLE('link')]: linkDecl }), 'check')));
    const bare = '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="style">Go</a>\n';
    eq('UI-WEB-380 UI-WEB-248 a declaration of style with no value written is refused all the same when the list is absent', `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', REF('DS-LINK'))}`, sum(await exec(project({ [SAMPLE('link')]: bare }), 'check')));
    for (const [label, more] of [['an empty list', { customProperties: [] }], ['no key', {}]]) {
      eq(`UI-WEB-380 UI-PAL-17 an element with ${label} has style refused`, `1 ${OWN(SAMPLE('meter'), 1, 'DS-METER', 'default', REF('DS-METER'))}`, sum(await exec(project({}, { meter: more }), 'check')));
    }
    eq('UI-WEB-380 UI-PAL-18 an element that only extends an element with a list has style refused: the list is not inherited', `1 ${OWN(SAMPLE('pill'), 1, 'DS-PILL', 'default', REF('DS-PILL'))}`, sum(await exec(project({ [SAMPLE('pill')]: PILL() }), 'check')));
    const own = project({ [SAMPLE('pill')]: PILL() }, { pill: { extends: 'DS-METER@1', customProperties: ['--pill-gap'] } });
    eq('UI-WEB-380 UI-PAL-18 an element that extends another and lists its own names declares style there', CHECK_OK(0), sum(await exec(own, 'check')));
    const ownBad = project({ [SAMPLE('pill')]: '<span data-ds="DS-PILL@1" class="pill" style="--width-chars: 1" data-ds-attr="style">Go</span>\n' }, { pill: { extends: 'DS-METER@1', customProperties: ['--pill-gap'] } });
    eq('UI-WEB-381 UI-PAL-18 the names of the element it extends are no names of its own list', `1 ${OWN(SAMPLE('pill'), 1, 'DS-PILL', 'default', REASON('--width-chars', 'DS-PILL'))}`, sum(await exec(ownBad, 'check')));
    // not the root: a declaration on a descendant is refused, the list notwithstanding
    const inner = METER('').replace('data-ds-attr="style"', '').replace('>Go<', '><i style="--width-chars: 1" data-ds-attr="style">Go</i><');
    eq('UI-WEB-380 UI-WEB-248 style declared on an element that is not the root is refused, the element lists the property or not', `1 ${OWN(SAMPLE('meter'), 1, 'DS-METER', 'default', REF('DS-METER'))}`, sum(await exec(project({ [SAMPLE('meter')]: inner }), 'check')));
    // a declaration of style with other names: the others are judged as before
    const mixed = METER().replace('data-ds-attr="style"', 'data-ds-attr="style class"');
    eq('UI-WEB-380 UI-WEB-248 the other entries of the same declaration are judged as before: class is refused with style admitted', `1 ${OWN(SAMPLE('meter'), 1, 'DS-METER', 'default', 'owned attribute "class" is refused for DS-METER: class is never owned by an instance')}`, sum(await exec(project({ [SAMPLE('meter')]: mixed }), 'check')));
    const ok = METER().replace('data-ds-attr="style"', 'data-ds-attr="style data-testid"');
    eq('UI-WEB-380 style declared with another name is admitted at the root', CHECK_OK(0), sum(await exec(project({ [SAMPLE('meter')]: ok }), 'check')));
    // a passport whose list is malformed makes the passport malformed
    for (const v of ['--width', ['width'], ['--a', '--a'], ['--']]) {
      const r = await exec(project({}, { meter: { customProperties: v } }), 'check');
      check(`UI-WEB-380 UI-PAL-17 a malformed list ${JSON.stringify(v)} makes the passport malformed: check prints the MALFORMED line of the passport and stops`, r.code === 1 && /^MALFORMED .*customProperties/.test(r.lines.join('|')), sum(r));
    }
  }

  // ---- UI-WEB-386, 249, 250, 261: the stylesheets -----------------------------------------------------------------------------------------------
  {
    const READ = (via) => `owned attribute "style" is read for DS-METER by ${CSS('meter')}: ${via}`;
    const SC = (body) => `@scope ([data-ds="DS-METER"], [data-ds^="DS-METER@"]) to ([data-ds]) {\n${body}\n}\n`;
    const OWN = (reason) => `EMBED-SOURCE-UNPARSABLE ${SAMPLE('meter')}:1 DS-METER default ${SAMPLE('meter')} ${reason}`;
    const sel = project({}, {}, { meter: SC('.meter[style] { }') });
    eq('UI-WEB-386 UI-WEB-250 an attribute selector that reads style blocks it though the element lists custom properties', `1 ${OWN(READ('selector .meter[style]'))}`, sum(await exec(sel, 'check')));
    const attr = project({}, {}, { meter: SC('.meter { width: attr(style); }') });
    eq('UI-WEB-386 UI-WEB-262 an attr() that reads style blocks it with the reason of UI-WEB-262', `1 ${OWN(READ('attr() in the declaration width: attr(style) of .meter'))}`, sum(await exec(attr, 'check')));
    const v = project({ [PAGE]: page(inst(' style="--width-chars: 3"')) }, {}, { meter: SC('.meter { width: calc(var(--width-chars) * 1ch); gap: var(--Gap_1, 0); }\n.meter { --width-chars: 1; }') });
    eq('UI-WEB-386 a use of a listed custom property with var() is no read, and the stylesheets that define it are no refusal', CHECK_OK(1), sum(await exec(v, 'check')));
    const other = project({}, {}, { link: '.link[data-x] { }\n' });
    eq('UI-WEB-386 a read of another attribute by the stylesheets of another element is no refusal for style', CHECK_OK(0), sum(await exec(other, 'check')));
    const global = project({}, {}, { badge: '[style] { }\n' });
    check('UI-WEB-386 UI-WEB-261 a global read of style in the stylesheet of another element refuses it for the element that declares it', /read for DS-METER by /.test(sum(await exec(global, 'check'))), sum(await exec(global, 'check')));
  }

  // ---- UI-WEB-384 UI-WEB-380: the states of a combination ---------------------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page('<b data-ds="DS-BADGE@1" class="badge badge-wide" style="--tone: 5" data-ds-state="default wide" data-ds-attr="style">Go</b>') });
    const r = sum(await exec(root, 'check'));
    eq('UI-WEB-384 UI-WEB-380 an instance of a combination of states whose samples both declare style on the root keeps its own value', CHECK_OK(1), r);
    const bad = project({ [PAGE]: page('<b data-ds="DS-BADGE@1" class="badge badge-wide" style="color: red" data-ds-state="default wide" data-ds-attr="style">Go</b>') });
    eq('UI-WEB-383 UI-WEB-384 the same instance with a real property is EMBED-STYLE-REFUSED', `1 EMBED-STYLE-REFUSED ${at(3)} DS-BADGE default,wide color`, sum(await exec(bad, 'check')));
    const mixed = project({ [SAMPLE('badge', 'wide')]: BADGE_WIDE.replace('--tone: 2', 'color: red') });
    check('UI-WEB-382 UI-WEB-370 each state sample is judged by itself: the state whose sample holds a real property is the finding', sum(await exec(mixed, 'check')).includes(`${SAMPLE('badge', 'wide')}:1 DS-BADGE wide`), sum(await exec(mixed, 'check')));
  }

  // ---- UI-WEB-389, UI-WEB-381: the ways round the judgement of a value: letter case, comments, escapes, white space, character references ------
  {
    const NB = '\u00a0';
    const AMP = SHAPE('the value holds "&", and a character reference is never decoded');
    // [label, value, entry of the instance finding, reason of the sample]
    const BYPASS = [
      ['a real property in capitals', 'COLOR: red', 'COLOR', REASON('COLOR')],
      ['a listed name in other letter case', '--WIDTH-CHARS: 1', '--WIDTH-CHARS', REASON('--WIDTH-CHARS')],
      ['the lower-case spelling of a listed name that has capitals', '--gap_1: 1', '--gap_1', REASON('--gap_1')],
      ['a comment before a name', '/* x */ color: red', 'style', SHAPE('the declaration "/* x */ color: red" has an invalid property name')],
      ['a comment glued to a name', '/*x*/color: red', '/*x*/color', REASON('/*x*/color')],
      ['a comment inside a listed name', '--width-chars/**/: 1', '--width-chars/**/', REASON('--width-chars/**/')],
      ['a CSS escape of a real property', '\\63olor: red', '\\63olor', REASON('\\63olor')],
      ['a CSS escape with its space', '\\63 olor: red', 'style', SHAPE('the declaration "\\\\63 olor: red" has an invalid property name')],
      ['an escaped ; that a browser does not read as a separator', '--width-chars: 1\\;color:red', 'color', REASON('color')],
      ['a bare --', '--: 1', '--', REASON('--')],
      ['a no-break space before a real property', `${NB}color: red`, `${NB}color`, REASON(`${NB}color`)],
      ['a no-break space after a listed name', `--width-chars${NB}: 1`, `--width-chars${NB}`, REASON(`--width-chars${NB}`)],
      ['an ideographic space before a real property', '\u3000color: red', '\u3000color', REASON('\u3000color')],
      ['a line separator in a name', '--width-chars\u2028: 1', 'style', SHAPE('the declaration "--width-chars\u2028: 1" has an invalid property name').replace('\u2028', ' ')],
      ['a character reference for ; without its ;', '--width-chars: 1&#59color: red', 'style', AMP],
      ['a hexadecimal character reference for ; without its ;', '--width-chars: 1&#x3bposition:fixed', 'style', AMP],
      ['a character reference for :', '--width-chars&#58 1', 'style', AMP],
      ['character references for ; and :', '--width-chars: 1&#59color&#58red', 'style', AMP],
      ['the named reference &semi;', '--width-chars: 1&semi;color: red', 'style', AMP],
      ['a terminated numeric reference', '--width-chars: 1&#59;color: red', 'style', AMP],
      ['a reference first in the value, before another refusal', '&#99;olor: red; --other: 1', 'style', AMP],
      ['a bare ampersand', '--width-chars: a & b', 'style', AMP],
      ['a name with a tab inside', '--a\tb: 1', 'style', SHAPE('the declaration "--a\\tb: 1" has an invalid property name')],
    ];
    const instance = '<div data-ds="DS-METER@1" class="meter" data-ds-state="default">Go</div>';
    for (const [label, v, entry, reason] of BYPASS) {
      const sample = METER(` style="${v}"`);
      eq(`UI-WEB-389 UI-WEB-382 UI-WEB-381 ${label}: a sample that writes it is refused at the sample`, `1 EMBED-SOURCE-UNPARSABLE ${SAMPLE('meter')}:1 DS-METER default ${SAMPLE('meter')} ${reason}`, sum(await exec(project({ [SAMPLE('meter')]: sample }), 'check')));
      const root = project({ [PAGE]: page(inst(` style="${v}"`)) });
      eq(`UI-WEB-389 UI-WEB-383 UI-WEB-381 ${label}: an instance that lists it is EMBED-STYLE-REFUSED naming ${JSON.stringify(entry)}`, `1 EMBED-STYLE-REFUSED ${at(3)} DS-METER default ${entry}`, sum(await exec(root, 'check')));
      eq(`UI-WEB-389 UI-WEB-383 ${label}: refresh leaves the instance untouched`, page(inst(` style="${v}"`)), (await exec(root, 'refresh'), read(root, PAGE)));
      const conv = project({ [PAGE]: page(copy(` style="${v}"`)) });
      eq(`UI-WEB-389 UI-WEB-385 UI-WEB-365 ${label}: a copy that carries it stays CONVERT-UNMATCHED`, `1 CONVERT-UNMATCHED ${at(3)} DS-METER check: EMBED-STYLE-REFUSED line 3 DS-METER|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(conv, 'convert')));
      eq(`UI-WEB-389 UI-WEB-385 ${label}: the copy is left as written`, page(copy(` style="${v}"`)), read(conv, PAGE));
    }
    // what is no refusal: the value is not judged beyond UI-WEB-381
    for (const [label, v] of [['!important', '--width-chars: 1 !important'], ['a listed name with capitals as spelled', '--Gap_1: 2'], ['a comment inside a value', '--width-chars: 1 /* c */'], ['a backslash in a value', '--width-chars: a\\b'], ['a non-ASCII character in a value', '--width-chars: \u00e9']]) {
      eq(`UI-WEB-381 UI-WEB-389 ${label} in a value is no refusal`, CHECK_OK(1), sum(await exec(project({ [PAGE]: page(inst(` style="${v}"`)) }), 'check')));
    }
    check('UI-WEB-389 a refused sample is also refused through an instance that reads it', sum(await exec(project({ [SAMPLE('meter')]: METER(' style="--width-chars: 1&#59color: red"'), [PAGE]: page(instance) }), 'check')).includes(`${PAGE}:3 DS-METER default ${SAMPLE('meter')} ${AMP}`));
  }

  // ---- UI-DSG-77, UI-DSG-78, UI-DSG-79: the Designer's text -----------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const from = style.indexOf('<!-- id: embedded -->');
    const section = style.slice(from, style.indexOf('\n## ', from + 30) < 0 ? style.length : style.indexOf('\n## ', from + 30));
    const bullet = section.slice(section.indexOf('* **Custom properties an instance owns in `style`'));
    const own = bullet.slice(0, bullet.indexOf('\n'));
    check('UI-DSG-78 the text tells to list the names in customProperties of the passport of the element and to declare style on the root of the sample of each state that needs it', /`customProperties`/.test(own) && /passport/.test(own) && /`data-ds-attr="style"`/.test(own) && /root of the sample/.test(own));
    check('UI-DSG-78 UI-PAL-18 it says the list is not inherited, so an element that extends another lists its own names', /not inherited/.test(own) && /extends another lists its own names/.test(own));
    check('UI-DSG-78 UI-WEB-380 it says style stays refused without the list and off the root', /without the list/.test(own) && /not the root/.test(own));
    check('UI-DSG-78 UI-WEB-381 UI-WEB-382 UI-WEB-383 it names what is refused in a value, in a sample and in an instance: a real property, a name outside the list, a brace, a wrong shape', /real CSS property/.test(own) && /outside the list/.test(own) && /brace/.test(own) && /wrong shape/.test(own) && /EMBED-SOURCE-UNPARSABLE/.test(own) && /EMBED-STYLE-REFUSED <file>:<line> <ID> <state> <entry>/.test(own));
    check('UI-DSG-78 UI-WEB-385 it says convert leaves a copy with such a value unmatched, never compares the value, and the tool judges no value beyond that', /convert/.test(own) && /unmatched/.test(own) && /never compares the value/.test(own) && /judges no value beyond that/.test(own));
    check('UI-DSG-77 UI-DSG-78 the refusal of style in the text of UI-DSG-77 points to the bullet that admits it', /`style` \(except as the bullet after this one tells\)/.test(section));
    check('UI-DSG-79 UI-WEB-248 the text says a refused declaration is cleared by removing the name or by making the attribute a state of the element', /Clear a refusal by removing the name from the declaration, or by making the attribute a state of the element/.test(section));
    check('UI-WEB-383 the list of findings in the text names EMBED-STYLE-REFUSED with its fields', /`EMBED-STYLE-REFUSED <file>:<line> <ID> <state> <entry>` \(a listed `style`/.test(section));
  }

  finish('ui-web-embed owned custom properties in style (the list customProperties of the own passport, the root-only declaration, the value judged in a sample and in an instance, EMBED-STYLE-REFUSED, convert matching and leaving unmatched, the stylesheet reads, the combinations of states)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
