// Structure checker of stack/angular (facts UI-ANG-42 to UI-ANG-51, UI-ANG-54 to UI-ANG-71, UI-ANG-73 to UI-ANG-76): checks
// the source directory of a project against structure.md, the styles of a palette component and the styles and templates
// of the feature components against invariants.md#styles-and-behaviour, and the inline-disable ban of invariants.md#linter that
// the ESLint config cannot check (UI-ANG-33).
//
//   node angular-structure.mjs <src-dir>
//
// One finding per stdout line, `<path>[:<line>]: [angular-structure/<rule>] <message>`, then a summary line;
// folders that hold only design are named in one `waiting for code:` line before it (UI-ANG-82).
// Exit 0: no finding. Exit 1: at least one finding. Exit 2: a usage error (message on stderr, nothing on stdout).
// The command works in the application root (the `appRoot` of `.claude/project-layout.json`, else the current directory): the
// entities (base elements, blocks, screens, layouts) are found there through ui-entities.cjs of stack/ui (UI-ANG-57); no config
// file but that one is read.
// It reads files and writes nothing. It checks no literal user-visible text beyond the elements and the text a feature
// template may not carry (screen-template): the rest stays with `ui-locale-check`.
import { readFileSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';

// What this checker shares with the one of stack/react, vendored with stack/ui-web, which both layers require. It also
// finds the entities (UI-ANG-57) through ui-entities.cjs of stack/ui and runs the command line (UI-ROOT-9).
import {
  STYLE_EXT, TEXT_ATTRIBUTES, scan, scanHtml, lineStarts, lineAt, matchClose, walk, dirOf, nameOf, hasDescription, declaredElements,
  snippet, discover, findingList, placeList, paletteSize, featureIndex, featureLayout, palette, disableBan, expectedStyles,
  stylesDifference, runChecker,
} from '../../ui-web/tooling/ui-web-structure.mjs';

const SCRIPT_EXT = /\.(?:ts|mts|cts|js|mjs|cjs)$/;

const isUnitCandidate = (rel) => rel.endsWith('.ts') && !/\.(?:spec|stories|d)\.ts$/.test(rel);

// ---- the rules -------------------------------------------------------------------------------------------------------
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

// ---- screen-template (UI-ANG-61, UI-ANG-62) --------------------------------------------------------------------------
const CONTAINERS = new Set([
  'div', 'section', 'main', 'nav', 'header', 'footer', 'aside', 'article', 'ul', 'ol', 'li', 'ng-container', 'ng-template',
]);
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
  const { add, sorted, waits } = findingList('angular-structure', root);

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

  // palette-size, feature-index (UI-ANG-45), feature-layout (UI-ANG-74) and palette (UI-ANG-51, UI-ANG-75): the
  // component test of the last two is the same, so a spec or a story carrying the decorator text does not count.
  paletteSize(add, files, dirs);
  featureIndex(add, fileSet, dirs, waits);
  featureLayout(add, components);
  palette(add, dirs, components, waits);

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
  const { problem, flush } = placeList();
  // The entities of the elements a component may declare (UI-ANG-57): a base element or a block, found by its ID.
  const expectedOf = expectedStyles(discovered);
  for (const rel of components) {
    const s = scanFile(rel);
    const ids = declaredElements(s.text);
    if (ids.length === 0) continue;
    // `styleUrl` is relative to the component file; the resolved `styles` are repo-root-relative paths
    const dirFromRepo = relative(repoRoot, resolve(root, dirOf(rel))).replace(/\\/g, '/') || '.';
    const toRepoPath = (url) => posix.normalize(posix.join(dirFromRepo, url));

    // the expected set (UI-ANG-69); a problem of an entity blocks the comparison (UI-ANG-70, UI-ANG-71)
    let { expected, failed } = expectedOf(rel, ids, problem);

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
      const message = stylesDifference(expected, linked);
      if (message !== null) problem(rel, urlLine, 1, message);
    }
  }
  flush(add, 'palette-styles');

  // disable-ban (UI-ANG-48)
  disableBan(add, {
    files,
    isScript: (rel) => SCRIPT_EXT.test(rel),
    read,
    commentsOf: (rel) => scanFile(rel).comments,
    prefixes: ['boundaries/', 'angular-boundaries/'],
  });

  return sorted();
}

process.exitCode = runChecker('angular-structure', process.argv.slice(2), check);
