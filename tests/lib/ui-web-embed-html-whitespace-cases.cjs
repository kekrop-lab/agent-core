// tests/lib/ui-web-embed-html-whitespace-cases.cjs - the cases of tests/ui-web-embed.test.sh for the white space of HTML in the marks and the
// classes of an instance (tooling/ui-web-embed.cjs, with the composer and the converter it loads). A mark list (`data-ds-text`), the `data-ds`
// value, `data-ds-state`, `data-ds-change` and the `class` of an instance are split and trimmed at a tab, a newline, a form feed, a carriage
// return and a space only: U+00A0 and the other Unicode spaces are characters of an entry, of an id, of a state and of a class, as a browser
// reads the attribute. The fixture is two neutral elements, a button and a page; no Storybook, no browser. The command runs in process.
// Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { eq, tmp, put, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const embed = require(path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));

const NBSP = '\u00a0';
const DIR = (n) => `src/ui/base/controls/${n}`;
const SAMPLE = (n) => `${DIR(n)}/design/samples/default.html`;
const PAGE = SAMPLE('page');
const BUTTON = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-text="label hint@title">Go</button>\n';

const ZONE = '<section data-ds="DS-ZONE@1" class="zone"><h2 data-ds-text="title">Z</h2><div class="zb" data-ds-slot="body"><p>empty</p></div></section>\n';

// A page with one line, `inner`, as its third line; `version` is the current version of the button.
function project(inner, version = 1, zone = ZONE) {
  const root = tmp('ui-web-embed-html-whitespace');
  for (const [n, id, html] of [['btn', 'DS-BUTTON', BUTTON], ['zone', 'DS-ZONE', zone], ['page', 'DS-PAGE', `<main data-ds="DS-PAGE@1" class="page">\n  <div class="page__row">row</div>\n  ${inner}\n</main>\n`]]) {
    put(root, `${DIR(n)}/design/${n}.json`, { level: 'base', id, version: n === 'btn' ? version : 1, sizes: [], variants: [], states: [{ name: 'default', sample: SAMPLE(n) }], events: [], textSlots: [], styles: [`${DIR(n)}/design/${n}.css`] });
    put(root, `${DIR(n)}/design/${n}.css`, `.${n} { }\n`);
    put(root, SAMPLE(n), html);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}
const read = (root) => fs.readFileSync(path.join(root, ...PAGE.split('/')), 'utf8');
async function lines(root, command = 'refresh') {
  const r = await embed.refresh(embed.parseArgs([command, '--root', root]));
  return r.lines.join('|');
}
const at = `${PAGE}:3`;
const button = (attrs) => `<button data-ds="DS-BUTTON@1" ${attrs}>x</button>`;

(async () => {
  // a mark list: an HTML white space separates the entries, U+00A0 is a character of one entry
  eq('a space in data-ds-text separates two entries: the first is marked in the sample, the second has no target', `EMBED-NO-TARGET ${at} DS-BUTTON default hint@title`,
    await lines(project(button('data-ds-state="default" data-ds-text="label hint@title"'))));
  eq('a tab in data-ds-text separates two entries (control)', `EMBED-NO-TARGET ${at} DS-BUTTON default hint@title`,
    await lines(project(button('data-ds-state="default" data-ds-text="label\thint@title"'))));
  eq('U+00A0 in data-ds-text is a character of one entry: the entry `label<NBSP>hint@title` has no target', `EMBED-NO-TARGET ${at} DS-BUTTON default label${NBSP}hint@title`,
    await lines(project(button(`data-ds-state="default" data-ds-text="label${NBSP}hint@title"`))));

  // the state of an instance
  eq('U+00A0 after a state name is part of the name: the state is not the default one', `EMBED-UNKNOWN-STATE ${at} DS-BUTTON default${NBSP}`,
    await lines(project(button(`data-ds-state="default${NBSP}"`))));
  eq('a tab after a state name is no part of it (control)', 'ui-web-embed: OK (1 refreshed, 0 unchanged)', await lines(project(button('data-ds-state="default\t"'))));

  // the id of an instance
  eq('U+00A0 before the id of an instance is part of it: the element is not in the palette', `EMBED-UNKNOWN-ELEMENT ${at} ${NBSP}DS-BUTTON default`,
    await lines(project(`<button data-ds="${NBSP}DS-BUTTON@1" data-ds-state="default">x</button>`)));
  const tab = project('<button data-ds="\tDS-BUTTON@1" data-ds-state="default">x</button>');
  eq('a tab before the id of an instance is no part of it (control)', 'ui-web-embed: OK (1 refreshed, 0 unchanged)', await lines(tab));

  // the class of an instance: one class with U+00A0 in it is one stray class, two with a space are two
  eq('U+00A0 inside the class of an instance is a character of one class', `EMBED-STRAY-CLASS ${at} DS-BUTTON default a${NBSP}b`,
    await lines(project(button('class="a\u00a0b" data-ds-state="default"'))));
  eq('a space between the classes of an instance makes two (control)', `EMBED-STRAY-CLASS ${at} DS-BUTTON default a|EMBED-STRAY-CLASS ${at} DS-BUTTON default b`,
    await lines(project(button('class="a b" data-ds-state="default"'))));

  // a change list: U+00A0 is a change, a space is none
  eq('U+00A0 in data-ds-change is a change, not an empty one: the instance is an extension', `EMBED-EXTENSION ${at} DS-BUTTON|ui-web-embed: OK (0 refreshed, 1 unchanged)`,
    await lines(project(button(`data-ds-state="default" data-ds-change="${NBSP}"`))));
  eq('a space in data-ds-change is no change (control)', 'ui-web-embed: OK (1 refreshed, 0 unchanged)', await lines(project(button('data-ds-state="default" data-ds-change=" "'))));

  // a slot fill: the name of a fill is trimmed of HTML white space only
  eq('U+00A0 before the name of a slot fill is part of the name: the zone has no such slot', `EMBED-NO-SLOT ${at} DS-ZONE default ${NBSP}body`,
    await lines(project(`<section data-ds="DS-ZONE@1" data-ds-state="default"><div data-ds-slot="${NBSP}body"><b>fill</b></div></section>`)));
  eq('a tab before the name of a slot fill is no part of it (control)', 'ui-web-embed: OK (1 refreshed, 0 unchanged)',
    await lines(project('<section data-ds="DS-ZONE@1" data-ds-state="default"><div data-ds-slot="\tbody"><b>fill</b></div></section>')));

  // the slot mark of the sample of an element: its name is trimmed of HTML white space only, and U+00A0 is no character of a name
  const withSlot = (name) => ZONE.replace('data-ds-slot="body"', `data-ds-slot="${name}"`);
  const zoneInstance = '<section data-ds="DS-ZONE@1" data-ds-state="default"></section>';
  eq('U+00A0 before the name of a slot mark in a sample is part of the name, which is no valid name: the sample is refused',
    `EMBED-SOURCE-UNPARSABLE ${at} DS-ZONE default ${DIR('zone')}/design/samples/default.html mark rule broken: slot "${NBSP}body" is not a unique name on an element with an end tag`,
    await lines(project(zoneInstance, 1, withSlot(`${NBSP}body`))));
  eq('a tab before the name of a slot mark in a sample is trimmed (control)', 'ui-web-embed: OK (1 refreshed, 0 unchanged)', await lines(project(zoneInstance, 1, withSlot('\tbody'))));

  // the version of an instance: an older plain integer is debt, a value that carries U+00A0 is no integer
  const stale = (tag) => `<button data-ds="${tag}" class="btn" data-ds-state="default" data-ds-text="label">x</button>`;
  eq('an older version followed by a tab is still debt (control)', `DEBT-EMBED-DRIFT ${at} DS-BUTTON@1 default, current version is 2|ui-web-embed: OK (1 checked, 0 unmarked)`,
    await lines(project(stale('DS-BUTTON@1\t'), 2), 'check'));
  eq('an older version followed by U+00A0 is no plain integer: the instance is drift', `EMBED-DRIFT ${at} DS-BUTTON default`, await lines(project(stale(`DS-BUTTON@1${NBSP}`), 2), 'check'));

  finish('ui-web-embed html white space (the entries of a mark list, the id, the state, the change list and the class of an instance, on HTML white space only)');
})();
