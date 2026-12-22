// tests/lib/ui-app-root-eslint-lookup-cases.cjs — the cases of tests/ui-app-root-eslint-lookup.test.sh (fact UI-ROOT-8): the boundaries configs of
// Angular and React, imported from the consumer's .claude/, find their plugins in app/node_modules, hand ESLint the objects the project imports and
// name a missing package with how to install it. Stand-in packages, so no ESLint is needed; run where no real plugin lies above the temporary
// directory, and one that does is a failure. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { createRequire } = require('module');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const PLUGINS = ['eslint-plugin-boundaries', '@eslint-community/eslint-plugin-eslint-comments'];
const PLATFORMS = ['angular', 'react'];

// A consumer with the application in app/: the layers and the tooling in .claude/ of the repository root.
function consumer() {
  const top = tmp('ui-app-root-lookup');
  put(top, '.git/HEAD', 'ref: refs/heads/main\n');
  put(top, '.claude/project-layout.json', { appRoot: 'app' });
  fs.mkdirSync(path.join(top, 'app'));
  put(top, '.claude/tooling/project-layout.cjs', fs.readFileSync(path.join(repo, 'tooling', 'project-layout.cjs')));
  for (const layer of ['ui', 'ui-web', ...PLATFORMS]) {
    fs.cpSync(path.join(repo, 'stack', layer, 'tooling'), path.join(top, '.claude', 'stack', layer, 'tooling'), { recursive: true });
  }
  return { top, app: path.join(top, 'app') };
}
const nodeScript = (cwd, script) => cp.spawnSync(process.execPath, [path.relative(cwd, script)], { cwd, encoding: 'utf8', env: Object.assign({}, process.env, { NODE_PATH: '' }) });

// The config of a platform imported from .claude/ by a module of app/, which also imports the two plugins itself, as a project that registers them does.
const probe = (platform) => `import boundaries from 'eslint-plugin-boundaries';
import comments from '@eslint-community/eslint-plugin-eslint-comments';
import layered from '../.claude/stack/${platform}/tooling/eslint.boundaries.mjs';
const [{ plugins }] = layered();
console.log(plugins.boundaries === boundaries && plugins['@eslint-community/eslint-comments'] === comments ? 'same' : 'other');
`;
function stub(fx, at, name, mark) {
  put(fx.top, `${at}node_modules/${name}/package.json`, { name, version: '0.0.0', main: 'index.js' });
  put(fx.top, `${at}node_modules/${name}/index.js`, `module.exports = { rules: {}, mark: '${mark}' };\n`);
}
// Whether a package is found from the vendored tooling without the application root: true where one is installed above the temporary directory.
// There the ordinary lookup rightly wins and a stand-in in app/ proves nothing, so it is a failure of this test, never a skip.
function foundAbove(fx, name) {
  try { createRequire(path.join(fx.top, '.claude', 'stack', 'ui', 'tooling', 'ui-root.cjs')).resolve(name); return true; } catch (e) { return false; }
}

function lookup() {
  // The lookup itself, with packages no directory above can hold: found in app/ only, the ordinary one first, and the refusal.
  const fx = consumer('app');
  stub(fx, 'app/', 'ui-root-only-in-app', 'app');
  stub(fx, 'app/', 'ui-root-in-both', 'app');
  stub(fx, '', 'ui-root-in-both', 'root');
  put(fx.top, 'app/find.cjs', `const path = require('path');
const { projectPackage } = require('../.claude/stack/ui/tooling/ui-root.cjs');
const from = path.resolve(__dirname, '..', '.claude', 'stack', 'angular', 'tooling', 'eslint.boundaries.mjs');
console.log(projectPackage('ui-root-only-in-app', from, 'x') === require('ui-root-only-in-app'));
console.log(projectPackage('ui-root-in-both', from, 'x').mark);
try { projectPackage('ui-root-nowhere', from, 'install it so'); } catch (e) { console.log(e.message.split(' (')[0] + '; ' + e.message.split('); ')[1]); }
`);
  for (const [where, cwd] of [['the repository root', fx.top], ['app/', fx.app]]) {
    const got = nodeScript(cwd, path.join(fx.app, 'find.cjs'));
    eq(`UI-ROOT-8 started in ${where}: a package of app/ only is the object the project gets, the ordinary one wins, a missing one is named with how to install it`,
      'true\nroot\nthe package "ui-root-nowhere" is not installed; install it so\n', got.stdout + got.stderr);
  }
  // The shipped configs with stand-in plugins in app/node_modules.
  for (const platform of PLATFORMS) {
    const bare = consumer('app');
    put(bare.top, 'app/probe.mjs', probe(platform));
    const above = PLUGINS.filter((name) => foundAbove(bare, name));
    eq(`UI-ROOT-8 stack/${platform}: no real plugin lies above the temporary directory, where the stand-ins could not be judged`, '', above.join(' '));
    if (above.length > 0) continue;
    put(bare.top, 'app/load.mjs', `import('../.claude/stack/${platform}/tooling/eslint.boundaries.mjs').then(() => console.log('loaded'), (e) => console.log(e.message));\n`);
    const none = nodeScript(bare.app, path.join(bare.app, 'load.mjs'));
    check(`UI-ROOT-8 stack/${platform}: a missing plugin is an error that names the package and how to install it`,
      none.stdout.includes('the package "eslint-plugin-boundaries" is not installed') && none.stdout.includes(`.claude/stack/${platform}/README.md`) && none.stdout.includes('npm install --save-dev'), none.stdout + none.stderr);
    for (const name of PLUGINS) stub(bare, 'app/', name, 'app');
    for (const [where, cwd] of [['the repository root', bare.top], ['app/', bare.app]]) {
      const got = nodeScript(cwd, path.join(bare.app, 'probe.mjs'));
      eq(`UI-ROOT-8 stack/${platform} started in ${where}: the config loads the plugins of app/node_modules, the objects the project imports`, 'same\n', got.stdout + got.stderr);
    }
  }
}

lookup();
finish('the boundaries configs of Angular and React, imported from .claude/, find their plugins in app/node_modules from either directory and name a missing one');
