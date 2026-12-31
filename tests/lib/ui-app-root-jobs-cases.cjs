// tests/lib/ui-app-root-jobs-cases.cjs — the cases of tests/ui-app-root-jobs.test.sh (facts UI-WEB-42, UI-RN-48, UI-ROOT-30 to
// UI-ROOT-34, UI-ROOT-37): the job scripts of the screenshot jobs of the web and React Native layers are RUN in a scratch project with stand-ins
// for npm, pnpm and yarn that log their argv into the directory they run in, with the application in `app/` and in the repository root:
// where the lockfile is looked for, where the install and the Storybook build run, where the build ends, the refusals and their wording,
// the whole-command overrides, a start in the application root and the project that has no layout file or no reader at all (an older
// partial vendoring). Node core only; the shell is sh, as in the job.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const REPO = path.join(__dirname, '..', '..');
const LOCKS = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'];
const TOOL_OF = { 'package-lock.json': 'npm ci --no-audit --no-fund', 'pnpm-lock.yaml': 'pnpm install --frozen-lockfile', 'yarn.lock': 'yarn install --frozen-lockfile' };
const LAYERS = {
  web: { dir: 'ui-web', script: 'ui-web-screenshots-job.sh', label: 'ui-web-screenshots', install: 'UI_WEB_INSTALL', build: 'UI_WEB_STORYBOOK_BUILD' },
  rn: { dir: 'ui-react-native', script: 'ui-rn-screenshots-job.sh', label: 'ui-rn-screenshots', install: 'UI_RN_INSTALL', build: 'UI_RN_STORYBOOK_BUILD' },
};

// The stand-ins live outside the scratch project; each logs "<tool> <argv>" into the stub.log of the directory it runs in.
const bin = tmp('ui-app-root-bin');
for (const name of ['npm', 'pnpm', 'yarn']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> stub.log\n`, { mode: 0o755 });
// A Storybook build that writes storybook-static/index.json into the directory it runs in and logs a line there.
const BUILD_CMD = 'mkdir -p storybook-static && echo built > storybook-static/index.json && echo build >> stub.log';

// opts: appRoot (a folder, or undefined for no layout file), layoutText (the text of the layout file as written), reader (default true: the
// module of the shared reader is vendored), angular (the layer stack/angular is vendored)
function project(layer, opts) {
  const o = opts || {};
  const root = tmp('ui-app-root-job');
  const L = LAYERS[layer];
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, '.claude', 'stack', 'ui', 'tooling'), { recursive: true });
  for (const f of ['ui-app-root.sh', 'ui-run-ended.sh', 'ui-playwright-preflight.sh']) fs.copyFileSync(path.join(REPO, 'stack', 'ui', 'tooling', f), path.join(root, '.claude', 'stack', 'ui', 'tooling', f));
  put(root, `.claude/stack/${L.dir}/tooling/${L.script}`, fs.readFileSync(path.join(REPO, 'stack', L.dir, 'tooling', L.script)));
  if (o.reader !== false) put(root, '.claude/tooling/project-layout.cjs', fs.readFileSync(path.join(REPO, 'tooling', 'project-layout.cjs')));
  if (o.appRoot) fs.mkdirSync(path.join(root, ...o.appRoot.split('/')), { recursive: true });
  if (o.layoutText !== undefined) put(root, '.claude/project-layout.json', o.layoutText);
  else if (o.appRoot) put(root, '.claude/project-layout.json', { appRoot: o.appRoot });
  if (o.angular) {
    for (const f of ['layer.json', 'tooling/angular-storybook-build.sh']) put(root, `.claude/stack/angular/${f}`, fs.readFileSync(path.join(REPO, 'stack', 'angular', ...f.split('/'))));
  }
  // The reader of the layer manifests (UI-WEB-577), which the web job runs when it builds with no consumer command.
  if (layer === 'web') {
    for (const f of ['ui-composition.cjs', 'ui-entities.cjs', 'ui-linkage.cjs', 'ui-root.cjs']) put(root, `.claude/stack/ui/tooling/${f}`, fs.readFileSync(path.join(REPO, 'stack', 'ui', 'tooling', f)));
  }
  return root;
}

function job(layer, root, mode, env, opts) {
  const L = LAYERS[layer];
  const o = opts || {};
  const cwd = o.from ? path.join(root, ...o.from.split('/')) : root;
  const script = path.relative(cwd, path.join(root, '.claude', 'stack', L.dir, 'tooling', L.script)).split(path.sep).join('/');
  const r = cp.spawnSync('sh', [script, mode], {
    cwd, encoding: 'utf8',
    env: Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}` }, env || {}),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const logOf = (dir) => {
  const f = path.join(dir, 'stub.log');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '';
};
const exists = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')));

for (const layer of ['web', 'rn']) {
  const L = LAYERS[layer];
  const fact = layer === 'web' ? 'UI-WEB-42' : 'UI-RN-48';

  // ---- UI-ROOT-30: each lockfile in app/ picks its tool, which runs with app/ as its working directory ----------------------------
  for (const lock of LOCKS) {
    const root = project(layer, { appRoot: 'app' });
    put(root, `app/${lock}`, '');
    const r = job(layer, root, 'install');
    eq(`UI-ROOT-30 ${fact} ${layer}: ${lock} in app/ runs its frozen install (exit)`, 0, r.status);
    eq(`UI-ROOT-30 ${fact} ${layer}: ${lock} in app/ runs ${TOOL_OF[lock]} in app/`, TOOL_OF[lock], logOf(path.join(root, 'app')));
    eq(`UI-ROOT-30 ${layer}: ${lock} in app/: nothing runs in the repository root`, '', logOf(root));
  }
  // A lockfile of the repository root is not looked for and does not count.
  {
    const root = project(layer, { appRoot: 'app' });
    put(root, 'package-lock.json', '');
    const r = job(layer, root, 'install');
    eq(`UI-ROOT-30 ${layer}: a lockfile only in the repository root is the none case (exit 2)`, 2, r.status);
    eq(`UI-ROOT-31 ${layer}: the none message says the application root and keeps the rest`, `${L.label}: no lockfile in the application root (app) (looked for package-lock.json, pnpm-lock.yaml, yarn.lock); commit one, or set ${L.install} to the whole install command\n`, r.stderr);
    eq(`UI-ROOT-30 ${layer}: nothing was installed`, '', logOf(root) + logOf(path.join(root, 'app')));
  }
  {
    const root = project(layer, { appRoot: 'app' });
    put(root, 'app/package-lock.json', '');
    put(root, 'app/pnpm-lock.yaml', '');
    put(root, 'yarn.lock', '');
    const r = job(layer, root, 'install');
    eq(`UI-ROOT-30 ${layer}: two lockfiles in app/ are exit 2 (the one in the repository root does not count)`, 2, r.status);
    eq(`UI-ROOT-31 ${layer}: the doubled message says the application root and names the two files`, `${L.label}: more than one lockfile in the application root (app) (package-lock.json pnpm-lock.yaml); keep one, or set ${L.install} to the whole install command\n`, r.stderr);
    eq(`UI-ROOT-30 ${layer}: nothing was installed after the refusal`, '', logOf(path.join(root, 'app')));
  }
  // ---- UI-ROOT-32: the whole-command override runs in the application root, with no lockfile looked for -----------------------------
  {
    const root = project(layer, { appRoot: 'app' });
    const r = job(layer, root, 'install', { [L.install]: 'echo custom >> stub.log' });
    eq(`UI-ROOT-32 UI-WEB-43 ${layer}: ${L.install} runs in app/ and needs no lockfile`, JSON.stringify([0, 'custom', '']), JSON.stringify([r.status, logOf(path.join(root, 'app')), logOf(root)]));
  }
  // ---- UI-ROOT-30: a start in the application root finds the same root ---------------------------------------------------------------
  {
    const root = project(layer, { appRoot: 'app' });
    put(root, 'app/pnpm-lock.yaml', '');
    const r = job(layer, root, 'install', {}, { from: 'app' });
    eq(`UI-ROOT-30 TOOL-ROOT-9 ${layer}: started in app/, the install still runs in app/ from the one lockfile`, JSON.stringify([0, 'pnpm install --frozen-lockfile', '']), JSON.stringify([r.status, logOf(path.join(root, 'app')), logOf(root)]));
    const nested = project(layer, { appRoot: 'apps/web' });
    put(nested, 'apps/web/yarn.lock', '');
    const n = job(layer, nested, 'install');
    eq(`UI-ROOT-30 ${layer}: a nested application root (apps/web) is the working directory of the install`, JSON.stringify([0, 'yarn install --frozen-lockfile']), JSON.stringify([n.status, logOf(path.join(nested, 'apps', 'web'))]));
    check(`UI-ROOT-31 ${layer}: the nested root is named in the message`, job(layer, project(layer, { appRoot: 'apps/web' }), 'install').stderr.includes('in the application root (apps/web)'));
  }
  // ---- UI-ROOT-37: no layout file, or the value `.`, or an object without the key: every command in the repository root -------------
  for (const [what, opts] of [
    ['no layout file', {}],
    ['"appRoot": "."', { layoutText: '{ "appRoot": "." }\n' }],
    ['an empty object', { layoutText: '{}\n' }],
    ['no reader module (an older partial vendoring)', { reader: false }],
    ['no reader module and a layout file that names app', { reader: false, appRoot: 'app' }],
  ]) {
    const root = project(layer, opts);
    put(root, 'yarn.lock', '');
    const r = job(layer, root, 'install');
    eq(`UI-ROOT-37 ${fact} ${layer}: ${what}: the install runs in the repository root`, JSON.stringify([0, 'yarn install --frozen-lockfile']), JSON.stringify([r.status, logOf(root)]));
    eq(`UI-ROOT-37 ${layer}: ${what}: no output line is added`, '', r.stdout + r.stderr);
    const none = project(layer, opts);
    const e = job(layer, none, 'install');
    eq(`UI-ROOT-37 ${layer}: ${what}: the none message names the repository root, as before`, `${L.label}: no lockfile in the repository root (looked for package-lock.json, pnpm-lock.yaml, yarn.lock); commit one, or set ${L.install} to the whole install command\n`, e.stderr);
    eq(`UI-ROOT-37 ${layer}: ${what}: the none case is exit 2`, 2, e.status);
    const both = project(layer, opts);
    put(both, 'package-lock.json', '');
    put(both, 'yarn.lock', '');
    eq(`UI-ROOT-37 ${layer}: ${what}: the doubled message names the repository root, as before`, `${L.label}: more than one lockfile in the repository root (package-lock.json yarn.lock); keep one, or set ${L.install} to the whole install command\n`, job(layer, both, 'install').stderr);
    const over = project(layer, opts);
    eq(`UI-ROOT-37 ${layer}: ${what}: the override runs in the repository root`, JSON.stringify([0, 'custom']), JSON.stringify([job(layer, over, 'install', { [L.install]: 'echo custom >> stub.log' }).status, logOf(over)]));
  }
  // ---- a bad layout file is refused, never read as the root ---------------------------------------------------------------------------
  {
    const root = project(layer, { layoutText: '{ "appRoot": 7 }\n' });
    put(root, 'package-lock.json', '');
    const r = job(layer, root, 'install');
    eq(`UI-ROOT-30 TOOL-ROOT-3 ${layer}: a bad layout file stops the job with exit 2 and runs nothing`, JSON.stringify([2, '']), JSON.stringify([r.status, logOf(root)]));
    check(`UI-ROOT-30 TOOL-ROOT-3 ${layer}: the message names the layout file`, r.stderr.includes('.claude/project-layout.json'), r.stderr);
    const missing = project(layer, { layoutText: '{ "appRoot": "app" }\n' });
    const m = job(layer, missing, 'install');
    check(`UI-ROOT-30 TOOL-ROOT-6 ${layer}: an application root that does not exist is exit 2 and names the directory`, m.status === 2 && /app/.test(m.stderr), `${m.status} ${m.stderr}`);
  }
}

// ---- UI-ROOT-33, UI-ROOT-34: the web Storybook build and the reuse check -----------------------------------------------------------
{
  const web = LAYERS.web;
  // app: the build runs in app/, ends in storybook-static of the repository root, and nothing stays in app/; an older directory is replaced.
  {
    const root = project('web', { appRoot: 'app' });
    put(root, 'app/node_modules/storybook/package.json', '{}');
    put(root, 'storybook-static/old.txt', 'left by an earlier run');
    const r = job('web', root, 'build', { [web.build]: BUILD_CMD });
    eq('UI-ROOT-33 UI-ROOT-34 UI-WEB-44: the build mode ends 0', 0, r.status);
    eq('UI-ROOT-33: the build command ran in app/', 'build', logOf(path.join(root, 'app')));
    eq('UI-ROOT-33: nothing ran in the repository root', '', logOf(root));
    check('UI-ROOT-34: the build is in storybook-static of the repository root', exists(root, 'storybook-static/index.json'));
    check('UI-ROOT-34: no copy stays in the application root', !exists(root, 'app/storybook-static'));
    check('UI-ROOT-34: a directory left by an earlier run is replaced, not merged', !exists(root, 'storybook-static/old.txt'));
    // The reuse check finds it where the board looks for it.
    eq('UI-ROOT-34 UI-BRD-50: the reuse check finds storybook-static/index.json of the repository root', 0, job('web', root, 'reuse').status);
  }
  // app: the consumer's Storybook is looked for in the node_modules of the application root.
  {
    const root = project('web', { appRoot: 'app' });
    put(root, 'node_modules/storybook/package.json', '{}');
    const r = job('web', root, 'build', { [web.build]: BUILD_CMD });
    eq('UI-ROOT-33 UI-WEB-44: a Storybook only in the node_modules of the repository root is the missing case (exit 2)', 2, r.status);
    check('UI-WEB-44: the message names the package storybook', /the package storybook is missing/.test(r.stderr), r.stderr);
    eq('UI-WEB-44: no build ran', '', logOf(path.join(root, 'app')) + logOf(root));
  }
  // The reuse message for a missing build is the existing one, for app too.
  {
    const root = project('web', { appRoot: 'app' });
    const r = job('web', root, 'reuse');
    eq('UI-ROOT-34 UI-BRD-50: a missing build is exit 2 with the existing message', 2, r.status);
    check('UI-ROOT-34: the message names storybook-static/index.json', r.stderr.includes('no storybook-static/index.json among the artifacts of that job'), r.stderr);
  }
  // The repository root: the build runs there, nothing moves.
  for (const [what, opts] of [['no layout file', {}], ['"appRoot": "."', { layoutText: '{ "appRoot": "." }\n' }]]) {
    const root = project('web', opts);
    put(root, 'node_modules/storybook/package.json', '{}');
    const r = job('web', root, 'build', { [web.build]: BUILD_CMD });
    eq(`UI-ROOT-37 UI-ROOT-34: ${what}: the build ran in the repository root and stays there`, JSON.stringify([0, 'build', true]), JSON.stringify([r.status, logOf(root), exists(root, 'storybook-static/index.json')]));
  }
  // Angular: the script of the instruction layer, by the path of the repository root, reads angular.json of the application root.
  {
    const ANGULAR = JSON.stringify({ projects: { shop: { architect: { 'build-storybook': { options: {} } } } } });
    const stubNpx = tmp('ui-app-root-npx');
    fs.writeFileSync(path.join(stubNpx, 'npx'), '#!/bin/sh\necho "npx $*" >> stub.log\nmkdir -p storybook-static && echo built > storybook-static/index.json\n', { mode: 0o755 });
    const env = { PATH: `${stubNpx}${path.delimiter}${bin}${path.delimiter}${process.env.PATH}`, [web.build]: '' };
    const root = project('web', { appRoot: 'app', angular: true });
    put(root, 'app/angular.json', ANGULAR);
    put(root, 'app/node_modules/storybook/package.json', '{}');
    const r = job('web', root, 'build', env);
    eq('UI-ROOT-33 UI-WEB-577 UI-ANG-37: the Angular command runs in the application root, finds angular.json there and runs ng', JSON.stringify([0, 'npx ng run shop:build-storybook']), JSON.stringify([r.status, logOf(path.join(root, 'app'))]));
    check('UI-ROOT-34: the Angular build ends in storybook-static of the repository root', exists(root, 'storybook-static/index.json') && !exists(root, 'app/storybook-static'));
    const rootProject = project('web', { angular: true });
    put(rootProject, 'angular.json', ANGULAR);
    put(rootProject, 'node_modules/storybook/package.json', '{}');
    const rr = job('web', rootProject, 'build', env);
    eq('UI-ROOT-37 UI-ANG-37: for the repository root the Angular command runs there', JSON.stringify([0, 'npx ng run shop:build-storybook']), JSON.stringify([rr.status, logOf(rootProject)]));
  }
}

// ---- UI-RN-50: the React Native require check reads the node_modules of the application root -------------------------------------------
{
  const root = project('rn', { appRoot: 'app' });
  put(root, 'app/node_modules/storybook/package.json', '{}');
  put(root, 'app/node_modules/react-native-web/package.json', '{}');
  eq('UI-ROOT-33 UI-RN-50: both packages in the node_modules of the application root pass', 0, job('rn', root, 'require').status);
  const rootOnly = project('rn', { appRoot: 'app' });
  put(rootOnly, 'node_modules/storybook/package.json', '{}');
  put(rootOnly, 'node_modules/react-native-web/package.json', '{}');
  const r = job('rn', rootOnly, 'require');
  eq('UI-ROOT-33 UI-RN-50: packages only in the repository root are the missing case (exit 2)', 2, r.status);
  check('UI-RN-50: the message names the package storybook', /the package storybook is missing/.test(r.stderr), r.stderr);
  const plain = project('rn', {});
  put(plain, 'node_modules/storybook/package.json', '{}');
  put(plain, 'node_modules/react-native-web/package.json', '{}');
  eq('UI-ROOT-37 UI-RN-50: with no layout file the packages of the repository root pass, as before', 0, job('rn', plain, 'require').status);
}

// ---- UI-ROOT-32, UI-ROOT-33: the accessibility job runs the routes command and the application start in the application root --------------
// The checkers are stand-ins that log their argument (they are #1381's, not this Task's); what is under test is the working directory of the
// whole-command variables and of the install and the build the job body delegates to the screenshot job body.
{
  // A port the OS has just handed out and released (a separate process, so this file stays synchronous).
  const free = () => Number(cp.spawnSync(process.execPath, ['-e', "const s = require('net').createServer(); s.listen(0, '127.0.0.1', () => { process.stdout.write(String(s.address().port)); s.close(); });"], { encoding: 'utf8' }).stdout);
  const A11Y_SCRIPT = 'ui-web-a11y-job.sh';
  const pw = /^PLAYWRIGHT_VERSION=(.+)$/m.exec(fs.readFileSync(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'), 'utf8'))[1];
  const run = (appRoot) => {
    const root = project('web', appRoot ? { appRoot } : {});
    const base = appRoot ? `${appRoot}/` : '';
    const T = '.claude/stack/ui-web/tooling';
    put(root, `${T}/${A11Y_SCRIPT}`, fs.readFileSync(path.join(REPO, 'stack', 'ui-web', 'tooling', A11Y_SCRIPT)));
    put(root, `${T}/ui-web-screenshots.cjs`, 'process.stdout.write("EL-1\\n");\n');
    put(root, `${T}/ui-web-config.cjs`, "class ConfigError extends Error {}\nmodule.exports = { ConfigError, loadConfig: () => ({ screens: ['/'] }) };\n");
    // the one listed screen is scanned: the job asks this tool which of them are
    put(root, `${T}/ui-web-a11y-screens.cjs`, "require('fs').writeFileSync(process.argv[process.argv.indexOf('--out') + 1], 'home\\n');\n");
    put(root, `${T}/ui-web-a11y.cjs`, "require('fs').appendFileSync('a11y.log', process.argv[2] + '\\n');\n");
    // The kept results (UI-WA-104) are a tool of their own; the release mode asks it only to check the variable.
    put(root, `${T}/ui-web-a11y-cache.cjs`, "");
    put(root, `${base}package-lock.json`, '');
    put(root, `${base}node_modules/storybook/package.json`, '{}');
    put(root, `${base}app-server.cjs`, "require('fs').writeFileSync('started.txt', '1');\nrequire('http').createServer((q, s) => s.end('ok')).listen(Number(process.argv[2]), '127.0.0.1');\n");
    const port = free();
    const r = cp.spawnSync('sh', [`${T}/${A11Y_SCRIPT}`, 'full'], {
      cwd: root, encoding: 'utf8',
      env: Object.assign({}, process.env, {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`, CI_JOB_IMAGE: '', UI_WEB_IMAGE: `$CI_REGISTRY_IMAGE/agent-core-ui-web:v${pw}-1`,
        UI_WEB_STORYBOOK_BUILD: BUILD_CMD, UI_WEB_ROUTES: 'echo /; echo ran >> routes-ran.txt', UI_WEB_APP_START: `node app-server.cjs ${port}`,
        UI_WEB_APP_URL: `http://127.0.0.1:${port}/`, UI_WEB_APP_TIMEOUT: '20',
      }),
    });
    return { root, base, r };
  };
  for (const appRoot of ['app', '']) {
    const { root, base, r } = run(appRoot);
    const where = appRoot ? 'app/' : 'the repository root';
    eq(`UI-ROOT-32 UI-ROOT-37 the accessibility job body ends 0 (${where})`, 0, r.status);
    check(`UI-ROOT-32 the routes command ran in ${where}`, exists(root, `${base}routes-ran.txt`) && (!appRoot || !exists(root, 'routes-ran.txt')), r.stderr);
    check(`UI-ROOT-32 the application start ran in ${where}`, exists(root, `${base}started.txt`) && (!appRoot || !exists(root, 'started.txt')), r.stderr);
    eq(`UI-ROOT-30 UI-ROOT-33 the install and the Storybook build ran in ${where}, from the one lockfile there`, 'npm ci --no-audit --no-fund\nbuild', logOf(path.join(root, ...(appRoot ? [appRoot] : []))));
    check(`UI-ROOT-34 the build is in storybook-static of the repository root and none stays in ${where}`, exists(root, 'storybook-static/index.json') && (!appRoot || !exists(root, 'app/storybook-static')));
    eq(`UI-ROOT-35 the checkers ran from the repository root and got the routes, the self-test and the scan (${where})`, 'check-routes\nself-test\nscan', (fs.existsSync(path.join(root, 'a11y.log')) ? fs.readFileSync(path.join(root, 'a11y.log'), 'utf8').trim() : `(no a11y.log) ${r.stderr}`));
  }
}

// ---- the on-demand mode with a failing build: the status of the build ends the job, in the root layout and in app/ (rework round 1) -------------
// `phase` runs its command through `||`, which switches `set -e` off in the body of a function: a build step that went on to the publish step
// would turn a failed Storybook build into a success. The exit status is the build's own, the `phase build` line is printed, and no render step runs.
{
  const web = LAYERS.web;
  const pw = /^PLAYWRIGHT_VERSION=(.+)$/m.exec(fs.readFileSync(path.join(REPO, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots-job.sh'), 'utf8'))[1];
  for (const appRoot of ['', 'app']) {
    const root = project('web', appRoot ? { appRoot } : {});
    const base = appRoot ? `${appRoot}/` : '';
    put(root, '.claude/stack/ui-web/tooling/ui-web-screenshots.cjs', "if (process.argv[2] === 'compare') require('fs').appendFileSync('render.log', 'render\\n');\n");
    put(root, `${base}package-lock.json`, '');
    put(root, `${base}node_modules/storybook/package.json`, '{}');
    const where = appRoot ? 'app/' : 'the repository root';
    const r = job('web', root, 'ondemand', {
      CI_JOB_IMAGE: '', UI_WEB_IMAGE: `$CI_REGISTRY_IMAGE/agent-core-ui-web:v${pw}-1`, UI_WEB_ONDEMAND_ELEMENTS: 'EL-1', [web.build]: 'echo build >> stub.log; sh -c "exit 3"',
    });
    eq(`UI-ROOT-34 UI-WEB-137 a failing build in the on-demand mode ends the job with the status of the build (${where})`, 3, r.status);
    check(`UI-WEB-140 the phase build line is printed (${where})`, /ui-web-screenshots-ondemand: phase build \d+s/.test(r.stdout), r.stdout + r.stderr);
    check(`UI-WEB-137 no render step runs after a failed build (${where})`, !exists(root, 'render.log'));
    eq(`UI-ROOT-33 the failing build ran once, in ${where}`, 'npm ci --no-audit --no-fund\nbuild', logOf(path.join(root, ...(appRoot ? [appRoot] : []))));
  }
}

// ---- the variables of a project's own environment survive the helper in the root layout (rework round 1) -----------------------------------
// The whole-command overrides are evaluated in the shell of the job script: a CI variable with a generic name must reach them as it was.
{
  for (const layer of ['web', 'rn']) {
    const L = LAYERS[layer];
    const names = ['APP_ROOT', 'APP_PREFIX', 'APP_WHERE', 'APP_REPO_ROOT'];
    const probe = names.map((n) => `echo "${n}=\${${n}-unset}" >> stub.log`).join('; ');
    const set = Object.fromEntries(names.map((n) => [n, `mine-${n}`]));
    const root = project(layer, {});
    const r = job(layer, root, 'install', Object.assign({ [L.install]: probe }, set));
    eq(`UI-ROOT-37 ${layer}: with the variables set in the environment a whole-command override in the root layout sees the original values`, JSON.stringify([0, names.map((n) => `${n}=mine-${n}`).join('\n')]), JSON.stringify([r.status, logOf(root)]));
    const bare = project(layer, {});
    const b = job(layer, bare, 'install', { [L.install]: probe });
    eq(`UI-ROOT-37 ${layer}: with none of them set the override sees them unset`, names.map((n) => `${n}=unset`).join('\n'), logOf(bare));
    eq(`UI-ROOT-37 ${layer}: (exit)`, 0, b.status);
    const app = project(layer, { appRoot: 'app' });
    const a = job(layer, app, 'install', Object.assign({ [L.install]: probe }, set));
    eq(`UI-ROOT-30 ${layer}: for an application root too the variables of the environment are left as they were`, JSON.stringify([0, names.map((n) => `${n}=mine-${n}`).join('\n')]), JSON.stringify([a.status, logOf(path.join(app, 'app'))]));
  }
}

finish('the screenshot job scripts of the web and React Native layers look for the lockfile, install, check the consumer packages and build in the application root (app, a nested apps/web, started from app/ too), move the Storybook build to the repository root and replace an older one, refuse a missing or doubled lockfile naming the application root, run the whole-command overrides there, and change nothing for no layout file, the value ".", an empty object or a project without the reader module');
