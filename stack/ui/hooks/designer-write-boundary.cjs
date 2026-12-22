#!/usr/bin/env node
/*
 * designer-write-boundary — the write boundary of the Designer role of the `stack/ui` layer.
 *
 * A PreToolUse hook wired ONLY in the frontmatter of the Designer's agent definition, so Claude Code runs it
 * while the Designer subagent is active and never for the main session or another role. It allows a call of a
 * file-writing tool (Write, Edit, MultiEdit, NotebookEdit) whose target lies inside the style layer, the design
 * directory or the `design/` subfolder of an entity folder, or a scratch file in the temporary directory of the
 * operating system that lies in no git working tree (ui-scratch.cjs), and denies every other one before the tool runs.
 *
 * Paths come from the project:
 *   .claude/ui-design.json   optional keys: `styleLayer` (array of repo-relative files or directories, default
 *                            none) and `designDir` (one repo-relative directory, default "design")
 *   the `design/` subfolder of an entity folder is recognised by the path alone, by the five shapes of
 *   ui-entities.cjs (levelOfPath), so the first file of a new entity, which has no passport yet, is writable.
 *   No key of .claude/ui-linkage.json is read: no directory of the palette or of the screen stylesheets is
 *   configured any more.
 * An absent file means the defaults. An unreadable file, an unknown key (ui-design.json) or a value of the wrong
 * type denies EVERY write with a message naming the file and the key: a boundary that opens on a configuration
 * error is no boundary. A configured path naming the repository root itself is such an error too.
 *
 * A target is resolved against the project root, case-insensitively, with `..` segments and symlinks followed
 * (the deepest existing ancestor is resolved for real, so a not-yet-existing file is judged by where it will land).
 * A link whose own target does not exist is followed, never taken as a new file. A target with no resolvable
 * ancestor is denied.
 *
 * With the project layout file naming an `appRoot`, every path above is judged below that application root and a
 * path of the right shape outside it is no entity folder (UI-ROOT-11); the `.claude/` configuration files are read from
 * the repository root. A layout file that cannot be used refuses every write like any other configuration error
 * (UI-ROOT-13). Without the file the project root is the application root and the verdicts are the ones above.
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

// The allowed repo-relative paths, in the order style layer, design directory. The `design/` subfolders of the
// entities are not a list: they are recognised from the target path (inEntityDesign).
function allowedRel(repoRoot) {
  const design = readConfig(repoRoot, DESIGN_CONFIG) || {};
  for (const k of Object.keys(design)) {
    if (!DESIGN_KEYS.includes(k)) throw new Error(`${DESIGN_CONFIG}: unknown key "${k}" (allowed: ${DESIGN_KEYS.join(', ')})`);
  }
  let styleLayer = [];
  if (design.styleLayer !== undefined) {
    if (!Array.isArray(design.styleLayer)) throw new Error(`${DESIGN_CONFIG}: "styleLayer" must be an array of repo-relative paths`);
    styleLayer = design.styleLayer.map((p) => normalizeRel(DESIGN_CONFIG, 'styleLayer', p));
  }
  const designDir = design.designDir === undefined ? 'design' : normalizeRel(DESIGN_CONFIG, 'designDir', design.designDir);
  return [...styleLayer, designDir];
}

// True when the real path `real` lies inside the `design/` subfolder of an entity folder: some ancestor segment
// `design` whose parent folder, relative to the project root, is one of the five entity shapes (UI-ENT-2). The
// shapes are matched on the lowercased relative path, so the case-insensitive boundary holds here too. The
// entity module is required here, inside the judged call, so a module that cannot be loaded denies the write
// instead of opening the boundary.
function inEntityDesign(rootReal, real) {
  const rel = path.relative(rootReal, real);
  if (rel === '' || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return false;
  const segs = rel.split(path.sep).map((s) => s.toLowerCase());
  const { levelOfPath } = require('../tooling/ui-entities.cjs');
  // at least one segment must follow `design`: the subfolder itself is no file to write
  for (let i = 1; i < segs.length - 1; i++) {
    if (segs[i] === 'design' && levelOfPath(segs.slice(0, i).join('/')).level !== null) return true;
  }
  return false;
}

// Resolves a path the way the tool will see it: the deepest existing ancestor for real (symlinks followed),
// the not-yet-existing tail appended. Returns null when not one ancestor resolves. A link that does not resolve
// (its target does not exist) is no new file: where it leads is asked of ui-scratch.cjs.
function canonicalize(p) {
  let cur = p.replace(/^\\\\\?\\/, '');
  const tail = [];
  for (;;) {
    try {
      const real = fs.realpathSync(cur);
      return tail.length ? path.join(real, ...tail) : real;
    } catch (_) {
      if (isLink(cur)) {
        const real = require('../tooling/ui-scratch.cjs').landing(cur);
        return real === null ? null : path.join(real, ...tail);
      }
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      tail.unshift(path.basename(cur));
      cur = parent;
    }
  }
}

function isLink(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch (_) { return false; }
}

// True when `child` is `parent` or lies below it, case-insensitively.
function isEqualOrUnder(child, parent) {
  const rel = path.relative(parent.toLowerCase(), child.toLowerCase());
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// The two roots of the project (UI-ROOT-1): both are the project root unless the layout file names an `appRoot`.
function uiRootOf(root) {
  let uiRoot;
  try {
    uiRoot = require('../tooling/ui-root.cjs');
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') throw e;
    return { repoRoot: root, appRoot: root };
  }
  return uiRoot.resolveRoots(root);
}

// The refusal text for `target`, or null when the write is allowed. Throws when the configuration is invalid.
function judge(root, target) {
  // Required here, inside the judged call, so a module that cannot be loaded or a layout file that cannot be used
  // denies the write instead of opening the boundary. The module ships with this hook in the layer; the one place where it is absent is a
  // hook copied alone (the drift guard of a consumer reports a missing file), and there the project root is both roots, as it was.
  const roots = uiRootOf(root);
  const rel = allowedRel(roots.repoRoot);
  // The allowed paths and the entity shapes lie below the application root, which is the project root without a layout file.
  const rootReal = canonicalize(path.resolve(roots.appRoot));
  const real = canonicalize(path.resolve(root, target));
  if (rootReal !== null && real !== null && rel.some((r) => isEqualOrUnder(real, path.resolve(rootReal, r)))) return null;
  if (rootReal !== null && real !== null && inEntityDesign(rootReal, real)) return null;
  // Required only here: a module that cannot be loaded denies the write.
  if (require('../tooling/ui-scratch.cjs').allowsScratch(root, target)) return null;
  return `**Blocked: \`${target}\` is outside the Designer's write boundary.** The Designer writes only the style layer, the design directory and the \`design/\` subfolder of an entity folder: ${[...rel, '<entity folder>/design'].join(', ')}, or a scratch file in the temporary directory of the operating system that lies in no git working tree. Component logic, tests, scripts and documents belong to other roles, and component logic to the Coder. Ask the Architect when this file needs a change.`;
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
