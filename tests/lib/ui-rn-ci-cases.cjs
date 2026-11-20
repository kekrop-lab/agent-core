// tests/lib/ui-rn-ci-cases.cjs — the cases of tests/ui-rn-ci.test.sh (facts UI-RN-15, UI-RN-17, UI-RN-22, UI-RN-25..29,
// UI-RN-33, UI-RN-35): the CI fragments of stack/ui-react-native are parsed (tests/lib/mini-yaml.cjs, no package
// needed), their versions are held equal to the table of the README, and the body of the two screenshot jobs is RUN in
// a fixture repository with stand-ins for npm and npx: it ends green before any install on an empty selection and
// installs, writes the sample stories, builds Storybook and compares the selected set otherwise. Also the two
// Storybook templates. Node core only; the shell is sh, as in the job.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const vm = require('vm');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const fx = require('./ui-rn-fixture.cjs');
const { installCases } = require('./ui-install-cases.cjs');

const LAYER = path.join(fx.repo, 'stack', 'ui-react-native');
const read = (rel) => fs.readFileSync(path.join(LAYER, ...rel.split('/')), 'utf8');
const fragment = (name) => yaml.parse(read(`ci/${name}.yml`));
const FAKE = path.join(__dirname, 'fake-rn-renderer.cjs');

// ---- UI-RN-35: the version table ---------------------------------------------------------------------------
const readme = read('README.md');
const table = {};
{
  const section = readme.slice(readme.indexOf('## Tool versions'), readme.indexOf('## What selecting it does'));
  for (const m of section.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) if (m[1] !== 'tool' && !/^-+$/.test(m[1])) table[m[1]] = m[2];
}
eq('UI-RN-35 the table lists Node, ESLint, the TypeScript parser (and its TypeScript), Storybook, react-native-web, Playwright, @axe-core/playwright, axe-core, pnpm, Yarn, Maestro, the Android system image and both CI images', '@axe-core/playwright|Android emulator|Android platform-tools|Android system image|CI image|ESLint|Emulator CI image|Maestro|Node|Playwright|Storybook|TypeScript|TypeScript parser|Yarn|axe-core|pnpm|react-native-web', Object.keys(table).sort().join('|'));
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;
for (const tool of ['Node', 'ESLint', 'TypeScript parser', 'TypeScript', 'Storybook', 'react-native-web', 'Playwright', 'pnpm', 'Yarn', 'Maestro', 'Android emulator', 'Android platform-tools']) {
  check(`UI-RN-35 ${tool} has one exact version, never a range or latest`, SEMVER.test(table[tool]), table[tool]);
}
eq('UI-RN-35 the CI image is the official Playwright image of the recorded Playwright version, exact tag', `mcr.microsoft.com/playwright:v${table.Playwright}-noble`, table['CI image']);
check('UI-RN-35 the Android system image is an exact package path: an API level, a variant and an ABI', /^system-images;android-[0-9]+;[a-z_]+;(?:x86_64|arm64-v8a)$/.test(table['Android system image']), table['Android system image']);
check('UI-RN-29 UI-RN-35 the emulator CI image is an immutable reference: a digest, never a floating tag or latest', /^[a-z0-9./-]+@sha256:[0-9a-f]{64}$/.test(table['Emulator CI image']), table['Emulator CI image']);
check('UI-RN-35 no cell of the table is a range or latest', Object.values(table).every((v) => !/[\^~*<>]|latest|\|\|/.test(v)));
check('UI-RN-35 the only place a version is stated is the table: the README names each version elsewhere only as an install command or the image', (readme.match(/\b\d+\.\d+\.\d+\b/g) || []).every((v) => Object.values(table).some((cell) => cell.includes(v))));
check('UI-RN-35 the install commands of the README repeat the table', readme.includes(`npm install --save-dev eslint@${table.ESLint} @typescript-eslint/parser@${table['TypeScript parser']} typescript@${table.TypeScript}`) && readme.includes(`Storybook ${table.Storybook}`) && readme.includes(`react-native-web ${table['react-native-web']}`) && readme.includes(`Playwright ${table.Playwright}`));
{
  const checks = (readme.match(/Selecting it makes (\w+) CI checks/) || [])[1];
  const named = /Selecting it makes[^\n]*\n/.exec(readme)[0].match(/`ui-[a-z-]+`/g).filter((n, i, a) => a.indexOf(n) === i && !/screenshots/.test(n));
  eq('UI-RN-28 the README counts the blocking checks it lists', 'four', checks);
  eq('UI-RN-28 the README lists four blocking checks', 4, named.length);
  check('UI-RN-9 UI-RN-23 the README says what the first pipeline needs: tokens.ts and .claude/ui-affected.json', /first pipeline is red until/.test(readme) && /ui-rn-tokens\.cjs build/.test(readme) && /\.claude\/ui-affected\.json/.test(readme));
  check('UI-RN-24 the README lists .storybook/ under globalBase', /globalBase[^\n]*\.storybook\//.test(readme));
  check('UI-RN-30 the README says the emulator job skips without /dev/kvm and that there is no unaccelerated mode', /\/dev\/kvm/.test(readme) && /no unaccelerated mode/.test(readme));
  check('UI-RN-33 the README records why Maestro and not Detox', /Why Maestro and not Detox/.test(readme));
  // The facts do not claim a Maestro web mode, so nothing of the layer may name or use one.
  const WEB_MODE = /web mode|maestro web|--platform[ =]web/i;
  check('UI-RN-33 the layer does not depend on a Maestro web mode: no file of the layer names it', fs.readdirSync(LAYER, { recursive: true }).filter((f) => fs.statSync(path.join(LAYER, f)).isFile()).every((f) => !WEB_MODE.test(fs.readFileSync(path.join(LAYER, f), 'utf8'))));
}

// ---- UI-RN-28: the fragments -------------------------------------------------------------------------------
eq('UI-RN-28 the fragments sit under ci/', 'ui-rn-a11y.yml ui-rn-emulator.yml ui-rn-lint.yml ui-rn-screenshots.yml ui-rn-tokens.yml', fs.readdirSync(path.join(LAYER, 'ci')).sort().join(' '));
{
  const tokens = fragment('ui-rn-tokens');
  eq('UI-RN-28 the tokens fragment defines the job and its defaults', '.ui-react-native-tokens-defaults ui-react-native-tokens', Object.keys(tokens).sort().join(' '));
  const job = tokens['ui-react-native-tokens'];
  eq('UI-RN-28 the job extends the defaults, then the project hook', '.ui-react-native-tokens-defaults .ui-react-native-tokens-project', job.extends.join(' '));
  eq('UI-RN-9 the job runs the check', 'node .claude/stack/ui-react-native/tooling/ui-rn-tokens.cjs check', job.script.join(' && '));
  eq('UI-RN-28 the image is Node of the recorded version (the build needs no other tool)', `node:${table.Node}-alpine`, tokens['.ui-react-native-tokens-defaults'].image);
  const lint = fragment('ui-rn-lint');
  eq('UI-RN-28 the lint fragment defines the job and its defaults', '.ui-react-native-lint-defaults ui-react-native-lint', Object.keys(lint).sort().join(' '));
  const ljob = lint['ui-react-native-lint'];
  eq('UI-RN-28 the lint job extends the defaults, then the project hook', '.ui-react-native-lint-defaults .ui-react-native-lint-project', ljob.extends.join(' '));
  eq('UI-RN-28 the lint job installs the recorded ESLint, TypeScript parser and TypeScript into its own workspace', `npm install --no-save --no-audit --no-fund eslint@${table.ESLint} @typescript-eslint/parser@${table['TypeScript parser']} typescript@${table.TypeScript}`, ljob.script[0]);
  eq('UI-RN-10 the lint job runs the runner', 'node .claude/stack/ui-react-native/tooling/ui-rn-lint.cjs', ljob.script[1]);
  eq('UI-RN-28 the lint image is Node of the recorded version', `node:${table.Node}-alpine`, lint['.ui-react-native-lint-defaults'].image);
  for (const [name, doc, j] of [['ui-react-native-tokens', tokens, job], ['ui-react-native-lint', lint, ljob]]) {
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
  eq('UI-RN-27 the default image is the table\'s image, exact tag', table['CI image'], defaults.variables.UI_RN_IMAGE);
  check('UI-RN-27 the default image is not latest', !/latest/.test(defaults.variables.UI_RN_IMAGE));
  eq('UI-RN-25 the Storybook build command is a variable with the documented default', 'npx storybook build -o storybook-static', defaults.variables.UI_RN_STORYBOOK_BUILD);
  eq('UI-RN-25 UI-RN-26 both jobs publish the output directory whether the job passes or fails', 'always ui-rn-screenshots/', `${defaults.artifacts.when} ${defaults.artifacts.paths.join(' ')}`);
  check('UI-RN-27 neither job sets its own image, so the hook can', !('image' in mr) && !('image' in rel));
  const all = JSON.stringify(doc);
  check('UI-RN-25 no emulator is involved in the screenshot jobs', !/emulator|kvm|avd|adb|maestro/i.test(all));
  const body = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-rn-screenshots-job.sh'), 'utf8');
  check('UI-RN-28 the job body installs the recorded Playwright, Storybook and react-native-web', body.includes(`PLAYWRIGHT_VERSION=${table.Playwright}\n`) && body.includes(`STORYBOOK_VERSION=${table.Storybook}\n`) && body.includes(`REACT_NATIVE_WEB_VERSION=${table['react-native-web']}\n`));
  check('UI-RN-25 the job body involves no emulator, device or Maestro', !/emulator|kvm|adb|maestro|avd/i.test(body.replace(/^#.*$/gm, '')));
}

// ---- UI-RN-47: the one CI job with a real browser runs in the pinned Playwright image ---------------------------
{
  const ci = fs.readFileSync(path.join(fx.repo, '.gitlab-ci.yml'), 'utf8');
  const job = /^tests-playwright:\n([\s\S]*?)(?=^\S)/m.exec(ci);
  check('UI-RN-47 the repository CI has the job tests-playwright', job !== null);
  const body = job ? job[1] : '';
  check('UI-RN-47 it runs in the Playwright image of the README table', body.includes(`image: ${table['CI image']}\n`), body);
  check('UI-RN-47 it installs the Playwright version of the README table into its workspace', body.includes(`npm install --no-save --no-audit --no-fund playwright@${table.Playwright}\n`) || body.includes(`npm install --no-save --no-audit --no-fund playwright@${table.Playwright} `));
  check('UI-RN-47 and makes a missing browser a failure, not a skip', /UI_RN_RENDERER_REQUIRE_BROWSER: "1"/.test(body));
  check('UI-RN-47 merge requests only, like the other test groups', /merge_request_event/.test(body));
  eq('UI-RN-47 its list holds the renderer test and the real browser tests of the web and React Native accessibility gates, the web icon copy render, the settle step of the browser module, the real screenshot renderer of the web layer and the determinism module in a browser and the render determinism across launches, nothing else', 'sh tests/ui-rn-renderer.test.sh\nsh tests/ui-web-a11y-browser.test.sh\nsh tests/ui-web-icons-browser.test.sh\nsh tests/ui-rn-a11y-browser.test.sh\nsh tests/ui-browser-settle.test.sh\nsh tests/ui-web-renderer-browser.test.sh\nsh tests/ui-determinism-browser.test.sh\nsh tests/ui-browser-render-determinism.test.sh',fs.readFileSync(path.join(fx.repo, 'scripts', 'ci-test-groups', 'playwright.list'), 'utf8').trim());
  check('UI-RN-47 no other test list runs it (it is CI-only in its own job)', ['core', 'coreutils', 'curl', 'alpine', 'maven'].every((g) => !fs.readFileSync(path.join(fx.repo, 'scripts', 'ci-test-groups', `${g}.list`), 'utf8').includes('ui-rn-renderer')));
  const real = fs.readFileSync(path.join(fx.repo, 'tests', 'lib', 'ui-rn-renderer-cases.cjs'), 'utf8').replace(/^\/\/.*$/gm, '');
  check('UI-RN-47 the renderer cases use no fake of Playwright', !/fake-playwright|fake-rn-renderer|fake-renderer/.test(real));
}

// ---- UI-RN-29, UI-RN-30, UI-RN-31, UI-RN-33: the emulator fragment -----------------------------------------------
{
  const doc = fragment('ui-rn-emulator');
  eq('UI-RN-29 the emulator fragment defines one job and the defaults', '.ui-react-native-emulator-defaults ui-react-native-emulator-release', Object.keys(doc).sort().join(' '));
  const job = doc['ui-react-native-emulator-release'];
  const defaults = doc['.ui-react-native-emulator-defaults'];
  eq('UI-RN-29 UI-RN-28 the job extends the defaults, then its own hook', '.ui-react-native-emulator-defaults .ui-react-native-emulator-release-project', job.extends.join(' '));
  eq('UI-RN-29 the job is in the verify stage', 'verify', job.stage);
  releaseRules('UI-RN-29 the emulator job', job);
  eq('UI-RN-29 the emulator job has exactly the rules of ui-react-native-screenshots-release', JSON.stringify(fragment('ui-rn-screenshots')['ui-react-native-screenshots-release'].rules), JSON.stringify(job.rules));
  eq('UI-RN-29 the job takes its image from the variable UI_RN_EMULATOR_IMAGE', '$UI_RN_EMULATOR_IMAGE', defaults.image);
  eq('UI-RN-29 the default is the table\'s emulator image, exact tag', table['Emulator CI image'], defaults.variables.UI_RN_EMULATOR_IMAGE);
  check('UI-RN-29 the default emulator image is not latest', !/latest/.test(defaults.variables.UI_RN_EMULATOR_IMAGE));
  eq('UI-RN-29 the output directory is published whether the job passes or fails', 'always ui-rn-emulator/', `${defaults.artifacts.when} ${defaults.artifacts.paths.join(' ')}`);
  eq('UI-RN-29 the job runs the shared body, which is the only thing in its script (the device check comes first inside it)', 'sh .claude/stack/ui-react-native/tooling/ui-rn-emulator-job.sh', job.script.join(' && '));
  check('UI-RN-29 the job sets no image of its own, so the hook can', !('image' in job));
  check('UI-RN-30 the job is not allowed to fail: a skip is a green exit of the script, not a tolerated failure', !('allow_failure' in job));
  check('UI-RN-31 the fragment has no unaccelerated mode', !/no-accel|accel off|accel auto|software/i.test(fs.readFileSync(path.join(LAYER, 'ci', 'ui-rn-emulator.yml'), 'utf8').replace(/^#.*$/gm, '')));
  const body = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-rn-emulator-job.sh'), 'utf8');
  check('UI-RN-33 UI-RN-35 the job body installs the recorded Maestro and system image', body.includes(`MAESTRO_VERSION=${table.Maestro}\n`) && body.includes(`SYSTEM_IMAGE='${table['Android system image']}'\n`));
  check('UI-RN-35 the job body checks the recorded emulator and platform-tools versions of the table', body.includes(`EMULATOR_VERSION=${table['Android emulator']}\n`) && body.includes(`PLATFORM_TOOLS_VERSION=${table['Android platform-tools']}\n`) && /version mismatch: installed \$\{have:-none\}, recorded \$want/.test(body));
  const stubbed =fs.readFileSync(path.join(LAYER, 'ci', 'ui-rn-emulator.yml'), 'utf8');
  check('UI-RN-29 the emulator hook name follows .<job>-project', stubbed.includes('.ui-react-native-emulator-release-project'));
}
// UI-RN-29, UI-RN-26: of the layer's jobs only the release ones and the emulator job have a release rule; the others
// are the per-merge-request job and the two checks that run everywhere.
{
  const jobs = {};
  for (const f of fs.readdirSync(path.join(LAYER, 'ci'))) Object.assign(jobs, fragment(f.replace(/\.yml$/, '')));
  const names = Object.keys(jobs).filter((n) => !n.startsWith('.')).sort();
  eq('UI-RN-28 UI-RNA-6 the layer defines exactly seven jobs', 'ui-react-native-a11y ui-react-native-a11y-release ui-react-native-emulator-release ui-react-native-lint ui-react-native-screenshots ui-react-native-screenshots-release ui-react-native-tokens', names.join(' '));
  eq('UI-RN-29 UI-RN-26 only the three release jobs run on the release checkpoint', 'ui-react-native-a11y-release ui-react-native-emulator-release ui-react-native-screenshots-release', names.filter((n) => jobs[n].rules && jobs[n].rules.some((r) => /CI_COMMIT_TAG/.test(r.if))).join(' '));
  eq('UI-RN-25 only the screenshot, the accessibility, the tokens and the lint job run on a merge request', 'ui-react-native-a11y ui-react-native-lint ui-react-native-screenshots ui-react-native-tokens', names.filter((n) => jobs[n].rules && jobs[n].rules.some((r) => /merge_request/.test(r.if))).sort().join(' '));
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
      UI_RN_IMAGE: table['CI image'], CI_JOB_IMAGE: '',
    }, env || {}),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '', fake: fs.existsSync(path.join(root, 'fake.log')) };
}
const SAMPLES_LINE = 'ui-rn-samples: wrote .ui-rn-samples/samples.stories.tsx (4 samples)';
const NPM_CI = 'npm ci --no-audit --no-fund';
const INSTALL = `npm install --no-save --no-audit --no-fund playwright@${table.Playwright} storybook@${table.Storybook} react-native-web@${table['react-native-web']}`;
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
  eq('UI-RN-25 the job installed the recorded tools, then built Storybook with the variable\'s command', `${NPM_CI}\n${INSTALL}\nbuilt`, r.calls);
  check('UI-RN-25 the sample stories were written before the build', fs.existsSync(path.join(root, '.ui-rn-samples/samples.stories.tsx')));
  const files = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), p); else files.push(p); } };
  walk(path.join(root, 'ui-rn-screenshots'), '');
  eq('UI-RN-25 the artifact directory holds the element list, the proposed baseline and the story image of the selected set only', 'DS-CARD/default.png elements.txt stories/src/card/card.tsx/DS-CARD/default.png', files.sort().join(' '));
  fx.adopt(root, path.join(root, 'ui-rn-screenshots'), 'design/screenshots');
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
  check('UI-RN-26 the full mode fetches nothing from origin', !/fetch/.test(fs.readFileSync(path.join(LAYER, 'tooling/ui-rn-screenshots-job.sh'), 'utf8').split('full)')[1].split(';;')[0]));
  check('UI-RN-26 only the full mode passes --release to compare, never an environment variable', (() => { const b = fs.readFileSync(path.join(LAYER, 'tooling/ui-rn-screenshots-job.sh'), 'utf8'); const full = b.split('full)')[1].split(';;')[0]; const mr = b.split('\n  mr)')[1].split(';;')[0]; return full.includes('compare_args="--release"') && !mr.includes('--release') && !/\$\{?[A-Z_]*RELEASE/.test(b.replace(/^#.*$/gm, '')); })());
  check('UI-RN-48 UI-RN-50 the job of a project with a lock file installs its own dependencies first (npm ci), then the recorded tools', job(root, 'full').calls.startsWith(`${NPM_CI}\n${INSTALL}`));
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
  const body = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-rn-screenshots-job.sh'), 'utf8');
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
  eq('UI-RN-52 UI-RN-53 CI_JOB_IMAGE is read before UI_RN_IMAGE, and the line names CI_JOB_IMAGE', MISMATCH(other, '1.0.0', 'CI_JOB_IMAGE'), pre({ CI_JOB_IMAGE: other, UI_RN_IMAGE: table['CI image'] }).stderr.trim());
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
  check('UI-RN-54 the web script calls it with its prefix, version and variables', webCode.includes('.claude/stack/ui/tooling/ui-playwright-preflight.sh ui-web-screenshots "$PLAYWRIGHT_VERSION" CI_JOB_IMAGE UI_WEB_IMAGE'));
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
const RN_WEB = `react-native-web@${table['react-native-web']}`;
installCases({
  check, eq, tmp, put, table, body: fs.readFileSync(JOB, 'utf8'), script: JOB, label: 'ui-rn-screenshots', envVar: 'UI_RN_INSTALL',
  facts: { lock: 'UI-RN-48', override: 'UI-RN-49', pinned: 'UI-RN-50', overrideTools: 'UI-RN-51', table: 'UI-RN-35' },
  packages: [`playwright@${table.Playwright}`, `storybook@${table.Storybook}`, RN_WEB],
});
check('UI-RN-50 the pinned package list includes react-native-web at the table version', fs.readFileSync(JOB, 'utf8').includes('"react-native-web@$REACT_NATIVE_WEB_VERSION"') && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(table['react-native-web']));
check('UI-RN-49 the README documents UI_RN_INSTALL as independent of UI_WEB_INSTALL', /UI_RN_INSTALL/.test(readme) && /replaces the whole install command/.test(readme) && /independent of `UI_WEB_INSTALL`/.test(readme));
check('UI-RN-49 the fragment header names UI_RN_INSTALL', /UI_RN_INSTALL/.test(read('ci/ui-rn-screenshots.yml')));
check('UI-RN-48 the emulator job installs none of the consumer\'s dependencies: no lockfile, no pnpm, no yarn, no npm ci', !/pnpm|yarn|npm (?:ci|install)|package-lock/.test(fs.readFileSync(path.join(LAYER, 'tooling', 'ui-rn-emulator-job.sh'), 'utf8').replace(/^\s*#.*$/gm, '')));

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
  eq('UI-RN-17 the preview imports the pseudo-locale script and the determinism module of stack/ui itself, and nothing else', '../.claude/stack/ui/tooling/ui-pseudo-locale.js ../.claude/stack/ui/tooling/ui-determinism.js', imports.join(' '));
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
  setImmediate(() => finish('the fragments parse and carry the versions of the README table, the screenshot job body ends green before any install on an empty selection and installs, writes the sample stories, builds and compares the selected set otherwise, the release job runs the full react-native-web set on the release branch and tag only, the emulator job has the same rules and no unaccelerated mode, every job has its own project hook, and the Storybook templates alias react-native to react-native-web and load the pseudo-locale from stack/ui'));
}
