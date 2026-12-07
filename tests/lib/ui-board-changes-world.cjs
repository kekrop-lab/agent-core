// tests/lib/ui-board-changes-world.cjs — the fixture of the cases of the changes page of the board (facts UI-BRD-90 to UI-BRD-98): a real git
// repository made in a scratch directory, with the web fixture of tests/lib/ui-board-fixture.cjs on the default branch `main`, every base element and
// block declaring its component, and a branch `mr` that changes ONE element. Neutral names only. Node core only, plus `git` on PATH.
//
//   icon (base, DS-ICON) is used by the block `summary`, which the screen `settings` uses (one screen through a block), and by the screen `lost`
//   directly; `settings` and `home` are the screens of the layout `main`. So the page of a change to the icon lists, in byte order of path:
//   main, home, lost, settings and the icon itself (CHANGED_BY_ICON), and lists no other element and not the block `summary`, whose component
//   does not compose the icon by an import.
//
//   world(options)       writes the repository, committed, on the branch `mr`; options.boardWidths is written to .claude/ui-web.json
//   gitIn(root, ...args) runs git in the repository with an inline identity

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { tmp, put } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');

const P = Object.fromEntries(Object.entries(fx.ENT).map(([k, e]) => [k, e.dir]));
// The entities the page of a change to the icon lists, in byte order of path (UI-BRD-91).
const CHANGED_BY_ICON = [P.main, P.home, P.lost, P.settings, P.icon].sort();
const ICON_COMPONENT = `${P.icon}/icon.component.ts`;

const GIT_ENV = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: path.join(__dirname, 'no-such-gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
});
function gitIn(cwd, ...args) {
  const r = cp.spawnSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV });
  if (r.error || r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${r.error ? r.error.message : r.stderr}`);
  return r.stdout.trim();
}
const commit = (root, message) => { gitIn(root, 'add', '-A'); gitIn(root, 'commit', '-q', '-m', message); };

function world(options) {
  const o = options || {};
  const root = tmp('ui-board-changes');
  gitIn(root, 'init', '-q', '-b', 'main');
  fx.build(root, 'web');
  // The linkage map joins an element to the components that declare it.
  for (const e of Object.values(fx.ENT)) {
    if (e.level !== 'base' && e.level !== 'block') continue;
    const file = path.join(root, ...`${e.dir}/${e.name}.component.ts`.split('/'));
    fs.writeFileSync(file, `// implements ${e.id}@1\n${fs.readFileSync(file, 'utf8')}`);
  }
  // The screen `lost` uses the icon directly.
  put(root, `${P.lost}/lost.component.ts`, "import { Component } from '@angular/core';\n\n@Component({\n  selector: 'app-lost',\n  template: `\n<div>\n<ds-icon></ds-icon>\n</div>`,\n})\nexport class LostComponent {}\n");
  const config = { viewport: '640x480' };
  if (o.boardWidths) config.boardWidths = o.boardWidths;
  put(root, '.claude/ui-web.json', config);
  commit(root, 'base');
  gitIn(root, 'checkout', '-q', '-b', 'mr');
  put(root, ICON_COMPONENT, `${fs.readFileSync(path.join(root, ...ICON_COMPONENT.split('/')), 'utf8')}// the icon changed on the branch\n`);
  commit(root, 'change the icon');
  return root;
}

module.exports = { world, gitIn, commit, P, CHANGED_BY_ICON, ICON_COMPONENT };
