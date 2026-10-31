#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the write-boundary hook of the Analyst role (stack/requirements/hooks/analyst-write-boundary.cjs) and
# for where it is wired. Node-level: the hook is run as a subprocess with a PreToolUse payload on stdin against
# scratch project roots; no bootstrap run, no network.
#
#   A  the paths: allowed inside the package directory (relative, absolute, case-insensitive, nested); refused for the
#      lock, an implementation fact, code, a `..` escape, a symlink out, a sibling that only shares a prefix; the
#      refusal names the path and the package and says the lock is written by accept and implementation facts by the
#      Tech-Writer
#   A2 a linked git worktree: the root is the worktree top found from the payload cwd, not CLAUDE_PROJECT_DIR
#   B  the configuration: a missing or unreadable file, a missing requirements.path and an unusable path refuse every
#      write, naming the file and the key
#   C  what is not judged: a tool outside the file-writing set, an unparsable payload, a payload without a usable path
#   D  the wiring: the hook is the single frontmatter hook of the Analyst agent; no other agent file and no settings
#      file names it
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list.
# Needs bash and node on PATH.
#
# Usage: bash tests/requirements-analyst-hook.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/requirements/analyst.md):
#   REQ-ANL-10 — the hook reads the package path from requirements.path and refuses every write on a configuration error
#   REQ-ANL-11 — a write is allowed only inside the package; the lock and every other path are refused with a naming message
#   REQ-ANL-12 — the hook is the single block-style frontmatter entry of the Analyst agent and binds that subagent alone
#   REQ-ANL-13 — a shell command is not a file-writing tool, so it is not judged
#   REQ-ANL-23 — the project root is the git top of the payload cwd (a linked worktree included), else CLAUDE_PROJECT_DIR, else the process cwd
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/requirements-analyst-hook-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/harness.cjs" <<'JS'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const [, , repoRoot, work] = process.argv;
const HOOK = path.join(repoRoot, 'stack', 'requirements', 'hooks', 'analyst-write-boundary.cjs');
const failures = [];
const fail = (label, msg) => failures.push(`FAIL [${label}]: ${msg}`);
let cases = 0;

const CFG = (extra) => JSON.stringify(Object.assign({ docsPaths: ['docs'], lockPath: 'docs/facts.lock', requirements: { path: 'docs/requirements' } }, extra || {}));

// A fresh project root holding the given files ({ rel: text }); the default has a valid docs config.
let n = 0;
function root(files) {
  const r = path.join(work, `root${++n}`);
  for (const [rel, text] of Object.entries(files || {})) {
    fs.mkdirSync(path.dirname(path.join(r, rel)), { recursive: true });
    fs.writeFileSync(path.join(r, rel), text);
  }
  fs.mkdirSync(r, { recursive: true });
  return r;
}
const valid = () => root({ '.claude/docs-facts.json': CFG() });

// Runs the hook; returns { allowed, reason } (allowed: exit 0 and no deny output).
function run(projectDir, payload, raw) {
  const res = spawnSync(process.execPath, [HOOK], {
    input: raw !== undefined ? raw : JSON.stringify(payload),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: projectDir }),
  });
  if (res.status !== 0) return { allowed: false, reason: `exit ${res.status}: ${res.stderr}` };
  if (res.stdout.trim() === '') return { allowed: true, reason: '' };
  const out = JSON.parse(res.stdout).hookSpecificOutput;
  return { allowed: out.permissionDecision !== 'deny', reason: out.permissionDecisionReason };
}
const write = (r, file, tool) => run(r, { tool_name: tool || 'Write', tool_input: { file_path: file } });
function allows(label, res) { cases++; if (!res.allowed) fail(label, `expected allow, got deny: ${res.reason}`); }
function denies(label, res, ...fragments) {
  cases++;
  if (res.allowed) { fail(label, 'expected deny, got allow'); return; }
  for (const f of fragments) if (!res.reason.includes(f)) fail(label, `refusal lacks [${f}]: ${res.reason}`);
}

// ---- A: the paths --------------------------------------------------------------------------
{
  const r = valid();
  allows('REQ-ANL-11 a file in the package', write(r, path.join(r, 'docs', 'requirements', 'shop.md')));
  allows('REQ-ANL-11 a nested file in the package', write(r, path.join(r, 'docs', 'requirements', 'pay', 'cards.md')));
  allows('REQ-ANL-11 a relative path resolves against the project root', write(r, 'docs/requirements/shop.md'));
  allows('REQ-ANL-11 Edit and MultiEdit are judged the same way', run(r, { tool_name: 'Edit', tool_input: { file_path: 'docs/requirements/shop.md' } }));
  allows('REQ-ANL-11 a directory whose name starts with two dots is inside, not an escape', write(r, 'docs/requirements/..notes/a.md'));
  // Case follows the platform: insensitive on Windows, sensitive elsewhere (the real run), and both simulated in-process.
  const differentCase = write(r, path.join(r, 'docs', 'REQUIREMENTS', 'Shop.md'));
  if (process.platform === 'win32') allows('REQ-ANL-11 on Windows a directory in another case is the package', differentCase);
  else denies('REQ-ANL-11 on a case-sensitive platform a directory in another case is refused', differentCase, 'docs/requirements/');
  const hook = require(HOOK);
  cases += 3;
  const target = path.join(r, 'docs', 'REQUIREMENTS', 'Shop.md');
  if (hook.judge(r, target, 'linux') === null) fail('REQ-ANL-11 linux: a directory in another case is refused', 'allowed');
  if (hook.judge(r, target, 'darwin') === null) fail('REQ-ANL-11 darwin: compared exactly as well', 'allowed');
  if (hook.judge(r, target, 'win32') !== null) fail('REQ-ANL-11 win32: compared without regard to case', 'refused');
  cases += 2;
  if (hook.judge(r, path.join(r, 'docs', 'requirements', 'Shop.md'), 'linux') !== null) fail('REQ-ANL-11 linux: the exact case is allowed', 'refused');
  if (hook.judge(r, path.join(r, 'DOCS', 'facts.lock'), 'win32') === null) fail('REQ-ANL-11 win32: the lock in another case is still the lock', 'allowed');
  denies('REQ-ANL-11 the lock is refused', write(r, path.join(r, 'docs', 'facts.lock')), 'docs/facts.lock', 'docs/requirements', 'accept');
  denies('REQ-ANL-11 an implementation fact is refused, naming the Tech-Writer', write(r, path.join(r, 'docs', 'shop', 'cart.md')), 'cart.md', 'Tech-Writer');
  denies('REQ-ANL-11 code is refused', write(r, path.join(r, 'src', 'app.js')), 'src');
  denies('REQ-ANL-11 a test is refused', write(r, path.join(r, 'tests', 'a.test.js')), 'tests');
  denies('REQ-ANL-11 a path outside the project is refused', write(r, path.join(os.tmpdir(), 'analyst-other', 'x.md')), 'analyst-other');
  denies('REQ-ANL-11 a ".." segment out of the package', write(r, path.join(r, 'docs', 'requirements', '..', 'shop', 'cart.md')), 'Tech-Writer');
  denies('REQ-ANL-11 a sibling that only shares the prefix', write(r, path.join(r, 'docs', 'requirements-extra', 'x.md')), 'requirements-extra');
  denies('REQ-ANL-11 the package directory itself is not a file', write(r, path.join(r, 'docs')), 'docs');
  denies('REQ-ANL-11 the project root itself', write(r, r));
  denies('REQ-ANL-11 the refusal names the package directory', write(r, path.join(r, 'README.md')), 'docs/requirements/');
  denies('REQ-ANL-11 the config itself is not writable', write(r, path.join(r, '.claude', 'docs-facts.json')), 'docs-facts.json');
}
{
  // A package that covers the lock's directory: the lock stays refused by its own path.
  const r = root({ '.claude/docs-facts.json': CFG({ requirements: { path: 'docs' } }) });
  allows('REQ-ANL-11 a file in a package that is the docs directory', write(r, 'docs/shop.md'));
  denies('REQ-ANL-11 the lock is refused even inside the package directory', write(r, 'docs/facts.lock'), 'accept');
}
{
  // The config key lockPath moves the refused lock.
  const r = root({ '.claude/docs-facts.json': CFG({ lockPath: 'docs/requirements/x.lock' }) });
  denies('REQ-ANL-11 a configured lock path inside the package is refused', write(r, 'docs/requirements/x.lock'), 'accept');
  allows('REQ-ANL-11 and the default lock name is then an ordinary package file', write(r, 'docs/requirements/facts.lock'));
}
{
  // A symlink inside the package that points at code must not carry a write out.
  const r = root({ '.claude/docs-facts.json': CFG(), 'src/keep.ts': 'x', 'docs/requirements/keep.md': 'x' });
  let linked = true;
  try { fs.symlinkSync(path.join(r, 'src'), path.join(r, 'docs', 'requirements', 'link'), 'dir'); } catch (e) { linked = false; if (process.platform !== 'win32') fail('symlink setup', e.message); }
  if (linked) {
    denies('REQ-ANL-11 a symlink out of the package is followed', write(r, path.join(r, 'docs', 'requirements', 'link', 'new.ts')), 'Tech-Writer');
    allows('REQ-ANL-11 a real file in the package beside the link', write(r, path.join(r, 'docs', 'requirements', 'keep.md')));
  }
}

// ---- A2: a role dispatched into a linked worktree (CLAUDE_PROJECT_DIR is the MAIN checkout) -------------------
{
  const git = (cwd, ...args) => {
    const res = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    if (res.status !== 0) fail('worktree setup', `git ${args.join(' ')}: ${res.stderr}`);
  };
  const main = root({ '.claude/docs-facts.json': CFG(), 'README.md': 'x' });
  const wt = path.join(work, 'linked-wt');
  git(main, 'init', '-q');
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'init');
  git(main, 'worktree', 'add', '-q', wt, '-b', 'wt-branch');
  fs.mkdirSync(path.join(wt, 'docs', 'requirements'), { recursive: true });
  const inWt = (cwd, file) => run(main, { tool_name: 'Write', cwd, tool_input: { file_path: file } });
  allows('REQ-ANL-23 worktree: the package of the worktree is allowed', inWt(wt, path.join(wt, 'docs', 'requirements', 'shop.md')));
  allows('REQ-ANL-23 worktree: a relative path resolves against the worktree top', inWt(wt, 'docs/requirements/shop.md'));
  allows('REQ-ANL-23 worktree: cwd in a subdirectory still roots at the worktree top', inWt(path.join(wt, 'docs', 'requirements'), path.join(wt, 'docs', 'requirements', 'shop.md')));
  denies('REQ-ANL-23 worktree: outside the package of the worktree is refused', inWt(wt, path.join(wt, 'src', 'app.js')), 'src');
  denies('REQ-ANL-23 worktree: the package of the main checkout is refused', inWt(wt, path.join(main, 'docs', 'requirements', 'shop.md')), 'docs/requirements/');
  denies('REQ-ANL-23 worktree: the root is never derived from the target', inWt(path.join(wt, 'docs'), path.join(main, 'docs', 'requirements', 'shop.md')), 'docs/requirements/');
}

// ---- B: the configuration --------------------------------------------------------------------
const badConfigs = [
  ['docs-facts.json missing', {}, 'docs-facts.json'],
  ['docs-facts.json not JSON', { '.claude/docs-facts.json': '{ nope' }, 'docs-facts.json'],
  ['docs-facts.json not an object', { '.claude/docs-facts.json': '[]' }, 'docs-facts.json'],
  ['requirements key missing', { '.claude/docs-facts.json': '{"docsPaths":["docs"]}' }, 'requirements.path'],
  ['requirements not an object', { '.claude/docs-facts.json': '{"requirements": "docs/requirements"}' }, 'requirements'],
  ['requirements without path', { '.claude/docs-facts.json': '{"requirements": {}}' }, 'requirements'],
  ['path not a string', { '.claude/docs-facts.json': '{"requirements": {"path": 7}}' }, 'requirements.path'],
  ['path empty', { '.claude/docs-facts.json': '{"requirements": {"path": " "}}' }, 'requirements.path'],
  ['path absolute', { '.claude/docs-facts.json': '{"requirements": {"path": "/etc"}}' }, 'requirements.path'],
  ['path with a drive letter', { '.claude/docs-facts.json': '{"requirements": {"path": "C:/x"}}' }, 'requirements.path'],
  ['path leaves the repository', { '.claude/docs-facts.json': '{"requirements": {"path": "../x"}}' }, 'requirements.path'],
  ['path is ".."', { '.claude/docs-facts.json': '{"requirements": {"path": ".."}}' }, 'requirements.path'],
  ['path is the repository root', { '.claude/docs-facts.json': '{"requirements": {"path": "."}}' }, 'requirements.path'],
  ['path is "./" (the repository root)', { '.claude/docs-facts.json': '{"requirements": {"path": "./"}}' }, 'requirements.path'],
  ['path with a backslash', { '.claude/docs-facts.json': '{"requirements": {"path": "docs\\\\requirements"}}' }, 'requirements.path'],
  ['lockPath not a string', { '.claude/docs-facts.json': '{"lockPath": 3, "requirements": {"path": "docs/requirements"}}' }, 'lockPath'],
];
for (const [label, files, fragment] of badConfigs) {
  const r = root(files);
  // A path a valid configuration would allow: an invalid one must refuse it all the same.
  denies(`REQ-ANL-10 ${label}: a package path is refused`, write(r, path.join(r, 'docs', 'requirements', 'shop.md')), fragment, 'Every write is refused');
  denies(`REQ-ANL-10 ${label}: any other path is refused`, write(r, path.join(r, 'src', 'a.ts')), fragment);
}
{
  // A directory where the file should be: existing but unreadable.
  denies('REQ-ANL-10 a configuration that is a directory is unreadable', run(root({ '.claude/docs-facts.json/x': '' }), { tool_name: 'Write', tool_input: { file_path: 'docs/requirements/a.md' } }), 'docs-facts.json');
}

// ---- C: what is not judged ---------------------------------------------------------------------
{
  const r = root({ '.claude/docs-facts.json': '{ nope' });
  const code = path.join(r, 'src', 'app.js');
  allows('REQ-ANL-13 a shell command is not judged', run(r, { tool_name: 'Bash', tool_input: { command: `echo x > ${code}` } }));
  allows('REQ-ANL-11 a read tool is not judged', run(r, { tool_name: 'Read', tool_input: { file_path: code } }));
  allows('REQ-ANL-11 an unparsable payload is not judged', run(r, null, 'not json'));
  allows('REQ-ANL-11 an empty payload is not judged', run(r, null, ''));
  allows('REQ-ANL-11 a null payload is not judged', run(r, null, 'null'));
  allows('REQ-ANL-11 a payload without tool_input is not judged', run(r, { tool_name: 'Write' }));
  allows('REQ-ANL-11 a tool_input that is not an object is not judged', run(r, { tool_name: 'Write', tool_input: 'x' }));
  allows('REQ-ANL-11 a call without a path is not judged', run(r, { tool_name: 'Write', tool_input: { content: 'x' } }));
  allows('REQ-ANL-11 an empty path is not judged', run(r, { tool_name: 'Write', tool_input: { file_path: '' } }));
}
{
  const r = valid();
  const code = path.join(r, 'src', 'app.js');
  for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    denies(`REQ-ANL-11 ${tool} is judged`, run(r, { tool_name: tool, tool_input: { file_path: code } }), 'src');
  }
  denies('REQ-ANL-11 NotebookEdit is judged by its notebook path', run(r, { tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(r, 'src', 'n.ipynb') } }), 'n.ipynb');
  allows('REQ-ANL-11 NotebookEdit inside the package', run(r, { tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(r, 'docs', 'requirements', 'n.ipynb') } }));
  // The root is the git top of the payload cwd (the cwd itself when it has no .git ancestor); a payload without a cwd
  // falls back to CLAUDE_PROJECT_DIR, then the process cwd.
  const viaCwd = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: 'Write', cwd: r, tool_input: { file_path: 'src/app.js' } }),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: '' }),
  });
  cases++;
  if (!viaCwd.stdout.includes('"deny"')) fail('REQ-ANL-11 the payload cwd is the project root', viaCwd.stdout);
  const viaProc = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'docs/requirements/a.md' } }),
    encoding: 'utf8', cwd: r,
    env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: '' }),
  });
  cases++;
  if (viaProc.status !== 0 || viaProc.stdout !== '') fail('REQ-ANL-11 the process cwd is the project root', viaProc.stdout);
}

// ---- D: the wiring -----------------------------------------------------------------------------
const roles = require(path.join(repoRoot, 'tooling', 'layer-roles.cjs'));
const layerDir = path.join(repoRoot, 'stack', 'requirements');
const manifest = JSON.parse(fs.readFileSync(path.join(layerDir, 'layer.json'), 'utf8'));
const entry = manifest.roles.find((e) => e.name === 'analyst');
cases++;
if (!entry || entry.hook !== 'hooks/analyst-write-boundary.cjs') fail('REQ-ANL-12 the manifest names the hook', JSON.stringify(entry));
const agentText = fs.readFileSync(path.join(layerDir, entry.agent), 'utf8');
const items = roles.frontmatterPreToolUse(agentText);
cases++;
if (items.length !== 1 || items[0].matcher !== 'Write|Edit|MultiEdit|NotebookEdit') fail('REQ-ANL-12 one block-style entry on the file-writing tools', JSON.stringify(items));
cases++;
if (!items[0].commands.every((c) => c.includes('analyst-write-boundary.cjs'))) fail('REQ-ANL-12 the entry runs the hook', JSON.stringify(items));
const mentions = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === 'worktrees') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!/\.(md|json|yml|yaml|cjs|sh)$/.test(e.name)) continue;
    if (/analyst-write-boundary/.test(fs.readFileSync(p, 'utf8'))) mentions.push(path.relative(repoRoot, p).split(path.sep).join('/'));
  }
}
for (const d of ['core', '.claude', 'tooling', 'stack']) walk(path.join(repoRoot, d));
const allowed = ['stack/requirements/roles/analyst/agent.md', 'stack/requirements/layer.json', 'stack/requirements/hooks/analyst-write-boundary.cjs'];
const stray = mentions.filter((m) => !allowed.includes(m) && !m.startsWith('stack/requirements/roles/analyst/') );
cases++;
if (stray.length) fail('REQ-ANL-12 no other agent file, settings file or installer step names the hook', JSON.stringify(stray));

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`${cases} cases`);
JS

OUT="$(node "$WORK_DIR/harness.cjs" "$REPO_ROOT" "$WORK_DIR" 2>&1)" && RC=0 || RC=$?
if [ "$RC" -ne 0 ]; then
  echo "$OUT"
  echo "FAIL: requirements-analyst-hook.test.sh"
  exit 1
fi
echo "OK: requirements-analyst-hook.test.sh -- $OUT (REQ-ANL-10, REQ-ANL-11, REQ-ANL-12, REQ-ANL-13, REQ-ANL-23)"
