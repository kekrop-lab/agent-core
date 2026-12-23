// VENDORED from agent-core@v2.67.0 — do not edit here; open a task in agent-core
/*
 * project-layout — the one reader of `.claude/project-layout.json`, the project-owned file whose single
 * key `appRoot` names the directory (relative to the repository root) that holds the application
 * sources (the TOOL-ROOT facts). Every script that needs the application root asks this module; no other
 * node script parses the file, and bootstrap.sh validates the file with the copy of this module that
 * the pinned tag ships, so the rules live in exactly one place.
 *
 * Classified vendoring-engine, Task #1380 — a library plus a small CLI. bootstrap.sh runs the CLI out of
 * the pinned tag; the UI and Java scripts require the library through the same relative path in this
 * repository and in a consumer (`../../../tooling/project-layout.cjs` from `stack/<layer>/tooling/`).
 *
 * Library:
 *   parseLayout(text)        pure; validates the TEXT of the file and returns the value: `.` for the
 *                            repository root, otherwise a normalized relative path such as `app` or
 *                            `apps/web`. Throws LayoutError (message names the file, the key and the fix)
 *                            on unparseable JSON, a non-object, an unknown key, a non-string `appRoot`
 *                            or a value outside the accepted form. It reads nothing from disk, so a
 *                            caller that holds the text from elsewhere (a tracker guard that read the
 *                            file from the host at a ref) uses it directly.
 *   resolve(startDir)        from a starting directory returns { repoRoot, appRoot, value }, the two
 *                            absolute directories and the value. Without a layout file that names a
 *                            non-root `appRoot` both directories are `startDir` itself, unchanged. With
 *                            one, the file is searched in `startDir` and its ancestors up to the first
 *                            directory holding `.git` (inclusive, never above it), so a command started
 *                            in the application root, in the repository root or in any other folder of
 *                            the work tree gets the same pair. Throws LayoutError on a bad file or when
 *                            the configured directory does not exist.
 *   LAYOUT_FILE              the path of the file below the repository root.
 *
 * CLI (one line on stdout, on failure `ERROR: <message>` on stderr and exit 1):
 *   node project-layout.cjs value --file <path>
 *       Validates the file's text (form only, no directory check; an absent file means `.`) and prints
 *       the value. bootstrap.sh runs this in its preflight, where the directory may not exist yet.
 *   node project-layout.cjs value|app-root|repo-root [--from <dir>]
 *       Resolves from <dir> (default: the current directory) and prints the value, the absolute
 *       application root or the absolute repository root.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const LAYOUT_FILE = '.claude/project-layout.json';
const KEY = 'appRoot';
const SEGMENT = /^[A-Za-z0-9._-]+$/;

class LayoutError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LayoutError';
  }
}

function fail(what, fix) {
  throw new LayoutError(`${LAYOUT_FILE}: ${what}; ${fix}`);
}

// The value is written into YAML (the manifest line, CI paths) and into shell, so the form is a narrow
// whitelist rather than a blacklist of dangerous characters.
function checkValue(value) {
  const fixForm = `set "${KEY}" to a relative directory such as "app" or "apps/web" (/-separated, letters, digits, ., _ and -), or "." for the repository root`;
  if (typeof value !== 'string') {
    fail(`key "${KEY}" must be a string, got ${value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value}`, fixForm);
  }
  if (value === '.') return value;
  const segments = value.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..' || seg.endsWith('.') || !SEGMENT.test(seg)) {
      fail(`key "${KEY}" has the invalid value ${JSON.stringify(value)} (a normalized relative path is required: no leading or trailing /, no empty, . or .. segment, no segment ending with a dot, no backslash, no character outside [A-Za-z0-9._-])`, fixForm);
    }
  }
  // .claude, docs and .git belong to the instruction layers, the fact corpus and the git metadata and stay in the repository root.
  const first = segments[0].toLowerCase();
  if (first === '.claude' || first === 'docs' || first === '.git') {
    fail(`key "${KEY}" has the value ${JSON.stringify(value)}, which is .claude, docs or .git or below them (those folders stay in the repository root)`, `choose another folder for the application, such as "app"`);
  }
  return value;
}

function parseLayout(text) {
  // The drift guard reads the value as a literal with awk, never through a JSON parser. A backslash could make the
  // parsed value differ from that literal (an escape), and a repeated key makes a parser take the last occurrence
  // where the guard takes the first, so both are refused: every accepted file has one literal value both read alike.
  if (text.includes('\\')) {
    fail(`the text holds a backslash (an escape would make the drift guard read another value than the parser): ${JSON.stringify(text.slice(0, 80))}`,`write the value of "${KEY}" plainly, such as { "${KEY}": "app" }, with no backslash anywhere in the file`);
  }
  if ((text.match(/"appRoot"[ \t\r\n]*:/g) || []).length > 1) {
    fail(`key "${KEY}" appears more than once`, `keep a single "${KEY}" key`);
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    fail(`the file is not parseable JSON (${e.message})`, `write it as a JSON object such as { "${KEY}": "app" }, or delete the file for the repository root`);
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    fail('the top-level value is not a JSON object', `write it as a JSON object such as { "${KEY}": "app" }`);
  }
  for (const k of Object.keys(doc)) {
    if (k !== KEY) {
      fail(`unknown key ${JSON.stringify(k)} (the only accepted key is "${KEY}")`, `remove the key ${JSON.stringify(k)}`);
    }
  }
  if (!Object.prototype.hasOwnProperty.call(doc, KEY)) return '.';
  return checkValue(doc[KEY]);
}

function readLayoutFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    throw new LayoutError(`${LAYOUT_FILE}: cannot read ${file} (${e.message}); fix the file permissions or delete the file`);
  }
  return text;
}

// The nearest layout file from `startDir` upwards, stopping at the first directory that holds `.git`
// (inclusive): the search never leaves the work tree, so a stray file in a parent of the checkout is never
// read. With no such ancestor only `startDir` is examined.
function findLayout(startDir) {
  let ceiling = null;
  for (let dir = startDir; ; ) {
    if (fs.existsSync(path.join(dir, '.git'))) { ceiling = dir; break; }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  for (let dir = startDir; ; ) {
    const text = readLayoutFile(path.join(dir, LAYOUT_FILE));
    if (text !== null) return { dir, text };
    if (ceiling === null || dir === ceiling) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function resolve(startDir) {
  const start = path.resolve(startDir);
  const found = findLayout(start);
  const value = found ? parseLayout(found.text) : '.';
  // `.`, an absent key and an absent file are the same thing: nothing is rebased, so an explicit --root, a
  // fixture or a working directory behaves exactly as it did before the setting existed.
  if (value === '.') return { repoRoot: start, appRoot: start, value };
  const appRoot = path.join(found.dir, ...value.split('/'));
  let isDir = false;
  try { isDir = fs.statSync(appRoot).isDirectory(); } catch (_) { isDir = false; }
  if (!isDir) {
    fail(`key "${KEY}" names ${JSON.stringify(value)}, but the directory ${appRoot} does not exist or is not a directory`, `create the directory or correct the value of "${KEY}"`);
  }
  return { repoRoot: found.dir, appRoot, value };
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] !== '--file' && rest[i] !== '--from') throw new LayoutError(`unknown argument ${JSON.stringify(rest[i])}`);
    if (rest[i + 1] === undefined) throw new LayoutError(`${rest[i]} needs a value`);
    opts[rest[i].slice(2)] = rest[i + 1];
  }
  if (cmd === 'value' && opts.file !== undefined) {
    const text = readLayoutFile(opts.file);
    return text === null ? '.' : parseLayout(text);
  }
  if (cmd === 'value' || cmd === 'app-root' || cmd === 'repo-root') {
    const r = resolve(opts.from !== undefined ? opts.from : process.cwd());
    return cmd === 'value' ? r.value : cmd === 'app-root' ? r.appRoot : r.repoRoot;
  }
  throw new LayoutError('usage: project-layout.cjs value --file <path> | value|app-root|repo-root [--from <dir>]');
}

if (require.main === module) {
  try {
    process.stdout.write(main(process.argv.slice(2)) + '\n');
  } catch (e) {
    if (!(e instanceof LayoutError)) throw e;
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exit(1);
  }
}

module.exports = { LAYOUT_FILE, LayoutError, parseLayout, resolve };
