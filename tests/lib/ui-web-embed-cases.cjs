// tests/lib/ui-web-embed-cases.cjs — the cases of tests/ui-web-embed.test.sh (facts UI-WEB-3, UI-WEB-150 to UI-WEB-187, UI-DSG-60 to
// UI-DSG-63): the instances of other elements in the samples of stack/ui-web (tooling/ui-web-embed.cjs). An instance is rebuilt from
// the SAMPLE of its element: no Storybook, no browser, no framework module is in the fixture at all. The command runs in process,
// and the exit codes and usage errors run through the real command line. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs');
const embed = require(SCRIPT);
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { ConfigError, loadConfig } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const { FailError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'));
const markup = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-markup.cjs'));

// ---- the fixture project -------------------------------------------------------------------------------------------------------
// Neutral elements: a button (marks a text and a text-valued attribute), a field (marks a text and a placeholder), a zone (marks a
// text and a slot), a card (whose own sample embeds a button), a badge (a third element that owns a class), a page, a screen and
// a layout (the parents of instances), and three elements built to break: a pair that embed each other and one with a bad mark.
const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state) => `${DIR(name)}/design/samples/${state}.html`;
const PAGE_SAMPLE = SAMPLE('page', 'default');
const SCREEN_DIR = 'src/features/main/screens/home';
const SCREEN_SAMPLE = `${SCREEN_DIR}/design/samples/default.html`;
const LAYOUT_DIR = 'src/app/layouts/main';
const LAYOUT_SAMPLE = `${LAYOUT_DIR}/design/samples/default.html`;

const BUTTON = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-text="label hint@title">Go</button>\n';
const BUTTON_HOVER = '<button data-ds="DS-BUTTON@1" class="btn btn-hover" title="tip" data-ds-text="label hint@title">Go</button>\n';
const FIELD = '<label data-ds="DS-FIELD@1" class="field"><span class="field__name" data-ds-text="name">Name</span><input class="field__input" placeholder="Type" data-ds-text="hint@placeholder"></label>\n';
const ZONE = [
  '<section data-ds="DS-ZONE@1" class="zone">',
  '  <h2 class="zone__title" data-ds-text="title">Zone</h2>',
  '  <div class="zone__body" data-ds-slot="body"><p class="zone__empty">Empty</p></div>',
  '</section>',
  '',
].join('\n');
const CARD = [
  '<article data-ds="DS-CARD@1" class="card">',
  '  <button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">Card go</button>',
  '</article>',
  '',
].join('\n');
const BADGE = '<span data-ds="DS-BADGE@1" class="badge">B</span>\n';
const PAGE = '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n';

function passport(id, dir, lower, states, version = 1) {
  return { level: 'base', id, version, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${lower}.css`] };
}

// `files` replaces or adds files by repo-relative path (a Buffer is written as it is, null removes the file).
function project(files = {}, versions = {}) {
  const root = tmp('ui-web-embed');
  const base = new Map([
    ['btn', ['DS-BUTTON', ['default', 'hover']]], ['field', ['DS-FIELD', ['default']]], ['zone', ['DS-ZONE', ['default']]],
    ['badge', ['DS-BADGE', ['default']]], ['page', ['DS-PAGE', ['default']]],
  ]);
  // The card (whose own sample embeds a button, so it is judged in every run) joins the palette where a file names it.
  if (Object.values(files).some((v) => typeof v === 'string' && v.includes('DS-CARD'))) base.set('card', ['DS-CARD', ['default']]);
  // The three elements built to break join the palette only where a file names them (or '@bad' asks): their own samples are findings.
  const wantsBad = files['@bad'] === true || Object.values(files).some((v) => typeof v === 'string' && /DS-(AAA|BBB|SELF|BROKEN)/.test(v));
  if (wantsBad) for (const [k, v] of [['aaa', ['DS-AAA', ['default']]], ['bbb', ['DS-BBB', ['default']]], ['self', ['DS-SELF', ['default']]], ['broken', ['DS-BROKEN', ['default']]]]) base.set(k, v);
  const samples = {
    [SAMPLE('btn', 'default')]: BUTTON, [SAMPLE('btn', 'hover')]: BUTTON_HOVER, [SAMPLE('field', 'default')]: FIELD, [SAMPLE('zone', 'default')]: ZONE,
    [SAMPLE('card', 'default')]: CARD, [SAMPLE('badge', 'default')]: BADGE, [PAGE_SAMPLE]: PAGE,
    [SAMPLE('aaa', 'default')]: '<div data-ds="DS-AAA@1"><i data-ds="DS-BBB@1" data-ds-state="default"></i></div>\n',
    [SAMPLE('bbb', 'default')]: '<div data-ds="DS-BBB@1"><i data-ds="DS-AAA@1" data-ds-state="default"></i></div>\n',
    [SAMPLE('self', 'default')]: '<div data-ds="DS-SELF@1"><i data-ds="DS-SELF@1" data-ds-state="default"></i></div>\n',
    // two marks of one name: the sample breaks a rule of the marks (UI-WEB-174)
    [SAMPLE('broken', 'default')]: '<p data-ds="DS-BROKEN@1"><b data-ds-text="x">a</b><b data-ds-text="x">b</b></p>\n',
    [SCREEN_SAMPLE]: '<div class="screen__row"><i>x</i></div>\n',
    [LAYOUT_SAMPLE]: '<div class="layout__side"><i>x</i></div>\n',
  };
  for (const [dir, [id, states]] of base) {
    const lower = dir;
    put(root, `${DIR(dir)}/design/${lower}.json`, passport(id, DIR(dir), lower, states, versions[id]));
    put(root, `${DIR(dir)}/design/${lower}.css`, `.${lower} { }\n`);
  }
  put(root, `${SCREEN_DIR}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: [{ name: 'default', sample: SCREEN_SAMPLE }] });
  put(root, `${LAYOUT_DIR}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: LAYOUT_SAMPLE }] });
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries(Object.assign(samples, files))) {
    if (rel === '@bad') continue;
    if (!wantsBad && /\/(aaa|bbb|self|broken)\//.test(rel)) continue;
    if (content === null) fs.rmSync(path.join(root, ...rel.split('/')), { force: true });
    else put(root, rel, content);
  }
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');

// Runs the command in process as the command line does; returns {code, lines, error}.
async function exec(root, args = [], command = 'refresh') {
  try {
    const r = await embed.refresh(embed.parseArgs([command, '--root', root, ...args]));
    return { code: r.code, lines: r.lines, error: null };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [], error: e.message };
    if (e instanceof FailError) return { code: 1, lines: [], error: e.message };
    throw e;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
// The lines about the page sample only: the elements built to break are findings in their own samples in every run.
const sumPage = (r) => `${r.code} ${r.lines.filter((l) => l.includes(PAGE_SAMPLE)).join('|')}`;
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const at = (n) => `${PAGE_SAMPLE}:${n}`;
// Every file under `root` with its modification time and bytes: a run that writes anything, even the same bytes, changes it.
function tree(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) walk(path.join(dir, e.name), p);
      else out.push(`${p}:${fs.statSync(path.join(dir, e.name)).mtimeMs}:${fs.readFileSync(path.join(dir, e.name)).toString('base64')}`);
    }
  };
  walk(root, '');
  return out.sort().join('\n');
}

(async () => {
  // ---- UI-WEB-173, UI-WEB-174, UI-WEB-176, UI-WEB-177, UI-WEB-178, UI-WEB-150, UI-WEB-155: a text override survives a change of the sample ----
  {
    // The instance was written when the sample of the button was `<button class="btn" data-ds-text="label">`; the sample has changed since.
    const stale = '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-text="label">Save</button>';
    const root = project({ [PAGE_SAMPLE]: page(stale) });
    const r = await exec(root);
    eq('UI-WEB-150 UI-WEB-177 the instance is the root of the current sample with the overridden label kept, the marks of the sample gone and the records of the instance last (UI-WEB-178)',
      page('<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">Save</button>'), read(root, PAGE_SAMPLE));
    eq('UI-WEB-155 a run with no finding exits 0 and counts the instance as refreshed', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(r));
    const was = read(root, PAGE_SAMPLE);
    const again = await exec(root);
    eq('UI-WEB-155 a second run rewrites nothing: the file is the same bytes and R is 0', `0 ui-web-embed: OK (0 refreshed, 1 unchanged)`, sum(again));
    eq('UI-WEB-155 a second run leaves the file as it was', was, read(root, PAGE_SAMPLE));

    // the same instance with no override takes the default of the sample, and the mark of the sample is gone with the white space before it
    const plain = project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="hover">x</button>') });
    await exec(plain);
    eq('UI-WEB-176 UI-WEB-177 an entry that is not listed takes the default of the sample of the element, and its mark is removed', page('<button data-ds="DS-BUTTON@1" class="btn btn-hover" title="tip" data-ds-state="hover">Go</button>'), read(plain, PAGE_SAMPLE));

    // the state decides which sample: a state the instance names is the sample of that state
    eq('UI-WEB-173 the instance is of the sample for the state it names (hover, not default)', true, read(plain, PAGE_SAMPLE).includes('btn-hover'));

    // text-valued attribute marked on the same element: both entries
    const both = project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="default" data-ds-text="label hint@title" title="Hint!">Both</button>') });
    await exec(both);
    eq('UI-WEB-174 an attribute entry replaces the attribute as written in the instance, beside a text entry on the same root', page('<button data-ds="DS-BUTTON@1" class="btn" title="Hint!" data-ds-state="default" data-ds-text="label hint@title">Both</button>'), read(both, PAGE_SAMPLE));

    // written verbatim, never decoded
    const verbatim = project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="default" data-ds-text="label">Caf&eacute; &amp; &lt;b&gt; é</button>') });
    await exec(verbatim);
    eq('UI-WEB-176 UI-WEB-177 a text is written as written, never decoded', true, read(verbatim, PAGE_SAMPLE).includes('data-ds-text="label">Caf&eacute; &amp; &lt;b&gt; é</button>'));
  }

  // ---- UI-WEB-174, UI-WEB-176: a text-valued attribute override (placeholder) on a nested element --------------------------------------------
  {
    const stale = '<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-text="name">Email</span><input class="field__input" placeholder="you@host" data-ds-text="hint@placeholder"></label>';
    const root = project({ [PAGE_SAMPLE]: page(stale), [SAMPLE('field', 'default')]: FIELD.replace('class="field__input"', 'class="field__input" type="email"') });
    await exec(root);
    eq('UI-WEB-174 UI-WEB-176 the placeholder and the text override survive a change of the sample markup of the field (the new attribute is there)',
      page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-text="name">Email</span><input class="field__input" type="email" placeholder="you@host" data-ds-text="hint@placeholder"></label>'), read(root, PAGE_SAMPLE));
    const plain = project({ [PAGE_SAMPLE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"></label>') });
    await exec(plain);
    eq('UI-WEB-177 an instance with no override is the sample with both defaults and no mark', page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name">Name</span><input class="field__input" placeholder="Type"></label>'), read(plain, PAGE_SAMPLE));
    const empty = project({ [PAGE_SAMPLE]: page('<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"><span class="field__name" data-ds-text="name"></span><input class="field__input" placeholder="" data-ds-text="hint@placeholder"></label>') });
    await exec(empty);
    eq('UI-WEB-176 an override with an empty value is an override: the empty text and the empty attribute stay', true, read(empty, PAGE_SAMPLE).includes('<span class="field__name" data-ds-text="name"></span>') && read(empty, PAGE_SAMPLE).includes('placeholder="" data-ds-text="hint@placeholder"'));
  }

  // ---- UI-WEB-175, UI-WEB-176, UI-WEB-180, UI-WEB-155: a container with a slot holding a nested instance, refreshed at both levels -------------------------------
  {
    // The zone as it stands in a page: the lines of the sample of the zone, the first one indented by the page.
    const zone = (inner, root = 'class="zone"') => `<section data-ds="DS-ZONE@1" ${root} data-ds-state="default">\n  <h2 class="zone__title" data-ds-text="title">Actions</h2>\n  <div class="zone__body" data-ds-slot="body">${inner}</div>\n</section>`;
    const staleButton = '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-text="label">Save</button>';
    const freshButton = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">Save</button>';
    const files = { [SAMPLE('zone', 'default')]: ZONE.replace('class="zone"', 'class="zone" role="region"'), [PAGE_SAMPLE]: page(zone(staleButton)) };
    const root = project(files);
    const check1 = await exec(root, [], 'check');
    eq('UI-WEB-161 both levels drift: the container (line 3) and the instance inside its fill (line 5), each on its own', `1 EMBED-DRIFT ${at(3)} DS-ZONE default|EMBED-DRIFT ${at(5)} DS-BUTTON default`, sum(check1));
    const r = await exec(root);
    eq('UI-WEB-175 UI-WEB-180 the fill is kept, the instance inside it is refreshed, and the container is refreshed around it: both levels in one run',
      page(zone(freshButton, 'class="zone" role="region"')), read(root, PAGE_SAMPLE));
    eq('UI-WEB-155 both instances count as refreshed', '0 ui-web-embed: OK (2 refreshed, 0 unchanged)', sum(r));
    eq('UI-WEB-161 after the refresh the check is clean at both levels', '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(root, [], 'check')));
    check('UI-WEB-175 the record of a filled slot stays and the content between its tags is the fill', read(root, PAGE_SAMPLE).includes('<div class="zone__body" data-ds-slot="body"><button'));

    // the container is current and only the instance inside its fill is stale: one rewrite, the container's bytes stay
    const onlyInner = project({ [PAGE_SAMPLE]: page(zone(staleButton)) });
    eq('UI-WEB-155 a current container with a stale instance in its fill: one instance refreshed, one unchanged', '0 ui-web-embed: OK (1 refreshed, 1 unchanged)', sum(await exec(onlyInner)));
    eq('UI-WEB-161 and the check names only the instance in the fill', `1 EMBED-DRIFT ${at(5)} DS-BUTTON default`, sum(await exec(project({ [PAGE_SAMPLE]: page(zone(staleButton)) }), [], 'check')));

    // an unfilled slot is the default content, the mark of the slot gone
    const unfilled = project({ [PAGE_SAMPLE]: page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"></section>') });
    await exec(unfilled);
    eq('UI-WEB-175 UI-WEB-177 a slot that is not filled keeps the default content of the sample, with no slot mark and no text mark',
      `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n  <h2 class="zone__title">Zone</h2>\n  <div class="zone__body"><p class="zone__empty">Empty</p></div>\n</section>\n</main>\n`, read(unfilled, PAGE_SAMPLE));

    // an empty fill is a fill
    const emptyFill = project({ [PAGE_SAMPLE]: page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body" data-ds-slot="body"></div></section>') });
    await exec(emptyFill);
    eq('UI-WEB-176 an empty fill is a fill: the default content is not taken', true, read(emptyFill, PAGE_SAMPLE).includes('<div class="zone__body" data-ds-slot="body"></div>') && !read(emptyFill, PAGE_SAMPLE).includes('zone__empty'));

    // the root of a sample may be the slot
    const rootSlot = project({
      [SAMPLE('zone', 'default')]: '<div data-ds="DS-ZONE@1" class="zone" data-ds-slot="body">default</div>\n',
      [PAGE_SAMPLE]: page('<div data-ds="DS-ZONE@1" class="zone" data-ds-state="default" data-ds-slot="body">mine</div>'),
    });
    await exec(rootSlot);
    eq('UI-WEB-175 UI-WEB-178 a root that is the slot: the fill is its content and its record is the last mark of the start tag', page('<div data-ds="DS-ZONE@1" class="zone" data-ds-state="default" data-ds-slot="body">mine</div>'), read(rootSlot, PAGE_SAMPLE));
    const rootSlotDefault = project({
      [SAMPLE('zone', 'default')]: '<div data-ds="DS-ZONE@1" class="zone" data-ds-slot="body">default</div>\n',
      [PAGE_SAMPLE]: page('<div data-ds="DS-ZONE@1" class="zone" data-ds-state="default">x</div>'),
    });
    await exec(rootSlotDefault);
    eq('UI-WEB-175 a root slot that is not filled is the default content, with no record', page('<div data-ds="DS-ZONE@1" class="zone" data-ds-state="default">default</div>'), read(rootSlotDefault, PAGE_SAMPLE));
    // a root that carries a text entry of its own
    const rootText = project({
      [SAMPLE('btn', 'default')]: '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-text="label hint@title">Go</button>\n',
      [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-text="hint@title label" title="T">L</button>'),
    });
    await exec(rootText);
    eq('UI-WEB-178 the overridden entries of the root itself are recorded in the order of the sample\'s mark', page('<button data-ds="DS-BUTTON@1" class="btn" title="T" data-ds-state="default" data-ds-text="label hint@title">L</button>'), read(rootText, PAGE_SAMPLE));
  }

  // ---- UI-WEB-180, UI-WEB-152: instances through the sample of another element, two levels --------------------------------------------------------
  {
    const root = project({ [PAGE_SAMPLE]: page('<article data-ds="DS-CARD@1" class="card" data-ds-state="default"></article>') });
    await exec(root);
    eq('UI-WEB-180 the sample of the card holds an instance of the button: it is expanded from the sample of the button, its override kept',
      `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  <article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">Card go</button>\n</article>\n</main>\n`, read(root, PAGE_SAMPLE));
    // a change of the sample of the button reaches the page through the card
    const next = project({ [PAGE_SAMPLE]: read(root, PAGE_SAMPLE), [SAMPLE('btn', 'default')]: BUTTON.replace('title="tip"', 'title="tip" role="button"') });
    eq('UI-WEB-161 UI-WEB-170 the card instance in the page is drift when the sample of the button, two levels down, changes', `1 EMBED-DRIFT ${SAMPLE('card', 'default')}:2 DS-BUTTON default|EMBED-DRIFT ${at(3)} DS-CARD default`, sum(await exec(next, [], 'check')));
    await exec(next);
    check('UI-WEB-177 and refresh writes the new markup of the button into the page', read(next, PAGE_SAMPLE).includes('title="tip" role="button" data-ds-state="default" data-ds-text="label">Card go'));
    // the own sample of the card is itself judged: its instance of the button is rewritten there
    const own = project({ [SAMPLE('card', 'default')]: CARD.replace(' title="tip"', '') });
    const r = await exec(own);
    eq('UI-WEB-150 UI-WEB-152 the instance in the own sample of the card is rewritten, the root of the card as it was', true, r.code === 0 && read(own, SAMPLE('card', 'default')).includes('<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">Card go</button>') && read(own, SAMPLE('card', 'default')).startsWith('<article data-ds="DS-CARD@1" class="card">\n'));
    eq('UI-WEB-155 the samples that carry no instance are not written', BUTTON, read(own, SAMPLE('btn', 'default')));
    // the own element of the sample is never an instance, a second element tagged with its ID is
    const second = project({ [SAMPLE('btn', 'hover')]: `${BUTTON_HOVER}<button data-ds="DS-BUTTON@1" data-ds-state="default">x</button>\n` });
    eq('UI-WEB-152 UI-WEB-180 a second element tagged with the ID of the entity the sample shows is an instance of it, and an instance of X in the sample of X is a cycle', `1 EMBED-CYCLE ${SAMPLE('btn', 'hover')}:2 DS-BUTTON default`, sum(await exec(second)));
    eq('UI-WEB-152 the first element tagged with the ID is the own element, so the sample of the button alone is no finding', '0 ui-web-embed: OK (0 refreshed, 0 unchanged)', sum(await exec(project())));
  }

  // ---- UI-WEB-179, UI-WEB-186, UI-WEB-187, UI-WEB-176: parent classes -------------------------------------------------------------------------------
  {
    const cls = (classes, extra = '') => `<button data-ds="DS-BUTTON@1" class="btn ${classes}" title="tip" data-ds-state="default" data-ds-class="${classes}"${extra}>Go</button>`;
    const staleOwned = '<button data-ds="DS-BUTTON@1" class="btn page__row" data-ds-state="default" data-ds-class="page__row">Go</button>';
    const root = project({ [PAGE_SAMPLE]: page(staleOwned) });
    await exec(root);
    eq('UI-WEB-179 UI-WEB-178 a class the parent owns and the element does not is kept: the class value is the sample\'s, then the parent class, and the list is recorded', page(cls('page__row')), read(root, PAGE_SAMPLE));
    eq('UI-WEB-179 a second run changes nothing', '0 ui-web-embed: OK (0 refreshed, 1 unchanged)', sum(await exec(root)));
    const two = project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-class="page__row page__row2"></button>').replace('<div class="page__row">row</div>', '<div class="page__row"><i class="page__row2"></i></div>') });
    await exec(two);
    eq('UI-WEB-178 the parent classes follow the class value of the sample, one space each', true, read(two, PAGE_SAMPLE).includes('class="btn page__row page__row2" title="tip" data-ds-state="default" data-ds-class="page__row page__row2"'));
    // the root of the sample has no class attribute: it is added after the last attribute
    const noClass = project({
      [SAMPLE('badge', 'default')]: '<span data-ds="DS-BADGE@1" id="b">B</span>\n',
      [PAGE_SAMPLE]: page('<span data-ds="DS-BADGE@1" data-ds-state="default" data-ds-class="page__row">B</span>'),
    });
    await exec(noClass);
    eq('UI-WEB-178 a root with no class attribute gets one after the last attribute', page('<span data-ds="DS-BADGE@1" id="b" class="page__row" data-ds-state="default" data-ds-class="page__row">B</span>'), read(noClass, PAGE_SAMPLE));
    const bare = project({
      [SAMPLE('badge', 'default')]: '<span data-ds="DS-BADGE@1">B</span>\n',
      [PAGE_SAMPLE]: page('<span data-ds="DS-BADGE@1" data-ds-state="default" data-ds-class="page__row">B</span>'),
    });
    await exec(bare);
    eq('UI-WEB-178 a root with only data-ds gets the class after it', page('<span data-ds="DS-BADGE@1" class="page__row" data-ds-state="default" data-ds-class="page__row">B</span>'), read(bare, PAGE_SAMPLE));

    // findings
    const foreign = async (label, listed, expected, files = {}) => {
      const p = project(Object.assign({ [PAGE_SAMPLE]: page(`<button data-ds="DS-BUTTON@1" class="btn ${listed}" data-ds-state="default" data-ds-class="${listed}">Go</button>`) }, files));
      const before = read(p, PAGE_SAMPLE);
      const r = await exec(p);
      eq(`${label}: finding, exit 1`, `1 ${expected}`, sum(r));
      eq(`${label}: the instance is untouched`, before, read(p, PAGE_SAMPLE));
    };
    await foreign('UI-WEB-179 UI-WEB-187 a class owned by the element itself is EMBED-FOREIGN-CLASS', 'btn', `EMBED-FOREIGN-CLASS ${at(3)} DS-BUTTON default btn`);
    await foreign('UI-WEB-179 UI-WEB-187 a class owned by a third element is EMBED-FOREIGN-CLASS', 'badge', `EMBED-FOREIGN-CLASS ${at(3)} DS-BUTTON default badge`);
    await foreign('UI-WEB-179 UI-WEB-187 a class that nothing owns is EMBED-FOREIGN-CLASS', 'ghost', `EMBED-FOREIGN-CLASS ${at(3)} DS-BUTTON default ghost`);
    // a class owned by the parent AND by the element is owned by the element, so it is never a parent class (UI-WEB-186)
    const both = project({ [PAGE_SAMPLE]: '<main data-ds="DS-PAGE@1" class="page"><div class="page__row btn">row</div>\n<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-class="btn">Go</button></main>\n' });
    eq('UI-WEB-186 UI-WEB-179 a class that the parent and the element both own is owned by the element: EMBED-FOREIGN-CLASS', `1 EMBED-FOREIGN-CLASS ${at(2)} DS-BUTTON default btn`, sum(await exec(both)));
    // the class on the root that nothing accounts for
    const stray = project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" class="btn extra" data-ds-state="default">Go</button>') });
    const strayBefore = read(stray, PAGE_SAMPLE);
    eq('UI-WEB-179 UI-WEB-187 a class on the root that the sample lacks and data-ds-class omits is EMBED-STRAY-CLASS', `1 EMBED-STRAY-CLASS ${at(3)} DS-BUTTON default extra`, sum(await exec(stray)));
    eq('UI-WEB-187 it is never dropped by a rewrite: the file is as it was', strayBefore, read(stray, PAGE_SAMPLE));
    eq('UI-WEB-187 the check reports it the same', `1 EMBED-STRAY-CLASS ${at(3)} DS-BUTTON default extra`, sum(await exec(stray, [], 'check')));
    // the parent of an instance in a fill is the element of the enclosing instance
    const inFill = (listed) => project({ [PAGE_SAMPLE]: page(`<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body" data-ds-slot="body"><button data-ds="DS-BUTTON@1" class="btn ${listed}" title="tip" data-ds-state="default" data-ds-class="${listed}">Go</button></div></section>`) });
    eq('UI-WEB-179 the parent of an instance inside a slot fill is the element of the enclosing instance: a class of the zone is allowed there', true, (await exec(inFill('zone__body'))).code === 0);
    eq('UI-WEB-179 UI-WEB-186 and a class of the page is not, the page being the grandparent', `1 EMBED-FOREIGN-CLASS ${at(3)} DS-BUTTON default page__row`, sum(await exec(inFill('page__row'))));
    // a screen and a layout own the classes on their own nodes outside every instance
    const parentOf = async (rel, dir, listed, own) => {
      const p = project({ [rel]: `<div class="${own}"><i>x</i></div>\n<button data-ds="DS-BUTTON@1" class="btn ${listed}" title="tip" data-ds-state="default" data-ds-class="${listed}">Go</button>\n` });
      return exec(p);
    };
    eq('UI-WEB-186 UI-WEB-179 the parent of an instance in a screen is the screen, which owns the classes on its own nodes outside every instance', 0, (await parentOf(SCREEN_SAMPLE, SCREEN_DIR, 'screen__row', 'screen__row')).code);
    eq('UI-WEB-186 UI-WEB-179 the same for a layout', 0, (await parentOf(LAYOUT_SAMPLE, LAYOUT_DIR, 'layout__side', 'layout__side')).code);
    eq('UI-WEB-186 a class that the screen does not carry on a node of its own is EMBED-FOREIGN-CLASS', `1 EMBED-FOREIGN-CLASS ${SCREEN_SAMPLE}:2 DS-BUTTON default other`, sum(await parentOf(SCREEN_SAMPLE, SCREEN_DIR, 'other', 'screen__row')));
    const underInstance = project({ [SCREEN_SAMPLE]: '<div><button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default"><i class="inner">x</i></button></div>\n<button data-ds="DS-BUTTON@1" class="btn inner" title="tip" data-ds-state="default" data-ds-class="inner">Go</button>\n' });
    eq('UI-WEB-186 a class on a node that has an instance as an ancestor belongs to the instance, not to the screen', `1 EMBED-FOREIGN-CLASS ${SCREEN_SAMPLE}:2 DS-BUTTON default inner`, sum(await exec(underInstance)));
    eq('UI-WEB-186 it adds no finding to the class-ownership check: that check of the layer does not read the instance rule', true, !fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs'), 'utf8').includes('EMBED-'));
  }

  // ---- UI-WEB-181, UI-WEB-182, UI-WEB-153: the findings leave the instance untouched, the other instances are still rewritten ------------------------
  {
    const stale = '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">Go</button>';
    const fresh = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default">Go</button>';
    const cases = [
      ['UI-WEB-181 an unknown element is EMBED-UNKNOWN-ELEMENT', '<i data-ds="DS-GHOST@1" data-ds-state="default">x</i>', `EMBED-UNKNOWN-ELEMENT ${at(4)} DS-GHOST default`],
      ['UI-WEB-181 an unknown state is EMBED-UNKNOWN-STATE', '<button data-ds="DS-BUTTON@1" data-ds-state="nope" class="btn">x</button>', `EMBED-UNKNOWN-STATE ${at(4)} DS-BUTTON nope`],
      ['UI-WEB-181 an override of an entry the sample does not mark is EMBED-NO-TARGET', '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-text="nothing">x</button>', `EMBED-NO-TARGET ${at(4)} DS-BUTTON default nothing`],
      ['UI-WEB-181 an entry whose place in the instance holds no attribute is EMBED-NO-TARGET', '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-text="hint@title">x</button>', `EMBED-NO-TARGET ${at(4)} DS-BUTTON default hint@title`],
      ['UI-WEB-181 an entry whose place holds markup and no text is EMBED-NO-TARGET', '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-text="label"><b>x</b></button>', `EMBED-NO-TARGET ${at(4)} DS-BUTTON default label`],
      ['UI-WEB-189 UI-WEB-181 an entry listed on two elements is EMBED-NO-TARGET, never a guess', '<article data-ds="DS-CARD@1" class="card" data-ds-state="default"></article>'.replace('></article>', ' data-ds-text="label"><i data-ds-text="label">a</i></article>'), `EMBED-NO-TARGET ${at(4)} DS-CARD default label`],
      ['UI-WEB-181 a fill of a slot the sample does not mark is EMBED-NO-SLOT', '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div data-ds-slot="footer">f</div></section>', `EMBED-NO-SLOT ${at(4)} DS-ZONE default footer`],
      ['UI-WEB-189 UI-WEB-181 a slot filled twice is EMBED-NO-SLOT, never a guess', '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div data-ds-slot="body">a</div><div data-ds-slot="body">b</div></section>', `EMBED-NO-SLOT ${at(4)} DS-ZONE default body`],
      ['UI-WEB-188 UI-WEB-180 UI-WEB-182 an instance whose element embeds it back is EMBED-CYCLE, reported at the instance being judged', '<div data-ds="DS-AAA@1" data-ds-state="default"></div>', `EMBED-CYCLE ${at(4)} DS-AAA default`],
      ['UI-WEB-180 UI-WEB-182 an element that embeds itself is EMBED-CYCLE', '<div data-ds="DS-SELF@1" data-ds-state="default"></div>', `EMBED-CYCLE ${at(4)} DS-SELF default`],
      ['UI-WEB-182 a sample that breaks the rules of the marks is EMBED-SOURCE-UNPARSABLE, naming the sample', '<p data-ds="DS-BROKEN@1" data-ds-state="default"></p>', `EMBED-SOURCE-UNPARSABLE ${at(4)} DS-BROKEN default ${SAMPLE('broken', 'default')} mark rule broken: entry \"x\" occurs twice`],
      ['UI-WEB-152 an instance with no state is EMBED-NO-STATE in refresh', '<button data-ds="DS-BUTTON@1" class="btn">x</button>', `EMBED-NO-STATE ${at(4)} DS-BUTTON`],
      ['UI-WEB-152 an empty state is no state', '<button data-ds="DS-BUTTON@1" data-ds-state="  " class="btn">x</button>', `EMBED-NO-STATE ${at(4)} DS-BUTTON`],
    ];
    for (const [label, bad, expected] of cases) {
      const root = project({ [PAGE_SAMPLE]: page(stale, bad, stale) });
      const r = await exec(root);
      eq(`${label}: the finding names file, line, element and reason, exit 1`, `1 ${expected}`, sumPage(r));
      const text = read(root, PAGE_SAMPLE);
      eq(`${label}: the instance with the finding is untouched with everything inside it`, true, text.includes(`  ${bad}\n`));
      eq('UI-WEB-153 and the other instances of the file are still rewritten', 2, text.split(fresh).length - 1);
    }
    // the first of these: the line numbers of the helper above are those of the page (the row is line 2, the first button 3, the bad one 4)
    // inside the instance that is left alone nothing is judged: a bad instance in the fill of a bad instance is not reported
    const hidden = project({ [PAGE_SAMPLE]: page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div data-ds-slot="nope"><i data-ds="DS-GHOST@1" data-ds-state="x">g</i></div></section>') });
    eq('UI-WEB-153 the instances in the fills of an instance with a finding are not judged either', `1 EMBED-NO-SLOT ${at(3)} DS-ZONE default nope`, sum(await exec(hidden)));
    // a finding in a fill: reported where it lies, the container is still rewritten around it
    const inner = project({ [PAGE_SAMPLE]: page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body" data-ds-slot="body"><i data-ds="DS-GHOST@1" data-ds-state="x">g</i></div></section>') });
    eq('UI-WEB-181 a finding of an instance in a fill is reported at its own line', `1 EMBED-UNKNOWN-ELEMENT ${at(3)} DS-GHOST x`, sum(await exec(inner)));
    check('UI-WEB-153 and the container around it is rewritten, the instance in the fill as written', read(inner, PAGE_SAMPLE).includes('<h2 class="zone__title">Zone</h2>') && read(inner, PAGE_SAMPLE).includes('<i data-ds="DS-GHOST@1" data-ds-state="x">g</i>'));
    // a failing nested instance in the sample of an element makes that sample unusable
    const nestedBroken = project({ [SAMPLE('card', 'default')]: CARD.replace('data-ds-state="default"', 'data-ds-state="nope"'), [PAGE_SAMPLE]: page('<article data-ds="DS-CARD@1" class="card" data-ds-state="default"></article>') });
    eq('UI-WEB-188 UI-WEB-182 an instance that cannot be expanded inside the sample of an element makes the sample a source that cannot be used', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${SAMPLE('card', 'default')} an instance in the sample is EMBED-UNKNOWN-STATE|EMBED-UNKNOWN-STATE ${SAMPLE('card', 'default')}:2 DS-BUTTON nope`, sum(await exec(nestedBroken)));
    // a source whose root is missing, whose sample file is missing
    const noRoot = project({ [SAMPLE('btn', 'default')]: '<button class="btn">no tag</button>\n', [PAGE_SAMPLE]: page(stale) });
    eq('UI-WEB-182 a sample with no element tagged with the ID is EMBED-SOURCE-UNPARSABLE', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON default ${SAMPLE('btn', 'default')} sample unparsable: no element of the file carries data-ds DS-BUTTON`, sum(await exec(noRoot)));
    // UI-WEB-263, UI-WEB-264: the reason of the finding says which cause it is, in refresh and in check alike
    {
      const BTN_FILE = SAMPLE('btn', 'default');
      const line = (reason, sample = BTN_FILE) => `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON default ${sample} ${reason}`;
      // The palette refuses a pointer to a file that does not exist (MALFORMED), so a sample is missing for the reader only when it vanishes after
      // the palette was read: the read of that one file fails with ENOENT here, as it does for a file deleted in between.
      const vanish = async (root, fn) => {
        const real = fs.readFileSync;
        const abs = path.join(root, ...BTN_FILE.split('/'));
        fs.readFileSync = function (p, ...a) { if (typeof p === 'string' && path.resolve(p) === path.resolve(abs)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return real.call(this, p, ...a); };
        try { return await fn(); } finally { fs.readFileSync = real; }
      };
      const missing = project({ [PAGE_SAMPLE]: page(stale) });
      eq('UI-WEB-264 UI-WEB-263 a sample file that does not exist begins its reason with sample missing', line(`sample missing: ${BTN_FILE} does not exist`), sumPage(await vanish(missing, () => exec(missing))));
      eq('UI-WEB-263 check prints the same text as refresh', line(`sample missing: ${BTN_FILE} does not exist`), sumPage(await vanish(missing, () => exec(missing, [], 'check'))));
      const noEnd = project({ [BTN_FILE]: '<button data-ds="DS-BUTTON@1" class="btn">Go\n', [PAGE_SAMPLE]: page(stale) });
      eq('UI-WEB-264 a sample whose root has no end tag is sample unparsable and names the root', line('sample unparsable: the root element of DS-BUTTON has no end tag'), sumPage(await exec(noEnd)));
      // the expansion of the sample is parsed again; a text that cannot be parsed is the reason the markup parser gives
      const markupLib = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-markup.cjs'));
      let parseMessage = '';
      try { markupLib.elements('<p '); } catch (e) { parseMessage = e.message; }
      const realApply = markupLib.applyEdits;
      markupLib.applyEdits = function (text, ...rest) { return typeof text === 'string' && text.startsWith('<button data-ds="DS-BUTTON@1"') ? '<p ' : realApply.call(this, text, ...rest); };
      let broken;
      try { broken = sumPage(await exec(project({ [PAGE_SAMPLE]: page(stale) }))); } finally { markupLib.applyEdits = realApply; }
      check('UI-WEB-264 a text that cannot be parsed after the expansion is sample unparsable with the parser message', parseMessage !== '', parseMessage);
      eq('UI-WEB-263 the reason carries the message of the markup parser', line(`sample unparsable: the expansion of the sample cannot be parsed: ${parseMessage}`), broken);
      // a directory put in place of the sample after the palette was read is no crash: it is a sample that is missing
      const vanishDir = async (root, fn) => {
        const real = fs.readFileSync;
        const abs = path.resolve(path.join(root, ...BTN_FILE.split('/')));
        fs.readFileSync = function (p, ...a) { if (typeof p === 'string' && path.resolve(p) === abs) throw Object.assign(new Error('EISDIR'), { code: 'EISDIR' }); return real.call(this, p, ...a); };
        try { return await fn(); } finally { fs.readFileSync = real; }
      };
      const swapped = project({ [PAGE_SAMPLE]: page(stale) });
      eq('UI-WEB-264 UI-WEB-263 a directory in place of the sample after the palette was read is sample missing, never a crash', line(`sample missing: ${BTN_FILE} does not exist`), sumPage(await vanishDir(swapped, () => exec(swapped))));
      eq('UI-WEB-263 and check prints the same', line(`sample missing: ${BTN_FILE} does not exist`), sumPage(await vanishDir(swapped, () => exec(swapped, [], 'check'))));
      // the root of the expanded sample has no end tag (a guard: the expansion keeps the root closed)
      const realApply2 = markupLib.applyEdits;
      for (const [label, text] of [['no end tag', '<button data-ds="DS-BUTTON@1" class="btn">Go'], ['no element at all', '']]) {
        markupLib.applyEdits = function (t, ...rest) { return typeof t === 'string' && t.startsWith('<button data-ds="DS-BUTTON@1"') ? text : realApply2.call(this, t, ...rest); };
        let got;
        try { got = sumPage(await exec(project({ [PAGE_SAMPLE]: page(stale) }))); } finally { markupLib.applyEdits = realApply2; }
        eq(`UI-WEB-264 an expansion with ${label} is sample unparsable, naming the root`, line('sample unparsable: the root of the expanded sample has no end tag'), got);
      }
      const binary = project({ [BTN_FILE]: Buffer.from([0x3c, 0x70, 0xff, 0xfe, 0x3e]), [PAGE_SAMPLE]: page(stale) });
      eq('UI-WEB-264 a sample that is not valid UTF-8 begins its reason with sample unparsable', line(`sample unparsable: the file ${BTN_FILE} is not valid UTF-8 markup`), sumPage(await exec(binary)));
      const open = project({ [BTN_FILE]: '<button data-ds="DS-BUTTON@1" class="btn"\n', [PAGE_SAMPLE]: page(stale) });
      const o = { lines: (await exec(open)).lines.filter((l) => l.startsWith('EMBED-SOURCE')) };
      check('UI-WEB-264 a sample whose markup cannot be parsed begins its reason with sample unparsable', o.lines.length === 1 && o.lines[0].startsWith(`EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BUTTON default ${BTN_FILE} sample unparsable: `), o.lines.join('|'));
      // UI-WEB-188: a failure inside a nested sample is reported at the instance, with the sample of the element that embeds it and the reason of the nested one
      const nested = project({ [PAGE_SAMPLE]: page('<article data-ds="DS-CARD@1" class="card" data-ds-state="default"></article>') });
      eq('UI-WEB-188 UI-WEB-263 a nested sample that is missing: the sample is that of the element that embeds it, the reason is the nested one', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${SAMPLE('card', 'default')} sample missing: ${BTN_FILE} does not exist`, sumPage(await vanish(nested, () => exec(nested))));
      eq('UI-WEB-188 UI-WEB-263 and check prints the same', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${SAMPLE('card', 'default')} sample missing: ${BTN_FILE} does not exist`, sumPage(await vanish(nested, () => exec(nested, [], 'check'))));
      // a reason never holds a line break and is never empty, whatever text a cause is built from
      eq('UI-WEB-263 a line break in the text of a cause is a space', 'a b c d', embed.oneLine('a\nb\r\nc\u2028d'));
      eq('UI-WEB-263 an empty text of a cause is still a text', 'unusable sample', embed.oneLine(' \n '));
      // every reason is one non-empty line
      for (const p of [missing, binary, open, nested]) {
        const l = (await vanish(p, () => exec(p))).lines.find((x) => x.startsWith('EMBED-SOURCE-UNPARSABLE ')) || '';
        check('UI-WEB-263 the reason is one non-empty text on the line of the finding', l.split(' ').length > 5 && !/[\r\n]/.test(l), l);
      }
    }
    for (const [label, sample, why] of [
      ['a text entry on an element with a child', '<p data-ds="DS-BROKEN@1"><b data-ds-text="x"><i>a</i></b></p>\n', 'entry "x" is not on an element that holds text only'],
      ['an entry that is not a name', '<p data-ds="DS-BROKEN@1"><b data-ds-text="X_1">a</b></p>\n', 'entry "X_1" is not <name> or <name>@<attr>'],
      ['an attribute that is no text-valued attribute', '<p data-ds="DS-BROKEN@1"><a href="#" data-ds-text="x@href">a</a></p>\n', 'entry "x@href" is not <name> or <name>@<attr>'],
      ['a slot with an invalid name', '<p data-ds="DS-BROKEN@1"><b data-ds-slot="Bad Name">a</b></p>\n', 'slot "Bad Name" is not a unique name on an element with an end tag'],
      ['two slots of one name', '<p data-ds="DS-BROKEN@1"><b data-ds-slot="a">a</b><b data-ds-slot="a">b</b></p>\n', 'slot "a" is not a unique name on an element with an end tag'],
      ['a slot on a void element', '<p data-ds="DS-BROKEN@1"><br data-ds-slot="a"></p>\n', 'slot "a" is not a unique name on an element with an end tag'],
      ['a text entry on an element that is a slot too', '<p data-ds="DS-BROKEN@1"><b data-ds-text="t" data-ds-slot="a">a</b></p>\n', 'entry "t" is not on an element that holds text only'],
    ]) {
      const p = project({ [SAMPLE('broken', 'default')]: sample, [PAGE_SAMPLE]: page('<p data-ds="DS-BROKEN@1" data-ds-state="default"></p>') });
      eq(`UI-WEB-174 UI-WEB-175 UI-WEB-182 ${label} breaks the rules of the marks: EMBED-SOURCE-UNPARSABLE`, `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BROKEN default ${SAMPLE('broken', 'default')} mark rule broken: ${why}`, sumPage(await exec(p)));
    }
    // a mark that belongs to an instance inside the sample stays that instance's override when the card marks the same name on its own markup (UI-WEB-338)
    const inherited = project({
      [SAMPLE('card', 'default')]: '<article data-ds="DS-CARD@1" class="card"><button data-ds="DS-BUTTON@1" data-ds-state="default" class="btn" data-ds-text="label">Go</button><b data-ds-text="label">a</b></article>\n',
      [PAGE_SAMPLE]: page('<article data-ds="DS-CARD@1" class="card" data-ds-state="default"></article>'),
    });
    eq('UI-WEB-174 UI-WEB-338 a mark inside an instance in the sample belongs to that instance: the same entry on the card itself is no duplicate', 0, (await exec(inherited)).code);
    // the content of a filled slot replaces its default content: a place inside the default content is gone
    const inDefault = (zoneSample, instance) => project({ [SAMPLE('zone', 'default')]: zoneSample, [PAGE_SAMPLE]: page(instance) });
    const zoneWithText = '<section data-ds="DS-ZONE@1" class="zone"><div class="zone__body" data-ds-slot="body"><p data-ds-text="empty">Empty</p></div></section>\n';
    eq('UI-WEB-175 UI-WEB-181 an override whose place is inside the default content of a slot the instance fills is EMBED-NO-TARGET',
      `1 EMBED-NO-TARGET ${at(3)} DS-ZONE default empty`, sum(await exec(inDefault(zoneWithText, '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><i data-ds-text="empty">x</i><div class="zone__body" data-ds-slot="body">b</div></section>'))));
    eq('UI-WEB-175 the same override with the slot not filled is applied in the default content', 0, (await exec(inDefault(zoneWithText, '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><p data-ds-text="empty">x</p></section>'))).code);
    const zoneNested = '<section data-ds="DS-ZONE@1" class="zone"><div data-ds-slot="outer"><div data-ds-slot="inner">i</div></div></section>\n';
    eq('UI-WEB-175 UI-WEB-181 a slot inside the default content of a slot the instance fills is EMBED-NO-SLOT', `1 EMBED-NO-SLOT ${at(3)} DS-ZONE default inner`,
      sum(await exec(inDefault(zoneNested, '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div data-ds-slot="outer">o</div><div data-ds-slot="inner">n</div></section>'))));
    eq('UI-WEB-175 each of the two slots can be filled alone', 0, (await exec(inDefault(zoneNested, '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div data-ds-slot="inner">n</div></section>'))).code);

    // a slot fill is opaque (UI-WEB-190): marks inside it belong to the instances nested in it, never to the instance that is filled
    const opaque = project({ [PAGE_SAMPLE]: page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body" data-ds-slot="body"><p data-ds-text="nothing">a</p><p data-ds-slot="footer">b</p><button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">L</button></div></section>') });
    const opaqueBefore = read(opaque, PAGE_SAMPLE);
    eq('UI-WEB-190 a data-ds-text or data-ds-slot inside a fill is no override and no fill of the instance that holds it: no finding for the unmarked entry or slot', 0, (await exec(opaque)).code);
    check('UI-WEB-190 the fill is kept as written, the marks inside it included, and the nested instance keeps its own override', read(opaque, PAGE_SAMPLE).includes('<p data-ds-text="nothing">a</p><p data-ds-slot="footer">b</p>') && read(opaque, PAGE_SAMPLE).includes('data-ds-text="label">L</button>') && opaqueBefore !== read(opaque, PAGE_SAMPLE));

    // the file being rewritten
    const unparsable = [
      ['a file that is not valid UTF-8', Buffer.concat([Buffer.from('<main data-ds="DS-PAGE@1"><button data-ds="DS-BUTTON@1" data-ds-state="default">'), Buffer.from([0xff]), Buffer.from('</button></main>\n')])],
      ['an instance that is never closed', '<main data-ds="DS-PAGE@1"><button data-ds="DS-BUTTON@1" data-ds-state="default">x</main>\n'],
      ['an instance written self-closing', '<main data-ds="DS-PAGE@1"><div data-ds="DS-ZONE@1" data-ds-state="default" /></main>\n'],
      ['an element with no end tag next to an instance', '<main data-ds="DS-PAGE@1"><ul><li>a<li>b</ul><button data-ds="DS-BUTTON@1" data-ds-state="default">x</button></main>\n'],
      ['a comment that is not closed', '<main data-ds="DS-PAGE@1"><!-- x <button data-ds="DS-BUTTON@1" data-ds-state="default">x</button></main>\n'],
    ];
    for (const [label, content] of unparsable) {
      const p = project({ [PAGE_SAMPLE]: content });
      const before = fs.readFileSync(path.join(p, ...PAGE_SAMPLE.split('/')));
      eq(`UI-WEB-182 ${label} is EMBED-UNPARSABLE and exit 1`, `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, sum(await exec(p)));
      eq(`UI-WEB-182 ${label}: the file is left whole`, true, before.equals(fs.readFileSync(path.join(p, ...PAGE_SAMPLE.split('/')))));
    }
    // sorted, one per line
    const many = project({ [PAGE_SAMPLE]: page('<i data-ds="DS-GHOST@1" data-ds-state="d">x</i>', '<button data-ds="DS-BUTTON@1" data-ds-state="nope">x</button>', '<b data-ds="DS-ZONE@1" data-ds-state="default" class="zone"><i data-ds-slot="nope">q</i></b>') });
    eq('UI-WEB-153 the findings are printed one per line sorted by text in byte order', `1 EMBED-NO-SLOT ${at(5)} DS-ZONE default nope|EMBED-UNKNOWN-ELEMENT ${at(3)} DS-GHOST d|EMBED-UNKNOWN-STATE ${at(4)} DS-BUTTON nope`, sum(await exec(many)));
    // an own file with its own findings: the cycle in the own file of an element
    const ownCycle = project({ '@bad': true });
    eq('UI-WEB-180 UI-WEB-182 the cycle is reported at the instance in the sample that holds it, in the own sample of the element too', true, (await exec(ownCycle)).lines.includes(`EMBED-CYCLE ${SAMPLE('aaa', 'default')}:1 DS-BBB default`) && (await exec(ownCycle)).lines.includes(`EMBED-CYCLE ${SAMPLE('self', 'default')}:1 DS-SELF default`));
    // a state or an element the palette lacks is never guessed
    eq('UI-WEB-181 the output ends with no OK line after a finding', true, !(await exec(many)).lines.some((l) => l.startsWith('ui-web-embed: OK')));
  }

  // ---- UI-WEB-152, UI-WEB-159, UI-WEB-154: extensions, --only, exit codes, writes ----------------------------------------------------------------------
  {
    const ext = '<button data-ds="DS-BUTTON@1" data-ds-change="adds an icon" class="btn btn-icon">Go</button>';
    const root = project({ [PAGE_SAMPLE]: page(ext, '<button data-ds="DS-BUTTON@1" data-ds-state="default" data-ds-change="x" class="whatever">Go</button>', '<button data-ds="DS-BUTTON@1" data-ds-state="default" data-ds-change=" | ">Go</button>') });
    const before = read(root, PAGE_SAMPLE);
    const r = await exec(root);
    eq('UI-WEB-159 an instance with a non-empty data-ds-change is an extension: a non-failing line, with or without a state; one with an empty change is an instance', `0 EMBED-EXTENSION ${at(3)} DS-BUTTON|EMBED-EXTENSION ${at(4)} DS-BUTTON|ui-web-embed: OK (1 refreshed, 2 unchanged)`, sum(r));
    const after = read(root, PAGE_SAMPLE);
    check('UI-WEB-159 UI-WEB-155 the extensions are the bytes they were, and the instance with an empty change is rebuilt (the change attribute is dropped with the rest)', after.includes(`  ${ext}\n`) && after.includes('data-ds-change="x" class="whatever">Go</button>') && !after.includes('data-ds-change=" | "') && before !== after);
    eq('UI-WEB-159 an extension counts as unchanged and is in the sorted lines, the check prints the same lines', `0 EMBED-EXTENSION ${at(3)} DS-BUTTON|EMBED-EXTENSION ${at(4)} DS-BUTTON|ui-web-embed: OK (1 checked, 0 unmarked)`, sum(await exec(root, [], 'check')));

    // --only
    const stale = (n) => `<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="${n}">Go</button>`;
    const selection = (...args) => exec(project({ [PAGE_SAMPLE]: page(stale('default'), stale('hover'), '<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"></label>') }), args);
    eq('UI-WEB-150 --only <ID> selects the instances of that element in any state', '0 ui-web-embed: OK (2 refreshed, 0 unchanged)', sum(await selection('--only', 'DS-BUTTON')));
    eq('UI-WEB-150 --only <ID>:<state> selects the instances in that state', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await selection('--only', 'DS-BUTTON:hover')));
    eq('UI-WEB-150 --only may be repeated', '0 ui-web-embed: OK (2 refreshed, 0 unchanged)', sum(await selection('--only', 'DS-BUTTON:hover', '--only', 'DS-FIELD')));
    eq('UI-WEB-150 an instance that is not selected is neither rewritten nor reported', '0 ui-web-embed: OK (0 refreshed, 0 unchanged)', sum(await selection('--only', 'DS-BADGE')));
    const sel = project({ [PAGE_SAMPLE]: page('<i data-ds="DS-GHOST@1" data-ds-state="x"></i>', stale('default')) });
    eq('UI-WEB-150 a finding of an instance that is not selected is not reported', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(sel, ['--only', 'DS-BUTTON'])));
    const nestedSel = project({ [PAGE_SAMPLE]: page('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><h2 class="zone__title">Zone</h2><div class="zone__body" data-ds-slot="body"><button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">Go</button></div></section>') });
    eq('UI-WEB-150 an instance inside the fill of one that is not selected is selected on its own', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(nestedSel, ['--only', 'DS-BUTTON'])));
    check('UI-WEB-150 and only that instance changed', read(nestedSel, PAGE_SAMPLE).includes('<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><h2 class="zone__title">Zone</h2>') && read(nestedSel, PAGE_SAMPLE).includes('title="tip"'));

    // exit 2 before anything is written
    const x2 = project({ [PAGE_SAMPLE]: page(stale('default')) });
    const x2before = tree(x2);
    for (const [label, args] of [
      ['an element the palette does not have', ['--only', 'DS-NOPE']],
      ['a state the element does not declare', ['--only', 'DS-BUTTON:nope']],
      ['an --only that is no ID', ['--only', 'button']],
      ['--storybook', ['--storybook', 'sb']],
      ['--adopt-state', ['--adopt-state']],
      ['an unknown option', ['--nope']],
      ['--elements (an option of check)', ['--elements', 'x.txt']],
      ['--release (an option of check)', ['--release']],
      ['an option with no value', ['--only']],
    ]) {
      const cli = run(SCRIPT, ['refresh', '--root', x2, ...args]);
      eq(`UI-WEB-154 UI-WEB-184 refresh with ${label} is exit 2`, 2, cli.status);
      check(`UI-WEB-154 ${label}: one message on standard error, nothing on standard output`, cli.stdout === '' && cli.stderr.startsWith('ui-web-embed: ') && cli.stderr.trim().split('\n').length === 1, cli.stderr);
    }
    eq('UI-WEB-154 exit 2 is decided before any file is written', x2before, tree(x2));
    const bad = project({ [PAGE_SAMPLE]: page(stale('default')) });
    put(bad, '.claude/ui-web.json', '{ not json');
    eq('UI-WEB-154 an unreadable config is exit 2', 2, run(SCRIPT, ['refresh', '--root', bad]).status);
    eq('UI-WEB-154 the command line exits 0 on a clean run, 1 on a finding', '0 1', `${run(SCRIPT, ['refresh', '--root', project()]).status} ${run(SCRIPT, ['refresh', '--root', project({ [PAGE_SAMPLE]: page('<i data-ds="DS-GHOST@1" data-ds-state="x"></i>') })]).status}`);
    const cliOut = run(SCRIPT, ['refresh', '--root', project({ [PAGE_SAMPLE]: page(stale('default')) })]);
    eq('UI-WEB-153 the command line prints the lines of the run, ending with the OK line', 'ui-web-embed: OK (1 refreshed, 0 unchanged)\n', cliOut.stdout);
    // a pointer inside a baselines folder
    const inBaselines = project();
    put(inBaselines, `${DIR('btn')}/design/btn.json`, Object.assign(passport('DS-BUTTON', DIR('btn'), 'btn', ['default']), { states: [{ name: 'default', sample: `${DIR('btn')}/design/baselines/default.html` }] }));
    put(inBaselines, `${DIR('btn')}/design/baselines/default.html`, BUTTON);
    const baselineRun = run(SCRIPT, ['refresh', '--root', inBaselines]);
    eq('UI-WEB-154 UI-SCB-2 a sample pointer inside a baselines folder is exit 2 and nothing is written there', '2 true', `${baselineRun.status} ${read(inBaselines, `${DIR('btn')}/design/baselines/default.html`) === BUTTON}`);
    // the command writes no scratch file, only the samples that changed
    const onlyChanged = project({ [PAGE_SAMPLE]: page(stale('default')) });
    await exec(onlyChanged);
    eq('UI-WEB-154 UI-WEB-155 no temporary file is left beside a sample', false, fs.readdirSync(path.join(onlyChanged, ...DIR('page').split('/'), 'design', 'samples')).some((f) => f.endsWith('.tmp')));
    // UI-WEB-155: a file with nothing to change is not written (its modification time stays)
    const quiet = project();
    await exec(quiet);
    const snapshot = tree(quiet);
    await exec(quiet);
    eq('UI-WEB-155 a second run writes no file at all: the whole tree is as it was, modification times included', snapshot, tree(quiet));
    // bytes outside the instances: CRLF, BOM, indentation
    const crlf = `﻿<!doctype html>\r\n<main data-ds="DS-PAGE@1" class="page">\r\n  <div class="page__row">row</div>\r\n\t<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">Go</button>\r\n</main>\r\n`;
    const bytes = project({ [PAGE_SAMPLE]: crlf });
    await exec(bytes);
    eq('UI-WEB-155 every byte outside the rewritten instance stays: the BOM, the line ends, the tab', crlf.replace('<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">', '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default">'), read(bytes, PAGE_SAMPLE));
  }

  // ---- UI-WEB-161 to UI-WEB-164, UI-WEB-169 to UI-WEB-172: the check ------------------------------------------------------------------------------------
  {
    const oldBtn = (tag, state = 'default') => `<button data-ds="${tag}" class="btn" data-ds-state="${state}">Go</button>`;
    const current = (tag, state = 'default') => `<button data-ds="${tag}" class="btn" title="tip" data-ds-state="${state}">Go</button>`;
    const root = project({ [PAGE_SAMPLE]: page(oldBtn('DS-BUTTON@1'), current('DS-BUTTON@1', 'default'), '<button data-ds="DS-BUTTON@1" class="btn btn-hover" title="tip" data-ds-state="hover">Go</button>') });
    const was = tree(root);
    const r = await exec(root, [], 'check');
    eq('UI-WEB-161 UI-WEB-162 a drifted instance is one EMBED-DRIFT line (file, line of the start tag, element, state), a clean one prints nothing, and no OK line follows a finding', `1 EMBED-DRIFT ${at(3)} DS-BUTTON default`, sum(r));
    eq('UI-WEB-169 the check writes no file: the whole tree is as it was, modification times included', was, tree(root));
    eq('UI-WEB-161 UI-WEB-170 what check reports as drift is exactly what refresh rewrites', 'ui-web-embed: OK (1 refreshed, 2 unchanged)', (await exec(root)).lines.pop());
    eq('UI-WEB-162 after refresh the check is clean and the OK line counts the instances compared and the unmarked ones', '0 ui-web-embed: OK (3 checked, 0 unmarked)', sum(await exec(root, [], 'check')));
    const single = (copy, versions) => project({ [PAGE_SAMPLE]: page(copy) }, versions);
    eq('UI-WEB-161 a byte-equal instance is clean', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(single(current('DS-BUTTON@1')), [], 'check')));
    eq('UI-WEB-161 a difference of one byte (a space in the class) is drift', `1 EMBED-DRIFT ${at(3)} DS-BUTTON default`, sum(await exec(single(current('DS-BUTTON@1').replace('class="btn"', 'class="btn "')), [], 'check')));
    eq('UI-WEB-161 the data-ds tag is part of the bytes: another version in the tag is drift', `1 EMBED-DRIFT ${at(3)} DS-BUTTON default`, sum(await exec(single(current('DS-BUTTON@2')), [], 'check')));
    const filled = '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n  <h2 class="zone__title" data-ds-text="title">T</h2>\n  <div class="zone__body" data-ds-slot="body">' + oldBtn('DS-BUTTON@1') + '</div>\n</section>';
    eq('UI-WEB-161 an instance in a fill is judged on its own (the line of its start tag), the one around it left as written', `1 EMBED-DRIFT ${at(5)} DS-BUTTON default`, sum(await exec(single(filled), [], 'check')));

    // only an instance that names a state is judged; the others are counted and print nothing
    const unmarked = project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" class="old">no state</button>', '<button data-ds="DS-BUTTON@1" data-ds-state="  ">blank</button>', '<button data-ds="DS-BUTTON@1" data-ds-state="">empty</button>', current('DS-BUTTON@1')) });
    eq('UI-WEB-171 an instance with no state, a blank one and an empty one are skipped: no line, no EMBED-NO-STATE, and the OK line counts them', '0 ui-web-embed: OK (1 checked, 3 unmarked)', sum(await exec(unmarked, [], 'check')));
    eq('UI-WEB-171 the same instances are EMBED-NO-STATE under refresh', 3, (await exec(unmarked)).lines.filter((l) => l.startsWith('EMBED-NO-STATE')).length);
    eq('UI-WEB-171 an instance that names a state but has no usable sample is still a finding', `1 EMBED-UNKNOWN-STATE ${at(3)} DS-BUTTON nope`, sum(await exec(project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" data-ds-state="nope">x</button>') }), [], 'check')));
    eq('UI-WEB-162 the findings of refresh are printed by the check for the same causes in the same shape', `1 EMBED-CYCLE ${at(3)} DS-AAA default|EMBED-NO-SLOT ${at(4)} DS-ZONE default x|EMBED-NO-TARGET ${at(5)} DS-BUTTON default z|EMBED-SOURCE-UNPARSABLE ${at(6)} DS-BROKEN default ${SAMPLE('broken', 'default')} mark rule broken: entry \"x\" occurs twice|EMBED-STRAY-CLASS ${at(7)} DS-BUTTON default q|EMBED-UNKNOWN-ELEMENT ${at(8)} DS-GHOST d`,
      sumPage(await exec(project({ [PAGE_SAMPLE]: page('<div data-ds="DS-AAA@1" data-ds-state="default"></div>', '<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><i data-ds-slot="x">a</i></section>', '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default" data-ds-text="z">a</button>', '<p data-ds="DS-BROKEN@1" data-ds-state="default"></p>', '<button data-ds="DS-BUTTON@1" class="btn q" data-ds-state="default">a</button>', '<i data-ds="DS-GHOST@1" data-ds-state="d"></i>') }), [], 'check')));

    // UI-WEB-172
    const unjudged = [
      ['an unmarked self-closing instance', '<main data-ds="DS-PAGE@1"><div data-ds="DS-ZONE@1" /></main>\n'],
      ['an unmarked instance that is never closed', '<main data-ds="DS-PAGE@1"><button data-ds="DS-BUTTON@1">x</main>\n'],
      ['an unmarked instance next to an element with no end tag', '<main data-ds="DS-PAGE@1"><ul><li>a<li>b</ul><button data-ds="DS-BUTTON@1">x</button></main>\n'],
      ['an unmarked sample that is not valid UTF-8', Buffer.concat([Buffer.from('<main data-ds="DS-PAGE@1"><button data-ds="DS-BUTTON@1">'), Buffer.from([0xff, 0xfe]), Buffer.from('</button></main>\n')])],
    ];
    for (const [label, content] of unjudged) {
      const u = project({ [PAGE_SAMPLE]: content });
      eq(`UI-WEB-172 ${label}: no line, no EMBED-UNPARSABLE, no count, exit 0`, '0 ui-web-embed: OK (0 checked, 0 unmarked)', sum(await exec(u, [], 'check')));
      eq(`UI-WEB-172 ${label}: refresh still refuses it where it must write`, true, (await exec(u)).lines.includes(`EMBED-UNPARSABLE ${PAGE_SAMPLE}`));
    }
    const markedBad = project({ [PAGE_SAMPLE]: Buffer.concat([Buffer.from('<main data-ds="DS-PAGE@1"><button data-ds="DS-BUTTON@1" data-ds-state="default">'), Buffer.from([0xff]), Buffer.from('</button></main>\n')]) });
    eq('UI-WEB-172 a file that contains data-ds-state and is not valid UTF-8 is EMBED-UNPARSABLE, exit 1', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, sum(await exec(markedBad, [], 'check')));
    const markedOpen = project({ [PAGE_SAMPLE]: '<main data-ds="DS-PAGE@1"><ul><li>a</ul><button data-ds="DS-BUTTON@1" data-ds-state="default">x</button></main>\n' });
    eq('UI-WEB-172 a file that contains data-ds-state and has an element with no end tag is EMBED-UNPARSABLE', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, sum(await exec(markedOpen, [], 'check')));

    // UI-WEB-580: the copies of a sample with no `data-ds-state` are unmarked too, and the OK line says how many of them are such
    const ok = (k, u, bare = null) => `0 ui-web-embed: OK (${k} checked, ${u} unmarked${bare === null ? '' : `, of them ${bare[0]} in ${bare[1]} samples that hold no mark`})`;
    const plain = '<button data-ds="DS-BUTTON@1">x</button>';
    const two = project({ [PAGE_SAMPLE]: page(plain, plain) });
    eq('UI-WEB-580 a sample with two copies and no mark: both are unmarked, of one sample', ok(0, 2, [2, 1]), sum(await exec(two, [], 'check')));
    const oneMarked = project({ [PAGE_SAMPLE]: page(current('DS-BUTTON@1'), plain) });
    eq('UI-WEB-580 UI-WEB-162 one mark added to that file: the count falls by exactly one and the line is the plain one', ok(1, 1), sum(await exec(oneMarked, [], 'check')));
    const copies = `<div data-ds="DS-ZONE@1"><div>${plain}</div></div>`;
    const mix = project({ [PAGE_SAMPLE]: page(current('DS-BUTTON@1'), plain), [SCREEN_SAMPLE]: `${copies}\n` });
    const mixWas = tree(mix);
    eq('UI-WEB-580 marked and unmarked files: N is a part of S, a copy nested in a copy counted', ok(1, 3, [2, 1]), sum(await exec(mix, [], 'check')));
    eq('UI-WEB-580 UI-WEB-169 counting writes nothing', mixWas, tree(mix));
    const twoFiles = project({ [PAGE_SAMPLE]: page(plain), [SCREEN_SAMPLE]: `${copies}\n` });
    eq('UI-WEB-580 M is the number of files that hold the copies', ok(0, 3, [3, 2]), sum(await exec(twoFiles, [], 'check')));
    const own = project({ [SAMPLE('badge', 'default')]: `<span data-ds="DS-BADGE@1">${plain}<span data-ds="DS-BADGE@1">b</span></span>\n` });
    eq('UI-WEB-580 UI-WEB-152 the own element of a sample is no copy, a second element with its ID is one', ok(0, 2, [2, 1]), sum(await exec(own, [], 'check')));
    const extended = (inner) => `<section data-ds="DS-ZONE@1" data-ds-change="adds a frame">${inner}</section>`;
    const ext = project({ [PAGE_SAMPLE]: page(extended(plain)) });
    eq('UI-WEB-580 UI-WEB-159 an extension in a file with no mark prints no line and is in neither number, the copy in it is counted', ok(0, 1, [1, 1]), sum(await exec(ext, [], 'check')));
    eq('UI-WEB-580 a file with no mark that holds an extension alone leaves the line as it was', ok(0, 0), sum(await exec(project({ [PAGE_SAMPLE]: page(extended('x')) }), [], 'check')));
    eq('UI-WEB-580 UI-WEB-150 --only selects the copies of its element in a file with no mark', ok(0, 2, [2, 2]), sum(await exec(twoFiles, ['--only', 'DS-BUTTON'], 'check')));
    eq('UI-WEB-580 UI-WEB-150 an --only that names a state selects no copy, a copy having none', ok(0, 0), sum(await exec(twoFiles, ['--only', 'DS-BUTTON:default'], 'check')));
    const listFile = path.join(tmp('ui-web-embed-bare'), 'elements.txt');
    fs.writeFileSync(listFile, 'DS-ZONE\n');
    eq('UI-WEB-580 UI-WEB-163 --elements selects the copies of a listed element and of one that embeds it', ok(0, 1, [1, 1]), sum(await exec(twoFiles, ['--elements', listFile], 'check')));
    const broken = project({ [PAGE_SAMPLE]: `<main data-ds="DS-PAGE@1"><ul><li>a</ul>${plain}</main>\n`, [SCREEN_SAMPLE]: `${plain}\n` });
    eq('UI-WEB-580 UI-WEB-172 a file with no mark that would be EMBED-UNPARSABLE with one is silent and in neither number', ok(0, 1, [1, 1]), sum(await exec(broken, [], 'check')));

    // UI-WEB-163: --elements, and the elements that embed a listed one
    const list = (ids) => { const f = path.join(tmp('ui-web-embed-list'), 'elements.txt'); fs.writeFileSync(f, ids); return f; };
    const sel = project({ [PAGE_SAMPLE]: page(oldBtn('DS-BUTTON@1'), '<label data-ds="DS-FIELD@1" class="field" data-ds-state="default"></label>', '<article data-ds="DS-CARD@1" class="card" data-ds-state="default"></article>') });
    const drift = (n, id, state = 'default') => `EMBED-DRIFT ${at(n)} ${id} ${state}`;
    eq('UI-WEB-163 the instances of a listed element are judged in every sample, and those of an element that embeds a listed one (the card embeds the button); the field instance, which embeds none, is not', `1 ${[drift(3, 'DS-BUTTON'), drift(5, 'DS-CARD')].join('|')}`, sum(await exec(sel, ['--elements', list('DS-BUTTON\n')], 'check')));
    eq('UI-WEB-163 a listed element nobody embeds judges only its own instances', `1 ${drift(4, 'DS-FIELD')}`, sum(await exec(sel, ['--elements', list('DS-FIELD\n')], 'check')));
    eq('UI-WEB-163 without --elements every instance is judged', 3, (await exec(sel, [], 'check')).lines.filter((l) => l.startsWith('EMBED-DRIFT')).length);
    eq('UI-WEB-163 --only narrows further: both options apply', `1 ${drift(5, 'DS-CARD')}`, sum(await exec(sel, ['--elements', list('DS-BUTTON\n'), '--only', 'DS-CARD'], 'check')));
    const unknown = await exec(sel, ['--elements', list('DS-NOPE\n')], 'check');
    eq('UI-WEB-163 an ID that is no palette element is exit 2 naming it', true, unknown.code === 2 && unknown.error.includes('DS-NOPE'));
    eq('UI-WEB-162 an unreadable --elements file is exit 2', 2, (await exec(sel, ['--elements', path.join(sel, 'nope.txt')], 'check')).code);
    eq('UI-WEB-162 a line that is no element ID in the file is exit 2', 2, (await exec(sel, ['--elements', list('not an id\n')], 'check')).code);

    // UI-WEB-164: DEBT-EMBED-DRIFT
    const debt = (...copies) => project({ [PAGE_SAMPLE]: page(...copies) }, { 'DS-BUTTON': 2 });
    const oldTag = oldBtn('DS-BUTTON@1');
    eq('UI-WEB-164 without --release a drift of an instance tagged with an older plain-integer version is the non-failing DEBT-EMBED-DRIFT line; a drift of one tagged with the current version fails', `1 DEBT-EMBED-DRIFT ${at(3)} DS-BUTTON@1 default, current version is 2|EMBED-DRIFT ${at(4)} DS-BUTTON default`, sum(await exec(debt(oldTag, oldBtn('DS-BUTTON@2')), [], 'check')));
    eq('UI-WEB-164 a run with only debt lines prints them, then the OK line, and exits 0', `0 DEBT-EMBED-DRIFT ${at(3)} DS-BUTTON@1 default, current version is 2|ui-web-embed: OK (1 checked, 0 unmarked)`, sum(await exec(debt(oldTag), [], 'check')));
    eq('UI-WEB-164 with --release the same drift fails as EMBED-DRIFT', `1 EMBED-DRIFT ${at(3)} DS-BUTTON default`, sum(await exec(debt(oldTag), ['--release'], 'check')));
    for (const [label, tag] of [['no version', 'DS-BUTTON'], ['a version that is not a plain integer', 'DS-BUTTON@1.5'], ['a leading zero', 'DS-BUTTON@01'], ['a newer version', 'DS-BUTTON@3']]) {
      eq(`UI-WEB-164 a drifted instance tagged with ${label} is a failing EMBED-DRIFT`, `1 EMBED-DRIFT ${at(3)} DS-BUTTON default`, sum(await exec(debt(oldBtn(tag)), [], 'check')));
    }

    // UI-WEB-166, UI-WEB-184: no Storybook, no browser, no framework module: the fixture has none, and the script requires none
    const src = fs.readFileSync(SCRIPT, 'utf8');
    eq('UI-WEB-184 the fixture holds no Storybook, no component and no stylesheet of the layer, and the command runs', true, !fs.existsSync(path.join(root, 'storybook-static')) && !fs.existsSync(path.join(root, 'src', 'btn')));
    const code = src.replace(/\/\/.*$/gm, '');
    check('UI-WEB-184 UI-WEB-166 the command requires no browser driver, no renderer, no worker pool and no module of a framework layer', !/require\([^)]*(browser|renderer|angular|playwright|workers)/i.test(code));
    check('UI-WEB-184 the code of the command names no Storybook, no cleanup key and no adoption option', !/storybook|embedCleanup|adopt/i.test(code));
    // exit codes by the real command line
    const cl = project({ [PAGE_SAMPLE]: page(oldBtn('DS-BUTTON@1')) });
    for (const [label, args] of [['--adopt-state', ['--adopt-state']], ['--storybook', ['--storybook', 'sb']], ['an unknown option', ['--nope']], ['--elements with no value', ['--elements']], ['an unreadable --elements file', ['--elements', path.join(cl, 'nope.txt')]], ['--only with an element the palette does not have', ['--only', 'DS-NOPE']]]) {
      const x = run(SCRIPT, ['check', '--root', cl, ...args]);
      eq(`UI-WEB-169 UI-WEB-162 check with ${label} is exit 2`, 2, x.status);
      check(`UI-WEB-162 ${label}: one message line on standard error, nothing on standard output`, x.stdout === '' && x.stderr.trim().split('\n').length === 1 && x.stderr.startsWith('ui-web-embed: '), x.stderr);
    }
    eq('UI-WEB-162 a drift is exit 1 by the command line', 1, run(SCRIPT, ['check', '--root', cl]).status);
    eq('UI-WEB-162 a clean check prints the lines of the run and exits 0', '0 ui-web-embed: OK (1 checked, 0 unmarked)\n', ((x) => `${x.status} ${x.stdout}`)(run(SCRIPT, ['check', '--root', project({ [PAGE_SAMPLE]: page(current('DS-BUTTON@1')) })])));
    eq('UI-WEB-169 --release and --elements are options of check only', '0', String(run(SCRIPT, ['check', '--root', project(), '--release']).status));
  }

  // ---- UI-WEB-174, UI-WEB-181, UI-WEB-182: two entries on one attribute, deep nesting and shared samples: findings in bounded time, never a crash ------------
  {
    // Two entries that name the same attribute of one element are one place twice: the sample is no source (UI-WEB-174, UI-WEB-182).
    const twin = '<p data-ds="DS-BROKEN@1" title="t" data-ds-text="a@title b@title">x</p>\n';
    const both = '<p data-ds="DS-BROKEN@1" data-ds-state="default" title="1" data-ds-text="a@title b@title">x</p>';
    const clash = project({ [SAMPLE('broken', 'default')]: twin, [PAGE_SAMPLE]: page(both) });
    const clashBefore = read(clash, PAGE_SAMPLE);
    const clashRun = await exec(clash);
    eq('UI-WEB-174 UI-WEB-182 two entries on one attribute of one element make the sample EMBED-SOURCE-UNPARSABLE, exit 1, no crash', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BROKEN default ${SAMPLE('broken', 'default')} mark rule broken: two entries name the attribute title of one element`, sumPage(clashRun));
    eq('UI-WEB-181 the instance and the file are untouched', clashBefore, read(clash, PAGE_SAMPLE));
    eq('UI-WEB-174 the check says the same, with no crash', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-BROKEN default ${SAMPLE('broken', 'default')} mark rule broken: two entries name the attribute title of one element`, sumPage(await exec(clash, [], 'check')));
    const fine = project({
      [SAMPLE('broken', 'default')]: '<p data-ds="DS-BROKEN@1" title="t" data-ds-text="a a@title">x</p>\n',
      [PAGE_SAMPLE]: page('<p data-ds="DS-BROKEN@1" data-ds-state="default" title="2" data-ds-text="a a@title">y</p>'),
    });
    eq('UI-WEB-174 a <name> entry and a <name>@<attr> entry never clash: both are overridden', true, sumPage(await exec(fine)) === '1 ' && read(fine, PAGE_SAMPLE).includes('title="2" data-ds-state="default" data-ds-text="a a@title">y</p>'));

    // Nesting depth: 32 levels of instances in fills is the limit; the 33rd is EMBED-TOO-DEEP at that instance, in bounded time.
    // The zone of these cases has no other content, so an instance written as below is its own expansion and the page is clean.
    const ZONE_ONLY = { [SAMPLE('zone', 'default')]: '<section data-ds="DS-ZONE@1" class="zone"><div class="zone__body" data-ds-slot="body">e</div></section>\n' };
    const zone = (inner) => `<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default"><div class="zone__body" data-ds-slot="body">${inner}</div></section>`;
    const nest = (n) => { let x = 'x'; for (let i = 0; i < n; i++) x = zone(x); return x; };
    const legal = project(Object.assign({ [PAGE_SAMPLE]: page(nest(32)) }, ZONE_ONLY));
    eq('UI-WEB-182 32 levels of instances in fills are judged: exit 0, every level an instance', '0 ui-web-embed: OK (32 checked, 0 unmarked)', sum(await exec(legal, [], 'check')));
    eq('UI-WEB-182 refresh at that depth changes nothing', '0 ui-web-embed: OK (0 refreshed, 32 unchanged)', sum(await exec(legal)));
    const tooDeep = project(Object.assign({ [PAGE_SAMPLE]: page(nest(33)) }, ZONE_ONLY));
    eq('UI-WEB-181 the 33rd level is EMBED-TOO-DEEP at its own instance, and the levels around it are still judged', `1 EMBED-TOO-DEEP ${at(3)} DS-ZONE default`, sum(await exec(tooDeep, [], 'check')));
    const started = Date.now();
    const thousands = project(Object.assign({ [PAGE_SAMPLE]: page(nest(2500)) }, ZONE_ONLY));
    const deep = await exec(thousands, [], 'check');
    eq('UI-WEB-181 thousands of nested slot instances are one EMBED-TOO-DEEP finding, exit 1, no crash', `1 EMBED-TOO-DEEP ${at(3)} DS-ZONE default`, sum(deep));
    check('UI-WEB-181 and it takes seconds, not minutes', Date.now() - started < 30000, `${Date.now() - started} ms`);
    eq('UI-WEB-181 instances that are not selected are not recursed into past the limit either: --only on the same page ends with no finding and no crash', '0 ui-web-embed: OK (0 checked, 0 unmarked)', sum(await exec(thousands, ['--only', 'DS-BUTTON'], 'check')));
    const refreshDeep = await exec(thousands);
    eq('UI-WEB-181 refresh does the same and leaves the file as it was for the instance too deep', 1, refreshDeep.code);

    // Plain nesting around one instance is linear: the cost ratio (UI-WEB-209, tests/lib/cost-ratio-rows.cjs), not a time in milliseconds, which a
    // loaded runner moves by a factor of 10 and more. 80000 levels is the size at which 8 runs of 10000 levels cost at least 150 ms on the host that wrote it.
    await ratioRows([
      { label: 'a deep but legal page (plain levels around one instance) is judged', n: 80000, build: (m) => project(Object.assign({ [PAGE_SAMPLE]: `<div class="screen">${'<div>'.repeat(m)}${zone('b')}${'</div>'.repeat(m)}</div>\n` }, ZONE_ONLY)), work: async (root) => sum(await exec(root, [], 'check')), expected: () => '0 ui-web-embed: OK (1 checked, 0 unmarked)' },
    ], 'UI-WEB-182 UI-WEB-209', check);

    // Samples that embed samples: a chain of 32 elements is legal, 33 is EMBED-TOO-DEEP at the instance of the first.
    const chain = (n) => {
      const root = project({ [PAGE_SAMPLE]: page('<div data-ds="DS-C1@1" data-ds-state="default"></div>') });
      for (let i = 1; i <= n; i++) {
        const dir = `src/ui/base/controls/c${i}`;
        put(root, `${dir}/design/c${i}.json`, passport(`DS-C${i}`, dir, `c${i}`, ['default']));
        put(root, `${dir}/design/c${i}.css`, `.c${i} { }\n`);
        put(root, `${dir}/design/samples/default.html`, i === n ? `<div data-ds="DS-C${i}@1"></div>\n` : `<div data-ds="DS-C${i}@1"><i data-ds="DS-C${i + 1}@1" data-ds-state="default"></i></div>\n`);
      }
      return root;
    };
    // The samples of the chain are judged too: each embeds the next one, so only the page decides the finding of the first instance.
    eq('UI-WEB-182 a chain of 32 samples embedding samples is expanded', 0, (await exec(chain(32))).code);
    eq('UI-WEB-181 a chain of 33 is EMBED-TOO-DEEP at the instance of the first', true, (await exec(chain(33))).lines.includes(`EMBED-TOO-DEEP ${at(3)} DS-C1 default`));

    // Shared samples (UI-WEB-177, UI-WEB-180): every layer embeds both elements of the next. Sharing is no cycle and a small one expands.
    const diamond = (layers, page0) => {
      const root = project({ [PAGE_SAMPLE]: page(page0 || '<div data-ds="DS-A0@1" data-ds-state="default"></div>') });
      for (let i = layers - 1; i >= 0; i--) {
        for (const k of ['A', 'B']) {
          const dir = `src/ui/base/controls/${k.toLowerCase()}${i}`;
          const kids = i === layers - 1 ? 'x' : ['A', 'B'].map((c) => `<i data-ds="DS-${c}${i + 1}@1" data-ds-state="default"></i>`).join('');
          put(root, `${dir}/design/${k.toLowerCase()}${i}.json`, passport(`DS-${k}${i}`, dir, `${k.toLowerCase()}${i}`, ['default']));
          put(root, `${dir}/design/${k.toLowerCase()}${i}.css`, '.x { }\n');
          put(root, `${dir}/design/samples/default.html`, `<div data-ds="DS-${k}${i}@1" class="d">${kids}</div>\n`);
        }
      }
      return root;
    };
    const small = diamond(8);
    const smallRun = await exec(small);
    eq('UI-WEB-177 UI-WEB-180 a diamond of eight layers is expanded, no cycle', 0, smallRun.code);
    // layer 0 holds 2 of layer 1, each 2 of layer 2 ... : 2^7 = 128 copies of the leaf layer inside the one instance in the page
    eq('UI-WEB-177 the instance in the page holds every copy of the shared samples below it', 128, (read(small, PAGE_SAMPLE).match(/data-ds="DS-[AB]7@1"/g) || []).length);
    eq('UI-WEB-155 and a second run rewrites nothing', true, (await exec(small)).lines.pop().startsWith('ui-web-embed: OK (0 refreshed,'));

    // The expansion of one instance is bounded (UI-WEB-191): 30 layers would be 2^29 copies, so the finding comes where the sum passes the limit.
    const big = diamond(30);
    const bigBefore = read(big, PAGE_SAMPLE);
    const bigStart = Date.now();
    const bigRun = await exec(big);
    eq('UI-WEB-182 UI-WEB-191 UI-WEB-188 a nested sample past the limit makes the instance that embeds it too large: an instance that would expand past the limit is EMBED-TOO-LARGE at the instance, exit 1, no hang', true, bigRun.code === 1 && bigRun.lines.includes(`EMBED-TOO-LARGE ${at(3)} DS-A0 default`));
    eq('UI-WEB-191 nothing is written for it: the page is as it was', bigBefore, read(big, PAGE_SAMPLE));
    check('UI-WEB-191 the work is bounded by the limit, not by the layers (a generous ceiling only, the finding is the assertion)', Date.now() - bigStart < 60000, `${Date.now() - bigStart} ms`);
    eq('UI-WEB-191 the check says the same', true, (await exec(big, [], 'check')).lines.includes(`EMBED-TOO-LARGE ${at(3)} DS-A0 default`));

    // The limit itself, in characters of the expansion of one instance: 1048576 is allowed, one more is not.
    const LIMIT = 1048576;
    const head = '<span data-ds="DS-BADGE@1" class="badge" data-ds-state="default">';
    const sized = (chars) => {
      const body = 'x'.repeat(chars - head.length - '</span>'.length);
      const root = project({
        [SAMPLE('badge', 'default')]: '<span data-ds="DS-BADGE@1" class="badge">' + body + '</span>\n',
        [PAGE_SAMPLE]: page(head + body + '</span>'),
      });
      return root;
    };
    eq('UI-WEB-191 an instance that expands to exactly 1048576 characters is judged', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(sized(LIMIT), [], 'check')));
    const over = sized(LIMIT + 1);
    eq('UI-WEB-191 one character more is EMBED-TOO-LARGE', `1 EMBED-TOO-LARGE ${at(3)} DS-BADGE default`, sum(await exec(over, [], 'check')));
    const overBefore = read(over, PAGE_SAMPLE);
    await exec(over);
    eq('UI-WEB-191 and refresh leaves the instance as it was', overBefore, read(over, PAGE_SAMPLE));
  }

  // ---- UI-WEB-190, UI-WEB-212, UI-WEB-150, UI-WEB-152, UI-WEB-153, UI-WEB-161, UI-WEB-171: the marked instances inside an unmarked copy and inside a fill are judged ----
  {
    const oldBtn = '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">Go</button>';
    const curBtn = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default">Go</button>';
    const copy = (inner) => `<section data-ds="DS-ZONE@1" class="zone">\n    <div class="zone__body">${inner}</div>\n  </section>`;
    const zone = (inner) => `<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n    <h2 class="zone__title" data-ds-text="title">T</h2>\n    <div class="zone__body" data-ds-slot="body">${inner}</div>\n  </section>`;
    // The clean baseline of a page: what the first refresh writes, so the surrounding instances are current and only the drift under test remains.
    const baseline = async (...inner) => { const root = project({ [PAGE_SAMPLE]: page(...inner) }); await exec(root); return read(root, PAGE_SAMPLE); };
    // The text with the n-th current button replaced by its drifted form.
    const drift = (text, n) => { const parts = text.split(curBtn); return parts.slice(0, n + 1).join(curBtn) + oldBtn + parts.slice(n + 1).join(curBtn); };

    // an unmarked copy: the drifted instance inside it, on the line of its own start tag
    const inCopy = project({ [PAGE_SAMPLE]: page(copy(oldBtn)) });
    const copyBefore = read(inCopy, PAGE_SAMPLE);
    eq('UI-WEB-152 UI-WEB-171 UI-WEB-190 check judges a marked instance inside an unmarked copy: EMBED-DRIFT at its own line, nothing for the copy', `1 EMBED-DRIFT ${at(4)} DS-BUTTON default`, sum(await exec(inCopy, [], 'check')));
    eq('UI-WEB-153 UI-WEB-212 refresh still reports the unmarked copy as EMBED-NO-STATE and judges the instance inside it', `1 EMBED-NO-STATE ${at(3)} DS-ZONE`, sum(await exec(inCopy)));
    eq('UI-WEB-153 UI-WEB-190 refresh rewrote exactly the instance in the copy, the markup around it is byte-identical', copyBefore.replace(oldBtn, curBtn), read(inCopy, PAGE_SAMPLE));
    eq('UI-WEB-161 a second check is clean and counts the nested instance and the copy', '0 ui-web-embed: OK (1 checked, 1 unmarked)', sum(await exec(inCopy, [], 'check')));
    const settled = read(inCopy, PAGE_SAMPLE);
    await exec(inCopy);
    eq('UI-WEB-153 a second refresh writes nothing', settled, read(inCopy, PAGE_SAMPLE));

    // a copy in a copy
    const deep = project({ [PAGE_SAMPLE]: page(copy(copy(oldBtn))) });
    eq('UI-WEB-152 a copy inside a copy is descended into too', `1 EMBED-DRIFT ${at(5)} DS-BUTTON default`, sum(await exec(deep, [], 'check')));

    // a slot fill: the instance filled is current, the one in its fill drifts
    const fillBase = await baseline(zone(curBtn));
    const fillDrift = project({ [PAGE_SAMPLE]: drift(fillBase, 0) });
    eq('UI-WEB-190 UI-WEB-161 check reports a drifted instance in a fill once, as its own EMBED-DRIFT, and not as drift of the instance that is filled', `1 EMBED-DRIFT ${at(5)} DS-BUTTON default`, sum(await exec(fillDrift, [], 'check')));
    eq('UI-WEB-190 UI-WEB-150 refresh rewrites the instance in the fill only', '0 ui-web-embed: OK (1 refreshed, 1 unchanged)', sum(await exec(fillDrift)));
    eq('UI-WEB-190 the fill around it is byte-identical: the file is the clean baseline again', fillBase, read(fillDrift, PAGE_SAMPLE));
    eq('UI-WEB-161 a second check is clean and counts the filled instance and the one in its fill', '0 ui-web-embed: OK (2 checked, 0 unmarked)', sum(await exec(fillDrift, [], 'check')));

    // an unmarked copy inside a slot fill, with a drifted instance in it, and a second one beside it in the same fill
    const mixedBase = await baseline(zone(`${copy(curBtn)}${curBtn}`));
    const mixedText = drift(drift(mixedBase, 0), 0);
    const mixed = project({ [PAGE_SAMPLE]: mixedText });
    eq('UI-WEB-190 UI-WEB-212 check judges both instances of the fill, the one in the copy as well, each on its own line', `1 EMBED-DRIFT ${at(6)} DS-BUTTON default|EMBED-DRIFT ${at(7)} DS-BUTTON default`, sum(await exec(mixed, [], 'check')));
    eq('UI-WEB-153 UI-WEB-212 refresh reports the copy in the fill as EMBED-NO-STATE and rewrites both instances', `1 EMBED-NO-STATE ${at(5)} DS-ZONE`, sum(await exec(mixed)));
    eq('UI-WEB-190 the file is the clean baseline again, byte for byte', mixedBase, read(mixed, PAGE_SAMPLE));
    check('UI-WEB-190 the drift was there before the refresh', mixedText !== mixedBase);
    eq('UI-WEB-161 a second check is clean and counts the three instances and the copy', '0 ui-web-embed: OK (3 checked, 1 unmarked)', sum(await exec(mixed, [], 'check')));

    // an instance that has a finding is left whole: the instances in its fills are not judged
    const found = project({ [PAGE_SAMPLE]: page(zone(oldBtn).replace('data-ds-state="default">\n', 'data-ds-state="nope">\n')) });
    eq('UI-WEB-153 an instance with a finding is left whole: the drifted instance in its fill is not judged', `1 EMBED-UNKNOWN-STATE ${at(3)} DS-ZONE nope`, sum(await exec(found, [], 'check')));
    const foundBefore = read(found, PAGE_SAMPLE);
    await exec(found);
    eq('UI-WEB-153 refresh leaves it whole too', foundBefore, read(found, PAGE_SAMPLE));

    // --only selects an instance in a copy on its own
    const only = project({ [PAGE_SAMPLE]: page(copy(oldBtn)) });
    eq('UI-WEB-150 --only on the element of the instance in a copy selects it on its own', `1 EMBED-DRIFT ${at(4)} DS-BUTTON default`, sum(await exec(only, ['--only', 'DS-BUTTON'], 'check')));
    eq('UI-WEB-150 an --only for another element selects nothing in the copy: the instance is neither judged nor counted', '0 ui-web-embed: OK (0 checked, 0 unmarked)', sum(await exec(only, ['--only', 'DS-FIELD'], 'check')));
    eq('UI-WEB-150 --only on the element of the copy leaves the instance in it, which is not selected, unjudged', '0 ui-web-embed: OK (0 checked, 1 unmarked)', sum(await exec(only, ['--only', 'DS-ZONE'], 'check')));

    // an extension: it is never replaced, but the marked instance inside it is judged and rewritten like one in an unmarked copy
    const ext = (inner) => `<section data-ds="DS-ZONE@1" data-ds-change="adds a frame" class="zone">\n    <div class="zone__body">${inner}</div>\n  </section>`;
    const inExt = project({ [PAGE_SAMPLE]: page(ext(oldBtn)) });
    const extBefore = read(inExt, PAGE_SAMPLE);
    eq('UI-WEB-159 UI-WEB-171 check judges a marked instance inside an extension: EMBED-DRIFT at its own line, plus the extension line', `1 EMBED-DRIFT ${at(4)} DS-BUTTON default|EMBED-EXTENSION ${at(3)} DS-ZONE`, sum(await exec(inExt, [], 'check')));
    eq('UI-WEB-159 UI-WEB-153 refresh rewrites the instance in the extension, the extension line is unchanged and not a failure', '0 EMBED-EXTENSION ' + at(3) + ' DS-ZONE|ui-web-embed: OK (1 refreshed, 1 unchanged)', sum(await exec(inExt)));
    eq('UI-WEB-159 UI-WEB-152 refresh rewrote exactly the instance, the markup of the extension is byte-identical', extBefore.replace(oldBtn, curBtn), read(inExt, PAGE_SAMPLE));
    eq('UI-WEB-161 a second check is clean and counts the nested instance and the extension as unchanged', `0 EMBED-EXTENSION ${at(3)} DS-ZONE|ui-web-embed: OK (1 checked, 0 unmarked)`, sum(await exec(inExt, [], 'check')));

    // an extension in an extension: each prints its own line, the instance in the inner one is judged
    const extDeep = project({ [PAGE_SAMPLE]: page(ext(ext(oldBtn))) });
    eq('UI-WEB-159 an extension inside an extension is descended into too, each with its own extension line', `1 EMBED-DRIFT ${at(5)} DS-BUTTON default|EMBED-EXTENSION ${at(3)} DS-ZONE|EMBED-EXTENSION ${at(4)} DS-ZONE`, sum(await exec(extDeep, [], 'check')));
    const extDeepBefore = read(extDeep, PAGE_SAMPLE);
    await exec(extDeep);
    eq('UI-WEB-159 UI-WEB-153 refresh rewrites only the innermost instance', extDeepBefore.replace(oldBtn, curBtn), read(extDeep, PAGE_SAMPLE));

    // --only on the nested instance selects it on its own although the extension is not selected: no extension line, still judged
    const onlyExt = project({ [PAGE_SAMPLE]: page(ext(oldBtn)) });
    const onlyExtBefore = read(onlyExt, PAGE_SAMPLE);
    eq('UI-WEB-150 --only on the element of an instance in an extension judges it, with no line for the extension that is not selected', `1 EMBED-DRIFT ${at(4)} DS-BUTTON default`, sum(await exec(onlyExt, ['--only', 'DS-BUTTON'], 'check')));
    eq('UI-WEB-150 --only on the element of the extension prints its line and judges nothing inside it', `0 EMBED-EXTENSION ${at(3)} DS-ZONE|ui-web-embed: OK (0 checked, 0 unmarked)`, sum(await exec(onlyExt, ['--only', 'DS-ZONE'], 'check')));
    eq('UI-WEB-150 refresh --only on the nested instance rewrites it alone and prints no extension line', '0 ui-web-embed: OK (1 refreshed, 0 unchanged)', sum(await exec(onlyExt, ['--only', 'DS-BUTTON'])));
    eq('UI-WEB-150 UI-WEB-153 the extension around it is byte-identical', onlyExtBefore.replace(oldBtn, curBtn), read(onlyExt, PAGE_SAMPLE));

    // an extension in a slot fill, in an unmarked copy, and an unmarked copy in an extension: check and refresh agree, exactly the button is rewritten
    const extForms = [
      ['in a slot fill', (b) => zone(ext(b))],
      ['in an unmarked copy', (b) => copy(ext(b))],
      ['around an unmarked copy', (b) => ext(copy(b))],
    ];
    for (const [label, form] of extForms) {
      // the clean baseline first, so that the instance that wraps the extension is current and only the button drifts
      const clean = await baseline(form(curBtn));
      const root = project({ [PAGE_SAMPLE]: clean.replace(curBtn, oldBtn) });
      const before = read(root, PAGE_SAMPLE);
      const lines = before.split('\n');
      const btnLine = lines.findIndex((l) => l.includes(oldBtn)) + 1;
      const extLine = lines.findIndex((l) => l.includes('data-ds-change')) + 1;
      const checked = await exec(root, [], 'check');
      check(`UI-WEB-152 UI-WEB-159 check judges the instance of an extension ${label}: its own EMBED-DRIFT and the extension line`, checked.lines.includes(`EMBED-DRIFT ${at(btnLine)} DS-BUTTON default`) && checked.lines.includes(`EMBED-EXTENSION ${at(extLine)} DS-ZONE`), sum(checked));
      await exec(root);
      eq(`UI-WEB-153 UI-WEB-159 refresh rewrites exactly the instance of an extension ${label}`, before.replace(oldBtn, curBtn), read(root, PAGE_SAMPLE));
      const again = await exec(root, [], 'check');
      check(`UI-WEB-161 a second check is clean for an extension ${label}`, again.code === 0 && !again.lines.some((l) => l.startsWith('EMBED-DRIFT')), sum(again));
    }

    // a nested instance with a finding of its own: left whole, the same line from check and refresh, the extension line kept
    const badBtn = oldBtn.replace('data-ds-state="default"', 'data-ds-state="nope"');
    const badExt = project({ [PAGE_SAMPLE]: page(ext(badBtn)) });
    const badBefore = read(badExt, PAGE_SAMPLE);
    const badLines = `1 EMBED-EXTENSION ${at(3)} DS-ZONE|EMBED-UNKNOWN-STATE ${at(4)} DS-BUTTON nope`;
    const badChecked = sum(await exec(badExt, [], 'check'));
    eq('UI-WEB-153 UI-WEB-159 a nested instance with its own finding gives that finding and no EMBED-DRIFT, beside the extension line', badLines, badChecked);
    eq('UI-WEB-153 refresh gives the same lines for it', badChecked, sum(await exec(badExt)));
    eq('UI-WEB-153 UI-WEB-159 and writes nothing: the instance and the extension stay whole', badBefore, read(badExt, PAGE_SAMPLE));

    // CRLF: the line of the nested instance is counted right and the markup around it is byte-identical
    const crlf = page(ext(oldBtn)).replace(/\n/g, '\r\n');
    const crlfRoot = project({ [PAGE_SAMPLE]: crlf });
    eq('UI-WEB-159 UI-WEB-171 check on a CRLF file reports the nested instance on its own line', `1 EMBED-DRIFT ${at(4)} DS-BUTTON default|EMBED-EXTENSION ${at(3)} DS-ZONE`, sum(await exec(crlfRoot, [], 'check')));
    await exec(crlfRoot);
    eq('UI-WEB-153 UI-WEB-159 refresh on a CRLF file rewrites the button alone, every line break kept', crlf.replace(oldBtn, curBtn), read(crlfRoot, PAGE_SAMPLE));
  }

  // ---- UI-WEB-3, UI-WEB-184: the config has six keys and no embedCleanup -------------------------------------------------------------------------------
  {
    const cfgRoot = tmp('ui-web-embed-config');
    eq('UI-WEB-3 the config holds exactly six keys, none of them embedCleanup', 'channelTolerance pixelTolerance screens style tokens viewport', Object.keys(loadConfig(cfgRoot)).sort().join(' '));
    put(cfgRoot, '.claude/ui-web.json', { embedCleanup: '.claude/stack/angular/tooling/angular-embed-cleanup.cjs' });
    let message = null;
    try { loadConfig(cfgRoot); } catch (e) { message = e instanceof ConfigError ? e.message : `other: ${e.message}`; }
    check('UI-WEB-3 a config that still carries embedCleanup is a usage error naming the key, never a silent pass', message !== null && message.includes('"embedCleanup"') && message.includes('unknown key'), message);
    const stale = project();
    put(stale, '.claude/ui-web.json', { embedCleanup: 'tools/clean.cjs' });
    const cli = run(SCRIPT, ['refresh', '--root', stale]);
    eq('UI-WEB-3 UI-WEB-154 the command exits 2 on it, with one message naming the key, and writes nothing', '2 true', `${cli.status} ${cli.stderr.includes('"embedCleanup"') && cli.stdout === ''}`);
    eq('UI-WEB-184 embedCleanup is no key of the config and --storybook and --adopt-state are no options', true, !fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'), 'utf8').includes('embedCleanup =') && run(SCRIPT, ['check', '--root', project(), '--storybook', 'x']).status === 2);
    // the story-based modules are gone
    eq('UI-WEB-184 the Angular cleanup module is gone from the layer', false, fs.existsSync(path.join(fx.repo, 'stack', 'angular', 'tooling', 'angular-embed-cleanup.cjs')));
    const renderer = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'), 'utf8');
    check('UI-WEB-184 the renderer of the layer reads no story markup for the embedded copies any more', !renderer.includes('storyMarkup') && !renderer.includes('serializeWithFormState'));
  }

  // ---- UI-WEB-330 to UI-WEB-337, UI-WEB-174, UI-WEB-176: the marks of a sample pass through its nested instances and unmarked copies -----------------------
  {
    // The card (outer) embeds a zone (nested): the zone's text entry `title` and slot `body` are recorded by the nested instance in the sample
    // of the card, so they are marks of the card (UI-WEB-331), and the text and content in them are its default.
    const zoneExp = (title, body) => `<section data-ds="DS-ZONE@1" class="zone" data-ds-state="default">\n  <h2 class="zone__title" data-ds-text="title">${title}</h2>\n  <div class="zone__body" data-ds-slot="body">${body}</div>\n</section>`;
    const cardSample = (zone = zoneExp('Card title', '<p>Card body</p>'), cls = 'card') => `<article data-ds="DS-CARD@1" class="${cls}">\n  ${zone}\n</article>\n`;
    const cardInst = (zone, cls = 'card') => `<article data-ds="DS-CARD@1" class="${cls}" data-ds-state="default">\n  ${zone}\n</article>`;
    const CARD_FILE = SAMPLE('card', 'default');
    const world = (sample, instance) => project({ [CARD_FILE]: sample, [PAGE_SAMPLE]: page(instance) });
    const empty = '<article data-ds="DS-CARD@1" class="card" data-ds-state="default"></article>';
    const own = cardInst(zoneExp('Mine', '<b>My body</b>'));
    const drift = `1 EMBED-DRIFT ${at(3)} DS-CARD default`;
    const checkOf = async (root) => { const r = await exec(root, [], 'check'); return `${r.code} ${r.lines.filter((l) => l.includes(PAGE_SAMPLE)).join('|')}`.trim(); };

    // an instance with nothing of its own carries the default of the sample of the card, with both records kept on the passed-through nodes
    const bare = world(cardSample(), empty);
    eq('UI-WEB-330 UI-WEB-332 a sample that marks a nested heading and a nested body is usable', 0, (await exec(bare)).code);
    eq('UI-WEB-332 the expansion of an instance with nothing of its own is the sample of the card: its default over the zone default, both records kept', page(cardInst(zoneExp('Card title', '<p>Card body</p>'))), read(bare, PAGE_SAMPLE));
    eq('UI-WEB-333 that instance is clean', 0, (await exec(bare, [], 'check')).code);

    // an instance that carries its own text and its own fill: refresh keeps them, a second run changes nothing
    const mine = world(cardSample(), own);
    eq('UI-WEB-176 UI-WEB-332 an instance that carries its own text and fill at the passed-through places is the expansion: check is clean', 0, (await exec(mine, [], 'check')).code);
    const mineBefore = read(mine, PAGE_SAMPLE);
    eq('UI-WEB-333 UI-WEB-155 refresh keeps its own text and its own fill: nothing is rewritten', '0 ui-web-embed: OK (0 refreshed, 2 unchanged)', sum(await exec(mine)));
    eq('UI-WEB-333 the page is the same bytes', mineBefore, read(mine, PAGE_SAMPLE));

    // the default text of the sample changes: an instance that carries its own text and fill at the places is no drift (its record keeps them its own)
    const moved = world(cardSample(zoneExp('Other title', '<p>Other body</p>')), own);
    eq('UI-WEB-333 a change of the default text in the sample is no drift for an instance that carries its own text and fill', 0, (await exec(moved, [], 'check')).code);

    // the markup around the place changes (here the class of the card root): drift for an instance with its own text, and refresh keeps the text and the fill
    const around = world(cardSample(zoneExp('Card title', '<p>Card body</p>'), 'card card--wide'), cardInst(zoneExp('Mine', '<b>My body</b>')));
    eq('UI-WEB-333 a change of the markup around a passed-through place is drift for an instance with its own text', drift, await checkOf(around));
    await exec(around);
    eq('UI-WEB-333 refresh writes the new markup and keeps the own text and the own fill', page(cardInst(zoneExp('Mine', '<b>My body</b>'), 'card card--wide')), read(around, PAGE_SAMPLE));

    // a missing record is drift, and refresh writes the content of the sample there
    const noText = world(cardSample(), own.replace(' data-ds-text="title"', ''));
    eq('UI-WEB-333 an instance that lost the record of the heading is drift', drift, await checkOf(noText));
    await exec(noText);
    eq('UI-WEB-333 UI-WEB-332 refresh writes the content of the sample at the heading, and the record with it', page(cardInst(zoneExp('Card title', '<b>My body</b>'))), read(noText, PAGE_SAMPLE));
    const noSlot = world(cardSample(), own.replace(' data-ds-slot="body"', ''));
    eq('UI-WEB-333 an instance that lost the record of the slot is drift too', drift, await checkOf(noSlot));
    await exec(noSlot);
    eq('UI-WEB-333 UI-WEB-332 refresh writes the content of the sample in the slot', page(cardInst(zoneExp('Mine', '<p>Card body</p>'))), read(noSlot, PAGE_SAMPLE));

    // the fill of a passed-through slot is opaque: a mark inside it belongs to the instances in it, never to the card (UI-WEB-330, UI-WEB-190)
    const fillBtn = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">Own label</button>';
    const fill = `<p data-ds-text="nothing">x</p>${fillBtn}`;
    const filled = world(cardSample(), cardInst(zoneExp('Mine', fill)));
    eq('UI-WEB-330 a text mark and an instance with its own override inside the fill of a passed-through slot are no entries of the card: no finding', 0, (await exec(filled)).code);
    eq('UI-WEB-190 UI-WEB-333 the fill is kept as written, the marks inside it included', page(cardInst(zoneExp('Mine', fill))), read(filled, PAGE_SAMPLE));

    // an entry or a fill at a place that the sample of the card does not mark is a finding at the instance (UI-WEB-331, UI-WEB-335)
    const plainTitle = world(cardSample(zoneExp('Card title', '<p>Card body</p>').replace(' data-ds-text="title"', '')), cardInst(zoneExp('Mine', '<p>Card body</p>')));
    eq('UI-WEB-331 UI-WEB-335 an entry at a place where the nested instance holds no record is no mark of the card: EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${at(3)} DS-CARD default title`, sum(await exec(plainTitle)));
    const plainBody = world(cardSample(zoneExp('Card title', '<p>Card body</p>').replace(' data-ds-slot="body"', '')), cardInst(zoneExp('Card title', '<b>x</b>')));
    eq('UI-WEB-331 UI-WEB-335 a fill of a slot that the sample of the card does not mark is EMBED-NO-SLOT', `1 EMBED-NO-SLOT ${at(3)} DS-CARD default body`, sum(await exec(plainBody)));
    // one entry on two nodes of an instance, the passed-through node counted
    const twice = world(cardSample(), cardInst(zoneExp('Mine', '<p>Card body</p>')).replace('\n</article>', '<i data-ds-text="title">x</i>\n</article>'));
    eq('UI-WEB-335 UI-WEB-189 an entry listed on a passed-through node and on another node of the instance is EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${at(3)} DS-CARD default title`, sum(await exec(twice)));
    // two nested instances that override one name: no mark of the card, no finding, the expansion is the sample as before (UI-WEB-335)
    const btn = (text) => `<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">${text}</button>`;
    const dup = world(`<article data-ds="DS-CARD@1" class="card">${btn('A')}${btn('B')}</article>\n`, empty);
    eq('UI-WEB-335 two nested instances that record the same name leave the sample a usable source: no finding', '0', String((await exec(dup)).code));
    eq('UI-WEB-335 each keeps its own override in the expansion, as before', page(`<article data-ds="DS-CARD@1" class="card" data-ds-state="default">${btn('A')}${btn('B')}</article>`), read(dup, PAGE_SAMPLE));
    eq('UI-WEB-335 and a second check is clean', 0, (await exec(dup, [], 'check')).code);
    const dupListed = world(`<article data-ds="DS-CARD@1" class="card">${btn('A')}${btn('B')}</article>\n`, `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">${btn('A')}${btn('B')}<i data-ds-text="label">x</i></article>`);
    eq('UI-WEB-335 an instance that lists the duplicated name on a node of its own has no single place for it: EMBED-NO-TARGET', `1 EMBED-NO-TARGET ${at(3)} DS-CARD default label`, sum(await exec(dupListed)));
    // an own mark and one nested record of the same name: the own mark wins, the nested instance keeps its override (UI-WEB-338)
    const ownSample = `<article data-ds="DS-CARD@1" class="card">${btn('A')}<b data-ds-text="label">x</b></article>\n`;
    const dupOwn = world(ownSample, empty);
    eq('UI-WEB-338 an own mark and a nested record of one name: the sample is usable, no finding', '0', String((await exec(dupOwn)).code));
    eq('UI-WEB-338 the nested instance keeps its override and the own mark keeps its default', page(`<article data-ds="DS-CARD@1" class="card" data-ds-state="default">${btn('A')}<b>x</b></article>`), read(dupOwn, PAGE_SAMPLE));
    const ownMine = world(ownSample, `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">${btn('A')}<b data-ds-text="label">Mine</b></article>`);
    eq('UI-WEB-338 an entry of the instance goes to the own node, and the nested override is untouched', 0, (await exec(ownMine)).code);
    eq('UI-WEB-338 the page after the refresh', page(`<article data-ds="DS-CARD@1" class="card" data-ds-state="default">${btn('A')}<b data-ds-text="label">Mine</b></article>`), read(ownMine, PAGE_SAMPLE));

    // a record lost on a passed-through slot whose content holds nested records: drift, the records are no overrides of the card (UI-WEB-339)
    const innerBtn = (t) => `<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">${t}</button>`;
    const lost = world(cardSample(zoneExp('Card title', innerBtn('Own label'))), cardInst(zoneExp('Mine', innerBtn('Other label'))).replace(' data-ds-slot="body"', ''));
    eq('UI-WEB-339 the lost slot record with nested records in the content is EMBED-DRIFT, never EMBED-NO-TARGET', `1 EMBED-DRIFT ${at(3)} DS-CARD default`, sum(await exec(lost, [], 'check')));
    eq('UI-WEB-339 refresh gives no finding', 0, (await exec(lost)).code);
    eq('UI-WEB-339 UI-WEB-333 refresh writes the content of the sample and the record, and keeps the own text', page(cardInst(zoneExp('Mine', innerBtn('Own label')))), read(lost, PAGE_SAMPLE));

    // a screen sample whose unmarked copy stands under a slot element outside every data-ds is EMBED-NO-STATE as before, no crash (UI-WEB-334)
    const outside = project({ [SCREEN_SAMPLE]: '<div data-ds-slot="x"><section data-ds="DS-ZONE@1" class="zone">z</section></div>\n' });
    eq('UI-WEB-334 a copy under a slot element outside every data-ds keeps EMBED-NO-STATE', `1 EMBED-NO-STATE ${SCREEN_SAMPLE}:1 DS-ZONE`, sum(await exec(outside)));

    // an attribute entry passes through as well
    const hint = (title) => `<button data-ds="DS-BUTTON@1" class="btn" title="${title}" data-ds-state="default" data-ds-text="hint@title">Go</button>`;
    const hintCard = (title) => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  ${hint(title)}\n</article>`;
    const hintWorld = (instance) => project({ [CARD_FILE]: `<article data-ds="DS-CARD@1" class="card">\n  ${hint('Card hint')}\n</article>\n`, [PAGE_SAMPLE]: page(instance) });
    const hintBare = hintWorld(empty);
    await exec(hintBare);
    eq('UI-WEB-174 UI-WEB-331 the attribute entry that a nested instance records is an entry of the card: its default is the attribute of the sample', page(hintCard('Card hint')), read(hintBare, PAGE_SAMPLE));
    const hintOwn = hintWorld(hintCard('Mine hint'));
    eq('UI-WEB-333 an instance with its own attribute value at the passed-through node is clean', 0, (await exec(hintOwn, [], 'check')).code);
    await exec(hintOwn);
    eq('UI-WEB-333 refresh keeps the own attribute value', page(hintCard('Mine hint')), read(hintOwn, PAGE_SAMPLE));
    const hintGone = hintWorld(hintCard('Mine hint').replace(' data-ds-text="hint@title"', ''));
    await exec(hintGone);
    eq('UI-WEB-333 a missing record of the attribute entry is drift: refresh writes the attribute of the sample', page(hintCard('Card hint')), read(hintGone, PAGE_SAMPLE));
    const hintNoAttr = project({ [CARD_FILE]: `<article data-ds="DS-CARD@1" class="card">\n  ${hint('Card hint')}\n</article>\n`.replace('title="Card hint" ', ''), [PAGE_SAMPLE]: page(empty) });
    eq('UI-WEB-336 UI-WEB-182 an attribute entry on a node that lacks the attribute in the sample of the card is EMBED-SOURCE-UNPARSABLE', true, sumPage(await exec(hintNoAttr)).startsWith(`1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${CARD_FILE}`));

    // an unmarked copy: a text or slot mark in it is a mark of the card, and a copy with no data-ds-state under it is no longer unparsable
    const copy = (inner) => `<article data-ds="DS-CARD@1" class="card">\n  <section data-ds="DS-ZONE@1" class="zone">${inner}</section>\n</article>\n`;
    const copyInner = '<h2 data-ds-text="title">Copy title</h2><div data-ds-slot="body"><p>Copy body</p></div>';
    const inCopy = (title, body) => `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n  <section data-ds="DS-ZONE@1" class="zone"><h2 data-ds-text="title">${title}</h2><div data-ds-slot="body">${body}</div></section>\n</article>`;
    const copyBare = world(copy(copyInner), empty);
    eq('UI-WEB-334 a sample whose marks lie inside an unmarked copy is a usable source: no EMBED-SOURCE-UNPARSABLE, no EMBED-NO-STATE', 0, (await exec(copyBare)).code);
    eq('UI-WEB-334 the copy is plain markup in the expansion: its marks stay, their text is the default', page(inCopy('Copy title', '<p>Copy body</p>')), read(copyBare, PAGE_SAMPLE));
    const copyOwn = world(copy(copyInner), inCopy('Mine', '<b>Mine</b>'));
    eq('UI-WEB-334 UI-WEB-332 an instance with its own text and fill in the copy is clean', 0, (await exec(copyOwn, [], 'check')).code);
    await exec(copyOwn);
    eq('UI-WEB-334 UI-WEB-333 refresh keeps the own text and fill at the marks of the copy', page(inCopy('Mine', '<b>Mine</b>')), read(copyOwn, PAGE_SAMPLE));
    const copyLost = world(copy(copyInner), inCopy('Mine', '<b>Mine</b>').replace(' data-ds-text="title"', ''));
    eq('UI-WEB-333 UI-WEB-334 a missing record at a mark of the copy is drift', drift, await checkOf(copyLost));
    // a copy that holds no mark of the card behaves as before
    const copyPlain = world(copy('<h2>Plain</h2>'), empty);
    eq('UI-WEB-334 a copy with no mark of the card keeps the finding: the source is EMBED-SOURCE-UNPARSABLE', `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${CARD_FILE} an instance in the sample is EMBED-NO-STATE`, sumPage(await exec(copyPlain)));
    eq('UI-WEB-334 and the copy is still EMBED-NO-STATE in the sample of the card itself', true, (await exec(copyPlain)).lines.includes(`EMBED-NO-STATE ${CARD_FILE}:2 DS-ZONE`));
    // a copy whose only records are no mark of the card (a name two copies record, a name the card marks on its own markup) holds no mark: as on master
    const unparsable = `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${CARD_FILE} an instance in the sample is EMBED-NO-STATE`;
    const twoCopies = world(`<article data-ds="DS-CARD@1" class="card">\n  <section data-ds="DS-ZONE@1" class="zone"><h2 data-ds-text="title">A</h2></section><section data-ds="DS-ZONE@1" class="zone"><h2 data-ds-text="title">B</h2></section>\n</article>\n`, empty);
    eq('UI-WEB-335 UI-WEB-334 copies that only record one name between them hold no mark of the card: the finding stays', unparsable, sumPage(await exec(twoCopies)));
    eq('UI-WEB-335 UI-WEB-334 and the copy is EMBED-NO-STATE in the sample of the card itself', true, (await exec(twoCopies)).lines.includes(`EMBED-NO-STATE ${CARD_FILE}:2 DS-ZONE`));
    const shadowed = world(`<article data-ds="DS-CARD@1" class="card">\n  <b data-ds-text="title">own</b><section data-ds="DS-ZONE@1" class="zone"><h2 data-ds-text="title">A</h2></section>\n</article>\n`, empty);
    eq('UI-WEB-338 UI-WEB-334 a copy whose only record is a name the card marks on its own markup holds no mark of the card: the finding stays', unparsable, sumPage(await exec(shadowed)));
    eq('UI-WEB-338 UI-WEB-334 and the copy is EMBED-NO-STATE in the sample of the card itself', true, (await exec(shadowed)).lines.includes(`EMBED-NO-STATE ${CARD_FILE}:2 DS-ZONE`));
    // the rules of the marks hold in the copy
    const copyBroken = world(copy('<b data-ds-text="x"><i>a</i></b>'), empty);
    eq('UI-WEB-336 UI-WEB-182 a text entry on a node of a copy that holds more than text is EMBED-SOURCE-UNPARSABLE',
      `1 EMBED-SOURCE-UNPARSABLE ${at(3)} DS-CARD default ${CARD_FILE} mark rule broken: entry "x" is not on an element that holds text only`, sumPage(await exec(copyBroken)));
    const copySlotted = world(copy('<div data-ds-slot="body"><p data-ds-text="inner">a</p></div>'), empty);
    eq('UI-WEB-330 a mark inside the content of a slot of the copy belongs to the markup there, not to the card: the sample stays usable and the entry is no mark', 0, (await exec(copySlotted)).code);
  }

  // ---- UI-WEB-157, UI-WEB-168, UI-WEB-183, UI-WEB-185, UI-WEB-165 to UI-WEB-167: the text the layer carries -------------------------------------------------
  {
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const readme = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'README.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-WEB-157 UI-WEB-168 the layer says the command is of the web layer: a React Native sample is a hand-written file the commands do not reach', /React Native/.test(section + readme));
    check('UI-WEB-183 a sample is rendered and shot as written: the marks are plain attributes no stylesheet and no screenshot reads', /plain attribute/i.test(section) || /no stylesheet/i.test(section));
    check('UI-WEB-185 the marks hold no condition, loop, expression or inclusion', /condition/.test(section) && /loop/.test(section));
    const index = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'index.md'), 'utf8');
    check('UI-DSG-60 the index routes the designer to the file with the section', /\| designer \| style\.md \|[^\n]*style\.md#embedded/.test(index) && style.includes('<!-- id: embedded -->'));
    check('UI-DSG-60 the text names the command as the way to bring the instances up to date after the sample of an element changes, and to commit the result', section.includes('ui-web-embed.cjs refresh') && /instead of editing each/.test(section) && /commit/.test(section));
    check('UI-DSG-60 it tells the Designer to write data-ds-state on every instance it authors', section.includes('data-ds-state="<state>"') && /every instance you author/.test(section));
    check('UI-DSG-60 it says the command needs no Storybook build and no browser, and an instance is built from the sample, never from the code or a story', /no Storybook/.test(section) && /no browser/.test(section) && /never from (the code|a story)/.test(section));
    check('UI-DSG-60 the text no longer tells the Designer to adopt the state from a story or to take a copy from a story', !/adopt-state/.test(section) && !/embedCleanup/.test(section) && !/data-story-/.test(section));
    check('UI-DSG-61 the text names the check as the command that reports, without writing, the instances refresh would rewrite, to run before a sample is committed', section.includes('ui-web-embed.cjs check') && /without writing/.test(section));
    check('UI-DSG-61 it says the screenshot job runs it, an EMBED-DRIFT fails the job, a DEBT-EMBED-DRIFT only the release run, and refresh with a commit clears them', /screenshot job runs it/i.test(section) && /`EMBED-DRIFT`/.test(section) && /`DEBT-EMBED-DRIFT /.test(section) && /release run/.test(section) && /clears/.test(section));
    check('UI-DSG-61 it says an element with no data-ds-state is not judged by check', /no `data-ds-state`/.test(section) && /not judged/.test(section));
    check('UI-DSG-61 UI-WEB-580 it says what the part about the samples with no mark in the OK line means', section.includes('`of them <N> in <M> samples that hold no mark`') && /stand in `<M>` sample files with no `data-ds-state`/.test(section));
    check('UI-DSG-62 the text tells how to author an instance: the element and the state, then an override at the place the sample marks, then a slot fill', /data-ds-text/.test(section) && /data-ds-slot/.test(section) && /second `refresh`|second run/.test(section));
    check('UI-DSG-63 the text says to mark texts and slots in the own sample, a container marking its slots first, and to give parent classes only through data-ds-class', /mark/.test(section) && /data-ds-class/.test(section) && /container/.test(section));
    check('UI-DSG-63 it says each finding leaves the instance untouched and is cleared by editing the instance or the sample of its element', /EMBED-NO-TARGET/.test(section) && /EMBED-FOREIGN-CLASS/.test(section) && /untouched/.test(section));
    check('UI-WEB-165 the README of the layer says that the screenshot job runs check before the Storybook build', readme.includes('phase embed-check <N>s') && /before the (Storybook )?build/.test(readme));
    check('UI-WEB-166 the README says the check opens no page and installs nothing', /no page|no browser/.test(readme));
    const fragment = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'ci', 'ui-web-screenshots.yml'), 'utf8');
    check('UI-WEB-165 UI-WEB-167 the CI fragment says the job runs the check first, before the build', fragment.includes('ui-web-embed.cjs check') && !/after the Storybook build/.test(fragment));
    const angular = fs.readFileSync(path.join(fx.repo, 'stack', 'angular', 'README.md'), 'utf8');
    check('UI-WEB-184 the README of the Angular layer no longer tells the consumer to set embedCleanup', !angular.includes('embedCleanup') && !angular.includes('angular-embed-cleanup'));
    // UI-WEB-183: the first element tagged with the ID is the captured region, instance marks or none
    const sample = '<main data-ds="DS-PAGE@1"><button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-ds-text="label">x</button></main>';
    const els = markup.elements(sample);
    eq('UI-WEB-183 the captured region of a sample is its first element tagged with the ID of the entity, whatever the instance marks inside it', 'main', els.find((e) => e.attrs.get('data-ds').startsWith('DS-PAGE')).name);
    // UI-WEB-185: no other attribute means anything
    const plainAttr = project({ [PAGE_SAMPLE]: page('<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default" data-if="x" data-each="y" data-include="z">Go</button>') });
    eq('UI-WEB-185 an attribute outside the marks is plain markup: no condition, loop or inclusion is evaluated, and the instance is not the expansion (its extra attribute is not the sample\'s) so it is rebuilt', true, (await exec(plainAttr)).code === 0 && !read(plainAttr, PAGE_SAMPLE).includes('data-if'));
  }

  finish('ui-web-embed refresh and check (an embedded copy is an instance of the sample of its element: state, text and attribute overrides, slot fills, nested instances, parent classes, every finding, drift and debt lines, --elements, exit codes, write rules, no Storybook and no embedCleanup)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
