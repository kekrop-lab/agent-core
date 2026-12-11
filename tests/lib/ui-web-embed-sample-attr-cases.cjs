// tests/lib/ui-web-embed-sample-attr-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the judgement of the `data-ds-attr` declarations
// of every state sample of every palette element, with or without an instance that reads the sample (facts UI-WEB-370 to UI-WEB-374, and
// the facts they edit, named in the label of each case: UI-WEB-247, UI-WEB-248, UI-WEB-249, UI-WEB-153, UI-WEB-162, UI-WEB-163, UI-WEB-172,
// UI-WEB-184), and for the selector shapes of the stylesheet that block a declaration while an instance exists (UI-WEB-250, UI-WEB-261). The
// fixture is a project of neutral elements (a link, a button, a field and a page); no Storybook, no browser, no framework module. The
// command runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const CSS = (name) => `${DIR(name)}/design/${name}.css`;
const PAGE = SAMPLE('page');

// Samples that declare nothing, so a project built from them judges no declaration unless a case adds one.
const PLAIN = {
  [SAMPLE('link')]: '<a data-ds="DS-LINK@1" class="link" href="#">Go</a>\n',
  [SAMPLE('link', 'hover')]: '<a data-ds="DS-LINK@1" class="link link-hover" href="#">Go</a>\n',
  [SAMPLE('btn')]: '<button data-ds="DS-BUTTON@1" class="btn" type="button">Go</button>\n',
  [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><input class="field__input" type="text"></label>\n',
  [PAGE]: '<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n</main>\n',
};
const ELEMENTS = new Map([
  ['link', ['DS-LINK', ['default', 'hover']]], ['btn', ['DS-BUTTON', ['default']]], ['field', ['DS-FIELD', ['default']]], ['page', ['DS-PAGE', ['default']]],
]);

function passport(id, dir, states, styles) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: states.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })), events: [], textSlots: [], styles };
}

// `files` replaces or adds files by repo-relative path; `css` maps an element dir to its stylesheet text.
function project(files = {}, css = {}) {
  const root = tmp('ui-web-embed-sample-attr');
  for (const [dir, [id, states]] of ELEMENTS) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(id, DIR(dir), states, [CSS(dir)]));
    put(root, CSS(dir), css[dir] === undefined ? `.${dir} { }\n` : css[dir]);
  }
  put(root, '.claude/ui-web.json', {});
  for (const [rel, content] of Object.entries({ ...PLAIN, ...files })) put(root, rel, content);
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, ...extra) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root, ...extra]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, lines: [e.message] };
    throw e;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;
const SC = (body, id = 'DS-LINK') => `@scope ([data-ds="${id}"], [data-ds^="${id}@"]) to ([data-ds]) {\n${body}\n}\n`;
const page = (...inner) => `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const INSTANCE = '<a data-ds="DS-LINK@1" class="link" data-ds-state="default">Go</a>';
// The line of a refusal at a sample (UI-WEB-371).
const OWN = (rel, line, id, state, reason) => `EMBED-SOURCE-UNPARSABLE ${rel}:${line} ${id} ${state} ${rel} ${reason}`;
const READ = (name, id, css, via) => `owned attribute "${name}" is read for ${id} by ${css}: ${via}`;
const LINK_DECLARES = (name) => `<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="${name}">Go</a>\n`;

(async () => {
  // ---- UI-WEB-370, UI-WEB-371: an element with no instance, a sample that declares an attribute its stylesheet reads --------------------------------
  {
    const css = { link: SC('.link[data-state] { }') };
    const root = project({ [SAMPLE('link')]: LINK_DECLARES('data-state') }, css);
    const want = OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', READ('data-state', 'DS-LINK', CSS('link'), 'selector .link[data-state]'));
    eq('UI-WEB-370 UI-WEB-371 check judges the declaration of a sample that no instance uses: the finding is at the sample, the run exits 1 with no OK line', `1 ${want}`, sum(await exec(root, 'check')));
    eq('UI-WEB-370 UI-WEB-371 check --release prints the same line', `1 ${want}`, sum(await exec(root, 'check', '--release')));
    eq('UI-WEB-371 the sample is the file of the line, whatever the check of it before and after', LINK_DECLARES('data-state'), read(root, SAMPLE('link')));

    // the control: the same declaration of a name nothing reads is clean, and nothing is counted for the sample
    const clean = project({ [SAMPLE('link')]: LINK_DECLARES('href') }, css);
    eq('UI-WEB-370 UI-WEB-371 a declaration of a name that no stylesheet reads is no finding, and the OK line counts no sample (K and S are instances)', '0 ui-web-embed: OK (0 checked, 0 unmarked)', sum(await exec(clean, 'check')));
    const alone = project({ [SAMPLE('link')]: LINK_DECLARES('href'), [PAGE]: page(INSTANCE) }, css);
    eq('UI-WEB-162 UI-WEB-371 with an instance, K is the instances compared and the sample judged clean is in neither count', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(alone, 'check')));
  }

  // ---- UI-WEB-371: the line is at the start tag of the element that carries the first refused declaration, one line for each state -------------------
  {
    const sample = '<a data-ds="DS-LINK@1" class="link" href="#" data-ds-attr="href">\n  <b>Go</b>\n  <span data-ds-attr="data-state">x</span>\n  <i data-ds-attr="data-state">y</i>\n</a>\n';
    const css = { link: SC('.link [data-state] { }') };
    const root = project({ [SAMPLE('link')]: sample }, css);
    const reason = READ('data-state', 'DS-LINK', CSS('link'), 'selector .link [data-state]');
    // the second state names the same file, so two lines are printed; the line is that of the first refused element
    put(root, `${DIR('link')}/design/link.json`, { ...passport('DS-LINK', DIR('link'), ['default'], [CSS('link')]), states: [{ name: 'default', sample: SAMPLE('link') }, { name: 'hover', sample: SAMPLE('link') }] });
    eq('UI-WEB-371 the line is that of the start tag of the first refused declaration in document order, and one line is printed for each state that names the sample',
      `1 ${OWN(SAMPLE('link'), 3, 'DS-LINK', 'default', reason)}|${OWN(SAMPLE('link'), 3, 'DS-LINK', 'hover', reason)}`, sum(await exec(root, 'check')));

    // the findings sort together, in byte order, whatever kind they are
    const mixed = project({ [SAMPLE('link')]: LINK_DECLARES('data-state'), [PAGE]: page('<a data-ds="DS-LINK@1" class="link" data-ds-state="nosuch">Go</a>') }, { link: SC('.link[data-state] { }') });
    const lines = (await exec(mixed, 'check')).lines;
    eq('UI-WEB-162 UI-WEB-153 the line of a sample is sorted with the other findings by byte order', [...lines].sort().join('|'), lines.join('|'));
    check('UI-WEB-371 a finding of an instance and the finding of a sample are both printed', lines.length === 2 && lines.some((l) => l.includes(`${PAGE}:3 DS-LINK nosuch`)) && lines.some((l) => l.startsWith(`EMBED-SOURCE-UNPARSABLE ${SAMPLE('link')}:1 `)), lines.join('|'));
  }

  // ---- UI-WEB-371: an instance that reaches the same sample prints its own line as well --------------------------------------------------------------
  {
    const css = { link: SC('.link[data-state] { }') };
    const root = project({ [SAMPLE('link')]: LINK_DECLARES('data-state'), [PAGE]: page(INSTANCE) }, css);
    const reason = READ('data-state', 'DS-LINK', CSS('link'), 'selector .link[data-state]');
    eq('UI-WEB-371 UI-WEB-182 the instance prints its own line at the instance and the sample its own at the sample, and the two are not merged',
      `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', reason)}|EMBED-SOURCE-UNPARSABLE ${PAGE}:3 DS-LINK default ${SAMPLE('link')} ${reason}`, sum(await exec(root, 'check')));
  }

  // ---- UI-WEB-372: --elements and --only narrow the instances, never the declarations of the samples ------------------------------------------------
  {
    const css = { link: SC('.link[data-state] { }') };
    const root = project({ [SAMPLE('link')]: LINK_DECLARES('data-state') }, css);
    const list = path.join(root, 'listed.txt');
    fs.writeFileSync(list, 'DS-BUTTON\n');
    const want = `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', READ('data-state', 'DS-LINK', CSS('link'), 'selector .link[data-state]'))}`;
    eq('UI-WEB-372 UI-WEB-163 --elements narrowed to another element still reports the declaration of the sample', want, sum(await exec(root, 'check', '--elements', list)));
    eq('UI-WEB-372 UI-WEB-163 with --release as well', want, sum(await exec(root, 'check', '--release', '--elements', list)));
    eq('UI-WEB-372 --only on another element still reports it', want, sum(await exec(root, 'check', '--only', 'DS-BUTTON')));
    eq('UI-WEB-372 --only on another state of the element still reports it', want, sum(await exec(root, 'check', '--only', 'DS-LINK:hover')));
    fs.writeFileSync(list, 'DS-NOPE\n');
    const bad = await exec(root, 'check', '--elements', list);
    eq('UI-WEB-372 UI-WEB-154 an element the palette lacks is exit 2 as before', 2, bad.code);
    const noState = await exec(root, 'check', '--only', 'DS-LINK:nosuch');
    eq('UI-WEB-372 UI-WEB-154 a state the element lacks is exit 2 as before', 2, noState.code);
  }

  // ---- UI-WEB-373: refresh reports it, exits 1, and never rewrites the sample, while the other instances are rewritten --------------------------------
  {
    const css = { link: SC('.link[data-state] { }') };
    const stale = '<button data-ds="DS-BUTTON@1" class="btn" data-ds-state="default">Old</button>';
    const root = project({ [SAMPLE('link')]: LINK_DECLARES('data-state'), [PAGE]: page(stale) }, css);
    const r = await exec(root, 'refresh');
    eq('UI-WEB-373 refresh prints the line of the sample and exits 1', `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', READ('data-state', 'DS-LINK', CSS('link'), 'selector .link[data-state]'))}`, sum(r));
    eq('UI-WEB-373 the sample is left byte for byte as it is', LINK_DECLARES('data-state'), read(root, SAMPLE('link')));
    eq('UI-WEB-373 the instances of other samples are still rewritten', page('<button data-ds="DS-BUTTON@1" class="btn" type="button" data-ds-state="default">Go</button>'), read(root, PAGE));
    const only = await exec(root, 'refresh', '--only', 'DS-BUTTON');
    eq('UI-WEB-373 refresh reports it whatever its --only', `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', READ('data-state', 'DS-LINK', CSS('link'), 'selector .link[data-state]'))}`, sum(only));
  }

  // ---- UI-WEB-247, UI-WEB-370: the declarations that belong to the element of the sample, and the causes that are no finding here ------------------------
  {
    const css = { link: SC('.link[data-state] { }') };
    // A declaration inside an instance in the sample belongs to that instance (UI-WEB-247): the stylesheet of the field reads data-state
    // for the field alone, the link may own it, and the sample of the field lists it on its nested link without being refused for it.
    const nested = project({
      [SAMPLE('link')]: '<a data-ds="DS-LINK@1" class="link" data-ds-attr="data-state">Go</a>\n',
      [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><a data-ds="DS-LINK@1" class="link" data-ds-state="default" data-ds-attr="data-state" data-state="x">Go</a></label>\n',
    }, { field: SC('.field[data-state] { }', 'DS-FIELD') });
    eq('UI-WEB-370 UI-WEB-247 a declaration inside an instance in the sample belongs to that instance, so the sample of the element around it is not refused for it', '0 ui-web-embed: OK (1 checked, 0 unmarked)', sum(await exec(nested, 'check')));
    const own = project({ [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field" data-ds-attr="data-state"></label>\n' }, { field: SC('.field[data-state] { }', 'DS-FIELD') });
    eq('UI-WEB-370 UI-WEB-247 the same name declared by the sample of the field itself is refused (the control of the case above)', `1 ${OWN(SAMPLE('field'), 1, 'DS-FIELD', 'default', READ('data-state', 'DS-FIELD', CSS('field'), 'selector .field[data-state]'))}`, sum(await exec(own, 'check')));
    // A name that the stylesheet of the NESTED element reads: the outer sample does not judge it (it belongs to the nested instance), and the
    // sample of the nested element, judged on its own, is refused for it.
    const inner = project({
      [SAMPLE('link')]: LINK_DECLARES('data-state'),
      [SAMPLE('field')]: '<label data-ds="DS-FIELD@1" class="field"><a data-ds="DS-LINK@1" class="link" data-ds-state="default" data-ds-attr="data-state" data-state="x">Go</a></label>\n',
    }, css);
    const innerLines = (await exec(inner, 'check')).lines;
    check('UI-WEB-370 UI-WEB-247 a nested instance that declares a name its own element reads is not reported by the judgement of the outer sample', !innerLines.some((l) => l.startsWith(`EMBED-SOURCE-UNPARSABLE ${SAMPLE('field')}:1 DS-FIELD `)), innerLines.join('|'));
    check('UI-WEB-370 UI-WEB-247 and is reported when the sample of the nested element is judged, at that sample', innerLines.includes(OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', READ('data-state', 'DS-LINK', CSS('link'), 'selector .link[data-state]'))), innerLines.join('|'));
    // a declaration that breaks only UI-WEB-247 is no finding of this judgement
    const malformed = project({ [SAMPLE('link')]: LINK_DECLARES('Href'), [SAMPLE('btn')]: '<button data-ds="DS-BUTTON@1" class="btn" data-ds-attr="type type">Go</button>\n' }, css);
    eq('UI-WEB-370 a declaration that breaks UI-WEB-247 without being refused by UI-WEB-248 is no finding with no instance', '0 ui-web-embed: OK (0 checked, 0 unmarked)', sum(await exec(malformed, 'check')));
    // a sample that cannot be used (its root has no end tag) is no finding of this judgement either; a missing file is a malformed palette
    const unclosed = project({ [SAMPLE('link')]: LINK_DECLARES('data-state') }, css);
    put(unclosed, SAMPLE('btn'), '<button data-ds="DS-BUTTON@1" class="btn" data-ds-attr="data-state">Go\n');
    const m = (await exec(unclosed, 'check')).lines;
    check('UI-WEB-370 a sample whose root has no end tag is no finding of the sample judgement, and the one that is refused is the only line', m.length === 1 && m[0].startsWith(`EMBED-SOURCE-UNPARSABLE ${SAMPLE('link')}:1 DS-LINK default`), m.join('|'));
    // the reasons are those of UI-WEB-264: a name refused by itself, and stylesheets that cannot be read
    const denied = project({ [SAMPLE('link')]: LINK_DECLARES('class') });
    eq('UI-WEB-248 UI-WEB-264 a name refused by itself is refused with no instance, with the reason of the instance', `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', 'owned attribute "class" is refused for DS-LINK: class is never owned by an instance')}`, sum(await exec(denied, 'check')));
    const broken = project({ [SAMPLE('link')]: LINK_DECLARES('href') }, { btn: '.btn { color: red;\n' });
    eq('UI-WEB-249 UI-WEB-264 a stylesheet that cannot be parsed leaves the declaration of a sample unverifiable, with no instance', `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', 'owned attribute "href" cannot be verified for DS-LINK: a stylesheet of the palette cannot be read or parsed')}`, sum(await exec(broken, 'check')));
    // the stylesheet of another element blocks a name for a sample when its read is global (UI-WEB-261)
    const global = project({ [SAMPLE('link')]: LINK_DECLARES('data-state') }, { btn: '[data-state] { }\n' });
    eq('UI-WEB-261 a global read in the stylesheet of another element blocks the name for the sample with no instance', `1 ${OWN(SAMPLE('link'), 1, 'DS-LINK', 'default', READ('data-state', 'DS-LINK', CSS('btn'), 'selector [data-state]'))}`, sum(await exec(global, 'check')));
    // a name read only by a local read of another element's stylesheet blocks nothing for this element
    const localOther = project({ [SAMPLE('link')]: LINK_DECLARES('data-state') }, { btn: SC('.btn[data-state] { }', 'DS-BUTTON') });
    eq('UI-WEB-261 a local read of the stylesheet of another element blocks nothing for this one', '0 ui-web-embed: OK (0 checked, 0 unmarked)', sum(await exec(localOther, 'check')));
  }

  // ---- UI-WEB-374: each stylesheet is read once per run, and none when no sample holds data-ds-attr -------------------------------------------------
  {
    const readsOf = async (root, command) => {
      const counts = new Map();
      const real = fs.readFileSync;
      fs.readFileSync = function patched(file, ...rest) {
        if (typeof file === 'string' && file.endsWith('.css')) counts.set(file, (counts.get(file) || 0) + 1);
        return real.call(this, file, ...rest);
      };
      try {
        await exec(root, command);
      } finally {
        fs.readFileSync = real;
      }
      return counts;
    };
    const css = { link: SC('.link[data-state] { }') };
    const many = project({
      [SAMPLE('link')]: LINK_DECLARES('data-state'), [SAMPLE('link', 'hover')]: LINK_DECLARES('data-state'),
      [SAMPLE('btn')]: '<button data-ds="DS-BUTTON@1" class="btn" data-ds-attr="data-x data-y">Go</button>\n',
      [PAGE]: page(INSTANCE, INSTANCE),
    }, css);
    for (const command of ['check', 'refresh']) {
      const counts = await readsOf(many, command);
      eq(`UI-WEB-374 ${command} reads the four stylesheets of the palette`, 4, counts.size);
      eq(`UI-WEB-374 ${command} reads each stylesheet once, whatever the samples, states, declarations and instances`, '1', [...new Set(counts.values())].join(','));
    }
    const none = project({ [PAGE]: page(INSTANCE) }, css);
    eq('UI-WEB-374 UI-WEB-249 a run in which no sample holds data-ds-attr reads no stylesheet', 0, (await readsOf(none, 'check')).size);
    eq('UI-WEB-374 UI-WEB-249 nor does a refresh', 0, (await readsOf(none, 'refresh')).size);
  }

  // ---- UI-WEB-248, UI-WEB-250, UI-WEB-261: the selector shapes that block a declaration, with an instance of the element ------------------------------
  {
    const SHAPES = [
      ['UI-WEB-250 :where(:scope)[attr] .descendant reads the attribute of the root', ':where(:scope)[data-x=\'a\'] .x-name { }', 'data-x'],
      ['UI-WEB-250 :where(:scope)[attr] .descendant > span:first-child reads it too', ':where(:scope)[data-x=\'a\'] .x-name > span:first-child { }', 'data-x'],
      ['UI-WEB-250 :scope[attr] > .child inside @supports reads it', '@supports (display: grid) { :scope[data-y=\'open\'] > .x-pop { } }', 'data-y'],
      ['UI-WEB-250 :scope[attr] > .child inside @supports not reads it', '@supports not (display: grid) { :scope[data-y=\'open\'] > .x-pop { } }', 'data-y'],
    ];
    for (const [label, rule, name] of SHAPES) {
      const root = project({ [SAMPLE('link')]: LINK_DECLARES(name), [PAGE]: page(INSTANCE) }, { link: SC(rule) });
      const lines = (await exec(root, 'check')).lines;
      check(`${label}: the instance is refused as the sample is`, lines.length === 2 && lines.every((l) => l.startsWith('EMBED-SOURCE-UNPARSABLE ') && l.includes(` DS-LINK default ${SAMPLE('link')} owned attribute "${name}" is read for DS-LINK by ${CSS('link')}`)) && lines.some((l) => l.startsWith(`EMBED-SOURCE-UNPARSABLE ${PAGE}:3 `)) && lines.some((l) => l.startsWith(`EMBED-SOURCE-UNPARSABLE ${SAMPLE('link')}:1 `)), lines.join('|'));
      const code = (await exec(root, 'refresh')).code;
      eq(`${label}: refresh refuses it too`, 1, code);
    }
  }

  finish('ui-web-embed samples without an instance (check and refresh judge the data-ds-attr declarations of every state sample of every palette element: the line at the sample, one for each state, sorted with the findings, no count in the summary, --elements and --only never narrowing it, refresh never rewriting a sample, the stylesheets read once and none without a declaration, the selector shapes of a root read through :where(:scope) and @supports)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
