// tests/lib/ci-tool-images-cases.cjs — the cases of tests/ci-tool-images.test.sh (facts TOOL-IMG-1 to TOOL-IMG-8, VEN-SYNC-6, VEN-WIRE-13):
// the prebuilt tool images of agent-core's registry. The layer CI fragments, the two jobs bootstrap.sh generates, the Dockerfiles of the
// four images, the image-build jobs and this repository's own jobs are read as TEXT from the working tree (the fragments with the
// small YAML reader of tests/lib/mini-yaml.cjs) and held against the rules: no shipped job installs a tool at run time, each job runs
// on the image of its layer through one variable whose default is the exact reference of the registry image, the tag is a version
// number equal in the Dockerfile's build job and every reference, and each image has one build job that runs only when its
// Dockerfile changes. Static: no docker, no network, no token. Node core only.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const { check, eq, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const read = (rel) => readText(path.join(REPO, ...rel.split('/')));
const stripComments = (text) => text.replace(/^\s*#.*$/gm, '');
const list = (dir, ext) => fs.readdirSync(path.join(REPO, dir)).filter((n) => n.endsWith(ext)).sort().map((n) => `${dir}/${n}`);

// every fragment of the tooling layer and of every stack layer, as {rel, text, code (no comment lines), doc (parsed)}
const FRAGMENTS = ['tooling', ...fs.readdirSync(path.join(REPO, 'stack')).map((l) => `stack/${l}`)]
  .filter((l) => fs.existsSync(path.join(REPO, ...l.split('/'), 'ci')))
  .flatMap((l) => list(`${l}/ci`, '.yml'))
  .map((rel) => ({ rel, text: read(rel), code: stripComments(read(rel)), doc: yaml.parse(read(rel)) }));
const BY_NAME = (name) => FRAGMENTS.find((f) => f.rel.endsWith(`/${name}.yml`));

// ---- TOOL-IMG-1: no shipped job installs a tool while it runs --------------------------------------------------------------------------
// The forbidden forms of core/ci-job-rules.md. `pnpm install` is the lockfile install, so `npm install` is matched with no `p` before it.
const FORBIDDEN = /\bapk add\b|\bapt-get install\b|\bapt install\b|(?:^|[^p])npm install\b|(?:^|[^p])npm i\b|\bnpm exec\b|\bpnpm add\b|\byarn add\b|\bpip3? install\b|\bcurl\b[^\n|]*\|\s*(?:sh|bash)\b|\bwget\b[^\n|]*\|\s*(?:sh|bash)\b|\bsdkmanager\b/;
{
  const jobsOnAnImage = FRAGMENTS.filter((f) => !f.rel.startsWith('stack/container/'));
  check('TOOL-IMG-1 the fragments of the layers are found', jobsOnAnImage.length >= 12, jobsOnAnImage.length);
  for (const f of jobsOnAnImage) {
    for (const [name, job] of Object.entries(f.doc)) {
      const lines = [].concat(job.script || [], job.before_script || [], job.after_script || []);
      for (const line of lines) {
        check(`TOOL-IMG-1 ${f.rel} ${name}: no run-time tool install in [${String(line).split('\n')[0].slice(0, 60)}]`, !FORBIDDEN.test(String(line)), line);
      }
    }
  }
  // The scripts the fragments run: the install of the project's dependencies is the one allowed install, always frozen.
  for (const rel of ['stack/ui-web/tooling/ui-web-screenshots-job.sh', 'stack/ui-web/tooling/ui-web-a11y-job.sh', 'stack/ui-react-native/tooling/ui-rn-screenshots-job.sh', 'stack/ui-react-native/tooling/ui-rn-a11y-job.sh', 'stack/ui-react-native/tooling/ui-rn-board-job.sh', 'stack/ui/tooling/ui-playwright-preflight.sh', 'stack/angular/tooling/angular-storybook-build.sh']) {
    const code = stripComments(read(rel));
    check(`TOOL-IMG-1 ${rel}: no run-time tool install`, !FORBIDDEN.test(code), code.match(FORBIDDEN));
  }
  // An install line: bare, or behind the wrapper that runs it in the application root (the wrapper is not part of the command).
  const installLines = (code) => (code.match(/^\s+(?:ui_app_root_in\s+)?(?:npm ci|pnpm install|yarn install)\b.*$/gm) || []).map((l) => l.trim().replace(/^ui_app_root_in\s+/, ''));
  eq('TOOL-IMG-1 a planted bare install and a planted install behind the wrapper are both found', 'npm ci --no-audit --no-fund|npm ci --extra|pnpm install --extra', installLines('    npm ci --no-audit --no-fund\n    npm ci --extra\n    ui_app_root_in pnpm install --extra\n    echo done\n').join('|'));
  for (const rel of ['stack/ui-web/tooling/ui-web-screenshots-job.sh', 'stack/ui-react-native/tooling/ui-rn-screenshots-job.sh']) {
    const code = stripComments(read(rel));
    const installs = installLines(code);
    eq(`TOOL-IMG-1 ${rel}: the only installs are the three frozen lockfile installs`, 'npm ci --no-audit --no-fund|pnpm install --frozen-lockfile|yarn install --frozen-lockfile', installs.join('|'));
  }
  // The two jobs bootstrap.sh generates.
  const boot = read('bootstrap.sh');
  const generated = boot.split('\n').filter((l) => /^\s*echo "(?: {2,}- |instructions-drift:|sync-instructions:)/.test(l));
  check('TOOL-IMG-1 VEN-WIRE-13 the generated jobs have script lines and none installs a tool', generated.length >= 2 && generated.every((l) => !FORBIDDEN.test(l)), generated.join('\n'));
}

// ---- TOOL-IMG-2: the base image, its jobs and its Dockerfile ----------------------------------------------------------------------------
const BASE_JOBS = [
  ['docs', 'docs-facts', ['docs-facts-check']],
  ['docs', 'docs-linked', ['docs-linked-fetch', 'docs-linked-compare', 'docs-linked-compare-release']],
  ['requirements', 'requirements-change-gate', ['requirements-change-gate']],
  ['ui', 'ui-linkage', ['ui-linkage-check']],
  ['ui', 'ui-locale', ['ui-locale-check']],
  ['ui', 'ui-structure', ['ui-structure-check']],
  ['tooling', 'weakened-tests', ['tooling-weakened-tests']],
];
const BASE_DEFAULT_RE = /^\$CI_REGISTRY_IMAGE\/agent-core-base:([1-9][0-9]*)$/;
const baseDefaults = [];
{
  for (const [layer, frag, jobs] of BASE_JOBS) {
    const f = BY_NAME(frag);
    check(`TOOL-IMG-2 the fragment ${frag} is found`, f !== undefined && f.rel.startsWith(layer === 'tooling' ? 'tooling/' : `stack/${layer}/`), frag);
    for (const j of jobs) {
      eq(`TOOL-IMG-2 ${j} runs on the base image variable`, '$AGENT_CORE_BASE_IMAGE', f.doc[j].image);
      baseDefaults.push(f.doc[j].variables.AGENT_CORE_BASE_IMAGE);
    }
  }
  const ang = BY_NAME('angular-structure').doc['.angular-structure-defaults'];
  eq('TOOL-IMG-2 angular-structure runs on the base image variable', '$AGENT_CORE_BASE_IMAGE', ang.image);
  baseDefaults.push(ang.variables.AGENT_CORE_BASE_IMAGE);
  const react = BY_NAME('react-structure').doc['.react-structure-defaults'];
  eq('TOOL-IMG-2 react-structure runs on the base image variable', '$AGENT_CORE_BASE_IMAGE', react.image);
  baseDefaults.push(react.variables.AGENT_CORE_BASE_IMAGE);
  const probe = BY_NAME('verified-tree-probe').doc['.java-verified-tree-probe-defaults'];
  eq('TOOL-IMG-2 java-verified-tree-probe runs on the base image variable', '$AGENT_CORE_BASE_IMAGE', probe.image);
  baseDefaults.push(probe.variables.AGENT_CORE_BASE_IMAGE);
  const boot = read('bootstrap.sh');
  // The echo line holds the YAML text escaped for the shell: \"\$CI_REGISTRY_IMAGE/...:$BASE_IMAGE_TAG\" . The tag is the one shell variable of the file.
  const bootTag = /^BASE_IMAGE_TAG="([1-9][0-9]*)"$/m.exec(boot);
  check('TOOL-IMG-7 bootstrap.sh holds the base image tag in one variable, a positive integer', bootTag !== null, bootTag);
  const generated = [...boot.matchAll(/AGENT_CORE_BASE_IMAGE: \\"\\\$(CI_REGISTRY_IMAGE[^"\\]*)\\""/g)].map((m) => `$${m[1]}`.replace('$BASE_IMAGE_TAG', bootTag ? bootTag[1] : '?'));
  eq('TOOL-IMG-2 bootstrap.sh generates the variable default in both fixed jobs', 2, generated.length);
  for (const g of generated) baseDefaults.push(g);
  const dockerfile = stripComments(read('core/images/agent-core-base/Dockerfile'));
  const nodeRow = /^\| Node \| ([0-9.]+) \|$/m.exec(read('stack/ui-web/README.md'));
  eq('TOOL-IMG-2 the base image is the Node of the README table on alpine', `FROM node:${nodeRow[1]}-alpine`, (dockerfile.match(/^FROM .*$/m) || [''])[0]);
  const pkgs = ((dockerfile.match(/apk add --no-cache ([^\n\\]+)/) || [, ''])[1]).trim().split(/\s+/).sort();
  eq('TOOL-IMG-2 the base image installs bash, git, coreutils and curl on top of Node', 'bash coreutils curl git', pkgs.join(' '));
}

// ---- TOOL-IMG-3, TOOL-IMG-4: every job of a UI layer runs on the image of that layer ----------------------------------------------------
function layerImages(layer, variable) {
  const images = [];
  const defaults = [];
  for (const f of FRAGMENTS.filter((x) => x.rel.startsWith(`stack/${layer}/ci/`))) {
    for (const [name, job] of Object.entries(f.doc)) {
      if (job.image === undefined || job.image === '$AGENT_CORE_BASE_IMAGE') continue; // a node-only job of the layer runs on the base image (VEN-SYNC-6)
      images.push([`${f.rel} ${name}`, job.image]);
      if (job.variables && job.variables[variable] !== undefined) defaults.push(job.variables[variable]);
    }
  }
  return { images, defaults };
}
const web = layerImages('ui-web', 'UI_WEB_IMAGE');
const rn = layerImages('ui-react-native', 'UI_RN_IMAGE');
for (const [what, set, variable, count] of [['TOOL-IMG-3 the web layer', web, '$UI_WEB_IMAGE', 7], ['TOOL-IMG-4 the React Native layer', rn, '$UI_RN_IMAGE', 6]]) {
  check(`${what}: the hidden defaults jobs name an image (${count} fragments)`, set.images.length === count, set.images.length);
  for (const [where, image] of set.images) eq(`${what}: ${where} runs on ${variable}`, variable, image);
  eq(`${what}: every fragment sets the default of the variable`, count, set.defaults.length);
}
// no job of a UI layer is left on a literal image (the emulator job is gone)
for (const layer of ['ui-web', 'ui-react-native']) {
  for (const f of FRAGMENTS.filter((x) => x.rel.startsWith(`stack/${layer}/ci/`))) {
    check(`TOOL-IMG-3 TOOL-IMG-4 ${f.rel} names no literal image`, !/^\s+image:\s*(?!\$)\S+/m.test(f.code), f.code.match(/^\s+image:.*$/m));
  }
}

// ---- TOOL-IMG-5, TOOL-IMG-6, TOOL-IMG-7: one Dockerfile per image, one variable per image, the tag is a version number -------------------
const builds = yaml.parse(read('.gitlab/image-builds.yml'));
const REG = '$CI_REGISTRY_IMAGE';
const IMAGES = {
  'agent-core-base': { job: 'build-image-base', dockerfile: 'core/images/agent-core-base/Dockerfile', tagRe: /^[1-9][0-9]*$/ },
  'agent-core-ui-web': { job: 'build-image-ui-web', dockerfile: 'stack/ui-web/images/agent-core-ui-web/Dockerfile', tagRe: /^v[0-9]+\.[0-9]+\.[0-9]+-[1-9][0-9]*$/ },
  'agent-core-ui-react-native': { job: 'build-image-ui-react-native', dockerfile: 'stack/ui-react-native/images/agent-core-ui-react-native/Dockerfile', tagRe: /^v[0-9]+\.[0-9]+\.[0-9]+-[1-9][0-9]*$/ },
  'agent-core-ci': { job: 'build-image-ci', dockerfile: 'Dockerfile.ci', tagRe: /^[1-9][0-9]*$/ },
};
// the own-job images (TOOL-IMG-11): internal, named `agent-core-own-<purpose>`, built from scripts/docker/<name>/Dockerfile
const OWN = ['coreutils', 'curl', 'alpine', 'publish', 'eslint', 'parsers'];
for (const purpose of OWN) {
  const name = `agent-core-own-${purpose}`;
  IMAGES[name] = { job: `build-image-own-${purpose}`, dockerfile: `scripts/docker/${name}/Dockerfile`, tagRe: /^[1-9][0-9]*$/ };
}
const tagOf = {};
for (const [name, def] of Object.entries(IMAGES)) {
  check(`TOOL-IMG-5 ${name} has one Dockerfile of its own at ${def.dockerfile}`, fs.existsSync(path.join(REPO, def.dockerfile)));
  const job = builds[def.job];
  check(`TOOL-IMG-5 ${name} has the build job ${def.job}`, job !== undefined);
  eq(`TOOL-IMG-5 ${def.job} builds exactly that Dockerfile`, def.dockerfile, job.variables.IMAGE_BUILD_DOCKERFILE);
  eq(`TOOL-IMG-5 ${def.job} pushes to <registry>/<name> of this project, no host literal`, `$CI_REGISTRY_IMAGE/${name}`, job.variables.IMAGE_BUILD_IMAGE);
  tagOf[name] = job.variables.IMAGE_BUILD_TAG;
  check(`TOOL-IMG-7 ${name} tag [${tagOf[name]}] is a version number of its form, never latest`, def.tagRe.test(tagOf[name]) && tagOf[name] !== 'latest', tagOf[name]);
}
eq('TOOL-IMG-5 the Dockerfiles of the four images and of the own-job images are distinct files', 4 + OWN.length, new Set(Object.values(IMAGES).map((d) => d.dockerfile)).size);
// the consumer gets no `agent-core-ci`: no fragment, no generated job names it
check('TOOL-IMG-5 no shipped fragment or generated job names agent-core-ci', !/agent-core-ci/.test(FRAGMENTS.map((f) => f.code).join('') + stripComments(read('bootstrap.sh')).split('\n').filter((l) => /^\s*echo /.test(l)).join('')));

const uniq = (a) => [...new Set(a)];
eq('TOOL-IMG-6 every default of AGENT_CORE_BASE_IMAGE is the same string (twelve fragment jobs and both generated jobs)', 1, uniq(baseDefaults).length);
eq('TOOL-IMG-6 the base image variable is set in 14 places: twelve fragment jobs and the two generated jobs', 14, baseDefaults.length);
const baseDefault = baseDefaults[0];
check('TOOL-IMG-6 the base default is the registry reference of agent-core-base with an exact tag', BASE_DEFAULT_RE.test(baseDefault), baseDefault);
eq('TOOL-IMG-7 the base default tag is the tag of its build job', `${REG}/agent-core-base:${tagOf['agent-core-base']}`, baseDefault);
for (const f of FRAGMENTS) {
  for (const [name, job] of Object.entries(f.doc)) {
    if (name === 'ui-web-image-build') eq('TOOL-IMG-7 the web build job fragment builds the tag of the web default', `${REG}/agent-core-ui-web:${tagOf['agent-core-ui-web']}`, `${job.variables.IMAGE_BUILD_IMAGE}:${job.variables.IMAGE_BUILD_TAG}`);
    if (name === 'ui-react-native-image-build') eq('TOOL-IMG-7 the React Native build job fragment builds the tag of the React Native default', `${REG}/agent-core-ui-react-native:${tagOf['agent-core-ui-react-native']}`, `${job.variables.IMAGE_BUILD_IMAGE}:${job.variables.IMAGE_BUILD_TAG}`);
  }
}
eq('TOOL-IMG-6 UI_WEB_IMAGE has one default in all web fragments', 1, uniq(web.defaults).length);
eq('TOOL-IMG-6 UI_RN_IMAGE has one default in all React Native fragments', 1, uniq(rn.defaults).length);
eq('TOOL-IMG-6 TOOL-IMG-7 the UI_WEB_IMAGE default is the reference of agent-core-ui-web with the tag of its build job', `${REG}/agent-core-ui-web:${tagOf['agent-core-ui-web']}`, web.defaults[0]);
eq('TOOL-IMG-6 TOOL-IMG-7 the UI_RN_IMAGE default is the reference of agent-core-ui-react-native with the tag of its build job', `${REG}/agent-core-ui-react-native:${tagOf['agent-core-ui-react-native']}`, rn.defaults[0]);
for (const d of [baseDefault, web.defaults[0], rn.defaults[0]]) {
  check(`TOOL-IMG-6 the default [${d}] names no host, no scheme and no latest`, d.startsWith('$CI_REGISTRY_IMAGE/') && !/kekrop|localhost|https?:|\.(?:com|io|org|net)\b|latest/.test(d), d);
}
eq('TOOL-IMG-7 the Playwright version in the two UI tags is the one in the table', 'v1.64.1', tagOf['agent-core-ui-web'].replace(/-[0-9]+$/, ''));
{
  const table = (readme) => /^\| Playwright \| ([0-9.]+) \|$/m.exec(readme)[1];
  eq('TOOL-IMG-7 the web tag carries the Playwright version of the web README table', `v${table(read('stack/ui-web/README.md'))}`, tagOf['agent-core-ui-web'].replace(/-[0-9]+$/, ''));
  eq('TOOL-IMG-7 the React Native tag carries the Playwright version of its README table', `v${table(read('stack/ui-react-native/README.md'))}`, tagOf['agent-core-ui-react-native'].replace(/-[0-9]+$/, ''));
}
// this repository's own jobs name agent-core-ci and the web image with the tags of their build jobs, in every reference
{
  const ci = read('.gitlab-ci.yml');
  const ciImages = uniq((ci.match(/^\s+image:\s*\$CI_REGISTRY_IMAGE\/agent-core-ci:\S+$/gm) || []).map((l) => l.split('image:')[1].trim()));
  eq('TOOL-IMG-7 every own job on agent-core-ci names the tag of build-image-ci', `$CI_REGISTRY_IMAGE/agent-core-ci:${tagOf['agent-core-ci']}`, ciImages.join(' '));
  check('TOOL-IMG-7 no own job is left on the old local tag', !/image:\s*agent-core-ci:/.test(ci));
  eq('TOOL-IMG-7 tests-playwright names the web image with the tag of its build job', `image: $CI_REGISTRY_IMAGE/agent-core-ui-web:${tagOf['agent-core-ui-web']}`, ((/^tests-playwright:\n([\s\S]*?)(?=^\S)/m.exec(ci) || [, ''])[1].match(/^\s+image:.*$/m) || [''])[0].trim());
  const registry = JSON.parse(read('scripts/registry/ci-job-facts.json'));
  const known = new Set(Object.keys(IMAGES).map((n) => `$CI_REGISTRY_IMAGE/${n}:${tagOf[n]}`));
  check('TOOL-IMG-7 the registry entries of the own jobs repeat the same tags', registry.filter((e) => /agent-core-/.test(e.image)).every((e) => known.has(e.image)), registry.filter((e) => /agent-core-/.test(e.image)).map((e) => e.image).join(' '));
  // every own-job image is named in .gitlab-ci.yml only with the tag of its build job
  for (const purpose of OWN) {
    const name = `agent-core-own-${purpose}`;
    const refs = uniq((ci.match(new RegExp(`^\\s+image:\\s*\\$CI_REGISTRY_IMAGE/${name}:\\S+$`, 'gm')) || []).map((l) => l.split('image:')[1].trim()));
    eq(`TOOL-IMG-7 TOOL-IMG-11 every own job on ${name} names the tag of its build job`, `$CI_REGISTRY_IMAGE/${name}:${tagOf[name]}`, refs.join(' '));
  }
}

// ---- TOOL-IMG-8: each build job extends the template, builds only when its Dockerfile changes, and the stage precedes verify ------------
{
  const ci = read('.gitlab-ci.yml');
  // .pre runs before every other stage: a job of a later stage waits for the builds; a job in .pre must name the builder it uses.
  const jobBlocks = [...ci.matchAll(/^([a-z][a-z0-9-]*):\n((?:[ \t].*\n|\n)*)/gm)].map((m) => ({ name: m[1], body: m[2] }));
  const builderOf = { 'agent-core-ci': 'build-image-ci', 'agent-core-ui-web': 'build-image-ui-web', 'agent-core-ui-react-native': 'build-image-ui-react-native' };
  for (const [name, def] of Object.entries(IMAGES)) builderOf[name] = def.job;
  const preJobs = jobBlocks.filter((x) => /^  stage: \.pre$/m.test(x.body));
  check('TOOL-IMG-8 the own jobs in .pre are found', preJobs.length >= 2, preJobs.length);
  for (const j of preJobs) {
    const img = (/^  image:\s*\$CI_REGISTRY_IMAGE\/(agent-core-[a-z-]+):/m.exec(j.body) || [])[1];
    if (img === undefined) continue;
    const need = new RegExp(`^  needs:\\n    - job: ${builderOf[img]}\\n      optional: true$`, 'm');
    check(`TOOL-IMG-8 ${j.name} runs in .pre on ${img} and so needs ${builderOf[img]} with optional: true`, need.test(j.body), j.body.slice(0, 200));
  }
  for (const def of Object.values(IMAGES)) eq(`TOOL-IMG-8 ${def.job} is in .pre, before every stage that uses its image`, '.pre', builds[def.job].stage);
  check('TOOL-IMG-8 VEN-CTR-1 .gitlab-ci.yml includes the template of core and the build jobs', /^include: \[[^\n]*\/core\/ci\/container-image-build\.yml[^\n]*\/\.gitlab\/image-builds\.yml[^\n]*\]$/m.test(ci));
  for (const [name, def] of Object.entries(IMAGES)) {
    const job = builds[def.job];
    eq(`TOOL-IMG-8 ${def.job} extends the template of VEN-CTR-2`, '.container-image-build', [].concat(job.extends).join(' '));
    eq(`TOOL-IMG-8 ${def.job} has the one merge-request rule that runs it only when its Dockerfile changes`, 1, job.rules.length);
    const rule = job.rules[0];
    eq(`TOOL-IMG-8 ${def.job} rule is a merge request pipeline`, '$CI_PIPELINE_SOURCE == "merge_request_event"', rule.if);
    eq(`TOOL-IMG-8 ${def.job} changes filter is its own Dockerfile directory (or file)`, def.dockerfile === 'Dockerfile.ci' ? 'Dockerfile.ci' : path.posix.dirname(def.dockerfile) + '/**/*', rule.changes.paths.join(' '));
    eq(`TOOL-IMG-8 ${def.job} compares with the default branch`, 'refs/heads/$CI_DEFAULT_BRANCH', rule.changes.compare_to);
    check(`TOOL-IMG-8 ${def.job} sets no script of its own: the template builds`, job.script === undefined);
  }
  const tpl = read('core/ci/container-image-build.yml');
  check('TOOL-IMG-8 VEN-CTR-4 the build needs no privileged container and no Docker socket', !/privileged|docker\.sock|docker:dind|services:/.test(stripComments(tpl) + stripComments(read('.gitlab/image-builds.yml'))));
  // a Dockerfile change raises the tag: the reference text in the Dockerfile headers names the discipline
  check('TOOL-IMG-7 the Dockerfile.ci header states the tag is a version number, never latest, and a bump changes every reference', /NEVER `latest`/.test(read('Dockerfile.ci')) && /raises the tag and every/.test(read('Dockerfile.ci')));
}

// ---- TOOL-IMG-11: own-job images are internal, named agent-core-own-<purpose>, built from scripts/docker/<name>/Dockerfile ---------------
const walk = (dir) => fs.readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(`${dir}/${e.name}`)) : [`${dir}/${e.name}`]));
{
  const NAME_RE = /^agent-core-own-[a-z]+(?:-[a-z]+)*$/;
  for (const purpose of OWN) {
    const name = `agent-core-own-${purpose}`;
    check(`TOOL-IMG-11 ${name} is lowercase words joined by hyphens`, NAME_RE.test(name), name);
    eq(`TOOL-IMG-11 ${name} is built from scripts/docker/<name>/Dockerfile`, `scripts/docker/${name}/Dockerfile`, IMAGES[name].dockerfile);
  }
  eq('TOOL-IMG-11 the only images without the agent-core-own- prefix are the four of TOOL-IMG-5', 'agent-core-base agent-core-ci agent-core-ui-react-native agent-core-ui-web', Object.keys(IMAGES).filter((n) => !n.startsWith('agent-core-own-')).sort().join(' '));
  // internal: no file that ships to a consumer (the layers, the portable core, the vendored tooling, bootstrap.sh) names one
  const shipped = [...walk('core'), ...walk('stack'), ...walk('tooling'), 'bootstrap.sh'];
  check('TOOL-IMG-11 the shipped files are found', shipped.length > 100, shipped.length);
  const naming = shipped.filter((rel) => /agent-core-own-/.test(read(rel)));
  eq('TOOL-IMG-11 no shipped file (core/, stack/, tooling/, bootstrap.sh) names an agent-core-own-* image', '', naming.join(' '));
  // the negative control: the scan sees a name when one is there
  check('TOOL-IMG-11 the scan matches a shipped file that names an own-job image', /agent-core-own-/.test('image: $CI_REGISTRY_IMAGE/agent-core-own-curl:1'));
}

// ---- TOOL-LCI-4: a project-owned job installs no tool and runs on the image whose tool set keeps the test's meaning -----------------------
const apkPackages = (rel) => ((stripComments(read(rel)).match(/apk add --no-cache ([^\n\\]+)/) || [, ''])[1]).trim().split(/\s+/).filter(Boolean);
const dockerFrom = (rel) => (stripComments(read(rel)).match(/^FROM (\S+)$/m) || [, ''])[1];
// the lines of a CI file outside the managed block of bootstrap.sh, comments removed
const projectOwned = (text) => stripComments(text.replace(/^# >>> agent-core managed block[\s\S]*?^# <<< agent-core managed block[^\n]*$/m, ''));
{
  const ciText = read('.gitlab-ci.yml');
  const owned = projectOwned(ciText);
  check('TOOL-LCI-4 the managed block is cut out of the project-owned text', !/instructions-drift:/.test(owned) && /tests-core:/.test(owned));
  for (const [rel, text] of [['.gitlab-ci.yml', owned], ['.gitlab/image-builds.yml', stripComments(read('.gitlab/image-builds.yml'))]]) {
    const hits = text.split('\n').filter((l) => FORBIDDEN.test(l));
    eq(`TOOL-LCI-4 ${rel}: no project-owned line installs a tool at run time`, '', hits.join(' | '));
  }
  // the negative control: a project-owned job with a run-time install is caught, a job inside the managed block is not
  check('TOOL-LCI-4 a project-owned job with an apk add is found', projectOwned('job:\n  script:\n    - apk add --no-cache curl\n').split('\n').some((l) => FORBIDDEN.test(l)));
  check('TOOL-LCI-4 a project-owned job with an npm install is found', projectOwned('job:\n  script:\n    - npm install --no-save eslint@1.0.0\n').split('\n').some((l) => FORBIDDEN.test(l)));
  check('TOOL-LCI-4 an install inside the managed block is not this rule', !projectOwned('# >>> agent-core managed block (x) >>>\njob:\n  script:\n    - apk add --no-cache git\n# <<< agent-core managed block (x) <<<\n').split('\n').some((l) => FORBIDDEN.test(l)));

  // which image each job runs on
  const jobImage = (name) => ((new RegExp(`^${name}:\\n([\\s\\S]*?)(?=^\\S)`, 'm').exec(ciText) || [, ''])[1].match(/^  image:\s*(\S+)$/m) || [, ''])[1];
  const ownRef = (purpose) => `$CI_REGISTRY_IMAGE/agent-core-own-${purpose}:${tagOf[`agent-core-own-${purpose}`]}`;
  const ciRef = `$CI_REGISTRY_IMAGE/agent-core-ci:${tagOf['agent-core-ci']}`;
  const EXPECT = {
    'tests-core': ciRef, 'contract-check': ciRef, 'check-merge-gate-legs': ciRef,
    'tests-core-coreutils': ownRef('coreutils'), 'revendor-rehearsal': ownRef('coreutils'),
    'tests-core-curl': ownRef('curl'), 'verified-tree-probe': ownRef('curl'),
    'tests-alpine': ownRef('alpine'), 'publish-release': ownRef('publish'), 'tests-eslint': ownRef('eslint'),
    'tests-readers': ownRef('parsers'),
  };
  for (const [job, image] of Object.entries(EXPECT)) eq(`TOOL-LCI-4 ${job} runs on ${image}`, image, jobImage(job));
  // no job of the repository's own CI runs on a bare public alpine or node image that it then fills at run time
  check('TOOL-LCI-4 no own job names alpine:3.20 or the node alpine image as its image', !/^\s+image:\s*(?:alpine|node):/m.test(owned), (owned.match(/^\s+image:\s*(?:alpine|node):.*$/m) || [''])[0]);

  // the tool sets keep the meaning of the tests
  const ci = apkPackages('Dockerfile.ci').sort();
  eq('TOOL-LCI-4 agent-core-ci holds bash, git and nodejs, the busybox baseline of tests-core, no coreutils and no curl', 'bash git nodejs', ci.join(' '));
  eq('TOOL-LCI-4 tests-core stays on the busybox baseline and installs nothing', '', ((/^tests-core:\n([\s\S]*?)(?=^\S)/m.exec(owned) || [, ''])[1].match(/apk|npm/) || [''])[0]);
  for (const [purpose, extra] of [['coreutils', 'coreutils'], ['curl', 'curl']]) {
    const rel = `scripts/docker/agent-core-own-${purpose}/Dockerfile`;
    eq(`TOOL-LCI-4 TOOL-IMG-11 ${rel} is the base and tools of agent-core-ci plus ${extra}`, `${dockerFrom('Dockerfile.ci')} ${[...ci, extra].sort().join(' ')}`, `${dockerFrom(rel)} ${apkPackages(rel).sort().join(' ')}`);
  }
  const alpineRel = 'scripts/docker/agent-core-own-alpine/Dockerfile';
  eq('TOOL-LCI-4 agent-core-own-alpine is bare alpine:3.20 with the five tools tests-alpine used to install', 'alpine:3.20 bash coreutils git jq nodejs', `${dockerFrom(alpineRel)} ${apkPackages(alpineRel).sort().join(' ')}`);
  const pubRel = 'scripts/docker/agent-core-own-publish/Dockerfile';
  eq('TOOL-LCI-4 agent-core-own-publish is alpine:3.20 with the four tools publish-release used to install', 'alpine:3.20 bash curl git jq', `${dockerFrom(pubRel)} ${apkPackages(pubRel).sort().join(' ')}`);
  // publish-release runs only on a release tag, so the pipeline of a merge request cannot run it: its tools are proven statically
  // (every tool its script calls is in the image) and its image by the build job of the merge request pipeline.
  const pubScript = stripComments(read('scripts/publish-release.sh'));
  for (const tool of ['git', 'curl', 'jq', 'bash']) {
    check(`TOOL-LCI-4 publish-release: the script calls ${tool}, which agent-core-own-publish holds`, (tool === 'bash' ? /^#!.*bash/.test(read('scripts/publish-release.sh')) : new RegExp(`(?:^|[\\s(|$\`])${tool}\\s`, 'm').test(pubScript)) && apkPackages(pubRel).includes(tool));
  }
  eq('TOOL-LCI-4 publish-release runs only on the release tag rule, so no merge request pipeline can run it', '$CI_COMMIT_TAG =~ /^v[0-9]+\\.[0-9]+\\.[0-9]+$/ && $CI_PROJECT_ID == "3"', (/^publish-release:\n([\s\S]*?)(?=^\S)/m.exec(ciText)[1].match(/^    - if: '(.*)'$/m) || [, ''])[1]);
  // eslint: the Node and the packages of the table, in the image
  const eslRel = 'scripts/docker/agent-core-own-eslint/Dockerfile';
  const esl = stripComments(read(eslRel));
  const table = {};
  for (const m of read('stack/angular/README.md').replace(/\r/g, '').matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) table[m[1]] = m[2];
  eq('TOOL-LCI-4 agent-core-own-eslint is the node alpine of the job it replaces with bash and coreutils', 'node:26.13.0-alpine bash coreutils', `${dockerFrom(eslRel)} ${apkPackages(eslRel).sort().join(' ')}`);
  check('TOOL-LCI-4 agent-core-own-eslint installs the versions of the README table of stack/angular', esl.includes(`npm install --no-save --no-audit --no-fund eslint@${table.eslint} eslint-plugin-boundaries@${table['eslint-plugin-boundaries']} @eslint-community/eslint-plugin-eslint-comments@${table['@eslint-community/eslint-plugin-eslint-comments']} typescript-eslint@${table['typescript-eslint (test-only)']} typescript@${table['typescript (test-only)']}`), esl);
  // ESM imports ignore NODE_PATH and walk up through ancestor node_modules directories, so the installed packages must end at /node_modules
  // (reachable from any checkout directory), whatever directory the install itself runs in; the install never runs with / as its project directory.
  const installRun = (esl.match(/^RUN npm install[\s\S]*?(?=^\S|$(?![\s\S]))/m) || [''])[0];
  check('TOOL-LCI-4 agent-core-own-eslint ends with the pinned packages at /node_modules, where the bare imports of the test resolve from the checkout', /&&\s*mv\s+node_modules\s+\/node_modules\b/.test(installRun) && /^WORKDIR \/\S+/m.test(esl.slice(0, esl.indexOf('RUN npm install'))), installRun);
}

finish('no shipped job installs a tool at run time, every job of a layer runs on its layer image through one variable whose default is the exact registry reference, the tags are version numbers equal in the build jobs and every reference, the four Dockerfiles each have one build job that runs only when it changes');
