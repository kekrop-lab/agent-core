// tests/lib/ui-clipped-ignored-cases.cjs — the cases of tests/ui-web-class-ownership.test.sh for the readers of the passport that ignore a
// well-formed `clipped` (facts UI-PAL-4, UI-PAL-28, UI-PAL-30, UI-WEB-558): only the web class-ownership check reads the key, so the linkage check
// and map, the board and the embed command give the same output on a project with the key and on the same project without it. The project is the
// fixture of tests/lib/ui-board-fixture.cjs (ten entities in neutral names), built twice; the second has a `clipped` list on a base element and on
// a block, one entry current and one that names no rule, since only the class-ownership check judges that. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const repo = path.resolve(__dirname, '..', '..');
const LINKAGE = path.join(repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs');
const BOARD = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const EMBED = path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs');
const OWNERSHIP = path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-class-ownership.cjs');

const LIST = [{ selector: '.button', reason: 'the label is cut on a narrow host' }, { selector: '.nothing-here', reason: 'names no rule at all' }];
// The passports that carry the key in the second project: a base element and a block, one with an `extends`.
const WITH = [fx.ENT.button, fx.ENT.field, fx.ENT.wide];

function project(withKey) {
  const root = tmp(withKey ? 'ui-clipped-with' : 'ui-clipped-without');
  fx.build(root, 'web');
  if (withKey) {
    for (const e of WITH) {
      const file = path.join(root, ...`${e.dir}/design/${e.name}.json`.split('/'));
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      doc.clipped = LIST;
      fs.writeFileSync(file, JSON.stringify(doc, null, 2));
    }
  }
  return root;
}
const a = project(false);
const b = project(true);
const out = (root, script, args) => { const r = run(script, ['--root', root, ...args], { cwd: root }); return `${r.status}\n${r.stdout}\n${r.stderr}`; };

eq('UI-PAL-4 UI-PAL-28 the linkage map is the same with the key and without it', out(a, LINKAGE, ['map']), out(b, LINKAGE, ['map']));
eq('UI-PAL-4 UI-PAL-28 the linkage check is the same with the key and without it', out(a, LINKAGE, ['check']), out(b, LINKAGE, ['check']));
check('UI-PAL-4 the linkage map is not empty, so the comparison reads something', out(a, LINKAGE, ['map']).length > 100, out(a, LINKAGE, ['map']));
eq('UI-PAL-4 UI-PAL-28 the embed check is the same with the key and without it', out(a, EMBED, ['check']), out(b, EMBED, ['check']));
eq('UI-PAL-4 UI-PAL-28 the embed refresh is the same with the key and without it', out(a, EMBED, ['refresh']), out(b, EMBED, ['refresh']));

const FIXED_TIME = '2026-12-02T10:20:30Z';
const board = (root) => {
  const r = run(BOARD, ['--root', root, 'build', '--build-time', FIXED_TIME], { cwd: root });
  const files = {};
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(root, 'ui-board', rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child); else files[child] = fs.readFileSync(path.join(root, 'ui-board', child), 'latin1');
    }
  };
  visit('');
  return { status: r.status, stderr: r.stderr, files };
};
const ba = board(a);
const bb = board(b);
eq('UI-PAL-4 UI-PAL-28 the board builds with the key', '0', String(bb.status));
// The board copies the entity files, so the copy of a passport that holds the key differs by the key; every other file is the same.
const copied = new Set(WITH.map((e) => `files/${e.dir}/design/${e.name}.json`));
const same = (x) => JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k]) => !copied.has(k))));
check('UI-PAL-4 UI-PAL-28 the board of a project with the key is byte-identical to the board without it, file for file, but the copies of the passports', same(ba.files) === same(bb.files) && Object.keys(ba.files).length > 5 && Object.keys(ba.files).length === Object.keys(bb.files).length, `${Object.keys(ba.files).length} files`);
check('UI-PAL-4 the copy of a passport on the board is the passport as written, key included', [...copied].every((k) => bb.files[k].includes('"clipped"') && !ba.files[k].includes('"clipped"')));

// The one reader of the key does read it: the same project gives its stale entry there and nowhere else.
const own = run(OWNERSHIP, ['--root', b]);
check('UI-WEB-558 the class-ownership check is the one reader that reads the key: it reports the entries that name no rule', own.status === 1 && /^CLIPPED .*: selector "\.nothing-here" names no clipping rule/m.test(own.stdout), own.stdout);

finish('ui-clipped-ignored (the linkage check and map, the embed commands and the board give the same output with and without a well-formed `clipped`, and only the class-ownership check reads it)');
