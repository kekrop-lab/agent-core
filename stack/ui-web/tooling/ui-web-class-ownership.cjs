#!/usr/bin/env node
// ui-web-class-ownership.cjs — an element stylesheet never targets a class owned by another element
// (facts UI-WEB-74..88; the static enforcement of UI-WEB-70).
//
//   node ui-web-class-ownership.cjs [--root <dir>]
//
// Ownership (UI-WEB-74): the classes of an element are the class names in the state samples of every element
// spec on the nodes whose nearest `data-ds` ancestor-or-self carries that element's ID (an `@<version>` suffix
// is ignored). A class under a nested `data-ds="<other ID>"` root belongs to that other element.
// Finding (UI-WEB-75): a selector in a stylesheet an element's spec names under `styles` that uses a class owned
// by another element and not by this one. Classes inside :is() :where() :not() :has() and inside @media,
// @container, @supports and the like count (UI-WEB-77); a class owned by both elements and a class owned by
// no element are not findings (UI-WEB-76). Not checked (UI-WEB-78): the generated `*.inline.css` copies, the
// stylesheets of the `tokens` and `globalBase` lists of `.claude/ui-affected.json`, the `tokens.css` of the
// style directory, and a `styles` pointer that is not a `.css` file (the platform's business, UI-PAL-9).
// Not caught (UI-WEB-81): a selector by tag name or attribute, a class that appears in no sample, the names
// that stay global by nature (@keyframes, @font-face).
//
// Scope rule (UI-WEB-83..86): every element stylesheet holds all its style rules inside exactly one top-level
// `@scope ([data-ds="<ID>"], [data-ds^="<ID>@"]) to ([data-ds]) { ... }` block: the root is exactly that pair,
// in that order, so it matches the component tag `<ID>` and the Designer's versioned tag `<ID>@<version>`;
// whitespace inside the parentheses and around the comma is not significant. Outside the block only @keyframes,
// @font-face and @property are allowed (UI-WEB-84). Findings (UI-WEB-85, UI-WEB-86): no block, more than one
// top-level block, a nested @scope, a root other than that pair, a missing or different limit, a rule outside the block.
//
// Findings, one per line on stdout, sorted:
//   OWNERSHIP <stylesheet> <ID>: selector "<selector>" uses class ".<name>" owned by <ID>[, <ID>]
//   SCOPE <stylesheet> <ID>: <what is wrong>[ (line N)]   the scope rule (UI-WEB-85, UI-WEB-86)
//   UNPARSEABLE <file>: <reason>        a stylesheet or sample the parser rejects (UI-WEB-80)
//   MALFORMED <spec>: <reason>          a spec the palette reader rejects, a pointer to a missing file included
// Exit: 0 clean; 1 findings; 2 usage error or bad config. The parsers are dependency-free on purpose: the
// check needs no npm install, and the shipped stylelint only judges values (UI-WEB-13).

'use strict';

const fs = require('fs');
const path = require('path');
const { readPalette, malformedLines, cmp, UsageError } = require('../../ui/tooling/ui-linkage.cjs');
const { loadConfig: loadAffectedConfig, matchEntry } = require('../../ui/tooling/ui-affected.cjs');
const { ConfigError, loadConfig } = require('./ui-web-config.cjs');

class ParseError extends Error {}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);

// ---------------------------------------------------------------------------
// HTML sample -> Map owner ID -> Set of class names
// ---------------------------------------------------------------------------

// One tag at `i` (text[i] === '<' and a name follows): returns {name, attrs, selfClosing, end}. An attribute
// value or a tag that runs to the end of the text is a parse error, never a quiet cut.
function readTag(text, i) {
  let j = i + 1;
  const nameStart = j;
  while (j < text.length && !/[\s/>]/.test(text[j])) j++;
  const name = text.slice(nameStart, j).toLowerCase();
  const attrs = new Map();
  let selfClosing = false;
  for (;;) {
    while (j < text.length && /\s/.test(text[j])) j++;
    if (j >= text.length) throw new ParseError(`the tag <${name}> is not closed`);
    if (text[j] === '>') return { name, attrs, selfClosing, end: j + 1 };
    if (text[j] === '/') {
      selfClosing = text[j + 1] === '>';
      j++;
      continue;
    }
    const s = j;
    while (j < text.length && !/[\s=/>]/.test(text[j])) j++;
    if (j === s) { j++; continue; }
    const attr = text.slice(s, j).toLowerCase();
    let value = '';
    let k = j;
    while (k < text.length && /\s/.test(text[k])) k++;
    if (text[k] === '=') {
      k++;
      while (k < text.length && /\s/.test(text[k])) k++;
      const q = text[k];
      if (q === '"' || q === "'") {
        const close = text.indexOf(q, k + 1);
        if (close < 0) throw new ParseError(`an attribute value of <${name}> is not closed`);
        value = text.slice(k + 1, close);
        j = close + 1;
      } else {
        const v = k;
        while (k < text.length && !/[\s>]/.test(text[k])) k++;
        value = text.slice(v, k);
        j = k;
      }
    }
    if (!attrs.has(attr)) attrs.set(attr, value);
  }
}

function ownedClasses(text) {
  const owned = new Map();
  // Open elements: the owner (nearest data-ds ancestor-or-self ID, or null) is inherited from the parent.
  const stack = [{ name: '#root', owner: null }];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) {
      const close = text.indexOf('-->', lt + 4);
      if (close < 0) throw new ParseError('a comment is not closed');
      i = close + 3;
      continue;
    }
    if (text[lt + 1] === '!' || text[lt + 1] === '?') {
      const close = text.indexOf('>', lt);
      if (close < 0) throw new ParseError('a declaration is not closed');
      i = close + 1;
      continue;
    }
    if (text[lt + 1] === '/') {
      const close = text.indexOf('>', lt);
      if (close < 0) throw new ParseError('an end tag is not closed');
      const name = text.slice(lt + 2, close).trim().toLowerCase();
      // An end tag closes the nearest open element of that name; a stray one is ignored as a browser does.
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) { stack.length = k; break; }
      }
      i = close + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(text[lt + 1] || '')) { i = lt + 1; continue; } // a bare "<" in text
    const tag = readTag(text, lt);
    let owner = stack[stack.length - 1].owner;
    if (tag.attrs.has('data-ds')) {
      const id = tag.attrs.get('data-ds').trim().split('@')[0];
      if (id !== '') owner = id;
    }
    if (owner !== null && tag.attrs.has('class')) {
      if (!owned.has(owner)) owned.set(owner, new Set());
      for (const c of tag.attrs.get('class').split(/\s+/)) if (c !== '') owned.get(owner).add(c);
    }
    i = tag.end;
    if (VOID.has(tag.name) || tag.selfClosing) continue;
    if (RAW_TEXT.has(tag.name)) {
      // The content is text, not markup: skip to the end tag; its absence is a parse error.
      const re = new RegExp(`</${tag.name}[\\s>]`, 'i');
      const m = re.exec(text.slice(i));
      if (m === null) throw new ParseError(`<${tag.name}> is not closed`);
      i += m.index;
      continue;
    }
    stack.push({ name: tag.name, owner });
  }
  return owned;
}

// ---------------------------------------------------------------------------
// CSS -> [{selector, classes}] for every rule prelude, at any depth
// ---------------------------------------------------------------------------

// Decodes the CSS escapes of an identifier: `\31 ` (hex, one optional trailing space) and `\:` (any other char).
function decodeIdent(s) {
  return s.replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?|\\(.)/gs, (_, hex, ch) => (hex === undefined ? ch : String.fromCodePoint(Number.parseInt(hex, 16) || 0xfffd)));
}

// The classes of one selector text; strings and attribute selectors are skipped, so a `.` inside them is no class.
function classesOf(selector) {
  const out = [];
  let i = 0;
  while (i < selector.length) {
    const c = selector[i];
    if (c === '"' || c === "'") {
      i++;
      while (i < selector.length && selector[i] !== c) i += selector[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '[') {
      let q = null;
      i++;
      while (i < selector.length && (q !== null || selector[i] !== ']')) {
        if (q !== null) { if (selector[i] === q) q = null; } else if (selector[i] === '"' || selector[i] === "'") q = selector[i];
        i += selector[i] === '\\' ? 2 : 1;
      }
      i++;
    } else if (c === '\\') {
      i += 2;
    } else if (c === '.') {
      const m = /^(?:[A-Za-z0-9_\u0080-￿-]|\\[0-9a-fA-F]{1,6}[ \t\n]?|\\.)+/s.exec(selector.slice(i + 1));
      // `.5` is a number (a keyframe offset), not a class; an identifier does not start with a digit.
      if (m !== null && !/^[0-9]/.test(m[0]) && !/^-[0-9]/.test(m[0])) {
        out.push(decodeIdent(m[0]));
        i += 1 + m[0].length;
      } else {
        i++;
      }
    } else {
      i++;
    }
  }
  return out;
}

// Splits a prelude into its comma-separated complex selectors (commas inside () or [] do not split).
function splitSelectors(prelude) {
  const parts = [];
  let depth = 0;
  let from = 0;
  let quote = null;
  for (let i = 0; i < prelude.length; i++) {
    const c = prelude[i];
    if (quote !== null) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '\\') i++;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { parts.push(prelude.slice(from, i)); from = i + 1; }
  }
  parts.push(prelude.slice(from));
  return parts.map((p) => p.replace(/\s+/g, ' ').trim()).filter((p) => p !== '');
}

// True when the first non-space character at `from` is a quote (a quoted url("...") is read as a string).
function quotedAfter(css, from) {
  const re = /\s*["']/y;
  re.lastIndex = from;
  return re.test(css);
}

// Stands in the prelude buffer of `scanCss` for a CSS comment (a private-use character, never a part of real prelude text).
const COMMENT_MARK = '\uE000';
const COMMENT_MARK_G = /\uE000/g;

// Scans a stylesheet once. Returns `found` ([{selector, classes}] for every rule prelude, at any depth) and
// `blocks` ([{prelude, depth, line}] for every block-opening prelude; depth 0 is the top level).
function scanCss(css) {
  const found = [];
  const blocks = [];
  let buf = '';
  let bufFrom = -1; // the offset of the first significant character of the current prelude (for its line)
  let depthBlocks = 0;
  let parens = 0;
  let i = 0;
  const flush = (opensBlock) => {
    // `buf` keeps a COMMENT_MARK where a comment stood. Every use but the scope root sees a plain space; the scope root
    // sees the mark, because a comment inside the root is not whitespace (UI-WEB-83).
    const raw = buf.trim();
    buf = buf.replace(COMMENT_MARK_G, ' ');
    const prelude = buf.trim();
    const from = bufFrom;
    buf = '';
    bufFrom = -1;
    // A block-opening prelude at any depth, and a top-level statement at-rule (`@import ...;`, `@layer a;`): the
    // latter is no block but is judged by the same "outside the block" rule (UI-WEB-84).
    const statement = !opensBlock && depthBlocks === 0 && prelude.startsWith('@');
    if ((opensBlock || statement) && prelude !== '') {
      let line = 1;
      for (let k = 0; k < from; k++) if (css.charCodeAt(k) === 10) line++;
      blocks.push({ prelude: prelude.replace(/\s+/g, ' '), raw, depth: depthBlocks, line, statement });
    }
    // The prelude of an at-rule is no selector, except `@scope (<root>) to (<limit>)`, which holds two.
    if (!opensBlock || prelude === '') return;
    const body = /^@scope\b/i.test(prelude) ? prelude.replace(/^@scope\b/i, '') : (prelude.startsWith('@') ? '' : prelude);
    for (const selector of splitSelectors(body)) {
      const classes = classesOf(selector);
      if (classes.length > 0) found.push({ selector, classes });
    }
  };
  while (i < css.length) {
    const c = css[i];
    if (bufFrom < 0 && !/[\s{};]/.test(c) && !(c === '/' && css[i + 1] === '*')) bufFrom = i;
    if (c === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2);
      if (close < 0) throw new ParseError('a comment is not closed');
      buf += ` ${COMMENT_MARK} `;
      i = close + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      if (j >= css.length || css[j] !== c) throw new ParseError('a string is not closed');
      buf += css.slice(i, j + 1);
      i = j + 1;
    } else if (c === '\\') {
      buf += css.slice(i, i + 2);
      i += 2;
    } else if (c === '(' && /(?:^|[^\w-])url$/i.test(buf) && !quotedAfter(css, i + 1)) {
      // An unquoted url(...) is one token: a "/*", a quote or a ";" inside it opens no comment, string or
      // declaration end (`url(//cdn/*.png)` is valid CSS). It ends at the first unescaped ")".
      let j = i + 1;
      while (j < css.length && css[j] !== ')') j += css[j] === '\\' ? 2 : 1;
      if (j >= css.length) throw new ParseError('a url( is not closed');
      buf += css.slice(i, j + 1);
      i = j + 1;
    } else if (c === '(' || c === '[') {
      parens++;
      buf += c;
      i++;
    } else if (c === ')' || c === ']') {
      if (--parens < 0) throw new ParseError(`an unmatched "${c}"`);
      buf += c;
      i++;
    } else if (parens > 0) {
      buf += c;
      i++;
    } else if (c === '{') {
      flush(true);
      depthBlocks++;
      i++;
    } else if (c === '}') {
      if (--depthBlocks < 0) throw new ParseError('an unmatched "}"');
      flush(false);
      i++;
    } else if (c === ';') {
      flush(false);
      i++;
    } else {
      buf += c;
      i++;
    }
  }
  if (parens !== 0) throw new ParseError('a parenthesis is not closed');
  if (depthBlocks !== 0) throw new ParseError('a block is not closed');
  return { found, blocks };
}

const rulePreludes = (css) => scanCss(css).found;

// ---------------------------------------------------------------------------
// The scope rule (UI-WEB-83..86)
// ---------------------------------------------------------------------------

// The parenthesis group that starts at `from` (text[from] === '('): {inner, end} or null when it is not closed.
// Strings and nested parentheses are skipped.
function readGroup(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      i++;
      while (i < text.length && text[i] !== c) i += text[i] === '\\' ? 2 : 1;
    } else if (c === '\\') {
      i++;
    } else if (c === '(') {
      depth++;
    } else if (c === ')' && --depth === 0) {
      return { inner: text.slice(from + 1, i).trim(), end: i + 1 };
    }
  }
  return null;
}

// Splits the prelude of an @scope rule into {root, limit, rest}: root and limit are the texts inside their
// parentheses, or null when absent; `rest` is whatever `@scope (<root>) to (<limit>)` does not account for. `raw` is the
// prelude with COMMENT_MARK where a comment stood: the structure is read with the marks blanked (same length, so the
// positions agree), but the root is cut from `raw`, so a comment inside the root stays visible in it.
function parseScopePrelude(raw) {
  const blank = raw.replace(COMMENT_MARK_G, ' ');
  const out = { root: null, limit: null, rest: '' };
  const head = /^\s*@scope\b/i.exec(blank);
  let pos = head === null ? 0 : head[0].length;
  const skip = () => { while (pos < blank.length && /\s/.test(blank[pos])) pos++; };
  const tidy = (s) => s.replace(/\s+/g, ' ').trim();
  skip();
  if (blank[pos] === '(') {
    const g = readGroup(blank, pos);
    if (g === null) { out.rest = tidy(blank.slice(pos)); return out; }
    out.root = tidy(raw.slice(pos + 1, g.end - 1));
    pos = g.end;
  }
  skip();
  const to = /^to\s*(?=\()/i.exec(blank.slice(pos));
  if (to !== null) {
    const g = readGroup(blank, pos + to[0].length);
    if (g === null) { out.rest = tidy(blank.slice(pos)); return out; }
    out.limit = tidy(g.inner);
    pos = g.end;
  }
  out.rest = tidy(blank.slice(pos));
  return out;
}

// The one scope root an element stylesheet may use (UI-WEB-83): the exact match, then the prefix match, double
// quotes. Whitespace around the comma is the only freedom (the prelude is trimmed and whitespace-collapsed already).
const scopeRootOf = (id) => `[data-ds="${id}"], [data-ds^="${id}@"]`;
// A comment inside the root (COMMENT_MARK) is no whitespace, so it never equals the pair.
const isScopeRoot = (root, id) => root.replace(/\s*,\s*/g, ', ') === scopeRootOf(id);

// Outside the @scope block only at-rules without selectors are allowed (UI-WEB-84).
const ALLOWED_OUTSIDE = /^@(?:-[a-z]+-)?(?:keyframes|font-face|property)\b/i;

// The problems (texts after the "SCOPE <stylesheet> <ID>: " prefix) of one stylesheet's blocks (UI-WEB-85, UI-WEB-86).
function scopeProblems(blocks, id) {
  const problems = [];
  const isScope = (b) => /^@scope\b/i.test(b.prelude);
  const at = (b) => ` (line ${b.line})`;
  const tops = blocks.filter((b) => b.depth === 0 && isScope(b) && !b.statement);
  if (tops.length === 0) problems.push(`no top-level @scope block, expected @scope (${scopeRootOf(id)}) to ([data-ds])`);
  for (const b of tops.slice(1)) problems.push(`more than one top-level @scope block: "${b.prelude}"${at(b)}`);
  for (const b of blocks) {
    if (b.depth > 0) {
      if (isScope(b)) problems.push(`nested @scope: "${b.prelude}"${at(b)}`);
    } else if (b.statement || !isScope(b)) {
      if (!b.prelude.startsWith('@')) problems.push(`style rule outside the @scope block: "${b.prelude}"${at(b)}`);
      else if (!ALLOWED_OUTSIDE.test(b.prelude)) problems.push(`at-rule outside the @scope block (only @keyframes, @font-face and @property may stand there):"${b.prelude}"${at(b)}`);
    }
  }
  for (const b of blocks.filter((x) => isScope(x) && !x.statement)) {
    const p = parseScopePrelude(b.raw);
    if (p.root === null) problems.push(`scope root is missing, expected (${scopeRootOf(id)}): "${b.prelude}"${at(b)}`);
    else if (!isScopeRoot(p.root, id)) problems.push(`scope root "(${p.root.replace(COMMENT_MARK_G, '/**/')})" is not (${scopeRootOf(id)}): "${b.prelude}"${at(b)}`);
    if (p.limit === null) problems.push(`scope limit is missing, expected to ([data-ds]): "${b.prelude}"${at(b)}`);
    else if (p.limit !== '[data-ds]') problems.push(`scope limit "to (${p.limit})" is not to ([data-ds]): "${b.prelude}"${at(b)}`);
    if (p.rest !== '') problems.push(`unexpected text "${p.rest}" in the scope prelude: "${b.prelude}"${at(b)}`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

function readText(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8').replace(/^﻿/, '');
}

// Returns the sorted findings (strings) and the counts. Throws UsageError / ConfigError for a bad config.
function check(root) {
  const web = loadConfig(root);
  const affected = loadAffectedConfig(root);
  const palette = readPalette(root);
  const findings = [...malformedLines(palette)];

  const globals = [...affected.globalBase, ...affected.tokens, `${web.style}/tokens.css`];
  const isGlobal = (p) => matchEntry(globals, p) !== null;

  // Ownership from every sample of every element, read once.
  const owned = new Map(); // ID -> Set of classes
  const samples = new Set();
  // Only an element's OWN samples are its files (UI-WEB-99); `states` is the resolved list that also carries the
  // base chain's samples, which the base owns and the derived element reaches through its chain (UI-WEB-101).
  for (const el of palette.elements.values()) for (const s of el.ownStates) samples.add(s.sample);
  for (const rel of [...samples].sort(cmp)) {
    let map;
    try {
      map = ownedClasses(readText(root, rel));
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      findings.push(`UNPARSEABLE ${rel}: ${e.message}`);
      continue;
    }
    for (const [id, set] of map) {
      if (!owned.has(id)) owned.set(id, new Set());
      for (const c of set) owned.get(id).add(c);
    }
  }

  // The classes an element may style: its own plus those of every element of its base chain (UI-WEB-101), never
  // those of a derived element, so ownership flows down the chain only. The visited set ends a cycle (the
  // linkage check reports it).
  const mineOf = (id) => {
    const mine = new Set();
    const visited = new Set();
    for (let cur = id; cur && !visited.has(cur) && palette.elements.has(cur); ) {
      visited.add(cur);
      for (const c of owned.get(cur) || []) mine.add(c);
      const ext = palette.elements.get(cur).extends;
      cur = ext === null ? null : ext.base;
    }
    return mine;
  };

  let sheets = 0;
  for (const id of [...palette.elements.keys()].sort(cmp)) {
    const mine = mineOf(id);
    // `styles` is the resolved list, so it also holds the stylesheets of the base chain; those are the bases' own
    // and are checked under their own element (a base sheet judged as the derived element's would fail its scope root).
    const ext = palette.elements.get(id).extends;
    const base = ext === null ? undefined : palette.elements.get(ext.base);
    const inherited = new Set(base ? base.styles : []);
    for (const rel of palette.elements.get(id).styles) {
      if (inherited.has(rel)) continue;
      if (!rel.endsWith('.css') || rel.endsWith('.inline.css') || isGlobal(rel)) continue;
      sheets++;
      let preludes;
      try {
        const scan = scanCss(readText(root, rel));
        preludes = scan.found;
        for (const p of scopeProblems(scan.blocks, id)) findings.push(`SCOPE ${rel} ${id}: ${p}`);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        findings.push(`UNPARSEABLE ${rel}: ${e.message}`);
        continue;
      }
      const seen = new Set();
      for (const { selector, classes } of preludes) {
        for (const cls of classes) {
          if (mine.has(cls)) continue;
          const owners = [...owned.keys()].filter((o) => o !== id && owned.get(o).has(cls)).sort(cmp);
          const line = `OWNERSHIP ${rel} ${id}: selector "${selector}" uses class ".${cls}" owned by ${owners.join(', ')}`;
          if (owners.length > 0 && !seen.has(line)) { seen.add(line); findings.push(line); }
        }
      }
    }
  }
  return { findings: findings.sort(cmp), sheets, samples: samples.size };
}

// Prints the findings and returns the exit code of a run; a bad config throws and the caller exits 2.
function run(root) {
  const r = check(root);
  if (r.findings.length > 0) {
    process.stdout.write(r.findings.join('\n') + '\n');
    return 1;
  }
  process.stdout.write(`ui-web-class-ownership: OK (${r.sheets} element stylesheets, ${r.samples} samples)\n`);
  return 0;
}

function main() {
  try {
    let root = process.cwd();
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--root') {
        if (i + 1 >= argv.length) throw new UsageError('option --root needs a directory');
        root = path.resolve(argv[++i]);
      } else {
        throw new UsageError(`unknown argument ${argv[i]}`);
      }
    }
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(root)} is not a directory`);
    process.exitCode = run(root);
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`ui-web-class-ownership: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { check, run, ownedClasses, rulePreludes, scanCss, scopeProblems, classesOf, ParseError };
