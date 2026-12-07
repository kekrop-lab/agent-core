// tests/lib/ui-deps-cache-cases.cjs — the cases of tests/ui-deps-cache.test.sh (facts UI-WEB-93..96): the shared
// dependency cache of the screenshot and accessibility jobs of stack/ui-web and stack/ui-react-native. Node core only.
//
// Same GitLab model as java-verify-cache-cases.cjs: there is no `cache:rules`, a per-ref policy is a variable
// (`cache: policy: $VAR`, defaulting in the defaults job, set by a `rules: variables:` entry of the job, which takes
// precedence over a job variable). New here: `cache:key:files` takes at most two files, so the three lockfiles are three
// entries of a `cache:` list; a list is replaced as a whole by a hook, not merged.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const ev = require('./ci-rules-eval.cjs');

const STACK = path.join(__dirname, '..', '..', 'stack');
const load = (file) => yaml.parseFragment(fs.readFileSync(path.join(STACK, file), 'utf8'));
const CACHE_KEYS = ['key', 'paths', 'untracked', 'when', 'policy', 'unprotect', 'fallback_keys'];
const LOCKS = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock' };

// [fragment, policy variable, [job, is a release job]]
const FRAGMENTS = [
  ['ui-web/ci/ui-web-screenshots.yml', 'UI_WEB_CACHE_POLICY', [['ui-web-screenshots', false], ['ui-web-screenshots-release', true]]],
  ['ui-web/ci/ui-web-a11y.yml', 'UI_WEB_CACHE_POLICY', [['ui-web-a11y', false], ['ui-web-a11y-release', true]]],
  // the board installs the consumer's dependencies to build its Storybook, so it is a job of the same cache (UI-WEB-93)
  // and so is the release job of the board (UI-BRD-72), which installs and builds its own Storybook; the React Native board is one more job of the cache (UI-WEB-93)
  ['ui-web/ci/ui-web-board.yml', 'UI_WEB_CACHE_POLICY', [['ui-web-board', false], ['ui-web-board-release', true]]],
  ['ui-react-native/ci/ui-rn-board.yml', 'UI_RN_CACHE_POLICY', [['ui-react-native-board', false], ['ui-react-native-board-release', true]]],
  ['ui-react-native/ci/ui-rn-screenshots.yml', 'UI_RN_CACHE_POLICY', [['ui-react-native-screenshots', false], ['ui-react-native-screenshots-release', true]]],
  ['ui-react-native/ci/ui-rn-a11y.yml', 'UI_RN_CACHE_POLICY', [['ui-react-native-a11y', false], ['ui-react-native-a11y-release', true]]],
];

// The job as GitLab merges it: defaults, then the hook, then the job's own keys; `cache:` is replaced as a whole by the
// last link that sets it (a list is not merged).
function jobOf(doc, name, hook) {
  const hookName = `.${name}-project`;
  const job = ev.resolveJob(doc, name, { [hookName]: hook || {} });
  let cache;
  for (const n of [...(doc[name].extends || []), name]) {
    const link = n === hookName ? hook || {} : doc[n] || {};
    if (link.cache !== undefined) cache = link.cache;
  }
  job.cache = [].concat(cache);
  return job;
}

// The policies of the cache entries on a simulated pipeline, or null when the job is not in the pipeline. The variables
// of the rule that decides the job override the job's own variables.
function policiesOf(job, pipeline) {
  const res = ev.evaluate(job, pipeline);
  if (!res.included) return null;
  const rule = res.rule === null ? {} : job.rules[res.rule];
  const vars = Object.assign({}, job.variables, rule.variables || {}, pipeline.vars);
  return job.cache.map((c) => String(c.policy).replace(/\$\{?([A-Za-z_]+)\}?/g, (m, n) => (vars[n] !== undefined ? vars[n] : m)));
}

const BASE = { CI_DEFAULT_BRANCH: 'main' };
const pipe = (vars, changed) => ({ vars: Object.assign({}, BASE, vars), changed: changed || [] });
const CHANGED = ['package-lock.json'];
// [pipeline, policy of the merge request job (null = not in the pipeline), policy of the release job]
const PIPELINES = {
  'push to the default branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'main' }), 'pull-push', null],
  'push to a task branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'task/1117-x' }), null, null],
  'push to a release branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'chore/release-v2.37.0' }), null, 'pull'],
  'merge request pipeline (CI_COMMIT_BRANCH unset)': [pipe({ CI_PIPELINE_SOURCE: 'merge_request_event', CI_COMMIT_REF_NAME: 'task/1117-x', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main' }, CHANGED), 'pull', null],
  'merge request pipeline of a branch named like the default branch': [pipe({ CI_PIPELINE_SOURCE: 'merge_request_event', CI_COMMIT_REF_NAME: 'main' }, CHANGED), 'pull', null],
  'tag pipeline': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: 'v2.37.0' }), null, 'pull'],
  'tag named like the default branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: 'main', CI_COMMIT_REF_NAME: 'main' }), null, null],
};

const reference = JSON.stringify(jobOf(load(FRAGMENTS[0][0]), 'ui-web-screenshots').cache.map((c) => ({ key: c.key, paths: c.paths })));

for (const [file, policyVar, jobs] of FRAGMENTS) {
  const doc = load(file);
  for (const [name, isRelease] of jobs) {
    const job = jobOf(doc, name);
    // The one entry that is no download store: the story map of the default-branch board (UI-BRD-51). Every other entry is a dependency
    // store below, and no job but the board has one more.
    const storyMap = job.cache.filter((c) => typeof c.key === 'string');
    // The board's stores end their key prefix in a variable that is empty everywhere but in the default-branch rule (UI-BRD-50): the key is the
    // shared one wherever it is read.
    const SUFFIX = '${UI_WEB_BOARD_DEPS_KEY_SUFFIX}';
    const isWebBoard = name === 'ui-web-board' || name === 'ui-web-board-release';
    const stores = job.cache.filter((c) => typeof c.key !== 'string').map((c) => (isWebBoard ? Object.assign({}, c, { key: Object.assign({}, c.key, { prefix: String(c.key.prefix).replace(SUFFIX, '') }) }) : c));
    if (isWebBoard) check('UI-WEB-130 UI-BRD-50 every store of the board ends its key prefix in the variable of the default-branch rule, and in nothing else', job.cache.filter((c) => typeof c.key !== 'string').every((c) => String(c.key.prefix).endsWith(SUFFIX)));
    eq(`UI-WEB-130 UI-BRD-51 ${name}: the story-map entry is the board's alone, with the key of its own per ref and its own directory`, JSON.stringify(isWebBoard ? [{ key: 'ui-board-story-map-$CI_COMMIT_REF_SLUG', paths: ['.ui-board-cache/'], policy: '$UI_WEB_BOARD_STORY_CACHE_POLICY' }] : []), JSON.stringify(storyMap));
    // UI-WEB-93: store in the project directory, never node_modules; the three managers are pointed at it.
    eq(`UI-WEB-93 ${name}: one cache entry per lockfile`, 3, stores.length);
    for (const c of stores) {
      const unknown = Object.keys(c).filter((k) => !CACHE_KEYS.includes(k));
      check(`UI-WEB-93 ${name}: the cache entry holds only keys GitLab knows (there is no cache:rules)`, unknown.length === 0, unknown.join(','));
      check(`UI-WEB-93 ${name}: no cache path is node_modules`, !(c.paths || []).some((p) => /node_modules/.test(p)), (c.paths || []).join(','));
      check(`UI-WEB-93 ${name}: every cache path is inside the project directory (relative, under .ui-deps-cache/)`, (c.paths || []).length === 1 && /^\.ui-deps-cache\/[a-z]+\/$/.test(c.paths[0]), (c.paths || []).join(','));
    }
    eq(`UI-WEB-93 ${name}: npm is pointed at the project-relative store`, '$CI_PROJECT_DIR/.ui-deps-cache/npm', job.variables.npm_config_cache);
    eq(`UI-WEB-93 ${name}: pnpm is pointed at the project-relative store`, '$CI_PROJECT_DIR/.ui-deps-cache/pnpm', job.variables.npm_config_store_dir);
    eq(`UI-WEB-93 ${name}: Yarn is pointed at the project-relative store`, '$CI_PROJECT_DIR/.ui-deps-cache/yarn', job.variables.YARN_CACHE_FOLDER);
    // UI-WEB-96: key from the lockfile, project-wide.
    for (const [mgr, lock] of Object.entries(LOCKS)) {
      const c = stores.find((e) => (e.paths || []).join() === `.ui-deps-cache/${mgr}/`);
      check(`UI-WEB-96 ${name}: a cache entry for ${mgr}`, c !== undefined);
      if (c === undefined) continue;
      eq(`UI-WEB-96 ${name}: the ${mgr} key is derived from ${lock} alone`, lock, [].concat(c.key.files).join(','));
      check(`UI-WEB-96 ${name}: the ${mgr} key prefix is a plain string naming no job, ref or merge request`, typeof c.key.prefix === 'string' && c.key.prefix !== '' && !/\$|CI_/.test(c.key.prefix), String(c.key.prefix));
    }
    // One cache for the project: every job of both layers names the same entries.
    eq(`UI-WEB-96 ${name}: the key and paths equal those of every other job (one cache for the whole project)`, reference, JSON.stringify(stores.map((c) => ({ key: c.key, paths: c.paths }))));
    // UI-WEB-94: the policy by ref.
    for (const c of stores) eq(`UI-WEB-94 ${name}: the policy is a variable`, `$${policyVar}`, c.policy);
    eq(`UI-WEB-94 ${name}: the variable defaults to pull`, 'pull', job.variables[policyVar]);
    // The merge request rules of the web board carry UI_WEB_BOARD_CHANGES (it asks for the changes page, and has nothing to do with the cache): a rule
    // whose only variable is that one is no setter. Any other variable of a rule still counts, so a rule that set the policy by mistake is still found.
    const setters = (job.rules || []).filter((r) => r.variables && Object.keys(r.variables).some((k) => k !== 'UI_WEB_BOARD_CHANGES'));
    // The React Native board has the opt-in rule and the manual rule of the default branch, both of which upload the store (UI-BRD-71): two setters.
    const wantSetters = isRelease ? 0 : (name === 'ui-react-native-board' ? 2 : 1);
    eq(`UI-WEB-94 ${name}: ${wantSetters === 0 ? 'no rule' : wantSetters === 1 ? 'exactly one rule' : 'the two rules of the default branch'} sets the policy variable`, wantSetters, setters.length);
    for (const [label, [pipeline, mrPolicy, relPolicy]] of Object.entries(PIPELINES)) {
      const expected = isRelease ? relPolicy : mrPolicy;
      const got = policiesOf(job, pipeline);
      // The default-branch board installs nothing: its stores stay `pull` (under a key nobody writes, UI-BRD-50) and only its story map is pushed.
      const policyOf = (c) => (name === 'ui-web-board' && expected === 'pull-push' ? (typeof c.key === 'string' ? 'pull-push' : 'pull') : expected);
      eq(`UI-WEB-94 ${name}: ${label}: policy`, expected === null ? 'null' : job.cache.map(policyOf).join(','), got === null ? 'null' : got.join(','));
    }
  }
}

// UI-WEB-95: the hook replaces key and policy; the literal policy applies to the default branch too; the variable does not.
const doc = load('ui-web/ci/ui-web-screenshots.yml');
const dflt = PIPELINES['push to the default branch'][0];
const mr = PIPELINES['merge request pipeline (CI_COMMIT_BRANCH unset)'][0];
const literal = (policy) => [{ key: { files: ['package-lock.json'], prefix: 'my-key' }, paths: ['.ui-deps-cache/npm/'], policy }];
const hooked = jobOf(doc, 'ui-web-screenshots', { cache: literal('pull') });
eq('UI-WEB-95 the hook replaces the cache key', 'my-key', hooked.cache[0].key.prefix);
eq('UI-WEB-95 a literal policy in the hook applies to the default branch too', 'pull', policiesOf(hooked, dflt).join(','));
eq('UI-WEB-95 a literal policy in the hook applies to a merge request pipeline', 'pull-push', policiesOf(jobOf(doc, 'ui-web-screenshots', { cache: literal('pull-push') }), mr).join(','));
const varHook = jobOf(doc, 'ui-web-screenshots', { variables: { UI_WEB_CACHE_POLICY: 'pull' } });
eq('UI-WEB-95 the policy variable set in the hook does not change the default branch (rules:variables wins)', 'pull-push,pull-push,pull-push', policiesOf(varHook, dflt).join(','));
eq('UI-WEB-95 an empty seeded hook changes nothing', JSON.stringify(jobOf(doc, 'ui-web-screenshots').cache), JSON.stringify(jobOf(doc, 'ui-web-screenshots', { variables: {} }).cache));

finish('ui-deps-cache');
