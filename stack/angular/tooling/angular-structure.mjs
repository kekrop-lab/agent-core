// Structure checker of stack/angular (facts UI-ANG-42 to UI-ANG-51): checks the source directory of a project against
// structure.md and the inline-disable ban of invariants.md#linter that the ESLint config cannot check (UI-ANG-33).
//
//   node angular-structure.mjs <src-dir>
//
// One finding per stdout line, `<path>[:<line>]: [angular-structure/<rule>] <message>`, then a summary line.
// Exit 0: no finding. Exit 1: at least one finding. Exit 2: a usage error (message on stderr, nothing on stdout).
// It reads files and writes nothing. It checks no literal user-visible text: that stays with `ui-locale-check`.
import { readdirSync, readFileSync, statSync } from 'node:fs';

const BAN_RULE = '@eslint-community/eslint-comments/no-restricted-disable';
const SCRIPT_EXT = /\.(?:ts|mts|cts|js|mjs|cjs)$/;
const STYLE_EXT = /\.(?:css|scss|sass|less)$/;
const MAX_PALETTE_FILES = 5;

// A `/` starts a regular expression where an expression may begin: at the start of the file, after an operator or an
// opening bracket, a comma, a colon, a semicolon or a brace, and after a keyword such as `return`. After an identifier,
// a number, `)` or `]` it is a division. `blank` holds the text before `i` with its comments already blanked.
function regexAllowed(blank, i) {
  let k = i - 1;
  while (k >= 0 && /\s/.test(blank[k])) k--;
  if (k < 0) return true;
  if (/[(,=:[!&|?{};+\-*%<>~^]/.test(blank[k])) return true;
  const word = /[A-Za-z_$][\w$]*$/.exec(blank.slice(Math.max(0, k - 12), k + 1).join(''));
  return word !== null && /^(?:return|typeof|case|do|else|in|of|void|delete|throw|new|instanceof|yield|await)$/.test(word[0]);
}

// Offset just after the closing `/` of the regular expression literal that starts at `start`, or -1 when none closes on
// the same line. Escapes and character classes are honoured, so `/[/]/` and `/\//` are one literal each.
function regexEnd(text, start) {
  let inClass = false;
  for (let j = start + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\n') return -1;
    if (c === '\\') j++;
    else if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) return j > start + 1 ? j + 1 : -1;
  }
  return -1;
}

// ---- text scanning ---------------------------------------------------------------------------------------------------
// One pass over script text. Returns the text with every comment blanked (`blank`), the same with every string and
// template literal content blanked too (`bare`), a mask of string characters (`mask`) and the comments themselves.
// Blanking keeps newlines and every offset, so a position in one text is the same position in the others. A quote
// string ends at its line end, so a quote inside a regular expression cannot swallow the rest of the file.
function scan(text) {
  const n = text.length;
  const blank = text.split('');
  const bare = text.split('');
  const mask = new Uint8Array(n);
  const comments = [];
  const wipe = (arr, from, to) => {
    for (let k = from; k < to; k++) if (arr[k] !== '\n' && arr[k] !== '\r') arr[k] = ' ';
  };
  const stack = [];
  let inTemplate = false;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (inTemplate) {
      if (c === '\\') {
        mask.fill(1, i, Math.min(i + 2, n));
        wipe(bare, i, Math.min(i + 2, n));
        i += 2;
      } else if (c === '`') {
        mask[i] = 1;
        inTemplate = false;
        i++;
      } else if (c === '$' && text[i + 1] === '{') {
        stack.push('template');
        inTemplate = false;
        i += 2;
      } else {
        mask[i] = 1;
        wipe(bare, i, i + 1);
        i++;
      }
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      let end = text.indexOf('\n', i);
      if (end === -1) end = n;
      comments.push({ start: i, end, kind: 'line', raw: text.slice(i, end) });
      wipe(blank, i, end);
      wipe(bare, i, end);
      i = end;
    } else if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      const end = close === -1 ? n : close + 2;
      comments.push({ start: i, end, kind: 'block', raw: text.slice(i, end) });
      wipe(blank, i, end);
      wipe(bare, i, end);
      i = end;
    } else if (c === '/' && regexAllowed(blank, i) && regexEnd(text, i) !== -1) {
      // A regular expression literal: a `/*` or `//` inside it is no comment, a quote inside it no string.
      const end = regexEnd(text, i);
      mask.fill(1, i, end);
      wipe(bare, i + 1, end - 1);
      i = end;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      const end = j < n && text[j] === c ? j + 1 : Math.min(j, n);
      mask.fill(1, i, end);
      wipe(bare, i + 1, end - 1);
      i = end;
    } else if (c === '`') {
      mask[i] = 1;
      inTemplate = true;
      i++;
    } else if (c === '{') {
      stack.push('brace');
      i++;
    } else if (c === '}') {
      if (stack.pop() === 'template') inTemplate = true;
      i++;
    } else {
      i++;
    }
  }
  return { blank: blank.join(''), bare: bare.join(''), mask, comments };
}

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineAt(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

// Offset of the `)` that closes the `(` at `open`, or -1. Runs on text whose strings are blanked.
function matchClose(text, open, openCh, closeCh) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === openCh) depth++;
    else if (text[i] === closeCh && --depth === 0) return i;
  }
  return -1;
}

// HTML comments blanked with offsets kept; returns the comments too.
function scanHtml(text) {
  const comments = [];
  const blank = text.replace(/<!--[\s\S]*?(?:-->|$)/g, (m, offset) => {
    comments.push({ start: offset, end: offset + m.length, kind: 'html', raw: m });
    return m.replace(/[^\r\n]/g, ' ');
  });
  return { blank, comments };
}

// ---- the file tree ---------------------------------------------------------------------------------------------------
function walk(root) {
  const files = []; // relative paths, `/`-separated
  const dirs = []; // relative paths of every folder, the root as ''
  const visit = (rel) => {
    dirs.push(rel);
    const entries = readdirSync(rel === '' ? root : `${root}/${rel}`, { withFileTypes: true });
    for (const e of entries) {
      const child = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== 'node_modules') visit(child);
      } else if (e.isFile()) {
        files.push(child);
      }
    }
  };
  visit('');
  return { files, dirs };
}

const dirOf = (rel) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
const nameOf = (rel) => rel.slice(rel.lastIndexOf('/') + 1);
const isUnitCandidate = (rel) => rel.endsWith('.ts') && !/\.(?:spec|stories|d)\.ts$/.test(rel);

// ---- the rules -------------------------------------------------------------------------------------------------------
function describeDirective(raw, kind) {
  let body;
  if (kind === 'line') body = raw.slice(2);
  else if (kind === 'block') body = raw.slice(2, raw.endsWith('*/') ? -2 : undefined);
  else body = raw.slice(4, raw.endsWith('-->') ? -3 : undefined);
  const text = body.replace(/\s+/g, ' ').trim();
  const m = /^eslint-disable(?:-next-line|-line)?(?=\s|$)/.exec(text);
  if (!m) return [];
  let list = text.slice(m[0].length);
  // The description separator of an ESLint directive: whitespace, two or more dashes, whitespace or the end.
  const cut = list.search(/\s-{2,}(?=\s|$)/);
  if (cut !== -1) list = list.slice(0, cut);
  const banned = [];
  for (const name of list.split(',').map((s) => s.trim())) {
    const isBanned =
      name === BAN_RULE || name.startsWith('boundaries/') || name.startsWith('angular-boundaries/');
    if (isBanned && !banned.includes(name)) banned.push(name);
  }
  return banned;
}

// Heads of the classes in `bare`: for every class reached from a run of decorators, the offset of the first decorator,
// whether the class is exported, and the offset of its `@Component(` decorator when it has one.
function componentClasses(bare) {
  const groups = new Map();
  const word = /\s*([A-Za-z_$][\w$]*)/y;
  const ws = /\s*/y;
  const skipWs = (q) => {
    ws.lastIndex = q;
    ws.exec(bare);
    return ws.lastIndex;
  };
  for (let p = bare.indexOf('@'); p !== -1; p = bare.indexOf('@', p + 1)) {
    let q = p;
    let component = -1;
    let ok = true;
    for (;;) {
      const at = q;
      q++;
      const name = /^[\w$.]+/.exec(bare.slice(q, q + 80));
      if (!name) {
        ok = false;
        break;
      }
      q += name[0].length;
      const parenAt = skipWs(q);
      let called = false;
      if (bare[parenAt] === '(') {
        const close = matchClose(bare, parenAt, '(', ')');
        if (close === -1) {
          ok = false;
          break;
        }
        q = close + 1;
        called = true;
      }
      if (called && name[0] === 'Component' && component === -1) component = at;
      q = skipWs(q);
      if (bare[q] !== '@') break;
    }
    if (!ok) continue;
    let exported = false;
    let classAt = -1;
    for (;;) {
      word.lastIndex = q;
      const m = word.exec(bare);
      if (!m) break;
      q = word.lastIndex;
      if (m[1] === 'class') {
        classAt = q;
        break;
      }
      if (m[1] === 'export') exported = true;
      else if (m[1] !== 'default' && m[1] !== 'abstract' && m[1] !== 'declare') break;
    }
    if (classAt === -1) continue;
    const g = groups.get(classAt) ?? { first: p, exported: false, component: -1 };
    g.first = Math.min(g.first, p);
    g.exported = g.exported || exported;
    if (component !== -1 && g.component === -1) g.component = component;
    groups.set(classAt, g);
  }
  const result = [];
  for (const g of groups.values()) {
    if (g.component === -1) continue;
    // `export` written before the first decorator
    if (/\bexport(?:\s+default)?\s*$/.test(bare.slice(Math.max(0, g.first - 40), g.first))) g.exported = true;
    result.push(g);
  }
  return result;
}

function hasDescription(text, comments, first) {
  for (const c of comments) {
    if (c.kind !== 'block' || c.end > first || !c.raw.startsWith('/**')) continue;
    if (text.slice(c.end, first).trim() !== '') continue;
    const lines = c.raw.slice(3, c.raw.endsWith('*/') ? -2 : undefined).split(/\r?\n/);
    const kept = [];
    for (const line of lines) {
      const stripped = line.replace(/^\s*\*+/, '');
      if (/^\s*@/.test(stripped)) break;
      kept.push(stripped);
    }
    return /[\p{L}\p{N}]/u.test(kept.join('\n'));
  }
  return false;
}

// Properties `styles`, `styleUrl` and `styleUrls` of the object passed to `@Component(` at `at`: their offsets.
function styleProperties(parsed, at) {
  const { blank, bare, mask } = parsed;
  const open = bare.indexOf('(', at);
  const close = matchClose(bare, open, '(', ')');
  if (open === -1 || close === -1) return [];
  const brace = bare.indexOf('{', open);
  if (brace === -1 || brace > close) return [];
  const found = [];
  const isKey = /^(?:(['"])(?:styles|styleUrls?)\1\s*:|(?:styles|styleUrls?)(?![\w$])\s*[:,}])/;
  let depth = 0;
  for (let i = brace; i < close; i++) {
    if (mask[i]) {
      // only the opening quote of a string can start a quoted key
      if (depth === 1 && !mask[i - 1] && keyPosition(blank, brace, i) && isKey.test(blank.slice(i, i + 40))) found.push(i);
      continue;
    }
    const ch = bare[i];
    if (ch === '{' || ch === '[' || ch === '(') depth++;
    else if (ch === '}' || ch === ']' || ch === ')') depth--;
    else if (depth === 1 && keyPosition(blank, brace, i) && isKey.test(blank.slice(i, i + 40))) found.push(i);
  }
  return found;
}

// A key stands right after the `{` of the object or after a `,`.
function keyPosition(blank, from, i) {
  const prev = /(\S)\s*$/.exec(blank.slice(Math.max(from, i - 60), i));
  return prev !== null && (prev[1] === '{' || prev[1] === ',');
}

function check(root) {
  const { files, dirs } = walk(root);
  const out = new Map(); // key -> finding, one place and rule once
  const add = (rel, line, rule, message) => {
    const path = rel === '' ? root : `${root}/${rel}`;
    const loc = line === undefined ? path : `${path}:${line}`;
    if (out.has(`${loc}\0${rule}`)) return;
    out.set(`${loc}\0${rule}`, { path, line: line ?? 0, rule, text: `${loc}: [angular-structure/${rule}] ${message}` });
  };

  const fileSet = new Set(files);
  const cache = new Map();
  const read = (rel) => {
    if (!cache.has(rel)) cache.set(rel, readFileSync(`${root}/${rel}`, 'utf8').replace(/^﻿/, ''));
    return cache.get(rel);
  };
  const scanned = new Map();
  const scanFile = (rel) => {
    if (!scanned.has(rel)) {
      const text = read(rel);
      scanned.set(rel, { text, starts: lineStarts(text), ...scan(text) });
    }
    return scanned.get(rel);
  };

  const units = []; // unit files
  const components = []; // unit files carrying @Component(
  for (const rel of files) {
    if (!isUnitCandidate(rel)) continue;
    const s = scanFile(rel);
    if (/@(?:Component|Directive|Pipe)\s*\(/.test(s.blank)) units.push(rel);
    if (/@Component\s*\(/.test(s.blank)) components.push(rel);
  }

  // unit-folder, unit-test, page-test (UI-ANG-44)
  const perDir = new Map();
  for (const rel of units) perDir.set(dirOf(rel), (perDir.get(dirOf(rel)) ?? 0) + 1);
  for (const [dir, n] of perDir) {
    if (n > 1) add(dir, undefined, 'unit-folder', `holds ${n} components, directives or pipes, one per folder`);
  }
  for (const rel of units) {
    const base = nameOf(rel).slice(0, -3);
    const spec = dirOf(rel) === '' ? `${base}.spec.ts` : `${dirOf(rel)}/${base}.spec.ts`;
    if (fileSet.has(spec)) continue;
    const page = /^features\/[^/]+\/pages\//.test(rel);
    add(rel, undefined, page ? 'page-test' : 'unit-test', `no ${base}.spec.ts beside it`);
  }

  // palette-size, feature-index, feature-layout (UI-ANG-45)
  const counts = new Map();
  for (const rel of files) counts.set(dirOf(rel), (counts.get(dirOf(rel)) ?? 0) + 1);
  for (const dir of dirs) {
    if (dir !== 'ui' && !dir.startsWith('ui/')) continue;
    if (dir.split('/').includes('_support')) continue;
    const n = counts.get(dir) ?? 0;
    if (n > MAX_PALETTE_FILES) add(dir, undefined, 'palette-size', `${n} files, at most ${MAX_PALETTE_FILES}`);
  }
  for (const dir of dirs) {
    if (/^features\/[^/]+$/.test(dir) && !fileSet.has(`${dir}/index.ts`)) add(dir, undefined, 'feature-index', 'no index.ts');
  }
  for (const rel of components) {
    const m = /^features\/[^/]+\/(.*)$/.exec(rel);
    if (!m) continue;
    const parts = m[1].split('/');
    if (parts.length === 2 && parts[0] === 'pages') {
      add(rel, undefined, 'feature-layout', 'component directly in pages/, not in its own folder');
    } else if (parts[0] !== 'pages' && parts[0] !== 'components') {
      add(rel, undefined, 'feature-layout', 'component outside pages/ and components/');
    }
  }

  // palette (UI-ANG-51): a folder directly under a group folder holds a component file or lives in `_support/`.
  // Same component test as feature-layout, so a spec or a story carrying the decorator text does not count.
  const componentDirs = new Set(components.map(dirOf));
  for (const dir of dirs) {
    // a `_support` directly in ui/ is no group, so nothing below it is a palette folder
    if (!/^ui\/(?!_support\/)[^/]+\/[^/]+$/.test(dir) || nameOf(dir) === '_support') continue;
    if (!componentDirs.has(dir)) add(dir, undefined, 'palette', 'folder holds no palette element; non-element helpers belong in _support/');
  }

  // description (UI-ANG-46)
  for (const rel of files) {
    if (!isUnitCandidate(rel)) continue;
    const s = scanFile(rel);
    if (!/@Component\s*\(/.test(s.blank)) continue;
    for (const g of componentClasses(s.bare)) {
      if (g.exported && !hasDescription(s.text, s.comments, g.first)) {
        add(rel, lineAt(s.starts, g.first), 'description', 'public component has no description comment');
      }
    }
  }

  // feature-styles (UI-ANG-47)
  for (const rel of files) {
    if (!rel.startsWith('features/')) continue;
    if (STYLE_EXT.test(rel)) {
      add(rel, undefined, 'feature-styles', 'style file in a feature');
    } else if (rel.endsWith('.html')) {
      const { blank } = scanHtml(read(rel));
      const starts = lineStarts(blank);
      for (const m of blank.matchAll(/<style(?=[\s>/]|$)/gi)) {
        add(rel, lineAt(starts, m.index), 'feature-styles', '<style> element in a template');
      }
    }
  }
  for (const rel of components) {
    if (!rel.startsWith('features/')) continue;
    const s = scanFile(rel);
    for (const m of s.blank.matchAll(/@Component\s*\(/g)) {
      for (const p of styleProperties(s, m.index)) {
        add(rel, lineAt(s.starts, p), 'feature-styles', 'styles in the component metadata');
      }
    }
    for (const m of s.blank.matchAll(/<style(?=[\s>/]|$)/gi)) {
      add(rel, lineAt(s.starts, m.index), 'feature-styles', '<style> element in a template');
    }
  }

  // disable-ban (UI-ANG-48)
  for (const rel of files) {
    const html = rel.endsWith('.html');
    if (!html && !SCRIPT_EXT.test(rel)) continue;
    const text = read(rel);
    const starts = lineStarts(text);
    const comments = html ? scanHtml(text).comments : scanFile(rel).comments;
    for (const c of comments) {
      const banned = describeDirective(c.raw, c.kind);
      if (banned.length > 0) add(rel, lineAt(starts, c.start), 'disable-ban', `inline disable names ${banned.join(', ')}`);
    }
  }

  return [...out.values()].sort(
    (a, b) =>
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
      a.line - b.line ||
      (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0),
  );
}

function main(argv) {
  if (argv.length !== 1) {
    process.stderr.write('usage: node angular-structure.mjs <src-dir>\n');
    return 2;
  }
  let isDir = false;
  try {
    isDir = statSync(argv[0]).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) {
    process.stderr.write(`angular-structure: not a directory: ${argv[0]}\n`);
    return 2;
  }
  const root = argv[0].replace(/\\/g, '/').replace(/(?<=.)\/+$/, '');
  const findings = check(root);
  for (const f of findings) process.stdout.write(`${f.text}\n`);
  process.stdout.write(findings.length === 0 ? 'angular-structure: OK\n' : `angular-structure: ${findings.length} findings\n`);
  return findings.length === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
