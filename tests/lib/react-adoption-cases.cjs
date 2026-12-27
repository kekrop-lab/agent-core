// tests/lib/react-adoption-cases.cjs — the cases of tests/react-adoption.test.sh (facts UI-RCT-1, UI-RCT-34, UI-RCT-60 to
// UI-RCT-68): the Storybook main configuration template of stack/react, the preview and build command it takes from stack/ui-web,
// the README of the layer and the places that list the layers. Read from the working tree. Node core only; no npm package.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const REPO = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO, ...rel.split('/')), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel) => fs.existsSync(path.join(REPO, ...rel.split('/')));
const flat = (s) => s.replace(/\s+/g, ' ');

const readme = read('stack/react/README.md');
const webReadme = read('stack/ui-web/README.md');
// The text of one `## ` section of the README of the layer, flattened; '' when the title is not there exactly once.
function section(title) {
  const parts = readme.split(`\n## ${title}\n`);
  return parts.length === 2 ? flat(parts[1].split('\n## ')[0]) : '';
}
function says(fact, where, text, wanted) {
  for (const what of wanted) check(`${fact} ${where} says [${what}]`, text.includes(what), text || 'no such section');
}

async function main() {
  // ---- UI-RCT-1: what the layer holds ------------------------------------------------------------------------------------
  for (const rel of ['screens.md', 'structure.md', 'invariants.md', 'tooling/ui-react-composition.cjs', 'tooling/eslint.boundaries.mjs',
    'tooling/react-structure.mjs', 'ci/react-structure.yml', 'templates/storybook-main.ts']) {
    check(`UI-RCT-1 the layer holds ${rel}`, exists(`stack/react/${rel}`), 'missing');
  }

  // ---- UI-RCT-60: the template, run as the plain JavaScript it is ----------------------------------------------------------
  const scratch = tmp('react-main');
  put(scratch, 'main.mjs', read('stack/react/templates/storybook-main.ts'));
  const config = (await import(pathToFileURL(path.join(scratch, 'main.mjs')).href)).default;
  eq('UI-RCT-60 the template is exactly the framework and the stories of src/',
    JSON.stringify({ stories: ['../src/**/*.stories.@(ts|tsx)'], framework: '@storybook/react-vite' }), JSON.stringify(config));

  // ---- UI-RCT-61: no preview file of the layer; the one of stack/ui-web adds no theme and no data-ds wrapper -----------------
  eq('UI-RCT-61 the only template of the layer is the main configuration', 'storybook-main.ts', fs.readdirSync(path.join(REPO, 'stack', 'react', 'templates')).join(','));
  const preview = read('stack/ui-web/templates/storybook-preview.ts').replace(/^\s*\/\/.*$/gm, '');
  check('UI-RCT-61 the preview template of stack/ui-web sets no theme', !/theme/i.test(preview), preview);
  check('UI-RCT-61 the preview template adds no element with data-ds', !/data-ds|createElement/.test(preview), preview);
  check('UI-RCT-61 the preview template loads the token CSS', preview.includes("import '../design/style/tokens.css';"), preview);

  // ---- UI-RCT-62: no build script of the layer, so the jobs run the bare command of stack/ui-web ------------------------------
  const manifest = JSON.parse(read('stack/react/layer.json'));
  eq('UI-RCT-62 the manifest declares no storybookBuild', false, Object.prototype.hasOwnProperty.call(manifest, 'storybookBuild'));
  eq('UI-RCT-62 the layer ships no build script', '', fs.readdirSync(path.join(REPO, 'stack', 'react', 'tooling')).filter((n) => n.endsWith('.sh')).join(','));
  const layers = tmp('react-layers');
  for (const l of ['ui', 'ui-web', 'react']) put(layers, `${l}/layer.json`, read(`stack/${l}/layer.json`));
  const composition = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-composition.cjs'));
  let found;
  try { found = String(composition.layerFiles(layers, 'storybookBuild').length); } catch (e) { found = e.message; }
  eq('UI-RCT-62 the job finds no build script among the layers of a React consumer', '0', found);
  check('UI-RCT-62 the job of stack/ui-web falls back to the bare command', read('stack/ui-web/tooling/ui-web-screenshots-job.sh').includes('\n    npx storybook build -o storybook-static\n'), 'missing');

  // ---- UI-RCT-63: the majors and the install command, no exact pin --------------------------------------------------------------
  const versions = section('Supported versions');
  says('UI-RCT-63', 'Supported versions', versions, ['| `storybook`, `@storybook/react-vite` | the major of the Storybook row of the version table of `stack/ui-web` |', '| React (`react`, `react-dom`) | 18 and 19 |',
    '| Vite | 6 and 8 |', 'succeeded with React 18 and Vite 6 and with React 19 and Vite 8', 'npm install --save-dev storybook@^10 @storybook/react-vite@^10', '](../ui-web/README.md), "Tool versions"']);
  check('UI-RCT-63 no exact version of a package of the section', !/\d+\.\d+\.\d+/.test(versions), versions);
  const webStorybook = (webReadme.match(/^\| Storybook \| (\d+)\./m) || [])[1];
  check('UI-RCT-63 the install command takes the major of the Storybook row of stack/ui-web', versions.includes(`storybook@^${webStorybook} @storybook/react-vite@^${webStorybook}`), String(webStorybook));

  // ---- UI-RCT-64: a new project --------------------------------------------------------------------------------------------
  const fresh = section('Steps for a new project');
  says('UI-RCT-64', 'Steps for a new project', fresh, ['`--layers core,tooling,stack/react`', 'A later sync passes no `--layers`',
    '](../ui-web/README.md), section "Using it"', '`structure.md`', 'path aliases in `tsconfig.json`', '](#the-eslint-boundaries-config)',
    '`.claude/stack/react/templates/storybook-main.ts` to `.storybook/main.ts`',
    '`.claude/stack/ui-web/templates/storybook-preview.ts` to `.storybook/preview.ts`',
    'the global stylesheets that `src/main.tsx` imports, in the same order', 'no theme attribute', 'no wrapper with `data-ds`',
    'one more `../` per folder level', 'npx storybook build -o storybook-static', 'UI_WEB_STORYBOOK_BUILD']);
  check('UI-RCT-64 the setup steps of stack/ui-web are linked, not repeated', !readme.includes('ui-web-tokens.cjs build'), 'repeated');
  check('UI-RCT-64 the linked heading exists in the README of stack/ui-web', webReadme.includes('\n## Using it\n'), 'missing');

  // ---- UI-RCT-65: a project on stack/ui-web with no framework layer -------------------------------------------------------------
  const existing = section('Steps for a project on `stack/ui-web` with no framework layer');
  says('UI-RCT-65', 'the steps for a project on stack/ui-web', existing, ['](#what-is-red-on-existing-code)', 'Add `stack/react` to your `--layers` selection',
    'and sync', 'path aliases in `tsconfig.json`', '](#the-eslint-boundaries-config)', 'templates/storybook-main.ts` to `.storybook/main.ts`',
    'install Storybook ([Supported versions](#supported-versions): the majors and the command)', 'sets no theme attribute', 'Your entity folders, passports and `.claude/` config files stay as they are.',
    'run the `npm install` commands in the application root', '`../.claude/...` for `app`']);
  says('UI-RCT-64', 'the ESLint section', section('The ESLint boundaries config'), ['(`../.claude/stack/react/tooling/eslint.boundaries.mjs` for `app`)', 'install the packages in the application root']);

  // ---- UI-RCT-66: what is red at first, and the command of the README run from a clone -------------------------------------------
  const red = section('What is red on existing code');
  says('UI-RCT-66', 'What is red on existing code', red, ['`react-structure`', 'at the tag you are going to vendor', 'repository root',
    'node <clone>/stack/react/tooling/react-structure.mjs src', 'installs nothing and writes nothing', '`ui-structure.cjs check`', 'only after the layer is selected']);
  const project = tmp('react-before');
  fs.mkdirSync(path.join(project, '.git')); // the repository root, whatever lies above the temporary directory
  put(project, 'src/ui/base/controls/chip/Chip.tsx', '/** A chip. */\nexport function Chip() {\n  return <span />;\n}\n');
  const listing = () => fs.readdirSync(project, { recursive: true }).map(String).sort().join('\n');
  const before = listing();
  const run = cp.spawnSync(process.execPath, [path.join(REPO, 'stack', 'react', 'tooling', 'react-structure.mjs'), 'src'], { cwd: project, encoding: 'utf8' });
  eq('UI-RCT-66 the checker of a clone runs in a project with no .claude directory and reports', 1, run.status);
  check('UI-RCT-66 the finding names the file of the project', run.stdout.includes('src/ui/base/controls/chip/Chip.tsx: [react-structure/unit-test]'), run.stdout + run.stderr);
  eq('UI-RCT-66 it writes nothing into the project', before, listing());

  // ---- UI-RCT-67: what the layer does not prescribe, and two frameworks ------------------------------------------------------------
  says('UI-RCT-67', 'README.md', flat(readme), ['prescribes no state library, no data library, no form library and no translation library',
    'A project with Angular and React code in one `src` is not supported']);

  // ---- UI-RCT-68: the places that list the selectable stack layers ----------------------------------------------------------------
  const rootReadme = flat(read('README.md'));
  const layerNames = fs.readdirSync(path.join(REPO, 'stack'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  check('UI-RCT-68 the stack layers found by directory hold angular and react', layerNames.includes('angular') && layerNames.includes('react'), layerNames.join(','));
  for (const name of layerNames) check(`UI-RCT-68 README.md names stack/${name}`, rootReadme.includes(`\`stack/${name}\``), 'missing');
  for (const [rel, start] of [['docs/map/stack-layers.md', 'The layers are '], ['docs/map/layout.md', '`stack/<name>/` (opt-in layers: ']]) {
    const list = (flat(read(rel)).split(start)[1] || '').split(/\. |\)/)[0];
    for (const name of ['angular', 'react']) check(`UI-RCT-68 ${rel} lists ${name} among the layers`, list.includes(`\`${name}\``), list);
  }

  // ---- UI-RCT-34: the invariant names the application, so the preview's imports are no second one ------------------------------
  check('UI-RCT-34 invariants.md: global stylesheets and tokens are imported once, nowhere else in the application',
    flat(read('stack/react/invariants.md')).includes('Global stylesheets and tokens are imported once, in the entry file `src/main.tsx`, and nowhere else in the application.'), 'missing');

  finish('the Storybook template, the README and the layer lists of stack/react say what the facts say');
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exit(1);
});
