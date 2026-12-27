// tests/lib/ui-web-embed-nested-places-cases.cjs -- the cases of tests/ui-web-embed.test.sh for places nested inside a place that the neutral form
// empties (fact UI-WEB-612, with UI-WEB-390, UI-WEB-391) and for an unexpected exception of ui-web-embed.cjs (fact UI-WEB-613). The sample of
// the report, then a table over the pairs of an outer and an inner kind of mark, two and three levels deep, then the exit status 3 of `check`,
// `refresh` and `convert` with an exception injected into the real command line by a preloaded module. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { prove } = require('./ui-web-embed-tail-proof.cjs');

const TOOL = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs');
const embed = require(TOOL);

const DIR = (name) => (name.startsWith('blocks/') ? `src/ui/${name}` : `src/ui/base/controls/${name}`);
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const passport = (id, dir, states, extra = {}) => ({ level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`], ...extra });

// The elements: `samples` maps an element name to {state: text}; the passport of each is `[id, extra]`.
function project(elements) {
  const root = tmp('ui-web-embed-nested-places');
  for (const [name, { id, samples, extra }] of Object.entries(elements)) {
    put(root, `${DIR(name)}/design/${path.basename(name)}.json`, passport(id, DIR(name), Object.keys(samples), extra));
    put(root, `${DIR(name)}/design/${path.basename(name)}.css`, '');
    for (const [state, text] of Object.entries(samples)) put(root, SAMPLE(name, state), text);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}
async function runOnly(root, command) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    return { code: 'thrown', lines: [String(e.message)] };
  }
}
async function run(root, command) {
  const r = await runOnly(root, command);
  if (command === 'check') await prove(root, r.lines, async (copy) => (await runOnly(copy, 'check')).lines, check);
  return r;
}

(async () => {
  // ---- UI-WEB-612: the sample of the report ---------------------------------------------------------------------------------------------------
  {
    const root = project({
      leaf: { id: 'DS-LEAF', samples: { default: '<table data-ds="DS-LEAF@1" aria-label="Rows" data-ds-text="aria-label-1@aria-label"></table>\n' } },
      box: { id: 'DS-BOX', samples: { default: '<div data-ds="DS-BOX@1" data-ds-slot="content"></div>\n' } },
      'blocks/group/whole': { id: 'DS-WHOLE', extra: { level: 'block', builtFrom: ['DS-BOX', 'DS-LEAF'] }, samples: { default: '<div data-ds="DS-WHOLE@1"><div data-ds="DS-BOX@1" data-ds-state="default" data-ds-slot="content" data-ds-closed-slot="content"><section data-ds="DS-BOX@1"><div data-ds-slot="rows"><table data-ds="DS-LEAF@1" aria-label="Races" data-ds-state="default" data-ds-text="aria-label-1@aria-label"></table></div></section></div></div>\n' } },
    });
    const r = await run(root, 'check');
    check('UI-WEB-612 check of the sample of the report judges its instance and ends with exit 0 or 1, no exception', (r.code === 0 || r.code === 1) && !r.lines.includes('ui-web-embed: OK (0 checked, 0 unmarked)'), JSON.stringify(r));
  }

  // ---- UI-WEB-612: the table ------------------------------------------------------------------------------------------------------------------
  // The composite X has two states. `OUT` empties its content or removes its node; `IN` stands inside it and holds the value `v`.
  const box = (inside, extra = '') => `<div data-ds="DS-BOX@1" class="box" data-ds-state="default"${extra}>${inside}</div>`;
  const body = (inside, extra = '') => `<div class="box__body" data-ds-slot="body"${extra}>${inside}</div>`;
  const closedFill = (inside) => box(body(inside, ' data-ds-closed-slot="body"'));
  // A second record of `body` makes the slot of both nested boxes no mark of X, so each holds an own fill (UI-WEB-471).
  const ownFill = (inside) => `${box(body(inside))}${box(body('<i>x</i>'))}`;
  const OUT = {
    'a slot of X': (x, n) => `<div data-ds-slot="o${n}">${x}</div>`,
    'a slot passed through a nested instance': (x) => box(body(x)),
    'a node slot': (x, n) => box(body(x), ` data-ds-slot="node${n}"`),
    'a node slot in an own fill': (x, n) => ownFill(box(body(x), ` data-ds-slot="own${n}"`)),
    'a slot on a plain element of a closed fill': (x, n) => closedFill(`<section data-ds-slot="plain${n}">${x}</section>`),
    'a slot of an unmarked copy in a closed fill': (x, n) => closedFill(`<section data-ds="DS-BOX@1"><div data-ds-slot="rows${n}">${x}</div></section>`),
    'a text entry of a closed fill': (x, n) => closedFill(`<div data-ds="DS-BOX@1"><div data-ds-text="closed${n}">${x}</div></div>`),
    'a slot and a text entry on one node of a closed fill': (x, n) => closedFill(`<div data-ds="DS-BOX@1"><div data-ds-slot="both${n}" data-ds-text="both${n}">${x}</div></div>`),
  };
  const IN = {
    'a slot': (v) => `<div data-ds-slot="in">${v}</div>`,
    'a node slot': (v) => box(`<i>${v}</i>`, ' data-ds-slot="innode"'),
    'a node slot in an own fill': (v) => ownFill(box(`<i>${v}</i>`, ' data-ds-slot="inown"')),
    'a closed-fill slot': (v) => closedFill(`<section data-ds-slot="inplain">${v}</section>`),
    'a closed-fill text': (v) => closedFill(`<div data-ds="DS-BOX@1"><p data-ds-text="intext">${v}</p></div>`),
    'an owned root tag': (v) => `<section data-ds="DS-TAG@1" data-ds-state="default">${v}</section>`,
    'an owned attribute': (v) => `<p data-ds-attr="data-n" data-n="${v}">x</p>`,
    'a text entry': (v) => `<p data-ds-text="t">${v}</p>`,
    'an attribute entry': (v) => `<a data-ds-text="h@title" title="${v}">x</a>`,
    'an owned attribute and an attribute entry of one name in a closed fill': (v) => closedFill(`<div data-ds="DS-BOX@1"><a data-ds-attr="title" data-ds-text="h2@title" title="${v}">x</a></div>`),
  };
  const IND = `EMBED-STATE-INDISTINCT ${SAMPLE('panel', 'loading')}:1 DS-PANEL default loading`;
  const panel = (inner, cls = 'panel') => `<section data-ds="DS-PANEL@1" class="${cls}">${inner}<p class="o" data-ds-attr="data-o" data-o="a">o</p></section>\n`;
  const states = async (a, b) => {
    const root = project({
      box: { id: 'DS-BOX', samples: { default: '<div data-ds="DS-BOX@1" class="box"><div class="box__body" data-ds-slot="body">Empty</div></div>\n' } },
      tag: { id: 'DS-TAG', extra: { ownedTags: ['section', 'div'] }, samples: { default: '<section data-ds="DS-TAG@1">t</section>\n' } },
      leaf: { id: 'DS-LEAF', samples: { default: '<table data-ds="DS-LEAF@1" aria-label="Rows" data-ds-text="aria@aria-label"></table>\n' } },
      panel: { id: 'DS-PANEL', samples: { default: a, loading: b } },
    });
    const r = await run(root, 'check');
    if (r.code === 'thrown' || r.code === 2) return `${r.code} ${r.lines.join('|')}`;
    // A sample that a rule of the marks refuses is no source, so no pair is judged; drift of a nested instance does not stop the judgement.
    const refused = r.lines.some((l) => l.startsWith('EMBED-') && !l.startsWith('EMBED-DRIFT ') && !l.startsWith('EMBED-STATE-INDISTINCT '));
    return refused ? 'refused' : (r.lines.some((l) => l.split('; ')[0] === IND) ? 'indistinct' : 'distinct');
  };
  const cases = [];
  for (const [outer, o] of Object.entries(OUT)) {
    cases.push([outer, (v) => o(v, 1)]);
    for (const [second, p] of Object.entries(OUT)) cases.push([`${outer} around ${second}`, (v) => o(p(v, 2), 1)]);
  }
  // The pairs that are judged, by inner and by outer kind: a table of refused samples alone would prove nothing.
  const judged = new Set();
  for (const [outer, o] of cases) {
    for (const [inner, i] of Object.entries(IN)) {
      const what = `${inner} inside ${outer}`;
      // The states differ only inside the emptied place: the second holds one place more there, and another value.
      const got = await states(panel(o(i('one'))), panel(o(`${i('two')}<p data-ds-attr="data-z" data-z="z">z</p>`)));
      // The owned attribute after the emptied place stays a place of its own.
      const beside = await states(panel(o(i('one'))), panel(o(i('two'))).replace('data-o="a"', 'data-o="b"'));
      const apart = await states(panel(o(i('one'))), panel(o(i('two')), 'panel panel-loading'));
      if (got === 'refused') {
        eq(`UI-WEB-612 ${what}: a refused pair is refused whatever differs`, 'refused|refused', `${beside}|${apart}`);
        continue;
      }
      judged.add(`in:${inner}`);
      judged.add(`out:${outer}`);
      eq(`UI-WEB-612 UI-WEB-390 ${what}: a difference inside the emptied place only is indistinct`, 'indistinct', got);
      eq(`UI-WEB-612 UI-WEB-390 ${what}: an owned value outside the emptied place takes no part either`, 'indistinct', beside);
      eq(`UI-WEB-612 UI-WEB-390 ${what}: a difference outside the emptied place keeps the states distinct`, 'distinct', apart);
    }
  }
  for (const inner of Object.keys(IN)) check(`UI-WEB-612 ${inner} is judged inside at least one outer kind`, judged.has(`in:${inner}`));
  for (const outer of Object.keys(OUT)) check(`UI-WEB-612 ${outer} is judged around at least one inner kind`, judged.has(`out:${outer}`));

  // ---- UI-WEB-613: an unexpected exception -----------------------------------------------------------------------------------------------------
  // The preloaded module makes the scanner or the editing throw for the text that holds the word `boom`, as an unforeseen defect would.
  const hooks = tmp('ui-web-embed-boom');
  put(hooks, 'boom.cjs', `const markup = require(${JSON.stringify(path.join(path.dirname(TOOL), 'ui-web-markup.cjs'))});
const name = process.env.BOOM;
const real = markup[name];
markup[name] = (...args) => {
  if (String(args[0]).includes('boom')) throw new Error('injected\\nsecond line');
  return real(...args);
};
`);
  const cli = (root, fn, ...args) => cp.spawnSync(process.execPath, ['-r', path.join(hooks, 'boom.cjs'), TOOL, ...args, '--root', root], { encoding: 'utf8', env: { ...process.env, BOOM: fn } });
  const PAGE = SAMPLE('page');
  const BADGE = '<span data-ds="DS-BADGE@1" class="badge">new</span>\n';
  const pageProject = (page) => project({
    badge: { id: 'DS-BADGE', samples: { default: BADGE } },
    page: { id: 'DS-PAGE', samples: { default: page } },
  });
  for (const [command, fn] of [['check', 'elements'], ['refresh', 'elements'], ['convert', 'elements'], ['refresh', 'applyEdits'], ['check', 'applyEdits']]) {
    // For `applyEdits` the word stands in the badge, whose sample is read, edited and copied into the page.
    const root = fn === 'elements'
      ? pageProject('<main data-ds="DS-PAGE@1" class="page boom"><span data-ds="DS-BADGE@1" class="badge" data-ds-state="default">new</span></main>\n')
      : project({
        badge: { id: 'DS-BADGE', samples: { default: '<span data-ds="DS-BADGE@1" class="badge boom">new</span>\n' } },
        page: { id: 'DS-PAGE', samples: { default: '<main data-ds="DS-PAGE@1" class="page"><span data-ds="DS-BADGE@1" class="badge boom" data-ds-state="default">new</span></main>\n' } },
      });
    const before = fs.readFileSync(path.join(root, ...PAGE.split('/')), 'utf8');
    const r = cli(root, fn, command);
    const first = r.stderr.split('\n')[0];
    const where = fn === 'elements' ? `${PAGE} DS-PAGE default` : `${SAMPLE('badge')} DS-BADGE default`;
    eq(`UI-WEB-613 ${command} with an exception in ${fn}: exit 3`, 3, r.status);
    eq(`UI-WEB-613 ${command} with an exception in ${fn}: the first line names the sample, the element, the state and the message on one line`, `ui-web-embed: unexpected exception while working on ${where}: injected second line`, first);
    check(`UI-WEB-613 ${command} with an exception in ${fn}: the stack may follow`, r.stderr.includes('Error: injected'), r.stderr);
    eq(`UI-WEB-613 ${command} with an exception in ${fn}: no line of an outcome on standard output`, '', r.stdout);
    eq(`UI-WEB-613 ${command} with an exception in ${fn}: the page sample is byte for byte as it was`, before, fs.readFileSync(path.join(root, ...PAGE.split('/')), 'utf8'));
  }
  // No sample is worked on while the palette is read: the line names none.
  {
    const root = pageProject('<main data-ds="DS-PAGE@1">x</main>\n');
    put(hooks, 'early.cjs', `const linkage = require(${JSON.stringify(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'))});\nlinkage.readPalette = () => { throw new TypeError('early'); };\n`);
    const r = cp.spawnSync(process.execPath, ['-r', path.join(hooks, 'early.cjs'), TOOL, 'check', '--root', root], { encoding: 'utf8' });
    eq('UI-WEB-613 an exception before any sample: exit 3 and a line that names none', '3|ui-web-embed: unexpected exception: early', `${r.status}|${r.stderr.split('\n')[0]}`);
  }
  finish('nested places of the neutral form (UI-WEB-612) and the exit status 3 of an unexpected exception (UI-WEB-613)');
})();
