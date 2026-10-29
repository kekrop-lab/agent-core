// tests/lib/ui-rn-fixture.cjs — the fixture project shared by the screenshot, CI and emulator cases of
// stack/ui-react-native: the palette of tests/lib/ui-web-fixture.cjs (three elements) with `*.styles.ts` style
// files and `*.sample.tsx` samples whose root carries a `testID`, components with story files, the configs, and
// the git helpers (identity inline, no global config read or written). Node core only.

'use strict';

const path = require('path');
const { tmp, put } = require('./ui-assert.cjs');
const web = require('./ui-web-fixture.cjs');

const { repo, copyDir, git, commitAll, storybook, ELEMENTS } = web;

function spec(id, lower, states) {
  return {
    id, version: 1, sizes: [], variants: [],
    states: states.map(([name]) => ({ name, sample: `design/samples/${lower}-${name}.sample.tsx` })),
    events: [], textSlots: [], styles: [`design/style/${lower}.styles.ts`],
  };
}

// The tree, without git. `layer` copies the layers into .claude/stack (the CI job runs the vendored copy).
function project(options) {
  const o = options || {};
  const root = tmp('ui-rn-project');
  for (const [id, lower, states] of ELEMENTS) {
    put(root, `design/palette/${id}.json`, spec(id, lower, states));
    put(root, `design/style/${lower}.styles.ts`, "import { space2 } from './tokens';\nexport const root = { padding: space2 };\n");
    for (const [name, colour] of states) {
      put(root, `design/samples/${lower}-${name}.sample.tsx`, `export default () => <View style={s.root}><Text>outside</Text><View testID="${id}@1" data-fake="${colour}">{'${name}'}</View></View>;\n`);
    }
  }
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

// Writes the proposed baselines of a compare run (out/<ID>/<state>.png) into `into` (the baselines directory, or its
// `emulator` subdirectory for the emulator baselines).
function adopt(root, outDir, into) {
  const fs = require('fs');
  for (const [id] of ELEMENTS) {
    const from = path.join(outDir, id);
    if (fs.existsSync(from)) copyDir(from, path.join(root, ...into.split('/'), id));
  }
}

module.exports = { repo, copyDir, git, commitAll, project, storybook, adopt, ELEMENTS };
