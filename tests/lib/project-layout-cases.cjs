'use strict';
// Cases of tests/project-layout.test.sh: the shared reader tooling/project-layout.cjs, driven as a library
// and through its command line, against throwaway directory trees under the OS temp directory.
//
// Docs facts (docs/tooling/app-root.md) checked here, by ID: TOOL-ROOT-1, TOOL-ROOT-3, TOOL-ROOT-4,
// TOOL-ROOT-5, TOOL-ROOT-6, TOOL-ROOT-7, TOOL-ROOT-8, TOOL-ROOT-9, TOOL-ROOT-10, TOOL-ROOT-16 (the guard equality property; the drift guard half of
// TOOL-ROOT-11, -15 and -16 is in the shell file itself).

const { reached } = require('./case-guard.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const MODULE = path.join(REPO_ROOT, 'tooling', 'project-layout.cjs');
const layout = require(MODULE);

const failures = [];
let checks = 0;
function eq(label, expected, actual) {
  checks++;
  if (expected !== actual) failures.push(`FAIL [${label}]:\n  expected [${expected}]\n  got      [${actual}]`);
}
function throwsWith(label, fn, needles) {
  checks++;
  try {
    fn();
  } catch (e) {
    if (!(e instanceof layout.LayoutError)) { failures.push(`FAIL [${label}]: threw ${e && e.name}: ${e && e.message}, not a LayoutError`); return; }
    for (const n of needles) {
      if (!e.message.includes(n)) failures.push(`FAIL [${label}]: message lacks [${n}]: ${e.message}`);
    }
    return;
  }
  failures.push(`FAIL [${label}]: did not throw`);
}

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'project-layout-'));
process.on('exit', () => { fs.rmSync(WORK, { recursive: true, force: true }); });

function mk(rel, content) {
  const p = path.join(WORK, rel);
  if (content === undefined) { fs.mkdirSync(p, { recursive: true }); return p; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
}
function cli(args, cwd) {
  const r = spawnSync(process.execPath, [MODULE, ...args], { encoding: 'utf8', cwd });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

// --- TOOL-ROOT-1: the one key, and three spellings of the repository root.
eq('ROOT-1: an empty object is the repository root', '.', layout.parseLayout('{}'));
eq('ROOT-1: appRoot "." is the repository root', '.', layout.parseLayout('{ "appRoot": "." }'));
eq('ROOT-1: appRoot "app"', 'app', layout.parseLayout('{ "appRoot": "app" }'));
eq('ROOT-1: CRLF and any spacing are plain JSON whitespace', 'app', layout.parseLayout('{\r\n  "appRoot"  :\r\n "app"\r\n}\r\n'));
eq('ROOT-1: the file path is below the repository root', '.claude/project-layout.json', layout.LAYOUT_FILE);

// --- TOOL-ROOT-3: a bad file is an error naming the file, the key and the fix.
const FILE = '.claude/project-layout.json';
const badFiles = {
  'empty file': ['', [FILE, 'JSON']],
  'blank file': ['  \n', [FILE, 'JSON']],
  'truncated JSON': ['{', [FILE, 'JSON']],
  'array top level': ['[]', [FILE, 'object']],
  'null top level': ['null', [FILE, 'object']],
  'string top level': ['"app"', [FILE, 'object']],
  'unknown key': ['{ "appRoots": "app" }', [FILE, 'appRoots', 'remove']],
  'unknown key next to the known one': ['{ "appRoot": "app", "x": 1 }', [FILE, '"x"', 'remove']],
  'number value': ['{ "appRoot": 1 }', [FILE, 'appRoot', 'string']],
  'null value': ['{ "appRoot": null }', [FILE, 'appRoot', 'string']],
  'list value': ['{ "appRoot": ["a", "b"] }', [FILE, 'appRoot', 'string']],
  'object value': ['{ "appRoot": {} }', [FILE, 'appRoot', 'string']],
  'escaped slash in the value': ['{"appRoot":"app\\/web"}', [FILE, 'backslash', 'appRoot']],
  'unicode escape in the value': ['{"appRoot":"ap\\u0070"}', [FILE, 'backslash', 'appRoot']],
  'backslash in an unused key': ['{"appRoot":"app","a\\\\b":1}', [FILE, 'backslash']],
  'repeated key': ['{"appRoot":"a","appRoot":"b"}', [FILE, 'appRoot', 'more than once']],
  'repeated key with spacing': ['{ "appRoot" : "a" ,\n "appRoot"\n:\n"b" }', [FILE, 'appRoot', 'more than once']],
};
for (const [name, [text, needles]] of Object.entries(badFiles)) {
  throwsWith(`ROOT-3: parseLayout refuses ${name}`, () => layout.parseLayout(text), needles);
}
{
  // The reader raises the error to its caller instead of falling back to the repository root.
  const dir = mk('bad-file/.claude/project-layout.json', '{ "appRoot": 1 }');
  const start = path.dirname(path.dirname(dir));
  throwsWith('ROOT-3: resolve raises on a bad file', () => layout.resolve(start), [FILE, 'appRoot']);
  const r = cli(['value', '--from', start]);
  eq('ROOT-3: the command line exits 1', 1, r.code);
  eq('ROOT-3: the command line prints nothing on stdout', '', r.out);
  eq('ROOT-3: the command line names the file on stderr', true, r.err.startsWith('ERROR: ') && r.err.includes(FILE));
}

// --- TOOL-ROOT-4: the form of a value.
for (const ok of ['app', 'apps/web', 'my-app_2', '.', 'a.b', 'docsx', 'app/docs', '.github', 'a..b', '.hidden/x']) {
  eq(`ROOT-4: accepted ${JSON.stringify(ok)}`, ok, layout.parseLayout(JSON.stringify({ appRoot: ok })));
}
for (const bad of ['', '/app', 'app/', './app', 'a//b', 'a/../b', '..', 'app\\web', 'my app', 'a$b', "a'b", 'a/./b', 'ä', 'docs.', 'app.', 'app./x', '...', 'a/b.']) {
  throwsWith(`ROOT-4: refused ${JSON.stringify(bad)}`, () => layout.parseLayout(JSON.stringify({ appRoot: bad })), bad.includes('\\') ? [FILE, 'appRoot', 'backslash'] : [FILE, 'appRoot', JSON.stringify(bad)]);
}

// --- TOOL-ROOT-5: .claude and docs, and anything below them, stay in the repository root.
for (const bad of ['.claude', '.claude/x', 'docs', 'docs/app', 'Docs', 'DOCS/x', '.CLAUDE/y', '.git', '.git/x', '.GIT/y']) {
  throwsWith(`ROOT-5: refused ${JSON.stringify(bad)}`, () => layout.parseLayout(JSON.stringify({ appRoot: bad })), [FILE, 'appRoot', JSON.stringify(bad)]);
}

// --- TOOL-ROOT-16 as a property: every layout text is either refused by the module or gives the same value in the
// module and in the drift guard. The guard is the REAL tooling/instructions-drift.sh run in a throwaway git repository
// whose manifest records the module's value; agreement means exit 0 (check 3 is the last check, so 0 proves it).
{
  const GUARD = path.join(REPO_ROOT, 'tooling', 'instructions-drift.sh');
  const git = (cwd, ...args) => spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  let n = 0;
  const guardSays = (text, recorded) => {
    const dir = mk(`prop-${++n}`);
    mk(`prop-${n}/.claude/vendored.md`, 'vendored\n');
    const hash = require('crypto').createHash('sha256').update('vendored\n').digest('hex');
    const lines = ['# fixture', '# layers: core,tooling'];
    if (recorded !== '.') lines.push(`# app-root: ${recorded}`);
    lines.push(`${hash}  .claude/vendored.md`);
    mk(`prop-${n}/.claude/instructions.yml`, lines.join('\n') + '\n');
    fs.writeFileSync(path.join(dir, '.claude', 'project-layout.json'), text);
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'fixture');
    const r = spawnSync('sh', [GUARD], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
  };
  const table = {
    'plain': '{"appRoot":"app"}',
    'CRLF': '{\r\n  "appRoot": "app"\r\n}\r\n',
    'CRLF, key and value on different lines': '{\r\n  "appRoot"\r\n  :\r\n  "apps/web"\r\n}\r\n',
    'spacing and tabs': '{\t"appRoot"  \t:   \t"app"  }',
    'key and value on different lines': '{\n"appRoot"\n:\n"app"\n}',
    'a byte order mark': '\uFEFF{"appRoot":"app"}',
    'a byte order mark and CRLF': '\uFEFF{\r\n"appRoot": "app"\r\n}',
    'the value holds the word appRoot': '{"appRoot":"appRoot"}',
    'the value holds the word appRoot, spaced': '{ "appRoot" : "appRoot" }',
    'the value is a path below a folder named appRoot': '{"appRoot":"appRoot/app"}',
    'the root spelled "."': '{"appRoot":"."}',
    'an empty object': '{}',
    'an escaped slash': '{"appRoot":"app\\/web"}',
    'a unicode escape': '{"appRoot":"ap\\u0070"}',
    'a repeated key': '{"appRoot":"a","appRoot":"b"}',
    'a repeated key, last one empty': '{"appRoot":"a","appRoot":"."}',
    'a nested key and the real one': '{"x":{"appRoot":"b"},"appRoot":"a"}',
    'the key in an unknown key\'s string': '{"x":"\\"appRoot\\":\\"b\\"","appRoot":"a"}',
    'a non-string value': '{"appRoot":5}',
    'an empty file': '',
    'a trailing comma': '{"appRoot":"app",}',
    'a trailing blank lines and spaces': '{"appRoot":"app"}\n\n  \n',
  };
  for (const [name, text] of Object.entries(table)) {
    let value = null;
    try { value = layout.parseLayout(text); } catch (e) { if (!(e instanceof layout.LayoutError)) throw e; }
    if (value === null) { eq(`ROOT-16: ${name}: refused by the module (no guard run needed)`, true, true); continue; }
    const g = guardSays(text, value);
    eq(`ROOT-16: ${name}: the guard reads the module's value ${JSON.stringify(value)} (exit code)`, 0, g.code);
    if (g.code !== 0) failures.push(g.out);
  }
  // The guard is not blind: a different recorded value is still red for an accepted text.
  eq('ROOT-16: the property check can fail (a wrong recorded value is red)', 1, guardSays('{"appRoot":"app"}', 'other').code);
}

// --- A repository tree used by the cases below: .git marks the work tree, the layout file names `app`.
const REPO = mk('repo');
mk('repo/.git');
mk('repo/.claude/project-layout.json', '{ "appRoot": "app" }');
mk('repo/app/src/deep');
mk('repo/docs');
mk('repo/infra');

// --- TOOL-ROOT-8: started in the repository root.
{
  const r = layout.resolve(REPO);
  eq('ROOT-8: repoRoot is the starting directory', REPO, r.repoRoot);
  eq('ROOT-8: appRoot is its app subdirectory', path.join(REPO, 'app'), r.appRoot);
  eq('ROOT-8: value', 'app', r.value);
}

// --- TOOL-ROOT-9: started in the application root, below it or in another folder of the work tree.
for (const start of ['app', 'app/src', 'app/src/deep', 'docs', 'infra']) {
  const r = layout.resolve(path.join(REPO, start));
  eq(`ROOT-9: from ${start} the repository root`, REPO, r.repoRoot);
  eq(`ROOT-9: from ${start} the application root`, path.join(REPO, 'app'), r.appRoot);
}
{
  eq('ROOT-9: the command line prints the application root', path.join(REPO, 'app'), cli(['app-root'], path.join(REPO, 'app', 'src')).out.trim());
  eq('ROOT-9: the command line prints the repository root', REPO, cli(['repo-root', '--from', path.join(REPO, 'infra')]).out.trim());
  eq('ROOT-9: the command line prints the value', 'app', cli(['value', '--from', path.join(REPO, 'app')]).out.trim());
  eq('ROOT-9: the command line value is one line', 'app\n', cli(['value', '--from', REPO]).out);
}

// --- TOOL-ROOT-6: the directory must exist for the reader; the file-only check does not look.
{
  const root = mk('missing/.git');
  mk('missing/.claude/project-layout.json', '{ "appRoot": "nope" }');
  const start = path.dirname(root);
  throwsWith('ROOT-6: a missing application directory', () => layout.resolve(start), [path.join(start, 'nope'), FILE, 'create']);
  const f = cli(['value', '--file', path.join(start, '.claude', 'project-layout.json')]);
  eq('ROOT-6: the form-only command line does not test the directory', 'nope\n', f.out);
  eq('ROOT-6: the form-only command line exits 0', 0, f.code);
  mk('missing/nope', 'a file, not a directory');
  throwsWith('ROOT-6: an application root that is a file', () => layout.resolve(start), [path.join(start, 'nope'), FILE]);
  const bad = mk('bad-form/.claude/project-layout.json', '{ "appRoot": "/x" }');
  const g = cli(['value', '--file', bad]);
  eq('ROOT-6: the form-only command line refuses a bad form with exit 1', 1, g.code);
  eq('ROOT-6: an absent file is the repository root for the form-only command line', '.\n', cli(['value', '--file', path.join(WORK, 'no-such', 'project-layout.json')]).out);
}

// --- TOOL-ROOT-10: without a root-naming file the starting directory is returned unchanged.
{
  const plain = mk('plain/sub/dir');
  const r = layout.resolve(plain);
  eq('ROOT-10: no file, repoRoot is the starting directory', plain, r.repoRoot);
  eq('ROOT-10: no file, appRoot is the starting directory', plain, r.appRoot);
  eq('ROOT-10: no file, value', '.', r.value);

  mk('dot/.git');
  mk('dot/.claude/project-layout.json', '{ "appRoot": "." }');
  mk('dot/sub/deeper');
  const sub = path.join(WORK, 'dot', 'sub', 'deeper');
  const d = layout.resolve(sub);
  eq('ROOT-10: "." returns the starting directory for the repository root, wherever it is', sub, d.repoRoot);
  eq('ROOT-10: "." returns the starting directory for the application root', sub, d.appRoot);

  mk('nokey/.git');
  mk('nokey/.claude/project-layout.json', '{}');
  eq('ROOT-10: an absent key is the same', path.join(WORK, 'nokey'), layout.resolve(path.join(WORK, 'nokey')).appRoot);

  // A layout file above the work tree is never read: the search stops at the first directory with .git.
  mk('outer/.claude/project-layout.json', '{ "appRoot": "zzz" }');
  mk('outer/checkout/.git');
  mk('outer/checkout/inner');
  const inner = path.join(WORK, 'outer', 'checkout', 'inner');
  const o = layout.resolve(inner);
  eq('ROOT-10: a file above the work tree is not read (repoRoot)', inner, o.repoRoot);
  eq('ROOT-10: a file above the work tree is not read (appRoot)', inner, o.appRoot);

  // With no .git ancestor only the starting directory is examined.
  mk('nogit/.claude/project-layout.json', '{ "appRoot": "app" }');
  mk('nogit/app');
  mk('nogit/below');
  const below = path.join(WORK, 'nogit', 'below');
  eq('ROOT-10: with no .git ancestor an ancestor file is not looked at', below, layout.resolve(below).appRoot);
  eq('ROOT-10: with no .git ancestor the starting directory itself is examined', path.join(WORK, 'nogit', 'app'), layout.resolve(path.join(WORK, 'nogit')).appRoot);

  // .git as a file (a linked worktree) marks the work tree too.
  mk('wt/.git', 'gitdir: elsewhere\n');
  mk('wt/.claude/project-layout.json', '{ "appRoot": "app" }');
  mk('wt/app/x');
  eq('ROOT-10: a .git file marks the work tree', path.join(WORK, 'wt'), layout.resolve(path.join(WORK, 'wt', 'app', 'x')).repoRoot);
}

// --- TOOL-ROOT-7: one module under tooling/, required by the same relative path from stack/<layer>/tooling/.
{
  mk('tree/tooling/project-layout.cjs', fs.readFileSync(MODULE, 'utf8'));
  mk('tree/.git');
  mk('tree/.claude/project-layout.json', '{ "appRoot": "app" }');
  mk('tree/app');
  const user = mk('tree/stack/somelayer/tooling/use.cjs', "const l = require('../../../tooling/project-layout.cjs');\nprocess.stdout.write(l.resolve(process.cwd()).appRoot);\n");
  const r = spawnSync(process.execPath, [user], { encoding: 'utf8', cwd: path.join(WORK, 'tree', 'app') });
  eq('ROOT-7: the relative require from stack/<layer>/tooling resolves', path.join(WORK, 'tree', 'app'), r.stdout);
  // The vendored copy lies at .claude/tooling/ and a layer script at .claude/stack/<layer>/tooling/: the same relative path.
  mk('tree2/.claude/tooling/project-layout.cjs', fs.readFileSync(MODULE, 'utf8'));
  const user2 = mk('tree2/.claude/stack/somelayer/tooling/use.cjs', "const l = require('../../../tooling/project-layout.cjs');\nprocess.stdout.write(l.LAYOUT_FILE);\n");
  eq('ROOT-7: the same relative require resolves in a consumer', '.claude/project-layout.json', spawnSync(process.execPath, [user2], { encoding: 'utf8' }).stdout);

  // No other node script parses the file.
  const offenders = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
      if (!e.name.endsWith('.cjs') || p === MODULE) continue;
      const text = fs.readFileSync(p, 'utf8');
      if (text.includes('project-layout.json') && /JSON\.parse/.test(text)) offenders.push(path.relative(REPO_ROOT, p));
    }
  };
  walk(path.join(REPO_ROOT, 'tooling'));
  walk(path.join(REPO_ROOT, 'stack'));
  eq('ROOT-7: no other node script under tooling/ or stack/ parses the layout file', '', offenders.join(','));
}

if (failures.length > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write(`FAIL: ${failures.length} of ${checks} checks failed\n`);
  process.exit(1);
}
reached();
process.stdout.write(`OK: project-layout reader: ${checks} checks (value form, bad files, directory check, start in root / app root / elsewhere, search ceiling, shared require path)\n`);
