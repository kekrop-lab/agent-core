'use strict';

// tests/lib/drift-config-files-cases.cjs - Task #1493: a `.claude/*.json` file that a vendored script reads as
// configuration must be project-owned for the drift guard, vendored, or declared by a layer (TOOL-TEST-17, VEN-PFILE-8).
// The list is derived from the source of the vendored scripts, never kept by hand, and the REAL guard judges it.
// Run by tests/drift-config-files.test.sh. Needs node, git, sh and a GNU sha256sum on PATH.
//   GUARD=<path>  run a mutated guard copy (mutation proof).

const caseGuard = require('./case-guard.cjs');
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const GUARD = path.resolve(process.env.GUARD || path.join(REPO, 'tooling', 'instructions-drift.sh'));
const WEAKENED = '.claude/weakened-tests.json';

// Named under .claude/ by a vendored script and deliberately in none of the three classes. A stale entry is red.
const EXCEPTIONS = {
  '.claude/version-check-cache.json': 'runtime cache of the version-check hook; bootstrap.sh git-ignores it',
  '.claude/mcp-gitlab.json': 'named only in comments as an illustrative file; no script opens it',
};
// Spellings that stand for a set of files. Each file of the set is spelled by its own name too.
const GLOBS = {
  '.claude/ui-*.json': 'the configuration files of stack/ui and its sibling layers, each declared in a layer.json',
};

// --- derivation ------------------------------------------------------------------------------------------------

const PATH_CHARS = '[A-Za-z0-9._<>{}$*-]+';
const JSON_PATH = /^\.claude\/.*\.json$/;
const ARG = '(?:\'[^\'\\n]*\'|"[^"\\n]*"|`[^`\\n]*`|[A-Za-z_$][\\w$.]*)';

const unquote = (a) => a.slice(1, -1);
const isQuoted = (a) => /^['"`]/.test(a);
// The part of a directory or file spelling from its `.claude` segment on, or null.
function under(v) {
  const m = /(^|\/)\.claude(\/|$)/.exec(v);
  return m ? v.slice(m.index + m[1].length).replace(/\/+$/, '') : null;
}

/** The top-level arguments of the call whose `(` ends just before `from`. */
function callArguments(text, from) {
  const out = [];
  let depth = 0;
  let quote = '';
  let start = from;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (depth > 0 && (c === ')' || c === ']' || c === '}')) depth--;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(start, i).trim());
      start = i + 1;
    } else if (c === ')') {
      out.push(text.slice(start, i).trim());
      return out.filter(Boolean);
    }
  }
  return [];
}

/** Every `.claude/...json` path the text spells: written whole, behind a variable, or joined from pieces. */
function spelledPaths(text) {
  const consts = new Map();
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(['"`])([^'"`\n]*)\2/g)) consts.set(m[1], m[3]);
  const segment = (a) => (isQuoted(a) ? unquote(a) : consts.has(a) ? consts.get(a) : `<${a}>`);
  const args = (list) => [...list.matchAll(new RegExp(ARG, 'g'))].map((a) => segment(a[0]));

  // A variable that holds a directory at or below .claude: JS from a literal or a join, shell from an assignment.
  const dirs = new Map();
  const keep = (name, value) => { if (under(value) !== null) dirs.set(name, under(value)); };
  for (const [name, value] of consts) keep(name, value);
  // The arguments before the `.claude` one may be any expression (`process.cwd()`); those after it name the directory.
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:path\.)?(?:join|resolve)\(/g)) {
    const parts = callArguments(text, m.index + m[0].length).map((a) => dirs.get(a) || (new RegExp(`^${ARG}$`).test(a) ? segment(a) : '<expr>'));
    const at = parts.findIndex((p) => under(p) !== null);
    if (at >= 0) keep(m[1], [under(parts[at]), ...parts.slice(at + 1)].join('/'));
  }
  for (const m of text.matchAll(/^\s*(?:local\s+|export\s+)?([A-Za-z_]\w*)=["']?([^\s"';]*\.claude[^\s"';]*)/gm)) keep(m[1], m[2]);

  let flat = text;
  for (const [name, value] of dirs) {
    flat = flat.split('${' + name + '}').join(value).replace(new RegExp(`\\$${name}(?![\\w])`, 'g'), () => value);
  }
  flat = flat.replace(/\$\{([A-Za-z_$][\w$]*)\}/g, (all, n) => (consts.has(n) ? consts.get(n) : all));

  const found = new Set();
  const add = (p) => {
    const n = p.replace(/\\+/g, '/').replace(/\/{2,}/g, '/');
    if (JSON_PATH.test(n)) found.add(n);
  };
  // Written whole. A name that goes on after `.json` (x.jsonl, x.json.tmp) is another file.
  for (const m of flat.matchAll(new RegExp(`\\.claude(?:[\\/\\\\]+${PATH_CHARS})+`, 'g'))) add(m[0].replace(/\.+$/, ''));
  // Joined: a `.claude` literal or a directory variable, then more arguments of a call or `+` pieces.
  const anchors = ['\'(?:[^\'\\n]*/)?\\.claude(?:/[^\'\\n]*)?\'', '"(?:[^"\\n]*/)?\\.claude(?:/[^"\\n]*)?"'];
  if (dirs.size) anchors.push(`(?<![\\w$])(?:${[...dirs.keys()].join('|').replace(/\$/g, '\\$')})(?![\\w$])`);
  for (const anchor of anchors) {
    for (const m of text.matchAll(new RegExp(`(${anchor})((?:\\s*[,+]\\s*${ARG})+)`, 'g'))) {
      const head = isQuoted(m[1]) ? under(unquote(m[1])) : dirs.get(m[1]);
      if (head === null || head === undefined || head.endsWith('.json')) continue; // a file takes no more pieces
      const rest = args(m[2]);
      // The pieces end at the first whole file name, or where another whole spelling starts (a list of paths).
      const pieces = [head];
      for (const s of rest) {
        if (s.includes('.claude')) break;
        pieces.push(s);
        add(pieces.join('/'));
        if (s.endsWith('.json')) break;
      }
    }
  }
  return found;
}

// --- the derivation proves itself on each form -----------------------------------------------------------------

const FORMS = [
  ["const P = '.claude/a.json';", '.claude/a.json'],
  ["path.join(root, '.claude', 'b.json')", '.claude/b.json'],
  ["const F = 'c.json';\npath.resolve(root, '.claude', F)", '.claude/c.json'],
  ["const D = path.join(root, '.claude');\nfs.readFileSync(path.join(D, 'd.json'))", '.claude/d.json'],
  // The directory joined from a call's result, or from another directory variable.
  ["const D = path.join(process.cwd(), '.claude');\nconst read = () => path.join(D, 'i.json');", '.claude/i.json'],
  ["const D = path.resolve(repoRootOf(x, ')') || x, '.claude', 'sub');\nread(path.join(D, 'j.json'))", '.claude/sub/j.json'],
  ["const D = path.join(process.cwd(), '.claude');\nconst E = path.join(D, 'deep');\nread(path.join(E, 'k.json'))", '.claude/deep/k.json'],
  ["open(root + '/.claude/' + 'e.json')", '.claude/e.json'],
  ['CONF="$TARGET/.claude"\ncat "$CONF/f.json"', '.claude/f.json'],
  ['cat "${CLAUDE_PROJECT_DIR}/.claude/sub/g.json"', '.claude/sub/g.json'],
  ["const D = '.claude';\nread(`${D}/h.json`)", '.claude/h.json'],
  ["path.join(dir, '.claude', layer, 'layer.json')", '.claude/<layer>/layer.json'],
];
for (const [source, want] of FORMS) {
  assert.ok(spelledPaths(source).has(want), `derivation misses ${want} in: ${source}; found ${[...spelledPaths(source)]}`);
}
assert.deepStrictEqual([...spelledPaths("'.claude/logs/x.jsonl' '.claude/.y.json.123.tmp'")], []);

// --- the list, from the vendored scripts -----------------------------------------------------------------------

const scripts = execFileSync('git', ['ls-files', '--', 'core', 'tooling', 'stack'], { cwd: REPO, encoding: 'utf8' })
  .split('\n').filter((f) => /\.(cjs|mjs|js|ts|sh|yml)$/.test(f));
const layers = fs.readdirSync(path.join(REPO, 'stack')).filter((n) => fs.existsSync(path.join(REPO, 'stack', n, 'layer.json')));
const spelled = new Map();
for (const f of scripts) {
  for (const p of spelledPaths(fs.readFileSync(path.join(REPO, f), 'utf8').replace(/\r\n/g, '\n'))) {
    if (!spelled.has(p)) spelled.set(p, f);
  }
}
assert.ok(spelled.has(WEAKENED), `the derivation does not find ${WEAKENED}; found: ${[...spelled.keys()]}`);
for (const [table, entries] of [['EXCEPTIONS', EXCEPTIONS], ['GLOBS', GLOBS]]) {
  for (const p of Object.keys(entries)) assert.ok(spelled.has(p), `${table} entry ${p} is stale: no vendored script names it`);
}

const vendoredLayerManifests = layers.map((n) => `.claude/stack/${n}/layer.json`);
const candidates = [];
for (const [p, from] of spelled) {
  if (p in EXCEPTIONS || p in GLOBS) continue;
  // A layer manifest spelled with the layer left open is the vendored layer.json of each layer.
  if (/^\.claude\/(stack\/)?[<$*{][^/]*\/layer\.json$/.test(p)) continue;
  assert.ok(!/[<>{}$*]/.test(p), `${from} spells ${p}: name its files in this test (GLOBS) or spell it whole`);
  candidates.push(p);
}

// --- the real guard judges it ----------------------------------------------------------------------------------

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-config-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));

function write(root, rel, text) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}
const git = (root, ...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: root, stdio: 'pipe' });

/** A consumer tree: the given layers selected, their layer.json vendored, one more vendored file. */
function consumer(name, selected) {
  const root = path.join(work, name);
  const vendored = { '.claude/vendored-one.md': 'vendored content\n' };
  for (const n of selected) {
    vendored[`.claude/stack/${n}/layer.json`] = fs.readFileSync(path.join(REPO, 'stack', n, 'layer.json'), 'utf8').replace(/\r\n/g, '\n');
  }
  const lines = Object.entries(vendored).map(([rel, text]) => {
    write(root, rel, text);
    return `${crypto.createHash('sha256').update(text).digest('hex')}  ${rel}`;
  });
  write(root, '.claude/instructions.yml', `# layers: core,tooling${selected.map((n) => `,stack/${n}`).join('')}\n${lines.join('\n')}\n`);
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  return root;
}
function guard(root) {
  const r = spawnSync('sh', [GUARD], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
// A valid config of the check, proved by the check's own reader.
const CONFIG = '{ "testFiles": ["tests/**"] }\n';
require(path.join(REPO, 'tooling', 'weakened-tests.cjs')).parseConfig(CONFIG);

// TOOL-TEST-17: core and tooling alone, untracked then committed.
let root = consumer('weakened', []);
write(root, WEAKENED, CONFIG);
let r = guard(root);
assert.strictEqual(r.status, 0, `TOOL-TEST-17 untracked ${WEAKENED}:\n${r.out}`);
git(root, 'add', '-A');
r = guard(root);
assert.strictEqual(r.status, 0, `TOOL-TEST-17 committed ${WEAKENED}:\n${r.out}`);

// The editing tools may write it: the write fence stays silent.
const fence = spawnSync(process.execPath, [path.join(REPO, 'tooling', 'hooks', 'vendored-file-write-fence.cjs')], {
  input: JSON.stringify({ tool_name: 'Write', cwd: root, tool_input: { file_path: path.join(root, WEAKENED) } }),
  env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  encoding: 'utf8',
});
assert.strictEqual(fence.status, 0, fence.stderr);
assert.strictEqual(fence.stdout, '', 'the write fence refused the project-owned file');

// Exactly that path: the same name deeper under .claude/ stays drift.
write(root, '.claude/deeper/weakened-tests.json', CONFIG);
git(root, 'add', '-A');
r = guard(root);
assert.strictEqual(r.status, 1, `a deeper file of the same name must be drift:\n${r.out}`);
assert.ok(r.out.includes('+.claude/deeper/weakened-tests.json'), r.out);
assert.ok(!r.out.includes(`+${WEAKENED}`), r.out);

// VEN-PFILE-8 and every other derived file: all layers selected, every file committed, nothing reported.
root = consumer('derived', layers);
for (const p of candidates) {
  if (!vendoredLayerManifests.includes(p)) write(root, p, '{}\n');
}
git(root, 'add', '-A', '-f');
r = guard(root);
assert.strictEqual(r.status, 0,
  `a vendored script reads a .claude JSON file that is neither project-owned for the drift guard, vendored nor declared by a layer (TOOL-TEST-17, VEN-PFILE-8):\n${r.out}`);

caseGuard.reached();
console.log(`OK: ${candidates.length} .claude JSON files named by ${scripts.length} vendored scripts pass the drift guard (${candidates.join(' ')}); ${WEAKENED} passes untracked and committed, a deeper namesake does not; the write fence allows it`);
