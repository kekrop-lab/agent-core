// tests/lib/ui-determinism-cases.cjs — the cases of tests/ui-determinism.test.sh (facts UI-WEB-89, UI-WEB-90, UI-WEB-91, UI-WEB-92):
// the single source of the determinism rules, the automation guard of the module and the imports of the preview templates.
// Node core only; the module is run in a vm context with a fake document, no browser.

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { check, eq, finish, tmp } = require('./ui-assert.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const MODULE_SRC = fs.readFileSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-determinism.js'), 'utf8');

// Every text file of the repository that could hold a copy of the rules, found by content and not by a name list.
const RULE_MARK = 'animation:none!important';
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === 'worktrees') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

function runModule(navigator) {
  const appended = [];
  const style = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, textContent: '' };
  const document = { head: { appendChild: (n) => appended.push(n) }, createElement: () => style };
  vm.runInNewContext(MODULE_SRC, { module: { exports: {} }, document, navigator });
  return appended;
}

async function main() {
  // ---- UI-WEB-89: one source ----------------------------------------------------------------------------------------------
  const holders = walk(REPO, [])
    .filter((f) => !f.includes(`${path.sep}tests${path.sep}`) && /\.(?:js|cjs|mjs|ts|sh|json|yml|html|md)$/.test(f))
    .filter((f) => fs.readFileSync(f, 'utf8').includes(RULE_MARK))
    .map((f) => path.relative(REPO, f).split(path.sep).join('/'));
  eq('UI-WEB-89 the rules text exists in one file of the repository outside tests, the module', 'stack/ui/tooling/ui-determinism.js', holders.join(' '));
  const browserSrc = fs.readFileSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'), 'utf8');
  check('UI-WEB-89 ui-browser.cjs holds no literal of the rules and reads the module', !browserSrc.includes('caret-color') && !browserSrc.includes('scroll-behavior') && browserSrc.includes("'ui-determinism.js'"));
  const sandbox = { module: { exports: {} } };
  vm.runInNewContext(MODULE_SRC, sandbox);
  const css = sandbox.module.exports.DETERMINISM_CSS;
  check('UI-WEB-89 the module exports the rules: animation, transition, caret, scroll behaviour', typeof css === 'string' && ['animation:none', 'transition:none', 'caret-color:transparent', 'scroll-behavior:auto'].every((r) => css.includes(r)));
  // settle() adds the style tag first: capture what addStyleTag receives and stop there.
  const browserLib = require(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  let added = null;
  await browserLib.settle({ addStyleTag: async (o) => { added = o.content; throw new Error('stop after the style tag'); } }, {}).catch(() => {});
  check('UI-WEB-89 settle() injects the very rules text of the module', added !== null && added === css, String(added));

  // ---- UI-WEB-90, UI-WEB-91: applied while the module is evaluated, and only under automation -------------------------------
  const under = runModule({ webdriver: true });
  eq('UI-WEB-90 UI-WEB-91 under automation the module appends one style element while it is evaluated', 1, under.length);
  check('UI-WEB-90 the style element carries the rules text', under.length === 1 && under[0].textContent === css);
  eq('UI-WEB-91 webdriver false: nothing is inserted', 0, runModule({ webdriver: false }).length);
  eq('UI-WEB-91 webdriver absent: nothing is inserted', 0, runModule({}).length);
  eq('UI-WEB-91 a truthy non-boolean webdriver is not automation', 0, runModule({ webdriver: 'true' }).length);
  let threw = false;
  try { vm.runInNewContext(MODULE_SRC, { module: { exports: {} } }); } catch (_) { threw = true; }
  eq('UI-WEB-91 without document and navigator the module does nothing and does not throw', false, threw);

  // The ES-module path of a bundler (Vite): `module` is undeclared, the side effect must still run and nothing may throw.
  {
    const appended = [];
    const style = { setAttribute() {}, textContent: '' };
    let esmThrew = null;
    try {
      vm.runInNewContext(MODULE_SRC, { document: { head: { appendChild: (n) => appended.push(n) }, createElement: () => style }, navigator: { webdriver: true } });
    } catch (e) { esmThrew = e; }
    eq('UI-WEB-90 with no `module` binding (ES-module scope) the module does not throw', null, esmThrew);
    eq('UI-WEB-90 UI-WEB-91 with no `module` binding the style element is still appended under automation', 1, appended.length);
  }

  // ui-browser.cjs refuses to load when the module cannot give it the rules: copies of it in a scratch directory outside the repository.
  const browserSrcText = fs.readFileSync(path.join(REPO, 'stack', 'ui', 'tooling', 'ui-browser.cjs'), 'utf8');
  const loadWith = (name, moduleText) => {
    const dir = tmp(`ui-determinism-${name}`);
    fs.writeFileSync(path.join(dir, 'ui-browser.cjs'), browserSrcText);
    if (moduleText !== null) fs.writeFileSync(path.join(dir, 'ui-determinism.js'), moduleText);
    try { require(path.join(dir, 'ui-browser.cjs')); return null; } catch (e) { return e; }
  };
  const isNamed = (e) => e !== null && e.constructor.name === 'BrowserError' && e.message.includes('ui-determinism.js');
  check('UI-WEB-89 a missing ui-determinism.js makes ui-browser.cjs fail with a BrowserError naming the module', isNamed(loadWith('missing', null)));
  check('UI-WEB-89 a module that exports nothing makes ui-browser.cjs fail with a BrowserError naming the module', isNamed(loadWith('nothing', '// exports nothing\n')));
  check('UI-WEB-89 a module that exports an empty rules string makes ui-browser.cjs fail with a BrowserError', isNamed(loadWith('empty', "module.exports = { DETERMINISM_CSS: '' };")));
  check('UI-WEB-89 a module that exports a non-string makes ui-browser.cjs fail with a BrowserError', isNamed(loadWith('number', 'module.exports = { DETERMINISM_CSS: 3 };')));
  check('UI-WEB-89 the same copy next to the real module loads', loadWith('real', MODULE_SRC) === null);

  // ---- UI-WEB-92: the templates -------------------------------------------------------------------------------------------
  const IMPORT = "import '../.claude/stack/ui/tooling/ui-determinism.js';";
  for (const layer of ['ui-web', 'angular', 'ui-react-native']) {
    const rel = `stack/${layer}/templates/storybook-preview.ts`;
    const text = fs.readFileSync(path.join(REPO, ...rel.split('/')), 'utf8').replace(/\r/g, '');
    check(`UI-WEB-92 ${rel} imports the determinism module of stack/ui`, text.split('\n').includes(IMPORT));
  }
}

main().then(() => finish('the determinism rules exist once (ui-determinism.js, read by ui-browser.cjs and settle()), the module applies them while it is evaluated and only when navigator.webdriver is true, and the three Storybook preview templates import it'))
  .catch((e) => { process.stderr.write(`FAIL [UI-WEB-89 determinism cases]: ${e && e.stack || e}\n`); process.exit(1); });
