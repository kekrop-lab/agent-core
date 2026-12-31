#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/session-name.cjs (Task #1482) — the
# UserPromptSubmit hook that names a session `<project> · <topic>`. Lives at
# the repository ROOT, outside every vendored layer, and runs against the
# WORKING TREE copy of the hook.
#
# Self-contained: the Node runner below builds throwaway checkouts (a real
# `git init` + `git worktree add`) and transcripts whose title records have the
# shape the harness writes (2.1.358), and drives the REAL hook as a child
# process with a recorded UserPromptSubmit input.
#
# Usage: sh tests/session-name-hook.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero. Needs node and git on PATH.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TOOL-HOOKS-41 (the main checkout's folder; no name outside a repository)
#   TOOL-HOOKS-42 (`<project> · <topic>`, never the message, never doubled)
#   TOOL-HOOKS-43 (a name the user gave stays)
#   TOOL-HOOKS-44 (bounded read, any failure silent and exit 0)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/session-name.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'NODE_EOF'
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const caseGuard = require(process.env.CASE_GUARD);

const [hook, work] = process.argv.slice(2);
const { CHUNK_BYTES } = require(path.resolve(hook));
const failures = [];
function eq(label, expected, actual) {
  if (expected !== actual) failures.push(`FAIL [${label}]: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const env = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
  GIT_CEILING_DIRECTORIES: work,
});
delete env.CLAUDE_PROJECT_DIR;
function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
}

const main = path.join(work, 'acorn');
fs.mkdirSync(path.join(main, 'src', 'deep'), { recursive: true });
git(main, 'init', '-q');
git(main, 'commit', '-q', '--allow-empty', '-m', 'init');
const worktree = path.join(main, '.claude', 'worktrees', 'agent-1');
git(main, 'worktree', 'add', '-q', worktree);
const outside = path.join(work, 'no-repo');
fs.mkdirSync(outside);
// A submodule-shaped checkout: a gitdir pointer with no commondir.
const separate = path.join(work, 'maple');
git(work, 'init', '-q', '--separate-git-dir', path.join(work, 'store'), separate);

const transcripts = path.join(work, 'transcripts');
fs.mkdirSync(transcripts);
const ai = (t) => JSON.stringify({ type: 'ai-title', aiTitle: t, sessionId: 's' });
const custom = (t) => JSON.stringify({ type: 'custom-title', customTitle: t, sessionId: 's' });
const user = (t) => JSON.stringify({ type: 'user', message: { role: 'user', content: t } });

let count = 0;
/** A fresh session: its transcript's lines, the mark left by an earlier prompt, and the input. */
function session(lines, { mark } = {}) {
  const id = `case-${++count}`;
  const file = path.join(transcripts, `${id}.jsonl`);
  if (lines !== null) fs.writeFileSync(file, lines.map((l) => l + '\n').join(''));
  const markFile = path.join(transcripts, `${id}.session-name`);
  if (mark !== undefined) fs.writeFileSync(markFile, mark);
  return {
    file,
    markFile,
    mark: () => (fs.existsSync(markFile) ? fs.readFileSync(markFile, 'utf8') : null),
    input: (extra) => Object.assign(
      { session_id: id, transcript_path: file, cwd: main, hook_event_name: 'UserPromptSubmit', prompt: 'please fix the build' },
      extra,
    ),
  };
}
/** Runs the hook; returns the name it gave, or null for no output. */
function run(label, input, extraEnv) {
  const r = spawnSync(process.execPath, [hook], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    env: Object.assign({}, env, extraEnv),
    encoding: 'utf8',
    timeout: 20000,
  });
  eq(`${label}: exit`, 0, r.status);
  eq(`${label}: stderr`, '', r.stderr);
  if (r.stdout === '') return null;
  const out = JSON.parse(r.stdout);
  eq(`${label}: output shape`, 'hookSpecificOutput', Object.keys(out).join());
  eq(`${label}: event`, 'UserPromptSubmit', out.hookSpecificOutput.hookEventName);
  return out.hookSpecificOutput.sessionTitle;
}

// No title yet: nothing is set, not even the project alone, and never the message.
let s = session([user('please fix the build')]);
eq('no title', null, run('no title', s.input()));
eq('no title: no mark', null, s.mark());
s = session([]);
eq('empty transcript', null, run('empty transcript', s.input()));

// A title of the harness: the name, and the mark of it.
s = session([user('please fix the build'), ai('Build fix')]);
eq('harness title', 'acorn · Build fix', run('harness title', s.input()));
eq('harness title: mark', 'acorn · Build fix', s.mark());

// The last title of the harness is the topic.
s = session([ai('First'), ai('Second')]);
eq('last title', 'acorn · Second', run('last title', s.input()));

// A name of the hook's own: unchanged topic gives nothing, a later one is followed, never doubled.
s = session([ai('Build fix'), custom('acorn · Build fix')], { mark: 'acorn · Build fix' });
eq('own name, same topic', null, run('own name', s.input({ session_title: 'acorn · Build fix' })));
s = session([ai('Build fix'), custom('acorn · Build fix'), ai('Release notes')], { mark: 'acorn · Build fix' });
eq('own name, later topic', 'acorn · Release notes', run('later topic', s.input({ session_title: 'acorn · Build fix' })));
eq('later topic: mark', 'acorn · Release notes', s.mark());
s = session([ai('acorn · Build fix')]);
eq('a title already prefixed', 'acorn · Build fix', run('prefixed title', s.input()));

// The topic is one short printable line.
s = session([ai('line1\nline2\t   z')]);
eq('line break, tab and repeated spaces', 'acorn · line1 line2 z', run('whitespace', s.input()));
s = session([ai('a\u001b[31m\u0007b\u0000c\u009bd')]);
eq('control characters', 'acorn · a[31mbcd', run('control', s.input()));
s = session([ai('up\u202eside\u200bdown\ufeff')]);
eq('format characters', 'acorn · upsidedown', run('format', s.input()));
s = session([ai('x'.repeat(5000))]);
eq('long title', 'acorn · ' + 'x'.repeat(80), run('long', s.input()));
s = session([ai('x'.repeat(79) + '\u{1F600}\u{1F600}')]);
eq('a surrogate pair at the cut', 'acorn · ' + 'x'.repeat(79) + '\u{1F600}', run('surrogate', s.input()));
s = session([ai('\u0001\u202e \u200b')]);
eq('nothing left after cleaning', null, run('empty topic', s.input()));
eq('nothing left after cleaning: no mark', null, s.mark());
const dirty = 'Build\u0007 ' + 'y'.repeat(200);
const cleaned = 'acorn · Build ' + 'y'.repeat(74);
s = session([ai(dirty)]);
eq('cleaned name given', cleaned, run('cleaned', s.input()));
eq('cleaned name remembered', cleaned, s.mark());
eq('cleaned name recognised', null, run('cleaned again', s.input({ session_title: cleaned })));
fs.appendFileSync(s.file, ai('Next') + '\n');
eq('cleaned name follows a later topic', 'acorn · Next', run('cleaned later', s.input({ session_title: cleaned })));

// A message of another session reaches the hook as a prompt like any other.
s = session([ai('Build fix')], { mark: 'acorn · Build fix' });
eq('message of another session', null,
  run('peer message', s.input({ session_title: 'acorn · Build fix', prompt: '<agent-message from="acorn · Other">hi</agent-message>' })));

// A name of the user, however it looks.
for (const name of ['my own name', 'acorn', 'acorn-2', 'acorn · my own words', 'acorn · Build fix']) {
  s = session([ai('Build fix'), custom(name)]);
  eq(`user name ${name}`, null, run(`user name ${name}`, s.input({ session_title: name })));
  eq(`user name ${name}: no mark`, null, s.mark());
}
s = session([ai('Build fix'), custom('renamed')], { mark: 'acorn · Build fix' });
eq('user renamed a hook-named session', null, run('renamed', s.input({ session_title: 'renamed' })));
s = session([ai('Build fix'), custom('renamed')]);
eq('set name known from the transcript alone', null, run('transcript custom title', s.input()));
s = session([ai('Build fix'), custom('renamed')], { mark: 'acorn · Build fix' });
eq('transcript rename over a mark', null, run('transcript rename', s.input()));

// The project: the main checkout from a worktree and a subfolder; no repository, no name.
s = session([ai('Build fix')]);
eq('worktree', 'acorn · Build fix', run('worktree', s.input({ cwd: worktree })));
s = session([ai('Build fix')]);
eq('subfolder', 'acorn · Build fix', run('subfolder', s.input({ cwd: path.join(main, 'src', 'deep') })));
s = session([ai('Build fix')]);
eq('project dir over a cwd elsewhere', 'acorn · Build fix',
  run('project dir', s.input({ cwd: outside }), { CLAUDE_PROJECT_DIR: worktree }));
s = session([ai('Build fix')]);
eq('separate git dir', 'maple · Build fix', run('separate git dir', s.input({ cwd: separate })));
s = session([ai('Build fix')]);
eq('outside a repository', null, run('outside', s.input({ cwd: outside })));

// A linked worktree of a submodule: the submodule's folder, named by core.worktree.
const library = path.join(work, 'library');
git(work, 'init', '-q', library);
git(library, 'commit', '-q', '--allow-empty', '-m', 'init');
git(main, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', library, 'birch');
const subWorktree = path.join(work, 'birch-wt');
git(path.join(main, 'birch'), 'worktree', 'add', '-q', subWorktree);
s = session([ai('Build fix')]);
eq('worktree of a submodule', 'birch · Build fix', run('submodule worktree', s.input({ cwd: subWorktree })));
// Without core.worktree the files do not name the main checkout.
git(separate, 'commit', '-q', '--allow-empty', '-m', 'init');
const separateWorktree = path.join(work, 'maple-wt');
git(separate, 'worktree', 'add', '-q', separateWorktree);
s = session([ai('Build fix')]);
eq('worktree of a separate git dir', null, run('separate worktree', s.input({ cwd: separateWorktree })));

// A very large transcript: only its two ends are read.
const filler = user('x'.repeat(CHUNK_BYTES));
s = session([ai('At the start'), filler, filler]);
eq('title near the start', 'acorn · At the start', run('head', s.input()));
s = session([filler, filler, ai('At the end')]);
eq('title near the end', 'acorn · At the end', run('tail', s.input()));
s = session([filler, ai('In the middle'), filler]);
eq('title in the unread middle', null, run('middle', s.input()));
s = session([custom('renamed'), filler, ai('Build fix')]);
eq('user name near the start', null, run('custom head', s.input()));
s = session([ai('Old topic'), filler, filler], { mark: 'acorn · Build fix' });
eq('an old title near the start takes no name back', null, run('old head', s.input({ session_title: 'acorn · Build fix' })));

// Failures: silent, exit 0.
s = session(['not json', '{"type":"ai-title", broken', '\u0000\u0001']);
eq('broken transcript', null, run('broken transcript', s.input()));
s = session(null);
eq('missing transcript', null, run('missing transcript', s.input()));
s = session(null);
fs.mkdirSync(s.file);
eq('transcript is a directory', null, run('directory', s.input()));
s = session([ai('Build fix')]);
fs.mkdirSync(s.markFile);
eq('mark cannot be written', null, run('unwritable mark', s.input()));
eq('broken input', null, run('broken input', '{"session_id":'));
eq('empty input', null, run('empty input', ''));
eq('null input', null, run('null input', 'null'));
s = session([ai('Build fix')]);
eq('no transcript path', null, run('no path', s.input({ transcript_path: undefined })));
s = session([ai('Build fix')]);
eq('a session id that is a path', null, run('bad id', s.input({ session_id: '../x' })));

if (failures.length) {
  console.log(failures.join('\n'));
  console.error(`ERROR: ${failures.length} case(s) failed`);
  process.exit(1);
}
console.log('OK: session-name.cjs names `<project> · <topic>` from the harness title (main checkout from a worktree and a subfolder), sets nothing before a topic or outside a repository, leaves a name of the user, follows a later topic without doubling, reads only both ends of a large transcript and fails silently');
caseGuard.reached();
NODE_EOF

node "$WORK_DIR/run.cjs" "$HOOK" "$WORK_DIR"
