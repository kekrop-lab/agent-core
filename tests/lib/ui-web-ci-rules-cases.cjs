// tests/lib/ui-web-ci-rules-cases.cjs — the cases of tests/ui-web-ci-rules.test.sh (facts CI-FP-1..5, UI-WEB-67,
// UI-WEB-23, UI-WEB-33, UI-WEB-59, UI-WA-3): which pipelines the five heavy jobs of stack/ui-web are in.
//
// Method (there is no GitLab to ask in a test, and the project's own pipeline does not include these fragments):
// each fragment is parsed (tests/lib/mini-yaml.cjs), the job is resolved as GitLab merges it (the defaults job, the
// consumer's hook last), and tests/lib/ci-rules-eval.cjs evaluates its `rules:` against a SIMULATED pipeline: the
// pipeline source, branch, tag and the list of files the merge request changes against its compare_to ref. The
// evaluator's semantics (variable expansion in `changes:paths`, the glob rules) were measured on this project's own
// GitLab CE with a throwaway probe pipeline; the header of the evaluator says which. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const ev = require('./ci-rules-eval.cjs');

const LAYER = path.join(__dirname, '..', '..', 'stack', 'ui-web');
const fragment = (name) => yaml.parseFragment(readText(path.join(LAYER, 'ci', `${name}.yml`)));

const FRAGMENTS = {
  'ui-web-tokens': 'ui-web-tokens',
  'ui-web-stylelint': 'ui-web-stylelint',
  'ui-web-icons': 'ui-web-icons',
  'ui-web-screenshots': 'ui-web-screenshots',
  'ui-web-a11y': 'ui-web-a11y',
  'ui-web-format': 'ui-web-format',
};
// The five heavy jobs (UI-WEB-67) are FILTERED; the format job (UI-FMT-6) has the same shape and is held to it (SHAPED), but is
// kept out of the five-job matrix below, which is the contract of UI-WEB-67, and has its own cases after it.
const FORMAT = 'ui-web-format';
const FILTERED = Object.keys(FRAGMENTS).filter((n) => n !== FORMAT);
const SHAPED = [...FILTERED, FORMAT];
// The two that had a merge-request-only rule before and gain a default-branch push rule.
const MR_AND_PUSH = ['ui-web-screenshots', 'ui-web-a11y'];
// The three that had no rules at all: they run wherever a pipeline is created, as before.
const ALWAYS_BEFORE = ['ui-web-tokens', 'ui-web-stylelint', 'ui-web-icons'];

function jobOf(name, hook) {
  const doc = fragment(FRAGMENTS[name]);
  const hooks = hook ? { [`.${name}-project`]: hook } : {};
  return ev.resolveJob(doc, name, hooks);
}

const BASE = { CI_DEFAULT_BRANCH: 'main' };
const mr = (changed) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main', CI_COMMIT_BRANCH: undefined }), changed });
const push = (branch, changed) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: branch }), changed: changed || [] });
const tagPush = (tag) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: tag }), changed: [] });
const other = (source) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: source, CI_COMMIT_BRANCH: 'main' }), changed: [] });

const included = (name, pipeline, hook) => ev.evaluate(jobOf(name, hook), pipeline).included;
const setOf = (pipeline, hooks = {}) => FILTERED.filter((n) => included(n, pipeline, hooks[n])).sort().join(' ');

// ---- the evaluator itself: the glob cases the probe on the GitLab CE measured ------------------------------------
{
  const g = (glob, file) => ev.globMatches(glob, file);
  check('evaluator `*.txt` is the repository root only', g('*.txt', 'probe-root.txt') && !g('*.txt', 'docs/ci/probe.txt'));
  check('evaluator `**/*.txt` matches at any depth, the root included', g('**/*.txt', 'docs/ci/probe.txt') && g('**/*.txt', 'probe-root.txt'));
  check('evaluator `**/name` matches the file at any depth, the root included', g('**/probe.txt', 'docs/ci/probe.txt') && g('**/probe-root.txt', 'probe-root.txt'));
  check('evaluator `docs/**` without a following slash is one segment: no file in a subdirectory', !g('docs/**', 'docs/ci/probe.txt') && g('docs/**', 'docs/a.md'));
  check('evaluator `docs/*.txt` does not cross a slash', !g('docs/*.txt', 'docs/ci/probe.txt'));
  check('evaluator braces alternate, in the directory and in the extension', g('{zzz,docs/ci}/*.txt', 'docs/ci/probe.txt') && g('docs/**/*.{md,txt}', 'docs/ci/probe.txt') && g('**/*.{ts,txt}', 'probe-root.txt'));
  check('evaluator a dot directory is matched by `**`', g('.claude/**/*', '.claude/probe-dot.txt') && g('**/.storybook/**/*', '.storybook/preview.ts'));
  check('evaluator a bare directory name matches no file, and the match is case sensitive', !g('docs', 'docs/ci/probe.txt') && !g('PROBE-ROOT.TXT', 'probe-root.txt'));
  eq('evaluator expands $VAR and ${VAR}, and an undefined variable to nothing', 'a/x/b//', ev.expandVars('a/$X/b/${Y}/$NOPE', { X: 'x', Y: '' }));
  check('evaluator if: == != =~ && || ( )', ev.evalIf('$A == "1" && ($B =~ /^v[0-9]+$/ || $C)', { A: '1', B: 'v2' }) && !ev.evalIf('$A != "1"', { A: '1' }) && ev.evalIf('$A == $B', { A: 'x', B: 'x' }) && !ev.evalIf('$UNSET', {}));
}

// ---- CI-FP-1, CI-FP-2, CI-FP-3, UI-WEB-67: the shape of every filtered job -----------------------------------------------
const MACHINERY = ['.gitlab-ci.yml', '.claude/ui-web.json', '.claude/ui-affected.json', '.claude/ui-linkage.json'];
for (const name of SHAPED) {
  const job = jobOf(name);
  const mrRule = job.rules[0];
  eq(`CI-FP-1 UI-WEB-67 ${name}: the first rule is the merge-request-event rule`, '$CI_PIPELINE_SOURCE == "merge_request_event"', mrRule.if);
  const paths = mrRule.changes.paths;
  eq(`CI-FP-1 ${name}: the input list is compared with the default branch`, 'refs/heads/$CI_DEFAULT_BRANCH', mrRule.changes.compare_to);
  // UI-FMT-6: the format job reads the layer.json of every vendored layer (UI-LAY-13), so one path covers them all
  const layerPaths = name === FORMAT ? ['.claude/stack/**/*'] : ['.claude/stack/ui-web/**/*', '.claude/stack/ui/**/*'];
  const machinery = [...MACHINERY, ...layerPaths];
  for (const m of machinery) check(`CI-FP-2 ${name}: the machinery path ${m} is in the input list`, paths.includes(m), paths);
  check(`CI-FP-2 ${name}: the list names the layer directory, which holds the job's own fragment`, paths.includes(layerPaths[0]) && ev.globMatches(layerPaths[0], `.claude/stack/ui-web/ci/${name}.yml`));
  check(`CI-FP-2 ${name}: no path of the list excludes a folder: no negation, and no docs folder is dropped by name`, paths.every((p) => !p.startsWith('!')), paths);
  check(`CI-FP-2 ${name}: the list stays within the 50 patterns GitLab accepts`, paths.length <= 50, String(paths.length));
  check(`CI-FP-4 ${name}: every variable in the list has its default in the defaults job, with the declared name`, paths.filter((p) => p.startsWith('$')).every((p) => /^\$UI_WEB_[A-Z]+_INPUT$/.test(p) && typeof job.variables[p.slice(1)] === 'string' && job.variables[p.slice(1)] !== ''), paths);
  check(`CI-FP-4 ${name}: the machinery paths are literal, never a variable`, machinery.every((m) => !m.startsWith('$')));
  const last = job.rules[job.rules.length - 1];
  check(`CI-FP-3 ${name}: only the merge-request rule has an input filter`, job.rules.slice(1).every((r) => !('changes' in r)), JSON.stringify(job.rules.slice(1)));
  check(`CI-FP-3 ${name}: the job is still blocking`, !('allow_failure' in job) && !('allow_failure' in last) && !('when' in job));
}
eq('CI-FP-3 UI-WEB-67 the three jobs that had no rules have exactly one more: every other pipeline source, no filter', '$CI_PIPELINE_SOURCE != "merge_request_event"', jobOf('ui-web-tokens').rules[1].if);
for (const name of ALWAYS_BEFORE) eq(`CI-FP-3 ${name} has two rules: the filtered merge request and everything else`, 2, jobOf(name).rules.length);
for (const name of MR_AND_PUSH) {
  eq(`CI-FP-3 UI-WEB-67 ${name} has two rules: the filtered merge request and the default-branch push`, 2, jobOf(name).rules.length);
  eq(`CI-FP-3 UI-WEB-67 ${name} second rule is the push to the default branch, nothing else`, '$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', jobOf(name).rules[1].if);
}

// ---- CI-FP-1: a merge request that changes only documentation gets a pipeline without any of the five --------------
const DOCS_ONLY = ['docs/requirements/REQ-LOGIN-1.md', 'docs/requirements/index.md', 'docs/facts.lock', 'docs/ui/web.md', 'README.md', 'CHANGELOG.md'];
eq('CI-FP-1 UI-WEB-67 a merge request that changes only docs/requirements/** is in none of the five', '', setOf(mr(['docs/requirements/REQ-LOGIN-1.md', 'docs/requirements/REQ-LOGIN-2.md'])));
eq('CI-FP-1 UI-WEB-67 a merge request that changes only documentation files is in none of the five', '', setOf(mr(DOCS_ONLY)));
for (const f of DOCS_ONLY) eq(`CI-FP-1 a merge request that changes only ${f} is in none of the five`, '', setOf(mr([f])));
eq('CI-FP-1 a merge request that changes no file at all is in none of the five', '', setOf(mr([])));

// ---- CI-FP-1, CI-FP-2: a merge request that changes an input, or the job's own machinery, is in the job --------------------
const ALL = FILTERED.slice().sort().join(' ');
const ONLY = (...names) => names.slice().sort().join(' ');
const ENGINE = ONLY('ui-web-screenshots', 'ui-web-a11y');
const MATRIX = [
  // [file the merge request changes, the jobs it puts in the pipeline]
  ['.gitlab-ci.yml', ALL],
  ['.claude/ui-web.json', ALL],
  ['.claude/ui-affected.json', ALL],
  ['.claude/ui-linkage.json', ALL],
  ['.claude/stack/ui-web/tooling/ui-web-icons.cjs', ALL],
  ['.claude/stack/ui-web/README.md', ALL],
  ['.claude/stack/ui/tooling/ui-linkage.cjs', ALL],
  ['.claude/stack/ui-web/ci/ui-web-tokens.yml', ALL],
  ['.claude/stack/ui-web/ci/ui-web-a11y.yml', ALL],
  ['design/style/button.css', ALL],
  ['design/style/icons/close.svg', ALL],
  ['design/style/tokens.css', ALL],
  ['design/tokens/color.json', ONLY('ui-web-tokens', 'ui-web-screenshots', 'ui-web-a11y')],
  ['src/app/components/button/button.component.css', ONLY('ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['libs/ui/button.css', ENGINE],
  ['src/app/components/button/button.component.ts', ENGINE],
  ['src/app/shared/format.ts', ENGINE],
  ['src/app/shared/format.html', ENGINE],
  ['libs/ui/button/button.stories.ts', ONLY('ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  // UI-WEB-79, UI-WEB-120: a passport, a sample, a stylesheet or a baseline of an entity starts the icons, the stylelint, the screenshot and the accessibility jobs.
  ['src/ui/base/controls/btn/design/baselines/default.png', ONLY('ui-web-icons', 'ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['src/ui/base/controls/btn/design/btn.json', ONLY('ui-web-icons', 'ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['src/ui/base/controls/btn/design/samples/default.html', ONLY('ui-web-icons', 'ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['src/features/home/screens/main/design/main.css', ONLY('ui-web-icons', 'ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['.storybook/preview.ts', ENGINE],
  ['apps/shop/.storybook/main.ts', ENGINE],
  ['package.json', ONLY('ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['apps/shop/package.json', ENGINE],
  ['package-lock.json', ENGINE],
  ['pnpm-lock.yaml', ENGINE],
  ['pnpm-workspace.yaml', ENGINE],
  ['yarn.lock', ENGINE],
  ['.claude/stack/angular/tooling/angular-storybook-build.sh', ENGINE],
  // UI-WEB-576: a file of a platform layer no fragment names.
  ['.claude/stack/zz-platform/tooling/storybook-build.sh', ENGINE],
  // A stylelint config of a kind the Storybook build may read (.cjs, .json) is also on the wide side.
  ['stylelint.config.cjs', ONLY('ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['.stylelintrc.json', ONLY('ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['.stylelintrc', ONLY('ui-web-stylelint')],
  ['.stylelintignore', ONLY('ui-web-stylelint')],
  // Files that steer the install and the build: not of a source file kind, so only the explicit machinery lines catch them.
  ['.npmrc', ONLY('ui-web-tokens', 'ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y')],
  ['apps/shop/.npmrc', ENGINE],
  ['.yarnrc', ENGINE],
  ['.yarnrc.yml', ENGINE],
  ['.browserslistrc', ENGINE],
  ['apps/shop/.browserslistrc', ENGINE],
  ['.babelrc', ENGINE],
  ['.babelrc.js', ENGINE],
  ['.postcssrc', ENGINE],
  ['.postcssrc.json', ENGINE],
  ['.nvmrc', ENGINE],
  ['.node-version', ENGINE],
  ['.env', ENGINE],
  ['.env.production', ENGINE],
  ['apps/shop/.env.local', ENGINE],
  ['docs/mockups/login.html', ENGINE],
  ['docs/ui/mockups/login.png', ENGINE],
];
// UI-WEB-79, UI-WEB-107, UI-WEB-120: the class-ownership check runs in the stylelint job, so a changed passport, sample or stylesheet of an entity must put
// that job in, and the `design/` subfolder of one entity starts the screenshot, the accessibility, the icons and the stylelint jobs (UI-WEB-120).
const ENTITY = 'src/ui/base/controls/btn/design';
const ENTITY_JOBS = ONLY('ui-web-icons', 'ui-web-stylelint', 'ui-web-screenshots', 'ui-web-a11y');
for (const f of [`${ENTITY}/samples/default.html`, `${ENTITY}/btn.json`, 'design/style/elements/btn.css', 'src/app/btn/btn.component.css']) eq(`UI-WEB-79 a merge request that changes ${f} is in ui-web-stylelint`, true, included('ui-web-stylelint', mr([f])));
// UI-WEB-107, UI-WEB-118: a merge request that changes only the design/ subfolder of one entity gets the stylelint job, also when the style layer moved.
for (const f of [`${ENTITY}/btn.css`, `${ENTITY}/btn.json`, `${ENTITY}/samples/hover.html`, `${ENTITY}/baselines/default.png`, 'src/features/home/screens/main/design/main.css', 'src/ui/blocks/forms/field/design/field.json', 'src/app/layouts/shell/design/shell.css']) {
  eq(`UI-WEB-107 UI-WEB-120 a merge request that changes ${f} is in the icons, stylelint, screenshot and accessibility jobs`, ENTITY_JOBS, setOf(mr([f])));
}
// UI-WEB-107, UI-WEB-553: the tag rule of the class-ownership check reads the stylesheets of screens and layouts, also in a subfolder of their design/ folder, so a
// merge request that changes only one of them starts the job through the entities input alone (the style layer and the components input do not match these paths).
for (const f of ['src/features/home/screens/main/design/main.css', 'src/features/home/screens/main/design/parts/extra.css', 'src/app/layouts/shell/design/shell.css', 'src/app/layouts/shell/design/parts/extra.css']) {
  eq(`UI-WEB-107 UI-WEB-553 a merge request that changes ${f} is in ui-web-stylelint`, true, included('ui-web-stylelint', mr([f])));
  eq(`UI-WEB-107 UI-WEB-553 the entities input starts the job for ${f} whatever the style layer and the components input are`, true,
    included('ui-web-stylelint', mr([f]), { variables: { UI_WEB_STYLE_INPUT: 'assets/css/**/*', UI_WEB_COMPONENTS_INPUT: 'web/**/*.scss' } }));
}
eq('UI-WEB-107 the entities of the default input still start the job once the hook moves the style layer', true, included('ui-web-stylelint', mr([`${ENTITY}/btn.json`]), { variables: { UI_WEB_STYLE_INPUT: 'assets/css/**/*' } }));
eq('UI-WEB-118 the entities input of the hook starts the job for a project whose source folder is not src', true, included('ui-web-stylelint', mr(['web/ui/base/controls/btn/design/btn.json']), { variables: { UI_WEB_ENTITIES_INPUT: 'web/**/design/**/*' } }));
eq('UI-WEB-118 the default entities input no longer starts the job once the hook moves it away', false, included('ui-web-stylelint', mr([`${ENTITY}/btn.json`]), { variables: { UI_WEB_ENTITIES_INPUT: 'web/**/design/**/*' } }));
// UI-WEB-107, UI-WEB-626: a merge request that changes one stories file, of any script extension and also at the repository root, starts the stylelint job,
// whose class-ownership check reads the stories files; a change of other code alone does not start it.
for (const ext of ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts']) {
  eq(`UI-WEB-107 UI-WEB-626 a merge request that changes only libs/x.stories.${ext} is in ui-web-stylelint`, true, included('ui-web-stylelint', mr([`libs/x.stories.${ext}`])));
}
eq('UI-WEB-107 UI-WEB-626 a stories file at the repository root starts the job', true, included('ui-web-stylelint', mr(['x.stories.ts'])));
eq('UI-WEB-107 UI-WEB-626 a change of other code alone does not start the job', false, included('ui-web-stylelint', mr(['libs/ui/button/button.ts', 'libs/ui/button/stories.ts'])));
// UI-WEB-118: no fragment reads the variables of the old layout, so a hook that sets one changes nothing.
for (const old of ['UI_WEB_PALETTE_INPUT', 'UI_WEB_SAMPLES_INPUT', 'UI_WEB_SCREENS_INPUT', 'UI_WEB_BASELINES_INPUT']) {
  for (const name of FILTERED) {
    eq(`UI-WEB-118 a hook that sets ${old} does not start ${name} for the path it names`, false, included(name, mr(['specs/old-layout/notes.md']), { variables: { [old]: 'specs/**/*' } }));
  }
}
for (const [file, expected] of MATRIX) eq(`CI-FP-1 CI-FP-2 UI-WEB-67 a merge request that changes ${file} is in: ${expected || 'none'}`, expected, setOf(mr([file])));
eq('CI-FP-1 a merge request that changes a documentation file and one input is in the jobs of the input', ONLY('ui-web-tokens', 'ui-web-screenshots', 'ui-web-a11y'), setOf(mr(['docs/requirements/REQ-1.md', 'design/tokens/color.json'])));

// ---- CI-FP-3, UI-WEB-67: the default-branch push runs every job with no filter -------------------------------------------
eq('CI-FP-3 UI-WEB-67 a push to the default branch that changes only docs is in all five', ALL, setOf(push('main', DOCS_ONLY)));
eq('CI-FP-3 UI-WEB-67 a push to the default branch with no changed file is in all five', ALL, setOf(push('main', [])));
for (const name of MR_AND_PUSH) {
  const r = ev.evaluate(jobOf(name), push('main', ['README.md']));
  check(`CI-FP-3 UI-WEB-67 ${name} is in the default-branch push pipeline by its second rule, a NEW case`, r.included && r.rule === 1, JSON.stringify(r));
}

// ---- CI-FP-3: every other pipeline is as before -------------------------------------------------------------------------------
const RELEASE_BRANCH = push('chore/release-v2.33.0', ['docs/a.md']);
eq('CI-FP-3 a push to a release branch: the three jobs that had no rules run, the merge-request pair do not', ONLY(...ALWAYS_BEFORE), setOf(RELEASE_BRANCH));
eq('CI-FP-3 a release tag pipeline: the three jobs that had no rules run, the merge-request pair do not', ONLY(...ALWAYS_BEFORE), setOf(tagPush('v2.33.0')));
eq('CI-FP-3 a push to a task branch with no merge request: as before, the merge-request pair stay out', ONLY(...ALWAYS_BEFORE), setOf(push('task/12-x', ['docs/a.md'])));
eq('CI-FP-3 a scheduled pipeline: the three jobs that had no rules run', ONLY(...ALWAYS_BEFORE), setOf(other('schedule')));
eq('CI-FP-3 a pipeline started from the web: the three jobs that had no rules run', ONLY(...ALWAYS_BEFORE), setOf(other('web')));

// ---- the release jobs never carry a filter and never change ----------------------------------------------------------------------
for (const [frag, rel] of [['ui-web-a11y', 'ui-web-a11y-release'], ['ui-web-screenshots', 'ui-web-screenshots-release']]) {
  const doc = fragment(frag);
  const job = ev.resolveJob(doc, rel, {});
  check(`CI-FP-3 UI-WEB-67 ${rel} has no input filter on any rule`, job.rules.every((r) => !('changes' in r)), JSON.stringify(job.rules));
  eq(`CI-FP-3 ${rel} is in the release-branch push pipeline`, true, ev.evaluate(job, RELEASE_BRANCH).included);
  eq(`CI-FP-3 ${rel} is in the release-tag pipeline`, true, ev.evaluate(job, tagPush('v2.33.0')).included);
  eq(`CI-FP-3 ${rel} is not in a merge request pipeline, whatever it changes`, false, ev.evaluate(job, mr(['design/style/button.css'])).included);
  eq(`CI-FP-3 ${rel} is not in the default-branch push pipeline`, false, ev.evaluate(job, push('main', ['design/style/button.css'])).included);
  eq(`CI-FP-3 ${rel} is not in a task-branch pipeline`, false, ev.evaluate(job, push('task/12-x', [])).included);
}

// ---- CI-FP-4: the consumer overrides the layout-dependent part in its hook ---------------------------------------------
{
  const hooks = {
    'ui-web-icons': { variables: { UI_WEB_STYLE_INPUT: 'assets/css/**/*' } },
    'ui-web-tokens': { variables: { UI_WEB_TOKENS_INPUT: '{brand/tokens,design/tokens}/**/*', UI_WEB_STYLE_INPUT: 'assets/css/**/*' } },
    'ui-web-stylelint': { variables: { UI_WEB_COMPONENTS_INPUT: 'web/**/*.scss' } },
    'ui-web-screenshots': { variables: { UI_WEB_SOURCE_INPUT: 'web/**/*', UI_WEB_ENTITIES_INPUT: 'web/**/design/**/*' } },
  };
  eq('CI-FP-4 the default style directory no longer starts icons once the hook moves it', false, included('ui-web-icons', mr(['design/style/a.css']), hooks['ui-web-icons']));
  eq('CI-FP-4 the style directory of the hook starts icons', true, included('ui-web-icons', mr(['assets/css/a.css']), hooks['ui-web-icons']));
  eq('CI-FP-4 a brace list in the hook names two token directories', true, included('ui-web-tokens', mr(['brand/tokens/color.json']), hooks['ui-web-tokens']) && included('ui-web-tokens', mr(['design/tokens/color.json']), hooks['ui-web-tokens']));
  eq('CI-FP-4 the component stylesheets of the hook start stylelint, the default ones no longer do', true, included('ui-web-stylelint', mr(['web/x/y.scss']), hooks['ui-web-stylelint']) && !included('ui-web-stylelint', mr(['src/components/y.css']), hooks['ui-web-stylelint']));
  eq('CI-FP-4 UI-WEB-118 the source and entities variables of the hook start the screenshot job', true, included('ui-web-screenshots', mr(['web/page/x.vue']), hooks['ui-web-screenshots']) && included('ui-web-screenshots', mr(['web/ui/base/controls/btn/design/btn.png']), hooks['ui-web-screenshots']) && !included('ui-web-screenshots', mr(['src/ui/base/controls/btn/design/baselines/default.png']), { variables: { UI_WEB_SOURCE_INPUT: 'web/**/*.vue', UI_WEB_ENTITIES_INPUT: 'web/**/design/**/*' } }));
  eq('CI-FP-4 an override never removes the machinery: the fragment still starts the job', true, included('ui-web-icons', mr(['.claude/stack/ui-web/ci/ui-web-icons.yml']), hooks['ui-web-icons']));
  eq('CI-FP-4 a hook that sets a variable no job reads changes nothing', '', setOf(mr(['docs/requirements/REQ-1.md']), { 'ui-web-icons': { variables: { SOMETHING_ELSE: 'x' } } }));
  // An override of a job-level variable for the push pipeline is irrelevant: the push rule has no filter.
  eq('CI-FP-3 CI-FP-4 an override never narrows the default-branch push', ALL, setOf(push('main', ['README.md']), hooks));
}

// ---- CI-FP-4: the layer's documentation states every default and how to override it ------------------------------------------------
{
  const readme = readText(path.join(LAYER, 'README.md'));
  const defaults = {};
  for (const name of SHAPED) for (const [k, v] of Object.entries(jobOf(name).variables)) if (/^UI_WEB_[A-Z]+_INPUT$/.test(k)) defaults[k] = v;
  eq('CI-FP-4 UI-WEB-118 the fragments define exactly the six variables of the layout-dependent part', 'UI_WEB_COMPONENTS_INPUT UI_WEB_ENTITIES_INPUT UI_WEB_FORMAT_INPUT UI_WEB_SOURCE_INPUT UI_WEB_STYLE_INPUT UI_WEB_TOKENS_INPUT', Object.keys(defaults).sort().join(' '));
  // UI-WEB-118: the defaults of the five variables that are not the file kinds of the source, written out.
  const FIXED = {
    UI_WEB_STYLE_INPUT: 'design/style/**/*', UI_WEB_TOKENS_INPUT: 'design/tokens/**/*', UI_WEB_COMPONENTS_INPUT: 'src/**/*.css',
    UI_WEB_ENTITIES_INPUT: 'src/**/design/**/*', UI_WEB_FORMAT_INPUT: 'src/**/*',
  };
  for (const [k, v] of Object.entries(FIXED)) eq(`UI-WEB-118 the default of ${k} is ${v}`, v, defaults[k]);
  // UI-WEB-120: the path inputs each job reads, and no other.
  const READS = {
    'ui-web-tokens': ['UI_WEB_STYLE_INPUT', 'UI_WEB_TOKENS_INPUT'],
    'ui-web-icons': ['UI_WEB_ENTITIES_INPUT', 'UI_WEB_STYLE_INPUT'],
    'ui-web-stylelint': ['UI_WEB_COMPONENTS_INPUT', 'UI_WEB_ENTITIES_INPUT', 'UI_WEB_STYLE_INPUT'],
    'ui-web-screenshots': ['UI_WEB_ENTITIES_INPUT', 'UI_WEB_SOURCE_INPUT', 'UI_WEB_STYLE_INPUT', 'UI_WEB_TOKENS_INPUT'],
    'ui-web-a11y': ['UI_WEB_ENTITIES_INPUT', 'UI_WEB_SOURCE_INPUT', 'UI_WEB_STYLE_INPUT', 'UI_WEB_TOKENS_INPUT'],
    'ui-web-format': ['UI_WEB_FORMAT_INPUT', 'UI_WEB_STYLE_INPUT'],
  };
  for (const [name, vars] of Object.entries(READS)) {
    eq(`UI-WEB-120 ${name} lists the path inputs ${vars.join(', ')}`, vars.join(' '), jobOf(name).rules[0].changes.paths.filter((p) => p.startsWith('$')).map((p) => p.slice(1)).sort().join(' '));
  }
  for (const [k, v] of Object.entries(defaults)) {
    // UI_WEB_SOURCE_INPUT is documented by its file kinds; every other default is written out in the table.
    if (k === 'UI_WEB_SOURCE_INPUT') {
      const kinds = /\{([^}]+)\}/.exec(v)[1].split(',');
      check('CI-FP-4 the README row of UI_WEB_SOURCE_INPUT lists every file kind of the default', readme.includes('`UI_WEB_SOURCE_INPUT`') && kinds.every((kind) => new RegExp(`\\b${kind}\\b`).test(readme.split('`UI_WEB_SOURCE_INPUT` |')[1].split('\n')[0])), kinds.join(' '));
    } else {
      check(`CI-FP-4 the README states the default of ${k}: ${v}`, readme.includes(`| \`${k}\` | \`${v}\` |`), v);
    }
    check(`CI-FP-4 the README names ${k}`, readme.includes(k));
  }
  check('CI-FP-4 the README says where to override: the project hook of the job', /project` hook|`\.<job>-project` hook/.test(readme) && readme.includes('.ui-web-icons-project:\n    variables:'));
  check('CI-FP-4 CI-FP-7 the README states the price of a wrong list', /the default-branch pipeline turns red right after the merge/.test(readme));
  for (const name of SHAPED) check(`CI-FP-4 the README names ${name} in the fast path section`, readme.split('## The merge request fast path')[1].split('\n## ')[0].includes(`\`${name}\``));
}

// ---- UI-FMT-6: the format job: a merge request holds it only when an input changed, every other pipeline runs it ----------------------
{
  const inFmt = (pipeline, hook) => included(FORMAT, pipeline, hook);
  eq('UI-FMT-6 CI-FP-3 the format job has two rules: the filtered merge request and everything else', 2, jobOf(FORMAT).rules.length);
  eq('UI-FMT-6 CI-FP-3 the second rule is every pipeline source but the merge request, with no filter', '$CI_PIPELINE_SOURCE != "merge_request_event"', jobOf(FORMAT).rules[1].if);
  const IN = [
    '.gitlab-ci.yml', '.claude/ui-web.json', '.claude/ui-affected.json', '.claude/ui-linkage.json',
    '.claude/stack/ui-web/ci/ui-web-format.yml', '.claude/stack/ui-web/README.md', '.claude/stack/ui/tooling/prettier.config.cjs',
    '.claude/stack/angular/layer.json', '.claude/stack/angular/tooling/ui-angular-prettier.cjs',
    'prettier.config.cjs', 'prettier.config.mjs', '.prettierrc', '.prettierrc.json', '.prettierignore',
    'package.json', 'apps/shop/package.json', 'src/app/button.component.ts', 'src/app/button.component.html', 'src/app/button.component.css',
    'src/main.ts', 'design/style/button.css', 'design/style/tokens.css',
  ];
  const OUT = [...DOCS_ONLY, 'docs/requirements/REQ-LOGIN-1.md', 'design/tokens/color.json', 'design/screenshots/DS-BTN/default.png', 'design/palette/DS-BTN.json', 'design/samples/btn-default.html', '.npmrc', 'pnpm-lock.yaml', 'libs/ui/button.css', '.storybook/preview.ts'];
  for (const f of IN) eq(`UI-FMT-6 CI-FP-1 CI-FP-2 a merge request that changes ${f} is in ui-web-format`, true, inFmt(mr([f])));
  for (const f of OUT) eq(`UI-FMT-6 CI-FP-1 a merge request that changes only ${f} is not in ui-web-format`, false, inFmt(mr([f])));
  eq('UI-FMT-6 CI-FP-1 a merge request that changes no file is not in ui-web-format', false, inFmt(mr([])));
  eq('UI-FMT-6 CI-FP-3 a push to the default branch that changes only docs runs ui-web-format', true, inFmt(push('main', DOCS_ONLY)));
  eq('UI-FMT-6 CI-FP-3 a push to a release branch runs ui-web-format', true, inFmt(RELEASE_BRANCH));
  eq('UI-FMT-6 CI-FP-3 a release tag pipeline runs ui-web-format', true, inFmt(tagPush('v2.33.0')));
  eq('UI-FMT-6 CI-FP-3 a push to a task branch with no merge request runs ui-web-format', true, inFmt(push('task/12-x', ['docs/a.md'])));
  eq('UI-FMT-6 CI-FP-3 a scheduled pipeline runs ui-web-format', true, inFmt(other('schedule')));
  // CI-FP-4: the source glob and the style glob are the layout-dependent part, set in the hook of the job.
  const hook = { variables: { UI_WEB_FORMAT_INPUT: '{web,projects}/**/*', UI_WEB_STYLE_INPUT: 'assets/css/**/*' } };
  eq('UI-FMT-6 CI-FP-4 the source glob of the hook starts the job, the default source directory no longer does', true, inFmt(mr(['projects/app/a.ts']), hook) && !inFmt(mr(['src/a.ts']), hook));
  eq('UI-FMT-6 CI-FP-4 the style glob of the hook starts the job, the default style directory no longer does', true, inFmt(mr(['assets/css/a.css']), hook) && !inFmt(mr(['design/style/a.css']), hook));
  eq('UI-FMT-6 CI-FP-4 an override never removes the machinery: the fragment still starts the job', true, inFmt(mr(['.claude/stack/ui-web/ci/ui-web-format.yml']), hook));
}

// ---- CI-FP-5: the light guard jobs stay unconditional -----------------------------------------------------------------------------
// Read as text, because these fragments use more YAML than the small reader parses: each file that defines a
// guard job is searched for an input filter outside a comment.
{
  const stacks = path.join(LAYER, '..');
  const guards = [
    ['docs/ci/docs-facts.yml', 'docs-facts-check'],
    ['docs/ci/docs-linked.yml', 'docs-linked-fetch'],
    ['docs/ci/docs-linked.yml', 'docs-linked-compare'],
    ['ui/ci/ui-linkage.yml', 'ui-linkage-check'],
    ['ui/ci/ui-locale.yml', 'ui-locale-check'],
    ['ui/ci/ui-structure.yml', 'ui-structure-check'],
    ['requirements/ci/requirements-change-gate.yml', 'requirements-change-gate'],
  ];
  for (const [file, name] of guards) {
    const text = readText(path.join(stacks, ...file.split('/')));
    check(`CI-FP-5 ${name} is defined in stack/${file}`, new RegExp(`^${name}:`, 'm').test(text));
    const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    check(`CI-FP-5 stack/${file} carries no changes: input filter, so ${name} is unconditional`, !/^\s*changes:/m.test(code));
  }
}

finish('every heavy ui-web job is in a merge request pipeline only when the merge request changes one of its inputs, in the default-branch push pipeline unconditionally, and as before elsewhere; the consumer override and the unconditional guards hold');
