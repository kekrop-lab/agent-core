// tests/lib/ui-board-ci-cases.cjs — the cases of tests/ui-board-ci.test.sh (facts UI-BRD-17, UI-BRD-18, UI-BRD-20, UI-BRD-21, UI-BRD-50, UI-BRD-51,
// UI-BRD-55, UI-BRD-70 to UI-BRD-76, UI-WEB-128 and the CI-FP facts they lean on): the four CI jobs of the board, `ui-web-board` and
// `ui-web-board-release` (stack/ui-web), `ui-react-native-board` and `ui-react-native-board-release` (stack/ui-react-native), how each is in a
// pipeline (manual on a merge request, the opt-in variable, the default branch, the release pipelines), and the default-branch wiring of the web
// one (the story cache, the build taken from the screenshot job).
//
// Method, as for the heavy jobs of the layers (tests/lib/ui-web-ci-rules-cases.cjs): each fragment is parsed (tests/lib/mini-yaml.cjs),
// the job is resolved as GitLab merges it (the defaults job, the consumer's hook last) and tests/lib/ci-rules-eval.cjs evaluates its
// `rules:` against a SIMULATED pipeline. The body of the React Native job, ui-rn-board-job.sh, is RUN in a fixture project with stand-ins
// for the package managers and for the Storybook build. Node core only; no GitLab, no network, no browser.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const ev = require('./ci-rules-eval.cjs');
const fx = require('./ui-board-fixture.cjs');

const REPO = path.join(__dirname, '..', '..');
const read = (...p) => readText(path.join(REPO, ...p));
const WEB = yaml.parseFragment(read('stack', 'ui-web', 'ci', 'ui-web-board.yml'));
// the screenshot job as GitLab merges it, which the board of the web layer shares its image, cache and input variables with
const shotsDefaults = ev.resolveJob(yaml.parseFragment(read('stack', 'ui-web', 'ci', 'ui-web-screenshots.yml')), 'ui-web-screenshots', {});
const RN = yaml.parseFragment(read('stack', 'ui-react-native', 'ci', 'ui-rn-board.yml'));
const SHOTS = yaml.parseFragment(read('stack', 'ui-react-native', 'ci', 'ui-rn-screenshots.yml'));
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
  eq('UI-BRD-17 UI-BRD-72 the fragment defines the job ui-web-board, its defaults and the release job ui-web-board-release, and nothing else', JSON.stringify(['.ui-web-board-defaults', 'ui-web-board', 'ui-web-board-release']), JSON.stringify(Object.keys(WEB)));
  check('UI-BRD-17 VEN-SEAM-9 every runnable job of the fragment starts with the basename of its layer, the rule of bootstrap.sh', Object.keys(WEB).filter((k) => !k.startsWith('.')).every((k) => k.startsWith('ui-web-')));
  eq('UI-BRD-17 the job is in the verify stage', 'verify', job.stage);
  const defaults = WEB['.ui-web-board-defaults'];
  eq('UI-BRD-17 UI-WEB-35 it runs on the image of the screenshot jobs, UI_WEB_IMAGE, with the same default', JSON.stringify(['$UI_WEB_IMAGE', shotsDefaults.variables.UI_WEB_IMAGE]), JSON.stringify([defaults.image, defaults.variables.UI_WEB_IMAGE]));
  eq('UI-WEB-124 UI-WEB-49 the first line of the script is the version preflight under the label of the board', 'UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh preflight', job.script[0]);
  eq('UI-BRD-17 UI-BRD-30 UI-BRD-50 UI-BRD-74 the script: the preflight, the reuse check of the default branch, the install and the Storybook build of the other pipelines, and then `build --storybook storybook-static` from the repository root with the creation time of the pipeline as the build time', JSON.stringify([
    'UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh preflight',
    '[ -z "$UI_WEB_BOARD_REUSE_BUILD" ] || UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh reuse',
    '[ -n "$UI_WEB_BOARD_REUSE_BUILD" ] || UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh install',
    '[ -n "$UI_WEB_BOARD_REUSE_BUILD" ] || UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh build',
    '[ -f ui-web-screenshots/no-storybook.txt ] || [ -z "$UI_WEB_BOARD_CHANGES" ] || UI_WEB_JOB_LABEL=ui-web-board sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh board-changes',
    '[ -f ui-web-screenshots/no-storybook.txt ] || [ -n "$UI_WEB_BOARD_CHANGES" ] || node .claude/stack/ui/tooling/ui-board.cjs build --storybook storybook-static --build-time "$CI_PIPELINE_CREATED_AT" $UI_WEB_BOARD_STORY_CACHE_ARG',
    'node .claude/stack/ui/tooling/ui-source-maps.cjs --config .claude/ui-web.json --label ui-web-board ui-board/storybook ui-board/storybook-before',
  ]), JSON.stringify(job.script));
  eq('UI-BRD-17 it is interruptible', true, job.interruptible);
  check('UI-BRD-17 UI-BRD-70 UI-BRD-71 it has no job-level allow_failure: only the manual rule of the merge request carries one, and the push rule is automatic and blocking', job.allow_failure === undefined && job.rules.map((r) => r.allow_failure).join() === ',true,');
  check('UI-BRD-30 the script names no package manager and no Storybook command itself: the install and the build are the job script\'s', !/\b(?:npm|pnpm|yarn|storybook|apk|apt-get|pip)\b/.test(job.script.join('\n').replace(/\.claude\/stack\/[a-z-]+\/tooling\/[a-z-]+\.[a-z]+|--storybook storybook-static|ui-web-screenshots\/no-storybook\.txt|ui-board\/storybook(?:-before)?/g, '')));
  eq('UI-BRD-30 on a merge request it waits for the build of the web image and for nothing else: no needs on ui-web-screenshots and no artifact of it', JSON.stringify([['ui-web-image-build'], undefined, undefined]), JSON.stringify([[].concat(job.needs), job.dependencies, job.rules[0].needs]));
  check('UI-BRD-30 the fragment names the screenshot job only in comments, in the job script it runs and in the `needs` of the rule of the default branch', strip(read('stack', 'ui-web', 'ci', 'ui-web-board.yml')).match(/ui-web-screenshots\b(?!-job\.sh|\/no-storybook)/g).length === 1 && JSON.stringify(job.rules[2].needs).includes('ui-web-screenshots'));
  eq('UI-BRD-17 it extends its defaults, then the project hook (VEN-SEAM-10)', JSON.stringify(['.ui-web-board-defaults', '.ui-web-board-project']), JSON.stringify(job.extends));
  eq('UI-BRD-17 the output directory is the job artifact, exposed on the merge request', JSON.stringify({ expose_as: 'ui board', paths: ['ui-board/'], expire_in: '14 days' }), JSON.stringify(defaults.artifacts));
  eq('UI-BRD-17 the artifact is the directory the script writes by default', 'ui-board/', defaults.artifacts.paths[0]);
  check('UI-BRD-17 the script writes no other directory by default', !/--out/.test(job.script.join(' ')));
  check('UI-BRD-17 TOOL-IMG-14 the job waits for the build of the web image', [].concat(job.needs).includes('ui-web-image-build'));
  check('UI-BRD-17 the job is in the web layer and no rule looks at the files of the tree to tell the platforms apart', !/exists|sample\.tsx/.test(strip(read('stack', 'ui-web', 'ci', 'ui-web-board.yml'))) && !fs.existsSync(path.join(REPO, 'stack', 'ui', 'ci', 'ui-board.yml')) && !fs.existsSync(path.join(REPO, 'stack', 'ui', 'ci', 'ui-web-board.yml')));

  const rules = job.rules;
  eq('UI-BRD-17 UI-BRD-76 three rules: the merge request with the opt-in, the merge request manual, the push to the default branch', 3, rules.length);
  eq('UI-BRD-17 UI-BRD-76 the first two rules are the merge request event, compared with the default branch, the first only with the opt-in variable at "true"', JSON.stringify(['$CI_PIPELINE_SOURCE == "merge_request_event" && $UI_WEB_BOARD_AUTO == "true"', '$CI_PIPELINE_SOURCE == "merge_request_event"', 'refs/heads/$CI_DEFAULT_BRANCH', 'refs/heads/$CI_DEFAULT_BRANCH']), JSON.stringify([rules[0].if, rules[1].if, rules[0].changes.compare_to, rules[1].changes.compare_to]));
  eq('UI-BRD-17 UI-BRD-20 CI-FP-3 UI-BRD-50 UI-BRD-51 the push to the default branch carries no filter, takes the build of the screenshot job, runs even when that job failed, gives the build the story cache and drops the dependency caches it never reads', JSON.stringify({ if: '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', needs: ['ui-web-image-build', { job: 'ui-web-screenshots', artifacts: true }], when: 'always', variables: { UI_WEB_BOARD_DEPS_KEY_SUFFIX: '-unused-on-reuse', UI_WEB_BOARD_STORY_CACHE_POLICY: 'pull-push', UI_WEB_BOARD_REUSE_BUILD: '1', UI_WEB_BOARD_STORY_CACHE_ARG: '--story-cache .ui-board-cache/story-map.json' } }), JSON.stringify(rules[2]));
  const stores = defaults.cache.slice(0, 3).map((c) => ({ key: { files: c.key.files, prefix: c.key.prefix.replace('${UI_WEB_BOARD_DEPS_KEY_SUFFIX}', '') }, paths: c.paths, policy: c.policy }));
  eq('UI-BRD-30 UI-WEB-93 UI-WEB-96 the job caches the download store of the manager its lockfile selects, as the screenshot job does, under the same keys, and restores it on a merge request', JSON.stringify([shotsDefaults.cache, 'pull', ['', '', '']]), JSON.stringify([stores, defaults.variables.UI_WEB_CACHE_POLICY, defaults.cache.slice(0, 3).map((c) => (c.key.prefix.match(/\$\{UI_WEB_BOARD_DEPS_KEY_SUFFIX\}$/) ? '' : c.key.prefix))]));
  eq('UI-WEB-130 UI-BRD-50 the keys of the three stores end in a variable that is empty by default and is set to a key nobody writes by the default-branch rule, which installs nothing, so that job restores no dependency cache and, its policy staying pull, uploads none', JSON.stringify(['', '-unused-on-reuse', 'pull']), JSON.stringify([defaults.variables.UI_WEB_BOARD_DEPS_KEY_SUFFIX, rules[2].variables.UI_WEB_BOARD_DEPS_KEY_SUFFIX, defaults.variables.UI_WEB_CACHE_POLICY]));
  eq('UI-WEB-130 UI-BRD-51 the one more cache entry is the story map: a key of its own per ref, the directory of the file, a policy of its own that only the default-branch rule sets to pull-push', JSON.stringify([{ key: 'ui-board-story-map-$CI_COMMIT_REF_SLUG', paths: ['.ui-board-cache/'], policy: '$UI_WEB_BOARD_STORY_CACHE_POLICY' }, 4]), JSON.stringify([defaults.cache[3], defaults.cache.length]));
  eq('UI-BRD-50 UI-BRD-51 the defaults leave both the reuse and the cache argument empty, so a merge request builds its own Storybook and passes no cache', JSON.stringify(['', '']), JSON.stringify([defaults.variables.UI_WEB_BOARD_REUSE_BUILD, defaults.variables.UI_WEB_BOARD_STORY_CACHE_ARG]));
  eq('UI-WEB-93 the store directories are those of the screenshot job', JSON.stringify(['npm_config_cache', 'npm_config_store_dir', 'YARN_CACHE_FOLDER'].map((k) => shotsDefaults.variables[k])), JSON.stringify(['npm_config_cache', 'npm_config_store_dir', 'YARN_CACHE_FOLDER'].map((k) => defaults.variables[k])));
}

// ---- UI-BRD-50 to UI-BRD-55, UI-WEB-128: the default-branch board, the script run line by line on stand-ins
{
  const defaults = WEB['.ui-web-board-defaults'];
  const job = WEB['ui-web-board'];
  const BUILD_TIME = '2026-12-02T09:30:00Z';
  const dir = tmp('ui-board-default-branch');
  put(dir, '.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', '#!/bin/sh\necho "job $UI_WEB_JOB_LABEL $1" >> "$STUB_LOG"\n');
  put(dir, '.claude/stack/ui/tooling/ui-board.cjs', "require('fs').appendFileSync(process.env.STUB_LOG, 'board ' + process.argv.slice(2).join(' ') + '\\n');\n");
  put(dir, '.claude/stack/ui/tooling/ui-source-maps.cjs', '');
  // The script as the runner runs it: each line in its own shell, with the variables of the job (the defaults, then the rule that holds it).
  const play = (variables) => {
    const log = path.join(dir, 'stub.log');
    fs.rmSync(log, { force: true });
    const env = Object.assign({}, process.env, defaults.variables, variables, { STUB_LOG: log, CI_PIPELINE_CREATED_AT: BUILD_TIME });
    const statuses = job.script.map((line) => cp.spawnSync('sh', ['-c', line], { cwd: dir, env, encoding: 'utf8' }).status);
    return { statuses, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
  };
  const onMr = play({});
  eq('UI-BRD-30 UI-BRD-17 UI-BRD-74 a merge request runs the preflight, the install, the Storybook build and the board with the build time of the pipeline and no cache', JSON.stringify([[0, 0, 0, 0, 0, 0, 0], ['job ui-web-board preflight', 'job ui-web-board install', 'job ui-web-board build', `board build --storybook storybook-static --build-time ${BUILD_TIME}`]]), JSON.stringify([onMr.statuses, onMr.calls]));
  // UI-BRD-95: on a merge request the rule sets the variable, and then the mode board-changes of the job script replaces the plain build of the board
  for (const i of [0, 1]) {
    const withChanges = play(job.rules[i].variables);
    eq('UI-BRD-95 UI-BRD-17 a merge request rule runs the preflight, the install, the Storybook build and then the board-changes mode of the job script: the changes page, and not the plain board build (rule ' + i + ')', JSON.stringify([[0, 0, 0, 0, 0, 0, 0], ['job ui-web-board preflight', 'job ui-web-board install', 'job ui-web-board build', 'job ui-web-board board-changes']]), JSON.stringify([withChanges.statuses, withChanges.calls]));
  }
  const onDefault = play(job.rules[2].variables);
  eq('UI-BRD-50 UI-BRD-51 the default branch runs the preflight, the check of the published build and the board with the story cache: no install and no Storybook build', JSON.stringify([[0, 0, 0, 0, 0, 0, 0], ['job ui-web-board preflight', 'job ui-web-board reuse', `board build --storybook storybook-static --build-time ${BUILD_TIME} --story-cache .ui-board-cache/story-map.json`]]), JSON.stringify([onDefault.statuses, onDefault.calls]));
  // UI-BRD-57: the script on the real job script, with the board stood in for, over the three states of the artifacts of the screenshot job
  const real = tmp('ui-board-marker');
  fs.cpSync(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'), path.join(real, '.claude', 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'), { recursive: true });
  fs.cpSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-playwright-preflight.sh'), path.join(real, '.claude', 'stack', 'ui', 'tooling', 'ui-playwright-preflight.sh'));
  fs.cpSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-app-root.sh'), path.join(real, '.claude', 'stack', 'ui', 'tooling', 'ui-app-root.sh'));
  fs.cpSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-run-ended.sh'), path.join(real, '.claude', 'stack', 'ui', 'tooling', 'ui-run-ended.sh'));
  put(real, '.claude/stack/ui/tooling/ui-board.cjs', "require('fs').appendFileSync(process.env.STUB_LOG, 'board ' + process.argv.slice(2).join(' ') + '\\n');\n");
  put(real, '.claude/stack/ui/tooling/ui-source-maps.cjs', '');
  const playReal = () => {
    const log = path.join(real, 'stub.log');
    fs.rmSync(log, { force: true });
    const env = Object.assign({}, process.env, defaults.variables, job.rules[2].variables, { STUB_LOG: log, UI_WEB_IMAGE: shotsDefaults.variables.UI_WEB_IMAGE, CI_JOB_IMAGE: '', CI_PIPELINE_CREATED_AT: BUILD_TIME });
    const runs = job.script.map((line) => cp.spawnSync('sh', ['-c', line], { cwd: real, env, encoding: 'utf8' }));
    return { statuses: runs.map((r) => r.status), stdout: runs.map((r) => r.stdout).join(''), stderr: runs.map((r) => r.stderr).join(''), calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
  };
  put(real, 'ui-web-screenshots/no-storybook.txt', 'no Storybook was built: no element needs comparing (x)\nsecond line\n');
  const marked = playReal();
  eq('UI-BRD-57 with the marker the job ends 0 after one line naming the reason, runs no install, no build and no board', JSON.stringify([[0, 0, 0, 0, 0, 0, 0], 'ui-web-board: no board built: no Storybook was built: no element needs comparing (x)\n', '', '']), JSON.stringify([marked.statuses, marked.stdout, marked.stderr, marked.calls]));
  check('UI-BRD-57 and writes no board', !fs.existsSync(path.join(real, 'ui-board')));
  put(real, 'storybook-static/index.json', '{"v":5,"entries":{}}');
  eq('UI-BRD-57 the marker wins over a build that is also there: the board is not built', JSON.stringify([[0, 0, 0, 0, 0, 0, 0], '']), JSON.stringify([playReal().statuses, playReal().calls]));
  fs.rmSync(path.join(real, 'ui-web-screenshots'), { recursive: true });
  const built = playReal();
  eq('UI-BRD-57 UI-BRD-50 with no marker and a build the board is built on it, with the build time and the story cache', JSON.stringify([[0, 0, 0, 0, 0, 0, 0], `board build --storybook storybook-static --build-time ${BUILD_TIME} --story-cache .ui-board-cache/story-map.json\n`]), JSON.stringify([built.statuses, built.calls]));
  fs.rmSync(path.join(real, 'storybook-static'), { recursive: true });
  const none = playReal();
  eq('UI-BRD-57 with no marker and no build the reuse step is exit 2 naming the missing build, as before', JSON.stringify([2, true]), JSON.stringify([none.statuses[1], /the Storybook build of ui-web-screenshots is missing/.test(none.stderr)]));
  // UI-BRD-56 (the lookup of the board takes only the three story values, with or without the cache) is tests/ui-board-incremental.test.sh
  check('UI-BRD-50 the board of the default branch begins with the version preflight, before anything else', job.script[0].endsWith('ui-web-screenshots-job.sh preflight'));
  check('UI-BRD-51 UI-BRD-95 only the rule of the default branch gives the build a cache: the two merge request rules set no variable but UI_WEB_BOARD_CHANGES, which asks for the changes page, and no needs', [0, 1].every((i) => JSON.stringify(job.rules[i].variables) === JSON.stringify({ UI_WEB_BOARD_CHANGES: '1' }) && job.rules[i].needs === undefined));
  check('UI-BRD-95 the default-branch rule and the release job pass no UI_WEB_BOARD_CHANGES: the variable is empty in the defaults and no other rule sets it', defaults.variables.UI_WEB_BOARD_CHANGES === '' && job.rules[2].variables.UI_WEB_BOARD_CHANGES === undefined && /--changes/.test(strip(read('stack', 'ui-web', 'ci', 'ui-web-board.yml')).split('ui-web-board-release:')[1]) === false);
  eq('UI-BRD-51 the cache entry is pull on a merge request, so no pipeline of another ref writes it', 'pull', defaults.variables.UI_WEB_CACHE_POLICY);

  // the mode of the job script that checks the published build: a missing one is exit 2 naming it, never a build of its own
  const jobScript = path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh');
  const withBuild = tmp('ui-board-reuse-present');
  put(withBuild, 'storybook-static/index.json', '{"v":5,"entries":{}}');
  const present = cp.spawnSync('sh', [jobScript, 'reuse'], { cwd: withBuild, encoding: 'utf8', env: Object.assign({}, process.env, { UI_WEB_JOB_LABEL: 'ui-web-board' }) });
  eq('UI-BRD-50 the reuse check passes when the published build is there', JSON.stringify([0, '', '']), JSON.stringify([present.status, present.stdout, present.stderr]));
  const without = tmp('ui-board-reuse-missing');
  put(without, 'storybook-static/assets/app.js', 'x');
  const missing = cp.spawnSync('sh', [jobScript, 'reuse'], { cwd: without, encoding: 'utf8', env: Object.assign({}, process.env, { UI_WEB_JOB_LABEL: 'ui-web-board' }) });
  eq('UI-BRD-50 a missing build is exit 2, one line naming the build and the label of the board, and nothing is installed or built', JSON.stringify([2, true, '']), JSON.stringify([missing.status, /^ui-web-board: the Storybook build of ui-web-screenshots is missing \(no storybook-static\/index\.json among the artifacts of that job\)/.test(missing.stderr) && missing.stderr.trim().split('\n').length === 1, missing.stdout]));
  const empty = tmp('ui-board-reuse-none');
  eq('UI-BRD-50 a job with no artifact at all is the same exit 2', 2, cp.spawnSync('sh', [jobScript, 'reuse'], { cwd: empty, encoding: 'utf8' }).status);
  check('UI-BRD-50 the job script never builds in the reuse mode: the mode has no install, no build and no eval', !/install_dependencies|eval "\$BUILD"/.test(readText(jobScript).split('\n  reuse)')[1].split(';;')[0]));

  // UI-WEB-128: the screenshot job publishes its Storybook only on a push to the default branch, in the same artifacts, whether it fails or not
  const shotsDoc = yaml.parseFragment(read('stack', 'ui-web', 'ci', 'ui-web-screenshots.yml'));
  const sd = shotsDoc['.ui-web-screenshots-defaults'];
  eq('UI-WEB-128 UI-WEB-68 the artifacts hold the output directory and, as a literal path, the Storybook build, always, for 14 days: no variable in a path', JSON.stringify({ when: 'always', expire_in: '14 days', paths: ['ui-web-screenshots/', 'storybook-static/'] }), JSON.stringify(sd.artifacts));
  const shotJob = shotsDoc['ui-web-screenshots'];
  check('UI-WEB-128 neither the defaults, nor a rule, nor the release job names a variable for the path', !JSON.stringify(shotsDoc).includes('UI_WEB_STORYBOOK_ARTIFACT') && shotJob.rules.every((r) => r.variables === undefined || Object.keys(r.variables).join() === 'UI_WEB_CACHE_POLICY'));
  check('UI-WEB-128 the build the board takes is the directory the board reads', sd.artifacts.paths.includes('storybook-static/') && job.script.join(' ').includes('--storybook storybook-static'));

  // UI-BRD-55: the React Native board is not made incremental by these facts
  const rn = RN['ui-react-native-board'];
  check('UI-BRD-55 the React Native board job takes no artifact of the screenshot job, passes no story cache and has no rule with needs', JSON.stringify([].concat(rn.needs)) === JSON.stringify(['ui-react-native-image-build']) && rn.rules.every((r) => r.needs === undefined) && !/story-cache|artifacts: true/.test(strip(read('stack', 'ui-react-native', 'ci', 'ui-rn-board.yml'))) && !/story-cache/.test(read('stack', 'ui-react-native', 'tooling', 'ui-rn-board-job.sh')));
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
    ['the Storybook build script of a platform layer no fragment names (UI-WEB-576)', '.claude/stack/zz-platform/tooling/storybook-build.sh', true],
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
  const shotsRaw = yaml.parseFragment(read('stack', 'ui-web', 'ci', 'ui-web-screenshots.yml'));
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
  eq('UI-BRD-18 UI-BRD-72 the fragment defines the job, its defaults and the release job, and nothing else', JSON.stringify(['.ui-react-native-board-defaults', 'ui-react-native-board', 'ui-react-native-board-release']), JSON.stringify(Object.keys(RN)));
  eq('UI-BRD-18 the job is in the verify stage and waits for the build of the layer image', JSON.stringify(['verify', ['ui-react-native-image-build']]), JSON.stringify([job.stage, [].concat(job.needs)]));
  eq('UI-BRD-18 TOOL-IMG-4 it runs on the layer image, whose default is the image of the screenshot job', JSON.stringify(['$UI_RN_IMAGE', `$CI_REGISTRY_IMAGE/agent-core-ui-react-native:${tag}`, SHOTS['.ui-react-native-screenshots-defaults'].variables.UI_RN_IMAGE]), JSON.stringify([RN['.ui-react-native-board-defaults'].image, RN['.ui-react-native-board-defaults'].variables.UI_RN_IMAGE, SHOTS['.ui-react-native-screenshots-defaults'].variables.UI_RN_IMAGE]));
  eq('UI-BRD-18 it extends its defaults, then the project hook', JSON.stringify(['.ui-react-native-board-defaults', '.ui-react-native-board-project']), JSON.stringify(job.extends));
  eq('UI-BRD-18 it runs the job script and nothing else', JSON.stringify(['sh .claude/stack/ui-react-native/tooling/ui-rn-board-job.sh']), JSON.stringify(job.script));
  check('UI-BRD-18 UI-BRD-70 UI-BRD-71 it is interruptible and has no job-level allow_failure: the manual rules carry it', job.interruptible === true && job.allow_failure === undefined && job.rules.map((r) => r.allow_failure).join() === ',true,,true');
  eq('UI-BRD-18 UI-BRD-17 the artifact and expose_as are those of the web job, under a name of their own', JSON.stringify({ expose_as: 'ui board react native', paths: ['ui-board/'], expire_in: '14 days' }), JSON.stringify(RN['.ui-react-native-board-defaults'].artifacts));
  eq('UI-BRD-18 the Storybook build command and the dependency cache are those of the screenshot job', JSON.stringify([SHOTS['.ui-react-native-screenshots-defaults'].variables.UI_RN_STORYBOOK_BUILD, SHOTS['.ui-react-native-screenshots-defaults'].cache]), JSON.stringify([RN['.ui-react-native-board-defaults'].variables.UI_RN_STORYBOOK_BUILD, RN['.ui-react-native-board-defaults'].cache]));

  // UI-BRD-21: the input list is the screenshot job's, with the fragment of the board named
  const shotPaths = SHOTS['ui-react-native-screenshots'].rules[0].changes.paths;
  const boardPaths = job.rules[0].changes.paths;
  eq('UI-BRD-21 UI-BRD-33 UI-RN-25 UI-RN-65 the list is the one of ui-react-native-screenshots, and names the fragment of the board and the config of the web layer', JSON.stringify([...shotPaths, '.claude/stack/ui-react-native/ci/ui-rn-board.yml', '.claude/ui-web.json'].sort()), JSON.stringify([...boardPaths].sort()));
  eq('UI-BRD-21 the variables of the list and their defaults are those of the screenshot job', JSON.stringify(['UI_RN_STYLE_INPUT', 'UI_RN_TOKENS_INPUT', 'UI_RN_DESIGN_INPUT', 'UI_RN_SOURCE_INPUT'].map((k) => SHOTS['.ui-react-native-screenshots-defaults'].variables[k])), JSON.stringify(['UI_RN_STYLE_INPUT', 'UI_RN_TOKENS_INPUT', 'UI_RN_DESIGN_INPUT', 'UI_RN_SOURCE_INPUT'].map((k) => RN['.ui-react-native-board-defaults'].variables[k])));
  eq('UI-BRD-21 the merge request rules are compared with the default branch', JSON.stringify(['refs/heads/$CI_DEFAULT_BRANCH', 'refs/heads/$CI_DEFAULT_BRANCH']), JSON.stringify([job.rules[0].changes.compare_to, job.rules[1].changes.compare_to]));
  eq('UI-BRD-21 UI-BRD-70 the first two rules are the merge request event, compared with the default branch, the first only with the opt-in variable at "true"', JSON.stringify(['$CI_PIPELINE_SOURCE == "merge_request_event" && $UI_RN_BOARD_AUTO == "true"', '$CI_PIPELINE_SOURCE == "merge_request_event"']), JSON.stringify([job.rules[0].if, job.rules[1].if]));
  eq('UI-BRD-21 UI-BRD-71 CI-FP-3 the push to the default branch has no filter, is automatic with the opt-in variable and manual without it, and uploads the dependency cache either way', JSON.stringify([{ if: '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH && $UI_RN_BOARD_AUTO == "true"', variables: { UI_RN_CACHE_POLICY: 'pull-push' } }, { if: '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', when: 'manual', allow_failure: true, variables: { UI_RN_CACHE_POLICY: 'pull-push' } }]), JSON.stringify([job.rules[2], job.rules[3]]));
  eq('UI-BRD-21 four rules only: no React Native tree filter, no release rule (UI-BRD-72)', 4, job.rules.length);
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

// ---- UI-BRD-70 to UI-BRD-76: how each board job is in a pipeline, for both platforms
// The opt-in variable is read from the pipeline: a CI/CD variable of the project or its group, which `rules:if` always sees.
const withVar = (pl, name, value) => ({ vars: Object.assign({}, pl.vars, { [name]: value }), changed: pl.changed });
const withSource = (pl, branch) => ({ vars: Object.assign({}, pl.vars, { CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: branch }), changed: pl.changed });
// what the job is in the pipeline: 'none', or its `when` with `allow_failure` (an unset `when` is on_success, an unset allow_failure is false)
const how = (job, pl) => {
  const r = ev.evaluate(job, pl);
  if (!r.included) return 'none';
  const rule = job.rules[r.rule];
  return `${rule.when === 'manual' ? 'manual' : 'automatic'}${rule.allow_failure === true ? ', never blocks' : ', blocks'}`;
};
const RELEASE_BRANCH = 'chore/release-v1.2.3';
const PLATFORMS = [
  { name: 'web', doc: WEB, board: 'ui-web-board', release: 'ui-web-board-release', hook: '.ui-web-board-project', releaseHook: '.ui-web-board-release-project', auto: 'UI_WEB_BOARD_AUTO', input: 'src/features/x/design/x.json', defaultBranch: 'automatic, blocks' },
  { name: 'react-native', doc: RN, board: 'ui-react-native-board', release: 'ui-react-native-board-release', hook: '.ui-react-native-board-project', releaseHook: '.ui-react-native-board-release-project', auto: 'UI_RN_BOARD_AUTO', input: 'src/features/x/design/x.json', defaultBranch: 'manual, never blocks' },
];
for (const P of PLATFORMS) {
  const board = ev.resolveJob(P.doc, P.board, {});
  const release = ev.resolveJob(P.doc, P.release, {});
  const tag = `${P.name}`;
  // UI-BRD-70: the merge request
  eq(`UI-BRD-70 ${tag}: a merge request that changes an input holds the board as a manual job that never blocks`, 'manual, never blocks', how(board, mr([P.input])));
  eq(`UI-BRD-70 ${tag}: with the opt-in variable at "true" the same merge request holds it as an automatic job that blocks`, 'automatic, blocks', how(board, withVar(mr([P.input]), P.auto, 'true')));
  for (const v of ['', 'false', '1', 'TRUE', 'yes', ' true']) {
    eq(`UI-BRD-70 ${tag}: the opt-in variable at ${JSON.stringify(v)} leaves the job manual: only "true" opts in`, 'manual, never blocks', how(board, withVar(mr([P.input]), P.auto, v)));
  }
  eq(`UI-BRD-70 ${tag}: a merge request that changes no input holds no board job, opted in or not`, 'none none', [how(board, mr(['docs/notes.md'])), how(board, withVar(mr(['docs/notes.md']), P.auto, 'true'))].join(' '));
  eq(`UI-BRD-70 ${tag}: the opt-in rule and the manual rule carry the same input filter, so the filter of UI-BRD-20 and UI-BRD-21 decides in both`, JSON.stringify(board.rules[0].changes), JSON.stringify(board.rules[1].changes));
  check(`UI-BRD-70 ${tag}: the opt-in rule sets no \`when\` and no allow_failure, the manual rule sets both`, board.rules[0].when === undefined && board.rules[0].allow_failure === undefined && board.rules[1].when === 'manual' && board.rules[1].allow_failure === true);
  check(`UI-BRD-70 ${tag}: the fragment gives the opt-in variable no default of its own: unset is off`, board.variables[P.auto] === undefined);
  // UI-BRD-71: the default branch
  const onDefault = push('main', ['docs/notes.md']);
  eq(`UI-BRD-71 ${tag}: a push to the default branch, whatever it changes, holds the board as ${P.defaultBranch}`, P.defaultBranch, how(board, onDefault));
  eq(`UI-BRD-71 ${tag}: a push to the default branch that changes nothing holds it the same way`, P.defaultBranch, how(board, push('main', [])));
  eq(`UI-BRD-71 ${tag}: opted in, a push to the default branch holds it as an automatic job that blocks`, 'automatic, blocks', how(board, withVar(onDefault, P.auto, 'true')));
  eq(`UI-BRD-71 ${tag}: the opt-in variable at "false" changes nothing on the default branch`, P.defaultBranch, how(board, withVar(onDefault, P.auto, 'false')));
  // UI-BRD-72: the board job is in no release pipeline and no other branch; the release job is in exactly those
  const releasePipelines = [['the push of a release branch', push(RELEASE_BRANCH)], ['the push of a release tag', tagPush('v1.2.3')]];
  for (const [what, pl] of releasePipelines) {
    eq(`UI-BRD-72 ${tag}: ${what} holds the release job as an automatic job that blocks`, 'automatic, blocks', how(release, pl));
    eq(`UI-BRD-72 ${tag}: ${what} holds no board job of a merge request or of the default branch, opted in or not`, 'none none', [how(board, pl), how(board, withVar(pl, P.auto, 'true'))].join(' '));
  }
  const noRelease = [
    ['a merge request', mr([P.input])], ['a merge request of a release branch', withSource(mr([P.input]), RELEASE_BRANCH)], ['a push to the default branch', push('main', [P.input])], ['a push to another branch', push('task/5-x', [P.input])],
    ['a branch with a malformed version', push('chore/release-v1.2')], ['a branch of a prerelease version', push('chore/release-v1.2.3-rc1')], ['a branch with a prefix before the name', push('x/chore/release-v1.2.3')],
    ['a tag with a prerelease suffix', tagPush('v1.2.3-rc1')], ['a tag with two numbers', tagPush('v1.2')], ['a tag with no v', tagPush('1.2.3')], ['a scheduled pipeline', other('schedule')], ['a web pipeline', other('web')],
  ];
  for (const [what, pl] of noRelease) eq(`UI-BRD-72 UI-BRD-70 ${tag}: ${what} holds no release job`, 'none', how(release, pl));
  eq(`UI-BRD-72 ${tag}: other branches hold no board job either`, 'none none none', [how(board, push('task/5-x', [P.input])), how(board, push('chore/release-v1.2')), how(board, other('schedule'))].join(' '));
  const relJob = P.doc[P.release];
  const boardJob = P.doc[P.board];
  eq(`UI-BRD-72 ${tag}: the release job has exactly two rules, the branch and the tag of a release, with nothing but an \`if\`: no filter, no \`when\`, no allow_failure`, JSON.stringify([['if'], ['if']]), JSON.stringify(relJob.rules.map((r) => Object.keys(r))));
  eq(`UI-BRD-72 ${tag}: the rules are those of the release jobs of the screenshot job`, JSON.stringify([ { if: "$CI_PIPELINE_SOURCE == \"push\" && $CI_COMMIT_BRANCH =~ /^chore\\/release-v[0-9]+\\.[0-9]+\\.[0-9]+$/" }, { if: "$CI_PIPELINE_SOURCE == \"push\" && $CI_COMMIT_TAG =~ /^v[0-9]+\\.[0-9]+\\.[0-9]+$/" } ]), JSON.stringify(relJob.rules));
  check(`UI-BRD-72 ${tag}: it has no job-level allow_failure and no \`when\`: a failed build fails the job`, relJob.allow_failure === undefined && relJob.when === undefined);
  eq(`UI-BRD-72 ${tag}: it extends the defaults of the board job, then its own project hook`, JSON.stringify([P.board === 'ui-web-board' ? '.ui-web-board-defaults' : '.ui-react-native-board-defaults', P.releaseHook]), JSON.stringify(relJob.extends));
  eq(`UI-BRD-72 ${tag}: it runs in the verify stage, waits for the same image job as the board job, and its image and artifact are those of the board job`, JSON.stringify([boardJob.stage, [].concat(boardJob.needs), board.image, board.artifacts]), JSON.stringify([relJob.stage, [].concat(relJob.needs), release.image, release.artifacts]));
  check(`UI-BRD-72 ${tag}: it takes no artifact of a screenshot job: no needs on one, in the job or in a rule`, !/screenshots/.test(JSON.stringify([relJob.needs, relJob.dependencies, relJob.rules])));
  eq(`UI-BRD-72 ${tag}: the hook of the release job fills in like the hook of the board job: a variable it sets decides`, 'custom-image', ev.resolveJob(P.doc, P.release, { [P.releaseHook]: { variables: { [P.name === 'web' ? 'UI_WEB_IMAGE' : 'UI_RN_IMAGE']: 'custom-image' } } }).variables[P.name === 'web' ? 'UI_WEB_IMAGE' : 'UI_RN_IMAGE']);
  eq(`UI-BRD-72 UI-BRD-17 UI-BRD-18 ${tag}: the release job is a job of its own layer: it starts with the layer basename`, true, P.release.startsWith(P.name === 'web' ? 'ui-web-' : 'ui-react-native-'));
  // UI-BRD-74: the build time
  const lines = relJob.script.concat(boardJob.script);
  check(`UI-BRD-74 ${tag}: the scripts of the release job and of the board job end their board build with the creation time of the pipeline`, P.name === 'web'
    ? [relJob.script, boardJob.script].every((sc) => /ui-board\.cjs build [^\n]*--build-time "\$CI_PIPELINE_CREATED_AT"/.test(sc.filter((l) => !l.includes('ui-source-maps.cjs')).pop()))
    : /build --storybook storybook-static \$\{CI_PIPELINE_CREATED_AT:\+--build-time "\$CI_PIPELINE_CREATED_AT"\}/.test(read('stack', 'ui-react-native', 'tooling', 'ui-rn-board-job.sh')) && lines.every((l) => l === 'sh .claude/stack/ui-react-native/tooling/ui-rn-board-job.sh'));
}

// UI-BRD-70 and UI-BRD-71: the rules differ only in the way the job is in the pipeline, not in what it builds
{
  const rnBoard = RN['ui-react-native-board'];
  eq('UI-BRD-71 the two rules of the default branch of the React Native board differ only in the opt-in condition and the manual way', JSON.stringify([rnBoard.rules[2].variables, rnBoard.rules[3].variables]), JSON.stringify([{ UI_RN_CACHE_POLICY: 'pull-push' }, { UI_RN_CACHE_POLICY: 'pull-push' }]));
  eq('UI-BRD-76 the rules of ui-web-board are a merge request pipeline, filtered, with the opt-in and manual rules, and a push to the default branch with no filter: no release rule', JSON.stringify([true, true, false, false]), JSON.stringify(WEB['ui-web-board'].rules.map((r) => r.changes !== undefined).concat([/release/.test(JSON.stringify(WEB['ui-web-board'].rules))])));
  check('UI-BRD-76 UI-BRD-72 the release pipelines are the job ui-web-board-release alone: no rule of ui-web-board names a release branch or a tag', !/CI_COMMIT_TAG|release-v/.test(JSON.stringify(WEB['ui-web-board'].rules)));
}

// UI-BRD-72 UI-BRD-73: the web release job, its script run line by line on stand-ins, and the delta mode it needs
{
  const defaults = WEB['.ui-web-board-defaults'];
  const job = WEB['ui-web-board-release'];
  const BUILD_TIME = '2026-12-02T09:30:00Z';
  const dir = tmp('ui-board-release');
  put(dir, '.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', '#!/bin/sh\necho "job $UI_WEB_JOB_LABEL $1" >> "$STUB_LOG"\n');
  put(dir, '.claude/stack/ui/tooling/ui-board.cjs', "require('fs').appendFileSync(process.env.STUB_LOG, 'board ' + process.argv.slice(2).join(' ') + '\\n');\n");
  put(dir, '.claude/stack/ui/tooling/ui-source-maps.cjs', '');
  const log = path.join(dir, 'stub.log');
  const env = Object.assign({}, process.env, defaults.variables, { STUB_LOG: log, CI_PIPELINE_CREATED_AT: BUILD_TIME });
  const statuses = job.script.map((line) => cp.spawnSync('sh', ['-c', line], { cwd: dir, env, encoding: 'utf8' }).status);
  eq('UI-BRD-72 UI-BRD-30 UI-BRD-74 the web release job runs the preflight, the install, the Storybook build and then the board with the build time of the pipeline: no reuse of a build, no story cache', JSON.stringify([[0, 0, 0, 0, 0], ['job ui-web-board-release preflight', 'job ui-web-board-release install', 'job ui-web-board-release build', `board build --storybook storybook-static --build-time ${BUILD_TIME}`]]), JSON.stringify([statuses, fs.readFileSync(log, 'utf8').trim().split('\n')]));
  eq('UI-BRD-72 UI-WEB-49 UI-WEB-134 the first line of the web release job is the version preflight, as for the board job', 'UI_WEB_JOB_LABEL=ui-web-board-release sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh preflight', job.script[0]);
  // The preflight of the script itself: the release label prefixes its refusal, and the mode that runs it alone installs and builds nothing
  const pre = tmp('ui-board-release-preflight');
  fs.mkdirSync(path.join(pre, '.claude', 'stack', 'ui', 'tooling'), { recursive: true });
  fs.cpSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-playwright-preflight.sh'), path.join(pre, '.claude', 'stack', 'ui', 'tooling', 'ui-playwright-preflight.sh'));
  fs.cpSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-app-root.sh'), path.join(pre, '.claude', 'stack', 'ui', 'tooling', 'ui-app-root.sh'));
  fs.cpSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-run-ended.sh'), path.join(pre, '.claude', 'stack', 'ui', 'tooling', 'ui-run-ended.sh'));
  const bad = cp.spawnSync('sh', [path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'), 'preflight'], { cwd: pre, encoding: 'utf8', env: Object.assign({}, process.env, { UI_WEB_JOB_LABEL: 'ui-web-board-release', CI_JOB_IMAGE: 'x/playwright:v0.0.1', UI_WEB_IMAGE: '' }) });
  eq('UI-WEB-134 UI-WEB-49 the mode preflight of the job script runs the version check alone: a mismatch is exit 2 under the label of the release job, with nothing installed', JSON.stringify([2, true]), JSON.stringify([bad.status, /^ui-web-board-release: /.test(bad.stderr)]));
  const src = readText(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'));
  const caseOf = (m) => src.split(new RegExp('^  ' + m + '\\)', 'm'))[1].split(';;')[0];
  check('UI-WEB-134 the modes mr and full of the job script run the version preflight before the fetch, the select, the install and the Storybook build', ['mr', 'full'].every((m) => /^\s*preflight\s*$/m.test(caseOf(m).split('\n').slice(1, 3).join('\n'))));
  // UI-BRD-72: only the web release job begins with the version preflight; the React Native one runs no browser and calls none, in its job or in its script
  const rnScript = readText(path.join(REPO, 'stack', 'ui-react-native', 'tooling', 'ui-rn-board-job.sh')).split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  check('UI-BRD-72 the React Native release job and the script it runs call no version preflight: no `preflight` mode and no shared preflight script', !/preflight/.test(RN['ui-react-native-board-release'].script.join('\n')) && !/preflight/.test(rnScript));
  // UI-BRD-73: the delta mode needs git in the image and the build run in a git work tree, which deepens a shallow clone itself (UI-BRD-44)
  const dockerfiles = ['ui-web/images/agent-core-ui-web', 'ui-react-native/images/agent-core-ui-react-native'].map((d) => read('stack', ...d.split('/'), 'Dockerfile'));
  check('UI-BRD-73 the Dockerfile of each layer image names git among what the base image ships, which the build needs to read the release tags', dockerfiles.every((d) => /\bgit\b/.test(d)));
  const boardCjs = read('stack', 'ui', 'tooling', 'ui-board-delta.cjs');
  check('UI-BRD-73 UI-BRD-44 the board script fetches the tags and the history from origin itself when the clone is shallow, so the release jobs add no git step of their own', /--is-shallow-repository/.test(boardCjs) && /fetch['", ]+--tags['", ]+--unshallow['", ]+origin/.test(boardCjs) && !/git /.test(job.script.join('\n')) && !/git /.test(RN['ui-react-native-board-release'].script.join('\n')));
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
  const BT = '2026-12-02T09:30:00Z';
  const timedRoot = jobRoot();
  const timed = runJob(timedRoot, { CI_PIPELINE_CREATED_AT: BT });
  const timedIndex = fs.readFileSync(path.join(timedRoot, 'ui-board', 'index.html'), 'utf8');
  eq('UI-BRD-74 UI-BRD-45 the job body gives the board the creation time of the pipeline: every page shows it, and the clock is not read', JSON.stringify([0, true]), JSON.stringify([timed.status, timedIndex.includes(`Built ${BT}`)]));
  const page = fs.readFileSync(path.join(root, 'ui-board', 'entities', ...`${fx.ENT.button.dir}.html`.split('/')), 'utf8');
  const homePage = fs.readFileSync(path.join(root, 'ui-board', 'entities', ...`${fx.ENT.home.dir}.html`.split('/')), 'utf8');
  check('UI-BRD-18 UI-BRD-15 a screen in a layout is a frame onto its composed story, found in the build the job made, and the layout and screen samples have plain stories', (homePage.match(/storybook\/iframe\.html\?id=story-\d+&amp;viewMode=story/g) || []).length === 2 && !homePage.includes('no layout'));
  check('UI-BRD-18 a state of the board is a frame onto a story of that build', /<iframe data-src="[^"]*storybook\/iframe\.html\?id=story-\d+&amp;viewMode=story"/.test(page));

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

// ---- UI-RN-79, UI-WEB-697: the maps of the stored builds
{
  const root = jobRoot();
  put(root, 'maps-build.cjs', [
    `require(${JSON.stringify(FAKE_BUILD)});`,
    "const fs = require('fs');",
    "fs.writeFileSync('storybook-static/a.js', 'a();\\n//# sourceMappingURL=a.js.map\\n');",
    "fs.writeFileSync('storybook-static/a.js.map', '{\"version\":3,\"sources\":[],\"mappings\":\"\"}');",
  ].join('\n'));
  const stored = () => fs.existsSync(path.join(root, 'ui-board', 'storybook', 'a.js.map'));
  const env = { UI_RN_STORYBOOK_BUILD: 'node maps-build.cjs', CI_JOB_NAME: 'ui-react-native-board-release' };
  put(root, '.claude/ui-web.json', { storybookSourceMaps: false });
  const web = runJob(root, env);
  eq('UI-RN-79 the web file does nothing for the React Native board job: the map is stored', JSON.stringify([0, true, false]), JSON.stringify([web.status, stored(), web.stdout.includes('source maps')]));
  fs.rmSync(path.join(root, 'ui-board'), { recursive: true, force: true });
  put(root, '.claude/ui-react-native.json', { storybookSourceMaps: false });
  const off = runJob(root, env);
  eq('UI-RN-79 with the key false the React Native board job stores storybook/ without the map and prints the line under its job name', JSON.stringify([0, false, true]),
    JSON.stringify([off.status, stored(), off.stdout.includes('ui-react-native-board-release: source maps left out of the Storybook build: 1 files, 0.0 MB')]));
  const strip = (label) => `node .claude/stack/ui/tooling/ui-source-maps.cjs --config .claude/ui-web.json --label ${label} ui-board/storybook ui-board/storybook-before`;
  const yml = read('stack', 'ui-web', 'ci', 'ui-web-board.yml').split('\n').filter((l) => /^\s+- /.test(l)).map((l) => l.trim().slice(2));
  for (const label of ['ui-web-board', 'ui-web-board-release']) {
    const at = yml.indexOf(strip(label));
    check(`UI-WEB-697 the job ${label} strips both stored builds after its board build`, at > 0 && yml.slice(0, at).some((l) => /ui-board\.cjs build/.test(l)), yml.join('\n'));
  }
}

finish('the four board jobs have the shape, the rules (manual and never blocking on a merge request unless opted in, the default branch per platform, automatic release jobs on a release branch and tag only), the build time, the artifact and the input lists of the facts, ui-web-board is a job of the web layer with no file-existence rule, the filter (tsconfig included) and the consumer override behave as for the other heavy jobs, and the body of ui-react-native-board installs, writes the stories, builds Storybook and then the board');
