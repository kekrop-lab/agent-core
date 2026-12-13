// tests/lib/ui-web-embed-own-in-fill-cases.cjs -- the cases of tests/ui-web-embed.test.sh for the own element of a sample that stands inside
// the slot fill of an instance of another element, a stage written as a palette instance, at any depth (fact UI-WEB-152, with UI-WEB-175): the
// own element is never judged as an instance or as an unmarked copy there, so `refresh` prints no EMBED-NO-STATE for it, while the stage
// instance stays an instance and is refreshed from the sample of its element, and an unmarked copy of the same element that is not the own
// element is still judged. The fixture is a project of neutral elements (a stage with one slot, a tile); no Storybook, no browser. The command
// runs in process. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const embed = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs'));
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));

const DIR = (name) => `src/ui/base/controls/${name}`;
const SAMPLE = (name) => `${DIR(name)}/design/samples/default.html`;
const STAGE_SAMPLE = '<div data-ds="DS-STAGE@1" class="stage"><div class="stage__body" data-ds-slot="content">Empty</div></div>\n';
const stage = (body) => `<div data-ds="DS-STAGE@1" class="stage" data-ds-state="default"><div class="stage__body" data-ds-slot="content">${body}</div></div>`;
const OWN = '<span data-ds="DS-TILE@1" class="tile">T</span>';
const COPY = '<span data-ds="DS-TILE@1" class="tile">T</span>';

function passport(id, dir) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }], events: [], textSlots: [], styles: [`${dir}/design/${path.basename(dir)}.css`] };
}

function project(tileSample) {
  const root = tmp('ui-web-embed-own-in-fill');
  const samples = { stage: STAGE_SAMPLE, tile: tileSample };
  for (const [dir, text] of Object.entries(samples)) {
    put(root, `${DIR(dir)}/design/${dir}.json`, passport(`DS-${dir.toUpperCase()}`, DIR(dir)));
    put(root, `${DIR(dir)}/design/${dir}.css`, `.${dir} { }\n`);
    put(root, SAMPLE(dir), text);
  }
  put(root, '.claude/ui-web.json', {});
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
async function exec(root, command, only) {
  try {
    const r = await embed.run(embed.parseArgs([command, '--root', root, ...(only ? ['--only', only] : [])]));
    return { code: r.code, lines: r.lines };
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, lines: [e.message] };
    throw e;
  }
}
const noState = (r, id) => r.lines.filter((l) => l.startsWith('EMBED-NO-STATE') && l.endsWith(` ${id}`));

(async () => {
  const TILE = SAMPLE('tile');
  const cases = [
    ['the fill of a stage instance', `${stage(`\n${OWN}\n`)}\n`],
    ['the fill of a stage instance nested two instances deep', `${stage(`\n${stage(`\n${OWN}\n`)}\n`)}\n`],
  ];
  for (const [label, text] of cases) {
    for (const only of [undefined, 'DS-TILE']) {
      const root = project(text);
      const r = await exec(root, 'refresh', only);
      eq(`UI-WEB-152 refresh${only ? ' --only' : ''} prints no EMBED-NO-STATE for the own element in ${label}`, '', noState(r, 'DS-TILE').join('|'));
      if (only === undefined) {
        // The stage instance stays an instance: its fill is kept and the rest is written from the sample of its element.
        const after = read(root, TILE);
        check(`UI-WEB-152 UI-WEB-175 the stage instance in ${label} is still refreshed, with the own element kept in its fill`, after.includes(OWN) && after.includes('data-ds-slot="content"'), after);
        await exec(root, 'refresh');
        eq(`UI-WEB-152 a second refresh in ${label} changes nothing`, after, read(root, TILE));
      }
    }
  }

  // The control: an unmarked copy of the element that is not its own element, in the same fill, is still judged.
  const control = project(`${stage(`\n${OWN}\n${COPY}\n`)}\n`);
  const c = await exec(control, 'refresh');
  eq('UI-WEB-152 an unmarked copy that is not the own element, in the same fill, still reports one EMBED-NO-STATE at its line', `EMBED-NO-STATE ${TILE}:3 DS-TILE`, noState(c, 'DS-TILE').join('|'));

  finish('ui-web embed own element in a fill (the own element of a sample inside the slot fill of a stage instance, one and two deep, is no unmarked copy; a copy of it that is not the own element still is)');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
