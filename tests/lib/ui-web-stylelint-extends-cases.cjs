// tests/lib/ui-web-stylelint-extends-cases.cjs — the cases of tests/ui-web-stylelint-extends.test.sh (fact UI-WEB-13):
// the generated `*.inline.css` copies are not linted when a consumer extends the shipped stylelint config of
// stack/ui-web from its own root config. Node core only.
//
// stylelint resolves a relative `ignoreFiles` glob against the directory of the config file that declares
// it, and a consumer extends the config from the vendored directory, so every `ignoreFiles` entry must be
// anchored at the project root, with the glob metacharacters of that root (a Windows checkout under
// `Program Files (x86)`) taken as literal text. The first half checks that as data and needs no package;
// when the stylelint package is installed on the machine that runs this test, the second half runs the
// same setup through the real thing (CI test images have no npm packages, so there only the first half runs).

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const TOOLING = path.join(repo, 'stack', 'ui-web', 'tooling');
const configModule = require(path.join(TOOLING, 'stylelint.config.cjs'));

const TOKENS = ':root {\n  --color-brand-primary: #0055ff;\n  --space-2: 8px;\n}\n';
const root = tmp('ui-web-stylelint-extends');
put(root, 'design/style/tokens.css', TOKENS);

// UI-WEB-13: every ignoreFiles entry is anchored at the root of the project.
{
  // The part of fast-glob that the entries use: `[x]` is the literal character x, `**/` is zero or more
  // directories, `*` stays in one name, anything else is literal.
  const globToRegExp = (glob) => {
    let out = '';
    for (let i = 0; i < glob.length; i++) {
      const ch = glob[i];
      if (ch === '[' && glob[i + 2] === ']') { out += glob[i + 1].replace(/[.+?^${}()|[\]\\*]/g, '\\$&'); i += 2; }
      else if (glob.startsWith('**/', i)) { out += '(?:.*/)?'; i += 2; }
      else if (ch === '*') out += '[^/]*';
      else out += ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp('^' + out + '$');
  };
  const anchoring = (label, base, style) => {
    const c = configModule.build(base);
    const slashed = base.split(path.sep).join('/');
    for (const entry of c.ignoreFiles) {
      check(`UI-WEB-13 ${label}: the ignoreFiles entry ${entry} is anchored at the project root, not a relative glob`, /^(?:[A-Za-z]:)?\//.test(entry), c.ignoreFiles);
    }
    // A glob metacharacter of the project path is literal text, so the prefix of each entry still names the root.
    eq(`UI-WEB-13 ${label}: the tokens.css entry names exactly <root>/<style>/tokens.css`, true, globToRegExp(c.ignoreFiles[0]).test(`${slashed}/${style}/tokens.css`));
    const copy = globToRegExp(c.ignoreFiles[1]);
    eq(`UI-WEB-13 ${label}: the copy entry covers a copy directly under the style directory`, true, copy.test(`${slashed}/${style}/x.inline.css`));
    eq(`UI-WEB-13 ${label}: the copy entry covers a copy in a nested directory`, true, copy.test(`${slashed}/${style}/sub/deeper/y.inline.css`));
    eq(`UI-WEB-13 ${label}: the copy entry does not cover an ordinary stylesheet`, false, copy.test(`${slashed}/${style}/x.css`));
    eq(`UI-WEB-13 ${label}: the copy entry does not cover a copy outside the style directory`, false, copy.test(`${slashed}/src/x.inline.css`));
  };
  anchoring('default style directory', root, 'design/style');
  const custom = tmp('ui-web-stylelint-anchor');
  put(custom, '.claude/ui-web.json', '{"style": "assets/css"}');
  put(custom, 'assets/css/tokens.css', ':root { --only-here: 1; }');
  anchoring('non-default style directory', custom, 'assets/css');
  // A root such as `C:\Program Files (x86)\proj` holds glob metacharacters; stylelint would read them as syntax.
  anchoring('project root with glob metacharacters', tmp('ui-web-stylelint-par(en)s-{a,b}-[c]-a+b@d!e'), 'design/style');
  const unescaped = configModule.build(tmp('ui-web-stylelint-par(en)s')).ignoreFiles[1];
  check('UI-WEB-13 the parentheses of the project root are not left bare in the copy entry', !/par\(en\)s/.test(unescaped), unescaped);
}

// ---- the real stylelint, when this machine has it ---------------------------------------------------------
let stylelint = null;
try { stylelint = require('stylelint'); } catch (_) { stylelint = null; }
const OK_LINE = 'the shipped stylelint config ignores a generated *.inline.css copy when a consumer extends it, under any project root';
if (stylelint !== null) {
  // The consumer setup: the root config only extends a config that lives in ANOTHER directory than the
  // linted files, the way a vendored .claude/stack/ui-web/tooling/ one does.
  const consumer = (base) => {
    put(base, 'design/style/tokens.css', TOKENS);
    const vendoredDir = tmp('ui-web-stylelint-vendored');
    put(vendoredDir, 'stylelint.config.cjs', `module.exports = require(${JSON.stringify(path.join(TOOLING, 'stylelint.config.cjs'))}).build(${JSON.stringify(base)});\n`);
    put(base, 'stylelint.config.cjs', `module.exports = { extends: [${JSON.stringify(path.join(vendoredDir, 'stylelint.config.cjs'))}] };\n`);
    return async (file) => {
      put(base, file, '.a { color: #fff; }\n');
      const r = await stylelint.lint({ files: [path.join(base, file)], configFile: path.join(base, 'stylelint.config.cjs') });
      return r.results[0].ignored === true;
    };
  };
  (async () => {
    const plain = consumer(tmp('ui-web-stylelint-real'));
    eq('UI-WEB-13 stylelint does not judge a generated *.inline.css copy when the config is extended from another directory', true, await plain('design/style/a.inline.css'));
    eq('UI-WEB-13 stylelint does not judge a *.inline.css copy in a nested directory', true, await plain('design/style/nested/b.inline.css'));
    eq('UI-WEB-13 stylelint still judges an ordinary stylesheet in the style directory', false, await plain('design/style/c.css'));
    // The same consumer setup under a root that holds glob metacharacters (a Windows `Program Files (x86)`).
    const paren = consumer(tmp('ui-web-stylelint-par(en)s-a(b){d}'));
    eq('UI-WEB-13 stylelint does not judge a *.inline.css copy under a root with parentheses and braces', true, await paren('design/style/a.inline.css'));
    eq('UI-WEB-13 stylelint does not judge a nested *.inline.css copy under a root with parentheses and braces', true, await paren('design/style/nested/b.inline.css'));
    eq('UI-WEB-13 stylelint still judges an ordinary stylesheet under a root with parentheses and braces', false, await paren('design/style/c.css'));
    eq('UI-WEB-13 stylelint does not judge tokens.css under a root with parentheses and braces', true, await paren('design/style/tokens.css'));
    finish(`${OK_LINE} (also run through the real stylelint)`);
  })();
} else {
  finish(`${OK_LINE} (stylelint itself is not installed here, so its own run is skipped)`);
}
