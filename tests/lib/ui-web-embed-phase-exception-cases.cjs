// tests/lib/ui-web-embed-phase-exception-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the sample that the line of an unexpected
// exception names (fact UI-WEB-613) in each phase of `check`, `refresh` and `convert`. A preloaded module makes one function of a module of the
// tool throw when it is called from a given function for a given sample, told by a marker word in it; the line must name the file, the element and
// the state that the phase was working on, not those of an earlier or a later unit. Node core only.

'use strict';

const path = require('path');
const cp = require('child_process');
const { eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const TOOLING = path.join(fx.repo, 'stack', 'ui-web', 'tooling');
const TOOL = path.join(TOOLING, 'ui-web-embed.cjs');

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name, state = 'default') => `${DIR(name)}/design/samples/${state}.html`;
const SCREEN = 'src/features/main/screens/home/design/samples/default.html';

function project(elements, screen = null) {
  const root = tmp('ui-web-embed-phase');
  for (const [name, { id, samples, extra }] of Object.entries(elements)) {
    const states = Object.keys(samples).map((s) => ({ name: s, sample: SAMPLE(name, s) }));
    put(root, `${DIR(name)}/design/${name}.json`, { level: 'base', id, version: 1, sizes: [], variants: [], states, events: [], textSlots: [], styles: [`${DIR(name)}/design/${name}.css`], ...extra });
    put(root, `${DIR(name)}/design/${name}.css`, '');
    for (const [state, text] of Object.entries(samples)) put(root, SAMPLE(name, state), text);
  }
  if (screen !== null) {
    put(root, 'src/features/main/screens/home/design/home.json', { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-BADGE'], states: [{ name: 'default', sample: SCREEN }] });
    put(root, SCREEN, screen);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}

const hooks = tmp('ui-web-embed-phase-hooks');
// `BOOM` is "<module>|<function>|<caller>|<marker>|<calls to let pass>": the call of the function whose stack names the caller and whose text holds
// the marker throws, after that many such calls have passed.
put(hooks, 'boom.cjs', `const [mod, name, caller, marker, skip] = process.env.BOOM.split('|');
const real = require(${JSON.stringify(TOOLING)} + '/' + mod);
const fn = real[name];
let left = Number(skip);
Error.stackTraceLimit = 80;
const textOf = (a) => (typeof a === 'string' ? a : a !== null && typeof a === 'object' && typeof a.T === 'string' ? a.T : '');
real[name] = (...args) => {
  if (args.some((a) => textOf(a).includes(marker)) && new RegExp('at (async )?(Object\\\\.)?' + caller + ' ').test(new Error().stack) && left-- <= 0) throw new Error('injected');
  return fn(...args);
};
`);

const panel = (mark, inner = '') => `<div data-ds="DS-BADGE@1" class="badge ${mark}"><b>${inner || mark}</b></div>\n`;
const BADGE = { id: 'DS-BADGE', samples: { default: panel('m-default', 'New'), soft: panel('m-soft', 'Soft') } };
const copyOf = (mark, inner, extra = '') => `<div data-ds="DS-BADGE@1" class="badge ${mark}"${extra}><b>${inner}</b></div>`;
const PAGE = (inner, mark = 'm-page') => ({ id: 'DS-PAGE', samples: { default: `<main data-ds="DS-PAGE@1" class="${mark}">\n${inner}\n</main>\n` } });
const instance = copyOf('m-default', 'New', ' data-ds-state="default"');

const at = {
  page: `${SAMPLE('page')} DS-PAGE default`,
  badgeDefault: `${SAMPLE('badge')} DS-BADGE default`,
  badgeSoft: `${SAMPLE('badge', 'soft')} DS-BADGE soft`,
};

function phase(what, command, root, module, name, caller, marker, where, skip = 0) {
  const r = cp.spawnSync(process.execPath, ['-r', path.join(hooks, 'boom.cjs'), TOOL, command, '--root', root], { encoding: 'utf8', env: { ...process.env, BOOM: [module, name, caller, marker, skip].join('|') } });
  eq(`UI-WEB-613 ${command}, ${what}: exit 3 and the line names the unit in work`, `3|ui-web-embed: unexpected exception while working on ${where}: injected`, `${r.status}|${r.stderr.split('\n')[0]}`);
}

const plain = () => project({ badge: BADGE, page: PAGE(instance) });
const MARKUP = 'ui-web-markup.cjs';

// ---- the judging of check and refresh ----------------------------------------------------------------------------------------------------------
for (const command of ['check', 'refresh']) {
  phase('the scan of the classes of a state sample', command, plain(), 'ui-web-class-ownership.cjs', 'scanSample', 'scanOf', 'm-soft', at.badgeSoft);
  phase('the build of the source of a state', command, plain(), MARKUP, 'elements', 'readSource', 'm-soft', at.badgeSoft);
  phase('the judging of an instance', command, plain(), MARKUP, 'lineOf', 'judgeInstance', 'm-page', `${SAMPLE('page')} DS-BADGE default`);
  phase('the declarations of a state sample', command, project({ badge: { id: 'DS-BADGE', samples: { default: panel('m-default'), soft: '<div data-ds="DS-BADGE@1" class="m-soft" data-ds-attr="class">x</div>\n' } } }), MARKUP, 'lineOf', 'sampleDeclarationFindings', 'm-soft', at.badgeSoft);
  phase('the closed slots of a sample', command, project({ badge: { id: 'DS-BADGE', samples: { default: panel('m-default'), soft: '<div data-ds="DS-BADGE@1" class="m-soft" data-ds-closed-slot="x" data-ds-slot="x">x</div>\n' } } }), MARKUP, 'lineOf', 'closedSlotFindings', 'm-soft', at.badgeSoft);
  phase('the node slots of a state sample', command, project({ dot: { id: 'DS-DOT', samples: { default: '<i data-ds="DS-DOT@1">.</i>\n' } }, badge: { id: 'DS-BADGE', samples: { default: panel('m-default'), soft: '<div data-ds="DS-BADGE@1" class="m-soft"><p data-ds-slot="x">a</p><i data-ds="DS-DOT@1" data-ds-state="default" data-ds-slot="x">.</i></div>\n' } } }), MARKUP, 'lineOf', 'nodeSlotFindings', 'm-soft', at.badgeSoft);
  phase('the root tags of a state sample', command, project({ badge: { id: 'DS-BADGE', extra: { ownedTags: ['div'] }, samples: { default: panel('m-default'), soft: '<span data-ds="DS-BADGE@1" class="m-soft">x</span>\n' } } }), MARKUP, 'lineOf', 'sampleTagFindings', 'm-soft', at.badgeSoft);
  const same = () => project({ badge: { id: 'DS-BADGE', samples: { default: panel('m-same', 'x'), soft: panel('m-same', 'x') } } });
  phase('the neutral form of the second state', command, same(), MARKUP, 'applyEdits', 'stateIndistinctFindings', 'm-same', at.badgeSoft, 1);
  phase('the neutral form of the first state of a pair', command, same(), MARKUP, 'applyEdits', 'against', 'm-same', at.badgeDefault);
  phase('the line of a pair', command, same(), MARKUP, 'lineOf', 'stateIndistinctFindings', 'm-same', at.badgeSoft);
  phase('the judging of a screen', command, project({ badge: BADGE }, `<main class="m-screen">${instance}</main>\n`), MARKUP, 'lineOf', 'judgeInstance', 'm-screen', `${SCREEN} DS-BADGE default`);
}

// ---- convert ------------------------------------------------------------------------------------------------------------------------------------
// Two copies, each a copy of one state but for its text: the inference marks both state samples.
const copies = () => project({ badge: BADGE, page: PAGE(`${copyOf('m-default', 'Other')}\n${copyOf('m-soft', 'Else')}`) });
phase('the judging of a copy', 'convert', copies(), MARKUP, 'applyEdits', 'findingsAt', 'Other', `${SAMPLE('page')} DS-BADGE`);
// The line of the mark of the first state, after the places of both were read.
phase('the writing of the marks of the first of two states', 'convert', copies(), MARKUP, 'elements', 'asRead', 'm-default"><b>New', at.badgeDefault);
phase('the pairing of the states for a mark', 'convert', copies(), 'ui-web-embed-compose.cjs', 'pairedElements', 'pairOf', 'm-default', at.badgeDefault);
phase('the insertion of the marks', 'convert', copies(), MARKUP, 'applyEdits', 'inferPass', 'm-soft"><b>Soft', at.badgeSoft);
phase('the reading of the converted texts', 'convert', copies(), MARKUP, 'elements', 'checkTree', 'data-ds-state', at.page);
phase('the check of the converted texts', 'convert', copies(), MARKUP, 'lineOf', 'judgeInstance', 'm-page', `${SAMPLE('page')} DS-BADGE default`);
// A state sample that is no source is read as written for the names it holds.
phase('the reading of a sample that is no source', 'convert', project({
  badge: { id: 'DS-BADGE', samples: { default: panel('m-default', 'New'), soft: '<div data-ds="DS-BADGE@1" class="badge m-soft"><b data-ds-text="NO">x</b></div>\n' } },
  page: PAGE(copyOf('m-default', 'Other')),
}), MARKUP, 'elements', 'writtenSample', 'm-soft', at.badgeSoft);

finish('the sample named by the line of an unexpected exception in each phase of check, refresh and convert (UI-WEB-613)');
