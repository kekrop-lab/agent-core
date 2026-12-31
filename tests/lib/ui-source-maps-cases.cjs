// tests/lib/ui-source-maps-cases.cjs — the cases of tests/ui-source-maps.test.sh: the key `storybookSourceMaps` of the two layer
// configs (facts UI-WEB-3, UI-RN-3, UI-WEB-291): the readers of the files (UI-WEB-697, UI-RN-79), the strip of a finished build
// (UI-WEB-697, UI-WEB-698) and the selection, which does not see a change of the key alone (UI-WEB-699, UI-WA-94, UI-WEB-39,
// UI-WEB-286, UI-RN-21). The job bodies are run in ui-web-ci-cases.cjs and ui-board-ci-cases.cjs, the keys in
// ui-web-shot-key-cases.cjs and ui-web-a11y-store-cases.cjs. Node core and git only.

'use strict';

require('./case-guard.cjs');
const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const UI = path.join(fx.repo, 'stack', 'ui', 'tooling');
const WEB = path.join(fx.repo, 'stack', 'ui-web', 'tooling');
const RN = path.join(fx.repo, 'stack', 'ui-react-native', 'tooling');
const SCRIPT = path.join(UI, 'ui-source-maps.cjs');
const maps = require(SCRIPT);
const web = require(path.join(WEB, 'ui-web-config.cjs'));
const rn = require(path.join(RN, 'ui-rn-config.cjs'));

const WEB_REL = '.claude/ui-web.json';
const RN_REL = '.claude/ui-react-native.json';
const MAP = JSON.stringify({ version: 3, sources: ['a.ts'], mappings: 'AAAA' });
const SECTIONS = `)]}'\n${JSON.stringify({ version: 3, sections: [] })}`;
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const has = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')));

// ---- the readers (UI-WEB-291, UI-RN-3) --------------------------------------------------------------------------------------
for (const [fact, mod, rel] of [['UI-WEB-697', web, WEB_REL], ['UI-RN-79', rn, RN_REL]]) {
  const load = (conf) => {
    const root = tmp('ui-source-maps-config');
    put(root, rel, conf);
    try { return { cfg: JSON.stringify(mod.loadConfig(root)) }; } catch (e) { return { error: e }; }
  };
  const empty = load({}).cfg;
  for (const value of [true, false]) eq(`${fact} ${rel}: storybookSourceMaps ${value} is accepted and changes no setting`, empty, load({ storybookSourceMaps: value }).cfg);
  for (const value of ['false', 0, null, []]) {
    const { error } = load({ storybookSourceMaps: value });
    check(`${fact} ${rel}: storybookSourceMaps ${JSON.stringify(value)} is a config error that names the key`, error instanceof mod.ConfigError && error.message.includes('key "storybookSourceMaps"'), error && error.message);
  }
  const root = tmp('ui-source-maps-board');
  put(root, rel, { storybookSourceMaps: 'no' });
  // As a consumer has it, with the shared layer alone: this repository holds several platform layers, which the board refuses first.
  fx.copyDir(path.join(fx.repo, 'stack', 'ui'), path.join(root, '.claude', 'stack', 'ui'));
  const r = run(path.join(root, '.claude', 'stack', 'ui', 'tooling', 'ui-board.cjs'), ['build', '--root', root]);
  eq(`${fact} the board refuses a non-boolean value of ${rel} (exit, key named)`, '2 true', `${r.status} ${r.stderr.includes('key "storybookSourceMaps"')}`);
}

// ---- the reference comment (UI-WEB-698) -------------------------------------------------------------------------------------
const found = (text, css) => { const c = maps.referenceComment(text, css === true); return c === null ? null : [c.url, text.slice(0, c.cut)]; };
for (const [label, text, css, expected] of [
  ['a line comment ends the file', 'a();\n//# sourceMappingURL=a.js.map\n', false, ['a.js.map', 'a();\n']],
  ['a line comment right after code', 'a();//# sourceMappingURL=a.js.map', false, ['a.js.map', 'a();']],
  ['the old @ form', 'a();\r\n//@ sourceMappingURL=a.js.map\r\n\r\n', false, ['a.js.map', 'a();\r\n']],
  ['a block comment in a stylesheet', 'a{}\n/*# sourceMappingURL=a.css.map */\n', true, ['a.css.map', 'a{}\n']],
  ['a block comment in a script', 'a();/*# sourceMappingURL=a.js.map*/', false, ['a.js.map', 'a();']],
  ['inside a string', 'x="//# sourceMappingURL=a.js.map"', false, null],
  ['inside a string before more code', 'x="//# sourceMappingURL=a.js.map";\n', false, null],
  ['inside a template literal', 'x=`\n//# sourceMappingURL=a.js.map`', false, null],
  ['not the end of the file', '//# sourceMappingURL=a.js.map\nb();', false, null],
  ['prose after the address', '//# sourceMappingURL=a.js.map and more', false, null],
  ['a line form in a stylesheet is no comment', 'a{}\n//# sourceMappingURL=a.css.map', true, null],
  ['the end of a block comment about it', '/* see\n//# sourceMappingURL=a.js.map*/', false, null],
  ['no comment at all', 'a();', false, null],
]) eq(`UI-WEB-698 reference comment: ${label}`, JSON.stringify(expected), JSON.stringify(found(text, css)));

// Linear on a large bundle: eight times the text costs about eight times the time, also with long runs of blanks and many markers.
{
  const bundle = (n) => `${'a="//# sourceMappingURL=x";      \n'.repeat(n)}${' '.repeat(n * 16)}b();\n//# sourceMappingURL=a.js.map${' '.repeat(n * 16)}`;
  const cost = (n) => {
    const text = bundle(n);
    let best = Infinity;
    for (let round = 0; round < 5; round += 1) {
      const start = process.hrtime.bigint();
      for (let i = 0; i < 4; i += 1) maps.referenceComment(text, false);
      best = Math.min(best, Number(process.hrtime.bigint() - start));
    }
    return best;
  };
  const small = cost(4000);
  const large = cost(32000);
  check('UI-WEB-698 the search for the reference comment is linear: 8 times the text is under 32 times the time', large < small * 32, `${small} ns, ${large} ns`);
}

// ---- the strip (UI-WEB-697, UI-WEB-698) -------------------------------------------------------------------------------------
const inline = `//# sourceMappingURL=data:application/json;base64,${Buffer.from(MAP).toString('base64')}\n`;
const BUILD = {
  'assets/a.js': 'a();\n//# sourceMappingURL=a.js.map\n',
  'assets/a.js.map': MAP,
  'assets/b.mjs': 'b();\n//# sourceMappingURL=../maps/b%20b.map?v=1#x\n',
  'maps/b b.map': MAP,
  'assets/c.cjs': 'c();\n',
  'assets/c.cjs.map': SECTIONS,
  'assets/d.css': 'd{}\n/*# sourceMappingURL=/maps/d.css.map */\n',
  'maps/d.css.map': MAP,
  'assets/e.js': `e();\n${inline}`,
  'assets/f.js': 'f();\n//# sourceMappingURL=data.txt\n',
  'assets/data.txt': '{"version":3}',
  'assets/g.js': 'g();\n//# sourceMappingURL=https://example.test/g.js.map\n',
  'assets/h.js': 'x="//# sourceMappingURL=h.js.map";\n',
  'data.map': '{"rows":[]}',
  'other.map': MAP,
  'i.js.map': '{"version":2,"mappings":"","sources":[]}',
  'i.js': 'i();\n',
};
const AFTER = {
  'assets/a.js': 'a();\n',
  'assets/b.mjs': 'b();\n',
  'assets/c.cjs': 'c();\n',
  'assets/d.css': 'd{}\n',
  'assets/e.js': 'e();\n',
  'assets/f.js': BUILD['assets/f.js'],
  'assets/g.js': BUILD['assets/g.js'],
  'assets/h.js': BUILD['assets/h.js'],
  'assets/data.txt': BUILD['assets/data.txt'],
  'data.map': BUILD['data.map'],
  'other.map': BUILD['other.map'],
  'i.js.map': BUILD['i.js.map'],
  'i.js': BUILD['i.js'],
};
const LOST = Object.keys(BUILD).reduce((sum, rel) => sum + Buffer.byteLength(BUILD[rel]) - (rel in AFTER ? Buffer.byteLength(AFTER[rel]) : 0), 0);
const listing = (dir, rel = '') => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? listing(path.join(dir, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`])).sort();
const project = (conf, files = BUILD, dir = 'storybook-static') => {
  const root = tmp('ui-source-maps');
  if (conf !== null) put(root, WEB_REL, conf);
  for (const [rel, text] of Object.entries(files)) put(root, `${dir}/${rel}`, text);
  return root;
};
const strip = (root, dirs = ['storybook-static'], config = WEB_REL) => run(SCRIPT, ['--config', config, '--label', 'the-job', ...dirs], { cwd: root });
const line = (n, bytes) => `the-job: source maps left out of the Storybook build: ${n} files, ${(bytes / 1048576).toFixed(1)} MB\n`;
{
  const root = project({ storybookSourceMaps: false });
  const r = strip(root);
  eq('UI-WEB-697 the job line counts the maps removed and the bytes the build lost', `0 ${line(4, LOST)}`, `${r.status} ${r.stdout}`);
  eq('UI-WEB-698 the maps of scripts and stylesheets are gone, every other file stays', Object.keys(AFTER).sort().join(' '), listing(path.join(root, 'storybook-static')).join(' '));
  for (const [rel, text] of Object.entries(AFTER)) eq(`UI-WEB-698 ${rel}: the bytes before a removed comment are the same, any other file is untouched`, text, read(root, `storybook-static/${rel}`));
  eq('UI-WEB-697 a second run finds none and says so', line(0, 0), strip(root).stdout);
}
{
  // Bytes that are no UTF-8 stay as they are, and a megabyte shows in the count.
  const raw = Buffer.concat([Buffer.from([0xff, 0xfe, 0x00, 0x0a]), Buffer.from('//# sourceMappingURL=a.js.map\n')]);
  const big = JSON.stringify({ version: 3, sources: [], mappings: 'A'.repeat(1572864) });
  const root = project({ storybookSourceMaps: false }, { 'a.js': raw, 'a.js.map': big });
  eq('UI-WEB-697 MB is of 1048576 bytes with one decimal', 'the-job: source maps left out of the Storybook build: 1 files, 1.5 MB\n', strip(root).stdout);
  eq('UI-WEB-698 the bytes of a script are not re-encoded', 'fffe000a', fs.readFileSync(path.join(root, 'storybook-static', 'a.js')).toString('hex'));
}
{
  // The text is latin1, so the second byte of a letter such as this one (C3 A0) is a no-break space there: no blank in an address.
  const root = project({ storybookSourceMaps: false }, { 'voilà.js': 'v();\n//# sourceMappingURL=voilà.js.map\n', 'voilà.js.map': MAP });
  strip(root);
  eq('UI-WEB-698 a name outside ASCII: the map is removed', false, has(root, 'storybook-static/voilà.js.map'));
  eq('UI-WEB-698 a name outside ASCII: the comment that names the removed map goes too', 'v();\n', read(root, 'storybook-static/voilà.js'));
}
for (const [label, conf] of [['without a config file', null], ['without the key', { viewport: '640x480' }], ['with true', { storybookSourceMaps: true }]]) {
  const root = project(conf);
  const r = strip(root);
  eq(`UI-WEB-697 ${label}: no output and nothing changes`, `0  ${Object.keys(BUILD).sort().join(' ')}`, `${r.status} ${r.stdout}${r.stderr} ${listing(path.join(root, 'storybook-static')).join(' ')}`);
  eq(`UI-WEB-697 ${label}: the reference comment stays`, BUILD['assets/a.js'], read(root, 'storybook-static/assets/a.js'));
}
{
  const root = project({ storybookSourceMaps: 'false' });
  const r = strip(root);
  eq('UI-WEB-697 a non-boolean value is exit 2 with the name of the key, and nothing is removed', '2 true true', `${r.status} ${r.stderr.includes('key "storybookSourceMaps"')} ${has(root, 'storybook-static/assets/a.js.map')}`);
  const none = project({ storybookSourceMaps: false }, {});
  eq('UI-WEB-697 with no build directory the job stores none and prints no line', '0 ', `${strip(none).status} ${strip(none).stdout}`);
}
{
  // Two stored builds of the board give one line; the React Native file acts on its own jobs alone.
  const root = project({ storybookSourceMaps: false }, { 'a.js': 'a();', 'a.js.map': MAP }, 'ui-board/storybook');
  put(root, 'ui-board/storybook-before/b.js', 'b();');
  put(root, 'ui-board/storybook-before/b.js.map', MAP);
  const other = strip(root, ['ui-board/storybook', 'ui-board/storybook-before'], RN_REL);
  eq('UI-RN-79 the key of the web file does nothing for the React Native layer', '0  true', `${other.status} ${other.stdout} ${has(root, 'ui-board/storybook/a.js.map')}`);
  const r = strip(root, ['ui-board/storybook', 'ui-board/storybook-before']);
  eq('UI-WEB-697 both stored builds of a board lose their maps, in one line', `${line(2, MAP.length * 2)} false false`, `${r.stdout} ${has(root, 'ui-board/storybook/a.js.map')} ${has(root, 'ui-board/storybook-before/b.js.map')}`);
}
{
  // A symbolic link is not followed. A junction is what a Windows checkout can make without extra rights.
  const root = project({ storybookSourceMaps: false }, { 'a.js': 'a();' });
  const outside = tmp('ui-source-maps-outside');
  put(outside, 'x.js', 'x();\n//# sourceMappingURL=x.js.map\n');
  put(outside, 'x.js.map', MAP);
  fs.symlinkSync(outside, path.join(root, 'storybook-static', 'linked'), 'junction');
  put(root, 'storybook-static/c.js', 'c();\n//# sourceMappingURL=linked/x.js.map\n');
  const r = strip(root);
  eq('UI-WEB-698 a link out of the build is not followed: nothing behind it changes', `${line(0, 0)} true ${BUILD['assets/a.js'] !== ''}`, `${r.stdout} ${has(outside, 'x.js.map')} ${read(outside, 'x.js').includes('sourceMappingURL')}`);
  eq('UI-WEB-698 a reference that runs through the link removes nothing and stays', 'c();\n//# sourceMappingURL=linked/x.js.map\n', read(root, 'storybook-static/c.js'));
}
{
  // A step that fails keeps the build: the file is named, the status stays 0 and the count is of what was removed.
  const root = project({ storybookSourceMaps: false }, { 'a.js': 'a();\n//# sourceMappingURL=a.js.map\n', 'a.js.map': MAP });
  const preload = path.join(tmp('ui-source-maps-preload'), 'no-unlink.cjs');
  fs.writeFileSync(preload, "require('fs').unlinkSync = () => { throw new Error('refused by the test'); };\n");
  const r = run(SCRIPT, ['--config', WEB_REL, '--label', 'the-job', 'storybook-static'], { cwd: root, env: Object.assign({}, process.env, { NODE_OPTIONS: `--require ${JSON.stringify(preload)}` }) });
  eq('UI-WEB-697 a map that cannot be removed: exit 0, counted as none', `0 ${line(0, 0)}`, `${r.status} ${r.stdout}`);
  check('UI-WEB-697 the log names the file and says that the build is stored and the status unchanged', /the-job: source maps: could not remove .*a\.js\.map: refused by the test; the build is stored as it stands, and this does not change the exit status/.test(r.stderr), r.stderr);
  eq('UI-WEB-698 the comment that names a map which stays is kept too', 'a();\n//# sourceMappingURL=a.js.map\n', read(root, 'storybook-static/a.js'));
}

// ---- the selection (UI-WEB-699, UI-WA-94) -----------------------------------------------------------------------------------
const shots = (root, script = path.join(WEB, 'ui-web-screenshots.cjs')) => run(script, ['select', '--target', 'main', '--root', root]);
const selected = (r) => r.stdout.trim();
const repo = (baseConf) => {
  const root = fx.project({ layer: false });
  if (baseConf === null) fs.rmSync(path.join(root, ...WEB_REL.split('/')));
  else put(root, WEB_REL, baseConf);
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  return root;
};
const ALL = 'DS-BTN\nDS-CARD\nDS-LONE';
const SKIPPED = 'ui-web-screenshots: skipped (no affected element)';
for (const [label, before, after, expected] of [
  ['the key switched off', { viewport: '640x480' }, { viewport: '640x480', storybookSourceMaps: false }, SKIPPED],
  ['the key switched back', { viewport: '640x480', storybookSourceMaps: false }, { viewport: '640x480', storybookSourceMaps: true }, SKIPPED],
  ['the key taken out', { storybookSourceMaps: false, viewport: '640x480' }, { viewport: '640x480' }, SKIPPED],
  ['the file created for the key', null, { storybookSourceMaps: false }, SKIPPED],
  ['the file of the key alone removed', { storybookSourceMaps: false }, null, SKIPPED],
  ['another difference beside the key', { viewport: '640x480' }, { viewport: '800x600', storybookSourceMaps: false }, ALL],
  ['a file created with another key too', null, { storybookSourceMaps: false, viewport: '640x480' }, ALL],
  ['a file that was no JSON object', '[]', { storybookSourceMaps: false }, ALL],
]) {
  const root = repo(before);
  if (after === null) fs.rmSync(path.join(root, ...WEB_REL.split('/')));
  else put(root, WEB_REL, after);
  fx.commitAll(root, label);
  eq(`UI-WEB-699 UI-WEB-39 UI-WEB-286 ${label}: select`, expected, selected(shots(root)));
}
{
  // UI-WA-94: the accessibility screens, by their own reading of the merge request.
  const screens = [{ id: 'home', path: '/home', steps: [{ press: 'Enter' }] }, { id: 'about', path: '/about' }];
  for (const [label, after, expected] of [
    ['the key alone', { viewport: '640x480', screens, storybookSourceMaps: false }, []],
    ['another setting', { viewport: '800x600', screens }, ['about', 'home']],
  ]) {
    const root = repo({ viewport: '640x480', screens });
    put(root, WEB_REL, after);
    fx.commitAll(root, label);
    put(root, 'select.txt', `${SKIPPED}\n`);
    const r = run(path.join(WEB, 'ui-web-a11y-screens.cjs'), ['--root', root, '--select', 'select.txt', '--out', 'ids.txt', '--target', 'main'], { cwd: root });
    const ids = has(root, 'ids.txt') ? read(root, 'ids.txt').split('\n').filter((l) => l !== '') : [r.stderr];
    // A screen with a path that matches no screen entity is always selected, so the change is read by what the log says of it.
    eq(`UI-WEB-699 UI-WA-94 ${label}: the web config is ${expected.length === 0 ? 'no' : 'a'} change the selection cannot account for`, String(expected.length !== 0), String(r.stdout.includes(`${WEB_REL} is not accounted for`)));
    check(`UI-WA-94 ${label}: the run of the selection ends`, r.status === 0, `${r.status} ${r.stderr} ${ids.join(' ')}`);
  }
}
{
  // UI-RN-21: the React Native selection, the same rule for its own file.
  const root = repo({ viewport: '640x480' });
  put(root, RN_REL, { storybookSourceMaps: false });
  fx.commitAll(root, 'rn switch');
  eq('UI-WEB-699 UI-RN-21 the React Native file created for the key selects nothing', 'ui-rn-screenshots: skipped (no affected element)', selected(shots(root, path.join(RN, 'ui-rn-screenshots.cjs'))));
  put(root, RN_REL, { storybookSourceMaps: false, viewport: '400x800' });
  fx.commitAll(root, 'rn viewport');
  eq('UI-RN-21 any other difference of the React Native file selects every element', ALL, selected(shots(root, path.join(RN, 'ui-rn-screenshots.cjs'))));
}

finish('storybookSourceMaps is read by every config reader, the strip leaves every other file and byte, and a change of the key alone selects nothing');
