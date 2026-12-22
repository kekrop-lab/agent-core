// Cases of tests/ui-scratch.test.sh: the temporary-directory allowance of the Designer hook and the Translator guard,
// both run as subprocesses with a PreToolUse payload. The same cases go to both, so their verdicts cannot drift.
// Node core only; git is not needed (a checkout is a `.git` entry). Argv: <repo root> <scratch directory>.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { reached } = require('./case-guard.cjs');

const [, , repoRoot, work] = process.argv;
const WIN = process.platform === 'win32';
const failures = [];
let cases = 0;

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const mkdir = (dir) => { fs.mkdirSync(dir, { recursive: true }); return dir; };
const base = fs.realpathSync.native(work);
const project = mkdir(path.join(base, 'project'));
mkdir(path.join(project, '.git'));
mkdir(path.join(project, 'src'));
mkdir(path.join(project, 'design'));
mkdir(path.join(project, 'locales'));
put(path.join(project, '.claude', 'ui-translator.json'), '{"glossary": []}\n');
const scratch = mkdir(path.join(base, 'scratch'));
const home = os.homedir();
const away = path.join(home, 'ui-scratch-test-no-such-directory'); // judged only, never written

const HOOKS = {
  designer: path.join(repoRoot, 'stack', 'ui', 'hooks', 'designer-write-boundary.cjs'),
  translator: path.join(repoRoot, 'stack', 'ui', 'tooling', 'ui-translator-guard.cjs'),
};

// { allowed, reason } of one write. `temp` sets the temporary directory of the hook; `cwd` the project.
function verdict(who, target, opts) {
  const o = opts || {};
  const env = Object.assign({}, process.env);
  if (o.temp !== undefined) Object.assign(env, { TEMP: o.temp, TMP: o.temp, TMPDIR: o.temp });
  const tool = o.tool || 'Write';
  const key = tool === 'NotebookEdit' ? 'notebook_path' : 'file_path';
  const res = spawnSync(process.execPath, [HOOKS[who]], {
    input: JSON.stringify({ tool_name: tool, cwd: o.cwd || project, tool_input: { [key]: target } }),
    encoding: 'utf8',
    env,
  });
  if (who === 'translator') {
    if (res.status !== 0 && res.status !== 2) failures.push(`FAIL: translator exit ${res.status}: ${res.stderr}`);
    return { allowed: res.status === 0, reason: res.stderr };
  }
  if (res.status !== 0) failures.push(`FAIL: designer exit ${res.status}: ${res.stderr}`);
  return res.stdout === '' ? { allowed: true, reason: '' } : { allowed: false, reason: JSON.parse(res.stdout).hookSpecificOutput.permissionDecisionReason };
}
function expect(want, label, target, opts) {
  for (const who of (opts && opts.who) || ['designer', 'translator']) {
    cases++;
    const v = verdict(who, target, opts);
    if (v.allowed !== want) failures.push(`FAIL [${label}] ${who}: expected ${want ? 'allow' : 'refuse'} for ${target}: ${v.reason}`);
  }
}
const allows = (label, target, opts) => expect(true, label, target, opts);
const refuses = (label, target, opts) => expect(false, label, target, opts);
function link(target, at, type) {
  try { fs.symlinkSync(target, at, type); return true; } catch (e) {
    if (!WIN) failures.push(`FAIL [link setup]: ${e.message}`);
    return false;
  }
}

// ---- the allowance -----------------------------------------------------------------------------------------
allows('UI-DSG-132 UI-TRN-26 a scratch file in the temporary directory', path.join(scratch, 'check.js'));
allows('UI-DSG-132 a new file in new directories there', path.join(scratch, 'a', 'b', 'c.js'));
allows('UI-DSG-132 NotebookEdit is judged the same', path.join(scratch, 'n.ipynb'), { tool: 'NotebookEdit' });
refuses('UI-DSG-7 an ordinary path outside the boundary and the temporary directory', path.join(away, 'x.js'));
refuses('UI-DSG-132 a source file of the project', path.join(project, 'src', 'x.ts'));
// On macOS and Linux `/tmp` is a temporary directory of its own, so a `TMPDIR` below it (the CI group runner sets one)
// is rightly writable as a path under `/tmp`; only `/tmp` lies below no other temporary directory.
const topTemp = WIN ? os.tmpdir() : '/tmp';
refuses('UI-DSG-133 the temporary directory itself is no file', topTemp);
refuses('UI-DSG-133 the same while the setting names a directory nested in it', topTemp, { temp: scratch });

// ---- checkouts inside the temporary directory --------------------------------------------------------------
const clone = mkdir(path.join(scratch, 'clone'));
mkdir(path.join(clone, '.git'));
refuses('UI-DSG-132 a checkout inside the temporary directory', path.join(clone, 'x.js'));
refuses('UI-DSG-132 a new directory of that checkout', path.join(clone, 'new', 'x.js'));
refuses('UI-DSG-132 its .git directory', path.join(clone, '.git', 'config'));
const linked = mkdir(path.join(scratch, 'linked'));
put(path.join(linked, '.git'), 'gitdir: /nowhere\n');
refuses('UI-DSG-132 a linked worktree (a .git file) inside the temporary directory', path.join(linked, 'sub', 'x.js'));
refuses('UI-DSG-132 a temporary directory set inside the project', path.join(project, 'tmp', 'x.js'), { temp: mkdir(path.join(project, 'tmp')) });

// ---- `..` --------------------------------------------------------------------------------------------------
refuses('UI-DSG-133 `..` from the temporary directory into the project', `${scratch}${path.sep}..${path.sep}project${path.sep}src${path.sep}x.ts`);
refuses('UI-DSG-133 `..` from the temporary directory out of it', `${scratch}${`${path.sep}..`.repeat(30)}${path.sep}${path.relative(path.parse(away).root, away)}`);

// ---- links -------------------------------------------------------------------------------------------------
if (link(path.join(project, 'src'), path.join(scratch, 'to-src'), 'junction')) {
  refuses('UI-DSG-133 a link leading from the temporary directory into the project', path.join(scratch, 'to-src', 'x.ts'));
  // macOS and Linux apply `..` to the link's target; Windows folds it first, and the write stays in scratch.
  if (!WIN) refuses('UI-DSG-133 `..` after a link is the parent of its target', `${scratch}/to-src/../x.ts`);
}
if (link(away, path.join(scratch, 'out-dangling'), 'junction')) {
  refuses('UI-DSG-133 a dangling link leading out of the temporary directory', path.join(scratch, 'out-dangling', 'x.js'));
  refuses('UI-DSG-133 the dangling link itself as the target', path.join(scratch, 'out-dangling'));
}
if (link(path.join(project, 'src', 'absent'), path.join(scratch, 'into-project-dangling'), 'junction')) {
  refuses('UI-DSG-133 a dangling link leading into the project', path.join(scratch, 'into-project-dangling', 'x.ts'));
}
if (link(path.join(scratch, 'absent'), path.join(scratch, 'inside-dangling'), 'junction')) {
  allows('UI-DSG-133 a dangling link that stays in the temporary directory', path.join(scratch, 'inside-dangling', 'x.js'));
}
if (link(path.join(scratch, 'loop-b'), path.join(scratch, 'loop-a'), 'junction') && link(path.join(scratch, 'loop-a'), path.join(scratch, 'loop-b'), 'junction')) {
  refuses('UI-DSG-133 a link loop has no landing place', path.join(scratch, 'loop-a', 'x.js'));
}
// A file link needs a privilege on Windows; where it cannot be made the junction cases above stand for it.
try {
  fs.symlinkSync(path.join(project, 'src', 'new.ts'), path.join(scratch, 'file-dangling'), 'file');
  refuses('UI-DSG-133 a dangling file link into the project is followed, not a new file', path.join(scratch, 'file-dangling'));
} catch (e) { if (!WIN) failures.push(`FAIL [file link setup]: ${e.message}`); }
if (link(path.join(project, 'src', 'absent-too'), path.join(project, 'design', 'out'), 'junction')) {
  refuses('UI-DSG-6 UI-DSG-133 a dangling link in the design directory is followed out of it', path.join(project, 'design', 'out', 'x.ts'), { who: ['designer'] });
}

// ---- spellings ---------------------------------------------------------------------------------------------
if (WIN) {
  allows('UI-DSG-133 another letter case is the same directory on Windows', path.join(scratch, 'Case.js').toUpperCase());
  refuses('UI-DSG-132 another letter case of a checkout stays refused', path.join(clone, 'x.js').toUpperCase());
  // %~s gives the 8.3 spelling where the volume has one, else the long one, and the verdicts are the same.
  const long = mkdir(path.join(base, 'a directory with a long name'));
  const r = spawnSync('cmd.exe', ['/d', '/s', '/c', `"for %I in ("${long}") do @echo %~sI"`], { encoding: 'utf8', windowsVerbatimArguments: true });
  const short = (r.stdout || '').trim();
  if (!short) failures.push(`FAIL [short name setup]: ${r.stderr}`);
  else {
    allows('UI-DSG-133 TEMP as a short 8.3 name, the target long', path.join(long, 'x.js'), { temp: short });
    allows('UI-DSG-133 TEMP long, the target a short 8.3 name', path.join(short, 'x.js'), { temp: long });
    refuses('UI-DSG-133 a short TEMP opens nothing beside it', path.join(scratch, 'x.js'), { temp: short });
  }
} else {
  refuses('UI-DSG-133 another letter case is another directory on Linux', `/TMP/ui-scratch-test-x.js`, { temp: scratch });
}

// ---- unusable settings -------------------------------------------------------------------------------------
refuses('UI-DSG-133 the home directory as the temporary directory is ignored', path.join(away, 'x.js'), { temp: home });
refuses('UI-DSG-133 a directory above the home directory is ignored', path.join(away, 'x.js'), { temp: path.dirname(home) });
refuses('UI-DSG-133 a filesystem root as the temporary directory is ignored', path.join(away, 'x.js'), { temp: path.parse(home).root });
refuses('UI-DSG-133 a temporary directory that does not exist is ignored', path.join(away, 'x.js'), { temp: away });
refuses('UI-DSG-133 a relative temporary directory is ignored', path.join(project, 'src', 'x.ts'), { temp: 'src' });

// ---- a broken configuration --------------------------------------------------------------------------------
const broken = mkdir(path.join(base, 'broken'));
mkdir(path.join(broken, '.git'));
put(path.join(broken, '.claude', 'ui-design.json'), '{ nope');
refuses('UI-DSG-132 a configuration error refuses a scratch write too', path.join(scratch, 'x.js'), { cwd: broken });

// ---- the texts ---------------------------------------------------------------------------------------------
cases++;
const refusal = verdict('designer', path.join(project, 'src', 'x.ts')).reason;
if (!refusal.includes('a scratch file in the temporary directory of the operating system that lies in no git working tree')) {
  failures.push(`FAIL [UI-DSG-7 the refusal names the allowance]: ${refusal}`);
}
const has = (rel, label, ...fragments) => {
  cases++;
  const text = fs.readFileSync(path.join(repoRoot, ...rel.split('/')), 'utf8');
  for (const f of fragments) if (!text.includes(f)) failures.push(`FAIL [${label}] ${rel} lacks [${f}]`);
};
const SCRATCH_TEXT = ['is written with `Write` into the temporary directory', 'outside any git working tree', 'run with one plain command', 'no heredoc, pipe or chaining', '`node -p "require(\'os\').tmpdir()"`'];
for (const f of ['SKILL.md', 'agent.md']) {
  has(`stack/ui/roles/designer/${f}`, 'UI-DSG-134', ...SCRATCH_TEXT, 'bound by the same write set');
  has(`stack/ui/roles/translator/${f}`, 'UI-TRN-27', ...SCRATCH_TEXT, 'creates and changes no file of the repository');
}
has('stack/ui-web/style.md', 'UI-DSG-135', 'no step before every baseline commit', 'call `ui_screenshots_run` with `ref` and that element', 'Equal bytes', 'the tolerance of the job');
has('stack/ui-web/style.md', 'UI-DSG-136', 'does not render', 'no merge check');
has('stack/ui-web/style.md', 'UI-DSG-137', 'Never commit a baseline of an element the Task does not change to get past an unstable run');

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
reached();
console.log(`${cases} cases`);
