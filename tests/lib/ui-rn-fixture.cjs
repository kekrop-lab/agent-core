// tests/lib/ui-rn-fixture.cjs — the fixture project shared by the screenshot and CI cases of
// stack/ui-react-native: the palette of tests/lib/ui-web-fixture.cjs (three base elements, each in its entity folder) with `*.styles.ts` style
// files and `*.sample.tsx` samples whose root carries a `testID`, components with story files, the configs, and
// the git helpers (identity inline, no global config read or written). Node core only.

'use strict';

const path = require('path');
const { tmp, put } = require('./ui-assert.cjs');
const web = require('./ui-web-fixture.cjs');

const { repo, copyDir, git, commitAll, storybook, ELEMENTS, entityDir } = web;

function spec(id, lower, states) {
  return {
    level: 'base', id, version: 1, sizes: [], variants: [],
    states: states.map(([name]) => ({ name, sample: `${entityDir(lower)}/design/samples/${name}.sample.tsx` })),
    events: [], textSlots: [], styles: [`${entityDir(lower)}/design/${lower}.styles.ts`],
  };
}

// The tree, without git. `layer` copies the layers into .claude/stack (the CI job runs the vendored copy).
function project(options) {
  const o = options || {};
  const root = tmp('ui-rn-project');
  for (const [id, lower, states] of ELEMENTS) {
    put(root, `${entityDir(lower)}/design/${lower}.json`, spec(id, lower, states));
    put(root, `${entityDir(lower)}/design/${lower}.styles.ts`, "import { space2 } from './tokens';\nexport const root = { padding: space2 };\n");
    for (const [name, colour] of states) {
      put(root, `${entityDir(lower)}/design/samples/${name}.sample.tsx`, `export default () => <View style={s.root}><Text>outside</Text><View testID="${id}@1" data-fake="${colour}">{'${name}'}</View></View>;\n`);
    }
  }
  // a screen entity (the per-entity layout): its design subfolder holds the screen stylesheet the layout lint covers
  put(root, 'src/features/shop/screens/home/design/samples/default.sample.tsx', 'export default () => <View />;\n');
  put(root, 'src/features/shop/screens/home/design/home.styles.ts', 'export const root = { flex: 1 };\n');
  put(root, 'src/features/shop/screens/home/design/home.json', { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: 'src/features/shop/screens/home/design/samples/default.sample.tsx' }] });
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  put(root, 'src/btn/btn.stories.tsx', '// implements DS-BTN@1\nexport default {};\n');
  put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn;\n");
  put(root, 'src/card/card.stories.tsx', 'export default {};\n');
  put(root, 'design/style/reset.styles.ts', 'export const reset = {};\n');
  put(root, 'design/style/unlisted.styles.ts', 'export const x = {};\n');
  put(root, 'design/tokens/t.json', { a: { $value: '1', $type: 'number' } });
  put(root, 'README.md', 'readme\n');
  put(root, '.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'], globalBase: ['design/style/reset.styles.ts'] });
  put(root, '.claude/ui-react-native.json', { viewport: '640x480' });
  if (o.layer) {
    copyDir(path.join(repo, 'stack', 'ui-react-native'), path.join(root, '.claude', 'stack', 'ui-react-native'));
    copyDir(path.join(repo, 'stack', 'ui'), path.join(root, '.claude', 'stack', 'ui'));
  }
  return root;
}

// Writes the proposed baselines of a compare run (out/<ID>/<state>.png) where the Designer commits them: the
// `design/baselines` folder of the entity of each element (UI-SCB-1, UI-SCB-2).
function adopt(root, outDir) {
  const fs = require('fs');
  for (const [id, lower] of ELEMENTS) {
    const from = path.join(outDir, id);
    if (fs.existsSync(from)) copyDir(from, path.join(root, ...entityDir(lower).split('/'), 'design', 'baselines'));
  }
}

module.exports = { repo, copyDir, git, commitAll, project, storybook, adopt, ELEMENTS, entityDir };
