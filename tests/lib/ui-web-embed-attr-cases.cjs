// tests/lib/ui-web-embed-attr-cases.cjs — the cases of tests/ui-web-embed.test.sh for the attributes that an instance owns (facts UI-WEB-247
// to UI-WEB-257 and UI-DSG-77, and the facts they edit, named in the label of each case): the sample of an element declares them with
// `data-ds-attr`, an instance keeps its own value or absence, `convert` writes the record and never the declaration, and a declaration of
// a name that a stylesheet of the palette reads is refused. The fixture is a project of neutral elements (a link, a button, a field and
// a page); no Storybook, no browser, no framework module. The command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { attributeReads, attributesRead } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed-attrs.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { ConfigError } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const { FailError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const CSS = (name) => `${DIR(name)}/design/${name}.css`;
const PAGE = SAMPLE('page');

// The samples: the link owns its `href`; the button owns `type` and `data-testid` (it writes `type` itself, so a copy may drop it, and it
// does not write `data-testid`, so a copy may add it); the field owns two attributes of its input, one of them also of its label.
const LINK = '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="href">Go</a>\n';
const LINK_HOVER = '<a data-ds="DS-LINK@1" class="link link-hover" href="#" data-ds-attr="href">Go</a>\n';
const BTN = '<button data-ds="DS-BUTTON@1" class="btn" type="button" data-ds-attr="type data-testid">Go</button>\n';
const BTN_WIDE = '<button data-ds="DS-BUTTON@1" class="btn btn-wide" type="submit" data-ds-attr="type data-testid">Go</button>\n';
const BTN_FLAT = '<button data-ds="DS-BUTTON@1" class="btn btn-flat" type="reset" data-ds-attr="type data-testid">Go</button>\n';
const FIELD = '<label data-ds="DS-FIELD@1" class="field" data-ds-attr="data-testid"><span class="field__name">Name</span><input class="field__input" type="text" data-ds-attr="type data-testid name"></label>\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';

const ELEMENTS = new Map([
  ['link', ['DS-LINK', ['default', 'hover']]], ['btn', ['DS-BUTTON', ['default', 'wide', 'flat']]], ['field', ['DS-FIELD', ['default']]], ['page', ['DS-PAGE', ['default']]],
]);

function passport(id, dir, states, styles) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles };
}

// `files` replaces or adds files by repo-relative path (null removes one); `styles` maps an element dir to its `styles` pointers.
function project(files = {}, styles = {}) {
  const root = tmp('ui-web-embed-attr');
  const samples = {
    [SAMPLE('link')]: LINK, [SAMPLE('link', 'hover')]: LINK_HOVER, [SAMPLE('btn')]: BTN, [SAMPLE('btn', 'wide')]: BTN_WIDE, [SAMPLE('btn', 'flat')]: BTN_FLAT,
    [SAMPLE('field')]: FIELD, [PAGE]: PAGE_SAMPLE,
  };
  for (const [dir, [id, states]] of ELEMENTS) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), states, styles[dir] || [CSS(dir)]));
    put(root, CSS(dir), `.${dir} { }\n`);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(Object.assign(samples, files))) {
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')), { force: true });
    else put(root, rel, content);
  }
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command) {
  try {
    const r = await embed.refresh(embed.parseArgs([command, '--root', root]));
    return { code: r.code, lines: r.lines, error: null };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [], error: e.message };
    if (e instanceof FailError) return { code: 1, lines: [], error: e.message };
    throw e;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
// A copy of the sample of a link, a button or a field, written as a Designer pastes it.
const link = (attrs, label = 'Go') => `<a data-ds="DS-LINK@1" class="link"${attrs}>${label}</a>`;
const btn = (attrs, extra = '') => `<button data-ds="DS-BUTTON@1" class="btn${extra}"${attrs}>Go</button>`;
const OK = (r, u) => `0 ui-web-embed: OK (${r} refreshed, ${u} unchanged)`;
const CHECK_OK = (n) => `0 ui-web-embed: OK (${n} checked, 0 unmarked)`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (n) => `${PAGE}:${n}`;
// The line of a refusal without its trailing <reason> (UI-WEB-263), for the many cases that judge the verdict and not the text.
const shape = (s) => s.replace(/^(1 EMBED-SOURCE-UNPARSABLE \S+ \S+ \S+ \S+) .+$/, '$1');
// A sample whose own declaration is refused is also a finding of its own, at the sample (UI-WEB-370, UI-WEB-371); the cases below that judge
// the line of an instance leave it out, and tests/lib/ui-web-embed-sample-attr-cases.cjs judges it.
const SELF = /^EMBED-SOURCE-UNPARSABLE (\S+):\d+ \S+ \S+ \1 /;
const instanceOnly = (r) => ({ ...r, lines: r.lines.filter((l) => !SELF.test(l)) });
const KIND = (n) => (n === 'style' ? 'style is owned only on the root of a sample whose element lists customProperties' : (['class', 'hidden'].includes(n) ? `${n} is never owned by an instance` : (n.startsWith('data-ds') ? 'a data-ds attribute is a mark of the layer' : 'a text-valued attribute is overridden with data-ds-text')));


(async () => {
  // ---- (a) UI-WEB-254, 255, 256, 252, 257: a link that differs only by its href converts, keeps it through refresh, and check is clean ---------------
  {
    const root = project({ [PAGE]: page(link(' href="/inbox"')) });
    const r = await exec(root, 'convert');
    eq('UI-WEB-254 UI-WEB-255 a copy that differs from the sample only at a declared attribute matches, and convert prints no CONVERT-MARK line for it', `0 CONVERT-COPY ${at(3)} DS-LINK default|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    const converted = page('<a data-ds="DS-LINK@1" class="link" href="/inbox" data-ds-state="default" data-ds-attr="href">Go</a>');
    eq('UI-WEB-255 UI-WEB-257 convert writes the record of the carried names after the records of the root, the href stays as the copy had it', converted, read(root, PAGE));
    eq('UI-WEB-255 the sample of the element gets no declaration from convert: it is the Designer\'s decision', LINK, read(root, SAMPLE('link')));
    eq('UI-WEB-256 UI-WEB-251 a check right after convert finds no drift at the owned attribute', CHECK_OK(1), sum(await exec(root, 'check')));
    const refreshed = await exec(root, 'refresh');
    eq('UI-WEB-256 UI-WEB-251 refresh keeps the href of the instance: the sample value (#) is no default and nothing is rewritten', OK(0, 1), sum(refreshed));
    eq('UI-WEB-256 the bytes of the instance are those of the conversion', converted, read(root, PAGE));
    // a stale instance (the sample changed) is rewritten and keeps the owned attribute
    const stale = project({ [PAGE]: page('<a data-ds="DS-LINK@1" class="link" href="/inbox" data-ds-state="default" data-ds-attr="href">Old</a>') });
    eq('UI-WEB-256 an instance whose rest is stale is a drift of check', `1 EMBED-DRIFT ${at(3)} DS-LINK default`, sum(await exec(stale, 'check')));
    await exec(stale, 'refresh');
    eq('UI-WEB-256 UI-WEB-252 a stale instance is rewritten from the sample and its own href stays at the place of the sample\'s own attribute', converted, read(stale, PAGE));
    const again = await exec(stale, 'refresh');
    eq('UI-WEB-256 the second refresh of the file changes nothing', OK(0, 1), sum(again));
    // the sample's own value is no default: an instance that lists nothing loses the href, and check calls it drift
    const unlisted = project({ [PAGE]: page('<a data-ds="DS-LINK@1" class="link" href="/inbox" data-ds-state="default">Go</a>') });
    eq('UI-WEB-251 UI-WEB-176 an owned attribute the instance writes and does not list is not carried: check reports drift', `1 EMBED-DRIFT ${at(3)} DS-LINK default`, sum(await exec(unlisted, 'check')));
    await exec(unlisted, 'refresh');
    eq('UI-WEB-251 UI-WEB-252 and a rewrite drops it, the sample\'s own href with it', page('<a data-ds="DS-LINK@1" class="link" data-ds-state="default">Go</a>'), read(unlisted, PAGE));
    // a copy that differs at an attribute nobody declares stays unmatched with the place named
    const undeclared = project({ [PAGE]: page(link(' href="/x" target="_blank"')) });
    eq('UI-WEB-254 a copy that differs at an attribute no sample declares is CONVERT-UNMATCHED with the place attribute <name>', `1 CONVERT-UNMATCHED ${at(3)} DS-LINK no state matches; default first differs at line 3: attribute target|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(undeclared, 'convert')));
  }

  // ---- (b) UI-WEB-251, 252, 254: a button copy without `type` stays without it; a name the sample lacks follows the record ----------------------------
  {
    const root = project({ [PAGE]: page(btn('')) });
    await exec(root, 'convert');
    eq('UI-WEB-254 UI-WEB-255 a copy that lacks an owned attribute the sample writes matches, and no record is written for it', page('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">Go</button>'), read(root, PAGE));
    await exec(root, 'refresh');
    eq('UI-WEB-251 UI-WEB-256 refresh leaves the absence: the type="button" of the sample is not copied into the instance', page('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">Go</button>'), read(root, PAGE));
    eq('UI-WEB-256 and the check is clean', CHECK_OK(1), sum(await exec(root, 'check')));

    // a name the sample does not write (data-testid) stands after the records, the one it writes (type) stays in place
    const two = project({ [PAGE]: page(btn(' type="submit" data-testid="save"')) });
    await exec(two, 'convert');
    const expected = page('<button data-ds="DS-BUTTON@1" class="btn" type="submit" data-ds-state="default" data-ds-attr="type data-testid" data-testid="save">Go</button>');
    eq('UI-WEB-255 UI-WEB-257 convert writes the record of a root before the carried names the sample lacks, the order of the declaration', expected, read(two, PAGE));
    eq('UI-WEB-252 UI-WEB-257 refresh writes the same bytes: the record, then each carried name the sample lacks', OK(0, 1), sum(instanceOnly(await exec(two, 'refresh'))));
    eq('UI-WEB-257 the bytes are the same after refresh', expected, read(two, PAGE));
    // refresh builds that start tag from a record alone
    const built = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-attr="data-testid type" data-testid="save" type="submit">Go</button>') });
    await exec(built, 'refresh');
    eq('UI-WEB-251 UI-WEB-257 the names are listed in the order of the declaration whatever order the instance wrote, and carried as it wrote them', expected, read(built, PAGE));
    // an owned attribute is written as the instance has it: quotes, letter case and a value-less form stay
    const verbatim = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-attr="data-testid type" DATA-TESTID=\'a"b\' type>Go</button>') });
    await exec(verbatim, 'refresh');
    check('UI-WEB-252 a carried attribute is written from its name to the end of its value as the instance has it: quotes, case, no value', read(verbatim, PAGE).includes('type data-ds-state="default" data-ds-attr="type data-testid" DATA-TESTID=\'a"b\'>') || read(verbatim, PAGE).includes('data-ds-attr="type data-testid" DATA-TESTID=\'a"b\''), read(verbatim, PAGE));
    check('UI-WEB-252 the value-less type stays value-less at the place of the sample\'s own type', /class="btn" type data-ds-state/.test(read(verbatim, PAGE)), read(verbatim, PAGE));

    // a name declared on a child element and on the root: the element is the one at the same place
    const f = project({ [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name">Name</span><input class="field__input" type="text" data-ds-attr="name" name="q"></label>') });
    await exec(f, 'refresh');
    eq('UI-WEB-252 UI-WEB-251 an owned attribute of a nested element is carried at its element: the record keeps the place of the mark, the name the sample lacks follows it, the owned type is dropped', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name">Name</span><input class="field__input" data-ds-attr="name" name="q"></label>'), read(f, PAGE));
    eq('UI-WEB-256 the second refresh changes nothing', OK(0, 1), sum(await exec(f, 'refresh')));
    const fc = project({ [PAGE]: page('<label data-ds="DS-FIELD@1" class="field"><span class="field__name">Name</span><input class="field__input" type="email" name="q"></label>') });
    eq('UI-WEB-254 UI-WEB-255 a copy that differs at a nested element\'s declared attributes converts', `0 CONVERT-COPY ${at(3)} DS-FIELD default|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(fc, 'convert')));
    eq('UI-WEB-255 UI-WEB-252 the record stands at the place of the mark of the nested element, before the name it carries after', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name">Name</span><input class="field__input" type="email" data-ds-attr="type name" name="q"></label>'), read(fc, PAGE));
  }

  // ---- UI-WEB-252, 257: the records of the root and of a nested element keep the order of the sample's marks beside the text marks ----------------------
  {
    const root = project({ [SAMPLE('link')]: '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-text="label" data-ds-attr="href target">Go</a>\n', [PAGE]: page(link(' href="/x" target="_blank"', 'Save')) });
    await exec(root, 'convert');
    const rootForm = page('<a data-ds="DS-LINK@1" class="link" href="/x" data-ds-state="default" data-ds-text="label" data-ds-attr="href target" target="_blank">Save</a>');
    eq('UI-WEB-257 on a root the records come in the order state, text, slot, then data-ds-attr, and the carried name the sample lacks is the last attribute', rootForm, read(root, PAGE));
    eq('UI-WEB-257 UI-WEB-256 refresh writes the same bytes', OK(0, 1), sum(await exec(root, 'refresh')));
    const inner = project({
      [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><span class="field__name" data-ds-attr="data-testid" data-ds-text="name">Name</span></label>\n',
      [PAGE]: page('<label data-ds="DS-FIELD@1" class="field"><span class="field__name" data-testid="n">Mail</span></label>'),
    });
    await exec(inner, 'convert');
    const innerForm = page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-attr="data-testid" data-testid="n" data-ds-text="name">Mail</span></label>');
    eq('UI-WEB-252 on a nested element the record keeps the place of the mark, the carried name follows it and the text record after that, as in the sample', innerForm, read(inner, PAGE));
    eq('UI-WEB-252 UI-WEB-256 refresh writes the same bytes, and the check is clean', `${OK(0, 1)}|${CHECK_OK(1)}`, `${sum(await exec(inner, 'refresh'))}|${sum(await exec(inner, 'check'))}`);
  }

  // ---- UI-WEB-251, 252, 253: places in the expansion -----------------------------------------------------------------------------------------------
  {
    // nothing carried: every declared attribute of a nested element is gone with the record (the sample's type is no default)
    const none = project({ [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"></label>') });
    await exec(none, 'refresh');
    eq('UI-WEB-251 UI-WEB-252 an instance that carries nothing has none of the declared attributes of a nested element and none of the records', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name">Name</span><input class="field__input"></label>'), read(none, PAGE));

    // two nested elements that declare different names: each name is found on the element at its own path
    const pair = '<label data-ds="DS-FIELD@1" class="field"><span class="field__name" data-ds-attr="data-id">Name</span><input class="field__input" data-ds-attr="name"></label>\n';
    const both = project({ [SAMPLE('field')]: pair, [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-attr="data-id" data-id="7">Name</span><input class="field__input" data-ds-attr="name" name="q"></label>') });
    eq('UI-WEB-253 UI-WEB-252 each listed name is found on the element of the sample at the same path, the siblings apart', OK(0, 1), sum(await exec(both, 'refresh')));
    const swapped = project({ [SAMPLE('field')]: pair, [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-attr="name" name="q">Name</span><input class="field__input"></label>') });
    eq('UI-WEB-253 a name listed on the sibling that does not declare it is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${at(3)} DS-FIELD default name`, sum(await exec(swapped, 'refresh')));

    // a stale instance: the sample moved its slot, so an element of the instance now stands where the sample's slot content is
    const moved = '<section data-ds="DS-FIELD@1" class="field"><div class="field__body" data-ds-slot="body"><a class="x" href="#" data-ds-attr="href">d</a></div><p class="field__foot"></p></section>\n';
    const staleSlot = project({ [SAMPLE('field')]: moved, [PAGE]: page('<section data-ds="DS-FIELD@1" class="field" data-ds-state="default"><div class="field__body"><a class="x" href="/h" data-ds-attr="href">d</a></div><p class="field__foot" data-ds-slot="body">fill</p></section>') });
    eq('UI-WEB-253 UI-WEB-175 a listed name at a place that lies inside a slot the instance fills is no place of the instance: EMBED-NO-TARGET, never a silent loss', `1 EMBED-NO-TARGET ${at(3)} DS-FIELD default href`, sum(await exec(staleSlot, 'refresh')));

    // a sample with an element no end tag closes cannot be a source where it declares
    const open = project({ [SAMPLE('link')]: '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="href">Go<p>x</a>\n', [SAMPLE('link', 'hover')]: '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="href">Go<p>x</a>\n', [PAGE]: page(link(' data-ds-state="default"')) });
    eq('UI-WEB-247 UI-WEB-182 where a sample declares an attribute an element no end tag closes makes the nesting uncertain: the sample cannot be a source', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-LINK default ${SAMPLE('link')} sample unparsable: an element inside the root has no end tag, so the nesting is uncertain`, sum(await exec(open, 'refresh')));

    // the records of a nested element keep the order of the marks when the owned names are all in the sample
    const order = project({
      [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><a class="field__name" href="#" data-ds-attr="href" data-ds-text="name">Name</a></label>\n',
      [PAGE]: page('<label data-ds="DS-FIELD@1" class="field"><a class="field__name" href="/h">Mail</a></label>'),
    });
    await exec(order, 'convert');
    eq('UI-WEB-252 the record of the owned names stands before a text record that follows it in the sample, though no name follows the record', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><a class="field__name" href="/h" data-ds-attr="href" data-ds-text="name">Mail</a></label>'), read(order, PAGE));
    eq('UI-WEB-252 UI-WEB-256 and refresh writes the same bytes', OK(0, 1), sum(await exec(order, 'refresh')));
    // a declared name the copy lacks, with a record after it: the copy's attributes are those the sample's spans correspond to
    const lack = project({
      [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><button class="b" type="button" data-ds-attr="type" data-ds-text="label">Go</button></label>\n',
      [PAGE]: page('<label data-ds="DS-FIELD@1" class="field"><button class="b">Mail</button></label>'),
    });
    await exec(lack, 'convert');
    eq('UI-WEB-254 UI-WEB-255 a copy that lacks a declared name converts, the text record standing after the copy\'s own attributes', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><button class="b" data-ds-text="label">Mail</button></label>'), read(lack, PAGE));
    eq('UI-WEB-256 and refresh writes the same bytes', OK(0, 1), sum(await exec(lack, 'refresh')));
  }

  // ---- UI-WEB-178, 257, 211, 204: the order of the records that convert writes is the order refresh writes ---------------------------------------------
  {
    const stable = async (root, label, expectedForm) => {
      await exec(root, 'convert');
      const converted = read(root, PAGE);
      eq(`${label}: convert writes the form refresh writes`, expectedForm, converted);
      eq(`${label}: refresh after convert changes nothing`, OK(0, 1), sum(await exec(root, 'refresh')));
      eq(`${label}: refresh left the bytes as convert wrote them`, converted, read(root, PAGE));
      const again = await exec(root, 'convert');
      check(`${label}: a second convert changes nothing`, again.lines.some((l) => l.includes('0 copies converted')) && read(root, PAGE) === converted, sum(again));
    };
    // a root: the sample writes its marks in the order attr, slot; UI-WEB-178 and UI-WEB-257 fix the order state, class, text, slot, attr
    await stable(project({
      [SAMPLE('field')]: '<div data-ds="DS-FIELD@1" class="zone" role="x" data-ds-attr="role" data-ds-slot="body">default</div>\n',
      [PAGE]: page('<div data-ds="DS-FIELD@1" class="zone" role="r">mine</div>'),
    }), 'UI-WEB-178 UI-WEB-257 UI-WEB-204 a root whose sample writes the owned record before the slot record', page('<div data-ds="DS-FIELD@1" class="zone" role="r" data-ds-state="default" data-ds-slot="body" data-ds-attr="role">mine</div>'));
    // a root with an owned name the sample lacks: the records, then the name
    await stable(project({
      [SAMPLE('field')]: '<div data-ds="DS-FIELD@1" class="zone" data-ds-attr="role" data-ds-slot="body">default</div>\n',
      [PAGE]: page('<div data-ds="DS-FIELD@1" class="zone" role="r">mine</div>'),
    }), 'UI-WEB-178 UI-WEB-257 UI-WEB-204 a root that carries a name its sample lacks', page('<div data-ds="DS-FIELD@1" class="zone" data-ds-state="default" data-ds-slot="body" data-ds-attr="role" role="r">mine</div>'));
    // a non-root element whose sample puts the slot mark before the text mark (an attribute entry may stand on a slot element)
    const slotFirst = '<label data-ds="DS-FIELD@1" class="field"><div class="b" title="t" data-ds-slot="body" data-ds-text="hint@title">d</div></label>\n';
    await stable(project({
      [SAMPLE('field')]: slotFirst,
      [PAGE]: page('<label data-ds="DS-FIELD@1" class="field"><div class="b" title="T">fill</div></label>'),
    }), 'UI-WEB-177 UI-WEB-204 UI-WEB-211 a non-root element whose sample writes the slot mark before the text mark', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><div class="b" title="T" data-ds-slot="body" data-ds-text="hint@title">fill</div></label>'));
    // the same with an owned record between them
    const three = '<label data-ds="DS-FIELD@1" class="field"><div class="b" title="t" data-ds-slot="body" data-ds-attr="data-id" data-ds-text="hint@title">d</div></label>\n';
    await stable(project({
      [SAMPLE('field')]: three,
      [PAGE]: page('<label data-ds="DS-FIELD@1" class="field"><div class="b" title="T" data-id="3">fill</div></label>'),
    }), 'UI-WEB-177 UI-WEB-252 UI-WEB-204 a non-root element with slot, owned and text records in the sample\'s order', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><div class="b" title="T" data-ds-slot="body" data-ds-attr="data-id" data-id="3" data-ds-text="hint@title">fill</div></label>'));
  }

  // ---- (c) UI-WEB-247, 248, 249, 250: a declaration that breaks the rules of the marks is refused ------------------------------------------------------
  {
    const refused = async (decl, styles = {}, files = {}) => {
      const root = project({ [SAMPLE('link')]: `<a data-ds="DS-LINK@1" class="link" href="#" ${decl}>Go</a>\n`, [PAGE]: page(link(' data-ds-state="default"')), ...files }, styles);
      return instanceOnly(await exec(root, 'refresh'));
    };
    const REFUSED = `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-LINK default ${SAMPLE('link')}`;
    for (const name of ['class', 'style', 'hidden', 'data-ds', 'data-ds-x', 'data-ds-state', 'title', 'value', 'placeholder', 'aria-label', 'alt']) {
      eq(`UI-WEB-248 a declaration of ${name} is EMBED-SOURCE-UNPARSABLE at each instance of the element`, `${REFUSED} owned attribute "${name}" is refused for DS-LINK: ${KIND(name)}`, sum(await refused(`data-ds-attr="${name}"`)));
    }
    eq('UI-WEB-247 UI-WEB-248 a name that is not lower-case letters, digits and - starting with a letter is refused', `${REFUSED} mark rule broken: owned attribute "Href" is not a lower-case attribute name`, sum(await refused('data-ds-attr="Href"')));
    eq('UI-WEB-247 UI-WEB-248 a name twice in one declaration is refused', `${REFUSED} mark rule broken: owned attribute "href" occurs twice in one declaration`, sum(await refused('data-ds-attr="href href"')));
    eq('UI-WEB-247 the declaration with no name is a declaration of nothing, and no rule is broken', OK(1, 0), sum(await refused('data-ds-attr=""')));
    // read by a stylesheet of the palette: an attribute selector or an attr()
    const withCss = async (css, decl) => {
      const root = project({ [CSS('link')]: css, [SAMPLE('link')]: `<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="${decl}">Go</a>\n`, [PAGE]: page(link(' data-ds-state="default"')) });
      return shape(sum(instanceOnly(await exec(root, 'refresh'))));
    };
    eq('UI-WEB-248 UI-WEB-250 an attribute named by an attribute selector of a stylesheet of the element is refused', REFUSED, await withCss('.link[data-state="on"] { }\n', 'data-state'));
    eq('UI-WEB-250 a presence selector [name] reads the attribute too', REFUSED, await withCss('.link[data-state] { }\n', 'data-state'));
    for (const op of ['~=', '|=', '^=', '$=', '*=']) {
      eq(`UI-WEB-250 an attribute selector with the operator ${op} reads the attribute`, REFUSED, await withCss(`.link[data-state${op}"on"] { }\n`, 'data-state'));
    }
    eq('UI-WEB-250 every attribute selector of one prelude is read, not the first only', REFUSED, await withCss('.link[data-other], .link[data-state] { }\n', 'data-state'));
    eq('UI-WEB-250 the letter case of the name and a namespace prefix are ignored', REFUSED, await withCss('.link[ns|DATA-State="on" i] { }\n', 'data-state'));
    eq('UI-WEB-250 a selector inside @media is read', REFUSED, await withCss('@media (min-width: 10px) { .link[data-state] { } }\n', 'data-state'));
    eq('UI-WEB-250 a selector inside @supports is read', REFUSED, await withCss('@supports (display: grid) { .link[data-state] { } }\n', 'data-state'));
    eq('UI-WEB-250 a selector inside @container is read', REFUSED, await withCss('@container (min-width: 10px) { .link[data-state] { } }\n', 'data-state'));
    eq('UI-WEB-250 a selector inside @scope is read', REFUSED, await withCss('@scope ([data-ds="DS-LINK"]) to ([data-ds]) { .link[data-state] { } }\n', 'data-state'));
    for (const fn of ['is', 'where', 'not', 'has']) {
      eq(`UI-WEB-250 a selector inside :${fn}() is read`, REFUSED, await withCss(`.link:${fn}([data-state]) { }\n`, 'data-state'));
    }
    eq('UI-WEB-250 an attr() in the value of a declaration is a read (content: attr(href))', REFUSED, await withCss('.link::after { content: attr(data-state); }\n', 'data-state'));
    eq('UI-WEB-250 an attr() with a type and a fallback reads the name, the fallback too', REFUSED, await withCss('.link { width: attr(data-w px, 1px); }\n', 'data-w'));
    eq('UI-WEB-250 an attr() in the fallback of another attr() is a read', REFUSED, await withCss('.link { width: attr(data-a px, attr(data-w px)); }\n', 'data-w'));
    eq('UI-WEB-250 an attr() inside a nested function and a custom property value is a read', REFUSED, await withCss('.link { --x: calc(attr(data-w px) * 2); }\n', 'data-w'));
    eq('UI-WEB-250 a string and a comment name no attribute: the declaration stands', OK(1, 0), await withCss('/* [data-state] attr(data-state) */ .link::after { content: "[data-state] attr(data-state)"; }\n', 'data-state'));
    eq('UI-WEB-250 the class and the tag of a selector are no attribute read, and a grid line name in a value is no selector', OK(1, 0), await withCss('a.link { grid-template-columns: [data-state] 1fr; }\n', 'data-state'));
    eq('UI-WEB-259 an attribute selector in a statement at-rule (@custom-selector) is read, every selector of its prelude', REFUSED, await withCss('@custom-selector :--b [data-v=on], [data-w];\n.link { }\n', 'data-w'));
    eq('UI-WEB-259 the first selector of the same prelude is read as well', REFUSED, await withCss('@custom-selector :--b [data-v=on], [data-w];\n.link { }\n', 'data-v'));
    eq('UI-WEB-259 a selector() inside the prelude of an @import statement is read', REFUSED, await withCss('@import url(x.css) supports(selector([data-i]));\n.link { }\n', 'data-i'));
    eq('UI-WEB-259 an at-rule statement with no attribute selector reads nothing', OK(1, 0), await withCss('@import url(x.css);\n@custom-selector :--b .x;\n.link { }\n', 'data-i'));
    eq('UI-WEB-250 a name that no stylesheet reads is accepted (href is read nowhere)', OK(0, 1), await withCss('.link[data-other] { }\n', 'href'));

    // which stylesheets: the .css behind the styles of every element, not the .inline.css, a pointer that is not css left out
    const palette = async (files, styles) => {
      const root = project({ [SAMPLE('btn')]: '<button data-ds="DS-BUTTON@1" class="btn" data-ds-attr="data-state">Go</button>\n', [SAMPLE('wide')]: null, ...files, [PAGE]: page('<a data-ds="DS-LINK@1" class="link" data-ds-state="default">Go</a>') }, styles);
      return shape(sum(instanceOnly(await exec(root, 'refresh'))));
    };
    const link1 = { [SAMPLE('link')]: '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="data-state">Go</a>\n' };
    eq('UI-WEB-249 the stylesheets of every element of the palette are read, not only the element that declares', REFUSED, await palette({ ...link1, [CSS('btn')]: '.btn[data-state] { }\n' }, {}));
    eq('UI-WEB-249 a stylesheet that is not named by the styles of any element is not read', OK(1, 0), await palette({ ...link1, 'src/other.css': '[data-state] { }\n' }, {}));
    eq('UI-WEB-249 UI-WEB-184 the .inline.css copies are not read (a known limit: they are generated from the same files)', OK(1, 0), await palette({ ...link1, [`${DIR('link')}/design/link.inline.css`]: '[data-state] { }\n' }, { link: [CSS('link'), `${DIR('link')}/design/link.inline.css`] }));
    eq('UI-WEB-249 a pointer that is not a .css file is left out', OK(1, 0), await palette({ ...link1, [`${DIR('link')}/design/link.scss`]: '[data-state] { }\n' }, { link: [CSS('link'), `${DIR('link')}/design/link.scss`] }));
    eq('UI-WEB-249 a pointer shared through the styles of another element is read once and judged for every declaration', REFUSED, await palette({ ...link1, [CSS('field')]: '.field[data-state] { }\n' }, {}));
    eq('UI-WEB-249 a stylesheet that the parser rejects leaves every declaration unverifiable: each is refused', REFUSED, await palette({ ...link1, [CSS('btn')]: '.btn { color: red;\n' }, {}));
    eq('UI-WEB-249 a stylesheet that cannot be read does the same', REFUSED, await palette({ ...link1 }, { btn: [`${DIR('btn')}/design/missing.css`], link: [CSS('link')] }).then((s) => s.startsWith('1 ') ? REFUSED : s));
    // no declaration, no stylesheet read: an unparsable sheet is no finding of the embed commands
    const none = project({
      [CSS('btn')]: '.btn { color: red;\n',
      [PAGE]: page('<a data-ds="DS-LINK@1" class="link" data-ds-state="default">Go</a>'),
      [SAMPLE('link')]: '<a data-ds="DS-LINK@1" class="link" href="#">Go</a>\n',
      [SAMPLE('link', 'hover')]: '<a data-ds="DS-LINK@1" class="link link-hover" href="#">Go</a>\n',
      [SAMPLE('btn')]: '<button data-ds="DS-BUTTON@1" class="btn" type="button">Go</button>\n',
      [SAMPLE('btn', 'wide')]: '<button data-ds="DS-BUTTON@1" class="btn btn-wide" type="submit">Go</button>\n',
      [SAMPLE('btn', 'flat')]: '<button data-ds="DS-BUTTON@1" class="btn btn-flat" type="reset">Go</button>\n',
      [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><input class="field__input" type="text"></label>\n',
    });
    eq('UI-WEB-249 a project that declares no owned attribute reads no stylesheet', OK(1, 0), sum(await exec(none, 'refresh')));
    // refused declaration also stops convert: the copy is unmatched with the reason sample unusable
    const refusedLink = '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="class">Go</a>\n';
    const conv = project({ [SAMPLE('link')]: refusedLink, [SAMPLE('link', 'hover')]: refusedLink, [PAGE]: page(link(' href="/x"')) });
    eq('UI-WEB-248 a copy of an element whose sample is refused is CONVERT-UNMATCHED with the reason sample unusable', `1 CONVERT-UNMATCHED ${at(3)} DS-LINK sample unusable: owned attribute "class" is refused for DS-LINK: class is never owned by an instance|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(conv, 'convert')));
    // a declaration belongs to the nearest data-ds ancestor-or-self (UI-WEB-247): one inside an instance in the sample is that instance's
    const nested = project({ [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><a data-ds="DS-LINK@1" class="link" href="/n" data-ds-state="default" data-ds-attr="href">Go</a></label>\n', [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"></label>') });
    await exec(nested, 'refresh');
    eq('UI-WEB-247 a declaration inside an instance in the sample of X belongs to that instance, not to X: the nested href stays as that instance carries it', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><a data-ds="DS-LINK@1" class="link" href="/n" data-ds-state="default" data-ds-attr="href">Go</a></label>'), read(nested, PAGE));
    // ... and it is never passed through (UI-WEB-337): an instance of X cannot own the href of the nested link, so a value of its own there is drift
    // and no EMBED-NO-TARGET, and refresh writes the href of the sample back
    const own = page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><a data-ds="DS-LINK@1" class="link" href="/mine" data-ds-state="default" data-ds-attr="href">Go</a></label>');
    const passed = project({ [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><a data-ds="DS-LINK@1" class="link" href="/n" data-ds-state="default" data-ds-attr="href">Go</a></label>\n', [PAGE]: own });
    eq('UI-WEB-337 UI-WEB-247 an owned attribute of a nested element is no attribute of X: the own href in an instance of X is EMBED-DRIFT', `1 EMBED-DRIFT ${at(3)} DS-FIELD default`, sum(await exec(passed, 'check')));
    await exec(passed, 'refresh');
    eq('UI-WEB-337 refresh writes the nested href of the sample over it', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><a data-ds="DS-LINK@1" class="link" href="/n" data-ds-state="default" data-ds-attr="href">Go</a></label>'), read(passed, PAGE));
  }

  // ---- (d) UI-WEB-253: a listed name the sample does not declare, or the element does not carry ---------------------------------------------------
  {
    const run = async (inner) => sum(await exec(project({ [PAGE]: page(inner) }), 'refresh'));
    const tail = `${at(3)} DS-BUTTON default`;
    eq('UI-WEB-253 a name the sample does not declare on that element is EMBED-NO-TARGET with the name as the entry', `1 EMBED-NO-TARGET ${tail} title`, await run('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-attr="title" title="x">Go</button>'));
    eq('UI-WEB-253 a name that the sample does not know at all is a finding as well', `1 EMBED-NO-TARGET ${tail} data-x`, await run('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-attr="data-x" data-x="1">Go</button>'));
    eq('UI-WEB-253 a declared name that the element does not carry (no such attribute written) is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${tail} data-testid`, await run('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-attr="data-testid">Go</button>'));
    eq('UI-WEB-253 the same name listed twice on one element is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${tail} type`, await run('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-attr="type type" type="x">Go</button>'));
    eq('UI-WEB-253 UI-WEB-181 the finding leaves the instance untouched with everything inside it', '1', await (async () => {
      const root = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-attr="title" title="x">Go</button>') });
      const before = read(root, PAGE);
      const r = await exec(root, 'refresh');
      return before === read(root, PAGE) ? String(r.code) : 'written';
    })());
    // the declaration is removed from the sample: the instances that list it are a finding, never a silent loss
    const gone = project({ [SAMPLE('link')]: LINK.replace(' data-ds-attr="href"', ''), [PAGE]: page('<a data-ds="DS-LINK@1" class="link" href="/inbox" data-ds-state="default" data-ds-attr="href">Go</a>') });
    eq('UI-WEB-253 removing a declaration from the sample makes each instance that lists it a finding', `1 EMBED-NO-TARGET ${at(3)} DS-LINK default href`, sum(await exec(gone, 'refresh')));
    eq('UI-WEB-253 and check reports it as well, and writes nothing', `1 EMBED-NO-TARGET ${at(3)} DS-LINK default href`, sum(await exec(gone, 'check')));
    // a name declared on two elements and listed on both is no finding
    const both = project({ [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default" data-ds-attr="data-testid" data-testid="a"><span class="field__name">Name</span><input class="field__input" data-ds-attr="data-testid" data-testid="b"></label>') });
    eq('UI-WEB-253 a name declared on two elements and listed on both is no finding', 0, (await exec(both, 'refresh')).code);
    check('UI-WEB-251 UI-WEB-252 each element keeps its own value of the name', read(both, PAGE).includes('data-testid="a"') && read(both, PAGE).includes('data-testid="b"'), read(both, PAGE));
    // an instance element at a path the sample has no element at, in the expansion
    const moved = project({ [PAGE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-attr="data-testid" data-testid="x">Name</span><input class="field__input"></label>') });
    eq('UI-WEB-253 an element of the instance holds a list where the sample of its place declares none', `1 EMBED-NO-TARGET ${at(3)} DS-FIELD default data-testid`, sum(await exec(moved, 'refresh')));
  }

  // ---- (e) UI-WEB-223, 254: a state conflict at an owned attribute is no conflict --------------------------------------------------------------------
  {
    const inst = '<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" type="menu" data-ds-state="wide flat" data-ds-attr="type">Go</button>';
    const root = project({ [PAGE]: page(inst) });
    eq('UI-WEB-223 UI-WEB-251 two states that set the owned type differently conflict nowhere: the instance keeps its own type', OK(0, 1), sum(await exec(root, 'refresh')));
    eq('UI-WEB-223 UI-WEB-256 and the check is clean, the composition giving nothing of the sample\'s types', CHECK_OK(1), sum(await exec(root, 'check')));
    const none = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" data-ds-state="wide flat">Go</button>') });
    eq('UI-WEB-223 UI-WEB-251 the instance that carries nothing is cleared as well: the declared attribute is a place whether it is carried or not', OK(0, 1), sum(await exec(none, 'refresh')));
    eq('UI-WEB-251 and refresh writes no type for it, none of the two states\' own', page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" data-ds-state="wide flat">Go</button>'), read(none, PAGE));
    // the control: without the declaration the same two states conflict at the attribute
    const bare = (s) => s.replace(' data-ds-attr="type data-testid"', '');
    const control = project({ [SAMPLE('btn')]: bare(BTN), [SAMPLE('btn', 'wide')]: bare(BTN_WIDE), [SAMPLE('btn', 'flat')]: bare(BTN_FLAT), [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" data-ds-state="wide flat">Go</button>') });
    const cr = await exec(control, 'refresh');
    check('UI-WEB-223 without the declaration the same two states are a conflict at the attribute (the control of the case above)', cr.code === 1 && cr.lines.some((l) => l.startsWith('EMBED-STATE-CONFLICT') && l.includes('attribute root type')), sum(cr));
    // a declaration is made in each state sample, and the marks compose like the text marks: the base declares type, one state adds a name
    // to the declaration, the other state keeps it as the base has it, so the composition declares both names
    const grown = { [SAMPLE('btn')]: BTN.replace(' data-ds-attr="type data-testid"', ' data-ds-attr="type"'), [SAMPLE('btn', 'wide')]: BTN_WIDE, [SAMPLE('btn', 'flat')]: BTN_FLAT.replace(' data-ds-attr="type data-testid"', ' data-ds-attr="type"') };
    const composed = project({ ...grown, [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" type="menu" data-ds-state="wide flat" data-ds-attr="type data-testid" data-testid="q">Go</button>') });
    eq('UI-WEB-247 UI-WEB-223 the declaration of one state is part of the composition of a set, a name that a state adds being owned', OK(0, 1), sum(await exec(composed, 'refresh')));
    // a state sample that drops the declaration the base has changes the mark itself: two states that change it differently conflict there
    const dropped = project({ ...grown, [SAMPLE('btn', 'flat')]: BTN_FLAT.replace(' data-ds-attr="type data-testid"', ''), [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" data-ds-state="wide flat">Go</button>') });
    check('UI-WEB-258 UI-WEB-247 the mark is an attribute that composes as data-ds-text does: states that change the declaration differently conflict at data-ds-attr itself', /EMBED-STATE-CONFLICT [^|]* attribute root data-ds-attr wide flat/.test(sum(await exec(dropped, 'refresh'))), sum(await exec(dropped, 'refresh')));
    const droppedOwn = project({ ...grown, [SAMPLE('btn', 'flat')]: BTN_FLAT.replace(' data-ds-attr="type data-testid"', ''), [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" type="menu" data-ds-state="wide flat" data-ds-attr="type">Go</button>') });
    check('UI-WEB-258 UI-WEB-223 no carried attribute of the instance clears the conflict at the declaration, and the instance stays untouched', /EMBED-STATE-CONFLICT [^|]* attribute root data-ds-attr wide flat/.test(sum(await exec(droppedOwn, 'refresh'))) && read(droppedOwn, PAGE).includes('type="menu" data-ds-state="wide flat"'));
    // UI-WEB-260: the base names type; a drops the declaration and sets type, c keeps the declaration and sets another type. The composed
    // result has no declaration, so the conflict at type is not cleared by the declaration of any sample.
    const dropOne = { [SAMPLE('btn')]: BTN.replace(' data-ds-attr="type data-testid"', ' data-ds-attr="type"'), [SAMPLE('btn', 'wide')]: BTN_WIDE.replace(' data-ds-attr="type data-testid"', ''), [SAMPLE('btn', 'flat')]: BTN_FLAT.replace(' data-ds-attr="type data-testid"', ' data-ds-attr="type"') };
    const inst2 = '<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" data-ds-state="wide flat">Go</button>';
    const lost = project({ ...dropOne, [PAGE]: page(inst2) });
    eq('UI-WEB-260 a conflict at an attribute that the composed declaration lacks stays EMBED-STATE-CONFLICT, the instance untouched', `1 EMBED-STATE-CONFLICT ${at(3)} DS-BUTTON wide,flat attribute root type wide flat`, sum(await exec(lost, 'refresh')));
    eq('UI-WEB-260 and the instance is left as written', page(inst2), read(lost, PAGE));
    // the same two states where both keep the declaration: the conflict at type is cleared
    const kept = project({ ...dropOne, [SAMPLE('btn', 'wide')]: BTN_WIDE.replace(' data-ds-attr="type data-testid"', ' data-ds-attr="type"'), [PAGE]: page(inst2) });
    eq('UI-WEB-260 UI-WEB-223 where the composed declaration names type the same conflict is cleared', OK(0, 1), sum(await exec(kept, 'refresh')));
    // a state that adds a name to the declaration clears the conflict at that name, though the base did not name it
    const addName = { [SAMPLE('btn')]: dropOne[SAMPLE('btn')], [SAMPLE('btn', 'wide')]: BTN_WIDE.replace('<button ', '<button data-testid="a" '), [SAMPLE('btn', 'flat')]: BTN_FLAT.replace(' data-ds-attr="type data-testid"', ' data-ds-attr="type"').replace('<button ', '<button data-testid="b" ') };
    const added = project({ ...addName, [PAGE]: page(inst2) });
    eq('UI-WEB-260 UI-WEB-223 a name that the composed declaration gains from one state is owned: the conflict at it is cleared', OK(0, 1), sum(await exec(added, 'refresh')));
    const notAdded = project({ ...addName, [SAMPLE('btn', 'wide')]: addName[SAMPLE('btn', 'wide')].replace(' data-ds-attr="type data-testid"', ' data-ds-attr="type"'), [PAGE]: page(inst2) });
    check('UI-WEB-260 and where no state declares that name the same conflict stands', /EMBED-STATE-CONFLICT [^|]* attribute root data-testid wide flat/.test(sum(await exec(notAdded, 'refresh'))), sum(await exec(notAdded, 'refresh')));
    // convert: a copy of the two states is unmatched while the conflict stands
    const lostCopy = project({ ...dropOne, [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" type="menu">Go</button>') });
    check('UI-WEB-260 convert does not match a copy of the set whose conflict is not cleared', !sum(await exec(lostCopy, 'convert')).includes('CONVERT-COPY'), sum(await exec(lostCopy, 'convert')));
    // two states that set the declaration to different values conflict as well
    const differ = project({ ...grown, [SAMPLE('btn', 'flat')]: BTN_FLAT.replace('data-ds-attr="type data-testid"', 'data-ds-attr="type title2"'), [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" data-ds-state="wide flat">Go</button>') });
    check('UI-WEB-258 two states that set the declaration to different values conflict at it', /EMBED-STATE-CONFLICT [^|]* attribute root data-ds-attr wide flat/.test(sum(await exec(differ, 'refresh'))), sum(await exec(differ, 'refresh')));
    // convert: a copy of the two states with its own type is a match of the set, the type being no conflict
    const copy = project({ [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" type="menu">Go</button>') });
    eq('UI-WEB-254 UI-WEB-230 a copy of a set of states that differs at an owned attribute matches the composition of the set', `0 CONVERT-COPY ${at(3)} DS-BUTTON wide,flat|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(copy, 'convert')));
    eq('UI-WEB-255 UI-WEB-257 convert wrote the record with the states of the set in the order of the palette', page(inst), read(copy, PAGE));
    eq('UI-WEB-256 the second refresh changes nothing', OK(0, 1), sum(await exec(copy, 'refresh')));
  }

  // ---- UI-WEB-223, 245, 242: a text or slot place is cleared only by the mark that the composed result carries ----------------------------------------
  {
    const b = (cls, inner) => `<button data-ds="DS-BUTTON@1" class="${cls}">${inner}</button>\n`;
    const states = (base, wide, flat) => ({ [SAMPLE('btn')]: b('btn', base), [SAMPLE('btn', 'wide')]: b('btn btn-wide', wide), [SAMPLE('btn', 'flat')]: b('btn btn-flat', flat) });
    const inst = (inner) => `<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat" data-ds-state="wide flat">${inner}</button>`;
    // the text mark: wide moves it from the span to the i and changes the span text; flat keeps it on the span and changes the span text
    const moved = states('<span data-ds-text="title">Go</span><i>icon</i>', '<span>A</span><i data-ds-text="title">icon</i>', '<span data-ds-text="title">C</span><i>icon</i>');
    const textInst = inst('<span>q</span><i data-ds-text="title">Mine</i>');
    const text = project({ ...moved, [PAGE]: page(textInst) });
    check('UI-WEB-223 a mark that the base and one state carry, and the composed result does not, clears nothing: the text conflict stays a finding', /^1 EMBED-STATE-CONFLICT [^|]* DS-BUTTON wide,flat text root\.0\.0 wide flat$/.test(sum(await exec(text, 'refresh'))), sum(await exec(text, 'refresh')));
    eq('UI-WEB-223 and the instance is left as written', page(textInst), read(text, PAGE));
    // the control: both states keep the mark on the span, so the override clears the conflict and stands
    const kept = project({ ...states('<span data-ds-text="title">Go</span><i>icon</i>', '<span data-ds-text="title">A</span><i>icon</i>', '<span data-ds-text="title">C</span><i>icon</i>'), [PAGE]: page(inst('<span data-ds-text="title">Mine</span><i>icon</i>')) });
    eq('UI-WEB-223 where the composed result carries the mark on the element the conflict is at, the override clears it', OK(0, 1), sum(await exec(kept, 'refresh')));
    // convert: the copy of the same set is not a match while the conflict is not cleared by the composed marks
    const textCopy = project({ ...moved, [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat"><span>A</span><i>Mine</i></button>') });
    const tc = sum(await exec(textCopy, 'convert'));
    check('UI-WEB-245 convert compares the set with the marks of the composed result: the copy is not converted', !tc.includes('CONVERT-COPY') && tc.includes('CONVERT-UNMATCHED'), tc);
    // the same for a slot: wide moves the slot to the section and changes the content of the first div, flat keeps it on the div
    const slotMoved = states('<div data-ds-slot="body"><p>d</p></div><section><p>e</p></section>', '<div><p>A</p></div><section data-ds-slot="body"><p>e</p></section>', '<div data-ds-slot="body"><p>C</p></div><section><p>e</p></section>');
    const slotInst = inst('<div><p>q</p></div><section data-ds-slot="body">fill</section>');
    const slot = project({ ...slotMoved, [PAGE]: page(slotInst) });
    check('UI-WEB-223 a slot fill clears a conflict only where the composed result carries the slot mark', /^1 EMBED-STATE-CONFLICT [^|]* DS-BUTTON wide,flat text root\.0\.0\.0 wide flat$/.test(sum(await exec(slot, 'refresh'))), sum(await exec(slot, 'refresh')));
    eq('UI-WEB-223 and the instance is left as written', page(slotInst), read(slot, PAGE));
    const slotKept = project({ ...states('<div data-ds-slot="body"><p>d</p></div>', '<div data-ds-slot="body"><p>A</p></div>', '<div data-ds-slot="body"><p>C</p></div>'), [PAGE]: page(inst('<div data-ds-slot="body">fill</div>')) });
    eq('UI-WEB-223 UI-WEB-175 where the composed result carries the slot mark the fill clears the conflict inside it', OK(0, 1), sum(await exec(slotKept, 'refresh')));
    const slotCopy = project({ ...slotMoved, [PAGE]: page('<button data-ds="DS-BUTTON@1" class="btn btn-wide btn-flat"><div><p>A</p></div><section>fill</section></button>') });
    const sc = sum(await exec(slotCopy, 'convert'));
    check('UI-WEB-245 a slot copy is not converted either while the composed result does not carry the mark', !sc.includes('CONVERT-COPY'), sc);

    // a node that a state adds, with its own declaration and its own text mark, is carried by the composed result
    const adds = states('<span>Go</span>', '<span>Go</span><a href="#" data-ds-attr="href">l</a><b data-ds-text="note">n</b>', '<span>Go</span>');
    const addedInst = inst('<span>Go</span><a href="/z" data-ds-attr="href">l</a><b data-ds-text="note">Mine</b>');
    const added = project({ ...adds, [PAGE]: page(addedInst) });
    eq('UI-WEB-260 UI-WEB-242 an element that a state adds carries its own declaration and text mark into the composition: the instance keeps its values', OK(0, 1), sum(await exec(added, 'refresh')));
    const addedBare = project({ ...adds, [PAGE]: page(inst('<span>Go</span><a href="/z">l</a><b>x</b>')) });
    await exec(addedBare, 'refresh');
    eq('UI-WEB-260 UI-WEB-242 and an instance that lists and writes nothing there takes the default text and no href', page(inst('<span>Go</span><a>l</a><b>n</b>')), read(addedBare, PAGE));
  }

  // ---- (f) UI-WEB-204, 255, 256: a second convert and a second refresh change nothing -------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(link(' href="/a"'), link(' href="/b"'), btn(' type="submit" data-testid="x"'), btn(''), btn(' data-testid="y"', ' btn-wide')) });
    const first = await exec(root, 'convert');
    eq('UI-WEB-255 the first convert converts every copy and reports no unmatched copy', `0 ${SUMMARY(0, 5, 0, 0)}`, `${first.code} ${first.lines[first.lines.length - 1]}`);
    const after = read(root, PAGE);
    const second = await exec(root, 'convert');
    eq('UI-WEB-204 UI-WEB-255 a second convert finds the converted copies as instances and changes nothing', after, read(root, PAGE));
    check('UI-WEB-204 the second convert converts no copy', second.lines.some((l) => l.includes('0 copies converted')), sum(second));
    const r1 = await exec(root, 'refresh');
    const afterRefresh = read(root, PAGE);
    const r2 = await exec(root, 'refresh');
    check('UI-WEB-256 a second refresh changes nothing: every instance unchanged', /\(0 refreshed, \d+ unchanged\)/.test(r2.lines.join('|')), `${sum(r1)} / ${sum(r2)}`);
    eq('UI-WEB-256 the bytes are the same after the second refresh', afterRefresh, read(root, PAGE));
    eq('UI-WEB-256 the check is clean after refresh', true, (await exec(root, 'check')).code === 0);
  }

  // ---- UI-WEB-247, UI-WEB-192: a copy with the mark and no state is left as it is -----------------------------------------------------------------
  {
    const root = project({ [PAGE]: page('<a data-ds="DS-LINK@1" class="link" href="/x" data-ds-attr="href">Go</a>') });
    eq('UI-WEB-192 UI-WEB-255 an element with data-ds-attr and no data-ds-state is left as it is and reported as marks without a state', `1 CONVERT-UNMATCHED ${at(3)} DS-LINK marks without a state|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(root, 'convert')));
  }

  // ---- UI-WEB-262, UI-WEB-263, UI-WEB-264: the line of the refusal ends with the reason that names the stylesheets ---------------------------------------
  {
    const NAME = 'data-state';
    const sample = `<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="${NAME}">Go</a>\n`;
    const head = `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-LINK default ${SAMPLE('link')}`;
    const SCOPE = (body) => `@scope ([data-ds="DS-LINK"], [data-ds^="DS-LINK@"]) to ([data-ds])  {\n${body}\n}\n`;
    const files = { [SAMPLE('link')]: sample, [PAGE]: page(link(' data-ds-state="default"')) };
    const one = project({ ...files, [CSS('link')]: SCOPE('.link[data-state] { }') });
    eq('UI-WEB-262 UI-WEB-263 refresh names the stylesheet and the selector that block the name for the element', `${head} owned attribute "data-state" is read for DS-LINK by ${CSS('link')}: selector .link[data-state]`, sum(instanceOnly(await exec(one, 'refresh'))));
    eq('UI-WEB-263 check prints the same text', `${head} owned attribute "data-state" is read for DS-LINK by ${CSS('link')}: selector .link[data-state]`, sum(instanceOnly(await exec(one, 'check'))));
    const two = project({ ...files, [CSS('link')]: SCOPE('.link { content: attr(data-state); }'), [CSS('field')]: '@custom-selector :--b [data-state];\n.field:has([data-state]) { }\n' });
    eq('UI-WEB-262 every stylesheet and, for each, every read that blocks the name is named: the at-rule prelude, the selector and the attr() declaration', `${head} owned attribute "data-state" is read for DS-LINK by ${CSS('field')}: @custom-selector :--b [data-state]; ${CSS('field')}: selector .field:has([data-state]); ${CSS('link')}: attr() in the declaration content: attr(data-state) of .link`, sum(instanceOnly(await exec(two, 'refresh'))));
    const bad = project({ ...files, [CSS('btn')]: '.btn { color: red;\n' });
    eq('UI-WEB-264 UI-WEB-249 a stylesheet that cannot be read or parsed says so', `${head} owned attribute "data-state" cannot be verified for DS-LINK: a stylesheet of the palette cannot be read or parsed`, sum(instanceOnly(await exec(bad, 'refresh'))));
  }

  // ---- UI-WEB-261, UI-WEB-262: a read blocks a name for the elements that hold the stylesheet when it is local, for every element otherwise ---------------
  {
    // A is the link (its stylesheet is the one under test), B is the button. Each declares `data-state` on its own root.
    const NAME = 'data-state';
    const SC = (body) => `@scope ([data-ds="DS-LINK"], [data-ds^="DS-LINK@"]) to ([data-ds]) {\n${body}\n}\n`;
    const SAMPLE_OF = {
      link: `<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="${NAME}">Go</a>\n`,
      btn: `<button data-ds="DS-BUTTON@1" class="btn" type="button" data-ds-attr="${NAME}">Go</button>\n`,
    };
    const INST_OF = { link: link(' data-ds-state="default"'), btn: btn(' data-ds-state="default"') };
    const verdict = async (el, files, styles = {}) => {
      const root = project({ [SAMPLE(el)]: SAMPLE_OF[el], [PAGE]: page(INST_OF[el]), ...files }, styles);
      const r = await exec(root, 'refresh');
      // The sample is judged as its instance is: the same refusal, once, at the sample.
      const own = r.lines.filter((l) => SELF.test(l)).length;
      const viaInstance = r.lines.length - own;
      if (own !== (r.code === 0 ? 0 : 1) || (r.code !== 0 && viaInstance !== 1)) return `MISMATCH ${sum(r)}`;
      return r.code === 0 ? 'accepted' : shape(sum(instanceOnly(r)));
    };
    const REFUSED = { link: `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-LINK default ${SAMPLE('link')}`, btn: `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON default ${SAMPLE('btn')}` };
    const seenCss = new Set();
    // [label, the stylesheet of A, is the name refused on A, is it refused on B]
    const table = [
      // local reads: A only
      ['UI-WEB-261 a selector of the subject compound inside the @scope block blocks the name for A and not for B', SC('.link[data-state] { }'), true, false],
      ['UI-WEB-261 UI-WEB-250 a selector with no class (an input[type=search] of the element) is local too', SC('input[data-state=on] { }'), true, false],
      ['UI-WEB-261 the compound that holds :scope is local', SC(':scope[data-state] { }'), true, false],
      ['UI-WEB-261 a compound between :scope and the subject is local', SC(':scope [data-state] .x { }'), true, false],
      ['UI-WEB-261 a compound right of & is local', SC('& [data-state] .x { }'), true, false],
      ['UI-WEB-261 a nested rule of a rule of the block is local', SC('.link { &[data-state] { color: red; } }'), true, false],
      ['UI-WEB-261 a rule inside @media inside the block is local', SC('@media (min-width: 10px) { .link[data-state] { } }'), true, false],
      ['UI-WEB-261 an attr() in a declaration of a rule of the block is local', SC('.link::after { content: attr(data-state); }'), true, false],
      ['UI-WEB-261 an attr() in a declaration inside @media inside the block is local', SC('@media (min-width: 10px) { .link::after { width: attr(data-state px); } }'), true, false],
      ['UI-WEB-261 a :nth-child(... of S) argument stays on the subject and is local', SC('.link:nth-child(2n of [data-state]) { }'), true, false],
      ['UI-WEB-261 the read of the compound right of :scope stays local when a compound on its left reads another name', SC('[data-other] :scope [data-state] { }'), true, false],
      ['UI-WEB-265 a read in the of list of :nth-child() with a list of single compounds is local', SC('.link:nth-child(2n + 1 of [data-state], .b) { }'), true, false],
      ['UI-WEB-265 a compound that holds :scope inside :is() keeps the read in that compound local', SC('[data-state]:is(:scope) { }'), true, false],
      // escaping reads: every element
      ['UI-WEB-265 UI-WEB-261 an of list with a descendant combinator is global', SC('.x:nth-child(1 of [data-state] .y) { }'), true, true],
      ['UI-WEB-265 an of list with a child combinator on the root is global', SC(':scope:nth-child(1 of [data-state] > .r) { }'), true, true],
      ['UI-WEB-265 a child combinator written with no space in the of list is a combinator', SC('.x:nth-child(1 of [data-state]>.y) { }'), true, true],
      ['UI-WEB-265 a next-sibling combinator written with no space in the of list is a combinator', SC('.x:nth-child(1 of [data-state]+.y) { }'), true, true],
      ['UI-WEB-265 a subsequent-sibling combinator written with no space in the of list is a combinator', SC('.x:nth-child(1 of [data-state]~.y) { }'), true, true],
      ['UI-WEB-265 a combinator in one selector of the of list makes the whole list global', SC('.x:nth-last-child(even of .c, [data-state] ~ .y) { }'), true, true],
      ['UI-WEB-265 a compound left of a :scope inside :is() is global', SC('[data-state] :is(:scope) .x { }'), true, true],
      ['UI-WEB-265 a compound left of a :scope inside :where() is global', SC('[data-state] :where(:scope) { }'), true, true],
      ['UI-WEB-265 a compound left of a & inside :is() is global', SC('[data-state] :is(&) { }'), true, true],
      ['UI-WEB-265 a compound left of a :scope inside :not() and :has() is global', SC('[data-state] :not(:scope) .x:has(&) { }'), true, true],
      ['UI-WEB-261 a compound to the left of :scope is global', SC('[data-state] :scope .x { }'), true, true],
      ['UI-WEB-261 a compound to the left of & is global', SC('[data-state] & .x { }'), true, true],
      ['UI-WEB-261 a sibling to the left of :scope is global', SC('[data-state] ~ :scope { }'), true, true],
      ['UI-WEB-261 an argument of :has() is global', SC('.link:has([data-state]) { }'), true, true],
      ['UI-WEB-261 an argument of :is() is global', SC('.link:is([data-state]) { }'), true, true],
      ['UI-WEB-261 an argument of :where() is global', SC('.link:where([data-state]) { }'), true, true],
      ['UI-WEB-261 an argument of :not() on the subject is global', SC('.link:not([data-state]) { }'), true, true],
      ['UI-WEB-261 an argument of :is() deep inside a compound right of :scope is global', SC(':scope .x:is(.y [data-state]) { }'), true, true],
      // reads outside the block
      ['UI-WEB-261 a rule outside the @scope block is global', `${SC('.link { }')}.link[data-state] { }\n`, true, true],
      ['UI-WEB-261 a rule before the @scope block is global', `.link[data-state] { }\n${SC('.link { }')}`, true, true],
      ['UI-WEB-261 an attr() outside the block is global', `${SC('.link { }')}.link::after { content: attr(data-state); }\n`, true, true],
      ['UI-WEB-261 a @scope without the lower limit is global', '@scope ([data-ds="DS-LINK"], [data-ds^="DS-LINK@"]) {\n.link[data-state] { }\n}\n', true, true],
      ['UI-WEB-261 a read in a second top-level @scope block is global (no single block)', `${SC('.link { }')}${SC('.link[data-state] { }')}`, true, true],
      ['UI-WEB-261 a @scope nested in the block is global', SC('@scope (.x) to (.y) { .link[data-state] { } }'), true, true],
      ['UI-WEB-261 a @scope inside @media is no top-level block and is global', `@media (min-width: 1px) {\n${SC('.link[data-state] { }')}}\n`, true, true],
      ['UI-WEB-259 UI-WEB-261 the prelude of an at-rule inside the block is global', SC('@supports selector([data-state]) { .link { } }'), true, true],
      ['UI-WEB-259 UI-WEB-261 the prelude of the @scope block itself is global', '@scope ([data-ds="DS-LINK"][data-state], [data-ds^="DS-LINK@"]) to ([data-ds]) {\n.link { }\n}\n', true, true],
      ['UI-WEB-259 UI-WEB-261 a statement at-rule is global', `@custom-selector :--b [data-state];\n${SC('.link { }')}`, true, true],
      // nothing reads the name, or another name
      ['UI-WEB-262 a block that reads another name blocks no declaration of this one', SC('.link[data-other] { }'), false, false],
    ];
    for (const [label, css, onA, onB] of table) {
      seenCss.add(css);
      eq(`${label}: on A`, onA ? REFUSED.link : 'accepted', await verdict('link', { [CSS('link')]: css }));
      eq(`${label}: on B`, onB ? REFUSED.btn : 'accepted', await verdict('btn', { [CSS('link')]: css }));
    }

    // UI-WEB-261: the stylesheet of B itself: the same rule, from the other side
    const cssB = `@scope ([data-ds="DS-BUTTON"], [data-ds^="DS-BUTTON@"]) to ([data-ds]) {\n.btn[data-state] { }\n}\n`;
    eq('UI-WEB-261 a local read in the stylesheet of B blocks the name for B', REFUSED.btn, await verdict('btn', { [CSS('btn')]: cssB }));
    eq('UI-WEB-261 UI-WEB-262 and not for A, though the stylesheet of B is read', 'accepted', await verdict('link', { [CSS('btn')]: cssB }));
    // UI-WEB-261: a stylesheet that two elements name is held by both
    const shared = SC('.link[data-state] { }');
    eq('UI-WEB-261 a local read of a file that the styles of B name too blocks the name for B', REFUSED.btn, await verdict('btn', { [CSS('link')]: shared }, { btn: [CSS('btn'), CSS('link')] }));
    // UI-WEB-261: an element that extends A holds the stylesheet of A (a derived element states its own samples)
    const DERIVED = `${DIR('link2')}/design/link2.json`;
    const derived = (extra = {}) => ({
      [DERIVED]: { level: 'base', id: 'DS-LINK2', version: 1, extends: 'DS-LINK@1', sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE('link2') }], events: [], textSlots: [], styles: [`${DIR('link2')}/design/link2.css`] },
      [`${DIR('link2')}/design/link2.css`]: '.link2 { }\n',
      [SAMPLE('link2')]: `<a data-ds="DS-LINK2@1" class="link link2" href="#" data-ds-attr="${NAME}">Go</a>\n`,
      [PAGE]: page('<a data-ds="DS-LINK2@1" class="link link2" data-ds-state="default">Go</a>'),
      ...extra,
    });
    const REFUSED2 = `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-LINK2 default ${SAMPLE('link2')}`;
    const viaA = async (css, own = '.link2 { }\n') => {
      const root = project(derived({ [CSS('link')]: css, [`${DIR('link2')}/design/link2.css`]: own }));
      return shape(sum(instanceOnly(await exec(root, 'refresh'))));
    };
    eq('UI-WEB-261 an element that extends A holds the stylesheet of A: a local read of it blocks the name for A2', REFUSED2, await viaA(SC('.link[data-state] { }')));
    eq('UI-WEB-261 and a read of it that is global blocks the name for A2 as well', REFUSED2, await viaA('.link[data-state] { }\n'));
    eq('UI-WEB-261 UI-WEB-262 an element that extends A is not blocked by a read of the sheet of A that is of another name', 'accepted', await viaA(SC('.link[data-other] { }')).then((s) => (s.startsWith('0 ') ? 'accepted' : s)));
    // the extender's own stylesheet is not held by A: its local read blocks the extender only
    const ownOnly = SC('.link2[data-state] { }').replaceAll('DS-LINK', 'DS-LINK2');
    eq('UI-WEB-261 a local read in the own stylesheet of A2 blocks the name for A2', REFUSED2, await viaA('.link { }\n', ownOnly));
    const rootA = project(derived({ [`${DIR('link2')}/design/link2.css`]: ownOnly, [PAGE]: page(INST_OF.link), [SAMPLE('link')]: SAMPLE_OF.link }));
    // The sample of A2 is refused with no instance of A2 (UI-WEB-370); nothing is said of A.
    const forA = await exec(rootA, 'refresh');
    eq('UI-WEB-261 UI-WEB-262 and the local read in the own stylesheet of A2 does not block the name for A, the base: only A2 is refused', `${REFUSED2.replace(at(3), `${SAMPLE('link2')}:1`)}`, shape(sum(forA)));

    // UI-WEB-262: the refusal names each stylesheet and, for each, what blocks the name for the element (the text of the marks error)
    const sheetOf = (rel, css) => ({ rel, reads: attributeReads(css) });
    const markup = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-markup.cjs'));
    const T = `<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="${NAME}">Go</a>`;
    const errorFor = (sheets, styles) => embed.readMarks(T, markup.elements(T), () => embed.blockedNames(sheets, styles), 'DS-LINK').error;
    const css1 = SC('.link[data-state] { }\n.link::after { content: attr(data-state); }');
    const css2 = '@custom-selector :--b [data-state];\n.x:has([data-state]) { }\n';
    eq('UI-WEB-262 the message names the element, each stylesheet and, for each, the selector and the attr() declaration that block the name',
      'owned attribute "data-state" is read for DS-LINK by a.css: selector .link[data-state]; a.css: attr() in the declaration content: attr(data-state) of .link::after; b.css: @custom-selector :--b [data-state]; b.css: selector .x:has([data-state])',
      errorFor([sheetOf('a.css', css1), sheetOf('b.css', css2)], ['a.css']));
    eq('UI-WEB-262 a stylesheet that the element does not hold is named only for the reads that are global', 'owned attribute "data-state" is read for DS-LINK by b.css: @custom-selector :--b [data-state]; b.css: selector .x:has([data-state])',
      errorFor([sheetOf('a.css', css1), sheetOf('b.css', css2)], ['c.css']));
    eq('UI-WEB-262 a name that no stylesheet blocks for the element has no error', undefined, errorFor([sheetOf('a.css', SC('.link[data-other] { }'))], ['a.css']));
    eq('UI-WEB-262 a read that two stylesheets of the element make is named once for each', 'owned attribute "data-state" is read for DS-LINK by a.css: selector .link[data-state]; b.css: selector .link[data-state]',
      errorFor([sheetOf('a.css', SC('.link[data-state] { }')), sheetOf('b.css', SC('.link[data-state] { }'))], ['a.css', 'b.css']));

    // UI-WEB-262: never wider than the palette-wide reads: for every stylesheet above, the names blocked for A and for B are among the names read
    for (const css of seenCss) {
      const names = attributesRead(css);
      const sheets = [sheetOf('a.css', css)];
      for (const styles of [['a.css'], ['other.css']]) {
        const blocked = [...embed.blockedNames(sheets, styles).keys()];
        check(`UI-WEB-262 the names blocked for an element are among the names the stylesheet reads: ${JSON.stringify(css).slice(0, 60)}`, blocked.every((n) => names.has(n)), JSON.stringify(blocked));
      }
    }
  }

  // ---- UI-DSG-77: the Designer's text ---------------------------------------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const from = style.indexOf('<!-- id: embedded -->');
    const section = style.slice(from, style.indexOf('\n## ', from + 30) < 0 ? style.length : style.indexOf('\n## ', from + 30));
    check('UI-DSG-77 the text tells to declare the owned attributes with data-ds-attr in the sample of a state, by hand', /data-ds-attr/.test(section) && /by hand/.test(section));
    check('UI-DSG-77 it says the instance carries each with its own value or none, lists the ones it carries, and the sample\'s value is no default', /no default/.test(section) && /lists?/.test(section));
    check('UI-DSG-77 it says convert never infers the declaration', /convert/.test(section) && /never (infers?|writes?|adds?)/.test(section));
    check('UI-DSG-77 UI-WEB-248 it names what is refused: class, style, hidden, data-ds, the text-valued attributes and what a stylesheet reads, with the reason', /`class`/.test(section) && /`style`/.test(section) && /`hidden`/.test(section) && /visual state/.test(section) && /EMBED-SOURCE-UNPARSABLE/.test(section));
    check('UI-DSG-77 UI-WEB-261 it says a read blocks the name for the element whose stylesheet it is when it is local to the @scope block, and for every element otherwise', /local to the one top-level `@scope/.test(section) && /every element/.test(section) && /extends? it/.test(section));
    check('UI-DSG-77 UI-WEB-250 it says an attribute selector or an attr() of a stylesheet counts as a read, and the fix is to remove the name or make it a state', /`attr\(name\)`/.test(section) && /attribute selector/.test(section) && /by making the attribute a state of the element/.test(section));
  }

  finish('ui-web-embed owned attributes (the sample declares them with data-ds-attr; an instance keeps its own value or absence through convert, refresh and check; the refusal of class, style, hidden, data-ds, text-valued attributes and every attribute a stylesheet reads; NO-TARGET; state conflicts; idempotence; the Designer text)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
