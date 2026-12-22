// tests/lib/ui-composition-adapters-cases.cjs — the cases of tests/ui-composition-adapters.test.sh (facts UI-SCK-34 to
// UI-SCK-45): how stack/ui/tooling/ui-composition.cjs finds and uses the adapters of the platform layers. Every case
// vendors stack/ui into a scratch `.claude/stack` with chosen sibling layers, shipped or invented, and runs the copy,
// so the layers that lie beside it are exactly the case's. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-structure-fixture.cjs');

const repo = path.resolve(__dirname, '..', '..');
const { ENT } = fx;
const SHIPPED = { angular: 'tooling/ui-angular-composition.cjs', react: 'tooling/ui-react-composition.cjs', 'ui-react-native': 'tooling/ui-rn-composition.cjs' };
const NO_ADAPTER = 'ui-structure: no layer supplies a composition adapter, so no template can be read; select a platform layer: stack/angular, stack/react or stack/ui-react-native\n';

const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };

// A vendored `.claude/stack` with stack/ui and the given layers: a name of SHIPPED is copied from the source; an object
// {manifest, files} writes an invented layer. Returns the paths of the copies.
function vendor(shipped, invented) {
  const top = tmp('adapters');
  const stack = path.join(top, '.claude', 'stack');
  const uiSrc = path.join(repo, 'stack', 'ui');
  copy(path.join(uiSrc, 'layer.json'), path.join(stack, 'ui', 'layer.json'));
  for (const f of fs.readdirSync(path.join(uiSrc, 'tooling'))) {
    if (f.endsWith('.cjs') || f.endsWith('.js')) copy(path.join(uiSrc, 'tooling', f), path.join(stack, 'ui', 'tooling', f));
  }
  for (const name of shipped) {
    copy(path.join(repo, 'stack', name, 'layer.json'), path.join(stack, name, 'layer.json'));
    copy(path.join(repo, 'stack', name, ...SHIPPED[name].split('/')), path.join(stack, name, ...SHIPPED[name].split('/')));
  }
  for (const [name, layer] of Object.entries(invented || {})) {
    fs.mkdirSync(path.join(stack, name), { recursive: true });
    if (layer.manifest !== undefined) put(stack, `${name}/layer.json`, layer.manifest);
    for (const [rel, text] of Object.entries(layer.files || {})) put(stack, `${name}/${rel}`, text);
  }
  const ui = (f) => path.join(stack, 'ui', 'tooling', f);
  return { ui, composition: () => require(ui('ui-composition.cjs')) };
}

const project = (platform, over) => { const root = tmp('adapters-project'); fx.build(root, platform, over); return root; };
const structure = (v, root, extra) => run(v.ui('ui-structure.cjs'), ['check', '--root', root, ...(extra || [])]);
const boardArgs = (root) => ['build', '--root', root, '--out', 'board-out', '--build-time', '2026-01-01T00:00:00Z'];
const board = (v, root) => run(v.ui('ui-board.cjs'), boardArgs(root), { cwd: root });
const entity = (r, key) => r.entities.find((x) => x.entity.path === ENT[key].dir).composition;
const listing = (root) => JSON.stringify(fs.readdirSync(root, { recursive: true }).sort());

// An adapter of an invented platform: `*.tpl` files, one `use <entity path>` or other word per line. It logs its calls.
const TPL_ADAPTER = `'use strict';
const log = [];
module.exports = {
  extensions: ['.tpl'],
  log,
  create(shared) {
    return {
      prepare(entityPath, files) { log.push('prepare ' + entityPath + ' ' + files.join(',')); },
      read(file, ownPath) {
        log.push('read ' + file + ' ' + ownPath);
        const record = { uses: [], slots: [], foreign: [], unreadable: [] };
        shared.readText(file).split('\\n').forEach((text, i) => {
          const line = i + 1;
          if (text.startsWith('use ')) record.uses.push({ path: text.slice(4), file, line });
          else if (text === 'slot') record.slots.push({ file, line });
          else if (text === 'bad') record.unreadable.push({ file, line, reason: 'a bad line' });
          else if (text !== '') record.foreign.push({ name: text, file, line });
        });
        return record;
      },
    };
  },
};
`;
const layer = (rel, text) => ({ manifest: { compositionAdapter: rel }, files: { [rel]: text } });

// ---- UI-SCK-34, UI-SCK-35: a third layer adds an adapter with no edit in stack/ui ------------------------------------------------------------
{
  const v = vendor([], { newplatform: layer('tooling/adapter.cjs', TPL_ADAPTER), nomanifest: { files: { 'x.txt': 'x' } }, docsonly: { manifest: {} } });
  const home = `use ${ENT.form.dir}\nzz\nuse ${ENT.button.dir}\nuse ${ENT.form.dir}\nslot\nbad\naa\n`;
  const root = project('rn', { home: { files: { 'home.tpl': home, 'design/x.tpl': 'design\n' } } });
  for (const key of Object.keys(ENT)) if (key !== 'home') for (const f of fs.readdirSync(path.join(root, ...ENT[key].dir.split('/')))) if (f.endsWith('.tsx')) fs.rmSync(path.join(root, ...ENT[key].dir.split('/'), f));
  // a broken manifest below --root is not a layer beside stack/ui
  put(root, '.claude/stack/broken/layer.json', 'not json');
  const before = listing(root);
  const r = v.composition().compose(root);
  const c = entity(r, 'home');
  eq('UI-SCK-34 UI-SCK-35 a layer of its own adds an adapter: its uses are the record, merged at the first line and sorted by path',
    `${ENT.button.dir}:3 ${ENT.form.dir}:1`, c.uses.map((u) => `${u.path}:${u.line}`).join(' '));
  eq('UI-SCK-35 the shared module adds the level and the ID of a used entity', 'base:DS-BUTTON block:DS-LOGIN-FORM', c.uses.map((u) => `${u.level}:${u.id}`).join(' '));
  eq('UI-SCK-35 the other lists of the adapter are sorted by file and line', 'zz@2 aa@7|5|6', `${c.foreign.map((f) => `${f.name}@${f.line}`).join(' ')}|${c.slots.map((s) => s.line).join()}|${c.unreadable.map((u) => u.line).join()}`);
  const log = require(path.join(path.dirname(v.ui('x')), '..', '..', 'newplatform', 'tooling', 'adapter.cjs')).log;
  const firstRead = log.findIndex((l) => l.startsWith('read '));
  eq('UI-SCK-35 prepare sees every entity before the first file is read', `${Object.keys(ENT).length} ${Object.keys(ENT).length}`, `${log.filter((l) => l.startsWith('prepare ')).length} ${firstRead}`);
  check('UI-SCK-35 prepare gets the claimed files outside design/ only', log.includes(`prepare ${ENT.home.dir} ${ENT.home.dir}/home.tpl`), log.join(' | '));
  eq('UI-SCK-34 reading writes nothing', before, listing(root));
  eq('UI-SCK-34 hasAdapter is true with a declaring layer', true, v.composition().hasAdapter());
}
// ---- UI-SCK-5, UI-SCK-36: every name of an import list is read, whatever its letters -----------------------------------------------
{
  const stash = `module.exports = { extensions: ['.tpl'], create(shared) { module.exports.shared = shared; return { read: () => ({ uses: [], slots: [], foreign: [], unreadable: [] }) }; } };\n`;
  const v = vendor([], { stash: layer('a.cjs', stash) });
  v.composition().compose(project('rn'));
  const { importBindings } = require(path.join(path.dirname(v.ui('x')), '..', '..', 'stash', 'a.cjs')).shared;
  const list = (text) => JSON.stringify([...importBindings(text)].map(([local, b]) => [local, b.imported]));
  eq('UI-SCK-36 a non-ASCII name in the list loses no other name', JSON.stringify([['Éditeur', 'Éditeur'], ['LoginForm', 'LoginForm']]), list("import { Éditeur, LoginForm } from './x';\n"));
  eq('UI-SCK-36 a non-ASCII default and namespace name', JSON.stringify([['Ñ', 'default'], ['Ünï', '*']]), list("import Ñ, * as Ünï from './x';\n"));
  eq('UI-SCK-36 a quoted export name loses no other name', JSON.stringify([['b', 'x y'], ['LoginForm', 'LoginForm']]), list("import { 'x y' as b, LoginForm } from './x';\n"));
  // the mask an adapter is given reads a `/` the same way: the comment behind a division is blanked
  const { maskTs } = require(path.join(path.dirname(v.ui('x')), '..', '..', 'stash', 'a.cjs')).shared;
  for (const value of ['a.of', 'a?.in', 'a . /* c */ default', 'a!', 'i++']) {
    const kept = `${value.replace('/* c */', '       ')} / 2; `;
    eq(`UI-SCK-36 the mask divides behind ${value}`, `${kept}    `, maskTs(`${value} / 2; // /`, false));
  }
}

// ---- UI-SCK-36: a `/` behind a value divides and a `<` compares, whatever the value ends with ------------------------------------------
{
  const { scanJsx, ScanError } = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-composition.cjs'));
  const names = (code) => {
    try { return scanJsx(code).map((e) => e.name).join(); } catch (e) { if (!(e instanceof ScanError)) throw e; return e.reason; }
  };
  const inAttribute = (value) => `export const x = (a: any) => <div title={String(${value})}>q</div>;\n`;
  const inTemplate = (value) => `export const x = <div title={\`\${${value}}\`}>q</div>;\n`;
  for (const value of [
    'a.of / 2', 'a?.in / 2', 'a.default / 2', 'a.delete / 2', 'a.case / 2', 'a.void / 2', 'a . of / 2', 'a./* c */of / 2', 'a?.\n// c\nof / 2', 'this.#of / 2',
    'a! / 2', 'a!! / 2', 'x.y.default! / 2', 'a!.b / 2', '!a / 2', 'i++ / 2', 'i-- / 2', '++i / 2', '1. / 2', '.5 / 2',
    'f(a.of / g(1), a.in / 2)', '[a! / (b), i++ / (c)]',
    'a.of <b> c', 'a! <b> c', 'i++ <b> c',
  ]) {
    eq(`UI-SCK-36 the elements behind ${value}`, 'div', names(inAttribute(value)));
    eq(`UI-SCK-36 the elements behind ${value} in a template substitution`, 'div', names(inTemplate(value)));
  }
  // the regular expression holds a quote, which would not end if it were read as a division
  for (const code of [
    "return /'/;", "typeof /'/;", "switch (a) { case /'/: break; }", "const b = !/'/.test(a);", "const b = a + /'/.source;",
    "const b = a != /'/;", "const b = a !== /'/;", "const b = a! !== /'/;", "const b = a++ + /'/.source;", "const b = [...typeof /'/];",
    "const b = [...!/'/.source];", "const b = a\n!/'/.test(c);", "const b = a // c\n  !/'/.test(c);",
  ]) eq(`UI-SCK-36 a regular expression is read in ${code}`, 'p', names(`${code}\nexport const y = <p />;\n`));
  eq('UI-SCK-36 `++` on the next line belongs to what follows it', 'p', names("let k = i\n++j / 2; const s = '/';\nexport const y = <p />;\n"));
}

// ---- UI-SCK-36: the shared readers an adapter is given ----------------------------------------------------------------------------------
{
  const jsx = `module.exports = {
  extensions: ['.tsx'],
  create(shared) {
    return { read(file) {
      const raw = shared.readText(file);
      let found;
      try { found = shared.scanJsx(raw); } catch (e) { if (!(e instanceof shared.ScanError)) throw e; return { uses: [], slots: [], foreign: [], unreadable: [{ file, line: e.line, reason: e.reason }] }; }
      const bindings = shared.importBindings(raw);
      const uses = [];
      for (const el of found) {
        const b = bindings.get(el.name);
        const hit = b === undefined ? null : shared.entityOfImport(file, b.source, b.imported);
        if (hit !== null) uses.push({ path: hit, file, line: el.line });
      }
      return { uses, slots: [], foreign: [], unreadable: [] };
    } };
  },
};
`;
  const v = vendor([], { otherjsx: layer('a.cjs', jsx) });
  const root = project('rn');
  const r = v.composition().compose(root);
  eq('UI-SCK-36 a second JSX platform reuses the scan and the import resolution', `${ENT.button.dir} ${ENT.field.dir}`, entity(r, 'form').uses.map((u) => u.path).sort().join(' '));
}

// ---- UI-SCK-37: two adapters of one file ending -------------------------------------------------------------------------------------------
{
  const other = `module.exports = { extensions: ['.jsx'], create: () => ({ read: () => null }) };\n`;
  const v = vendor(['ui-react-native'], { otherjsx: layer('a.cjs', other) });
  const root = tmp('adapters-empty');
  const want = 'stack/otherjsx and stack/ui-react-native both read .jsx files; select one of the two layers\n';
  const s = structure(v, root);
  eq('UI-SCK-37 check: exit 2 naming both layers and the ending, with no such file in the project', `2||ui-structure: ${want}`, `${s.status}|${s.stdout}|${s.stderr}`);
  const b = board(v, root);
  eq('UI-SCK-37 board build: the same error, exit 2', `2||ui-board: ${want}`, `${b.status}|${b.stdout}|${b.stderr}`);
  eq('UI-SCK-37 nothing is written', '[]', listing(root));
  const both = vendor(['angular', 'ui-react-native']);
  const mixed = project('angular', { button: { platform: 'rn' }, form: { platform: 'rn' }, home: { platform: 'rn' } });
  const r = both.composition().compose(mixed);
  eq('UI-SCK-37 UI-SCK-44 adapters of different endings work side by side, each on its own files', `${ENT.form.dir}|${ENT.field.dir}`,
    `${entity(r, 'home').uses.map((u) => u.path).join()}|${entity(r, 'other').uses.map((u) => u.path).join()}`);
}

{
  // an ending that ends another one takes the same files, in either order of the layer names
  for (const [name, x, y] of [['aaa', '.web.tsx', '.web.tsx'], ['zzz', '.web.tsx', '.web.tsx'], ['otherjsx', 'x', 'x']]) {
    const ending = x === 'x' ? '.x' : x;
    const v = vendor(['ui-react-native'], { [name]: layer('a.cjs', `module.exports = { extensions: ['${ending}'], create: () => ({ read: () => null }) };\n`) });
    const s = structure(v, tmp('adapters-empty'));
    if (ending === '.x') { eq('UI-SCK-37 endings of which neither ends the other work side by side', 0, s.status); continue; }
    const pair = [`stack/${name}`, 'stack/ui-react-native'].sort().join(' and ');
    eq(`UI-SCK-37 ${y} of ${name} beside .tsx: one usage error naming both layers and the longer ending`,
      `2||ui-structure: ${pair} both read ${y} files; select one of the two layers\n`, `${s.status}|${s.stdout}|${s.stderr}`);
  }
}

// ---- UI-SCK-38: a broken result or call ----------------------------------------------------------------------------------------------------------
{
  const root = project('angular');
  const first = `${ENT.main.dir}/main.component.ts`; // entities are read in byte order of their paths
  const before = listing(root);
  // the adapter claims `.ts`, so it stands alone
  const only = (body) => vendor([], { bad: layer('a.cjs', `const rec = (o) => Object.assign({ uses: [], slots: [], foreign: [], unreadable: [] }, o);\nmodule.exports = { extensions: ['.ts'], create: (shared) => ({ ${body} }) };\n`) });
  const read = `stack/bad: the composition adapter returned a malformed record for ${first}: `;
  const cases = [
    ['read returns {}', 'read: () => ({})', `${read}"uses" is not a list\n`],
    ['read returns undefined', 'read: () => {}', `${read}it is neither null nor an object\n`],
    ['read returns a promise that rejects', "read: async () => { throw new Error('later'); }", `${read}it is neither null nor an object\n`],
    ['a use of no entity', "read: (file) => rec({ uses: [{ path: 'nowhere', file, line: 1 }] })", `${read}"uses" entry 1 is not of the contract:`],
    ['a use of itself', 'read: (file, own) => rec({ uses: [{ path: own, file, line: 1 }] })', `${read}"uses" entry 1`],
    ['a slot with no line', 'read: (file) => rec({ slots: [{ file }] })', `${read}"slots" entry 1`],
    ['a foreign element with no name', 'read: (file) => rec({ foreign: [{ file, line: 1 }] })', `${read}"foreign" entry 1`],
    ['an unreadable place with no reason', 'read: (file) => rec({ unreadable: [{ file, line: 1 }] })', `${read}"unreadable" entry 1`],
    ['an entry that is null', 'read: () => rec({ slots: [null] })', `${read}"slots" entry 1`],
    ['read throws', "read: () => { throw new TypeError('kaput\\nsecond line'); }", `stack/bad: the composition adapter failed to read ${first}: kaput\n`],
    ['read throws no Error', "read: () => { throw 'text'; }", `failed to read ${first}: text\n`],
    ['prepare throws', "prepare: () => { throw new Error('early'); }, read: () => null", `stack/bad: the composition adapter failed to prepare ${ENT.main.dir}: early\n`],
    ['prepare returns a promise', "prepare: async () => { throw new Error('later'); }, read: () => null", `failed to prepare ${ENT.main.dir}: "prepare" returned a promise\n`],
  ];
  for (const [name, body, want] of cases) {
    const s = structure(only(body), root);
    check(`UI-SCK-38 ${name}: exit 2, no output, one message naming the layer and the place`,
      s.status === 2 && s.stdout === '' && s.stderr.startsWith('ui-structure: stack/bad: ') && s.stderr.includes(want) && s.stderr.trim().split('\n').length === 1,
      `${s.status} ${s.stdout} ${s.stderr}`);
  }
  const b = board(only('read: () => ({})'), root);
  check('UI-SCK-38 board build: exit 2 too', b.status === 2 && b.stdout === '' && b.stderr.startsWith(`ui-board: ${read}`), `${b.status} ${b.stderr}`);
  eq('UI-SCK-38 nothing is written', before, listing(root));
  // a project file that cannot be read is not the adapter's fault: its error passes as it is
  const v = only("read: () => { shared.readText('gone.ts'); }");
  let error;
  try { v.composition().compose(root); } catch (e) { error = e; }
  eq('UI-SCK-38 a failed read of a project file is not turned into an adapter error', 'ENOENT', error && error.code);
}

// ---- UI-SCK-38: a broken entry or module is an error naming the layer -----------------------------------------------------------------------
{
  const good = `module.exports = { extensions: ['.x'], create: () => ({ read: () => null }) };\n`;
  const entry = (value) => ({ manifest: { compositionAdapter: value }, files: { 'a.cjs': good } });
  const mod = (text) => layer('a.cjs', text);
  const cases = [
    ['a manifest that is no JSON', { manifest: 'nope{' }, 'stack/bad: layer.json is not valid JSON:'],
    ['a manifest that is no object', { manifest: '[1]' }, 'stack/bad: layer.json must be a JSON object\n'],
    ['a value that is no string', entry(7), 'stack/bad: layer.json: "compositionAdapter" must be a path inside the layer'],
    ['an empty value', entry(''), 'must be a path inside the layer'],
    ['an absolute value', entry('/a.cjs'), 'must be a path inside the layer'],
    ['a value with a backslash', entry('.\\a.cjs'), 'must be a path inside the layer'],
    ['a value outside the layer', entry('x/../../a.cjs'), 'must be a path inside the layer'],
    ['a path that names no file', entry('gone.cjs'), 'stack/bad: layer.json: "compositionAdapter" names no file: gone.cjs\n'],
    ['a module that throws', mod("throw new Error('boom');\n"), 'stack/bad: the composition adapter a.cjs cannot be loaded: boom\n'],
    ['no extensions', mod('module.exports = { create: () => ({}) };\n'), 'stack/bad: the composition adapter a.cjs must export'],
    ['an empty list of endings', mod('module.exports = { extensions: [], create: () => ({}) };\n'), 'must export "extensions"'],
    ['an ending with no dot', mod("module.exports = { extensions: ['x'], create: () => ({}) };\n"), 'must export "extensions"'],
    ['no create', mod("module.exports = { extensions: ['.x'] };\n"), 'must export "extensions"'],
    ['a create that throws', mod("module.exports = { extensions: ['.x'], create: () => { throw new Error('no'); } };\n"), 'stack/bad: the composition adapter cannot be created: no\n'],
    ['a reader with no read', mod("module.exports = { extensions: ['.x'], create: () => ({}) };\n"), 'stack/bad: the composition adapter must create an object with a "read" function\n'],
    ['a prepare that is no function', mod("module.exports = { extensions: ['.x'], create: () => ({ read: () => null, prepare: 1 }) };\n"), 'must create "prepare" as a function'],
  ];
  const root = project('angular');
  const before = listing(root);
  for (const [name, bad, want] of cases) {
    const v = vendor(['angular'], { bad });
    const s = structure(v, root);
    check(`UI-SCK-38 ${name}: exit 2, no output, one message naming the layer, the other adapter gives no result`,
      s.status === 2 && s.stdout === '' && s.stderr.startsWith('ui-structure: stack/bad: ') && s.stderr.includes(want) && s.stderr.trim().split('\n').length === 1,
      `${s.status} ${s.stdout} ${s.stderr}`);
  }
  const b = board(vendor(['angular'], { bad: { manifest: 'nope{' } }), root);
  check('UI-SCK-38 board build: exit 2 too', b.status === 2 && b.stdout === '' && b.stderr.startsWith('ui-board: stack/bad: '), `${b.status} ${b.stderr}`);
  eq('UI-SCK-38 nothing is written', before, listing(root));
}

// ---- UI-SCK-39: no adapter -------------------------------------------------------------------------------------------------------------------
{
  const none = vendor([]);
  const withOne = vendor(['angular']);
  const root = project('angular');
  for (const extra of [[], ['--release']]) {
    const s = structure(none, root, extra);
    eq(`UI-SCK-39 check ${extra.join()} with code and no adapter: exit 2, the message names the layers, no output`, `2||${NO_ADAPTER}`, `${s.status}|${s.stdout}|${s.stderr}`);
  }
  const designed = project('angular', Object.fromEntries(Object.keys(ENT).map((k) => [k, { code: false }])));
  const empty = tmp('adapters-empty');
  for (const [name, r] of [['only designed entities', designed], ['no entity', empty]]) {
    for (const extra of [[], ['--release']]) {
      const a = structure(withOne, r, extra);
      const n = structure(none, r, extra);
      eq(`UI-SCK-39 ${name} ${extra.join()} needs no adapter: the same findings and exit code`, `${a.status}|${a.stdout}|${a.stderr}`, `${n.status}|${n.stdout}|${n.stderr}`);
      check(`UI-SCK-39 ${name} ${extra.join()} is judged, not refused`, n.status !== 2, n.stderr);
    }
  }
  // the names of the message are the layers that declare the key in this repository
  const declaring = fs.readdirSync(path.join(repo, 'stack')).filter((n) => {
    const m = path.join(repo, 'stack', n, 'layer.json');
    return fs.existsSync(m) && JSON.parse(fs.readFileSync(m, 'utf8')).compositionAdapter !== undefined;
  }).map((n) => `stack/${n}`).sort();
  eq('UI-SCK-39 the list of the message is the layers whose layer.json declares compositionAdapter', declaring.join(' '),
    require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-structure.cjs')).PLATFORM_LAYERS.slice().sort().join(' '));
  // UI-SCK-44
  eq('UI-SCK-44 stack/angular, stack/react and stack/ui-react-native declare an adapter, stack/ui and stack/ui-web none', 'stack/angular stack/react stack/ui-react-native', declaring.join(' '));
}

// ---- UI-SCK-40, UI-SCK-41: each adapter holds its containers ------------------------------------------------------------------------------------
{
  const containers = (name) => require(path.join(repo, 'stack', name, ...SHIPPED[name].split('/'))).containers.join(' ');
  eq('UI-SCK-40 the containers of stack/angular, router-outlet not among them', 'div section main nav header footer aside article ul ol li ng-container ng-template', containers('angular'));
  eq('UI-SCK-41 the containers of stack/ui-react-native', 'View ScrollView SafeAreaView KeyboardAvoidingView FlatList SectionList', containers('ui-react-native'));
}

// ---- UI-SCK-42: the board with no adapter ---------------------------------------------------------------------------------------------------------
{
  const root = project('angular');
  const r = board(vendor([]), root);
  eq('UI-SCK-42 board build with no adapter: exit 0 and one line on stderr', '0|ui-board: no composition adapter is selected, so the composition lists are empty\n', `${r.status}|${r.stderr}`);
  const r2 = vendor([]).composition().compose(root);
  check('UI-SCK-42 every composition record is empty', r2.entities.every((x) => Object.values(x.composition).every((l) => l.length === 0)) && r2.support.length === 0);
  const withOne = board(vendor(['angular']), project('angular'));
  eq('UI-SCK-42 with an adapter the line is not printed', '0|', `${withOne.status}|${withOne.stderr}`);
}

// ---- UI-SCK-43: the screen selection with no adapter ------------------------------------------------------------------------------------------------
{
  const root = project('angular');
  const select = (v, ids) => [...require(v.ui('ui-screenshots-core.cjs')).selectScreens(root, { all: false, changed: new Set(), configChanged: false, ids: new Set(ids) })].sort().join(' ');
  const every = [ENT.main.dir, ENT.home.dir, ENT.other.dir].sort().join(' ');
  eq('UI-SCK-43 a run with an element takes every screen and layout', every, select(vendor([]), ['DS-ICON']));
  eq('UI-SCK-43 a run with no element takes none', '', select(vendor([]), []));
  eq('UI-SCK-43 with an adapter an element nobody uses takes none', '', select(vendor(['angular']), ['DS-ICON']));
}

// ---- UI-SCK-45: a JSX file that no adapter reads ---------------------------------------------------------------------------------------------------
{
  const v = vendor(['angular']);
  const root = project('angular');
  const jsx = 'export const X = () => <p />;\n';
  const support = 'src/ui/blocks/forms/_support';
  put(root, `${ENT.home.dir}/Extra.tsx`, jsx);
  put(root, `${ENT.form.dir}/parts/legacy.jsx`, jsx);
  put(root, `${support}/row/design/Row.tsx`, jsx);
  for (const skipped of ['Extra.test.tsx', 'Extra.spec.jsx', 'Extra.stories.tsx', 'design/samples/composed.tsx']) put(root, `${ENT.home.dir}/${skipped}`, jsx);
  const r = v.composition().compose(root);
  eq('UI-SCK-45 the file is unreadable at line 1 in its entity', `${ENT.home.dir}/Extra.tsx:1 no selected layer reads JSX`, entity(r, 'home').unreadable.map((u) => `${u.file}:${u.line} ${u.reason}`).join());
  eq('UI-SCK-45 a .jsx file too', `${ENT.form.dir}/parts/legacy.jsx`, entity(r, 'form').unreadable.map((u) => u.file).join());
  eq('UI-SCK-45 a file below _support/, its design folder included, is its own entry', `${support}/row/design/Row.tsx`, r.support.map((x) => x.file).join());
  const s = structure(v, root);
  eq('UI-SCK-45 check reports each as a template finding and exits 1', 1, s.status);
  for (const [where, file] of [[ENT.home.dir, `${ENT.home.dir}/Extra.tsx`], [ENT.form.dir, `${ENT.form.dir}/parts/legacy.jsx`], [`${support}/row/design/Row.tsx`, `${support}/row/design/Row.tsx`]]) {
    check(`UI-SCK-45 the finding of ${file}`, s.stdout.includes(`${where}: [ui-structure/template] cannot be read: no selected layer reads JSX at ${file}:1\n`), s.stdout);
  }
}

finish('the adapters of the platform layers are found by their manifests, and a project with none or a broken one is told');
