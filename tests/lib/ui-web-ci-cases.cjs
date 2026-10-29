// tests/lib/ui-web-ci-cases.cjs — the cases of tests/ui-web-ci.test.sh (facts UI-WEB-16..19, UI-WEB-22,
// UI-WEB-23, UI-WEB-32..35): the CI fragments of stack/ui-web are parsed (tests/lib/mini-yaml.cjs, no
// package needed), their versions are held equal to the table of the README, and the body of the two
// screenshot jobs is RUN in a fixture repository with stand-ins for npm and npx: it ends green before any
// install on an empty selection and installs, builds and compares the selected set otherwise. Also the
// Storybook preview template. Node core only; the shell is sh, as in the job.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const fx = require('./ui-web-fixture.cjs');
const { installCases } = require('./ui-install-cases.cjs');

const LAYER = path.join(fx.repo, 'stack', 'ui-web');
const read = (rel) => fs.readFileSync(path.join(LAYER, ...rel.split('/')), 'utf8');
const fragment = (name) => yaml.parse(read(`ci/${name}.yml`));
const FAKE = path.join(__dirname, 'fake-renderer.cjs');

// ---- UI-WEB-22: the version table ----------------------------------------------------------------------
const readme = read('README.md');
const table = {};
{
  const section = readme.slice(readme.indexOf('## Tool versions'), readme.indexOf('## What selecting it does'));
  for (const m of section.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) if (m[1] !== 'tool' && !/^-+$/.test(m[1])) table[m[1]] = m[2];
}
eq('UI-WEB-22 the table lists Node, Style Dictionary, stylelint, Storybook, Playwright, pnpm, Yarn and the CI image', 'CI image|Node|Playwright|Storybook|Style Dictionary|Yarn|pnpm|stylelint', Object.keys(table).sort().join('|'));
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;
for (const tool of ['Node', 'Style Dictionary', 'stylelint', 'Storybook', 'Playwright', 'pnpm', 'Yarn']) {
  check(`UI-WEB-22 ${tool} has one exact version, never a range or latest`, SEMVER.test(table[tool]), table[tool]);
}
eq('UI-WEB-22 the CI image is the official Playwright image of the recorded Playwright version, exact tag', `mcr.microsoft.com/playwright:v${table.Playwright}-noble`, table['CI image']);
check('UI-WEB-22 the only place a version is stated is the table: the README names each version elsewhere only as an install command or the image', (readme.match(/\b\d+\.\d+\.\d+\b/g) || []).every((v) => Object.values(table).some((cell) => cell.includes(v))));
check('UI-WEB-22 the install commands of the README repeat the table', readme.includes(`npm install --save-dev playwright@${table.Playwright}`) && readme.includes(`npm install --save-dev style-dictionary@${table['Style Dictionary']}`) && readme.includes(`npm install --save-dev stylelint@${table.stylelint}`) && readme.includes(`Storybook ${table.Storybook}`));
const SD = table['Style Dictionary'];
{
  const checks = (readme.match(/Selecting it makes (\w+) CI checks/) || [])[1];
  const named = /Selecting it makes[^\n]*\n/.exec(readme)[0].match(/`ui-[a-z-]+`/g).filter((n, i, a) => a.indexOf(n) === i && !/screenshots/.test(n));
  eq('UI-WEB-23 the README counts the blocking checks it lists', 'four', checks);
  eq('UI-WEB-23 the README lists four blocking checks', 4, named.length);
  check('UI-WEB-7 UI-WEB-36 the README says what the first pipeline needs: tokens.css and .claude/ui-affected.json', /first pipeline is red until/.test(readme) && /ui-web-tokens\.cjs build/.test(readme) && /\.claude\/ui-affected\.json/.test(readme));
  check('UI-WEB-37 the README lists .storybook/ under globalBase', /globalBase[^\n]*\.storybook\//.test(readme));
}

// ---- UI-WEB-23: the fragments ---------------------------------------------------------------------------
eq('UI-WEB-23 the fragments sit under ci/', 'ui-web-screenshots.yml ui-web-stylelint.yml ui-web-tokens.yml', fs.readdirSync(path.join(LAYER, 'ci')).sort().join(' '));
{
  const tokens = fragment('ui-web-tokens');
  eq('UI-WEB-23 the tokens fragment defines the job and its defaults', '.ui-web-tokens-defaults ui-web-tokens', Object.keys(tokens).sort().join(' '));
  const job = tokens['ui-web-tokens'];
  eq('UI-WEB-23 the job extends the defaults, then the project hook', '.ui-web-tokens-defaults .ui-web-tokens-project', job.extends.join(' '));
  eq('UI-WEB-23 the job installs the recorded Style Dictionary into its own workspace', `npm install --no-save --no-audit --no-fund style-dictionary@${SD}`, job.script[0]);
  eq('UI-WEB-6 the job runs the check', 'node .claude/stack/ui-web/tooling/ui-web-tokens.cjs check', job.script[1]);
  eq('UI-WEB-23 the image is Node of the recorded version', `node:${table.Node}-alpine`, tokens['.ui-web-tokens-defaults'].image);
  const styl = fragment('ui-web-stylelint');
  eq('UI-WEB-23 the stylelint fragment defines the job and its defaults', '.ui-web-stylelint-defaults ui-web-stylelint', Object.keys(styl).sort().join(' '));
  const sjob = styl['ui-web-stylelint'];
  eq('UI-WEB-23 the stylelint job extends the defaults, then the project hook', '.ui-web-stylelint-defaults .ui-web-stylelint-project', sjob.extends.join(' '));
  eq('UI-WEB-23 the stylelint job installs the recorded stylelint into its own workspace', `npm install --no-save --no-audit --no-fund stylelint@${table.stylelint}`, sjob.script[0]);
  eq('UI-WEB-13 the stylelint job runs the runner', 'node .claude/stack/ui-web/tooling/ui-web-stylelint.cjs', sjob.script[1]);
  eq('UI-WEB-23 the stylelint image is Node of the recorded version', `node:${table.Node}-alpine`, styl['.ui-web-stylelint-defaults'].image);
  for (const [name, doc, j] of [['ui-web-tokens', tokens, job], ['ui-web-stylelint', styl, sjob]]) {
    eq(`UI-WEB-23 ${name} is in the verify stage`, 'verify', j.stage);
    eq(`UI-WEB-23 ${name} is interruptible`, true, j.interruptible);
    check(`UI-WEB-23 ${name} runs on every pipeline: no rules, only/except or allow_failure`, !('rules' in j) && !('only' in j) && !('except' in j) && !('allow_failure' in j) && !('when' in j), Object.keys(j));
    check(`UI-WEB-23 ${name} defines no job but itself and its defaults`, Object.keys(doc).every((k) => k === name || k.startsWith('.')));
  }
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
  eq('UI-WEB-33 the merge-request job has one rule: merge-request-event pipelines only', '$CI_PIPELINE_SOURCE == "merge_request_event"', mr.rules.length === 1 ? mr.rules[0].if : null);
  check('UI-WEB-33 the merge-request job is blocking', !('allow_failure' in mr) && !('when' in mr));
  eq('UI-WEB-33 the merge-request job runs the shared body in its mode', 'sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh mr', mr.script.join(' && '));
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
  eq('UI-WEB-35 the default image is the table\'s image, exact tag', table['CI image'], defaults.variables.UI_WEB_IMAGE);
  check('UI-WEB-35 the default image is not latest', !/latest/.test(defaults.variables.UI_WEB_IMAGE));
  eq('UI-WEB-33 the Storybook build command is a variable with the documented default', 'npx storybook build -o storybook-static', defaults.variables.UI_WEB_STORYBOOK_BUILD);
  eq('UI-WEB-33 UI-WEB-34 both jobs publish the output directory whether the job passes or fails', 'always ui-web-screenshots/', `${defaults.artifacts.when} ${defaults.artifacts.paths.join(' ')}`);
  check('UI-WEB-35 neither job sets its own image, so the hook can', !('image' in mr) && !('image' in rel));
  const all = Object.values(doc).map((j) => JSON.stringify(j)).join('');
  check('UI-WEB-19 no job of the layer hosts a preview: no environment, pages job, deploy or release keyword', !/"environment"|"pages"|"release"|"deploy"/.test(all) && !('pages' in doc));
  const body = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-web-screenshots-job.sh'), 'utf8');
  check('UI-WEB-23 the job body installs the recorded Playwright and Storybook', body.includes(`PLAYWRIGHT_VERSION=${table.Playwright}\n`) && body.includes(`STORYBOOK_VERSION=${table.Storybook}\n`));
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
  // The jobs never pass --renderer (UI-WEB-41): the browser-free run replaces the fixture's own copy of the
  // default renderer module instead.
  put(root, '.claude/stack/ui-web/tooling/ui-web-renderer.cjs', `module.exports = require(${JSON.stringify(FAKE)});\n`);
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\n');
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
  const bin = stubs(path.join(root, '..'));
  const r = cp.spawnSync('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh'].concat(mode === null ? [] : [mode]), {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, UI_WEB_FAKE_LOG: path.join(root, 'fake.log'),
      UI_WEB_STORYBOOK_BUILD: 'sh tools/build.sh', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
    }, env || {}),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '', fake: fs.existsSync(path.join(root, 'fake.log')) };
}
const NPM_CI = 'npm ci --no-audit --no-fund';
const INSTALL = `npm install --no-save --no-audit --no-fund playwright@${table.Playwright} storybook@${table.Storybook}`;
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
  eq('UI-WEB-33 select printed the element and compare reported it', 'DS-CARD\nMISSING-BASELINE DS-CARD default', r.stdout.trim());
  eq('UI-WEB-33 the job installed the recorded tools, then built Storybook with the variable\'s command', `${NPM_CI}\n${INSTALL}\nbuilt`, r.calls);
  eq('UI-WEB-33 the artifact directory holds the element list, the proposed baseline and the story image of the selected set only', 'DS-CARD/default.png elements.txt stories/src/card/card.tsx/DS-CARD/default.png', (() => {
    const out = [];
    const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), p); else out.push(p); } };
    walk(path.join(root, 'ui-web-screenshots'), '');
    return out.sort().join(' ');
  })());
  // the Designer commits the proposed baseline, the next run is clean
  fx.copyDir(path.join(root, 'ui-web-screenshots', 'DS-CARD'), path.join(root, 'design/screenshots/DS-CARD'));
  fs.rmSync(path.join(root, 'ui-web-screenshots'), { recursive: true });
  fx.commitAll(root, 'baseline');
  const again = job(root, 'mr');
  eq('UI-WEB-33 with the baseline committed the run is clean (exit)', 0, again.status);
  eq('UI-WEB-33 with the baseline committed the run is clean (output)', 'DS-CARD\nui-web-screenshots: OK (2 images)', again.stdout.trim());
  check('UI-WEB-28 the renderer is started once for the run, at the configured viewport', fs.readFileSync(path.join(root, 'fake.log'), 'utf8').includes('viewport 640x480'));
}
{
  const { root } = jobProject();
  put(root, 'design/tokens/t.json', '{"a":{"$value":"2"}}');
  fx.commitAll(root, 'token');
  const r = job(root, 'mr');
  eq('UI-WEB-31 a token change runs every element: all samples are reported', 'DS-BTN\nDS-CARD\nDS-LONE\nMISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default', r.stdout.trim());
}
{
  const { root } = jobProject();
  const r = job(root, 'full');
  eq('UI-WEB-34 the full mode runs every element with no merge request variable', 1, r.status);
  eq('UI-WEB-34 the full mode selects the whole palette', 'DS-BTN\nDS-CARD\nDS-LONE', r.stdout.split('\n').slice(0, 3).join('\n'));
  const noMr = job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
  eq('UI-WEB-34 the full mode needs no merge request target', 1, noMr.status);
  check('UI-WEB-34 the full mode fetches nothing from origin', !/fetch/.test(fs.readFileSync(path.join(fx.repo, 'stack/ui-web/tooling/ui-web-screenshots-job.sh'), 'utf8').split('full)')[1].split(';;')[0]));
  check('UI-WEB-42 UI-WEB-44 the job of a project with a lock file installs its own dependencies first (npm ci), then the recorded tools', job(root, 'full').calls.startsWith(`${NPM_CI}\n${INSTALL}`));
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
  facts: { lock: 'UI-WEB-42', override: 'UI-WEB-43', pinned: 'UI-WEB-44', overrideTools: 'UI-WEB-45', table: 'UI-WEB-22' },
  packages: [`playwright@${table.Playwright}`, `storybook@${table.Storybook}`],
});
check('UI-WEB-43 the README documents UI_WEB_INSTALL', /UI_WEB_INSTALL/.test(readme) && /replaces the whole install command/.test(readme));
check('UI-WEB-43 the fragment header names UI_WEB_INSTALL', /UI_WEB_INSTALL/.test(read('ci/ui-web-screenshots.yml')));

// ---- UI-WEB-16, UI-WEB-17, UI-WEB-18: the Storybook preview template -----------------------------------------------
{
  const text = read('templates/storybook-preview.ts');
  const imports = [...text.matchAll(/^import ['"]([^'"]+)['"];$/gm)].map((m) => m[1]);
  eq('UI-WEB-16 the first import is the token CSS of the style directory', '../design/style/tokens.css', imports[0]);
  eq('UI-WEB-16 the style layer files follow the token CSS (the only other CSS is a commented example)', true, !imports.slice(1).some((i) => i.endsWith('.css')) && /^\/\/ import '\.\.\/design\/style\/base\.css';$/m.test(text));
  check('UI-WEB-16 the style layer imports come after the token CSS', text.indexOf('tokens.css') < text.indexOf('base.css'));
  eq('UI-WEB-17 the preview loads the pseudo-locale script of stack/ui itself', '../.claude/stack/ui/tooling/ui-pseudo-locale.js', imports[1]);
  eq('UI-WEB-17 the layer holds no copy of the pseudo-locale script', false, fs.existsSync(path.join(LAYER, 'tooling', 'ui-pseudo-locale.js')) || fs.existsSync(path.join(LAYER, 'templates', 'ui-pseudo-locale.js')));
  check('UI-WEB-17 the script at that path exists in stack/ui', fs.existsSync(path.join(fx.repo, 'stack/ui/tooling/ui-pseudo-locale.js')));
  check('UI-WEB-17 the preview never switches the pseudo-locale on', !/pseudoLocale\s*\.\s*(?:enable|toggle)/.test(text));
  check('UI-WEB-18 the decorator copies the parameters ds and state to the page', text.includes("context.parameters") && text.includes("'data-ui-web-ds'") && text.includes("'data-ui-web-state'") && text.includes('setAttribute'));
  check('UI-WEB-18 a story without both parameters removes the attributes', text.includes("removeAttribute('data-ui-web-ds')") && text.includes("removeAttribute('data-ui-web-state')"));
  check('UI-WEB-18 the template exports the decorators', /export const decorators = \[/.test(text) && /export default \{ decorators \}/.test(text));
  const renderer = fs.readFileSync(path.join(LAYER, 'tooling', 'ui-web-renderer.cjs'), 'utf8');
  check('UI-WEB-18 the renderer reads the same two attributes', renderer.includes("'data-ui-web-ds'") && renderer.includes("'data-ui-web-state'"));
  check('UI-WEB-17 the screenshot renderer never enables the pseudo-locale', !/pseudoLocale/.test(renderer));
  const sb = fs.readFileSync(path.join(LAYER, 'ci', 'ui-web-screenshots.yml'), 'utf8');
  check('UI-WEB-17 the screenshot jobs say the pseudo-locale is off', /pseudo-locale off/.test(read('style.md')) && !/--pseudo/.test(sb));
}

finish('the fragments parse and carry the versions of the README table, the screenshot job body ends green before any install on an empty selection and installs, builds and compares the selected set otherwise (also from a shallow clone), the release job runs the full set on the release branch and tag only, and the Storybook preview loads the token CSS first, the pseudo-locale from stack/ui and exposes the story parameters');
