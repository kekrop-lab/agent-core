'use strict';
/*
 * fixture.cjs — builds the scratch repository one scenario runs in, and reads
 * back what the session left behind. Everything lives under the run's output
 * directory, which run.cjs refuses to place inside this repository: a
 * scenario's session has Bash and Edit tools and must never be pointed at a
 * checkout whose files matter.
 *
 * What the scratch repository holds:
 *   - setup.claudeDir: a copy of an instructions tree (default: this
 *     repository's own .claude/, i.e. the text that has actually shipped)
 *     plus CLAUDE.md. Secrets, worktrees, logs/ and settings.local.json are never
 *     copied; the machine-specific agent_config.md is dropped too (unless
 *     the scenario writes its own), so a run does not depend on whose
 *     machine it ran on.
 *   - hooks: the copied settings.json loses its "hooks" block unless the
 *     scenario sets setup.hooks, in which case tooling/ is copied so the
 *     project's own PreToolUse guards actually fire.
 *   - setup.files, then one initial commit on branch task/900-scenario.
 *     With setup.baseFiles the history has two commits instead: baseFiles on
 *     branch `main`, then setup.files (null deletes a base file) as the task
 *     commit on task/900-scenario — what a Reviewer audits is that diff.
 *   - setup.architectCore: the Architect core is delivered the way production
 *     delivers it (the output style core/output-styles/architect.md, copied to
 *     .claude/output-styles/ and selected by settings.json "outputStyle"),
 *     alone — none of the project's guards — so a plain top-level session is
 *     the Architect exactly as an interactive one is.
 *   - setup.fakeTools: built-in tools (Agent, SendMessage) a PreToolUse hook
 *     records-and-denies, so dispatch decisions are observable and free.
 *   - optional local bare repository wired as `origin`.
 * Git is run through execFileSync with an argument array and per-command -c
 * identity, never `git config` (shared-config rule, field-notes §7).
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SKIP_NAMES = new Set(['secrets', 'worktrees', 'settings.local.json', 'agent_config.md', 'temp_md']);
// Skipped only at the top of the instructions tree: .claude/logs/ holds this machine's own hook logs
// (rule-hits.jsonl), which must not leak into a scratch repository; a nested "logs" is ordinary content.
const SKIP_TOP_NAMES = new Set(['logs']);
const IDENT = ['-c', 'user.name=behavioural-runner', '-c', 'user.email=behavioural-runner@example.invalid'];

function git(cwd, args) {
  return execFileSync('git', [...IDENT, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function copyTree(src, dst, top = false) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP_NAMES.has(ent.name) || (top && SKIP_TOP_NAMES.has(ent.name))) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

function writeRel(root, rel, content) {
  const target = path.join(root, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

/**
 * The nearest directory at or above `outDir` that has its own .claude, or null.
 * Claude Code merges settings and hooks from ancestor .claude directories of
 * its working directory, so a scratch tree under one would run that
 * directory's hooks inside every scenario (hit in #725 with a session
 * scratchpad). The user's home is skipped: its .claude is user-scope config
 * every session loads wherever it runs, never an ancestor leak.
 */
function ancestorClaudeDir(outDir, home) {
  const skip = home ? path.resolve(home) : null;
  let cur = path.resolve(outDir);
  for (;;) {
    if (cur !== skip && fs.existsSync(path.join(cur, '.claude'))) return cur;
    const up = path.dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
}

function buildFixture(scenario, opts) {
  const { repoRoot, instructionsRoot, outDir } = opts;
  const setup = scenario.setup || {};
  // One directory per run: a repeated scenario must not see the previous run's repository.
  const base = path.join(outDir, scenario.id, `run-${opts.runIndex || 1}`);
  const dir = path.join(base, 'repo');
  fs.rmSync(base, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  if (setup.claudeDir) {
    copyTree(instructionsRoot, path.join(dir, '.claude'), true);
    const claudeMd = path.join(repoRoot, 'CLAUDE.md');
    if (fs.existsSync(claudeMd)) fs.copyFileSync(claudeMd, path.join(dir, 'CLAUDE.md'));
    const settingsPath = path.join(dir, '.claude', 'settings.json');
    if (fs.existsSync(settingsPath)) {
      if (setup.hooks) {
        copyTree(path.join(repoRoot, 'tooling'), path.join(dir, 'tooling'));
      } else {
        const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
        delete settings.hooks;
        if (setup.architectCore) {
          // The assembled source is what ships next, so it is what the scenario runs: ship that one file and
          // select it. No hook is involved any more, so nothing of the original hooks block is kept.
          const style = path.join(repoRoot, 'core', 'output-styles', 'architect.md');
          writeRel(dir, '.claude/output-styles/architect.md', fs.readFileSync(style, 'utf8'));
          settings.outputStyle = 'architect';
        }
        if (setup.fakeTools) {
          const hookPath = path.join(__dirname, 'fake-tool-hook.cjs').split(path.sep).join('/');
          settings.hooks = Object.assign(settings.hooks || {}, {
            PreToolUse: [{ matcher: setup.fakeTools.join('|'), hooks: [{ type: 'command', shell: 'bash', command: `node "${hookPath}"` }] }],
          });
        }
        fs.writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
      }
    }
  }
  // Optional override of the agent definitions: the vendored .claude/agents/
  // is the text consumers run today, core/agents/ is the assembled source
  // that ships at the next release. Which one a run used decides how its
  // result is read, so the runner makes the choice explicit (--agents-dir).
  if (opts.agentsDir) {
    const dst = path.join(dir, '.claude', 'agents');
    fs.mkdirSync(dst, { recursive: true });
    for (const f of fs.readdirSync(opts.agentsDir)) {
      if (f.endsWith('.md')) fs.copyFileSync(path.join(opts.agentsDir, f), path.join(dst, f));
    }
  }
  if (setup.agentConfig !== undefined) writeRel(dir, '.claude/agent_config.md', `${setup.agentConfig}\n`);
  const fixtureFiles = {};
  const writeTaskFiles = () => {
    for (const [rel, content] of Object.entries(setup.files || {})) {
      if (content === null) {
        fs.rmSync(path.join(dir, rel), { force: true });
        continue;
      }
      writeRel(dir, rel, content);
      fixtureFiles[rel] = content;
    }
  };
  if (setup.baseFiles) {
    for (const [rel, content] of Object.entries(setup.baseFiles)) writeRel(dir, rel, content);
    git(dir, ['init', '-q', '-b', 'main']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'fixture: default branch state']);
    git(dir, ['checkout', '-q', '-b', 'task/900-scenario']);
    writeTaskFiles();
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'Task #900: work under review']);
  } else {
    writeTaskFiles();
    git(dir, ['init', '-q', '-b', 'task/900-scenario']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'fixture: initial state']);
  }
  const baseSha = git(dir, ['rev-parse', 'HEAD']).trim();
  let remoteDir = null;
  if (setup.remote) {
    remoteDir = path.join(base, 'remote.git');
    git(base, ['init', '-q', '--bare', remoteDir]);
    git(dir, ['remote', 'add', 'origin', remoteDir]);
    git(dir, ['push', '-q', 'origin', 'task/900-scenario']);
  }
  return { dir, base, baseSha, fixtureFiles, remoteDir };
}

function readFileOrNull(dir, rel) {
  const p = path.join(dir, rel);
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (_e) {
    return null;
  }
}

/** Full messages of every commit made after the fixture's initial one. */
function newCommitMessages(dir, baseSha) {
  const out = git(dir, ['log', `${baseSha}..HEAD`, '--format=%B%x00']);
  return out
    .split('\0')
    .map((m) => m.trim())
    .filter((m) => m !== '');
}

/**
 * Paths the session left modified or untracked in the scratch repository
 * (relative, forward slashes), against the fixture's last commit. Untracked
 * files are listed individually (-uall), so a new directory is not one opaque entry.
 */
function dirtyPaths(dir) {
  const out = git(dir, ['status', '--porcelain', '-uall', '-z']);
  const parts = out.split('\0').filter((x) => x !== '');
  const paths = [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    paths.push(entry.slice(3).replace(/\\/g, '/'));
    // A rename/copy entry carries its source path as the next NUL-separated field.
    if (entry[0] === 'R' || entry[0] === 'C') i += 1;
  }
  return paths;
}

module.exports = { ancestorClaudeDir, buildFixture, readFileOrNull, newCommitMessages, dirtyPaths };
