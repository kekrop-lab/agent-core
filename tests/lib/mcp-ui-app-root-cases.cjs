// tests/lib/mcp-ui-app-root-cases.cjs — the cases of tests/mcp-gitlab-ui-app-root.test.sh (facts UI-ROOT-14, UI-ROOT-15, UI-ROOT-16): the tracker
// guards of the UI-elements field (ui-stale-guard.cjs) and the palette read of the on-demand screenshot tool (palette-head.cjs) with the
// application in a subfolder of the repository. The guard runs against a fake client that answers in the shapes of the GitLab REST calls it
// makes (the recursive repository tree, the raw file with a 404 for an absent one); the palette read runs against a real git repository.
// Node core and git only; no network.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq: eqText, tmp, put, run, finish } = require('./ui-assert.cjs');
// Values are compared as JSON, so a list is compared by its content.
const eq = (label, expected, actual) => eqText(label, JSON.stringify(expected), JSON.stringify(actual));

const repo = path.resolve(__dirname, '..', '..');
const guard = require(path.join(repo, 'tooling', 'mcp-gitlab', 'tools', 'lib', 'ui-stale-guard.cjs'));
const palette = require(path.join(repo, 'tooling', 'mcp-gitlab', 'tools', 'lib', 'palette-head.cjs'));

const LAYOUT = '.claude/project-layout.json';
const REF = 'trunk';

// ---- the fixture: the files of a repository, relative to the application root -----------------------------------------------------------------
function passport(level, id, version, dir, name, extra) {
  return JSON.stringify({
    level, id, version, ...extra,
    sizes: ['regular'], variants: [],
    states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }],
    events: [{ name: 'change', meaning: 'the user changed it', payload: 'value' }],
    textSlots: [{ name: 'label', purpose: 'the caption' }],
    styles: [`${dir}/design/${name}.css`],
  });
}
function entity(files, id, level, version, group, name, extra) {
  const dir = `src/ui/${level === 'base' ? 'base' : 'blocks'}/${group}/${name}`;
  files[`${dir}/design/${name}.json`] = passport(level, id, version, dir, name, extra);
  files[`${dir}/design/${name}.css`] = '/* styles */\n';
  files[`${dir}/design/samples/default.html`] = '<!-- sample -->\n';
}
function appFiles() {
  const files = {};
  entity(files, 'DS-CHIP', 'base', 2, 'controls', 'chip');
  files['src/legacy/old.ts'] = '// implements DS-CHIP@1\nexport const old = 1;\n';
  files['lib/other.ts'] = '// implements DS-CHIP@1\nexport const other = 1;\n';
  return files;
}
// The repository: the application below `base` ('' for the repository root), the configuration and a look-alike of an entity in the repository root.
function repository(base, extra) {
  const files = { '.claude/instructions.yml': '# layers: core, tooling, stack/ui\n' };
  for (const [rel, text] of Object.entries(appFiles())) files[base + rel] = text;
  if (base !== '') {
    const stray = {};
    entity(stray, 'DS-STRAY', 'base', 1, 'controls', 'stray');
    Object.assign(files, stray); // lies in the repository root, with the right shape, outside the application root
  }
  return Object.assign(files, extra);
}

// A client that answers `GET .../repository/tree` (the whole recursive listing of a ref) and `GET .../repository/files/<path>/raw`.
// `broken` maps a path to the status its raw read answers.
function client(files, broken) {
  const log = [];
  const entries = [];
  const seen = new Set();
  for (const f of Object.keys(files).sort()) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const d = parts.slice(0, i).join('/');
      if (!seen.has(d)) { seen.add(d); entries.push({ id: `d${entries.length}`, name: parts[i - 1], type: 'tree', path: d, mode: '040000' }); }
    }
    entries.push({ id: `b${entries.length}`, name: parts[parts.length - 1], type: 'blob', path: f, mode: '100644' });
  }
  return {
    log,
    async rest(req) {
      log.push({ path: req.path, query: req.query });
      if (/\/repository\/tree$/.test(req.path)) return { json: entries, headers: {} };
      const m = /\/repository\/files\/(.+)\/raw$/.exec(req.path);
      if (m) {
        const name = decodeURIComponent(m[1]);
        if (broken && Object.prototype.hasOwnProperty.call(broken, name)) throw Object.assign(new Error(`stub: ${broken[name]} for ${name}`), { statusCode: broken[name] });
        if (!Object.prototype.hasOwnProperty.call(files, name)) throw Object.assign(new Error('404 File Not Found'), { statusCode: 404 });
        return { text: files[name] };
      }
      throw new Error(`stub: unexpected request ${req.path}`);
    },
    layoutReads() { return log.filter((r) => decodeURIComponent(r.path).endsWith(`/repository/files/${LAYOUT}/raw`)); },
  };
}

(async () => {
  // ---- UI-ROOT-16: the entities, the debt lines and the paths below the application root ---------------------------------------------------------
  const app = repository('app/', { [LAYOUT]: '{ "appRoot": "app" }\n' });
  {
    const c = client(app);
    const debt = await guard.readDebt(c, 1, REF);
    eq('UI-ROOT-16 a debt line of the application names its component relative to the application root', ['DEBT src/legacy/old.ts: DS-CHIP@1 declared, current version is 2'], debt.map((d) => d.line));
    eq('UI-ROOT-16 the component path of a debt record is relative to the application root', 'src/legacy/old.ts', debt[0].component);
    eq('UI-ROOT-14 the layout file is read once per run', 1, c.layoutReads().length);
    eq('UI-ROOT-14 the layout file is read at the ref the other files are read at', REF, c.layoutReads()[0].query.ref);
    check('UI-ROOT-14 every file of the run is read at that ref', c.log.filter((r) => /\/repository\/files\//.test(r.path)).every((r) => r.query.ref === REF), JSON.stringify(c.log.map((r) => r.query)));
  }
  {
    // `components` of .claude/ui-linkage.json lie below the application root, the file in the repository root.
    const c = client(repository('app/', { [LAYOUT]: '{ "appRoot": "app" }\n', '.claude/ui-linkage.json': '{ "components": ["lib"] }\n' }));
    const debt = await guard.readDebt(c, 1, REF);
    eq('UI-ROOT-16 a configured component directory is read below the application root', ['DEBT lib/other.ts: DS-CHIP@1 declared, current version is 2'], debt.map((d) => d.line));
  }
  {
    const c = client(app);
    const ok = await guard.checkWrite(c, 1, REF, ['DS-CHIP'], 'work_item_update');
    eq('UI-ROOT-16 an element of the application is a palette element', true, ok.ok);
    eq('UI-ROOT-16 the write is validated', true, ok.validated);
    eq('UI-ROOT-14 a write reads the layout file once', 1, c.layoutReads().length);
    const stray = await guard.checkWrite(client(app), 1, REF, ['DS-STRAY'], 'work_item_update');
    eq('UI-ROOT-16 a passport of the right shape in the repository root is no entity (refused)', false, stray.ok);
    check('UI-ROOT-16 the refusal names the element', stray.reason.includes('"DS-STRAY"'), stray.reason);
    // The same project laid out in the repository root finds it, so the refusal is the layout's doing.
    const root = await guard.checkWrite(client(repository('', {})), 1, REF, ['DS-CHIP'], 'work_item_update');
    eq('UI-ROOT-16 the project laid out in the repository root validates the same ID', true, root.ok);
  }
  {
    // The close of a Task that names an element whose code is still on an older version.
    const c = client(app);
    const refused = await guard.checkClose(c, 1, REF, { iid: 7, labels: [], uiElements: ['DS-CHIP'], uiElementsError: null });
    eq('UI-ROOT-14 the close guard refuses a named debt element', false, refused.ok);
    check('UI-ROOT-16 the refusal names the component relative to the application root', refused.reason.includes('src/legacy/old.ts') && !refused.reason.includes('app/src/legacy'), refused.reason);
    eq('UI-ROOT-14 a close reads the layout file once', 1, c.layoutReads().length);
  }

  // ---- UI-ROOT-14: a 404 for the layout file is the repository root; nothing is read when stack/ui is not selected --------------------------------
  {
    const c = client(repository('', {}));
    const debt = await guard.readDebt(c, 1, REF);
    eq('UI-ROOT-14 a 404 for the layout file means the repository root', ['DEBT src/legacy/old.ts: DS-CHIP@1 declared, current version is 2'], debt.map((d) => d.line));
    eq('UI-ROOT-14 the absent file is asked for once', 1, c.layoutReads().length);
    const dot = await guard.readDebt(client(repository('', { [LAYOUT]: '{ "appRoot": "." }\n' })), 1, REF);
    eq('UI-ROOT-14 the value . is the repository root', ['DEBT src/legacy/old.ts: DS-CHIP@1 declared, current version is 2'], dot.map((d) => d.line));
    const off = client(repository('app/', { [LAYOUT]: '{ "appRoot": "app" }\n', '.claude/instructions.yml': '# layers: core, tooling\n' }));
    const w = await guard.checkWrite(off, 1, REF, ['DS-ANYTHING'], 'work_item_update');
    eq('UI-ROOT-14 with stack/ui not selected any ID is accepted', true, w.ok);
    eq('UI-ROOT-14 with stack/ui not selected the layout file is not read', 0, off.layoutReads().length);
    const untouched = client(app);
    const none = await guard.checkWrite(untouched, 1, REF, undefined, 'work_item_update');
    eq('UI-ROOT-15 a write that leaves the UI-elements field untouched is not validated', false, none.validated);
    eq('UI-ROOT-15 and makes no read', 0, untouched.log.length);
  }

  // ---- UI-ROOT-15: a layout file that cannot be used fails closed, never to the repository root ---------------------------------------------------
  const failing = [
    ['a failed read of the layout file', repository('app/', { [LAYOUT]: '{ "appRoot": "app" }\n' }), { [LAYOUT]: 500 }, 'could not be read'],
    ['an appRoot that leaves the repository', repository('app/', { [LAYOUT]: '{ "appRoot": "../app" }\n' }), null, 'appRoot'],
    ['an unknown key', repository('app/', { [LAYOUT]: '{ "root": "app" }\n' }), null, 'unknown key'],
    ['an empty file', repository('app/', { [LAYOUT]: '' }), null, 'not parseable JSON'],
    ['a value below docs', repository('app/', { [LAYOUT]: '{ "appRoot": "docs/app" }\n' }), null, 'docs'],
    ['an appRoot the tree has no directory for', repository('app/', { [LAYOUT]: '{ "appRoot": "gone" }\n' }), null, 'no such directory'],
  ];
  for (const [what, files, broken, needle] of failing) {
    const w = await guard.checkWrite(client(files, broken), 1, REF, ['DS-CHIP'], 'work_item_update');
    eq(`UI-ROOT-15 ${what}: the write is refused`, false, w.ok);
    eq(`UI-ROOT-15 ${what}: the refusal is a failed read`, true, w.failedRead === true);
    check(`UI-ROOT-15 ${what}: the message names the file`, w.reason.includes(LAYOUT), w.reason);
    check(`UI-ROOT-15 ${what}: the message says what failed ([${needle}])`, w.reason.includes(needle), w.reason);
    const closed = await guard.checkClose(client(files, broken), 1, REF, { iid: 7, labels: [], uiElements: ['DS-CHIP'], uiElementsError: null });
    eq(`UI-ROOT-15 ${what}: the close is refused`, false, closed.ok);
    check(`UI-ROOT-15 ${what}: the close names the file`, closed.reason.includes(LAYOUT), closed.reason);
    let thrown = null;
    try { await guard.readDebt(client(files, broken), 1, REF); } catch (e) { thrown = e; }
    check(`UI-ROOT-15 ${what}: the debt read throws, naming the file`, thrown !== null && thrown.message.includes(LAYOUT), thrown && thrown.message);
  }

  // ---- UI-ROOT-14..16: the palette read of the on-demand screenshot tool -----------------------------------------------------------------------------------
  const git = (cwd, args) => {
    const r = cp.spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  const commit = (files) => {
    const top = tmp('mcp-ui-app-root-repo');
    git(top, ['init', '-q', '-b', 'main']);
    for (const [rel, text] of Object.entries(files)) put(top, rel, text);
    git(top, ['add', '-A']);
    git(top, ['commit', '-q', '-m', 'c']);
    return { top, sha: git(top, ['rev-parse', 'HEAD']) };
  };
  const listing = (dir) => {
    const out = [];
    const walk = (rel) => {
      for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const child = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.isDirectory()) walk(child); else out.push(child);
      }
    };
    walk('');
    return out.sort();
  };
  const FRAGMENT = '.gitlab-ci.yml';
  const palettes = async (files) => {
    const { top, sha } = commit({ ...files, [FRAGMENT]: 'x: 1\n' });
    const head = await palette.materialize(top, sha, 'main', FRAGMENT, {});
    const files2 = listing(head.tree);
    return { head, files: files2, cleanup: () => fs.rmSync(head.scratch, { recursive: true, force: true }) };
  };
  {
    const r = await palettes(repository('app/', { [LAYOUT]: '{ "appRoot": "app" }\n', '.claude/ui-linkage.json': '{}\n' }));
    check('UI-ROOT-16 the scratch tree holds the application root: the passport of the application', r.files.includes('src/ui/base/controls/chip/design/chip.json'), r.files.join(' '));
    check('UI-ROOT-16 the files the passport points at are there', r.files.includes('src/ui/base/controls/chip/design/chip.css') && r.files.includes('src/ui/base/controls/chip/design/samples/default.html'), r.files.join(' '));
    check('UI-ROOT-16 the linkage configuration of the repository root is beside them', r.files.includes('.claude/ui-linkage.json'), r.files.join(' '));
    check('UI-ROOT-16 the look-alike of the repository root is not read', !r.files.some((f) => f.includes('stray')), r.files.join(' '));
    check('UI-ROOT-14 the fragment is still looked up in the repository', r.head.hasFragment === true, 'no fragment');
    // The palette reader started on that tree finds the element of the application and not the look-alike.
    const ids = path.join(r.head.scratch, 'elements.txt');
    fs.writeFileSync(ids, 'DS-CHIP\n');
    const script = path.join(repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
    const found = run(script, ['check-elements', '--elements', ids, '--root', r.head.tree]);
    eq('UI-ROOT-16 the palette reader finds the element of the application (exit)', 0, found.status);
    fs.writeFileSync(ids, 'DS-STRAY\n');
    const stray = run(script, ['check-elements', '--elements', ids, '--root', r.head.tree]);
    eq('UI-ROOT-16 the palette reader does not find the look-alike (exit)', 2, stray.status);
    check('UI-ROOT-16 the palette reader names the unknown element', stray.stderr.includes('DS-STRAY'), stray.stderr);
    r.cleanup();
  }
  {
    const r = await palettes(repository('', {}));
    check('UI-ROOT-14 without the layout file the passports of the repository root are read', r.files.includes('src/ui/base/controls/chip/design/chip.json'), r.files.join(' '));
    r.cleanup();
    const dot = await palettes(repository('', { [LAYOUT]: '{ "appRoot": "." }\n' }));
    check('UI-ROOT-14 the value . reads the repository root', dot.files.includes('src/ui/base/controls/chip/design/chip.json'), dot.files.join(' '));
    dot.cleanup();
  }
  for (const [what, text, needle] of [['an appRoot that leaves the repository', '{ "appRoot": "../app" }\n', 'appRoot'], ['an unknown key', '{ "root": "app" }\n', 'unknown key'], ['an empty file', '', 'not parseable JSON'], ['an appRoot the commit has no directory for', '{ "appRoot": "gone" }\n', 'no such directory']]) {
    let thrown = null;
    try { (await palettes(repository('app/', { [LAYOUT]: text }))).cleanup(); } catch (e) { thrown = e; }
    check(`UI-ROOT-15 the palette read with ${what} is a HeadError`, thrown instanceof palette.HeadError, String(thrown));
    check(`UI-ROOT-15 the palette read with ${what} names the file`, thrown !== null && thrown.message.includes(LAYOUT) && thrown.message.includes(needle), thrown && thrown.message);
  }

  finish('the tracker guards and the palette read take the application root from the layout file at the ref they read');
})().catch((e) => {
  process.stderr.write(`${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});
