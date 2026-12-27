// tests/lib/ui-web-ondemand-cases.cjs — the cases of tests/ui-web-ondemand.test.sh (facts UI-WEB-135..138, UI-WEB-140, UI-WEB-142..144, UI-WEB-148, UI-WEB-149,
// CI-WFR-6): the on-demand screenshot job of stack/ui-web. The fragments are PARSED (tests/lib/mini-yaml.cjs) and the rules are evaluated against
// simulated pipelines (tests/lib/ci-rules-eval.cjs); the body of the job (tooling/ui-web-screenshots-job.sh, mode `ondemand`) is RUN in a fixture
// repository with stand-ins for npm and the Storybook build and the browser-free renderer of tests/lib/fake-renderer.cjs. The real browser is
// tests/ui-web-ondemand-browser.test.sh. Node core only; the shell is sh, as in the job.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const ev = require('./ci-rules-eval.cjs');
const fx = require('./ui-web-fixture.cjs');

const REPO = fx.repo;
const LAYER = path.join(REPO, 'stack', 'ui-web');
const JOB_NAME = 'ui-web-screenshots-ondemand';
const EXCLUDE_IF = '$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB';
const SCRIPT = path.join(LAYER, 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const fragmentOf = (rel) => yaml.parse(readText(path.join(REPO, ...rel.split('/'))));

// Every fragment file under a ci/ directory of core, of tooling or of a layer.
function fragmentFiles() {
  const out = [];
  for (const top of ['core', 'tooling']) {
    for (const f of fs.readdirSync(path.join(REPO, top, 'ci'))) if (f.endsWith('.yml')) out.push(`${top}/ci/${f}`);
  }
  for (const layer of fs.readdirSync(path.join(REPO, 'stack'))) {
    const dir = path.join(REPO, 'stack', layer, 'ci');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.yml')) out.push(`stack/${layer}/ci/${f}`);
  }
  return out.sort();
}
const FILES = fragmentFiles();
const DOCS = new Map(FILES.map((rel) => [rel, fragmentOf(rel)]));
const ALL = Object.assign({}, ...[...DOCS.values()]);
const jobNames = (doc) => Object.keys(doc).filter((k) => !k.startsWith('.'));

const ondemandDoc = DOCS.get('stack/ui-web/ci/ui-web-screenshots-ondemand.yml');
check('UI-WEB-135 the fragment ui-web-screenshots-ondemand.yml exists and defines exactly the one job', ondemandDoc !== undefined && jobNames(ondemandDoc).join(' ') === JOB_NAME, ondemandDoc && Object.keys(ondemandDoc).join(' '));
const job = ondemandDoc[JOB_NAME];

// ---- UI-WEB-135, UI-WEB-136: the shape of the job ----------------------------------------------------------------------------------
eq('UI-WEB-135 UI-WEB-136 the job extends the defaults of the other two screenshot jobs, then its own empty hook last', '.ui-web-screenshots-defaults .ui-web-screenshots-ondemand-project', job.extends.join(' '));
eq('UI-WEB-135 the job is in the verify stage', 'verify', job.stage);
eq('UI-WEB-135 the job needs the layer image build', 'ui-web-image-build', job.needs.join(' '));
eq('UI-WEB-135 the job runs the shared body in its ondemand mode', 'sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh ondemand', job.script.join(' && '));
check('UI-WEB-135 the job is not interruptible', job.interruptible !== true, String(job.interruptible));
eq('UI-WEB-135 the job has exactly one rule, with no changes filter and no when', JSON.stringify([{ if: `$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB == "${JOB_NAME}"` }]), JSON.stringify(job.rules));
check('UI-WEB-136 the layer defines no hook .ui-web-screenshots-ondemand-project itself (the consumer owns it)', !FILES.some((rel) => Object.prototype.hasOwnProperty.call(DOCS.get(rel), '.ui-web-screenshots-ondemand-project')));
check('UI-WEB-136 no fragment of core or of a layer sets a resource_group', FILES.every((rel) => !/resource_group/.test(JSON.stringify(DOCS.get(rel)))), FILES.filter((rel) => /resource_group/.test(JSON.stringify(DOCS.get(rel)))).join(' '));
check('UI-WEB-136 the job sets no image or variable of its own, so the hook can', !('image' in job) && !('variables' in job));
{
  const readme = readText(path.join(LAYER, 'README.md'));
  check('UI-WEB-136 the README lists the hook among those seeded once', readme.includes('`.ui-web-screenshots-ondemand-project`'));
}

// ---- UI-WEB-145: the README recommends exactly two render resource groups and states the cost ----------------------------------------
{
  const readme = readText(path.join(LAYER, 'README.md'));
  const section = (readme.split('\n## The on-demand screenshot job\n')[1] || '').split('\n## ')[0];
  const bullet = section.split('\n').find((l) => l.startsWith('* **Two render resource groups, exactly.**')) || '';
  check('UI-WEB-145 the README has the section of the on-demand job with a bullet for the two groups', bullet !== '', section.slice(0, 200));
  for (const hook of ['.ui-web-screenshots-project', '.ui-web-screenshots-release-project', '.ui-web-board-project', '.ui-web-board-release-project', '.ui-web-a11y-project', '.ui-web-a11y-release-project']) {
    check(`UI-WEB-145 the shared group is recommended for ${hook}`, bullet.includes(`\`${hook}\``), bullet);
  }
  check('UI-WEB-145 the second group is for .ui-web-screenshots-ondemand-project alone', /a second, for example `render-ondemand`, in `\.ui-web-screenshots-ondemand-project` alone/.test(bullet), bullet);
  check('UI-WEB-145 the reason is given: a group has no priority, so the on-demand job would wait behind whole pipelines, and in a group of its own it waits for other on-demand jobs only', /no priority/.test(bullet) && /behind whole pipelines/.test(bullet) && /waits for other on-demand jobs only/.test(bullet), bullet);
  check('UI-WEB-145 UI-LAY-8 at most two render jobs run at once, one in each group, one slot always for on-demand jobs', /At most two render jobs run at once/.test(bullet) && /one slot always belongs to on-demand jobs/.test(bullet), bullet);
  check('UI-WEB-145 the cost is stated: in a full pipeline the screenshot and the accessibility job no longer run side by side', /\*\*The cost, stated plainly\.\*\* In a full pipeline the screenshot job and the accessibility job no longer run side by side/.test(section), section);
}

// ---- UI-WEB-135, UI-WEB-142, UI-WEB-143: which pipelines the job is in, and the exclusion of every other job -----------------------
const BASE = { CI_DEFAULT_BRANCH: 'main' };
const pipelines = {
  'an API pipeline naming the job': { CI_PIPELINE_SOURCE: 'api', CI_COMMIT_BRANCH: 'task/1-x', ONDEMAND_JOB: JOB_NAME },
  'an API pipeline naming another job': { CI_PIPELINE_SOURCE: 'api', CI_COMMIT_BRANCH: 'task/1-x', ONDEMAND_JOB: 'other-job' },
  'an API pipeline with no variable': { CI_PIPELINE_SOURCE: 'api', CI_COMMIT_BRANCH: 'task/1-x' },
  'a merge request pipeline': { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main' },
  'a push to the default branch': { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'main' },
  'a push to a task branch': { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'task/1-x' },
  'a push to a release branch': { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'chore/release-v2.45.0' },
  'a tag push': { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: 'v2.45.0' },
  'a schedule pipeline': { CI_PIPELINE_SOURCE: 'schedule', CI_COMMIT_BRANCH: 'main' },
  'a push with a project variable ONDEMAND_JOB set': { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'main', ONDEMAND_JOB: JOB_NAME },
  'a merge request pipeline with a project variable ONDEMAND_JOB set': { CI_PIPELINE_SOURCE: 'merge_request_event', ONDEMAND_JOB: JOB_NAME },
};
const inPipeline = (name, vars, changed) => ev.evaluate(ev.resolveJob(ALL, name, {}), { vars: Object.assign({}, BASE, vars), changed: changed || [] }).included;
for (const [label, vars] of Object.entries(pipelines)) {
  const expected = label === 'an API pipeline naming the job';
  eq(`UI-WEB-135 UI-WEB-148 the job is ${expected ? '' : 'not '}in ${label}`, expected, inPipeline(JOB_NAME, vars));
}
{
  const EXCEPTIONS = [JOB_NAME, 'ui-web-image-build'];
  const all = [];
  for (const rel of FILES) for (const name of jobNames(DOCS.get(rel))) all.push({ rel, name, job: DOCS.get(rel)[name] });
  check('UI-WEB-143 the fragments define the jobs of every layer (a sweep of more than twenty jobs)', all.length > 20, String(all.length));
  const lacking = all.filter((j) => !EXCEPTIONS.includes(j.name) && !(Array.isArray(j.job.rules) && j.job.rules.length >= 2 && j.job.rules[0].if === EXCLUDE_IF && j.job.rules[0].when === 'never'));
  eq('UI-WEB-143 every job of every fragment of core and of the layers but the two exceptions has the exclusion rule first, with when: never', '', lacking.map((j) => `${j.rel}:${j.name}`).join(' '));
  const excepted = all.filter((j) => EXCEPTIONS.includes(j.name));
  eq('UI-WEB-143 the two exceptions are in the fragments, and are the only jobs without the rule', EXCEPTIONS.slice().sort().join(' '), excepted.map((j) => j.name).sort().join(' '));
  check('UI-WEB-143 the image build job, one of the two exceptions, carries no exclusion rule', !excepted.find((j) => j.name === 'ui-web-image-build').job.rules);
  // A job that had no rules gets the exclusion and then `when: on_success`, and keeps the shape of its other rules.
  const noRulesBefore = all.filter((j) => !EXCEPTIONS.includes(j.name) && j.job.rules.length === 2 && j.job.rules[1].when === 'on_success' && Object.keys(j.job.rules[1]).length === 1);
  check('UI-WEB-143 a job with no rules of its own gets the exclusion rule and then `- when: on_success`', noRulesBefore.length >= 5 && noRulesBefore.some((j) => j.name === 'docs-facts-check'), String(noRulesBefore.length));
  // The pipeline of UI-WEB-142: the API pipeline naming the job holds the image build and the job and no other job.
  const onDemand = pipelines['an API pipeline naming the job'];
  const present = all.filter((j) => inPipeline(j.name, onDemand, ['src/a.ts', '.gitlab-ci.yml', 'package.json', 'pom.xml', 'docs/a.md'])).map((j) => j.name).sort();
  eq('UI-WEB-142 the on-demand API pipeline holds the layer image build and the job and no other job of a fragment', [JOB_NAME, 'ui-web-image-build'].sort().join(' '), present.join(' '));
  // Every other pipeline keeps every job it had: where the exclusion rule does not match, the rules after it decide exactly as they did alone.
  const withoutExclusion = (j) => Object.assign({}, ev.resolveJob(ALL, j.name, {}), { rules: j.job.rules.slice(1) });
  for (const label of ['a merge request pipeline', 'a push to the default branch', 'a push to a release branch', 'a tag push', 'a push with a project variable ONDEMAND_JOB set', 'a merge request pipeline with a project variable ONDEMAND_JOB set']) {
    const vars = Object.assign({}, BASE, pipelines[label]);
    const changed = ['src/a.ts', '.gitlab-ci.yml', 'package.json', 'pom.xml', 'docs/a.md', 'design/style/a.css'];
    const differing = all.filter((j) => !EXCEPTIONS.includes(j.name) && ev.evaluate(ev.resolveJob(ALL, j.name, {}), { vars, changed }).included !== ev.evaluate(withoutExclusion(j), { vars, changed }).included);
    eq(`UI-WEB-142 the exclusion rule changes the membership of no job in ${label}`, '', differing.map((j) => j.name).join(' '));
  }
  // A job with the always-on tail stays in a pipeline the exclusion does not match, and is out of the on-demand one.
  eq('UI-WEB-142 a job with no rules of its own is in a push pipeline', true, inPipeline('docs-facts-check', pipelines['a push to the default branch']));
  eq('UI-WEB-142 the same job is out of the on-demand API pipeline', false, inPipeline('docs-facts-check', onDemand));
  eq('UI-WEB-142 a project variable ONDEMAND_JOB does not take it out of a push pipeline: the rule names the api source', true, inPipeline('docs-facts-check', pipelines['a push with a project variable ONDEMAND_JOB set']));
}

// ---- UI-WEB-143: the jobs bootstrap.sh writes into the managed block carry the rule too (the three jobs core ships outside a ci/ directory) -------
{
  const boot = readText(path.join(REPO, 'bootstrap.sh')).split('\n');
  for (const name of ['agent-core-base-image-build', 'instructions-drift', 'sync-instructions']) {
    const start = boot.findIndex((l) => l.includes(`echo "${name}:"`));
    check(`UI-WEB-149 the managed block writes the job ${name}`, start > 0);
    // The job ends at the next `echo "<name>:"` line (the next job); its lines are the echo lines before it.
    let end = boot.findIndex((l, i) => i > start && /^\s*echo "[a-z][a-z-]*:"/.test(l));
    if (end < 0) end = start + 40;
    const body = boot.slice(start, end).join('\n');
    const ruleAt = body.indexOf('echo "  rules:"');
    const ifAt = body.indexOf('echo "    - if: \'\\$CI_PIPELINE_SOURCE == \\"api\\" && \\$ONDEMAND_JOB\'"');
    check(`UI-WEB-149 UI-WEB-143 the managed-block job ${name} has the exclusion rule first under rules:`, ruleAt > 0 && ifAt > ruleAt && body.slice(ifAt).includes('echo "      when: never"'), body);
  }
  const syncBody = boot.slice(boot.findIndex((l) => l.includes('echo "sync-instructions:"'))).slice(0, 25).join('\n');
  check('UI-WEB-149 the manual job stays manual and never blocks: when: manual with allow_failure: true after the exclusion', /echo "    - when: manual"\n\s*echo "      allow_failure: true"/.test(syncBody), syncBody);
}

// ---- UI-WEB-144 and CI-WFR-6: the recommended workflow:rules block names the API pipeline first, in the core text and in the README --------
{
  const wfr = readText(path.join(REPO, 'core', 'ci-workflow-rules.md'));
  check('CI-WFR-6 the recommended block of the workflow rules has the API rule first', /workflow:\n\s+rules:\n(?:\s+#[^\n]*\n)?\s+- if: '\$CI_PIPELINE_SOURCE == "api" && \$ONDEMAND_JOB'/.test(wfr), wfr.slice(0, 400));
  const readme = readText(path.join(LAYER, 'README.md'));
  check('UI-WEB-144 the README tells a consumer to put the exclusion rule first in its own jobs and in workflow:rules', readme.includes(EXCLUDE_IF) && /workflow:rules/.test(readme));
}

// ---- UI-WEB-138: check-elements ---------------------------------------------------------------------------------------------------------
const WEB_IMAGE = ALL['.ui-web-screenshots-defaults'].variables.UI_WEB_IMAGE;
{
  const root = fx.project({ layer: false });
  const list = (text) => { const f = path.join(tmp('ui-web-ondemand-list'), 'elements.txt'); fs.writeFileSync(f, text); return f; };
  const check1 = (text, extra) => run(SCRIPT, ['check-elements', '--elements', list(text), '--root', root].concat(extra || []));
  const ok = check1('DS-CARD\nDS-BTN\n');
  eq('UI-WEB-138 check-elements: every ID a palette element is exit 0', 0, ok.status);
  eq('UI-WEB-138 check-elements prints one OK line', 'ui-web-screenshots: check-elements OK (2 elements)', ok.stdout.trim());
  const bad = check1('DS-NOPE\nDS-BTN\nDS-AGAIN\n');
  eq('UI-WEB-138 check-elements: an ID that is no palette element is exit 2', 2, bad.status);
  eq('UI-WEB-138 check-elements names every such ID, in byte order, and prints no OK line', 'ui-web-screenshots: --elements: not an element of the palette: DS-AGAIN, DS-NOPE', bad.stderr.trim());
  eq('UI-WEB-138 a refused list prints nothing on standard output', '', bad.stdout);
  const notId = check1('card\n');
  eq('UI-WEB-138 an entry that is not an element ID is exit 2 naming it', 2, notId.status);
  check('UI-WEB-138 the refusal names the entry', notId.stderr.includes('"card"'), notId.stderr);
  eq('UI-WEB-138 an empty list is exit 2', 2, check1('\n').status);
  eq('UI-WEB-138 a missing --elements is exit 2', 2, run(SCRIPT, ['check-elements', '--root', root]).status);
  eq('UI-WEB-138 an unreadable list file is exit 2', 2, run(SCRIPT, ['check-elements', '--elements', path.join(root, 'absent.txt'), '--root', root]).status);
  const cwd = run(SCRIPT, ['check-elements', '--elements', list('DS-LONE\n')], { cwd: root });
  eq('UI-WEB-138 without --root the palette of the current directory is read', 'ui-web-screenshots: check-elements OK (1 element)', cwd.stdout.trim());
  const beside = tmp('ui-web-ondemand-empty');
  eq('UI-WEB-138 --root names the tree: an ID of the palette at another root is refused', 2, run(SCRIPT, ['check-elements', '--elements', list('DS-BTN\n'), '--root', beside]).status);
  // Only the config and the palette are read: a tree with no component, no style layer and a linkage config that names a tsconfig which is
  // not there (the code linkage map would refuse it) is still checked by the palette alone, with the same verdict and exit codes.
  const sparse = tmp('ui-web-ondemand-sparse');
  fs.cpSync(path.join(root, 'src', 'ui'), path.join(sparse, 'src', 'ui'), { recursive: true });
  put(sparse, '.claude/ui-linkage.json', { tsconfig: 'tsconfig.absent.json', components: ['src/absent'] });
  const sparseRun = (text) => run(SCRIPT, ['check-elements', '--elements', list(text), '--root', sparse]);
  eq('UI-WEB-138 a tree with only the config and the palette is checked: exit 0', 0, sparseRun('DS-CARD\nDS-BTN\n').status);
  eq('UI-WEB-138 ... an unknown ID there is exit 2 naming it', 'ui-web-screenshots: --elements: not an element of the palette: DS-NOPE', sparseRun('DS-NOPE\n').stderr.trim());
  put(sparse, 'src/ui/base/controls/btn/design/btn.json', '{ not json');
  const malformed = sparseRun('DS-CARD\n');
  eq('UI-WEB-138 a malformed passport is exit 1 as before', 1, malformed.status);
  check('UI-WEB-138 ... and the refusal names the passport', malformed.stderr.includes('src/ui/base/controls/btn/design/btn.json'), malformed.stderr);
  put(sparse, '.claude/ui-linkage.json', { bogus: 1 });
  eq('UI-WEB-138 an invalid linkage config is still exit 2', 2, sparseRun('DS-CARD\n').status);
}

// ---- UI-WEB-137, UI-WEB-138, UI-WEB-139, UI-WEB-140: the body of the job, run -------------------------------------------------------
function stubs(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['npm', 'npx', 'pnpm', 'yarn']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\n`, { mode: 0o755 });
  return bin;
}
function jobProject() {
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  put(root, 'node_modules/storybook/package.json', '{}');
  put(root, '.claude/stack/ui-web/tooling/ui-web-renderer.cjs', `module.exports = require(${JSON.stringify(FAKE)});\n`);
  fs.cpSync(path.join(root, 'storybook-static'), path.join(root, '.sb-template'), { recursive: true });
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\nmkdir -p storybook-static\ncp -r .sb-template/. storybook-static/\n');
  put(root, 'package-lock.json', '{}');
  return root;
}
function ondemand(root, elements, env) {
  const log = path.join(root, 'stub.log');
  fs.rmSync(log, { force: true });
  fs.rmSync(path.join(root, 'fake.log'), { force: true });
  const bin = stubs(tmp('ui-web-ondemand-stubs'));
  const e = Object.assign({}, process.env, {
    PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, UI_WEB_FAKE_LOG: path.join(root, 'fake.log'),
    UI_WEB_STORYBOOK_BUILD: 'sh tools/build.sh', UI_WEB_IMAGE: WEB_IMAGE, CI_JOB_IMAGE: '',
    // The mode reads no merge request variable and fetches nothing: no target and no origin are given.
    CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '',
  }, env || {});
  delete e.UI_WEB_ONDEMAND_ELEMENTS;
  if (elements !== null) e.UI_WEB_ONDEMAND_ELEMENTS = elements;
  const r = cp.spawnSync('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', 'ondemand'], { cwd: root, encoding: 'utf8', env: e });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '', fake: fs.existsSync(path.join(root, 'fake.log')) ? fs.readFileSync(path.join(root, 'fake.log'), 'utf8') : '' };
}
const NPM_CI = 'npm ci --no-audit --no-fund';
const outFiles = (root) => {
  const out = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), p); else out.push(p); } };
  const base = path.join(root, 'ui-web-screenshots');
  if (fs.existsSync(base)) walk(base, '');
  return out.sort().join(' ');
};
const PHASE = /^ui-web-screenshots-ondemand: phase (install|build|render) [0-9]+s$/;
{
  const root = jobProject();
  const r = ondemand(root, 'DS-CARD');
  eq('UI-WEB-137 a named element with no baseline: the job is red with the finding (exit 1)', 1, r.status);
  const lines = r.stdout.trim().split('\n');
  eq('UI-WEB-137 the job prints the check, the timing lines of install and build, the findings of compare and then the timing line of the render', 'ui-web-screenshots: check-elements OK (1 element)|install|build|MISSING-BASELINE DS-CARD default|render', [lines[0], (PHASE.exec(lines[1]) || [])[1], (PHASE.exec(lines[2]) || [])[1], lines[3], (PHASE.exec(lines[4]) || [])[1]].join('|'));
  eq('UI-WEB-140 there are exactly three timing lines, each a whole number of seconds', 3, lines.filter((l) => PHASE.test(l)).length);
  eq('UI-WEB-137 the job ran the lockfile install and the Storybook build, in that order, and nothing else', `${NPM_CI}\nbuilt`, r.calls);
  check('UI-WEB-137 UI-WEB-148 the renderer rendered the sample and the story of the named element', r.fake.includes('sample default.html DS-CARD') && r.fake.includes('story card--default'), r.fake);
  check('UI-WEB-137 UI-WEB-148 the renderer rendered nothing of an element that was not named', !/DS-BTN|DS-LONE|btn--|hover/.test(r.fake), r.fake);
  eq('UI-WEB-139 the artifact holds the element list, the proposed baseline and the story image of the named element only, and no Storybook build', 'DS-CARD/default.png elements.txt stories/src/card/card.tsx/DS-CARD/default.png', outFiles(root));
  eq('UI-WEB-138 the element list is the artifact\'s first file, one ID per line', 'DS-CARD\n', fs.readFileSync(path.join(root, 'ui-web-screenshots', 'elements.txt'), 'utf8'));
  check('UI-WEB-139 the job leaves no Storybook build in the checkout: no storybook-static is published', !fs.existsSync(path.join(root, 'storybook-static')));
  // The Designer commits the proposed baseline unchanged: the next run for that element is clean, and still exit 0.
  fx.copyDir(path.join(root, 'ui-web-screenshots', 'DS-CARD'), path.join(root, 'src/ui/base/controls/card/design/baselines'));
  fs.rmSync(path.join(root, 'ui-web-screenshots'), { recursive: true });
  const again = ondemand(root, 'DS-CARD');
  eq('UI-WEB-141 with the proposed baseline committed unchanged the next run is clean (exit)', 0, again.status);
  eq('UI-WEB-141 and its findings are the OK line alone', 'ui-web-screenshots: OK (2 images)', again.stdout.trim().split('\n').filter((l) => !PHASE.test(l)).slice(1).join('\n'));
}
{
  const root = jobProject();
  const r = ondemand(root, ' DS-CARD, DS-BTN,DS-CARD,');
  eq('UI-WEB-138 a list with blanks, a repeated ID and a trailing comma is accepted: the job is red only for the missing baselines (exit)', 1, r.status);
  eq('UI-WEB-138 the element list is sorted, without duplicates, one per line', 'DS-BTN\nDS-CARD\n', fs.readFileSync(path.join(root, 'ui-web-screenshots', 'elements.txt'), 'utf8'));
  check('UI-WEB-137 both named elements, and only they, are rendered: DS-LONE is not', r.fake.includes('DS-BTN') && r.fake.includes('DS-CARD') && !r.fake.includes('DS-LONE'), r.fake);
}
{
  const unknown = jobProject();
  const r = ondemand(unknown, 'DS-CARD,DS-NOPE,DS-ALSO');
  eq('UI-WEB-138 UI-WEB-148 an ID that is no palette element is exit 2', 2, r.status);
  check('UI-WEB-138 the refusal names every unknown ID', r.stderr.includes('DS-ALSO, DS-NOPE'), r.stderr);
  eq('UI-WEB-138 UI-WEB-148 a refused list runs no install and no Storybook build', '', r.calls);
  eq('UI-WEB-138 UI-WEB-148 a refused list starts no renderer: no browser', '', r.fake);
  eq('UI-WEB-138 a refused list prints no timing line', 0, r.stdout.split('\n').filter((l) => PHASE.test(l)).length);
  eq('UI-WEB-138 a refused list leaves only the element list in the output', 'elements.txt', outFiles(unknown));
  const notId = ondemand(jobProject(), 'DS-CARD,button');
  eq('UI-WEB-138 an entry that is not an element ID is exit 2 before the install', '2|', `${notId.status}|${notId.calls}`);
  const unset = ondemand(jobProject(), null);
  eq('UI-WEB-138 an unset UI_WEB_ONDEMAND_ELEMENTS is exit 2 naming the variable, with no install', '2|', `${unset.status}|${unset.calls}`);
  check('UI-WEB-138 the refusal names the variable', unset.stderr.includes('UI_WEB_ONDEMAND_ELEMENTS'), unset.stderr);
  const empty = ondemand(jobProject(), '');
  eq('UI-WEB-138 an empty UI_WEB_ONDEMAND_ELEMENTS is exit 2', 2, empty.status);
  const commas = ondemand(jobProject(), ' , ,');
  eq('UI-WEB-138 a list of blanks only is exit 2, with no install', '2|', `${commas.status}|${commas.calls}`);
}
{
  const root = jobProject();
  fs.rmSync(path.join(root, 'package-lock.json'));
  const r = ondemand(root, 'DS-CARD');
  eq('UI-WEB-137 UI-WEB-140 a refused install (no lockfile) is exit 2: no build, no render, no timing line of a step that did not run', '2||0', `${r.status}|${r.calls}|${r.stdout.split('\n').filter((l) => PHASE.test(l)).length}`);
  const noSb = jobProject();
  fs.rmSync(path.join(noSb, 'node_modules'), { recursive: true });
  const n = ondemand(noSb, 'DS-CARD');
  eq('UI-WEB-137 UI-WEB-140 a tree without storybook is exit 2 inside the install step: no build and no render ran, so neither has a timing line', '2|0|', `${n.status}|${n.stdout.split('\n').filter((l) => /phase (build|render) /.test(l)).length}|${n.calls.split('\n').filter((l) => l === 'built').join()}`);
  const mismatch = ondemand(jobProject(), 'DS-CARD', { UI_WEB_IMAGE: 'registry/agent-core-ui-web:v0.0.1-1' });
  eq('UI-WEB-137 the version preflight runs first: a wrong image tag is exit 2 before anything else', '2|', `${mismatch.status}|${mismatch.calls}`);
}
{
  // The command of the install and of the build are the variables' (UI-WEB-147 sets both), and the job never takes the select path or --release.
  const root = jobProject();
  fs.rmSync(path.join(root, 'package-lock.json'));
  put(root, 'tools/install.sh', '#!/bin/sh\necho fixture-install >> "$STUB_LOG"\n');
  const r = ondemand(root, 'DS-CARD', { UI_WEB_INSTALL: 'sh tools/install.sh' });
  eq('UI-WEB-137 UI-WEB-147 the whole command of UI_WEB_INSTALL replaces the lockfile install, the build command is UI_WEB_STORYBOOK_BUILD', 'fixture-install\nbuilt', r.calls);
  const body = readText(path.join(LAYER, 'tooling', 'ui-web-screenshots-job.sh'));
  const section = body.split('\n  ondemand)')[1].split(';;')[0];
  check('UI-WEB-137 the ondemand mode never runs select, never passes --release and never passes --renderer', !/\bselect\b/.test(section.replace(/^\s*#.*$/gm, '')) && !/--release/.test(section.replace(/^\s*#.*$/gm, '')) && !/--renderer/.test(section.replace(/^\s*#.*$/gm, '')), section);
  check('UI-WEB-137 the ondemand mode fetches nothing from origin', !/git fetch/.test(section));
}
{
  // The compare of the job is exit-code transparent: a red comparison is the exit status of the job, after the render line.
  const root = jobProject();
  fs.rmSync(path.join(root, '.claude', 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));
  const r = ondemand(root, 'DS-CARD');
  check('UI-WEB-137 a compare that cannot be carried out ends the job with its non-zero status, after the render timing line', r.status !== 0 && r.stdout.split('\n').some((l) => /phase render /.test(l)), `${r.status} ${r.stdout}`);
}

finish('the on-demand screenshot job: its fragment shape and hook, its absence from every other pipeline, the exclusion rule of every other job of core and the layers, check-elements, and the body of the job run for named elements only with its refusals and timing lines');
