#!/usr/bin/env node
// ui-translator-guard.cjs -- the write-boundary hook of the Translator role of `stack/ui`. The specification
// of record is the fact set UI-TRN-6..12; where this file and that contract differ, the contract wins.
//
// Wired ONLY in the PreToolUse frontmatter of the Translator's own agent definition (VEN-ROLE-8), so it sees the
// writes of that subagent and no other session or role. It is a PreToolUse hook: the payload arrives as JSON on
// standard input; exit 0 with no output allows the write, exit 2 with one line on standard error blocks it.
//
// A write (Write, Edit, MultiEdit, NotebookEdit) is allowed only when its target is a file under the locale
// directory (`localeDir` of `.claude/ui-locale.json`, default `locales`, any depth) or exactly one of the paths of
// the `glossary` key of `.claude/ui-translator.json`, or a scratch file in the temporary directory of the operating
// system that lies in no git working tree (ui-scratch.cjs). Everything else is refused, and so is every write while a
// config cannot be read (fail closed): an unreadable boundary must never become an open one.
//
// Node core only; no network, no git subprocess. The comparison is lexical (resolution against the project root, `.` and
// `..` folded): a symbolic link inside the locale directory that points elsewhere is not followed. The temporary
// directory allowance alone follows links.

'use strict';

const fs = require('fs');
const path = require('path');

const TRANSLATOR_CONFIG_REL = '.claude/ui-translator.json';
const LOCALE_CONFIG_REL = '.claude/ui-locale.json';
const DEFAULT_LOCALE_DIR = 'locales';

// A refusal the caller turns into exit 2 with this one line on standard error.
class Refusal extends Error {}

function readJsonObject(root, rel, required) {
  const file = path.join(root, ...rel.split('/'));
  if (!required && !fs.existsSync(file)) return null;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Refusal(`${rel} is missing or unreadable (${e.code || e.message})`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Refusal(`${rel} must be a JSON object`);
  }
  return raw;
}

// A repo-root-relative path with "/" separators that stays inside the repository (the rule the locale check
// applies to `localeDir`); returns the folded path or throws a reason.
function repoRelative(value, what) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${what} must be a non-empty string`);
  if (value.includes('\\')) throw new Error(`${what} must use "/" separators`);
  const n = path.posix.normalize(value).replace(/\/+$/, '') || '.';
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n) || n === '..' || n.startsWith('../')) {
    throw new Error(`${what} must be a repo-root-relative path inside the repository`);
  }
  return n;
}

// UI-TRN-12: the locale directory, read with the locale check's own default.
function loadLocaleDir(root) {
  const raw = readJsonObject(root, LOCALE_CONFIG_REL, false);
  if (raw === null || !Object.prototype.hasOwnProperty.call(raw, 'localeDir')) return DEFAULT_LOCALE_DIR;
  if (typeof raw.localeDir !== 'string') throw new Refusal(`${LOCALE_CONFIG_REL} key "localeDir" must be a string`);
  try {
    const dir = repoRelative(raw.localeDir, 'localeDir');
    // UI-TRN-23: a directory that folds to the repository root would put every file of the repository inside
    // the allowed set, so a one-line config slip must not open the whole boundary.
    if (dir === '.') throw new Error('localeDir must be a subdirectory of the repository, not the repository root');
    return dir;
  } catch (e) {
    throw new Refusal(`${LOCALE_CONFIG_REL} key ${e.message}`);
  }
}

// UI-TRN-10: `glossary` is the one required key, an array of file paths (it may be empty); any other key is invalid.
function loadGlossary(root) {
  const raw = readJsonObject(root, TRANSLATOR_CONFIG_REL, true);
  for (const key of Object.keys(raw)) {
    if (key !== 'glossary') throw new Refusal(`${TRANSLATOR_CONFIG_REL} has an unknown key "${key}" (the only key is "glossary")`);
  }
  if (!Array.isArray(raw.glossary)) throw new Refusal(`${TRANSLATOR_CONFIG_REL} key "glossary" is missing or not an array of paths`);
  return raw.glossary.map((entry, i) => {
    const what = `${TRANSLATOR_CONFIG_REL} key "glossary" entry ${i}`;
    if (typeof entry !== 'string' || entry.trim() === '') throw new Refusal(`${what} must be a non-empty string`);
    if (entry.includes('\\')) throw new Refusal(`${what} must use "/" separators`);
    if (entry.endsWith('/')) throw new Refusal(`${what} names a directory (trailing "/"), not a file`);
    if (entry.startsWith('/') || /^[A-Za-z]:/.test(entry)) throw new Refusal(`${what} must be repo-root-relative, not absolute`);
    if (entry.split('/').includes('..')) throw new Refusal(`${what} must not contain a ".." segment`);
    return entry;
  });
}

// UI-TRN-9: whether paths under `root` compare without regard to case. Measured on the real file system when
// the root's own name has a letter to flip (the same directory reached under two spellings is one inode);
// otherwise the platform default.
function isCaseInsensitive(root) {
  const platformDefault = process.platform === 'win32' || process.platform === 'darwin';
  const base = path.basename(root);
  const flipped = base.replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
  if (flipped === base) return platformDefault;
  try {
    const a = fs.statSync(root);
    const b = fs.statSync(path.join(path.dirname(root), flipped));
    if (a.ino === 0) return platformDefault;
    return a.ino === b.ino && a.dev === b.dev;
  } catch {
    return false; // the flipped spelling does not exist: a case-sensitive file system
  }
}

function targetOf(payload) {
  const input = payload && typeof payload === 'object' ? payload.tool_input : null;
  if (input === null || typeof input !== 'object') return null;
  const key = payload.tool_name === 'NotebookEdit' ? 'notebook_path' : 'file_path';
  const value = input[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

// The project root is the checkout the role works in: the nearest ancestor of the payload cwd (the cwd itself included)
// that holds a `.git` entry (a directory in the main checkout, a file in a linked worktree). CLAUDE_PROJECT_DIR is the
// MAIN checkout for a role dispatched into a worktree, so it is no root there; it is only the fallback when the payload
// has no usable cwd, then the process cwd. Never derived from the write target.
function projectRoot(payloadCwd, env, processCwd) {
  if (typeof payloadCwd !== 'string' || payloadCwd === '') return path.resolve(env.CLAUDE_PROJECT_DIR || processCwd);
  const start = path.resolve(payloadCwd);
  for (let dir = start; ; ) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return start; // no .git ancestor: the cwd itself; a missing config then fails closed
    dir = up;
  }
}

function decide(stdinText, env, cwd) {
  let payload;
  try {
    payload = JSON.parse(stdinText);
  } catch {
    throw new Refusal('the hook payload is not valid JSON, so the write target cannot be checked');
  }
  const target = targetOf(payload);
  if (target === null) throw new Refusal('the hook payload names no write target (tool_input.file_path / notebook_path)');

  const root = projectRoot(payload && payload.cwd, env, cwd);
  // UI-ROOT-12, UI-ROOT-13: the configuration files are read from the repository root and the paths in them lie below
  // the application root, which is the project root without a layout file. Required here, inside the judged call, so a
  // module that cannot be loaded or a layout file that cannot be used blocks the write (an exit 1 at load time would not).
  let roots;
  try {
    roots = require('./ui-root.cjs').resolveRoots(root);
  } catch (e) {
    throw new Refusal(e.message);
  }
  const localeDir = loadLocaleDir(roots.repoRoot);
  const glossary = loadGlossary(roots.repoRoot);

  const fold = isCaseInsensitive(root) ? (p) => p.toLowerCase() : (p) => p;
  const abs = fold(path.resolve(root, target));
  const dirAbs = fold(path.resolve(roots.appRoot, ...localeDir.split('/')));
  const underLocaleDir = abs.startsWith(dirAbs + path.sep) || abs.startsWith(dirAbs + '/');
  const isGlossary = glossary.some((g) => fold(path.resolve(roots.appRoot, ...g.split('/'))) === abs);
  if (underLocaleDir || isGlossary) return;
  // Required here, inside the judged call: a module that cannot be loaded blocks the write.
  if (require('./ui-scratch.cjs').allowsScratch(root, target)) return;

  const allowed = [`files under ${localeDir}/`].concat(glossary.map((g) => g));
  throw new Refusal(`the Translator may not write ${target}; allowed: ${allowed.join(', ')}, or a scratch file in the temporary directory outside any git working tree`);
}

function main() {
  let stdinText = '';
  try {
    stdinText = fs.readFileSync(0, 'utf8');
  } catch {
    stdinText = ''; // no readable payload: decide() refuses it as invalid JSON
  }
  try {
    decide(stdinText, process.env, process.cwd());
  } catch (e) {
    // Any failure, an unexpected one included, blocks: a guard that cannot decide must not allow.
    const why = e instanceof Refusal ? e.message : `the write boundary could not be evaluated (${e.message})`;
    process.stderr.write(`Blocked by the Translator write boundary: ${why}\n`);
    process.exit(2);
  }
  process.exit(0);
}

main();
