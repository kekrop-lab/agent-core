// tests/lib/ui-rn-ci-cases.cjs — the cases of tests/ui-rn-ci.test.sh (facts UI-RN-15, UI-RN-17, UI-RN-22, UI-RN-25, UI-RN-26, UI-RN-28,
// UI-RN-35): the CI fragments of stack/ui-react-native are parsed (tests/lib/mini-yaml.cjs, no package
// needed), their versions are held equal to the table of the README, and the body of the two screenshot jobs is RUN in
// a fixture repository with stand-ins for npm and npx: it ends green before any install on an empty selection and
// installs, writes the sample stories, builds Storybook and compares the selected set otherwise. Also the two
// Storybook templates. Node core only; the shell is sh, as in the job.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const vm = require('vm');
const { check, eq, tmp, put, run, finish, pinsPlaywright, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const fx = require('./ui-rn-fixture.cjs');
const { installCases } = require('./ui-install-cases.cjs');

const LAYER = path.join(fx.repo, 'stack', 'ui-react-native');
const read = (rel) => readText(path.join(LAYER, ...rel.split('/')));
const fragment = (name) => yaml.parseFragment(read(`ci/${name}.yml`));
const FAKE = path.join(__dirname, 'fake-rn-renderer.cjs');

// ---- UI-RN-35: the version table ---------------------------------------------------------------------------
const readme = read('README.md');
const table = {};
{
  const section = readme.slice(readme.indexOf('## Tool versions'), readme.indexOf('## What selecting it does'));
  for (const m of section.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) if (m[1] !== 'tool' && !/^-+$/.test(m[1])) table[m[1]] = m[2];
}
eq('UI-RN-35 UI-FMT-3 the table lists Node, ESLint, the TypeScript parser (and its TypeScript), Prettier, Storybook, react-native-web, Playwright, @axe-core/playwright, axe-core, pnpm, Yarn and the tag of the layer image', '@axe-core/playwright|ESLint|Layer image tag|Node|Playwright|Prettier|Storybook|TypeScript|TypeScript parser|Yarn|axe-core|pnpm|react-native-web', Object.keys(table).sort().join('|'));
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;
for (const tool of ['Node', 'ESLint', 'TypeScript parser', 'TypeScript', 'Prettier', 'Storybook', 'react-native-web', 'Playwright', 'pnpm', 'Yarn']) {
  check(`UI-RN-35 ${tool} has one exact version, never a range or latest`, SEMVER.test(table[tool]), table[tool]);
}
check('UI-RN-35 TOOL-IMG-7 the layer image tag is v<recorded Playwright version>-<N>, never latest', new RegExp(`^v${table.Playwright.replace(/\./g, '\\.')}-[1-9][0-9]*$`).test(table['Layer image tag']), table['Layer image tag']);
// the default of UI_RN_IMAGE in every fragment of the layer (TOOL-IMG-6)
const RN_DEFAULT = `$CI_REGISTRY_IMAGE/agent-core-ui-react-native:${table['Layer image tag']}`;
// TOOL-IMG-4: the Dockerfile of the image repeats the table and holds neither Storybook nor react-native-web
{
  const dockerfile = readText(path.join(fx.repo, 'stack', 'ui-react-native', 'images', 'agent-core-ui-react-native', 'Dockerfile')).replace(/^\s*#.*$/gm, '');
  eq('TOOL-IMG-4 UI-RN-35 the image is built on the official Playwright image of the recorded Playwright version, exact tag', `FROM mcr.microsoft.com/playwright:v${table.Playwright}-noble`, (dockerfile.match(/^FROM .*$/m) || [''])[0]);
  const pkgs = {};
  for (const m of dockerfile.matchAll(/^\s+((?:@[a-z-]+\/)?[a-z-]+)@([0-9.]+)\b/gm)) pkgs[m[1]] = m[2];
  eq('TOOL-IMG-4 UI-RN-35 UI-RNA-20 UI-FMT-3 the Dockerfile installs exactly Playwright, axe, ESLint, the TypeScript parser, TypeScript, Prettier, pnpm and Yarn, each at the version of the table', JSON.stringify({ playwright: table.Playwright, '@axe-core/playwright': table['@axe-core/playwright'], 'axe-core': table['axe-core'], eslint: table.ESLint, '@typescript-eslint/parser': table['TypeScript parser'], typescript: table.TypeScript, prettier: table.Prettier, pnpm: table.pnpm, yarn: table.Yarn }), JSON.stringify(pkgs));
  check('TOOL-IMG-4 UI-RN-50 the Dockerfile holds no Storybook and no react-native-web', !/storybook|react-native-web/i.test(dockerfile));
}
check('UI-RN-35 no cell of the table is a range or latest', Object.values(table).every((v) => !/[\^~*<>]|latest|\|\|/.test(v)));
check('UI-RN-35 the only place a version is stated is the table: the README names each version elsewhere only as an install command or the image', (readme.match(/\b\d+\.\d+\.\d+\b/g) || []).every((v) => Object.values(table).some((cell) => cell.includes(v))));
check('UI-RN-35 the install commands of the README repeat the table', readme.includes(`npm install --save-dev eslint@${table.ESLint} @typescript-eslint/parser@${table['TypeScript parser']} typescript@${table.TypeScript}`) && readme.includes(`npm install --save-dev prettier@${table.Prettier}`) && readme.includes(`Storybook ${table.Storybook}`) && readme.includes(`react-native-web ${table['react-native-web']}`) && readme.includes(`Playwright ${table.Playwright}`));
{
  const checks = (readme.match(/Selecting it makes (\w+) CI checks/) || [])[1];
  const named = /Selecting it makes[^\n]*\n/.exec(readme)[0].match(/`ui-[a-z-]+`/g).filter((n, i, a) => a.indexOf(n) === i && !/screenshots/.test(n));
  eq('UI-RN-28 UI-FMT-5 the README counts the blocking checks it lists', 'five', checks);
  eq('UI-RN-28 UI-FMT-5 the README lists five blocking checks', 5, named.length);
  check('UI-RN-9 UI-RN-23 the README says what the first pipeline needs: tokens.ts and .claude/ui-affected.json', /first pipeline is red until/.test(readme) && /ui-rn-tokens\.cjs build/.test(readme) && /\.claude\/ui-affected\.json/.test(readme));
  check('UI-RN-24 the README lists .storybook/ under globalBase', /globalBase[^\n]*\.storybook\//.test(readme));
}

// ---- UI-RN-28: the fragments -------------------------------------------------------------------------------
eq('UI-RN-28 UI-FMT-5 the fragments sit under ci/', 'ui-rn-a11y.yml ui-rn-board.yml ui-rn-format.yml ui-rn-image.yml ui-rn-lint.yml ui-rn-screenshots.yml ui-rn-tokens.yml', fs.readdirSync(path.join(LAYER, 'ci')).sort().join(' '));
{
  const tokens = fragment('ui-rn-tokens');
  eq('UI-RN-28 the tokens fragment defines the job and its defaults', '.ui-react-native-tokens-defaults ui-react-native-tokens', Object.keys(tokens).sort().join(' '));
  const job = tokens['ui-react-native-tokens'];
  eq('UI-RN-28 the job extends the defaults, then the project hook', '.ui-react-native-tokens-defaults .ui-react-native-tokens-project', job.extends.join(' '));
  eq('UI-RN-9 the job runs the check', 'node .claude/stack/ui-react-native/tooling/ui-rn-tokens.cjs check', job.script.join(' && '));
  eq('UI-RN-28 TOOL-IMG-4 the tokens image is the variable UI_RN_IMAGE', '$UI_RN_IMAGE', tokens['.ui-react-native-tokens-defaults'].image);
  eq('UI-RN-27 TOOL-IMG-6 the tokens default image is the layer image with the tag of the table', RN_DEFAULT, tokens['.ui-react-native-tokens-defaults'].variables.UI_RN_IMAGE);
  const lint = fragment('ui-rn-lint');
  eq('UI-RN-28 the lint fragment defines the job and its defaults', '.ui-react-native-lint-defaults ui-react-native-lint', Object.keys(lint).sort().join(' '));
  const ljob = lint['ui-react-native-lint'];
  eq('UI-RN-28 the lint job extends the defaults, then the project hook', '.ui-react-native-lint-defaults .ui-react-native-lint-project', ljob.extends.join(' '));
  eq('UI-RN-10 UI-RN-28 TOOL-IMG-1 the lint job installs nothing: it runs the runner only (ESLint, the parser and TypeScript are in the image)', 'node .claude/stack/ui-react-native/tooling/ui-rn-lint.cjs', ljob.script.join(' && '));
  eq('UI-RN-28 TOOL-IMG-4 the lint image is the variable UI_RN_IMAGE', '$UI_RN_IMAGE', lint['.ui-react-native-lint-defaults'].image);
  eq('UI-RN-27 TOOL-IMG-6 the lint default image is the layer image with the tag of the table', RN_DEFAULT, lint['.ui-react-native-lint-defaults'].variables.UI_RN_IMAGE);
  const fmt = fragment('ui-rn-format');
  eq('UI-FMT-5 the format fragment defines the job and its defaults', '.ui-react-native-format-defaults ui-react-native-format', Object.keys(fmt).sort().join(' '));
  const fjob = fmt['ui-react-native-format'];
  eq('UI-FMT-5 the format job extends the defaults, then the project hook', '.ui-react-native-format-defaults .ui-react-native-format-project', fjob.extends.join(' '));
  eq('UI-FMT-5 UI-FMT-7 TOOL-IMG-1 the format job installs nothing: it runs prettier --check over the two globs, Prettier is in the image', 'prettier --check --ignore-unknown --no-error-on-unmatched-pattern "$UI_RN_FORMAT_INPUT" "$UI_RN_STYLE_INPUT"', fjob.script.join(' && '));
  eq('UI-FMT-5 TOOL-IMG-4 the format image is the variable UI_RN_IMAGE', '$UI_RN_IMAGE', fmt['.ui-react-native-format-defaults'].image);
  eq('UI-FMT-3 TOOL-IMG-6 the format default image is the layer image with the tag of the table', RN_DEFAULT, fmt['.ui-react-native-format-defaults'].variables.UI_RN_IMAGE);
  eq('UI-FMT-6 the format job waits for the image build and for nothing else', 'ui-react-native-image-build', fjob.needs.join(' '));
  for (const [name, doc, j] of [['ui-react-native-tokens', tokens, job], ['ui-react-native-lint', lint, ljob], ['ui-react-native-format', fmt, fjob]]) {
    eq(`UI-RN-28 ${name} is in the verify stage`, 'verify', j.stage);
    eq(`UI-RN-28 ${name} is interruptible`, true, j.interruptible);
    // UI-RN-28 CI-FP-1 CI-FP-3: the job carries the input filter of a merge request and runs unfiltered everywhere else; it is
    // still blocking, with no only/except and no allow_failure. The rules themselves are evaluated in ci-rules-rn-java-cases.cjs.
    check(`UI-RN-28 CI-FP-3 ${name} has the merge-request input filter and one unfiltered rule for every other pipeline, no only/except or allow_failure`, Array.isArray(j.rules) && j.rules.length === 2 && 'changes' in j.rules[0] && !('changes' in j.rules[1]) && !('only' in j) && !('except' in j) && !('allow_failure' in j) && !('when' in j), Object.keys(j));
    check(`UI-RN-28 ${name} defines no job but itself and its defaults`, Object.keys(doc).every((k) => k === name || k.startsWith('.')));
  }
}

// ---- UI-RN-25, UI-RN-26, UI-RN-27: the screenshot fragment ---------------------------------------------------
const BRANCH_RULE = '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH =~ /^chore\\/release-v[0-9]+\\.[0-9]+\\.[0-9]+$/';
const TAG_RULE = '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_TAG =~ /^v[0-9]+\\.[0-9]+\\.[0-9]+$/';
function releaseRules(label, job) {
  eq(`${label} has two rules: the release branch push and the release tag push`, 2, job.rules.length);
  const [branchRule, tagRule] = job.rules.map((r) => r.if);
  for (const rule of [branchRule, tagRule]) check(`${label}: a release rule is a push rule, never a merge request`, rule.startsWith('$CI_PIPELINE_SOURCE == "push" && '), rule);
  const branchRe = new RegExp(/\$CI_COMMIT_BRANCH =~ \/(.*)\/$/.exec(branchRule)[1]);
  const tagRe = new RegExp(/\$CI_COMMIT_TAG =~ \/(.*)\/$/.exec(tagRule)[1]);
  eq(`${label}: the branch rule matches chore/release-vX.Y.Z`, true, branchRe.test('chore/release-v2.19.0'));
  eq(`${label}: the branch rule matches no task branch`, false, branchRe.test('task/932-stack-ui-react-native') || branchRe.test('chore/release-v2.19.0-x') || branchRe.test('feature/chore/release-v2.19.0') || branchRe.test('chore/release-v2.19') || branchRe.test('master'));
  eq(`${label}: the tag rule matches vX.Y.Z`, true, tagRe.test('v2.19.0'));
  eq(`${label}: the tag rule matches no other tag`, false, tagRe.test('v2.19.0-rc1') || tagRe.test('2.19.0') || tagRe.test('xv2.19.0') || tagRe.test('v2.19'));
  check(`${label}: no rule mentions a merge request event`, !job.rules.some((r) => /merge_request/.test(JSON.stringify(r))));
  check(`${label}: it is not interruptible: a release checkpoint is never cancelled for a newer pipeline`, !('interruptible' in job) || job.interruptible !== true);
  check(`${label}: it is blocking`, !('allow_failure' in job) && !('when' in job));
}
{
  const doc = fragment('ui-rn-screenshots');
  eq('UI-RN-25 the screenshot fragment defines two jobs and the defaults', '.ui-react-native-screenshots-defaults ui-react-native-screenshots ui-react-native-screenshots-release', Object.keys(doc).sort().join(' '));
  const mr = doc['ui-react-native-screenshots'];
  const rel = doc['ui-react-native-screenshots-release'];
  const defaults = doc['.ui-react-native-screenshots-defaults'];
  eq('UI-RN-25 UI-RN-28 the merge-request job extends the defaults, then its own hook', '.ui-react-native-screenshots-defaults .ui-react-native-screenshots-project', mr.extends.join(' '));
  eq('UI-RN-26 UI-RN-28 the release job extends the defaults, then its own hook', '.ui-react-native-screenshots-defaults .ui-react-native-screenshots-release-project', rel.extends.join(' '));
  eq('UI-RN-25 the merge-request job is in the verify stage', 'verify', mr.stage);
  eq('UI-RN-25 the merge-request job is interruptible', true, mr.interruptible);
  eq('UI-RN-25 CI-FP-3 the merge-request job has two rules: the merge-request-event pipelines, with the input filter, and the push to the default branch, with none', '$CI_PIPELINE_SOURCE == "merge_request_event" | $CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', mr.rules.map((r) => r.if).join(' | '));
  check('UI-RN-25 CI-FP-3 only the merge-request rule carries an input filter', 'changes' in mr.rules[0] && !('changes' in mr.rules[1]));
  check('UI-RN-25 the merge-request job is blocking', !('allow_failure' in mr) && !('when' in mr));
  eq('UI-RN-25 CI-FP-3 the merge-request job runs the shared body in its auto mode: mr on a merge request, push on the default branch', 'sh .claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh auto', mr.script.join(' && '));
  eq('UI-RN-26 the release job is in the verify stage', 'verify', rel.stage);
  eq('UI-RN-26 the release job runs the shared body in its full mode', 'sh .claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh full', rel.script.join(' && '));
  releaseRules('UI-RN-26 the release react-native-web job', rel);
  eq('UI-RN-26 the release job takes the rules of the web layer\'s release job', JSON.stringify([BRANCH_RULE, TAG_RULE]), JSON.stringify(rel.rules.map((r) => r.if)));
  eq('UI-RN-27 both jobs take their image from the variable UI_RN_IMAGE', '$UI_RN_IMAGE', defaults.image);
  eq('UI-RN-27 TOOL-IMG-6 the default image is the layer image with the table\'s tag, no host literal', RN_DEFAULT, defaults.variables.UI_RN_IMAGE);
  check('UI-RN-27 the default image is not latest', !/latest/.test(defaults.variables.UI_RN_IMAGE));
  eq('UI-RN-25 the Storybook build command is a variable with the documented default', 'npx storybook build -o storybook-static', defaults.variables.UI_RN_STORYBOOK_BUILD);
  eq('UI-RN-25 UI-RN-26 both jobs publish the output directory whether the job passes or fails', 'always ui-rn-screenshots/', `${defaults.artifacts.when} ${defaults.artifacts.paths.join(' ')}`);
  check('UI-RN-27 neither job sets its own image, so the hook can', !('image' in mr) && !('image' in rel));
  const body = readText(path.join(LAYER, 'tooling', 'ui-rn-screenshots-job.sh'));
  // A Windows checkout materialises the script with CRLF: the pin must be proven there too (host-independent copy).
  const crlf = body.replace(/\r?\n/g, '\r\n');
  check('UI-RN-52 the pin is proven on a CRLF copy of the job body', pinsPlaywright(crlf, table.Playwright));
  check('UI-RN-52 a CRLF copy with another version is not a pin', !pinsPlaywright(crlf.replace(`PLAYWRIGHT_VERSION=${table.Playwright}`, 'PLAYWRIGHT_VERSION=0.0.0'), table.Playwright));
  check('UI-RN-52 the job body holds the recorded Playwright version, and no version of a tool it no longer installs', pinsPlaywright(body, table.Playwright) && !/STORYBOOK_VERSION|REACT_NATIVE_WEB_VERSION|PNPM_VERSION|YARN_VERSION/.test(body));
}

// ---- UI-RN-47: the one CI job with a real browser runs in the pinned Playwright image ---------------------------
{
  const ci = readText(path.join(fx.repo, '.gitlab-ci.yml'));
  const job = /^tests-playwright:\n([\s\S]*?)(?=^\S)/m.exec(ci);
  check('UI-RN-47 the repository CI has the job tests-playwright', job !== null);
  const body = job ? job[1] : '';
  check('UI-RN-47 TOOL-IMG-3 it runs on the web layer image of the registry, built on the Playwright image of the recorded version', /image: \$CI_REGISTRY_IMAGE\/agent-core-ui-web:v[0-9.]+-[1-9][0-9]*\n/.test(body), body);
  check('UI-RN-47 TOOL-IMG-1 it installs nothing: Playwright and the axe packages are in the image', !/npm install|apk add|playwright@/.test(body.replace(/^\s*#.*$/gm, '')));
  check('UI-RN-47 and makes a missing browser a failure, not a skip', /UI_RN_RENDERER_REQUIRE_BROWSER: "1"/.test(body));
  check('UI-RN-47 merge requests only, like the other test groups', /merge_request_event/.test(body));
  eq('UI-RN-47 its list holds the renderer test and the real browser tests of the web and React Native accessibility gates, split by topic, the web icon copy render, the settle step of the browser module, the real screenshot renderer of the web layer and the page composed for a combination of states and the geometry rules read from a real page and the whole-page shot of a screen or layout state story at a window width and the one-call read of the story parameters from the preview and the determinism module in a browser, the render determinism across launches and the capture of a root of zero size and the image wait for a root that appears during the first settle and real Prettier on the format jobs and the page script of the UI board in a real browser and the pages of one browser used at once and the board built with the real lookup and the restore of the tree offset of the board when its layout comes late and the tree offset of the board on a page whose storage answers nothing and on a page whose storage is stale and the page of a web element with a combination of states in a real browser and the changes page of the board in a real browser and the on-demand screenshot run of the web layer on a fixture palette and the real stylelint over the shipped config of the web layer, and the loading of the frames of the board in a real browser and the wait of a capture for the content, the completed render and a quiet DOM of a story and the same wait of a story in the React Native renderer and in the story scan of the accessibility gate and the render phases that wait accepts after the completed one and the capture of the web layer without a full-page shot and a story whose play function threw and the shared stylelint and Prettier configurations of the web layer run from a package in the application root and the files a real page loads against the key of its screenshot, the kept results of the web accessibility job and the requests that stop one, and a browser that is lost under a scan, and the stop of the application by both accessibility job bodies and a story and a screen that do not open in time, in the accessibility scan and in the screenshot compare, and the pages that freeze after they opened, in both, nothing else','sh tests/ui-rn-renderer.test.sh\nsh tests/ui-web-a11y-browser.test.sh\nsh tests/ui-web-a11y-modal-browser.test.sh\nsh tests/ui-web-a11y-shadow-browser.test.sh\nsh tests/ui-web-a11y-frames-browser.test.sh\nsh tests/ui-web-a11y-lazy-frames-browser.test.sh\nsh tests/ui-web-a11y-handover-browser.test.sh\nsh tests/ui-web-a11y-late-look-browser.test.sh\nsh tests/ui-web-a11y-unscanned-browser.test.sh\nsh tests/ui-web-a11y-walk-start-browser.test.sh\nsh tests/ui-web-a11y-stories-browser.test.sh\nsh tests/ui-a11y-open-browser.test.sh\nsh tests/ui-screenshots-open-browser.test.sh\nsh tests/ui-frozen-browser.test.sh\nsh tests/ui-web-a11y-settle-browser.test.sh\nsh tests/ui-web-a11y-store-browser.test.sh\nsh tests/ui-web-a11y-store-requests-browser.test.sh\nsh tests/ui-web-a11y-lost-browser.test.sh\nsh tests/ui-a11y-job-stop.test.sh\nsh tests/ui-web-icons-browser.test.sh\nsh tests/ui-rn-a11y-browser.test.sh\nsh tests/ui-rn-a11y-modal-browser.test.sh\nsh tests/ui-rn-a11y-unscanned-browser.test.sh\nsh tests/ui-rn-a11y-settle-browser.test.sh\nsh tests/ui-browser-settle.test.sh\nsh tests/ui-web-renderer-browser.test.sh\nsh tests/ui-web-combination-browser.test.sh\nsh tests/ui-web-geometry-browser.test.sh\nsh tests/ui-web-screen-baselines-browser.test.sh\nsh tests/ui-web-story-lookup-browser.test.sh\nsh tests/ui-determinism-browser.test.sh\nsh tests/ui-browser-render-determinism.test.sh\nsh tests/ui-browser-late-root.test.sh\nsh tests/ui-browser-zero-size.test.sh\nsh tests/ui-format-prettier.test.sh\nsh tests/ui-board-browser.test.sh\nsh tests/ui-render-workers-browser.test.sh\nsh tests/ui-board-workers-browser.test.sh\nsh tests/ui-web-ondemand-browser.test.sh\nsh tests/ui-board-offset-restore.test.sh\nsh tests/ui-board-offset-empty-storage.test.sh\nsh tests/ui-board-offset-stale-storage.test.sh\nsh tests/ui-board-combinations-browser.test.sh\nsh tests/ui-board-changes-browser.test.sh\nsh tests/ui-web-stylelint-real.test.sh\nsh tests/ui-board-frames-browser.test.sh\nsh tests/ui-web-capture-wait-browser.test.sh\nsh tests/ui-rn-story-wait-browser.test.sh\nsh tests/ui-story-wait-phases-browser.test.sh\nsh tests/ui-web-capture-no-fullpage-browser.test.sh\nsh tests/ui-story-play-failure-browser.test.sh\nsh tests/ui-web-shot-loaded-browser.test.sh\nsh tests/ui-app-root-web-tools.test.sh',readText(path.join(fx.repo, 'scripts', 'ci-test-groups', 'playwright.list')).trim());
  check('UI-RN-47 no other test list runs it (it is CI-only in its own job)', ['core', 'coreutils', 'curl', 'alpine', 'maven'].every((g) => !readText(path.join(fx.repo, 'scripts', 'ci-test-groups', `${g}.list`)).includes('ui-rn-renderer')));
  const real = readText(path.join(fx.repo, 'tests', 'lib', 'ui-rn-renderer-cases.cjs')).replace(/^\/\/.*$/gm, '');
  check('UI-RN-47 the renderer cases use no fake of Playwright', !/fake-playwright|fake-rn-renderer|fake-renderer/.test(real));
}

// UI-RN-26: of the layer's jobs only the release ones have a release rule; the others
// are the per-merge-request job and the two checks that run everywhere.
{
  const jobs = {};
  for (const f of fs.readdirSync(path.join(LAYER, 'ci'))) Object.assign(jobs, fragment(f.replace(/\.yml$/, '')));
  const names = Object.keys(jobs).filter((n) => !n.startsWith('.')).sort();
  eq('UI-RN-28 UI-RNA-6 UI-BRD-72 the layer defines exactly nine jobs on its image, the release job of the board among them, and the job that builds the image', 'ui-react-native-a11y ui-react-native-a11y-release ui-react-native-board ui-react-native-board-release ui-react-native-format ui-react-native-image-build ui-react-native-lint ui-react-native-screenshots ui-react-native-screenshots-release ui-react-native-tokens', names.join(' '));
  eq('UI-RN-26 UI-BRD-72 only the three release jobs run on the release checkpoint', 'ui-react-native-a11y-release ui-react-native-board-release ui-react-native-screenshots-release', names.filter((n) => jobs[n].rules && jobs[n].rules.some((r) => /CI_COMMIT_TAG/.test(r.if))).join(' '));
  eq('UI-RN-25 only the screenshot, the accessibility, the board, the tokens, the lint and the format job run on a merge request', 'ui-react-native-a11y ui-react-native-board ui-react-native-format ui-react-native-lint ui-react-native-screenshots ui-react-native-tokens', names.filter((n) => jobs[n].rules && jobs[n].rules.some((r) => /merge_request/.test(r.if))).sort().join(' '));
  check('UI-RN-28 every job of the layer extends its own .<job>-project hook last', names.every((n) => jobs[n].extends[jobs[n].extends.length - 1] === `.${n}-project`));
  check('UI-RN-28 every job namespaced ui-react-native- (VEN-SEAM-9, the layer basename)', names.every((n) => n.startsWith('ui-react-native-')));
}

// ---- UI-RN-22, UI-RN-25, UI-RN-26: the body of the screenshot jobs, run -----------------------------------------------
function stubs(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['npm', 'npx', 'pnpm', 'yarn']) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\n`, { mode: 0o755 });
  }
  return bin;
}
// A fixture repository with an origin: main committed and pushed, then the working branch `feature`.
function jobProject() {
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  // The consumer's own Storybook and react-native-web, as the lockfile install provides them (UI-RN-50).
  put(root, 'node_modules/storybook/package.json', '{}');
  put(root, 'node_modules/react-native-web/package.json', '{}');
  // The jobs never pass --renderer (UI-RN-34): the browser-free run replaces the fixture's own copy of the default
  // renderer module instead.
  put(root, '.claude/stack/ui-react-native/tooling/ui-rn-renderer.cjs', `module.exports = require(${JSON.stringify(FAKE)});\n`);
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\n');
  const origin = tmp('ui-rn-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  // The install step refuses a repository without exactly one lockfile (UI-RN-48).
  put(root, 'package-lock.json', '{}');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  return { root, origin };
}
function job(root, mode, env) {
  const log = path.join(root, 'stub.log');
  fs.rmSync(log, { force: true });
  // Its own directory: a stub in the shared <tmp>/bin from another test must not reach this job.
  const bin = stubs(tmp('ui-rn-ci-stubs'));
  const r = cp.spawnSync('sh', ['.claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh'].concat(mode === null ? [] : [mode]), {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, UI_WEB_FAKE_LOG: path.join(root, 'fake.log'),
      UI_RN_STORYBOOK_BUILD: 'sh tools/build.sh', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
      // The preflight (UI-RN-52) reads the image: the default is the table's, and a CI_JOB_IMAGE of the host
      // running this test must not leak in.
      UI_RN_IMAGE: RN_DEFAULT, CI_JOB_IMAGE: '',
    }, env || {}),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '', fake: fs.existsSync(path.join(root, 'fake.log')) };
}
const SAMPLES_LINE = 'ui-rn-samples: wrote .ui-rn-samples/samples.stories.tsx (4 samples)';
const NPM_CI = 'npm ci --no-audit --no-fund';
{
  const { root } = jobProject();
  put(root, 'README.md', 'changed\n');
  fx.commitAll(root, 'docs only');
  const r = job(root, 'mr');
  eq('UI-RN-22 an empty selection ends the job green (exit)', 0, r.status);
  eq('UI-RN-22 an empty selection prints the skipped line and nothing else', 'ui-rn-screenshots: skipped (no affected element)', r.stdout.trim());
  eq('UI-RN-22 an empty selection installs nothing and builds no Storybook (no call of npm, npx or the build)', '', r.calls);
  eq('UI-RN-22 an empty selection never starts the renderer', false, r.fake);
  eq('UI-RN-22 an empty selection writes no sample stories', false, fs.existsSync(path.join(root, '.ui-rn-samples')));
  eq('UI-RN-22 the element list is the artifact\'s first file', 'ui-rn-screenshots: skipped (no affected element)\n', fs.readFileSync(path.join(root, 'ui-rn-screenshots/elements.txt'), 'utf8'));
}
{
  const { root } = jobProject();
  put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
  fx.commitAll(root, 'card');
  const r = job(root, 'mr');
  eq('UI-RN-25 a selected set runs and finds the absent baseline (exit 1)', 1, r.status);
  eq('UI-RN-25 select printed the element and compare reported it', `DS-CARD\n${SAMPLES_LINE}\nMISSING-BASELINE DS-CARD default`, r.stdout.trim());
  eq('UI-RN-25 the job ran the lockfile install and nothing else, then built Storybook with the variable\'s command', `${NPM_CI}\nbuilt`, r.calls);
  check('UI-RN-25 the sample stories were written before the build', fs.existsSync(path.join(root, '.ui-rn-samples/samples.stories.tsx')));
  const files = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), p); else files.push(p); } };
  walk(path.join(root, 'ui-rn-screenshots'), '');
  eq('UI-RN-25 the artifact directory holds the element list, the proposed baseline and the story image of the selected set only', 'DS-CARD/default.png elements.txt stories/src/card/card.tsx/DS-CARD/default.png', files.sort().join(' '));
  fx.adopt(root, path.join(root, 'ui-rn-screenshots'));
  fs.rmSync(path.join(root, 'ui-rn-screenshots'), { recursive: true });
  fx.commitAll(root, 'baseline');
  const again = job(root, 'mr');
  eq('UI-RN-25 with the baseline committed the run is clean (exit)', 0, again.status);
  eq('UI-RN-25 with the baseline committed the run is clean (output)', `DS-CARD\n${SAMPLES_LINE}\nui-rn-screenshots: OK (2 images)`, again.stdout.trim());
  check('UI-RN-19 the renderer is started once for the run, at the configured viewport', fs.readFileSync(path.join(root, 'fake.log'), 'utf8').includes('viewport 640x480'));
}
{
  const { root } = jobProject();
  put(root, 'design/tokens/t.json', '{"a":{"$value":"2","$type":"number"}}');
  fx.commitAll(root, 'token');
  const r = job(root, 'mr');
  eq('UI-RN-21 a token change runs every element: all samples are reported', `DS-BTN\nDS-CARD\nDS-LONE\n${SAMPLES_LINE}\nMISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default`, r.stdout.trim());
}
{
  const { root } = jobProject();
  const r = job(root, 'full');
  eq('UI-RN-26 the full mode runs every element with no merge request variable (exit)', 1, r.status);
  eq('UI-RN-26 the full mode selects the whole palette', 'DS-BTN\nDS-CARD\nDS-LONE', r.stdout.split('\n').slice(0, 3).join('\n'));
  eq('UI-RN-26 the full mode needs no merge request target', 1, job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
  check('UI-RN-26 the full mode fetches nothing from origin', !/fetch/.test(readText(path.join(LAYER, 'tooling/ui-rn-screenshots-job.sh')).split('full)')[1].split(';;')[0]));
  check('UI-RN-26 only the full mode passes --release to compare, never an environment variable', (() => { const b = readText(path.join(LAYER, 'tooling/ui-rn-screenshots-job.sh')); const full = b.split('full)')[1].split(';;')[0]; const mr = b.split('\n  mr)')[1].split(';;')[0]; return full.includes('compare_args="--release"') && !mr.includes('--release') && !/\$\{?[A-Z_]*RELEASE/.test(b.replace(/^#.*$/gm, '')); })());
  check('UI-RN-48 UI-RN-50 the job of a project with a lock file installs its own dependencies (npm ci) and adds nothing on top', job(root, 'full').calls.startsWith(NPM_CI) && !/npm install/.test(job(root, 'full').calls));
  // The reproduction of the defect: a pnpm project (package.json + pnpm-lock.yaml) used to get an unlocked npm install.
  fs.rmSync(path.join(root, 'package-lock.json'));
  put(root, 'package.json', '{}');
  put(root, 'pnpm-lock.yaml', '');
  const pnpm = job(root, 'full');
  check('UI-RN-48 a pnpm project is installed with pnpm, never with an unlocked npm install', pnpm.calls.includes('pnpm install --frozen-lockfile') && !/^npm install --no-audit --no-fund$/m.test(pnpm.calls), pnpm.calls);
  fs.rmSync(path.join(root, 'pnpm-lock.yaml'));
  fs.rmSync(path.join(root, '.ui-rn-samples'), { recursive: true, force: true });
  const none = job(root, 'full');
  eq('UI-RN-48 a package.json without a lock file fails the job with exit 2', 2, none.status);
  eq('UI-RN-48 the refused job runs no install, no sample stories and no build', '', none.calls);
  eq('UI-RN-48 the refused job writes no sample stories', false, fs.existsSync(path.join(root, '.ui-rn-samples')));
}
// ---- UI-RN-25, CI-FP-3: the push to the default branch runs the whole palette without --release; auto follows the pipeline source
{
  const { root } = jobProject();
  const r = job(root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-RN-25 the push mode selects the whole palette, with no merge request variable', 'DS-BTN\nDS-CARD\nDS-LONE', r.stdout.split('\n').slice(0, 3).join('\n'));
  eq('UI-RN-25 the push mode installs like the full mode', job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).calls.split('\n').slice(0, 3).join('\n'), r.calls.split('\n').slice(0, 3).join('\n'));
  const body = readText(path.join(LAYER, 'tooling', 'ui-rn-screenshots-job.sh'));
  const pushMode = body.split('\n  push)')[1].split(';;')[0];
  check('UI-RN-25 the push mode never passes --release to compare, and fetches nothing from origin', pushMode.includes('compare_args=""') && pushMode.includes('select_args="--full"') && !pushMode.includes('--release') && !/fetch/.test(pushMode));
  const auto = job(root, 'auto', { CI_PIPELINE_SOURCE: 'push', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-RN-25 the auto mode on a push pipeline is the push mode', r.stdout, auto.stdout);
  eq('UI-RN-25 the auto mode on a push pipeline needs no merge request target', r.status, auto.status);
}
{
  const { root } = jobProject();
  put(root, 'README.md', 'changed\n');
  fx.commitAll(root, 'docs only');
  const auto = job(root, 'auto', { CI_PIPELINE_SOURCE: 'merge_request_event' });
  eq('UI-RN-25 the auto mode on a merge request pipeline is the mr mode: a documentation change selects nothing', 'ui-rn-screenshots: skipped (no affected element)', auto.stdout.trim());
  eq('UI-RN-25 the auto mode on a merge request pipeline still needs the merge request target', 1, job(root, 'auto', { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
}
{
  const { root } = jobProject();
  eq('UI-RN-25 the mr mode needs the target branch of the merge request (exit)', 1, job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
  check('UI-RN-25 the mr mode needs the target branch of the merge request (message)', job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).stderr.includes('CI_MERGE_REQUEST_TARGET_BRANCH_NAME'));
  check('UI-RN-25 a target branch origin does not have fails the job', job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'nope' }).status !== 0);
  eq('UI-RN-25 no mode is a usage error', 2, job(root, null).status);
  eq('UI-RN-25 an unknown mode is a usage error', 2, job(root, 'both').status);
}

// ---- UI-RN-52, UI-RN-53, UI-RN-54: the Playwright image/package version preflight ------------------------------------------
{
  const { root } = jobProject();
  const MISMATCH = (img, v, variable = 'UI_RN_IMAGE') => `ui-rn-screenshots: Playwright image version ${v} does not match playwright package version ${table.Playwright}; ${variable} chose the image ${img}`;
  const UNREADABLE = (img, variable = 'UI_RN_IMAGE') => `ui-rn-screenshots: no Playwright version can be read from the tag of the image ${img} chosen by ${variable}; use a tag of the form v<X.Y.Z> or v<X.Y.Z>-<suffix>`;
  const pre = (env) => job(root, 'preflight', env);
  const other = 'mcr.microsoft.com/playwright:v1.0.0-noble';
  const m = pre({ UI_RN_IMAGE: other });
  eq('UI-RN-53 a mismatch exits 2', 2, m.status);
  eq('UI-RN-53 a mismatch writes exactly the one line naming both versions and the image', MISMATCH(other, '1.0.0'), m.stderr.trim());
  eq('UI-RN-53 a mismatch prints nothing on standard output', '', m.stdout);
  const eqv = pre({});
  eq('UI-RN-52 equal versions pass the preflight (exit)', 0, eqv.status);
  eq('UI-RN-53 equal versions print nothing', '', eqv.stdout + eqv.stderr);
  eq('UI-RN-52 the preflight mode installs nothing', '', eqv.calls);
  eq('UI-RN-52 a tag v<X.Y.Z>-<suffix> is parsed (equal passes)', 0, pre({ UI_RN_IMAGE: `mcr.microsoft.com/playwright:v${table.Playwright}-jammy` }).status);
  const suffixedBad = 'mcr.microsoft.com/playwright:v1.2.3-jammy';
  eq('UI-RN-52 the suffix is not part of the version', MISMATCH(suffixedBad, '1.2.3'), pre({ UI_RN_IMAGE: suffixedBad }).stderr.trim());
  eq('UI-RN-52 a registry port is not read as a tag', 0, pre({ UI_RN_IMAGE: `registry.example:5000/pw/playwright:v${table.Playwright}-noble` }).status);
  for (const bad of ['mcr.microsoft.com/playwright:latest', 'mcr.microsoft.com/playwright@sha256:' + 'a'.repeat(64), 'mcr.microsoft.com/playwright', 'mcr.microsoft.com/playwright:1.64.1', 'mcr.microsoft.com/playwright:v1.64', 'mcr.microsoft.com/playwright:v1.64.1.2-noble', '']) {
    const r = pre({ UI_RN_IMAGE: bad });
    eq(`UI-RN-53 the unreadable image '${bad}' exits 2`, 2, r.status);
    eq(`UI-RN-53 the unreadable image '${bad}' writes the unreadable-tag line`, UNREADABLE(bad), r.stderr.trim());
  }
  // CI_JOB_IMAGE wins; UI_RN_IMAGE is the fallback only when it is not set.
  eq('UI-RN-52 UI-RN-53 CI_JOB_IMAGE is read before UI_RN_IMAGE, and the line names CI_JOB_IMAGE', MISMATCH(other, '1.0.0', 'CI_JOB_IMAGE'), pre({ CI_JOB_IMAGE: other, UI_RN_IMAGE: RN_DEFAULT }).stderr.trim());
  eq('UI-RN-53 the unreadable-tag line names CI_JOB_IMAGE when it was read', UNREADABLE('x/playwright:latest', 'CI_JOB_IMAGE'), pre({ CI_JOB_IMAGE: 'x/playwright:latest' }).stderr.trim());
  eq('UI-RN-52 with CI_JOB_IMAGE unset the preflight falls back to UI_RN_IMAGE', MISMATCH(other, '1.0.0'), pre({ CI_JOB_IMAGE: '', UI_RN_IMAGE: other }).stderr.trim());
  // Every mode that runs the compare (mr, full, push) runs it first: nothing is fetched, selected, installed or built after a refusal.
  for (const mode of ['mr', 'full', 'push']) {
    const r = job(root, mode, { UI_RN_IMAGE: other });
    eq(`UI-RN-52 the ${mode} mode refuses a mismatch (exit)`, 2, r.status);
    eq(`UI-RN-53 the ${mode} mode writes the mismatch line and nothing else`, MISMATCH(other, '1.0.0'), r.stderr.trim());
    eq(`UI-RN-53 the ${mode} mode prints nothing on standard output after a refusal`, '', r.stdout);
    eq(`UI-RN-52 the ${mode} mode installs and builds nothing after a refusal`, '', r.calls);
    eq(`UI-RN-52 the ${mode} mode creates no artifact directory after a refusal`, false, fs.existsSync(path.join(root, 'ui-rn-screenshots')));
    eq(`UI-RN-52 the ${mode} mode writes no sample stories after a refusal`, false, fs.existsSync(path.join(root, '.ui-rn-samples')));
    const u = job(root, mode, { UI_RN_IMAGE: 'x/playwright:latest' });
    eq(`UI-RN-53 the ${mode} mode refuses an unreadable tag (exit)`, 2, u.status);
    eq(`UI-RN-53 the ${mode} mode writes the unreadable-tag line`, UNREADABLE('x/playwright:latest'), u.stderr.trim());
  }
  eq('UI-RN-52 the mr preflight runs before the target branch is looked at', 2, job(root, 'mr', { UI_RN_IMAGE: other, CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
  // A matching tag proceeds: the full run goes past the preflight into the install.
  check('UI-RN-52 a matching tag lets the full mode go on to the install', job(root, 'full').calls.startsWith(NPM_CI));
  check('UI-RN-52 the usage line names the preflight mode', job(root, null).stderr.includes('preflight'));
  // UI-RN-54: one copy of the parsing, in stack/ui; the web and the React Native scripts both call it.
  const shared = path.join(fx.repo, 'stack/ui/tooling/ui-playwright-preflight.sh');
  check('UI-RN-54 the shared script exists in stack/ui', fs.existsSync(shared));
  const strip = (f) => fs.readFileSync(f, 'utf8').replace(/^\s*#.*$/gm, '');
  const rnCode = strip(path.join(LAYER, 'tooling', 'ui-rn-screenshots-job.sh'));
  const webCode = strip(path.join(fx.repo, 'stack/ui-web/tooling/ui-web-screenshots-job.sh'));
  check('UI-RN-54 the React Native script calls it with its prefix, version and variables', rnCode.includes('.claude/stack/ui/tooling/ui-playwright-preflight.sh ui-rn-screenshots "$PLAYWRIGHT_VERSION" CI_JOB_IMAGE UI_RN_IMAGE'));
  check('UI-RN-54 the web script calls it with its job label, version and variables', webCode.includes('.claude/stack/ui/tooling/ui-playwright-preflight.sh "$LABEL" "$PLAYWRIGHT_VERSION" CI_JOB_IMAGE UI_WEB_IMAGE'));
  check('UI-RN-54 the job label of the web script is ui-web-screenshots unless UI_WEB_JOB_LABEL names another job', webCode.includes('LABEL="${UI_WEB_JOB_LABEL:-ui-web-screenshots}"'));
  check('UI-RN-54 neither job script holds a second copy of the tag parsing', !(rnCode + webCode).includes('%%[@]*') && !(rnCode + webCode).includes('does not match playwright package version'));
  check('UI-RN-54 the React Native script reads the shared script from stack/ui, never from stack/ui-web', !rnCode.includes('stack/ui-web'));
  check('UI-RN-54 the shared script holds the parsing', fs.readFileSync(shared, 'utf8').includes('%%[@]*'));
  const bare = cp.spawnSync('sh', [shared, 'p'], { encoding: 'utf8' });
  eq('UI-RN-54 the shared script without its arguments is a usage error', 2, bare.status);
  const direct = cp.spawnSync('sh', [shared, 'pfx', '1.2.3', 'A_IMG', 'B_IMG'], { encoding: 'utf8', env: Object.assign({}, process.env, { A_IMG: '', B_IMG: 'r/p:v9.9.9' }) });
  eq('UI-RN-54 the shared script takes the prefix, version and variable names it is given', 'pfx: Playwright image version 9.9.9 does not match playwright package version 1.2.3; B_IMG chose the image r/p:v9.9.9', direct.stderr.trim());
}

// ---- UI-RN-48, UI-RN-49, UI-RN-50: the install step alone, with stand-ins for npm, pnpm and yarn ----------------------
const JOB = path.join(LAYER, 'tooling', 'ui-rn-screenshots-job.sh');
installCases({
  check, eq, tmp, put, table, body: readText(JOB), script: JOB, label: 'ui-rn-screenshots', envVar: 'UI_RN_INSTALL',
  facts: { lock: 'UI-RN-48', override: 'UI-RN-49', pinned: 'UI-RN-50', table: 'UI-RN-35' },
});
check('UI-RN-50 the table keeps react-native-web as a tested version, exact', /^[0-9]+\.[0-9]+\.[0-9]+$/.test(table['react-native-web']));
// ---- UI-RN-50: a tree without Storybook or without react-native-web is exit 2 before the build, naming the package
for (const missing of ['storybook', 'react-native-web']) {
  const { root } = jobProject();
  fs.rmSync(path.join(root, 'node_modules', missing), { recursive: true });
  const r = job(root, 'full');
  eq(`UI-RN-50 a tree without ${missing} is exit 2`, 2, r.status);
  eq(`UI-RN-50 the refusal is one line on standard error naming ${missing} and saying to add it to the dependencies`, `ui-rn-screenshots: the package ${missing} is missing from the installed dependencies; add it to the project's dependencies (the image carries no ${missing})`, r.stderr.replace(/^ui-affected: full run\nreason: --full: requested\n/, '').trim());
  eq(`UI-RN-50 without ${missing} the job ran the lockfile install only: no add, no sample stories, no build`, NPM_CI, r.calls);
  eq(`UI-RN-50 without ${missing} no sample stories are written`, false, fs.existsSync(path.join(root, '.ui-rn-samples')));
  eq(`UI-RN-50 the require mode refuses the same way (exit)`, 2, cp.spawnSync('sh', ['.claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh', 'require'], { cwd: root, encoding: 'utf8' }).status);
}
check('UI-RN-49 the README documents UI_RN_INSTALL as independent of UI_WEB_INSTALL', /UI_RN_INSTALL/.test(readme) && /replaces the whole install command/.test(readme) && /independent of `UI_WEB_INSTALL`/.test(readme));
check('UI-RN-49 the fragment header names UI_RN_INSTALL', /UI_RN_INSTALL/.test(read('ci/ui-rn-screenshots.yml')));

// ---- UI-RN-15, UI-RN-17: the Storybook templates ---------------------------------------------------------------
{
  const main = read('templates/storybook-main.ts');
  const m = { exports: {} };
  // The template is plain JavaScript with a .ts name: evaluate it as a module.
  vm.runInNewContext(main.replace('export default', 'module.exports ='), { module: m });
  const conf = m.exports;
  eq('UI-RN-17 the stories are the components\' story files and the generated sample stories', '../src/**/*.stories.@(ts|tsx) ../.ui-rn-samples/*.stories.tsx', conf.stories.join(' '));
  check('UI-RN-15 the story glob matches <stem>.stories.tsx beside the component', /\.stories\.@\(ts\|tsx\)$/.test(conf.stories[0]));
  const vite = Promise.resolve(conf.viteFinal({ resolve: { alias: { '@': '/src' } } }));
  const webpack = Promise.resolve(conf.webpackFinal({ resolve: { alias: { '@': '/src' }, extensions: ['.ts'] } }));
  Promise.all([vite, webpack]).then(([v, w]) => {
    const rn = v.resolve.alias.find((a) => Object.prototype.toString.call(a.find) === '[object RegExp]');
    eq('UI-RN-17 Vite: react-native resolves to react-native-web, exactly the bare specifier', 'react-native-web', rn.replacement);
    eq('UI-RN-17 Vite: the alias matches react-native and not react-native-web', 'true false', `${rn.find.test('react-native')} ${rn.find.test('react-native-web')}`);
    check('UI-RN-17 Vite: the project\'s own aliases are kept', v.resolve.alias.some((a) => a.find === '@' && a.replacement === '/src'));
    eq('UI-RN-17 webpack: react-native resolves to react-native-web', 'react-native-web', w.resolve.alias['react-native$']);
    check('UI-RN-17 webpack: the project\'s own aliases and extensions are kept', w.resolve.alias['@'] === '/src' && w.resolve.extensions[0] === '.ts');
    check('UI-RN-17 the template sets no other config key than stories and the two hooks', Object.keys(conf).sort().join(' ') === 'stories viteFinal webpackFinal');
    const vNo = conf.viteFinal({});
    Promise.resolve(vNo).then((x) => check('UI-RN-17 Vite: a config with no resolve section gets the alias', x.resolve.alias.length === 1));
    finishAll();
  });
  const text = read('templates/storybook-preview.ts');
  const imports = [...text.matchAll(/^import ['"]([^'"]+)['"];$/gm)].map((x) => x[1]);
  eq('UI-RN-17 UI-BRD-37 the preview imports the pseudo-locale script and the determinism module of stack/ui itself, and and the height reporter of the board, nothing else', '../.claude/stack/ui/tooling/ui-pseudo-locale.js ../.claude/stack/ui/tooling/ui-determinism.js ../.claude/stack/ui/tooling/ui-board-reporter.js', imports.join(' '));
  eq('UI-RN-17 the layer holds no copy of the pseudo-locale script', false, fs.existsSync(path.join(LAYER, 'tooling', 'ui-pseudo-locale.js')) || fs.existsSync(path.join(LAYER, 'templates', 'ui-pseudo-locale.js')));
  check('UI-RN-17 the script at that path exists in stack/ui', fs.existsSync(path.join(fx.repo, 'stack/ui/tooling/ui-pseudo-locale.js')));
  check('UI-RN-17 the preview never switches the pseudo-locale on', !/pseudoLocale\s*\.\s*(?:enable|toggle)/.test(text));
  check('UI-RN-17 nothing else styles a story: the preview imports no CSS and no style file', !/\.css|\.styles/.test(text.replace(/^\/\/.*$/gm, '')));
  check('UI-RN-15 the decorator copies the parameters ds and state to the page', text.includes('context.parameters') && text.includes("'data-ui-rn-ds'") && text.includes("'data-ui-rn-state'") && text.includes('setAttribute'));
  check('UI-RN-15 a story without both parameters removes the attributes', text.includes("removeAttribute('data-ui-rn-ds')") && text.includes("removeAttribute('data-ui-rn-state')"));
  check('UI-RN-15 the template exports the decorators', /export const decorators = \[/.test(text) && /export default \{ decorators \}/.test(text));
  const renderer = read('tooling/ui-rn-renderer.cjs');
  check('UI-RN-15 the renderer reads the same two attributes', renderer.includes("'data-ui-rn-ds'") && renderer.includes("'data-ui-rn-state'"));
  check('UI-RN-17 the screenshot renderer never enables the pseudo-locale', !/pseudoLocale/.test(renderer));
  check('UI-RN-19 the renderer finds the element by data-testid, the form a testID takes in react-native-web', renderer.includes("'data-testid'"));
  check('UI-RN-17 the screenshot jobs say the pseudo-locale is off', /pseudo-locale off/.test(read('style.md')) && !/--pseudo/.test(read('ci/ui-rn-screenshots.yml')));
}

let finished = false;
function finishAll() {
  if (finished) return;
  finished = true;
  setImmediate(() => finish('the fragments parse and carry the versions of the README table, the screenshot job body ends green before any install on an empty selection and installs, writes the sample stories, builds and compares the selected set otherwise, the release job runs the full react-native-web set on the release branch and tag only, every job has its own project hook, and the Storybook templates alias react-native to react-native-web and load the pseudo-locale from stack/ui'));
}
