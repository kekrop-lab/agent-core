// tests/lib/ui-web-fixture.cjs — the fixture project shared by the screenshot and CI cases of stack/ui-web:
// a palette of three base elements, each in its entity folder with passport, stylesheet and samples, a style layer, components with story files, the configs, a built
// "Storybook" for the fake renderer (tests/lib/fake-renderer.cjs), and git helpers (identity inline, no
// global config read or written). Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { tmp, put } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) copyDir(path.join(from, e.name), path.join(to, e.name));
    else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
  }
}

function git(root, ...args) {
  const r = cp.spawnSync('git', ['-C', root, '-c', 'core.autocrlf=false', ...args], {
    encoding: 'utf8',
    env: Object.assign({}, process.env, {
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
    }),
  });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}
function commitAll(root, message) {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
}

// The entity folder of a base element of the fixture (the per-entity layout).
const entityDir = (lower) => `src/ui/base/controls/${lower}`;

function spec(id, lower, states) {
  return {
    level: 'base', id, version: 1, sizes: [], variants: [],
    states: states.map(([name]) => ({ name, sample: `${entityDir(lower)}/design/samples/${name}.html` })),
    events: [], textSlots: [], styles: [`${entityDir(lower)}/design/${lower}.css`],
  };
}

// [element, lower-case name, [[state, colour]...]]
const ELEMENTS = [
  ['DS-BTN', 'btn', [['default', '255,0,0'], ['hover', '200,0,0']]],
  ['DS-CARD', 'card', [['default', '0,255,0']]],
  ['DS-LONE', 'lone', [['default', '0,0,255']]],
];

// The tree, without git. `layer` copies the layer into .claude/stack (the CI job runs the vendored copy).
function project(options) {
  const o = options || {};
  const root = tmp('ui-web-project');
  for (const [id, lower, states] of ELEMENTS) {
    put(root, `${entityDir(lower)}/design/${lower}.json`, spec(id, lower, states));
    put(root, `${entityDir(lower)}/design/${lower}.css`, `.${lower} { }\n`);
    for (const [name, colour] of states) {
      put(root, `${entityDir(lower)}/design/samples/${name}.html`, `<!doctype html><p>outside</p><div data-ds="${id}@1" data-fake="${colour}">${name}</div>\n`);
    }
  }
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  put(root, 'src/btn/btn.stories.tsx', '// implements DS-BTN@1\nexport default {};\n');
  put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn;\n");
  put(root, 'src/card/card.stories.tsx', 'export default {};\n');
  put(root, 'design/style/reset.css', '* { }\n');
  put(root, 'design/style/unlisted.css', '.x { }\n');
  put(root, 'design/tokens/t.json', { a: { $value: '1' } });
  put(root, 'README.md', 'readme\n');
  put(root, '.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'], globalBase: ['design/style/reset.css'] });
  put(root, '.claude/ui-web.json', { viewport: '640x480' });
  if (o.layer) {
    copyDir(path.join(repo, 'stack', 'ui-web'), path.join(root, '.claude', 'stack', 'ui-web'));
    copyDir(path.join(repo, 'stack', 'ui'), path.join(root, '.claude', 'stack', 'ui'));
  }
  return root;
}

// A built "Storybook" for the fake renderer: the index and one JSON per story. `overrides` replaces or
// removes (null) a story by id.
function storybook(root, overrides) {
  const stories = {
    'btn--default': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0' },
    'btn--hover': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hover', color: '200,0,0' },
    'btn--other': { importPath: './src/btn/btn.stories.tsx', ds: null, state: null, color: '1,1,1' },
    'card--default': { importPath: './src/card/card.stories.tsx', ds: 'DS-CARD', state: 'default', color: '0,255,0' },
  };
  for (const [id, v] of Object.entries(overrides || {})) {
    if (v === null) delete stories[id]; else stories[id] = Object.assign({}, stories[id], v);
  }
  const entries = {};
  for (const [id, s] of Object.entries(stories)) {
    entries[id] = { type: 'story', id, name: id, title: id, importPath: s.importPath };
    put(root, `storybook-static/${id}.story.json`, { ds: s.ds, screen: s.screen || null, state: s.state, color: s.color, geometry: s.geometry, geometryAt: s.geometryAt, fail: s.fail, screenColors: s.screenColors, hang: s.hang, hangAt: s.hangAt, hangOn: s.hangOn });
  }
  // a docs entry is not a story
  entries['btn--docs'] = { type: 'docs', id: 'btn--docs', name: 'Docs', title: 'btn', importPath: './src/btn/btn.stories.tsx' };
  put(root, 'storybook-static/index.json', { v: 5, entries });
}

// Writes the proposed baselines of a compare run (out/<ID>/<state>.png) into the design/baselines folder of the entity of each element.
function adopt(root, outDir) {
  for (const [id, lower] of ELEMENTS) {
    const from = path.join(outDir, id);
    if (fs.existsSync(from)) copyDir(from, path.join(root, ...entityDir(lower).split('/'), 'design', 'baselines'));
  }
}

module.exports = { entityDir, repo, copyDir, git, commitAll, project, storybook, adopt, ELEMENTS };
