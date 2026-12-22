#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the write-boundary hook of the Designer role (stack/ui/hooks/designer-write-boundary.cjs) and
# for where it is wired. Node-level: the hook is run as a subprocess with a PreToolUse payload on stdin
# against scratch project roots; no bootstrap run, no network.
#
#   A  the paths: allowed inside the style layer, the design directory (default and configured) and the design
#      subfolder of an entity folder, recognised by the path alone in each of the five shapes with nothing on disk;
#      refused for a component logic path, a `..` escape, a symlink out, a sibling that only shares a prefix, a
#      path of no shape; case-insensitive; the refusal names the path and the allowed set and says component
#      logic belongs to the Coder; no key of .claude/ui-linkage.json is read (an absent, unreadable or invalid
#      file, or one with the old palette and screenStyles keys, changes nothing)
#   A2 a linked git worktree: the root is the worktree top found from the payload cwd, not CLAUDE_PROJECT_DIR
#   B  the configuration: an unreadable file, an unknown key or a value of the wrong type refuses every
#      write, naming the file and the key
#   C  what is not judged: a tool outside the file-writing set, an unparsable payload, a payload without a
#      usable path
#   D  the wiring: the hook is the single frontmatter hook of the Designer agent, no other agent file, no
#      settings file and no installer step names it, so no other role's write is ever seen by it
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list.
# Needs bash and node on PATH.
#
# Usage: bash tests/ui-designer-hook.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/ui/designer.md, docs/ui/entities.md):
#   UI-DSG-5 — the hook reads `styleLayer`/`designDir` from .claude/ui-design.json; the design subfolder of
#              every entity folder is allowed too; an invalid configuration refuses every write
#   UI-DSG-6 — a write is allowed only inside the style layer, the design directory or the design subfolder
#              of an entity folder, recognised by the path alone
#   UI-DSG-46 — the hook reads no key of .claude/ui-linkage.json
#   UI-ENT-2 — the five shapes of an entity folder path
#   UI-DSG-7 — every other write is refused with a message naming the path and the allowed set; a tool or
#              payload outside the file-writing set is not judged
#   UI-DSG-8 — the hook is the single block-style frontmatter entry of the Designer agent and binds that
#              subagent alone
#   UI-DSG-9 — a shell command is not a file-writing tool, so it is not fenced
#   UI-DSG-35 — the project root is the git top of the payload cwd (a linked worktree included), else CLAUDE_PROJECT_DIR, else the process cwd
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-designer-hook-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/harness.cjs" <<'JS'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const [, , repoRoot, work] = process.argv;
const HOOK = path.join(repoRoot, 'stack', 'ui', 'hooks', 'designer-write-boundary.cjs');
const failures = [];
const fail = (label, msg) => failures.push(`FAIL [${label}]: ${msg}`);
let cases = 0;

// A fresh project root holding the given files ({ rel: text }).
let n = 0;
function root(files) {
  const r = path.join(work, `root${++n}`);
  for (const [rel, text] of Object.entries(files || {})) {
    fs.mkdirSync(path.dirname(path.join(r, rel)), { recursive: true });
    fs.writeFileSync(path.join(r, rel), text);
  }
  // A git entry, as every real project has: the roots lie below the temporary directory, whose scratch allowance
  // would otherwise open every path of them.
  fs.mkdirSync(path.join(r, '.git'), { recursive: true });
  return r;
}

// Runs the hook; returns { allowed, reason } (allowed: exit 0 and no deny output).
function run(projectDir, payload, raw, hook) {
  const res = spawnSync(process.execPath, [hook || HOOK], {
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
  const r = root({});
  allows('UI-DSG-6 default design directory', write(r, path.join(r, 'design', 'login', 'index.html')));
  allows('UI-DSG-6 a relative path resolves against the project root', write(r, 'design/login/a.css'));
  allows('UI-DSG-6 a directory whose name starts with two dots is inside, not an escape', write(r, 'design/..shots/a.png'));
  allows('UI-DSG-6 the path is case-insensitive', write(r, path.join(r, 'DESIGN', 'Login', 'A.html')));
  denies('UI-DSG-7 a component logic path', write(r, path.join(r, 'src', 'field.ts')), 'src', 'design', 'Coder');
  denies('UI-DSG-7 a path outside the project', write(r, path.join(os.homedir(), 'ui-designer-other', 'x.css')), 'ui-designer-other');
  denies('UI-DSG-7 a ".." segment out of the design directory', write(r, path.join(r, 'design', '..', 'src', 'field.ts')), 'Coder');
  denies('UI-DSG-7 a sibling that only shares the prefix', write(r, path.join(r, 'design2', 'x.html')), 'design2');
  denies('UI-DSG-7 the project root itself', write(r, r));
  denies('UI-DSG-7 a project file such as a document', write(r, path.join(r, 'README.md')), 'README.md');
  // The refusal lists the whole allowed set.
  const d = write(r, path.join(r, 'src', 'x.ts'));
  denies('UI-DSG-7 the refusal names the allowed set', d, 'design, <entity folder>/design');
}
{
  // UI-DSG-6, UI-ENT-2: the design subfolder of an entity folder is writable, recognised by the path alone, in each of
  // the five shapes and with nothing on disk yet (the first file of a new entity has no passport).
  const r = root({});
  const entityFolders = [
    ['a base element', 'src/ui/base/inputs/text-field'],
    ['a block of the palette', 'src/ui/blocks/forms/login-form'],
    ['a block of a feature', 'src/features/orders/blocks/order-row'],
    ['a screen', 'src/features/orders/screens/order-list'],
    ['a layout', 'src/app/layouts/main'],
  ];
  for (const [what, folder] of entityFolders) {
    allows(`UI-DSG-6 UI-ENT-2 the passport of ${what}, not yet on disk`, write(r, `${folder}/design/${path.posix.basename(folder)}.json`));
    allows(`UI-DSG-6 UI-ENT-2 a sample of ${what}`, write(r, path.join(r, ...folder.split('/'), 'design', 'samples', 'default.html')));
    allows(`UI-DSG-6 UI-ENT-2 a baseline of ${what}`, write(r, `${folder}/design/baselines/default.png`));
    // UI-DSG-40: the stylesheet of an entity is the Designer's, in each of the five shapes, with no styleLayer entry covering it
    allows(`UI-DSG-40 UI-DSG-5 the stylesheet of ${what}`, write(r, `${folder}/design/${path.posix.basename(folder)}.css`));
    denies(`UI-DSG-6 the code of ${what} next to its design subfolder stays the Coder's`, write(r, `${folder}/${path.posix.basename(folder)}.ts`), 'Coder');
    denies(`UI-DSG-6 a folder that only shares the prefix of the design subfolder of ${what}`, write(r, `${folder}/design2/a.css`), 'Coder');
  }
  allows('UI-DSG-6 the entity path is matched case-insensitively', write(r, 'SRC/UI/BASE/INPUTS/TEXT-FIELD/DESIGN/TEXT-FIELD.JSON'));
  denies('UI-DSG-6 UI-ENT-2 a group folder is not an entity folder: design directly in a group', write(r, 'src/ui/base/inputs/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 a folder under src/ui that is neither base nor blocks matches no shape', write(r, 'src/ui/inputs/text-field/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 the old pages folder of a feature matches no shape', write(r, 'src/features/orders/pages/list/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 a screen one level too deep matches no shape', write(r, 'src/features/orders/screens/list/sub/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 a layout one level too deep matches no shape', write(r, 'src/app/layouts/main/sub/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 the _support folder of a group is no entity folder', write(r, 'src/ui/base/inputs/_support/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 the _support folder of a domain is no entity folder', write(r, 'src/ui/blocks/forms/_support/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 a folder below the _support folder of a group is no entity folder', write(r, 'src/ui/base/inputs/_support/helper/design/a.css'), 'Coder');
  allows('UI-DSG-6 UI-ENT-2 a _support folder that is a block of a feature keeps its shape', write(r, 'src/features/orders/blocks/_support/design/a.css'));
  denies('UI-DSG-6 UI-ENT-2 a screen path under src/ui matches no shape', write(r, 'src/ui/screens/list/design/a.css'), 'Coder');
  denies('UI-DSG-6 UI-ENT-2 a path not under src matches no shape', write(r, 'ui/base/inputs/text-field/design/a.css'), 'Coder');
  denies('UI-DSG-6 the design subfolder itself is no file to write', write(r, 'src/ui/base/inputs/text-field/design'), 'Coder');
  denies('UI-DSG-6 a ".." segment out of an entity design subfolder', write(r, 'src/ui/base/inputs/text-field/design/../text-field.ts'), 'Coder');
}
{
  const r = root({ '.claude/ui-design.json': JSON.stringify({ styleLayer: ['styles', 'src/theme.css'], designDir: 'mockups' }) });
  allows('UI-DSG-5 a style layer directory', write(r, path.join(r, 'styles', 'base', 'reset.css')));
  allows('UI-DSG-5 a style layer file', write(r, path.join(r, 'src', 'theme.css')));
  allows('UI-DSG-5 the configured design directory', write(r, path.join(r, 'mockups', 'login', 'index.html')));
  allows('UI-DSG-5 UI-DSG-6 the design subfolder of an entity stays writable although no styleLayer entry or designDir covers it', write(r, 'src/ui/base/inputs/text-field/design/text-field.css'));
  denies('UI-DSG-5 the default design directory is replaced by the configured one', write(r, path.join(r, 'design', 'x.html')), 'mockups');
  denies('UI-DSG-6 a file next to the style layer file with the same prefix', write(r, path.join(r, 'src', 'theme.css.ts')));
  denies('UI-DSG-6 a component beside the style layer file', write(r, path.join(r, 'src', 'field.ts')), 'styles, src/theme.css, mockups, <entity folder>/design');
  allows('UI-DSG-6 a path with a "." segment inside the style layer', run(r, { tool_name: 'Edit', tool_input: { file_path: path.join(r, 'styles', '.', 'a.css') } }));
}
{
  // The entity shapes come from ui-entities.cjs, required inside the judged call: a hook installed without that module
  // denies the write (the boundary fails closed, UI-DSG-6) instead of ending in an unhandled error that lets it through.
  const lone = path.join(work, 'hook-alone');
  fs.mkdirSync(lone, { recursive: true });
  fs.copyFileSync(HOOK, path.join(lone, 'designer-write-boundary.cjs'));
  const alone = path.join(lone, 'designer-write-boundary.cjs');
  const r = root({});
  denies('UI-DSG-6 without ui-entities.cjs a write to an entity design subfolder is denied, not let through',
    run(r, { tool_name: 'Write', tool_input: { file_path: 'src/ui/base/inputs/text-field/design/a.css' } }, undefined, alone), 'cannot be read', 'Every write is refused');
  denies('UI-DSG-6 without ui-entities.cjs a component path is denied too', run(r, { tool_name: 'Write', tool_input: { file_path: 'src/field.ts' } }, undefined, alone), 'cannot be read');
  allows('UI-DSG-6 without ui-entities.cjs the design directory of the config still decides without the module',
    run(r, { tool_name: 'Write', tool_input: { file_path: 'design/a.css' } }, undefined, alone));
}
{
  // UI-DSG-46: no key of .claude/ui-linkage.json is read. The palette and the screen stylesheet directory of the
  // old layout are no allowed place, and an absent, unreadable or invalid file, or one that still holds the old keys,
  // changes nothing in the decision.
  const configs = [
    ['absent', {}],
    ['not JSON', { '.claude/ui-linkage.json': '{ nope' }],
    ['not an object', { '.claude/ui-linkage.json': '"x"' }],
    ['the old palette key', { '.claude/ui-linkage.json': JSON.stringify({ palette: 'ds/palette', components: ['src'], requireAllImplemented: true }) }],
    ['the old screenStyles key', { '.claude/ui-linkage.json': JSON.stringify({ screenStyles: 'ui/layout' }) }],
    ['old keys of the wrong type', { '.claude/ui-linkage.json': JSON.stringify({ palette: 1, screenStyles: '.' }) }],
    ['old keys naming the repository root', { '.claude/ui-linkage.json': JSON.stringify({ palette: '.', screenStyles: '../s' }) }],
  ];
  for (const [label, files] of configs) {
    const r = root(files);
    allows(`UI-DSG-46 [${label}] the design directory is allowed`, write(r, 'design/login/a.css'));
    allows(`UI-DSG-46 [${label}] the design subfolder of an entity is allowed`, write(r, 'src/ui/base/inputs/text-field/design/text-field.json'));
    denies(`UI-DSG-46 [${label}] a component path is refused with the same text`, write(r, 'src/field.ts'), 'design, <entity folder>/design', 'Coder');
    denies(`UI-DSG-46 [${label}] the palette directory of the old layout is no allowed place`, write(r, 'ds/palette/DS-A.json'), 'Coder');
    denies(`UI-DSG-46 [${label}] the screen stylesheet directory of the old layout is no allowed place`, write(r, 'ui/layout/home.css'), 'Coder');
  }
}
{
  // A symlink inside the design directory that points at component code must not carry a write out.
  const r = root({ 'src/keep.ts': 'x', 'design/keep.html': 'x' });
  let linked = true;
  try { fs.symlinkSync(path.join(r, 'src'), path.join(r, 'design', 'link'), 'dir'); } catch (e) { linked = false; if (process.platform !== 'win32') fail('symlink setup', e.message); }
  if (linked) {
    denies('UI-DSG-6 a symlink out of the design directory is followed', write(r, path.join(r, 'design', 'link', 'new.ts')), 'Coder');
    allows('UI-DSG-6 a real file in the design directory beside the link', write(r, path.join(r, 'design', 'keep.html')));
  }
}
{
  // The same for an entity design subfolder: a link inside it that leaves it is followed, so the write is judged where it lands.
  const r = root({ 'src/ui/base/inputs/text-field/design/keep.html': 'x', 'src/ui/base/inputs/text-field/code/a.ts': 'x' });
  let linked = true;
  try { fs.symlinkSync(path.join(r, 'src', 'ui', 'base', 'inputs', 'text-field', 'code'), path.join(r, 'src', 'ui', 'base', 'inputs', 'text-field', 'design', 'link'), 'dir'); } catch (e) { linked = false; if (process.platform !== 'win32') fail('symlink setup', e.message); }
  if (linked) {
    denies('UI-DSG-6 a symlink out of an entity design subfolder is followed', write(r, 'src/ui/base/inputs/text-field/design/link/new.ts'), 'Coder');
    allows('UI-DSG-6 a real file in the entity design subfolder beside the link', write(r, 'src/ui/base/inputs/text-field/design/keep.html'));
  }
}
if (process.platform === 'win32') {
  // The one case where not a single ancestor resolves: a drive that does not exist.
  const r = root({});
  denies('UI-DSG-7 a path with no resolvable ancestor', write(r, 'Q:\\nowhere\\x.css'), 'Q:');
}

// ---- A2: a role dispatched into a linked worktree (CLAUDE_PROJECT_DIR is the MAIN checkout) -------------------
{
  const git = (cwd, ...args) => {
    const res = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    if (res.status !== 0) fail('worktree setup', `git ${args.join(' ')}: ${res.stderr}`);
  };
  // A committed config so the worktree carries it; a non-default design directory so a wrong root shows.
  const main = root({ '.claude/ui-design.json': JSON.stringify({ designDir: 'mockups' }), 'README.md': 'x' });
  const wt = path.join(work, 'linked-wt');
  git(main, 'init', '-q');
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'init');
  git(main, 'worktree', 'add', '-q', wt, '-b', 'wt-branch');
  fs.mkdirSync(path.join(wt, 'mockups', 'login'), { recursive: true });
  const inWt = (cwd, file) => run(main, { tool_name: 'Write', cwd, tool_input: { file_path: file } });
  allows('UI-DSG-35 worktree: the design directory of the worktree is allowed', inWt(wt, path.join(wt, 'mockups', 'login', 'index.html')));
  allows('UI-DSG-35 worktree: a relative path resolves against the worktree top', inWt(wt, 'mockups/login/a.css'));
  allows('UI-DSG-35 worktree: cwd in a subdirectory still roots at the worktree top', inWt(path.join(wt, 'mockups', 'login'), path.join(wt, 'mockups', 'login', 'index.html')));
  denies('UI-DSG-35 worktree: outside the allowed area of the worktree is refused', inWt(wt, path.join(wt, 'src', 'field.ts')), 'src', 'mockups');
  denies('UI-DSG-35 worktree: the design directory of the main checkout is refused', inWt(wt, path.join(main, 'mockups', 'index.html')), 'mockups');
  denies('UI-DSG-35 worktree: the root is never derived from the target', inWt(path.join(wt, 'mockups'), path.join(main, 'mockups', 'index.html')), 'mockups');
}

// ---- B: the configuration --------------------------------------------------------------------
const badConfigs = [
  ['ui-design.json not JSON', { '.claude/ui-design.json': '{ nope' }, 'ui-design.json'],
  ['ui-design.json not an object', { '.claude/ui-design.json': '[]' }, 'ui-design.json'],
  ['ui-design.json unknown key', { '.claude/ui-design.json': '{"styleLayers": []}' }, 'styleLayers'],
  ['styleLayer not an array', { '.claude/ui-design.json': '{"styleLayer": "styles"}' }, 'styleLayer'],
  ['styleLayer element not a string', { '.claude/ui-design.json': '{"styleLayer": [3]}' }, 'styleLayer'],
  ['styleLayer element empty', { '.claude/ui-design.json': '{"styleLayer": [" "]}' }, 'styleLayer'],
  ['styleLayer element absolute', { '.claude/ui-design.json': '{"styleLayer": ["/etc"]}' }, 'styleLayer'],
  ['styleLayer element drive letter', { '.claude/ui-design.json': '{"styleLayer": ["C:/x"]}' }, 'styleLayer'],
  ['styleLayer element leaves the repository', { '.claude/ui-design.json': '{"styleLayer": ["../x"]}' }, 'styleLayer'],
  ['styleLayer element with a backslash', { '.claude/ui-design.json': '{"styleLayer": ["a\\\\b"]}' }, 'styleLayer'],
  ['designDir not a string', { '.claude/ui-design.json': '{"designDir": 7}' }, 'designDir'],
  ['designDir is ".."', { '.claude/ui-design.json': '{"designDir": ".."}' }, 'designDir'],
  ['designDir is the repository root', { '.claude/ui-design.json': '{"designDir": "."}' }, 'designDir'],
  ['styleLayer element is the repository root', { '.claude/ui-design.json': '{"styleLayer": ["./"]}' }, 'styleLayer'],
  // the linkage config is no part of the boundary any more (UI-DSG-46): its rows moved to the allow cases of section A
];
for (const [label, files, fragment] of badConfigs) {
  const r = root(files);
  // A path that a valid configuration would allow: an invalid one must refuse it all the same.
  denies(`UI-DSG-5 ${label}: an allowed path is refused`, write(r, path.join(r, 'design', 'a.html')), fragment, 'Every write is refused');
  denies(`UI-DSG-5 ${label}: a component path is refused`, write(r, path.join(r, 'src', 'a.ts')), fragment);
}
{
  const r = root({ '.claude/ui-design.json': '{}' });
  allows('UI-DSG-5 an empty ui-design.json means the defaults', write(r, 'design/a.html'));
  // A directory where the file should be: existing but unreadable.
  denies('UI-DSG-5 a configuration that is a directory is unreadable', run(root({ '.claude/ui-design.json/x': '' }), { tool_name: 'Write', tool_input: { file_path: 'design/a.html' } }), 'ui-design.json');
}

// ---- C: what is not judged ---------------------------------------------------------------------
{
  const r = root({ '.claude/ui-design.json': '{ nope' });
  const component = path.join(r, 'src', 'field.ts');
  allows('UI-DSG-9 a shell command is not judged', run(r, { tool_name: 'Bash', tool_input: { command: `echo x > ${component}` } }));
  allows('UI-DSG-7 a read tool is not judged', run(r, { tool_name: 'Read', tool_input: { file_path: component } }));
  allows('UI-DSG-7 an unparsable payload is not judged', run(r, null, 'not json'));
  allows('UI-DSG-7 an empty payload is not judged', run(r, null, ''));
  allows('UI-DSG-7 a null payload is not judged', run(r, null, 'null'));
  allows('UI-DSG-7 a payload without tool_input is not judged', run(r, { tool_name: 'Write' }));
  allows('UI-DSG-7 a tool_input that is not an object is not judged', run(r, { tool_name: 'Write', tool_input: 'x' }));
  allows('UI-DSG-7 a call without a path is not judged', run(r, { tool_name: 'Write', tool_input: { content: 'x' } }));
  allows('UI-DSG-7 an empty path is not judged', run(r, { tool_name: 'Write', tool_input: { file_path: '' } }));
}
{
  const r = root({});
  const component = path.join(r, 'src', 'field.ts');
  for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    denies(`UI-DSG-7 ${tool} is judged`, run(r, { tool_name: tool, tool_input: { file_path: component } }), 'Coder');
  }
  denies('UI-DSG-7 NotebookEdit is judged by its notebook path', run(r, { tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(r, 'src', 'n.ipynb') } }), 'n.ipynb');
  allows('UI-DSG-6 NotebookEdit inside the design directory', run(r, { tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(r, 'design', 'n.ipynb') } }));
  // The root is the git top of the payload cwd (the cwd itself when it has no .git ancestor); a payload without a cwd
  // falls back to CLAUDE_PROJECT_DIR, then the process cwd.
  const viaCwd = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: 'Write', cwd: r, tool_input: { file_path: 'src/field.ts' } }),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: '' }),
  });
  if (!viaCwd.stdout.includes('"deny"')) fail('UI-DSG-7 the payload cwd is the project root', viaCwd.stdout);
  const viaProc = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'design/a.html' } }),
    encoding: 'utf8', cwd: r,
    env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: '' }),
  });
  cases += 2;
  if (viaProc.status !== 0 || viaProc.stdout !== '') fail('UI-DSG-6 the process cwd is the project root', viaProc.stdout);
}

// ---- D: the wiring -----------------------------------------------------------------------------
const roles = require(path.join(repoRoot, 'tooling', 'layer-roles.cjs'));
const { readText } = require(path.join(repoRoot, 'tests', 'lib', 'read-text.cjs'));
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'stack', 'ui', 'layer.json'), 'utf8'));
const entry = manifest.roles.find((e) => e.name === 'designer');
cases++;
if (!entry || entry.hook !== 'hooks/designer-write-boundary.cjs') fail('UI-DSG-8 the manifest names the hook', JSON.stringify(entry));
const agentText = readText(path.join(repoRoot, 'stack', 'ui', entry.agent));
const items = roles.frontmatterPreToolUse(agentText);
cases++;
if (items.length !== 1 || items[0].commands.length !== 1) fail('UI-DSG-8 one frontmatter entry', JSON.stringify(items));
else if (items[0].matcher !== 'Write|Edit|MultiEdit|NotebookEdit') fail('UI-DSG-8 the matcher', items[0].matcher);
else if (items[0].commands[0] !== 'node "$CLAUDE_PROJECT_DIR/.claude/stack/ui/hooks/designer-write-boundary.cjs"') fail('UI-DSG-8 the command', items[0].commands[0]);
// The block style the preflight reads (a flow-style value is refused there).
cases++;
if (!/^hooks:\n {2}PreToolUse:\n {4}- matcher:/m.test(agentText)) fail('UI-DSG-8 block-style frontmatter', agentText.slice(0, 600));

// No other file wires or names the hook: no other agent definition, no settings, no installer step.
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const named = [];
for (const top of ['core', 'tooling', 'stack']) {
  for (const f of walk(path.join(repoRoot, top), [])) {
    if (!/\.(md|json|cjs|js|sh|yml)$/.test(f)) continue;
    if (fs.readFileSync(f, 'utf8').includes('designer-write-boundary')) named.push(path.relative(repoRoot, f).split(path.sep).join('/'));
  }
}
for (const f of ['bootstrap.sh', '.claude/settings.json']) {
  const p = path.join(repoRoot, f);
  if (fs.existsSync(p) && fs.readFileSync(p, 'utf8').includes('designer-write-boundary')) named.push(f);
}
named.sort();
cases++;
// The layer's own files (the agent that wires it, the hook, the manifest, the docs of the layer) are the only ones.
const allowedNames = ['stack/ui/hooks/designer-write-boundary.cjs', 'stack/ui/layer.json', 'stack/ui/roles/designer/agent.md'];
const stray = named.filter((f) => !allowedNames.includes(f) && !f.startsWith('stack/ui/'));
if (stray.length) fail('UI-DSG-8 no other agent, settings file or installer names the hook', stray.join(', '));
for (const f of fs.readdirSync(path.join(repoRoot, 'core', 'agents'))) {
  cases++;
  if (/^hooks:/m.test(readText(path.join(repoRoot, 'core', 'agents', f)).split('\n---\n')[0].replace(/^---\n/, ''))) {
    fail('UI-DSG-8 a core agent carries no frontmatter hooks', f);
  }
}

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`${cases} cases`);
JS

OUT="$(node "$WORK_DIR/harness.cjs" "$REPO_ROOT" "$WORK_DIR" 2>&1)" && RC=0 || RC=$?
if [ "$RC" -ne 0 ]; then
  echo "$OUT"
  echo "FAIL: ui-designer-hook.test.sh"
  exit 1
fi
echo "OK: ui-designer-hook.test.sh -- $OUT (UI-DSG-5, UI-DSG-6, UI-DSG-7, UI-DSG-8, UI-DSG-9, UI-DSG-35, UI-DSG-40, UI-DSG-46, UI-ENT-2)"
