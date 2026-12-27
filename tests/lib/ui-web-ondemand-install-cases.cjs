// tests/lib/ui-web-ondemand-install-cases.cjs — the cases of tests/ui-web-ondemand-install.test.sh (fact UI-WEB-140): in the on-demand
// screenshot job (tooling/ui-web-screenshots-job.sh, mode `ondemand`) the timing lines change no exit code. A dependency install that fails
// ends the job with its own status, prints the timing line of the step and starts no build, whether the install is the lockfile one or
// the whole command of UI_WEB_INSTALL, and even when node_modules/storybook is already there (a partial install, or a command that fails
// late). The body of the job is RUN in a fixture project with stand-ins for the package managers. Node core only; the shell is sh, as in the job.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

require('./case-guard.cjs');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish, readText } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const fx = require('./ui-web-fixture.cjs');

const REPO = fx.repo;
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const WEB_IMAGE = yaml.parse(readText(path.join(REPO, 'stack', 'ui-web', 'ci', 'ui-web-screenshots.yml')))['.ui-web-screenshots-defaults'].variables.UI_WEB_IMAGE;
const INSTALL_STATUS = 3;
const PHASE = /^ui-web-screenshots-ondemand: phase (install|build|render) [0-9]+s$/;

// A package manager stand-in that fails like a project whose install dies late: the Storybook package is already on disk, then the exit.
function stubs(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['npm', 'pnpm', 'yarn']) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\nmkdir -p node_modules/storybook\necho '{}' > node_modules/storybook/package.json\nexit ${INSTALL_STATUS}\n`, { mode: 0o755 });
  }
  return bin;
}

function project(lockfile) {
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  put(root, '.claude/stack/ui-web/tooling/ui-web-renderer.cjs', `module.exports = require(${JSON.stringify(FAKE)});\n`);
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\nmkdir -p storybook-static\n');
  if (lockfile) put(root, lockfile, '{}');
  return root;
}

function ondemand(root, env) {
  const log = path.join(root, 'stub.log');
  const bin = stubs(tmp('ui-web-ondemand-install-stubs'));
  const e = Object.assign({}, process.env, {
    PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, UI_WEB_FAKE_LOG: path.join(root, 'fake.log'),
    UI_WEB_STORYBOOK_BUILD: 'sh tools/build.sh', UI_WEB_IMAGE: WEB_IMAGE, CI_JOB_IMAGE: '', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: '',
    UI_WEB_ONDEMAND_ELEMENTS: 'DS-CARD',
  }, env || {});
  const r = cp.spawnSync('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', 'ondemand'], { cwd: root, encoding: 'utf8', env: e });
  const phases = r.stdout.split('\n').map((l) => (PHASE.exec(l) || [])[1]).filter(Boolean);
  return { status: r.status, phases: phases.join(','), calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim() : '', out: r.stdout + r.stderr };
}

for (const [lockfile, manager] of [['package-lock.json', 'npm ci --no-audit --no-fund'], ['pnpm-lock.yaml', 'pnpm install --frozen-lockfile'], ['yarn.lock', 'yarn install --frozen-lockfile']]) {
  const r = ondemand(project(lockfile));
  eq(`UI-WEB-140 a failed ${lockfile} install ends the job with the status of the install`, INSTALL_STATUS, r.status);
  eq(`UI-WEB-140 ... the timing line of the install step is printed and no other step has one, so no build and no render started (${lockfile})`, 'install', r.phases);
  eq(`UI-WEB-140 ... only the install ran, and the build did not (${lockfile})`, manager, r.calls);
}

{
  const root = project(null);
  put(root, 'tools/install.sh', `#!/bin/sh\necho fixture-install >> "$STUB_LOG"\nmkdir -p node_modules/storybook\necho '{}' > node_modules/storybook/package.json\nexit ${INSTALL_STATUS}\n`);
  const r = ondemand(root, { UI_WEB_INSTALL: 'sh tools/install.sh' });
  eq('UI-WEB-140 a failed UI_WEB_INSTALL command ends the job with its status', INSTALL_STATUS, r.status);
  eq('UI-WEB-140 ... the timing line of the install step is printed and no build or render step started', 'install', r.phases);
  eq('UI-WEB-140 ... only the install command ran', 'fixture-install', r.calls);
  check('UI-WEB-140 the job leaves no Storybook build in the checkout', !fs.existsSync(path.join(root, 'storybook-static')));
}

// A whole install command of several parts stops at the part that failed, as in every other mode: a later part that succeeds hides nothing.
{
  const r = ondemand(project(null), { UI_WEB_INSTALL: 'mkdir -p node_modules/storybook; echo "{}" > node_modules/storybook/package.json; (exit 3); echo later >> "$STUB_LOG"' });
  eq('UI-WEB-140 an install command whose earlier part fails ends the job with that status', INSTALL_STATUS, r.status);
  eq('UI-WEB-140 ... no later part of it, no build and no render ran', 'install|', `${r.phases}|${r.calls}`);
}

// What the install command exports reaches the build: the steps run in the job shell.
{
  const root = project(null);
  const env = {
    UI_WEB_INSTALL: 'export FIXTURE_VALUE=from-install; mkdir -p node_modules/storybook; echo "{}" > node_modules/storybook/package.json',
    UI_WEB_STORYBOOK_BUILD: 'echo "${FIXTURE_VALUE:-lost}" >> "$STUB_LOG"; mkdir -p storybook-static',
  };
  // The first run proposes the baseline; with it committed unchanged the next run is clean. The job removes the build, so it is put back.
  ondemand(root, env);
  fx.copyDir(path.join(root, 'ui-web-screenshots', 'DS-CARD'), path.join(root, 'src/ui/base/controls/card/design/baselines'));
  fx.storybook(root, {});
  fs.rmSync(path.join(root, 'stub.log'), { force: true });
  const r = ondemand(root, env);
  eq('UI-WEB-140 a successful run with an exporting install command ends 0', 0, r.status);
  eq('UI-WEB-140 ... every step has its timing line and the exported value reaches the build', 'install,build,render|from-install', `${r.phases}|${r.calls}`);
}

finish('the on-demand screenshot job ends with the status of a failed dependency install, lockfile or UI_WEB_INSTALL, with the install timing line and no build');
