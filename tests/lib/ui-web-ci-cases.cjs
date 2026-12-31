// tests/lib/ui-web-ci-cases.cjs — the cases of tests/ui-web-ci.test.sh (facts UI-WEB-16..19, UI-WEB-22,
// UI-WEB-23, UI-WEB-32..35, UI-WEB-49..51): the CI fragments of stack/ui-web are parsed (tests/lib/mini-yaml.cjs, no
// package needed), their versions are held equal to the table of the README, and the body of the two
// screenshot jobs is RUN in a fixture repository with stand-ins for npm and npx: it ends green before any
// install on an empty selection and installs, builds and compares the selected set otherwise. Also the
// Storybook preview template. Node core only; the shell is sh, as in the job.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, run, finish, pinsPlaywright } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const fx = require('./ui-web-fixture.cjs');
const { installCases } = require('./ui-install-cases.cjs');
const { decoratorOf } = require('./ui-preview-decorator.cjs');

const LAYER = path.join(fx.repo, 'stack', 'ui-web');
const read = (rel) => fs.readFileSync(path.join(LAYER, ...rel.split('/')), 'utf8');
const fragment = (name) => yaml.parseFragment(read(`ci/${name}.yml`));
const FAKE = path.join(__dirname, 'fake-renderer.cjs');

// ---- UI-WEB-22: the version table ----------------------------------------------------------------------
const readme = read('README.md');
const table = {};
{
  const section = readme.slice(readme.indexOf('## Tool versions'), readme.indexOf('## What selecting it does'));
  for (const m of section.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) if (m[1] !== 'tool' && !/^-+$/.test(m[1])) table[m[1]] = m[2];
}
eq('UI-WEB-22 UI-FMT-3 the table lists Node, Style Dictionary, stylelint, Prettier, Storybook, Playwright, @axe-core/playwright, axe-core, pnpm, Yarn and the tag of the layer image', '@axe-core/playwright|Layer image tag|Node|Playwright|Prettier|Storybook|Style Dictionary|Yarn|axe-core|pnpm|stylelint', Object.keys(table).sort().join('|'));
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;
for (const tool of ['Node', 'Style Dictionary', 'stylelint', 'Prettier', 'Storybook', 'Playwright', '@axe-core/playwright', 'axe-core', 'pnpm', 'Yarn']) {
  check(`UI-WEB-22 ${tool} has one exact version, never a range or latest`, SEMVER.test(table[tool]), table[tool]);
}
check('UI-WEB-22 TOOL-IMG-7 the layer image tag is v<recorded Playwright version>-<N>, never latest', new RegExp(`^v${table.Playwright.replace(/\./g, '\\.')}-[1-9][0-9]*$`).test(table['Layer image tag']), table['Layer image tag']);
// the default of UI_WEB_IMAGE in every fragment of the layer (TOOL-IMG-6): the registry image of this project with the table's tag
const WEB_DEFAULT = `$CI_REGISTRY_IMAGE/agent-core-ui-web:${table['Layer image tag']}`;
// TOOL-IMG-3: the Dockerfile of the image repeats the table, holds no Storybook and is built on the Playwright image of the recorded version
{
  const dockerfile = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'images', 'agent-core-ui-web', 'Dockerfile'), 'utf8').replace(/^\s*#.*$/gm, '');
  eq('TOOL-IMG-3 UI-WEB-22 the image is built on the official Playwright image of the recorded Playwright version, exact tag', `FROM mcr.microsoft.com/playwright:v${table.Playwright}-noble`, (dockerfile.match(/^FROM .*$/m) || [''])[0]);
  const pkgs = {};
  for (const m of dockerfile.matchAll(/^\s+((?:@[a-z-]+\/)?[a-z-]+)@([0-9.]+)\b/gm)) pkgs[m[1]] = m[2];
  eq('TOOL-IMG-3 UI-WEB-22 UI-WA-14 UI-FMT-3 the Dockerfile installs exactly Playwright, axe, stylelint, Prettier, Style Dictionary, pnpm and Yarn, each at the version of the table', JSON.stringify({ playwright: table.Playwright, '@axe-core/playwright': table['@axe-core/playwright'], 'axe-core': table['axe-core'], stylelint: table.stylelint, prettier: table.Prettier, 'style-dictionary': table['Style Dictionary'], pnpm: table.pnpm, yarn: table.Yarn }), JSON.stringify(pkgs));
  check('TOOL-IMG-3 UI-WEB-44 the Dockerfile holds no Storybook', !/storybook/i.test(dockerfile));
}
check('UI-WEB-22 the only place a version is stated is the table: the README names each version elsewhere only as an install command or the image', (readme.match(/\b\d+\.\d+\.\d+\b/g) || []).every((v) => Object.values(table).some((cell) => cell.includes(v))));
check('UI-WEB-22 the install commands of the README repeat the table', readme.includes(`npm install --save-dev playwright@${table.Playwright}`) && readme.includes(`npm install --save-dev style-dictionary@${table['Style Dictionary']}`) && readme.includes(`npm install --save-dev stylelint@${table.stylelint}`) && readme.includes(`npm install --save-dev prettier@${table.Prettier}`) && readme.includes(`Storybook ${table.Storybook}`));
const SD = table['Style Dictionary'];
{
  const checks = (readme.match(/Selecting it makes (\w+) CI checks/) || [])[1];
  const named = /Selecting it makes[^\n]*\n/.exec(readme)[0].match(/`ui-[a-z-]+`/g).filter((n, i, a) => a.indexOf(n) === i && !/screenshots|a11y/.test(n));
  eq('UI-WEB-23 UI-FMT-4 the README counts the blocking checks it lists', 'six', checks);
  eq('UI-WEB-23 UI-FMT-4 the README lists six blocking checks', 6, named.length);
  check('UI-WEB-7 UI-WEB-36 the README says what the first pipeline needs: tokens.css and .claude/ui-affected.json', /first pipeline is red until/.test(readme) && /ui-web-tokens\.cjs build/.test(readme) && /\.claude\/ui-affected\.json/.test(readme));
  check('UI-WEB-37 the README lists .storybook/ under globalBase', /globalBase[^\n]*\.storybook\//.test(readme));
}

// ---- UI-WEB-23: the fragments ---------------------------------------------------------------------------
eq('UI-WEB-23 UI-FMT-4 the fragments sit under ci/', 'ui-web-a11y.yml ui-web-board.yml ui-web-format.yml ui-web-icons.yml ui-web-image.yml ui-web-screenshots-ondemand.yml ui-web-screenshots.yml ui-web-stylelint.yml ui-web-tokens.yml', fs.readdirSync(path.join(LAYER, 'ci')).sort().join(' '));
{
  const tokens = fragment('ui-web-tokens');
  eq('UI-WEB-23 the tokens fragment defines the job and its defaults', '.ui-web-tokens-defaults ui-web-tokens', Object.keys(tokens).sort().join(' '));
  const job = tokens['ui-web-tokens'];
  eq('UI-WEB-23 the job extends the defaults, then the project hook', '.ui-web-tokens-defaults .ui-web-tokens-project', job.extends.join(' '));
  eq('UI-WEB-6 UI-WEB-23 TOOL-IMG-1 the tokens job installs nothing: it runs the check only (Style Dictionary is in the image)', 'node .claude/stack/ui-web/tooling/ui-web-tokens.cjs check', job.script.join(' && '));
  eq('UI-WEB-23 TOOL-IMG-3 the tokens image is the variable UI_WEB_IMAGE', '$UI_WEB_IMAGE', tokens['.ui-web-tokens-defaults'].image);
  eq('UI-WEB-35 TOOL-IMG-6 the tokens default image is the layer image with the tag of the table', WEB_DEFAULT, tokens['.ui-web-tokens-defaults'].variables.UI_WEB_IMAGE);
  const styl = fragment('ui-web-stylelint');
  eq('UI-WEB-23 the stylelint fragment defines the job and its defaults', '.ui-web-stylelint-defaults ui-web-stylelint', Object.keys(styl).sort().join(' '));
  const sjob = styl['ui-web-stylelint'];
  eq('UI-WEB-23 the stylelint job extends the defaults, then the project hook', '.ui-web-stylelint-defaults .ui-web-stylelint-project', sjob.extends.join(' '));
  eq('UI-WEB-13 UI-WEB-23 TOOL-IMG-1 the stylelint job installs nothing: it runs the runner only (stylelint is in the image)', 'node .claude/stack/ui-web/tooling/ui-web-stylelint.cjs', sjob.script.join(' && '));
  eq('UI-WEB-23 TOOL-IMG-3 the stylelint image is the variable UI_WEB_IMAGE', '$UI_WEB_IMAGE', styl['.ui-web-stylelint-defaults'].image);
  eq('UI-WEB-35 TOOL-IMG-6 the stylelint default image is the layer image with the tag of the table', WEB_DEFAULT, styl['.ui-web-stylelint-defaults'].variables.UI_WEB_IMAGE);
  const icons = fragment('ui-web-icons');
  eq('UI-WEB-59 UI-WEB-23 the icons fragment defines the job and its defaults', '.ui-web-icons-defaults ui-web-icons', Object.keys(icons).sort().join(' '));
  const ijob = icons['ui-web-icons'];
  eq('UI-WEB-59 UI-WEB-23 the icons job extends the defaults, then the project hook', '.ui-web-icons-defaults .ui-web-icons-project', ijob.extends.join(' '));
  eq('UI-WEB-59 the icons job runs check, and nothing else: no install, no browser', 'node .claude/stack/ui-web/tooling/ui-web-icons.cjs check', ijob.script.join(' && '));
  eq('UI-WEB-59 UI-WEB-23 TOOL-IMG-3 the icons image is the variable UI_WEB_IMAGE', '$UI_WEB_IMAGE', icons['.ui-web-icons-defaults'].image);
  eq('UI-WEB-35 TOOL-IMG-6 the icons default image is the layer image with the tag of the table', WEB_DEFAULT, icons['.ui-web-icons-defaults'].variables.UI_WEB_IMAGE);
  const fmt = fragment('ui-web-format');
  eq('UI-FMT-4 the format fragment defines the job and its defaults', '.ui-web-format-defaults ui-web-format', Object.keys(fmt).sort().join(' '));
  const fjob = fmt['ui-web-format'];
  eq('UI-FMT-4 the format job extends the defaults, then the project hook', '.ui-web-format-defaults .ui-web-format-project', fjob.extends.join(' '));
  eq('UI-FMT-4 UI-FMT-7 TOOL-IMG-1 the format job installs nothing: it runs prettier --check over the two globs, Prettier is in the image', 'prettier --check --ignore-unknown --no-error-on-unmatched-pattern "$UI_WEB_FORMAT_INPUT" "$UI_WEB_STYLE_INPUT"', fjob.script.join(' && '));
  eq('UI-FMT-4 TOOL-IMG-3 the format image is the variable UI_WEB_IMAGE', '$UI_WEB_IMAGE', fmt['.ui-web-format-defaults'].image);
  eq('UI-FMT-3 TOOL-IMG-6 the format default image is the layer image with the tag of the table', WEB_DEFAULT, fmt['.ui-web-format-defaults'].variables.UI_WEB_IMAGE);
  eq('UI-FMT-6 the format job waits for the image build and for nothing else', 'ui-web-image-build', fjob.needs.join(' '));
  // UI-WEB-98: no job that starts no browser runs the Playwright preflight; the format job is one of them.
  for (const [name, j] of [['ui-web-tokens', job], ['ui-web-stylelint', sjob], ['ui-web-icons', ijob], ['ui-web-format', fjob]]) {
    check(`UI-WEB-98 ${name} starts no browser and runs no preflight`, !/preflight|playwright|screenshots-job|a11y-job/i.test(j.script.join(' ')), j.script.join(' && '));
  }
  for (const [name, doc, j] of [['ui-web-tokens', tokens, job], ['ui-web-stylelint', styl, sjob], ['ui-web-icons', icons, ijob], ['ui-web-format', fmt, fjob]]) {
    eq(`UI-WEB-23 ${name} is in the verify stage`, 'verify', j.stage);
    eq(`UI-WEB-23 ${name} is interruptible`, true, j.interruptible);
    // UI-WEB-67: the job carries the input filter of a merge request and runs unfiltered everywhere else; it is still
    // blocking, with no only/except and no allow_failure. The rules themselves are evaluated in ui-web-ci-rules-cases.cjs.
    check(`UI-WEB-23 UI-WEB-67 ${name} has the merge-request input filter and one unfiltered rule for every other pipeline, no only/except or allow_failure`, Array.isArray(j.rules) && j.rules.length === 2 && 'changes' in j.rules[0] && !('changes' in j.rules[1]) && !('only' in j) && !('except' in j) && !('allow_failure' in j) && !('when' in j), Object.keys(j));
    check(`UI-WEB-23 ${name} defines no job but itself and its defaults`, Object.keys(doc).every((k) => k === name || k.startsWith('.')));
  }
}

// ---- UI-WEB-13: the generated style copies are not linted ----------------------------------------------------------
{
  const configModule = require(path.join(LAYER, 'tooling', 'stylelint.config.cjs'));
  const projectRoot = fx.project({ layer: false });
  const config = configModule.build(projectRoot);
  // The copy entry is anchored at the project root and the style directory (a relative glob would not match
  // in a consumer that extends the config); a glob metacharacter of the root is wrapped in a one-character class.
  const anchored = projectRoot.split(path.sep).join('/').replace(/[()[\]{}!@+?*|]/g, '[$&]') + '/design/style/**/*.inline.css';
  check('UI-WEB-13 UI-WEB-55 the shipped config ignores the generated *.inline.css copies, in the style directory and below', config.ignoreFiles.includes(anchored), config.ignoreFiles);
}

// ---- UI-WEB-33, UI-WEB-34, UI-WEB-35: the screenshot fragment --------------------------------------------------
{
  const doc = fragment('ui-web-screenshots');
  eq('UI-WEB-33 the screenshot fragment defines two jobs and the defaults', '.ui-web-screenshots-defaults ui-web-screenshots ui-web-screenshots-release', Object.keys(doc).sort().join(' '));
  const mr = doc['ui-web-screenshots'];
  const rel = doc['ui-web-screenshots-release'];
  const defaults = doc['.ui-web-screenshots-defaults'];
  eq('UI-WEB-23 UI-WEB-33 the merge-request job extends the defaults, then its own hook', '.ui-web-screenshots-defaults .ui-web-screenshots-project', mr.extends.join(' '));
  eq('UI-WEB-23 UI-WEB-34 the release job extends the defaults, then its own hook', '.ui-web-screenshots-defaults .ui-web-screenshots-release-project', rel.extends.join(' '));
  eq('UI-WEB-33 the merge-request job is in the verify stage', 'verify', mr.stage);
  eq('UI-WEB-33 the merge-request job is interruptible', true, mr.interruptible);
  eq('UI-WEB-33 UI-WEB-67 the merge-request job has two rules: the merge-request-event pipelines, with the input filter, and the push to the default branch', 2, mr.rules.length);
  eq('UI-WEB-33 UI-WEB-67 the first rule is the merge-request-event rule, with an input filter', '$CI_PIPELINE_SOURCE == "merge_request_event"', mr.rules[0].if);
  check('UI-WEB-67 the first rule carries the input filter and the second does not', 'changes' in mr.rules[0] && !('changes' in mr.rules[1]));
  check('UI-WEB-33 the merge-request job is blocking', !('allow_failure' in mr) && !('when' in mr));
  eq('UI-WEB-33 UI-WEB-67 the merge-request job runs the shared body in its auto mode: mr on a merge request, push on the default branch', 'sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh auto', mr.script.join(' && '));
  eq('UI-WEB-34 the release job is in the verify stage', 'verify', rel.stage);
  eq('UI-WEB-34 the release job runs the shared body in its full mode', 'sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh full', rel.script.join(' && '));
  check('UI-WEB-34 the release job is not interruptible: a release checkpoint is never cancelled for a newer pipeline', !('interruptible' in rel) || rel.interruptible !== true);
  eq('UI-WEB-34 the release job has two rules: the release branch push and the release tag push', 2, rel.rules.length);
  const [branchRule, tagRule] = rel.rules.map((r) => r.if);
  for (const rule of [branchRule, tagRule]) check('UI-WEB-34 a release rule is a push rule, never a merge request', rule.startsWith('$CI_PIPELINE_SOURCE == "push" && '), rule);
  const branchRe = new RegExp(/\$CI_COMMIT_BRANCH =~ \/(.*)\/$/.exec(branchRule)[1]);
  const tagRe = new RegExp(/\$CI_COMMIT_TAG =~ \/(.*)\/$/.exec(tagRule)[1]);
  eq('UI-WEB-34 the branch rule matches chore/release-vX.Y.Z', true, branchRe.test('chore/release-v2.19.0'));
  eq('UI-WEB-34 the branch rule matches no task branch', false, branchRe.test('task/931-stack-ui-web') || branchRe.test('chore/release-v2.19.0-x') || branchRe.test('feature/chore/release-v2.19.0') || branchRe.test('chore/release-v2.19'));
  eq('UI-WEB-34 the tag rule matches vX.Y.Z', true, tagRe.test('v2.19.0'));
  eq('UI-WEB-34 the tag rule matches no other tag', false, tagRe.test('v2.19.0-rc1') || tagRe.test('2.19.0') || tagRe.test('xv2.19.0') || tagRe.test('v2.19'));
  eq('UI-WEB-35 both jobs take their image from the variable UI_WEB_IMAGE', '$UI_WEB_IMAGE', defaults.image);
  eq('UI-WEB-35 TOOL-IMG-6 the default image is the layer image with the table\'s tag, no host literal', WEB_DEFAULT, defaults.variables.UI_WEB_IMAGE);
  check('UI-WEB-35 the default image is not latest', !/latest/.test(defaults.variables.UI_WEB_IMAGE));
  eq('UI-WEB-33 the fragment sets no default for the Storybook build command', false, 'UI_WEB_STORYBOOK_BUILD' in defaults.variables);
  eq('UI-WEB-33 UI-WEB-34 UI-WEB-68 UI-WEB-128 both jobs publish the output directory and, as a literal path, the Storybook build, whether the job passes or fails', 'always ui-web-screenshots/ storybook-static/', `${defaults.artifacts.when} ${defaults.artifacts.paths.join(' ')}`);
  check('UI-WEB-35 neither job sets its own image, so the hook can', !('image' in mr) && !('image' in rel));
  const all = Object.values(doc).map((j) => JSON.stringify(j)).join('');
  check('UI-WEB-19 no job of the layer hosts a preview: no environment, pages job, deploy or release keyword', !/"environment"|"pages"|"release"|"deploy"/.test(all) && !('pages' in doc));
  const body = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-web-screenshots-job.sh'), 'utf8');
  const crlf = body.replace(/\r?\n/g, '\r\n');
  check('UI-WEB-49 the job body holds the recorded Playwright version, and no version of a tool it no longer installs', pinsPlaywright(body, table.Playwright) && !/STORYBOOK_VERSION|PNPM_VERSION|YARN_VERSION/.test(body));
  // A Windows checkout materialises the script with CRLF: the pin must be proven there too (host-independent copy).
  check('UI-WEB-49 the pin is proven on a CRLF copy of the job body', pinsPlaywright(crlf, table.Playwright));
  check('UI-WEB-49 a CRLF copy with another version is not a pin', !pinsPlaywright(crlf.replace(`PLAYWRIGHT_VERSION=${table.Playwright}`, 'PLAYWRIGHT_VERSION=0.0.0'), table.Playwright));
  check('UI-WEB-19 the job body hosts nothing', !/\b(?:curl|wget|rsync|scp|ssh|publish|deploy)\b/.test(body.replace(/^#.*$/gm, '')));
}

// ---- UI-WEB-32, UI-WEB-33, UI-WEB-34: the body of the screenshot jobs, run -----------------------------------------
function stubs(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['npm', 'npx', 'pnpm', 'yarn']) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\n`, { mode: 0o755 });
  }
  return bin;
}
// A fixture repository with an origin: main committed and pushed, then the working branch `feature`.
function jobProject(options) {
  const o = options || {};
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  // The consumer's own Storybook, as the lockfile install provides it (UI-WEB-44): the job refuses a tree without it.
  put(root, 'node_modules/storybook/package.json', '{}');
  // The jobs never pass --renderer (UI-WEB-41): the browser-free run replaces the fixture's own copy of the
  // default renderer module instead.
  put(root, '.claude/stack/ui-web/tooling/ui-web-renderer.cjs', `module.exports = require(${JSON.stringify(FAKE)});\n`);
  // The stand-in build writes the Storybook the job then compares, as the real one does on every run: a job that is not the push to the default
  // branch removes the build when it ends (UI-WEB-128), so a build that was only in the checkout would be gone for the next run.
  fs.cpSync(path.join(root, 'storybook-static'), path.join(root, '.sb-template'), { recursive: true });
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\nmkdir -p storybook-static\ncp -r .sb-template/. storybook-static/\n');
  const origin = tmp('ui-web-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  // The install step refuses a repository without exactly one lockfile (UI-WEB-42).
  put(root, 'package-lock.json', '{}');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  return { root, origin, o };
}
function job(root, mode, env, extra) {
  const log = path.join(root, 'stub.log');
  fs.rmSync(log, { force: true });
  // Its own directory: a stub in the shared <tmp>/bin from another test must not reach this job.
  const bin = stubs(tmp('ui-web-ci-stubs'));
  const r = cp.spawnSync('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh'].concat(mode === null ? [] : [mode]), {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, UI_WEB_FAKE_LOG: path.join(root, 'fake.log'),
      UI_WEB_STORYBOOK_BUILD: 'sh tools/build.sh', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
      // The preflight (UI-WEB-49) reads the image: the default is the table's, and a CI_JOB_IMAGE of the host
      // running this test must not leak in.
      UI_WEB_IMAGE: WEB_DEFAULT, CI_JOB_IMAGE: '',
      // No token, so the search for a store of an earlier run asks no server (UI-WEB-650).
      CI_JOB_TOKEN: '',
    }, env || {}),
  });
  // The seconds of the phase line (UI-WEB-166) differ from run to run, so `stdout` holds the output without it; `raw` has every line.
  const stdout = r.stdout.split('\n').filter((l) => !/^ui-web-screenshots: phase /.test(l)).join('\n');
  return { status: r.status, stdout, raw: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '', fake: fs.existsSync(path.join(root, 'fake.log')) };
}
const EMBED_OK = 'ui-web-embed: OK (0 checked, 0 unmarked)';
const NPM_CI = 'npm ci --no-audit --no-fund';
{
  const { root } = jobProject();
  put(root, 'README.md', 'changed\n');
  fx.commitAll(root, 'docs only');
  const r = job(root, 'mr');
  eq('UI-WEB-32 an empty selection ends the job green (exit)', 0, r.status);
  eq('UI-WEB-32 an empty selection prints the skipped line and nothing else', 'ui-web-screenshots: skipped (no affected element)', r.stdout.trim());
  eq('UI-WEB-32 an empty selection installs nothing, builds no Storybook and starts no browser', '', r.calls);
  eq('UI-WEB-32 an empty selection never creates the renderer', false, r.fake);
  eq('UI-WEB-32 the element list is the artifact\'s first file', 'ui-web-screenshots: skipped (no affected element)\n', fs.readFileSync(path.join(root, 'ui-web-screenshots/elements.txt'), 'utf8'));
}
{
  const { root } = jobProject();
  put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
  fx.commitAll(root, 'card');
  const r = job(root, 'mr');
  eq('UI-WEB-33 a selected set runs and finds the absent baseline (exit 1)', 1, r.status);
  eq('UI-WEB-33 select printed the element and compare reported it', `DS-CARD\n${EMBED_OK}\nMISSING-BASELINE DS-CARD default`, r.stdout.trim());
  eq('UI-WEB-33 the job ran the lockfile install and nothing else, then built Storybook with the variable\'s command', `${NPM_CI}\nbuilt`, r.calls);
  eq('UI-WEB-33 the artifact directory holds the output of select, the element list, the (empty) screen list, the proposed baseline and the story image of the selected set only, and the store that names those two pictures (UI-WEB-648)', 'DS-CARD/default.png elements.txt screens.txt select.txt store/store.json stories/src/card/card.tsx/DS-CARD/default.png', (() => {
    const out = [];
    const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), p); else out.push(p); } };
    walk(path.join(root, 'ui-web-screenshots'), '');
    return out.sort().join(' ');
  })());
  // the Designer commits the proposed baseline, the next run is clean
  fx.copyDir(path.join(root, 'ui-web-screenshots', 'DS-CARD'), path.join(root, 'src/ui/base/controls/card/design/baselines'));
  fs.rmSync(path.join(root, 'ui-web-screenshots'), { recursive: true });
  fx.commitAll(root, 'baseline');
  const again = job(root, 'mr');
  eq('UI-WEB-33 with the baseline committed the run is clean (exit)', 0, again.status);
  eq('UI-WEB-33 with the baseline committed the run is clean (output)', `DS-CARD\n${EMBED_OK}\nui-web-screenshots: OK (2 images)`, again.stdout.trim());
  check('UI-WEB-28 the renderer is started once for the run, at the configured viewport', fs.readFileSync(path.join(root, 'fake.log'), 'utf8').includes('viewport 640x480'));
}
{
  // UI-WEB-286 UI-WEB-288: a merge request that changes only the file of a screen starts the comparison of that screen: select names it, the job
  // splits the output into the element list and the screen list, builds Storybook and compare reports the screen at the width of the viewport
  const { root } = jobProject();
  const SCREEN = 'src/features/profile/screens/home';
  // The sample and the story are two pages with no block, so SAMPLE-DRIFT (UI-WEB-305) finds no difference: the fake renderer reads the snapshots of both.
  const EMPTY = { instances: [], drift: JSON.stringify({ blocks: [], scrollWidth: 0, clientWidth: 0 }) };
  put(root, `${SCREEN}/design/samples/default.html`, `<p></p><!--drift ${JSON.stringify(EMPTY)}-->`);
  put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] });
  put(root, 'storybook-static/home--default.story.json', { ds: null, screen: SCREEN, state: 'default', color: '1,2,3', geometry: EMPTY });
  const index = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static/index.json'), 'utf8'));
  index.entries['home--default'] = { type: 'story', id: 'home--default', name: 'home', title: 'home', importPath: `./${SCREEN}/home.stories.tsx` };
  put(root, 'storybook-static/index.json', index);
  fs.rmSync(path.join(root, '.sb-template'), { recursive: true, force: true });
  fs.cpSync(path.join(root, 'storybook-static'), path.join(root, '.sb-template'), { recursive: true });
  fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
  fx.commitAll(root, 'a screen');
  const r = job(root, 'mr');
  eq('UI-WEB-286 UI-WEB-288 a change of a screen alone starts the job: the screen is selected, no element, and compare reports its missing baseline at the width of the viewport', `screen ${SCREEN}\n${EMBED_OK}\nMISSING-BASELINE ${SCREEN} default@640`, r.stdout.trim());
  eq('UI-WEB-288 the job builds Storybook for a run that selects a screen and no element', `${NPM_CI}\nbuilt`, r.calls);
  eq('UI-WEB-288 the element list of the artifact holds no screen line, the screen list holds it', `|screen ${SCREEN}\n`, `${fs.readFileSync(path.join(root, 'ui-web-screenshots/elements.txt'), 'utf8')}|${fs.readFileSync(path.join(root, 'ui-web-screenshots/screens.txt'), 'utf8')}`);
  check('UI-WEB-285 the proposed baseline of the screen is in the artifact directory', fs.existsSync(path.join(root, 'ui-web-screenshots', ...SCREEN.split('/'), 'default@640.png')));
  const full = job(root, 'full');
  eq('UI-WEB-287 the release job compares every screen and layout: the screen is in its run beside every element', true, full.stdout.includes(`screen ${SCREEN}\n`) && full.stdout.includes(`MISSING-BASELINE ${SCREEN} default@640`));
}
{
  const { root } = jobProject();
  put(root, 'design/tokens/t.json', '{"a":{"$value":"2"}}');
  fx.commitAll(root, 'token');
  const r = job(root, 'mr');
  eq('UI-WEB-31 a token change runs every element: all samples are reported', `DS-BTN\nDS-CARD\nDS-LONE\n${EMBED_OK}\nMISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default`, r.stdout.trim());
}
// UI-WEB-33: the resolution order of the Storybook build command. Each case selects DS-CARD, so the job reaches the
// build step; the stand-in npx logs the command it was given. The platform layer is a stand-in no script of stack/ui-web names.
const platformLayer = (root, name, manifest, script, label) => {
  put(root, `.claude/stack/${name}/layer.json`, manifest);
  if (script) put(root, `.claude/stack/${name}/${script}`, `#!/bin/sh\necho ${label} >> "$STUB_LOG"\n`);
};
{
  const resolve = (label, platform, explicit, expected) => {
    const { root } = jobProject();
    put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
    put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\n');
    if (platform) platformLayer(root, 'zz-platform', { storybookBuild: 'tooling/build.sh' }, 'tooling/build.sh', 'platform-build');
    fx.commitAll(root, 'card');
    const r = job(root, 'mr', { UI_WEB_STORYBOOK_BUILD: explicit });
    eq(`UI-WEB-33 ${label}`, `${NPM_CI}\n${expected}`, r.calls);
  };
  resolve('UI-WEB-577 a non-empty consumer value wins over the script of a platform layer', true, 'sh tools/build.sh', 'built');
  resolve('a non-empty consumer value is used as written without a platform layer', false, 'sh tools/build.sh', 'built');
  resolve('UI-WEB-573 UI-WEB-577 without a value the platform layer supplies its script', true, '', 'platform-build');
  resolve('UI-WEB-577 without a value and without a declaring layer the bare Storybook command runs', false, '', 'npx storybook build -o storybook-static');
}
// UI-WEB-573..577: the manifests are read by the run that builds, and a broken or doubled declaration is a refusal naming the layer.
{
  const build = (prepare, env) => {
    const { root } = jobProject();
    prepare(root);
    return job(root, 'build', Object.assign({ UI_WEB_STORYBOOK_BUILD: '' }, env || {}));
  };
  const refused = (label, prepare, message) => {
    const r = build(prepare);
    eq(`UI-WEB-574 ${label}: exit 2, nothing is built`, '2|', `${r.status}|${r.calls}`);
    eq(`UI-WEB-574 ${label}: one line naming the job, the layer and the cause`, `ui-web-screenshots: ${message}\n`, r.stderr);
  };
  const entry = (value) => (root) => platformLayer(root, 'zz-platform', value);
  const insideText = (value) => `stack/zz-platform: layer.json: "storybookBuild" must be a path inside the layer with "/" separators, got ${JSON.stringify(value)}`;
  for (const [label, value] of [['a number', 7], ['an empty string', ''], ['an absolute path', '/tmp/x.sh'], ['a drive path', 'C:/x.sh'], ['a path out of the layer', '../angular/x.sh'], ['a backslash', 'tooling\\build.sh'], ['null', null]]) {
    refused(`${label} as the value`, entry({ storybookBuild: value }), insideText(value));
  }
  refused('a path that names no file', entry({ storybookBuild: 'tooling/gone.sh' }), 'stack/zz-platform: layer.json: "storybookBuild" names no file: tooling/gone.sh');
  refused('a manifest that is no object', entry('[1]'), 'stack/zz-platform: layer.json must be a JSON object');
  {
    const r = build(entry('{ nope'));
    eq('UI-WEB-574 a manifest that is not JSON: exit 2, nothing is built', '2|', `${r.status}|${r.calls}`);
    check('UI-WEB-574 a manifest that is not JSON: one line naming the layer', /^ui-web-screenshots: stack\/zz-platform: layer\.json is not valid JSON: [^\n]+\n$/.test(r.stderr), r.stderr);
  }
  {
    const r = build((root) => {
      platformLayer(root, 'zz-platform', { storybookBuild: 'tooling/build.sh' }, 'tooling/build.sh', 'one');
      platformLayer(root, 'aa-platform', { storybookBuild: 'tooling/build.sh' }, 'tooling/build.sh', 'two');
    });
    eq('UI-WEB-575 two declaring layers: exit 2, neither script runs', '2|', `${r.status}|${r.calls}`);
    eq('UI-WEB-575 two declaring layers: one line naming both', 'ui-web-screenshots: stack/aa-platform and stack/zz-platform both declare storybookBuild; select one of the layers, or set UI_WEB_STORYBOOK_BUILD\n', r.stderr);
  }
  {
    const r = build(entry('{ nope'), { UI_WEB_STORYBOOK_BUILD: 'sh tools/build.sh' });
    eq('UI-WEB-577 a consumer value reads no manifest: a broken one is not refused', '0|built|', `${r.status}|${r.calls}|${r.stderr}`);
    const { root } = jobProject();
    platformLayer(root, 'zz-platform', '{ nope');
    const skip = job(root, 'mr', { UI_WEB_STORYBOOK_BUILD: '' });
    eq('UI-WEB-574 a run that ends before the build reads no manifest', '0||ui-affected: none\n', `${skip.status}|${skip.calls}|${skip.stderr}`);
  }
  {
    const odd = 'tooling/my build $x;.sh';
    const r = build((root) => {
      platformLayer(root, 'zz-platform', { storybookBuild: odd }, odd, 'odd-build');
      // A directory without a manifest and a manifest without the key are skipped.
      put(root, '.claude/stack/aa-none/readme.md', 'x\n');
      put(root, '.claude/stack/bb-other/layer.json', {});
    });
    eq('UI-WEB-577 the path is one argument whatever it holds; a directory without a manifest or without the key is skipped', '0|odd-build', `${r.status}|${r.calls}`);
  }
}
// UI-WEB-576: every rule with an input list of the three jobs that build Storybook names every vendored layer and no framework layer.
for (const name of ['ui-web-screenshots', 'ui-web-a11y', 'ui-web-board']) {
  const lists = Object.entries(fragment(name)).filter(([k]) => !k.startsWith('.')).flatMap(([, j]) => (j.rules || []).filter((r) => r.changes).map((r) => r.changes.paths));
  check(`UI-WEB-576 ${name}: every input list names .claude/stack/**/*`, lists.length > 0 && lists.every((p) => p.includes('.claude/stack/**/*')), JSON.stringify(lists));
  check(`UI-WEB-576 ${name}: no input list names a framework layer`, lists.every((p) => !p.some((x) => /stack\/(angular|ui-react-native)/.test(x))), JSON.stringify(lists));
}
{
  const executable = (file) => fs.readFileSync(file, 'utf8').replace(/^\s*(#|\/\/).*$/gm, '');
  const files = ['ci', 'tooling'].flatMap((d) => fs.readdirSync(path.join(LAYER, d)).map((f) => path.join(LAYER, d, f)));
  files.push(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-board-story-cache.cjs'));
  eq('UI-WEB-33 UI-WEB-577 UI-BRD-67 no executable line of the CI files, the tooling or the board cache names angular', '', files.filter((f) => /angular/i.test(executable(f))).map((f) => path.basename(f)).join(' '));
}
{
  const { root } = jobProject();
  const r = job(root, 'full');
  eq('UI-WEB-34 the full mode runs every element with no merge request variable', 1, r.status);
  eq('UI-WEB-34 the full mode selects the whole palette', 'DS-BTN\nDS-CARD\nDS-LONE', r.stdout.split('\n').slice(0, 3).join('\n'));
  const noMr = job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-34 the full mode needs no merge request target', 1, noMr.status);
  check('UI-WEB-34 the full mode fetches nothing from origin', !/fetch/.test(fs.readFileSync(path.join(fx.repo, 'stack/ui-web/tooling/ui-web-screenshots-job.sh'), 'utf8').split('full)')[1].split(';;')[0]));
  check('UI-WEB-34 only the full mode passes --release to compare, never an environment variable', (() => { const b = fs.readFileSync(path.join(fx.repo, 'stack/ui-web/tooling/ui-web-screenshots-job.sh'), 'utf8'); const full = b.split('full)')[1].split(';;')[0]; const mr = b.split('\n  mr)')[1].split(';;')[0]; return full.includes('compare_args="--release"') && !mr.includes('--release') && !/\$\{?[A-Z_]*RELEASE/.test(b.replace(/^#.*$/gm, '')); })());
  eq('UI-WEB-42 UI-WEB-44 the job of a project with a lock file installs its own dependencies (npm ci) and adds nothing on top', `${NPM_CI}\nbuilt`, job(root, 'full').calls);
  // The reproduction of the defect: a pnpm project (package.json + pnpm-lock.yaml) used to get an unlocked npm install.
  fs.rmSync(path.join(root, 'package-lock.json'));
  put(root, 'package.json', '{}');
  put(root, 'pnpm-lock.yaml', '');
  const pnpm = job(root, 'full');
  check('UI-WEB-42 a pnpm project is installed with pnpm, never with an unlocked npm install', pnpm.calls.includes('pnpm install --frozen-lockfile') && !/^npm install --no-audit --no-fund$/m.test(pnpm.calls), pnpm.calls);
  fs.rmSync(path.join(root, 'pnpm-lock.yaml'));
  const none = job(root, 'full');
  eq('UI-WEB-42 a package.json without a lock file fails the job with exit 2', 2, none.status);
  eq('UI-WEB-42 the refused job runs no install and no build', '', none.calls);
}
// ---- UI-WEB-44: a tree without Storybook is a refusal before the build, naming the package
{
  const { root } = jobProject();
  fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
  const r = job(root, 'full');
  eq('UI-WEB-44 a dependency tree without storybook is exit 2', 2, r.status);
  eq('UI-WEB-44 the refusal is one line on standard error naming storybook and saying to add it to the dependencies', 'ui-web-screenshots: the package storybook is missing from the installed dependencies; add it to the project\'s dependencies (the image carries no Storybook)', r.stderr.replace(/^ui-affected: full run\nreason: --full: requested\n/, '').trim());
  eq('UI-WEB-44 the refused job ran the lockfile install only: no add, no build', NPM_CI, r.calls);
  const withOwn = job(jobProject().root, 'full');
  check('UI-WEB-44 with storybook in the tree the job builds', withOwn.calls.endsWith('built'), withOwn.calls);
  const build = cp.spawnSync('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', 'build'], { cwd: root, encoding: 'utf8' });
  eq('UI-WEB-44 the build mode used by the accessibility jobs refuses the same way (exit)', 2, build.status);
}
// ---- UI-WEB-128: the Storybook build stays in the checkout, to be published, only on a push to the default branch
{
  const has = (root) => fs.existsSync(path.join(root, 'storybook-static', 'index.json'));
  const push = jobProject();
  job(push.root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  check('UI-WEB-128 a push run that builds and compares ends with the build in place for the artifacts', has(push.root));
  const mr = jobProject();
  job(mr.root, 'mr');
  check('UI-WEB-128 a merge request run removes the build when it ends: it publishes none', !has(mr.root) && !fs.existsSync(path.join(mr.root, 'storybook-static')));
  const full = jobProject();
  job(full.root, 'full');
  check('UI-WEB-128 the release run removes it too', !fs.existsSync(path.join(full.root, 'storybook-static')));
  const red = jobProject();
  fs.rmSync(path.join(red.root, '.claude', 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
  const failed = job(red.root, 'full');
  check('UI-WEB-128 a release run that fails removes it as well, whatever the outcome', failed.status !== 0 && !fs.existsSync(path.join(red.root, 'storybook-static')), String(failed.status));
  const pushFail = jobProject();
  fs.rmSync(path.join(pushFail.root, '.claude', 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
  const pf = job(pushFail.root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  check('UI-WEB-128 a push run whose comparison fails still leaves the build: the board job takes it either way', pf.status !== 0 && has(pushFail.root), String(pf.status));
}
// ---- UI-WEB-697: with the switch off, the build of the push to the default branch is stored without its source maps
{
  const MAP = '{"version":3,"sources":["a.ts"],"mappings":"AAAA"}';
  const withMaps = (conf) => {
    const p = jobProject();
    put(p.root, '.sb-template/assets/a.js', 'a();\n//# sourceMappingURL=a.js.map\n');
    put(p.root, '.sb-template/assets/a.js.map', MAP);
    put(p.root, '.claude/ui-web.json', conf);
    fx.commitAll(p.root, 'maps');
    return p;
  };
  const state = (root) => `${fs.existsSync(path.join(root, 'storybook-static', 'assets', 'a.js'))} ${fs.existsSync(path.join(root, 'storybook-static', 'assets', 'a.js.map'))}`;
  const lines = (r) => r.raw.split('\n').filter((l) => l.includes('source maps left out'));
  const LINE = 'ui-web-screenshots: source maps left out of the Storybook build: 1 files, 0.0 MB';
  const off = withMaps({ viewport: '640x480', storybookSourceMaps: false });
  const r = job(off.root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-697 UI-WEB-128 the push run stores the build without the map and prints the line once', JSON.stringify(['true false', [LINE]]), JSON.stringify([state(off.root), lines(r)]));
  check('UI-WEB-697 UI-WEB-681 the strip runs before compare, so the artifact limit counts the build without the maps', r.raw.indexOf(LINE) >= 0 && r.raw.indexOf(LINE) < r.raw.indexOf('MISSING-BASELINE'), r.raw);
  const kept = withMaps({ viewport: '640x480' });
  const k = job(kept.root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-697 without the key the push run changes nothing and prints no line', JSON.stringify(['true true', []]), JSON.stringify([state(kept.root), lines(k)]));
  const broken = withMaps({ viewport: '640x480', storybookSourceMaps: false });
  put(broken.root, 'tools/broken.sh', '#!/bin/sh\nmkdir -p storybook-static\ncp -r .sb-template/. storybook-static/\nexit 7\n');
  const f = job(broken.root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '', UI_WEB_STORYBOOK_BUILD: 'sh tools/broken.sh' });
  eq('UI-WEB-697 what a failed build left over is stored without the map, and the status stays that of the build', JSON.stringify([7, 'true false', [LINE]]), JSON.stringify([f.status, state(broken.root), lines(f)]));
}
// ---- UI-WEB-129: the marker of a default-branch run that builds no Storybook because nothing needs comparing
{
  const { root } = jobProject();
  fs.rmSync(path.join(root, 'src'), { recursive: true, force: true });
  fx.commitAll(root, 'no element yet');
  const marker = path.join(root, 'ui-web-screenshots', 'no-storybook.txt');
  const r = job(root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-129 UI-WEB-32 a push run of a project with no element succeeds, installs nothing and builds no Storybook', JSON.stringify([0, '']), JSON.stringify([r.status, r.calls]));
  check('UI-WEB-129 it writes no-storybook.txt into its output directory, the first line naming the reason', fs.existsSync(marker) && /^no Storybook was built: no element needs comparing \(the select step printed: ui-web-screenshots: skipped \(no affected element\)\)\n$/.test(fs.readFileSync(marker, 'utf8')), fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : 'absent');
  const auto = jobProject();
  fs.rmSync(path.join(auto.root, 'src'), { recursive: true, force: true });
  fx.commitAll(auto.root, 'no element yet');
  job(auto.root, 'auto', { CI_PIPELINE_SOURCE: 'push', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  check('UI-WEB-129 the auto mode of a push pipeline writes it too', fs.existsSync(path.join(auto.root, 'ui-web-screenshots', 'no-storybook.txt')));
  const mr = jobProject();
  put(mr.root, 'README.md', 'changed\n');
  fx.commitAll(mr.root, 'docs only');
  job(mr.root, 'mr');
  check('UI-WEB-129 a merge request run that selects nothing writes no marker', !fs.existsSync(path.join(mr.root, 'ui-web-screenshots', 'no-storybook.txt')));
  const full = jobProject();
  fs.rmSync(path.join(full.root, 'src'), { recursive: true, force: true });
  fx.commitAll(full.root, 'no element yet');
  job(full.root, 'full');
  check('UI-WEB-129 the release run writes no marker', !fs.existsSync(path.join(full.root, 'ui-web-screenshots', 'no-storybook.txt')));
  const built = jobProject();
  job(built.root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  check('UI-WEB-129 a run that built Storybook writes no marker', !fs.existsSync(path.join(built.root, 'ui-web-screenshots', 'no-storybook.txt')));
  const noStorybook = jobProject();
  fs.rmSync(path.join(noStorybook.root, 'node_modules'), { recursive: true });
  const failed = job(noStorybook.root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  check('UI-WEB-129 UI-BRD-57 a run whose Storybook build was expected and failed writes no marker', failed.status === 2 && !fs.existsSync(path.join(noStorybook.root, 'ui-web-screenshots', 'no-storybook.txt')));
}
// ---- UI-WEB-165, UI-WEB-166: the check of the instances in the samples is the first step of the screenshot job, before the install and the Storybook build ---------
// The stand-in of ui-web-embed.cjs logs the arguments it was given, prints one line and exits with $STUB_EMBED_RC, so the order of the
// steps, the arguments of each mode and the exit rule are visible without a browser; the real script is run in the cases that follow.
const EMBED_STANDIN = "require('fs').appendFileSync(process.env.STUB_LOG, `embed ${process.argv.slice(2).join(' ')}\\n`);\nprocess.stdout.write('STAND-IN embed line\\n');\nprocess.exitCode = Number(process.env.STUB_EMBED_RC || 0);\n";
const EMBED_REL = '.claude/stack/ui-web/tooling/ui-web-embed.cjs';
const PHASE_RE = /^ui-web-screenshots: phase embed-check \d+s$/;
{
  const { root } = jobProject();
  put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
  fx.commitAll(root, 'card');
  job(root, 'mr');
  fx.copyDir(path.join(root, 'ui-web-screenshots', 'DS-CARD'), path.join(root, 'src/ui/base/controls/card/design/baselines'));
  fs.rmSync(path.join(root, 'ui-web-screenshots'), { recursive: true });
  fx.commitAll(root, 'baseline');
  // The stand-in is left untracked: the selection reads the committed diff only.
  put(root, EMBED_REL, EMBED_STANDIN);
  const lines = (r) => r.raw.trim().split('\n');
  const ok = job(root, 'mr');
  eq('UI-WEB-165 a clean check and a clean compare end the job green', 0, ok.status);
  eq('UI-WEB-165 UI-WEB-166 the merge request mode runs the check first, with the element list of the run and no Storybook argument, before the install and the build', `embed check --elements ui-web-screenshots/elements.txt\n${NPM_CI}\nbuilt`, ok.calls);
  eq('UI-WEB-165 the check runs before compare: its lines come before compare\'s', 'DS-CARD|STAND-IN embed line|PHASE|ui-web-screenshots: OK (2 images)', lines(ok).map((l) => (PHASE_RE.test(l) ? 'PHASE' : l)).join('|'));
  eq('UI-WEB-166 the job prints one phase line with the whole seconds of the check', 1, lines(ok).filter((l) => PHASE_RE.test(l)).length);
  const driftOnly = job(root, 'mr', { STUB_EMBED_RC: '1' });
  eq('UI-WEB-165 a finding of the check fails the job', 1, driftOnly.status);
  eq('UI-WEB-165 compare runs after a finding of the check, so one run reports both', 'DS-CARD|STAND-IN embed line|PHASE|ui-web-screenshots: OK (2 images)', lines(driftOnly).map((l) => (PHASE_RE.test(l) ? 'PHASE' : l)).join('|'));
  fs.rmSync(path.join(root, 'fake.log'), { force: true });
  const bad = job(root, 'mr', { STUB_EMBED_RC: '2' });
  eq('UI-WEB-165 exit 2 of the check is exit 2 of the job', 2, bad.status);
  eq('UI-WEB-165 and the job ends at once: nothing is installed, no Storybook is built, no renderer is created, no OK line', '0 false embed check --elements ui-web-screenshots/elements.txt', `${bad.stdout.includes('OK (') ? 1 : 0} ${bad.fake} ${bad.calls}`);
  // Any status but 0 and 1 ends the job at once with that status: 3 is an unexpected exception (UI-WEB-613).
  for (const rc of ['3', '70']) {
    fs.rmSync(path.join(root, 'fake.log'), { force: true });
    const crashed = job(root, 'mr', { STUB_EMBED_RC: rc });
    eq(`UI-WEB-165 UI-WEB-613 exit ${rc} of the check is exit ${rc} of the job, before the install and the build`, `${rc} false embed check --elements ui-web-screenshots/elements.txt`, `${crashed.status} ${crashed.fake} ${crashed.calls}`);
  }
  const failedCheck = job(root, 'mr', { STUB_EMBED_RC: '1' });
  eq('UI-WEB-165 a finding of the check (exit 1) does not stop the install and the build: one run reports both', `embed check --elements ui-web-screenshots/elements.txt\n${NPM_CI}\nbuilt`, failedCheck.calls);
  fs.rmSync(path.join(root, 'src/ui/base/controls/card/design/baselines'), { recursive: true });
  const mismatchOnly = job(root, 'mr');
  eq('UI-WEB-165 a finding of compare alone fails the job', 1, mismatchOnly.status);
  eq('UI-WEB-165 and its line follows the line of the check', 'DS-CARD|STAND-IN embed line|PHASE|MISSING-BASELINE DS-CARD default', lines(mismatchOnly).map((l) => (PHASE_RE.test(l) ? 'PHASE' : l)).join('|'));
  const both = job(root, 'mr', { STUB_EMBED_RC: '1' });
  eq('UI-WEB-165 a finding of both is exit 1', 1, both.status);
  // push and release
  eq('UI-WEB-165 the push mode runs the check with no --elements and no --release', 'embed check', job(root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).calls.split('\n')[0]);
  eq('UI-WEB-165 UI-WEB-164 the release mode runs it with --release and no --elements', 'embed check --release', job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).calls.split('\n')[0]);
  eq('UI-WEB-165 the auto mode on a merge request pipeline is the merge request mode', 'embed check --elements ui-web-screenshots/elements.txt', job(root, 'auto', { CI_PIPELINE_SOURCE: 'merge_request_event' }).calls.split('\n')[0]);
  const pre = job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '', UI_WEB_IMAGE: 'x/playwright:v1.0.0' });
  eq('UI-WEB-165 a failed preflight runs no check', 2, pre.status);
  eq('UI-WEB-165 and nothing else', '', pre.calls);
}
{
  const { root } = jobProject();
  put(root, 'README.md', 'changed\n');
  fx.commitAll(root, 'docs only');
  put(root, EMBED_REL, EMBED_STANDIN);
  const r = job(root, 'mr');
  eq('UI-WEB-165 a run that ends at once for lack of an element runs no check', '', r.calls);
  eq('UI-WEB-166 and prints no phase line', false, r.raw.includes('phase embed-check'));
}
// the real script inside the job: a drifted copy in a sample is a line of the job log and fails the job; only the copies of the listed elements are judged in a merge
// request run, every copy in the push run
{
  const { root } = jobProject();
  const CARD_SAMPLE = 'src/ui/base/controls/card/design/samples/default.html';
  put(root, CARD_SAMPLE, '<!doctype html><p>outside</p><div data-ds="DS-CARD@1" data-fake="0,255,0">default<div data-ds="DS-BTN@1" data-fake="255,0,0" data-ds-state="default">stale</div><div data-ds="DS-LONE@1" data-fake="0,0,255" data-ds-state="default">stale</div></div>\n');
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 2;\n');
  fx.commitAll(root, 'btn changed');
  const drift = `EMBED-DRIFT ${CARD_SAMPLE}:1 DS-BTN default`;
  const missing = `EMBED-DRIFT ${CARD_SAMPLE}:1 DS-LONE default`;
  const mr = job(root, 'mr');
  eq('UI-WEB-165 the merge request run reports a drifted instance of a listed element, by file, line, element and state', true, mr.stdout.split('\n').includes(drift));
  eq('UI-WEB-163 UI-WEB-165 and judges no instance of an element that is neither in the element list of the run nor embeds one of its elements', false, mr.stdout.split('\n').includes(missing));
  eq('UI-WEB-165 the job fails on it', 1, mr.status);
  const push = job(root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-165 the push run judges every instance: the instance of the element no change touched is found too', true, push.stdout.split('\n').includes(missing) && push.stdout.split('\n').includes(drift));
  eq('UI-WEB-165 the check lines come before the lines of compare', true, push.stdout.indexOf(drift) < push.stdout.indexOf('MISSING-BASELINE'));
  eq('UI-WEB-169 the check wrote no sample', true, fs.readFileSync(path.join(root, CARD_SAMPLE), 'utf8').includes('>stale</div>'));
}
// ---- UI-WEB-67: the push to the default branch runs the whole palette without --release; auto follows the pipeline source
{
  const { root } = jobProject();
  const r = job(root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-67 the push mode selects the whole palette, with no merge request variable', 'DS-BTN\nDS-CARD\nDS-LONE', r.stdout.split('\n').slice(0, 3).join('\n'));
  eq('UI-WEB-67 the push mode installs and builds like the full mode', `${NPM_CI}\nbuilt`, r.calls);
  const body = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-web-screenshots-job.sh'), 'utf8');
  const pushMode = body.split('\n  push)')[1].split(';;')[0];
  check('UI-WEB-67 the push mode never passes --release to compare, and fetches nothing from origin', pushMode.includes('compare_args=""') && !pushMode.includes('--release') && !/fetch/.test(pushMode));
  // The release-only strictness (the --release flag) is the one difference from the full mode: the check above reads it
  // from the mode body, the only place the flag can come from.
  const auto = job(root, 'auto', { CI_PIPELINE_SOURCE: 'push', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-67 the auto mode on a push pipeline is the push mode', r.stdout, auto.stdout);
  eq('UI-WEB-67 the auto mode on a push pipeline needs no merge request target', r.status, auto.status);
}
{
  const { root } = jobProject();
  put(root, 'README.md', 'changed\n');
  fx.commitAll(root, 'docs only');
  const auto = job(root, 'auto', { CI_PIPELINE_SOURCE: 'merge_request_event' });
  eq('UI-WEB-67 the auto mode on a merge request pipeline is the mr mode: a documentation change selects nothing', 'ui-web-screenshots: skipped (no affected element)', auto.stdout.trim());
  eq('UI-WEB-67 the auto mode on a merge request pipeline still needs the merge request target', 1, job(root, 'auto', { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
}
{
  const { root } = jobProject();
  eq('UI-WEB-33 the mr mode needs the target branch of the merge request (exit)', 1, job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
  check('UI-WEB-33 the mr mode needs the target branch of the merge request (message)', job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).stderr.includes('CI_MERGE_REQUEST_TARGET_BRANCH_NAME'));
  check('UI-WEB-33 a target branch origin does not have fails the job', job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'nope' }).status !== 0);
  eq('UI-WEB-33 no mode is a usage error', 2, job(root, null).status);
  eq('UI-WEB-33 an unknown mode is a usage error', 2, job(root, 'both').status);
}
{
  // A shallow clone is completed first: the three-dot diff needs the merge base.
  const { root, origin } = jobProject();
  put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 2;\n");
  fx.commitAll(root, 'card');
  fx.git(root, 'push', '-q', 'origin', 'feature');
  const shallow = tmp('ui-web-shallow');
  const dir = path.join(shallow, 'work');
  cp.spawnSync('git', ['clone', '-q', '--depth', '1', '--branch', 'feature', pathToFileURL(origin).href, dir], { encoding: 'utf8' });
  check('UI-WEB-33 the fixture clone is shallow', fx.git(dir, 'rev-parse', '--is-shallow-repository').trim() === 'true');
  const r = job(dir, 'mr');
  eq('UI-WEB-33 a shallow clone selects the same set once completed (output starts with the element)', 'DS-CARD', r.stdout.split('\n')[0]);
  eq('UI-WEB-33 the clone is no longer shallow', 'false', fx.git(dir, 'rev-parse', '--is-shallow-repository').trim());
}

// ---- UI-WEB-42, UI-WEB-43, UI-WEB-44: the install step alone, with stand-ins for npm, pnpm and yarn ---------------------
const JOB = path.join(LAYER, 'tooling', 'ui-web-screenshots-job.sh');
installCases({
  check, eq, tmp, put, table, body: fs.readFileSync(JOB, 'utf8'), script: JOB, label: 'ui-web-screenshots', envVar: 'UI_WEB_INSTALL',
  facts: { lock: 'UI-WEB-42', override: 'UI-WEB-43', pinned: 'UI-WEB-44', table: 'UI-WEB-22' },
});
check('UI-WEB-43 the README documents UI_WEB_INSTALL', /UI_WEB_INSTALL/.test(readme) && /replaces the whole install command/.test(readme));
check('UI-WEB-43 the fragment header names UI_WEB_INSTALL', /UI_WEB_INSTALL/.test(read('ci/ui-web-screenshots.yml')));

// ---- UI-WEB-49, UI-WEB-50, UI-WEB-51: the Playwright image/package version preflight -----------------------------------
{
  const { root } = jobProject();
  const MISMATCH = (img, v, variable = 'UI_WEB_IMAGE') => `ui-web-screenshots: Playwright image version ${v} does not match playwright package version ${table.Playwright}; ${variable} chose the image ${img}`;
  const UNREADABLE = (img, variable = 'UI_WEB_IMAGE') => `ui-web-screenshots: no Playwright version can be read from the tag of the image ${img} chosen by ${variable}; use a tag of the form v<X.Y.Z> or v<X.Y.Z>-<suffix>`;
  const pre = (env) => job(root, 'preflight', env);
  const other = 'mcr.microsoft.com/playwright:v1.0.0-noble';
  const m = pre({ UI_WEB_IMAGE: other });
  eq('UI-WEB-50 a mismatch exits 2', 2, m.status);
  const board = pre({ UI_WEB_IMAGE: other, UI_WEB_JOB_LABEL: 'ui-web-board' });
  eq('UI-WEB-124 UI-WEB-50 the preflight of the board job prints its mismatch line under the label ui-web-board and exits 2', JSON.stringify([2, MISMATCH(other, '1.0.0').replace(/^ui-web-screenshots:/, 'ui-web-board:'), '']), JSON.stringify([board.status, board.stderr.trim(), board.stdout]));
  const boardBad = pre({ UI_WEB_IMAGE: 'x/playwright:latest', UI_WEB_JOB_LABEL: 'ui-web-board' });
  eq('UI-WEB-124 UI-WEB-50 the unreadable-tag line of the board job carries its label too', UNREADABLE('x/playwright:latest').replace(/^ui-web-screenshots:/, 'ui-web-board:'), boardBad.stderr.trim());
  eq('UI-WEB-124 UI-WEB-50 with no label set the line keeps the name of the screenshot job', MISMATCH(other, '1.0.0'), pre({ UI_WEB_IMAGE: other, UI_WEB_JOB_LABEL: '' }).stderr.trim());
  eq('UI-WEB-50 a mismatch writes exactly the one line naming both versions and the image', MISMATCH(other, '1.0.0'), m.stderr.trim());
  eq('UI-WEB-50 a mismatch prints nothing on standard output', '', m.stdout);
  const eqv = pre({});
  eq('UI-WEB-49 equal versions pass the preflight (exit)', 0, eqv.status);
  eq('UI-WEB-49 equal versions print nothing', '', eqv.stdout + eqv.stderr);
  eq('UI-WEB-49 the preflight mode installs nothing', '', eqv.calls);
  const suffixed = pre({ UI_WEB_IMAGE: `mcr.microsoft.com/playwright:v${table.Playwright}-jammy` });
  eq('UI-WEB-49 a tag v<X.Y.Z>-<suffix> is parsed (equal passes)', 0, suffixed.status);
  const suffixedBad = 'mcr.microsoft.com/playwright:v1.2.3-jammy';
  eq('UI-WEB-49 a tag v<X.Y.Z>-<suffix> is parsed (the suffix is not part of the version)', MISMATCH(suffixedBad, '1.2.3'), pre({ UI_WEB_IMAGE: suffixedBad }).stderr.trim());
  const plain = `mcr.microsoft.com/playwright:v${table.Playwright}`;
  eq('UI-WEB-49 a tag v<X.Y.Z> without a suffix passes', 0, pre({ UI_WEB_IMAGE: plain }).status);
  const port = `registry.example:5000/pw/playwright:v${table.Playwright}-noble`;
  eq('UI-WEB-49 a registry port is not read as a tag', 0, pre({ UI_WEB_IMAGE: port }).status);
  for (const bad of ['mcr.microsoft.com/playwright:latest', 'mcr.microsoft.com/playwright@sha256:' + 'a'.repeat(64), 'mcr.microsoft.com/playwright', 'mcr.microsoft.com/playwright:1.64.1', 'mcr.microsoft.com/playwright:v1.64', 'mcr.microsoft.com/playwright:v1.64.1.2-noble', 'mcr.microsoft.com/playwright:v1.64.x', 'mcr.microsoft.com/playwright:v1.2-1.2.3', 'mcr.microsoft.com/playwright:v1.2-1.64.1', '']) {
    const r = pre({ UI_WEB_IMAGE: bad });
    eq(`UI-WEB-50 the unreadable image '${bad}' exits 2`, 2, r.status);
    eq(`UI-WEB-50 the unreadable image '${bad}' writes the unreadable-tag line`, UNREADABLE(bad), r.stderr.trim());
  }
  // CI_JOB_IMAGE wins; UI_WEB_IMAGE is the fallback only when it is not set.
  const viaJob = pre({ CI_JOB_IMAGE: other, UI_WEB_IMAGE: WEB_DEFAULT });
  eq('UI-WEB-49 UI-WEB-50 CI_JOB_IMAGE is read before UI_WEB_IMAGE, and the mismatch line names CI_JOB_IMAGE', MISMATCH(other, '1.0.0', 'CI_JOB_IMAGE'), viaJob.stderr.trim());
  const jobBad = 'x/playwright:latest';
  eq('UI-WEB-50 the unreadable-tag line names CI_JOB_IMAGE when it was read', UNREADABLE(jobBad, 'CI_JOB_IMAGE'), pre({ CI_JOB_IMAGE: jobBad }).stderr.trim());
  eq('UI-WEB-50 the unreadable-tag line names UI_WEB_IMAGE when CI_JOB_IMAGE is not set', UNREADABLE(jobBad), pre({ UI_WEB_IMAGE: jobBad }).stderr.trim());
  eq('UI-WEB-49 with CI_JOB_IMAGE unset the preflight falls back to UI_WEB_IMAGE', MISMATCH(other, '1.0.0'), pre({ CI_JOB_IMAGE: '', UI_WEB_IMAGE: other }).stderr.trim());
  // Both modes run it first: nothing is fetched, selected, installed or built after a refusal.
  for (const mode of ['mr', 'full']) {
    const r = job(root, mode, { UI_WEB_IMAGE: other });
    eq(`UI-WEB-49 the ${mode} mode refuses a mismatch (exit)`, 2, r.status);
    eq(`UI-WEB-50 the ${mode} mode writes the mismatch line`, MISMATCH(other, '1.0.0'), r.stderr.trim());
    eq(`UI-WEB-49 the ${mode} mode installs and builds nothing after a refusal`, '', r.calls);
    eq(`UI-WEB-49 the ${mode} mode creates no artifact directory after a refusal`, false, fs.existsSync(path.join(root, 'ui-web-screenshots')));
    eq(`UI-WEB-50 the ${mode} mode refuses an unreadable tag (exit)`, 2, job(root, mode, { UI_WEB_IMAGE: 'x/playwright:latest' }).status);
  }
  // The preflight runs before the fetch: a mr run with an unusable target branch still ends on the preflight.
  eq('UI-WEB-49 the mr preflight runs before the target branch is looked at', 2, job(root, 'mr', { UI_WEB_IMAGE: other, CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
  check('UI-WEB-49 the usage line names the preflight mode', job(root, null).stderr.includes('preflight'));
  check('UI-WEB-51 the README states that the table lists the tested versions', /the versions this layer was tested with/.test(readme));
  check('UI-WEB-51 the README states that the Node and pnpm pins of the consumer take precedence and a difference is not an error', /Node and pnpm pins/.test(readme) && /take precedence over the table/.test(readme) && /is not an error/.test(readme));
  check('UI-WEB-51 the README lists the image tags of the hooks and UI_WEB_INSTALL as the pins, and not package.json', /Node and pnpm pins \(the image tags you set in the project hooks of the jobs, your `UI_WEB_INSTALL`\)/.test(readme) && !/pins[^.]*package\.json/.test(readme));
  check('UI-WEB-51 the README statement sits next to the version table', readme.indexOf('| Layer image tag |') < readme.indexOf('the versions this layer was tested with') && readme.indexOf('the versions this layer was tested with') < readme.indexOf('Every job of the layer runs on the layer image'));
}

// ---- UI-WEB-69 to UI-WEB-73: the ownership rules of style.md#ownership and the preview templates ----------------------
{
  const style = read('style.md');
  const ownership = style.slice(style.indexOf('<!-- id: ownership -->'), style.indexOf('<!-- id: rules -->'));
  check('UI-WEB-69 the ownership section is found', ownership.length > 100 && ownership.includes('## 1. Who owns what'));
  check('UI-WEB-69 each element has a stylesheet of its own, written only by the Designer and named by the styles pointer', /each element has a stylesheet of its own, written only by the Designer, lying in the `design\/` subfolder of its folder and named by the `styles` pointer of the element spec/.test(ownership));
  check('UI-WEB-69 a stylesheet belongs to exactly one element', /A stylesheet belongs to exactly one element/.test(ownership));
  check('UI-WEB-70 an element stylesheet styles only the markup under its own root and never reaches into another element', /styles only the markup under the root of that element/.test(ownership) && /never reaches into the markup of another element/.test(ownership));
  check('UI-WEB-71 the component links exactly the stylesheets its spec names in the way and with the style scoping its platform layer prescribes, no CSS of its own, naming no framework', /links exactly the stylesheet or stylesheets its spec names, in the way and with the style scoping its platform layer prescribes, and writes no CSS of its own/.test(ownership) && !/styleUrl|ViewEncapsulation|[Aa]ngular/.test(ownership));
  check('UI-WEB-70 the root may sit on the host element and projected content is styled under the root', /content projected into it such as `\.panel-body p`/.test(ownership) && /host: \{ 'data-ds': '<ID>', class \}/.test(ownership));
  check('UI-WEB-72 a mockup and a sample link the .inline.css copies of the element stylesheets, generated from the files the components link', /A mockup and a sample link the `\.inline\.css` copies of the element stylesheets, generated from the same files the components link/.test(ownership) && !/the element stylesheets, the same files the components link, or their/.test(ownership));
  check('UI-WEB-73 the global stylesheets are only the tokens, the fonts and a small base; tokens stay under the tokens key, fonts and base under globalBase, no second list', /global stylesheets are only the tokens \(`tokens\.css`\), the self-hosted fonts and a small base/.test(ownership) && /The tokens stay under the existing `tokens` key \(`tokens\.css`\)/.test(ownership) && /the self-hosted fonts and the small base are named under `globalBase` of `\.claude\/ui-affected\.json`/.test(ownership) && /no second list of global stylesheets exists/.test(ownership) && /`globalBase` never lists a stylesheet of a palette element/.test(ownership));
  check('UI-WEB-215 UI-WEB-73 the one rule the small base may hold on a palette element is a host-box rule, keyed on the host tag plus the root class through a child combinator, box and layout properties only, never paint', /the small base may hold is a host-box rule: when the `data-ds` root of an element is an inner element/.test(ownership) && /lives in the global base stylesheet declared under `globalBase`/.test(ownership) && /keyed on the host tag plus the element's own root class through a child combinator, `<host-tag>:has\(> \.<root class>\)`/.test(ownership) && /never on a bare host tag/.test(ownership) && /sets only box and layout properties of the host \(size limits such as `min-width`, flex or grid item properties, `display`\) and never paint \(colour, border, font, shadow\); paint stays in the element's own stylesheet/.test(ownership));
  // UI-WEB-73 reuses the declaration of UI-WEB-37 and adds no key: the config of the layer accepts exactly the six documented keys (UI-WEB-3).
  {
    const cfgMod = require(path.join(LAYER, 'tooling', 'ui-web-config.cjs'));
    eq('UI-WEB-73 UI-WEB-3 the web config holds exactly the six documented keys (no key for a list of global stylesheets, none for the baselines)', 'channelTolerance pixelTolerance screens style tokens viewport', Object.keys(cfgMod.loadConfig(tmp('ui-web-config-keys'))).sort().join(' '));
    const withKey = tmp('ui-web-config-extra');
    put(withKey, '.claude/ui-web.json', '{"globalStylesheets": ["design/style/base.css"]}');
    let refused = '';
    try { cfgMod.loadConfig(withKey); } catch (e) { refused = e instanceof cfgMod.ConfigError ? e.message : 'other: ' + e.message; }
    check('UI-WEB-73 UI-WEB-3 a key naming a second list of global stylesheets is refused, naming the key', refused.includes('"globalStylesheets"'), refused);
  }
  check('UI-WEB-73 no sentence of the web layer requires every style layer file to be global or imported by the preview', !/list the style layer files in it/.test(readme) && !/then the style layer files/.test(style));
  const ui = fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'palette.md'), 'utf8');
  check('UI-LAY-2 the platform-neutral palette says a component writes no styles of its own and uses the Designer\'s', /A component writes no styles of its own: it uses the Designer's\./.test(ui) && !/never carries styles of its own/.test(ui));
  const preview = read('templates/storybook-preview.ts');
  check('UI-WEB-73 the preview template names the global stylesheets and says the components link their own', /global stylesheets only/.test(preview) && /the components link their own/.test(preview));
}

// ---- UI-WEB-16, UI-WEB-17, UI-WEB-18: the Storybook preview template -----------------------------------------------
{
  const text = read('templates/storybook-preview.ts');
  const imports = [...text.matchAll(/^import ['"]([^'"]+)['"];$/gm)].map((m) => m[1]);
  eq('UI-WEB-16 the first import is the token CSS of the style directory', '../design/style/tokens.css', imports[0]);
  eq('UI-WEB-16 UI-WEB-73 the global stylesheets follow the token CSS (the only other CSS is a commented example)', true, !imports.slice(1).some((i) => i.endsWith('.css')) && /^\/\/ import '\.\.\/design\/style\/base\.css';$/m.test(text));
  check('UI-WEB-16 UI-WEB-73 the global stylesheet imports come after the token CSS', text.indexOf('tokens.css') < text.indexOf('base.css'));
  eq('UI-WEB-17 the preview loads the pseudo-locale script of stack/ui itself', '../.claude/stack/ui/tooling/ui-pseudo-locale.js', imports[1]);
  eq('UI-WEB-17 the layer holds no copy of the pseudo-locale script', false, fs.existsSync(path.join(LAYER, 'tooling', 'ui-pseudo-locale.js')) || fs.existsSync(path.join(LAYER, 'templates', 'ui-pseudo-locale.js')));
  check('UI-WEB-17 the script at that path exists in stack/ui', fs.existsSync(path.join(fx.repo, 'stack/ui/tooling/ui-pseudo-locale.js')));
  check('UI-WEB-17 the preview never switches the pseudo-locale on', !/pseudoLocale\s*\.\s*(?:enable|toggle)/.test(text));
  check('UI-WEB-18 UI-WEB-123 the decorator reads the story parameters and writes the three attributes of the body', text.includes('context.parameters') && ["'data-ui-web-ds'", "'data-ui-web-screen'", "'data-ui-web-state'"].every((a) => text.includes(a)) && text.includes('setAttribute') && text.includes('removeAttribute'));
  check('UI-WEB-18 the template exports the decorators', /export const decorators = \[/.test(text) && /export default \{ decorators \}/.test(text));
  const renderer = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-web-renderer.cjs'), 'utf8');
  check('UI-WEB-18 UI-WEB-123 the renderer reads the same three attributes', ["'data-ui-web-ds'", "'data-ui-web-screen'", "'data-ui-web-state'"].every((a) => renderer.includes(a)));
  check('UI-WEB-123 the comment of the template tells a consumer to name the entity path as `screen` for a screen or a layout, and to keep `ds` for an element', /`screen`/.test(text) && /entity path/.test(text) && /no baseline|never compared with a baseline/.test(text));
  check('UI-WEB-17 the screenshot renderer never enables the pseudo-locale', !/pseudoLocale/.test(renderer));
  const sb = fs.readFileSync(path.join(LAYER, 'ci', 'ui-web-screenshots.yml'), 'utf8');
  check('UI-WEB-17 the screenshot jobs say the pseudo-locale is off', /pseudo-locale off/.test(read('style.md')) && !/--pseudo/.test(sb));
}

// ---- UI-WEB-123, UI-WEB-18, UI-ANG-39: what the decorator of each preview template leaves on the body of the page -----------------
{
  const D = 'data-ui-web-ds';
  const S = 'data-ui-web-screen';
  const T = 'data-ui-web-state';
  const cases = [
    ['an element state story: ds and state', { ds: 'DS-A', state: 'x' }, {}, { [D]: 'DS-A', [T]: 'x' }],
    ['a screen state story: screen and state, no ds', { screen: 'src/a/b', state: 'x' }, {}, { [S]: 'src/a/b', [T]: 'x' }],
    ['a story with both ds and screen keeps both (the readers decide: an element story)', { ds: 'DS-A', screen: 'src/a/b', state: 'x' }, {}, { [D]: 'DS-A', [S]: 'src/a/b', [T]: 'x' }],
    ['ds without state: the ds only', { ds: 'DS-A' }, {}, { [D]: 'DS-A' }],
    ['screen without state: the screen only', { screen: 'src/a/b' }, {}, { [S]: 'src/a/b' }],
    ['state with neither ds nor screen shows no attribute', { state: 'x' }, {}, {}],
    ['a story with no parameter shows no attribute', {}, {}, {}],
    ['a parameter that is no string is removed, not written', { ds: 3, screen: null, state: 'x' }, {}, {}],
    ['an empty state is still a string', { ds: 'DS-A', state: '' }, {}, { [D]: 'DS-A', [T]: '' }],
    ['the next story removes what the previous one left', {}, { [D]: 'DS-A', [S]: 'src/a/b', [T]: 'x' }, {}],
    ['the next story replaces ds by screen', { screen: 'src/c', state: 'y' }, { [D]: 'DS-A', [T]: 'x' }, { [S]: 'src/c', [T]: 'y' }],
    ['the next story keeps no state of the previous one when it names none', { ds: 'DS-B' }, { [D]: 'DS-A', [T]: 'x' }, { [D]: 'DS-B' }],
  ];
  for (const [who, rel] of [['UI-WEB-123 stack/ui-web', 'stack/ui-web/templates/storybook-preview.ts'], ['UI-WEB-123 UI-ANG-39 stack/angular', 'stack/angular/templates/storybook-preview.ts']]) {
    const run1 = decoratorOf(fs.readFileSync(path.join(fx.repo, ...rel.split('/')), 'utf8'));
    for (const [what, params, before, expected] of cases) eq(`${who}: ${what}`, JSON.stringify(expected), JSON.stringify(run1(params, before)));
  }
}

finish('the fragments parse and carry the versions of the README table, the screenshot job body ends green before any install on an empty selection and installs, builds and compares the selected set otherwise (also from a shallow clone), the release job runs the full set on the release branch and tag only, and the Storybook preview loads the token CSS first, the pseudo-locale from stack/ui and exposes the story parameters');
