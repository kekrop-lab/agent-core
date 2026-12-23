// ui-web-structure.mjs — what the structure checkers of the web framework layers share (`stack/angular`
// angular-structure.mjs, `stack/react` react-structure.mjs). Not a command: it is imported, never run. Node core only;
// writes nothing but the report of runChecker().
//
// Owns: reading the tree and the script and HTML text, the findings and their output format, the rules that are the same
// for every framework (palette-size, feature-index, feature-layout, palette, disable-ban), the entity side of
// palette-styles and the command line. A checker owns what a component is and every rule that reads framework code.
import { readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { relative } from 'node:path';

export const { discover, UsageError } = createRequire(import.meta.url)('../../ui/tooling/ui-entities.cjs');
// The one module that turns the working directory into the application root of `.claude/project-layout.json` (UI-ROOT-5).
const uiRoot = createRequire(import.meta.url)('../../ui/tooling/ui-root.cjs');

export const STYLE_EXT = /\.(?:css|scss|sass|less)$/;
const MAX_PALETTE_FILES = 5;
// The element declaration of UI-LNK-3, read on comment lines only.
const DECL_RE = /\bimplements[ \t]+(DS-[A-Z0-9]+(?:-[A-Z0-9]+)*)@\S+/g;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*)/;
// An attribute that carries visible text; on a component it is an input or a prop and allowed.
export const TEXT_ATTRIBUTES = new Set(['title', 'placeholder', 'alt', 'aria-label', 'label']);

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
export function scan(text) {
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

export function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

export function lineAt(starts, offset) {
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
export function matchClose(text, open, openCh, closeCh) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === openCh) depth++;
    else if (text[i] === closeCh && --depth === 0) return i;
  }
  return -1;
}

// HTML comments blanked with offsets kept; returns the comments too.
export function scanHtml(text) {
  const comments = [];
  const blank = text.replace(/<!--[\s\S]*?(?:-->|$)/g, (m, offset) => {
    comments.push({ start: offset, end: offset + m.length, kind: 'html', raw: m });
    return m.replace(/[^\r\n]/g, ' ');
  });
  return { blank, comments };
}

// ---- the file tree ---------------------------------------------------------------------------------------------------
export function walk(root) {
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

export const dirOf = (rel) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
export const nameOf = (rel) => rel.slice(rel.lastIndexOf('/') + 1);

// ---- descriptions, declarations and messages -------------------------------------------------------------------------
export function hasDescription(text, comments, first) {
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

// The IDs of the elements a file declares: `implements DS-<NAME>@<version>` on a comment line (UI-LNK-3).
export function declaredElements(text) {
  const ids = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (!COMMENT_LINE_RE.test(line)) continue;
    for (const m of line.matchAll(DECL_RE)) ids.add(m[1]);
  }
  return [...ids].sort();
}

export const snippet = (text) => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 30 ? `${t.slice(0, 30)}...` : t;
};

// ---- folders that wait for code --------------------------------------------------------------------------------------
// UI-ANG-82: a folder that holds a file, with every file below a folder named `design` inside it. It reads the disk and
// not the list of walk(), which leaves out `node_modules` and links: any entry that is no folder counts as a file.
function holdsOnlyDesign(folder) {
  let files = 0;
  const onlyDesign = (path, below) =>
    readdirSync(path, { withFileTypes: true }).every((e) => {
      if (e.isDirectory()) return onlyDesign(`${path}/${e.name}`, below || e.name === 'design');
      files++;
      return below;
    });
  return onlyDesign(folder, false) && files > 0;
}

// ---- findings --------------------------------------------------------------------------------------------------------
// The findings of one run of the checker `checker` over the directory `root`: one place and rule once, sorted by path,
// line and rule. `add(rel, line, rule, message)` takes a path below the root, '' for the root itself. `waits(rel)` tells
// whether that folder waits for its code and records it; the list of sorted() carries those paths as `waiting`.
export function findingList(checker, root) {
  const out = new Map();
  const waiting = [];
  const waits = (rel) => {
    const path = `${root}/${rel}`;
    if (!holdsOnlyDesign(path)) return false;
    waiting.push(path);
    return true;
  };
  const add = (rel, line, rule, message) => {
    const path = rel === '' ? root : `${root}/${rel}`;
    const loc = line === undefined ? path : `${path}:${line}`;
    const key = `${loc}\0${rule}`;
    if (out.has(key)) return;
    out.set(key, { path, line: line ?? 0, rule, text: `${loc}: [${checker}/${rule}] ${message}` });
  };
  const sorted = () => {
    const findings = [...out.values()].sort(
      (a, b) =>
        (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
        a.line - b.line ||
        (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0),
    );
    return Object.assign(findings, { waiting: [...waiting].sort() });
  };
  return { add, sorted, waits };
}

// The problems of places collected and printed as ONE line each, ordered by `order`, then by the order of discovery.
export function placeList() {
  const places = new Map();
  let seq = 0;
  const problem = (rel, line, order, message) => {
    const key = `${rel}\0${line ?? ''}`;
    if (!places.has(key)) places.set(key, { rel, line, list: [] });
    places.get(key).list.push({ order, n: seq++, message });
  };
  const flush = (add, rule) => {
    for (const { rel, line, list } of places.values()) {
      list.sort((a, b) => a.order - b.order || a.n - b.n);
      add(rel, line, rule, [...new Set(list.map((x) => x.message))].join(' | '));
    }
  };
  return { problem, flush };
}

// ---- the folder rules ------------------------------------------------------------------------------------------------
export function paletteSize(add, files, dirs) {
  const counts = new Map();
  for (const rel of files) counts.set(dirOf(rel), (counts.get(dirOf(rel)) ?? 0) + 1);
  for (const dir of dirs) {
    if (dir !== 'ui' && !dir.startsWith('ui/')) continue;
    // `_support/` is outside the count, and so is the `design/` subfolder of an element, which is the Designer's (UI-STR-8)
    if (dir.split('/').some((seg) => seg === '_support' || seg === 'design')) continue;
    const n = counts.get(dir) ?? 0;
    if (n > MAX_PALETTE_FILES) add(dir, undefined, 'palette-size', `${n} files, at most ${MAX_PALETTE_FILES}`);
  }
}

export function featureIndex(add, fileSet, dirs, waits) {
  for (const dir of dirs) {
    if (/^features\/[^/]+$/.test(dir) && !fileSet.has(`${dir}/index.ts`) && !waits(dir)) add(dir, undefined, 'feature-index', 'no index.ts');
  }
}

export function featureLayout(add, components) {
  for (const rel of components) {
    // a layout lies in its own folder under app/layouts/ (UI-ANG-74)
    if (/^app\/layouts\/[^/]+$/.test(rel)) {
      add(rel, undefined, 'feature-layout', 'component directly in layouts/, not in its own folder');
      continue;
    }
    const m = /^features\/[^/]+\/(.*)$/.exec(rel);
    if (!m) continue;
    const parts = m[1].split('/');
    if (parts.length === 2 && (parts[0] === 'screens' || parts[0] === 'blocks')) {
      add(rel, undefined, 'feature-layout', `component directly in ${parts[0]}/, not in its own folder`);
    } else if (parts[0] !== 'screens' && parts[0] !== 'blocks') {
      add(rel, undefined, 'feature-layout', 'component outside screens/ and blocks/');
    }
  }
}

// A folder directly under a group folder (`ui/base/<group>` or `ui/blocks/<domain>`) holds a component file or lives in
// `_support/`; `components` are the component files as the checker reads them.
export function palette(add, dirs, components, waits) {
  const componentDirs = new Set(components.map(dirOf));
  for (const dir of dirs) {
    // a `_support` directly in ui/base/ or ui/blocks/ is no group, so nothing below it is a palette folder
    if (!/^ui\/(?:base|blocks)\/(?!_support\/)[^/]+\/[^/]+$/.test(dir) || nameOf(dir) === '_support') continue;
    if (!componentDirs.has(dir) && !waits(dir)) add(dir, undefined, 'palette', 'folder holds no palette element; non-element helpers belong in _support/');
  }
  // a component that is no member of an element folder: directly in a group, in ui/base/, in ui/blocks/ or in ui/
  for (const rel of components) {
    if (/^ui\/(?:(?:base|blocks)\/(?:[^/]+\/)?)?[^/]+$/.test(rel) && !rel.split('/').includes('_support')) {
      add(rel, undefined, 'palette', 'component outside its element folder <group>/<name>/');
    }
  }
}

// ---- disable-ban -----------------------------------------------------------------------------------------------------
const BAN_RULE = '@eslint-community/eslint-comments/no-restricted-disable';

// The banned rule names of one comment: the ban rule and every rule below one of `prefixes`.
function bannedNames(raw, kind, prefixes) {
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
    const isBanned = name === BAN_RULE || prefixes.some((p) => name.startsWith(p));
    if (isBanned && !banned.includes(name)) banned.push(name);
  }
  return banned;
}

// `commentsOf(rel, text)` gives the comments of a script file ({start, kind, raw}); an HTML file is read here.
export function disableBan(add, { files, isScript, read, commentsOf, prefixes }) {
  for (const rel of files) {
    const html = rel.endsWith('.html');
    if (!html && !isScript(rel)) continue;
    const text = read(rel);
    const starts = lineStarts(text);
    const comments = html ? scanHtml(text).comments : commentsOf(rel, text);
    for (const c of comments) {
      const banned = bannedNames(c.raw, c.kind, prefixes);
      if (banned.length > 0) add(rel, lineAt(starts, c.start), 'disable-ban', `inline disable names ${banned.join(', ')}`);
    }
  }
}

// ---- palette-styles: the entity side ---------------------------------------------------------------------------------
// `discovered` is the result of the discovery. The returned function gives the stylesheets that a component declaring
// the element IDs `ids` must link: the union of the resolved `styles` of the entities of every declared element
// (UI-ANG-69, the `extends` chain is resolved by the module). A problem of an entity is reported to `problem` and blocks
// the comparison (`failed`).
export function expectedStyles(discovered) {
  const entityById = new Map();
  for (const e of discovered.entries) if (e.id !== null && !entityById.has(e.id)) entityById.set(e.id, e);
  const entityProblems = new Map();
  for (const pr of discovered.problems) {
    if (!entityProblems.has(pr.path)) entityProblems.set(pr.path, []);
    entityProblems.get(pr.path).push(pr);
  }
  // The entity of a declared element and the entities of its `extends` chain, the declared one first. The walk stops
  // at an entity the chain does not name or has seen, so a cycle ends it.
  const chainOf = (entity) => {
    const chain = [];
    for (let cur = entity; cur !== undefined && !chain.includes(cur); cur = cur.extendsRef ? entityById.get(cur.extendsRef.base) : undefined) {
      chain.push(cur);
    }
    return chain;
  };
  return (rel, ids, problem) => {
    let failed = false;
    const expected = new Set();
    for (const id of ids) {
      const entity = entityById.get(id);
      if (entity === undefined) {
        problem(rel, undefined, 3.0, `no entity with id ${id}`);
        failed = true;
        continue;
      }
      for (const c of chainOf(entity)) {
        for (const pr of entityProblems.get(c.passport) ?? []) {
          // UI-ANG-71 for a cycle, UI-ANG-70 for every other code
          problem(rel, undefined, pr.code === 'extends-cycle' ? 3.7 : 3.5, `entity of ${id} has a problem: ${pr.code}: ${pr.reason}`);
          failed = true;
        }
      }
      if (entity.styles !== null) for (const st of entity.styles) expected.add(st);
    }
    return { expected, failed };
  };
}

// The message of a difference between the expected and the linked stylesheets, or null when they are equal.
export function stylesDifference(expected, linked) {
  const missing = [...expected].filter((f) => !linked.has(f)).sort();
  const extra = [...linked].filter((f) => !expected.has(f)).sort();
  if (missing.length === 0 && extra.length === 0) return null;
  const parts = [];
  if (missing.length > 0) parts.push(`missing ${missing.join(', ')}`);
  if (extra.length > 0) parts.push(`extra ${extra.join(', ')}`);
  return `linked styles differ from the spec: ${parts.join('; ')}`;
}

// ---- the command line ------------------------------------------------------------------------------------------------
// `node <name>.mjs <src-dir>`: `check(root)` returns the findings of a findingList(). Returns the exit code.
export function runChecker(name, argv, check) {
  if (argv.length !== 1) {
    process.stderr.write(`usage: node ${name}.mjs <src-dir>\n`);
    return 2;
  }
  // UI-ROOT-9: with a layout file that names an application root, the command works in that directory whichever directory it
  // started in: a source directory that exists from the working directory is taken as written, otherwise it is looked for below
  // the application root, and the paths printed are relative to the application root. Without the file nothing changes.
  let arg = argv[0];
  try {
    const layout = uiRoot.resolveRoots(process.cwd());
    if (layout.value !== '.') {
      arg = relative(layout.appRoot, uiRoot.argPath(layout.appRoot, argv[0])).replace(/\\/g, '/') || '.';
      process.chdir(layout.appRoot);
    }
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    process.stderr.write(`${name}: ${e.message}\n`);
    return 2;
  }
  let isDir = false;
  try {
    isDir = statSync(arg).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) {
    process.stderr.write(`${name}: not a directory: ${arg}\n`);
    return 2;
  }
  const root = arg.replace(/\\/g, '/').replace(/(?<=.)\/+$/, '');
  let findings;
  try {
    findings = check(root);
  } catch (e) {
    // an old layout under the current directory ends the run like a usage error: nothing on stdout (UI-ANG-68)
    if (!(e instanceof UsageError)) throw e;
    process.stderr.write(`${name}: ${e.message}\n`);
    return 2;
  }
  for (const f of findings) process.stdout.write(`${f.text}\n`);
  const { waiting } = findings;
  if (waiting.length > 0) process.stdout.write(`waiting for code: ${waiting.length} (${waiting.join(', ')})\n`);
  process.stdout.write(findings.length === 0 ? `${name}: OK\n` : `${name}: ${findings.length} findings\n`);
  return findings.length === 0 ? 0 : 1;
}
