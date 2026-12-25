// tests/lib/ui-web-embed-tags-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the root tag that an instance owns (facts UI-WEB-407 to
// UI-WEB-418, UI-PAL-19, UI-PAL-20, UI-DSG-86 to UI-DSG-88, and the facts they edit, named in the label of each case): an element lists the tags
// in `ownedTags` of its own passport, the root of every sample is written with a tag from the list, an instance keeps the tag it writes, a
// composite lets its instance choose the tag of a nested root, and a tag outside the list is refused. The fixture is a project of neutral
// elements (a heading that lists three tags and has three states, a plain element that lists none, a card and a pair that nest the heading, a
// deep element that nests the card, a zone with a slot, a panel that nests the zone, an element that extends the heading, an element whose two
// states differ only in the tag, an element with a void root, and a page); no Storybook, no browser, no framework module. The command runs in
// process. Node core only.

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

// The samples are one line each wherever an element nests another, so that an expansion equals its sample byte for byte.
const HEADING = (tag = 'h2', cls = 'heading') => `<${tag} data-ds="DS-HEADING@1" class="${cls}">Title</${tag}>\n`;
const H = (tag = 'h2', cls = 'heading', state = 'default', text = 'Title', endTag = tag) => `<${tag} data-ds="DS-HEADING@1" class="${cls}" data-ds-state="${state}">${text}</${endTag}>`;
const CARD_BODY = (tag = 'h2') => `${H(tag)}<p>Body</p>`;
const CARD_SAMPLE = (tag = 'h2') => `<section data-ds="DS-CARD@1" class="card">${CARD_BODY(tag)}</section>\n`;
const CARD = (tag = 'h2', body = 'Body') => `<section data-ds="DS-CARD@1" class="card" data-ds-state="default">${H(tag)}<p>${body}</p></section>`;
const PAIR_SAMPLE = `<section data-ds="DS-PAIR@1" class="pair">${H('h2')}${H('h3', 'heading heading-big', 'big')}</section>\n`;
// The same pair with no tag of its own, for a project in which the heading lists no tag (the sample would drift against it otherwise).
const PAIR_FLAT = `<section data-ds="DS-PAIR@1" class="pair">${H('h2')}${H('h2', 'heading heading-big', 'big')}</section>\n`;
const PAIR = (a, b) => `<section data-ds="DS-PAIR@1" class="pair" data-ds-state="default">${H(a)}${H(b, 'heading heading-big', 'big')}</section>`;
const DEEP_SAMPLE = `<article data-ds="DS-DEEP@1" class="deep">${CARD()}</article>\n`;
const DEEP = (tag) => `<article data-ds="DS-DEEP@1" class="deep" data-ds-state="default">${CARD(tag)}</article>`;
const ZONE_SAMPLE = '<div data-ds="DS-ZONE@1" class="zone"><div class="zone__body" data-ds-slot="body"><p>empty</p></div></div>\n';
const ZONE = (inner) => `<div data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body" data-ds-slot="body">${inner}</div></div>`;
const PANEL_SAMPLE = `<div data-ds="DS-PANEL@1" class="panel">${ZONE(H('h2'))}</div>\n`;
const PANEL = (inner) => `<div data-ds="DS-PANEL@1" class="panel" data-ds-state="default">${ZONE(inner)}</div>`;
const PLAIN_SAMPLE = '<h2 data-ds="DS-PLAIN@1" class="plain">Plain</h2>\n';
const PLAIN = (tag = 'h2') => `<${tag} data-ds="DS-PLAIN@1" class="plain" data-ds-state="default">Plain</${tag}>`;
const SUB_SAMPLE = '<h4 data-ds="DS-SUB@1" class="sub">Sub</h4>\n';
const SUB = (tag) => `<${tag} data-ds="DS-SUB@1" class="sub" data-ds-state="default">Sub</${tag}>`;
const LONE = (tag) => `<${tag} data-ds="DS-LONE@1" class="lone">Go</${tag}>\n`;
const RULE_SAMPLE = '<hr data-ds="DS-RULE@1" class="rule">\n';
const PAGE_SAMPLE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';

// id, states, the keys that the passport adds (the own list, an `extends`)
const ELEMENTS = new Map([
  ['heading', ['DS-HEADING', ['default', 'big', 'loud'], { ownedTags: ['h1', 'h2', 'h3'], base: 'default' }]],
  ['plain', ['DS-PLAIN', ['default'], {}]],
  ['card', ['DS-CARD', ['default'], {}]],
  ['pair', ['DS-PAIR', ['default'], {}]],
  ['deep', ['DS-DEEP', ['default'], {}]],
  ['zone', ['DS-ZONE', ['default'], {}]],
  ['panel', ['DS-PANEL', ['default'], {}]],
  ['sub', ['DS-SUB', ['default'], { extends: 'DS-HEADING@1' }]],
  ['rule', ['DS-RULE', ['default'], { ownedTags: ['hr', 'div'] }]],
  ['page', ['DS-PAGE', ['default'], {}]],
]);

function passport(id, dir, states, styles, more) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles, ...more };
}

// `files` replaces or adds files by repo-relative path; `more` replaces the extra keys of a passport by element dir; `extra` adds elements
// ([dir, id, states, keys]); `states` replaces the states of an element by dir; `keep` limits the fixture to those elements, so that a sample
// that is judged by a case is not read by the nested instances of the others.
function project(files = {}, more = {}, extra = [], states = {}, keep = null) {
  const root = tmp('ui-web-embed-tags');
  const samples = {
    [SAMPLE('heading')]: HEADING(), [SAMPLE('heading', 'big')]: HEADING('h2', 'heading heading-big'), [SAMPLE('heading', 'loud')]: HEADING('h2', 'heading heading-loud'),
    [SAMPLE('plain')]: PLAIN_SAMPLE, [SAMPLE('card')]: CARD_SAMPLE(), [SAMPLE('pair')]: PAIR_SAMPLE, [SAMPLE('deep')]: DEEP_SAMPLE, [SAMPLE('zone')]: ZONE_SAMPLE,
    [SAMPLE('panel')]: PANEL_SAMPLE, [SAMPLE('sub')]: SUB_SAMPLE, [SAMPLE('rule')]: RULE_SAMPLE, [PAGE]: PAGE_SAMPLE,
  };
  const all = [...ELEMENTS, ...extra.map(([dir, id, st, keys]) => [dir, [id, st, keys]])].filter(([dir]) => keep === null || keep.includes(dir) || extra.some((x) => x[0] === dir));
  for (const dir of Object.keys(samples)) {
    const owner = dir.split('/')[4];
    if (keep !== null && !keep.includes(owner)) delete samples[dir];
  }
  for (const [dir, [id, defaultStates, keys]] of all) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), states[dir] || defaultStates, [CSS(dir)], dir in more ? more[dir] : keys));
    put(root, CSS(dir), `.${dir} { }\n`);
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
// The samples of the composites of the fixture hold six instances between them (a heading in the card, two in the pair, a card and its
// heading in the deep element, a zone and its heading in the panel), counted by every run next to the instances of the page; `b` is that count.
const BASE = 6;
const OK = (r, u, b = BASE) => `0 ui-web-embed: OK (${r} refreshed, ${u + b} unchanged)`;
const CHECK_OK = (n, b = BASE) => `0 ui-web-embed: OK (${n + b} checked, 0 unmarked)`;
const SUMMARY = (e, c, u, a) => `ui-web-embed: convert ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const SET = 'h1,h2,h3';
const REFUSED = (n, id, state, tag, set = SET) => `EMBED-TAG-REFUSED ${at(n)} ${id} ${state} ${tag} ${set}`;
const ROOT_REASON = (tag, id = 'DS-HEADING', set = SET) => `root tag ${JSON.stringify(tag)} is not in ownedTags of ${id}: ${set}`;

(async () => {
  // ---- UI-WEB-407, UI-WEB-409, UI-WEB-413: a tag of the list stays as written, with no record, and a second refresh changes nothing ---------------
  {
    const content = page(H('h1'), H('h2'), H('h3'));
    const root = project({ [PAGE]: content });
    eq('UI-WEB-409 UI-WEB-162 check finds no drift at any tag of the list, the tag of the sample or another', CHECK_OK(3), sum(await exec(root, 'check')));
    eq('UI-WEB-409 UI-WEB-155 refresh rewrites no byte of an instance whose tag is in the list', OK(0, 3), sum(await exec(root, 'refresh')));
    eq('UI-WEB-409 UI-WEB-413 the bytes are those written: no record of the tag appears in any form', content, read(root, PAGE));
    eq('UI-WEB-409 a second refresh changes nothing', OK(0, 3), sum(await exec(root, 'refresh')));

    // the rest of the instance is stale: the tag is kept, the end tag as written included
    const stale = project({ [PAGE]: page(H('h1', 'heading', 'default', 'Old'), H('h3', 'heading', 'default', 'Old', 'H3'), H('h2', 'heading', 'default', 'Old')) });
    eq('UI-WEB-409 UI-WEB-161 a stale instance is drift whatever its tag, exactly as refresh would rewrite it', `1 EMBED-DRIFT ${at(3)} DS-HEADING default|EMBED-DRIFT ${at(4)} DS-HEADING default|EMBED-DRIFT ${at(5)} DS-HEADING default`, sum(await exec(stale, 'check')));
    eq('UI-WEB-409 refresh rewrites the three', OK(3, 0), sum(await exec(stale, 'refresh')));
    eq('UI-WEB-407 UI-WEB-409 refresh keeps the tag of each instance and the end tag as written, and writes the rest from the sample', page(H('h1'), H('h3', 'heading', 'default', 'Title', 'H3'), H('h2')), read(stale, PAGE));
    eq('UI-WEB-409 the second refresh of that file changes nothing and check is clean', `${OK(0, 3)}|${CHECK_OK(3)}`, `${sum(await exec(stale, 'refresh'))}|${sum(await exec(stale, 'check'))}`);

    // an instance with no tag change at all is as before: the tag of the sample
    const same = project({ [PAGE]: page(H('h2', 'heading heading-big', 'big')) });
    eq('UI-WEB-407 UI-WEB-417 an instance that writes the tag of the sample of another state is clean too', CHECK_OK(1), sum(await exec(same, 'check')));
  }

  // ---- UI-WEB-408: a tag outside the list is refused, naming the tag and the list, and the instance is left untouched ----------------------------
  {
    for (const [label, tag] of [['a tag of the same family outside the list', 'h4'], ['an element of another kind', 'p'], ['a tag in upper case: the tag is compared as written', 'H2'], ['a mixed-case tag', 'H1x']]) {
      const content = page(H(tag));
      const root = project({ [PAGE]: content });
      eq(`UI-WEB-408 check: ${label} is EMBED-TAG-REFUSED with the tag as written and the list in the declared order`, `1 ${REFUSED(3, 'DS-HEADING', 'default', tag)}`, sum(await exec(root, 'check')));
      eq(`UI-WEB-408 refresh: ${label} prints the same line`, `1 ${REFUSED(3, 'DS-HEADING', 'default', tag)}`, sum(await exec(root, 'refresh')));
      eq(`UI-WEB-408 UI-WEB-181 ${label}: the instance is left untouched`, content, read(root, PAGE));
    }
    // the list is printed in the order declared, not sorted
    const reorder = project({ [PAGE]: page(H('h4')) }, { heading: { ownedTags: ['h3', 'h1', 'h2'], base: 'default' } });
    eq('UI-WEB-408 the set is the list of the own spec in the declared order, comma-joined with no space', `1 ${REFUSED(3, 'DS-HEADING', 'default', 'h4', 'h3,h1,h2')}`, sum(await exec(reorder, 'check')));
    // a state of several names is printed as the comma-joined token
    const combo = project({ [PAGE]: page(H('h5', 'heading heading-big heading-loud', 'big loud')) });
    eq('UI-WEB-408 UI-WEB-226 the state of an instance of several states is the comma-joined token of its names', `1 ${REFUSED(3, 'DS-HEADING', 'big,loud', 'h5')}`, sum(await exec(combo, 'check')));
    // the findings sort and fail the run with the others; a refused instance does not stop the others from being refreshed
    const mixed = project({ [PAGE]: page(H('h1', 'heading', 'default', 'Old'), H('h4'), H('h2', 'heading', 'default', 'Old')) });
    eq('UI-WEB-408 UI-WEB-153 UI-WEB-162 a refused instance and a drifted one are both reported, in order of the file and line', `1 EMBED-DRIFT ${at(3)} DS-HEADING default|EMBED-DRIFT ${at(5)} DS-HEADING default|${REFUSED(4, 'DS-HEADING', 'default', 'h4')}`, sum(await exec(mixed, 'check')));
    eq('UI-WEB-408 UI-WEB-153 refresh fails the run with the refusal', `1 ${REFUSED(4, 'DS-HEADING', 'default', 'h4')}`, sum(await exec(mixed, 'refresh')));
    eq('UI-WEB-408 UI-WEB-253 the refused instance is untouched and the stale ones are refreshed, their tags kept', page(H('h1'), H('h4'), H('h2')), read(mixed, PAGE));
  }

  // ---- UI-WEB-417, UI-WEB-155, UI-WEB-161: an element that lists no tag expands as before, and no key changes any other verdict -----------------
  {
    const root = project({ [PAGE]: page(PLAIN('h3')) });
    eq('UI-WEB-417 UI-WEB-161 an instance of an element without the list that writes another root tag is drift, not a refusal', `1 EMBED-DRIFT ${at(3)} DS-PLAIN default`, sum(await exec(root, 'check')));
    eq('UI-WEB-417 UI-WEB-155 refresh writes the tag of the sample there', OK(1, 0), sum(await exec(root, 'refresh')));
    eq('UI-WEB-417 UI-WEB-177 the instance now has the tag of the sample, the end tag too', page(PLAIN('h2')), read(root, PAGE));
    const none = project({ [PAGE]: page(H('h1'), PLAIN('h2')), [SAMPLE('pair')]: PAIR_FLAT }, { heading: { base: 'default' } });
    eq('UI-WEB-417 UI-PAL-19 with no element that lists the key an instance with another tag is drift and refresh gives the tag of the sample', `1 EMBED-DRIFT ${at(3)} DS-HEADING default`, sum(await exec(none, 'check')));
    await exec(none, 'refresh');
    eq('UI-WEB-417 UI-WEB-155 and refresh makes the text it always made', page(H('h2'), PLAIN('h2')), read(none, PAGE));
    eq('UI-WEB-417 a sample with any root tag is no finding while no element lists the key', CHECK_OK(2, 0), sum(await exec(project({ [SAMPLE('heading')]: HEADING('h5'), [PAGE]: page(H('h5'), PLAIN('h2')) }, { heading: { base: 'default' } }, [], {}, ['heading', 'plain', 'page']), 'check')));
  }

  // ---- UI-WEB-410, UI-WEB-411, UI-WEB-182: the root of every state sample is judged against the list, with or without an instance ----------------
  {
    const S = SAMPLE('heading', 'big');
    const KEEP = ['heading', 'page'];
    const line = (rel, tag, state, n = 1) => `EMBED-SOURCE-UNPARSABLE ${rel}:${n} DS-HEADING ${state} ${rel} ${ROOT_REASON(tag)}`;
    for (const [label, tag] of [['a tag outside the list', 'h4'], ['a tag in upper case', 'H2'], ['an element of another kind', 'div']]) {
      const root = project({ [S]: HEADING(tag, 'heading heading-big') }, {}, [], {}, KEEP);
      const before = read(root, S);
      eq(`UI-WEB-410 UI-WEB-411 check: ${label} at the root of a sample is a finding with no instance that reads it`, `1 ${line(S, tag, 'big')}`, sum(await exec(root, 'check')));
      eq(`UI-WEB-411 UI-WEB-373 refresh prints the same line`, `1 ${line(S, tag, 'big')}`, sum(await exec(root, 'refresh')));
      eq(`UI-WEB-411 refresh never rewrites the sample for it (${label})`, before, read(root, S));
    }
    // the line is at the start tag of the root, whatever lies above it
    const lower = project({ [S]: `<!-- c -->\n\n${HEADING('h4', 'heading heading-big')}` }, {}, [], {}, KEEP);
    eq('UI-WEB-411 UI-WEB-371 the line is the line of the start tag of the root', `1 ${line(S, 'h4', 'big', 3)}`, sum(await exec(lower, 'check')));
    // an instance that reads the sample is EMBED-SOURCE-UNPARSABLE with the same reason; the sample is judged on its own as well
    const read1 = project({ [S]: HEADING('h4', 'heading heading-big'), [PAGE]: page(H('h1', 'heading heading-big', 'big')) }, {}, [], {}, KEEP);
    eq('UI-WEB-410 UI-WEB-182 UI-WEB-263 UI-WEB-264 an instance that reads the sample is EMBED-SOURCE-UNPARSABLE with the reason of UI-WEB-410, and the sample is a line of its own', `1 ${line(S, 'h4', 'big')}|EMBED-SOURCE-UNPARSABLE ${at(3)} DS-HEADING big ${S} ${ROOT_REASON('h4')}`, sum(await exec(read1, 'check')));
    const untouched = read(read1, PAGE);
    await exec(read1, 'refresh');
    eq('UI-WEB-410 UI-WEB-181 that instance is left untouched', untouched, read(read1, PAGE));
    // the expansion of a composite reaches the sample too
    const reach = project({ [S]: HEADING('h4', 'heading heading-big'), [SAMPLE('card')]: `<section data-ds="DS-CARD@1" class="card">${H('h2', 'heading heading-big', 'big')}<p>Body</p></section>\n`, [PAGE]: page(`<section data-ds="DS-CARD@1" class="card" data-ds-state="default">${H('h2', 'heading heading-big', 'big')}<p>Body</p></section>`) }, {}, [], {}, ['heading', 'card', 'page']);
    check('UI-WEB-410 an instance whose expansion reaches the sample is EMBED-SOURCE-UNPARSABLE too', sum(await exec(reach, 'check')).includes(`EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${SAMPLE('card')} `), sum(await exec(reach, 'check')));
    // no option narrows the judgement
    for (const opt of [['--only', 'DS-PAGE'], ['--only', 'DS-HEADING:default'], ['--release']]) {
      eq(`UI-WEB-411 UI-WEB-372 UI-WEB-393 check ${opt.join(' ')} narrows nothing`, `1 ${line(S, 'h4', 'big')}`, sum(await exec(project({ [S]: HEADING('h4', 'heading heading-big') }, {}, [], {}, KEEP), 'check', ...opt)));
    }
    const elementsFile = path.join(tmp('ui-web-embed-tags-elements'), 'elements.txt');
    fs.writeFileSync(elementsFile, 'DS-PAGE\n');
    eq('UI-WEB-411 UI-WEB-372 check --elements narrows nothing', `1 ${line(S, 'h4', 'big')}`, sum(await exec(project({ [S]: HEADING('h4', 'heading heading-big') }, {}, [], {}, KEEP), 'check', '--elements', elementsFile)));
    // one line for each state, so two states that name one file print two
    const shared = project({ [SAMPLE('heading')]: HEADING('h4') }, {}, [], {}, KEEP);
    put(shared, `${DIR('heading')}/design/heading.json`, { ...passport('DS-HEADING', DIR('heading'), [], [CSS('heading')], { ownedTags: ['h1', 'h2', 'h3'], base: 'default' }), states: [{ name: 'default', sample: SAMPLE('heading') }, { name: 'big', sample: SAMPLE('heading') }] });
    const D = SAMPLE('heading');
    eq('UI-WEB-411 two states that name one file print two lines, sorted', `1 ${line(D, 'h4', 'big')}|${line(D, 'h4', 'default')}`, sum(await exec(shared, 'check')));
    // a sample of an element that lists none is not judged for its root tag
    eq('UI-WEB-410 a sample of an element whose own spec lists none is not judged for its root tag', CHECK_OK(0), sum(await exec(project({ [SAMPLE('plain')]: '<div data-ds="DS-PLAIN@1" class="plain">Plain</div>\n' }), 'check')));
    // the tag of the list that a sample holds is a source of nothing
    const nodefault = project({ [PAGE]: page(H('h3')) });
    eq('UI-WEB-407 UI-WEB-410 the tag of the sample is no default: the instance with another tag of the list is clean', CHECK_OK(1), sum(await exec(nodefault, 'check')));
  }

  // ---- UI-PAL-20, UI-WEB-407: `extends` does not inherit the list --------------------------------------------------------------------------
  {
    const root = project({ [PAGE]: page(SUB('h5')) });
    eq('UI-PAL-20 UI-WEB-417 an element that extends one with a list owns no root tag: another tag is drift, not a refusal', `1 EMBED-DRIFT ${at(3)} DS-SUB default`, sum(await exec(root, 'check')));
    eq('UI-PAL-20 UI-WEB-417 and the sample of the child is not judged against the list of its base', CHECK_OK(0), sum(await exec(project(), 'check')));
    const own = project({ [PAGE]: page(SUB('h5')) }, { sub: { extends: 'DS-HEADING@1', ownedTags: ['h4', 'h5'] } });
    eq('UI-PAL-20 UI-WEB-407 the child that lists its own tags owns them, and none of its base', CHECK_OK(1), sum(await exec(own, 'check')));
    const baseTag = project({ [PAGE]: page(SUB('h1')) }, { sub: { extends: 'DS-HEADING@1', ownedTags: ['h4', 'h5'] } });
    eq('UI-PAL-20 UI-WEB-408 a tag that only the base lists is outside the list of the child, which is named', `1 ${REFUSED(3, 'DS-SUB', 'default', 'h1', 'h4,h5')}`, sum(await exec(baseTag, 'check')));
    const bad = project({}, { sub: { extends: 'DS-HEADING@1', ownedTags: [] } });
    const r = await exec(bad, 'check');
    check('UI-PAL-19 UI-ENT-4 an empty list is a malformed passport: the run fails with the reason', r.code === 1 && r.lines.join('|').includes('"ownedTags" must not be empty'), sum(r));
    const dup = await exec(project({}, { heading: { ownedTags: ['h1', 'h1'] } }), 'check');
    check('UI-PAL-19 UI-ENT-4 a duplicate entry is a malformed passport', dup.code === 1 && dup.lines.join('|').includes('"ownedTags" entry "h1" is duplicated'), sum(dup));
    const upper = await exec(project({}, { heading: { ownedTags: ['H1'] } }), 'check');
    check('UI-PAL-19 UI-ENT-4 an upper-case entry is a malformed passport', upper.code === 1 && upper.lines.join('|').includes('"ownedTags" entry "H1" must be a lower-case tag name'), sum(upper));
  }

  // ---- UI-WEB-412, UI-WEB-413: an instance of a composite chooses the tag of a nested root within the list of the nested element -------------
  {
    const clean = page(CARD('h1'), CARD('h3'), CARD('h2'));
    const root = project({ [PAGE]: clean });
    eq('UI-WEB-412 UI-WEB-409 an instance of the composite whose nested root has a tag of the list is clean', CHECK_OK(3), sum(await exec(root, 'check')));
    eq('UI-WEB-412 UI-WEB-409 refresh keeps the tag of the nested root, no record is written for it', `${OK(0, 3)}`, sum(await exec(root, 'refresh')));
    eq('UI-WEB-413 the bytes are those written', clean, read(root, PAGE));
    const stale = project({ [PAGE]: page(CARD('h1', 'Old')) });
    eq('UI-WEB-412 an instance of the composite with another text is drift', `1 EMBED-DRIFT ${at(3)} DS-CARD default`, sum(await exec(stale, 'check')));
    await exec(stale, 'refresh');
    eq('UI-WEB-412 UI-WEB-409 refresh rewrites it and keeps the tag of the nested root, the end tag included', page(CARD('h1')), read(stale, PAGE));
    eq('UI-WEB-409 the second refresh changes nothing', OK(0, 1), sum(await exec(stale, 'refresh')));

    // the refusal names the nested element, its state and the line of the nested start tag, and leaves the whole instance untouched
    const card = (tag) => `<section data-ds="DS-CARD@1" class="card" data-ds-state="default">\n${H(tag)}<p>Body</p></section>`;
    const refused = project({ [PAGE]: page(card('h4'), CARD('h2')) });
    eq('UI-WEB-408 UI-WEB-412 a nested root with a tag outside the list of the nested element is refused at the nested start tag, with the nested element and state', `1 ${REFUSED(4, 'DS-HEADING', 'default', 'h4')}`, sum(await exec(refused, 'check')));
    const before = read(refused, PAGE);
    eq('UI-WEB-408 refresh prints the same line', `1 ${REFUSED(4, 'DS-HEADING', 'default', 'h4')}`, sum(await exec(refused, 'refresh')));
    eq('UI-WEB-408 UI-WEB-253 the instance is left untouched with everything inside it', before, read(refused, PAGE));
    const upper = project({ [PAGE]: page(CARD('H1')) });
    eq('UI-WEB-408 UI-WEB-412 an upper-case tag of a nested root is outside the list', `1 ${REFUSED(3, 'DS-HEADING', 'default', 'H1')}`, sum(await exec(upper, 'check')));
    const nestedState = project({ [PAGE]: page(`<section data-ds="DS-CARD@1" class="card" data-ds-state="default">${H('h6', 'heading heading-big', 'big')}<p>Body</p></section>`) }, {}, [], {});
    check('UI-WEB-408 UI-WEB-412 the state of the refusal is that of the nested node', sum(await exec(nestedState, 'check')).includes(`${REFUSED(3, 'DS-HEADING', 'big', 'h6')}`), sum(await exec(nestedState, 'check')));

    // each nested root is a place of its own
    const pair = project({ [SAMPLE('pair')]: PAIR_SAMPLE, [PAGE]: page(PAIR('h1', 'h3'), PAIR('h3', 'h1'), PAIR('h2', 'h2')) });
    eq('UI-WEB-412 two nested roots of one element are chosen independently, each within the list', CHECK_OK(3), sum(await exec(pair, 'check')));
    eq('UI-WEB-412 refresh keeps both', OK(0, 3), sum(await exec(pair, 'refresh')));
    const pairBad = project({ [PAGE]: page(PAIR('h1', 'h7')) });
    eq('UI-WEB-408 UI-WEB-412 only the nested root outside the list is refused, with its own state', `1 ${REFUSED(3, 'DS-HEADING', 'big', 'h7')}`, sum(await exec(pairBad, 'check')));

    // a nested root of a nested root is a place too
    const deep = project({ [PAGE]: page(DEEP('h1'), DEEP('h3')) });
    eq('UI-WEB-412 a nested root of a nested root is a place of the composite built on both', CHECK_OK(2), sum(await exec(deep, 'check')));
    eq('UI-WEB-412 UI-WEB-409 refresh keeps those tags', OK(0, 2), sum(await exec(deep, 'refresh')));
    const deepBad = project({ [PAGE]: page(DEEP('h5')) });
    eq('UI-WEB-408 UI-WEB-412 a deep nested root outside the list is refused, naming the element whose list judges it', `1 ${REFUSED(3, 'DS-HEADING', 'default', 'h5')}`, sum(await exec(deepBad, 'check')));
    const deepStale = project({ [PAGE]: page(DEEP('h1').replace('Body', 'Old')) });
    await exec(deepStale, 'refresh');
    eq('UI-WEB-412 UI-WEB-409 a stale instance of the deep composite is rewritten with the deep tag kept', page(DEEP('h1')), read(deepStale, PAGE));
    const nonListed = project({ [PAGE]: page(CARD('h1')), [SAMPLE('pair')]: PAIR_FLAT }, { heading: { base: 'default' } });
    eq('UI-WEB-412 UI-WEB-417 a nested element that lists none is no place: another tag there is drift', `1 EMBED-DRIFT ${at(3)} DS-CARD default`, sum(await exec(nonListed, 'check')));

    // a node inside a slot fill belongs to the nearest instance
    const filled = project({ [PAGE]: page(ZONE(H('h1')), ZONE(H('h3'))) });
    eq('UI-WEB-412 UI-WEB-190 an instance of the element in the fill of a slot is judged on its own list and is clean', CHECK_OK(4), sum(await exec(filled, 'check')));
    const filledBad = project({ [PAGE]: page(ZONE(H('h4'))) });
    eq('UI-WEB-412 UI-WEB-190 a tag outside the list in a fill is a refusal of the instance in the fill, at its own line and element', `1 ${REFUSED(3, 'DS-HEADING', 'default', 'h4')}`, sum(await exec(filledBad, 'check')));
    const panelFilled = project({ [PAGE]: page(PANEL(H('h1'))) });
    eq('UI-WEB-412 UI-WEB-190 a nested root that the sample of a composite holds in a slot fill is no place of the composite: the fill passes through whole', CHECK_OK(2), sum(await exec(panelFilled, 'check')));
    const panelUnfilled = project({ [PAGE]: page(`<div data-ds="DS-PANEL@1" class="panel" data-ds-state="default"><div data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body">${H('h1')}</div></div></div>`) });
    check('UI-WEB-412 UI-WEB-337 a node inside a fill of a nested instance is no place of the composite: written without the record of the slot it is drift', sum(await exec(panelUnfilled, 'check')).startsWith(`1 EMBED-DRIFT ${at(3)} DS-PANEL default`), sum(await exec(panelUnfilled, 'check')));
  }

  // ---- UI-WEB-412, UI-WEB-413: the node of an instance is a place only where it stands for the nested element of the sample ---------------
  {
    // another element at the place of the nested root is no choice of a tag: the instance is stale there, and refresh writes the sample's own tag
    const wrong = project({ [PAGE]: page(`<section data-ds="DS-CARD@1" class="card" data-ds-state="default"><h5 data-ds="DS-PLAIN@1" class="plain" data-ds-state="default">Plain</h5><p>Body</p></section>`) });
    eq('UI-WEB-412 UI-WEB-413 a node of another element at the place of a nested root is no place of the tag: the instance is drift, not a refusal', `1 EMBED-DRIFT ${at(3)} DS-CARD default`, sum(await exec(wrong, 'check')));
    await exec(wrong, 'refresh');
    eq('UI-WEB-412 refresh writes the nested root of the sample there, with the tag of the sample', page(CARD('h2')), read(wrong, PAGE));
    // the nested root in the fill of a slot that a nested instance holds is the fill's: the content of an unrecorded slot is written from the sample
    const unrecorded = project({ [PAGE]: page(`<div data-ds="DS-PANEL@1" class="panel" data-ds-state="default"><div data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body">${H('h1')}</div></div></div>`) });
    await exec(unrecorded, 'refresh');
    eq('UI-WEB-412 UI-WEB-190 a nested root inside a slot of a nested instance is no place of the composite: refresh writes the tag of the sample there', page(PANEL(H('h2'))), read(unrecorded, PAGE));
    // an unmarked copy that stands in the sample and holds a mark of the element is a nested root as well, and has no state to name
    const note = (tag) => `<section data-ds="DS-NOTE@1" class="note" data-ds-state="default"><${tag} data-ds="DS-HEADING@1" class="heading" data-ds-text="title">Title</${tag}></section>`;
    const files = { [SAMPLE('note')]: '<section data-ds="DS-NOTE@1" class="note"><h2 data-ds="DS-HEADING@1" class="heading" data-ds-text="title">Title</h2></section>\n' };
    const withNote = (tag) => project({ ...files, [PAGE]: page(note(tag)) }, {}, [['note', 'DS-NOTE', ['default'], {}]]);
    eq('UI-WEB-412 UI-WEB-330 the tag of an unmarked copy that the sample holds as plain markup is a place too, and a tag of the list is clean', `0 ui-web-embed: OK (${2 + BASE} checked, 1 unmarked, of them 1 in 1 samples that hold no mark)`, sum(await exec(project({ ...files, [PAGE]: page(note('h1'), note('h3')) }, {}, [['note', 'DS-NOTE', ['default'], {}]]), 'check')));
    eq('UI-WEB-408 UI-WEB-412 UI-WEB-420 a tag outside the list at an unmarked copy is refused with `-` for the state, which the copy does not have', `1 ${REFUSED(3, 'DS-HEADING', '-', 'h4')}`, sum(await exec(withNote('h4'), 'check')));
  }

  // ---- UI-WEB-412: the content of a slot that the instance fills is the fill's, wherever the instance writes the record of the slot ----------
  {
    const boxSample = `<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">${H('h2')}</div></div>\n`;
    // the slot record stands on another element than the slot of the sample, and a heading with a tag outside the list stands at the place of the sample's own
    const inst = `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"><div class="box__body">${H('h4')}</div><p data-ds-slot="body">x</p></div>`;
    const root = project({ [SAMPLE('box')]: boxSample, [PAGE]: page(inst) }, {}, [['box', 'DS-BOX', ['default'], {}]]);
    eq('UI-WEB-412 UI-WEB-190 a node at the place of a filled slot of the sample is no place of a tag, so that the instance is drift and no refusal', `1 EMBED-DRIFT ${at(3)} DS-BOX default`, sum(await exec(root, 'check')));
  }

  // ---- UI-WEB-415, UI-WEB-221: the instance's tag wins in a composition of several states ------------------------------------------------------
  {
    const combo = (tag, endTag = tag) => `<${tag} data-ds="DS-HEADING@1" class="heading heading-big heading-loud" data-ds-state="big loud">Title</${endTag}>`;
    const root = project({ [PAGE]: page(combo('h1'), combo('h3'), combo('h2')) });
    eq('UI-WEB-415 UI-WEB-221 an instance of several states keeps its tag in the composed result: no drift', CHECK_OK(3), sum(await exec(root, 'check')));
    eq('UI-WEB-415 UI-WEB-409 refresh changes nothing', OK(0, 3), sum(await exec(root, 'refresh')));
    const stale = project({ [PAGE]: page(combo('h3').replace('Title', 'Old')) });
    await exec(stale, 'refresh');
    eq('UI-WEB-415 UI-WEB-407 a stale instance of several states is rewritten with the tag it has', page(combo('h3')), read(stale, PAGE));
    const bad = project({ [PAGE]: page(combo('h4')) });
    eq('UI-WEB-415 UI-WEB-408 a tag outside the list is refused for an instance of several states, whatever the states', `1 ${REFUSED(3, 'DS-HEADING', 'big,loud', 'h4')}`, sum(await exec(bad, 'check')));
    const other = project({ [SAMPLE('heading', 'loud')]: HEADING('h1', 'heading heading-loud'), [PAGE]: page(combo('h1')) });
    const o = sum(await exec(other, 'check'));
    check('UI-WEB-415 UI-WEB-241 a state whose sample has another root tag than the base is still EMBED-SOURCE-UNPARSABLE: the tag of the instance is not read for it', o.includes(`EMBED-SOURCE-UNPARSABLE ${at(3)} DS-HEADING big,loud `) && o.includes('another tag than the root of the base sample'), o);
  }

  // ---- UI-WEB-416, UI-DSG-88: an owned root tag is an owned place of the neutral form ------------------------------------------------------
  {
    const lone = project({ [SAMPLE('lone')]: LONE('h1'), [SAMPLE('lone', 'alt')]: LONE('h2') }, {}, [['lone', 'DS-LONE', ['default', 'alt'], { ownedTags: ['h1', 'h2'] }]]);
    eq('UI-WEB-416 UI-WEB-392 two states whose samples differ only in the owned root tag are EMBED-STATE-INDISTINCT, at the sample of the second', `1 EMBED-STATE-INDISTINCT ${SAMPLE('lone', 'alt')}:1 DS-LONE default alt`, sum(await exec(lone, 'check')));
    eq('UI-WEB-416 refresh prints it too and writes no sample', `1 EMBED-STATE-INDISTINCT ${SAMPLE('lone', 'alt')}:1 DS-LONE default alt`, sum(await exec(lone, 'refresh')));
    eq('UI-WEB-416 no sample is rewritten', LONE('h2'), read(lone, SAMPLE('lone', 'alt')));
    const classes = project({ [SAMPLE('lone')]: LONE('h1').replace('class="lone"', 'class="lone a"'), [SAMPLE('lone', 'alt')]: LONE('h2') }, {}, [['lone', 'DS-LONE', ['default', 'alt'], { ownedTags: ['h1', 'h2'] }]]);
    eq('UI-WEB-416 UI-WEB-396 a state that differs elsewhere than in the tag is no pair', CHECK_OK(0), sum(await exec(classes, 'check')));
    const open = project({ [SAMPLE('lone')]: LONE('h1'), [SAMPLE('lone', 'alt')]: LONE('h2') }, {}, [['lone', 'DS-LONE', ['default', 'alt'], {}]]);
    eq('UI-WEB-416 where the element lists no tags its root tag stays part of the neutral form: no pair', CHECK_OK(0), sum(await exec(open, 'check')));
    const strange = project({ [SAMPLE('lone')]: LONE('h1'), [SAMPLE('lone', 'alt')]: LONE('h2').replace('</h2>', '</H2>') }, {}, [['lone', 'DS-LONE', ['default', 'alt'], { ownedTags: ['h1', 'h2'] }]]);
    eq('UI-WEB-416 the name of the end tag is emptied as well, so its case is no difference', `1 EMBED-STATE-INDISTINCT ${SAMPLE('lone', 'alt')}:1 DS-LONE default alt`, sum(await exec(strange, 'check')));
    // a nested root of an element that lists tags counts the same
    const nested = project({ [SAMPLE('card', 'alt')]: CARD_SAMPLE('h3') }, {}, [], { card: ['default', 'alt'] });
    eq('UI-WEB-416 UI-WEB-412 two states of a composite whose samples differ only in the tag of a nested root are EMBED-STATE-INDISTINCT', `1 EMBED-STATE-INDISTINCT ${SAMPLE('card', 'alt')}:1 DS-CARD default alt`, sum(await exec(nested, 'check')));
    // the heading itself: three states that differ by a class
    eq('UI-WEB-416 the states of the heading differ at the class of the root: no pair', CHECK_OK(0), sum(await exec(project(), 'check')));
  }

  // ---- UI-WEB-414, UI-WEB-418: convert matches a copy that differs only in an owned root tag ---------------------------------------------------
  {
    const copy = (tag, endTag = tag) => `<${tag} data-ds="DS-HEADING@1" class="heading">Title</${endTag}>`;
    const root = project({ [PAGE]: page(copy('h1'), copy('h3'), copy('h2')) });
    const passports = ['heading', 'card', 'plain'].map((d) => read(root, `${DIR(d)}/design/${d}.json`));
    eq('UI-WEB-414 UI-WEB-418 a copy that differs from a state sample only at an owned root tag is converted, with no CONVERT-MARK line', `0 CONVERT-COPY ${at(3)} DS-HEADING default|CONVERT-COPY ${at(4)} DS-HEADING default|CONVERT-COPY ${at(5)} DS-HEADING default|${SUMMARY(0, 3, 0, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-414 UI-WEB-413 the converted instance keeps the tag as the copy has it and carries no record', page(H('h1'), H('h3'), H('h2')), read(root, PAGE));
    eq('UI-WEB-414 UI-WEB-204 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(root, 'convert')));
    eq('UI-WEB-414 UI-WEB-409 the converted file is clean for check and refresh', `${CHECK_OK(3)}|${OK(0, 3)}`, `${sum(await exec(root, 'check'))}|${sum(await exec(root, 'refresh'))}`);
    eq('UI-WEB-414 UI-WEB-207 convert never infers an ownedTags declaration: no passport changes', passports.join('|'), ['heading', 'card', 'plain'].map((d) => read(root, `${DIR(d)}/design/${d}.json`)).join('|'));

    // a state of the copy still has to match: the class picks the state, the tag is free
    const big = project({ [PAGE]: page(`<h1 data-ds="DS-HEADING@1" class="heading heading-big">Title</h1>`) });
    eq('UI-WEB-414 UI-WEB-194 the tag is free but the rest picks the state', `0 CONVERT-COPY ${at(3)} DS-HEADING big|${SUMMARY(0, 1, 0, 0)}`, sum(await exec(big, 'convert')));

    // a tag outside the list is not matched
    for (const [label, tag] of [['outside the list', 'h4'], ['in upper case', 'H2'], ['another kind', 'div']]) {
      const c = project({ [PAGE]: page(copy(tag)) });
      const out = sum(await exec(c, 'convert'));
      eq(`UI-WEB-414 UI-WEB-205 a copy whose root tag is ${label} is CONVERT-UNMATCHED with the place root tag`, `1 CONVERT-UNMATCHED ${at(3)} DS-HEADING no state matches; big first differs at line 3: root tag|${SUMMARY(0, 0, 1, 0)}`, out);
      eq(`UI-WEB-414 a copy whose root tag is ${label} is left as written`, page(copy(tag)), read(c, PAGE));
    }
    // the end tag is judged with the start tag: a copy that closes with another name is no copy at all (the scanner leaves it unclosed)
    // a copy of the composite with a nested root tag of the list converts, and the instance is the one that refresh keeps
    const cardCopy = (tag) => `<section data-ds="DS-CARD@1" class="card">${H(tag)}<p>Body</p></section>`;
    const cards = project({ [PAGE]: page(cardCopy('h1'), cardCopy('h3')) });
    eq('UI-WEB-414 UI-WEB-412 a copy of the composite that differs only at the tag of a nested root of the list is converted', `0 CONVERT-COPY ${at(3)} DS-CARD default|CONVERT-COPY ${at(4)} DS-CARD default|${SUMMARY(0, 2, 0, 0)}`, sum(await exec(cards, 'convert')));
    eq('UI-WEB-414 UI-WEB-413 the instance of the composite keeps the nested tag and carries no record', page(CARD('h1'), CARD('h3')), read(cards, PAGE));
    eq('UI-WEB-414 UI-WEB-409 it is clean for check', `${CHECK_OK(2)}|${OK(0, 2)}`, `${sum(await exec(cards, 'check'))}|${sum(await exec(cards, 'refresh'))}`);
    eq('UI-WEB-414 a second convert changes nothing', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await exec(cards, 'convert')));
    const cardBad = project({ [PAGE]: page(cardCopy('h4')) });
    eq('UI-WEB-414 UI-WEB-205 a copy of the composite whose nested root tag is outside the list is CONVERT-UNMATCHED at the place root tag', `1 CONVERT-UNMATCHED ${at(3)} DS-CARD no state matches; default first differs at line 3: root tag|${SUMMARY(0, 0, 1, 0)}`, sum(await exec(cardBad, 'convert')));
    const deepCopy = (tag) => `<article data-ds="DS-DEEP@1" class="deep">${CARD(tag)}</article>`;
    const deep = project({ [PAGE]: page(deepCopy('h1'), deepCopy('h7')) });
    eq('UI-WEB-414 UI-WEB-412 the nested root of a nested root is a place for convert too, and a tag outside the list leaves the copy unmatched', `1 CONVERT-COPY ${at(3)} DS-DEEP default|CONVERT-UNMATCHED ${at(4)} DS-DEEP no state matches; default first differs at line 4: root tag|${SUMMARY(0, 1, 1, 0)}`, sum(await exec(deep, 'convert')));

    // an element that lists none: a copy with another tag is not matched, and no declaration is invented
    const plain = project({ [PAGE]: page('<h3 data-ds="DS-PLAIN@1" class="plain">Plain</h3>') });
    const plainPassport = read(plain, `${DIR('plain')}/design/plain.json`);
    const out = sum(await exec(plain, 'convert'));
    check('UI-WEB-414 UI-WEB-417 UI-WEB-207 a copy of an element that lists no tag with another root tag stays unmatched and no CONVERT-MARK line is printed', out.startsWith(`1 CONVERT-UNMATCHED ${at(3)} DS-PLAIN `) && !out.includes('CONVERT-MARK'), out);
    eq('UI-WEB-414 UI-WEB-207 the passport of that element is not changed: no ownedTags is ever written', plainPassport, read(plain, `${DIR('plain')}/design/plain.json`));

    // a void root against one with an end tag: the tag would leave no end tag, so it is no match
    const rule = project({ [PAGE]: page('<hr data-ds="DS-RULE@1" class="rule">', '<div data-ds="DS-RULE@1" class="rule">Go</div>') });
    const ruleOut = sum(await exec(rule, 'convert'));
    check('UI-WEB-414 UI-WEB-421 a void root of the sample is matched only by a void root of the copy: the other is unmatched at the place root tag', ruleOut.includes(`CONVERT-COPY ${at(3)} DS-RULE default`) && ruleOut.includes(`CONVERT-UNMATCHED ${at(4)} DS-RULE no state matches; default first differs at line 4: root tag`), ruleOut);
  }

  // ---- UI-WEB-407: a tag that is void on one side and not on the other would write markup no end tag closes: refused --------------------------
  {
    const root = project({ [PAGE]: page('<div data-ds="DS-RULE@1" class="rule" data-ds-state="default">Go</div>') });
    eq('UI-WEB-421 UI-WEB-408 a tag of the list that is void where the sample is not, or the other way round, is refused with the whole list, though the tag is in it, and not written', `1 EMBED-TAG-REFUSED ${at(3)} DS-RULE default div hr,div`, sum(await exec(root, 'check')));
    const ok = project({ [PAGE]: page('<hr data-ds="DS-RULE@1" class="rule" data-ds-state="default">') });
    eq('UI-WEB-421 UI-WEB-407 a void root with a void tag of the list is clean', CHECK_OK(1), sum(await exec(ok, 'check')));
    // the same at a passed-through nested root
    const box = (inner) => `<div data-ds="DS-RULEBOX@1" class="rulebox" data-ds-state="default">${inner}</div>`;
    const rule = (tag, tail) => `<${tag} data-ds="DS-RULE@1" class="rule" data-ds-state="default">${tail}`;
    const nest = (inner) => project({ [SAMPLE('rulebox')]: `<div data-ds="DS-RULEBOX@1" class="rulebox">${rule('hr', '')}</div>\n`, [PAGE]: page(box(inner)) }, {}, [['rulebox', 'DS-RULEBOX', ['default'], {}]]);
    eq('UI-WEB-421 UI-WEB-412 a void nested root with a void tag of the list is clean', CHECK_OK(1, BASE + 1), sum(await exec(nest(rule('hr', '')), 'check')));
    eq('UI-WEB-421 UI-WEB-412 UI-WEB-408 a closing tag of the list at a nested root that the sample writes void is refused with the nested element and the whole list', `1 ${REFUSED(3, 'DS-RULE', 'default', 'div', 'hr,div')}`, sum(await exec(nest(rule('div', 'Go</div>')), 'check')));
  }

  // ---- UI-DSG-86, UI-DSG-87, UI-DSG-88: the Designer's text ---------------------------------------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const from = style.indexOf('<!-- id: embedded -->');
    const section = style.slice(from, style.indexOf('\n## ', from + 30) < 0 ? style.length : style.indexOf('\n## ', from + 30));
    const bullet = section.slice(section.indexOf('* **Root tags an instance owns'));
    const own = bullet.slice(0, bullet.indexOf('\n'));
    check('UI-DSG-86 the text tells to list the tags in ownedTags of the passport of the element: a non-empty array of distinct lower-case names', /`ownedTags`/.test(own) && /passport/.test(own) && /non-empty/.test(own) && /lower-case/.test(own) && /distinct/.test(own));
    check('UI-DSG-86 UI-WEB-410 it tells to write the root of the sample of every state with a tag from the list', /root of the sample of every state/.test(own) && /from the list/.test(own));
    check('UI-DSG-86 UI-PAL-20 it says the list is not inherited, so an element that extends another lists its own tags', /not inherited/.test(own) && /extends another lists its own tags/.test(own));
    check('UI-DSG-86 UI-WEB-411 it says what is refused: an empty list, a repeated or ill-formed name, and a sample root outside the list, judged for every state sample on every run', /empty list/.test(own) && /repeated/.test(own) && /outside the list/.test(own) && /every run/.test(own));
    check('UI-DSG-86 UI-WEB-414 it says the declaration is made by hand and convert never infers it', /by hand/.test(own) && /`convert`/.test(own) && /never infers/.test(own));
    check('UI-DSG-87 UI-WEB-412 it says an instance of a composite chooses the tag of a nested root within the list of the nested element, a node inside a slot fill excepted', /nested/.test(own) && /composite/.test(own) && /slot fill/.test(own));
    check('UI-DSG-87 UI-WEB-413 UI-WEB-409 it says no record is written for the tag, refresh keeps it and check finds no drift at it', /no record/.test(own) && /`refresh` keeps/.test(own) && /`check`/.test(own));
    check('UI-DSG-87 UI-WEB-408 it names EMBED-TAG-REFUSED with its fields and how it is cleared', own.includes('`EMBED-TAG-REFUSED <file>:<line> <ID> <state> <tag> <set>`') && /choosing a tag from the named list/.test(own) && /adding the tag to the list/.test(own));
    check('UI-DSG-87 UI-WEB-414 it says a copy with such a tag stays unmatched in convert with the place root tag', /unmatched/.test(own) && /`root tag`/.test(own));
    check('UI-DSG-88 UI-WEB-416 it says an owned root tag is no change between two states, so two states that differ only in it are EMBED-STATE-INDISTINCT', /`EMBED-STATE-INDISTINCT`/.test(own) && /no change/.test(own) && /nested instance/.test(own));
    check('UI-WEB-408 the list of findings in the text names EMBED-TAG-REFUSED with its fields', /`EMBED-TAG-REFUSED <file>:<line> <ID> <state> <tag> <set>` \(/.test(section.slice(section.indexOf('* Findings, one per line'))));
  }

  finish('ui-web-embed owned root tags (the list ownedTags of the own passport, an instance and a composite choosing the root tag of themselves and of a nested root, EMBED-TAG-REFUSED, the root of every state sample judged, convert matching and leaving unmatched, no record, the neutral form, the combinations of states, the Designer text)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
