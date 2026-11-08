// tests/lib/ui-rn-a11y-cases.cjs — the cases of tests/ui-rn-a11y.test.sh (facts UI-RNA-2 to UI-RNA-20, UI-RNA-22 to
// UI-RNA-28, UI-RNA-31): the accessibility gate of stack/ui-react-native without a browser. The orchestration of `scan`
// (which stories are opened, the finding lines, their order, the OK line, the artifacts, the screens) runs in-process
// against a stub driver; the config key `screens`, the usage errors and the exit codes run through the real command; the
// CI fragment is parsed; the body of the two jobs is RUN in a fixture repository with stand-ins for npm, npx, pnpm, yarn
// and for the two commands of ui-rn-a11y.cjs that need a browser (a `node` wrapper logs them and exits with a chosen
// status, any other `node` call is the real one). The real browser is tests/ui-rn-a11y-browser.test.sh. Node core
// only; the shell is sh, as in the job.

'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const fx = require('./ui-rn-fixture.cjs');

const LAYER = path.join(fx.repo, 'stack', 'ui-react-native');
const TOOLING = path.join(LAYER, 'tooling');
const read = (rel) => fs.readFileSync(path.join(LAYER, ...rel.split('/')), 'utf8');
const A11Y = path.join(TOOLING, 'ui-rn-a11y.cjs');
const JOB = path.join(TOOLING, 'ui-rn-a11y-job.sh');
const gate = require(A11Y);
const { loadConfig, ConfigError } = require(path.join(TOOLING, 'ui-rn-config.cjs'));
const SKIPPED = 'ui-rn-screenshots: skipped (no affected element)';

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

// ---- UI-RNA-20: the pinned versions ------------------------------------------------------------------------------
check('UI-RNA-20 the table has @axe-core/playwright and axe-core, each one exact version', SEMVER.test(AXE_PW) && SEMVER.test(AXE), `${AXE_PW} ${AXE}`);
eq('UI-RNA-20 axe-core is the version @axe-core/playwright is released with', AXE_PW, AXE);
const body = fs.readFileSync(JOB, 'utf8');
check('UI-RNA-20 the job script holds the table\'s versions and no other copy', body.includes(`AXE_PLAYWRIGHT_VERSION=${AXE_PW}\n`) && body.includes(`AXE_CORE_VERSION=${AXE}\n`) && (body.match(/\b[0-9]+\.[0-9]+\.[0-9]+\b/g) || []).every((v) => v === AXE_PW || v === AXE));
check('UI-RNA-20 the job script installs neither latest nor a range', !/@latest|@\*|@\^|@~/.test(body.replace(/^\s*#.*$/gm, '')));
{
  const fragmentText = read('ci/ui-rn-a11y.yml');
  check('UI-RNA-20 the fragment repeats no axe version (the job script installs them)', !/axe/.test(fragmentText.replace(/^#.*$/gm, '')));
  const versions = fragmentText.replace(/^#.*$/gm, '').match(/[0-9]+\.[0-9]+\.[0-9]+/g) || [];
  eq('UI-RNA-20 the only version in the fragment is the Playwright of the image tag', `${table.Playwright}`, versions.join(' '));
}

// The repository's own real-browser job installs the same versions in one command and runs the browser test.
{
  const ci = fs.readFileSync(path.join(fx.repo, '.gitlab-ci.yml'), 'utf8');
  const jobText = (/^tests-playwright:\n([\s\S]*?)(?=^\S)/m.exec(ci) || [null, ''])[1];
  check('UI-RNA-20 the tests-playwright job installs Playwright and the axe packages of the README table in one command (a second --no-save install would prune the first)', jobText.includes(`npm install --no-save --no-audit --no-fund playwright@${table.Playwright} @axe-core/playwright@${AXE_PW} axe-core@${AXE}\n`), jobText);
  check('UI-RNA-19 and makes a missing browser a failure of the real-browser test, not a skip', /UI_RN_A11Y_REQUIRE_BROWSER: "1"/.test(jobText));
  check('UI-RNA-19 the real-browser test is in the playwright group', fs.readFileSync(path.join(fx.repo, 'scripts', 'ci-test-groups', 'playwright.list'), 'utf8').split('\n').includes('sh tests/ui-rn-a11y-browser.test.sh'));
}

// ---- UI-RNA-4: the engine is shared, the fixture pages are text in a module of stack/ui, no .html file ships
{
  const UI = path.join(fx.repo, 'stack', 'ui', 'tooling');
  const web = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-a11y.cjs'), 'utf8');
  const rn = fs.readFileSync(A11Y, 'utf8');
  check('UI-RNA-4 the shared engine and its fixtures are modules of stack/ui/tooling', fs.existsSync(path.join(UI, 'ui-a11y-core.cjs')) && fs.existsSync(path.join(UI, 'ui-a11y-fixtures.cjs')));
  check('UI-RNA-4 neither layer script holds the engine: each passes a profile to the shared module', web.includes("require('../../ui/tooling/ui-a11y-core.cjs')") && rn.includes("require('../../ui/tooling/ui-a11y-core.cjs')") && !/page\.keyboard|AxeBuilder|installAgent/.test(rn));
  check('UI-RNA-4 the React Native profile tags a root element with data-testid, the web one with data-ds', /rootAttr: 'data-testid'/.test(rn) && /rootAttr: 'data-ds'/.test(web));
  check('UI-RNA-4 the React Native profile names the body attributes of a story data-ui-rn-ds and data-ui-rn-state, as the renderer reads them', /ds: 'data-ui-rn-ds', state: 'data-ui-rn-state'/.test(rn) && fs.readFileSync(path.join(TOOLING, 'ui-rn-renderer.cjs'), 'utf8').includes("getAttribute('data-ui-rn-ds')"));
  const fixtures = require(path.join(UI, 'ui-a11y-fixtures.cjs'));
  const pages = fixtures.files('data-testid');
  eq('UI-RNA-4 the module holds the pages of the self-test as text', 'broken.html clean.html screen-broken.html screen-clean.html', Object.keys(pages).join(' '));
  check('UI-RNA-4 the element pages carry the root attribute of the profile, and only it', pages['broken.html'].includes('data-testid="DS-A11Y-BROKEN@1"') && pages['clean.html'].includes('data-testid="DS-A11Y-CLEAN@1"') && !/data-ds/.test(pages['broken.html'] + pages['clean.html']));
  check('UI-RNA-4 the web profile gets the same pages with data-ds', fixtures.files('data-ds')['broken.html'].includes('data-ds="DS-A11Y-BROKEN@1"'));
  const html = [];
  const walkDir = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walkDir(path.join(d, e.name)); else if (/\.html?$/i.test(e.name)) html.push(e.name); } };
  walkDir(LAYER);
  eq('UI-RNA-4 the layer ships no .html file', '', html.join(' '));
}

// ---- UI-RNA-6, UI-RNA-8: the fragment ------------------------------------------------------------------------------
{
  const doc = yaml.parse(read('ci/ui-rn-a11y.yml'));
  eq('UI-RNA-6 the fragment defines the two jobs and the defaults', '.ui-react-native-a11y-defaults ui-react-native-a11y ui-react-native-a11y-release', Object.keys(doc).sort().join(' '));
  const mr = doc['ui-react-native-a11y'];
  const rel = doc['ui-react-native-a11y-release'];
  const defaults = doc['.ui-react-native-a11y-defaults'];
  eq('UI-RNA-6 UI-RN-28 the merge-request job extends the defaults, then its own hook', '.ui-react-native-a11y-defaults .ui-react-native-a11y-project', mr.extends.join(' '));
  eq('UI-RNA-6 UI-RN-28 the release job extends the defaults, then its own hook', '.ui-react-native-a11y-defaults .ui-react-native-a11y-release-project', rel.extends.join(' '));
  eq('UI-RNA-6 the merge-request job is in the verify stage', 'verify', mr.stage);
  eq('UI-RNA-6 the release job is in the verify stage', 'verify', rel.stage);
  eq('UI-RNA-6 the merge-request job is interruptible', true, mr.interruptible);
  check('UI-RNA-6 the release job is not interruptible', !('interruptible' in rel) || rel.interruptible !== true);
  eq('UI-RNA-6 the merge-request job has one rule: merge-request-event pipelines only', '$CI_PIPELINE_SOURCE == "merge_request_event"', mr.rules.length === 1 ? mr.rules[0].if : null);
  check('UI-RNA-6 the merge-request job is blocking', !('allow_failure' in mr) && !('when' in mr));
  check('UI-RNA-6 the release job is blocking', !('allow_failure' in rel) && !('when' in rel));
  check('UI-RNA-6 the defaults do not allow failure either', !('allow_failure' in defaults));
  eq('UI-RNA-6 the release job has two rules: the release branch push and the release tag push', 2, rel.rules.length);
  const [branchRule, tagRule] = rel.rules.map((r) => r.if);
  for (const rule of [branchRule, tagRule]) check('UI-RNA-6 a release rule is a push rule, never a merge request', rule.startsWith('$CI_PIPELINE_SOURCE == "push" && '), rule);
  const branchRe = new RegExp(/\$CI_COMMIT_BRANCH =~ \/(.*)\/$/.exec(branchRule)[1]);
  const tagRe = new RegExp(/\$CI_COMMIT_TAG =~ \/(.*)\/$/.exec(tagRule)[1]);
  eq('UI-RNA-6 the branch rule matches chore/release-vX.Y.Z and no task branch', true, branchRe.test('chore/release-v2.19.0') && !branchRe.test('task/1005-x') && !branchRe.test('chore/release-v2.19.0-x'));
  eq('UI-RNA-6 the tag rule matches vX.Y.Z and no other tag', true, tagRe.test('v2.19.0') && !tagRe.test('v2.19.0-rc1') && !tagRe.test('2.19.0'));
  eq('UI-RNA-6 the merge-request job runs the shared body in its mr mode', 'sh .claude/stack/ui-react-native/tooling/ui-rn-a11y-job.sh mr', mr.script.join(' && '));
  eq('UI-RNA-6 the release job runs the shared body in its full mode', 'sh .claude/stack/ui-react-native/tooling/ui-rn-a11y-job.sh full', rel.script.join(' && '));
  eq('UI-RNA-8 both jobs take their image from the variable UI_RN_IMAGE', '$UI_RN_IMAGE', defaults.image);
  eq('UI-RNA-8 the default image is the table\'s image, exact tag', table['CI image'], defaults.variables.UI_RN_IMAGE);
  check('UI-RNA-8 neither job sets its own image, so the hook can', !('image' in mr) && !('image' in rel));
  eq('UI-RNA-8 the fragment sets the default Storybook build command of the screenshot jobs', read('ci/ui-rn-screenshots.yml').match(/UI_RN_STORYBOOK_BUILD: "([^"]+)"/)[1], defaults.variables.UI_RN_STORYBOOK_BUILD);
  check('UI-RNA-8 the job body falls back to the same default when the variable is empty', body.includes(`BUILD="${'$'}{UI_RN_STORYBOOK_BUILD:-${defaults.variables.UI_RN_STORYBOOK_BUILD}}"`));
  check('UI-RNA-9 the image is the one of the variable UI_RN_IMAGE, the hook of each job can change it', defaults.image === '$UI_RN_IMAGE' && !('image' in mr) && !('image' in rel));
  eq('UI-RNA-8 both jobs publish ui-rn-a11y/ whether the job passes or fails', 'always ui-rn-a11y/', `${defaults.artifacts.when} ${defaults.artifacts.paths.join(' ')}`);
  check('UI-RNA-16 the fragment gives the application variables no default', !('UI_RN_APP_START' in defaults.variables) && !('UI_RN_APP_URL' in defaults.variables));
}

// ---- UI-RNA-22, UI-RNA-31: the index and the topic file ---------------------------------------------------------------
{
  const rows = read('index.md').split('\n').filter((l) => l.startsWith('| ') && l.includes('a11y.md'));
  eq('UI-RNA-31 the index has one a11y.md row per role: designer, coder, reviewer and qa', 'designer coder reviewer qa', rows.map((r) => r.split('|')[1].trim()).join(' '));
  check('UI-RNA-31 every row is on-demand with a non-empty when', rows.every((r) => /^on-demand: \S/.test(r.split('|')[3].trim())));
  check('UI-RNA-31 the coder row names both jobs', rows[1].includes('`ui-react-native-a11y`') && rows[1].includes('`ui-react-native-a11y-release`'));
  const anchorsOf = { designer: ['focus', 'motion', 'size'], coder: ['findings', 'names'], reviewer: ['names', 'focus', 'motion'], qa: ['walk', 'self-test'] };
  rows.forEach((r) => { const role = r.split('|')[1].trim(); for (const a of anchorsOf[role]) check(`UI-RNA-31 the ${role} row routes a11y.md#${a}`, r.includes(`a11y.md#${a}`)); });
  const topic = read('a11y.md');
  for (const anchor of ['findings', 'walk', 'self-test', 'names', 'focus', 'motion', 'size']) check(`UI-RNA-22 a11y.md has the anchor ${anchor}`, topic.includes(`<!-- id: ${anchor} -->\n`));
  check('UI-RNA-22 a finding is cleared by changing the component, never the checks', /never by changing the checks/.test(topic));
  for (const line of ['AXE', 'KEYBOARD-UNREACHABLE', 'KEYBOARD-FOCUS-NOT-VISIBLE', 'KEYBOARD-TRAP', 'MISSING-STORY', 'NO-ROOT', 'SCREEN-FAILED']) check(`UI-RNA-22 UI-RNA-11 UI-RNA-17 a11y.md explains ${line}`, topic.includes(`\`${line} `));
  const section = (id) => topic.slice(topic.indexOf(`<!-- id: ${id} -->`)).split('<!-- id: ')[1] || '';
  const part = (id) => { const i = topic.indexOf(`<!-- id: ${id} -->`); const j = topic.indexOf('<!-- id: ', i + 5); return topic.slice(i, j < 0 ? undefined : j); };
  void section;
  const names = part('names');
  check('UI-RNA-23 names: accessibilityRole and accessibilityLabel on every interactive element, the label contains the visible text', /accessibilityRole/.test(names) && /accessibilityLabel/.test(names) && /contains that text/.test(names));
  check('UI-RNA-24 names: a state colour conveys also reaches the tree through accessibilityState', /accessibilityState/.test(names) && /colour/.test(names));
  const focus = part('focus');
  check('UI-RNA-25 focus: the logical order, no layout reordering, no interactive element inside an accessible one', /logical order/.test(focus) && /row-reverse/.test(focus) && /accessible/.test(focus));
  check('UI-RNA-26 focus: an overlay closes from the platform gesture, onRequestClose, focus moves in and returns', /onRequestClose/.test(focus) && /system back/.test(focus) && /returns to the element that opened it/.test(focus));
  check('UI-RNA-27 focus: the focused look is a style object applied from onFocus and onBlur', /onFocus/.test(focus) && /onBlur/.test(focus) && /style object/.test(focus));
  const motion = part('motion');
  check('UI-RNA-28 motion: isReduceMotionEnabled at start and the reduceMotionChanged event', /isReduceMotionEnabled/.test(motion) && /reduceMotionChanged/.test(motion));
  check('UI-RNA-30 size: linked to style.md#platform, not restated', /style\.md#platform/.test(part('size')) && !/44 points/.test(part('size').replace(/\(44 points on iOS, 48 dp on Android\)/, '')));
  check('UI-RNA-29 the topic file says which rules are review and QA judgements', /review and QA judgements/.test(topic));
}

// ---- UI-RNA-2, UI-RNA-3: every non-neutral mechanism of the web gate has its counterpart here, and two have none ------------
{
  const exists = (rel) => fs.existsSync(path.join(LAYER, ...rel.split('/')));
  const webJob = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-a11y-job.sh'), 'utf8');
  check('UI-RNA-2 the scan, the walk and the self-test have a command (ui-rn-a11y.cjs, UI-RNA-5 UI-RNA-13 UI-RNA-14 UI-RNA-19)', exists('tooling/ui-rn-a11y.cjs') && /scan --elements/.test(fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'), 'utf8')));
  check('UI-RNA-2 the blocking merge request and release jobs have a fragment and a job body (UI-RNA-6 UI-RNA-7)', exists('ci/ui-rn-a11y.yml') && exists('tooling/ui-rn-a11y-job.sh') && /skipped \(no affected element\)/.test(body));
  check('UI-RNA-2 the listed screens, the application start and the network policy have their variables (UI-RNA-15 UI-RNA-16 UI-RNA-18)', /UI_RN_APP_START/.test(body) && /UI_RN_APP_URL/.test(body) && /UI_RN_APP_TIMEOUT/.test(body));
  check('UI-RNA-2 the topic file and its index rows exist (UI-RNA-22 UI-RNA-31)', exists('a11y.md') && /a11y\.md/.test(read('index.md')));
  check('UI-RNA-2 the pinned tools are in the README table (UI-RNA-20)', SEMVER.test(AXE_PW) && SEMVER.test(AXE));
  // UI-RNA-3: the two mechanisms without a counterpart (the Playwright version preflight is no longer one: UI-RNA-10).
  check('UI-RNA-10 the Playwright version preflight has its counterpart: both jobs call the preflight of their screenshot job', /SHOTS_JOB" preflight/.test(webJob) && /SHOTS_JOB" preflight/.test(body.replace(/^\s*#.*$/gm, '')));
  check('UI-RNA-3 the emulator job is not scanned: its body runs no axe and no a11y command', !/a11y|axe/i.test(fs.readFileSync(path.join(TOOLING, 'ui-rn-emulator-job.sh'), 'utf8')));
  check('UI-RNA-3 the layer names nothing of stack/angular: the gate takes no Angular builder', !/angular/i.test(body));
}

// ---- UI-RNA-13, UI-RNA-12, UI-RNA-14: constants and the absence of a seam ------------------------------------------------
{
  eq('UI-RNA-13 the rule tags are WCAG 2.0, 2.1 and 2.2 level A and AA, nothing else', 'wcag2a wcag2aa wcag21a wcag21aa wcag22aa', gate.TAGS.join(' '));
  eq('UI-RNA-14 the walk presses Tab at most 200 times', 200, gate.MAX_TABS);
  const src = fs.readFileSync(A11Y, 'utf8');
  const envNames = [...new Set((src.replace(/^\s*\/\/.*$/gm, '').match(/process\.env\.[A-Z_]+/g) || []))];
  eq('UI-RNA-12 the only variable the command reads is the base URL of the application', 'process.env.UI_RN_APP_URL', envNames.join(' '));
  check('UI-RNA-12 the command line has no option that names a driver, a renderer or a stub', !/--(?:renderer|driver|stub|skip|fake)/.test(src.replace(/^\s*\/\/.*$/gm, '')));
}

// ---- UI-RNA-15: the screens key -------------------------------------------------------------------------------------
function configOf(value) {
  const root = tmp('ui-rn-a11y-config');
  put(root, '.claude/ui-react-native.json', value);
  return root;
}
function loadOutcome(value) {
  try { return { cfg: loadConfig(configOf(value)) }; } catch (e) { if (e instanceof ConfigError) return { error: e.message }; throw e; }
}
{
  eq('UI-RNA-15 an absent key means no screens', '[]', JSON.stringify(loadConfig(tmp('ui-rn-a11y-noconfig')).screens));
  eq('UI-RNA-15 an empty array means no screens', '[]', JSON.stringify(loadOutcome({ screens: [] }).cfg.screens));
  eq('UI-RNA-15 an entry with only id and path has no steps', '[{"id":"home","path":"/","steps":[]}]', JSON.stringify(loadOutcome({ screens: [{ id: 'home', path: '/' }] }).cfg.screens));
  eq('UI-RNA-15 steps are click and press, a query may follow the path', '[{"id":"a-1","path":"/x?y=1","steps":[{"click":"#go"},{"press":"Control+k"}]}]', JSON.stringify(loadOutcome({ screens: [{ id: 'a-1', path: '/x?y=1', steps: [{ click: '#go' }, { press: 'Control+k' }] }] }).cfg.screens));
  const bad = (label, screens, needle) => {
    const r = loadOutcome({ screens });
    check(`UI-RNA-15 ${label} is a bad config naming the key`, r.error !== undefined && r.error.includes('"screens"') && r.error.includes(needle), r.error);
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
  check('UI-RN-3 a still unknown key is refused and the message lists screens among the known keys', (loadOutcome({ nope: 1 }).error || '').includes('screens'));
  // the shared reader accepts the key for the other commands of the layer
  const root = fx.project({ layer: true });
  put(root, '.claude/ui-react-native.json', { viewport: '640x480', screens: [{ id: 'home', path: '/' }] });
  const sel = run(path.join(TOOLING, 'ui-rn-screenshots.cjs'), ['select', '--full', '--root', root]);
  eq('UI-RNA-15 select accepts a config with screens (exit)', 0, sel.status);
  eq('UI-RNA-15 select accepts a config with screens (output)', 'DS-BTN\nDS-CARD\nDS-LONE', sel.stdout.trim());
  put(root, '.claude/ui-react-native.json', { screens: [{ id: 'a', path: '/' }, { id: 'a', path: '/b' }] });
  const dup = run(path.join(TOOLING, 'ui-rn-screenshots.cjs'), ['select', '--full', '--root', root]);
  eq('UI-RNA-15 select refuses a duplicate screen id with exit 2', 2, dup.status);
  check('UI-RNA-15 the refusal names the key', dup.stderr.includes('"screens"') && dup.stderr.includes('duplicate'), dup.stderr);
}

// ---- UI-RNA-12: usage errors and bad config through the real command -------------------------------------------------
{
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  put(root, 'elements.txt', 'DS-BTN\n');
  const cli = (args) => run(A11Y, args.concat(['--root', root]));
  eq('UI-RNA-12 no command is a usage error', 2, run(A11Y, []).status);
  eq('UI-RNA-12 an unknown command is a usage error', 2, cli(['check']).status);
  eq('UI-RNA-12 an unknown option is a usage error', 2, cli(['scan', '--elements', 'elements.txt', '--out', 'o', '--stub']).status);
  eq('UI-RNA-12 scan without --elements is a usage error', 2, cli(['scan', '--out', 'o']).status);
  eq('UI-RNA-12 scan without --out is a usage error', 2, cli(['scan', '--elements', 'elements.txt']).status);
  eq('UI-RNA-12 self-test takes no option', 2, cli(['self-test', '--out', 'o']).status);
  const inside = cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'design/screenshots/a11y')]);
  eq('UI-RNA-12 an --out inside the baselines directory is exit 2', 2, inside.status);
  check('UI-RNA-12 the message names the baselines directory', inside.stderr.includes('baselines directory'), inside.stderr);
  put(root, 'junk.txt', 'not an element\n');
  eq('UI-RNA-12 an elements file that is not the output of select is exit 2', 2, cli(['scan', '--elements', path.join(root, 'junk.txt'), '--out', path.join(root, 'o')]).status);
  put(root, 'unknown.txt', 'DS-NOPE\n');
  eq('UI-RNA-12 an element outside the palette is exit 2', 2, cli(['scan', '--elements', path.join(root, 'unknown.txt'), '--out', path.join(root, 'o')]).status);
  put(root, '.claude/ui-react-native.json', { screens: [{ id: 'a', path: 'no-slash' }] });
  const badCfg = cli(['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o')]);
  eq('UI-RNA-12 UI-RNA-15 a bad screens config is exit 2', 2, badCfg.status);
  check('UI-RNA-12 the message names the key', badCfg.stderr.includes('"screens"') && badCfg.stderr.startsWith('ui-rn-a11y: '), badCfg.stderr);
  put(root, '.claude/ui-react-native.json', { screens: [{ id: 'a', path: '/' }] });
  const noUrl = run(A11Y, ['scan', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'o'), '--root', root], { env: Object.assign({}, process.env, { UI_RN_APP_URL: '' }) });
  eq('UI-RNA-16 screens without UI_RN_APP_URL are exit 2 before any browser starts', 2, noUrl.status);
  check('UI-RNA-16 the message names the variable', noUrl.stderr.includes('UI_RN_APP_URL'), noUrl.stderr);
}

// ---- UI-RNA-5, UI-RNA-11, UI-RNA-17, UI-RNA-17: the scan, against a stub driver ------------------------------------------------
const result = (spec) => ({
  violations: (spec.axe || []).map(([rule, target]) => ({ rule, target })),
  raw: { violations: (spec.axe || []).map(([rule]) => ({ id: rule })), incomplete: [{ id: 'color-contrast' }] },
  keyboard: { unreachable: spec.unreachable || [], notVisible: spec.notVisible || [], trap: spec.trap || null, cutOff: spec.cutOff === undefined ? null : spec.cutOff },
});
// The options each driver was created with, and the requests its browser "aborted" (UI-RNA-18).
const options_ = [];
let blockedStub = [];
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
      async checkStory(ds) {
        log.push(`check ${current} ${ds}`);
        return stories[current] === null || stories[current] === undefined ? null : result(stories[current]);
      },
      async checkScreen(baseUrl, screen) {
        log.push(`screen ${screen.id} ${baseUrl}${screen.path} steps=${screen.steps.length}`);
        const s = screens[screen.id];
        return s.failed !== undefined ? { failed: s.failed } : result(s);
      },
      takeBlocked() { const t = blockedStub; blockedStub = []; return t; },
      async close() { log.push('close'); },
    };
  };
}
async function scan(root, elements, stories, screens, env) {
  put(root, 'elements.txt', elements);
  const log = [];
  const saved = process.env.UI_RN_APP_URL;
  if (env && env.UI_RN_APP_URL !== undefined) process.env.UI_RN_APP_URL = env.UI_RN_APP_URL; else delete process.env.UI_RN_APP_URL;
  try {
    const out = await gate.runScan({ root, elements: path.join(root, 'elements.txt'), out: path.join(root, 'out'), storybook: 'storybook-static' }, stubDriver(root, stories, screens || {}, log));
    return { out, log };
  } catch (e) {
    return { error: e, log };
  } finally {
    if (saved === undefined) delete process.env.UI_RN_APP_URL; else process.env.UI_RN_APP_URL = saved;
  }
}
(async () => {
  {
    const root = fx.project();
    fx.storybook(root, {});
    const stories = {
      'btn--default': { axe: [['image-alt', 'img']], trap: 'div:nth-child(1) > button:nth-child(2)' },
      'btn--hover': {},
      'card--default': { notVisible: ['a#x'], unreachable: ['span:nth-child(3)'] },
    };
    const r = await scan(root, 'DS-BTN\nDS-CARD\nDS-LONE\n', stories);
    eq('UI-RNA-11 the findings are one per line, sorted in byte order, with the fields of the contract',
      ['AXE src/btn/btn.tsx DS-BTN default image-alt img',
        'KEYBOARD-FOCUS-NOT-VISIBLE src/card/card.tsx DS-CARD default a#x',
        'KEYBOARD-TRAP src/btn/btn.tsx DS-BTN default div:nth-child(1) > button:nth-child(2)',
        'KEYBOARD-UNREACHABLE src/card/card.tsx DS-CARD default span:nth-child(3)'].join('\n'), r.out.lines.join('\n'));
    eq('UI-RNA-11 a run with findings prints them and exits 1', '1', String(gate.renderScan(r.out).status));
    eq('UI-RNA-11 the findings are the whole output', r.out.lines.join('\n') + '\n', gate.renderScan(r.out).text);
    eq('UI-RNA-5 the stories checked are those of the components that declare an element of the run: each opened once, a story without parameters is not checked', 'create 640x480 open btn--default check btn--default DS-BTN open btn--hover check btn--hover DS-BTN open btn--other open card--default check card--default DS-CARD close', r.log.join(' '));
    eq('UI-RNA-5 a state is checked without a baseline: the fixture has none and every state is counted', 3, r.out.count);
    check('UI-RNA-5 the sample files of the Designer are not opened', !r.log.some((l) => /sample|design\//.test(l)));
    eq('UI-RNA-11 the raw axe result of each state is kept in --out', true, fs.existsSync(path.join(root, 'out/axe/src/btn/btn.tsx/DS-BTN/hover.json')) && fs.existsSync(path.join(root, 'out/axe/src/card/card.tsx/DS-CARD/default.json')));
    const raw = JSON.parse(fs.readFileSync(path.join(root, 'out/axe/src/btn/btn.tsx/DS-BTN/default.json'), 'utf8'));
    eq('UI-RNA-13 incomplete results stay in the artifact JSON and are no finding', 'color-contrast', raw.incomplete[0].id);
    eq('UI-RNA-8 UI-RNA-18 the artifact of a scan holds axe/ and the record of blocked requests, nothing else', 'axe blocked-requests.txt', fs.readdirSync(path.join(root, 'out')).join(' '));
  }
  {
    const root = fx.project();
    fx.storybook(root, {});
    const clean = { 'btn--default': {}, 'btn--hover': {}, 'card--default': {} };
    const r = await scan(root, 'DS-BTN\nDS-CARD\n', clean);
    eq('UI-RNA-11 a clean run prints the OK line with the number of states and exits 0', 'ui-rn-a11y: OK (3 states)\n', gate.renderScan(r.out).text);
    eq('UI-RNA-11 a clean run exits 0', 0, gate.renderScan(r.out).status);
    const noStory = await scan(fx.project(), 'DS-BTN\n', clean);
    check('UI-RNA-12 a built Storybook without a readable index.json is a failed run (exit 1 class), the driver closed', noStory.error !== undefined && /no readable index\.json/.test(noStory.error.message) && noStory.log[noStory.log.length - 1] === 'close', noStory.error && noStory.error.message);
  }
  {
    const root = fx.project();
    fx.storybook(root, { 'btn--hover': null });
    const r = await scan(root, 'DS-BTN\n', { 'btn--default': {} });
    eq('UI-RNA-11 a state without a story is MISSING-STORY, as UI-RN-20 prints it', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', r.out.lines.join('\n'));
    const root2 = fx.project();
    fx.storybook(root2, {});
    const r2 = await scan(root2, 'DS-CARD\n', { 'card--default': null });
    eq('UI-RNA-11 a story without the tagged element is NO-ROOT <file> <ID> <state>, as UI-RN-20 prints it', 'NO-ROOT src/card/card.stories.tsx DS-CARD default', r2.out.lines.join('\n'));
    eq('UI-RNA-11 a story without a root counts no state', 0, r2.out.count);
  }
  {
    const root = fx.project();
    fx.storybook(root, {});
    put(root, '.claude/ui-react-native.json', { viewport: '640x480', screens: [{ id: 'home', path: '/' }, { id: 'login', path: '/login', steps: [{ click: '#x' }] }, { id: 'gone', path: '/gone' }] });
    const screens = { home: { axe: [['color-contrast', 'p']], unreachable: ['body > a:nth-child(2)'], notVisible: ['body > button#b'], trap: 'body > div#d' }, login: { failed: 'step 1' }, gone: { failed: 'status 404' } };
    const r = await scan(root, `${SKIPPED}\n`, {}, screens, { UI_RN_APP_URL: 'http://localhost:9/' });
    eq('UI-RNA-17 a screen\'s findings use - as component, screen as element and the id as state; a screen that could not be checked is SCREEN-FAILED, all sorted',
      ['AXE - screen home color-contrast p',
        'KEYBOARD-FOCUS-NOT-VISIBLE - screen home body > button#b',
        'KEYBOARD-TRAP - screen home body > div#d',
        'KEYBOARD-UNREACHABLE - screen home body > a:nth-child(2)',
        'SCREEN-FAILED - screen gone status 404',
        'SCREEN-FAILED - screen login step 1'].join('\n'), r.out.lines.join('\n'));
    eq('UI-RNA-17 each listed screen is opened in array order under the base URL (a trailing slash does not double), with its steps; no story is opened for the skipped line', 'create 640x480 screen home http://localhost:9/ steps=0 screen login http://localhost:9/login steps=1 screen gone http://localhost:9/gone steps=0 close', r.log.join(' '));
    eq('UI-RNA-7 a skipped element list with screens runs the screens only; the screens are the states counted', 3, r.out.count);
    check('UI-RNA-17 a screen checked has its axe result kept, a failed one has none', fs.existsSync(path.join(root, 'out/axe/screens/home.json')) && !fs.existsSync(path.join(root, 'out/axe/screens/login.json')));
    const both = await scan(root, 'DS-CARD\n', { 'card--default': {} }, { home: {}, login: {}, gone: {} }, { UI_RN_APP_URL: 'http://localhost:9' });
    eq('UI-RNA-17 the listed screens are checked together with the elements of the run', 'ui-rn-a11y: OK (4 states)\n', gate.renderScan(both.out).text);
    // UI-RNA-18: the origin of the application reaches the browser, the aborted requests land in the artifact.
    eq('UI-RNA-18 the driver is created with the origin of UI_RN_APP_URL (path and slash dropped, localhost kept)', 'http://localhost:9', options_[options_.length - 1].appOrigin);
    blockedStub = [{ url: 'https://cdn.example/x.js', where: 'screen login' }, { url: 'https://api.example/list', where: 'screen home' }, { url: 'https://cdn.example/x.js', where: 'screen login' }];
    const rec = await scan(root, `${SKIPPED}\n`, {}, { home: {}, login: {}, gone: {} }, { UI_RN_APP_URL: 'http://localhost:9' });
    eq('UI-RNA-18 a blocked request is no finding', 'ui-rn-a11y: OK (3 states)\n', gate.renderScan(rec.out).text);
    eq('UI-RNA-18 each aborted request is recorded as URL and state, sorted, once', 'https://api.example/list screen home\nhttps://cdn.example/x.js screen login\n', fs.readFileSync(path.join(root, 'out/blocked-requests.txt'), 'utf8'));
    const quiet = await scan(root, `${SKIPPED}\n`, {}, { home: {}, login: {}, gone: {} }, { UI_RN_APP_URL: 'http://localhost:9' });
    eq('UI-RNA-18 the record exists and is empty when nothing was aborted', '', fs.readFileSync(path.join(root, 'out/blocked-requests.txt'), 'utf8') + (quiet.error ? 'error' : ''));
    // UI-RNA-18: a cut-off walk is no finding but is recorded, one line per state; no file when none is cut off.
    const cut = await scan(root, 'DS-CARD\n', { 'card--default': { cutOff: 200 } }, { home: { cutOff: 200 }, login: {}, gone: {} }, { UI_RN_APP_URL: 'http://localhost:9' });
    eq('UI-RNA-18 a cut-off walk is no finding', 'ui-rn-a11y: OK (4 states)\n', gate.renderScan(cut.out).text);
    eq('UI-RNA-18 walk-cut-off.txt has one line per cut-off state: element, state, the number reached; screen and its id for a screen', 'DS-CARD default 200\nscreen home 200\n', fs.readFileSync(path.join(root, 'out/walk-cut-off.txt'), 'utf8'));
    const whole = await scan(root, 'DS-CARD\n', { 'card--default': {} }, { home: {}, login: {}, gone: {} }, { UI_RN_APP_URL: 'http://localhost:9' });
    eq('UI-RNA-18 the file is not written when no walk is cut off (a file of an earlier run is gone)', false, fs.existsSync(path.join(root, 'out/walk-cut-off.txt')) || whole.error !== undefined);
    const badUrl = await scan(root, `${SKIPPED}\n`, {}, {}, { UI_RN_APP_URL: 'not a url' });
    check('UI-RNA-18 a base URL that is not a URL is a usage error before the driver is created', badUrl.error !== undefined && /is not a URL/.test(badUrl.error.message) && badUrl.log.length === 0, badUrl.error && badUrl.error.message);
    const none = await scan(root, `${SKIPPED}\n`, {}, { home: {}, login: {}, gone: {} }, { UI_RN_APP_URL: 'http://localhost:9' });
    eq('UI-RNA-17 a run with no element still checks every listed screen', 'ui-rn-a11y: OK (3 states)\n', gate.renderScan(none.out).text);
    const noUrl = await scan(root, `${SKIPPED}\n`, {}, {}, {});
    check('UI-RNA-16 screens listed with no base URL are a usage error before the driver is created', noUrl.error !== undefined && /UI_RN_APP_URL/.test(noUrl.error.message) && noUrl.log.length === 0, noUrl.error && noUrl.error.message);
  }
  {
    const root = fx.project();
    fx.storybook(root, {});
    const empty = await scan(root, `${SKIPPED}\n`, {});
    eq('UI-RNA-7 a skipped list and no screen checks nothing', 'ui-rn-a11y: OK (0 states)\n', gate.renderScan(empty.out).text);
    check('UI-RNA-7 and opens no story', !empty.log.some((l) => l.startsWith('open ')));
    const same = await scan(root, 'DS-BTN\nDS-BTN\n', { 'btn--default': { axe: [['image-alt', 'img']] }, 'btn--hover': { axe: [['image-alt', 'img']] } });
    eq('UI-RNA-11 an element named twice is checked once (lines are unique)', 2, same.out.lines.length);
  }
  next();
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });

// ---- the body of the two jobs, run (UI-RNA-7, UI-RNA-8, UI-RNA-8, UI-RNA-20, UI-RNA-16, UI-RNA-17) --------------------------
function stubs(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['npm', 'npx', 'pnpm', 'yarn']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\n`, { mode: 0o755 });
  // The two commands of ui-rn-a11y.cjs need a browser: log them and exit with the chosen status. Every other
  // `node` call (select, the config reader, the readiness probe, an application) is the real one.
  fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh
case "$*" in
  *ui-rn-a11y.cjs*) echo "node $*" >> "$STUB_LOG"
    case "$2" in
      self-test) exit "\${STUB_SELFTEST_STATUS:-0}" ;;
      *) exit "\${STUB_SCAN_STATUS:-0}" ;;
    esac ;;
esac
exec "$REAL_NODE" "$@"
`, { mode: 0o755 });
  return bin;
}
const STUB_HOME = tmp('ui-rn-a11y-stubs');
function jobProject(uiWebConfig) {
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  // The config is part of the base commit: a changed config selects every element (UI-RN-3).
  if (uiWebConfig) put(root, '.claude/ui-react-native.json', uiWebConfig);
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\n');
  const origin = tmp('ui-rn-a11y-origin');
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
  // A directory of this test's own: the stubs include a `node` wrapper, which must never reach the shared temp directory
  // where the other tests keep their stand-ins for npm.
  const bin = stubs(STUB_HOME);
  const r = cp.spawnSync('sh', [script || '.claude/stack/ui-react-native/tooling/ui-rn-a11y-job.sh'].concat(mode === null ? [] : [mode]), {
    cwd: root, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, REAL_NODE: process.execPath,
      UI_RN_STORYBOOK_BUILD: 'sh tools/build.sh', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
      // A CI_JOB_IMAGE of the host running this test must not leak into the preflight (UI-RNA-10).
      UI_RN_IMAGE: table['CI image'], CI_JOB_IMAGE: '',
    }, env || {}),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter((l) => l !== '') : [] };
}
const NPM_CI = 'npm ci --no-audit --no-fund';
const PACKAGES = `playwright@${table.Playwright} storybook@${table.Storybook} react-native-web@${table['react-native-web']} @axe-core/playwright@${AXE_PW} axe-core@${AXE}`;
const INSTALL = `npm install --no-save --no-audit --no-fund ${PACKAGES}`;
const SELF = 'node .claude/stack/ui-react-native/tooling/ui-rn-a11y.cjs self-test';
const SCAN = 'node .claude/stack/ui-react-native/tooling/ui-rn-a11y.cjs scan --elements ui-rn-a11y/elements.txt --out ui-rn-a11y';
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function dead(pid) {
  for (let i = 0; i < 30; i++) { if (!alive(pid)) return true; await sleep(100); }
  return false;
}

function next() {
  jobCases().then(() => finish('the React Native accessibility gate: the config key screens, the usage errors, the scan against a stub driver (stories, screens, finding lines, order, OK line, artifacts), the fragment, the index, the pinned versions and the body of the two jobs (skip, install with the axe packages, self-test before scan, the application started, awaited and stopped)'))
    .catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });
}

async function jobCases() {
  {
    const root = jobProject();
    put(root, 'README.md', 'changed\n');
    fx.commitAll(root, 'docs only');
    const r = job(root, 'mr');
    eq('UI-RNA-7 an empty selection and no screen ends the job green (exit)', 0, r.status);
    check('UI-RNA-7 it prints the select line and then its own skipped line', r.stdout.trim() === `${SKIPPED}\nui-rn-a11y: skipped (no affected element)`, r.stdout);
    eq('UI-RNA-7 it installs nothing, builds nothing, runs no self-test and no scan', '', r.calls.join('\n'));
    eq('UI-RNA-8 the element list is in the artifact directory', `${SKIPPED}\n`, fs.readFileSync(path.join(root, 'ui-rn-a11y/elements.txt'), 'utf8'));
  }
  {
    const root = jobProject();
    put(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
    fx.commitAll(root, 'card');
    const r = job(root, 'mr');
    eq('UI-RNA-8 a selected set: install, install of the pinned tools with the axe packages in the same command, Storybook build, self-test, then scan', [NPM_CI, INSTALL, 'built', SELF, SCAN].join('\n'), r.calls.join('\n'));
    eq('UI-RNA-8 UI-RNA-8 the job passes the status of a clean run through', 0, r.status);
    eq('UI-RNA-7 the job uses the select of the screenshot jobs: its list is the artifact\'s first file', 'DS-CARD\n', fs.readFileSync(path.join(root, 'ui-rn-a11y/elements.txt'), 'utf8'));
    const st = job(root, 'mr', { STUB_SELFTEST_STATUS: '1' });
    eq('UI-RNA-8 a failing self-test ends the job with its status', 1, st.status);
    eq('UI-RNA-8 and the scan never runs', [NPM_CI, INSTALL, 'built', SELF].join('\n'), st.calls.join('\n'));
    eq('UI-RNA-12 UI-RNA-8 the job passes the status of scan through (1)', 1, job(root, 'mr', { STUB_SCAN_STATUS: '1' }).status);
    eq('UI-RNA-12 UI-RNA-8 the job passes the status of scan through (2)', 2, job(root, 'mr', { STUB_SCAN_STATUS: '2' }).status);
    eq('UI-RNA-6 the mr mode needs the target branch of the merge request', 1, job(root, 'mr', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
    eq('UI-RNA-6 no mode is a usage error', 2, job(root, null).status);
    eq('UI-RNA-6 an unknown mode is a usage error', 2, job(root, 'both').status);
  }
  {
    const root = jobProject();
    const r = job(root, 'full', { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' });
    eq('UI-RNA-6 the full mode selects the whole palette with no merge request variable', 'DS-BTN\nDS-CARD\nDS-LONE\n', fs.readFileSync(path.join(root, 'ui-rn-a11y/elements.txt'), 'utf8'));
    eq('UI-RNA-6 the full mode runs the self-test and the scan', [NPM_CI, INSTALL, 'built', SELF, SCAN].join('\n'), r.calls.join('\n'));
  }
  // ---- UI-RNA-8: the Storybook build command is the consumer's variable, else the default of the screenshot jobs
  {
    const root = jobProject();
    const unset = job(root, 'full', { UI_RN_STORYBOOK_BUILD: '' });
    eq('UI-RNA-8 an empty variable falls back to the bare command', [NPM_CI, INSTALL, 'npx storybook build -o storybook-static', SELF, SCAN].join('\n'), unset.calls.join('\n'));
    const own = job(root, 'full');
    eq('UI-RNA-8 the consumer\'s value is run as written', [NPM_CI, INSTALL, 'built', SELF, SCAN].join('\n'), own.calls.join('\n'));
  }
  // ---- UI-RNA-10: the Playwright version preflight of the screenshot job runs first, in both modes
  {
    const root = jobProject();
    const other = 'mcr.microsoft.com/playwright:v1.0.0-noble';
    const MISMATCH = (img, variable = 'UI_RN_IMAGE') => `ui-rn-screenshots: Playwright image version 1.0.0 does not match playwright package version ${table.Playwright}; ${variable} chose the image ${img}`;
    const UNREADABLE = (img, variable = 'UI_RN_IMAGE') => `ui-rn-screenshots: no Playwright version can be read from the tag of the image ${img} chosen by ${variable}; use a tag of the form v<X.Y.Z> or v<X.Y.Z>-<suffix>`;
    for (const mode of ['mr', 'full']) {
      const r = job(root, mode, { UI_RN_IMAGE: other });
      eq(`UI-RNA-10 the ${mode} mode refuses a mismatched image tag (exit)`, 2, r.status);
      eq(`UI-RNA-10 the ${mode} mode writes the one line of UI-RN-53 and nothing else`, MISMATCH(other), r.stderr.trim());
      eq(`UI-RNA-10 the ${mode} mode prints nothing on standard output after a refusal`, '', r.stdout);
      eq(`UI-RNA-10 the ${mode} mode installs, builds and scans nothing after a refusal`, '', r.calls.join('\n'));
      eq(`UI-RNA-10 the ${mode} mode creates no artifact directory after a refusal`, false, fs.existsSync(path.join(root, 'ui-rn-a11y')));
      for (const bad of ['x/playwright:latest', 'mcr.microsoft.com/playwright@sha256:' + 'a'.repeat(64)]) {
        const u = job(root, mode, { UI_RN_IMAGE: bad });
        eq(`UI-RNA-10 the ${mode} mode refuses the unreadable tag '${bad}' (exit)`, 2, u.status);
        eq(`UI-RNA-10 the ${mode} mode writes the unreadable-tag line for '${bad}'`, UNREADABLE(bad), u.stderr.trim());
        eq(`UI-RNA-10 the ${mode} mode runs nothing after the unreadable tag '${bad}'`, '', u.calls.join('\n'));
      }
    }
    eq('UI-RNA-10 CI_JOB_IMAGE is read before UI_RN_IMAGE and named in the line', MISMATCH(other, 'CI_JOB_IMAGE'), job(root, 'full', { CI_JOB_IMAGE: other }).stderr.trim());
    eq('UI-RNA-10 the preflight runs before the target branch is looked at', 2, job(root, 'mr', { UI_RN_IMAGE: other, CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '' }).status);
    const ok = job(root, 'full');
    eq('UI-RNA-10 a matching tag proceeds to the end (exit)', 0, ok.status);
    eq('UI-RNA-10 a matching tag adds no output of its own', '', ok.stderr);
    const body0 = body.replace(/^\s*#.*$/gm, '');
    check('UI-RNA-10 the script runs the preflight mode of the screenshot script, in the mr and the full mode', (body0.match(/sh "\$SHOTS_JOB" preflight/g) || []).length === 2);
    check('UI-RNA-10 the script holds no copy of the tag parsing', !body0.includes('%%[@]*') && !body0.includes('does not match playwright package version'));
    check('UI-RNA-10 the screenshot script has the preflight mode the a11y script calls', /^  preflight\)/m.test(fs.readFileSync(path.join(TOOLING, 'ui-rn-screenshots-job.sh'), 'utf8')));
  }
  // ---- screens and the application (UI-RNA-16, UI-RNA-17)
  {
    const root = jobProject({ viewport: '640x480', screens: [{ id: 'home', path: '/' }] });
    const noStart = job(root, 'mr', { UI_RN_APP_URL: 'http://127.0.0.1:9' });
    eq('UI-RNA-16 screens without UI_RN_APP_START are exit 2', 2, noStart.status);
    check('UI-RNA-16 the message names the variable', noStart.stderr.includes('UI_RN_APP_START'), noStart.stderr);
    eq('UI-RNA-16 and nothing is installed', '', noStart.calls.join('\n'));
    const noUrl = job(root, 'mr', { UI_RN_APP_START: 'sleep 1' });
    eq('UI-RNA-16 screens without UI_RN_APP_URL are exit 2', 2, noUrl.status);
    check('UI-RNA-16 the message names the variable', noUrl.stderr.includes('UI_RN_APP_URL'), noUrl.stderr);
    eq('UI-RNA-16 UI_RN_APP_TIMEOUT that is not a whole number is exit 2', 2, job(root, 'mr', { UI_RN_APP_START: 'sleep 1', UI_RN_APP_URL: 'http://127.0.0.1:9', UI_RN_APP_TIMEOUT: 'soon' }).status);

    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const server = `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')"`;
    const ok = job(root, 'mr', { UI_RN_APP_START: server, UI_RN_APP_URL: url, UI_RN_APP_TIMEOUT: '30' });
    eq('UI-RNA-17 a merge request that touches no element still scans the listed screens (exit)', 0, ok.status);
    eq('UI-RNA-17 it installs, starts the application, runs the self-test and the scan, and builds no Storybook (no element)', [NPM_CI, INSTALL, SELF, SCAN].join('\n'), ok.calls.join('\n'));
    const refused = await new Promise((resolve) => { const c = net.connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); resolve(false); }); c.on('error', () => resolve(true)); });
    eq('UI-RNA-16 the application is stopped when the job ends', true, refused);

    const early = job(root, 'mr', { UI_RN_APP_START: 'exit 3', UI_RN_APP_URL: url, UI_RN_APP_TIMEOUT: '30' });
    eq('UI-RNA-16 a start command that ends first is exit 1', 1, early.status);
    check('UI-RNA-16 the message names its status', early.stderr.includes('ui-rn-a11y: the start command exited with status 3 before the application answered'), early.stderr);
    check('UI-RNA-16 no self-test and no scan runs', !early.calls.includes(SELF) && !early.calls.includes(SCAN));

    const pidFile = path.join(root, 'app.pid');
    const slow = job(root, 'mr', { UI_RN_APP_START: `echo $$ > ${JSON.stringify(pidFile.replace(/\\/g, '/'))}; exec sleep 60`, UI_RN_APP_URL: url, UI_RN_APP_TIMEOUT: '2' });
    eq('UI-RNA-16 an application that does not answer in time is exit 1', 1, slow.status);
    check('UI-RNA-16 the message names the URL and the limit', slow.stderr.includes(`ui-rn-a11y: the application did not answer at ${url} within 2 s`), slow.stderr);
    const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    check('UI-RNA-16 the started process is stopped whatever the result', Number.isInteger(pid) && await dead(pid), `pid ${pid}`);
    check('UI-RNA-16 no self-test and no scan runs for an application that never answered', !slow.calls.includes(SELF));

    const failing = job(root, 'mr', { UI_RN_APP_START: server, UI_RN_APP_URL: url, UI_RN_APP_TIMEOUT: '30', STUB_SELFTEST_STATUS: '1' });
    eq('UI-RNA-8 a failing self-test with an application running is exit 1', 1, failing.status);
    const refused2 = await new Promise((resolve) => { const c = net.connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); resolve(false); }); c.on('error', () => resolve(true)); });
    eq('UI-RNA-16 and the application is stopped', true, refused2);
  }
  {
    const root = jobProject({ screens: [{ id: 'home', path: 'oops' }] });
    const r = job(root, 'full');
    eq('UI-RNA-15 a bad screens config ends the job with exit 2 at select', 2, r.status);
    eq('UI-RNA-15 and installs nothing', '', r.calls.join('\n'));
  }
  // ---- the install step shared with the screenshot jobs (UI-RNA-8, UI-RNA-20)
  {
    const install = (files, env) => {
      const dir = tmp('ui-rn-a11y-install');
      for (const f of files) put(dir, f, f === 'package.json' ? '{}' : '');
      fx.copyDir(TOOLING, path.join(dir, '.claude/stack/ui-react-native/tooling'));
      const bin = stubs(dir);
      const log = path.join(dir, 'stub.log');
      const r = cp.spawnSync('sh', ['.claude/stack/ui-react-native/tooling/ui-rn-a11y-job.sh', 'install'], {
        cwd: dir, encoding: 'utf8', env: Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, REAL_NODE: process.execPath }, env || {}),
      });
      return { status: r.status, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '' };
    };
    let r = install(['package.json', 'package-lock.json']);
    eq('UI-RNA-20 npm: the pinned tools and the axe packages go on in one command', `${NPM_CI}\n${INSTALL}`, r.calls);
    r = install(['package.json', 'pnpm-lock.yaml']);
    eq('UI-RNA-20 pnpm: the same list with pnpm add -D', `npm install --global --no-audit --no-fund pnpm@${table.pnpm}\npnpm install --frozen-lockfile\npnpm add -D ${PACKAGES}`, r.calls);
    r = install(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
    check('UI-RNA-20 pnpm in a workspace: -w and the same list', r.calls.endsWith(`pnpm add -D -w ${PACKAGES}`), r.calls);
    r = install(['package.json', 'yarn.lock']);
    eq('UI-RNA-20 yarn: the same list with yarn add -D -W', `npm install --global --no-audit --no-fund yarn@${table.Yarn}\nyarn install --frozen-lockfile\nyarn add -D -W ${PACKAGES}`, r.calls);
    r = install(['package.json'], { UI_RN_INSTALL: 'echo custom >> "$STUB_LOG"' });
    eq('UI-RNA-8 UI_RN_INSTALL replaces the install, the pinned tools still go on', `custom\n${INSTALL}`, r.calls);
    r = install(['package.json']);
    eq('UI-RNA-8 no lockfile is exit 2 (the rule of UI-RN-48)', 2, r.status);
    check('UI-RNA-8 the refusal is the job\'s own: it names ui-rn-a11y and UI_RN_INSTALL', r.stderr.startsWith('ui-rn-a11y: ') && r.stderr.includes('UI_RN_INSTALL'), r.stderr);
    eq('UI-RNA-8 and installs nothing', '', r.calls);
    r = install(['package-lock.json', 'yarn.lock']);
    eq('UI-RNA-8 two lockfiles are exit 2', 2, r.status);
  }
}
