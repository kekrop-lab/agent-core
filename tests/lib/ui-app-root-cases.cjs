// tests/lib/ui-app-root-cases.cjs — the cases of tests/ui-app-root.test.sh (facts UI-ROOT-1..13, UI-ROOT-18, UI-ROOT-19): the scripts
// of the layers ui, ui-web, ui-react-native, angular and react, run as child processes against ONE fixture project laid out twice, with its
// application in the repository root and with it in `app/` (`.claude/project-layout.json` naming `app`), each started in the repository
// root and in `app/`. Every pair of runs must print the same bytes and exit with the same code (UI-ROOT-19), and each script is given
// a project that makes it print a finding, so that "equal" never means "equally empty". Node core and git only.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const { appFiles } = require('./ui-app-root-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const repo = path.resolve(__dirname, '..', '..');
const ui = (f) => path.join(stackDir(), 'ui', 'tooling', f);
const web = (f) => path.join(stackDir(), 'ui-web', 'tooling', f);
const rn = (f) => path.join(stackDir(), 'ui-react-native', 'tooling', f);
const ng = (f) => path.join(stackDir(), 'angular', 'tooling', f);
// stack/react in a tree of its own: beside stack/ui-react-native both claim `.tsx`.
const react = (f) => path.join(stackDir(['ui', 'ui-web', 'react']), 'react', 'tooling', f);

function git(cwd, args) {
  const r = cp.spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

// The built Storybook of the fake renderer, with the colour of the one story of the element.
function storybook(dir, color) {
  const importPath = './src/ui/base/controls/chip/chip.stories.tsx';
  put(dir, 'storybook-static/index.json', { v: 5, entries: { 'chip--default': { type: 'story', id: 'chip--default', name: 'default', title: 'chip', importPath } } });
  put(dir, 'storybook-static/chip--default.story.json', { ds: 'DS-CHIP', screen: null, state: 'default', color });
}

// Writes the fixture below `top` (the repository root): the application in `base` ('' or 'app/'), the configuration in the repository root.
function build(kind, files, opts) {
  const top = tmp(`ui-app-root-${kind}`);
  const base = kind === 'app' ? 'app/' : '';
  for (const [rel, content] of Object.entries(files)) put(top, base + rel, content);
  put(top, '.claude/ui-locale.json', { localeDir: 'locales' });
  put(top, '.claude/ui-linkage.json', { components: ['src'] });
  put(top, '.claude/ui-affected.json', { roots: ['src', 'design/style'], tokens: ['design/tokens'] });
  // read from the repository root by the structure check and the board (UI-ROOT-1, UI-ROOT-7); each changes what the script prints
  if (!(opts && opts.noReaders)) {
    put(top, '.claude/ui-structure.json', { domainWords: ['chip'] });
    put(top, '.claude/ui-web.json', { viewport: '640x480', boardWidths: [500, 700] });
    put(top, '.claude/ui-react-native.json', { viewport: '300x600', boardWidths: [300, 320] });
  }
  storybook(top, '255,0,0');
  if (kind === 'app') storybook(path.join(top, 'app'), '255,0,0');
  if (kind === 'app') put(top, '.claude/project-layout.json', { appRoot: 'app' });
  git(top, ['init', '-q', '-b', 'main']);
  git(top, ['add', '-A']);
  git(top, ['commit', '-q', '-m', 'base']);
  git(top, ['branch', 'base']);
  return { top, base, app: path.join(top, base === '' ? '.' : 'app') };
}

// Changes `files` (relative to the application root) and the files of the repository root `outside`, and commits.
function commit(fx, files, outside) {
  for (const [rel, content] of Object.entries(files)) put(fx.top, fx.base + rel, content);
  for (const [rel, content] of Object.entries(outside || {})) put(fx.top, rel, content);
  git(fx.top, ['add', '-A']);
  git(fx.top, ['commit', '-q', '-m', 'change']);
}

// The files below `dir` with their bytes, as one string, for the comparison of a written directory.
function treeOf(dir) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const child = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) walk(child);
      else out.push(`${child}\n${fs.readFileSync(path.join(dir, child), 'utf8')}`);
    }
  };
  walk('');
  return out.join('\n--\n');
}

const rootLayout = build('root', appFiles());
const appLayout = build('app', appFiles());

// Runs `script args` three ways and compares them: the project in the repository root (the reference), the project in app/ started
// in the repository root and started in app/. `marker` is a text the reference output must hold (a finding), `code` its exit code.
function same(label, script, args, marker, code) {
  const ref = run(script, args, { cwd: rootLayout.top });
  eq(`${label}: the reference exit code`, code, ref.status);
  if (marker !== null) check(`${label}: the reference output holds a finding`, ref.stdout.includes(marker) || ref.stderr.includes(marker), `[${marker}] not in ${JSON.stringify(ref.stdout)} ${JSON.stringify(ref.stderr)}`);
  for (const [where, cwd] of [['from the repository root', appLayout.top], ['from app/', appLayout.app]]) {
    const got = run(script, args, { cwd });
    eq(`${label} (${where}): stdout`, ref.stdout, got.stdout);
    eq(`${label} (${where}): stderr`, ref.stderr, got.stderr);
    eq(`${label} (${where}): exit code`, ref.status, got.status);
  }
  return ref;
}

// ---- UI-ROOT-7, UI-ROOT-19: every script, equal findings in both layouts and from both directories ---------------------------
same('UI-ROOT-19 ui-linkage check', ui('ui-linkage.cjs'), ['check'], 'UNKNOWN src/ghost.ts: DS-GHOST@1 names no palette element', 1);
same('UI-ROOT-19 ui-linkage check prints the debt line with a path relative to the application root', ui('ui-linkage.cjs'), ['check'], 'DEBT src/legacy/old.ts: DS-CHIP@1 declared, current version is 2', 1);
same('UI-ROOT-19 ui-linkage map', ui('ui-linkage.cjs'), ['map'], '"src/legacy/old.ts"', 0);
same('UI-ROOT-19 ui-locale check', ui('ui-locale.cjs'), ['check'], 'PARITY-MISSING de b', 1);
same('UI-ROOT-19 ui-structure check', ui('ui-structure.cjs'), ['check'], 'src/ui/base/controls/orphan', 1);
same('UI-ROOT-19 ui-estimate', ui('ui-estimate.cjs'), ['mockups/m1'], 'STALE mockups/m1/index.html:1: DS-CHIP@9 tagged, current version is 2', 1);
same('UI-ROOT-19 ui-estimate --json argument', ui('ui-estimate.cjs'), ['mockups/m1', '--allow-untagged'], 'STALE', 1);
same('UI-ROOT-19 ui-web-class-ownership', web('ui-web-class-ownership.cjs'), [], 'SCOPE src/ui/base/controls/chip/design/chip.css DS-CHIP', 1);
same('UI-ROOT-19 ui-web-stylelint globs', web('ui-web-stylelint.cjs'), ['globs'], 'src/ui/base/controls/chip/design/**/*.css', 0);
same('UI-ROOT-19 ui-web-screenshots select --full', web('ui-web-screenshots.cjs'), ['select', '--full'], 'DS-CHIP', 0);
same('UI-ROOT-19 ui-web-screenshots check-elements (a path argument below the application root)', web('ui-web-screenshots.cjs'), ['check-elements', '--elements', 'elements.txt'], 'check-elements OK', 0);
same('UI-ROOT-19 ui-web-a11y check-routes (a path argument below the application root)', web('ui-web-a11y.cjs'), ['check-routes', '--routes', 'routes.txt'], null, 0);
same('UI-ROOT-19 ui-web-icons check', web('ui-web-icons.cjs'), ['check'], 'design/style/base.inline.css', 1);
same('UI-ROOT-19 ui-web-embed check', web('ui-web-embed.cjs'), ['check'], null, 0);
same('UI-ROOT-19 ui-rn-lint globs', rn('ui-rn-lint.cjs'), ['globs'], 'src/ui/base/controls/chip/design/**/*.styles.ts', 0);
same('UI-ROOT-19 ui-rn-screenshots check-elements', rn('ui-rn-screenshots.cjs'), ['check-elements', '--elements', 'elements.txt'], 'check-elements OK', 0);
same('UI-ROOT-19 angular-structure.mjs src (the command of the layer, UI-ROOT-9)', ng('angular-structure.mjs'), ['src'], 'src/ui/blocks/forms/card/card.component.ts: [angular-structure/', 1);
same('UI-ROOT-7 UI-ROOT-9 UI-ROOT-19 react-structure.mjs src (the command of the layer)', react('react-structure.mjs'), ['src'], 'src/ui/base/controls/chip: [react-structure/palette]', 1);

// ---- UI-ROOT-5: an explicit --root names either directory; a path argument is taken as written when it exists ------------------
{
  const ref = run(ui('ui-linkage.cjs'), ['--root', rootLayout.top, 'check']);
  for (const dir of [appLayout.top, appLayout.app]) {
    const got = run(ui('ui-linkage.cjs'), ['--root', dir, 'check'], { cwd: os_tmpdir() });
    eq(`UI-ROOT-5 --root ${path.basename(dir)} gives the findings of the reference (stdout)`, ref.stdout, got.stdout);
    eq(`UI-ROOT-5 --root ${path.basename(dir)} gives the findings of the reference (exit code)`, ref.status, got.status);
  }
  const asWritten = run(web('ui-web-screenshots.cjs'), ['check-elements', '--elements', 'app/elements.txt'], { cwd: appLayout.top });
  eq('UI-ROOT-5 a path that exists from the working directory is taken as written', 0, asWritten.status);
  const nowhere = run(web('ui-web-screenshots.cjs'), ['check-elements', '--elements', 'nowhere.txt'], { cwd: appLayout.top });
  eq('UI-ROOT-5 a path that exists from neither is the usage error the command already gives', 2, nowhere.status);
  check('UI-ROOT-5 the usage error names the path', nowhere.stderr.includes('nowhere.txt'), nowhere.stderr);
}
function os_tmpdir() { return require('os').tmpdir(); }

// ---- UI-ROOT-5, UI-ROOT-18: the board is written where the command is started, with the bytes of the reference; the layer configs are read ---------
{
  const args = (out) => ['build', '--out', out, '--build-time', '2026-01-01T00:00:00Z'];
  const ref = run(ui('ui-board.cjs'), args('board-out'), { cwd: rootLayout.top });
  eq('UI-ROOT-18 ui-board build in the repository root layout exits 0', 0, ref.status);
  const reference = treeOf(path.join(rootLayout.top, 'board-out'));
  check('UI-ROOT-18 the board lists the entities with paths relative to the application root', reference.includes('src/ui/base/controls/chip'), reference.slice(0, 200));
  // The viewport and the board widths of .claude/ui-web.json and .claude/ui-react-native.json of the repository root show in the bytes.
  const plain = build('root', appFiles(), { noReaders: true });
  eq('UI-ROOT-7 the board of a project without the layer configs builds', 0, run(ui('ui-board.cjs'), args('board-out'), { cwd: plain.top }).status);
  check('UI-ROOT-7 the board widths and viewports of the configs in the repository root change the board (so the reader of them is judged)', treeOf(path.join(plain.top, 'board-out')) !== reference, 'equal');
  // A stale folder of the other directory is never taken: --out and the default come from the working directory (UI-ROOT-5).
  for (const [where, cwd, other] of [['repository root', appLayout.top, appLayout.app], ['app/', appLayout.app, appLayout.top]]) {
    const stale = path.join(other, 'ui-board');
    put(other, 'ui-board/stale.txt', 'a build of the other directory, with no marker of ui-board\n');
    for (const out of [['board-out'], []]) {
      fs.rmSync(path.join(cwd, out.length > 0 ? out[0] : 'ui-board'), { recursive: true, force: true });
      const got = run(ui('ui-board.cjs'), ['build', ...(out.length > 0 ? ['--out', out[0]] : []), '--build-time', '2026-01-01T00:00:00Z'], { cwd });
      const name = out.length > 0 ? out[0] : 'ui-board';
      eq(`UI-ROOT-5 ui-board build from the ${where} (${name}): exit code, with a stale ui-board in the other directory`, 0, got.status);
      eq(`UI-ROOT-18 ui-board build from the ${where} (${name}): the board is written to the working directory with the bytes of the reference`, reference, treeOf(path.join(cwd, name)));
      eq(`UI-ROOT-5 ui-board build from the ${where} (${name}): the stale folder is left as it was`, 'a build of the other directory, with no marker of ui-board\n', fs.readFileSync(path.join(stale, 'stale.txt'), 'utf8'));
    }
    fs.rmSync(stale, { recursive: true, force: true });
    fs.rmSync(path.join(cwd, 'ui-board'), { recursive: true, force: true });
    fs.rmSync(path.join(cwd, 'board-out'), { recursive: true, force: true });
  }
}

// ---- UI-ROOT-7, UI-ROOT-19: the configuration of the structure check, the tokens, the samples, a screenshot, the compare and the scan ------------------
{
  // .claude/ui-structure.json of the repository root: a domain word that prints a finding; one below app/ is never read.
  put(appLayout.app, '.claude/ui-structure.json', 'not json at all');
  same('UI-ROOT-1 UI-ROOT-19 ui-structure check reads .claude/ui-structure.json of the repository root', ui('ui-structure.cjs'), ['check'], '[ui-structure/domain-word]', 1);
  fs.rmSync(path.join(appLayout.app, '.claude'), { recursive: true, force: true });
  // The reference finds the stand-in through NODE_PATH (the script lies outside the project, as the layer image has it); with a layout file the
  // application root is looked at as well, so the same script finds the stand-in of app/node_modules with no NODE_PATH, from either directory.
  {
    const withPath = { env: Object.assign({}, process.env, { NODE_PATH: path.join(rootLayout.app, 'node_modules') }) };
    const noPath = { env: Object.assign({}, process.env, { NODE_PATH: '' }) };
    const ref = run(web('ui-web-tokens.cjs'), ['check'], Object.assign({ cwd: rootLayout.top }, withPath));
    eq('UI-ROOT-19 ui-web-tokens check: the reference exit code', 1, ref.status);
    check('UI-ROOT-19 ui-web-tokens check: the reference holds a finding', ref.stderr.includes('design/style/tokens.css is absent'), ref.stderr);
    for (const [where, cwd] of [['the repository root', appLayout.top], ['app/', appLayout.app]]) {
      const got = run(web('ui-web-tokens.cjs'), ['check'], Object.assign({ cwd }, noPath));
      eq(`UI-ROOT-19 ui-web-tokens check from ${where}: stderr`, ref.stderr, got.stderr);
      eq(`UI-ROOT-19 ui-web-tokens check from ${where}: exit code`, ref.status, got.status);
    }
  }
  const rnTokens = same('UI-ROOT-19 ui-rn-tokens check', rn('ui-rn-tokens.cjs'), ['check'], 'absent', 1);
  check('UI-ROOT-19 ui-rn-tokens names a path relative to the application root', !rnTokens.stderr.includes(path.sep + 'app' + path.sep), rnTokens.stderr);
  // The package lies in the node_modules of the project and the script outside it (a vendored copy elsewhere): without a layout file it is
  // not found, with the message and the exit code of before; with a layout file naming the application root it is found there.
  {
    const toolDir = tmp('ui-app-root-tool');
    const copy = (from, to) => { fs.mkdirSync(to, { recursive: true }); for (const e of fs.readdirSync(from, { withFileTypes: true })) { if (e.isDirectory()) copy(path.join(from, e.name), path.join(to, e.name)); else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name)); } };
    copy(path.join(repo, 'stack', 'ui'), path.join(toolDir, '.claude', 'stack', 'ui'));
    copy(path.join(repo, 'stack', 'ui-web'), path.join(toolDir, '.claude', 'stack', 'ui-web'));
    copy(path.join(repo, 'tooling'), path.join(toolDir, '.claude', 'tooling'));
    const tool = path.join(toolDir, '.claude', 'stack', 'ui-web', 'tooling', 'ui-web-tokens.cjs');
    const env = Object.assign({}, process.env, { NODE_PATH: '' });
    const sd = (rel) => ({ [`${rel}node_modules/style-dictionary/package.json`]: '{"name":"style-dictionary","version":"0.0.0","type":"module","exports":"./index.mjs"}', [`${rel}node_modules/style-dictionary/index.mjs`]: fs.readFileSync(path.join(__dirname, 'fake-style-dictionary.mjs'), 'utf8'), [`${rel}design/tokens/color.json`]: { color: { fg: { $value: '#000000', $type: 'color' } } } });
    const plainProject = tmp('ui-app-root-sd-plain');
    for (const [rel, content] of Object.entries(sd(''))) put(plainProject, rel, content);
    const none = run(tool, ['--root', plainProject, 'build'], { env });
    eq('UI-ROOT-2 without a layout file a package in the project that the script does not find is not looked for there (exit code)', 1, none.status);
    eq('UI-ROOT-2 without a layout file the message is the one of before', 'ui-web-tokens: style-dictionary cannot be loaded (ERR_MODULE_NOT_FOUND); install the version of the table in .claude/stack/ui-web/README.md, e.g. npm install --no-save style-dictionary@<version>', none.stderr.trim());
    const layoutProject = mini({ appRoot: 'app' }, sd(''));
    const found = run(tool, ['--root', layoutProject, 'build'], { env });
    eq('UI-ROOT-7 with a layout file the package of the application root is found (exit code)', 0, found.status);
    check('UI-ROOT-7 and the tokens are built below the application root', fs.existsSync(path.join(layoutProject, 'app', 'design', 'style', 'tokens.css')), found.stderr);
  }
  // A generated file is written below the application root whichever directory the command starts in.
  const written = (fx) => treeOf(path.join(fx.app, '.ui-rn-samples'));
  run(rn('ui-rn-samples.cjs'), [], { cwd: rootLayout.top });
  const sampleRef = written(rootLayout);
  check('UI-ROOT-19 ui-rn-samples lists the samples of the palette', sampleRef.includes('src/ui/base/controls/chip/design/samples/default.html'), sampleRef);
  for (const cwd of [appLayout.top, appLayout.app]) {
    fs.rmSync(path.join(appLayout.app, '.ui-rn-samples'), { recursive: true, force: true });
    eq('UI-ROOT-19 ui-rn-samples exits 0', 0, run(rn('ui-rn-samples.cjs'), [], { cwd }).status);
    eq('UI-ROOT-19 ui-rn-samples writes the bytes of the reference below the application root', sampleRef, written(appLayout));
    check('UI-ROOT-19 ui-rn-samples writes nothing to the repository root', !fs.existsSync(path.join(appLayout.top, '.ui-rn-samples')), 'written');
  }
  // The route coverage of the accessibility scan opens no browser: the printed route is not covered by any screen.
  same('UI-ROOT-19 ui-web-a11y scan (the route check, no element)', web('ui-web-a11y.cjs'), ['scan', '--elements', 'no-elements.txt', '--out', 'a11y-out', '--routes', 'routes.txt'], 'ROUTE-NOT-COVERED', 1);
  // A rendering of a sample with a stand-in for the browser, found in node_modules of the application root; the shot goes to the working directory.
  const shotArgs = ['src/ui/base/controls/chip/design/samples/default.html', '--out', 'shot-out'];
  const shotRun = (fx, cwd) => run(web('ui-web-shot.cjs'), shotArgs, { cwd, env: Object.assign({}, process.env, { FAKE_PW_LOG: path.join(fx.top, 'pw.log') }) });
  const shotRef = shotRun(rootLayout, rootLayout.top);
  eq('UI-ROOT-19 ui-web-shot in the repository root layout exits 0', 0, shotRef.status);
  const norm = (r, out) => r.stdout.split(out).join('<out>');
  for (const [where, cwd] of [['repository root', appLayout.top], ['app/', appLayout.app]]) {
    const got = shotRun(appLayout, cwd);
    eq('UI-ROOT-19 ui-web-shot from the ' + where + ': exit code', 0, got.status);
    eq('UI-ROOT-19 ui-web-shot from the ' + where + ': the line printed', norm(shotRef, path.join(rootLayout.top, 'shot-out')), norm(got, path.join(cwd, 'shot-out')));
    eq('UI-ROOT-19 ui-web-shot from the ' + where + ': the image is written to the working directory with the bytes of the reference', treeOf(path.join(rootLayout.top, 'shot-out')), treeOf(path.join(cwd, 'shot-out')));
  }
  // The compare with the renderer without a browser: the built Storybook is the one of the working directory.
  const FAKE = path.join(__dirname, 'fake-renderer.cjs');
  const compareArgs = ['compare', '--elements', 'elements.txt', '--out', 'shots-out', '--renderer', FAKE];
  const ref = same('UI-ROOT-19 ui-web-screenshots compare', web('ui-web-screenshots.cjs'), compareArgs, 'MISSING-BASELINE DS-CHIP default', 1);
  // A build of the other directory, left from before the move, decides nothing: each directory reads its own storybook-static.
  storybook(appLayout.top, '0,255,0'); // stale: a colour that would show if it were read
  storybook(rootLayout.top, '255,0,0');
  fs.mkdirSync(path.join(appLayout.top, 'shots-out'), { recursive: true });
  const fromTop = run(web('ui-web-screenshots.cjs'), compareArgs, { cwd: appLayout.top });
  const fromApp = run(web('ui-web-screenshots.cjs'), compareArgs, { cwd: appLayout.app });
  eq('UI-ROOT-5 compare from the repository root with a different storybook-static in each directory: the findings', ref.stdout, fromTop.stdout);
  eq('UI-ROOT-5 compare from app/ with a different storybook-static in each directory: the findings', ref.stdout, fromApp.stdout);
  // Make the two builds tell apart: the build of the repository root now holds no story.
  put(appLayout.top, 'storybook-static/index.json', { v: 5, entries: {} });
  const staleTop = run(web('ui-web-screenshots.cjs'), compareArgs, { cwd: appLayout.top });
  const appOwn = run(web('ui-web-screenshots.cjs'), compareArgs, { cwd: appLayout.app });
  check('UI-ROOT-5 the storybook-static of the working directory decides (repository root: its own, empty build)', staleTop.stdout !== appOwn.stdout, staleTop.stdout);
  eq('UI-ROOT-5 the storybook-static of the working directory decides (app/: its own build, the findings of the reference)', ref.stdout, appOwn.stdout);
  // The build of the other directory is never a fallback: with none in the repository root, the command started there does not read app/storybook-static.
  fs.rmSync(path.join(appLayout.top, 'storybook-static'), { recursive: true, force: true });
  const none = run(web('ui-web-screenshots.cjs'), compareArgs, { cwd: appLayout.top });
  eq('UI-ROOT-5 compare from the repository root with no storybook-static there, and one in app/: exit code 1', 1, none.status);
  check('UI-ROOT-5 and the build it looked for is the one of the working directory', none.stderr.includes(path.join(appLayout.top, 'storybook-static')), none.stderr);
  storybook(appLayout.top, '255,0,0');
}


// ---- UI-ROOT-5: the way a job script calls the checkers: started in the repository root, with its own relative paths --------------------------
// The job scripts run in the repository root and pass `--storybook storybook-static`, an element list and `--out` below the repository root, and
// the board without `--out`; the fragments collect `storybook-static` and `ui-board` there. No browser: the renderer of the fake.
{
  const FAKE = path.join(__dirname, 'fake-renderer.cjs');
  for (const fx of [rootLayout, appLayout]) put(fx.top, 'job-out/elements.txt', 'DS-CHIP\n');
  const jobArgs = ['compare', '--elements', 'job-out/elements.txt', '--out', 'job-out', '--storybook', 'storybook-static', '--renderer', FAKE];
  const ref = run(web('ui-web-screenshots.cjs'), jobArgs, { cwd: rootLayout.top });
  const got = run(web('ui-web-screenshots.cjs'), jobArgs, { cwd: appLayout.top });
  eq('UI-ROOT-5 a job-shaped compare in the application layout gives the findings of the root layout', ref.stdout, got.stdout);
  eq('UI-ROOT-5 a job-shaped compare in the application layout gives the exit code of the root layout', ref.status, got.status);
  check('UI-ROOT-5 the job-shaped compare finds a finding, so equal is not empty', ref.stdout.includes('MISSING-BASELINE DS-CHIP default'), ref.stdout);
  eq('UI-ROOT-5 the proposed baselines are collected in the repository root, where the job artifacts are', treeOf(path.join(rootLayout.top, 'job-out', 'DS-CHIP')), treeOf(path.join(appLayout.top, 'job-out', 'DS-CHIP')));
  check('UI-ROOT-5 and none is written below app/', !fs.existsSync(path.join(appLayout.app, 'job-out')), 'job-out in app/');
  fs.rmSync(path.join(rootLayout.top, 'ui-board'), { recursive: true, force: true });
  const boardArgs = ['build', '--storybook', 'storybook-static', '--build-time', '2026-01-01T00:00:00Z'];
  eq('UI-ROOT-5 the job-shaped board in the root layout exits 0', 0, run(ui('ui-board.cjs'), boardArgs, { cwd: rootLayout.top }).status);
  eq('UI-ROOT-5 the job-shaped board in the application layout exits 0', 0, run(ui('ui-board.cjs'), boardArgs, { cwd: appLayout.top }).status);
  eq('UI-ROOT-5 the default ui-board lies in the repository root with the bytes of the root layout', treeOf(path.join(rootLayout.top, 'ui-board')), treeOf(path.join(appLayout.top, 'ui-board')));
  check('UI-ROOT-5 and the default ui-board is not written below app/', !fs.existsSync(path.join(appLayout.app, 'ui-board')), 'ui-board in app/');
}

// ---- UI-ROOT-10: the affected lookup ---------------------------------------------------------------------------------
{
  for (const fx of [rootLayout, appLayout]) commit(fx, { 'src/ui/base/controls/chip/chip.ts': '// implements DS-CHIP@2\nexport const chip = 2;\n' }, { 'README.md': 'outside the application\n' });
  const ref = same('UI-ROOT-10 UI-ROOT-4 a changed component is listed relative to the application root, a change outside it is dropped', ui('ui-affected.cjs'), ['--target', 'base', '--json'], 'src/ui/base/controls/chip/chip.ts', 0);
  check('UI-ROOT-10 the list of the changed component is not a full run', !ref.stdout.includes('"full"'), ref.stdout);
  same('UI-ROOT-19 ui-web-screenshots select --target', web('ui-web-screenshots.cjs'), ['select', '--target', 'base'], 'DS-CHIP', 0);
  // The configuration file lies in the repository root, outside the application root, and is still a configuration change.
  for (const fx of [rootLayout, appLayout]) commit(fx, {}, { '.claude/ui-linkage.json': { components: ['src', 'lib'] } });
  const cfg = same('UI-ROOT-10 a changed .claude/ui-linkage.json is a full run, its path relative to the repository root', ui('ui-affected.cjs'), ['--target', 'base'], 'reason: .claude/ui-linkage.json: configuration (.claude/ui-linkage.json)', 0);
  check('UI-ROOT-10 the verdict is full run', cfg.stdout.startsWith('full run\n'), cfg.stdout);
  // No ignore entry hides it; the layout file counts as one too.
  for (const fx of [rootLayout, appLayout]) commit(fx, {}, { '.claude/ui-affected.json': { roots: ['src', 'design/style'], tokens: ['design/tokens'], ignore: ['.claude'] } });
  same('UI-ROOT-10 no ignore entry hides a changed configuration file', ui('ui-affected.cjs'), ['--target', 'base'], 'reason: .claude/ui-affected.json: configuration (.claude/ui-affected.json)', 0);
  // The layout file itself: written again in the application layout, written for the first time with `.` in the reference.
  commit(rootLayout, {}, { '.claude/project-layout.json': '{ "appRoot": "." }\n' });
  commit(appLayout, {}, { '.claude/project-layout.json': '{ "appRoot": "app" }\n' });
  same('UI-ROOT-10 a changed layout file is a configuration change, listed relative to the repository root', ui('ui-affected.cjs'), ['--target', 'base'], 'reason: .claude/project-layout.json: configuration (.claude/project-layout.json)', 0);
}

// A small project with the application in app/, for the cases of a layout file and a configuration the fixture above does not hold.
// `.git` marks the top of the work tree, as it does in a real checkout.
function mini(layout, files, config) {
  const top = tmp('ui-app-root-mini');
  put(top, '.git/HEAD', 'ref: refs/heads/main\n');
  if (layout !== null) put(top, '.claude/project-layout.json', layout);
  fs.mkdirSync(path.join(top, 'app'), { recursive: true });
  for (const [rel, content] of Object.entries(files || {})) put(top, `app/${rel}`, content);
  for (const [rel, content] of Object.entries(config || {})) put(top, `.claude/${rel}`, content);
  return top;
}

// ---- UI-ROOT-2: the value `.`, an absent key and an absent file are one case ---------------------------------------------------------
{
  const plain = build('root', appFiles()).top;
  const dot = rootLayout.top; // holds `{ "appRoot": "." }` since the commit above
  for (const [what, text] of [['an explicit `.`', '{ "appRoot": "." }\n'], ['no key', '{}\n']]) {
    const top = build('root', appFiles()).top;
    put(top, '.claude/project-layout.json', text);
    for (const [name, script, args] of [['ui-linkage check', ui('ui-linkage.cjs'), ['check']], ['ui-locale check', ui('ui-locale.cjs'), ['check']], ['ui-structure check', ui('ui-structure.cjs'), ['check']], ['angular-structure', ng('angular-structure.mjs'), ['src']]]) {
      const a = run(script, args, { cwd: plain });
      const b = run(script, args, { cwd: top });
      eq(`UI-ROOT-2 ${name}: ${what} prints the bytes of a project with no layout file`, a.stdout + a.stderr, b.stdout + b.stderr);
      eq(`UI-ROOT-2 ${name}: ${what} exits with the code of a project with no layout file`, a.status, b.status);
    }
  }
  const a = run(ui('ui-linkage.cjs'), ['check'], { cwd: plain });
  const b = run(ui('ui-linkage.cjs'), ['check'], { cwd: dot });
  eq('UI-ROOT-2 the value . prints the bytes of a project with no layout file', a.stdout, b.stdout);
}

// ---- UI-ROOT-3: a path of a `.claude/ui-*.json` file is relative to the application root, the file is read from the repository root ------------
{
  const top = mini({ appRoot: 'app' }, { 'src/a.ts': "t('a')\n", 'locales/en.json': { a: 'x' }, 'app/.claude/ui-locale.json': 'not json at all' }, { 'ui-locale.json': { localeDir: 'locales', sources: ['src'] } });
  for (const cwd of [top, path.join(top, 'app')]) {
    const r = run(ui('ui-locale.cjs'), ['check'], { cwd });
    eq('UI-ROOT-3 "localeDir" and "sources" name app/locales and app/src, read from .claude/ of the repository root (the line)', 'ui-locale: OK (1 locales, 1 keys)', r.stdout.trim());
    eq('UI-ROOT-3 and a .claude/ui-locale.json below app/ is never read (exit)', 0, r.status);
  }
  // The refusals of the rule apply to the application root: a path that leaves it, or is absolute, is refused as it was refused outside the repository.
  for (const [what, file, config, expected] of [
    ['a components entry that leaves the application root', 'ui-linkage.json', { components: ['../app'] }, 'config: key "components" entry "../app" must be a repo-root-relative path inside the repository'],
    ['an absolute tsconfig', 'ui-linkage.json', { tsconfig: '/etc/tsconfig.json' }, 'config: key "tsconfig" must be a repo-root-relative path inside the repository, got "/etc/tsconfig.json"'],
    ['a localeDir that leaves the application root', 'ui-locale.json', { localeDir: '../locales' }, 'config: key "localeDir" must be a repo-root-relative path inside the repository, got "../locales"'],
  ]) {
    const bad = mini({ appRoot: 'app' }, { 'src/a.ts': 'export const a = 1;\n', 'locales/en.json': { a: 'x' } }, { [file]: config });
    for (const cwd of [bad, path.join(bad, 'app')]) {
      const r = run(file === 'ui-linkage.json' ? ui('ui-linkage.cjs') : ui('ui-locale.cjs'), ['check'], { cwd });
      eq(`UI-ROOT-3 ${what} is a usage error (exit)`, 2, r.status);
      eq(`UI-ROOT-3 ${what} is a usage error (message)`, expected, r.stderr.trim().replace(/^ui-[a-z]+: /, ''));
    }
  }
}

// ---- UI-ROOT-2, UI-ROOT-13: the shared reader is loaded only when a layout file exists ------------------------------------------------------
{
  eq('UI-ROOT-1 the path of the layout file is the one of the shared reader', require(path.join(repo, 'tooling', 'project-layout.cjs')).LAYOUT_FILE, require(ui('ui-root.cjs')).LAYOUT_FILE);
  // A copy of the layer tooling with no tooling/project-layout.cjs beside it, as a fixture that simulates an install may hold.
  const bare = tmp('ui-app-root-bare');
  for (const f of ['ui-root.cjs', 'ui-entities.cjs']) put(bare, `.claude/stack/ui/tooling/${f}`, fs.readFileSync(ui(f)));
  const probe = path.join(bare, 'probe.cjs');
  fs.writeFileSync(probe, "const r = require('./.claude/stack/ui/tooling/ui-root.cjs');\ntry { process.stdout.write(`${r.appRootOf(process.argv[2])}|${r.repoRootOf(process.argv[2])}`); } catch (e) { process.stdout.write(`${e.code || e.name}`); }\n");
  const plain = tmp('ui-app-root-plain');
  const none = run(probe, [plain]);
  eq('UI-ROOT-2 with no layout file the roots are the starting directory and nothing else has to be installed', `${plain}|${plain}`, none.stdout);
  const withFile = mini({ appRoot: 'app' }, {});
  const missing = run(probe, [withFile]);
  eq('UI-ROOT-13 with a layout file and no shared reader the command does not go on with the repository root', 'MODULE_NOT_FOUND', missing.stdout);
}

// ---- UI-ROOT-6: a configured path that repeats the application root -----------------------------------------------------------------------
{
  const msg = (key, file, rel) => [`config: key "${key}" in ${file}`, JSON.stringify(rel), 'write "', 'without the "app/" prefix'];
  const cases = [
    ['ui-linkage.json components', ui('ui-linkage.cjs'), ['check'], { 'src/a.ts': 'export const a = 1;\n' }, { 'ui-linkage.json': { components: ['app/src'] } }, '.claude/ui-linkage.json', 'components', 'app/src', '"src"'],
    ['ui-linkage.json tsconfig', ui('ui-linkage.cjs'), ['check'], { 'tsconfig.json': '{}\n' }, { 'ui-linkage.json': { tsconfig: 'app/tsconfig.json' } }, '.claude/ui-linkage.json', 'tsconfig', 'app/tsconfig.json', '"tsconfig.json"'],
    ['ui-locale.json localeDir', ui('ui-locale.cjs'), ['check'], { 'locales/en.json': { a: 'x' } }, { 'ui-locale.json': { localeDir: 'app/locales' } }, '.claude/ui-locale.json', 'localeDir', 'app/locales', '"locales"'],
    ['ui-locale.json sources', ui('ui-locale.cjs'), ['check'], { 'src/a.ts': "t('a')\n" }, { 'ui-locale.json': { sources: ['app/src'] } }, '.claude/ui-locale.json', 'sources', 'app/src', '"src"'],
    ['ui-web.json style', web('ui-web-stylelint.cjs'), ['globs'], { 'design/style/a.css': '.a {}\n' }, { 'ui-web.json': { style: 'app/design/style' } }, '.claude/ui-web.json', 'style', 'app/design/style', '"design/style"'],
    ['ui-web.json screens setup', web('ui-web-stylelint.cjs'), ['globs'], { 'src/setup.js': 'x\n' }, { 'ui-web.json': { screens: [{ id: 'home', path: '/', setup: 'app/src/setup.js' }] } }, '.claude/ui-web.json', 'screens', 'app/src/setup.js', '"src/setup.js"'],
    ['ui-react-native.json screens setup', rn('ui-rn-lint.cjs'), ['globs'], { 'src/setup.js': 'x\n' }, { 'ui-react-native.json': { screens: [{ id: 'home', path: '/', setup: 'app/src/setup.js' }] } }, '.claude/ui-react-native.json', 'screens', 'app/src/setup.js', '"src/setup.js"'],
    ['ui-react-native.json tokens', rn('ui-rn-lint.cjs'), ['globs'], { 'design/tokens/a.json': {} }, { 'ui-react-native.json': { tokens: 'app/design/tokens' } }, '.claude/ui-react-native.json', 'tokens', 'app/design/tokens', '"design/tokens"'],
  ];
  for (const [label, script, args, files, config, file, key, rel, fixed] of cases) {
    const top = mini({ appRoot: 'app' }, files, config);
    const outcomes = [];
    for (const cwd of [top, path.join(top, 'app')]) {
      const r = run(script, args, { cwd });
      eq(`UI-ROOT-6 ${label}: exit code 2`, 2, r.status);
      eq(`UI-ROOT-6 ${label}: nothing on stdout`, '', r.stdout);
      for (const part of [`config: key "${key}" in ${file}`, JSON.stringify(rel), `write ${fixed}`, 'without the "app/" prefix']) check(`UI-ROOT-6 ${label}: the message holds [${part}]`, r.stderr.includes(part), r.stderr);
      eq(`UI-ROOT-6 ${label}: one line`, 1, r.stderr.trim().split('\n').length);
      outcomes.push(r.stderr);
    }
    eq(`UI-ROOT-6 ${label}: the message does not depend on the starting directory`, outcomes[0], outcomes[1]);
  }
  void msg;
  // A path that exists below the application root is never judged by the rule, and one that exists nowhere is judged as before.
  const below = mini({ appRoot: 'app' }, { 'app/src/a.ts': '// implements DS-X@1\n' }, { 'ui-linkage.json': { components: ['app/src'] } });
  const exists = run(ui('ui-linkage.cjs'), ['check'], { cwd: below });
  eq('UI-ROOT-6 a path below the application root is read there (exit)', 1, exists.status);
  check('UI-ROOT-6 a path below the application root is read there (the declaration is found as app/src/a.ts)', exists.stdout.includes('UNKNOWN app/src/a.ts: DS-X@1'), exists.stdout);
  const nowhere = mini({ appRoot: 'app' }, { 'src/a.ts': 'export const a = 1;\n' }, { 'ui-linkage.json': { components: ['app/gone'] } });
  const absent = run(ui('ui-linkage.cjs'), ['check'], { cwd: nowhere });
  eq('UI-ROOT-6 a path absent in both places is judged as before (exit)', 0, absent.status);
  eq('UI-ROOT-6 a path absent in both places is judged as before (line)', 'ui-linkage: OK (0 elements, 0 components)', absent.stdout.trim());
}

// ---- UI-ROOT-13: a layout file that cannot be used ends every script with exit 2, naming the file -----------------------------------
{
  const scripts = [
    ['ui-linkage', ui('ui-linkage.cjs'), ['check']], ['ui-locale', ui('ui-locale.cjs'), ['check']], ['ui-structure', ui('ui-structure.cjs'), ['check']],
    ['ui-estimate', ui('ui-estimate.cjs'), ['mockups']], ['ui-affected', ui('ui-affected.cjs'), ['--target', 'main']], ['ui-board', ui('ui-board.cjs'), ['build']],
    ['ui-web-screenshots', web('ui-web-screenshots.cjs'), ['select', '--full']], ['ui-web-stylelint', web('ui-web-stylelint.cjs'), ['globs']],
    ['ui-web-class-ownership', web('ui-web-class-ownership.cjs'), []], ['ui-web-icons', web('ui-web-icons.cjs'), ['check']], ['ui-web-embed', web('ui-web-embed.cjs'), ['check']],
    ['ui-web-tokens', web('ui-web-tokens.cjs'), ['check']], ['ui-web-a11y', web('ui-web-a11y.cjs'), ['scan', '--elements', 'e.txt', '--out', 'o']],
    ['ui-web-shot', web('ui-web-shot.cjs'), ['x.html', '--out', 'o']], ['ui-rn-lint', rn('ui-rn-lint.cjs'), ['globs']], ['ui-rn-samples', rn('ui-rn-samples.cjs'), []],
    ['ui-rn-tokens', rn('ui-rn-tokens.cjs'), ['check']], ['ui-rn-screenshots', rn('ui-rn-screenshots.cjs'), ['select', '--full']], ['angular-structure', ng('angular-structure.mjs'), ['src']],
  ];
  const bad = [
    ['an appRoot that leaves the repository', '{ "appRoot": "../x" }\n'], ['an appRoot below docs', '{ "appRoot": "docs" }\n'], ['an unknown key', '{ "root": "app" }\n'],
    ['an empty file', ''], ['an appRoot directory that does not exist', '{ "appRoot": "missing" }\n'],
  ];
  for (const [what, text] of bad) {
    const top = mini(text, { 'src/a.ts': 'export const a = 1;\n' });
    for (const [name, script, args] of scripts) {
      const r = run(script, args, { cwd: top });
      eq(`UI-ROOT-13 ${name} with ${what}: exit code 2`, 2, r.status);
      eq(`UI-ROOT-13 ${name} with ${what}: nothing on stdout`, '', r.stdout);
      check(`UI-ROOT-13 ${name} with ${what}: the message names the file`, r.stderr.includes('.claude/project-layout.json'), r.stderr);
    }
  }
}

// ---- UI-ROOT-11, UI-ROOT-13: the Designer write boundary -----------------------------------------------------------------------------------
{
  const hook = path.join(repo, 'stack', 'ui', 'hooks', 'designer-write-boundary.cjs');
  // The verdict of one write: 'allow', or the text of the denial.
  const verdict = (top, rel) => {
    const payload = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(top, ...rel.split('/')) }, cwd: top });
    const r = run(hook, [], { input: payload });
    eq(`UI-ROOT-11 the hook exits 0 for ${rel}`, 0, r.status);
    if (r.stdout === '') return 'allow';
    return JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason;
  };
  const cfg = { 'ui-design.json': { styleLayer: ['design/style'] } };
  const top = mini({ appRoot: 'app' }, {}, cfg);
  const entityCss = (p) => `${p}src/ui/base/controls/chip/design/chip.css`;
  eq('UI-ROOT-11 a design file of an entity below the application root is allowed', 'allow', verdict(top, entityCss('app/')));
  check('UI-ROOT-11 the same shape in the repository root is refused', verdict(top, entityCss('')).startsWith('**Blocked:'), verdict(top, entityCss('')));
  eq('UI-ROOT-11 a file of the style layer below the application root is allowed', 'allow', verdict(top, 'app/design/style/a.css'));
  check('UI-ROOT-11 the style layer path of the repository root is refused', verdict(top, 'design/style/a.css').startsWith('**Blocked:'), 'allowed');
  eq('UI-ROOT-11 the design directory below the application root is allowed', 'allow', verdict(top, 'app/design/mockup.html'));
  check('UI-ROOT-11 the design directory of the repository root is refused', verdict(top, 'design/mockup.html').startsWith('**Blocked:'), 'allowed');
  for (const rel of ['.claude/ui-design.json', '.claude/project-layout.json', 'app/src/ui/base/controls/chip/chip.ts', 'app/.claude/ui-design.json']) {
    check(`UI-ROOT-11 ${rel} is refused`, verdict(top, rel).startsWith('**Blocked:'), 'allowed');
  }
  // Without the layout file the verdicts are those of UI-DSG-6.
  const plain = mini(null, {}, cfg);
  eq('UI-ROOT-11 without the file a design file of an entity is allowed', 'allow', verdict(plain, 'src/ui/base/controls/chip/design/chip.css'));
  eq('UI-ROOT-11 without the file the style layer is allowed', 'allow', verdict(plain, 'design/style/a.css'));
  check('UI-ROOT-11 without the file a path below app/ is no entity folder', verdict(plain, 'app/src/ui/base/controls/chip/design/chip.css').startsWith('**Blocked:'), 'allowed');
  check('UI-ROOT-11 without the file a component is refused', verdict(plain, 'src/ui/base/controls/chip/chip.ts').startsWith('**Blocked:'), 'allowed');
  // The value `.` and a file without the key are the same case as no file.
  for (const text of ['{ "appRoot": "." }\n', '{}\n']) {
    const dot = mini(text, {}, cfg);
    eq(`UI-ROOT-11 ${text.trim()} allows the root layout`, 'allow', verdict(dot, 'src/ui/base/controls/chip/design/chip.css'));
    check(`UI-ROOT-11 ${text.trim()} refuses a component`, verdict(dot, 'src/ui/base/controls/chip/chip.ts').startsWith('**Blocked:'), 'allowed');
  }
  // UI-ROOT-13: a layout file that cannot be used refuses every write, even one that would be allowed.
  for (const text of ['{ "appRoot": "../x" }\n', '{ "bad": 1 }\n', '', '{ "appRoot": "missing" }\n']) {
    const broken = mini(text, {}, cfg);
    for (const rel of ['app/src/ui/base/controls/chip/design/chip.css', 'src/ui/base/controls/chip/design/chip.css']) {
      const v = verdict(broken, rel);
      check(`UI-ROOT-13 the Designer boundary refuses ${rel} when the layout file is ${JSON.stringify(text.trim())}`, v.startsWith("**Blocked: the Designer's write boundary cannot be read.**") && v.includes('.claude/project-layout.json'), v);
    }
  }
}

// ---- UI-ROOT-12, UI-ROOT-13: the Translator guard ------------------------------------------------------------------------------------------
{
  const guard = ui('ui-translator-guard.cjs');
  // 'allow' or the text of the refusal; the guard exits 2 with one line on standard error to block.
  const verdict = (top, rel) => {
    const payload = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(top, ...rel.split('/')) }, cwd: top });
    const r = run(guard, [], { input: payload });
    if (r.status === 0) return 'allow';
    eq(`UI-ROOT-12 the guard blocks ${rel} with exit code 2`, 2, r.status);
    return r.stderr;
  };
  const cfg = { 'ui-translator.json': { glossary: ['glossary/terms.md'] }, 'ui-locale.json': { localeDir: 'locales' } };
  const top = mini({ appRoot: 'app' }, {}, cfg);
  eq('UI-ROOT-12 a locale file below the application root is allowed', 'allow', verdict(top, 'app/locales/en.json'));
  eq('UI-ROOT-12 a locale file at any depth below the locale directory is allowed', 'allow', verdict(top, 'app/locales/de/common.json'));
  check('UI-ROOT-12 the locale directory of the repository root is refused', verdict(top, 'locales/en.json').startsWith('Blocked by the Translator write boundary:'), 'allowed');
  eq('UI-ROOT-12 a glossary entry names a file below the application root', 'allow', verdict(top, 'app/glossary/terms.md'));
  check('UI-ROOT-12 the glossary path of the repository root is refused', verdict(top, 'glossary/terms.md').startsWith('Blocked by the Translator write boundary:'), 'allowed');
  for (const rel of ['.claude/ui-locale.json', '.claude/project-layout.json', 'app/src/a.ts']) {
    check(`UI-ROOT-12 ${rel} is refused`, verdict(top, rel).startsWith('Blocked by the Translator write boundary:'), 'allowed');
  }
  const rootDir = mini({ appRoot: 'app' }, {}, { 'ui-translator.json': { glossary: [] }, 'ui-locale.json': { localeDir: '.' } });
  check('UI-ROOT-12 a localeDir that resolves to the application root is refused as it was refused at the repository root', verdict(rootDir, 'app/locales/en.json').includes('subdirectory'), verdict(rootDir, 'app/locales/en.json'));
  const plain = mini(null, {}, cfg);
  eq('UI-ROOT-12 without the file the locale directory is allowed', 'allow', verdict(plain, 'locales/en.json'));
  eq('UI-ROOT-12 without the file the glossary is allowed', 'allow', verdict(plain, 'glossary/terms.md'));
  check('UI-ROOT-12 without the file a path below app/ is refused', verdict(plain, 'app/locales/en.json').startsWith('Blocked by the Translator write boundary:'), 'allowed');
  for (const text of ['{ "appRoot": "../x" }\n', '{ "bad": 1 }\n', '', '{ "appRoot": "missing" }\n']) {
    const broken = mini(text, {}, cfg);
    for (const rel of ['app/locales/en.json', 'locales/en.json']) {
      const v = verdict(broken, rel);
      check(`UI-ROOT-13 the Translator guard refuses ${rel} when the layout file is ${JSON.stringify(text.trim())}`, v.startsWith('Blocked by the Translator write boundary:') && v.includes('.claude/project-layout.json'), v);
    }
  }
}

// ---- UI-ROOT-17: the fact-content check recognises the entity path shapes below the application root ----------------------------------
{
  const facts = path.join(repo, 'stack', 'docs', 'tooling', 'docs-facts.cjs');
  const entity = 'src/ui/base/a/b/design/b.css';
  // A repository with one fact that lists `asset`, every candidate file present, the layers line and the layout file as given.
  const corpus = (layers, layout, asset, uiDesign) => {
    const top = tmp('ui-app-root-facts');
    put(top, '.git/HEAD', 'ref: refs/heads/main\n');
    put(top, '.claude/docs-facts.json', { testPaths: ['tests'] });
    if (layers !== null) put(top, '.claude/instructions.yml', `# layers: ${layers}\nfiles:\n`);
    if (layout !== null) put(top, '.claude/project-layout.json', layout);
    if (uiDesign !== undefined) put(top, '.claude/ui-design.json', uiDesign);
    put(top, 'tests/keep.txt', 'x\n');
    put(top, 'docs/a.md', `### I-A-1 — First\n- **kind:** info\n- **assets:** ${asset}\n\nSome background.\n`);
    for (const f of [entity, `app/${entity}`, 'design/m.png', 'app/design/m.png', 'app/dsg/m.png', 'dsg/m.png']) put(top, f, `x${f}`);
    const init = run(facts, ['--root', top, 'init']);
    eq('UI-ROOT-17 init runs', 0, init.status);
    return top;
  };
  const check_ = (top) => run(facts, ['--root', top, 'check']);
  const UI = 'core,tooling,stack/docs,stack/ui';
  const red = (label, top, needle) => {
    const r = check_(top);
    eq(`${label}: red`, 1, r.status);
    check(`${label}: the message holds [${needle}]`, (r.stdout + r.stderr).includes(needle), r.stdout + r.stderr);
  };
  const green = (label, top) => {
    const r = check_(top);
    eq(`${label}: green`, 0, r.status);
    check(`${label}: the OK line`, r.stdout.includes('OK:'), r.stdout + r.stderr);
  };
  const app = { appRoot: 'app' };
  red('UI-ROOT-17 an entity design file below the application root is an error', corpus(UI, app, `app/${entity}`), `fact I-A-1: asset app/${entity}`);
  green('UI-ROOT-17 the same shape in the repository root is no entity folder', corpus(UI, app, entity));
  red('UI-ROOT-17 the default design directory below the application root is off-limits', corpus(UI, app, 'app/design/m.png'), 'fact I-A-1: asset app/design/m.png');
  green('UI-ROOT-17 the design directory of the repository root is not', corpus(UI, app, 'design/m.png'));
  red('UI-ROOT-17 a configured design directory is read below the application root', corpus(UI, app, 'app/dsg/m.png', { designDir: 'dsg' }), 'fact I-A-1: asset app/dsg/m.png');
  green('UI-ROOT-17 and not in the repository root', corpus(UI, app, 'dsg/m.png', { designDir: 'dsg' }));
  red('UI-ROOT-17 without the layout file the shape in the repository root is an error', corpus(UI, null, entity), `fact I-A-1: asset ${entity}`);
  green('UI-ROOT-17 without the layout file a path below app/ is no entity folder', corpus(UI, null, `app/${entity}`));
  for (const text of ['{ "appRoot": "../x" }\n', '{ "bad": 1 }\n', '', '{ "appRoot": "missing" }\n']) {
    const top = corpus(UI, text, 'design/m.png');
    red(`UI-ROOT-17 a layout file ${JSON.stringify(text.trim())} makes check fail, naming it`, top, '.claude/project-layout.json');
  }
  green('UI-ROOT-17 with stack/ui not selected a layout file that cannot be used is not read', corpus('core,tooling,stack/docs', '{ "bad": 1 }\n', 'design/m.png'));
  green('UI-ROOT-17 with no manifest the check behaves as before', corpus(null, '{ "bad": 1 }\n', entity));
}

finish('the scripts of the five layers give equal lines and exit codes for one project laid out in the repository root and in app/, started in either directory');
