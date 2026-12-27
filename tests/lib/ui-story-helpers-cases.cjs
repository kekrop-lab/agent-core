// tests/lib/ui-story-helpers-cases.cjs — the cases of tests/ui-story-helpers.test.sh (facts UI-AFF-32 to UI-AFF-37, UI-WEB-617 to UI-WEB-619,
// and UI-AFF-12, UI-AFF-16, UI-AFF-17 as they read with them). Every "full run" clause has a case that fails without it. A variant is one
// commit on a throwaway git repository and is taken back before the next. Entities are neutral. Node core only.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, put, run, tmp, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const UI = path.join(fx.repo, 'stack', 'ui', 'tooling');
const AFFECTED = path.join(UI, 'ui-affected.cjs');
const WEB = path.join(stackDir(), 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const RN = path.join(stackDir(), 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs');

const HOME = 'src/features/profile/screens/home';
const ABOUT = 'src/features/profile/screens/about';
const SHELL = 'src/app/layouts/shell';
const BTN = 'src/btn/btn.tsx';
const CARD = 'src/card/card.tsx';
const HELPER = '.storybook/support/fit.ts';
const HOME_STORY = `${HOME}/home.stories.tsx`;

// The stories file of the home screen: it lies in the folder of `home`, imports the card and the helper, and names the screen `about`. A
// readable file therefore selects `about` and no element; an unreadable one selects the card and `home` (UI-AFF-34).
const IMPORTS = "import type { Meta } from '@storybook/react';\nimport { Card } from '../../../../card/card';\nimport { fit } from '../../../../../.storybook/support/fit';\n";
const story = (body) => `${IMPORTS}${body}\n`;
const READABLE = story(`const SCREEN = '${ABOUT}';
const meta: Meta = { title: 'Home', component: Card };
export default meta;
export const Default = { parameters: { screen: SCREEN, state: 'default' }, ...fit() };`);

const ELEMENT = (id, lower, extra) => Object.assign({ level: 'base', id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `src/ui/base/controls/${lower}/design/samples/default.html` }], events: [], textSlots: [], styles: [`src/ui/base/controls/${lower}/design/${lower}.css`] }, extra || {});

// The fixture: DS-BTN and DS-CARD (the card imports the button), DS-ALT extending DS-BTN, DS-BARE that no component declares, the screens
// `home` and `about` in the layout `shell`, and a helper that the stories of `home` import.
function project(prefix) {
  const root = tmp('ui-story-helpers');
  const at = (rel) => `${prefix}${rel}`;
  const w = (rel, text) => put(root, at(rel), text);
  for (const [id, lower, extra] of [['DS-BTN', 'btn'], ['DS-CARD', 'card'], ['DS-ALT', 'alt', { extends: 'DS-BTN@1' }], ['DS-BARE', 'bare']]) {
    w(`src/ui/base/controls/${lower}/design/${lower}.json`, ELEMENT(id, lower, extra));
    w(`src/ui/base/controls/${lower}/design/${lower}.css`, `.${lower} { }\n`);
    w(`src/ui/base/controls/${lower}/design/samples/default.html`, `<div data-ds="${id}@1">x</div>\n`);
  }
  w(BTN, '// implements DS-BTN@1\nexport const Btn = 1;\n');
  w(CARD, "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn;\n");
  w('src/alt/alt.tsx', '// implements DS-ALT@1\nexport const Alt = 1;\n');
  for (const [dir, level] of [[HOME, 'screen'], [ABOUT, 'screen'], [SHELL, 'layout']]) {
    const name = path.posix.basename(dir);
    const states = [{ name: 'default', sample: `${dir}/design/samples/default.html` }];
    w(`${dir}/design/samples/default.html`, '<p></p>\n');
    w(`${dir}/design/${name}.json`, level === 'screen' ? { level, route: `/${name}`, layout: 'shell', builtFrom: ['DS-BTN'], states } : { level, slots: [{ name: 'content', blocks: [] }], states });
  }
  w(HOME_STORY, READABLE);
  w(HELPER, 'export const fit = () => ({});\n');
  w('.storybook/main.ts', "import type { StorybookConfig } from '@storybook/react';\nconst config: StorybookConfig = { stories: ['../src/**/*.stories.tsx'], addons: ['@storybook/addon-docs'] };\nexport default config;\n");
  w('.storybook/preview.ts', 'export default {};\n');
  w('package.json', { name: 'fixture', devDependencies: { '@storybook/react': '1', '@storybook/addon-docs': '1' } });
  w('design/tokens/t.json', { a: { $value: '1' } });
  w('design/style/reset.css', '* { }\n');
  w('README.md', 'readme\n');
  w('.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'], globalBase: ['.storybook'] });
  w('.claude/ui-web.json', { viewport: '640x480' });
  w('.claude/ui-react-native.json', { viewport: '390x844' });
  fx.git(root, 'init', '-q');
  fx.commitAll(root, 'base');
  fx.git(root, 'tag', 'base');
  return root;
}

const R = project('');
const reset = (root) => { fx.git(root, 'reset', '-q', '--hard', 'base'); fx.git(root, 'clean', '-fdq'); };

// One variant: `setup` files (content, or null to delete) form a commit of their own that becomes the target; then `change` is committed.
function variant(root, setup, change) {
  reset(root);
  const apply = (files) => {
    for (const [rel, text] of Object.entries(files)) {
      if (text === null) fs.rmSync(path.join(root, ...rel.split('/')), { recursive: true, force: true });
      else put(root, rel, text);
    }
  };
  apply(setup);
  if (Object.keys(setup).length > 0) fx.commitAll(root, 'setup');
  fx.git(root, 'tag', '-f', 'target');
  apply(change);
  fx.commitAll(root, 'change');
}
const CHANGED = { [HELPER]: 'export const fit = () => ({ a: 1 });\n' };
function affected(root, args) {
  const r = run(AFFECTED, ['--root', root, '--target', 'target'].concat(args || []));
  return r.status === 0 ? r.stdout.trimEnd() : `exit ${r.status}: ${r.stderr}`;
}
const out = (...lines) => lines.join('\n');
const SCREEN_ONLY = out('components', `screen ${ABOUT}`);
const FALLBACK = out('components', CARD, `screen ${HOME}`);
const full = (...reasons) => out('full run', ...reasons.map((r) => `reason: ${r}`));
const because = (why) => full(`${HELPER}: ${why}`);
const BASE_REASON = `${HELPER}: global base (.storybook)`;

function expect(label, expected, setup, change) {
  variant(R, setup, change || CHANGED);
  eq(label, expected, affected(R));
}

// ---- UI-AFF-34, UI-AFF-37: what a helper selects, and the bytes ----------------------------------------------
expect('UI-AFF-34 UI-AFF-37 UI-AFF-12 a helper imported by one screen story selects that screen and no element', SCREEN_ONLY, {});
eq('UI-AFF-37 UI-AFF-6 the JSON document holds the screens after the components', `${JSON.stringify({ version: 1, verdict: 'components', components: [], screens: [ABOUT], reasons: [] }, null, 2)}\n`, run(AFFECTED, ['--root', R, '--target', 'target', '--json']).stdout);
expect('UI-AFF-5 UI-AFF-37 a layout is a `layout` line', out('components', `layout ${SHELL}`), { [HOME_STORY]: story(`export const A = { parameters: { screen: '${SHELL}' } };`) });
expect('UI-AFF-34 UI-AFF-11 an element of parameters.ds selects its components, those extending it and every composer', out('components', 'src/alt/alt.tsx', BTN, CARD), { [HOME_STORY]: story("export const A = { parameters: { ds: 'DS-BTN', state: 'default' } };") });
expect('UI-AFF-34 the seeds of all stories are united', out('components', CARD, `screen ${ABOUT}`), { 'src/card/card.stories.tsx': "import '../../.storybook/support/fit';\nexport const A = { parameters: { ds: 'DS-CARD' } };\n" });
expect('UI-AFF-34 a story reached through a second module is a story of the helper', SCREEN_ONLY, { '.storybook/support/second.ts': "export * from './fit';\n", [HOME_STORY]: READABLE.replace('support/fit', 'support/second') });
expect('UI-AFF-12 UI-AFF-32 no ignore entry hides a helper', SCREEN_ONLY, { '.claude/ui-affected.json': JSON.stringify({ tokens: ['design/tokens'], globalBase: ['.storybook'], ignore: ['.storybook'] }) });

// ---- UI-AFF-35: the ordinary forms are readable --------------------------------------------------------------
const readableForms = {
  'a const meta with export default': `const meta: Meta = { title: 'Home', parameters: { screen: '${ABOUT}' } };\nexport default meta;`,
  'satisfies': `export default { title: 'Home', parameters: { screen: '${ABOUT}' } satisfies Record<string, string> } satisfies Meta;`,
  'a typed const used in parameters': `const SCREEN: string = '${ABOUT}' as const;\nexport const A = { parameters: { screen: SCREEN } };`,
  'a spread of a helper call after parameters': `export const A = { parameters: { screen: '${ABOUT}' }, ...fit({ a: 1 }) };`,
  'a local factory that returns the parameters': `const screen = (state: string) => ({ parameters: { screen: '${ABOUT}', state } });\nexport const A = screen('default');\nexport const B = { ...screen('other') };`,
  'reading the parameters': `export const A = { parameters: { screen: '${ABOUT}' }, play: async ({ parameters }) => { if (parameters.screen === A.parameters?.ds) expect(A.parameters!['ds']).toBe(parameters['ds']); } };`,
  'a declared name, a function parameter and a pattern that declares it': `const read = (parameters: Record<string, string>) => parameters.ds;\nfunction other(context, parameters) { const { a: parameters2 } = context; return parameters.x; }\nexport const A = { parameters: { screen: '${ABOUT}' }, render: (args, { parameters }) => { const [first] = [parameters.a]; return first; } };`,
  'types that hold the name as a written property': `type P = { parameters: { state: string } };\ninterface Q { a: string }\nconst meta: Meta<typeof Card> = { parameters: { screen: '${ABOUT}' } as Story.Parameters } satisfies Meta;\nexport default meta;\nexport const A = { play: async (context) => context.parameters.parameters.ds };`,
  'no semicolons, a typed constant and two declarators': `const A1: string = 'x', SCREEN: 'a' | 'b' = '${ABOUT}' as const\nconst meta = withDefaults({ parameters: { screen: SCREEN as Story.Screen } })\nexport default meta\nexport const A = [{ parameters: { screen: SCREEN } }]`,
  'a method and a function that take parameters': `function read(parameters) { return parameters.ds }\nexport const A = { parameters: { screen: '${ABOUT}' }, play({ parameters }) { return read; } };`,
  'JSX in the file': `export const A = { render: () => <div className={\`a \${fit()}\`}>a / b <br /> <p>{'x'}</p></div>, parameters: { screen: '${ABOUT}' } };`,
  'a story that names neither ds nor screen beside one that does': `export const A = { parameters: { screen: '${ABOUT}' } };\nexport const B = { parameters: { layout: 'fullscreen' } };`,
};
for (const [what, body] of Object.entries(readableForms)) expect(`UI-AFF-35 readable: ${what}`, SCREEN_ONLY, { [HOME_STORY]: story(body) });

// ---- UI-AFF-35, UI-AFF-34: every other form is unreadable, which widens to the components and the entity folder ----
const P = `parameters: { screen: '${ABOUT}' }`;
const unreadableForms = {
  'a spread in parameters': `export const A = { parameters: { ...fit(), screen: '${ABOUT}' } };`,
  'a computed key in parameters': `export const A = { parameters: { ['ds']: 'DS-BTN', screen: '${ABOUT}' } };`,
  'parameters that are no object literal': `export const A = { ${P} };\nexport const B = { parameters: fit() };`,
  'shorthand parameters': `const parameters = { screen: '${ABOUT}' };\nexport const A = { parameters };`,
  'a screen that is no literal': `export const A = { ${P} };\nexport const B = { parameters: { screen: fit() } };`,
  'a const that is no plain literal': `const S = 'src/features/profile/screens/' + 'about';\nexport const A = { parameters: { screen: S } };`,
  'a shadowed const': `const S = '${ABOUT}';\nconst make = (S: string) => ({ parameters: { screen: S } });\nexport const A = make('${HOME}');`,
  'no ds or screen': "export const A = { parameters: { layout: 'fullscreen' } };",
  'an element the map lacks': `export const A = { parameters: { ds: 'DS-NOPE', screen: '${ABOUT}' } };`,
  'a screen that is none': `export const A = { parameters: { screen: 'src/nowhere' } };\nexport const B = { ${P} };`,
  'an assignment to parameters': `export const A = { ${P} };\nA.parameters = { ds: 'DS-BTN' };`,
  'an assignment to a member of parameters': `export const A = { ${P} };\nA.parameters.screen = '${HOME}';`,
  'Object.assign on parameters': `export const A = { ${P} };\nObject.assign(A.parameters, fit());`,
  'a re-export': `export const A = { ${P} };\nexport * from '../../../../card/card';`,
  'a re-export of an import': `export const A = { ${P} };\nexport { Card };`,
  'a text that cannot be tokenized': `export const A = { ${P} };\nexport const B = () => <p>it's</p>;`,
};
for (const [what, body] of Object.entries(unreadableForms)) expect(`UI-AFF-35 UI-AFF-34 unreadable: ${what}`, FALLBACK, { [HOME_STORY]: story(body) });

const walked = (name, text) => ({ [`src/features/profile/screens/home/${name}`]: text, [HOME_STORY]: `import './${name.replace(/\.tsx?$/, '')}';\n${READABLE}` });
expect('UI-AFF-35 another stories file of the walk that writes parameters makes it unreadable', FALLBACK, walked('other.stories.tsx', "import { Card } from '../../../../card/card';\nexport const A = { parameters: { layout: 'x' } };\n"));
expect('UI-AFF-35 a .storybook module of the walk that writes parameters makes it unreadable', FALLBACK, { [HELPER]: "export const fit = () => ({ parameters: { layout: 'x' } });\n" }, { [HELPER]: "export const fit = () => ({ parameters: { layout: 'y' } });\n" });
expect('UI-AFF-35 another module of the walk that writes a screen into parameters makes it unreadable', FALLBACK, walked('more.ts', `export const more = { parameters: { screen: '${HOME}' } };\n`));
expect('UI-AFF-35 another module that writes parameters without ds or screen does not', SCREEN_ONLY, walked('more.ts', "export const query = { parameters: { id: 1 } };\n"));

// ---- UI-AFF-32, UI-AFF-33: the entry files ------------------------------------------------------------------
// The second helper, which no entry reaches, is in the same change: only the reached one is named.
const FREE = '.storybook/support/free.ts';
const WITH_FREE = { [FREE]: 'export const f = 1;\n', [HOME_STORY]: `import '../../../../../.storybook/support/free';\n${READABLE}` };
const BOTH = Object.assign({ [FREE]: 'export const f = 2;\n' }, CHANGED);
expect('UI-AFF-32 UI-AFF-12 a helper imported by preview is a full run', full(BASE_REASON), Object.assign({ '.storybook/preview.ts': "import './support/fit';\nexport default {};\n" }, WITH_FREE), BOTH);
expect('UI-AFF-33 and through a second module, type-only imports included', full(BASE_REASON), { '.storybook/preview.ts': "import './support/second';\n", '.storybook/support/second.ts': "import type { F } from './fit';\n" });
for (const name of ['manager.tsx', 'middleware.js', 'config.ts', 'addons.js', 'vitest.setup.ts', 'test-runner.ts', 'main.mjs']) {
  expect(`UI-AFF-32 the entry file ${name} reaches the helper`, full(BASE_REASON), { [`.storybook/${name}`]: "import './support/fit';\n" });
}
expect('UI-AFF-33 a path named as a string reaches the file', full(BASE_REASON), { '.storybook/main.ts': "export default { previewAnnotations: ['./support/fit'] };\n" });
expect('UI-AFF-33 a folder named as a string reaches all its files', full(BASE_REASON), { '.storybook/main.ts': "export default { staticDirs: ['support'] };\n" });
expect('UI-AFF-33 an apostrophe in a comment hides no string', full(BASE_REASON), { '.storybook/main.ts': "/* don't */ export default { a: './support/fit' };\n" });
expect('UI-AFF-33 `.`, `./` and a folder outside the directory name nothing', SCREEN_ONLY, { '.storybook/main.ts': "export default { a: '.', b: './', c: '../src' };\n", 'src/index.ts': "import '../.storybook/support/other';\n" });
expect('UI-AFF-33 an HTML entry with a script element leaves the directory with no helper', full(BASE_REASON), { '.storybook/preview-head.html': '<script type="module">import "./support/fit";</script>\n' });
expect('UI-AFF-33 an HTML entry without one does not', SCREEN_ONLY, { '.storybook/preview-head.html': '<style></style>\n' });
expect('UI-AFF-32 a directory without a main file has no helper', full(BASE_REASON), { '.storybook/main.ts': null });
variant(R, {}, { '.storybook/support/style.css': '.a { }\n' });
eq('UI-AFF-32 a file that is no script is a full run', full('.storybook/support/style.css: global base (.storybook)'), affected(R));
variant(R, WITH_FREE, { [HELPER]: null, [FREE]: 'export const f = 2;\n', [HOME_STORY]: `import '../../../../card/card';\nimport '../../../../../.storybook/support/free';\nexport const A = { parameters: { screen: '${ABOUT}' } };\n` });
eq('UI-AFF-32 a deleted helper is a full run', full(BASE_REASON), affected(R));
variant(R, { '.claude/ui-affected.json': JSON.stringify({ tokens: ['design/tokens'], globalBase: ['.rnstorybook'] }) }, { '.rnstorybook/main.ts': 'export default {};\n', '.rnstorybook/fit.ts': 'export const a = 1;\n' });
eq('UI-AFF-32 a .rnstorybook directory has no helper', full('.rnstorybook/fit.ts: global base (.rnstorybook)', '.rnstorybook/main.ts: global base (.rnstorybook)'), affected(R));
expect('UI-AFF-12 a helper that the tokens key matches too is a full run', full(BASE_REASON), { '.claude/ui-affected.json': JSON.stringify({ tokens: ['design/tokens', HELPER], globalBase: ['.storybook'] }) });

// ---- UI-AFF-12, UI-AFF-17: test files -----------------------------------------------------------------------
expect('UI-AFF-12 UI-AFF-17 only a spec and a test under .storybook give none', 'none', {}, { '.storybook/support/fit.spec.ts': 'x\n', '.storybook/fit.test.ts': 'x\n' });
expect('UI-AFF-17 a tokens entry keeps its rule for a test file', full('.storybook/fit.test.ts: token (.storybook/fit.test.ts)'), { '.claude/ui-affected.json': JSON.stringify({ tokens: ['design/tokens', '.storybook/fit.test.ts'], globalBase: ['.storybook'] }) }, { '.storybook/fit.test.ts': 'x\n' });

// ---- UI-AFF-36: the doubts, each a full run that names the helper -------------------------------------------
const lost = (file, load) => because(`unfollowed load (${file}: ${load})`);
expect('UI-AFF-36 an unresolved import in the closure of an entry file', lost('.storybook/preview.ts', './gone'), { '.storybook/preview.ts': "import './gone';\n" });
expect('UI-AFF-36 an unresolved import in the walk of a stories file that does not import the helper', lost('src/card/card.stories.tsx', './gone'), { 'src/card/card.stories.tsx': "import './gone';\n" });
expect('UI-AFF-36 a non-literal load', lost('.storybook/preview.ts', 'import() with a non-literal argument'), { '.storybook/preview.ts': 'export const l = (n) => import(n);\n' });
expect('UI-AFF-36 a package no manifest lists as a dependency', lost('.storybook/preview.ts', 'virtual:theme'), { '.storybook/preview.ts': "import 'virtual:theme';\n" });
expect('UI-AFF-36 a Node module and a listed package are none', SCREEN_ONLY, { '.storybook/preview.ts': "import 'node:fs';\nimport 'path';\nimport '@storybook/react/x';\n" });
expect('UI-AFF-36 an unresolved specifier in a comment is none', SCREEN_ONLY, { '.storybook/main.ts': "/** @type { import('nowhere').Config } */\n// import x from './gone';\nexport default {};\n" });
expect('UI-AFF-36 an import from the root of the server', lost('.storybook/preview.ts', '/src/theme'), { '.storybook/preview.ts': "import '/src/theme';\n" });
expect('UI-AFF-36 an alias of the tsconfig with no file', lost('.storybook/preview.ts', '@app/gone'), { 'tsconfig.json': '{ "compilerOptions": { "paths": { "@app/*": ["./src/*"] } } }\n', '.storybook/preview.ts': "import '@app/gone';\n" });
expect('UI-AFF-36 an alias with no file is no dependency, though a dependency has that name', lost('.storybook/preview.ts', '@storybook/react/gone'), { 'tsconfig.json': '{ "compilerOptions": { "paths": { "@storybook/react/*": ["./src/*"] } } }\n', '.storybook/preview.ts': "import '@storybook/react/gone';\n" });
expect('UI-AFF-36 a package of the project with no source to follow', lost('.storybook/preview.ts', 'own-lib'), { 'libs/own/package.json': '{ "name": "own-lib" }\n', 'libs/app/package.json': '{ "dependencies": { "own-lib": "1" } }\n', '.storybook/preview.ts': "import 'own-lib';\n" });
expect('UI-AFF-36 a component format that imports is an importer too', because('imported outside the stories (src/App.vue)'), { 'src/App.vue': "<script>import '../.storybook/support/fit';</script>\n" });
expect('UI-AFF-36 the first such load in byte order is named', lost('.storybook/preview.ts', './a'), { '.storybook/preview.ts': "import './b';\nimport './a';\n" });
expect('UI-AFF-36 a stories file that is no script', because('unreadable stories file (src/card/card.stories.mdx)'), { 'src/card/card.stories.mdx': '# x\n' });
expect('UI-AFF-36 a helper imported by a file that nothing imports', because('imported outside the stories (src/main.ts)'), { 'src/main.ts': "import '../.storybook/support/fit';\n" });
expect('UI-AFF-36 and through a second module', because('imported outside the stories (src/main.ts)'), { 'src/main.ts': "import './boot';\n", 'src/boot.ts': "import '../.storybook/support/fit';\n" });
expect('UI-AFF-48 an importer that is a test file stops the climb', SCREEN_ONLY, { 'src/a.spec.ts': "import '../.storybook/support/fit';\n" });
expect('UI-AFF-48 the climb goes through a .storybook file', because('imported outside the stories (.storybook/Intro.story.tsx)'), { '.storybook/Intro.story.tsx': "import './support/fit';\nexport default { parameters: { ds: 'DS-BTN' } };\n" });
expect('UI-AFF-36 UI-AFF-34 an unreadable story with no component', because(`story gives no component (${HOME_STORY})`), { [HOME_STORY]: "import '../../../../../.storybook/support/fit';\nexport default {};\n" });
expect('UI-AFF-36 a helper no story reaches', because('no story imports it (.storybook)'), { [HOME_STORY]: "import { Card } from '../../../../card/card';\nexport default {};\n" });
variant(R, {}, CHANGED);
reset(R);
expect('UI-AFF-16 UI-AFF-36 the other causes keep their reasons beside it', full(`${HELPER}: no story imports it (.storybook)`, 'design/tokens/t.json: token (design/tokens)'), { [HOME_STORY]: null }, Object.assign({ 'design/tokens/t.json': '{}\n' }, CHANGED));

// ---- UI-LNK-13: an import with a comment in it is an import --------------------------------------------------
const WITH_COMMENT = "import {\n  fit, // the card's fit; see the helper\n} from '../../.storybook/support/fit';\nexport const A = { parameters: { ds: 'DS-CARD' } };\n";
expect('UI-LNK-13 a story whose import holds a comment with a quote and a semicolon is found', out('components', CARD, `screen ${ABOUT}`), { 'src/card/card.stories.tsx': WITH_COMMENT });
expect('UI-LNK-13 and through a module between the story and the helper', out('components', CARD, `screen ${ABOUT}`), { 'src/card/card.stories.tsx': WITH_COMMENT.replace("'../../.storybook/support/fit'", "'./via'"), 'src/card/via.ts': "export { /* it's */ fit } from /* here; */ '../../.storybook/support/fit';\n" });
variant(R, { [CARD]: "// implements DS-CARD@1\nimport {\n  Btn, // the card's button;\n} from '../btn/btn';\nexport const Card = Btn;\n" }, { [BTN]: '// implements DS-BTN@1\nexport const Btn = 2;\n' });
// the home story imports the card: it lies in the folder of home and names about (UI-AFF-39, UI-AFF-44)
eq('UI-LNK-13 UI-AFF-39 UI-AFF-44 a component composes what such an import reaches, and the story of the walk names its screens', out('components', BTN, CARD, `screen ${ABOUT}`, `screen ${HOME}`), affected(R));
{
  const { specifiersOf } = require(path.join(UI, 'ui-linkage.cjs'));
  const forms = ["import /* a's; */ './a';", "import(/* webpackChunkName: \"b\" */ './b');", "require(\n  // it's\n  './c' /* ; */)", "export * /* ' */ from './d';", "import x from // ;\n './e';", "await import('./f', { with: { type: 'json' } });"];
  eq('UI-LNK-13 comments beside the specifier of every import form', './a ./b ./c ./d ./e ./f', forms.flatMap((t) => specifiersOf(t)).join(' '));
}

// ---- UI-AFF-47: nothing but the literals sets the parameters ------------------------------------------------
// The story of the card stands beside the readable story of `home`; it states `about` and imports the card, so an unreadable file adds the card.
const second = (body, extra) => Object.assign({ 'src/card/card.stories.tsx': `import { Card } from './card';\nimport { fit } from '../../.storybook/support/fit';\nconst meta = { parameters: { screen: '${ABOUT}' } };\nexport default meta;\n${body}\n` }, extra || {});
const DOUBTED = out('components', CARD, `screen ${ABOUT}`);
for (const [what, body] of Object.entries({
  'an alias of parameters': "const p = meta.parameters;\np.ds = 'DS-BTN';",
  "an alias of ['parameters']": "const p = meta['parameters'];\np.ds = 'DS-BTN';",
  'parameters handed to a call': 'fit(meta.parameters);',
  'a renaming destructuring': "const { parameters: p } = meta;\np.ds = 'DS-BTN';",
  'a destructuring that spreads parameters': "const { parameters: { ...p } } = meta;\np.ds = 'DS-BTN';",
  'the bare name under another one': "const { parameters } = meta;\nconst p = parameters;\np.ds = 'DS-BTN';",
  'a conditional': "const { parameters } = meta;\nconst p = true ? parameters : null;\np.ds = 'DS-BTN';",
  'the other branch of a conditional': "const { parameters } = meta;\nconst p = false ? null : parameters;\np.ds = 'DS-BTN';",
  'a return': 'export function get() { const { parameters } = meta; return parameters; }',
  'an argument': 'const { parameters } = meta;\nfit(parameters);',
  'a second argument': 'const { parameters } = meta;\nfit(1, parameters);',
  'an argument in the branch of a conditional': 'const { parameters } = meta;\nexport const g = true ? fit(parameters) : (y) => y;',
  'a spread': 'const { parameters } = meta;\nexport const p = { ...parameters };',
  'a spread into an array': 'const { parameters } = meta;\nexport const p = [...parameters];',
  'a shorthand property': 'const { parameters } = meta;\nexport const p = { parameters };',
  'an array element': 'const { parameters } = meta;\nexport const p = [parameters];',
  'a property value': 'const { parameters } = meta;\nexport const p = { a: parameters };',
  'a string key in a pattern': "const { 'parameters': p } = meta;\np.ds = 'DS-BTN';",
  'the name in brackets': "const p = meta['parameters'].a;",
  'a string that is the name': "const key = 'parameters';\nmeta[key].ds = 'DS-BTN';",
  'a nested pattern': 'const { parameters: { layout: p } } = meta;',
  'a pattern that renames in a parameter list': 'export const f = ({ parameters: p }) => p;',
  'a member read that no access follows': 'if (meta.parameters) fit();',
})) expect(`UI-AFF-47 ${what}`, DOUBTED, second(body));
expect('UI-AFF-47 a member read is harmless', SCREEN_ONLY, second("export const B = { play: () => [meta.parameters.screen, meta.parameters?.ds, meta.parameters['ds']] };"));
for (const [what, name, text] of [
  ['another module that names ds', 'src/card/more.ts', "export const more = (m) => { const p = m.parameters; p.ds = 'DS-BTN'; };\n"],
  ['a .storybook module', '.storybook/support/more.ts', 'export const more = (m) => { const { parameters: p } = m; return p; };\n'],
  ['another stories file', 'src/card/more.stories.tsx', "import { Card } from './card';\nexport default {};\nexport const more = (m) => m.parameters;\n"],
]) {
  const rel = path.posix.relative('src/card', name).replace(/\.tsx?$/, '');
  expect(`UI-AFF-47 the alias in ${what} of the walk`, DOUBTED, second(`import '${rel.startsWith('.') ? rel : `./${rel}`}';`, { [name]: text }));
}
expect('UI-AFF-47 an alias in a module that names neither is harmless', SCREEN_ONLY, second("import './more';", { 'src/card/more.ts': 'export const more = (m) => m.parameters;\n' }));

// ---- UI-AFF-35, UI-AFF-47: where the tokens leave a doubt about the syntax, the file is unreadable ---------------
const OTHER = "export const B = { parameters: { screen: '" + ABOUT + "' } };";
const doubts = {
  'the other branch of a conditional is no return type': "const flag = 1;\nexport const A = flag ? base() : { parameters: { ds: 'DS-BTN' } };",
  'behind a cast either': "export const A = flag ? base as Story : { parameters: { ds: 'DS-BTN' } };",
  'a cast ends before a conditional': "const { parameters } = meta;\nconst p = x as boolean ? parameters : null;",
  'a cast ends before an or': "const { parameters } = meta;\nconst p = x as any || parameters;",
  'a cast ends before a nullish or': "const { parameters } = meta;\nconst p = x as any ?? parameters;",
  'satisfies ends before an and': "const { parameters } = meta;\nconst p = y satisfies Y && parameters;",
  'a cast ends before a comparison': "const { parameters } = meta;\nconst p = n as number < 2 ? parameters : null;",
  'a cast value of ds followed by an operator': "export const A = { parameters: { ds: 'DS-NOPE' as any || 'DS-BTN' } };",
  'a conditional before a block': "const { parameters } = meta;\nconst p = c ? get() : parameters;\n{ use(p); }",
  'a call before a block': "const { parameters } = meta;\nget(parameters);\n{ use(); }",
  'a shadowing parameter behind a function type': "const S = '" + ABOUT + "';\nfunction make(S): () => Story { return { parameters: { screen: S } }; }\nexport const A = make('DS-BTN');",
  'a shadowing parameter of an arrow': "const S = '" + ABOUT + "';\nconst make = (S): Story => ({ parameters: { screen: S } });",
  'an optional key in a type': "interface Q { parameters?: { a: string } }",
  'a type whose value is no literal': "type Q = { parameters: Record<string, unknown> };",
  'the name in an indexed type': "type Q = { a: Meta['parameters'] };",
};
for (const [what, body] of Object.entries(doubts)) {
  for (const [form, text] of [['', body], [' without semicolons', body.replace(/;(?=\n|$)/g, '')]]) {
    expect(`UI-AFF-35 UI-AFF-47 ${what}${form}`, DOUBTED, second(`${text}\n${OTHER.replace('B =', 'C =')}`));
  }
}

// ---- UI-AFF-35, UI-AFF-36: an element with no component --------------------------------------------------------
const SUB = { 'src/ui/base/controls/sub/design/sub.json': JSON.stringify(ELEMENT('DS-SUB', 'sub', { extends: 'DS-BARE@1' })), 'src/ui/base/controls/sub/design/sub.css': '.sub { }\n', 'src/ui/base/controls/sub/design/samples/default.html': '<div data-ds="DS-SUB@1">x</div>\n', 'src/sub/sub.tsx': '// implements DS-SUB@1\nexport const Sub = 1;\n' };
const bare = (id) => ({ 'src/card/card.stories.tsx': `import '../../.storybook/support/fit';\nexport const A = { parameters: { ds: '${id}' } };\n` });
expect('UI-AFF-35 UI-AFF-36 an element with no component is a doubt', because('element with no component (src/card/card.stories.tsx: DS-BARE)'), bare('DS-BARE'));
expect('UI-AFF-35 the own element decides, whatever the elements extending it have', because('element with no component (src/card/card.stories.tsx: DS-BARE)'), Object.assign(bare('DS-BARE'), SUB));
expect('UI-AFF-34 the seeds of an element with a component still hold those extending it', out('components', 'src/alt/alt.tsx', BTN, CARD, `screen ${ABOUT}`), bare('DS-BTN'));
expect('UI-AFF-36 it is named before a story that gives no component', because('element with no component (src/card/card.stories.tsx: DS-BARE)'), Object.assign({ 'src/aaa/a.stories.tsx': "import '../../.storybook/support/fit';\nexport default {};\n" }, bare('DS-BARE')));
eq('UI-AFF-36 the React Native layer says full run for it, not nothing', true, (variant(R, bare('DS-BARE'), CHANGED), run(RN, ['--root', R, 'select', '--target', 'target']).stderr.startsWith('ui-affected: full run\n')));

// ---- UI-AFF-48: stories files out of reach ----------------------------------------------------------------------
for (const ext of ['mjs', 'cjs', 'mts', 'cts', 'mdx', 'vue', 'svelte', 'astro']) {
  expect(`UI-AFF-48 a .${ext} stories file`, because(`unreadable stories file (src/card/card.stories.${ext})`), { [`src/card/card.stories.${ext}`]: '\n' });
}
expect('UI-AFF-48 a snapshot and a stylesheet so named are no stories files', SCREEN_ONLY, { 'src/card/__snapshots__/card.stories.tsx.snap': 'x\n', 'src/card/card.stories.module.css': '.a { }\n' });
{
  // a symbolic link, written as git does without link support, so the same on every platform
  const link = (root, rel, target) => {
    put(root, rel, target);
    const sha = fx.git(root, 'hash-object', '-w', rel).trim();
    fx.git(root, 'update-index', '--add', '--cacheinfo', `120000,${sha},${rel}`);
  };
  for (const [what, rel, target] of [['pointing into .storybook', 'src/shim', '../.storybook/support'], ['in .storybook', '.storybook/linked', '../src']]) {
    const root = project('');
    fx.git(root, 'config', 'core.symlinks', 'false');
    link(root, rel, target);
    fx.git(root, 'commit', '-q', '-m', 'link');
    fx.git(root, 'tag', '-f', 'target');
    put(root, HELPER, CHANGED[HELPER]);
    fx.git(root, 'commit', '-q', '-m', 'change', HELPER);
    eq(`UI-AFF-48 a symbolic link ${what} is a doubt`, because(`symbolic link (${rel})`), affected(root));
  }
}
{
  const root = project('app/');
  put(root, '.claude/project-layout.json', { appRoot: 'app' });
  put(root, '.claude/ui-affected.json', { tokens: ['design/tokens'], globalBase: ['.storybook'] });
  put(root, 'libs/x/x.stories.tsx', "import '../../app/.storybook/support/fit';\nexport const A = { parameters: { ds: 'DS-BTN' } };\n");
  fx.commitAll(root, 'layout');
  fx.git(root, 'tag', '-f', 'target');
  put(root, `app/${HELPER}`, 'export const fit = () => 2;\n');
  fx.commitAll(root, 'change');
  eq('UI-AFF-48 a story outside the application root that reaches the helper is a doubt', because('story outside the application root (libs/x/x.stories.tsx)'), affected(root));
}

// ---- UI-AFF-49: leading slashes and substitutions ----------------------------------------------------------------
const main = (value) => ({ '.storybook/main.ts': `export default { alias: (n: string) => ({ a: ${value} }) };\n` });
for (const value of ["__dirname + '/support/fit.ts'", '`${__dirname}/support/fit.ts`', '`${path.join(__dirname, { a: 1 }.a)}/support/fit`', '`./support/${n}`', '`./support/fi${n}`', '`./support/fit${n}.ts`', "'/support/fit'"]) {
  expect(`UI-AFF-49 ${value} reaches the helper`, full(BASE_REASON), main(value));
}
for (const value of ['`./${n}`', '`${__dirname}/${n}`', '`./nothing/${n}`']) {
  expect(`UI-AFF-49 ${value} cannot be told`, lost('.storybook/main.ts', value), main(value));
}
expect('UI-AFF-49 a slash alone, and a template that points outside, name nothing', SCREEN_ONLY, main("[__dirname + '/' + n, `../src/${n}`, `${n}support`]"));
// the script lies below the Storybook directory, where its own folder is one a string could name
expect('UI-AFF-49 a slash alone names nothing in a subfolder either', SCREEN_ONLY, { '.storybook/preview.ts': "import './support/loader';\n", '.storybook/support/loader.ts': "export const at = (n) => __dirname + '/' + n;\n" });

// ---- an application root below the repository root: an entry file may import from outside it ------------------
{
  const root = project('app/');
  put(root, '.claude/project-layout.json', { appRoot: 'app' });
  put(root, '.claude/stack/pseudo.js', 'export const x = 1;\n');
  put(root, 'app/.storybook/preview.ts', "import '../../.claude/stack/pseudo.js';\n");
  put(root, 'app/.claude/unused', '');
  put(root, '.claude/ui-affected.json', { tokens: ['design/tokens'], globalBase: ['.storybook'] });
  fx.commitAll(root, 'layout');
  fx.git(root, 'tag', '-f', 'target');
  put(root, `app/${HELPER}`, 'export const fit = () => 2;\n');
  fx.commitAll(root, 'change');
  eq('UI-AFF-33 UI-AFF-34 with appRoot an entry import that leaves the application root is followed and no doubt', SCREEN_ONLY, affected(root));
}

// ---- the layer's own preview templates are followed with no doubt --------------------------------------------
for (const layer of ['ui-web', 'ui-react-native']) {
  const template = fs.readFileSync(path.join(fx.repo, 'stack', layer, 'templates', 'storybook-preview.ts'), 'utf8');
  const files = { '.storybook/preview.ts': template, 'design/style/tokens.css': ':root { }\n' };
  for (const name of ['ui-pseudo-locale.js', 'ui-determinism.js', 'ui-board-reporter.js']) files[`.claude/stack/ui/tooling/${name}`] = fs.readFileSync(path.join(UI, name), 'utf8');
  expect(`UI-AFF-36 the preview template of stack/${layer} leaves a helper a helper`, SCREEN_ONLY, files);
}

// ---- UI-WEB-617, UI-WEB-618, UI-WEB-619: the layers --------------------------------------------------------
const select = (script, root, args) => run(script, ['--root', root, 'select'].concat(args || ['--target', 'target']));
variant(R, {}, CHANGED);
let r = select(WEB, R);
eq('UI-WEB-617 the web select prints the screen the verdict names', `screen ${ABOUT}\n`, r.stdout);
eq('UI-WEB-619 and names the verdict on standard error', 'ui-affected: components\n', r.stderr);
r = select(RN, R);
eq('UI-WEB-618 the React Native select takes nothing from the screens: the run has no element', 'ui-rn-screenshots: skipped (no affected element)\n', r.stdout);
eq('UI-WEB-619 React Native names the verdict', 'ui-affected: components\n', r.stderr);
variant(R, { [HOME_STORY]: story(`export const A = { parameters: { screen: '${SHELL}' } };`) }, CHANGED);
eq('UI-WEB-617 a layout the verdict names selects the screens that name it', `layout ${SHELL}\nscreen ${ABOUT}\nscreen ${HOME}\n`, select(WEB, R).stdout);

const tokens = {};
for (let i = 10; i < 22; i++) tokens[`design/tokens/t${i}.json`] = '{}\n';
const reasons = Object.keys(tokens).map((p) => `reason: ${p}: token (design/tokens)`);
variant(R, {}, tokens);
for (const [what, script] of [['web', WEB], ['React Native', RN]]) {
  r = select(script, R);
  eq(`UI-WEB-619 ${what}: ten reasons and the count of the rest`, `${out('ui-affected: full run', ...reasons.slice(0, 10), 'and 2 more reasons')}\n`, r.stderr);
  check(`UI-WEB-619 ${what}: standard output is the element list alone`, r.stdout.startsWith('DS-') && !r.stdout.includes('reason'), r.stdout);
  eq(`UI-WEB-619 ${what}: --full prints its reason`, 'ui-affected: full run\nreason: --full: requested\n', select(script, R, ['--full']).stderr);
}
variant(R, {}, { 'design/tokens/t.json': '{}\n' });
eq('UI-WEB-619 one reason, no count line', 'ui-affected: full run\nreason: design/tokens/t.json: token (design/tokens)\n', select(WEB, R).stderr);
variant(R, {}, { 'README.md': 'changed\n' });
eq('UI-WEB-619 none is named too', 'ui-affected: none\n', select(WEB, R).stderr);

// ---- UI-BRD-91: the changes page of the board takes the screens the verdict names ------------------------------
{
  variant(R, {}, CHANGED);
  const board = require(path.join(UI, 'ui-board-changes.cjs'));
  const entry = (p, level) => ({ path: p, level });
  const entries = [entry(ABOUT, 'screen'), entry(HOME, 'screen'), entry(SHELL, 'layout')];
  const model = { entries, byPath: new Map(entries.map((e) => [e.path, e])), usedIn: new Map() };
  const sel = board.select(R, 'target', model);
  eq('UI-BRD-91 a screen the verdict names is listed, though no file of its folder changed', `components ${ABOUT}`, `${sel.verdict} ${sel.listed.map((e) => e.path).join(' ')}`);
}

// ---- UI-WEB-619: the job log of the merge-request screenshot job starts with the verdict ---------------------
for (const [layer, job, image] of [['ui-web', 'ui-web-screenshots-job.sh', 'UI_WEB_IMAGE'], ['ui-react-native', 'ui-rn-screenshots-job.sh', 'UI_RN_IMAGE']]) {
  const origin = project('');
  const top = tmp('ui-story-helpers-job');
  fx.git(top, 'clone', '-q', origin, 'work');
  const work = path.join(top, 'work');
  for (const name of ['ui', layer]) fx.copyDir(path.join(fx.repo, 'stack', name), path.join(work, '.claude', 'stack', name));
  put(work, 'README.md', 'changed\n');
  fx.git(work, 'add', 'README.md');
  fx.git(work, 'commit', '-q', '-m', 'change');
  const branch = fx.git(origin, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  const res = cp.spawnSync('sh', ['-c', `sh .claude/stack/${layer}/tooling/${job} mr 2>&1`], { cwd: work, encoding: 'utf8', env: Object.assign({}, process.env, { CI_JOB_IMAGE: '', [image]: 'x/playwright:v1.64.1-noble', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: branch }) });
  eq(`UI-WEB-619 ${job}: the job log names the verdict ahead of the list`, `ui-affected: none\n${job.replace('-job.sh', '')}: skipped (no affected element)\n`, res.stdout);
}

finish('ui-story-helpers - story helpers, entry files, doubts, readable parameters, screens in the verdict, the select of both layers and the job log');
