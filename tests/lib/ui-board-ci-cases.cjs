// tests/lib/ui-board-ci-cases.cjs — the cases of tests/ui-board-ci.test.sh (facts UI-BRD-17, UI-BRD-18, UI-BRD-20, UI-BRD-21 and the
// CI-FP facts they lean on): the two CI jobs of the board, `ui-web-board` (stack/ui-web) and `ui-react-native-board` (stack/ui-react-native).
//
// Method, as for the heavy jobs of the layers (tests/lib/ui-web-ci-rules-cases.cjs): each fragment is parsed (tests/lib/mini-yaml.cjs),
// the job is resolved as GitLab merges it (the defaults job, the consumer's hook last) and tests/lib/ci-rules-eval.cjs evaluates its
// `rules:` against a SIMULATED pipeline. The body of the React Native job, ui-rn-board-job.sh, is RUN in a fixture project with stand-ins
// for the package managers and for the Storybook build. Node core only; no GitLab, no network, no browser.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const ev = require('./ci-rules-eval.cjs');
const fx = require('./ui-board-fixture.cjs');

const REPO = path.join(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(REPO, ...p), 'utf8');
const WEB = yaml.parse(read('stack', 'ui-web', 'ci', 'ui-web-board.yml'));
// the screenshot job as GitLab merges it, which the board of the web layer shares its image, cache and input variables with
const shotsDefaults = ev.resolveJob(yaml.parse(read('stack', 'ui-web', 'ci', 'ui-web-screenshots.yml')), 'ui-web-screenshots', {});
const RN = yaml.parse(read('stack', 'ui-react-native', 'ci', 'ui-rn-board.yml'));
const SHOTS = yaml.parse(read('stack', 'ui-react-native', 'ci', 'ui-rn-screenshots.yml'));
const strip = (t) => t.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

const BASE = { CI_DEFAULT_BRANCH: 'main' };
const mr = (changed) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main' }), changed });
const push = (branch, changed) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: branch }), changed: changed || [] });
const tagPush = (tag) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: tag }), changed: [] });
const other = (source) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: source, CI_COMMIT_BRANCH: 'main' }), changed: [] });

// ---- UI-BRD-17: the job `ui-web-board`
const webJob = (hook) => ev.resolveJob(WEB, 'ui-web-board', hook ? { '.ui-web-board-project': hook } : {});
{
  const job = WEB['ui-web-board'];
  eq('UI-BRD-17 the fragment defines the job ui-web-board, its defaults and nothing else', JSON.stringify(['.ui-web-board-defaults', 'ui-web-board']), JSON.stringify(Object.keys(WEB)));
  check('UI-BRD-17 VEN-SEAM-9 every runnable job of the fragment starts with the basename of its layer, the rule of bootstrap.sh', Object.keys(WEB).filter((k) => !k.startsWith('.')).every((k) => k.startsWith('ui-web-')));
  eq('UI-BRD-17 the job is in the verify stage', 'verify', job.stage);
  const defaults = WEB['.ui-web-board-defaults'];
  eq('UI-BRD-17 UI-WEB-35 it runs on the image of the screenshot jobs, UI_WEB_IMAGE, with the same default', JSON.stringify(['$UI_WEB_IMAGE', shotsDefaults.variables.UI_WEB_IMAGE]), JSON.stringify([defaults.image, defaults.variables.UI_WEB_IMAGE]));
  eq('UI-WEB-124 UI-WEB-49 the first line of the script is the version preflight under the label of the board', 'UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh preflight', job.script[0]);
  eq('UI-BRD-17 UI-BRD-30 it installs, builds Storybook with the command the job script resolves, and then runs `build --storybook storybook-static` from the repository root', JSON.stringify([
    'UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh preflight',
    'UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh install',
    'UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh build',
    'node .claude/stack/ui/tooling/ui-board.cjs build --storybook storybook-static',
  ]), JSON.stringify(job.script));
  eq('UI-BRD-17 it is interruptible', true, job.interruptible);
  check('UI-BRD-17 it is blocking: no allow_failure, in the job or in a rule', job.allow_failure === undefined && job.rules.every((r) => r.allow_failure === undefined));
  check('UI-BRD-30 the script names no package manager and no Storybook command itself: the install and the build are the job script\'s', !/\b(?:npm|pnpm|yarn|storybook|apk|apt-get|pip)\b/.test(job.script.join('\n').replace(/\.claude\/stack\/[a-z-]+\/tooling\/[a-z-]+\.[a-z]+|--storybook storybook-static/g, '')));
  eq('UI-BRD-30 it waits for the build of the web image and for nothing else: no needs on ui-web-screenshots and no artifact of it', JSON.stringify([['ui-web-image-build'], undefined]), JSON.stringify([[].concat(job.needs), job.dependencies]));
  check('UI-BRD-30 the fragment names the screenshot job only in comments and in the job script it runs', !/ui-web-screenshots\b(?!-job\.sh)/.test(strip(read('stack', 'ui-web', 'ci', 'ui-web-board.yml'))));
  eq('UI-BRD-17 it extends its defaults, then the project hook (VEN-SEAM-10)', JSON.stringify(['.ui-web-board-defaults', '.ui-web-board-project']), JSON.stringify(job.extends));
  eq('UI-BRD-17 the output directory is the job artifact, exposed on the merge request', JSON.stringify({ expose_as: 'ui board', paths: ['ui-board/'], expire_in: '14 days' }), JSON.stringify(defaults.artifacts));
  eq('UI-BRD-17 the artifact is the directory the script writes by default', 'ui-board/', defaults.artifacts.paths[0]);
  check('UI-BRD-17 the script writes no other directory by default', !/--out/.test(job.script.join(' ')));
  check('UI-BRD-17 TOOL-IMG-14 the job waits for the build of the web image', [].concat(job.needs).includes('ui-web-image-build'));
  check('UI-BRD-17 the job is in the web layer and no rule looks at the files of the tree to tell the platforms apart', !/exists|sample\.tsx/.test(strip(read('stack', 'ui-web', 'ci', 'ui-web-board.yml'))) && !fs.existsSync(path.join(REPO, 'stack', 'ui', 'ci', 'ui-board.yml')) && !fs.existsSync(path.join(REPO, 'stack', 'ui', 'ci', 'ui-web-board.yml')));

  const rules = job.rules;
  eq('UI-BRD-17 two rules: the merge request, the push to the default branch', 2, rules.length);
  eq('UI-BRD-17 the first rule is the merge request event, compared with the default branch', JSON.stringify(['$CI_PIPELINE_SOURCE == "merge_request_event"', 'refs/heads/$CI_DEFAULT_BRANCH']), JSON.stringify([rules[0].if, rules[0].changes.compare_to]));
  eq('UI-BRD-17 UI-BRD-20 CI-FP-3 UI-WEB-94 the push to the default branch carries no filter, and uploads the dependency cache', JSON.stringify({ if: '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', variables: { UI_WEB_CACHE_POLICY: 'pull-push' } }), JSON.stringify(rules[1]));
  eq('UI-BRD-30 UI-WEB-93 UI-WEB-96 the job caches the download store of the manager its lockfile selects, as the screenshot job does, and restores it on a merge request', JSON.stringify([shotsDefaults.cache, 'pull']), JSON.stringify([defaults.cache, defaults.variables.UI_WEB_CACHE_POLICY]));
  eq('UI-WEB-93 the store directories are those of the screenshot job', JSON.stringify(['npm_config_cache', 'npm_config_store_dir', 'YARN_CACHE_FOLDER'].map((k) => shotsDefaults.variables[k])), JSON.stringify(['npm_config_cache', 'npm_config_store_dir', 'YARN_CACHE_FOLDER'].map((k) => defaults.variables[k])));
}

// the pipelines of a web tree
const WEB_TREE = ['src/ui/base/controls/button/design/button.json', 'src/app/layouts/main/main.component.ts', 'design/tokens/palette.css'];
const inWeb = (p, hook) => ev.evaluate(webJob(hook), p).included;
{
  // UI-BRD-20: the filter of a merge request
  const cases = [
    ['a design file of an entity', 'src/ui/base/controls/button/design/samples/default.html', true],
    ['a passport', 'src/features/profile/screens/home/design/home.json', true],
    ['a template below src', 'src/features/profile/screens/home/home.component.ts', true],
    ['a file of the design folder under the root', 'design/tokens/palette.css', true],
    ['the script of the layer', '.claude/stack/ui/tooling/ui-board.cjs', true],
    ['another file of the layer', '.claude/stack/ui/tooling/ui-composition.cjs', true],
    ['the fragment of the job', '.claude/stack/ui-web/ci/ui-web-board.yml', true],
    ['the config of the web layer, whose viewport is a width of the page', '.claude/ui-web.json', true],
    ['the config of the React Native layer, whose viewport is the other width of the page', '.claude/ui-react-native.json', true],
    ['.gitlab-ci.yml', '.gitlab-ci.yml', true],
    ['tsconfig.json at the root', 'tsconfig.json', true],
    ['tsconfig.base.json at the root, a file of the extends chain', 'tsconfig.base.json', true],
    ['a tsconfig of a project folder outside src', 'projects/app/tsconfig.app.json', true],
    ['a document outside every input', 'docs/notes.md', false],
    ['the readme', 'README.md', false],
    ['a package manifest: the Storybook build reads it (UI-BRD-31)', 'package.json', true],
    ['a package manifest of a workspace', 'projects/app/package.json', true],
    ['the lock file of the install', 'package-lock.json', true],
    ['the pnpm lock file', 'pnpm-lock.yaml', true],
    ['a .storybook file (UI-BRD-31)', '.storybook/main.ts', true],
    ['a .storybook file of a workspace project', 'projects/app/.storybook/preview.ts', true],
    ['a file that steers the install', '.npmrc', true],
    ['a file that steers the build', '.env.production', true],
    ['the layer of the screenshots, another fragment of it', '.claude/stack/ui-web/ci/ui-web-format.yml', true],
    ['the Storybook build script of the Angular layer', '.claude/stack/angular/tooling/angular-storybook-build.sh', true],
    ['a style file of the style layer (UI_WEB_STYLE_INPUT)', 'design/style/base.css', true],
    ['a token source (UI_WEB_TOKENS_INPUT)', 'design/tokens/colors.json', true],
    ['a component stylesheet outside src, an input of the source variable of the screenshot job (UI_WEB_SOURCE_INPUT)', 'libs/x/button.css', true],
    ['a json file that is no tsconfig, of the kinds of UI_WEB_SOURCE_INPUT', 'config/settings.json', true],
    ['a Markdown file, which no source kind names', 'libs/x/notes.md', false],
  ];
  for (const [what, file, expected] of cases) {
    eq(`UI-BRD-20 CI-FP-1 a merge request that changes ${what} ${expected ? 'holds' : 'does not hold'} the job`, expected, inWeb(mr([file])));
  }
  eq('UI-BRD-20 CI-FP-1 a merge request that changes nothing of the list does not hold the job, whatever else it changes', false, inWeb(mr(['docs/a.md', 'docs/b/c.md', 'tools/x.sh'])));
  eq('UI-BRD-20 CI-FP-1 a merge request of several files holds the job when one is an input', true, inWeb(mr(['docs/a.md', 'src/x/design/y.json'])));
  eq('UI-BRD-20 CI-FP-3 a push to the default branch holds the job whatever the commit changes', true, inWeb(push('main', ['docs/notes.md'])));
  eq('UI-BRD-20 CI-FP-3 a push to the default branch holds the job when the commit changes nothing', true, inWeb(push('main', [])));
  eq('UI-BRD-17 a push to another branch, a tag and a scheduled pipeline do not hold the job', 'false false false', [inWeb(push('task/5-x', ['src/a.ts'])), inWeb(tagPush('v1.2.3')), inWeb(other('schedule'))].join(' '));

  // CI-FP-2: the machinery part is not overridable; CI-FP-4: the layout-dependent part is three variables with defaults
  const job = webJob();
  const V = ['UI_WEB_BOARD_DESIGN_INPUT', 'UI_WEB_BOARD_GLOBAL_INPUT', 'UI_WEB_BOARD_SOURCE_INPUT'];
  eq('UI-BRD-20 CI-FP-4 the three variables and their defaults', JSON.stringify({ UI_WEB_BOARD_DESIGN_INPUT: 'src/**/design/**/*', UI_WEB_BOARD_GLOBAL_INPUT: 'design/**/*', UI_WEB_BOARD_SOURCE_INPUT: 'src/**/*' }),
    JSON.stringify(Object.fromEntries(V.map((k) => [k, job.variables[k]]))));
  // UI-BRD-31: the list adds every machinery path of the screenshot job and its three variables, with the defaults of UI-WEB-118
  const shotsRaw = yaml.parse(read('stack', 'ui-web', 'ci', 'ui-web-screenshots.yml'));
  const shotPaths = shotsRaw['ui-web-screenshots'].rules[0].changes.paths.filter((p) => !p.startsWith('$'));
  const boardPaths = WEB['ui-web-board'].rules[0].changes.paths;
  eq('UI-BRD-20 UI-BRD-31 CI-FP-2 the list is the machinery of the screenshot job, the fragment of the board, the two layer configs, the tsconfig files and the six variables, with no negation', JSON.stringify([...shotPaths, '.claude/stack/ui-web/ci/ui-web-board.yml', '.claude/ui-react-native.json', '**/tsconfig*.json', '$UI_WEB_BOARD_DESIGN_INPUT', '$UI_WEB_BOARD_GLOBAL_INPUT', '$UI_WEB_BOARD_SOURCE_INPUT', '$UI_WEB_STYLE_INPUT', '$UI_WEB_TOKENS_INPUT', '$UI_WEB_SOURCE_INPUT'].sort()), JSON.stringify([...boardPaths].sort()));
  eq('UI-BRD-31 UI-WEB-118 the style, token and source variables have the defaults of the screenshot job', JSON.stringify(['UI_WEB_STYLE_INPUT', 'UI_WEB_TOKENS_INPUT', 'UI_WEB_SOURCE_INPUT'].map((k) => shotsDefaults.variables[k])), JSON.stringify(['UI_WEB_STYLE_INPUT', 'UI_WEB_TOKENS_INPUT', 'UI_WEB_SOURCE_INPUT'].map((k) => job.variables[k])));
  const styleHook = { variables: { UI_WEB_STYLE_INPUT: 'brand/style/**/*', UI_WEB_TOKENS_INPUT: 'brand/tokens/**/*', UI_WEB_SOURCE_INPUT: 'web/**/*.{ts,html}' } };
  eq('UI-BRD-31 CI-FP-4 the style, token and source variables of the hook decide, and the hook cannot remove a machinery path', 'true true true false true true', [inWeb(mr(['brand/style/a.txt']), styleHook), inWeb(mr(['brand/tokens/a.txt']), styleHook), inWeb(mr(['web/x/a.ts']), styleHook), inWeb(mr(['libs/y/a.ts']), styleHook), inWeb(mr(['package-lock.json']), styleHook), inWeb(mr(['.storybook/main.ts']), styleHook)].join(' '));
  // A .txt file is of no kind of UI_WEB_SOURCE_INPUT, so the variables are told apart by it (the list errs wide: a source-kind file anywhere starts the job).
  eq('UI-BRD-31 the default style and token variables start the job through a file of no source kind', 'true true', [inWeb(mr(['design/style/a.txt'])), inWeb(mr(['design/tokens/a.txt']))].join(' '));
  const hook = { variables: { UI_WEB_BOARD_SOURCE_INPUT: '{web,projects}/**/*', UI_WEB_BOARD_DESIGN_INPUT: '{web,projects}/**/design/**/*', UI_WEB_BOARD_GLOBAL_INPUT: 'brand/**/*' } };
  eq('UI-BRD-20 CI-FP-4 the source variable of the hook starts the job, the default source directory no longer does', 'true false', [inWeb(mr(['projects/app/a.txt']), hook), inWeb(mr(['src/a.txt']), hook)].join(' '));
  eq('UI-BRD-20 CI-FP-4 the design and global variables of the hook', 'true false true false', [inWeb(mr(['web/x/design/p.txt']), hook), inWeb(mr(['src/x/design/p.txt']), hook), inWeb(mr(['brand/t.txt']), hook), inWeb(mr(['design/t.txt']), hook)].join(' '));
  eq('UI-BRD-20 CI-FP-2 an override never removes the machinery, tsconfig and the two layer configs included', 'true true true true true', [inWeb(mr(['.claude/stack/ui/tooling/ui-board.cjs']), hook), inWeb(mr(['.gitlab-ci.yml']), hook), inWeb(mr(['tsconfig.base.json']), hook), inWeb(mr(['.claude/ui-web.json']), hook), inWeb(mr(['.claude/ui-react-native.json']), hook)].join(' '));
  eq('UI-BRD-20 CI-FP-3 an override leaves the push to the default branch unfiltered', true, inWeb(push('main', ['docs/a.md']), hook));
  check('UI-BRD-20 CI-FP-1 a heavy job is no guard: ui-web-board is not among the unconditional jobs of CI-FP-5', !/ui-web-board/.test(read('docs', 'ci', 'mr-fast-path.md')));
}

// ---- UI-BRD-18, UI-BRD-21: the job `ui-react-native-board`
const rnJob = (hook) => ev.resolveJob(RN, 'ui-react-native-board', hook ? { '.ui-react-native-board-project': hook } : {});
const shots = (hook) => ev.resolveJob(SHOTS, 'ui-react-native-screenshots', hook ? { '.ui-react-native-screenshots-project': hook } : {});
const inRn = (p, hook) => ev.evaluate(rnJob(hook), p).included;
const inShots = (p, hook) => ev.evaluate(shots(hook), p).included;
{
  const job = RN['ui-react-native-board'];
  const readme = read('stack', 'ui-react-native', 'README.md');
  const tag = /^\| Layer image tag \| ([^|]+?) \|$/m.exec(readme)[1];
  eq('UI-BRD-18 the fragment defines the job, its defaults and nothing else', JSON.stringify(['.ui-react-native-board-defaults', 'ui-react-native-board']), JSON.stringify(Object.keys(RN)));
  eq('UI-BRD-18 the job is in the verify stage and waits for the build of the layer image', JSON.stringify(['verify', ['ui-react-native-image-build']]), JSON.stringify([job.stage, [].concat(job.needs)]));
  eq('UI-BRD-18 TOOL-IMG-4 it runs on the layer image, whose default is the image of the screenshot job', JSON.stringify(['$UI_RN_IMAGE', `$CI_REGISTRY_IMAGE/agent-core-ui-react-native:${tag}`, SHOTS['.ui-react-native-screenshots-defaults'].variables.UI_RN_IMAGE]), JSON.stringify([RN['.ui-react-native-board-defaults'].image, RN['.ui-react-native-board-defaults'].variables.UI_RN_IMAGE, SHOTS['.ui-react-native-screenshots-defaults'].variables.UI_RN_IMAGE]));
  eq('UI-BRD-18 it extends its defaults, then the project hook', JSON.stringify(['.ui-react-native-board-defaults', '.ui-react-native-board-project']), JSON.stringify(job.extends));
  eq('UI-BRD-18 it runs the job script and nothing else', JSON.stringify(['sh .claude/stack/ui-react-native/tooling/ui-rn-board-job.sh']), JSON.stringify(job.script));
  check('UI-BRD-18 it is interruptible and blocking', job.interruptible === true && job.allow_failure === undefined);
  eq('UI-BRD-18 UI-BRD-17 the artifact and expose_as are those of the web job, under a name of their own', JSON.stringify({ expose_as: 'ui board react native', paths: ['ui-board/'], expire_in: '14 days' }), JSON.stringify(RN['.ui-react-native-board-defaults'].artifacts));
  eq('UI-BRD-18 the Storybook build command and the dependency cache are those of the screenshot job', JSON.stringify([SHOTS['.ui-react-native-screenshots-defaults'].variables.UI_RN_STORYBOOK_BUILD, SHOTS['.ui-react-native-screenshots-defaults'].cache]), JSON.stringify([RN['.ui-react-native-board-defaults'].variables.UI_RN_STORYBOOK_BUILD, RN['.ui-react-native-board-defaults'].cache]));

  // UI-BRD-21: the input list is the screenshot job's, with the fragment of the board named
  const shotPaths = SHOTS['ui-react-native-screenshots'].rules[0].changes.paths;
  const boardPaths = job.rules[0].changes.paths;
  eq('UI-BRD-21 UI-BRD-33 UI-RN-25 UI-RN-65 the list is the one of ui-react-native-screenshots, and names the fragment of the board and the config of the web layer', JSON.stringify([...shotPaths, '.claude/stack/ui-react-native/ci/ui-rn-board.yml', '.claude/ui-web.json'].sort()), JSON.stringify([...boardPaths].sort()));
  eq('UI-BRD-21 the variables of the list and their defaults are those of the screenshot job', JSON.stringify(['UI_RN_STYLE_INPUT', 'UI_RN_TOKENS_INPUT', 'UI_RN_DESIGN_INPUT', 'UI_RN_SOURCE_INPUT'].map((k) => SHOTS['.ui-react-native-screenshots-defaults'].variables[k])), JSON.stringify(['UI_RN_STYLE_INPUT', 'UI_RN_TOKENS_INPUT', 'UI_RN_DESIGN_INPUT', 'UI_RN_SOURCE_INPUT'].map((k) => RN['.ui-react-native-board-defaults'].variables[k])));
  eq('UI-BRD-21 the merge request rule is compared with the default branch', JSON.stringify(['$CI_PIPELINE_SOURCE == "merge_request_event"', 'refs/heads/$CI_DEFAULT_BRANCH']), JSON.stringify([job.rules[0].if, job.rules[0].changes.compare_to]));
  eq('UI-BRD-21 CI-FP-3 the push to the default branch has no filter, and uploads the dependency cache', JSON.stringify({ if: '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', variables: { UI_RN_CACHE_POLICY: 'pull-push' } }), JSON.stringify(job.rules[1]));
  eq('UI-BRD-21 two rules only: no React Native tree filter, no release rule', 2, job.rules.length);
  // the same answers as the screenshot job, over every kind of changed path, and one more: the board's own fragment
  const probes = ['src/ui/base/controls/button/design/button.json', 'src/features/profile/screens/home/Home.tsx', 'design/tokens/t.json', 'design/style/reset.styles.ts', 'package.json', 'yarn.lock', 'pnpm-lock.yaml', '.storybook/main.ts', '.rnstorybook/index.ts', 'babel.config.js', 'metro.config.js', 'tsconfig.json', 'app.json', '.env.local',
    '.claude/stack/ui-react-native/tooling/ui-rn-samples.cjs', '.claude/stack/ui/tooling/ui-board.cjs', '.claude/ui-react-native.json', '.gitlab-ci.yml', 'README.md', 'docs/notes.md', 'assets/logo.png'];
  for (const f of probes) eq(`UI-BRD-21 a merge request that changes ${f} gives the board the answer of the screenshot job`, inShots(mr([f])), inRn(mr([f])));
  eq('UI-BRD-21 a merge request that changes the fragment of the board holds the board', true, inRn(mr(['.claude/stack/ui-react-native/ci/ui-rn-board.yml'])));
  eq('UI-BRD-21 the fragment of the board does not start the screenshot job by itself, only through the layer directory', true, inShots(mr(['.claude/stack/ui-react-native/ci/ui-rn-board.yml'])));
  eq('UI-BRD-21 a merge request that changes only a document holds neither job', 'false false', [inRn(mr(['docs/notes.md'])), inShots(mr(['docs/notes.md']))].join(' '));
  eq('UI-BRD-21 CI-FP-3 a push to the default branch holds the board whatever the commit changes', true, inRn(push('main', ['docs/notes.md'])));
  eq('UI-BRD-21 a push to another branch, a tag and a schedule do not hold it', 'false false false', [inRn(push('task/5-x', ['src/a.ts'])), inRn(tagPush('v1.2.3')), inRn(other('schedule'))].join(' '));
  // CI-FP-4: the hook of the board
  const hook = { variables: { UI_RN_SOURCE_INPUT: '{app,packages}/**/*', UI_RN_DESIGN_INPUT: '{app,packages}/**/design/**/*', UI_RN_STYLE_INPUT: 'brand/style/**/*', UI_RN_TOKENS_INPUT: 'brand/tokens/**/*' } };
  eq('UI-BRD-21 CI-FP-4 the source variable of the hook of the board decides: a file kind the default list lacks is an input only through it', 'true false', [inRn(mr(['packages/a/b.txt']), hook), inRn(mr(['packages/a/b.txt']))].join(' '));
  eq('UI-BRD-21 CI-FP-4 the hook narrows nothing it does not name: the default source directory no longer starts the job', 'false', String(inRn(mr(['src/a.txt']), hook)));
  eq('UI-BRD-21 CI-FP-4 style and token variables', 'true true false', [inRn(mr(['brand/style/a.ts']), hook), inRn(mr(['brand/tokens/a.json']), hook), inRn(mr(['design/style/a.ts']), hook)].join(' '));
  eq('UI-BRD-21 CI-FP-2 an override never removes the machinery', 'true true', [inRn(mr(['package-lock.json']), hook), inRn(mr(['.claude/stack/ui/tooling/ui-board.cjs']), hook)].join(' '));
  // The source variable's default also matches a json file anywhere, so only a narrowed variable shows that the config paths are listed by name.
  eq('UI-BRD-21 UI-BRD-33 CI-FP-2 the two layer configs are machinery: they hold the board even when the source variable is narrowed', 'true true', [inRn(mr(['.claude/ui-web.json']), hook), inRn(mr(['.claude/ui-react-native.json']), hook)].join(' '));
  eq('UI-BRD-21 CI-FP-2 the list errs wide: a docs folder is not excluded by name, a Markdown file is no input of the source variable', 'false', String(inRn(mr(['docs/mockups/home.md']))));
  eq('UI-BRD-21 CI-FP-2 a mockup under docs that is an image kind is an input', true, inRn(mr(['docs/mockups/home.png'])));
}

// ---- UI-BRD-18: the body of the job, run
const FAKE_BUILD = path.join(__dirname, 'fake-storybook-build.cjs');
function stubs(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['npm', 'pnpm', 'yarn']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\n`, { mode: 0o755 });
  return bin;
}
function jobRoot(opts) {
  const root = tmp('ui-board-job');
  fx.build(root, 'rn');
  const o = opts || {};
  for (const rel of ['stack/ui', 'stack/ui-react-native']) fs.cpSync(path.join(REPO, ...rel.split('/')), path.join(root, '.claude', ...rel.split('/')), { recursive: true });
  if (o.lock !== false) put(root, 'package-lock.json', '{}');
  if (o.storybook !== false) put(root, 'node_modules/storybook/package.json', '{}');
  if (o.rnw !== false) put(root, 'node_modules/react-native-web/package.json', '{}');
  return root;
}
function runJob(root, env) {
  const log = path.join(root, 'stub.log');
  fs.rmSync(log, { force: true });
  const bin = stubs(tmp('ui-board-stubs'));
  const r = cp.spawnSync('sh', ['.claude/stack/ui-react-native/tooling/ui-rn-board-job.sh'], {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, UI_RN_STORYBOOK_BUILD: `node ${JSON.stringify(FAKE_BUILD)}` }, env || {}),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
}
{
  const root = jobRoot();
  const r = runJob(root);
  eq('UI-BRD-18 the job body exits 0 on a project with a lockfile, Storybook and react-native-web', 0, r.status);
  eq('UI-BRD-18 it installs from the lockfile, then builds Storybook, once each, in that order', JSON.stringify(['npm ci --no-audit --no-fund', 'build samples=1 composed=1']), JSON.stringify(r.calls));
  check('UI-BRD-18 it runs ui-rn-samples.cjs and `ui-board.cjs stories` before the build: both story files are there', fs.existsSync(path.join(root, '.ui-rn-samples', 'samples.stories.tsx')) && fs.existsSync(path.join(root, '.ui-board-samples', 'composed.stories.tsx')));
  check('UI-BRD-18 the board is written into ui-board/ from the build, which is copied below storybook/', fs.existsSync(path.join(root, 'ui-board', 'index.html')) && fs.existsSync(path.join(root, 'ui-board', 'storybook', 'index.json')));
  check('UI-BRD-18 the last line of the job is the line of the board', /ui-board: wrote 10 entities\n$/.test(r.stdout), r.stdout);
  const page = fs.readFileSync(path.join(root, 'ui-board', 'entities', ...`${fx.ENT.button.dir}.html`.split('/')), 'utf8');
  const homePage = fs.readFileSync(path.join(root, 'ui-board', 'entities', ...`${fx.ENT.home.dir}.html`.split('/')), 'utf8');
  check('UI-BRD-18 UI-BRD-15 a screen in a layout is a frame onto its composed story, found in the build the job made, and the layout and screen samples have plain stories', (homePage.match(/storybook\/iframe\.html\?id=story-\d+&amp;viewMode=story/g) || []).length === 2 && !homePage.includes('no layout'));
  check('UI-BRD-18 a state of the board is a frame onto a story of that build', /<iframe src="[^"]*storybook\/iframe\.html\?id=story-\d+&amp;viewMode=story"/.test(page));

  const none = jobRoot({ lock: false });
  const noLock = runJob(none);
  eq('UI-BRD-18 a tree with no lockfile is exit 2 before the build, with the label of the board job', JSON.stringify([2, true, []]), JSON.stringify([noLock.status, /^ui-rn-board: no lockfile/m.test(noLock.stderr), noLock.calls]));
  const own = runJob(jobRoot({ lock: false }), { UI_RN_INSTALL: 'echo own-install >> "$STUB_LOG"' });
  eq('UI-BRD-18 UI_RN_INSTALL replaces the install, as for the screenshot job', JSON.stringify([0, ['own-install', 'build samples=1 composed=1']]), JSON.stringify([own.status, own.calls]));
  const noRnw = runJob(jobRoot({ rnw: false }));
  eq('UI-BRD-18 UI-RN-50 a tree without react-native-web is exit 2 before the build, naming the package', JSON.stringify([2, true, ['npm ci --no-audit --no-fund']]), JSON.stringify([noRnw.status, /ui-rn-board: the package react-native-web is missing/.test(noRnw.stderr), noRnw.calls]));
  const custom = jobRoot();
  const c = runJob(custom, { UI_RN_STORYBOOK_BUILD: `sh -c 'echo custom-build >> "$STUB_LOG"; node ${JSON.stringify(FAKE_BUILD)}'` });
  eq('UI-BRD-18 UI_RN_STORYBOOK_BUILD is the build command', JSON.stringify([0, ['npm ci --no-audit --no-fund', 'custom-build', 'build samples=1 composed=1']]), JSON.stringify([c.status, c.calls]));
  const yarn = jobRoot({ lock: false });
  put(yarn, 'yarn.lock', '');
  const y = runJob(yarn);
  eq('UI-BRD-18 the lockfile names the tool, as for the screenshot job', JSON.stringify([0, ['yarn install --frozen-lockfile', 'build samples=1 composed=1']]), JSON.stringify([y.status, y.calls]));
}

finish('the two board jobs have the shape, the rules, the artifact and the input lists of the facts, ui-web-board is a job of the web layer with no file-existence rule, the filter (tsconfig included) and the consumer override behave as for the other heavy jobs, and the body of ui-react-native-board installs, writes the stories, builds Storybook and then the board');
