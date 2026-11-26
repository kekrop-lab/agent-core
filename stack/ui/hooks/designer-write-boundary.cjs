#!/usr/bin/env node
/*
 * designer-write-boundary — the write boundary of the Designer role of the `stack/ui` layer.
 *
 * A PreToolUse hook wired ONLY in the frontmatter of the Designer's agent definition, so Claude Code runs it
 * while the Designer subagent is active and never for the main session or another role. It allows a call of a
 * file-writing tool (Write, Edit, MultiEdit, NotebookEdit) whose target lies inside the style layer, the design
 * directory, the palette directory or the screen stylesheet directory, and denies every other one before the tool runs.
 *
 * Paths come from the project:
 *   .claude/ui-design.json   optional keys: `styleLayer` (array of repo-relative files or directories, default
 *                            none) and `designDir` (one repo-relative directory, default "design")
 *   .claude/ui-linkage.json  the `palette` (default "design/palette") and `screenStyles` (default "design/style/screens") keys only; the other keys belong to the
 *                            linkage check
 * An absent file means the defaults. An unreadable file, an unknown key (ui-design.json) or a value of the wrong
 * type denies EVERY write with a message naming the file and the key: a boundary that opens on a configuration
 * error is no boundary. A configured path naming the repository root itself is such an error too.
 *
 * A target is resolved against the project root, case-insensitively, with `..` segments and symlinks followed
 * (the deepest existing ancestor is resolved for real, so a not-yet-existing file is judged by where it will land).
 * A target with no resolvable ancestor is denied.
 *
 * Not judged (exit 0, no output): a tool outside the file-writing set, and a payload without a usable path.
 * A shell command is not a file-writing tool, so this hook does not fence it; the Designer's skill and the
 * Reviewer's check of the diff hold that edge.
 *
 * Node core only. Run: node designer-write-boundary.cjs < payload.json
 */
'use strict';

const fs = require('fs');
const path = require('path');

const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const DESIGN_CONFIG = '.claude/ui-design.json';
const LINKAGE_CONFIG = '.claude/ui-linkage.json';
const DESIGN_KEYS = ['styleLayer', 'designDir'];

function emit(decision, reason) {
  if (decision === 'deny') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }));
  }
  process.exit(0);
}

// A repo-relative path with "/" separators that stays below the repository root. "." would open the whole
// repository, which is no style layer or design directory, so it is a configuration error like an escape.
function normalizeRel(file, key, value) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${file}: "${key}" must be a non-empty string path`);
  if (value.includes('\\')) throw new Error(`${file}: "${key}" ("${value}") must use "/" separators`);
  const n = path.posix.normalize(value).replace(/\/+$/, '');
  if (n === '' || n === '.' || n === '..' || n.startsWith('/') || n.startsWith('../') || /^[A-Za-z]:/.test(n)) {
    throw new Error(`${file}: "${key}" ("${value}") must be a repo-relative path below the repository root`);
  }
  return n;
}

// The parsed JSON object of a config file; null when the file is absent.
function readConfig(root, rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return null;
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${rel}: unreadable (${e.message})`);
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) throw new Error(`${rel}: the top level must be a JSON object`);
  return doc;
}

// The allowed repo-relative paths, in the order style layer, design directory, palette directory, screen stylesheet directory.
function allowedRel(root) {
  const design = readConfig(root, DESIGN_CONFIG) || {};
  for (const k of Object.keys(design)) {
    if (!DESIGN_KEYS.includes(k)) throw new Error(`${DESIGN_CONFIG}: unknown key "${k}" (allowed: ${DESIGN_KEYS.join(', ')})`);
  }
  let styleLayer = [];
  if (design.styleLayer !== undefined) {
    if (!Array.isArray(design.styleLayer)) throw new Error(`${DESIGN_CONFIG}: "styleLayer" must be an array of repo-relative paths`);
    styleLayer = design.styleLayer.map((p) => normalizeRel(DESIGN_CONFIG, 'styleLayer', p));
  }
  const designDir = design.designDir === undefined ? 'design' : normalizeRel(DESIGN_CONFIG, 'designDir', design.designDir);
  const linkage = readConfig(root, LINKAGE_CONFIG) || {};
  const palette = linkage.palette === undefined ? 'design/palette' : normalizeRel(LINKAGE_CONFIG, 'palette', linkage.palette);
  // The screen stylesheets belong to the Designer even when no styleLayer entry covers them.
  const screenStyles = linkage.screenStyles === undefined ? 'design/style/screens' : normalizeRel(LINKAGE_CONFIG, 'screenStyles', linkage.screenStyles);
  return [...styleLayer, designDir, palette, screenStyles];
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

// True when `child` is `parent` or lies below it, case-insensitively.
function isEqualOrUnder(child, parent) {
  const rel = path.relative(parent.toLowerCase(), child.toLowerCase());
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// The refusal text for `target`, or null when the write is allowed. Throws when the configuration is invalid.
function judge(root, target) {
  const rel = allowedRel(root);
  const rootReal = canonicalize(path.resolve(root));
  const real = canonicalize(path.resolve(root, target));
  if (rootReal !== null && real !== null && rel.some((r) => isEqualOrUnder(real, path.resolve(rootReal, r)))) return null;
  return `**Blocked: \`${target}\` is outside the Designer's write boundary.** The Designer writes only the style layer, the design directory, the palette directory and the screen stylesheet directory: ${rel.join(', ')}. Component logic, tests, scripts and documents belong to other roles, and component logic to the Coder. Ask the Architect when this file needs a change.`;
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
    refusal = `**Blocked: the Designer's write boundary cannot be read.** ${e.message}. Every write is refused until the configuration is fixed: it names the style layer and the design directory the Designer may write, and a boundary that opens on a configuration error is no boundary.`;
  }
  return emit(refusal === null ? 'allow' : 'deny', refusal);
}

main();
