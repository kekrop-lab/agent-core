#!/usr/bin/env node
// ui-web-icons.cjs — builds the generated style copies with the icons inlined and checks that the committed
// copies are current (the web layer, facts UI-WEB-54..58). The specification of record is that fact set;
// where this file and it differ, the contract wins.
//
// Why: Chromium does not load a CSS mask image from file://, so a mockup or a sample opened from there loses
// every icon that production delivers as a file. A copy `<name>.inline.css` of each stylesheet of the style layer and of every entity
// holds every icon `url()` as a `data:image/svg+xml,` URL, so the page shows its icons with no server.
// Production links the originals (UI-WEB-60); nothing here checks that.
//
// Owns: finding the icon `url()`s of a stylesheet, resolving and validating them, the percent-encoding of the
// file's bytes, and the byte comparison of a fresh build with the committed copies. Every other byte of a
// stylesheet is copied unchanged: the text is handled as bytes (latin1), never decoded as UTF-8, so no
// multi-byte sequence can be altered on the way through.
//
// Deliberately NOT here: the lint of the stylesheets (stylelint ignores the copies), any CI wiring
// (ci/ui-web-icons.yml), the choice of which stylesheet a page links.
//
//   node ui-web-icons.cjs [--root <dir>] build | check
//   build  writes <name>.inline.css beside every *.css under <style> and in the design/ subfolder of every entity
//          (ui-entities.cjs; a directory of the old layout is exit 2, UI-WEB-119) and removes the orphan copies (a copy whose
//          source is gone); writes and removes nothing when any icon url() is
//          an error; `ui-web-icons: wrote <N> files[, removed <M> orphans]` on success
//   check  builds again in memory; one line naming each copy that differs, is absent or is an orphan, exit 1;
//          `ui-web-icons: OK (<N> files)` otherwise. An icon error is reported in the same way as by build
// Exit: 0 success; 1 an icon error or a stale/absent copy; 2 usage error or bad config.

'use strict';

const fs = require('fs');
const path = require('path');
const { UsageError } = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { discover } = require('../../ui/tooling/ui-entities.cjs');
const { ConfigError, loadConfig, listFiles } = require('./ui-web-config.cjs');
const { CSS_IDENT, decodeIdent, asciiLower } = require('./ui-web-class-ownership.cjs');

const SUFFIX = '.inline.css';

class FailError extends Error {}

// The tokens that the scan looks at, in one pass: a comment opener, a function name with its `(` (the identifier is read whole, so `myurl(`, `-url(`
// and an identifier that merely ends in `url` are other functions, and `\75 rl(` is `url(`), and any other identifier (skipped whole: a pass that
// restarted inside it would be quadratic on a long one). The function alternative holds the identifier in a lookahead and repeats it by a
// back-reference, so a failed `(` never backtracks into the identifier. A `url()` inside a comment stays unseen, as UI-WEB-56 requires.
const TOKEN_RE = new RegExp(`/\\*|(?=(${CSS_IDENT}))\\1\\(|${CSS_IDENT}`, 'gs');
// The white space of CSS: a space, a tab, a newline, a carriage return and a form feed. `\s` also takes U+00A0, the byte 0xA0 that ends a UTF-8
// letter such as U+00E0 (this file is handled as latin1 bytes): that is a character of the file name, not white space. A vertical tab is no
// white space and no character of an unquoted url token either, so it ends the argument and the url is left as written.
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
// A `(` ends the argument too: an unquoted url token that holds one is a bad url (CSS Syntax), so a `url(` inside such a text starts a token of its own, and the
// text of an unclosed `url(` is read once, not again by every `url(` in it.
const BARE_STOP = new Set([')', '(', '"', "'", '\v', ' ', '\t', '\n', '\r', '\f']);

// The argument of the url( whose `(` ends at `from`: {argFrom, quote, arg, close, end} or null when it is not an argument and a `)` (the argument is bare
// or quoted, white space around it is kept). Index scans only, so a long run of white space is read once.
function readUrlArgument(source, from, missing) {
  const n = source.length;
  let i = from;
  while (i < n && isSpace(source[i])) i++;
  const argFrom = i;
  let quote = '';
  let arg;
  if (source[i] === '"' || source[i] === "'") {
    quote = source[i];
    // A quote that no later text closes is searched for once: `missing` remembers it.
    const end = missing[quote] ? -1 : source.indexOf(quote, i + 1);
    if (end < 0) { missing[quote] = true; return null; }
    arg = source.slice(i + 1, end);
    i = end + 1;
  } else {
    while (i < n && !BARE_STOP.has(source[i])) i++;
    arg = source.slice(argFrom, i);
  }
  let j = i;
  while (j < n && isSpace(source[j])) j++;
  if (source[j] !== ')') return null;
  return { argFrom, quote, arg, close: source.slice(i, j + 1), end: j + 1 };
}
const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;
// `.svg` in any letter case: a file named `.SVG` is an icon too and is lost from file:// just the same.
const ICON_RE = /^[^?#]*\.svg(?:[?#].*)?$/i;

// Every byte but A-Za-z0-9-_.~ as %XX in upper-case hexadecimal, so the result holds inside any quoting.
function encode(bytes) {
  let out = '';
  for (const b of bytes) {
    out += (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e
      ? String.fromCharCode(b)
      : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

// True when `abs` is `dirAbs` or lies inside it. Local on purpose: a directory named `..icons` is inside, which
// a plain `startsWith('..')` test would call outside.
function inside(dirAbs, abs) {
  const rel = path.relative(dirAbs, abs);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

// The text of a latin1 byte string as it is printed: the bytes were UTF-8 in the stylesheet, so a non-ASCII URL
// is decoded for the message only; matching and rewriting keep the byte string.
const shown = (s) => Buffer.from(s, 'latin1').toString('utf8');

// Returns {text, errors} for one stylesheet: `text` the copy (latin1 string of its bytes), `errors` the lines
// `<stylesheet>: <url>: <reason>` (without the tool prefix).
// `iconRoot` is the absolute directory the icon files of this stylesheet must lie in (UI-WEB-54): the style directory for a
// stylesheet of the style layer, the `design/` subfolder of the entity for the stylesheet of an entity; `rootName` names it
// in the reason of an error.
function inline(root, iconRoot, rel, source, rootName = 'the style directory') {
  const errors = [];
  const dir = path.dirname(path.join(root, ...rel.split('/')));
  let text = '';
  let copied = 0;
  const missing = {}; // the quotes that no later text closes
  let commentsEnd = true; // false once a comment opener finds no closer: no later one can find it either
  TOKEN_RE.lastIndex = 0;
  for (let m = TOKEN_RE.exec(source); m !== null; m = TOKEN_RE.exec(source)) {
    if (m[0] === '/*') {
      // A comment is skipped to its closer; an opener with no closer is no comment (the scan goes on after it).
      const close = commentsEnd ? source.indexOf('*/', m.index + 2) : -1;
      if (close < 0) { commentsEnd = false; continue; }
      TOKEN_RE.lastIndex = close + 2;
      continue;
    }
    if (m[1] === undefined || asciiLower(decodeIdent(m[1])) !== 'url') continue; // another identifier or function
    const a = readUrlArgument(source, m.index + m[0].length, missing);
    if (a === null) continue;
    const open = source.slice(m.index, a.argFrom);
    const replaced = convert(open, a.quote, a.arg, a.close);
    TOKEN_RE.lastIndex = a.end;
    text += source.slice(copied, m.index) + replaced;
    copied = a.end;
  }
  text += source.slice(copied);
  // The text of one url(): the data: URL form, or the text as written when it is no icon or has an error.
  function convert(open, quote, arg, close) {
    const whole = `${open}${quote}${arg}${quote}${close}`;
    // Not an icon: absolute, scheme-carrying (http:, https:, data:, a drive letter), protocol-relative, or
    // any other file type. Passed through unchanged.
    if (arg === '' || SCHEME_RE.test(arg) || arg.startsWith('/') || !ICON_RE.test(arg)) return whole;
    const fail = (reason) => { errors.push(`${rel}: ${shown(arg)}: ${reason}`); return whole; };
    if (/[?#]/.test(arg)) return fail('an icon url() with a query or a fragment cannot be inlined');
    // The path bytes are the file name as written in a UTF-8 stylesheet.
    const file = path.resolve(dir, shown(arg));
    if (!inside(iconRoot, file)) return fail(`the icon file lies outside ${rootName}`);
    let content;
    try {
      // The real paths decide containment: a symlink inside the icon root must not carry the bytes of a
      // file outside it into a committed copy. A failure here (missing file, dangling link) is "does not exist".
      const real = fs.realpathSync(file);
      if (!inside(fs.realpathSync(iconRoot), real)) return fail(`the icon file lies outside ${rootName}`);
      if (!fs.statSync(real).isFile()) return fail('the icon file does not exist');
      content = fs.readFileSync(real);
    } catch (_) {
      return fail('the icon file does not exist');
    }
    return `${open}${quote}data:image/svg+xml,${encode(content)}${quote}${close}`;
  }
  return { text, errors };
}

// The run: the copies [{rel, bytes}], the orphan copies (a `.inline.css` whose source is gone, UI-WEB-64), and
// every icon error as a throw. Reads only, so an error leaves nothing written or removed.
function prepare(root) {
  const cfg = loadConfig(root);
  const styleDir = path.join(root, ...cfg.style.split('/'));
  if (!fs.existsSync(styleDir) || !fs.statSync(styleDir).isDirectory()) {
    throw new UsageError(`the style directory ${JSON.stringify(cfg.style)} does not exist`);
  }
  const copies = [];
  const orphans = [];
  const errors = [];
  // The stylesheets of the style layer, then those of every entity (UI-WEB-55); a directory of the old layout under the
  // root ends the run with the error of the discovery (UI-WEB-119).
  const sheets = [{ dir: cfg.style, iconRoot: styleDir, rootName: 'the style directory' }];
  for (const e of discover(root).entries) {
    const dir = `${e.path}/design`;
    sheets.push({ dir, iconRoot: path.join(root, ...dir.split('/')), rootName: `the design/ subfolder ${JSON.stringify(dir)}` });
  }
  for (const { dir, iconRoot, rootName } of sheets) {
    for (const rel of listFiles(root, dir, '.css')) {
      if (rel.endsWith(SUFFIX)) {
        const source = `${rel.slice(0, -SUFFIX.length)}.css`;
        if (!fs.existsSync(path.join(root, ...source.split('/')))) orphans.push(rel);
        continue;
      }
      const source = fs.readFileSync(path.join(root, ...rel.split('/'))).toString('latin1');
      const r = inline(root, iconRoot, rel, source, rootName);
      errors.push(...r.errors);
      copies.push({ rel: `${rel.slice(0, -'.css'.length)}${SUFFIX}`, bytes: Buffer.from(r.text, 'latin1') });
    }
  }
  if (errors.length > 0) throw new FailError(errors.join('\n'));
  return { copies, orphans };
}

// All-or-nothing as far as a file system allows: every copy is written under a temporary name first, and the
// renames start only when every write succeeded, so a failing write leaves the committed copies as they were.
// A failure is one `ui-web-icons:` line, never a stack trace.
function cmdBuild(root) {
  const { copies, orphans } = prepare(root);
  const abs = (rel) => path.join(root, ...rel.split('/'));
  const temps = [];
  let current = null;
  try {
    for (const c of copies) {
      current = c.rel;
      const tmp = `${abs(c.rel)}.tmp-${process.pid}`;
      temps.push({ tmp, rel: c.rel });
      fs.writeFileSync(tmp, c.bytes);
    }
    for (const t of temps) { current = t.rel; fs.renameSync(t.tmp, abs(t.rel)); }
    for (const o of orphans) { current = o; fs.rmSync(abs(o)); }
  } catch (e) {
    for (const t of temps) fs.rmSync(t.tmp, { force: true });
    throw new FailError(`${current}: ${e.message}`);
  }
  process.stdout.write(`ui-web-icons: wrote ${copies.length} files${orphans.length > 0 ? `, removed ${orphans.length} orphans` : ''}\n`);
  return 0;
}

function cmdCheck(root) {
  const { copies, orphans } = prepare(root);
  const stale = [];
  for (const c of copies) {
    let committed = null;
    try { committed = fs.readFileSync(path.join(root, ...c.rel.split('/'))); } catch (_) { /* absent */ }
    if (committed === null) stale.push(`${c.rel} is absent; run build and commit it`);
    else if (!committed.equals(c.bytes)) stale.push(`${c.rel} differs from a fresh build; run build and commit it`);
  }
  for (const o of orphans) stale.push(`${o} is an orphan: its source stylesheet no longer exists; run build and commit the removal`);
  if (stale.length > 0) throw new FailError(stale.join('\n'));
  process.stdout.write(`ui-web-icons: OK (${copies.length} files)\n`);
  return 0;
}

const COMMANDS = { build: cmdBuild, check: cmdCheck };

function parseArgs(argv) {
  let root = process.cwd();
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') {
      if (i + 1 >= argv.length) throw new UsageError('option --root needs a directory');
      root = path.resolve(argv[++i]);
    } else if (a.startsWith('-')) {
      throw new UsageError(`unknown option ${a}`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length === 0) throw new UsageError(`missing command (one of: ${Object.keys(COMMANDS).join(', ')})`);
  if (positional.length > 1) throw new UsageError(`unexpected argument ${JSON.stringify(positional[1])}`);
  if (!Object.prototype.hasOwnProperty.call(COMMANDS, positional[0])) {
    throw new UsageError(`unknown command ${JSON.stringify(positional[0])} (one of: ${Object.keys(COMMANDS).join(', ')})`);
  }
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(root)} is not a directory`);
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  root = uiRoot.appRootOf(root);
  return { command: positional[0], root };
}

function main() {
  try {
    const { command, root } = parseArgs(process.argv.slice(2));
    process.exitCode = COMMANDS[command](root);
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`ui-web-icons: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof FailError) {
      process.stderr.write(e.message.split('\n').map((l) => `ui-web-icons: ${l}\n`).join(''));
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { inline, encode };
