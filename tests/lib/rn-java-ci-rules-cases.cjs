// tests/lib/rn-java-ci-rules-cases.cjs — the cases of tests/rn-java-ci-rules.test.sh (facts CI-FP-1..6, UI-RNA-6,
// UI-RN-25, UI-RN-28, UI-RN-55, VEN-STK-6, VEN-STK-19, VEN-STK-20): which pipelines the six heavy per-commit jobs of stack/ui-react-native and
// stack/java are in. The same method as tests/lib/ui-web-ci-rules-cases.cjs (Task #1078): each fragment is parsed
// (tests/lib/mini-yaml.cjs), the job is resolved as GitLab merges it (the defaults job, the consumer's hook last), and
// tests/lib/ci-rules-eval.cjs evaluates its `rules:` against a SIMULATED pipeline (source, branch, tag, the files the
// merge request changes against its compare_to ref). The evaluator's semantics were measured on this project's own
// GitLab CE; its header says which. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const ev = require('./ci-rules-eval.cjs');

const STACKS = path.join(__dirname, '..', '..', 'stack');
const fragment = (file) => yaml.parseFragment(readText(path.join(STACKS, ...file.split('/'))));

// name -> {file: fragment path under stack/, hook: the consumer hook the job extends last, kind}
//   kind 'mr+push'  had a merge-request-only rule, gains the unfiltered default-branch push rule (a11y, screenshots)
//   kind 'always'   had no rules at all: runs wherever a pipeline is created, the filter only narrows the merge request
const JOBS = {
  'ui-react-native-a11y': { file: 'ui-react-native/ci/ui-rn-a11y.yml', hook: '.ui-react-native-a11y-project', kind: 'mr+push', own: 'ui-rn-a11y.yml', layer: 'ui-react-native' },
  'ui-react-native-screenshots': { file: 'ui-react-native/ci/ui-rn-screenshots.yml', hook: '.ui-react-native-screenshots-project', kind: 'mr+push', own: 'ui-rn-screenshots.yml', layer: 'ui-react-native' },
  'ui-react-native-lint': { file: 'ui-react-native/ci/ui-rn-lint.yml', hook: '.ui-react-native-lint-project', kind: 'always', own: 'ui-rn-lint.yml', layer: 'ui-react-native' },
  // The format job (UI-FMT-6) has the same shape as the jobs above and is held to it, but it is not one of the heavy jobs of UI-RN-55: the matrix below is their contract.
  'ui-react-native-format': { file: 'ui-react-native/ci/ui-rn-format.yml', hook: '.ui-react-native-format-project', kind: 'format', own: 'ui-rn-format.yml', layer: 'ui-react-native' },
  'ui-react-native-tokens': { file: 'ui-react-native/ci/ui-rn-tokens.yml', hook: '.ui-react-native-tokens-project', kind: 'always', own: 'ui-rn-tokens.yml', layer: 'ui-react-native' },
  'java-verify': { file: 'java/ci/java-verify.yml', hook: '.java-verify-project', kind: 'always', own: 'java-verify.yml', layer: 'java' },
  'java-agent-layers-check': { file: 'java/ci/agent-layers-sync.yml', hook: '.java-verify-project', kind: 'always', own: 'agent-layers-sync.yml', layer: 'java' },
};
const FORMAT = 'ui-react-native-format';
const NAMES = Object.keys(JOBS).filter((n) => n !== FORMAT);
const SHAPED = [...NAMES, FORMAT];
const RN = NAMES.filter((n) => JOBS[n].layer === 'ui-react-native');
const MR_AND_PUSH = NAMES.filter((n) => JOBS[n].kind === 'mr+push');
const ALWAYS_BEFORE = NAMES.filter((n) => JOBS[n].kind === 'always');

function jobOf(name, hook) {
  const doc = fragment(JOBS[name].file);
  return ev.resolveJob(doc, name, hook ? { [JOBS[name].hook]: hook } : {});
}

const BASE = { CI_DEFAULT_BRANCH: 'main' };
const mr = (changed) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main', CI_COMMIT_BRANCH: undefined }), changed });
const push = (branch, changed) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: branch }), changed: changed || [] });
const tagPush = (tag) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: tag }), changed: [] });
const other = (source) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: source, CI_COMMIT_BRANCH: 'main' }), changed: [] });

const included = (name, pipeline, hook) => ev.evaluate(jobOf(name, hook), pipeline).included;
const ref = (name) => (JOBS[name].layer === 'java' ? 'VEN-STK-19' : 'UI-RN-55');
const setOf = (pipeline, hooks = {}) => NAMES.filter((n) => included(n, pipeline, hooks[n])).sort().join(' ');
const ONLY = (...names) => names.slice().sort().join(' ');
const ALL = ONLY(...NAMES);

// ---- CI-FP-1, CI-FP-2, CI-FP-3, CI-FP-4: the shape of every filtered job ----------------------------------------------------
for (const name of SHAPED) {
  const { layer, own } = JOBS[name];
  const job = jobOf(name);
  const mrRule = job.rules[0];
  eq(`${ref(name)} CI-FP-1 ${name}: the first rule is the merge-request-event rule`, '$CI_PIPELINE_SOURCE == "merge_request_event"', mrRule.if);
  const paths = mrRule.changes.paths;
  eq(`${ref(name)} CI-FP-1 ${name}: the input list is compared with the default branch`, 'refs/heads/$CI_DEFAULT_BRANCH', mrRule.changes.compare_to);
  check(`${ref(name)} CI-FP-2 ${name}: the list names .gitlab-ci.yml`, paths.includes('.gitlab-ci.yml'), paths);
  const layerGlob = `.claude/stack/${layer}/**/*`;
  const layerOrAll = paths.includes(layerGlob) || paths.includes('.claude/stack/**/*');
  check(`${ref(name)} CI-FP-2 ${name}: the list names the layer directory, which holds the job's own fragment ${own}`, layerOrAll && ev.globMatches(paths.includes(layerGlob) ? layerGlob : '.claude/stack/**/*', `.claude/stack/${layer}/ci/${own}`), paths);
  check(`${ref(name)} CI-FP-2 ${name}: no path of the list excludes a folder: no negation`, paths.every((p) => !p.startsWith('!')), paths);
  check(`${ref(name)} CI-FP-2 ${name}: the list stays within the 50 patterns GitLab accepts`, paths.length <= 50, String(paths.length));
  const varRe = layer === 'java' ? /^\$JAVA_VERIFY_[A-Z]+_INPUT$/ : /^\$UI_RN_[A-Z]+_INPUT$/;
  check(`${ref(name)} CI-FP-4 ${name}: every variable in the list has its default in the defaults job, with the declared name`, paths.filter((p) => p.startsWith('$')).every((p) => varRe.test(p) && typeof job.variables[p.slice(1)] === 'string' && job.variables[p.slice(1)] !== ''), paths);
  const last = job.rules[job.rules.length - 1];
  check(`${ref(name)} CI-FP-3 ${name}: only the merge-request rule has an input filter`, job.rules.slice(1).every((r) => !('changes' in r)), JSON.stringify(job.rules.slice(1)));
  check(`${ref(name)} CI-FP-3 ${name}: the job is still blocking`, !('allow_failure' in job) && !('allow_failure' in last) && !('when' in job));
  eq(`${ref(name)} CI-FP-3 ${name} has the filtered merge request rule and one unfiltered rule (java jobs: plus the default-branch rule that sets the cache policy, VEN-STK-22)`, layer === 'java' ? 3 : 2, job.rules.length);
}
for (const name of ALWAYS_BEFORE) eq(`CI-FP-3 UI-RN-28 ${ref(name)} ${name}: the last rule is every other pipeline source, no filter`, '$CI_PIPELINE_SOURCE != "merge_request_event"', jobOf(name).rules[jobOf(name).rules.length - 1].if);
eq('VEN-STK-20 java-agent-layers-check has no overridable variable: no variable in its list', 0, jobOf('java-agent-layers-check').rules[0].changes.paths.filter((p) => p.startsWith('$')).length);
for (const name of MR_AND_PUSH) eq(`CI-FP-3 UI-RNA-6 UI-RN-25 ${ref(name)} ${name}: the second rule is the push to the default branch, nothing else`, '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', jobOf(name).rules[1].if);

// ---- CI-FP-1: a merge request that changes only documentation gets a pipeline without any of the six ----------------------------
const DOCS_ONLY = ['docs/requirements/REQ-LOGIN-1.md', 'docs/requirements/index.md', 'docs/facts.lock', 'docs/ui/react-native.md', 'README.md', 'CHANGELOG.md'];
eq('CI-FP-1 UI-RN-55 VEN-STK-19 a merge request that changes only docs/requirements/** is in none of the six', '', setOf(mr(['docs/requirements/REQ-LOGIN-1.md', 'docs/requirements/REQ-LOGIN-2.md'])));
eq('UI-RN-55 VEN-STK-19 CI-FP-1 a merge request that changes only documentation files is in none of the six', '', setOf(mr(DOCS_ONLY)));
for (const f of DOCS_ONLY) eq(`UI-RN-55 VEN-STK-19 CI-FP-1 a merge request that changes only ${f} is in none of the six`, '', setOf(mr([f])));
eq('UI-RN-55 VEN-STK-19 CI-FP-1 a merge request that changes no file at all is in none of the six', '', setOf(mr([])));
for (const n of NAMES) eq(`UI-RN-55 VEN-STK-19 CI-FP-1 ${n}: a documentation-only merge request excludes it`, false, included(n, mr(DOCS_ONLY)));

// ---- CI-FP-1, CI-FP-2: a merge request that changes an input, or the job's own machinery, is in the job ----------------------------
const RN_STORYBOOK = ONLY('ui-react-native-a11y', 'ui-react-native-screenshots');
const JAVA = ONLY('java-verify', 'java-agent-layers-check');
const RN_LAYER = ALL.split(' ').filter((n) => n.startsWith('ui-react-native')).join(' ');
// A change under .claude/stack/ is also an input of the agent-layer check (it compares every synced layer); a path under
// src/ is also one of java-verify's. A real consumer is one stack, the matrix lists both on purpose.
const RN_STACK = ONLY(...RN.concat(['java-agent-layers-check']));
const MATRIX = [
  // [file the merge request changes, the jobs it puts in the pipeline]
  ['.gitlab-ci.yml', ALL],
  // The layer's own machinery: the directory holds the fragments, the tooling and the config schema.
  ['.claude/stack/ui-react-native/ci/ui-rn-a11y.yml', RN_STACK],
  ['.claude/stack/ui-react-native/ci/ui-rn-tokens.yml', RN_STACK],
  ['.claude/stack/ui-react-native/tooling/ui-rn-lint.cjs', RN_STACK],
  ['.claude/stack/ui-react-native/README.md', RN_STACK],
  ['.claude/stack/ui/tooling/ui-linkage.cjs', RN_STACK],
  ['.claude/stack/java/ci/java-verify.yml', JAVA],
  ['.claude/stack/java/ci/agent-layers-sync.yml', JAVA],
  ['.claude/stack/java/tooling/agent-layers-sync.sh', JAVA],
  ['.claude/stack/java/README.md', JAVA],
  ['.claude/ui-react-native.json', RN_LAYER],
  ['.claude/ui-affected.json', RN_LAYER],
  ['.claude/ui-linkage.json', RN_LAYER],
  // The react-native layout.
  ['design/style/tokens.ts', RN_LAYER],
  ['design/style/button.styles.ts', RN_LAYER],
  ['design/tokens/color.json', ONLY('ui-react-native-tokens', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  // UI-RN-65: the screen and layout folders, and the design subfolder of every entity, are inputs; the directory of the old layout is not
  ['src/features/shop/screens/home/Home.tsx', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/app/layouts/main/Main.tsx', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/screens/Home.tsx', ONLY('ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/features/shop/screens/home/design/home.styles.ts', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/features/shop/blocks/promo/design/promo.styles.ios.ts', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/ui/base/controls/btn/design/btn.styles.ts', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/components/button/button.styles.ts', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/components/button/button.styles.ios.ts', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/components/button/button.tsx', ONLY('ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/components/button/button.stories.tsx', ONLY('ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['libs/ui/button.tsx', RN_STORYBOOK],
  ['assets/logo.png', RN_STORYBOOK],
  ['assets/fonts/Inter.ttf', RN_STORYBOOK],
  ['src/ui/base/controls/btn/design/baselines/default.png', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/ui/base/controls/btn/design/btn.json', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['src/ui/base/controls/btn/design/samples/default.sample.tsx', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y', 'java-verify')],
  ['.storybook/preview.tsx', RN_STORYBOOK],
  ['.rnstorybook/index.js', RN_STORYBOOK],
  ['apps/shop/.storybook/main.ts', RN_STORYBOOK],
  // Install and build config files: not of a source file kind, so only the explicit lines catch them.
  ['package.json', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  ['apps/shop/package.json', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  ['package-lock.json', RN_STORYBOOK],
  ['pnpm-lock.yaml', RN_STORYBOOK],
  ['pnpm-workspace.yaml', RN_STORYBOOK],
  ['yarn.lock', RN_STORYBOOK],
  ['.npmrc', RN_LAYER],
  ['.nvmrc', RN_LAYER],
  ['.node-version', RN_LAYER],
  ['.yarnrc', RN_STORYBOOK],
  ['.yarnrc.yml', RN_STORYBOOK],
  ['.browserslistrc', RN_STORYBOOK],
  ['.babelrc', RN_STORYBOOK],
  ['.babelrc.js', RN_STORYBOOK],
  ['babel.config.js', RN_STORYBOOK],
  ['metro.config.js', RN_STORYBOOK],
  ['.postcssrc', RN_STORYBOOK],
  ['postcss.config.cjs', RN_STORYBOOK],
  ['tsconfig.json', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  ['tsconfig.base.json', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  ['app.json', RN_STORYBOOK],
  ['app.config.ts', RN_STORYBOOK],
  ['.env', RN_STORYBOOK],
  ['.env.production', RN_STORYBOOK],
  ['apps/shop/.env.local', RN_STORYBOOK],
  ['eslint.config.mjs', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  ['eslint.config.js', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  ['eslint.config.cjs', ONLY('ui-react-native-lint', 'ui-react-native-screenshots', 'ui-react-native-a11y')],
  ['docs/mockups/login.html', RN_STORYBOOK],
  // The java layout.
  ['pom.xml', JAVA],
  ['module-a/pom.xml', JAVA],
  ['mvnw', JAVA],
  ['mvnw.cmd', JAVA],
  ['.mvn/wrapper/maven-wrapper.properties', JAVA],
  ['.mvn/maven.config', JAVA],
  ['.mvn/settings.xml', JAVA],
  ['settings.xml', JAVA],
  ['.m2/settings.xml', JAVA],
  ['src/main/java/com/example/App.java', ONLY('java-verify')],
  ['module-a/src/main/java/com/example/App.java', ONLY('java-verify')],
  ['module-a/src/test/java/com/example/AppIT.java', ONLY('java-verify')],
  ['src/main/resources/application.yaml', ONLY('java-verify')],
  ['src/test/resources/fixtures/data.csv', ONLY('java-verify')],
  ['module-a/src/main/kotlin/App.kt', ONLY('java-verify')],
  ['config/checkstyle.xml', ONLY('java-verify')],
  ['build.properties', ONLY('java-verify')],
  // The agent-layer sync reads the manifest and the layers it wrote.
  ['.claude/instructions.yml', ONLY('java-agent-layers-check')],
  ['.claude/stack/my-lib/index.md', ONLY('java-agent-layers-check')],
  ['.claude/stack/my-lib/coder.md', ONLY('java-agent-layers-check')],
];
for (const [file, expected] of MATRIX) eq(`UI-RN-55 VEN-STK-19 CI-FP-1 CI-FP-2 a merge request that changes ${file} is in: ${expected || 'none'}`, expected, setOf(mr([file])));
eq('UI-RN-55 VEN-STK-19 CI-FP-1 a merge request that changes a documentation file and one input is in the jobs of the input', ONLY('java-verify'), setOf(mr(['docs/requirements/REQ-1.md', 'src/main/java/A.java'])));

// ---- CI-FP-3, UI-RNA-6, UI-RN-25: the default-branch push runs every job with no filter ------------------------------------------
eq('UI-RN-55 VEN-STK-19 CI-FP-3 a push to the default branch that changes only docs is in all six', ALL, setOf(push('main', DOCS_ONLY)));
eq('UI-RN-55 VEN-STK-19 CI-FP-3 a push to the default branch with no changed file is in all six', ALL, setOf(push('main', [])));
for (const name of MR_AND_PUSH) {
  const r = ev.evaluate(jobOf(name), push('main', ['README.md']));
  check(`UI-RN-55 CI-FP-3 UI-RNA-6 UI-RN-25 ${name} is in the default-branch push pipeline by its second rule, a NEW case`, r.included && r.rule === 1, JSON.stringify(r));
}

// ---- CI-FP-3: every other pipeline is as before -------------------------------------------------------------------------------------
const RELEASE_BRANCH = push('chore/release-v2.33.0', ['docs/a.md']);
eq('UI-RN-55 VEN-STK-19 CI-FP-3 a push to a release branch: the four jobs that had no rules run, the merge-request pair do not', ONLY(...ALWAYS_BEFORE), setOf(RELEASE_BRANCH));
eq('UI-RN-55 VEN-STK-19 CI-FP-3 a release tag pipeline: the four jobs that had no rules run, the merge-request pair do not', ONLY(...ALWAYS_BEFORE), setOf(tagPush('v2.33.0')));
eq('UI-RN-55 VEN-STK-19 CI-FP-3 a push to a task branch with no merge request: as before, the merge-request pair stay out', ONLY(...ALWAYS_BEFORE), setOf(push('task/12-x', ['docs/a.md'])));
eq('UI-RN-55 VEN-STK-19 CI-FP-3 a scheduled pipeline: the four jobs that had no rules run', ONLY(...ALWAYS_BEFORE), setOf(other('schedule')));
eq('UI-RN-55 VEN-STK-19 CI-FP-3 a pipeline started from the web: the four jobs that had no rules run', ONLY(...ALWAYS_BEFORE), setOf(other('web')));

// ---- the release jobs never carry a filter and never change ---------------------------------------------------------------------------------
for (const [frag, rel] of [['ui-react-native/ci/ui-rn-a11y.yml', 'ui-react-native-a11y-release'], ['ui-react-native/ci/ui-rn-screenshots.yml', 'ui-react-native-screenshots-release']]) {
  const job = ev.resolveJob(fragment(frag), rel, {});
  check(`UI-RN-55 CI-FP-3 ${rel} has no input filter on any rule`, job.rules.every((r) => !('changes' in r)), JSON.stringify(job.rules));
  eq(`UI-RN-55 CI-FP-3 ${rel} is in the release-branch push pipeline`, true, ev.evaluate(job, RELEASE_BRANCH).included);
  eq(`UI-RN-55 CI-FP-3 ${rel} is in the release-tag pipeline`, true, ev.evaluate(job, tagPush('v2.33.0')).included);
  eq(`UI-RN-55 CI-FP-3 ${rel} is not in a merge request pipeline, whatever it changes`, false, ev.evaluate(job, mr(['design/style/button.styles.ts'])).included);
  eq(`UI-RN-55 CI-FP-3 ${rel} is not in the default-branch push pipeline`, false, ev.evaluate(job, push('main', ['design/style/button.styles.ts'])).included);
  eq(`UI-RN-55 CI-FP-3 ${rel} is not in a task-branch pipeline`, false, ev.evaluate(job, push('task/12-x', [])).included);
}

// ---- CI-FP-4: the consumer overrides the layout-dependent part in its hook ----------------------------------------------------------------
{
  const hooks = {
    'ui-react-native-tokens': { variables: { UI_RN_TOKENS_INPUT: '{brand/tokens,design/tokens}/**/*', UI_RN_STYLE_INPUT: 'assets/style/**/*' } },
    'ui-react-native-lint': { variables: { UI_RN_COMPONENTS_INPUT: 'app/**/*.styles*.ts' } },
    'ui-react-native-screenshots': { variables: { UI_RN_SOURCE_INPUT: 'app/**/*', UI_RN_DESIGN_INPUT: 'specs/**/design/**/*' } },
    'java-verify': { variables: { JAVA_VERIFY_SOURCE_INPUT: '{app,lib}/**/*' } },
  };
  eq('CI-FP-4 UI-RN-55 the style directory of the hook starts the tokens job, the default one no longer does', true, included('ui-react-native-tokens', mr(['assets/style/x.ts']), hooks['ui-react-native-tokens']) && !included('ui-react-native-tokens', mr(['design/style/x.ts']), hooks['ui-react-native-tokens']));
  eq('CI-FP-4 UI-RN-55 a brace list in the hook names two token directories', true, included('ui-react-native-tokens', mr(['brand/tokens/color.json']), hooks['ui-react-native-tokens']) && included('ui-react-native-tokens', mr(['design/tokens/color.json']), hooks['ui-react-native-tokens']));
  eq('CI-FP-4 UI-RN-55 the component style files of the hook start lint, the default ones no longer do', true, included('ui-react-native-lint', mr(['app/x/y.styles.ts']), hooks['ui-react-native-lint']) && !included('ui-react-native-lint', mr(['src/x/y.styles.ts']), hooks['ui-react-native-lint']));
  const screenHook = { variables: { UI_RN_SCREENS_INPUT: 'app/screens/**/*', UI_RN_DESIGN_INPUT: 'app/**/design/**/*' } };
  eq('CI-FP-4 UI-RN-60 UI-RN-65 the screen and design variables of the hook start lint for a moved screen directory and design subfolder, the default screen folders and design subfolders no longer do', true, included('ui-react-native-lint', mr(['app/screens/Home.tsx']), screenHook) && included('ui-react-native-lint', mr(['app/x/design/home.styles.ts']), screenHook) && !included('ui-react-native-lint', mr(['src/features/shop/screens/home/Home.tsx']), screenHook) && !included('ui-react-native-lint', mr(['src/ui/base/controls/btn/design/btn.json']), screenHook));
  eq('CI-FP-4 UI-RN-55 UI-RN-65 the source and design variables of the hook start the screenshot job', true, included('ui-react-native-screenshots', mr(['app/page/x.vue']), hooks['ui-react-native-screenshots']) && included('ui-react-native-screenshots', mr(['specs/btn/design/baselines/default.png']), hooks['ui-react-native-screenshots']) && !included('ui-react-native-screenshots', mr(['src/ui/base/controls/btn/design/baselines/default.png']), { variables: { UI_RN_SOURCE_INPUT: 'app/**/*.vue', UI_RN_DESIGN_INPUT: 'specs/**/design/**/*' } }));
  eq('CI-FP-4 VEN-STK-20 the source variable of the hook starts java-verify for a layout with no src directory', true, included('java-verify', mr(['app/data/seed.csv']), hooks['java-verify']) && included('java-verify', mr(['lib/x.txt']), hooks['java-verify']) && !included('java-verify', mr(['src/main/resources/x.txt']), hooks['java-verify']));
  eq('CI-FP-4 VEN-STK-6 VEN-STK-20 the java-verify hook reaches java-agent-layers-check too, and that job reads none of the source variable', false, included('java-agent-layers-check', mr(['app/data/seed.csv']), hooks['java-verify']));
  eq('CI-FP-4 UI-RN-55 VEN-STK-20 an override never removes the machinery: the fragment still starts the job', true, included('ui-react-native-tokens', mr(['.claude/stack/ui-react-native/ci/ui-rn-tokens.yml']), hooks['ui-react-native-tokens']) && included('java-verify', mr(['pom.xml']), hooks['java-verify']));
  eq('CI-FP-4 UI-RN-55 VEN-STK-20 a hook that sets a variable no job reads changes nothing', '', setOf(mr(['docs/requirements/REQ-1.md']), { 'ui-react-native-lint': { variables: { SOMETHING_ELSE: 'x' } }, 'java-verify': { variables: { SOMETHING_ELSE: 'x' } } }));
  // A `rules:` of the hook never replaces the job's own (a job's own key wins), so the filter is not removable that way.
  eq('CI-FP-4 VEN-STK-20 a `rules:` in the hook does not replace the job\'s own: a documentation-only merge request stays out', false, included('java-verify', mr(['README.md']), { rules: [{ if: '$CI_PIPELINE_SOURCE == "merge_request_event"' }] }));
  eq('CI-FP-3 CI-FP-4 UI-RN-55 VEN-STK-19 an override never narrows the default-branch push', ALL, setOf(push('main', ['README.md']), hooks));
}

// ---- CI-FP-4: the layers' documentation states every default and how to override it ------------------------------------------------------------
{
  const rnReadme = readText(path.join(STACKS, 'ui-react-native', 'README.md'));
  const javaReadme = readText(path.join(STACKS, 'java', 'README.md'));
  const defaults = {};
  for (const name of [...RN, FORMAT]) for (const [k, v] of Object.entries(jobOf(name).variables)) if (/^UI_RN_[A-Z]+_INPUT$/.test(k)) defaults[k] = v;
  eq('CI-FP-4 UI-RN-55 UI-RN-65 the react-native fragments define exactly the seven variables of the layout-dependent part: none names a baselines, palette or screen stylesheet directory', 'UI_RN_COMPONENTS_INPUT UI_RN_DESIGN_INPUT UI_RN_FORMAT_INPUT UI_RN_SCREENS_INPUT UI_RN_SOURCE_INPUT UI_RN_STYLE_INPUT UI_RN_TOKENS_INPUT', Object.keys(defaults).sort().join(' '));
  const { UI_RN_SOURCE_INPUT: sourceDefault, ...pathDefaults } = defaults;
  eq('UI-RN-65 the default of each input variable names the per-entity paths', JSON.stringify({ UI_RN_COMPONENTS_INPUT: 'src/**/*.styles*.ts', UI_RN_DESIGN_INPUT: 'src/**/design/**/*', UI_RN_FORMAT_INPUT: 'src/**/*', UI_RN_SCREENS_INPUT: 'src/{features/*/screens,app/layouts}/**/*', UI_RN_STYLE_INPUT: 'design/style/**/*', UI_RN_TOKENS_INPUT: 'design/tokens/**/*' }), JSON.stringify(Object.fromEntries(Object.entries(pathDefaults).sort(([a], [b]) => (a < b ? -1 : 1)))));
  check('UI-RN-65 UI_RN_SOURCE_INPUT is every file of the build kinds, from the repository root', /^\*\*\/\*\.\{[a-z,0-9]+\}$/.test(sourceDefault) && sourceDefault.includes('tsx') && sourceDefault.includes('png'), sourceDefault);
  // each job reads the variables UI-RN-65 lists for it
  const readBy = (name) => jobOf(name).rules[0].changes.paths.filter((p) => p.startsWith('$')).map((p) => p.slice(1)).sort().join(' ');
  eq('UI-RN-65 tokens reads the tokens and style variables', 'UI_RN_STYLE_INPUT UI_RN_TOKENS_INPUT', readBy('ui-react-native-tokens'));
  eq('UI-RN-65 lint reads the style, components, screens and design variables', 'UI_RN_COMPONENTS_INPUT UI_RN_DESIGN_INPUT UI_RN_SCREENS_INPUT UI_RN_STYLE_INPUT', readBy('ui-react-native-lint'));
  eq('UI-RN-65 screenshots reads the style, tokens, design and source variables', 'UI_RN_DESIGN_INPUT UI_RN_SOURCE_INPUT UI_RN_STYLE_INPUT UI_RN_TOKENS_INPUT', readBy('ui-react-native-screenshots'));
  eq('UI-RN-65 accessibility reads the style, tokens, design and source variables', 'UI_RN_DESIGN_INPUT UI_RN_SOURCE_INPUT UI_RN_STYLE_INPUT UI_RN_TOKENS_INPUT', readBy('ui-react-native-a11y'));
  eq('UI-RN-65 format reads the style and format variables', 'UI_RN_FORMAT_INPUT UI_RN_STYLE_INPUT', readBy(FORMAT));
  for (const [k, v] of Object.entries(defaults)) {
    if (k === 'UI_RN_SOURCE_INPUT') {
      const kinds = /\{([^}]+)\}/.exec(v)[1].split(',');
      check('CI-FP-4 UI-RN-55 the README row of UI_RN_SOURCE_INPUT lists every file kind of the default', kinds.every((kind) => new RegExp(`\\b${kind}\\b`).test(rnReadme.split('`UI_RN_SOURCE_INPUT` |')[1].split('\n')[0])), kinds.join(' '));
    } else {
      check(`CI-FP-4 UI-RN-55 the react-native README states the default of ${k}: ${v}`, rnReadme.includes(`| \`${k}\` | \`${v}\` |`), v);
    }
    check(`CI-FP-4 UI-RN-55 the react-native README names ${k}`, rnReadme.includes(k));
  }
  check('CI-FP-4 UI-RN-55 the react-native README says where to override: the project hook of the job', /`\.<job>-project` hook/.test(rnReadme) && rnReadme.includes('.ui-react-native-lint-project:\n    variables:'));
  check('CI-FP-4 CI-FP-7 UI-RN-55 the react-native README states the price of a wrong list', /the default-branch pipeline turns red right after the merge/.test(rnReadme));
  const fastPath = rnReadme.split('## The merge request fast path')[1].split('\n## ')[0];
  for (const name of [...RN, FORMAT]) check(`CI-FP-4 UI-RN-55 the react-native README names ${name} in the fast path section`, fastPath.includes(`\`${name}\``));
  const javaDefault = jobOf('java-verify').variables.JAVA_VERIFY_SOURCE_INPUT;
  check(`CI-FP-4 VEN-STK-20 the java README states the default of JAVA_VERIFY_SOURCE_INPUT: ${javaDefault}`, javaReadme.includes(`| \`JAVA_VERIFY_SOURCE_INPUT\` | \`${javaDefault}\` |`), javaDefault);
  check('CI-FP-4 VEN-STK-20 the java README says where to override: the project hook, and that a `rules:` of the hook does not replace the filter', javaReadme.includes('JAVA_VERIFY_SOURCE_INPUT:') && /does not replace/.test(javaReadme));
  check('CI-FP-4 CI-FP-7 VEN-STK-19 the java README states the price of a wrong list', /the default-branch pipeline turns red right after the merge/.test(javaReadme));
  const javaSection = javaReadme.split('## The merge request fast path')[1].split('\n## ')[0];
  for (const name of ['java-verify', 'java-agent-layers-check']) check(`CI-FP-4 VEN-STK-19 the java README names ${name} in the fast path section`, javaSection.includes(`\`${name}\``));
}

// ---- UI-FMT-6: the format job: a merge request holds it only when an input changed, every other pipeline runs it ------------------------------
{
  const inFmt = (pipeline, hook) => included(FORMAT, pipeline, hook);
  eq('UI-FMT-6 CI-FP-3 the last rule of the format job is every other pipeline source, no filter', '$CI_PIPELINE_SOURCE != "merge_request_event"', jobOf(FORMAT).rules[jobOf(FORMAT).rules.length - 1].if);
  const IN = [
    '.gitlab-ci.yml', '.claude/ui-react-native.json', '.claude/ui-affected.json', '.claude/ui-linkage.json',
    '.claude/stack/ui-react-native/ci/ui-rn-format.yml', '.claude/stack/ui-react-native/README.md', '.claude/stack/ui/tooling/prettier.config.cjs',
    '.claude/stack/angular/layer.json', '.claude/stack/angular/tooling/ui-angular-prettier.cjs',
    'prettier.config.cjs', 'prettier.config.mjs', '.prettierrc', '.prettierrc.json', '.prettierignore',
    'package.json', 'apps/shop/package.json', 'src/components/button/button.tsx', 'src/components/button/button.styles.ts',
    'src/App.tsx', 'design/style/tokens.ts', 'design/style/colors.styles.ts',
    'src/ui/base/controls/btn/design/btn.styles.ts', 'src/features/shop/screens/home/design/home.styles.ts', 'src/app/layouts/main/design/main.styles.ts',
  ];
  const OUT = [...DOCS_ONLY, 'design/tokens/color.json', 'design/screenshots/DS-BTN/default.png', '.npmrc', 'yarn.lock', 'tsconfig.json', 'eslint.config.cjs', 'libs/ui/button.tsx'];
  for (const f of IN) eq(`UI-FMT-6 CI-FP-1 CI-FP-2 a merge request that changes ${f} is in ui-react-native-format`, true, inFmt(mr([f])));
  for (const f of OUT) eq(`UI-FMT-6 CI-FP-1 a merge request that changes only ${f} is not in ui-react-native-format`, false, inFmt(mr([f])));
  eq('UI-FMT-6 CI-FP-1 a merge request that changes no file is not in ui-react-native-format', false, inFmt(mr([])));
  eq('UI-FMT-6 CI-FP-3 a push to the default branch that changes only docs runs ui-react-native-format', true, inFmt(push('main', DOCS_ONLY)));
  eq('UI-FMT-6 CI-FP-3 a push to a release branch runs ui-react-native-format', true, inFmt(RELEASE_BRANCH));
  eq('UI-FMT-6 CI-FP-3 a release tag pipeline runs ui-react-native-format', true, inFmt(tagPush('v2.33.0')));
  eq('UI-FMT-6 CI-FP-3 a push to a task branch with no merge request runs ui-react-native-format', true, inFmt(push('task/12-x', ['docs/a.md'])));
  eq('UI-FMT-6 CI-FP-3 a scheduled pipeline runs ui-react-native-format', true, inFmt(other('schedule')));
  // CI-FP-4: the source glob and the style glob are the layout-dependent part, set in the hook of the job.
  const hook = { variables: { UI_RN_FORMAT_INPUT: '{app,lib}/**/*', UI_RN_STYLE_INPUT: 'assets/style/**/*' } };
  eq('UI-FMT-6 CI-FP-4 the source glob of the hook starts the job, the default source directory no longer does', true, inFmt(mr(['lib/a.ts']), hook) && !inFmt(mr(['src/a.ts']), hook));
  eq('UI-FMT-6 CI-FP-4 the style glob of the hook starts the job, the default style directory no longer does', true, inFmt(mr(['assets/style/a.ts']), hook) && !inFmt(mr(['design/style/a.ts']), hook));
  eq('UI-FMT-6 CI-FP-4 an override never removes the machinery: the fragment still starts the job', true, inFmt(mr(['.claude/stack/ui-react-native/ci/ui-rn-format.yml']), hook));
}

// ---- the jobs that stay unconditional: the release-only jobs, qodana, dependency-check, angular-structure ----------------------------
// Read as text (these fragments use more YAML than the small reader parses): no input filter outside a comment.
{
  for (const file of ['java/ci/qodana.yml', 'java/ci/dependency-check.yml', 'angular/ci/angular-structure.yml']) {
    const text = readText(path.join(STACKS, ...file.split('/')));
    const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    check(`CI-FP-3 stack/${file} carries no changes: input filter, so it stays as it was`, !/^\s*changes:/m.test(code));
  }
}

// ---- CI-FP-6: a filtered job is never a barrier job: this layer declares none -------------------------------------------------------------
{
  const text = ['ui-react-native/ci/ui-rn-a11y.yml', 'ui-react-native/ci/ui-rn-screenshots.yml', 'ui-react-native/ci/ui-rn-lint.yml', 'ui-react-native/ci/ui-rn-tokens.yml', 'java/ci/java-verify.yml', 'java/ci/agent-layers-sync.yml']
    .map((f) => readText(path.join(STACKS, ...f.split('/')))).join('\n');
  check('CI-FP-6 UI-RN-55 VEN-STK-19 no fragment of the six declares a barrier job', !/barrier/i.test(text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')));
}

finish('every heavy react-native and java job is in a merge request pipeline only when the merge request changes one of its inputs, in the default-branch push pipeline unconditionally, and as before elsewhere; the consumer override and the unconditional jobs hold');
