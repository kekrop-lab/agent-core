// tests/lib/ui-web-a11y-cases.cjs — the cases of tests/ui-web-a11y.test.sh (facts UI-WA-2..8, UI-WA-12..15,
// UI-WA-17..22): the accessibility gate of stack/ui-web without a browser. The orchestration of `scan` (which
// stories are opened, the finding lines, their order, the OK line, the artifacts, the screens) runs in-process
// against a stub driver; the config key `screens`, the usage errors and the exit codes run through the real
// command; the CI fragment is parsed; the body of the two jobs is RUN in a fixture repository with stand-ins for
// npm, npx, pnpm, yarn and for the two commands of ui-web-a11y.cjs that need a browser (a `node` wrapper logs
// them and exits with a chosen status, any other `node` call is the real one). The real browser is
// tests/ui-web-a11y-browser.test.sh. Node core only; the shell is sh, as in the job.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const net = require('net');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const fx = require('./ui-web-fixture.cjs');

const LAYER = path.join(fx.repo, 'stack', 'ui-web');
const TOOLING = path.join(LAYER, 'tooling');
const read = (rel) => readText(path.join(LAYER, ...rel.split('/')));
const A11Y = path.join(TOOLING, 'ui-web-a11y.cjs');
const JOB = path.join(TOOLING, 'ui-web-a11y-job.sh');
const gate = require(A11Y);
const { loadConfig, ConfigError } = require(path.join(TOOLING, 'ui-web-config.cjs'));
const SKIPPED = 'ui-web-screenshots: skipped (no affected element)';

// ---- the cases are closed off from the pipeline they run in -----------------------------------------------------------
// UI-WA-103: the job reads its store through the CI variables of its job, so a case file that names a job script that reads one removes the
// real ones before it starts anything.
{
  const open = fs.readdirSync(__dirname).filter((name) => name.endsWith('-cases.cjs')).filter((name) => {
    const text = readText(path.join(__dirname, name));
    return /ui-web-(?:a11y|screenshots)-job\.sh/.test(text) && !text.includes("require('./closed-env.cjs')");
  });
  eq('UI-WA-103 every case file that names a job script reading a store is closed off from the CI variables', '', open.join(' '));
  const left = cp.spawnSync(process.execPath, ['-e', 'require(process.argv[1]); process.stdout.write(Object.keys(process.env).filter((n) => /^(CI|GITLAB_CI|CI_.*|AGENT_CORE_CI_.*)$/.test(n)).join(" "))', path.join(__dirname, 'closed-env.cjs')], { encoding: 'utf8', env: { ...process.env, CI: 'true', CI_API_V4_URL: 'http://x', CI_JOB_TOKEN: 't', GITLAB_CI: 'true', AGENT_CORE_CI_SERVER_URL: 'http://x' } });
  eq('UI-WA-103 closed-env removes them', '0|', `${left.status}|${left.stdout}`);
}

// ---- the README table -------------------------------------------------------------------------------------
const readme = read('README.md');
const table = {};
{
  const section = readme.slice(readme.indexOf('## Tool versions'), readme.indexOf('## What selecting it does'));
  for (const m of section.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) if (m[1] !== 'tool' && !/^-+$/.test(m[1])) table[m[1]] = m[2];
}
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const AXE_PW = table['@axe-core/playwright'];
const AXE = table['axe-core'];

// ---- UI-WA-14: the pinned versions ------------------------------------------------------------------------------
check('UI-WA-14 the table has @axe-core/playwright and axe-core, each one exact version', SEMVER.test(AXE_PW) && SEMVER.test(AXE), `${AXE_PW} ${AXE}`);
eq('UI-WA-14 axe-core is the version @axe-core/playwright is released with', AXE_PW, AXE);
const body = readText(JOB);
check('UI-WA-14 the job script holds no version and installs no axe package (the image carries them)', !/AXE_[A-Z_]*VERSION/.test(body) && (body.replace(/^\s*#.*$/gm, '').match(/\b[0-9]+\.[0-9]+\.[0-9]+\b/g) || []).length === 0 && !/axe-core@|@axe-core\/playwright@/.test(body.replace(/^\s*#.*$/gm, '')));
check('UI-WA-14 the job script installs neither latest nor a range', !/@latest|@\*|@\^|@~/.test(body.replace(/^\s*#.*$/gm, '')));
// TOOL-IMG-3: the Dockerfile of the image carries the axe packages at the versions of the table
{
  const dockerfile = readText(path.join(fx.repo, 'stack', 'ui-web', 'images', 'agent-core-ui-web', 'Dockerfile'));
  check('UI-WA-14 TOOL-IMG-3 the Dockerfile of the web image installs @axe-core/playwright and axe-core at the versions of the table', dockerfile.includes(`@axe-core/playwright@${AXE_PW}`) && dockerfile.includes(`axe-core@${AXE}`));
}
{
  const fragmentText = read('ci/ui-web-a11y.yml');
  check('UI-WA-14 the fragment repeats no axe version (the image carries them)', !/axe/.test(fragmentText.replace(/^#.*$/gm, '')));
  const versions = fragmentText.replace(/^#.*$/gm, '').match(/[0-9]+\.[0-9]+\.[0-9]+/g) || [];
  eq('UI-WA-14 the only version in the fragment is the Playwright of the image tag', `${table.Playwright}`, [...new Set(versions)].join(' '));
}

// The repository's own real-browser job runs on the web image, which carries the same versions, and runs the browser test.
{
  const ci = readText(path.join(fx.repo, '.gitlab-ci.yml'));
  const jobText = (/^tests-playwright:\n([\s\S]*?)(?=^\S)/m.exec(ci) || [null, ''])[1];
  check('UI-WA-14 TOOL-IMG-3 the tests-playwright job runs on the web image of the README tag and installs nothing', jobText.includes(`image: $CI_REGISTRY_IMAGE/agent-core-ui-web:${table['Layer image tag']}\n`) && !/npm install|apk add/.test(jobText.replace(/^\s*#.*$/gm, '')), jobText);
  check('UI-WA-12 and makes a missing browser a failure of the real-browser test, not a skip', /UI_WEB_A11Y_REQUIRE_BROWSER: "1"/.test(jobText));
  check('UI-WA-12 the real-browser test is in the playwright group', readText(path.join(fx.repo, 'scripts', 'ci-test-groups', 'playwright.list')).split('\n').includes('sh tests/ui-web-a11y-browser.test.sh'));
}

// ---- UI-WA-25: the fixture pages are text in a tooling module, no .html file ships
{
  const fixtures = { FILES: require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-fixtures.cjs')).files('data-ds') };
  eq('UI-WA-25 the module holds the pages of UI-WA-12 and UI-WA-22 as text', 'broken.html clean.html screen-broken.html screen-clean.html dialog-modal.html dialog-leak.html dialog-no-focus.html dialog-stuck.html dialog-start-no-ring.html dialog-container.html screen-empty.html screen-fill.html', Object.keys(fixtures.FILES).join(' '));
  check('UI-WA-25 each page is a complete document', Object.values(fixtures.FILES).every((t) => t.startsWith('<!doctype html>')));
  const html = [];
  const walkDir = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walkDir(path.join(d, e.name)); else if (/\.html?$/i.test(e.name)) html.push(e.name); } };
  walkDir(LAYER);
  eq('UI-WA-25 the layer ships no .html file', '', html.join(' '));
}

// ---- UI-WA-3, UI-WA-5: the fragment ------------------------------------------------------------------------------
{
  const doc = yaml.parseFragment(read('ci/ui-web-a11y.yml'));
  eq('UI-WA-3 the fragment defines the two jobs and the defaults', '.ui-web-a11y-defaults ui-web-a11y ui-web-a11y-release', Object.keys(doc).sort().join(' '));
  const mr = doc['ui-web-a11y'];
  const rel = doc['ui-web-a11y-release'];
  const defaults = doc['.ui-web-a11y-defaults'];
  eq('UI-WA-3 UI-WEB-23 the merge-request job extends the defaults, then its own hook', '.ui-web-a11y-defaults .ui-web-a11y-project', mr.extends.join(' '));
  eq('UI-WA-3 UI-WEB-23 the release job extends the defaults, then its own hook', '.ui-web-a11y-defaults .ui-web-a11y-release-project', rel.extends.join(' '));
  eq('UI-WA-3 the merge-request job is in the verify stage', 'verify', mr.stage);
  eq('UI-WA-3 the release job is in the verify stage', 'verify', rel.stage);
  eq('UI-WA-3 the merge-request job is interruptible', true, mr.interruptible);
  check('UI-WA-3 the release job is not interruptible', !('interruptible' in rel) || rel.interruptible !== true);
  eq('UI-WA-3 UI-WEB-67 the merge-request job has two rules: merge-request-event pipelines with the input filter, and the push to the default branch with none', '$CI_PIPELINE_SOURCE == "merge_request_event" | $CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', mr.rules.map((r) => r.if).join(' | '));
  check('UI-WA-3 CI-FP-3 only the merge-request rule carries an input filter', 'changes' in mr.rules[0] && !('changes' in mr.rules[1]));
  check('UI-WA-3 the merge-request job is blocking', !('allow_failure' in mr) && !('when' in mr));
  check('UI-WA-3 the release job is blocking', !('allow_failure' in rel) && !('when' in rel));
  check('UI-WA-3 the defaults do not allow failure either', !('allow_failure' in defaults));
  eq('UI-WA-3 the release job has two rules: the release branch push and the release tag push', 2, rel.rules.length);
  const [branchRule, tagRule] = rel.rules.map((r) => r.if);
  for (const rule of [branchRule, tagRule]) check('UI-WA-3 a release rule is a push rule, never a merge request', rule.startsWith('$CI_PIPELINE_SOURCE == "push" && '), rule);
  const branchRe = new RegExp(/\$CI_COMMIT_BRANCH =~ \/(.*)\/$/.exec(branchRule)[1]);
  const tagRe = new RegExp(/\$CI_COMMIT_TAG =~ \/(.*)\/$/.exec(tagRule)[1]);
  eq('UI-WA-3 the branch rule matches chore/release-vX.Y.Z and no task branch', true, branchRe.test('chore/release-v2.19.0') && !branchRe.test('task/1005-x') && !branchRe.test('chore/release-v2.19.0-x'));
  eq('UI-WA-3 the tag rule matches vX.Y.Z and no other tag', true, tagRe.test('v2.19.0') && !tagRe.test('v2.19.0-rc1') && !tagRe.test('2.19.0'));
  eq('UI-WA-3 UI-WEB-67 the merge-request job runs the shared body in its auto mode: mr on a merge request, push on the default branch', 'sh .claude/stack/ui-web/tooling/ui-web-a11y-job.sh auto', mr.script.join(' && '));
  eq('UI-WA-3 the release job runs the shared body in its full mode', 'sh .claude/stack/ui-web/tooling/ui-web-a11y-job.sh full', rel.script.join(' && '));
  {
    const body = read('tooling/ui-web-a11y-job.sh');
    const full = body.split('\n  full)')[1].split(';;')[0];
    const mrMode = body.split('\n  mr)')[1].split(';;')[0];
    check('UI-WA-46 UI-WA-3 only the full mode (the release job) sets scan_args to --release', full.includes('scan_args="--release"') && mrMode.includes('scan_args=""') && !mrMode.includes('--release'));
    check('UI-WA-46 UI-WEB-34 no environment variable tells the run it is a release run, the flag is the only way', !/\$\{?[A-Z_]*RELEASE/.test(body.replace(/^#.*$/gm, '')));
  }
  eq('UI-WA-5 both jobs take their image from the variable UI_WEB_IMAGE', '$UI_WEB_IMAGE', defaults.image);
  eq('UI-WA-5 TOOL-IMG-6 the default image is the web layer image with the table\'s tag', `$CI_REGISTRY_IMAGE/agent-core-ui-web:${table['Layer image tag']}`, defaults.variables.UI_WEB_IMAGE);
  check('UI-WA-5 neither job sets its own image, so the hook can', !('image' in mr) && !('image' in rel));
  check('UI-WA-5 UI-WEB-33 the fragment sets no default for the Storybook build command (the job body resolves it)', !('UI_WEB_STORYBOOK_BUILD' in defaults.variables) && !/STORYBOOK_BUILD:/.test(read('ci/ui-web-a11y.yml').replace(/^#.*$/gm, '')));
  eq('UI-WA-5 both jobs publish ui-web-a11y/ whether the job passes or fails', 'always ui-web-a11y/', `${defaults.artifacts.when} ${defaults.artifacts.paths.join(' ')}`);
  check('UI-WA-18 the fragment gives the application variables no default', !('UI_WEB_APP_START' in defaults.variables) && !('UI_WEB_APP_URL' in defaults.variables));
}

// ---- UI-WA-15: the index and the topic file ---------------------------------------------------------------
{
  const rows = read('index.md').split('\n').filter((l) => l.startsWith('| ') && l.includes('a11y.md'));
  eq('UI-WA-15 the index has one a11y.md row per role: coder and qa', 'coder qa', rows.map((r) => r.split('|')[1].trim()).join(' '));
  check('UI-WA-15 both rows are on-demand', rows.every((r) => r.split('|')[3].trim().startsWith('on-demand:')));
  check('UI-WA-15 the coder row names both jobs', rows[0].includes('`ui-web-a11y`') && rows[0].includes('`ui-web-a11y-release`'));
  const topic = read('a11y.md');
  for (const anchor of ['findings', 'walk', 'self-test']) check(`UI-WA-15 a11y.md has the anchor ${anchor}`, topic.includes(`<!-- id: ${anchor} -->\n`));
  check('UI-WA-15 a finding is cleared by changing the component, never the checks', /never by changing the checks/.test(topic));
  for (const line of ['AXE', 'KEYBOARD-UNREACHABLE', 'KEYBOARD-FOCUS-NOT-VISIBLE', 'KEYBOARD-TRAP', 'MISSING-STORY', 'NO-ROOT', 'SCREEN-FAILED', 'DIALOG-MISSING', 'DIALOG-FOCUS-ESCAPED', 'DIALOG-ESCAPE-NOT-CLOSED', 'KEYBOARD-EMPTY']) check(`UI-WA-15 a11y.md explains ${line}`, topic.includes(`\`${line} `));
}

// ---- UI-WA-6, UI-WA-8, UI-WA-9: constants and the absence of a seam ------------------------------------------------
{
  eq('UI-WA-6 the rule tags are WCAG 2.0, 2.1 and 2.2 level A and AA, nothing else', 'wcag2a wcag2aa wcag21a wcag21aa wcag22aa', gate.TAGS.join(' '));
  eq('UI-WA-9 the walk presses Tab at most 200 times', 200, gate.MAX_TABS);
  const src = readText(A11Y);
  const envNames = [...new Set((src.replace(/^\s*\/\/.*$/gm, '').match(/process\.env\.[A-Z_]+/g) || []))];
  eq('UI-WA-8 the only variable the command reads is the base URL of the application', 'process.env.UI_WEB_APP_URL', envNames.join(' '));
  check('UI-WA-8 the command line has no option that names a driver, a renderer or a stub', !/--(?:renderer|driver|stub|skip|fake)/.test(src.replace(/^\s*\/\/.*$/gm, '')));
}

// ---- UI-WA-17: the screens key -------------------------------------------------------------------------------------
function configOf(value) {
  const root = tmp('ui-web-a11y-config');
  put(root, '.claude/ui-web.json', value);
  return root;
}
function loadOutcome(value) {
  try { return { cfg: loadConfig(configOf(value)) }; } catch (e) { if (e instanceof ConfigError) return { error: e.message }; throw e; }
}
{
  eq('UI-WA-17 an absent key means no screens', '[]', JSON.stringify(loadConfig(tmp('ui-web-a11y-noconfig')).screens));
  eq('UI-WA-17 an empty array means no screens', '[]', JSON.stringify(loadOutcome({ screens: [] }).cfg.screens));
  eq('UI-WA-17 UI-WA-45 an entry with only id and path has no steps (none of the newer keys, so the meaning of an entry without dialog and allowEmpty is what it was)', '[{"id":"home","path":"/","steps":[]}]', JSON.stringify(loadOutcome({ screens: [{ id: 'home', path: '/' }] }).cfg.screens));
  eq('UI-WA-17 steps are click and press, a query may follow the path', '[{"id":"a-1","path":"/x?y=1","steps":[{"click":"#go"},{"press":"Control+k"}]}]', JSON.stringify(loadOutcome({ screens: [{ id: 'a-1', path: '/x?y=1', steps: [{ click: '#go' }, { press: 'Control+k' }] }] }).cfg.screens));
  const bad = (label, screens, needle) => {
    const r = loadOutcome({ screens });
    check(`UI-WA-17 ${label} is a bad config naming the key`, r.error !== undefined && r.error.includes('"screens"') && r.error.includes(needle), r.error);
  };
  bad('a non-array', { id: 'x' }, 'must be an array');
  bad('an entry that is not an object', ['x'], 'must be an object');
  bad('an unknown key', [{ id: 'a', path: '/', title: 'x' }], 'unknown key "title"');
  bad('an id that is not a slug', [{ id: 'Home', path: '/' }], 'key "id"');
  bad('an empty id', [{ id: '', path: '/' }], 'key "id"');
  bad('a missing id', [{ path: '/' }], 'key "id"');
  bad('a duplicate id', [{ id: 'a', path: '/' }, { id: 'a', path: '/b' }], 'duplicate');
  bad('a path that does not start with a slash', [{ id: 'a', path: 'x' }], 'key "path"');
  bad('a missing path', [{ id: 'a' }], 'key "path"');
  bad('steps that are not an array', [{ id: 'a', path: '/', steps: 'x' }], 'key "steps"');
  bad('a step of another shape', [{ id: 'a', path: '/', steps: [{ type: 'hello' }] }], 'key "steps"');
  bad('a step with two keys', [{ id: 'a', path: '/', steps: [{ click: '#a', press: 'Enter' }] }], 'key "steps"');
  bad('a click that is not a string', [{ id: 'a', path: '/', steps: [{ click: 3 }] }], 'key "steps"');
  bad('a step typing text', [{ id: 'a', path: '/', steps: [{ fill: 'x' }] }], 'key "steps"');
  check('UI-WEB-3 a still unknown key is refused and the message lists screens among the known keys', (loadOutcome({ nope: 1 }).error || '').includes('screens'));
  // the shared reader accepts the key for the other commands of the layer
  const root = fx.project({ layer: true });
  put(root, '.claude/ui-web.json', { viewport: '640x480', screens: [{ id: 'home', path: '/' }] });
  const sel = run(path.join(TOOLING, 'ui-web-screenshots.cjs'), ['select', '--full', '--root', root]);
  eq('UI-WA-17 select accepts a config with screens (exit)', 0, sel.status);
  eq('UI-WA-17 select accepts a config with screens (output)', 'DS-BTN\nDS-CARD\nDS-LONE', sel.stdout.trim());
  put(root, '.claude/ui-web.json', { screens: [{ id: 'a', path: '/' }, { id: 'a', path: '/b' }] });
  const dup = run(path.join(TOOLING, 'ui-web-screenshots.cjs'), ['select', '--full', '--root', root]);
  eq('UI-WA-17 select refuses a duplicate screen id with exit 2', 2, dup.status);
  check('UI-WA-17 the refusal names the key', dup.stderr.includes('"screens"') && dup.stderr.includes('duplicate'), dup.stderr);
}

{
  const core = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
  eq('UI-WA-28 the bound of a setup script is 30 s', 30000, core.SETUP_TIMEOUT_MS);
}

// ---- UI-WA-27, UI-WA-28, UI-WA-29, UI-WA-31: states, setup and fill in the screens key ------------------------------------
{
  const load = (screens, files, prepare) => {
    const root = tmp('ui-web-a11y-states');
    put(root, '.claude/ui-web.json', { screens });
    for (const [rel, text] of Object.entries(files || {})) put(root, rel, text);
    if (prepare) prepare(root);
    try { return { cfg: loadConfig(root) }; } catch (e) { if (e instanceof ConfigError) return { error: e.message }; throw e; }
  };
  const FILES = { 'e2e/s.js': 'window.x = 1;\n' };
  eq('UI-WA-27 a screen with states: each state has its steps and may replace the path; the key list is the reader\'s', '[{"id":"login","path":"/login","states":[{"name":"empty","steps":[]},{"name":"err","path":"/login?x","steps":[{"fill":"#a","value":""},{"click":"#b"}]}]}]',
    JSON.stringify(load([{ id: 'login', path: '/login', states: [{ name: 'empty' }, { name: 'err', path: '/login?x', steps: [{ fill: '#a', value: '' }, { click: '#b' }] }] }]).cfg.screens));
  eq('UI-WA-28 UI-WA-45 a setup path is kept as written, with or without states', '[{"id":"a","path":"/","steps":[],"setup":"e2e/s.js"},{"id":"b","path":"/","states":[{"name":"x","steps":[]}],"setup":"e2e/s.js"}]',
    JSON.stringify(load([{ id: 'a', path: '/', setup: 'e2e/s.js' }, { id: 'b', path: '/', setup: 'e2e/s.js', states: [{ name: 'x' }] }], FILES).cfg.screens));
  eq('UI-WA-31 UI-WA-45 a fill step is exactly the two keys, the value may be empty', '[{"id":"a","path":"/","steps":[{"fill":"#f","value":""},{"fill":"#g","value":"text"}]}]',
    JSON.stringify(load([{ id: 'a', path: '/', steps: [{ fill: '#f', value: '' }, { fill: '#g', value: 'text' }] }]).cfg.screens));
  const bad = (id, label, screens, needle, files) => {
    const r = load(screens, files);
    check(`${id} ${label} is a bad config naming the key`, r.error !== undefined && r.error.includes('"screens"') && r.error.includes(needle), r.error);
  };
  const one = (extra) => [Object.assign({ id: 'a', path: '/' }, extra)];
  bad('UI-WA-27', 'an empty states array', one({ states: [] }), 'key "states"');
  bad('UI-WA-27', 'states that are not an array', one({ states: 'x' }), 'key "states"');
  bad('UI-WA-27', 'a state that is not an object', one({ states: ['x'] }), 'must be an object');
  bad('UI-WA-27', 'a state with an unknown key', one({ states: [{ name: 'a', title: 'x' }] }), 'unknown key "title"');
  bad('UI-WA-27', 'a state name that is not a slug', one({ states: [{ name: 'Err' }] }), 'key "name"');
  bad('UI-WA-27', 'a state without a name', one({ states: [{ steps: [] }] }), 'key "name"');
  bad('UI-WA-27', 'a duplicate state name', one({ states: [{ name: 'a' }, { name: 'a' }] }), 'duplicate');
  bad('UI-WA-27', 'a state path without a slash', one({ states: [{ name: 'a', path: 'x' }] }), 'key "path"');
  bad('UI-WA-27', 'a state with a bad step', one({ states: [{ name: 'a', steps: [{ type: 'x' }] }] }), 'key "steps"');
  bad('UI-WA-27', 'steps and states together', one({ steps: [{ click: '#a' }], states: [{ name: 'a' }] }), 'both set');
  // UI-WA-33, UI-WA-38: the keys that add a check to a state, on a state or on an entry without states
  eq('UI-WA-33 UI-WA-38 dialog and allowEmpty are kept as written on a state and on a flat entry, and absent when not written', '[{"id":"a","path":"/","steps":[],"dialog":"#d","allowEmpty":true},{"id":"b","path":"/","states":[{"name":"x","steps":[],"dialog":"[role=dialog]"},{"name":"y","steps":[],"allowEmpty":false},{"name":"z","steps":[]}]}]',
    JSON.stringify(load([{ id: 'a', path: '/', dialog: '#d', allowEmpty: true }, { id: 'b', path: '/', states: [{ name: 'x', dialog: '[role=dialog]' }, { name: 'y', allowEmpty: false }, { name: 'z' }] }]).cfg.screens));
  bad('UI-WA-33', 'an empty dialog on a flat entry', one({ dialog: '' }), 'key "dialog"');
  bad('UI-WA-33', 'a dialog that is not a string on a flat entry', one({ dialog: 3 }), 'key "dialog"');
  bad('UI-WA-33', 'a dialog that is null', one({ dialog: null }), 'key "dialog"');
  bad('UI-WA-33', 'a dialog that is an array', one({ dialog: ['#d'] }), 'key "dialog"');
  bad('UI-WA-33', 'an empty dialog on a state', one({ states: [{ name: 'a', dialog: '' }] }), 'key "dialog"');
  bad('UI-WA-33', 'a dialog that is not a string on a state', one({ states: [{ name: 'a', dialog: true }] }), 'key "dialog"');
  bad('UI-WA-33', 'a dialog together with states on the entry', one({ dialog: '#d', states: [{ name: 'a' }] }), 'key "dialog"');
  bad('UI-WA-38', 'an allowEmpty that is a string', one({ allowEmpty: 'true' }), 'key "allowEmpty"');
  bad('UI-WA-38', 'an allowEmpty that is a number', one({ allowEmpty: 1 }), 'key "allowEmpty"');
  bad('UI-WA-38', 'an allowEmpty that is null', one({ allowEmpty: null }), 'key "allowEmpty"');
  bad('UI-WA-38', 'an allowEmpty that is not a boolean on a state', one({ states: [{ name: 'a', allowEmpty: 0 }] }), 'key "allowEmpty"');
  bad('UI-WA-38', 'an allowEmpty together with states on the entry', one({ allowEmpty: true, states: [{ name: 'a' }] }), 'key "allowEmpty"');
  bad('UI-WA-31', 'a fill without a value', one({ steps: [{ fill: '#a' }] }), 'key "steps"');
  bad('UI-WA-31', 'a fill with an empty selector', one({ steps: [{ fill: '', value: 'x' }] }), 'key "steps"');
  bad('UI-WA-31', 'a fill with a value that is not a string', one({ steps: [{ fill: '#a', value: 3 }] }), 'key "steps"');
  bad('UI-WA-31', 'a fill with a third key', one({ steps: [{ fill: '#a', value: 'x', click: '#b' }] }), 'key "steps"');
  bad('UI-WA-31', 'a value without a fill', one({ steps: [{ value: 'x' }] }), 'key "steps"');
  const badSetup = (label, setup) => bad('UI-WA-29', `a setup that is ${label}`, one({ setup }), 'key "setup"', FILES);
  badSetup('an absolute path', '/etc/passwd');
  badSetup('a drive path', 'C:/x.js');
  badSetup('a path with a .. segment', 'e2e/../e2e/s.js');
  badSetup('a path that leaves the repository', '../s.js');
  badSetup('not in its normalised form (leading ./)', './e2e/s.js');
  badSetup('not in its normalised form (double slash)', 'e2e//s.js');
  badSetup('written with a backslash', 'e2e\\s.js');
  badSetup('a missing file', 'e2e/nope.js');
  badSetup('a directory', 'e2e');
  badSetup('empty', '');
  badSetup('not a string', 3);
  // UI-WA-29: only the real path of the file decides "inside the repository" once the textual rules pass; a link that
  // leaves the repository is refused, a link that stays is accepted, a name that merely starts with two dots is a name.
  const outside = tmp('ui-web-a11y-outside');
  put(outside, 'out.js', 'window.x = 2;\n');
  // Only a platform that cannot make a link skips (Windows without the privilege); any other error is a real failure.
  const cannotLink = (e) => process.platform === 'win32' && ['EPERM', 'EACCES', 'ENOSYS', 'UNKNOWN'].includes(e.code);
  let linked = true;
  // A directory link is made as a junction on Windows (no privilege needed) and as a plain symlink elsewhere, so the case
  // runs on both; a file link needs the privilege there and is skipped visibly when it cannot be made.
  const linkOutcome = (screens, link, target, type) => load(screens, FILES, (root) => {
    try { fs.mkdirSync(path.join(root, 'e2e'), { recursive: true }); fs.symlinkSync(target, path.join(root, ...link.split('/')), type); } catch (e) { if (!cannotLink(e)) throw e; linked = false; }
  });
  const viaDir = linkOutcome(one({ setup: 'esc/out.js' }), 'esc', outside, 'junction');
  const viaDirIn = load(one({ setup: 'alias/s.js' }), FILES, (root) => {
    try { fs.symlinkSync(path.join(root, 'e2e'), path.join(root, 'alias'), 'junction'); } catch (e) { if (!cannotLink(e)) throw e; linked = false; }
  });
  const dirLinked = linked;
  linked = true;
  const toFile = linkOutcome(one({ setup: 'e2e/link.js' }), 'e2e/link.js', path.join(outside, 'out.js'), 'file');
  const fileLinked = linked;
  if (!dirLinked) {
    process.stdout.write('SKIP: UI-WA-29 directory link cases: this platform cannot create a link here\n');
  } else {
    check('UI-WA-29 a path through a directory link that leaves the repository is refused, naming the key and the repository', viaDir.error !== undefined && viaDir.error.includes('key "setup"') && viaDir.error.includes('inside the repository'), viaDir.error);
    eq('UI-WA-29 a path through a directory link that stays inside the repository is accepted', 'alias/s.js', viaDirIn.cfg && viaDirIn.cfg.screens[0].setup);
  }
  if (!fileLinked) process.stdout.write('SKIP: UI-WA-29 file link case: this platform cannot create a file link here\n');
  else check('UI-WA-29 a link to a file outside the repository is refused, naming the key and the repository', toFile.error !== undefined && toFile.error.includes('key "setup"') && toFile.error.includes('inside the repository'), toFile.error);
  eq('UI-WA-29 a root-level file whose name starts with two dots is inside the repository', '..seed.js', load(one({ setup: '..seed.js' }), { '..seed.js': 'x\n' }).cfg.screens[0].setup);
  // the shared reader serves the other commands of the layer, and a bad setup is exit 2 there too
  const root = fx.project({ layer: true });
  put(root, '.claude/ui-web.json', { screens: [{ id: 'a', path: '/', setup: '../outside.js' }] });
  const sel = run(path.join(TOOLING, 'ui-web-screenshots.cjs'), ['select', '--full', '--root', root]);
  eq('UI-WA-29 select refuses a setup path that leaves the repository with exit 2', 2, sel.status);
  check('UI-WA-29 the refusal names the key', sel.stderr.includes('"setup"'), sel.stderr);
}

// ---- UI-WA-8: usage errors and bad config through the real command -------------------------------------------------
{
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  put(root, 'elements.txt', 'DS-BTN\n');
  const cli = (args) => run(A11Y, args.concat(['--root', root]));
  eq('UI-WA-8 no command is a usage error', 2, run(A11Y, []).status);
  eq('UI-WA-8 an unknown command is a usage error', 2, cli(['check']).status);
  eq('UI-WA-8 an unknown option is a usage error', 2, cli(['scan', '--elements', 'elements.txt', '--out', 'o', '--stub']).status);
  eq('UI-WA-8 scan without --elements is a usage error', 2, cli(['scan', '--out', 'o']).status);
  eq('UI-WA-8 scan without --out is a usage error', 2, cli(['scan', '--elements', 'elements.txt']).status);
  eq('UI-WA-46 --release belongs to scan: self-test refuses it', 2, cli(['self-test', '--release']).status);
  eq('UI-WA-46 --release belongs to scan: check-routes refuses it', 2, cli(['check-routes', '--routes', 'r.txt', '--release']).status);
  eq('UI-WA-8 self-test takes no option', 2, cli(['self-test', '--out', 'o']).status);
  eq('UI-WA-95 --screen-ids belongs to scan: self-test refuses it', 2, cli(['self-test', '--screen-ids', 's.txt']).status);
  const inside = cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'src/ui/base/controls/btn/design/baselines/a11y')]);
  eq('UI-WA-8 UI-SCB-2 an --out inside the baselines folder of an entity is exit 2', 2, inside.status);
  check('UI-WA-8 UI-SCB-2 the message names the baselines folder', inside.stderr.includes('baselines folder'), inside.stderr);
  put(root, 'junk.txt', 'not an element\n');
  eq('UI-WA-8 an elements file that is not the output of select is exit 2', 2, cli(['scan', '--elements', path.join(root, 'junk.txt'), '--out', path.join(root, 'o')]).status);
  put(root, 'unknown.txt', 'DS-NOPE\n');
  eq('UI-WA-8 an element outside the palette is exit 2', 2, cli(['scan', '--elements', path.join(root, 'unknown.txt'), '--out', path.join(root, 'o')]).status);
  put(root, '.claude/ui-web.json', { screens: [{ id: 'a', path: 'no-slash' }] });
  const badCfg = cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o')]);
  eq('UI-WA-8 UI-WA-17 a bad screens config is exit 2', 2, badCfg.status);
  check('UI-WA-8 the message names the key', badCfg.stderr.includes('"screens"') && badCfg.stderr.startsWith('ui-web-a11y: '), badCfg.stderr);
  for (const [label, screen, key] of [['a dialog that is not a string', { id: 'a', path: '/', dialog: 3 }, 'dialog'], ['an allowEmpty that is not a boolean', { id: 'a', path: '/', allowEmpty: 'yes' }, 'allowEmpty'], ['a dialog on an entry with states', { id: 'a', path: '/', dialog: '#d', states: [{ name: 'x' }] }, 'dialog']]) {
    put(root, '.claude/ui-web.json', { screens: [screen] });
    const r = cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o')]);
    check(`UI-WA-33 UI-WA-38 ${label} is exit 2 naming the key, before any browser starts`, r.status === 2 && r.stderr.startsWith('ui-web-a11y: ') && r.stderr.includes(`key "${key}"`), r.stderr);
  }
  put(root, '.claude/ui-web.json', { screens: [{ id: 'a', path: '/' }] });
  const noUrl = run(A11Y, ['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o'), '--root', root], { env: Object.assign({}, process.env, { UI_WEB_APP_URL: '' }) });
  eq('UI-WA-18 screens without UI_WEB_APP_URL are exit 2 before any browser starts', 2, noUrl.status);
  check('UI-WA-18 the message names the variable', noUrl.stderr.includes('UI_WEB_APP_URL'), noUrl.stderr);
  // UI-WA-95: a release run takes no list of screens, and a list is never silent about what it leaves out
  put(root, 'none.txt', `${SKIPPED}\n`);
  put(root, 'ids.txt', '');
  const listed = (extra) => run(A11Y, ['scan', '--elements', path.join(root, 'none.txt'), '--out', path.join(root, 'o'), '--screen-ids', path.join(root, 'ids.txt'), '--root', root].concat(extra), { env: Object.assign({}, process.env, { UI_WEB_APP_URL: 'http://localhost:9' }) });
  const release = listed(['--release']);
  eq('UI-WA-95 --screen-ids together with --release is a usage error', 2, release.status);
  check('UI-WA-95 the message names both options', release.stderr.includes('--screen-ids') && release.stderr.includes('--release'), release.stderr);
  const given = listed([]);
  eq('UI-WA-95 scan says on one line how many listed screens it was not given', '0|ui-web-a11y: 1 of 1 listed screens not given to scan (--screen-ids)\n|ui-web-a11y: OK (0 states)\n', `${given.status}|${given.stderr}|${given.stdout}`);
}

// ---- UI-WA-2, UI-WA-7, UI-WA-19, UI-WA-20: the scan, against a stub driver ------------------------------------------------
const result = (spec) => ({
  violations: (spec.axe || []).map(([rule, target]) => ({ rule, target })),
  raw: { violations: (spec.axe || []).map(([rule]) => ({ id: rule })), incomplete: [{ id: 'color-contrast' }] },
  keyboard: { unreachable: spec.unreachable || [], notVisible: spec.notVisible || [], trap: spec.trap || null, cutOff: spec.cutOff === undefined ? null : spec.cutOff, focusEscaped: spec.focusEscaped || null, escapeNotClosed: spec.escapeNotClosed || null, empty: spec.empty === true, dialogMissing: spec.dialogMissing === true },
});
// The options each driver was created with, and the requests its browser "aborted" (UI-WA-24).
const options_ = [];
// The screen objects the stub driver was asked to check (UI-WA-32).
const seen_ = [];
let blockedStub = [];
// What the gate told the driver about the focus of each story it checked (UI-PAL-31).
const focus_ = [];
// stories: story id -> result spec or null (no root)
function stubDriver(root, stories, screens, log) {
  return async (options) => {
    log.push(`create ${options.viewport.width}x${options.viewport.height}`);
    options_.push(options);
    let current = null;
    return {
      async openStory(id) {
        log.push(`open ${id}`);
        current = id;
        const data = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static', `${id}.story.json`), 'utf8'));
        return { ds: data.ds, state: data.state };
      },
      async checkStory(ds, worker, story) {
        focus_.push(`${current}:${story.emulatesFocus}`);
        log.push(`check ${current} ${ds}`);
        return stories[current] === null || stories[current] === undefined ? null : result(stories[current]);
      },
      async checkScreen(baseUrl, screen) {
        seen_.push(screen);
        log.push(`screen ${screen.id} ${baseUrl}${screen.path} steps=${screen.steps.length}`);
        const s = screens[screen.id];
        return s.failed !== undefined ? { failed: s.failed } : result(s);
      },
      takeBlocked() { const t = blockedStub; blockedStub = []; return t; },
      async close() { log.push('close'); },
    };
  };
}
async function scan(root, elements, stories, screens, env, routesText, release, screenIdsText) {
  put(root, 'elements.txt', elements);
  const routes = routesText === undefined ? undefined : path.join(root, 'routes.txt');
  if (routes !== undefined) put(root, 'routes.txt', routesText);
  const screenIds = screenIdsText === undefined ? undefined : path.join(root, 'screen-ids.txt');
  if (screenIds !== undefined) put(root, 'screen-ids.txt', screenIdsText);
  const log = [];
  const saved = process.env.UI_WEB_APP_URL;
  if (env && env.UI_WEB_APP_URL !== undefined) process.env.UI_WEB_APP_URL = env.UI_WEB_APP_URL; else delete process.env.UI_WEB_APP_URL;
  try {
    const out = await gate.runScan({ root, elements: path.join(root, 'elements.txt'), out: path.join(root, 'out'), storybook: 'storybook-static', routes, release: release === true, screenIds }, stubDriver(root, stories, screens || {}, log));
    return { out, log };
  } catch (e) {
    return { error: e, log };
  } finally {
    if (saved === undefined) delete process.env.UI_WEB_APP_URL; else process.env.UI_WEB_APP_URL = saved;
  }
}
(async () => {
  {
    // UI-WA-57: the story of a state with `emulatesFocus` is walked and scanned like every other, and only it is told to skip the focus comparison.
    const root = fx.project();
    const passport = 'src/ui/base/controls/btn/design/btn.json';
    const btn = JSON.parse(fs.readFileSync(path.join(root, passport), 'utf8'));
    btn.states[1].emulatesFocus = true;
    put(root, passport, btn);
    fx.storybook(root, { 'btn--both': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default,hover', color: '2,2,2' } });
    focus_.length = 0;
    const r = await scan(root, 'DS-BTN\nDS-CARD\n', { 'btn--default': {}, 'btn--hover': { unreachable: ['u'] }, 'btn--both': {}, 'card--default': {} });
    eq('UI-WA-57 only the stories that hold the state that carries the key are told', 'btn--both:true btn--default:false btn--hover:true card--default:false', focus_.join(' '));
    eq('UI-WA-57 the other findings of that story stay', 'KEYBOARD-UNREACHABLE src/btn/btn.tsx DS-BTN hover u', r.out.lines.join('\n'));
  }
  {
    // UI-WA-2, UI-PAL-22: the states checked are the resolved ones, so a state that a derived element drops is neither checked nor missing a story.
    const root = fx.project();
    const btn = JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8'));
    const dir = 'src/ui/base/controls/dropper';
    put(root, `${dir}/design/samples/default.html`, '<div data-ds="DS-DROPPER@1" data-fake="5,5,5">d</div>\n');
    const dropper = (extra) => put(root, `${dir}/design/dropper.json`, { level: 'base', id: 'DS-DROPPER', version: 1, extends: 'DS-BTN@1', sizes: [], variants: [], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }], events: [], textSlots: [], styles: btn.styles, ...extra });
    put(root, 'src/dropper/dropper.tsx', '// implements DS-DROPPER@1\nexport const Dropper = 1;\n');
    put(root, 'src/dropper/dropper.stories.tsx', 'export default {};\n');
    const stories = (withHover) => fx.storybook(root, {
      'btn--default': null, 'btn--hover': null, 'card--default': null,
      'dropper--default': { importPath: './src/dropper/dropper.stories.tsx', ds: 'DS-DROPPER', state: 'default', color: '5,5,5' },
      ...(withHover ? { 'dropper--hover': { importPath: './src/dropper/dropper.stories.tsx', ds: 'DS-DROPPER', state: 'hover', color: '6,6,6' } } : {}),
    });
    dropper({});
    stories(false);
    const missing = await scan(root, 'DS-DROPPER\n', { 'dropper--default': {} });
    eq('UI-WA-2 without the key the inherited state is a state of the element, so its missing story is MISSING-STORY', 'MISSING-STORY src/dropper/dropper.tsx DS-DROPPER hover', missing.out.lines.join('\n'));
    dropper({ dropStates: ['hover'] });
    const dropped = await scan(root, 'DS-DROPPER\n', { 'dropper--default': {} });
    eq('UI-WA-2 UI-PAL-22 a state the element drops has no MISSING-STORY', '', dropped.out.lines.join('\n'));
    eq('UI-WA-2 UI-PAL-22 and the one state that is left is checked', 1, dropped.out.count);
    stories(true);
    const named = await scan(root, 'DS-DROPPER\n', { 'dropper--default': {}, 'dropper--hover': {} });
    eq('UI-WA-2 UI-PAL-22 a story that names the dropped state is not checked', 'create 640x480 open dropper--default check dropper--default DS-DROPPER open dropper--hover close', named.log.join(' '));
    eq('UI-WA-2 UI-PAL-22 it is no finding of the gate either, and it counts for no state', '|1', `${named.out.lines.join('\n')}|${named.out.count}`);
  }

  {
    const root = fx.project();
    fx.storybook(root, {});
    const stories = {
      'btn--default': { axe: [['image-alt', 'img']], trap: 'div:nth-child(1) > button:nth-child(2)' },
      'btn--hover': {},
      'card--default': { notVisible: ['a#x'], unreachable: ['span:nth-child(3)'] },
    };
    const r = await scan(root, 'DS-BTN\nDS-CARD\nDS-LONE\n', stories);
    eq('UI-WA-7 the findings are one per line, sorted in byte order, with the fields of the contract',
      ['AXE src/btn/btn.tsx DS-BTN default image-alt img',
        'KEYBOARD-FOCUS-NOT-VISIBLE src/card/card.tsx DS-CARD default a#x',
        'KEYBOARD-TRAP src/btn/btn.tsx DS-BTN default div:nth-child(1) > button:nth-child(2)',
        'KEYBOARD-UNREACHABLE src/card/card.tsx DS-CARD default span:nth-child(3)'].join('\n'), r.out.lines.join('\n'));
    eq('UI-WA-7 a run with findings prints them and exits 1', '1', String(gate.renderScan(r.out).status));
    eq('UI-WA-7 the findings are the whole output', r.out.lines.join('\n') + '\n', gate.renderScan(r.out).text);
    eq('UI-WA-2 the stories checked are those of the components that declare an element of the run: each opened once, a story without parameters is not checked', 'create 640x480 open btn--default check btn--default DS-BTN open btn--hover check btn--hover DS-BTN open btn--other open card--default check card--default DS-CARD close', r.log.join(' '));
    eq('UI-WA-2 a state is checked without a baseline: the fixture has none and every state is counted', 3, r.out.count);
    check('UI-WA-2 the sample files of the Designer are not opened', !r.log.some((l) => /sample|design\//.test(l)));
    eq('UI-WA-7 the raw axe result of each state is kept in --out', true, fs.existsSync(path.join(root, 'out/axe/src/btn/btn.tsx/DS-BTN/hover.json')) && fs.existsSync(path.join(root, 'out/axe/src/card/card.tsx/DS-CARD/default.json')));
    const raw = JSON.parse(fs.readFileSync(path.join(root, 'out/axe/src/btn/btn.tsx/DS-BTN/default.json'), 'utf8'));
    eq('UI-WA-6 incomplete results stay in the artifact JSON and are no finding', 'color-contrast', raw.incomplete[0].id);
    eq('UI-WA-5 UI-WA-24 the artifact of a scan holds axe/ and the record of blocked requests, nothing else', 'axe blocked-requests.txt', fs.readdirSync(path.join(root, 'out')).join(' '));
  }
  {
    const root = fx.project();
    fx.storybook(root, {});
    const clean = { 'btn--default': {}, 'btn--hover': {}, 'card--default': {} };
    const r = await scan(root, 'DS-BTN\nDS-CARD\n', clean);
    eq('UI-WA-7 a clean run prints the OK line with the number of states and exits 0', 'ui-web-a11y: OK (3 states)\n', gate.renderScan(r.out).text);
    eq('UI-WA-7 a clean run exits 0', 0, gate.renderScan(r.out).status);
    const noStory = await scan(fx.project(), 'DS-BTN\n', clean);
    check('UI-WA-8 a built Storybook without a readable index.json is a failed run (exit 1 class), the driver closed', noStory.error !== undefined && /no readable index\.json/.test(noStory.error.message) && noStory.log[noStory.log.length - 1] === 'close', noStory.error && noStory.error.message);
  }
  {
    const root = fx.project();
    fx.storybook(root, { 'btn--hover': null });
    const r = await scan(root, 'DS-BTN\n', { 'btn--default': {} });
    eq('UI-WA-7 a state without a story is MISSING-STORY, as UI-WEB-30 prints it', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', r.out.lines.join('\n'));
    const root2 = fx.project();
    fx.storybook(root2, {});
    const r2 = await scan(root2, 'DS-CARD\n', { 'card--default': null });
    eq('UI-WA-7 a story without the tagged element is NO-ROOT <file> <ID> <state>, as UI-WEB-30 prints it', 'NO-ROOT src/card/card.stories.tsx DS-CARD default', r2.out.lines.join('\n'));
    eq('UI-WA-7 a story without a root counts no state', 0, r2.out.count);
  }
  {
    // UI-WA-46: a component declaring DS-BTN@1 while the element is at 2, with no story for a state
    const root = fx.project();
    fx.storybook(root, { 'btn--hover': null });
    put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign({}, JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), { version: 2 }));
    put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
    const mr = await scan(root, 'DS-BTN\n', { 'btn--default': {} });
    eq('UI-WA-46 UI-WEB-61 without --release the missing story is exactly one DEBT-MISSING-STORY line', 'DEBT-MISSING-STORY src/btn/btn.tsx DS-BTN@1 hover, current version is 2', mr.out.lines.join('\n'));
    eq('UI-WA-46 a run with only debt lines prints them, then the OK line, and exits 0', 'DEBT-MISSING-STORY src/btn/btn.tsx DS-BTN@1 hover, current version is 2\nui-web-a11y: OK (1 states)\n', gate.renderScan(mr.out).text);
    eq('UI-WA-46 the debt run exits 0', 0, gate.renderScan(mr.out).status);
    const rel = await scan(root, 'DS-BTN\n', { 'btn--default': {} }, undefined, undefined, undefined, true);
    eq('UI-WA-46 UI-WEB-34 with --release it is a failing MISSING-STORY', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', rel.out.lines.join('\n'));
    eq('UI-WA-46 with --release the run exits 1', 1, gate.renderScan(rel.out).status);
    put(root, 'src/btn/btn.tsx', '// implements DS-BTN@2\nexport const Btn = 1;\n');
    for (const release of [false, true]) {
      const cur = await scan(root, 'DS-BTN\n', { 'btn--default': {} }, undefined, undefined, undefined, release);
      eq(`UI-WEB-63 UI-WA-46 a component at the current version keeps MISSING-STORY failing (release ${release})`, 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', cur.out.lines.join('\n'));
      eq(`UI-WEB-63 the current-version missing story exits 1 (release ${release})`, 1, gate.renderScan(cur.out).status);
    }
    put(root, 'src/btn/btn.tsx', '// implements DS-BTN@3\nexport const Btn = 1;\n');
    eq('UI-WEB-63 a declaration DEBT does not cover (NEWER) keeps MISSING-STORY failing', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', (await scan(root, 'DS-BTN\n', { 'btn--default': {} })).out.lines.join('\n'));
    put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
    fx.storybook(root, { 'btn--hover': null, 'btn--default': { color: null } });
    const noRoot = await scan(root, 'DS-BTN\n', { 'btn--default': null });
    eq('UI-WEB-63 UI-WA-46 NO-ROOT stays failing next to a debt line', 1, gate.renderScan(noRoot.out).status);
  }
  {
    const root = fx.project();
    fx.storybook(root, {});
    put(root, '.claude/ui-web.json', { viewport: '640x480', screens: [{ id: 'home', path: '/' }, { id: 'login', path: '/login', steps: [{ click: '#x' }] }, { id: 'gone', path: '/gone' }] });
    const screens = { home: { axe: [['color-contrast', 'p']], unreachable: ['body > a:nth-child(2)'], notVisible: ['body > button#b'], trap: 'body > div#d' }, login: { failed: 'step 1' }, gone: { failed: 'status 404' } };
    const r = await scan(root, `${SKIPPED}\n`, {}, screens, { UI_WEB_APP_URL: 'http://localhost:9/' });
    eq('UI-WA-20 a screen\'s findings use - as component, screen as element and the id as state; a screen that could not be checked is SCREEN-FAILED, all sorted',
      ['AXE - screen home color-contrast p',
        'KEYBOARD-FOCUS-NOT-VISIBLE - screen home body > button#b',
        'KEYBOARD-TRAP - screen home body > div#d',
        'KEYBOARD-UNREACHABLE - screen home body > a:nth-child(2)',
        'SCREEN-FAILED - screen gone status 404',
        'SCREEN-FAILED - screen login step 1'].join('\n'), r.out.lines.join('\n'));
    eq('UI-WA-19 each listed screen is opened in array order under the base URL (a trailing slash does not double), with its steps; no story is opened for the skipped line', 'create 640x480 screen home http://localhost:9/ steps=0 screen login http://localhost:9/login steps=1 screen gone http://localhost:9/gone steps=0 close', r.log.join(' '));
    eq('UI-WA-4 a skipped element list with screens runs the screens only; the screens are the states counted', 3, r.out.count);
    check('UI-WA-19 a screen checked has its axe result kept, a failed one has none', fs.existsSync(path.join(root, 'out/axe/screens/home.json')) && !fs.existsSync(path.join(root, 'out/axe/screens/login.json')));
    const both = await scan(root, 'DS-CARD\n', { 'card--default': {} }, { home: {}, login: {}, gone: {} }, { UI_WEB_APP_URL: 'http://localhost:9' });
    eq('UI-WA-21 the listed screens are checked together with the elements of the run', 'ui-web-a11y: OK (4 states)\n', gate.renderScan(both.out).text);
    // UI-WA-24: the origin of the application reaches the browser, the aborted requests land in the artifact.
    eq('UI-WA-24 the driver is created with the origin of UI_WEB_APP_URL (path and slash dropped, localhost kept)', 'http://localhost:9', options_[options_.length - 1].appOrigin);
    blockedStub = [{ url: 'https://cdn.example/x.js', where: 'screen login' }, { url: 'https://api.example/list', where: 'screen home' }, { url: 'https://cdn.example/x.js', where: 'screen login' }];
    const rec = await scan(root, `${SKIPPED}\n`, {}, { home: {}, login: {}, gone: {} }, { UI_WEB_APP_URL: 'http://localhost:9' });
    eq('UI-WA-24 a blocked request is no finding', 'ui-web-a11y: OK (3 states)\n', gate.renderScan(rec.out).text);
    eq('UI-WA-24 each aborted request is recorded as URL and state, sorted, once', 'https://api.example/list screen home\nhttps://cdn.example/x.js screen login\n', fs.readFileSync(path.join(root, 'out/blocked-requests.txt'), 'utf8'));
    const quiet = await scan(root, `${SKIPPED}\n`, {}, { home: {}, login: {}, gone: {} }, { UI_WEB_APP_URL: 'http://localhost:9' });
    eq('UI-WA-24 the record exists and is empty when nothing was aborted', '', fs.readFileSync(path.join(root, 'out/blocked-requests.txt'), 'utf8') + (quiet.error ? 'error' : ''));
    // UI-WA-26: a cut-off walk is no finding but is recorded, one line per state; no file when none is cut off.
    const cut = await scan(root, 'DS-CARD\n', { 'card--default': { cutOff: 200 } }, { home: { cutOff: 200 }, login: {}, gone: {} }, { UI_WEB_APP_URL: 'http://localhost:9' });
    eq('UI-WA-26 a cut-off walk is no finding', 'ui-web-a11y: OK (4 states)\n', gate.renderScan(cut.out).text);
    eq('UI-WA-26 walk-cut-off.txt has one line per cut-off state: element, state, the number reached; screen and its id for a screen', 'DS-CARD default 200\nscreen home 200\n', fs.readFileSync(path.join(root, 'out/walk-cut-off.txt'), 'utf8'));
    const whole = await scan(root, 'DS-CARD\n', { 'card--default': {} }, { home: {}, login: {}, gone: {} }, { UI_WEB_APP_URL: 'http://localhost:9' });
    eq('UI-WA-26 the file is not written when no walk is cut off (a file of an earlier run is gone)', false, fs.existsSync(path.join(root, 'out/walk-cut-off.txt')) || whole.error !== undefined);
    const badUrl = await scan(root, `${SKIPPED}\n`, {}, {}, { UI_WEB_APP_URL: 'not a url' });
    check('UI-WA-24 a base URL that is not a URL is a usage error before the driver is created', badUrl.error !== undefined && /is not a URL/.test(badUrl.error.message) && badUrl.log.length === 0, badUrl.error && badUrl.error.message);
    const none = await scan(root, `${SKIPPED}\n`, {}, { home: {}, login: {}, gone: {} }, { UI_WEB_APP_URL: 'http://localhost:9' });
    eq('UI-WA-21 with no list of screens (a push, a release) a run with no element checks every listed screen', 'ui-web-a11y: OK (3 states)\n', gate.renderScan(none.out).text);
    // UI-WA-93, UI-WA-95: `screenIds` narrows what is opened; the route check still counts every listed screen.
    const narrow = await scan(root, `${SKIPPED}\n`, {}, { home: {} }, { UI_WEB_APP_URL: 'http://localhost:9' }, '/\n/login\n/gone\n/other\n', false, 'home\n');
    eq('UI-WA-95 only the named screens are opened', 'create 640x480 screen home http://localhost:9/ steps=0 close', narrow.log.join(' '));
    eq('UI-WA-95 a screen left out stays a covered route and only the uncovered one is a finding', 'ROUTE-NOT-COVERED /other', narrow.out.lines.join('\n'));
    const nothing = await scan(root, `${SKIPPED}\n`, {}, {}, { UI_WEB_APP_URL: 'http://localhost:9' }, undefined, false, '');
    eq('UI-WA-95 an empty list and no element opens no browser', '|0', `${nothing.log.join(' ')}|${nothing.out.count}`);
    const stranger = await scan(root, `${SKIPPED}\n`, {}, {}, { UI_WEB_APP_URL: 'http://localhost:9' }, undefined, false, 'nope\n');
    check('UI-WA-95 an id that is no listed screen is a usage error before the driver is created', stranger.error !== undefined && /"nope" is not a listed screen/.test(stranger.error.message) && stranger.log.length === 0, stranger.error && stranger.error.message);
    const noUrl = await scan(root, `${SKIPPED}\n`, {}, {}, {});
    check('UI-WA-18 screens listed with no base URL are a usage error before the driver is created', noUrl.error !== undefined && /UI_WEB_APP_URL/.test(noUrl.error.message) && noUrl.log.length === 0, noUrl.error && noUrl.error.message);
  }
  {
    const root = fx.project();
    fx.storybook(root, {});
    const empty = await scan(root, `${SKIPPED}\n`, {});
    eq('UI-WA-4 a skipped list and no screen checks nothing', 'ui-web-a11y: OK (0 states)\n', gate.renderScan(empty.out).text);
    check('UI-WA-4 and opens no story', !empty.log.some((l) => l.startsWith('open ')));
    const same = await scan(root, 'DS-BTN\nDS-BTN\n', { 'btn--default': { axe: [['image-alt', 'img']] }, 'btn--hover': { axe: [['image-alt', 'img']] } });
    eq('UI-WA-7 an element named twice is checked once (lines are unique)', 2, same.out.lines.length);
  }
  {
    const root = fx.project();
    fx.storybook(root, {});
    put(root, 'e2e/sign-in.js', 'window.signedIn = true;\n');
    put(root, '.claude/ui-web.json', { viewport: '640x480', screens: [
      { id: 'login', path: '/login', setup: 'e2e/sign-in.js', states: [{ name: 'empty' }, { name: 'error', path: '/login?e=1', steps: [{ fill: '#email', value: '' }, { click: '#go' }] }] },
      { id: 'home', path: '/' },
    ] });
    const screens = { 'login/empty': { axe: [['color-contrast', 'p']], cutOff: 200 }, 'login/error': { failed: 'step 2' }, home: { axe: [['label', 'input']] } };
    seen_.length = 0;
    blockedStub = [{ url: 'https://api.example/x', where: 'screen login/error' }];
    const r = await scan(root, `${SKIPPED}\n`, {}, screens, { UI_WEB_APP_URL: 'http://localhost:9/' });
    eq('UI-WA-32 a state writes <screen-id>/<state-name> where the id stands; a flat entry keeps the bare id', ['AXE - screen home label input', 'AXE - screen login/empty color-contrast p', 'SCREEN-FAILED - screen login/error step 2'].join('\n'), r.out.lines.join('\n'));
    eq('UI-WA-27 each state is opened on its own, in array order, with its own path and steps', 'create 640x480 screen login/empty http://localhost:9/login steps=0 screen login/error http://localhost:9/login?e=1 steps=2 screen home http://localhost:9/ steps=0 close', r.log.join(' '));
    eq('UI-WA-27 each state counts as a state checked', 3, r.out.count);
    eq('UI-WA-28 the driver gets the text of the script for every state of the screen and the screen, the state (null for a flat entry) and the path', JSON.stringify([
      { screen: 'login', state: 'empty', path: '/login', setup: 'window.signedIn = true;\n' },
      { screen: 'login', state: 'error', path: '/login?e=1', setup: 'window.signedIn = true;\n' },
      { screen: 'home', state: null, path: '/', setup: null },
    ]), JSON.stringify(seen_.map((x) => ({ screen: x.screen, state: x.state, path: x.path, setup: x.setup }))));
    check('UI-WA-32 the raw axe result of a state is kept under the screen id, a flat entry as before, a failed state has none', fs.existsSync(path.join(root, 'out/axe/screens/login/empty.json')) && fs.existsSync(path.join(root, 'out/axe/screens/home.json')) && !fs.existsSync(path.join(root, 'out/axe/screens/login/error.json')));
    eq('UI-WA-32 the blocked-requests record carries the state as the label gave it', 'https://api.example/x screen login/error\n', fs.readFileSync(path.join(root, 'out/blocked-requests.txt'), 'utf8'));
    eq('UI-WA-32 the walk-cut-off record writes the state', 'screen login/empty 200\n', fs.readFileSync(path.join(root, 'out/walk-cut-off.txt'), 'utf8'));
  }
  {
    // UI-WA-33, UI-WA-35, UI-WA-36, UI-WA-37, UI-WA-38: the dialog lines and KEYBOARD-EMPTY of a screen state, never of a story state
    const root = fx.project();
    fx.storybook(root, {});
    put(root, '.claude/ui-web.json', { viewport: '640x480', screens: [
      { id: 'modal', path: '/m', dialog: '#d', steps: [{ click: '#open' }] },
      { id: 'settings', path: '/s', states: [{ name: 'open', dialog: '#s' }, { name: 'gone', dialog: '#nope' }, { name: 'stuck', dialog: '#e' }, { name: 'blank' }, { name: 'blank-ok', allowEmpty: true }, { name: 'bad', dialog: '##' }] },
      { id: 'flat-empty', path: '/e' },
      { id: 'flat-ok', path: '/o', allowEmpty: true },
    ] });
    const screens = {
      modal: { focusEscaped: 'body > button#x' },
      'settings/open': {},
      'settings/gone': { dialogMissing: true, axe: [['color-contrast', 'p']] },
      'settings/stuck': { escapeNotClosed: 'body > div#e' },
      'settings/blank': { empty: true },
      'settings/blank-ok': { empty: true },
      'settings/bad': { failed: 'dialog' },
      'flat-empty': { empty: true },
      'flat-ok': { empty: true },
    };
    seen_.length = 0;
    const r = await scan(root, 'DS-BTN\n', { 'btn--default': { empty: true, focusEscaped: 'body', escapeNotClosed: 'body > div', dialogMissing: true }, 'btn--hover': {} }, screens, { UI_WEB_APP_URL: 'http://localhost:9' });
    eq('UI-WA-33 UI-WA-35 UI-WA-36 UI-WA-37 the four lines have the fields of a screen line, the state written as <id>/<state-name>, DIALOG-MISSING carries the selector as written; a story state gets none of them; allowEmpty turns off KEYBOARD-EMPTY only',
      ['AXE - screen settings/gone color-contrast p',
        'DIALOG-ESCAPE-NOT-CLOSED - screen settings/stuck body > div#e',
        'DIALOG-FOCUS-ESCAPED - screen modal body > button#x',
        'DIALOG-MISSING - screen settings/gone #nope',
        'KEYBOARD-EMPTY - screen flat-empty',
        'KEYBOARD-EMPTY - screen settings/blank',
        'SCREEN-FAILED - screen settings/bad dialog'].join('\n'), r.out.lines.join('\n'));
    eq('UI-WA-33 UI-WA-38 the driver is given the dialog selector and the allowEmpty flag of every state (allowEmpty false when not written)', JSON.stringify([
      ['modal', '#d', false], ['settings/open', '#s', false], ['settings/gone', '#nope', false], ['settings/stuck', '#e', false], ['settings/blank', undefined, false], ['settings/blank-ok', undefined, true], ['settings/bad', '##', false], ['flat-empty', undefined, false], ['flat-ok', undefined, true],
    ]), JSON.stringify(seen_.map((x) => [x.id, x.dialog, x.allowEmpty])));
    eq('UI-WA-33 a state with a missing dialog still keeps its axe result', true, fs.existsSync(path.join(root, 'out/axe/screens/settings/gone.json')));
  }
  await require('./ui-a11y-dialog-cases.cjs').dialogCases({ check, eq }, fx.repo, {"walk":"UI-WA-35","start":"UI-WA-35","empty":"UI-WA-37","dialog":"UI-WA-33"});
  {
    const core = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
    // A bound that does not fire would leave the first promise pending for ever and Node would end the file silently, so each
    // call is raced against a timer of its own and a hang is a named failure.
    const bounded = async (promise) => {
      let timer;
      const hung = new Promise((resolve) => { timer = setTimeout(() => resolve('hung'), 3000); });
      try { return await Promise.race([promise, hung]); } finally { clearTimeout(timer); }
    };
    eq('UI-WA-30 a promise that never settles is cut off at the bound', false, await bounded(core.settlesWithin(new Promise(() => {}), 20)));
    eq('UI-WA-30 a promise that settles in time is not', true, await bounded(core.settlesWithin(new Promise((r) => setTimeout(r, 5)), 2000)));
    eq('UI-WA-30 a promise that rejects has settled (the caller reads the failure itself)', true, await bounded(core.settlesWithin(Promise.reject(new Error('x')), 2000)));
  }
  // ---- route coverage (UI-WA-39..44): the matching, the findings and the scan against a stub driver
  {
    const screensLib = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screens.cjs'));
    const m = (route, p) => screensLib.routeMatches(route, p);
    eq('UI-WA-40 equal segments match', true, m('/hero', '/hero'));
    eq('UI-WA-40 a :name segment matches any one non-empty segment', true, m('/hero/:id', '/hero/42'));
    eq('UI-WA-40 a trailing slash is dropped on the path', true, m('/hero/:id', '/hero/42/'));
    eq('UI-WA-40 a trailing slash is dropped on the route', true, m('/hero/', '/hero'));
    eq('UI-WA-40 the query is ignored on the path', true, m('/hero/:id', '/hero/42?tab=2'));
    eq('UI-WA-40 the query is ignored on the route', true, m('/hero?x=1', '/hero'));
    eq('UI-WA-40 the root matches the root only', true, m('/', '/') && m('/', '/?a=1') && !m('/', '/hero') && !m('/:id', '/'));
    eq('UI-WA-40 :name does not match a missing segment', false, m('/hero/:id', '/hero'));
    eq('UI-WA-40 :name does not match two segments', false, m('/hero/:id', '/hero/42/edit'));
    eq('UI-WA-40 :name does not match an empty segment', false, m('/hero/:id', '/hero//'));
    eq('UI-WA-40 a literal segment is case-sensitive', false, m('/Hero', '/hero'));
    eq('UI-WA-40 there is no other wildcard', false, m('/hero/*', '/hero/42') || m('/hero/{id}', '/hero/42'));
    eq('UI-WA-40 a different literal does not match', false, m('/heroes', '/hero'));

    const flat = (id, p) => ({ id, path: p, steps: [] });
    const lines = (routes, screens) => screensLib.routeFindings(routes, screens).sort().join('\n');
    eq('UI-WA-41 a covered route and a matching screen give no finding', '', lines(['/', '/hero/:id'], [flat('home', '/'), flat('hero', '/hero/42?tab=2')]));
    eq('UI-WA-41 a route no screen matches is ROUTE-NOT-COVERED, as printed', 'ROUTE-NOT-COVERED /about/', lines(['/', '/about/'], [flat('home', '/')]));
    eq('UI-WA-41 a screen no route matches is SCREEN-NO-ROUTE with its path and query as the config gives them', 'SCREEN-NO-ROUTE - screen hero /hero/42?tab=2', lines(['/'], [flat('home', '/'), flat('hero', '/hero/42?tab=2')]));
    eq('UI-WA-41 a route printed twice is judged once', 'ROUTE-NOT-COVERED /x', lines(['/', '/x', '/x'], [flat('home', '/')]));
    const states = { id: 'login', path: '/login', states: [{ name: 'empty', steps: [] }, { name: 'err', path: '/login/failed', steps: [] }] };
    eq('UI-WA-40 a state without a path of its own matches through the path of the screen, one with a path through its own', '', lines(['/login', '/login/failed'], [states]));
    eq('UI-WA-41 a state is written <screen>/<state>, and the screen path does not match for a state with a path of its own', 'ROUTE-NOT-COVERED /other\nSCREEN-NO-ROUTE - screen login/err /login/failed', lines(['/login', '/other'], [states]));
    const onlyOwn = { id: 'wiz', path: '/wiz', states: [{ name: 'one', path: '/wiz/1', steps: [] }, { name: 'two', path: '/wiz/2', steps: [] }] };
    eq('UI-WA-40 a screen whose states all have a path does not match through its own path', 'ROUTE-NOT-COVERED /wiz', lines(['/wiz', '/wiz/1', '/wiz/2'], [onlyOwn]));

    eq('UI-WA-42 blank lines are ignored and the routes are kept as printed', '/ /hero/:id', screensLib.parseRoutes('\n/\n  \n/hero/:id\r\n').join(' '));
    const bad = (text) => { try { screensLib.parseRoutes(text); return null; } catch (e) { return e instanceof screensLib.RoutesError ? e.message : 'wrong error'; } };
    eq('UI-WA-42 a line that does not start with a slash is malformed', 'the routes command printed a line that is not a route: hero', bad('/\nhero\n'));
    eq('UI-WA-42 an indented route is malformed', 'the routes command printed a line that is not a route:  /x', bad(' /x\n'));
    eq('UI-WA-42 an output with no route is an error', 'the routes command printed no route', bad(''));
    eq('UI-WA-42 a blank-only output is an error', 'the routes command printed no route', bad('\n \n'));

    // The scan: the findings join the others, are sorted with them, and need no browser.
    const root = fx.project();
    fx.storybook(root, {});
    put(root, '.claude/ui-web.json', { viewport: '640x480', screens: [{ id: 'home', path: '/' }, { id: 'hero', path: '/hero/42?tab=2' }, { id: 'gone', path: '/gone' }] });
    const env = { UI_WEB_APP_URL: 'http://localhost:9' };
    const specs = { home: {}, hero: {}, gone: { failed: 'status 404' } };
    seen_.length = 0;
    const r = await scan(root, `${SKIPPED}\n`, {}, specs, env, '/\n/hero/:id\n/about\n');
    eq('UI-WA-41 the findings of the route check are sorted with the others, a screen that failed to open is still judged', 'ROUTE-NOT-COVERED /about\nSCREEN-FAILED - screen gone status 404\nSCREEN-NO-ROUTE - screen gone /gone', r.out.lines.join('\n'));
    eq('UI-WA-41 the exit is 1', 1, gate.renderScan(r.out).status);
    const clean = await scan(root, `${SKIPPED}\n`, {}, { home: {}, hero: {}, gone: {} }, env, '/\n/hero/:id\n/gone\n');
    eq('UI-WA-41 everything covered: the OK line, the route check adds no state', 'ui-web-a11y: OK (3 states)\n', gate.renderScan(clean.out).text);
    const off = await scan(root, `${SKIPPED}\n`, {}, { home: {}, hero: {}, gone: {} }, env);
    eq('UI-WA-39 without a routes file there is no route finding', 'ui-web-a11y: OK (3 states)\n', gate.renderScan(off.out).text);

    // UI-WA-44: coverage on, no element, no screen: every route is uncovered and no browser is started.
    const bare = fx.project();
    fx.storybook(bare, {});
    const none = await scan(bare, `${SKIPPED}\n`, {}, {}, {}, '/\n/hero/:id\n');
    eq('UI-WA-44 every route is ROUTE-NOT-COVERED', 'ROUTE-NOT-COVERED /\nROUTE-NOT-COVERED /hero/:id', none.out.lines.join('\n'));
    eq('UI-WA-44 the exit is 1', 1, gate.renderScan(none.out).status);
    eq('UI-WA-41 the check needs no browser: the driver is never created', '', none.log.join(' '));
    // UI-WA-42: a routes file with no route or a malformed line is a failed run, before any driver exists.
    const empty = await scan(bare, `${SKIPPED}\n`, {}, {}, {}, '\n');
    check('UI-WA-42 an empty routes file is a failed run, not a pass', empty.error !== undefined && /printed no route/.test(empty.error.message) && empty.log.length === 0, empty.error && empty.error.message);
    const malformed = await scan(root, `${SKIPPED}\n`, {}, specs, env, '/\nabout\n');
    check('UI-WA-42 a malformed line is a failed run, no screen is opened', malformed.error !== undefined && /not a route: about/.test(malformed.error.message) && malformed.log.length === 0, malformed.error && malformed.error.message);
  }
  // ---- the real command: check-routes and scan --routes (UI-WA-41, UI-WA-42, UI-WA-44)
  {
    const root = fx.project({ layer: true });
    fx.storybook(root, {});
    put(root, 'elements.txt', `${SKIPPED}\n`);
    const cli = (args) => run(A11Y, args.concat(['--root', root]));
    put(root, 'good.txt', '/\n/hero/:id\n');
    eq('UI-WA-42 check-routes accepts a route list', 0, cli(['check-routes', '--routes', path.join(root, 'good.txt')]).status);
    put(root, 'none.txt', '\n');
    const none = cli(['check-routes', '--routes', path.join(root, 'none.txt')]);
    eq('UI-WA-42 check-routes on an empty list is exit 1', 1, none.status);
    eq('UI-WA-42 with the one message', 'ui-web-a11y: the routes command printed no route\n', none.stderr);
    put(root, 'bad.txt', '/ok\nnope\n');
    const bad = cli(['check-routes', '--routes', path.join(root, 'bad.txt')]);
    eq('UI-WA-42 check-routes on a malformed line is exit 1', 1, bad.status);
    eq('UI-WA-42 with the one message naming the line', 'ui-web-a11y: the routes command printed a line that is not a route: nope\n', bad.stderr);
    eq('UI-WA-42 check-routes needs --routes (usage, exit 2)', 2, cli(['check-routes']).status);
    eq('UI-WA-42 check-routes takes no other option (exit 2)', 2, cli(['check-routes', '--routes', path.join(root, 'good.txt'), '--out', 'o']).status);
    eq('UI-WA-42 self-test takes no --routes (exit 2)', 2, cli(['self-test', '--routes', path.join(root, 'good.txt')]).status);
    eq('UI-WA-42 an unreadable routes file is a usage error (exit 2)', 2, cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o'), '--routes', path.join(root, 'missing.txt')]).status);
    // No screen and no element: the real command, no browser on this machine needed.
    const scanned = cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o'), '--routes', path.join(root, 'good.txt')]);
    eq('UI-WA-44 scan with routes and nothing to open prints every route as uncovered', 'ROUTE-NOT-COVERED /\nROUTE-NOT-COVERED /hero/:id\n', scanned.stdout);
    eq('UI-WA-44 and exits 1', 1, scanned.status);
    const badScan = cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o'), '--routes', path.join(root, 'bad.txt')]);
    eq('UI-WA-42 scan with a malformed routes file is exit 1 with no finding line', '1 ', `${badScan.status} ${badScan.stdout}`);
  }

  // ---- the worked example of a11y.md is real: it loads, covers its own routes and sets the variable in both hooks
  {
    const topic = read('a11y.md');
    const fences = [...topic.matchAll(/```(json|yaml)\n([\s\S]*?)\n```/g)].map((m) => ({ kind: m[1], text: m[2] }));
    const example = fences[fences.length - 2];
    const hook = fences[fences.length - 1];
    check('UI-WA-41 the screens part ends with one JSON example and one hook example', example && example.kind === 'json' && hook && hook.kind === 'yaml');
    const root = tmp('ui-web-a11y-example');
    put(root, 'e2e/sign-in.js', 'window.signedIn = true;\n');
    put(root, '.claude/ui-web.json', JSON.parse(example.text));
    const cfg = loadConfig(root);
    const keys = new Set();
    for (const s of cfg.screens) { for (const k of Object.keys(s)) keys.add(k); for (const st of s.states || []) for (const k of Object.keys(st)) keys.add(k); }
    check('UI-WA-41 the example uses setup, fill, dialog and allowEmpty', ['setup', 'dialog', 'allowEmpty'].every((k) => keys.has(k)) && example.text.includes('"fill"'), [...keys].join(' '));
    const screensLib = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screens.cjs'));
    eq('UI-WA-41 the routes the hook command prints in the text cover the example exactly', '', screensLib.routeFindings(['/dashboard', '/login', '/maintenance'], cfg.screens).join('\n'));
    check('UI-WA-39 the hook example sets UI_WEB_ROUTES in both hooks', hook.text.split('UI_WEB_ROUTES:').length === 3 && hook.text.includes('.ui-web-a11y-project:') && hook.text.includes('.ui-web-a11y-release-project:'));
    check('UI-WA-41 a11y.md explains the two route findings', topic.includes('`ROUTE-NOT-COVERED <route>`') && topic.includes('`SCREEN-NO-ROUTE - screen <id>'));
  }

  next();
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });

// ---- the body of the two jobs, run (UI-WA-4, UI-WA-5, UI-WA-13, UI-WA-14, UI-WA-18, UI-WA-21) --------------------------
function stubs(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['npm', 'npx', 'pnpm', 'yarn']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\n`, { mode: 0o755 });
  // A pass-through for rm unless RACE_APP_RM is set (UI-WA-18: the forced interleaving of the stop, tests/lib/ui-a11y-stop-race.cjs).
  fs.writeFileSync(path.join(bin, 'rm'), require('./ui-a11y-stop-race.cjs').rmStandIn(), { mode: 0o755 });
  // The two commands of ui-web-a11y.cjs need a browser: log them and exit with the chosen status. Every other
  // `node` call (select, the config reader, the readiness probe, an application) is the real one.
  fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh
case "$*" in
  *ui-web-a11y.cjs*) case "$2" in check-routes) exec "$REAL_NODE" "$@" ;; esac
    echo "node $*" >> "$STUB_LOG"
    args="$*"
    case "$args" in *--routes*) file="\${args##*--routes }"; cat "\${file%% *}" > "$STUB_LOG.routes" ;; esac
    case "$2" in
      self-test) exit "\${STUB_SELFTEST_STATUS:-0}" ;;
      *) exit "\${STUB_SCAN_STATUS:-0}" ;;
    esac ;;
esac
exec "$REAL_NODE" "$@"
`, { mode: 0o755 });
  return bin;
}
const STUB_HOME = tmp('ui-web-a11y-stubs');
function jobProject(uiWebConfig) {
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  // The consumer's own Storybook, as the lockfile install provides it (UI-WEB-44).
  put(root, 'node_modules/storybook/package.json', '{}');
  // The config is part of the base commit: a changed config selects every element (UI-WEB-39).
  if (uiWebConfig) put(root, '.claude/ui-web.json', uiWebConfig);
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\n');
  const origin = tmp('ui-web-a11y-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  put(root, 'package-lock.json', '{}');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  return root;
}
function job(root, mode, env, script) {
  const log = path.join(root, 'stub.log');
  fs.rmSync(log, { force: true });
  fs.rmSync(`${log}.routes`, { force: true });
  // A directory of this test's own: the stubs include a `node` wrapper, which must never reach the shared temp directory
  // where the other tests keep their stand-ins for npm.
  const bin = stubs(STUB_HOME);
  const r = cp.spawnSync('sh', [script || '.claude/stack/ui-web/tooling/ui-web-a11y-job.sh'].concat(mode === null ? [] : [mode]), {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, REAL_NODE: process.execPath,
      UI_WEB_STORYBOOK_BUILD: 'sh tools/build.sh', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
      // The preflight (UI-WA-23) reads the image: the default is the table's, and a CI_JOB_IMAGE of the host would win.
      UI_WEB_IMAGE: `$CI_REGISTRY_IMAGE/agent-core-ui-web:${table['Layer image tag']}`, CI_JOB_IMAGE: '',
    }, env || {}),
  });
  // The store options of scan hold a temporary directory: the calls are compared without them, and `stores` keeps the mode of each scan.
  const logged = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter((l) => l !== '') : [];
  const stores = logged.map((l) => (/ --store (\S+) --store-dir \S+/.exec(l) || [])[1]).filter((m) => m !== undefined);
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, stores, calls: logged.map((l) => l.replace(/ --store \S+ --store-dir \S+/, '')) };
}
const NPM_CI = 'npm ci --no-audit --no-fund';
const SELF = 'node .claude/stack/ui-web/tooling/ui-web-a11y.cjs self-test';
const SCAN = 'node .claude/stack/ui-web/tooling/ui-web-a11y.cjs scan --elements ui-web-a11y/elements.txt --out ui-web-a11y';
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const { dead } = require('./pid-probe.cjs');
// The lines the select of a job writes to standard error ahead of everything the job itself says.
const SELECT_LINES = /^ui-affected: [^\n]*\n(?:reason: [^\n]*\n)*/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function next() {
  jobCases().then(() => finish('the accessibility gate: the config key screens, the usage errors, the scan against a stub driver (stories, screens, finding lines, order, OK line, artifacts), the fragment, the index, the pinned versions and the body of the two jobs (skip, the lockfile install, self-test before scan, the application started, awaited and stopped)'))
    .catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
}

async function jobCases() {
  {
    const root = jobProject();
    put(root, 'README.md', 'changed\n');
    fx.commitAll(root, 'docs only');
    const r = job(root, 'mr');
    eq('UI-WA-4 an empty selection and no screen ends the job green (exit)', 0, r.status);
    check('UI-WA-4 it prints the select line and then its own skipped line', r.stdout.trim() === `${SKIPPED}\nui-web-a11y: skipped (no affected element)`, r.stdout);
    eq('UI-WA-4 it installs nothing, builds nothing, runs no self-test and no scan', '', r.calls.join('\n'));
    eq('UI-WA-5 the element list is in the artifact directory', `${SKIPPED}\n`, fs.readFileSync(path.join(root, 'ui-web-a11y/elements.txt'), 'utf8'));
  }
  {
    // UI-WA-4, UI-WEB-286: select also prints the screens and layouts of the screenshot comparison; this job reads the element IDs only
    const SCREEN = 'src/features/profile/screens/home';
    const addScreen = (root) => {
      put(root, `${SCREEN}/design/samples/default.html`, '<p></p>');
      put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] });
    };
    const only = jobProject();
    addScreen(only);
    fx.commitAll(only, 'a screen');
    const o = job(only, 'mr');
    eq('UI-WA-4 a run that selects a screen and no element ends green at once (exit)', 0, o.status);
    eq('UI-WA-4 it prints the select output and its own skipped line', `screen ${SCREEN}\nui-web-a11y: skipped (no affected element)`, o.stdout.trim());
    eq('UI-WA-4 it installs nothing, builds nothing, runs no self-test and no scan', '', o.calls.join('\n'));
    const both = jobProject();
    addScreen(both);
    put(both, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
    fx.commitAll(both, 'a screen and a card');
    const b = job(both, 'mr');
    eq('UI-WA-4 UI-WA-5 a run that selects an element and a screen scans the element only', [NPM_CI, 'built', SELF, SCAN].join('\n'), b.calls.join('\n'));
    eq('UI-WA-4 the element list holds the IDs and no screen line', 'DS-CARD\n', fs.readFileSync(path.join(both, 'ui-web-a11y/elements.txt'), 'utf8'));
    eq('UI-WA-4 the whole output of select is kept beside it', `DS-CARD\nscreen ${SCREEN}\n`, fs.readFileSync(path.join(both, 'ui-web-a11y/select.txt'), 'utf8'));
    eq('UI-WA-13 the exit status is that of a clean scan', 0, b.status);
  }
  {
    const root = jobProject();
    put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
    fx.commitAll(root, 'card');
    const r = job(root, 'mr');
    eq('UI-WA-5 a selected set: the lockfile install and nothing else, Storybook build, self-test, then scan', [NPM_CI, 'built', SELF, SCAN].join('\n'), r.calls.join('\n'));
    eq('UI-WA-5 UI-WA-13 the job passes the status of a clean run through', 0, r.status);
    eq('UI-WA-4 the job uses the select of the screenshot jobs: its list is the artifact\'s first file', 'DS-CARD\n', fs.readFileSync(path.join(root, 'ui-web-a11y/elements.txt'), 'utf8'));
    const st = job(root, 'mr', { STUB_SELFTEST_STATUS: '1' });
    eq('UI-WA-13 a failing self-test ends the job with its status', 1, st.status);
    eq('UI-WA-13 and the scan never runs', [NPM_CI, 'built', SELF].join('\n'), st.calls.join('\n'));
    eq('UI-WA-8 UI-WA-13 the job passes the status of scan through (1)', 1, job(root, 'mr', { STUB_SCAN_STATUS: '1' }).status);
    eq('UI-WA-8 UI-WA-13 the job passes the status of scan through (2)', 2, job(root, 'mr', { STUB_SCAN_STATUS: '2' }).status);
    eq('UI-WA-3 the mr mode needs the target branch of the merge request', 1, job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
    eq('UI-WA-3 no mode is a usage error', 2, job(root, null).status);
    eq('UI-WA-3 an unknown mode is a usage error', 2, job(root, 'both').status);
  }
  {
    const root = jobProject();
    const r = job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
    eq('UI-WA-3 the full mode selects the whole palette with no merge request variable', 'DS-BTN\nDS-CARD\nDS-LONE\n', fs.readFileSync(path.join(root, 'ui-web-a11y/elements.txt'), 'utf8'));
    eq('UI-WA-3 the full mode runs the self-test and the scan with --release (UI-WA-46)', [NPM_CI, 'built', SELF, `${SCAN} --release`].join('\n'), r.calls.join('\n'));
  }
  // ---- UI-WEB-67, UI-WA-3, UI-WA-46: the push to the default branch runs the whole palette WITHOUT --release; auto follows the pipeline
  {
    const root = jobProject();
    const r = job(root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
    eq('UI-WEB-67 UI-WA-3 the push mode selects the whole palette with no merge request variable', 'DS-BTN\nDS-CARD\nDS-LONE\n', fs.readFileSync(path.join(root, 'ui-web-a11y/elements.txt'), 'utf8'));
    eq('UI-WEB-67 UI-WA-46 the push mode runs the self-test and the scan WITHOUT --release', [NPM_CI, 'built', SELF, SCAN].join('\n'), r.calls.join('\n'));
    eq('UI-WEB-67 the push mode passes the status of scan through', 1, job(root, 'push', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '', STUB_SCAN_STATUS: '1' }).status);
    const auto = job(root, 'auto', { CI_PIPELINE_SOURCE: 'push', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
    eq('UI-WEB-67 the auto mode on a push pipeline is the push mode: the whole palette, no --release', [NPM_CI, 'built', SELF, SCAN].join('\n'), auto.calls.join('\n'));
    eq('UI-WEB-67 the auto mode on a push pipeline selects the whole palette', 'DS-BTN\nDS-CARD\nDS-LONE\n', fs.readFileSync(path.join(root, 'ui-web-a11y/elements.txt'), 'utf8'));
  }
  {
    const root = jobProject();
    put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
    fx.commitAll(root, 'card');
    const auto = job(root, 'auto', { CI_PIPELINE_SOURCE: 'merge_request_event' });
    eq('UI-WEB-67 the auto mode on a merge request pipeline is the mr mode: the elements of the change only', 'DS-CARD\n', fs.readFileSync(path.join(root, 'ui-web-a11y/elements.txt'), 'utf8'));
    eq('UI-WEB-67 the auto mode on a merge request pipeline scans without --release', [NPM_CI, 'built', SELF, SCAN].join('\n'), auto.calls.join('\n'));
    check('UI-WEB-67 the auto mode on a merge request pipeline still needs the target branch', job(root, 'auto', { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status === 1);
  }
  // ---- UI-WA-5, UI-WEB-33: the Storybook build command is resolved by the screenshot job body, as for every job
  {
    const root = jobProject();
    const unset = job(root, 'full', { UI_WEB_STORYBOOK_BUILD: '' });
    eq('UI-WEB-33 no variable and no stack/angular: the bare command', [NPM_CI, 'npx storybook build -o storybook-static', SELF, `${SCAN} --release`].join('\n'), unset.calls.join('\n'));
    put(root, '.claude/stack/angular/tooling/angular-storybook-build.sh', '#!/bin/sh\necho angular-built >> "$STUB_LOG"\n');
    put(root, '.claude/stack/angular/layer.json', fs.readFileSync(path.join(fx.repo, 'stack', 'angular', 'layer.json'), 'utf8'));
    const ng = job(root, 'full', { UI_WEB_STORYBOOK_BUILD: '' });
    eq('UI-WEB-33 UI-ANG-37 no variable and stack/angular vendored: the Angular script builds', [NPM_CI, 'angular-built', SELF, `${SCAN} --release`].join('\n'), ng.calls.join('\n'));
    const own = job(root, 'full');
    eq('UI-WEB-33 the consumer\'s value wins over the Angular script, as written', [NPM_CI, 'built', SELF, `${SCAN} --release`].join('\n'), own.calls.join('\n'));
    check('UI-WEB-33 the job script holds no second copy of the default command', !/storybook build/.test(readText(JOB).replace(/^\s*#.*$/gm, '')));
  }
  // ---- UI-WA-23: the Playwright version preflight of the screenshot job runs first, in both modes
  {
    const root = jobProject();
    const wrong = 'mcr.microsoft.com/playwright:v1.0.0-noble';
    for (const mode of ['mr', 'full']) {
      // A target branch origin does not have: had the job fetched first, it would fail with exit 1, not 2.
      const r = job(root, mode, { UI_WEB_IMAGE: wrong, CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'nope' });
      eq(`UI-WA-23 a mismatched image tag fails the ${mode} mode with exit 2`, 2, r.status);
      eq(`UI-WA-23 the line is the one of UI-WEB-50, prefix included (${mode})`, `ui-web-screenshots: Playwright image version 1.0.0 does not match playwright package version ${table.Playwright}; UI_WEB_IMAGE chose the image ${wrong}`, r.stderr.trim());
      eq(`UI-WA-23 nothing is fetched, selected, installed or built (${mode})`, '', r.calls.join('\n') + (fs.existsSync(path.join(root, 'ui-web-a11y')) ? 'artifact' : ''));
      eq(`UI-WA-23 nothing is printed on standard output (${mode})`, '', r.stdout);
    }
    const latest = job(root, 'full', { UI_WEB_IMAGE: 'mcr.microsoft.com/playwright:latest' });
    eq('UI-WA-23 an unreadable tag is exit 2 as well', 2, latest.status);
    check('UI-WA-23 with the message of UI-WEB-50', latest.stderr.startsWith('ui-web-screenshots: no Playwright version can be read from the tag of the image'), latest.stderr);
    const host = job(root, 'full', { CI_JOB_IMAGE: wrong });
    eq('UI-WA-23 the image the host chose (CI_JOB_IMAGE) is the one checked', 2, host.status);
    const ok = job(root, 'full');
    eq('UI-WA-23 a matching tag proceeds: the self-test and the scan run', true, ok.status === 0 && ok.calls.includes(SELF) && ok.calls.includes(`${SCAN} --release`));
  }
  // ---- screens and the application (UI-WA-18, UI-WA-21)
  {
    const root = jobProject({ viewport: '640x480', screens: [{ id: 'home', path: '/' }] });
    const noStart = job(root, 'mr', { UI_WEB_APP_URL: 'http://127.0.0.1:9' });
    eq('UI-WA-18 screens without UI_WEB_APP_START are exit 2', 2, noStart.status);
    check('UI-WA-18 the message names the variable', noStart.stderr.includes('UI_WEB_APP_START'), noStart.stderr);
    eq('UI-WA-18 and nothing is installed', '', noStart.calls.join('\n'));
    const noUrl = job(root, 'mr', { UI_WEB_APP_START: 'sleep 1' });
    eq('UI-WA-18 screens without UI_WEB_APP_URL are exit 2', 2, noUrl.status);
    check('UI-WA-18 the message names the variable', noUrl.stderr.includes('UI_WEB_APP_URL'), noUrl.stderr);
    eq('UI-WA-18 UI_WEB_APP_TIMEOUT that is not a whole number is exit 2', 2, job(root, 'mr', { UI_WEB_APP_START: 'sleep 1', UI_WEB_APP_URL: 'http://127.0.0.1:9', UI_WEB_APP_TIMEOUT: 'soon' }).status);

    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const server = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')"`;
    const ok = job(root, 'mr', { UI_WEB_APP_START: server, UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '30' });
    eq('UI-WA-21 UI-WA-93 a merge request that touches no element still scans a listed screen it cannot link (exit)', 0, ok.status);
    eq('UI-WA-21 it installs, starts the application, runs the self-test and the scan, and builds no Storybook (no element)', [NPM_CI, SELF, SCAN].join('\n'), ok.calls.join('\n'));
    const refused = await new Promise((resolve) => { const c = net.connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); resolve(false); }); c.on('error', () => resolve(true)); });
    eq('UI-WA-18 the application is stopped when the job ends', true, refused);

    const early = job(root, 'mr', { UI_WEB_APP_START: 'exit 3', UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '30' });
    eq('UI-WA-18 a start command that ends first is exit 1', 1, early.status);
    check('UI-WA-18 the message names its status', early.stderr.includes('ui-web-a11y: the start command exited with status 3 before the application answered'), early.stderr);
    check('UI-WA-18 no self-test and no scan runs', !early.calls.includes(SELF) && !early.calls.includes(SCAN));

    const pidFile = path.join(root, 'app.pid');
    const slow = job(root, 'mr', { UI_WEB_APP_START: `echo $$ > ${JSON.stringify(pidFile.replace(/\\/g, '/'))}; exec sleep 60`, UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '2' });
    eq('UI-WA-18 an application that does not answer in time is exit 1', 1, slow.status);
    check('UI-WA-18 the message names the URL and the limit', slow.stderr.includes(`ui-web-a11y: the application did not answer at ${url} within 2 s`), slow.stderr);
    const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    check('UI-WA-18 the started process is stopped whatever the result', Number.isInteger(pid) && await dead(pid), `pid ${pid}`);
    check('UI-WA-18 no self-test and no scan runs for an application that never answered', !slow.calls.includes(SELF));

    const failing = job(root, 'mr', { UI_WEB_APP_START: server, UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '30', STUB_SELFTEST_STATUS: '1' });
    eq('UI-WA-13 a failing self-test with an application running is exit 1', 1, failing.status);
    const refused2 = await new Promise((resolve) => { const c = net.connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); resolve(false); }); c.on('error', () => resolve(true)); });
    eq('UI-WA-18 and the application is stopped', true, refused2);

    // The stop of the application races the status write of the start wrapper: the stand-in for rm forces the interleaving.
    const refusedAt = () => new Promise((resolve) => { const c = net.connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); resolve(false); }); c.on('error', () => resolve(true)); });
    // An application that needs a second to die after TERM, as a real one that closes its connections does: the wrapper's status
    // write lands a second after the stop began, so a stop that removes the directory at once races it.
    const slowDie = `trap 'kill $s 2>/dev/null; sleep 1; exit 0' TERM; ${server} & s=$!; wait $s`;
    const tdir = tmp('ui-web-a11y-tmpdir');
    const race = job(root, 'mr', { UI_WEB_APP_START: slowDie, UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '30', RACE_APP_RM: '1', TMPDIR: tdir });
    eq('UI-WA-18 a stop that races the status write leaves a clean run exit 0', 0, race.status);
    check('UI-WA-18 and rm never reports a directory that is not empty', !race.stderr.includes('Directory not empty'), race.stderr);
    eq('UI-WA-18 and the temporary directory of the application is removed', '', fs.readdirSync(tdir).join(','));
    eq('UI-WA-18 and the application is stopped (raced stop)', true, await refusedAt());
    const raceFail = job(root, 'mr', { UI_WEB_APP_START: slowDie, UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '30', STUB_SELFTEST_STATUS: '1', RACE_APP_RM: '1', TMPDIR: tdir });
    eq('UI-WA-13 UI-WA-18 a failing self-test keeps its own status through a raced stop', 1, raceFail.status);
    eq('UI-WA-18 and the temporary directory is removed after a failing run too', '', fs.readdirSync(tdir).join(','));
    // An application that ignores TERM must not hang the stop: it is bounded, then killed. The shell that runs it is the one pid
    // the stop can name (it and its server child end themselves after 15-20 s, so a stop that never kills them still lets this test end).
    const deafPid = path.join(root, 'deaf.pid').replace(/\\/g, '/');
    const deafServer = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1');setTimeout(()=>process.exit(0),15000)"`;
    const stubborn = `exec >/dev/null 2>&1; echo $$ > ${JSON.stringify(deafPid)}; trap '' TERM; ${deafServer} & i=0; while [ $i -lt 20 ]; do sleep 1; i=$((i+1)); done`;
    const t0 = Date.now();
    const deaf = job(root, 'mr', { UI_WEB_APP_START: stubborn, UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '30', RACE_APP_RM: '1', TMPDIR: tdir });
    eq('UI-WA-18 an application that ignores TERM still lets a clean run end with exit 0', 0, deaf.status);
    check('UI-WA-18 and the stop of it is bounded', Date.now() - t0 < 60000, `${Date.now() - t0} ms`);
    check('UI-WA-18 and it is stopped anyway', await dead(Number(fs.readFileSync(deafPid, 'utf8').trim())));
    eq('UI-WA-18 and its temporary directory is removed', '', fs.readdirSync(tdir).join(','));
  }
  {
    const root = jobProject({ screens: [{ id: 'home', path: 'oops' }] });
    const r = job(root, 'full');
    eq('UI-WA-17 a bad screens config ends the job with exit 2 at select', 2, r.status);
    eq('UI-WA-17 and installs nothing', '', r.calls.join('\n'));
  }

  // ---- the listed screens of a merge request (UI-WA-4, UI-WA-5, UI-WA-21, UI-WA-93 to UI-WA-96) ------------------------------
  {
    const HOME = 'src/features/profile/screens/home';
    const ABOUT = 'src/features/profile/screens/about';
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const server = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')"`;
    const env = { UI_WEB_APP_START: server, UI_WEB_APP_URL: url, UI_WEB_APP_TIMEOUT: '30' };
    // The application is part of the base commit, so a merge request changes only what a case changes.
    const application = (screens) => {
      const root = jobProject({ viewport: '640x480', screens });
      fx.git(root, 'checkout', '-q', 'main');
      for (const [dir, route] of [[HOME, '/home'], [ABOUT, '/about']]) {
        const name = path.posix.basename(dir);
        put(root, `${dir}/design/samples/default.html`, '<p></p>');
        put(root, `${dir}/design/${name}.json`, { level: 'screen', route, layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }] });
        put(root, `${dir}/${name}.page.ts`, 'export const page = 1;\n');
      }
      put(root, `${HOME}/home.page.ts`, "import { state } from './state';\nexport const page = state;\n");
      put(root, `${HOME}/state.ts`, 'export const state = 1;\n');
      put(root, 'index.html', '<script type="module" src="/src/main.ts"></script>\n');
      put(root, 'src/main.ts', "import './features/profile/screens/home/home.page';\nimport './features/profile/screens/about/about.page';\n");
      fx.commitAll(root, 'application');
      fx.git(root, 'push', '-q', 'origin', 'main');
      fx.git(root, 'checkout', '-q', '-B', 'feature');
      return root;
    };
    const commit = (root, rel, text) => { put(root, rel, text); fx.commitAll(root, rel); };
    const ids = (root) => fs.readFileSync(path.join(root, 'ui-web-a11y/screens.txt'), 'utf8');
    const linked = [{ id: 'home', path: '/home' }, { id: 'about', path: '/about' }];

    const one = application(linked);
    commit(one, `${HOME}/state.ts`, 'export const state = 2;\n');
    const r = job(one, 'mr', env);
    eq('UI-WA-93 UI-WA-21 a changed module of one screen: the scan gets that screen alone', `${[NPM_CI, SELF, `${SCAN} --screen-ids ui-web-a11y/screens.txt`].join('\n')}|home\n`, `${r.calls.join('\n')}|${ids(one)}`);
    check('UI-WA-96 the job log says how many are selected and names the one left out', r.stdout.includes('ui-web-a11y: screens: 1 of 2 selected, 1 left out\nui-web-a11y: screen about left out\n'), r.stdout);
    for (const mode of ['full', 'push']) {
      const all = job(one, mode, Object.assign({ CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }, env));
      eq(`UI-WA-93 the ${mode} mode scans every listed screen`, 'home\nabout\n', ids(one));
      check(`UI-WA-93 UI-WA-96 and says so without narrowing the scan (${mode})`, all.status === 0 && all.stdout.includes('ui-web-a11y: screens: 2 of 2 selected, 0 left out\n') && !all.calls.join('\n').includes('--screen-ids'), `${all.stdout}\n${all.stderr}`);
    }

    const none = application(linked);
    commit(none, 'README.md', 'changed\n');
    const out = job(none, 'mr', env);
    eq('UI-WA-4 every screen left out and no element ends green before the install (exit, calls)', '0|', `${out.status}|${out.calls.join('\n')}`);
    check('UI-WA-4 UI-WA-96 it names the screens left out and then says it is skipped', out.stdout.endsWith('ui-web-a11y: screens: 0 of 2 selected, 2 left out\nui-web-a11y: screen home left out\nui-web-a11y: screen about left out\nui-web-a11y: skipped (no affected element)\n'), out.stdout);
    const unset = job(none, 'mr', { UI_WEB_APP_URL: url });
    eq('UI-WA-4 UI-WA-18 the settings of the application are checked before that exit', 2, unset.status);
    // With route coverage on the run goes on; no screen is to be scanned, so the application is not started.
    const routed = job(none, 'mr', { UI_WEB_ROUTES: "printf '/home\\n/about\\n'", UI_WEB_APP_START: 'exit 3', UI_WEB_APP_URL: url });
    eq('UI-WA-4 UI-WA-5 with route coverage on and no screen to scan the application is not started', '0|1', `${routed.status}|${routed.calls.filter((c) => c.startsWith('node ')).length}`);
    check('UI-WA-95 the scan gets the routes and the empty list of screens', routed.calls.some((c) => c.includes(' --routes ') && c.endsWith(' --screen-ids ui-web-a11y/screens.txt')) && ids(none) === '', routed.calls.join('\n'));
    commit(none, 'package-lock.json', '{ }');
    const lock = job(none, 'mr', env);
    check('UI-WA-94 UI-WA-96 a changed lockfile scans every listed screen and names the path', lock.status === 0 && lock.stdout.includes('ui-web-a11y: every listed screen selected: package-lock.json is not accounted for by the selection\n') && ids(none) === 'home\nabout\n' && !lock.calls.join('\n').includes('--screen-ids'), `${lock.stdout}\n${lock.stderr}`);

    const unlinked = application(linked.concat({ id: 'menu', path: '/home', steps: [{ click: '#menu' }] }));
    commit(unlinked, 'README.md', 'changed\n');
    const u = job(unlinked, 'mr', env);
    eq('UI-WA-4 UI-WA-93 an unlinked entry is scanned although nothing is reached', `${[NPM_CI, SELF, `${SCAN} --screen-ids ui-web-a11y/screens.txt`].join('\n')}|menu\n`, `${u.calls.join('\n')}|${ids(unlinked)}`);
    check('UI-WA-96 and named with its reason', u.stdout.includes('ui-web-a11y: screen menu always selected: it has steps or setup\n'), u.stdout);
  }

  // ---- route coverage in the body of the jobs (UI-WA-39, UI-WA-42, UI-WA-43, UI-WA-44)
  {
    const ROUTES = 'UI_WEB_ROUTES';
    const offLine = 'ui-web-a11y: route coverage off (UI_WEB_ROUTES is unset or empty)';
    const card = (root) => {
      put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
      fx.commitAll(root, 'card');
    };
    const copyOf = (root) => { const f = path.join(root, 'stub.log.routes'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; };
    // coverage off: the line and the file, whether the variable is unset or empty; the run is what it was
    {
      const root = jobProject();
      card(root);
      for (const env of [{}, { [ROUTES]: '' }]) {
        const r = job(root, 'mr', env);
        eq('UI-WA-43 off: the line is printed once', 1, r.stdout.split('\n').filter((l) => l === offLine).length);
        eq('UI-WA-43 UI-WA-5 off: the file route-coverage.txt has the one line', 'off: UI_WEB_ROUTES is unset or empty\n', fs.readFileSync(path.join(root, 'ui-web-a11y/route-coverage.txt'), 'utf8'));
        eq('UI-WA-43 off: nothing else changes (the same calls, no --routes)', [NPM_CI, 'built', SELF, SCAN].join('\n'), r.calls.join('\n'));
        fs.rmSync(path.join(root, 'ui-web-a11y'), { recursive: true, force: true });
      }
      const docs = jobProject();
      put(docs, 'README.md', 'changed\n');
      fx.commitAll(docs, 'docs only');
      const early = job(docs, 'mr');
      check('UI-WA-43 the early green exit prints its own line only: no coverage line, no file', !early.stdout.includes('route coverage') && !fs.existsSync(path.join(docs, 'ui-web-a11y/route-coverage.txt')), early.stdout);
    }
    // coverage on, no screen, no element: no early exit, the install and the scan, and no self-test as nothing is scanned (UI-WA-106)
    {
      const root = jobProject();
      put(root, 'README.md', 'changed\n');
      fx.commitAll(root, 'docs only');
      const r = job(root, 'mr', { [ROUTES]: 'echo routes >> "$STUB_LOG"; printf "/\\n\\n/hero/:id\\n"' });
      eq('UI-WA-44 on with nothing selected: no early exit, the exit is the scan\'s', 0, r.status);
      check('UI-WA-44 the skipped line is not printed', !r.stdout.includes('ui-web-a11y: skipped'), r.stdout);
      eq('UI-WA-39 UI-WA-105 the install, then the routes command, no Storybook build and no self-test, the scan with the routes file', [NPM_CI, 'routes'].join('\n'), r.calls.slice(0, 2).join('\n'));
      check('UI-WA-44 the scan gets --routes with a file', r.calls.length === 3 && r.calls[2].startsWith(`${SCAN} --routes `), r.calls.join('\n'));
      eq('UI-WA-39 the file holds the standard output of the command, as printed', '/\n\n/hero/:id\n', copyOf(root));
      check('UI-WA-42 on: route-coverage.txt is not written, and the off line is not printed', !fs.existsSync(path.join(root, 'ui-web-a11y/route-coverage.txt')) && !r.stdout.includes('route coverage off'));
      const file = (r.calls[2] || "").slice(`${SCAN} --routes `.length);
      check('UI-WA-39 the route list lives outside the artifact and is removed when the job ends', !file.startsWith('ui-web-a11y/') && !fs.existsSync(file), file);
      eq('UI-WA-44 the scan status passes through: findings are exit 1', 1, job(root, 'mr', { [ROUTES]: 'echo /x', STUB_SCAN_STATUS: '1' }).status);
      const changed = jobProject();
      card(changed);
      const st = job(changed, 'mr', { [ROUTES]: 'echo /x', STUB_SELFTEST_STATUS: '1' });
      eq('UI-WA-44 UI-WA-13 a failing self-test still turns the job red, with the scan not run', 1, st.status);
      eq('UI-WA-44 and the scan does not run', [NPM_CI, 'built', SELF].join('\n'), st.calls.join('\n').replace('\nroutes', ''));
      eq('UI-WA-44 the full mode does the same', 0, job(root, 'full', { [ROUTES]: 'echo /x' }).status);
    }
    // the command fails, prints nothing or prints a bad line: exit 1, one message, no scan, after the install only
    {
      const root = jobProject();
      put(root, 'README.md', 'changed\n');
      fx.commitAll(root, 'docs only');
      const failed = job(root, 'mr', { [ROUTES]: 'echo /x; exit 3' });
      eq('UI-WA-42 a failing routes command is exit 1', 1, failed.status);
      eq('UI-WA-42 with the one message naming its status', 'ui-web-a11y: the routes command exited with status 3\n', failed.stderr.replace(SELECT_LINES, ''));
      eq('UI-WA-42 the install ran, nothing after it', [NPM_CI].join('\n'), failed.calls.join('\n'));
      check('UI-WA-42 no OK line and no route finding', !/OK|ROUTE-NOT-COVERED/.test(failed.stdout), failed.stdout);
      const silent = job(root, 'mr', { [ROUTES]: 'true' });
      eq('UI-WA-42 a command that prints nothing is exit 1', 1, silent.status);
      eq('UI-WA-42 with its message', 'ui-web-a11y: the routes command printed no route\n', silent.stderr.replace(SELECT_LINES, ''));
      eq('UI-WA-42 blank output counts as nothing', 1, job(root, 'mr', { [ROUTES]: 'echo; echo "  "' }).status);
      const bad = job(root, 'mr', { [ROUTES]: 'echo /a; echo hello' });
      eq('UI-WA-42 a malformed line is exit 1', 1, bad.status);
      eq('UI-WA-42 with its message naming the line', 'ui-web-a11y: the routes command printed a line that is not a route: hello\n', bad.stderr.replace(SELECT_LINES, ''));
      eq('UI-WA-42 and no self-test or scan runs', [NPM_CI].join('\n'), bad.calls.join('\n'));
    }
    // the routes command runs after the install and before the Storybook build and the start of the application
    {
      const root = jobProject({ viewport: '640x480', screens: [{ id: 'home', path: '/' }] });
      card(root);
      const ordered = job(root, 'mr', { [ROUTES]: 'echo routes >> "$STUB_LOG"; echo /', UI_WEB_APP_START: 'echo started >> "$STUB_LOG"; sleep 30', UI_WEB_APP_URL: 'http://127.0.0.1:9', UI_WEB_APP_TIMEOUT: '1' });
      eq('UI-WA-39 the order is install, routes, build, start', [NPM_CI, 'routes', 'built'].join('\n'), ordered.calls.slice(0, 3).join('\n'));
      const marker = path.join(root, 'started.marker');
      const failed = job(root, 'mr', { [ROUTES]: 'exit 1', UI_WEB_APP_START: `touch ${JSON.stringify(marker.replace(/\\/g, '/'))}; sleep 30`, UI_WEB_APP_URL: 'http://127.0.0.1:9', UI_WEB_APP_TIMEOUT: '1' });
      eq('UI-WA-42 a failed routes command comes before the application is started', false, fs.existsSync(marker));
      eq('UI-WA-42 and is exit 1', 1, failed.status);
    }
    // UI-WA-44: the routes command needs neither the start command nor the base URL; screens listed still need them
    {
      const root = jobProject();
      put(root, 'README.md', 'changed\n');
      fx.commitAll(root, 'docs only');
      eq('UI-WA-44 no start command and no URL are needed when no screen is listed', 0, job(root, 'mr', { [ROUTES]: 'echo /' }).status);
      const withScreens = jobProject({ screens: [{ id: 'home', path: '/' }] });
      const noStart = job(withScreens, 'mr', { [ROUTES]: 'echo /' });
      eq('UI-WA-44 with screens listed the exit 2 for the unset start command stays, before the install', 2, noStart.status);
      eq('UI-WA-44 and nothing is installed', '', noStart.calls.join('\n'));
    }
  }
  // ---- UI-WEB-44: a tree without Storybook is exit 2 before the build, with the job's own label
  {
    const root = jobProject();
    fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
    const r = job(root, 'full');
    eq('UI-WEB-44 the accessibility job refuses a tree without storybook (exit)', 2, r.status);
    eq('UI-WEB-44 the refusal names storybook and the job', 'ui-web-a11y: the package storybook is missing from the installed dependencies; add it to the project\'s dependencies (the image carries no Storybook)', r.stderr.replace(SELECT_LINES, '').trim());
    eq('UI-WEB-44 nothing ran after the install: no build, no self-test, no scan', NPM_CI, r.calls.join('\n'));
  }
  // ---- the install step shared with the screenshot jobs (UI-WA-5, UI-WA-14)
  {
    const install = (files, env) => {
      const dir = tmp('ui-web-a11y-install');
      for (const f of files) put(dir, f, f === 'package.json' ? '{}' : '');
      fx.copyDir(TOOLING, path.join(dir, '.claude/stack/ui-web/tooling'));
      // The job body sources the application-root helper of stack/ui (UI-ROOT-30).
      fs.mkdirSync(path.join(dir, '.claude/stack/ui/tooling'), { recursive: true });
      fs.copyFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-app-root.sh'), path.join(dir, '.claude/stack/ui/tooling/ui-app-root.sh'));
      fs.copyFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-run-ended.sh'), path.join(dir, '.claude/stack/ui/tooling/ui-run-ended.sh'));
      const bin = stubs(dir);
      const log = path.join(dir, 'stub.log');
      const r = cp.spawnSync('sh', ['.claude/stack/ui-web/tooling/ui-web-a11y-job.sh', 'install'], {
        cwd: dir, encoding: 'utf8', env: Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, REAL_NODE: process.execPath }, env || {}),
      });
      return { status: r.status, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '' };
    };
    let r = install(['package.json', 'package-lock.json']);
    eq('UI-WA-14 npm: the lockfile install only, the axe packages are in the image', NPM_CI, r.calls);
    r = install(['package.json', 'pnpm-lock.yaml']);
    eq('UI-WA-14 pnpm: the frozen install only', 'pnpm install --frozen-lockfile', r.calls);
    r = install(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
    eq('UI-WA-14 pnpm in a workspace: the frozen install only, no pnpm add -w', 'pnpm install --frozen-lockfile', r.calls);
    r = install(['package.json', 'yarn.lock']);
    eq('UI-WA-14 yarn: the frozen install only', 'yarn install --frozen-lockfile', r.calls);
    r = install(['package.json'], { UI_WEB_INSTALL: 'echo custom >> "$STUB_LOG"' });
    eq('UI-WA-5 UI_WEB_INSTALL replaces the install, nothing goes on after it', 'custom', r.calls);
    r = install(['package.json']);
    eq('UI-WA-5 no lockfile is exit 2 (the rule of UI-WEB-42)', 2, r.status);
    check('UI-WA-5 the refusal is the job\'s own: it names ui-web-a11y and UI_WEB_INSTALL', r.stderr.startsWith('ui-web-a11y: ') && r.stderr.includes('UI_WEB_INSTALL'), r.stderr);
    eq('UI-WA-5 and installs nothing', '', r.calls);
    r = install(['package-lock.json', 'yarn.lock']);
    eq('UI-WA-5 two lockfiles are exit 2', 2, r.status);
  }
}
