// tests/lib/fake-storybook-build.cjs — a stand-in for the Storybook build command in the tests of the CI job scripts. Node core only.
// Run from the project root, it does what the build has to give the board and nothing more: it reads the generated story files
// (`.ui-rn-samples/samples.stories.tsx`, `.ui-board-samples/composed.stories.tsx`), writes `storybook-static/index.json` with one
// story entry per `name:` of them, the way the Storybook index names a story, and an `iframe.html`. It logs one `build` line to
// $STUB_LOG, so a test sees where in the job the build ran. A story file that is not there is skipped, as when the consumer's
// Storybook does not list its directory.

'use strict';

const fs = require('fs');
const path = require('path');

const FILES = ['.ui-rn-samples/samples.stories.tsx', '.ui-board-samples/composed.stories.tsx', '.ui-board-samples/samples.stories.tsx'];
const entries = {};
let n = 0;
for (const file of FILES) {
  if (!fs.existsSync(file)) continue;
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/name: ("(?:[^"\\]|\\.)*")/g)) {
    entries[`s${n}`] = { id: `story-${n}`, type: 'story', name: JSON.parse(m[1]), importPath: `./${file}` };
    n++;
  }
}
fs.mkdirSync('storybook-static', { recursive: true });
fs.writeFileSync(path.join('storybook-static', 'index.json'), JSON.stringify({ v: 5, entries }));
fs.writeFileSync(path.join('storybook-static', 'iframe.html'), '<!doctype html>\n');
// The line says which story files were there when the build ran, so a test sees that the job wrote them first.
if (process.env.STUB_LOG) fs.appendFileSync(process.env.STUB_LOG, `build samples=${fs.existsSync(FILES[0]) ? 1 : 0} composed=${fs.existsSync(FILES[1]) ? 1 : 0}\n`);
