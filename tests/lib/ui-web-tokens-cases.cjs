// tests/lib/ui-web-tokens-cases.cjs — the cases of tests/ui-web-tokens.test.sh (facts UI-WEB-3, UI-WEB-5,
// UI-WEB-6, UI-WEB-7): the web config and the token build / drift check of stack/ui-web. Node core only.
//
// The build needs the `style-dictionary` package, which a CI test image does not have; each fixture is a
// consumer-shaped tree (`.claude/stack/ui-web`, `.claude/stack/ui`) with the stand-in of
// tests/lib/fake-style-dictionary.mjs in its node_modules, so the script runs as it runs in a consumer.
// The stand-in implements the contract of the real package that the script relies on and throws when the
// configuration breaks it; the real package was run against the same script by hand.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) copyDir(path.join(from, e.name), path.join(to, e.name));
    else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
  }
}

// A consumer-shaped tree. `withSd` installs the stand-in package.
function consumer(files, withSd) {
  const root = tmp('ui-web-tokens');
  copyDir(path.join(repo, 'stack', 'ui-web'), path.join(root, '.claude', 'stack', 'ui-web'));
  copyDir(path.join(repo, 'stack', 'ui'), path.join(root, '.claude', 'stack', 'ui'));
  if (withSd !== false) {
    put(root, 'node_modules/style-dictionary/package.json', '{"name":"style-dictionary","version":"0.0.0","type":"module","exports":"./index.mjs"}');
    fs.copyFileSync(path.join(__dirname, 'fake-style-dictionary.mjs'), path.join(root, 'node_modules', 'style-dictionary', 'index.mjs'));
  }
  for (const [rel, content] of Object.entries(files || {})) put(root, rel, typeof content === 'string' ? content : JSON.stringify(content));
  return root;
}
const TOOL = '.claude/stack/ui-web/tooling/ui-web-tokens.cjs';
function tokens(root, args) { return run(path.join(root, TOOL), ['--root', root].concat(args)); }
function css(root, rel) { return fs.readFileSync(path.join(root, rel || 'design/style/tokens.css'), 'utf8'); }

const SOURCES = {
  'design/tokens/color.json': { color: { $type: 'color', brand: { primary: { $value: '#0055ff' }, hover: { $value: '{color.brand.primary}' } } } },
  'design/tokens/space.json': { space: { $type: 'dimension', 2: { $value: '8px' }, 3: { $value: '12px' } } },
  'design/tokens/nested/font.json': { font: { body: { $type: 'fontFamily', $value: 'Inter', $description: 'the body font' } }, $description: 'ignored property of the root' },
};

// ---- UI-WEB-3: the web config ---------------------------------------------------------------
{
  const dflt = consumer(SOURCES);
  eq('UI-WEB-3 an absent config means the defaults: tokens in design/tokens, css in design/style (exit)', 0, tokens(dflt, ['build']).status);
  check('UI-WEB-3 the default style directory holds tokens.css', fs.existsSync(path.join(dflt, 'design/style/tokens.css')));
  const custom = consumer(Object.assign({ '.claude/ui-web.json': { tokens: 'src/tok', style: 'assets/css', viewport: '640x480' } }, { 'src/tok/a.json': { a: { b: { $value: '1' } } } }));
  eq('UI-WEB-3 the tokens and style keys move the directories (exit)', 0, tokens(custom, ['build']).status);
  check('UI-WEB-3 the tokens and style keys move the directories', fs.existsSync(path.join(custom, 'assets/css/tokens.css')) && !fs.existsSync(path.join(custom, 'design/style/tokens.css')));
  const bad = [
    ['unknown key', { nope: 1 }, 'nope'], ['style number', { style: 1 }, 'style'], ['style outside', { style: '../x' }, 'style'],
    ['tokens absolute', { tokens: '/abs' }, 'tokens'], ['baselines of the old layout', { baselines: 'design/screenshots' }, 'baselines'],
    ['viewport number', { viewport: 800 }, 'viewport'], ['viewport shape', { viewport: '800' }, 'viewport'], ['viewport zero', { viewport: '0x600' }, 'viewport'],
    ['viewport fraction', { viewport: '800.5x600' }, 'viewport'], ['viewport spaces', { viewport: '800 x 600' }, 'viewport'],
  ];
  for (const [label, conf, key] of bad) {
    const r = tokens(consumer({ '.claude/ui-web.json': conf }), ['check']);
    eq(`UI-WEB-3 ${label} exits 2`, 2, r.status);
    check(`UI-WEB-3 ${label} names the key`, r.stderr.includes(`"${key}"`), r.stderr);
    eq(`UI-WEB-3 ${label} prints one line`, 1, r.stderr.trim().split('\n').length);
  }
  // UI-WEB-122: the key of the old layout is an unknown key whose message names the migration section, whatever its value
  // (a valid directory, a backslash path or a number), and the key is refused by every web script that reads the config.
  for (const value of ['design/screenshots', 'a\\b', 5]) {
    const r = tokens(consumer({ '.claude/ui-web.json': { baselines: value } }), ['check']);
    eq(`UI-WEB-122 the key baselines (${JSON.stringify(value)}) exits 2`, 2, r.status);
    check(`UI-WEB-122 the message names the key ${JSON.stringify(value)}`, r.stderr.includes('unknown key "baselines"'), r.stderr);
    check(`UI-WEB-122 the message names the migration section (${JSON.stringify(value)})`, r.stderr.includes('Migrating from the old layout') && r.stderr.includes('stack/ui/README.md'), r.stderr);
    eq(`UI-WEB-122 the message is one line (${JSON.stringify(value)})`, 1, r.stderr.trim().split('\n').length);
  }
  eq('UI-WEB-3 an unreadable config exits 2', 2, tokens(consumer({ '.claude/ui-web.json': '{ nope' }), ['check']).status);
  eq('UI-WEB-3 a config that is not an object exits 2', 2, tokens(consumer({ '.claude/ui-web.json': '[]' }), ['check']).status);
}

// ---- TOOL-IMG-3: Style Dictionary of the layer image (a global directory in NODE_PATH, not in the project tree) is found ---------------
{
  // The stand-in lives in a directory outside the consumer tree, as the global directory of the image does.
  const globalDir = tmp('ui-web-tokens-global');
  put(globalDir, 'style-dictionary/package.json', '{"name":"style-dictionary","version":"0.0.0","type":"module","exports":{".":"./lib/StyleDictionary.js"}}');
  fs.mkdirSync(path.join(globalDir, 'style-dictionary', 'lib'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'fake-style-dictionary.mjs'), path.join(globalDir, 'style-dictionary', 'lib', 'StyleDictionary.js'));
  const root = consumer(SOURCES, false);
  const r = run(path.join(root, TOOL), ['--root', root, 'build'], { env: Object.assign({}, process.env, { NODE_PATH: globalDir }) });
  eq('TOOL-IMG-3 a project tree without Style Dictionary builds with the copy in a NODE_PATH directory (exit)', 0, r.status);
  check('TOOL-IMG-3 the build wrote tokens.css', fs.existsSync(path.join(root, 'design/style/tokens.css')), r.stderr);
  const none = run(path.join(root, TOOL), ['--root', root, 'check'], { env: Object.assign({}, process.env, { NODE_PATH: path.join(globalDir, 'nowhere') }) });
  eq('TOOL-IMG-3 with no copy anywhere the check still fails naming the package (exit)', 1, none.status);
  check('TOOL-IMG-3 with no copy anywhere the message names style-dictionary', none.stderr.includes('style-dictionary cannot be loaded'), none.stderr);
}

// ---- UI-WEB-5, UI-WEB-6: the build -----------------------------------------------------------------
{
  const root = consumer(SOURCES);
  const r = tokens(root, ['build']);
  eq('UI-WEB-6 build exits 0', 0, r.status);
  eq('UI-WEB-6 build reports the file and the token count', 'ui-web-tokens: wrote design/style/tokens.css (5 tokens)', r.stdout.trim());
  const lines = css(root).split('\n');
  check('UI-WEB-6 the file starts with one comment line', /^\/\* .* \*\/$/.test(lines[0]), lines[0]);
  eq('UI-WEB-6 one rule on :root, one custom property per token in token-name order, a reference kept as var()', [
    ':root {',
    '  --color-brand-hover: var(--color-brand-primary);',
    '  --color-brand-primary: #0055ff;',
    '  --font-body: Inter;',
    '  --space-2: 8px;',
    '  --space-3: 12px;',
    '}',
    '',
  ].join('\n'), lines.slice(1).join('\n'));
  const first = css(root);
  tokens(root, ['build']);
  eq('UI-WEB-6 the same sources give the same bytes', first, css(root));
  const shuffled = consumer({
    'design/tokens/z.json': SOURCES['design/tokens/space.json'], 'design/tokens/a.json': SOURCES['design/tokens/nested/font.json'], 'design/tokens/m/color.json': SOURCES['design/tokens/color.json'],
  });
  tokens(shuffled, ['build']);
  eq('UI-WEB-6 the file layout of the sources does not change the bytes', first, css(shuffled));
  const empty = consumer({});
  eq('UI-WEB-6 an absent tokens directory builds an empty set (exit)', 0, tokens(empty, ['build']).status);
  eq('UI-WEB-6 an absent tokens directory builds an empty rule', ':root {\n}\n', css(empty).split('\n').slice(1).join('\n'));
  eq('UI-WEB-6 an unknown command exits 2', 2, tokens(root, ['bake']).status);
  eq('UI-WEB-6 a missing command exits 2', 2, run(path.join(root, TOOL), ['--root', root]).status);
  eq('UI-WEB-6 an unknown option exits 2', 2, tokens(root, ['build', '--fast']).status);
  eq('UI-WEB-6 a missing root exits 2', 2, run(path.join(root, TOOL), ['--root', path.join(root, 'nope'), 'build']).status);
  const noSd = consumer(SOURCES, false);
  const r2 = tokens(noSd, ['build']);
  eq('UI-WEB-6 without Style Dictionary build exits 1', 1, r2.status);
  check('UI-WEB-6 the message points at the version table of the README', r2.stderr.includes('style-dictionary') && r2.stderr.includes('README.md'), r2.stderr);
  const broken = consumer({ 'design/tokens/a.json': { a: { $value: '{no.such}' } } });
  const r3 = tokens(broken, ['build']);
  eq('UI-WEB-6 a failure of the build exits 1', 1, r3.status);
  check('UI-WEB-6 a failure of the build is one prefixed line naming the cause', /^ui-web-tokens: the build failed: .*no\.such/.test(r3.stderr) && r3.stderr.trim().split('\n').length === 1, r3.stderr);
  check('UI-WEB-6 the script needs no network: no module but fs and path and its siblings', !/require\('(?:https?|net|dns|child_process)'\)/.test(fs.readFileSync(path.join(repo, 'stack/ui-web/tooling/ui-web-tokens.cjs'), 'utf8')));
}

// ---- UI-WEB-5: the sources --------------------------------------------------------------------------
{
  const invalid = [
    ['not JSON', { 'design/tokens/a.json': '{ nope' }, 'design/tokens/a.json: not valid JSON'],
    ['top level array', { 'design/tokens/a.json': '[]' }, 'design/tokens/a.json: the top level must be an object'],
    ['top level $value', { 'design/tokens/a.json': { $value: '1' } }, 'design/tokens/a.json: a token needs a name'],
    ['capital segment', { 'design/tokens/a.json': { Color: { x: { $value: '1' } } } }, 'design/tokens/a.json: "Color": a name segment must match [a-z0-9]+'],
    ['dash segment', { 'design/tokens/a.json': { a: { 'b-c': { $value: '1' } } } }, 'design/tokens/a.json: "a.b-c": a name segment must match [a-z0-9]+'],
    ['underscore segment', { 'design/tokens/a.json': { a_b: { $value: '1' } } }, '"a_b": a name segment must match [a-z0-9]+'],
    ['leaf that is not an object', { 'design/tokens/a.json': { a: 'x' } }, '"a" must be a group or a token'],
    ['token with a child', { 'design/tokens/a.json': { a: { $value: '1', b: { $value: '2' } } } }, '"a" is a token ($value) and cannot hold "b"'],
    ['same name in two files', { 'design/tokens/a.json': { a: { b: { $value: '1' } } }, 'design/tokens/b.json': { a: { b: { $value: '2' } } } }, 'design/tokens/b.json: token "a-b" is already defined in design/tokens/a.json'],
  ];
  for (const [label, files, expected] of invalid) {
    const r = tokens(consumer(files), ['build']);
    eq(`UI-WEB-5 ${label}: build exits 1`, 1, r.status);
    check(`UI-WEB-5 ${label}: the line names file and cause`, r.stderr.includes(expected), r.stderr);
    const c = tokens(consumer(files), ['check']);
    eq(`UI-WEB-5 ${label}: check exits 1`, 1, c.status);
  }
  const many = tokens(consumer({ 'design/tokens/a.json': '{', 'design/tokens/b.json': { A: { $value: '1' } } }), ['build']);
  eq('UI-WEB-5 every invalid source is reported, one line each', 2, many.stderr.trim().split('\n').length);
  const nonJson = consumer({ 'design/tokens/readme.md': 'x', 'design/tokens/a.json': { a: { $value: '1' } } });
  eq('UI-WEB-5 only *.json files under the tokens directory are sources', 'ui-web-tokens: wrote design/style/tokens.css (1 tokens)', tokens(nonJson, ['build']).stdout.trim());
  const typeInherited = consumer({ 'design/tokens/a.json': { g: { $type: 'color', $description: 'd', $extensions: { x: 1 }, t: { $value: '#fff' } } } });
  eq('UI-WEB-5 $type, $description and $extensions are properties, not names', 'ui-web-tokens: wrote design/style/tokens.css (1 tokens)', tokens(typeInherited, ['build']).stdout.trim());
}

// ---- UI-WEB-7: the drift check ----------------------------------------------------------------------
{
  const root = consumer(SOURCES);
  const absent = tokens(root, ['check']);
  eq('UI-WEB-7 an absent tokens.css fails (exit)', 1, absent.status);
  eq('UI-WEB-7 an absent tokens.css fails with one line naming the file', 'ui-web-tokens: design/style/tokens.css is absent; run build and commit it', absent.stderr.trim());
  tokens(root, ['build']);
  const ok = tokens(root, ['check']);
  eq('UI-WEB-7 a current file passes (exit)', 0, ok.status);
  eq('UI-WEB-7 a current file prints the OK line', 'ui-web-tokens: OK (5 tokens)', ok.stdout.trim());
  fs.appendFileSync(path.join(root, 'design/style/tokens.css'), '/* by hand */\n');
  const hand = tokens(root, ['check']);
  eq('UI-WEB-7 a hand edit fails (exit)', 1, hand.status);
  eq('UI-WEB-7 a hand edit fails with one line naming the file', 'ui-web-tokens: design/style/tokens.css differs from a fresh build; run build and commit it', hand.stderr.trim());
  tokens(root, ['build']);
  eq('UI-WEB-7 build repairs it', 0, tokens(root, ['check']).status);
  put(root, 'design/tokens/space.json', { space: { $type: 'dimension', 2: { $value: '9px' }, 3: { $value: '12px' } } });
  eq('UI-WEB-7 a changed source makes the committed file stale', 1, tokens(root, ['check']).status);
  tokens(root, ['build']);
  put(root, 'design/tokens/extra.json', { extra: { one: { $value: '1' } } });
  eq('UI-WEB-7 an added source makes the committed file stale', 1, tokens(root, ['check']).status);
  const crlf = consumer(SOURCES);
  tokens(crlf, ['build']);
  fs.writeFileSync(path.join(crlf, 'design/style/tokens.css'), css(crlf).replace(/\n/g, '\r\n'));
  eq('UI-WEB-7 the comparison is by bytes: other line endings fail', 1, tokens(crlf, ['check']).status);
  const noSd = consumer(SOURCES, false);
  eq('UI-WEB-7 check without Style Dictionary exits 1', 1, tokens(noSd, ['check']).status);
}

finish('the web config is strict and defaulted, the token sources are validated one line per problem, build writes one sorted :root rule that keeps references as var() and gives the same bytes every time, and check fails with one line when tokens.css is absent or differs');
