// Structure checker of stack/angular (facts UI-ANG-42 to UI-ANG-51, UI-ANG-54 to UI-ANG-71, UI-ANG-73 to UI-ANG-76): checks
// the source directory of a project against structure.md, the styles of a palette component and the styles and templates
// of the feature components against invariants.md#styles-and-behaviour, and the inline-disable ban of invariants.md#linter that
// the ESLint config cannot check (UI-ANG-33).
//
//   node angular-structure.mjs <src-dir>
//
// One finding per stdout line, `<path>[:<line>]: [angular-structure/<rule>] <message>`, then a summary line.
// Exit 0: no finding. Exit 1: at least one finding. Exit 2: a usage error (message on stderr, nothing on stdout).
// The repository root is the current directory: the entities (base elements, blocks, screens, layouts) are found there
// through ui-entities.cjs of stack/ui (UI-ANG-57); no config file is read.
// It reads files and writes nothing. It checks no literal user-visible text beyond the elements and the text a feature
// template may not carry (screen-template): the rest stays with `ui-locale-check`.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { posix, relative, resolve } from 'node:path';

// The one module that finds the entities and resolves their `extends` (UI-ANG-57), vendored beside this layer
// (.claude/stack/ui/tooling), the way angular-no-cycle.mjs reads the linkage module.
const { discover, UsageError } = createRequire(import.meta.url)('../../ui/tooling/ui-entities.cjs');

const BAN_RULE = '@eslint-community/eslint-comments/no-restricted-disable';
const SCRIPT_EXT = /\.(?:ts|mts|cts|js|mjs|cjs)$/;
const STYLE_EXT = /\.(?:css|scss|sass|less)$/;
const MAX_PALETTE_FILES = 5;
// The element declaration of UI-LNK-3, read on comment lines only.
const DECL_RE = /\bimplements[ \t]+(DS-[A-Z0-9]+(?:-[A-Z0-9]+)*)@\S+/g;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*)/;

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

// Properties `styles`, `styleUrl` and `styleUrls` (or the key names given) of the object passed to `@Component(` at
// `at`: their offsets.
function styleProperties(parsed, at, names = 'styles|styleUrls?') {
  const { blank, bare, mask } = parsed;
  const open = bare.indexOf('(', at);
  const close = matchClose(bare, open, '(', ')');
  if (open === -1 || close === -1) return [];
  const brace = bare.indexOf('{', open);
  if (brace === -1 || brace > close) return [];
  const found = [];
  const isKey = new RegExp(`^(?:(['"])(?:${names})\\1\\s*:|(?:${names})(?![\\w$])\\s*[:,}])`);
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

// ---- palette-styles (UI-ANG-54 to UI-ANG-60, UI-ANG-69 to UI-ANG-71) -------------------------------------------------
// The IDs of the elements a file declares: `implements DS-<NAME>@<version>` on a comment line (UI-LNK-3).
function declaredElements(text) {
  const ids = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (!COMMENT_LINE_RE.test(line)) continue;
    for (const m of line.matchAll(DECL_RE)) ids.add(m[1]);
  }
  return [...ids].sort();
}

// ---- screen-template (UI-ANG-61, UI-ANG-62) --------------------------------------------------------------------------
const CONTAINERS = new Set([
  'div', 'section', 'main', 'nav', 'header', 'footer', 'aside', 'article', 'ul', 'ol', 'li', 'ng-container', 'ng-template',
]);
// An attribute that carries visible text; on a component it is an input and allowed (UI-ANG-62).
const TEXT_ATTRIBUTES = new Set(['title', 'placeholder', 'alt', 'aria-label', 'label']);
// The names of Angular control flow; an `@` followed by anything else is text.
const BLOCK_RE = /@(?:else\s+if|else|if|for|empty|switch|case|default|defer|placeholder|loading|error|let)(?![\w$-])/y;
// A selector that is one element name with a hyphen: the only kind that can stand for a tag. `button[ds-x]` or `[dsX]`
// match an existing tag or an attribute, so allowing them would allow `<button>` itself.
const ELEMENT_SELECTOR = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/i;

// Offset just after the bracket that closes the one at `from` (`(` or `{`), skipping quoted strings; the text length
// when it never closes.
function skipBalanced(text, from) {
  const open = text[from];
  const close = open === '(' ? ')' : '}';
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      const e = text.indexOf(c, i + 1);
      if (e === -1) return text.length;
      i = e;
    } else if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return text.length;
}

const snippet = (text) => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 30 ? `${t.slice(0, 30)}...` : t;
};

// Walks one template and calls `found(offset, message)` for every place the rule reports. `tags` is the set of
// component selectors a template may use besides the containers and `router-outlet`.
function lintTemplate(text, tags, found) {
  const n = text.length;
  let depth = 0; // open control-flow blocks, so a `}` closing one is no text
  const isBlockAt = (k) => {
    BLOCK_RE.lastIndex = k;
    return BLOCK_RE.test(text);
  };
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '<') {
      if (text.startsWith('<!--', i)) {
        const e = text.indexOf('-->', i + 4);
        i = e === -1 ? n : e + 3;
        continue;
      }
      const nameAt = /^<([A-Za-z][\w:.-]*)/.exec(text.slice(i, i + 100));
      if (nameAt) {
        const name = nameAt[1];
        const container = CONTAINERS.has(name.toLowerCase());
        let j = i + nameAt[0].length;
        // the attributes: a quoted value may hold `>`
        for (;;) {
          while (j < n && /\s/.test(text[j])) j++;
          if (j >= n) break;
          if (text[j] === '>') {
            j++;
            break;
          }
          if (text[j] === '/') {
            j++;
            continue;
          }
          const attr = /[^\s=>/'"]+/y;
          attr.lastIndex = j;
          const am = attr.exec(text);
          const attrAt = j;
          if (am === null) {
            j++;
            continue;
          }
          j += am[0].length;
          let k = j;
          while (k < n && /\s/.test(text[k])) k++;
          if (text[k] === '=') {
            k++;
            while (k < n && /\s/.test(text[k])) k++;
            if (text[k] === '"' || text[k] === "'") {
              const e = text.indexOf(text[k], k + 1);
              j = e === -1 ? n : e + 1;
            } else {
              const v = /[^\s>]+/y;
              v.lastIndex = k;
              const vm = v.exec(text);
              j = vm === null ? k : k + vm[0].length;
            }
          }
          // `[title]="x"` and `[attr.aria-label]="x"` write the same text through a binding
          const bare = am[0].replace(/^\[(?:attr\.)?/, '').replace(/\]$/, '').toLowerCase();
          if (container && TEXT_ATTRIBUTES.has(bare)) found(attrAt, `attribute ${am[0]} on <${name}> holds visible text`);
        }
        if (!container && name !== 'router-outlet' && !tags.has(name)) {
          // a <style> element is the finding of feature-styles already; one place, one finding
          if (name.toLowerCase() !== 'style') found(i, `element <${name}> is not allowed in a feature template`);
          // the content of a script or a style element is code, not text
          if (/^(?:script|style)$/i.test(name)) {
            const e = text.toLowerCase().indexOf(`</${name.toLowerCase()}`, j);
            j = e === -1 ? n : e;
          }
        }
        i = j;
        continue;
      }
      if (text[i + 1] === '/' || text[i + 1] === '!' || text[i + 1] === '?') {
        const e = text.indexOf('>', i);
        i = e === -1 ? n : e + 1;
        continue;
      }
    }
    if (c === '{' && text[i + 1] === '{') {
      const e = text.indexOf('}}', i + 2);
      const end = e === -1 ? n : e + 2;
      found(i, `interpolation ${snippet(text.slice(i, end))} in a text position`);
      i = end;
      continue;
    }
    if (c === '@' && isBlockAt(i)) {
      // the header of a block: `@if (cond) {`, `@else {`, `@case (x) {`; `@let x = expr;` ends at its semicolon
      let k = BLOCK_RE.lastIndex;
      if (/^@let/.test(text.slice(i, i + 4))) {
        while (k < n && text[k] !== ';') {
          if (text[k] === '"' || text[k] === "'" || text[k] === '`') {
            const e = text.indexOf(text[k], k + 1);
            k = e === -1 ? n : e;
          }
          k++;
        }
        i = Math.min(k + 1, n);
        continue;
      }
      while (k < n && /\s/.test(text[k])) k++;
      if (text[k] === '(') k = skipBalanced(text, k);
      while (k < n && /\s/.test(text[k])) k++;
      if (text[k] === '{') {
        depth++;
        k++;
      }
      i = k;
      continue;
    }
    if (c === '}' && depth > 0) {
      depth--;
      i++;
      continue;
    }
    // a text node: up to the next tag, interpolation, block or closing brace of a block
    let j = i + 1;
    while (
      j < n &&
      text[j] !== '<' &&
      !(text[j] === '{' && text[j + 1] === '{') &&
      !(text[j] === '@' && isBlockAt(j)) &&
      !(text[j] === '}' && depth > 0)
    ) {
      j++;
    }
    found(i, `text "${snippet(text.slice(i, j))}" in a feature template`);
    i = j;
  }
}

// The string literal at `p` in `blank` (comments blanked, strings kept). `value` is null when the text there is not a
// readable literal: an expression, a template with a substitution, a literal followed by an operator. A literal with a
// backslash comes back with `backslash` set and its raw `body`.
function literalAt(blank, p) {
  const q = blank[p];
  if (q !== '"' && q !== "'" && q !== '`') return { end: p, value: null };
  let j = p + 1;
  while (j < blank.length && blank[j] !== q && !(q !== '`' && blank[j] === '\n')) j += blank[j] === '\\' ? 2 : 1;
  if (blank[j] !== q) return { end: j, value: null };
  const body = blank.slice(p + 1, j);
  const end = j + 1;
  const closed = /^\s*(?:[,\]}]|$)/.test(blank.slice(end, end + 20));
  if (!closed || (q === '`' && body.includes('${'))) return { end, value: null };
  if (body.includes('\\')) return { end, value: null, backslash: true, body };
  return { end, value: body };
}

// Offset of the value of the property whose key starts at `at`, or -1 for a shorthand property.
function valueStart(blank, at) {
  const colon = /^(?:(['"])[\w$]+\1|[\w$]+)\s*:\s*/.exec(blank.slice(at, at + 80));
  return colon === null ? -1 : at + colon[0].length;
}

// The files named by the `styleUrl` (one literal) or `styleUrls` (an array of literals) property at `at`, and the
// problems of the value: `nonliteral` for a part that cannot be read statically, `backslash` with the value as written.
function styleUrlValues(blank, at, plural) {
  const values = [];
  const problems = [];
  const take = (r) => {
    if (r.value !== null) values.push(r.value);
    else if (r.backslash) problems.push({ kind: 'backslash', value: r.body });
    else problems.push({ kind: 'nonliteral' });
    return r.value !== null || r.backslash === true;
  };
  let p = valueStart(blank, at);
  if (p === -1) return { values, problems: [{ kind: 'nonliteral' }] };
  if (!plural) {
    take(literalAt(blank, p));
    return { values, problems };
  }
  if (blank[p] !== '[') return { values, problems: [{ kind: 'nonliteral' }] };
  p++;
  for (;;) {
    while (/\s/.test(blank[p] ?? '')) p++;
    if (blank[p] === ']') return { values, problems };
    const r = literalAt(blank, p);
    if (!take(r)) return { values, problems };
    p = r.end;
    while (/\s/.test(blank[p] ?? '')) p++;
    if (blank[p] === ',') p++;
  }
}

// Offsets of the spreads in the object passed to `@Component(` at `at`.
function metadataSpreads(parsed, at) {
  const { bare } = parsed;
  const open = bare.indexOf('(', at);
  const close = matchClose(bare, open, '(', ')');
  if (open === -1 || close === -1) return [];
  const brace = bare.indexOf('{', open);
  if (brace === -1 || brace > close) return [];
  const found = [];
  let depth = 0;
  for (let i = brace; i < close; i++) {
    const ch = bare[i];
    if (ch === '{' || ch === '[' || ch === '(') depth++;
    else if (ch === '}' || ch === ']' || ch === ')') depth--;
    else if (depth === 1 && ch === '.' && bare.startsWith('...', i)) {
      found.push(i);
      i += 2;
    }
  }
  return found;
}

function check(root) {
  // The entities of the current directory (UI-ANG-57); a directory of the old layout there is a UsageError raised
  // before any file is read (UI-ANG-68), never a fallback and never an empty result.
  const repoRoot = process.cwd();
  const discovered = discover(repoRoot);
  const { entries } = discovered;
  const { files, dirs } = walk(root);
  const out = new Map(); // key -> finding, one place and rule once
  const add = (rel, line, rule, message) => {
    const path = rel === '' ? root : `${root}/${rel}`;
    const loc = line === undefined ? path : `${path}:${line}`;
    const key = `${loc}\0${rule}`;
    if (out.has(key)) return;
    out.set(key, { path, line: line ?? 0, rule, text: `${loc}: [angular-structure/${rule}] ${message}` });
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

  // unit-folder, unit-test, screen-test (UI-ANG-44)
  const perDir = new Map();
  for (const rel of units) perDir.set(dirOf(rel), (perDir.get(dirOf(rel)) ?? 0) + 1);
  for (const [dir, n] of perDir) {
    if (n > 1) add(dir, undefined, 'unit-folder', `holds ${n} components, directives or pipes, one per folder`);
  }
  for (const rel of units) {
    const base = nameOf(rel).slice(0, -3);
    const spec = dirOf(rel) === '' ? `${base}.spec.ts` : `${dirOf(rel)}/${base}.spec.ts`;
    if (fileSet.has(spec)) continue;
    const screen = /^features\/[^/]+\/screens\//.test(rel);
    add(rel, undefined, screen ? 'screen-test' : 'unit-test', `no ${base}.spec.ts beside it`);
  }

  // palette-size, feature-index (UI-ANG-45) and feature-layout (UI-ANG-74)
  const counts = new Map();
  for (const rel of files) counts.set(dirOf(rel), (counts.get(dirOf(rel)) ?? 0) + 1);
  for (const dir of dirs) {
    if (dir !== 'ui' && !dir.startsWith('ui/')) continue;
    // `_support/` is outside the count, and so is the `design/` subfolder of an element, which is the Designer's (UI-STR-8)
    if (dir.split('/').some((seg) => seg === '_support' || seg === 'design')) continue;
    const n = counts.get(dir) ?? 0;
    if (n > MAX_PALETTE_FILES) add(dir, undefined, 'palette-size', `${n} files, at most ${MAX_PALETTE_FILES}`);
  }
  for (const dir of dirs) {
    if (/^features\/[^/]+$/.test(dir) && !fileSet.has(`${dir}/index.ts`)) add(dir, undefined, 'feature-index', 'no index.ts');
  }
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

  // palette (UI-ANG-51, UI-ANG-75): a folder directly under a group folder (`ui/base/<group>` or `ui/blocks/<domain>`)
  // holds a component file or lives in `_support/`. Same component test as feature-layout, so a spec or a story
  // carrying the decorator text does not count.
  const componentDirs = new Set(components.map(dirOf));
  for (const dir of dirs) {
    // a `_support` directly in ui/base/ or ui/blocks/ is no group, so nothing below it is a palette folder
    if (!/^ui\/(?:base|blocks)\/(?!_support\/)[^/]+\/[^/]+$/.test(dir) || nameOf(dir) === '_support') continue;
    if (!componentDirs.has(dir)) add(dir, undefined, 'palette', 'folder holds no palette element; non-element helpers belong in _support/');
  }
  // a component that is no member of an element folder: directly in a group, in ui/base/, in ui/blocks/ or in ui/
  for (const rel of components) {
    if (/^ui\/(?:(?:base|blocks)\/(?:[^/]+\/)?)?[^/]+$/.test(rel) && !rel.split('/').includes('_support')) {
      add(rel, undefined, 'palette', 'component outside its element folder <group>/<name>/');
    }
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

  // feature-styles (UI-ANG-47, UI-ANG-73, UI-ANG-76). Nothing in a `design/` folder is read (UI-ANG-76): the folder is the
  // Designer's. A component that declares a palette element, a block of a feature included, is judged by
  // palette-styles (UI-ANG-73), and so is the template file it names, so neither is read here.
  const inDesign = (rel) => rel.split('/').includes('design');
  const declaring = new Set(components.filter((rel) => declaredElements(scanFile(rel).text).length > 0));
  const paletteHtml = new Set();
  for (const rel of declaring) {
    const s = scanFile(rel);
    for (const m of s.blank.matchAll(/@Component\s*\(/g)) {
      for (const p of styleProperties(s, m.index, 'templateUrl')) {
        const at = valueStart(s.blank, p);
        const lit = at === -1 ? { value: null } : literalAt(s.blank, at);
        if (lit.value !== null) paletteHtml.add(posix.normalize(posix.join(dirOf(rel), lit.value)));
      }
    }
  }
  for (const rel of files) {
    if (!rel.startsWith('features/') || inDesign(rel)) continue;
    if (STYLE_EXT.test(rel)) {
      add(rel, undefined, 'feature-styles', 'style file in a feature');
    } else if (rel.endsWith('.html') && !paletteHtml.has(rel)) {
      const { blank } = scanHtml(read(rel));
      const starts = lineStarts(blank);
      for (const m of blank.matchAll(/<style(?=[\s>/]|$)/gi)) {
        add(rel, lineAt(starts, m.index), 'feature-styles', '<style> element in a template');
      }
    }
  }
  // `styleUrl` is relative to the component file, the entities and the screen stylesheet are repo-root-relative paths.
  const repoPathOf = (rel, url) => {
    const dirFromRepo = relative(repoRoot, resolve(root, dirOf(rel))).replace(/\\/g, '/') || '.';
    return posix.normalize(posix.join(dirFromRepo, url));
  };
  for (const rel of components) {
    if (!rel.startsWith('features/') || inDesign(rel) || declaring.has(rel)) continue;
    const s = scanFile(rel);
    // A screen may link exactly one stylesheet, `design/<screen>.css` in its own folder (UI-ANG-63); the folder of the
    // screen is the one under screens/ that holds the component file.
    const screen = /^features\/[^/]+\/screens\/([^/]+)\/[^/]+$/.exec(rel);
    for (const m of s.blank.matchAll(/@Component\s*\(/g)) {
      const links = [];
      for (const p of styleProperties(s, m.index)) {
        if (/^['"]?styles\b/.test(s.blank.slice(p, p + 10))) add(rel, lineAt(s.starts, p), 'feature-styles', 'styles in the component metadata');
        else links.push(p);
      }
      // One literal in all of its `styleUrl` and `styleUrls` properties together, and it is that file. Anything the
      // script cannot read statically is not the exception.
      let screenLink = false;
      if (screen !== null && links.length > 0) {
        const urls = [];
        let readable = true;
        for (const p of links) {
          const r = styleUrlValues(s.blank, p, /^['"]?styleUrls/.test(s.blank.slice(p, p + 12)));
          if (r.problems.length > 0) readable = false;
          urls.push(...r.values);
        }
        screenLink = readable && urls.length === 1 && repoPathOf(rel, urls[0]) === repoPathOf(rel, `design/${screen[1]}.css`);
      }
      if (!screenLink) {
        for (const p of links) add(rel, lineAt(s.starts, p), 'feature-styles', 'styles in the component metadata');
      }
    }
    for (const m of s.blank.matchAll(/<style(?=[\s>/]|$)/gi)) {
      add(rel, lineAt(s.starts, m.index), 'feature-styles', '<style> element in a template');
    }
  }

  // screen-template (UI-ANG-61, UI-ANG-62): the template of every feature component. The tags a template may use
  // besides the containers are the selectors of the components under `ui/` (the palette layer, the folder the
  // `palette` rule and the boundaries config call the `ui` layer) and under `features/`. Only a selector that is one
  // hyphenated element name counts as a tag.
  const selectorsOf = (prefix) => {
    const set = new Set();
    for (const rel of components) {
      if (!rel.startsWith(prefix)) continue;
      const s = scanFile(rel);
      for (const m of s.blank.matchAll(/@Component\s*\(/g)) {
        for (const p of styleProperties(s, m.index, 'selector')) {
          const at = valueStart(s.blank, p);
          const lit = at === -1 ? { value: null } : literalAt(s.blank, at);
          for (const part of (lit.value ?? '').split(',')) if (ELEMENT_SELECTOR.test(part.trim())) set.add(part.trim());
        }
      }
    }
    return set;
  };
  const tags = new Set([...selectorsOf('ui/'), ...selectorsOf('features/')]);
  const templateFindings = new Map(); // `<file>\0<line>` -> messages: one line, one finding
  const templateFound = (file, line, message) => {
    const key = `${file}\0${line}`;
    if (!templateFindings.has(key)) templateFindings.set(key, { file, line, list: [] });
    const { list } = templateFindings.get(key);
    if (!list.includes(message)) list.push(message);
  };
  for (const rel of components) {
    if (!rel.startsWith('features/')) continue;
    const s = scanFile(rel);
    for (const m of s.blank.matchAll(/@Component\s*\(/g)) {
      for (const p of styleProperties(s, m.index, 'template|templateUrl')) {
        const inline = /^['"]?template(?![\w$])/.test(s.blank.slice(p, p + 12));
        const at = valueStart(s.blank, p);
        const lit = at === -1 ? { value: null } : literalAt(s.blank, at);
        if (!inline) {
          // a template file that is not in the tree is not read (the Angular build reports it); one that cannot be
          // named statically is a finding, like a non-literal inline template
          if (lit.value === null) templateFound(rel, lineAt(s.starts, p), 'templateUrl is not a string literal, so it cannot be read');
          const html = lit.value === null ? null : posix.normalize(posix.join(dirOf(rel), lit.value));
          if (html !== null && fileSet.has(html)) {
            const text = read(html);
            const starts = lineStarts(text);
            lintTemplate(text, tags, (offset, message) => templateFound(html, lineAt(starts, offset), message));
          }
        } else if (lit.value === null && lit.body === undefined) {
          templateFound(rel, lineAt(s.starts, p), 'template is not a string literal, so it cannot be read');
        } else {
          // an escape is blanked to two characters of the same length: its newline stays, the offsets stay
          const body = (lit.value ?? lit.body).replace(/\\([\s\S])/g, (e, ch) => (ch === '\n' ? ' \n' : ` ${/['"`]/.test(ch) ? ch : ' '}`));
          lintTemplate(body, tags, (offset, message) => templateFound(rel, lineAt(s.starts, at + 1 + offset), message));
        }
      }
    }
  }
  for (const { file, line, list } of templateFindings.values()) add(file, line, 'screen-template', list.join(' | '));

  // palette-styles (UI-ANG-54 to UI-ANG-60, UI-ANG-69, UI-ANG-70, UI-ANG-71). The problems of one place are collected and printed as
  // ONE line (UI-ANG-58): `order` is the fact of the problem (54, 55, 56, 70, 71, 59 as 1, 2, 3, 3.5, 3.7, 4) and its position in
  // the list of the fact, `n` the order of discovery.
  const places = new Map();
  let seq = 0;
  const problem = (rel, line, order, message) => {
    const key = `${rel}\0${line ?? ''}`;
    if (!places.has(key)) places.set(key, { rel, line, list: [] });
    places.get(key).list.push({ order, n: seq++, message });
  };
  // The entities of the elements a component may declare (UI-ANG-57): a base element or a block, found by its ID. The
  // problems of the module are looked up by the passport path of an entity (UI-ANG-70, UI-ANG-71).
  const entityById = new Map();
  for (const e of entries) if (e.id !== null && !entityById.has(e.id)) entityById.set(e.id, e);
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
  for (const rel of components) {
    const s = scanFile(rel);
    const ids = declaredElements(s.text);
    if (ids.length === 0) continue;
    // `styleUrl` is relative to the component file; the resolved `styles` are repo-root-relative paths
    const dirFromRepo = relative(repoRoot, resolve(root, dirOf(rel))).replace(/\\/g, '/') || '.';
    const toRepoPath = (url) => posix.normalize(posix.join(dirFromRepo, url));

    // the expected set: the union of the resolved `styles` of the entities of every declared element (UI-ANG-69, the
    // `extends` chain is resolved by the module); a problem of an entity blocks the comparison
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

    const compare = [];
    for (const m of s.blank.matchAll(/@Component\s*\(/g)) {
      const linked = new Set();
      let urlLine = lineAt(s.starts, m.index);
      let seenUrl = false;
      let seenEncapsulation = false;
      for (const p of metadataSpreads(s, m.index)) {
        problem(rel, lineAt(s.starts, p), 4.0, 'metadata has a spread, not statically readable');
      }
      for (const p of styleProperties(s, m.index, 'styles|styleUrls?|encapsulation|templateUrl')) {
        const key = /^['"]?([\w$]+)/.exec(s.blank.slice(p, p + 40))[1];
        const line = lineAt(s.starts, p);
        if (key === 'styles') {
          problem(rel, line, 2.0, 'inline styles in the component metadata');
        } else if (key === 'styleUrl' || key === 'styleUrls') {
          if (!seenUrl) urlLine = line;
          seenUrl = true;
          const r = styleUrlValues(s.blank, p, key === 'styleUrls');
          for (const pr of r.problems) {
            if (pr.kind === 'backslash') problem(rel, line, 3.3, `styleUrl uses \\ and must use /: ${pr.value}`);
            else problem(rel, line, 3.2, 'styleUrl is not a string literal');
            failed = true;
          }
          for (const v of r.values) linked.add(toRepoPath(v));
        } else if (key === 'encapsulation') {
          seenEncapsulation = true;
          const v = /^[^:]*:\s*ViewEncapsulation\s*\.\s*([\w$]+)(?![\w$])/.exec(s.blank.slice(p, p + 120));
          if (v === null) problem(rel, line, 4.1, 'encapsulation is not ViewEncapsulation.<name>');
          else if (v[1] !== 'None') problem(rel, line, 2.2, 'encapsulation is not ViewEncapsulation.None');
        } else {
          // templateUrl: the template file is a template of the component too
          const at = valueStart(s.blank, p);
          const lit = at === -1 ? { value: null } : literalAt(s.blank, at);
          if (lit.value === null) {
            problem(rel, line, 4.2, 'templateUrl is not a string literal');
            continue;
          }
          const html = posix.normalize(posix.join(dirOf(rel), lit.value));
          if (fileSet.has(html)) {
            const { blank } = scanHtml(read(html));
            const starts = lineStarts(blank);
            for (const hm of blank.matchAll(/<style(?=[\s>/]|$)/gi)) {
              problem(html, lineAt(starts, hm.index), 2.1, '<style> element in a template');
            }
          }
        }
      }
      // an absent `encapsulation` is a finding too: Angular's default (Emulated) rewrites the element stylesheet
      if (!seenEncapsulation) problem(rel, lineAt(s.starts, m.index), 2.2, 'encapsulation is not ViewEncapsulation.None');
      compare.push({ linked, urlLine });
    }
    for (const m of s.blank.matchAll(/<style(?=[\s>/]|$)/gi)) {
      problem(rel, lineAt(s.starts, m.index), 2.1, '<style> element in a template');
    }
    if (failed) continue;
    for (const { linked, urlLine } of compare) {
      const missing = [...expected].filter((f) => !linked.has(f)).sort();
      const extra = [...linked].filter((f) => !expected.has(f)).sort();
      if (missing.length === 0 && extra.length === 0) continue;
      const parts = [];
      if (missing.length > 0) parts.push(`missing ${missing.join(', ')}`);
      if (extra.length > 0) parts.push(`extra ${extra.join(', ')}`);
      problem(rel, urlLine, 1, `linked styles differ from the spec: ${parts.join('; ')}`);
    }
  }
  for (const { rel, line, list } of places.values()) {
    list.sort((a, b) => a.order - b.order || a.n - b.n);
    add(rel, line, 'palette-styles', [...new Set(list.map((x) => x.message))].join(' | '));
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
  let findings;
  try {
    findings = check(root);
  } catch (e) {
    // an old layout under the current directory ends the run like a usage error: nothing on stdout (UI-ANG-68)
    if (!(e instanceof UsageError)) throw e;
    process.stderr.write(`angular-structure: ${e.message}\n`);
    return 2;
  }
  for (const f of findings) process.stdout.write(`${f.text}\n`);
  process.stdout.write(findings.length === 0 ? 'angular-structure: OK\n' : `angular-structure: ${findings.length} findings\n`);
  return findings.length === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
