// tests/lib/java-verify-cache-cases.cjs — the cases of tests/java-verify-cache.test.sh (facts VEN-STK-21, VEN-STK-22,
// VEN-STK-23): the shared Maven cache of java-verify and java-agent-layers-check. Node core only.
//
// The model follows what GitLab really accepts, not what would be convenient: a `cache:` mapping holds only the keys
// GitLab knows (there is no `cache:rules`, so a fragment using it is rejected before any job exists - measured on this
// project's own pipelines 14830/14831), and a per-ref policy can only come from a variable: `cache: policy: $VAR`, the
// variable defaulting in the defaults job and set by a `rules: variables:` entry of the job, which takes precedence
// over a job variable (so over the hook's `variables:` too).

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const ev = require('./ci-rules-eval.cjs');

const CI = path.join(__dirname, '..', '..', 'stack', 'java', 'ci');
const load = (file) => yaml.parseFragment(fs.readFileSync(path.join(CI, file), 'utf8'));
// Both fragments are included together in a consumer, so the defaults job of java-verify.yml is visible to both jobs.
const loadAll = (file) => Object.assign({}, load('java-verify.yml'), load(file));
const CACHE_KEYS = ['key', 'paths', 'untracked', 'when', 'policy', 'unprotect', 'fallback_keys'];

// The job as GitLab merges it (defaults job, then the project hook, then the job's own keys); the `cache:` mapping
// deep-merges key by key, a list (paths) is replaced as a whole.
function jobOf(doc, name, hook) {
  const job = ev.resolveJob(doc, name, { '.java-verify-project': hook || {} });
  const cache = {};
  for (const n of [...(doc[name].extends || []), name]) {
    const link = n === '.java-verify-project' ? hook || {} : doc[n] || {};
    Object.assign(cache, link.cache || {});
  }
  job.cache = cache;
  return job;
}

// The policy the job's cache gets on a simulated pipeline, or null when the job is not in the pipeline. The variables
// of the rule that decides the job override the job's own variables.
function policyOf(job, pipeline) {
  const res = ev.evaluate(job, pipeline);
  if (!res.included) return null;
  const rule = res.rule === null ? {} : job.rules[res.rule];
  const vars = Object.assign({}, job.variables, rule.variables || {}, pipeline.vars);
  return String(job.cache.policy).replace(/\$\{?([A-Z_]+)\}?/g, (m, n) => (vars[n] !== undefined ? vars[n] : m));
}

const BASE = { CI_DEFAULT_BRANCH: 'main' };
const pipe = (vars, changed) => ({ vars: Object.assign({}, BASE, vars), changed: changed || [] });
const PIPELINES = {
  'push to the default branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'main' }), 'pull-push'],
  'schedule on the default branch': [pipe({ CI_PIPELINE_SOURCE: 'schedule', CI_COMMIT_BRANCH: 'main' }), 'pull-push'],
  'push to a task branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'task/1110-x' }), 'pull'],
  'push to a release branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'release/v2.37.0' }), 'pull'],
  'merge request pipeline (CI_COMMIT_BRANCH unset)': [pipe({ CI_PIPELINE_SOURCE: 'merge_request_event', CI_COMMIT_REF_NAME: 'task/1110-x', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main' }, ['pom.xml']), 'pull'],
  'merge request pipeline of a branch named like the default branch': [pipe({ CI_PIPELINE_SOURCE: 'merge_request_event', CI_COMMIT_REF_NAME: 'main' }, ['pom.xml']), 'pull'],
  'tag pipeline': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: 'v2.37.0' }), 'pull'],
  'tag named like the default branch': [pipe({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: 'main', CI_COMMIT_REF_NAME: 'main' }), 'pull'],
};

const FRAGMENTS = [['java-verify.yml', 'java-verify'], ['agent-layers-sync.yml', 'java-agent-layers-check']];

for (const [file, name] of FRAGMENTS) {
  const doc = loadAll(file);
  const job = jobOf(doc, name);
  for (const [owner, cache] of [[name, doc[name].cache], ['.java-verify-defaults', doc['.java-verify-defaults'].cache]]) {
    if (cache === undefined) continue;
    const unknown = Object.keys(cache).filter((k) => !CACHE_KEYS.includes(k));
    check(`VEN-STK-21 ${owner}: the cache mapping holds only keys GitLab knows (${CACHE_KEYS.join(', ')}); there is no cache:rules`, unknown.length === 0, unknown.join(','));
  }
  const key = job.cache.key;
  check(`VEN-STK-21 ${name}: the cache key is a plain string`, typeof key === 'string' && key !== '', String(key));
  check(`VEN-STK-21 ${name}: the key names no ref variable`, !/\$\{?CI_/.test(String(key)), String(key));
  eq(`VEN-STK-21 ${name}: the cache paths are unchanged`, '.m2/repository', (job.cache.paths || []).join(','));
  eq(`VEN-STK-21 ${name}: MAVEN_OPTS is unchanged`, '-Dmaven.repo.local=$CI_PROJECT_DIR/.m2/repository', job.variables.MAVEN_OPTS);
  eq(`VEN-STK-22 ${name}: the policy is a variable`, '$JAVA_VERIFY_CACHE_POLICY', job.cache.policy);
  eq(`VEN-STK-22 ${name}: the variable defaults to pull`, 'pull', job.variables.JAVA_VERIFY_CACHE_POLICY);
  for (const [label, [pipeline, expected]] of Object.entries(PIPELINES)) {
    eq(`VEN-STK-22 ${name}: ${label}: policy`, expected, policyOf(job, pipeline));
  }
}

// Both jobs name the same cache, and the same rule makes it writable, or a branch could not restore what the other wrote.
const a = jobOf(loadAll('java-verify.yml'), 'java-verify');
const b = jobOf(loadAll('agent-layers-sync.yml'), 'java-agent-layers-check');
eq('VEN-STK-21 java-verify and java-agent-layers-check share one cache definition', JSON.stringify(a.cache), JSON.stringify(b.cache));
eq('VEN-STK-22 java-verify and java-agent-layers-check share one pull-push rule', JSON.stringify(a.rules.filter((r) => r.variables)), JSON.stringify(b.rules.filter((r) => r.variables)));
eq('VEN-STK-22 exactly one rule sets the policy variable', 1, a.rules.filter((r) => r.variables).length);

// VEN-STK-23: the hook replaces the key and the policy (the hook is the last extends: target, so it wins) ...
const doc = loadAll('java-verify.yml');
const dflt = PIPELINES['push to the default branch'][0];
const task = PIPELINES['push to a task branch'][0];
const hooked = jobOf(doc, 'java-verify', { cache: { key: 'my-key', policy: 'pull' } });
eq('VEN-STK-23 the hook replaces the cache key', 'my-key', hooked.cache.key);
eq('VEN-STK-23 a literal policy in the hook applies to the default branch too', 'pull', policyOf(hooked, dflt));
eq('VEN-STK-23 the hook leaves the cache path as the layer defines it', '.m2/repository', hooked.cache.paths.join(','));
eq('VEN-STK-23 a literal policy in the hook applies to a task branch', 'pull-push', policyOf(jobOf(doc, 'java-verify', { cache: { policy: 'pull-push' } }), task));
// ... but the policy VARIABLE set in the hook does not beat the rule of the default branch (rules:variables wins).
const varHook = jobOf(doc, 'java-verify', { variables: { JAVA_VERIFY_CACHE_POLICY: 'pull' } });
eq('VEN-STK-23 the policy variable set in the hook does not change the default branch (rules:variables wins)', 'pull-push', policyOf(varHook, dflt));
eq('VEN-STK-23 an empty seeded hook changes nothing', JSON.stringify(a.cache), JSON.stringify(jobOf(doc, 'java-verify', { variables: {} }).cache));

finish('java-verify-cache');
