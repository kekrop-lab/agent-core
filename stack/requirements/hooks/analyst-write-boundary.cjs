#!/usr/bin/env node
/*
 * analyst-write-boundary — the write boundary of the Analyst role of the `stack/requirements` layer.
 *
 * A PreToolUse hook wired ONLY in the frontmatter of the Analyst's agent definition, so Claude Code runs it
 * while the Analyst subagent is active and never for the main session or another role. It allows a call of a
 * file-writing tool (Write, Edit, MultiEdit, NotebookEdit) whose target lies inside the requirements package and
 * denies every other one before the tool runs, the lock (`lockPath`) and the implementation facts included.
 *
 * The package is the directory `requirements.path` of `.claude/docs-facts.json`; the lock is `lockPath` of the
 * same file (default `docs/facts.lock`). A missing or unreadable file, a missing `requirements.path`, and a path
 * that is not a string, is absolute, equals the repository root or escapes it make the hook deny EVERY write with
 * a message naming the file and the key: a boundary that opens on a configuration error is no boundary.
 *
 * A target is resolved against the project root, case-insensitively on Windows and case-sensitively elsewhere, with `..` segments and symlinks followed
 * (the deepest existing ancestor is resolved for real, so a not-yet-existing file is judged by where it will
 * land). A target with no resolvable ancestor is denied.
 *
 * Not judged (exit 0, no output): a tool outside the file-writing set, and a payload without a usable path.
 * A shell command is not a file-writing tool, so this hook does not fence it (`docs-facts accept`, the only way
 * the lock is written, and git are shell commands); the Analyst's skill, the merge gate and the Reviewer's check
 * of the diff hold that edge.
 *
 * Node core only. Run: node analyst-write-boundary.cjs < payload.json
 */
'use strict';

const fs = require('fs');
const path = require('path');

const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const DOCS_CONFIG = '.claude/docs-facts.json';
const DEFAULT_LOCK = 'docs/facts.lock';

function emit(decision, reason) {
  if (decision === 'deny') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }));
  }
  process.exit(0);
}

// A repo-relative path with "/" separators that stays below the repository root. "." would open the whole
// repository, so it is a configuration error like an escape.
function normalizeRel(key, value) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${DOCS_CONFIG}: "${key}" must be a non-empty string path`);
  if (value.includes('\\')) throw new Error(`${DOCS_CONFIG}: "${key}" ("${value}") must use "/" separators`);
  const n = path.posix.normalize(value).replace(/\/+$/, '');
  if (n === '' || n === '.' || n === '..' || n.startsWith('/') || n.startsWith('../') || /^[A-Za-z]:/.test(n)) {
    throw new Error(`${DOCS_CONFIG}: "${key}" ("${value}") must be a repo-relative path below the repository root`);
  }
  return n;
}

// The package directory and the lock file, both repo-relative.
function boundaryRel(root) {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(path.join(root, DOCS_CONFIG), 'utf8'));
  } catch (e) {
    throw new Error(`${DOCS_CONFIG}: missing or unreadable (${e.code || e.message})`);
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) throw new Error(`${DOCS_CONFIG}: the top level must be a JSON object`);
  const r = doc.requirements;
  if (r === undefined) throw new Error(`${DOCS_CONFIG}: the key "requirements.path" is missing, so the requirements package is unknown`);
  if (r === null || typeof r !== 'object' || Array.isArray(r) || !('path' in r)) throw new Error(`${DOCS_CONFIG}: "requirements" must be an object with the key "path"`);
  const pkg = normalizeRel('requirements.path', r.path);
  const lock = doc.lockPath === undefined ? DEFAULT_LOCK : normalizeRel('lockPath', doc.lockPath);
  return { pkg, lock };
}

// Resolves a path the way the tool will see it: the deepest existing ancestor for real (symlinks followed),
// the not-yet-existing tail appended. Returns null when not one ancestor resolves.
function canonicalize(p) {
  let cur = p.replace(/^\\\\\?\\/, '');
  const tail = [];
  for (;;) {
    try {
      const real = fs.realpathSync(cur);
      return tail.length ? path.join(real, ...tail) : real;
    } catch (_) {
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      tail.unshift(path.basename(cur));
      cur = parent;
    }
  }
}

// Paths compare without regard to case only where the file system does not tell them apart (Windows); everywhere
// else two directories whose names differ only in case are different directories, as the merge gate sees them too.
const foldFor = (platform) => (platform === "win32" ? (s) => s.toLowerCase() : (s) => s);

// True when `child` is `parent` or lies below it.
function isEqualOrUnder(child, parent, fold) {
  // Both are normalized absolute paths, so a prefix test on a separator boundary is exact (path.relative would fold case on Windows by itself).
  const c = fold(child);
  const p = fold(parent);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

// The refusal text for `target`, or null when the write is allowed. Throws when the configuration is invalid.
function judge(root, target, platform) {
  const fold = foldFor(platform === undefined ? process.platform : platform);
  const { pkg, lock } = boundaryRel(root);
  const rootReal = canonicalize(path.resolve(root));
  const real = canonicalize(path.resolve(root, target));
  if (rootReal !== null && real !== null) {
    const lockReal = path.resolve(rootReal, lock);
    const isLock = fold(lockReal) === fold(real);
    if (!isLock && isEqualOrUnder(real, path.resolve(rootReal, pkg), fold)) return null;
  }
  return `**Blocked: \`${target}\` is outside the Analyst's write boundary.** The Analyst writes only the requirements package, \`${pkg}/\`. The lock (\`${lock}\`) is written by \`docs-facts.cjs accept\`, never by a file-writing tool; implementation facts are the Tech-Writer's, and code and tests belong to other roles. Ask the Architect when this file needs a change.`;
}

// The project root is the checkout the role works in: the nearest ancestor of the payload cwd (the cwd itself included)
// that holds a `.git` entry (a directory in the main checkout, a file in a linked worktree). CLAUDE_PROJECT_DIR is the
// MAIN checkout for a role dispatched into a worktree, so it is no root there; it is only the fallback when the payload
// has no usable cwd. Never derived from the write target: a worktree role writing into the main checkout stays refused.
function projectRoot(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const start = path.resolve(cwd);
  for (let dir = start; ; ) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return start; // no .git ancestor: the cwd itself; a missing config then fails closed
    dir = up;
  }
}

function main() {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch (_) {
    return emit('allow');
  }
  if (!input || !WRITE_TOOLS.includes(input.tool_name)) return emit('allow');
  const ti = input.tool_input;
  if (!ti || typeof ti !== 'object') return emit('allow');
  const target = [ti.file_path, ti.notebook_path].find((p) => typeof p === 'string' && p !== '');
  if (target === undefined) return emit('allow');

  const root = projectRoot(input.cwd);
  let refusal;
  try {
    refusal = judge(root, target);
  } catch (e) {
    refusal = `**Blocked: the Analyst's write boundary cannot be read.** ${e.message}. Every write is refused until the configuration is fixed: the boundary is the directory \`requirements.path\` of \`${DOCS_CONFIG}\`, and a boundary that opens on a configuration error is no boundary.`;
  }
  return emit(refusal === null ? 'allow' : 'deny', refusal);
}

if (require.main === module) main();
module.exports = { judge };
