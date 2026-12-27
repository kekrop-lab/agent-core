// tests/lib/consumer-built-images-cases.cjs — the cases of tests/consumer-built-images.test.sh (facts TOOL-IMG-5, -6, -8, -9, -12, -13, -14;
// VEN-CTR-1, -2; VEN-SYNC-6, -17; VEN-WIRE-13). The shell test runs the REAL bootstrap.sh into four scratch consumers and passes their
// directories here; this file reads what each consumer RECEIVED (its .gitlab-ci.yml with the managed block, every vendored file) and holds it
// against the rules: the managed block carries a build job for exactly the shipped images of the selected layers, every image default is the
// image of the consumer's own registry, every job on an image waits for that image's build job, the hidden template is defined once, the
// Dockerfile each build job builds is the vendored copy of the one source file, and no file the consumer receives names the instance of
// this repository as an image location. Node core only; no docker, no network.
//
// Usage: node tests/lib/consumer-built-images-cases.cjs <fixture-dir>   (holds base/, web/, rn/ and all/, each a bootstrapped consumer)

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const FIX = process.argv[2];
if (!FIX || !fs.existsSync(FIX)) {
  process.stderr.write('usage: node tests/lib/consumer-built-images-cases.cjs <fixture-dir>\n');
  process.exit(2);
}

// the three shipped images: the variable that names it, the name, its build job, the vendored Dockerfile a consumer builds and the source file
const IMAGES = {
  AGENT_CORE_BASE_IMAGE: { name: 'agent-core-base', build: 'agent-core-base-image-build', vendored: '.claude/images/agent-core-base/Dockerfile', source: 'core/images/agent-core-base/Dockerfile' },
  UI_WEB_IMAGE: { name: 'agent-core-ui-web', build: 'ui-web-image-build', vendored: '.claude/stack/ui-web/images/agent-core-ui-web/Dockerfile', source: 'stack/ui-web/images/agent-core-ui-web/Dockerfile' },
  UI_RN_IMAGE: { name: 'agent-core-ui-react-native', build: 'ui-react-native-image-build', vendored: '.claude/stack/ui-react-native/images/agent-core-ui-react-native/Dockerfile', source: 'stack/ui-react-native/images/agent-core-ui-react-native/Dockerfile' },
};
// what each fixture selected
const FIXTURES = {
  base: ['AGENT_CORE_BASE_IMAGE'],
  web: ['AGENT_CORE_BASE_IMAGE', 'UI_WEB_IMAGE'],
  rn: ['AGENT_CORE_BASE_IMAGE', 'UI_RN_IMAGE'],
  all: ['AGENT_CORE_BASE_IMAGE', 'UI_WEB_IMAGE', 'UI_RN_IMAGE'],
};
// jobs the `all` fixture must hold on each image (a subset check: a job added to a layer later is found by the dynamic scan below)
const MUST_BE_ON = {
  AGENT_CORE_BASE_IMAGE: ['instructions-drift', 'sync-instructions', 'docs-facts-check', 'docs-linked-fetch', 'docs-linked-compare', 'docs-linked-compare-release', 'requirements-change-gate', 'ui-linkage-check', 'ui-locale-check', 'ui-structure-check', 'angular-structure', 'java-verified-tree-probe', 'tooling-weakened-tests'],
  UI_WEB_IMAGE: ['ui-web-tokens', 'ui-web-stylelint', 'ui-web-icons', 'ui-web-format', 'ui-web-screenshots', 'ui-web-screenshots-release', 'ui-web-a11y', 'ui-web-a11y-release', 'ui-web-board', 'ui-web-board-release'],
  UI_RN_IMAGE: ['ui-react-native-tokens', 'ui-react-native-lint', 'ui-react-native-format', 'ui-react-native-screenshots', 'ui-react-native-screenshots-release', 'ui-react-native-a11y', 'ui-react-native-a11y-release', 'ui-react-native-board', 'ui-react-native-board-release'],
};

// TOOL-IMG-9 forbids the source repository as an image location. A documentation link into its files is not one, and the layer
// READMEs carry such links: exactly that link form is left out of the search, every other mention of the repository is reported.
const SOURCE = 'kekrop-lab/agent-core/instructions';
const DOC_LINK = `https://gitlab.com/${SOURCE}/-/blob/`;
const namesSource = (text) => text.split(DOC_LINK).join('').includes(SOURCE);
for (const [what, line, reported] of [
  ['a documentation link alone', `see [the section](${DOC_LINK}master/README.md#a-section)`, false],
  ['an image reference', `image: registry.example.invalid/${SOURCE}/agent-core-base:1`, true],
  ['a registry host with the path', `gitlab.com:5050/${SOURCE}`, true],
  ['the project page', `https://gitlab.com/${SOURCE}`, true],
  ['a line with a link and another mention', `[doc](${DOC_LINK}master/README.md) image: gitlab.com/${SOURCE}/x:1`, true],
]) eq(`TOOL-IMG-9 the filter on ${what}`, reported, namesSource(line));

const readText = (...p) => fs.readFileSync(path.join(...p), 'utf8');
// `{}` is the empty flow mapping of the seeded project hooks (`variables: {}`); the small YAML reader returns it as a string, GitLab merges it as nothing
const merge = (a, b) => {
  const out = Object.assign({}, a);
  for (const [k, raw] of Object.entries(b || {})) {
    const v = raw === '{}' ? {} : raw;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? merge(out[k], v) : v;
  }
  return out;
};
// the job as GitLab reads it: the `extends` chain merged in order (hashes deep, anything else replaced), the job's own keys last
function effective(jobs, name, seen = []) {
  if (seen.includes(name)) throw new Error(`extends loop at ${name}`);
  const job = jobs[name] || {};
  let base = {};
  for (const parent of [].concat(job.extends || [])) base = merge(base, effective(jobs, parent, [...seen, name]));
  const own = Object.assign({}, job);
  delete own.extends;
  return merge(base, own);
}
const walk = (dir, skip) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (skip(e.name, e.isDirectory())) return [];
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p, skip) : [p];
});

for (const [fixture, selected] of Object.entries(FIXTURES)) {
  const T = path.join(FIX, fixture);
  check(`${fixture}: the bootstrapped consumer is there`, fs.existsSync(path.join(T, '.gitlab-ci.yml')), T);
  const text = readText(T, '.gitlab-ci.yml');
  const jobs = yaml.parse(text);
  const wantBuild = selected.map((v) => IMAGES[v].build).sort();

  // TOOL-IMG-5, TOOL-IMG-8: a build job for exactly the shipped images of the selected layers
  const builds = Object.keys(jobs).filter((n) => !n.startsWith('.') && [].concat(jobs[n].extends || []).includes('.container-image-build')).sort();
  eq(`TOOL-IMG-5 TOOL-IMG-8 ${fixture}: the managed block has a build job for exactly the images of the selected layers`, wantBuild.join(' '), builds.join(' '));
  for (const v of Object.keys(IMAGES)) {
    if (selected.includes(v)) continue;
    check(`TOOL-IMG-5 ${fixture}: no ${IMAGES[v].name} build, name or variable anywhere in .gitlab-ci.yml (a consumer never builds or pulls an image of a layer it did not select)`,
      !text.includes(IMAGES[v].name) && !text.includes(v) && !text.includes(IMAGES[v].build));
  }

  // VEN-CTR-1: the hidden template is defined once, whether or not stack/container is selected, and has the switch the shipped jobs set
  eq(`VEN-CTR-1 ${fixture}: .container-image-build is defined exactly once`, 1, (text.match(/^\.container-image-build:/gm) || []).length);
  eq(`VEN-CTR-1 ${fixture}: stack/container was not selected and no layer copy of the template exists`, false, fs.existsSync(path.join(T, '.claude', 'stack', 'container')));
  eq(`VEN-CTR-2 ${fixture}: the template leaves the skip-if-present switch off by default`, '', (jobs['.container-image-build'].variables || {}).IMAGE_BUILD_SKIP_IF_PRESENT);

  const tagOf = {};
  for (const v of selected) {
    const img = IMAGES[v];
    const job = jobs[img.build];
    const vars = effective(jobs, img.build).variables;
    eq(`TOOL-IMG-8 ${fixture}: ${img.build} pushes to $CI_REGISTRY_IMAGE/<name>, no host`, `$CI_REGISTRY_IMAGE/${img.name}`, vars.IMAGE_BUILD_IMAGE);
    eq(`VEN-CTR-2 TOOL-IMG-13 ${fixture}: ${img.build} sets the skip-if-present switch`, '1', vars.IMAGE_BUILD_SKIP_IF_PRESENT);
    eq(`TOOL-IMG-12 ${fixture}: ${img.build} builds the Dockerfile vendored with its layer`, img.vendored, vars.IMAGE_BUILD_DOCKERFILE);
    eq(`TOOL-IMG-12 ${fixture}: ${img.build} uses the directory of the Dockerfile as the build context`, `$CI_PROJECT_DIR/${path.posix.dirname(img.vendored)}`, vars.IMAGE_BUILD_CONTEXT);
    eq(`TOOL-IMG-8 ${fixture}: ${img.build} is in .pre`, '.pre', job.stage);
    // TOOL-IMG-13: the build job exists in every pipeline a job on the image can run in, so no rule or condition may hide it
    // The one rule a build job may carry is the exclusion of a pipeline created for one on-demand job (an api pipeline that sets ONDEMAND_JOB): no job on the image runs in that pipeline either,
    // so the build is still in every pipeline a job on the image runs in. Everything else that could remove it is refused.
    const EXCLUDE = [{ if: '$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB', when: 'never' }, { when: 'on_success' }];
    check(`TOOL-IMG-13 ${fixture}: ${img.build} has no rules (but the exclusion of an on-demand API pipeline), only/except or when that could remove it from a pipeline`, (job.rules === undefined || JSON.stringify(job.rules) === JSON.stringify(EXCLUDE)) && job.only === undefined && job.except === undefined && job.when === undefined, JSON.stringify(job));
    tagOf[v] = vars.IMAGE_BUILD_TAG;
    check(`TOOL-IMG-7 ${fixture}: the tag of ${img.build} is a version number, never latest`, /^(?:[1-9][0-9]*|v[0-9]+\.[0-9]+\.[0-9]+-[1-9][0-9]*)$/.test(vars.IMAGE_BUILD_TAG), vars.IMAGE_BUILD_TAG);

    // TOOL-IMG-12: the vendored Dockerfile is the one source file (the header the stamping adds apart), so no second copy exists
    const vendoredPath = path.join(T, ...img.vendored.split('/'));
    check(`TOOL-IMG-12 ${fixture}: the consumer receives ${img.vendored}`, fs.existsSync(vendoredPath), vendoredPath);
    if (fs.existsSync(vendoredPath)) {
      const got = readText(vendoredPath).replace(/\r\n/g, '\n');
      const header = got.split('\n')[0];
      check(`TOOL-IMG-12 ${fixture}: ${img.vendored} starts with the VENDORED header`, header.startsWith('# VENDORED from agent-core@'), header);
      eq(`TOOL-IMG-12 ${fixture}: ${img.vendored} is the source file ${img.source} below its header`, readText(REPO, ...img.source.split('/')).replace(/\r\n/g, '\n'), got.slice(header.length + 1));
    }
  }

  // TOOL-IMG-6, TOOL-IMG-14: every job on an image has the default of the consumer's own registry, and waits for the build job
  const seenOn = {};
  for (const name of Object.keys(jobs)) {
    if (name.startsWith('.')) continue;
    const eff = effective(jobs, name);
    const image = typeof eff.image === 'string' ? eff.image : '';
    const v = Object.keys(IMAGES).find((x) => image === `$${x}`);
    if (v === undefined) continue;
    (seenOn[v] = seenOn[v] || []).push(name);
    const img = IMAGES[v];
    check(`TOOL-IMG-5 ${fixture}: ${name} runs on ${img.name}, an image the fixture selected`, selected.includes(v), v);
    eq(`TOOL-IMG-6 ${fixture}: ${name} defaults ${v} to the image of the consumer's own registry with the exact tag of its build job`, `$CI_REGISTRY_IMAGE/${img.name}:${tagOf[v]}`, (eff.variables || {})[v]);
    check(`TOOL-IMG-14 ${fixture}: ${name} lists ${img.build} in needs`, [].concat(eff.needs || []).map((n) => (typeof n === 'string' ? n : n.job)).includes(img.build), JSON.stringify(eff.needs));
    check(`TOOL-IMG-14 ${fixture}: the job ${img.build} that ${name} needs exists in the pipeline`, jobs[img.build] !== undefined);
  }
  for (const v of selected) {
    check(`TOOL-IMG-14 ${fixture}: some job runs on ${IMAGES[v].name}`, (seenOn[v] || []).length > 0);
  }
  // the tooling layer is always selected, so its own job is on the base image beside the generated ones (TOOL-IMG-2)
  if (fixture === 'base') eq('VEN-WIRE-13 VEN-SYNC-17 TOOL-IMG-2 base only: the two generated jobs and the job of the tooling layer are the jobs on the base image', 'instructions-drift sync-instructions tooling-weakened-tests', (seenOn.AGENT_CORE_BASE_IMAGE || []).sort().join(' '));
  if (fixture === 'all') {
    for (const [v, names] of Object.entries(MUST_BE_ON)) {
      for (const n of names) check(`VEN-SYNC-6 VEN-WIRE-13 TOOL-IMG-14 all: ${n} runs on ${IMAGES[v].name} and waits for its build job`, (seenOn[v] || []).includes(n), (seenOn[v] || []).join(' '));
    }
  }

  // TOOL-IMG-9: no file the consumer receives names the instance of this repository as an image location (nor as anything else)
  const files = walk(T, (n, isDir) => isDir && n === '.git');
  check(`TOOL-IMG-9 ${fixture}: the received files are found`, files.length > 100, files.length);
  const naming = files.filter((f) => namesSource(fs.readFileSync(f).toString('latin1'))).map((f) => path.relative(T, f).split(path.sep).join('/'));
  if (fixture !== 'all') {
    eq(`TOOL-IMG-9 ${fixture}: no file the consumer receives names kekrop-lab/agent-core/instructions`, '', naming.join(' '));
  } else {
    // stack/java documents the Maven parent POM, which lives in the package registry of this repository's project: those two files name
    // the project as the place of the parent, never as an image location, and are the only ones that may.
    eq('TOOL-IMG-9 all: no file outside the Maven documents of stack/java names kekrop-lab/agent-core/instructions', '', naming.filter((f) => !/^\.claude\/stack\/java\/(?:maven-parent|build-gates)\.md$/.test(f)).join(' '));
    for (const f of naming) {
      check(`TOOL-IMG-9 all: ${f} does not name the project as an image location`, !/CI_REGISTRY|_IMAGE|image:/.test(readText(T, ...f.split('/')).split('\n').filter(namesSource).join('\n')), f);
    }
  }
}

// TOOL-IMG-12: one Dockerfile per shipped image in this repository, at the vendored location, and none left in scripts/docker
// (the walk skips .claude: this repository's own vendored copy of the base Dockerfile is a consumer-side copy, not a second source)
{
  const dockerfiles = walk(REPO, (n, isDir) => isDir && (n === '.git' || n === 'node_modules' || n === 'worktrees' || n === '.claude')).filter((f) => path.basename(f) === 'Dockerfile').map((f) => path.relative(REPO, f).split(path.sep).join('/'));
  for (const img of Object.values(IMAGES)) {
    eq(`TOOL-IMG-12 the source tree holds exactly one Dockerfile of ${img.name}`, img.source, dockerfiles.filter((f) => path.posix.basename(path.posix.dirname(f)) === img.name).join(' '));
    check(`TOOL-IMG-12 no copy of the ${img.name} Dockerfile is left in scripts/docker`, !fs.existsSync(path.join(REPO, 'scripts', 'docker', img.name)));
  }
}

// this repository's own build jobs build the shipped images from the source path, the directory of the Dockerfile being the context
{
  const own = yaml.parse(readText(REPO, '.gitlab', 'image-builds.yml'));
  for (const [job, img] of [['build-image-base', IMAGES.AGENT_CORE_BASE_IMAGE], ['build-image-ui-web', IMAGES.UI_WEB_IMAGE], ['build-image-ui-react-native', IMAGES.UI_RN_IMAGE]]) {
    eq(`TOOL-IMG-12 ${job} builds the source path of the Dockerfile`, img.source, own[job].variables.IMAGE_BUILD_DOCKERFILE);
    eq(`TOOL-IMG-12 ${job} uses the directory of the Dockerfile as context`, `$CI_PROJECT_DIR/${path.posix.dirname(img.source)}`, own[job].variables.IMAGE_BUILD_CONTEXT);
  }
}

finish('every consumer receives a build job for exactly the shipped images of its selected layers, the defaults are the consumer\'s own registry, every job on an image waits for its build job, the template is defined once, the vendored Dockerfile is the one source file and no received file names the instance of this repository');
